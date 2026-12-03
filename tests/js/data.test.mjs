import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SchoolData } from '../../web/data.js';
import { Shortlist } from '../../web/store.js';
import { memoryStorage, payload } from './fixtures.mjs';

const make = (storage = memoryStorage()) => new SchoolData(payload(), new Shortlist(storage));

test('search returns the card fields and whether a school is already listed', () => {
  const db = make();
  db.add(100006);
  const [top] = db.search('belleville');
  assert.equal(top.urn, 100006);
  assert.equal(top.ofsted_headline, 'Outstanding');
  assert.equal(top.ofsted_level, 5);
  assert.equal(top.added, true);
  assert.ok(top.score <= 100);
  assert.equal(db.search('hampstead school')[0].added, false);
});

test('add, list and remove', () => {
  const db = make();
  assert.equal(db.add(100006).added, true);
  assert.equal(db.add(100006).added, false);
  assert.throws(() => db.add(999999), /No open London school with URN 999999/);
  assert.deepEqual(db.list().schools.map((s) => s.urn), [100006]);
  assert.equal(db.list().schools[0].ofsted.level, 5);
  assert.deepEqual(db.remove(100006), { removed: 100006 });
  assert.throws(() => db.remove(100006), /not on your list/);
  assert.deepEqual(db.list().schools, []);
});

test('schools that have left the register are reported, not dropped silently', () => {
  const storage = memoryStorage({ 'schoolside-shortlist': JSON.stringify([{ urn: 100006 }, { urn: 424242 }]) });
  const { schools, missing } = make(storage).list();
  assert.deepEqual(schools.map((s) => s.urn), [100006]);
  assert.deepEqual(missing, [424242]);
});

test('importing a pasted list', () => {
  const db = make();
  const text = "Graveney\nSt Mary's CofE Primary\nGraveney\n\nQqqq Zzzz Xxxx";
  const { results } = db.importText(text);
  assert.deepEqual(results.map((r) => r.status), ['added', 'ambiguous', 'not_found']); // duplicate line skipped
  assert.equal(results[0].school.urn, 100007);
  assert.deepEqual(new Set(results[1].candidates.slice(0, 2).map((c) => c.urn)), new Set([100003, 100004]));
  assert.ok(results[1].candidates.every((c) => c.score <= 100));
  assert.deepEqual(db.list().schools.map((s) => s.urn), [100007]);
  assert.equal(db.importText('Graveney').results[0].status, 'already');
});

test('a copied list can be pasted back in', () => {
  const first = make();
  first.add(100004); // the Islington St Mary's: the ambiguous one
  first.add(100005);
  first.add(100007);
  const text = first.exportText();
  assert.match(text, /St Mary's CofE Primary School, Islington \(URN 100004\)/);

  const second = make(memoryStorage());
  const { results } = second.importText(text);
  assert.deepEqual(results.map((r) => r.status), ['added', 'added', 'added']);
  assert.deepEqual(second.list().schools.map((s) => s.urn), [100004, 100005, 100007]);
});

test('map points leave out schools with no location', () => {
  const p = payload();
  p.schools[0].lat = null;
  p.schools[0].lng = null;
  const pts = new SchoolData(p, new Shortlist(memoryStorage())).mapPoints();
  assert.equal(pts.length, 6);
  assert.ok(pts.every((x) => ['urn', 'name', 'la', 'lat', 'lng', 'phase_group', 'type_group', 'religion', 'gender', 'ofsted_level'].every((k) => k in x)));
  assert.equal(pts.find((x) => x.urn === 100006).ofsted_level, 5);
});

test('salesNear checks the school before going to the network', async () => {
  const db = make();
  await assert.rejects(db.salesNear(1, 0.5, 24), /Unknown school/);
  const p = payload();
  p.schools[0].lat = null;
  await assert.rejects(new SchoolData(p, new Shortlist(memoryStorage())).salesNear(100001, 0.5, 24), /no recorded location/);
});

test('moving a school counts the schools on show, not saved ones that have closed', () => {
  // 424242 is no longer in the register, so it has no row to drop a school onto.
  const storage = memoryStorage({ 'schoolside-shortlist': JSON.stringify([{ urn: 100001 }, { urn: 424242 }, { urn: 100002 }, { urn: 100003 }]) });
  const db = make(storage);
  assert.deepEqual(db.list().schools.map((s) => s.urn), [100001, 100002, 100003]);
  assert.equal(db.move(100003, 1), true);
  assert.deepEqual(db.list().schools.map((s) => s.urn), [100001, 100003, 100002]);
  assert.equal(db.move(100001, 2), true);
  assert.deepEqual(db.list().schools.map((s) => s.urn), [100003, 100002, 100001]);
  assert.equal(db.move(100001, 2), false, 'already there');
});
