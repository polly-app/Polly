import os
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Self

import pytest

# Keep the developer's `backend/.env` (real keys) out of the tests.
os.environ["POLLY_SKIP_ENV_FILE"] = "1"
os.environ.setdefault("POLLY_TOKEN", "test")
# Every agent in the tests, the Chief included, runs on the stand-in ACP agent next to this file.
os.environ["POLLY_CHIEF_HARNESS"] = "test-agent"
os.environ["POLLY_DEFAULT_HARNESS"] = "test-agent"
os.environ["POLLY_DATA_DIR"] = tempfile.mkdtemp(prefix="polly-test-")
# Agent computers run on the in-memory provider: no Daytona key, no network.
os.environ["POLLY_SANDBOX_FAKE"] = "1"
# Phone calls run on the stand-in phone: no ElevenLabs or Twilio, no Keychain.
os.environ["POLLY_CALLS_FAKE"] = "1"
# Share links go to an in-memory stand-in of the share service: never the network.
os.environ["POLLY_SHARE_FAKE"] = "1"
# The island starts empty in the tests (they place and remove buildings themselves); the
# built-in buildings have their own tests, which turn this back on.
os.environ["POLLY_BUILT_IN_DEPARTMENTS"] = "0"
for name in (
    "POLLY_GEMINI_API_KEY",
    "GEMINI_API_KEY",
    "POLLY_VOICE_PROVIDER",
    "GOOGLE_CLOUD_PROJECT",
    "GOOGLE_CLOUD_LOCATION",
    "DAYTONA_API_KEY",
):
    os.environ.pop(name, None)

from polly_backend import harnesses

harnesses.HARNESSES.append(
    harnesses.Harness(
        id="test-agent",
        name="Test agent",
        requires=sys.executable,
        command=[sys.executable, str(Path(__file__).parent / "fake_acp_agent.py")],
        docs="",
        account="Test plan",
        sign_in="test-agent login",
        providers=(
            harnesses.Provider(
                id="testai",
                name="Test AI",
                env=("TESTAI_API_KEY",),
                prefix="tk-",
                extra=(("TESTAI_BASE_URL", "https://test.invalid/v1"),),
            ),
        ),
        model_env="TESTAI_MODEL",
    )
)

TOKEN = os.environ["POLLY_TOKEN"]
AUTH = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture(scope="session")
def server() -> str:
    """The real app on a real port (the tool server calls it over HTTP). Returns its base URL."""
    import socket

    import uvicorn

    from polly_backend import chief, main

    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    url = f"http://127.0.0.1:{sock.getsockname()[1]}"
    chief.set_base_url(url)
    srv = uvicorn.Server(uvicorn.Config(main.app, log_level="warning"))
    threading.Thread(target=lambda: srv.run(sockets=[sock]), daemon=True).start()
    while not srv.started:
        time.sleep(0.02)
    yield url
    srv.should_exit = True


class CompanionGuard:
    """No `test_companion_*` may reach a network or hold a Gemini key (tests never need either).

    While it is active, `socket.connect` fails for every address (the only exception is the
    loopback pair the event loop makes for itself) and each attempt is recorded in `violations`.
    The real-port `server` fixture is refused too. `env_problems()` names any Gemini key in the
    environment."""

    KEYS = ("POLLY_GEMINI_API_KEY", "GEMINI_API_KEY")

    def __init__(self) -> None:
        self.violations: list[str] = []
        self._saved: list[tuple[str, object]] = []

    def env_problems(self) -> list[str]:
        return [name for name in self.KEYS if os.environ.get(name)]

    def __enter__(self) -> Self:
        import socket

        guard = self

        def refuse(real):
            def wrapper(sock, address, *args, **kwargs):
                if sys._getframe(1).f_code.co_name in ("socketpair", "_fallback_socketpair"):
                    return real(sock, address, *args, **kwargs)
                guard.violations.append(f"connect to {address!r}")
                raise OSError(f"a companion test opened a real socket: {address!r}")

            return wrapper

        for name in ("connect", "connect_ex"):
            real = getattr(socket.socket, name)
            self._saved.append((name, real))
            setattr(socket.socket, name, refuse(real))
        return self

    def __exit__(self, *exc) -> None:
        import socket

        for name, real in self._saved:
            setattr(socket.socket, name, real)
        self._saved.clear()


@pytest.fixture(autouse=True)
def _companion_guard(request):
    if not Path(str(request.node.fspath)).name.startswith("test_companion_"):
        yield
        return
    guard = CompanionGuard()
    if "server" in request.fixturenames:
        pytest.fail("a companion test must not start the real server (a real socket)")
    with guard:
        assert not guard.env_problems(), f"a Gemini key is set: {guard.env_problems()}"
        yield
    assert not guard.violations, f"real socket use: {guard.violations}"
    assert not guard.env_problems(), f"a Gemini key was set: {guard.env_problems()}"
