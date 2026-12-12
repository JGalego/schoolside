import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NO_FILTERS, PHASE_OPTIONS, SELECTS, activeCount, cleanFilters, faithGroup, matches, milesFrom, milesShort, milesText, nearest, nearestBoth } from '../../web/discover.js';

const point = (extra = {}) => ({
  urn: 1,
  name: 'A school',
  lat: 51.5,
  lng: -0.1,
  phase_group: 'Primary',
  type_group: 'Academies',
  religion: null,
  gender: 'Mixed',
  ofsted_level: 4,
  ...extra,
});
const only = (filters) => ({ ...NO_FILTERS, ...filters });
const HOME = { lat: 51.5, lng: -0.1 };
const MILE_NORTH = 1609.344 / 111_195; // degrees of latitude in a mile

test('with no filters every school passes', () => {
  assert.ok(matches(point(), NO_FILTERS));
  assert.ok(matches(point({ ofsted_level: null, religion: 'Sikh', gender: null }), NO_FILTERS));
  assert.equal(activeCount(NO_FILTERS), 0);
});

test('phases: any of the ones picked', () => {
  const f = only({ phases: ['Primary', 'All-through'] });
  assert.ok(matches(point(), f));
  assert.ok(matches(point({ phase_group: 'All-through' }), f));
  assert.ok(!matches(point({ phase_group: 'Secondary' }), f));
});

test('Ofsted: a floor, which a school with no grade never clears', () => {
  const good = only({ ofsted: '4' });
  assert.ok(matches(point({ ofsted_level: 5 }), good));
  assert.ok(matches(point({ ofsted_level: 4 }), good));
  assert.ok(!matches(point({ ofsted_level: 3 }), good));
  assert.ok(!matches(point({ ofsted_level: null }), good));
});

test('funding tells independent schools from the rest', () => {
  const independent = point({ type_group: 'Independent schools' });
  assert.ok(matches(independent, only({ sector: 'independent' })));
  assert.ok(!matches(independent, only({ sector: 'state' })));
  for (const type_group of ['Academies', 'Free Schools', 'Local authority maintained schools', 'Special schools', 'Colleges']) {
    assert.ok(matches(point({ type_group }), only({ sector: 'state' })), type_group);
    assert.ok(!matches(point({ type_group }), only({ sector: 'independent' })), type_group);
  }
});

test("faith: the register's many wordings fall into a few groups", () => {
  const groups = {
    none: [null, '', 'None', 'Does not apply'],
    cofe: ['Church of England', 'Church of England/Christian', 'Anglican'],
    catholic: ['Roman Catholic', 'Catholic'],
    jewish: ['Jewish', 'Orthodox Jewish', 'Charadi Jewish'],
    muslim: ['Muslim', 'Islam'],
    christian: ['Christian', 'Greek Orthodox', 'Methodist', 'Free Church', 'Seventh Day Adventist'],
    other: ['Sikh', 'Hindu', 'Multi-faith'],
  };
  for (const [group, wordings] of Object.entries(groups)) {
    for (const religion of wordings) assert.equal(faithGroup(religion), group, String(religion));
  }
  // every group can be chosen
  const offered = SELECTS.find(([key]) => key === 'faith')[2].map(([value]) => value).filter(Boolean);
  assert.deepEqual([...offered].sort(), Object.keys(groups).sort());
  assert.ok(matches(point({ religion: 'Roman Catholic' }), only({ faith: 'catholic' })));
  assert.ok(!matches(point({ religion: 'Roman Catholic' }), only({ faith: 'none' })));
});

test('girls or boys: exactly what was asked for', () => {
  assert.ok(matches(point({ gender: 'Girls' }), only({ gender: 'Girls' })));
  assert.ok(!matches(point({ gender: 'Mixed' }), only({ gender: 'Girls' })));
  assert.ok(!matches(point({ gender: null }), only({ gender: 'Mixed' })));
});

test('distance from home needs a home pin', () => {
  const near = point({ lat: HOME.lat + 0.4 * MILE_NORTH });
  const far = point({ lat: HOME.lat + 1.6 * MILE_NORTH });
  const f = only({ within: '1' });
  assert.ok(matches(near, f, HOME));
  assert.ok(!matches(far, f, HOME));
  assert.ok(matches(far, f, null), 'no home: the filter is not in force');
  assert.equal(activeCount(f, HOME), 1);
  assert.equal(activeCount(f, null), 0);
  assert.ok(Math.abs(milesFrom(HOME, far) - 1.6) < 0.01);
  assert.equal(milesFrom(null, far), null);
});

test('filters add up, and the count says how many are in force', () => {
  const f = only({ phases: ['Primary'], ofsted: '4', faith: 'cofe' });
  assert.equal(activeCount(f), 3);
  assert.ok(matches(point({ religion: 'Church of England' }), f));
  assert.ok(!matches(point({ religion: 'Church of England', ofsted_level: 2 }), f));
});

test('the nearest schools come first, and only with a home', () => {
  const points = [1.5, 0.2, 0.9, 3].map((miles, i) => point({ urn: i, lat: HOME.lat + miles * MILE_NORTH }));
  assert.deepEqual(nearest(points, HOME, 3).map((r) => r.point.urn), [1, 2, 0]);
  assert.deepEqual(nearest(points, null), []);
  assert.equal(milesText(0.44), '0.4 miles');
  assert.equal(milesText(1.02), '1 mile');
  assert.equal(milesText(12.4), '12 miles');
});

test('with several places, a school is near enough if it is near any one of them', () => {
  const work = { lat: HOME.lat + 5 * MILE_NORTH, lng: HOME.lng };
  const byHome = point({ lat: HOME.lat + 0.4 * MILE_NORTH });
  const byWork = point({ lat: work.lat - 0.3 * MILE_NORTH });
  const between = point({ lat: HOME.lat + 2.5 * MILE_NORTH });
  const f = only({ within: '1' });
  assert.ok(matches(byHome, f, [HOME, work]));
  assert.ok(matches(byWork, f, [HOME, work]));
  assert.ok(!matches(between, f, [HOME, work]));
  assert.ok(!matches(byWork, f, [HOME]), 'a place that is not given does not count');
  assert.ok(matches(between, f, []), 'no places: the filter is not in force');
  assert.equal(activeCount(f, [HOME, work]), 1);
  assert.equal(activeCount(f, []), 0);
  assert.equal(activeCount(f, HOME), 1, 'one place on its own still works');
});

test('the nearest to one place can be held to a distance', () => {
  const points = [0.1, 3, 5.8, 2].map((miles, i) => point({ urn: i + 1, lat: HOME.lat + miles * MILE_NORTH }));
  assert.deepEqual(nearest(points, HOME, 8, '2.5').map((r) => r.point.urn), [1, 4]);
  assert.deepEqual(nearest(points, HOME, 2).map((r) => r.point.urn), [1, 4], 'no distance: just the count');
  assert.deepEqual(nearest(points, HOME, 8, '0.05'), []);
});

test('the nearest to both are close to each place, not just to one', () => {
  const work = { lat: HOME.lat + 6 * MILE_NORTH, lng: HOME.lng };
  // 1 is by home, 3 is by work, 2 sits midway between them and 4 is a little nearer home than that
  const points = [0.1, 3, 5.8, 2].map((miles, i) => point({ urn: i + 1, lat: HOME.lat + miles * MILE_NORTH }));
  const ranked = nearestBoth(points, HOME, work, 3);
  assert.deepEqual(ranked.map((r) => r.point.urn), [2, 4, 3], 'ranked by the farther of the two distances');
  assert.ok(Math.abs(ranked[0].miles[0] - 3) < 0.01 && Math.abs(ranked[0].miles[1] - 3) < 0.01, 'and both distances come back');
  assert.ok(ranked[1].miles[0] < ranked[1].miles[1], 'in the order the places were given');
  assert.deepEqual(nearestBoth(points, HOME, work, 8, '3.5').map((r) => r.point.urn), [2], 'within: close to each');
  assert.deepEqual(nearestBoth(points, HOME, work, 8, '2'), [], 'nothing is that close to both');
  assert.deepEqual(nearestBoth(points, HOME, null), []);
  assert.deepEqual(nearestBoth(points, null, work), []);
});

test('miles, written short', () => {
  assert.equal(milesShort(0.44), '0.4 mi');
  assert.equal(milesShort(1.02), '1 mi');
  assert.equal(milesShort(12.4), '12 mi');
});

test('saved filters from another version are tidied, not trusted', () => {
  assert.deepEqual(cleanFilters(null), NO_FILTERS);
  assert.deepEqual(cleanFilters('nonsense'), NO_FILTERS);
  const cleaned = cleanFilters({ phases: ['Secondary', 'Hogwarts', 'Primary'], ofsted: '9', faith: 'cofe', within: 2, extra: true });
  assert.deepEqual(cleaned, { ...NO_FILTERS, phases: ['Primary', 'Secondary'], faith: 'cofe' });
  assert.notEqual(cleanFilters(null).phases, NO_FILTERS.phases, 'a fresh list each time');
  assert.deepEqual(PHASE_OPTIONS.filter((p) => cleanFilters({ phases: PHASE_OPTIONS }).phases.includes(p)), PHASE_OPTIONS);
});
