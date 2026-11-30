"""The practice agent's scripted turns and the ACP tap, both used by the dev tools
(tools/dev-mcp): a script played over real ACP through the tap, and what the tap writes."""

import asyncio
import json
import sys
from pathlib import Path
from typing import Any

import acp
import pytest
from acp import schema

from polly_backend.agents import acp_tap, practice_script
from polly_backend.agents.session import tap_command


class Client:
    """A bare ACP client: keeps every update and answers permissions with `answer`."""

    def __init__(self, answer: str = "allow") -> None:
        self.updates: list[Any] = []
        self.asked: list[str] = []
        self.answer = answer

    def on_connect(self, conn: Any) -> None:
        pass

    async def session_update(self, session_id: str, update: Any, **kwargs: Any) -> None:
        self.updates.append(update)

    async def request_permission(self, options: list[Any], session_id: str, tool_call: Any, **kwargs: Any) -> Any:
        self.asked.append(tool_call.title)
        return schema.RequestPermissionResponse(outcome=schema.AllowedOutcome(outcome="selected", option_id=self.answer))

    async def ext_method(self, method: str, params: dict) -> dict:
        return {}

    async def ext_notification(self, method: str, params: dict) -> None:
        return None


async def _play(cwd: Path, text: str, tap: Path | None = None, answer: str = "allow") -> tuple[Client, Any]:
    client = Client(answer)
    command = [sys.executable, "-m", "polly_backend.agents.practice_agent"]
    if tap is not None:
        command = [sys.executable, "-m", "polly_backend.agents.acp_tap", str(tap), "agent-1", "practice", "--", *command]
    async with acp.spawn_agent_process(client, command[0], *command[1:], cwd=cwd) as (conn, _proc):
        await conn.initialize(protocol_version=acp.PROTOCOL_VERSION, client_capabilities=schema.ClientCapabilities())
        session = await conn.new_session(cwd=str(cwd), mcp_servers=[])
        try:
            result: Any = await conn.prompt(session_id=session.session_id, prompt=[schema.TextContentBlock(type="text", text=text)])
        except acp.RequestError as e:
            result = e
    return client, result


def _said(client: Client) -> str:
    return "".join(u.content.text for u in client.updates if getattr(u, "session_update", "") == "agent_message_chunk")


def test_load_reads_inline_and_named_scripts(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert practice_script.load('script:[{"say": "hi"}]') == [{"say": "hi"}]
    assert practice_script.load('script: {"steps": [{"wait": 1}]}') == [{"wait": 1}]
    (tmp_path / "one.json").write_text(json.dumps({"steps": [{"think": "x"}]}))
    monkeypatch.setenv("POLLY_PRACTICE_SCRIPTS", str(tmp_path))
    assert practice_script.load("script:one") == [{"think": "x"}]
    with pytest.raises(practice_script.ScriptError, match="No script"):
        practice_script.load("script:two")
    with pytest.raises(practice_script.ScriptError, match="not a script name"):
        practice_script.load("script:../one")
    with pytest.raises(practice_script.ScriptError, match="list of steps"):
        practice_script.load('script:{"steps": 3}')


def test_the_tap_hides_env_and_headers_at_any_depth() -> None:
    msg = {
        "method": "session/new",
        "params": {"mcpServers": [{"name": "a", "env": [{"name": "TOKEN", "value": "s3cret"}], "headers": {"Authorization": "Bearer x"}}]},
    }
    out = acp_tap.redact(msg)
    server = out["params"]["mcpServers"][0]
    assert server["env"] == [{"name": "TOKEN", "value": "[redacted]"}]
    assert server["headers"] == {"Authorization": "[redacted]"}
    assert "s3cret" not in json.dumps(out)


def test_tap_command_wraps_only_when_asked_and_installed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("POLLY_ACP_TAP", raising=False)
    assert tap_command([sys.executable, "-m", "x"], "a", "h") == [sys.executable, "-m", "x"]
    monkeypatch.setenv("POLLY_ACP_TAP", "/tmp/tap")
    wrapped = tap_command([sys.executable, "-m", "x"], "a", "h")
    assert wrapped[1:6] == ["-m", "polly_backend.agents.acp_tap", "/tmp/tap", "a", "h"] and wrapped[6] == "--"
    assert tap_command(["no-such-harness-here"], "a", "h") == ["no-such-harness-here"]


def test_a_script_plays_over_acp_through_the_tap(tmp_path: Path) -> None:
    steps = [
        {"think": "Planning."},
        {"plan": [{"content": "Write it", "status": "in_progress"}]},
        {"permission": {"title": "Write out.md"}},
        {"file": {"path": "out.md", "text": "hello\n"}},
        {"tool": {"title": "Run tests", "kind": "execute", "output": "2 passed"}},
        {"say": "All done."},
    ]
    tap = tmp_path / "tap"
    client, result = asyncio.run(_play(tmp_path, "The user says: script:" + json.dumps(steps), tap=tap))
    assert result.stop_reason == "end_turn"
    assert client.asked == ["Write out.md"]
    assert (tmp_path / "out.md").read_text() == "hello\n"
    kinds = [getattr(u, "session_update", "") for u in client.updates]
    assert "agent_thought_chunk" in kinds and "plan" in kinds and "tool_call" in kinds
    assert "All done." in _said(client)

    files = list(tap.glob("agent-1-practice-*.jsonl"))
    assert len(files) == 1
    lines = [json.loads(line) for line in files[0].read_text().splitlines()]
    assert lines[0]["dir"] == "start" and lines[0]["msg"]["agentId"] == "agent-1"
    methods = [(line["dir"], line["msg"].get("method")) for line in lines if isinstance(line["msg"], dict)]
    assert ("in", "initialize") in methods and ("in", "session/prompt") in methods
    assert ("out", "session/update") in methods and ("out", "session/request_permission") in methods


def test_a_denied_permission_stops_and_a_fail_step_fails_the_prompt(tmp_path: Path) -> None:
    script = 'script:[{"permission": {"title": "Delete it"}}, {"say": "never said"}]'
    client, result = asyncio.run(_play(tmp_path, script, answer="reject"))
    assert result.stop_reason == "end_turn" and "never said" not in _said(client)

    _, failed = asyncio.run(_play(tmp_path, 'script:[{"say": "starting"}, {"fail": "the disk is full"}]'))
    assert isinstance(failed, acp.RequestError)
    assert "the disk is full" in json.dumps(failed.to_error_obj())


def test_stop_reasons_are_passed_on(tmp_path: Path) -> None:
    _, result = asyncio.run(_play(tmp_path, 'script:[{"stop": "max_tokens"}]'))
    assert result.stop_reason == "max_tokens"
