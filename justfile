host := env_var_or_default("HOST", "127.0.0.1")
port := env_var_or_default("PORT", "8642")

# List available recipes
default:
    @just --list

# Serve the site on http://127.0.0.1:8642 (set PORT to change); builds the data first if it is missing
run: _data
    uv run python -m http.server {{port}} --bind {{host}} --directory web

# Download the open data and write web/data/ and web/api/ (downloads under a week old are reused)
build:
    uv run python -m home_school.build

# Rewrite the school pages and sitemap from the data already built
pages: _data
    uv run python -m home_school.pages

# Download the school register, Ofsted outcomes and ONS rents again, then rebuild web/data/ and web/api/
refresh:
    uv run python -m home_school.build --force

# Run the Python and JavaScript tests
test:
    uv run pytest -q
    node --test tests/js/*.test.mjs

# Delete downloaded data and the generated web/data/ and web/api/ (your school list lives in your browser, so it is kept)
clean-cache:
    rm -f data/london_schools.json data/ofsted_london.json data/rents_london.json
    rm -rf data/raw web/data web/api web/school web/reception web/sitemap.xml

# Check that the data on the live site are current (pass another address to check that instead)
freshness url="https://schoolside.co.uk":
    uv run python scripts/check_freshness.py {{url}}

# Walk through the site in a real browser, with the outside services faked (needs Chrome or `playwright install chromium`)
smoke: _data
    uv run --with playwright python scripts/smoke_test.py

# Rebuild the London borough boundaries (web/boroughs.geojson) from the ONS Open Geography Portal
boroughs:
    uv run python scripts/build_boroughs.py

# Rebuild the borough census figures (web/census.json) from the ONS's Census 2021 tables
census:
    uv run python scripts/build_census.py

# Rebuild the Tube map (web/tube.json) from Transport for London's open data
tube:
    uv run python scripts/build_tube.py

# Redraw web/preview.png, the picture that link previews show (needs Chrome or `playwright install chromium`)
preview:
    uv run --with playwright python scripts/build_preview.py

# Re-record docs/demo.mp4 and docs/demo.gif (needs ffmpeg, Chrome and an internet connection)
demo: _data
    uv run --with playwright python scripts/record_demo.py

# Deploy the anonymous feedback relay to Cloudflare (first time: see worker/README.md)
deploy-feedback:
    cd worker && npx wrangler@4 deploy

# Print the school list saved by the old server version (data/app.db) so it can be pasted into the app
export-shortlist:
    uv run python scripts/export_shortlist.py

[private]
_data:
    @test -f web/data/schools.json -a -f web/api/v1/index.json -a -f web/school/content.json || just build
