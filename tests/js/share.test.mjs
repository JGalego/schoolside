import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SchoolData } from '../../web/data.js';
import { MAX_SHARED, buildShareUrl, parseShareHash } from '../../web/share.js';
import { Shortlist } from '../../web/store.js';
import { memoryStorage, payload } from './fixtures.mjs';

test('a link carries the URNs in order', () => {
  const url = buildShareUrl('https://x.github.io/schoolside/', [100006, 137005, 100041]);
  assert.equal(url, 'https://x.github.io/schoolside/#schools=100006,137005,100041');
  assert.deepEqual(parseShareHash(new URL(url).hash), [100006, 137005, 100041]);
});

test('an existing hash on the base address is replaced, not kept', () => {
  assert.equal(buildShareUrl('https://x.test/app/#school-5', [1]), 'https://x.test/app/#schools=1');
});

test('anything that is not a share link is ignored', () => {
  for (const hash of ['', '#', '#school-100006', '#schools', '#schools=', '#schools=abc', '#other=1,2', undefined, null]) {
    assert.equal(parseShareHash(hash), null, String(hash));
  }
});

test('junk inside a share link is dropped, repeats are removed, order is kept', () => {
  assert.deepEqual(parseShareHash('#schools=3,x,3,,0,-4,1.5,9999999999,2, 7 ,<b>'), [3, 2, 7]);
});

test('a share link is capped so a hostile link cannot flood the list', () => {
  const many = Array.from({ length: MAX_SHARED + 50 }, (_, i) => i + 1).join(',');
  assert.equal(parseShareHash(`#schools=${many}`).length, MAX_SHARED);
});

test('addMany adds new schools, reports repeats and skips schools that no longer exist', () => {
  const db = new SchoolData(payload(), new Shortlist(memoryStorage()));
  db.add(100006);
  const r = db.addMany([100006, 100007, 424242, 100005]);
  assert.deepEqual(r, { added: [100007, 100005], already: [100006], unknown: [424242] });
  assert.deepEqual(db.list().schools.map((s) => s.urn), [100006, 100007, 100005]);
  assert.equal(db.has(100007), true);
  assert.equal(db.has(100001), false);
});
