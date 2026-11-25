"""The owner's profile: saved from the onboarding, told to every agent in the first prompt and
once more after a change."""

import httpx
import pytest
from conftest import AUTH
from test_answers import _ask

from polly_backend.chief import settings_store


@pytest.fixture(autouse=True)
def fresh_profile():
    def clear() -> None:
        value = settings_store._read()
        value.pop("profile", None)
        settings_store._write(value)

    clear()
    yield
    clear()


def test_the_profile_starts_empty_and_saves_what_changes(server: str) -> None:
    got = httpx.get(f"{server}/settings/profile", headers=AUTH).json()
    assert got == {"name": "", "callMe": "", "work": "", "focus": [], "about": "", "timezone": "", "rules": "", "avatar": ""}
    saved = httpx.put(
        f"{server}/settings/profile",
        headers=AUTH,
        json={"name": "  Adithya ", "callMe": "Adi", "focus": ["Code", " Code", "Design", ""], "avatar": "Male_Adult_09"},
    ).json()
    assert saved["name"] == "Adithya" and saved["callMe"] == "Adi" and saved["focus"] == ["Code", "Design"]
    # A later change keeps the rest.
    again = httpx.put(f"{server}/settings/profile", headers=AUTH, json={"work": "Founder"}).json()
    assert again["name"] == "Adithya" and again["work"] == "Founder" and again["avatar"] == "Male_Adult_09"
    assert httpx.put(f"{server}/settings/profile", headers=AUTH, json={"name": "x" * 61}).status_code == 422


def test_agents_are_told_who_the_user_is(server: str) -> None:
    httpx.put(
        f"{server}/settings/profile",
        headers=AUTH,
        json={"name": "Adithya", "callMe": "Adi", "work": "Founder", "timezone": "Asia/Kolkata", "rules": "Never send email without asking."},
    )
    agent = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Noor"}).json()
    try:
        first = _ask(server, agent["id"], "who am i")
        assert first == "- Their name is Adithya. Call them Adi. | - What they do: Founder. | - Their time zone: Asia/Kolkata. | Never send email without asking."
        assert _ask(server, agent["id"], "who am i") == "nothing"
        # A change reaches a running session once, with the next message.
        httpx.put(f"{server}/settings/profile", headers=AUTH, json={"callMe": "Boss"})
        assert _ask(server, agent["id"], "who am i").startswith("- Their name is Adithya. Call them Boss.")
        assert _ask(server, agent["id"], "who am i") == "nothing"
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)
