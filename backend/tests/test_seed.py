"""`python -m app.seed --reset` runs repeatedly and leaves only pinned items (BR-01)."""

import os
import subprocess
import sys
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.config import BACKEND_DIR
from app.db import make_engine

from .conftest import TEST_DATABASE_PREFIX, TEST_DATABASE_URL


@pytest.fixture
def seed_database(tmp_path, postgres_admin):
    """A throwaway database URL: a SQLite file, or a fresh PostgreSQL database with TEST_DATABASE_URL."""
    if postgres_admin is None:
        yield f"sqlite:///{(tmp_path / 'seed.db').as_posix()}"
        return
    name = f"{TEST_DATABASE_PREFIX}seed_{uuid.uuid4().hex}"
    postgres_admin.execute(text(f'CREATE DATABASE "{name}"'))
    yield make_url(TEST_DATABASE_URL).set(database=name).render_as_string(hide_password=False)
    postgres_admin.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))


def run(args: list[str], url: str, storage) -> subprocess.CompletedProcess:
    env = {**os.environ, "DATABASE_URL": url, "STORAGE_DIR": str(storage), "ENVIRONMENT": "development"}
    result = subprocess.run(
        [sys.executable, *args], cwd=BACKEND_DIR, env=env, capture_output=True, text=True, timeout=300
    )
    assert result.returncode == 0, result.stdout + result.stderr
    return result


def counts(url: str) -> tuple[int, int, str]:
    engine = make_engine(url)
    with engine.connect() as connection:
        items = connection.execute(text("SELECT count(*) FROM punch_item")).scalar()
        unpinned = connection.execute(text("SELECT count(*) FROM punch_item WHERE pin_id IS NULL")).scalar()
        version = connection.execute(text("SELECT version_num FROM alembic_version")).scalar()
    engine.dispose()
    return items, unpinned, version


def test_seed_reset_runs_twice_and_recovers_from_unpinned_items(seed_database, tmp_path):
    storage = tmp_path / "storage"
    run(["-m", "app.seed", "--reset"], seed_database, storage)
    first = counts(seed_database)
    run(["-m", "app.seed", "--reset"], seed_database, storage)
    assert counts(seed_database) == first
    items, unpinned, version = first
    assert items > 0 and unpinned == 0 and version == "0006"

    # A teammate's database from before 0004, holding an item the old "Remove pin" left unpinned.
    run(["-m", "alembic", "downgrade", "0003"], seed_database, storage)
    engine = make_engine(seed_database)
    with engine.begin() as connection:
        pin_id = connection.execute(text("SELECT pin_id FROM punch_item ORDER BY item_number LIMIT 1")).scalar()
        connection.execute(text("UPDATE punch_item SET pin_id = NULL WHERE pin_id = :id"), {"id": pin_id})
        connection.execute(text("DELETE FROM drawing_pin WHERE id = :id"), {"id": pin_id})
    engine.dispose()

    run(["-m", "app.seed", "--reset"], seed_database, storage)
    assert counts(seed_database) == first
