import os
import sys
import tempfile
import threading
import time
from pathlib import Path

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
