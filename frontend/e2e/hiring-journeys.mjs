import assert from 'node:assert/strict';
import {
  actor,
  action,
  adminPath,
  api,
  button,
  checked,
  hireWithExistingI9,
  clock,
  hrPath,
  issued,
  names,
  rankFirst,
  state,
  termPath
} from './hiring-evidence.mjs';

export const offersPath = '/profile/ta-offers';
export const paidUTA = '10h UTA';
export const halfUTA = '5h UTA';
export const creditUTA = '5h UTA via COMP227 for Course Credit';

export async function applyUTA(
  browser,
  name,
  { compensation = 'Monetary compensation only', beforeSubmit } = {}
) {
  const applicationDay = '2026-12-01T15:00:00Z';
  await clock(applicationDay);
  const page = await actor(browser, name, termPath, { at: applicationDay });
  const form = page.locator('app-application-form form');
  const field = (title) =>
    form
      .locator('application-form-field')
      .filter({ has: page.getByText(title, { exact: true }) });
  for (const [title, value] of Object.entries({
    'Introductory Video':
      'https://example.edu/' + name.toLowerCase() + '-introduction',
    'Prior Experiences': 'Peer tutoring in systems.',
    'Service Experiences': 'Weekly peer instruction.',
    'Additional Experiences': 'Lab assistant.',
    'Academic Hours': '12.5',
    Extracurriculars: 'CS club.',
    'Other Programs': 'None',
    'What is your overall GPA?': '3.7',
    'What is your Computer Science (COMP) GPA?': '3.8'
  }))
    await field(title).locator('textarea,input').fill(value);
  for (const [title, value] of Object.entries({
    'Expected Graduation': '2027 - Spring',
    'Intended Program of Study': 'CS Major (BS)',
    'Preferred Compensation': compensation
  })) {
    await field(title).getByRole('combobox').click();
    await page.getByRole('option', { name: value, exact: true }).click();
  }
  await form.getByRole('combobox', { name: 'TA Course Preferences' }).click();
  await page.getByRole('option', { name: /COMP 211-001/ }).click();
  if (beforeSubmit) await beforeSubmit(page, form);
  await button(form, 'Submit Application').click();
  await form.getByText('Application submitted.', { exact: true }).waitFor();
  await clock('2026-12-07T15:00:00Z');
  await page.clock.setFixedTime(new Date('2026-12-07T15:00:00Z'));
  return page;
}

export function preferredList(page) {
  return page
    .locator('mat-pane')
    .filter({ has: page.getByText('Preferred', { exact: true }) });
}

export async function preferUTA(ina, name, { level, details } = {}) {
  const card = ina.locator('application-card').filter({ hasText: names[name] });
  await card.click();
  const desired = ina.getByLabel('Desired hiring level');
  assert.deepEqual(
    (await desired.locator('option').allTextContents()).map((text) =>
      text.trim()
    ),
    [
      creditUTA + ' · 0.0 load',
      halfUTA + ' · 0.5 load',
      paidUTA + ' · 1.0 load',
      '15h UTA · 1.5 load'
    ]
  );
  assert.match(
    await desired.locator('option:checked').innerText(),
    /10h UTA · 1.0 load/
  );
  if (level) {
    const option = (await desired.locator('option').allTextContents())
      .map((text) => text.trim())
      .find((text) => text.split(' · ')[0] === level);
    assert.ok(option, 'The requested hiring level is available');
    const [saved] = await Promise.all([
      ina.waitForResponse(
        (r) => r.request().method() === 'PATCH' && r.url().endsWith('/level')
      ),
      desired.selectOption({ label: option })
    ]);
    assert.ok(saved.ok());
  }
  if (details) await details(desired);
  await ina.keyboard.press('Escape');
  const saved = ina.waitForResponse(
    (r) => r.request().method() === 'PUT' && r.url().endsWith('/api/hiring/1')
  );
  await rankFirst(ina, card, preferredList(ina), names[name]);
  assert.ok((await saved).ok());
  return card;
}

export async function roster(page, site, name, status, level) {
  await page.goto('/hiring/' + site + '/assignments');
  const row = page.getByRole('row').filter({
    has: page.getByRole('cell', { name: names[name], exact: true })
  });
  await row.locator('.status[data-state="' + status + '"]').waitFor();
  await row.getByRole('cell', { name: level, exact: true }).waitFor();
  return row;
}

export async function offersFromProfile(page, report, name) {
  await page.goto('/');
  await page.waitForURL('**/welcome');
  const profile = page.getByRole('link', {
    name: 'View your profile',
    exact: true
  });
  await page.getByLabel('TA offer notification').waitFor();
  if (report)
    await report.capture(
      page,
      name + ' · student',
      'Open the profile from the home page',
      name +
        ' sees the pending offer on the CSXL home page and selects their name in the upper right.',
      profile
    );
  await profile.click();
  await page.waitForURL('**/profile');
  const summary = page.getByLabel('My TA offers');
  await summary.getByText(/1 awaiting your response/).waitFor();
  if (report)
    await report.capture(
      page,
      name + ' · student',
      'Find the offer on the profile',
      'My TA offers lists one appointment awaiting a response. ' +
        name +
        ' selects View TA offers.',
      summary
    );
  await summary.getByRole('link', { name: 'View TA offers' }).click();
  await page.waitForURL('**/profile/ta-offers');
}

export async function hrFromHome(browser, report) {
  const page = await actor(browser, 'Tatyana', '/');
  await page.waitForURL('**/welcome');
  const nav = page.locator('mat-nav-list');
  const hiring = nav.locator('mat-list-item').filter({
    has: page.getByText('Hiring', { exact: true })
  });
  assert.equal(
    await nav.getByText('HR Onboarding', { exact: true }).count(),
    0
  );
  await report.capture(
    page,
    'Tatyana · HR',
    'Open Hiring from the home page',
    'Tatyana signs in and chooses Hiring under Administration.',
    hiring,
    { frame: page, highlights: [hiring] }
  );
  const adminRequests = [];
  const record = (req) => {
    if (new URL(req.url()).pathname.startsWith('/api/hiring/admin/'))
      adminRequests.push(req.url());
  };
  page.on('request', record);
  await hiring.click();
  await page.waitForURL('**/hiring/admin');
  const selectTerm = page.getByRole('combobox', { name: 'Select Term' });
  await selectTerm.click();
  const term = page.getByRole('option', { name: 'Spring 2027', exact: true });
  await term.click();
  const onboarding = button(page, 'HR Onboarding');
  await report.capture(
    page,
    'Tatyana · HR',
    'Open HR Onboarding for Spring 2027',
    'On the Hiring page, Tatyana selects Spring 2027 and clicks HR Onboarding. The button carries the selected term into the appointments list.',
    onboarding,
    {
      frame: [
        hiring,
        page.locator('mat-toolbar'),
        page.locator('mat-card-header')
      ],
      highlights: [selectTerm, onboarding]
    }
  );
  assert.equal(
    await page.getByRole('button', { name: 'Actions', exact: true }).count(),
    0
  );
  await onboarding.click();
  await page.waitForURL('**/hiring/summary?term=27S');
  page.off('request', record);
  assert.deepEqual(adminRequests, []);
  return page;
}

export async function openUTA(browser) {
  const student = await applyUTA(browser, 'Maya');
  const ina = await actor(browser, 'Ina', '/hiring/1/preferences');
  await preferUTA(ina, 'Maya');
  const lead = await actor(browser, 'Cece', adminPath);
  const id = await issued(lead, '211', 'Maya', null, {
    preference: true,
    expectedLevel: paidUTA
  });
  await student.goto(offersPath);
  await state(student, id, 'Offer Open');
  return { student, ina, lead, id };
}

export async function hiredUTA(browser) {
  const job = await openUTA(browser);
  await action(job.student, job.id, 'Accept');
  const hr = await actor(browser, 'Tatyana', hrPath);
  await hireWithExistingI9(hr, job.id);
  await job.student.reload();
  await state(job.student, job.id, 'Hiring Completed');
  await roster(job.ina, 1, 'Maya', 'Hiring Completed', paidUTA);
  return { ...job, hr };
}

export async function ownOffer(student, id) {
  const { code, data } = await api(student, 'offers/mine');
  assert.equal(code, 200);
  const offer = data.find((row) => row.id === id);
  assert.ok(offer);
  return offer;
}

export async function finishPaid(browser, student, id) {
  const hr = await actor(browser, 'Tatyana', hrPath);
  await hireWithExistingI9(hr, id);
  await student.reload();
  return state(student, id, 'Hiring Completed');
}
