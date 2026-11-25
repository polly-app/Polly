"""The phone side: ElevenLabs Agents carries the call (voice, listening, the model), over a Twilio
number the user owns and imported into their ElevenLabs account. Both bill the user's own
accounts. Only this module talks to them; `fake.FakePhone` stands in for it in tests and demos.

ElevenLabs has no API to hang up or hand over a live phone call, so those two go to Twilio with
the call's SID: hanging up completes the call, and taking over redirects it to a <Dial> of the
user's own phone."""

from typing import Any, Protocol
from xml.sax.saxutils import escape

import httpx

from .models import CallError, Voice

ELEVENLABS = "https://api.elevenlabs.io"
TWILIO = "https://api.twilio.com/2010-04-01"
TIMEOUT = 20.0


class PhoneClient(Protocol):
    async def voices(self, key: str) -> list[Voice]: ...

    async def create_agent(self, key: str, config: dict) -> str: ...

    async def update_agent(self, key: str, agent_id: str, config: dict) -> None: ...

    async def import_number(
        self, key: str, number: str, label: str, sid: str, token: str
    ) -> str: ...

    async def outbound(
        self, key: str, agent_id: str, number_id: str, to: str, client_data: dict
    ) -> tuple[str, str]: ...

    async def conversation(self, key: str, conversation_id: str) -> dict: ...

    async def hang_up(self, sid: str, token: str, call_sid: str) -> None: ...

    async def redirect(self, sid: str, token: str, call_sid: str, twiml: str) -> None: ...


def _say(status: int, body: Any, service: str) -> str:
    """An error from ElevenLabs or Twilio, as a sentence."""
    detail = body.get("detail") if isinstance(body, dict) else None
    if isinstance(detail, dict):
        detail = detail.get("message") or detail.get("status")
    if isinstance(detail, list) and detail:
        first = detail[0]
        detail = first.get("msg") if isinstance(first, dict) else str(first)
    if not detail and isinstance(body, dict):
        detail = body.get("message")
    if status == 401:
        return f"{service} did not accept the key. Check it and paste it again."
    if status == 402:
        return f"Your {service} account is out of credit or on a plan without this."
    if status == 429:
        return f"{service} is busy or the account hit its limit. Try again in a minute."
    return f"{service} said: {detail}" if detail else f"{service} answered {status}."


class ElevenLabsPhone:
    def __init__(self, http: httpx.AsyncClient | None = None) -> None:
        self._http = http

    def _client(self) -> httpx.AsyncClient:
        if self._http is None:
            self._http = httpx.AsyncClient(timeout=TIMEOUT)
        return self._http

    async def _el(
        self, key: str, method: str, path: str, body: dict | None = None, params: dict | None = None
    ) -> Any:
        try:
            res = await self._client().request(
                method,
                ELEVENLABS + path,
                json=body,
                params=params,
                headers={"xi-api-key": key},
            )
        except httpx.HTTPError as e:
            raise CallError(f"Could not reach ElevenLabs ({type(e).__name__}).") from e
        try:
            data = res.json() if res.content else {}
        except ValueError:
            data = {"detail": res.text[:200]}
        if res.status_code >= 400:
            raise CallError(_say(res.status_code, data, "ElevenLabs"))
        return data

    async def voices(self, key: str) -> list[Voice]:
        data = await self._el(key, "GET", "/v2/voices", params={"page_size": 100, "sort": "name"})
        out = []
        for v in data.get("voices", []) if isinstance(data, dict) else []:
            labels = v.get("labels") or {}
            about = ", ".join(
                str(labels[k]).replace("_", " ")
                for k in ("accent", "gender", "age", "use_case", "descriptive")
                if labels.get(k)
            )
            out.append(
                Voice(
                    id=str(v.get("voice_id", "")),
                    name=str(v.get("name", "")),
                    about=about,
                    preview=str(v.get("preview_url") or ""),
                )
            )
        return [v for v in out if v.id]

    async def create_agent(self, key: str, config: dict) -> str:
        data = await self._el(key, "POST", "/v1/convai/agents/create", config)
        agent_id = data.get("agent_id") if isinstance(data, dict) else None
        if not agent_id:
            raise CallError("ElevenLabs made the agent but gave no id back.")
        return str(agent_id)

    async def update_agent(self, key: str, agent_id: str, config: dict) -> None:
        await self._el(key, "PATCH", f"/v1/convai/agents/{agent_id}", config)

    async def import_number(self, key: str, number: str, label: str, sid: str, token: str) -> str:
        # Already imported (set up again, or from ElevenLabs' own page): use that one.
        listed = await self._el(key, "GET", "/v1/convai/phone-numbers")
        for item in listed if isinstance(listed, list) else []:
            if item.get("phone_number") == number and item.get("phone_number_id"):
                return str(item["phone_number_id"])
        data = await self._el(
            key,
            "POST",
            "/v1/convai/phone-numbers",
            {
                "phone_number": number,
                "label": label,
                "sid": sid,
                "token": token,
                "provider": "twilio",
            },
        )
        number_id = data.get("phone_number_id") if isinstance(data, dict) else None
        if not number_id:
            raise CallError("ElevenLabs took the number but gave no id back.")
        return str(number_id)

    async def outbound(
        self, key: str, agent_id: str, number_id: str, to: str, client_data: dict
    ) -> tuple[str, str]:
        data = await self._el(
            key,
            "POST",
            "/v1/convai/twilio/outbound-call",
            {
                "agent_id": agent_id,
                "agent_phone_number_id": number_id,
                "to_number": to,
                "conversation_initiation_client_data": client_data,
            },
        )
        if not isinstance(data, dict) or data.get("success") is False:
            message = data.get("message") if isinstance(data, dict) else ""
            raise CallError(f"ElevenLabs could not start the call. {message}".strip())
        return str(data.get("conversation_id") or ""), str(data.get("callSid") or "")

    async def conversation(self, key: str, conversation_id: str) -> dict:
        data = await self._el(key, "GET", f"/v1/convai/conversations/{conversation_id}")
        return data if isinstance(data, dict) else {}

    async def _twilio(self, sid: str, token: str, call_sid: str, form: dict) -> None:
        try:
            res = await self._client().post(
                f"{TWILIO}/Accounts/{sid}/Calls/{call_sid}.json", data=form, auth=(sid, token)
            )
        except httpx.HTTPError as e:
            raise CallError(f"Could not reach Twilio ({type(e).__name__}).") from e
        if res.status_code >= 400:
            try:
                body = res.json()
            except ValueError:
                body = {}
            raise CallError(_say(res.status_code, body, "Twilio"))

    async def hang_up(self, sid: str, token: str, call_sid: str) -> None:
        await self._twilio(sid, token, call_sid, {"Status": "completed"})

    async def redirect(self, sid: str, token: str, call_sid: str, twiml: str) -> None:
        await self._twilio(sid, token, call_sid, {"Twiml": twiml})


def takeover_twiml(caller_name: str, my_number: str, from_number: str) -> str:
    """What the other side hears while the user's phone rings, then the user on the line."""
    who = escape(caller_name or "them")
    return (
        "<Response>"
        f"<Say>One moment please, I am connecting you to {who} now.</Say>"
        f'<Dial callerId="{escape(from_number)}" timeout="30">{escape(my_number)}</Dial>'
        "</Response>"
    )
