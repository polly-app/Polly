from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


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
    # Daytona's own variable names, so they are not prefixed. Never logged.
    daytona_api_key: str = Field(default="", validation_alias=AliasChoices("DAYTONA_API_KEY"), repr=False)


def load_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
