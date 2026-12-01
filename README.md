# Schoolside

A small local web app for house-hunting around London schools:

1. **Add schools** by searching, or paste a whole list. Names are matched against the DfE school register, so it copes with partial names, typos and acronyms ("JAGS"). Lines that could mean several schools come back as a short list to choose from.
2. **See them on a map**: numbered pins coloured by Ofsted outcome (or by phase), with an optional layer of every London school.
3. **Read their Ofsted data**: the latest report card grades (November 2025 framework), the last graded inspection under the previous framework, ungraded inspections, safeguarding and any category of concern.
4. **Look at homes nearby**: switch between **Buy** and **Rent**, then one click opens Rightmove, Zoopla or OnTheMarket listings around the school with your radius, bedroom and price (or monthly rent) filters. When buying, recent sold prices from HM Land Registry are mapped and listed in the app. When renting, the school's borough shows ONS average rents by number of bedrooms and property type (with year-on-year change and your budget), and the map shades every borough by its average rent.
5. **Admissions**: who sets a school's admission rules (the council, or the school or trust), whether it is selective, faith-based or single-sex, and links to GOV.UK's application page for the school's council.
6. **London boroughs**: an optional map layer with borough boundaries and names. Click a borough for its school counts and admissions links, or to filter your list to it.

## Run it

Requirements: [`just`](https://github.com/casey/just) and [`uv`](https://docs.astral.sh/uv/). `uv` installs Python dependencies on first run.

```sh
just run
```

Then open <http://127.0.0.1:8642>. Set `PORT=...` to use another port.

The first start downloads the DfE school register (~65 MB, about a minute) and Ofsted's latest monthly outcomes (~16 MB), plus ONS's rent figures (~19 MB, about 20 seconds to read). The page shows progress while this happens. Both are reduced to the ~3,100 open London schools and cached in `data/`, and are refreshed in the background once they are more than 7 days old.

| Recipe | What it does |
| --- | --- |
| `just run` | Serve the app |
| `just dev` | Serve with auto-reload |
| `just refresh` | Re-download the school register, Ofsted data and borough rents now |
| `just boroughs` | Rebuild the borough boundaries file (only needed if ONS changes the boundaries) |
| `just test` | Run the tests |
| `just clean-cache` | Delete cached datasets (your school list is kept) |

## Data sources

All of these are free and open, and none need an API key.

| What | Source |
| --- | --- |
| Schools, addresses, locations | DfE [Get Information about Schools](https://get-information-schools.service.gov.uk/) daily extract |
| Inspection outcomes | Ofsted [monthly management information](https://www.gov.uk/government/statistical-data-sets/monthly-management-information-ofsteds-school-inspections-outcomes) (state-funded schools; the newest "latest inspections" file is found through the GOV.UK content API) |
| Sold prices | HM Land Registry [Price Paid Data](https://landregistry.data.gov.uk/app/ppd) |
| Average rents by borough | ONS [Price Index of Private Rents](https://www.ons.gov.uk/economy/inflationandpriceindices/datasets/priceindexofprivaterentsukmonthlypricestatistics) (monthly; the newest release is found through ONS's JSON view of the dataset page) |
| Borough boundaries | ONS Open Geography Portal, Local Authority Districts (May 2025, generalised to 20 m), committed as `static/boroughs.geojson` |
| Admissions links | GOV.UK "apply for a [primary](https://www.gov.uk/apply-for-primary-school-place) / [secondary](https://www.gov.uk/apply-for-secondary-school-place) school place" pages, one per council |
| Postcode coordinates | [postcodes.io](https://postcodes.io) (ONS Postcode Directory) |
| Map tiles | © OpenStreetMap contributors |

Notes:

- **Independent schools** are not in Ofsted's state-funded file. Most London independents are inspected by ISI. The app says which inspectorate applies and links to it.
- **Report cards have no overall grade.** For report cards, the pin colour shows the school's weakest area; for older inspections it shows overall effectiveness. Detail views show every area.
- **There is no catchment map, on purpose.** England has no national catchment dataset, many London schools admit by distance (the cut-off changes every year), and councils publish zones in their own formats. A wrong boundary on a house-buying map is worse than none, so the app explains who sets each school's admissions and links to the council's application page instead.
- **Homes for sale and to rent are not copied into the app.** UK property portals have no public listings API and their terms forbid scraping. The portal buttons open each site's own live search, centred on the school's postcode. Sold prices are open data, so those are shown in the app (Buy mode only). There is no open dataset of individual lettings, so Rent mode shows ONS borough-wide averages (not asking prices near the school) and the portal links. The City of London has no ONS rent figures. Medians leave out non-market transfers (repossessions, transfers to companies, etc.).

Contains public sector information licensed under the Open Government Licence v3.0. Contains HM Land Registry data © Crown copyright and database right. Contains OS data © Crown copyright and database right.

## How it is built

- `src/home_school/app.py`: FastAPI routes; also serves the single-page front end.
- `datasets.py`: downloads, filters and caches the school register and Ofsted outcomes.
- `matching.py`: free-text school name matching (normalisation, token coverage, acronyms, borough/postcode hints).
- `ofsted.py`: turns Ofsted's management-information rows into a readable inspection history.
- `rents.py`: finds the latest ONS rents workbook, reads the London boroughs from it and caches them (`data/rents_london.json`). The app works without it.
- `admissions.py`: who the admission authority is, selective/faith/single-sex flags and GOV.UK application links.
- `scripts/build_boroughs.py`: builds `static/boroughs.geojson` (boundaries and label points) from ONS.
- `homes.py`: finds the postcode districts around a school, fetches Land Registry sales, geocodes them and keeps those within the radius.
- `store.py`: SQLite (`data/app.db`) for your school list and lookup caches.
- `static/`: vanilla JS + [Leaflet](https://leafletjs.com/); no build step.

Changes to `static/` (HTML, JS, CSS) show up on a browser refresh, even under `just run`. Changes to the Python code need a restart, or use `just dev`, which restarts on every save.

Configuration (environment variables): `PORT`, `HOST`, `HOME_SCHOOL_DATA_DIR` (default `./data`), `HOME_SCHOOL_REFRESH_DAYS` (default 7).
