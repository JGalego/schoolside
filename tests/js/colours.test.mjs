import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { DARK_INK, LEVELS, LIGHT_INK, PHASES, contrast, inkOn } from '../../web/colours.js';

const read = (name) => readFileSync(new URL(`../../web/${name}`, import.meta.url), 'utf8');
const token = (css, name) => css.match(new RegExp(`${name}:\\s*(#[0-9a-f]{3,6})`, 'i'))[1].replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');

test('contrast runs from 1 to 21 and ignores the order', () => {
  assert.equal(contrast('#ffffff', '#ffffff'), 1);
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#123456', '#fedcba'), contrast('#fedcba', '#123456'));
});

test('the number on every pin colour can be read', () => {
  for (const colour of [...Object.values(LEVELS).map((l) => l.colour), ...Object.values(PHASES)]) {
    assert.ok(contrast(inkOn(colour), colour) >= 4.5, `${colour}: ${contrast(inkOn(colour), colour).toFixed(2)}`);
  }
  assert.equal(inkOn(LEVELS[5].colour), LIGHT_INK);
  assert.equal(inkOn(LEVELS[2].colour), DARK_INK);
});

for (const sheet of ['styles.css', 'school.css', 'index.html']) {
  test(`grey text in ${sheet} can be read on the page and on cards`, () => {
    const css = read(sheet);
    for (const ground of [token(css, '--bg'), '#ffffff']) {
      for (const ink of ['--muted', '--ink-2', '--ink']) assert.ok(contrast(token(css, ink), ground) >= 4.5, `${ink} on ${ground}`);
    }
  });
}

test('the stylesheets paint each level the colour the map uses', () => {
  for (const level of [0, 1, 2, 3, 4, 5]) {
    assert.equal(token(read('styles.css'), `--l${level}`), LEVELS[level].colour);
    assert.match(read('school.css'), new RegExp(`\\.l${level} \\{ --level: ${LEVELS[level].colour};`));
  }
});

test('grade labels can be read on their tints', () => {
  const css = read('styles.css');
  for (const level of [0, 1, 2, 3, 4, 5]) {
    assert.ok(contrast(token(css, `--l${level}-fg`), token(css, `--l${level}-bg`)) >= 4.5, `level ${level}`);
  }
});

test('no text on the map or the school pages is set under 11.5px', () => {
  for (const sheet of ['styles.css', 'school.css']) {
    const sizes = [...read(sheet).matchAll(/font(?:-size)?:[^;{}]*?([\d.]+)px/g)].map((m) => Number(m[1]));
    assert.ok(Math.min(...sizes) >= 11.5, `${sheet}: ${Math.min(...sizes)}px`);
  }
});
