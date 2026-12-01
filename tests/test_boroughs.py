import json

from home_school.config import STATIC_DIR

LONDON_BOROUGHS = {
    "Barking and Dagenham", "Barnet", "Bexley", "Brent", "Bromley", "Camden", "City of London", "Croydon",
    "Ealing", "Enfield", "Greenwich", "Hackney", "Hammersmith and Fulham", "Haringey", "Harrow", "Havering",
    "Hillingdon", "Hounslow", "Islington", "Kensington and Chelsea", "Kingston upon Thames", "Lambeth",
    "Lewisham", "Merton", "Newham", "Redbridge", "Richmond upon Thames", "Southwark", "Sutton",
    "Tower Hamlets", "Waltham Forest", "Wandsworth", "Westminster",
}


def _points(coords):
    if isinstance(coords[0], (int, float)):
        yield coords
    else:
        for c in coords:
            yield from _points(c)


def test_borough_boundaries_cover_london_with_school_register_names():
    features = json.loads((STATIC_DIR / "boroughs.geojson").read_text())["features"]
    assert {f["properties"]["name"] for f in features} == LONDON_BOROUGHS  # the names GIAS uses for "LA (name)"
    for f in features:
        lats_lngs = [(lat, lng) for lng, lat in _points(f["geometry"]["coordinates"])]
        assert all(51.2 < lat < 51.75 and -0.6 < lng < 0.4 for lat, lng in lats_lngs), f["properties"]["name"]
        lat, lng = f["properties"]["label"]
        assert min(p[0] for p in lats_lngs) < lat < max(p[0] for p in lats_lngs)
        assert min(p[1] for p in lats_lngs) < lng < max(p[1] for p in lats_lngs)
