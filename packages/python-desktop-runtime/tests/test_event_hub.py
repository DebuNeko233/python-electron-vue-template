"""Exercise buffered writes without sleeping or opening real sockets."""

import asyncio
import json

import pytest
from fastapi import WebSocketDisconnect

from python_desktop_runtime.event_hub import EventHub


class Socket:
    def __init__(self):
        self.messages = asyncio.Queue()
        self.writable = asyncio.Event()
        self.writable.set()
        self.disconnect = asyncio.Event()
        self.code = None

    async def accept(self):
        pass

    async def receive_text(self):
        await self.disconnect.wait()
        raise WebSocketDisconnect()

    async def send_text(self, message):
        await self.writable.wait()
        await self.messages.put(json.loads(message))

    async def read(self):
        return await asyncio.wait_for(self.messages.get(), timeout=2)

    async def close(self, code):
        self.code = code


def test_slow_subscriber_isolated_and_disconnected_on_overflow():
    async def check():
        hub = EventHub()
        slow, fast = Socket(), Socket()
        readers = [asyncio.create_task(hub.serve(socket)) for socket in (slow, fast)]
        assert (await slow.read())["event"] == "system.connected"
        assert (await fast.read())["event"] == "system.connected"
        slow.writable.clear()
        for index in range(70):
            await hub.publish("progress", {"index": index})
            message = await fast.read()
            assert message == {"event": "progress", "data": {"index": index}, "sequence": index + 3}
        slow.writable.set()

        await asyncio.wait_for(readers[0], timeout=2)
        assert slow.code == 1013
        await hub.close()
        await readers[1]
        assert fast.code == 1001

    asyncio.run(check())


def test_disconnect_and_reconnect_do_not_replay_events():
    async def check():
        hub = EventHub()
        first = Socket()
        task = asyncio.create_task(hub.serve(first))
        await first.read()
        first.disconnect.set()
        await asyncio.wait_for(task, timeout=2)
        assert first.code == 1000
        await hub.publish("offline", {})

        second = Socket()
        task = asyncio.create_task(hub.serve(second))
        assert (await second.read())["event"] == "system.connected"
        await hub.publish("live", {})
        assert (await second.read())["event"] == "live"
        await hub.close()
        await task

    asyncio.run(check())


def test_invalid_json_does_not_disrupt_subscribers():
    async def check():
        hub, socket = EventHub(), Socket()
        reader = asyncio.create_task(hub.serve(socket))
        await socket.read()
        for value in (float("nan"), float("inf"), float("-inf"), "中" * (3 * 1024 * 1024)):
            with pytest.raises(ValueError):
                await hub.publish("invalid", {"value": value})
        await hub.publish("valid", {})
        assert (await socket.read())["event"] == "valid"
        await hub.close()
        await reader

    asyncio.run(check())


def test_mixed_json_and_binary_share_queue_byte_limit():
    async def check():
        hub, socket = EventHub(), Socket()
        reader = asyncio.create_task(hub.serve(socket))
        await socket.read()
        # 连续广播时尚未让出事件循环。文本的 UTF-8 字节和二进制帧合计超过 16 MiB。
        await hub.publish_binary(bytes(8 * 1024 * 1024))
        for _ in range(2):
            await hub.publish("data", {"value": "中" * (2 * 1024 * 1024)})
        await asyncio.wait_for(reader, timeout=2)
        assert socket.code == 1013

    asyncio.run(check())
