import assert from 'node:assert/strict';
import { test } from 'node:test';

import { spread } from '../../web/declutter.js';

const pin = (x, y, weight = 1, r = 14) => ({ x, y, r, weight });
const placed = (points, offsets) => points.map((p, i) => ({ x: p.x + offsets[i].dx, y: p.y + offsets[i].dy }));
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('pins with room to spare stay where they are', () => {
  assert.deepEqual(spread([pin(0, 0), pin(40, 0), pin(0, 40)]), [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }, { dx: 0, dy: 0 }]);
});

test('two pins that overlap move apart by the same amount, along the line between them', () => {
  const points = [pin(100, 100), pin(111, 100)];
  const [a, b] = spread(points);
  assert.equal(a.dy, 0);
  assert.equal(b.dy, 0);
  assert.equal(a.dx, -b.dx);
  assert.ok(apart(...placed(points, [a, b])) >= 28);
});

test('a pin of no weight stays put and the other makes all the room', () => {
  const points = [pin(0, 0, 0, 18), pin(5, 0, 2)];
  const [fixed, other] = spread(points);
  assert.deepEqual(fixed, { dx: 0, dy: 0 });
  assert.ok(apart(...placed(points, [fixed, other])) >= 32);
});

test('pins on exactly the same spot are told apart', () => {
  const points = [pin(50, 50), pin(50, 50), pin(50, 50)];
  const spots = placed(points, spread(points));
  for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) assert.ok(apart(spots[i], spots[j]) >= 26, `${i} and ${j}`);
});

test('however crowded, no pin strays far from its place', () => {
  const offsets = spread(Array.from({ length: 40 }, (_, i) => pin(i % 3, i % 5)));
  assert.ok(offsets.every(({ dx, dy }) => Math.hypot(dx, dy) <= 45));
});

test('with no pins there is nothing to do', () => {
  assert.deepEqual(spread([]), []);
});
