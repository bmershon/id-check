// End-to-end smoke test with SYNTHETIC data: trip-sheet photo -> license barcode -> passports -> report.
// Also fails loudly on any network request or CSP violation. Run: npm run e2e [-- webkit|chromium]
import { webkit, chromium } from 'playwright-core';
import { makeFixtures, OUT } from './fixtures.mjs';

const which = process.argv[2] || 'chromium';
const browser = which === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });

await makeFixtures(ctx);

const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) errors.push('NETWORK: ' + r.url()); });
await page.goto(new URL('../../index.html', import.meta.url).href);

const poll = async (fn) => { for (let i = 0; i < 600; i++) { if (await page.evaluate(fn)) return; await new Promise(r => setTimeout(r, 100)); } console.log("TIMEOUT", await page.textContent("#sheet-status"), await page.textContent("#banner"), errors); process.exit(1); };
const t0 = Date.now();
await page.setInputFiles('#sheet-photo', OUT + 'sheet.png');
await poll(() => /passengers/.test(document.getElementById('sheet-count').textContent));
console.log(`[${which}] sheet OCR ${Date.now() - t0}ms ->\n` + (await page.textContent('#report')).split('\n\nADD TO TRIP')[0].split('\n').slice(1).join('\n'));

const scan = async (f) => {
  await page.evaluate(() => { const b = document.getElementById('banner'); b.className = 'banner'; b.textContent = ''; });
  await page.setInputFiles('#id-photo', f);
  await poll(() => { const b = document.getElementById('banner'); return b.classList.contains('on') && !/Reading/.test(b.textContent); });
  console.log(`  ${f.split('/').pop()}: ${await page.textContent('#banner')}`);
};
await scan(OUT + 'dl.png'); await scan(OUT + 'p1.png'); await scan(OUT + 'p2.png');
// John Smith is not on the manifest: confirm from the banner's one-tap button
await page.click('#banner [data-act=add]');
console.log('  after banner add: ' + await page.textContent('#banner'));
await scan(OUT + 'dl.png');
// Editor: fix a scanned name, and add a passenger by hand with a keypad-typed birth date.
await page.click('#l-add [data-edit]');
await page.fill('#ed-first', 'Jon');
await page.click('#ed-form button[type=submit]');
await page.click('#add-person');
await page.fill('#ed-name', 'Zed Test');
await page.click('#editor [data-sex=M]');
await page.locator('#ed-dob').pressSequentially('01021990');
console.log('  dob field shows: ' + await page.inputValue('#ed-dob'));
await page.click('#ed-form button[type=submit]');
// Check ID by hand for Ben Franklin: prefilled from the sheet; a wrong DOB lands in "Check these".
await page.click('#l-wait li:has-text("Franklin, Ben") [data-act=checkid]');
console.log('  prefilled: ' + [await page.inputValue('#ed-first'), await page.inputValue('#ed-last'), await page.inputValue('#ed-dob')].join(' | '));
await page.fill('#ed-dob', '01/18/1956');
await page.click('#ed-form button[type=submit]');
console.log('  check-these: ' + (await page.textContent('#l-check')).replace(/\s+/g, ' ').trim());
await page.click('#l-check [data-act=accept]');
// Zed was added by hand (joining, not on the manifest): check their ID -> must be reported under ADD TO TRIP.
await page.click('#l-wait li:has-text("Test, Zed") [data-act=checkid]');
await page.click('#ed-form button[type=submit]');
console.log('  status: ' + await page.textContent('#sheet-status'));
// Type in an ID from scratch for someone not on the sheet
await page.click('#type-id');
await page.fill('#ed-first', 'Mia'); await page.fill('#ed-last', 'Walk');
await page.click('#editor [data-sex=F]');
await page.locator('#ed-dob').pressSequentially('05052005');
await page.click('#ed-form button[type=submit]');
// ...not on the manifest either: confirm from the Check these list
await page.click('#l-check li:has-text("Walk, Mia") [data-act=add]');
console.log('report:\n' + await page.textContent('#report'));
console.log('tally: ' + await page.textContent('#tally'));
await page.screenshot({ path: OUT + `shot-${which}.png`, fullPage: true });
const bad = errors.filter((e) => !/Estimating resolution/.test(e));
console.log('errors:', bad.length ? bad : 'none');
const report = await page.textContent('#report');
const pass = !bad.length && /DID NOT SHOW \(0\)\nNone/.test(report) && /ADD TO TRIP \(3\)\nSmith, Jon \(Male - 1\/1\/1990\)\nTest, Zed \(Male - 1\/2\/1990\)\nWalk, Mia \(Female - 5\/5\/2005\)/.test(report);
console.log(pass ? 'PASS' : 'FAIL');
process.exitCode = pass ? 0 : 1;
await browser.close();
