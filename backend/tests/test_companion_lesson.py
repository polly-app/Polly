"""Lessons the brain draws (lesson.py, tools_explain.py), narration after the brain's run
(tools_brain.py), and the brain's model and effort (brain.choice, `/companion/brain-options`)."""

import asyncio
from pathlib import Path
from types import SimpleNamespace

import pytest
from conftest import AUTH
from fastapi import FastAPI
from fastapi.testclient import TestClient

from polly_backend import harness_setup, harnesses
from polly_backend.companion import (
    brain,
    guide,
    lesson,
    tools_brain,
    tools_explain,
    tools_guide,
    wiring,
)
from polly_backend.companion.models import CompanionSettings
from polly_backend.main import require_token

GOOD = {
    "title": "How lift works",
    "mode": "3d+2d",
    "code": "kit.add(new THREE.Mesh());",
    "steps": [
        {"title": "Wing", "say": "This is the wing.", "math": ["L = \\tfrac12 \\rho v^2 S C_L"]},
        {"say": "Air speeds up on top.", "code": {"lang": "python", "text": "print(1)", "output": "1"}},
        {"say": "That makes lift."},
    ],
}


# --- Checking a lesson -------------------------------------------------------------------------


def test_a_good_lesson_is_kept_with_numbered_steps() -> None:
    out = lesson.clean(GOOD)
    assert out["mode"] == "3d+2d" and [s["n"] for s in out["steps"]] == [1, 2, 3]
    assert out["steps"][0]["math"] == ["L = \\tfrac12 \\rho v^2 S C_L"]
    assert out["steps"][1]["code"] == {"lang": "python", "text": "print(1)", "output": "1"}


@pytest.mark.parametrize(
    ("change", "says"),
    [
        ({"title": ""}, "title"),
        ({"code": "  "}, "code"),
        ({"steps": []}, "steps"),
        ({"steps": [{"title": "no line"}]}, "say"),
        ({"code": "x" * (lesson.MAX_CODE + 1)}, "shorter"),
    ],
)
def test_a_bad_lesson_says_what_to_fix(change: dict, says: str) -> None:
    with pytest.raises(lesson.BadLesson, match=says):
        lesson.clean({**GOOD, **change})


def test_an_unknown_mode_and_language_fall_back_and_steps_are_capped() -> None:
    out = lesson.clean({**GOOD, "mode": "4d", "steps": [{"say": f"s{i}", "code": {"lang": "cobol", "text": "x"}} for i in range(14)]})
    assert out["mode"] == "3d" and len(out["steps"]) == lesson.MAX_STEPS
    assert out["steps"][0]["code"]["lang"] == "text"


def test_a_report_keeps_only_a_jpeg_picture() -> None:
    ok = lesson.clean_report({"ok": True, "picture": "data:image/jpeg;base64,QUJD", "warnings": ["a", 3, "b"]})
    assert ok["picture"] == b"ABC" and ok["warnings"] == ["a", "b"]
    assert lesson.clean_report({"ok": True, "picture": "data:image/svg+xml;base64,QUJD"})["picture"] is None
    assert lesson.clean_report("junk") == {"ok": False, "error": "", "warnings": [], "picture": None, "ms": None}


# --- show_lesson: to the page and back --------------------------------------------------------


@pytest.fixture
def page(monkeypatch: pytest.MonkeyPatch):
    """An open overlay page: records what it is sent and answers a lesson with `reply`."""
    state = SimpleNamespace(sent=[], reply={"ok": True, "warnings": ["Labels overlap: A and B."], "picture": "data:image/jpeg;base64,QUJD"})

    async def sink(message: dict) -> None:
        state.sent.append(message)
        if message["type"] == "companion.explain.show" and state.reply is not None:
            asyncio.get_running_loop().call_soon(lesson.lessons.report, {"id": message["id"], **state.reply})

    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=True, settings=CompanionSettings()))
    monkeypatch.setattr(brain, "current", SimpleNamespace(run_no=7))
    guide.sinks.add(sink)
    lesson.lessons.close()
    yield state
    guide.sinks.discard(sink)
    lesson.lessons.close()


def test_begin_opens_the_window_with_the_title(page) -> None:
    assert asyncio.run(tools_explain.begin({"title": "Lift"}))["status"] == "ok"
    assert page.sent == [{"type": "companion.explain.start", "id": "pending", "title": "Lift"}]


def test_show_hands_the_brain_the_page_report_and_a_picture(page) -> None:
    out = asyncio.run(tools_explain.show(GOOD))
    assert out["status"] == "shown" and out["steps"] == 3
    assert out["warnings"] == ["Labels overlap: A and B."]
    assert out["image"] == b"ABC" and out["image_mime"] == "image/jpeg" and "Check it" in out["note"]
    (show,) = [m for m in page.sent if m["type"] == "companion.explain.show"]
    assert show["lesson"]["title"] == "How lift works"
    assert lesson.lessons.shown == {"id": show["id"], "title": "How lift works", "says": ["This is the wing.", "Air speeds up on top.", "That makes lift."]}
    assert lesson.lessons.run_no == 7


def test_a_drawing_that_failed_comes_back_as_an_error_to_fix(page) -> None:
    page.reply = {"ok": False, "error": "ReferenceError: foo is not defined (line 3)"}
    out = asyncio.run(tools_explain.show(GOOD))
    assert out["status"] == "error" and "foo is not defined" in out["error"] and "Fix it" in out["note"]


def test_a_page_that_never_answers_does_not_hang_the_brain(page, monkeypatch: pytest.MonkeyPatch) -> None:
    page.reply = None
    monkeypatch.setattr(lesson, "REPORT_SECONDS", 0.05)
    out = asyncio.run(tools_explain.show(GOOD))
    assert out["status"] == "shown" and "did not say" in out["note"]


def test_a_bad_lesson_is_refused_before_the_page(page) -> None:
    out = asyncio.run(tools_explain.show({**GOOD, "steps": []}))
    assert out["status"] == "failed" and page.sent == []


def test_with_no_page_nothing_is_drawn(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(wiring, "service", SimpleNamespace(is_on=True, settings=CompanionSettings()))
    monkeypatch.setattr(guide, "sinks", set())
    assert asyncio.run(tools_explain.show(GOOD))["status"] == "failed"
    assert asyncio.run(tools_explain.begin({"title": "x"}))["status"] == "failed"


def test_report_ignores_unknown_ids() -> None:
    assert lesson.lessons.report({"id": "nope", "ok": True}) is False
    assert lesson.lessons.report({"ok": True}) is False


# --- ask_brain: the voice says the steps as the picture follows ---------------------------------


class FakeBrain:
    def __init__(self, during=None) -> None:
        self.run_no = 0
        self.during = during

    async def ask(self, task: str) -> dict:
        self.run_no += 1
        if self.during:
            await self.during(self)
        return {"status": "done", "answer": "Here's how lift works."}


def test_after_a_lesson_the_page_narrates_and_the_voice_stays_silent(page, monkeypatch: pytest.MonkeyPatch) -> None:
    async def draw(b) -> None:
        brain.current = b
        await tools_explain.show(GOOD)

    fake = FakeBrain(draw)
    monkeypatch.setattr(brain, "current", fake)
    out = asyncio.run(tools_brain.ask_brain({"task": "how do wings lift"}))
    assert out["scheduling"] == "SILENT" and "steps" not in out
    speak = [m for m in page.sent if m["type"] == "companion.explain.speak"]
    assert speak == [{"type": "companion.explain.speak", "id": lesson.lessons.shown["id"], "lead": "Here's how lift works."}]


def test_a_later_answer_does_not_replay_an_old_lesson(page, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeBrain()
    monkeypatch.setattr(brain, "current", fake)
    lesson.lessons.shown = {"id": "ls_old", "title": "Old", "says": ["x"]}
    lesson.lessons.run_no = 0
    out = asyncio.run(tools_brain.ask_brain({"task": "what time is it"}))
    assert "scheduling" not in out and not [m for m in page.sent if m["type"] == "companion.explain.speak"]


def test_after_a_guide_the_page_starts_it(page, monkeypatch: pytest.MonkeyPatch) -> None:
    async def drew(b) -> None:
        tools_guide.shown_in_run[0] = b.run_no

    monkeypatch.setattr(brain, "current", FakeBrain(drew))
    asyncio.run(tools_brain.ask_brain({"task": "where is the export button"}))
    assert {"type": "companion.guide.speak"} in page.sent


# --- The brain's model and effort ---------------------------------------------------------------


def claude() -> harnesses.Harness:
    h = harnesses.find("claude-code")
    assert h is not None
    return h


def test_claude_code_recommends_opus_5_5_on_high(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(harness_setup, "_stored", dict)
    assert brain.recommended(claude()) == ("claude-opus-5-5", "high")


def test_kiro_finds_its_opus_5_5_by_name_and_else_leaves_it_to_kiro(monkeypatch: pytest.MonkeyPatch) -> None:
    from polly_backend.agents.models import ConfigChoice

    kiro = harnesses.find("kiro")
    assert kiro is not None
    monkeypatch.setattr(harness_setup, "models", lambda h: [ConfigChoice(value="claude-sonnet-5.5", name="Sonnet 5.5"), ConfigChoice(value="claude-opus-5.5", name="Claude Opus 5.5")])
    monkeypatch.setattr(harness_setup, "efforts", lambda h: [ConfigChoice(value="high", name="High")])
    assert brain.recommended(kiro) == ("claude-opus-5.5", "high")
    monkeypatch.setattr(harness_setup, "models", lambda h: None)
    monkeypatch.setattr(harness_setup, "efforts", lambda h: [])
    assert brain.recommended(kiro) == ("auto", "auto")


def test_the_users_pick_wins_and_haiku_never(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(harness_setup, "_stored", dict)
    picked = CompanionSettings(brain_model="claude-fable-5-2", brain_effort="max")
    assert brain.choice(claude(), picked) == ("claude-fable-5-2", "max")
    assert brain.choice(claude(), CompanionSettings(brain_model="claude-haiku-5-5")) == ("claude-opus-5-5", "high")


def test_the_choice_reaches_the_session_as_the_harness_takes_it(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(harness_setup, "_stored", dict)
    env: dict = {}
    choices = harness_setup.apply_model_effort(claude(), "claude-opus-5-5", "high", env, {})
    # Before Claude Code has reported its settings: the model by id in its variable, effort too.
    assert env == {"ANTHROPIC_MODEL": "claude-opus-5-5", "CLAUDE_CODE_EFFORT_LEVEL": "high"} and choices == {}


def test_settings_offer_the_harness_models_and_the_recommended_pick(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(harness_setup, "_stored", dict)
    app = FastAPI()
    wiring.install(app, require_token, SimpleNamespace(store=SimpleNamespace(root=tmp_path)))  # type: ignore[arg-type]
    client = TestClient(app)
    got = client.get("/companion/brain-options?harness=claude-code", headers=AUTH).json()
    assert got["harness"] == "claude-code" and [m["name"] for m in got["models"]] == ["Fable 5.2", "Opus 5.5", "Sonnet 5.5"]
    assert got["recommended"] == {"model": "claude-opus-5-5", "modelName": "Opus 5.5", "effort": "high", "effortName": "High", "office": False}
    assert client.get("/companion/brain-options?harness=nope", headers=AUTH).status_code == 404
    # A Haiku pick is refused, and a new harness puts the model back to the recommended one.
    assert client.put("/companion/settings", json={"brainModel": "claude-haiku-5-5"}, headers=AUTH).status_code == 409
    assert client.put("/companion/settings", json={"brainModel": "claude-fable-5-2", "brainEffort": "max"}, headers=AUTH).json()["brainModel"] == "claude-fable-5-2"
    after = client.put("/companion/settings", json={"harness": "codex"}, headers=AUTH).json()
    assert after["brainModel"] == "" and after["brainEffort"] == ""


# --- Edge cases: never silent, never stuck ------------------------------------------------------


def test_a_window_left_drawing_is_told_the_brain_stopped(page, monkeypatch: pytest.MonkeyPatch) -> None:
    async def began_only(b) -> None:
        brain.current = b
        await tools_explain.begin({"title": "Lift"})

    monkeypatch.setattr(brain, "current", FakeBrain(began_only))
    out = asyncio.run(tools_brain.ask_brain({"task": "explain lift"}))
    assert "scheduling" not in out
    assert {"type": "companion.explain.error", "id": "pending", "message": tools_brain.DRAW_FAILED} in page.sent


def test_a_drawing_that_stayed_broken_is_not_narrated(page, monkeypatch: pytest.MonkeyPatch) -> None:
    page.reply = {"ok": False, "error": "TypeError: x"}

    async def broken(b) -> None:
        brain.current = b
        await tools_explain.begin({"title": "Lift"})
        await tools_explain.show(GOOD)

    monkeypatch.setattr(brain, "current", FakeBrain(broken))
    out = asyncio.run(tools_brain.ask_brain({"task": "explain lift"}))
    assert "scheduling" not in out
    assert any(m["type"] == "companion.explain.error" for m in page.sent)
    assert not any(m["type"] == "companion.explain.speak" for m in page.sent)


def test_an_empty_answer_failure_and_a_busy_brain_are_all_said(page, monkeypatch: pytest.MonkeyPatch) -> None:
    class Says:
        run_no = 0

        def __init__(self, result: dict) -> None:
            self.result = result

        async def ask(self, task: str) -> dict:
            return self.result

    for result, note in (
        ({"status": "done", "answer": "  "}, tools_brain.EMPTY_NOTE),
        ({"status": "failed", "error": "Claude Code is not signed in."}, tools_brain.FAILED_NOTE),
        ({"status": "busy", "error": "still working"}, tools_brain.BUSY_NOTE),
    ):
        monkeypatch.setattr(brain, "current", Says(result))
        assert asyncio.run(tools_brain.ask_brain({"task": "x"}))["note"] == note
