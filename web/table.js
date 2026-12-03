// Your schools side by side: what goes in each row of the comparison table.
//
// The list's order is the order of preference, so a row's rank is its place in the list.
// Nothing here touches the page, so the tests can import it under Node.
import { demandChips, perPlace } from './demand.js';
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

// --- the same table as a spreadsheet ----------------------------------------------

const round = (n, places = 1) => (n == null ? null : Math.round(n * 10 ** places) / 10 ** places);

/**
 * One field of a CSV file. Numbers are written bare. Text is quoted when it needs to be, and
 * text that a spreadsheet would run as a formula (it starts with = + - or @) gets an apostrophe
 * in front, so a note or a name can never do anything but be read.
 */
export function csvField(value) {
  if (value == null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * The list as a CSV file (RFC 4180: comma-separated, CRLF line ends), one row per school in list
 * order, with figures as plain numbers so that they can be sorted and summed. It takes what
 * `tableRows` takes, and the words for the sold-price and rent columns' headings:
 *   soldLabel  such as "within ½ mile, 2 years"
 *   rentLabel  such as "all lettings"
 * The home and commute columns are there only when a home, or a ranked commute, is.
 */
export function tableCsv(schools, { home = null, trip = () => null, sold = () => null, rent = () => null, note = () => '', soldLabel = '', rentLabel = '' } = {}) {
  const journeys = schools.some((s) => trip(s.urn));
  const intake = (s, entry) => (s.demand || []).find((d) => d.entry === entry);
  const demandColumns = (entry, name) => [
    [`${name}: first choices`, (s) => intake(s, entry)?.first_preferences],
    [`${name}: places offered`, (s) => intake(s, entry)?.places_offered],
    [`${name}: first choices per place`, (s) => (intake(s, entry) ? round(perPlace(intake(s, entry))) : null)],
  ];
  const columns = [
    ['Order', (s, i) => i + 1],
    ['School', (s) => s.name],
    ['URN', (s) => s.urn],
    ['Phase', (s) => s.phase_group],
    ['Age from', (s) => s.age_low],
    ['Age to', (s) => s.age_high],
    ['Girls or boys', (s) => s.gender],
    ['Faith', (s) => s.religion],
    ['Type', (s) => s.type],
    ['Borough', (s) => s.la],
    ['Postcode', (s) => s.postcode],
    ['Pupils', (s) => s.pupils],
    ['Free school meals (%)', (s) => s.fsm_pct],
    ['Inspection outcome', (s) => ofstedCell(s).text],
    ['Inspected', (s) => ofstedCell(s).date],
    ['Primary results: year', (s) => s.results?.ks2?.year],
    ['Primary: expected standard (%)', (s) => s.results?.ks2?.expected],
    ['Primary: higher standard (%)', (s) => s.results?.ks2?.higher],
    ['GCSE results: year', (s) => s.results?.ks4?.year],
    ['GCSE: Attainment 8', (s) => s.results?.ks4?.attainment8],
    ['GCSE: grade 5 or above in English and maths (%)', (s) => s.results?.ks4?.grade5],
    ['GCSE: Progress 8', (s) => s.results?.ks4?.progress8?.score],
    ...demandColumns('R', 'Reception'),
    ...demandColumns('7', 'Year 7'),
    ...(home ? [['Miles from home', (s) => (s.lat != null ? round(milesFrom(home, s), 2) : null)]] : []),
    ...(journeys
      ? [
          ['Commute (minutes)', (s) => trip(s.urn)?.trip?.minutes],
          ['Leave home', (s) => (trip(s.urn)?.trip ? clock(trip(s.urn).trip.leave) : null)],
          ['At work', (s) => (trip(s.urn)?.trip ? clock(trip(s.urn).trip.atWork) : null)],
        ]
      : []),
    [`Median sold price nearby${soldLabel ? `, ${soldLabel}` : ''} (£)`, (s) => sold(s.urn)?.stats.median],
    ['Homes sold nearby', (s) => sold(s.urn)?.stats.count],
    [`Average rent in the borough${rentLabel ? `, ${rentLabel}` : ''} (£ a month)`, (s) => rent(s)],
    ['Your notes', (s) => note(s.urn)],
    ['Website', (s) => s.website],
    ['Inspection reports', (s) => s.ofsted?.report_url],
  ];
  const lines = [columns.map(([heading]) => csvField(heading)), ...schools.map((s, i) => columns.map(([, value]) => csvField(value(s, i))))];
  return lines.map((fields) => `${fields.join(',')}\r\n`).join('');
}
