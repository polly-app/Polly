"""Private Intelligence: the companion's local, private mode.

Everything here runs on the Mac. While the mode is on, the companion starts no harness, opens no
Gemini Live session and makes no call off the Mac; the only network use is downloading the two
models (and the runtime packages) during setup or Repair.

```
local/
  models.json   the pinned models: repository, revision, licence, minimum memory, files and hashes
  manifest.py   reads it, picks the assistant model for the Mac's memory
  settings.py   the mode's own settings (`companion/local/settings.json`)
  download.py   runtime install, free-space check, resumable download, SHA-256 check
  runtime.py    the models: `MlxRuntime` (MLX), `FakeRuntime` under POLLY_LOCAL_FAKE=1
  service.py    the mode: on and off, setup, status, Repair, delete, the runtime it holds
  prompts.py    every prompt the mode sends its model
  fill.py       the draft for the focused field (triple Control)
  ask.py        a typed request from the notch
  suggest.py    the proactive cards' model call on the local model
  memory/       the encrypted memory: sources, the nightly build, the graph, search
  routes.py     `/companion/local/*` and the native socket frames
```

`service` is the one instance, set by `routes.install`; `is_on()` is what the rest of the companion
asks (the brain, Live, suggestions) without importing anything heavy."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .service import LocalService

service: LocalService | None = None

PRIVATE_MODE = "private-mode"


def is_on() -> bool:
    """True while Private Intelligence is on (and so the companion is on too)."""
    svc = service
    return svc is not None and svc.is_on
