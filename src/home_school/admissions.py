"""Plain-language admissions guidance for a school: who sets the rules and where to apply.

There is no national catchment dataset, so this deliberately does not draw catchment
areas. It says who the admission authority is, flags selective, faith and single-sex
schools, and links to GOV.UK's apply page for the school's council.
"""

from __future__ import annotations

import re

from .config import GOVUK_APPLY_URL

# Schools whose admissions the council itself runs.
COUNCIL_TYPES = {"Community school", "Voluntary controlled school", "Local authority nursery school"}

STAGE_LABELS = {"primary": "Apply for a primary school place", "secondary": "Apply for a secondary school place"}


def council_slug(la: str) -> str:
    """GOV.UK's slug for a council, e.g. 'Barking and Dagenham' -> 'barking-and-dagenham'."""
    return re.sub(r"[^a-z0-9]+", "-", la.lower()).strip("-")


def _kind(school: dict) -> str:
    type_name = (school.get("type") or "")
    t = type_name.lower()
    group = school.get("type_group") or ""
    phase = school.get("phase_group") or ""
    if phase == "Special / AP" or "special" in t or "pupil referral" in t or "alternative provision" in t:
        return "special"
    if type_name == "City technology college":
        return "own"  # state-funded, though GIAS files it under independent schools
    if group == "Independent schools":
        return "independent"
    if group == "Colleges" or phase == "16 plus" or "16 to 19" in t or "16-19" in t:
        return "post16"
    if type_name in COUNCIL_TYPES:
        return "council"
    return "own"


def _stages(school: dict) -> list[str]:
    return {"Primary": ["primary"], "Secondary": ["secondary"], "All-through": ["primary", "secondary"]}.get(
        school.get("phase_group") or "", []
    )


SUMMARIES = {
    "council": "The council is the admission authority: it sets the oversubscription criteria and runs the application.",
    "own": (
        "The school's governing body or academy trust sets its own admission criteria. "
        "You still apply through your home council's application."
    ),
    "independent": "Independent schools run their own entry process and charge fees: apply directly to the school.",
    "special": "Places are normally arranged by the council through an education, health and care (EHC) plan, not the usual application.",
    "post16": "Sixth forms and colleges take applications directly: check the school or college's own entry requirements.",
}


def admissions_info(school: dict) -> dict:
    kind = _kind(school)
    la = school.get("la")
    points: list[str] = []

    if school.get("admissions") == "Selective":
        points.append("Selective: entry depends on a test or assessment.")
    religion = school.get("religion")
    if religion and religion not in ("Does not apply", "None", "Not applicable"):
        points.append(f"Faith school ({religion}): faith-based priority may apply, so check the admission policy.")
    gender = school.get("gender")
    if gender in ("Girls", "Boys"):
        points.append(f"{gender}-only{' (the sixth form may admit others)' if school.get('sixth_form') == 'Has a sixth form' else ''}.")
    if school.get("phase_group") == "Nursery":
        points.append("Nursery places are normally applied for directly with the school or council.")

    apply = []
    if kind in ("council", "own") and la:
        apply = [
            {"stage": stage, "label": STAGE_LABELS[stage], "url": GOVUK_APPLY_URL.format(stage=stage, slug=council_slug(la))}
            for stage in _stages(school)
        ]

    return {
        "kind": kind,
        "summary": SUMMARIES[kind],
        "points": points,
        "apply": apply,
        "council": la,
    }
