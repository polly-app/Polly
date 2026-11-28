"""Companion records. Field names are camelCase on the wire, like the agent records."""

from pydantic import Field

from ..agents.models import Wire

# Bump when the consent text changes: the user must accept again before the companion turns on.
CONSENT_VERSION = 2

DENY_LIMIT = 200
NAME_LIMIT = 200

# Password managers and Keychain Access are never read (Requirement 6.6). The user may add more.
DEFAULT_DENY_APPS = [
    "com.apple.keychainaccess",
    "com.1password.1password",
    "com.agilebits.onepassword7",
    "com.bitwarden.desktop",
    "com.lastpass.LastPass",
    "com.dashlane.dashlanephonefinal",
    "org.keepassxc.keepassxc",
]


class CompanionSettings(Wire):
    enabled: bool = False
    # The consent version the user accepted (0: never).
    consent_version: int = 0
    hands_free: bool = False
    # The second hotkey, as the app names it (empty: none).
    hotkey2: str = ""
    # The brain's harness (empty: POLLY_COMPANION_HARNESS, else the default harness).
    harness: str = ""
    # The brain's model and effort on that harness: "" is the recommended pick (`brain.choice`:
    # Opus 5.5 on high for Claude Code and Kiro, else the office's), "auto" leaves it to the
    # harness, anything else is a value the harness lists.
    brain_model: str = ""
    brain_effort: str = ""
    warm_brain: bool = False
    computer_use: bool = False
    # "Read browser windows": browsers off the known list.
    browsers: bool = False
    proactive_apps: list[str] = Field(default_factory=list)
    # A kind of suggestion card -> when its mute ends (seconds since 1970).
    muted_kinds: dict[str, float] = Field(default_factory=dict)
    deny_apps: list[str] = Field(default_factory=lambda: list(DEFAULT_DENY_APPS))


class SettingsPatch(Wire):
    """`PUT /companion/settings`: only the fields that are sent change."""

    enabled: bool | None = None
    hands_free: bool | None = None
    hotkey2: str | None = Field(default=None, max_length=NAME_LIMIT)
    harness: str | None = Field(default=None, max_length=NAME_LIMIT)
    brain_model: str | None = Field(default=None, max_length=NAME_LIMIT)
    brain_effort: str | None = Field(default=None, max_length=60)
    warm_brain: bool | None = None
    computer_use: bool | None = None
    browsers: bool | None = None
    proactive_apps: list[str] | None = Field(default=None, max_length=DENY_LIMIT)
    muted_kinds: dict[str, float] | None = Field(default=None, max_length=DENY_LIMIT)
    deny_apps: list[str] | None = Field(default=None, max_length=DENY_LIMIT)


class ConsentBody(Wire):
    version: int
