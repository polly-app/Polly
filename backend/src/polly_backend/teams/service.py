"""The team service: proposals, teams on their floors, and each team's group chat, routine and
report to the Chief of Staff. It owns the truth about teams, saves it, and announces every change
on the hub.

A team works in one chat. Tagging someone with @Name wakes them: they get what is new in the
chat as one prompt, and what they say at the end of that turn is posted back as their message
(unless they already posted with `team_say`). A post from the user that tags nobody goes to the
Lead, who routes the work. Nobody else is woken, so agents only talk when there is a reason.

Agents are reached only through an `AgentGateway`. One worker per agent runs its team prompts
one after the other, and waits while the agent is busy with something else (its own chat, a
schedule), so the reply it posts is the reply to the chat."""

import asyncio
import logging
import re
import tempfile
import time
from collections.abc import Callable
from pathlib import Path

from .. import attachments
from ..schedules import timing as sched
from . import board, drafter
from .floors import pick_floor
from .gateway import AgentGateway, StudioSeats
from .hub import EventHub
from .models import (
    POLLY,
    ROUTINE,
    USER,
    AgentRecord,
    Desk,
    Post,
    PostKind,
    Proposal,
    ProposalDraft,
    ProposalEdit,
    RoutineBody,
    RoutineDraft,
    Snapshot,
    Team,
    TeamEdit,
    TeamPerson,
    TeamRoutine,
)
from .store import TeamStore

log = logging.getLogger("polly.teams")

# Posts kept per team.
POST_LIMIT = 600
# Posts in a row by agents, with no word from the user or the routine, before the team pauses.
RUN_LIMIT = 30
# The most new posts a woken agent is shown at once.
DIGEST_LIMIT = 25
# What an agent replies when it has nothing to add; such a reply is not posted.
NO_REPLY = "NO_REPLY"
# The first line of a team prompt, in the agent's own chat too (the web shows it as a card).
HEADER = "Team chat · "
# How long a woken agent waits for its own turn elsewhere to end, and how often it looks.
BUSY_LIMIT = 30 * 60.0
BUSY_POLL = 1.0
TICK = 20.0

_TAG = re.compile(r"(?<![\w@])@([A-Za-z][A-Za-z0-9_-]*)")
_USER_WORDS = {"you", "user", "boss"}
_ALL_WORDS = {"everyone", "all", "team"}


class TeamError(Exception):
    """A request that cannot be done. The message is shown to the caller as it is."""


class NotFound(TeamError):
    pass


# --- What each person is told -----------------------------------------------------------------

CHAT_RULES = (
    "How the team works: in one group chat.\n"
    f'- What is new in the chat comes to you as a message that starts "{HEADER}<team>". '
    "Your reply at the end of that turn is posted to the chat as your message. Write it like a "
    "colleague in a group chat: short and plain, no headings.\n"
    "- Tag people with @Name to give them work or to ask them something. Only the people you "
    "tag are woken, so tag whoever should act next. Tag @You to ask the user, only for a "
    "decision you cannot make. Tag @Chief to ask the Chief of Staff.\n"
    f"- When nothing is needed from you, reply with just {NO_REPLY}. Do not reply only to "
    "thank or agree.\n"
    "- Tools (polly-team): team_info, team_read (older messages), team_say (post while you work; "
    "then do not repeat it at the end), set_routine and remove_routine (the team has at most one "
    "routine, for work that must happen on a schedule).\n"
    '- The team keeps shared spaces (the space tools, space: "team"; space_list shows them). The '
    "main one is the team board: its tasks are the JSON in its <script id=\"board\">, one task "
    "per line. Keep your tasks current with space_edit: add them, move them between the lanes "
    '(todo, doing, review, done), set "who" (a person\'s id from "people"), "due" and "blocked". '
    'The user can drag cards; space_read shows those as state "moves" ({task: {from, to}}): '
    "write them into the tasks so the board stays true. Make another team space only when the "
    "user asks for something separate."
)


def _where(p: TeamPerson, studio_names: dict[str, str]) -> str:
    studio = studio_names.get(p.studio)
    return f" Works in the {studio}, with its tools." if studio else ""


def lead_instructions(
    team: Team, me: TeamPerson, studio_names: dict[str, str] | None = None
) -> str:
    names = studio_names or {}
    people = "\n".join(
        f"- {p.name}: {p.title or 'member'}. {p.about}{_where(p, names)}".rstrip()
        for p in team.people
        if p.role == "member"
    )
    return (
        f'You are {me.name}, the Lead of the team "{team.name}". You run the work; the user does '
        "not coordinate it.\n\n"
        f"Your teammates:\n{people}\n\n"
        f"{CHAT_RULES}\n\n"
        "As the Lead:\n"
        "1. Split the goal into pieces and hand them out in one message, tagging each person "
        "with what they do and what to send back. Give work to members; do not do it yourself. "
        "Put the pieces on the team board as tasks (replace its first task, and set a "
        '"deadline" when the goal has one).\n'
        "2. When someone reports back, check it: ask for changes, hand out the next piece, or "
        "move on.\n"
        "3. When the goal is done, call report_to_chief with a short summary of what the team "
        "made and where it is, then tell the team it is done."
    )


def member_instructions(team: Team, me: TeamPerson) -> str:
    lead = next(p for p in team.people if p.role == "lead")
    about = f" {me.about}" if me.about else ""
    return (
        f'You are {me.name}, {me.title or "a member"} on the team "{team.name}".{about} Your Lead '
        f"is {lead.name}.\n\n"
        f"{CHAT_RULES}\n\n"
        "As a member:\n"
        "- Do the work you are tagged for. When it is done, post what you did and the result "
        f"(or where it is), and tag whoever acts next: usually @{lead.name}, or the teammate your "
        "work hands over to.\n"
        f"- If you are blocked, say why and tag @{lead.name}.\n"
        f"- Do not ask the user unless {lead.name} asks you to."
    )


def studio_instructions(team: Team, studio: str, know_how: str, me: TeamPerson | None = None) -> str:
    """For someone who works in a studio: where they sit and how the studio works."""
    everyone_here = all(p.studio for p in team.people)
    where = (
        "The whole team works there with you."
        if everyone_here
        else "The rest of the team is in the HQ; you all talk in the team chat."
    )
    work = (
        "You lead: hand out the work in the chat and check what comes back on the team's "
        "canvas (read_design, look, list_items); do not make it yourself."
        if me is not None and me.role == "lead"
        else "For work you are tagged for, open a job with `start_job` (the work as its brief) "
        "and make it yourself, so it lands on the team's canvas on your floor; then post the "
        "result in the chat."
    )
    return "\n\n".join(
        part
        for part in (
            (
                f'You work in the {studio}, on the "{team.name}" floor of its tower, and you '
                f"have the studio's tools. {where} {work}"
            ),
            know_how.strip(),
        )
        if part
    )


def team_studio(members: list) -> str:
    """The studio every member works in, when they all work in the same one, else "". The Lead
    of such a team works there too."""
    places = {m.studio for m in members if m.role != "lead"}
    return places.pop() if len(places) == 1 and "" not in places else ""


def _attached(post: Post) -> str:
    """Names a post's attached files, for the digest: " [attached: brief.pdf, logo.png]"."""
    if not post.files:
        return ""
    return " [attached: " + ", ".join(f.name for f in post.files) + "]"


def _one_line(text: str, limit: int = 140) -> str:
    line = " ".join(text.split())
    return line if len(line) <= limit else line[: limit - 1] + "…"


class TeamService:
    def __init__(
        self,
        gateway: AgentGateway,
        hub: EventHub,
        default_harness: str = "claude-code",
        studios: StudioSeats | None = None,
        store: TeamStore | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.gateway = gateway
        self.studios = studios
        self.hub = hub
        self.default_harness = default_harness
        self.store = store or TeamStore(None)
        self.clock = clock
        # Files the user attached in a team's chat (a temporary folder when nothing is saved).
        self.inbox = attachments.Inbox(
            self.store.files_root or Path(tempfile.mkdtemp(prefix="polly-team-files-"))
        )
        proposals, teams, posts = self.store.load()
        self.proposals: dict[str, Proposal] = {p.id: p for p in proposals if p.status == "pending"}
        self.teams: dict[str, Team] = {t.id: t for t in teams}
        self.posts: dict[str, list[Post]] = {t: [] for t in self.teams}
        for post in posts:
            if post.teamId in self.posts:
                self.posts[post.teamId].append(post)
        for team in self.teams.values():
            # Nobody is mid-turn after a restart.
            if team.status in ("working", "stuck"):
                team.status = "quiet"
        # Agent id -> teams whose chat it should look at, in order.
        self._mail: dict[str, list[str]] = {}
        self._workers: dict[str, asyncio.Task] = {}
        # Agent id -> the team whose prompt it is answering now.
        self._active: dict[str, str] = {}
        # Agents that posted with team_say in the turn they are in.
        self._said: set[str] = set()
        # Agent id -> when it last saw each team's chat.
        self._seen: dict[tuple[str, str], float] = {}
        # Team id -> agent posts since the user (or the routine) last spoke.
        self._run: dict[str, int] = {}
        self._tasks: set[asyncio.Task] = set()

    # --- reading ---------------------------------------------------------------------------

    def snapshot(self) -> Snapshot:
        return Snapshot(
            proposals=list(self.proposals.values()),
            teams=list(self.teams.values()),
            posts=[p for team_posts in self.posts.values() for p in team_posts],
        )

    def team(self, team_id: str) -> Team:
        team = self.teams.get(team_id)
        if team is None:
            raise NotFound("There is no such team.")
        return team

    def team_of(self, agent_id: str) -> Team | None:
        for team in self.teams.values():
            if agent_id == team.leadId or agent_id in team.memberIds:
                return team
        return None

    def person(self, team: Team, agent_id: str) -> TeamPerson:
        for p in team.people:
            if p.id == agent_id:
                return p
        raise TeamError("That agent is not on this team.")

    def find_person(self, team: Team, who: str) -> TeamPerson:
        """A teammate by id or by name (any case, with or without @)."""
        key = who.strip().lstrip("@").lower()
        for p in team.people:
            if p.id.lower() == key or p.name.lower() == key:
                return p
        names = ", ".join(p.name for p in team.people)
        raise TeamError(f'Nobody called "{who}" is on this team. The team is: {names}.')

    def _chief_id(self) -> str | None:
        return next((a.id for a in self.gateway.list_agents() if a.role == "chief"), None)

    def name_of(self, team: Team, who: str) -> str:
        if who == USER:
            return "You"
        if who == POLLY:
            return "Polly"
        if who == ROUTINE:
            return "Routine"
        person = next((p for p in team.people if p.id == who), None)
        if person is not None:
            return person.name
        agent = self.gateway.get_agent(who)
        if agent is not None:
            return "Chief" if agent.role == "chief" else agent.name
        return "Someone"

    def mentions(self, team: Team, text: str) -> list[str]:
        """Who a text tags, in order: agent ids, USER for @You, the Chief for @Chief."""
        found: list[str] = []
        by_name = {p.name.lower(): p.id for p in team.people}
        for match in _TAG.finditer(text):
            word = match.group(1).lower()
            # "@Theo's" and "@Theo," both mean Theo.
            word = re.sub(r"(?:'s|s')$", "", word)
            ids: list[str] = []
            if word in by_name:
                ids = [by_name[word]]
            elif word in _USER_WORDS:
                ids = [USER]
            elif word in _ALL_WORDS:
                ids = [p.id for p in team.people]
            elif word == "chief" and (chief := self._chief_id()):
                ids = [chief]
            for i in ids:
                if i not in found:
                    found.append(i)
        return found

    # --- proposals -------------------------------------------------------------------------

    def propose(self, body: ProposalDraft) -> Proposal:
        if not body.goal.strip():
            raise TeamError("The goal is empty.")
        taken = [a.name for a in self.gateway.list_agents()]
        for pending in self.proposals.values():
            taken += [m.name for m in pending.members]
        proposal = drafter.draft(body, taken, self.default_harness)
        # A drafted studio this office does not have: the member works in the HQ.
        for member in proposal.members:
            if member.studio and self._studio_name(member.studio) is None:
                member.studio = ""
        issues = drafter.problems(proposal)
        if issues:
            raise TeamError(" ".join(issues))
        self.proposals[proposal.id] = proposal
        chief = self._chief_id()
        if chief is not None:
            proposal.cardAgentId = chief
            proposal.cardId = self.gateway.show_card(chief, self._card(proposal))
        self._save()
        self._emit("team.proposed", proposal=proposal)
        return proposal

    @staticmethod
    def _card(proposal: Proposal, status: str = "pending", team_id: str | None = None) -> dict:
        """The proposal's card in the Chief's chat. The page draws it from the live proposal
        while it waits; after that, from what is kept here."""
        return {
            "type": "team_proposal",
            "title": proposal.name,
            "note": proposal.goal,
            "proposalId": proposal.id,
            "status": status,
            "teamId": team_id,
            "people": [
                {"name": m.name, "role": m.role, "title": m.title} for m in proposal.members
            ],
        }

    def _redraw_card(self, proposal: Proposal, status: str, team_id: str | None = None) -> None:
        if proposal.cardAgentId and proposal.cardId:
            try:
                self.gateway.update_card(
                    proposal.cardAgentId, proposal.cardId, self._card(proposal, status, team_id)
                )
            except Exception:
                log.exception("could not redraw the proposal card")

    def _pending(self, proposal_id: str) -> Proposal:
        proposal = self.proposals.get(proposal_id)
        if proposal is None:
            raise NotFound("There is no such proposal.")
        if proposal.status != "pending":
            raise TeamError(f"This proposal was already {proposal.status}.")
        return proposal

    def edit_proposal(self, proposal_id: str, edit: ProposalEdit) -> Proposal:
        proposal = self._pending(proposal_id)
        changes = edit.model_dump(exclude_unset=True)
        if "routine" in changes and changes["routine"] is not None:
            changes["routine"] = edit.routine
        if "members" in changes:
            changes["members"] = edit.members
        changed = proposal.model_copy(update=changes)
        self.proposals[proposal_id] = changed
        self._save()
        self._emit("team.proposal_updated", proposal=changed)
        return changed

    def reject(self, proposal_id: str) -> Proposal:
        proposal = self._pending(proposal_id)
        proposal.status = "rejected"
        del self.proposals[proposal_id]
        self._redraw_card(proposal, "declined")
        self._save()
        self._emit("team.proposal_rejected", proposal=proposal)
        return proposal

    def _studio_name(self, kind_id: str) -> str | None:
        return self.studios.studio_name(kind_id) if self.studios and kind_id else None

    def _used_levels(self) -> set[int]:
        """The levels teams and Open office agents sit on. A department's residents carry its id
        as `teamId` and sit in its tower; the Chief of Staff sits in the top office."""
        used = {t.floor for t in self.teams.values()}
        for agent in self.gateway.list_agents():
            if agent.teamId is None and agent.role != "chief" and agent.desk is not None:
                used.add(agent.desk.level)
        return used

    async def approve(self, proposal_id: str) -> Team:
        """Makes the team: its floor, its agents and their apps, its routine and its chat, and
        gives the Lead the brief."""
        proposal = self.proposals.get(proposal_id)
        if proposal is None:
            raise NotFound("There is no such proposal.")
        if proposal.status == "approved" and proposal.teamId in self.teams:
            return self.teams[proposal.teamId]  # approving twice changes nothing
        proposal = self._pending(proposal_id)
        issues = drafter.problems(proposal)
        for member in proposal.members:
            if member.studio and self._studio_name(member.studio) is None:
                issues.append(
                    f"{member.name.strip()} is set to work in a studio this office does not "
                    "have. Choose the HQ for them."
                )
        taken = {a.name.lower() for a in self.gateway.list_agents()}
        clash = [m.name for m in proposal.members if m.name.strip().lower() in taken]
        if clash:
            issues.append(
                f"{', '.join(clash)} already work{'s' if len(clash) == 1 else ''} here. Pick "
                "other names, so tags in the chat reach the right person."
            )
        if issues:
            raise TeamError(" ".join(issues))
        home = team_studio(proposal.members)
        studio_names = {
            m.studio: name for m in proposal.members if (name := self._studio_name(m.studio))
        }
        floor = pick_floor(self._used_levels())
        # Claimed before the first await, so two approvals at once cannot take one floor.
        proposal.status = "approved"
        ordered = sorted(proposal.members, key=lambda m: m.role != "lead")
        team = Team(
            name=proposal.name.strip(),
            goal=proposal.goal.strip(),
            floor=floor,
            leadId="",
            memberIds=[],
            # Ids are filled in as the agents are created.
            people=[
                TeamPerson(
                    id="",
                    name=m.name.strip(),
                    role=m.role,
                    title=m.title.strip(),
                    about=m.about.strip(),
                    studio=home if m.role == "lead" else m.studio,
                    apps=list(dict.fromkeys(m.apps)),
                )
                for m in ordered
            ],
        )
        proposal.teamId = team.id
        self.teams[team.id] = team
        self.posts[team.id] = []
        created: list[str] = []
        try:
            for index, (member, person) in enumerate(zip(ordered, team.people, strict=True)):
                role_text = (
                    lead_instructions(team, person, studio_names)
                    if member.role == "lead"
                    else member_instructions(team, person)
                )
                if person.studio and self.studios:
                    role_text += "\n\n" + studio_instructions(
                        team, studio_names[person.studio], self.studios.know_how(person.studio), person
                    )
                record = await self.gateway.create_agent(
                    AgentRecord(
                        id="",
                        name=person.name,
                        harness=member.harness or self.default_harness,
                        instructions="\n\n".join(
                            t for t in (role_text, member.instructions.strip()) if t
                        ),
                        role=member.role,
                        title=person.title,
                        teamId=team.id,
                        desk=Desk(level=floor, index=index),
                    )
                )
                created.append(record.id)
                person.id = record.id
                if person.studio and self.studios:
                    self.studios.seat(person.studio, record.id, person.name, person.title, team.id)
                if member.role == "lead":
                    team.leadId = record.id
                else:
                    team.memberIds.append(record.id)
        except Exception:
            # Half a team is no team: undo and let the proposal be approved again.
            for agent_id in created:
                await self.gateway.remove_agent(agent_id)
            del self.teams[team.id]
            del self.posts[team.id]
            proposal.status = "pending"
            proposal.teamId = None
            raise
        for person in team.people:
            if person.apps:
                person.apps = self.gateway.grant_apps(person.id, person.apps) or person.apps
        if proposal.routine is not None:
            team.routine = self._routine_from(team, proposal.routine)
        # The team's board, its first space (board.py): the user may change or remove it.
        try:
            self.gateway.make_space(team.id, board.html(team), board.TITLE, team.leadId)
        except Exception:
            log.exception("the board of %s could not be made", team.name)
        del self.proposals[proposal_id]
        self._redraw_card(proposal, "approved", team.id)
        self._emit("team.created", team=team)
        self._emit("team.proposal_updated", proposal=proposal)
        self._kickoff(team)
        self._save()
        return team

    def _kickoff(self, team: Team) -> None:
        """The chat's first posts: what was made, then the brief to the Lead from the Chief."""
        lead = self.person(team, team.leadId)
        others = [p.name for p in team.people if p.role == "member"]
        self._add(
            team,
            POLLY,
            f"{team.name} was made: {lead.name} leads, with {', '.join(others)}.",
            kind="system",
        )
        if team.routine is not None:
            self._add(
                team,
                POLLY,
                f"Routine: {team.routine.name}, {team.routine.when.lower()}.",
                kind="system",
            )
        chief = self._chief_id()
        self._post_and_wake(team, chief or POLLY, f"@{lead.name} Here is the brief.\n\n{team.goal}")

    # --- the chat ----------------------------------------------------------------------------

    def posts_of(self, team_id: str) -> list[Post]:
        return list(self.posts.get(team_id, []))

    def _add(
        self,
        team: Team,
        from_id: str,
        text: str,
        kind: PostKind = "message",
        mentions: list[str] | None = None,
        files: list[attachments.FileRef] | None = None,
    ) -> Post:
        post = Post(
            teamId=team.id,
            fromId=from_id,
            kind=kind,
            text=text.strip(),
            mentions=mentions or [],
            at=self.clock(),
            files=files or [],
        )
        posts = self.posts.setdefault(team.id, [])
        posts.append(post)
        del posts[:-POST_LIMIT]
        team.lastAt = post.at
        self._save()
        self._emit("team.post", post=post)
        self._emit("team.updated", team=team)
        return post

    def _post_and_wake(self, team: Team, from_id: str, text: str, kind: PostKind = "message") -> Post:
        """Posts and wakes whoever the post tags (but not its author)."""
        tagged = self.mentions(team, text)
        post = self._add(team, from_id, text, kind, tagged)
        for who in tagged:
            if who == USER:
                self._set_status(team, "needs_you")
            elif who != from_id:
                self._wake(who, team.id)
        return post

    def post_user(self, team_id: str, text: str, files: list[str] | None = None) -> Post:
        """The user says something in a team's chat. Tagging nobody, it goes to the Lead.
        `files` are ids of files uploaded to this chat (`save_file`)."""
        team = self.team(team_id)
        try:
            paths = self.inbox.resolve(team.id, files or [])
        except attachments.BadFile as e:
            raise TeamError(str(e)) from e
        if not text.strip() and not paths:
            raise TeamError("The message is empty.")
        self._run[team.id] = 0
        tagged = [i for i in self.mentions(team, text) if i != USER]
        refs = [attachments.ref_of(p) for p in paths]
        post = self._add(team, USER, text, "message", tagged, refs)
        if team.status in ("paused", "needs_you", "stuck"):
            self._set_status(team, "quiet")
        for who in tagged or [team.leadId]:
            self._wake(who, team.id)
        self._refresh(team)
        return post

    def save_file(self, team_id: str, name: str, data: bytes, mime: str = "") -> attachments.FileRef:
        """Keeps a file the user attached in a team's chat, for a post to name."""
        team = self.team(team_id)
        try:
            return self.inbox.save(team.id, name, data, mime)
        except attachments.BadFile as e:
            raise TeamError(str(e)) from e

    def file_path(self, team_id: str, file_id: str) -> Path | None:
        return self.inbox.path(team_id, file_id) if team_id in self.teams else None

    def _files_of(self, team: Team, posts: list[Post]) -> list[Path]:
        """The attached files of these posts that are still kept, for the woken agent."""
        out: list[Path] = []
        for p in posts:
            for f in p.files:
                path = self.inbox.path(team.id, f.id)
                if path is not None:
                    out.append(path)
        return out

    def post_from_chief(self, team_id: str, text: str) -> Post:
        """The Chief of Staff passes something on to a team (new work from the user)."""
        team = self.team(team_id)
        if not text.strip():
            raise TeamError("The message is empty.")
        chief = self._chief_id() or POLLY
        self._run[team.id] = 0
        tagged = [i for i in self.mentions(team, text) if i not in (USER, chief)]
        post = self._add(team, chief, text, "message", tagged)
        for who in tagged or [team.leadId]:
            self._wake(who, team.id)
        return post

    def _agent_post(self, team: Team, agent_id: str, text: str, kind: PostKind = "message") -> Post | None:
        count = self._run.get(team.id, 0) + 1
        self._run[team.id] = count
        if count > RUN_LIMIT:
            # Said, but nobody else is woken: the team waits for the user.
            post = self._add(team, agent_id, text, kind, self.mentions(team, text))
            if team.status != "paused":
                self._add(
                    team,
                    POLLY,
                    f"The team paused after {RUN_LIMIT} messages without you. Reply to let them "
                    "go on.",
                    kind="system",
                )
                self._set_status(team, "paused")
            return post
        return self._post_and_wake(team, agent_id, text, kind)

    # --- waking agents -------------------------------------------------------------------------

    def _wake(self, agent_id: str, team_id: str) -> None:
        queue = self._mail.setdefault(agent_id, [])
        if team_id not in queue:
            queue.append(team_id)
        if agent_id not in self._workers:
            task = asyncio.get_running_loop().create_task(self._deliver(agent_id))
            self._workers[agent_id] = task
        team = self.teams.get(team_id)
        if team is not None:
            self._refresh(team)

    def digest(self, team: Team, agent_id: str) -> tuple[str, str, list[Post]]:
        """What an agent is shown when woken: the prompt, the shorter text its own chat keeps, and
        the posts it covers."""
        since = self._seen.get((agent_id, team.id), 0.0)
        fresh = [p for p in self.posts.get(team.id, []) if p.at > since and p.fromId != agent_id]
        if not fresh:
            fresh = [p for p in self.posts.get(team.id, []) if p.fromId != agent_id][-1:]
        shown = fresh[-DIGEST_LIMIT:]
        lines = [f"{self.name_of(team, p.fromId)}: {p.text}{_attached(p)}" for p in shown]
        skipped = len(fresh) - len(shown)
        head = f"{HEADER}{team.name}"
        body = "\n\n".join(lines)
        if skipped:
            body = f"({skipped} earlier messages; team_read shows them)\n\n" + body
        taggers = [
            self.name_of(team, p.fromId) for p in shown if agent_id in p.mentions
        ]
        ask = (
            f"{', '.join(dict.fromkeys(taggers))} tagged you. "
            if taggers
            else ""
        )
        prompt = (
            f"{head}\nNew in the chat:\n\n{body}\n\n---\n{ask}Your reply is posted to the chat "
            f"as your message; tag whoever should act next. Reply {NO_REPLY} if nothing is "
            "needed from you."
        )
        saved = f"{head}\n" + "\n".join(
            f"{self.name_of(team, p.fromId)}: {_one_line(p.text + _attached(p))}" for p in shown[-6:]
        )
        return prompt, saved, shown

    async def _wait_free(self, agent_id: str) -> None:
        began = self.clock()
        while self.gateway.busy(agent_id) and self.clock() - began < BUSY_LIMIT:
            await asyncio.sleep(BUSY_POLL)

    async def _deliver(self, agent_id: str) -> None:
        try:
            while self._mail.get(agent_id):
                team_id = self._mail[agent_id].pop(0)
                team = self.teams.get(team_id)
                if team is None:
                    continue
                await self._wait_free(agent_id)
                team = self.teams.get(team_id)
                if team is None:
                    continue
                prompt, saved, shown = self.digest(team, agent_id)
                if shown:
                    self._seen[(agent_id, team.id)] = shown[-1].at
                self._active[agent_id] = team.id
                self._said.discard(agent_id)
                self._refresh(team)
                try:
                    files = self._files_of(team, shown)
                    if files:
                        reply = await self.gateway.prompt(agent_id, prompt, saved=saved, files=files)
                    else:
                        reply = await self.gateway.prompt(agent_id, prompt, saved=saved)
                except asyncio.CancelledError:
                    raise
                except Exception as e:  # the engine failed: say so, never hang silently
                    log.exception("prompt to %s failed", agent_id)
                    self._active.pop(agent_id, None)
                    self._add(team, POLLY, f"{self.name_of(team, agent_id)} could not run: {e}", "system")
                    self._set_status(team, "stuck")
                    continue
                finally:
                    self._active.pop(agent_id, None)
                team = self.teams.get(team_id)
                if team is None:
                    continue
                # The engine does not raise when the agent's CLI is missing or not signed in:
                # the agent is left stuck or offline.
                agent = self.gateway.get_agent(agent_id)
                if agent is not None and agent.state in ("stuck", "offline"):
                    why = agent.stateDetail or "its agent could not start."
                    self._add(team, POLLY, f"{self.name_of(team, agent_id)} could not run: {why}", "system")
                    self._set_status(team, "stuck")
                    continue
                said = agent_id in self._said
                self._said.discard(agent_id)
                text = reply.strip()
                if not said and text and text.strip(" .").upper() != NO_REPLY:
                    self._agent_post(team, agent_id, text)
                self._refresh(team)
        finally:
            # Nothing can arrive between the loop's last look and here (no await), so the queue
            # is empty unless the worker was cancelled, and then what is left is dropped.
            if self._workers.get(agent_id) is asyncio.current_task():
                del self._workers[agent_id]

    def _refresh(self, team: Team) -> None:
        """Working while someone is on the team's chat; quiet when nobody is. The user's states
        (needs you, paused, stuck) stay until the user answers."""
        if team.status in ("needs_you", "paused", "stuck"):
            return
        ids = {team.leadId, *team.memberIds}
        busy = any(self._active.get(i) == team.id for i in ids) or any(
            team.id in self._mail.get(i, []) for i in ids
        )
        self._set_status(team, "working" if busy else "quiet")

    def _set_status(self, team: Team, status) -> None:
        if team.status != status:
            team.status = status
            self._save()
            self._emit("team.updated", team=team)

    # --- tools (called by agents) ----------------------------------------------------------

    def _context(self, agent_id: str) -> tuple[Team, TeamPerson]:
        team = self.team_of(agent_id)
        if team is None:
            raise TeamError("You are not on a team.")
        return team, self.person(team, agent_id)

    def team_info(self, agent_id: str) -> dict:
        team, me = self._context(agent_id)

        def studio(p: TeamPerson) -> str:
            return self._studio_name(p.studio) or "HQ"

        return {
            "team": {"name": team.name, "goal": team.goal, "floor": team.floor},
            "you": {"name": me.name, "role": me.role, "title": me.title},
            "people": [
                {
                    "name": p.name,
                    "tag": f"@{p.name}",
                    "role": p.role,
                    "title": p.title,
                    "about": p.about,
                    "worksIn": studio(p),
                    "apps": p.apps,
                }
                for p in team.people
            ],
            "routine": self._routine_view(team),
            "space": 'Your team\'s shared space: the space tools with space: "team".',
        }

    def _routine_view(self, team: Team) -> dict | None:
        r = team.routine
        if r is None:
            return None
        return {
            "name": r.name,
            "message": r.message,
            "when": r.when,
            "who": [self.name_of(team, i) for i in r.who],
            "enabled": r.enabled,
        }

    def team_read(self, agent_id: str, limit: int = 30) -> list[dict]:
        team, _ = self._context(agent_id)
        limit = max(1, min(int(limit or 30), 200))
        return [
            {"from": self.name_of(team, p.fromId), "kind": p.kind, "text": p.text}
            for p in self.posts.get(team.id, [])[-limit:]
        ]

    def team_say(self, agent_id: str, text: str) -> dict:
        team, _ = self._context(agent_id)
        if not text.strip():
            raise TeamError("The message is empty.")
        post = self._agent_post(team, agent_id, text)
        if self._active.get(agent_id) == team.id:
            self._said.add(agent_id)
        return {"posted": True, "tagged": [self.name_of(team, i) for i in (post.mentions if post else [])]}

    def report_to_chief(self, agent_id: str, summary: str) -> dict:
        team, me = self._context(agent_id)
        if me.role != "lead":
            raise TeamError(f"Only the Lead reports to the Chief. Tell @{self.name_of(team, team.leadId)}.")
        if not summary.strip():
            raise TeamError("The summary is empty.")
        team.summary = summary.strip()
        self._add(team, agent_id, team.summary, kind="report")
        chief = self._chief_id()
        if chief is not None:
            text = (
                f'Report from {me.name}, Lead of the "{team.name}" team:\n{team.summary}\n\n'
                "Tell the boss in a line or two what the team did and where to see it."
            )
            task = asyncio.get_running_loop().create_task(self._tell_chief(chief, text))
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)
        return {"reported": True, "note": "The Chief of Staff has your report. Tell the team it is done."}

    async def _tell_chief(self, chief: str, text: str) -> None:
        try:
            await self._wait_free(chief)
            await self.gateway.prompt(chief, text)
        except Exception:
            log.exception("could not tell the Chief")

    # --- the routine -------------------------------------------------------------------------

    def _routine_from(self, team: Team, draft: RoutineDraft | RoutineBody, enabled: bool = True) -> TeamRoutine:
        who = []
        for name in draft.who:
            person = self.find_person(team, name)
            if person.id not in who:
                who.append(person.id)
        if not draft.name.strip() or not draft.message.strip():
            raise TeamError("A routine needs a name and a message.")
        return TeamRoutine(
            name=draft.name.strip()[:60],
            message=draft.message.strip()[:4000],
            timing=draft.timing,
            who=who or [team.leadId],
            enabled=enabled,
            nextRunAt=sched.next_after(draft.timing, self.clock()),
            when=sched.describe(draft.timing),
        )

    def set_routine(self, team_id: str, body: RoutineBody, by: str = USER) -> Team:
        team = self.team(team_id)
        had = team.routine is not None
        team.routine = self._routine_from(team, body, body.enabled)
        who = ", ".join(self.name_of(team, i) for i in team.routine.who)
        verb = "changed" if had else "set"
        self._add(
            team,
            POLLY,
            f"{self.name_of(team, by)} {verb} the routine: {team.routine.name}, "
            f"{team.routine.when.lower()}, for {who}.",
            kind="system",
        )
        self._emit("team.updated", team=team)
        return team

    def toggle_routine(self, team_id: str, enabled: bool) -> Team:
        team = self.team(team_id)
        r = team.routine
        if r is None:
            raise TeamError("This team has no routine.")
        r.enabled = enabled
        r.nextRunAt = sched.next_after(r.timing, self.clock()) if enabled else None
        self._save()
        self._emit("team.updated", team=team)
        return team

    def remove_routine(self, team_id: str, by: str = USER) -> Team:
        team = self.team(team_id)
        if team.routine is None:
            raise TeamError("This team has no routine.")
        name = team.routine.name
        team.routine = None
        self._add(team, POLLY, f"{self.name_of(team, by)} removed the routine {name}.", kind="system")
        return team

    def run_routine(self, team_id: str) -> Post:
        team = self.team(team_id)
        r = team.routine
        if r is None:
            raise TeamError("This team has no routine.")
        r.lastRunAt = self.clock()
        self._run[team.id] = 0
        if team.status == "paused":
            self._set_status(team, "quiet")
        tags = " ".join(f"@{self.name_of(team, i)}" for i in r.who)
        post = self._add(team, ROUTINE, f"{tags} {r.name}: {r.message}", "routine", list(r.who))
        for who in r.who:
            self._wake(who, team.id)
        return post

    def tick(self) -> list[Post]:
        """Runs the routines that are due."""
        now_ = self.clock()
        ran = []
        for team in list(self.teams.values()):
            r = team.routine
            if r is None or not r.enabled or r.nextRunAt is None or r.nextRunAt > now_:
                continue
            due = r.nextRunAt
            r.nextRunAt = sched.next_after(r.timing, now_)
            # A slot missed long ago (Polly was closed) is not run late.
            if now_ - due > 6 * 3600:
                self._save()
                continue
            ran.append(self.run_routine(team.id))
        return ran

    async def run_forever(self) -> None:
        while True:
            try:
                self.tick()
            except Exception:
                log.exception("the team routines failed a tick")
            await asyncio.sleep(TICK)

    # --- agents' routine tools -------------------------------------------------------------------

    def agent_set_routine(self, agent_id: str, args: dict) -> dict:
        team, _ = self._context(agent_id)
        try:
            body = RoutineBody.model_validate(args)
        except ValueError as e:
            raise TeamError(f"Bad routine: {e}") from e
        self.set_routine(team.id, body, by=agent_id)
        return {"routine": self._routine_view(team)}

    def agent_remove_routine(self, agent_id: str) -> dict:
        team, _ = self._context(agent_id)
        self.remove_routine(team.id, by=agent_id)
        return {"removed": True}

    # --- the user's changes ------------------------------------------------------------------------

    def edit_team(self, team_id: str, edit: TeamEdit) -> Team:
        team = self.team(team_id)
        if edit.name is not None and edit.name.strip() and edit.name.strip() != team.name:
            team.name = edit.name.strip()[:60]
            self._add(team, POLLY, f"You renamed the team to {team.name}.", kind="system")
        if edit.goal is not None and edit.goal.strip() and edit.goal.strip() != team.goal:
            team.goal = edit.goal.strip()
            self._add(team, POLLY, "You changed the team's goal.", kind="system")
        self._emit("team.updated", team=team)
        return team

    async def remove_member(self, team_id: str, who: str) -> Team:
        """Takes a member off the team and removes their agent. The Lead stays: a team without
        its Lead is dismissed instead."""
        team = self.team(team_id)
        person = self.find_person(team, who)
        if person.role == "lead":
            raise TeamError(f"{person.name} leads {team.name}. Dismiss the team instead.")
        if len(team.memberIds) <= 1:
            raise TeamError(f"{person.name} is the last member of {team.name}. Dismiss the team instead.")
        team.people = [p for p in team.people if p.id != person.id]
        team.memberIds = [i for i in team.memberIds if i != person.id]
        if team.routine is not None:
            team.routine.who = [i for i in team.routine.who if i != person.id] or [team.leadId]
        self._mail.pop(person.id, None)
        worker = self._workers.pop(person.id, None)
        if worker is not None:
            worker.cancel()
        try:
            await self.gateway.cancel(person.id)
            await self.gateway.remove_agent(person.id)
        except Exception:
            log.exception("removing %s failed", person.id)
        self._add(team, POLLY, f"{person.name} left the team.", kind="system")
        return team

    async def dismiss(self, team_id: str) -> Team:
        """Cancels running work, removes the agents and frees the floor."""
        team = self.team(team_id)
        del self.teams[team.id]  # first, so nothing below wakes or posts to a team that is going
        self.posts.pop(team.id, None)
        self.inbox.clear(team.id)
        self._run.pop(team.id, None)
        ids = [team.leadId, *team.memberIds]
        for agent_id in ids:
            self._mail.pop(agent_id, None)
            worker = self._workers.pop(agent_id, None)
            if worker is not None:
                worker.cancel()
        for agent_id in ids:
            try:
                await self.gateway.cancel(agent_id)
                await self.gateway.remove_agent(agent_id)
            except Exception:
                log.exception("removing %s failed", agent_id)
        self._save()
        self._emit("team.dismissed", team=team)
        return team

    # --- saving and events ---------------------------------------------------------------------

    def _save(self) -> None:
        try:
            self.store.save(
                list(self.proposals.values()),
                list(self.teams.values()),
                [p for team_posts in self.posts.values() for p in team_posts],
            )
        except OSError:
            log.exception("could not save the teams")

    def _emit(self, kind: str, **records) -> None:
        self.hub.publish(
            {"type": kind, **{k: v.model_dump(mode="json", by_alias=True) for k, v in records.items()}}
        )

    async def close(self) -> None:
        tasks = [*self._workers.values(), *self._tasks]
        for t in tasks:
            t.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
