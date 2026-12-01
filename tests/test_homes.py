from datetime import date

from home_school.geo import haversine_m, sample_circle
from home_school.homes import format_address, months_ago, parse_price_paid, summarise_prices, tidy

CSV = """unique_id,price_paid,deed_date,postcode,property_type,new_build,estate_type,saon,paon,street,locality,town,district,county,transaction_category,linked_data_uri
"A1","975000","2025-05-07","SE22 0AA","S","N","F","","1","RYCOTT PATH","","LONDON","SOUTHWARK","GREATER LONDON","A","http://x/1"
"A2","590000","2025-03-28","SE22 0AE","F","N","L","FLAT 27","MELFORD COURT","MELFORD ROAD","","LONDON","SOUTHWARK","GREATER LONDON","A","http://x/2"
"A3","300000","2025-03-01","SE22 0AE","F","Y","L","FLAT 2","MELFORD COURT","MELFORD ROAD","","LONDON","SOUTHWARK","GREATER LONDON","B","http://x/3"
"A4","800000","2025-03-01","SE2 9AA","T","N","F","","5","OTHER ROAD","","LONDON","GREENWICH","GREATER LONDON","A","http://x/4"
"""


def test_parse_price_paid_filters_to_outcode():
    sales = parse_price_paid(CSV, "SE22")
    assert [s["id"] for s in sales] == ["A1", "A2", "A3"]
    flat = sales[1]
    assert flat["address"] == "Flat 27, Melford Court, Melford Road"
    assert flat["type_label"] == "Flat / maisonette"
    assert flat["tenure"] == "Leasehold"
    assert sales[2]["standard"] is False and sales[2]["new_build"] is True


def test_summary_excludes_non_market_sales():
    stats = summarise_prices(parse_price_paid(CSV, "SE22"))
    assert stats["count"] == 3
    assert stats["median_flat"] == 590000  # the category B sale is left out
    assert stats["median_house"] == 975000


def test_tidy_and_address():
    assert tidy("ST JAMES'S COURT") == "St James's Court"
    assert format_address({"saon": "", "paon": "12A", "street": "LORDSHIP LANE"}) == "12A Lordship Lane"
    assert format_address({"saon": "FLAT 2", "paon": "14-16", "street": "HIGH ST"}) == "Flat 2, 14-16 High St"


def test_months_ago():
    assert months_ago(date(2026, 12, 1), 24) == date(2024, 12, 1)
    assert months_ago(date(2026, 1, 15), 1) == date(2025, 12, 1)
    assert months_ago(date(2026, 3, 31), 14) == date(2025, 1, 1)


def test_sample_circle_covers_radius():
    lat, lng = 51.45, -0.07
    pts = sample_circle(lat, lng, 800, 200)
    assert len(pts) <= 100
    assert max(haversine_m(lat, lng, *p) for p in pts) >= 790
