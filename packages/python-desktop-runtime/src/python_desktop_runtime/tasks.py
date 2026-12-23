"""本地单进程调度，按需为可序列化计算启动独立 Python 工作进程。"""

import asyncio
import math
import multiprocessing
from typing import Awaitable, Callable, TypeVar

from loguru import logger

T = TypeVar("T")


class TaskScheduler:
    def __init__(self, *, workers: int = 2, capacity: int = 64):
        if workers < 1 or capacity < 1:
            raise ValueError("workers and capacity must be positive")
        self._workers = workers
        self._capacity = capacity
        self._pending: dict[str, asyncio.Task] = {}
        self._pool = None
        self._slots = asyncio.Semaphore(workers)
        self._closed = False

    def schedule(self, name: str, work: Callable[[], Awaitable[T]], *,
                 delay: float = 0, every: float | None = None) -> asyncio.Task:
        """计划一个可等待的任务。周期任务从上次完成后计时，避免重入。"""
        if self._closed or len(self._pending) >= self._capacity:
            raise RuntimeError("Scheduler closed or full")
        if not name or name in self._pending:
            raise ValueError("Missing or duplicate task name")
        if not math.isfinite(delay) or delay < 0 or (
            every is not None and (not math.isfinite(every) or every <= 0)
        ):
            raise ValueError("Invalid delay or interval")

        async def run():
            await asyncio.sleep(delay)
            while True:
                result = await work()
                if every is None:
                    return result
                await asyncio.sleep(every)

        def retire(task: asyncio.Task):
            self._pending.pop(name)
            if not task.cancelled() and task.exception() is not None:
                logger.error("Scheduled work failed ({})", type(task.exception()).__name__)

        task = asyncio.create_task(run(), name=name)
        self._pending[name] = task
        task.add_done_callback(retire)
        return task

    async def cancel(self, name: str) -> bool:
        task = self._pending.get(name)
        if task is None:
            return False
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        return True

    async def compute(self, fn: Callable[..., T], *args) -> T:
        """运行模块级函数，避免 UI 请求或热点计算阻塞事件循环。"""
        await self._slots.acquire()
        try:
            if self._closed:
                raise RuntimeError("Scheduler closed")
            if self._pool is None:
                from concurrent.futures import ProcessPoolExecutor

                self._pool = ProcessPoolExecutor(
                    self._workers, mp_context=multiprocessing.get_context("spawn"),
                )
            future = asyncio.get_running_loop().run_in_executor(self._pool, fn, *args)
        except BaseException:
            self._slots.release()
            raise

        def finished(job):
            self._slots.release()
            if not job.cancelled():
                job.exception()  # 调用方可能已取消等待。

        # 已运行的原生计算不能直接取消，槽位在实际结束后释放。
        future.add_done_callback(finished)
        return await asyncio.shield(future)

    async def close(self):
        self._closed = True
        pending = tuple(self._pending.values())
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
        if self._pool is not None:
            await asyncio.to_thread(self._pool.shutdown, wait=True, cancel_futures=True)
            self._pool = None
