"""`locate`: the y-first model box turned into `{x, y}` on ten synthetic fixtures with canned model
output, the bad-box guards, and the tool end to end with a stand-in app and a stand-in model.
No key, no network. The fixtures are drawn by `fixtures/locate/make_fixtures.py`; they are not real
app screenshots, so the real accuracy run is Mac check 1 of M9."""

import asyncio
import base64
import json
import struct
import zlib
from pathlib import Path
from types import SimpleNamespace

import pytest

from polly_backend.companion import context, guide, locate, native, registry, tools_locate, wiring
from polly_backend.companion.models import CompanionSettings
from polly_backend.companion.native import FakeNativeBridge

FOLDER = Path(__file__).parent / "fixtures" / "locate"
DATA = json.loads((FOLDER / "expected.json").read_text(encoding="utf-8"))
ITEMS = DATA["items"]


def inside(point: dict, box: list[int]) -> bool:
    """`box` is the model's own order, [ymin, xmin, ymax, xmax]; `point` is {x, y}."""
    return box[1] <= point["x"] <= box[3] and box[0] <= point["y"] <= box[2]


def decode(path: Path) -> list[list[tuple[int, int, int]]]:
    """Reads back a PNG the fixture script wrote (8-bit RGB, filter 0)."""
    raw = path.read_bytes()
    assert raw[:8] == b"\x89PNG\r\n\x1a\n"
    w, h = struct.unpack(">II", raw[16:24])
    idat = b""
    i = 8
    while i < len(raw):
        n = struct.unpack(">I", raw[i : i + 4])[0]
        if raw[i + 4 : i + 8] == b"IDAT":
            idat += raw[i + 8 : i + 8 + n]
        i += 12 + n
    data = zlib.decompress(idat)
    stride = 1 + w * 3
    return [
        [tuple(data[y * stride + 1 + x * 3 : y * stride + 4 + x * 3]) for x in range(w)] for y in range(h)
    ]


def test_there_are_ten_fixtures_and_each_has_its_picture() -> None:
    assert len(ITEMS) == 10
    for item in ITEMS:
        assert (FOLDER / item["file"]).stat().st_size > 100


@pytest.mark.parametrize("item", ITEMS, ids=[i["file"] for i in ITEMS])
def test_the_expected_box_really_is_the_accent_element_in_the_picture(item: dict) -> None:
    pixels = decode(FOLDER / item["file"])
    w, h = DATA["width"], DATA["height"]
    ymin, xmin, ymax, xmax = item["box"]
    accent = tuple(DATA["accent"])
    # The whole box is the accent colour, and just outside it (a few pixels) it is not.
    x0, x1, y0, y1 = round(xmin * w / 1000), round(xmax * w / 1000), round(ymin * h / 1000), round(ymax * h / 1000)
    assert pixels[(y0 + y1) // 2][(x0 + x1) // 2] == accent
    assert pixels[y0 + 1][x0 + 1] == accent and pixels[y1 - 2][x1 - 2] == accent
    assert sum(row.count(accent) for row in pixels) <= (x1 - x0 + 2) * (y1 - y0 + 2)


@pytest.mark.parametrize("item", ITEMS, ids=[i["file"] for i in ITEMS])
def test_to_target_lands_inside_the_element_for_canned_model_output(item: dict) -> None:
    found = locate.pick(item["canned"])
    assert found is not None
    target, _ = found
    assert inside(target, item["box"]), (target, item["box"])
    assert 0 <= target["x"] <= 1000 and 0 <= target["y"] <= 1000


def test_to_target_is_y_first_and_not_x_first() -> None:
    # [ymin, xmin, ymax, xmax] = [100, 600, 200, 800]: tall in x, short in y.
    assert locate.to_target([100, 600, 200, 800]) == {"x": 700, "y": 150}
    # Reading it x-first would give a different answer: that is the slip this function prevents.
    assert locate.to_target([100, 600, 200, 800]) != {"x": 150, "y": 700}


def test_reading_the_canned_boxes_x_first_misses_most_fixtures() -> None:
    """The control: with the order mixed up, most targets are missed (the check can fail)."""
    missed = 0
    for item in ITEMS:
        y0, x0, y1, x1 = json.loads(item["canned"])[0]["box_2d"]
        swapped = {"x": (y0 + y1) / 2, "y": (x0 + x1) / 2}
        missed += not inside(swapped, item["box"])
    assert missed >= 7


@pytest.mark.parametrize(
    "box",
    [
        None, "x", [1, 2, 3], [1, 2, 3, 4, 5], [0, 0, 0, 0], [500, 500, 500, 600], [600, 100, 200, 300],
        [100, 600, 200, 300], [float("nan"), 0, 10, 10], [True, 0, 100, 100], ["1", 2, 3, 4],
        [2000, 2000, 3000, 3000], [-50, -50, -10, -10],
    ],
)
def test_a_bad_box_gives_no_target(box) -> None:
    assert locate.to_target(box) is None


def test_a_box_past_the_edge_is_clamped_onto_the_picture() -> None:
    assert locate.to_target([900, 900, 1200, 1100]) == {"x": 950, "y": 950}


def test_parse_boxes_takes_fences_objects_and_junk() -> None:
    good = [{"box_2d": [10, 20, 60, 80], "label": "Save"}]
    assert locate.parse_boxes(json.dumps(good)) == good
    assert locate.parse_boxes("```json\n" + json.dumps(good) + "\n```") == good
    assert locate.parse_boxes(json.dumps(good[0])) == good
    assert locate.parse_boxes(json.dumps({"boxes": good})) == good
    assert locate.parse_boxes("not json") == [] and locate.parse_boxes("[]") == [] and locate.parse_boxes("7") == []
    assert locate.pick(json.dumps([{"box_2d": [1, 2]}, {"box_2d": [10, 20, 60, 80], "label": "L" * 500}]))[1] == "L" * 80


# --- The tool ---------------------------------------------------------------------------------

PIXELS = b"\xff\xd8JPEG"


def snapshot(**over) -> dict:
    base = {
        "ok": True,
        "app": {"name": "FL Studio", "bundle": "com.image-line.flstudio"},
        "title": "Song",
        "elements": [],
        "image": base64.b64encode(PIXELS).decode(),
        "imageFrame": {"x": 100, "y": 50, "w": 1000, "h": 500},
    }
    return {**base, **over}


@pytest.fixture
def mac(monkeypatch: pytest.MonkeyPatch):
    state = SimpleNamespace(answer=snapshot(), asked=[], models=[], text="")
    settings = CompanionSettings()

    def handler(op: str, args: dict) -> dict:
        state.asked.append((op, args))
        return state.answer

    async def model(image: bytes, mime: str, description: str) -> str:
        state.models.append((image, mime, description))
        return state.text

    monkeypatch.setattr(native, "bridge", FakeNativeBridge(handler))
    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=True, settings=settings, fake=False))
    monkeypatch.setattr(locate, "vision", model)
    context.forget()
    guide.forget_frame()
    yield state
    guide.forget_frame()


def test_locate_and_guide_are_in_the_registry() -> None:
    names = {t.name: t.target for t in registry.tools()}
    assert names["locate"] == "live"
    assert {"guide", "guide_next", "guide_clear"} <= set(names)


def test_locate_returns_x_y_and_keeps_the_picture_frame(mac) -> None:
    mac.text = json.dumps([{"box_2d": [100, 600, 200, 800], "label": "Mixer"}])
    result = asyncio.run(tools_locate.run({"description": "the mixer button"}))
    assert result["status"] == "ok" and (result["x"], result["y"]) == (700, 150)
    assert result["frame"] == {"x": 100.0, "y": 50.0, "w": 1000.0, "h": 500.0}
    assert guide.last_frame() == result["frame"]
    # The picture went to the vision call only, and is not in the result.
    assert mac.models == [(PIXELS, "image/jpeg", "the mixer button")]
    assert "image" not in result
    assert mac.asked[0][1]["image"] == "always"


def test_locate_says_so_when_the_model_finds_nothing(mac) -> None:
    mac.text = "[]"
    result = asyncio.run(tools_locate.run({"description": "a unicorn"}))
    assert result["status"] == "not_found" and guide.last_frame() is None


def test_locate_sends_nothing_for_a_private_app(mac) -> None:
    mac.answer = snapshot(app={"name": "1Password", "bundle": "com.1password.1password"})
    result = asyncio.run(tools_locate.run({"description": "the vault"}))
    assert result["status"] == "empty" and mac.models == []


def test_locate_needs_a_description_a_picture_and_the_companion_on(mac, monkeypatch: pytest.MonkeyPatch) -> None:
    assert asyncio.run(tools_locate.run({"description": "  "}))["status"] == "failed"
    mac.answer = snapshot(image="", imageFrame=None)
    assert "No picture" in asyncio.run(tools_locate.run({"description": "x"}))["error"]
    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=False, settings=CompanionSettings()))
    assert asyncio.run(tools_locate.run({"description": "x"}))["status"] == "failed"
    assert mac.models == []


def test_a_failing_model_is_a_plain_error_without_a_traceback(mac, monkeypatch: pytest.MonkeyPatch) -> None:
    async def broken(*a) -> str:
        raise RuntimeError("quota")

    monkeypatch.setattr(locate, "vision", broken)
    result = asyncio.run(tools_locate.run({"description": "x"}))
    assert result["status"] == "failed" and "quota" in result["error"]


def test_the_fake_model_answers_the_middle(mac, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(locate, "vision", None)
    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=True, settings=CompanionSettings(), fake=True))
    result = asyncio.run(tools_locate.run({"description": "anything"}))
    assert (result["x"], result["y"]) == (500, 500)
