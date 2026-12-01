"""Turn rows of Ofsted's management information into a readable inspection summary.

Ofsted's monthly file carries three kinds of outcome per school:

* report card inspections (from November 2025): a grade per evaluation area, no overall grade;
* the latest graded inspection under the previous framework (OEIF): overall effectiveness 1-4,
  except for inspections between September 2024 and November 2025, which had no overall grade;
* the latest ungraded inspection, which confirms or questions the previous grade.
"""

from __future__ import annotations

import re
from datetime import date, datetime

from .config import OFSTED_SEARCH_URL, OFSTED_STATE_REPORT_URL

# Report card grades, best first, with a 1-5 level used for colouring.
REPORT_CARD_LEVELS = {
    "Exceptional": 5,
    "Strong standard": 4,
    "Expected standard": 3,
    "Needs attention": 2,
    "Urgent improvement": 1,
}

REPORT_CARD_AREAS = [
    ("Inclusion", "Inclusion"),
    ("Curriculum and teaching", "Curriculum and teaching"),
    ("Achievement", "Achievement"),
    ("Attendance and behaviour", "Attendance and behaviour"),
    ("Personal development and wellbeing", "Personal development and well-being"),
    ("Early years (where applicable)", "Early years"),
    ("Post-16 provision (where applicable)", "Post-16 provision"),
    ("Leadership and governance", "Leadership and governance"),
]

OEIF_GRADES = {
    "1": ("Outstanding", 5),
    "2": ("Good", 4),
    "3": ("Requires improvement", 2),
    "4": ("Inadequate", 1),
}

OEIF_AREAS = [
    ("Latest OEIF quality of education", "Quality of education"),
    ("Latest OEIF behaviour and attitudes", "Behaviour and attitudes"),
    ("Latest OEIF personal development", "Personal development"),
    ("Latest OEIF effectiveness of leadership and management", "Leadership and management"),
    ("Latest OEIF early years provision (where applicable)", "Early years"),
    ("Latest OEIF sixth form provision (where applicable)", "Sixth form"),
]

CONCERNS = {
    "SM": "Special measures",
    "SWK": "Serious weaknesses",
    "RSI": "Requires significant improvement",
}

# Columns kept from the monthly file (everything else is dropped to keep the cache small).
KEEP_COLUMNS = (
    {"URN", "School name", "Ofsted phase", "Type of education", "Total number of pupils",
     "The income deprivation affecting children index (IDACI) quintile",
     "Inspection type", "Inspection start date", "Publication date", "Category of concern",
     "Safeguarding standards",
     "Inspection type of latest OEIF graded inspection",
     "Inspection start date of latest OEIF graded inspection",
     "Publication date of latest OEIF graded inspection", "Latest OEIF category of concern",
     "Latest OEIF overall effectiveness", "Latest OEIF safeguarding is effective?",
     "Date of latest ungraded inspection", "Ungraded inspection publication date",
     "Ungraded inspection overall outcome"}
    | {col for col, _ in REPORT_CARD_AREAS}
    | {col for col, _ in OEIF_AREAS}
)

_MISSING = {"", "NULL", "Not applicable", "0", "9"}


def compact_row(row: dict[str, str]) -> dict[str, str]:
    """Keep only the useful, non-empty columns of a monthly-file row."""
    return {k: v.strip() for k, v in row.items() if k in KEEP_COLUMNS and v and v.strip() not in ("NULL",)}


def _value(row: dict, key: str) -> str | None:
    v = (row.get(key) or "").strip()
    return None if v in _MISSING else v


def parse_uk_date(text: str | None) -> str | None:
    """'14/04/2026' -> '2026-04-14'."""
    if not text:
        return None
    try:
        return datetime.strptime(text.strip(), "%d/%m/%Y").date().isoformat()
    except ValueError:
        return None


def parse_title_date(text: str) -> date | None:
    """Parse '31 October 2026', '30 Sep 2026' or '30 Sept 2026'."""
    text = re.sub(r"\bSept\b", "Sep", text.strip(), flags=re.IGNORECASE)
    for fmt in ("%d %B %Y", "%d %b %Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def pick_latest_attachment(attachments: list[dict]) -> tuple[dict, date] | None:
    """Find the newest 'latest inspections as at <date>' CSV among the dataset's attachments."""
    best: tuple[dict, date] | None = None
    for att in attachments:
        title = att.get("title") or ""
        url = att.get("url") or ""
        m = re.search(r"latest inspections as at (.+)$", title, flags=re.IGNORECASE)
        if not m or not url.lower().endswith(".csv") or "state-funded" not in title.lower():
            continue
        when = parse_title_date(m.group(1))
        if when and (best is None or when > best[1]):
            best = (att, when)
    return best


def ungraded_level(outcome: str | None) -> int | None:
    """'School remains Good (Improving) - S5 Next' -> 4; outcomes without a grade -> None."""
    text = (outcome or "").lower()
    if "remains outstanding" in text:
        return 5
    if "remains good" in text:
        return 4
    return None


def _concern(row: dict, key: str) -> str | None:
    code = _value(row, key)
    return CONCERNS.get(code, code) if code else None


def report_url(urn: int, in_state_dataset: bool) -> str:
    return (OFSTED_STATE_REPORT_URL if in_state_dataset else OFSTED_SEARCH_URL).format(urn=urn)


def _grade_counts(areas: list[dict]) -> str:
    counts: dict[str, int] = {}
    for a in areas:
        counts[a["grade"]] = counts.get(a["grade"], 0) + 1
    short = {"Strong standard": "Strong", "Expected standard": "Expected"}
    ordered = sorted(counts.items(), key=lambda kv: -REPORT_CARD_LEVELS.get(kv[0], 0))
    return " · ".join(f"{n} {short.get(g, g)}" for g, n in ordered)


def summarise(urn: int, row: dict | None, inspectorate: str | None = None) -> dict:
    """Structured summary of a school's inspection history, newest first."""
    if not row:
        note = "Not in Ofsted's state-funded schools data."
        if inspectorate == "ISI":
            note = "Independent school inspected by the Independent Schools Inspectorate (ISI)."
        elif inspectorate == "Ofsted":
            note = "Independent school inspected by Ofsted; see the report link for its latest outcome."
        return {
            "available": False,
            "note": note,
            "inspectorate": inspectorate,
            "report_url": report_url(urn, False) if inspectorate != "ISI" else "https://www.isi.net/",
            "headline": None,
            "level": None,
            "inspections": [],
            "concern": None,
        }

    inspections: list[dict] = []

    # 1. Report card inspection (new framework).
    rc_areas = []
    for col, label in REPORT_CARD_AREAS:
        grade = _value(row, col)
        if grade in REPORT_CARD_LEVELS:
            rc_areas.append({"name": label, "grade": grade, "level": REPORT_CARD_LEVELS[grade]})
    if rc_areas:
        safeguarding = _value(row, "Safeguarding standards")
        inspections.append({
            "kind": "report_card",
            "title": "Report card inspection",
            "type": _value(row, "Inspection type"),
            "date": parse_uk_date(row.get("Inspection start date")),
            "published": parse_uk_date(row.get("Publication date")),
            "areas": rc_areas,
            "safeguarding": safeguarding,
            "safeguarding_ok": None if safeguarding is None else safeguarding == "Met",
            "summary": _grade_counts(rc_areas),
            "level": min(a["level"] for a in rc_areas),
            "concern": _concern(row, "Category of concern"),
        })

    # 2. Latest graded inspection under the previous framework.
    overall_raw = _value(row, "Latest OEIF overall effectiveness")
    oeif_date = parse_uk_date(row.get("Inspection start date of latest OEIF graded inspection"))
    if overall_raw or oeif_date:
        areas = []
        for col, label in OEIF_AREAS:
            g = _value(row, col)
            if g in OEIF_GRADES:
                name, level = OEIF_GRADES[g]
                areas.append({"name": label, "grade": name, "level": level})
        overall = OEIF_GRADES.get(overall_raw or "")
        safeguarding = _value(row, "Latest OEIF safeguarding is effective?")
        level = overall[1] if overall else (min(a["level"] for a in areas) if areas else None)
        inspections.append({
            "kind": "graded",
            "title": "Graded inspection",
            "type": _value(row, "Inspection type of latest OEIF graded inspection"),
            "date": oeif_date,
            "published": parse_uk_date(row.get("Publication date of latest OEIF graded inspection")),
            "overall": overall[0] if overall else None,
            "overall_note": None if overall else "No overall grade (Sept 2024 – Nov 2025 inspections)",
            "areas": areas,
            "safeguarding": {"Yes": "Effective", "No": "Not effective"}.get(safeguarding or "", safeguarding),
            "safeguarding_ok": None if safeguarding is None else safeguarding == "Yes",
            "summary": overall[0] if overall else "No overall grade",
            "level": level,
            "concern": _concern(row, "Latest OEIF category of concern"),
        })

    # 3. Latest ungraded inspection.
    ungraded = _value(row, "Ungraded inspection overall outcome")
    if ungraded:
        inspections.append({
            "kind": "ungraded",
            "title": "Ungraded inspection",
            "type": None,
            "date": parse_uk_date(row.get("Date of latest ungraded inspection")),
            "published": parse_uk_date(row.get("Ungraded inspection publication date")),
            "outcome": ungraded,
            "summary": ungraded,
            "level": None,
            "concern": None,
        })

    inspections.sort(key=lambda i: i["date"] or "", reverse=True)

    # Headline and colour come from the newest inspection that carries grades;
    # an ungraded inspection only confirms (or questions) the grade before it.
    graded = [i for i in inspections if i["kind"] != "ungraded" and i["level"] is not None]
    lead = graded[0] if graded else None
    ungraded_insp = next((i for i in inspections if i["kind"] == "ungraded"), None)
    headline = None
    level = None
    basis = None
    if lead:
        level = lead["level"]
        if lead["kind"] == "report_card":
            headline = "Report card: " + lead["summary"]
            basis = "weakest report card area"
        elif lead.get("overall"):
            headline = lead["overall"]
            basis = "overall effectiveness"
        else:
            headline = "Graded inspection, no overall grade"
            basis = "weakest judgement"
    elif ungraded_insp:
        # The graded inspection predates the 2019 framework and is not in the file.
        lead = ungraded_insp
        headline = ungraded_insp["outcome"]
        level = ungraded_level(ungraded_insp["outcome"])
        basis = "ungraded inspection outcome" if level else None

    # An ungraded inspection newer than the headline one says whether the grade still stands.
    since = None
    if ungraded_insp and lead is not ungraded_insp and (ungraded_insp["date"] or "") > (lead or {}).get("date", ""):
        since = {"date": ungraded_insp["date"], "outcome": ungraded_insp["outcome"]}

    return {
        "available": True,
        "note": None,
        "inspectorate": "Ofsted",
        "report_url": report_url(urn, True),
        "headline": headline,
        "headline_date": (lead or {}).get("date"),
        "level": level,
        "level_basis": basis,
        "since": since,
        "inspections": inspections,
        "concern": (lead or {}).get("concern"),
        "idaci_quintile": _value(row, "The income deprivation affecting children index (IDACI) quintile"),
    }
