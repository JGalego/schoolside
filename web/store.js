// The user's school list. It lives in this browser only (localStorage), so there is no account
// and nothing is sent anywhere. If storage is blocked (some private modes) it still works for
// the current visit.

const KEY = 'schoolside-shortlist';

export class Shortlist {
  /** @param {Storage | null} storage  defaults to localStorage when the browser allows it */
  constructor(storage = defaultStorage()) {
    this.storage = storage;
    this.items = this.#read();
  }

  #read() {
    try {
      const parsed = JSON.parse(this.storage?.getItem(KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter((x) => Number.isInteger(x?.urn)) : [];
    } catch {
      return [];
    }
  }

  #write() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.items));
    } catch {
      /* storage full or blocked: keep going in memory */
    }
  }

  /** URNs in the order they were added. */
  urns() {
    return this.items.map((x) => x.urn);
  }

  has(urn) {
    return this.items.some((x) => x.urn === urn);
  }

  /** Add a school; returns false if it was already on the list. */
  add(urn) {
    if (this.has(urn)) return false;
    this.items.push({ urn, added_at: Date.now() });
    this.#write();
    return true;
  }

  /**
   * Move a school to position `index` (0 is first); the others keep their order around it.
   * Returns false if it was not on the list or is already there.
   */
  move(urn, index) {
    const from = this.items.findIndex((x) => x.urn === urn);
    const to = Math.max(0, Math.min(this.items.length - 1, Math.trunc(index)));
    if (from < 0 || Number.isNaN(to) || from === to) return false;
    const [item] = this.items.splice(from, 1);
    this.items.splice(to, 0, item);
    this.#write();
    return true;
  }

  /** Remove a school; returns false if it was not on the list. */
  remove(urn) {
    const before = this.items.length;
    this.items = this.items.filter((x) => x.urn !== urn);
    if (this.items.length === before) return false;
    this.#write();
    return true;
  }
}

const NOTES_KEY = 'schoolside-notes';
export const MAX_NOTE = 2000;

/**
 * What the user has jotted down about each school. Like the list, it stays in this browser: it
 * is not part of a share link and is sent nowhere.
 */
export class Notes {
  constructor(storage = defaultStorage()) {
    this.storage = storage;
    this.items = {};
    try {
      const parsed = JSON.parse(storage?.getItem(NOTES_KEY) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [urn, text] of Object.entries(parsed)) {
          if (/^\d+$/.test(urn) && typeof text === 'string' && text.trim()) this.items[urn] = text.slice(0, MAX_NOTE);
        }
      }
    } catch {
      /* damaged: start again */
    }
  }

  get(urn) {
    return this.items[urn] || '';
  }

  /** Keep a note; an empty one is forgotten. */
  set(urn, text) {
    const note = String(text ?? '').slice(0, MAX_NOTE);
    if (note.trim()) this.items[urn] = note;
    else delete this.items[urn];
    try {
      this.storage?.setItem(NOTES_KEY, JSON.stringify(this.items));
    } catch {
      /* storage full or blocked: keep going in memory */
    }
  }
}

function defaultStorage() {
  try {
    const s = globalThis.localStorage;
    s.getItem(KEY); // throws when access is denied
    return s;
  } catch {
    return null;
  }
}

const SEEN_KEY = 'schoolside-seen';

/**
 * What each school on the list looked like at the last visit, for the "new since your last
 * visit" note: `{ [urn]: { at: 'YYYY-MM-DD', snap } }`, where `snap` comes from changes.js.
 */
export class Seen {
  constructor(storage = defaultStorage()) {
    this.storage = storage;
    this.items = {};
    try {
      const parsed = JSON.parse(storage?.getItem(SEEN_KEY) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [urn, kept] of Object.entries(parsed)) {
          if (/^\d+$/.test(urn) && kept && typeof kept.snap === 'object' && kept.snap) this.items[urn] = { at: typeof kept.at === 'string' ? kept.at : '', snap: kept.snap };
        }
      }
    } catch {
      /* damaged: start again */
    }
  }

  get(urn) {
    return this.items[urn] || null;
  }

  /** Remember how a school looks today. */
  keep(urn, snap, at) {
    this.items[urn] = { at, snap };
  }

  /** Forget the schools that are no longer on the list, then write everything down. */
  save(urns) {
    const listed = new Set([...urns].map(String));
    for (const urn of Object.keys(this.items)) if (!listed.has(urn)) delete this.items[urn];
    try {
      this.storage?.setItem(SEEN_KEY, JSON.stringify(this.items));
    } catch {
      /* storage full or blocked: keep going in memory */
    }
  }
}

const EXAMPLE_KEY = 'schoolside-example';
/** The schools "Try an example list" puts on an empty list: neighbours in south London, of several kinds. */
export const EXAMPLE_SCHOOLS = [137005, 137563, 137093, 100625, 100530];

/** Which schools on the list came from the example, until they are cleared or kept. */
export class ExampleMark {
  constructor(storage = defaultStorage()) {
    this.storage = storage;
    this.items = [];
    try {
      const parsed = JSON.parse(storage?.getItem(EXAMPLE_KEY) || '[]');
      if (Array.isArray(parsed)) this.items = parsed.filter(Number.isInteger);
    } catch {
      /* damaged: forget it */
    }
  }

  urns() {
    return [...this.items];
  }

  /** Remember these as the example's; none at all forgets it. */
  set(urns) {
    this.items = [...urns];
    try {
      this.storage?.setItem(EXAMPLE_KEY, JSON.stringify(this.items));
    } catch {
      /* storage full or blocked: keep going in memory */
    }
  }
}
