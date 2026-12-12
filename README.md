<p align="center">
  <img src="web/favicon.svg" alt="Schoolside logo" width="88" height="88">
</p>

<h1 align="center">Schoolside</h1>

<p align="center"><em>The right school, right up your street.</em></p>

<p align="center">
  <a href="https://schoolside.co.uk/"><img alt="Live site" src="https://img.shields.io/badge/live%20site-schoolside.co.uk-1f3a5f"></a>
  <a href="https://github.com/JGalego/schoolside/actions/workflows/deploy.yml"><img alt="Deploy" src="https://github.com/JGalego/schoolside/actions/workflows/deploy.yml/badge.svg"></a>
  <img alt="Build: Python 3.11+" src="https://img.shields.io/badge/build-Python%203.11%2B-3776AB?logo=python&amp;logoColor=white">
  <img alt="Front end: vanilla JS and Leaflet" src="https://img.shields.io/badge/front%20end-vanilla%20JS%20%2B%20Leaflet-1f3a5f?logo=leaflet&amp;logoColor=white">
  <img alt="Data: Open Government Licence v3.0" src="https://img.shields.io/badge/data-Open%20Government%20Licence%20v3.0-1f3a5f">
  <a href="https://ko-fi.com/jgalego"><img alt="Support on Ko-fi" src="https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=kofi&amp;logoColor=white"></a>
</p>

<p align="center">
  <a href="https://schoolside.co.uk/"><img src="docs/demo.gif" alt="Searching for a school, adding four more from a pasted list, showing every London school coloured by Ofsted outcome, opening a school's inspection grades and admissions, then looking at sold prices, bedroom and price filters, borough rents and sharing the list" width="800"></a>
  <br>
  <sub>Search, add schools in bulk, see the Ofsted levels, drill into a school, look at homes nearby, share the list.</sub>
</p>

Schoolside is a static web app for house-hunting around London schools. [Open the map](https://schoolside.co.uk/map/), [try it with an example list](https://schoolside.co.uk/map/#example) or [browse schools by borough](https://schoolside.co.uk/school/).

- **Find schools.** Search the DfE register by name or acronym, paste a list or import DfE profile links. Or explore: search a street or postcode, or right-click the map, to see the schools near it, and filter them by phase, Ofsted outcome, funding, faith, sex or distance. With home and work pinned, it lists the schools nearest to each, and to both. Optional layers show borough boundaries, rents and the Tube network, over a street map or satellite imagery.
- **Compare schools.** See Ofsted inspection history, admissions rules, first preferences and offers, and exam results against the London median and previous years. Link out to GOV.UK application pages or compare up to six eligible secondary schools on the DfE site.
- **Check housing and commutes.** Map nearby sold prices by postcode, see ONS rents for the borough, or open filtered property searches on Rightmove, Zoopla and OnTheMarket. Use TfL journey times to rank schools by the trip from home to work via school. Every school, and any spot on the map, links to Google Maps and Street View.
- **Keep a shortlist.** Reorder schools, add private notes, see changes since your last visit, share the list or export it to CSV. Print the comparison table or save a shortlist or single-school report as a PDF. The shortlist report includes your notes but omits your home, work and commutes unless you opt in.

On a phone the map fills the screen, the list sits in a sheet that you pull up or down, and pins that would cover one another are nudged apart. The pages and the map turn dark when your system does; printouts stay white.

[Applying for Reception](https://schoolside.co.uk/reception/) and [the most sought-after primary schools](https://schoolside.co.uk/school/most-sought-after/), for London and each borough, are built from the same data; the Reception dates are set each summer in [`pages.py`](src/home_school/pages.py) and on the front page. School and borough pages work without JavaScript. Borough pages compare local 2021 Census figures for age, households and housing with London as a whole. Legacy school and shortlist links still redirect to the map. The app's **Feedback** form opens a GitHub issue; anonymous submissions require the [relay](worker/README.md).

## API

Base URL: `https://schoolside.co.uk/api/v1/`. The API serves static JSON over `GET` with no key required. Browser requests from other sites are allowed.

| Path | Response |
| --- | --- |
| [`index.json`](https://schoolside.co.uk/api/v1/index.json) | Source dates, paths, borough slugs and school counts, licence and attribution |
| [`schools.json`](https://schoolside.co.uk/api/v1/schools.json) | `{"schools": [...]}`: school summaries with a `path` to each full record |
| [`schools/{urn}.json`](https://schoolside.co.uk/api/v1/schools/100049.json) | School details, Ofsted inspections, admissions, `demand`, `results` and links |
| [`boroughs/{slug}.json`](https://schoolside.co.uk/api/v1/boroughs/camden.json) | `name`, `slug` and `schools` for one borough |
| [`rents.json`](https://schoolside.co.uk/api/v1/rents.json) | ONS average rents for London and its boroughs, or `state: "error"` with a `message` |

```sh
# One school's latest Ofsted headline
curl -s https://schoolside.co.uk/api/v1/schools/100049.json | jq .ofsted.headline

# Secondary schools in Camden
curl -s https://schoolside.co.uk/api/v1/boroughs/camden.json \
  | jq -r '.schools[] | select(.phase_group == "Secondary") | .name'
```

- Filter on the client; query parameters do not filter results. Missing paths return an HTML 404.
- Builds run weekly and on app changes. Responses carry an `ETag`, so checking for a newer copy is cheap. In `index.json`, `built_at` identifies the deployed build and `content_hash` tracks API content changes.
- `v1` fields may be added but not renamed or removed. Closed schools drop out of the API. Internal files in `web/data/` have no stability guarantee.
- Reuse under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/); include `attribution` from `index.json`.

For language models, [`llms.txt`](https://schoolside.co.uk/llms.txt) describes the site and this API, and [`llms-full.txt`](https://schoolside.co.uk/llms-full.txt) adds a one-line summary of every school, borough by borough. The build writes both from the same data ([`llms.py`](src/home_school/llms.py)).

## How it works

- `src/home_school/` (Python) downloads and joins DfE, Ofsted and ONS data. The build writes `web/data/`, `web/api/v1/`, school and borough pages, and the sitemap.
- `web/` is a static site: the front page is at `/`, the app at `/map/`. Search, shortlists and comparisons run in the browser with vanilla JavaScript and Leaflet, without a bundler. Sold prices are fetched on demand from HM Land Registry's SPARQL endpoint using nearby postcodes from postcodes.io.
- [`worker/`](worker/README.md) is an optional Cloudflare Worker for anonymous feedback and, when configured with a key, TfL journey requests.

## Run it locally

Requirements: [`just`](https://github.com/casey/just), [`uv`](https://docs.astral.sh/uv/) and, for the tests, Node 20 or later.

```sh
just run
```

Open <http://127.0.0.1:8642/map/>. If generated data is missing, `just run` builds it; a cold build downloads about 500 MB. Downloads are cached in `data/` and reused for a week by default.

| Recipe | Purpose |
| --- | --- |
| `just build` | Build site data, API and school and borough pages |
| `just refresh` | Rebuild without reusing cached downloads |
| `just pages` | Regenerate school and borough pages and the sitemap |
| `just preview` | Regenerate `web/preview.png` for link previews |
| `just test` | Run the Python and JavaScript tests |
| `just smoke` | Run browser smoke tests with external services mocked |
| `just freshness` | Check that the live site's data are current |
| `just boroughs`, `just census`, `just tube` | Rebuild borough boundaries, Census figures or the Tube layer |
| `just demo` | Re-record `docs/demo.gif` and the untracked `docs/demo.mp4`; requires ffmpeg, Chrome and internet access |
| `just export-shortlist` | Print the old server's shortlist for importing into the app |
| `just clean-cache` | Remove cached downloads and generated data and pages |

`just preview` and `just smoke` need Chrome or Playwright Chromium (`uv run --with playwright playwright install chromium`). Refresh the browser after editing `web/`; rerun `just build` after editing Python build code.

Configuration: `HOST` (default `127.0.0.1`), `PORT` (`8642`), `HOME_SCHOOL_DATA_DIR` (`./data`), `HOME_SCHOOL_WEB_DIR` (`./web`) and `HOME_SCHOOL_REFRESH_DAYS` (`7`).

## Publish on Cloudflare

The site is a Cloudflare Worker with no code of its own: [`wrangler.jsonc`](wrangler.jsonc) serves the built `web/` folder at `schoolside.co.uk`, and [`web/_headers`](web/_headers) lets any site fetch the API. A working copy is kept at `https://schoolside.jgalego.workers.dev`, out of search results.

[The deploy workflow](.github/workflows/deploy.yml) tests and builds on pushes to `main` and every Monday. Pushes limited to Markdown and `docs/` are ignored. After the smoke test, [`scripts/site_changed.py`](scripts/site_changed.py) skips deployment if the build matches the live site, ignoring build timestamps and comparing the API by content hash. An unreachable site or a manual run deploys after the checks pass. After every run, [`scripts/check_freshness.py`](scripts/check_freshness.py) reads the live API index and fails the run if a source is older than its publishing calendar allows, a figure is missing or the build recorded a warning. The workflow needs two repository secrets: `CLOUDFLARE_API_TOKEN` (from the "Edit Cloudflare Workers" token template, with the site's zone) and `CLOUDFLARE_ACCOUNT_ID`.

The build uses `SITE_URL` from the workflow for the generated pages, sitemap and link previews. For a fork, change it, the Worker's name and route in `wrangler.jsonc`, and the canonical and Open Graph URLs in [`web/index.html`](web/index.html) and [`web/map/index.html`](web/map/index.html). Submit the deployed `sitemap.xml` in [Google Search Console](https://search.google.com/search-console) to help search engines find school pages.

**Visit counting.** `COUNTER` in [`web/counter.js`](web/counter.js) is this site's [GoatCounter](https://www.goatcounter.com) endpoint: a fork should put its own there, or empty it to count nothing. It sends the page path and referring site via a pixel, without query strings, fragments, cookies, browser storage or a third-party script. Local, automated, Do Not Track and Global Privacy Control visits are excluded.

## Your list lives in your browser

No account is needed. Your shortlist, its order, notes and last-visit snapshots are stored in `localStorage` for that browser and site address.

**Share** copies a link such as `https://schoolside.co.uk/map/#schools=100006,137005`. The fragment contains only the school URNs in order. Recipients choose whether to add the schools to their list. Links copied locally point to the published site. To move a list between browsers, use **Copy my list** and paste the result into the other browser's list box.

Home and work pins are stored in your browser and excluded from share links. Journey planning sends their locations to TfL; place search sends your query to Photon or postcodes.io.

## Data sources

| Data | Source |
| --- | --- |
| Schools, addresses, locations | DfE [Get Information about Schools](https://get-information-schools.service.gov.uk/) daily extract |
| Inspection outcomes | Ofsted [monthly management information](https://www.gov.uk/government/statistical-data-sets/monthly-management-information-ofsteds-school-inspections-outcomes), latest inspections file |
| Applications and offers | DfE [Primary and secondary school applications and offers](https://explore-education-statistics.service.gov.uk/find-statistics/primary-and-secondary-school-applications-and-offers), annual school-level release |
| Exam results | DfE [Key stage 2 attainment](https://explore-education-statistics.service.gov.uk/find-statistics/key-stage-2-attainment) and [Key stage 4 performance](https://explore-education-statistics.service.gov.uk/find-statistics/key-stage-4-performance), latest releases with school-level data |
| School profiles and comparisons (links only) | DfE [Find and compare school and college profiles](https://find-compare-schools-colleges.service.gov.uk/) |
| Sold prices | HM Land Registry [Price Paid Data](https://landregistry.data.gov.uk/app/ppd) |
| Borough rents | ONS [Price Index of Private Rents](https://www.ons.gov.uk/economy/inflationandpriceindices/datasets/priceindexofprivaterentsukmonthlypricestatistics), monthly release |
| Borough population and housing | ONS [Census 2021](https://www.nomisweb.co.uk/sources/census_2021_bulk) via Nomis: age (TS007A), households (TS003), tenure (TS054) and dwelling type (TS044) |
| Borough boundaries | ONS Open Geography Portal, Local Authority Districts (May 2025, generalised to 20 m) |
| Tube stations, lines and live journeys | TfL [Unified API](https://tfl.gov.uk/info-for/open-data-users/) |
| Admissions links | GOV.UK applications for [primary](https://www.gov.uk/apply-for-primary-school-place) and [secondary](https://www.gov.uk/apply-for-secondary-school-place) places, by council |
| Place search | [Photon](https://photon.komoot.io), using OpenStreetMap data |
| Postcode coordinates | [postcodes.io](https://postcodes.io) (ONS Postcode Directory) |
| Map tiles | © OpenStreetMap contributors |

### Data limits

- **Admissions:** Application and offer figures cover Reception or Year 7 at state schools on national offer day. They measure demand, not a child's chances. Schoolside links to council application pages instead of mapping catchments: there is no national catchment dataset, and distance cut-offs can change each year.
- **Inspections:** Ofsted report cards have no overall grade. Pins use the lowest area grade on report cards and overall effectiveness for older inspections. Most London independent schools are inspected by ISI; the app links to the relevant inspectorate.
- **Results:** Figures cover mainstream state schools and can vary sharply in small cohorts. The London median uses the schools shown in Schoolside. GCSE figures may be provisional; the latest Progress 8 may date to 2024 because DfE did not publish it for pupils who missed primary tests during the pandemic.
- **DfE profiles:** Independent schools, nurseries, pupil referral units and alternative provision have no profile link. The DfE comparison covers secondary-age schools only.
- **Housing:** Property links open live portal searches; Schoolside does not copy listings. Sold prices are grouped by postcode, and medians exclude non-market transfers. Rent figures are borough averages, not asking rents near the school. ONS has no separate figures for the City of London.
- **Transport:** The Tube layer connects stations with straight lines and omits trams and National Rail. Journeys are timetable estimates at an adult walking pace and do not account for disruption or school holidays. Ranking a long list may pause to stay within TfL's rate limit.

### Attribution

Contains public sector information licensed under the Open Government Licence v3.0. Contains HM Land Registry data © Crown copyright and database right. Contains OS data © Crown copyright and database right. Powered by TfL Open Data; contains OS data © Crown copyright and database rights 2016 and Geomni UK Map data © and database rights 2019.

TfL data is used under [TfL's Transport Data Service terms](https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service), based on the Open Government Licence 2.0: credit it as above, keep within 500 requests a minute and follow its [branding guidelines](https://tfl.gov.uk/info-for/open-data-users/design-and-branding/). Schoolside keeps TfL's line colours as they are and uses no TfL logo, roundel or typeface. TfL also asks users of its API to register for a key, so the site sends journey requests through a small Worker that adds its own: if you run your own copy, [set up yours](worker/README.md#journeys-with-a-tfl-key).

Links to other services carry Schoolside's own icons. Their logos are not used: the Open Government Licence [excludes departmental logos](https://www.nationalarchives.gov.uk/information-management/re-using-public-sector-information/uk-government-licensing-framework/open-government-licence/exceptions-to-ogl/), and the others have not licensed theirs.

## Licence

The code is under the [MIT License](LICENSE). It does not cover the data the site shows (see [Attribution](#attribution)) or the map tiles: those stay under their owners' terms.
