"""Allow fractional academic hours on TA applications."""

from alembic import op
import sqlalchemy as sa

revision = "a27d20261201"
down_revision = "a27c20261130"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "application",
        "academic_hours",
        existing_type=sa.Integer(),
        type_=sa.Float(),
        existing_nullable=True,
    )


def downgrade() -> None:
    # PostgreSQL rounds when casting to integer. Check every value first so
    # rolling back cannot silently change a student's reported hours.
    constraint = "ck_application_academic_hours_fit_integer"
    op.create_check_constraint(
        constraint, "application", "academic_hours = academic_hours::integer"
    )
    op.alter_column(
        "application",
        "academic_hours",
        existing_type=sa.Float(),
        type_=sa.Integer(),
        existing_nullable=True,
        postgresql_using="academic_hours::integer",
    )
    op.drop_constraint(constraint, "application", type_="check")
