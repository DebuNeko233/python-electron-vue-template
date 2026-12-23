"""可取消的示例任务。HTTP 查询近期状态，WebSocket 广播实时变化。"""

import asyncio
from collections import deque
from dataclasses import dataclass
from typing import Awaitable, Callable
from uuid import uuid4

from loguru import logger

Publish = Callable[[str, dict], Awaitable[None]]


@dataclass
class DemoJob:
    id: str
    status: str = "running"
    progress: int = 0


@dataclass
class _Worker:
    stop: asyncio.Event
    task: asyncio.Task[None]


class DemoJobs:
    def __init__(self, publish: Publish, *, history_limit: int = 100):
        self._publish = publish
        self._jobs: dict[str, DemoJob] = {}
        self._workers: dict[str, _Worker] = {}
        self._history: deque[str] = deque()
        self._history_limit = history_limit

    def start(self) -> DemoJob:
        job = DemoJob(id=uuid4().hex)
        self._jobs[job.id] = job
        stop = asyncio.Event()
        task = asyncio.create_task(self._run(job, stop))
        self._workers[job.id] = _Worker(stop, task)
        task.add_done_callback(lambda _: self._retire(job.id))
        logger.info("demo_job.started task_id={}", job.id)
        return job

    def _retire(self, job_id: str) -> None:
        # 按结束顺序回收旧记录。长时间运行的任务始终可查询。
        self._workers.pop(job_id)
        self._history.append(job_id)
        if len(self._history) > self._history_limit:
            self._jobs.pop(self._history.popleft())

    def get(self, job_id: str) -> DemoJob | None:
        return self._jobs.get(job_id)

    async def cancel(self, job_id: str) -> DemoJob | None:
        job = self.get(job_id)
        worker = self._workers.get(job_id)
        if worker:
            # 直接 cancel() 可能让尚未开始的协程错过写入终态。
            # 多次请求共用停止信号，即使调用方断开也要完成状态更新。
            worker.stop.set()
            await asyncio.shield(worker.task)
        return job

    async def _run(self, job: DemoJob, stop: asyncio.Event) -> None:
        for progress in range(0, 101, 10):
            if stop.is_set():
                break
            job.progress = progress
            await self._publish("task.progress", {"task_id": job.id, "progress": progress})
            if progress < 100:
                try:
                    await asyncio.wait_for(stop.wait(), timeout=0.4)
                except asyncio.TimeoutError:
                    pass

        job.status = "completed" if job.progress == 100 else "cancelled"
        await self._publish(f"task.{job.status}", {"task_id": job.id})
        logger.info("demo_job.{} task_id={}", job.status, job.id)

    async def close(self) -> None:
        workers = tuple(self._workers.values())
        for worker in workers:
            worker.stop.set()
        await asyncio.gather(*(worker.task for worker in workers), return_exceptions=True)
