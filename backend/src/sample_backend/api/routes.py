"""保留就绪检查，项目自己的 HTTP 接口可以从这里开始。"""

from fastapi import APIRouter, Request

router = APIRouter(prefix="/api")


@router.get("/health")
async def health(request: Request) -> dict:
    return {"status": "ready", "version": request.app.version}
