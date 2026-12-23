"""可选本地账号。只允许受信任的本地管理工具开户，不提供网络注册或默认口令。"""

import asyncio
import json
import secrets
import time
from collections import deque
from dataclasses import dataclass

from fastapi import APIRouter, HTTPException, Request, WebSocketException
from starlette.requests import HTTPConnection
from starlette.concurrency import run_in_threadpool

from .event_hub import EventHub
from .storage import DesktopStore, User

router = APIRouter(prefix="/api/accounts")
SESSION_SECONDS = 8 * 60 * 60


@dataclass
class _Session:
    user: User
    timer: asyncio.TimerHandle


class Accounts:
    def __init__(self, store: DesktopStore, events: EventHub):
        self.store = store
        self.events = events
        self.sessions: dict[str, _Session] = {}
        self._attempts: deque[float] = deque()
        self._lock = asyncio.Lock()

    def current(self, token: str) -> User | None:
        session = self.sessions.get(token)
        if session and asyncio.get_running_loop().time() >= session.timer.when():
            self.logout(token)
            return None
        return session.user if session else None

    def logout(self, token: str):
        session = self.sessions.pop(token, None)
        if session:
            session.timer.cancel()
            self.events.disconnect(token)

    def close(self):
        for token in tuple(self.sessions):
            self.logout(token)

    async def login(self, username: str, password: str) -> dict:
        # 限制并发口令派生成本。单机应用统一限制失败次数，无需记录原始账号。
        async with self._lock:
            now = time.monotonic()
            while self._attempts and self._attempts[0] <= now - 30:
                self._attempts.popleft()
            if len(self._attempts) >= 5:
                raise HTTPException(429, "LOGIN_THROTTLED")
            self._attempts.append(now)
            user = await run_in_threadpool(self.store.authenticate, username, password)
            if user is None:
                raise HTTPException(401, "INVALID_CREDENTIALS")
            self._attempts.clear()
            if len(self.sessions) >= 16:
                self.logout(next(iter(self.sessions)))
            token = secrets.token_urlsafe(32)
            timer = asyncio.get_running_loop().call_later(SESSION_SECONDS, self.logout, token)
            self.sessions[token] = _Session(user, timer)
            return {"token": token, **_profile(user)}


def _profile(user: User) -> dict:
    return {"username": user.username, "permissions": sorted(user.permissions)}


def require_permission(permission: str):
    """供 Depends 调用。未开启账号功能时也拒绝受保护操作。"""
    async def check(request: HTTPConnection) -> User:
        user = getattr(request.state, "user", None)
        if user is None or permission not in user.permissions:
            if request.scope["type"] == "websocket":
                raise WebSocketException(code=4403)
            raise HTTPException(403, "FORBIDDEN")
        return user
    return check


@router.post("/login")
async def login(request: Request) -> dict:
    # 不走默认参数错误响应，避免把用户口令回显至错误日志。
    try:
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > 8192:
                raise ValueError
            raw.extend(chunk)
        payload = json.loads(raw)
        username = payload["username"]
        password = payload["password"]
        if not (isinstance(username, str) and 0 < len(username) <= 64
                and isinstance(password, str) and 0 < len(password) <= 256):
            raise ValueError
        password.encode()
        username.encode()
    except (KeyError, ValueError, TypeError, RecursionError):
        raise HTTPException(400, "INVALID_LOGIN") from None
    return await request.app.state.accounts.login(username, password)


@router.post("/logout")
async def logout(request: Request) -> dict:
    request.app.state.accounts.logout(request.headers["x-user-token"])
    return {"ok": True}


@router.get("/me")
async def me(request: Request) -> dict:
    return _profile(request.state.user)
