// Scores the app on REAL local samples in training-data/ (gitignored). Prints only pass/fail and counts,
// never names or dates. Run: npm run eval-real [-- webkit|chromium]
// Runs the REAL local samples through the built app. Prints only pass/fail + counts — never names/dates.
import { webkit, chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { parseSheet, parseSheetLine, normName, formatEntry } from '../../src/parse.js';
const TD = new URL('../../training-data/', import.meta.url).pathname;
const gt = JSON.parse(await readFile(TD + 'ground-truth.json', 'utf8'));
const which = process.argv[2] || 'webkit';
const browser = which === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext();
const open = async () => {
  const p = await ctx.newPage();
  p.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) console.log('NETWORK!', r.url()); });
  await p.goto(new URL('../../index.html', import.meta.url).href);
  p.poll = async (fn) => { for (let i = 0; i < 1200; i++) { if (await p.evaluate(fn)) return true; await new Promise(r => setTimeout(r, 100)); } return false; };
  return p;
};
const truth = gt.pax.map((l) => parseSheetLine(l.replace(/\)\s*([A-Za-z].*)$/, ')'))).filter(Boolean);
const key = (e) => normName(e.name).split(' ').filter(Boolean);

// --- sheets
const allFound = new Set();
for (const f of Object.keys(gt.sheets)) {
  const p = await open();
  const t0 = Date.now();
  await p.setInputFiles('#sheet-photo', TD + f);
  await p.poll(() => /passengers|No names|Could not/.test(document.getElementById('sheet-count').textContent + document.getElementById('sheet-status').textContent));
  const text = (await p.textContent('#report')).split('\n\nADD TO TRIP')[0].split('\n').slice(1).join('\n');
  const got = parseSheet(text);
  let nameOk = 0, fullOk = 0, exact = 0;
  for (const g of got) {
    const t = truth.find((x) => { const a = key(x), b = key(g); return a.length && a.every((w) => b.includes(w)) || (a[0] === b[0] && a.at(-1) === b.at(-1)); });
    if (t) { nameOk++; if (normName(t.name) === normName(g.name)) exact++; allFound.add(truth.indexOf(t)); if (t.dob === g.dob && t.sex === g.sex) fullOk++; }
  }
  const unsure = await p.locator('#l-wait .tag').count();
  console.log(`[${which}] sheet ${f.slice(0, 8)}: ${got.length} lines read, ${nameOk} match a passenger by name, ${exact} with the name exactly right, ${fullOk} also exact sex+DOB, ${got.length - nameOk} junk/unmatched, ${unsure} flagged check-spelling (${Date.now() - t0}ms)`);
  await p.close();
}
console.log(`[${which}] passengers found across both sheets: ${allFound.size}/${truth.length}`);

// --- any photo in training-data/ with a same-named .txt answer key (one "Name (Sex - m/d/yy)" per line)
for (const f of (await (await import('node:fs/promises')).readdir(TD)).filter((f) => /\.(jpe?g|png|heic)$/i.test(f))) {
  const keyFile = TD + f.replace(/\.\w+$/, '.txt');
  let key;
  try { key = (await readFile(keyFile, 'utf8')).split('\n').map(parseSheetLine).filter(Boolean); } catch { continue; }
  const p = await open();
  const t0 = Date.now();
  await p.setInputFiles('#sheet-photo', TD + f);
  await p.poll(() => /passengers|No names|Could not/.test(document.getElementById('sheet-count').textContent + document.getElementById('sheet-status').textContent) && !document.querySelector('#sheet-status .busy'));
  const got = parseSheet((await p.textContent('#report')).split('\n\nADD TO TRIP')[0].split('\n').slice(1).join('\n'));
  const k = (e) => normName(e.name) + '|' + e.dob + '|' + e.sex;
  const exact = key.filter((t) => got.some((g) => k(g) === k(t))).length;
  const status = await p.textContent('#sheet-status');
  console.log(`[${which}] keyed sheet ${f}: ${exact}/${key.length} exact, ${got.length - exact} extra/wrong (${Date.now() - t0}ms) — app says: ${status.split('.')[0]}`);
  await p.close();
}

// --- IDs
const idCase = async (label, file, exp) => {
  const p = await open();
  await p.setInputFiles('#id-photo', TD + file);
  await p.poll(() => { const b = document.getElementById('banner'); return b.classList.contains('on') && !/Reading/.test(b.textContent); });
  const rep = await p.textContent('#report');
  const line = rep.split('ADD TO TRIP')[1]?.split('\n').slice(1).find(Boolean) || '';
  const got = parseSheetLine(line);
  const ok = got && got !== null && line !== 'None';
  const diffs = !ok ? ['not read'] : [
    normName(got.name) === normName([exp.first, exp.middle, exp.last].join(' ')) ? null : 'name',
    got.dob === parseSheetLine(`X Y (${exp.sex === 'F' ? 'Female' : 'Male'} - ${exp.dob})`).dob ? null : 'dob',
    got.sex === exp.sex ? null : 'sex',
  ].filter(Boolean);
  console.log(`[${which}] ${label} ${file.slice(0, 8)}: ${diffs.length ? 'FAIL (' + diffs.join(', ') + ')' : 'ok'}`);
  await p.close();
};
await idCase('license back', gt.license.back, gt.license);
for (const f of gt.passport.photos) await idCase('passport', f, gt.passport);
await browser.close();
