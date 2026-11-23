"""Pin lifecycle uses real migrated storage and request-level project membership."""

import uuid

import pytest
from alembic.config import Config
from sqlalchemy import inspect, text

from alembic import command
from app.config import BACKEND_DIR


def unpinned(client, world, **fields):
    response = client.post(
        f"/api/projects/{world['project'].id}/punch-items",
        headers=world["h"]["admin"],
        json={"title": "Link this item", "category": "other", **fields},
    )
    assert response.status_code == 201, response.text
    assert response.json()["pin"] is None
    return response.json()


def payload(item, **extra):
    return {"punch_item_id": item["id"], "page_number": 1, "x": 0.42, "y": 0.68, **extra}


@pytest.mark.parametrize("role", ["admin", "power"])
def test_link_move_remove_relink_survives_reads(client, world, role):
    item = unpinned(client, world)
    h = world["h"][role]
    url = f"/api/drawings/{world['drawing']['id']}/pins"
    pin = client.post(url, json=payload(item), headers=h)
    assert pin.status_code == 201, pin.text
    pin = pin.json()
    assert pin["x"] == 0.42 and pin["color"] == "#DC2626"
    assert client.post(url, json=payload(item), headers=h).json()["id"] == pin["id"]
    assert len(client.get(f"/api/drawings/{world['drawing']['id']}", headers=h).json()["pins"]) == 1
    assert client.post(url, json=payload(item, x=0.2), headers=h).status_code == 409
    moved = client.patch(f"/api/pins/{pin['id']}", headers=h, json={"x": 0.2, "y": 0.3})
    assert moved.status_code == 200, moved.text
    assert client.get(f"/api/punch-items/{item['id']}", headers=h).json()["pin"]["x"] == 0.2
    assert client.delete(f"/api/pins/{pin['id']}", headers=h).status_code == 204
    saved = client.get(f"/api/punch-items/{item['id']}", headers=h)
    assert saved.status_code == 200 and saved.json()["pin"] is None and saved.json()["drawing"] is None
    assert not client.get(f"/api/drawings/{world['drawing']['id']}", headers=h).json()["pins"]
    assert client.post(url, json=payload(item), headers=h).status_code == 201
    history = client.get(f"/api/punch-items/{item['id']}/history", headers=h).json()
    assert any(e["details"] and e["details"].get("operation") == "pin_removed" for e in history)


def test_reads_and_writes_respect_membership_and_assignment(client, world, create_item):
    p = world["project"].id
    d = world["drawing"]["id"]
    admin = world["h"]["admin"]
    collab = world["h"]["collab"]
    mine = create_item(p, d, admin, assignee_id=str(world["users"]["collab"].id))
    secret = create_item(p, d, admin, title="Other work")
    pins = client.get(f"/api/drawings/{d}", headers=collab).json()
    assert [pin["punch_item_id"] for pin in pins["pins"]] == [mine["id"]]
    assert pins["item_count"] == 1
    assert client.get(f"/api/punch-items/{secret['id']}", headers=collab).status_code == 404
    items = client.get(
        f"/api/projects/{p}/punch-items?assignee_id={world['users']['admin'].id}", headers=collab
    ).json()["items"]
    assert [i["id"] for i in items] == [mine["id"]]
    for role in ["collab", "other"]:
        h = world["h"][role]
        assert client.post(f"/api/drawings/{d}/pins", json=payload(mine), headers=h).status_code in (403, 404)
        assert client.patch(f"/api/pins/{mine['pin']['id']}", json={"x": 0.1, "y": 0.1}, headers=h).status_code in (
            403,
            404,
        )
        assert client.delete(f"/api/pins/{mine['pin']['id']}", headers=h).status_code in (403, 404)
    assert client.post(f"/api/drawings/{d}/pins", json=payload(mine)).status_code == 401


def test_rejects_cross_project_bounds_and_archive(client, world, make_project, upload_drawing):
    from app.models import RoleKey

    item = unpinned(client, world)
    h = world["h"]["admin"]
    d = world["drawing"]["id"]
    other = make_project({world["users"]["admin"]: RoleKey.admin})
    other_d = upload_drawing(other.id, h)
    assert client.post(f"/api/drawings/{other_d['id']}/pins", json=payload(item), headers=h).status_code == 422
    for extra in [
        {"x": 1.1},
        {"y": -0.1},
        {"page_number": 2},
        {"page_number": 0},
        {"punch_item_id": str(uuid.uuid4())},
    ]:
        assert client.post(f"/api/drawings/{d}/pins", json=payload(item, **extra), headers=h).status_code == 422
    assert client.patch(f"/api/drawings/{d}", json={"is_archived": True}, headers=h).status_code == 200
    assert client.post(f"/api/drawings/{d}/pins", json=payload(item), headers=h).status_code == 409


def test_migration_preserves_populated_items_and_history(client, world, create_item, db):
    item = create_item(world["project"].id, world["drawing"]["id"], world["h"]["admin"])
    db.commit()
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["configure_logger"] = False
    with db.get_bind().connect() as connection:
        config.attributes["connection"] = connection
        command.downgrade(config, "0001")
        command.upgrade(config, "head")
        sqlite = connection.dialect.name == "sqlite"  # PostgreSQL always enforces foreign keys
        if sqlite:
            assert connection.exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
        assert next(c for c in inspect(connection).get_columns("punch_item") if c["name"] == "pin_id")["nullable"]
        assert connection.execute(text("SELECT count(*) FROM punch_item")).scalar() == 1
        assert connection.execute(text("SELECT count(*) FROM activity_history")).scalar() >= 1
        if sqlite:
            assert connection.execute(text("PRAGMA foreign_key_check")).all() == []
    assert client.get(f"/api/punch-items/{item['id']}", headers=world["h"]["admin"]).status_code == 200
