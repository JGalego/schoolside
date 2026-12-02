// DfE's "Find and compare school and college profiles" service (beta): building links to its
// side-by-side comparison, and reading them back when one is pasted in. Nothing is fetched.

const SERVICE = 'https://find-compare-schools-colleges.service.gov.uk';

// The comparison page only exists for 2 to 6 schools.
export const COMPARE_MIN = 2;
export const COMPARE_MAX = 6;

/**
 * Whether the service will show this school in a comparison. It compares secondary-age schools
 * only (including all-through, and special schools that go up to 16 or beyond) and silently
 * leaves out the others.
 */
export function canCompare(s) {
  if (!s.links?.profile) return false;
  if (s.phase_group === 'Secondary' || s.phase_group === 'All-through') return true;
  return s.phase_group === 'Special / AP' && s.age_high >= 16;
}

/**
 * Which of the comparable schools go into the comparison, keeping their order. `picks` is the
 * set of URNs the user ticked, or null if they have not chosen, which means the first six.
 */
export function compareSelection(candidates, picks = null) {
  const chosen = picks ? candidates.filter((s) => picks.has(s.urn)) : candidates;
  return chosen.slice(0, COMPARE_MAX).map((s) => s.urn);
}

/** The comparison page for these URNs, or null if there are too few or too many. */
export function compareUrl(urns) {
  if (urns.length < COMPARE_MIN || urns.length > COMPARE_MAX) return null;
  return `${SERVICE}/compare/secondary/about-your-schools?${urns.map((u) => `urns=${u}`).join('&')}`;
}

/** The URNs in a pasted comparison link, in order and without repeats; empty for any other text. */
export function urnsFromCompareLink(text) {
  const m = /find-compare-schools-colleges\.service\.gov\.uk\/compare\/[^\s?]*\?([^\s#]+)/i.exec(String(text));
  if (!m) return [];
  const urns = new URLSearchParams(m[1]).getAll('urns').filter((u) => /^\d{6}$/.test(u));
  return [...new Set(urns.map(Number))];
}
