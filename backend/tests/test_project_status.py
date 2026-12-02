from sqlalchemy import select

from alembic import command
from app.models import Project, RoleKey
from tests.test_pins import alembic_config


def test_project_status_persists_and_rejects_invalid_values(client, make_user, make_project, auth):
    admin = make_user()
    existing = make_project({admin: RoleKey.admin})
    headers = auth(admin)
    projects = client.get("/api/projects", headers=headers).json()
    assert next(project for project in projects if project["id"] == str(existing.id))["status"] == "active"

    created = client.post("/api/projects", headers=headers, json={"name": "Future project", "status": "planned"})
    assert created.status_code == 201, created.text
    url = f"/api/projects/{created.json()['id']}"
    assert created.json()["status"] == "planned"
    assert client.patch(url, headers=headers, json={"status": "on_hold"}).json()["status"] == "on_hold"
    assert client.get(url, headers=headers).json()["status"] == "on_hold"
    assert client.patch(url, headers=headers, json={"status": "completed"}).json()["status"] == "completed"
    assert client.patch(url, headers=headers, json={"status": "invalid"}).status_code == 422
    assert client.patch(url, headers=headers, json={"status": None}).status_code == 422
    assert client.get(url, headers=headers).json()["status"] == "completed"


def test_project_status_migration_defaults_existing_rows(db, make_user, make_project):
    admin = make_user()
    project = make_project({admin: RoleKey.admin})
    db.commit()
    with db.get_bind().connect() as connection:
        config = alembic_config(connection)
        command.downgrade(config, "0005")
        command.upgrade(config, "head")
        assert connection.scalar(select(Project.status).where(Project.id == project.id)) == "active"
