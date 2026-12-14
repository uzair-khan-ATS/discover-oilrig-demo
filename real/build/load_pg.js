// Load BSEE's public Gulf of Mexico data for one operator's assets into Postgres.
//
//   node load_pg.js            (reads ../raw/x, connection from ../.env)
//
// Tables keep BSEE's own field names. Primary keys are declared where the data has one; foreign
// keys are not declared, as in most operational databases: finding the links is Discover's job.
// Scope: the operator's structures, platform applications and removals, the inspections and
// incidents of noncompliance on its complexes, its wells, pipelines, development-plan sites,
// 2024-2025 monthly production, and the leases they sit on.
const fs = require("fs");
const path = require("path");
const { Client } = require("pg");
const { parse } = require("./csvparse");
const aliases = require("./defs");

const RAW = path.resolve(__dirname, "../raw");
const X = path.join(RAW, "x");
const env = Object.fromEntries(fs.readFileSync(path.resolve(__dirname, "../.env"), "utf8").split(/\r?\n/).filter(Boolean).map((l) => l.split("=")));
const OPERATOR = { names: new Set(["W & T Offshore, Inc.", "W & T Energy VI, LLC", "W & T Offshore, L.L.C."]), nums: new Set(["01284", "03148", "01854"]) };

const snake = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
function date(v) {
  v = (v || "").trim();
  if (!v || /^0+$/.test(v)) return null;
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v);
  if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{4})(\d{2})$/.exec(v);
  if (m) return `${m[1]}-${m[2]}-01`;
  return null;
}
const num = (v) => { v = (v || "").trim(); return v === "" || isNaN(Number(v)) ? null : Number(v); };
// Headerless files: names come from BSEE's field-definition pages.
const headerless = (file, defsPage) => {
  const names = aliases(path.join(RAW, defsPage)).map((a) => snake(a.alias));
  return parse(path.join(X, file), { header: false }).filter((r) => r.length >= names.length - 2)
    .map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? ""])));
};
const headed = (file) => parse(path.join(X, file)).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [snake(k), v])));

// table -> {rows, dates, nums, pk, comment}
const T = {};
function table(name, rows, { dates = [], nums = [], pk = null, comment }) {
  if (!rows.length) throw new Error(`${name}: no rows`);
  const cols = Object.keys(rows[0]);
  const out = rows.map((r) => Object.fromEntries(cols.map((c) => [c, dates.includes(c) ? date(r[c]) : nums.includes(c) ? num(r[c]) : (r[c] === "" ? null : r[c])])));
  T[name] = { cols, rows: out, dates, nums, pk, comment };
}

// ---------------------------------------------------------------- structures (platforms)
const structures = headed("PlatStrucRawData/mv_platstruc_structures.txt").filter((r) => OPERATOR.names.has(r.bus_asc_name));
const complexes = new Set(structures.map((r) => r.complex_id_num));
table("platform_structure", structures, {
  dates: ["install_date", "removal_date", "ste_clrnce_date"], nums: ["water_depth", "latitude", "longitude", "ptfrm_x_location", "ptfrm_y_location"],
  pk: ["complex_id_num", "structure_number"], comment: "Offshore platform structures (BSEE Platform Structures).",
});

// ---------------------------------------------------------------- platform applications and approvals
table("platform_application", headerless("platformapprovalsdelimit.txt", "def_platformAppAppr.html").filter((r) => OPERATOR.nums.has(r.mms_company_num)), {
  dates: ["application_received_date", "platform_expiration_date", "platform_approved_date"], nums: ["water_depth", "surface_n_s_distance", "surface_e_w_distance"],
  comment: "Applications to install a platform and their approval (BSEE Platform Applications and Approvals).",
});

// ---------------------------------------------------------------- structure removals (decommissioning)
table("structure_removal", headerless("platstruremdelimit.txt", "def_platformStrucRem.html").filter((r) => OPERATOR.nums.has(r.mms_company_num)), {
  dates: ["received_date", "final_action_date", "removal_date", "site_clearance_date"], nums: ["water_depth"],
  comment: "Applications to remove a structure and the removal itself (BSEE Structures Removed).",
});

// ---------------------------------------------------------------- inspections and incidents of noncompliance
const incs = headed("PlatStrucRawData/mv_platstruc_platformincs.txt").filter((r) => complexes.has(r.id_number));
incs.forEach((r, i) => (r.inc_record_id = String(i + 1)));
table("incident_of_noncompliance", incs.map(({ inc_record_id, ...r }) => ({ inc_record_id, ...r })), {
  dates: ["inc_issue_date", "insp_date"], nums: ["inc_record_id"], pk: ["inc_record_id"],
  comment: "Incidents of noncompliance (INCs) issued on the operator's complexes during inspections. Enforcement: W warning, C component shut-in, S facility shut-in.",
});
const insp = headed("INCSRawData/mv_incs_inspections_gulf.txt").filter((r) => complexes.has(r.id_number) || OPERATOR.nums.has(r.mms_company_num));
insp.forEach((r, i) => (r.inspection_record_id = String(i + 1)));
table("inspection", insp.map(({ inspection_record_id, ...r }) => ({ inspection_record_id, ...r })), {
  dates: ["insp_end_date"], nums: ["inspection_record_id", "inccount"], pk: ["inspection_record_id"],
  comment: "BSEE inspections of the operator's facilities, with the number of INCs each produced.",
});

// ---------------------------------------------------------------- wells
const wells = headed("BoreholeRawData/mv_boreholes_all.txt").filter((r) => OPERATOR.names.has(r.company_name) || /^W ?& ?T /i.test(r.company_name));
table("well_borehole", wells, {
  dates: ["well_spud_date", "total_depth_date", "borehole_stat_dt"],
  nums: ["bh_total_md", "well_bore_tvd", "well_td_ss", "rkb_elevation", "well_bp_st_kickoff_md", "water_depth", "surf_latitude", "surf_longitude", "botm_latitude", "botm_longitude"],
  pk: ["api_well_number"], comment: "Wellbores: spud, total depth and status (BSEE Borehole).",
});

// ---------------------------------------------------------------- production (2024-2025)
const prod = [];
for (const y of ["2024", "2025"]) {
  for (const r of headerless(`ogora${y}delimit.txt`, "def_ogorA.html")) if (OPERATOR.nums.has(r.operator_num)) prod.push(r);
}
table("monthly_production", prod, {
  dates: ["production_date", "first_production_date"], nums: ["days_on_prod", "monthly_oil_volume", "monthly_gas_volume", "monthly_water_volume", "injection_volume"],
  comment: "Monthly oil, gas and water by completion, 2024-2025 (BSEE OGOR-A). Oil and water in barrels, gas in Mcf.",
});

// ---------------------------------------------------------------- pipelines
const ppl = headerless("pplmastdelimit.txt", "def_pipelineMasters.html").filter((r) => OPERATOR.nums.has(r.row_permittee_code) || OPERATOR.nums.has(r.facil_operator));
table("pipeline_segment", ppl, {
  dates: ["aban_aprv_dt", "aban_date", "approved_date", "ppl_const_date", "last_rev_date", "init_hs_dt", "prpsl_con_dt"],
  nums: ["seg_length", "fed_st_lgth", "recv_maop_prss", "min_wtr_dpth", "max_wtr_dpth", "maop_prss"], pk: ["segment_num"],
  comment: "Pipeline segments: approval, construction, hydrostatic test and abandonment (BSEE Pipeline Masters).",
});

// ---------------------------------------------------------------- leases and development-plan sites
const leases = new Set([...structures.map((r) => r.lease_number), ...wells.flatMap((r) => [r.surf_lease_number, r.botm_lease_number]), ...prod.map((r) => r.lease_number)].filter(Boolean).map((s) => s.trim()));
table("lease", headed("PlatStrucRawData/mv_platstruc_leases.txt").filter((r) => leases.has(r.lease_number.trim())), {
  pk: ["lease_number"], comment: "Leases the operator's assets sit on, with their status.",
});
const plans = headerless("plandelimit.txt", "def_planSites.html").filter((r) => leases.has((r.surf_lease_num || "").trim()));
plans.forEach((r, i) => (r.plan_site_id = String(i + 1)));
table("plan_site", plans.map(({ plan_site_id, ...r }) => ({ plan_site_id, ...r })), {
  dates: ["site_cancel_dt", "plan_fnl_actn_dt", "plan_sub_recv_dt"], nums: ["plan_site_id", "water_depth", "surf_latitude", "surf_longitude", "surf_x_coord_loc", "surf_y_coord_loc"], pk: ["plan_site_id"],
  comment: "Wells and platforms proposed in exploration and development plans, with the plan's submission and final action.",
});

// ---------------------------------------------------------------- write
(async () => {
  const c = new Client({ host: env.PGHOST, port: +env.PGPORT, database: env.PGDATABASE, user: env.PGUSER, password: env.PGPASSWORD });
  await c.connect();
  for (const [name, t] of Object.entries(T)) {
    const type = (col) => (t.dates.includes(col) ? "date" : t.nums.includes(col) ? (col.endsWith("_id") ? "integer" : "double precision") : "text");
    await c.query(`DROP TABLE IF EXISTS "${name}" CASCADE`);
    await c.query(`CREATE TABLE "${name}" (${t.cols.map((col) => `"${col}" ${type(col)}`).join(", ")}${t.pk ? `, PRIMARY KEY (${t.pk.map((k) => `"${k}"`).join(", ")})` : ""})`);
    await c.query(`COMMENT ON TABLE "${name}" IS ${c.escapeLiteral(t.comment)}`);
    const seen = new Set();
    const rows = t.pk ? t.rows.filter((r) => { const k = t.pk.map((p) => r[p]).join("|"); if (seen.has(k)) return false; seen.add(k); return true; }) : t.rows;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const vals = [];
      const ph = chunk.map((r, j) => `(${t.cols.map((col, k) => { vals.push(r[col]); return `$${j * t.cols.length + k + 1}`; }).join(",")})`).join(",");
      await c.query(`INSERT INTO "${name}" (${t.cols.map((x) => `"${x}"`).join(",")}) VALUES ${ph}`, vals);
    }
    console.log(`${name.padEnd(28)} ${String(rows.length).padStart(6)} rows  ${t.cols.length} columns${t.pk ? `  pk(${t.pk.join(", ")})` : ""}${rows.length < t.rows.length ? `  (${t.rows.length - rows.length} duplicate keys dropped)` : ""}`);
  }
  await c.query("ANALYZE");
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
