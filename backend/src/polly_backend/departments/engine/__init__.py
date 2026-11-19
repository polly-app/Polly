"""The studio's engine: writes nothing itself; checks, looks at, renders and play-tests the
agents' compositions, and turns every failure into one refusal line.

`POLLY_ENGINE_FAKE=1` picks the stand-in (`fake.py`); otherwise HyperFrames (`hyperframes.py`)
when it is on this Mac."""

import os

from .port import Engine

_engines: dict[str, Engine] = {}


def use_fake() -> bool:
    return os.environ.get("POLLY_ENGINE_FAKE") == "1"


def get() -> Engine:
    """The engine in use now (one instance per kind, so a cancel reaches its run)."""
    name = "fake" if use_fake() else "hyperframes"
    if name not in _engines:
        if name == "fake":
            from .fake import FakeEngine

            _engines[name] = FakeEngine()
        else:
            from .hyperframes import HyperFrames

            _engines[name] = HyperFrames()
    return _engines[name]


def status() -> dict:
    """What the canvas shows about the engine. `message` is plain words when it cannot run."""
    engine = get()
    message = engine.ready()
    return {"ready": not message, "engine": engine.name, "message": message}


def gsap():
    """GSAP from the HyperFrames install, copied into each composition; None without one."""
    if use_fake():
        return None
    from .hyperframes import gsap_file

    return gsap_file()
