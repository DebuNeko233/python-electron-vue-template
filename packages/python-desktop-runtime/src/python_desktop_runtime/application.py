"""本地应用工厂，连接身份、账号会话和业务权限分层处理。"""

import hmac
import re
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

from fastapi import APIRouter, Depends, FastAPI, WebSocket
from fastapi.responses import JSONResponse
from loguru import logger
from starlette.requests import HTTPConnection
from starlette.types import ASGIApp, Receive, Scope, Send

from . import PROTOCOL_VERSION
from .accounts import Accounts, require_permission, router as accounts_router
from .config import data_directory, session_token
from .control import router as control_router
from .event_hub import EventHub
from .logging import configure_logging
from .storage import DesktopStore
from .tasks import TaskScheduler


@dataclass(frozen=True)
class DesktopPlugin:
    name: str
    router: APIRouter
    permission: str | None = None


def _authorized(headers, project: str) -> bool:
    # 项目标识防止开发端口被其他项目复用。发行版仍须独立随机令牌。
    if headers.get("x-desktop-project", project) != project:
        return False
    expected = session_token()
    return not expected or hmac.compare_digest(
        expected.encode(), headers.get("x-session-token", "").encode(),
    )


class _SessionGuard:
    """在分发路由前统一检查 HTTP 和 WebSocket，包括插件自定义的通道。"""

    def __init__(self, app: ASGIApp, project: str, accounts: bool):
        self.app = app
        self.project = project
        self.accounts = accounts

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        endpoint = (scope.get("method"), scope["path"])
        if endpoint == ("POST", "/internal/shutdown"):
            # 停机仅检查独立的控制令牌，退出不依赖用户是否仍登录。
            return await self.app(scope, receive, send)
        connection = HTTPConnection(scope)
        error = None
        if not _authorized(connection.headers, self.project):
            error = "INVALID_SESSION"
        elif self.accounts and endpoint not in {
            ("GET", "/api/health"), ("POST", "/api/accounts/login"),
        }:
            token = connection.headers.get("x-user-token", "")
            connection.state.user = connection.app.state.accounts.current(token)
            if connection.state.user is None:
                error = "LOGIN_REQUIRED"
        if error:
            if scope["type"] == "websocket":
                return await send({"type": "websocket.close", "code": 4401})
            return await JSONResponse({"detail": error}, status_code=401)(scope, receive, send)
        return await self.app(scope, receive, send)


def create_desktop_app(
    *, project: str, version: str, title: str, directory: Path | None = None,
    storage: bool = False, accounts: bool = False, workers: int = 2,
    plugins: Iterable[DesktopPlugin] = (),
) -> FastAPI:
    if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]*", project):
        raise ValueError("Invalid desktop project identifier")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        folder = data_directory(directory or Path.home() / ("." + project))
        configure_logging(folder)
        app.state.directory = folder
        app.state.store = DesktopStore(folder / "desktop.sqlite3") if storage or accounts else None
        app.state.events = EventHub(project)
        app.state.accounts = Accounts(app.state.store, app.state.events) if accounts else None
        app.state.scheduler = TaskScheduler(workers=workers)
        logger.info("FastAPI is starting")
        try:
            yield
        finally:
            if accounts:
                app.state.accounts.close()
            await app.state.scheduler.close()
            await app.state.events.close()
            logger.info("FastAPI is shutting down")

    app = FastAPI(title=title, version=version, lifespan=lifespan)

    app.add_middleware(_SessionGuard, project=project, accounts=accounts)

    @app.get("/api/health")
    async def health():
        return {
            "status": "ready", "version": version, "project": project,
            "protocol": PROTOCOL_VERSION, "accounts": accounts,
        }

    @app.websocket("/ws/events")
    async def events(socket: WebSocket):
        token = socket.headers.get("x-user-token", "") if accounts else ""
        # 握手等待期间可能刚好注销。注册订阅前再确认一次，避免过期会话收到消息。
        await socket.accept()
        if accounts and app.state.accounts.current(token) is None:
            await socket.close(code=4401)
            return
        await app.state.events.serve(socket, token, accepted=True)

    app.include_router(control_router)
    if accounts:
        app.include_router(accounts_router)
    registered = set()
    for plugin in plugins:
        if not re.fullmatch(r"[a-z][a-z0-9_-]*", plugin.name) or plugin.name in registered:
            raise ValueError("Invalid or duplicate plugin name")
        if plugin.permission == "":
            raise ValueError("Empty plugin permission")
        registered.add(plugin.name)
        dependencies = [Depends(require_permission(plugin.permission))] if plugin.permission else []
        app.include_router(plugin.router, prefix="/api/plugins/" + plugin.name, dependencies=dependencies)
    return app
