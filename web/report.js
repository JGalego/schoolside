// The printed report's overview map: London's borough outlines with a numbered dot for each
// school, drawn as SVG. It needs no map tiles, so it prints crisply and works offline.
// Nothing here touches the page, so the tests can import it under Node.

import { inkOn } from './colours.js';

const KM_PER_DEGREE = 111.32;
const UNITS_PER_KM = 10; // SVG units, so strokes and type can be whole numbers

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fixed = (n) => (Math.round(n * 10) / 10).toString();

/** A flat projection, good enough across London: `[x east, y south]` in SVG units from `origin`. */
export function projector(origin) {
  const east = KM_PER_DEGREE * Math.cos((origin.lat * Math.PI) / 180) * UNITS_PER_KM;
  const south = KM_PER_DEGREE * UNITS_PER_KM;
  return (lat, lng) => [(lng - origin.lng) * east, (origin.lat - lat) * south];
}

/**
 * The rectangle to draw, `{ x, y, width, height }` in SVG units: every point with a margin
 * around it, never closer in than `minKm` across, and in the shape the page wants.
 */
export function frame(points, { aspect = 1.7, minKm = 7, margin = 0.14 } = {}) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let width = Math.max((maxX - minX) * (1 + 2 * margin), minKm * UNITS_PER_KM);
  let height = Math.max((maxY - minY) * (1 + 2 * margin), (minKm * UNITS_PER_KM) / aspect);
  if (width / height < aspect) width = height * aspect;
  else height = width / aspect;
  return { x: (minX + maxX) / 2 - width / 2, y: (minY + maxY) / 2 - height / 2, width, height };
}

/** The outline of every borough as SVG path data, skipping those wholly outside `view`. */
export function boroughPaths(boroughs, project, view) {
  const paths = [];
  for (const feature of boroughs?.features || []) {
    const { type, coordinates } = feature.geometry;
    const polygons = type === 'MultiPolygon' ? coordinates : [coordinates];
    let d = '';
    let inside = false;
    for (const polygon of polygons) {
      for (const ring of polygon) {
        const pts = ring.map(([lng, lat]) => project(lat, lng));
        inside ||= pts.some(([x, y]) => x >= view.x && x <= view.x + view.width && y >= view.y && y <= view.y + view.height);
        d += `M${pts.map(([x, y]) => `${fixed(x)} ${fixed(y)}`).join('L')}Z`;
      }
    }
    if (inside) paths.push({ name: feature.properties.name, label: feature.properties.label, d });
  }
  return paths;
}

/** Do two boxes, each `{ x, y, w, h }` about its centre, overlap? */
const overlap = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;

/**
 * Where a label can go without covering anything in `taken` or leaving `view`: the box itself,
 * or the box moved a little up or down, or null when there is no room nearby.
 */
export function placeLabel(box, taken, view) {
  const inside = (b) => b.x - b.w / 2 >= view.x && b.x + b.w / 2 <= view.x + view.width && b.y - b.h / 2 >= view.y && b.y + b.h / 2 <= view.y + view.height;
  for (const step of [0, -1, 1, -2, 2, -3, 3]) {
    const at = { ...box, y: box.y + step * box.h };
    if (inside(at) && !taken.some((t) => overlap(at, t))) return at;
  }
  return null;
}

/**
 * The map itself.
 *   schools  [{ number, name, lat, lng, colour, hollow }]  those with no location are left off;
 *            a hollow one is drawn as a ring with a dark number
 *   places   [{ letter: 'H', name, lat, lng }]     home and work, if they are to be shown
 *   aspect   width over height
 *   dot      a dot's radius as a share of the width: more for a map printed small
 *   minKm    the least distance to show across the map
 */
export function overviewSvg({ boroughs, schools, places = [], aspect = 1.7, dot = 0.016, minKm = 7 }) {
  const located = schools.filter((s) => s.lat != null && s.lng != null);
  const pins = [...located, ...places];
  if (!pins.length) return '';
  const origin = { lat: pins.reduce((sum, p) => sum + p.lat, 0) / pins.length, lng: pins.reduce((sum, p) => sum + p.lng, 0) / pins.length };
  const project = projector(origin);
  const view = frame(pins.map((p) => project(p.lat, p.lng)), { aspect, minKm });
  const r = view.width * dot; // a dot's radius: the same on paper however far the map is zoomed
  const kmBar = Math.max(1, Math.round(view.width / UNITS_PER_KM / 6)); // a scale bar about a sixth of the width
  const bar = { x: view.x + r * 1.5, y: view.y + view.height - r * 1.5, w: kmBar * UNITS_PER_KM };

  const outlines = boroughPaths(boroughs, project, view);
  // Borough names go where they cover no pin, no other name and not the scale bar; those nearest
  // the schools are placed first, and a name with no room is left off.
  const size = r * 1.15;
  const taken = pins.map((p) => {
    const [x, y] = project(p.lat, p.lng);
    return { x, y, w: r * 2.5, h: r * 2.5 };
  });
  taken.push({ x: bar.x + bar.w / 2 + r * 2, y: bar.y, w: bar.w + r * 7, h: r * 2 });
  const names = [];
  const labelled = outlines
    .filter((b) => Array.isArray(b.label))
    .map((b) => ({ name: b.name, at: project(b.label[0], b.label[1]) }))
    .sort((a, b) => a.at[0] ** 2 + a.at[1] ** 2 - (b.at[0] ** 2 + b.at[1] ** 2));
  for (const { name, at } of labelled) {
    const box = placeLabel({ x: at[0], y: at[1], w: (name.length + 1.5) * size * 0.62, h: size * 1.25 }, taken, view);
    if (!box) continue;
    taken.push(box);
    names.push(`<text x="${fixed(box.x)}" y="${fixed(box.y)}" class="ov-name" font-size="${fixed(size)}" stroke-width="${fixed(size * 0.3)}">${esc(name)}</text>`);
  }
  const dots = located.map((s) => {
    const [x, y] = project(s.lat, s.lng);
    return `<g><title>${esc(`${s.number}. ${s.name}`)}</title><circle cx="${fixed(x)}" cy="${fixed(y)}" r="${fixed(r)}" fill="${esc(s.colour)}" class="ov-dot${s.hollow ? ' hollow' : ''}" stroke-width="${fixed(r * 0.22)}"/><text x="${fixed(x)}" y="${fixed(y)}" class="ov-num${s.hollow ? ' hollow' : ''}"${s.hollow ? '' : ` style="fill:${inkOn(s.colour)}"`} font-size="${fixed(r * 1.25)}">${esc(s.number)}</text></g>`;
  });
  const squares = places.map((p) => {
    const [x, y] = project(p.lat, p.lng);
    return `<g><title>${esc(p.name)}</title><rect x="${fixed(x - r)}" y="${fixed(y - r)}" width="${fixed(r * 2)}" height="${fixed(r * 2)}" rx="${fixed(r * 0.35)}" class="ov-place" stroke-width="${fixed(r * 0.22)}"/><text x="${fixed(x)}" y="${fixed(y)}" class="ov-num" font-size="${fixed(r * 1.25)}">${esc(p.letter)}</text></g>`;
  });
  return `<svg class="overview" viewBox="${fixed(view.x)} ${fixed(view.y)} ${fixed(view.width)} ${fixed(view.height)}" role="img" aria-label="Map of the schools in this report" xmlns="http://www.w3.org/2000/svg">
    <g class="ov-boroughs" stroke-width="${fixed(r * 0.12)}">${outlines.map((b) => `<path d="${b.d}"/>`).join('')}</g>
    ${names.join('')}
    <g class="ov-scale"><path d="M${fixed(bar.x)} ${fixed(bar.y)}h${fixed(bar.w)}" stroke-width="${fixed(r * 0.22)}"/><text x="${fixed(bar.x + bar.w + r * 0.6)}" y="${fixed(bar.y)}" font-size="${fixed(r * 1.05)}">${kmBar} km</text></g>
    ${squares.join('')}${dots.join('')}
  </svg>`;
}
