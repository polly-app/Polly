"""The explainer: the line guard (every kind, clamps, limits), the streaming builder with canned
lines, the retry that keeps the old card, and the tool. No key, no network."""

import asyncio
import json
from types import SimpleNamespace

import pytest

from polly_backend.companion import explain, guide, registry, tools_explain, wiring
from polly_backend.companion.explain import clean_line


def part(i: int = 1, **over) -> dict:
    return {"k": "part", "id": f"p{i}", "shape": "box", "m": "blue", "pos": [0, 0, 0], "size": [1, 1, 1], "step": 1, **over}


GOOD = [
    {"k": "scene", "title": "T", "kind": "3d"},
    part(),
    part(2, shape="tube", points=[[0, 0, 0], [1, 1, 1]]),
    part(3, shape="lathe", points=[[1, 0], [0.5, 1]]),
    part(4, shape="extrude", points=[[0, 0], [1, 0], [0, 1]], depth=2),
    {"k": "label", "part": "p1", "text": "Fan", "step": 1},
    {"k": "arrow", "from": [0, 1, 0], "to": [0, 2, 0], "text": "air", "step": 2},
    {"k": "anim", "type": "spin", "part": "p1", "axis": "y", "speed": 2, "step": 1},
    {"k": "anim", "type": "move-along", "part": "p1", "path": [[0, 0, 0], [1, 0, 0]], "duration": 4},
    {"k": "anim", "type": "pulse", "part": "p1", "min": 0.9, "max": 1.2, "period": 2},
    {"k": "anim", "type": "flow", "path": [[0, 2, 0], [0, 0, 0]], "count": 12, "speed": 1, "step": 2},
    {"k": "step", "n": 1, "say": "The fan pushes air down."},
    {"k": "control", "id": "c1", "type": "slider", "label": "Angle", "min": 0, "max": 90, "bind": {"part": "p1", "prop": "rot.x"}},
    {"k": "control", "id": "c2", "type": "toggle", "label": "Cover", "bind": {"parts": ["p1", "p2"], "prop": "visible"}},
    {"k": "control", "id": "c3", "type": "choice", "label": "Tint", "options": [{"label": "Blue", "value": "blue"}], "bind": {"part": "p1", "prop": "color"}},
    {"k": "chart", "type": "bar", "title": "Thrust", "data": [["Fan", 80], ["Engine", 120]], "step": 3},
    {"k": "icon", "name": "bolt", "pos": [10, 10], "text": "Power"},
    {"k": "table", "head": ["A", "B"], "rows": [["1", "2"]]},
    {"k": "timeline", "items": [{"at": "1990", "text": "Start"}]},
    {"k": "flow", "nodes": [{"id": "a", "text": "A"}, {"id": "b", "text": "B"}], "edges": [["a", "b"], ["a", "zzz"]]},
    {"k": "box", "pos": [10, 10], "size": [20, 10], "text": "Box"},
    {"k": "text", "pos": [50, 50], "text": "Hello"},
]


@pytest.mark.parametrize("line", GOOD, ids=[g["k"] + str(i) for i, g in enumerate(GOOD)])
def test_every_kind_in_the_spec_is_accepted(line) -> None:
    out = clean_line(line)
    assert out is not None and out["k"] == line["k"]


def test_every_shape_is_accepted() -> None:
    for shape in ("sphere", "box", "cylinder", "capsule", "cone", "torus"):
        assert clean_line(part(shape=shape))["shape"] == shape


@pytest.mark.parametrize(
    "bad",
    [
        None, "part", [], {}, {"k": "script", "code": "x"}, {"k": "html"},
        part(shape="mesh"), part(id="bad id!"), part(id=""), part(shape="tube"), part(shape="lathe", points=[[1, 0]]),
        part(shape="extrude", points=[[0, 0], [1, 1]]),
        {"k": "label", "part": "p1"}, {"k": "arrow", "from": [0, 0], "to": [1, 1, 1]},
        {"k": "anim", "type": "teleport", "part": "p1"}, {"k": "anim", "type": "spin"},
        {"k": "anim", "type": "move-along", "part": "p1", "path": [[0, 0, 0]]}, {"k": "anim", "type": "flow"},
        {"k": "step", "n": 0, "say": "x"}, {"k": "step", "n": 1, "say": ""},
        {"k": "control", "id": "c", "type": "slider", "min": 5, "max": 5, "bind": {"part": "p1", "prop": "rot.x"}},
        {"k": "control", "id": "c", "type": "slider", "min": 0, "max": 1, "bind": {"part": "p1", "prop": "onclick"}},
        {"k": "control", "id": "c", "type": "choice", "options": [], "bind": {"part": "p1", "prop": "color"}},
        {"k": "chart", "type": "radar", "data": [["a", 1]]}, {"k": "chart", "type": "bar", "data": [["a", "x"]]},
        {"k": "chart", "type": "pie", "data": [["a", -1]]}, {"k": "icon", "name": "skull"},
        {"k": "table", "head": [], "rows": [["1"]]}, {"k": "flow", "nodes": []},
    ],
)
def test_bad_lines_are_dropped(bad) -> None:
    assert clean_line(bad) is None


def test_numbers_are_clamped_and_text_is_cut() -> None:
    assert clean_line(part(pos=[0, 0, float("nan")]))["pos"] == [0, 0, 0]  # a bad vector falls back
    p = clean_line(part(pos=[1e9, -1e9, 0], size=[0, 1e6, 1], rot=[9999, 0, 0], m="hotpink", step=999))
    assert p["pos"] == [50, -50, 0] and p["size"] == [0.01, 50, 1] and p["rot"][0] == 360
    assert p["m"] == "grey" and p["step"] == explain.MAX_STEP
    assert len(clean_line({"k": "label", "part": "p1", "text": "x" * 500, "step": 1})["text"]) == 40
    assert clean_line({"k": "anim", "type": "spin", "part": "p1", "speed": 1e9})["speed"] == 20
    assert clean_line({"k": "anim", "type": "flow", "path": [[0, 0, 0], [1, 1, 1]], "count": 9999})["count"] == 60
    assert clean_line({"k": "anim", "type": "pulse", "part": "p1", "min": 3, "max": 1})["min"] == 1


def test_chart_table_timeline_and_flow_data_are_guarded() -> None:
    chart = clean_line({"k": "chart", "type": "bar", "data": [["a", 1], ["b", "x"], ["c"], ["d", True], ["e", float("inf")]] + [["z", 1]] * 40})
    assert chart["data"][0] == ["a", 1.0] and len(chart["data"]) == 24
    assert all(isinstance(r[1], float) for r in chart["data"])
    table = clean_line({"k": "table", "head": list("abcdefghij"), "rows": [["x"] * 20] * 50})
    assert len(table["head"]) == 6 and len(table["rows"]) == 20 and all(len(r) == 6 for r in table["rows"])
    flow = clean_line(GOOD[-3])
    assert flow["edges"] == [["a", "b"]]


def test_the_registry_loads_the_tools_without_editing_it() -> None:
    names = {t.name for t in registry.tools("live")}
    assert {"explain", "explain_close"} <= names


# --- the builder ---------------------------------------------------------------------------------


def source_of(lines: list, chunk: int = 7):
    text = "\n".join(l if isinstance(l, str) else json.dumps(l) for l in lines) + "\n"

    async def source(topic, direction, kind):
        for i in range(0, len(text), chunk):  # the model streams in odd pieces
            yield text[i : i + chunk]

    return source


async def collect(ex: explain.Explainer, *args):
    sent: list[dict] = []

    async def send(m):
        sent.append(m)

    return await ex.build(*args, send), sent


def test_canned_lines_become_checked_lines_in_order_and_bad_ones_are_dropped() -> None:
    ex = explain.Explainer(source_of([GOOD[0], part(), "not json", {"k": "evil"}, "```", {"k": "step", "n": 1, "say": "Hi."}]))
    result, sent = asyncio.run(collect(ex, "x", None, "3d"))
    assert [m["type"] for m in sent] == ["companion.explain.start"] + ["companion.explain.line"] * 3 + ["companion.explain.done", "companion.explain.speak"]
    assert [m["line"]["k"] for m in sent if "line" in m] == ["scene", "part", "step"]
    assert result["steps"] == ["Hi."] and sent[-2]["dropped"] == 2  # the fence line is not counted


def test_600_parts_and_20_animations_hold_and_the_card_says_it_was_cut() -> None:
    many = [part(i) for i in range(700)]
    result, sent = asyncio.run(collect(explain.Explainer(source_of(many, 4096)), "x", None, "3d"))
    assert result["parts"] == 600 and result["cut"] == "parts" and sent[-2]["cut"] == "parts"
    anims = [part()] + [{"k": "anim", "type": "spin", "part": "p1"} for _ in range(30)]
    result, _ = asyncio.run(collect(explain.Explainer(source_of(anims)), "x", None, "3d"))
    assert result["animations"] == 20 and result["cut"] == "animations"


def test_a_build_is_cut_at_the_time_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(explain, "BUILD_SECONDS", 0.05)

    async def slow(topic, direction, kind):
        yield json.dumps(part()) + "\n"
        await asyncio.sleep(1)
        yield json.dumps(part(2)) + "\n"

    result, sent = asyncio.run(collect(explain.Explainer(slow), "x", None, "3d"))
    assert result["status"] == "ok" and result["cut"] == "time" and result["parts"] == 1
    assert sent[-2]["cut"] == "time"


def test_three_builds_a_question_then_a_new_question_starts_over() -> None:
    ex = explain.Explainer(source_of([part()]))
    for direction in (None, "exploded", "xray"):
        assert asyncio.run(collect(ex, "How a jet lifts", direction, "3d"))[0]["status"] == "ok"
    fourth, sent = asyncio.run(collect(ex, "how a jet lifts ", "cutaway", "3d"))
    assert fourth["status"] == "failed" and sent == []
    assert asyncio.run(collect(ex, "Why is the sky blue", None, "3d"))[0]["status"] == "ok"


def test_a_failed_retry_sends_an_error_and_never_a_done_so_the_old_card_stays() -> None:
    async def broken(topic, direction, kind):
        raise RuntimeError("boom")
        yield ""

    result, sent = asyncio.run(collect(explain.Explainer(broken), "x", "exploded", "3d"))
    assert result["status"] == "failed" and "boom" not in json.dumps(result)
    types = [m["type"] for m in sent]
    assert types == ["companion.explain.start", "companion.explain.error"]
    assert sent[0]["direction"] == "exploded"


def test_a_build_with_nothing_usable_fails_and_a_newer_build_replaces_an_older_one() -> None:
    result, sent = asyncio.run(collect(explain.Explainer(source_of(["junk", {"k": "x"}])), "x", None, "3d"))
    assert result["status"] == "failed" and sent[-1]["type"] == "companion.explain.error"

    async def two() -> list[dict]:
        ex = explain.Explainer()
        gate = asyncio.Event()
        out: list[dict] = []

        async def slow(topic, direction, kind):
            yield json.dumps(part()) + "\n"
            await gate.wait()
            yield json.dumps(part(2)) + "\n"

        async def send(m):
            out.append(m)

        ex.source = slow
        first = asyncio.create_task(ex.build("a", None, "3d", send))
        await asyncio.sleep(0.01)
        ex.source = source_of([part(9)])
        await ex.build("a", "xray", "3d", send)
        gate.set()
        await first
        return out

    out = asyncio.run(two())
    assert "companion.explain.cancel" in [m["type"] for m in out]
    assert [m["id"] for m in out if m["type"] == "companion.explain.done"] == ["b2"]


# --- the tool ------------------------------------------------------------------------------------


@pytest.fixture
def page(monkeypatch: pytest.MonkeyPatch):
    got: list[dict] = []

    async def sink(m: dict) -> None:
        got.append(m)

    monkeypatch.setattr(guide, "sinks", {sink})
    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=True, fake=True))
    monkeypatch.setattr(explain, "explainer", explain.Explainer())
    return got


def test_the_tool_builds_with_the_fake_source_and_returns_the_step_lines(page) -> None:
    result = asyncio.run(tools_explain.run({"topic": "how a jet lifts", "direction": "exploded"}))
    assert result["status"] == "ok" and result["steps"] == ["This is the body.", "The top pulses."]
    assert tools_explain.SAY in result["note"]
    assert page[0]["direction"] == "exploded" and page[-1]["type"] == "companion.explain.speak"


def test_the_tool_refuses_when_off_or_no_page_or_no_topic(page, monkeypatch: pytest.MonkeyPatch) -> None:
    assert asyncio.run(tools_explain.run({"topic": " "}))["status"] == "failed"
    monkeypatch.setattr(guide, "sinks", set())
    assert tools_explain.NO_PAGE in asyncio.run(tools_explain.run({"topic": "x"}))["error"]
    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=False))
    assert asyncio.run(tools_explain.run({"topic": "x"}))["status"] == "failed" and page == []


def test_close_reaches_the_page_and_resets_the_question(page) -> None:
    asyncio.run(tools_explain.run({"topic": "x"}))
    asyncio.run(tools_explain.close({}))
    assert page[-1]["type"] == "companion.explain.close" and explain.explainer.builds == 0
