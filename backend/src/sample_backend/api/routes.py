"""从这里添加自己的 HTTP 接口。内置健康检查由运行时提供。"""

from fastapi import APIRouter

router = APIRouter(prefix="/api")
