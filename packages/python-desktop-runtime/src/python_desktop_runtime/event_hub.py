"""内存广播。每条 WebSocket 独立排队，断线后通过 HTTP 补查状态。"""

import asyncio
import itertools
import json
from contextlib import suppress
from typing import Any, NamedTuple

from fastapi import WebSocket, WebSocketDisconnect

from . import PROTOCOL_VERSION


_MAX_FRAME_BYTES = 8 * 1024 * 1024
_MAX_QUEUE_BYTES = 2 * _MAX_FRAME_BYTES


class _Frame(NamedTuple):
    payload: str | bytes
    size: int


class _Subscriber:
    """一个连接只有一个写入者，保证握手、事件和心跳不交错。"""

    def __init__(self, token: str):
        self.token = token
        self.pending_bytes = 0
        self.pending: asyncio.Queue[_Frame | None] = asyncio.Queue(maxsize=64)
        self.close_code: int | None = None
        self.closed = asyncio.Event()

    def enqueue(self, frame: _Frame) -> None:
        if self.close_code is not None:
            return
        if self.pending.full() or self.pending_bytes + frame.size > _MAX_QUEUE_BYTES:
            # 不丢弃中间状态后继续伪装在线。要求慢客户端重连并查询当前状态。
            self.stop(1013)
        else:
            self.pending_bytes += frame.size
            self.pending.put_nowait(frame)

    def stop(self, code: int) -> None:
        if self.close_code is not None:
            return
        self.close_code = code
        if self.pending.empty():
            self.pending.put_nowait(None)  # 唤醒正在等消息的写入者。


class EventHub:
    def __init__(self, project: str = ""):
        self.project = project
        self._clients: set[_Subscriber] = set()
        self._sequence = itertools.count(1)

    def _message(self, event: str, data: dict[str, Any]) -> _Frame:
        payload = {"event": event, "sequence": next(self._sequence), "data": data}
        text = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        # 与 Main 的 WebSocket maxPayload 一致，按 UTF-8 字节数核算所有订阅者的积压量。
        size = len(text.encode("utf-8"))
        if size > _MAX_FRAME_BYTES:
            raise ValueError("JSON frame exceeds 8 MiB")
        return _Frame(text, size)

    async def publish(self, event: str, data: dict[str, Any]) -> None:
        if not self._clients:
            return
        # 一次序列化，所有连接复用快照。业务协程无需等待网络发送。
        message = self._message(event, data)
        for client in self._clients:
            client.enqueue(message)

    async def publish_binary(self, data: bytes | bytearray | memoryview) -> None:
        """每次广播一个独立 WebSocket 二进制帧，无 Base64 或 JSON 转换。"""
        if not 0 < memoryview(data).nbytes <= _MAX_FRAME_BYTES:
            raise ValueError("Binary frame must contain 1 to 8388608 bytes")
        if self._clients:
            snapshot = bytes(data)
            frame = _Frame(snapshot, len(snapshot))
            for client in self._clients:
                client.enqueue(frame)

    def disconnect(self, token: str) -> None:
        for client in self._clients:
            if client.token == token:
                client.stop(4401)

    async def _receive(self, websocket: WebSocket, client: _Subscriber) -> None:
        try:
            while True:
                try:
                    await asyncio.wait_for(websocket.receive_text(), timeout=10)
                except asyncio.TimeoutError:
                    client.enqueue(self._message("system.heartbeat", {}))
        finally:
            client.stop(1000)

    async def serve(self, websocket: WebSocket, token: str = "", *, accepted: bool = False) -> None:
        if not accepted:
            await websocket.accept()
        client = _Subscriber(token)
        client.enqueue(self._message("system.connected", {
            "message": "WebSocket connected", "project": self.project, "protocol": PROTOCOL_VERSION,
        }))
        self._clients.add(client)
        receiver = asyncio.create_task(self._receive(websocket, client))
        try:
            while client.close_code is None:
                frame = await client.pending.get()
                if frame is None or client.close_code is not None:
                    break
                message, size = frame
                client.pending_bytes -= size
                if isinstance(message, bytes):
                    await asyncio.wait_for(websocket.send_bytes(message), timeout=2)
                else:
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
