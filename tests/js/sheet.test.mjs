import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SNAPS, heights, settle, stepped, tapped } from '../../web/sheet.js';

test('the sheet rests low, half way or nearly full, always leaving some map', () => {
  assert.deepEqual(heights(726), { peek: 112, half: 399, full: 662 });
  for (const total of [260, 340, 500, 726, 1000]) {
    const at = heights(total);
    assert.ok(at.peek <= at.half && at.half <= at.full && at.full < total, `${total}: ${JSON.stringify(at)}`);
  }
});

test('a drag comes to rest at the nearest height', () => {
  const at = heights(726);
  assert.equal(settle(140, 0, at), 'peek');
  assert.equal(settle(380, 0, at), 'half');
  assert.equal(settle(600, 0, at), 'full');
});

test('a flick carries on in its direction', () => {
  const at = heights(726);
  assert.equal(settle(430, 1.5, at), 'full');
  assert.equal(settle(370, -1.5, at), 'peek');
});

test('a tap or an arrow key moves between the heights', () => {
  assert.deepEqual(SNAPS.map(tapped), ['half', 'full', 'half']);
  assert.equal(stepped('half', 1), 'full');
  assert.equal(stepped('full', 1), 'full');
  assert.equal(stepped('half', -1), 'peek');
  assert.equal(stepped('peek', -1), 'peek');
});
