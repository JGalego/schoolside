import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COUNTER, countVisit, counterUrl } from '../../web/counter.js';

const ENDPOINT = 'https://example.goatcounter.com/count';
const at = (address) => new URL(address);
const live = at('https://someone.github.io/schoolside/?x=1#schools=137005,100054');

test('the counter is off, or a GoatCounter address', () => {
  assert.match(COUNTER, /^$|^https:\/\/[a-z0-9-]+\.goatcounter\.com\/count$/);
});

test('with no address nothing is counted', () => {
  assert.equal(counterUrl('', { location: live }), null);
  assert.equal(counterUrl('http://example.goatcounter.com/count', { location: live }), null);
});

test('only the path is sent: never the search or the shared list', () => {
  const url = new URL(counterUrl(ENDPOINT, { location: live, nonce: 7 }));
  assert.equal(url.origin + url.pathname, ENDPOINT);
  assert.deepEqual([...url.searchParams], [['p', '/schoolside/'], ['rnd', '7']]);
  assert.ok(!url.href.includes('137005') && !url.href.includes('x=1'));
});

test('another site that sent the visitor is named, without its page', () => {
  const from = (referrer) => new URL(counterUrl(ENDPOINT, { location: live, referrer })).searchParams.get('r');
  assert.equal(from('https://www.example.org/forum/thread?id=9'), 'www.example.org');
  assert.equal(from('https://someone.github.io/schoolside/school/'), null); // our own pages
  assert.equal(from('android-app://some.app'), null);
  assert.equal(from(''), null);
});

test('local copies, robots and browsers that ask not to be tracked are left alone', () => {
  for (const address of ['http://localhost:8642/', 'http://127.0.0.1:8642/', 'http://192.168.1.4/', 'file:///tmp/index.html']) {
    assert.equal(counterUrl(ENDPOINT, { location: at(address) }), null, address);
  }
  for (const navigator of [{ doNotTrack: '1' }, { globalPrivacyControl: true }, { webdriver: true }]) {
    assert.equal(counterUrl(ENDPOINT, { location: live, navigator }), null, JSON.stringify(navigator));
  }
});

function browser() {
  const note = { hidden: true };
  const asked = [];
  class Image {
    set src(value) {
      asked.push([value, this.referrerPolicy]);
    }
  }
  return { note, asked, env: { document: { referrer: '', querySelectorAll: () => [note] }, location: live, navigator: {}, Image } };
}

test('set up, a visit asks for one picture, with no referrer, and the page says so', () => {
  const { note, asked, env } = browser();
  assert.equal(countVisit(ENDPOINT, env), true);
  assert.equal(asked.length, 1);
  assert.equal(asked[0][1], 'no-referrer');
  assert.equal(note.hidden, false);
});

test('not set up, nothing is asked for and nothing is said', () => {
  const { note, asked, env } = browser();
  assert.equal(countVisit('', env), false);
  assert.equal(asked.length, 0);
  assert.equal(note.hidden, true);
});
