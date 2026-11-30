"""Share identical UTA levels and allow offer-enabled terms without a default deadline."""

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
    op.execute(CONSOLIDATE_LEVELS)
    op.execute(RESTORE_COMP227)
    op.alter_column("academics__hiring__cycle", "default_deadline", nullable=True)


def downgrade() -> None:
    # The preceding app accepts shared levels. Keep the consolidated records and IDs.
    # A term administrator must supply real deadlines before restoring this constraint.
    op.alter_column(
        "academics__hiring__cycle",
        "default_deadline",
        existing_type=sa.DateTime(timezone=True),
        nullable=False,
    )
