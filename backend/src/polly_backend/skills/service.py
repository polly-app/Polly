"""The office's skills: the library the user keeps, which agents have which skill, what each
session is told, the tools agents read and write skills with, and the skills agents write.

A skill an agent writes is a draft. A new skill, or a change to a skill someone else wrote, waits
for the user as a card in the agent's chat (and in Needs you); a change to one of the agent's own
skills is saved at once and its card offers Undo."""

import contextlib
import json
import re
import threading
import time
from pathlib import Path
from typing import Any

from ..agents.manager import AgentManager, BadRequest
from ..agents.models import Activity, AgentRecord, Decide, new_id
from .models import (
    BODY_LIMIT,
    DESCRIPTION_LIMIT,
    WHY_LIMIT,
    ChangeSkill,
    Draft,
    DraftEdit,
    Importable,
    ImportSkill,
    NewSkill,
    SkillDetail,
    SkillInfo,
    SkillState,
    slug_of,
    valid_name,
)
from .store import SKILL_FILE, SkillStore, name_for, split, text_of

ASK_PREFIX = "skillask-"
# How many skills an agent may have waiting for the user at once, and save in an hour.
OPEN_DRAFTS = 3
SAVES_PER_HOUR = 10
# How many skills a session's first prompt lists, and how much of each description.
PREAMBLE_SKILLS = 40
PREAMBLE_DESCRIPTION = 300
# How much of a draft's how-to its chat card carries.
CARD_BODY = 20_000
# Drafts kept once decided.
DRAFTS_KEPT = 200

# Other tools' skills folders, offered for import: (label, folder under the home folder).
SKILL_HOMES: list[tuple[str, str]] = [
    ("Claude Code", ".claude/skills"),
    ("Agent Skills", ".agents/skills"),
    ("Codex", ".codex/skills"),
    ("Cursor", ".cursor/skills"),
    ("Kiro", ".kiro/skills"),
    ("Gemini CLI", ".gemini/skills"),
    ("OpenCode", ".config/opencode/skills"),
    ("Hermes", ".hermes/skills"),
]

# What looks like a key, token or password, which never goes in a skill.
_SECRET = re.compile(
    r"(sk-(ant-|or-|proj-)?[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}"
    r"|xox[abposr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)"
)

HOW_TO = """How to use skills (the `polly-skills` tools):
- Before a task, look at this list. When a skill fits, read it with read_skill first and follow
  it; its files (scripts, templates) are in the folder read_skill gives.
- When you work out how to do a task that will come up again (it took many steps or a few tries,
  or the user corrected how it should be done), save the method with save_skill: a short name,
  one line on when to use it, then the steps, the pitfalls and how to check the result. Write it
  so any agent can follow it, without this conversation.
- When a skill you used was wrong or missing a step, save_skill it again under its name with the
  whole new text. Changes to your own skills are saved at once; a new skill, or a change to
  someone else's, waits for the user's OK, so carry on with your work meanwhile.
- Never put passwords, keys, codes or personal details in a skill."""


def looks_secret(text: str) -> bool:
    """Whether text holds something that looks like a key, token or private key."""
    return bool(text) and _SECRET.search(text) is not None


class SkillError(Exception):
    """A refused change, in words the user or agent can act on."""


def _now() -> float:
    return time.time()


class SkillService:
    def __init__(self, store: SkillStore, manager: AgentManager) -> None:
        self.store = store
        self.manager = manager
        self.lock = threading.RLock()
        self.state: dict[str, SkillState] = store.load_state()
        self.drafts: list[Draft] = store.load_drafts()

    # --- Helpers -----------------------------------------------------------------------------

    def _changed(self) -> None:
        self.manager.hub.publish({"type": "skills.updated"})

    def _save_state(self) -> None:
        names = set(self.store.names())
        self.state = {k: v for k, v in self.state.items() if k in names}
        self.store.save_state(self.state)

    def _state_of(self, name: str) -> SkillState:
        st = self.state.get(name)
        if st is None:
            # A folder dropped in by hand: the user's, for everyone.
            st = SkillState(by="user", everyone=True)
            with contextlib.suppress(OSError):
                mtime = (self.store.folder(name) / SKILL_FILE).stat().st_mtime
                st.created_at = st.updated_at = mtime
            self.state[name] = st
        return st

    def _name(self, name: str) -> str:
        name = name.strip()
        if not self.store.exists(name):
            raise SkillError(f"There is no skill called {name!r}.")
        return name

    def _new_name(self, wanted: str) -> str:
        name = slug_of(wanted)
        if not valid_name(name):
            raise SkillError("Give the skill a name with letters or numbers in it.")
        return name

    def _agent_ids(self, ids: list[str]) -> list[str]:
        return [i for i in dict.fromkeys(ids) if i in self.manager.agents]

    @staticmethod
    def _clean_description(text: str) -> str:
        text = text_of(text)
        if not text:
            raise SkillError("Say in a line what the skill is for and when to use it.")
        return text[:DESCRIPTION_LIMIT]

    @staticmethod
    def _check_secrets(*texts: str) -> None:
        for t in texts:
            if t and _SECRET.search(t):
                raise SkillError(
                    "That looks like a key or token. Keep passwords, keys and codes out of skills: "
                    "say where to find them instead (the Vault, the app's sign-in)."
                )

    def _info(self, name: str, meta: dict[str, Any] | None = None) -> SkillInfo:
        if meta is None:
            meta, _ = self.store.read(name)
        st = self._state_of(name)
        return SkillInfo(
            name=name,
            description=text_of(meta.get("description")),
            by=st.by,
            created_at=st.created_at,
            updated_at=st.updated_at,
            changed_by=st.changed_by,
            everyone=st.everyone,
            agents=[a for a in st.agents if a in self.manager.agents],
            uses=st.uses,
            last_used=st.last_used,
            source=st.source,
            files=len(self.store.files(name)),
            versions=len(self.store.versions(name)),
        )

    # --- The library -------------------------------------------------------------------------

    def all(self) -> list[SkillInfo]:
        with self.lock:
            out = []
            for name in self.store.names():
                try:
                    out.append(self._info(name))
                except OSError:
                    continue
            return out

    def detail(self, name: str) -> SkillDetail:
        with self.lock:
            name = self._name(name)
            meta, body = self.store.read(name)
            info = self._info(name, meta)
            return SkillDetail(
                **info.model_dump(),
                body=body,
                path=str(self.store.folder(name)),
                file_list=self.store.files(name),
            )

    def has(self, name: str, agent_id: str) -> bool:
        st = self.state.get(name) or SkillState()
        return st.everyone or agent_id in st.agents

    def for_agent(self, agent_id: str) -> list[SkillInfo]:
        return [s for s in self.all() if s.everyone or agent_id in s.agents]

    def create(self, body: NewSkill, by: str = "user") -> SkillDetail:
        with self.lock:
            name = self._new_name(body.name)
            if self.store.exists(name):
                raise SkillError(f"There is already a skill called {name!r}.")
            description = self._clean_description(body.description)
            self._check_secrets(description, body.body)
            self.store.write(name, {"description": description}, body.body, keep=False)
            now = _now()
            self.state[name] = SkillState(
                by=by,
                created_at=now,
                updated_at=now,
                changed_by=by,
                everyone=body.everyone,
                agents=self._agent_ids(body.agents),
            )
            self._save_state()
        self._changed()
        return self.detail(name)

    def change(self, name: str, body: ChangeSkill, by: str = "user") -> SkillDetail:
        with self.lock:
            name = self._name(name)
            st = self._state_of(name)
            meta, old_body = self.store.read(name)
            text_changed = False
            if body.description is not None:
                description = self._clean_description(body.description)
                text_changed |= description != text_of(meta.get("description"))
                meta["description"] = description
            new_body = old_body if body.body is None else body.body
            text_changed |= new_body.strip() != old_body.strip()
            self._check_secrets(text_of(meta.get("description")), new_body if text_changed else "")
            if body.name is not None:
                wanted = self._new_name(body.name)
                if wanted != name:
                    if self.store.exists(wanted):
                        raise SkillError(f"There is already a skill called {wanted!r}.")
                    self.store.rename(name, wanted)
                    self.state[wanted] = self.state.pop(name, st)
                    self._rename_drafts(name, wanted)
                    name = wanted
                    text_changed = True
            if text_changed:
                self.store.write(name, meta, new_body)
                st.updated_at = _now()
                st.changed_by = by
                self._refresh(name)
            if body.everyone is not None:
                st.everyone = body.everyone
            if body.agents is not None:
                st.agents = self._agent_ids(body.agents)
            self.state[name] = st
            self._save_state()
        self._changed()
        return self.detail(name)

    def remove(self, name: str) -> None:
        with self.lock:
            name = self._name(name)
            self.store.remove(name)
            self.state.pop(name, None)
            self._save_state()
            self._refresh(name)
            for d in self.drafts:
                if d.status == "waiting" and d.kind == "change" and d.name == name:
                    self._decide(d, "declined")
            self.store.save_drafts(self.drafts)
        self._changed()

    def undo(self, name: str) -> SkillDetail:
        """Puts back the version before the latest change."""
        with self.lock:
            name = self._name(name)
            versions = self.store.versions(name)
            if not versions:
                raise SkillError("There is no earlier version to go back to.")
            self.store.restore(name, versions[-1])
            st = self._state_of(name)
            st.updated_at = _now()
            st.changed_by = "user"
            self._save_state()
            self._refresh(name)
        self._changed()
        return self.detail(name)

    def used(self, name: str) -> None:
        with self.lock:
            st = self._state_of(name)
            st.uses += 1
            st.last_used = _now()
            self._save_state()

    def forget_agent(self, agent_id: str) -> None:
        """An agent left: it no longer has skills, and what it had waiting is dropped."""
        with self.lock:
            had = [st for st in self.state.values() if agent_id in st.agents]
            for st in had:
                st.agents = [a for a in st.agents if a != agent_id]
            waiting = [d for d in self.drafts if d.agent_id == agent_id and d.status == "waiting"]
            for d in waiting:
                self._decide(d, "declined", show=False)
            if not had and not waiting:
                return
            self._save_state()
            self.store.save_drafts(self.drafts)
        self._changed()

    def add_shared(
        self, name: str, description: str, body: str, files: dict[str, str], agent_id: str, source: str
    ) -> str:
        """A skill that came with an agent shared by a link, given to that agent. The same skill
        already here is given to it as it is; a different one with the same name is added under
        a new name. Returns the name it has here."""
        description = self._clean_description(description)
        self._check_secrets(description, body, *files.values())
        with self.lock:
            wanted = self._new_name(name)
            candidate = wanted
            for n in range(2, 100):
                if not self.store.exists(candidate):
                    break
                meta, old_body = self.store.read(candidate)
                if old_body.strip() == body.strip() and text_of(meta.get("description")) == description:
                    st = self._state_of(candidate)
                    if not st.everyone and agent_id not in st.agents:
                        st.agents = self._agent_ids([*st.agents, agent_id])
                        self._save_state()
                        self._changed()
                    return candidate
                candidate = f"{wanted[: 64 - len(str(n)) - 1]}-{n}"
            else:
                raise SkillError(f"There are too many skills called {wanted!r}.")
            self.store.write(candidate, {"description": description}, body, keep=False)
            folder = self.store.folder(candidate).resolve()
            for rel, text in files.items():
                target = (folder / rel).resolve()
                if not target.is_relative_to(folder) or target == folder or rel == SKILL_FILE:
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(text, encoding="utf-8")
            now = _now()
            self.state[candidate] = SkillState(
                by="user",
                created_at=now,
                updated_at=now,
                everyone=False,
                agents=self._agent_ids([agent_id]),
                source=source,
            )
            self._save_state()
        self._changed()
        return candidate

    def text_files(self, name: str, limit: int = 100_000) -> tuple[dict[str, str], list[str]]:
        """A skill's text files beside SKILL.md (for sharing), and the ones left out (binary or
        too big)."""
        out: dict[str, str] = {}
        left: list[str] = []
        for rel in self.store.files(name):
            try:
                text = self.store.read_file(name, rel)
            except ValueError:
                left.append(rel)
                continue
            if len(text) > limit or "(cut at " in text[-200:]:
                left.append(rel)
                continue
            out[rel] = text
        return out, left

    # --- Import ------------------------------------------------------------------------------

    def importable(self) -> list[Importable]:
        home = Path.home()
        taken = set(self.store.names())
        out: list[Importable] = []
        seen: set[str] = set()
        for label, rel in SKILL_HOMES:
            base = home / rel
            if not base.is_dir():
                continue
            for skill_md in _skill_files(base):
                folder = skill_md.parent
                key = str(folder.resolve())
                if key in seen:
                    continue
                seen.add(key)
                try:
                    meta, _ = split(skill_md.read_text(encoding="utf-8", errors="replace"))
                except OSError:
                    continue
                name = name_for(meta, folder)
                if not name:
                    continue
                out.append(
                    Importable(
                        path=str(folder),
                        name=name,
                        description=text_of(meta.get("description"))[:DESCRIPTION_LIMIT],
                        where=label,
                        taken=name in taken,
                    )
                )
        return out

    def import_skill(self, body: ImportSkill) -> SkillDetail:
        source = Path(body.path).expanduser()
        if not source.is_absolute():
            raise SkillError("Give the folder's full path.")
        source = source.resolve()
        if source.is_file() and source.name == SKILL_FILE:
            source = source.parent
        if not (source / SKILL_FILE).is_file():
            raise SkillError(f"There is no {SKILL_FILE} in {source}.")
        if source.is_relative_to(self.store.root.resolve()):
            raise SkillError("That skill is already in Polly.")
        meta, body_text = split((source / SKILL_FILE).read_text(encoding="utf-8", errors="replace"))
        name = name_for(meta, source)
        if not valid_name(name):
            raise SkillError("That skill has no usable name.")
        with self.lock:
            if self.store.exists(name):
                raise SkillError(f"There is already a skill called {name!r}.")
            try:
                self.store.import_folder(source, name)
            except (OSError, ValueError) as e:
                raise SkillError(str(e) or "The folder could not be copied.") from e
            # Its own frontmatter stays; the name follows the folder, a missing description is
            # filled from the first line of the how-to.
            description = text_of(meta.get("description")) or text_of(
                next((ln for ln in body_text.splitlines() if ln.strip()), name)
            ).lstrip("# ")
            self.store.write(name, {**meta, "description": description[:DESCRIPTION_LIMIT]}, body_text, keep=False)
            now = _now()
            self.state[name] = SkillState(
                by="user",
                created_at=now,
                updated_at=now,
                everyone=body.everyone,
                agents=self._agent_ids(body.agents),
                source=str(source),
            )
            self._save_state()
        self._changed()
        return self.detail(name)

    # --- What a session is told ----------------------------------------------------------------

    def digest(self, record: AgentRecord) -> str:
        mine = sorted(self.for_agent(record.id), key=lambda s: (-s.uses, s.name))
        if not mine:
            return "Skills: you have none yet.\n\n" + HOW_TO
        lines = ["Skills you have (step-by-step how-tos kept by Polly):"]
        for s in mine[:PREAMBLE_SKILLS]:
            d = s.description
            if len(d) > PREAMBLE_DESCRIPTION:
                d = d[: PREAMBLE_DESCRIPTION - 1] + "…"
            lines.append(f"- {s.name}: {d}")
        if len(mine) > PREAMBLE_SKILLS:
            lines.append(f"({len(mine) - PREAMBLE_SKILLS} more: use list_skills)")
        return "\n".join(lines) + "\n\n" + HOW_TO

    # --- Tools ---------------------------------------------------------------------------------

    def tool_list(self, agent_id: str) -> dict:
        mine = self.for_agent(agent_id)
        return {
            "skills": [{"name": s.name, "description": s.description} for s in mine],
            "note": "Read one with read_skill before you use it." if mine else "You have no skills yet.",
        }

    def tool_read(self, agent_id: str, name: str, file: str = "") -> dict:
        name = slug_of(name) if not valid_name(name.strip()) else name.strip()
        if not self.store.exists(name) or not self.has(name, agent_id):
            names = ", ".join(s.name for s in self.for_agent(agent_id)) or "none"
            raise SkillError(f"You have no skill called {name!r}. Yours: {names}.")
        folder = self.store.folder(name)
        if file:
            try:
                return {"name": name, "file": file, "text": self.store.read_file(name, file)}
            except ValueError as e:
                raise SkillError(str(e)) from e
        meta, body = self.store.read(name)
        self.used(name)
        return {
            "name": name,
            "description": text_of(meta.get("description")),
            "folder": str(folder),
            "files": self.store.files(name),
            "instructions": body,
        }

    def tool_save(self, agent_id: str, args: dict[str, Any]) -> dict:
        rt = self.manager.agents.get(agent_id)
        if rt is None:
            raise SkillError("There is no such agent.")
        name = self._new_name(str(args.get("name", "")))
        description = self._clean_description(str(args.get("description", "")))
        body = str(args.get("instructions", args.get("body", ""))).strip()
        why = text_of(args.get("why", ""))[:WHY_LIMIT]
        if len(body) < 20:
            raise SkillError("Write the steps out in `instructions`: what to do, in order.")
        if len(body) > BODY_LIMIT:
            raise SkillError(
                f"That is too long for a skill ({len(body)} characters; at most {BODY_LIMIT}). "
                "Keep the steps short and put long material in files beside it."
            )
        self._check_secrets(description, body)
        with self.lock:
            now = _now()
            recent = [
                d for d in self.drafts if d.agent_id == agent_id and now - d.created_at < 3600
            ]
            if len(recent) >= SAVES_PER_HOUR:
                raise SkillError("You have saved enough skills for now. Try again later.")
            exists = self.store.exists(name)
            if exists and not self.has(name, agent_id):
                raise SkillError(
                    f"There is a skill called {name!r} that you do not have. Pick another name."
                )
            st = self.state.get(name)
            own = exists and st is not None and st.by == agent_id
            if own:
                return self._save_own(agent_id, name, description, body, why)
            kind = "change" if exists else "new"
            # A second save of the same skill while the first waits: the draft is replaced.
            same = next(
                (
                    d
                    for d in self.drafts
                    if d.agent_id == agent_id and d.status == "waiting" and d.name == name
                ),
                None,
            )
            if same is None:
                waiting = [d for d in self.drafts if d.agent_id == agent_id and d.status == "waiting"]
                if len(waiting) >= OPEN_DRAFTS:
                    raise SkillError(
                        f"You have {len(waiting)} skills waiting for the user already. Wait for "
                        "their answer before proposing more."
                    )
                draft = Draft(agent_id=agent_id, kind=kind, name=name, description=description, body=body, why=why)
                self.drafts.append(draft)
            else:
                draft = same
                draft.kind, draft.description, draft.body, draft.why = kind, description, body, why
                draft.created_at = now
            self._trim_drafts()
            self.store.save_drafts(self.drafts)
            self._show(draft)
            self.manager.hub.publish({"type": "approval.requested", "approval": self._approval(draft)})
        return {
            "status": "waiting for the user",
            "name": name,
            "note": (
                "The user sees it in the chat and saves or declines it. Carry on with your work; "
                "you need not wait."
            ),
        }

    def _save_own(self, agent_id: str, name: str, description: str, body: str, why: str) -> dict:
        meta, _ = self.store.read(name)
        meta["description"] = description
        kept = self.store.write(name, meta, body)
        st = self._state_of(name)
        now = _now()
        st.updated_at, st.changed_by = now, agent_id
        self._save_state()
        draft = Draft(
            agent_id=agent_id,
            kind="update",
            name=name,
            description=description,
            body=body,
            why=why,
            status="saved",
            decided_at=now,
            replaced=kept,
            saved_at=now,
            saved_name=name,
        )
        self._refresh(name)
        self.drafts.append(draft)
        self._trim_drafts()
        self.store.save_drafts(self.drafts)
        self._show(draft)
        self._changed()
        return {"status": "saved", "name": name, "note": "Saved. The user can undo the change."}

    def _trim_drafts(self) -> None:
        decided = [d for d in self.drafts if d.status != "waiting"]
        if len(decided) > DRAFTS_KEPT:
            drop = {d.id for d in sorted(decided, key=lambda d: d.created_at)[: len(decided) - DRAFTS_KEPT]}
            self.drafts = [d for d in self.drafts if d.id not in drop]

    def _rename_drafts(self, old: str, new: str) -> None:
        for d in self.drafts:
            if d.saved_name == old:
                d.saved_name = new
            if d.status == "waiting" and d.name == old:
                d.name = new
        self.store.save_drafts(self.drafts)

    # --- Drafts: the card and the ask ----------------------------------------------------------

    def draft(self, draft_id: str) -> Draft:
        d = next((d for d in self.drafts if d.id == draft_id), None)
        if d is None:
            raise SkillError("That skill is no longer waiting.")
        return d

    def _card(self, d: Draft) -> dict[str, Any]:
        rt = self.manager.agents.get(d.agent_id)
        title = {"new": "New skill", "change": "Change to a skill", "update": "Updated its skill"}[d.kind]
        body = d.body if len(d.body) <= CARD_BODY else d.body[:CARD_BODY] + "\n\n…"
        return {
            "type": "skill",
            "title": f"{title}: {d.saved_name or d.name}",
            "note": d.description,
            "draftId": d.id,
            "askId": ASK_PREFIX + d.id if d.status == "waiting" else None,
            "kind": d.kind,
            "status": d.status,
            "name": d.saved_name or d.name,
            "description": d.description,
            "body": body,
            "why": d.why,
            "agentName": rt.record.name if rt else "",
            "canUndo": self._can_undo(d),
        }

    def _can_undo(self, d: Draft) -> bool:
        if d.status != "saved" or not d.saved_name:
            return False
        st = self.state.get(d.saved_name)
        if st is None or not self.store.exists(d.saved_name):
            return False
        # Only the latest change can be taken back from its card.
        if abs(st.updated_at - d.saved_at) > 0.001:
            return False
        return d.kind == "new" or bool(d.replaced)

    def _show(self, d: Draft) -> None:
        rt = self.manager.agents.get(d.agent_id)
        if rt is None:
            return
        card = self._card(d)
        step = next((a for a in rt.transcript.activities if a.id == d.activity_id), None) if d.activity_id else None
        if step is None:
            step = Activity(id=d.activity_id or new_id("card"), kind="card", title=card["title"], status="done", card=card)
            d.activity_id = step.id
        else:
            step = step.model_copy(update={"card": card, "title": card["title"]})
        rt.activity(step)
        # Kept at once: the card may change outside a turn (saved, declined, undone).
        self.manager.save_now(d.agent_id)

    def _approval(self, d: Draft) -> dict:
        rt = self.manager.agents.get(d.agent_id)
        who = rt.record.name if rt else "An agent"
        return {
            "id": ASK_PREFIX + d.id,
            "agentId": d.agent_id,
            "kind": "approval",
            "title": (f"{who} wrote a new skill: {d.name}" if d.kind == "new" else f"{who} wants to change the skill {d.name}"),
            "detail": d.description,
            "options": [
                {"id": "allow", "label": "Save skill" if d.kind == "new" else "Save change", "kind": "allow_once"},
                {"id": "deny", "label": "Not now", "kind": "reject_once"},
            ],
            "card": self._card(d),
            "ts": d.created_at,
        }

    def pending(self) -> list[dict]:
        return [self._approval(d) for d in self.drafts if d.status == "waiting" and d.agent_id in self.manager.agents]

    def _decide(self, d: Draft, status: str, show: bool = True) -> None:
        d.status = status  # type: ignore[assignment]
        d.decided_at = _now()
        self.manager.hub.publish(
            {
                "type": "approval.resolved",
                "id": ASK_PREFIX + d.id,
                "approvalId": ASK_PREFIX + d.id,
                "agentId": d.agent_id,
                "decision": "allow" if status == "saved" else "deny",
            }
        )
        if show:
            self._show(d)

    def resolve(self, approval_id: str, body: Decide) -> bool:
        """`POST /approvals/{id}` for a skill: allow saves it (with the card's edits in `text`, as
        JSON, if any); deny declines it."""
        if not approval_id.startswith(ASK_PREFIX):
            return False
        d = next((x for x in self.drafts if ASK_PREFIX + x.id == approval_id), None)
        if d is None or d.status != "waiting":
            return False
        choice = body.option_id or body.decision
        edit = DraftEdit()
        if body.text:
            try:
                edit = DraftEdit.model_validate(json.loads(body.text))
            except ValueError as e:
                raise BadRequest("The edits to the skill did not read.") from e
        try:
            if choice in ("deny", "reject"):
                with self.lock:
                    self._decide(d, "declined")
                    self.store.save_drafts(self.drafts)
            else:
                self.save_draft(d.id, edit, everyone=_everyone_of(body.text))
        except SkillError as e:
            raise BadRequest(str(e)) from e
        return True

    def save_draft(self, draft_id: str, edit: DraftEdit | None = None, everyone: bool | None = None) -> Draft:
        edit = edit or DraftEdit()
        with self.lock:
            d = self.draft(draft_id)
            if d.status != "waiting":
                raise SkillError("That skill was already answered.")
            description = self._clean_description(edit.description if edit.description is not None else d.description)
            body = (edit.body if edit.body is not None else d.body).strip()
            if not body:
                raise SkillError("The skill needs its steps.")
            self._check_secrets(description, body)
            now = _now()
            if d.kind == "new":
                name = self._new_name(edit.name or d.name)
                if self.store.exists(name):
                    raise SkillError(f"There is already a skill called {name!r}. Give this one another name.")
                self.store.write(name, {"description": description}, body, keep=False)
                self.state[name] = SkillState(
                    by=d.agent_id,
                    created_at=now,
                    updated_at=now,
                    changed_by=d.agent_id,
                    # The agent that wrote it has it; the user may give it to everyone.
                    everyone=bool(everyone),
                    agents=self._agent_ids([d.agent_id]),
                )
            else:
                name = d.name
                if not self.store.exists(name):
                    raise SkillError(f"The skill {name!r} is gone.")
                meta, _ = self.store.read(name)
                meta["description"] = description
                d.replaced = self.store.write(name, meta, body)
                st = self._state_of(name)
                st.updated_at, st.changed_by = now, d.agent_id
                if everyone:
                    st.everyone = True
            self._save_state()
            self._refresh(name)
            d.description, d.body = description, body
            d.saved_name, d.saved_at = name, now
            self._decide(d, "saved")
            self.store.save_drafts(self.drafts)
        self._changed()
        return d

    def decline_draft(self, draft_id: str) -> Draft:
        with self.lock:
            d = self.draft(draft_id)
            if d.status != "waiting":
                raise SkillError("That skill was already answered.")
            self._decide(d, "declined")
            self.store.save_drafts(self.drafts)
        return d

    def undo_draft(self, draft_id: str) -> Draft:
        """Takes back a saved draft from its card: a new skill is removed, a change undone."""
        with self.lock:
            d = self.draft(draft_id)
            if not self._can_undo(d):
                raise SkillError("This can no longer be undone here: the skill changed since. Open it in Skills.")
            if d.kind == "new":
                self.store.remove(d.saved_name)
                self.state.pop(d.saved_name, None)
            else:
                try:
                    self.store.restore(d.saved_name, d.replaced)
                except ValueError as e:
                    raise SkillError(str(e)) from e
                st = self._state_of(d.saved_name)
                st.updated_at, st.changed_by = _now(), "user"
            self._save_state()
            d.status = "undone"
            self.store.save_drafts(self.drafts)
            self._show(d)
            self._refresh(d.saved_name)
        self._changed()
        return d

    def _refresh(self, name: str) -> None:
        """Brings the saved cards of a skill up to date: once it changes again, an older card's
        Undo no longer applies."""
        for d in self.drafts:
            if d.status == "saved" and d.saved_name == name and d.activity_id:
                with contextlib.suppress(Exception):
                    self._show(d)


def _everyone_of(text: str | None) -> bool | None:
    if not text:
        return None
    with contextlib.suppress(ValueError, AttributeError):
        value = json.loads(text).get("everyone")
        return value if isinstance(value, bool) else None
    return None


def _skill_files(base: Path) -> list[Path]:
    """SKILL.md files in a skills folder: one level down, or two (folders by category)."""
    out: list[Path] = []
    try:
        children = sorted(p for p in base.iterdir() if p.is_dir() and not p.name.startswith("."))
    except OSError:
        return out
    for child in children:
        if (child / SKILL_FILE).is_file():
            out.append(child / SKILL_FILE)
            continue
        with contextlib.suppress(OSError):
            for grand in sorted(child.iterdir()):
                if grand.is_dir() and not grand.name.startswith(".") and (grand / SKILL_FILE).is_file():
                    out.append(grand / SKILL_FILE)
    return out
