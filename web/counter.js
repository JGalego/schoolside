// A visit counter that sets no cookies and stores nothing in the browser. Off until configured.
//
// To turn it on, make a free site at https://www.goatcounter.com and put its address below,
// such as 'https://mycode.goatcounter.com/count'. Each page load then asks for a one-pixel
// picture from that address, saying which page it was and, if the visitor came from another
// site, that site's name. No script of GoatCounter's runs here, and what comes after "?" or
// "#" in an address (where a shared list of schools is) is never sent.
export const COUNTER = 'https://schoolside.goatcounter.com/count';

const LOCAL = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/;

/**
 * The address to ask for to count this page, or null when it should not be counted: no counter
 * is set up, this is a local copy, the browser asks not to be tracked, or it is a robot.
 */
export function counterUrl(endpoint, { location, referrer = '', navigator = {}, nonce = Date.now() } = {}) {
  if (!endpoint?.startsWith('https://') || !location) return null;
  if (!/^https?:$/.test(location.protocol) || LOCAL.test(location.hostname)) return null;
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl || navigator.webdriver) return null;
  const url = new URL(endpoint);
  url.searchParams.set('p', location.pathname.replace(/index\.html$/, ''));
  try {
    const from = new URL(referrer);
    if (/^https?:$/.test(from.protocol) && from.hostname !== location.hostname) url.searchParams.set('r', from.hostname);
  } catch {
    /* no referrer, or not an address */
  }
  url.searchParams.set('rnd', String(nonce)); // so that no cache answers instead
  return url.href;
}

/** Count this page, if a counter is set up, and say so where the page has a place for it. */
export function countVisit(endpoint, { document, location, navigator, Image }) {
  if (!endpoint) return false;
  for (const note of document.querySelectorAll('[data-counter-note]')) note.hidden = false;
  const src = counterUrl(endpoint, { location, navigator, referrer: document.referrer });
  if (!src) return false;
  const pixel = new Image();
  pixel.referrerPolicy = 'no-referrer';
  pixel.src = src;
  return true;
}

if (typeof document !== 'undefined') countVisit(COUNTER, window);
