// Your schools side by side: what goes in each row of the comparison table.
//
// The list's order is the order of preference, so a row's rank is its place in the list.
// Nothing here touches the page, so the tests can import it under Node.
import { demandChips } from './demand.js';
import { milesFrom } from './discover.js';
import { clock } from './journey.js';

/** How many schools one application to a London council can name. */
export const PREFERENCES = 6;

const ages = (s) => (s.age_low != null && s.age_high != null ? `Ages ${s.age_low}–${s.age_high}` : '');

/** A school's inspection outcome in a few words, with its level (5 best, 0 for none) and date. */
export function ofstedCell(school) {
  const o = school.ofsted;
  if (!o || !o.headline) return { text: o?.inspectorate === 'ISI' ? 'Inspected by ISI' : 'No Ofsted grade on file', level: 0, date: null };
  return { text: o.headline, level: o.level || 0, date: o.headline_date || null };
}

/**
 * One row per school, in list order. Everything that is not in the school data is asked for:
 *   home          the home pin, for the straight-line distance
 *   trip(urn)     a ranked commute, `{ trip }` or `{ trip: null, error }`, if there is one
 *   sold(urn)     homes.js's answer for sales near the school, if it has been fetched
 *   rent(school)  the average monthly rent in the school's borough
 *   note(urn)     the user's own note
 */
export function tableRows(schools, { home = null, trip = () => null, sold = () => null, rent = () => null, note = () => '' } = {}) {
  return schools.map((s, i) => {
    const ranked = trip(s.urn);
    const sales = sold(s.urn);
    return {
      urn: s.urn,
      rank: i + 1,
      fits: i < PREFERENCES,
      name: s.name,
      about: [s.phase_group, ages(s), s.la].filter(Boolean).join(' · '),
      ofsted: ofstedCell(s),
      demand: demandChips(s),
      miles: home && s.lat != null ? milesFrom(home, s) : null,
      trip: ranked?.trip ? { minutes: ranked.trip.minutes, leave: clock(ranked.trip.leave), atWork: clock(ranked.trip.atWork) } : null,
      tripError: ranked && !ranked.trip ? ranked.error || 'No journey found' : '',
      sold: sales ? { median: sales.stats.median ?? null, count: sales.stats.count } : null,
      rent: rent(s) ?? null,
      note: note(s.urn) || '',
    };
  });
}

/**
 * Where a dragged row lands: the position to move it to, given where it came from, the row it
 * was dropped on and whether that was the row's lower half.
 */
export function dropIndex(from, over, lowerHalf) {
  const gap = over + (lowerHalf ? 1 : 0); // the gap between rows it was dropped into
  return gap > from ? gap - 1 : gap; // taking the row out shifts the ones after it up
}
