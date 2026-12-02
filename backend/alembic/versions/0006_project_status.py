"""Add project lifecycle status (SCRUM-117). Existing projects remain Active."""

import sqlalchemy as sa

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("project", sa.Column("status", sa.String(length=20), nullable=False, server_default="active"))


def downgrade():
    op.drop_column("project", "status")
