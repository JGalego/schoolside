import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SchoolData } from '../../web/data.js';
import { canCompare, compareSelection, compareUrl, urnsFromCompareLink } from '../../web/profiles.js';
import { Shortlist } from '../../web/store.js';
import { makeSchool, memoryStorage, payload } from './fixtures.mjs';

const BASE = 'https://find-compare-schools-colleges.service.gov.uk/compare/secondary';

test('only secondary-age schools with a profile can be compared', () => {
  const school = (extra) => makeSchool(100001, 'X', extra);
  assert.ok(canCompare(school({ phase_group: 'Secondary' })));
  assert.ok(canCompare(school({ phase_group: 'All-through' })));
  assert.ok(canCompare(school({ phase_group: 'Special / AP', age_high: 19 })));
  assert.ok(!canCompare(school({ phase_group: 'Special / AP', age_high: 11 })));
  assert.ok(!canCompare(school({ phase_group: 'Primary' })));
  assert.ok(!canCompare(school({ phase_group: '16 plus', age_high: 19 })));
  assert.ok(!canCompare(school({ phase_group: 'Secondary', links: { profile: null } })));
  assert.ok(!canCompare(school({ phase_group: 'Secondary', links: {} })), 'data built before profiles');
});

test('a comparison link takes two to six schools, in order', () => {
  assert.equal(compareUrl([137005, 100054]), `${BASE}/about-your-schools?urns=137005&urns=100054`);
  assert.equal(compareUrl([137005]), null);
  assert.equal(compareUrl([1, 2, 3, 4, 5, 6, 7]), null);
});

test('the first six are compared until the user chooses', () => {
  const candidates = [1, 2, 3, 4, 5, 6, 7, 8].map((urn) => ({ urn }));
  assert.deepEqual(compareSelection(candidates), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(compareSelection(candidates, new Set([8, 2, 99])), [2, 8]);
  assert.deepEqual(compareSelection(candidates, new Set()), []);
});

test('URNs are read back from a pasted comparison link', () => {
  assert.deepEqual(urnsFromCompareLink(`see ${BASE}/pupil-attainment?urns=137005&urns=100054&urns=137005`), [137005, 100054]);
  assert.deepEqual(urnsFromCompareLink(`${BASE}/next-steps?urns=abc&urns=12`), []);
  assert.deepEqual(urnsFromCompareLink('https://example.test/compare/x?urns=137005'), []);
  assert.deepEqual(urnsFromCompareLink('Graveney School'), []);
});

test('pasting profile and comparison links adds those schools', () => {
  const db = new SchoolData(payload(), new Shortlist(memoryStorage()));
  const { results } = db.importText(
    [
      `${BASE}/about-your-schools?urns=100007&urns=100002&urns=999999`,
      'https://find-compare-schools-colleges.service.gov.uk/school/100006/belleville-primary-school/overview',
    ].join('\n'),
  );
  assert.deepEqual(db.list().schools.map((s) => s.urn), [100007, 100002, 100006]);
  assert.deepEqual(results.map((r) => r.status), ['added', 'added', 'not_found', 'added']);
});
