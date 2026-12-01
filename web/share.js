// Share links: a list of schools carried in the URL itself, so there is nothing to host.
//   https://example.github.io/schoolside/#schools=100006,137005,100041
// The part after the # never goes to a server, and the order is kept (it numbers the pins).

export const MAX_SHARED = 200;

/** A link to `base` (a page address, with or without a hash) that carries these URNs. */
export function buildShareUrl(base, urns) {
  return `${String(base).split('#')[0]}#schools=${urns.join(',')}`;
}

/**
 * The URNs in a `#schools=...` hash, in order and without repeats, or null if the hash is not
 * a share link (or carries nothing usable). Anything that is not a plain URN is ignored.
 */
export function parseShareHash(hash) {
  const m = /^#schools=(.*)$/.exec(String(hash || ''));
  if (!m) return null;
  const urns = [];
  for (const part of m[1].split(',')) {
    if (!/^\d{1,7}$/.test(part.trim())) continue;
    const urn = Number(part);
    if (urn > 0 && !urns.includes(urn)) urns.push(urn);
    if (urns.length >= MAX_SHARED) break;
  }
  return urns.length ? urns : null;
}
