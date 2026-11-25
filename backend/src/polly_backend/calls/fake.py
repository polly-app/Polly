"""A stand-in for ElevenLabs and Twilio: no call leaves the Mac. It accepts any key, imports any
number, and plays a short scripted call from the brief, line by line, so the whole flow (the card,
the live transcript, the result coming back to the agent) can be seen and tested for free.

A number ending in 0000 does not answer; one ending in 1111 is busy."""

import time

from .models import CallError, Voice

LINE_GAP = 2.4
RING = 2.0
WRAP = 1.5


class FakePhone:
    def __init__(self, speed: float = 1.0) -> None:
        # Tests run the script faster.
        self.speed = speed
        self.calls: dict[str, dict] = {}
        self.agents: dict[str, dict] = {}
        self.hung_up: list[str] = []
        self.redirected: list[str] = []

    def _now(self) -> float:
        return time.monotonic() * self.speed

    async def voices(self, key: str) -> list[Voice]:
        if key.strip() == "bad":
            raise CallError("ElevenLabs did not accept the key. Check it and paste it again.")
        return [
            Voice(id="fake-aria", name="Aria", about="American, female, calm"),
            Voice(id="fake-raj", name="Raj", about="Indian, male, warm"),
            Voice(id="fake-maya", name="Maya", about="Indian, female, clear"),
        ]

    async def create_agent(self, key: str, config: dict) -> str:
        agent_id = f"fake-agent-{len(self.agents) + 1}"
        self.agents[agent_id] = config
        return agent_id

    async def update_agent(self, key: str, agent_id: str, config: dict) -> None:
        self.agents[agent_id] = config

    async def import_number(self, key: str, number: str, label: str, sid: str, token: str) -> str:
        if not sid.startswith("AC"):
            raise CallError("Twilio did not accept the Account SID. It starts with AC.")
        return f"fake-number-{number[-4:]}"

    async def outbound(
        self, key: str, agent_id: str, number_id: str, to: str, client_data: dict
    ) -> tuple[str, str]:
        conversation_id = f"fake-conv-{len(self.calls) + 1}"
        call_sid = f"CAfake{len(self.calls) + 1:04d}"
        v = client_data.get("dynamic_variables", {})
        first = (
            client_data.get("conversation_config_override", {})
            .get("agent", {})
            .get("first_message")
        )
        who = v.get("caller_name", "the user")
        script = [
            ("user", f"Hello, {v.get('callee', 'good afternoon')}, how can I help?"),
            ("agent", first or f"Hi, this is an AI assistant calling for {who}."),
            ("agent", f"I'm calling about this: {v.get('goal', '')}"),
            ("user", "Let me check that for you. Yes, we can do that."),
            ("agent", f"Great. So to confirm, that is under {who}?"),
            ("user", "Yes, all set. Your reference is PL-4821."),
            ("agent", "Thank you so much. Goodbye!"),
        ]
        result = "answered"
        if to.endswith("0000"):
            result = "no_answer"
        elif to.endswith("1111"):
            result = "busy"
        self.calls[conversation_id] = {
            "start": self._now(),
            "script": script,
            "result": result,
            "goal": v.get("goal", ""),
            "who": who,
            "ended": None,
            "client_data": client_data,
            "to": to,
        }
        return conversation_id, call_sid

    async def conversation(self, key: str, conversation_id: str) -> dict:
        call = self.calls.get(conversation_id)
        if call is None:
            raise CallError("ElevenLabs has no such conversation.")
        elapsed = self._now() - call["start"]
        script = call["script"]
        talk = len(script) * LINE_GAP
        if call["ended"] is not None:
            talk = min(talk, call["ended"] - call["start"] - RING)
        phone = {"type": "twilio", "call_result": None}
        if call["result"] != "answered":
            if elapsed < RING * 3:
                return {"status": "initiated", "transcript": [], "metadata": {"phone_call": phone}}
            return {
                "status": "failed",
                "transcript": [],
                "metadata": {
                    "call_duration_secs": 0,
                    "phone_call": {**phone, "call_result": call["result"]},
                },
            }
        if elapsed < RING:
            return {"status": "initiated", "transcript": [], "metadata": {"phone_call": phone}}
        said = max(0, min(len(script), int((elapsed - RING) / LINE_GAP) + 1))
        if call["ended"] is not None:
            said = min(said, max(0, int(talk / LINE_GAP) + 1))
        lines = [
            {"role": role, "message": text, "time_in_call_secs": int(i * LINE_GAP)}
            for i, (role, text) in enumerate(script[:said])
        ]
        if elapsed < RING + talk:
            return {"status": "in-progress", "transcript": lines, "metadata": {"phone_call": phone}}
        if elapsed < RING + talk + WRAP:
            return {"status": "processing", "transcript": lines, "metadata": {"phone_call": phone}}
        complete = call["ended"] is None
        return {
            "status": "done",
            "transcript": lines,
            "metadata": {
                "call_duration_secs": int(talk),
                "termination_reason": "end_call tool" if complete else "Call ended by remote party",
                "phone_call": {**phone, "call_result": "answered"},
            },
            "analysis": {
                "call_successful": "success" if complete else "unknown",
                "transcript_summary": (
                    f"The assistant called for {call['who']} about: {call['goal']} The other side agreed "
                    "and gave reference PL-4821."
                    if complete
                    else "The call ended before the goal was settled."
                ),
                "data_collection_results": {
                    "outcome": {"value": "done" if complete else "not_done"},
                    "agreed": {"value": call["goal"] if complete else ""},
                    "reference": {"value": "PL-4821" if complete else ""},
                    "follow_up": {"value": ""},
                    "answers": {"value": ""},
                },
            },
        }

    def _end(self, call_sid: str) -> None:
        number = int(call_sid.removeprefix("CAfake") or 0)
        call = self.calls.get(f"fake-conv-{number}")
        if call is not None and call["ended"] is None:
            call["ended"] = self._now()

    async def hang_up(self, sid: str, token: str, call_sid: str) -> None:
        self.hung_up.append(call_sid)
        self._end(call_sid)

    async def redirect(self, sid: str, token: str, call_sid: str, twiml: str) -> None:
        self.redirected.append(call_sid)
        self._end(call_sid)
