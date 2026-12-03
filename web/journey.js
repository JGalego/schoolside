// Planning home -> school -> work with TfL's journey planner, asked from the browser.
//
// The trip is two journeys: to the school, arriving by the time it starts, then on to work,
// leaving once the child has been dropped off. For each, the planner is asked several ways
// (quickest, fewest changes, least walking, bus only, on foot) and the answers are pooled.

import { UpstreamError } from './homes.js';

export const TFL_API = 'https://api.tfl.gov.uk';
// The address of the Worker that adds the site's TfL key to journey requests (see
// worker/README.md). If it is empty, or the Worker fails or refuses (as it does for any other
// site, and for a copy served on your own machine), journeys are asked of TfL directly.
export const TFL_RELAY = 'https://schoolside-feedback.jgalego.workers.dev';
// The two statements TfL's licence asks for, to go wherever its data is passed on, as in print.
export const TFL_CREDIT = 'Powered by TfL Open Data. Contains OS data © Crown copyright and database rights 2016 and Geomni UK Map data © and database rights 2019.';
const RAIL = ['tube', 'dlr', 'overground', 'elizabeth-line', 'tram'];
export const PREFERENCES = {
  fastest: { label: 'Best times', tfl: 'leasttime' },
  changes: { label: 'Fewest changes', tfl: 'leastinterchange' },
  walking: { label: 'Least walking', tfl: 'leastwalking' },
};
// "Fewest changes" and "least walking" are only worth it up to this many minutes slower.
const TOLERANCE_MIN = 20;
const MAX_OPTIONS = 5;
// TfL limits requests made without a key to about 50 a minute.
const PER_MINUTE = 45;
// Through the relay, which has a key, the limit is the one the relay sets for each visitor.
const PER_MINUTE_RELAYED = 180;
const PARALLEL = 4;

// --- times --------------------------------------------------------------------------

/** The next Monday-to-Friday after `now`, as YYYY-MM-DD in London. */
export function nextWeekday(now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const day = new Date(`${today}T12:00:00Z`);
  do day.setUTCDate(day.getUTCDate() + 1);
  while (day.getUTCDay() === 0 || day.getUTCDay() === 6);
  return day.toISOString().slice(0, 10);
}

// TfL's times are London wall-clock with no zone; treating them all as UTC keeps differences right.
const stamp = (local) => Date.parse(`${local.slice(0, 19)}Z`);
export const minutesBetween = (a, b) => Math.round((stamp(b) - stamp(a)) / 60_000);
export const clock = (local) => local.slice(11, 16);

export function addMinutes(date, time, minutes) {
  const iso = new Date(stamp(`${date}T${time}:00`) + minutes * 60_000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

// --- requests ---------------------------------------------------------------------

export function modesFor({ bus = true, rail = true, nationalRail = false } = {}) {
  return ['walking', ...(bus ? ['bus'] : []), ...(rail ? RAIL : []), ...(nationalRail ? ['national-rail'] : [])];
}

export function journeyUrl(from, to, when, modes, preference) {
  const point = (p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
  const params = new URLSearchParams({
    date: when.date.replaceAll('-', ''),
    time: when.time.replace(':', ''),
    timeIs: when.timeIs,
    mode: modes.join(','),
  });
  if (preference) params.set('journeyPreference', preference);
  return `${TFL_API}/Journey/JourneyResults/${point(from)}/to/${point(to)}?${params}`;
}

/** The different ways of asking for one journey. */
export function variants(settings) {
  const modes = modesFor(settings);
  if (modes.length === 1) return [{ modes }];
  const list = Object.values(PREFERENCES).map((p) => ({ modes, preference: p.tfl }));
  if (modes.includes('bus') && modes.length > 2) list.push({ modes: ['walking', 'bus'] });
  list.push({ modes: ['walking'] });
  return list;
}

/** Fetches journeys, remembering answers and staying inside TfL's limit. */
export class JourneyClient {
  constructor({ fetchFn = (...a) => fetch(...a), now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), relay = '' } = {}) {
    this.relay = relay.replace(/\/$/, ''); // emptied if it fails, for the rest of the visit
    this.fetchFn = fetchFn;
    this.now = now;
    this.sleep = sleep;
    this.cache = new Map();
    this.sent = []; // when recent requests went out
    this.active = 0;
    this.queue = [];
    this.onWait = null; // told how many seconds a request is being held back
  }

  /** The journeys TfL offers for a URL; empty when it finds none. */
  get(url) {
    let hit = this.cache.get(url);
    if (!hit) {
      hit = this.#limited(() => this.#fetch(url));
      this.cache.set(url, hit);
      hit.catch(() => this.cache.delete(url));
    }
    return hit;
  }

  async #limited(task) {
    if (this.active >= PARALLEL) await new Promise((resume) => this.queue.push(resume));
    else this.active++;
    try {
      for (;;) {
        const t = this.now();
        this.sent = this.sent.filter((s) => t - s < 60_000);
        if (this.sent.length < (this.relay ? PER_MINUTE_RELAYED : PER_MINUTE)) break;
        const wait = 60_000 - (t - this.sent[0]);
        this.onWait?.(Math.ceil(wait / 1000));
        await this.sleep(wait);
      }
      this.sent.push(this.now());
      return await task();
    } finally {
      const next = this.queue.shift();
      if (next) next(); // hand the slot straight on
      else this.active--;
    }
  }

  /** The relay's answer, or null if there is no relay or it did not do its job. */
  async #relayed(url) {
    if (!this.relay) return null;
    try {
      const res = await this.fetchFn(url.replace(TFL_API, `${this.relay}/tfl`));
      if (res.ok || res.status === 404) return res;
    } catch {
      /* unreachable: ask TfL ourselves */
    }
    this.relay = '';
    return null;
  }

  async #fetch(url) {
    let res;
    try {
      res = (await this.#relayed(url)) || (await this.fetchFn(url));
    } catch {
      throw new UpstreamError("Could not reach TfL's journey planner");
    }
    if (res.status === 404) return []; // "No journey found for your inputs"
    if (res.status === 429 || res.status === 420) throw new UpstreamError('TfL is limiting requests. Wait a minute and try again.');
    if (!res.ok) throw new UpstreamError(`TfL's journey planner answered HTTP ${res.status}`);
    return parseJourneys(await res.json());
  }
}

// --- reading the answers ------------------------------------------------------------

function parsePath(text) {
  try {
    return JSON.parse(text).filter((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]));
  } catch {
    return [];
  }
}

export function parseJourneys(body) {
  return (body?.journeys || []).map((j) => {
    const legs = j.legs.map((l) => ({
      mode: l.mode.id,
      line: l.routeOptions?.[0]?.lineIdentifier?.id || null,
      route: l.routeOptions?.[0]?.name || null,
      summary: l.instruction?.summary || l.mode.name || l.mode.id,
      minutes: l.duration,
      path: parsePath(l.path?.lineString),
    }));
    const transit = legs.filter((l) => l.mode !== 'walking');
    return {
      depart: j.startDateTime,
      arrive: j.arrivalDateTime,
      minutes: j.duration,
      fare: j.fare?.totalCost ?? null, // adult fare in pence
      legs,
      walkMinutes: legs.filter((l) => l.mode === 'walking').reduce((n, l) => n + l.minutes, 0),
      changes: Math.max(0, transit.length - 1),
      signature: transit.map((l) => `${l.mode}:${l.line}`).join('>') || 'walk',
    };
  });
}

// --- choosing -----------------------------------------------------------------------

/**
 * How many minutes of the morning a journey takes up: for "arrive by", how long before that
 * time you must set off; for "leave at", how long after it you get there. Waiting counts.
 */
export function cost(option, when) {
  const target = `${when.date}T${when.time}:00`;
  return when.timeIs === 'Arriving' ? minutesBetween(option.depart, target) : minutesBetween(target, option.arrive);
}

const byCost = (when) => (a, b) => cost(a, when) - cost(b, when) || a.minutes - b.minutes || a.changes - b.changes;

/** The best of `options` for a preference ('fastest', 'changes' or 'walking'). */
export function best(options, preference, when) {
  const sorted = [...options].sort(byCost(when));
  if (!sorted.length || preference === 'fastest') return sorted[0] || null;
  const limit = cost(sorted[0], when) + TOLERANCE_MIN;
  const key = preference === 'changes' ? 'changes' : 'walkMinutes';
  return sorted.filter((o) => cost(o, when) <= limit).sort((a, b) => a[key] - b[key] || byCost(when)(a, b))[0];
}

/**
 * Pool the answers for one journey: one option per distinct route, tagged with what it is
 * best at, the tagged ones first in line for the few places on show. Quickest first.
 */
export function chooseOptions(found, when, max = MAX_OPTIONS) {
  const unique = new Map();
  for (const o of [...found].sort(byCost(when))) if (!unique.has(o.signature)) unique.set(o.signature, o);
  const all = [...unique.values()];
  const tags = new Map(all.map((o) => [o, []]));
  const tag = (o, text) => o && tags.get(o).push(text);
  // "Best times" is judged against the clock, not by time aboard, so the tag says which end.
  tag(best(all, 'fastest', when), when.timeIs === 'Arriving' ? 'Leave latest' : 'Arrive first');
  for (const key of ['changes', 'walking']) tag(best(all, key, when), PREFERENCES[key].label);
  tag(all.find((o) => o.signature !== 'walk' && o.legs.every((l) => l.mode === 'walking' || l.mode === 'bus')), 'Bus only');
  tag(all.find((o) => o.signature === 'walk'), 'On foot');
  const shown = [...all.filter((o) => tags.get(o).length), ...all.filter((o) => !tags.get(o).length)].slice(0, max);
  return shown.sort(byCost(when)).map((o) => ({ ...o, tags: tags.get(o) }));
}

/** The two halves of the morning. `settings`: { date, time, dropMinutes, ...modes }. */
export function timings({ date, time, dropMinutes = 5 }) {
  return {
    toSchool: { date, time, timeIs: 'Arriving' },
    toWork: { ...addMinutes(date, time, dropMinutes), timeIs: 'Departing' },
  };
}

/** Join a journey to school with one on to work. */
export function trip(toSchool, toWork) {
  const fares = [toSchool.fare, toWork.fare].filter((f) => f != null);
  return {
    leave: toSchool.depart,
    atSchool: toSchool.arrive,
    atWork: toWork.arrive,
    minutes: minutesBetween(toSchool.depart, toWork.arrive),
    walkMinutes: toSchool.walkMinutes + toWork.walkMinutes,
    changes: toSchool.changes + toWork.changes,
    fare: fares.length ? fares.reduce((a, b) => a + b, 0) : null,
  };
}

/**
 * `items` with the quickest trip first, going by `rows` (`{ urn, trip }`, as ranking a list
 * makes them). Items with no trip, or no row yet, keep their order at the end.
 */
export function quickestFirst(items, rows, urnOf = (item) => item.urn) {
  const minutes = new Map(rows.map((r) => [r.urn, r.trip?.minutes ?? Infinity]));
  const of = (item) => minutes.get(urnOf(item)) ?? Infinity;
  return [...items].sort((a, b) => (of(a) === of(b) ? 0 : of(a) - of(b)));
}

async function pooled(client, from, to, when, asks) {
  const results = await Promise.allSettled(asks.map((v) => client.get(journeyUrl(from, to, when, v.modes, v.preference))));
  const found = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const failed = results.find((r) => r.status === 'rejected');
  if (!found.length && failed) throw failed.reason;
  return { found, partial: Boolean(failed) };
}

/** Every option for one school, plus the direct journey to work for comparison. */
export async function planCommute(client, home, school, work, settings) {
  const when = timings(settings);
  const asks = variants(settings);
  const directWhen = { ...when.toSchool, timeIs: 'Departing' };
  const [a, b, direct] = await Promise.all([
    pooled(client, home, school, when.toSchool, asks),
    pooled(client, school, work, when.toWork, asks),
    pooled(client, home, work, directWhen, asks.slice(0, 1)).catch(() => ({ found: [] })),
  ]);
  return {
    when,
    toSchool: chooseOptions(a.found, when.toSchool),
    toWork: chooseOptions(b.found, when.toWork),
    direct: best(direct.found, 'fastest', directWhen),
    partial: a.partial || b.partial,
  };
}

/** One quick plan per school (a single request for each half), for putting schools in order. */
export async function quickTrip(client, home, school, work, settings) {
  const when = timings(settings);
  const modes = modesFor(settings);
  const preference = settings.preference || 'fastest';
  const asks = [{ modes, preference: modes.length > 1 ? PREFERENCES[preference].tfl : undefined }];
  const [a, b] = await Promise.all([
    pooled(client, home, school, when.toSchool, asks),
    pooled(client, school, work, when.toWork, asks),
  ]);
  const toSchool = best(a.found, preference, when.toSchool);
  const toWork = best(b.found, preference, when.toWork);
  return toSchool && toWork ? trip(toSchool, toWork) : null;
}
