import io
import json
import sys
import zipfile
from pathlib import Path

from home_school.config import WEB_DIR

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build_census  # noqa: E402


def archive(table, ltla, rgn):
    """A zip as Nomis serves it: a CSV for each level, one row for each (name, code, columns)."""
    held = io.BytesIO()
    with zipfile.ZipFile(held, "w") as zf:
        for level, found in (("ltla", ltla), ("rgn", rgn)):
            names = list(found[0][2])
            lines = [",".join(f'"{n}"' for n in ["date", "geography", "geography code", *names])]
            lines += [",".join(f'"{v}"' for v in ["2021", name, code, *(values[n] for n in names)]) for name, code, values in found]
            zf.writestr(f"census2021-{table}-{level}.csv", "\n".join(lines) + "\n")
    return held.getvalue()


def table(name, columns, suffix=""):
    values = {c + suffix: n for c, n in columns.items()}
    return archive(name, [("Camden", "E09000007", values), ("Bolton", "E08000001", values)], [("London", "E12000007", values), ("North East", "E12000001", values)])


def test_the_bulk_tables_become_one_file_for_london_and_its_boroughs():
    ages = {c: 1 for group in build_census.AGES.values() for c in group}
    households = {"Household composition: Total": 100, **{c: 5 for c in build_census.WITH_CHILDREN}}
    tenure = {c: 2 for group in build_census.TENURE.values() for c in group}
    homes = {c: 3 for group in build_census.HOMES.values() for c in group}
    made = build_census.census({
        "ts007a": table("ts007a", {"Age: Total": len(ages), **ages}),
        "ts003": table("ts003", households, "; measures: Value"),
        "ts054": table("ts054", tenure),
        "ts044": table("ts044", homes),
    })
    assert list(made["boroughs"]) == ["Camden"]  # no other region's districts
    camden = made["boroughs"]["Camden"]
    assert camden == made["london"]
    assert camden["residents"] == sum(camden["ages"].values()) == 18
    assert camden["households"] == 100 and camden["with_children"] == 20
    assert camden["tenure"]["private"] == 2 and camden["homes"]["flat"] == 12


def test_the_committed_figures_cover_every_borough_and_add_up():
    made = json.loads((WEB_DIR / "census.json").read_text(encoding="utf-8"))
    outlines = json.loads((WEB_DIR / "boroughs.geojson").read_text(encoding="utf-8"))
    assert set(made["boroughs"]) == {f["properties"]["name"] for f in outlines["features"]}
    for name, area in [("London", made["london"]), *made["boroughs"].items()]:
        assert sum(area["ages"].values()) == area["residents"], name
        assert 0 < area["with_children"] < area["households"], name
        for group in ("tenure", "homes"):  # the ONS adjusts small counts, so tables differ by a few households
            assert abs(sum(area[group].values()) - area["households"]) <= 30, (name, group)
    assert abs(sum(a["residents"] for a in made["boroughs"].values()) - made["london"]["residents"]) <= 100
