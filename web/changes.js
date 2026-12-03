// What is new for the schools on your list since you last looked.
//
// A "snapshot" is the handful of facts about a school worth a mention when they change: its
// name, its inspection outcome, its latest exam results and its application figures. The app
// keeps one per school in this browser and compares it with the data each time it opens.
// Nothing here touches the page, so the tests can import it under Node.
import { intakeName } from './demand.js';

const monthYear = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const inMonth = (iso) => (iso ? ` in ${monthYear(iso)}` : '');

/** The facts to remember about a school. Small, and plain JSON. */
export function snapshot(school) {
  const o = school.ofsted || {};
  const r = school.results || {};
  const snap = { name: school.name };
  if (o.headline) snap.ofsted = [o.headline, o.headline_date || ''];
  if (o.since?.date) snap.since = [o.since.date, o.since.outcome || ''];
  if (o.concern) snap.concern = o.concern;
  if (r.ks2) snap.ks2 = [r.ks2.year, r.ks2.expected];
  if (r.ks4) snap.ks4 = [r.ks4.year, r.ks4.attainment8];
  for (const d of school.demand || []) (snap.demand ||= {})[d.entry] = [d.year, d.first_preferences, d.places_offered];
  return snap;
}

/** New exam results, or the same year's figure revised: one sentence, or nothing. */
function resultsChange(before, now, name, figure) {
  if (!now) return null;
  const [year, value] = now;
  if (!before) return `${year} ${name} are now shown: ${figure(value)}.`;
  const [oldYear, oldValue] = before;
  if (year !== oldYear) return `${year} ${name} are out: ${figure(value)}${oldValue != null ? ` (${figure(oldValue, true)} in ${oldYear})` : ''}.`;
  if (value !== oldValue && oldValue != null) return `${year} ${name} were revised: ${figure(value)} (it said ${figure(oldValue, true)}).`;
  return null;
}

/** What differs between a saved snapshot and the school as it is now: sentences, most telling first. */
export function changesFor(before, school) {
  const now = snapshot(school);
  const out = [];
  if (before.name && before.name !== now.name) out.push(`Now called ${now.name} (it was ${before.name}).`);

  const [was, wasDate] = before.ofsted || [];
  const [is, isDate] = now.ofsted || [];
  if (is && (is !== was || isDate !== wasDate)) {
    if (!was) out.push(`An inspection outcome is now on file: ${is}${inMonth(isDate)}.`);
    else if (is !== was) out.push(`New inspection outcome${inMonth(isDate)}: ${is} (it was ${was}).`);
    else out.push(`Inspected again${inMonth(isDate)}: still ${is}.`);
  }
  if (now.since && now.since[0] !== before.since?.[0]) out.push(`Ungraded inspection${inMonth(now.since[0])}${now.since[1] ? `: ${now.since[1]}` : ''}.`);
  if (now.concern && now.concern !== before.concern) out.push(`Now in a category of concern: ${now.concern}.`);
  if (!now.concern && before.concern) out.push(`No longer in a category of concern (it was ${before.concern}).`);

  const ks2 = resultsChange(before.ks2, now.ks2, 'primary results', (v, short) => (short ? `${v}%` : `${v}% met the expected standard`));
  const ks4 = resultsChange(before.ks4, now.ks4, 'GCSE results', (v, short) => (short ? `${v}` : `Attainment 8 of ${v}`));
  out.push(...[ks2, ks4].filter(Boolean));

  for (const [entry, [year, first, places]] of Object.entries(now.demand || {})) {
    const old = before.demand?.[entry];
    if (old && old[0] === year) continue;
    const then = old ? ` (${old[1]} for ${old[2]} in ${old[0]})` : '';
    out.push(`Applications for ${intakeName({ entry })} in September ${year}: ${first} first choices for ${places} places${then}.`);
  }
  return out;
}

/**
 * The news for a list of schools. `seen(urn)` gives what was kept at the last visit,
 * `{ at: 'YYYY-MM-DD', snap }`, or nothing for a school that has not been looked at before.
 * Returns `[{ urn, name, since, changes }]` for the schools with something new, in list order.
 */
export function whatChanged(seen, schools) {
  const news = [];
  for (const school of schools) {
    const kept = seen(school.urn);
    if (!kept?.snap) continue;
    const changes = changesFor(kept.snap, school);
    if (changes.length) news.push({ urn: school.urn, name: school.name, since: kept.at || '', changes });
  }
  return news;
}
