"""Ready-made values of the design document: device sizes, the fonts a design may use, and the
defaults a new node of each type starts with. Read from `presets.json`, a copy of the web's
`web/src/shared/design/fixtures/presets.json` (a test keeps the two equal)."""

import copy
import json
from functools import cache
from pathlib import Path

PATH = Path(__file__).with_name("presets.json")
NODE_TYPES: tuple[str, ...] = ("frame", "group", "rect", "ellipse", "line", "text", "image", "vector")


@cache
def _presets() -> dict:
    return json.loads(PATH.read_text(encoding="utf-8"))


def devices() -> list[dict]:
    return copy.deepcopy(_presets()["devices"])


def fonts() -> list[dict]:
    return copy.deepcopy(_presets()["fonts"])


def default_font() -> str:
    return _presets()["defaultFont"]


def type_name(node_type: str) -> str:
    """The name a new node gets when it is given none."""
    return _presets()["typeNames"][node_type]


def defaults(node_type: str) -> dict:
    """Every field a node of `node_type` starts with, except id, name and parent. A fresh copy."""
    return copy.deepcopy(_presets()["defaults"][node_type])


def font_css(name: str) -> str:
    """The CSS font-family value of a font name (the first font when the name is unknown)."""
    listed = _presets()["fonts"]
    return next((f["css"] for f in listed if f["name"] == name), listed[0]["css"])


def device(name: str) -> dict | None:
    """A device by id ("iphone-16") or name ("iPhone 16"), any case."""
    want = " ".join(name.split()).lower()
    for d in _presets()["devices"]:
        if want in (d["id"].lower(), d["name"].lower()):
            return dict(d)
    return None
