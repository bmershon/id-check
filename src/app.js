import {
  parseSheet, sheetLinesFromOcr, parseAamva, parseMrz, matchScan, docProblems,
  formatEntry, idEntry, idDisplayName, normName, sexWord, fmtDate,
} from './parse.js';
import { initBarcode, initOcr, readPdf417, ocr, grab, MRZ_CHARS } from './engines.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- state (memory only) ----------
let sheet = [];
let scans = []; // { sid, id, res: null | 'accept' | 'add' | 'reject' }
let manual = new Set(); // sheet keys boarded by hand
let nextSid = 1;
const key = (e) => normName(e.name) + '|' + (e.dob || '');

function derive() {
  const claimed = new Set();
  const check = [], add = [], ok = [];
  for (const s of scans) {
    if (s.res === 'reject') continue;
    const problems = docProblems(s.id);
    if (s.res === 'add') { add.push({ s, problems }); continue; }
    const avail = sheet.filter((e) => !claimed.has(key(e)));
    const m = matchScan(s.id, avail);
    if (m.status === 'new') { add.push({ s, problems }); continue; }
    const e = avail[m.entryIndex];
    claimed.add(key(e));
    const issues = [...(m.status === 'mismatch' ? m.notes : []), ...problems];
    const info = m.status === 'match' ? m.notes : [];
    if (issues.length && s.res !== 'accept') check.push({ s, e, issues, docOnly: m.status === 'match' });
    else ok.push({ s, e, notes: [...info, ...(s.res === 'accept' ? issues : [])] });
  }
  for (const e of sheet) {
    if (manual.has(key(e)) && !claimed.has(key(e))) { claimed.add(key(e)); ok.push({ e, manual: true, notes: [] }); }
  }
  const wait = sheet.filter((e) => !claimed.has(key(e)));
  return { check, add, ok, wait };
}

// ---------- rendering ----------
const docLabel = (id) =>
  id.kind === 'license' ? `${id.issuer || id.country} license${id.docTail ? ' ··' + id.docTail : ''}`
    : `${id.country} ${id.kind}${id.docTail ? ' ··' + id.docTail : ''}`;
const idSub = (id) => [sexWord(id.sex), fmtDate(id.dob)].filter(Boolean).join(' · ');
const entrySub = (e) => [sexWord(e.sex), fmtDate(e.dob)].filter(Boolean).join(' · ') || 'name only';
const notes = (arr) => (arr && arr.length ? `<div class="note">${arr.map(esc).join(' · ')}</div>` : '');

function render() {
  const d = derive();
  const li = (dot, who, actions) => `<li><span class="dot ${dot}"></span><div class="who">${who}</div>${actions || ''}</li>`;
  const list = (el, items, empty) => { $(el).innerHTML = items.length ? items.join('') : `<li class="empty">${empty}</li>`; };

  list('l-check', d.check.map(({ s, e, issues, docOnly }) => li('a',
    `<b>${esc(idDisplayName(s.id))}</b> <span class="sub">${esc(idSub(s.id))}</span>
     <div class="sub">Trip sheet: ${esc(formatEntry(e))} · ${esc(docLabel(s.id))}</div>${notes(issues)}
     <div class="row" style="margin-top:6px">
       <button class="small" data-act="accept" data-sid="${s.sid}">${docOnly ? 'Accept anyway' : 'Same person'}</button>
       ${docOnly ? '' : `<button class="small" data-act="add" data-sid="${s.sid}">Different person — add</button>`}
       <button class="small" data-act="reject" data-sid="${s.sid}">Not flying</button>
     </div>`)), 'Nothing to check.');

  list('l-wait', d.wait.map((e) => li('m',
    `<b>${esc(e.name)}</b> <span class="sub">${esc(entrySub(e))}</span>`,
    `<button class="small" data-act="manual" data-key="${esc(key(e))}" title="ID checked by hand">Boarded</button>`)),
    sheet.length ? 'Everyone on the sheet is accounted for.' : 'Add the trip sheet above.');

  list('l-add', d.add.map(({ s, problems }) => li('b',
    `<b>${esc(idDisplayName(s.id))}</b> <span class="sub">${esc(idSub(s.id))}</span>
     <div class="sub">${esc(docLabel(s.id))}${s.res === 'add' ? ' · marked different person' : ''}</div>${notes(problems)}`,
    `<button class="small" data-act="erase" data-sid="${s.sid}">Erase</button>`)), 'No one to add.');

  list('l-ok', d.ok.map(({ s, e, manual: man, notes: n }) => li('g',
    `<b>${esc(e.name)}</b> <span class="sub">${esc(entrySub(e))}</span>
     <div class="sub">${man ? 'ID checked by hand' : esc(docLabel(s.id)) + (s.res === 'accept' ? ' · accepted' : '')}</div>${notes(n)}`,
    `<button class="small" data-act="${man ? 'unmanual' : 'erase'}" data-${man ? 'key' : 'sid'}="${esc(man ? key(e) : s.sid)}">Undo</button>`)),
    'No one yet.');

  $('n-check').textContent = d.check.length || '';
  $('n-wait').textContent = d.wait.length || '';
  $('n-add').textContent = d.add.length || '';
  $('n-ok').textContent = d.ok.length || '';
  $('tally').innerHTML = [
    sheet.length ? `<span class="pill g">${d.ok.length}/${sheet.length} boarded</span>` : '',
    d.check.length ? `<span class="pill a">${d.check.length} to check</span>` : '',
    d.add.length ? `<span class="pill b">${d.add.length} to add</span>` : '',
  ].join('');

  const unsure = $('sheet-text').value.split('\n').filter((l) => l.includes('??')).length;
  $('sheet-count').textContent = sheet.length ? `· ${sheet.length} passengers` : '';
  $('sheet-status').textContent = unsure ? `${unsure} line${unsure > 1 ? 's' : ''} marked ?? — check the list` : '';

  $('report').textContent = reportText(d);
  $('report-warn').innerHTML = d.check.length
    ? `<div class="warn">Resolve ${d.check.length} item${d.check.length > 1 ? 's' : ''} under “Check these” before sending.</div>` : '';
  return d;
}

function reportText(d) {
  const out = [`DID NOT SHOW (${d.wait.length})`, ...(d.wait.length ? d.wait.map(formatEntry) : ['None'])];
  out.push('', `ADD TO TRIP (${d.add.length})`, ...(d.add.length ? d.add.map(({ s }) => idEntry(s.id)) : ['None']));
  return out.join('\n');
}

// ---------- trip sheet ----------
function onSheetEdit() {
  sheet = parseSheet($('sheet-text').value);
  render();
}
$('sheet-text').addEventListener('input', onSheetEdit);

$('sheet-photo').addEventListener('change', async (ev) => {
  const files = [...ev.target.files];
  ev.target.value = '';
  const status = $('sheet-status');
  try {
    for (const [i, f] of files.entries()) {
      status.innerHTML = `<span class="busy"></span> Reading page ${files.length > 1 ? `${i + 1} of ${files.length}` : ''}…`;
      const bmp = await createImageBitmap(f);
      const text = await ocr(grab(bmp, 0, 0, bmp.width, bmp.height, { maxSide: 2600 }));
      bmp.close?.();
      const lines = sheetLinesFromOcr(text);
      const ta = $('sheet-text');
      const have = new Set(ta.value.split('\n').map((l) => l.trim()));
      const fresh = lines.filter((l) => !have.has(l));
      ta.value = [ta.value.trim(), ...fresh].filter(Boolean).join('\n');
    }
    $('sheet-details').open = true;
    onSheetEdit();
    if (!sheet.length) status.textContent = 'No names found — try a closer, flatter photo, or type the names.';
  } catch (e) {
    status.textContent = 'Could not read the photo: ' + e.message;
  }
});

// ---------- feedback ----------
let audio;
function beep(kind) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = kind === 'g' ? 880 : kind === 'b' ? 660 : 330;
    g.gain.setValueAtTime(0.15, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.25);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.25);
  } catch {}
  navigator.vibrate?.(kind === 'g' ? 60 : [60, 60, 60]);
}
let bannerTimer;
function banner(kind, title, sub) {
  const b = $('banner');
  b.className = `banner on ${kind}`;
  b.innerHTML = esc(title) + (sub ? `<small>${esc(sub)}</small>` : '');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.remove('on'), 8000);
}

// ---------- accepting a scanned ID ----------
let pauseUntil = 0;
function accept(id) {
  pauseUntil = Date.now() + 1800;
  const same = (a) => a.dob === id.dob && normName(a.last) === normName(id.last) && normName(a.first) === normName(id.first);
  const dup = scans.find((s) => s.res !== 'reject' && same(s.id));
  if (dup) { banner('b', `Already scanned: ${idDisplayName(id)}`); beep('b'); return; }
  const s = { sid: nextSid++, id, res: null };
  scans.push(s);
  const d = render();
  const c = d.check.find((x) => x.s === s);
  const o = d.ok.find((x) => x.s === s);
  if (o) { banner('g', `✓ ${o.e.name}`, o.notes.join(' · ')); beep('g'); }
  else if (c) { banner('a', `Check: ${idDisplayName(id)}`, c.issues.join(' · ')); beep('a'); }
  else {
    const p = docProblems(id);
    banner('b', `Not on trip sheet: ${idDisplayName(id)}`, ['Added to “Add to trip”', ...p].join(' · '));
    beep('b');
  }
}

function handleBarcode(text, live = true) {
  const id = parseAamva(text);
  if (id) accept(id);
  else if (!live || Date.now() > pauseUntil) { pauseUntil = Date.now() + 1500; banner('r', 'Barcode read, but it isn’t a driver’s license / state ID'); }
}

// Live MRZ: names aren't covered by check digits, so wait for two identical reads
// (or one composite-valid read that matches the trip sheet exactly on name + DOB).
let votes = new Map();
function handleLiveMrz(text) {
  const r = parseMrz(text);
  if (!r) return;
  flashBox();
  const k = `${r.dob}|${r.exp}|${r.docTail}`;
  if (!votes.has(k)) votes = new Map([[k, new Map()]]);
  const v = votes.get(k);
  const name = idDisplayName(r);
  const cur = v.get(name) || { n: 0, r };
  cur.n++;
  v.set(name, cur);
  const sure = r.checks.composite && (() => {
    const m = matchScan(r, sheet);
    return m.status === 'match' && sheet[m.entryIndex]?.dob && m.notes.length === 0;
  })();
  const total = [...v.values()].reduce((a, x) => a + x.n, 0);
  const best = [...v.values()].sort((a, b) => b.n - a.n || idDisplayName(a.r).length - idDisplayName(b.r).length)[0];
  if (cur.n >= 2 || sure || total >= 4) { votes = new Map(); accept(best.r); }
}

// ---------- camera ----------
let stream, running = false;
const video = $('video'), box = $('box');

function flashBox() { box.classList.add('hit'); setTimeout(() => box.classList.remove('hit'), 250); }

// The on-screen guide box, in video pixel coordinates (video uses object-fit: cover), with some margin.
function boxRect() {
  const vw = video.videoWidth, vh = video.videoHeight;
  const el = video.getBoundingClientRect(), b = box.getBoundingClientRect();
  const k = Math.max(el.width / vw, el.height / vh);
  const ox = (el.width - vw * k) / 2, oy = (el.height - vh * k) / 2;
  let x = (b.left - el.left - ox) / k, y = (b.top - el.top - oy) / k, w = b.width / k, h = b.height / k;
  x -= w * 0.03; w *= 1.06; y -= h * 0.12; h *= 1.24;
  x = Math.max(0, x); y = Math.max(0, y);
  return [x, y, Math.min(vw - x, w), Math.min(vh - y, h)];
}

async function startCam() {
  try { (audio ||= new (window.AudioContext || window.webkitAudioContext)()).resume(); } catch {} // unlock sound on iOS
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
  } catch (e) {
    banner('r', 'Camera not available', location.protocol !== 'https:' ? 'The camera needs the https:// address.' : e.message);
    return;
  }
  video.srcObject = stream;
  await video.play();
  try {
    const t = stream.getVideoTracks()[0];
    if (t.getCapabilities?.().focusMode?.includes('continuous')) await t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
  } catch {}
  $('cam').classList.add('on');
  $('cam-start').style.display = 'none';
  running = true;
  barcodeLoop();
  mrzLoop();
}
function stopCam() {
  running = false;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  $('cam').classList.remove('on');
  $('cam-start').style.display = '';
}
async function barcodeLoop() {
  while (running) {
    if (Date.now() < pauseUntil || !video.videoWidth) { await sleep(150); continue; }
    try {
      const [x, y, w, h] = boxRect();
      const t = await readPdf417(grab(video, x, y, w, h, { maxSide: 1800, gray: false }));
      if (t && running) handleBarcode(t);
    } catch (e) { console.warn(e); await sleep(500); }
    await sleep(40);
  }
}
async function mrzLoop() {
  while (running) {
    if (Date.now() < pauseUntil || !video.videoWidth) { await sleep(200); continue; }
    try {
      const [x, y, w, h] = boxRect();
      const text = await ocr(grab(video, x, y, w, h, { width: 1400 }), MRZ_CHARS);
      if (running && Date.now() >= pauseUntil) handleLiveMrz(text);
    } catch (e) { console.warn(e); await sleep(500); }
  }
}
$('cam-start').addEventListener('click', startCam);
$('cam-stop').addEventListener('click', stopCam);
document.addEventListener('visibilitychange', () => { if (document.hidden && running) stopCam(); });

// Majority name among reads of the same document; on a tie prefer the shorter name
// (the usual OCR slip is filler '<' read as an extra trailing K/C/E).
function pickMrz(reads) {
  const best = reads.find((r) => r.checks.composite) || reads[0];
  const same = reads.filter((r) => r.dob === best.dob && r.exp === best.exp);
  const count = new Map();
  for (const r of same) count.set(idDisplayName(r), (count.get(idDisplayName(r)) || 0) + 1);
  const name = [...count].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
  return same.find((r) => idDisplayName(r) === name);
}

// A phone photo is big and the barcode may be small or off-center: try a few scales and crops.
async function photoBarcode(bmp, W, H) {
  const tries = [
    [0, 0, W, H, 2000], [0, 0, W, H, 3200], [0, 0, W, H, 1200],
    [0, 0, W, H * 0.6, 2400], [0, H * 0.2, W, H * 0.6, 2400], [0, H * 0.4, W, H * 0.6, 2400],
  ];
  for (const [x, y, w, h, side] of tries) {
    for (const gray of [false, true]) {
      const t = await readPdf417(grab(bmp, x, y, w, h, { maxSide: side, gray }));
      if (t) return t;
    }
  }
  return null;
}

// Still photo of an ID: barcode first, then MRZ in a few crops.
$('id-photo').addEventListener('change', async (ev) => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  banner('b', 'Reading ID…');
  try {
    const bmp = await createImageBitmap(f);
    const W = bmp.width, H = bmp.height;
    const t = await photoBarcode(bmp, W, H);
    if (t) { bmp.close?.(); return handleBarcode(t, false); }
    // Names aren't protected by check digits, so read several crops/scales and vote.
    const reads = [];
    for (const [y0, fh, w] of [[0.55, 0.45, 1800], [0.5, 0.5, 1400], [0.35, 0.65, 2200], [0, 1, 1800]]) {
      const r = parseMrz(await ocr(grab(bmp, 0, H * y0, W, H * fh, { width: w }), MRZ_CHARS));
      if (r) reads.push(r);
      if (reads.length >= 3) break;
    }
    bmp.close?.();
    if (reads.length) return accept(pickMrz(reads));
    banner('r', 'Couldn’t read that ID', 'Fill the photo with the barcode (back of license) or the <<< lines (passport), flat and in focus.');
  } catch (e) {
    banner('r', 'Couldn’t read that photo', e.message);
  }
});

// ---------- list actions ----------
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-act]');
  if (!b) return;
  const s = scans.find((x) => String(x.sid) === b.dataset.sid);
  switch (b.dataset.act) {
    case 'accept': case 'add': case 'reject': s.res = b.dataset.act; break;
    case 'erase': scans = scans.filter((x) => x !== s); break;
    case 'manual': manual.add(b.dataset.key); break;
    case 'unmanual': manual.delete(b.dataset.key); break;
  }
  render();
});

$('copy-report').addEventListener('click', async () => {
  const text = $('report').textContent;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const r = document.createRange();
    r.selectNodeContents($('report'));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    document.execCommand('copy');
  }
  $('copy-status').textContent = 'Copied — paste into the secure email.';
  setTimeout(() => ($('copy-status').textContent = ''), 4000);
});

$('clear-all').addEventListener('click', () => {
  if (!confirm('Erase the trip sheet and all scans?')) return;
  scans = []; manual = new Set(); votes = new Map();
  $('sheet-text').value = '';
  $('banner').classList.remove('on');
  onSheetEdit();
});
window.addEventListener('beforeunload', (e) => { if (scans.length) { e.preventDefault(); e.returnValue = ''; } });

// Warm up the engines in the background so the first scan is fast.
render();
setTimeout(() => { initBarcode().catch(console.warn); initOcr().catch((e) => banner('r', 'OCR failed to start', e.message)); }, 300);
