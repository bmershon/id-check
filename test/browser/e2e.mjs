// End-to-end smoke test with SYNTHETIC data: trip-sheet photo -> license barcode -> passports -> report.
// Also fails loudly on any network request or CSP violation. Run: npm run e2e [-- webkit|chromium]
import { webkit, chromium } from 'playwright-core';
import { writeFile, mkdir } from 'node:fs/promises';
import { writeBarcode } from 'zxing-wasm/writer';
import { checkDigit as cd, parseMrz } from '../../src/parse.js';

const OUT = new URL('../../build/e2e/', import.meta.url).pathname;
await mkdir(OUT, { recursive: true });
const AAMVA = '@\n\x1e\rANSI 636014090102DL00410278ZC03190024DLDAQD1234567\nDCSDOE\nDDEN\nDACJANE\nDDFN\nDADQUINN\nDDGN\nDCAC\nDCBNONE\nDCDNONE\nDBD01012020\nDBB03071981\nDBA03072099\nDBC2\nDAU065 IN\nDAYBRO\nDAG123 MAIN ST\nDAISACRAMENTO\nDAJCA\nDAK958220000\nDCF00000000000000\nDCGUSA\nDDAF\nDDB08292017\r';
const bc = await writeBarcode(AAMVA, { format: 'PDF417', scale: 3 });
if (bc.error) throw new Error(bc.error);
await writeFile(OUT + 'dl.png', Buffer.from(await bc.image.arrayBuffer()));

const td3 = (sur, giv, num, nat, dob, sex, exp) => {
  const l1 = ('P<' + nat + sur + '<<' + giv.replace(/ /g, '<')).padEnd(44, '<');
  const n = num.padEnd(9, '<'), opt = '<'.repeat(14);
  const body = n + cd(n) + nat + dob + cd(dob) + sex + exp + cd(exp) + opt + cd(opt);
  const comp = n + cd(n) + dob + cd(dob) + exp + cd(exp) + opt + cd(opt);
  return [l1, body + cd(comp)];
};
const P1 = td3('ERIKSSON', 'ANNA MARIA', 'X12345678', 'USA', '740812', 'F', '341231');
const P2 = td3('SMITH', 'JOHN', 'Y87654321', 'USA', '900101', 'M', '300601');
for (const p of [P1, P2]) if (!parseMrz(p.join('\n'))?.checks.composite) throw new Error('bad synthetic MRZ ' + p);

const SHEET = ['CREW ITINERARY  Trip RCX001', 'Leg 1  KTEB > KPBI  Wheels up 10:30', 'Passengers',
  'Jane Quinn Doe (Female - 3/7/81)', 'Anna Maria Eriksson (Female - 8/12/74)', 'Ben Franklin (Male - 1/17/56)',
  'Leg 2  KPBI > KTEB', 'Jane Quinn Doe (Female - 3/7/81)'];

const which = process.argv[2] || 'chromium';
const browser = which === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });

// Render images on a blank page
const gen = await ctx.newPage();
const draw = (lines, font, opts = {}) => gen.evaluate(({ lines, font, opts }) => {
  const c = document.createElement('canvas'); c.width = opts.w || 1600; c.height = opts.h || 120 + lines.length * (opts.lh || 60);
  const x = c.getContext('2d'); x.fillStyle = opts.bg || '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#111'; x.font = font;
  lines.forEach((l, i) => x.fillText(l, opts.x || 60, (opts.y || 80) + i * (opts.lh || 60)));
  return c.toDataURL('image/png').split(',')[1];
}, { lines, font, opts });
await writeFile(OUT + 'sheet.png', Buffer.from(await draw(SHEET, '34px Helvetica', { w: 1400 }), 'base64'));
const mrzImg = async (p, f) => writeFile(f, Buffer.from(await draw(['PASSPORT  UNITED STATES OF AMERICA', '', '', ...p], 'bold 40px "Courier New"', { w: 1400, h: 520, lh: 64, y: 90, bg: '#eef3f6' }), 'base64'));
await mrzImg(P1, OUT + 'p1.png'); await mrzImg(P2, OUT + 'p2.png');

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
await scan(OUT + 'dl.png'); await scan(OUT + 'p1.png'); await scan(OUT + 'p2.png'); await scan(OUT + 'dl.png');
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
await page.click('#l-wait li:has-text("Ben Franklin") [data-act=checkid]');
console.log('  prefilled: ' + [await page.inputValue('#ed-first'), await page.inputValue('#ed-last'), await page.inputValue('#ed-dob')].join(' | '));
await page.fill('#ed-dob', '01/18/1956');
await page.click('#ed-form button[type=submit]');
console.log('  check-these: ' + (await page.textContent('#l-check')).replace(/\s+/g, ' ').trim());
await page.click('#l-check [data-act=accept]');
// Zed was added by hand (joining, not on the manifest): check their ID -> must be reported under ADD TO TRIP.
await page.click('#l-wait li:has-text("Zed Test") [data-act=checkid]');
await page.click('#ed-form button[type=submit]');
console.log('  status: ' + await page.textContent('#sheet-status'));
// Type in an ID from scratch for someone not on the sheet
await page.click('#type-id');
await page.fill('#ed-first', 'Mia'); await page.fill('#ed-last', 'Walk');
await page.click('#editor [data-sex=F]');
await page.locator('#ed-dob').pressSequentially('05052005');
await page.click('#ed-form button[type=submit]');
console.log('report:\n' + await page.textContent('#report'));
console.log('tally: ' + await page.textContent('#tally'));
await page.screenshot({ path: OUT + `shot-${which}.png`, fullPage: true });
const bad = errors.filter((e) => !/Estimating resolution/.test(e));
console.log('errors:', bad.length ? bad : 'none');
const report = await page.textContent('#report');
const pass = !bad.length && /DID NOT SHOW \(0\)\nNone/.test(report) && /ADD TO TRIP \(3\)\nZed Test \(Male - 1\/2\/1990\)\nJon Smith \(Male - 1\/1\/1990\)\nMia Walk \(Female - 5\/5\/2005\)/.test(report);
console.log(pass ? 'PASS' : 'FAIL');
process.exitCode = pass ? 0 : 1;
await browser.close();
