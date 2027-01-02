"""Remember the Developer navigation preference on each CSXL account."""

from alembic import op
import sqlalchemy as sa

revision = "d9c74b28f613"
down_revision = "a27e20261201"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "user",
        sa.Column(
            "developer_mode", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )


def downgrade() -> None:
    op.drop_column("user", "developer_mode")
