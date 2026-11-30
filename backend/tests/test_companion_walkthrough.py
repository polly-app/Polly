"""Walkthroughs: one step at a time on the screen as it is (tools_guide.guide_step), targets found
again by what they are (fingerprints in the guide), menus in the look, positions in the picture's
pixels, and close-ups (look zoom)."""

import asyncio
import json
from types import SimpleNamespace

import pytest

from polly_backend.companion import context, guide, live, native, tools_guide, tools_look, wiring
from polly_backend.companion.models import CompanionSettings

PIXELS = b"\xff\xd8 not really a jpeg"


def reply(**over) -> dict:
    import base64

    out = {
        "ok": True,
        "app": {"name": "Logic Pro", "bundle": "com.apple.logic10"},
        "title": "Song",
        "elements": [
            {"role": "AXButton", "label": "Export", "value": "", "depth": 1, "frame": [300, 200, 100, 40]},
            {"role": "AXSlider", "label": "", "value": "0.5", "depth": 1, "frame": [100, 500, 20, 120]},
        ],
        "menu": [
            {"role": "AXMenuBarItem", "label": "File", "frame": [60, 0, 40, 24]},
            {"role": "AXMenuItem", "label": "Bounce…", "frame": [60, 30, 160, 22]},
            {"role": "AXMenuItem", "label": "", "frame": [60, 52, 160, 4]},
            {"role": "AXMenuItem", "label": "Bad frame", "frame": [1, 2]},
        ],
        "image": base64.b64encode(PIXELS).decode(),
        "imageMime": "image/jpeg",
        "imageFrame": {"x": 0, "y": 0, "w": 1600, "h": 1000},
        "imageSize": [1568, 980],
    }
    out.update(over)
    return out


@pytest.fixture
def mac(monkeypatch: pytest.MonkeyPatch):
    state = SimpleNamespace(answer=reply(), asked=[])

    class Bridge:
        async def call(self, op: str, args: dict, timeout: float = 5.0) -> dict:
            state.asked.append((op, args))
            return state.answer

    monkeypatch.setattr(native, "bridge", Bridge())
    monkeypatch.setattr(native, "run_op", lambda op, args: native.bridge.call(op, args))
    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=True, settings=CompanionSettings()))
    guide.forget_frame()
    context.forget()
    yield state
    guide.forget_frame()


# --- The look -------------------------------------------------------------------------------------


def test_menus_come_with_ids_and_bad_entries_are_dropped() -> None:
    menus = context.menus_from_wire(reply()["menu"])
    assert [(m.id, m.label) for m in menus] == [("m1", "File"), ("m2", "Bounce…"), ("m3", "")]
    text = context.render("Logic Pro", "b", "Song", "", [], False, menus)
    assert "Menu bar and open menus (3):" in text and 'm2 AXMenuItem "Bounce…" [60,30,160,22]' in text


def test_a_look_gives_the_picture_size_menus_and_what_each_id_is(mac) -> None:
    out = asyncio.run(tools_look.look({}))
    assert out["picture"] == {"width": 1568, "height": 980} and "pixels" in out["point_with"]
    assert "m1 AXMenuBarItem" in out["screen"]
    assert guide.last_size() == (1568.0, 980.0)
    assert guide.known_targets()["e1"] == {"role": "AXButton", "label": "Export", "frame": [300.0, 200.0, 100.0, 40.0]}
    assert guide.known_targets()["m2"]["label"] == "Bounce…"


def test_zoom_reads_a_close_up_of_a_box_in_the_last_picture(mac) -> None:
    asyncio.run(tools_look.look({}))
    mac.answer = reply(imageFrame={"x": 100, "y": 500, "w": 200, "h": 100}, imageSize=[1568, 784])
    out = asyncio.run(tools_look.look({"zoom": {"x": 98, "y": 490, "w": 196, "h": 98}}))
    region = mac.asked[-1][1]["region"]
    assert mac.asked[-1][1]["scope"] == "region"
    assert [round(v) for v in region] == [100, 500, 200, 100]  # 1568 px is 1600 points
    assert "close-up" in out["point_with"]
    # Positions are now on the close-up.
    assert guide.last_frame() == {"x": 100.0, "y": 500.0, "w": 200.0, "h": 100.0}


def test_zoom_needs_a_look_first_and_a_real_box(mac) -> None:
    assert asyncio.run(tools_look.look({"zoom": {"x": 1, "y": 1, "w": 50, "h": 50}}))["status"] == "failed"
    asyncio.run(tools_look.look({}))
    assert asyncio.run(tools_look.look({"zoom": {"x": 1, "y": 1, "w": 0, "h": 50}}))["status"] == "failed"


# --- Targets ------------------------------------------------------------------------------------


def test_positions_are_picture_pixels_and_elements_carry_what_they_are(mac) -> None:
    asyncio.run(tools_look.look({}))
    data = guide.clean(
        {"steps": [{"say": "x", "shapes": [{"kind": "ring", "at": {"x": 784, "y": 490}}, {"kind": "ring", "at": {"el": "e1"}}, {"kind": "ring", "at": {"el": "m2"}}]}]},
        guide.known_elements(context.last_text()) if context.last_text() else None,
    )
    assert data["steps"][0]["shapes"][0]["at"] == {"x": 500.0, "y": 500.0}
    assert set(data["targets"]) == {"e1", "m2"} and data["targets"]["m2"]["label"] == "Bounce…"


# --- guide_step -----------------------------------------------------------------------------------


@pytest.fixture
def page(mac):
    sent: list[dict] = []

    async def sink(m: dict) -> None:
        sent.append(m)

    guide.sinks.add(sink)
    asyncio.run(tools_look.look({}))
    yield sent
    guide.sinks.discard(sink)


def _ring(el: str = "e1") -> list[dict]:
    return [{"kind": "ring", "at": {"el": el}}]


def test_a_step_is_drawn_said_by_the_page_and_waits_for_the_user(page) -> None:
    async def go() -> dict:
        task = asyncio.create_task(tools_guide.step({"say": "Click Export.", "shapes": _ring()}))
        await asyncio.sleep(0.01)
        (msg,) = page
        g = msg["guide"]
        assert g["mode"] == "walk" and g["narrate"] is True and g["stepId"].startswith("gs_")
        assert g["targets"]["e1"]["label"] == "Export"
        assert not task.done()
        assert tools_guide.steps.end(g["stepId"], "done")
        return await task

    out = asyncio.run(go())
    assert out["status"] == "done" and "look" in out["note"]


def test_what_the_user_says_mid_step_reaches_the_brain(page) -> None:
    async def go() -> dict:
        task = asyncio.create_task(tools_guide.step({"say": "Open File.", "shapes": _ring("m1")}))
        await asyncio.sleep(0.01)
        said = await tools_guide.next_step({"words": "I can't find it"})
        assert "Say nothing" in said["note"]
        return await task

    out = asyncio.run(go())
    assert out["status"] == "said" and out["words"] == "I can't find it"


def test_next_from_the_voice_and_a_stop_end_the_step(page) -> None:
    async def go() -> list[str]:
        a = asyncio.create_task(tools_guide.step({"say": "Type a name.", "shapes": _ring(), "wait": "next"}))
        await asyncio.sleep(0.01)
        await tools_guide.next_step({"words": "done"})
        b = asyncio.create_task(tools_guide.step({"say": "Click Export.", "shapes": _ring()}))
        await asyncio.sleep(0.01)
        await tools_guide.clear({})
        return [(await a)["status"], (await b)["status"]]

    assert asyncio.run(go()) == ["next", "cleared"]


def test_a_step_that_waits_too_long_comes_back_to_the_brain(page, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(tools_guide, "STEP_SECONDS", 0.05)
    out = asyncio.run(tools_guide.step({"say": "Click Export.", "shapes": _ring()}))
    assert out["status"] == "timeout" and "do not repeat" in out["note"]


def test_a_new_step_ends_a_step_still_waiting(page) -> None:
    async def go() -> str:
        first = asyncio.create_task(tools_guide.step({"say": "a", "shapes": _ring()}))
        await asyncio.sleep(0.01)
        tools_guide.steps.expect("gs_new")
        return (await first)["status"]

    assert asyncio.run(go()) == "cleared"


def test_no_page_and_a_bad_step_fail_plainly(mac, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(guide, "sinks", set())
    asyncio.run(tools_look.look({}))
    assert asyncio.run(tools_guide.step({"say": "x", "shapes": _ring()}))["status"] == "failed"
    assert asyncio.run(tools_guide.step({"say": "x", "shapes": [{"kind": "ring", "at": {"el": "e99"}}]}))["status"] == "failed"


def test_the_page_reports_end_a_step_over_the_live_socket(page) -> None:
    from polly_backend.companion import live_routes

    async def go() -> str:
        task = asyncio.create_task(tools_guide.step({"say": "x", "shapes": _ring()}))
        await asyncio.sleep(0.01)
        sid = page[-1]["guide"]["stepId"]
        frame = json.dumps({"type": "companion.live.guide", "stepId": sid, "event": "lost"})
        await live_routes._control(SimpleNamespace(), frame)
        return (await task)["status"]

    assert asyncio.run(go()) == "lost"


def test_the_voice_passes_walkthrough_talk_to_guide_next() -> None:
    assert "guide_next with their words" in live.SYSTEM_PROMPT
