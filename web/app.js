// Schoolside: front end (vanilla JS + Leaflet, no build step, no server).

import { CASING, INDEPENDENT, LEVELS, MAP_INK, PHASES, PRICE_RAMP, dimOnDarkMap, inkOn } from './colours.js';
import { DEFAULTS as COMMUTE_DEFAULTS, createCommute } from './commute.js';
import { loadSchoolData, loadRentFigures } from './data.js';
import { spread } from './declutter.js';
import { demandChips, demandDetail, demandGist } from './demand.js';
import { PHASE_OPTIONS, SELECTS, activeCount, cleanFilters, matches, milesFrom, milesShort, milesText, nearest, nearestBoth } from './discover.js';
import { dotStyle, sizeStep } from './dots.js';
import { setupFeedback } from './feedback.js';
import { directionsUrl, placeUrl, streetViewUrl, viewUrl } from './googlemaps.js';
import { pricesByType, saleDotRadius, salesByPostcode } from './homes.js';
import { hereMenu } from './here.js';
import { ICONS } from './icons.js';
import { snapshot, whatChanged } from './changes.js';
import { TFL_CREDIT, TFL_RELAY, clock } from './journey.js';
import { placeField } from './placefield.js';
import { overviewSvg } from './report.js';
import { resultDetail, resultGist, resultHeadlines, stagesOf } from './results.js';
import { buildShareUrl, parseShareHash } from './share.js';
import { createSheet } from './sheet.js';
import { EXAMPLE_SCHOOLS, ExampleMark, Notes, Seen, Shortlist } from './store.js';
import { PREFERENCES, dropIndex, tableCsv, tableRows } from './table.js';
import { lineGroups, stationLines, tubeSegments } from './tube.js';
import { COMPARE_MAX, COMPARE_MIN, canCompare, compareSelection, compareUrl } from './profiles.js';

const TYPE_LABELS = { D: 'Detached', S: 'Semi-detached', T: 'Terraced', F: 'Flat / maisonette', O: 'Other' };
const RADII = [['0.25', '¼ mile'], ['0.5', '½ mile'], ['1', '1 mile']];
const PERIODS = [['12', '12 months'], ['24', '2 years'], ['36', '3 years']];
const MAX_PRICES = [400000, 500000, 600000, 700000, 800000, 900000, 1000000, 1250000, 1500000, 2000000, 2500000, 3000000];
// Monthly rents; these are all steps the portals' own price dropdowns offer.
const MAX_RENTS = [1000, 1500, 2000, 2500, 3000, 4000, 5000, 7000, 10000];
const METRES_PER_MILE = 1609.344;
// Where the Donate button goes. Emptied, the button is hidden.
const DONATE_URL = 'https://ko-fi.com/jgalego';

// ---------------------------------------------------------------------------
// Helpers

// Light or dark follows the system; the stylesheet does the page, these do what script draws.
const DARK = window.matchMedia('(prefers-color-scheme: dark)');
const COARSE = window.matchMedia('(pointer: coarse)'); // the main pointer is a finger, not a mouse
// What the map's drawings sit on: a dark map (the page in the dark, or the satellite picture)
// is drawn on in light ink, and the other way round.
const darkMap = () => DARK.matches || prefs.basemap === 'satellite';
const mapScheme = () => (darkMap() ? 'dark' : 'light');
const priceRamp = () => PRICE_RAMP[mapScheme()];
const mapInk = () => MAP_INK[mapScheme()];

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
const num = (n) => n.toLocaleString('en-GB');

// Buttons written in index.html name their icon in `data-icon`, so each is drawn in one place.
for (const el of document.querySelectorAll('[data-icon]')) el.insertAdjacentHTML('afterbegin', ICONS[el.dataset.icon]);
if (DONATE_URL) Object.assign($('#donate-btn'), { href: DONATE_URL, hidden: false });

function shortPrice(p) {
  if (p >= 1e6) return `£${(p / 1e6).toFixed(2).replace(/\.?0+$/, '')}m`;
  return `£${Math.round(p / 1000)}k`;
}
function fmtDate(iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!iso) return '';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', opts);
}
const monthYear = (iso) => fmtDate(iso, { month: 'short', year: 'numeric' });
function fmtDistance(m) {
  return m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / METRES_PER_MILE).toFixed(1)} mi`;
}
function radiusLabel(r) {
  return (RADII.find(([v]) => Number(v) === Number(r)) || [null, `${r} miles`])[1];
}
/**
 * Print `html` on its own: it goes into #print-root, and the print styles hide the rest of the
 * page while the `printing` class is on. `kind` names the page style ('wide' is landscape).
 */
async function printPage(html, kind = '') {
  const root = $('#print-root');
  root.className = `print-root ${kind}`;
  root.innerHTML = html;
  document.body.classList.add('printing');
  // A picture that has not arrived yet would print as a gap.
  await Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
  window.print();
}
window.addEventListener('afterprint', () => {
  document.body.classList.remove('printing');
  $('#print-root').innerHTML = '';
});

/** Hand the browser a file to save. */
function saveFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


const prefs = (() => {
  const defaults = {
    colourBy: 'ofsted', radius: '0.5', months: '24', minBeds: '', maxPrice: '', maxRent: '', mode: 'buy',
    showAll: false, showBoroughs: false, showRents: false, showTube: false, // map layers
    find: null, // which of London's schools the "every school" layer shows (discover.js)
    nearShut: [], // the lists of the nearest schools that are folded away in Explore
    reportSold: true, reportPlaces: false, reportNotes: true, // what the printed report includes
    keyOpen: null, // the map key: null means open on a wide screen, shut on a narrow one
    section: undefined, // the one part of a school's page that is open, once the user has chosen ('' is none)
    basemap: 'map', // 'map' or 'satellite'
    ...COMMUTE_DEFAULTS,
  };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('home-school-prefs') || '{}') };
  } catch {
    return defaults;
  }
})();
prefs.find = cleanFilters(prefs.find);
prefs.nearShut = Array.isArray(prefs.nearShut) ? prefs.nearShut.filter((key) => typeof key === 'string') : [];
if (!['map', 'satellite'].includes(prefs.basemap)) prefs.basemap = 'map';
const savePrefs = () => localStorage.setItem('home-school-prefs', JSON.stringify(prefs));

const state = {
  ready: false,
  schools: [],
  missing: [],
  selected: null,
  fitted: false,
  sales: null, // { key, status: 'loading'|'ready'|'error', data, error }
  salesCache: new Map(),
  salesTypes: new Set(['D', 'S', 'T', 'F', 'O']),
  salesSort: 'date',
  salesShown: 60,
  activeSale: null,
  allSchools: null, // every London school with a location, once the layer has been asked for
  allShown: [], // those of them that the filters let through
  spot: null, // a street or postcode searched for in the school finder: { name, detail, lat, lng }; kept for this visit only
  boroughs: null, // GeoJSON of the London boroughs
  boroughFilter: null, // borough name the list is filtered to
  comparePicks: null, // URNs ticked for the DfE comparison; null means the first six
  rents: null, // borough rent figures (data/rents.json)
  tube: null, // Tube, DLR, Elizabeth line and Overground (tube.json)
  keyLinesOpen: false, // the list of Tube lines in the map key
  section: 'ofsted', // the open part of the school's page
};

let db = null; // the school data and your list, all in the browser (see data.js)
let commute = null; // home and work pins and journey planning (see commute.js)

// ---------------------------------------------------------------------------
// Start-up

async function start() {
  renderStatus({ state: 'loading', message: 'Loading the school data' });
  try {
    db = await loadSchoolData();
  } catch (e) {
    renderStatus({ state: 'error', message: `Could not load the school data: ${e.message}` });
    return;
  }
  renderStatus({ state: 'ready', ...db.meta });
  state.ready = true;
  $('#search').disabled = false;
  $('#import-btn').disabled = false;
  if (TFL_RELAY) document.querySelectorAll('[data-tfl-relay-note]').forEach((el) => (el.hidden = false));
  $('#search').placeholder = 'Name, postcode or URN, e.g. Graveney';
  await loadSchools();
  if (prefs.showAll) showAllSchools(true);
  else if (!$('#pane-find').hidden) setLayer('showAll', true); // Explore opened before there were schools to show
  checkSharedLink();
}

function renderStatus(s) {
  const el = $('#status');
  el.className = `status ${s.state}`;
  el.title = s.built_at ? `School data updated ${fmtDate(s.built_at.slice(0, 10))}` : '';
  if (s.state === 'ready') {
    const warn = (s.warnings || []).length ? ` <span title="${esc(s.warnings.join('\n'))}">⚠</span>` : '';
    el.innerHTML = `<span class="dot"></span><span>${Number(s.schools).toLocaleString('en-GB')} London schools · Ofsted to ${esc(s.ofsted_as_at || 'n/a')}${warn}</span>`;
  } else if (s.state === 'loading') {
    el.innerHTML = `<span class="dot"></span><span>${esc(s.message)}…</span>`;
  } else {
    el.innerHTML = `<span class="dot"></span><span>${esc(s.message)}</span> <button class="btn small" id="retry">${ICONS.retry}Retry</button>`;
    $('#retry')?.addEventListener('click', start);
  }
  $('#src-gias').textContent = s.gias_date ? ` (register of ${fmtDate(s.gias_date)})` : '';
  $('#src-ofsted').textContent = s.ofsted_as_at ? ` (inspections as at ${s.ofsted_as_at})` : '';
  $('#src-demand').textContent = s.demand ? ` (entry in September ${s.demand.year})` : '';
  const exams = [s.results?.ks2 && `primary ${s.results.ks2.year}`, s.results?.ks4 && `GCSE ${s.results.ks4.year}${s.results.ks4.provisional ? ', provisional' : ''}`].filter(Boolean);
  $('#src-results').textContent = exams.length ? ` (${exams.join('; ')})` : '';
  if (s.ofsted_source) $('#src-ofsted-link').href = s.ofsted_source;
}

async function loadSchools() {
  const { schools, missing } = db.list();
  state.schools = schools;
  state.missing = missing;
  renderList();
  renderMarkers();
  renderLegend();
  renderFind();
  commute.listChanged();
  renderTable();
  syncSeen();
  if (state.selected && !schools.some((s) => s.urn === state.selected)) {
    showList();
  }
  if (!state.fitted && schools.length) {
    state.fitted = true;
    const fromHash = Number((location.hash.match(/^#school-(\d+)$/) || [])[1]);
    if (fromHash && schools.some((s) => s.urn === fromHash)) select(fromHash);
    else fitAll();
  }
}

// ---------------------------------------------------------------------------
// New since your last visit (changes.js compares; the snapshots are kept in this browser)

const seen = new Seen();
let news = null; // schools on the list with something new, until "Got it"; null before the first look

/** Note what is new, and remember how every other school on the list looks today. */
function syncSeen() {
  news ??= whatChanged((urn) => seen.get(urn), state.schools);
  const listed = new Set(state.schools.map((s) => s.urn));
  news = news.filter((n) => listed.has(n.urn));
  const today = new Date().toISOString().slice(0, 10);
  // A school with news keeps its old snapshot until the news has been read.
  for (const s of state.schools) if (!news.some((n) => n.urn === s.urn)) seen.keep(s.urn, snapshot(s), today);
  seen.save(listed);
  renderNews();
}

function renderNews() {
  const box = $('#news');
  box.hidden = !news?.length;
  if (box.hidden) return void (box.innerHTML = '');
  const since = news.map((n) => n.since).filter(Boolean).sort()[0];
  box.innerHTML = `<h2 id="news-heading">New since your last visit${since ? ` <span class="muted">on ${esc(fmtDate(since, { day: 'numeric', month: 'long' }))}</span>` : ''}</h2>
    <ul>${news.map((n) => `<li><button type="button" class="linkish" data-open="${n.urn}">${esc(n.name)}</button><ul>${n.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></li>`).join('')}</ul>
    <button type="button" class="btn small" data-dismiss>${ICONS.check}Got it</button>`;
}

$('#news').addEventListener('click', (e) => {
  const open = e.target.closest('[data-open]');
  if (open) return void select(Number(open.dataset.open));
  if (e.target.closest('[data-dismiss]')) {
    news = [];
    syncSeen();
  }
});

// ---------------------------------------------------------------------------
// Map

const map = L.map('map', { zoomControl: false }).setView([51.505, -0.11], 11);
L.control.zoom({ position: 'topright' }).addTo(map);
// Standard OpenStreetMap tiles, washed out in CSS so that the pins and dots carry the colour,
// with just enough left to tell parks and water from streets.
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const BASEMAPS = {
  map: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  }),
  // Aerial photographs, with place names over them (which Esri only draws to zoom 17, so closer in
  // they are stretched). Left as they are in CSS: they are not washed out like the map.
  satellite: L.layerGroup([
    L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
      attribution: 'Imagery &copy; <a href="https://www.esri.com/">Esri</a>, Maxar, Earthstar Geographics and the GIS User Community',
      maxZoom: 19,
    }),
    L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, maxNativeZoom: 17, zIndex: 2 }),
  ]),
};
BASEMAPS[prefs.basemap].addTo(map);
map.getContainer().classList.toggle('satellite', prefs.basemap === 'satellite');

// A finger is blunter than a mouse pointer: a press on the map takes the nearest dot within its
// reach, where a click takes only a dot right under it (which a fingertip misses about half the
// time). Leaflet has no setting for that, so its canvas is taught to choose the dot.
const REACH = 22; // pixels: about half a fingertip
const byFinger = (e) => (e.pointerType ? e.pointerType !== 'mouse' : COARSE.matches);
const FingerCanvas = L.Canvas.extend({
  _onClick(e) {
    const dot = e.type === 'click' && byFinger(e) ? dotNear(this._map.mouseEventToLayerPoint(e)) : null;
    if (dot) this._fireEvent([dot], e);
    else L.Canvas.prototype._onClick.call(this, e);
  },
});
const canvas = new FingerCanvas({ padding: 0.5 });
let popupsOpen = 0;
map.on('popupopen', () => popupsOpen++);
map.on('popupclose', () => (popupsOpen = Math.max(0, popupsOpen - 1)));

/** The school's or the sale's dot that a finger at `point` (on the map's layers) means, if any. */
function dotNear(point) {
  let nearest = null;
  let away = Infinity;
  for (const dot of new Set([...(map.hasLayer(layers.all) ? allMarkers.values() : []), ...saleMarkers.values()])) {
    if (!map.hasLayer(dot)) continue;
    const d = point.distanceTo(map.latLngToLayerPoint(dot.getLatLng()));
    if (d < away) [nearest, away] = [dot, d];
  }
  if (!nearest) return null;
  const onIt = away <= nearest.getRadius() + (nearest.options.weight || 0) / 2;
  // With a popup open, a press beside a dot is how the popup is put away.
  return onIt || (away <= REACH && !popupsOpen) ? nearest : null;
}
const layers = {
  all: L.layerGroup(),
  radius: L.layerGroup().addTo(map),
  spot: L.layerGroup().addTo(map),
  sales: L.layerGroup().addTo(map),
  schools: L.layerGroup().addTo(map),
};
const markers = new Map();
const saleMarkers = new Map(); // sale id -> the dot of its postcode
map.createPane('boroughLabels');
Object.assign(map.getPane('boroughLabels').style, { zIndex: 450, pointerEvents: 'none' });

// The page has many things it could draw. To keep the map readable there is one Layers menu
// (everything optional is off until asked for) and one key that lists only what is on show.
const LAYERS = [
  ['all', 'showAll', 'Every London school'],
  ['boroughs', 'showBoroughs', 'Borough boundaries'],
  ['rents', 'showRents', 'Average rents by borough'],
  ['tube', 'showTube', 'Tube and rail lines'],
];

const layersControl = L.control({ position: 'topleft' });
layersControl.onAdd = () => {
  const box = L.DomUtil.create('details', 'map-layers');
  box.innerHTML = `<summary class="map-btn">${ICONS.layers}<span class="map-btn-text">Layers</span><span class="count" id="layers-count" hidden></span></summary>
    <div class="map-menu">${LAYERS.map(([id, key, label]) => `<label><input type="checkbox" id="toggle-${id}" data-layer="${key}"> ${label}</label>`).join('')}</div>`;
  L.DomEvent.disableClickPropagation(box);
  L.DomEvent.disableScrollPropagation(box);
  box.addEventListener('change', (e) => setLayer(e.target.dataset.layer, e.target.checked));
  // Shut the menu on a click anywhere else, or on Escape.
  document.addEventListener('pointerdown', (e) => {
    if (!box.contains(e.target)) box.open = false;
  }, true);
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !box.open) return;
    box.open = false;
    box.querySelector('summary').focus();
  });
  return box;
};
layersControl.addTo(map);

/** Swap the street map for the aerial photographs, or back. */
function setBasemap(name) {
  if (!BASEMAPS[name] || name === prefs.basemap) return;
  map.removeLayer(BASEMAPS[prefs.basemap]);
  BASEMAPS[name].addTo(map);
  prefs.basemap = name;
  savePrefs();
  map.getContainer().classList.toggle('satellite', name === 'satellite');
  syncBasemap();
  repaintDrawings(); // dark ink on the street map, light on the photographs
}

const basemapControl = L.control({ position: 'topleft' });
basemapControl.onAdd = () => {
  const box = L.DomUtil.create('div', 'seg map-basemap');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Base map');
  box.innerHTML = [['map', 'Map'], ['satellite', 'Satellite']]
    .map(([key, label]) => `<button type="button" class="seg-btn" data-base="${key}" aria-pressed="${prefs.basemap === key}">${label}</button>`)
    .join('');
  L.DomEvent.disableClickPropagation(box);
  box.addEventListener('click', (e) => {
    const key = e.target.closest('[data-base]')?.dataset.base;
    if (key) setBasemap(key);
  });
  return box;
};
basemapControl.addTo(map);
const syncBasemap = () => {
  document.querySelectorAll('.map-basemap [data-base]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.base === prefs.basemap)));
  syncNav();
};

// Under the zoom buttons: back to the school (or the whole list), and this very view in Google Maps.
const navControl = L.control({ position: 'topright' });
navControl.onAdd = () => {
  const bar = L.DomUtil.create('div', 'leaflet-bar map-nav');
  bar.innerHTML = `<a href="#" role="button" data-nav="reset">${ICONS.fit}</a>
    <a data-nav="google" target="_blank" rel="noopener" title="Open this view in Google Maps (new tab)" aria-label="Open this view in Google Maps (new tab)">${ICONS.pinOut}</a>`;
  L.DomEvent.disableClickPropagation(bar);
  bar.querySelector('[data-nav="reset"]').addEventListener('click', (e) => {
    e.preventDefault();
    resetView();
  });
  return bar;
};
navControl.addTo(map);
syncNav();

/** What the buttons under the zoom say and do now: the reset button follows what is open, the Google Maps one follows the view. */
function syncNav() {
  const reset = document.querySelector('[data-nav="reset"]');
  const google = document.querySelector('[data-nav="google"]');
  if (!reset || !google) return;
  const open = state.schools.some((s) => s.urn === state.selected); // (this runs while the page is still being set up, before most helpers exist)
  const label = open ? 'Back to this school' : 'Show all my schools';
  reset.title = label;
  reset.setAttribute('aria-label', label);
  const noSchools = !open && !state.schools.some((s) => s.lat != null);
  reset.classList.toggle('leaflet-disabled', noSchools);
  reset.setAttribute('aria-disabled', String(noSchools));
  google.href = viewUrl({ ...map.getCenter(), zoom: map.getZoom(), satellite: prefs.basemap === 'satellite' });
}
map.on('moveend', syncNav);

/** Put the map back on the open school (and its journey), or else on every school on the list. */
function resetView() {
  const s = selectedSchool();
  if (s) {
    drawRadius(s);
    commute.opened();
  } else fitAll();
}

function setLayer(key, on) {
  prefs[key] = on;
  savePrefs();
  syncLayerBoxes();
  if (key === 'showAll') showAllSchools(on);
  else if (key === 'showTube') syncTube();
  else syncBoroughs();
}

/** Make the menu's tick boxes, and the count on its button, match the saved choices. */
function syncLayerBoxes() {
  for (const [id, key] of LAYERS) {
    const box = document.getElementById(`toggle-${id}`);
    if (box) box.checked = Boolean(prefs[key]);
  }
  const on = LAYERS.filter(([, key]) => prefs[key]).length;
  const count = document.getElementById('layers-count');
  count.textContent = on;
  count.hidden = !on;
}

// On a narrow screen the list is a sheet over the bottom of the map. The stylesheet asks the same
// question for its sheet layout: change the two together. (A phone held sideways is narrow but
// too short for a sheet, and has the list beside the map.)
const SHEET = window.matchMedia('(max-width: 860px) and (orientation: portrait), (max-width: 860px) and (min-height: 501px), (max-width: 559px)');
// A map with little room on it: its key starts shut, and stands on the left, clear of the zoom buttons.
const SIDE = window.matchMedia('(max-width: 860px) and (orientation: landscape) and (max-height: 500px) and (min-width: 560px)'); // that phone held sideways
const SMALL = window.matchMedia('(max-width: 860px), (max-height: 500px)');
const keyOpen = () => prefs.keyOpen ?? !SMALL.matches;
const sheet = createSheet({ layout: $('.layout'), sidebar: $('#sidebar'), handle: $('#sheet-handle'), media: SHEET, side: SIDE, tab: $('#side-tab'), onResize: () => map.invalidateSize({ pan: false }) }); // (the map stays where it is as the sheet slides over it)
// Typing needs room, above all with a phone's keyboard up: the sheet opens fully, and under a
// finger the field goes to its top, so that what it suggests is not behind the keyboard.
$('#sidebar').addEventListener('focusin', (e) => {
  if (!e.target.matches('textarea, input[type="search"], input[type="text"]')) return;
  sheet.set('full');
  if (sheet.inUse() && COARSE.matches) requestAnimationFrame(() => e.target.scrollIntoView({ block: 'start' }));
});
// The keyboard covers the bottom of the page without making the page any shorter. The sheet
// leaves that much room at its end (--keyboard), so that its last fields can be scrolled clear.
window.visualViewport?.addEventListener('resize', () => {
  const view = window.visualViewport;
  const covered = view.scale > 1.01 ? 0 : Math.round(window.innerHeight - view.height); // (zoomed in, the difference is not a keyboard)
  $('.layout').style.setProperty('--keyboard', `${covered > 120 ? covered : 0}px`);
});

let legendEl;
const legend = L.control({ position: SMALL.matches ? 'bottomleft' : 'bottomright' });
legend.onAdd = () => {
  legendEl = L.DomUtil.create('div', 'key');
  L.DomEvent.disableClickPropagation(legendEl);
  L.DomEvent.disableScrollPropagation(legendEl);
  legendEl.addEventListener('click', (e) => {
    if (e.target.closest('.key-head')) {
      prefs.keyOpen = !keyOpen();
      savePrefs();
      renderLegend();
      legendEl.querySelector('.key-head').focus();
      return;
    }
    const colour = e.target.closest('[data-colour]')?.dataset.colour;
    if (colour && colour !== prefs.colourBy) setColourBy(colour);
  });
  // "toggle" does not bubble, hence the capture.
  legendEl.addEventListener('toggle', (e) => {
    if (e.target.matches('.key-lines')) state.keyLinesOpen = e.target.open;
  }, true);
  return legendEl;
};
legend.addTo(map);
// On a small map the key and the credits share the bottom left corner, the key on top: side by
// side, the credits wrap under a narrow map and cover the key's button. (A bottom corner stacks
// upwards, so the key goes in last.)
function placeKey() {
  const corner = SMALL.matches ? 'bottomleft' : 'bottomright';
  map.attributionControl.setPosition(corner);
  legend.setPosition(corner);
}
if (SMALL.matches) placeKey();
SMALL.addEventListener('change', () => {
  placeKey();
  renderLegend();
});

// The map's own credit line stays short; the full statements are under "About the data".
map.attributionControl.setPrefix('<a href="#about" data-about>About the data</a> · <a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
map.attributionControl.getContainer().addEventListener('click', (e) => {
  if (!e.target.closest('[data-about]')) return;
  e.preventDefault();
  const about = $('#about');
  about.open = true;
  sheet.set('full');
  about.scrollIntoView({ block: 'end', behavior: 'smooth' });
  about.querySelector('summary').focus({ preventScroll: true });
});

const levelOf = (s) => (s.ofsted ? s.ofsted.level : s.ofsted_level) || 0;
/** Whether a school's pin is the hollow one (see INDEPENDENT). */
const isHollow = (s) => prefs.colourBy === 'ofsted' && !levelOf(s) && s.type_group === 'Independent schools';
const hollowClass = (s) => (isHollow(s) ? ' hollow' : '');

function colourFor(s) {
  if (prefs.colourBy === 'phase') return PHASES[s.phase_group] || PHASES.Other;
  return isHollow(s) ? INDEPENDENT.colour : LEVELS[levelOf(s)].colour;
}

/** The two properties a numbered pin is painted with. */
const pinStyle = (s) => `--pin:${colourFor(s)};--pin-ink:${inkOn(colourFor(s))}`;

function pinIcon(s, index) {
  const cls = `school-pin${s.urn === state.selected ? ' selected' : ''}`;
  return L.divIcon({
    className: cls,
    html: `<span class="pin${hollowClass(s)}" style="${pinStyle(s)}">${index + 1}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function renderMarkers() {
  layers.schools.clearLayers();
  markers.clear();
  state.schools.forEach((s, i) => {
    if (s.lat == null) return;
    const m = L.marker([s.lat, s.lng], {
      icon: pinIcon(s, i),
      riseOnHover: true,
      zIndexOffset: s.urn === state.selected ? 1000 : 0,
      keyboard: true,
      title: s.name,
    });
    m.bindTooltip(`<strong>${esc(s.name)}</strong><br>${esc(s.ofsted?.headline || 'No Ofsted grade on file')}`, {
      direction: 'top',
      offset: [0, -16],
    });
    m.on('click', () => select(s.urn));
    m.addTo(layers.schools);
    markers.set(s.urn, m);
  });
  declutterPins();
  syncNav();
}

const PIN_RADIUS = 14;

/** Nudge apart the pins that would hide one another: the list's schools, home and work. The open
 *  school stays where it is, and the rest make room. */
function declutterPins() {
  const pins = state.schools
    .filter((s) => markers.has(s.urn))
    .map((s) => ({ marker: markers.get(s.urn), ...(s.urn === state.selected ? { r: 18, weight: 0 } : { r: PIN_RADIUS, weight: 1 }) }));
  for (const marker of commute?.placeMarkers() || []) pins.push({ marker, r: PIN_RADIUS, weight: 2 });
  const offsets = spread(pins.map((p) => ({ ...map.latLngToLayerPoint(p.marker.getLatLng()), r: p.r, weight: p.weight })));
  offsets.forEach((offset, i) => nudge(pins[i].marker, offset));
}

/** Draw a pin `dx`, `dy` pixels from its place, with a stem back to it if that is far enough to show. */
function nudge(marker, { dx, dy }) {
  const el = marker.getElement();
  if (!el) return;
  el.style.marginLeft = `${dx - PIN_RADIUS}px`;
  el.style.marginTop = `${dy - PIN_RADIUS}px`;
  let stem = el.querySelector('.stem');
  const length = Math.hypot(dx, dy);
  if (length < 6) {
    stem?.remove();
    return;
  }
  if (!stem) stem = el.appendChild(Object.assign(document.createElement('i'), { className: 'stem' }));
  stem.style.width = `${length}px`;
  stem.style.transform = `rotate(${Math.atan2(-dy, -dx)}rad)`;
}
map.on('zoomend', declutterPins);

function fitAll() {
  const pts = state.schools.filter((s) => s.lat != null).map((s) => [s.lat, s.lng]);
  if (!pts.length) return;
  if (pts.length === 1) return void map.setView(pts[0], 14);
  // An open key covers the right of the map, so keep the pins clear of it.
  const key = legendEl?.querySelector('.key-body')?.offsetWidth || 0;
  const right = key ? Math.max(50, Math.min(key + 40, map.getSize().x / 2)) : 50;
  map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [50, 50], paddingBottomRight: [right, 50], maxZoom: 14 });
}

/** A five-colour scale with its four break points, e.g. sold prices or borough rents. */
function rampHtml(title, sub, breaks, fmt) {
  return `<section><h5>${title}${sub ? ` <span>${sub}</span>` : ''}</h5>
    <div class="ramp" aria-hidden="true">${priceRamp().map((c) => `<i style="background:${c}"></i>`).join('')}</div>
    <div class="ramp-ticks">${breaks.map((b) => `<span>${fmt(b)}</span>`).join('')}</div></section>`;
}

/** The map key: one card that holds only what is on the map right now. */
function renderLegend() {
  if (!legendEl) return;
  const parts = [];
  if (state.schools.length || map.hasLayer(layers.all)) {
    const ofsted = prefs.colourBy === 'ofsted';
    const used = new Set([...state.schools.map((s) => s.phase_group), ...(prefs.showAll ? Object.keys(PHASES) : [])]);
    const rows = ofsted
      ? [...[5, 4, 3, 2, 1, 0].map((l) => [LEVELS[l].colour, LEVELS[l].label]), [INDEPENDENT.colour, INDEPENDENT.label, ' hollow']]
      : Object.entries(PHASES).filter(([p]) => used.has(p)).map(([p, c]) => [c, p]);
    const seg = [['ofsted', 'Ofsted'], ['phase', 'Phase']]
      .map(([k, t]) => `<button type="button" class="seg-btn" data-colour="${k}" aria-pressed="${prefs.colourBy === k}">${t}</button>`)
      .join('');
    parts.push(`<section>
      <div class="key-title"><h5 ${ofsted ? 'title="Report cards have no overall grade, so their pins show the weakest area"' : ''}>Schools by</h5><div class="seg" role="group" aria-label="Colour schools by">${seg}</div></div>
      ${rows.map(([c, t, cls = '']) => `<div class="li"><span class="swatch${cls}" style="background:${c}"></span>${t}</div>`).join('')}
      ${filtered() ? `<div class="key-note">Filtered: ${num(state.allShown.length)} of ${num(state.allSchools.length)} schools shown</div>` : ''}</section>`);
  }
  const breaks = state.priceBreaks;
  if (state.selected && breaks && state.sales?.status === 'ready' && state.sales.data.sales.length) {
    parts.push(rampHtml('Sold price', 'by postcode', breaks, shortPrice));
  }
  const rb = rentShading() && boroughLayer && map.hasLayer(boroughLayer) ? rentBreaks() : null;
  if (rb) parts.push(rampHtml('Average rent a month', esc(bedLabel()), rb, (v) => gbp.format(v)));
  if (tubeLayer && map.hasLayer(tubeLayer)) parts.push(tubeLegend());
  legendEl.hidden = !parts.length;
  const open = keyOpen();
  legendEl.innerHTML = parts.length
    ? `<button type="button" class="map-btn key-head" aria-expanded="${open}">${ICONS.legend}Key</button>${open ? `<div class="key-body">${parts.join('')}</div>` : ''}`
    : '';
}

function setColourBy(colour) {
  prefs.colourBy = colour;
  savePrefs();
  renderList();
  renderMarkers();
  paintAllSchools();
  renderLegend();
  const s = selectedSchool();
  const pin = $('#detail-view .pin-num');
  if (s && pin) {
    pin.style.cssText = pinStyle(s);
    pin.classList.toggle('hollow', isHollow(s));
  }
  legendEl.querySelector(`[data-colour="${colour}"]`)?.focus(); // the key was redrawn under the pointer
}

async function showAllSchools(on) {
  if (!on) {
    map.removeLayer(layers.all);
    renderLegend();
    renderFind();
    return;
  }
  if (!(await ensureAllSchools())) return;
  paintAllSchools();
  layers.all.addTo(map);
  layers.all.eachLayer((l) => l.bringToBack && l.bringToBack());
  restackUnderlays();
  renderLegend();
}

async function ensureAllSchools() {
  if (state.allSchools || !state.ready) return state.allSchools;
  try {
    state.allSchools = db.mapPoints();
  } catch (e) {
    toast(`Could not load schools: ${e.message}`);
  }
  return state.allSchools;
}

const allMarkers = new Map(); // URN -> dot, for the schools on show
let dotStep = 0; // which size the dots are drawn at (see sizeStep)

function paintAllSchools() {
  if (!state.allSchools) return;
  layers.all.clearLayers();
  allMarkers.clear();
  const from = references();
  state.allShown = state.allSchools.filter((p) => matches(p, prefs.find, from));
  const zoom = map.getZoom();
  dotStep = sizeStep(zoom);
  for (const p of state.allShown) {
    const hollow = isHollow(p);
    const style = dotStyle(colourFor(p), { hollow, zoom, dark: darkMap() });
    const m = L.circleMarker([p.lat, p.lng], { renderer: canvas, ...style });
    m.hollow = hollow;
    m.bindTooltip(esc(p.name), { direction: 'top', offset: tooltipAt(style) });
    m.bindPopup(() => allSchoolPopup(p), { offset: popupAt(style) });
    m.addTo(layers.all);
    allMarkers.set(p.urn, m);
  }
  if (prefs.find.within) {
    // A ring around each place shows how far "within a mile" of it reaches.
    for (const place of from) {
      L.circle([place.lat, place.lng], {
        renderer: canvas,
        radius: Number(prefs.find.within) * METRES_PER_MILE,
        color: mapInk().line,
        weight: 1.5,
        dashArray: '5 6',
        fill: false,
        interactive: false,
      }).addTo(layers.all);
    }
  }
  renderFind();
}

// Where a dot's label and popup stand: Leaflet's own places for a dot of radius 5, and higher by
// however much bigger the dot is.
const tooltipAt = ({ radius }) => L.point(0, 1 - radius);
const popupAt = ({ radius }) => L.point(0, 12 - radius);

/** Soft and small over the whole of London; solid, rimmed and larger as the map zooms in. */
function restyleDots() {
  const zoom = map.getZoom();
  if (sizeStep(zoom) === dotStep) return; // most zooms leave them as they are
  dotStep = sizeStep(zoom);
  const dark = darkMap();
  for (const dot of allMarkers.values()) {
    const style = dotStyle(dot.options.fillColor, { hollow: dot.hollow, zoom, dark });
    dot.setStyle(style);
    dot.getTooltip().options.offset = tooltipAt(style);
    dot.getPopup().options.offset = popupAt(style);
    if (dot.isPopupOpen()) dot.getPopup().setLatLng(dot.getLatLng()); // which is what moves an open one
  }
}
map.on('zoomend', restyleDots);

function allSchoolPopup(p) {
  const div = document.createElement('div');
  const s = db.schools.get(p.urn) || p;
  const onList = state.schools.some((x) => x.urn === p.urn);
  const away = references().map((place) => `${milesText(milesFrom(place, p))} from ${place.label}`);
  const about = [
    s.phase_group,
    ages(s),
    s.gender === 'Girls' || s.gender === 'Boys' ? `${s.gender} only` : '',
    s.religion,
    s.type_group === 'Independent schools' ? 'Independent' : '',
  ].filter(Boolean);
  const demand = demandChips(s).map((c) => `<span class="chip outline" title="${esc(c.title)}">${esc(c.text)}</span>`).join('');
  div.innerHTML = `<div class="popup-name">${esc(p.name)}</div>
    <div class="muted">${about.map(esc).join(' · ')}</div>
    <div class="popup-chips">${ofstedChip(s, false)}${demand}</div>
    ${away.length ? `<div class="muted">${esc(away.join(' · '))}</div>` : ''}
    <div class="popup-actions">${onList ? '<span class="chip">On your list</span>' : `<button class="btn small primary" type="button">${ICONS.plus}Add to my list</button>`}</div>`;
  div.querySelector('button')?.addEventListener('click', async () => {
    map.closePopup();
    await addSchool(p.urn);
  });
  return div;
}

// ---------------------------------------------------------------------------
// Finding schools: filters for the "every London school" layer (discover.js)

const findBox = $('#find');
/** What distances are measured from: the street searched for here, else the home and work pins. */
const references = () => {
  if (state.spot) return [{ key: 'spot', label: state.spot.name, lat: state.spot.lat, lng: state.spot.lng }];
  return [['home', commute?.home()], ['work', commute?.work()]]
    .filter(([, place]) => place)
    .map(([key, place]) => ({ key, label: key, lat: place.lat, lng: place.lng }));
};
const filtered = () => Boolean(prefs.showAll && state.allSchools && activeCount(prefs.find, references()));

/** The icon beside each filter's name: what it narrows by, at a glance. */
const FILTER_ICONS = { within: ICONS.ruler, ofsted: ICONS.award, sector: ICONS.pound, faith: ICONS.worship, gender: ICONS.people };
const PHASE_ICONS = { Nursery: ICONS.sprout, Primary: ICONS.pencil, Secondary: ICONS.book, 'All-through': ICONS.stairs, '16 plus': ICONS.cap, 'Special / AP': ICONS.heart };

/** The name of a drop-down, with its icon in front. */
const controlName = (icon, text) => `<span class="ctl-name">${icon}${text}</span>`;

/** One of the filters' drop-downs, labelled. */
function filterSelect(key) {
  const [, label, choices] = SELECTS.find(([k]) => k === key);
  return `<label class="control">${controlName(FILTER_ICONS[key] ?? '', label)} <select data-find="${key}">${options(choices, '')}</select></label>`;
}

$('#find-form').innerHTML = `
  <div class="find-street">
    <div class="searchbox">
      <svg class="search-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M8.5 3a5.5 5.5 0 0 1 4.38 8.83l3.65 3.64-1.06 1.06-3.64-3.65A5.5 5.5 0 1 1 8.5 3Zm0 1.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/></svg>
      <input id="find-street" type="search" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="find-street-list"
             aria-label="Search a street or postcode for schools near it" placeholder="Search a street or postcode">
      <ul id="find-street-list" class="suggestions" role="listbox" hidden></ul>
    </div>
    <div id="find-spot" class="find-spot" aria-live="polite"></div>
  </div>
  <div class="find-phases" role="group" aria-label="Phase">
    ${PHASE_OPTIONS.map((phase) => `<button type="button" class="toggle" data-phase="${esc(phase)}" aria-pressed="false">${PHASE_ICONS[phase] ?? ''}${esc(phase)}</button>`).join('')}
  </div>
  <div class="controls">${filterSelect('within')}</div>
  <details class="more-filters">
    <summary>${ICONS.filter}More filters <span class="tab-count" id="more-count" hidden></span></summary>
    <div class="controls">${SELECTS.filter(([key]) => key !== 'within').map(([key]) => filterSelect(key)).join('')}</div>
  </details>`;

/** The filters, what they let through and (with a place to measure from) the nearest of those. */
function renderFind() {
  const f = prefs.find;
  const from = references();
  for (const b of findBox.querySelectorAll('[data-phase]')) b.setAttribute('aria-pressed', f.phases.includes(b.dataset.phase));
  for (const select of findBox.querySelectorAll('[data-find]')) select.value = f[select.dataset.find];
  const within = findBox.querySelector('[data-find="within"]');
  within.disabled = !from.length;
  within.title = ['Search a street or pin your home or work first', '', 'Schools within this distance of home or of work'][Math.min(from.length, 2)];
  const more = SELECTS.filter(([key]) => key !== 'within' && f[key]).length; // the drop-downs that are folded away
  $('#more-count').textContent = more;
  $('#more-count').hidden = !more;
  const spotEl = $('#find-spot');
  spotEl.innerHTML = state.spot
    ? `<span class="spot-name" title="${esc([state.spot.name, state.spot.detail].filter(Boolean).join(', '))}">${ICONS.pin}<span>Near <strong>${esc(state.spot.name)}</strong>${state.spot.detail ? `<span class="muted">, ${esc(state.spot.detail)}</span>` : ''}</span></span>
       <button class="btn small" type="button" data-find-act="forget">${ICONS.cross}Clear</button>`
    : '';

  const summary = $('#find-count');
  const results = $('#find-results');
  if (!prefs.showAll || !state.allSchools) {
    summary.innerHTML = state.ready ? `<span class="muted">The schools are not on the map.</span><button class="btn small" type="button" data-find-act="show">${ICONS.map}Show them</button>` : '';
    results.innerHTML = '';
    return;
  }
  const active = activeCount(f, from);
  summary.innerHTML = `<span><strong>${num(state.allShown.length)}</strong> of ${num(state.allSchools.length)} schools${active ? ' match' : ''}</span>
    ${active ? `<button class="btn small" type="button" data-find-act="clear">${ICONS.cross}Clear filters</button>` : ''}`;
  if (!from.length) {
    results.innerHTML = `<p class="note">Search a street or postcode above, or <button class="linkish" type="button" data-find-act="places">pin your home or work</button>, to filter by distance and to list the nearest schools here.</p>`;
    return;
  }
  const missing = state.spot ? [] : ['home', 'work'].filter((key) => !from.some((place) => place.key === key));
  results.innerHTML = nearLists(from) + (missing.length
    ? `<p class="note"><button class="linkish" type="button" data-find-act="places">Pin your ${missing[0]}</button> too, to list the schools nearest to it and to both.</p>`
    : '');
}

/**
 * The schools nearest each place, one list apiece: home, work and (with both) the two together.
 * Each folds away to its heading and its first school; which are folded is remembered.
 */
function nearLists(from) {
  const within = prefs.find.within;
  const onList = new Set(state.schools.map((s) => s.urn));
  const [home, work] = ['home', 'work'].map((key) => from.find((place) => place.key === key));
  const n = from.length > 1 ? 5 : 8; // three lists, so fewer rows in each
  const lists = from.map((place) => ({
    key: place.key,
    title: `Nearest to ${place.label}`,
    rows: nearest(state.allShown, place, n, within).map(({ point, miles }) => ({ point, away: milesText(miles) })),
  }));
  if (home && work) {
    lists.push({
      key: 'both',
      title: 'Nearest to both',
      note: 'Ranked by whichever of the two is farther, so the first is close to both.',
      rows: nearestBoth(state.allShown, home, work, n, within).map(({ point, miles: [fromHome, fromWork] }) => ({
        point,
        away: `${milesShort(fromHome)} from home · ${milesShort(fromWork)} from work`,
      })),
    });
  }
  const row = ({ point: p, away }) => `<li data-urn="${p.urn}">
      <span class="swatch${hollowClass(p)}" style="background:${colourFor(p)}"></span>
      <button type="button" class="linkish find-name" title="Show on the map">${esc(p.name)}</button>
      ${onList.has(p.urn) ? '<span class="chip">On your list</span>' : `<button class="icon-btn outlined" type="button" data-add title="Add to my list" aria-label="Add ${esc(p.name)} to my list">${ICONS.plus}</button>`}
      <span class="muted small">${esc(p.phase_group)} · ${esc(away)}</span>
    </li>`;
  const none = (both) => (within
    ? `No school that matches is that close${both ? ' to both' : ''}. Try a longer distance or one filter fewer.`
    : 'No school matches all of that. Try one filter fewer.');
  return lists.map(({ key, title, note, rows }) => `<details class="near" data-near="${key}"${prefs.nearShut.includes(key) ? '' : ' open'}>
      <summary><h4>${esc(title)}</h4><span class="gist">${rows.length ? esc(rows[0].point.name) : ''}</span></summary>
      ${rows.length ? `${note ? `<p class="near-note">${esc(note)}</p>` : ''}<ol>${rows.map(row).join('')}</ol>` : `<p class="note">${none(key === 'both')}</p>`}
    </details>`).join('');
}

/** The filters, or the places they measure from, changed. */
function applyFind() {
  if (state.allSchools) paintAllSchools();
  else renderFind();
  renderLegend();
}

function findChanged() {
  savePrefs();
  if (prefs.showAll) applyFind();
  else setLayer('showAll', true); // filtering dots nobody can see would look broken
}

/** Show the whole of "within a mile" of each place on the map. */
function fitReach() {
  const from = references();
  if (!from.length || !prefs.find.within) return;
  const across = Number(prefs.find.within) * METRES_PER_MILE * 2;
  map.fitBounds(from.map((place) => L.latLng(place.lat, place.lng).toBounds(across)).reduce((all, bounds) => all.extend(bounds)), { padding: [30, 30] });
}

/** Centre the map on one of the dots and open its popup. */
function showOnMap(urn) {
  const dot = allMarkers.get(urn);
  if (!dot) return;
  sheet.showMap();
  map.setView(dot.getLatLng(), Math.max(map.getZoom(), 15));
  dot.openPopup();
}

const spotPin = (spot) => L.marker([spot.lat, spot.lng], {
  icon: L.divIcon({ className: 'place-pin spot-pin', html: `<span>${ICONS.pin}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
  zIndexOffset: 800,
  keyboard: false,
}).bindTooltip(`<strong>Schools near</strong><br>${esc(spot.name)}`, { direction: 'top', offset: [0, -14] });

/** Measure the schools from a street (or, with `null`, from home again). Nothing about it is saved. */
function setSpot(spot) {
  state.spot = spot;
  layers.spot.clearLayers();
  if (spot) spotPin(spot).addTo(layers.spot);
  if (!spot) return applyFind();
  const wasOn = prefs.showAll;
  showTab('find'); // which puts the schools on the map if they are not, as there is nothing to measure without them
  if (wasOn) applyFind();
  if (prefs.find.within) fitReach();
  else map.setView([spot.lat, spot.lng], Math.max(map.getZoom(), 15));
}

placeField({
  input: $('#find-street'),
  list: $('#find-street-list'),
  esc,
  onChoose: setSpot,
});

findBox.addEventListener('click', (e) => {
  const phase = e.target.closest('[data-phase]')?.dataset.phase;
  if (phase) {
    const on = new Set(prefs.find.phases);
    if (!on.delete(phase)) on.add(phase);
    prefs.find.phases = PHASE_OPTIONS.filter((x) => on.has(x));
    findChanged();
    return;
  }
  const act = e.target.closest('[data-find-act]')?.dataset.findAct;
  if (act === 'clear') {
    prefs.find = cleanFilters(null);
    findChanged();
  } else if (act === 'show') {
    setLayer('showAll', true);
  } else if (act === 'places') {
    commute.askForPlaces();
  } else if (act === 'forget') {
    setSpot(null);
  }
  const urn = Number(e.target.closest('[data-urn]')?.dataset.urn);
  if (!urn) return;
  if (e.target.closest('[data-add]')) addSchool(urn, { stay: true });
  else if (e.target.closest('.find-name')) showOnMap(urn);
});
findBox.addEventListener('change', (e) => {
  const key = e.target.dataset.find;
  if (!key) return;
  prefs.find[key] = e.target.value;
  findChanged();
  if (key === 'within') fitReach();
});
// Folding or unfolding one of the lists of the nearest schools is remembered. It is saved on the click
// itself (the list is about to flip) and not on the `toggle` event, which comes a moment later and
// which redrawing the lists fires too. Enter and Space on the heading click it as well.
findBox.addEventListener('click', (e) => {
  const list = e.target.closest('.near > summary')?.parentElement;
  if (!list) return;
  const others = prefs.nearShut.filter((key) => key !== list.dataset.near);
  prefs.nearShut = list.open ? [...others, list.dataset.near] : others;
  savePrefs();
});

// ---------------------------------------------------------------------------
// The list view has three jobs, one tab each, so that the shortlist is never pushed off the
// screen by the other two. They run in the order of use: exploring the map, the commute, and
// your shortlist, which is where it all ends up.

const TABS = ['find', 'commute', 'list'];
const tabBar = $('.tabs');

/** Show one of the tabs. Which one is not remembered: see below for where a visit starts. */
function showTab(name, { focus = false } = {}) {
  if (!TABS.includes(name)) name = 'list';
  for (const tab of TABS) {
    const on = tab === name;
    const button = $(`#tab-${tab}`);
    button.setAttribute('aria-selected', String(on));
    button.tabIndex = on ? 0 : -1;
    $(`#pane-${tab}`).hidden = !on;
  }
  if (focus) $(`#tab-${name}`).focus();
  // Exploring is looking at the dots, so they come on with the tab.
  if (name === 'find' && state.ready && !prefs.showAll) setLayer('showAll', true);
}

tabBar.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]')?.dataset.tab;
  if (tab) showTab(tab);
});
tabBar.addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  const edge = { Home: 0, End: TABS.length - 1 }[e.key];
  if (step == null && edge == null) return;
  e.preventDefault();
  const now = TABS.findIndex((tab) => $(`#tab-${tab}`).getAttribute('aria-selected') === 'true');
  showTab(TABS[edge ?? (now + step + TABS.length) % TABS.length], { focus: true });
});
$('#browse-btn').addEventListener('click', () => showTab('find', { focus: true }));

// A visit starts at the shortlist, the last of the tabs. While that is empty there is nothing to see
// in it, so it starts at Explore, unless the address brings a school or a list with it. Read from
// what is stored, not from the loaded data, so that the tabs do not change under the reader.
if (!new Shortlist().urns().length && !/^#(example$|schools=|school-\d)/.test(location.hash)) showTab('find');

// ---------------------------------------------------------------------------
// Sidebar: list view

function ofstedChip(s, withDate = true) {
  const o = s.ofsted;
  if (!o || !o.headline) {
    const text = o && o.inspectorate === 'ISI' ? 'Inspected by ISI' : 'No Ofsted grade on file';
    return `<span class="chip">${esc(text)}</span>`;
  }
  const date = withDate && o.headline_date ? ` <span style="font-weight:500">${monthYear(o.headline_date)}</span>` : '';
  return `<span class="chip ${o.level ? `l${o.level}` : ''}">${esc(o.headline)}${date}</span>`;
}

// ---------------------------------------------------------------------------
// Boroughs (ONS boundaries) and borough-level rents (ONS Price Index of Private Rents)

const BOROUGH_ATTR = 'Boroughs: ONS, OS data &copy; Crown copyright';
let boroughLayer = null;
const boroughLabels = L.layerGroup();

const selectedSchool = () => state.schools.find((x) => x.urn === state.selected);
const boroughsWanted = () => prefs.showBoroughs || prefs.showRents;
const rentShading = () => prefs.showRents && state.rents?.state === 'ready';
// Shading is for comparing boroughs; close in, it fades so the streets stay readable.
const rentOpacity = () => (map.getZoom() <= 12 ? 0.28 : map.getZoom() === 13 ? 0.2 : 0.1) * (darkMap() ? 1.8 : 1); // the dark map needs more
// GOV.UK's slug for a council, e.g. "Barking and Dagenham" -> "barking-and-dagenham".
const councilSlug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Which rent column the bedrooms filter maps to.
const bedKey = () => (prefs.minBeds === '' ? 'all' : Number(prefs.minBeds) >= 4 ? '4' : prefs.minBeds);
const bedLabel = () => ({ all: 'all lettings', 1: '1-bed', 2: '2-bed', 3: '3-bed', 4: '4+ bed' })[bedKey()];
function rentOf(area) {
  if (!area) return null;
  return bedKey() === 'all' ? area.all : area.beds[bedKey()];
}
function rentBreaks() {
  const values = Object.values(state.rents?.boroughs || {}).map(rentOf).filter((v) => v != null);
  return values.length ? quantileBreaks(values) : null;
}

function boroughStyle(feature) {
  const name = feature.properties.name;
  const focus = name === state.boroughFilter || name === selectedSchool()?.la;
  let fill = null;
  const breaks = rentShading() ? rentBreaks() : null;
  const rent = breaks ? rentOf(state.rents.boroughs[name]) : null;
  if (rent != null) {
    const i = breaks.findIndex((b) => rent < b);
    fill = priceRamp()[i === -1 ? 4 : i];
  }
  const outline = prefs.showBoroughs; // with rents alone, a thin white edge just separates the shades
  return {
    color: focus ? mapInk().line : outline ? mapInk().edge : mapInk().seam,
    weight: focus ? 2.5 : outline ? 1.3 : 1,
    dashArray: focus || !outline ? null : '5 4',
    fill: true, // even when clear, so the whole borough answers to the pointer
    fillColor: fill || '#5d6b82',
    fillOpacity: fill ? rentOpacity() : 0,
  };
}

function paintBoroughs() {
  boroughLayer?.eachLayer((l) => l.setStyle(boroughStyle(l.feature)));
}

function restyleBoroughs() {
  paintBoroughs();
  renderLegend();
}

// Borough polygons and the Tube map share the canvas with the school and sale dots; keep them
// underneath so the dots stay clickable. Bottom to top: boroughs, Tube lines, stations.
function restackUnderlays() {
  for (const group of [tubeStations, tubeLines, tubeCasings, boroughLayer]) {
    if (group && map.hasLayer(group)) group.eachLayer((l) => l.bringToBack());
  }
}

function syncBoroughLabels() {
  const z = map.getZoom();
  if (boroughsWanted() && boroughLayer && z >= 10 && z <= 13) boroughLabels.addTo(map);
  else map.removeLayer(boroughLabels);
}
map.on('zoomend', () => {
  syncBoroughLabels();
  if (rentShading()) paintBoroughs(); // the shading's strength depends on the zoom
});

function boroughTooltip(name) {
  const mine = state.schools.filter((s) => s.la === name).length;
  const total = state.allSchools ? state.allSchools.filter((p) => p.la === name).length : null;
  const bits = [total != null ? `${total} schools` : null, mine ? `${mine} on your list` : null];
  if (rentShading()) {
    const rent = rentOf(state.rents.boroughs[name]);
    bits.push(rent != null ? `${gbp.format(rent)} pcm (${bedLabel()})` : 'no rent figures');
  }
  const line = bits.filter(Boolean).map(esc).join(' · ');
  return `<strong>${esc(name)}</strong>${line ? `<br>${line}` : ''}`;
}

function boroughPopup(name, layer) {
  const mine = state.schools.filter((s) => s.la === name).length;
  const total = state.allSchools ? state.allSchools.filter((p) => p.la === name).length : null;
  const rent = state.rents?.boroughs?.[name];
  const slug = councilSlug(name);
  const gov = (stage) => `https://www.gov.uk/apply-for-${stage}-school-place/${slug}`;
  const div = document.createElement('div');
  div.innerHTML = `<div class="popup-name">${esc(name)}</div>
    <div class="muted">${[total != null ? `${total} open schools` : null, `${mine} on your list`].filter(Boolean).join(' · ')}</div>
    ${rent?.all ? `<div class="small" style="margin-top:4px">Average rent ${gbp.format(rent.all)} pcm</div>` : ''}
    <div class="popup-actions">
      <button class="btn small" data-act="zoom" type="button">${ICONS.zoom}Zoom to</button>
      <button class="btn small" data-act="filter" type="button">${state.boroughFilter === name ? `${ICONS.list}Show all my schools` : `${ICONS.filter}Filter my list`}</button>
    </div>
    <div class="popup-actions">
      <a class="btn small" href="${gov('primary')}" target="_blank" rel="noopener">${ICONS.gov}Primary admissions ${ICONS.ext}</a>
      <a class="btn small" href="${gov('secondary')}" target="_blank" rel="noopener">${ICONS.gov}Secondary ${ICONS.ext}</a>
    </div>`;
  div.querySelector('[data-act="zoom"]').addEventListener('click', () => {
    map.closePopup();
    map.fitBounds(layer.getBounds(), { padding: [24, 24] });
  });
  div.querySelector('[data-act="filter"]').addEventListener('click', () =>
    setBoroughFilter(state.boroughFilter === name ? null : name),
  );
  return div;
}

function setBoroughFilter(name) {
  state.boroughFilter = name;
  map.closePopup();
  if (state.selected) showList();
  renderList();
  restyleBoroughs();
}

/** The borough outlines (ONS), fetched once. */
async function loadBoroughs() {
  if (state.boroughs) return state.boroughs;
  const res = await fetch(new URL('boroughs.geojson', import.meta.url));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  state.boroughs = await res.json();
  return state.boroughs;
}

/** Show or hide the borough layer to match the two choices that use it: boundaries and rents. */
async function syncBoroughs() {
  if (!boroughsWanted()) {
    if (boroughLayer) map.removeLayer(boroughLayer);
    syncBoroughLabels();
    map.attributionControl.removeAttribution(BOROUGH_ATTR);
    renderLegend();
    return;
  }
  try {
    await loadBoroughs();
  } catch (e) {
    toast(`Could not load the borough boundaries: ${e.message}`);
    prefs.showBoroughs = false;
    prefs.showRents = false;
    savePrefs();
    syncLayerBoxes();
    return;
  }
  if (!boroughsWanted()) return; // switched off again while loading
  if (!boroughLayer) {
    boroughLayer = L.geoJSON(state.boroughs, {
      renderer: canvas,
      style: boroughStyle,
      onEachFeature: (feature, layer) => {
        const name = feature.properties.name;
        layer.bindTooltip(() => boroughTooltip(name), { sticky: true, direction: 'top' });
        layer.bindPopup(() => boroughPopup(name, layer), { maxWidth: 340 }); // room for both admissions links on one line
        // A borough fills the map under the pointer, so the hand that says "click me" would be everywhere
        // and nothing would look draggable: while over a borough (and not a dot) it stays the grabbing hand.
        layer.on('mouseover', () => {
          layer.setStyle({ weight: 2, fillOpacity: Math.max(layer.options.fillOpacity, 0.08) });
          map.getContainer().classList.add('over-area');
        });
        layer.on('mouseout', () => {
          layer.setStyle(boroughStyle(feature));
          map.getContainer().classList.remove('over-area');
        });
      },
    });
    for (const f of state.boroughs.features) {
      boroughLabels.addLayer(
        L.marker(f.properties.label, {
          pane: 'boroughLabels',
          interactive: false,
          keyboard: false,
          icon: L.divIcon({ className: 'borough-label', html: `<span>${esc(f.properties.name)}</span>`, iconSize: [0, 0] }),
        }),
      );
    }
  }
  boroughLayer.addTo(map);
  restackUnderlays();
  syncBoroughLabels();
  map.attributionControl.addAttribution(BOROUGH_ATTR);
  restyleBoroughs();
  ensureAllSchools(); // for the school counts in the tooltips
  if (prefs.showRents) loadRents();
}

// ---------------------------------------------------------------------------
// Tube map: Underground, DLR, Elizabeth line and Overground (TfL open data)

const TUBE_ATTR = 'Powered by TfL Open Data';
let tubeLayer = null;
const tubeCasings = L.layerGroup(); // pale edges under the dimmer lines, on the dark map
const tubeLines = L.layerGroup();
const tubeStations = L.layerGroup();

// Zoomed out, the network is a faint guide under the schools; it gains weight on the way in.
function tubeScale() {
  const z = map.getZoom();
  if (z <= 10) return { line: 1.8, radius: 1.4, ring: 0.6 };
  if (z === 11) return { line: 2.4, radius: 2, ring: 0.9 };
  if (z <= 13) return { line: 3, radius: 3.4, ring: 1.2 };
  return { line: 3.5, radius: 5, ring: 1.5 };
}
function scaleTube() {
  if (!tubeLayer || !map.hasLayer(tubeLayer)) return;
  const { line, radius, ring } = tubeScale();
  tubeCasings.eachLayer((l) => l.setStyle({ weight: line + 2.5 }));
  tubeLines.eachLayer((l) => l.setStyle({ weight: line }));
  tubeStations.eachLayer((l) => l.setStyle({ radius, weight: ring }));
}
map.on('zoomend', scaleTube);

function drawTube(data) {
  for (const s of tubeSegments(data)) {
    const shape = { renderer: canvas, lineCap: 'butt', interactive: false };
    if (darkMap() && dimOnDarkMap(s.colour)) L.polyline(s.path, { ...shape, color: CASING, weight: 5.5, opacity: 0.8 }).addTo(tubeCasings);
    L.polyline(s.path, { ...shape, color: s.colour, weight: 3, opacity: 0.85, dashArray: s.dashArray }).addTo(tubeLines);
  }
  for (const station of data.stations) {
    const served = stationLines(data, station)
      .map((l) => `<div class="li"><span class="line-key" style="background:${l.colour}"></span>${esc(l.name)}</div>`)
      .join('');
    L.circleMarker([station.lat, station.lng], { renderer: canvas, radius: 3.4, weight: 1.2, color: '#2b3442', fillColor: '#ffffff', fillOpacity: 1 })
      .bindTooltip(`<strong>${esc(station.name)}</strong>${served}`, { direction: 'top', offset: [0, -4] })
      .addTo(tubeStations);
  }
}

// Nineteen lines would swamp the key, and each station already names its lines when pointed at,
// so the list stays folded until asked for.
function tubeLegend() {
  return `<details class="key-lines" ${state.keyLinesOpen ? 'open' : ''}><summary>Tube and rail lines</summary>${lineGroups(state.tube)
    .map(([title, members]) => `<h5>${title}</h5><div class="cols">${members
      .map((l) => `<div class="li"><span class="line-key" style="background:${l.colour}"></span>${esc(l.name)}</div>`)
      .join('')}</div>`)
    .join('')}</details>`;
}

async function syncTube() {
  if (!prefs.showTube) {
    if (tubeLayer) map.removeLayer(tubeLayer);
    map.attributionControl.removeAttribution(TUBE_ATTR);
    renderLegend();
    return;
  }
  try {
    if (!state.tube) {
      const res = await fetch(new URL('tube.json', import.meta.url));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.tube = await res.json();
    }
  } catch (e) {
    toast(`Could not load the Tube map: ${e.message}`);
    prefs.showTube = false;
    savePrefs();
    syncLayerBoxes();
    return;
  }
  if (!prefs.showTube) return; // switched off again while loading
  if (!tubeLayer) {
    drawTube(state.tube);
    tubeLayer = L.layerGroup([tubeCasings, tubeLines, tubeStations]);
  }
  tubeLayer.addTo(map);
  scaleTube();
  restackUnderlays();
  map.attributionControl.addAttribution(TUBE_ATTR);
  renderLegend();
}

async function loadRents() {
  if (state.rents?.state === 'ready') return;
  try {
    state.rents = await loadRentFigures();
  } catch (e) {
    state.rents = { state: 'error', message: `Could not load rent figures: ${e.message}` };
  }
  restyleBoroughs();
  const s = selectedSchool();
  if (s) renderRentPanel(s);
}

function signedPct(v) {
  return v == null ? '–' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`;
}

function renderRentPanel(s) {
  const box = $('#rent-panel');
  if (!box) return;
  const r = state.rents;
  if (!r || r.state === 'loading') {
    box.innerHTML = '<div class="loading-row"><span class="spinner"></span>Loading borough rent figures from the ONS…</div>';
    return;
  }
  if (r.state === 'error') {
    box.innerHTML = `<div class="error-box">${esc(r.message || 'Rent figures are unavailable.')}</div>`;
    return;
  }
  const a = r.boroughs[s.la];
  if (!a || !a.all) {
    box.innerHTML = `<p class="muted">The ONS publishes no rent figures for ${esc(s.la || 'this borough')}. Use the portal buttons above.</p>`;
    return;
  }
  const max = prefs.maxRent ? Number(prefs.maxRent) : null;
  const minBeds = prefs.minBeds ? Number(prefs.minBeds) : null;
  const rows = [
    ['All lettings', a.all, a.annual.all, null],
    ['1 bedroom', a.beds['1'], a.annual['1'], 1],
    ['2 bedrooms', a.beds['2'], a.annual['2'], 2],
    ['3 bedrooms', a.beds['3'], a.annual['3'], 3],
    ['4+ bedrooms', a.beds['4'], a.annual['4'], 4],
  ]
    .map(([label, price, annual, beds]) => {
      const wanted = minBeds != null && beds != null && beds >= Math.min(minBeds, 4);
      const budget = max == null || price == null ? '' : price <= max ? '<span class="chip l4">within budget</span>' : '<span class="chip">over budget</span>';
      return `<tr class="${wanted ? 'match' : ''}"><td>${label}</td><td class="num">${price != null ? gbp.format(price) : '–'}</td><td class="num muted">${signedPct(annual)}</td><td>${budget}</td></tr>`;
    })
    .join('');
  const london = r.london?.all;
  const vsLondon = london ? Math.round((a.all / london - 1) * 100) : null;
  const types = [['Flat', 'flat'], ['Terraced', 'terraced'], ['Semi-detached', 'semi'], ['Detached', 'detached']]
    .filter(([, k]) => a.types[k])
    .map(([label, k]) => `${label} ${gbp.format(a.types[k])}`)
    .join(' · ');
  box.innerHTML = `
    <table class="grades rent-table">
      <thead><tr><th></th><th class="num">Average / month</th><th class="num">Year on year</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${vsLondon != null ? `<p class="note" style="margin-top:8px">${esc(s.la)} is ${Math.abs(vsLondon)}% ${vsLondon >= 0 ? 'above' : 'below'} the London average (${gbp.format(london)} pcm).</p>` : ''}
    ${types ? `<p class="note">By type: ${esc(types)}</p>` : ''}
    <p><button class="btn small" type="button" id="rent-map" aria-pressed="${Boolean(prefs.showRents)}">${ICONS.map}${prefs.showRents ? 'Hide rents on the map' : 'Compare boroughs on the map'}</button></p>
    <p class="note">ONS Price Index of Private Rents, ${esc(monthYear(`${r.month}-01`))}: mean monthly rent across private lettings in ${esc(s.la)}, new and existing tenancies. These are borough-wide averages, not asking prices near the school: use the portal buttons for live listings.</p>`;
  $('#rent-map').addEventListener('click', () => {
    sheet.showMap();
    setLayer('showRents', !prefs.showRents);
    renderRentPanel(s);
    $('#rent-map')?.focus();
  });
}

/** How sought-after the school is, from DfE's application figures: a row of tiles for each intake. */
/** A school's application figures. `bare` leaves off the closing explanation (the report gives it once). */
function demandHtml(s, bare = false) {
  if (!s.demand?.length) return '';
  const blocks = s.demand.map((entry) => {
    const d = demandDetail(entry);
    return `<h4>How sought-after: ${esc(d.title)}</h4>
      <div class="stats">${d.tiles.map((t) => `<div class="stat"><div class="k">${esc(t.label)}</div><div class="v">${esc(t.value)}</div>${t.sub ? `<div class="s">${esc(t.sub)}</div>` : ''}</div>`).join('')}</div>
      ${d.trend ? `<p class="note">${esc(d.trend)}</p>` : ''}`;
  });
  if (bare) return blocks.join('');
  return `<div class="demand">${blocks.join('')}
    <p class="note">DfE figures for national offer day: the families who named the school first, the places it offered, and the share of those families who got one. They show how sought-after the school was, not your own chances: who is offered a place depends on the admission rules (such as distance, siblings or faith), and waiting lists move afterwards.</p></div>`;
}

function resultsHtml(s, bare = false) {
  const blocks = stagesOf(s).map(([stage, figures]) => {
    const d = resultDetail(stage, figures, db.meta.results?.[stage]);
    return `<h4>${esc(d.title)}</h4>
      <div class="stats">${d.tiles.map((t) => `<div class="stat"><div class="k">${esc(t.label)}</div><div class="v">${esc(t.value)}</div><div class="s">${esc(t.sub)}</div></div>`).join('')}</div>
      ${[d.middle, d.trend, ...d.notes].filter(Boolean).map((line) => `<p class="note">${esc(line)}</p>`).join('')}`;
  });
  if (bare) return blocks.join('');
  return `<div class="results">${blocks.join('')}
    <p class="note">Results say as much about who goes to a school as about how it teaches, and in a small year group a few pupils move the figures a lot. ${textLink(s.links.performance, 'More on DfE’s performance pages')}</p></div>`;
}

function admissionHtml(s) {
  const a = s.admission;
  if (!a) return '';
  const local = a.kind === 'council' || a.kind === 'own';
  const points = a.points.length ? `<ul class="points">${a.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '';
  const apply = a.apply.length
    ? `<div class="portals wide">${a.apply
        .map((x) => `<a class="btn portal" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}<small>${ICONS.gov}GOV.UK · ${esc(a.council)} ${ICONS.ext}</small></a>`)
        .join('')}</div>
      <p class="note">You apply through the council where you live, which may not be ${esc(a.council)}. These links go to ${esc(a.council)}'s page on GOV.UK, which leads to the council's own application.</p>`
    : '';
  const catchment = local
    ? `<p class="note">There is no national catchment map. Many London schools rank applicants by distance from the school gate, and the cut-off changes every year, so ask the school or council for recent "last distance offered" figures before relying on an address. The dashed circle on the map is straight-line distance only.</p>`
    : '';
  return `<p class="admission-summary">${esc(a.summary)}</p>${points}${demandHtml(s)}${apply}${catchment}`;
}

function ages(s) {
  return s.age_low != null && s.age_high != null ? `Ages ${s.age_low}–${s.age_high}` : '';
}

function renderList() {
  const list = $('#school-list');
  $('#count').textContent = state.schools.length ? `(${state.schools.length})` : '';
  const badge = $('#tab-count');
  badge.textContent = state.schools.length;
  badge.hidden = !state.schools.length;
  $('#empty').hidden = state.schools.length > 0;
  renderExampleBar();
  $('#share-btn').hidden = state.schools.length === 0;
  $('#table-btn').hidden = state.schools.length < 2; // one school has nothing beside it
  $('#report-btn').hidden = state.schools.length === 0;
  // Filtering by borough hides cards, and ranking by commute reorders them, but each school keeps
  // its number, so it still matches its map pin.
  const shown = commute.order(state.schools.map((s, i) => [s, i]).filter(([s]) => !state.boroughFilter || s.la === state.boroughFilter));
  const sort = $('#sort-bar');
  sort.innerHTML = commute.orderNote();
  sort.hidden = !sort.innerHTML;
  const bar = $('#filter-bar');
  bar.hidden = !state.boroughFilter;
  if (state.boroughFilter) {
    bar.innerHTML = `<span>Showing <strong>${esc(state.boroughFilter)}</strong>: ${shown.length} of ${state.schools.length}</span>
      <button class="btn small" type="button">${ICONS.list}Show all</button>`;
  }
  list.innerHTML = shown
    .map(([s, i]) => {
      const meta = [s.phase_group, ages(s), s.la].filter(Boolean).map(esc).join(' · ');
      const concern = s.ofsted?.concern ? `<span class="chip warn">${esc(s.ofsted.concern)}</span>` : '';
      const demand = demandChips(s).map((c) => `<span class="chip outline" title="${esc(c.title)}">${esc(c.text)}</span>`).join('');
      return `<li class="card" data-urn="${s.urn}" tabindex="0">
        <span class="pin-num${hollowClass(s)}" style="${pinStyle(s)}">${i + 1}</span>
        <div>
          <div class="card-name">${esc(s.name)}</div>
          <div class="card-meta">${meta}</div>
          <div class="card-ofsted">${ofstedChip(s)}${concern}${demand}</div>
          ${commute.cardLine(s.urn)}
        </div>
        <button class="icon-btn" data-action="remove" title="Remove from list" aria-label="Remove ${esc(s.name)}">${ICONS.close}</button>
      </li>`;
    })
    .join('');
  if (state.boroughFilter && state.schools.length && !shown.length) {
    list.insertAdjacentHTML('beforeend', `<li class="muted small missing-note">None of your schools are in ${esc(state.boroughFilter)}.</li>`);
  }
  if (state.missing.length) {
    list.insertAdjacentHTML(
      'beforeend',
      `<li class="muted small missing-note">${state.missing.length} saved school(s) no longer appear as open London schools in the register (URN ${state.missing.map(esc).join(', ')}).</li>`,
    );
  }
  renderCompare(shown);
}

// ---------------------------------------------------------------------------
// An example list, so a first visit has something to look at. It only ever fills an empty list.

const example = new ExampleMark();
const exampleLeft = () => example.urns().filter((urn) => state.schools.some((s) => s.urn === urn));

async function showExample() {
  if (state.schools.length) return void toast('You have a list already. The example only fills an empty one.');
  const { added } = db.addMany(EXAMPLE_SCHOOLS);
  if (!added.length) return void toast('The example schools are no longer in the register.');
  example.set(added);
  if (state.selected) showList();
  await loadSchools();
  fitAll();
}

function renderExampleBar() {
  const bar = $('#example-bar');
  const left = exampleLeft();
  if (state.ready && !left.length && example.urns().length) example.set([]); // cleared one by one
  bar.hidden = !left.length;
  bar.innerHTML = left.length
    ? `<span><strong>An example list</strong>, to look around with.</span>
      <span class="row"><button class="btn small" type="button" data-example="clear">${ICONS.cross}Clear it</button>
      <button class="btn small" type="button" data-example="keep">${ICONS.check}Keep</button></span>`
    : '';
}

$('#example-btn').addEventListener('click', showExample);

$('#example-bar').addEventListener('click', async (e) => {
  const act = e.target.closest('button')?.dataset.example;
  if (!act) return;
  const mark = example.urns();
  const left = exampleLeft();
  example.set([]);
  if (act === 'keep') return void renderList();
  left.forEach((urn) => db.remove(urn)); // whatever you added yourself stays
  await loadSchools();
  toast('Cleared the example', {
    label: 'Undo',
    icon: 'undo',
    run: async () => {
      db.addMany(left);
      example.set(mark);
      await loadSchools();
    },
  });
});

// A link to DfE's side-by-side comparison of the secondary schools on show. With more than the
// service takes, tick boxes say which ones go in.
function renderCompare(shown) {
  const box = $('#compare');
  const candidates = shown.filter(([s]) => canCompare(s));
  box.hidden = candidates.length < COMPARE_MIN;
  if (box.hidden) return;
  const urns = compareSelection(candidates.map(([s]) => s), state.comparePicks);
  const url = compareUrl(urns);
  const label = url ? `Compare ${urns.length} secondary schools` : `Tick at least ${COMPARE_MIN} schools`;
  const open = box.querySelector('details')?.open;
  const picker = candidates.length > COMPARE_MAX
    ? `<details ${open ? 'open' : ''}><summary>Choose which (up to ${COMPARE_MAX} of ${candidates.length})</summary>
        ${candidates
          .map(([s, i]) => {
            const on = urns.includes(s.urn);
            return `<label><input type="checkbox" value="${s.urn}" ${on ? 'checked' : ''} ${!on && urns.length >= COMPARE_MAX ? 'disabled' : ''}> ${i + 1}. ${esc(s.name)}</label>`;
          })
          .join('')}
      </details>`
    : '';
  box.innerHTML = `${url ? link(url, label, ICONS.gov) : `<button class="btn small" type="button" disabled>${ICONS.gov}${label}</button>`}
    <span class="muted small">on DfE school profiles (beta)</span>${picker}`;
}

$('#compare').addEventListener('change', (e) => {
  const boxes = [...$('#compare').querySelectorAll('input[type="checkbox"]')];
  state.comparePicks = new Set(boxes.filter((b) => b.checked).map((b) => Number(b.value)));
  renderList();
  $(`#compare input[value="${e.target.value}"]`)?.focus();
});

$('#filter-bar').addEventListener('click', (e) => {
  if (e.target.closest('button')) setBoroughFilter(null);
});
$('#sort-bar').addEventListener('click', (e) => {
  if (e.target.closest('button')) commute.clearRanking();
});

$('#school-list').addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  const urn = Number(card.dataset.urn);
  if (e.target.closest('[data-action="remove"]')) {
    e.stopPropagation();
    removeSchool(urn);
  } else {
    select(urn);
  }
});
$('#school-list').addEventListener('keydown', (e) => {
  const card = e.target.closest('.card');
  if (card && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    select(Number(card.dataset.urn));
  }
});
$('#school-list').addEventListener('mouseover', (e) => hoverMarker(e.target.closest('.card')?.dataset.urn));
$('#school-list').addEventListener('mouseleave', () => hoverMarker(null));

let hovered = null;
function hoverMarker(urn) {
  const m = urn ? markers.get(Number(urn)) : null;
  if (hovered === m) return;
  hovered?.closeTooltip();
  hovered = m;
  m?.openTooltip();
}

/** Add a school to the list. With `stay`, the page and the map are left where they are. */
async function addSchool(urn, { stay = false } = {}) {
  try {
    if (!stay && !state.schools.length) showTab('list'); // the first school: show where it has gone
    const { added, school } = db.add(urn);
    await loadSchools();
    if (state.selected) showList();
    const card = document.querySelector(`.card[data-urn="${urn}"]`);
    if (!stay) card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    card?.classList.add('flash');
    if (!stay) sheet.showMap();
    if (!stay && school.lat != null) map.panTo([school.lat, school.lng]);
    toast(added ? `Added ${school.name}` : `${school.name} is already on your list`);
  } catch (e) {
    toast(`Could not add school: ${e.message}`);
  }
}

async function removeSchool(urn) {
  const s = state.schools.find((x) => x.urn === urn);
  try {
    db.remove(urn);
  } catch (e) {
    toast(`Could not remove: ${e.message}`);
    return;
  }
  if (state.selected === urn) showList();
  await loadSchools();
  toast(`Removed ${s ? s.name : 'school'}`, {
    label: 'Undo',
    icon: 'undo',
    run: async () => {
      db.add(urn);
      await loadSchools();
    },
  });
}

let toastTimer;
function toast(message, action) {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button class="btn small" type="button">${ICONS[action.icon] || ''}${esc(action.label)}</button>` : ''}`;
  el.querySelector('button')?.addEventListener('click', async () => {
    el.hidden = true;
    await action.run();
  });
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), action ? 7000 : 3500);
}

// ---------------------------------------------------------------------------
// Search-as-you-type

const searchInput = $('#search');
const suggestBox = $('#suggestions');
let searchTimer;
let searchSeq = 0;
let suggestions = [];
let activeIndex = -1;

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 140);
});
searchInput.addEventListener('keydown', (e) => {
  if (suggestBox.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = suggestions.length;
    if (!n) return;
    activeIndex = (activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    renderSuggestions();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (suggestions[activeIndex]) chooseSuggestion(suggestions[activeIndex]);
  } else if (e.key === 'Escape') {
    hideSuggestions();
  }
});
searchInput.addEventListener('blur', () => setTimeout(hideSuggestions, 150));
searchInput.addEventListener('focus', () => {
  if (suggestions.length && searchInput.value.trim()) renderSuggestions();
});

async function runSearch() {
  const q = searchInput.value.trim();
  if (!q) return hideSuggestions();
  const seq = ++searchSeq;
  try {
    const res = db.search(q, 8);
    if (seq !== searchSeq) return;
    suggestions = res;
    activeIndex = res.length ? 0 : -1;
    renderSuggestions();
  } catch (e) {
    if (seq === searchSeq) {
      suggestions = [];
      suggestBox.innerHTML = `<li class="suggestion-empty">${esc(e.message)}</li>`;
      suggestBox.hidden = false;
    }
  }
}

function renderSuggestions() {
  if (!suggestions.length) {
    suggestBox.innerHTML = '<li class="suggestion-empty">No open London school matches that.</li>';
  } else {
    suggestBox.innerHTML = suggestions
      .map((s, i) => {
        const sub = [s.phase_group, s.la, s.postcode].filter(Boolean).map(esc).join(' · ');
        const level = s.ofsted_level ? `<span class="swatch" style="background:${LEVELS[s.ofsted_level].colour}" title="${esc(s.ofsted_headline)}"></span>` : '';
        return `<li class="suggestion${s.added ? ' added' : ''}" role="option" id="sugg-${i}" data-i="${i}" aria-selected="${i === activeIndex}">
          <div class="s-main"><div class="s-name">${esc(s.name)}</div><div class="s-sub">${sub}</div></div>
          ${s.added ? '<span class="chip outline">Added</span>' : level}
        </li>`;
      })
      .join('');
  }
  suggestBox.hidden = false;
  searchInput.setAttribute('aria-expanded', 'true');
  if (activeIndex >= 0) {
    searchInput.setAttribute('aria-activedescendant', `sugg-${activeIndex}`);
    $(`#sugg-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
  }
}

function hideSuggestions() {
  suggestBox.hidden = true;
  searchInput.setAttribute('aria-expanded', 'false');
  searchInput.removeAttribute('aria-activedescendant');
}

suggestBox.addEventListener('mousedown', (e) => {
  const li = e.target.closest('.suggestion');
  if (!li) return;
  e.preventDefault();
  chooseSuggestion(suggestions[Number(li.dataset.i)]);
});

async function chooseSuggestion(s) {
  hideSuggestions();
  searchInput.value = '';
  suggestions = [];
  if (s.added) {
    select(s.urn);
  } else {
    await addSchool(s.urn);
  }
}

// ---------------------------------------------------------------------------
// Paste a list

$('#import-btn').addEventListener('click', runImport);
$('#copy-list').addEventListener('click', async () => {
  const text = db ? db.exportText() : '';
  const note = $('#import-note');
  if (!text) {
    note.textContent = 'Your list is empty.';
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    note.textContent = 'Copied. Paste it here in another browser to bring your list across.';
  } catch {
    $('#import-text').value = text; // no clipboard access: leave it in the box to copy by hand
    note.textContent = 'Copy the text in the box.';
  }
});
$('#import-text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) runImport();
});

async function runImport() {
  const text = $('#import-text').value.trim();
  if (!text) return;
  const btn = $('#import-btn');
  btn.disabled = true;
  $('#import-note').textContent = 'Matching…';
  try {
    const { results } = db.importText(text);
    renderImportResults(results);
    const n = (st) => results.filter((r) => r.status === st).length;
    const parts = [];
    if (n('added')) parts.push(`${n('added')} added`);
    if (n('already')) parts.push(`${n('already')} already listed`);
    if (n('ambiguous')) parts.push(`${n('ambiguous')} to choose`);
    if (n('not_found')) parts.push(`${n('not_found')} not found`);
    $('#import-note').textContent = parts.join(' · ');
    $('#import-text').value = '';
    if (n('added') && !state.schools.length) showTab('list'); // the first schools: show where they have gone
    await loadSchools();
    if (n('added')) fitAll();
  } catch (e) {
    $('#import-note').textContent = e.message;
  } finally {
    btn.disabled = false;
  }
}

function renderImportResults(results) {
  const tag = { added: 'Added', already: 'Already listed', ambiguous: 'Choose one', not_found: 'Not found' };
  $('#import-results').innerHTML = results
    .map((r) => {
      let body = '';
      if (r.school) {
        body = `<span><strong>${esc(r.school.name)}</strong> <span class="muted">${esc(r.school.la || '')}</span></span>`;
      } else {
        body = `<span>“${esc(r.line)}”${r.candidates?.length && r.status === 'not_found' ? ' <span class="muted">— closest:</span>' : ''}</span>`;
      }
      const cands = (r.candidates || [])
        .map(
          (c) => `<div class="ir-cand"><span><strong>${esc(c.name)}</strong><br><span class="muted small">${[c.phase_group, c.la, c.postcode].filter(Boolean).map(esc).join(' · ')}</span></span>
            <button class="btn small" type="button" data-add="${c.urn}">${ICONS.plus}Add</button></div>`,
        )
        .join('');
      return `<div class="ir"><div class="ir-line"><span class="ir-tag ${r.status}">${tag[r.status]}</span>${body}</div>${cands ? `<div class="ir-cands">${cands}</div>` : ''}</div>`;
    })
    .join('');
}

$('#import-results').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-add]');
  if (!btn) return;
  const box = btn.closest('.ir');
  btn.disabled = true;
  await addSchool(Number(btn.dataset.add));
  box.classList.add('resolved');
  box.querySelectorAll('[data-add]').forEach((b) => (b.disabled = true));
  btn.innerHTML = `${ICONS.check}Added`;
});

// ---------------------------------------------------------------------------
// Share links

// A link that is copied from a local copy (localhost) would be useless to anyone else, so it
// points at the published site instead.
function shareBase() {
  const local = ['localhost', '127.0.0.1', '[::1]', ''].includes(location.hostname);
  const canonical = document.querySelector('link[rel=canonical]')?.href;
  return local && canonical ? canonical : `${location.origin}${location.pathname}`;
}

async function shareList() {
  const urns = state.schools.map((s) => s.urn);
  if (!urns.length) return;
  const url = buildShareUrl(shareBase(), urns);
  // On a phone the list goes to the phone's own share sheet (Messages, WhatsApp, Mail...), which
  // is where a parent sends it; shutting that sheet without sending is not a failure.
  if (COARSE.matches && navigator.share) {
    try {
      return void (await navigator.share({ title: 'Schools on Schoolside', url }));
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast(`Link copied. It carries these ${urns.length} school${urns.length === 1 ? '' : 's'} and nothing else.`);
  } catch {
    window.prompt('Copy this link to share your list', url); // no clipboard access
  }
}
$('#share-btn').addEventListener('click', shareList);

let pendingShare = null; // { schools, fresh, unknown } for a shared link that has not been dealt with

function checkSharedLink() {
  if (location.hash === '#example') { // the front page's "Try an example list"
    history.replaceState(null, '', location.pathname + location.search);
    return void showExample();
  }
  // `#school-{urn}` is a school's own address, as its page (web/school/) and this view use it.
  const one = Number((location.hash.match(/^#school-(\d+)$/) || [])[1]);
  if (one && db.has(one)) return void (state.selected !== one && select(one));
  const urns = one ? (db.schools.has(one) ? [one] : null) : parseShareHash(location.hash);
  if (!urns) return;
  const schools = urns.filter((u) => db.schools.has(u)).map((u) => db.schools.get(u));
  pendingShare = {
    schools,
    fresh: schools.filter((s) => !db.has(s.urn)),
    unknown: urns.length - schools.length,
    one, // followed a link to one school rather than being sent a list
  };
  if (state.selected) showList(); // the banner lives in the list view
  renderShareBanner();
}
window.addEventListener('hashchange', () => state.ready && checkSharedLink());

function clearShareLink() {
  pendingShare = null;
  if (parseShareHash(location.hash) || /^#school-\d+$/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  renderShareBanner();
}

function renderShareBanner() {
  const box = $('#share-banner');
  if (!pendingShare) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const { schools, fresh, unknown, one } = pendingShare;
  const shown = schools.slice(0, 6);
  const names = shown.map((s) => `<li>${esc(s.name)} <span class="muted">· ${esc(s.la)}</span></li>`).join('');
  const more = schools.length > shown.length ? `<li class="muted">and ${schools.length - shown.length} more</li>` : '';
  const gone = unknown ? `<p class="muted">${unknown} school${unknown === 1 ? '' : 's'} in this link ${unknown === 1 ? 'is' : 'are'} no longer in the register.</p>` : '';
  const n = (k) => `${k} school${k === 1 ? '' : 's'}`;
  let lead = `Someone shared ${n(schools.length)} with you.`;
  if (!schools.length) lead = 'This link has no schools that are still in the register.';
  else if (!fresh.length) lead = `Someone shared ${n(schools.length)} with you. They are all on your list already.`;
  if (one) lead = 'Add this school to your list to see it on the map, with your commute and the homes around it.';
  box.innerHTML = `<h2>${one ? 'A school you followed a link to' : 'Shared list'}</h2>
    <p>${lead}</p>
    ${schools.length ? `<ul>${names}${more}</ul>` : ''}${gone}
    <div class="row">
      ${fresh.length ? `<button class="btn small primary" type="button" data-act="add">${ICONS.plus}Add ${fresh.length === schools.length ? 'to my list' : `${fresh.length} new to my list`}</button>` : ''}
      <button class="btn small" type="button" data-act="dismiss">${ICONS.cross}${fresh.length ? 'Dismiss' : 'Close'}</button>
    </div>`;
  box.hidden = false;
}

$('#share-banner').addEventListener('click', async (e) => {
  const act = e.target.closest('button')?.dataset.act;
  if (act === 'dismiss') clearShareLink();
  if (act === 'add' && pendingShare) {
    const { one } = pendingShare;
    const { added } = db.addMany(pendingShare.fresh.map((s) => s.urn));
    clearShareLink();
    await loadSchools();
    if (one) select(one);
    else fitAll();
    toast(`Added ${added.length} school${added.length === 1 ? '' : 's'} to your list`, {
      label: 'Undo',
      icon: 'undo',
      run: async () => {
        for (const urn of added) {
          try {
            db.remove(urn);
          } catch {
            /* already removed */
          }
        }
        await loadSchools();
      },
    });
  }
});

// ---------------------------------------------------------------------------
// Detail view

function showList() {
  state.selected = null;
  state.activeSale = null;
  $('#detail-view').hidden = true;
  $('#list-view').hidden = false;
  layers.sales.clearLayers();
  layers.radius.clearLayers();
  saleMarkers.clear();
  state.priceBreaks = null;
  renderMarkers();
  restyleBoroughs();
  commute.closed();
  if (location.hash) history.replaceState(null, '', location.pathname);
}

function select(urn) {
  const s = state.schools.find((x) => x.urn === urn);
  if (!s) return;
  state.selected = urn;
  sheet.set('half'); // the school's page below, its map above
  state.salesShown = 60;
  state.activeSale = null;
  renderMarkers();
  renderDetail(s);
  drawRadius(s);
  commute.opened(); // after the radius, so a planned journey gets the last say on the view
  restyleBoroughs();
  history.replaceState(null, '', `#school-${urn}`);
}

function drawRadius(s) {
  layers.radius.clearLayers();
  if (s.lat == null) return;
  const circle = L.circle([s.lat, s.lng], {
    radius: Number(prefs.radius) * METRES_PER_MILE,
    color: mapInk().line,
    weight: 1.5,
    dashArray: '5 6',
    fillColor: mapInk().line,
    fillOpacity: 0.04,
    interactive: false,
  }).addTo(layers.radius);
  map.fitBounds(circle.getBounds(), { padding: [30, 30], maxZoom: 16 });
}

function address(s) {
  return [s.street, s.locality, s.address3, s.town, s.postcode].filter(Boolean).join(', ');
}

/** The facts that decide whether a school is an option at all, then the background ones. */
function factLines(s) {
  const line = (items) => items.filter(Boolean).map(esc).join(' · ');
  const key = line([
    s.phase_group,
    ages(s),
    s.gender === 'Girls' || s.gender === 'Boys' ? `${s.gender} only` : null,
    s.religion,
    s.admissions === 'Selective' ? 'Selective' : null,
    s.sixth_form === 'Has a sixth form' ? 'Sixth form' : null,
    s.la,
  ]);
  const more = line([
    s.type,
    s.pupils != null ? `${s.pupils.toLocaleString('en-GB')} pupils${s.capacity ? ` / ${s.capacity.toLocaleString('en-GB')} places` : ''}` : null,
    s.fsm_pct != null ? `${s.fsm_pct}% free school meals` : null,
  ]);
  return `<div class="facts">${key}</div>${more ? `<div class="facts muted">${more}</div>` : ''}`;
}

function link(href, text, icon = '') {
  return href ? `<a class="btn small" href="${esc(href)}" target="_blank" rel="noopener">${icon}${esc(text)} ${ICONS.ext}</a>` : '';
}
/** A quiet link for a school's header. Its icon says where it goes, so there is no arrow as well. */
function textLink(href, text, icon = '') {
  return href ? `<a href="${esc(href)}" target="_blank" rel="noopener" title="Opens in a new tab">${icon}${esc(text)}</a>` : '';
}

// A school's page is a stack of sections that fold down to one line each, with one open at a
// time so that the page stays short and the open one gets the room. Ofsted is open until the user
// chooses otherwise, and the choice sticks from school to school ('' means none).
const sectionOpen = (name) => state.section === name;

/** One section: a heading, a one-line gist (seen while it is shut) and a body with id `name`. */
function sectionHtml(name, title, gist = '', body = '') {
  return `<details class="section" data-section="${name}" ${sectionOpen(name) ? 'open' : ''}>
      <summary><h3>${title}</h3><span class="gist" id="gist-${name}">${gist}</span></summary>
      <div class="section-body" id="${name}">${body}</div>
    </details>`;
}

const ADMISSION_GISTS = {
  council: 'Rules set by the council',
  own: 'Rules set by the school',
  independent: 'Apply to the school',
  special: 'Through an EHC plan',
  post16: 'Apply to the school or college',
};
const homesGist = () => `${prefs.mode === 'rent' ? 'To rent' : 'To buy'}, within ${radiusLabel(prefs.radius)}`;

let titleWatch = null; // shows the school's name in the bar once its own title has scrolled away

const directionsTitle = (home) => `${home ? `Directions from ${home.name}, by public transport` : 'Directions to the school from wherever you are, by public transport'} (opens in a new tab)`;

/** The three things Google Maps can do for a school, as buttons; none for a school with no location. */
function googleLinks(s) {
  if (s.lat == null) return '';
  const spot = { lat: s.lat, lng: s.lng };
  const home = commute.home();
  const button = (href, icon, text, title, extra = '') =>
    `<a class="btn small" href="${esc(href)}" target="_blank" rel="noopener" title="${esc(title)}" ${extra}>${icon}${esc(text)}</a>`;
  return `<div class="map-links" aria-label="In Google Maps">
      ${button(placeUrl({ name: s.name, postcode: s.postcode, ...spot }), ICONS.marker, 'Google Maps', 'The school in Google Maps, with photos and reviews (opens in a new tab)')}
      ${button(streetViewUrl(spot), ICONS.eye, 'Street View', 'Street View at the school (opens in a new tab)')}
      ${button(directionsUrl({ to: spot, from: home }), ICONS.route, 'Directions', directionsTitle(home), 'data-directions')}
    </div>`;
}

/** Home was set, moved or cleared: Directions starts from where it is now. */
function refreshDirections() {
  const link = $('#detail-view [data-directions]');
  const s = selectedSchool();
  if (!link || !s) return;
  link.href = directionsUrl({ to: { lat: s.lat, lng: s.lng }, from: commute.home() });
  link.title = directionsTitle(commute.home());
}

function renderDetail(s) {
  const index = state.schools.indexOf(s);
  const isi = s.ofsted?.inspectorate === 'ISI';
  const docs = [
    textLink(s.website, 'Website', ICONS.globe),
    textLink(s.ofsted?.report_url, isi ? 'ISI reports' : 'Ofsted reports', ICONS.report),
    textLink(s.links.profile, 'School profile', ICONS.gov),
    textLink(s.links.performance, 'Performance', ICONS.gov),
    textLink(s.links.gias, 'DfE record', ICONS.gov),
  ].filter(Boolean);
  const names = ['ofsted', s.results && 'results', 'commute', s.admission && 'admissions', 'homes', 'notes'].filter(Boolean);
  const wanted = prefs.section ?? 'ofsted';
  state.section = names.includes(wanted) || wanted === '' ? wanted : 'ofsted'; // a school without exam results has no such section to be open
  $('#list-view').hidden = true;
  const v = $('#detail-view');
  v.hidden = false;
  v.innerHTML = `
    <div class="detail-bar">
      <button class="back" type="button" data-action="back">${ICONS.back}<span class="bar-label">All schools</span></button>
      <span class="bar-name"><span class="pin-num mini${hollowClass(s)}" style="${pinStyle(s)}">${index + 1}</span><span class="bar-title">${esc(s.name)}</span></span>
      <button class="btn small" type="button" data-action="print" aria-haspopup="dialog" title="Print this school on one sheet, or save it as a PDF">${ICONS.print}<span class="bar-label">Print</span></button>
    </div>
    <div class="detail-head">
      <div class="detail-title">
        <span class="pin-num${hollowClass(s)}" style="${pinStyle(s)}">${index + 1}</span>
        <div>
          <h2>${esc(s.name)}</h2>
          <div class="address">${esc(address(s))}</div>
        </div>
      </div>
      ${googleLinks(s)}
      ${factLines(s)}
      ${docs.length ? `<div class="links">${docs.join('')}</div>` : ''}
    </div>
    ${sectionHtml('ofsted', isi ? 'Inspection' : 'Ofsted', ofstedChip(s), ofstedHtml(s))}
    ${s.results ? sectionHtml('results', 'Results', esc(resultGist(s)), resultsHtml(s)) : ''}
    ${sectionHtml('commute', 'Commute')}
    ${s.admission ? sectionHtml('admissions', 'Admissions', esc([ADMISSION_GISTS[s.admission.kind], demandGist(s)].filter(Boolean).join(' · ')), admissionHtml(s)) : ''}
    ${sectionHtml('homes', 'Homes nearby', esc(homesGist()))}
    ${sectionHtml('notes', 'Your notes', esc(noteGist(s.urn)), noteHtml(s))}`;
  $('#sidebar').scrollTop = 0;

  v.querySelector('[data-action="back"]').addEventListener('click', () => {
    showList();
    fitAll();
  });
  v.querySelector('[data-action="print"]').addEventListener('click', () => openReport(s));
  // The bar names the school once the big title has gone up under it.
  titleWatch?.disconnect();
  if ('IntersectionObserver' in window) {
    const bar = v.querySelector('.detail-bar');
    titleWatch = new IntersectionObserver(([entry]) => bar.classList.toggle('titled', !entry.isIntersecting), { root: $('#sidebar'), rootMargin: '-52px 0px 0px 0px' });
    titleWatch.observe(v.querySelector('.detail-title'));
  }
  if (sectionOpen('homes')) renderHomes(s);
  else clearSales();
}

/** Open one of the school's sections (or, with '', none), and shut the rest. */
function chooseSection(name) {
  const was = state.section;
  state.section = name;
  prefs.section = name;
  savePrefs();
  const view = $('#detail-view');
  for (const d of view.querySelectorAll('details.section')) d.open = d.dataset.section === name;
  const s = selectedSchool();
  if (s && name === 'homes') renderHomes(s); // sold prices are fetched, and dotted on the map, only while the homes section is open
  else if (was === 'homes') clearSales();
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (name) view.querySelector(`[data-section="${name}"]`)?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
}

// A click on a section's heading opens it, or shuts it if it is the open one. The page decides what
// is open (never the browser), so that only one is.
$('#detail-view').addEventListener('click', (e) => {
  const heading = e.target.closest('.section > summary');
  if (!heading) return;
  e.preventDefault();
  const name = heading.parentElement.dataset.section;
  chooseSection(sectionOpen(name) ? '' : name);
});

// The homes section: Buy / Rent switch, portal links, and (when buying) recent sales.
function renderHomes(s) {
  const box = $('#homes');
  if (!box) return;
  box.innerHTML = homesHtml(s);
  $('#gist-homes').textContent = homesGist();
  box.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      if (prefs.mode === b.dataset.mode) return;
      prefs.mode = b.dataset.mode;
      savePrefs();
      renderHomes(s);
    }),
  );
  box.querySelector('#h-radius').addEventListener('change', (e) => {
    prefs.radius = e.target.value;
    savePrefs();
    $('#gist-homes').textContent = homesGist();
    updatePortals(s);
    drawRadius(s);
    loadSales(s);
  });
  box.querySelector('#h-months')?.addEventListener('change', (e) => {
    prefs.months = e.target.value;
    savePrefs();
    loadSales(s);
  });
  box.querySelector('#h-beds').addEventListener('change', (e) => {
    prefs.minBeds = e.target.value;
    savePrefs();
    updatePortals(s);
    renderRentPanel(s);
    restyleBoroughs();
  });
  box.querySelector('#h-price').addEventListener('change', (e) => {
    prefs[prefs.mode === 'rent' ? 'maxRent' : 'maxPrice'] = e.target.value;
    savePrefs();
    updatePortals(s);
    renderRentPanel(s);
  });
  updatePortals(s);
  if (prefs.mode === 'rent') {
    renderRentPanel(s);
    loadRents();
  }
  loadSales(s); // clears the sales layer instead when renting
}

function ofstedHtml(s) {
  const o = s.ofsted || {};
  let h = '';
  if (!o.available) {
    const isi = o.inspectorate === 'ISI';
    return `<p class="muted">${esc(o.note || 'No inspection data.')}</p>${o.report_url ? `<p>${link(o.report_url, isi ? 'Independent Schools Inspectorate' : 'Find reports on Ofsted', ICONS.report)}</p>` : ''}`;
  }
  const colour = LEVELS[o.level || 0].colour;
  const since = o.since ? `<div class="small muted">Ungraded inspection ${esc(monthYear(o.since.date))}: ${esc(o.since.outcome)}</div>` : '';
  h += `<div class="headline"><span class="bar" style="background:${colour}"></span><div>
      <div class="big">${esc(o.headline || 'No grade on file')}</div>
      <div class="small muted">${o.headline_date ? `Inspected ${esc(fmtDate(o.headline_date))}` : ''}</div>${since}
    </div></div>`;
  if (o.concern) h += `<div class="concern">Category of concern: ${esc(o.concern)}</div>`;

  const [latest, ...earlier] = o.inspections;
  if (latest) h += inspectionHtml(latest);
  if (earlier.length) h += `<details class="earlier"><summary>Earlier inspections <span class="muted">(${earlier.length})</span></summary>${earlier.map(inspectionHtml).join('')}</details>`;
  const notes = [];
  if (o.inspections.some((i) => i.kind === 'report_card')) {
    notes.push('Report cards (from November 2025) grade each area on a five-point scale, from urgent improvement to exceptional, with no overall grade.');
  }
  if (o.level_basis) notes.push(`Pin colour reflects the ${esc(o.level_basis)}.`);
  if (o.idaci_quintile) notes.push(`Income deprivation (IDACI) quintile ${esc(o.idaci_quintile)} of 5 (1 = most deprived).`);
  if (notes.length) h += `<p class="note">${notes.join(' ')}</p>`;
  return h;
}

/** One inspection: its date, what it was, and the grade for each area. */
function inspectionHtml(insp) {
  let rows = '';
  if (insp.kind === 'graded' && insp.overall) {
    rows += gradeRow('Overall effectiveness', insp.overall, insp.level, true);
  }
  for (const a of insp.areas || []) rows += gradeRow(a.name, a.grade, a.level);
  if (insp.safeguarding) {
    rows += `<tr><td>Safeguarding</td><td><span class="chip ${insp.safeguarding_ok ? 'l4' : 'l1'}">${esc(insp.safeguarding)}</span></td></tr>`;
  }
  if (insp.kind === 'ungraded') rows += `<tr><td>Outcome</td><td><span class="chip">${esc(insp.outcome)}</span></td></tr>`;
  const meta = [insp.type, insp.published ? `published ${fmtDate(insp.published)}` : null, insp.overall_note].filter(Boolean).map(esc).join(' · ');
  return `<div class="insp">
    <div class="insp-head"><span class="insp-title">${esc(insp.title)}</span><span class="small muted nowrap">${esc(fmtDate(insp.date))}</span></div>
    ${meta ? `<div class="small muted">${meta}</div>` : ''}
    <table class="grades">${rows}</table>
  </div>`;
}

function gradeRow(name, grade, level, strong = false) {
  return `<tr><td>${strong ? `<strong>${esc(name)}</strong>` : esc(name)}</td><td><span class="chip ${level ? `l${level}` : ''}">${esc(grade)}</span></td></tr>`;
}

function options(list, selected) {
  return list.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(selected) ? 'selected' : ''}>${esc(t)}</option>`).join('');
}

function homesHtml(s) {
  const renting = prefs.mode === 'rent';
  const beds = [['', 'Any'], ['1', '1+'], ['2', '2+'], ['3', '3+'], ['4', '4+'], ['5', '5+']];
  const prices = renting
    ? [['', 'No max'], ...MAX_RENTS.map((p) => [String(p), `${gbp.format(p)} pcm`])]
    : [['', 'No max'], ...MAX_PRICES.map((p) => [String(p), shortPrice(p)])];
  const modes = [['buy', `${ICONS.buy}Buy`], ['rent', `${ICONS.rent}Rent`]];
  return `
    <div class="seg mode-seg" role="group" aria-label="Buy or rent">
      ${modes.map(([m, label]) => `<button type="button" class="seg-btn" data-mode="${m}" aria-pressed="${prefs.mode === m}">${label}</button>`).join('')}
    </div>
    <h4>${renting ? 'To rent now' : 'For sale now'}</h4>
    <div class="controls">
      <label class="control">${controlName(ICONS.ruler, 'Within')} <select id="h-radius">${options(RADII, prefs.radius)}</select></label>
      <label class="control">${controlName(ICONS.bed, 'Bedrooms')} <select id="h-beds">${options(beds, prefs.minBeds)}</select></label>
      <label class="control">${controlName(renting ? ICONS.rent : ICONS.buy, renting ? 'Max rent' : 'Max price')} <select id="h-price">${options(prices, renting ? prefs.maxRent : prefs.maxPrice)}</select></label>
    </div>
    <div class="portals" id="portals"></div>
    <p class="note" id="portal-note"></p>
    ${
      renting
        ? `<h4>Typical rents in ${esc(s.la || 'this borough')}</h4><div id="rent-panel"></div>`
        : `<h4>Recently sold nearby</h4>
    <div class="controls">
      <label class="control">${controlName(ICONS.calendar, 'Sold in the last')} <select id="h-months">${options(PERIODS, prefs.months)}</select></label>
    </div>
    <div id="sales" style="margin-top:10px"></div>`
    }`;
}

function portalLinks(postcode, radius, minBeds, maxPrice, mode = 'buy') {
  const rent = mode === 'rent';
  const pc = postcode.toUpperCase().trim();
  const slug = pc.toLowerCase().replace(/\s+/g, '-');
  const r = Number(radius);
  const rmRadius = { 0.25: '0.25', 0.5: '0.5', 1: '1.0' }[r] || String(r);

  // Rightmove's search.html?searchLocation=... only opens an empty form; the postcode page runs the search.
  const rm = new URLSearchParams({ radius: rmRadius });
  if (minBeds) rm.set('minBedrooms', minBeds);
  if (maxPrice) rm.set('maxPrice', maxPrice);

  const zp = new URLSearchParams({ q: pc, radius: String(r), search_source: rent ? 'to-rent' : 'for-sale' });
  if (rent) zp.set('price_frequency', 'per_month');
  if (minBeds) zp.set('beds_min', minBeds);
  if (maxPrice) zp.set('price_max', maxPrice);

  const otm = new URLSearchParams({ radius: String(r) });
  if (minBeds) otm.set('min-bedrooms', minBeds);
  if (maxPrice) otm.set('max-price', maxPrice);

  const word = rent ? 'to-rent' : 'for-sale';
  return [
    { id: 'rightmove', name: 'Rightmove', url: `https://www.rightmove.co.uk/property-${word}/${pc.replace(/\s+/g, '-')}.html?${rm}` },
    { id: 'zoopla', name: 'Zoopla', url: `https://www.zoopla.co.uk/${word}/property/${slug}/?${zp}` },
    { id: 'onthemarket', name: 'OnTheMarket', url: `https://www.onthemarket.com/${word}/property/${slug}/?${otm}` },
  ];
}

function updatePortals(s) {
  const box = $('#portals');
  if (!box) return;
  if (!s.postcode) {
    box.innerHTML = '<p class="muted">This school has no postcode on record.</p>';
    $('#portal-note').textContent = '';
    return;
  }
  const rent = prefs.mode === 'rent';
  const max = rent ? prefs.maxRent : prefs.maxPrice;
  box.innerHTML = portalLinks(s.postcode, prefs.radius, prefs.minBeds, max, prefs.mode)
    .map((p) => `<a class="btn portal" href="${esc(p.url)}" target="_blank" rel="noopener"><span class="portal-name">${ICONS.house}${esc(p.name)}</span><small>${rent ? 'rentals' : 'live listings'} ${ICONS.ext}</small></a>`)
    .join('');
  const maxLabel = max ? (rent ? `up to ${gbp.format(Number(max))} pcm` : `up to ${shortPrice(Number(max))}`) : null;
  const filters = [prefs.minBeds ? `${prefs.minBeds}+ bedrooms` : null, maxLabel].filter(Boolean);
  $('#portal-note').textContent = `Opens each portal's current ${rent ? 'rentals' : 'listings'} within ${radiusLabel(prefs.radius)} of ${s.postcode}${filters.length ? `, ${filters.join(', ')}` : ''}.`;
}

// ---------------------------------------------------------------------------
// Recently sold (HM Land Registry)

/** Take the sold prices off the map and out of the key. */
function clearSales() {
  layers.sales.clearLayers();
  saleMarkers.clear();
  state.priceBreaks = null;
  state.sales = null;
  renderLegend();
}

async function loadSales(s) {
  const key = `${s.urn}|${prefs.radius}|${prefs.months}`;
  if (prefs.mode !== 'buy') return clearSales(); // sold prices are only relevant when buying
  layers.sales.clearLayers();
  saleMarkers.clear();
  state.priceBreaks = null;
  if (s.lat == null) {
    state.sales = { key, status: 'error', error: 'This school has no recorded location.' };
    renderSales(s);
    return;
  }
  if (state.salesCache.has(key)) {
    state.sales = { key, status: 'ready', data: state.salesCache.get(key) };
    renderSales(s);
    return;
  }
  state.sales = { key, status: 'loading' };
  renderSales(s);
  try {
    const data = await db.salesNear(s.urn, Number(prefs.radius), Number(prefs.months));
    state.salesCache.set(key, data);
    if (state.sales?.key !== key) return; // the user moved on
    state.sales = { key, status: 'ready', data };
  } catch (e) {
    if (state.sales?.key !== key) return;
    state.sales = { key, status: 'error', error: e.message };
  }
  if (state.selected === s.urn) renderSales(s);
}

function filteredSales() {
  const data = state.sales?.data;
  if (!data) return [];
  const list = data.sales.filter((x) => state.salesTypes.has(x.type));
  const sorters = {
    date: (a, b) => (b.date || '').localeCompare(a.date || '') || b.price - a.price,
    'price-desc': (a, b) => b.price - a.price,
    'price-asc': (a, b) => a.price - b.price,
    distance: (a, b) => a.distance_m - b.distance_m,
  };
  return list.sort(sorters[state.salesSort]);
}

function quantileBreaks(prices) {
  const sorted = [...prices].sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return [q(0.2), q(0.4), q(0.6), q(0.8)];
}
function priceColour(price) {
  const b = state.priceBreaks;
  if (!b) return priceRamp()[2];
  const i = b.findIndex((x) => price < x);
  return priceRamp()[i === -1 ? 4 : i];
}

function renderSales(s) {
  const box = $('#sales');
  if (!box) return;
  const st = state.sales;
  if (!st || st.status === 'loading') {
    box.innerHTML = '<div class="loading-row"><span class="spinner"></span>Fetching HM Land Registry sales near the school…</div>';
    renderLegend();
    return;
  }
  if (st.status === 'error') {
    box.innerHTML = `<div class="error-box">${esc(st.error)}</div><p><button class="btn small" id="sales-retry" type="button">${ICONS.retry}Try again</button></p>`;
    $('#sales-retry')?.addEventListener('click', () => {
      state.salesCache.delete(st.key);
      loadSales(s);
    });
    renderLegend();
    return;
  }

  const data = st.data;
  const stats = data.stats;

  if (!data.sales.length) {
    box.innerHTML = `<p class="muted">No sales registered within ${radiusLabel(prefs.radius)} since ${fmtDate(data.since)}.</p>`;
    renderLegend();
    return;
  }

  const list = filteredSales();
  const shown = list.slice(0, state.salesShown);
  const medians = [stats.median_house && `median house <strong>${shortPrice(stats.median_house)}</strong>`, stats.median_flat && `flat <strong>${shortPrice(stats.median_flat)}</strong>`].filter(Boolean);
  box.innerHTML = `
    <p class="sales-headline">${[`<strong>${stats.count.toLocaleString('en-GB')}</strong> ${stats.count === 1 ? 'sale' : 'sales'} since ${monthYear(data.since)}`, ...medians].join(' · ')}</p>
    ${typeChart(data.sales)}
    <div class="sales-bar">
      <span class="small muted">${countOf(list.length, 'sale')} at ${countOf(salesByPostcode(list).length, 'postcode')} on the map</span>
      <select id="sales-sort" aria-label="Sort sales">
        ${options([['date', 'Newest first'], ['price-desc', 'Highest price'], ['price-asc', 'Lowest price'], ['distance', 'Nearest']], state.salesSort)}
      </select>
    </div>
    <ul class="sales" id="sales-list">${shown.map(saleItem).join('')}</ul>
    ${list.length > shown.length ? `<p><button class="btn small" id="sales-more" type="button">${ICONS.more}Show ${Math.min(60, list.length - shown.length)} more</button></p>` : ''}
    <p class="note">Sales registered with HM Land Registry since ${fmtDate(data.since)} (newest on file: ${fmtDate(data.latest)}). Registration lags completion by a few weeks to months. ${nonMarketNote(data.sales)}</p>`;

  state.priceBreaks = quantileBreaks(data.sales.map((x) => x.price));
  drawSales(list);
  renderLegend();

  box.querySelectorAll('[data-type]').forEach((b) =>
    b.addEventListener('click', () => {
      const t = b.dataset.type;
      if (state.salesTypes.has(t)) state.salesTypes.delete(t);
      else state.salesTypes.add(t);
      renderSales(s);
      $(`#sales [data-type="${t}"]`)?.focus(); // the chart was redrawn under the pointer
    }),
  );
  $('#sales-sort').addEventListener('change', (e) => {
    state.salesSort = e.target.value;
    renderSales(s);
  });
  $('#sales-more')?.addEventListener('click', () => {
    state.salesShown += 60;
    renderSales(s);
  });
  const ul = $('#sales-list');
  ul.addEventListener('click', (e) => {
    const li = e.target.closest('.sale');
    if (li) focusSale(li.dataset.id, true);
  });
  ul.addEventListener('mouseover', (e) => {
    const li = e.target.closest('.sale');
    if (li) highlightSale(li.dataset.id);
  });
  ul.addEventListener('mouseleave', () => highlightSale(null));
}

/**
 * A bar for the median price of each property type. A row is also the switch that shows or
 * hides that type in the list and on the map. "Other" is too mixed to draw against homes.
 */
function typeChart(sales) {
  const rows = pricesByType(sales);
  const homes = (r) => r.code !== 'O' && r.median;
  const top = Math.max(...rows.filter(homes).map((r) => r.median), 1);
  const detail = (r) => {
    const from = r.median ? `median ${gbp.format(r.median)} from ${countOf(r.market, 'market sale')}` : 'no market sale to take a median of';
    return `${r.label}: ${countOf(r.count, 'sale')}, ${from}${r.code === 'O' ? '. A mix of property, so it has no bar' : ''}`;
  };
  return `<div class="type-chart" role="group" aria-label="Median price by property type. Choose which types are shown.">
    <div class="tc-head" aria-hidden="true"><span>Show</span><span>Median price</span></div>
    ${rows
      .map(
        (r) => `<button type="button" class="tc-row" data-type="${r.code}" aria-pressed="${state.salesTypes.has(r.code)}" title="${esc(detail(r))}">
      <span class="tc-box" aria-hidden="true"></span>
      <span class="tc-name">${esc(TYPE_LABELS[r.code])} <span class="tc-count">${r.count.toLocaleString('en-GB')}</span></span>
      <span class="tc-track" aria-hidden="true">${homes(r) ? `<i style="width:${((r.median / top) * 100).toFixed(1)}%"></i>` : ''}</span>
      <span class="tc-value">${r.median ? shortPrice(r.median) : '–'}</span>
    </button>`,
      )
      .join('')}
  </div>`;
}

/** Why a median can rest on fewer sales than are counted beside it. */
function nonMarketNote(sales) {
  const n = sales.filter((x) => !x.standard).length;
  if (!n) return '';
  return `Medians leave out ${countOf(n, 'non-market sale')} (repossessions, transfers to companies and the like), though ${n === 1 ? 'it is' : 'they are'} counted and listed.`;
}

function saleItem(x) {
  const meta = [TYPE_LABELS[x.type], x.tenure, x.new_build ? 'New build' : null, x.standard ? null : 'Non-market sale', `${fmtDistance(x.distance_m)} away`]
    .filter(Boolean)
    .join(' · ');
  return `<li class="sale${state.activeSale === x.id ? ' active' : ''}" data-id="${esc(x.id)}">
    <span class="swatch" style="background:${priceColour(x.price)}"></span>
    <div><div class="sale-addr">${esc(x.address)}, ${esc(x.postcode)}</div><div class="sale-meta">${esc(meta)}</div></div>
    <div><div class="sale-price">${gbp.format(x.price)}</div><div class="sale-date">${esc(fmtDate(x.date))}</div></div>
  </li>`;
}

let highlighted = null; // the sold-price dot picked out from the list or by a click

const countOf = (n, word) => `${n.toLocaleString('en-GB')} ${word}${n === 1 ? '' : 's'}`;

/** One dot for each postcode, coloured by what sold there. */
function drawSales(list) {
  layers.sales.clearLayers();
  saleMarkers.clear();
  highlighted = null;
  for (const group of salesByPostcode(list)) {
    const m = L.circleMarker([group.lat, group.lng], { renderer: canvas, ...saleDotStyle(), fillColor: priceColour(group.price), fillOpacity: 0.88 });
    m.group = group;
    m.bindTooltip(saleTooltip(group), { direction: 'top', offset: [0, -4] });
    m.on('click', () => focusSale(group.sales[0].id, false));
    m.addTo(layers.sales);
    for (const x of group.sales) saleMarkers.set(x.id, m);
  }
}

function saleDotStyle() {
  const zoom = map.getZoom();
  return { radius: saleDotRadius(zoom), weight: zoom >= 15 ? 1 : 0.5, color: '#ffffff' };
}

/** What a dot says: about one sale (`one`, or the only one there), or about its postcode. */
function saleTooltip(group, one = group.sales.length === 1 ? group.sales[0] : null) {
  const count = group.sales.length;
  if (one) {
    return `<strong>${gbp.format(one.price)}</strong> · ${esc(fmtDate(one.date))}<br>${esc(one.address)}, ${esc(one.postcode)}<br><span class="muted">${esc(TYPE_LABELS[one.type])}${one.tenure ? ` · ${esc(one.tenure)}` : ''}${count > 1 ? ` · one of ${count} sales at this postcode` : ''}</span>`;
  }
  const lines = group.sales.slice(0, 4).map((x) => `${gbp.format(x.price)} <span class="muted">${esc(TYPE_LABELS[x.type])} · ${esc(fmtDate(x.date))}</span>`);
  if (count > lines.length) lines.push(`<span class="muted">and ${count - lines.length} more</span>`);
  return `<strong>${count} sales at ${esc(group.postcode)}</strong> · median ${gbp.format(group.price)}<br>${lines.join('<br>')}`;
}

map.on('zoomend', () => {
  const style = saleDotStyle();
  layers.sales.eachLayer((m) => m !== highlighted && m.setStyle(style));
});

/** Pick out the dot holding a sale; `named` makes its label about that sale alone. */
function highlightSale(id, named = true) {
  const m = (id && saleMarkers.get(id)) || null;
  if (highlighted && highlighted !== m) {
    highlighted.setStyle(saleDotStyle());
    highlighted.setTooltipContent(saleTooltip(highlighted.group));
    highlighted.closeTooltip();
  }
  highlighted = m;
  if (!m) return;
  m.setStyle({ radius: Math.max(9, saleDotRadius(map.getZoom()) + 3), weight: 2.5, color: mapInk().mark });
  m.bringToFront();
  m.setTooltipContent(saleTooltip(m.group, named ? m.group.sales.find((x) => x.id === id) : undefined));
  m.openTooltip();
}

function focusSale(id, fromList) {
  state.activeSale = id;
  if (!fromList) showInList(id);
  document.querySelectorAll('.sale.active').forEach((el) => el.classList.remove('active'));
  const li = document.querySelector(`.sale[data-id="${CSS.escape(id)}"]`);
  li?.classList.add('active');
  if (!fromList) li?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const m = saleMarkers.get(id);
  if (m && fromList) {
    sheet.showMap();
    map.panTo(m.getLatLng());
  }
  highlightSale(id, fromList);
}

/** Lengthen the list of sales far enough to include one picked on the map. */
function showInList(id) {
  const at = filteredSales().findIndex((x) => x.id === id);
  const school = selectedSchool();
  if (at < state.salesShown || !school) return;
  state.salesShown = Math.ceil((at + 1) / 60) * 60;
  renderSales(school);
}

// ---------------------------------------------------------------------------
// Side by side: the whole list in one table, to rank and annotate (table.js)

const notes = new Notes();
const tableBox = $('#table');
const salesKey = (urn) => `${urn}|${prefs.radius}|${prefs.months}`;
const salesFailed = new Map(); // sales key -> why the look-up failed
let salesJob = null; // { done, total } while sold prices are fetched for the whole list

const noteGist = (urn) => {
  const text = notes.get(urn).trim().replace(/\s+/g, ' ');
  return text ? (text.length > 44 ? `${text.slice(0, 43)}…` : text) : 'Private, kept in this browser';
};
const noteBox = (s, rows, hint) => `<textarea data-note="${s.urn}" rows="${rows}" maxlength="2000" aria-label="Your notes on ${esc(s.name)}" placeholder="${hint}">${esc(notes.get(s.urn))}</textarea>`;
const noteHtml = (s) => `${noteBox(s, 4, 'The open day, who to ask, what you thought…')}<p class="note">Only you see these: they are saved in this browser, not in a shared link.</p>`;

/** Make a notes box as tall as what is in it. */
function fitNote(el) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

document.addEventListener('input', (e) => {
  const urn = Number(e.target.dataset?.note);
  if (!urn) return;
  notes.set(urn, e.target.value);
  fitNote(e.target);
  const printed = e.target.parentElement.querySelector('.print-note'); // what the table prints in the box's place
  if (printed) printed.textContent = e.target.value;
  const gist = e.target.closest('[data-section="notes"]')?.querySelector('.gist');
  if (gist) gist.textContent = noteGist(urn);
});

function openTable() {
  tableBox.showModal();
  renderTable();
  if (state.rents?.state !== 'ready') loadRents().then(renderTable);
}

/** What the table is made from besides the schools themselves (see tableRows in table.js). */
function tableInputs(places = true) {
  const journeys = places && commute.ready();
  return {
    home: places ? commute.home() : null,
    trip: (urn) => (journeys ? commute.ranked(urn) : null),
    sold: (urn) => state.salesCache.get(salesKey(urn)),
    rent: (school) => rentOf(state.rents?.boroughs?.[school.la]),
    note: (urn) => notes.get(urn),
  };
}

/**
 * The side-by-side table as HTML. With `controls` its rows can be reordered and annotated;
 * without, it is for paper. `places` says whether home and work may appear in it.
 */
function sideTable({ controls = true, places = true } = {}) {
  const inputs = tableInputs(places);
  const { home } = inputs;
  const journeys = places && commute.ready();
  const rows = tableRows(state.schools, inputs);
  const byUrn = new Map(state.schools.map((x) => [x.urn, x]));

  const heads = [
    '<th class="c-rank"><span class="sr-only">Order</span></th>',
    '<th>School</th>',
    '<th>Ofsted</th>',
    '<th>Results <span>primary tests or GCSEs</span></th>',
    '<th>Sought-after <span>first choices per place</span></th>',
    home ? '<th>From home <span>in a straight line</span></th>' : '',
    journeys ? '<th>Commute <span>home → school → work</span></th>' : '',
    `<th>Homes sold nearby <span>within ${esc(radiusLabel(prefs.radius))}, ${esc(PERIODS.find(([v]) => v === prefs.months)?.[1] || '')}</span></th>`,
    `<th>Rent <span>borough average, ${esc(bedLabel())}</span></th>`,
    controls ? '<th class="c-note">Your notes</th>' : '',
  ].filter(Boolean);

  const dash = '<span class="muted">–</span>';
  const body = rows.map((r, i) => {
    const school = byUrn.get(r.urn);
    const failed = salesFailed.get(salesKey(r.urn));
    const cell = (label, html, cls = '') => `<td data-label="${label}"${cls ? ` class="${cls}"` : ''}><div>${html}</div></td>`;
    const pin = `<span class="pin-num${hollowClass(school)}" style="${pinStyle(school)}">${r.rank}</span>`;
    const cells = [
      controls
        ? `<td class="c-rank"><div class="rank">
        <span class="grip" draggable="true" title="Drag to reorder">${ICONS.grip}</span>
        ${pin}
        <span class="moves">
          <button type="button" class="icon-btn" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(r.name)} up">${ICONS.up}</button>
          <button type="button" class="icon-btn" data-move="1" ${i === rows.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(r.name)} down">${ICONS.more}</button>
        </span>
      </div></td>`
        : `<td class="c-rank">${pin}</td>`,
      `<td class="c-name">${controls ? `<button type="button" class="linkish find-name" data-open title="Open this school">${esc(r.name)}</button>` : `<strong>${esc(r.name)}</strong>`}<div class="muted small">${esc(r.about)}</div></td>`,
      cell('Ofsted', controls ? ofstedChip(school) : `${ofstedChip(school, false)}${school.ofsted?.headline_date ? `<div class="muted small">${esc(monthYear(school.ofsted.headline_date))}</div>` : ''}`),
      cell('Results', resultHeadlines(school).map((h) => `<strong>${esc(h.value)}</strong><div class="muted small">${esc(h.label)}</div>`).join('') || dash),
      cell('First choices per place', r.demand.length ? r.demand.map((c) => `<div title="${esc(c.title)}">${esc(c.text.replace(' first choices per place', ''))}</div>`).join('') : dash),
      home ? cell('From home', r.miles == null ? dash : esc(milesText(r.miles))) : '',
      journeys
        ? cell('Commute', r.trip ? `<strong>${r.trip.minutes} min</strong><div class="muted small">leave ${r.trip.leave}</div><div class="muted small">at work ${r.trip.atWork}</div>` : r.tripError ? `<span class="muted small">${esc(r.tripError)}</span>` : dash)
        : '',
      cell(
        'Homes sold nearby',
        r.sold
          ? r.sold.count
            ? `<strong>${esc(shortPrice(r.sold.median))}</strong><div class="muted small">median of ${num(r.sold.count)} ${r.sold.count === 1 ? 'sale' : 'sales'}</div>`
            : '<span class="muted small">None sold</span>'
          : failed
            ? `<span class="muted small" title="${esc(failed)}">Could not look up</span>`
            : dash,
      ),
      cell('Rent', r.rent == null ? dash : `<strong>${esc(gbp.format(r.rent))}</strong><div class="muted small">a month, ${esc(school.la)}</div>`),
      controls ? cell('Your notes', `${noteBox(school, 1, 'Add a note')}<div class="print-note">${esc(r.note)}</div>`, 'c-note') : '',
    ].filter(Boolean);
    const cut = i === PREFERENCES - 1 && rows.length > PREFERENCES
      ? `<tr class="cut"><td colspan="${heads.length}">One application names up to ${PREFERENCES} schools: the ones above this line.</td></tr>`
      : '';
    return `<tr data-urn="${r.urn}">${cells.join('')}</tr>${cut}`;
  });
  return { journeys, html: `<table class="side"><thead><tr>${heads.join('')}</tr></thead><tbody>${body.join('')}</tbody></table>` };
}

/** Where the table's figures come from, in one paragraph. */
function tableSources(journeys, dated = true) {
  const when = journeys ? ` Commutes: TfL Journey Planner, ${esc(commute.when())}. ${TFL_CREDIT}` : '';
  return `Ofsted outcomes to ${esc(db.meta.ofsted_as_at || 'n/a')}. Results: DfE; the expected standard is in reading, writing and maths at the end of primary, Attainment 8 is a GCSE points average. First choices per place: DfE, entry in September ${esc(db.meta.demand?.year ?? 'n/a')}; a school can be oversubscribed with fewer first choices than places.${when} Sold prices: HM Land Registry. Rents: ONS${state.rents?.month ? `, ${esc(monthYear(`${state.rents.month}-01`))}` : ''}.${dated ? ` Schoolside, ${esc(fmtDate(new Date().toISOString().slice(0, 10)))}.` : ''}`;
}

function renderTable() {
  if (!tableBox.open) return;
  // Redrawing must not interrupt someone who is typing a note.
  const typing = document.activeElement?.matches?.('#table textarea[data-note]') ? document.activeElement : null;
  const caret = typing && { urn: typing.dataset.note, start: typing.selectionStart, end: typing.selectionEnd };

  const { html, journeys } = sideTable();
  $('#table-body').innerHTML = html;
  for (const el of tableBox.querySelectorAll('textarea[data-note]')) fitNote(el);

  // What can still be filled in, and how it is going.
  const tools = [];
  const progress = commute.rankProgress();
  if (journeys && !allRanked()) {
    const busy = progress?.status === 'loading';
    tools.push(`<button type="button" class="btn small" data-tool="commute" ${busy ? 'disabled' : ''}>${ICONS.route}Work out commutes</button>
      ${busy ? `<span class="muted small" role="status">${progress.done} of ${progress.total}${progress.wait ? ` · pausing ${progress.wait}s for TfL's limit` : ''}…</span>` : ''}`);
  }
  if (salesJob || unsold().length) {
    tools.push(`<button type="button" class="btn small" data-tool="sold" ${salesJob ? 'disabled' : ''}>${ICONS.buy}Look up sold prices</button>
      ${salesJob ? `<span class="muted small" role="status">${salesJob.done} of ${salesJob.total}…</span>` : ''}`);
  }
  if (!journeys) tools.push(`<span class="muted small">Pin your home and work under Commute to compare the journeys.</span>`);
  $('#table-tools').innerHTML = tools.join('');
  $('#table-foot').innerHTML = tableSources(journeys);

  if (caret) {
    const again = tableBox.querySelector(`textarea[data-note="${caret.urn}"]`);
    again?.focus();
    again?.setSelectionRange(caret.start, caret.end);
  }
}

/** The schools whose nearby sold prices have not been looked up (for the radius and period chosen). */
const unsold = () => state.schools.filter((x) => x.lat != null && !state.salesCache.has(salesKey(x.urn)));
/** Whether every school on the list has a commute worked out. */
const allRanked = () => commute.rankProgress()?.status === 'ready' && state.schools.every((x) => commute.ranked(x.urn));

/** Sold prices for every school that does not have them yet, one school at a time. */
/** Look up the homes sold near one school, for the table, the report or a school's sheet. */
async function loadSalesFor(school) {
  const key = salesKey(school.urn);
  try {
    state.salesCache.set(key, await db.salesNear(school.urn, Number(prefs.radius), Number(prefs.months)));
    salesFailed.delete(key);
  } catch (e) {
    salesFailed.set(key, e.message);
  }
}

async function loadAllSales(onProgress = () => {}) {
  const todo = unsold();
  const job = (salesJob = { done: 0, total: todo.length });
  renderTable();
  for (const school of todo) {
    await loadSalesFor(school);
    if (salesJob !== job) return;
    job.done++;
    onProgress(job);
    renderTable();
  }
  salesJob = null;
  renderTable();
}

async function moveSchool(urn, index, focus) {
  if (!db.move(urn, index)) return;
  await loadSchools(); // renumbers the pins and the cards, and redraws this table
  if (focus) {
    const row = tableBox.querySelector(`tr[data-urn="${urn}"]`);
    (row?.querySelector(`[data-move="${focus}"]:not([disabled])`) || row?.querySelector('[data-move]:not([disabled])'))?.focus();
  }
}

$('#table-btn').addEventListener('click', openTable);
$('#table-print').addEventListener('click', () => {
  printPage(`<h1>Your schools, side by side</h1>${$('#table-body').innerHTML}<p class="td-foot">${$('#table-foot').innerHTML}</p>`, 'wide');
});
$('#table-csv').addEventListener('click', () => {
  const csv = tableCsv(state.schools, {
    ...tableInputs(),
    soldLabel: `within ${radiusLabel(prefs.radius)}, ${PERIODS.find(([v]) => v === prefs.months)?.[1] || ''}`,
    rentLabel: bedLabel(),
  });
  // The byte-order mark tells Excel that the file is UTF-8, so that "£" and "½" survive.
  saveFile(`schoolside-${new Date().toISOString().slice(0, 10)}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
});
tableBox.addEventListener('click', (e) => {
  if (e.target === tableBox || e.target.closest('[data-close]')) return void tableBox.close();
  const tool = e.target.closest('[data-tool]')?.dataset.tool;
  if (tool === 'commute') return void commute.rank();
  if (tool === 'sold') return void loadAllSales();
  const row = e.target.closest('tr[data-urn]');
  if (!row) return;
  const urn = Number(row.dataset.urn);
  const step = Number(e.target.closest('[data-move]')?.dataset.move);
  if (step) {
    moveSchool(urn, state.schools.findIndex((x) => x.urn === urn) + step, step);
  } else if (e.target.closest('[data-open]')) {
    tableBox.close();
    select(urn);
  }
});

// Dragging a row by its handle. The row under the pointer shows a line where it would land.
let dragged = null;
const clearDrop = () => tableBox.querySelectorAll('.drop-before, .drop-after, .dragging').forEach((el) => el.classList.remove('drop-before', 'drop-after', 'dragging'));
tableBox.addEventListener('dragstart', (e) => {
  const row = e.target.closest?.('.grip')?.closest('tr[data-urn]');
  if (!row) return;
  dragged = Number(row.dataset.urn);
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', row.querySelector('.find-name').textContent);
  e.dataTransfer.setDragImage(row, 24, 20);
  row.classList.add('dragging');
});
tableBox.addEventListener('dragover', (e) => {
  const row = e.target.closest?.('tr[data-urn]');
  if (dragged == null || !row) return;
  e.preventDefault();
  const box = row.getBoundingClientRect();
  const lower = e.clientY > box.top + box.height / 2;
  for (const el of tableBox.querySelectorAll('.drop-before, .drop-after')) el.classList.remove('drop-before', 'drop-after');
  row.classList.add(lower ? 'drop-after' : 'drop-before');
});
tableBox.addEventListener('drop', (e) => {
  const row = e.target.closest?.('tr[data-urn]');
  if (dragged == null || !row) return;
  e.preventDefault();
  const order = state.schools.map((x) => x.urn);
  const to = dropIndex(order.indexOf(dragged), order.indexOf(Number(row.dataset.urn)), row.classList.contains('drop-after'));
  const urn = dragged;
  dragged = null;
  clearDrop();
  moveSchool(urn, to);
});
tableBox.addEventListener('dragend', () => {
  dragged = null;
  clearDrop();
});

// ---------------------------------------------------------------------------
// The printed report: a map, the table and a page for each school (report.js draws the map)

const reportBox = $('#report');
let reportFor = null; // the one school to print, or null for the whole list
let reportJob = null; // the document being put together; replaced when it is cancelled or restarted
let onRankStep = null; // called as each commute comes in, while a report waits for them

/** Ask what to include: for the whole list, or for one school's sheet. */
function openReport(school = null) {
  reportFor = school;
  const n = state.schools.length;
  const noted = (school ? [school] : state.schools).some((x) => notes.get(x.urn).trim());
  $('#report-heading').textContent = school ? 'Print this school' : 'Print a report';
  $('#rp-intro').textContent = school
    ? `${school.name} on one sheet, to take to an open day or pass on: where it is, its inspection grades, exam results, admissions and the homes nearby.`
    : `Everything here about your ${n === 1 ? 'school' : `${n} schools`} in one document: a map, ${n > 1 ? 'the side-by-side table, ' : ''}and a page for each school, in your order.`;
  $('#rp-sold-label').textContent = school ? 'Homes sold near the school' : 'Homes sold near each school';
  $('#rp-sold-hint').textContent = school ? 'looked up now, if they have not been yet' : 'looked up now, a few seconds a school';
  $('#rp-places-label').textContent = `My home and work, with the ${school ? 'commute' : 'commutes'}`;
  $('#rp-notes-label').textContent = school ? 'My note' : 'My notes';
  $('#rp-places-row').hidden = !(commute.home() || commute.work());
  $('#rp-notes-row').hidden = !noted;
  $('#rp-sold').checked = prefs.reportSold;
  $('#rp-places').checked = prefs.reportPlaces;
  $('#rp-notes').checked = prefs.reportNotes;
  $('#rp-working').hidden = true;
  $('#rp-go').disabled = false;
  reportBox.showModal();
}

/** Fetch what the document needs and does not have yet, showing how far it has got, then print. */
async function makeReport() {
  Object.assign(prefs, { reportSold: $('#rp-sold').checked, reportPlaces: $('#rp-places').checked, reportNotes: $('#rp-notes').checked });
  savePrefs();
  const want = {
    sold: prefs.reportSold,
    places: prefs.reportPlaces && !$('#rp-places-row').hidden,
    notes: prefs.reportNotes && !$('#rp-notes-row').hidden,
  };
  const one = reportFor;
  const job = (reportJob = {});
  const journeys = want.places && commute.ready();
  const todo = {
    map: state.boroughs ? 0 : 1,
    rents: state.rents?.state === 'ready' ? 0 : 1,
    sold: !want.sold ? 0 : one ? Number(one.lat != null && !state.salesCache.has(salesKey(one.urn))) : unsold().length,
    commutes: !journeys ? 0 : one ? Number(!commute.ranked(one.urn) && one.lat != null) : allRanked() ? 0 : state.schools.filter((x) => x.lat != null).length,
  };
  const total = todo.map + todo.rents + todo.sold + todo.commutes;
  let done = 0;
  const show = (text, at = done) => {
    $('#rp-progress').max = Math.max(total, 1);
    $('#rp-progress').value = at;
    $('#rp-status').textContent = text;
  };
  $('#rp-go').disabled = true;
  $('#rp-working').hidden = total === 0;

  if (todo.map) {
    show('The map…');
    await loadBoroughs().catch(() => {}); // without the outlines the dots are still drawn
    done += 1;
  }
  if (todo.rents) {
    show('Borough rents…');
    await loadRents();
    done += 1;
  }
  if (todo.sold && one) {
    show('Homes sold nearby…');
    await loadSalesFor(one);
  } else if (todo.sold) {
    show(`Homes sold nearby: 0 of ${todo.sold}…`);
    await loadAllSales((sales) => show(`Homes sold nearby: ${sales.done} of ${sales.total}…`, done + sales.done));
  }
  done += todo.sold;
  let trip = null; // one school's commute
  if (journeys && one && reportJob === job) {
    if (todo.commutes) show('The commute…');
    trip = await commute.tripFor(one);
  } else if (todo.commutes && reportJob === job) {
    onRankStep = () => {
      const p = commute.rankProgress();
      if (p) show(`Commutes: ${p.done} of ${p.total}${p.wait ? `, pausing ${p.wait}s for TfL's limit` : ''}…`, done + p.done);
    };
    show(`Commutes: 0 of ${todo.commutes}…`);
    await commute.rank();
    onRankStep = null;
  }
  if (reportJob !== job || !reportBox.open) return; // cancelled meanwhile
  reportJob = null;
  reportBox.close();
  printPage(one ? sheetHtml(one, want, trip) : reportHtml(want), one ? 'report sheet' : 'report');
}

$('#report-btn').addEventListener('click', () => openReport());
$('#rp-go').addEventListener('click', makeReport);
reportBox.addEventListener('click', (e) => {
  if (e.target === reportBox || e.target.closest('[data-close]')) reportBox.close();
});
reportBox.addEventListener('close', () => {
  reportJob = null;
});

const reportDate = () => fmtDate(new Date().toISOString().slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' });
/** The paragraphs of "About the data": the sources, then the licences. */
const aboutParagraphs = () => [...document.querySelectorAll('#about > p:not([hidden])')].slice(0, 2).map((el) => `<p>${el.innerHTML}</p>`);
const siteAddress = () => location.host + location.pathname.replace(/\/$/, '');
/** Home and work as the map's squares, for a document that may show them. */
const reportPlaces = (places) =>
  [places && commute.home() && { ...commute.home(), letter: 'H', name: 'Home' }, places && commute.work() && { ...commute.work(), letter: 'W', name: 'Work' }].filter(Boolean);

/** One school on one sheet: its name and a small map, then everything the school's page says. */
function sheetHtml(s, { places, notes: withNotes }, ranked) {
  const i = state.schools.indexOf(s);
  const squares = reportPlaces(places);
  const map = overviewSvg({
    boroughs: state.boroughs,
    schools: [{ number: i + 1, name: s.name, lat: s.lat, lng: s.lng, colour: colourFor(s), hollow: isHollow(s) }],
    places: squares,
    aspect: 2.2,
    dot: 0.03, // it is printed half a page wide,
    minKm: 14, // and shows the boroughs around the school
  });
  const where = map && `<figure class="rp-map">${map}${squares.length ? `<figcaption>${squares.map((x) => `<span><b>${x.letter}</b>${x.name}</span>`).join('')}</figcaption>` : ''}</figure>`;
  const sources = [
    `Ofsted outcomes to ${esc(db.meta.ofsted_as_at || 'n/a')}.`,
    'Exam results and application figures: DfE.',
    'Sold prices: HM Land Registry.',
    `Rents: ONS${state.rents?.month ? `, ${esc(monthYear(`${state.rents.month}-01`))}` : ''}.`,
    ranked?.trip ? `Journey: TfL Journey Planner, ${esc(commute.when())}. ${TFL_CREDIT}` : '',
    `Made with Schoolside (${esc(siteAddress())}) on ${esc(reportDate())}; check anything that matters with the school or the council.`,
  ];
  return `<article class="rp rp-sheet">
    ${reportSchool(s, i, { places, withNotes, ranked, where })}
    <footer class="rp-foot"><p>${sources.filter(Boolean).join(' ')}</p>${aboutParagraphs()[1] || ''}</footer>
  </article>`;
}

/** The whole report as HTML: a cover with the map and the table, then a page for each school. */
function reportHtml({ places, notes: withNotes }) {
  const schools = state.schools;
  const squares = reportPlaces(places);
  const map = overviewSvg({
    boroughs: state.boroughs,
    schools: schools.map((x, i) => ({ number: i + 1, name: x.name, lat: x.lat, lng: x.lng, colour: colourFor(x), hollow: isHollow(x) })),
    places: squares,
    aspect: schools.length > 4 ? 2.4 : 1.7, // a long table needs the room more than the map does
  });
  // The key lists only the colours that are on the map.
  const byOfsted = prefs.colourBy === 'ofsted';
  const key = byOfsted
    ? [
        ...[5, 4, 3, 2, 1, 0].filter((l) => schools.some((x) => levelOf(x) === l && !isHollow(x))).map((l) => [LEVELS[l].colour, LEVELS[l].label]),
        ...(schools.some(isHollow) ? [[INDEPENDENT.colour, INDEPENDENT.label, 'hollow']] : []),
      ]
    : Object.entries(PHASES).filter(([phase]) => schools.some((x) => x.phase_group === phase)).map(([phase, colour]) => [colour, phase]);
  const table = sideTable({ controls: false, places });

  return `<article class="rp">
    <header class="rp-cover">
      <div class="rp-brand"><img src="favicon.svg" alt="" width="18" height="18">Schoolside</div>
      <h1>${schools.length === 1 ? esc(schools[0].name) : `${schools.length} schools, side by side`}</h1>
      <p class="rp-sub">${schools.length > 1 ? 'In your order of preference · ' : ''}${esc(reportDate())}</p>
      ${map ? `<figure class="rp-map">${map}
        <figcaption>${key.map(([colour, label, cls = '']) => `<span><i class="${cls}" style="background:${colour}"></i>${esc(label)}</span>`).join('')}${squares.map((x) => `<span><b>${x.letter}</b>${x.name}</span>`).join('')}</figcaption></figure>` : ''}
      ${schools.length > 1 ? table.html : ''}
    </header>
    ${schools.map((x, i) => reportSchool(x, i, { places, withNotes })).join('')}
    <footer class="rp-sources">
      <h2>Where this comes from, and what to keep in mind</h2>
      <p>${tableSources(table.journeys)}</p>
      <ul>
        <li>Ofsted grades show the inspectors' view on the day; check the date, and read the report.</li>
        <li>Exam results say as much about who goes to a school as about how it teaches, and in a small year group a few pupils move the figures a lot. "London's middle school" is the median of London's mainstream state schools.</li>
        <li>Application figures are for national offer day. They show how sought-after a school was, not your own chances: those depend on the admission rules (such as distance, siblings or faith), and waiting lists move afterwards.</li>
        <li>There is no national catchment map. Many London schools rank applicants by distance from the gate, and the cut-off changes every year, so ask the school or council for recent "last distance offered" figures before relying on an address. Distances here are straight lines.</li>
        <li>Sold prices are sales registered with HM Land Registry, which lags completion by weeks to months. Rents are borough-wide averages from the ONS, not asking prices near the school.</li>
        ${table.journeys ? '<li>Journey times are TfL’s plan for one morning; your own will vary with the day and the service.</li>' : ''}
      </ul>
      ${aboutParagraphs().join('')}
      <p>Made with Schoolside, ${esc(siteAddress())}. Open data, gathered for you; check anything that matters with the school or the council.</p>
    </footer>
  </article>`;
}

/** One school's page in the report. `ranked` is its commute, if not the list's; `where` a map to set beside its name. */
function reportSchool(s, i, { places, withNotes, ranked: own, where = '' }) {
  const isi = s.ofsted?.inspectorate === 'ISI';
  const block = (title, html, cls = '') => (html ? `<section class="rp-block ${cls}"><h3>${title}</h3>${html}</section>` : '');
  const a = s.admission;
  const admissions = a ? `<p>${esc(a.summary)}</p>${a.points.length ? `<ul class="points">${a.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${demandHtml(s, true)}` : '';

  let journey = '';
  const ranked = places && commute.ready() ? own || commute.ranked(s.urn) : null;
  if (ranked?.trip) {
    const t = ranked.trip;
    const extras = [`${t.walkMinutes} min of it on foot`, t.changes ? `${t.changes} ${t.changes === 1 ? 'change' : 'changes'}` : 'no changes', t.fare != null ? `about £${(t.fare / 100).toFixed(2)} in fares` : ''].filter(Boolean);
    journey = `<p><strong>${t.minutes} minutes</strong> from home to work by way of the school: leave home at ${esc(clock(t.leave))}, reach the school at ${esc(clock(t.atSchool))}, arrive at work at ${esc(clock(t.atWork))}.</p>
      <p class="note">${esc(extras.join(' · '))}. ${esc(commute.when())}.</p>`;
  } else if (ranked) {
    journey = `<p class="muted">${esc(ranked.error || 'No journey found.')}</p>`;
  }
  const home = places ? commute.home() : null;
  if (home && s.lat != null) journey += `<p class="note">${esc(milesText(milesFrom(home, s)))} from home in a straight line.</p>`;

  const lines = [];
  const sales = state.salesCache.get(salesKey(s.urn));
  if (sales) {
    const within = `within ${radiusLabel(prefs.radius)} since ${monthYear(sales.since)}`;
    if (sales.stats.count) {
      const types = Object.values(sales.stats.by_type).map((t) => `${t.label.toLowerCase()} ${shortPrice(t.median)} (${t.count})`);
      lines.push(`<p>Homes sold ${esc(within)}: <strong>${esc(gbp.format(sales.stats.median))}</strong> median across ${num(sales.stats.count)} ${sales.stats.count === 1 ? 'sale' : 'sales'}.</p>${types.length ? `<p class="note">By type: ${esc(types.join(' · '))}.</p>` : ''}`);
    } else {
      lines.push(`<p class="muted">No homes sold ${esc(within)}.</p>`);
    }
  } else if (salesFailed.has(salesKey(s.urn))) {
    lines.push('<p class="muted">The sold prices could not be looked up just now.</p>');
  }
  const area = state.rents?.boroughs?.[s.la];
  if (area?.all) {
    const beds = [['1 bed', '1'], ['2 bed', '2'], ['3 bed', '3'], ['4+ bed', '4']].filter(([, k]) => area.beds[k]).map(([label, k]) => `${label} ${gbp.format(area.beds[k])}`);
    lines.push(`<p>Private rents across ${esc(s.la)}: <strong>${esc(gbp.format(area.all))}</strong> a month on average.</p>${beds.length ? `<p class="note">${esc(beds.join(' · '))}.</p>` : ''}`);
  }
  const note = withNotes ? notes.get(s.urn).trim() : '';
  const online = [['Website', s.website], [isi ? 'ISI reports' : 'Ofsted reports', s.ofsted?.report_url], ['DfE', s.links.profile || s.links.gias]]
    .filter(([, url]) => url)
    .map(([label, url]) => `<span>${label}: <a href="${esc(url)}">${esc(String(url).replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></span>`);
  const head = `<div class="detail-title"><span class="pin-num${hollowClass(s)}" style="${pinStyle(s)}">${i + 1}</span><div><h2>${esc(s.name)}</h2><div class="address">${esc(address(s))}</div></div></div>
    ${factLines(s)}`;
  const links = online.length ? `<p class="rp-links">${online.join('')}</p>` : '';

  return `<section class="rp-school">
    ${where ? `<div class="rp-top"><div>${head}${links}</div>${where}</div>` : head}
    <div class="rp-cols">
      ${block(isi ? 'Inspection' : 'Ofsted', ofstedHtml(s), 'rp-long')}
      ${s.results ? block('Results', resultsHtml(s, true)) : ''}
      ${block('Admissions', admissions)}
      ${block('Commute', journey)}
      ${block('Homes nearby', lines.join(''))}
      ${block('Your notes', note ? `<p class="rp-note">${esc(note)}</p>` : '')}
    </div>
    ${where ? '' : links}
  </section>`;
}

// ---------------------------------------------------------------------------

setupFeedback({
  dialog: $('#feedback'),
  opener: $('#feedback-btn'),
  about: () => ({
    school: selectedSchool(),
    ofsted: db?.meta.ofsted_as_at,
    page: location,
    userAgent: navigator.userAgent,
    width: window.innerWidth,
    height: window.innerHeight,
  }),
  onSent: (url) => toast('Thank you, your feedback is sent', { label: 'View it', icon: 'github', run: () => window.open(url, '_blank', 'noopener') }),
});
if (location.hash === '#feedback') {
  // A link from the front page that asks for the feedback form.
  history.replaceState(null, '', location.pathname);
  $('#feedback-btn').click();
}
commute = createCommute({
  map,
  prefs,
  savePrefs,
  esc,
  toast,
  schools: () => state.schools,
  selected: () => state.schools.find((s) => s.urn === state.selected),
  onRanking: () => {
    renderList();
    renderTable();
    onRankStep?.();
  },
  onPlaces: () => {
    applyFind();
    declutterPins();
    refreshDirections();
  },
  // Pinning a place on the map needs the map.
  onPicking: (picking) => sheet.set(picking ? 'peek' : 'half'),
  onAsk: () => showTab('commute'),
  onShowList: () => showTab('list'),
});
// Switched between light and dark, or between map and satellite, mid-visit: ink the map's
// drawings again.
function repaintDrawings() {
  paintBoroughs();
  if (tubeLayer) {
    tubeCasings.clearLayers();
    tubeLines.clearLayers();
    tubeStations.clearLayers();
    drawTube(state.tube);
    scaleTube();
    restackUnderlays();
  }
  layers.radius.eachLayer((l) => l.setStyle({ color: mapInk().line, fillColor: mapInk().line }));
  paintAllSchools();
  if (state.selected) renderSales(selectedSchool());
  renderLegend();
}
DARK.addEventListener('change', repaintDrawings);
hereMenu({
  map,
  esc,
  onSchools: setSpot,
  onPlace: (kind, place) => commute.setPlace(kind, place),
  busy: () => commute.picking(),
});
renderLegend();
renderList();
$('#empty').hidden = true;
start();
syncLayerBoxes();
syncBoroughs();
syncTube();
