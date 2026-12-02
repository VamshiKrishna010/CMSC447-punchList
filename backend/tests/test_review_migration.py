"""Migration 0005 (SCRUM-89): Completed becomes Closed, and the change rolls back cleanly."""

from sqlalchemy import inspect, text

from alembic import command
from tests.test_pins import alembic_config


def statuses(connection) -> list[tuple[int, str, str]]:
    return connection.execute(
        text(
            "SELECT i.item_number, i.status, p.color FROM punch_item i "
            "JOIN drawing_pin p ON p.id = i.pin_id ORDER BY i.item_number"
        )
    ).all()


def test_migration_0005_round_trips_statuses(client, world, create_item, db):
    h = world["h"]["admin"]
    for title in ("Was open", "Was in progress", "Was completed"):
        create_item(world["project"].id, world["drawing"]["id"], h, title=title)
    db.commit()
    with db.get_bind().connect() as connection:
        config = alembic_config(connection)
        command.downgrade(config, "0004")
        # Rows as the old workflow left them: #2 in progress, #3 completed with a green pin.
        connection.execute(text("UPDATE punch_item SET status = 'in_progress' WHERE item_number = 2"))
        connection.execute(text("UPDATE punch_item SET status = 'completed' WHERE item_number = 3"))
        connection.execute(
            text(
                "UPDATE drawing_pin SET color = '#1E7B34' "
                "WHERE id = (SELECT pin_id FROM punch_item WHERE item_number = 3)"
            )
        )
        connection.commit()

        command.upgrade(config, "head")
        # Only the formerly Completed item changes: Closed, with a gray pin.
        assert statuses(connection) == [(1, "open", "#D62828"), (2, "in_progress", "#D62828"), (3, "closed", "#6B7280")]
        columns = {column["name"] for column in inspect(connection).get_columns("punch_item")}
        assert {"submitted_at", "closed_by"} <= columns
        connection.commit()  # end the read transaction before Alembic runs again

        # Waiting for review goes back to In progress; Closed goes back to Completed.
        connection.execute(text("UPDATE punch_item SET status = 'ready_for_review' WHERE item_number = 1"))
        connection.commit()
        command.downgrade(config, "0004")
        assert [row[:2] for row in statuses(connection)] == [(1, "in_progress"), (2, "in_progress"), (3, "completed")]
        connection.commit()
        command.upgrade(config, "head")
        if connection.dialect.name == "sqlite":
            assert connection.execute(text("PRAGMA foreign_key_check")).all() == []
