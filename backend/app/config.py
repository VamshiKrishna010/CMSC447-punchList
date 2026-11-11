"""Runtime settings. Secrets come only from the environment (SRS 8.1.7)."""

from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    environment: str = "development"
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'punchlist.db').as_posix()}"
    jwt_secret: str = Field(default="dev-only-change-me-dev-only-change-me", min_length=32)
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
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.reporting_timezone)


@lru_cache
def get_settings() -> Settings:
    return Settings()
