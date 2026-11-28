"""Meetings on the host's backend: the record of each meeting, the agent the host brought in and
its meeting session, and the `polly-meeting` tool calls.

The host's office page is the only caller (and the agent's tool server): guests reach the meeting
only through the office room and the host's page, never this backend. Events go out on the hub:
`meeting.agent.state`, `meeting.agent.answer`, `meeting.board.put`, `meeting.board.clear` and
`meeting.ask.queued`.

Notes (spec meeting-notes): captions are appended to the record (`caption`); a spoken segment is
turned into words without keeping it (`hear`); ending a meeting the agent is in asks the meeting
session for the notes, waits up to 60 s, and saves them as a space the host keeps
("Meeting notes: <Title>"), else the notes draft, else plain notes from the record. Action items
become tasks one at a time (`task`), past meetings are listed and deleted, and a screen's still
goes to the meeting session as an image (`still`). Event: `meeting.notes` when notes are saved."""

import asyncio
import base64
import binascii
import hashlib
import json
import logging
import math
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .. import harness_setup
from ..agents.models import AgentRecord, Approval
from ..spaces.extract import read_facts
from . import boards, notes, preamble
from .captions import MIN_SECONDS, TranscribeError, Transcriber, make_transcriber, seconds
from .models import (
    AGENDA_ITEM_LIMIT,
    ASKS_KEPT,
    ATTACHMENTS,
    BOARD_LIMIT,
    CAPTION_LIMIT,
    CAPTIONS_KEPT,
    CHAT_KEPT,
    CHAT_LIMIT,
    GOAL_LIMIT,
    NAME_LIMIT,
    NOTES_LIMIT,
    PEOPLE_ID,
    RECENT_LINES,
    RECENT_SECONDS,
    SCREENS,
    SEGMENT_BYTES,
    STILL_BYTES,
    TITLE_LIMIT,
    Ask,
    AttachBody,
    Attachment,
    Board,
    BriefBody,
    Caption,
    CaptionBody,
    ChatLine,
    HearBody,
    MeetingRecord,
    Notes,
    Person,
    RoomBody,
    SettingsBody,
    StillBody,
)
from .session import MeetingSession, Turn
from .store import MeetingStore

log = logging.getLogger("polly.meetings")

WORDS_LIMIT = 40
# How long the end waits for the agent's notes.
NOTES_WAIT = 60.0
NOTES_ASK = "notes"


class MeetingError(Exception):
    """A request that is understood but refused, with a sentence for the host or the agent."""


class NotFoundError(MeetingError):
    pass


class Forbidden(MeetingError):
    pass


def _clean(text: str, limit: int) -> str:
    one = " ".join(str(text).split())
    return one if len(one) <= limit else one[: limit - 1].rstrip() + "…"


async def _no_options() -> dict:
    return {"spaces": [], "memory": [], "apps": [], "folders": []}


@dataclass
class Hooks:
    """What the service needs from the rest of the backend (the wiring fills it; tests fake it)."""

    # An agent's record, or None.
    agent: Callable[[str], AgentRecord | None]
    # Who the agent is, in the words a session starts with (its profile).
    who: Callable[[AgentRecord], str]
    # Asks the host about a permission request through the agent's own approvals.
    approve: Callable[[str, Approval], Any]
    # The tool servers of a meeting session, and a call that ends what they hold.
    servers: Callable[[str, AgentRecord, list[str], bool], tuple[list[Any], Callable[[], None]]]
    # Limits a running session's apps: (meeting id, app slugs, read only).
    relimit: Callable[[str, list[str], bool], None] = lambda _m, _a, _r: None
    sources: preamble.Sources = field(default_factory=preamble.Sources)
    # What may be attached: {spaces, memory, apps, folders}.
    options: Callable[[], Awaitable[dict]] = field(default=_no_options)
    # Polly's data folder: never attachable.
    data_root: Path | None = None
    # meeting-notes: a chat message to one of the host's agents (its message id), and the notes
    # space written (space id, title, HTML, by) -> the space's id, or None when spaces are off.
    send: Callable[[str, str], str] = lambda _a, _t: ""
    save_space: Callable[[str, str, str, str], str | None] = lambda _i, _t, _h, _b: None


@dataclass
class _Live:
    """A meeting's agent while the backend runs."""

    session: MeetingSession
    # When the agent last saw the chat, and the context's stamp then, for "since your last answer".
    seen_at: float = 0.0
    stamp: str = ""


class MeetingService:
    def __init__(self, store: MeetingStore, publish: Callable[[dict], None], hooks: Hooks) -> None:
        self.store = store
        self.publish = publish
        self.hooks = hooks
        self.live: dict[str, _Live] = {}
        # Records are cached while the backend runs; every change is saved at once.
        self._records: dict[str, MeetingRecord] = {}
        # Each meeting agent's state words now, for GET.
        self.words: dict[str, str] = {}
        # meeting-notes: the speech-to-text of captions, and the notes turns being waited for.
        self.transcriber: Transcriber = make_transcriber()
        self._waiting: dict[str, asyncio.Future[str]] = {}
        # Meetings whose end (the notes) is being written, so a second end waits for the first.
        self._ending: dict[str, asyncio.Task[MeetingRecord]] = {}

    # --- Records ------------------------------------------------------------------------------

    def get(self, meeting_id: str) -> MeetingRecord:
        record = self._records.get(meeting_id)
        if record is None:
            try:
                record = self.store.load(meeting_id)
            except ValueError:
                record = None
            if record is None:
                raise NotFoundError("There is no such meeting.")
            self._records[meeting_id] = record
        return record

    def _open(self, meeting_id: str) -> MeetingRecord:
        record = self.get(meeting_id)
        if record.ended_at is not None:
            raise MeetingError("This meeting has ended.")
        return record

    def _save(self, record: MeetingRecord) -> MeetingRecord:
        self._records[record.id] = record
        try:
            self.store.save(record)
        except OSError:
            log.exception("could not save meeting %s", record.id)
        return record

    def summaries(self) -> list[dict]:
        records = {r.id: r for r in self.store.all()}
        records.update(self._records)
        return [r.summary() for r in sorted(records.values(), key=lambda r: -r.started_at)]

    def open(self, meeting_id: str, title: str) -> MeetingRecord:
        """The record of the room's meeting: made on first call, the open one after that."""
        try:
            record = self.get(meeting_id)
        except NotFoundError:
            record = MeetingRecord(id=meeting_id)
        if record.ended_at is not None:
            raise MeetingError("This meeting has ended.")
        if title.strip() and not record.title:
            record.title = _clean(title, TITLE_LIMIT)
        self.store.room(meeting_id)
        return self._save(record)

    def wire(self, record: MeetingRecord) -> dict:
        out = record.wire()
        out["agentState"] = self.words.get(record.id, "")
        live = self.live.get(record.id)
        out["captions"] = {"ready": self.transcriber.ready, "why": self.transcriber.why}
        # Whether the session takes images (Show the agent this screen); None until it started.
        out["canSee"] = live.session.can_image if live and live.session.started else None
        return out

    # --- Brief, context, settings ------------------------------------------------------------

    def set_brief(self, meeting_id: str, body: BriefBody) -> MeetingRecord:
        record = self._open(meeting_id)
        if body.title is not None and body.title.strip():
            record.title = _clean(body.title, TITLE_LIMIT)
        if body.goal is not None:
            record.goal = body.goal.strip()[:GOAL_LIMIT]
        if body.agenda is not None:
            record.agenda = [_clean(i, AGENDA_ITEM_LIMIT) for i in body.agenda if str(i).strip()]
        return self._save(record)

    async def options(self) -> dict:
        return await self.hooks.options()

    def _check_files(self, ref: str) -> tuple[str, str]:
        path = Path(ref.strip()).expanduser()
        if not path.is_absolute():
            raise MeetingError("Give the full path of a file or folder, like ~/Documents/plan.md.")
        try:
            path = path.resolve()
        except (OSError, RuntimeError) as e:
            raise MeetingError(f"There is no file or folder at {ref}.") from e
        if not path.exists():
            raise MeetingError(f"There is no file or folder at {path}.")
        if path == Path(path.anchor) or path == Path.home().resolve():
            raise MeetingError("Choose a project folder or a file, not the whole disk or your home folder.")
        data = self.hooks.data_root.resolve() if self.hooks.data_root else None
        if data is not None and (path == data or data in path.parents or path in data.parents):
            raise MeetingError("That is Polly's own data folder, which holds private things. Choose a folder of yours.")
        return str(path), ("Folder" if path.is_dir() else "File") + f" in {path.parent}"

    async def attach(self, meeting_id: str, body: AttachBody) -> MeetingRecord:
        record = self._open(meeting_id)
        ref = body.ref.strip()
        if body.kind == "files":
            ref, detail = self._check_files(ref)
            label = body.label or Path(ref).name
        else:
            offered = await self.options()
            found = next((o for o in offered.get(_GROUP[body.kind], []) if o.get("ref") == ref), None)
            if found is None:
                raise MeetingError(_MISSING[body.kind])
            label = body.label or found.get("label") or ref
            detail = found.get("detail", "")
        if any(a.kind == body.kind and a.ref == ref for a in record.attachments):
            return record
        if len(record.attachments) >= ATTACHMENTS:
            raise MeetingError(f"A meeting holds at most {ATTACHMENTS} attachments. Remove one first.")
        record.attachments.append(Attachment(kind=body.kind, ref=ref, label=_clean(label, 120), detail=_clean(detail, 160)))
        self._relimit(record)
        return self._save(record)

    def detach(self, meeting_id: str, attachment_id: str) -> MeetingRecord:
        record = self._open(meeting_id)
        kept = [a for a in record.attachments if a.id != attachment_id]
        if len(kept) == len(record.attachments):
            raise NotFoundError("There is no such attachment.")
        record.attachments = kept
        self._relimit(record)
        return self._save(record)

    def settings(self, meeting_id: str, body: SettingsBody) -> MeetingRecord:
        record = self._open(meeting_id)
        if body.allow_changes is not None:
            record.allow_changes = body.allow_changes
        if body.ask_policy is not None:
            record.ask_policy = body.ask_policy
        self._relimit(record)
        return self._save(record)

    def _relimit(self, record: MeetingRecord) -> None:
        if record.id in self.live:
            apps = [a.ref for a in record.attachments if a.kind == "app"]
            self.hooks.relimit(record.id, apps, not record.allow_changes)

    def roots(self, meeting_id: str) -> list[Path]:
        """What the session may read: the attached files and folders, and its own folder."""
        record = self.get(meeting_id)
        out = [self.store.room(meeting_id).resolve()]
        out += [Path(a.ref) for a in record.attachments if a.kind == "files"]
        return out

    # --- The room ------------------------------------------------------------------------------

    def room(self, meeting_id: str, body: RoomBody) -> None:
        record = self._open(meeting_id)
        record.people = [Person(id=p.id, name=_clean(p.name, NAME_LIMIT)) for p in body.people if PEOPLE_ID.match(p.id)]
        # Everyone who came, in the order they first did (meeting-notes).
        seen = {p.id for p in record.came}
        record.came += [p for p in record.people if p.id not in seen]
        screens = [_clean(s, 120) or "Empty" for s in body.screens][:SCREENS]
        record.screens = screens + ["Empty"] * (SCREENS - len(screens))
        if body.host_id:
            record.host_id = body.host_id
        self._save(record)

    def chat(self, meeting_id: str, sender: str, name: str, text: str) -> None:
        record = self._open(meeting_id)
        record.chat.append(ChatLine(from_=sender, name=_clean(name, NAME_LIMIT), text=text.strip()[:CHAT_LIMIT]))
        record.chat = record.chat[-CHAT_KEPT:]
        self._save(record)

    def voice_line(self, meeting_id: str, sender: str, name: str, text: str) -> None:
        """A line said out loud (meeting-agent-voice): kept for the record and the notes, never
        put in front of the meeting session again (its asks and answers are already there)."""
        record = self._open(meeting_id)
        record.chat.append(ChatLine(from_=sender, name=_clean(name, NAME_LIMIT), text=text.strip()[:CHAT_LIMIT], voice=True))
        record.chat = record.chat[-CHAT_KEPT:]
        self._save(record)

    # --- The agent -----------------------------------------------------------------------------

    def _state(self, meeting_id: str, words: str, busy: bool) -> None:
        record = self._records.get(meeting_id)
        words = _clean(words, WORDS_LIMIT)
        self.words[meeting_id] = words
        self.publish(
            {
                "type": "meeting.agent.state",
                "meetingId": meeting_id,
                "agentId": record.agent_id if record else None,
                "name": record.agent_name if record else "",
                "words": words,
                "busy": busy,
            }
        )

    async def bring(self, meeting_id: str, agent_id: str) -> MeetingRecord:
        record = self._open(meeting_id)
        agent = self.hooks.agent(agent_id)
        if agent is None:
            raise NotFoundError("There is no such agent.")
        if not harness_setup.setup().ready:
            raise MeetingError(f"{harness_setup.setup().problem} Open Settings, Agent harness.")
        await self._drop(meeting_id)
        record.agent_id, record.agent_name = agent.id, agent.name
        record.had_agent = True
        self._save(record)
        self._start(record, agent)
        return record

    def _start(self, record: MeetingRecord, agent: AgentRecord) -> None:
        meeting_id = record.id
        apps = [a.ref for a in record.attachments if a.kind == "app"]
        servers, release = self.hooks.servers(meeting_id, agent, apps, not record.allow_changes)
        plan = harness_setup.run()

        def approve(approval: Approval) -> Any:
            return self.hooks.approve(agent.id, approval)

        session = MeetingSession(
            meeting_id,
            agent.id,
            plan.harness,
            self.store.room(meeting_id),
            servers=servers,
            env=plan.env,
            choices=plan.choices,
            roots=lambda: self.roots(meeting_id),
            allow_changes=lambda: self.get(meeting_id).allow_changes,
            approve=approve,
            words=lambda words, busy: self._state(meeting_id, words, busy),
            answered=lambda ask_id, text, ok: self._answered(meeting_id, ask_id, text, ok),
            on_stop=release,
        )
        self.live[meeting_id] = _Live(session)
        session.start()

    async def _drop(self, meeting_id: str) -> None:
        live = self.live.pop(meeting_id, None)
        if live is None:
            return
        await live.session.stop()
        record = self._records.get(meeting_id)
        if record is not None:
            for ask in record.asks:
                if ask.state in ("queued", "working"):
                    ask.state = "failed"
            self._save(record)
        self._state(meeting_id, "Left", False)

    async def remove(self, meeting_id: str) -> MeetingRecord:
        record = self.get(meeting_id)
        await self._drop(meeting_id)
        record.agent_id, record.agent_name = None, ""
        return self._save(record)

    async def end(self, meeting_id: str, wait: float | None = None) -> MeetingRecord:
        """Ends the record. With an agent in, its session writes the notes first (up to `wait`
        seconds), and the notes are saved as a space. A second call waits for the first."""
        record = self.get(meeting_id)
        if record.ended_at is not None:
            return record
        task = self._ending.get(meeting_id)
        if task is None:
            task = self._ending[meeting_id] = asyncio.create_task(self._end(record, NOTES_WAIT if wait is None else wait))
            task.add_done_callback(lambda _t: self._ending.pop(meeting_id, None))
        return await asyncio.shield(task)

    async def _end(self, record: MeetingRecord, wait: float) -> MeetingRecord:
        meeting_id = record.id
        written = ""
        live = self.live.get(meeting_id)
        if live is not None and record.agent_id and not live.session.stopped:
            written = await self._notes_turn(record, live, wait)
        await self._drop(meeting_id)
        record.ended_at = time.time()
        if record.had_agent:
            self._keep_notes(record, written)
        self.store.clear_room(meeting_id)
        return self._save(record)

    async def _notes_turn(self, record: MeetingRecord, live: "_Live", wait: float) -> str:
        """One more turn for the notes; "" when it fails or runs past `wait` seconds."""
        ask_id = f"{NOTES_ASK}-{uuid.uuid4().hex[:8]}"
        future: asyncio.Future[str] = asyncio.get_running_loop().create_future()
        self._waiting[ask_id] = future
        self._state(record.id, "Writing the notes", True)
        live.session.ask(Turn(ask_id, lambda: notes.prompt(self.get(record.id)), words="Writing the notes"))
        try:
            return await asyncio.wait_for(future, wait)
        except TimeoutError:
            log.info("meeting %s: the notes did not come in %.0f s", record.id, wait)
            return ""
        finally:
            self._waiting.pop(ask_id, None)

    def _keep_notes(self, record: MeetingRecord, written: str) -> None:
        """The notes: the agent's, else its draft, else the record's own; saved as a space."""
        text = notes.tidy(written) if written else ""
        if text and notes.looks_like_notes(text):
            source = "agent"
        elif record.notes_draft.strip():
            text, source = notes.tidy(record.notes_draft), "draft"
        else:
            why = "The agent did not write notes in time."
            text, source = notes.fallback(record, why), "record"
        # One shape whoever wrote them: items merged, the summary's counts from the final lists.
        text = notes.normalise(text)[:NOTES_LIMIT]
        parts = notes.sections(text)
        by = record.agent_name if source != "record" else ""
        title = notes.notes_title(record.title)
        space_id = None
        try:
            space_id = self.hooks.save_space(f"meeting-{record.id}", title, notes.page(record, text, by), by or "meeting")
        except Exception:
            log.exception("meeting %s: could not save the notes space", record.id)
        record.notes = Notes(markdown=text, space_id=space_id, source=source, by=by, summary=parts.summary, decisions=parts.decisions, actions=parts.actions)
        self.publish({"type": "meeting.notes", "meetingId": record.id, "spaceId": space_id, "title": title})

    async def shutdown(self) -> None:
        for meeting_id in list(self.live):
            await self._drop(meeting_id)

    def ask(self, meeting_id: str, sender: str, name: str, text: str) -> dict:
        record = self._open(meeting_id)
        live = self.live.get(meeting_id)
        if record.agent_id is None or live is None:
            raise MeetingError("No agent is in this meeting.")
        if record.ask_policy == "host" and record.host_id and sender != record.host_id:
            raise Forbidden("Only the host can ask the agent in this meeting.")
        if live.session.stopped or (live.session.start_error and not live.session.started):
            raise MeetingError(f"{record.agent_name} could not start: {live.session.start_error}")
        name = _clean(name, NAME_LIMIT)
        ask = Ask(from_=sender, name=name, text=text.strip()[:CHAT_LIMIT])
        record.asks.append(ask)
        record.asks = record.asks[-ASKS_KEPT:]
        record.chat.append(ChatLine(from_=sender, name=name, text=ask.text, ask_id=ask.id))
        record.chat = record.chat[-CHAT_KEPT:]
        self._save(record)
        place = live.session.ask(Turn(ask.id, lambda: self._prompt(meeting_id, ask)))
        if place:
            self.publish({"type": "meeting.ask.queued", "meetingId": meeting_id, "askId": ask.id, "position": place})
        return {"askId": ask.id, "queued": place > 0, "position": place}

    def _stamp(self, record: MeetingRecord) -> str:
        raw = json.dumps([record.title, record.goal, record.agenda, [a.wire() for a in record.attachments], record.allow_changes])
        return hashlib.sha1(raw.encode()).hexdigest()

    def _prompt(self, meeting_id: str, ask: Ask) -> str:
        """The text of one turn, built when it starts (so it has the latest room and context)."""
        record = self.get(meeting_id)
        live = self.live[meeting_id]
        agent = self.hooks.agent(record.agent_id or "")
        ask.state = "working"
        self._save(record)
        stamp = self._stamp(record)
        # The ask's own chat line is the ask itself: left out of the chat it is shown.
        chat = [c for c in record.chat if c.ask_id != ask.id and not c.voice]
        if live.session.acp.prompts_sent == 0:
            text = preamble.first_prompt(record, self.hooks.who(agent) if agent else "", self.hooks.sources, chat)
        else:
            parts = []
            if stamp != live.stamp:
                parts += ["The host changed the brief or what is attached. Use this from now on:", preamble.context_text(record, self.hooks.sources), ""]
            # People's lines since; asks are answered in their own turns.
            new = [c for c in record.chat if c.at > live.seen_at and c.ask_id is None and c.from_ != record.agent_id and not c.voice]
            parts += [preamble.room_text(record), ""]
            if new:
                parts.append("Since your last answer, in the chat:")
                parts += [f"{c.name}: {c.text}" for c in new[-preamble.CHAT_LINES :]]
                parts.append("")
            said = self.recent(record, live.seen_at) if live.seen_at else []
            if said:
                parts.append("Since your last answer, said in the room (captions):")
                parts += [f"{c.name}: {c.text}" for c in said[-20:]]
                parts.append("")
            text = "\n".join(parts)
        live.stamp = stamp
        live.seen_at = time.time()
        return text + preamble.ask_text(ask.name, ask.text)

    def _answered(self, meeting_id: str, ask_id: str, text: str, ok: bool) -> None:
        waiter = self._waiting.get(ask_id)
        if waiter is not None:
            # The notes turn: its answer is the notes, not a line in the chat.
            if not waiter.done():
                waiter.set_result(text if ok else "")
            return
        record = self._records.get(meeting_id)
        if record is None:
            return
        ask = next((a for a in record.asks if a.id == ask_id), None)
        if ask is not None:
            ask.answer, ask.answered_at, ask.state = text, time.time(), "answered" if ok else "failed"
        record.chat.append(ChatLine(from_=record.agent_id or "agent", name=record.agent_name, text=text[:CHAT_LIMIT * 4]))
        record.chat = record.chat[-CHAT_KEPT:]
        live = self.live.get(meeting_id)
        if live is not None:
            live.seen_at = time.time()
        self._save(record)
        self.publish(
            {
                "type": "meeting.agent.answer",
                "meetingId": meeting_id,
                "askId": ask_id,
                "agentId": record.agent_id,
                "name": record.agent_name,
                "text": text,
            }
        )

    # --- Captions (spec meeting-notes) --------------------------------------------------------

    def caption(self, meeting_id: str, body: CaptionBody) -> Caption:
        """A caption line the room passed back: into the record's transcript."""
        record = self._open(meeting_id)
        text = _clean(body.text, CAPTION_LIMIT)
        if not text:
            raise MeetingError("A caption needs its words.")
        at = body.at / 1000 if body.at > 1e11 else body.at
        line = Caption(speaker=body.speaker, name=_clean(body.name, NAME_LIMIT), text=text, at=min(at, time.time()))
        record.transcript.append(line)
        record.transcript = record.transcript[-CAPTIONS_KEPT:]
        self._save(record)
        return line

    async def hear(self, meeting_id: str, body: HearBody) -> dict:
        """One spoken segment to words. Nothing of it is kept here."""
        record = self._open(meeting_id)
        if record.agent_id is None or meeting_id not in self.live:
            raise MeetingError("Captions run only while the agent is in the meeting.")
        if not self.transcriber.ready:
            raise MeetingError(self.transcriber.why or "Captions are not set up.")
        if body.rate != 16_000:
            raise MeetingError("Send 16 kHz audio.")
        try:
            pcm = base64.b64decode(body.pcm, validate=True)
        except (binascii.Error, ValueError) as e:
            raise MeetingError("The audio is not base64.") from e
        if len(pcm) > SEGMENT_BYTES or len(pcm) % 2:
            raise MeetingError("A segment is at most 15 s of 16-bit audio.")
        if seconds(pcm) < MIN_SECONDS:
            return {"text": ""}
        try:
            text = await self.transcriber.transcribe(pcm, body.speaker)
        except TranscribeError as e:
            raise MeetingError(str(e)) from e
        return {"text": _clean(text, CAPTION_LIMIT) if text else ""}

    # --- After the meeting (spec meeting-notes) -------------------------------------------------

    def past(self) -> list[dict]:
        """Ended meetings, newest first."""
        return [s for s in self.summaries() if s.get("endedAt") is not None]

    def delete(self, meeting_id: str) -> None:
        record = self.get(meeting_id)
        if record.ended_at is None or meeting_id in self.live or meeting_id in self._ending:
            raise MeetingError("End the meeting before deleting its record.")
        self._records.pop(meeting_id, None)
        self.words.pop(meeting_id, None)
        self.store.delete(meeting_id)

    def board_html(self, meeting_id: str, board_id: str) -> str:
        record = self.get(meeting_id)
        if not any(b.board_id == board_id for b in [*record.board_log, *record.boards]):
            raise NotFoundError("There is no such board in this meeting.")
        html = self.store.board(meeting_id, board_id)
        if html is None:
            raise NotFoundError("That board's page is gone.")
        return html

    def task(self, meeting_id: str, n: int, agent_id: str) -> MeetingRecord:
        """An action item to one of the host's agents, as a normal chat message (the host's OK is
        the page's; this backend is the host's own)."""
        record = self.get(meeting_id)
        if record.notes is None:
            raise NotFoundError("This meeting has no notes yet.")
        item = next((a for a in record.notes.actions if a.n == n), None)
        if item is None:
            raise NotFoundError("There is no such action item.")
        if item.task_agent_id:
            raise MeetingError(f"This item is already a task for {item.task_agent_name or 'an agent'}.")
        agent = self.hooks.agent(agent_id)
        if agent is None:
            raise NotFoundError("There is no such agent.")
        when = time.strftime("%d %b", time.localtime(record.started_at)).lstrip("0")
        owner = f" ({item.owner} owns it)" if item.owner else ""
        due = f" Due: {item.due}." if item.due else ""
        text = (
            f"An action item from the meeting \"{record.title or 'Untitled'}\" on {when}{owner}: "
            f"{item.text}.{due} Please take it on as a task."
        ).replace("..", ".")
        self.hooks.send(agent.id, text)
        item.task_agent_id, item.task_agent_name, item.task_at = agent.id, agent.name, time.time()
        return self._save(record)

    def still(self, meeting_id: str, body: StillBody) -> dict:
        """One still of a shared screen, for the agent to look at as an image."""
        record = self._open(meeting_id)
        live = self.live.get(meeting_id)
        if record.agent_id is None or live is None:
            raise MeetingError("No agent is in this meeting.")
        if not live.session.started:
            raise MeetingError(f"{record.agent_name} is still getting ready.")
        if not live.session.can_image:
            raise MeetingError(f"{record.agent_name} can't see images: its harness takes text only.")
        try:
            raw = base64.b64decode(body.image, validate=True)
        except (binascii.Error, ValueError) as e:
            raise MeetingError("The still is not base64.") from e
        if len(raw) > STILL_BYTES:
            raise MeetingError("A still is at most 1 MB.")
        name = _clean(body.name or "The host", NAME_LIMIT)
        sender = body.from_ or record.host_id or "host"
        shows = _clean(body.shows or f"screen {body.screen}", 120)
        text = f"I'm showing you screen {body.screen} ({shows}). Look at it and say in a sentence or two what matters on it."
        ask = Ask(from_=sender, name=name, text=text)
        record.asks.append(ask)
        record.asks = record.asks[-ASKS_KEPT:]
        self._save(record)
        image = base64.b64encode(raw).decode()
        place = live.session.ask(Turn(ask.id, lambda: self._prompt(meeting_id, ask), images=[(body.mime, image)], words="Looking at the screen"))
        return {"askId": ask.id, "queued": place > 0, "position": place}

    # --- The tools (`polly-meeting`) -------------------------------------------------------------

    def caller(self, meeting_id: str, agent_id: str) -> MeetingRecord:
        """The meeting a tool call is about: its agent must be the caller."""
        record = self._open(meeting_id)
        if record.agent_id != agent_id or meeting_id not in self.live:
            raise Forbidden("You are not in this meeting any more.")
        return record

    def context(self, record: MeetingRecord) -> dict:
        host = next((p.name for p in record.people if p.id == record.host_id), "")
        return {
            "title": record.title,
            "goal": record.goal,
            "agenda": record.agenda,
            "host": host,
            "people": [p.name for p in record.people],
            "screens": [{"screen": n, "shows": what} for n, what in enumerate(record.screens, 1)],
            "chat": [f"{c.name}: {c.text}" for c in record.chat[-preamble.CHAT_LINES :]],
            "attachments": [a.label for a in record.attachments],
            # What was said in the room lately (captions; spec meeting-notes).
            "transcript": [f"{c.name}: {c.text}" for c in self.recent(record)],
        }

    def recent(self, record: MeetingRecord, since: float | None = None) -> list[Caption]:
        """The last ~10 minutes of captions (or those after `since`), at most `RECENT_LINES`."""
        start = time.time() - RECENT_SECONDS if since is None else since
        return [c for c in record.transcript if c.at >= start][-RECENT_LINES:]

    def put_board(self, record: MeetingRecord, screen: Any, title: Any, html: Any) -> dict:
        n = _screen(screen) if screen is not None else free_screen(record)
        if not isinstance(html, str) or not html.strip():
            raise MeetingError("A board needs its HTML: the content of the page's <body>.")
        size = len(html.encode("utf-8"))
        if size > BOARD_LIMIT:
            raise MeetingError(
                f"This board is {math.ceil(size / 1000)} KB; a board may be at most {BOARD_LIMIT // 1000} KB. "
                "Make it smaller: fewer rows, shorter text, no embedded images."
            )
        kind = boards.kind_of(html)
        self._state(record.id, "Putting up " + (boards.KINDS[kind] if kind else "a board"), True)
        facts = read_facts(html)
        name = _clean(str(title or "") or facts.title or "Board", TITLE_LIMIT)
        board_id = f"board-{uuid.uuid4().hex[:12]}"
        self.store.save_board(record.id, board_id, html)
        board = Board(screen=n, board_id=board_id, title=name, kind=kind, bytes=size)
        record.boards = [b for b in record.boards if b.screen != n] + [board]
        record.board_log = [*record.board_log, board][-100:]
        record.boards.sort(key=lambda b: b.screen)
        self._save(record)
        picture = {
            "title": facts.title or name,
            "summary": facts.summary,
            "highlights": [h.wire() for h in facts.highlights],
        }
        self.publish(
            {
                "type": "meeting.board.put",
                "meetingId": record.id,
                "screen": n,
                "boardId": board_id,
                "title": name,
                "kind": kind,
                "html": html,
                "picture": picture,
            }
        )
        return {
            "screen": n,
            "boardId": board_id,
            "title": name,
            "kind": kind,
            "shown": f"On screen {n} for everyone in the meeting (if someone shares there, it waits under the share).",
        }

    def clear_board(self, record: MeetingRecord, screen: Any) -> dict:
        n = _screen(screen)
        self._state(record.id, "Taking down a board", True)
        had = any(b.screen == n for b in record.boards)
        record.boards = [b for b in record.boards if b.screen != n]
        self._save(record)
        self.publish({"type": "meeting.board.clear", "meetingId": record.id, "screen": n})
        return {"screen": n, "cleared": had}

    def write_notes(self, record: MeetingRecord, markdown: Any) -> dict:
        if not isinstance(markdown, str):
            raise MeetingError("write_notes needs the notes as Markdown text.")
        if len(markdown) > NOTES_LIMIT:
            raise MeetingError(f"The notes are {len(markdown):,} characters; keep them under {NOTES_LIMIT:,}.")
        self._state(record.id, "Writing notes", True)
        record.notes_draft = markdown
        self._save(record)
        return {"chars": len(markdown), "shown": "Kept as the meeting's notes draft for the host; not on the screens."}


def free_screen(record: MeetingRecord) -> int:
    """Where a board goes when the ask names no screen: the first screen with nothing on it (1, the
    front, first), else the first without a board that nobody shares, else the one whose board went
    up longest ago. A share is never covered while another screen will do."""
    taken = {b.screen for b in record.boards}
    shown = list(record.screens) + ["Empty"] * (SCREENS - len(record.screens))
    for n in range(1, SCREENS + 1):
        if n not in taken and shown[n - 1] == "Empty":
            return n
    for n in range(1, SCREENS + 1):
        if n not in taken and "shared screen" not in shown[n - 1]:
            return n
    order = {b.board_id: i for i, b in enumerate(record.board_log)}
    unshared = [b for b in record.boards if "shared screen" not in shown[b.screen - 1]] or record.boards
    if unshared:
        return min(unshared, key=lambda b: order.get(b.board_id, -1)).screen
    return 1


def _screen(value: Any) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        n = 0
    if not 1 <= n <= SCREENS or (isinstance(value, float) and not value.is_integer()):
        raise MeetingError("screen is 1, 2, 3 or 4 (1 is the big front screen).")
    return n


_GROUP = {"space": "spaces", "memory": "memory", "app": "apps"}
_MISSING = {
    "space": "There is no such space.",
    "memory": "There is no such memory. Team and department memory do not exist yet; attach office memory or an agent's.",
    "app": "There is no such app.",
}
