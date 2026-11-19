"""Game play-tests without a screen: a short script of key presses, clicks, waits, jumps and
snapshots, played in headless Chrome by `browser.mjs` (the same helper that measures where
elements are for the render report).

    [{"press": "ArrowRight", "ms": 400}, {"wait": 500}, {"click": [0.5, 0.5]},
     {"type": "hello"}, {"seek": 3}, {"snap": "after-jump"}]

`press` holds a key for `ms` (default 100); `click` is a spot as 0..1 of the frame; `seek` asks
the game to jump to a moment (`window.__game.seek`); `snap` saves a picture by name."""

import re
from pathlib import Path

from .refusal import Refusal

MAX_STEPS = 200
MAX_WAIT_MS = 60_000
_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
_KEY = re.compile(r"^[A-Za-z0-9 ]$|^(Arrow(Up|Down|Left|Right)|Enter|Escape|Space|Tab|Backspace|Shift|Control|Alt|Key[A-Z]|Digit[0-9])$")

HELPER = Path(__file__).with_name("browser.mjs")


def steps(raw: object) -> list[dict]:
    """The script, checked. Raises `Refusal` with what to fix."""
    if not isinstance(raw, list) or not raw:
        raise Refusal("play test", "the steps are not a list", 'send steps like [{"press": "ArrowRight"}, {"snap": "end"}]')
    if len(raw) > MAX_STEPS:
        raise Refusal("play test", f"it has {len(raw)} steps", f"use at most {MAX_STEPS}")
    out: list[dict] = []
    waited = 0
    for n, step in enumerate(raw, start=1):
        if not isinstance(step, dict) or len(step.keys() - {"ms"}) != 1:
            raise Refusal("play test", f"step {n} is not one action", "give each step one of press, click, type, wait, seek or snap")
        action = next(iter(step.keys() - {"ms"}))
        value = step[action]
        if action == "press":
            if not isinstance(value, str) or not _KEY.match(value):
                raise Refusal("play test", f"step {n} presses an unknown key {value!r}", "use key names like ArrowLeft, Space, Enter or KeyW")
            ms = int(step.get("ms") or 100)
            waited += ms
            out.append({"press": "Space" if value == " " else value, "ms": max(10, min(ms, 10_000))})
        elif action == "click":
            if not (isinstance(value, list) and len(value) == 2 and all(isinstance(v, int | float) and 0 <= v <= 1 for v in value)):
                raise Refusal("play test", f"step {n} clicks outside the frame", "give the spot as [x, y], each 0 to 1")
            out.append({"click": [float(value[0]), float(value[1])]})
        elif action == "type":
            if not isinstance(value, str) or len(value) > 200:
                raise Refusal("play test", f"step {n} types something that is not short text", "type at most 200 characters")
            out.append({"type": value})
        elif action == "wait":
            if not isinstance(value, int | float) or value < 0:
                raise Refusal("play test", f"step {n} waits a bad time", "wait a number of milliseconds")
            waited += int(value)
            out.append({"wait": int(value)})
        elif action == "seek":
            if not isinstance(value, int | float) or value < 0:
                raise Refusal("play test", f"step {n} seeks a bad moment", "seek to a number of seconds")
            out.append({"seek": float(value)})
        elif action == "snap":
            if not isinstance(value, str) or not _NAME.match(value):
                raise Refusal("play test", f"step {n} has a bad snapshot name", "name it with small letters, digits and dashes")
            out.append({"snap": value})
        else:
            raise Refusal("play test", f"step {n} has an unknown action {action!r}", "use press, click, type, wait, seek or snap")
        if waited > MAX_WAIT_MS:
            raise Refusal("play test", "it waits more than a minute in all", "test a shorter stretch")
    return out
