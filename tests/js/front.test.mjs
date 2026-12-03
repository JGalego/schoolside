import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const WEB = new URL('../../web/', import.meta.url);
const SCRIPT = readFileSync(new URL('front.js', WEB), 'utf8');

/** Run front.js as the browser would at the main address; says where it ended up. */
function arrive({ stored = {}, hash = '', blocked = false } = {}) {
  const kept = new Map(Object.entries(stored));
  const out = { sentTo: null, address: null, kept };
  const localStorage = {
    getItem: (key) => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => kept.set(key, String(value)),
  };
  const window = {};
  Object.defineProperty(window, 'localStorage', {
    get() {
      if (blocked) throw new Error('SecurityError');
      return localStorage;
    },
  });
  vm.runInNewContext(SCRIPT, {
    window,
    location: { hash, pathname: '/schoolside/', search: '', replace: (to) => (out.sentTo = to) },
    history: { replaceState: (state, title, url) => (out.address = url) },
  });
  return out;
}

test('someone new is sent to the welcome page, and nothing is stored for them yet', () => {
  const visit = arrive();
  assert.equal(visit.sentTo, 'welcome.html');
  assert.equal(visit.kept.size, 0);
});

test('anyone who has used the map before goes straight to it', () => {
  for (const key of ['schoolside-welcomed', 'schoolside-shortlist', 'schoolside-places', 'schoolside-notes', 'schoolside-seen', 'home-school-prefs']) {
    const visit = arrive({ stored: { [key]: '[]' } });
    assert.equal(visit.sentTo, null, key);
    assert.equal(visit.kept.get('schoolside-welcomed'), '1', key);
  }
});

test('a link into the map opens the map, and is remembered', () => {
  for (const hash of ['#schools=137005', '#school-137005', '#feedback']) {
    const visit = arrive({ hash });
    assert.equal(visit.sentTo, null, hash);
    assert.equal(visit.address, null, hash); // the app still has the link to read
    assert.equal(visit.kept.get('schoolside-welcomed'), '1', hash);
  }
});

test('"Open the map" leaves a clean address behind', () => {
  const visit = arrive({ hash: '#map' });
  assert.equal(visit.sentTo, null);
  assert.equal(visit.address, '/schoolside/');
});

test('with storage blocked the map is shown rather than a welcome page that cannot be left behind', () => {
  assert.equal(arrive({ blocked: true }).sentTo, null);
});

test('every key the app stores under counts as having used it', () => {
  const keys = new Set();
  for (const name of readdirSync(WEB).filter((n) => n.endsWith('.js') && n !== 'front.js')) {
    for (const [, key] of readFileSync(new URL(name, WEB), 'utf8').matchAll(/'((?:schoolside|home-school)-[a-z-]+)'/g)) keys.add(key);
  }
  assert.ok(keys.size >= 5);
  for (const key of keys) assert.ok(SCRIPT.includes(`'${key}'`), `front.js does not know of ${key}`);
});
