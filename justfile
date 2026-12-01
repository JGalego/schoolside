host := env_var_or_default("HOST", "127.0.0.1")
port := env_var_or_default("PORT", "8642")

# List available recipes
default:
    @just --list

# Serve the app on http://127.0.0.1:8642 (set PORT to change); downloads school data on first run
run:
    uv run uvicorn home_school.app:app --host {{host}} --port {{port}}

# Serve with auto-reload while editing the code
dev:
    uv run uvicorn home_school.app:app --host {{host}} --port {{port}} --reload --reload-dir src

# Re-download the DfE school register, Ofsted outcomes and ONS borough rents now
refresh:
    uv run python -m home_school.refresh

# Run the test suite
test:
    uv run pytest -q

# Delete cached datasets and lookups (your school list is kept)
clean-cache:
    rm -f data/london_schools.json data/ofsted_london.json data/rents_london.json
    rm -rf data/raw

# Rebuild the London borough boundaries (static/boroughs.geojson) from the ONS Open Geography Portal
boroughs:
    uv run python scripts/build_boroughs.py
