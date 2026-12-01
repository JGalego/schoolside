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

  /** Remove a school; returns false if it was not on the list. */
  remove(urn) {
    const before = this.items.length;
    this.items = this.items.filter((x) => x.urn !== urn);
    if (this.items.length === before) return false;
    this.#write();
    return true;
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
