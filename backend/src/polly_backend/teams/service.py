"""The team service: proposals, teams on their floors, tasks, mailboxes, sign-offs, the
hand-over and the wrap-up. It owns the truth about teams and announces every change on the hub.

Agents are reached only through an `AgentGateway`. Each agent has a mailbox; one worker per
agent delivers what is waiting as a single prompt and waits for the turn to end, so a busy agent
gets its mail when it is free and never two prompts at once."""

import asyncio
import logging

from . import drafter
from .floors import pick_floor
from .gateway import AgentGateway, StudioSeats
from .hub import EventHub
from .models import (
    USER,
    AgentRecord,
    Desk,
    MessageKind,
    Proposal,
    ProposalDraft,
    ProposalEdit,
    Signoff,
    Snapshot,
    Task,
    Team,
    TeamMessage,
    TeamPerson,
    now,
)

log = logging.getLogger("polly.teams")

# How many times in a row the Lead is nudged when the team has gone quiet, before it is "stuck".
MAX_NUDGES = 3
# Messages kept for the activity view.
MESSAGE_LIMIT = 400


# The user's choices on a sign-off, in the shape the agent engine uses for its own approvals.
SIGNOFF_OPTIONS = [
    {"id": "allow", "label": "Approve", "kind": "allow"},
    {"id": "deny", "label": "Reject", "kind": "deny"},
]


class TeamError(Exception):
    """A request that cannot be done. The message is shown to the caller as it is."""


class NotFound(TeamError):
    pass


def lead_instructions(
    team: Team, me: TeamPerson, studio_names: dict[str, str] | None = None
) -> str:
    names = studio_names or {}

    def where(p: TeamPerson) -> str:
        studio = names.get(p.studio)
        return f" (in the {studio}, with its tools)" if studio else ""

    people = "\n".join(
        f"- {p.name}: {p.title or 'member'}{where(p)}" for p in team.people if p.role == "member"
    )
    signoffs = "\n".join(f"- {s}" for s in team.signoffs) or "- nothing; do not ask the user"
    deliverables = "\n".join(f"- {d}" for d in team.deliverables)
    return (
        f'You are {me.name}, the Lead of the team "{team.name}". You run the work; the user does '
        "not coordinate it.\n\n"
        f"Your members:\n{people}\n\nWhat the team delivers:\n{deliverables}\n\n"
        "How to work, using the team tools:\n"
        "1. Call list_team to see your members and the task board.\n"
        "2. Split the goal into tasks, one owner each, with assign_task. Give work to members; "
        "do not do it yourself.\n"
        "3. End your turn. Results and messages from members arrive as new messages.\n"
        "4. When every task is done, check the results and call deliver with a short summary "
        "and the full result. deliver is refused while a task is open.\n"
        "Use message_teammate to answer or redirect a member, and update_task to change a task.\n"
        f"Ask the user only with request_signoff, and only for:\n{signoffs}\n"
        "If the user speaks to a member directly you are told; keep the plan in step."
    )


def member_instructions(team: Team, me: TeamPerson) -> str:
    lead = next(p for p in team.people if p.role == "lead")
    return (
        f'You are {me.name}, {me.title or "a member"} on the team "{team.name}". Your Lead is '
        f"{lead.name}.\n\n"
        "Tasks arrive as messages from your Lead. For each task: call update_task with status "
        '"doing", do the work, then call report_result with the full result. If you cannot '
        'finish, call update_task with status "blocked" and a note saying why.\n'
        "Use list_team to see the board and message_teammate to ask a teammate or your Lead. "
        "Do not ask the user; your Lead does that."
    )


def studio_instructions(team: Team, studio: str, know_how: str, me: TeamPerson | None = None) -> str:
    """For someone who works in a studio: where they sit and how the studio works."""
    everyone_here = all(p.studio for p in team.people)
    where = (
        "The whole team works there with you; reach each other with the team tools."
        if everyone_here
        else "The rest of the team is in the HQ; reach them with the team tools as usual."
    )
    work = (
        "You lead: give the work out with assign_task and check what comes back on the team's "
        "canvas (read_design, look, list_items); do not make it yourself."
        if me is not None and me.role == "lead"
        else "For each task, open a job with `start_job` (the task as its brief) and make it "
        "yourself, so your work lands on the team's canvas on your floor; then report_result."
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


class TeamService:
    def __init__(
        self,
        gateway: AgentGateway,
        hub: EventHub,
        default_harness: str = "claude-code",
        studios: StudioSeats | None = None,
    ) -> None:
        self.gateway = gateway
        self.studios = studios
        self.hub = hub
        self.default_harness = default_harness
        self.proposals: dict[str, Proposal] = {}
        self.teams: dict[str, Team] = {}
        self.tasks: dict[str, Task] = {}
        self.signoffs: dict[str, Signoff] = {}
        self.messages: list[TeamMessage] = []
        self._mail: dict[str, list[TeamMessage]] = {}
        self._workers: dict[str, asyncio.Task] = {}
        self._nudges: dict[str, int] = {}

    # --- reading ---------------------------------------------------------------------------

    def snapshot(self) -> Snapshot:
        return Snapshot(
            proposals=[p for p in self.proposals.values() if p.status == "pending"],
            teams=list(self.teams.values()),
            tasks=list(self.tasks.values()),
            messages=self.messages[-MESSAGE_LIMIT:],
            signoffs=[s for s in self.signoffs.values() if s.decision is None],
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

    def tasks_of(self, team: Team, current_round: bool = True) -> list[Task]:
        return [
            t
            for t in self.tasks.values()
            if t.teamId == team.id and (not current_round or t.round == team.round)
        ]

    def person(self, team: Team, agent_id: str) -> TeamPerson:
        for p in team.people:
            if p.id == agent_id:
                return p
        raise TeamError("That agent is not on this team.")

    def find_person(self, team: Team, who: str) -> TeamPerson:
        """A teammate by id or by name (any case)."""
        key = who.strip().lower()
        for p in team.people:
            if p.id.lower() == key or p.name.lower() == key:
                return p
        names = ", ".join(p.name for p in team.people)
        raise TeamError(f'Nobody called "{who}" is on this team. The team is: {names}.')

    # --- proposals -------------------------------------------------------------------------

    def propose(self, body: ProposalDraft) -> Proposal:
        if not body.goal.strip():
            raise TeamError("The goal is empty.")
        taken = [a.name for a in self.gateway.list_agents()]
        for pending in self.proposals.values():
            if pending.status == "pending":
                taken += [m.name for m in pending.members]
        proposal = drafter.draft(body, taken, self.default_harness)
        # A drafted studio this office does not have: the member works in the HQ.
        for member in proposal.members:
            if member.studio and self._studio_name(member.studio) is None:
                member.studio = ""
        self.proposals[proposal.id] = proposal
        self._emit("team.proposed", proposal=proposal)
        return proposal

    def _pending(self, proposal_id: str) -> Proposal:
        proposal = self.proposals.get(proposal_id)
        if proposal is None:
            raise NotFound("There is no such proposal.")
        if proposal.status != "pending":
            raise TeamError(f"This proposal was already {proposal.status}.")
        return proposal

    def edit_proposal(self, proposal_id: str, edit: ProposalEdit) -> Proposal:
        proposal = self._pending(proposal_id)
        changed = Proposal.model_validate(
            {**proposal.model_dump(), **edit.model_dump(exclude_none=True)}
        )
        self.proposals[proposal_id] = changed
        self._emit("team.proposal_updated", proposal=changed)
        return changed

    def reject(self, proposal_id: str) -> Proposal:
        proposal = self._pending(proposal_id)
        proposal.status = "rejected"
        self._emit("team.proposal_rejected", proposal=proposal)
        del self.proposals[proposal_id]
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
        """Creates the team, its floor and its agents, and gives the Lead the goal."""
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
                    title=m.title,
                    studio=home if m.role == "lead" else m.studio,
                )
                for m in ordered
            ],
            deliverables=proposal.deliverables,
            signoffs=proposal.signoffs,
        )
        proposal.teamId = team.id
        self.teams[team.id] = team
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
            proposal.status = "pending"
            proposal.teamId = None
            raise
        self._emit("team.created", team=team)
        self._emit("team.proposal_updated", proposal=proposal)
        del self.proposals[proposal_id]
        self._kickoff(team)
        return team

    def _kickoff(self, team: Team) -> None:
        """Gives the Lead the goal. Roles and tools are in each agent's instructions."""
        self._post(
            team,
            USER,
            team.leadId,
            "goal",
            f"The goal for your team:\n{team.goal}",
            shown=team.goal,
        )

    # --- mail ------------------------------------------------------------------------------

    def _post(
        self,
        team: Team,
        from_id: str,
        to_id: str,
        kind: MessageKind,
        text: str,
        *,
        shown: str | None = None,
        quiet: bool = False,
    ) -> TeamMessage:
        """Puts a message in `to_id`'s mailbox and in the team's activity. `shown` is the short
        text for the activity when the mailed text is long; `quiet` keeps it out of the activity."""
        mailed = TeamMessage(teamId=team.id, fromId=from_id, toId=to_id, kind=kind, text=text)
        if not quiet:
            public = mailed if shown is None else mailed.model_copy(update={"text": shown})
            self.messages.append(public)
            del self.messages[:-MESSAGE_LIMIT]
            self._emit("team.message", message=public)
        if to_id != USER:
            self._mail.setdefault(to_id, []).append(mailed)
            self._ensure_worker(to_id)
        return mailed

    def _ensure_worker(self, agent_id: str) -> None:
        if agent_id not in self._workers:
            self._workers[agent_id] = asyncio.get_running_loop().create_task(
                self._deliver_mail(agent_id)
            )

    def _name(self, team: Team, who: str) -> str:
        if who == USER:
            return "the user"
        return next((p.name for p in team.people if p.id == who), who)

    async def _deliver_mail(self, agent_id: str) -> None:
        team_id: str | None = None
        try:
            while self._mail.get(agent_id):
                batch = self._mail.pop(agent_id)
                team = self.teams.get(batch[0].teamId)
                if team is None:
                    return
                team_id = team.id
                text = "\n\n".join(
                    m.text
                    if m.kind == "goal"
                    else f"[reminder from Polly]\n{m.text}"
                    if m.kind == "nudge"
                    else f"[{m.kind} from {self._name(team, m.fromId)}]\n{m.text}"
                    for m in batch
                )
                try:
                    await self.gateway.prompt(agent_id, text)
                except asyncio.CancelledError:
                    raise
                except Exception as e:  # the engine failed: say so, never hang silently
                    log.exception("prompt to %s failed", agent_id)
                    self._set_status(team, "stuck")
                    who = self._name(team, agent_id)
                    self._post(team, agent_id, USER, "message", f"{who} could not run: {e}")
                    return
                # The engine does not raise when the agent's CLI is missing or not signed in:
                # the agent is left stuck or offline. Nudging it again would fail the same way.
                agent = self.gateway.get_agent(agent_id)
                if agent is not None and agent.state in ("stuck", "offline"):
                    self._set_status(team, "stuck")
                    who = self._name(team, agent_id)
                    why = agent.stateDetail or "its agent could not start."
                    self._post(team, agent_id, USER, "message", f"{who} could not run: {why}")
                    return
        finally:
            if self._workers.get(agent_id) is asyncio.current_task():
                del self._workers[agent_id]
        if team_id is not None:
            self._check_quiet(team_id)

    def _busy(self, team: Team) -> bool:
        ids = [team.leadId, *team.memberIds]
        return any(i in self._workers or self._mail.get(i) for i in ids)

    def _check_quiet(self, team_id: str) -> None:
        """Called when an agent's turn ends. A working team where nobody is in a turn and no
        mail is waiting has stopped by itself: nudge the Lead, and after a few tries say it is
        stuck."""
        team = self.teams.get(team_id)
        if team is None or team.status != "working" or self._busy(team):
            return
        count = self._nudges.get(team.id, 0) + 1
        self._nudges[team.id] = count
        if count > MAX_NUDGES:
            self._set_status(team, "stuck")
            self._post(
                team,
                team.leadId,
                USER,
                "message",
                "The team stopped making progress and needs a look.",
            )
            return
        tasks = self.tasks_of(team)
        open_tasks = [t for t in tasks if t.status != "done"]
        if not tasks:
            text = "No tasks exist yet. Split the goal into tasks with assign_task."
        elif not open_tasks:
            text = "Every task is done. Check the results with list_team, then call deliver."
        else:
            listed = "; ".join(
                f'"{t.title}" ({self._name(team, t.ownerId)}, {t.status})' for t in open_tasks
            )
            text = (
                f"Nobody is working, but these tasks are open: {listed}. Message the owner, "
                "reassign the task, or finish it another way."
            )
        self._post(team, USER, team.leadId, "nudge", text)

    def _progress(self, team: Team) -> None:
        self._nudges.pop(team.id, None)
        if team.status == "stuck":
            self._set_status(team, "working")

    def _set_status(self, team: Team, status) -> None:
        if team.status != status:
            team.status = status
            self._emit("team.updated", team=team)

    def _resolved(self, signoff: Signoff) -> None:
        """Announces the answer to a sign-off (`allow`, `deny` or `cancelled`)."""
        self.hub.publish(
            {
                "type": "approval.resolved",
                "id": signoff.id,
                "agentId": signoff.agentId,
                "decision": signoff.decision,
            }
        )

    def _emit(self, kind: str, **records) -> None:
        self.hub.publish({"type": kind, **{k: v.model_dump() for k, v in records.items()}})

    # --- tools (called by agents) ----------------------------------------------------------

    def _context(self, agent_id: str) -> tuple[Team, TeamPerson]:
        team = self.team_of(agent_id)
        if team is None:
            raise TeamError("You are not on a team.")
        return team, self.person(team, agent_id)

    def list_team(self, agent_id: str) -> dict:
        team, me = self._context(agent_id)
        return {
            "team": {
                "name": team.name,
                "goal": team.goal,
                "deliverables": team.deliverables,
                "signoffs": team.signoffs,
                "status": team.status,
            },
            "you": me.model_dump(),
            "people": [p.model_dump() for p in team.people],
            "tasks": [
                {
                    "id": t.id,
                    "title": t.title,
                    "detail": t.detail,
                    "owner": self._name(team, t.ownerId),
                    "ownerId": t.ownerId,
                    "status": t.status,
                    "note": t.note,
                    "result": t.result,
                }
                for t in self.tasks_of(team)
            ],
        }

    def assign_task(self, agent_id: str, member: str, title: str, detail: str = "") -> Task:
        team, me = self._context(agent_id)
        if me.role != "lead":
            raise TeamError("Only the Lead assigns tasks. Ask your Lead with message_teammate.")
        if team.status in ("delivered", "kept"):
            raise TeamError("The work is already delivered. Wait for a new goal.")
        if not title.strip():
            raise TeamError("A task needs a title.")
        owner = self.find_person(team, member)
        task = Task(
            teamId=team.id,
            round=team.round,
            title=title.strip(),
            detail=detail.strip(),
            ownerId=owner.id,
        )
        self.tasks[task.id] = task
        self._progress(team)
        self._emit("task.created", task=task)
        if owner.id != me.id:
            body = f'New task {task.id}: "{task.title}"' + (
                f"\n{task.detail}" if task.detail else ""
            )
            self._post(team, me.id, owner.id, "assignment", body, shown=f"Assigned: {task.title}")
        return task

    def _task(self, team: Team, task_id: str) -> Task:
        task = self.tasks.get(task_id.strip())
        if task is None or task.teamId != team.id:
            raise TeamError(
                f'There is no task "{task_id}" on this team. Call list_team for the ids.'
            )
        return task

    def update_task(
        self, agent_id: str, task_id: str, status: str | None = None, note: str | None = None
    ) -> Task:
        team, me = self._context(agent_id)
        task = self._task(team, task_id)
        if me.role != "lead" and task.ownerId != me.id:
            raise TeamError("You can only change your own tasks.")
        if status is not None:
            if status not in ("todo", "doing", "blocked", "done"):
                raise TeamError('Status is one of "todo", "doing", "blocked", "done".')
            task.status = status
        if note is not None:
            task.note = note.strip()
        task.updatedAt = now()
        self._progress(team)
        self._emit("task.updated", task=task)
        if task.status == "blocked" and me.role != "lead":
            self._post(
                team,
                me.id,
                team.leadId,
                "message",
                f'I am blocked on "{task.title}": {task.note or "no reason given"}',
            )
        return task

    def report_result(self, agent_id: str, task_id: str, result: str) -> Task:
        team, me = self._context(agent_id)
        task = self._task(team, task_id)
        if task.ownerId != me.id:
            raise TeamError("Only the owner of a task reports its result.")
        if not result.strip():
            raise TeamError("The result is empty.")
        task.status = "done"
        task.result = result.strip()
        task.updatedAt = now()
        self._progress(team)
        self._emit("task.updated", task=task)
        if me.role != "lead":
            self._post(
                team, me.id, team.leadId, "result",
                f'Task {task.id} "{task.title}" is done.\n{task.result}',
                shown=f"Done: {task.title}",
            )  # fmt: skip
        return task

    def message_teammate(self, agent_id: str, to: str, text: str) -> TeamMessage:
        team, me = self._context(agent_id)
        if not text.strip():
            raise TeamError("The message is empty.")
        other = self.find_person(team, to)
        if other.id == me.id:
            raise TeamError("That is you. Pick a teammate.")
        return self._post(team, me.id, other.id, "message", text.strip())

    def request_signoff(self, agent_id: str, question: str, detail: str = "") -> Signoff:
        team, me = self._context(agent_id)
        if me.role != "lead":
            raise TeamError("Only the Lead asks the user. Tell your Lead with message_teammate.")
        if not question.strip():
            raise TeamError("The question is empty.")
        signoff = Signoff(
            teamId=team.id, agentId=me.id, title=question.strip(), detail=detail.strip()
        )
        self.signoffs[signoff.id] = signoff
        self._progress(team)
        self._set_status(team, "needs_you")
        self._post(team, me.id, USER, "signoff", signoff.title)
        self.hub.publish({"type": "approval.requested", "approval": self._approval(signoff)})
        return signoff

    def _approval(self, signoff: Signoff) -> dict:
        team = self.teams.get(signoff.teamId)
        return {
            **signoff.model_dump(),
            "teamName": team.name if team else "",
            "options": SIGNOFF_OPTIONS,
            "ts": signoff.ts,
        }

    def pending_signoffs(self) -> list[dict]:
        """Sign-offs still waiting for the user, as the engine lists its own approvals."""
        return [self._approval(s) for s in self.signoffs.values() if s.decision is None]

    def resolve_signoff(self, signoff_id: str, decision: str, note: str = "") -> Signoff:
        """The user's answer. Merge point: the engine's `POST /approvals/{id}` calls this for
        ids that start with `signoff-`."""
        signoff = self.signoffs.get(signoff_id)
        if signoff is None:
            raise NotFound("There is no such sign-off.")
        if signoff.decision is not None:
            return signoff
        signoff.decision = decision
        self._resolved(signoff)
        team = self.teams.get(signoff.teamId)
        if team is not None:
            waiting = any(
                s.teamId == team.id and s.decision is None for s in self.signoffs.values()
            )
            if not waiting and team.status == "needs_you":
                self._set_status(team, "working")
            said = {"allow": "approved", "deny": "refused"}.get(decision, decision)
            answer = f'The user answered "{signoff.title}": {said}.' + (
                f" {note.strip()}" if note.strip() else ""
            )
            self._post(team, USER, team.leadId, "signoff", answer)
        return signoff

    def deliver(self, agent_id: str, summary: str, result: str) -> Team:
        team, me = self._context(agent_id)
        if me.role != "lead":
            raise TeamError("Only the Lead delivers.")
        if team.status in ("delivered", "kept"):
            raise TeamError("This goal is already delivered.")
        tasks = self.tasks_of(team)
        open_tasks = [t for t in tasks if t.status != "done"]
        if not tasks:
            raise TeamError("There are no tasks yet. Split the goal with assign_task first.")
        if open_tasks:
            listed = ", ".join(f'"{t.title}" ({t.status})' for t in open_tasks)
            raise TeamError(f"These tasks are still open: {listed}.")
        if any(s.teamId == team.id and s.decision is None for s in self.signoffs.values()):
            raise TeamError("The user has not answered your sign-off yet.")
        if not summary.strip() or not result.strip():
            raise TeamError("deliver needs a summary and a result.")
        team.summary = summary.strip()
        team.result = result.strip()
        team.status = "delivered"
        self._nudges.pop(team.id, None)
        self._emit("team.updated", team=team)
        self._emit("team.delivered", team=team)
        self._post(team, me.id, USER, "result", team.summary)
        return team

    # --- wrap-up ---------------------------------------------------------------------------

    def keep(self, team_id: str) -> Team:
        team = self.team(team_id)
        if team.status != "delivered":
            raise TeamError("A team can be kept once it has delivered.")
        self._set_status(team, "kept")
        return team

    def add_goal(self, team_id: str, goal: str) -> Team:
        """A follow-up goal for a team that has delivered. Earlier tasks leave the board."""
        team = self.team(team_id)
        if team.status not in ("delivered", "kept"):
            raise TeamError("This team is still working on its goal.")
        if not goal.strip():
            raise TeamError("The goal is empty.")
        team.goal = goal.strip()
        team.round += 1
        team.summary = ""
        team.result = ""
        team.status = "working"
        self._emit("team.updated", team=team)
        self._post(
            team,
            USER,
            team.leadId,
            "goal",
            f"A new goal for the team:\n{team.goal}",
            shown=team.goal,
        )
        return team

    async def dismiss(self, team_id: str) -> Team:
        """Cancels running work, removes the agents and frees the floor."""
        team = self.team(team_id)
        del self.teams[team.id]  # first, so nothing below nudges or mails a team that is going
        ids = [team.leadId, *team.memberIds]
        for agent_id in ids:
            self._mail.pop(agent_id, None)
            worker = self._workers.pop(agent_id, None)
            if worker is not None:
                worker.cancel()
        for signoff in self.signoffs.values():
            if signoff.teamId == team.id and signoff.decision is None:
                signoff.decision = "cancelled"
                self._resolved(signoff)
        for agent_id in ids:
            try:
                await self.gateway.cancel(agent_id)
                await self.gateway.remove_agent(agent_id)
            except Exception:
                log.exception("removing %s failed", agent_id)
        for task_id in [t.id for t in self.tasks.values() if t.teamId == team.id]:
            del self.tasks[task_id]
        self.messages = [m for m in self.messages if m.teamId != team.id]
        self._nudges.pop(team.id, None)
        self._emit("team.dismissed", team=team)
        return team

    # --- the user talks to a member ----------------------------------------------------------

    def notify_direct_message(self, agent_id: str, text: str) -> TeamMessage | None:
        """Tells the Lead that the user spoke to a member directly. Merge point: the engine's
        `POST /agents/{id}/messages` calls this. Nothing happens for the Lead itself or for an
        agent without a team."""
        team = self.team_of(agent_id)
        if team is None or agent_id == team.leadId or not text.strip():
            return None
        who = self._name(team, agent_id)
        note = (
            f'The user spoke to {who} directly: "{text.strip()}". {who} has the message. '
            "Keep the plan in step: adjust tasks if this changes them."
        )
        return self._post(
            team,
            USER,
            team.leadId,
            "direct_notice",
            note,
            shown=f'You told {who}: "{text.strip()}"',
        )
