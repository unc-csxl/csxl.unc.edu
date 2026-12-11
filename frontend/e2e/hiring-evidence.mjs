import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { chromium } from 'playwright';

/** @import { Browser, Locator, Page } from 'playwright' */
/** @typedef {'student' | 'instructor' | 'coordinator' | 'hr'} Persona */

const origin = process.env.HIRING_STORY_ORIGIN;
assert.ok(
  origin && new URL(origin).hostname === '127.0.0.1',
  'Use the isolated hiring story runner'
);
export const output = process.env.HIRING_STORY_OUTPUT;
const people = {
  Cece: 1,
  Montek: 2,
  Tatyana: 3,
  Ashleigh: 4,
  Ina: 5,
  Cole: 6,
  Maya: 7,
  Sam: 8,
  Blair: 9,
  Reese: 10,
  Alex: 11,
  Riley: 12,
  Jamie: 13,
  Drew: 14,
  Avery: 15,
  Quinn: 31,
  Pat: 32,
  Lee: 33,
  Jo: 34,
  Devin: 35,
  Robin: 36,
  Jules: 37,
  Zoe: 38,
  Dana: 39
};
export const names = {
  Reese: 'Reese Reader',
  Maya: 'Maya Student',
  Sam: 'Sam Scholar',
  Blair: 'Blair Backup',
  Alex: 'Alex Manual',
  Riley: 'Riley Graduate',
  Jamie: 'Jamie Credit',
  Drew: 'Drew Fellow',
  Avery: 'Avery UTA',
  Quinn: 'Quinn Student',
  Pat: 'Pat Student',
  Lee: 'Lee Student',
  Jo: 'Jo Student',
  Devin: 'Devin Student',
  Robin: 'Robin Student',
  Jules: 'Jules Student',
  Zoe: 'Zoe Student',
  Dana: 'Dana Student'
};
export const pid = (name) => 710000000 + people[name];
export const button = (root, name) =>
  root.getByRole('button', { name, exact: true });
export const status = (card, name) =>
  card.locator('.status').getByText(name, { exact: true });
export const placement = (page, id) =>
  page.locator(':is(.placement,.placement-row)[data-id="' + id + '"]');
export const termPath = '/apply/27S/new_uta';
export const adminPath = '/hiring/admin?term=27S';
export const hrPath = '/hiring/summary?term=27S';

export async function clock(instant) {
  const file = process.env.HIRING_STORY_CLOCK;
  await writeFile(file + '.new', instant);
  await rename(file + '.new', file);
}
export async function resetFixture() {
  const [client, ...args] = JSON.parse(process.env.HIRING_STORY_RESTORE);
  // A finishing HTTP read can deadlock with TRUNCATE. PostgreSQL rolls back
  // the entire fixture restore, so it is safe to retry that specific error.
  for (let attempt = 1; ; attempt++) {
    try {
      execFileSync(client, ['--set=VERBOSITY=verbose', ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'ignore', 'pipe']
      });
      break;
    } catch (error) {
      if (attempt >= 3 || !error.stderr?.includes('40P01:')) throw error;
    }
  }
  await clock('2026-12-07T15:00:00+00:00');
}
export async function rankFirst(ina, applicant, preferred, name) {
  const drag = await applicant.boundingBox(),
    target = await preferred.locator('.drop-list').boundingBox();
  assert.ok(drag && target);
  await ina.mouse.move(drag.x + 12, drag.y + 12);
  await ina.mouse.down();
  await ina.mouse.move(drag.x + 25, drag.y + 20, { steps: 4 });
  await ina.mouse.move(target.x + 30, target.y + 18, { steps: 25 });
  await ina.mouse.up();
  await preferred
    .locator('application-card')
    .getByText(name, { exact: false })
    .waitFor();
}

export async function launch() {
  if (output) await mkdir(output, { recursive: true });
  return chromium.launch({ headless: true });
}
/** @type {Partial<Record<keyof typeof people, Persona>>} */
const staffPersonas = {
  Cece: 'coordinator',
  Montek: 'coordinator',
  Ina: 'instructor',
  Cole: 'instructor',
  Tatyana: 'hr',
  Ashleigh: 'hr'
};
/** @type {WeakMap<Page, Persona>} */
const pagePersonas = new WeakMap();
/** @param {Page} page */
export function screenPersona(page) {
  const persona = pagePersonas.get(page);
  assert.ok(persona, 'Capture the screen of a signed-in story actor');
  return persona;
}

/**
 * Sign the named fixture user into a fresh browser context.
 * @param {Browser} browser
 * @param {keyof typeof people} name
 * @param {string} path
 * @param {{manual?: boolean, at?: string, persona?: Persona,
 *   beforeSignIn?: (page: Page, link: Locator) => Promise<void>}} [options]
 * @returns {Promise<Page>}
 */
export async function actor(
  browser,
  name,
  path,
  {
    manual = false,
    beforeSignIn,
    at = '2026-12-07T15:00:00Z',
    persona = staffPersonas[name] ?? 'student'
  } = {}
) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1280, height: 740 },
    deviceScaleFactor: process.env.HIRING_USER_GUIDES ? 1.5 : 1,
    timezoneId: 'America/New_York',
    reducedMotion: 'reduce'
  });
  await context.route(
    (url) =>
      url.protocol.startsWith('http') &&
      url.origin !== origin &&
      !['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname),
    (route) => route.abort()
  );
  const page = await context.newPage();
  pagePersonas.set(page, persona);
  page.setDefaultTimeout(7500);
  await page.clock.setFixedTime(new Date(at));
  const signIn = (destination) =>
    '/auth/as/' +
    name.toLowerCase() +
    '/' +
    pid(name) +
    '?continue_to=' +
    encodeURIComponent(destination);
  if (manual) {
    await page.goto(path);
    // Substitute only the external UNC SSO interaction with CSXL's development login.
    await page.route(
      (url) => url.pathname === '/auth' && url.searchParams.has('continue_to'),
      async (req) =>
        req.fulfill({
          status: 302,
          headers: {
            Location: signIn(
              new URL(req.request().url()).searchParams.get('continue_to')
            )
          }
        }),
      { times: 1 }
    );
    const signInLink = page.getByRole('link', {
      name:
        path === '/welcome'
          ? /Sign In/i
          : /^Sign in to view your (application and )?offers$/
    });
    await signInLink.waitFor();
    if (beforeSignIn) await beforeSignIn(page, signInLink);
    await signInLink.click();
    await page.waitForURL((url) =>
      path === '/welcome'
        ? url.pathname === '/profile'
        : url.pathname + url.search === path
    );
  } else {
    await page.goto(signIn(path));
    await page.waitForURL(
      (url) => !url.pathname.startsWith('/auth') && url.pathname !== '/gate'
    );
    await page.goto(path);
  }
  return page;
}
export async function api(page, path, method = 'GET', body) {
  return page.evaluate(
    async ({ path, method, body }) => {
      const r = await fetch(
        path.startsWith('/api/') ? path : '/api/hiring/' + path,
        {
          method,
          headers: {
            Authorization: 'Bearer ' + localStorage.getItem('bearerToken'),
            'Content-Type': 'application/json'
          },
          body: body ? JSON.stringify(body) : undefined
        }
      );
      return {
        code: r.status,
        data: r.headers.get('content-type')?.includes('json')
          ? await r.json()
          : await r.text()
      };
    },
    { path, method, body }
  );
}
export function courseRow(page, number) {
  return page
    .locator('tr.example-element-row')
    .filter({ hasText: new RegExp('COMP\\s+' + number + '(?:\\s|$)') });
}
export async function course(page, number) {
  await page.goto(adminPath);
  await courseRow(page, number).click();
  const pane = page.locator('hiring-workspace');
  await pane.getByRole('table', { name: 'Course assignments' }).waitFor();
  return pane;
}
export async function fillTerms(form, level) {
  await form.getByLabel('Hiring level').selectOption({ label: level });
}
export async function draft(page, number, name, level, opts = {}) {
  const workspace = await course(page, number);
  if (opts.preference) await button(workspace, names[name]).click();
  else await button(workspace, '+ Assign TA').click();
  const form = workspace.locator('form').first();
  if (!opts.preference) {
    await form.getByLabel('Assign by PID').fill(String(pid(name)));
    if (opts.beforeLookup) await opts.beforeLookup(form);
    await button(form, 'Look up PID').click();
    if (opts.manual) {
      await form.getByLabel('First name').waitFor();
      const notice = form.getByRole('status');
      await notice
        .getByText('No CSXL account matches PID ' + pid(name) + '.', {
          exact: true
        })
        .waitFor();
      const instructions = await notice.innerText();
      assert.match(
        instructions,
        /enter the student’s first name, last name, and email/
      );
      assert.match(instructions, /Save Draft to create the account/);
      if (opts.newIdentity) await opts.newIdentity(form);
      await form.getByLabel('First name').fill(name);
      await form.getByLabel('Last name').fill(names[name].split(' ')[1]);
      await form
        .getByLabel('Email', { exact: true })
        .fill(name.toLowerCase() + '@example.edu');
    } else await form.getByText(names[name], { exact: true }).waitFor();
  }
  if (opts.expectedLevel) {
    assert.equal(
      await form
        .getByLabel('Hiring level')
        .locator('option:checked')
        .innerText(),
      opts.expectedLevel
    );
  }
  if (level) await fillTerms(form, level);
  if (opts.beforeSave) await opts.beforeSave(form);
  const res = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/hiring/assignment') &&
      r.request().method() === 'POST'
  );
  await button(form, 'Save Draft').click();
  const response = await res;
  assert.equal(response.status(), 200, await response.text());
  const { id } = await response.json();
  const row = await state(page, id, 'Draft');
  if (opts.afterDraft) await opts.afterDraft(row);
  return id;
}
export async function appointmentFilters(page) {
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  return page.getByRole('dialog', { name: 'Filter appointments' });
}
export async function state(page, id, value) {
  const card = placement(page, id);
  await card.waitFor();
  if (
    value === 'Student Accepted' &&
    (await card.evaluate((el) => el.classList.contains('student-offer')))
  ) {
    await card
      .getByRole('heading', { name: /^You accepted the .+ offer$/ })
      .waitFor();
    return card;
  }
  if (value === 'Awaiting I-9') {
    await card.locator('.status[data-state="Awaiting I-9"]').waitFor();
  } else {
    await card
      .locator('.status')
      .filter({ hasText: new RegExp('^' + value + '$') })
      .waitFor();
  }
  return card;
}
const staffLabels = {
  'Complete paid hiring': 'Hired',
  'Initiate I-9': 'Record invitation sent',
  'Edit Draft': 'Edit assignment',
  'Delete Draft': 'Delete draft',
  Send: 'Send offer',
  Extend: 'Extend deadline',
  Withdraw: 'Withdraw offer',
  Reopen: 'Reopen offer'
};
const confirmLabels = {
  Accept: 'Confirm acceptance',
  Decline: 'Confirm decline',
  'Change Hiring Level': 'Save Change',
  'Reassign Course': 'Reassign course',
  'Confirm existing I-9': 'Confirm existing I-9',
  'Complete paid hiring': 'Confirm Student Hired'
};
export async function beginDecision(card, name) {
  await card.waitFor();
  assert.equal(await button(card, 'Review offer').count(), 0);
  const level = await card
    .getByText('Hiring level', { exact: true })
    .locator('..')
    .locator('dd')
    .innerText();
  const accept = button(card, 'Accept offer to serve as a ' + level);
  const decline = button(card, 'Decline offer');
  assert.ok(await accept.isVisible());
  assert.ok(await decline.isVisible());
  await (name === 'Accept' ? accept : decline).click();
  const dialog = card.getByRole('dialog');
  await dialog
    .getByRole('heading', {
      name: new RegExp('^' + name + ' the .+ offer\\?$')
    })
    .waitFor();
  assert.ok(await dialog.evaluate((el) => el.matches(':modal')));
  await dialog.getByText(level, { exact: true }).waitFor();
  await dialog
    .getByText('Your decision is final once you confirm.', { exact: true })
    .waitFor();
  return dialog;
}
export async function chooseMenuItem(trigger, label, onMenu) {
  await trigger.click();
  const menu = trigger.page().getByRole('menu');
  const item = menu.getByRole('menuitem', { name: label, exact: true });
  if (onMenu) {
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    await onMenu(item, trigger);
  }
  await item.click();
}
export async function action(page, id, name, fill = async () => {}, onMenu) {
  const card = placement(page, id);
  const student = ['Accept', 'Decline'].includes(name);
  const label = staffLabels[name] ?? name;
  const directButton = button(card, label);
  if (!student && new URL(page.url()).searchParams.get('tab') === 'payroll') {
    await page.getByRole('tab', { name: 'Appointments' }).click();
  }
  await card.waitFor();
  if (student) await beginDecision(card, name);
  else if (await directButton.isVisible()) {
    if (onMenu) await onMenu(directButton);
    await directButton.click();
  } else {
    const stage = [
      'Initiate I-9',
      'Confirm existing I-9',
      'Record Section 1 signed',
      'Record Section 2 certified',
      'Update I-9 dates'
    ].includes(name);
    await chooseMenuItem(
      card.getByRole('button', {
        name: stage ? /^I-9 actions for / : /^Actions for /
      }),
      label,
      onMenu
    );
  }
  const form = student ? card.getByRole('dialog') : card.locator('form');
  if (await form.getByLabel('First paid workday').count()) {
    await form.locator('input[name="firstWork"]:enabled').waitFor();
  }
  await fill(form);
  const confirm = button(form, confirmLabels[name] ?? 'Confirm ' + label);
  assert.ok(await confirm.isEnabled(), name + ' must be enabled');
  const next = page.waitForResponse(
    (r) =>
      r.url().includes('/api/hiring/') &&
      ['PATCH', 'PUT', 'POST', 'DELETE'].includes(r.request().method())
  );
  const refreshed =
    new URL(page.url()).pathname === '/hiring/summary'
      ? page.waitForResponse(
          (r) =>
            r.request().method() === 'GET' &&
            new URL(r.url()).pathname.startsWith('/api/hiring/summary/')
        )
      : null;
  await confirm.click();
  const res = await next;
  assert.ok(res.ok(), name + ' ' + (await res.text()));
  await form.waitFor({ state: 'detached' });
  if (refreshed) await refreshed;
  return res.json();
}
export async function hireWithExistingI9(page, id, fill = checked) {
  await action(page, id, 'Confirm existing I-9', fill);
  await action(page, id, 'Complete paid hiring');
}
export async function certifyI9(page, id) {
  await action(page, id, 'Record Section 1 signed', checked);
  return action(page, id, 'Record Section 2 certified', checked);
}
export const checked = async (form) => form.getByRole('checkbox').check();
export async function caseAction(page, id, name, fill = async () => {}) {
  if (new URL(page.url()).pathname === '/hiring/summary') {
    await page.getByRole('tab', { name: 'Payroll changes' }).click();
  }
  const card = page.locator('[data-case="' + id + '"]');
  await button(card, name).click();
  const form = card.locator('form');
  await fill(form);
  const next = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/actions')
  );
  await button(form, 'Confirm ' + name).click();
  const res = await next;
  assert.ok(res.ok(), name + ' ' + (await res.text()));
  await form.waitFor({ state: 'detached' });
}
export async function processLevelChange(page, caseId) {
  const card = page.locator('[data-case="' + caseId + '"]');
  assert.equal(await button(card, 'Mark as Processed').count(), 0);
  await caseAction(page, caseId, 'Claim');
  const response = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      r.url().endsWith('/hr/changes/' + caseId + '/actions')
  );
  await button(card, 'Mark as Processed').click();
  const result = await response;
  assert.equal(result.status(), 200, await result.text());
  await page
    .getByRole('status')
    .filter({ hasText: 'Payroll change processed' })
    .waitFor();
}
export async function issued(page, number, name, level, opts = {}) {
  const id = await draft(page, number, name, level, opts);
  await action(
    page,
    id,
    'Send',
    async (form) => {
      if (opts.deadline)
        await form.getByLabel('Respond through (Eastern)').fill(opts.deadline);
      if (opts.beforeSend) await opts.beforeSend(form);
    },
    opts.onSendMenu
  );
  await state(page, id, 'Offer Open');
  return id;
}
