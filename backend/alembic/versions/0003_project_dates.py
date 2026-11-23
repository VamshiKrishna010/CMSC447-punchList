"""Add optional project schedule dates without changing existing projects."""

import sqlalchemy as sa

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("project", sa.Column("start_date", sa.Date(), nullable=True))
    op.add_column("project", sa.Column("end_date", sa.Date(), nullable=True))


def downgrade():
    op.drop_column("project", "end_date")
    op.drop_column("project", "start_date")
