# Spring 2027 TA hiring

For terms using individual offers, the hiring lead releases each placement from its course on Hiring Admin. Earlier terms keep their existing rosters, rates and exports.

## Term settings and hiring levels

New terms created in Academics use individual TA offers by default. The term editor shows the workflow and an optional default response deadline in Eastern time. A hiring lead can open **Hiring → Actions → Edit Term Deadlines** for the selected term. A term administrator can switch workflows before the term has assignments or instructor hiring-level preferences. A blank default lets the lead enter the response deadline when releasing each offer. Editing the default applies to future releases.

The academic term stores the workflow in `hiring_offers_enabled` and the default response deadline in `hiring_deadline`. Migration `a27c20261130` copies existing cycle settings onto their terms and drops the cycle table. For deployment, drain the previous app version, run the migration from the new image, then serve requests from that image. To roll back, set a default deadline on every offer-enabled term before downgrading. The previous schema requires one for each cycle.

**Hiring → Actions → Edit Hiring Levels** lists active and inactive levels in separate tabs. The Workflow column shows which terms can use each level. Instructors see eligible active levels for the applicant’s classification, ordered by load, with credit first at the same load. The Fall 2026 five-hour COMP 227 level carries zero paid load and semester pay. Its course-credit designation sends new acceptances to enrollment confirmation.

## Appointments and decisions

| Actor | Workflow |
| --- | --- |
| Instructor | Rank applicants on **Preferences**. The default is the active paid 1.0 level for the application classification. An alternate level belongs to that course review and carries into the coordinator’s draft. An applicant’s higher-ranked selections include the listed instructors and their emails. |
| Hiring coordinator | Expand the course, reserve a draft from a preference or assign by PID, then use **Actions → Send offer**. The course row shows projected cost across active placements. The instructor emails the student after release. |
| Student | **Review offer** on the home page opens the terms and decision buttons. Multiple pending offers open the inbox. **Profile → My TA Offers** includes earlier semesters. Each student, including a guaranteed PhD TA, confirms their own decision for each appointment. |
| HR | Open **Hiring → HR Onboarding → Appointments**. Select paid appointments to **Record invitations** or **Confirm existing I-9** for students at **Needs review**. Each student’s I-9 covers their eligible paid appointments in the term. Enter position numbers and ePARs and confirm each hire individually. **Payroll changes** lists paid level changes, course reassignments and resignations that need follow-up. |
| Credit coordinator and hiring lead | The credit coordinator confirms COMP 227 enrollment outside CSXL. The hiring lead records that confirmation on the appointment. Course credit has its own completion path. |

In **HR Onboarding**, the **Appointments** badge counts active paid appointments awaiting hiring completion. The **Payroll changes** badge counts each open or claimed case until HR acknowledges the course change, processes the level change or resolves the resignation. A white check in a green circle means that queue is clear. Both badges cover the selected term across all filters. Copy the browser URL to share the current results with another authorized staff member. The link retains the term, search, applied filters, page and page size. The **Payroll changes** tab also remembers **Include resolved cases**.

Choose **Hiring → Actions → Automatic Assignment** to preview which preferred applicants fit each course’s remaining coverage. Select **Create drafts** to save the assignments and see the actual student, course and hiring level for each. Existing active appointments count toward coverage and reserve those students. The action skips previous placements for the same student and course, including declined and ended offers. Each course stops at the first unassigned preferred applicant whose level exceeds its available coverage. When two courses have room for the same student, the student’s highest-ranked course wins. Tied or unranked choices use course site ID for a repeatable result. Drafts stay private until a coordinator releases them.

To open every draft in a semester, select the term in Hiring and choose **Actions → Release all Drafts to Open**. Review the count and the shared response deadline, then choose **Release offers**. Each student can immediately respond in **My TA Offers**. If the draft list changes during review, the dialog refreshes the count for confirmation.

The response window starts at publication. The first Spring 2027 deadline is December 11, 2026 at 11:59 p.m. Eastern. A lead can extend an open offer, reopen an expired offer after confirming the work is available, or send a backup offer with its own deadline. Changing the term default applies to future publications.

When a student and instructor agree on a different load, the instructor contacts the lead. **Change Hiring Level → Save Change** updates the existing appointment. An open offer keeps its deadline and shows the new terms for the student to accept or decline. After acceptance, the current level and compensation change immediately. The original signed receipt, hiring status and term I-9 stay on record. Paid changes take effect on the term start date or, during the term, on the Eastern date of the change. HR claims the change, updates the university system and selects **Mark as Processed**. Resignations record the inclusive last working day and the payroll follow-up.

To move an issued offer or active appointment, open the student's row menu and select **Reassign Course**. Choose the **Destination course** in the same term. Each option lists the sections followed by the instructors’ names in parentheses. The open offer keeps its deadline and displays the destination instructors. An accepted appointment keeps its signed receipt, hiring level and onboarding progress. Open **View assignment history** on the destination course to see each move. Once HR has worked on a paid appointment, the move also appears in **Payroll changes**. A payroll writer chooses **Claim**, confirms ownership, reviews the previous and new courses, and selects **Acknowledge course change**.

The home page reads pending assignment IDs, course names and deadlines from `GET /api/profile`. The profile’s cross-term counts come from `GET /api/hiring/offers/mine/summary`. The full offer details and receipts at `/profile/ta-offers` come from `GET /api/hiring/offers/mine`. The term-specific application links (`/apply/27S/new_uta`, `/apply/27S/returning_uta` and `/apply/27S/gta`) also work for a manually assigned student.

## API permissions

| Actor or grant | Server-enforced access |
| --- | --- |
| Applicant or offer owner | The signed-in PID identifies the profile, and the stored user ID identifies the application and issued offers. Students can edit their own application and accept or decline their own current offer. The owner check also applies to staff and site administrators. The eligible sections catalog is public. |
| Course instructor | Instructor membership in any section on the course site grants access to that site's applications, rankings, released roster, CSV and assignment milestones. The instructor history omits private notes, payroll identifiers and other appointments. |
| Course delegate | On an offer-enabled site, `hiring.get_status` reads preferences, `hiring.rank` also edits them, and `hiring.get_assignments` reads the roster and roster CSV. Each uses `course_site/{id}`. A roster-only delegate sees progress without detailed history or I-9 milestones. Prior terms retain their existing preference-edit grant and release only Final assignments to instructors. |
| Hiring coordinator · `hiring.admin` | Manage placements, identities for manual hires, levels, deadlines, releases and credit completion. Read course preferences, assignment history, term applicant exports and payroll case progress. Paid onboarding and course ranking have separate grants. |
| HR · `hiring.onboarding` | Read accepted appointments and term-wide work counts. Update paid I-9 milestones, dates, position numbers, ePARs and HR notes, individually or in bulk. Claim a payroll case before acting on it. The current owner processes level changes, acknowledges course moves and resolves resignations. A takeover requires a reason. |
| Summary reader · `hiring.summary` | Read and export the staff appointment summary, including payroll identifiers and appointment notes. Offer decision receipts, detailed I-9 milestones, payroll cases and mutations require separate access. |

The project permission service combines direct and role grants. Conflict checks use `hiring.conflict_check` on `*`. Graduate applicant exports and course-site creation use their own grants on `course_sites/term:{id}`. Application administration uses the separate `applications.create`, `applications.update` and `applications.delete` grants.

## Work readiness and history

Instructors enter through **My Courses → Hiring**. Before the first assignment is released, **Preferences** opens first and **Assignments** comes second. An empty roster explains that matching may still be in progress or enrollment may be too low. When hiring has a positive enrollment count, the roster shows the usual staffing target in whole undergraduate appointments or half-step graduate appointments. For example, 90 students generally support 6 undergraduate TAs or 1.5 graduate TAs. Once any assignment is released, **Assignments** opens first, including when every assignment is inactive.

The instructor roster and coordinator’s course pane group placements under **Cleared to Work**, **Pending** and **Inactive**, then order by hiring progress and name. Instructors can open an assigned student’s course-specific history. HR notes and payroll identifiers are restricted to staff.

For paid positions, recording the invitation, the Section 1 signature or the Section 2 certification updates the covered appointments for the student’s uninterrupted employment in that term. A later acceptance inherits the recorded stage. After an employment break, HR reviews the new appointment. Students see outstanding dates on their offers. Entering the first paid workday suggests a Section 2 deadline three weekdays later. HR can override it for closures or shorter appointments. [USCIS Form I-9 instructions](https://www.uscis.gov/sites/default/files/document/forms/i-9instr.pdf) · [UNC I-9 manual](https://www.med.unc.edu/hr/wp-content/uploads/sites/452/2017/09/I-9-and-E-Verify-Manual-Post-LawLogix_Final_08092011.pdf)

The **Cleared to Work** roster group includes paid appointments once Section 1 is signed or HR confirms an existing I-9. Credit appointments enter the group on enrollment confirmation. HR can select **Hired → Confirm Student Hired** after Section 2 certification or confirmation of an existing I-9. The instructor guide directs instructors to check **Hiring Completed** on the individual row before assigning duties.

## Original Spring 2027 launch

Run this read-only query to check the Spring inventory.

```sql
SELECT status, count(*) AS assignments
FROM academics__hiring__assignment
WHERE term_id = '27S'
GROUP BY status;
```

An empty result is the launch baseline. If the query returns placements, review them with the hiring leads before proceeding. The migration takes a table lock and checks the inventory again before changing the schema.

1. Revision `f32720261128` introduced the offer, history, term I-9 and payroll records. The follow-on revision `a27c20261130` consolidates identical paid UTA rates and reuses the original COMP 227 level when the migration-created credit level is unused. It also permits an enabled term to have no default deadline.
2. Verify `hiring.admin` for hiring leads, `hiring.onboarding` for paid-onboarding staff and `hiring.summary` for summary readers. Course-site instructor membership covers the site’s sections. Delegated progress and preference editing use the site’s assignment read permission and site-scoped `hiring.rank` permission respectively.
3. Confirm the term’s response deadline in **Actions → Edit Term Deadlines** before releasing individual offers.

## Run the stories locally

The Playwright journeys exercise the Angular application and FastAPI against a disposable PostgreSQL cluster populated with synthetic users and dates. They use the development login in place of the campus identity provider. The runner requires Python 3.15, the PostgreSQL server tools and matching clients, and a regular user account.

```sh
uv sync --project backend --locked --group dev
pnpm --dir frontend install --frozen-lockfile
pnpm --dir frontend exec playwright install chromium
uv run --project backend python -m backend.test.hiring_stories.run
```

The default run produces Student, Instructor, Coordinator and HR storybooks in `artifacts/hiring-stories/personas/`. Each book has linked contents, continuous page numbers and a title page per story. Screenshots identify the actor, action and browser URL.

### Generate the role-based user guides

```sh
uv run --project backend python -m backend.test.hiring_stories.run --guides
```

The Payroll, Coordinator and Instructor guides in `artifacts/hiring-stories/guides/` use the same browser evidence, organized into role-specific instructions.

Guide pages in `frontend/e2e/hiring-user-guides.mjs` reference a named Playwright capture and supply its reader-facing caption. To highlight controls, pass their locators in `highlights` on the capture. For a numbered tour, pass `callouts` as ordered pairs of locator and explanation. Each pair supplies both a screenshot marker and its printed legend entry.

Set `frame` to the page, an enclosing element, or a list of visible controls to show together. Use `frame: 'text'` for a short confirmation message. Open table menus automatically include the triggering row and its column headings.

| Runner option | Use |
| --- | --- |
| `--match 'next preferred applicant'` | Rerun a matching journey and generate a standalone excerpt in `artifacts/hiring-stories/excerpts/`. |
| `--build <browser-directory>` | Use an existing Angular build. |
| `--output <directory>` | Choose the report directory. |
| `--no-pdfs` | Run the browser journeys and check story and guide coverage. CI uses this mode. |
| `--pytest backend/test` | Run the backend tests against a fresh private cluster. |

Set `PGBIN` if the PostgreSQL server tools live outside the directory reported by `pg_config --bindir`. The generated PDF directories are ignored by Git.

### When CI runs the journeys

On a pull request, the frontend build runs the full hiring suite with `--no-pdfs` when the PR changes a watched path. These include the home page, profile, and course card, as well as authentication, migrations, dependencies, and the guides themselves. CI also runs the journeys if it cannot determine the diff. Unrelated PRs and pushes to `main` skip the hiring steps. [Watched paths](../.github/scripts/hiring-e2e-diff.sh)

To run the journeys manually, open **Actions → CI → Run workflow**, select the branch, and start the run. This builds the frontend and runs the hiring journeys with synthetic data.
