import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  actor,
  action,
  api,
  beginDecision,
  button,
  caseAction,
  checked,
  appointmentFilters,
  hireWithExistingI9,
  certifyI9,
  clock,
  course,
  courseRow,
  draft,
  issued,
  fillTerms,
  names,
  pid,
  placement,
  processLevelChange,
  rankFirst,
  state,
  adminPath,
  hrPath,
  termPath
} from './hiring-evidence.mjs';
import {
  offersPath,
  offersFromProfile,
  ownOffer,
  paidUTA,
  halfUTA,
  creditUTA,
  preferredList,
  roster
} from './hiring-journeys.mjs';

async function openJob(browser, level = paidUTA) {
  const lead = await actor(browser, 'Cece', adminPath);
  const id = await issued(lead, '211', 'Maya', level);
  const student = await actor(browser, 'Maya', offersPath);
  return { lead, id, student };
}
async function acceptedJob(browser, level = paidUTA) {
  const job = await openJob(browser, level);
  await action(job.student, job.id, 'Accept');
  const hr = await actor(browser, 'Tatyana', hrPath);
  return { ...job, hr };
}
async function expectWorkBadge(page, tabName, badgeText) {
  const badge = page
    .getByRole('tab', { name: tabName, exact: true })
    .locator('.mat-badge-content')
    .filter({ hasText: badgeText });
  await badge.waitFor();
  const gap = await badge.evaluate((circle) => {
    const label = document.createRange();
    label.selectNodeContents(circle.parentElement.firstChild);
    return (
      circle.getBoundingClientRect().left - label.getBoundingClientRect().right
    );
  });
  assert.ok(gap >= 4, `${tabName} badge is only ${gap}px from its label`);
}
async function twoGraduateOffers(browser) {
  const lead = await actor(browser, 'Montek', adminPath);
  const first = await issued(lead, '210', 'Sam', '0.5 PhD TA');
  const second = await issued(lead, '301', 'Sam', '0.5 PhD TA');
  const sam = await actor(browser, 'Sam', offersPath);
  await action(sam, first, 'Accept');
  const hr = await actor(browser, 'Tatyana', hrPath);
  return { lead, first, second, sam, hr };
}
async function giveNotice(lead, id) {
  return action(lead, id, 'Report resignation', async (f) => {
    await f.getByLabel('Notice received on').fill('2027-03-04');
    await f.getByLabel('Last working day (inclusive)').fill('2027-03-05');
    await f
      .getByLabel('Notice or confirmation reference')
      .fill('Instructor forwarded the student’s dated March 4 notice.');
  });
}
async function resignation(browser) {
  const job = await acceptedJob(browser);
  await hireWithExistingI9(job.hr, job.id);
  await clock('2027-03-08T15:00:00Z');
  await course(job.lead, '211');
  const { case_id } = await giveNotice(job.lead, job.id);
  return { ...job, caseId: case_id };
}
const payrollNote = (text) => (f) =>
  f.getByLabel('Evidence, reason or payroll outcome').fill(text);
const laterDeadline = async (f) => {
  await checked(f);
  await f.getByLabel('Respond through (Eastern)').fill('2026-12-18T23:59');
};

async function abdApplicant(browser) {
  await clock('2026-12-01T15:00:00Z');
  const dana = await actor(browser, 'Dana', '/apply/27S/gta', {
    at: '2026-12-01T15:00:00Z'
  });
  const form = dana.locator('app-application-form form');
  const field = (title) =>
    form
      .locator('application-form-field')
      .filter({ has: dana.getByText(title, { exact: true }) });
  await field('Which program are you enrolled in?')
    .getByRole('combobox')
    .click();
  await dana.getByRole('option', { name: 'PhD (ABD)', exact: true }).click();
  for (const [title, value] of Object.entries({
    'Graduate Advisor': 'Faculty Advisor',
    'Prior TA/LA Experience?': 'Two semesters as a TA.',
    'Introductory Video for TAship Eligibility':
      'https://example.edu/dana-introduction'
  }))
    await field(title).locator('textarea,input').fill(value);
  for (const section of ['COMP 211-002', 'COMP 426-001', 'COMP 590-001']) {
    await form
      .getByRole('combobox', { name: 'Possible Course Matches' })
      .click();
    await dana.getByRole('option', { name: new RegExp(section) }).click();
  }
  await button(form, 'Submit Application').click();
  await form.getByText('Application submitted.', { exact: true }).waitFor();
  await clock('2026-12-07T15:00:00Z');
  const ina = await actor(browser, 'Ina', '/hiring/6/preferences');
  const card = ina.locator('application-card').filter({ hasText: names.Dana });
  return { dana, ina, card };
}

export function registerEdgeCases(story) {
  story(
    '11-private-draft',
    'Correct or remove a private draft',
    async (r, browser) => {
      const lead = await actor(browser, 'Cece', adminPath);
      const start = (await api(lead, 'admin/27S')).data;
      assert.ok(
        start.sites.every((s) => s.total_cost === 0 && !s.assignments.length)
      );
      const id = await draft(lead, '211', 'Maya', paidUTA);
      await action(
        lead,
        id,
        'Edit Draft',
        (f) => fillTerms(f, halfUTA),
        r.actionMenu('Cece')
      );
      const row = await state(lead, id, 'Draft');
      await r.capture(
        lead,
        'Cece · hiring coordinator',
        'Correct an unissued draft',
        'Cece changes the reserved placement to five hours before release. It is visible to hiring staff and has no response deadline.',
        row
      );
      const maya = await actor(browser, 'Maya', termPath);
      const offers = maya.waitForResponse((res) =>
        res.url().includes('/offers/mine?term_id=27S')
      );
      await maya.reload();
      assert.deepEqual(await (await offers).json(), []);
      assert.equal(
        await maya.getByRole('heading', { name: 'My TA offers' }).count(),
        0
      );
      const summary = maya.waitForResponse((res) =>
        res.url().endsWith('/offers/mine/summary')
      );
      await maya.getByRole('link', { name: 'View your profile' }).click();
      assert.deepEqual(await (await summary).json(), {
        pending: 0,
        historical: 0
      });
      assert.equal(await maya.getByLabel('My TA offers').count(), 0);
      await action(
        lead,
        id,
        'Delete Draft',
        (f) =>
          r.capture(
            lead,
            'Cece · hiring coordinator',
            'Remove the draft',
            'When the placement is no longer needed, Cece confirms Delete draft. Maya has received no offer.',
            f
          ),
        r.actionMenu('Cece')
      );
      await row.waitFor({ state: 'detached' });
      assert.ok(
        (await api(lead, 'admin/27S')).data.sites.every(
          (s) => !s.assignments.length
        )
      );
      assert.equal(
        (await api(lead, 'admin/27S/finalize_commits', 'PUT')).code,
        409
      );
    }
  );

  story(
    '12-historical-term',
    'Read a roster from before individual offers',
    async (r, browser) => {
      const lead = await actor(browser, 'Cece', '/hiring/admin?term=26F');
      await lead.getByText('Fall 2026 Hiring').waitFor();
      assert.equal(
        (await api(lead, 'admin/26F')).data.sites[0].assignments[0].status,
        'Final'
      );
      const ina = await actor(browser, 'Ina', '/hiring/20/assignments');
      const table = ina.getByRole('table');
      await table.getByRole('cell', { name: 'Maya Student' }).waitFor();
      await r.capture(
        ina,
        'Ina · instructor',
        'Read the historical Fall roster',
        'Fall 2026 retains its original Final assignment and roster export. Spring’s individual-offer workflow leaves the Fall record accessible.',
        table
      );
      const csv = await api(ina, 'assignments/20/csv');
      assert.match(
        csv.data,
        /^first_name,last_name,onyen,pid,email,level_title/
      );
      assert.match(csv.data, /Maya/);
      const maya = await actor(browser, 'Maya', '/apply/26F/new_uta');
      assert.equal((await api(maya, 'offers/mine?term_id=26F')).data.length, 0);
    }
  );

  story(
    '13-stale-offer',
    'An older browser tab tries to accept changed terms',
    async (r, browser) => {
      const { lead, student, id } = await openJob(browser);
      const card = await state(student, id, 'Offer Open');
      await beginDecision(card, 'Accept');
      await action(lead, id, 'Change Hiring Level', (f) =>
        fillTerms(f, halfUTA)
      );
      await button(card, 'Confirm acceptance').click();
      const alert = card.getByRole('alert');
      await r.capture(
        student,
        'Maya · student',
        'Reload after the terms change',
        'Maya still has the ten-hour confirmation open when Cece saves five hours. CSXL asks her to review the current terms and records no response.',
        alert
      );
      assert.equal((await ownOffer(student, id)).receipts.length, 0);
      await button(card, 'Reload').click();
      await card.getByText('$1,000 per semester', { exact: true }).waitFor();
      await action(student, id, 'Accept');
      assert.equal(
        (await ownOffer(student, id)).receipts[0].terms.level,
        halfUTA
      );
    }
  );

  story(
    '14-extend-open-deadline',
    'Extend the deadline on an open offer',
    async (r, browser) => {
      const { lead, student, id } = await openJob(browser);
      const before = await ownOffer(student, id);
      await action(
        lead,
        id,
        'Extend',
        async (f) => {
          await f
            .getByLabel('Respond through (Eastern)')
            .fill('2026-12-14T23:59');
          await r.capture(
            lead,
            'Cece · hiring coordinator',
            'Extend the current offer',
            'Cece chooses Extend deadline on the open offer and sets December 14 at 11:59 p.m. Eastern.',
            f
          );
        },
        r.actionMenu('Cece')
      );
      const extended = await state(lead, id, 'Offer Open');
      await extended.getByText(/Dec 14, 2026/).waitFor();
      await r.capture(
        lead,
        'Cece · hiring coordinator',
        'Check the extended deadline',
        'The same open appointment now shows December 14. Maya can still respond after the original December 11 deadline.',
        extended
      );
      await clock('2026-12-13T15:00:00Z');
      await student.reload();
      const card = await state(student, id, 'Offer Open');
      await card.getByText(/Dec 14, 2026.*11:59/).waitFor();
      await r.capture(
        student,
        'Maya · student',
        'Answer during the extension',
        'On December 13, the same offer is still open. Maya can respond through the extended deadline.',
        card
      );
      assert.equal((await ownOffer(student, id)).offer_id, before.offer_id);
      await action(student, id, 'Accept');
    }
  );

  story(
    '15-exact-cutoff',
    'An unanswered offer reaches its cutoff',
    async (r, browser) => {
      const { student, id } = await openJob(browser);
      const card = await state(student, id, 'Offer Open');
      await r.capture(
        student,
        'Maya · student',
        'Check the deadline on the open offer',
        'Maya can respond through December 11 at 11:59 p.m. Eastern. Opening the confirmation dialog does not record a response.',
        card
      );
      await beginDecision(card, 'Accept');
      await clock('2026-12-12T05:00:00Z');
      await button(card, 'Confirm acceptance').click();
      await card.getByRole('alert').waitFor();
      await button(card, 'Reload').click();
      await state(student, id, 'Offer Expired');
      assert.equal((await ownOffer(student, id)).receipts.length, 0);
      await r.capture(
        student,
        'Maya · student',
        'See the expired offer at midnight',
        'Maya submits at the midnight Eastern cutoff after December 11. The offer expires and directs her to her instructor if she is still interested.',
        card
      );
    }
  );

  story(
    '16-withdraw-open-offer',
    'Withdraw an offer before the student responds',
    async (r, browser) => {
      const { lead, student, id } = await openJob(browser);
      await action(
        lead,
        id,
        'Withdraw',
        (f) =>
          r.capture(
            lead,
            'Cece · hiring coordinator',
            'Withdraw the published offer',
            'The course no longer needs the placement. Cece selects Withdraw offer on the open job and confirms.',
            f
          ),
        r.actionMenu('Cece')
      );
      await student.reload();
      const card = await state(student, id, 'Offer Withdrawn');
      assert.equal(
        await card
          .getByRole('button', { name: /^Accept offer to serve as a / })
          .count(),
        0
      );
      await r.capture(
        student,
        'Maya · student',
        'See the withdrawal',
        'My TA offers displays the withdrawn appointment and the instructor contact details. The decision buttons are gone.',
        card
      );
      const instructor = await actor(browser, 'Ina', '/hiring/1');
      await instructor.waitForURL('**/hiring/1/assignments');
      await instructor
        .getByRole('rowgroup', { name: 'Inactive' })
        .getByText('Offer Withdrawn')
        .waitFor();
    }
  );

  story(
    '17-reopen-declined-offer',
    'Reopen a closed offer and keep the earlier receipt',
    async (r, browser) => {
      const lead = await actor(browser, 'Cece', adminPath);
      const id = await issued(lead, '590', 'Reese', paidUTA, {
        preference: true
      });
      const reese = await actor(browser, 'Reese', offersPath);
      await action(reese, id, 'Decline');
      const before = await ownOffer(reese, id);
      const panel = await course(lead, '590');
      await button(panel, names.Reese).waitFor();
      await action(
        lead,
        id,
        'Reopen',
        async (f) => {
          await laterDeadline(f);
          await r.capture(
            lead,
            'Cece · hiring coordinator',
            'Reopen the available placement',
            'Cece confirms the course still needs Reese and sets a new response deadline. This publishes a new offer version on the same placement.',
            f
          );
        },
        r.actionMenu('Cece')
      );
      await button(panel, '✓ ' + names.Reese).click();
      await state(lead, id, 'Offer Open');
      await reese.reload();
      await action(reese, id, 'Accept');
      const after = await ownOffer(reese, id);
      assert.notEqual(after.offer_id, before.offer_id);
      assert.deepEqual(
        after.receipts.map((v) => v.decision),
        ['Decline', 'Accept']
      );
      const card = await state(reese, id, 'Student Accepted');
      await card
        .getByText('Previous offer responses (1)', { exact: true })
        .click();
      await r.capture(
        reese,
        'Reese · student',
        'Find both decisions',
        'Reese accepts the reopened offer. The previous response still records the decline of the first version.',
        card
      );
    }
  );

  story(
    '18-accept-during-i9',
    'Accept another appointment while a term I-9 is in progress',
    async (r, browser) => {
      const { first, second, sam, hr } = await twoGraduateOffers(browser);
      await action(hr, first, 'Initiate I-9');
      await action(sam, second, 'Accept');
      const card = await state(sam, second, 'Awaiting I-9');
      await r.capture(
        sam,
        'Sam · PhD student',
        'Join the I-9 already in progress',
        'Sam accepts COMP 301 after HR has initiated the I-9 for COMP 210. The second job immediately shows Awaiting I-9.',
        card
      );
      await hr.reload();
      await state(hr, second, 'Awaiting I-9');
      const completed = await certifyI9(hr, first);
      assert.deepEqual(completed.affected_ids, [first, second]);
      for (const id of [first, second])
        await action(hr, id, 'Complete paid hiring');
      await sam.reload();
      for (const id of [first, second])
        await state(sam, id, 'Hiring Completed');
    }
  );

  story(
    '19-accept-after-i9',
    'Accept another appointment after term I-9 verification',
    async (r, browser) => {
      const lead = await actor(browser, 'Montek', adminPath);
      const first = await issued(lead, '210', 'Sam', '0.5 PhD TA');
      const sam = await actor(browser, 'Sam', offersPath);
      await action(sam, first, 'Accept');
      const hr = await actor(browser, 'Tatyana', hrPath);
      await action(hr, first, 'Initiate I-9');
      await certifyI9(hr, first);
      await action(hr, first, 'Complete paid hiring');
      await clock('2027-02-04T16:00:00Z');
      const second = await issued(lead, '301', 'Sam', '0.5 PhD TA', {
        deadline: '2027-02-12T23:59',
        beforeSave: async (f) => {
          await f.getByText('Hiring Completed', { exact: true }).waitFor();
          await r.capture(
            lead,
            'Montek · graduate hiring coordinator',
            'Add a course to a returning TA’s term',
            'Montek checks Sam’s completed COMP 210 placement before drafting a separate February offer for COMP 301.',
            f
          );
        }
      });
      await sam.reload();
      await action(sam, second, 'Accept');
      const card = await state(sam, second, 'Student Accepted');
      await card.getByText(/Your I-9 is complete for this term/).waitFor();
      await r.capture(
        sam,
        'Sam · PhD student',
        'Read the next step for the later job',
        'Sam accepts COMP 301 after the term I-9 was verified for COMP 210. The I-9 is complete and HR still needs to confirm this appointment.',
        card
      );
      await hr.reload();
      const job = await state(hr, second, 'Student Accepted');
      await job.getByText('Section 2 certified', { exact: true }).waitFor();
      assert.equal(await button(job, 'Initiate I-9').count(), 0);
      await action(hr, second, 'Complete paid hiring', async (f) => {
        assert.equal(await f.getByRole('checkbox').count(), 0);
        await r.capture(
          hr,
          'Tatyana · HR',
          'Approve the later job individually',
          'The verified I-9 is already on file. Tatyana confirms hiring for COMP 301.',
          f
        );
      });
      await state(hr, second, 'Hiring Completed');
    }
  );

  story(
    '20-change-during-i9',
    'Reduce the hiring level while the student awaits I-9',
    async (r, browser) => {
      const { lead, student, id, hr } = await acceptedJob(browser);
      await action(hr, id, 'Record HR start', (f) =>
        f.getByLabel('Processing began (Eastern)').fill('2026-12-07T09:00')
      );
      await action(hr, id, 'Initiate I-9');
      const before = await ownOffer(student, id);
      await course(lead, '211');
      const { case_id: caseId } = await action(
        lead,
        id,
        'Change Hiring Level',
        (f) => fillTerms(f, halfUTA),
        r.actionMenu('Cece')
      );
      const row = await state(lead, id, 'Awaiting I-9');
      await row.getByText('Needs HR processing').waitFor();
      await r.capture(
        lead,
        'Cece · hiring coordinator',
        'Check the change during onboarding',
        'Cece records the agreed reduction before Maya’s I-9 is verified. The course row shows five hours and Awaiting I-9.',
        row
      );
      await hr.getByRole('tab', { name: 'Payroll changes' }).click();
      await processLevelChange(hr, caseId);
      await student.reload();
      const card = await state(student, id, 'Awaiting I-9');
      await card
        .getByText('Original acceptance · 10h UTA', { exact: true })
        .click();
      assert.deepEqual((await ownOffer(student, id)).receipts, before.receipts);
      await r.capture(
        student,
        'Maya · UTA awaiting I-9',
        'Continue the same I-9',
        'Maya sees the five-hour terms and the existing I-9 instructions. Her original ten-hour acceptance is still available.',
        card
      );
    }
  );

  story(
    '21-increase-paid-hours',
    'Increase the hours of a completed paid appointment',
    async (r, browser) => {
      const { lead, student, id, hr } = await acceptedJob(browser, halfUTA);
      await hireWithExistingI9(hr, id);
      await clock('2027-02-04T15:00:00Z');
      await course(lead, '211');
      const { case_id: caseId } = await action(
        lead,
        id,
        'Change Hiring Level',
        (f) => fillTerms(f, paidUTA)
      );
      await hr.getByRole('tab', { name: 'Payroll changes' }).click();
      const item = hr.locator('[data-case="' + caseId + '"]');
      await item.getByText('Feb 4, 2027', { exact: true }).waitFor();
      await r.capture(
        hr,
        'Tatyana · HR',
        'Process an increase to ten hours',
        'Tatyana sees the agreed increase from $1,000 to $2,000 per semester, updates university payroll, and records it as processed.',
        item
      );
      await processLevelChange(hr, caseId);
      await student.reload();
      const card = await state(student, id, 'Hiring Completed');
      await card
        .getByText('Original acceptance · 5h UTA', { exact: true })
        .click();
      await r.capture(
        student,
        'Maya · hired UTA',
        'Read the increased appointment',
        'Maya’s current terms show ten hours. The original five-hour acceptance retains its date and pay.',
        card
      );
    }
  );

  story(
    '22-end-credit',
    'End a COMP 227 credit appointment',
    async (r, browser) => {
      const { lead, student, id, hr } = await acceptedJob(browser, creditUTA);
      await course(lead, '211');
      await action(lead, id, 'Finalize credit', async (f) => {
        await f
          .getByLabel('Notice or confirmation reference')
          .fill('COMP 227 coordinator confirmed enrollment.');
        await checked(f);
      });
      await state(lead, id, 'Hiring Completed');
      await clock('2027-03-08T15:00:00Z');
      await action(
        lead,
        id,
        'Report resignation',
        async (f) => {
          await f.getByLabel('Notice received on').fill('2027-03-04');
          await f.getByLabel('Last working day (inclusive)').fill('2027-03-05');
          await f
            .getByLabel('Notice or confirmation reference')
            .fill(
              'Maya’s notice and the credit coordinator’s confirmation of the enrollment adjustment.'
            );
          await checked(f);
          await r.capture(
            lead,
            'Cece · credit hiring coordinator',
            'Record the enrollment adjustment',
            'Cece records Maya’s notice, the last working day, and confirmation from the COMP 227 coordinator that enrollment was adjusted.',
            f
          );
        },
        r.actionMenu('Cece')
      );
      await student.reload();
      const card = await state(student, id, 'Ended');
      assert.equal(
        (await api(hr, 'hr/changes?term_id=27S&status=')).data.items.length,
        0
      );
      await r.capture(
        student,
        'Maya · former credit UTA',
        'See the ended credit placement',
        'Maya’s credit receipt shows the effective end. Closing the credit placement creates no payroll case.',
        card
      );
    }
  );

  story(
    '23-payroll-takeover',
    'Transfer an outstanding payroll case to another HR owner',
    async (r, browser) => {
      const { hr, caseId } = await resignation(browser);
      await caseAction(hr, caseId, 'Claim');
      await caseAction(hr, caseId, 'Set follow-up', async (f) => {
        await f.getByLabel('Next follow-up date').fill('2027-03-09');
        await r.capture(
          hr,
          'Tatyana · HR',
          'Set a follow-up on an unresolved case',
          'Tatyana enters the next review date on her claimed case.',
          f
        );
      });
      const ash = await actor(browser, 'Ashleigh', hrPath);
      await caseAction(ash, caseId, 'Take over', async (f) => {
        await payrollNote('Covering Tatyana’s March payroll queue.')(f);
        await r.capture(
          ash,
          'Ashleigh · HR',
          'Take over a claimed case',
          'Tatyana already owns this payroll case and set a follow-up date. Ashleigh records why she is taking responsibility.',
          f
        );
      });
      const item = ash.locator('[data-case="' + caseId + '"]');
      await item.getByText('Ashleigh Payroll', { exact: true }).waitFor();
      await r.capture(
        ash,
        'Ashleigh · payroll case owner',
        'Verify the new owner',
        'The payroll case now names Ashleigh and keeps its follow-up date. She can document the university payroll outcome.',
        item
      );
      await caseAction(
        ash,
        caseId,
        'Resolve',
        payrollNote('University payroll adjusted through March 5.')
      );
      await ash.getByLabel('Include resolved cases').check();
      await ash.waitForURL(
        (url) => url.searchParams.get('resolved') === 'true'
      );
      await ash.reload();
      await ash
        .getByRole('tab', { name: 'Payroll changes', selected: true })
        .waitFor();
      await item.getByText('Resolved', { exact: true }).waitFor();
      await item
        .getByText('University payroll adjusted through March 5.', {
          exact: false
        })
        .waitFor();
      await r.capture(
        ash,
        'Ashleigh · HR',
        'Find a previously resolved payroll case',
        'Ashleigh includes resolved cases and reads the recorded payroll outcome.',
        item
      );
    }
  );

  story(
    '24-correct-resignation',
    'Correct the last working day after payroll resolution',
    async (r, browser) => {
      const { lead, hr, student, id, caseId } = await resignation(browser);
      await caseAction(hr, caseId, 'Claim');
      await caseAction(
        hr,
        caseId,
        'Resolve',
        payrollNote('Original last working day recorded under EP-019.')
      );
      await expectWorkBadge(hr, 'Payroll changes, 0 unresolved', /^✓/);
      await lead.goto(adminPath);
      await lead.getByLabel('Include resolved cases').check();
      const closedCase = lead.locator('[data-case="' + caseId + '"]');
      await closedCase.getByText('Resolved', { exact: true }).waitFor();
      await r.capture(
        lead,
        'Cece · hiring coordinator',
        'Monitor the payroll outcome on a resignation',
        'Cece includes resolved cases and checks the owner and outcome before correcting the date.',
        closedCase
      );
      await caseAction(lead, caseId, 'Correct case', async (f) => {
        await f.getByLabel('Corrected last working day').fill('2027-03-06');
        await payrollNote('Corrected time sheet confirms Saturday March 6.')(f);
        await r.capture(
          lead,
          'Cece · hiring coordinator',
          'Correct the inclusive last day',
          'A corrected timesheet adds March 6. Cece updates the resolved instruction and records the evidence.',
          f
        );
      });
      await hr.evaluate(() => window.dispatchEvent(new Event('focus')));
      const item = hr.locator('[data-case="' + caseId + '"]');
      await item.getByText('Open', { exact: true }).waitFor();
      await expectWorkBadge(hr, 'Payroll changes, 1 unresolved', /^1/);
      await r.capture(
        hr,
        'Tatyana · HR',
        'Process the reopened correction',
        'The revised case is open again. HR must acknowledge the corrected date and record a fresh payroll outcome.',
        item
      );
      const stale = await api(hr, 'hr/changes/' + caseId + '/actions', 'POST', {
        action: 'Resolve',
        revision: 1,
        command_key: randomUUID(),
        evidence: 'Old reference'
      });
      assert.equal(stale.code, 409);
      await caseAction(hr, caseId, 'Claim');
      await caseAction(
        hr,
        caseId,
        'Resolve',
        payrollNote('Corrected March 6 pay under EP-020.')
      );
      await student.reload();
      await state(student, id, 'Ended');
      assert.equal((await ownOffer(student, id)).ends_on, '2027-03-07');
    }
  );

  story(
    '25-end-one-of-two-jobs',
    'End one appointment for a student with two paid jobs',
    async (r, browser) => {
      const { lead, first, second, sam, hr } = await twoGraduateOffers(browser);
      await action(sam, second, 'Accept');
      await hr.reload();
      await action(hr, first, 'Initiate I-9');
      await state(hr, first, 'Awaiting I-9');
      await certifyI9(hr, first);
      for (const id of [first, second])
        await action(hr, id, 'Complete paid hiring');
      await clock('2027-03-08T15:00:00Z');
      await course(lead, '210');
      const { case_id: caseId } = await giveNotice(lead, first);
      await caseAction(hr, caseId, 'Claim');
      await caseAction(
        hr,
        caseId,
        'Resolve',
        payrollNote('Ended COMP 210 only.')
      );
      await sam.reload();
      await state(sam, first, 'Ended');
      const active = await state(sam, second, 'Hiring Completed');
      assert.equal(
        (await api(hr, 'hr/changes?term_id=27S&status=')).data.items.length,
        1
      );
      await r.capture(
        sam,
        'Sam · PhD TA',
        'Keep the second job',
        'Sam resigned from COMP 210. My TA offers retains that ended appointment while COMP 301 remains a completed, active hire.',
        active
      );
    }
  );

  story(
    '26-summary-reader',
    'Read hiring progress with summary-only access',
    async (r, browser) => {
      const { id, hr } = await acceptedJob(browser);
      await hireWithExistingI9(hr, id);
      await action(hr, id, 'Edit onboarding', async (f) => {
        await f.getByLabel('Position number').fill('P-211');
        await f.getByLabel('ePAR', { exact: true }).fill('EP-019');
        await f
          .getByLabel('Private HR notes')
          .fill('Synthetic payroll reference.');
      });
      const reader = await actor(browser, 'Reese', hrPath, { persona: 'hr' });
      const card = await state(reader, id, 'Hiring Completed');
      assert.equal(
        await card.getByRole('button', { name: /^Actions for / }).count(),
        0
      );
      assert.equal(
        await reader.getByRole('tab', { name: 'Payroll changes' }).count(),
        0
      );
      const summary = await api(reader, 'summary/27S');
      assert.equal(summary.data.can_manage_hr, false);
      const csv = await api(reader, 'summary/27S/csv');
      assert.equal(csv.code, 200);
      assert.match(csv.data, /Maya Student/);
      assert.match(csv.data, /P-211,EP-019/);
      assert.equal((await api(reader, 'hr/changes?term_id=27S')).code, 403);
      await r.capture(
        reader,
        'Reese · summary reader',
        'Read an appointment’s hiring status',
        'Reese can read the appointment and export the authorized staff summary. Changes to onboarding or payroll cases require onboarding access.',
        card
      );
    }
  );

  story(
    '27-filtered-course-budget',
    'Check the course budget while filtering assignments',
    async (r, browser) => {
      const lead = await actor(browser, 'Cece', adminPath);
      const draftId = await draft(lead, '590', 'Quinn', halfUTA);
      const preferred = await issued(lead, '590', 'Reese', paidUTA, {
        preference: true,
        beforeSend: (f) =>
          f.getByLabel('Respond through (Eastern)').fill('2026-12-18T23:59')
      });
      const accepted = await issued(lead, '590', 'Pat', halfUTA);
      const credit = await issued(lead, '590', 'Lee', creditUTA);
      const declined = await issued(lead, '590', 'Jo', paidUTA);
      const expired = await issued(lead, '590', 'Devin', paidUTA);
      const waiting = await issued(lead, '590', 'Robin', halfUTA);
      const invited = await issued(lead, '590', 'Blair', halfUTA);
      const complete = await issued(lead, '590', 'Jules', paidUTA);
      const withdrawn = await issued(lead, '590', 'Zoe', paidUTA);
      await action(lead, withdrawn, 'Withdraw');
      for (const [name, id, decision] of [
        ['Pat', accepted, 'Accept'],
        ['Lee', credit, 'Accept'],
        ['Jo', declined, 'Decline'],
        ['Robin', waiting, 'Accept'],
        ['Blair', invited, 'Accept'],
        ['Jules', complete, 'Accept']
      ]) {
        const student = await actor(browser, name, offersPath);
        await action(student, id, decision);
      }
      const hr = await actor(browser, 'Tatyana', hrPath);
      await action(hr, waiting, 'Initiate I-9');
      await action(hr, invited, 'Initiate I-9');
      await hireWithExistingI9(hr, complete);
      await clock('2026-12-12T05:00:00Z');
      const ina = await actor(browser, 'Ina', '/my-courses');
      const card = ina
        .locator('course-card')
        .filter({ has: ina.getByText('COMP 590', { exact: true }) })
        .first();
      await r.capture(
        ina,
        'Ina · instructor',
        'Open Hiring for a course with released assignments',
        'Ina chooses Hiring on the COMP 590 course card. Once offers have been released, the course opens directly to Assignments.',
        button(card, 'Hiring')
      );
      let rosterRequests = 0;
      const countRoster = (request) => {
        if (new URL(request.url()).pathname === '/api/hiring/assignments/7') {
          rosterRequests++;
        }
      };
      ina.on('request', countRoster);
      await button(card, 'Hiring').click();
      await ina.waitForURL('**/hiring/7/assignments');
      const roster = ina.getByRole('table', { name: 'Course hiring roster' });
      await roster.getByRole('cell', { name: names.Devin }).waitFor();
      ina.off('request', countRoster);
      assert.equal(rosterRequests, 1, 'Opening Assignments loads the roster once');
      const headings = (table) =>
        table.locator('.assignment-group h3').allTextContents();
      assert.deepEqual(await headings(roster), [
        'Cleared to Work',
        'Pending',
        'Inactive'
      ]);
      const nameOrder = (table) =>
        table
          .getByRole('button', { name: /^View assignment history for / })
          .allTextContents();
      const labels = (list) => list.map((name) => names[name]);
      const initial = [
        'Jules',
        'Blair',
        'Robin',
        'Lee',
        'Pat',
        'Reese',
        'Jo',
        'Devin',
        'Zoe'
      ];
      assert.deepEqual(
        (await nameOrder(roster)).map((n) => n.trim()),
        labels(initial)
      );
      await roster
        .getByRole('rowgroup', { name: 'Pending', exact: true })
        .getByText(names.Robin)
        .waitFor();
      // HR records the signature; Robin keeps Awaiting I-9 but changes readiness group.
      await action(hr, waiting, 'Record Section 1 signed', checked);
      await ina.reload();
      const cleared = roster.getByRole('rowgroup', {
        name: 'Cleared to Work',
        exact: true
      });
      await cleared.getByText(names.Robin).waitFor();
      const waitingRow = cleared
        .getByRole('row')
        .filter({ hasText: names.Robin });
      assert.equal(
        await roster.locator('[data-state="Cleared to Work"]').count(),
        0
      );
      await waitingRow
        .getByText('Awaiting I-9 (Section 2)', { exact: true })
        .waitFor();
      const pending = roster.getByRole('rowgroup', {
        name: 'Pending',
        exact: true
      });
      assert.deepEqual(
        (await nameOrder(pending)).map((n) => n.trim()),
        labels(['Blair', 'Lee', 'Pat', 'Reese'])
      );
      await ina.setViewportSize({ width: 1440, height: 1000 });
      for (const [student, status] of [
        ['Reese', 'Offer Open'],
        ['Pat', 'Student Accepted'],
        ['Robin', 'Awaiting I-9 (Section 2)'],
        ['Blair', 'Awaiting I-9 (Section 1)'],
        ['Jules', 'Hiring Completed'],
        ['Jo', 'Student Declined'],
        ['Devin', 'Offer Expired'],
        ['Zoe', 'Offer Withdrawn']
      ]) {
        await roster
          .getByRole('row')
          .filter({ hasText: names[student] })
          .getByText(status, { exact: true })
          .waitFor();
      }
      await r.capture(
        ina,
        'Ina · instructor',
        'Read hiring progress across the team',
        'Both Blair and Robin are awaiting I-9. Blair is in Pending because Section 1 is unsigned. Robin has signed Section 1 and appears in Cleared to Work. Closed offers are grouped under Inactive.',
        roster
      );
      const tooltip = ina.locator(
        '.cdk-overlay-container .mat-mdc-tooltip-surface'
      );
      const blair = pending.getByRole('row').filter({ hasText: names.Blair });
      const awaiting = blair.getByRole('button', {
        name: 'Awaiting I-9 (Section 1)',
        exact: true
      });
      await awaiting.hover();
      await tooltip.getByText(/Invitation sent.*sign Section 1/).waitFor();
      await r.capture(
        ina,
        'Ina · instructor',
        'Check why Blair is still pending',
        'Ina hovers over Blair’s Awaiting I-9 (Section 1) badge. HR has sent the invitation. Blair still needs to sign Section 1 before starting work.',
        tooltip
      );
      await ina.mouse.move(0, 0);
      await tooltip.waitFor({ state: 'hidden' });
      const signedBadge = waitingRow.getByRole('button', {
        name: 'Awaiting I-9 (Section 2)',
        exact: true
      });
      await waitingRow
        .getByRole('button', { name: /View assignment history/ })
        .focus();
      await ina.keyboard.press('Tab');
      assert.ok(
        await signedBadge.evaluate((el) => el === document.activeElement)
      );
      await tooltip.getByText(/Section 1 signed.*certify Section 2/).waitFor();
      await r.capture(
        ina,
        'Ina · instructor',
        'Check why Robin can start',
        'Using the keyboard, Ina focuses Robin’s Awaiting I-9 (Section 2) badge. The tooltip confirms that Section 1 is signed and Robin may work on the authorized start date while HR completes Section 2.',
        tooltip
      );
      await ina.keyboard.press('Escape');
      await tooltip.waitFor({ state: 'hidden' });
      await signedBadge.click();
      await tooltip.waitFor();
      assert.equal(
        await ina.getByRole('dialog', { name: 'Assignment history' }).count(),
        0
      );
      await ina.keyboard.press('Escape');
      await ina.setViewportSize({ width: 1280, height: 740 });
      const deadlineHeader = roster.getByRole('columnheader', {
        name: 'Offer Deadline'
      });
      await deadlineHeader.waitFor();
      assert.equal(
        await roster
          .getByRole('columnheader', { name: 'End Effective' })
          .count(),
        0
      );
      const secondPage = (await api(ina, 'assignments/7?page=1&page_size=1'))
        .data;
      assert.equal(secondPage.items[0].id, waiting);
      assert.equal(secondPage.items[0].assignment_group, 'Cleared to Work');
      assert.equal(secondPage.items[0].deadline, null);
      assert.equal(secondPage.has_open_deadline, true);
      const search = ina.getByRole('searchbox', {
        name: 'Search',
        exact: true
      });
      await search.fill(names.Devin);
      await ina.getByText('1 assignment', { exact: true }).waitFor();
      await roster.getByRole('cell', { name: 'Offer Expired' }).waitFor();
      assert.deepEqual(await headings(roster), ['Inactive']);
      assert.equal(await deadlineHeader.count(), 0);
      await search.fill('No matching assignment');
      await ina.getByText('No issued assignments match this view.').waitFor();
      assert.equal(await roster.getByRole('columnheader').count(), 5);
      assert.deepEqual(await headings(roster), []);
      const panel = await course(lead, '590');
      const assignments = panel.getByRole('table', {
        name: 'Course assignments'
      });
      const summaryRow = courseRow(lead, '590');
      await summaryRow.getByText('$8,000.00 cost', { exact: true }).waitFor();
      assert.equal(
        await panel.getByRole('heading', { name: 'Total Team Cost' }).count(),
        0
      );
      assert.deepEqual(
        (await assignments.getByRole('columnheader').allTextContents()).map(
          (h) => h.trim()
        ),
        ['Student', 'Level', 'Status', 'Offer Deadline', 'Actions']
      );
      for (const [id, section] of [
        [invited, 'Section 1'],
        [waiting, 'Section 2']
      ]) {
        const row = placement(lead, id);
        await row
          .getByRole('cell', {
            name: 'Awaiting I-9 (' + section + ')',
            exact: true
          })
          .waitFor();
        assert.equal(
          await row
            .getByRole('button', { name: /I-9 actions|Awaiting I-9/ })
            .count(),
          0
        );
      }
      await state(lead, draftId, 'Draft');
      assert.equal(
        await assignments.locator('[data-state="Cleared to Work"]').count(),
        0
      );
      assert.deepEqual(await headings(assignments), [
        'Cleared to Work',
        'Pending',
        'Inactive'
      ]);
      assert.deepEqual(
        (await nameOrder(assignments)).map((n) => n.trim()),
        labels([
          'Jules',
          'Robin',
          'Blair',
          'Lee',
          'Pat',
          'Reese',
          'Quinn',
          'Jo',
          'Devin',
          'Zoe'
        ])
      );
      await assignments
        .getByRole('rowgroup', { name: 'Pending', exact: true })
        .filter({ hasText: names.Quinn })
        .waitFor();
      await lead.setViewportSize({ width: 1440, height: 1000 });
      await r.capture(
        lead,
        'Cece · hiring coordinator',
        'Read the coordinator’s grouped assignments',
        'Cece reads the section directly in the Status column. Blair is awaiting Section 1 under Pending. Robin is awaiting Section 2 under Cleared to Work. Quinn’s private draft follows the open offer.',
        assignments
      );
      await lead.setViewportSize({ width: 1280, height: 740 });
      const filter = panel.getByRole('button', { name: /^Status filter,/ });
      await filter.focus();
      await filter.press('Enter');
      await lead
        .getByRole('menuitemradio', { name: 'All statuses', checked: true })
        .waitFor();
      await lead.getByRole('menuitemradio', { name: 'Offer Expired' }).click();
      await state(lead, expired, 'Offer Expired');
      assert.equal(await panel.locator('tbody.placement-row').count(), 1);
      assert.deepEqual(await headings(assignments), ['Inactive']);
      await summaryRow.getByText('$8,000.00 cost', { exact: true }).waitFor();
      await button(panel, '✓ ' + names.Reese).waitFor();
      await r.capture(
        lead,
        'Cece · hiring coordinator',
        'Filter to expired offers and read the course budget',
        'Cece filters the pane to expired offers. Devin is the only match. The cost badge on the COMP 590 course row still shows $8,000.00 for all active assignments.',
        filter
      );
      const reese = await actor(browser, 'Reese', offersPath);
      await action(reese, preferred, 'Decline');
      await course(lead, '590');
      await summaryRow.getByText('$6,000.00 cost', { exact: true }).waitFor();
      await filter.click();
      await lead
        .getByRole('menuitemradio', { name: 'Student Declined' })
        .click();
      await state(lead, preferred, 'Student Declined');
      await button(panel, names.Reese).waitFor();
      await r.capture(
        lead,
        'Cece · hiring coordinator',
        'Check the budget after a decline',
        'Cece refreshes COMP 590 and filters to declined offers. Reese’s $2,000 offer now appears under Inactive, and the cost badge on the course row reads $6,000.00.',
        filter
      );
      await action(lead, preferred, 'Reopen', laterDeadline);
      await summaryRow.getByText('$8,000.00 cost', { exact: true }).waitFor();
      await button(panel, '✓ ' + names.Reese).click();
      await state(lead, preferred, 'Offer Open');
    }
  );

  story(
    '28-higher-ranked-courses',
    'Find the instructor of a higher-ranked course',
    async (r, browser) => {
      const { ina, card } = await abdApplicant(browser);
      await card.click();
      const choices = ina.getByRole('region', {
        name: 'Higher-ranked course selections'
      });
      await choices.getByText('#1 · COMP 211-002', { exact: true }).waitFor();
      assert.equal(await choices.getByRole('listitem').count(), 1);
      const contact = choices.getByRole('link', {
        name: 'Cole Instructor (cole@example.edu)'
      });
      assert.equal(
        await contact.getAttribute('href'),
        'mailto:cole@example.edu'
      );
      await r.capture(
        ina,
        'Ina · instructor',
        'Look up the instructor of Dana’s first choice',
        'Dana ranked Ina’s COMP 426 second. The application details show the higher-ranked section, COMP 211-002, and Cole’s email so Ina can reach out.',
        choices
      );
    }
  );

  story(
    '29-abd-level',
    'Request a 1.5 appointment for a PhD (ABD) applicant',
    async (r, browser) => {
      const { ina, card, dana } = await abdApplicant(browser);
      await rankFirst(ina, card, preferredList(ina), names.Dana);
      await card.click();
      const desired = ina.getByLabel('Desired hiring level');
      assert.deepEqual(
        (await desired.locator('option').allTextContents()).map((t) =>
          t.trim()
        ),
        ['1.0 PhD (ABD) TA · 1.0 load', '1.5 PhD (ABD) TA · 1.5 load']
      );
      assert.match(
        await desired.locator('option:checked').innerText(),
        /1\.0 PhD/
      );
      const saved = ina.waitForResponse(
        (res) =>
          res.request().method() === 'PATCH' && res.url().endsWith('/level')
      );
      await desired.selectOption({ label: '1.5 PhD (ABD) TA · 1.5 load' });
      assert.ok((await saved).ok());
      await r.capture(
        ina,
        'Ina · instructor',
        'Choose the alternate PhD (ABD) level',
        'The options follow Dana’s graduate classification. Ina changes the default 1.0 level to the active 1.5 PhD (ABD) TA level for COMP 426.',
        desired
      );
      await ina.keyboard.press('Escape');
      await ina.reload();
      await card.getByText('1.5 GTA', { exact: true }).waitFor();
      const lead = await actor(browser, 'Montek', adminPath);
      const otherDraft = await draft(lead, '211', 'Dana', '1.0 PhD (ABD) TA');
      const panel = await course(lead, '426');
      await button(panel, names.Dana).click();
      const crossCourse = panel.getByRole('dialog', { name: 'Assign TA' });
      await crossCourse.getByText('Draft', { exact: true }).waitFor();
      await crossCourse.getByText(/COMP 211.*1.0 PhD/).waitFor();
      await r.capture(
        lead,
        'Montek · graduate hiring coordinator',
        'Check for a draft in another course',
        'From Dana’s preferred name in COMP 426, Montek sees her COMP 211 draft under Active assignments this term. He cancels to reconcile the placements.',
        crossCourse
      );
      await button(crossCourse, 'Cancel').click();
      await course(lead, '211');
      await action(lead, otherDraft, 'Delete Draft');
      await course(lead, '426');
      await button(panel, '+ Assign TA').click();
      const byPid = panel.getByRole('dialog', { name: 'Assign TA' });
      await byPid.getByLabel('Assign by PID').fill(String(pid('Dana')));
      await button(byPid, 'Look up PID').click();
      await byPid.getByText(names.Dana, { exact: true }).waitFor();
      assert.equal(
        await byPid
          .getByLabel('Hiring level')
          .locator('option:checked')
          .innerText(),
        '1.5 PhD (ABD) TA'
      );
      await button(byPid, 'Cancel').click();
      const id = await issued(lead, '426', 'Dana', null, {
        preference: true,
        expectedLevel: '1.5 PhD (ABD) TA',
        beforeSave: (f) =>
          r.capture(
            lead,
            'Montek · graduate hiring coordinator',
            'Use the instructor’s 1.5 preference',
            'Montek selects Dana from Instructor Preferences. The assignment already carries the requested PhD (ABD) level. He reserves it and releases the offer.',
            f
          )
      });
      await dana.goto(offersPath);
      await action(dana, id, 'Accept');
      assert.equal((await ownOffer(dana, id)).receipts[0].terms.load, 1.5);
      const hr = await actor(browser, 'Tatyana', hrPath);
      await hireWithExistingI9(hr, id);
      await dana.reload();
      await state(dana, id, 'Hiring Completed');
    }
  );

  story(
    '30-co-instructor-roster',
    'Export the roster as a co-instructor',
    async (r, browser) => {
      const { id, hr } = await acceptedJob(browser);
      await hireWithExistingI9(hr, id);
      const cole = await actor(browser, 'Cole', '/hiring/1/assignments');
      await cole.getByRole('button', { name: /^Status filter,/ }).click();
      assert.equal(
        await cole.getByRole('menuitemradio', { name: 'Draft' }).count(),
        0
      );
      await cole
        .getByRole('menuitemradio', { name: 'Hiring Completed' })
        .click();
      const table = cole.getByRole('table', { name: 'Course hiring roster' });
      await table.getByRole('cell', { name: names.Maya }).waitFor();
      const link = button(cole.locator('hiring-workspace'), 'Download CSV');
      await r.capture(
        cole,
        'Cole · co-instructor',
        'Download the filtered COMP 211 roster',
        'Cole teaches another section on the same course site. The roster and its CSV show Maya’s completed appointment. The export contains instructor-facing fields.',
        table
      );
      const download = cole.waitForEvent('download');
      await link.click();
      let csv = '';
      for await (const chunk of await (await download).createReadStream())
        csv += chunk;
      assert.match(csv, /Maya Student.*Hiring Completed/);
      assert.doesNotMatch(csv, /epar|notes|compensation|i9/i);
      assert.equal((await api(cole, 'assignments/2')).code, 403);
      await cole.goto('/hiring/2');
      await cole.waitForURL('**/welcome');
      await cole.getByText('You do not have permission to access this resource.').waitFor();
    }
  );
  story(
    '31-i9-with-credit',
    'Keep a credit placement separate from a paid term I-9',
    async (r, browser) => {
      const { id: paid, lead, student, hr } = await acceptedJob(browser);
      const credit = await issued(lead, '426', 'Maya', creditUTA, {
        beforeSave: async (f) => {
          await f.getByText('Student Accepted', { exact: true }).waitFor();
          await r.capture(
            lead,
            'Cece · hiring coordinator',
            'Add credit alongside a paid appointment',
            'Cece checks the existing paid COMP 211 appointment and selects a COMP 227 level for COMP 426.',
            f
          );
        }
      });
      await student.reload();
      await action(student, credit, 'Accept');
      await hr.reload();
      const started = await action(hr, paid, 'Initiate I-9');
      assert.deepEqual(started.affected_ids, [paid]);
      await state(hr, paid, 'Awaiting I-9');
      const filterDialog = await appointmentFilters(hr);
      await filterDialog.getByLabel('Appointment type').selectOption('all');
      await button(filterDialog, 'Apply filters').click();
      const creditCard = await state(hr, credit, 'Student Accepted');
      await creditCard
        .getByText('Course credit', { exact: true })
        .first()
        .waitFor();
      await r.capture(
        hr,
        'Tatyana · HR',
        'Check the credit placement alongside a paid I-9',
        'Maya has accepted a paid COMP 211 appointment and a COMP 426 assignment for COMP 227 credit. Only the paid job awaits I-9. The credit placement is waiting for enrollment confirmation.',
        creditCard
      );
      const pending = await appointmentFilters(hr);
      await button(pending, 'Reset to defaults').click();
      await button(pending, 'Cancel').click();
      await hr
        .getByRole('button', { name: 'Remove Paid and COMP 227 credit filter' })
        .click();
      await creditCard.waitFor({ state: 'hidden' });
      const completed = await certifyI9(hr, paid);
      assert.deepEqual(completed.affected_ids, [paid]);
      await action(hr, paid, 'Complete paid hiring');
      await student.reload();
      await state(student, paid, 'Hiring Completed');
      await state(student, credit, 'Student Accepted');
      await course(lead, '426');
      await action(lead, credit, 'Finalize credit', async (f) => {
        await f
          .getByLabel('Notice or confirmation reference')
          .fill('Credit coordinator confirmed enrollment.');
        await checked(f);
      });
      await state(lead, credit, 'Hiring Completed');
      const rows = (await api(hr, 'summary/27S')).data.items;
      assert.equal(rows.find((x) => x.id === credit).i9, 'N/A');
      assert.equal(rows.find((x) => x.id === paid).i9, 'Complete');
    }
  );

  for (const [slug, title, closed] of [
    ['32-reopen-expired', 'Reopen an expired offer', 'Offer Expired'],
    ['33-reopen-withdrawn', 'Reopen a withdrawn offer', 'Offer Withdrawn']
  ]) {
    story(slug, title, async (r, browser) => {
      const { lead, id, student } = await openJob(browser);
      const original = await ownOffer(student, id);
      if (closed === 'Offer Expired') {
        await clock('2026-12-12T05:00:00Z');
        await course(lead, '211');
      } else {
        await action(lead, id, 'Withdraw');
      }
      await state(lead, id, closed);
      await action(
        lead,
        id,
        'Reopen',
        async (f) => {
          await laterDeadline(f);
          await r.capture(
            lead,
            'Cece · hiring coordinator',
            title,
            closed === 'Offer Expired'
              ? 'The December 11 cutoff passed without a response. Cece confirms the placement is still available and reopens it through December 18.'
              : 'The course can offer the withdrawn placement again. Cece confirms it is available and sets December 18 as the new response deadline.',
            f
          );
        },
        r.actionMenu('Cece')
      );
      await student.reload();
      const open = await state(student, id, 'Offer Open');
      await open.getByText(/Dec 18, 2026.*11:59/).waitFor();
      await action(student, id, 'Accept');
      const current = await ownOffer(student, id);
      assert.notEqual(current.offer_id, original.offer_id);
      assert.equal(current.version, original.version + 1);
      assert.equal(current.receipts.length, 1);
    });
  }
  story(
    '41-reassign-course',
    'Reassign a TA course before acceptance and after HR starts',
    async (r, browser) => {
      const { lead, student, id } = await openJob(browser);
      await action(
        lead,
        id,
        'Reassign Course',
        async (form) => {
          await form
            .getByLabel('Destination course')
            .selectOption({ label: 'COMP 210-001 (Ina Instructor)' });
          await r.capture(
            lead,
            'Cece · hiring coordinator',
            'Select the destination course',
            'Cece selects COMP 210 for Maya’s open COMP 211 offer.',
            form
          );
        },
        r.actionMenu('Cece')
      );
      await student.reload();
      const open = await state(student, id, 'Offer Open');
      await open
        .getByRole('heading', { name: 'Teaching assistant offer for COMP 210' })
        .waitFor();
      await action(student, id, 'Accept');
      const accepted = await ownOffer(student, id);
      const hr = await actor(browser, 'Tatyana', hrPath);
      const appointmentsTab = hr.getByRole('tab', { name: /^Appointments/ });
      const payrollTab = hr.getByRole('tab', { name: /^Payroll changes/ });
      await expectWorkBadge(hr, 'Appointments, 1 awaiting hire', /^1/);
      await expectWorkBadge(hr, 'Payroll changes, 0 unresolved', /^✓/);
      await action(hr, id, 'Initiate I-9');
      await course(lead, '210');
      const { case_id } = await action(
        lead,
        id,
        'Reassign Course',
        async (form) => {
          const destination = form.getByLabel('Destination course');
          await destination
            .getByRole('option', {
              name: 'COMP 211-001, COMP 211-002 (Cole Instructor, Ina Instructor)',
              exact: true
            })
            .waitFor({ state: 'attached' });
          await destination.selectOption({
            label: 'COMP 301-001 (Ina Instructor)'
          });
        }
      );
      await course(lead, '301');
      const row = await state(lead, id, 'Awaiting I-9');
      await row
        .getByRole('button', {
          name: 'View assignment history for Maya Student'
        })
        .click();
      const history = lead.getByRole('dialog', { name: 'Assignment history' });
      await history.getByText('COMP 211 → COMP 210', { exact: true }).waitFor();
      await history.getByText('COMP 210 → COMP 301', { exact: true }).waitFor();
      await r.capture(
        lead,
        'Cece · hiring coordinator',
        'Verify the course changes in assignment history',
        'The same appointment records both course moves and the student’s acceptance.',
        history
      );
      await student.reload();
      const current = await state(student, id, 'Awaiting I-9');
      await current
        .getByText('Your course assignment changed from COMP 210 to COMP 301.')
        .waitFor();
      assert.deepEqual(
        (await ownOffer(student, id)).receipts,
        accepted.receipts
      );

      await payrollTab.click();
      await expectWorkBadge(hr, 'Payroll changes, 1 unresolved', /^1/);
      const item = hr.locator('[data-case="' + case_id + '"]');
      await item.getByText('Unclaimed', { exact: true }).waitFor();
      assert.equal(await button(item, 'Acknowledge course change').count(), 0);
      await r.capture(
        hr,
        'Tatyana · HR',
        'Claim the course reassignment',
        'The unclaimed case shows the move from COMP 210 to COMP 301.',
        item
      );
      await caseAction(hr, case_id, 'Claim');
      await item.getByText('Claimed', { exact: true }).waitFor();
      await expectWorkBadge(hr, 'Payroll changes, 1 unresolved', /^1/);
      await r.capture(
        hr,
        'Tatyana · HR',
        'Acknowledge the course reassignment',
        'Tatyana claimed the change and compares the previous and new courses.',
        item
      );
      // A coordinator adds work while HR has the claimed reassignment open.
      await history.getByRole('button', { name: 'Close' }).click();
      const { case_id: levelCase } = await action(
        lead,
        id,
        'Change Hiring Level',
        (form) => fillTerms(form, halfUTA)
      );
      await hr.getByLabel('Include resolved cases').check();
      await hr.locator('[data-case="' + levelCase + '"]').waitFor();
      await expectWorkBadge(hr, 'Payroll changes, 2 unresolved', /^2/);
      await button(item, 'Acknowledge course change').click();
      await hr
        .getByRole('status')
        .filter({ hasText: 'Course change acknowledged' })
        .waitFor();
      await item.getByText('Acknowledged', { exact: true }).waitFor();
      await expectWorkBadge(hr, 'Payroll changes, 1 unresolved', /^1/);
      await processLevelChange(hr, levelCase);
      await expectWorkBadge(hr, 'Payroll changes, 0 unresolved', /^✓/);
      await appointmentsTab.click();
      await placement(hr, id).getByText('COMP 301', { exact: true }).waitFor();
      await certifyI9(hr, id);
      await action(hr, id, 'Complete paid hiring');
      await expectWorkBadge(hr, 'Appointments, 0 awaiting hire', /^✓/);
    }
  );

  story(
    '34-profile-offers',
    'Find an offer through the student profile',
    async (r, browser) => {
      const { id, student } = await openJob(browser);
      await offersFromProfile(student, r, 'Maya');
      const card = await state(student, id, 'Offer Open');
      await button(card, 'Accept offer to serve as a 10h UTA').waitFor();
      await action(student, id, 'Accept');
      await state(student, id, 'Student Accepted');
      await card.getByRole('link', { name: 'Return to portal' }).click();
      await student.waitForURL('**/welcome');
      await student.getByText('Latest News', { exact: true }).waitFor();
      assert.equal(
        await student.getByLabel('TA offer notification').count(),
        0
      );
      await student.getByRole('link', { name: 'View your profile' }).click();
      await student
        .getByLabel('My TA offers')
        .getByText('0 awaiting your response · 1 historical offer')
        .waitFor();
    }
  );
}
