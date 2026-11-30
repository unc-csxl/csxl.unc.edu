import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { output, screenPersona } from './hiring-evidence.mjs';

// Headless screenshots omit the system pointer. Place it at the Playwright
// hover point so readers can identify the highlighted Material menu item.
const pointer =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="18" viewBox="0 0 13 18"><path d="M1 1v14l3.5-3 2.5 5 2.4-1-2.4-5h5z" fill="#202124" stroke="white" stroke-width="1.3" stroke-linejoin="round"/></svg>';
const menuPointerStyle = `[role="menuitem"]:hover::after {
  content: ""; position: absolute; pointer-events: none;
  right: 3px; top: 50%; width: 13px; height: 18px;
  background: url("data:image/svg+xml,${encodeURIComponent(pointer)}") no-repeat;
}`;

// Locate the closest useful screenshot boundary again if Angular refreshes a row.
const guideRegions = [
  'self::dialog[@open]',
  'self::mat-dialog-container',
  'self::course-card',
  'contains(concat(" ", normalize-space(@class), " "), " case ")',
  '@aria-label="HR appointment queue"',
  '@aria-label="Course assignments"',
  '@aria-label="Course hiring roster"'
].join(' or ');

async function guideScreenshot(page, focus, menuItem, options) {
  if (menuItem) {
    // Include the menu's on-screen context and keep small menu text at a natural scale.
    const menu = focus.locator('xpath=ancestor::*[@role="menu"][1]');
    const box = await menu.boundingBox();
    assert.ok(box, 'The highlighted menu must be visible');
    const viewport = page.viewportSize();
    const width = Math.min(
      viewport.width,
      Math.max(420, Math.ceil(box.width + 96))
    );
    const height = Math.min(
      viewport.height,
      Math.max(200, Math.ceil(box.height + 92))
    );
    const x = Math.max(
      0,
      Math.min(
        viewport.width - width,
        Math.round(box.x + (box.width - width) / 2)
      )
    );
    const y = Math.max(
      0,
      Math.min(
        viewport.height - height,
        Math.round(box.y + (box.height - height) / 2)
      )
    );
    return page.screenshot({ ...options, clip: { x, y, width, height } });
  }
  const region = focus.locator(`xpath=ancestor-or-self::*[${guideRegions}][1]`);
  return ((await region.count()) ? region : page).screenshot(options);
}

export const escape = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const styles = `
  @page {size:A4 landscape;margin:0}
  * {box-sizing:border-box}
  body {margin:0;font:12pt Arial,sans-serif;color:#172d3a}
  .page {width:297mm;height:210mm;padding:10mm 13mm;display:flex;flex-direction:column;break-after:page}
  .page:last-child {break-after:auto}
  .folio {display:flex;align-items:baseline;justify-content:space-between;gap:12px;border-bottom:1px solid #a9bbc6;padding:0 0 6px;color:#34556a;font-size:10pt}
  .folio span:last-child {white-space:nowrap}
  h1,h2,p {margin:0}
  h1 {font-size:32pt;line-height:1.05}
  h2 {font-size:19pt;margin:8px 0 3px}
  .actor {color:#30475a}
  .narrative {line-height:1.3;margin-bottom:6px}
  .address {font-size:9pt;margin:0 0 6px;color:#34556a;overflow-wrap:anywhere}
  .address span {font-family:monospace}
  figure {flex:1;min-height:0;margin:0}
  img {display:block;object-fit:contain;object-position:center top;width:100%;height:100%}
  .cover,.chapter-title {background:#edf3f7}
  .chapter-title main {margin:auto 0;border-left:5px solid #427391;padding-left:10mm}
  .chapter-title h1 {font-size:38pt;max-width:235mm;margin:4mm 0 8mm}
  .chapter-title .context {font-size:17pt;line-height:1.4;color:#34556a;max-width:228mm}
  .chapter-title .people {margin-top:8mm;font-size:12pt;color:#34556a}
  .cover main {border-left:5px solid #427391;padding-left:10mm;margin:auto 0}
  .cover h1 {font-size:47pt;margin:4mm 0}
  .term {font-weight:700;color:#365e76;font-size:18pt}
  .cover main p:last-child {max-width:180mm;font-size:16pt;line-height:1.45;color:#34556a}
  .cover footer {color:#34556a;font-size:11pt}
  .contents h1 {margin:5mm 0 3mm}
  .contents table {width:100%;border-collapse:collapse}
  .contents th {text-align:left;font-size:10pt;color:#34556a;border-bottom:1.5px solid #7291a6}
  .contents td,.contents th {padding:2.2mm 2mm}
  .contents td {border-bottom:1px solid #d6e0e6}
  .contents td:first-child {width:18mm;color:#48697e;font-variant-numeric:tabular-nums}
  .contents td:last-child,.contents th:last-child {width:30mm;text-align:right;font-variant-numeric:tabular-nums}
  .contents footer {margin-top:auto;font-size:10pt;color:#34556a}
`;
function folio(label, page) {
  return `<header class="folio"><span>${escape(label)}</span><span>Page ${page}</span></header>`;
}
export async function print(
  page,
  title,
  html,
  count,
  path,
  { css = '', outline = false } = {}
) {
  await page.emulateMedia({ media: 'print' });
  await page.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(title)}</title><style>${styles}\n${css}</style></head><body>${html}</body></html>`
  );
  await page.evaluate(() =>
    Promise.all([...document.images].map((image) => image.decode()))
  );
  const pdf = await page.pdf({
    printBackground: true,
    preferCSSPageSize: true,
    tagged: true,
    outline
  });
  assert.equal(
    (pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length,
    count,
    title
  );
  const temp = path + '.' + randomUUID() + '.tmp';
  await writeFile(temp, pdf);
  await rename(temp, path);
}

export class Report {
  /**
   * @param {string} slug
   * @param {string} title
   */
  constructor(slug, title) {
    this.slug = slug;
    this.title = title;
    this.steps = [];
  }
  actionMenu(name) {
    return async (item, trigger) => {
      const page = item.page();
      const student = (await trigger.getAttribute('aria-label')).replace(
        /^Actions for /,
        ''
      );
      const course = (
        await page
          .locator('tr.example-expanded-row')
          .getByRole('cell')
          .first()
          .innerText()
      ).trim();
      const label = (await item.innerText()).trim();
      await this.capture(
        page,
        name + ' · hiring coordinator',
        'Choose ' + label + ' for ' + student + ' in ' + course,
        name +
          ' opens the Actions ellipsis on ' +
          student +
          '’s row in ' +
          course +
          ' and hovers over ' +
          label +
          '.',
        item
      );
    };
  }
  /**
   * Record the visible action and its actor for a story or user guide.
   * @param {import('playwright').Page} page
   * @param {string} actor
   * @param {string} heading
   * @param {string} narrative
   * @param {import('playwright').Locator} focus
   * @returns {Promise<void>}
   */
  async capture(page, actor, heading, narrative, focus) {
    await focus.waitFor({ state: 'visible' });
    const url = page.url();
    assert.equal(new URL(url).origin, process.env.HIRING_STORY_ORIGIN);
    const step = {
      persona: screenPersona(page),
      actor,
      heading,
      narrative,
      url
    };
    if (output) {
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
    }
    const menuItem = (await focus.getAttribute('role')) === 'menuitem';
    if (menuItem) {
      const box = await focus.boundingBox();
      await focus.hover({ position: { x: box.width - 16, y: box.height / 2 } });
      assert.ok(await focus.evaluate((el) => el.matches(':hover')), heading);
      step.menuItem = (await focus.innerText()).trim();
    } else if (output) {
      await focus.evaluate((el) =>
        el.scrollIntoView({ block: 'center', behavior: 'instant' })
      );
    }
    if (step.persona === 'coordinator') {
      step.dialogAction = await focus.evaluate((el) =>
        el.closest('.placement-row dialog[open]')?.getAttribute('aria-label')
      );
    }
    if (output) {
      step.url = page.url();
      const options = {
        animations: 'disabled',
        style: menuItem ? menuPointerStyle : undefined
      };
      // In the compact guides, capture dialogs, menus and tables at their actual
      // bounds. Keep the surrounding page for navigation and dashboard views.
      step.png = process.env.HIRING_USER_GUIDES
        ? await guideScreenshot(page, focus, menuItem, options)
        : await page.screenshot(options);
    }
    this.steps.push(step);
  }
}

// A filtered run publishes its original multi-actor journey as a standalone excerpt.
export async function publishExcerpt(browser, report) {
  const page = await browser.newPage();
  try {
    await printChapter(
      page,
      'Teaching assistant hiring',
      report,
      1,
      join(output, report.slug + '.pdf')
    );
  } finally {
    await page.close();
  }
}

async function printChapter(page, bookTitle, chapter, firstPage, path) {
  const { slug, title, context, steps, extra } = chapter;
  assert.ok(steps.length, title);
  const people = [...new Set(steps.map((s) => s.actor.split(' · ')[0]))].join(
    ', '
  );
  const number = slug.split('-')[0];
  const label = (extra ? 'Additional case ' : 'Story ') + number;
  const titlePage = `<section class="page chapter-title">
    ${folio('Spring 2027 · ' + bookTitle, firstPage)}
    <main><p class="term">${escape(label)}</p><h1>${escape(title)}</h1>
    ${context ? '<p class="context">' + escape(context) + '</p>' : ''}
    <p class="people">On screen with ${escape(people)}</p></main></section>`;
  const evidence = steps.map(
    (s, i) => `<section class="page">
    ${folio(bookTitle + ' · ' + label + ' · ' + title, firstPage + i + 1)}
    <h2>${escape(s.heading)}</h2>
    <p class="narrative"><b class="actor">${escape(s.actor)}</b> — ${escape(s.narrative)}</p>
    <div class="address"><b>Browser URL</b> <span>${escape(s.url)}</span></div>
    <figure><img alt="${escape(s.heading)}" src="data:image/png;base64,${s.png.toString('base64')}"></figure></section>`
  );
  await print(
    page,
    title,
    titlePage + evidence.join(''),
    steps.length + 1,
    path
  );
}

function contentsPages(chapters) {
  const result = [];
  for (const extra of [false, true]) {
    const group = chapters.filter((c) => c.extra === extra);
    for (let i = 0; i < group.length; i += 12) {
      const section = extra ? 'Additional cases' : 'Stories';
      result.push({
        title: 'Contents · ' + section + (i ? ', continued' : ''),
        chapters: group.slice(i, i + 12)
      });
    }
  }
  return result;
}

async function printBook(browser, book, work) {
  const directory = join(work, book.key);
  await mkdir(directory, { recursive: true });
  const { title, summary, chapters } = book;
  const sections = contentsPages(chapters);
  const page = await browser.newPage();
  try {
    let firstPage = 2 + sections.length;
    const index = [];
    for (const chapter of chapters) {
      const { slug, title: chapterTitle, steps } = chapter;
      await printChapter(
        page,
        title,
        chapter,
        firstPage,
        join(directory, slug + '.pdf')
      );
      const pageCount = steps.length + 1;
      index.push({
        slug,
        title: chapterTitle,
        firstPage,
        pageCount,
        steps: steps.map(({ heading, actor, url }) => ({ heading, actor, url }))
      });
      firstPage += pageCount;
    }
    const pages = new Map(index.map((entry) => [entry.slug, entry]));
    const cover = `<section class="page cover">
      ${folio('UNC Computer Science · Experience Labs', 1)}
      <main><p class="term">Spring 2027 · Teaching assistant hiring</p><h1>${escape(title)}</h1><p>${escape(summary)}</p></main>
      <footer>Walkthroughs use synthetic students, appointments, and payroll records.</footer></section>`;
    const contents = sections.map((section, i) => {
      const rows = section.chapters
        .map(({ slug, title }) => {
          const { firstPage, pageCount } = pages.get(slug);
          return `<tr data-slug="${escape(slug)}"><td>${escape(slug)}</td><td>${escape(title)}</td><td>${firstPage}–${firstPage + pageCount - 1}</td></tr>`;
        })
        .join('');
      return `<section class="page contents" data-index="${i + 1}">
        ${folio('Spring 2027 · ' + title, i + 2)}<h1>${escape(section.title)}</h1>
        <table><thead><tr><th>Story</th><th>Workflow</th><th>Pages</th></tr></thead><tbody>${rows}</tbody></table>
        <footer>Select a story to jump to its opening page.</footer></section>`;
    });
    const front = join(directory, 'contents.pdf');
    await print(
      page,
      title,
      cover + contents.join(''),
      1 + sections.length,
      front
    );
    // Chromium reports top-left CSS coordinates. PDF links use a bottom-left origin.
    const links = await page.locator('tr[data-slug]').evaluateAll((rows) =>
      Object.fromEntries(
        rows.map((row) => {
          const section = row.closest('section');
          const p = section.getBoundingClientRect(),
            r = row.getBoundingClientRect();
          return [
            row.dataset.slug,
            {
              page: Number(section.dataset.index),
              rect: [
                (r.left - p.left) / p.width,
                (p.bottom - r.bottom) / p.height,
                (r.right - p.left) / p.width,
                (p.bottom - r.top) / p.height
              ]
            }
          ];
        })
      )
    );
    const filename = book.key + '-stories.pdf';
    execFileSync(
      process.env.HIRING_STORY_PYTHON,
      ['-m', 'backend.test.hiring_stories.report', directory, filename],
      {
        input: JSON.stringify({ title, chapters: index, links }),
        stdio: ['pipe', 'inherit', 'inherit']
      }
    );
    return { filename, source: join(directory, filename) };
  } finally {
    await page.close();
  }
}

export async function publishBooks(browser, books) {
  // Keep intermediate PDFs private to the runner. Publish only after all four validate.
  const ready = [];
  for (const book of books)
    ready.push(await printBook(browser, book, process.env.HIRING_STORY_WORK));
  await publishPrepared(ready);
}

export async function publishPrepared(ready) {
  for (const { filename, source } of ready) {
    const dest = join(output, filename);
    const temp = dest + '.' + randomUUID() + '.tmp';
    try {
      await copyFile(source, temp);
      await rename(temp, dest);
    } finally {
      await rm(temp, { force: true });
    }
  }
}
