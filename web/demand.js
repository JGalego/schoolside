// How sought-after a school is: the wording for DfE's application figures.
//
// The build (src/home_school/demand.py) gives each state school one entry per intake:
//   { entry: 'R' | '7', year, first_preferences, places_offered, all_preferences,
//     first_preference_offers, history: [[year, first preferences, places offered], ...] }
// Nothing here touches the page, so the tests can import it under Node.

const INTAKES = { R: 'Reception', 7: 'Year 7' };
const count = (n) => n.toLocaleString('en-GB');
const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

export const intakeName = (entry) => INTAKES[entry.entry] || `Year ${entry.entry}`;

/** First preferences for each place offered; null when no places were offered. */
export const perPlace = (entry) => (entry.places_offered > 0 ? entry.first_preferences / entry.places_offered : null);

const rate = (r) => (r >= 10 ? String(Math.round(r)) : r.toFixed(1));

/** The share of families who put the school first and were offered a place there, as a percentage. */
export function offeredShare(entry) {
  const { first_preferences: first, first_preference_offers: offers } = entry;
  return first > 0 && offers <= first ? Math.round((offers / first) * 100) : null;
}

/**
 * A few words for each intake, for a card: one intake reads "2.2 first choices per place", two
 * are told apart ("Reception: 1.1 per place"). `title` spells the figures out.
 */
export function demandChips(school) {
  const entries = (school.demand || []).filter((e) => perPlace(e) != null);
  return entries.map((e) => ({
    text: entries.length > 1 ? `${intakeName(e)}: ${rate(perPlace(e))} per place` : `${rate(perPlace(e))} first choices per place`,
    title: `${plural(e.first_preferences, 'first choice')} for ${plural(e.places_offered, 'place')} offered (${intakeName(e)}, September ${e.year})`,
  }));
}

/** The same in one line, for a section's summary or a table cell. */
export const demandGist = (school) => demandChips(school).map((c) => c.text).join(' · ');

/** What to show about one intake on a school's page: three tiles and, if there is one, a trend. */
export function demandDetail(entry) {
  const r = perPlace(entry);
  const share = offeredShare(entry);
  const earlier = (entry.history || []).map(([year, first]) => `${count(first)} (${year})`);
  return {
    title: `${intakeName(entry)}, September ${entry.year}`,
    tiles: [
      { label: 'Put it first', value: count(entry.first_preferences), sub: `of ${plural(entry.all_preferences, 'application')}` },
      { label: 'Places', value: count(entry.places_offered), sub: r == null ? '' : `${rate(r)} per place` },
      {
        label: 'Got a place',
        value: share == null ? '–' : `${share}%`,
        sub: share == null ? '' : `${count(entry.first_preference_offers)} of the ${count(entry.first_preferences)}`,
      },
    ],
    trend: earlier.length ? `First choices in earlier years: ${earlier.join(', ')}.` : '',
  };
}
