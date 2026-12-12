// How a school is drawn on the map as a dot. Kept apart from the page so that the tests can check,
// under Node, what a dot looks like at each zoom.

import { INDEPENDENT } from './colours.js';

export const WHITE = '#ffffff';

const rims = new Map();

/** A darker shade of a `#rrggbb` colour, to edge a dot of that colour with. */
export function rimOf(colour) {
  if (!rims.has(colour)) {
    const half = [1, 3, 5].map((i) => Math.round(parseInt(colour.slice(i, i + 2), 16) / 2));
    rims.set(colour, `#${half.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  }
  return rims.get(colour);
}

// Up to this zoom the map holds most of London with its schools side by side, so the dots are left
// small, soft and edged in white.
export const OVERVIEW_ZOOM = 11;
const OVERVIEW = [0, 5, 1];

// Closer in there are fewer dots on the screen and more streets for them to be lost among, so they
// turn solid and grow: [from this zoom, the radius, the width of the rim]. Whole pixels for the
// radius, as Leaflet rounds it.
const SIZES = [
  [16, 8, 2],
  [15, 7, 2],
  [13, 6, 1.5],
  [OVERVIEW_ZOOM + 1, 5, 1.25],
];

const size = (zoom) => (zoom <= OVERVIEW_ZOOM ? OVERVIEW : SIZES.find(([from]) => zoom >= from));

/** Which of the sizes a zoom is drawn at, so that a zoom which changes nothing can be passed over. */
export const sizeStep = (zoom) => size(zoom)[0];

/**
 * How to paint one school's dot. Zoomed in, the rim is what sets it off from the map: a darker
 * shade of its own colour on the pale street map, and white on a dark one or a photograph.
 */
export function dotStyle(colour, { hollow, zoom, dark }) {
  const overview = zoom <= OVERVIEW_ZOOM;
  const [, radius, rim] = size(zoom);
  return {
    radius,
    weight: hollow ? rim + 0.6 : rim, // a ring is all there is of a hollow dot, so it is a little heavier
    color: hollow ? INDEPENDENT.ring : overview || dark ? WHITE : rimOf(colour),
    fillColor: colour,
    fillOpacity: hollow ? 0.95 : overview ? 0.75 : 1,
  };
}
