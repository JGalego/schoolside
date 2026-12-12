// Every icon in the interface, as inline SVG so it takes the colour of the text beside it.
//
// The ones for buttons are outlines on a 20 by 20 grid, sized and stroked by `.icon` in
// styles.css. The filled ones further down are sized by wherever they are put.
// Nothing here may touch the page: the tests import this file under Node.

const outline = (paths) => `<svg class="icon" viewBox="0 0 20 20" aria-hidden="true">${paths}</svg>`;
const dot = (x, y) => `<path d="M${x} ${y}h.01" stroke-width="2.4"/>`;

export const ICONS = {
  // --- buttons ---
  plus: outline('<path d="M10 4.5v11M4.5 10h11"/>'),
  check: outline('<path d="m4.5 10.5 3.5 3.5 7.5-8"/>'),
  cross: outline('<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>'),
  copy: outline('<rect x="7" y="7" width="9.5" height="9.5" rx="1.8"/><path d="M13 7V5.3a1.8 1.8 0 0 0-1.8-1.8H5.3a1.8 1.8 0 0 0-1.8 1.8v5.9A1.8 1.8 0 0 0 5.3 13H7"/>'),
  share: outline('<circle cx="14.8" cy="4.8" r="2.3"/><circle cx="5.2" cy="10" r="2.3"/><circle cx="14.8" cy="15.2" r="2.3"/><path d="m7.2 8.9 5.6-3M7.2 11.1l5.6 3"/>'),
  send: outline('<path d="M17.5 2.5 9 11M17.5 2.5l-5.3 15L9 11 2.5 7.8l15-5.3Z"/>'),
  heart: outline('<path d="M10 16.5S3 12.4 3 7.7A3.7 3.7 0 0 1 10 6a3.7 3.7 0 0 1 7 1.7c0 4.7-7 8.8-7 8.8Z"/>'),
  feedback: outline('<path d="M4 3.8h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 13.8H9l-4.2 3v-3H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 3.8Z"/><path d="M6.5 7.3h7M6.5 10.3h4.5"/>'),
  retry: outline('<path d="M18 4.3v4.3h-4.3"/><path d="M16.2 12.2a6.5 6.5 0 1 1-1.5-6.7L18 8.6"/>'),
  undo: outline('<path d="M2 4.3v4.3h4.3"/><path d="M3.8 12.2a6.5 6.5 0 1 0 1.5-6.7L2 8.6"/>'),
  legend: outline(`<path d="M8 5.5h8.5M8 10h8.5M8 14.5h8.5"/>${dot(4, 5.5)}${dot(4, 10)}${dot(4, 14.5)}`),
  list: outline('<path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13"/>'),
  zoom: outline('<circle cx="9" cy="9" r="5.5"/><path d="m13.2 13.2 3.8 3.8M9 6.8v4.4M6.8 9h4.4"/>'),
  filter: outline('<path d="M3.5 4.5h13l-5 6v4.2l-3 1.5v-5.7l-5-6Z"/>'),
  map: outline('<path d="M3 5.6 7.5 4l5 1.8L17 4.2v10.4l-4.5 1.6-5-1.8L3 16Z"/><path d="M7.5 4v10.4M12.5 5.8v10.4"/>'),
  back: outline('<path d="M16 10H4.5M9 5.5 4.5 10 9 14.5"/>'),
  more: outline('<path d="m5 7.5 5 5 5-5"/>'),
  rank: outline('<path d="M3.5 5.5h9M3.5 10h6.5M3.5 14.5h4"/><path d="M15 5v10.5M12.3 12.8l2.7 2.7 2.7-2.7"/>'),
  eye: outline('<path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5Z"/><circle cx="10" cy="10" r="2.2"/>'),
  fit: outline('<path d="M3.5 7V4.5a1 1 0 0 1 1-1H7M13 3.5h2.5a1 1 0 0 1 1 1V7M16.5 13v2.5a1 1 0 0 1-1 1H13M7 16.5H4.5a1 1 0 0 1-1-1V13"/>'+dot(10, 10)),
  pinOut: outline('<path d="M8.5 16.5s4.5-4 4.5-7.6a4.5 4.5 0 0 0-9 0c0 3.6 4.5 7.6 4.5 7.6Z"/><circle cx="8.5" cy="8.8" r="1.6"/><path d="M13.2 3.5h3.3v3.3M16.5 3.5l-3.6 3.6"/>'),
  marker: outline('<path d="M10 17.5s5.5-5 5.5-9.3a5.5 5.5 0 0 0-11 0c0 4.3 5.5 9.3 5.5 9.3Z"/><circle cx="10" cy="8.2" r="2"/>'),
  route: outline('<circle cx="5" cy="15" r="2"/><circle cx="15" cy="5" r="2"/><path d="M7 15h4.5a2.5 2.5 0 0 0 0-5h-3a2.5 2.5 0 0 1 0-5H13"/>'),
  buy: outline(`<path d="M3.5 4.5a1 1 0 0 1 1-1h5.3a1 1 0 0 1 .7.3l6 6a1 1 0 0 1 0 1.4l-5.3 5.3a1 1 0 0 1-1.4 0l-6-6a1 1 0 0 1-.3-.7V4.5Z"/>${dot(7, 7)}`),
  rent: outline('<circle cx="6.8" cy="13.2" r="3.3"/><path d="m9.2 10.8 7.3-7.3M15 5l2 2M12.6 7.4l1.9 1.9"/>'),
  layers: outline('<path d="m10 3 7 3.8-7 3.8-7-3.8L10 3Z"/><path d="m3 10.4 7 3.8 7-3.8"/><path d="m3 14 7 3.8 7-3.8" opacity=".5"/>'),
  table: outline('<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M3 8.2h14M3 12.1h14M8.3 4v12"/>'),
  print: outline('<path d="M6 7V3.5h8V7"/><path d="M6 14H4.5A1.5 1.5 0 0 1 3 12.5v-4A1.5 1.5 0 0 1 4.5 7h11A1.5 1.5 0 0 1 17 8.5v4a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M6 11.5h8v5H6z"/>'),
  report: outline('<path d="M5.5 2.8h6l3.5 3.5v10.9H5.5z"/><path d="M11.5 2.8v3.5H15M8 10h4.5M8 13h4.5"/>'),
  download: outline('<path d="M10 3.5v9M6.2 9 10 12.8 13.8 9M4 16.5h12"/>'),
  up: outline('<path d="m5 12.5 5-5 5 5"/>'),
  grip: outline(`${dot(7.5, 5)}${dot(12.5, 5)}${dot(7.5, 10)}${dot(12.5, 10)}${dot(7.5, 15)}${dot(12.5, 15)}`),
  // --- the tabs, and beside each filter ---
  compass: outline('<circle cx="10" cy="10" r="7.2"/><path d="M13.6 6.4 11.8 11.8 6.4 13.6 8.2 8.2Z"/>'),
  bookmark: outline('<path d="M5.5 3.5h9a1 1 0 0 1 1 1v12l-5.5-3.8-5.5 3.8v-12a1 1 0 0 1 1-1Z"/>'),
  ruler: outline('<path d="m3.2 12.6 9.4-9.4a1 1 0 0 1 1.4 0l2.8 2.8a1 1 0 0 1 0 1.4l-9.4 9.4a1 1 0 0 1-1.4 0l-2.8-2.8a1 1 0 0 1 0-1.4Z"/><path d="m6.6 9.4 1.7 1.7M9.4 6.6l1.7 1.7M12.2 3.8l1.5 1.5"/>'),
  award: outline('<circle cx="10" cy="7.6" r="4.6"/><path d="M7.3 11.2 6.4 17.2 10 15.2l3.6 2-.9-6"/>'),
  pound: outline('<path d="M13.2 6.4C12.8 4.9 11.6 3.9 10 3.9 8.1 3.9 6.9 5.2 6.9 7v6.1c0 1.3-.7 2.3-1.7 2.9h9.6M5.4 10.1h5.8"/>'),
  worship: outline('<path d="M4.5 16.5h11M5.5 16.5V9.6h9v6.9M6.8 9.6a3.2 3.2 0 0 1 6.4 0M10 6.4V4M8.6 16.5v-2.6a1.4 1.4 0 0 1 2.8 0v2.6"/>'),
  people: outline('<circle cx="7.5" cy="6.8" r="2.7"/><path d="M2.5 16.5v-.8a4.2 4.2 0 0 1 4.2-4.2h1.6a4.2 4.2 0 0 1 4.2 4.2v.8M12.9 4.2a2.7 2.7 0 0 1 0 5.2M14.6 11.7a4.2 4.2 0 0 1 2.9 4v.8"/>'),
  sprout: outline('<path d="M10 17V9.6M6.8 17h6.4"/><path d="M10 11.6c0-3.1-2-5-5.6-5 0 3.2 2 5 5.6 5Z"/><path d="M10 9.2c0-3 1.9-5.4 5.6-5.4 0 3-1.9 5.4-5.6 5.4Z"/>'),
  pencil: outline('<path d="m3.5 16.5 1-3.8 9.3-9.3a1.7 1.7 0 0 1 2.4 0l.4.4a1.7 1.7 0 0 1 0 2.4l-9.3 9.3-3.8 1Z"/><path d="m12.2 5 2.8 2.8"/>'),
  book: outline('<path d="M10 5.4C8.5 4.3 6.3 3.9 3.4 4.1V15c2.9-.2 5.1.2 6.6 1.3 1.5-1.1 3.7-1.5 6.6-1.3V4.1c-2.9-.2-5.1.2-6.6 1.3ZM10 5.4v10.9"/>'),
  stairs: outline('<path d="M3 16.5h3.7v-3.6h3.6V9.3H14V5.7h3"/>'),
  cap: outline('<path d="M10 4 2 8l8 4 8-4-8-4Z"/><path d="M5.4 9.8v3.5c0 1.3 2 2.4 4.6 2.4s4.6-1.1 4.6-2.4V9.8M18 8v4.5"/>'),
  bed: outline('<path d="M3 5v10.5M3 12.8h14v2.7M17 12.8V10a2.3 2.3 0 0 0-2.3-2.3H8.5v5.1"/><circle cx="5.9" cy="9.7" r="1.3"/>'),
  calendar: outline('<rect x="3" y="4.5" width="14" height="12" rx="1.8"/><path d="M3 8.5h14M7 3v3M13 3v3"/>'),
  // What a link goes to. These are our own drawings: no other service's mark is used.
  gov: outline('<path d="M3 7.5 10 3.5l7 4M4.5 8v6.5M8.2 8v6.5M11.8 8v6.5M15.5 8v6.5M3 16.5h14"/>'),
  house: outline('<path d="M3.5 9.3 10 3.8l6.5 5.5M5 8.4v7.8h10V8.4M8.4 16.2v-4.4h3.2v4.4"/>'),
  globe: outline('<circle cx="10" cy="10" r="7.2"/><path d="M2.8 10h14.4M10 2.8c2.2 2 3.3 4.4 3.3 7.2s-1.1 5.2-3.3 7.2c-2.2-2-3.3-4.4-3.3-7.2S7.8 4.8 10 2.8Z"/>'),
  github: '<svg class="icon solid" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>',

  // --- filled: icon-only buttons, the home and work badges, and marks beside links ---
  close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.3 4.2 10 8.9l4.7-4.7 1.1 1.1L11.1 10l4.7 4.7-1.1 1.1L10 11.1l-4.7 4.7-1.1-1.1L8.9 10 4.2 5.3z"/></svg>',
  pin: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill-rule="evenodd" d="M10 2a6 6 0 0 1 6 6c0 4.2-6 10-6 10S4 12.2 4 8a6 6 0 0 1 6-6Zm0 3.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8Z"/></svg>',
  home: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.6 2.6 9.1a.8.8 0 0 0 .5 1.4H4V16a1 1 0 0 0 1 1h3.2v-4.4h3.6V17H15a1 1 0 0 0 1-1v-5.5h.9a.8.8 0 0 0 .5-1.4L10 2.6Z"/></svg>',
  work: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill-rule="evenodd" d="M7 5.8V4.7A1.7 1.7 0 0 1 8.7 3h2.6A1.7 1.7 0 0 1 13 4.7v1.1h2.5A1.5 1.5 0 0 1 17 7.3v2.5H3V7.3a1.5 1.5 0 0 1 1.5-1.5H7Zm1.5 0h3V4.7a.2.2 0 0 0-.2-.2H8.7a.2.2 0 0 0-.2.2v1.1ZM3 11.2h5.7v.9a.6.6 0 0 0 .6.6h1.4a.6.6 0 0 0 .6-.6v-.9H17v4.3a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15.5v-4.3Z"/></svg>',
  ext: '<svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true" style="fill:currentColor"><path d="M11 3h6v6h-1.5V5.56l-6.47 6.47-1.06-1.06 6.47-6.47H11V3ZM4 5.5C4 4.67 4.67 4 5.5 4H9v1.5H5.5v9h9V11H16v3.5c0 .83-.67 1.5-1.5 1.5h-9A1.5 1.5 0 0 1 4 14.5v-9Z"/></svg>',
};
