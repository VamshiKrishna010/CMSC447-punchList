"""Every punch item keeps exactly one pin (BR-01, SRS 6.2.9); pins can be moved but not removed (4.5.6)."""

import pytest
from alembic.config import Config
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

from alembic import command
from app.config import BACKEND_DIR


def alembic_config(connection) -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["configure_logger"] = False
    config.attributes["connection"] = connection
    return config


def pin_id_nullable(connection) -> bool:
    nullable = next(c for c in inspect(connection).get_columns("punch_item") if c["name"] == "pin_id")["nullable"]
    connection.commit()  # leave no open transaction behind for the next Alembic command
    return nullable


@pytest.mark.parametrize("role", ["admin", "power"])
def test_pins_cannot_be_removed_but_can_be_moved(client, world, create_item, role):
    h = world["h"][role]
    item = create_item(world["project"].id, world["drawing"]["id"], world["h"]["admin"])
    pin_id = item["pin"]["id"]
    removed = client.delete(f"/api/pins/{pin_id}", headers=h)
    assert removed.status_code == 409
    assert removed.json()["detail"]["code"] == "pin_required"
    assert client.get(f"/api/punch-items/{item['id']}", headers=h).json()["pin"]["id"] == pin_id

    moved = client.patch(f"/api/pins/{pin_id}", headers=h, json={"x": 0.2, "y": 0.3})
    assert moved.status_code == 200, moved.text
    saved = client.get(f"/api/punch-items/{item['id']}", headers=h).json()
    assert (saved["pin"]["id"], saved["pin"]["x"], saved["pin"]["y"]) == (pin_id, 0.2, 0.3)
    history = client.get(f"/api/punch-items/{item['id']}/history", headers=h).json()
    assert [e["action"] for e in history] == ["PinMoved", "Created"]


def test_linking_a_pin_to_an_existing_item_no_longer_exists(client, world, create_item):
    item = create_item(world["project"].id, world["drawing"]["id"], world["h"]["admin"])
    response = client.post(
        f"/api/drawings/{world['drawing']['id']}/pins",
        json={"punch_item_id": item["id"], "page_number": 1, "x": 0.5, "y": 0.5},
        headers=world["h"]["admin"],
    )
    assert response.status_code == 404 and response.json()["detail"]["code"] == "not_found"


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
        assert client.patch(f"/api/pins/{mine['pin']['id']}", json={"x": 0.1, "y": 0.1}, headers=h).status_code in (
            403,
            404,
        )
    assert client.delete(f"/api/pins/{secret['pin']['id']}", headers=collab).status_code == 404
    assert client.delete(f"/api/pins/{mine['pin']['id']}", headers=world["h"]["other"]).status_code == 404
    assert client.delete(f"/api/pins/{mine['pin']['id']}").status_code == 401


def test_moves_are_bounded_and_archived_drawings_are_read_only(client, world, create_item):
    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    url = f"/api/pins/{item['pin']['id']}"
    for body in [{"x": 1.1, "y": 0.5}, {"x": 0.5, "y": -0.1}, {"x": 0.5, "y": 0.5, "page_number": 2}]:
        assert client.patch(url, json=body, headers=h).status_code == 422
    assert (
        client.patch(f"/api/drawings/{world['drawing']['id']}", json={"is_archived": True}, headers=h).status_code
        == 200
    )
    assert client.patch(url, json={"x": 0.5, "y": 0.5}, headers=h).status_code == 409


def test_database_refuses_an_item_without_a_pin(world, create_item, db):
    create_item(world["project"].id, world["drawing"]["id"], world["h"]["admin"])
    db.commit()
    with pytest.raises(IntegrityError):
        db.execute(text("UPDATE punch_item SET pin_id = NULL"))
        db.flush()
    db.rollback()


def test_migration_0004_round_trips_and_preserves_items(client, world, create_item, db):
    item = create_item(world["project"].id, world["drawing"]["id"], world["h"]["admin"])
    db.commit()
    with db.get_bind().connect() as connection:
        config = alembic_config(connection)
        assert not pin_id_nullable(connection)
        command.downgrade(config, "0003")
        assert pin_id_nullable(connection)
        command.upgrade(config, "head")
        assert not pin_id_nullable(connection)
        if connection.dialect.name == "sqlite":  # PostgreSQL always enforces foreign keys
            assert connection.exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
            assert connection.execute(text("PRAGMA foreign_key_check")).all() == []
        assert connection.execute(text("SELECT count(*) FROM punch_item")).scalar() == 1
        assert connection.execute(text("SELECT count(*) FROM activity_history")).scalar() >= 1
    saved = client.get(f"/api/punch-items/{item['id']}", headers=world["h"]["admin"]).json()
    assert saved["pin"]["id"] == item["pin"]["id"]


def test_migration_0004_stops_and_lists_unpinned_items(client, world, create_item, db):
    p, d, h = world["project"], world["drawing"]["id"], world["h"]["admin"]
    create_item(p.id, d, h)
    second = create_item(p.id, d, h, title="Left unpinned by the old schema")
    db.commit()
    with db.get_bind().connect() as connection:
        config = alembic_config(connection)
        command.downgrade(config, "0003")
        # What the old "Remove pin" action left behind.
        pin_id = connection.execute(
            text("SELECT pin_id FROM punch_item WHERE item_number = 2"),
        ).scalar()
        connection.execute(text("UPDATE punch_item SET pin_id = NULL WHERE item_number = 2"))
        connection.execute(text("DELETE FROM drawing_pin WHERE id = :id"), {"id": pin_id})
        connection.commit()

        with pytest.raises(RuntimeError, match=rf"Pin these items before upgrading.*{p.name} #2$"):
            command.upgrade(config, "head")
        connection.rollback()
        assert connection.execute(text("SELECT version_num FROM alembic_version")).scalar() == "0003"
        assert pin_id_nullable(connection)
        assert connection.execute(text("SELECT count(*) FROM punch_item")).scalar() == 2
        # The API's model is at head, so read the 0003 schema directly.
        title = connection.execute(text("SELECT title FROM punch_item WHERE item_number = 2")).scalar()
    assert title == second["title"]
