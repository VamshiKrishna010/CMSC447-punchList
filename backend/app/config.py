"""Runtime settings. Secrets come only from the environment (SRS 8.1.7)."""

from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent

DEFAULT_JWT_SECRET = "dev-only-change-me-dev-only-change-me"
# Placeholder values from the repo that must never sign tokens in production (SRS 8.1.7).
INSECURE_JWT_SECRETS = frozenset(
    {
        DEFAULT_JWT_SECRET,
        "change-me-to-a-long-random-string-at-least-32-chars",  # backend/.env.example
    }
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    environment: str = "development"
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'punchlist.db').as_posix()}"
    jwt_secret: str = Field(default=DEFAULT_JWT_SECRET, min_length=32)
    jwt_algorithm: str = "HS256"
    access_token_seconds: int = 900  # SRS 4.1.3: 15 minutes
    refresh_token_days: int = 7  # SRS 4.1.3: 7 days
    refresh_cookie_name: str = "pl_refresh"
    refresh_cookie_path: str = "/api/auth"
    cookie_secure: bool = True
    cors_origins: list[str] = ["http://localhost:5173"]

    login_max_attempts: int = 5  # SRS 4.1.4
    login_lock_minutes: int = 15
    reset_token_minutes: int = 60  # SRS 4.1.5
    invitation_token_hours: int = 72  # SRS 4.1.1

    # Due dates and overdue are evaluated in one reporting timezone.
    reporting_timezone: str = "America/New_York"

    # Object storage. "local" signs URLs served by this API; "s3" targets MinIO/S3.
    storage_backend: str = "local"
    storage_dir: Path = BACKEND_DIR / "storage"
    s3_endpoint_url: str | None = None
    s3_bucket: str = "punchlist"
    s3_access_key: str | None = None
    s3_secret_key: str | None = None
    s3_region: str = "us-east-1"
    presigned_url_seconds: int = 900  # SRS 8.1.5: 15 minutes
    public_base_url: str = "/api"

    # Outgoing mail. Without an SMTP host, emails are written to the log.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_from: str = "PunchList <no-reply@punchlist.local>"
    app_base_url: str = "http://localhost:5173"

    export_ttl_hours: int = 24  # SRS 4.14.5
    # In-process scheduler: emails every 30 s (SRS 8.5.2: within 2 minutes), reminders every 5 min.
    enable_scheduler: bool = True
    email_interval_seconds: int = 30
    scheduler_interval_seconds: int = 300

    @property
    def is_production(self) -> bool:
        return self.environment.strip().lower() in {"production", "prod"}

    @model_validator(mode="after")
    def _require_real_jwt_secret_in_production(self) -> "Settings":
        """Refuse to start in production with a JWT secret anyone can read in this repo (SRS 8.1.7)."""
        if self.is_production and self.jwt_secret in INSECURE_JWT_SECRETS:
            raise ValueError(
                "JWT_SECRET is set to a default or example value, which is not allowed when ENVIRONMENT=production. "
                "Set JWT_SECRET to a long random string, for example the output of: "
                'python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )
        return self

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.reporting_timezone)


@lru_cache
def get_settings() -> Settings:
    return Settings()
