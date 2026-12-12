// Finding and remembering the two places a commute needs: home and work. Search goes to Photon
// (OpenStreetMap data, made for search-as-you-type) or, for a full postcode, to postcodes.io.
// The chosen places are kept in this browser only.

import { POSTCODES_API, UpstreamError } from './homes.js';

export const PHOTON_API = 'https://photon.komoot.io/api/';
// Greater London and a margin for people who live or work just outside it.
const BOUNDS = '-0.75,51.2,0.45,51.8';
const CENTRE = { lat: '51.507', lon: '-0.128' };
const FULL_POSTCODE = /^[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i;
const KEY = 'schoolside-places';
export const KINDS = ['home', 'work'];

async function getJson(fetchFn, url, what) {
  let res;
  try {
    res = await fetchFn(url);
  } catch {
    throw new UpstreamError(`Could not reach ${what}`);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new UpstreamError(`${what} answered HTTP ${res.status}`);
  return res.json();
}

/** A Photon result as `{ name, detail, lat, lng }`. */
export function fromFeature({ properties: p, geometry }) {
  const [lng, lat] = geometry.coordinates;
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const name = p.name || street || p.postcode || 'Unnamed place';
  const detail = [street, p.district || p.locality, p.city, p.postcode].filter((x) => x && x !== name);
  return { name, detail: [...new Set(detail)].join(', '), lat, lng };
}

/** Places matching what was typed: a full postcode, or the name or address of somewhere. */
export async function searchPlaces(query, { fetchFn = (...a) => fetch(...a), limit = 6 } = {}) {
  const q = String(query).trim();
  if (FULL_POSTCODE.test(q)) {
    const body = await getJson(fetchFn, `${POSTCODES_API}/postcodes/${encodeURIComponent(q)}`, 'postcodes.io');
    const r = body?.result;
    if (!r || r.latitude == null) return [];
    return [{ name: r.postcode, detail: r.admin_district || '', lat: r.latitude, lng: r.longitude }];
  }
  if (q.length < 3) return [];
  const params = new URLSearchParams({ q, limit: String(limit), lang: 'en', bbox: BOUNDS, ...CENTRE });
  const body = await getJson(fetchFn, `${PHOTON_API}?${params}`, 'the place search');
  const places = (body?.features || []).map(fromFeature);
  // OpenStreetMap often has one workplace twice (the building and a point inside it).
  const seen = new Set();
  return places.filter((p) => {
    const key = `${p.name}|${p.detail}`;
    return !seen.has(key) && seen.add(key);
  });
}

/** The postcode nearest a point, as `{ postcode, district }`; null when there is none or it could not be looked up. */
export async function postcodeNear(lat, lng, { fetchFn = (...a) => fetch(...a) } = {}) {
  try {
    const body = await getJson(fetchFn, `${POSTCODES_API}/postcodes?lon=${lng}&lat=${lat}&limit=1`, 'postcodes.io');
    const r = body?.result?.[0];
    return r ? { postcode: r.postcode, district: r.admin_district || '' } : null;
  } catch {
    return null;
  }
}

/** A pin dropped on the map as a place, named after the nearest postcode when it has one (see `postcodeNear`). */
export function pinnedPlace(lat, lng, near) {
  return near ? { name: `Pin near ${near.postcode}`, detail: near.district, lat, lng } : { name: 'Pinned spot', detail: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, lat, lng };
}

/** A pin dropped on the map, named after the nearest postcode when there is one. */
export async function placeAt(lat, lng, { fetchFn } = {}) {
  return pinnedPlace(lat, lng, await postcodeNear(lat, lng, { fetchFn }));
}

const isPlace = (p) => Boolean(p) && Number.isFinite(p.lat) && Number.isFinite(p.lng) && typeof p.name === 'string';

export class Places {
  /** @param {Storage | null} storage */
  constructor(storage = defaultStorage()) {
    this.storage = storage;
    let saved = {};
    try {
      saved = JSON.parse(storage?.getItem(KEY) || '{}') || {};
    } catch {
      /* damaged: start again */
    }
    this.items = Object.fromEntries(KINDS.map((k) => [k, isPlace(saved[k]) ? saved[k] : null]));
  }

  get(kind) {
    return this.items[kind];
  }

  /** Set (or with null, forget) home or work. */
  set(kind, place) {
    this.items[kind] = place;
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.items));
    } catch {
      /* storage full or blocked: keep going in memory */
    }
  }

  complete() {
    return KINDS.every((k) => this.items[k]);
  }
}

function defaultStorage() {
  try {
    const s = globalThis.localStorage;
    s.getItem(KEY);
    return s;
  } catch {
    return null;
  }
}
