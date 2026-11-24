"""`risk(action, context)`: the one table that says whether an action runs, asks first, or is never
done (requirement 5.4, 5.6; design D11).

Python is the authority. `RiskGuard.risk` in `PollyCompanionCore` mirrors it, and both run the cases
in `apps/macos/PollyTests/Fixtures/companion_risk.json`. Change a rule here, in Swift and in the
fixture in one commit.

Order of the rules (the first that matches wins):

1. `deny`: the app is on the deny list, or the field is a secure field. Never done, never asked.
2. `ask`: a shell or Terminal app; a click or choice whose label is a consequence word (send, post,
   buy, delete, pay, sign in, ...); a click on something with no label (a point, or an unnamed element); a typed line that ends
   in a newline, or Return, in a chat, mail or browser window (it sends); Cmd + Return, Cmd + Q,
   Cmd + Delete anywhere; the first action in an app this session.
3. `allow`: everything else, and `snapshot` always (what it may read is M8's rules).

Words are matched whole, on the label lower-cased with every run of other characters as one space,
so "Sender" is not "send" and "Sign-in" is "sign in"."""

from dataclasses import dataclass, field
from typing import Literal

RiskClass = Literal["allow", "ask", "deny"]

OPS = ("snapshot", "click", "type", "press", "scroll", "select", "open_app")

# A label that names something with a consequence. Single words and two-word phrases.
DANGER = (
    "send", "post", "buy", "purchase", "pay", "delete", "remove", "erase", "trash", "submit",
    "publish", "order", "checkout", "transfer", "install", "uninstall", "overwrite", "reset",
    "format", "sign in", "sign up", "sign out", "log in", "log out", "login", "logout",
    "place order", "empty trash", "replace all",
)  # fmt: skip

SHELL_APPS = (
    "com.apple.terminal", "com.googlecode.iterm2", "dev.warp.warp-stable", "net.kovidgoyal.kitty",
    "com.mitchellh.ghostty", "org.alacritty", "com.github.wez.wezterm",
)  # fmt: skip
SHELL_NAMES = ("terminal", "iterm", "iterm2", "warp", "kitty", "ghostty", "alacritty", "wezterm")

# Apps where a newline sends: chat, mail and browsers (a web chat or web mail looks like a browser).
SENDS_ON_RETURN = (
    "com.apple.mail", "com.apple.mobilesms", "com.tinyspeck.slackmacgap", "com.microsoft.teams2",
    "com.microsoft.outlook", "com.hnc.discord", "ru.keepcoder.telegram", "net.whatsapp.whatsapp",
    "org.whispersystems.signal-desktop", "com.apple.ichat", "com.readdle.smartemail-mac",
    "com.apple.safari", "com.google.chrome", "com.microsoft.edgemac", "com.brave.browser",
    "org.mozilla.firefox", "company.thebrowser.browser",
)  # fmt: skip

SETTINGS_APPS = ("com.apple.systempreferences", "com.apple.systemsettings")

_KEY_ALIASES = {
    "command": "cmd", "meta": "cmd", "super": "cmd", "enter": "return", "backspace": "delete",
    "del": "delete", "control": "ctrl", "option": "alt", "opt": "alt",
}  # fmt: skip


@dataclass(frozen=True)
class Action:
    op: str
    # The app the action is for: the front app, or for `open_app` the app to open.
    app: str
    bundle: str = ""
    # The element's label (a click, a choice), or the field's label (a type).
    label: str = ""
    # What a `type` types. Read for the newline rule only; never stored.
    text: str = ""
    keys: str = ""
    secure: bool = False
    # A click at a point the accessibility tree could not name.
    point: bool = False


@dataclass(frozen=True)
class Context:
    # An action in this app already ran this session (the user allowed the app).
    app_allowed: bool = False
    deny_apps: tuple[str, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class Risk:
    cls: RiskClass
    # A short, stable word: why. The fixture pins it so Swift says the same.
    why: str


def words(text: str) -> str:
    """Lower-case a-z0-9 words joined by one space, with a space at both ends."""
    out: list[str] = []
    cur = ""
    for ch in text.lower():
        if "a" <= ch <= "z" or "0" <= ch <= "9":
            cur += ch
        elif cur:
            out.append(cur)
            cur = ""
    if cur:
        out.append(cur)
    return " " + " ".join(out) + " "


def has_danger(label: str) -> bool:
    padded = words(label)
    return any(f" {word} " in padded for word in DANGER)


def normal_keys(keys: str) -> list[str]:
    """`Cmd+Return` -> ["cmd", "return"]."""
    parts = [p.strip().lower() for p in keys.replace("⌘", "cmd+").replace("↩", "return").split("+")]
    return [_KEY_ALIASES.get(p, p) for p in parts if p]


def _is_shell(name: str, bundle: str) -> bool:
    return bundle.lower() in SHELL_APPS or name.strip().lower() in SHELL_NAMES


def _sends_on_return(bundle: str) -> bool:
    return bundle.lower() in SENDS_ON_RETURN


def on_deny_list(action: Action, deny_apps: tuple[str, ...]) -> bool:
    denied = {d.strip().lower() for d in deny_apps} - {""}
    ids = {action.app.strip().lower(), action.bundle.strip().lower()} - {""}
    if ids & denied:
        return True
    # An app opened by name has no bundle id yet: "1Password" is caught by "com.1password.1password".
    # The app checks the real bundle id again before it opens anything.
    flat = "".join(ch for ch in action.app.lower() if ch.isalnum())
    return not action.bundle and len(flat) >= 4 and any(flat in d.replace(".", "").replace("-", "") for d in denied)


def types_into_field(keys: str) -> bool:
    """A key press that puts something into the focused field: one character, Cmd + V (paste) or
    Return. In a secure field it is refused like typing (`Computer._build`, `ActFeature.describe`)."""
    parts = normal_keys(keys)
    return len(keys.strip()) == 1 or parts == ["return"] or ("cmd" in parts and "v" in parts)


def risk(action: Action, context: Context) -> Risk:
    op = action.op
    if op == "snapshot":
        return Risk("allow", "read")
    if op not in OPS:
        return Risk("ask", "unknown-op")
    if on_deny_list(action, context.deny_apps):
        return Risk("deny", "deny-app")
    if action.secure:
        return Risk("deny", "secure-field")
    if _is_shell(action.app, action.bundle):
        return Risk("ask", "shell")
    if action.bundle.lower() in SETTINGS_APPS:
        return Risk("ask", "settings")
    if op in ("click", "select") and has_danger(action.label):
        return Risk("ask", "consequence")
    # A click on something with no name (a point, or an element that has no label) is a guess.
    if op == "click" and not action.label:
        return Risk("ask", "unseen-target")
    if op == "type" and action.text.endswith(("\n", "\r")) and _sends_on_return(action.bundle):
        return Risk("ask", "sends")
    if op == "press":
        keys = normal_keys(action.keys)
        if "cmd" in keys and any(k in keys for k in ("return", "q", "delete")):
            return Risk("ask", "key-consequence")
        if keys == ["return"] and _sends_on_return(action.bundle):
            return Risk("ask", "sends")
    if not context.app_allowed:
        return Risk("ask", "new-app")
    return Risk("allow", "ok")
