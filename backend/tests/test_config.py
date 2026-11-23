"""SRS 8.1.7: the API must refuse to start in production with a default JWT secret."""

import os
import subprocess
import sys

import pytest
from pydantic import ValidationError

from app.config import BACKEND_DIR, DEFAULT_JWT_SECRET, INSECURE_JWT_SECRETS, Settings

STRONG_SECRET = "a-real-production-secret-that-is-long-enough-0123456789"


def make_settings(**values) -> Settings:
    return Settings(_env_file=None, **values)


@pytest.mark.parametrize("environment", ["production", "Production", "prod", " PRODUCTION "])
@pytest.mark.parametrize("secret", sorted(INSECURE_JWT_SECRETS))
def test_production_rejects_default_and_example_jwt_secrets(environment, secret):
    with pytest.raises(ValidationError, match="JWT_SECRET"):
        make_settings(environment=environment, jwt_secret=secret)


def test_production_accepts_a_real_secret():
    settings = make_settings(environment="production", jwt_secret=STRONG_SECRET)
    assert settings.is_production
    assert settings.jwt_secret == STRONG_SECRET


@pytest.mark.parametrize("environment", ["development", "test", "staging"])
def test_default_secret_is_still_allowed_outside_production(environment):
    settings = make_settings(environment=environment, jwt_secret=DEFAULT_JWT_SECRET)
    assert not settings.is_production


def test_short_secret_is_rejected_everywhere():
    with pytest.raises(ValidationError):
        make_settings(environment="development", jwt_secret="too-short")


def run_import(extra_env: dict[str, str]) -> subprocess.CompletedProcess:
    env = {**os.environ, "DATABASE_URL": "sqlite://", "ENABLE_SCHEDULER": "false", **extra_env}
    return subprocess.run(
        [sys.executable, "-c", "import app.main"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )


def test_app_refuses_to_start_in_production_with_default_secret():
    result = run_import({"ENVIRONMENT": "production", "JWT_SECRET": DEFAULT_JWT_SECRET})
    assert result.returncode != 0
    assert "JWT_SECRET" in result.stderr


def test_app_starts_in_production_with_a_real_secret():
    result = run_import({"ENVIRONMENT": "production", "JWT_SECRET": STRONG_SECRET})
    assert result.returncode == 0, result.stderr
