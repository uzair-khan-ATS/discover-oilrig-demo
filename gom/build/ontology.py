"""Operations ontology for the Gulf of Mexico database, built by Semantica (hidden behind our UI).

    C:/ATS/ascend/semantica-retrieval-lab/scripts/py.sh C:/ATS/ascend/discover-oilrig-demo/gom/build/ontology.py

    schema     DBIngestor.analyze_schema over the live Postgres database
    links      the links ASCEND Discover mined (ocel/decisions.json) and the joins measured by
               build/graph.js (data/joins.json), so the ontology's relations follow real keys
    documents  the structured incident reports and regulations (data/documents.json)
    ontology   OntologyEngine.from_text with Claude on Bedrock; to_owl writes Turtle

Output: ../data/ontology.json and ../data/ontology.ttl
"""
from __future__ import annotations

import json
import logging
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
GOM = HERE.parent
DATA = GOM / "data"
REAL = GOM.parent / "real"
DISCOVER_OUT = Path("C:/ATS/ascend/ascend-discovery/out/gom_operations")
sys.path.insert(0, "C:/ATS/ascend/semantica-retrieval-lab")


def pg_url() -> str:
    env = {}
    for line in (REAL / ".env").read_text(encoding="utf-8").splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    return (f"postgresql+pg8000://{env['PGUSER']}:{env['PGPASSWORD']}@{env['PGHOST']}:{env['PGPORT']}"
            f"/{env['PGDATABASE']}")


def links() -> list[str]:
    out = []
    dec = DISCOVER_OUT / "ocel" / "decisions.json"
    if dec.exists():
        for k in (json.loads(dec.read_text(encoding="utf-8")).get("links") or {}).get("kept") or []:
            out.append(f'{k["child_table"]}.{k["child_column"]} -> {k["parent_table"]}.{k["parent_column"]}')
    joins = DATA / "joins.json"
    if joins.exists():
        for j in json.loads(joins.read_text(encoding="utf-8")):
            out.append(f'{j["from"]} -> {j["to"]} ({j["coverage"]:.0%} of rows match)')
    return sorted(set(out))


def text(schema: dict) -> str:
    parts = ["Operator database of W&T Offshore's Gulf of Mexico platforms, wells, pipelines, "
             "inspections and incidents of noncompliance (BSEE public data). Tables and columns:"]
    for t in schema["tables"]:
        cols = ", ".join(f'{c["name"]} {c["type"]}' for c in t["columns"])
        parts.append(f'- {t["name"]} ({t.get("row_count", "?")} rows): {cols}')
    parts.append("Links between tables, measured in the data:")
    parts += [f"- {x}" for x in links()]
    docs = json.loads((DATA / "documents.json").read_text(encoding="utf-8"))["docs"]
    parts.append("Regulations (BSEE supporting statements):")
    for d in docs:
        r = d.get("data")
        if d["type"] == "regulation" and r:
            obl = "; ".join(o["requirement"] for o in r["obligations"])
            parts.append(f'- {r["cfr_reference"]} {r["title"]}: {r["scope"]} Obligations: {obl}')
    parts.append("Incident investigations:")
    for d in docs:
        r = d.get("data")
        if d["type"] == "incident_report" and r:
            causes = "; ".join(c["cause"] for c in r["causes"])
            parts.append(f'- {r["area_code"]} {r["block_number"]} {r["structure_name"]}, {r["occurred"]}: '
                         f'{r["title"]}. Equipment: {", ".join(r["equipment"][:6])}. Causes: {causes}')
    return "\n".join(parts)


def main() -> None:
    logging.disable(logging.WARNING)
    from semantica.ingest import DBIngestor
    from semantica.ontology import OntologyEngine

    from lab.enterprise import bedrock_provider

    bedrock_provider.register()
    bedrock_provider.MAX_TOKENS = 16000
    schema = DBIngestor().analyze_schema(pg_url())
    print(f"schema: {len(schema['tables'])} tables", flush=True)
    base = "https://ascend.example/gom/ontology/"
    engine = OntologyEngine(base_uri=base)
    onto = engine.from_text(text(schema), provider=bedrock_provider.NAME,
                            name="Offshore operations ontology", base_uri=base)
    ttl = str(engine.to_owl(onto, format="turtle"))
    (DATA / "ontology.ttl").write_text(ttl, encoding="utf-8")
    (DATA / "ontology.json").write_text(json.dumps({
        "classes": onto.get("classes", []), "properties": onto.get("properties", []),
        "schema": [{"name": t["name"], "rows": t.get("row_count"),
                    "columns": [{"name": c["name"], "type": str(c["type"])} for c in t["columns"]]}
                   for t in schema["tables"]],
    }, default=str, indent=1), encoding="utf-8")
    print(f"ontology: {len(onto.get('classes', []))} classes, {len(onto.get('properties', []))} properties",
          flush=True)


if __name__ == "__main__":
    main()
