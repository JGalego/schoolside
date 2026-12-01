"""Settings and the URLs of the open data sources the app uses."""

from __future__ import annotations

import os
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent
STATIC_DIR = PACKAGE_DIR / "static"

# Everything the app downloads or saves lives here (the justfile runs from the repo root).
DATA_DIR = Path(os.environ.get("HOME_SCHOOL_DATA_DIR", Path.cwd() / "data")).resolve()

# Cached datasets older than this are refreshed in the background on start-up.
REFRESH_AFTER_DAYS = int(os.environ.get("HOME_SCHOOL_REFRESH_DAYS", "7"))

# Land Registry results are cached this long per postcode district.
SALES_CACHE_SECONDS = 24 * 3600

USER_AGENT = "home-school/0.1 (personal London school and housing research tool)"

# DfE "Get Information about Schools" daily extract of every establishment in England.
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

POSTCODES_API = "https://api.postcodes.io"

# HM Land Registry Price Paid Data (open data, OGL v3.0).
PRICE_PAID_CSV = "https://landregistry.data.gov.uk/app/ppd/ppd_data.csv"

# ONS Price Index of Private Rents: average monthly rent by London borough (open data, OGL v3.0).
ONS_BASE = "https://www.ons.gov.uk"
PIPR_LANDING = "/economy/inflationandpriceindices/datasets/priceindexofprivaterentsukmonthlypricestatistics"

# GOV.UK's "apply for a school place" pages: one per council, each linking to the council's own service.
GOVUK_APPLY_URL = "https://www.gov.uk/apply-for-{stage}-school-place/{slug}"
