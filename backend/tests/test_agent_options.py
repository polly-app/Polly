"""An agent's session settings: read from the harness over ACP. The mode is the agent's own,
kept and put back whenever a new session starts; the harness, model and effort are the office's
(see test_harness_setup.py)."""

import httpx
from conftest import AUTH


def _option(answer: dict, option_id: str) -> dict:
    return next(o for o in answer["options"] if o["id"] == option_id)


def test_options_are_read_from_the_harness_set_and_kept(server: str) -> None:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Juno"}).json()
    agent_id = made["id"]
    try:
        answer = httpx.get(f"{server}/agents/{agent_id}/options", headers=AUTH, timeout=60).json()
        assert answer["harness"] == made["harness"]
        model = _option(answer, "model")
        assert model["category"] == "model" and model["value"] == "swift-1"
        assert [(c["value"], c["group"]) for c in model["choices"]] == [("swift-1", "Fast"), ("sage-2", "Deep"), ("sage-3", "Deep")]
        assert _option(answer, "effort")["category"] == "thought_level"
        # The harness has modes but no mode option: Polly offers them as one.
        mode = _option(answer, "__mode")
        assert mode["value"] == "build" and [c["value"] for c in mode["choices"]] == ["plan", "build"]

        # The mode is the agent's own; model and effort are the office's.
        httpx.put(f"{server}/agents/{agent_id}/options/__mode", headers=AUTH, json={"value": "plan"}, timeout=60)
        refused = httpx.put(f"{server}/agents/{agent_id}/options/model", headers=AUTH, json={"value": "sage-3"}, timeout=60)
        assert refused.status_code == 400 and "Settings" in refused.json()["detail"]

        agent = next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] == agent_id)
        assert agent["options"] == {"__mode": "plan"}

        # A new session (clearing the chat ends the old one) gets the same choice back.
        httpx.delete(f"{server}/agents/{agent_id}/messages", headers=AUTH)
        again = httpx.get(f"{server}/agents/{agent_id}/options", headers=AUTH, timeout=60).json()
        assert _option(again, "__mode")["value"] == "plan"
    finally:
        httpx.delete(f"{server}/agents/{agent_id}", headers=AUTH)


def test_a_choice_the_harness_does_not_offer_is_refused(server: str) -> None:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Vale"}).json()
    try:
        bad = httpx.put(f"{server}/agents/{made['id']}/options/__mode", headers=AUTH, json={"value": "nope-9"}, timeout=60)
        assert bad.status_code == 400
        missing = httpx.put(f"{server}/agents/{made['id']}/options/colour", headers=AUTH, json={"value": "red"}, timeout=60)
        assert missing.status_code == 400
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)


def test_an_agent_cannot_take_a_harness_of_its_own(server: str) -> None:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Odo", "harness": "kiro"}).json()
    try:
        # Hired on the office's harness, whatever was asked for.
        assert made["harness"] == "test-agent"
        unknown = httpx.patch(f"{server}/agents/{made['id']}", headers=AUTH, json={"harness": "no-such-harness"})
        assert unknown.status_code == 400
        other = httpx.patch(f"{server}/agents/{made['id']}", headers=AUTH, json={"harness": "kiro"})
        assert other.status_code == 400 and "Settings" in other.json()["detail"]
        same = httpx.patch(f"{server}/agents/{made['id']}", headers=AUTH, json={"harness": "test-agent"})
        assert same.status_code == 200
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)


def test_known_options_are_answered_without_starting_a_session(server: str) -> None:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Lark"}).json()
    try:
        cold = httpx.get(f"{server}/agents/{made['id']}/options?start=false", headers=AUTH).json()
        assert cold["options"] is None
        httpx.get(f"{server}/agents/{made['id']}/options", headers=AUTH, timeout=60)
        httpx.delete(f"{server}/agents/{made['id']}/messages", headers=AUTH)  # the session ends
        warm = httpx.get(f"{server}/agents/{made['id']}/options?start=false", headers=AUTH).json()
        assert _option(warm, "model")["value"] == "swift-1"
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)
