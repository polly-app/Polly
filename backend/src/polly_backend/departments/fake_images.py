"""Stand-in pictures for tests and demos (`POLLY_IMAGES_FAKE=1`): no key, no network.

Each picture is a small PNG drawn here from the brief: a soft two-colour sky, a sun and a few
rolling hills, with colours and shapes seeded by the brief and the picture's number, so
versions of one brief differ and every picture is recognisably "a picture". Standard library
only. A brief containing "fail" makes the maker refuse, so the failed state can be tried."""

import asyncio
import hashlib
import math
import struct
import zlib

from .images import ImagesError, Picture

SIZE = 256
DELAY = 0.6
_PALETTES = [
    ((90, 162, 255), (244, 249, 255), (119, 23, 239), (254, 235, 48)),
    ((158, 140, 255), (246, 244, 255), (77, 167, 226), (255, 159, 26)),
    ((255, 171, 82), (255, 236, 210), (240, 27, 121), (255, 255, 255)),
    ((28, 22, 64), (74, 58, 168), (255, 138, 31), (246, 242, 255)),
    ((47, 191, 113), (239, 255, 156), (119, 23, 239), (254, 235, 48)),
]


def _mix(a: tuple[int, ...], b: tuple[int, ...], t: float) -> tuple[int, int, int]:
    return (
        int(a[0] + (b[0] - a[0]) * t),
        int(a[1] + (b[1] - a[1]) * t),
        int(a[2] + (b[2] - a[2]) * t),
    )


def _png(width: int, height: int, rows: list[bytes]) -> bytes:
    def chunk(tag: bytes, body: bytes) -> bytes:
        return (
            struct.pack(">I", len(body))
            + tag
            + body
            + struct.pack(">I", zlib.crc32(tag + body) & 0xFFFFFFFF)
        )

    raw = b"".join(b"\x00" + row for row in rows)
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def draw(brief: str, index: int, size: int = SIZE) -> bytes:
    seed = hashlib.sha256(f"{brief}\n{index}".encode()).digest()
    top, bottom, hill, sun = _PALETTES[seed[0] % len(_PALETTES)]
    sun_x, sun_y = size * (0.2 + seed[1] / 255 * 0.6), size * (0.18 + seed[2] / 255 * 0.25)
    sun_r = size * (0.08 + seed[3] / 255 * 0.07)
    waves = [
        (size * (0.55 + 0.1 * k), 0.02 + seed[4 + k] / 255 * 0.05, seed[8 + k] / 40, k)
        for k in range(3)
    ]
    rows = []
    for y in range(size):
        row = bytearray()
        sky = _mix(top, bottom, y / size)
        for x in range(size):
            color = sky
            if (x - sun_x) ** 2 + (y - sun_y) ** 2 < sun_r**2:
                color = sun
            for base, freq, phase, k in waves:
                if y > base + math.sin(x * freq + phase) * size * 0.05:
                    color = _mix(hill, (20, 16, 40), 0.15 * k)
            row += bytes(color)
        rows.append(bytes(row))
    return _png(size, size, rows)


class FakeImages:
    def __init__(self, delay: float | None = None) -> None:
        self.delay = DELAY if delay is None else delay

    async def make(self, brief: str, n: int) -> list[Picture]:
        await asyncio.sleep(self.delay)
        if "fail" in brief.lower():
            raise ImagesError("The picture service turned this brief down. Try other words.")
        salt = hashlib.sha256(str(asyncio.get_running_loop().time()).encode()).hexdigest()[:6]
        # Drawing is plain Python: keep it off the event loop.
        return await asyncio.to_thread(lambda: [Picture(data=draw(brief + salt, i)) for i in range(n)])
