"""The `guide` tool's guard: only known kinds, clamped numbers, cut text and counts, ids that exist,
positions only with a picture, and the shapes reaching the page. No key, no network."""

import asyncio
from types import SimpleNamespace

import pytest

from polly_backend.companion import context, guide, registry, tools_guide, wiring
from polly_backend.companion.models import CompanionSettings


def shape(**over) -> dict:
    return {"kind": "ring", "at": {"el": "e3"}, **over}


def one(shapes: list, **over) -> dict:
    return {"steps": [{"say": "Click here.", "shapes": shapes}], **over}


def test_unknown_kinds_and_missing_targets_are_dropped_not_run() -> None:
    out = guide.clean(one([shape(), {"kind": "script", "at": {"el": "e1"}}, {"kind": "ring"}, "ring", None, {"kind": "html", "at": {"x": 1, "y": 1}}]))
    assert [s["kind"] for s in out["steps"][0]["shapes"]] == ["ring"]
    assert out["dropped"] == 5


def test_a_guide_with_nothing_drawable_is_refused_in_plain_words() -> None:
    for raw in (None, {}, {"steps": "x"}, one([]), one([{"kind": "nope", "at": {"el": "e1"}}]), {"steps": [3, None]}):
        with pytest.raises(guide.BadGuide):
            guide.clean(raw)


@pytest.mark.parametrize(
    "target",
    [{"el": "12"}, {"el": "e0"}, {"el": "e12; rm"}, {"el": 5}, {"x": "1", "y": 2}, {"x": float("nan"), "y": 1}, {"x": True, "y": 1}, {"x": 5}, {"el": "e1", "x": 1}, "e1", []],
)
def test_bad_targets_are_dropped(target) -> None:
    # `{"el": "e1", "x": 1}` is fine (the id wins); the rest are not shapes.
    if isinstance(target, dict) and target.get("el") == "e1":
        assert guide.clean_target(target) == {"el": "e1"}
    else:
        assert guide.clean_target(target) is None


def test_points_off_the_picture_are_clamped_onto_it() -> None:
    assert guide.clean_target({"x": -40, "y": 1500}) == {"x": 0, "y": 1000}
    assert guide.clean_target({"x": 250.26, "y": 3}) == {"x": 250.3, "y": 3}


def test_an_arrow_needs_both_ends_and_a_label_needs_text() -> None:
    assert guide.clean_shape({"kind": "arrow", "at": {"x": 1, "y": 2}}) is None
    assert guide.clean_shape({"kind": "arrow", "at": {"x": 1, "y": 2}, "to": {"el": "e4"}})["to"] == {"el": "e4"}
    assert guide.clean_shape({"kind": "label", "at": {"el": "e1"}}) is None
    assert guide.clean_shape({"kind": "badge", "at": {"el": "e1"}}) is None
    assert guide.clean_shape({"kind": "badge", "at": {"el": "e1"}, "n": 4000})["n"] == guide.MAX_BADGE
    assert guide.clean_shape({"kind": "badge", "at": {"el": "e1"}, "n": -3})["n"] == 1


def test_text_is_cut_and_flattened_and_counts_are_capped() -> None:
    s = guide.clean_shape({"kind": "label", "at": {"el": "e1"}, "text": "a\n\n b " * 40})
    assert len(s["text"]) == guide.MAX_TEXT and "\n" not in s["text"]
    many = {"steps": [{"say": "s" * 1000, "shapes": [shape()] * 20} for _ in range(20)]}
    out = guide.clean(many)
    assert len(out["steps"]) == guide.MAX_STEPS
    assert all(len(st["shapes"]) == guide.MAX_SHAPES and len(st["say"]) == guide.MAX_SAY for st in out["steps"])


def test_the_mode_is_show_unless_walk() -> None:
    assert guide.clean(one([shape()]))["mode"] == "show"
    assert guide.clean(one([shape()], mode="walk"))["mode"] == "walk"
    assert guide.clean(one([shape()], mode="run-this"))["mode"] == "show"


def test_ids_must_be_in_the_last_look() -> None:
    known = guide.known_elements('App: Notes\nWindow: x\nElements (2):\ne1 AXWindow "x"\ne2 AXButton "Save" [1,2,3,4]')
    assert known == {"e1", "e2"}
    out = guide.clean(one([shape(at={"el": "e2"}), shape(at={"el": "e9"})]), known)
    assert [s["at"] for s in out["steps"][0]["shapes"]] == [{"el": "e2"}]
    assert guide.known_elements("") is None


def test_extra_keys_never_pass_through() -> None:
    out = guide.clean(one([shape(onclick="alert(1)", html="<b>", __proto__=1)], run="x"))
    assert set(out["steps"][0]["shapes"][0]) == {"kind", "at"}
    # `targets` is the guide's own (what each element id is, from the last look), never the model's.
    assert set(out) == {"steps", "mode", "dropped", "targets"} and out["targets"] == {}


# --- The tool ---------------------------------------------------------------------------------


@pytest.fixture
def page(monkeypatch: pytest.MonkeyPatch):
    sent: list[dict] = []

    async def sink(message: dict) -> None:
        sent.append(message)

    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=True, settings=CompanionSettings()))
    monkeypatch.setattr(guide, "sinks", {sink})
    context.forget()
    guide.forget_frame()
    yield sent
    guide.forget_frame()
    context.forget()


def test_guide_sends_the_cleaned_shapes_to_the_page(page) -> None:
    result = asyncio.run(tools_guide.run(one([shape()], mode="walk")))
    assert result["status"] == "ok" and result["steps"] == 1 and "click" in result["note"]
    assert page[0]["type"] == "companion.guide"
    assert page[0]["guide"]["steps"][0]["shapes"] == [{"kind": "ring", "at": {"el": "e3"}}]
    assert "frame" not in page[0]["guide"]


def test_a_position_needs_a_picture_and_carries_its_frame(page) -> None:
    raw = one([{"kind": "pointer", "at": {"x": 700, "y": 150}}])
    assert asyncio.run(tools_guide.run(raw))["status"] == "failed" and page == []
    frame = {"x": 10.0, "y": 20.0, "w": 800.0, "h": 600.0}
    guide.remember_frame(frame, "locate")
    assert asyncio.run(tools_guide.run(raw))["status"] == "ok"
    assert page[0]["guide"]["frame"] == frame


def test_a_bad_frame_is_not_kept() -> None:
    for frame in (None, {}, {"x": 0, "y": 0, "w": 0, "h": 5}, {"x": "a", "y": 0, "w": 5, "h": 5}, {"x": 0, "y": 0, "w": float("inf"), "h": 5}):
        guide.remember_frame(frame, "look")
        assert guide.last_frame() is None


def test_no_open_page_is_said_and_the_companion_off_draws_nothing(page, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(guide, "sinks", set())
    assert tools_guide.NO_PAGE in asyncio.run(tools_guide.run(one([shape()])))["error"]
    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=False))
    assert asyncio.run(tools_guide.run(one([shape()])))["status"] == "failed"
    assert asyncio.run(tools_guide.next_step({}))["status"] == "failed"
    assert asyncio.run(tools_guide.clear({}))["status"] == "failed"
    assert page == []


def test_a_dead_page_does_not_stop_the_others(page, monkeypatch: pytest.MonkeyPatch) -> None:
    async def dead(message: dict) -> None:
        raise RuntimeError("closed")

    async def live(message: dict) -> None:
        page.append(message)

    monkeypatch.setattr(guide, "sinks", {dead, live})
    assert asyncio.run(tools_guide.run(one([shape()])))["status"] == "ok"
    assert len(page) == 1


def test_next_and_clear_reach_the_page(page) -> None:
    asyncio.run(tools_guide.next_step({}))
    asyncio.run(tools_guide.clear({}))
    assert [m["type"] for m in page] == ["companion.guide.next", "companion.guide.clear"]


def test_the_brain_draws_guides_and_the_voice_steps_and_clears_them() -> None:
    by_name = {t.name: t for t in registry.tools()}
    assert by_name["guide"].target == "brain"
    assert all(by_name[n].target == "live" for n in ("guide_next", "guide_clear"))
    assert "locate" not in by_name  # the brain finds things on look's picture itself
    kinds = by_name["guide"].schema["properties"]["steps"]["items"]["properties"]["shapes"]["items"]["properties"]["kind"]["enum"]
    assert kinds == list(guide.KINDS)
