import assert from 'node:assert/strict';
import { test } from 'node:test';

import { demandChips, demandDetail, demandGist, intakeName, offeredShare, perPlace } from '../../web/demand.js';

const year7 = {
  entry: '7', year: 2026, first_preferences: 619, places_offered: 282, all_preferences: 1790,
  first_preference_offers: 265, history: [[2024, 603, 280], [2025, 600, 276]],
};
const reception = { entry: 'R', year: 2026, first_preferences: 33, places_offered: 30, all_preferences: 90, first_preference_offers: 29, history: [] };

test('first choices per place, and the share of them offered a place', () => {
  assert.equal(perPlace(year7).toFixed(2), '2.20');
  assert.equal(offeredShare(year7), 43);
  assert.equal(perPlace({ ...year7, places_offered: 0 }), null); // a school that is closing
  assert.equal(offeredShare({ ...year7, first_preferences: 0 }), null);
  assert.equal(offeredShare({ ...year7, first_preference_offers: 700 }), null); // figures that cannot be right
});

test('a card says it in a few words, with the figures behind them', () => {
  assert.deepEqual(demandChips({ demand: [year7] }), [
    { text: '2.2 first choices per place', title: '619 first choices for 282 places offered (Year 7, September 2026)' },
  ]);
  assert.equal(demandGist({ demand: [year7] }), '2.2 first choices per place');
});

test('an all-through school has a line for each intake', () => {
  assert.deepEqual(demandChips({ demand: [reception, year7] }).map((c) => c.text), ['Reception: 1.1 per place', 'Year 7: 2.2 per place']);
  assert.equal(intakeName({ entry: '3' }), 'Year 3');
});

test('a school with no figures says nothing', () => {
  assert.deepEqual(demandChips({ demand: null }), []);
  assert.deepEqual(demandChips({}), []);
  assert.equal(demandGist({ demand: [{ ...year7, places_offered: 0 }] }), '');
});

test("a school's page gets three tiles and the trend", () => {
  assert.deepEqual(demandDetail(year7), {
    title: 'Year 7, September 2026',
    tiles: [
      { label: 'Put it first', value: '619', sub: 'of 1,790 applications' },
      { label: 'Places', value: '282', sub: '2.2 per place' },
      { label: 'Got a place', value: '43%', sub: '265 of the 619' },
    ],
    trend: 'First choices in earlier years: 603 (2024), 600 (2025).',
  });
  const single = demandDetail({ ...reception, all_preferences: 1, places_offered: 0, first_preferences: 0 });
  assert.deepEqual(single.tiles.map((t) => [t.value, t.sub]), [['0', 'of 1 application'], ['0', ''], ['–', '']]);
  assert.equal(single.trend, '');
});
