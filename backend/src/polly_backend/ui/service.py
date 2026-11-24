"""Puts `polly-ui` cards into an agent's chat and takes the user's answers to its asks."""

import json
import logging
from typing import Any

from ..agents.manager import AgentManager
from ..agents.models import Activity, AgentRecord, Decide, new_id, now
from . import cards

log = logging.getLogger(__name__)

ASK_PREFIX = "uiask-"


class UiService:
    def __init__(self, manager: AgentManager) -> None:
        self.manager = manager
        # Asks still waiting for the user, by id: who asked and which card step shows them.
        self.asks: dict[str, dict[str, Any]] = {}

    # --- Tools ---------------------------------------------------------------------------------

    def call(self, record: AgentRecord, name: str, args: dict) -> dict:
        build = cards.BUILD.get(name)
        if build is None:
            raise cards.CardError(f"There is no tool {name!r}.")
        card = build(args)
        rt = self.manager.agents.get(record.id)
        if rt is None:
            raise cards.CardError("There is no such agent.")
        ask_id = new_id(ASK_PREFIX.rstrip("-")) if name in cards.ASKS else None
        if ask_id is not None:
            card["askId"] = ask_id
        step = Activity(
            id=new_id("card"), kind="card", title=card["title"], status="done", card=card
        )
        if ask_id is not None:
            self.asks[ask_id] = {
                "agentId": record.id,
                "activityId": step.id,
                "card": card,
                "ts": now(),
            }
        rt.activity(step)
        if name in cards.ASKS:
            self.manager.hub.publish(
                {"type": "approval.requested", "approval": self._approval(card["askId"])}
            )
            return {
                "asked": True,
                "note": "Shown to the user. Their answer comes as their next message: end your turn now.",
            }
        return {"shown": True}

    # --- Asks as approvals (Needs you, the chat) -----------------------------------------------

    def _approval(self, ask_id: str) -> dict:
        ask = self.asks[ask_id]
        card = ask["card"]
        return {
            "id": ask_id,
            "agentId": ask["agentId"],
            "kind": "question",
            "title": card["title"],
            "detail": card.get("note", ""),
            "options": [],
            "card": card,
            "ts": ask["ts"],
        }

    def pending(self) -> list[dict]:
        return [self._approval(ask_id) for ask_id in self.asks]

    def resolve(self, approval_id: str, body: Decide) -> bool:
        """`POST /approvals/{id}` for an ask card. `text` is the answer as JSON (an option, a
        list of options, or a form's values by label), or plain words from Needs you."""
        ask = self.asks.get(approval_id)
        if ask is None:
            return False
        card = ask["card"]
        answer = _read_answer(card, body.text if body.text is not None else body.decision)
        del self.asks[approval_id]
        agent_id = ask["agentId"]
        rt = self.manager.agents.get(agent_id)
        if rt is not None:
            step = next((a for a in rt.transcript.activities if a.id == ask["activityId"]), None)
            if step is not None and step.card is not None:
                rt.activity(step.model_copy(update={"card": {**step.card, "answer": answer}}))
        self.manager.hub.publish(
            {
                "type": "approval.resolved",
                "id": approval_id,
                "approvalId": approval_id,
                "agentId": agent_id,
                "decision": "answer",
            }
        )
        if rt is not None:
            self.manager.send(agent_id, cards.answer_text(card, answer))
        return True

    def forget(self, agent_id: str) -> None:
        """An agent was removed: its asks go with it."""
        for ask_id in [k for k, a in self.asks.items() if a["agentId"] == agent_id]:
            del self.asks[ask_id]
            self.manager.hub.publish(
                {
                    "type": "approval.resolved",
                    "id": ask_id,
                    "approvalId": ask_id,
                    "agentId": agent_id,
                    "decision": "cancelled",
                }
            )


def _read_answer(card: dict, raw: str | None) -> Any:
    text = (raw or "").strip()
    try:
        value: Any = json.loads(text) if text else ""
    except ValueError:
        value = text
    kind = card.get("type")
    if kind == "choice":
        options = card.get("options", [])
        picked = value if isinstance(value, list) else [value]
        chosen = [p for p in picked if isinstance(p, str) and p in options]
        if chosen and card.get("multiple"):
            return chosen
        if chosen:
            return chosen[0]
        # Words typed in Needs you instead of a pick.
        return text
    if kind == "form" and isinstance(value, dict):
        labels = {f["label"] for f in card.get("fields", [])}
        return {
            k: v for k, v in value.items() if k in labels and isinstance(v, (str, int, float, bool))
        }
    return value if isinstance(value, str) else text
