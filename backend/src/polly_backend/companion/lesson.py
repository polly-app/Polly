"""Lessons: what the brain draws to teach something (the explainer window over the screen).

The brain (on the user's harness) writes a lesson: a title, a mode (3D, 2D or both side by side),
the drawing as JavaScript against the page's lesson kit, and 3 to 7 steps, each with a spoken
line and maybe math (LaTeX) and a code example. `clean` checks and caps it here; the page checks
again and runs the drawing in a sandboxed frame with no network and no way to Polly or the Mac
(`web/src/overlay/explain/`).

After the page has drawn it, it reports back (`report`): whether the code ran, the error if not,
the kit's warnings (labels that overlap, parts off screen) and a picture of the last step. The
`show_lesson` tool hands that to the brain, which looks and fixes what is wrong.

Messages to the page: `companion.explain.start` (a lesson is coming: the window opens with its
title), `companion.explain.show` (the lesson), `companion.explain.speak` (Polly starts saying
the steps), `companion.explain.close`."""

import asyncio
import base64
import math
import secrets
from typing import Any

MODES = ("3d", "2d", "3d+2d")
LANGS = ("python", "javascript", "typescript", "c", "cpp", "rust", "go", "java", "swift", "sql", "bash", "json", "text")
MAX_STEPS = 10
MAX_CODE = 80_000
MAX_MATH = 4
REPORT_SECONDS = 20.0
# A report's picture: a JPEG data URL, at most about 1.5 MB.
MAX_PICTURE = 2_000_000


class BadLesson(ValueError):
    """What is wrong with a lesson, in words the brain can act on."""


def _text(v: Any, limit: int) -> str:
    return " ".join(str(v).split())[:limit] if isinstance(v, str | int | float) and not isinstance(v, bool) else ""


def _block(v: Any, limit: int) -> str:
    """Multi-line text (code, LaTeX): kept as written, cut at `limit`."""
    return v.replace("\r\n", "\n")[:limit] if isinstance(v, str) else ""


def _step(raw: Any, n: int) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise BadLesson(f"Step {n} is not an object.")
    say = _text(raw.get("say"), 320)
    if not say:
        raise BadLesson(f"Step {n} needs 'say': one or two spoken sentences.")
    out: dict[str, Any] = {"n": n, "title": _text(raw.get("title"), 60), "say": say}
    maths = raw.get("math")
    if isinstance(maths, str):
        maths = [maths]
    if isinstance(maths, list):
        out["math"] = [m for m in (_block(x, 600).strip() for x in maths[:MAX_MATH]) if m]
    code = raw.get("code")
    if isinstance(code, dict) and _block(code.get("text"), 6000).strip():
        lang = code.get("lang") if code.get("lang") in LANGS else "text"
        out["code"] = {
            "lang": lang,
            "text": _block(code.get("text"), 6000).rstrip(),
            "output": _block(code.get("output"), 2000).rstrip(),
        }
    return out


def clean(raw: Any) -> dict[str, Any]:
    """A checked, capped lesson, or `BadLesson` saying what to fix."""
    if not isinstance(raw, dict):
        raise BadLesson("A lesson is an object with title, mode, code and steps.")
    title = _text(raw.get("title"), 80)
    if not title:
        raise BadLesson("The lesson needs a title.")
    mode = raw.get("mode") if raw.get("mode") in MODES else "3d"
    code = _block(raw.get("code"), MAX_CODE + 1)
    if not code.strip():
        raise BadLesson("The lesson needs 'code': the JavaScript that draws it with the kit.")
    if len(code) > MAX_CODE:
        raise BadLesson(f"The drawing's code is over {MAX_CODE} characters. Make it shorter.")
    steps = raw.get("steps")
    if not isinstance(steps, list) or not steps:
        raise BadLesson("The lesson needs 'steps': 3 to 7 of them, each with 'say'.")
    return {
        "title": title,
        "mode": mode,
        "code": code,
        "steps": [_step(s, i + 1) for i, s in enumerate(steps[:MAX_STEPS])],
    }


def clean_report(raw: Any) -> dict[str, Any]:
    """What the page said about a drawing it ran: `{ok, error, warnings, picture}`. The picture
    stays a JPEG's bytes, or None."""
    raw = raw if isinstance(raw, dict) else {}
    listed = raw.get("warnings") if isinstance(raw.get("warnings"), list) else []
    warnings = [w for w in (_text(x, 200) for x in listed[:20] if isinstance(x, str)) if w]
    picture: bytes | None = None
    data = raw.get("picture")
    if isinstance(data, str) and data.startswith("data:image/jpeg;base64,") and len(data) <= MAX_PICTURE:
        try:
            picture = base64.b64decode(data.split(",", 1)[1], validate=True)
        except ValueError:
            picture = None
    seconds = raw.get("ms")
    return {
        "ok": raw.get("ok") is True,
        "error": _text(raw.get("error"), 600),
        "warnings": warnings,
        "picture": picture,
        "ms": int(seconds) if isinstance(seconds, int | float) and not isinstance(seconds, bool) and math.isfinite(seconds) else None,
    }


class Lessons:
    """The lesson on screen and the reports the page owes for it."""

    def __init__(self) -> None:
        self.shown: dict[str, Any] | None = None
        # The brain run the current lesson was shown in (`brain.Brain.run_no`).
        self.run_no = -1
        # The run that opened the window with `begin_lesson`, and whether the last drawing ran.
        self.begun_run = -1
        self.last_ok = True
        self._waiting: dict[str, asyncio.Future[dict[str, Any]]] = {}

    @staticmethod
    def new_id() -> str:
        return "ls_" + secrets.token_hex(4)

    def expect(self, lesson_id: str) -> asyncio.Future[dict[str, Any]]:
        future: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        self._waiting[lesson_id] = future
        return future

    def forget(self, lesson_id: str) -> None:
        self._waiting.pop(lesson_id, None)

    def report(self, frame: dict[str, Any]) -> bool:
        """The page's report on a drawing (`companion.live.lesson`). True when one was waiting."""
        lesson_id = frame.get("id")
        future = self._waiting.pop(lesson_id, None) if isinstance(lesson_id, str) else None
        if future is None or future.done():
            return False
        future.set_result(clean_report(frame))
        return True

    def close(self) -> None:
        self.shown = None
        self.run_no = -1
        self.begun_run = -1
        self.last_ok = True


lessons = Lessons()
