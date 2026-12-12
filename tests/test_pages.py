import json
import re
from pathlib import Path
from xml.dom import minidom

import pytest

from home_school import build, pages
from home_school.datasets import Datasets

SITE = "https://example.test/schoolside/"
RENTS = {"state": "ready", "month": "2026-10", "boroughs": {"Wandsworth": {"all": 2651, "beds": {"1": 1950, "3": 2831}}}}


def payload_for(schools, built_at="2026-12-01T10:00:00+00:00"):
    data = Datasets(None, None)
    data.gias_date, data.ofsted_as_at = "2026-11-30", "31 October 2026"
    data.load_records(schools, {})
    payload = build.schools_payload(data)
    payload["meta"]["built_at"] = built_at
    return payload


@pytest.fixture
def payload(schools):
    made = payload_for(schools)
    graveney = next(s for s in made["schools"] if s["urn"] == 100007)
    graveney["results"] = {"ks4": {"year": 2026, "attainment8": 61.6, "grade5": 77.1, "history": [], "progress8": {"year": 2024, "score": -0.3}}}
    graveney["demand"] = [{"entry": "7", "year": 2026, "first_preferences": 619, "places_offered": 282, "all_preferences": 1790}]
    made["meta"]["results"] = {"ks4": {"year": 2026, "provisional": True, "median": {"attainment8": 50.5}}}
    return made


def test_every_school_and_borough_has_a_page_and_the_sitemap_lists_them(payload):
    files = pages.page_files(payload, RENTS, SITE)
    assert all(f"school/{s['urn']}/index.html" in files for s in payload["schools"])
    assert "school/borough/wandsworth/index.html" in files and "school/index.html" in files
    sitemap = minidom.parseString(files["sitemap.xml"])
    urls = [node.firstChild.data for node in sitemap.getElementsByTagName("loc")]
    assert urls[0] == SITE
    assert f"{SITE}school/100007/" in urls and f"{SITE}school/borough/wandsworth/" in urls and f"{SITE}school/" in urls
    assert urls[1] == f"{SITE}map/"
    assert len(urls) == len(set(urls)) == len([f for f in files if f.endswith(".html")]) + 2  # and the front page and the map


def test_a_school_page_says_what_the_app_says(payload):
    page = pages.page_files(payload, RENTS, SITE)["school/100007/index.html"]
    assert "<title>Graveney School, Wandsworth: Ofsted, results and admissions · Schoolside</title>" in page
    assert f'<link rel="canonical" href="{SITE}school/100007/">' in page
    assert f'<meta property="og:image" content="{SITE}preview.png">' in page
    assert 'href="../../map/#school-100007"' in page  # into the app
    assert "GCSEs (key stage 4), 2026, provisional" in page and "61.6" in page and "-0.30" in page
    assert "Year 7, September 2026" in page and "2.2" in page
    assert "£2,651 a month" in page and "Three bedrooms" in page
    assert 'href="../borough/wandsworth/"' in page
    assert 'href="../100002/"' in page  # the other secondary is its neighbour
    assert 'href="../100006/"' not in page  # a primary is not


def test_a_school_page_tags_the_school_with_icons(payload):
    graveney = next(s for s in payload["schools"] if s["urn"] == 100007)
    graveney.update(gender="Girls", religion="Church of England")
    page = pages.page_files(payload, RENTS, SITE)["school/100007/index.html"]
    chips = page[page.index('<ul class="chips">'):page.index('<p class="actions">')]
    tags = re.findall(r'<li><svg class="icon"[^>]*>(.*?)</svg>([^<]+)</li>', chips)
    assert [text for _, text in tags] == ["Secondary school", "Ages 4–11", "Girls", "Church of England"]
    assert len({drawing for drawing, _ in tags}) == 4
    assert "See it on the map</a>" in page
    graveney.update(gender="Not applicable", religion="Does not apply")
    chips = pages.page_files(payload, RENTS, SITE)["school/100007/index.html"]
    assert chips[chips.index('<ul class="chips">'):chips.index('<p class="actions">')].count("<li>") == 2


def test_a_school_page_leads_with_the_main_figures(payload):
    page = pages.page_files(payload, RENTS, SITE)["school/100007/index.html"]
    glance = page[page.index('<ul class="glance">'):page.index('<div class="two">')]
    assert "Attainment 8, 2026" in glance and "London&#x27;s middle school: 50.5" in glance
    assert "First choices per place" in glance and ">2.2<" in glance
    assert "Average rent" in glance and "£2,651" in glance  # no two-bedroom figure here, so the borough's average
    assert 'style="width:68.4%"' in page  # 61.6 drawn against 90


def test_years_are_charted_only_when_there_is_more_than_one(payload):
    graveney = next(s for s in payload["schools"] if s["urn"] == 100007)
    assert "year by year" not in pages.page_files(payload, RENTS, SITE)["school/100007/index.html"]
    graveney["demand"][0]["history"] = [[2025, 500, 280]]
    page = pages.page_files(payload, RENTS, SITE)["school/100007/index.html"]
    assert "First choices per place, year by year" in page and "<em>2025</em>" in page and ">1.8<" in page


OUTLINES = json.loads((Path(__file__).resolve().parent.parent / "web" / "boroughs.geojson").read_text(encoding="utf-8"))


def test_with_borough_outlines_the_pages_show_where_a_school_is(payload):
    next(s for s in payload["schools"] if s["urn"] == 100007).update(lat=51.4233, lng=-0.1512)  # Tooting
    files = pages.page_files(payload, RENTS, SITE, OUTLINES)
    drawing = files["school/maps/wandsworth.svg"]
    minidom.parseString(drawing)
    assert drawing.count("<path") == 33 and len(drawing) < 60_000
    page = files["school/100007/index.html"]
    assert 'src="../maps/wandsworth.svg"' in page
    left, top = map(float, re.search(r'<i style="left:([\d.]+)%;top:([\d.]+)%">', page).groups())
    assert 20 < left < 60 and 50 < top < 95  # south-west of the middle
    linked = {s["la"] for s in payload["schools"] if s.get("la")}
    assert files["school/index.html"].count("<title>") == 1 + len(linked)  # the page's own, and each borough that has schools
    assert 'href="borough/wandsworth/"' in files["school/index.html"]
    urls = [node.firstChild.data for node in minidom.parseString(files["sitemap.xml"]).getElementsByTagName("loc")]
    assert not [u for u in urls if u.endswith(".svg")]


CENSUS = json.loads((Path(__file__).resolve().parent.parent / "web" / "census.json").read_text(encoding="utf-8"))


def test_a_borough_page_says_who_lives_there_beside_london(payload):
    area = {"residents": 1000, "ages": {"under5": 50, "5to9": 50, "10to14": 100, "15to19": 50, "20to39": 400, "40to64": 250, "65plus": 100},
            "households": 400, "with_children": 100, "tenure": {"owned": 100, "shared": 0, "social": 100, "private": 200, "free": 0},
            "homes": {"detached": 0, "semi": 40, "terraced": 60, "flat": 300, "other": 0}}
    london = {**area, "residents": 8000, "with_children": 140, "tenure": {"owned": 200, "shared": 4, "social": 96, "private": 100, "free": 0}}
    census = {"census_day": "2021-03-21", "source": "https://www.nomisweb.co.uk/", "london": london, "boroughs": {"Wandsworth": area}}
    files = pages.page_files(payload, RENTS, SITE, census=census)
    page = files["school/borough/wandsworth/index.html"]
    assert "<span>Residents</span><b>1,000</b>" in page
    tiles = page[page.index('<ul class="glance people">'):page.index('<ul class="legend"')]
    assert tiles.count('<i class="badge"><svg class="icon"') == 4 and len(set(re.findall(r"<svg.*?</svg>", tiles))) == 4  # one each, all different
    assert "<span>Aged under 15</span><b>20%</b>" in page
    assert "<span>Households with children</span><b>25%</b><small>London: 35%</small>" in page
    assert "<span>Homes owned</span><b>25%</b><small>London: 50%</small>" in page
    assert '<i style="width:100.0%"></i><u style="left:50.0%"></u></span><b>50% <small>London 25%</small></b>' in page  # private renting
    assert "Shared ownership" in page and "Lived in rent free" not in page and "Detached house" not in page  # nothing in either
    assert 'href="#census"' in page and 'id="census"' in page and "COVID-19" in page and "21 March 2021" in page
    assert 'id="census"' not in files["school/borough/camden/index.html"]  # no figures for it here


def test_the_committed_census_figures_make_a_card_for_every_borough(payload):
    page = pages.page_files(payload, RENTS, SITE, census=CENSUS)["school/borough/camden/index.html"]
    assert "<span>Residents</span><b>210,135</b>" in page and "Flat or maisonette" in page


def test_without_outlines_there_are_no_maps(payload):
    files = pages.page_files(payload, RENTS, SITE)
    assert not [f for f in files if f.endswith(".svg")]
    assert "locator" not in files["school/100007/index.html"]


def test_the_description_is_a_sentence_or_two(payload):
    graveney = next(s for s in payload["schools"] if s["urn"] == 100007)
    assert pages.description(graveney) == (
        "Secondary school in Wandsworth, ages 4–11. Attainment 8 of 61.6 (2026). 2.2 first choices per Year 7 place."
    )


def test_every_page_offers_a_way_to_donate(payload):
    for path, body in pages.page_files(payload, RENTS, SITE).items():
        if path.endswith(".html"):
            assert f'href="{pages.DONATE_URL}"' in body, path


def test_relative_links_all_lead_somewhere(payload):
    check_links(pages.page_files(payload, RENTS, SITE))


def check_links(files):
    committed = {"", "map/index.html", "favicon.svg", "school.css", "counter.js"}
    for path, body in files.items():
        if not path.endswith(".html"):
            continue
        folder = path.split("/")[:-1]
        for target in re.findall(r'(?:href|src)="(?!https?:)([^"]*)"', body):
            if target.startswith("#"):
                assert f'id="{target[1:]}"' in body, f"{path} jumps to {target}"
                continue
            parts = list(folder)
            for part in target.split("#")[0].split("/"):
                if part == "..":
                    parts.pop()
                elif part:
                    parts.append(part)
            found = "/".join(parts)
            if target.split("#")[0].endswith("/") and found:
                found += "/index.html"
            assert found in files or found in committed, f"{path} links to {target}"


def test_text_from_the_data_is_escaped_and_odd_addresses_are_dropped(schools):
    schools[0]["name"] = 'A <script>alert("x")</script> & School'
    schools[0]["website"] = "javascript:alert(1)"
    page = pages.page_files(payload_for(schools), RENTS, SITE)[f"school/{schools[0]['urn']}/index.html"]
    assert "<script>" not in page and "&lt;script&gt;" in page
    assert page.count("<script") == 1  # only the site's own counter
    assert "javascript:" not in page


def test_without_rents_or_a_location_the_page_still_stands(schools):
    schools[0]["lat"] = schools[0]["lng"] = None
    page = pages.page_files(payload_for(schools), {"state": "error"}, SITE)[f"school/{schools[0]['urn']}/index.html"]
    assert "Renting in the borough" not in page and "<h1>" in page


def test_the_pages_change_only_when_the_data_does(schools):
    first = pages.page_files(payload_for(schools), RENTS, SITE)
    later = pages.page_files(payload_for(schools, built_at="2026-12-08T05:23:00+00:00"), RENTS, SITE)
    assert first == later
    schools[0]["pupils"] = 401
    changed = pages.page_files(payload_for(schools), RENTS, SITE)
    assert changed["school/content.json"] != first["school/content.json"]


def test_writing_replaces_the_pages_of_the_last_build(tmp_path, schools):
    assert pages.write_pages(tmp_path, payload_for(schools), RENTS, SITE) == 7
    assert (tmp_path / "school" / "100001" / "index.html").is_file() and (tmp_path / "sitemap.xml").is_file()
    assert json.loads((tmp_path / "school" / "content.json").read_text())["pages"] == 7
    pages.write_pages(tmp_path, payload_for(schools[1:]), RENTS, SITE)
    assert not (tmp_path / "school" / "100001").exists()  # a school that closed does not linger
    assert not (tmp_path / "school.tmp").exists()


def reception_figures(schools, figures):
    made = payload_for(schools)
    for s in made["schools"]:
        if s["urn"] in figures:
            first, places = figures[s["urn"]]
            s["demand"] = [{"entry": "R", "year": 2026, "first_preferences": first, "places_offered": places, "all_preferences": first}]
    return made


def test_the_most_sought_after_primaries_are_ranked_for_london_and_each_borough(schools):
    files = pages.page_files(reception_figures(schools, {100001: (30, 60), 100006: (90, 30), 100003: (61, 60)}), RENTS, SITE)
    london = files["school/most-sought-after/index.html"]
    assert "<b>2</b><span>of 3 primary schools had more first choices than places" in london
    ranked = london[london.index('<ol class="rank">'):london.index("</ol>")]
    assert ranked.index("Belleville Primary School") < ranked.index("St Mary") < ranked.index("Hampstead Parochial")
    borough = files["school/borough/wandsworth/most-sought-after/index.html"]
    assert "90 for 30" in borough and "3.0×" in borough and "Hampstead" not in borough
    assert 'href="most-sought-after/"' in files["school/borough/wandsworth/index.html"]
    assert "school/borough/southwark/most-sought-after/index.html" not in files  # no figures there
    assert 'href="most-sought-after/"' not in files["school/borough/southwark/index.html"]
    assert f"{SITE}school/borough/wandsworth/most-sought-after/" in files["sitemap.xml"]
    check_links(files)


def test_without_figures_there_is_no_ranking(schools):
    files = pages.page_files(payload_for(schools), RENTS, SITE)
    assert not [f for f in files if "most-sought-after" in f]


def test_the_reception_page_gives_the_dates_and_each_borough_to_apply_to(schools):
    files = pages.page_files(payload_for(schools), RENTS, SITE)
    page = files["reception/index.html"]
    assert "born between 1 September 2022 and 31 August 2023" in page
    assert "15 January 2027" in page and "16 April 2027" in page
    assert 'href="https://www.gov.uk/apply-for-primary-school-place/wandsworth"' in page
    assert 'href="../school/borough/wandsworth/"' in page
    assert f"<loc>{SITE}reception/</loc>" in files["sitemap.xml"]
    assert 'href="../../reception/"' in files["school/100007/index.html"]
