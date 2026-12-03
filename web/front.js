// Who sees what at the main address: someone new gets the welcome page; anyone who has seen
// the map before, or follows a link into it, gets the map. This is a classic script at the top
// of index.html, so that nothing of the map is drawn before a new visitor is sent on. It only
// looks at what this browser has stored, and sends nothing anywhere.
(function () {
  var SEEN = 'schoolside-welcomed';
  // Anything the app keeps in this browser means the map has been used here.
  var KEPT = [SEEN, 'schoolside-shortlist', 'schoolside-places', 'schoolside-notes', 'schoolside-seen', 'home-school-prefs'];
  try {
    var store = window.localStorage;
    var known = KEPT.some(function (key) {
      return store.getItem(key) !== null;
    });
    // Links into the map carry a "#": a shared list, a school, the feedback form, or just #map.
    if (!known && !location.hash) {
      location.replace('welcome.html');
      return;
    }
    store.setItem(SEEN, '1');
  } catch (e) {
    // Storage is blocked, so a visit could not be remembered: show the map.
  }
  if (location.hash === '#map') history.replaceState(null, '', location.pathname + location.search);
})();
