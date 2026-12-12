// On a narrow screen the map fills the page and the list is a sheet along the bottom that can be
// pulled up or down. It rests at one of three heights. The arithmetic touches nothing on the
// page, so the tests can run it under Node.
//
// A phone held sideways is too short for that: there the list stands beside the map, and a tab
// on its edge puts it away and brings it back.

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
 * Whether a finger on the list moves the sheet, or scrolls the list inside it. `dy` is how far
 * the finger has gone down the screen (up is negative), and `scrolled` whether anything under it
 * is scrolled away from its top.
 *
 * At its lowest the sheet shows too little of the list to scroll, so any pull moves it. Higher
 * up, the list scrolls as lists do, and only a pull down on a list that is already at its top
 * takes the sheet down with it.
 */
export const grabs = (snap, dy, scrolled) => snap === 'peek' || (dy > 0 && !scrolled);

const SLOP = 6; // how far a finger travels before it is dragging and not tapping
const GLIDE_MS = 240; // matches the transition in styles.css

/**
 * The sheet itself. It sets `--sheet` on the layout, which the stylesheet uses on narrow
 * screens only, and calls `onResize` whenever the map's size may have changed.
 *
 *   layout, sidebar, handle  the elements
 *   media                    a MediaQueryList that matches when the sheet is in use
 *   side, tab                a MediaQueryList that matches when the list stands beside the map
 *                            instead, and the button on its edge that puts it away
 */
export function createSheet({ layout, sidebar, handle, media, side, tab, onResize }) {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let snap = 'half';
  let applied = null; // what apply() last did, so that asking for the same again costs nothing
  let move = null; // while the sheet is on the move: { at, now, target, timer }

  function apply() {
    if (move) {
      if (media.matches) return; // it says where it is when it lands
      drop();
    }
    const px = media.matches ? heights(layout.clientHeight)[snap] : null;
    const now = `${snap} ${px}`;
    if (now === applied) return;
    applied = now;
    if (media.matches) {
      layout.style.setProperty('--sheet', `${px}px`);
      layout.dataset.sheet = snap;
      handle.setAttribute('aria-label', SAYS[snap]);
    } else {
      layout.style.removeProperty('--sheet');
      delete layout.dataset.sheet;
    }
    onResize();
  }

  // Beside the map, the list is either there or put away: with no height to share, it is the
  // width that goes to the map.
  let away = false;
  function stow(next) {
    const was = away;
    away = Boolean(next) && side.matches;
    if (away) layout.dataset.list = 'away';
    else delete layout.dataset.list;
    tab.setAttribute('aria-expanded', String(!away));
    tab.setAttribute('aria-label', away ? 'Show the list' : 'Hide the list');
    if (away !== was) onResize();
  }
  tab.addEventListener('click', () => stow(!away));
  side.addEventListener('change', () => stow(false));
  stow(false);

  /** Go to a resting place at once. Whatever asks to see the list brings it back, if it was put away. */
  function set(next) {
    if (away && next !== 'peek') stow(false);
    if (move) drop();
    snap = next;
    apply();
  }

  // On the move the sheet is as tall as it gets and is pushed down by a transform, with the map
  // reaching down behind it. So a finger dragging it lays nothing out again, and the map is
  // only resized (and redrawn, every dot of it) when the move begins and when it ends.
  const bottoms = () => layout.querySelectorAll('.map-wrap .leaflet-bottom');

  function place(height) {
    move.now = Math.max(move.at.peek, Math.min(move.at.full, height));
    sidebar.style.transform = `translateY(${move.at.full - move.now}px)`;
    for (const el of bottoms()) el.style.transform = `translateY(${-move.now}px)`; // the key and the credits ride on its top edge
  }

  function lift() {
    if (move) {
      if (!move.timer) return;
      land(move.target); // caught on its way somewhere: it starts again from there
    }
    const at = heights(layout.clientHeight);
    move = { at, now: at[snap], target: snap, timer: null };
    layout.style.setProperty('--sheet', `${at.full}px`);
    layout.classList.add('dragging');
    place(move.now);
    applied = null;
    onResize();
  }

  /** Leave the moving state, without going anywhere. */
  function drop() {
    clearTimeout(move.timer);
    move = null;
    layout.classList.remove('dragging', 'settling');
    sidebar.style.transform = '';
    for (const el of bottoms()) el.style.transform = '';
  }

  function land(next) {
    drop();
    snap = next;
    apply();
  }

  /** Go to a resting place smoothly (or at once, for those who have asked for less motion). */
  function glide(next) {
    if (!media.matches || calm.matches) return move ? land(next) : set(next);
    lift();
    if (move.now === move.at[next]) return land(next);
    sidebar.getBoundingClientRect(); // so that the slide starts from where the sheet is now
    layout.classList.add('settling');
    move.target = next;
    place(move.at[next]);
    move.timer = setTimeout(() => land(next), GLIDE_MS + 30);
  }

  // A finger (or a mouse) on the handle.
  let drag = null;
  let dragged = false;
  handle.addEventListener('pointerdown', (e) => {
    dragged = false;
    drag = { from: e.clientY, y: e.clientY, t: e.timeStamp, velocity: 0 };
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!dragged) {
      if (Math.abs(drag.from - e.clientY) <= SLOP) return;
      dragged = true;
      lift();
      Object.assign(drag, { from: e.clientY, height: move.now }); // from here, so that it does not jump
    }
    if (e.timeStamp > drag.t) drag.velocity = (drag.y - e.clientY) / (e.timeStamp - drag.t);
    Object.assign(drag, { y: e.clientY, t: e.timeStamp });
    place(drag.height + drag.from - e.clientY);
  });
  const release = (e) => {
    if (!drag) return;
    const { velocity, t } = drag;
    drag = null;
    if (!dragged || !move) return;
    // A finger that came to rest before lifting was not flicking.
    glide(settle(move.now, e.timeStamp - t > 80 ? 0 : velocity, move.at));
  };
  handle.addEventListener('pointerup', release);
  handle.addEventListener('pointercancel', release);
  handle.addEventListener('click', () => {
    if (!dragged) glide(tapped(move ? move.target : snap)); // the click that ends a drag is not a tap
    dragged = false;
  });
  handle.addEventListener('keydown', (e) => {
    const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    set(stepped(snap, by));
  });

  // A finger on the list itself (see `grabs`). Touch events, since only they can still call
  // off the scroll that the browser is about to start.
  const scrolledUnder = (target) => {
    for (let el = target; el && el !== layout; el = el.parentElement) if (el.scrollTop > 0) return true;
    return false;
  };
  let pull = null;
  sidebar.addEventListener('touchstart', (e) => {
    pull = null;
    if (!media.matches || e.touches.length !== 1 || handle.contains(e.target)) return;
    const { clientX: x, clientY: y } = e.touches[0];
    pull = { x, y, target: e.target, going: false };
  }, { passive: true });
  sidebar.addEventListener('touchmove', (e) => {
    if (!pull) return;
    const { clientX: x, clientY: y } = e.touches[0];
    if (!pull.going) {
      const [dx, dy] = [x - pull.x, y - pull.y];
      if (Math.abs(dx) <= SLOP && Math.abs(dy) <= SLOP) return;
      if (e.touches.length !== 1 || !e.cancelable || Math.abs(dx) > Math.abs(dy) || !grabs(move ? move.target : snap, dy, scrolledUnder(pull.target))) {
        pull = null; // the list's to scroll
        return;
      }
      lift();
      Object.assign(pull, { going: true, from: y, height: move.now, last: y, t: e.timeStamp, velocity: 0 });
    }
    if (e.cancelable) e.preventDefault();
    if (e.timeStamp > pull.t) pull.velocity = (pull.last - y) / (e.timeStamp - pull.t);
    Object.assign(pull, { last: y, t: e.timeStamp });
    place(pull.height + pull.from - y);
  }, { passive: false });
  const letGo = (e) => {
    if (!pull) return;
    const { going, velocity, t } = pull;
    pull = null;
    if (going && move) glide(settle(move.now, e.timeStamp - t > 80 ? 0 : velocity, move.at));
  };
  sidebar.addEventListener('touchend', letGo);
  sidebar.addEventListener('touchcancel', letGo);

  new ResizeObserver(apply).observe(layout);
  media.addEventListener('change', apply);
  apply();

  return {
    set,
    glide,
    snap: () => (move ? move.target : snap),
    /** Whether the page has a sheet at all just now. */
    inUse: () => media.matches,
    /** Make sure the map can be seen: a sheet covering nearly all of it comes down to half. */
    showMap() {
      if (media.matches && (move ? move.target : snap) === 'full') set('half');
    },
  };
}
