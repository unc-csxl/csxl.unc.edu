"""Record the first and most recent successful TA application saves."""

from alembic import op
import sqlalchemy as sa

revision = "a27e20261201"
down_revision = "a27d20261201"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for column in ("created_at", "updated_at"):
        op.add_column("application", sa.Column(column, sa.DateTime(timezone=True)))
        # Set the insert default separately so existing records keep their unknown dates.
        op.alter_column(
            "application", column, server_default=sa.func.statement_timestamp()
        )


def downgrade() -> None:
    op.drop_column("application", "updated_at")
    op.drop_column("application", "created_at")
