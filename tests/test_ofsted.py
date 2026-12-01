from datetime import date

from home_school.ofsted import (
    compact_row,
    parse_title_date,
    pick_latest_attachment,
    summarise,
    ungraded_level,
)

REPORT_CARD_ROW = {
    "URN": "100001",
    "Inspection type": "S5 Inspection",
    "Inspection start date": "14/04/2026",
    "Publication date": "19/05/2026",
    "Category of concern": "",
    "Safeguarding standards": "Met",
    "Inclusion": "Expected standard",
    "Curriculum and teaching": "Strong standard",
    "Achievement": "Needs attention",
    "Attendance and behaviour": "Expected standard",
    "Personal development and wellbeing": "Strong standard",
    "Early years (where applicable)": "Not applicable",
    "Post-16 provision (where applicable)": "NULL",
    "Leadership and governance": "Expected standard",
    "Latest OEIF overall effectiveness": "2",
    "Inspection start date of latest OEIF graded inspection": "01/02/2019",
    "Latest OEIF quality of education": "2",
    "Latest OEIF safeguarding is effective?": "Yes",
}


def test_report_card_is_headline_and_coloured_by_weakest_area():
    s = summarise(100001, compact_row(REPORT_CARD_ROW))
    assert s["available"]
    assert s["headline"] == "Report card: 2 Strong · 3 Expected · 1 Needs attention"
    assert s["level"] == 2
    assert s["headline_date"] == "2026-04-14"
    kinds = [i["kind"] for i in s["inspections"]]
    assert kinds == ["report_card", "graded"]  # newest first
    rc = s["inspections"][0]
    assert [a["name"] for a in rc["areas"]][0] == "Inclusion"
    assert "Early years" not in [a["name"] for a in rc["areas"]]
    assert rc["safeguarding_ok"] is True


def test_graded_inspection_with_later_ungraded_confirmation():
    row = {
        "Latest OEIF overall effectiveness": "1",
        "Inspection start date of latest OEIF graded inspection": "12/06/2019",
        "Latest OEIF quality of education": "1",
        "Latest OEIF early years provision (where applicable)": "9",
        "Ungraded inspection overall outcome": "School remains Outstanding",
        "Date of latest ungraded inspection": "05/03/2024",
    }
    s = summarise(5, row)
    assert s["headline"] == "Outstanding" and s["level"] == 5
    assert s["since"] == {"date": "2024-03-05", "outcome": "School remains Outstanding"}
    graded = next(i for i in s["inspections"] if i["kind"] == "graded")
    assert [a["name"] for a in graded["areas"]] == ["Quality of education"]


def test_not_judged_graded_inspection_uses_weakest_judgement():
    row = {
        "Latest OEIF overall effectiveness": "Not judged",
        "Inspection start date of latest OEIF graded inspection": "04/03/2025",
        "Latest OEIF quality of education": "3",
        "Latest OEIF behaviour and attitudes": "2",
    }
    s = summarise(6, row)
    assert s["level"] == 2
    assert s["level_basis"] == "weakest judgement"


def test_ungraded_only():
    s = summarise(7, {"Ungraded inspection overall outcome": "School remains Good (Improving) - S5 Next",
                      "Date of latest ungraded inspection": "01/10/2023"})
    assert s["level"] == 4
    assert s["since"] is None
    assert ungraded_level("Standards maintained") is None


def test_missing_school():
    s = summarise(8, None, "ISI")
    assert not s["available"] and "Independent Schools Inspectorate" in s["note"]


def test_concern_is_reported_from_lead_inspection():
    row = dict(REPORT_CARD_ROW, **{"Category of concern": "SM"})
    assert summarise(1, compact_row(row))["concern"] == "Special measures"


def test_pick_latest_attachment():
    atts = [
        {"title": "Management information - state-funded schools - latest inspections as at 30 Sep 2026",
         "url": "https://x/sep.csv"},
        {"title": "Management information - state-funded schools - latest inspections as at 31 October 2026",
         "url": "https://x/oct.csv"},
        {"title": "Management information - state-funded schools - as at 31 October 2026", "url": "https://x/oct.ods"},
        {"title": "Management information - schools - 31 May 2015", "url": "https://x/old.xlsx"},
    ]
    att, when = pick_latest_attachment(atts)
    assert att["url"] == "https://x/oct.csv"
    assert when == date(2026, 10, 31)
    assert parse_title_date("30 Sept 2026") == date(2026, 9, 30)
