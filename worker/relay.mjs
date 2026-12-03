// The site's Cloudflare Worker. Requests under /tfl/ are journeys (tfl.mjs); the rest is this:
// files anonymous feedback as a GitHub issue, on behalf of a GitHub App that can do nothing else
// than write issues on this one repository. A Cloudflare Worker; setup is in README.md.
//
// Anyone on the internet can call this, so: only the site's own origin, a Turnstile check,
// rate limits, a daily cap, size limits, and text that cannot mention, link or embed anything.

import { Buffer } from 'node:buffer';
import { createPrivateKey, sign } from 'node:crypto';

import { KINDS } from '../web/feedback.js';
import { PREFIX as TFL_PREFIX, handleTfl } from './tfl.mjs';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const GITHUB = 'https://api.github.com';
const MARKER = '_Sent anonymously from the Schoolside feedback form, so there is no one to reply to._';
const LIMITS = { body: 24_000, title: 120, details: 6000, lines: 8, line: 400, token: 2048 };
const WRAP = 100;

class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// --- reading the request --------------------------------------------------------------

const text = (value, max) => (typeof value === 'string' && value.length <= max ? value.replace(/\r\n?/g, '\n').trim() : null);

export function readIssue(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Refusal(400, 'That was not readable.');
  }
  const kind = Object.hasOwn(KINDS, data?.kind) ? data.kind : null;
  const title = text(data?.title, LIMITS.title * 2);
  const details = text(data?.details ?? '', LIMITS.details);
  const context = Array.isArray(data?.context) && data.context.length <= LIMITS.lines
    ? data.context.map((line) => text(line, LIMITS.line))
    : null;
  const token = text(data?.token, LIMITS.token);
  if (!kind || !title || details === null || !context || context.includes(null) || !token) {
    throw new Refusal(400, 'Something is missing or too long.');
  }
  return { kind, title, details, context, token };
}

// --- writing the issue ----------------------------------------------------------------

/** Break long lines, since a code block does not wrap them. */
function wrap(line) {
  const out = [];
  let rest = line;
  while (rest.length > WRAP) {
    const space = rest.lastIndexOf(' ', WRAP);
    const at = space > 0 ? space : WRAP;
    out.push(rest.slice(0, at));
    rest = rest.slice(space > 0 ? at + 1 : at);
  }
  return [...out, rest].join('\n');
}

/**
 * Everything a stranger typed goes inside a code block, where GitHub notifies no one, links
 * nothing and loads no images. The fence is longer than any run of backticks inside it.
 */
export function issueBody({ details, context }) {
  const inside = [details, context.length ? `---\n${context.map((line) => `- ${line.replaceAll('\n', ' ')}`).join('\n')}` : '']
    .filter(Boolean)
    .join('\n\n')
    .split('\n')
    .map(wrap)
    .join('\n');
  const longest = Math.max(2, ...(inside.match(/`+/g) || []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${MARKER}\n\n${fence}text\n${inside}\n${fence}`;
}

/** A title is plain text, but break "@name" and "#1" anyway. */
export const safeTitle = (title) =>
  Array.from(title.replace(/\s+/g, ' ').replace(/([@#])/g, '$1​')).slice(0, LIMITS.title).join('');

// --- the services -----------------------------------------------------------------------

async function checkHuman(env, token, ip, fetchFn) {
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  if (ip) form.set('remoteip', ip);
  const res = await fetchFn(SITEVERIFY, { method: 'POST', body: form });
  const result = await res.json();
  if (!result.success || result.action !== 'feedback' || result.hostname !== new URL(env.ALLOWED_ORIGIN).hostname) {
    throw new Refusal(403, 'The anti-spam check did not pass. Please try again.');
  }
}

/** The short-lived token that proves to GitHub which App is asking. */
export function appJwt(clientId, privateKey, now = Date.now()) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const seconds = Math.floor(now / 1000);
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat: seconds - 60, exp: seconds + 540, iss: clientId })}`;
  return `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), createPrivateKey(privateKey)).toString('base64url')}`;
}

async function github(fetchFn, path, token, body) {
  const res = await fetchFn(`${GITHUB}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2026-03-10',
      'User-Agent': 'schoolside-feedback',
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status} to ${path.split('?')[0]}`);
  return res.json();
}

async function fileIssue(env, issue, fetchFn, now) {
  const [owner, repo] = env.REPO.split('/');
  const { token } = await github(
    fetchFn,
    `/app/installations/${env.GITHUB_INSTALLATION_ID}/access_tokens`,
    appJwt(env.GITHUB_CLIENT_ID, env.GITHUB_PRIVATE_KEY, now),
    { repositories: [repo], permissions: { issues: 'write' } },
  );
  const dayAgo = now - 86_400_000;
  const recent = await github(fetchFn, `/repos/${owner}/${repo}/issues?state=all&per_page=100&since=${new Date(dayAgo).toISOString()}`, token);
  const today = recent.filter((i) => i.user?.type === 'Bot' && i.body?.startsWith(MARKER) && Date.parse(i.created_at) > dayAgo);
  if (today.length >= Number(env.DAILY_LIMIT)) {
    throw new Refusal(429, 'Anonymous feedback is full for today. Try tomorrow, or use your GitHub account.');
  }
  const created = await github(fetchFn, `/repos/${owner}/${repo}/issues`, token, {
    title: safeTitle(issue.title),
    body: issueBody(issue),
    labels: [...KINDS[issue.kind].labels, 'anonymous'],
  });
  return created.html_url;
}

// --- the handler ------------------------------------------------------------------------

export async function handle(request, env, { fetchFn = (...a) => fetch(...a), now = Date.now() } = {}) {
  const origin = request.headers.get('Origin');
  const cors = origin === env.ALLOWED_ORIGIN
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
    : {};
  const answer = (status, body) => new Response(body && JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  try {
    if (origin !== env.ALLOWED_ORIGIN) throw new Refusal(403, 'Not from here.');
    if (request.method === 'OPTIONS') return answer(204);
    if (request.method !== 'POST') throw new Refusal(405, 'Only POST.');
    if (Number(request.headers.get('Content-Length')) > LIMITS.body) throw new Refusal(413, 'Too long.');
    const raw = await request.text();
    if (raw.length > LIMITS.body) throw new Refusal(413, 'Too long.');
    const issue = readIssue(raw);
    const ip = request.headers.get('CF-Connecting-IP') || '';
    if (!(await env.PER_VISITOR.limit({ key: ip })).success) throw new Refusal(429, 'That is a lot of feedback. Wait a minute.');
    await checkHuman(env, issue.token, ip, fetchFn);
    if (!(await env.EVERYONE.limit({ key: 'all' })).success) throw new Refusal(429, 'Busy just now. Wait a minute.');
    return answer(201, { url: await fileIssue(env, issue, fetchFn, now) });
  } catch (e) {
    if (e instanceof Refusal) return answer(e.status, { error: e.message });
    console.error(e.message); // ours to see in the logs, not the visitor's
    return answer(502, { error: 'Your feedback could not be filed just now. Try again later.' });
  }
}

export default {
  fetch: (request, env) => (new URL(request.url).pathname.startsWith(TFL_PREFIX) ? handleTfl(request, env) : handle(request, env)),
};
