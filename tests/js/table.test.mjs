import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PREFERENCES, dropIndex, ofstedCell, tableRows } from '../../web/table.js';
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
