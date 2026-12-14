// Turn each real document into a structured record, then ground every identifier in Postgres.
//
//   node build/structure_docs.js        -> data/documents.json
//
// Incident reports (BSEE Form 2010 PDFs): what happened, where, causes, actions, INCs issued.
// Supporting statements (DOCX): which regulation, what it obliges, which tables it governs.
// Claude answers in JSON (structured outputs). Nothing it names is kept unless the database has it:
// a facility only if its area, block and structure exist, a lease only if the lease exists.
const path = require("path");
const { REAL, DATA, q, structured, readJson, writeJson, pool } = require("../common");

const SYSTEM = "You extract facts from offshore oil and gas regulatory documents into JSON. "
  + "Use only what the document states. Keep every text field short and plain: a phrase, not a paragraph. "
  + "Leave a string empty and a number null when the document does not give it.";

const str = { type: "string" };
const INCIDENT = {
  type: "object", additionalProperties: false,
  required: ["title", "occurred", "area_code", "block_number", "structure_name", "lease_number",
    "event_types", "operation", "injuries", "cost_usd", "summary", "sequence", "causes", "equipment", "actions", "incs_issued"],
  properties: {
    title: { type: "string", description: "What happened, in at most 6 words" },
    occurred: { type: "string", description: "YYYY-MM-DD" },
    area_code: { type: "string", description: "Two-letter BSEE area code, e.g. EW" },
    block_number: str,
    structure_name: { type: "string", description: "Platform or structure name, e.g. A" },
    lease_number: { type: "string", description: "Lease as G followed by five digits, e.g. G01234" },
    event_types: { type: "array", items: str, description: "Incident categories ticked or described, 1-3 words each" },
    operation: { type: "string", description: "Operation under way, 1-2 words" },
    injuries: { type: ["integer", "null"] },
    cost_usd: { type: ["number", "null"], description: "Estimated damage cost in US dollars" },
    summary: { type: "string", description: "At most 25 words" },
    sequence: { type: "array", items: str, description: "Chronological steps, each at most 12 words, 3-6 steps" },
    causes: {
      type: "array", items: {
        type: "object", additionalProperties: false, required: ["cause", "kind"],
        properties: { cause: { type: "string", description: "At most 12 words" }, kind: { type: "string", enum: ["root", "contributing"] } },
      },
    },
    equipment: { type: "array", items: str, description: "Equipment involved, as named in the report" },
    actions: { type: "array", items: str, description: "Corrective actions or recommendations, each at most 12 words" },
    incs_issued: {
      type: "array", items: {
        type: "object", additionalProperties: false, required: ["code", "text"],
        properties: { code: { type: "string", description: "INC/PINC code, e.g. G-110" }, text: { type: "string", description: "At most 12 words" } },
      },
    },
  },
};

function regulationSchema(tables) {
  return {
    type: "object", additionalProperties: false,
    required: ["omb_control_number", "cfr_reference", "title", "scope", "governs_tables", "obligations", "annual_burden_hours", "annual_responses", "respondents"],
    properties: {
      omb_control_number: { type: "string", description: "e.g. 1014-0010" },
      cfr_reference: { type: "string", description: "e.g. 30 CFR 250 Subpart Q" },
      title: { type: "string", description: "At most 6 words" },
      scope: { type: "string", description: "What the rule covers, at most 25 words" },
      governs_tables: {
        type: "array", items: { type: "string", enum: tables },
        description: "Tables of the operator database whose records this regulation creates or controls",
      },
      obligations: {
        type: "array", description: "The 4-8 most significant obligations on operators",
        items: {
          type: "object", additionalProperties: false, required: ["requirement", "section", "kind"],
          properties: {
            requirement: { type: "string", description: "At most 12 words" },
            section: { type: "string", description: "CFR section, e.g. 250.1704" },
            kind: { type: "string", enum: ["approval", "report", "notification", "record", "plan", "test"] },
          },
        },
      },
      annual_burden_hours: { type: ["number", "null"] },
      annual_responses: { type: ["number", "null"] },
      respondents: { type: "string", description: "Who must comply, at most 10 words" },
    },
  };
}

async function pool4(items, fn, n = 4) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

async function ground(rec) {
  const g = { facility: null, lease: null };
  if (rec.lease_number) {
    const l = await q("select lease_number from lease where lease_number = $1", [rec.lease_number]);
    if (l.length) g.lease = rec.lease_number;
  }
  if (rec.area_code && rec.block_number) {
    const s = await q(`select complex_id_num, structure_number, structure_name, area_code, block_number
      from platform_structure where area_code = $1 and block_number = $2`, [rec.area_code, rec.block_number]);
    // The structure the report names, when the database's name for it is the same identifier.
    const exact = s.filter((r) => r.structure_name === rec.structure_name);
    const pick = exact.length ? exact : s;
    if (pick.length) {
      const complexes = [...new Set(pick.map((r) => r.complex_id_num))];
      g.facility = {
        complex_id_num: complexes.length === 1 ? complexes[0] : null,
        structures: pick.map((r) => ({ complex_id_num: r.complex_id_num, structure_number: r.structure_number, structure_name: r.structure_name })),
        match: exact.length ? "structure" : "block",
      };
    }
  }
  return g;
}

(async () => {
  const docs = readJson(path.join(REAL, "docs_text.json"));
  const tables = (await q("select table_name from information_schema.tables where table_schema='public' order by 1")).map((r) => r.table_name);
  const prev = readJson(path.join(DATA, "documents.json"), { docs: [] });
  const cached = Object.fromEntries(prev.docs.filter((d) => d.data).map((d) => [d.file, d]));
  const out = await pool4(docs, async (d) => {
    const base = { file: d.file, kind: d.kind, pages: d.pages || null, chars: d.chars };
    if (cached[d.file] && !process.env.FORCE) return cached[d.file];
    const isIncident = d.kind === "pdf";
    try {
      const data = await structured({
        system: SYSTEM,
        user: (isIncident
          ? "This is a BSEE accident investigation report (Form 2010). The form's tick boxes lost their layout in extraction; rely on the investigation findings narrative.\n\n"
          : "This is a BSEE information collection supporting statement for an offshore regulation.\n\n")
          + d.text.slice(0, 60000),
        schema: isIncident ? INCIDENT : regulationSchema(tables),
      });
      const grounded = isIncident ? await ground(data) : { tables: data.governs_tables.filter((t) => tables.includes(t)) };
      console.log(`  ${d.file}: ok`, isIncident ? `facility=${grounded.facility ? grounded.facility.match : "none"} lease=${grounded.lease || "none"}` : grounded.tables.join(","));
      return { ...base, type: isIncident ? "incident_report" : "regulation", data, grounded };
    } catch (e) {
      console.log(`  ${d.file}: FAILED ${e.message}`);
      return { ...base, type: isIncident ? "incident_report" : "regulation", error: e.message };
    }
  });
  writeJson(path.join(DATA, "documents.json"), { built: new Date().toISOString(), docs: out });
  console.log("wrote data/documents.json", out.filter((d) => d.data).length, "of", out.length);
  await pool.end();
})();
