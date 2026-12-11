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

/** Does a school pass every filter? "Distance" only counts once there is a point to measure from: a home pin or a street searched for. */
export function matches(point, filters, home = null) {
  if (filters.phases.length && !filters.phases.includes(point.phase_group)) return false;
  if (filters.ofsted && (point.ofsted_level || 0) < Number(filters.ofsted)) return false;
  if (filters.sector && (filters.sector === 'independent') !== (point.type_group === INDEPENDENT)) return false;
  if (filters.faith && faithGroup(point.religion) !== filters.faith) return false;
  if (filters.gender && point.gender !== filters.gender) return false;
  if (filters.within && home && milesFrom(home, point) > Number(filters.within)) return false;
  return true;
}

/** How many filters are narrowing the schools. */
export function activeCount(filters, home = null) {
  const selects = SELECTS.filter(([key]) => filters[key] && (key !== 'within' || home)).length;
  return selects + (filters.phases.length ? 1 : 0);
}

/** The `n` schools nearest a point: `[{ point, miles }]`, nearest first. */
export function nearest(points, home, n = 8) {
  if (!home) return [];
  return points
    .map((point) => ({ point, miles: milesFrom(home, point) }))
    .sort((a, b) => a.miles - b.miles)
    .slice(0, n);
}

/** "0.4 miles", "1 mile", "12 miles". */
export function milesText(miles) {
  const shown = miles >= 10 ? Math.round(miles) : Math.round(miles * 10) / 10;
  return `${shown} ${shown === 1 ? 'mile' : 'miles'}`;
}
