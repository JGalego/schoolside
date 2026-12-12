import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

import { ICONS } from '../../web/icons.js';

const web = new URL('../../web/', import.meta.url);
const read = (name) => readFileSync(new URL(name, web), 'utf8');
const scripts = readdirSync(web).filter((name) => name.endsWith('.js'));

test('every icon is an SVG that screen readers skip', () => {
  for (const [name, svg] of Object.entries(ICONS)) {
    assert.match(svg, /^<svg [^>]*aria-hidden="true"[^>]*>.*<\/svg>$/s, name);
  }
});

test('every icon a button names exists', () => {
  // A misspelt name would put the word "undefined" on a button.
  const named = [
    ...[...read('map/index.html').matchAll(/data-icon="([^"]+)"/g)].map((m) => ['map/index.html', m[1]]),
    ...scripts.flatMap((file) => [...read(file).matchAll(/\bICONS\.(\w+)|\bicon: '(\w+)'/g)].map((m) => [file, m[1] || m[2]])),
  ];
  assert.ok(named.length > 20);
  for (const [file, name] of named) assert.ok(name in ICONS, `${file} uses a missing icon: ${name}`);
});

test('no icon is left unused', () => {
  const source = read('map/index.html') + scripts.filter((name) => name !== 'icons.js').map(read).join('');
  const byKind = ['home', 'work']; // commute.js looks these up by the kind of place
  const used = (name) => new RegExp(`data-icon="${name}"|\\bICONS\\.${name}\\b|\\bicon: '${name}'`).test(source);
  for (const name of Object.keys(ICONS)) assert.ok(byKind.includes(name) || used(name), `unused icon: ${name}`);
});

test('a button whose words change keeps them in a span, so its icon survives', () => {
  const html = read('map/index.html');
  for (const id of ['fb-github', 'fb-send']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*data-icon="\\w+"[^>]*><span>`), id);
  }
});

test('every tab carries an icon', () => {
  const html = read('map/index.html');
  for (const id of ['tab-find', 'tab-commute', 'tab-list']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*data-icon="\\w+"`), id);
  }
});

test('no other service lends its logo to the site', () => {
  assert.ok(!readdirSync(web).includes('logos'));
  for (const file of [...scripts, 'map/index.html', 'index.html']) assert.ok(!read(file).includes('logos/'), file);
});
