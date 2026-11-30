"""Synthetic actors, courses and one application. All Spring assignments are created in the browser."""

import sys
from datetime import datetime
from sqlalchemy import text, select
from sqlalchemy.orm import Session
from backend.database import engine
from backend.entities import (
    UserEntity,
    PermissionEntity,
    HiringLevelEntity,
    HiringAssignmentEntity,
    ApplicationEntity,
)
from backend.entities import ApplicationReviewEntity
from backend.models.academics.hiring.application_review import ApplicationReviewStatus
from backend.entities.academics import (
    CourseEntity,
    SectionEntity,
    SectionMemberEntity,
    TermEntity,
)
from backend.entities.office_hours import CourseSiteEntity
from backend.models.roster_role import RosterRole
from backend.models.academics.hiring.hiring_level import (
    HiringLevelClassification as Level,
)
from backend.models.academics.hiring.hiring_assignment import (
    HiringAssignmentStatus as Status,
)


def terms(db: Session) -> None:
    """Create the two historical terms as they existed before individual offers."""
    db.execute(
        text("""INSERT INTO academics__term(id,name,start,"end",applications_open,applications_close,hiring_offers_enabled) VALUES
        ('26F','Fall 2026','2026-08-15','2026-12-05','2026-04-01','2026-04-30',false),
        ('27S','Spring 2027','2027-01-06','2027-05-08','2026-11-10','2026-12-05',false)""")
    )


def enable_offers(db: Session, term_id: str, deadline: datetime) -> None:
    """Set up an offer-enabled term for an individual service or API test."""
    term = db.get_one(TermEntity, term_id)
    term.hiring_offers_enabled = True
    term.hiring_deadline = deadline


def actors(db: Session) -> None:
    names = [
        ("Cece", "Coordinator", "hiring.admin"),
        ("Montek", "Coordinator", "hiring.admin"),
        ("Tatyana", "Payroll", "hiring.onboarding"),
        ("Ashleigh", "Payroll", "hiring.onboarding"),
        ("Ina", "Instructor", None),
        ("Cole", "Instructor", None),
        ("Maya", "Student", None),
        ("Sam", "Scholar", None),
        ("Blair", "Backup", None),
        ("Reese", "Reader", "hiring.summary"),
    ]
    users = []
    for i, (first, last, grant) in enumerate(names, 1):
        user = UserEntity(
            id=i,
            pid=710000000 + i,
            first_name=first,
            last_name=last,
            onyen=first.lower(),
            email=f"{first.lower()}@example.edu",
            accepted_community_agreement=True,
        )
        db.add(user)
        users.append(user)
        if grant:
            db.add(PermissionEntity(user=user, action=grant, resource="*"))
    for idx, first in enumerate(
        ("Quinn", "Pat", "Lee", "Jo", "Devin", "Robin", "Jules", "Zoe", "Dana"), 31
    ):
        db.add(
            UserEntity(
                id=idx,
                pid=710000000 + idx,
                first_name=first,
                last_name="Student",
                onyen=first.lower(),
                email=f"{first.lower()}@example.edu",
                accepted_community_agreement=True,
            )
        )
    for idx, number in enumerate(("211", "210", "301", "455", "550", "426", "590"), 1):
        course = CourseEntity(
            id=f"COMP{number}",
            subject_code="COMP",
            number=number,
            title=f"COMP {number}",
        )
        site = CourseSiteEntity(id=idx, term_id="27S", title=f"COMP {number}")
        section = SectionEntity(
            course=course, course_site=site, term_id="27S", number="001", enrolled=120
        )
        db.add_all(
            [
                course,
                site,
                section,
                SectionMemberEntity(
                    section=section, user=users[4], member_role=RosterRole.INSTRUCTOR
                ),
            ]
        )
        if idx == 1:
            second = SectionEntity(
                course=course,
                course_site=site,
                term_id="27S",
                number="002",
                enrolled=60,
            )
            db.add(
                SectionMemberEntity(
                    section=second, user=users[5], member_role=RosterRole.INSTRUCTOR
                )
            )
            app = ApplicationEntity(
                type="new_uta",
                user=users[9],
                term_id="27S",
                preferred_sections=[section],
            )
            db.add(app)
        if number == "590":
            app.preferred_sections.append(section)
            db.add(
                ApplicationReviewEntity(
                    course_site=site,
                    application=app,
                    status=ApplicationReviewStatus.PREFERRED,
                    preference=0,
                    notes="Instructor preferred for COMP 590.",
                )
            )
    phd = HiringLevelEntity(
        title="1.0 PhD TA",
        salary=12000,
        load=1,
        classification=Level.PHD,
        is_active=True,
    )
    for title, classification, load in [
        ("0.5 PhD TA", Level.PHD, 0.5),
        ("1.0 PhD (ABD) TA", Level.PHD, 1.0),
        ("1.5 PhD (ABD) TA", Level.PHD, 1.5),
        ("1.0 MS TA", Level.MS, 1.0),
        ("0.5 MS TA", Level.MS, 0.5),
    ]:
        db.add(
            HiringLevelEntity(
                title=title,
                salary=12000 * load,
                load=load,
                classification=classification,
                is_active=True,
            )
        )
    legacy = CourseSiteEntity(id=20, term_id="26F", title="COMP 211")
    section = SectionEntity(
        course_id="COMP211", course_site=legacy, term_id="26F", number="001"
    )
    db.add(
        SectionMemberEntity(
            section=section, user=users[4], member_role=RosterRole.INSTRUCTOR
        )
    )
    db.add(
        HiringAssignmentEntity(
            user=users[6],
            term_id="26F",
            course_site=legacy,
            hiring_level=phd,
            status=Status.FINAL,
            i9=True,
            position_number="Historic",
            epar="Filed",
            notes="Prior term",
            created=datetime(2026, 8, 1),
            modified=datetime(2026, 8, 1),
        )
    )
    db.flush()
    db.execute(
        text("UPDATE section_application SET preference=0 WHERE preference IS NULL")
    )
    db.execute(
        text(
            """SELECT setval(pg_get_serial_sequence('"user"','id'), (SELECT max(id) FROM "user"))"""
        )
    )
    assert not db.scalar(
        select(HiringAssignmentEntity.id).where(HiringAssignmentEntity.term_id == "27S")
    )


def verify(db: Session) -> None:
    from backend.entities.section_application_table import section_application_table

    spring, fall = (db.get_one(TermEntity, id) for id in ("27S", "26F"))
    assert (
        spring.hiring_offers_enabled
        and spring.hiring_deadline == datetime.fromisoformat("2026-12-12T05:00:00Z")
    )
    assert not fall.hiring_offers_enabled and fall.hiring_deadline is None
    assert not db.scalar(
        select(HiringAssignmentEntity.id).where(HiringAssignmentEntity.term_id == "27S")
    )
    prior = db.scalar(
        select(HiringAssignmentEntity).where(HiringAssignmentEntity.term_id == "26F")
    )
    assert prior is not None
    assert (prior.status, prior.i9, prior.position_number, prior.notes) == (
        Status.FINAL,
        True,
        "Historic",
        "Prior term",
    )
    assert db.scalar(
        select(ApplicationEntity.id).where(ApplicationEntity.term_id == "27S")
    )
    assert db.execute(
        select(section_application_table.c.preference)
    ).scalars().all() == [0, 0]
    review = db.scalar(select(ApplicationReviewEntity))
    assert review is not None
    assert review.preference == 0 and review.status == ApplicationReviewStatus.PREFERRED


if __name__ == "__main__":
    if sys.argv[1] == "baseline":
        from backend.entities import EntityBase

        EntityBase.metadata.create_all(engine)
        # Exercise catalog consolidation from the historical definitions used for hiring.
        with Session(engine) as baseline:
            for title, load, pay in [
                ("10h UTA", 1.0, 2000),
                ("5h UTA", 0.5, 1000),
                ("15h UTA", 1.5, 3000),
                ("5h UTA via COMP227 for Course Credit", 0.0, 0),
            ]:
                baseline.add(
                    HiringLevelEntity(
                        title=title,
                        load=load,
                        salary=pay,
                        classification=Level.UG,
                        is_active=True,
                    )
                )
            baseline.add(
                HiringLevelEntity(
                    title="Former MS TA",
                    classification=Level.MS,
                    salary=6000,
                    load=0.5,
                    is_active=False,
                )
            )
            baseline.commit()
        sys.exit(0)
    with Session(engine) as session:
        {"terms": terms, "actors": actors, "verify": verify}[sys.argv[1]](session)
        session.commit()
