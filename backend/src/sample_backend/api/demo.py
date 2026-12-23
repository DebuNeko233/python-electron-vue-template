"""可整体移除的 HTTP 回显与任务示例。"""

from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI, HTTPException, Request
from loguru import logger
from pydantic import BaseModel, Field

from ..services.demo_jobs import DemoJob, DemoJobs


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 路由生命周期嵌套在应用内，退出时先停止任务，再由应用关闭事件中心。
    app.state.jobs = DemoJobs(app.state.events.publish)
    try:
        yield
    finally:
        await app.state.jobs.close()


router = APIRouter(prefix="/api", lifespan=lifespan)


class EchoInput(BaseModel):
    message: str = Field(min_length=1, max_length=500)


def job_state(job: DemoJob | None) -> dict:
    if job is None:
        raise HTTPException(status_code=404, detail="TASK_NOT_FOUND")
    return {"task_id": job.id, "status": job.status, "progress": job.progress}


@router.post("/echo")
async def echo(payload: EchoInput) -> dict:
    # 日志只记录输入长度，不记录可能含隐私的原文。
    logger.info("Echo request received ({} characters)", len(payload.message))
    return {"message": payload.message, "from": "Python / FastAPI"}


@router.post("/tasks/demo")
async def start_demo(request: Request) -> dict:
    # 任务 ID 用于 WebSocket 事件关联，也允许断线后通过 GET 查询状态。
    job = request.app.state.jobs.start()
    return {"task_id": job.id, "status": job.status}


@router.post("/tasks/{job_id}/cancel")
async def cancel_demo(job_id: str, request: Request) -> dict:
    return job_state(await request.app.state.jobs.cancel(job_id))


@router.get("/tasks/{job_id}")
async def get_demo(job_id: str, request: Request) -> dict:
    return job_state(request.app.state.jobs.get(job_id))
