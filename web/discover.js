// Finding schools on the map: the filters for the "every London school" layer.
//
// A filter set is { phases: [], ofsted, sector, faith, gender, within }: an empty value means
// "any". Nothing here touches the page, so the tests can import it under Node.
import { METRES_PER_MILE, haversineM } from './homes.js';

export const NO_FILTERS = { phases: [], ofsted: '', sector: '', faith: '', gender: '', within: '' };

export const PHASE_OPTIONS = ['Nursery', 'Primary', 'Secondary', 'All-through', '16 plus', 'Special / AP'];

/** The drop-downs, in the order they are shown: [key, label, [[value, text], ...]]. */
export const SELECTS = [
  ['ofsted', 'Ofsted', [['', 'Any'], ['5', 'Top grade only'], ['4', 'Good or better'], ['3', 'Expected standard or better']]],
  ['sector', 'Funding', [['', 'Any'], ['state', 'State-funded'], ['independent', 'Independent (fees)']]],
  ['faith', 'Faith', [
    ['', 'Any'], ['none', 'None'], ['cofe', 'Church of England'], ['catholic', 'Catholic'],
    ['christian', 'Other Christian'], ['jewish', 'Jewish'], ['muslim', 'Muslim'], ['other', 'Another faith'],
  ]],
  ['gender', 'Girls or boys', [['', 'Any'], ['Mixed', 'Mixed'], ['Girls', 'Girls only'], ['Boys', 'Boys only']]],
  ['within', 'Distance', [['', 'Any distance'], ['0.5', 'Within ½ mile'], ['1', 'Within 1 mile'], ['2', 'Within 2 miles'], ['3', 'Within 3 miles'], ['5', 'Within 5 miles']]],
];

const INDEPENDENT = 'Independent schools';

/** Saved filters, with anything this version does not know dropped. */
export function cleanFilters(saved) {
  const out = { ...NO_FILTERS, phases: [] };
  if (!saved || typeof saved !== 'object') return out;
  if (Array.isArray(saved.phases)) out.phases = PHASE_OPTIONS.filter((p) => saved.phases.includes(p));
  for (const [key, , choices] of SELECTS) {
    if (choices.some(([value]) => value === saved[key])) out[key] = saved[key];
  }
  return out;
}

/** Which of the faith choices a school's religious character (as the register words it) falls under. */
export function faithGroup(religion) {
  const r = (religion || '').toLowerCase();
  if (!r || r === 'none' || r === 'does not apply') return 'none';
  if (/church of england|anglican/.test(r)) return 'cofe';
  if (r.includes('catholic')) return 'catholic';
  if (r.includes('jewish')) return 'jewish';
  if (/muslim|islam/.test(r)) return 'muslim';
  if (/christian|orthodox|methodist|church|adventist|baptist|quaker/.test(r)) return 'christian';
  return 'other';
}

/** Miles from home (or any other point) to a school, or null when there is no such point. */
export const milesFrom = (home, point) => (home ? haversineM(home.lat, home.lng, point.lat, point.lng) / METRES_PER_MILE : null);

/** The places a distance is measured from: none, one, or several (a street, or home and work). */
const placesOf = (from) => (Array.isArray(from) ? from : from ? [from] : []);

/**
 * Does a school pass every filter? "Distance" only counts once there is somewhere to measure from
 * (a home pin, a work pin or a street searched for), and a school is near enough if it is within
 * that distance of any one of them.
 */
export function matches(point, filters, from = null) {
  if (filters.phases.length && !filters.phases.includes(point.phase_group)) return false;
  if (filters.ofsted && (point.ofsted_level || 0) < Number(filters.ofsted)) return false;
  if (filters.sector && (filters.sector === 'independent') !== (point.type_group === INDEPENDENT)) return false;
  if (filters.faith && faithGroup(point.religion) !== filters.faith) return false;
  if (filters.gender && point.gender !== filters.gender) return false;
  const origins = placesOf(from);
  if (filters.within && origins.length && origins.every((o) => milesFrom(o, point) > Number(filters.within))) return false;
  return true;
}

/** How many filters are narrowing the schools. */
export function activeCount(filters, from = null) {
  const measured = placesOf(from).length > 0;
  const selects = SELECTS.filter(([key]) => filters[key] && (key !== 'within' || measured)).length;
  return selects + (filters.phases.length ? 1 : 0);
}

/** The `n` schools nearest a point: `[{ point, miles }]`, nearest first. With `within`, only those within that many miles. */
export function nearest(points, home, n = 8, within = '') {
  if (!home) return [];
  return points
    .map((point) => ({ point, miles: milesFrom(home, point) }))
    .filter((row) => !within || row.miles <= Number(within))
    .sort((a, b) => a.miles - b.miles)
    .slice(0, n);
}

/**
 * The `n` schools nearest two places at once: `[{ point, miles: [fromA, fromB] }]`. A school is ranked
 * by the farther of its two distances, so the first is close to both and not just to one. With
 * `within`, only schools within that many miles of each.
 */
export function nearestBoth(points, a, b, n = 8, within = '') {
  if (!a || !b) return [];
  const farther = (row) => Math.max(...row.miles);
  return points
    .map((point) => ({ point, miles: [milesFrom(a, point), milesFrom(b, point)] }))
    .filter((row) => !within || farther(row) <= Number(within))
    .sort((x, y) => farther(x) - farther(y))
    .slice(0, n);
}

const roundMiles = (miles) => (miles >= 10 ? Math.round(miles) : Math.round(miles * 10) / 10);

/** "0.4 miles", "1 mile", "12 miles". */
export function milesText(miles) {
  const shown = roundMiles(miles);
  return `${shown} ${shown === 1 ? 'mile' : 'miles'}`;
}

/** "0.4 mi", "1 mi", "12 mi": for where there is little room. */
export const milesShort = (miles) => `${roundMiles(miles)} mi`;
