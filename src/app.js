import {
  parseSheet, parseSheetLine, parseDob, sheetLinesFromOcr, voteSheetReads, expectedPaxCount, parseAamva, parseMrz, matchScan, docProblems,
  formatEntry, idEntry, idDisplayName, normName, sexWord, fmtDate,
  formatEntryLF, idEntryLF, lastFirst, idLastFirst, nameSortKey, idSortKey, byKey,
} from './parse.js';
import { initBarcode, initOcr, readPdf417, ocr, grab, estimateSlope, MRZ_CHARS } from './engines.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- state (memory only) ----------
let sheet = []; // { uid, name, sex, dob, uncertain, joining } — joining: added by hand, not on the manifest
let scans = []; // { sid, id, res: null | 'accept' | 'add' | 'reject', edited }
let nextSid = 1, nextUid = 1;
const key = (e) => e.uid;
const sameKey = (e) => normName(e.name) + '|' + (e.dob || '');

// Add parsed people to the sheet, skipping anyone already on it (multi-leg sheets, re-photographed pages).
function addEntries(list) {
  let n = 0;
  for (const p of list) {
    if (!p || sheet.some((e) => sameKey(e) === sameKey(p))) continue;
    sheet.push({ uid: nextUid++, name: p.name, sex: p.sex, dob: p.dob, uncertain: !!p.uncertain, joining: !!p.joining });
    n++;
  }
  return n;
}

function derive() {
  const claimed = new Set();
  const check = [], add = [], ok = [];
  for (const s of scans) {
    if (s.res === 'reject') continue;
    const problems = docProblems(s.id);
    if (s.res === 'add') { add.push({ s, problems }); continue; }
    const avail = sheet.filter((e) => !claimed.has(key(e)));
    const m = matchScan(s.id, avail);
    // Not on the manifest: ask before adding (res 'add' = confirmed joining, handled above).
    if (m.status === 'new') { check.push({ s, e: null, issues: ['Not on the manifest', ...problems], newPerson: true }); continue; }
    const e = avail[m.entryIndex];
    claimed.add(key(e));
    const issues = [...(m.status === 'mismatch' ? m.notes : []), ...problems];
    const info = m.status === 'match' ? m.notes : [];
    if (issues.length && s.res !== 'accept') check.push({ s, e, issues, docOnly: m.status === 'match' });
    else ok.push({ s, e, notes: [...info, ...(s.res === 'accept' ? issues : [])] });
  }
  const wait = sheet.filter((e) => !claimed.has(key(e)));
  return { check, add, ok, wait };
}

// ---------- rendering ----------
const docLabel = (id) =>
  id.kind === 'typed' ? 'ID typed in by hand' : id.kind === 'license' ? `${id.issuer || id.country} license${id.docTail ? ' ··' + id.docTail : ''}`
    : `${id.country} ${id.kind}${id.docTail ? ' ··' + id.docTail : ''}`;
const idSub = (id) => [sexWord(id.sex), fmtDate(id.dob)].filter(Boolean).join(' · ');
const entrySub = (e) => [sexWord(e.sex), fmtDate(e.dob)].filter(Boolean).join(' · ') || 'name only';
const notes = (arr) => (arr && arr.length ? `<div class="note">${arr.map(esc).join(' · ')}</div>` : '');

function render() {
  const d = derive();
  // Lists are alphabetical by last name (matching above runs in scan order; sorting is display only).
  d.check.sort(byKey(({ s }) => idSortKey(s.id)));
  d.ok.sort(byKey(({ s }) => idSortKey(s.id)));
  d.add.sort(byKey(({ s }) => idSortKey(s.id)));
  d.wait.sort(byKey((e) => nameSortKey(e.name)));
  const li = (dot, who, actions, edit) => `<li><span class="dot ${dot}"></span><div class="who${edit ? ' tap' : ''}"${edit ? ` data-edit="${edit}"` : ''}>${who}</div>${actions || ''}</li>`;
  const flag = (e) => (e.uncertain ? ' <span class="tag">check spelling</span>' : '') + (e.joining ? ' <span class="tag join">joining · not on manifest</span>' : '');
  const list = (el, items, empty) => { $(el).innerHTML = items.length ? items.join('') : `<li class="empty">${empty}</li>`; };

  list('l-check', d.check.map(({ s, e, issues, docOnly, newPerson }) => li('a',
    `<span class="tap" data-edit="s:${s.sid}"><b>${esc(idLastFirst(s.id))}</b> <span class="sub">${esc(idSub(s.id))} · ${esc(docLabel(s.id))}</span></span>
     ${e ? `<div class="sub tap" data-edit="e:${e.uid}">Trip sheet: ${esc(formatEntryLF(e))}${flag(e)}</div>` : ''}${notes(issues)}
     <div class="row" style="margin-top:6px">
       ${newPerson
         ? `<button class="small primary" data-act="add" data-sid="${s.sid}">+ Yes, joining — add to trip</button>`
         : `<button class="small" data-act="accept" data-sid="${s.sid}">${docOnly ? 'Accept anyway' : 'Same person'}</button>
            ${docOnly ? '' : `<button class="small" data-act="add" data-sid="${s.sid}">Different person — add</button>`}`}
       <button class="small" data-act="reject" data-sid="${s.sid}">Not flying</button>
     </div>`)), 'Nothing to check.');

  list('l-wait', d.wait.map((e) => li('m',
    `<b>${esc(lastFirst(e.name))}</b>${flag(e)} <span class="sub">${esc(entrySub(e))}</span>`,
    `<button class="small" data-act="checkid" data-key="${e.uid}" title="Scanner won't read it? Check the ID by hand">Check ID</button>`, `e:${e.uid}`)),
    sheet.length ? 'Everyone on the sheet is accounted for.' : 'Add the trip sheet above.');

  list('l-add', d.add.map(({ s, problems }) => li('b',
    `<b>${esc(idLastFirst(s.id))}</b> <span class="sub">${esc(idSub(s.id))}</span>
     <div class="sub">${esc(docLabel(s.id))}${s.res === 'add' ? ' · marked different person' : ''}${s.edited ? ' · edited' : ''}</div>${notes(problems)}`,
    `<button class="small" data-act="erase" data-sid="${s.sid}">Erase</button>`, `s:${s.sid}`)), 'No one to add.');

  // Boarded rows show what the ID says (tap to fix a misread) and the trip-sheet line it matched (tap to edit).
  list('l-ok', d.ok.map(({ s, e, notes: n }) => li('g',
    `<span class="tap" data-edit="s:${s.sid}"><b>${esc(idLastFirst(s.id))}</b> <span class="sub">${esc(idSub(s.id))}</span></span>
     <div class="sub">${esc(docLabel(s.id))}${s.res === 'accept' ? ' · accepted' : ''}${s.edited ? ' · edited' : ''}</div>
     <div class="sub tap" data-edit="e:${e.uid}">Trip sheet: ${esc(formatEntryLF(e))}${flag(e)}</div>${notes(n)}`,
    `<button class="small" data-act="erase" data-sid="${s.sid}">Undo</button>`)),
    'No one yet.');

  $('n-check').textContent = d.check.length || '';
  $('n-wait').textContent = d.wait.length || '';
  $('n-add').textContent = d.add.length || '';
  $('n-ok').textContent = d.ok.length || '';
  $('tally').innerHTML = [
    sheet.length ? `<span class="pill g">${d.ok.length}/${sheet.length} boarded</span>` : '',
    d.check.length ? `<span class="pill a">${d.check.length} to check</span>` : '',
    (d.add.length + d.ok.filter(({ e }) => e.joining).length) ? `<span class="pill b">${d.add.length + d.ok.filter(({ e }) => e.joining).length} to add</span>` : '',
  ].join('');

  const unsure = sheet.filter((e) => e.uncertain).length;
  $('sheet-count').textContent = sheet.length ? `· ${sheet.length} passengers` : '';
  if (!sheetBusy) {
    const msgs = [];
    const onManifest = sheet.filter((e) => !e.joining).length, joining = sheet.length - onManifest;
    if (expected && onManifest < expected) msgs.push(`⚠️ Found ${onManifest} of the ${expected} passengers the sheet lists. Retake a closer, flatter photo, or use Paste list for the missing ${expected - onManifest}.`);
    else if (expected && onManifest > expected) msgs.push(`⚠️ Found ${onManifest} but the sheet lists ${expected}. Look for duplicates or misreads.`);
    else if (expected) msgs.push(`✓ All ${expected} passengers on the sheet found.`);
    if (joining) msgs.push(`+${joining} joining (not on manifest — will be listed under Add to trip once their ID is checked).`);
    if (unsure) msgs.push(`${unsure} name${unsure > 1 ? 's' : ''} marked “check spelling”.`);
    if (sheet.length) msgs.push('Tap any name to fix it.');
    $('sheet-status').textContent = msgs.join(' ');
    $('sheet-status').classList.toggle('warnline', !!expected && onManifest !== expected);
  }

  $('report').textContent = reportText(d);
  $('report-warn').innerHTML = d.check.length
    ? `<div class="warn">Resolve ${d.check.length} item${d.check.length > 1 ? 's' : ''} under “Check these” before sending.</div>` : '';
  return d;
}

// Dispatch needs: manifest passengers who didn't show, and everyone flying who isn't on the manifest —
// scanned IDs that matched no one, plus people added by hand ("joining") once their ID is checked.
// A joining passenger who never shows wasn't on the manifest, so they're left out entirely.
function reportText(d) {
  const noShow = d.wait.filter((e) => !e.joining).sort(byKey((e) => nameSortKey(e.name)));
  const add = [...d.ok.filter(({ e }) => e.joining).map(({ s }) => s.id), ...d.add.map(({ s }) => s.id)].sort(byKey(idSortKey)).map(idEntryLF);
  const out = [`DID NOT SHOW (${noShow.length})`, ...(noShow.length ? noShow.map(formatEntryLF) : ['None'])];
  out.push('', `ADD TO TRIP (${add.length})`, ...(add.length ? add : ['None']));
  return out.join('\n');
}

// ---------- trip sheet ----------
let sheetBusy = false;
let expected = null; // passenger count printed on the sheet, e.g. "Pax (24)"

$('sheet-photo').addEventListener('change', async (ev) => {
  const files = [...ev.target.files];
  ev.target.value = '';
  const status = $('sheet-status');
  sheetBusy = true;
  let added = 0;
  try {
    for (const [i, f] of files.entries()) {
      const page = files.length > 1 ? ` page ${i + 1} of ${files.length}` : '';
      const bmp = await createImageBitmap(f);
      const { lines, expected: exp } = await readSheetImage(bmp, (k, n) => {
        status.innerHTML = `<span class="busy"></span> Reading trip sheet${page}… ${Math.round((k / n) * 100)}%`;
      });
      bmp.close?.();
      if (exp) expected = exp;
      added += addEntries(lines.map((l) => {
        const p = parseSheetLine(l);
        if (p && l.includes('??')) p.uncertain = true;
        return p;
      }));
    }
    sheetBusy = false;
    render();
    if (!added) status.textContent = sheet.length ? 'No new names on that photo.' : 'No names found — try a closer, flatter photo, or add them by hand.';
  } catch (e) {
    sheetBusy = false;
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
// actionHtml: optional trusted button markup (e.g. "+ Add to trip"); a banner with a button stays up longer.
function banner(kind, title, sub, actionHtml = '') {
  const b = $('banner');
  b.className = `banner on ${kind}`;
  b.innerHTML = esc(title) + (sub ? `<small>${esc(sub)}</small>` : '') + (actionHtml ? `<div class="row" style="margin-top:8px">${actionHtml}</div>` : '');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.remove('on'), actionHtml ? 30000 : 8000);
}

// ---------- accepting a scanned ID ----------
let pauseUntil = 0;
function accept(id) {
  pauseUntil = Date.now() + 1800;
  const same = (a) => a.dob === id.dob && normName(a.last) === normName(id.last) && normName(a.first) === normName(id.first);
  const dup = scans.find((s) => s.res !== 'reject' && same(s.id));
  if (dup) { banner('b', `Already scanned: ${idDisplayName(id)}`); beep('b'); return; }
  const s = { sid: nextSid++, id, res: null, at: new Date() };
  scans.push(s);
  const d = render();
  const c = d.check.find((x) => x.s === s);
  const o = d.ok.find((x) => x.s === s);
  if (o) { banner('g', `✓ ${o.e.name}`, o.notes.join(' · ')); beep('g'); }
  else if (c && c.newPerson) {
    banner('a', `Not on the manifest: ${idDisplayName(id)}`, ['Joining? Add them to the trip', ...docProblems(id)].join(' · '),
      `<button class="small primary" data-act="add" data-sid="${s.sid}">+ Add to trip</button><button class="small" data-act="reject" data-sid="${s.sid}">Not flying</button>`);
    beep('b');
  }
  else if (c) { banner('a', `Check: ${idDisplayName(id)}`, c.issues.join(' · ')); beep('a'); }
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
  if (!b) {
    const t = ev.target.closest('[data-edit]');
    if (t) openEditor(t.dataset.edit);
    return;
  }
  const s = scans.find((x) => String(x.sid) === b.dataset.sid);
  switch (b.dataset.act) {
    case 'accept': case 'add': case 'reject':
      s.res = b.dataset.act;
      if (b.closest('#banner')) banner(s.res === 'add' ? 'b' : 'g', s.res === 'add' ? `Added to trip: ${idDisplayName(s.id)}` : `Not flying: ${idDisplayName(s.id)}`);
      break;
    case 'erase': scans = scans.filter((x) => x !== s); break;
    case 'checkid': openEditor('id:' + b.dataset.key); return;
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
  scans = []; sheet = []; votes = new Map(); expected = null;
  $('banner').classList.remove('on');
  render();
});
window.addEventListener('beforeunload', (e) => { if (scans.length) { e.preventDefault(); e.returnValue = ''; } });

// ---------- edit one person ----------
// target: 'e:<uid>' trip-sheet entry · 's:<sid>' scanned ID · 'new' add a passenger to the sheet
//         'id' / 'id:<uid>' type in an ID by hand (optionally prefilled from that sheet entry)
const ed = $('editor');
let edTarget = null, edSex = null, dobManual = false;

function setSex(v) {
  edSex = v || null;
  for (const b of ed.querySelectorAll('[data-sex]')) b.classList.toggle('on', (b.dataset.sex || null) === edSex);
}
const dobText = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${m}/${d}/${y}`;
};

function openEditor(target) {
  const [kind, idStr] = target.split(':');
  const e = kind === 'e' ? sheet.find((x) => x.uid === +idStr) : null;
  const s = kind === 's' ? scans.find((x) => x.sid === +idStr) : null;
  const isId = kind === 'id';
  const pre = isId && idStr ? sheet.find((x) => x.uid === +idStr) : null;
  if (!isId && kind !== 'new' && !e && !s) return;
  edTarget = { kind, e, s };
  const idLike = !!s || isId;
  $('ed-title').textContent = s ? idLastFirst(s.id) : isId ? 'Check ID by hand' : e ? (e.joining ? 'Edit joining passenger' : 'Edit trip-sheet entry') : 'Add joining passenger';
  $('ed-sub').textContent = s ? 'Everything read from this ID. Fix a misread below.'
    : pre ? 'Filled in from the trip sheet. Compare with the ID in hand and correct anything that differs.'
    : isId ? 'Type the name, sex and birth date exactly as printed on the ID.'
    : e ? 'How this person is listed on the trip sheet (not their ID).' : 'Someone joining who is not on the manifest. Once their ID is checked they’ll be listed under Add to trip.';
  $('ed-one').hidden = idLike;
  $('ed-three').hidden = !idLike;
  const t = pre ? pre.name.trim().split(/\s+/) : [];
  const nm = s ? s.id : pre ? { first: t[0] || '', middle: t.slice(1, -1).join(' '), last: t.length > 1 ? t.at(-1) : '' } : {};
  $('ed-name').value = e ? e.name : '';
  $('ed-first').value = nm.first || '';
  $('ed-middle').value = nm.middle || '';
  $('ed-last').value = nm.last || '';
  const src = s ? s.id : pre || e;
  setSex(src?.sex);
  $('ed-dob').value = dobText(src?.dob);
  dobManual = false;
  $('ed-err').textContent = '';
  $('ed-delete').hidden = kind === 'new' || isId;
  $('ed-delete').textContent = s ? 'Erase scan' : 'Remove from trip sheet';
  $('ed-save').textContent = isId ? '+ Check in' : 'Save';
  $('ed-details').innerHTML = s ? idDetailsHtml(s) : '';
  $('ed-details').hidden = !s;
  $('ed-fix').hidden = !s;
  ed.showModal();
  if (kind === 'new') $('ed-name').focus();
  if (isId && !pre) $('ed-first').focus();
  if (s) { document.activeElement?.blur(); ed.scrollTop = 0; } // viewing an ID: no keyboard popping up over the details
}

ed.querySelectorAll('[data-sex]').forEach((b) => b.addEventListener('click', () => setSex(b.dataset.sex)));

// Everything known about a checked ID: what was read, the document, and how it matched the trip sheet.
const KIND_LABEL = { license: 'License / state ID barcode (PDF417)', passport: 'Passport (machine-readable lines)', 'passport card': 'Passport card (machine-readable lines)', 'ID card': 'ID card (machine-readable lines)', typed: 'Typed in by hand' };
function ageOn(dob, now = new Date()) {
  const [y, m, d] = dob.split('-').map(Number);
  return now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
}
function idDetailsHtml(s) {
  const id = s.id, d = derive();
  const c = d.check.find((x) => x.s === s), o = d.ok.find((x) => x.s === s), ad = d.add.find((x) => x.s === s);
  const today = new Date().toISOString().slice(0, 10);
  const rows = [];
  const row = (k, v, cls) => { if (v) rows.push(`<dt>${esc(k)}</dt><dd${cls ? ` class="${cls}"` : ''}>${esc(v)}</dd>`); };
  const status = c ? ['Check these', c.issues.join(' · '), 'warn'] : o ? ['Boarded', o.notes.join(' · '), 'ok'] : ad ? ['Add to trip — not on the manifest', ad.problems.join(' · '), 'info'] : s.res === 'reject' ? ['Marked not flying', '', ''] : ['', '', ''];
  row('Status', status[0] + (status[1] ? ` — ${status[1]}` : ''), status[2]);
  const e = (c || o)?.e;
  if (e) row('Trip sheet', formatEntryLF(e));
  row('Name on ID', [id.last, [id.first, id.middle].filter(Boolean).join(' ')].filter(Boolean).join(', '));
  row('Sex', sexWord(id.sex) || 'Not given');
  row('Birth date', id.dob ? `${fmtDate(id.dob)} (age ${ageOn(id.dob)})` : '');
  row('Read from', KIND_LABEL[id.kind] || id.kind);
  if (id.kind !== 'typed') {
    row('Document number', id.docNumber || (id.docTail ? '··' + id.docTail : ''));
    row('Issued by', [id.issuer, id.country].filter(Boolean).join(', '));
    row('Nationality', id.nationality);
    row('Issued', fmtDate(id.issued));
    row('Expires', id.exp ? fmtDate(id.exp) + (id.exp < today ? ' — EXPIRED' : '') : '', id.exp && id.exp < today ? 'warn' : '');
    if (id.kind === 'license') row('REAL ID', id.realId === true ? 'Yes (star)' : id.realId === false ? 'No — not REAL ID compliant' : 'Not indicated', id.realId === false ? 'warn' : '');
    row('Address', id.address);
    row('Height', id.height); row('Weight', id.weight); row('Eyes', id.eyes); row('Hair', id.hair);
    row('License class', id.licenseClass); row('Restrictions', id.restrictions); row('Endorsements', id.endorsements);
    row('Optional data', id.optional);
    if (id.checks) row('Check digits', [['DOB', id.checks.dob], ['expiry', id.checks.exp], ['number', id.checks.num], ['overall', id.checks.composite]].map(([k, v]) => `${k} ${v ? '✓' : '✗'}`).join(' · '));
  }
  if (s.orig) row('Originally read', idEntryLF(s.orig) + ' (edited by hand since)', 'warn');
  if (s.at) row('Checked at', s.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
  return rows.join('');
}

// Numeric keypads on phones have no "/": type 03071981 and it becomes 03/07/1981.
$('ed-dob').addEventListener('input', (ev) => {
  const el = ev.target;
  if (ev.data && ev.data.includes('/')) dobManual = true;
  if (dobManual) return;
  const d = el.value.replace(/\D/g, '').slice(0, 8);
  el.value = d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
});

$('ed-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const err = (m) => { $('ed-err').textContent = m; };
  const dobRaw = $('ed-dob').value.trim();
  const dob = dobRaw ? parseDob(dobRaw) : null;
  if (dobRaw && !dob) return err('Birth date should look like 03/07/1981.');
  const { kind, e, s } = edTarget;
  if (s || kind === 'id') {
    const first = $('ed-first').value.trim(), middle = $('ed-middle').value.trim(), last = $('ed-last').value.trim();
    if (!last) return err('Last name is required.');
    if (!dob) return err('Birth date is required for an ID.');
    if (s) {
      s.orig ||= s.id; // keep what was actually read, shown in the details
      s.id = { ...s.id, first, middle, last, sex: edSex, dob };
      s.edited = true;
    } else {
      ed.close();
      accept({ kind: 'typed', first, middle, last, sex: edSex, dob, exp: null, realId: null, issuer: '', country: '', docTail: '' });
      return;
    }
  } else {
    const name = $('ed-name').value.replace(/\s+/g, ' ').trim();
    if (!name) return err('Name is required.');
    if (kind === 'new') {
      if (!addEntries([{ name, sex: edSex, dob, joining: true }])) return err('That person is already on the list.');
    } else Object.assign(e, { name, sex: edSex, dob, uncertain: false });
  }
  ed.close();
  render();
});
$('ed-cancel').addEventListener('click', () => ed.close());
$('ed-delete').addEventListener('click', () => {
  const { e, s } = edTarget;
  if (s) scans = scans.filter((x) => x !== s);
  if (e) sheet = sheet.filter((x) => x !== e);
  ed.close();
  render();
});
$('add-person').addEventListener('click', () => openEditor('new'));
$('type-id').addEventListener('click', () => openEditor('id'));

// ---------- paste a list (e.g. names from an email) ----------
const pasteDlg = $('paste');
$('paste-open').addEventListener('click', () => { $('paste-text').value = ''; $('paste-err').textContent = ''; pasteDlg.showModal(); });
$('paste-cancel').addEventListener('click', () => pasteDlg.close());
$('paste-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const found = parseSheet($('paste-text').value);
  if (!found.length) { $('paste-err').textContent = 'No names found. One person per line, e.g. Jane Doe (Female - 3/7/1981).'; return; }
  const n = addEntries(found);
  pasteDlg.close();
  render();
  $('sheet-status').textContent = `Added ${n} passenger${n === 1 ? '' : 's'}${found.length > n ? ` (${found.length - n} already on the list)` : ''}.`;
});

// OCR a trip-sheet photo -> list of "Name (Sex - m/d/yyyy)" lines ("  ??" = unsure).
// Tesseract's page layout often skips a dot-printed, tilted passenger block as "not text", so we
// also read the page in overlapping horizontal strips as uniform text blocks (PSM 6) at two
// strip sizes and scales, then let all passes vote per person. Tuned on real trip-sheet photos.
// Passes run in order, best first; we stop early once we have as many confident names as the
// sheet says to expect ("Pax (24)").
const SHEET_PASSES = [
  { strips: 6, overlap: 0.5, side: 2200, psm: 6 },
  { strips: 1, overlap: 0, side: 2600, psm: 3 },
  { strips: 10, overlap: 0.6, side: 2200, psm: 6 },
  { strips: 8, overlap: 0.5, side: 1600, psm: 6 },
];
async function readSheetImage(bmp, onProgress = () => {}, { passes = SHEET_PASSES, deskew = true, raw = false } = {}) {
  const W = bmp.width, H = bmp.height;
  const jobs = [];
  for (const [pi, c] of passes.entries()) {
    const step = H / c.strips, h = Math.min(H, step * (1 + c.overlap));
    for (let y = 0; y < H - step * 0.5; y += step) jobs.push({ pi, c, y, h: Math.min(h, H - y) });
  }
  const texts = passes.map(() => []);
  const result = () => {
    const joined = texts.filter((t) => t.length).map((t) => t.join('\n'));
    return { lines: raw ? joined : voteSheetReads(joined), expected: expectedPaxCount(joined) };
  };
  for (const [k, j] of jobs.entries()) {
    // Finished a pass? If confident names already match the expected count, skip the rest.
    if (k > 0 && j.pi !== jobs[k - 1].pi && !raw) {
      const r = result();
      if (r.expected && r.lines.filter((l) => !l.includes('??')).length === r.expected) { onProgress(1, 1); return r; }
    }
    onProgress(k, jobs.length);
    // Photos have perspective: lower lines tilt more than upper ones, so straighten each strip on its own.
    const slope = deskew && j.c.strips > 1 ? estimateSlope(bmp, 0, j.y, W, j.h) : 0;
    texts[j.pi].push(await ocr(grab(bmp, 0, j.y, W, j.h, { maxSide: j.c.side, slope }), '', j.c.psm));
  }
  onProgress(jobs.length, jobs.length);
  return result();
}

// Local testing only: open the page with #debug to expose the OCR helpers to test scripts.
if (location.hash === "#debug") window.__idcheck = { readSheetImage, ocr, grab, estimateSlope, sheetLinesFromOcr, parseSheetLine, voteSheetReads };

// ---------- offline ----------
// sw.js keeps a copy of this page so it opens with no signal (see src/sw.js). Needs https (or localhost).
{
  const built = document.querySelector('meta[name=build]')?.content;
  const version = built && !built.includes('__') ? new Date(built).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const el = $('offline-status');
  const show = (ok) => { el.textContent = (ok ? '✓ Works offline · ' : '') + (version ? `version ${version}` : ''); };
  show(false);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => show(true)).catch(() => {});
  }
  if (!navigator.onLine) banner('b', 'Offline — using the copy saved on this phone', version ? `Version ${version}` : '');
}

// Warm up the engines in the background so the first scan is fast.
render();
setTimeout(() => { initBarcode().catch(console.warn); initOcr().catch((e) => banner('r', 'OCR failed to start', e.message)); }, 300);
