import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { boroughPaths, frame, overviewSvg, placeLabel, projector } from '../../web/report.js';

const BOROUGHS = JSON.parse(readFileSync(new URL('../../web/boroughs.geojson', import.meta.url), 'utf8'));
const GRAVENEY = { number: 1, name: 'Graveney School', lat: 51.4233, lng: -0.1512, colour: '#0f7b52' };
const CAMDEN = { number: 2, name: 'The Camden School for Girls', lat: 51.5468, lng: -0.1335, colour: '#3aa35b' };
const near = (a, b, tolerance = 0.5) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);

test('the projection puts east to the right and north up, ten units to the kilometre', () => {
  const project = projector({ lat: 51.5, lng: -0.1 });
  assert.deepEqual(project(51.5, -0.1), [0, 0]);
  const [x, y] = project(51.5 + 1 / 111.32, -0.1); // a kilometre north
  near(x, 0, 0.001);
  near(y, -10, 0.001);
  const [east] = project(51.5, -0.1 + 0.01);
  near(east, 6.93, 0.01); // a hundredth of a degree of longitude is about 693 m at this latitude
});

test('the frame holds every point, in the shape asked for', () => {
  const view = frame([[0, 0], [100, 20]], { aspect: 2, minKm: 1, margin: 0.1 });
  near(view.width / view.height, 2, 1e-9);
  assert.ok(view.x <= 0 && view.x + view.width >= 100);
  assert.ok(view.y <= 0 && view.y + view.height >= 20);
  near(view.x + view.width / 2, 50, 1e-9); // centred on the points
  near(view.y + view.height / 2, 10, 1e-9);
});

test('the frame grows downwards for a tall spread, and never zooms in past the minimum', () => {
  const tall = frame([[0, 0], [10, 200]], { aspect: 2, minKm: 1, margin: 0 });
  assert.equal(tall.height, 200);
  assert.equal(tall.width, 400);
  const one = frame([[5, 5]], { aspect: 1.7, minKm: 7 });
  assert.equal(one.width, 70); // 7 km
  near(one.x + one.width / 2, 5, 1e-9);
});

test('boroughs outside the frame are left out', () => {
  const project = projector({ lat: GRAVENEY.lat, lng: GRAVENEY.lng });
  const all = boroughPaths(BOROUGHS, project, { x: -5000, y: -5000, width: 10000, height: 10000 });
  assert.equal(all.length, 33);
  const close = boroughPaths(BOROUGHS, project, { x: -20, y: -20, width: 40, height: 40 }); // 4 km around the school
  const names = close.map((b) => b.name);
  assert.ok(names.includes('Wandsworth'));
  assert.ok(!names.includes('Havering'));
  assert.ok(close.every((b) => /^M-?[\d.]+ -?[\d.]+L/.test(b.d) && b.d.endsWith('Z')));
});

test('with no outlines there are no paths', () => {
  assert.deepEqual(boroughPaths(null, projector({ lat: 51.5, lng: -0.1 }), { x: 0, y: 0, width: 1, height: 1 }), []);
});

test('a label stays put when nothing is in its way', () => {
  const view = { x: 0, y: 0, width: 100, height: 100 };
  const box = { x: 50, y: 50, w: 20, h: 4 };
  assert.deepEqual(placeLabel(box, [], view), box);
});

test('a label moves off a pin, and is dropped when there is no room', () => {
  const view = { x: 0, y: 0, width: 100, height: 100 };
  const box = { x: 50, y: 50, w: 20, h: 4 };
  const pin = { x: 50, y: 50, w: 5, h: 5 };
  const moved = placeLabel(box, [pin], view);
  assert.equal(moved.x, 50);
  assert.notEqual(moved.y, 50);
  assert.ok(Math.abs(moved.y - 50) >= (pin.h + box.h) / 2); // clear of the pin
  const wall = { x: 50, y: 50, w: 100, h: 100 };
  assert.equal(placeLabel(box, [wall], view), null);
});

test('a label that would run off the map is dropped', () => {
  const view = { x: 0, y: 0, width: 100, height: 100 };
  assert.equal(placeLabel({ x: 5, y: 50, w: 20, h: 4 }, [], view), null);
});

test('the map numbers each school, in its colour', () => {
  const svg = overviewSvg({ boroughs: BOROUGHS, schools: [GRAVENEY, CAMDEN] });
  assert.match(svg, /^<svg class="overview" viewBox="-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+"/);
  assert.equal((svg.match(/class="ov-dot"/g) || []).length, 2);
  assert.match(svg, /<title>1\. Graveney School<\/title><circle[^>]*fill="#0f7b52"/);
  assert.match(svg, /<title>2\. The Camden School for Girls<\/title>/);
  assert.match(svg, /class="ov-num" style="fill:#ffffff"[^>]*>1<\/text>/); // white on the dark green
  assert.match(svg, /class="ov-num" style="fill:#10171f"[^>]*>2<\/text>/); // dark on the lighter one
  assert.match(svg, />Lambeth<\/text>/); // a borough between the two
  assert.match(svg, /\d+ km<\/text>/); // the scale bar
  assert.ok(!svg.includes('ov-place'));
});

test('home and work are drawn only when given', () => {
  const svg = overviewSvg({
    boroughs: BOROUGHS,
    schools: [GRAVENEY],
    places: [{ letter: 'H', name: 'Home', lat: 51.43, lng: -0.14 }, { letter: 'W', name: 'Work', lat: 51.503, lng: -0.087 }],
  });
  assert.equal((svg.match(/class="ov-place"/g) || []).length, 2);
  assert.match(svg, /<title>Home<\/title>/);
  assert.match(svg, />W<\/text>/);
});

test('a small map can have bigger dots and show more of London', () => {
  const view = (svg) => svg.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
  const radius = (svg) => Number(svg.match(/<circle[^>]* r="([\d.]+)"/)[1]);
  const usual = overviewSvg({ boroughs: BOROUGHS, schools: [GRAVENEY] });
  const small = overviewSvg({ boroughs: BOROUGHS, schools: [GRAVENEY], aspect: 2.2, dot: 0.03, minKm: 14 });
  assert.equal(view(usual)[2], 70); // 7 km across
  assert.equal(view(small)[2], 140);
  near(view(small)[2] / view(small)[3], 2.2, 0.01);
  near(radius(usual) / view(usual)[2], 0.016, 0.001);
  near(radius(small) / view(small)[2], 0.03, 0.001);
  assert.match(small, />Wandsworth<\/text>/);
});

test('an independent school is drawn as a ring with a dark number', () => {
  const svg = overviewSvg({ boroughs: null, schools: [GRAVENEY, { ...CAMDEN, colour: '#ffffff', hollow: true }] });
  assert.equal((svg.match(/class="ov-dot hollow"/g) || []).length, 1);
  assert.equal((svg.match(/class="ov-num hollow"/g) || []).length, 1);
});

test('a school with no location is left off, and with none there is no map', () => {
  const lost = { number: 2, name: 'Nowhere School', lat: null, lng: null, colour: '#999' };
  const svg = overviewSvg({ boroughs: BOROUGHS, schools: [GRAVENEY, lost] });
  assert.equal((svg.match(/class="ov-dot"/g) || []).length, 1);
  assert.equal(overviewSvg({ boroughs: BOROUGHS, schools: [lost] }), '');
});

test('the map still draws without the borough outlines', () => {
  const svg = overviewSvg({ boroughs: null, schools: [GRAVENEY, CAMDEN] });
  assert.equal((svg.match(/class="ov-dot"/g) || []).length, 2);
  assert.ok(!svg.includes('ov-name'));
});

test('names are escaped', () => {
  const svg = overviewSvg({ boroughs: null, schools: [{ ...GRAVENEY, name: 'A <b>"school"</b> & more' }] });
  assert.ok(svg.includes('A &lt;b&gt;&quot;school&quot;&lt;/b&gt; &amp; more'));
  assert.ok(!svg.includes('<b>'));
});

test('borough names never sit on a pin or on each other', () => {
  const svg = overviewSvg({ boroughs: BOROUGHS, schools: [GRAVENEY, CAMDEN], aspect: 2.4 });
  const view = svg.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
  const r = view[2] * 0.016;
  const size = r * 1.15;
  const labels = [...svg.matchAll(/<text x="(-?[\d.]+)" y="(-?[\d.]+)" class="ov-name"[^>]*>([^<]+)</g)].map((m) => ({ x: +m[1], y: +m[2], w: m[3].length * size * 0.62, h: size * 1.25, name: m[3] }));
  const pins = [...svg.matchAll(/<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)"/g)].map((m) => ({ x: +m[1], y: +m[2], w: r * 2, h: r * 2 }));
  assert.ok(labels.length >= 5);
  const overlap = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
  for (const [i, a] of labels.entries()) {
    for (const pin of pins) assert.ok(!overlap(a, pin), `${a.name} covers a pin`);
    for (const b of labels.slice(i + 1)) assert.ok(!overlap(a, b), `${a.name} and ${b.name} overlap`);
    assert.ok(a.x - a.w / 2 >= view[0] && a.x + a.w / 2 <= view[0] + view[2], `${a.name} runs off the map`);
  }
});
