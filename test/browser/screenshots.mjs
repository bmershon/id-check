// Regenerates the README screenshots in docs/screenshots/ from the built index.html, using
// SYNTHETIC passengers only (see fixtures.mjs). Run after UI changes: npm run build && npm run screenshots
import { webkit } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import { makeFixtures, poll } from './fixtures.mjs';

const DOCS = new URL('../../docs/screenshots/', import.meta.url).pathname;
await mkdir(DOCS, { recursive: true });
const APP = new URL('../../index.html', import.meta.url).href;

const SHEET = ['CREW ITINERARY  Trip RCX001   KTEB > KPBI', 'Pax (6)',
  'Jane Quinn Doe (Female - 3/7/81)', 'Anna Maria Eriksson (Female - 8/12/74)', 'Marcus Lee (Male - 6/2/88)',
  'Priya Raman (Female - 11/30/92)', 'Tom Alvarez (Male - 2/14/79)', 'Grace Okafor (Female - 9/9/95)'];

const browser = await webkit.launch();

// One realistic session: sheet photo, two scans that match, one stranger, a hand check with a DOB
// that doesn't match the sheet, and a clean hand check. Two passengers still expected.
async function session(ctx) {
  const f = await makeFixtures(ctx, SHEET);
  const page = await ctx.newPage();
  await page.goto(APP);
  await page.setInputFiles('#sheet-photo', f.sheet);
  if (!await poll(page, () => /passengers/.test(document.getElementById('sheet-count').textContent) && !document.querySelector('#sheet-status .busy'))) throw new Error('sheet OCR timed out');
  for (const id of [f.dl, f.p1, f.p2]) {
    await page.evaluate(() => document.getElementById('banner').classList.remove('on'));
    await page.setInputFiles('#id-photo', id);
    if (!await poll(page, () => { const b = document.getElementById('banner'); return b.classList.contains('on') && !/Reading/.test(b.textContent); })) throw new Error('ID read timed out');
  }
  await page.click('#l-wait li:has-text("Lee, Marcus") [data-act=checkid]');
  await page.fill('#ed-dob', '06/12/1988');
  await page.click('#ed-form button[type=submit]');
  await page.click('#l-wait li:has-text("Raman, Priya") [data-act=checkid]');
  await page.click('#ed-form button[type=submit]');
  await page.evaluate(() => window.scrollTo(0, 0));
  return page;
}

const shot = (page, name, opts = {}) => page.screenshot({ path: DOCS + name, ...opts });

// Phone, light
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'light' });
  const page = await session(ctx);
  await shot(page, 'phone-top.png');
  // Element shots scroll the page; keep the sticky header from being drawn over them.
  await page.addStyleTag({ content: 'header { position: static !important; }' });
  await page.locator('main > .col').nth(1).screenshot({ path: DOCS + 'phone-lists.png' });
  await page.locator('#report-sec').screenshot({ path: DOCS + 'phone-report.png' });
  await page.addStyleTag({ content: 'header { position: sticky !important; }' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#l-wait li:has-text("Alvarez, Tom") [data-act=checkid]');
  await shot(page, 'phone-check-id.png');
  await page.click('#ed-cancel');
  // Tap a scanned passenger: everything read from their ID
  await page.click('#l-ok span.tap:has-text("Doe, Jane")');
  await shot(page, 'phone-details.png');
  await ctx.close();
}
// Phone, dark
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  const page = await session(ctx);
  await shot(page, 'phone-dark.png');
  await ctx.close();
}
// Tablet / laptop
{
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, colorScheme: 'light' });
  const page = await session(ctx);
  await shot(page, 'tablet.png', { fullPage: true });
  await ctx.close();
}
await browser.close();
console.log('screenshots written to docs/screenshots/');
