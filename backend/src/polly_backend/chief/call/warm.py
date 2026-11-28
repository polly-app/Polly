"""Imports the live SDK in the background when the backend starts (voice-mode, "Connecting fast").

`google.genai` is large (its `types` module alone is some 18,000 lines). Imported cold on the
first call it held the first Talk for a long time, much longer when no bytecode is written. A
thread started at backend start pays that once, before anyone presses Talk. Not under tests or
with the stand-in voice (`POLLY_VOICE_FAKE=1`).
"""

import logging
import os
import sys
import threading
import time

log = logging.getLogger("polly.voice.warm")

_started = threading.Event()


def _import() -> None:
    began = time.monotonic()
    try:
        from google import genai  # noqa: F401
        from google.genai import types  # noqa: F401
    except Exception:
        log.warning("could not import the live SDK ahead of the first call", exc_info=True)
        return
    log.info("live SDK ready in %.1f s", time.monotonic() - began)


def start() -> bool:
    """Starts the import once. Returns whether a thread was started."""
    if os.environ.get("POLLY_VOICE_FAKE") == "1" or "pytest" in sys.modules or _started.is_set():
        return False
    _started.set()
    threading.Thread(target=_import, name="polly-voice-warm", daemon=True).start()
    return True
