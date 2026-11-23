"""The Vault, the handoff outcomes and the browser rules, on the in-memory computer."""

import asyncio
import json
from pathlib import Path

import pytest
from test_computers import World

from polly_backend.agents.models import AgentRecord, ComputerAccess, Desk
from polly_backend.sandboxes import preamble, tools, wiring
from polly_backend.sandboxes.fake_provider import placeholder
from polly_backend.sandboxes.service import ComputerError
from polly_backend.sandboxes.vault import (
    ItemPatch,
    MemoryValues,
    NewItem,
    Vault,
    VaultError,
    scrub,
    site_matches,
)


class VaultWorld(World):
    def __init__(self, root: Path, **options) -> None:
        super().__init__(root, **options)
        self.values = MemoryValues()
        self.vault = Vault(
            root,
            self.values,
            self.events.append,
            home=lambda: self.service.home,
            agent_name=lambda agent_id: agent_id.upper(),
            set_needs_you=lambda agent_id, on: self.needs.append((agent_id, on)),
            ask_wait=options.get("login_wait", 240.0),
        )
        self.vault.secrets = self.service
        self.service.vault = self.vault

    def box(self):
        (box,) = self.fake.boxes.values()
        return box


KEY = "xi-1234567890abcdef"


def record(cloud: bool) -> AgentRecord:
    return AgentRecord(
        id="a", name="Ada", harness="claude", desk=Desk(level=1, index=0),
        access=ComputerAccess(cloud=cloud),
    )  # fmt: skip


def test_no_computer_means_no_tools_and_no_rules() -> None:
    assert wiring._tool_servers(record(False), "t") == []
    assert len(wiring._tool_servers(record(True), "t")) == 1
    assert preamble.part(record(False)) == ""
    rules = preamble.part(record(True))
    assert "request_secret" in rules and "Never ask for a password" in rules


def test_a_key_is_kept_in_the_keychain_and_only_a_placeholder_reaches_the_computer(
    tmp_path: Path,
) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path)
        item = await w.vault.create(
            NewItem(
                kind="key",
                name="elevenlabs api key",
                hosts=["https://api.elevenlabs.io/v1"],
                value=KEY,
            )
        )
        assert item.name == "ELEVENLABS_API_KEY" and item.hosts == ["api.elevenlabs.io"]
        assert item.hint == "cdef" and item.synced
        # The value is in the Keychain stand-in and the provider's store, nowhere else.
        assert w.values.values[item.id] == KEY
        assert KEY not in (tmp_path / "vault.json").read_text() and KEY not in str(w.events)
        assert KEY not in json.dumps(w.vault.view())
        name = w.vault.secret_name(item)
        assert w.fake.secrets[name] == (KEY, ["api.elevenlabs.io"])

        out = await tools.call_tool(
            w.service, "a", "computer_run", {"command": "echo $ELEVENLABS_API_KEY"}
        )
        assert out["output"].strip() == placeholder(name)
        assert w.box().secrets["ELEVENLABS_API_KEY"] == name
        # The computer was made with the base secret, so it never needs a restart for keys.
        assert "POLLY_VAULT" in w.box().secrets and ("stop", "fake-1") not in w.fake.calls

        listed = await tools.call_tool(w.service, "a", "vault_list", {})
        (row,) = listed["items"]
        assert row["env"] == "$ELEVENLABS_API_KEY" and row["ready"] and KEY not in str(listed)

    asyncio.run(run())


def test_a_key_needs_a_proper_name_and_hosts(tmp_path: Path) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path)
        with pytest.raises(VaultError, match="at least one host"):
            await w.vault.create(NewItem(kind="key", name="KEY_A", value="v"))
        with pytest.raises(VaultError, match="not a host name"):
            await w.vault.create(NewItem(kind="key", name="KEY_A", hosts=["not a host"], value="v"))
        with pytest.raises(VaultError, match="environment variable"):
            await w.vault.create(NewItem(kind="key", name="PATH", hosts=["api.x.com"], value="v"))
        await w.vault.create(NewItem(kind="key", name="KEY_A", hosts=["api.x.com"], value="v"))
        with pytest.raises(VaultError, match="already a key"):
            await w.vault.create(NewItem(kind="key", name="key-a", hosts=["api.x.com"], value="w"))

    asyncio.run(run())


def test_a_computer_made_before_keys_restarts_once_to_take_them(tmp_path: Path) -> None:
    async def run() -> None:
        w = World(tmp_path)
        await w.service.act("a", "computer_run", "Ran", lambda p, s: p.exec(s, "echo hi", None, 5))
        v = VaultWorld(tmp_path, fake=w.fake)
        await v.vault.create(
            NewItem(kind="key", name="KEY_A", hosts=["api.x.com"], value="secret-a")
        )
        out = await tools.call_tool(v.service, "a", "computer_run", {"command": "echo $KEY_A"})
        assert any("restarted once" in n for n in out["notes"])
        assert ("stop", "fake-1") in v.fake.calls
        again = await tools.call_tool(v.service, "a", "computer_run", {"command": "echo $KEY_A"})
        assert "notes" not in again

    asyncio.run(run())


def test_an_agent_asks_for_a_key_and_the_user_saves_it(tmp_path: Path) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path)
        call = asyncio.create_task(
            tools.call_tool(
                w.service, "a", "request_secret",
                {"name": "ELEVENLABS_API_KEY", "hosts": ["api.elevenlabs.io"], "why": "For voice-overs."},
            )
        )  # fmt: skip
        await asyncio.sleep(0.02)
        (ask,) = w.vault.pending_asks()
        assert ask["title"] == "A asks for a key · ELEVENLABS_API_KEY"
        assert "never sees it" in ask["detail"] and w.needs[-1] == ("a", True)
        await w.vault.answer(ask["id"], KEY, None, "agent")
        reply = await call
        assert reply["outcome"] == "saved" and "$ELEVENLABS_API_KEY" in reply["message"]
        (item,) = w.vault.items.values()
        assert item.agents == ["a"] and w.needs[-1] == ("a", False)
        assert KEY not in str(w.events) and KEY not in str(reply)
        # Only the agent that asked may use it.
        assert w.vault.listing("b") == []

    asyncio.run(run())


def test_a_key_request_declined_or_not_answered(tmp_path: Path) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path, login_wait=0.05)
        args = {"name": "SERP_KEY", "hosts": ["serpapi.com"]}
        late = await tools.call_tool(w.service, "a", "request_secret", args)
        assert late["waiting"] is True and "not ask in the chat" in late["message"]
        (ask,) = w.vault.pending_asks()
        call = asyncio.create_task(tools.call_tool(w.service, "a", "request_secret", args))
        await asyncio.sleep(0.01)
        assert len(w.vault.pending_asks()) == 1  # the same request, not a second one
        assert w.vault.decline(ask["id"]) is True
        assert (await call)["outcome"] == "declined"

    asyncio.run(run())


def test_a_login_is_filled_only_on_its_site_and_only_into_the_right_field(tmp_path: Path) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path)
        login = await w.vault.create(
            NewItem(kind="login", name="Shop", site="https://www.shop.example/login",
                    username="ada@shop.example", value="hunter2-long")
        )  # fmt: skip
        assert login.site == "shop.example"
        await tools.call_tool(w.service, "a", "browser_open", {"url": "https://evil.example/login"})
        with pytest.raises(ComputerError, match="only for shop.example"):
            await tools.call_tool(
                w.service, "a", "vault_fill", {"item": "Shop", "part": "password", "ref": "e2"}
            )
        await tools.call_tool(w.service, "a", "browser_open", {"url": "https://shop.example/login"})
        with pytest.raises(ComputerError, match="not a password field"):
            await tools.call_tool(
                w.service, "a", "vault_fill", {"item": "shop", "part": "password", "ref": "e1"}
            )
        filled = await tools.call_tool(
            w.service, "a", "vault_fill", {"item": "Shop", "part": "username", "ref": "e1"}
        )
        assert filled == {
            "filled": "username",
            "item": "Shop",
            "into": "Email",
            "on": "shop.example",
        }
        await tools.call_tool(
            w.service, "a", "vault_fill", {"item": "Shop", "part": "password", "ref": "e2"}
        )
        assert w.box().filled["e2"] == "hunter2-long"
        assert "hunter2-long" not in str(w.events)
        assert [u.what for u in w.vault.items[login.id].uses] == [
            "Filled username on shop.example",
            "Filled password on shop.example",
        ]
        # A value the agent may use never shows in a tool reply.
        out = await tools.call_tool(
            w.service, "a", "computer_run", {"command": "echo hunter2-long"}
        )
        assert out["output"].strip() == "[secret:Shop]"

    asyncio.run(run())


def test_details_are_typed_into_forms(tmp_path: Path) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path)
        await w.vault.create(
            NewItem(
                kind="details",
                name="Me",
                details={"email": "ada@x.com", "name": "Ada L", "phone": " "},
            )
        )
        (row,) = (await tools.call_tool(w.service, "a", "vault_list", {}))["items"]
        assert row["parts"] == ["name", "email"]
        await tools.call_tool(w.service, "a", "browser_open", {"url": "https://shop.example/"})
        await tools.call_tool(
            w.service, "a", "vault_fill", {"item": "Me", "part": "email", "ref": "e2"}
        )
        assert w.box().filled["e2"] == "ada@x.com"
        with pytest.raises(ComputerError, match="has no 'taxId'"):
            await tools.call_tool(
                w.service, "a", "vault_fill", {"item": "Me", "part": "taxId", "ref": "e2"}
            )
        with pytest.raises(ComputerError, match="not a text field"):
            await tools.call_tool(
                w.service, "a", "vault_fill", {"item": "Me", "part": "email", "ref": "e1"}
            )

    asyncio.run(run())


def test_who_may_use_an_item_and_what_changes_reach_the_computer(tmp_path: Path) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path)
        item = await w.vault.create(
            NewItem(
                kind="key", name="KEY_A", hosts=["api.x.com"], value="first-value", agents=["b"]
            )
        )
        assert w.vault.listing("a") == []
        with pytest.raises(ComputerError, match='no "KEY_A"'):
            await tools.call_tool(
                w.service, "a", "vault_fill", {"item": "KEY_A", "part": "x", "ref": "e1"}
            )
        await w.vault.update(item.id, ItemPatch(agents="all", value="second-value"))
        assert w.fake.secrets[w.vault.secret_name(item)][0] == "second-value"
        await tools.call_tool(w.service, "a", "computer_run", {"command": "echo $KEY_A"})
        assert "KEY_A" in w.box().secrets
        await w.vault.delete(item.id)
        assert w.vault.secret_name(item) not in w.fake.secrets and item.id not in w.values.values
        await asyncio.sleep(0.01)
        assert "KEY_A" not in w.box().secrets
        w.vault.forget_agent("b")

    asyncio.run(run())


def test_handoff_outcomes_reach_the_agent(tmp_path: Path) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path)
        call = asyncio.create_task(
            tools.call_tool(
                w.service, "a", "ask_user_on_computer",
                {"task": "Enter the code from your phone", "why": "GitHub sent a code."},
            )
        )  # fmt: skip
        await asyncio.sleep(0.02)
        (ask,) = w.service.pending_asks()
        assert ask["title"] == "A needs you · Enter the code from your phone"
        w.service.resolve_login(ask["id"], "open_computer")
        await asyncio.sleep(0.02)
        assert w.service.view("a")["loginAsk"]["task"] == "Enter the code from your phone"
        w.service.handback("a", "user", "couldnt", "It asked for a code on someone else's phone")
        reply = await call
        assert reply["outcome"] == "couldnt" and "Do not ask again" in reply["message"]
        assert reply["userNote"] == "It asked for a code on someone else's phone"
        assert (
            w.service.view("a")["lastActions"][-1]["text"] == "You could not do it and handed back"
        )

    asyncio.run(run())


def test_a_user_who_walks_away_hands_back_as_left(tmp_path: Path) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path, idle_seconds=0.03)
        call = asyncio.create_task(
            tools.call_tool(w.service, "a", "ask_user_on_computer", {"task": "Sign up"})
        )
        await asyncio.sleep(0.02)
        w.service.resolve_login(w.service.pending_asks()[0]["id"], "open_computer")
        reply = await asyncio.wait_for(call, 2)
        assert reply["outcome"] == "left" and "may not be done" in reply["message"]

    asyncio.run(run())


def test_typing_only_goes_into_fields_and_the_cursor_and_page_follow(tmp_path: Path) -> None:
    async def run() -> None:
        w = VaultWorld(tmp_path)
        await tools.call_tool(w.service, "a", "browser_open", {"url": "https://shop.example/"})
        with pytest.raises(ComputerError, match="not a text field"):
            await tools.call_tool(w.service, "a", "browser_type", {"ref": "e1", "text": "x"})
        await tools.call_tool(w.service, "a", "browser_click", {"ref": "e4"})
        clicked = w.service.view("a")["lastActions"][-1]
        assert clicked["text"] == "Clicked Sign in" and (clicked["x"], clicked["y"]) == (512, 456)
        page = w.service.view("a")["page"]
        assert page["url"] == "https://shop.example/login" and page["canGoBack"]
        back = await tools.call_tool(w.service, "a", "browser_back", {})
        assert back["url"] == "https://shop.example/"
        # The address bar only answers the user while they hold control.
        assert await w.service.user_navigate("a", to="forward") is False
        await w.service.takeover("a")
        assert await w.service.user_navigate("a", url="https://shop.example/login") is True
        assert w.service.view("a")["page"]["title"] == "Sign in to shop.example"

    asyncio.run(run())


def test_site_matching_and_scrubbing() -> None:
    from polly_backend.sandboxes.vault import VaultItem

    whole = VaultItem(kind="login", name="G", site="github.com")
    exact = VaultItem(kind="login", name="G", site="github.com", match="address")
    assert site_matches(whole, "https://gist.github.com/x") and site_matches(
        whole, "https://www.github.com"
    )
    assert not site_matches(whole, "https://github.com.evil.example")
    assert not site_matches(exact, "https://gist.github.com") and site_matches(
        exact, "https://github.com/"
    )
    assert scrub({"a": ["xx-secret-xx"]}, [("secret", "K")]) == {"a": ["xx-[secret:K]-xx"]}
