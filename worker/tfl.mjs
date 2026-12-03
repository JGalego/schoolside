// Passes the site's journey requests on to TfL with the site's own key, which a static page
// cannot hold. With a key TfL allows about ten times as many requests a minute as without.
//
// It is not a general proxy: only the journey planner, only between two points in Great
// Britain, only the settings the site uses, only for the site's own origin, and rate limited.
// The places in a request are passed to TfL and nowhere else: nothing here logs or keeps them.

const TFL = 'https://api.tfl.gov.uk';
export const PREFIX = '/tfl/';

const POINT = /^(-?\d{1,2}\.\d{1,6}),(-?\d{1,3}\.\d{1,6})$/;
const MODES = new Set(['walking', 'bus', 'tube', 'dlr', 'overground', 'elizabeth-line', 'tram', 'national-rail']);
const PARAMS = {
  date: (v) => /^20\d{6}$/.test(v),
  time: (v) => /^([01]\d|2[0-3])[0-5]\d$/.test(v),
  timeIs: (v) => v === 'Arriving' || v === 'Departing',
  mode: (v) => v.split(',').every((m) => MODES.has(m)),
  journeyPreference: (v) => ['leasttime', 'leastinterchange', 'leastwalking'].includes(v),
};
const REQUIRED = ['date', 'time', 'timeIs', 'mode'];

const inBritain = (text) => {
  const found = POINT.exec(text);
  if (!found) return false;
  const [lat, lng] = [Number(found[1]), Number(found[2])];
  return lat > 49 && lat < 61 && lng > -9 && lng < 2.5;
};

/** The request to make of TfL for a request made of us, or null if it is not one we pass on. */
export function tflUrl(requested, key) {
  const url = new URL(requested);
  const path = url.pathname.match(/^\/tfl\/Journey\/JourneyResults\/([^/]+)\/to\/([^/]+)$/);
  if (!path || !inBritain(path[1]) || !inBritain(path[2])) return null;
  const seen = new Set();
  const params = new URLSearchParams();
  for (const [name, value] of url.searchParams) {
    if (seen.has(name) || !Object.hasOwn(PARAMS, name) || !PARAMS[name](value)) return null;
    seen.add(name);
    params.set(name, value);
  }
  if (!REQUIRED.every((name) => seen.has(name))) return null;
  params.set('app_key', key);
  return `${TFL}/Journey/JourneyResults/${path[1]}/to/${path[2]}?${params}`;
}

export async function handleTfl(request, env, { fetchFn = (...a) => fetch(...a) } = {}) {
  const origin = request.headers.get('Origin');
  const allowed = origin === env.ALLOWED_ORIGIN;
  const cors = allowed ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
  const answer = (status, body) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=300' },
    });
  const refuse = (status, error) => answer(status, { error });

  if (!allowed) return refuse(403, 'Not from here.');
  if (request.method !== 'GET') return refuse(405, 'Only GET.');
  if (!env.TFL_APP_KEY) return refuse(503, 'No TfL key is set up.');
  const url = tflUrl(request.url, env.TFL_APP_KEY);
  if (!url) return refuse(400, 'Not a journey this service passes on.');
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!(await env.TFL_PER_VISITOR.limit({ key: ip })).success) return refuse(429, 'Too many journeys. Wait a minute.');
  if (!(await env.TFL_EVERYONE.limit({ key: 'all' })).success) return refuse(429, 'Busy just now. Wait a minute.');

  try {
    const res = await fetchFn(url, { headers: { Accept: 'application/json', 'User-Agent': 'schoolside' } });
    // "No journey found" is a 404; it and a good answer go back as they came.
    if (res.status === 200 || res.status === 404) return answer(res.status, await res.text());
    console.error(`TfL answered HTTP ${res.status}`); // the status only: the address holds places and the key
    return refuse(res.status === 429 ? 429 : 502, 'TfL did not answer.');
  } catch {
    console.error('TfL could not be reached');
    return refuse(502, 'TfL could not be reached.');
  }
}
