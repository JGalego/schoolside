import pytest


def make_school(urn, name, la="Camden", postcode="NW3 1AA", lat=51.55, lng=-0.17, **extra):
    base = {
        "urn": urn,
        "name": name,
        "la": la,
        "type": "Community school",
        "type_group": "Local authority maintained schools",
        "phase": "Primary",
        "phase_group": "Primary",
        "age_low": 4,
        "age_high": 11,
        "gender": "Mixed",
        "religion": None,
        "admissions": None,
        "nursery": None,
        "sixth_form": None,
        "pupils": 400,
        "capacity": 420,
        "fsm_pct": 12.5,
        "street": "High Street",
        "locality": None,
        "address3": None,
        "town": "London",
        "postcode": postcode,
        "website": None,
        "phone": None,
        "head": None,
        "trust": None,
        "ward": None,
        "inspectorate": None,
        "lat": lat,
        "lng": lng,
    }
    base.update(extra)
    return base


@pytest.fixture
def schools():
    return [
        make_school(100001, "Hampstead Parochial Church of England Primary School", postcode="NW3 6PG"),
        make_school(100002, "Hampstead School", postcode="NW2 3RT", phase_group="Secondary"),
        make_school(100003, "St Mary's CofE Primary School", la="Barnet", postcode="N3 1BT"),
        make_school(100004, "St Mary's CofE Primary School", la="Islington", postcode="N1 2BH"),
        make_school(100005, "James Allen's Girls' School", la="Southwark", postcode="SE22 8TE",
                    type_group="Independent schools", inspectorate="ISI"),
        make_school(100006, "Belleville Primary School", la="Wandsworth", postcode="SW11 6PR"),
        make_school(100007, "Graveney School", la="Wandsworth", postcode="SW17 9BU", phase_group="Secondary"),
    ]
