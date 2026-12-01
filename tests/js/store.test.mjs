import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Shortlist } from '../../web/store.js';
import { memoryStorage } from './fixtures.mjs';

test('add, list in order, remove', () => {
  const list = new Shortlist(memoryStorage());
  assert.equal(list.add(3), true);
  assert.equal(list.add(1), true);
  assert.equal(list.add(3), false); // already there
  assert.deepEqual(list.urns(), [3, 1]);
  assert.equal(list.remove(3), true);
  assert.equal(list.remove(3), false);
  assert.deepEqual(list.urns(), [1]);
});

test('the list is saved and read back', () => {
  const storage = memoryStorage();
  new Shortlist(storage).add(100006);
  assert.deepEqual(new Shortlist(storage).urns(), [100006]);
});

test('damaged storage is ignored rather than breaking the page', () => {
  for (const junk of ['not json', '{"a":1}', '[{"urn":"x"},null,{"urn":5}]']) {
    const list = new Shortlist(memoryStorage({ 'schoolside-shortlist': junk }));
    assert.ok(Array.isArray(list.urns()));
  }
  assert.deepEqual(new Shortlist(memoryStorage({ 'schoolside-shortlist': '[{"urn":"x"},null,{"urn":5}]' })).urns(), [5]);
});

test('works for the visit when storage is unavailable or full', () => {
  const none = new Shortlist(null);
  none.add(7);
  assert.deepEqual(none.urns(), [7]);

  const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  const list = new Shortlist(full);
  assert.equal(list.add(9), true);
  assert.deepEqual(list.urns(), [9]);
});
