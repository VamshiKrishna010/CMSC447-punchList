"""Review workflow: Open -> In progress -> Ready for review -> Closed (SCRUM-89, SCRUM-95).

Completed is replaced by Ready for review and Closed. Existing Completed items become Closed,
since their work was already accepted, and their pins turn gray. Adds when an item was last
submitted for review and which member closed it.

Revision ID: 0005
Revises: 0004
"""

from collections.abc import Callable

import sqlalchemy as sa

from alembic import op
from alembic.operations import BatchOperations

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

NEW = ("open", "in_progress", "ready_for_review", "closed")
OLD = ("open", "in_progress", "completed")
# STATUS_COLOR before and after this revision.
COMPLETED_COLOR, CLOSED_COLOR, IN_PROGRESS_COLOR = "#1E7B34", "#6B7280", "#F76707"


def _status_check(values: tuple[str, ...]) -> str:
    return "status IN (" + ", ".join(f"'{value}'" for value in values) + ")"


def _rebuild(change: Callable[[BatchOperations], None]) -> None:
    """Alter punch_item. SQLite recreates the table, so foreign keys are turned off outside the
    transaction and checked afterwards, as in 0002 and 0004."""
    bind = op.get_bind()
    sqlite = bind.dialect.name == "sqlite"
    if sqlite:
        with op.get_context().autocommit_block():
            bind.exec_driver_sql("PRAGMA foreign_keys=OFF")
        if not bind.connection.driver_connection.in_transaction:
            bind.exec_driver_sql("BEGIN")
    try:
        with op.batch_alter_table("punch_item") as batch:
            change(batch)
        if sqlite and bind.exec_driver_sql("PRAGMA foreign_key_check").all():
            raise RuntimeError("Foreign key validation failed while changing punch_item.")
    except Exception:
        if sqlite:
            bind.connection.driver_connection.rollback()
        raise
    finally:
        if sqlite:
            with op.get_context().autocommit_block():
                bind.exec_driver_sql("PRAGMA foreign_keys=ON")


def _recolor_pins(status: str, color: str) -> None:
    op.execute(
        sa.text(
            "UPDATE drawing_pin SET color = :color WHERE id IN (SELECT pin_id FROM punch_item WHERE status = :status)"
        ).bindparams(color=color, status=status)
    )


def upgrade():
    _rebuild(lambda batch: batch.drop_constraint("item_status", type_="check"))
    op.execute("UPDATE punch_item SET status = 'closed' WHERE status = 'completed'")
    _recolor_pins("closed", CLOSED_COLOR)

    def finish(batch: BatchOperations) -> None:
        batch.create_check_constraint("item_status", _status_check(NEW))
        batch.add_column(sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("closed_by", sa.Uuid(), nullable=True))
        batch.create_foreign_key("fk_punch_item_closed_by", "project_member", ["closed_by"], ["id"])

    _rebuild(finish)


def downgrade():
    def start(batch: BatchOperations) -> None:
        batch.drop_constraint("fk_punch_item_closed_by", type_="foreignkey")
        batch.drop_column("closed_by")
        batch.drop_column("submitted_at")
        batch.drop_constraint("item_status", type_="check")

    _rebuild(start)
    # Items waiting for review go back to In progress; Closed items were Completed.
    op.execute("UPDATE punch_item SET status = 'in_progress' WHERE status = 'ready_for_review'")
    _recolor_pins("in_progress", IN_PROGRESS_COLOR)
    op.execute("UPDATE punch_item SET status = 'completed' WHERE status = 'closed'")
    _recolor_pins("completed", COMPLETED_COLOR)
    _rebuild(lambda batch: batch.create_check_constraint("item_status", _status_check(OLD)))
