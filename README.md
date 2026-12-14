# ASCEND Discover · Gulf of Mexico operations demo

A live demo of ASCEND Discover on real public BSEE data for W&T Offshore's Gulf of Mexico assets: platforms, wells, pipelines, leases, production, inspections and incidents of noncompliance, with 9 incident investigation reports (PDF) and 10 regulatory supporting statements (Word).

Everything needed to run it is in this repo: the database (as a dump), Discover's output, the built context and the app. `DEMO_PREP.md` is the presenter's script.

## Run it

Full guide, with checks and fixes for common problems: [HOW_TO_RUN.md](HOW_TO_RUN.md).

Needs Docker Desktop, Node.js 20 or later, and the AWS CLI with access to the `forge` profile (for the agent).

1. **Once per machine:** run `Setup demo.cmd`. It creates the Postgres container `gom-ops-postgres` on 127.0.0.1:5440, restores `db/gom_operations.dump`, and installs the app's packages.
2. **Before each demo:** run `aws sso login --profile forge`.
3. Run `Start Discover demo (Gulf of Mexico).cmd`. It opens http://127.0.0.1:8720.

The app works without AWS too; only Ask Discover and the agent button need it.

## What is where

| Path | What |
|---|---|
| `gom/` | The demo: `server.js` (API and agent), `public/` (the UI), `build/` (scripts that built `data/`) |
| `gom/data/` | Built context: knowledge graph and layout, documents as structured records, ontology (OWL), vocabulary, estate map |
| `discover_out/` | ASCEND Discover's output on this database: processes, event log, rules, links |
| `db/gom_operations.dump` | The Postgres database (`pg_dump` custom format) |
| `real/docs/` | The 19 documents; `real/docs_text.json` is their text |
| `real/build/` | How the data was loaded: `load_pg.js` (from BSEE's bulk files in `real/raw/`, not committed), `extract_docs.mjs` |
| `real/geo/` | Natural Earth land outlines for the map |
