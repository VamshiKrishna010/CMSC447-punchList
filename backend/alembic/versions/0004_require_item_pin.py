"""Require every punch item to have exactly one pin again (SRS BR-01, 6.2.9).

Refuses to upgrade while unpinned items exist: pin locations are never guessed and no data is deleted.

Revision ID: 0004
Revises: 0003
"""

import sqlalchemy as sa

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def _unpinned_items(bind) -> str:
    rows = bind.execute(
        sa.text(
            "SELECT p.name, i.item_number FROM punch_item i JOIN project p ON p.id = i.project_id "
            "WHERE i.pin_id IS NULL ORDER BY p.name, i.item_number"
        )
    ).all()
    by_project: dict[str, list[str]] = {}
    for name, number in rows:
        by_project.setdefault(name, []).append(f"#{number}")
    return "; ".join(f"{name} {', '.join(numbers)}" for name, numbers in by_project.items())


def _set_nullable(nullable: bool) -> None:
    # Same SQLite-safe table rebuild as 0002: foreign keys off outside the transaction, then verified.
    bind = op.get_bind()
    sqlite = bind.dialect.name == "sqlite"
    if sqlite:
        with op.get_context().autocommit_block():
            bind.exec_driver_sql("PRAGMA foreign_keys=OFF")
        if not bind.connection.driver_connection.in_transaction:
            bind.exec_driver_sql("BEGIN")
    try:
        with op.batch_alter_table("punch_item") as batch:
            batch.alter_column("pin_id", existing_type=sa.Uuid(), nullable=nullable)
        if sqlite and bind.exec_driver_sql("PRAGMA foreign_key_check").all():
            raise RuntimeError("Foreign key validation failed while changing punch_item.pin_id.")
    except Exception:
        if sqlite:
            bind.connection.driver_connection.rollback()
        raise
    finally:
        if sqlite:
            with op.get_context().autocommit_block():
                bind.exec_driver_sql("PRAGMA foreign_keys=ON")


def upgrade():
    unpinned = _unpinned_items(op.get_bind())
    if unpinned:
        raise RuntimeError(
            "Every punch item must have a pin (BR-01). Pin these items before upgrading; "
            f"nothing was changed: {unpinned}"
        )
    _set_nullable(False)


def downgrade():
    _set_nullable(True)
