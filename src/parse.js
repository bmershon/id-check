// Pure parsing + matching logic. No DOM, no I/O — unit-tested in test/parse.test.js.

// ---------- names ----------

export function normName(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]+/g, ' ')
    .trim();
}
export const tokens = (s) => normName(s).split(' ').filter(Boolean);

const titleCase = (s) =>
  String(s || '').toLowerCase().replace(/(^|[\s\-'])([a-z])/g, (m, a, b) => a + b.toUpperCase());

const NICK = [
  ['ROBERT', 'BOB', 'BOBBY', 'ROB', 'ROBBIE', 'BERT'], ['WILLIAM', 'BILL', 'BILLY', 'WILL', 'WILLIE', 'LIAM'],
  ['JAMES', 'JIM', 'JIMMY', 'JAMIE'], ['MICHAEL', 'MIKE', 'MICKEY'], ['RICHARD', 'RICK', 'RICH', 'DICK', 'RICKY'],
  ['ELIZABETH', 'LIZ', 'BETH', 'BETSY', 'LIZZIE', 'ELIZA', 'BETTY', 'LISA'], ['KATHERINE', 'KATE', 'KATIE', 'KATHY', 'KAT', 'KITTY'],
  ['CATHERINE', 'CATHY', 'KATE', 'CAT'], ['MARGARET', 'MAGGIE', 'PEGGY', 'MEG', 'PEG'], ['JOSEPH', 'JOE', 'JOEY'],
  ['THOMAS', 'TOM', 'TOMMY'], ['CHARLES', 'CHARLIE', 'CHUCK', 'CHAS'], ['EDWARD', 'ED', 'EDDIE', 'TED', 'NED'],
  ['THEODORE', 'TED', 'TEDDY', 'THEO'], ['ANTHONY', 'TONY'], ['ALEXANDER', 'ALEX', 'XANDER', 'SASHA'],
  ['ALEXANDRA', 'ALEX', 'LEXI', 'SASHA'], ['CHRISTOPHER', 'CHRIS', 'KIT'], ['CHRISTINE', 'CHRIS', 'TINA'],
  ['DANIEL', 'DAN', 'DANNY'], ['DAVID', 'DAVE'], ['STEPHEN', 'STEVE'], ['STEVEN', 'STEVE'], ['MATTHEW', 'MATT'],
  ['NICHOLAS', 'NICK', 'NICKY'], ['PATRICK', 'PAT'], ['PATRICIA', 'PAT', 'PATTY', 'TRISH'], ['SAMUEL', 'SAM'],
  ['SAMANTHA', 'SAM'], ['BENJAMIN', 'BEN', 'BENNY'], ['JONATHAN', 'JON'], ['JOHN', 'JACK', 'JOHNNY'],
  ['GREGORY', 'GREG'], ['JEFFREY', 'JEFF'], ['GEOFFREY', 'GEOFF', 'JEFF'], ['TIMOTHY', 'TIM'], ['PETER', 'PETE'],
  ['ANDREW', 'ANDY', 'DREW'], ['DOUGLAS', 'DOUG'], ['DONALD', 'DON'], ['RONALD', 'RON'], ['KENNETH', 'KEN', 'KENNY'],
  ['LAWRENCE', 'LARRY'], ['GERALD', 'JERRY'], ['FREDERICK', 'FRED', 'FREDDIE'], ['HENRY', 'HANK', 'HARRY'],
  ['HAROLD', 'HAL', 'HARRY'], ['JENNIFER', 'JEN', 'JENNY'], ['JESSICA', 'JESS', 'JESSIE'], ['REBECCA', 'BECKY', 'BECCA'],
  ['SUSAN', 'SUE', 'SUZY'], ['DEBORAH', 'DEB', 'DEBBIE'], ['VICTORIA', 'VICKY', 'TORI'], ['ABIGAIL', 'ABBY'],
  ['NATHANIEL', 'NATE', 'NATHAN'], ['NATHAN', 'NATE'], ['ZACHARY', 'ZACH', 'ZACK'], ['JACOB', 'JAKE'],
  ['JOSHUA', 'JOSH'], ['MADISON', 'MADDIE'], ['MADELINE', 'MADDIE', 'MADDY'], ['OLIVIA', 'LIV'], ['EMILY', 'EM'],
  ['ELEANOR', 'ELLIE', 'NORA'], ['GABRIEL', 'GABE'], ['GABRIELLE', 'GABBY'], ['VINCENT', 'VINNIE', 'VINCE'],
  ['PHILIP', 'PHIL'], ['PHILLIP', 'PHIL'], ['RAYMOND', 'RAY'], ['WALTER', 'WALT'], ['LEONARD', 'LEN', 'LENNY', 'LEO'],
  ['FRANCIS', 'FRANK'], ['FRANKLIN', 'FRANK'], ['FRANCES', 'FRAN', 'FRANNIE'], ['ALBERT', 'AL', 'BERT'], ['ALFRED', 'AL', 'ALFIE'],
];
const nickGroups = new Map();
for (const g of NICK) for (const n of g) nickGroups.set(n, [...(nickGroups.get(n) || []), g]);
const nickMatch = (a, b) => (nickGroups.get(a) || []).some((g) => g.includes(b));

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// Same token, allowing one OCR/typo slip on longer names.
function tokEq(a, b) {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  return n >= 5 && editDistance(a, b) <= 1;
}
// Given-name comparison: equal, nickname, prefix (Ben/Benjamin, MRZ truncation), or a lone initial.
function givenEq(a, b) {
  if (tokEq(a, b) || nickMatch(a, b)) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length === 1) return l[0] === s;
  return s.length >= 3 && l.startsWith(s);
}

// Compare a trip-sheet name (free text) against an ID's {first, middle, last}.
// Returns { last: bool, first: bool, exact: bool }.
export function compareNames(sheetName, id) {
  const st = tokens(sheetName);
  const lastT = tokens(id.last);
  const givenT = [...tokens(id.first), ...tokens(id.middle)];
  if (!st.length || !lastT.length) return { last: false, first: false, exact: false };
  // Which sheet tokens hit the ID surname?
  const lastHits = st.map((t) => lastT.some((l) => tokEq(t, l)));
  const last = lastHits.some(Boolean);
  // Given name: any non-surname sheet token matching any ID given token (first token preferred).
  const others = st.filter((_, i) => !lastHits[i]);
  const first = others.some((t) => givenT.some((g) => givenEq(t, g)));
  const exact = normName(sheetName) === normName([id.first, id.middle, id.last].filter(Boolean).join(' ')) ||
    normName(sheetName) === normName([id.first, id.last].join(' '));
  return { last, first, exact };
}

// ---------- dates ----------

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => (validYMD(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null);
function validYMD(y, m, d) {
  if (!(y > 1890 && y < 2200 && m >= 1 && m <= 12 && d >= 1)) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}
// Two-digit year: birth dates are never in the future; expiry dates are within ~50 years ahead.
function century(yy, kind, now = new Date()) {
  const cur = now.getFullYear() % 100;
  if (kind === 'birth') return yy > cur ? 1900 + yy : 2000 + yy;
  return yy >= 70 ? 1900 + yy : 2000 + yy;
}
// Typed birth date: "3/7/81", "03/07/1981", "03071981". Returns ISO or null.
export function parseDob(s) {
  const t = String(s || '').trim();
  const m = t.match(/^(\d{1,2})\D+(\d{1,2})\D+(\d{4}|\d{2})$/) || t.replace(/\D/g, '').match(/^(\d{2})(\d{2})(\d{4}|\d{2})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? century(+m[3], 'birth') : +m[3];
  return iso(y, +m[1], +m[2]);
}
export function fmtDate(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${m}/${d}/${y}`;
}

// ---------- trip sheet ----------

// Any short word is accepted here (OCR turns "Female" into "Fernale", "Fema1e"...); sexFrom() decides.
const SEX_WORD = "[A-Za-z][A-Za-z0-9|' ]{0,12}?";
const ROW = new RegExp(
  String.raw`^(.*?)\s*[\(\[{<]\s*(` + SEX_WORD + String.raw`)\s*[-–—~:,.=_]*\s*` +
    String.raw`(\d{1,2})\s*[\/\-.,lI|]\s*(\d{1,2})\s*[\/\-.,lI|]\s*(\d{2,4})\s*[\)\]}>]?\s*(.*)$`,
  'i'
);

function sexFrom(word) {
  const w = String(word || '').toLowerCase().trim();
  if (!w) return null;
  if (w.startsWith('f')) return 'F';
  if (w.startsWith('m')) return 'M';
  if (w.startsWith('x') || w.startsWith('n') || w.startsWith('u') || w.startsWith('o')) return 'X';
  return null;
}
export const sexWord = (s) => ({ M: 'Male', F: 'Female', X: 'Unspecified' })[s] || '';

function cleanSheetName(s) {
  let n = String(s)
    .replace(/^[\s\-–—•·*>□■☐☑✓✔✗\[\]()]+/, '')
    .replace(/^\s*(?:\d{1,3}|[a-z])\s*[.):]\s+/i, '') // "1. Jane" / "a) Jane"
    .replace(/^\s*(?:pax|passenger|crew|pic|sic|fa)\s*[:\-]\s*/i, '')
    .replace(/[|_~"“”`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // "DOE, JANE M" -> "JANE M DOE"
  const m = n.match(/^([A-Za-z'\- ]+),\s*([A-Za-z'.\- ]+)$/);
  if (m) n = `${m[2].trim()} ${m[1].trim()}`;
  n = n.replace(/[^A-Za-zÀ-ÿ'.\- ]/g, '').replace(/\s+/g, ' ').trim();
  n = stripCheckbox(n);
  return n === n.toUpperCase() ? titleCase(n) : n;
}

// A checkbox in front of a name OCRs as a short junk token: "O", "CO", "CL", "UD", "J", "a", "Pax"...
// Drop such leading tokens while at least two real name words remain. Short ALL-CAPS tokens only
// count as junk when the rest of the name is mixed case (so "JO SMITH" on an all-caps sheet survives).
function stripCheckbox(n) {
  const t = n.split(' ');
  const isJunk = (tok, rest) =>
    /^[a-z]$/.test(tok) || /^pax$/i.test(tok) || /^[^A-Za-z]+$/.test(tok) ||
    (/^[A-Z]{1,2}$/.test(tok) && rest !== rest.toUpperCase());
  while (t.length > 2 && isJunk(t[0], t.slice(1).join(' '))) t.shift();
  return t.join(' ');
}

// Parse one line of a trip sheet. Returns null for blank/junk lines.
export function parseSheetLine(line) {
  const raw = String(line || '').trim();
  if (!raw) return null;
  const m = raw.match(ROW);
  if (m) {
    const name = cleanSheetName(m[1]);
    const mo = +m[3], d = +m[4];
    let y = +m[5];
    if (m[5].length === 2) y = century(y, 'birth');
    else if (m[5].length === 3) return null;
    const dob = iso(y, mo, d);
    if (tokens(name).length >= 1 && dob) return { name, sex: sexFrom(m[2]), dob, uncertain: tokens(name).length < 2 };
  }
  // Plain name (pasted lists). Reject obvious non-names.
  if (/\d{3,}|:\d\d|@|https?:/i.test(raw)) return null;
  const name = cleanSheetName(raw.replace(/\(.*?\)/g, ''));
  const t = tokens(name);
  if (t.length < 2 || t.length > 5 || name.length > 48) return null;
  return { name, sex: null, dob: null, uncertain: false };
}

// Parse the whole sheet text; one entry per person (multi-leg sheets repeat names).
export function parseSheet(text) {
  const out = [];
  const seen = new Set();
  for (const line of String(text || '').split(/\r?\n/)) {
    const p = parseSheetLine(line);
    if (!p) continue;
    const key = normName(p.name) + '|' + (p.dob || '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

// From raw OCR of a photographed sheet, keep only lines that look like
// "Name (Sex - m/d/yy)". If none do, fall back to plausible plain-name lines.
export function sheetLinesFromOcr(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const strict = [];
  for (const l of lines) {
    const m = l.match(ROW);
    if (!m) continue;
    const p = parseSheetLine(l);
    if (p && p.dob) strict.push(formatEntry(p) + (p.uncertain ? '  ??' : ''));
  }
  if (strict.length) return [...new Set(strict)];
  return [...new Set(lines.map(parseSheetLine).filter(Boolean).map((p) => p.name + '  ??'))];
}

// Combine several OCR passes over the same sheet (whole page + overlapping strips).
// Every "Name (Sex - DOB)" read is a vote; reads with the same DOB and a similar name are the
// same person. A person seen only once is kept but marked "??" (could be a misread or a line
// cut in half at a strip edge). If no pass finds any full rows, fall back to plain names.
export function voteSheetReads(texts) {
  const groups = []; // { dob, votes: Map(formatted -> { p, n }), total }
  // Same person? With the same birth date, one shared name word is enough ("pi. a Aditus Peri" = "Aditya Peri");
  // across different dates (merging a misread date) the names must agree more closely.
  const similar = (a, b, sameDob) => {
    const x = normName(a), y = normName(b);
    if (x === y || (Math.abs(x.length - y.length) <= 2 && editDistance(x, y) <= 2)) return true; // editDistance returns 3 for "far apart"
    const ta = x.split(' '), tb = y.split(' ');
    const shared = ta.filter((t) => t.length > 2 && tb.some((u) => tokEq(t, u))).length;
    return shared >= (sameDob ? 1 : Math.min(2, ta.length, tb.length));
  };
  for (const text of texts) {
    const seen = new Set(); // one vote per person per pass (overlapping strips read a line twice)
    for (const l of String(text || '').split(/\r?\n/)) {
      if (!ROW.test(l)) continue;
      const p = parseSheetLine(l);
      if (!p || !p.dob) continue;
      let g = groups.find((g) => g.dob === p.dob && [...g.votes.values()].some((v) => similar(v.p.name, p.name, true)));
      if (!g) groups.push((g = { dob: p.dob, votes: new Map(), total: 0, first: groups.length }));
      const f = formatEntry(p);
      const gk = groups.indexOf(g) + '|' + f;
      if (seen.has(gk)) continue;
      seen.add(gk);
      const v = g.votes.get(f) || { p, n: 0 };
      v.n++;
      g.votes.set(f, v);
      g.total++;
    }
  }
  if (!groups.length) return sheetLinesFromOcr(texts.join('\n'));
  // A misread birth date (5/27 vs 8/27) splits one person in two: merge groups with a similar name
  // whose dates differ by a digit or two into the bigger group; the majority date then wins.
  const bestOf = (g) => [...g.votes.values()].sort((a, b) => b.n - a.n)[0].p;
  for (let i = 0; i < groups.length; i++) {
    for (let j = 0; j < groups.length; j++) {
      const A = groups[i], B = groups[j];
      if (i === j || !A || !B || A.total < B.total) continue;
      if (editDistance(A.dob, B.dob) <= 1 && similar(bestOf(A).name, bestOf(B).name)) {
        for (const [f, v] of B.votes) { const w = A.votes.get(f) || { p: v.p, n: 0 }; w.n += v.n; A.votes.set(f, w); }
        A.total += B.total;
        groups[j] = null;
      }
    }
  }
  // A long line split in two leaves a one-word fragment ("ava (Male - 11/19/85)") sharing a full entry's date: drop it.
  const live = groups.filter(Boolean);
  const kept = live.filter((g) => !(tokens(bestOf(g).name).length < 2 && live.some((h) => h !== g && h.dob === g.dob && tokens(bestOf(h).name).length >= 2)));
  const picked = kept.map((g) => {
    const best = [...g.votes.values()].sort((a, b) => b.n - a.n || tokens(b.p.name).length - tokens(a.p.name).length)[0];
    return { ...best.p, uncertain: g.total < 2 || best.p.uncertain };
  });
  return stripSharedLead(picked).map((p) => formatEntry(p) + (p.uncertain ? '  ??' : ''));
}

// Names on a list don't all start the same way. If many lines begin with the same short
// non-name token ("O", "CO", "[]" — a checkbox) or the same capital glued to the real name
// ("OAditya", "OAmanda"), that's the checkbox: strip it from every line.
export function stripSharedLead(people) {
  if (people.length < 4) return people;
  const often = (counts) => new Set([...counts].filter(([, n]) => n >= 3 && n >= people.length * 0.25).map(([k]) => k));
  const tally = (keys) => keys.reduce((m, k) => (k ? m.set(k, (m.get(k) || 0) + 1) : m), new Map());
  const looksLikeName = (t) => /^[A-Z][a-z'-]+$/.test(t);
  const sharedTok = often(tally(people.map((p) => {
    const t = p.name.split(' ');
    return t.length > 2 && !looksLikeName(t[0]) && t[0].length <= 3 ? t[0].toUpperCase() : null;
  })));
  const glued = /^([A-Z0-9])(?=[A-Z][a-z])/;
  const sharedCap = often(tally(people.map((p) => p.name.match(glued)?.[1])));
  return people.map((p) => {
    let t = p.name.split(' ');
    if (t.length > 2 && sharedTok.has(t[0].toUpperCase())) t = t.slice(1);
    let name = t.join(' ');
    const m = name.match(glued);
    if (m && sharedCap.has(m[1])) name = name.slice(1);
    return name === p.name ? p : { ...p, name };
  });
}

// The sheet often states how many passengers to expect, e.g. "Pax (24)". Most common reading wins.
export function expectedPaxCount(texts) {
  const counts = new Map();
  for (const t of texts) for (const m of String(t || '').matchAll(/\b(?:pax|passengers?)\s*[(\[{:]\s*(\d{1,3})\s*[)\]}]?/gi)) {
    const n = +m[1];
    if (n > 0 && n < 400) counts.set(n, (counts.get(n) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

export function formatEntry(p) {
  const bits = [sexWord(p.sex), fmtDate(p.dob)].filter(Boolean);
  return bits.length ? `${p.name} (${bits.join(' - ')})` : p.name;
}

// ---------- AAMVA (PDF417 on US/Canadian licenses) ----------

const AAMVA_CODES = new Set(['DAA','DAB','DAC','DAD','DAG','DAH','DAI','DAJ','DAK','DAQ','DAR','DAS','DAT','DAU','DAW','DAY','DAZ','DBA','DBB','DBC','DBD','DCA','DCB','DCD','DCE','DCF','DCG','DCH','DCI','DCJ','DCK','DCL','DCS','DCT','DCU','DDA','DDB','DDC','DDD','DDE','DDF','DDG','DDH','DDI','DDJ','DDK','DDL','DCM','DCN','DCO','DCP','DCQ','DCR','DAE','DAF','DAL','DAM','DAN','DAO','DAP','DAV','DAX','DBE','DBF','DBG','DBH','DBI','DBJ','DBK','DBL','DBM','DBN','DBO','DBP','DBQ','DBR','DBS']);

function aamvaDate(s, country) {
  const d = String(s || '').replace(/\D/g, '');
  if (d.length !== 8) return null;
  const a = +d.slice(0, 2);
  // US: MMDDCCYY. Canada: CCYYMMDD. A leading "19"/"20" can't be a month.
  if (a > 12 || country === 'CAN') return iso(+d.slice(0, 4), +d.slice(4, 6), +d.slice(6, 8));
  return iso(+d.slice(4, 8), +d.slice(0, 2), +d.slice(2, 4));
}

export function parseAamva(text) {
  const s = String(text || '');
  if (!/ANSI|AAMVA|DAQ|DCS|DBB/.test(s)) return null;
  const f = {};
  for (let line of s.split(/[\r\n\x1e\x1d]+/)) {
    // The first element is glued to the subfile header: "...DLDAQ123" / "ANSI 636...DLDCAC".
    const g = line.match(/(?:DL|ID)((?:D[A-Z]{2}|Z[A-Z]{2}).*)$/);
    if (/ANSI|AAMVA/.test(line) && g) line = g[1];
    else if (/^(DL|ID)D[A-Z]{2}/.test(line)) line = line.slice(2);
    const code = line.slice(0, 3);
    if (AAMVA_CODES.has(code) && !(code in f)) f[code] = line.slice(3).trim();
  }
  let last = f.DCS || f.DAB || '';
  let first = f.DAC || f.DCT || '';
  let middle = f.DAD || '';
  if (!last && f.DAA) {
    const parts = f.DAA.split(/[,$]/).map((x) => x.trim());
    [last, first = '', middle = ''] = parts;
  }
  if (first.includes(',') || (!f.DAC && f.DCT && first.includes(' '))) {
    const [a, ...rest] = first.split(/[,\s]+/);
    first = a;
    middle = middle || rest.join(' ');
  }
  const clean = (x) => titleCase(String(x).replace(/\b(NONE|UNAVL|UNAVAIL)\b/gi, '').replace(/\s+/g, ' ').trim());
  const country = f.DCG || (/ANSI 6360(2[89]|3\d)/.test(s) ? 'CAN' : 'USA');
  const sexRaw = (f.DBC || '').trim().toUpperCase();
  const sex = sexRaw === '1' || sexRaw === 'M' ? 'M' : sexRaw === '2' || sexRaw === 'F' ? 'F' : sexRaw === '9' || sexRaw === 'X' ? 'X' : null;
  const out = {
    kind: 'license',
    last: clean(last), first: clean(first), middle: clean(middle),
    dob: aamvaDate(f.DBB, country), exp: aamvaDate(f.DBA, country), sex,
    issuer: f.DAJ || '', country,
    // DDA: F = REAL ID compliant, N = not compliant. Missing = unknown.
    realId: f.DDA ? f.DDA.toUpperCase().startsWith('F') : null,
    docTail: (f.DAQ || '').replace(/\s/g, '').slice(-4),
    // Everything else the barcode carries, for the details view (memory only; never in the report).
    docNumber: (f.DAQ || '').trim(),
    issued: aamvaDate(f.DBD, country),
    address: [titleCase(f.DAG || ''), titleCase(f.DAH || ''), [titleCase(f.DAI || ''), f.DAJ || ''].filter(Boolean).join(', '), fmtZip(f.DAK)]
      .map((x) => x.trim()).filter(Boolean).join(', '),
    height: fmtHeight(f.DAU),
    weight: f.DAW ? `${+f.DAW} lb` : '',
    eyes: EYES[(f.DAY || '').trim().toUpperCase()] || (f.DAY || '').trim(),
    hair: HAIR[(f.DAZ || '').trim().toUpperCase()] || (f.DAZ || '').trim(),
    licenseClass: noneToEmpty(f.DCA), restrictions: noneToEmpty(f.DCB), endorsements: noneToEmpty(f.DCD),
  };
  if (!out.last || !out.dob) return null;
  return out;
}
const noneToEmpty = (v) => (v && !/^(NONE|N\/A|UNAVL)$/i.test(v.trim()) ? v.trim() : '');
const fmtZip = (z) => { const d = String(z || '').replace(/\D/g, ''); return d.length > 5 && !/^0+$/.test(d.slice(5)) ? `${d.slice(0, 5)}-${d.slice(5, 9)}` : d.slice(0, 5); };
function fmtHeight(v) {
  const m = String(v || '').match(/(\d+)\s*(IN|CM)?/i);
  if (!m) return '';
  const n = +m[1];
  if (/cm/i.test(m[2] || '')) return `${n} cm`;
  return n > 0 ? `${Math.floor(n / 12)}′${n % 12}″` : '';
}
const EYES = { BLK: 'Black', BLU: 'Blue', BRO: 'Brown', GRY: 'Gray', GRN: 'Green', HAZ: 'Hazel', MAR: 'Maroon', PNK: 'Pink', DIC: 'Dichromatic', MUL: 'Multicolor', AMB: 'Amber' };
const HAIR = { BAL: 'Bald', BLK: 'Black', BLN: 'Blond', BRO: 'Brown', GRY: 'Gray', RED: 'Red/Auburn', SDY: 'Sandy', WHI: 'White' };

// ---------- MRZ (passports: TD3; passport cards / ID cards: TD1) ----------

const MRZ_W = [7, 3, 1];
function charVal(c) {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55;
  return 0; // '<'
}
export function checkDigit(s) {
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += charVal(s[i]) * MRZ_W[i % 3];
  return String(sum % 10);
}
const TO_DIGIT = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6', A: '4', '<': '0' };
const TO_ALPHA = { 0: 'O', 1: 'I', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 8: 'B' };
const digits = (s) => [...s].map((c) => TO_DIGIT[c] || c).join('');
const alphas = (s) => [...s].map((c) => TO_ALPHA[c] || c).join('');
const checkOk = (field, cd) => checkDigit(field) === digits(cd);

export function cleanMrzLine(l) {
  return String(l || '')
    .toUpperCase()
    .replace(/[«‹＜]/g, '<')
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9<]/g, '');
}
const fit = (l, n) => (l.length >= n ? l.slice(0, n) : l + '<'.repeat(n - l.length));

function mrzName(field) {
  // SURNAME<<GIVEN<NAMES<<<<  (filler '<' often OCRs as K/C/E at the tail)
  // Drop the trailing filler run: it starts with a real '<' and contains only '<' (or K/C/E misreads of it),
  // so a name that itself ends in E/K/C ("ANNE<<<<") keeps its last letter.
  const f = alphas(field).replace(/<[<KCE]*$/, '');
  const [sur, giv = ''] = f.split('<<');
  const words = (x) => x.split('<').filter(Boolean).map(titleCase).join(' ');
  const given = words(giv).split(' ');
  return { last: words(sur), first: given[0] || '', middle: given.slice(1).join(' ') };
}
function mrzSex(c) {
  return c === 'M' ? 'M' : c === 'F' ? 'F' : c === '<' || c === 'X' ? 'X' : null;
}

function parseTD3(l1, l2) {
  l1 = fit(l1, 44); l2 = fit(l2, 44);
  if (l1[0] !== 'P') return null;
  const num = l2.slice(0, 9), dob = digits(l2.slice(13, 19)), exp = digits(l2.slice(21, 27));
  const checks = {
    dob: checkOk(dob, l2[19]),
    exp: checkOk(exp, l2[27]),
    num: checkOk(num, l2[9]),
  };
  const comp = l2.slice(0, 10) + dob + l2[19] + exp + l2[27] + l2.slice(28, 43);
  checks.composite = checkOk(comp, l2[43]);
  return { ...finishMrz('passport', alphas(l1.slice(2, 5)), mrzName(l1.slice(5)), dob, exp, l2[20], num, checks), nationality: alphas(l2.slice(10, 13)).replace(/</g, ''), optional: l2.slice(28, 42).replace(/</g, '') };
}
function parseTD1(l1, l2, l3) {
  l1 = fit(l1, 30); l2 = fit(l2, 30); l3 = fit(l3, 30);
  const num = l1.slice(5, 14), dob = digits(l2.slice(0, 6)), exp = digits(l2.slice(8, 14));
  const checks = { dob: checkOk(dob, l2[6]), exp: checkOk(exp, l2[14]), num: checkOk(num, l1[14]) };
  const comp = l1.slice(5, 30) + dob + l2[6] + exp + l2[14] + l2.slice(18, 29);
  checks.composite = checkOk(comp, l2[29]);
  const kind = /^(I|A|C)/.test(l1) && alphas(l1.slice(2, 5)) === 'USA' ? 'passport card' : 'ID card';
  return { ...finishMrz(kind, alphas(l1.slice(2, 5)), mrzName(l3), dob, exp, l2[7], num, checks), nationality: alphas(l2.slice(15, 18)).replace(/</g, ''), optional: (l1.slice(15, 30) + l2.slice(18, 29)).replace(/</g, '') };
}
function finishMrz(kind, country, name, dob, exp, sexC, num, checks) {
  const y = (s, k) => iso(century(+s.slice(0, 2), k), +s.slice(2, 4), +s.slice(4, 6));
  return {
    kind, country, ...name,
    dob: y(dob, 'birth'), exp: y(exp, 'expiry'), sex: mrzSex(sexC),
    docTail: num.replace(/</g, '').slice(-4),
    docNumber: num.replace(/</g, ''),
    realId: true, // passports and passport cards are REAL ID-acceptable
    checks,
    valid: checks.dob && checks.exp,
  };
}

// Find and parse an MRZ in OCR output. Returns the best candidate or null.
export function parseMrz(text) {
  const lines = String(text || '').split(/\r?\n/).map(cleanMrzLine).filter((l) => l.length >= 25);
  let best = null;
  const score = (r) => (r ? (r.checks.dob ? 2 : 0) + (r.checks.exp ? 2 : 0) + (r.checks.num ? 1 : 0) + (r.checks.composite ? 2 : 0) : -1);
  const consider = (r) => { if (r && r.last && (!best || score(r) > score(best))) best = r; };
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i], b = lines[i + 1], c = lines[i + 2];
    if (b && a.length >= 38 && b.length >= 38) {
      // line1 may have junk before the leading 'P'
      const p = a.search(/P[A-Z<0-9]{2}/);
      consider(parseTD3(p > 0 && a.length - p >= 40 ? a.slice(p) : a, b));
    }
    if (b && c && a.length <= 34 && b.length <= 34 && c.length <= 34) consider(parseTD1(a, b, c));
  }
  return best && best.valid ? best : null;
}

// ---------- matching ----------

// Classify an ID scan against the trip sheet.
// Returns { entryIndex, status: 'match'|'mismatch'|'new', notes: [] }
export function matchScan(id, sheet) {
  let best = null;
  sheet.forEach((e, i) => {
    const n = compareNames(e.name, id);
    const dobEq = e.dob && id.dob ? e.dob === id.dob : null;
    let score = 0;
    if (n.last) score += 3;
    if (n.first) score += 2;
    if (n.exact) score += 1;
    if (dobEq === true) score += 4;
    if (dobEq === false) score -= 1;
    // Need at least a name anchor: surname, or given name + DOB (e.g. married name change).
    const anchored = n.last || (n.first && dobEq);
    if (anchored && (!best || score > best.score)) best = { i, score, n, dobEq, e };
  });
  if (!best) return { entryIndex: -1, status: 'new', notes: [] };
  const { n, dobEq, e } = best;
  const notes = [];
  let status = 'match';
  if (dobEq === false) { status = 'mismatch'; notes.push(`DOB on ID ${fmtDate(id.dob)}, sheet ${fmtDate(e.dob)}`); }
  if (!n.last) { status = 'mismatch'; notes.push(`last name differs (ID: ${id.last})`); }
  if (!n.first) {
    if (dobEq === true) notes.push(`first name differs (ID: ${id.first})`);
    else { status = 'mismatch'; notes.push(`only last name matches (ID: ${id.first} ${id.last})`); }
  }
  if (e.sex && id.sex && e.sex !== id.sex && e.sex !== 'X' && id.sex !== 'X') {
    status = 'mismatch'; notes.push(`sex on ID ${sexWord(id.sex)}, sheet ${sexWord(e.sex)}`);
  }
  if (!e.dob) notes.push('no DOB on sheet');
  return { entryIndex: best.i, status, notes };
}

// Problems with the document itself, independent of the sheet.
export function docProblems(id, today = new Date()) {
  const p = [];
  const t = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  if (id.exp && id.exp < t) p.push(`expired ${fmtDate(id.exp)}`);
  if (id.kind === 'license' && id.realId === false) p.push('not REAL ID');
  return p;
}

// ---------- last-name-first display and sorting ----------
const PARTICLES = new Set(['VAN', 'VON', 'DER', 'DEN', 'DE', 'DA', 'DI', 'DEL', 'DELLA', 'LA', 'LE', 'DU', 'DOS', 'DAS', 'ST', 'SAINT', 'BIN', 'BEN', 'AL', 'EL', 'TER', 'TEN']);
const SUFFIXES = new Set(['JR', 'SR', 'II', 'III', 'IV', 'V']);

// Split a free-text "First Middle Last" name. Particles stay with the surname ("Danelle Van Der Koon"
// -> last "Van Der Koon"); suffixes are kept apart ("John Smith Jr" -> last "Smith", suffix "Jr").
export function splitName(name) {
  const t = String(name || '').trim().split(/\s+/).filter(Boolean);
  const suffix = [];
  while (t.length > 2 && SUFFIXES.has(normName(t.at(-1)))) suffix.unshift(t.pop());
  if (t.length < 2) return { first: '', last: t.join(' '), suffix: suffix.join(' ') };
  let i = t.length - 1;
  while (i > 1 && PARTICLES.has(normName(t[i - 1]))) i--;
  return { first: t.slice(0, i).join(' '), last: t.slice(i).join(' '), suffix: suffix.join(' ') };
}
const lf = (last, first, suffix) => (first ? `${last}, ${first}` : last) + (suffix ? ` ${suffix}` : '');
export const lastFirst = (name) => { const s = splitName(name); return lf(s.last, s.first, s.suffix); };
export const idLastFirst = (id) => lf(id.last, [id.first, id.middle].filter(Boolean).join(' '), '');
// Sort key: surname (ignoring particles' case/spacing), then given names.
export const nameSortKey = (name) => { const s = splitName(name); return normName(s.last + ' ' + s.first); };
export const idSortKey = (id) => normName(`${id.last} ${id.first} ${id.middle || ''}`);
export const byKey = (f) => (a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0);
const withDetails = (label, sex, dob) => {
  const bits = [sexWord(sex), fmtDate(dob)].filter(Boolean);
  return bits.length ? `${label} (${bits.join(' - ')})` : label;
};
export const formatEntryLF = (p) => withDetails(lastFirst(p.name), p.sex, p.dob);
export const idEntryLF = (id) => withDetails(idLastFirst(id), id.sex, id.dob);

export const idDisplayName = (id) => [id.first, id.middle, id.last].filter(Boolean).join(' ');
export const idEntry = (id) => formatEntry({ name: idDisplayName(id), sex: id.sex, dob: id.dob });
