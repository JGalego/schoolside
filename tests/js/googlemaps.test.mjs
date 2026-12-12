import assert from 'node:assert/strict';
import { test } from 'node:test';

import { directionsUrl, placeUrl, streetViewUrl, viewUrl } from '../../web/googlemaps.js';

const params = (url) => Object.fromEntries(new URL(url).searchParams);
const SCHOOL = { name: 'Graveney School', postcode: 'SW17 9BU', lat: 51.4313, lng: -0.1397 };

test('a school is found by its name and postcode, so that Google shows the place itself', () => {
  const url = new URL(placeUrl(SCHOOL));
  assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/search/');
  assert.deepEqual(params(url.href), { api: '1', query: 'Graveney School SW17 9BU' });
});

test('with no name the place is its coordinates, and with neither there is no link', () => {
  assert.equal(params(placeUrl({ lat: 51.4313, lng: -0.1397 })).query, '51.431300,-0.139700');
  assert.equal(placeUrl({}), null);
  assert.equal(placeUrl({ lat: null, lng: undefined }), null);
});

test('names with awkward characters are escaped', () => {
  const url = placeUrl({ name: "St Mary's C of E & Nursery", postcode: 'N1 4JB' });
  assert.equal(params(url).query, "St Mary's C of E & Nursery N1 4JB");
  assert.ok(!url.includes('&Nursery'), 'the ampersand must not start a new parameter');
});

test('Street View opens at the spot', () => {
  const url = streetViewUrl(SCHOOL);
  assert.equal(new URL(url).pathname, '/maps/@');
  assert.deepEqual(params(url), { api: '1', map_action: 'pano', viewpoint: '51.431300,-0.139700' });
  assert.equal(streetViewUrl({ lat: 'x', lng: 1 }), null);
});

test('directions go to the school, from home when there is one', () => {
  const from = { lat: 51.5033, lng: -0.0871 };
  assert.deepEqual(params(directionsUrl({ to: SCHOOL, from })), { api: '1', destination: '51.431300,-0.139700', travelmode: 'transit', origin: '51.503300,-0.087100' });
  const here = params(directionsUrl({ to: SCHOOL }));
  assert.ok(!('origin' in here), 'without a start Google uses where the person is');
  assert.equal(here.travelmode, 'transit');
  assert.equal(params(directionsUrl({ to: SCHOOL, mode: 'walking' })).travelmode, 'walking');
  assert.equal(params(directionsUrl({ to: SCHOOL, mode: 'hovercraft' })).travelmode, 'transit', 'a mode Google does not have falls back');
  assert.equal(directionsUrl({ to: {} }), null);
});

test('the same view in Google Maps, as a map or as satellite', () => {
  assert.deepEqual(params(viewUrl({ lat: 51.5, lng: -0.12, zoom: 15 })), { api: '1', map_action: 'map', center: '51.500000,-0.120000', zoom: '15' });
  assert.equal(params(viewUrl({ lat: 51.5, lng: -0.12, zoom: 15, satellite: true })).basemap, 'satellite');
  assert.equal(params(viewUrl({ lat: 51.5, lng: -0.12, zoom: 14.6 })).zoom, '15');
  assert.equal(params(viewUrl({ lat: 51.5, lng: -0.12, zoom: 40 })).zoom, '21');
  assert.equal(viewUrl({ lat: null, lng: 0, zoom: 10 }), null);
});
