// Seven made-up London schools, the same ones the Python tests use.

export function makeSchool(urn, name, { la = 'Camden', postcode = 'NW3 1AA', lat = 51.55, lng = -0.17, ...extra } = {}) {
  return {
    urn,
    name,
    la,
    type: 'Community school',
    type_group: 'Local authority maintained schools',
    phase: 'Primary',
    phase_group: 'Primary',
    age_low: 4,
    age_high: 11,
    gender: 'Mixed',
    religion: null,
    admissions: null,
    nursery: null,
    sixth_form: null,
    pupils: 400,
    capacity: 420,
    fsm_pct: 12.5,
    street: 'High Street',
    locality: null,
    address3: null,
    town: 'London',
    postcode,
    website: null,
    phone: null,
    head: null,
    trust: null,
    ward: null,
    inspectorate: null,
    lat,
    lng,
    ofsted: null,
    admission: { kind: 'council', summary: '', points: [], apply: [], council: la },
    links: { gias: `https://example.test/${urn}`, performance: `https://example.test/p/${urn}`, profile: `https://example.test/s/${urn}` },
    ...extra,
  };
}

export function schools() {
  return [
    makeSchool(100001, 'Hampstead Parochial Church of England Primary School', { postcode: 'NW3 6PG' }),
    makeSchool(100002, 'Hampstead School', { postcode: 'NW2 3RT', phase_group: 'Secondary' }),
    makeSchool(100003, "St Mary's CofE Primary School", { la: 'Barnet', postcode: 'N3 1BT' }),
    makeSchool(100004, "St Mary's CofE Primary School", { la: 'Islington', postcode: 'N1 2BH' }),
    makeSchool(100005, "James Allen's Girls' School", {
      la: 'Southwark',
      postcode: 'SE22 8TE',
      type_group: 'Independent schools',
      inspectorate: 'ISI',
    }),
    makeSchool(100006, 'Belleville Primary School', {
      la: 'Wandsworth',
      postcode: 'SW11 6PR',
      lat: 51.4647,
      lng: -0.1672,
      ofsted: { headline: 'Outstanding', level: 5 },
    }),
    makeSchool(100007, 'Graveney School', { la: 'Wandsworth', postcode: 'SW17 9BU', phase_group: 'Secondary' }),
  ];
}

export const payload = () => ({
  meta: { schools: 7, gias_date: '2026-11-30', ofsted_as_at: '31 October 2026', warnings: [] },
  schools: schools(),
});

/** A Storage stand-in. */
export function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
    dump: () => Object.fromEntries(data),
  };
}
