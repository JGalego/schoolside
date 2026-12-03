import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resultDetail, resultGist, resultHeadlines, stagesOf } from '../../web/results.js';

const ks2 = { year: 2025, expected: 77, higher: 10, reading: 108, maths: 107, history: [[2023, 76], [2024, 79]] };
const ks4 = {
  year: 2026, pupils: 279, attainment8: 61.6, grade5: 77.1, grade4: 88.9,
  history: [[2024, 61.9, 76.4], [2025, 63.9, 78.7]],
  progress8: { year: 2024, score: 0.74, low: 0.57, high: 0.91 },
};

test('a school with no results has nothing to say', () => {
  for (const school of [{}, { results: null }, { results: {} }]) {
    assert.deepEqual(stagesOf(school), []);
    assert.deepEqual(resultHeadlines(school), []);
    assert.equal(resultGist(school), '');
  }
});

test('one figure is quoted for each stage, youngest first', () => {
  assert.deepEqual(resultHeadlines({ results: { ks2 } }), [{ value: '77%', label: 'expected standard, 2025' }]);
  assert.deepEqual(resultHeadlines({ results: { ks4 } }), [{ value: '61.6', label: 'Attainment 8, 2026' }]);
  const allThrough = { results: { ks4, ks2 } };
  assert.deepEqual(resultHeadlines(allThrough).map((h) => h.value), ['77%', '61.6']);
  assert.equal(resultGist(allThrough), '77% at the expected standard · Attainment 8: 61.6 · 77% grade 5+');
  assert.equal(resultHeadlines({ results: { ks4: { ...ks4, attainment8: 45 } } })[0].value, '45');
});

test("a primary school's page: three tiles, London's middle school and earlier years", () => {
  const d = resultDetail('ks2', ks2, { year: 2025, provisional: false, median: { expected: 72, higher: 12 } });
  assert.equal(d.title, 'End of primary (key stage 2), 2025');
  assert.deepEqual(d.tiles.map((t) => [t.label, t.value]), [['Expected standard', '77%'], ['Higher standard', '10%'], ['Reading · maths', '108 · 107']]);
  assert.equal(d.middle, "London's middle state primary: 72% at the expected standard, 12% at the higher one.");
  assert.equal(d.trend, 'Expected standard in earlier years: 79% (2024), 76% (2023).');
  assert.deepEqual(d.notes, []);
});

test('missing pieces are left out rather than shown as nonsense', () => {
  const bare = resultDetail('ks2', { year: 2025, expected: 60, higher: null, reading: null, maths: 101, history: [] });
  assert.deepEqual(bare.tiles.map((t) => t.value), ['60%', '–', '–']);
  assert.equal(bare.middle, '');
  assert.equal(bare.trend, '');
});

test("a secondary school's page says when figures are provisional and how old Progress 8 is", () => {
  const d = resultDetail('ks4', ks4, { provisional: true, median: { attainment8: 50.5, grade5: 54 } });
  assert.equal(d.title, 'GCSEs (key stage 4), 2026, provisional');
  assert.deepEqual(d.tiles.map((t) => [t.label, t.value]), [['Attainment 8', '61.6'], ['Grade 5 or above', '77%'], ['Progress 8', '+0.74']]);
  assert.equal(d.tiles[2].sub, '2024, the latest published');
  assert.equal(d.middle, "London's middle state secondary: Attainment 8 of 50.5, 54% with grade 5 or above.");
  assert.equal(d.trend, 'Earlier years: 63.9 and 79% (2025), 61.9 and 76% (2024).');
  assert.equal(d.notes.length, 2);
  assert.match(d.notes[0], /provisional/);
  assert.match(d.notes[1], /missed their primary tests/);
});

test('Progress 8: this year\'s is not called old, a negative one keeps its sign, none gives way to grade 4', () => {
  const current = resultDetail('ks4', { ...ks4, progress8: { year: 2026, score: -0.3, low: -0.5, high: -0.1 } }, {});
  assert.deepEqual([current.tiles[2].value, current.tiles[2].sub], ['−0.30', 'against similar pupils']);
  assert.equal(current.notes.length, 1);
  assert.doesNotMatch(current.notes[0], /pandemic/);
  assert.equal(current.title, 'GCSEs (key stage 4), 2026');
  const { progress8, ...without } = ks4;
  const none = resultDetail('ks4', without, {});
  assert.deepEqual([none.tiles[2].label, none.tiles[2].value], ['Grade 4 or above', '89%']);
  assert.deepEqual(none.notes, []);
  assert.equal(resultDetail('ks4', { ...without, progress8: { year: 2026, score: 0 } }, {}).tiles[2].value, '0.00');
});
