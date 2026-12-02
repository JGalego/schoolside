// The Tube map layer's data (web/tube.json, built by scripts/build_tube.py from TfL open data),
// turned into what the map draws. No Leaflet here, so it can be tested on its own.

const DASH = 7; // pixels of each colour where lines share a stretch

/**
 * The dash pattern for line `i` of `n` sharing a stretch, so that their colours take turns
 * along it instead of hiding each other. Null (a solid line) when there is only one.
 */
export function dashPattern(i, n, dash = DASH) {
  if (n < 2) return null;
  // A zero-length dash, then a gap up to this line's turn, its dash, and a gap until the next.
  return `0 ${i * dash} ${dash} ${(n - 1 - i) * dash}`;
}

/** One entry per line per station-to-station link: where it goes, its colour and dashes. */
export function tubeSegments({ lines, stations, links }) {
  const at = (i) => [stations[i].lat, stations[i].lng];
  return links.flatMap(([a, b, ids]) =>
    ids.map((id, i) => ({ line: id, path: [at(a), at(b)], colour: lines[id].colour, dashArray: dashPattern(i, ids.length) })),
  );
}

/** The lines calling at a station, as `{ name, colour }`. */
export const stationLines = ({ lines }, station) => station.lines.map((id) => lines[id]);

/** The lines grouped for the map key: Underground first, then each other network. */
export function lineGroups({ lines }) {
  const titles = { tube: 'Underground', overground: 'Overground', 'elizabeth-line': 'Other', dlr: 'Other' };
  const groups = new Map([['Underground', []], ['Overground', []], ['Other', []]]);
  for (const line of Object.values(lines)) groups.get(titles[line.mode] || 'Other').push(line);
  return [...groups].filter(([, members]) => members.length);
}
