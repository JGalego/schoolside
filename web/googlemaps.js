// Links that open Google Maps (its documented "Maps URLs"): no key, and nothing is sent to Google
// until the link is followed. Pure functions, so the tests can import them under Node.

const BASE = 'https://www.google.com/maps';

/** `lat,lng` to six places (about 10 cm), which is as much as a link needs. */
const point = ({ lat, lng }) => `${Number(lat).toFixed(6)},${Number(lng).toFixed(6)}`;

// (A missing coordinate must not pass as 0, the equator, so this tests the values and does not convert them.)
const hasPoint = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);

/**
 * The school as Google knows it, with its reviews and photos. A name and postcode finds the
 * place itself; the bare coordinates are the fallback, which only drop a pin.
 */
export function placeUrl({ name, postcode, lat, lng }) {
  const words = [name, postcode].filter(Boolean).join(' ');
  const query = words || (hasPoint({ lat, lng }) ? point({ lat, lng }) : '');
  return query ? `${BASE}/search/?${new URLSearchParams({ api: '1', query })}` : null;
}

/** Street View at a spot (Google says so itself if there is none there). */
export function streetViewUrl({ lat, lng }) {
  return hasPoint({ lat, lng }) ? `${BASE}/@?${new URLSearchParams({ api: '1', map_action: 'pano', viewpoint: point({ lat, lng }) })}` : null;
}

export const TRAVEL_MODES = ['transit', 'walking', 'driving', 'bicycling'];

/** Directions to a spot, from `from` when it is given and otherwise from wherever the person is. */
export function directionsUrl({ to, from = null, mode = 'transit' }) {
  if (!hasPoint(to)) return null;
  const params = { api: '1', destination: point(to), travelmode: TRAVEL_MODES.includes(mode) ? mode : 'transit' };
  if (hasPoint(from)) params.origin = point(from);
  return `${BASE}/dir/?${new URLSearchParams(params)}`;
}

/** Google Maps open on the same piece of the world, as a map or as satellite. */
export function viewUrl({ lat, lng, zoom, satellite = false }) {
  if (!hasPoint({ lat, lng })) return null;
  const params = { api: '1', map_action: 'map', center: point({ lat, lng }), zoom: String(Math.max(1, Math.min(21, Math.round(zoom)))) };
  if (satellite) params.basemap = 'satellite';
  return `${BASE}/@?${new URLSearchParams(params)}`;
}
