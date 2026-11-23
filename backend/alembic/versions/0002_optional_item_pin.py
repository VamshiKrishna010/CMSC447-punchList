"""Allow removing a drawing pin without removing its punch item.

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def _change(nullable):
    bind = op.get_bind()
    sqlite = bind.dialect.name == "sqlite"
    if sqlite:
        # SQLite table recreation needs FKs disabled outside a transaction.
        with op.get_context().autocommit_block():
            bind.exec_driver_sql("PRAGMA foreign_keys=OFF")
        if not bind.connection.driver_connection.in_transaction:
            bind.exec_driver_sql("BEGIN")
    try:
        with op.batch_alter_table("punch_item") as batch:
            batch.alter_column("pin_id", existing_type=sa.Uuid(), nullable=nullable)
        if sqlite and bind.exec_driver_sql("PRAGMA foreign_key_check").all():
            raise RuntimeError("Foreign key validation failed during pin migration.")
    except Exception:
        if sqlite:
            bind.connection.driver_connection.rollback()
        raise
    finally:
        if sqlite:
            with op.get_context().autocommit_block():
                bind.exec_driver_sql("PRAGMA foreign_keys=ON")


def upgrade():
    _change(True)


def downgrade():
    if op.get_bind().execute(sa.text("SELECT count(*) FROM punch_item WHERE pin_id IS NULL")).scalar():
        raise RuntimeError("Relink unpinned items before downgrading; no punch items will be deleted.")
    _change(False)
