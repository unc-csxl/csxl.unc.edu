import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  launch,
  resetFixture,
  actor,
  api,
  button,
  chooseMenuItem,
  names,
  pid,
  placement,
  state,
  action,
  caseAction,
  processLevelChange,
  checked,
  appointmentFilters,
  hireWithExistingI9,
  course,
  draft,
  issued,
  fillTerms,
  clock,
  adminPath,
  hrPath,
  output
} from './hiring-evidence.mjs';
import {
  applyUTA,
  preferUTA,
  preferredList,
  roster,
  hrFromHome,
  openUTA,
  hiredUTA,
  ownOffer,
  finishPaid,
  paidUTA,
  halfUTA,
  creditUTA,
  offersPath
} from './hiring-journeys.mjs';
import { Report, publishBooks, publishExcerpt } from './hiring-report.mjs';
import { personaBooks } from './hiring-personas.mjs';
import { userGuides } from './hiring-user-guides.mjs';
import { publishUserGuides } from './hiring-guide-report.mjs';
import { registerEdgeCases } from './hiring-edge-stories.mjs';

let browser;
let registered = 0;
const completed = [];
before(async () => {
  browser = await launch();
});
after(async () => {
  try {
    if (!process.env.HIRING_STORY_FILTER && completed.length === registered) {
      const books = personaBooks(completed);
      const guides = userGuides(completed);
      if (output) {
        if (process.env.HIRING_USER_GUIDES)
          await publishUserGuides(browser, guides);
        else await publishBooks(browser, books);
      }
    }
  } finally {
    await browser?.close();
  }
});
async function checkMobileWidth(page, card) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
  );
  assert.ok(
    await card.evaluate(
      (el) =>
        el.getBoundingClientRect().right <= window.innerWidth &&
        el.scrollWidth <= el.clientWidth + 1
    )
  );
  await page.setViewportSize({ width: 1280, height: 740 });
}
async function checkHireReview(form, { stage, verified, position, epar }) {
  const details = form.getByLabel('Hiring details');
  await details.waitFor();
  assert.deepEqual(await details.locator('dt').allTextContents(), [
    'I-9 status',
    'Position number',
    'ePAR'
  ]);
  assert.deepEqual(
    (await details.locator('dd').allInnerTexts()).map((s) =>
      s.replace(/\s+/g, ' ').trim()
    ),
    [
      stage + (verified ? '' : ' Verification required before hiring.'),
      position || 'Missing',
      epar || 'Missing'
    ]
  );
  const flagged = await details
    .locator('.needs-attention dt')
    .allTextContents();
  assert.deepEqual(flagged, [
    ...(!verified ? ['I-9 status'] : []),
    ...(!position ? ['Position number'] : []),
    ...(!epar ? ['ePAR'] : [])
  ]);
  assert.equal(
    await button(form, 'Confirm Student Hired').isEnabled(),
    verified
  );
}
function story(slug, title, run) {
  registered++;
  test(title, async () => {
    await resetFixture();
    const report = new Report(slug, title);
    try {
      await run(report, browser);
      if (output && process.env.HIRING_STORY_FILTER)
        await publishExcerpt(browser, report);
      completed.push(report);
    } catch (error) {
      for (const context of browser.contexts())
        for (const page of context.pages()) {
          if (!page.isClosed())
            console.error(
              new URL(page.url()).pathname,
              (await page.locator('body').innerText()).slice(-1500)
            );
        }
      throw error;
    } finally {
      await Promise.all(browser.contexts().map((c) => c.close()));
    }
  });
}

story(
  '01-undergraduate-hire',
  'Undergraduate TA hire from application to ready for work',
  async (r, browser) => {
    const maya = await applyUTA(browser, 'Maya', {
      beforeSubmit: (p, form) =>
        r.capture(
          p,
          'Maya · undergraduate applicant',
          'Choose the course and submit the application',
          'Maya adds COMP 211 as her first choice, selects monetary compensation, and submits the undergraduate TA application.',
          button(form, 'Submit Application')
        )
    });
    await r.capture(
      maya,
      'Maya · undergraduate applicant',
      'Check the submission confirmation',
      'Maya applies to COMP 211 and selects monetary compensation. CSXL confirms that the department has received her application.',
      maya.locator('app-application-form form').getByRole('status')
    );
    const ina = await actor(browser, 'Ina', '/my-courses');
    const courseCard = ina
      .locator('course-card')
      .filter({ has: ina.getByText('COMP 211', { exact: true }) })
      .first();
    const hiringLink = button(courseCard, 'Hiring');
    await hiringLink.waitFor();
    await r.capture(
      ina,
      'Ina · instructor',
      'Open Hiring from My Courses',
      'Ina chooses Hiring on the COMP 211 course card. Before any assignment is released, this opens Preferences.',
      hiringLink
    );
    await hiringLink.click();
    await ina.waitForURL('**/hiring/1/preferences');
    const tabs = ina.locator('tab-container .tab-container-button');
    assert.match(await tabs.nth(0).innerText(), /Preferences/);
    assert.match(await tabs.nth(1).innerText(), /Assignments/);
    await button(ina, 'Assignments').click();
    await ina.getByText(/Matching may still be in progress/).waitFor();
    const staffingTarget = ina
      .locator('p')
      .filter({ hasText: 'With 180 students enrolled' });
    assert.equal(
      (await staffingTarget.innerText()).replace(/\s+/g, ' ').trim(),
      'With 180 students enrolled, the usual staffing target is 12 undergraduate TAs or 3 graduate TAs.'
    );
    await button(ina, 'Preferences').click();
    await preferUTA(ina, 'Maya', {
      details: (field) =>
        r.capture(
          ina,
          'Ina · instructor',
          'Review Maya’s application',
          'Ina opens Maya’s application, checks her course preference and the default ten-hour hiring level, and returns to the applicant list.',
          field
        )
    });
    await r.capture(
      ina,
      'Ina · instructor',
      'Select Maya for COMP 211',
      'Ina reviews Maya’s application, keeps the standard 10h UTA level, and drags her card to the top of the Preferred column.',
      preferredList(ina)
    );
    const lead = await actor(browser, 'Cece', '/');
    await lead
      .locator('mat-nav-list')
      .getByText('Hiring', { exact: true })
      .click();
    await lead.getByRole('combobox', { name: 'Select Term' }).click();
    await lead
      .getByRole('option', { name: 'Spring 2027', exact: true })
      .click();
    const courseList = lead
      .locator('tr.example-element-row')
      .filter({ hasText: 'COMP 211' });
    await courseList.waitFor();
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Choose the term on Hiring Administration',
      'Cece selects Spring 2027 and uses the course table to find COMP 211.',
      courseList
    );
    const pane = await course(lead, '211');
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Read the preferred list before drafting',
      'Cece expands COMP 211 and locates Maya under Instructor Preferences.',
      button(pane, names.Maya)
    );
    await pane.getByRole('link', { name: 'View Applicants' }).click();
    const applicant = lead
      .locator('application-card')
      .filter({ hasText: names.Maya });
    await applicant.waitFor();
    assert.ok(await button(lead, 'Keep Priority #1').isDisabled());
    await applicant.click();
    assert.ok(await lead.getByLabel('Desired hiring level').isDisabled());
    await lead.keyboard.press('Escape');
    const id = await draft(lead, '211', 'Maya', null, {
      preference: true,
      expectedLevel: paidUTA,
      beforeSave: (f) =>
        r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Assign the preferred applicant',
          'Cece expands COMP 211 in Hiring Administration and selects Maya from Instructor Preferences. The assignment form shows 10h UTA. Save Draft reserves the placement.',
          f
        )
    });
    const reserved = await state(lead, id, 'Draft');
    await reserved.getByText(/10h UTA.*2,000/).waitFor();
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Verify the reserved level and pay',
      'Cece checks the ten-hour level, semester pay and Draft status before release.',
      reserved
    );
    await action(
      lead,
      id,
      'Send',
      async (f) => {
        assert.equal(
          await f.getByLabel('Respond through (Eastern)').inputValue(),
          '2026-12-11T23:59'
        );
        await r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Release the individual offer',
          'Cece checks the response deadline of December 11 at 11:59 p.m. Eastern and chooses Confirm Send offer.',
          f
        );
      },
      (item) =>
        r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Open the draft’s actions',
          'Maya’s reserved placement is a draft. In the assignments table, Cece opens its actions menu and selects Send offer.',
          item
        )
    );
    await r.capture(
      lead,
      'Cece · undergraduate hiring coordinator',
      'Verify that the offer is open',
      'Cece verifies Offer Open and the response deadline. The offer appears on Maya’s home page and Ina’s roster. Ina emails Maya the deadline and instructions for responding.',
      await state(lead, id, 'Offer Open')
    );
    await ina.goto('/my-courses');
    await hiringLink.click();
    await ina.waitForURL('**/hiring/1/assignments');
    assert.match(await tabs.nth(0).innerText(), /Assignments/);
    assert.match(await tabs.nth(1).innerText(), /Preferences/);
    let row = ina.getByRole('row').filter({
      has: ina.getByRole('cell', { name: names.Maya, exact: true })
    });
    await row.getByText('Offer Open', { exact: true }).waitFor();
    await r.capture(
      ina,
      'Ina · instructor',
      'See the released assignment',
      'The course Assignments roster now shows Maya at 10h UTA with Offer Open and the response deadline.',
      row
    );
    await row
      .getByRole('button', { name: 'View assignment history for Maya Student' })
      .click();
    const history = ina.getByRole('dialog', { name: 'Assignment history' });
    await history.getByText('Offer opened', { exact: true }).waitFor();
    assert.equal(await history.getByText('Appointment drafted').count(), 0);
    await r.capture(
      ina,
      'Ina · instructor',
      'Open Maya’s assignment history',
      'From the course roster, Ina selects Maya. The history opens with the current course, level and status, followed by the dated milestones for this appointment.',
      history
    );
    await button(history, 'Close history').click();
    const requests = [];
    const observe = (req) => requests.push(new URL(req.url()).pathname);
    maya.on('request', observe);
    const profile = maya.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/profile'
    );
    await maya.goto('/');
    await maya.waitForURL('**/welcome');
    const notice = maya.getByRole('region', { name: 'TA offer notification' });
    const heading = notice.getByRole('heading', {
      name: 'You have received a TA position offer',
      level: 2
    });
    const deadline = notice.getByText('Respond by Dec 11, 2026, 11:59 PM EST', {
      exact: true
    });
    await heading.waitFor();
    await notice.getByText('COMP 211', { exact: true }).waitFor();
    await deadline.waitFor();
    const review = notice.getByRole('link', {
      name: 'Review offer',
      exact: true
    });
    await review.waitFor();
    const notices = (await (await profile).json()).pending_ta_offers;
    assert.equal(notices.length, 1);
    assert.equal(notices[0].id, id);
    assert.equal(notices[0].course, 'COMP 211');
    const news = maya
      .locator('mat-card')
      .filter({ has: maya.getByText('Latest News', { exact: true }) });
    const operating = maya
      .locator('mat-card')
      .filter({ has: maya.getByText('The XL (SN156) is...', { exact: true }) });
    await news.waitFor();
    await operating.waitFor();
    const [banner, articles, side] = await Promise.all([
      notice.boundingBox(),
      news.boundingBox(),
      operating.boundingBox()
    ]);
    assert.ok(
      Math.abs(banner.x - articles.x) < 2 &&
        Math.abs(banner.width - articles.width) < 2
    );
    assert.ok(
      side.x >= banner.x + banner.width && Math.abs(side.y - banner.y) < 2
    );
    const desktopHeading = await heading.boundingBox();
    assert.ok(
      (await review.boundingBox()).x >= desktopHeading.x + desktopHeading.width
    );
    await maya.setViewportSize({ width: 320, height: 740 });
    await maya.waitForFunction(
      () =>
        document.querySelector('mat-sidenav-content').getBoundingClientRect()
          .left < 1
    );
    const compactAction = await review.boundingBox();
    const compactDeadline = await deadline.boundingBox();
    assert.ok(compactAction.y >= compactDeadline.y + compactDeadline.height);
    assert.ok(
      compactAction.height >= 48 && compactAction.x + compactAction.width <= 320
    );
    assert.ok(
      (await notice.boundingBox()).y < (await operating.boundingBox()).y
    );
    await maya.setViewportSize({ width: 1280, height: 740 });
    maya.off('request', observe);
    assert.ok(!requests.includes('/api/hiring/offers/mine'));
    await r.capture(
      maya,
      'Maya · student',
      'Open the offer from the home page',
      'On the home page, Maya sees the COMP 211 offer above Latest News and selects Review offer.',
      notice
    );
    await review.click();
    await maya.waitForURL('**/profile/ta-offers?offer=' + id);
    await maya.waitForFunction(
      (id) => document.activeElement?.id === 'offer-title-' + id,
      id
    );
    const card = await state(maya, id, 'Offer Open');
    await card.getByText('$2,000 per semester', { exact: true }).waitFor();
    assert.deepEqual(
      await card
        .locator('footer a')
        .evaluateAll((a) => a.map((x) => x.getAttribute('href'))),
      ['mailto:ina@example.edu', 'mailto:cole@example.edu']
    );
    await card
      .getByText(
        'If you are unable to meet the hourly expectations of this hiring level, do not accept this offer. Instead, reach out to your assigned instructor.'
      )
      .waitFor();
    await r.capture(
      maya,
      'Maya · student',
      'Review the ten-hour expectations',
      'Maya reviews the ten-hour level and $2,000 semester pay. She can email either assigned instructor about the hours, or choose Accept offer to serve as a 10h UTA.',
      card
    );
    const acceptButton = button(card, 'Accept offer to serve as a 10h UTA');
    await acceptButton.click();
    const confirmation = card.getByRole('dialog');
    await confirmation
      .getByRole('button', { name: 'Cancel', exact: true })
      .click();
    assert.ok(
      await acceptButton.evaluate((el) => el === document.activeElement)
    );
    assert.equal((await ownOffer(maya, id)).receipts.length, 0);
    await action(maya, id, 'Accept', async (f) => {
      assert.deepEqual(
        await f
          .getByRole('link')
          .evaluateAll((links) => links.map((a) => a.getAttribute('href'))),
        ['mailto:ina@example.edu', 'mailto:cole@example.edu']
      );
      await f.getByText('$2,000 per semester', { exact: true }).waitFor();
      await r.capture(
        maya,
        'Maya · student',
        'Confirm acceptance',
        'The dialog names COMP 211, the hiring level, pay, and deadline. Maya can cancel and email her instructors about corrections. She chooses Confirm acceptance to record her final response, subject to university paperwork and approval.',
        f
      );
    });
    await state(maya, id, 'Student Accepted');
    await checkMobileWidth(maya, card);
    await r.capture(
      maya,
      'Maya · student',
      'Read the acceptance receipt',
      'Maya’s response is recorded. The receipt shows her ten-hour appointment and explains that the department will contact her about hiring paperwork.',
      card
    );
    row = await roster(ina, 1, 'Maya', 'Student Accepted', paidUTA);
    await course(lead, '211');
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Find the accepted offer in the course pane',
      'Cece reopens COMP 211 and verifies Maya’s individual response.',
      await state(lead, id, 'Student Accepted')
    );
    await r.capture(
      ina,
      'Ina · instructor',
      'See that Maya accepted',
      'Ina’s roster shows Student Accepted. The department can now complete hiring.',
      row
    );
    const hr = await hrFromHome(browser, r);
    assert.equal(
      await hr.getByRole('combobox', { name: 'Assigned instructor' }).count(),
      0
    );
    const queue = hr.getByRole('table', { name: 'HR appointment queue' });
    await queue.getByRole('columnheader', { name: 'Hiring status' }).waitFor();
    const columns = await queue.getByRole('columnheader').allTextContents();
    assert.deepEqual(
      columns.slice(1).map((s) => s.trim()),
      [
        'Student / PID',
        'Course / level',
        'Hiring status',
        'I-9 stage',
        'Position number',
        'ePAR',
        'Mark Complete',
        'Details and actions'
      ]
    );
    const appointments = hr.getByRole('tab', { name: 'Appointments' });
    const search = hr.getByRole('searchbox', { name: 'Search' });
    const searchField = hr.locator('mat-form-field').filter({ has: search });
    const job = await state(hr, id, 'Student Accepted');
    const historyButton = button(
      job,
      'View assignment history for Maya Student'
    );
    const stageButton = job.getByRole('button', {
      name: /^I-9 actions for Maya Student/
    });
    const hiringStatus = job.locator('.status');
    await r.capture(
      hr,
      'Tatyana · HR',
      'Tour the HR Onboarding page',
      'Tatyana checks the selected term and the tools above the appointment table.',
      appointments,
      {
        frame: hr,
        callouts: [
          [
            hr.getByRole('combobox', { name: 'Select Term' }),
            '**Select Term** switches the semester.'
          ],
          [
            appointments,
            '**Appointments** lists student appointments for onboarding.'
          ],
          [
            hr.getByRole('tab', { name: 'Payroll changes' }),
            '**Payroll changes** tracks changes to paid hours and resignations.'
          ],
          [
            searchField,
            '**Search** finds a student by name, PID or payroll ID.'
          ],
          [
            button(hr, 'Filters'),
            '**Filters** narrows the queue by course, instructor, status and more.'
          ],
          [
            button(hr, 'Download CSV'),
            '**Download CSV** exports appointments matching the current search and filters.'
          ],
          [
            queue,
            '**Appointment table** shows each appointment and its next actions.'
          ]
        ]
      }
    );
    await search.fill(names.Maya);
    await hr.waitForURL((url) => url.searchParams.get('search') === names.Maya);
    await button(job, 'I-9 actions for Maya Student · Needs review').waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Locate Maya by name on Appointments',
      'Searching for Maya Student returns her accepted COMP 211 appointment at Needs review.',
      search,
      {
        frame: hr,
        highlights: [appointments, searchField, job, hiringStatus, stageButton]
      }
    );
    await search.fill(String(pid('Maya')));
    const filters = await appointmentFilters(hr);
    assert.deepEqual(await filters.locator('mat-label').allTextContents(), [
      'Hiring status',
      'I-9 stage',
      'Assigned instructor',
      'Course',
      'Appointment type'
    ]);
    await filters.getByLabel('Hiring status').selectOption('Student Accepted');
    await filters
      .getByLabel('Course', { exact: true })
      .selectOption('COMP 211');
    await filters
      .getByLabel('Assigned instructor')
      .selectOption('cole@example.edu');
    await filters
      .getByRole('checkbox', { name: 'Missing position number or ePAR' })
      .check();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Narrow the appointment queue',
      'Tatyana filters for accepted COMP 211 appointments supervised by Cole. She checks Missing position number or ePAR to find paid appointments with either field blank.',
      filters
    );
    await button(filters, 'Apply filters').click();
    await hr
      .getByRole('button', { name: 'Remove Cole Instructor filter' })
      .waitFor();
    await hr
      .getByRole('button', {
        name: 'Remove Missing position number or ePAR filter'
      })
      .waitFor();
    await job.getByText('PID ' + pid('Maya')).waitFor();
    await checkMobileWidth(hr, job);
    await r.capture(
      hr,
      'Tatyana · HR',
      'Find the accepted appointment',
      'Maya’s PID stays in search and the applied filters appear below it. Tatyana reads the hiring status and I-9 stage together, with the two payroll fields to their right.',
      job
    );
    await r.capture(
      hr,
      'Tatyana · HR',
      'Open history from the student name',
      'Tatyana clicks Maya Student in the Student / PID column of her COMP 211 appointment.',
      historyButton,
      { highlights: [historyButton] }
    );
    await historyButton.click();
    const hrHistory = hr.getByRole('dialog', { name: 'Assignment history' });
    await hrHistory.getByText('Student accepted', { exact: true }).waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Review the appointment before processing',
      'Tatyana selects Maya’s name. The history puts the accepted appointment first, then shows who released the offer and when Maya responded.',
      hrHistory
    );
    await hrHistory.getByText('Offer versions (1)', { exact: true }).click();
    const signedOffer = hrHistory.locator('details[open]');
    await signedOffer.getByText('Offer 1 · 10h UTA', { exact: true }).waitFor();
    await signedOffer.getByText(/Accepted .* · 10h UTA/).waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Read Maya’s accepted offer version',
      'Tatyana expands Offer versions to check what Maya signed, the semester pay, the response deadline and the recorded decision.',
      signedOffer
    );
    await button(hrHistory, 'Close history').click();
    await button(hr, 'Remove Student Accepted filter').click();
    const captureStageMenu = async (item, trigger) => {
      const label = (await item.innerText()).trim();
      await r.capture(
        hr,
        'Tatyana · HR',
        'Choose ' + label,
        'Tatyana opens the I-9 stage menu on Maya’s COMP 211 row and selects ' +
          label +
          '.',
        item,
        { highlights: [trigger, item] }
      );
    };
    await action(
      hr,
      id,
      'Initiate I-9',
      async (f) => {
        const deadline = f.getByLabel('Section 2 deadline', { exact: true });
        assert.equal(await deadline.inputValue(), '');
        await f.getByLabel('First paid workday').fill('2027-01-11');
        assert.equal(await deadline.inputValue(), '2027-01-14');
        await r.capture(
          hr,
          'Tatyana · HR',
          'Record the invitation sent through UNC',
          'Tatyana enters Monday, January 11 as Maya’s first paid workday. The Section 2 deadline fills in as Thursday, January 14. She keeps that date and records the invitation.',
          f,
          {
            highlights: [
              f.getByLabel('First paid workday'),
              deadline,
              button(f, 'Confirm Record invitation sent')
            ]
          }
        );
      },
      captureStageMenu
    );
    const invited = await state(hr, id, 'Awaiting I-9');
    await invited
      .getByText('Awaiting I-9 (Section 1)', { exact: true })
      .waitFor();
    await invited
      .getByRole('button', {
        name: 'I-9 actions for Maya Student · Invitation sent'
      })
      .waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Verify the invitation on the appointment',
      'Maya’s status reads Awaiting I-9 (Section 1), and the I-9 stage menu shows Invitation sent. The Section 1 due date reflects the first paid workday she entered.',
      invited,
      { highlights: [hiringStatus, stageButton] }
    );
    await maya.reload();
    await state(maya, id, 'Awaiting I-9');
    await card.getByText('Awaiting I-9 (Section 1)', { exact: true }).waitFor();
    const dates = card.getByLabel('I-9 deadlines');
    await dates
      .getByText('Monday, January 11, 2027', { exact: true })
      .waitFor();
    await dates
      .getByText('Thursday, January 14, 2027', { exact: true })
      .waitFor();
    await r.capture(
      maya,
      'Maya · student',
      'Follow the I-9 invitation',
      'My TA Offers shows Maya that Section 1 is due Monday, January 11 and Section 2 is due Thursday, January 14. She follows the university email to sign Section 1.',
      card.getByRole('heading', { name: 'Complete your I-9 paperwork' })
    );
    await action(
      hr,
      id,
      'Record Section 1 signed',
      async (f) => {
        assert.ok(await f.getByRole('checkbox').isChecked());
        await f
          .getByLabel('Section 2 deadline', { exact: true })
          .fill('2027-01-15');
        await r.capture(
          hr,
          'Tatyana · HR',
          'Record Maya’s Section 1 signature',
          'Tatyana records Maya’s signature and updates her Section 2 deadline to Friday, January 15. Maya is now cleared to work on her authorized start date.',
          f,
          {
            highlights: [
              f.getByRole('checkbox'),
              button(f, 'Confirm Record Section 1 signed')
            ]
          }
        );
      },
      captureStageMenu
    );
    await maya.reload();
    await state(maya, id, 'Awaiting I-9');
    await card.getByText('Awaiting I-9 (Section 2)', { exact: true }).waitFor();
    assert.equal(
      await dates.getByText('Section 1 deadline', { exact: true }).count(),
      0
    );
    await dates
      .getByText('Friday, January 15, 2027', { exact: true })
      .waitFor();
    const pendingSection2 = await state(hr, id, 'Awaiting I-9');
    await pendingSection2
      .getByText('Awaiting I-9 (Section 2)', { exact: true })
      .waitFor();
    await pendingSection2
      .getByRole('button', {
        name: 'I-9 actions for Maya Student · Section 1 signed'
      })
      .waitFor();
    assert.equal(
      await queue.getByText('Cleared to Work', { exact: true }).count(),
      0
    );
    await pendingSection2.getByText(/Section 2 due Jan 15/).waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Check work clearance after Section 1',
      'Maya’s row shows Section 1 signed and the Section 2 deadline. Maya and her instructors can now see she is cleared to start on her authorized date.',
      pendingSection2,
      {
        highlights: [
          hiringStatus,
          pendingSection2.locator('[data-label="I-9 stage"]')
        ]
      }
    );
    await button(pendingSection2, 'Hired').click();
    const pendingReview = pendingSection2.getByRole('dialog', {
      name: 'Mark student as hired?'
    });
    await checkHireReview(pendingReview, {
      stage: 'Section 1 signed',
      verified: false
    });
    await r.capture(
      hr,
      'Tatyana · HR',
      'Review an appointment before I-9 verification',
      'Tatyana selects Hired under Mark Complete. The dialog flags the outstanding I-9 verification and both missing payroll identifiers. She selects Cancel and returns to the queue.',
      pendingReview
    );
    await button(pendingReview, 'Cancel').click();
    await state(hr, id, 'Awaiting I-9');
    await r.capture(
      maya,
      'Maya · student',
      'See when you may start work',
      'Maya may begin working with Ina on her authorized start date. Her card shows the updated Section 2 deadline of Friday, January 15 and directs her to HR to present her documents.',
      card.getByRole('heading', { name: 'Cleared to Work' })
    );
    await action(
      hr,
      id,
      'Record Section 2 certified',
      async (f) => {
        assert.ok(await f.getByRole('checkbox').isChecked());
        await r.capture(
          hr,
          'Tatyana · HR',
          'Record Section 2 certification',
          'Once the employer certifies Section 2 in the UNC process, Tatyana records the certification for Maya’s paid appointments this term.',
          f,
          {
            highlights: [
              f.getByRole('checkbox'),
              button(f, 'Confirm Record Section 2 certified')
            ]
          }
        );
      },
      captureStageMenu
    );
    await maya.reload();
    await state(maya, id, 'Student Accepted');
    assert.equal(await dates.count(), 0);
    await r.capture(
      maya,
      'Maya · student',
      'See that the I-9 is complete',
      'Maya sees that her I-9 is complete for the term. HR still has to confirm hiring for her COMP 211 appointment.',
      card.getByText(
        'Your I-9 is complete for this term. HR will confirm hiring for this appointment.'
      )
    );
    await button(hr, 'Remove Missing position number or ePAR filter').click();
    const certifiedJob = await state(hr, id, 'Student Accepted');
    const certifiedStage = certifiedJob.getByText('Section 2 certified', {
      exact: true
    });
    await r.capture(
      hr,
      'Tatyana · HR',
      'Verify Section 2 on the appointment',
      'The I-9 is certified. The COMP 211 appointment shows Student Accepted while HR finishes hiring.',
      certifiedJob,
      { highlights: [hiringStatus, certifiedStage] }
    );
    const position = certifiedJob.getByRole('textbox', {
      name: /Position number for/
    });
    const epar = certifiedJob.getByRole('textbox', { name: /ePAR for/ });
    const save = button(hr, 'Save 1 appointment');
    await position.fill('000731');
    await epar.fill('EP-211');
    await r.capture(
      hr,
      'Tatyana · HR',
      'Save Maya’s position number and ePAR',
      'Tatyana checks the two values on Maya’s row and chooses Save 1 appointment.',
      save,
      {
        frame: hr.getByLabel('HR appointments', { exact: true }),
        highlights: [position, epar, save]
      }
    );
    await save.click();
    const saved = hr.getByText('Saved 1 of 1 appointments.', { exact: true });
    await r.capture(
      hr,
      'Tatyana · HR',
      'Check the payroll save confirmation',
      'The Appointments tab confirms that Maya’s payroll identifiers were saved.',
      saved,
      { frame: 'text' }
    );
    await hr.reload();
    await (await state(hr, id, 'Student Accepted'))
      .getByText('Section 2 certified', { exact: true })
      .waitFor();
    assert.equal(
      await certifiedJob
        .getByRole('textbox', { name: /Position number for/ })
        .inputValue(),
      '000731'
    );
    assert.equal(
      await certifiedJob
        .getByRole('textbox', { name: /ePAR for/ })
        .inputValue(),
      'EP-211'
    );
    const hired = button(certifiedJob, 'Hired');
    await r.capture(
      hr,
      'Tatyana · HR',
      'Find Hired in the Mark Complete column',
      'Tatyana opens Hired on the certified COMP 211 row after saving its payroll identifiers.',
      hired,
      { highlights: [hired] }
    );
    await action(hr, id, 'Complete paid hiring', async (f) => {
      await checkHireReview(f, {
        stage: 'Section 2 certified',
        verified: true,
        position: '000731',
        epar: 'EP-211'
      });
      await r.capture(
        hr,
        'Tatyana · HR',
        'Confirm hiring for COMP 211',
        'After saving Maya’s payroll details, Tatyana selects Hired. She checks Section 2 certified, position number 000731, and ePAR EP-211, then selects Confirm Student Hired.',
        f,
        { highlights: [button(f, 'Confirm Student Hired')] }
      );
    });
    const completedJob = await state(hr, id, 'Hiring Completed');
    await course(lead, '211');
    const completedCourseRow = await state(lead, id, 'Hiring Completed');
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Verify HR completion from the course',
      'Cece checks Maya’s Hiring Completed status on the COMP 211 row.',
      completedCourseRow
    );
    await completedCourseRow
      .getByRole('button', { name: 'View assignment history for Maya Student' })
      .click();
    const leadHistory = lead.getByRole('dialog', {
      name: 'Assignment history'
    });
    await leadHistory.getByText('Offer opened', { exact: true }).waitFor();
    await leadHistory.getByText('Offer versions (1)', { exact: true }).click();
    const offerVersion = leadHistory.locator('details[open]');
    await offerVersion.getByText(/Accepted .* · 10h UTA/).waitFor();
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Read the appointment and its offer history',
      'Cece expands Offer versions in Maya’s appointment history. She can read the deadline, pay and terms Maya accepted.',
      offerVersion
    );
    await button(leadHistory, 'Close history').click();
    assert.equal(await button(completedJob, 'Hired').count(), 0);
    await r.capture(
      hr,
      'Tatyana · HR',
      'Verify the completed hire',
      'Maya’s HR row now shows Hiring Completed and Section 2 certified for COMP 211.',
      completedJob,
      { highlights: [hiringStatus] }
    );
    row = await roster(ina, 1, 'Maya', 'Hiring Completed', paidUTA);
    await r.capture(
      ina,
      'Ina · instructor',
      'See that Maya is ready to work',
      'Hiring Completed on the COMP 211 roster tells Ina that Maya’s ten-hour appointment has cleared hiring.',
      row
    );
    await maya.reload();
    await state(maya, id, 'Hiring Completed');
    await card
      .getByText('You have been officially hired as a TA for this course.')
      .waitFor();
    await r.capture(
      maya,
      'Maya · hired UTA',
      'Read the official hiring confirmation',
      'My TA offers confirms that Maya has been hired for COMP 211 and retains her acceptance date, hiring level, and pay.',
      card
    );
    await card.getByRole('link', { name: 'Return to portal' }).click();
    await maya.waitForURL('**/welcome');
    assert.equal(
      (await api(maya, 'offers/mine?pending_only=true')).data.length,
      0
    );
    assert.equal(await maya.getByLabel('TA offer notification').count(), 0);
  }
);

story(
  '02-half-load-uta',
  'A 0.5 UTA appointment selected by the instructor',
  async (r, browser) => {
    const maya = await applyUTA(browser, 'Maya');
    const ina = await actor(browser, 'Ina', '/hiring/1/preferences');
    const card = await preferUTA(ina, 'Maya', {
      level: halfUTA,
      details: (field) =>
        r.capture(
          ina,
          'Ina · instructor',
          'Choose five hours in the applicant details',
          'In COMP 211 Preferences, Ina opens Maya’s application and changes Desired hiring level from the default to 5h UTA · 0.5 load.',
          field
        )
    });
    await card.getByText('0.5 UTA', { exact: true }).waitFor();
    await r.capture(
      ina,
      'Ina · instructor',
      'Verify the half-load preference',
      'Maya’s card shows 0.5 UTA in the Preferred column. This is the level Ina is requesting for COMP 211.',
      card
    );
    const lead = await actor(browser, 'Cece', adminPath);
    const id = await issued(lead, '211', 'Maya', null, {
      preference: true,
      expectedLevel: halfUTA,
      afterDraft: (row) =>
        r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Check the reserved five-hour draft',
          'The COMP 211 table now shows Maya at 5h UTA in Draft. Cece can review the reservation before sending a decision.',
          row
        ),
      beforeSave: (f) =>
        r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Reserve the preselected five-hour placement',
          'Cece opens Maya from Instructor Preferences. The form already shows 5h UTA. She saves that level and releases the offer.',
          f
        )
    });
    await maya.goto(offersPath);
    const open = await state(maya, id, 'Offer Open');
    await open.getByText('$1,000 per semester', { exact: true }).waitFor();
    await r.capture(
      maya,
      'Maya · student',
      'Review the five-hour offer',
      'The COMP 211 offer specifies 5h UTA and $1,000 for the semester. Maya accepts these terms.',
      open
    );
    await action(maya, id, 'Accept');
    const done = await finishPaid(browser, maya, id);
    const offer = await ownOffer(maya, id);
    assert.equal(offer.terms.load, 0.5);
    assert.deepEqual(offer.receipts[0].terms, offer.terms);
    await roster(ina, 1, 'Maya', 'Hiring Completed', halfUTA);
    await r.capture(
      maya,
      'Maya · hired UTA',
      'Verify the level carried through hiring',
      'After HR completes the appointment, Maya’s receipt still shows five hours and $1,000. Ina’s roster also carries the five-hour hiring level.',
      done
    );
  }
);

story(
  '03-change-open-uta',
  'Change an open UTA offer from ten hours to five',
  async (r, browser) => {
    const { student, ina, lead, id } = await openUTA(browser);
    const first = await ownOffer(student, id);
    const card = await state(student, id, 'Offer Open');
    await r.capture(
      student,
      'Maya · student',
      'Leave the ten-hour offer open',
      'Maya stops before accepting and emails Ina to ask for five hours. Ina agrees and contacts Cece outside CSXL.',
      card
    );
    await action(
      lead,
      id,
      'Change Hiring Level',
      async (f) => {
        await fillTerms(f, halfUTA);
        assert.equal(
          await f.getByLabel('Respond through (Eastern)').count(),
          0
        );
        await r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Save the five-hour offer',
          'Cece chooses 5h UTA and selects Save Change. The original deadline stays in place. Saving sends no email and creates no payroll task.',
          f
        );
      },
      (item) =>
        r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Open Change Hiring Level',
          'In the COMP 211 assignments table, Cece opens the actions for Maya’s open offer and selects Change Hiring Level.',
          item
        )
    );
    await student.reload();
    const update = card.getByText(
      'Your offer has been updated. Please review and respond.',
      { exact: true }
    );
    await update.waitFor();
    for (const colorScheme of ['dark', 'light']) {
      await student.emulateMedia({ colorScheme });
      const emphasis = await update.evaluate((el) => ({
        color: getComputedStyle(el).color,
        weight: Number(getComputedStyle(el).fontWeight)
      }));
      const headingColor = await card
        .getByRole('heading', { level: 3 })
        .evaluate((el) => getComputedStyle(el).color);
      assert.equal(emphasis.color, headingColor);
      assert.ok(emphasis.weight >= 700);
    }
    await card.getByText('$1,000 per semester', { exact: true }).waitFor();
    await r.capture(
      student,
      'Maya · student',
      'Review the updated offer at the same link',
      'Cece has updated the existing offer after Ina agreed by email. Maya sees five hours and $1,000 per semester. Maya can still respond through December 11.',
      card
    );
    const updated = await ownOffer(student, id);
    assert.deepEqual(
      [updated.offer_id, updated.deadline, updated.version],
      [first.offer_id, first.deadline, first.version]
    );
    await action(student, id, 'Accept', (f) =>
      r.capture(
        student,
        'Maya · student',
        'Accept the updated terms',
        'Maya confirms the five-hour appointment. Her acceptance records the new level and pay.',
        f
      )
    );
    await state(student, id, 'Student Accepted');
    await r.capture(
      student,
      'Maya · student',
      'Read the revised acceptance receipt',
      'Maya’s receipt shows five hours and $1,000. The department will contact her for the usual university hiring paperwork.',
      card
    );
    const hr = await actor(browser, 'Tatyana', hrPath);
    const accepted = await state(hr, id, 'Student Accepted');
    assert.equal(
      (await api(hr, 'hr/changes?term_id=27S&status=')).data.items.length,
      0
    );
    await r.capture(
      hr,
      'Tatyana · HR',
      'Process the accepted five-hour appointment',
      'The 5h UTA appointment appears for normal paid onboarding. Tatyana confirms hiring for Maya.',
      accepted
    );
    await hireWithExistingI9(hr, id);
    await roster(ina, 1, 'Maya', 'Hiring Completed', halfUTA);
    await student.reload();
    await state(student, id, 'Hiring Completed');
    assert.equal(
      (await ownOffer(student, id)).receipts[0].terms.level,
      halfUTA
    );
    await r.capture(
      student,
      'Maya · hired UTA',
      'Read the five-hour hiring confirmation',
      'Maya’s completed appointment and signed receipt both show the five-hour terms.',
      card
    );
  }
);

story(
  '04-change-hired-uta',
  'Reduce a hired UTA’s hours during the semester',
  async (r, browser) => {
    const { student, ina, lead, hr, id } = await hiredUTA(browser);
    const before = await ownOffer(student, id);
    await clock('2027-02-04T15:00:00Z');
    await student.reload();
    const contact = placement(student, id).getByRole('link', {
      name: /ina@example.edu/
    });
    assert.equal(await contact.getAttribute('href'), 'mailto:ina@example.edu');
    await r.capture(
      student,
      'Maya · hired UTA',
      'Ask for fewer hours during the semester',
      'Maya opens her current ten-hour appointment and uses Ina’s email to request five hours. Ina agrees and forwards the request to Cece outside CSXL.',
      contact
    );
    await course(lead, '211');
    const { case_id: caseId } = await action(
      lead,
      id,
      'Change Hiring Level',
      async (f) => {
        await fillTerms(f, halfUTA);
        await r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Save the reduced appointment',
          'Cece selects 5h UTA. Saving updates the existing employment record and sends the new pay to HR for processing.',
          f
        );
      },
      (item) =>
        r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Change a completed hire',
          'Several weeks into the semester, Maya tells Ina that her workload is too heavy. Ina agrees to five hours and contacts Cece outside CSXL. Cece opens Change Hiring Level on the completed ten-hour hire.',
          item
        )
    );
    const changed = await state(lead, id, 'Hiring Completed');
    await changed.getByText('Needs HR processing').waitFor();
    await r.capture(
      lead,
      'Cece · undergraduate hiring coordinator',
      'Verify the HR handoff',
      'Maya is still hired. Her row now shows 5h UTA and an outstanding payroll change.',
      changed
    );
    await hr.getByRole('tab', { name: 'Payroll changes' }).click();
    const item = hr.locator('[data-case="' + caseId + '"]');
    for (const text of [
      '10h UTA ($2,000.00)',
      '5h UTA ($1,000.00)',
      'Feb 4, 2027'
    ])
      await item.getByText(text, { exact: true }).waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Process the February 4 payroll change',
      'Tatyana claims the change, updates the university payroll record for the new level, and selects Mark as Processed.',
      item
    );
    await processLevelChange(hr, caseId);
    await course(lead, '211');
    await changed.getByText('HR change processed').waitFor();
    await r.capture(
      lead,
      'Cece · undergraduate hiring coordinator',
      'Check who processed the change',
      'The same course row shows 5h UTA, Hiring Completed, and Tatyana’s dated payroll confirmation.',
      changed
    );
    await roster(ina, 1, 'Maya', 'Hiring Completed', halfUTA);
    await student.reload();
    const card = await state(student, id, 'Hiring Completed');
    await card
      .getByText('Original acceptance · 10h UTA', { exact: true })
      .click();
    assert.equal(
      await card.getByText('No additional acceptance is required.').count(),
      0
    );
    assert.deepEqual((await ownOffer(student, id)).receipts, before.receipts);
    await r.capture(
      student,
      'Maya · hired UTA',
      'See current terms and the signed acceptance',
      'Maya sees the five-hour appointment and $1,000 semester pay. Expanding Original acceptance shows the ten-hour terms she originally signed.',
      card
    );
  }
);

story(
  '05-end-uta-appointment',
  'End a UTA appointment after a resignation',
  async (r, browser) => {
    const { student, ina, lead, hr, id } = await hiredUTA(browser);
    await clock('2027-02-04T16:00:00Z');
    await student.reload();
    const contact = placement(student, id).getByRole('link', {
      name: /ina@example.edu/
    });
    assert.equal(await contact.getAttribute('href'), 'mailto:ina@example.edu');
    await r.capture(
      student,
      'Maya · hired UTA',
      'Send resignation notice to the instructor',
      'Maya uses the instructor contact on her current appointment to email Ina her notice and last working day. Ina forwards the notice to Cece outside CSXL.',
      contact
    );
    await course(lead, '211');
    const { case_id: caseId } = await action(
      lead,
      id,
      'Report resignation',
      async (f) => {
        await f.getByLabel('Notice received on').fill('2027-02-04');
        await f.getByLabel('Last working day (inclusive)').fill('2027-02-05');
        await f
          .getByLabel('Notice or confirmation reference')
          .fill(
            'Maya’s February 4 resignation sent to Ina. Last working day February 5.'
          );
        await r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Record the notice and last working day',
          'Maya has resigned for personal reasons. Ina forwarded her notice. Cece records February 4 as the notice date and Friday, February 5 as the inclusive last working day.',
          f
        );
      },
      (item) =>
        r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Report the resignation on the hired appointment',
          'In the COMP 211 course pane, Cece opens the actions on Maya’s current job and selects Report resignation.',
          item
        )
    );
    const scheduled = await state(lead, id, 'Hiring Completed');
    await r.capture(
      lead,
      'Cece · undergraduate hiring coordinator',
      'Check the scheduled end on the course',
      'Cece checks the active appointment after recording notice. The end takes effect on February 6, the day after Maya’s last working day, and HR can process the resignation.',
      scheduled
    );
    await clock('2027-02-05T18:00:00Z');
    await student.reload();
    const card = await state(student, id, 'Hiring Completed');
    await card.getByText('End effective', { exact: true }).waitFor();
    await r.capture(
      student,
      'Maya · departing UTA',
      'See the scheduled end on the last working day',
      'Maya’s appointment remains active through February 5. Her receipt displays the February 6 effective end.',
      card
    );
    await hr.getByRole('tab', { name: 'Payroll changes' }).click();
    const item = hr.locator('[data-case="' + caseId + '"]');
    await item
      .getByText('Last working day', { exact: true })
      .locator('..')
      .getByText('Feb 5, 2027', { exact: true })
      .waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Claim the resignation for payroll',
      'Tatyana opens the authorized resignation in Payroll changes, checks the inclusive last day, and chooses Claim.',
      item
    );
    await caseAction(hr, caseId, 'Claim');
    await caseAction(hr, caseId, 'Resolve', async (f) => {
      await f
        .getByLabel('Evidence, reason or payroll outcome')
        .fill('Payroll end entered. Pay retained through February 5.');
      await r.capture(
        hr,
        'Tatyana · HR',
        'Record the payroll outcome',
        'After recording the end in university payroll, Tatyana documents pay through the last working day and resolves the case.',
        f
      );
    });
    await clock('2027-02-06T15:00:00Z');
    const row = await roster(ina, 1, 'Maya', 'Ended', paidUTA);
    await row.getByRole('cell', { name: '2027-02-06' }).waitFor();
    await ina.getByRole('heading', { name: 'Inactive', exact: true }).waitFor();
    assert.equal(
      await row.locator('[data-state="Cleared to Work"]').count(),
      0
    );
    await ina.getByRole('columnheader', { name: 'End Effective' }).waitFor();
    assert.equal(
      await ina.getByRole('columnheader', { name: 'Offer Deadline' }).count(),
      0
    );
    await r.capture(
      ina,
      'Ina · instructor',
      'Check the ended appointment',
      'The day after Maya’s last working day, the COMP 211 roster shows Ended and the effective date.',
      row
    );
    await student.reload();
    await state(student, id, 'Ended');
    assert.equal((await ownOffer(student, id)).receipts.length, 1);
    await r.capture(
      student,
      'Maya · former UTA',
      'Find the ended appointment on the profile',
      'My TA offers keeps the appointment, its original acceptance, and its effective end in Maya’s history.',
      card
    );
  }
);

story(
  '06-phd-existing-account',
  'Assign a PhD TA who has an account and did not apply',
  async (r, browser) => {
    const lead = await actor(browser, 'Montek', adminPath);
    const panel = await course(lead, '301');
    await r.capture(
      lead,
      'Montek · graduate hiring coordinator',
      'Start a direct assignment for COMP 301',
      'Sam has a CSXL account and has not submitted a TA application. Montek expands COMP 301 and chooses + Assign TA.',
      button(panel, '+ Assign TA')
    );
    const id = await issued(lead, '301', 'Sam', '1.0 PhD TA', {
      onSendMenu: r.actionMenu('Montek'),
      afterDraft: (row) =>
        r.capture(
          lead,
          'Montek · graduate hiring coordinator',
          'Verify Sam’s draft appointment',
          'Sam’s COMP 301 row is in Draft with the graduate hiring level. Montek can release this placement when the decision is ready.',
          row
        ),
      beforeLookup: (f) =>
        r.capture(
          lead,
          'Montek · graduate hiring coordinator',
          'Look up Sam’s existing account',
          'Montek enters Sam’s PID and selects Look up PID to identify the graduate student.',
          f
        ),
      beforeSave: async (f) => {
        await f.getByText('Sam Scholar', { exact: true }).waitFor();
        assert.equal(await f.getByLabel('First name').count(), 0);
        await r.capture(
          lead,
          'Montek · graduate hiring coordinator',
          'Reserve a 1.0 PhD TA appointment',
          'The lookup returns Sam Scholar and the existing account email. Montek selects 1.0 PhD TA and saves the draft.',
          f
        );
      },
      beforeSend: (f) =>
        r.capture(
          lead,
          'Montek · graduate hiring coordinator',
          'Release Sam’s PhD offer',
          'Montek checks the individual response deadline and confirms Send offer.',
          f
        )
    });
    const sam = await actor(browser, 'Sam', '/');
    assert.equal((await api(sam, '/api/applications/ta/user/27S')).data, null);
    const notice = sam.getByLabel('TA offer notification');
    await r.capture(
      sam,
      'Sam · PhD student',
      'Open the offer from the home page',
      'Sam signs in with the existing account, sees the COMP 301 offer, and follows Review offer.',
      notice
    );
    await notice.getByRole('link', { name: 'Review offer' }).click();
    await sam.waitForFunction(
      (id) => document.activeElement?.id === 'offer-title-' + id,
      id
    );
    await sam.goto('/apply/offers?offer=' + id);
    await sam.waitForURL('**/profile/ta-offers?offer=' + id);
    const open = await state(sam, id, 'Offer Open');
    await open.getByText('$12,000 per semester', { exact: true }).waitFor();
    await action(sam, id, 'Accept', (f) =>
      r.capture(
        sam,
        'Sam · PhD student',
        'Personally accept the PhD appointment',
        'Sam reviews the 1.0 PhD TA appointment and confirms acceptance. A graduate appointment still requires the student’s response.',
        f
      )
    );
    const hr = await actor(browser, 'Tatyana', hrPath);
    await hireWithExistingI9(hr, id, async (f) => {
      await checked(f);
      await r.capture(
        hr,
        'Tatyana · HR',
        'Complete Sam’s paid hiring',
        'Tatyana confirms that this appointment needs no new I-9 and records the completed hire.',
        f
      );
    });
    await sam.reload();
    await state(sam, id, 'Hiring Completed');
    assert.equal(
      (await ownOffer(sam, id)).user_id,
      (await api(sam, '/api/profile')).data.id
    );
    await r.capture(
      sam,
      'Sam · hired PhD TA',
      'Read the final confirmation',
      'Sam’s existing account now contains the completed COMP 301 appointment and the signed PhD offer.',
      open
    );
  }
);

story(
  '07-ms-first-login',
  'Assign an MS TA who has no account or application',
  async (r, browser) => {
    const lead = await actor(browser, 'Montek', adminPath);
    assert.equal(
      (await api(lead, 'admin/student/' + pid('Riley') + '/identity')).data,
      null
    );
    const id = await issued(lead, '455', 'Riley', '1.0 MS TA', {
      onSendMenu: r.actionMenu('Montek'),
      afterDraft: (row) =>
        r.capture(
          lead,
          'Montek · graduate hiring coordinator',
          'Verify the new account’s draft',
          'Riley now has a saved 1.0 MS TA draft linked to the new account. Montek checks the placement before sending the offer.',
          row
        ),
      beforeLookup: (f) =>
        r.capture(
          lead,
          'Montek · graduate hiring coordinator',
          'Look up Riley’s PID',
          'Montek opens COMP 455 in Hiring Administration, chooses + Assign TA, enters Riley’s PID, and selects Look up PID.',
          f
        ),
      manual: true,
      newIdentity: (f) =>
        r.capture(
          lead,
          'Montek · graduate hiring coordinator',
          'Create an account when the PID has no match',
          'CSXL identifies the unmatched PID. Montek can create Riley’s account by entering a first name, last name, and email, choosing a hiring level, and saving the draft.',
          f.getByRole('status')
        ),
      beforeSave: (f) =>
        r.capture(
          lead,
          'Montek · graduate hiring coordinator',
          'Create the direct MS assignment',
          'Montek enters Riley’s name and university contact, selects 1.0 MS TA, and saves the draft. This provisions a profile tied to the PID.',
          f
        ),
      beforeSend: (f) =>
        r.capture(
          lead,
          'Montek · graduate hiring coordinator',
          'Send the offer before Riley’s first login',
          'Montek releases the COMP 455 offer and shares the portal instructions outside CSXL. The response window starts now.',
          f
        )
    });
    const identity = (
      await api(lead, 'admin/student/' + pid('Riley') + '/identity')
    ).data;
    await clock('2026-12-09T16:00:00Z');
    const riley = await actor(browser, 'Riley', '/welcome', {
      manual: true,
      at: '2026-12-09T16:00:00Z',
      beforeSignIn: (p, link) =>
        r.capture(
          p,
          'Riley · new MS TA',
          'Sign in to CSXL for the first time',
          'Riley opens the public CSXL home page and selects Sign In with a campus account.',
          link
        )
    });
    const summary = riley.getByLabel('My TA offers');
    await summary.getByText(/1 awaiting your response/).waitFor();
    await r.capture(
      riley,
      'Riley · MS student',
      'Find the offer after the first sign-in',
      'CSXL matches the campus PID to the profile Montek created. Riley lands on the profile, where My TA offers shows one appointment awaiting a response. Riley chooses View TA offers.',
      summary
    );
    const profile = (await api(riley, '/api/profile')).data;
    assert.deepEqual([profile.id, profile.onyen], [identity.id, 'riley']);
    assert.equal(
      (await api(riley, '/api/applications/ta/user/27S')).data,
      null
    );
    await summary.getByRole('link', { name: 'View TA offers' }).click();
    const card = await state(riley, id, 'Offer Open');
    await card.getByText('1.0 MS TA', { exact: true }).waitFor();
    await card.getByText(/Dec 11, 2026.*11:59/).waitFor();
    await r.capture(
      riley,
      'Riley · MS student',
      'Review the direct MS offer',
      'View TA offers opens the COMP 455 details. Riley sees the MS level, pay, original deadline, and assigned instructor, then chooses Accept offer.',
      card
    );
    await action(riley, id, 'Accept', (f) =>
      r.capture(
        riley,
        'Riley · MS student',
        'Confirm the first appointment',
        'Riley confirms the MS appointment in the account created from the original PID. No TA application is needed.',
        f
      )
    );
    const hr = await actor(browser, 'Tatyana', hrPath);
    await hireWithExistingI9(hr, id, async (f) => {
      await checked(f);
      await r.capture(
        hr,
        'Tatyana · HR',
        'Approve the MS appointment',
        'Tatyana records the paperwork determination and completes Riley’s paid appointment.',
        f
      );
    });
    await riley.reload();
    await state(riley, id, 'Hiring Completed');
    await r.capture(
      riley,
      'Riley · hired MS TA',
      'See the completed appointment',
      'Riley’s first CSXL appointment is marked Hiring Completed and the signed offer remains on the profile.',
      card
    );
  }
);

story(
  '08-decline-and-backup',
  'Decline an offer and hire the next preferred applicant',
  async (r, browser) => {
    const maya = await applyUTA(browser, 'Maya', {
      beforeSubmit: (p, form) =>
        r.capture(
          p,
          'Maya · first-choice applicant',
          'Apply for the COMP 211 appointment',
          'Maya submits a paid application for COMP 211. Ina selects her and Cece releases a ten-hour offer.',
          button(form, 'Submit Application')
        )
    });
    const blair = await applyUTA(browser, 'Blair');
    const ina = await actor(browser, 'Ina', '/hiring/1/preferences');
    await preferUTA(ina, 'Blair');
    await preferUTA(ina, 'Maya');
    const list = preferredList(ina);
    const order = await list.locator('application-card').allInnerTexts();
    assert.ok(
      order[0].includes(names.Maya) && order[1].includes(names.Blair),
      order
    );
    await r.capture(
      ina,
      'Ina · instructor',
      'Rank the first choice and the backup',
      'Ina ranks Maya first and Blair second for COMP 211. Both students applied for this course.',
      list
    );
    const lead = await actor(browser, 'Cece', adminPath);
    const first = await issued(lead, '211', 'Maya', null, {
      preference: true,
      expectedLevel: paidUTA
    });
    const reserved = await draft(lead, '211', 'Quinn', halfUTA);
    const coursePane = (await course(lead, '211')).locator('.course-pane');
    await state(lead, reserved, 'Draft');
    const openAssignment = await state(lead, first, 'Offer Open');
    await button(coursePane, '✓ ' + names.Maya).waitFor();
    await button(coursePane, names.Blair).waitFor();
    await r.capture(
      lead,
      'Cece · undergraduate hiring coordinator',
      'Review assignments and instructor selections for COMP 211',
      'Cece expands COMP 211. Quinn’s separate five-hour placement is a draft. Maya’s ten-hour offer is open until December 11. In Instructor Preferences, Maya is checked and Blair is still available.',
      openAssignment
    );
    await maya.goto(offersPath);
    const original = await ownOffer(maya, first);
    await r.capture(
      maya,
      'Maya · first-choice applicant',
      'Open the offer before declining',
      'Maya reads the ten-hour terms and December 11 deadline. She chooses Decline offer.',
      await state(maya, first, 'Offer Open')
    );
    await button(placement(maya, first), 'Decline offer').click();
    await maya.getByRole('dialog').waitFor();
    await maya.keyboard.press('Escape');
    assert.equal((await ownOffer(maya, first)).receipts.length, 0);
    await action(maya, first, 'Decline', (f) =>
      r.capture(
        maya,
        'Maya · first-choice applicant',
        'Decline the first offer',
        'Maya reviews the ten-hour offer in the decline dialog. She can cancel and email Ina or Cole if the terms are wrong. She chooses Confirm decline to give the department her final response.',
        f
      )
    );
    await course(lead, '211');
    const receipt = await state(maya, first, 'Student Declined');
    await receipt
      .getByText(
        'You have declined this TA position. The department has received your response.'
      )
      .waitFor();
    await r.capture(
      maya,
      'Maya · first-choice applicant',
      'Check the decline receipt',
      'My TA offers records Maya’s decline and the date. The department can now offer the appointment to another applicant.',
      receipt
    );
    await state(lead, first, 'Student Declined');
    const panel = lead.locator('hiring-workspace');
    await r.capture(
      lead,
      'Cece · undergraduate hiring coordinator',
      'Select the next preferred applicant',
      'Cece sees Maya’s decline and selects Blair from Instructor Preferences to fill the opening.',
      button(panel, names.Blair)
    );
    const second = await issued(lead, '211', 'Blair', null, {
      onSendMenu: r.actionMenu('Cece'),
      preference: true,
      expectedLevel: paidUTA,
      deadline: '2026-12-18T23:59',
      beforeSend: (f) =>
        r.capture(
          lead,
          'Cece · undergraduate hiring coordinator',
          'Release Blair’s offer with a new deadline',
          'Cece sets December 18 at 11:59 p.m. Eastern for Blair and confirms Send offer. Maya’s decision stays on her own record.',
          f
        )
    });
    await clock('2026-12-14T15:00:00Z');
    await blair.goto(offersPath);
    const card = await state(blair, second, 'Offer Open');
    await card.getByText(/Dec 18, 2026.*11:59/).waitFor();
    await r.capture(
      blair,
      'Blair · backup applicant',
      'Review the backup offer after the first deadline',
      'It is December 14. Blair sees the personal December 18 deadline and can still accept the ten-hour appointment.',
      card
    );
    assert.equal((await api(blair, 'offers/mine')).data.length, 1);
    const wrong = await api(
      blair,
      'offers/' + original.offer_id + '/decision',
      'PUT',
      {
        command_key: randomUUID(),
        decision: 'Accept',
        revision: original.revision
      }
    );
    assert.equal(wrong.code, 404);
    await action(blair, second, 'Accept');
    const acceptedBackup = await state(blair, second, 'Student Accepted');
    await r.capture(
      blair,
      'Blair · backup applicant',
      'Check the backup appointment after acceptance',
      'Blair confirms the offer and sees the acceptance receipt for COMP 211. HR can now process this paid appointment.',
      acceptedBackup
    );
    await finishPaid(browser, blair, second);
    await course(lead, '211');
    const replacement = await state(lead, second, 'Hiring Completed');
    await state(lead, first, 'Student Declined');
    await r.capture(
      lead,
      'Cece · undergraduate hiring coordinator',
      'Verify the replacement appointment',
      'Blair’s row shows Hiring Completed. Maya’s declined offer and Quinn’s unrelated draft remain on their own rows in the course pane.',
      replacement
    );
    const row = await roster(ina, 1, 'Blair', 'Hiring Completed', paidUTA);
    await ina
      .getByRole('row')
      .filter({ hasText: names.Maya })
      .getByText('Student Declined', { exact: true })
      .waitFor();
    await r.capture(
      ina,
      'Ina · instructor',
      'Verify who will work on the course',
      'The instructor roster shows Blair hired for COMP 211 and Maya’s original decline. Each student has a separate offer and response.',
      row
    );
  }
);

story(
  '09-two-half-phd-appointments',
  'A PhD TA accepts two separate 0.5 appointments',
  async (r, browser) => {
    const lead = await actor(browser, 'Montek', adminPath);
    const ids = [];
    for (const number of ['210', '301']) {
      ids.push(
        await issued(lead, number, 'Sam', '0.5 PhD TA', {
          onSendMenu: r.actionMenu('Montek'),
          beforeSave: (f) =>
            r.capture(
              lead,
              'Montek · graduate hiring coordinator',
              'Assign a 0.5 PhD TA to COMP ' + number,
              number === '210'
                ? 'Montek selects Sam and a half-load PhD appointment for COMP 210. He saves and releases the first offer.'
                : 'Montek assigns the second half-load in COMP 301. The dialog also lists Sam’s existing COMP 210 placement. He saves and releases a separate offer.',
              f
            )
        })
      );
    }
    const sam = await actor(browser, 'Sam', '/');
    const alert = sam.getByLabel('TA offer notification');
    await alert
      .getByRole('heading', {
        name: 'You have received 2 TA position offers',
        level: 2
      })
      .waitFor();
    await alert
      .getByText('Earliest deadline Dec 11, 2026, 11:59 PM EST', {
        exact: true
      })
      .waitFor();
    await r.capture(
      sam,
      'Sam · PhD student',
      'Open both pending offers',
      'Sam sees two pending offers on the home page and selects Review offers. Each course has its own $6,000 half-load appointment.',
      alert
    );
    await alert.getByRole('link', { name: 'Review offers' }).click();
    for (const [index, id] of ids.entries()) {
      const number = ['210', '301'][index];
      const card = await state(sam, id, 'Offer Open');
      await card.getByText('$6,000 per semester', { exact: true }).waitFor();
      await action(sam, id, 'Accept', (f) =>
        r.capture(
          sam,
          'Sam · PhD student',
          'Accept the COMP ' + number + ' appointment',
          index === 0
            ? 'Sam confirms the COMP 210 offer. The COMP 301 offer still requires its own response.'
            : 'Sam separately confirms the COMP 301 offer. Both appointments now have signed receipts.',
          f
        )
      );
      await state(sam, id, 'Student Accepted');
    }
    const hr = await actor(browser, 'Tatyana', hrPath);
    const table = hr.getByRole('table', { name: 'HR appointment queue' });
    for (const [index, id] of ids.entries()) {
      const row = await state(hr, id, 'Student Accepted');
      await row
        .getByRole('textbox', { name: /Position number for/ })
        .fill('000' + (801 + index));
      await row
        .getByRole('textbox', { name: /ePAR for/ })
        .fill('EP-' + (401 + index));
    }
    await r.capture(
      hr,
      'Tatyana · HR',
      'Enter the two payroll records',
      'Tatyana enters the position number and ePAR for each course. The two appointments keep their own payroll identifiers.',
      button(hr, 'Save 2 appointments')
    );
    await button(hr, 'Save 2 appointments').click();
    await hr.getByText('Saved 2 of 2 appointments.').waitFor();
    await hr.reload();
    for (const [index, id] of ids.entries()) {
      const row = await state(hr, id, 'Student Accepted');
      assert.equal(
        await row
          .getByRole('textbox', { name: /Position number for/ })
          .inputValue(),
        '000' + (801 + index)
      );
      assert.equal(
        await row.getByRole('textbox', { name: /ePAR for/ }).inputValue(),
        'EP-' + (401 + index)
      );
    }
    await r.capture(
      hr,
      'Tatyana · HR',
      'Verify the saved position numbers and ePARs',
      'Tatyana reopens Appointments. Both course rows retain the position numbers, including their leading zeros, and their respective ePARs.',
      table
    );
    const selectPage = table.getByRole('checkbox', {
      name: 'Select appointments on this page'
    });
    const recordInvitations = button(hr, 'Record invitations');
    const batch = hr.getByRole('dialog', { name: 'Record invitations' });
    assert.ok(!(await selectPage.isChecked()));
    assert.equal(await recordInvitations.count(), 0);
    await r.capture(
      hr,
      'Tatyana · HR',
      'Find the appointments to select',
      'Tatyana sees both of Sam’s paid appointments in HR Onboarding. Each row has a checkbox. The checkbox in the column header selects every appointment on this page.',
      table
    );
    await selectPage.check();
    for (const id of ids)
      assert.ok(await placement(hr, id).getByRole('checkbox').isChecked());
    await hr.getByText(/2 selected · 1 student/).waitFor();
    assert.equal(await batch.count(), 0);
    await r.capture(
      hr,
      'Tatyana · HR',
      'Select the appointments and open Record invitations',
      'Tatyana checks the header box. Both rows are selected, and the toolbar reads 2 selected · 1 student. She clicks Record invitations to preview who will be updated.',
      recordInvitations
    );
    await recordInvitations.click();
    await batch.getByText(/for 1 student.*2 covered/).waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Record one invitation for both appointments',
      'The preview lists one student and two covered appointments. Tatyana chooses Confirm recorded invitations to record the invitation she sent through UNC.',
      batch
    );
    await button(batch, 'Confirm recorded invitations').click();
    for (const id of ids) await state(hr, id, 'Awaiting I-9');
    await hr.getByText('Recorded invitations for 1 student.').waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Verify both appointments after confirmation',
      'Tatyana sees Invitation sent on both course rows. Both now await Section 1, and the selection has cleared.',
      table
    );
    await action(hr, ids[1], 'Record Section 1 signed', async (f) => {
      await checked(f);
      await r.capture(
        hr,
        'Tatyana · HR',
        'Record the student’s Section 1 signature',
        'Tatyana records the signature once for both paid appointments. This clears Sam to begin work on his authorized appointment start date.',
        f
      );
    });
    await sam.reload();
    for (const id of ids)
      await (await state(sam, id, 'Awaiting I-9'))
        .getByRole('heading', { name: 'Cleared to Work' })
        .waitFor();
    await r.capture(
      sam,
      'Sam · PhD student',
      'See clearance while Section 2 is pending',
      'Both paid appointments show that Sam may begin working with his instructors. HR still has to certify Section 2.',
      placement(sam, ids[0])
    );
    const instructor = await actor(browser, 'Ina', '/hiring/2/assignments');
    const ready = await roster(
      instructor,
      2,
      'Sam',
      'Awaiting I-9',
      '0.5 PhD TA'
    );
    await instructor
      .getByRole('rowgroup', { name: 'Cleared to Work', exact: true })
      .getByText(names.Sam)
      .waitFor();
    assert.equal(
      await ready.locator('[data-state="Cleared to Work"]').count(),
      0
    );
    await r.capture(
      instructor,
      'Ina · instructor',
      'See that Sam can start',
      'Sam appears under Cleared to Work. His badge reads Awaiting I-9 (Section 2) while HR finishes the employer certification.',
      ready
    );
    await ready
      .getByRole('button', { name: 'View assignment history for Sam Scholar' })
      .click();
    const history = instructor.getByRole('dialog', {
      name: 'Assignment history'
    });
    await history
      .getByText('Awaiting I-9 (Section 2)', { exact: true })
      .waitFor();
    await history.locator('.status[data-state="Cleared to Work"]').waitFor();
    await history.getByText('Section 1 signed', { exact: true }).waitFor();
    await history
      .getByText('Section 1 signed · cleared to start work')
      .waitFor();
    await r.capture(
      instructor,
      'Ina · instructor',
      'Review the hiring milestones for this course',
      'Ina can see when Section 1 was recorded for her assignment. The history shows the student’s work readiness while Section 2 remains pending.',
      history
    );
    await button(history, 'Close history').click();
    await action(hr, ids[1], 'Record Section 2 certified', async (f) => {
      await checked(f);
      await r.capture(
        hr,
        'Tatyana · HR',
        'Record the employer certification',
        'Tatyana records the certified Section 2 once. Each paid appointment is now ready for its own final hiring confirmation.',
        f
      );
    });
    for (const [index, id] of ids.entries())
      await action(hr, id, 'Complete paid hiring', (f) =>
        checkHireReview(f, {
          stage: 'Section 2 certified',
          verified: true,
          position: '000' + (801 + index),
          epar: 'EP-' + (401 + index)
        })
      );
    await sam.reload();
    const offers = (await api(sam, 'offers/mine')).data;
    assert.equal(offers.length, 2);
    for (const id of ids) {
      await state(sam, id, 'Hiring Completed');
      const offer = offers.find((o) => o.id === id);
      assert.equal(offer.receipts.length, 1);
      assert.equal(offer.terms.load, 0.5);
      assert.equal(offer.terms.credit, false);
    }
    const ina = await actor(browser, 'Ina', '/hiring/2/assignments');
    for (const site of [2, 3])
      await roster(ina, site, 'Sam', 'Hiring Completed', '0.5 PhD TA');
    await r.capture(
      sam,
      'Sam · hired PhD TA',
      'Verify the two completed appointments',
      'My TA offers lists both courses. Each appointment retains its half-load terms and its own acceptance.',
      placement(sam, ids[1])
    );
  }
);

story(
  '10-comp-227-credit',
  'An undergraduate TA earns COMP 227 course credit',
  async (r, browser) => {
    const maya = await applyUTA(browser, 'Maya', {
      compensation: 'COMP 227 credit only',
      beforeSubmit: (p, form) =>
        r.capture(
          p,
          'Maya · undergraduate applicant',
          'Apply for COMP 227 credit',
          'Maya chooses COMP 211 and selects COMP 227 credit only under Preferred Compensation, then submits the application.',
          form.getByRole('button', { name: 'Submit Application' })
        )
    });
    const ina = await actor(browser, 'Ina', '/hiring/1/preferences');
    await preferUTA(ina, 'Maya', {
      level: creditUTA,
      details: (f) =>
        r.capture(
          ina,
          'Ina · instructor',
          'Request the course-credit level',
          'Ina reviews Maya’s application, selects the 5h COMP 227 course-credit level, and places Maya on the preferred list.',
          f
        )
    });
    const lead = await actor(browser, 'Cece', adminPath);
    const id = await issued(lead, '211', 'Maya', null, {
      preference: true,
      expectedLevel: creditUTA,
      onSendMenu: r.actionMenu('Cece'),
      beforeSave: (f) =>
        r.capture(
          lead,
          'Cece · credit hiring coordinator',
          'Assign and release the credit placement',
          'Cece opens Maya from Instructor Preferences. The preselected hiring level specifies COMP 227 credit. She saves the draft and sends the offer.',
          f
        )
    });
    await maya.goto(offersPath);
    const card = await state(maya, id, 'Offer Open');
    await card.getByText('COMP 227 course credit', { exact: true }).waitFor();
    await r.capture(
      maya,
      'Maya · undergraduate applicant',
      'Read the credit offer',
      'The offer lists course credit and explains that acceptance starts the COMP 227 enrollment confirmation process.',
      card
    );
    await action(maya, id, 'Accept');
    await state(maya, id, 'Student Accepted');
    await card
      .getByText('The department will confirm your COMP 227 enrollment.')
      .waitFor();
    const hr = await actor(browser, 'Tatyana', hrPath);
    const filterDialog = await appointmentFilters(hr);
    await filterDialog.getByLabel('Appointment type').selectOption('all');
    await button(filterDialog, 'Apply filters').click();
    const hrCard = await state(hr, id, 'Student Accepted');
    await hrCard.getByText('Course credit', { exact: true }).first().waitFor();
    const summary = (await api(hr, 'summary/27S')).data.items.find(
      (c) => c.id === id
    );
    assert.equal(summary.i9, 'N/A');
    assert.deepEqual(summary.actions, []);
    await r.capture(
      hr,
      'Tatyana · HR',
      'Verify that credit needs no paid onboarding',
      'Tatyana includes course-credit appointments in Filters. Maya’s row identifies the credit placement in the I-9 stage column and requires no HR action.',
      hrCard
    );
    await hr.getByRole('tab', { name: 'Payroll changes' }).click();
    const empty = hr.getByText('No payroll changes in this view.');
    await empty.waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Check the payroll queue',
      'Maya’s credit acceptance creates no payroll case. The Payroll changes tab has no work for HR.',
      empty
    );
    await course(lead, '211');
    await action(
      lead,
      id,
      'Finalize credit',
      async (f) => {
        await f
          .getByLabel('Notice or confirmation reference')
          .fill('Morgan confirmed Maya’s Spring 2027 COMP 227 enrollment.');
        await checked(f);
        await r.capture(
          lead,
          'Cece · credit hiring coordinator',
          'Record confirmed enrollment',
          'The COMP 227 coordinator confirms enrollment outside CSXL. Cece records the reference and confirms Finalize credit.',
          f
        );
      },
      r.actionMenu('Cece')
    );
    const completed = await state(lead, id, 'Hiring Completed');
    await chooseMenuItem(
      completed.getByRole('button', { name: /^Actions for / }),
      'View assignment history',
      r.actionMenu('Cece')
    );
    const history = lead.getByRole('dialog', { name: 'Assignment history' });
    await history
      .getByText('Course enrollment confirmed', { exact: true })
      .waitFor();
    await r.capture(
      lead,
      'Cece · credit hiring coordinator',
      'Review the completed credit appointment',
      'Cece checks the course enrollment confirmation and its reference at the top of the activity timeline. The student’s acceptance and original offer are available below.',
      history
    );
    await button(history, 'Close history').click();
    await maya.reload();
    await state(maya, id, 'Hiring Completed');
    await card
      .getByText(
        'The department has confirmed your COMP 227 enrollment for this assignment.'
      )
      .waitFor();
    const enrolled = await roster(
      ina,
      1,
      'Maya',
      'Hiring Completed',
      creditUTA
    );
    await ina
      .getByRole('rowgroup', { name: 'Cleared to Work', exact: true })
      .getByText(names.Maya)
      .waitFor();
    assert.equal(
      await enrolled.locator('[data-state="Cleared to Work"]').count(),
      0
    );
    assert.equal(
      (await api(hr, 'hr/changes?term_id=27S&status=')).data.items.length,
      0
    );
    await r.capture(
      maya,
      'Maya · credit UTA',
      'Read the enrollment confirmation',
      'My TA offers confirms Maya’s COMP 227 enrollment and shows the original acceptance for the five-hour credit placement.',
      card
    );
  }
);

registerEdgeCases(story);

story(
  '35-existing-i9-on-file',
  'Return to paid work with an existing I-9 on file',
  async (r, browser) => {
    const { student, id } = await openUTA(browser);
    await action(student, id, 'Accept');
    const card = await state(student, id, 'Student Accepted');
    await r.capture(
      student,
      'Maya · returning student',
      'Accept the returning appointment',
      'Maya has previously worked for UNC. After she accepts the COMP 211 offer, her receipt asks her to watch for hiring instructions.',
      card
    );
    const hr = await actor(browser, 'Tatyana', hrPath);
    const job = await state(hr, id, 'Student Accepted');
    await action(
      hr,
      id,
      'Confirm existing I-9',
      async (f) => {
        assert.ok(await f.getByRole('checkbox').isChecked());
        await r.capture(
          hr,
          'Tatyana · HR',
          'Confirm that the appointment needs no new I-9',
          'After checking the UNC record, Tatyana confirms that the existing I-9 covers Maya’s continuous employment.',
          f
        );
      },
      async (item) => {
        await hr
          .getByRole('menuitem', {
            name: 'Record invitation sent',
            exact: true
          })
          .waitFor();
        await r.capture(
          hr,
          'Tatyana · HR',
          'Open Maya’s I-9 stage menu',
          'Tatyana clicks Needs review in the I-9 stage column of Maya’s row. She chooses Confirm existing I-9 to open the confirmation dialog.',
          item
        );
      }
    );
    await job.getByText('Existing I-9 confirmed', { exact: true }).waitFor();
    const completionCell = job.getByRole('cell', {
      name: 'Hired',
      exact: true
    });
    assert.equal(await completionCell.evaluate((el) => el.cellIndex), 7);
    assert.equal(
      await job.getByText('Cleared to Work', { exact: true }).count(),
      0
    );
    await job
      .getByRole('textbox', { name: /Position number for/ })
      .fill('000742');
    await button(completionCell, 'Hired').click();
    const review = job.getByRole('dialog');
    await review.getByText(/This row has unsaved payroll edits/).waitFor();
    await checkHireReview(review, {
      stage: 'Existing I-9 confirmed',
      verified: true
    });
    await button(review, 'Cancel').click();
    await button(hr, 'Save 1 appointment').click();
    await hr.getByText('Saved 1 of 1 appointments.').waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Complete hiring for the appointment',
      'With Maya’s existing I-9 confirmed, Tatyana selects Hired in the Mark Complete column beside ePAR.',
      button(completionCell, 'Hired')
    );
    await student.reload();
    await r.capture(
      student,
      'Maya · returning student',
      'See the existing I-9 recognized',
      'After HR checks Maya’s existing record, My TA offers shows that her I-9 is complete for this term. Her appointment is waiting for HR’s hiring confirmation.',
      card.getByText(
        'Your I-9 is complete for this term. HR will confirm hiring for this appointment.'
      )
    );
    await action(hr, id, 'Complete paid hiring', async (f) => {
      await checkHireReview(f, {
        stage: 'Existing I-9 confirmed',
        verified: true,
        position: '000742'
      });
      await r.capture(
        hr,
        'Tatyana · HR',
        'Review a hire with a missing ePAR',
        'Tatyana sees Maya’s verified I-9 and saved position number. The missing ePAR is highlighted in red. She can return to the table to enter it or select Confirm Student Hired.',
        f
      );
    });
    await student.reload();
    await state(student, id, 'Hiring Completed');
    await r.capture(
      student,
      'Maya · returning student',
      'Read the returning hire confirmation',
      'Maya sees the official hiring confirmation for COMP 211 and her original acceptance receipt.',
      card
    );
  }
);

story(
  '36-hr-queue-filters',
  'Filter the HR appointment queue by instructor, course, or hiring status',
  async (r, browser) => {
    const lead = await actor(browser, 'Cece', adminPath);
    const hr = await actor(browser, 'Tatyana', hrPath);
    const ids = {};
    for (const [name, number] of [
      ['Maya', '211'],
      ['Blair', '210'],
      ['Pat', '301']
    ]) {
      ids[name] = await issued(lead, number, name, paidUTA);
      const student = await actor(browser, name, offersPath);
      await action(student, ids[name], 'Accept');
    }
    await hr.reload();
    await action(hr, ids.Blair, 'Initiate I-9');
    await hireWithExistingI9(hr, ids.Pat);
    const table = hr.getByRole('table', { name: 'HR appointment queue' });
    const rows = table.locator('tbody.placement-row');
    for (const [field, param, value, chip, student, heading, caption] of [
      [
        'Assigned instructor',
        'instructor',
        'cole@example.edu',
        'Cole Instructor',
        'Maya',
        'Filter by assigned instructor',
        'Tatyana selects Cole Instructor. Maya’s COMP 211 appointment appears because Cole teaches a section of that course.'
      ],
      [
        'Course',
        'course',
        'COMP 210',
        'COMP 210',
        'Blair',
        'Filter by course',
        'After clearing the instructor filter, Tatyana selects COMP 210. Blair’s appointment is the only matching course row.'
      ],
      [
        'Hiring status',
        'status',
        'Hiring Completed',
        'Hiring Completed',
        'Pat',
        'Filter by hiring status',
        'After clearing the course filter, Tatyana selects Hiring Completed. Pat’s COMP 301 hire appears with the completed payroll workflow.'
      ]
    ]) {
      const filters = await appointmentFilters(hr);
      await filters.getByLabel(field, { exact: true }).selectOption(value);
      await button(filters, 'Apply filters').click();
      await hr.waitForURL((url) => url.searchParams.get(param) === value);
      await placement(hr, ids[student]).waitFor();
      await rows
        .filter({ hasNotText: names[student] })
        .first()
        .waitFor({ state: 'detached' });
      assert.equal(await rows.count(), 1);
      await r.capture(hr, 'Tatyana · HR', heading, caption, table);
      await button(hr, 'Remove ' + chip + ' filter').click();
      await hr.waitForURL((url) => !url.searchParams.has(param));
      await rows.nth(2).waitFor();
    }
    // Exercise date reuse across two HR sessions without adding guide pages.
    await action(hr, ids.Blair, 'Update I-9 dates', async (form) => {
      await form.getByLabel('First paid workday').fill('2027-01-11');
    });
    const colleague = await actor(browser, 'Ashleigh', hrPath);
    const maya = await state(colleague, ids.Maya, 'Student Accepted');
    await chooseMenuItem(
      maya.getByRole('button', { name: /^I-9 actions for/ }),
      'Record invitation sent'
    );
    const invitation = maya.getByRole('dialog');
    await invitation.locator('input[name="firstWork"]:enabled').waitFor();
    assert.equal(
      await invitation.getByLabel('First paid workday').inputValue(),
      '2027-01-11'
    );
    assert.equal(
      await invitation
        .getByLabel('Section 2 deadline', { exact: true })
        .inputValue(),
      '2027-01-14'
    );
    await button(invitation, 'Cancel').click();
    await action(hr, ids.Blair, 'Update I-9 dates', async (form) => {
      await form
        .getByLabel('Section 2 deadline', { exact: true })
        .fill('2027-01-15');
    });
    await action(colleague, ids.Maya, 'Initiate I-9', async (form) => {
      const workday = form.getByLabel('First paid workday');
      const deadline = form.getByLabel('Section 2 deadline', { exact: true });
      assert.equal(await workday.inputValue(), '2027-01-11');
      assert.equal(await deadline.inputValue(), '2027-01-15');
      await workday.fill('');
      assert.equal(await deadline.inputValue(), '');
      await workday.fill('2027-02-26');
      assert.equal(await deadline.inputValue(), '2027-03-03');
    });
    assert.deepEqual((await api(colleague, 'hr/27S/i9-date-defaults')).data, {
      first_work_on: '2027-02-26',
      section2_due_on: null
    });
    await action(hr, ids.Blair, 'Record Section 1 signed', async (form) => {
      assert.equal(
        await form.getByLabel('First paid workday').inputValue(),
        '2027-01-11'
      );
      assert.equal(
        await form
          .getByLabel('Section 2 deadline', { exact: true })
          .inputValue(),
        '2027-01-15'
      );
      const confirmed = form.getByRole('checkbox');
      assert.ok(await confirmed.isChecked());
      await confirmed.uncheck();
      assert.ok(
        await button(form, 'Confirm Record Section 1 signed').isDisabled()
      );
      await confirmed.check();
    });
    await action(hr, ids.Blair, 'Update I-9 dates', async (form) => {
      const deadline = form.getByLabel('Section 2 deadline', { exact: true });
      await deadline.fill('');
      await deadline.blur();
      assert.equal(await deadline.inputValue(), '2027-01-14');
    });
    assert.deepEqual((await api(hr, 'hr/27S/i9-date-defaults')).data, {
      first_work_on: '2027-01-11',
      section2_due_on: null
    });
  }
);

story(
  '37-unanswered-offer',
  'Let a student offer expire without responding',
  async (r, browser) => {
    const { student, id } = await openUTA(browser);
    const open = await state(student, id, 'Offer Open');
    await open.getByText(/Dec 11, 2026.*11:59/).waitFor();
    await r.capture(
      student,
      'Maya · student',
      'Leave an offer unanswered',
      'Maya reads the December 11 deadline and leaves the offer open. She takes no action before the deadline passes.',
      open
    );
    await clock('2026-12-12T15:00:00Z');
    await student.clock.setFixedTime(new Date('2026-12-12T15:00:00Z'));
    await student.goto('/');
    const profile = student.getByRole('link', { name: 'View your profile' });
    await profile.waitFor();
    assert.equal(await student.getByLabel('TA offer notification').count(), 0);
    await profile.click();
    const summary = student.getByLabel('My TA offers');
    await summary
      .getByText('0 awaiting your response · 1 historical offer')
      .waitFor();
    await r.capture(
      student,
      'Maya · student',
      'Find the unanswered offer in your profile',
      'The next morning Maya’s profile lists one historical offer and zero awaiting a response. She selects View TA offers.',
      summary
    );
    await summary.getByRole('link', { name: 'View TA offers' }).click();
    const expired = await state(student, id, 'Offer Expired');
    await expired
      .getByText(
        'The acceptance deadline has passed. If you are still interested, contact your instructor.'
      )
      .waitFor();
    assert.equal(await button(expired, 'Decline offer').count(), 0);
    assert.equal((await ownOffer(student, id)).receipts.length, 0);
    await r.capture(
      student,
      'Maya · student',
      'Read the expired offer',
      'The offer is marked Offer Expired. If Maya is still interested, she can use the assigned instructor’s email on the appointment.',
      expired
    );
  }
);

story(
  '38-bulk-existing-i9',
  'Confirm existing I-9 records for several returning students',
  async (r, browser) => {
    const lead = await actor(browser, 'Cece', adminPath);
    const maya = await actor(browser, 'Maya', offersPath);
    const blair = await actor(browser, 'Blair', offersPath);
    const quinn = await actor(browser, 'Quinn', offersPath);
    const jobs = [];
    for (const [student, name, number] of [
      [maya, 'Maya', '211'],
      [maya, 'Maya', '210'],
      [blair, 'Blair', '211'],
      [quinn, 'Quinn', '211']
    ]) {
      const id = await issued(lead, number, name, halfUTA);
      await student.reload();
      await action(student, id, 'Accept');
      jobs.push(id);
    }
    const [maya211, maya210, blair211, quinn211] = jobs;
    const hr = await actor(browser, 'Tatyana', hrPath);
    await action(hr, quinn211, 'Initiate I-9');
    const filters = await appointmentFilters(hr);
    await filters
      .getByLabel('Course', { exact: true })
      .selectOption('COMP 211');
    await button(filters, 'Apply filters').click();
    const table = hr.getByRole('table', { name: 'HR appointment queue' });
    const selectPage = table.getByRole('checkbox', {
      name: 'Select appointments on this page'
    });
    await hr.getByRole('status').filter({ hasText: '3 of 4' }).waitFor();
    await selectPage.check();
    const confirmSelection = button(hr, 'Confirm existing I-9');
    await r.capture(
      hr,
      'Tatyana · HR',
      'Select the returning students’ appointments',
      'Tatyana selects the three COMP 211 rows. Maya and Blair need review. Quinn already has an invitation. Tatyana chooses Confirm existing I-9.',
      confirmSelection
    );
    await confirmSelection.click();
    const preview = hr.getByRole('dialog', { name: 'Confirm existing I-9' });
    assert.match(
      (await preview.innerText()).replace(/\s+/g, ' '),
      /for 2 students.*3 covered paid appointments/
    );
    await preview.getByText(/1 student will be skipped/).waitFor();
    const students = preview.getByRole('list', { name: 'Students to confirm' });
    assert.equal(await students.getByRole('listitem').count(), 2);
    for (const name of ['Maya', 'Blair']) {
      await students.getByText(names[name] + ' · PID ' + pid(name)).waitFor();
    }
    await button(preview, 'Cancel').click();
    await button(
      placement(hr, maya211),
      'I-9 actions for Maya Student · Needs review'
    ).waitFor();
    await confirmSelection.click();
    const confirmation = preview.getByRole('checkbox');
    const submit = button(preview, 'Confirm existing I-9');
    assert.ok(await confirmation.isChecked());
    await confirmation.uncheck();
    assert.ok(await submit.isDisabled());
    await confirmation.check();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Review the existing I-9 records in bulk',
      'After verifying Maya’s and Blair’s records in UNC’s I-9 system, Tatyana checks their names and PIDs. Three paid appointments are covered, including Maya’s other course. Quinn will be skipped.',
      preview
    );
    await submit.click();
    await hr
      .getByText('Confirmed existing I-9 records for 2 students.')
      .waitFor();
    await button(hr, 'Remove COMP 211 filter').click();
    for (const id of [maya211, maya210, blair211]) {
      const row = await state(hr, id, 'Student Accepted');
      await row.getByText('Existing I-9 confirmed', { exact: true }).waitFor();
    }
    await button(
      placement(hr, quinn211),
      'I-9 actions for Quinn Student · Invitation sent'
    ).waitFor();
    await r.capture(
      hr,
      'Tatyana · HR',
      'Verify the students’ covered appointments',
      'After clearing the course filter, Tatyana sees Existing I-9 confirmed on all three covered appointments. Quinn is still awaiting Section 1. HR can complete hiring separately for each verified appointment.',
      table
    );
    await selectPage.check();
    await confirmSelection.click();
    assert.ok(await submit.isDisabled());
    await preview.getByText(/3 students will be skipped/).waitFor();
    await button(preview, 'Cancel').click();
  }
);

story(
  '39-release-term-drafts',
  'Release all draft assignments for the selected term',
  async (r, browser) => {
    const lead = await actor(browser, 'Cece', adminPath);
    const maya = await draft(lead, '211', 'Maya', paidUTA);
    const blair = await draft(lead, '210', 'Blair', halfUTA);
    const mayaPage = await actor(browser, 'Maya', offersPath);
    const blairPage = await actor(browser, 'Blair', offersPath);
    assert.equal((await api(mayaPage, 'offers/mine')).data.length, 0);
    await button(lead, 'Actions').click();
    const menu = lead.getByRole('menuitem', {
      name: 'Release all Drafts to Open'
    });
    await menu.hover();
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Open the term-wide release action',
      'With Spring 2027 selected, Cece opens Actions and chooses Release all Drafts to Open. This applies across courses in the selected term.',
      menu
    );
    await menu.click();
    const dialog = lead.getByRole('dialog', {
      name: 'Release all Drafts to Open'
    });
    await dialog.getByText('2 draft assignments', { exact: true }).waitFor();
    await dialog.getByText('Spring 2027', { exact: true }).waitFor();
    await button(dialog, 'Cancel').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await lead.getByText(/^Released .*offers? for/).count(), 0);
    await state(lead, blair, 'Draft');
    assert.equal((await api(blairPage, 'offers/mine')).data.length, 0);
    await button(lead, 'Actions').click();
    await menu.click();
    const deadline = dialog.getByLabel('Respond through (Eastern)');
    assert.ok(await deadline.inputValue());
    const courseDrafts = (await api(lead, 'admin/course/1')).data
      .workflow_assignments;
    const current = courseDrafts.find((row) => row.id === maya);
    const edit = await api(lead, 'assignment/' + maya + '/draft', 'PATCH', {
      command_key: randomUUID(),
      revision: current.revision,
      level_id: current.terms.level_id
    });
    assert.equal(edit.code, 200);
    await button(dialog, 'Release offers').click();
    await dialog
      .getByRole('alert')
      .filter({ hasText: /draft assignments changed/ })
      .waitFor();
    assert.equal((await api(mayaPage, 'offers/mine')).data.length, 0);
    await deadline.fill('2026-12-18T23:59');
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Confirm the term and response deadline',
      'Cece reviews two draft assignments in Spring 2027, sets a shared Eastern deadline, and chooses Release offers. Each student will be able to accept or decline their offer.',
      dialog
    );
    await button(dialog, 'Release offers').click();
    await lead.getByText('Released 2 offers for Spring 2027.').waitFor();
    await state(lead, blair, 'Offer Open');
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Verify the release in the open course',
      'Blair’s appointment in the expanded COMP 210 pane now shows Offer Open. Maya’s COMP 211 offer opened in the same release.',
      placement(lead, blair)
    );
    for (const [page, id] of [
      [mayaPage, maya],
      [blairPage, blair]
    ]) {
      await page.reload();
      await state(page, id, 'Offer Open');
      const offer = await ownOffer(page, id);
      assert.equal(
        Date.parse(offer.deadline),
        Date.parse('2026-12-19T05:00:00Z')
      );
    }
    await button(lead, 'Actions').click();
    await menu.click();
    await dialog
      .getByText('There are no draft assignments to release for Spring 2027.')
      .waitFor();
    assert.equal(await button(dialog, 'Release offers').count(), 0);
    await button(dialog, 'Cancel').click();
  }
);

story(
  '40-automatic-assignment',
  'Preview automatic assignments and confirm the private drafts',
  async (r, browser) => {
    const maya = await applyUTA(browser, 'Maya');
    const ina = await actor(browser, 'Ina', '/hiring/1/preferences');
    await preferUTA(ina, 'Maya', { level: halfUTA });
    const lead = await actor(browser, 'Cece', adminPath);
    const pane = await course(lead, '211');
    const menuItem = lead.getByRole('menuitem', {
      name: 'Automatic Assignment'
    });
    await button(lead, 'Actions').click();
    await menuItem.hover();
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Open Automatic Assignment',
      'In Spring 2027 Hiring, Cece opens Actions and chooses Automatic Assignment to check which preferred applicants fit the remaining coverage.',
      menuItem
    );
    await menuItem.click();
    const dialog = lead.getByRole('dialog');
    const table = dialog.getByRole('table', {
      name: 'Automatic assignment selections'
    });
    await table
      .getByRole('row')
      .filter({ hasText: 'Maya Student' })
      .getByText(halfUTA, { exact: true })
      .waitFor();
    await table
      .getByRole('row')
      .filter({ hasText: 'Reese Reader' })
      .getByText(paidUTA, { exact: true })
      .waitFor();
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Preview preferred applicants within coverage',
      'Cece reviews Maya’s five-hour COMP 211 placement and Reese’s ten-hour COMP 590 placement. The preview shows the requested hiring level for each course.',
      dialog
    );
    await button(dialog, 'Cancel').click();
    assert.equal((await api(lead, 'admin/27S/release-drafts')).data.count, 0);
    await button(lead, 'Actions').click();
    await menuItem.click();
    await button(dialog, 'Create drafts').click();
    await dialog
      .getByText('2 draft assignments created across 2 courses')
      .waitFor();
    await table.getByText('Maya Student').waitFor();
    await r.capture(
      lead,
      'Cece · hiring coordinator',
      'Read the saved automatic assignments',
      'After choosing Create drafts, Cece sees the two placements that were saved. She can inspect each course and release its offer when ready.',
      dialog
    );
    await button(dialog, 'Close').click();
    await pane
      .locator('tbody.placement-row')
      .filter({ hasText: 'Maya Student' })
      .getByText('Draft', { exact: true })
      .waitFor();
    assert.deepEqual((await api(maya, 'offers/mine')).data, []);
    await button(lead, 'Actions').click();
    await menuItem.click();
    await dialog.getByText(/No draft assignments are available/).waitFor();
    assert.equal(await button(dialog, 'Create drafts').count(), 0);
    assert.equal((await api(lead, 'admin/27S/release-drafts')).data.count, 2);
  }
);

test('Hiring remembers the selected term and opens its deadline editor', async () => {
  await resetFixture();
  const page = await actor(browser, 'Cece', adminPath + '&view=staff');
  try {
    const term = page.getByRole('combobox', { name: 'Select Term' });
    await term.click();
    await page.getByRole('option', { name: 'Fall 2026' }).click();
    await page.waitForURL((url) => url.searchParams.get('term') === '26F');
    assert.equal(new URL(page.url()).searchParams.get('view'), 'staff');
    await page.goBack();
    await page.getByText('Spring 2027 Hiring', { exact: true }).waitFor();
    await page.goForward();
    await page.getByText('Fall 2026 Hiring', { exact: true }).waitFor();
    await page.reload();
    await page.getByText('Fall 2026 Hiring', { exact: true }).waitFor();
    await button(page, 'Actions').click();
    const editTerm = page.getByRole('menuitem', {
      name: 'Edit Term Deadlines'
    });
    assert.equal(
      await page
        .getByRole('menuitem', { name: 'Release all Drafts to Open' })
        .count(),
      0
    );
    assert.equal(
      await editTerm.getAttribute('href'),
      '/academics/term/edit/26F?from=hiring'
    );
    await editTerm.click();
    await page.waitForURL('**/academics/term/edit/26F?*');
    await page.getByText('Legacy hiring', { exact: true }).waitFor();
    await button(page, 'Cancel').click();
    await page.waitForURL('**/hiring/admin?term=26F');
    await term.click();
    await page.getByRole('option', { name: 'Spring 2027' }).click();
    await button(page, 'Actions').click();
    await editTerm.click();
    await page
      .getByLabel('Default offer deadline (Eastern)')
      .fill('2026-12-15T23:59');
    await button(page, 'Save').click();
    await page.waitForURL('**/hiring/admin?term=27S');
    const settings = await api(page, '/api/academics/term/27S');
    assert.equal(
      Date.parse(settings.data.hiring_deadline),
      Date.parse('2026-12-16T05:00:00Z')
    );
    await button(page, 'Actions').click();
    await page.getByRole('menuitem', { name: 'Edit Hiring Levels' }).click();
    const panel = page.getByRole('tabpanel');
    await panel.getByRole('link', { name: creditUTA, exact: true }).waitFor();
    const titles = await panel
      .locator('tbody tr td:first-child')
      .allInnerTexts();
    assert.deepEqual(
      titles.slice(0, 4).map((t) => t.trim()),
      [creditUTA, halfUTA, paidUTA, '15h UTA']
    );
    const types = (
      await panel.locator('tbody tr td:nth-child(2)').allInnerTexts()
    ).map((t) => t.trim());
    assert.deepEqual([...new Set(types)], ['UG', 'MS', 'PhD']);
    await page.getByRole('tab', { name: 'Inactive' }).click();
    await panel.getByRole('link', { name: 'Former MS TA' }).waitFor();
    assert.equal(
      await panel.getByRole('link', { name: paidUTA, exact: true }).count(),
      0
    );
  } finally {
    await page.context().close();
  }
});

test('HR can share a filtered appointments page and restore it from browser history', async () => {
  await resetFixture();
  try {
    const lead = await actor(browser, 'Cece', adminPath);
    const students = [
      'Maya',
      'Blair',
      'Pat',
      'Quinn',
      'Lee',
      'Jo',
      'Devin',
      'Robin',
      'Zoe'
    ];
    const level = (await api(lead, 'level')).data.find(
      (l) => l.title === halfUTA && l.is_active
    );
    for (const name of students) {
      const { data: student } = await api(
        lead,
        'admin/student/' + pid(name) + '/identity'
      );
      for (const site of [1, 2, 3]) {
        const draft = await api(lead, 'assignment', 'POST', {
          term_id: '27S',
          user_id: student.id,
          course_site_id: site,
          level_id: level.id,
          command_key: randomUUID()
        });
        assert.equal(draft.code, 200);
      }
    }
    const release = 'admin/27S/release-drafts';
    const { data: preview } = await api(lead, release);
    const opened = await api(lead, release, 'POST', {
      draft_signature: preview.draft_signature,
      deadline: preview.default_deadline,
      command_key: randomUUID()
    });
    assert.equal(opened.data.released_count, 27);
    for (const name of students) {
      const student = await actor(browser, name, offersPath);
      for (const offer of (await api(student, 'offers/mine')).data) {
        const accepted = await api(
          student,
          'offers/' + offer.offer_id + '/decision',
          'PUT',
          {
            decision: 'Accept',
            revision: offer.revision,
            command_key: randomUUID()
          }
        );
        assert.equal(accepted.code, 200);
      }
      await student.context().close();
    }
    const hr = await actor(browser, 'Tatyana', hrPath);
    const filters = await appointmentFilters(hr);
    await filters.getByLabel('Hiring status').selectOption('');
    await filters.getByLabel('I-9 stage').selectOption('Needs review');
    await filters
      .getByLabel('Assigned instructor')
      .selectOption('ina@example.edu');
    await filters.getByLabel('Appointment type').selectOption('all');
    await filters.getByLabel('Missing position number or ePAR').check();
    await button(filters, 'Apply filters').click();
    await hr.getByRole('searchbox', { name: 'Search' }).fill('COMP');
    await hr.waitForURL((url) => url.searchParams.get('search') === 'COMP');
    await button(hr, 'Next page').click();
    await hr.waitForURL((url) => url.searchParams.get('page') === '2');
    const bookmark = new URL(hr.url());
    assert.deepEqual(Object.fromEntries(bookmark.searchParams), {
      term: '27S',
      status: 'all',
      stage: 'Needs review',
      instructor: 'ina@example.edu',
      scope: 'all',
      missing: 'true',
      search: 'COMP',
      page: '2'
    });
    const expected = (
      await api(hr, 'summary/27S?scope=all&page=1&page_size=25')
    ).data.items;
    assert.equal(expected.length, 2);
    async function assertSecondPage(page) {
      await placement(page, expected[0].id).waitFor();
      await page
        .locator('tbody.placement-row')
        .nth(expected.length)
        .waitFor({ state: 'detached' });
      const ids = await page
        .locator('tbody.placement-row')
        .evaluateAll((rows) => rows.map((row) => Number(row.dataset.id)));
      assert.deepEqual(
        ids,
        expected.map((row) => row.id)
      );
      assert.equal(
        await page.getByRole('searchbox', { name: 'Search' }).inputValue(),
        'COMP'
      );
    }
    await assertSecondPage(hr);
    const colleague = await actor(
      browser,
      'Ashleigh',
      bookmark.pathname + bookmark.search
    );
    await assertSecondPage(colleague);
    await button(colleague, 'Remove Needs review filter').waitFor();
    await hr.reload();
    await assertSecondPage(hr);
    const canceled = await appointmentFilters(hr);
    await canceled
      .getByLabel('Course', { exact: true })
      .selectOption('COMP 211');
    await button(canceled, 'Cancel').click();
    assert.equal(hr.url(), bookmark.href);
    await hr.getByRole('combobox', { name: /Items per page/ }).press('Enter');
    await hr.getByRole('option', { name: '50', exact: true }).click();
    await hr.waitForURL(
      (url) =>
        url.searchParams.get('page_size') === '50' &&
        !url.searchParams.has('page')
    );
    await hr.locator('tbody.placement-row').nth(26).waitFor();
    await hr.goBack();
    await hr.waitForURL(bookmark.href);
    await assertSecondPage(hr);
    await hr.goForward();
    await hr.waitForURL((url) => url.searchParams.get('page_size') === '50');
    await hr.locator('tbody.placement-row').nth(26).waitFor();
    const reader = await actor(
      browser,
      'Reese',
      bookmark.pathname + bookmark.search
    );
    await assertSecondPage(reader);
    assert.equal(await button(reader, 'Remove Needs review filter').count(), 0);
    // Legacy terms require the summary grant. Reese can view both semesters.
    await reader.getByRole('combobox', { name: 'Select Term' }).click();
    await reader.getByRole('option', { name: 'Fall 2026' }).click();
    await reader.waitForURL((url) => url.search === '?term=26F');
    await reader.getByText('Fall 2026 Onboarding', { exact: true }).waitFor();
    await reader.goBack();
    await reader.waitForURL(bookmark.href);
    await assertSecondPage(reader);
    const outOfRange = new URL(bookmark);
    outOfRange.searchParams.set('page', '99');
    await colleague.goto(outOfRange.href);
    await colleague.waitForURL((url) => url.searchParams.get('page') === '2');
    await assertSecondPage(colleague);
  } finally {
    await Promise.all(browser.contexts().map((context) => context.close()));
  }
});

test('Saving a draft keeps a lower course pane mounted and in view', async () => {
  await resetFixture();
  const page = await actor(browser, 'Cece', adminPath);
  try {
    await page.setViewportSize({ width: 1100, height: 400 });
    const pane = page.locator('hiring-workspace');
    const scrollPosition = () =>
      pane.evaluate((el) => {
        let offset = window.scrollY;
        for (let parent = el; parent; parent = parent.parentElement)
          offset = Math.max(offset, parent.scrollTop);
        return offset;
      });
    let priorPane;
    let position;
    let refresh;
    await draft(page, '590', 'Maya', paidUTA, {
      beforeSave: async () => {
        priorPane = await pane.elementHandle();
        position = await scrollPosition();
        assert.ok(
          position > 100,
          'The coordinator has scrolled down to this course'
        );
        refresh = page.waitForResponse(
          (r) => new URL(r.url()).pathname === '/api/hiring/admin/27S'
        );
      }
    });
    await refresh;
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        )
    );
    assert.ok(
      await priorPane.evaluate((el) => el.isConnected),
      'The original pane must remain mounted'
    );
    assert.ok(
      Math.abs((await scrollPosition()) - position) < 32,
      'Saving must preserve the coordinator’s scroll position'
    );
  } finally {
    await page.context().close();
  }
});

test('Student application save errors preserve answers and explain how to retry', async () => {
  await resetFixture();
  const endpoint = '**/api/applications/ta';
  try {
    const page = await applyUTA(browser, 'Maya', {
      beforeSubmit: async (page, form) => {
        const hours = form.locator('input[name="academic_hours"]');
        const submit = button(form, 'Submit Application');
        const alert = form.getByRole('alert');
        await hours.fill('');
        await submit.click();
        await alert.getByText('Check your answers to save').waitFor();
        assert.match(await alert.innerText(), /Academic Hours/);
        await hours.fill('12.5');

        // Forward one malformed field to the real API to exercise FastAPI's 422.
        await page.route(
          endpoint,
          (route) =>
            route.continue({
              postData: JSON.stringify({
                ...route.request().postDataJSON(),
                academic_hours: 'invalid-hours-fixture'
              })
            }),
          { times: 1 }
        );
        await submit.click();
        await alert.getByText('HTTP 422').waitFor();
        await alert.getByRole('link', { name: 'Academic Hours' }).click();
        assert.equal(
          await hours.evaluate((el) => el === document.activeElement),
          true
        );
        assert.match(
          await alert.innerText(),
          /Enter a number for Academic Hours/
        );
        assert.doesNotMatch(
          await alert.innerText(),
          /invalid-hours-fixture|VPN/
        );
        assert.equal(await hours.inputValue(), '12.5');
      }
    });

    const open = '2026-12-01T15:00:00Z';
    await clock(open);
    await page.clock.setFixedTime(new Date(open));
    await page.reload();
    const form = page.locator('app-application-form form');
    const save = button(form, 'Save Changes');
    const alert = form.getByRole('alert');
    const answer = form.locator('textarea[name="extracurriculars"]');
    await answer.fill('An unsaved tutoring schedule.');
    for (const [response, expected] of [
      [
        {
          status: 403,
          contentType: 'text/html',
          body: '<h1>Gateway fixture</h1>'
        },
        'Your save request was blocked'
      ],
      [
        {
          status: 403,
          headers: { 'X-CSXL-Permission-Denied': 'true' },
          json: { message: 'This account cannot edit this application.' }
        },
        'This account cannot edit this application.'
      ],
      [
        { status: 403, json: { detail: 'The application window has closed.' } },
        'The application window has closed.'
      ],
      [
        { status: 401, json: { detail: 'Unauthorized' } },
        'Sign in in a new tab'
      ],
      [
        {
          status: 500,
          json: {
            message: 'The application service is temporarily unavailable.'
          }
        },
        'The application service is temporarily unavailable.'
      ]
    ]) {
      await page.route(endpoint, (route) => route.fulfill(response), {
        times: 1
      });
      await save.click();
      await alert.getByText(expected, { exact: false }).waitFor();
      assert.match(
        await alert.innerText(),
        new RegExp('HTTP ' + response.status)
      );
      if (expected !== 'Your save request was blocked')
        assert.doesNotMatch(await alert.innerText(), /VPN/);
      assert.equal(await page.getByRole('dialog').count(), 0);
      assert.equal(await answer.inputValue(), 'An unsaved tutoring schedule.');
    }
    await page.route(endpoint, (route) => route.abort('failed'), { times: 1 });
    await save.click();
    await alert.getByText('Connection to CSXL interrupted').waitFor();
    await save.click();
    await form.getByText('Changes saved.', { exact: true }).waitFor();
    assert.equal(await alert.count(), 0);
    await page.reload();
    assert.equal(await answer.inputValue(), 'An unsaved tutoring schedule.');
  } finally {
    await Promise.all(browser.contexts().map((context) => context.close()));
  }
});

test('An application load can be retried without showing an empty form or editing the other application type', async () => {
  await resetFixture();
  const page = await applyUTA(browser, 'Maya');
  try {
    const day = '2026-12-01T15:00:00Z';
    await clock(day);
    await page.clock.setFixedTime(new Date(day));
    const lookup = '**/api/applications/ta/user/27S';
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(
      lookup,
      async (route) => {
        await pending;
        await route.fulfill({
          status: 503,
          json: { detail: 'Temporary fixture failure' }
        });
      },
      { times: 1 }
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page
      .getByText('Loading your application…', { exact: true })
      .waitFor();
    assert.equal(await page.locator('app-application-form form').count(), 0);
    release();
    await page
      .getByText('Your application couldn’t load', { exact: true })
      .waitFor();
    assert.equal(
      await page.getByRole('button', { name: 'Submit Application' }).count(),
      0
    );
    await button(page, 'Try again').click();
    await button(page, 'Save Changes').waitFor();
    assert.equal(
      await page
        .getByRole('spinbutton', { name: 'Academic Hours' })
        .inputValue(),
      '12.5'
    );
    await page.goto('/apply/27S/gta');
    const link = page.getByRole('link', { name: 'Open my UTA application' });
    await link.waitFor();
    assert.equal(await page.locator('app-application-form form').count(), 0);
    await link.click();
    await button(page, 'Save Changes').waitFor();
    assert.match(page.url(), /\/new_uta$/);
  } finally {
    await page.context().close();
  }
});

test('GTA applicants can rank, decline courses, and correct a video link without blocking historical answers', async () => {
  await resetFixture();
  const day = '2026-12-01T15:00:00Z';
  await clock(day);
  const page = await actor(browser, 'Dana', '/apply/27S/gta', { at: day });
  try {
    const form = page.locator('app-application-form form');
    await form
      .getByRole('combobox', { name: 'Which program are you enrolled in?' })
      .click();
    await page.getByRole('option', { name: 'PhD', exact: true }).click();
    const advisor = form.getByRole('textbox', { name: 'Graduate Advisor' });
    await advisor.fill('Not assigned yet');
    await form
      .getByRole('textbox', { name: 'Prior TA/LA Experience?' })
      .fill('No prior experience');
    const video = form.getByRole('textbox', {
      name: 'Introductory Video for TAship Eligibility'
    });
    await video.fill('an incomplete URL');
    await button(form, 'Submit Application').click();
    const alert = form.getByRole('alert');
    await alert
      .getByRole('link', { name: 'Introductory Video for TAship Eligibility' })
      .click();
    assert.equal(
      await video.evaluate((el) => el === document.activeElement),
      true
    );
    assert.match(
      await video.getAttribute('aria-describedby'),
      /answer-intro_video_url-error/
    );
    await video.fill('https://youtu.be/abcdefghijk');
    await form.getByRole('checkbox', { name: 'No applicable courses' }).check();
    assert.equal(await alert.count(), 0);
    await button(form, 'Submit Application').click();
    await form.getByText('Application submitted.', { exact: true }).waitFor();
    const picker = form.getByRole('combobox', {
      name: 'Possible Course Matches'
    });
    await picker.fill('426');
    const result = page.getByRole('option', { name: /COMP 426-001/ });
    await result.waitFor();
    assert.equal(
      await page.getByRole('option', { name: /COMP 211/ }).count(),
      0
    );
    await result.click();
    await picker.fill('211-001');
    await page.getByRole('option', { name: /COMP 211-001/ }).click();
    await button(form, 'Move up COMP 211-001').click();
    assert.match(
      await form
        .getByRole('list', { name: 'Possible Course Matches' })
        .getByRole('listitem')
        .first()
        .innerText(),
      /COMP 211-001/
    );
    await form.getByText('Unsaved changes', { exact: true }).waitFor();
    await button(form, 'Save Changes').click();
    await form.getByText('Changes saved.', { exact: true }).waitFor();
    await page.reload();
    await button(form, 'Save Changes').waitFor();
    await picker.fill('COMP211-001');
    await page
      .getByRole('option', { name: 'Matching sections are already ranked' })
      .waitFor();
    await page.keyboard.press('Escape');
    const existing = (await api(page, '/api/applications/ta/user/27S')).data;
    assert.deepEqual(
      existing.preferred_sections.map((s) => s.course_number),
      ['211', '426']
    );
    const historical = await api(page, '/api/applications/ta', 'PUT', {
      ...existing,
      intro_video_url: 'Legacy video reference'
    });
    assert.equal(historical.code, 200);
    await page.reload();
    await button(form, 'Save Changes').waitFor();
    await advisor.fill('A newly assigned advisor');
    await button(form, 'Save Changes').click();
    await form.getByText('Changes saved.', { exact: true }).waitFor();
    assert.equal(
      (await api(page, '/api/applications/ta/user/27S')).data.intro_video_url,
      'Legacy video reference'
    );
  } finally {
    await page.context().close();
  }
});

test('First-time UTA and GTA applications submit on the first attempt and show only issued offers for their term', async () => {
  await resetFixture();
  const lookup = '/api/applications/ta/user/27S',
    date = '2026-12-01T15:00:00Z';
  const post = (p) =>
    p.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        new URL(r.url()).pathname === '/api/applications/ta'
    );
  try {
    let utaCreated;
    const maya = await applyUTA(browser, 'Maya', {
      beforeSubmit: async (page, form) => {
        assert.equal((await api(page, lookup)).data, null);
        assert.equal(
          await page.getByRole('heading', { name: 'My TA offers' }).count(),
          0
        );
        await form.getByRole('textbox', { name: 'Other Programs' }).fill('');
        utaCreated = post(page);
      }
    });
    assert.equal((await utaCreated).status(), 200);
    await clock(date);
    await maya.clock.setFixedTime(new Date(date));
    await maya.reload();
    await button(maya, 'Save Changes').waitFor();
    const uta = (await api(maya, lookup)).data;
    assert.equal(uta.type, 'new_uta');
    assert.equal(uta.academic_hours, 12.5);
    assert.equal(uta.preferred_sections.length, 1);
    const dana = await actor(browser, 'Dana', '/apply/27S/gta', { at: date });
    assert.equal((await api(dana, lookup)).data, null);
    const f = dana.locator('app-application-form form');
    await f
      .getByRole('combobox', { name: 'Which program are you enrolled in?' })
      .click();
    await dana.getByRole('option', { name: 'MS', exact: true }).click();
    await f
      .getByRole('textbox', { name: 'Graduate Advisor' })
      .fill('Not assigned yet');
    await f
      .getByRole('textbox', { name: 'Prior TA/LA Experience?' })
      .fill('No prior experience');
    await f.getByRole('checkbox', { name: 'No applicable courses' }).check();
    await f
      .getByRole('textbox', {
        name: 'Introductory Video for TAship Eligibility'
      })
      .fill('https://youtu.be/abcdefghijk');
    const gtaCreated = post(dana);
    await button(f, 'Submit Application').click();
    assert.equal((await gtaCreated).status(), 200);
    await f.getByText('Application submitted.', { exact: true }).waitFor();
    await dana.reload();
    await button(f, 'Save Changes').waitFor();
    assert.equal(
      await f
        .getByRole('checkbox', { name: 'No applicable courses' })
        .isChecked(),
      true
    );
    const gta = (await api(dana, lookup)).data;
    assert.equal(gta.type, 'gta');
    assert.equal(gta.advisor, 'Not assigned yet');
    assert.deepEqual(gta.preferred_sections, []);
    await clock('2026-12-07T15:00:00Z');
    const lead = await actor(browser, 'Cece', adminPath);
    await issued(lead, '211', 'Maya', paidUTA);
    await maya.reload();
    await maya.getByRole('heading', { name: 'My TA offers' }).waitFor();
    await maya
      .locator('hiring-student-offer')
      .getByText(/COMP 211/)
      .first()
      .waitFor();
    const response = dana.waitForResponse((r) =>
      r.url().includes('/offers/mine?term_id=27S')
    );
    await dana.reload();
    assert.deepEqual(await (await response).json(), []);
    assert.equal(
      await dana.getByRole('heading', { name: 'My TA offers' }).count(),
      0
    );
    await dana.goto(offersPath);
    await dana
      .getByText('You have no issued TA offers.', { exact: true })
      .waitFor();
  } finally {
    await Promise.all(browser.contexts().map((context) => context.close()));
  }
});
