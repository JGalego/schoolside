import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { KINDS, MAX_URL, REPO_URL, compose, contextLines, issueUrl, sendAnonymously } from '../../web/feedback.js';

const read = (url) => new URL(url).searchParams;

test('each kind asks its own questions and writes them up', () => {
  const bug = compose('bug', { title: ' Blank map ', did: 'Opened it', happened: '' });
  assert.deepEqual(bug, { title: 'Blank map', details: '### What did you do?\nOpened it', missing: null });
  assert.equal(compose('data', { title: 'Graveney School', shows: 'Good' }).title, 'Wrong info: Graveney School');
  assert.equal(compose('idea', { title: 'Nurseries', why: 'Plan ahead' }).details, 'Plan ahead');
});

test('a required answer left empty is named', () => {
  assert.equal(compose('data', { title: 'x', shows: '  ' }).missing.name, 'shows');
  assert.equal(compose('love', {}).missing.name, 'message');
  assert.equal(compose('question', { title: 'Why?' }).missing, null);
});

test('love takes its title from the message, kept short', () => {
  assert.equal(compose('love', { message: 'Found our street!\nThank you' }).title, 'Show love: Found our street!');
  assert.equal(Array.from(compose('love', { message: 'a'.repeat(500) }).title).length, 120);
});

test('the link opens a new issue with the template, title and details filled in', () => {
  const url = issueUrl({ kind: 'idea', title: '  Show nurseries & clubs #1 ', details: 'Line one\nLine two', context: ['Window: 800×600'] });
  assert.ok(url.startsWith(`${REPO_URL}/issues/new?`));
  const p = read(url);
  assert.equal(p.get('template'), 'idea.md');
  assert.equal(p.get('title'), 'Show nurseries & clubs #1');
  assert.equal(p.get('body'), 'Line one\nLine two\n\n---\n- Window: 800×600');
  assert.equal(p.has('labels'), false); // would be a 404 for most visitors
});

test('very long details are cut so the link still opens, keeping the context', () => {
  const url = issueUrl({ kind: 'bug', title: 't', details: '🏫é '.repeat(3000), context: ['Window: 800×600'] });
  assert.ok(url.length <= MAX_URL);
  assert.ok(url.length > MAX_URL - 100);
  const body = read(url).get('body');
  assert.match(body, /cut short/);
  assert.ok(body.endsWith('- Window: 800×600'));
  assert.ok(!body.includes('�'));
});

test('the context fits the kind and never carries a share link', () => {
  const facts = {
    page: new URL('https://x.test/schoolside/#schools=100006,137005'),
    userAgent: 'UA', width: 800, height: 600, ofsted: 'May',
  };
  assert.deepEqual(contextLines('bug', facts), ['Page: https://x.test/schoolside/', 'Browser: UA', 'Window: 800×600']);
  assert.deepEqual(contextLines('data', { ...facts, school: { urn: 137005, name: 'Graveney School' } }), [
    'School open: Graveney School (URN 137005)',
    'Page: https://x.test/schoolside/#school-137005',
    'Ofsted data to: May',
  ]);
  assert.deepEqual(contextLines('love', facts), []);
});

test('sending anonymously gives the issue address, or something sayable', async () => {
  const reply = (ok, body) => async () => ({ ok, json: async () => body });
  assert.equal(await sendAnonymously('https://relay.test', {}, reply(true, { url: 'u' })), 'u');
  await assert.rejects(sendAnonymously('https://relay.test', {}, reply(false, { error: 'Busy just now.' })), /Busy just now/);
  await assert.rejects(sendAnonymously('https://relay.test', {}, async () => { throw new TypeError(); }), /Could not reach/);
});

test('every kind has a template that labels its issue the same way', () => {
  for (const kind of Object.values(KINDS)) {
    const file = new URL(`../../.github/ISSUE_TEMPLATE/${kind.template}`, import.meta.url);
    assert.ok(existsSync(file), kind.template);
    assert.match(readFileSync(file, 'utf8'), new RegExp(`^---\\nname: .+\\nabout: .+\\nlabels: ${kind.labels.join(', ')}\\n---\\n`));
  }
});
