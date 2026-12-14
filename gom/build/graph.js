// Knowledge graph and digital-twin geometry, from the live Postgres database and the documents.
//
//   node build/graph.js     -> data/joins.json, data/graph.json, data/twin.json
//
// Every edge between records follows a key the data supports: the links ASCEND Discover mined
// (ocel/decisions.json) and the joins below, each measured here (share of rows that resolve).
// Documents attach only through identifiers grounded in build/structure_docs.js. Wells attach to
// a platform by position: the nearest structure within WELL_RADIUS_KM of the well's surface location.
const fs = require("fs");
const path = require("path");
const { DATA, REAL, DISCOVER_OUT, q, readJson, writeJson, pool } = require("../common");

const WELL_RADIUS_KM = Number(process.env.WELL_RADIUS_KM || 0.5);
const MIN_COVERAGE = 0.7;

// Joins the graph uses beyond Discover's links. Coverage is measured, never assumed.
const JOINS = [
  { child: ["inspection", ["id_number"]], parent: ["platform_structure", ["complex_id_num"]] },
  { child: ["incident_of_noncompliance", ["id_number", "structure_number"]], parent: ["platform_structure", ["complex_id_num", "structure_number"]] },
  { child: ["structure_removal", ["complex_id_number", "structure_number"]], parent: ["platform_structure", ["complex_id_num", "structure_number"]] },
  { child: ["platform_application", ["area_code", "block_number", "structure_name"]], parent: ["platform_structure", ["area_code", "block_number", "structure_name"]] },
  { child: ["pipeline_segment", ["orig_lse_num"]], parent: ["lease", ["lease_number"]] },
  { child: ["pipeline_segment", ["dest_lse_num"]], parent: ["lease", ["lease_number"]] },
  { child: ["pipeline_segment", ["orig_ar_code", "orig_blk_num"]], parent: ["platform_structure", ["area_code", "block_number"]] },
  { child: ["pipeline_segment", ["dest_ar_code", "dest_blk_num"]], parent: ["platform_structure", ["area_code", "block_number"]] },
];

async function coverage({ child: [ct, cc], parent: [pt, pc] }) {
  const notNull = cc.map((c) => `c.${c} is not null`).join(" and ");
  const on = cc.map((c, i) => `p.${pc[i]} = c.${c}`).join(" and ");
  const [r] = await q(`select count(*)::int n, count(*) filter (where exists (select 1 from ${pt} p where ${on}))::int hit
    from ${ct} c where ${notNull}`);
  return { from: `${ct}.${cc.length > 1 ? `(${cc.join(", ")})` : cc[0]}`, to: `${pt}.${pc.length > 1 ? `(${pc.join(", ")})` : pc[0]}`,
    rows: r.n, matched: r.hit, coverage: r.n ? r.hit / r.n : 0, origin: "measured" };
}

function km(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

(async () => {
  // ------------------------------------------------------------------ joins
  const discoverLinks = ((readJson(path.join(DISCOVER_OUT, "ocel", "decisions.json"), {}).links || {}).kept || [])
    .map((k) => ({ from: `${k.child_table}.${k.child_column}`, to: `${k.parent_table}.${k.parent_column}`, origin: "discover", reason: k.reason }));
  for (const l of discoverLinks) {
    const [ct, cc] = l.from.split("."), [pt, pc] = l.to.split(".");
    Object.assign(l, await coverage({ child: [ct, [cc]], parent: [pt, [pc]] }), { origin: "discover" });
  }
  // Discover's links into multi-column keys, from the run's structure.json
  const composite = ((readJson(path.join(DISCOVER_OUT, "structure", "structure.json"), {}).links) || [])
    .filter((l) => l.evidence === "sql_composite_containment");
  for (const l of composite) discoverLinks.push({ ...(await coverage({ child: [l.child_table, l.child_columns], parent: [l.parent_table, l.parent_columns] })), origin: "discover" });
  const fromDiscover = new Set(discoverLinks.map((l) => `${l.from}>${l.to}`));
  const measured = [];
  for (const j of JOINS) { const m = await coverage(j); if (!fromDiscover.has(`${m.from}>${m.to}`)) measured.push(m); }
  const joins = [...discoverLinks, ...measured.filter((m) => m.coverage >= MIN_COVERAGE)];
  writeJson(path.join(DATA, "joins.json"), joins);
  console.log(`joins: ${discoverLinks.length} from Discover, ${measured.filter((m) => m.coverage >= MIN_COVERAGE).length} measured`);

  // ------------------------------------------------------------------ records
  const structures = await q(`select complex_id_num cid, structure_number snum, structure_name name, area_code area,
    block_number block, struc_type_code type, lease_number lease, install_date install, removal_date removal,
    water_depth depth, latitude lat, longitude lon, manned_24_hr_fl manned, field_name_code field from platform_structure`);
  const wells = await q(`select api_well_number api, well_name name, well_name_suffix suffix, surf_lease_number lease,
    botm_lease_number blease, well_spud_date spud, total_depth_date td, borehole_stat_cd status, borehole_stat_dt status_dt,
    well_type_code wtype, water_depth depth, bh_total_md md, surf_latitude lat, surf_longitude lon from well_borehole`);
  const leases = await q("select lease_number lease, lease_status_cd status from lease");
  const pipes = await q(`select segment_num seg, orig_id_name oname, orig_ar_code oarea, orig_blk_num oblock, orig_lse_num olease,
    dest_id_name dname, dest_ar_code darea, dest_blk_num dblock, dest_lse_num dlease, status_code status, prod_code product,
    ppl_size_code size, seg_length len, approved_date approved, ppl_const_date built, aban_date abandoned, maop_prss maop
    from pipeline_segment`);
  const incs = await q(`select id_number cid, structure_number snum, inc_enfrc_code code, count(*)::int n,
    max(inc_issue_date) last from incident_of_noncompliance group by 1,2,3`);
  const incYear = await q(`select id_number cid, extract(year from inc_issue_date)::int y, inc_enfrc_code code, count(*)::int n
    from incident_of_noncompliance where inc_issue_date is not null group by 1,2,3`);
  const insp = await q(`select id_number cid, count(*)::int n, max(insp_end_date) last from inspection group by 1`);
  const removals = await q(`select complex_id_number cid, structure_number snum, received_date received, final_action_date approved,
    removal_date removed, site_clearance_date cleared, proposed_removal_method method from structure_removal`);
  const prod = await q(`select api_well_number api, sum(monthly_oil_volume)::float oil, sum(monthly_gas_volume)::float gas,
    sum(monthly_water_volume)::float water, max(production_date) last from monthly_production group by 1`);
  const docs = readJson(path.join(DATA, "documents.json")).docs.filter((d) => d.data);

  // ------------------------------------------------------------------ graph
  const nodes = new Map(), edges = [];
  const node = (id, kind, label, props = {}) => {
    if (!nodes.has(id)) nodes.set(id, { id, kind, label, props: Object.fromEntries(Object.entries(props).filter(([, v]) => v !== null && v !== undefined && v !== "")) });
    return id;
  };
  const edge = (s, t, type, via) => { if (nodes.has(s) && nodes.has(t)) edges.push({ s, t, type, via }); };

  const complexes = new Map();
  for (const s of structures) {
    const c = complexes.get(s.cid) || { cid: s.cid, structures: [], area: s.area, block: s.block };
    c.structures.push(s);
    complexes.set(s.cid, c);
  }
  for (const c of complexes.values()) {
    const live = c.structures.filter((s) => !s.removal);
    c.label = `${c.area} ${c.block}`;
    c.active = live.length > 0;
    const pts = c.structures.filter((s) => s.lat && s.lon);
    c.lat = pts.length ? pts.reduce((a, s) => a + s.lat, 0) / pts.length : null;
    c.lon = pts.length ? pts.reduce((a, s) => a + s.lon, 0) / pts.length : null;
    c.installed = c.structures.map((s) => s.install).filter(Boolean).sort()[0] || null;
    c.removed = c.active ? null : c.structures.map((s) => s.removal).filter(Boolean).sort().pop() || null;
    node(`complex:${c.cid}`, "complex", c.label, { complex_id: c.cid, structures: c.structures.length, active: c.active, installed: c.installed, removed: c.removed, water_depth_ft: c.structures[0].depth });
  }
  for (const s of structures) {
    node(`structure:${s.cid}/${s.snum}`, "structure", `${s.area} ${s.block} ${s.name}`, { type: s.type, installed: s.install, removed: s.removal, water_depth_ft: s.depth, manned: s.manned === "Y" });
    edge(`structure:${s.cid}/${s.snum}`, `complex:${s.cid}`, "PART_OF", "platform_structure.complex_id_num");
  }
  for (const l of leases) node(`lease:${l.lease}`, "lease", l.lease, { status: l.status });
  for (const s of structures) if (s.lease) edge(`structure:${s.cid}/${s.snum}`, `lease:${s.lease}`, "ON_LEASE", "platform_structure.lease_number");

  const prodBy = new Map(prod.map((p) => [p.api, p]));
  const located = structures.filter((s) => s.lat && s.lon);
  let wellsAtPlatform = 0;
  for (const w of wells) {
    const p = prodBy.get(w.api);
    node(`well:${w.api}`, "well", `${w.name}${w.suffix ? " " + w.suffix : ""} · ${w.api}`, { status: w.status, spud: w.spud, total_depth_date: w.td, measured_depth_ft: w.md, oil_bbl_2024_25: p ? Math.round(p.oil) : null, gas_mcf_2024_25: p ? Math.round(p.gas) : null });
    if (w.lease) edge(`well:${w.api}`, `lease:${w.lease}`, "SURFACE_LEASE", "well_borehole.surf_lease_number");
    if (w.blease && w.blease !== w.lease) edge(`well:${w.api}`, `lease:${w.blease}`, "BOTTOM_LEASE", "well_borehole.botm_lease_number");
    if (w.lat && w.lon) {
      let best = null, bd = Infinity;
      for (const s of located) { const d = km([w.lat, w.lon], [s.lat, s.lon]); if (d < bd) { bd = d; best = s; } }
      if (best && bd <= WELL_RADIUS_KM) {
        w.complex = best.cid;
        edge(`well:${w.api}`, `structure:${best.cid}/${best.snum}`, "DRILLED_FROM", `surface location ${Math.round(bd * 1000)} m away`);
        wellsAtPlatform++;
      }
    }
  }
  const complexesAt = (area, block) => [...complexes.values()].filter((c) => c.area === area && c.block === block);
  for (const p of pipes) {
    node(`pipeline:${p.seg}`, "pipeline", `Segment ${p.seg}`, { status: p.status, product: p.product, size_in: p.size, length_ft: p.len, from: p.oname, to: p.dname, approved: p.approved, abandoned: p.abandoned, maop_psi: p.maop });
    for (const c of complexesAt(p.oarea, p.oblock)) edge(`pipeline:${p.seg}`, `complex:${c.cid}`, "FROM", "pipeline_segment.(orig_ar_code, orig_blk_num)");
    for (const c of complexesAt(p.darea, p.dblock)) edge(`pipeline:${p.seg}`, `complex:${c.cid}`, "TO", "pipeline_segment.(dest_ar_code, dest_blk_num)");
    if (p.olease) edge(`pipeline:${p.seg}`, `lease:${p.olease}`, "FROM_LEASE", "pipeline_segment.orig_lse_num");
    if (p.dlease && p.dlease !== p.olease) edge(`pipeline:${p.seg}`, `lease:${p.dlease}`, "TO_LEASE", "pipeline_segment.dest_lse_num");
  }
  // Documents and what they name.
  for (const d of docs) {
    const r = d.data;
    if (d.type === "incident_report") {
      const id = node(`doc:${d.file}`, "incident_report", r.title, { occurred: r.occurred, injuries: r.injuries, cost_usd: r.cost_usd, event_types: r.event_types.join(", "), file: d.file });
      for (const s of (d.grounded.facility || {}).structures || []) edge(id, `structure:${s.complex_id_num}/${s.structure_number}`, "AT", "area, block and structure named in the report");
      if (d.grounded.lease) edge(id, `lease:${d.grounded.lease}`, "ON_LEASE", "lease named in the report");
      const cid = (d.grounded.facility || {}).complex_id_num;
      r.equipment.forEach((e) => { const eid = node(`equipment:${cid}:${e.toLowerCase()}`, "equipment", e, { complex_id: cid }); edge(id, eid, "INVOLVES", "named in the report"); if (cid) edge(eid, `complex:${cid}`, "LOCATED_AT", "report's facility"); });
      r.causes.forEach((c, i) => { const cid2 = node(`cause:${d.file}:${i}`, "cause", c.cause, { kind: c.kind }); edge(id, cid2, c.kind === "root" ? "ROOT_CAUSE" : "CONTRIBUTING_CAUSE", "investigation findings"); });
    } else {
      const id = node(`regulation:${r.omb_control_number}`, "regulation", `${r.cfr_reference} · ${r.title}`, { scope: r.scope, burden_hours: r.annual_burden_hours, responses: r.annual_responses, file: d.file });
      for (const t of d.grounded.tables) { node(`table:${t}`, "table", t); edge(id, `table:${t}`, "GOVERNS", "regulation's records"); }
    }
  }
  // Each record kind is an instance of its table.
  const kindTable = { complex: "platform_structure", structure: "platform_structure", lease: "lease", well: "well_borehole", pipeline: "pipeline_segment" };
  for (const t of new Set(Object.values(kindTable))) node(`table:${t}`, "table", t);
  const g = { nodes: [...nodes.values()], edges };
  writeJson(path.join(DATA, "graph.json"), g);
  const byKind = {};
  for (const n of g.nodes) byKind[n.kind] = (byKind[n.kind] || 0) + 1;
  console.log("graph:", g.nodes.length, "nodes", edges.length, "edges", JSON.stringify(byKind), `wells at a platform: ${wellsAtPlatform}`);

  // ------------------------------------------------------------------ twin
  const incBy = new Map(), incYearBy = new Map(), inspBy = new Map(insp.map((r) => [r.cid, r]));
  for (const r of incs) { const o = incBy.get(r.cid) || { W: 0, C: 0, S: 0, last: null }; if (r.code) o[r.code] += r.n; if (!o.last || r.last > o.last) o.last = r.last; incBy.set(r.cid, o); }
  for (const r of incYear) { const o = incYearBy.get(r.cid) || {}; (o[r.y] ||= { W: 0, C: 0, S: 0 }); if (r.code) o[r.y][r.code] += r.n; incYearBy.set(r.cid, o); }
  const remBy = new Map(removals.map((r) => [`${r.cid}/${r.snum}`, r]));
  const docsBy = new Map();
  for (const d of docs) { const cid = d.type === "incident_report" && (d.grounded.facility || {}).complex_id_num; if (cid) (docsBy.get(cid) || docsBy.set(cid, []).get(cid)).push({ file: d.file, title: d.data.title, occurred: d.data.occurred }); }
  const pos = (area, block) => { const cs = complexesAt(area, block).filter((c) => c.lat); return cs.length ? [cs[0].lat, cs[0].lon] : null; };
  const twin = {
    complexes: [...complexes.values()].filter((c) => c.lat).map((c) => ({
      cid: c.cid, label: c.label, lat: +c.lat.toFixed(5), lon: +c.lon.toFixed(5), active: c.active, installed: c.installed, removed: c.removed,
      depth: c.structures[0].depth, field: c.structures[0].field,
      structures: c.structures.map((s) => ({ snum: s.snum, name: s.name, type: s.type, install: s.install, removal: s.removal, manned: s.manned === "Y", removalApp: remBy.get(`${s.cid}/${s.snum}`) || null })),
      inc: incBy.get(c.cid) || { W: 0, C: 0, S: 0, last: null }, incByYear: incYearBy.get(c.cid) || {},
      inspections: (inspBy.get(c.cid) || {}).n || 0, lastInspection: (inspBy.get(c.cid) || {}).last || null,
      docs: docsBy.get(c.cid) || [], wells: wells.filter((w) => w.complex === c.cid).length,
    })),
    wells: wells.filter((w) => w.lat && w.lon).map((w) => ({ api: w.api, name: w.name, lat: +w.lat.toFixed(5), lon: +w.lon.toFixed(5), spud: w.spud, td: w.td, status: w.status, statusDt: w.status_dt, complex: w.complex || null, producing: prodBy.has(w.api) })),
    pipelines: pipes.map((p) => ({ seg: p.seg, a: pos(p.oarea, p.oblock), b: pos(p.darea, p.dblock), status: p.status, product: p.product, from: p.oname, to: p.dname, built: p.built || p.approved, abandoned: p.abandoned }))
      .filter((p) => p.a && p.b && (p.a[0] !== p.b[0] || p.a[1] !== p.b[1])),
  };
  const land = readJson(path.join(REAL, "geo", "gulf_land.json"));
  twin.land = land.rings;
  writeJson(path.join(DATA, "twin.json"), twin);
  console.log("twin:", twin.complexes.length, "complexes,", twin.wells.length, "wells,", twin.pipelines.length, "pipelines drawn");
  await pool.end();
})();
