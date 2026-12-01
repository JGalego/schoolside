// Match free-text school names (as people actually type them) to the school register.
// A port of the matcher the Python version used, minus rapidfuzz: the string similarity
// it needs (Indel ratio and partial ratio) is small enough to write out here.

const POSTCODE_RE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;
const OUTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?$/i;
const URN_RE = /(?:\burn\s*:?\s*)?\b(\d{6})\b/i;

// Applied in order to lower-cased, punctuation-free text.
const PHRASES = [
  [/\bchurch of england\b/g, 'ce'],
  [/\bc of e\b/g, 'ce'],
  [/\bcofe\b/g, 'ce'],
  [/\bc e\b/g, 'ce'],
  [/\broman catholic\b/g, 'rc'],
  [/\br c\b/g, 'rc'],
  [/\bsaint\b/g, 'st'],
  [/\bjunior mixed (?:and )?infants?\b/g, 'jmi'],
  [/\bprim\b/g, 'primary'],
  [/\bsec\b/g, 'secondary'],
  [/\bacad\b/g, 'academy'],
  [/\bsch\b/g, 'school'],
];
const STOPWORDS = new Set(['the', 'school', 'and', 'of']);

// Scores are 0-100. A line is added automatically only when its best match is
// strong and clearly ahead of the next one.
export const AUTO_ADD_SCORE = 85;
export const AUTO_ADD_MARGIN = 5;
export const CANDIDATE_SCORE = 55;

const words = (text) => text.split(/\s+/).filter(Boolean);

export function normalise(text) {
  let s = String(text)
    .normalize('NFKD')
    .replace(/[^\x00-\x7f]/g, '')
    .toLowerCase();
  s = s.replace(/&/g, ' and ').replace(/['`]/g, '').replace(/[^a-z0-9]+/g, ' ');
  for (const [pattern, repl] of PHRASES) s = s.replace(pattern, repl);
  return words(s)
    .filter((t) => !STOPWORDS.has(t))
    .join(' ');
}

// --- string similarity (what rapidfuzz's fuzz.ratio / fuzz.partial_ratio do) --------

let bufA = new Uint16Array(256);
let bufB = new Uint16Array(256);

function lcsLength(a, b) {
  if (!a.length || !b.length) return 0;
  if (b.length + 1 > bufA.length) {
    bufA = new Uint16Array(b.length + 1);
    bufB = new Uint16Array(b.length + 1);
  }
  let prev = bufA;
  let cur = bufB;
  prev.fill(0, 0, b.length + 1);
  cur.fill(0, 0, b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      cur[j] = ca === b.charCodeAt(j - 1) ? prev[j - 1] + 1 : prev[j] > cur[j - 1] ? prev[j] : cur[j - 1];
    }
    const t = prev;
    prev = cur;
    cur = t;
  }
  return prev[b.length];
}

/** Normalised Indel similarity, 0-100: 100 * 2 * LCS / (len a + len b). */
export function ratio(a, b) {
  const total = a.length + b.length;
  if (!total) return 100;
  return (200 * lcsLength(a, b)) / total;
}

/** Best `ratio` of the shorter string against any equally long slice of the longer one. */
export function partialRatio(a, b) {
  if (!a.length || !b.length) return a.length === b.length ? 100 : 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const n = short.length;
  let best = 0;
  // Slices that run off either end are included, as rapidfuzz does.
  for (let start = -(n - 1); start < long.length; start++) {
    const window = long.slice(Math.max(0, start), Math.min(long.length, start + n));
    best = Math.max(best, ratio(short, window));
    if (best === 100) break;
  }
  return best;
}

// --- parsing a typed line --------------------------------------------------------

/** Split a line like "St Mary's CofE Primary, Hampstead (NW3 6PG)" into its parts. */
export function parseQuery(line) {
  const raw = String(line).trim();
  let text = raw.replace(/^\s*(?:[-*•·]+|\d{1,3}[.)])\s+/, ''); // bullets / numbering

  let urn = null;
  let m = URN_RE.exec(text);
  if (m) {
    urn = Number(m[1]);
    text = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).trim();
  }

  let postcode = null;
  m = POSTCODE_RE.exec(text);
  if (m) {
    postcode = `${m[1]} ${m[2]}`.toUpperCase();
    text = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).trim();
  }

  const parts = text
    .split(/[,;|()[\]\t]| - /)
    .map((p) => p.trim())
    .filter(Boolean);
  let name = parts.length ? parts[0] : '';
  let hints = parts.slice(1);

  const ws = name.split(/\s+/).filter(Boolean);
  const last = ws[ws.length - 1];
  if (ws.length > 1 && OUTCODE_RE.test(last) && /\d/.test(last)) {
    hints.push(last);
    name = ws.slice(0, -1).join(' ');
  }

  let outcode = postcode ? postcode.split(' ')[0] : null;
  const remaining = [];
  for (const h of hints) {
    if (OUTCODE_RE.test(h)) outcode = outcode || h.toUpperCase();
    else remaining.push(h);
  }
  return { raw, name, hints: remaining, postcode, outcode, urn };
}

// --- scoring ------------------------------------------------------------------------

// Words that say little about which school is meant; missing ones cost less.
const GENERIC = new Set([
  'primary', 'secondary', 'school', 'academy', 'college', 'infant', 'infants', 'junior', 'juniors',
  'nursery', 'ce', 'rc', 'church', 'catholic', 'community', 'high', 'grammar', 'girls', 'boys',
  'prep', 'preparatory', 'free', 'upper', 'lower', 'sixth', 'form', 'centre', 'voluntary', 'aided',
  'foundation', 'jmi', 'mixed', 'st', 'london', 'trust',
]);

const weight = (token) => (GENERIC.has(token) ? 0.3 : 1.0);

function tokenSim(a, b) {
  if (a === b) return 100;
  if (a.length >= 3 && b.startsWith(a)) return 95; // typing a prefix: "hamp" -> "hampstead"
  return ratio(a, b);
}

/** `tokenSim` that remembers answers: school names share most of their words. */
function memoSim(memo) {
  return (a, b) => {
    const key = `${a}\0${b}`;
    let v = memo.get(key);
    if (v === undefined) memo.set(key, (v = tokenSim(a, b)));
    return v;
  };
}

function coverage(src, dst, sim) {
  let total = 0;
  let got = 0;
  for (const t of src) {
    const w = weight(t);
    total += w;
    let best = 0;
    for (const d of dst) best = Math.max(best, sim(t, d));
    got += w * best;
  }
  return total ? got / total : 0;
}

/** The word-by-word part of `nameScore`: worth up to 90 of its 100 points. */
function wordScore(q, c, sim) {
  return 0.7 * coverage(q, c, sim) + 0.2 * coverage(c, q, sim);
}

/**
 * How well a typed name fits a school name (both normalised), 0-100.
 *
 * Asymmetric on purpose: words the user typed must be in the name, while words the
 * user left out ("Church of England Primary School") cost much less.
 */
export function nameScore(query, choice) {
  const q = words(query);
  const c = words(choice);
  if (!q.length || !c.length) return 0;
  return wordScore(q, c, tokenSim) + 0.1 * ratio(query, choice);
}

/** Acronyms people use for schools, e.g. "James Allen's Girls' School" -> "jags". */
export function initials(name) {
  const ws = words(name.toLowerCase().replace(/['`’]/g, '').replace(/[^a-z ]/g, ''));
  const variants = new Set();
  for (const drop of [[], ['the'], ['school'], ['the', 'school'], ['the', 'of', 'and']]) {
    const letters = ws
      .filter((w) => !drop.includes(w))
      .map((w) => w[0])
      .join('');
    if (letters.length >= 3) variants.add(letters);
  }
  return variants;
}

const byScoreThenName = (names) => (a, b) => {
  if (b.score !== a.score) return b.score - a.score;
  const x = names[a.idx];
  const y = names[b.idx];
  return x < y ? -1 : x > y ? 1 : 0;
};

export class SchoolMatcher {
  constructor(schools) {
    this.urns = [];
    this.names = [];
    this.tokens = [];
    this.vocab = []; // every distinct word in the school names
    this.vocabId = new Map();
    this.profiles = new Map();
    this.context = [];
    this.postcodes = [];
    this.byUrn = new Map();
    this.acronyms = new Map();
    for (const s of schools) {
      const idx = this.urns.length;
      this.byUrn.set(s.urn, idx);
      this.urns.push(s.urn);
      this.names.push(normalise(s.name));
      this.tokens.push(words(this.names[idx]).map((w) => this.#intern(w)));
      for (const a of initials(s.name)) {
        if (!this.acronyms.has(a)) this.acronyms.set(a, []);
        this.acronyms.get(a).push(idx);
      }
      const ctx = [s.la, s.town, s.locality, s.address3, s.street, s.ward].filter(Boolean);
      this.context.push(normalise(ctx.join(' ')));
      this.postcodes.push((s.postcode || '').toUpperCase());
    }
  }

  /** Best matches for typed text, as `{ urn, score }`, highest first. */
  search(text, limit = 10) {
    const q = parseQuery(text);
    if (q.urn !== null && this.byUrn.has(q.urn)) return [{ urn: q.urn, score: 100 }];

    const qname = normalise(q.name);
    if (!qname) {
      return q.postcode || q.outcode ? this.#byPostcode(q, limit) : [];
    }

    const acronym = qname.replace(/ /g, '');
    const acronymHits = new Set(this.acronyms.get(acronym) || []);
    const hints = q.hints.map(normalise).filter(Boolean);
    // A trailing hint may really be part of the name ("Grey Coat Hospital, Westminster").
    const whole = hints.length ? normalise([q.name, ...q.hints].join(' ')) : null;

    // Every variant of what was typed; the best-fitting one counts.
    const variants = [qname, ...(whole ? [whole] : [])].map((text) => {
      const tokens = words(text);
      return { text, tokens, profiles: tokens.map((t) => this.#profile(t)), weightSum: tokens.reduce((n, t) => n + weight(t), 0) };
    });

    // Pass 1, for every school: the word-by-word score (cheap lookups) plus the hint bonus.
    // The remaining 10 points (a comparison of the whole strings) can add at most 10.
    const candidates = [];
    for (let idx = 0; idx < this.names.length; idx++) {
      let words90 = 0;
      for (const v of variants) words90 = Math.max(words90, this.#wordScore(v, this.tokens[idx]));
      const bonus = this.#hintBonus(q, hints, idx);
      const floor = acronymHits.has(idx) ? 95 : 0;
      candidates.push({ idx, words90, bonus, floor, upper: Math.max(words90 + 10, floor) + bonus });
    }
    candidates.sort((a, b) => b.upper - a.upper);

    // Pass 2: exact scores, best-first, stopping once nobody left can reach the top `limit`.
    const results = [];
    let cutoff = -Infinity; // the lowest score currently in the top `limit`
    for (const cand of candidates) {
      if (results.length >= limit && cand.upper < cutoff) break;
      const name = this.names[cand.idx];
      let score = 0;
      for (const v of variants) {
        score = Math.max(score, this.#wordScore(v, this.tokens[cand.idx]) + 0.1 * ratio(v.text, name));
      }
      score = Math.max(score, cand.floor) + cand.bonus;
      results.push({ idx: cand.idx, score: Math.round(score * 10) / 10 });
      if (results.length >= limit) {
        results.sort(byScoreThenName(this.names));
        results.length = limit;
        cutoff = results[limit - 1].score;
      }
    }
    results.sort(byScoreThenName(this.names));
    return results.slice(0, limit).map(({ idx, score }) => ({ urn: this.urns[idx], score }));
  }

  #intern(word) {
    let id = this.vocabId.get(word);
    if (id === undefined) {
      id = this.vocab.length;
      this.vocab.push(word);
      this.vocabId.set(word, id);
    }
    return id;
  }

  /** How a typed word compares with every word in the register, in both directions. */
  #profile(token) {
    let p = this.profiles.get(token);
    if (!p) {
      const fwd = new Float32Array(this.vocab.length);
      const rev = new Float32Array(this.vocab.length);
      for (let i = 0; i < this.vocab.length; i++) {
        fwd[i] = tokenSim(token, this.vocab[i]);
        rev[i] = tokenSim(this.vocab[i], token);
      }
      if (this.profiles.size > 300) this.profiles.clear();
      this.profiles.set(token, (p = { fwd, rev, weight: weight(token) }));
    }
    return p;
  }

  /** `wordScore` for a typed variant against a school's words, from the precomputed profiles. */
  #wordScore(variant, ids) {
    if (!variant.profiles.length || !ids.length) return 0;
    let got = 0;
    for (const p of variant.profiles) {
      let best = 0;
      for (const id of ids) if (p.fwd[id] > best) best = p.fwd[id];
      got += p.weight * best;
    }
    let total = 0;
    let got2 = 0;
    for (const id of ids) {
      const w = weight(this.vocab[id]);
      let best = 0;
      for (const p of variant.profiles) if (p.rev[id] > best) best = p.rev[id];
      total += w;
      got2 += w * best;
    }
    return 0.7 * (got / variant.weightSum) + 0.2 * (got2 / total);
  }

  #hintBonus(q, hints, idx) {
    let bonus = 0;
    const pc = this.postcodes[idx];
    if (q.postcode && pc === q.postcode) bonus += 20;
    else if (q.outcode && pc.split(' ')[0] === q.outcode) bonus += 10;
    const context = this.context[idx];
    if (hints.length && context && hints.some((h) => partialRatio(h, context) >= 90)) bonus += 10;
    return bonus;
  }

  #byPostcode(q, limit) {
    const out = [];
    this.postcodes.forEach((pc, idx) => {
      if (q.postcode && pc === q.postcode) out.push({ urn: this.urns[idx], score: 90 });
      else if (q.outcode && pc.split(' ')[0] === q.outcode) out.push({ urn: this.urns[idx], score: 70 });
    });
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit);
  }

  /** Decide what to do with one pasted line: ['matched' | 'ambiguous' | 'not_found', candidates]. */
  resolve(line) {
    const matches = this.search(line, 6);
    if (!matches.length) return ['not_found', []];
    const best = matches[0];
    const runnerUp = matches.length > 1 ? matches[1].score : 0;
    if (best.score >= AUTO_ADD_SCORE && best.score - runnerUp >= AUTO_ADD_MARGIN) return ['matched', [best]];
    const good = matches.filter((m) => m.score >= CANDIDATE_SCORE);
    if (good.length) return ['ambiguous', good.slice(0, 5)];
    return ['not_found', matches.slice(0, 3)];
  }
}
