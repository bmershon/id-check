// Synthetic data only. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSheet, parseSheetLine, sheetLinesFromOcr, parseAamva, parseMrz, matchScan, docProblems, idEntry, checkDigit, parseDob, voteSheetReads, stripSharedLead, expectedPaxCount, lastFirst, idLastFirst, formatEntryLF, idEntryLF, byKey, nameSortKey,
} from '../src/parse.js';

test('trip sheet: JetInsight lines, OCR noise, dedupe across legs', () => {
  const txt = `
Leg 1  KTEB - KPBI  10:30
Jane Q Doe (Female - 3/7/81)
JOHN SMITH (Male - 12/25/1990)
Bob O'Neil (Fernale-1/2/05)
Leg 2
Jane Q Doe (Female - 3/7/81)
`;
  const s = parseSheet(txt);
  assert.equal(s.length, 3);
  assert.deepEqual(s[0], { name: 'Jane Q Doe', sex: 'F', dob: '1981-03-07', uncertain: false });
  assert.equal(s[1].name, 'John Smith');
  assert.equal(s[1].dob, '1990-12-25');
  assert.equal(s[2].sex, 'F');
  assert.equal(s[2].dob, '2005-01-02');
});

test('trip sheet: checkbox misread as leading letters is dropped', () => {
  for (const junk of ['O', 'CO', 'CL', 'UD', 'CJ', 'J', 'a C', 'Pax', '[]', 'O0'])
    assert.equal(parseSheetLine(`${junk} Jane Doe (Female - 3/7/81)`).name, 'Jane Doe', junk);
  assert.equal(parseSheetLine('O Jane Q Doe (Female - 3/7/81)').name, 'Jane Q Doe');
  assert.equal(parseSheetLine('Al Smith (Male - 1/1/70)').name, 'Al Smith');
  assert.equal(parseSheetLine('JO SMITH (Female - 1/1/70)').name, 'Jo Smith');
});

test('sheet OCR voting across passes', () => {
  const lines = voteSheetReads([
    'Jane Doe (Female - 3/7/81)\nJohn Smith (Male - 1/2/90)',
    'Jane Doe (Female - 3/7/81)\nJohn Srnith (Male - 1/2/90)\nJohn Smith (Male - 1/2/90)', // same line in two strips
    'Jane Doe (Fernale - 3/7/81)\nJohn Smith (Male - 1/2/90)\nCut Of (Male - 9/9/99)',
  ]);
  assert.deepEqual(lines, ['Jane Doe (Female - 3/7/1981)', 'John Smith (Male - 1/2/1990)', 'Cut Of (Male - 9/9/1999)  ??']);
  assert.deepEqual(voteSheetReads(['Wheels up 10:30', 'Mary Jones']), ['Mary Jones  ??']);
});

test('shared checkbox lead across lines is stripped', () => {
  const ppl = ['OAditya Peri', 'OAmanda Schuh', 'OBenjamin Newton', 'Cody Tolve', 'OCrystal Moen'].map((name) => ({ name }));
  assert.deepEqual(stripSharedLead(ppl).map((p) => p.name), ['Aditya Peri', 'Amanda Schuh', 'Benjamin Newton', 'Cody Tolve', 'Crystal Moen']);
  const tok = ['oO Aditya Peri', 'oO Amanda Schuh', 'oO Benjamin Newton', 'Cody Tolve'].map((name) => ({ name }));
  assert.deepEqual(stripSharedLead(tok).map((p) => p.name), ['Aditya Peri', 'Amanda Schuh', 'Benjamin Newton', 'Cody Tolve']);
  // real names that happen to share a first name are left alone
  const real = ['Ben Adams', 'Ben Brown', 'Ben Clark', 'Amy Dunn'].map((name) => ({ name }));
  assert.deepEqual(stripSharedLead(real).map((p) => p.name), ['Ben Adams', 'Ben Brown', 'Ben Clark', 'Amy Dunn']);
});

test('expected passenger count from the sheet', () => {
  assert.equal(expectedPaxCount(['Crew\n  Pax (24)  O Aditya Peri', 'Pax (24)', 'Pax (21)']), 24);
  assert.equal(expectedPaxCount(['Passengers: 7']), 7);
  assert.equal(expectedPaxCount(['no count here']), null);
});

test('voting: same birth date + shared surname is one person', () => {
  const v = voteSheetReads(['Aditya Peri (Male - 1/20/84)', 'Aditya Peri (Male - 1/20/84)', 'pi. a Aditus Peri (Male - 1/20/84)']);
  assert.deepEqual(v, ['Aditya Peri (Male - 1/20/1984)']);
});

test('last name first + sorting', () => {
  assert.equal(lastFirst('Jane Quinn Doe'), 'Doe, Jane Quinn');
  assert.equal(lastFirst('Danelle Van Der Koon'), 'Van Der Koon, Danelle');
  assert.equal(lastFirst('John Smith Jr'), 'Smith, John Jr');
  assert.equal(lastFirst('Cher'), 'Cher');
  assert.equal(idLastFirst({ first: 'Anna', middle: 'Maria', last: 'Eriksson' }), 'Eriksson, Anna Maria');
  assert.equal(formatEntryLF({ name: 'Ben Franklin', sex: 'M', dob: '1956-01-17' }), 'Franklin, Ben (Male - 1/17/1956)');
  assert.equal(idEntryLF({ first: 'Jon', middle: '', last: 'Smith', sex: 'M', dob: '1990-01-01' }), 'Smith, Jon (Male - 1/1/1990)');
  const names = ['Danelle Van Der Koon', 'Aditya Peri', 'Elizabeth McKellar', 'Shea Jones', 'Michael Moreno'];
  assert.deepEqual([...names].sort(byKey(nameSortKey)), ['Shea Jones', 'Elizabeth McKellar', 'Michael Moreno', 'Aditya Peri', 'Danelle Van Der Koon']);
  // round trip: a "Last, First (Sex - DOB)" line reads back as the same person
  assert.deepEqual(parseSheetLine('Van Der Koon, Danelle (Female - 11/19/1987)'), { name: 'Danelle Van Der Koon', sex: 'F', dob: '1987-11-19', uncertain: false });
});

test('trip sheet: plain names and LAST, FIRST', () => {
  assert.deepEqual(parseSheetLine('DOE, JANE'), { name: 'Jane Doe', sex: null, dob: null, uncertain: false });
  assert.equal(parseSheetLine('1. Mary Jones').name, 'Mary Jones');
  assert.equal(parseSheetLine('☐ Mary Jones').name, 'Mary Jones');
  assert.equal(parseSheetLine('Departure 10:30'), null);
  assert.equal(parseSheetLine('Passengers'), null);
});

test('sheet OCR keeps only full rows when present', () => {
  const lines = sheetLinesFromOcr('CREW ITINERARY\nTail N123AB\nJane Doe (Female - 3/7/81)\nWheels up 10:00');
  assert.deepEqual(lines, ['Jane Doe (Female - 3/7/1981)']);
});

const AAMVA = '@\n\x1e\rANSI 636014090102DL00410278ZC03190024DLDAQD1234567\nDCSDOE\nDDEN\nDACJANE\nDDFN\nDADQUINN\nDDGN\nDCAC\nDCBNONE\nDCDNONE\nDBD01012020\nDBB03071981\nDBA03072099\nDBC2\nDAU065 IN\nDAYBRO\nDAG123 MAIN ST\nDAISACRAMENTO\nDAJCA\nDAK958220000\nDCF00000000000000\nDCGUSA\nDDAF\nDDB08292017\r';

test('AAMVA license barcode', () => {
  const id = parseAamva(AAMVA);
  assert.equal(id.last, 'Doe');
  assert.equal(id.first, 'Jane');
  assert.equal(id.middle, 'Quinn');
  assert.equal(id.dob, '1981-03-07');
  assert.equal(id.exp, '2099-03-07');
  assert.equal(id.sex, 'F');
  assert.equal(id.realId, true);
  assert.equal(id.issuer, 'CA');
  assert.equal(id.docNumber, 'D1234567');
  assert.equal(id.issued, '2020-01-01');
  assert.equal(id.address, '123 Main St, Sacramento, CA, 95822');
  assert.equal(id.height, '5′5″');
  assert.equal(id.eyes, 'Brown');
  assert.equal(id.licenseClass, 'C');
  assert.equal(id.restrictions, '');
  assert.equal(idEntry(id), 'Jane Quinn Doe (Female - 3/7/1981)');
  assert.deepEqual(docProblems(id), []);
  const non = parseAamva(AAMVA.replace('DDAF', 'DDAN').replace('DBA03072099', 'DBA03072020'));
  assert.deepEqual(docProblems(non, new Date(2026, 0, 1)), ['expired 3/7/2020', 'not REAL ID']);
});

test('AAMVA Canadian date order', () => {
  const id = parseAamva('@\nANSI 636028080002DL00410200DLDAQX\nDCSROY\nDACANNE\nDBB19810307\nDBA20300307\nDBC2\nDCGCAN\n');
  assert.equal(id.dob, '1981-03-07');
});

test('typed birth dates', () => {
  assert.equal(parseDob('3/7/81'), '1981-03-07');
  assert.equal(parseDob('03/07/1981'), '1981-03-07');
  assert.equal(parseDob('03071981'), '1981-03-07');
  assert.equal(parseDob('2/30/1990'), null);
  assert.equal(parseDob(''), null);
});

test('MRZ check digits (ICAO 9303 examples)', () => {
  assert.equal(checkDigit('L898902C3'), '6');
  assert.equal(checkDigit('740812'), '2');
});

test('MRZ TD3 passport, with OCR noise', () => {
  const ocr = 'some header text\nP<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10\n';
  const id = parseMrz(ocr);
  assert.equal(id.kind, 'passport');
  assert.equal(id.last, 'Eriksson');
  assert.equal(id.first, 'Anna');
  assert.equal(id.middle, 'Maria');
  assert.equal(id.dob, '1974-08-12');
  assert.equal(id.exp, '2012-04-15');
  assert.equal(id.sex, 'F');
  assert.ok(id.checks.composite);
  assert.equal(id.docNumber, 'L898902C3');
  assert.equal(id.nationality, 'UTO');
  // O for 0 in digits, spaces, guillemets
  const noisy = parseMrz('P<UTOERIKSSON«ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO74O8122F12O4159ZE184226B<<<<< 10');
  assert.equal(noisy.dob, '1974-08-12');
  assert.equal(parseMrz('P<UTOERIKSSON<<ANNA\nL898902C36UTO7408125F1204159ZE184226B<<<<<10'), null, 'bad DOB check digit');
});

test('MRZ names: filler misread as K/C/E is dropped, real trailing E/K kept', () => {
  const l2 = 'L898902C36UTO7408122F1204159ZE184226B<<<<<10';
  const a = parseMrz('P<UTOERIKSSON<<ANNA<JANE<<<<<<<<<<<<<<<<<<<<\n' + l2);
  assert.equal(a.middle, 'Jane');
  const b = parseMrz('P<UTOBLACK<<JACK<<<<<KK<<<<C<<<<<<<<<<<<<<<<\n' + l2);
  assert.equal(b.last, 'Black');
  assert.equal(b.first, 'Jack');
  assert.equal(b.middle, '');
});

test('MRZ TD1 card', () => {
  const id = parseMrz('I<UTOD231458907<<<<<<<<<<<<<<<\n7408122F1204159UTO<<<<<<<<<<<6\nERIKSSON<<ANNA<MARIA<<<<<<<<<<');
  assert.equal(id.last, 'Eriksson');
  assert.equal(id.dob, '1974-08-12');
  assert.ok(id.checks.composite);
});

test('matching', () => {
  const sheet = parseSheet('Jane Q Doe (Female - 3/7/81)\nBen Franklin (Male - 1/17/1956)\nAl Smith');
  const jane = parseAamva(AAMVA);
  assert.deepEqual(matchScan(jane, sheet), { entryIndex: 0, status: 'match', notes: [] });
  const ben = { last: 'Franklin', first: 'Benjamin', middle: '', dob: '1956-01-17', sex: 'M' };
  assert.equal(matchScan(ben, sheet).status, 'match');
  assert.equal(matchScan({ ...ben, dob: '1956-01-18' }, sheet).status, 'mismatch');
  assert.equal(matchScan({ ...ben, sex: 'F' }, sheet).status, 'mismatch');
  // married name: given name + DOB match, surname differs
  const r = matchScan({ ...jane, last: 'Roe' }, sheet);
  assert.equal(r.status, 'mismatch');
  assert.equal(r.entryIndex, 0);
  assert.equal(matchScan({ last: 'Nobody', first: 'Zed', dob: '2000-01-01' }, sheet).status, 'new');
  // no DOB on sheet: name alone
  const al = matchScan({ last: 'Smith', first: 'Albert', dob: '1970-01-01', sex: 'M' }, sheet);
  assert.equal(al.status, 'match');
  assert.equal(al.entryIndex, 2);
});
