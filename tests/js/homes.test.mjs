import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MAX_RADIUS_M,
  formatAddress,
  haversineM,
  monthsAgo,
  parseSparqlSales,
  pricesByType,
  recentSales,
  saleDotRadius,
  salesByPostcode,
  salesQuery,
  sampleCircle,
  summarisePrices,
  tidy,
} from '../../web/homes.js';

const LR = 'http://landregistry.data.gov.uk/def';
const lit = (value) => ({ type: 'literal', value });
const row = (id, price, date, pc, type, estate, cat, extra = {}) => ({
  item: { type: 'uri', value: `http://landregistry.data.gov.uk/data/ppi/transaction/${id}/current` },
  price: lit(price),
  date: lit(date),
  pc: lit(pc),
  type: { type: 'uri', value: `${LR}/common/${type}` },
  new: lit(extra.new || 'false'),
  estate: { type: 'uri', value: `${LR}/common/${estate}` },
  cat: { type: 'uri', value: `${LR}/ppi/${cat}` },
  ...Object.fromEntries(Object.entries(extra).filter(([k]) => ['saon', 'paon', 'street', 'locality'].includes(k)).map(([k, v]) => [k, lit(v)])),
});
const STD = 'standardPricePaidTransaction';
const ADD = 'additionalPricePaidTransaction';

const BINDINGS = [
  row('A1', '975000', '2025-05-07', 'SE22 0AA', 'semi-detached', 'freehold', STD, { paon: '1', street: 'RYCOTT PATH' }),
  row('A2', '590000', '2025-03-28', 'SE22 0AE', 'flat-maisonette', 'leasehold', STD, { saon: 'FLAT 27', paon: 'MELFORD COURT', street: 'MELFORD ROAD' }),
  row('A3', '300000', '2025-03-01', 'SE22 0AE', 'flat-maisonette', 'leasehold', ADD, { saon: 'FLAT 2', paon: 'MELFORD COURT', street: 'MELFORD ROAD', new: 'true' }),
];

test('parseSparqlSales reads Land Registry rows', () => {
  const sales = parseSparqlSales(BINDINGS);
  assert.deepEqual(sales.map((s) => s.id), ['A1', 'A2', 'A3']);
  const flat = sales[1];
  assert.equal(flat.address, 'Flat 27, Melford Court, Melford Road');
  assert.equal(flat.type, 'F');
  assert.equal(flat.type_label, 'Flat / maisonette');
  assert.equal(flat.tenure, 'Leasehold');
  assert.equal(flat.url, 'http://landregistry.data.gov.uk/data/ppi/transaction/A2');
  assert.equal(sales[0].type, 'S');
  assert.equal(sales[0].tenure, 'Freehold');
  assert.equal(sales[2].standard, false);
  assert.equal(sales[2].new_build, true);
});

test('medians leave out non-market sales', () => {
  const stats = summarisePrices(parseSparqlSales(BINDINGS));
  assert.equal(stats.count, 3);
  assert.equal(stats.median_flat, 590000); // the additional-category sale is left out
  assert.equal(stats.median_house, 975000);
  assert.equal(summarisePrices([]).median, null);
  assert.equal(summarisePrices([{ standard: true, type: 'T', price: 100 }, { standard: true, type: 'T', price: 201 }]).median_house, 150);
});

test('tidy and formatAddress', () => {
  assert.equal(tidy("ST JAMES'S COURT"), "St James's Court");
  assert.equal(formatAddress({ saon: '', paon: '12A', street: 'LORDSHIP LANE' }), '12A Lordship Lane');
  assert.equal(formatAddress({ saon: 'FLAT 2', paon: '14-16', street: 'HIGH ST' }), 'Flat 2, 14-16 High St');
});

test('monthsAgo is the first of the month', () => {
  assert.equal(monthsAgo(new Date(2026, 11, 1), 24), '2024-12-01');
  assert.equal(monthsAgo(new Date(2026, 0, 15), 1), '2025-12-01');
  assert.equal(monthsAgo(new Date(2026, 2, 31), 14), '2025-01-01');
});

test('sampleCircle covers the radius', () => {
  const [lat, lng] = [51.45, -0.07];
  const pts = sampleCircle(lat, lng, 800, 200);
  assert.ok(pts.length <= 100);
  assert.ok(Math.max(...pts.map(([a, b]) => haversineM(lat, lng, a, b))) >= 790);
});

test('the SPARQL query lists the postcodes and the start date', () => {
  const q = salesQuery(['SW11 6PR', 'SW11 1BQ'], '2025-01-01');
  assert.match(q, /VALUES \?pc \{ "SW11 6PR" "SW11 1BQ" \}/);
  assert.match(q, /"2025-01-01"\^\^xsd:date/);
});

// --- recentSales with a stand-in for the network ------------------------------------

const SCHOOL = [51.4647, -0.1672];
function fakeNetwork({ postcodes, sparql = () => [] }) {
  const calls = { postcodes: 0, sparql: [] };
  const json = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
  const fetchFn = async (url, init) => {
    if (String(url).startsWith('https://api.postcodes.io/postcodes')) {
      calls.postcodes++;
      const geos = JSON.parse(init.body).geolocations;
      // Every sample point "finds" the same postcodes, as overlapping circles would.
      return json({ result: geos.map(() => ({ result: postcodes })) });
    }
    if (String(url).startsWith('https://landregistry.data.gov.uk/')) {
      const query = init.body.get('query');
      calls.sparql.push(query);
      return json({ results: { bindings: sparql(query) } });
    }
    throw new Error(`unexpected request ${url}`);
  };
  return { fetchFn, calls };
}

test('recentSales keeps sales within the radius, newest first, with distances', async () => {
  const near = { postcode: 'SW11 6PR', latitude: 51.4650, longitude: -0.1670 }; // ~35 m away
  const far = { postcode: 'SW11 9ZZ', latitude: 51.4800, longitude: -0.1672 }; // ~1.7 km away
  const { fetchFn, calls } = fakeNetwork({
    postcodes: [near, far],
    sparql: () => [
      row('N1', '500000', '2026-01-10', 'SW11 6PR', 'terraced', 'freehold', STD, { paon: '4', street: 'BELLEVILLE ROAD' }),
      row('N2', '650000', '2026-03-02', 'SW11 6PR', 'detached', 'freehold', STD, { paon: '9', street: 'BELLEVILLE ROAD' }),
      row('F1', '700000', '2026-02-02', 'SW11 9ZZ', 'terraced', 'freehold', STD, { paon: '1', street: 'FAR ROAD' }),
    ],
  });
  const out = await recentSales(...SCHOOL, 800, 24, { fetchFn, today: new Date(2026, 5, 15) });
  assert.equal(out.since, '2024-06-01');
  assert.deepEqual(out.sales.map((s) => s.id), ['N2', 'N1']); // newest first; the far postcode is dropped
  assert.equal(out.latest, '2026-03-02');
  assert.ok(out.sales[0].distance_m > 10 && out.sales[0].distance_m < 100);
  assert.equal(out.sales[0].lat, 51.465);
  assert.equal(out.stats.count, 2);
  assert.equal(out.radius_m, 800);
  assert.equal(calls.sparql.length, 1);
  assert.ok(calls.sparql[0].includes('"SW11 6PR"'));
  assert.ok(!calls.sparql[0].includes('SW11 9ZZ')); // only postcodes inside the radius are asked about
});

test('a sale returned twice is shown once', async () => {
  const dup = row('D1', '400000', '2026-01-01', 'SW11 6PR', 'flat-maisonette', 'leasehold', STD, { paon: '1', street: 'X ROAD' });
  const { fetchFn } = fakeNetwork({
    postcodes: [{ postcode: 'SW11 6PR', latitude: 51.465, longitude: -0.167 }],
    sparql: () => [dup, dup],
  });
  const out = await recentSales(...SCHOOL, 400, 12, { fetchFn, today: new Date(2026, 5, 15) });
  assert.equal(out.sales.length, 1);
});

test('the radius is capped and large areas are split into several lookups', async () => {
  const postcodes = Array.from({ length: 300 }, (_, i) => ({
    postcode: `SW11 ${1 + (i % 9)}${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + ((i * 7) % 26))}`,
    latitude: 51.4647 + (i % 20) * 0.0002,
    longitude: -0.1672 + Math.floor(i / 20) * 0.0002,
  }));
  const unique = [...new Map(postcodes.map((p) => [p.postcode, p])).values()];
  const { fetchFn, calls } = fakeNetwork({ postcodes: unique });
  const out = await recentSales(...SCHOOL, 99999, 12, { fetchFn, today: new Date(2026, 5, 15) });
  assert.equal(out.radius_m, MAX_RADIUS_M);
  assert.ok(calls.postcodes >= 2, 'a mile-wide circle needs more than 100 sample points');
  assert.equal(calls.sparql.length, Math.ceil(unique.length / 120));
  assert.equal(out.sales.length, 0);
  assert.equal(out.latest, null);
});

test('a failing service gives a readable error', async () => {
  const down = async () => ({ ok: false, status: 503, json: async () => ({}) });
  await assert.rejects(
    recentSales(...SCHOOL, 400, 12, { fetchFn: down }),
    /Could not reach the open data services: postcodes\.io returned 503/,
  );
  const lrDown = async (url) =>
    String(url).includes('postcodes.io')
      ? { ok: true, status: 200, json: async () => ({ result: [{ result: [{ postcode: 'SW11 6PR', latitude: 51.465, longitude: -0.167 }] }] }) }
      : { ok: false, status: 500, json: async () => ({}) };
  await assert.rejects(recentSales(...SCHOOL, 400, 12, { fetchFn: lrDown }), /Land Registry returned 500/);
});

test('postcodes that are not shaped like postcodes are never put in a query', async () => {
  const { fetchFn, calls } = fakeNetwork({
    postcodes: [
      { postcode: 'SW11 6PR', latitude: 51.465, longitude: -0.167 },
      { postcode: '" } DROP', latitude: 51.465, longitude: -0.167 },
    ],
  });
  await recentSales(...SCHOOL, 400, 12, { fetchFn });
  assert.ok(calls.sparql[0].includes('"SW11 6PR"'));
  assert.ok(!calls.sparql[0].includes('DROP'));
});

test('sales at one postcode share a dot, priced at the median of its market sales', () => {
  const at = (id, postcode, price, standard = true) => ({ id, postcode, price, standard, lat: 51.4, lng: -0.1 });
  const groups = salesByPostcode([at('a', 'SE22 0AE', 590000), at('b', 'SE22 0AA', 975000), at('c', 'SE22 0AE', 10000, false), at('d', 'SE22 0AE', 610000)]);
  assert.deepEqual(groups.map((g) => g.postcode), ['SE22 0AE', 'SE22 0AA']);
  assert.deepEqual(groups[0].sales.map((s) => s.id), ['a', 'c', 'd']); // the order given
  assert.equal(groups[0].price, 600000); // the non-market sale is left out of the median
  assert.equal(groups[0].lat, 51.4);
  assert.equal(salesByPostcode([at('e', 'SE22 0AB', 300000, false)])[0].price, 300000); // unless there is nothing else
  assert.deepEqual(salesByPostcode([]), []);
});

test('sold-price dots grow as the map zooms in', () => {
  const radii = [10, 13, 14, 15, 16, 18].map(saleDotRadius);
  assert.deepEqual([...radii].sort((a, b) => a - b), radii);
  assert.ok(radii[0] <= 2.5 && radii.at(-1) >= 6);
});

test('prices by type count every sale and take the median of market sales', () => {
  const rows = pricesByType(parseSparqlSales(BINDINGS));
  assert.deepEqual(rows.map((r) => [r.code, r.count, r.market, r.median]), [['S', 1, 1, 975000], ['F', 2, 1, 590000]]);
  assert.equal(rows[1].label, 'Flat / maisonette');
  assert.equal(pricesByType([{ type: 'D', price: 5, standard: false }])[0].median, null);
  assert.deepEqual(pricesByType([]), []);
});
