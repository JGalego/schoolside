// Feedback becomes a GitHub issue, by one of two routes. A static site holds no credentials, so:
//   - anonymously, through the small relay in worker/ (once one is deployed and named in RELAY);
//   - or with the visitor's own account, on GitHub's "new issue" page filled in for them.
//
// worker/relay.mjs imports KINDS from here, so nothing in this file may touch the page on load.

export const REPO_URL = 'https://github.com/JGalego/schoolside';

// The anonymous route is offered only when both are filled in (see worker/README.md).
// The Turnstile site key is public by design; its secret lives in the relay.
export const RELAY = { url: 'https://schoolside-feedback.jgalego.workers.dev', siteKey: '0x4AAAAAAGdavIGjXs2_BvZP' };

const icon = (paths) => `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

// One entry per kind of feedback: its questions, what it says about where the visitor was
// (`about`), and how GitHub labels it. Each has a template in .github/ISSUE_TEMPLATE/, which is
// what labels an issue sent by account: `labels=` in the link is a 404 for most visitors.
export const KINDS = {
  bug: {
    name: 'Broken',
    template: 'bug.md',
    labels: ['bug'],
    about: ['school', 'page', 'browser', 'window'],
    icon: icon('<rect x="6.5" y="6.5" width="7" height="10" rx="3.5"/><path d="M8 6.8a2 2 0 0 1 4 0M10 10v6.3M6.5 9.5 4 8M6.5 12H3.5M6.8 14.5 4.5 16.5M13.5 9.5 16 8M13.5 12h3M13.2 14.5l2.3 2"/>'),
    fields: [
      { name: 'title', label: 'What is broken?', placeholder: 'e.g. The map stays blank', required: true, line: true },
      { name: 'did', label: 'What did you do?', placeholder: 'The steps that led to it' },
      { name: 'happened', label: 'What happened, and what did you expect?' },
    ],
  },
  data: {
    name: 'Wrong info',
    template: 'data.md',
    labels: ['bug'],
    about: ['school', 'page', 'ofsted'],
    icon: icon('<path d="M10 3 18 16.5H2L10 3Z"/><path d="M10 8.5v3.5M10 14.4v.1"/>'),
    titlePrefix: 'Wrong info: ',
    fields: [
      { name: 'title', label: 'Which school or place?', required: true, line: true, fromSchool: true },
      { name: 'shows', label: 'What does the site show?', required: true },
      { name: 'should', label: 'What should it show?' },
      { name: 'source', label: 'Official source', placeholder: 'A link helps us check', line: true },
    ],
  },
  idea: {
    name: 'Idea',
    template: 'idea.md',
    labels: ['enhancement'],
    about: ['school', 'page'],
    icon: icon('<path d="M7.5 13.2C6 12.2 5 10.6 5 8.8a5 5 0 0 1 10 0c0 1.8-1 3.4-2.5 4.4v1.3h-5v-1.3ZM8 17h4"/>'),
    fields: [
      { name: 'title', label: 'Your idea in a few words', required: true, line: true },
      { name: 'why', label: 'What would it help you do?' },
    ],
  },
  question: {
    name: 'Question',
    template: 'question.md',
    labels: ['question'],
    about: ['school', 'page', 'ofsted'],
    icon: icon('<circle cx="10" cy="10" r="7.5"/><path d="M7.8 7.8a2.2 2.2 0 1 1 3.2 2c-.7.4-1 .8-1 1.7M10 14v.1"/>'),
    fields: [
      { name: 'title', label: 'Your question', required: true, line: true },
      { name: 'more', label: 'Anything that would help answer it?' },
    ],
  },
  love: {
    name: 'Show love',
    template: 'love.md',
    labels: ['love'],
    about: [],
    icon: icon('<path d="M10 16.5S3 12.4 3 7.7A3.7 3.7 0 0 1 10 6a3.7 3.7 0 0 1 7 1.7c0 4.7-7 8.8-7 8.8Z"/>'),
    fields: [
      { name: 'message', label: 'What do you like?', placeholder: 'Did it help you find somewhere? Tell us', required: true },
    ],
  },
};

const MAX_TITLE = 120;
// GitHub refuses very long addresses (414); this leaves room to spare.
export const MAX_URL = 7000;
const CUT = '… (cut short: add the rest here)';

/** The issue's title and text from a kind's answers, and the first required one left empty. */
export function compose(kind, values) {
  const k = KINDS[kind] || KINDS.bug;
  const answer = (f) => String(values[f.name] ?? '').trim();
  const missing = k.fields.find((f) => f.required && !answer(f)) || null;
  const rest = k.fields.filter((f) => f.name !== 'title');
  const details = rest.length === 1
    ? answer(rest[0])
    : rest.filter(answer).map((f) => `### ${f.label}\n${answer(f)}`).join('\n\n');
  // A kind that asks for no title takes one from what was written.
  const own = String(values.title ?? '').trim();
  const title = own ? `${k.titlePrefix || ''}${own}` : `${k.name}: ${details.split('\n')[0]}`;
  const chars = Array.from(title);
  return { title: chars.length > MAX_TITLE ? `${chars.slice(0, MAX_TITLE - 1).join('')}…` : title, details, missing };
}

/**
 * What to say about where the visitor was, as far as this kind of feedback needs it. The address
 * is rebuilt from its parts so that a share link (which lists their schools) is never copied.
 */
export function contextLines(kind, { school, ofsted, page, userAgent, width, height } = {}) {
  const lines = {
    school: school && `School open: ${school.name} (URN ${school.urn})`,
    page: page && `Page: ${page.origin}${page.pathname}${school ? `#school-${school.urn}` : ''}`,
    ofsted: ofsted && `Ofsted data to: ${ofsted}`,
    browser: userAgent && `Browser: ${userAgent}`,
    window: width && height && `Window: ${width}×${height}`,
  };
  return (KINDS[kind] || KINDS.bug).about.map((key) => lines[key]).filter(Boolean);
}

function issueBody(details, context) {
  const about = context.length ? `\n\n---\n${context.map((line) => `- ${line}`).join('\n')}` : '';
  return `${details}${about}`.trim();
}

/** GitHub's new-issue page, filled in. Long details are cut so the link still opens. */
export function issueUrl({ kind, title, details = '', context = [] }) {
  const build = (text) => {
    const params = new URLSearchParams({
      template: (KINDS[kind] || KINDS.bug).template,
      title: title.trim(),
      body: issueBody(text, context),
    });
    return `${REPO_URL}/issues/new?${params}`;
  };
  const text = details.trim();
  const whole = build(text);
  if (whole.length <= MAX_URL) return whole;
  const chars = Array.from(text); // whole characters, so none is split in half
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (build(chars.slice(0, mid).join('') + CUT).length <= MAX_URL) low = mid;
    else high = mid - 1;
  }
  return build(chars.slice(0, low).join('') + CUT);
}

/** File it through the relay. Resolves to the new issue's address; throws something sayable. */
export async function sendAnonymously(url, payload, fetchFn = (...a) => fetch(...a)) {
  let res;
  try {
    res = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  } catch {
    throw new Error('Could not reach the feedback service. Try again, or use your GitHub account.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.url) throw new Error(body?.error || 'The feedback service could not send this. Try again later.');
  return body.url;
}

// --- the dialog ---------------------------------------------------------------------

let turnstileScript = null;
function loadTurnstile() {
  turnstileScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => {
      turnstileScript = null;
      script.remove();
      reject(new Error('blocked'));
    };
    document.head.append(script);
  });
  return turnstileScript;
}

const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
/** Change a button's words, leaving its icon alone. */
const relabel = (button, text) => (button.querySelector('span').textContent = text);

function fieldHtml(kind, f) {
  const hint = f.placeholder ? ` placeholder="${f.placeholder}"` : '';
  const control = f.line
    ? `<input type="text" name="${kind}-${f.name}" maxlength="${f.name === 'source' ? 300 : 100}" autocomplete="off"${hint}>`
    : `<textarea name="${kind}-${f.name}" rows="${f.required || kind === 'love' ? 4 : 3}" maxlength="1500"${hint}></textarea>`;
  return `<label><span>${f.label}${f.required ? '' : ' <span class="muted">(optional)</span>'}</span>${control}</label>`;
}

/**
 * Wire up the feedback dialog. `about` returns the facts contextLines picks from, asked afresh
 * each time; `onSent` is told the address of an issue filed anonymously.
 */
export function setupFeedback({ dialog, opener, about, onSent, relay = RELAY, open = (url) => window.open(url, '_blank', 'noopener') }) {
  const form = dialog.querySelector('form');
  const find = (id) => dialog.querySelector(`#${id}`);
  const anonymous = Boolean(relay.url && relay.siteKey);
  const entries = Object.entries(KINDS);

  find('fb-kinds').insertAdjacentHTML('beforeend', entries
    .map(([key, k], i) => `<label class="fb-kind" data-kind="${key}"><input type="radio" name="kind" value="${key}" ${i ? '' : 'checked'}>${k.icon}<span>${k.name}</span></label>`)
    .join(''));
  find('fb-fields').innerHTML = entries
    .map(([key, k]) => `<div class="fb-set" data-kind="${key}" hidden>${k.fields.map((f) => fieldHtml(key, f)).join('')}</div>`)
    .join('');

  const kind = () => form.elements.kind.value;
  const control = (name) => form.elements[`${kind()}-${name}`];
  let facts = {};
  let lines = [];
  let filledSchool = ''; // the school name put in for the visitor, so theirs is never overwritten
  let token = '';
  let widget = null;
  let sending = false;

  const error = (message = '') => {
    find('fb-error').textContent = message;
    find('fb-error').hidden = !message;
  };

  /** Show the questions and attached facts for the kind that is picked. */
  function show() {
    dialog.querySelectorAll('.fb-set').forEach((set) => (set.hidden = set.dataset.kind !== kind()));
    for (const f of KINDS[kind()].fields) {
      const input = control(f.name);
      input.setCustomValidity('');
      if (f.fromSchool && (!input.value || input.value === filledSchool)) {
        input.value = filledSchool = facts.school?.name || '';
      }
    }
    lines = contextLines(kind(), facts);
    find('fb-context').replaceChildren(...lines.map((line) => el('li', { textContent: line })));
    find('fb-about').hidden = !lines.length;
    error();
  }

  /** The issue as written, or null after pointing at what is missing. */
  function written() {
    const values = Object.fromEntries(KINDS[kind()].fields.map((f) => [f.name, control(f.name).value]));
    const { title, details, missing } = compose(kind(), values);
    if (missing) {
      const input = control(missing.name);
      input.setCustomValidity('Please fill this in.');
      input.reportValidity();
      return null;
    }
    return { kind: kind(), title, details, context: form.elements.attach.checked ? lines : [] };
  }

  async function check() {
    if (!anonymous) return;
    try {
      const turnstile = await loadTurnstile();
      if (widget != null) return;
      widget = turnstile.render(find('fb-check'), {
        sitekey: relay.siteKey,
        action: 'feedback',
        size: form.clientWidth < 336 ? 'compact' : 'flexible', // flexible needs 300px inside the padding
        callback: (value) => ((token = value), error()),
        'expired-callback': () => (token = ''),
        'error-callback': () => (token = ''),
      });
    } catch {
      error('The anti-spam check could not load, so this cannot be sent anonymously. A content blocker may be stopping it.');
    }
  }

  function freshCheck() {
    token = '';
    if (widget != null) window.turnstile.reset(widget);
  }

  async function submit() {
    const issue = written();
    if (!issue || sending) return;
    if (!token) {
      error('Waiting for the anti-spam check above. Send again once it has passed.');
      check();
      return;
    }
    sending = true;
    const button = find('fb-send');
    button.disabled = true;
    relabel(button, 'Sending…');
    error();
    try {
      const url = await sendAnonymously(relay.url, { ...issue, token });
      for (const f of KINDS[issue.kind].fields) form.elements[`${issue.kind}-${f.name}`].value = '';
      dialog.close();
      onSent?.(url);
    } catch (e) {
      error(e.message);
    } finally {
      sending = false;
      button.disabled = false;
      relabel(button, 'Send anonymously');
      freshCheck(); // a token works once
    }
  }

  function byAccount() {
    const issue = written();
    if (!issue) return;
    open(issueUrl(issue));
    dialog.close();
  }

  find('fb-intro-anon').hidden = !anonymous;
  find('fb-intro-account').hidden = anonymous;
  find('fb-send').hidden = !anonymous;
  relabel(find('fb-github'), anonymous ? 'Use my GitHub account' : 'Continue on GitHub');
  find('fb-github').classList.toggle('primary', !anonymous);
  document.querySelectorAll('[data-relay-note]').forEach((note) => (note.hidden = !anonymous));

  opener.addEventListener('click', () => {
    facts = about();
    show();
    dialog.showModal();
    control(KINDS[kind()].fields[0].name).focus();
    check();
  });
  form.addEventListener('change', (e) => e.target.name === 'kind' && show());
  form.addEventListener('input', (e) => e.target.setCustomValidity?.(''));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (anonymous) submit();
    else byAccount();
  });
  find('fb-github').addEventListener('click', byAccount);
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  // A click on the backdrop lands on the dialog itself; one inside lands on its contents.
  dialog.addEventListener('pointerdown', (e) => {
    if (e.target === dialog) dialog.close();
  });
}
