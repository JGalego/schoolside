import assert from 'node:assert/strict';
import { test } from 'node:test';

import { JourneyClient, addMinutes, best, chooseOptions, cost, journeyUrl, nextWeekday, parseJourneys, planCommute, quickestFirst, quickTrip, timings, trip, variants } from '../../web/journey.js';

const when = { date: '2026-12-07', time: '08:30', timeIs: 'Arriving' };
const leaveAt = { date: '2026-12-07', time: '08:35', timeIs: 'Departing' };
const walk = (minutes) => ['walking', minutes, null];

/** A journey as TfL sends it. Legs are [mode, minutes, line]. */
function tfl(depart, arrive, legs, fare) {
  const minutes = legs.reduce((n, l) => n + l[1], 0);
  return {
    startDateTime: `2026-12-07T${depart}:00`,
    arrivalDateTime: `2026-12-07T${arrive}:00`,
    duration: minutes,
    fare: fare ? { totalCost: fare } : undefined,
    legs: legs.map(([mode, m, line]) => ({
      mode: { id: mode },
      duration: m,
      instruction: { summary: `${mode} ${line ?? ''}`.trim() },
      routeOptions: line ? [{ name: line.toUpperCase(), lineIdentifier: { id: line } }] : [{ name: '' }],
      path: { lineString: '[[51.5,-0.1],[51.51,-0.11]]' },
    })),
  };
}

const answers = [
  tfl('08:10', '08:28', [walk(5), ['tube', 4, 'northern'], ['bus', 4, '155'], walk(5)], 360),
  tfl('08:02', '08:27', [walk(13), ['tube', 8, 'northern'], walk(4)], 230),
  tfl('07:58', '08:29', [walk(3), ['bus', 25, '155'], walk(3)], 175),
  tfl('07:40', '08:25', [walk(45)]),
];

test('the next weekday is counted in London', () => {
  assert.equal(nextWeekday(new Date('2026-12-02T12:00:00Z')), '2026-12-03');
  assert.equal(nextWeekday(new Date('2026-12-04T12:00:00Z')), '2026-12-07'); // Friday -> Monday
  assert.equal(nextWeekday(new Date('2026-06-04T23:30:00Z')), '2026-06-08'); // already Friday in London
});

test('the onward journey leaves after the drop-off', () => {
  const t = timings({ date: '2026-12-07', time: '08:30', dropMinutes: 10 });
  assert.deepEqual(t.toSchool, when);
  assert.deepEqual(t.toWork, { date: '2026-12-07', time: '08:40', timeIs: 'Departing' });
  assert.deepEqual(addMinutes('2026-12-07', '23:55', 10), { date: '2026-12-08', time: '00:05' });
});

test('journeys are asked for by coordinates, time and mode', () => {
  const url = new URL(journeyUrl({ lat: 51.4377, lng: -0.1659 }, { lat: 51.5, lng: -0.09 }, when, ['walking', 'bus'], 'leastwalking'));
  assert.equal(url.pathname, '/Journey/JourneyResults/51.43770,-0.16590/to/51.50000,-0.09000');
  assert.deepEqual(Object.fromEntries(url.searchParams), { date: '20261207', time: '0830', timeIs: 'Arriving', mode: 'walking,bus', journeyPreference: 'leastwalking' });
  assert.equal(variants({}).length, 5);
  assert.equal(variants({ rail: false }).length, 4, 'no separate bus-only question when it is the only transport');
  assert.deepEqual(variants({ bus: false, rail: false }), [{ modes: ['walking'] }]);
});

test('answers are read with walking time and changes', () => {
  const [first] = parseJourneys({ journeys: answers });
  assert.equal(first.walkMinutes, 10);
  assert.equal(first.changes, 1);
  assert.equal(first.signature, 'tube:northern>bus:155');
  assert.deepEqual(first.legs[1].path, [[51.5, -0.1], [51.51, -0.11]]);
  assert.deepEqual(parseJourneys({}), []);
});

test('arriving by a time, the best journey lets you leave last; leaving at one, it gets you there first', () => {
  const found = parseJourneys({ journeys: answers });
  assert.equal(cost(found[0], when), 20);
  assert.equal(best(found, 'fastest', when).signature, 'tube:northern>bus:155');
  assert.equal(best(found, 'changes', when).signature, 'tube:northern', 'walking all the way is too slow to count');
  assert.equal(best(found, 'walking', when).signature, 'bus:155');
  assert.equal(cost(parseJourneys({ journeys: [tfl('08:50', '09:00', [walk(10)])] })[0], leaveAt), 25, 'waiting counts');
  assert.equal(best([], 'fastest', when), null);
});

test('options are one per route, tagged and quickest first', () => {
  const later = tfl('08:00', '08:25', [walk(13), ['tube', 8, 'northern'], walk(4)], 230);
  const options = chooseOptions(parseJourneys({ journeys: [later, ...answers] }), when);
  assert.deepEqual(options.map((o) => o.signature), ['tube:northern>bus:155', 'tube:northern', 'bus:155', 'walk']);
  assert.deepEqual(options.map((o) => o.tags), [['Leave latest'], ['Fewest changes'], ['Least walking', 'Bus only'], ['On foot']]);
  assert.equal(options[1].depart, '2026-12-07T08:02:00', 'the better departure of the same route');
  assert.equal(chooseOptions(parseJourneys({ journeys: answers }), when, 2).length, 2);
  assert.ok(chooseOptions(parseJourneys({ journeys: answers }), leaveAt)[0].tags.includes('Arrive first'));
});

test('a trip runs from leaving home to reaching work', () => {
  const [a] = parseJourneys({ journeys: answers });
  const [b] = parseJourneys({ journeys: [tfl('08:36', '09:05', [walk(5), ['tube', 24, 'victoria']], 290)] });
  assert.deepEqual(trip(a, b), { leave: a.depart, atSchool: a.arrive, atWork: b.arrive, minutes: 55, walkMinutes: 15, changes: 1, fare: 650 });
});

const reply = (journeys, status = 200) => ({ ok: status === 200, status, json: async () => ({ journeys }) });
const home = { lat: 51.43, lng: -0.16 };
const school = { lat: 51.44, lng: -0.17 };
const work = { lat: 51.5, lng: -0.09 };

test('a plan pools every way of asking, and a "no journey" answer is not an error', async () => {
  const asked = [];
  const client = new JourneyClient({
    fetchFn: async (url) => {
      asked.push(url);
      if (/mode=walking(&|$)/.test(url)) return reply([], 404);
      return url.includes('Departing') ? reply([tfl('08:36', '09:05', [walk(5), ['tube', 24, 'victoria']])]) : reply(answers);
    },
  });
  const plan = await planCommute(client, home, school, work, { date: '2026-12-07', time: '08:30' });
  assert.equal(asked.length, 11);
  assert.equal(plan.toSchool.length, 4);
  assert.equal(plan.toWork.length, 1);
  assert.ok(plan.direct);
  assert.equal(plan.partial, false);
  await planCommute(client, home, school, work, { date: '2026-12-07', time: '08:30' });
  assert.equal(asked.length, 11, 'answers are remembered');
  const quick = await quickTrip(client, home, school, work, { date: '2026-12-07', time: '08:30', preference: 'fastest' });
  assert.equal(quick.minutes, 55);
});

test('being rate limited is reported, and asked again next time', async () => {
  let calls = 0;
  const client = new JourneyClient({ fetchFn: async () => (calls++, reply([], 429)) });
  await assert.rejects(client.get('x'), /limiting/);
  await assert.rejects(client.get('x'), /limiting/);
  assert.equal(calls, 2);
});

test("requests are held back to stay inside TfL's limit", async () => {
  let time = 0;
  const waits = [];
  const sentAt = [];
  const client = new JourneyClient({
    fetchFn: async () => (sentAt.push(time), reply([])),
    now: () => time,
    sleep: async (ms) => void (waits.push(ms), (time += ms)),
  });
  await Promise.all(Array.from({ length: 100 }, (_, i) => client.get(`u${i}`)));
  assert.equal(sentAt.length, 100);
  assert.ok(waits.length >= 2);
  for (let i = 45; i < sentAt.length; i++) assert.ok(sentAt[i] - sentAt[i - 45] >= 60_000);
});

test('a ranked list is quickest first, with schools that have no journey left in order at the end', () => {
  const schools = [{ urn: 1 }, { urn: 2 }, { urn: 3 }, { urn: 4 }, { urn: 5 }];
  const rows = [
    { urn: 1, trip: { minutes: 70 } },
    { urn: 2, trip: null }, // TfL found no journey
    { urn: 3, trip: { minutes: 45 } },
    { urn: 5, trip: { minutes: 45 } },
    // 4 was added after the list was ranked
  ];
  assert.deepEqual(quickestFirst(schools, rows).map((s) => s.urn), [3, 5, 1, 2, 4]);
  assert.deepEqual(schools.map((s) => s.urn), [1, 2, 3, 4, 5]); // the list itself is untouched
  // The page orders [school, number] pairs, so each card keeps the number on its map pin.
  const pairs = schools.map((s, i) => [s, i]);
  assert.deepEqual(quickestFirst(pairs, rows, (pair) => pair[0].urn).map(([, i]) => i + 1), [3, 5, 1, 2, 4]);
});
