"""Spring 2027 TA hiring levels, offers, I-9 milestones and payroll changes."""

from typing import TypedDict, Unpack

import sqlalchemy as sa
from alembic import op

revision = "f32720261128"
down_revision = "b27e20261108"
branch_labels = None
depends_on = None

prefix = "academics__hiring__"
assignment = prefix + "assignment"
level = prefix + "level"
review = prefix + "application_review"
cycle = prefix + "cycle"
offer = prefix + "offer"
event = prefix + "event"
term_i9 = prefix + "term_i9"
change = prefix + "change"
instant = sa.DateTime(timezone=True)


class ForeignKeyOptions(TypedDict, total=False):
    index: bool
    unique: bool


def fk(
    name: str,
    target: str,
    *,
    nullable: bool = False,
    **kwargs: Unpack[ForeignKeyOptions],
) -> sa.Column[int]:
    return sa.Column(
        name, sa.Integer(), sa.ForeignKey(target), nullable=nullable, **kwargs
    )


def upgrade() -> None:
    # Keep the Spring inventory stable between the launch check and the schema change.
    op.execute(f"LOCK TABLE {assignment} IN ACCESS EXCLUSIVE MODE")
    op.execute(f"""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM {assignment} WHERE term_id = '27S') THEN
                RAISE EXCEPTION 'Review prelaunch Spring 2027 assignments before enabling offers';
            END IF;
        END $$""")
    for status in (
        "SENT",
        "ACCEPTED",
        "DECLINED",
        "EXPIRED",
        "WITHDRAWN",
        "AWAITING",
        "COMPLETED",
        "ENDED",
    ):
        op.execute(
            f"ALTER TYPE hiringassignmentstatus ADD VALUE IF NOT EXISTS '{status}'"
        )

    op.add_column(
        level,
        sa.Column(
            "course_credit", sa.Boolean, nullable=False, server_default=sa.false()
        ),
    )
    op.add_column(
        level, sa.Column("catalog", sa.String, nullable=False, server_default="all")
    )
    op.add_column(review, fk("desired_level_id", level + ".id", nullable=True))
    op.execute(f"""
        INSERT INTO {level} (title, salary, load, classification, is_active, course_credit, catalog)
        VALUES ('10h UTA', 2000, 1, 'UG', true, false, 'offers'),
               ('5h UTA', 1000, 0.5, 'UG', true, false, 'offers'),
               ('5h UTA via COMP 227', 0, 0.5, 'UG', true, true, 'offers')""")
    # Preserve prior-term rates. Loads without a matching Spring rate stay shared.
    op.execute(f"""
        UPDATE {level} prior SET catalog = 'legacy'
        WHERE prior.catalog = 'all' AND EXISTS (
            SELECT 1 FROM {level} spring
            WHERE spring.catalog = 'offers' AND spring.classification = prior.classification
              AND spring.load = prior.load AND spring.course_credit = (prior.salary = 0)
        )""")

    op.create_table(
        cycle,
        sa.Column(
            "term_id", sa.String, sa.ForeignKey("academics__term.id"), primary_key=True
        ),
        sa.Column("default_deadline", instant, nullable=False),
    )
    op.execute(f"""
        INSERT INTO {cycle} (term_id, default_deadline)
        SELECT id, TIMESTAMPTZ '2026-12-12 00:00 America/New_York'
        FROM academics__term WHERE id = '27S'""")

    op.create_index("hiring_assignment_user_term", assignment, ["user_id", "term_id"])
    for name in ("revision", "offer_version"):
        op.add_column(
            assignment, sa.Column(name, sa.Integer, nullable=False, server_default="0")
        )
    op.add_column(assignment, sa.Column("i9_requirement", sa.String))
    op.add_column(assignment, sa.Column("ends_on", sa.Date))
    op.add_column(assignment, sa.Column("hr_started_at", instant))
    op.create_table(
        offer,
        sa.Column("id", sa.Integer, primary_key=True),
        fk("assignment_id", assignment + ".id"),
        sa.Column("version", sa.Integer, nullable=False),
        fk("issued_by", "user.id"),
        sa.Column("issued_at", instant, nullable=False),
        sa.Column("initial_deadline", instant, nullable=False),
        sa.Column("deadline", instant, nullable=False),
        sa.Column("terms", sa.JSON, nullable=False),
        sa.Column("decision", sa.String),
        sa.Column("decided_at", instant),
        sa.Column("updated_terms", sa.JSON),
        sa.Column("decision_terms", sa.JSON),
        sa.UniqueConstraint("assignment_id", "version"),
    )
    op.create_index("hiring_offer_due", offer, ["deadline"])
    op.create_table(
        event,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column(
            "assignment_id",
            sa.Integer,
            sa.ForeignKey(assignment + ".id", ondelete="SET NULL"),
        ),
        fk("offer_id", offer + ".id", nullable=True),
        fk("actor_id", "user.id", nullable=True),
        sa.Column("action", sa.String, nullable=False),
        sa.Column("recorded_at", instant, nullable=False),
        sa.Column("command_key", sa.String(36)),
        sa.Column("sequence", sa.Integer, nullable=False),
        sa.Column("prior_status", sa.String, nullable=False),
        sa.Column("new_status", sa.String, nullable=False),
        sa.Column("request", sa.JSON, nullable=False),
        sa.Column("details", sa.JSON, nullable=False),
        sa.Column("result", sa.JSON),
        sa.UniqueConstraint("actor_id", "command_key", "sequence"),
    )
    op.create_index(
        "hiring_event_history", event, ["assignment_id", "recorded_at", "id"]
    )

    op.create_table(
        term_i9,
        sa.Column("id", sa.Integer, primary_key=True),
        fk("user_id", "user.id"),
        sa.Column(
            "term_id", sa.String, sa.ForeignKey("academics__term.id"), nullable=False
        ),
        sa.Column("completed_at", instant),
        sa.Column("recorded_at", instant, nullable=False),
        fk("recorded_by", "user.id"),
        fk("source_assignment_id", assignment + ".id"),
        sa.Column("affected_ids", sa.JSON, nullable=False),
        sa.Column("stage", sa.String, nullable=False),
        sa.Column("first_work_on", sa.Date),
        sa.Column("section2_due_on", sa.Date),
    )
    op.create_index("hiring_i9_student_term", term_i9, ["user_id", "term_id"])
    op.add_column(assignment, sa.Column("i9_record_id", sa.Integer))
    op.create_foreign_key(
        "hiring_assignment_i9_record_fk", assignment, term_i9, ["i9_record_id"], ["id"]
    )
    op.create_index(
        "ix_academics__hiring__assignment_i9_record_id", assignment, ["i9_record_id"]
    )
    op.create_table(
        change,
        sa.Column("id", sa.Integer, primary_key=True),
        fk("assignment_id", assignment + ".id", index=True),
        fk("triggering_event_id", event + ".id", unique=True),
        fk("replacement_id", assignment + ".id", nullable=True),
        sa.Column("kind", sa.String, nullable=False),
        sa.Column("instruction", sa.String, nullable=False),
        sa.Column("status", sa.String, nullable=False),
        sa.Column("evidence", sa.String, nullable=False),
        sa.Column("revision", sa.Integer, nullable=False),
        fk("owner_id", "user.id", nullable=True),
        sa.Column("claim_due_on", sa.Date, nullable=False),
        sa.Column("reported_on", sa.Date, nullable=False),
        sa.Column("follow_up_on", sa.Date),
        sa.Column("effective_on", sa.Date),
        sa.Column("last_working_on", sa.Date),
        sa.Column("proposed_terms", sa.JSON, nullable=False),
        sa.Column("outcome", sa.String),
    )
    op.create_index("hiring_change_due", change, ["status", "claim_due_on"])


def downgrade() -> None:
    op.execute(
        f"LOCK TABLE {assignment}, {review}, {level}, {cycle}, {offer}, {event}, {term_i9}, {change} IN ACCESS EXCLUSIVE MODE"
    )
    op.execute(f"""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM {offer}) OR EXISTS (SELECT 1 FROM {event})
                OR EXISTS (SELECT 1 FROM {term_i9}) OR EXISTS (SELECT 1 FROM {change})
                OR EXISTS (SELECT 1 FROM {review} WHERE desired_level_id IS NOT NULL)
                OR EXISTS (
                    SELECT 1 FROM {assignment} a
                    WHERE a.status::text NOT IN ('DRAFT', 'COMMIT', 'FINAL')
                        OR a.revision <> 0 OR a.offer_version <> 0
                        OR a.i9_requirement IS NOT NULL OR a.hr_started_at IS NOT NULL
                        OR a.ends_on IS NOT NULL OR a.i9_record_id IS NOT NULL
                        OR EXISTS (SELECT 1 FROM {cycle} c WHERE c.term_id = a.term_id)
                ) THEN
                RAISE EXCEPTION 'Archive hiring workflow records before downgrading';
            END IF;
        END $$""")

    op.drop_column(assignment, "i9_record_id")
    for table in (change, term_i9, event, offer, cycle):
        op.drop_table(table)
    op.drop_index("hiring_assignment_user_term", table_name=assignment)
    for name in (
        "hr_started_at",
        "ends_on",
        "i9_requirement",
        "offer_version",
        "revision",
    ):
        op.drop_column(assignment, name)
    op.drop_column(review, "desired_level_id")
    op.execute(f"""
        DELETE FROM {level} l WHERE l.catalog = 'offers'
        AND NOT EXISTS (SELECT 1 FROM {assignment} a WHERE a.hiring_level_id = l.id)""")
    op.drop_column(level, "catalog")
    op.drop_column(level, "course_credit")

    # PostgreSQL cannot remove individual enum labels. Restore the original type
    # after checking that every remaining assignment uses a legacy status.
    op.execute(
        "ALTER TYPE hiringassignmentstatus RENAME TO hiringassignmentstatus_with_offers"
    )
    op.execute(
        "CREATE TYPE hiringassignmentstatus AS ENUM ('DRAFT', 'COMMIT', 'FINAL')"
    )
    op.execute(f"""ALTER TABLE {assignment} ALTER COLUMN status TYPE hiringassignmentstatus
        USING status::text::hiringassignmentstatus""")
    op.execute("DROP TYPE hiringassignmentstatus_with_offers")
