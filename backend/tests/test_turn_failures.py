"""A turn that fails leaves its reason in the conversation, not only in the agent's state.

The state (`stuck` + `stateDetail`) is not saved, so after a restart it reads "idle" again; the
failed step in the transcript is what still tells the user why their message got no answer.
"""

import sys
import time

import httpx
from conftest import AUTH

from polly_backend import harnesses

# An "agent" that dies at once: the session cannot start.
harnesses.HARNESSES.append(
    harnesses.Harness(id="broken-agent", name="Broken agent", requires=sys.executable, command=[sys.executable, "-c", "import sys; sys.exit(3)"])
)


def test_a_failed_turn_is_kept_in_the_transcript(server: str) -> None:
    # The office runs on the broken harness for this test (every agent runs on the office's).
    httpx.put(f"{server}/settings/harness", headers=AUTH, json={"harness": "broken-agent"})
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Brittle"}).json()
    try:
        assert httpx.post(f"{server}/agents/{made['id']}/messages", headers=AUTH, json={"text": "hello"}).status_code < 300
        deadline = time.time() + 30
        failed: list[dict] = []
        while time.time() < deadline and not failed:
            transcript = httpx.get(f"{server}/agents/{made['id']}/transcript", headers=AUTH).json()
            failed = [a for a in transcript["activities"] if a["status"] == "failed"]
            time.sleep(0.2)
        assert failed, "the failure should be recorded as a failed step"
        assert failed[0]["title"] == "Could not answer"
        assert "Broken agent" in failed[0]["detail"]
        agent = next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] == made["id"])
        assert agent["state"] == "stuck"
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)
        httpx.put(f"{server}/settings/harness", headers=AUTH, json={"harness": "test-agent"})
