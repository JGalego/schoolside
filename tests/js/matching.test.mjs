import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SchoolMatcher, initials, normalise, parseQuery, partialRatio, ratio } from '../../web/matching.js';
import { schools } from './fixtures.mjs';

const matcher = () => new SchoolMatcher(schools());

test('normalise', () => {
  const cases = [
    ["St Mary's Church of England Primary School", 'st marys ce primary'],
    ['St. Mary’s C of E Primary', 'st marys ce primary'],
    ["Saint Mary's CofE Primary", 'st marys ce primary'],
    ['Our Lady R.C. School', 'our lady rc'],
    ['Harris Academy & Sixth Form', 'harris academy sixth form'],
  ];
  for (const [raw, expected] of cases) assert.equal(normalise(raw), expected, raw);
});

test('ratio and partialRatio behave like rapidfuzz', () => {
  assert.equal(ratio('abc', 'abc'), 100);
  assert.equal(ratio('', ''), 100);
  assert.equal(ratio('abc', ''), 0);
  assert.ok(Math.abs(ratio('this is a test', 'this is a test!') - 96.5517) < 0.001);
  assert.equal(partialRatio('wandsworth', 'wandsworth london high street'), 100);
  assert.ok(partialRatio('wandsworh', 'wandsworth london') >= 90);
  assert.ok(partialRatio('barnet', 'wandsworth london') < 60);
});

test('parseQuery extracts hints, postcode and URN', () => {
  let q = parseQuery("3. St Mary's CofE Primary, Barnet (N3 1BT)");
  assert.equal(q.name, "St Mary's CofE Primary");
  assert.deepEqual(q.hints, ['Barnet']);
  assert.equal(q.postcode, 'N3 1BT');
  assert.equal(q.outcode, 'N3');

  assert.equal(parseQuery('URN 100001').urn, 100001);
  q = parseQuery('Ark Globe Academy SE1');
  assert.equal(q.name, 'Ark Globe Academy');
  assert.equal(q.outcode, 'SE1');
});

test('initials', () => {
  assert.ok(initials("James Allen's Girls' School").has('jags'));
});

test('unique partial name is matched', () => {
  const [status, matches] = matcher().resolve('Hampstead Parochial');
  assert.equal(status, 'matched');
  assert.equal(matches[0].urn, 100001);
});

test('typos are forgiven', () => {
  const [status, matches] = matcher().resolve('Hampsted Parochial');
  assert.equal(status, 'matched');
  assert.equal(matches[0].urn, 100001);
});

test('the same name is ambiguous until a hint is given', () => {
  const m = matcher();
  let [status, matches] = m.resolve("St Mary's CofE Primary");
  assert.equal(status, 'ambiguous');
  assert.deepEqual(new Set(matches.slice(0, 2).map((c) => c.urn)), new Set([100003, 100004]));

  [status, matches] = m.resolve("St Mary's CofE Primary, Islington");
  assert.equal(status, 'matched');
  assert.equal(matches[0].urn, 100004);

  [status, matches] = m.resolve("St Mary's CofE Primary N3 1BT");
  assert.equal(status, 'matched');
  assert.equal(matches[0].urn, 100003);
});

test('acronyms and URNs', () => {
  const m = matcher();
  assert.equal(m.resolve('JAGS')[1][0].urn, 100005);
  assert.deepEqual(m.resolve('100007'), ['matched', m.search('100007')]);
  assert.equal(m.search('100007')[0].urn, 100007);
});

test('nonsense is not found', () => {
  assert.equal(matcher().resolve('Zzyzx Qwerty Institute')[0], 'not_found');
});

test('typing a prefix finds the school', () => {
  assert.equal(matcher().search('bellev')[0].urn, 100006);
});

test('a postcode on its own lists the schools there', () => {
  const found = matcher().search('SW11 6PR');
  assert.equal(found[0].urn, 100006);
  assert.equal(found[0].score, 90);
});

test('searching all of London is quick enough to run on every keystroke', () => {
  const many = [];
  for (let i = 0; i < 3200; i++) {
    many.push({ urn: 200000 + i, name: `Example ${['Park', 'Green', 'Hill', 'Lane'][i % 4]} ${i} Primary School`, la: 'Camden', postcode: 'NW1 1AA' });
  }
  const m = new SchoolMatcher(many);
  const t = performance.now();
  m.search("St Mary's Church of England Primary School");
  assert.ok(performance.now() - t < 500, `took ${performance.now() - t}ms`);
});
