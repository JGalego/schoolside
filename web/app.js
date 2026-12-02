// Schoolside: front end (vanilla JS + Leaflet, no build step, no server).

import { DEFAULTS as COMMUTE_DEFAULTS, createCommute } from './commute.js';
import { loadSchoolData, loadRentFigures } from './data.js';
import { buildShareUrl, parseShareHash } from './share.js';
import { lineGroups, stationLines, tubeSegments } from './tube.js';
import { COMPARE_MAX, COMPARE_MIN, canCompare, compareSelection, compareUrl } from './profiles.js';

const LEVELS = {
  5: { colour: '#0d7a4e', label: 'Exceptional / Outstanding' },
  4: { colour: '#3ba55c', label: 'Strong standard / Good' },
  3: { colour: '#4e79c4', label: 'Expected standard' },
  2: { colour: '#e39b0b', label: 'Needs attention / Requires improvement' },
  1: { colour: '#d1433a', label: 'Urgent improvement / Inadequate' },
  0: { colour: '#98a1ab', label: 'No Ofsted grade on file' },
};
const PHASES = {
  'Nursery': '#e07a2f',
  'Primary': '#2f6fdf',
  'Secondary': '#8a4fd6',
  'All-through': '#0f9aa8',
  '16 plus': '#c2407a',
  'Special / AP': '#6f7d91',
  'Other': '#98a1ab',
};
const PRICE_COLOURS = ['#fcd581', '#f6a15a', '#e2654f', '#b63d6e', '#6b2b78'];
const TYPE_LABELS = { D: 'Detached', S: 'Semi-detached', T: 'Terraced', F: 'Flat / maisonette', O: 'Other' };
const RADII = [['0.25', '¼ mile'], ['0.5', '½ mile'], ['1', '1 mile']];
const PERIODS = [['12', '12 months'], ['24', '2 years'], ['36', '3 years']];
const MAX_PRICES = [400000, 500000, 600000, 700000, 800000, 900000, 1000000, 1250000, 1500000, 2000000, 2500000, 3000000];
// Monthly rents; these are all steps the portals' own price dropdowns offer.
const MAX_RENTS = [1000, 1500, 2000, 2500, 3000, 4000, 5000, 7000, 10000];
const METRES_PER_MILE = 1609.344;

// ---------------------------------------------------------------------------
// Helpers

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });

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
const ICONS = {
  close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.3 4.2 10 8.9l4.7-4.7 1.1 1.1L11.1 10l4.7 4.7-1.1 1.1L10 11.1l-4.7 4.7-1.1-1.1L8.9 10 4.2 5.3z"/></svg>',
  ext: '<svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true" style="fill:currentColor"><path d="M11 3h6v6h-1.5V5.56l-6.47 6.47-1.06-1.06 6.47-6.47H11V3ZM4 5.5C4 4.67 4.67 4 5.5 4H9v1.5H5.5v9h9V11H16v3.5c0 .83-.67 1.5-1.5 1.5h-9A1.5 1.5 0 0 1 4 14.5v-9Z"/></svg>',
};

const prefs = (() => {
  const defaults = { colourBy: 'ofsted', radius: '0.5', months: '24', minBeds: '', maxPrice: '', maxRent: '', mode: 'buy', showAll: false, showBoroughs: false, showTube: false, ...COMMUTE_DEFAULTS };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('home-school-prefs') || '{}') };
  } catch {
    return defaults;
  }
})();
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
  allSchools: null,
  boroughs: null, // GeoJSON of the London boroughs
  boroughFilter: null, // borough name the list is filtered to
  comparePicks: null, // URNs ticked for the DfE comparison; null means the first six
  rents: null, // borough rent figures (data/rents.json)
  tube: null, // Tube, DLR, Elizabeth line and Overground (tube.json)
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
  $('#search').placeholder = 'Name, postcode or URN, e.g. Graveney';
  await loadSchools();
  if (prefs.showAll) showAllSchools(true);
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
    el.innerHTML = `<span class="dot"></span><span>${esc(s.message)}</span> <button class="btn small" id="retry">Retry</button>`;
    $('#retry')?.addEventListener('click', start);
  }
  $('#src-gias').textContent = s.gias_date ? ` (register of ${fmtDate(s.gias_date)})` : '';
  $('#src-ofsted').textContent = s.ofsted_as_at ? ` (inspections as at ${s.ofsted_as_at})` : '';
  if (s.ofsted_source) $('#src-ofsted-link').href = s.ofsted_source;
}

async function loadSchools() {
  const { schools, missing } = db.list();
  state.schools = schools;
  state.missing = missing;
  renderList();
  renderMarkers();
  renderLegend();
  commute.listChanged();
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
// Map

const map = L.map('map', { zoomControl: false }).setView([51.505, -0.11], 11);
L.control.zoom({ position: 'topright' }).addTo(map);
// Standard OpenStreetMap tiles, toned down in CSS so the pins stand out.
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom: 19,
}).addTo(map);

const canvas = L.canvas({ padding: 0.5 });
const layers = {
  all: L.layerGroup(),
  radius: L.layerGroup().addTo(map),
  sales: L.layerGroup().addTo(map),
  schools: L.layerGroup().addTo(map),
};
const markers = new Map();
const saleMarkers = new Map();
map.createPane('boroughLabels');
Object.assign(map.getPane('boroughLabels').style, { zIndex: 450, pointerEvents: 'none' });

let legendEl;
const legend = L.control({ position: 'bottomright' });
legend.onAdd = () => {
  legendEl = L.DomUtil.create('div');
  L.DomEvent.disableClickPropagation(legendEl);
  return legendEl;
};
legend.addTo(map);

const mapToggles = L.control({ position: 'topleft' });
mapToggles.onAdd = () => {
  const box = L.DomUtil.create('div', 'map-toggles');
  box.innerHTML = `
    <label class="map-toggle"><input type="checkbox" id="toggle-all" ${prefs.showAll ? 'checked' : ''}> Show all London schools</label>
    <label class="map-toggle"><input type="checkbox" id="toggle-boroughs" ${prefs.showBoroughs ? 'checked' : ''}> London boroughs</label>
    <label class="map-toggle"><input type="checkbox" id="toggle-tube" ${prefs.showTube ? 'checked' : ''}> Tube map</label>`;
  L.DomEvent.disableClickPropagation(box);
  box.querySelector('#toggle-all').addEventListener('change', (e) => {
    prefs.showAll = e.target.checked;
    savePrefs();
    showAllSchools(prefs.showAll);
  });
  box.querySelector('#toggle-boroughs').addEventListener('change', (e) => setBoroughs(e.target.checked));
  box.querySelector('#toggle-tube').addEventListener('change', (e) => setTube(e.target.checked));
  return box;
};
mapToggles.addTo(map);

function colourFor(s) {
  if (prefs.colourBy === 'phase') return PHASES[s.phase_group] || PHASES.Other;
  const level = s.ofsted ? s.ofsted.level : s.ofsted_level;
  return LEVELS[level || 0].colour;
}

function pinIcon(s, index) {
  const cls = `school-pin${s.urn === state.selected ? ' selected' : ''}`;
  return L.divIcon({
    className: cls,
    html: `<span style="--pin:${colourFor(s)}">${index + 1}</span>`,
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
}

function fitAll() {
  const pts = state.schools.filter((s) => s.lat != null).map((s) => [s.lat, s.lng]);
  if (!pts.length) return;
  if (pts.length === 1) map.setView(pts[0], 14);
  else map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 14 });
}

function renderLegend() {
  if (!legendEl) return;
  let html = '';
  if (prefs.colourBy === 'ofsted') {
    html += `<div class="legend"><h5 title="Report cards have no overall grade, so their pins show the weakest area">Ofsted</h5>${[5, 4, 3, 2, 1, 0]
      .map((l) => `<div class="li"><span class="swatch" style="background:${LEVELS[l].colour}"></span>${LEVELS[l].label}</div>`)
      .join('')}</div>`;
  } else {
    const used = new Set([...state.schools.map((s) => s.phase_group), ...(prefs.showAll ? Object.keys(PHASES) : [])]);
    html += `<div class="legend"><h5>Phase</h5>${Object.entries(PHASES)
      .filter(([p]) => used.has(p))
      .map(([p, c]) => `<div class="li"><span class="swatch" style="background:${c}"></span>${p}</div>`)
      .join('')}</div>`;
  }
  const breaks = state.priceBreaks;
  if (state.selected && breaks && state.sales?.status === 'ready' && state.sales.data.sales.length) {
    const labels = [
      `under ${shortPrice(breaks[0])}`,
      `${shortPrice(breaks[0])} – ${shortPrice(breaks[1])}`,
      `${shortPrice(breaks[1])} – ${shortPrice(breaks[2])}`,
      `${shortPrice(breaks[2])} – ${shortPrice(breaks[3])}`,
      `${shortPrice(breaks[3])} and over`,
    ];
    html += `<div class="legend"><h5>Sold price</h5>${labels
      .map((t, i) => `<div class="li"><span class="swatch" style="background:${PRICE_COLOURS[i]};box-shadow:0 0 0 1px rgba(0,0,0,.25)"></span>${t}</div>`)
      .join('')}</div>`;
  }
  const rb = rentShading() && boroughLayer && map.hasLayer(boroughLayer) ? rentBreaks() : null;
  if (rb) {
    const m = (v) => gbp.format(v);
    const labels = [`under ${m(rb[0])}`, `${m(rb[0])} – ${m(rb[1])}`, `${m(rb[1])} – ${m(rb[2])}`, `${m(rb[2])} – ${m(rb[3])}`, `${m(rb[3])} and over`];
    html += `<div class="legend"><h5>Average rent pcm<br><span class="muted" style="text-transform:none;letter-spacing:0">${esc(bedLabel())}, by borough</span></h5>${labels
      .map((l, i) => `<div class="li"><span class="swatch" style="background:${PRICE_COLOURS[i]};box-shadow:0 0 0 1px rgba(0,0,0,.25)"></span>${l}</div>`)
      .join('')}</div>`;
  }
  if (tubeLayer && map.hasLayer(tubeLayer)) html += tubeLegend();
  legendEl.innerHTML = html;
}

async function showAllSchools(on) {
  if (!on) {
    map.removeLayer(layers.all);
    renderLegend();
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

function paintAllSchools() {
  if (!state.allSchools) return;
  layers.all.clearLayers();
  for (const p of state.allSchools) {
    const m = L.circleMarker([p.lat, p.lng], {
      renderer: canvas,
      radius: 4.5,
      weight: 1,
      color: '#ffffff',
      fillColor: colourFor(p),
      fillOpacity: 0.75,
    });
    m.bindTooltip(esc(p.name), { direction: 'top', offset: [0, -4] });
    m.bindPopup(() => allSchoolPopup(p));
    m.addTo(layers.all);
  }
}

function allSchoolPopup(p) {
  const div = document.createElement('div');
  const onList = state.schools.some((s) => s.urn === p.urn);
  div.innerHTML = `<div class="popup-name">${esc(p.name)}</div>
    <div class="muted">${esc(p.phase_group)} · ${esc(LEVELS[p.ofsted_level || 0].label)}</div>
    <div class="popup-actions">${onList ? '<span class="chip">On your list</span>' : '<button class="btn small primary" type="button">Add to my list</button>'}</div>`;
  div.querySelector('button')?.addEventListener('click', async () => {
    map.closePopup();
    await addSchool(p.urn);
  });
  return div;
}

// ---------------------------------------------------------------------------
// Sidebar: list view

function ofstedChip(s, withDate = true) {
  const o = s.ofsted;
  if (!o || !o.headline) {
    const text = o && o.inspectorate === 'ISI' ? 'Inspected by ISI' : 'No Ofsted grade on file';
    return `<span class="chip">${esc(text)}</span>`;
  }
  const date = withDate && o.headline_date ? ` <span style="font-weight:500;opacity:.8">${monthYear(o.headline_date)}</span>` : '';
  return `<span class="chip ${o.level ? `l${o.level}` : ''}">${esc(o.headline)}${date}</span>`;
}

// ---------------------------------------------------------------------------
// Boroughs (ONS boundaries) and borough-level rents (ONS Price Index of Private Rents)

const BOROUGH_ATTR = 'Boroughs: ONS, Open Government Licence v3.0; contains OS data &copy; Crown copyright and database right 2025';
let boroughLayer = null;
const boroughLabels = L.layerGroup();

const selectedSchool = () => state.schools.find((x) => x.urn === state.selected);
const rentShading = () => prefs.mode === 'rent' && state.rents?.state === 'ready';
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
    fill = PRICE_COLOURS[i === -1 ? 4 : i];
  }
  return {
    color: focus ? '#1f3a5f' : '#3f4d66',
    weight: focus ? 3 : 1.8,
    dashArray: focus ? null : '7 5',
    fill: true,
    fillColor: fill || '#5d6b82',
    fillOpacity: fill ? 0.42 : 0,
  };
}

function restyleBoroughs() {
  boroughLayer?.eachLayer((l) => l.setStyle(boroughStyle(l.feature)));
  renderLegend();
}

// Borough polygons and the Tube map share the canvas with the school and sale dots; keep them
// underneath so the dots stay clickable. Bottom to top: boroughs, Tube lines, stations.
function restackUnderlays() {
  for (const group of [tubeStations, tubeLines, boroughLayer]) {
    if (group && map.hasLayer(group)) group.eachLayer((l) => l.bringToBack());
  }
}

function syncBoroughLabels() {
  const z = map.getZoom();
  if (prefs.showBoroughs && boroughLayer && z >= 10 && z <= 13) boroughLabels.addTo(map);
  else map.removeLayer(boroughLabels);
}
map.on('zoomend', syncBoroughLabels);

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
      <button class="btn small" data-act="zoom" type="button">Zoom to</button>
      <button class="btn small" data-act="filter" type="button">${state.boroughFilter === name ? 'Show all my schools' : 'Filter my list'}</button>
    </div>
    <div class="popup-actions">
      <a class="btn small" href="${gov('primary')}" target="_blank" rel="noopener">Primary admissions ${ICONS.ext}</a>
      <a class="btn small" href="${gov('secondary')}" target="_blank" rel="noopener">Secondary ${ICONS.ext}</a>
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

async function setBoroughs(on) {
  prefs.showBoroughs = on;
  savePrefs();
  const box = document.getElementById('toggle-boroughs');
  if (box) box.checked = on;
  if (!on) {
    if (boroughLayer) map.removeLayer(boroughLayer);
    syncBoroughLabels();
    map.attributionControl.removeAttribution(BOROUGH_ATTR);
    renderLegend();
    return;
  }
  try {
    if (!state.boroughs) {
      const res = await fetch(new URL('boroughs.geojson', import.meta.url));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.boroughs = await res.json();
    }
  } catch (e) {
    toast(`Could not load the borough boundaries: ${e.message}`);
    prefs.showBoroughs = false;
    savePrefs();
    if (box) box.checked = false;
    return;
  }
  if (!prefs.showBoroughs) return; // switched off again while loading
  if (!boroughLayer) {
    boroughLayer = L.geoJSON(state.boroughs, {
      renderer: canvas,
      style: boroughStyle,
      onEachFeature: (feature, layer) => {
        const name = feature.properties.name;
        layer.bindTooltip(() => boroughTooltip(name), { sticky: true, direction: 'top' });
        layer.bindPopup(() => boroughPopup(name, layer));
        layer.on('mouseover', () => layer.setStyle({ weight: 2.4, fillOpacity: Math.max(layer.options.fillOpacity, 0.1) }));
        layer.on('mouseout', () => layer.setStyle(boroughStyle(feature)));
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
  loadRents();
}

// ---------------------------------------------------------------------------
// Tube map: Underground, DLR, Elizabeth line and Overground (TfL open data)

const TUBE_ATTR = 'Powered by TfL Open Data; contains OS data &copy; Crown copyright and database rights 2016 and Geomni UK Map data &copy; and database rights 2019';
let tubeLayer = null;
const tubeLines = L.layerGroup();
const tubeStations = L.layerGroup();

const stationRadius = () => (map.getZoom() <= 11 ? 2.5 : map.getZoom() <= 13 ? 4 : 5.5);
map.on('zoomend', () => tubeStations.eachLayer((l) => l.setRadius(stationRadius())));

function drawTube(data) {
  for (const s of tubeSegments(data)) {
    L.polyline(s.path, { renderer: canvas, color: s.colour, weight: 3.5, opacity: 0.9, lineCap: 'butt', dashArray: s.dashArray, interactive: false }).addTo(tubeLines);
  }
  for (const station of data.stations) {
    const served = stationLines(data, station)
      .map((l) => `<div class="li"><span class="line-key" style="background:${l.colour}"></span>${esc(l.name)}</div>`)
      .join('');
    L.circleMarker([station.lat, station.lng], { renderer: canvas, radius: stationRadius(), weight: 1.5, color: '#18212d', fillColor: '#ffffff', fillOpacity: 1 })
      .bindTooltip(`<strong>${esc(station.name)}</strong>${served}`, { direction: 'top', offset: [0, -4] })
      .addTo(tubeStations);
  }
}

function tubeLegend() {
  return `<div class="legend tube-legend">${lineGroups(state.tube)
    .map(([title, members]) => `<h5>${title}</h5><div class="cols">${members
      .map((l) => `<div class="li"><span class="line-key" style="background:${l.colour}"></span>${esc(l.name)}</div>`)
      .join('')}</div>`)
    .join('')}</div>`;
}

async function setTube(on) {
  prefs.showTube = on;
  savePrefs();
  const box = document.getElementById('toggle-tube');
  if (!on) {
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
    if (box) box.checked = false;
    return;
  }
  if (!prefs.showTube) return; // switched off again while loading
  if (!tubeLayer) {
    drawTube(state.tube);
    tubeLayer = L.layerGroup([tubeLines, tubeStations]);
  }
  tubeLayer.addTo(map);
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
    <p class="note">ONS Price Index of Private Rents, ${esc(monthYear(`${r.month}-01`))}: mean monthly rent across private lettings in ${esc(s.la)}, new and existing tenancies. These are borough-wide averages, not asking prices near the school: use the portal buttons for live listings. The map shades each borough by its average.</p>`;
}

function admissionHtml(s) {
  const a = s.admission;
  if (!a) return '';
  const local = a.kind === 'council' || a.kind === 'own';
  const points = a.points.length ? `<ul class="points">${a.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '';
  const apply = a.apply.length
    ? `<div class="portals wide">${a.apply
        .map((x) => `<a class="btn portal" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}<small>GOV.UK · ${esc(a.council)} ${ICONS.ext}</small></a>`)
        .join('')}</div>
      <p class="note">You apply through the council where you live, which may not be ${esc(a.council)}. These links go to ${esc(a.council)}'s page on GOV.UK, which leads to the council's own application.</p>`
    : '';
  const catchment = local
    ? `<p class="note">There is no national catchment map. Many London schools rank applicants by distance from the school gate, and the cut-off changes every year, so ask the school or council for recent "last distance offered" figures before relying on an address. The dashed circle on the map is straight-line distance only.</p>`
    : '';
  return `<h3>Admissions</h3><p class="admission-summary">${esc(a.summary)}</p>${points}${apply}${catchment}`;
}

function ages(s) {
  return s.age_low != null && s.age_high != null ? `Ages ${s.age_low}–${s.age_high}` : '';
}

function renderList() {
  const list = $('#school-list');
  $('#count').textContent = state.schools.length ? `(${state.schools.length})` : '';
  $('#empty').hidden = state.schools.length > 0;
  $('#share-btn').hidden = state.schools.length === 0;
  // Filtering by borough hides cards but keeps each school's number, so it still matches its map pin.
  const shown = state.schools.map((s, i) => [s, i]).filter(([s]) => !state.boroughFilter || s.la === state.boroughFilter);
  const bar = $('#filter-bar');
  bar.hidden = !state.boroughFilter;
  if (state.boroughFilter) {
    bar.innerHTML = `<span>Showing <strong>${esc(state.boroughFilter)}</strong>: ${shown.length} of ${state.schools.length}</span>
      <button class="btn small" type="button">Show all</button>`;
  }
  list.innerHTML = shown
    .map(([s, i]) => {
      const meta = [s.phase_group, ages(s), s.la].filter(Boolean).map(esc).join(' · ');
      const concern = s.ofsted?.concern ? `<span class="chip warn">${esc(s.ofsted.concern)}</span>` : '';
      return `<li class="card" data-urn="${s.urn}" tabindex="0">
        <span class="pin-num" style="--pin:${colourFor(s)}">${i + 1}</span>
        <div>
          <div class="card-name">${esc(s.name)}</div>
          <div class="card-meta">${meta}</div>
          <div class="card-ofsted">${ofstedChip(s)}${concern}</div>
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
  document.querySelectorAll('.seg-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.colour === prefs.colourBy)));
}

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
  box.innerHTML = `${url ? link(url, label) : `<button class="btn small" type="button" disabled>${label}</button>`}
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

document.querySelectorAll('.seg-btn').forEach((b) =>
  b.addEventListener('click', () => {
    prefs.colourBy = b.dataset.colour;
    savePrefs();
    renderList();
    renderMarkers();
    paintAllSchools();
    renderLegend();
    if (state.selected) {
      const s = state.schools.find((x) => x.urn === state.selected);
      const pin = $('#detail-view .pin-num');
      if (s && pin) pin.style.setProperty('--pin', colourFor(s));
    }
  }),
);

async function addSchool(urn) {
  try {
    const { added, school } = db.add(urn);
    await loadSchools();
    if (state.selected) showList();
    const card = document.querySelector(`.card[data-urn="${urn}"]`);
    card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    card?.classList.add('flash');
    if (school.lat != null) map.panTo([school.lat, school.lng]);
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
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button class="btn small" type="button">${esc(action.label)}</button>` : ''}`;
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
            <button class="btn small" type="button" data-add="${c.urn}">Add</button></div>`,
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
  btn.textContent = 'Added';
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
  const urns = parseShareHash(location.hash);
  if (!urns) return;
  const schools = urns.filter((u) => db.schools.has(u)).map((u) => db.schools.get(u));
  pendingShare = {
    schools,
    fresh: schools.filter((s) => !db.has(s.urn)),
    unknown: urns.length - schools.length,
  };
  if (state.selected) showList(); // the banner lives in the list view
  renderShareBanner();
}
window.addEventListener('hashchange', () => state.ready && checkSharedLink());

function clearShareLink() {
  pendingShare = null;
  if (parseShareHash(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  renderShareBanner();
}

function renderShareBanner() {
  const box = $('#share-banner');
  if (!pendingShare) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const { schools, fresh, unknown } = pendingShare;
  const shown = schools.slice(0, 6);
  const names = shown.map((s) => `<li>${esc(s.name)} <span class="muted">· ${esc(s.la)}</span></li>`).join('');
  const more = schools.length > shown.length ? `<li class="muted">and ${schools.length - shown.length} more</li>` : '';
  const gone = unknown ? `<p class="muted">${unknown} school${unknown === 1 ? '' : 's'} in this link ${unknown === 1 ? 'is' : 'are'} no longer in the register.</p>` : '';
  const n = (k) => `${k} school${k === 1 ? '' : 's'}`;
  let lead = `Someone shared ${n(schools.length)} with you.`;
  if (!schools.length) lead = 'This link has no schools that are still in the register.';
  else if (!fresh.length) lead = `Someone shared ${n(schools.length)} with you. They are all on your list already.`;
  box.innerHTML = `<h2>Shared list</h2>
    <p>${lead}</p>
    ${schools.length ? `<ul>${names}${more}</ul>` : ''}${gone}
    <div class="row">
      ${fresh.length ? `<button class="btn small primary" type="button" data-act="add">Add ${fresh.length === schools.length ? 'to my list' : `${fresh.length} new to my list`}</button>` : ''}
      <button class="btn small" type="button" data-act="dismiss">${fresh.length ? 'Dismiss' : 'Close'}</button>
    </div>`;
  box.hidden = false;
}

$('#share-banner').addEventListener('click', async (e) => {
  const act = e.target.closest('button')?.dataset.act;
  if (act === 'dismiss') clearShareLink();
  if (act === 'add' && pendingShare) {
    const { added } = db.addMany(pendingShare.fresh.map((s) => s.urn));
    clearShareLink();
    await loadSchools();
    fitAll();
    toast(`Added ${added.length} school${added.length === 1 ? '' : 's'} to your list`, {
      label: 'Undo',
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
    color: '#1f3a5f',
    weight: 1.5,
    dashArray: '5 6',
    fillColor: '#1f3a5f',
    fillOpacity: 0.04,
    interactive: false,
  }).addTo(layers.radius);
  map.fitBounds(circle.getBounds(), { padding: [30, 30], maxZoom: 16 });
}

function address(s) {
  return [s.street, s.locality, s.address3, s.town, s.postcode].filter(Boolean).join(', ');
}

function factChips(s) {
  const facts = [
    s.phase_group,
    s.type,
    ages(s),
    s.gender && s.gender !== 'Mixed' ? s.gender : null,
    s.religion,
    s.admissions === 'Selective' ? 'Selective' : null,
    s.pupils != null ? `${s.pupils.toLocaleString('en-GB')} pupils${s.capacity ? ` / ${s.capacity.toLocaleString('en-GB')} places` : ''}` : null,
    s.fsm_pct != null ? `${s.fsm_pct}% free school meals` : null,
    s.sixth_form === 'Has a sixth form' ? 'Sixth form' : null,
    s.la,
  ].filter(Boolean);
  return facts.map((f) => `<span class="chip outline">${esc(f)}</span>`).join('');
}

function link(href, text) {
  return href ? `<a class="btn small" href="${esc(href)}" target="_blank" rel="noopener">${esc(text)} ${ICONS.ext}</a>` : '';
}

function renderDetail(s) {
  const index = state.schools.indexOf(s);
  $('#list-view').hidden = true;
  const v = $('#detail-view');
  v.hidden = false;
  v.innerHTML = `
    <div class="detail-head">
      <button class="back" type="button" data-action="back">← All schools</button>
      <div class="detail-title">
        <span class="pin-num" style="--pin:${colourFor(s)}">${index + 1}</span>
        <div>
          <h2>${esc(s.name)}</h2>
          <div class="address">${esc(address(s))}</div>
        </div>
      </div>
      <div class="facts">${factChips(s)}</div>
      <div class="links">
        ${link(s.ofsted?.report_url, s.ofsted?.inspectorate === 'ISI' ? 'ISI' : 'Ofsted reports')}
        ${link(s.website, 'Website')}
        ${link(s.links.profile, 'School profile')}
        ${link(s.links.performance, 'Performance')}
        ${link(s.links.gias, 'DfE record')}
      </div>
    </div>
    <section class="section">${ofstedHtml(s)}</section>
    <section class="section" id="commute"></section>
    <section class="section" id="admissions">${admissionHtml(s)}</section>
    <section class="section" id="homes"></section>`;
  $('#sidebar').scrollTop = 0;

  v.querySelector('[data-action="back"]').addEventListener('click', () => {
    showList();
    fitAll();
  });
  renderHomes(s);
}

// The homes section: Buy / Rent switch, portal links, and (when buying) recent sales.
function renderHomes(s) {
  const box = $('#homes');
  if (!box) return;
  box.innerHTML = homesHtml(s);
  box.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      if (prefs.mode === b.dataset.mode) return;
      prefs.mode = b.dataset.mode;
      savePrefs();
      renderHomes(s);
      // Rents are shown on the map by borough, so switching to Rent turns the borough layer on.
      if (prefs.mode === 'rent' && !prefs.showBoroughs) setBoroughs(true);
      else restyleBoroughs();
    }),
  );
  box.querySelector('#h-radius').addEventListener('change', (e) => {
    prefs.radius = e.target.value;
    savePrefs();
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
  let h = `<h3>Ofsted</h3>`;
  if (!o.available) {
    return `${h}<p class="muted">${esc(o.note || 'No inspection data.')}</p>${o.report_url ? `<p>${link(o.report_url, o.inspectorate === 'ISI' ? 'Independent Schools Inspectorate' : 'Find reports on Ofsted')}</p>` : ''}`;
  }
  const colour = LEVELS[o.level || 0].colour;
  const since = o.since ? `<div class="small muted">Ungraded inspection ${esc(monthYear(o.since.date))}: ${esc(o.since.outcome)}</div>` : '';
  h += `<div class="headline"><span class="bar" style="background:${colour}"></span><div>
      <div class="big">${esc(o.headline || 'No grade on file')}</div>
      <div class="small muted">${o.headline_date ? `Inspected ${esc(fmtDate(o.headline_date))}` : ''}</div>${since}
    </div></div>`;
  if (o.concern) h += `<div class="concern">Category of concern: ${esc(o.concern)}</div>`;

  for (const insp of o.inspections) {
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
    h += `<div class="insp">
      <div class="insp-head"><span class="insp-title">${esc(insp.title)}</span><span class="small muted nowrap">${esc(fmtDate(insp.date))}</span></div>
      ${meta ? `<div class="small muted">${meta}</div>` : ''}
      <table class="grades">${rows}</table>
    </div>`;
  }
  const notes = [];
  if (o.inspections.some((i) => i.kind === 'report_card')) {
    notes.push('Report cards (from November 2025) grade each area on a five-point scale, from urgent improvement to exceptional, with no overall grade.');
  }
  if (o.level_basis) notes.push(`Pin colour reflects the ${esc(o.level_basis)}.`);
  if (o.idaci_quintile) notes.push(`Income deprivation (IDACI) quintile ${esc(o.idaci_quintile)} of 5 (1 = most deprived).`);
  if (notes.length) h += `<p class="note">${notes.join(' ')}</p>`;
  return h;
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
  const modes = [['buy', 'Buy'], ['rent', 'Rent']];
  return `
    <h3>Homes near this school
      <label class="control" style="flex-direction:row;align-items:center;gap:6px">Within <select id="h-radius">${options(RADII, prefs.radius)}</select></label>
    </h3>
    <div class="seg mode-seg" role="group" aria-label="Buy or rent">
      ${modes.map(([m, label]) => `<button type="button" class="seg-btn" data-mode="${m}" aria-pressed="${prefs.mode === m}">${label}</button>`).join('')}
    </div>
    <h4>${renting ? 'To rent now' : 'For sale now'}</h4>
    <div class="controls">
      <label class="control">Bedrooms <select id="h-beds">${options(beds, prefs.minBeds)}</select></label>
      <label class="control">${renting ? 'Max rent' : 'Max price'} <select id="h-price">${options(prices, renting ? prefs.maxRent : prefs.maxPrice)}</select></label>
    </div>
    <div class="portals" id="portals"></div>
    <p class="note" id="portal-note"></p>
    ${
      renting
        ? `<h4>Typical rents in ${esc(s.la || 'this borough')}</h4><div id="rent-panel"></div>`
        : `<h4>Recently sold nearby</h4>
    <div class="controls">
      <label class="control">Sold in the last <select id="h-months">${options(PERIODS, prefs.months)}</select></label>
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
    { name: 'Rightmove', url: `https://www.rightmove.co.uk/property-${word}/${pc.replace(/\s+/g, '-')}.html?${rm}` },
    { name: 'Zoopla', url: `https://www.zoopla.co.uk/${word}/property/${slug}/?${zp}` },
    { name: 'OnTheMarket', url: `https://www.onthemarket.com/${word}/property/${slug}/?${otm}` },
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
    .map((p) => `<a class="btn portal" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}<small>${rent ? 'rentals' : 'live listings'} ${ICONS.ext}</small></a>`)
    .join('');
  const maxLabel = max ? (rent ? `up to ${gbp.format(Number(max))} pcm` : `up to ${shortPrice(Number(max))}`) : null;
  const filters = [prefs.minBeds ? `${prefs.minBeds}+ bedrooms` : null, maxLabel].filter(Boolean);
  $('#portal-note').textContent = `Opens each portal's current ${rent ? 'rentals' : 'listings'} within ${radiusLabel(prefs.radius)} of ${s.postcode}${filters.length ? `, ${filters.join(', ')}` : ''}.`;
}

// ---------------------------------------------------------------------------
// Recently sold (HM Land Registry)

async function loadSales(s) {
  const key = `${s.urn}|${prefs.radius}|${prefs.months}`;
  layers.sales.clearLayers();
  saleMarkers.clear();
  state.priceBreaks = null;
  if (prefs.mode !== 'buy') {
    state.sales = null; // sold prices are only relevant when buying
    renderLegend();
    return;
  }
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
  if (!b) return PRICE_COLOURS[2];
  const i = b.findIndex((x) => price < x);
  return PRICE_COLOURS[i === -1 ? 4 : i];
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
    box.innerHTML = `<div class="error-box">${esc(st.error)}</div><p><button class="btn small" id="sales-retry" type="button">Try again</button></p>`;
    $('#sales-retry')?.addEventListener('click', () => {
      state.salesCache.delete(st.key);
      loadSales(s);
    });
    renderLegend();
    return;
  }

  const data = st.data;
  const stats = data.stats;
  const counts = {};
  for (const x of data.sales) counts[x.type] = (counts[x.type] || 0) + 1;
  const tile = (k, v, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
  const houseCount = ['D', 'S', 'T'].reduce((n, t) => n + (stats.by_type[t]?.count || 0), 0);
  const typeRows = Object.entries(stats.by_type)
    .map(([, t]) => `${esc(t.label)}: ${shortPrice(t.median)} (${t.count})`)
    .join(' · ');

  if (!data.sales.length) {
    box.innerHTML = `<p class="muted">No sales registered within ${radiusLabel(prefs.radius)} since ${fmtDate(data.since)}.</p>`;
    renderLegend();
    return;
  }

  const list = filteredSales();
  const shown = list.slice(0, state.salesShown);
  box.innerHTML = `
    <div class="stats">
      ${tile('Sales', stats.count.toLocaleString('en-GB'), `since ${monthYear(data.since)}`)}
      ${tile('Median house', stats.median_house ? shortPrice(stats.median_house) : '–', houseCount ? `${houseCount} sales` : 'none sold')}
      ${tile('Median flat', stats.median_flat ? shortPrice(stats.median_flat) : '–', stats.by_type.F ? `${stats.by_type.F.count} sales` : 'none sold')}
    </div>
    ${typeRows ? `<p class="note" style="margin-top:8px">Median by type: ${typeRows}</p>` : ''}
    <div class="type-filter" role="group" aria-label="Property types">
      ${Object.keys(TYPE_LABELS)
        .filter((t) => counts[t])
        .map((t) => `<button type="button" class="toggle" data-type="${t}" aria-pressed="${state.salesTypes.has(t)}">${TYPE_LABELS[t]} <span class="num">${counts[t]}</span></button>`)
        .join('')}
    </div>
    <div class="sales-bar">
      <span class="small muted">${list.length.toLocaleString('en-GB')} shown on the map</span>
      <select id="sales-sort" aria-label="Sort sales">
        ${options([['date', 'Newest first'], ['price-desc', 'Highest price'], ['price-asc', 'Lowest price'], ['distance', 'Nearest']], state.salesSort)}
      </select>
    </div>
    <ul class="sales" id="sales-list">${shown.map(saleItem).join('')}</ul>
    ${list.length > shown.length ? `<p><button class="btn small" id="sales-more" type="button">Show ${Math.min(60, list.length - shown.length)} more</button></p>` : ''}
    <p class="note">Sales registered with HM Land Registry since ${fmtDate(data.since)} (newest on file: ${fmtDate(data.latest)}). Registration lags completion by a few weeks to months. Medians exclude non-market transfers such as repossessions.</p>`;

  state.priceBreaks = quantileBreaks(data.sales.map((x) => x.price));
  drawSales(list);
  renderLegend();

  box.querySelectorAll('[data-type]').forEach((b) =>
    b.addEventListener('click', () => {
      const t = b.dataset.type;
      if (state.salesTypes.has(t)) state.salesTypes.delete(t);
      else state.salesTypes.add(t);
      renderSales(s);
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

function drawSales(list) {
  layers.sales.clearLayers();
  saleMarkers.clear();
  for (const x of list) {
    const m = L.circleMarker([x.lat, x.lng], {
      renderer: canvas,
      radius: 5.5,
      weight: 1,
      color: '#ffffff',
      fillColor: priceColour(x.price),
      fillOpacity: 0.92,
    });
    m.bindTooltip(
      `<strong>${gbp.format(x.price)}</strong> · ${esc(fmtDate(x.date))}<br>${esc(x.address)}, ${esc(x.postcode)}<br><span class="muted">${esc(TYPE_LABELS[x.type])}${x.tenure ? ` · ${esc(x.tenure)}` : ''}</span>`,
      { direction: 'top', offset: [0, -4] },
    );
    m.on('click', () => focusSale(x.id, false));
    m.addTo(layers.sales);
    saleMarkers.set(x.id, m);
  }
}

let highlighted = null;
function highlightSale(id) {
  if (highlighted && highlighted !== id) {
    const prev = saleMarkers.get(highlighted);
    prev?.setStyle({ radius: 5.5, weight: 1, color: '#ffffff' });
    prev?.closeTooltip();
  }
  highlighted = id;
  const m = id ? saleMarkers.get(id) : null;
  if (m) {
    m.setStyle({ radius: 9, weight: 2.5, color: '#18212d' });
    m.bringToFront();
    m.openTooltip();
  }
}

function focusSale(id, fromList) {
  state.activeSale = id;
  document.querySelectorAll('.sale.active').forEach((el) => el.classList.remove('active'));
  const li = document.querySelector(`.sale[data-id="${CSS.escape(id)}"]`);
  li?.classList.add('active');
  if (!fromList) li?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const m = saleMarkers.get(id);
  if (m && fromList) map.panTo(m.getLatLng());
  highlightSale(id);
}

// ---------------------------------------------------------------------------

commute = createCommute({
  map,
  prefs,
  savePrefs,
  esc,
  toast,
  select,
  schools: () => state.schools,
  selected: () => state.schools.find((s) => s.urn === state.selected),
});
renderLegend();
renderList();
$('#empty').hidden = true;
start();
if (prefs.showBoroughs) setBoroughs(true);
if (prefs.showTube) setTube(true);
