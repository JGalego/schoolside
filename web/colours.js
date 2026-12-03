// The colours that mean something on the map, and the ink that can be read on each of them.
// Kept apart from the page so the tests can check their contrast under Node.

export const LEVELS = {
  5: { colour: '#0d7a4e', label: 'Exceptional / Outstanding' },
  4: { colour: '#3ba55c', label: 'Strong standard / Good' },
  3: { colour: '#4872bd', label: 'Expected standard' },
  2: { colour: '#e39b0b', label: 'Needs attention / Requires improvement' },
  1: { colour: '#d1433a', label: 'Urgent improvement / Inadequate' },
  0: { colour: '#98a1ab', label: 'No Ofsted grade on file' },
};
// Most independent schools are not inspected by Ofsted at all, which is not the same as a state
// school waiting for a grade, so theirs are hollow pins rather than grey ones.
export const INDEPENDENT = { colour: '#ffffff', ring: '#475467', label: 'Independent, no Ofsted grade' };
export const PHASES = {
  'Nursery': '#e07a2f',
  'Primary': '#2f6fdf',
  'Secondary': '#8a4fd6',
  'All-through': '#0f9aa8',
  '16 plus': '#c2407a',
  'Special / AP': '#66748a',
  'Other': '#98a1ab',
};

export const LIGHT_INK = '#ffffff';
export const DARK_INK = '#10171f';

const channel = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast ratio between two `#rrggbb` colours, from 1 to 21. */
export function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** White on a colour where white can be read (4.5:1), otherwise whichever ink reads better. */
export function inkOn(background) {
  const white = contrast(LIGHT_INK, background);
  return white >= 4.5 || white >= contrast(DARK_INK, background) ? LIGHT_INK : DARK_INK;
}
