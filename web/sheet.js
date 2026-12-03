// On a narrow screen the map fills the page and the list is a sheet along the bottom that can be
// pulled up or down. It rests at one of three heights. The arithmetic touches nothing on the
// page, so the tests can run it under Node.

export const SNAPS = ['peek', 'half', 'full'];
const SAYS = { peek: 'Show more of the list', half: 'Show the whole list', full: 'Show more of the map' };

/** The sheet's height at each resting place, for a page `total` pixels high under the top bar. */
export function heights(total) {
  const peek = Math.min(112, Math.round(total / 2));
  return { peek, half: Math.max(peek, Math.round(total * 0.55)), full: Math.max(total - 64, Math.round(total * 0.7)) };
}

/** Where a drag should come to rest: nearest to where the sheet was heading. `velocity` is pixels a millisecond, upwards. */
export function settle(height, velocity, at) {
  const heading = height + velocity * 180;
  return SNAPS.reduce((best, snap) => (Math.abs(at[snap] - heading) < Math.abs(at[best] - heading) ? snap : best));
}

/** Where a tap on the handle takes the sheet. */
export const tapped = (snap) => ({ peek: 'half', half: 'full', full: 'half' })[snap];

/** One step up (`by` 1) or down (-1), stopping at the ends. */
export const stepped = (snap, by) => SNAPS[Math.max(0, Math.min(SNAPS.length - 1, SNAPS.indexOf(snap) + by))];

/**
 * The sheet itself. It sets `--sheet` on the layout, which the stylesheet uses on narrow
 * screens only, and calls `onResize` whenever the map's size may have changed.
 *
 *   layout, sidebar, handle  the elements
 *   media                    a MediaQueryList that matches when the sheet is in use
 */
export function createSheet({ layout, sidebar, handle, media, onResize }) {
  let snap = 'half';
  let drag = null;
  let dragged = false;

  function apply() {
    if (media.matches) {
      layout.style.setProperty('--sheet', `${heights(layout.clientHeight)[snap]}px`);
      layout.dataset.sheet = snap;
      handle.setAttribute('aria-label', SAYS[snap]);
    } else {
      layout.style.removeProperty('--sheet');
      delete layout.dataset.sheet;
    }
    onResize();
  }

  function set(next) {
    snap = next;
    apply();
  }

  handle.addEventListener('pointerdown', (e) => {
    dragged = false;
    drag = { from: e.clientY, height: sidebar.getBoundingClientRect().height, y: e.clientY, t: e.timeStamp, velocity: 0 };
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (Math.abs(drag.from - e.clientY) > 6) dragged = true;
    if (!dragged) return;
    const at = heights(layout.clientHeight);
    if (e.timeStamp > drag.t) drag.velocity = (drag.y - e.clientY) / (e.timeStamp - drag.t);
    Object.assign(drag, { y: e.clientY, t: e.timeStamp });
    layout.style.setProperty('--sheet', `${Math.max(at.peek, Math.min(at.full, drag.height + drag.from - e.clientY))}px`);
    onResize();
  });
  const release = (e) => {
    if (!drag) return;
    const { velocity, t } = drag;
    drag = null;
    if (!dragged) return;
    // A finger that came to rest before lifting was not flicking.
    set(settle(sidebar.getBoundingClientRect().height, e.timeStamp - t > 80 ? 0 : velocity, heights(layout.clientHeight)));
  };
  handle.addEventListener('pointerup', release);
  handle.addEventListener('pointercancel', release);
  handle.addEventListener('click', () => {
    if (!dragged) set(tapped(snap)); // the click that ends a drag is not a tap
    dragged = false;
  });
  handle.addEventListener('keydown', (e) => {
    const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    set(stepped(snap, by));
  });

  new ResizeObserver(apply).observe(layout);
  media.addEventListener('change', apply);
  apply();

  return {
    set,
    snap: () => snap,
    /** Make sure the map can be seen: a sheet covering nearly all of it comes down to half. */
    showMap() {
      if (media.matches && snap === 'full') set('half');
    },
  };
}
