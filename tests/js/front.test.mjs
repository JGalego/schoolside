import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const SCRIPT = readFileSync(new URL('../../web/front.js', import.meta.url), 'utf8');

/** Run front.js as the browser would on the front page; says where it sent the visitor. */
function arrive(hash = '', search = '') {
  let sentTo = null;
  vm.runInNewContext(SCRIPT, { location: { hash, search, replace: (to) => (sentTo = to) } });
  return sentTo;
}

test('the front page stays put for a plain visit', () => {
  for (const hash of ['', '#', '#about', '#school', '#feedback-x']) assert.equal(arrive(hash), null, hash);
});

test('links made while the map was here go on to it, with what they carried', () => {
  assert.equal(arrive('#schools=137005,100054'), 'map/#schools=137005,100054');
  assert.equal(arrive('#school-137005'), 'map/#school-137005');
  assert.equal(arrive('#feedback'), 'map/#feedback');
  assert.equal(arrive('#map'), 'map/');
  assert.equal(arrive('#school-137005', '?utm_source=x'), 'map/?utm_source=x#school-137005');
});
