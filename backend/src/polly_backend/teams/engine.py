"""The agent engine, as the team service uses it (`gateway.AgentGateway`)."""

import logging
from pathlib import Path

from ..agents.manager import AgentManager, NotFound
from ..agents.models import Activity, CreateAgent, new_id
from ..agents.models import AgentRecord as EngineRecord
from ..agents.models import Desk as EngineDesk
from .models import AgentRecord

log = logging.getLogger("polly.teams")


def _record(record: EngineRecord) -> AgentRecord:
    return AgentRecord.model_validate(record.wire())


class EngineGateway:
    def __init__(self, manager: AgentManager) -> None:
        self.manager = manager

    async def create_agent(self, record: AgentRecord) -> AgentRecord:
        desk = EngineDesk(level=record.desk.level, index=record.desk.index) if record.desk else None
        return _record(
            self.manager.create(
                CreateAgent(
                    name=record.name,
                    harness=record.harness,
                    appearance=record.appearance,
                    instructions=record.instructions,
                    role=record.role,
                    title=record.title,
                    team_id=record.teamId,
                    desk=desk,
                )
            )
        )

    async def remove_agent(self, agent_id: str) -> None:
        try:
            await self.manager.remove(agent_id)
        except NotFound:
            pass

    async def prompt(
        self, agent_id: str, text: str, saved: str | None = None, files: list[Path] | None = None
    ) -> str:
        rt = self.manager.agents.get(agent_id)
        if rt is None:
            return ""
        before = {m.id for m in rt.transcript.messages}
        await self.manager.prompt(agent_id, text, saved=saved, files=files)
        # What the agent said in this turn: messages that are new since the prompt. The next
        # turn cannot have started yet, as this one held the agent's lock until now.
        said = [m for m in rt.transcript.messages if m.id not in before and m.role == "agent"]
        return said[-1].text.strip() if said else ""

    async def cancel(self, agent_id: str) -> None:
        try:
            await self.manager.cancel(agent_id)
        except NotFound:
            pass

    def busy(self, agent_id: str) -> bool:
        rt = self.manager.agents.get(agent_id)
        return rt is not None and (rt.turn is not None or rt.lock.locked())

    def get_agent(self, agent_id: str) -> AgentRecord | None:
        rt = self.manager.agents.get(agent_id)
        return _record(rt.record) if rt else None

    def list_agents(self) -> list[AgentRecord]:
        return [_record(r) for r in self.manager.all()]

    def show_card(self, agent_id: str, card: dict) -> str | None:
        rt = self.manager.agents.get(agent_id)
        if rt is None:
            return None
        step = Activity(
            id=new_id("card"), kind="card", title=card.get("title", ""), status="done", card=card
        )
        rt.activity(step)
        return step.id

    def update_card(self, agent_id: str, card_id: str, card: dict) -> None:
        rt = self.manager.agents.get(agent_id)
        if rt is None:
            return
        step = next((a for a in rt.transcript.activities if a.id == card_id), None)
        if step is not None:
            rt.activity(step.model_copy(update={"card": card}))
            self.manager._save_transcript(rt)

    def make_space(self, owner_id: str, html: str, title: str, by: str) -> str | None:
        from ..spaces import wiring as spaces_wiring

        svc = spaces_wiring.service
        if svc is None:
            return None
        return svc.write(owner_id, "group", html, by=by, title=title, note="Made the team's board.").id

    def grant_apps(self, agent_id: str, apps: list[str]) -> list[str]:
        from ..apps import catalog
        from ..apps import wiring as apps_wiring
        from ..apps.models import Subject

        installed = apps_wiring.installed
        if installed is None:
            return []
        granted = []
        for slug in apps:
            if catalog.find(slug) is None:
                continue
            try:
                # Reading needs no ask; anything that writes or sends still asks the user.
                installed.gate.add_grant(Subject(kind="agent", id=agent_id), slug, "read", "always")
                granted.append(slug)
            except Exception:
                log.exception("granting %s to %s failed", slug, agent_id)
        return granted
