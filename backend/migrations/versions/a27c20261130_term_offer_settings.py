"""Move individual-offer settings onto academic terms and consolidate duplicate UTA levels."""

from alembic import op
import sqlalchemy as sa

revision = "a27c20261130"
down_revision = "f32720261128"
branch_labels = None
depends_on = None


# This data repair can also run on the preceding schema while hiring is open.
CONSOLIDATE_LEVELS = """
DO $$
DECLARE
    pair record;
BEGIN
    LOCK TABLE academics__hiring__assignment, academics__hiring__application_review,
        academics__hiring__level, academics__hiring__offer, academics__hiring__change
        IN SHARE ROW EXCLUSIVE MODE;

    FOR pair IN
        WITH recorded(id) AS (
            SELECT terms->>'level_id' FROM academics__hiring__offer
            UNION SELECT updated_terms->>'level_id' FROM academics__hiring__offer
            UNION SELECT decision_terms->>'level_id' FROM academics__hiring__offer
            UNION SELECT proposed_terms->>'level_id' FROM academics__hiring__change
        ), matches AS (
            SELECT old.id AS original, new.id AS added,
                   count(*) OVER (PARTITION BY old.id) AS new_matches,
                   count(*) OVER (PARTITION BY new.id) AS old_matches
            FROM academics__hiring__level old
            JOIN academics__hiring__level new
              USING (title, salary, load, classification, course_credit, is_active)
            WHERE old.catalog = 'legacy' AND new.catalog = 'offers'
              AND new.classification = 'UG' AND NOT new.course_credit
              AND (new.title, new.salary, new.load) IN (('10h UTA', 2000, 1), ('5h UTA', 1000, 0.5))
        )
        SELECT CASE WHEN added_record.id IS NULL THEN original ELSE added END AS keep_id,
               CASE WHEN added_record.id IS NULL THEN added ELSE original END AS remove_id
        FROM matches
        LEFT JOIN recorded old_record ON old_record.id = original::text
        LEFT JOIN recorded added_record ON added_record.id = added::text
        WHERE old_matches = 1 AND new_matches = 1
          AND (old_record.id IS NULL OR added_record.id IS NULL)
    LOOP
        UPDATE academics__hiring__assignment SET hiring_level_id = pair.keep_id
        WHERE hiring_level_id = pair.remove_id;
        UPDATE academics__hiring__application_review SET desired_level_id = pair.keep_id
        WHERE desired_level_id = pair.remove_id;
        UPDATE academics__hiring__level SET catalog = 'all' WHERE id = pair.keep_id;
        DELETE FROM academics__hiring__level WHERE id = pair.remove_id;
    END LOOP;

    -- Older credit levels used zero load and have no course-credit flag.
    -- Their historical assignments retain their original level and terms.
    UPDATE academics__hiring__level SET catalog = 'legacy'
    WHERE catalog = 'all' AND classification = 'UG' AND salary = 0 AND load = 0
      AND NOT course_credit AND title ILIKE '%for course credit';
END $$;
"""


# Keep the same Fall level and zero load on both historical and future appointments.
RESTORE_COMP227 = """
DO $$
DECLARE
    original integer;
    added integer;
BEGIN
    LOCK TABLE academics__hiring__assignment, academics__hiring__application_review,
        academics__hiring__level, academics__hiring__offer, academics__hiring__event,
        academics__hiring__change IN SHARE ROW EXCLUSIVE MODE;
    SELECT min(id) INTO original FROM academics__hiring__level
    WHERE title = '5h UTA via COMP227 for Course Credit' AND classification = 'UG'
      AND salary = 0 AND load = 0 AND is_active AND catalog IN ('legacy', 'all')
    HAVING count(*) = 1;
    SELECT min(id) INTO added FROM academics__hiring__level
    WHERE title = '5h UTA via COMP 227' AND classification = 'UG' AND salary = 0
      AND load = 0.5 AND course_credit AND catalog = 'offers'
    HAVING count(*) = 1;
    IF original IS NULL OR added IS NULL THEN RETURN; END IF;

    -- The different loads are not interchangeable on existing records.
    IF EXISTS (SELECT 1 FROM academics__hiring__assignment WHERE hiring_level_id = added)
       OR EXISTS (SELECT 1 FROM academics__hiring__application_review WHERE desired_level_id = added)
       OR EXISTS (SELECT 1 FROM academics__hiring__offer WHERE added::text IN
                  (terms->>'level_id', updated_terms->>'level_id', decision_terms->>'level_id'))
       OR EXISTS (SELECT 1 FROM academics__hiring__change WHERE proposed_terms->>'level_id' = added::text)
       OR EXISTS (SELECT 1 FROM academics__hiring__event WHERE jsonb_path_exists(
           jsonb_build_array(request, details, result), '$.**.level_id ? (@ == $id)',
           jsonb_build_object('id', added))) THEN RETURN; END IF;

    UPDATE academics__hiring__level SET course_credit = true, catalog = 'all' WHERE id = original;
    DELETE FROM academics__hiring__level WHERE id = added;
END $$;
"""


def upgrade() -> None:
    # Existing terms use individual offers exactly when they have a cycle row.
    # Once backfilled, future terms default to individual offers.
    op.add_column(
        "academics__term",
        sa.Column(
            "hiring_offers_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "academics__term",
        sa.Column("hiring_deadline", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute("LOCK TABLE academics__hiring__cycle IN ACCESS EXCLUSIVE MODE")
    op.execute("""
        UPDATE academics__term AS term
        SET hiring_offers_enabled = true, hiring_deadline = cycle.default_deadline
        FROM academics__hiring__cycle AS cycle
        WHERE term.id = cycle.term_id
    """)
    op.alter_column(
        "academics__term", "hiring_offers_enabled", server_default=sa.true()
    )
    op.create_check_constraint(
        "term_hiring_deadline_requires_offers",
        "academics__term",
        "hiring_offers_enabled OR hiring_deadline IS NULL",
    )
    op.drop_table("academics__hiring__cycle")
    op.execute(CONSOLIDATE_LEVELS)
    op.execute(RESTORE_COMP227)


def downgrade() -> None:
    # The preceding revision required a real deadline on each enabled term.
    op.execute("LOCK TABLE academics__term IN ACCESS EXCLUSIVE MODE")
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM academics__term
                       WHERE hiring_offers_enabled AND hiring_deadline IS NULL) THEN
                RAISE EXCEPTION 'Set a default offer deadline for every offer-enabled term before downgrading';
            END IF;
        END $$
    """)
    op.create_table(
        "academics__hiring__cycle",
        sa.Column(
            "term_id",
            sa.String(),
            sa.ForeignKey("academics__term.id"),
            primary_key=True,
        ),
        sa.Column("default_deadline", sa.DateTime(timezone=True), nullable=False),
    )
    op.execute("""
        INSERT INTO academics__hiring__cycle (term_id, default_deadline)
        SELECT id, hiring_deadline FROM academics__term WHERE hiring_offers_enabled
    """)
    op.drop_constraint(
        "term_hiring_deadline_requires_offers", "academics__term", type_="check"
    )
    op.drop_column("academics__term", "hiring_deadline")
    op.drop_column("academics__term", "hiring_offers_enabled")
