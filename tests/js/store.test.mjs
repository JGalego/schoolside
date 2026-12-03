import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EXAMPLE_SCHOOLS, ExampleMark, MAX_NOTE, Notes, Shortlist } from '../../web/store.js';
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

test('move a school up or down the list', () => {
  const storage = memoryStorage();
  const list = new Shortlist(storage);
  for (const urn of [1, 2, 3, 4]) list.add(urn);
  assert.equal(list.move(4, 0), true);
  assert.deepEqual(list.urns(), [4, 1, 2, 3]);
  assert.equal(list.move(4, 2), true);
  assert.deepEqual(list.urns(), [1, 2, 4, 3]);
  assert.equal(list.move(1, 99), true, 'past the end means last');
  assert.deepEqual(list.urns(), [2, 4, 3, 1]);
  assert.equal(list.move(2, -5), false, 'already first');
  assert.equal(list.move(9, 0), false, 'not on the list');
  assert.equal(list.move(3, NaN), false);
  assert.deepEqual(new Shortlist(storage).urns(), [2, 4, 3, 1], 'the order is saved');
});

test('notes are kept for each school, and an empty one is forgotten', () => {
  const storage = memoryStorage();
  const notes = new Notes(storage);
  assert.equal(notes.get(100006), '');
  notes.set(100006, 'Loved the open day');
  notes.set(137005, '  ');
  assert.equal(new Notes(storage).get(100006), 'Loved the open day');
  assert.equal(new Notes(storage).get(137005), '');
  notes.set(100006, '');
  assert.equal(storage.getItem('schoolside-notes'), '{}');
  notes.set(1, 'x'.repeat(MAX_NOTE + 50));
  assert.equal(notes.get(1).length, MAX_NOTE);
});

test('damaged notes are ignored rather than breaking the page', () => {
  for (const junk of ['not json', '[1,2]', '"text"', 'null']) {
    assert.equal(new Notes(memoryStorage({ 'schoolside-notes': junk })).get(1), '');
  }
  const mixed = new Notes(memoryStorage({ 'schoolside-notes': '{"5":"fine","x":"no","6":7}' }));
  assert.deepEqual(mixed.items, { 5: 'fine' });
  assert.equal(new Notes(null).get(1), '', 'no storage at all');
});

test('the example list is a handful of different schools', () => {
  assert.ok(EXAMPLE_SCHOOLS.length >= 4);
  assert.equal(new Set(EXAMPLE_SCHOOLS).size, EXAMPLE_SCHOOLS.length);
});

test('which schools came from the example is remembered, and can be forgotten', () => {
  const storage = memoryStorage();
  new ExampleMark(storage).set([137005, 137563]);
  assert.deepEqual(new ExampleMark(storage).urns(), [137005, 137563]);
  new ExampleMark(storage).set([]);
  assert.deepEqual(new ExampleMark(storage).urns(), []);
  assert.deepEqual(new ExampleMark(memoryStorage({ 'schoolside-example': 'nonsense' })).urns(), []);
  assert.deepEqual(new ExampleMark(null).urns(), []);
});
