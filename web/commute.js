// The commute interface: pinning home and work, planning home -> school -> work for the open
// school, putting the list in order of journey time, and drawing it all on the map.

import { JourneyClient, PREFERENCES, best, clock, minutesBetween, nextWeekday, planCommute, quickTrip, trip } from './journey.js';
import { KINDS, Places, placeAt, searchPlaces } from './places.js';

const LABELS = { home: 'Home', work: 'Work' };
const MODE_COLOURS = { walking: '#18212d', bus: '#dc241f', tube: '#003688', dlr: '#00a4a7', 'elizabeth-line': '#6950a1', overground: '#ee7c0e', tram: '#5fb526', 'national-rail': '#7a1f5c' };
const MODE_NAMES = { walking: 'Walk', bus: 'Bus', tube: 'Tube', dlr: 'DLR', 'elizabeth-line': 'Elizabeth line', overground: 'Overground', tram: 'Tram', 'national-rail': 'Train' };

export const DEFAULTS = { schoolTime: '08:30', dropMinutes: 5, commutePref: 'fastest', useBus: true, useRail: true, useNationalRail: false, commuteOpen: false };

/**
 * @param {object} app  what this needs from the rest of the page: the map, the
 *   saved preferences, the schools on the list, and a few helpers.
 */
export function createCommute({ map, prefs, savePrefs, schools, selected, select, esc, toast }) {
  const places = new Places();
  const client = new JourneyClient();
  const layer = L.layerGroup().addTo(map);
  // A pane of its own keeps the journey above the sold-price and school dots. It takes no
  // clicks, so everything under it still works.
  map.createPane('journey');
  Object.assign(map.getPane('journey').style, { zIndex: 420, pointerEvents: 'none' });
  const renderer = L.svg({ pane: 'journey', padding: 0.5 });
  const pins = {};
  let date = nextWeekday();
  let picking = null; // 'home' or 'work' while waiting for a click on the map
  let plan = null; // { urn, status, data, error, pick: { toSchool, toWork } }
  let ranking = null; // { status, rows, done, total }
  let generation = 0; // bumped when places or settings change, to drop late answers
  let lineColours = {};

  const $ = (sel) => document.querySelector(sel);
  const settings = () => ({
    date,
    time: prefs.schoolTime,
    dropMinutes: Number(prefs.dropMinutes),
    preference: prefs.commutePref,
    bus: prefs.useBus,
    rail: prefs.useRail,
    nationalRail: prefs.useNationalRail,
  });
  const dayLabel = () => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const money = (pence) => `£${(pence / 100).toFixed(2)}`;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  client.onWait = (seconds) => {
    if (ranking?.status === 'loading') {
      ranking.wait = seconds;
      renderRanking();
    }
    if (plan?.status === 'loading') {
      plan.wait = seconds;
      renderSection();
    }
  };

  // The Tube map data carries TfL's line colours; journeys use them when they can be had.
  fetch(new URL('tube.json', import.meta.url))
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      lineColours = Object.fromEntries(Object.entries(d?.lines || {}).map(([id, l]) => [id, l.colour]));
    })
    .catch(() => {});
  const colourOf = (leg) => lineColours[leg.line] || MODE_COLOURS[leg.mode] || '#6f7d91';

  // --- places ---------------------------------------------------------------------

  function setPlace(kind, place) {
    places.set(kind, place);
    drawPin(kind);
    changed();
  }

  /** Places or settings changed: old journeys no longer apply. */
  function changed() {
    generation++;
    plan = null;
    ranking = null;
    layer.clearLayers();
    renderPanel();
    renderSection();
  }

  function drawPin(kind) {
    const p = places.get(kind);
    if (pins[kind]) map.removeLayer(pins[kind]);
    delete pins[kind];
    if (!p) return;
    pins[kind] = L.marker([p.lat, p.lng], {
      icon: L.divIcon({ className: 'place-pin', html: `<span>${LABELS[kind][0]}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
      draggable: true,
      zIndexOffset: 900,
      title: `${LABELS[kind]}: ${p.name} (drag to move)`,
    })
      .bindTooltip(`<strong>${LABELS[kind]}</strong><br>${esc(p.name)}`, { direction: 'top', offset: [0, -14] })
      .on('dragend', async (e) => {
        const { lat, lng } = e.target.getLatLng();
        setPlace(kind, await placeAt(lat, lng));
      })
      .addTo(map);
  }

  function pickOnMap(kind) {
    picking = picking === kind ? null : kind;
    map.getContainer().classList.toggle('picking', Boolean(picking));
    if (picking) toast(`Click the map where your ${picking === 'home' ? 'home' : 'workplace'} is (Esc to cancel)`);
    renderPanel();
  }

  map.on('click', async (e) => {
    if (!picking) return;
    const kind = picking;
    picking = null;
    map.getContainer().classList.remove('picking');
    map.closePopup();
    setPlace(kind, await placeAt(e.latlng.lat, e.latlng.lng));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && picking) pickOnMap(picking);
  });

  // --- the panel in the list view -------------------------------------------------

  const box = $('#commute-panel');
  box.innerHTML = `
    <details ${prefs.commuteOpen ? 'open' : ''}>
      <summary>Commute: home → school → work</summary>
      ${KINDS.map((k) => `<div class="place" data-kind="${k}">
          <label class="label" for="place-${k}">${LABELS[k]}</label>
          <div class="place-row">
            <div class="searchbox">
              <input id="place-${k}" type="search" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="places-${k}"
                     placeholder="${k === 'home' ? 'Postcode, street or address' : 'Company, building or postcode'}">
              <ul id="places-${k}" class="suggestions" role="listbox" hidden></ul>
            </div>
            <button type="button" class="btn small" data-pick="${k}">Pick on map</button>
          </div>
          <div class="chosen small" hidden></div>
        </div>`).join('')}
      <div class="controls commute-controls">
        <label class="control">School starts <input type="time" id="c-time" value="${esc(prefs.schoolTime)}" required></label>
        <label class="control">Drop-off <select id="c-drop">${[0, 5, 10, 15].map((m) => `<option value="${m}" ${m === Number(prefs.dropMinutes) ? 'selected' : ''}>${m} min</option>`).join('')}</select></label>
        <label class="control">Date <input type="date" id="c-date" value="${date}" required></label>
        <label class="control">Prefer <select id="c-pref">${Object.entries(PREFERENCES).map(([k, p]) => `<option value="${k}" ${k === prefs.commutePref ? 'selected' : ''}>${p.label}</option>`).join('')}</select></label>
      </div>
      <div class="modes small">Walking, plus
        <label><input type="checkbox" data-mode="useBus" ${prefs.useBus ? 'checked' : ''}> bus</label>
        <label title="Underground, DLR, Overground, Elizabeth line and trams"><input type="checkbox" data-mode="useRail" ${prefs.useRail ? 'checked' : ''}> Tube &amp; TfL rail</label>
        <label><input type="checkbox" data-mode="useNationalRail" ${prefs.useNationalRail ? 'checked' : ''}> National Rail</label>
      </div>
      <div id="rank"></div>
    </details>`;

  box.querySelector('details').addEventListener('toggle', (e) => {
    prefs.commuteOpen = e.target.open;
    savePrefs();
  });

  function setting(selector, key) {
    box.querySelector(selector).addEventListener('change', (e) => {
      if (!e.target.value) return;
      if (key === 'date') date = e.target.value;
      else prefs[key] = e.target.value;
      savePrefs();
      changed();
    });
  }
  setting('#c-time', 'schoolTime');
  setting('#c-drop', 'dropMinutes');
  setting('#c-date', 'date');
  setting('#c-pref', 'commutePref');
  box.querySelectorAll('[data-mode]').forEach((c) =>
    c.addEventListener('change', () => {
      prefs[c.dataset.mode] = c.checked;
      savePrefs();
      changed();
    }),
  );
  box.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => pickOnMap(b.dataset.pick)));

  for (const kind of KINDS) searchField(kind);

  function searchField(kind) {
    const input = box.querySelector(`#place-${kind}`);
    const list = box.querySelector(`#places-${kind}`);
    let timer;
    let seq = 0;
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
      setPlace(kind, p);
      map.setView([p.lat, p.lng], Math.max(map.getZoom(), 13));
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      const mine = ++seq;
      found = [];
      if (q.length < 3) return hide();
      timer = setTimeout(async () => {
        try {
          const places = await searchPlaces(q);
          if (mine !== seq) return;
          found = places;
          active = 0;
          show(found.length ? null : 'Nothing found. Try a postcode, or pick on the map.');
        } catch (e) {
          if (mine === seq) show(e.message);
        }
      }, 400);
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

  function renderPanel() {
    for (const kind of KINDS) {
      const p = places.get(kind);
      const chosen = box.querySelector(`.place[data-kind="${kind}"] .chosen`);
      chosen.hidden = !p;
      chosen.innerHTML = p ? `<span><strong>${esc(p.name)}</strong> <span class="muted">${esc(p.detail)}</span></span><button type="button" class="btn small ghost" data-clear="${kind}">Clear</button>` : '';
      box.querySelector(`[data-pick="${kind}"]`).textContent = picking === kind ? 'Cancel' : 'Pick on map';
    }
    renderRanking();
  }

  box.addEventListener('click', (e) => {
    const clear = e.target.closest('[data-clear]');
    if (clear) return setPlace(clear.dataset.clear, null);
    if (e.target.closest('[data-rank]')) return void rank();
    const row = e.target.closest('[data-open]');
    if (row) {
      const urn = Number(row.dataset.open);
      select(urn);
      planFor(selected());
      $('#commute')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  });

  function renderRanking() {
    const el = box.querySelector('#rank');
    const list = schools();
    if (!places.complete()) {
      el.innerHTML = '<p class="hint">Set both places, then open a school to plan the trip, or put your whole list in order.</p>';
      return;
    }
    if (!list.length) {
      el.innerHTML = '<p class="hint">Add schools to your list to compare commutes.</p>';
      return;
    }
    const busy = ranking?.status === 'loading';
    let html = `<div class="row rank-bar"><button type="button" class="btn small primary" data-rank ${busy ? 'disabled' : ''}>Rank my ${plural(list.length, 'school')} by commute</button>
      <span class="muted small" role="status">${busy ? `${ranking.done} of ${ranking.total}${ranking.wait ? ` · pausing ${ranking.wait}s for TfL's limit` : ''}…` : ''}</span></div>`;
    if (ranking?.rows.length) {
      const rows = [...ranking.rows].sort((a, b) => (a.trip?.minutes ?? Infinity) - (b.trip?.minutes ?? Infinity));
      html += `<ol class="ranking">${rows
        .map((r) => {
          const t = r.trip;
          const detail = t ? `Leave ${clock(t.leave)} · at work ${clock(t.atWork)} · ${t.walkMinutes} min walking · ${plural(t.changes, 'change')}` : r.error || 'No journey found';
          return `<li><button type="button" data-open="${r.urn}"><span class="r-main"><span class="r-name">${esc(r.name)}</span><span class="muted small">${esc(detail)}</span></span><span class="r-time">${t ? `${t.minutes} min` : '–'}</span></button></li>`;
        })
        .join('')}</ol>
        <p class="note">Home to work by way of each school, ${esc(dayLabel())}, preferring ${PREFERENCES[prefs.commutePref].label.toLowerCase()}. This uses one search for each half; open a school for more options. Timetabled journeys from TfL; school holidays and disruption are not allowed for.</p>`;
    }
    el.innerHTML = html;
  }

  async function rank() {
    const list = schools().filter((s) => s.lat != null);
    const mine = generation;
    const job = (ranking = { status: 'loading', rows: [], done: 0, total: list.length, wait: 0 });
    const current = () => mine === generation && ranking === job;
    renderRanking();
    // One school at a time: its two requests run together, and the list fills in as it goes.
    for (const s of list) {
      let row;
      try {
        row = { urn: s.urn, name: s.name, trip: await quickTrip(client, places.get('home'), s, places.get('work'), settings()) };
      } catch (e) {
        row = { urn: s.urn, name: s.name, trip: null, error: e.message };
      }
      if (!current()) return;
      job.rows.push(row);
      job.done++;
      job.wait = 0;
      renderRanking();
    }
    job.status = 'ready';
    renderRanking();
  }

  // --- the section in a school's detail view ---------------------------------------

  async function planFor(school) {
    if (!school || !places.complete() || school.lat == null) return;
    const mine = generation;
    const job = (plan = { urn: school.urn, status: 'loading' });
    renderSection();
    try {
      const data = await planCommute(client, places.get('home'), school, places.get('work'), settings());
      if (mine !== generation || plan !== job) return;
      const pickIndex = (half) => {
        const choice = best(data[half], prefs.commutePref, data.when[half]);
        return Math.max(0, data[half].indexOf(choice));
      };
      Object.assign(job, { status: 'ready', data, pick: { toSchool: pickIndex('toSchool'), toWork: pickIndex('toWork') } });
    } catch (e) {
      if (mine !== generation || plan !== job) return;
      Object.assign(job, { status: 'error', error: e.message });
    }
    renderSection();
    if (selected()?.urn === school.urn) draw(true);
  }

  const chosenOptions = () => plan?.status === 'ready' && ['toSchool', 'toWork'].map((h) => plan.data[h][plan.pick[h]]);

  /** Draw the chosen journeys: a white casing, then each leg in its line's colour. */
  function draw(fit = false) {
    layer.clearLayers();
    const school = selected();
    const options = chosenOptions();
    if (!school || !options || plan.urn !== school.urn) return;
    const legs = options.filter(Boolean).flatMap((o) => o.legs).filter((l) => l.path.length > 1);
    for (const l of legs) L.polyline(l.path, { renderer, pane: 'journey', color: '#ffffff', weight: 9, opacity: 0.9, interactive: false }).addTo(layer);
    for (const l of legs) {
      const walking = l.mode === 'walking';
      L.polyline(l.path, { renderer, pane: 'journey', color: colourOf(l), weight: walking ? 4 : 5.5, dashArray: walking ? '1 8' : null, interactive: false }).addTo(layer);
    }
    if (fit && legs.length) map.fitBounds(L.latLngBounds(legs.flatMap((l) => l.path)), { padding: [40, 40], maxZoom: 16 });
  }

  function legChips(option) {
    return option.legs
      .map((l) => {
        const text = l.mode === 'walking' ? `Walk ${l.minutes}′` : `${l.mode === 'bus' ? 'Bus ' : ''}${l.route || MODE_NAMES[l.mode] || l.mode}`;
        return `<span class="leg" title="${esc(l.summary)} (${l.minutes} min)"><span class="line-key" style="background:${colourOf(l)}"></span>${esc(text)}</span>`;
      })
      .join('<span class="muted" aria-hidden="true">›</span>');
  }

  function halfHtml(half, title) {
    const options = plan.data[half];
    if (!options.length) return `<h4>${title}</h4><p class="muted small">TfL found no journey with these choices.</p>`;
    return `<h4>${title}</h4><ol class="options">${options
      .map((o, i) => {
        const on = i === plan.pick[half];
        return `<li><button type="button" class="option" data-half="${half}" data-i="${i}" aria-pressed="${on}">
          <span class="o-head"><strong>${clock(o.depart)} – ${clock(o.arrive)}</strong><span>${o.minutes} min</span></span>
          <span class="o-legs">${legChips(o)}</span>
          <span class="o-foot">${o.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}<span class="muted">${o.walkMinutes} min walking · ${plural(o.changes, 'change')}${o.fare != null ? ` · ${money(o.fare)} adult` : ''}</span></span>
          ${on ? `<span class="o-steps">${o.legs.map((l) => `<span>${esc(l.summary)} <span class="muted">${l.minutes} min</span></span>`).join('')}</span>` : ''}
        </button></li>`;
      })
      .join('')}</ol>`;
  }

  function sectionHtml(school) {
    const head = '<h3>Commute via this school</h3>';
    if (!places.complete()) {
      return `${head}<p class="muted small">Pin your home and workplace to plan home → school → work.</p><button type="button" class="btn small" data-act="places">Set home and work</button>`;
    }
    if (school.lat == null) return `${head}<p class="muted small">This school has no recorded location.</p>`;
    const route = `<p class="small muted">${esc(places.get('home').name)} → school by ${esc(prefs.schoolTime)} → ${esc(places.get('work').name)} · ${esc(dayLabel())}</p>`;
    if (plan?.urn !== school.urn) return `${head}${route}<button type="button" class="btn small primary" data-act="plan">Plan this trip</button>`;
    if (plan.status === 'loading') return `${head}${route}<div class="loading-row" role="status"><span class="spinner"></span>${plan.wait ? `Pausing ${plan.wait}s for TfL's request limit…` : 'Asking TfL for routes…'}</div>`;
    if (plan.status === 'error') return `${head}${route}<div class="error-box">${esc(plan.error)}</div><button type="button" class="btn small" data-act="plan">Try again</button>`;
    const [a, b] = chosenOptions();
    let summary = '';
    if (a && b) {
      const t = trip(a, b);
      const extra = plan.data.direct ? t.minutes - plan.data.direct.minutes : null;
      const versus = extra == null ? '' : `Straight to work takes ${plan.data.direct.minutes} min, so going by the school ${extra > 0 ? `adds ${extra} min` : 'adds no time'}.`;
      summary = `<div class="stats">
          <div class="stat"><div class="k">Leave home</div><div class="v">${clock(t.leave)}</div><div class="s">school ${clock(t.atSchool)}</div></div>
          <div class="stat"><div class="k">At work</div><div class="v">${clock(t.atWork)}</div><div class="s">${t.minutes} min door to door</div></div>
          <div class="stat"><div class="k">Walking</div><div class="v">${t.walkMinutes} min</div><div class="s">${plural(t.changes, 'change')}${t.fare != null ? ` · ${money(t.fare)}` : ''}</div></div>
        </div>${versus ? `<p class="small">${versus}</p>` : ''}`;
    }
    const waited = a && b ? minutesBetween(a.arrive, `${plan.data.when.toWork.date}T${plan.data.when.toWork.time}:00`) : 0;
    return `${head}${route}${summary}
      ${halfHtml('toSchool', 'Home → school')}
      ${halfHtml('toWork', `School → work, leaving ${esc(plan.data.when.toWork.time)}`)}
      ${plan.data.partial ? '<p class="note">Some options could not be fetched. <button type="button" class="btn small" data-act="plan">Try again</button></p>' : ''}
      <p class="note">${waited > 0 ? `Door to door includes ${waited} min at the school. ` : ''}Times and fares are TfL's timetabled estimates for one adult; school holidays are not allowed for, and walking times assume an adult's pace. Powered by TfL Open Data.</p>`;
  }

  /** Fill the commute section of the open school, if there is one on the page. */
  function renderSection() {
    const el = $('#commute');
    const school = selected();
    if (!el || !school) return;
    el.innerHTML = sectionHtml(school);
  }

  $('#detail-view').addEventListener('click', (e) => {
    if (!e.target.closest('#commute')) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'plan') return void planFor(selected());
    if (act === 'places') {
      $('#detail-view [data-action="back"]').click();
      box.querySelector('details').open = true;
      box.scrollIntoView({ block: 'start' });
      box.querySelector(`#place-${places.get('home') ? 'work' : 'home'}`).focus();
      return;
    }
    const option = e.target.closest('.option');
    if (option) {
      const { half, i } = option.dataset;
      plan.pick[half] = Number(i);
      renderSection();
      $(`#commute .option[data-half="${half}"][data-i="${i}"]`)?.focus({ preventScroll: true });
      draw(true);
    }
  });

  for (const kind of KINDS) drawPin(kind);
  renderPanel();

  return {
    /** The open school's page was just built. */
    opened() {
      renderSection();
      draw(true);
    },
    /** Back to the list. */
    closed() {
      layer.clearLayers();
    },
    /** The list of schools changed. */
    listChanged() {
      if (ranking) {
        const urns = new Set(schools().map((s) => s.urn));
        ranking.rows = ranking.rows.filter((r) => urns.has(r.urn));
      }
      renderRanking();
    },
    picking: () => Boolean(picking),
  };
}
