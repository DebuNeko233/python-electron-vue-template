"""在 Python spawn 子进程间共享固定大小的环形缓冲区。"""

import multiprocessing
from dataclasses import dataclass


@dataclass(frozen=True)
class Frame:
    sequence: int
    data: bytes
    dropped: int


class SharedFrameRing:
    """同一进程树共享内存。可有多个独立读取游标，过期帧被覆盖。"""

    def __init__(self, *, slots: int, frame_bytes: int):
        if slots <= 0 or not 0 < frame_bytes <= 8 * 1024 * 1024:
            raise ValueError("Invalid ring dimensions")
        ctx = multiprocessing.get_context("spawn")
        self._lock = ctx.Lock()
        self._slots = slots
        self._frame_bytes = frame_bytes
        self._sequence = ctx.RawValue("Q", 0)
        self._lengths = ctx.RawArray("I", slots)
        self._data = ctx.RawArray("B", slots * frame_bytes)

    def write(self, data: bytes | bytearray | memoryview) -> int:
        frame = memoryview(data).cast("B")
        if not 0 < len(frame) <= self._frame_bytes:
            raise ValueError("Empty or oversized frame")
        with self._lock:
            index = self._sequence.value % self._slots
            start = index * self._frame_bytes
            memoryview(self._data).cast("B")[start:start + len(frame)] = frame
            self._lengths[index] = len(frame)
            self._sequence.value += 1
            return self._sequence.value

    def read(self, after: int = 0, *, latest: bool = False) -> Frame | None:
        if after < 0:
            raise ValueError("Negative cursor")
        with self._lock:
            end = self._sequence.value
            if after >= end:
                return None
            sequence = end if latest else max(after + 1, end - self._slots + 1)
            index = (sequence - 1) % self._slots
            start = index * self._frame_bytes
            # 读出不可变快照，避免消费者持有已被覆盖的内存。
            data = bytes(memoryview(self._data).cast("B")[start:start + self._lengths[index]])
            return Frame(sequence, data, sequence - after - 1)
