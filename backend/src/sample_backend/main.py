"""业务应用只负责选择运行时能力和注册自己的路由。"""

from pathlib import Path

from fastapi import FastAPI
from python_desktop_runtime.application import create_desktop_app

from .api.demo import router as demo_router
from .api.routes import router as api_router
from .desktop_features import ACCOUNTS, STORAGE


def create_app(*, storage: bool = False, accounts: bool = False) -> FastAPI:
    app = create_desktop_app(
        project="sample_backend",
        title="Sample Backend",
        version="0.1.0",
        storage=storage,
        accounts=accounts,
        directory=Path.home() / ".python-electron-vue-sample",
    )
    app.include_router(api_router)
    app.include_router(demo_router)
    return app


app = create_app(storage=STORAGE, accounts=ACCOUNTS)
