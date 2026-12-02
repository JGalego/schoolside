import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { dashPattern, lineGroups, stationLines, tubeSegments } from '../../web/tube.js';

const data = JSON.parse(readFileSync(new URL('../../web/tube.json', import.meta.url), 'utf8'));

test('lines sharing a stretch take turns along it', () => {
  assert.equal(dashPattern(0, 1), null);
  assert.equal(dashPattern(0, 2, 5), '0 0 5 5');
  assert.equal(dashPattern(1, 2, 5), '0 5 5 0');
  assert.equal(dashPattern(1, 3, 5), '0 5 5 5');
});

test('every line on every link is drawn, in its colour', () => {
  const segments = tubeSegments(data);
  assert.equal(segments.length, data.links.reduce((n, [, , ids]) => n + ids.length, 0));
  assert.ok(segments.every((s) => /^#[0-9a-f]{6}$/.test(s.colour) && s.path.length === 2));
});

test('stations name their lines and the key lists each line once', () => {
  const victoria = data.stations.find((s) => s.name === 'Victoria');
  assert.ok(stationLines(data, victoria).some((l) => l.name === 'Victoria'));
  const groups = lineGroups(data);
  assert.deepEqual(groups.map(([title]) => title), ['Underground', 'Overground', 'Other']);
  assert.equal(groups.reduce((n, [, members]) => n + members.length, 0), Object.keys(data.lines).length);
});
