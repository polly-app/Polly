"""The tool registry (a missing tools module is skipped, a broken one raises) and the test guard."""

import os
import socket
import sys
from pathlib import Path

import pytest
from conftest import CompanionGuard

from polly_backend.companion import registry
from polly_backend.companion.registry import ToolSpec


async def noop(args: dict) -> dict:
    return {}


def spec(name: str, target: str = "live") -> str:
    return (
        "from polly_backend.companion.registry import ToolSpec\n"
        "async def h(args): return {}\n"
        f"TOOLS = [ToolSpec({name!r}, 'd', {{}}, h, {target!r})]\n"
    )


@pytest.fixture
def pkg(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """A scratch package standing in for `companion/`."""
    root = tmp_path / "scratch_companion"
    root.mkdir()
    (root / "__init__.py").write_text("")
    monkeypatch.syspath_prepend(str(tmp_path))
    yield root
    for name in [n for n in sys.modules if n.startswith("scratch_companion")]:
        del sys.modules[name]


def test_the_real_registry_is_empty_in_m1() -> None:
    # M6 adds `ask_brain` (tools_brain); each later milestone adds its own tools module.
    assert {t.name for t in registry.tools()} >= {"ask_brain"}
    assert registry.MODULES == (
        "tools_look",
        "tools_locate",
        "tools_guide",
        "tools_explain",
        "tools_act",
        "tools_brain",
    )


def test_a_missing_module_is_skipped_and_a_present_one_is_read(pkg: Path) -> None:
    (pkg / "tools_a.py").write_text(spec("a"))
    found = registry.load(("tools_missing", "tools_a"), "scratch_companion")
    assert [t.name for t in found] == ["a"]
    assert isinstance(found[0], ToolSpec)


def test_a_broken_module_raises(pkg: Path) -> None:
    (pkg / "tools_a.py").write_text("raise RuntimeError('boom')\n")
    with pytest.raises(RuntimeError, match="boom"):
        registry.load(("tools_a",), "scratch_companion")


def test_a_module_missing_its_own_import_raises_not_skips(pkg: Path) -> None:
    (pkg / "tools_a.py").write_text("import not_a_real_package_xyz\nTOOLS = []\n")
    with pytest.raises(ModuleNotFoundError, match="not_a_real_package_xyz"):
        registry.load(("tools_a",), "scratch_companion")


def test_a_syntax_error_raises(pkg: Path) -> None:
    (pkg / "tools_a.py").write_text("def (:\n")
    with pytest.raises(SyntaxError):
        registry.load(("tools_a",), "scratch_companion")


def test_a_bad_entry_and_a_repeated_name_raise(pkg: Path) -> None:
    (pkg / "tools_a.py").write_text("TOOLS = ['x']\n")
    with pytest.raises(TypeError):
        registry.load(("tools_a",), "scratch_companion")
    (pkg / "tools_b.py").write_text(spec("same"))
    (pkg / "tools_c.py").write_text(spec("same"))
    with pytest.raises(ValueError, match="same"):
        registry.load(("tools_b", "tools_c"), "scratch_companion")


def test_tools_filter_by_target(pkg: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (pkg / "tools_a.py").write_text(spec("a", "live"))
    (pkg / "tools_b.py").write_text(spec("b", "brain"))
    monkeypatch.setattr(registry, "MODULES", ("tools_a", "tools_b"))
    monkeypatch.setattr(registry, "__package__", "scratch_companion")
    assert [t.name for t in registry.load(registry.MODULES, "scratch_companion")] == ["a", "b"]


def test_the_guard_trips_on_a_real_socket() -> None:
    with CompanionGuard() as guard:
        s = socket.socket()
        try:
            with pytest.raises(OSError, match="real socket"):
                s.connect(("192.0.2.1", 9))
            with pytest.raises(OSError):
                s.connect(("127.0.0.1", 9))
        finally:
            s.close()
    assert len(guard.violations) == 2


def test_the_guard_lets_the_event_loop_make_its_own_pair() -> None:
    import asyncio

    asyncio.run(asyncio.sleep(0))  # Windows makes a loopback socketpair for the loop


def test_the_guard_sees_a_gemini_key(monkeypatch: pytest.MonkeyPatch) -> None:
    guard = CompanionGuard()
    assert guard.env_problems() == []
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    assert guard.env_problems() == ["GEMINI_API_KEY"]
    monkeypatch.delenv("GEMINI_API_KEY")
    monkeypatch.setenv("POLLY_GEMINI_API_KEY", "k")
    assert guard.env_problems() == ["POLLY_GEMINI_API_KEY"]
    monkeypatch.delenv("POLLY_GEMINI_API_KEY")
    assert "GEMINI_API_KEY" not in os.environ
