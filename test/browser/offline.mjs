// Offline test: load the app once over http://localhost (service workers need https or localhost),
// cut the network, reload, and check the saved copy opens and still reads a trip sheet.
// Run: npm run offline [-- webkit|chromium]
import { webkit, chromium } from 'playwright-core';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { makeFixtures, poll } from './fixtures.mjs';

const ROOT = new URL('../../', import.meta.url);
const FILES = { '/id-check/': ['index.html', 'text/html'], '/id-check/index.html': ['index.html', 'text/html'], '/id-check/sw.js': ['sw.js', 'text/javascript'] };
const server = http.createServer(async (req, res) => {
  const f = FILES[req.url.split('?')[0]];
  if (!f) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': f[1], 'cache-control': 'max-age=600' });
  res.end(await readFile(new URL(f[0], ROOT)));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = `http://localhost:${server.address().port}/id-check/`;

const which = process.argv[2] || 'chromium';
const browser = which === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext();
const fx = await makeFixtures(ctx);
const page = await ctx.newPage();
let ok = true;
const check = (label, cond) => { console.log(`  ${cond ? 'ok  ' : 'FAIL'} ${label}`); ok &&= !!cond; };

await page.goto(URL_);
check('service worker active', await poll(page, () => /Works offline/.test(document.getElementById('offline-status').textContent), 20000));
console.log('  footer: ' + await page.textContent('#offline-status'));

// Chrome: browser offline mode. WebKit: Playwright's offline emulation breaks service-worker navigations,
// so there we just kill the server (connection refused = no signal), which exercises the same fallback.
if (which !== 'webkit') await ctx.setOffline(true);
server.close();
server.closeAllConnections?.();
await page.reload();
check('page opens with no network', (await page.title()) === 'ID Check');
if (which !== 'webkit') check('offline banner shown', /Offline/.test(await page.textContent('#banner')));
await page.setInputFiles('#sheet-photo', fx.sheet);
check('OCR works offline', await poll(page, () => /passengers/.test(document.getElementById('sheet-count').textContent), 60000));
console.log(`[${which}] ${ok ? 'PASS' : 'FAIL'}`);
process.exitCode = ok ? 0 : 1;
await browser.close();
