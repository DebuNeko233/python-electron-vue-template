"""内存广播。每条 WebSocket 独立排队，断线后通过 HTTP 补查状态。"""

import asyncio
import itertools
import json
from contextlib import suppress
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect


class _Subscriber:
    """一个连接只有一个写入者，保证握手、事件和心跳不交错。"""

    def __init__(self):
        self.pending: asyncio.Queue[str | None] = asyncio.Queue(maxsize=64)
        self.close_code: int | None = None
        self.closed = asyncio.Event()

    def enqueue(self, message: str) -> None:
        if self.close_code is not None:
            return
        if self.pending.full():
            # 不丢弃中间状态后继续伪装在线。要求慢客户端重连并查询当前状态。
            self.stop(1013)
        else:
            self.pending.put_nowait(message)

    def stop(self, code: int) -> None:
        if self.close_code is not None:
            return
        self.close_code = code
        if self.pending.empty():
            self.pending.put_nowait(None)  # 唤醒正在等消息的写入者。


class EventHub:
    def __init__(self):
        self._clients: set[_Subscriber] = set()
        self._sequence = itertools.count(1)

    def _message(self, event: str, data: dict[str, Any]) -> str:
        payload = {"event": event, "sequence": next(self._sequence), "data": data}
        return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))

    async def publish(self, event: str, data: dict[str, Any]) -> None:
        if not self._clients:
            return
        # 一次序列化，所有连接复用快照。业务协程无需等待网络发送。
        message = self._message(event, data)
        for client in self._clients:
            client.enqueue(message)

    async def _receive(self, websocket: WebSocket, client: _Subscriber) -> None:
        try:
            while True:
                try:
                    await asyncio.wait_for(websocket.receive_text(), timeout=10)
                except asyncio.TimeoutError:
                    client.enqueue(self._message("system.heartbeat", {}))
        finally:
            client.stop(1000)

    async def serve(self, websocket: WebSocket) -> None:
        await websocket.accept()
        client = _Subscriber()
        client.enqueue(self._message("system.connected", {"message": "WebSocket connected"}))
        self._clients.add(client)
        receiver = asyncio.create_task(self._receive(websocket, client))
        try:
            while client.close_code is None:
                message = await client.pending.get()
                if message is None:
                    break
                await asyncio.wait_for(websocket.send_text(message), timeout=2)
        except asyncio.TimeoutError:
            client.stop(1013)
        except (WebSocketDisconnect, OSError):
            pass
        finally:
            self._clients.discard(client)
            receiver.cancel()
            try:
                await asyncio.gather(receiver, return_exceptions=True)
                with suppress(WebSocketDisconnect, OSError, RuntimeError, asyncio.TimeoutError):
                    await asyncio.wait_for(websocket.close(code=client.close_code or 1000), timeout=2)
            finally:
                client.closed.set()

    async def close(self) -> None:
        clients = tuple(self._clients)
        for client in clients:
            client.stop(1001)
        await asyncio.gather(*(client.closed.wait() for client in clients))
