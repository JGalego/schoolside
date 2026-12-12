import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Places, placeAt, pinnedPlace, postcodeNear, searchPlaces } from '../../web/places.js';
import { memoryStorage } from './fixtures.mjs';

const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
const feature = { properties: { name: "Guy's Hospital", street: 'Great Maze Pond', district: 'The Borough', city: 'London', postcode: 'SE1 9RT' }, geometry: { coordinates: [-0.0867, 51.5032] } };

test('names and addresses are searched in London, without repeats', async () => {
  let url;
  const found = await searchPlaces('guys hosp', { fetchFn: async (u) => ((url = new URL(u)), reply({ features: [feature, feature] })) });
  assert.equal(url.hostname, 'photon.komoot.io');
  assert.ok(url.searchParams.get('bbox'));
  assert.deepEqual(found, [{ name: "Guy's Hospital", detail: 'Great Maze Pond, The Borough, London, SE1 9RT', lat: 51.5032, lng: -0.0867 }]);
});

test('a full postcode goes to postcodes.io, and short text goes nowhere', async () => {
  const urls = [];
  const fetchFn = async (u) => (urls.push(u), reply({ result: { postcode: 'SE1 9RT', admin_district: 'Southwark', latitude: 51.5, longitude: -0.09 } }));
  assert.deepEqual(await searchPlaces('se1 9rt', { fetchFn }), [{ name: 'SE1 9RT', detail: 'Southwark', lat: 51.5, lng: -0.09 }]);
  assert.match(urls[0], /postcodes\.io\/postcodes\/se1%209rt$/);
  assert.deepEqual(await searchPlaces('ab', { fetchFn }), []);
  assert.equal(urls.length, 1);
  assert.deepEqual(await searchPlaces('ZZ1 1ZZ', { fetchFn: async () => reply({}, 404) }), []);
  await assert.rejects(searchPlaces('anywhere', { fetchFn: async () => reply({}, 500) }), /HTTP 500/);
});

test('a dropped pin is named after the nearest postcode, or still works without one', async () => {
  const named = await placeAt(51.5, -0.09, { fetchFn: async () => reply({ result: [{ postcode: 'SE1 9RT', admin_district: 'Southwark' }] }) });
  assert.equal(named.name, 'Pin near SE1 9RT');
  const bare = await placeAt(51.5, -0.09, { fetchFn: async () => Promise.reject(new Error('offline')) });
  assert.deepEqual(bare, { name: 'Pinned spot', detail: '51.5000, -0.0900', lat: 51.5, lng: -0.09 });
});

test('a pin is a place named after its postcode, or after where it is', () => {
  assert.deepEqual(pinnedPlace(51.5, -0.09, { postcode: 'SE1 9RT', district: 'Southwark' }), { name: 'Pin near SE1 9RT', detail: 'Southwark', lat: 51.5, lng: -0.09 });
  assert.deepEqual(pinnedPlace(51.5, -0.09, null), { name: 'Pinned spot', detail: '51.5000, -0.0900', lat: 51.5, lng: -0.09 });
});

test('the nearest postcode to a point, or nothing when there is none or the lookup fails', async () => {
  let url;
  const found = await postcodeNear(51.5, -0.09, { fetchFn: async (u) => ((url = u), reply({ result: [{ postcode: 'SE1 9RT', admin_district: 'Southwark' }] })) });
  assert.deepEqual(found, { postcode: 'SE1 9RT', district: 'Southwark' });
  assert.match(url, /postcodes\.io\/postcodes\?lon=-0\.09&lat=51\.5&limit=1$/);
  assert.equal(await postcodeNear(51.5, -0.09, { fetchFn: async () => reply({ result: null }) }), null);
  assert.equal(await postcodeNear(51.5, -0.09, { fetchFn: async () => reply({}, 500) }), null);
  assert.equal(await postcodeNear(51.5, -0.09, { fetchFn: async () => Promise.reject(new Error('offline')) }), null);
});

test('home and work are kept, and damaged storage is ignored', () => {
  const storage = memoryStorage();
  const places = new Places(storage);
  assert.ok(!places.complete());
  places.set('home', { name: 'A', detail: '', lat: 51.4, lng: -0.1 });
  places.set('work', { name: 'B', detail: '', lat: 51.5, lng: -0.1 });
  assert.ok(new Places(storage).complete());
  places.set('home', null);
  assert.equal(new Places(storage).get('home'), null);
  assert.equal(new Places(memoryStorage({ 'schoolside-places': '{oops' })).get('work'), null);
  assert.equal(new Places(memoryStorage({ 'schoolside-places': '{"work":{"name":"x"}}' })).get('work'), null);
});
