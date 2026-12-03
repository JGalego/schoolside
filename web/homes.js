// Recent sold prices around a school, from HM Land Registry Price Paid Data.
//
// Everything happens in the browser against two open services that allow cross-origin
// requests: postcodes.io (which postcodes are near the school, and where they are) and the
// Land Registry's SPARQL endpoint (what sold at those postcodes). The Land Registry's CSV
// download does not allow cross-origin requests, and asking its SPARQL endpoint for a whole
// postcode district is far too slow, so we ask for exactly the postcodes in the radius.

export const POSTCODES_API = 'https://api.postcodes.io';
export const SPARQL_ENDPOINT = 'https://landregistry.data.gov.uk/landregistry/query';

export const METRES_PER_MILE = 1609.344;
export const MAX_RADIUS_M = 1700; // a little over a mile
const EARTH_RADIUS_M = 6_371_008.8;
const GRID_STEP_M = 200; // postcodes are looked up around points this far apart...
const GRID_RADIUS_M = 150; // ...each within this radius, which covers the gaps (200 / sqrt 2 = 141)
const POSTCODES_PER_QUERY = 120;
const PARALLEL = 4;

export const PROPERTY_TYPES = {
  D: 'Detached',
  S: 'Semi-detached',
  T: 'Terraced',
  F: 'Flat / maisonette',
  O: 'Other',
};
const TYPE_CODES = {
  detached: 'D',
  'semi-detached': 'S',
  terraced: 'T',
  'flat-maisonette': 'F',
  otherPropertyType: 'O',
};
const TENURES = { freehold: 'Freehold', leasehold: 'Leasehold' };
const HOUSE_TYPES = new Set(['D', 'S', 'T']);

export class UpstreamError extends Error {}

// --- geography ------------------------------------------------------------------

export function haversineM(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const dp = rad(lat2 - lat1);
  const dl = rad(lng2 - lng1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/** Move a point by a number of metres north and east (fine at neighbourhood scale). */
export function offset(lat, lng, northM, eastM) {
  const dlat = northM / 111_320;
  const dlng = eastM / (111_320 * Math.cos((lat * Math.PI) / 180));
  return [lat + dlat, lng + dlng];
}

/** Points on a square grid (plus the centre) that cover a circle. */
export function sampleCircle(lat, lng, radiusM, stepM) {
  const points = [[lat, lng]];
  const steps = Math.max(1, Math.ceil(radiusM / stepM));
  for (let i = -steps; i <= steps; i++) {
    for (let j = -steps; j <= steps; j++) {
      if (i === 0 && j === 0) continue;
      const north = i * stepM;
      const east = j * stepM;
      if (Math.hypot(north, east) <= radiusM + stepM / 2) points.push(offset(lat, lng, north, east));
    }
  }
  return points;
}

// --- text and numbers --------------------------------------------------------------

/** First day of the month `months` months before `today`, as YYYY-MM-DD (keeps cache keys stable). */
export function monthsAgo(today, months) {
  const d = new Date(today.getFullYear(), today.getMonth() - months, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

/** 'FLAT 2, ST JAMES'S COURT' -> 'Flat 2, St James's Court'. */
export function tidy(text) {
  return text.toLowerCase().replace(/[a-z]+(?:'[a-z]+)?/g, (w) => w[0].toUpperCase() + w.slice(1));
}

export function formatAddress(row) {
  const parts = [row.saon, row.paon, row.street, row.locality];
  const text = parts
    .filter(Boolean)
    .map(tidy)
    .join(', ');
  // "12, High Street" reads better as "12 High Street".
  return text.replace(/(^|, )(\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?), /g, '$1$2 ');
}

function median(values) {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return Math.trunc(v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2);
}

export function summarisePrices(sales) {
  const standard = sales.filter((s) => s.standard);
  const byType = {};
  for (const [code, label] of Object.entries(PROPERTY_TYPES)) {
    const prices = standard.filter((s) => s.type === code).map((s) => s.price);
    if (prices.length) byType[code] = { label, count: prices.length, median: median(prices) };
  }
  return {
    count: sales.length,
    median: median(standard.map((s) => s.price)),
    median_house: median(standard.filter((s) => HOUSE_TYPES.has(s.type)).map((s) => s.price)),
    median_flat: median(standard.filter((s) => s.type === 'F').map((s) => s.price)),
    by_type: byType,
  };
}

/**
 * What sold, by property type in a fixed order, leaving out types that did not: how many
 * sales (`count`), how many of them were market sales (`market`) and the median of those.
 */
export function pricesByType(sales) {
  return Object.entries(PROPERTY_TYPES)
    .map(([code, label]) => {
      const here = sales.filter((s) => s.type === code);
      const market = here.filter((s) => s.standard);
      return { code, label, count: here.length, market: market.length, median: median(market.map((s) => s.price)) };
    })
    .filter((row) => row.count);
}

// --- the map ----------------------------------------------------------------------

/**
 * One group for each postcode, which is as finely as a sale is placed: sales at a postcode
 * would otherwise be dots lying on top of one another. A group keeps its sales in the order
 * given, and its price is the median of its market sales (of all of them if none was one).
 */
export function salesByPostcode(sales) {
  const groups = new Map();
  for (const sale of sales) {
    if (!groups.has(sale.postcode)) groups.set(sale.postcode, { postcode: sale.postcode, lat: sale.lat, lng: sale.lng, sales: [] });
    groups.get(sale.postcode).sales.push(sale);
  }
  for (const group of groups.values()) {
    const market = group.sales.filter((s) => s.standard);
    group.price = median((market.length ? market : group.sales).map((s) => s.price));
  }
  return [...groups.values()];
}

/** The radius of a sold-price dot: small when the map is zoomed out, so the streets still show. */
export function saleDotRadius(zoom) {
  if (zoom >= 17) return 7;
  if (zoom >= 16) return 6;
  if (zoom >= 15) return 4.5;
  return zoom >= 14 ? 3.5 : 2.5;
}

// --- Land Registry results ------------------------------------------------------------

const lastSegment = (uri) => String(uri || '').split('/').filter(Boolean).pop() || '';

/** Turn SPARQL result rows into the sale records the page shows. */
export function parseSparqlSales(bindings) {
  const sales = [];
  for (const b of bindings) {
    const v = (k) => b[k]?.value;
    const price = Number.parseInt(v('price'), 10);
    const postcode = (v('pc') || '').trim().toUpperCase();
    if (!postcode || !Number.isFinite(price)) continue;
    const type = TYPE_CODES[lastSegment(v('type'))] || 'O';
    const item = String(v('item') || '').replace(/\/current$/, '');
    sales.push({
      id: lastSegment(item),
      price,
      date: v('date') || null,
      postcode,
      address: formatAddress({ saon: v('saon'), paon: v('paon'), street: v('street'), locality: v('locality') }),
      type,
      type_label: PROPERTY_TYPES[type],
      tenure: TENURES[lastSegment(v('estate'))] || null,
      new_build: v('new') === 'true',
      // The "additional" category covers repossessions, buy-to-let and transfers to companies.
      standard: lastSegment(v('cat')) === 'standardPricePaidTransaction',
      url: item || null,
    });
  }
  return sales;
}

export function salesQuery(postcodes, sinceIso) {
  const values = postcodes.map((pc) => `"${pc}"`).join(' ');
  return `PREFIX lrppi: <http://landregistry.data.gov.uk/def/ppi/>
PREFIX lrcommon: <http://landregistry.data.gov.uk/def/common/>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?item ?price ?date ?pc ?type ?new ?estate ?cat ?saon ?paon ?street ?locality
WHERE {
  VALUES ?pc { ${values} }
  ?addr lrcommon:postcode ?pc .
  ?item lrppi:propertyAddress ?addr ;
        lrppi:pricePaid ?price ;
        lrppi:transactionDate ?date ;
        lrppi:propertyType ?type ;
        lrppi:newBuild ?new ;
        lrppi:estateType ?estate ;
        lrppi:transactionCategory ?cat .
  FILTER(?date >= "${sinceIso}"^^xsd:date)
  OPTIONAL { ?addr lrcommon:saon ?saon }
  OPTIONAL { ?addr lrcommon:paon ?paon }
  OPTIONAL { ?addr lrcommon:street ?street }
  OPTIONAL { ?addr lrcommon:locality ?locality }
}`;
}

// --- the lookups ----------------------------------------------------------------------

/** Run `tasks` (functions returning promises) with at most `limit` in flight. */
async function inParallel(tasks, limit) {
  const results = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

/** Every postcode within `radiusM` of a point, with its coordinates and distance. */
export async function postcodesNear(lat, lng, radiusM, fetchFn = globalThis.fetch) {
  const points = sampleCircle(lat, lng, radiusM, GRID_STEP_M);
  const chunks = [];
  for (let i = 0; i < points.length; i += 100) chunks.push(points.slice(i, i + 100)); // API maximum
  const found = new Map();
  const tasks = chunks.map((chunk) => async () => {
    const resp = await fetchFn(`${POSTCODES_API}/postcodes?filter=postcode,latitude,longitude`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        geolocations: chunk.map(([la, lo]) => ({ latitude: la, longitude: lo, radius: GRID_RADIUS_M, limit: 100 })),
      }),
    });
    if (!resp.ok) throw new UpstreamError(`postcodes.io returned ${resp.status}`);
    for (const item of (await resp.json()).result || []) {
      for (const pc of item.result || []) {
        if (pc.latitude == null || found.has(pc.postcode)) continue;
        const distance = haversineM(lat, lng, pc.latitude, pc.longitude);
        if (distance <= radiusM) found.set(pc.postcode, { lat: pc.latitude, lng: pc.longitude, distance_m: Math.round(distance) });
      }
    }
  });
  await inParallel(tasks, PARALLEL);
  return found;
}

/** Sales since `sinceIso` at the given unit postcodes. */
export async function salesAt(postcodes, sinceIso, fetchFn = globalThis.fetch) {
  const safe = postcodes.filter((pc) => /^[A-Z0-9]{2,4} ?[0-9][A-Z]{2}$/.test(pc));
  const chunks = [];
  for (let i = 0; i < safe.length; i += POSTCODES_PER_QUERY) chunks.push(safe.slice(i, i + POSTCODES_PER_QUERY));
  const tasks = chunks.map((chunk) => async () => {
    const resp = await fetchFn(SPARQL_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
      body: new URLSearchParams({ query: salesQuery(chunk, sinceIso) }),
    });
    if (!resp.ok) throw new UpstreamError(`Land Registry returned ${resp.status}`);
    return parseSparqlSales((await resp.json()).results?.bindings || []);
  });
  return (await inParallel(tasks, PARALLEL)).flat();
}

/**
 * Sales registered near a school in the last `months` months.
 * Returns the same shape the page has always used: since, latest, radius_m, stats, sales.
 */
export async function recentSales(lat, lng, radiusM, months, { fetchFn = globalThis.fetch, today = new Date() } = {}) {
  radiusM = Math.min(radiusM, MAX_RADIUS_M);
  const since = monthsAgo(today, months);
  try {
    const nearby = await postcodesNear(lat, lng, radiusM, fetchFn);
    const found = await salesAt([...nearby.keys()], since, fetchFn);
    const sales = [...new Map(found.map((s) => [s.id, s])).values()] // one row per transaction
      .map((s) => ({ ...s, ...nearby.get(s.postcode) }))
      .filter((s) => s.lat != null)
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.price - a.price);
    return {
      since,
      latest: sales.length ? sales[0].date : null,
      radius_m: Math.round(radiusM),
      stats: summarisePrices(sales),
      sales,
    };
  } catch (e) {
    if (e instanceof UpstreamError) throw new Error(`Could not reach the open data services: ${e.message}`);
    throw new Error(`Could not reach the open data services: ${e.message || e}`);
  }
}
