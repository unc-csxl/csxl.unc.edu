import assert from 'node:assert/strict';
import { join } from 'node:path';
import { escape, print, publishPrepared } from './hiring-report.mjs';

const rich = (s) => escape(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const css = `
  .guide {font:11.4pt/1.35 Roboto,Arial,sans-serif;color:#172d3a;padding:9mm 11mm}
  .guide .running {display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #b6c8d0;padding-bottom:2mm;font-size:9pt;color:#385867}
  .guide .running a {color:inherit;text-decoration:none}
  .guide .eyeline {margin:4mm 0 1mm;font-weight:700;font-size:11pt;color:#285a70}
  .guide h2 {font-size:23pt;line-height:1.12;margin:0 0 2.5mm}
  .guide .directions {margin:0 0 2mm;padding-left:6mm}
  .guide .directions li {padding-left:1mm;margin-bottom:1.1mm}
  .guide .directions li::marker {font-weight:bold;color:#2a6075}
  .guide .directions.single {padding-left:0;list-style:none}
  .guide .figures {display:flex;gap:5mm;flex:1;min-height:0;margin-top:2mm}
  .guide figure {min-width:0;display:flex;flex-direction:column;gap:1.5mm}
  .guide .frame {flex:1;min-height:0;min-width:0;display:flex;align-items:center;justify-content:center;background:#f8fafb;border:1px solid #d5e0e5;padding:2mm}
  .guide .frame img {width:auto;height:auto;max-width:100%;max-height:100%}
  .guide .figures.strip {flex:none}
  .guide .strip .frame img {width:100%}
  .guide .figures.stacked {flex-direction:column;gap:2.5mm}
  .guide .stacked figure,.guide .email-layout figure {display:grid;grid-template-columns:minmax(0,1fr) 47mm;gap:4mm;align-items:center}
  .guide .stacked .frame {height:100%}
  .guide .stacked .wide-screen {flex:.43}
  .guide figcaption {font-size:9.4pt;line-height:1.25}
  .guide .legend {display:grid;grid-template-rows:repeat(4,auto);grid-auto-flow:column;grid-auto-columns:1fr;gap:1mm 6mm;list-style:none;counter-reset:callout;padding:0;margin:2mm 0 0;font-size:10pt}
  .guide .legend li {counter-increment:callout;display:grid;grid-template-columns:5mm 1fr;gap:2mm;align-items:baseline}
  .guide .legend li::before {content:counter(callout);border-radius:50%;background:#00575a;color:white;text-align:center;font:bold 9pt/5mm Arial,sans-serif}
  .guide .ref-table {width:100%;border-collapse:collapse;margin-top:2mm;font-size:11.2pt;line-height:1.32}
  .guide .ref-table th {text-align:left;color:white;background:#264f60}
  .guide .ref-table td,.guide .ref-table th {padding:2.1mm 3mm;vertical-align:top;border-bottom:1px solid #c7d6db}
  .guide .ref-table td:first-child {width:26%;font-weight:bold}
  .guide .ref-table tr:nth-child(even) td {background:#f2f5f7}
  .guide .warning {background:#fff1d2;color:#4d300b;border-left:1.5mm solid #ad6410;margin:0 0 2.8mm;padding:2.8mm 4mm;font-weight:700}
  .guide .email-layout {display:flex;flex-direction:column;gap:4mm;min-height:0;margin-top:2mm}
  .guide .email-layout figure {flex:none}
  .guide .email-layout img {width:100%;height:auto}
  .guide .letter {background:#f3f6f8;padding:3.8mm 5mm;border-left:1mm solid #527e91}
  .guide .letter h3 {font-size:14pt;margin:0 0 3mm}
  .guide .letter p {max-width:200mm;margin:0 0 2.5mm}
  .guide .letter p:last-child {margin-bottom:0}
  .guide .cover-body {display:grid;grid-template-columns:1fr 1.07fr;gap:12mm;align-items:center;flex:1}
  .guide.cover h1 {font-size:39pt;letter-spacing:-.8pt;color:#183846;margin:2mm 0 5mm}
  .guide.cover .introduction {font-size:16pt;color:#385867;line-height:1.4}
  .guide.cover .cover-term {font-size:11pt;color:#285a70;font-weight:700}
  .guide.cover .index {padding:4mm 6mm;background:white;border:1px solid #c4d3d9;border-radius:3mm}
  .guide.cover .index h2 {font-size:18pt;margin-bottom:3mm}
  .guide.cover .index a {display:flex;gap:4mm;justify-content:space-between;padding:1.8mm 0;border-top:1px solid #d6e2e6;color:#224d62;font-weight:bold;text-decoration:none}
  .guide.cover .index a.minor {font-size:9.8pt;font-weight:400;border:0;padding:.7mm 0 .7mm 3mm}
  .guide.cover footer {font-size:9.7pt;color:#385867;max-width:225mm}
  .guide .text-only {max-width:235mm;margin-top:5mm;font-size:15pt;line-height:1.45}
  .guide .text-only li {margin-bottom:5mm}
`;

function header(title, n, count) {
  return `<header class="running"><span>UNC Computer Science · CSXL · ${escape(title)}</span><span>${n > 1 ? '<a href="#contents">Contents</a> · ' : ''}Page ${n} of ${count}</span></header>`;
}

function cover(guide) {
  const link = (text, first, sub = false) =>
    `<a class="${sub ? 'minor' : ''}" href="#page-${first}"><span>${escape(text)}</span><span>${first}</span></a>`;
  const entries = guide.sections
    .map((part, i) => {
      const children = part.pages.filter(
        (p, j) => p.subsection && p.subsection !== part.pages[j - 1]?.subsection
      );
      return (
        link(i + 1 + '. ' + part.title, part.pages[0].number) +
        children
          .map((p, j) =>
            link(i + 1 + '.' + (j + 1) + ' ' + p.subsection, p.number, true)
          )
          .join('')
      );
    })
    .join('');
  return `<section id="contents" class="page guide cover">${header(guide.title, 1, guide.pageCount)}
    <div class="cover-body"><div><p class="cover-term">Spring 2027 · Teaching assistant hiring</p><h1>${escape(guide.title)}</h1><p class="introduction">${escape(guide.summary)}</p></div>
    <nav class="index" aria-label="Contents"><h2>Contents</h2>${entries}</nav></div>
    <footer>Screenshots use sample students and appointments.</footer></section>`;
}

function wideScreen({ png }) {
  // A short table row needs the page width for its column labels to stay legible.
  return png.readUInt32BE(16) / png.readUInt32BE(20) >= 3.5;
}

function figure(screen) {
  assert.ok(screen.png?.length, screen.heading);
  return `<figure class="${wideScreen(screen) ? 'wide-screen' : ''}"><div class="frame"><img alt="${escape(screen.heading)}" src="data:image/png;base64,${screen.png.toString('base64')}"></div>
    <figcaption>${rich(screen.caption)}${screen.legend ? '<ol class="legend">' + screen.legend.map((label) => '<li><span>' + rich(label) + '</span></li>').join('') + '</ol>' : ''}</figcaption></figure>`;
}

function guidePage(guide, section, sectionNumber, p) {
  const instructions = p.instructions.length
    ? `<ol class="directions ${p.instructions.length === 1 ? 'single' : ''} ${!p.screens.length && !p.table ? 'text-only' : ''}">${p.instructions.map((s) => '<li>' + rich(s) + '</li>').join('')}</ol>`
    : '';
  const table = p.table
    ? `<table class="ref-table"><thead><tr>${p.columns.map((s) => '<th scope="col">' + escape(s) + '</th>').join('')}</tr></thead><tbody>${p.table.map((row) => '<tr>' + row.map((s) => '<td>' + rich(s) + '</td>').join('') + '</tr>').join('')}</tbody></table>`
    : '';
  const figures = p.screens.map(figure).join('');
  const needsWidth = p.screens.some(
    (screen) => screen.menuItem || wideScreen(screen)
  );
  const layout = needsWidth
    ? p.screens.length > 1
      ? ' stacked'
      : ' strip'
    : '';
  const visual = p.letter
    ? `<div class="email-layout">${figures}<div class="letter"><h3>Sample email</h3>${p.letter.map((s) => '<p>' + rich(s) + '</p>').join('')}</div></div>`
    : figures
      ? `<div class="figures${layout}">${figures}</div>`
      : '';
  return `<section class="guide page" id="page-${p.number}">${header(guide.title, p.number, guide.pageCount)}
    <p class="eyeline">Section ${sectionNumber} · ${escape(section.title)}${p.subsection ? ' / ' + escape(p.subsection) : ''}</p>
    <h2>${escape(p.title)}</h2>${p.intro ? '<p class="introduction">' + rich(p.intro) + '</p>' : ''}${p.warning ? '<p class="warning">' + escape(p.warning) + '</p>' : ''}${instructions}${table}${visual}</section>`;
}

export async function publishUserGuides(browser, guides) {
  const page = await browser.newPage();
  const ready = [];
  try {
    for (const guide of guides) {
      const filename = guide.key + '-user-guide.pdf';
      const source = join(process.env.HIRING_STORY_WORK, filename);
      const pages = guide.sections.flatMap((s, i) =>
        s.pages.map((p) => guidePage(guide, s, i + 1, p))
      );
      await print(
        page,
        'Spring 2027 · ' + guide.title,
        cover(guide) + pages.join(''),
        guide.pageCount,
        source,
        { css, outline: true }
      );
      // A PDF can have the right number of pages and still clip a long table.
      for (const section of await page.locator('.guide').all()) {
        assert.ok(
          await section.evaluate(
            (el) => el.scrollHeight <= el.clientHeight + 1
          ),
          guide.title + ' page overflow'
        );
      }
      ready.push({ filename, source });
    }
    await publishPrepared(ready);
  } finally {
    await page.close();
  }
}
