"""Check that task cancellation and shutdown have predictable behavior."""

import asyncio

from sample_backend.services.demo_jobs import DemoJobs


def test_cancel_running_job():
    async def check():
        events = []

        async def publish(name, data):
            events.append((name, data))

        jobs = DemoJobs(publish)
        job = jobs.start()
        await asyncio.sleep(0)
        cancelled = await jobs.cancel(job.id)

        assert cancelled is job
        assert job.status == "cancelled"
        assert any(name == "task.cancelled" for name, _ in events)
        assert await jobs.cancel("missing-job") is None
        await jobs.close()

    asyncio.run(check())


def test_shutdown_cancels_all_owned_tasks():
    async def check():
        async def publish(_name, _data):
            pass

        jobs = DemoJobs(publish)
        first = jobs.start()
        second = jobs.start()
        await asyncio.sleep(0)
        await jobs.close()

        assert first.status == "cancelled"
        assert second.status == "cancelled"

    asyncio.run(check())


def test_immediate_and_repeated_cancellation_has_one_terminal_event():
    async def check():
        events = []

        async def publish(name, data):
            events.append((name, data))

        jobs = DemoJobs(publish)
        job = jobs.start()
        await jobs.cancel(job.id)
        repeated = await jobs.cancel(job.id)

        assert repeated.status == "cancelled"
        assert events == [("task.cancelled", {"task_id": job.id})]

    asyncio.run(check())


def test_only_finished_jobs_count_toward_history_limit():
    async def check():
        async def publish(_name, _data):
            pass

        jobs = DemoJobs(publish, history_limit=1)
        active, older, newer = jobs.start(), jobs.start(), jobs.start()
        await jobs.cancel(older.id)
        await jobs.cancel(newer.id)

        assert jobs.get(active.id) is active
        assert jobs.get(older.id) is None
        assert jobs.get(newer.id) is newer
        await jobs.close()

    asyncio.run(check())
