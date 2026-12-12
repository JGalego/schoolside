// The small menu that opens where the map is right-clicked (or pressed and held on a phone):
// what is there, the schools around it, and the same spot in Google Maps.

import { placeUrl, streetViewUrl } from './googlemaps.js';
import { pinnedPlace, postcodeNear } from './places.js';

/**
 * @param {object} app
 * @param map        the Leaflet map
 * @param esc        escapes text for HTML
 * @param onSchools  `(place)`: show the schools near this place
 * @param onPlace    `(kind, place)`: make it home or work
 * @param busy       `() => boolean`: true while the map is waiting for a click to pin a place, when this stays out of the way
 */
export function hereMenu({ map, esc, onSchools, onPlace, busy = () => false }) {
  map.on('contextmenu', (e) => {
    if (busy()) return;
    const { lat, lng } = e.latlng;
    const lookup = postcodeNear(lat, lng); // never rejects: no postcode is an answer too
    const box = document.createElement('div');
    box.className = 'here';
    box.innerHTML = `
      <div class="here-where muted small" role="status">${lat.toFixed(4)}, ${lng.toFixed(4)}</div>
      <button type="button" class="btn small primary" data-here="schools">Schools near here</button>
      <div class="here-row">
        <button type="button" class="btn small" data-here="home">Set as home</button>
        <button type="button" class="btn small" data-here="work">Set as work</button>
      </div>
      <div class="here-links">
        <a href="${esc(placeUrl({ lat, lng }))}" target="_blank" rel="noopener">Google Maps</a>
        <a href="${esc(streetViewUrl({ lat, lng }))}" target="_blank" rel="noopener">Street View</a>
      </div>`;
    const popup = L.popup({ closeButton: false, className: 'here-popup', minWidth: 210, maxWidth: 260 }).setLatLng(e.latlng).setContent(box).openOn(map);
    lookup.then((near) => {
      if (near && map.hasLayer(popup)) box.querySelector('.here-where').innerHTML = `<strong>${esc(near.postcode)}</strong>${near.district ? ` · ${esc(near.district)}` : ''}`;
    });
    box.addEventListener('click', async (ev) => {
      const act = ev.target.closest('[data-here]')?.dataset.here;
      if (!act) return;
      const near = await lookup;
      map.closePopup(popup);
      if (act === 'schools') onSchools({ name: near ? near.postcode : 'Dropped pin', detail: near?.district || '', lat, lng });
      else onPlace(act, pinnedPlace(lat, lng, near));
    });
  });
}
