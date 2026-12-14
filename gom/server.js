// ASCEND Discover · Gulf of Mexico operations — live demo server.
//
//   node server.js            then open http://127.0.0.1:8720
//
// Sources: the live Postgres operations database (BSEE public data for W&T Offshore), 9 incident
// investigation reports (PDF) and 10 regulatory supporting statements (Word).
// Processes, rules and links are ASCEND Discover's output on that database. The knowledge graph,
// ontology and document records are built by build/*.js and build/ontology.py.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { DATA, DOCS, DISCOVER_OUT, q, readOnly, claude, MODEL, readJson } = require("./common");
const AnthropicMod = require("@anthropic-ai/sdk");
const Anthropic = AnthropicMod.default || AnthropicMod;

const HERE = __dirname;
const PORT = Number(process.env.PORT || 8720);
const CODES = readJson(path.join(DATA, "codes.json"));

// ---------------------------------------------------------------- Discover's output
const D = (...p) => path.join(DISCOVER_OUT, ...p);
const pm4py = readJson(D("pm4py", "with_dedupe.json"), {});
const ir = readJson(D("ir", "ir.json"), { rule_set: { rules: [] } });
const optimization = readJson(D("_work", "process_optimization", "process_optimization.json"), { bottlenecks: [], recommendations: [], summary: "" });
const metrics = readJson(D("_work", "process_optimization", "process_metrics.json"), []);
const decisions = readJson(D("ocel", "decisions.json"), {});
const metricById = Object.fromEntries(metrics.map((m) => [m.id, m]));
const MIN_CASES = 10; // object types with fewer cases are shown in the rules, not as a process

// Discover's event log, per object type: Map(caseKey -> [[activity, ms], ...])
const traces = {};
{
  const p = D("_work", "event_log", "event_log.csv");
  if (fs.existsSync(p)) {
    const lines = fs.readFileSync(p, "utf8").split(/\r?\n/).slice(1);
    for (const line of lines) {
      if (!line) continue;
      const parts = line.split(",");
      const [caseId, type, activity, ts] = parts;
      const t = Date.parse(ts.replace(" ", "T"));
      if (Number.isNaN(t)) continue;
      const key = caseId.slice(caseId.indexOf(":") + 1);
      const m = (traces[type] ||= new Map());
      (m.get(key) || m.set(key, []).get(key)).push([activity, t]);
    }
    for (const m of Object.values(traces)) for (const ev of m.values()) ev.sort((a, b) => a[1] - b[1]);
  }
}
const bottlenecks = (optimization.bottlenecks || []).map((b) => {
  const m = (b.metric_ids || []).map((id) => metricById[id]).find((x) => x && x.kind === "transition");
  return { ...b, from: m?.from || null, to: m?.to || null, median_wait_h: m?.median_wait_h, share: m?.share_of_total_wait, count: m?.count };
});
const rules = ((ir.rule_set || {}).rules || []).map((r) => ({
  id: r.id, text: r.text, expression: r.expression, severity: r.severity, scope: r.scope,
  // business: rules about the order and course of events (mined from the timestamps); column: dependencies
  // and completeness between columns. Decided by how Discover found the rule, never by its words.
  level: ((f) => f.includes("pm4py") || (f.includes("declare4py") && r.form !== "row_predicate") ? "business" : "column")(r.provenance?.found_by || []),
  tables: r.scope?.tables || [], columns: (r.scope?.columns || []).map((c) => c.split(".").pop()), implied_by_ddl: r.provenance?.implied_by_ddl, violations: r.provenance?.violations, kind: r.form,
}));
const joins = readJson(path.join(DATA, "joins.json"), []);
// The demo shows the processes that are workflows a team runs. Discover also mines the lifecycles of
// platforms, pipelines and leases; there the long "waits" are an asset's working life, so they stay out.
const WORKFLOWS = new Set(["structure_removal", "plan_site", "well_borehole"]);
let TABLES = new Set();
const processList = () => Object.entries(pm4py).filter(([k, v]) => v && v.num_cases >= MIN_CASES && TABLES.has(k) && WORKFLOWS.has(k))
  .map(([k, v]) => ({ type: k, cases: v.num_cases, events: v.num_events, variants: (v.variants || []).length, activities: new Set((v.dfg_edges || []).flatMap((e) => [e.source, e.target])).size }))
  .sort((a, b) => b.cases - a.cases);
let processes = [];

// Each Discover case resolved to the assets it concerns, through the database's own keys:
// { complexes: [cid], wells: [api] }. Built once at startup.
const caseAssets = {};
async function loadCaseAssets() {
  const add = (type, key, c, w) => { const m = (caseAssets[type] ||= new Map()); const o = m.get(key) || { c: new Set(), w: new Set() }; if (c) o.c.add(c); if (w) o.w.add(w); m.set(key, o); };
  for (const r of await q("select complex_id_num c, structure_number s, lease_number l from platform_structure")) {
    add("platform_structure", `${r.c}|${r.s}`, r.c);
    if (r.l) add("lease", r.l, r.c);
  }
  for (const r of await q("select application_number a, complex_id_number c from structure_removal")) add("structure_removal", r.a, r.c);
  for (const r of await q(`select a.platform_application_number a, p.complex_id_num c from platform_application a
    join platform_structure p on p.area_code = a.area_code and p.block_number = a.block_number and p.structure_name = a.structure_name`)) add("platform_application", r.a, r.c);
  for (const r of await q(`select s.segment_num g, p.complex_id_num c from pipeline_segment s join platform_structure p
    on (p.area_code = s.orig_ar_code and p.block_number = s.orig_blk_num) or (p.area_code = s.dest_ar_code and p.block_number = s.dest_blk_num)`)) add("pipeline_segment", r.g, r.c);
  for (const r of await q("select api_well_number a, surf_lease_number l from well_borehole")) { add("well_borehole", r.a, null, r.a); if (r.l) add("lease", r.l, null, r.a); }
  for (const r of await q("select plan_site_id::text i, surf_lease_num l from plan_site where surf_lease_num is not null")) {
    const lease = caseAssets.lease?.get(r.l);
    if (lease) { for (const c of lease.c) add("plan_site", r.i, c); for (const w of lease.w) add("plan_site", r.i, null, w); }
  }
  // Wells resolve to their platform through the twin's positional match.
  const wellCx = new Map(twin.wells.filter((w) => w.complex).map((w) => [w.api, w.complex]));
  for (const o of caseAssets.well_borehole?.values() || []) for (const w of o.w) if (wellCx.has(w)) o.c.add(wellCx.get(w));
}
const assetsOf = (type, key) => { const o = caseAssets[type]?.get(key); return o ? { c: [...o.c], w: [...o.w] } : { c: [], w: [] }; };

function processDetail(type) {
  const p = pm4py[type];
  if (!p || !processes.some((x) => x.type === type)) return null;
  const m = traces[type] || new Map();
  return {
    type, cases: p.num_cases, events: p.num_events, grain: p.grain,
    start: p.start_activities, end: p.end_activities, edges: p.dfg_edges || [],
    variants: (p.variants || []).slice(0, 25).map((v) => ({ count: v.count, sequence: v.sequence })),
    transitions: metrics.filter((x) => x.object_type === type && x.kind === "transition"),
    cases_list: [...m.entries()].map(([id, ev]) => ({ id, ev, assets: assetsOf(type, id) })),
  };
}

// ---------------------------------------------------------------- graph
const graph = readJson(path.join(DATA, "graph.json"), { nodes: [], edges: [] });
const byId = new Map(graph.nodes.map((n) => [n.id, n]));
const adj = new Map();
for (const e of graph.edges) {
  (adj.get(e.s) || adj.set(e.s, []).get(e.s)).push(e);
  (adj.get(e.t) || adj.set(e.t, []).get(e.t)).push(e);
}
function findNodes(text, limit = 20) {
  const s = String(text || "").trim().toLowerCase();
  if (!s) return [];
  const rank = { complex: 0, structure: 1, incident_report: 2, regulation: 3, well: 4, pipeline: 5, lease: 6, equipment: 7, cause: 8, table: 9 };
  return graph.nodes.filter((n) => n.label.toLowerCase().includes(s) || n.id.toLowerCase().includes(s))
    .sort((a, b) => (a.label.toLowerCase() === s ? -1 : 0) - (b.label.toLowerCase() === s ? -1 : 0) || (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9) || a.label.length - b.label.length)
    .slice(0, limit);
}
// The focus and its neighbours; at most PER of one relationship and kind are drawn, the rest counted.
function neighbourhood(id, PER = 8) {
  const start = byId.get(id);
  if (!start) return null;
  const keep = new Map([[id, start]]), edges = [], counts = {};
  for (const e of adj.get(id) || []) {
    const other = e.s === id ? e.t : e.s, on = byId.get(other);
    if (!on) continue;
    const key = `${e.type}|${on.kind}`;
    counts[key] = (counts[key] || 0) + 1;
    if (counts[key] > PER) continue;
    keep.set(other, on); edges.push(e);
  }
  // Second ring for a few kinds that explain the first: a report's facility, a structure's complex.
  for (const on of [...keep.values()]) {
    if (on.id === id || !["incident_report", "structure"].includes(on.kind)) continue;
    for (const e of adj.get(on.id) || []) {
      const other = e.s === on.id ? e.t : e.s, o2 = byId.get(other);
      if (!o2 || keep.has(other) || !["complex", "structure", "lease"].includes(o2.kind)) continue;
      if (keep.size > 60) break;
      keep.set(other, o2); edges.push(e);
    }
  }
  const hidden = Object.entries(counts).filter(([, n]) => n > PER).map(([k, n]) => { const [rel, kind] = k.split("|"); return { rel, kind, total: n, shown: PER }; });
  return { focus: id, nodes: [...keep.values()], edges, hidden };
}

// ---------------------------------------------------------------- documents
const documents = readJson(path.join(DATA, "documents.json"), { docs: [] });
const docByFile = new Map(documents.docs.map((d) => [d.file, d]));
const docText = new Map(readJson(path.join(DATA, "..", "..", "real", "docs_text.json"), []).map((d) => [d.file, d.text]));
const ontology = readJson(path.join(DATA, "ontology.json"), null);
const glossary = readJson(path.join(DATA, "glossary.json"), null);
const twin = readJson(path.join(DATA, "twin.json"), null);
const labels = readJson(path.join(DATA, "labels.json"), { activities: {}, processes: {} });
const graphLayout = readJson(path.join(DATA, "graph_layout.json"), null);

// ---------------------------------------------------------------- database facts
let SCHEMA = null; // [{name, rows, comment, pk, columns:[{name,type,comment}]}]
async function loadSchema() {
  const cols = await q(`select c.table_name t, c.column_name c, c.data_type ty, col_description(format('%I', c.table_name)::regclass, c.ordinal_position) cm
    from information_schema.columns c where c.table_schema = 'public' order by c.table_name, c.ordinal_position`);
  const tabs = await q(`select relname t, n_live_tup n, obj_description(oid) cm from pg_class c join pg_stat_user_tables s using (relname) where c.relkind = 'r'`);
  const pks = await q(`select tc.table_name t, string_agg(k.column_name, ',' order by k.ordinal_position) cols from information_schema.table_constraints tc
    join information_schema.key_column_usage k using (constraint_name, table_schema) where tc.constraint_type = 'PRIMARY KEY' and tc.table_schema='public' group by 1`);
  const exact = {};
  for (const t of tabs) exact[t.t] = (await q(`select count(*)::int n from ${t.t}`))[0].n;
  SCHEMA = tabs.map((t) => ({
    name: t.t, rows: exact[t.t], comment: t.cm, pk: (pks.find((p) => p.t === t.t) || {}).cols?.split(",") || [],
    columns: cols.filter((c) => c.t === t.t).map((c) => ({ name: c.c, type: c.ty, comment: c.cm })),
  })).sort((a, b) => b.rows - a.rows);
}
const schemaText = () => SCHEMA.map((t) => `- ${t.name} (${t.rows} rows${t.pk.length ? `, key ${t.pk.join("+")}` : ""}): ${t.columns.map((c) => `${c.name} ${c.type}`).join(", ")}`).join("\n");

// ---------------------------------------------------------------- executive alerts
// Each alert is a question leadership asks, answered by a query on the live database.
async function alerts() {
  const [inc] = await q(`select
      count(*) filter (where inc_enfrc_code='C' and inc_issue_date >= date '2025-01-01' and inc_issue_date < date '2026-01-01')::int c25,
      count(*) filter (where inc_enfrc_code='C' and inc_issue_date >= date '2024-01-01' and inc_issue_date < date '2025-01-01')::int c24,
      count(*) filter (where inc_enfrc_code='S' and inc_issue_date >= date '2024-01-01')::int s_recent,
      max(inc_issue_date) last from incident_of_noncompliance`);
  const [ta] = await q(`select count(*)::int n, count(*) filter (where borehole_stat_dt < (select max(borehole_stat_dt) from well_borehole) - interval '5 years')::int old,
      min(borehole_stat_dt) oldest from well_borehole where borehole_stat_cd = 'TA'`);
  const producing = new Set((await q(`select distinct api_well_number api from monthly_production
      where coalesce(monthly_oil_volume,0) + coalesce(monthly_gas_volume,0) > 0`)).map((r) => r.api));
  const standing = twin.complexes.filter((c) => c.active);
  const wellsAt = new Map();
  for (const w of twin.wells) if (w.complex) (wellsAt.get(w.complex) || wellsAt.set(w.complex, []).get(w.complex)).push(w);
  const idle = standing.filter((c) => !(wellsAt.get(c.cid) || []).some((w) => producing.has(w.api)));
  const reports = documents.docs.filter((d) => d.type === "incident_report" && d.data);
  const themeCount = {};
  for (const d of reports) for (const t of new Set(d.data.causes.map((c) => c.theme).filter(Boolean))) themeCount[t] = (themeCount[t] || 0) + 1;
  const [topTheme, topN] = Object.entries(themeCount).sort((a, b) => b[1] - a[1])[0] || ["", 0];
  const pct = inc.c24 ? Math.round(((inc.c25 - inc.c24) / inc.c24) * 100) : 0;
  return [
    { level: "critical", title: "Standing platforms with no production", value: `${idle.length} of ${standing.length}`,
      detail: `standing complexes reported no oil or gas from their wells in 2024–25. Idle structures carry a decommissioning obligation (30 CFR 250 Subpart Q).`,
      source: "platform_structure · well_borehole · monthly_production", assets: idle.map((c) => c.cid),
      question: "Which standing platforms produced nothing in 2024–25, how old are they, and what decommissioning exposure do they carry?" },
    { level: "high", title: "Component shut-ins are rising", value: `${pct >= 0 ? "+" : ""}${pct}%`,
      detail: `${inc.c25} component shut-in INCs in 2025 against ${inc.c24} in 2024; ${inc.s_recent} facility shut-ins since 2024.`,
      source: "incident_of_noncompliance", question: "Why are component shut-in INCs rising in 2025, and which facilities and INC codes drive it?" },
    { level: "high", title: "Wells left temporarily abandoned", value: `${ta.old} wells`,
      detail: `of ${ta.n} temporarily abandoned wells have held that status for more than 5 years; the oldest since ${String(ta.oldest).slice(0, 4)}.`,
      source: "well_borehole · Subpart Q", assets: [],
      question: "Which wells have been temporarily abandoned the longest, where are they, and what does the regulation require?" },
    { level: "medium", title: `Recurring cause: ${topTheme.toLowerCase()}`, value: `${topN} of ${reports.length}`,
      detail: `incident investigations cite it. The same cause across platforms points to a fleet-wide fix, not a local one.`,
      source: "incident investigation reports (PDF)", question: `Across the incident investigations, what do the ${topTheme.toLowerCase()} causes have in common and what fleet-wide action would prevent a repeat?` },
  ];
}

// ---------------------------------------------------------------- asset (complex) detail, live
async function asset(cid) {
  const c = twin.complexes.find((x) => x.cid === cid);
  if (!c) return null;
  const incs = await q(`select inc_issue_date d, inc_enfrc_code code, inc_number num, structure_number snum from incident_of_noncompliance
    where id_number = $1 order by inc_issue_date desc nulls last limit 400`, [cid]);
  const insp = await q(`select insp_end_date d, inccount n from inspection where id_number = $1 order by insp_end_date`, [cid]);
  const apis = twin.wells.filter((w) => w.complex === cid).map((w) => w.api);
  const prod = apis.length ? await q(`select to_char(production_date,'YYYY-MM') m, sum(monthly_oil_volume)::float oil, sum(monthly_gas_volume)::float gas,
    sum(monthly_water_volume)::float water from monthly_production where api_well_number = any($1) group by 1 order by 1`, [apis]) : [];
  const wells = twin.wells.filter((w) => w.complex === cid);
  // Discover's traces for this asset: the complex's inspection history, each structure's and well's lifecycle.
  // Discover's cases that concern this complex, per process.
  const trace = [];
  for (const p of processes) {
    let n = 0, events = 0;
    for (const [key, o] of caseAssets[p.type] || []) if (o.c.has(cid) && traces[p.type]?.has(key)) { n++; events += traces[p.type].get(key).length; }
    if (n) trace.push({ type: p.type, cases: n, events });
  }
  const docs = c.docs.map((d) => ({ ...d, data: docByFile.get(d.file)?.data }));
  const regs = documents.docs.filter((d) => d.type === "regulation" && d.grounded.tables.some((t) => ["platform_structure", "structure_removal", "inspection", "incident_of_noncompliance"].includes(t)))
    .map((d) => ({ file: d.file, ref: d.data.cfr_reference, title: d.data.title }));
  return { ...c, incs, insp, prod, wellsList: wells, trace, docs, regs };
}

// ---------------------------------------------------------------- agent
const tools = [
  { name: "query_database",
    description: "Run one read-only PostgreSQL SELECT on the operations database (W&T Offshore's Gulf of Mexico platforms, wells, pipelines, production, inspections and incidents of noncompliance; BSEE public data). Returns up to 200 rows.",
    input_schema: { type: "object", properties: { sql: { type: "string", description: "A single SELECT or WITH statement." } }, required: ["sql"] } },
  { name: "documents",
    description: "The incident investigation reports and regulatory supporting statements, as structured records (facility, causes with themes, actions, INCs; or regulation, scope, obligations, governed tables). Pass a file name to get one record and its full text; pass nothing to list all.",
    input_schema: { type: "object", properties: { file: { type: "string" } } } },
  { name: "discover_process",
    description: "ASCEND Discover's mined process for one object type (e.g. well_borehole, platform_structure, structure_removal, inspection, pipeline_segment, lease): start and end activities, variants, transitions with wait times. Pass nothing to list the processes.",
    input_schema: { type: "object", properties: { object_type: { type: "string" } } } },
  { name: "discover_rules",
    description: "Business rules ASCEND Discover mined from the database, and the links between tables it found. Optional table filter.",
    input_schema: { type: "object", properties: { table: { type: "string" } } } },
  { name: "knowledge_graph",
    description: "Look up an asset or concept in the knowledge graph (e.g. 'EW 910', a lease such as G13079, a well API, an equipment tag such as PSV-3201, a regulation) and return its connections across records and documents.",
    input_schema: { type: "object", properties: { entity: { type: "string" } }, required: ["entity"] } },
  { name: "glossary",
    description: "The operations glossary: business terms with definitions and the tables and columns that hold them. Pass a term to filter.",
    input_schema: { type: "object", properties: { term: { type: "string" } } } },
].map((t) => ({ ...t, eager_input_streaming: true }));

const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
async function runTool(name, input) {
  switch (name) {
    case "query_database": {
      const sql = str(input?.sql);
      if (!sql) return { error: 'missing "sql"' };
      if (!/^\s*(select|with)\b/i.test(sql)) return { error: "Only SELECT or WITH queries are allowed." };
      try { const r = await readOnly(sql, 200); return { row_count: r.total, columns: r.columns, rows: r.rows, truncated: r.total > 200 }; } catch (e) { return { error: e.message }; }
    }
    case "documents": {
      const f = str(input?.file);
      if (!f) return { documents: documents.docs.map((d) => ({ file: d.file, type: d.type, title: d.data?.title, occurred: d.data?.occurred, facility: d.data ? (d.type === "incident_report" ? `${d.data.area_code} ${d.data.block_number} ${d.data.structure_name}` : d.data.cfr_reference) : null })) };
      const d = docByFile.get(f) || documents.docs.find((x) => x.file.toLowerCase().includes(f.toLowerCase()));
      if (!d) return { error: "unknown document", available: documents.docs.map((x) => x.file) };
      return { file: d.file, type: d.type, record: d.data, grounded: d.grounded, text: (docText.get(d.file) || "").slice(0, 14000) };
    }
    case "discover_process": {
      const t = str(input?.object_type);
      if (!t) return { processes };
      const p = processDetail(t);
      if (!p) return { error: "unknown object type", known: processes.map((x) => x.type) };
      const { cases_list, ...rest } = p;
      return { ...rest, variants: rest.variants.slice(0, 8).map((v) => ({ count: v.count, path: v.sequence.join(" > ").slice(0, 800) })) };
    }
    case "discover_rules": {
      const t = str(input?.table);
      const list = t ? rules.filter((r) => JSON.stringify(r).includes(t)) : rules;
      return { rules: list.slice(0, 120), total: list.length, links: joins };
    }
    case "knowledge_graph": {
      const hit = findNodes(input?.entity, 5)[0];
      if (!hit) return { error: "no match" };
      const g = neighbourhood(hit.id, 12);
      const label = (id) => byId.get(id)?.label || id;
      return { entity: hit, connections: g.edges.map((e) => `${label(e.s)} -[${e.type}]-> ${label(e.t)}`), more: g.hidden };
    }
    case "glossary": {
      const t = (str(input?.term) || "").toLowerCase();
      const terms = (glossary?.terms || []);
      return { terms: terms.filter((g) => !t || JSON.stringify(g).toLowerCase().includes(t)).slice(0, 40) };
    }
    default: return { error: `unknown tool ${name}` };
  }
}

const SYSTEM = () => `You are Ask Discover, the operations assistant for W&T Offshore's Gulf of Mexico assets. You answer leadership and engineers.

Your evidence:
- The live operations database (query_database): BSEE public data for W&T Offshore. Inspections run to 2024-09, incidents of noncompliance (INCs) to 2026, production covers 2024-2025.
- Incident investigation reports and regulatory supporting statements (documents).
- ASCEND Discover's mined processes with wait times (discover_process), rules and links (discover_rules).
- The knowledge graph across records and documents (knowledge_graph), and the glossary (glossary).

How to answer:
- Look before you answer. Every number comes from a tool result in this conversation.
- First line: the answer, as an outcome, in one sentence, in bold.
- Then 2 to 4 short bullets of evidence. End each bullet with its source in brackets, e.g. [incident_of_noncompliance], [EW 910 A investigation], [Discover: well_borehole], [30 CFR 250 Subpart Q].
- Last line: "Action:" and one recommended next step, with who should own it if that is clear.
- At most 120 words. No headings, no tables, no preamble.
- If the data cannot answer, say what is missing.
- Attribute mined findings to ASCEND Discover. Never name the libraries or engines behind it, and never quote confidence or agreement percentages for rules.

Codes: INC enforcement W = warning, C = component shut-in, S = facility shut-in. Well status PA permanently abandoned, TA temporarily abandoned, COM completed, ST sidetracked. A complex (complex_id_num) is a platform site of one or more structures; inspection.id_number and incident_of_noncompliance.id_number are complex ids.

Database schema (PostgreSQL):
${schemaText()}

Joins between tables (Discover's links and measured joins; the database declares no foreign keys):
${joins.map((j) => `- ${j.from} -> ${j.to}`).join("\n")}`;

const client = claude();
async function ask(history, send) {
  const messages = history.map((m) => ({ role: m.role, content: String(m.content) }));
  const system = [{ type: "text", text: SYSTEM(), cache_control: { type: "ephemeral" } }];
  for (let turn = 0; turn < 14; turn++) {
    const stream = client.messages.stream({ model: MODEL, max_tokens: 16000, thinking: { type: "adaptive" }, system, tools, messages });
    stream.on("text", (delta) => send({ type: "text", text: delta }));
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") { send({ type: "text", text: "\n\n(The model declined this request.)" }); return; }
    if (message.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: message.content }); continue; }
    const uses = message.content.filter((b) => b.type === "tool_use");
    if (uses.length === 0) return;
    if (message.stop_reason === "max_tokens") { send({ type: "text", text: "\n\n(Answer cut off at the output limit.)" }); return; }
    messages.push({ role: "assistant", content: message.content });
    const results = [];
    for (const u of uses) {
      send({ type: "tool", name: u.name, input: u.input });
      let out;
      try { out = await runTool(u.name, u.input); } catch (e) { out = { error: String(e.message || e) }; }
      results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out).slice(0, 40000), is_error: Boolean(out?.error) });
      send({ type: "tool_done", name: u.name, ok: !out?.error, rows: out?.row_count });
    }
    messages.push({ role: "user", content: results });
    send({ type: "break" });
  }
  send({ type: "text", text: "\n\n(Stopped after the maximum number of steps.)" });
}

// ---------------------------------------------------------------- HTTP
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ttl": "text/turtle; charset=utf-8", ".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
const sendJson = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); };
const IDENT = /^[a-z_][a-z0-9_]*$/;

const routes = {
  "/api/overview": async () => {
    const totalRows = SCHEMA.reduce((a, t) => a + t.rows, 0);
    return {
      agent: { ready: Boolean(client) },
      sources: { tables: SCHEMA.length, rows: totalRows, pdf: documents.docs.filter((d) => d.kind === "pdf").length, docx: documents.docs.filter((d) => d.kind === "docx").length },
      discover: { processes: processes.length, cases: processes.reduce((a, p) => a + p.cases, 0), rules: rules.length, links: joins.filter((j) => j.origin === "discover").length, joins: joins.length, bottlenecks: bottlenecks.length, summary: optimization.summary },
      graph: { nodes: (graphLayout || graph).nodes.length, edges: (graphLayout || graph).edges.length, concepts: glossary?.terms?.length || 0 },
      twin: { complexes: twin.complexes.length, standing: twin.complexes.filter((c) => c.active).length, wells: twin.wells.length, pipelines: twin.pipelines.length },
      alerts: await alerts(),
      incByYear: await q(`select extract(year from inc_issue_date)::int y, count(*) filter (where inc_enfrc_code='W')::int w, count(*) filter (where inc_enfrc_code='C')::int c, count(*) filter (where inc_enfrc_code='S')::int s from incident_of_noncompliance where inc_issue_date >= date '2000-01-01' group by 1 order by 1`),
      standingByYear: Array.from({ length: 2026 - 1960 + 1 }, (_, i) => 1960 + i).map((y) => ({ y, n: twin.complexes.filter((c) => c.installed && +c.installed.slice(0, 4) <= y && !(c.removed && +c.removed.slice(0, 4) <= y)).length })),
    };
  },
  "/api/sources": async () => ({
    database: { engine: "PostgreSQL 16", name: "gom_operations", tables: SCHEMA.map(({ name, rows, comment, pk, columns }) => ({ name, rows, comment, pk, columns: columns.length })) },
    documents: documents.docs.map((d) => ({ file: d.file, kind: d.kind, type: d.type, pages: d.pages, chars: d.chars, title: d.data?.title, sub: d.type === "incident_report" ? `${d.data.area_code} ${d.data.block_number} ${d.data.structure_name} · ${d.data.occurred}` : d.data?.cfr_reference })),
  }),
  "/api/table": async (u) => {
    const name = u.searchParams.get("name") || "";
    const t = SCHEMA.find((x) => x.name === name);
    if (!t || !IDENT.test(name)) return [404, { error: "unknown table" }];
    const order = t.pk.length ? `order by ${t.pk.join(", ")}` : "";
    const rows = await q(`select * from ${name} ${order} limit 200`);
    return { ...t, data: rows };
  },
  "/api/doc": async (u) => {
    const d = docByFile.get(u.searchParams.get("f") || "");
    if (!d) return [404, { error: "unknown document" }];
    return { ...d, text: (docText.get(d.file) || "").slice(0, 80000) };
  },
  "/api/twin": async () => twin,
  "/api/asset": async (u) => (await asset(u.searchParams.get("cid") || "")) || [404, { error: "unknown complex" }],
  "/api/processes": async () => ({ processes, summary: optimization.summary }),
  "/api/process": async (u) => processDetail(u.searchParams.get("type") || "") || [404, { error: "unknown process" }],
  "/api/rules": async () => ({ rules, joins, decisions: decisions.meaning?.tables || [] }),
  "/api/graph": async (u) => {
    const id = u.searchParams.get("id");
    const s = u.searchParams.get("q");
    if (s && !id) return { matches: findNodes(s, 12) };
    return neighbourhood(id || "complex:147") || [404, { error: "unknown node" }];
  },
  "/api/glossary": async () => glossary || { terms: [] },
  "/api/labels": async () => labels,
  "/api/graph/full": async () => graphLayout || [404, { error: "layout not built" }],
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === "GET" && routes[url.pathname]) {
      const out = await routes[url.pathname](url);
      return Array.isArray(out) ? sendJson(res, out[0], out[1]) : sendJson(res, 200, out);
    }
    if (req.method === "GET" && url.pathname.startsWith("/files/")) {
      const f = decodeURIComponent(url.pathname.slice(7));
      if (!docByFile.has(f)) { res.writeHead(404); return res.end("not found"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Content-Disposition": `${f.endsWith(".pdf") ? "inline" : "attachment"}; filename="${f}"` });
      return fs.createReadStream(path.join(DOCS, f)).pipe(res);
    }
    if (req.method === "GET" && url.pathname === "/ontology.ttl") {
      const p = path.join(DATA, "ontology.ttl");
      if (!fs.existsSync(p)) return sendJson(res, 404, { error: "ontology not built" });
      res.writeHead(200, { "Content-Type": TYPES[".ttl"], "Content-Disposition": "attachment; filename=offshore_operations_ontology.ttl" });
      return res.end(fs.readFileSync(p));
    }
    if (req.method === "POST" && url.pathname === "/api/ask") {
      let body = "";
      for await (const chunk of req) { body += chunk; if (body.length > 200000) break; }
      const { messages } = JSON.parse(body || "{}");
      if (!Array.isArray(messages) || !messages.length) return sendJson(res, 400, { error: "messages required" });
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      if (!client) { send({ type: "error", message: "Claude is not configured: set AWS_PROFILE, AWS_REGION and BEDROCK_OPUS_MODEL in Discovery's .env." }); return res.end(); }
      try { await ask(messages.slice(-12), send); send({ type: "done" }); } catch (err) {
        const msg = err instanceof Anthropic.APIError ? `Claude error ${err.status ?? ""}: ${err.message}` : String(err.message || err);
        console.error(msg); send({ type: "error", message: msg });
      }
      return res.end();
    }
    const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const file = path.resolve(HERE, "public", rel);
    if (!file.startsWith(path.resolve(HERE, "public") + path.sep) || !fs.existsSync(file)) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: String(err.message || err) }); else res.end();
  }
});

loadSchema().then(async () => {
  TABLES = new Set(SCHEMA.map((t) => t.name));
  processes = processList();
  await loadCaseAssets();
}).then(() => server.listen(PORT, "127.0.0.1", () => {
  console.log(`ASCEND Discover · Gulf of Mexico operations  http://127.0.0.1:${PORT}`);
  console.log(`database: ${SCHEMA.length} tables · Discover: ${processes.length} processes, ${rules.length} rules · graph: ${graph.nodes.length} nodes`);
  console.log(`Ask Discover: ${client ? `Claude on Amazon Bedrock (${process.env.AWS_REGION})` : "OFF"}`);
})).catch((e) => { console.error("Postgres not reachable:", e.message); process.exit(1); });
