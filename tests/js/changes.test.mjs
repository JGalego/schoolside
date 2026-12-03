import assert from 'node:assert/strict';
import { test } from 'node:test';

import { changesFor, snapshot, whatChanged } from '../../web/changes.js';
import { Seen } from '../../web/store.js';
import { makeSchool } from './fixtures.mjs';

const ofsted = (headline, date, extra = {}) => ({ available: true, headline, headline_date: date, level: 4, inspections: [], ...extra });
const ks4 = (year, attainment8) => ({ ks4: { year, attainment8, grade5: 60, history: [] } });
const ks2 = (year, expected) => ({ ks2: { year, expected, higher: 10, history: [] } });
const intake = (entry, year, first, places) => ({ entry, year, first_preferences: first, places_offered: places, all_preferences: first * 3, first_preference_offers: places, history: [] });

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data };
}

test('a snapshot keeps only what is worth comparing, as plain JSON', () => {
  const school = makeSchool(1, 'A school', {
    ofsted: ofsted('Good', '2024-06-12', { since: { date: '2025-03-01', outcome: 'Standards maintained' } }),
    results: ks4(2026, 51.2),
    demand: [intake('7', 2026, 300, 180)],
  });
  const snap = snapshot(school);
  assert.deepEqual(snap, {
    name: 'A school',
    ofsted: ['Good', '2024-06-12'],
    since: ['2025-03-01', 'Standards maintained'],
    ks4: [2026, 51.2],
    demand: { 7: [2026, 300, 180] },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(snap)), snap);
  assert.deepEqual(snapshot(makeSchool(2, 'Bare')), { name: 'Bare' });
});

test('a school that has not changed has no news', () => {
  const school = makeSchool(1, 'A school', { ofsted: ofsted('Good', '2024-06-12'), results: ks2(2025, 77), demand: [intake('R', 2026, 80, 60)] });
  assert.deepEqual(changesFor(snapshot(school), school), []);
  assert.deepEqual(changesFor(JSON.parse(JSON.stringify(snapshot(school))), school), []); // as read back from storage
});

test('a new inspection outcome says what it was', () => {
  const before = snapshot(makeSchool(1, 'A school', { ofsted: ofsted('Good', '2022-06-08') }));
  const now = makeSchool(1, 'A school', { ofsted: ofsted('Outstanding', '2026-11-12') });
  assert.deepEqual(changesFor(before, now), ['New inspection outcome in November 2026: Outstanding (it was Good).']);
});

test('the same outcome at a later inspection is still news', () => {
  const before = snapshot(makeSchool(1, 'A school', { ofsted: ofsted('Good', '2022-06-08') }));
  const now = makeSchool(1, 'A school', { ofsted: ofsted('Good', '2026-10-01') });
  assert.deepEqual(changesFor(before, now), ['Inspected again in October 2026: still Good.']);
});

test('a first outcome, an ungraded visit and a category of concern', () => {
  const bare = snapshot(makeSchool(1, 'A school'));
  assert.deepEqual(changesFor(bare, makeSchool(1, 'A school', { ofsted: ofsted('Good', '2026-05-20') })), ['An inspection outcome is now on file: Good in May 2026.']);

  const before = snapshot(makeSchool(1, 'A school', { ofsted: ofsted('Good', '2022-06-08') }));
  const visited = makeSchool(1, 'A school', { ofsted: ofsted('Good', '2022-06-08', { since: { date: '2026-09-15', outcome: 'Standards maintained' } }) });
  assert.deepEqual(changesFor(before, visited), ['Ungraded inspection in September 2026: Standards maintained.']);

  const worried = makeSchool(1, 'A school', { ofsted: ofsted('Good', '2022-06-08', { concern: 'Special measures' }) });
  assert.deepEqual(changesFor(before, worried), ['Now in a category of concern: Special measures.']);
  assert.deepEqual(changesFor(snapshot(worried), makeSchool(1, 'A school', { ofsted: ofsted('Good', '2022-06-08') })), ['No longer in a category of concern (it was Special measures).']);
});

test('new exam results give the figure and the one before', () => {
  const before = snapshot(makeSchool(1, 'A school', { results: ks4(2025, 63.9) }));
  assert.deepEqual(changesFor(before, makeSchool(1, 'A school', { results: ks4(2026, 61.6) })), ['2026 GCSE results are out: Attainment 8 of 61.6 (63.9 in 2025).']);
  const primary = snapshot(makeSchool(1, 'A school', { results: ks2(2025, 77) }));
  assert.deepEqual(changesFor(primary, makeSchool(1, 'A school', { results: ks2(2026, 80) })), ['2026 primary results are out: 80% met the expected standard (77% in 2025).']);
});

test('a revised figure for the same year, and results shown for the first time', () => {
  const before = snapshot(makeSchool(1, 'A school', { results: ks4(2026, 61.6) }));
  assert.deepEqual(changesFor(before, makeSchool(1, 'A school', { results: ks4(2026, 61.9) })), ['2026 GCSE results were revised: Attainment 8 of 61.9 (it said 61.6).']);
  const none = snapshot(makeSchool(1, 'A school'));
  assert.deepEqual(changesFor(none, makeSchool(1, 'A school', { results: ks2(2025, 77) })), ['2025 primary results are now shown: 77% met the expected standard.']);
});

test('new application figures, for each year group taken', () => {
  const before = snapshot(makeSchool(1, 'A school', { demand: [intake('R', 2026, 80, 60), intake('7', 2026, 300, 180)] }));
  const now = makeSchool(1, 'A school', { demand: [intake('R', 2027, 95, 60), intake('7', 2026, 300, 180)] });
  assert.deepEqual(changesFor(before, now), ['Applications for Reception in September 2027: 95 first choices for 60 places (80 for 60 in 2026).']);
});

test('a new name', () => {
  const before = snapshot(makeSchool(1, 'Old Name School'));
  assert.deepEqual(changesFor(before, makeSchool(1, 'New Name Academy')), ['Now called New Name Academy (it was Old Name School).']);
});

test('the news lists only schools seen before that have changed, in list order', () => {
  const changed = makeSchool(1, 'Changed', { ofsted: ofsted('Outstanding', '2026-11-12') });
  const same = makeSchool(2, 'Same', { ofsted: ofsted('Good', '2024-01-10') });
  const added = makeSchool(3, 'Just added', { ofsted: ofsted('Good', '2024-01-10') });
  const kept = {
    1: { at: '2026-11-01', snap: snapshot(makeSchool(1, 'Changed', { ofsted: ofsted('Good', '2022-06-08') })) },
    2: { at: '2026-11-20', snap: snapshot(same) },
  };
  const news = whatChanged((urn) => kept[urn], [added, same, changed]);
  assert.equal(news.length, 1);
  assert.deepEqual({ urn: news[0].urn, name: news[0].name, since: news[0].since }, { urn: 1, name: 'Changed', since: '2026-11-01' });
  assert.equal(news[0].changes.length, 1);
});

test('snapshots are kept per school, and schools taken off the list are forgotten', () => {
  const storage = memoryStorage();
  const seen = new Seen(storage);
  assert.equal(seen.get(1), null);
  seen.keep(1, { name: 'One' }, '2026-12-03');
  seen.keep(2, { name: 'Two' }, '2026-12-03');
  seen.save([1, 2]);
  assert.deepEqual(new Seen(storage).get(2), { at: '2026-12-03', snap: { name: 'Two' } });
  seen.save([2]);
  const again = new Seen(storage);
  assert.equal(again.get(1), null);
  assert.deepEqual(again.get(2).snap, { name: 'Two' });
});

test('damaged storage starts again', () => {
  assert.equal(new Seen(memoryStorage({ 'schoolside-seen': '{not json' })).get(1), null);
  assert.equal(new Seen(memoryStorage({ 'schoolside-seen': '[1,2]' })).get(1), null);
  const odd = new Seen(memoryStorage({ 'schoolside-seen': JSON.stringify({ 1: 'text', x: { snap: {} }, 2: { at: 5, snap: { name: 'Two' } } }) }));
  assert.equal(odd.get(1), null);
  assert.deepEqual(odd.get(2), { at: '', snap: { name: 'Two' } });
});
