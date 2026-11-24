"""`risk()` against the fixture that `PollyTests/RiskGuardTests.swift` also reads."""

import json
from pathlib import Path

import pytest

from polly_backend.companion import risk as risk_mod
from polly_backend.companion.risk import Action, Context, has_danger, normal_keys, risk

FIXTURE = Path(__file__).parents[2] / "apps/macos/PollyTests/Fixtures/companion_risk.json"
TABLE = json.loads(FIXTURE.read_text(encoding="utf-8"))


def _action(raw: dict) -> Action:
    return Action(
        op=raw["op"], app=raw["app"], bundle=raw.get("bundle", ""), label=raw.get("label", ""),
        text=raw.get("text", ""), keys=raw.get("keys", ""), secure=raw.get("secure", False),
        point=raw.get("point", False),
    )  # fmt: skip


@pytest.mark.parametrize("case", TABLE["cases"], ids=lambda c: c["name"])
def test_risk_matches_the_shared_fixture(case: dict) -> None:
    ctx = case["context"]
    got = risk(_action(case["action"]), Context(ctx.get("appAllowed", False), tuple(ctx.get("denyApps", []))))
    assert (got.cls, got.why) == (case["expect"], case["why"])


def test_the_fixture_covers_every_class_and_rule() -> None:
    seen = {(c["expect"], c["why"]) for c in TABLE["cases"]}
    for pair in [
        ("allow", "ok"), ("allow", "read"), ("deny", "deny-app"), ("deny", "secure-field"),
        ("ask", "new-app"), ("ask", "consequence"), ("ask", "sends"), ("ask", "shell"),
        ("ask", "settings"), ("ask", "unseen-target"), ("ask", "key-consequence"), ("ask", "unknown-op"),
    ]:  # fmt: skip
        assert pair in seen


def test_words_are_whole_words() -> None:
    assert has_danger("Send") and has_danger("  SEND-now ") and has_danger("Sign-in")
    assert not has_danger("Sender") and not has_danger("Resend list") and not has_danger("Postal code")
    assert normal_keys("⌘Return") == ["cmd", "return"]
    assert normal_keys("Command+Shift+Q") == ["cmd", "shift", "q"]


def test_the_native_bridge_asks_the_one_table_not_a_second_one() -> None:
    from polly_backend.companion import native

    assert not hasattr(native, "OP_CLASSES")
    assert {op: native.risk_class(op) for op in risk_mod.OPS} == {
        op: ("allow" if op == "snapshot" else "ask") for op in risk_mod.OPS
    }
    assert native.risk_class("something_new") == "ask"
