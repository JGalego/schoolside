// Everything the page used to ask a server for, done in the browser: searching schools,
// the user's list, importing a pasted list, map points and sold prices.

import { recentSales, METRES_PER_MILE } from './homes.js';
import { SchoolMatcher } from './matching.js';
import { urnsFromCompareLink } from './profiles.js';
import { Shortlist } from './store.js';

const DATA_URL = new URL('data/', import.meta.url);

const lite = (s) => ({
  urn: s.urn,
  name: s.name,
  phase_group: s.phase_group,
  type: s.type,
  la: s.la,
  postcode: s.postcode,
  ofsted_headline: s.ofsted?.headline ?? null,
  ofsted_level: s.ofsted?.level ?? null,
});

export class SchoolData {
  /**
   * @param {{ meta: object, schools: object[] }} payload  the contents of data/schools.json
   * @param {Shortlist} shortlist
   */
  constructor(payload, shortlist = new Shortlist(), { fetchFn } = {}) {
    this.meta = payload.meta;
    this.schools = new Map(payload.schools.map((s) => [s.urn, s]));
    this.matcher = new SchoolMatcher(payload.schools);
    this.shortlist = shortlist;
    this.fetchFn = fetchFn;
  }

  search(q, limit = 8) {
    return this.matcher.search(q, limit).map((m) => ({
      ...lite(this.schools.get(m.urn)),
      score: Math.min(100, m.score),
      added: this.shortlist.has(m.urn),
    }));
  }

  /** The user's schools in the order added; `missing` are URNs no longer in the register. */
  list() {
    const urns = this.shortlist.urns();
    return {
      schools: urns.filter((u) => this.schools.has(u)).map((u) => this.schools.get(u)),
      missing: urns.filter((u) => !this.schools.has(u)),
    };
  }

  add(urn) {
    const school = this.schools.get(urn);
    if (!school) throw new Error(`No open London school with URN ${urn}`);
    return { added: this.shortlist.add(urn), school };
  }

  /** Put a school at position `index` in the list (0 is first). The list's order is your order of preference. */
  move(urn, index) {
    // Positions count the schools on show, so step over any saved URN the register no longer has.
    const shown = this.list().schools.map((s) => s.urn);
    const all = this.shortlist.urns();
    const at = Math.max(0, Math.min(shown.length - 1, index));
    return this.shortlist.move(urn, all.indexOf(shown[at]));
  }

  remove(urn) {
    if (!this.shortlist.remove(urn)) throw new Error('That school is not on your list');
    return { removed: urn };
  }

  has(urn) {
    return this.shortlist.has(urn);
  }

  /** Add several schools at once (a shared link). Unknown URNs, such as closed schools, are skipped. */
  addMany(urns) {
    const result = { added: [], already: [], unknown: [] };
    for (const urn of urns) {
      if (!this.schools.has(urn)) result.unknown.push(urn);
      else if (this.shortlist.add(urn)) result.added.push(urn);
      else result.already.push(urn);
    }
    return result;
  }

  /** Add every recognisable school in a pasted list; report the rest with suggestions. */
  importText(text) {
    const results = [];
    const seen = new Set();
    // A comparison link names several schools: treat it as one "URN n" line for each.
    const lines = String(text)
      .split(/\r?\n/)
      .flatMap((l) => {
        const urns = urnsFromCompareLink(l);
        return urns.length ? urns.map((u) => `URN ${u}`) : [l];
      });
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || seen.has(line.toLowerCase())) continue;
      seen.add(line.toLowerCase());
      const [outcome, matches] = this.matcher.resolve(line);
      const entry = { line, status: outcome };
      if (outcome === 'matched') {
        const urn = matches[0].urn;
        entry.status = this.shortlist.add(urn) ? 'added' : 'already';
        entry.school = lite(this.schools.get(urn));
      } else {
        entry.candidates = matches.map((m) => ({ ...lite(this.schools.get(m.urn)), score: Math.min(100, m.score) }));
      }
      results.push(entry);
    }
    return { results };
  }

  /** One line per school, in a form "Paste a list of schools" understands (the URN pins it down). */
  exportText() {
    return this.list()
      .schools.map((s) => `${s.name}, ${s.la} (URN ${s.urn})`)
      .join('\n');
  }

  /** Every London school with a location, for the "show all schools" layer. */
  mapPoints() {
    const points = [];
    for (const s of this.schools.values()) {
      if (s.lat == null) continue;
      points.push({
        urn: s.urn,
        name: s.name,
        la: s.la,
        lat: s.lat,
        lng: s.lng,
        phase_group: s.phase_group,
        type_group: s.type_group,
        religion: s.religion,
        gender: s.gender,
        ofsted_level: s.ofsted?.level ?? null,
      });
    }
    return points;
  }

  async salesNear(urn, radiusMiles, months) {
    const school = this.schools.get(urn);
    if (!school) throw new Error('Unknown school');
    if (school.lat == null) throw new Error('This school has no recorded location');
    return recentSales(school.lat, school.lng, radiusMiles * METRES_PER_MILE, months, { fetchFn: this.fetchFn });
  }
}

async function getJson(name) {
  const res = await fetch(new URL(name, DATA_URL));
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}

export async function loadSchoolData() {
  return new SchoolData(await getJson('schools.json'));
}

/** Borough rent figures built by `just build` (state is 'ready', or 'error' with a message). */
export const loadRentFigures = () => getJson('rents.json');
