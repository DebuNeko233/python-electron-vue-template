import asyncio
import multiprocessing
import os

import pytest

from python_desktop_runtime.frames import SharedFrameRing
from python_desktop_runtime.tasks import TaskScheduler


def _write_frames(ring):
    for value in (1, 2, 3, 4):
        ring.write(bytes([value]))


def test_shared_ring_across_spawned_process():
    ring = SharedFrameRing(slots=2, frame_bytes=32)
    assert ring.read() is None
    child = multiprocessing.get_context("spawn").Process(target=_write_frames, args=(ring,))
    child.start()
    child.join(15)
    if child.is_alive():
        child.kill()
        child.join()
    assert child.exitcode == 0
    first = ring.read()
    assert (first.sequence, first.data, first.dropped) == (3, b"\x03", 2)
    assert ring.read(after=3).data == b"\x04"
    assert ring.read(after=4) is None
    assert ring.read(latest=True).dropped == 3
    with pytest.raises(ValueError):
        ring.write(bytes(33))


def test_periodic_task_cancellation_and_shutdown():
    async def check():
        scheduler = TaskScheduler(capacity=2)
        started = asyncio.Event()

        async def work():
            started.set()
            return 42

        assert await scheduler.schedule("once", work) == 42
        started.clear()
        job = scheduler.schedule("repeat", work, every=0.1)
        await asyncio.wait_for(started.wait(), timeout=2)
        with pytest.raises(ValueError):
            scheduler.schedule("repeat", work)
        assert await scheduler.cancel("repeat")
        assert job.cancelled()
        delayed = scheduler.schedule("delayed", work, delay=60)
        await scheduler.close()
        assert delayed.cancelled()
        with pytest.raises(RuntimeError):
            scheduler.schedule("closed", work)

    asyncio.run(check())


def test_process_pool_runs_outside_server():
    async def check():
        scheduler = TaskScheduler(workers=1)
        try:
            assert await scheduler.compute(os.getpid) != os.getpid()
            assert await scheduler.compute(pow, 2, 8) == 256
        finally:
            await scheduler.close()

    asyncio.run(check())
