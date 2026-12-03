"""Settings and the URLs of the open data sources the app uses."""

from __future__ import annotations

import os
from pathlib import Path

# Downloaded source files and their trimmed caches live here (the justfile runs from the repo root).
DATA_DIR = Path(os.environ.get("HOME_SCHOOL_DATA_DIR", Path.cwd() / "data")).resolve()

# The static site: committed front end in `web/`, with the generated data files in `web/data/`.
WEB_DIR = Path(os.environ.get("HOME_SCHOOL_WEB_DIR", Path.cwd() / "web")).resolve()

# Cached datasets older than this are downloaded again when the site is built.
REFRESH_AFTER_DAYS = int(os.environ.get("HOME_SCHOOL_REFRESH_DAYS", "7"))

# Where the site is published: the school pages, the sitemap and link previews need full
# addresses. The Pages workflow passes its own, so a fork gets its own too.
SITE_URL = (os.environ.get("HOME_SCHOOL_SITE_URL") or "https://jgalego.github.io/schoolside/").rstrip("/") + "/"

USER_AGENT = "home-school/0.1 (personal London school and housing research tool)"

# DfE "Get Information about Schools" daily extract of every establishment in England.
GIAS_PAGE = "https://get-information-schools.service.gov.uk/"
GIAS_URL = "https://ea-edubase-api-prod.azurewebsites.net/edubase/downloads/public/edubasealldata{date}.csv"
GIAS_SCHOOL_URL = "https://get-information-schools.service.gov.uk/Establishments/Establishment/Details/{urn}"

# Ofsted's monthly management information: latest inspection outcome per state-funded school.
OFSTED_DATASET_API = (
    "https://www.gov.uk/api/content/government/statistical-data-sets/"
    "monthly-management-information-ofsteds-school-inspections-outcomes"
)
OFSTED_DATASET_PAGE = (
    "https://www.gov.uk/government/statistical-data-sets/"
    "monthly-management-information-ofsteds-school-inspections-outcomes"
)
OFSTED_STATE_REPORT_URL = "https://reports.ofsted.gov.uk/provider/21/{urn}"
OFSTED_SEARCH_URL = "https://reports.ofsted.gov.uk/search?q={urn}"
PERFORMANCE_URL = "https://www.compare-school-performance.service.gov.uk/school/{urn}"

# DfE's newer "Find and compare school and college profiles" service (beta). A school's page
# redirects from just its URN. The service has no page for these types (checked December 2026
# by requesting a sample of London URNs of every type).
PROFILE_URL = "https://find-compare-schools-colleges.service.gov.uk/school/{urn}"
NO_PROFILE_TYPES = frozenset({
    "Other independent school",
    "Other independent special school",
    "Local authority nursery school",
    "Pupil referral unit",
    "Free schools alternative provision",
    "Academy alternative provision converter",
    "Academy alternative provision sponsor led",
})

# DfE's "Primary and secondary school applications and offers": preferences and offers per school.
# This address redirects to the latest release, whose "explore" page lists the files.
DEMAND_PAGE = (
    "https://explore-education-statistics.service.gov.uk/find-statistics/"
    "primary-and-secondary-school-applications-and-offers"
)

# DfE's exam results: end-of-primary tests (key stage 2) and GCSEs (key stage 4). Each address
# redirects to the publication's latest release; a release's "explore" page lists its data
# sets, and a data set's CSV is at DATA_SET_CSV_URL.
EES = "https://explore-education-statistics.service.gov.uk"
KS2_PAGE = f"{EES}/find-statistics/key-stage-2-attainment"
KS4_PAGE = f"{EES}/find-statistics/key-stage-4-performance"
DATA_SET_CSV_URL = EES + "/data-catalogue/data-set/{id}/csv"

# ONS Price Index of Private Rents: average monthly rent by London borough (open data, OGL v3.0).
ONS_BASE = "https://www.ons.gov.uk"
PIPR_LANDING = "/economy/inflationandpriceindices/datasets/priceindexofprivaterentsukmonthlypricestatistics"

# GOV.UK's "apply for a school place" pages: one per council, each linking to the council's own service.
GOVUK_APPLY_URL = "https://www.gov.uk/apply-for-{stage}-school-place/{slug}"
