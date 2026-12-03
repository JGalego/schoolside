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

// Sold prices and rents are amounts, so one hue from least to most. It keeps clear of the Ofsted
// colours (checked as an ordinal ramp against the map's background). On the dark map the ramp
// runs the other way, so that the dearest stand out there too.
export const PRICE_RAMP = {
  light: ['#bf8fd3', '#a266bd', '#8445a2', '#652a83', '#43175c'],
  dark: ['#74468a', '#9159aa', '#ae74c8', '#c996e0', '#e6c4f4'],
};

/** What the map's own drawings are inked in: rings and outlines, borough edges, a picked-out dot. */
export const MAP_INK = {
  light: { line: '#1f3a5f', edge: '#55627a', seam: '#ffffff', mark: '#18212d' },
  dark: { line: '#a3c7f5', edge: '#8b98b0', seam: '#1e1e1e', mark: '#ffd24a' },
};

export const DARK_MAP = '#1e1e1e';

const mixed = (hex, share) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - share) + 255 * share).toString(16).padStart(2, '0')).join('')}`;

/** A line's colour on the dark map: itself if it can be seen there, otherwise paler. */
export function onDarkMap(colour) {
  if (colour === '#000000') return '#f0f0f0'; // the Northern line, drawn white as on dark Tube maps
  let share = 0;
  while (share < 1 && contrast(mixed(colour, share), DARK_MAP) < 2.6) share += 0.05;
  return mixed(colour, share);
}
