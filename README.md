<p align="center">
  <img src="web/favicon.svg" alt="Schoolside logo" width="88" height="88">
</p>

<h1 align="center">Schoolside</h1>

<p align="center"><em>The right school, right up your street.</em></p>

<p align="center">
  <a href="https://schoolside.co.uk/"><img alt="Live site" src="https://img.shields.io/badge/live%20site-schoolside.co.uk-1f3a5f"></a>
  <a href="https://github.com/JGalego/schoolside/actions/workflows/pages.yml"><img alt="Deploy to GitHub Pages" src="https://github.com/JGalego/schoolside/actions/workflows/pages.yml/badge.svg"></a>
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

A static web app for house-hunting around London schools. There is no server: it is plain files that GitHub Pages (or any static host) can serve.

The site's [front page](https://schoolside.co.uk/) says what it does; the [map](https://schoolside.co.uk/map/) is the app. Links made while the map was at the main address (shared lists, schools) still lead to it.

1. **Add schools** by searching, or paste a whole list. Names are matched against the DfE school register, so it copes with partial names, typos and acronyms ("JAGS"). Lines that could mean several schools come back as a short list to choose from. Your list is saved in your browser, and **Share** copies a link that lets anyone add the same schools to their own list.
2. **See them on a map**: numbered pins coloured by Ofsted outcome (or by phase; the switch is in the map's key). An independent school, which Ofsted usually does not grade, gets a white ring instead of a colour, and sold prices and rents are shaded in a single violet, light to dark, so they are not mistaken for grades. Everything else is optional and starts switched off: the **Layers** menu adds every London school, borough boundaries, borough rents and the Tube map, and the key lists only what is on show.
3. **Read their Ofsted data**: the latest report card grades (November 2025 framework), the last graded inspection under the previous framework, ungraded inspections, safeguarding and any category of concern.
4. **Look at homes nearby**: switch between **Buy** and **Rent**, then one click opens Rightmove, Zoopla or OnTheMarket listings around the school with your radius, bedroom and price (or monthly rent) filters. When buying, recent sold prices from HM Land Registry are mapped and listed in the app. A sale is only placed by its postcode, so each dot is one postcode, coloured by the median of what sold there, and the dots shrink as you zoom out. A small chart gives the median price of each property type, and its rows switch types on and off. When renting, the school's borough shows ONS average rents by number of bedrooms and property type (with year-on-year change and your budget), and one button (or the Layers menu) shades every borough on the map by its average rent.
5. **Admissions**: who sets a school's admission rules (the council, or the school or trust), whether it is selective, faith-based or single-sex, and links to GOV.UK's application page for the school's council. For state schools it also shows **how sought-after** the school was at the last round: how many families put it first, how many places it offered, and what share of those families got one, with the figure in brief on each school's card.
6. **DfE school profiles**: each school links to its page on [Find and compare school and college profiles](https://find-compare-schools-colleges.service.gov.uk/) (beta), and one click compares up to six of your secondary schools side by side there. Pasting a profile or comparison link into the list box adds those schools.
7. **London boroughs**: an optional map layer with borough boundaries and names. Click a borough for its school counts and admissions links, or to filter your list to it.
8. **Tube map**: an optional layer with the Underground, DLR, Elizabeth line and London Overground in their TfL colours. Hover or tap a station to see its lines.
9. **Commute**: pin your home and workplace (search by name, address or postcode, or click the map), and plan **home → school → work** on foot and by bus, Tube and other TfL rail (National Rail optional). You arrive at school by the time it starts and leave after the drop-off. Each half lists alternatives (best times, fewest changes, least walking, bus only, on foot) that you can switch between on the map, with the door-to-door time and how much going by the school adds. One button works out that time for every school on your list, writes it on each school's card and puts the quickest first.
10. **Find schools you have not heard of**: *Find schools on the map* turns every open school in London into a dot and narrows them down by phase, Ofsted outcome, funding (state or independent), faith, girls or boys, and distance from your home pin. With a home pinned it also lists the nearest matches. Click a dot or a name for the school's Ofsted outcome, how sought-after it is and how far it is, and add it to your list from there.
11. **Side by side**: one table of your whole list with each school's Ofsted outcome, exam results, first choices per place, distance from home, commute, the median price of homes sold nearby and the borough's average rent. Drag the rows (or use the arrows) into the order you would name them on the application; the list and the map's pins follow, and a line marks the six that one application takes. There is a private notes box for every school, also on the school's own page, and **Print** puts the table on paper (landscape) or into a PDF. *Spreadsheet* downloads the same table as a CSV file for Excel, Numbers or Google Sheets, with the figures as plain numbers and a few more columns (ages, faith, pupil numbers, each exam measure, places offered).
12. **Exam results**: for mainstream state schools, the share of pupils meeting the expected standard at the end of primary (with the higher standard and the reading and maths scores), or Attainment 8 and the share with grade 5 or above in English and maths at GCSE (with the latest Progress 8). Each sits beside London's middle school and the two years before, in a *Results* section of the school's page and a column of the side-by-side table.
13. **A report to print or save as a PDF**: *Report* (above your list) puts everything about your schools into one document: a map with a numbered dot for each school, the side-by-side table, a page for each school (inspection grades, exam results, admissions and how sought-after it was, homes sold nearby and the borough's rents, your notes) and a last page with the sources and what to keep in mind when reading them. It looks up the sold prices it does not have yet and shows how far it has got. Your home, your work and the commutes are left out unless you tick the box, so the report is safe to pass on. The map is drawn from the borough outlines, with no map tiles, so it prints crisply. *Print* on a school's own page makes the same thing for that school alone, on one sheet to take to an open day.
14. **New since your last visit**: when the data behind a school on your list has changed since you last opened the app (a new inspection, this year's exam results, new application figures, a new name), a note at the top says what is new and what it was before. *Got it* puts it away until the next change.
15. **A page for every school**: the build also writes a page for each school and each borough ([London schools by borough](https://schoolside.co.uk/school/)): the main figures up top, a small map of London showing where the school is, results and applications charted against London's middle school and earlier years, borough rents, nearby schools and a button that opens the school in the app. A borough's page also says who lived there at the 2021 Census (residents by age, households with children) and in what homes (owned or rented, flat or house), each beside London as a whole. They read without JavaScript, preview properly when a link is shared, and are listed in [`sitemap.xml`](https://schoolside.co.uk/sitemap.xml).

**Feedback** (top right) takes a fault, wrong information, an idea, a question or some love, with questions to suit each, and files it as an issue in this repository. Visitors use their own GitHub account, or send it anonymously once the small [relay](worker/README.md) is deployed. The GitHub icon beside it leads to the code.

A school's page folds into sections (Ofsted, commute, admissions, homes) that show a one-line summary while shut, and it remembers which ones you keep open.

## API

The data behind the app is also published as a read-only API of static JSON files. It needs no key, and any website may call it from the browser.

Base URL: `https://schoolside.co.uk/api/v1/`

| Path | What it returns |
| --- | --- |
| [`index.json`](https://schoolside.co.uk/api/v1/index.json) | Data dates, the other paths, every borough with its slug and school count, licence and attribution |
| [`schools.json`](https://schoolside.co.uk/api/v1/schools.json) | `{"schools": [...]}`: every London school in brief (URN, name, borough, phase, type, postcode, location, Ofsted headline and level, and the `path` of its full record) |
| [`schools/{urn}.json`](https://schoolside.co.uk/api/v1/schools/100049.json) | One school in full: details, address, Ofsted inspections, admissions guidance, application figures (`demand`), exam results (`results`) and links |
| [`boroughs/{slug}.json`](https://schoolside.co.uk/api/v1/boroughs/camden.json) | `{"name", "slug", "schools"}`: one borough's schools, in brief |
| [`rents.json`](https://schoolside.co.uk/api/v1/rents.json) | ONS average rents for London and each borough; `state` is `error`, with a `message`, if the build could not get them |

```sh
# One school's latest Ofsted headline
curl -s https://schoolside.co.uk/api/v1/schools/100049.json | jq .ofsted.headline

# Secondary schools in Camden
curl -s https://schoolside.co.uk/api/v1/boroughs/camden.json \
  | jq -r '.schools[] | select(.phase_group == "Secondary") | .name'
```

- **Only `GET` of these files.** There is no server, so query strings are ignored: filter on your side. An unknown path returns GitHub Pages' HTML page with status 404.
- **Freshness.** The files are rebuilt weekly and on changes to the app, and may be cached for 10 minutes. `index.json` gives the date of each source. Its `built_at` is the build that is live, and `content_hash` changes whenever any other file does.
- **Stability.** Within `v1`, fields may be added but not renamed or removed. A school that closes disappears. The app's own files in `data/` carry no such promise.
- **Limits.** GitHub Pages has a [soft bandwidth limit](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) of 100 GB a month, so please cache what you fetch.
- **Licence.** Reuse is under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/); include the lines in `attribution` from `index.json`.

## How it works

The big open datasets (the school register, Ofsted outcomes, ONS rents) are too large to fetch in a browser, so a **build step** downloads them, joins them and writes two small files into `web/data/` (and the [API](#api) files into `web/api/v1/`). The page loads the two data files and does everything else itself, in the browser:

| Where | What |
| --- | --- |
| Build (`just build`, Python) | Downloads the DfE school register, Ofsted's latest outcomes, DfE's application figures and DfE's exam results, works out each school's inspection history and admissions guidance, and writes `web/data/schools.json` (about 660 KB over the wire). Downloads ONS borough rents into `web/data/rents.json`. |
| Browser | Fuzzy school search, your saved list, the map, and **sold prices**: postcodes.io says which postcodes are near the school, then HM Land Registry's SPARQL service says what sold at them. Both allow requests from other sites. |

## Run it locally

Requirements: [`just`](https://github.com/casey/just), [`uv`](https://docs.astral.sh/uv/) and, for the tests, Node 20 or later.

```sh
just run
```

Then open <http://127.0.0.1:8642> (the map is at `/map/`). Set `PORT=...` to use another port. The first run builds the data, which downloads the DfE school register (~65 MB), Ofsted's latest outcomes (~16 MB), DfE's application figures (~70 MB), DfE's exam results (~340 MB, of which a few hundred kilobytes are kept) and ONS's rents (~19 MB) and takes a couple of minutes. Downloads are cached in `data/` and reused for a week.

| Recipe | What it does |
| --- | --- |
| `just run` | Serve `web/` (building the data first if it is missing) |
| `just build` | Download the open data and write `web/data/` and `web/api/` |
| `just refresh` | The same, ignoring cached downloads |
| `just pages` | Rewrite the school pages and sitemap from the data already built |
| `just preview` | Redraw `web/preview.png`, the picture that link previews show |
| `just test` | Run the Python and JavaScript tests |
| `just smoke` | Walk through the site in a real browser (a first-time visit, search, paste a list, layers, a school's page, finding schools with filters, commute, the side-by-side table, share link, feedback, a phone-sized screen) with the outside services faked. Needs Chrome, or `playwright install chromium` |
| `just boroughs` | Rebuild the borough boundaries file (only needed if ONS changes the boundaries) |
| `just demo` | Re-record `docs/demo.gif` (and a local `docs/demo.mp4`, which is git-ignored). Needs ffmpeg, Chrome and an internet connection |
| `just export-shortlist` | Print the list saved by the earlier server version, ready to paste into the app |
| `just clean-cache` | Delete downloaded data, `web/data/` and `web/api/` |

Edits to `web/` show up on a browser refresh. Changes to the Python code need `just build` again.

## Publish on GitHub Pages

[`.github/workflows/pages.yml`](.github/workflows/pages.yml) runs the tests, builds the data, walks through the built site in a browser (`scripts/smoke_test.py`) and deploys `web/`. It runs on every push to `main`, and **every Monday** so that new Ofsted outcomes, school register updates and ONS rents are picked up. A failed download or a failed walk-through fails the run, so the live site keeps its last good version.

It only **deploys when that would change something**. Pushes that touch only Markdown or `docs/` do not start the workflow at all. Every other run still tests and builds, then `scripts/site_changed.py` compares each built file with the live site (ignoring the data's build timestamp; the API files are compared through the hash in their `index.json`) and skips the deploy if they are identical, which is what happens to a weekly run when no new data has been published, or to a change to the tests alone. If the live site cannot be reached it deploys. A manual run (**Actions → Run workflow**) always deploys.

One-time setup: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. The site is then at `https://<user>.github.io/<repo>/`. Every link in the page is relative, so it works under that sub-path.

**Counting visits (optional, off by default).** Make a free site at [GoatCounter](https://www.goatcounter.com) and put its address in `COUNTER` in [`web/counter.js`](web/counter.js), such as `https://mycode.goatcounter.com/count`. Each page load then requests a one-pixel image from it, carrying the page's path and the name of the site that linked there: no cookies, nothing stored in the browser, no third-party script, and never the part of an address after `?` or `#`. Local copies, automated browsers and browsers that send Do Not Track or Global Privacy Control are not counted, and the About text says that visits are counted.

To have search engines find the school pages sooner, submit `https://<user>.github.io/<repo>/sitemap.xml` in [Google Search Console](https://search.google.com/search-console) (and Bing Webmaster Tools if you like). A `robots.txt` would not be read from a project site's folder, so there is none. The workflow gives the build the site's own address, so a fork's pages point at the fork; `web/index.html` and `web/map/index.html` have the original address in their `canonical` and `og:` tags.

## Your list lives in your browser

There is no account and nothing is sent to a server. The list, its order, your notes and what each school looked like at your last visit are stored in this browser's `localStorage`, so each browser (and each address, such as `localhost` and your Pages site) has its own. To send it to someone, use **Share**, which copies a link like `https://<user>.github.io/<repo>/map/#schools=100006,137005`. The link carries only the school numbers, in order, in the part after the `#`, which browsers never send to a server. Your notes are never part of it. Whoever opens it sees a banner naming the schools and chooses whether to add them to their own list (with Undo); nothing changes until they do. A link copied while running locally points at the published site. To move your own list between browsers, you can also use **Copy my list** under "Paste a list of schools" and paste it into the same box elsewhere. If you used the earlier server version, `just export-shortlist` prints that version's saved list in the same format.

## Data sources

All of these are free and open, and none need an API key.

| What | Source |
| --- | --- |
| Schools, addresses, locations | DfE [Get Information about Schools](https://get-information-schools.service.gov.uk/) daily extract |
| Inspection outcomes | Ofsted [monthly management information](https://www.gov.uk/government/statistical-data-sets/monthly-management-information-ofsteds-school-inspections-outcomes) (state-funded schools; the newest "latest inspections" file is found through the GOV.UK content API) |
| Applications and offers | DfE [Primary and secondary school applications and offers](https://explore-education-statistics.service.gov.uk/find-statistics/primary-and-secondary-school-applications-and-offers) (yearly, each June; the school-level file is found on the latest release's page) |
| Exam results | DfE [Key stage 2 attainment](https://explore-education-statistics.service.gov.uk/find-statistics/key-stage-2-attainment) and [Key stage 4 performance](https://explore-education-statistics.service.gov.uk/find-statistics/key-stage-4-performance) (yearly; the school-level data set is found in the latest release that has one, since school figures follow the national ones by some weeks) |
| School profiles and comparisons (links only) | DfE [Find and compare school and college profiles](https://find-compare-schools-colleges.service.gov.uk/) (beta) |
| Sold prices | HM Land Registry [Price Paid Data](https://landregistry.data.gov.uk/app/ppd), queried live through its SPARQL endpoint |
| Average rents by borough | ONS [Price Index of Private Rents](https://www.ons.gov.uk/economy/inflationandpriceindices/datasets/priceindexofprivaterentsukmonthlypricestatistics) (monthly; the newest release is found through ONS's JSON view of the dataset page) |
| Residents and homes by borough | ONS [Census 2021](https://www.nomisweb.co.uk/sources/census_2021_bulk) bulk tables on Nomis: age (TS007A), households (TS003), tenure (TS054) and kind of home (TS044), committed as `web/census.json`; rebuild it with `just census` |
| Borough boundaries | ONS Open Geography Portal, Local Authority Districts (May 2025, generalised to 20 m), committed as `web/boroughs.geojson` |
| Tube map | Transport for London [Unified API](https://tfl.gov.uk/info-for/open-data-users/) (stations and the order each line calls at them), committed as `web/tube.json`; refresh it with `just tube` |
| Admissions links | GOV.UK "apply for a [primary](https://www.gov.uk/apply-for-primary-school-place) / [secondary](https://www.gov.uk/apply-for-secondary-school-place) school place" pages, one per council |
| Journeys (live) | TfL [Unified API](https://tfl.gov.uk/info-for/open-data-users/) journey planner, called from the browser without a key |
| Place search (live) | [Photon](https://photon.komoot.io), search over OpenStreetMap data |
| Postcode coordinates | [postcodes.io](https://postcodes.io) (ONS Postcode Directory) |
| Map tiles | © OpenStreetMap contributors |

Notes:

- **Independent schools** are not in Ofsted's state-funded file. Most London independents are inspected by ISI. The app says which inspectorate applies and links to it.
- **Application figures show demand, not your chances.** They are DfE's counts for the main intake (Reception or Year 7) on national offer day, for state schools only. Who is offered a place depends on each school's admission rules, and waiting lists move afterwards. A few schools that changed their reference number since the figures were collected have none.
- **Exam results describe a year group, not a school's teaching.** They reflect who attends as much as how they are taught, and swing in small year groups. They are shown for mainstream state primary, secondary and all-through schools only: special schools are not comparable, and independent schools are left out because many of the exams they enter are not counted. GCSE figures are provisional until DfE revises them in the new year. DfE has published no Progress 8 for the pupils who missed their primary tests in the pandemic, so the newest one shown may be from 2024. "London's middle school" is the median of the schools shown here, not DfE's national average.
- **Not every school has a DfE profile.** The service has none for independent schools, nursery schools, pupil referral units or alternative provision, so those get no profile button. Its comparison covers secondary-age schools only.
- **Report cards have no overall grade.** For report cards, the pin colour shows the school's weakest area; for older inspections it shows overall effectiveness. Detail views show every area.
- **The Tube map is straight lines between stations**, so it shows what connects to what, not where the track runs. Where lines share a stretch their colours alternate. Trams and National Rail are not on it.
- **Commute times are timetable estimates** for one adult, at an adult's walking pace, and take no account of school holidays or disruption. TfL limits requests made without a key (about 50 a minute), so ranking a long list pauses now and then.
- **The icons beside outside links are those services' own** (Rightmove, Zoopla, OnTheMarket, GOV.UK, Ofsted, ISI: the files in `web/logos/` are their favicons). They are there only to show where a link goes, and Schoolside is not affiliated with any of them. None has licensed its icon for this: the Open Government Licence [leaves out departmental logos](https://www.nationalarchives.gov.uk/information-management/re-using-public-sector-information/uk-government-licensing-framework/open-government-licence/exceptions-to-ogl/), and the others are companies' marks. To do without them, set `SERVICE_ICONS` to `false` in `web/app.js` and delete `web/logos/`.
- **Transport for London.** The app credits TfL with "Powered by TfL Open Data" (on the Tube map, in About, and on printouts that give journey times), uses no roundel or TfL logo and claims no connection with TfL. It does draw the Tube lines in their usual colours. TfL's [terms](https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service) and branding rules could not be read in full when this was written, so check them before building on this.
- **Home and work stay in your browser** and are not part of share links. Planning a journey sends their locations to TfL, and searching for them sends what you type to Photon or postcodes.io.
- **There is no catchment map, on purpose.** England has no national catchment dataset, many London schools admit by distance (the cut-off changes every year), and councils publish zones in their own formats. A wrong boundary on a house-buying map is worse than none, so the app explains who sets each school's admissions and links to the council's application page instead.
- **Homes for sale and to rent are not copied into the app.** UK property portals have no public listings API and their terms forbid scraping. The portal buttons open each site's own live search, centred on the school's postcode. Sold prices are open data, so those are shown in the app (Buy mode only). There is no open dataset of individual lettings, so Rent mode shows ONS borough-wide averages (not asking prices near the school) and the portal links. The City of London has no ONS rent figures. Medians leave out non-market transfers (repossessions, transfers to companies, etc.).
- **Sold prices need the internet.** They are fetched when you open a school in Buy mode, so a slow or unavailable postcodes.io or Land Registry service shows an error with a retry button; everything else works offline once the page has loaded.

Contains public sector information licensed under the Open Government Licence v3.0. Contains HM Land Registry data © Crown copyright and database right. Contains OS data © Crown copyright and database right. Powered by TfL Open Data; contains OS data © Crown copyright and database rights 2016 and Geomni UK Map data © and database rights 2019.

## How it is built

- `web/`: the site itself, in vanilla JS ES modules and [Leaflet](https://leafletjs.com/); no bundler.
  - `app.js`: the interface and map. `styles.css`.
  - `data.js`: search, your list, importing and map points, over the built data.
  - `matching.js`: free-text school name matching (normalisation, word coverage, acronyms, borough and postcode hints).
  - `homes.js`: sold prices from postcodes.io and the Land Registry.
  - `store.js`: your list, its order, your notes and the last-visit snapshots in `localStorage`.
  - `table.js`: the rows of the side-by-side table.
  - `commute.js`: the home and work pins and the commute panel; `journey.js`: planning with TfL; `places.js`: place search and saving the two places. Journeys go straight to TfL unless the Worker has been given a key ([worker/README.md](worker/README.md)).
  - `share.js`: building and reading share links.
  - `demand.js`: the wording for a school's application figures.
  - `results.js`: the wording for a school's exam results.
  - `changes.js`: what is new for a school since the last visit.
  - `report.js`: the printed report's map, drawn as SVG from the borough outlines.
  - `discover.js`: the filters for finding schools on the map.
  - `feedback.js`: the feedback form, which fills in a GitHub issue (its templates are in `.github/ISSUE_TEMPLATE/`, and give each kind its label).
  - `profiles.js`: links to the DfE school profiles service and its comparison page.
  - `counter.js`: the optional visit counter.
  - `index.html`: the front page; `map/index.html`: the app. Their scripts and styles sit in `web/`. The front page's pictures (`welcome.jpg`, and `welcome-phone.jpg` for phones) are stills of the app taken on 3 December 2026, so retake them when the app's looks change; its Donate link is written into the page, apart from `DONATE_URL` in `app.js`.
  - `front.js`: sends links that point at the front page, from when the map was there, on to the map; `welcome.html` forwards to the front page.
  - `boroughs.geojson`: borough boundaries and label points.
  - `census.json`: the 2021 Census figures on the borough pages.
  - `school.css`: the style of the school and borough pages; `preview.png`: the picture link previews show.
  - `school/` and `sitemap.xml`: those pages and their list, written by the build and not committed.
  - `tube.js`, `tube.json`: the Tube map layer and its stations and lines.
  - `logos/`: the icons shown beside links to outside services.
  - `data/`, `api/`: generated by the build, not committed.
- `src/home_school/` (Python, build time only):
  - `build.py`: writes `web/data/`.
  - `api.py`: writes the public [API](#api) in `web/api/v1/`.
  - `datasets.py`: downloads, filters and caches the school register and Ofsted outcomes.
  - `ofsted.py`: turns Ofsted's management-information rows into a readable inspection history.
  - `rents.py`: finds the latest ONS rents workbook and reads the London boroughs from it.
  - `demand.py`: finds DfE's latest applications and offers file and keeps the figures for London's schools.
  - `results.py`: finds DfE's latest school-level exam results (key stages 2 and 4) and keeps the figures for London's schools.
  - `admissions.py`: who the admission authority is, selective/faith/single-sex flags and GOV.UK application links.
- `worker/`: an optional Cloudflare Worker ([setup](worker/README.md)): the anonymous feedback relay and, if given a key, the route for TfL journey requests.
- `scripts/build_boroughs.py`: builds `web/boroughs.geojson` from ONS.
- `scripts/build_tube.py`: builds `web/tube.json` from TfL.
- `scripts/build_census.py`: builds `web/census.json` from the ONS.
- `scripts/site_changed.py`: tells the workflow whether the built site differs from the live one.
- `src/home_school/pages.py`: the school and borough pages and the sitemap; `scripts/build_preview.py` draws the preview picture.
- `scripts/smoke_test.py`: the browser walk-through that runs before every deploy (`just smoke`).
- `scripts/record_demo.py`: records the walkthrough in `docs/` (`just demo`).
- `tests/`: `pytest` for the build, `node --test tests/js/*.test.mjs` for the browser modules.

Configuration (environment variables, build and local server only): `PORT`, `HOST`, `HOME_SCHOOL_DATA_DIR` (default `./data`), `HOME_SCHOOL_WEB_DIR` (default `./web`), `HOME_SCHOOL_REFRESH_DAYS` (default 7).
