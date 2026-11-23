"""Draws the ten synthetic locate fixtures (`python make_fixtures.py`, standard library only).

Each is a 640 x 400 app-like layout with one target element in a distinct accent colour. These are
NOT real app screenshots: they prove the box-order maths and the pipeline offline. The real-app
accuracy run (8 of 10, on real FL Studio, Blender, Notes...) is Mac check 1 of M9.

`expected.json` holds, for each: the target as a box `[ymin, xmin, ymax, xmax]` in 0..1000 (the
model's own order, y first), the description the user would say, and `canned`, the text a model
would plausibly answer (a little off the exact box, as a model is). The targets are all off the
diagonal and not square-centred, so a reader that mixes up x and y lands outside the element."""

import json
import struct
import zlib
from pathlib import Path

W, H = 640, 400
HERE = Path(__file__).parent
ACCENT = (255, 92, 40)  # the one colour that marks the target (and is used nowhere else)

Rect = tuple[int, int, int, int]  # x, y, w, h in pixels


class Canvas:
    def __init__(self, bg: tuple[int, int, int]) -> None:
        self.px = [[bg] * W for _ in range(H)]

    def rect(self, r: Rect, color: tuple[int, int, int]) -> None:
        x, y, w, h = r
        for yy in range(max(0, y), min(H, y + h)):
            row = self.px[yy]
            for xx in range(max(0, x), min(W, x + w)):
                row[xx] = color

    def png(self) -> bytes:
        raw = b"".join(b"\x00" + bytes(c for p in row for c in p) for row in self.px)

        def chunk(kind: bytes, data: bytes) -> bytes:
            body = kind + data
            return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

        head = struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)
        return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


LIGHT, DARK, BAR, CARD, INK = (244, 244, 246), (28, 28, 32), (214, 214, 220), (255, 255, 255), (60, 60, 70)


def notes() -> tuple[Canvas, Rect]:
    c = Canvas(LIGHT)
    c.rect((0, 0, W, 40), BAR)
    for i in range(4):
        c.rect((20 + i * 50, 8, 36, 24), (190, 190, 198))
    target = (560, 8, 60, 24)
    c.rect(target, ACCENT)
    c.rect((40, 80, 560, 300), CARD)
    return c, target


def daw() -> tuple[Canvas, Rect]:
    c = Canvas(DARK)
    c.rect((0, 0, W, 30), (50, 50, 58))
    for i in range(6):
        c.rect((10 + i * 70, 4, 56, 22), (80, 80, 90))
    target = (298, 4, 56, 22)
    c.rect((290, 0, 72, 30), (50, 50, 58))
    c.rect(target, ACCENT)
    c.rect((10, 60, 620, 330), (40, 40, 46))
    return c, target


def sheet() -> tuple[Canvas, Rect]:
    c = Canvas(CARD)
    for i in range(8):
        c.rect((0, 30 + i * 46, W, 1), BAR)
    for j in range(6):
        c.rect((60 + j * 96, 30, 1, H), BAR)
    target = (253, 214, 90, 44)
    c.rect(target, ACCENT)
    return c, target


def settings_dark() -> tuple[Canvas, Rect]:
    c = Canvas(DARK)
    c.rect((0, 0, 160, H), (38, 38, 44))
    for i in range(7):
        c.rect((16, 30 + i * 36, 120, 20), (70, 70, 80))
    c.rect((200, 60, 400, 40), (48, 48, 56))
    target = (540, 72, 44, 18)
    c.rect(target, ACCENT)
    return c, target


def browser() -> tuple[Canvas, Rect]:
    c = Canvas(LIGHT)
    c.rect((0, 0, W, 80), BAR)
    c.rect((90, 40, 300, 28), CARD)
    target = (420, 40, 40, 28)
    c.rect(target, ACCENT)
    c.rect((20, 110, 600, 270), CARD)
    return c, target


def game_menu() -> tuple[Canvas, Rect]:
    c = Canvas((20, 24, 50))
    for i in range(3):
        c.rect((240, 150 + i * 70, 160, 46), (60, 70, 120))
    target = (240, 80, 160, 46)
    c.rect(target, ACCENT)
    return c, target


def video_editor() -> tuple[Canvas, Rect]:
    c = Canvas(DARK)
    c.rect((20, 40, 400, 220), (10, 10, 12))
    c.rect((440, 40, 180, 220), (50, 50, 58))
    c.rect((20, 290, 600, 90), (44, 44, 50))
    target = (544, 8, 76, 26)
    c.rect(target, ACCENT)
    return c, target


def sidebar() -> tuple[Canvas, Rect]:
    c = Canvas(LIGHT)
    c.rect((0, 0, 180, H), BAR)
    for i in range(8):
        c.rect((14, 20 + i * 40, 150, 26), (196, 196, 204))
    target = (14, 260, 150, 26)
    c.rect(target, ACCENT)
    c.rect((200, 20, 420, 360), CARD)
    return c, target


def dialog() -> tuple[Canvas, Rect]:
    c = Canvas((120, 120, 128))
    c.rect((140, 90, 360, 220), CARD)
    c.rect((160, 110, 320, 100), LIGHT)
    c.rect((290, 262, 80, 30), (200, 200, 206))
    target = (390, 262, 90, 30)
    c.rect(target, ACCENT)
    return c, target


def slider() -> tuple[Canvas, Rect]:
    c = Canvas(DARK)
    c.rect((60, 190, 520, 8), (70, 70, 80))
    c.rect((60, 190, 150, 8), (130, 130, 150))
    target = (196, 176, 28, 36)
    c.rect(target, ACCENT)
    c.rect((60, 60, 200, 60), (48, 48, 56))
    return c, target


FIXTURES = [
    ("notes_save", notes, "the Save button in the toolbar"),
    ("daw_mixer", daw, "the mixer button"),
    ("sheet_cell", sheet, "the selected cell"),
    ("settings_toggle", settings_dark, "the dark mode switch"),
    ("browser_reload", browser, "the reload button"),
    ("game_play", game_menu, "the Play button"),
    ("video_export", video_editor, "the Export button"),
    ("sidebar_item", sidebar, "the Trash item in the sidebar"),
    ("dialog_ok", dialog, "the OK button"),
    ("slider_knob", slider, "the volume knob"),
]


def to_box(r: Rect) -> list[int]:
    x, y, w, h = r
    return [round(y * 1000 / H), round(x * 1000 / W), round((y + h) * 1000 / H), round((x + w) * 1000 / W)]


def main() -> None:
    items = []
    for i, (name, make, description) in enumerate(FIXTURES):
        canvas, target = make()
        (HERE / f"{name}.png").write_bytes(canvas.png())
        box = to_box(target)
        # A model is a little off: shrink by a few units on alternating sides.
        d = 3 + i % 3
        canned = [box[0] + d, box[1] + d, box[2] - d, box[3] - d]
        items.append(
            {
                "file": f"{name}.png",
                "description": description,
                "box": box,
                "canned": json.dumps([{"box_2d": canned, "label": description.split(" the ")[-1][:30]}]),
            }
        )
    (HERE / "expected.json").write_text(json.dumps({"width": W, "height": H, "accent": list(ACCENT), "items": items}, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
