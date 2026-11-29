// SYNTHETIC test data shared by the e2e test and the README screenshots: a trip-sheet photo,
// a license barcode, and two passport MRZs. All people are fictional.
import { writeFile, mkdir } from 'node:fs/promises';
import { writeBarcode } from 'zxing-wasm/writer';
import { checkDigit as cd, parseMrz } from '../../src/parse.js';

export const OUT = new URL('../../build/e2e/', import.meta.url).pathname;

const AAMVA = '@\n\x1e\rANSI 636014090102DL00410278ZC03190024DLDAQD1234567\nDCSDOE\nDDEN\nDACJANE\nDDFN\nDADQUINN\nDDGN\nDCAC\nDCBNONE\nDCDNONE\nDBD01012020\nDBB03071981\nDBA03072099\nDBC2\nDAU065 IN\nDAYBRO\nDAG123 MAIN ST\nDAISACRAMENTO\nDAJCA\nDAK958220000\nDCF00000000000000\nDCGUSA\nDDAF\nDDB08292017\r';

const td3 = (sur, giv, num, nat, dob, sex, exp) => {
  const l1 = ('P<' + nat + sur + '<<' + giv.replace(/ /g, '<')).padEnd(44, '<');
  const n = num.padEnd(9, '<'), opt = '<'.repeat(14);
  const body = n + cd(n) + nat + dob + cd(dob) + sex + exp + cd(exp) + opt + cd(opt);
  const comp = n + cd(n) + dob + cd(dob) + exp + cd(exp) + opt + cd(opt);
  return [l1, body + cd(comp)];
};

export const E2E_SHEET = ['CREW ITINERARY  Trip RCX001', 'Leg 1  KTEB > KPBI  Wheels up 10:30', 'Passengers',
  'Jane Quinn Doe (Female - 3/7/81)', 'Anna Maria Eriksson (Female - 8/12/74)', 'Ben Franklin (Male - 1/17/56)',
  'Leg 2  KPBI > KTEB', 'Jane Quinn Doe (Female - 3/7/81)'];

// Writes OUT/{sheet.png, dl.png, p1.png, p2.png}. `ctx` is a Playwright browser context (used to draw).
export async function makeFixtures(ctx, sheetLines = E2E_SHEET) {
  await mkdir(OUT, { recursive: true });
  const bc = await writeBarcode(AAMVA, { format: 'PDF417', scale: 3 });
  if (bc.error) throw new Error(bc.error);
  await writeFile(OUT + 'dl.png', Buffer.from(await bc.image.arrayBuffer()));

  const P1 = td3('ERIKSSON', 'ANNA MARIA', 'X12345678', 'USA', '740812', 'F', '341231');
  const P2 = td3('SMITH', 'JOHN', 'Y87654321', 'USA', '900101', 'M', '300601');
  for (const p of [P1, P2]) if (!parseMrz(p.join('\n'))?.checks.composite) throw new Error('bad synthetic MRZ ' + p);

  const gen = await ctx.newPage();
  const draw = (lines, font, opts = {}) => gen.evaluate(({ lines, font, opts }) => {
    const c = document.createElement('canvas'); c.width = opts.w || 1600; c.height = opts.h || 120 + lines.length * (opts.lh || 60);
    const x = c.getContext('2d'); x.fillStyle = opts.bg || '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#111'; x.font = font;
    lines.forEach((l, i) => x.fillText(l, opts.x || 60, (opts.y || 80) + i * (opts.lh || 60)));
    return c.toDataURL('image/png').split(',')[1];
  }, { lines, font, opts });
  await writeFile(OUT + 'sheet.png', Buffer.from(await draw(sheetLines, '34px Helvetica', { w: 1400 }), 'base64'));
  const mrzImg = async (p, f) => writeFile(f, Buffer.from(await draw(['PASSPORT  UNITED STATES OF AMERICA', '', '', ...p], 'bold 40px "Courier New"', { w: 1400, h: 520, lh: 64, y: 90, bg: '#eef3f6' }), 'base64'));
  await mrzImg(P1, OUT + 'p1.png');
  await mrzImg(P2, OUT + 'p2.png');
  await gen.close();
  return { sheet: OUT + 'sheet.png', dl: OUT + 'dl.png', p1: OUT + 'p1.png', p2: OUT + 'p2.png' };
}

// Poll a page until fn() is truthy (the app's CSP forbids eval, so page.waitForFunction can't be used).
export async function poll(page, fn, ms = 60000) {
  for (let t = 0; t < ms; t += 100) {
    if (await page.evaluate(fn)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}
