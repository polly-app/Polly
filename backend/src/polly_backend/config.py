import os
from pathlib import Path

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

# `backend/.env` also holds keys the code and the SDKs read straight from the environment
# (`DAYTONA_API_KEY`, `COMPOSIO_API_KEY`, `POLLY_GEMINI_API_KEY`, ...), so load it into the
# process once. A variable that is already set wins. Tests switch this off so a real key on
# the developer's machine can never reach them.
if os.environ.get("POLLY_SKIP_ENV_FILE") != "1":
    load_dotenv(Path(__file__).resolve().parents[2] / ".env", override=False)


class Settings(BaseSettings):
    """Runtime settings. The macOS app passes these as environment variables when it
    spawns the backend."""

    model_config = SettingsConfigDict(env_prefix="POLLY_", env_file=".env", extra="ignore")

    host: str = "127.0.0.1"
    # 0 = let the OS pick a free port; the chosen port is announced on stdout.
    port: int = 0
    # Shared secret the app sends on every request. Required: the backend refuses to start
    # without one so nothing else on the machine can drive local agents.
    token: str
    log_level: str = "info"
    # Where the staff, their conversations and their working folders are kept. Empty means
    # `~/Library/Application Support/Polly`.
    data_dir: str = ""
    # Agent computers (Daytona sandboxes, see `sandboxes/`). `sandbox_fake` swaps Daytona for an
    # in-memory stand-in. The snapshot is the image a computer starts from (empty: Daytona's
    # default). Auto-stop is in minutes of idle time and is never less than 1.
    sandbox_fake: bool = False
    sandbox_snapshot: str = ""
    sandbox_autostop_minutes: int = 15
    # Comma-separated domains a computer may reach (empty: Daytona's default rules).
    sandbox_allow_domains: str = ""
    # The browser command inside the sandbox (empty: the first of chromium, chrome, firefox).
    sandbox_browser: str = ""
    # The notch companion (see `companion/`). `companion_fake` swaps every outside service for a
    # stand-in (no key, no network). The harness runs the hidden brain (empty: the default
    # harness). Idle seconds: how long the Live session stays open after the last reply. The
    # models are the Gemini API's, for explainers, locating things on screen and suggestions.
    companion_fake: bool = False
    companion_harness: str = ""
    companion_idle_seconds: int = 20
    companion_explain_model: str = "gemini-3.1-flash-lite"
    companion_locate_model: str = "gemini-3.1-flash-lite"
    companion_suggest_model: str = "gemini-3.1-flash-lite"


def load_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
