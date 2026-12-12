import assert from 'node:assert/strict';
import test from 'node:test';

import { INDEPENDENT, LEVELS, PHASES, contrast } from '../../web/colours.js';
import { OVERVIEW_ZOOM, WHITE, dotStyle, rimOf, sizeStep } from '../../web/dots.js';

const FILLS = [...Object.values(LEVELS).map((l) => l.colour), ...Object.values(PHASES)];
const ZOOMS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
const green = LEVELS[4].colour;

test('every rim is a darker shade that stands out from a pale map and from its own fill', () => {
  for (const fill of FILLS) {
    assert.match(rimOf(fill), /^#[0-9a-f]{6}$/);
    assert.ok(contrast(rimOf(fill), WHITE) >= 4.5, `${fill} on white: ${contrast(rimOf(fill), WHITE).toFixed(2)}`);
    assert.ok(contrast(rimOf(fill), fill) >= 1.8, `${fill} on itself: ${contrast(rimOf(fill), fill).toFixed(2)}`);
  }
});

test('over the whole of London the dots are small, soft and edged in white', () => {
  for (const dark of [false, true]) {
    assert.deepEqual(dotStyle(green, { hollow: false, zoom: OVERVIEW_ZOOM, dark }), { radius: 5, weight: 1, color: WHITE, fillColor: green, fillOpacity: 0.75 });
    assert.deepEqual(dotStyle(INDEPENDENT.colour, { hollow: true, zoom: 10, dark }), { radius: 5, weight: 1.6, color: INDEPENDENT.ring, fillColor: WHITE, fillOpacity: 0.95 });
  }
});

test('zoomed in they are solid, rimmed dark on the street map and white on a dark one', () => {
  for (const zoom of ZOOMS.filter((z) => z > OVERVIEW_ZOOM)) {
    const pale = dotStyle(green, { hollow: false, zoom, dark: false });
    assert.equal(pale.fillOpacity, 1, `zoom ${zoom}`);
    assert.equal(pale.color, rimOf(green));
    assert.equal(dotStyle(green, { hollow: false, zoom, dark: true }).color, WHITE);
    assert.equal(dotStyle(INDEPENDENT.colour, { hollow: true, zoom, dark: false }).color, INDEPENDENT.ring);
  }
});

test('the dots grow as the map zooms in, in whole pixels', () => {
  const radii = ZOOMS.map((zoom) => dotStyle(green, { hollow: false, zoom, dark: false }).radius);
  assert.deepEqual([...radii].sort((a, b) => a - b), radii);
  assert.ok(radii.every(Number.isInteger)); // Leaflet rounds a radius
  assert.ok(radii.at(-1) >= 8);
});

test('a zoom that keeps the size is told apart from one that changes it', () => {
  const drawn = (zoom) => JSON.stringify(dotStyle(green, { hollow: false, zoom, dark: false }));
  for (const zoom of ZOOMS.slice(1)) assert.equal(sizeStep(zoom) === sizeStep(zoom - 1), drawn(zoom) === drawn(zoom - 1), `zoom ${zoom}`);
});
