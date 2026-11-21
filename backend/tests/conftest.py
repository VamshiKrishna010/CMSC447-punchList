"""Test fixtures: a fresh database per test, built by the real Alembic migration.

In-memory SQLite by default. Set TEST_DATABASE_URL to run against PostgreSQL instead; that
URL's database is only used to create and drop throwaway punchlist_test_* databases."""

import io
import os
import tempfile
import uuid
from collections.abc import Callable

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
TEST_DATABASE_PREFIX = "punchlist_test_"
TEMPLATE_DATABASE = f"{TEST_DATABASE_PREFIX}template"

os.environ.update(
    {
        "ENVIRONMENT": "test",
        "DATABASE_URL": "sqlite://",
        "ENABLE_SCHEDULER": "false",
        "COOKIE_SECURE": "false",
        "STORAGE_DIR": tempfile.mkdtemp(prefix="punchlist-test-"),
        "JWT_SECRET": "test-secret-test-secret-test-secret-0123",
    }
)

import pytest  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from reportlab.pdfgen import canvas  # noqa: E402
from sqlalchemy import make_url, text  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from alembic import command  # noqa: E402
from app.config import BACKEND_DIR  # noqa: E402
from app.db import make_engine  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import ROLE_IDS, Company, CompanyType, Project, ProjectMember, RoleKey, User  # noqa: E402
from app.security import hash_password  # noqa: E402
from app.services import email  # noqa: E402

PASSWORD = "Retrievers2026"
PASSWORD_HASH = hash_password(PASSWORD)


def run_migrations(engine) -> None:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["configure_logger"] = False
    with engine.connect() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "head")


def postgres_url(database: str) -> str:
    return make_url(TEST_DATABASE_URL).set(database=database).render_as_string(hide_password=False)


def drop_database(admin, name: str) -> None:
    admin.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))


@pytest.fixture(scope="session")
def postgres_admin():
    """An autocommit connection for CREATE/DROP DATABASE; None when running on SQLite."""
    if not TEST_DATABASE_URL:
        yield None
        return
    if not TEST_DATABASE_URL.startswith("postgresql"):
        pytest.exit("TEST_DATABASE_URL must be a postgresql:// URL.", returncode=2)
    engine = make_engine(TEST_DATABASE_URL, isolation_level="AUTOCOMMIT")
    with engine.connect() as connection:
        # Clear anything a crashed run left behind.
        pattern = TEST_DATABASE_PREFIX.replace("_", r"\_") + "%"
        leftovers = connection.scalars(text("SELECT datname FROM pg_database WHERE datname LIKE :p"), {"p": pattern})
        for name in leftovers.all():
            drop_database(connection, name)
        yield connection
    engine.dispose()


@pytest.fixture(scope="session")
def migrated_template(postgres_admin):
    """Run the real migrations once; each test gets a byte-for-byte copy."""
    if postgres_admin is not None:
        postgres_admin.execute(text(f'CREATE DATABASE "{TEMPLATE_DATABASE}"'))
        engine = make_engine(postgres_url(TEMPLATE_DATABASE))
        run_migrations(engine)
        engine.dispose()  # PostgreSQL can't copy a template that has open connections
        yield TEMPLATE_DATABASE
        drop_database(postgres_admin, TEMPLATE_DATABASE)
        return
    engine = make_engine("sqlite://", poolclass=StaticPool)
    run_migrations(engine)
    yield engine
    engine.dispose()


@pytest.fixture
def session_factory(migrated_template, postgres_admin):
    if postgres_admin is not None:
        name = f"{TEST_DATABASE_PREFIX}{uuid.uuid4().hex}"
        postgres_admin.execute(text(f'CREATE DATABASE "{name}" TEMPLATE "{migrated_template}"'))
        engine = make_engine(postgres_url(name))
        yield sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
        engine.dispose()
        drop_database(postgres_admin, name)
        return
    engine = make_engine("sqlite://", poolclass=StaticPool)
    source = migrated_template.raw_connection()
    target = engine.raw_connection()
    try:
        source.driver_connection.backup(target.driver_connection)
    finally:
        source.close()
        target.close()
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    yield factory
    engine.dispose()


@pytest.fixture
def db(session_factory) -> Session:
    with session_factory() as session:
        yield session


@pytest.fixture
def app(session_factory):
    return create_app(session_factory)


@pytest.fixture
def client(app):
    email.outbox.clear()
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def company(db) -> Company:
    record = Company(name="UMBC Facilities", type=CompanyType.facilities)
    db.add(record)
    db.commit()
    return record


@pytest.fixture
def make_user(db, company) -> Callable[..., User]:
    counter = {"n": 0}

    def make(first="Test", last=None, email_address=None, **extra) -> User:
        counter["n"] += 1
        user = User(
            first_name=first,
            last_name=last or f"User{counter['n']}",
            email=email_address or f"user{counter['n']}@umbc.test",
            company_id=company.id,
            password_hash=extra.pop("password_hash", PASSWORD_HASH),
            **extra,
        )
        db.add(user)
        db.commit()
        return user

    return make


@pytest.fixture
def make_project(db) -> Callable[..., Project]:
    def make(members: dict[User, RoleKey], name="Test project", **extra) -> Project:
        project = Project(name=name, **extra)
        db.add(project)
        db.flush()
        for user, role in members.items():
            db.add(ProjectMember(user_id=user.id, project_id=project.id, role_id=ROLE_IDS[role]))
        db.commit()
        return project

    return make


def login(client: TestClient, user: User, password: str = PASSWORD) -> dict[str, str]:
    response = client.post("/api/auth/login", json={"email": user.email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture
def auth(client) -> Callable[[User], dict[str, str]]:
    return lambda user: login(client, user)


def pdf_bytes(pages: int = 1) -> bytes:
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer)
    for page in range(pages):
        c.drawString(72, 720, f"Sheet page {page + 1}")
        c.rect(72, 72, 400, 400)
        c.showPage()
    c.save()
    return buffer.getvalue()


PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    b"\x00\x00\x00\x0cIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02\xfe\xa7V\xbd\xfa\x00\x00\x00\x00IEND\xaeB`\x82"
)


def upload(client: TestClient, url_info: dict, data: bytes) -> None:
    path = url_info["upload_url"].removeprefix("/api")
    response = client.put(f"/api{path}", content=data, headers=url_info["headers"])
    assert response.status_code == 204, response.text


@pytest.fixture
def upload_drawing(client):
    def make(project_id, headers, pages: int = 1, name="A-101 First Floor") -> dict:
        data = pdf_bytes(pages)
        info = client.post(
            f"/api/projects/{project_id}/drawings/upload-url",
            json={"file_name": "a101.pdf", "content_type": "application/pdf", "size_bytes": len(data)},
            headers=headers,
        )
        assert info.status_code == 200, info.text
        upload(client, info.json(), data)
        response = client.post(
            f"/api/projects/{project_id}/drawings", json={"key": info.json()["key"], "name": name}, headers=headers
        )
        assert response.status_code == 201, response.text
        return response.json()

    return make


@pytest.fixture
def create_item(client):
    def make(project_id, drawing_id, headers, **fields) -> dict:
        body = {
            "title": fields.pop("title", "Leaking sink trap"),
            "category": fields.pop("category", "plumbing"),
            "pin": {"drawing_id": drawing_id, "page_number": 1, "x": 0.25, "y": 0.5},
            **fields,
        }
        response = client.post(f"/api/projects/{project_id}/punch-items", json=body, headers=headers)
        assert response.status_code == 201, response.text
        return response.json()

    return make


@pytest.fixture
def world(make_user, make_project, auth, upload_drawing):
    """A project with one user per role, an outsider, and an uploaded drawing."""
    admin = make_user("Ada", "Admin")
    power = make_user("Pat", "Power")
    collab = make_user("Cal", "Collab")
    other = make_user("Olly", "Outsider")
    project = make_project({admin: RoleKey.admin, power: RoleKey.power_collaborator, collab: RoleKey.collaborator})
    make_project({other: RoleKey.admin}, name="Someone else's project")
    headers = {
        name: auth(user) for name, user in {"admin": admin, "power": power, "collab": collab, "other": other}.items()
    }
    drawing = upload_drawing(project.id, headers["admin"])
    return {
        "project": project,
        "drawing": drawing,
        "users": {"admin": admin, "power": power, "collab": collab, "other": other},
        "h": headers,
    }
