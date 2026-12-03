import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';

import { appJwt, handle, issueBody, safeTitle } from '../../worker/relay.mjs';

const ORIGIN = 'https://jgalego.github.io';
// PKCS#1, the "BEGIN RSA PRIVATE KEY" form.
const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const NOW = Date.parse('2026-12-03T12:00:00Z');

function setup({ human = { success: true, action: 'feedback', hostname: 'jgalego.github.io' }, recent = [], visitor = true, everyone = true, fail = false } = {}) {
  const calls = [];
  const env = {
    ALLOWED_ORIGIN: ORIGIN, REPO: 'o/r', DAILY_LIMIT: '2', GITHUB_CLIENT_ID: 'Iv1.x', GITHUB_INSTALLATION_ID: '7',
    GITHUB_PRIVATE_KEY: keys.privateKey, TURNSTILE_SECRET: 'shh',
    PER_VISITOR: { limit: async () => ({ success: visitor }) },
    EVERYONE: { limit: async () => ({ success: everyone }) },
  };
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, init });
    const reply = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
    if (url.includes('siteverify')) return reply(human);
    if (url.endsWith('/access_tokens')) return reply({ token: 'ghs_t' }, !fail);
    if (url.includes('/issues?')) return reply(recent);
    return reply({ html_url: 'https://github.com/o/r/issues/9' });
  };
  const send = (body, { origin = ORIGIN, method = 'POST' } = {}) =>
    handle(
      new Request('https://relay.test/', { method, headers: origin ? { Origin: origin } : {}, body: method === 'POST' ? JSON.stringify(body) : undefined }),
      env,
      { fetchFn, now: NOW },
    );
  return { calls, send };
}

const good = { kind: 'idea', title: 'Hi @someone #1', details: 'See @octocat ![x](https://x.test/p.png)', context: ['Window: 1×1'], token: 'tok' };

test('good feedback becomes a labelled issue', async () => {
  const { calls, send } = setup();
  const res = await send(good);
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { url: 'https://github.com/o/r/issues/9' });
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const token = JSON.parse(calls[1].init.body);
  assert.deepEqual(token, { repositories: ['r'], permissions: { issues: 'write' } });
  const issue = JSON.parse(calls.at(-1).init.body);
  assert.deepEqual(issue.labels, ['enhancement', 'anonymous']);
  assert.equal(issue.title, 'Hi @​someone #​1');
  assert.match(issue.body, /^_Sent anonymously.*\n\n```text\nSee @octocat !\[x\]\(https:\/\/x\.test\/p\.png\)\n\n---\n- Window: 1×1\n```$/s);
});

test('typed text cannot break out of its code block', () => {
  const body = issueBody({ details: '```\n@octocat\n````` x', context: [] });
  const fence = body.split('\n')[2].replace('text', '');
  assert.equal(fence, '``````');
  assert.ok(body.endsWith(`\n${fence}`));
});

test('long lines are wrapped and titles flattened', () => {
  const lines = issueBody({ details: 'word '.repeat(100), context: [] }).split('\n').slice(3, -1);
  assert.ok(lines.length > 4 && lines.every((line) => line.length <= 100));
  assert.equal(safeTitle('a\n\n b'), 'a b');
});

test('the app signs its token with its key', () => {
  const [head, claims, signature] = appJwt('Iv1.x', keys.privateKey, NOW).split('.');
  assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url')), { iat: NOW / 1000 - 60, exp: NOW / 1000 + 540, iss: 'Iv1.x' });
  assert.ok(createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(keys.publicKey, signature, 'base64url'));
});

test('other origins, bad input and failed checks never reach GitHub', async () => {
  const cases = [
    [{}, good, { origin: 'https://evil.test' }, 403],
    [{}, good, { origin: null }, 403],
    [{}, { ...good, kind: 'toString' }, {}, 400],
    [{}, { ...good, title: '' }, {}, 400],
    [{}, { ...good, token: undefined }, {}, 400],
    [{}, { ...good, details: 'x'.repeat(6001) }, {}, 400],
    [{}, { ...good, context: [{}] }, {}, 400],
    [{ visitor: false }, good, {}, 429],
    [{ everyone: false }, good, {}, 429],
    [{ human: { success: false } }, good, {}, 403],
    [{ human: { success: true, action: 'feedback', hostname: 'evil.test' } }, good, {}, 403],
    [{ human: { success: true, action: 'login', hostname: 'jgalego.github.io' } }, good, {}, 403],
  ];
  for (const [options, body, request, status] of cases) {
    const { calls, send } = setup(options);
    assert.equal((await send(body, request)).status, status, JSON.stringify([options, request, status]));
    assert.ok(!calls.some((c) => c.url.includes('api.github.com')));
  }
});

test('the daily cap counts only its own issues from the last day', async () => {
  const ours = (created_at) => ({ user: { type: 'Bot' }, body: '_Sent anonymously from the Schoolside feedback form, so there is no one to reply to._\n', created_at });
  const old = ours('2026-12-01T00:00:00Z');
  const theirs = { user: { type: 'User' }, body: 'x', created_at: '2026-12-03T11:00:00Z' };
  assert.equal((await setup({ recent: [ours('2026-12-03T11:00:00Z'), old, theirs] }).send(good)).status, 201);
  assert.equal((await setup({ recent: [ours('2026-12-03T11:00:00Z'), ours('2026-12-03T10:00:00Z')] }).send(good)).status, 429);
});

test('a preflight is answered, and a GitHub failure is not explained to the visitor', async () => {
  assert.equal((await setup().send(null, { method: 'OPTIONS' })).status, 204);
  const quiet = console.error;
  console.error = () => {};
  const res = await setup({ fail: true }).send(good);
  console.error = quiet;
  assert.equal(res.status, 502);
  assert.doesNotMatch((await res.json()).error, /HTTP/);
});
