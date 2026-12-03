// Links made while the map was at this address point here: a shared list, a school, the
// feedback form. Send them on to the map, keeping what follows the "#". A classic script at
// the top of the page, so that nothing is drawn first.
(function () {
  if (/^#(schools=|school-\d|feedback$|map$)/.test(location.hash)) {
    location.replace('map/' + location.search + (location.hash === '#map' ? '' : location.hash));
  }
})();
