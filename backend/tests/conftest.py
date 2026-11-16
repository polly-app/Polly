import os
import tempfile
import threading
import time

import pytest

os.environ.setdefault("POLLY_TOKEN", "test")
os.environ["POLLY_CHIEF_HARNESS"] = "none"
os.environ["POLLY_FAKE_SEED"] = "0"
os.environ["POLLY_DATA_DIR"] = tempfile.mkdtemp(prefix="polly-test-")
for name in ("POLLY_GEMINI_API_KEY", "GEMINI_API_KEY"):
    os.environ.pop(name, None)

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
