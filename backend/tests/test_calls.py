"""Phone calls on the stand-in phone: setup, the brief's checks, the ask, a call from approval to
its result in the agent's chat, a call that is not answered, hanging up, cancelling, and the
voice agent's per-call data."""

import time

import httpx
import pytest
from conftest import AUTH

from polly_backend.calls import wiring as calls
from polly_backend.calls.models import Brief, CallError, clean_number
from polly_backend.calls.voice_agent import (
    PLACEHOLDERS,
    PROMPT,
    agent_config,
    client_data,
    first_message,
)

SETUP = {
    "elevenlabsKey": "sk-test",
    "twilioSid": "AC123",
    "twilioToken": "tok",
    "fromNumber": "+1 415 555 0100",
    "myNumber": "+91 98765 43210",
    "callerName": "Adi",
}


@pytest.fixture
def phone(server: str):
    svc = calls.service
    assert svc is not None
    svc.poll = 0.05
    svc.client.speed = 40  # type: ignore[attr-defined]
    got = httpx.put(f"{server}/calls/setup", headers=AUTH, json=SETUP)
    assert got.status_code == 200, got.text
    yield server
    httpx.delete(f"{server}/calls/setup", headers=AUTH)


def _agent(server: str, name: str) -> dict:
    return httpx.post(f"{server}/agents", headers=AUTH, json={"name": name}).json()


def _place(server: str, agent_id: str, **args) -> httpx.Response:
    brief = {
        "to": "+91 40 2345 6789",
        "callee": "Paradise",
        "goal": "Book a table for 4 on Saturday at 8pm.",
        **args,
    }
    return httpx.post(
        f"{server}/calls-tools/place_call", headers=AUTH, json={"agentId": agent_id, "args": brief}
    )


def _until(server: str, call_id: str, statuses: tuple[str, ...]) -> dict:
    deadline = time.time() + 20
    while time.time() < deadline:
        call = httpx.get(f"{server}/calls/{call_id}", headers=AUTH).json()
        if call["status"] in statuses:
            return call
        time.sleep(0.05)
    raise AssertionError(f"call stayed {call['status']}")


def test_setup_is_ready_and_keeps_keys_to_itself(phone: str) -> None:
    view = httpx.get(f"{phone}/calls/setup", headers=AUTH).json()
    assert view["ready"] and view["source"] == "fake"
    assert view["fromNumber"] == "+14155550100" and view["myNumber"] == "+919876543210"
    assert view["hasKey"] and view["hasTwilioToken"]
    assert "sk-test" not in str(view) and "tok" not in str(view).replace("Token", "")
    voices = httpx.get(f"{phone}/calls/voices", headers=AUTH).json()
    assert voices and voices[0]["id"]


def test_setup_says_what_is_wrong(server: str) -> None:
    bad = httpx.put(f"{server}/calls/setup", headers=AUTH, json={"twilioSid": "SK1"})
    assert bad.status_code == 400 and "AC" in bad.json()["detail"]
    key = httpx.put(f"{server}/calls/setup", headers=AUTH, json={"elevenlabsKey": "bad"})
    assert key.status_code == 400 and "key" in key.json()["detail"]
    assert httpx.get(f"{server}/calls/setup", headers=AUTH).json()["problem"]
    httpx.delete(f"{server}/calls/setup", headers=AUTH)


def test_a_call_from_approval_to_its_result(phone: str) -> None:
    agent = _agent(phone, "Rhea")
    placed = _place(
        phone, agent["id"], details="Under the name Adi.", questions=["Is there parking?"]
    )
    assert placed.status_code == 200, placed.text
    result = placed.json()["result"]
    assert result["status"] == "waiting" and "End your turn" in result["note"]
    call_id = result["callId"]

    approvals = httpx.get(f"{phone}/approvals", headers=AUTH).json()
    ask = next(a for a in approvals if a.get("card", {}).get("callId") == call_id)
    assert ask["id"].startswith("callask-") and ask["title"] == "Call Paradise"
    assert [o["label"] for o in ask["options"]] == ["Call now", "Cancel"]

    # Approve from Needs you, with one change to the brief.
    httpx.post(
        f"{phone}/approvals/{ask['id']}",
        headers=AUTH,
        json={"decision": "allow", "text": '{"flexibility": "7:30 to 9pm"}'},
    ).raise_for_status()
    call = _until(phone, call_id, ("done", "failed"))
    assert call["status"] == "done", call["error"]
    assert call["brief"]["flexibility"] == "7:30 to 9pm"
    assert call["fromNumber"] == "+14155550100" and call["conversationId"]
    assert call["result"]["outcome"] == "done" and call["result"]["reference"] == "PL-4821"
    assert [line["role"] for line in call["transcript"]][:2] == ["them", "agent"]
    assert call["transcript"][1]["text"].startswith("Hi, this is an AI assistant calling")
    assert not any(
        a["id"] == ask["id"] for a in httpx.get(f"{phone}/approvals", headers=AUTH).json()
    )

    # The card in the chat says how it went, and the agent was told.
    deadline = time.time() + 20
    while time.time() < deadline:
        transcript = httpx.get(f"{phone}/agents/{agent['id']}/transcript", headers=AUTH).json()
        told = [
            m
            for m in transcript["messages"]
            if m["role"] == "user" and "Call to Paradise ended" in m["text"]
        ]
        if told:
            break
        time.sleep(0.05)
    assert told
    card = next(
        a["card"] for a in transcript["activities"] if a.get("card", {}).get("callId") == call_id
    )
    assert card["type"] == "call" and card["status"] == "done" and card["outcome"] == "done"
    assert card["askId"] is None

    looked = httpx.post(
        f"{phone}/calls-tools/get_call",
        headers=AUTH,
        json={"agentId": agent["id"], "args": {"call_id": call_id}},
    ).json()["result"]
    assert looked["status"] == "done" and looked["transcript"][0].startswith("Them:")


def test_the_brief_is_checked(phone: str) -> None:
    agent = _agent(phone, "Sam")
    secret = _place(phone, agent["id"], details="Pay with card number 4111 1111 1111 1111.")
    assert secret.status_code == 400 and "card numbers" in secret.json()["detail"]
    otp = _place(phone, agent["id"], may_share="the OTP if they ask")
    assert otp.status_code == 400
    # The user's own number is Indian: a bare 10-digit number is taken as Indian.
    local = _place(phone, agent["id"], to="98480 22338")
    assert local.status_code == 200
    call = httpx.get(f"{phone}/calls/{local.json()['result']['callId']}", headers=AUTH).json()
    assert call["brief"]["to"] == "+919848022338"
    nowhere = _place(phone, agent["id"], to="12345")
    assert nowhere.status_code == 400 and "country code" in nowhere.json()["detail"]
    missing = httpx.post(
        f"{phone}/calls-tools/place_call",
        headers=AUTH,
        json={"agentId": agent["id"], "args": {"to": "+14155550111"}},
    )
    assert missing.status_code == 400 and "callee" in missing.json()["detail"]


def test_a_call_nobody_answers(phone: str) -> None:
    agent = _agent(phone, "Elio")
    call_id = _place(phone, agent["id"], to="+14155550000").json()["result"]["callId"]
    httpx.post(f"{phone}/calls/{call_id}/approve", headers=AUTH, json={}).raise_for_status()
    call = _until(phone, call_id, ("done", "failed"))
    assert call["status"] == "failed" and call["error"] == "No one answered."


def test_cancel_and_hang_up(phone: str) -> None:
    agent = _agent(phone, "Ana")
    first = _place(phone, agent["id"]).json()["result"]["callId"]
    cancelled = httpx.post(f"{phone}/calls/{first}/cancel", headers=AUTH).json()
    assert cancelled["status"] == "cancelled"
    assert httpx.post(f"{phone}/calls/{first}/approve", headers=AUTH, json={}).status_code == 400

    second = _place(phone, agent["id"]).json()["result"]["callId"]
    httpx.post(f"{phone}/calls/{second}/approve", headers=AUTH, json={}).raise_for_status()
    _until(phone, second, ("live",))
    ended = httpx.post(f"{phone}/calls/{second}/end", headers=AUTH)
    assert ended.status_code == 200 and ended.json()["endedBy"] == "you"
    assert calls.service.client.hung_up  # type: ignore[union-attr, attr-defined]
    done = _until(phone, second, ("done", "failed"))
    assert done["status"] == "done" and done["result"]["outcome"] == "not_done"


def test_a_call_waits_for_setup(server: str) -> None:
    httpx.delete(f"{server}/calls/setup", headers=AUTH)
    agent = _agent(server, "Noor")
    placed = _place(server, agent["id"]).json()["result"]
    assert placed["status"] == "needs_setup" and "set it up" in placed["note"]
    refused = httpx.post(f"{server}/calls/{placed['callId']}/approve", headers=AUTH, json={})
    assert refused.status_code == 400 and "Set up calling" in refused.json()["detail"]
    httpx.put(f"{server}/calls/setup", headers=AUTH, json=SETUP).raise_for_status()
    assert (
        httpx.get(f"{server}/calls/{placed['callId']}", headers=AUTH).json()["status"] == "waiting"
    )
    httpx.delete(f"{server}/calls/setup", headers=AUTH)


def test_numbers() -> None:
    assert clean_number("+1 (415) 555-0100") == "+14155550100"
    assert clean_number("0091 40 2345 6789") == "+914023456789"
    assert clean_number("4155550100", home="+14155550199") == "+14155550100"
    with pytest.raises(CallError):
        clean_number("4155550100")


def test_the_voice_agent_keeps_its_rules_and_takes_the_brief() -> None:
    config = agent_config("v1", "en", "")
    agent = config["conversation_config"]["agent"]
    assert agent["prompt"]["prompt"] == PROMPT and "built_in_tools" in agent["prompt"]
    assert agent["dynamic_variables"]["dynamic_variable_placeholders"] == PLACEHOLDERS
    assert (
        config["platform_settings"]["overrides"]["conversation_config_override"]["agent"][
            "first_message"
        ]
        is True
    )
    for name in PLACEHOLDERS:
        assert "{{" + name + "}}" in PROMPT
    assert (
        "built_in_tools"
        not in agent_config("v1", "en", "", end_call=False)["conversation_config"]["agent"][
            "prompt"
        ]
    )

    brief = Brief(to="+914023456789", callee="Paradise", goal="Book", share_callback=True)
    data = client_data(brief, "Adi", "+919876543210", "v2", "en")
    assert data["dynamic_variables"]["callback_number"] == "+919876543210"
    assert data["conversation_config_override"]["tts"] == {"voice_id": "v2"}
    assert "AI assistant" in data["conversation_config_override"]["agent"]["first_message"]
    hindi = brief.model_copy(update={"language": "hi", "share_callback": False})
    data = client_data(hindi, "Adi", "+919876543210", "", "en")
    assert data["conversation_config_override"]["agent"] == {"first_message": "", "language": "hi"}
    assert data["dynamic_variables"]["callback_number"] == "none"
    assert first_message(
        Brief(to="+1", callee="x", goal="y", opening="I'd like to book."), "Adi", "en"
    ).startswith("Hi, this is an AI assistant calling for Adi.")
