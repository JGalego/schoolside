import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PREFERENCES, csvField, dropIndex, ofstedCell, tableCsv, tableRows } from '../../web/table.js';
import { makeSchool } from './fixtures.mjs';

const HOME = { lat: 51.55, lng: -0.17 };
const demand = [{ entry: '7', year: 2026, first_preferences: 440, places_offered: 200, all_preferences: 1500, first_preference_offers: 190, history: [] }];
const list = () => [
  makeSchool(1, 'First School', { ofsted: { headline: 'Outstanding', level: 5, headline_date: '2024-06-12' }, demand }),
  makeSchool(2, 'Second School', { la: 'Barnet', lat: 51.6, lng: -0.2, ofsted: { inspectorate: 'ISI' } }),
  makeSchool(3, 'Nowhere School', { lat: null, lng: null }),
];

test('a bare row: rank, name and what the school data alone can say', () => {
  const [first, second, third] = tableRows(list());
  assert.deepEqual([first.rank, second.rank, third.rank], [1, 2, 3]);
  assert.equal(first.name, 'First School');
  assert.equal(first.about, 'Primary · Ages 4–11 · Camden');
  assert.deepEqual(first.ofsted, { text: 'Outstanding', level: 5, date: '2024-06-12' });
  assert.deepEqual(first.demand.map((c) => c.text), ['2.2 first choices per place']);
  assert.deepEqual(second.demand, []);
  for (const key of ['miles', 'trip', 'sold', 'rent']) assert.equal(first[key], null, key);
  assert.equal(first.tripError, '');
  assert.equal(first.note, '');
});

test('schools with no Ofsted grade say why', () => {
  assert.deepEqual(ofstedCell(makeSchool(1, 'A')), { text: 'No Ofsted grade on file', level: 0, date: null });
  assert.equal(ofstedCell(makeSchool(1, 'A', { ofsted: { inspectorate: 'ISI' } })).text, 'Inspected by ISI');
});

test('the extras fill in the other columns', () => {
  const trips = {
    1: { trip: { minutes: 42, leave: '2026-12-04T07:48:00', atWork: '2026-12-04T08:30:00' } },
    2: { trip: null, error: 'No route by bus' },
  };
  const sales = { 1: { stats: { count: 12, median: 650000 } }, 2: { stats: { count: 0, median: null } } };
  const rows = tableRows(list(), {
    home: HOME,
    trip: (urn) => trips[urn],
    sold: (urn) => sales[urn],
    rent: (school) => ({ Camden: 2844 })[school.la],
    note: (urn) => (urn === 2 ? 'Ask about the waiting list' : ''),
  });
  assert.equal(rows[0].miles, 0);
  assert.ok(rows[1].miles > 3 && rows[1].miles < 5);
  assert.equal(rows[2].miles, null, 'no location, no distance');
  assert.deepEqual(rows[0].trip, { minutes: 42, leave: '07:48', atWork: '08:30' });
  assert.equal(rows[1].trip, null);
  assert.equal(rows[1].tripError, 'No route by bus');
  assert.equal(rows[2].tripError, '', 'not ranked yet is not an error');
  assert.deepEqual(rows[0].sold, { median: 650000, count: 12 });
  assert.deepEqual(rows[1].sold, { median: null, count: 0 });
  assert.equal(rows[2].sold, null);
  assert.deepEqual(rows.map((r) => r.rent), [2844, null, 2844]);
  assert.equal(rows[1].note, 'Ask about the waiting list');
});

test('only the first six fit on one application', () => {
  const many = Array.from({ length: 8 }, (_, i) => makeSchool(i + 1, `School ${i + 1}`));
  assert.equal(PREFERENCES, 6);
  assert.deepEqual(tableRows(many).map((r) => r.fits), [true, true, true, true, true, true, false, false]);
});

test('a dragged row lands in the gap it was dropped on', () => {
  const move = (order, from, over, lowerHalf) => {
    const to = dropIndex(from, over, lowerHalf);
    const next = [...order];
    next.splice(to, 0, ...next.splice(from, 1));
    return next.join('');
  };
  assert.equal(move('ABCD', 3, 0, false), 'DABC'); // last, dropped on the top of the first
  assert.equal(move('ABCD', 0, 3, true), 'BCDA'); // first, dropped on the bottom of the last
  assert.equal(move('ABCD', 0, 2, false), 'BACD'); // on the top half of C: just before it
  assert.equal(move('ABCD', 0, 2, true), 'BCAD');
  assert.equal(move('ABCD', 2, 1, false), 'ACBD');
  assert.equal(move('ABCD', 1, 1, false), 'ABCD'); // on itself: stays
  assert.equal(move('ABCD', 1, 1, true), 'ABCD');
  assert.equal(move('ABCD', 1, 0, true), 'ABCD'); // into the gap it is already beside
});

// --- the spreadsheet ---------------------------------------------------------------

/** A CSV file as rows of fields, reading quoted fields the way a spreadsheet does. */
function parseCsv(text) {
  const rows = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') (rows.at(-1).push(field), (field = ''));
    else if (c === '\r' && text[i + 1] === '\n') (rows.at(-1).push(field), (field = ''), rows.push([]), i++);
    else field += c;
  }
  assert.deepEqual(rows.pop(), []); // the file ends with a line end
  return rows;
}
const column = (rows, heading) => {
  const at = rows[0].indexOf(heading);
  assert.notEqual(at, -1, `no column called ${heading}`);
  return rows.slice(1).map((r) => r[at]);
};

test('a CSV field is bare unless it has to be quoted', () => {
  assert.equal(csvField('Graveney School'), 'Graveney School');
  assert.equal(csvField(61.6), '61.6');
  assert.equal(csvField(0), '0');
  assert.equal(csvField(null), '');
  assert.equal(csvField(undefined), '');
  assert.equal(csvField(NaN), '');
  assert.equal(csvField('St Mary\'s, Islington'), '"St Mary\'s, Islington"');
  assert.equal(csvField('The "Good" one'), '"The ""Good"" one"');
  assert.equal(csvField('line one\nline two'), '"line one\nline two"');
  assert.equal(csvField(' padded '), '" padded "');
});

test('text that a spreadsheet would run as a formula is defused; numbers are left alone', () => {
  assert.equal(csvField('=HYPERLINK("http://example.com")'), '"\'=HYPERLINK(""http://example.com"")"');
  assert.equal(csvField('+44 20 7946 0000'), "'+44 20 7946 0000");
  assert.equal(csvField('-1 for the uniform'), "'-1 for the uniform");
  assert.equal(csvField('@home'), "'@home");
  assert.equal(csvField(-0.31), '-0.31'); // a Progress 8 score below zero is still a number
});

test('the spreadsheet has a heading row and a row for each school, in list order', () => {
  const rows = parseCsv(tableCsv(list()));
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => r.length === rows[0].length));
  assert.deepEqual(column(rows, 'Order'), ['1', '2', '3']);
  assert.deepEqual(column(rows, 'School'), ['First School', 'Second School', 'Nowhere School']);
  assert.deepEqual(column(rows, 'URN'), ['1', '2', '3']);
  assert.deepEqual(column(rows, 'Inspection outcome'), ['Outstanding', 'Inspected by ISI', 'No Ofsted grade on file']);
  assert.deepEqual(column(rows, 'Inspected'), ['2024-06-12', '', '']);
  assert.deepEqual(column(rows, 'Year 7: first choices'), ['440', '', '']);
  assert.deepEqual(column(rows, 'Year 7: first choices per place'), ['2.2', '', '']);
  assert.deepEqual(column(rows, 'Reception: first choices'), ['', '', '']);
});

test('without a home or a ranked commute, their columns are left out', () => {
  const headings = parseCsv(tableCsv(list()))[0];
  for (const heading of ['Miles from home', 'Commute (minutes)', 'Leave home', 'At work']) assert.ok(!headings.includes(heading), heading);
});

test('the extras become columns of plain numbers', () => {
  const trips = {
    1: { trip: { minutes: 42, leave: '2026-12-04T07:48:00', atWork: '2026-12-04T08:30:00' } },
    2: { trip: null, error: 'No route by bus' },
  };
  const sales = { 1: { stats: { count: 12, median: 650000 } }, 2: { stats: { count: 0, median: null } } };
  const rows = parseCsv(
    tableCsv(list(), {
      home: HOME,
      trip: (urn) => trips[urn],
      sold: (urn) => sales[urn],
      rent: (school) => (school.la === 'Barnet' ? 1850 : 2400),
      note: (urn) => (urn === 1 ? 'Open day, 14 January\n=SUM(A1)' : urn === 2 ? '=cmd' : ''),
      soldLabel: 'within ½ mile, 2 years',
      rentLabel: 'all lettings',
    }),
  );
  assert.deepEqual(column(rows, 'Commute (minutes)'), ['42', '', '']);
  assert.deepEqual(column(rows, 'Leave home'), ['07:48', '', '']);
  assert.deepEqual(column(rows, 'At work'), ['08:30', '', '']);
  assert.deepEqual(column(rows, 'Median sold price nearby, within ½ mile, 2 years (£)'), ['650000', '', '']);
  assert.deepEqual(column(rows, 'Homes sold nearby'), ['12', '0', '']);
  assert.deepEqual(column(rows, 'Average rent in the borough, all lettings (£ a month)'), ['2400', '1850', '2400']);
  assert.deepEqual(column(rows, 'Your notes'), ['Open day, 14 January\n=SUM(A1)', "'=cmd", '']);
  const miles = column(rows, 'Miles from home');
  assert.match(miles[0], /^\d+(\.\d{1,2})?$/);
  assert.equal(miles[2], ''); // no location, no distance
});

test('exam results go in their own columns', () => {
  const schools = [
    makeSchool(1, 'A primary', { results: { ks2: { year: 2025, expected: 77, higher: 29, reading: 110, maths: 108, history: [] } } }),
    makeSchool(2, 'A secondary', { results: { ks4: { year: 2026, attainment8: 61.6, grade5: 77.1, history: [], progress8: { year: 2024, score: -0.31 } } } }),
  ];
  const rows = parseCsv(tableCsv(schools));
  assert.deepEqual(column(rows, 'Primary: expected standard (%)'), ['77', '']);
  assert.deepEqual(column(rows, 'Primary: higher standard (%)'), ['29', '']);
  assert.deepEqual(column(rows, 'GCSE: Attainment 8'), ['', '61.6']);
  assert.deepEqual(column(rows, 'GCSE: grade 5 or above in English and maths (%)'), ['', '77.1']);
  assert.deepEqual(column(rows, 'GCSE: Progress 8'), ['', '-0.31']);
});

test('an empty list is just the headings', () => {
  const rows = parseCsv(tableCsv([]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0][0], 'Order');
});
