import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import relay from '../../worker/relay.mjs';
import { handleTfl, tflUrl } from '../../worker/tfl.mjs';
import { JourneyClient, journeyUrl, modesFor } from '../../web/journey.js';

const ORIGIN = 'https://schoolside.co.uk';
const RELAY = 'https://relay.test';
const HOME = { lat: 51.4313, lng: -0.1481 };
const WORK = { lat: 51.5033, lng: -0.0871 };
const WHEN = { date: '2026-12-04', time: '08:30', timeIs: 'Arriving' };
const direct = journeyUrl(HOME, WORK, WHEN, modesFor({}), 'leasttime');
const viaRelay = direct.replace('https://api.tfl.gov.uk', `${RELAY}/tfl`);

function setup({ key = 'k3y', visitor = true, everyone = true, status = 200, down = false } = {}) {
  const calls = [];
  const env = {
    ALLOWED_ORIGIN: ORIGIN,
    TFL_APP_KEY: key,
    TFL_PER_VISITOR: { limit: async () => ({ success: visitor }) },
    TFL_EVERYONE: { limit: async () => ({ success: everyone }) },
  };
  const fetchFn = async (url) => {
    calls.push(url);
    if (down) throw new Error('offline');
    return new Response('{"journeys":[]}', { status });
  };
  const ask = (url = viaRelay, { origin = ORIGIN, method = 'GET' } = {}) =>
    handleTfl(new Request(url, { method, headers: origin ? { Origin: origin } : {} }), env, { fetchFn });
  return { calls, ask, env };
}

test('a journey goes on to TfL with the key added, and the answer comes back', async () => {
  const { calls, ask } = setup();
  const res = await ask();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { journeys: [] });
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const sent = new URL(calls[0]);
  assert.equal(sent.searchParams.get('app_key'), 'k3y');
  sent.searchParams.delete('app_key');
  assert.equal(sent.href, new URL(direct).href);
});

test('every request the site makes is one the relay passes on', () => {
  for (const modes of [modesFor({}), modesFor({ nationalRail: true }), ['walking'], ['walking', 'bus']]) {
    for (const preference of [undefined, 'leasttime', 'leastinterchange', 'leastwalking']) {
      for (const timeIs of ['Arriving', 'Departing']) {
        const url = journeyUrl(HOME, WORK, { ...WHEN, timeIs }, modes, preference).replace('https://api.tfl.gov.uk', `${RELAY}/tfl`);
        assert.ok(tflUrl(url, 'k'), url);
      }
    }
  }
});

test('anything else is refused', () => {
  const bad = [
    `${RELAY}/tfl/Line/victoria/Status`,
    viaRelay.replace('51.43130,-0.14810', 'Waterloo'),
    viaRelay.replace('51.43130,-0.14810', '48.85000,2.35000'), // Paris
    viaRelay.replace('timeIs=Arriving', 'timeIs=Whenever'),
    viaRelay.replace('walking', 'plane'),
    `${viaRelay}&app_key=theirs`,
    `${viaRelay}&date=20261205`,
    viaRelay.replace(/date=\d+&/, ''),
    `${viaRelay}&callback=x`,
  ];
  for (const url of bad) assert.equal(tflUrl(url, 'k'), null, url);
});

test('other origins, other methods, no key and the limits never reach TfL', async () => {
  const cases = [
    [{}, { origin: 'https://evil.test' }, 403],
    [{}, { origin: null }, 403],
    [{}, { method: 'POST' }, 405],
    [{ key: null }, {}, 503],
    [{ visitor: false }, {}, 429],
    [{ everyone: false }, {}, 429],
  ];
  for (const [options, request, status] of cases) {
    const { calls, ask } = setup(options);
    assert.equal((await ask(viaRelay, request)).status, status);
    assert.equal(calls.length, 0);
  }
});

test("TfL's refusals are passed on without its words, and no address is logged", async (t) => {
  const logged = [];
  t.mock.method(console, 'error', (line) => logged.push(line));
  assert.equal((await setup({ status: 404 }).ask()).status, 404);
  assert.equal((await setup({ status: 429 }).ask()).status, 429);
  assert.equal((await setup({ status: 500 }).ask()).status, 502);
  assert.equal((await setup({ down: true }).ask()).status, 502);
  assert.ok(logged.length === 3 && logged.every((line) => !/k3y|51\.4/.test(line)), logged.join('\n'));
});

test('the Worker sends /tfl/ requests here and everything else to the feedback relay', async () => {
  const { env } = setup({ key: null });
  const get = (path) => relay.fetch(new Request(`${RELAY}${path}`, { headers: { Origin: ORIGIN } }), env);
  assert.equal((await get('/tfl/anything')).status, 503); // the journey service, which has no key
  assert.equal((await get('/')).status, 405); // the feedback relay, which only takes POST
});

test('Cloudflare is told to keep no logs of the Worker, whose request addresses hold places', () => {
  const config = readFileSync(new URL('../../worker/wrangler.jsonc', import.meta.url), 'utf-8');
  assert.deepEqual(JSON.parse(config.replace(/^\s*\/\/.*$/gm, '')).observability, { enabled: false });
});

// --- the page's side -------------------------------------------------------------------

function client(answers, { relay: address = RELAY } = {}) {
  const calls = [];
  const made = new JourneyClient({
    relay: address,
    fetchFn: async (url) => {
      calls.push(url);
      const status = answers(url);
      if (status === 'offline') throw new TypeError('failed to fetch');
      return new Response('{"journeys":[]}', { status });
    },
  });
  return { made, calls };
}

test('with a relay set up, journeys go through it', async () => {
  const { made, calls } = client(() => 200);
  await made.get(direct);
  assert.deepEqual(calls, [viaRelay]);
});

test('without one they go straight to TfL', async () => {
  const { made, calls } = client(() => 200, { relay: '' });
  await made.get(direct);
  assert.deepEqual(calls, [direct]);
});

test('"no journey found" from the relay is an answer, not a failure', async () => {
  const { made, calls } = client(() => 404);
  assert.deepEqual(await made.get(direct), []);
  assert.deepEqual(calls, [viaRelay]);
});

test('if the relay fails, the same journey goes straight to TfL, and so do later ones', async () => {
  for (const failure of ['offline', 403, 405, 429, 502, 503]) {
    const { made, calls } = client((url) => (url.startsWith(RELAY) ? failure : 200));
    await made.get(direct);
    await made.get(`${direct}&x=1`);
    assert.deepEqual(calls, [viaRelay, direct, `${direct}&x=1`], String(failure));
  }
});
