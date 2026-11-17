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
    # Connected apps: the Composio key, from the environment or `backend/.env`. The tablet's
    # Settings tab can hold one too; this one wins.
    composio_api_key: str = Field(
        default="", validation_alias=AliasChoices("COMPOSIO_API_KEY", "POLLY_COMPOSIO_API_KEY")
    )


def load_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
