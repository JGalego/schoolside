// A search-as-you-type field for places (see places.js): suggestions in a drop-down that works
// from the keyboard. The commute panel uses it for home and work, and the school finder for
// "schools near this street".

import { searchPlaces } from './places.js';

/**
 * Wire up an `<input>` and the `<ul>` that shows its suggestions.
 * `onChoose(place)` gets `{ name, detail, lat, lng }` once one is picked.
 */
export function placeField({ input, list, esc, onChoose, search = searchPlaces, delayMs = 400 }) {
  let timer;
  let seq = 0; // bumped on every keystroke and choice, so a late answer is dropped
  let found = [];
  let active = 0;

  const hide = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  };
  const show = (message) => {
    list.innerHTML = message
      ? `<li class="suggestion-empty">${esc(message)}</li>`
      : found.map((p, i) => `<li class="suggestion" role="option" data-i="${i}" aria-selected="${i === active}"><div class="s-main"><div class="s-name">${esc(p.name)}</div><div class="s-sub">${esc(p.detail)}</div></div></li>`).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  const choose = (p) => {
    if (!p) return;
    seq++;
    hide();
    input.value = '';
    found = [];
    onChoose(p);
  };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    const mine = ++seq;
    found = [];
    if (q.length < 3) return hide();
    timer = setTimeout(async () => {
      try {
        const places = await search(q);
        if (mine !== seq) return;
        found = places;
        active = 0;
        show(found.length ? null : 'Nothing found. Try a postcode, or pick on the map.');
      } catch (e) {
        if (mine === seq) show(e.message);
      }
    }, delayMs);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return hide();
    if (!found.length || list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length;
      show();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(found[active]);
    }
  });
  input.addEventListener('blur', () => setTimeout(hide, 150));
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('.suggestion');
    if (!li) return;
    e.preventDefault();
    choose(found[Number(li.dataset.i)]);
  });
}
