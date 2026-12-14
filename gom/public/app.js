// ASCEND Discover · Gulf of Mexico operations. Every view reads the server's API: the live Postgres
// database, the structured documents, Discover's output and the context graph.
{
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (parent) parent.appendChild(e); return e; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n) => (n == null || Number.isNaN(n) ? "–" : Number(n).toLocaleString("en-US"));
const get = async (u) => (await fetch(u)).json();
const yearOf = (d) => (d ? Number(String(d).slice(0, 4)) : null);
const human = (s) => String(s).replace(/_/g, " ");
const DAY = 864e5;
const dur = (ms) => { const d = ms / DAY; return d >= 730 ? `${(d / 365.25).toFixed(1)} yr` : d >= 60 ? `${Math.round(d / 30.44)} mo` : d >= 2 ? `${Math.round(d)} d` : `${Math.round(d * 24)} h`; };
const pct = (x) => `${Math.round(x * 100)}%`;
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const quant = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const CODE = { W: "Warning", C: "Component shut-in", S: "Facility shut-in" };

const loaded = {};
let OV, TW, LB = { activities: {}, processes: {} };
const actName = (a) => LB.activities[a] || human(String(a).split(".").pop().replace(/#.*/, ""));
const procName = (t) => (LB.processes[t] || {}).name || human(t);
function go(view) {
  $$("nav button[data-view]").forEach((x) => x.classList.toggle("on", x.dataset.view === view));
  $$(".view").forEach((v) => v.classList.toggle("on", v.id === view));
  if (view !== "graph" && GX) GX.pause();
  if (!loaded[view] && INIT[view]) { loaded[view] = true; INIT[view](); }
  window.scrollTo(0, 0);
}
$$("nav button[data-view]").forEach((b) => b.addEventListener("click", () => go(b.dataset.view)));
$("#nav-search").addEventListener("click", () => { go("graph"); setTimeout(() => $("#g-q").focus(), 50); });
const figs = (list) => list.map((f) => `<div class="fg ${f.cls || ""}"><span>${esc(f.l)}</span><b>${esc(f.v)}</b></div>`).join("");
const twinData = async () => (TW ||= await get("/api/twin"));

// ======================================================================= overview
async function initHome() {
  [OV, LB] = await Promise.all([get("/api/overview"), get("/api/labels")]);
  const tw = await twinData();
  const t = OV.twin, a = OV.alerts;
  const idle = new Set((a.find((x) => x.assets && x.assets.length) || {}).assets || []);
  $("#h-title").textContent = `${a.length} decisions need attention across ${t.standing} standing platform complexes`;
  $("#h-sub").textContent = `W&T Offshore's Gulf of Mexico estate, read live from the operations database and joined to ${OV.sources.pdf} incident investigations and ${OV.sources.docx} regulations.`;
  const inc = OV.incByYear, last = inc.filter((r) => r.y <= 2025).pop() || {}, prev = inc.find((r) => r.y === last.y - 1) || {};
  $("#h-figs").innerHTML = figs([
    { v: t.standing, l: "complexes standing" }, { v: num(t.wells), l: "wells" },
    { v: idle.size, l: "standing, no production", cls: "alert" },
    { v: `${last.c - prev.c >= 0 ? "+" : ""}${Math.round(((last.c - prev.c) / Math.max(1, prev.c)) * 100)}%`, l: `component shut-ins ${last.y}`, cls: "alert" },
  ]);
  // enforcement chart
  const prior = inc.filter((r) => r.y < last.y), peak = prior.reduce((m, r) => (r.c > m.c ? r : m), { c: -1 });
  $("#inc-title").textContent = last.c > peak.c ? `Component shut-ins reached ${last.c} in ${last.y}, the most this century` : `Component shut-ins: ${last.c} in ${last.y}, against ${prev.c} the year before`;
  drawIncChart($("#inc-fig svg"), inc);
  const standing = tw.complexes.filter((c) => c.active);
  $("#est-title").textContent = `${idle.size} of ${standing.length} standing complexes produced nothing in 2024–25`;
  drawEstate($("#est-fig svg"), tw, idle);
  $("#alerts").innerHTML = a.map((w, i) => `<div class="al"><div><div class="v">${esc(w.value)}</div><span class="lv"><i style="background:${w.level === "critical" ? "var(--red)" : w.level === "high" ? "var(--amber)" : "var(--grey)"}"></i>${w.level === "critical" ? "Critical" : w.level === "high" ? "High" : "Watch"}</span></div>
    <div><h4>${esc(w.title)}</h4><p>${esc(w.detail)}</p><small>From ${esc(w.source)}</small></div>
    <div class="acts">${w.assets && w.assets.length ? `<button class="btn" data-twin="${i}">Show on map</button>` : ""}<button class="btn primary" data-ask="${i}">Ask why</button></div></div>`).join("");
  $$("[data-ask]").forEach((b) => b.addEventListener("click", () => { go("ask"); askQ(a[b.dataset.ask].question); }));
  $$("[data-twin]").forEach((b) => b.addEventListener("click", () => showOnTwin({ complexes: new Set(a[b.dataset.twin].assets), label: a[b.dataset.twin].title })));
  const d = OV.discover, g = OV.graph, s = OV.sources;
  $("#lineage").innerHTML = [
    ["sources", "Sources", `${s.tables} tables`, `${num(s.rows)} rows in PostgreSQL · ${s.pdf} PDF · ${s.docx} Word`],
    ["process", "Discover", `${d.processes} processes`, `${d.links} links found · ${num(d.rules)} rules`],
    ["graph", "Enterprise context", `${num(g.nodes)} nodes`, `${num(g.edges)} relationships · ${g.concepts} concepts`],
    ["ask", "Agent", OV.agent.ready ? "Live" : "Off", "Claude, answering from all of it with sources"],
  ].map(([v, h, b, s2]) => `<div class="lin" data-v="${v}"><h5>${h}</h5><b>${esc(b)}</b><span>${esc(s2)}</span></div>`).join("");
  $$(".lin").forEach((e) => e.addEventListener("click", () => go(e.dataset.v)));
  $("#agent-alert").onclick = () => liveAlert(a.map((x) => x.title));
  $("#status").innerHTML = `<span class="av">WT</span><div><b>W&amp;T Offshore</b><small><span class="live" style="${OV.agent.ready ? "" : "background:var(--red)"}"></span>${OV.agent.ready ? "Agent live" : "Agent off"} · Gulf of Mexico</small></div>`;
}
function sized(svg) { const r = svg.getBoundingClientRect(); return [Math.max(300, r.width), Math.max(200, r.height)]; }
function drawIncChart(svg, rows) {
  const draw = () => {
    const [W, H] = sized(svg); svg.innerHTML = ""; svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const L = 34, R = 8, T = 10, B = 26, n = rows.length, bw = (W - L - R) / n;
    const max = Math.max(...rows.map((r) => r.w + r.c + r.s)), top = Math.ceil(max / 50) * 50;
    const Y = (v) => H - B - (v / top) * (H - T - B);
    for (let v = 0; v <= top; v += top / 4) { el("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: "#f1f5f9" }, svg); const t = el("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end", "font-size": 11, fill: "#64748b" }, svg); t.textContent = v; }
    rows.forEach((r, i) => {
      const x = L + i * bw + bw * 0.14, w = bw * 0.72; let y0 = 0;
      for (const [k, c] of [["s", "#d9673f"], ["c", "#c98a2b"], ["w", "#b7dbf7"]]) { const h = (r[k] / top) * (H - T - B); el("rect", { x, y: Y(y0) - h, width: w, height: Math.max(0, h), fill: c }, svg); y0 += r[k]; }
      if ((r.y % 5 === 0 && n - 1 - i > 1) || i === n - 1) { const t = el("text", { x: x + w / 2, y: H - 8, "text-anchor": "middle", "font-size": 11, fill: "#64748b" }, svg); t.textContent = i === n - 1 && r.y >= 2026 ? `${r.y} YTD` : r.y; }
    });
  };
  draw(); new ResizeObserver(draw).observe(svg.parentElement);
}
function projector(tw, W, H, pad = 0.4) {
  const pts = tw.complexes.map((c) => [c.lat, c.lon]);
  const la = pts.map((p) => p[0]).sort((a, b) => a - b), lo = pts.map((p) => p[1]).sort((a, b) => a - b);
  const q = (a, f) => a[Math.floor(f * (a.length - 1))];
  let minLat = q(la, 0.01) - pad, maxLat = q(la, 0.99) + pad, minLon = q(lo, 0.01) - pad, maxLon = q(lo, 0.99) + pad;
  const k = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const s = Math.min(W / ((maxLon - minLon) * k), H / (maxLat - minLat));
  const ox = (W - (maxLon - minLon) * k * s) / 2, oy = (H - (maxLat - minLat) * s) / 2;
  return (lat, lon) => [ox + (lon - minLon) * k * s, oy + (maxLat - lat) * s];
}
function drawEstate(svg, tw, idle) {
  const draw = () => {
    const [W, H] = sized(svg); svg.innerHTML = ""; svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const P = projector(tw, W, H);
    el("rect", { width: W, height: H, fill: "#d9ecfb", rx: 6 }, svg);
    for (const ring of tw.land) el("path", { d: "M" + ring.map(([lo, la]) => P(la, lo).map((v) => v.toFixed(1)).join(",")).join("L") + "Z", fill: "#f8fafc", stroke: "#cbd5e1", "stroke-width": 0.6 }, svg);
    for (const c of tw.complexes.filter((x) => x.active)) { const [x, y] = P(c.lat, c.lon); el("circle", { cx: x, cy: y, r: idle.has(c.cid) ? 4.5 : 3.2, fill: idle.has(c.cid) ? "#d9673f" : "#2779c2", stroke: "#fff", "stroke-width": 1 }, svg); }
  };
  draw(); new ResizeObserver(draw).observe(svg.parentElement);
}

// ======================================================================= data sources
const ERD_POS = { inspection: [20, 20], incident_of_noncompliance: [20, 180], structure_removal: [20, 360], platform_application: [20, 530],
  platform_structure: [500, 130], pipeline_segment: [500, 420], lease: [980, 30], well_borehole: [980, 180], monthly_production: [980, 360], plan_site: [980, 530] };
const parseRef = (s) => { const i = s.indexOf("."); return { t: s.slice(0, i), cols: s.slice(i + 1).replace(/[()]/g, "").split(",").map((x) => x.trim()) }; };
async function initSources() {
  const [src, rr] = await Promise.all([get("/api/sources"), get("/api/rules")]);
  const rows = src.database.tables.reduce((a, t) => a + t.rows, 0);
  const disc = rr.joins.filter((j) => j.origin === "discover").length;
  $("#s-sub").textContent = `One live PostgreSQL database of BSEE records for W&T Offshore, and the documents that explain them. The database declares no foreign keys. Discover found ${disc} links on its own; we added ${rr.joins.length - disc} weaker joins (74–89% of rows match) that fall below its 95% bar.`;
  $("#s-figs").innerHTML = figs([{ v: src.database.tables.length, l: "tables" }, { v: num(rows), l: "rows" }, { v: src.documents.filter((d) => d.kind === "pdf").length, l: "PDF reports" }, { v: src.documents.filter((d) => d.kind === "docx").length, l: "Word documents" }]);
  drawErd(src.database.tables, rr.joins);
  openTable("platform_structure");
  const group = (type, title) => `<div class="dg"><h4>${title}</h4>${src.documents.filter((d) => d.type === type).map((d) => `<div class="doc" data-f="${esc(d.file)}"><span class="ext ${d.kind}">${d.kind.toUpperCase()}</span><b>${esc(d.title || d.file)}</b><span>${esc(d.sub || "")}</span></div>`).join("")}</div>`;
  $("#doc-list").innerHTML = group("incident_report", "Incident investigations") + group("regulation", "Regulatory supporting statements");
  $$(".doc").forEach((e) => e.addEventListener("click", () => openDoc(e.dataset.f)));
  $$("#s-tabs button").forEach((b) => b.addEventListener("click", () => {
    $$("#s-tabs button").forEach((x) => x.classList.toggle("on", x === b));
    $("#s-db").hidden = b.dataset.t !== "db"; $("#s-docs").hidden = b.dataset.t !== "docs";
    if (b.dataset.t === "docs" && !$(".doc.on")) openDoc(src.documents.find((d) => d.type === "incident_report").file);
  }));
}
function drawErd(tables, joins) {
  const svg = $("#erd"); svg.innerHTML = "";
  const W = 240, RH = 18, HEAD = 30;
  const used = {};
  for (const j of joins) for (const r of [parseRef(j.from), parseRef(j.to)]) { (used[r.t] ||= new Set()); r.cols.forEach((c) => used[r.t].add(c)); }
  const box = {};
  tables.forEach((t, i) => { const p = ERD_POS[t.name] || [20 + (i % 4) * 300, 700]; const cols = [...new Set([...t.pk, ...(used[t.name] || [])])]; box[t.name] = { x: p[0], y: p[1], cols, t, h: HEAD + 8 + cols.length * RH + (t.columns > cols.length ? RH : 0) }; });
  const H = Math.max(...Object.values(box).map((b) => b.y + b.h)) + 16;
  svg.setAttribute("viewBox", `0 0 1240 ${H}`); svg.style.height = `${H}px`;
  const rowY = (b, c) => b.y + HEAD + 4 + Math.max(0, b.cols.indexOf(c)) * RH + RH / 2;
  const gE = el("g", {}, svg);
  joins.forEach((j, idx) => {
    const a = parseRef(j.from), b = parseRef(j.to), A = box[a.t], B = box[b.t];
    if (!A || !B) return;
    const ya = rowY(A, a.cols[0]), yb = rowY(B, b.cols[0]);
    let d;
    if (Math.abs(A.x - B.x) < 50) { const left = A.x > 620, x = left ? A.x : A.x + W, bow = (left ? -1 : 1) * (36 + (idx % 3) * 16); d = `M${x},${ya} C${x + bow},${ya} ${x + bow},${yb} ${x},${yb}`; }
    else { const right = B.x > A.x, x0 = right ? A.x + W : A.x, x1 = right ? B.x : B.x + W, m = (x0 + x1) / 2; d = `M${x0},${ya} C${m},${ya} ${m},${yb} ${x1},${yb}`; }
    const disc = j.origin === "discover";
    const p = el("path", { d, fill: "none", stroke: disc ? "#2779c2" : "#94a3b8", "stroke-width": 1.5, "stroke-dasharray": disc ? "" : "5 4" }, gE);
    el("title", {}, p).textContent = `${j.from} → ${j.to}\n${num(j.matched)} of ${num(j.rows)} rows resolve (${pct(j.coverage)})\n${disc ? "Mined by ASCEND Discover" : "Measured on the data"}`;
    const end = d.trim().split(" ").pop().split(",");
    el("circle", { cx: end[0], cy: end[1], r: 3, fill: disc ? "#2779c2" : "#94a3b8" }, gE);
  });
  for (const b of Object.values(box)) {
    const g = el("g", { class: "tb", "data-t": b.t.name }, svg);
    el("rect", { class: "bx", x: b.x, y: b.y, width: W, height: b.h, rx: 8, fill: "#fff", stroke: "#e2e8f0" }, g);
    el("path", { d: `M${b.x},${b.y + HEAD} V${b.y + 8} a8,8 0 0 1 8,-8 H${b.x + W - 8} a8,8 0 0 1 8,8 V${b.y + HEAD} Z`, fill: "#eef2ff" }, g);
    el("line", { x1: b.x, x2: b.x + W, y1: b.y + HEAD, y2: b.y + HEAD, stroke: "#e2e8f0" }, g);
    const tt = el("text", { x: b.x + 12, y: b.y + 20, "font-size": 13, "font-weight": 600, fill: "#0f172a" }, g); tt.textContent = b.t.name;
    const tr = el("text", { x: b.x + W - 12, y: b.y + 20, "font-size": 11.5, fill: "#64748b", "text-anchor": "end" }, g); tr.textContent = b.t.name.length > 20 ? num(b.t.rows) : `${num(b.t.rows)} rows`;
    b.cols.forEach((c, i) => {
      const y = b.y + HEAD + 4 + i * RH + 13, key = b.t.pk.includes(c);
      if (key) { const k = el("text", { x: b.x + 12, y, "font-size": 10, "font-weight": 700, fill: "#2779c2" }, g); k.textContent = "PK"; }
      const t = el("text", { x: b.x + 36, y, "font-size": 12, fill: key ? "#0f172a" : "#475569", "font-family": "Consolas, monospace", "font-weight": key ? 600 : 400 }, g); t.textContent = c;
    });
    if (b.t.columns > b.cols.length) { const t = el("text", { x: b.x + 36, y: b.y + HEAD + 4 + b.cols.length * RH + 13, "font-size": 11.5, fill: "#94a3b8" }, g); t.textContent = `${b.t.columns - b.cols.length} more columns`; }
    g.addEventListener("click", () => openTable(b.t.name));
  }
}
async function openTable(name) {
  $$("#erd .tb").forEach((g) => g.classList.toggle("on", g.dataset.t === name));
  const t = await get(`/api/table?name=${encodeURIComponent(name)}`);
  const cols = t.columns.map((c) => c.name);
  $("#table-view").innerHTML = `<div class="tvh"><div><h3>${esc(t.name)}</h3><p>${esc(t.comment || "")}</p></div><span class="muted">${num(t.rows)} rows · ${cols.length} columns · key ${esc(t.pk.join(" + ") || "none declared")} · first ${t.data.length} rows, live</span></div>
    <div class="tablewrap"><table class="data"><thead><tr>${t.columns.map((c) => `<th class="${t.pk.includes(c.name) ? "k" : ""}" title="${esc(c.type)}">${esc(c.name)}</th>`).join("")}</tr></thead>
    <tbody>${t.data.map((r) => `<tr>${cols.map((c) => (r[c] == null ? `<td class="n">null</td>` : `<td title="${esc(r[c])}">${esc(r[c])}</td>`)).join("")}</tr>`).join("")}</tbody></table></div>`;
}
async function openDoc(file) {
  if (!loaded.sources) { loaded.sources = true; go("sources"); await initSources(); } else go("sources");
  $$("#s-tabs button").forEach((x) => x.classList.toggle("on", x.dataset.t === "docs"));
  $("#s-db").hidden = true; $("#s-docs").hidden = false;
  $$(".doc").forEach((e) => e.classList.toggle("on", e.dataset.f === file));
  const d = await get(`/api/doc?f=${encodeURIComponent(file)}`), r = d.data;
  let h;
  if (d.type === "incident_report") {
    const fac = d.grounded.facility;
    h = `<h2>${esc(r.title)}</h2><div class="muted">${esc(r.area_code)} ${esc(r.block_number)} ${esc(r.structure_name)} · ${esc(r.occurred)} · ${esc(r.operation)}</div>
      <div class="facts"><div><span>Facility</span><b>${esc(r.area_code)} ${esc(r.block_number)} ${esc(r.structure_name)}</b></div><div><span>Lease</span><b>${esc(r.lease_number || "–")}</b></div><div><span>Injuries</span><b>${r.injuries ?? "–"}</b></div><div><span>Damage</span><b>${r.cost_usd ? "$" + num(Math.round(r.cost_usd)) : "–"}</b></div></div>
      <div>${r.event_types.map((x) => `<span class="pill red">${esc(x)}</span>`).join("")}${fac ? `<span class="pill green">Linked to complex ${esc(fac.complex_id_num || "")} in the database</span>` : ""}${d.grounded.lease ? `<span class="pill green">Lease ${esc(d.grounded.lease)} confirmed</span>` : ""}</div>
      <p>${esc(r.summary)}</p>
      <div class="cols2"><div><h4>What happened</h4><ol class="seq">${r.sequence.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div>
      <div><h4>Causes</h4>${r.causes.map((c) => `<div class="row"><span><span class="pill ${c.kind === "root" ? "red" : "amber"}">${c.kind}</span></span><span>${esc(c.cause)}${c.theme ? `<br><span class="muted" style="font-size:12.5px">${esc(c.theme)}</span>` : ""}</span></div>`).join("")}
      <h4>Corrective actions</h4>${r.actions.map((x) => `<div class="row"><span><span class="pill green">action</span></span><span>${esc(x)}</span></div>`).join("")}
      ${r.incs_issued.length ? `<h4>INCs issued</h4>${r.incs_issued.map((x) => `<div class="row"><span class="code">${esc(x.code)}</span><span>${esc(x.text)}</span></div>`).join("")}` : ""}</div></div>
      <h4>Equipment named</h4><div>${r.equipment.map((x) => `<span class="pill">${esc(x)}</span>`).join("")}</div>
      <div class="acts">${fac && fac.complex_id_num ? `<button class="btn" id="d-twin">Show on estate map</button>` : ""}<button class="btn" id="d-graph">Open in knowledge graph</button></div>
      <h4>Original report</h4><iframe src="/files/${encodeURIComponent(d.file)}#view=FitH" title="Original report"></iframe>`;
  } else {
    h = `<h2>${esc(r.cfr_reference)} · ${esc(r.title)}</h2><div class="muted">OMB control number ${esc(r.omb_control_number)} · ${esc(r.respondents)}</div>
      <div class="facts"><div><span>Annual burden</span><b>${r.annual_burden_hours ? num(r.annual_burden_hours) + " h" : "–"}</b></div><div><span>Annual responses</span><b>${num(r.annual_responses)}</b></div><div><span>Obligations</span><b>${r.obligations.length}</b></div><div><span>Tables governed</span><b>${d.grounded.tables.length}</b></div></div>
      <p>${esc(r.scope)}</p><div>${d.grounded.tables.map((x) => `<span class="pill blue">${esc(x)}</span>`).join("")}</div>
      <h4>Obligations on the operator</h4>${r.obligations.map((o) => `<div class="row"><span class="code">§ ${esc(o.section)}</span><span>${esc(o.requirement)} <span class="pill">${esc(o.kind)}</span></span></div>`).join("")}
      <div class="acts"><a class="btn" href="/files/${encodeURIComponent(d.file)}">Download the Word document</a><button class="btn" id="d-graph">Open in knowledge graph</button></div>`;
  }
  $("#doc-view").innerHTML = h; $("#doc-view").scrollTop = 0;
  $("#d-twin")?.addEventListener("click", () => { go("twin"); selectAsset(d.grounded.facility.complex_id_num); });
  $("#d-graph")?.addEventListener("click", () => openGraph(d.type === "incident_report" ? `doc:${d.file}` : `regulation:${r.omb_control_number}`));
}

// ======================================================================= estate map
let T = null, twinYear = 2026, twinFilter = null, selectedCid = null, A_TL = null, playing = false;
async function initTwin() {
  const tw = await twinData();
  const svg = $("#twin-map"); svg.innerHTML = "";
  const W = 1000, H = 640;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const P = projector(tw, W, H, 0.25);
  const land = el("g", {}, svg);
  for (const ring of tw.land) el("path", { d: "M" + ring.map(([lo, la]) => P(la, lo).map((v) => v.toFixed(1)).join(",")).join("L") + "Z", fill: "#f8fafc", stroke: "#cbd5e1", "stroke-width": 0.7 }, land);
  T = { svg, W, H, vb: [0, 0, W, H], pipes: el("g", {}, svg), wells: el("g", {}, svg), cx: el("g", {}, svg), inv: el("g", {}, svg) };
  for (const p of tw.pipelines) { const [x1, y1] = P(...p.a), [x2, y2] = P(...p.b); p.el = el("line", { x1, y1, x2, y2, stroke: "#94a3b8", "stroke-width": 0.8 }, T.pipes); }
  for (const w of tw.wells) { const [x, y] = P(w.lat, w.lon); w.el = el("circle", { cx: x, cy: y, r: 1.2 }, T.wells); }
  for (const c of tw.complexes) {
    const [x, y] = P(c.lat, c.lon);
    c.el = el("circle", { class: "cx", cx: x, cy: y, r: 3.4 + Math.min(4, c.structures.length) }, T.cx);
    el("title", {}, c.el).textContent = `${c.label} · complex ${c.cid} · ${c.structures.length} structure(s)`;
    c.el.addEventListener("click", (e) => { e.stopPropagation(); selectAsset(c.cid); });
    for (const d of c.docs) { d.year = yearOf(d.occurred); d.el = el("rect", { x: x + 6, y: y - 13, width: 7, height: 7, fill: "#d9673f", stroke: "#fff", "stroke-width": 1, transform: `rotate(45 ${x + 9.5} ${y - 9.5})`, cursor: "pointer" }, T.inv); el("title", {}, d.el).textContent = `${d.title} · ${d.occurred}`; d.el.addEventListener("click", () => openDoc(d.file)); }
  }
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), [vx, vy, vw, vh] = T.vb;
    const mx = vx + ((e.clientX - r.left) / r.width) * vw, my = vy + ((e.clientY - r.top) / r.height) * vh;
    const f = e.deltaY < 0 ? 0.8 : 1.25, nw = Math.min(T.W, vw * f), nh = nw * (vh / vw);
    T.vb = [mx - (mx - vx) * (nw / vw), my - (my - vy) * (nh / vh), nw, nh]; svg.setAttribute("viewBox", T.vb.join(" "));
  }, { passive: false });
  let drag = null;
  svg.addEventListener("mousedown", (e) => (drag = [e.clientX, e.clientY, ...T.vb]));
  window.addEventListener("mouseup", () => (drag = null));
  window.addEventListener("mousemove", (e) => { if (!drag) return; const r = svg.getBoundingClientRect(); T.vb = [drag[2] - ((e.clientX - drag[0]) / r.width) * drag[4], drag[3] - ((e.clientY - drag[1]) / r.height) * drag[5], drag[4], drag[5]]; svg.setAttribute("viewBox", T.vb.join(" ")); });
  const zoomBy = (f) => { const [vx, vy, vw, vh] = T.vb, nw = Math.min(T.W, vw * f), nh = nw * (vh / vw); T.vb = [vx + (vw - nw) / 2, vy + (vh - nh) / 2, nw, nh]; svg.setAttribute("viewBox", T.vb.join(" ")); };
  const resetView = () => { T.vb = [0, 0, T.W, T.H]; svg.setAttribute("viewBox", T.vb.join(" ")); };
  $("#tz-in").addEventListener("click", () => zoomBy(0.7));
  $("#tz-out").addEventListener("click", () => zoomBy(1.43));
  $("#tz-reset").addEventListener("click", resetView);
  svg.addEventListener("dblclick", resetView);
  $("#t-year").addEventListener("input", () => setYear(Number($("#t-year").value)));
  $("#t-play").addEventListener("click", play);
  const standing = tw.complexes.filter((c) => c.active).length;
  $("#t-sub").textContent = "Every platform complex, well and pipeline at its real position, rebuilt from the operations database. Replay the estate from 1950: installations, drilling, enforcement, investigations and removals.";
  $("#t-figs").innerHTML = figs([{ v: standing, l: "complexes standing" }, { v: tw.complexes.length - standing, l: "removed" }, { v: num(tw.wells.length), l: "wells" }, { v: tw.pipelines.length, l: "pipelines mapped" }]);
  setYear(twinYear);
  if (!selectedCid) selectAsset("147");
}
function setYear(y) {
  twinYear = y; $("#t-year").value = y; $("#t-clock").textContent = y;
  if (!T) return;
  let standing = 0, wells = 0, incs = 0, pipes = 0;
  const F = twinFilter;
  for (const c of TW.complexes) {
    const shown = yearOf(c.installed) != null && yearOf(c.installed) <= y, removed = c.removed && yearOf(c.removed) <= y;
    const iy = c.incByYear[y] || { W: 0, C: 0, S: 0 }, n = iy.W + iy.C + iy.S;
    if (shown) incs += n; if (shown && !removed) standing++;
    const dim = F && !(F.complexes && F.complexes.has(c.cid));
    c.el.style.display = shown ? "" : "none";
    c.el.setAttribute("fill", removed ? "#fff" : iy.S ? "#d9673f" : n ? "#c98a2b" : "#2779c2");
    c.el.setAttribute("stroke", removed ? "#94a3b8" : c.cid === selectedCid ? "#0f172a" : "#fff");
    c.el.setAttribute("stroke-width", c.cid === selectedCid ? 2.6 : 1.2);
    c.el.setAttribute("opacity", dim ? 0.13 : 1);
    for (const d of c.docs) d.el.style.display = d.year <= y && !dim ? "" : "none";
  }
  for (const w of TW.wells) {
    const on = yearOf(w.spud) != null && yearOf(w.spud) <= y; if (on) wells++;
    const dead = yearOf(w.statusDt) <= y && (w.status === "PA" || w.status === "TA"), hit = F && F.wells && F.wells.has(w.api);
    const dim = F && !hit && !(F.complexes && w.complex && F.complexes.has(w.complex));
    w.el.style.display = on ? "" : "none"; w.el.setAttribute("fill", hit ? "#d9673f" : dead ? "#94a3b8" : "#1baf7a"); w.el.setAttribute("r", hit ? 2.3 : 1.2); w.el.setAttribute("opacity", dim ? 0.1 : 0.85);
  }
  for (const p of TW.pipelines) { const on = yearOf(p.built) != null && yearOf(p.built) <= y && !(p.abandoned && yearOf(p.abandoned) <= y); if (on) pipes++; p.el.style.display = on ? "" : "none"; p.el.setAttribute("opacity", F ? 0.15 : 0.65); }
  $("#t-state").innerHTML = `In <b>${y}</b>: <b>${standing}</b> complexes standing, <b>${num(wells)}</b> wells drilled to date, <b>${pipes}</b> pipelines in service, <b>${incs}</b> INCs issued that year.`;
  if (A_TL) { const x = A_TL.X(y + 0.5); A_TL.cur.setAttribute("x1", x); A_TL.cur.setAttribute("x2", x); }
}
function play() {
  playing = !playing;
  $("#t-play").innerHTML = playing ? `<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>` : `<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>`;
  if (!playing) return;
  let y = twinYear >= 2026 ? 1950 : twinYear;
  const step = () => { if (!playing) return; setYear(y); if (y >= 2026) { playing = false; play(); playing = false; return; } y++; setTimeout(step, 240); };
  step();
}
function showOnTwin(filter) {
  twinFilter = filter; go("twin");
  const fb = $("#t-filter"); fb.hidden = false;
  const nc = filter.complexes ? filter.complexes.size : 0, nw = filter.wells ? filter.wells.size : 0;
  fb.innerHTML = `<span>Showing <b>${esc(filter.label)}</b>: ${[nc ? `${nc} complexes` : "", nw ? `${num(nw)} wells` : ""].filter(Boolean).join(" and ")}</span><button>Clear</button>`;
  fb.querySelector("button").addEventListener("click", () => { twinFilter = null; fb.hidden = true; setYear(twinYear); });
  setYear(twinYear);
}
async function selectAsset(cid) {
  await twinData(); selectedCid = cid; setYear(twinYear);
  const a = await get(`/api/asset?cid=${encodeURIComponent(cid)}`);
  if (a.error) return;
  const standing = a.structures.filter((s) => !s.removal);
  const oil = a.prod.reduce((s, p) => s + (p.oil || 0), 0), gas = a.prod.reduce((s, p) => s + (p.gas || 0), 0);
  $("#asset").innerHTML = `<div class="ah"><h2>${esc(a.label)}</h2><p>Complex ${esc(a.cid)} · ${a.active ? "standing" : `removed ${esc(a.removed || "")}`} · ${num(a.depth)} ft of water</p></div>
    <div>${a.structures.map((s) => `<span class="pill ${s.removal ? "" : "blue"}">${esc(s.name)} · ${esc(s.type || "")} · ${yearOf(s.install) || "?"}${s.removal ? `–${yearOf(s.removal)}` : ""}</span>`).join("")}</div>
    <div class="mini"><div><span>Structures</span><b>${standing.length} of ${a.structures.length}</b></div><div><span>Wells</span><b>${a.wellsList.length}</b></div><div><span>Inspections</span><b>${num(a.inspections)}</b></div>
      <div><span>Warnings</span><b>${a.inc.W}</b></div><div><span>Comp. shut-ins</span><b style="color:var(--amber)">${a.inc.C}</b></div><div><span>Fac. shut-ins</span><b style="color:var(--red)">${a.inc.S}</b></div></div>
    <h3>Lifecycle</h3><svg id="a-tl" style="width:100%"></svg>
    <h3>Production 2024–25</h3>${a.prod.length ? `<svg id="a-prod" style="width:100%;height:64px"></svg><div class="muted" style="font-size:13px"><b style="color:var(--ink)">${num(Math.round(oil))}</b> bbl oil · <b style="color:var(--amber)">${num(Math.round(gas))}</b> mcf gas</div>` : `<div class="muted">No production reported by wells at this complex.</div>`}
    ${a.docs.length ? `<h3>Investigations</h3>${a.docs.map((d) => `<div class="inv" data-f="${esc(d.file)}"><b>${esc(d.title)}</b><small>${esc(d.occurred)} · ${esc([...new Set((d.data?.causes || []).filter((c) => c.kind === "root").map((c) => c.theme).filter(Boolean))].join(", "))}</small></div>`).join("")}` : ""}
    ${a.trace.length ? `<h3>In Discover's processes</h3><div class="plist">${a.trace.map((t) => `<div data-p="${esc(t.type)}"><span>${esc(procName(t.type))}</span><span class="muted">${num(t.cases)} case${t.cases > 1 ? "s" : ""} →</span></div>`).join("")}</div>` : ""}
    <div class="acts"><button class="btn" id="a-graph">Knowledge graph</button><button class="btn primary" id="a-ask">Ask about ${esc(a.label)}</button></div>`;
  $$("#asset .inv").forEach((e) => e.addEventListener("click", () => openDoc(e.dataset.f)));
  $$("#asset [data-p]").forEach((e) => e.addEventListener("click", () => openProcessView(e.dataset.p)));
  $("#a-graph").addEventListener("click", () => openGraph(`complex:${a.cid}`));
  $("#a-ask").addEventListener("click", () => { go("ask"); askQ(`Give me the operational and compliance picture of ${a.label} (complex ${a.cid}): condition, enforcement history, investigations and what to act on.`); });
  drawTimeline(a);
  if (a.prod.length) spark($("#a-prod"), a.prod);
}
function drawTimeline(a) {
  const svg = $("#a-tl"); svg.innerHTML = "";
  const y0 = Math.min(yearOf(a.installed) || 1960, ...a.insp.map((i) => yearOf(i.d) || 9999)) - 1, y1 = 2027;
  const W = 340, L = 82, lanes = [["Structures", 14], ["Inspections", 36], ["INCs", 58], ["Wells spud", 80], ["Investigations", 102]];
  svg.setAttribute("viewBox", `0 0 ${W} 126`);
  const X = (d) => L + ((d - y0) / (y1 - y0)) * (W - L - 4);
  const fy = (s) => 1970 + Date.parse(s) / (365.25 * DAY);
  lanes.forEach(([n, y]) => { const t = el("text", { x: 0, y: y + 4, "font-size": 11, fill: "#64748b" }, svg); t.textContent = n; el("line", { x1: L, x2: W - 4, y1: y, y2: y, stroke: "#f1f5f9" }, svg); });
  for (const s of a.structures) if (s.install) el("line", { x1: X(fy(s.install)), x2: X(s.removal ? fy(s.removal) : 2026.9), y1: 14, y2: 14, stroke: s.removal ? "#94a3b8" : "#2779c2", "stroke-width": 6, "stroke-linecap": "round" }, svg);
  for (const i of a.insp) if (i.d) el("line", { x1: X(fy(i.d)), x2: X(fy(i.d)), y1: 30, y2: 42, stroke: "#94a3b8", "stroke-width": 0.9 }, svg);
  for (const i of a.incs) if (i.d) el("circle", { cx: X(fy(i.d)), cy: 58, r: i.code === "S" ? 3.4 : 2.3, fill: i.code === "S" ? "#d9673f" : i.code === "C" ? "#c98a2b" : "#b7dbf7" }, svg);
  for (const w of a.wellsList) if (w.spud) el("line", { x1: X(fy(w.spud)), x2: X(fy(w.spud)), y1: 74, y2: 86, stroke: "#1baf7a", "stroke-width": 1.1 }, svg);
  for (const d of a.docs) { const x = X(fy(d.occurred)); el("rect", { x: x - 4, y: 98, width: 8, height: 8, fill: "#d9673f", transform: `rotate(45 ${x} 102)` }, svg); }
  for (let yy = Math.ceil(y0 / 10) * 10; yy <= 2020; yy += 10) { const t = el("text", { x: X(yy), y: 123, "font-size": 10.5, fill: "#94a3b8", "text-anchor": "middle" }, svg); t.textContent = yy; }
  A_TL = { X, cur: el("line", { y1: 4, y2: 110, stroke: "#0f172a", "stroke-dasharray": "2 3" }, svg) };
  setYear(twinYear);
}
function spark(svg, prod) {
  const W = 340, H = 64, n = prod.length; svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  for (const [k, c] of [["gas", "#c98a2b"], ["oil", "#0f172a"]]) { const max = Math.max(...prod.map((p) => p[k] || 0)) || 1; el("path", { d: prod.map((p, i) => `${i ? "L" : "M"}${(i / Math.max(1, n - 1)) * (W - 4) + 2},${H - 4 - ((p[k] || 0) / max) * (H - 10)}`).join(""), fill: "none", stroke: c, "stroke-width": 1.8 }, svg); }
}

// ======================================================================= process & what-if
let PR = null, PS = null, SIM = { from: null, to: null, cut: 50 }, PM = null, mode = "freq";
async function initProcess() {
  if (!LB.activities || !Object.keys(LB.activities).length) LB = await get("/api/labels");
  await twinData();
  const r = await get("/api/processes"); PR = r.processes;
  $("#p-list").innerHTML = PR.map((p) => `<button data-t="${esc(p.type)}">${esc(procName(p.type))}<small>${num(p.cases)}</small></button>`).join("");
  $$("#p-list button").forEach((b) => b.addEventListener("click", () => openProcess(b.dataset.t)));
  $$("#p-mode button").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.m; $$("#p-mode button").forEach((x) => x.classList.toggle("on", x === b)); drawMap(); }));
  $("#p-var").addEventListener("input", () => { buildModel(); drawMap(); renderSim(); });
  $("#p-play").addEventListener("click", toggleReplay);
  initMapZoom();
  await openProcess((PR.find((p) => p.type === "structure_removal") || PR[0]).type);
}
async function openProcessView(type) { if (!loaded.process) { loaded.process = true; go("process"); await initProcess(); } else go("process"); openProcess(type); }
async function openProcess(type) {
  stopReplay();
  $$("#p-list button").forEach((b) => b.classList.toggle("on", b.dataset.t === type));
  PS = await get(`/api/process?type=${encodeURIComponent(type)}`);
  // Variants from Discover's cases: the order of activities, repeats of one step collapsed.
  const byVar = new Map();
  for (const c of PS.cases_list) {
    const seq = []; for (const [a] of c.ev) if (seq[seq.length - 1] !== a) seq.push(a);
    const k = seq.join("›"); (byVar.get(k) || byVar.set(k, { seq, cases: [] }).get(k)).cases.push(c);
  }
  PS.vars = [...byVar.values()].sort((a, b) => b.cases.length - a.cases.length);
  const slider = $("#p-var"); slider.max = PS.vars.length; slider.value = PS.vars.length; // every path by default
  SIM = { from: null, to: null, cut: 50 };
  buildModel();
  // Default selection: of the steps most cases go through, the one that holds the most waiting.
  // (A step only a minority takes, such as a cancellation years later, is not the workflow.)
  // A repeat of one activity (a monthly report after the last) is not a step between two activities.
  const steps = [...PM.edges.values()].filter((e) => e.from !== "▶" && e.to !== "■" && e.from !== e.to);
  const worst = steps.filter((e) => e.cases >= PM.cases.length / 2).sort((a, b) => b.totalWait - a.totalWait)[0]
    || steps.sort((a, b) => b.cases - a.cases)[0];
  if (worst) { SIM.from = worst.from; SIM.to = worst.to; }
  const cyc = PS.cases_list.map((c) => c.ev[c.ev.length - 1][1] - c.ev[0][1]).filter((x) => x > 0);
  const p = LB.processes[type] || {};
  $("#p-title").textContent = procName(type);
  $("#p-sub").textContent = `${p.purpose ? p.purpose.replace(/\.$/, "") + ". " : ""}Mined by Discover from the database's own timestamps, with no process model given to it.`;
  $("#p-figs").innerHTML = figs([{ v: num(PS.cases), l: "cases" }, { v: dur(median(cyc)), l: "median cycle" }, { v: dur(quant(cyc, 0.9)), l: "slowest 10% take" }]);
  drawMap(); renderSim();
}
function buildModel() {
  const k = Number($("#p-var").value);
  const vars = PS.vars.slice(0, k);
  const cases = vars.flatMap((v) => v.cases);
  $("#p-var-l").textContent = `${k} of ${PS.vars.length} · ${pct(cases.length / PS.cases_list.length)} of cases`;
  const acts = new Map(), edges = new Map();
  const edge = (f, t) => { const key = `${f}|${t}`; return edges.get(key) || edges.set(key, { from: f, to: t, n: 0, cases: 0, waits: [], totalWait: 0 }).get(key); };
  for (const c of cases) {
    const ev = c.ev;
    edge("▶", ev[0][0]).n++;
    const seen = new Set();
    ev.forEach(([a], i) => { acts.set(a, (acts.get(a) || 0) + 1); if (i) { const e = edge(ev[i - 1][0], a); e.n++; if (!seen.has(e)) { seen.add(e); e.cases++; } const w = ev[i][1] - ev[i - 1][1]; e.waits.push(w); e.totalWait += w; } });
    edge(ev[ev.length - 1][0], "■").n++;
  }
  for (const e of edges.values()) e.med = median(e.waits);
  PM = { cases, acts, edges };
}
function drawMap() {
  const svg = $("#pmap"); svg.innerHTML = "";
  const g = new dagre.graphlib.Graph(); g.setGraph({ rankdir: "TB", nodesep: 46, ranksep: 58, marginx: 30, marginy: 24 }); g.setDefaultEdgeLabel(() => ({}));
  g.setNode("▶", { width: 22, height: 22 }); g.setNode("■", { width: 22, height: 22 });
  for (const a of PM.acts.keys()) g.setNode(a, { width: 214, height: 46 });
  for (const e of PM.edges.values()) if (e.from !== e.to) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const W = g.graph().width, H = g.graph().height;
  // Keep the view while only the selection changes; fit again for a new process, path count or mode.
  const key = `${PS.type}|${$("#p-var").value}|${mode}`;
  PZ.W = W; PZ.H = H; PZ.start = g.node("▶"); PZ.focus = (SIM.from && g.node(SIM.from)) || PZ.start;
  if (PZ.key !== key) { PZ.key = key; openView(); } else setVB();
  const defs = el("defs", {}, svg);
  for (const [id, c] of [["ah", "#94a3b8"], ["ahr", "#d9673f"], ["ahb", "#2779c2"]]) { const m = el("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 10, markerHeight: 10, markerUnits: "userSpaceOnUse", orient: "auto" }, defs); el("path", { d: "M0,0 L10,5 L0,10 z", fill: c }, m); }
  const maxN = Math.max(...[...PM.edges.values()].map((e) => e.n)), maxW = Math.max(1, ...[...PM.edges.values()].map((e) => e.med || 0));
  PM.paths = new Map();
  const gE = el("g", {}, svg), gL = el("g", {}, svg);
  for (const e of PM.edges.values()) {
    if (e.from === e.to) continue;
    const pts = g.edge(e.from, e.to)?.points; if (!pts) continue;
    let d = `M${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i++) { const m = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 }; d += ` Q${pts[i].x},${pts[i].y} ${m.x},${m.y}`; }
    d += ` L${pts[pts.length - 1].x},${pts[pts.length - 1].y}`;
    const sel = e.from === SIM.from && e.to === SIM.to, heat = (e.med || 0) / maxW;
    const color = sel ? "#2779c2" : mode === "wait" && e.from !== "▶" && e.to !== "■" ? `rgb(${Math.round(190 + 39 * heat)},${Math.round(196 - 144 * heat)},${Math.round(208 - 177 * heat)})` : "#94a3b8";
    const p = el("path", { class: "tr", d, fill: "none", stroke: color, "stroke-width": 1.4 + (9 * e.n) / maxN, "stroke-linecap": "round", "marker-end": `url(#${sel ? "ahb" : mode === "wait" && heat > 0.5 ? "ahr" : "ah"})`, opacity: sel ? 1 : e.n >= maxN * 0.02 ? 0.85 : 0.3 }, gE);
    el("title", {}, p).textContent = `${actName(e.from)} → ${actName(e.to)}\n${num(e.n)} times · median wait ${e.waits.length ? dur(e.med) : "–"}\nClick for a what-if on this step`;
    if (e.from !== "▶" && e.to !== "■") p.addEventListener("click", () => { SIM.from = e.from; SIM.to = e.to; drawMap(); renderSim(); });
    PM.paths.set(`${e.from}|${e.to}`, p);
    if (e.from !== "▶" && e.to !== "■" && e.n >= maxN * 0.03) {
      const L = p.getTotalLength(), pt = p.getPointAtLength(L / 2);
      const t = el("text", { x: pt.x + 8, y: pt.y + 4, "font-size": 12, "font-weight": sel ? 700 : 500, fill: sel ? "#2779c2" : mode === "wait" && heat > 0.5 ? "#b5502c" : "#475569", "paint-order": "stroke", stroke: "#f8fafc", "stroke-width": 4 }, gL);
      t.textContent = mode === "wait" ? dur(e.med) : num(e.n);
    }
  }
  for (const id of ["▶", "■"]) { const n = g.node(id); el("circle", { cx: n.x, cy: n.y, r: 10, fill: id === "▶" ? "#0f172a" : "#fff", stroke: "#0f172a", "stroke-width": 2 }, svg); }
  const maxA = Math.max(...PM.acts.values());
  for (const [a, n] of PM.acts) {
    const p = g.node(a), x = p.x - 107, y = p.y - 23;
    const grp = el("g", { class: "act" }, svg);
    el("rect", { x, y, width: 214, height: 46, rx: 8, fill: "#fff", stroke: a === SIM.from || a === SIM.to ? "#2779c2" : "#cbd5e1", "stroke-width": a === SIM.from || a === SIM.to ? 1.8 : 1 }, grp);
    el("rect", { x, y: y + 42, width: Math.max(4, (214 * n) / maxA), height: 4, fill: "#2779c2", opacity: 0.85, rx: 2 }, grp);
    const t = el("text", { x: x + 12, y: y + 19, "font-size": 13, "font-weight": 600, fill: "#0f172a" }, grp); const nm = actName(a); t.textContent = nm.length > 28 ? nm.slice(0, 27) + "…" : nm;
    const s = el("text", { x: x + 12, y: y + 35, "font-size": 11.5, fill: "#64748b" }, grp); s.textContent = `${num(n)} events`;
    el("title", {}, grp).textContent = `${nm}\n${a}\nClick to see these assets on the estate map`;
    grp.addEventListener("click", () => twinFor((c) => c.ev.some(([x2]) => x2 === a), nm));
  }
  PM.tokens = el("g", {}, svg);
}
// Zoom and pan for the process map: the SVG fills its panel and the viewBox moves.
const PZ = { key: null, W: 1, H: 1, vb: [0, 0, 1, 1], drag: null, moved: false };
function setVB() { $("#pmap").setAttribute("viewBox", PZ.vb.map((v) => v.toFixed(1)).join(" ")); }
function fitMap() {
  const r = $(".pmap").getBoundingClientRect();
  if (!r.width || !r.height) return; // hidden view: refit when it is shown again
  const ar = r.width / r.height;
  let w = PZ.W, h = PZ.H;
  if (w / h > ar) h = w / ar; else w = h * ar; // the whole map, centred, at the panel's shape
  PZ.vb = [(PZ.W - w) / 2, (PZ.H - h) / 2, w, h]; setVB();
}
// A large map opens readable, on the step the what-if has selected; Fit shows all of it.
const FIT_IF_SCALE = 0.55, OPEN_SCALE = 0.75; // fit when the whole map reads at 55% or more
function openView() {
  const r = $(".pmap").getBoundingClientRect();
  if (!r.width || !r.height) return;
  if (Math.min(r.width / PZ.W, r.height / PZ.H) >= FIT_IF_SCALE || !PZ.focus) return fitMap();
  const w = r.width / OPEN_SCALE, h = r.height / OPEN_SCALE;
  const f = PZ.focus;
  PZ.vb = [Math.max(0, Math.min(PZ.W - w, f.x - w / 2)), Math.max(-20, Math.min(PZ.H - h, f.y - h / 3)), w, h]; setVB();
}
function zoomMap(f, cx, cy) {
  const [x, y, w, h] = PZ.vb, r = $(".pmap").getBoundingClientRect();
  const max = Math.max(PZ.W, PZ.H) * 1.6, min = Math.min(max, r.width / 2.2);
  const nw = Math.min(max, Math.max(min, w * f)), k = nw / w;
  cx ??= x + w / 2; cy ??= y + h / 2;
  PZ.vb = [cx - (cx - x) * k, cy - (cy - y) * k, nw, h * k]; setVB();
}
function initMapZoom() {
  const svg = $("#pmap");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const toMap = (e) => { const r = svg.getBoundingClientRect(), [x, y, w, h] = PZ.vb; return [x + ((e.clientX - r.left) / r.width) * w, y + ((e.clientY - r.top) / r.height) * h]; };
  svg.addEventListener("wheel", (e) => { e.preventDefault(); const [cx, cy] = toMap(e); zoomMap(e.deltaY < 0 ? 0.82 : 1.22, cx, cy); }, { passive: false });
  svg.addEventListener("mousedown", (e) => { PZ.drag = [e.clientX, e.clientY, ...PZ.vb]; PZ.moved = false; });
  window.addEventListener("mousemove", (e) => {
    if (!PZ.drag) return;
    const [sx, sy, x, y, w, h] = PZ.drag, r = svg.getBoundingClientRect(), dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) PZ.moved = true;
    if (!PZ.moved) return;
    const s = Math.max(w / r.width, h / r.height); // meet: one screen pixel is this many map units
    PZ.vb = [x - dx * s, y - dy * s, w, h]; setVB(); svg.classList.add("panning");
  });
  window.addEventListener("mouseup", () => { PZ.drag = null; svg.classList.remove("panning"); });
  svg.addEventListener("click", (e) => { if (PZ.moved) { e.stopPropagation(); e.preventDefault(); PZ.moved = false; } }, true); // a drag is not a click
  $("#pz-in").addEventListener("click", () => zoomMap(0.75));
  $("#pz-out").addEventListener("click", () => zoomMap(1.33));
  $("#pz-fit").addEventListener("click", fitMap);
  new ResizeObserver(() => { if (PZ.key) fitMap(); }).observe($(".pmap"));
}
// What-if: shorten the wait on one step for every case that takes it, recompute cycle times.
function simulate() {
  const before = [], after = [];
  let affected = 0, saved = 0;
  for (const c of PM.cases) {
    const ev = c.ev, span = ev[ev.length - 1][1] - ev[0][1];
    let cut = 0;
    for (let i = 1; i < ev.length; i++) if (ev[i - 1][0] === SIM.from && ev[i][0] === SIM.to) cut += (ev[i][1] - ev[i - 1][1]) * SIM.cut / 100;
    if (cut > 0) affected++;
    saved += cut; before.push(span); after.push(span - cut);
  }
  return { before, after, affected, saved };
}
function renderSim() {
  const box = $("#sim");
  if (!SIM.from) { box.innerHTML = `<h3>What-if</h3><p class="muted">Click a step on the map to see what shortening it would do.</p>`; return; }
  const e = PM.edges.get(`${SIM.from}|${SIM.to}`);
  const s = simulate();
  const mb = median(s.before), ma = median(s.after), pb = quant(s.before, 0.9), pa = quant(s.after, 0.9);
  const totalWait = [...PM.edges.values()].reduce((a, x) => a + x.totalWait, 0);
  box.innerHTML = `<h3>What-if</h3>
    <div class="simsel"><b>${esc(actName(SIM.from))} → ${esc(actName(SIM.to))}</b><span>${num(e?.n || 0)} times · median wait ${dur(e?.med || 0)} · ${pct((e?.totalWait || 0) / Math.max(1, totalWait))} of all waiting</span></div>
    <div class="slider"><label for="sim-cut"><span>Shorten this wait by</span><b>${SIM.cut}%</b></label><input type="range" id="sim-cut" min="0" max="90" step="5" value="${SIM.cut}"></div>
    <div class="big">${mb > ma ? "−" : ""}${dur(Math.abs(mb - ma))}</div><div class="muted">off the median ${esc(procName(PS.type).toLowerCase())} cycle</div>
    <div class="cmp"><span></span><span class="muted" style="font-size:12px">now</span><span class="muted" style="font-size:12px">with change</span>
      <span>Median cycle</span><b>${dur(mb)}</b><b class="after">${dur(ma)}</b>
      <span>Slowest 10% take</span><b>${dur(pb)}</b><b class="after">${dur(pa)}</b>
      <span>Cases affected</span><b>${num(s.affected)}</b><b class="after">${pct(s.affected / Math.max(1, s.before.length))}</b>
      <span>Waiting removed</span><b></b><b class="after">${num(Math.round(s.saved / (365.25 * DAY)))} yr</b></div>
    <h3>Cycle time distribution</h3><div class="hist"><svg id="sim-hist"></svg></div>
    <div class="key" style="margin-top:4px"><i class="sw" style="background:#cbd5e1"></i>now<i class="sw" style="background:#2779c2"></i>with change</div>
    <div class="acts"><button class="btn" id="sim-twin">Show ${num(s.affected)} affected assets on the map</button></div>`;
  $("#sim-cut").addEventListener("input", (ev) => { SIM.cut = Number(ev.target.value); renderSim(); });
  $("#sim-twin").addEventListener("click", () => twinFor((c) => c.ev.some(([a], i) => i && c.ev[i - 1][0] === SIM.from && a === SIM.to), `${actName(SIM.from)} → ${actName(SIM.to)}`));
  hist($("#sim-hist"), s.before, s.after);
}
function hist(svg, b, a) {
  const W = 340, H = 130, B = 18, bins = 24;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.innerHTML = "";
  const lo = Math.log10(Math.max(DAY, Math.min(...b, ...a.filter((x) => x > 0)))), hi = Math.log10(Math.max(...b));
  const count = (arr) => { const c = new Array(bins).fill(0); for (const x of arr) { if (x <= 0) continue; const i = Math.min(bins - 1, Math.max(0, Math.floor(((Math.log10(x) - lo) / (hi - lo || 1)) * bins))); c[i]++; } return c; };
  const cb = count(b), ca = count(a), max = Math.max(...cb, ...ca), bw = W / bins;
  cb.forEach((n, i) => el("rect", { x: i * bw + 1, y: H - B - (n / max) * (H - B - 4), width: bw - 2, height: (n / max) * (H - B - 4), fill: "#cbd5e1" }, svg));
  el("path", { d: ca.map((n, i) => `${i ? "L" : "M"}${i * bw + bw / 2},${H - B - (n / max) * (H - B - 4)}`).join(""), fill: "none", stroke: "#2779c2", "stroke-width": 2 }, svg);
  for (const f of [0, 0.5, 1]) { const t = el("text", { x: Math.min(W - 2, Math.max(2, f * W)), y: H - 4, "font-size": 10.5, fill: "#64748b", "text-anchor": f === 0 ? "start" : f === 1 ? "end" : "middle" }, svg); t.textContent = dur(10 ** (lo + f * (hi - lo))); }
}
function twinFor(pred, label) {
  const set = { complexes: new Set(), wells: new Set(), label: `${procName(PS.type)}: ${label}` };
  for (const c of PS.cases_list) if (pred(c)) { c.assets.c.forEach((x) => set.complexes.add(x)); c.assets.w.forEach((x) => set.wells.add(x)); }
  showOnTwin(set);
}
// Replay: every case moves along the map in real time order; with a change, the shortened step plays faster.
let RP = null;
function stopReplay() { if (RP) { RP.on = false; RP = null; } $("#p-play").innerHTML = `<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>`; if (PM?.tokens) PM.tokens.innerHTML = ""; }
function toggleReplay() {
  if (RP) return stopReplay();
  const cases = PM.cases.map((c) => { let cut = 0; return c.ev.map(([a, t], i) => { if (i && c.ev[i - 1][0] === SIM.from && a === SIM.to) cut += (t - c.ev[i - 1][1]) * SIM.cut / 100; return [a, t - cut]; }); });
  const t0 = Math.min(...cases.map((e) => e[0][1])), t1 = Math.max(...cases.map((e) => e[e.length - 1][1]));
  RP = { on: true, t: t0, last: performance.now() };
  $("#p-play").innerHTML = `<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>`;
  const lens = new Map([...PM.paths].map(([k, p]) => [k, p.getTotalLength()]));
  const frame = (now) => {
    if (!RP || !RP.on) return;
    RP.t += ((now - RP.last) / 1000) * ((t1 - t0) / 40); RP.last = now;
    if (RP.t >= t1) { stopReplay(); return; }
    const g = PM.tokens; g.innerHTML = ""; let open = 0, done = 0;
    for (const ev of cases) {
      if (RP.t < ev[0][1]) continue;
      if (RP.t >= ev[ev.length - 1][1]) { done++; continue; }
      open++;
      let i = 0; while (i < ev.length - 1 && ev[i + 1][1] <= RP.t) i++;
      const key = `${ev[i][0]}|${ev[i + 1][0]}`, p = PM.paths.get(key); if (!p) continue;
      const f = Math.min(1, (RP.t - ev[i][1]) / Math.max(1, ev[i + 1][1] - ev[i][1])), pt = p.getPointAtLength(f * lens.get(key));
      el("circle", { cx: pt.x, cy: pt.y, r: 4, fill: ev[i][0] === SIM.from && ev[i + 1][0] === SIM.to ? "#2779c2" : "#0f172a", "fill-opacity": 0.55 }, g);
    }
    $("#p-prog").style.width = `${((RP.t - t0) / (t1 - t0)) * 100}%`;
    $("#p-clock").textContent = new Date(RP.t).toISOString().slice(0, 7);
    $("#p-wip").textContent = `${num(open)} in progress · ${num(done)} complete${SIM.cut ? ` · with ${SIM.cut}% shorter wait` : ""}`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ======================================================================= rules
async function initRules() {
  const r = await get("/api/rules");
  // Business rules (the order and course of events) lead; column-level dependencies are folded away.
  let showAll = false;
  const all = r.rules, business = all.filter((x) => x.level === "business");
  const dq = business.filter((x) => x.violations > 0).sort((a, b) => b.violations - a.violations);
  $("#dq").innerHTML = dq.length ? `<div class="ph"><h3>Data quality: ${num(dq.reduce((a, x) => a + x.violations, 0))} records break a rule the rest of the data follows</h3></div>
    ${dq.map((x) => `<div class="rule dqr"><div class="t">${esc(x.text)}</div><div class="n"><b>${num(x.violations)}</b> record${x.violations > 1 ? "s" : ""} · <span class="code">${esc((x.tables || [])[0] || "")}</span></div></div>`).join("")}` : "";
  $("#dq").hidden = !dq.length;
  $("#r-sub").textContent = `Rules Discover mined from the data itself. None of them is declared in the database.`;
  $("#r-figs").innerHTML = figs([{ v: business.length, l: "business rules" }, { v: all.length - business.length, l: "column-level rules" }]);
  const draw = () => {
    const f = $("#r-q").value.toLowerCase();
    const groups = {};
    for (const x of showAll ? all : business) { const t = (x.tables || [])[0] || "other"; (groups[t] ||= []).push(x); }
    $("#r-list").innerHTML = Object.entries(groups).sort((a, b) => b[1].length - a[1].length).map(([t, list]) => {
      const vis = list.filter((x) => !f || `${x.text} ${t} ${(x.columns || []).join(" ")}`.toLowerCase().includes(f));
      if (!vis.length) return "";
      return `<div class="rg"><h3>${esc(t)}<small>${vis.length} rule${vis.length > 1 ? "s" : ""}</small></h3>${vis.map((x) =>
        `<div class="rule"><div class="t">${esc(x.text)}</div><div class="c">${(x.columns || []).map((c) => `<span class="code">${esc(c)}</span>`).join(" ")}</div></div>`).join("")}</div>`;
    }).join("") + `<button class="btn" id="r-all">${showAll ? "Show business rules only" : `Show the ${all.length - business.length} column-level rules too`}</button>`;
    $("#r-all").onclick = () => { showAll = !showAll; draw(); };
  };
  $("#r-q").addEventListener("input", draw);
  draw();
}

// ======================================================================= context graph (live, WebGL)
const KIND = { complex: ["#4ea3e6", "Platform complex"], structure: ["#b7dbf7", "Structure"], lease: ["#9085e9", "Lease"], well: ["#1baf7a", "Well"], pipeline: ["#94a3b8", "Pipeline"],
  incident_report: ["#eb6834", "Investigation"], regulation: ["#eda100", "Regulation"], equipment: ["#7ed957", "Equipment"], cause: ["#e87ba4", "Cause"], concept: ["#ffffff", "Concept"], table: ["#7a93ad", "Table"] };
let GX = null;
// Hover label on the navy stage: a navy chip with white text (sigma draws a white one by default).
function drawHover(ctx, d, st) {
  const size = st.labelSize, label = d.label; if (!label) return;
  ctx.font = `600 ${size}px Inter, Segoe UI, sans-serif`;
  const w = ctx.measureText(label).width, x = d.x + d.size + 6, y = d.y;
  ctx.fillStyle = "rgba(12,32,56,0.95)"; ctx.strokeStyle = "rgba(134,194,241,0.6)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x - 6, y - size / 2 - 6, w + 12, size + 12, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#ffffff"; ctx.fillText(label, x, y + size / 3);
  ctx.beginPath(); ctx.arc(d.x, d.y, d.size + 2, 0, Math.PI * 2); ctx.strokeStyle = "#86c2f1"; ctx.lineWidth = 2; ctx.stroke();
}
async function initGraph() {
  const data = await get("/api/graph/full");
  const { Graph, Sigma, FA2Layout, forceAtlas2 } = window.GraphStack;
  const G = new Graph({ type: "undirected" });
  // Start from the settled layout as built (build/layout.js). The live layout is off until someone turns it on or drags a node.
  for (const n of data.nodes) G.addNode(n.id, { x: n.x, y: n.y, size: Math.min(16, 2.2 + Math.sqrt(n.d) * 1.15), color: (KIND[n.k] || ["#888"])[0], label: n.l, kind: n.k, props: n.p || {} });
  for (const [s, t, type, via] of data.edges) { const a = data.nodes[s].id, b = data.nodes[t].id; if (!G.hasEdge(a, b)) G.addEdge(a, b, { type: "line", rel: type, via, size: 0.7, color: "rgba(134,194,241,0.26)" }); }
  const counts = {}; G.forEachNode((_, a) => (counts[a.kind] = (counts[a.kind] || 0) + 1));
  $("#g-sub").textContent = `${num(G.order)} nodes and ${num(G.size)} relationships: every platform, well, lease and pipeline in the database, joined to the investigations, equipment, causes, regulations and concepts. Drag a node, hover to trace its links, search to fly to it.`;
  const hiddenKinds = new Set();
  $("#g-kinds").innerHTML = Object.entries(KIND).filter(([k]) => counts[k]).map(([k, [c, n]]) => `<button data-k="${k}"><i style="background:${c}"></i>${n}<span>${num(counts[k])}</span></button>`).join("") + `<button id="g-live"><i style="background:#4ea3e6"></i>Live layout<span>off</span></button>`;
  const st = { hover: null, sel: null, nb: new Set() };
  const R = new Sigma(G, $("#gcanvas"), {
    labelColor: { color: "#e8f2fc" }, labelSize: 12, labelFont: "Inter, Segoe UI, sans-serif", labelWeight: "500", labelRenderedSizeThreshold: 9,
    defaultEdgeColor: "rgba(134,194,241,0.26)", zIndex: true, allowInvalidContainer: true, hoverRenderer: drawHover, minCameraRatio: 0.03, maxCameraRatio: 4,
    nodeReducer: (n, a) => {
      const r = { ...a };
      if (hiddenKinds.has(a.kind)) { r.hidden = true; return r; }
      const focus = st.hover || st.sel;
      if (focus) {
        if (n === focus) { r.highlighted = true; r.zIndex = 2; r.size = a.size * 1.5; r.forceLabel = true; }
        else if (st.nb.has(n)) { r.zIndex = 1; r.forceLabel = st.nb.size < 40; }
        else { r.color = "#24527f"; r.size = Math.max(1.5, a.size * 0.55); r.label = ""; r.zIndex = 0; } // background: small and faint
      }
      return r;
    },
    edgeReducer: (e, a) => {
      const r = { ...a }, focus = st.hover || st.sel;
      const [s, t] = G.extremities(e);
      if (hiddenKinds.has(G.getNodeAttribute(s, "kind")) || hiddenKinds.has(G.getNodeAttribute(t, "kind"))) { r.hidden = true; return r; }
      if (focus) { if (s === focus || t === focus) { r.color = "#b7dbf7"; r.size = 1.4; r.zIndex = 1; } else r.hidden = true; } // the renderer ignores alpha, so unrelated links are hidden, not faded
      return r;
    },
  });
  const setFocus = (n) => { st.nb = n ? new Set(G.neighbors(n)) : new Set(); R.refresh(); };
  R.on("enterNode", ({ node }) => { st.hover = node; setFocus(node); });
  R.on("leaveNode", () => { st.hover = null; setFocus(st.sel); });
  R.on("clickNode", ({ node }) => selectNode(node));
  R.on("clickStage", () => { st.sel = null; $("#g-node").hidden = true; setFocus(null); });
  // Live layout in a web worker, and node dragging that re-flows the graph.
  const settings = { ...forceAtlas2.inferSettings(G), barnesHutOptimize: true, linLogMode: false, gravity: 1, scalingRatio: 10, slowDown: 4 };
  const layout = new FA2Layout(G, { settings });
  let stopT = null;
  const run = (ms) => { layout.start(); $("#g-live span").textContent = "on"; clearTimeout(stopT); stopT = setTimeout(() => { layout.stop(); $("#g-live span").textContent = "off"; }, ms); };
  let dragged = null;
  R.on("downNode", (e) => { dragged = e.node; G.setNodeAttribute(dragged, "fixed", true); if (!layout.isRunning()) run(4000); });
  R.getMouseCaptor().on("mousemovebody", (e) => { if (!dragged) return; const p = R.viewportToGraph(e); G.setNodeAttribute(dragged, "x", p.x); G.setNodeAttribute(dragged, "y", p.y); e.preventSigmaDefault(); e.original.preventDefault(); e.original.stopPropagation(); });
  R.getMouseCaptor().on("mouseup", () => { if (dragged) G.removeNodeAttribute(dragged, "fixed"); dragged = null; });
  $$("#g-kinds button[data-k]").forEach((b) => b.addEventListener("click", () => { const k = b.dataset.k; hiddenKinds.has(k) ? hiddenKinds.delete(k) : hiddenKinds.add(k); b.classList.toggle("off", hiddenKinds.has(k)); R.refresh(); }));
  $("#g-live").addEventListener("click", () => { if (layout.isRunning()) { layout.stop(); clearTimeout(stopT); $("#g-live span").textContent = "off"; } else run(8000); });
  const cam = R.getCamera();
  $("#g-in").addEventListener("click", () => cam.animatedZoom({ duration: 300 }));
  $("#g-out").addEventListener("click", () => cam.animatedUnzoom({ duration: 300 }));
  $("#g-fit").addEventListener("click", () => cam.animatedReset({ duration: 500 }));
  $("#g-q").addEventListener("input", () => {
    const s = $("#g-q").value.trim().toLowerCase();
    if (!s) { $("#g-hits").innerHTML = ""; return; }
    const hits = []; G.forEachNode((n, a) => { if (hits.length < 40 && String(a.label).toLowerCase().includes(s)) hits.push([n, a]); });
    const rank = ["complex", "structure", "incident_report", "regulation", "equipment", "lease", "pipeline", "well", "concept", "cause", "table"];
    hits.sort((x, y) => rank.indexOf(x[1].kind) - rank.indexOf(y[1].kind) || x[1].label.length - y[1].label.length);
    $("#g-hits").innerHTML = hits.slice(0, 8).map(([n, a]) => `<div data-n="${esc(n)}"><span>${esc(a.label)}</span><small>${esc((KIND[a.kind] || [0, a.kind])[1])}</small></div>`).join("");
    $$("#g-hits div").forEach((d) => d.addEventListener("click", () => { $("#g-hits").innerHTML = ""; selectNode(d.dataset.n); }));
  });
  function selectNode(n) {
    st.sel = n; setFocus(n);
    const d = R.getNodeDisplayData(n); if (d) cam.animate({ x: d.x, y: d.y, ratio: 0.3 }, { duration: 650 });
    const a = G.getNodeAttributes(n), k = KIND[a.kind] || ["#888", a.kind];
    const rels = G.edges(n).map((e) => { const o = G.opposite(n, e); return { o, rel: G.getEdgeAttribute(e, "rel"), via: G.getEdgeAttribute(e, "via"), a: G.getNodeAttributes(o) }; });
    const byKind = {}; for (const r of rels) (byKind[r.a.kind] ||= []).push(r);
    const props = Object.entries(a.props || {}).filter(([, v]) => v !== "" && v != null && typeof v !== "object");
    const box = $("#g-node"); box.hidden = false;
    box.innerHTML = `<div class="kind"><i style="background:${k[0]}"></i>${esc(k[1])} · ${rels.length} connection${rels.length === 1 ? "" : "s"}</div><h2>${esc(a.label)}</h2>
      ${props.length ? `<dl>${props.slice(0, 10).map(([p, v]) => `<dt>${esc(human(p))}</dt><dd>${esc(typeof v === "boolean" ? (v ? "yes" : "no") : typeof v === "number" ? num(v) : v)}</dd>`).join("")}</dl>` : ""}
      <div class="acts" style="margin:0 0 6px">${["complex", "structure"].includes(a.kind) ? `<button class="btn" id="gn-twin">Show on estate map</button>` : ""}${a.props?.file ? `<button class="btn" id="gn-doc">Open document</button>` : ""}</div>
      ${Object.entries(byKind).map(([kk, list]) => `<h4>${esc((KIND[kk] || [0, kk])[1])} · ${list.length}</h4>${list.slice(0, 12).map((r) => `<div class="grel" data-n="${esc(r.o)}"><span>${esc(r.a.label)}</span><em>${esc(human(r.rel || "").toLowerCase())}</em></div>`).join("")}${list.length > 12 ? `<div class="muted" style="font-size:12px;padding:6px 0">and ${list.length - 12} more</div>` : ""}`).join("")}`;
    $$("#g-node .grel").forEach((e) => e.addEventListener("click", () => selectNode(e.dataset.n)));
    $("#gn-twin")?.addEventListener("click", () => { go("twin"); selectAsset(a.props.complex_id || n.split(":")[1].split("/")[0]); });
    $("#gn-doc")?.addEventListener("click", () => openDoc(a.props.file));
  }
  GX = { selectNode, G, pause: () => { if (layout.isRunning()) { layout.stop(); clearTimeout(stopT); $("#g-live span").textContent = "off"; } } };
}
async function openGraph(id) {
  if (!loaded.graph) { loaded.graph = true; go("graph"); await initGraph(); } else go("graph");
  if (GX && GX.G.hasNode(id)) setTimeout(() => GX.selectNode(id), 400);
}

// ======================================================================= glossary
async function initGlossary() {
  const g = await get("/api/glossary"), terms = g.terms || [];
  const cat = { Asset: "blue", Activity: "green", Event: "red", Regulatory: "amber" };
  const draw = () => {
    const f = $("#o-q").value.toLowerCase();
    $("#terms").innerHTML = terms.filter((t) => !f || JSON.stringify(t).toLowerCase().includes(f)).map((t) => `<div class="term"><div class="th"><h3>${esc(t.term)}</h3><span class="pill ${cat[t.category] || ""}">${esc(t.category)}</span></div><p>${esc(t.definition)}</p>
      <div class="kv">${t.table ? `<span>Held in</span><span><span class="code">${esc(t.table)}</span> ${num(t.rows)} rows</span>` : t.documents ? `<span>Held in</span><span>${t.documents} documents</span>` : ""}
      ${t.fields.length ? `<span>Fields</span><span>${t.fields.map((x) => `<span class="code" title="${esc(x.meaning)}">${esc(x.column.split(".")[1])}</span>`).join(" ")}</span>` : ""}
      ${t.relates.length ? `<span>Relates to</span><span>${t.relates.map((r) => `${esc(r.via)} <b>${esc(r.to.join(", "))}</b>`).join("; ")}</span>` : ""}</div></div>`).join("");
  };
  $("#o-q").addEventListener("input", draw); draw();
  // Two tabs: the vocabulary, and the relations between its concepts (drawn when first shown: SVG lengths need a visible page).
  let drawn = false;
  const tab = (t) => {
    document.querySelectorAll("#o-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.t === t));
    document.getElementById("o-terms").hidden = t !== "terms"; document.getElementById("o-relv").hidden = t !== "rel";
    if (t === "rel" && !drawn) { drawn = true; drawOntology(terms, (term) => { document.getElementById("o-q").value = term; draw(); tab("terms"); }); }
  };
  document.querySelectorAll("#o-tabs button").forEach((b) => b.addEventListener("click", () => tab(b.dataset.t)));
}
// The ontology's classes and their object properties, as a class diagram.
const ONT_COLOR = { Asset: "#2779c2", Activity: "#1baf7a", Event: "#d9673f", Regulatory: "#c98a2b", Document: "#6250d6", Party: "#64748b" };
function drawOntology(terms, onPick) {
  const svg = $("#o-map"); svg.innerHTML = "";
  // A relation names its target by the concept's label; match it to a term, allowing the short form ("Obligation").
  const find = (name) => terms.find((t) => t.term === name) || terms.find((t) => t.term.startsWith(name)) || terms.find((t) => t.term.endsWith(" " + name));
  const NW = 172, NH = 50;
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: "LR", nodesep: 22, ranksep: 150, edgesep: 12, marginx: 12, marginy: 12 });
  for (const t of terms) g.setNode(t.term, { width: NW, height: NH, t });
  const edges = [];
  for (const t of terms) for (const r of t.relates) for (const to of r.to) {
    const tgt = find(to); if (!tgt || tgt === t) continue;
    const name = `${t.term}|${r.via}|${tgt.term}`;
    g.setEdge(t.term, tgt.term, {}, name); // labels sit on the lines, so they take no layout space
    edges.push({ v: t.term, w: tgt.term, name, via: r.via });
  }
  dagre.layout(g);
  const G = g.graph(); svg.setAttribute("viewBox", `0 0 ${G.width} ${G.height}`); svg.style.aspectRatio = `${G.width} / ${G.height}`;
  const defs = el("defs", {}, svg);
  for (const [id, c] of [["oah", "#94a3b8"], ["oahb", "#2779c2"]]) el("path", { d: "M0,0 L10,5 L0,10 z", fill: c }, el("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 8, markerHeight: 8, markerUnits: "userSpaceOnUse", orient: "auto" }, defs));
  const smooth = (p) => { let d = `M${p[0].x},${p[0].y}`; for (let i = 1; i < p.length - 1; i++) { const m = { x: (p[i].x + p[i + 1].x) / 2, y: (p[i].y + p[i + 1].y) / 2 }; d += ` Q${p[i].x},${p[i].y} ${m.x},${m.y}`; } const l = p[p.length - 1]; return d + ` L${l.x},${l.y}`; };
  const gE = el("g", {}, svg), gN = el("g", {}, svg), gL = el("g", {}, svg); // labels above the boxes
  for (const e of edges) {
    const d = g.edge(e.v, e.w, e.name);
    e.path = el("path", { d: smooth(d.points), fill: "none", stroke: "#94a3b8", "stroke-width": 1.3, "marker-end": "url(#oah)", class: "oe" }, gE);
  }
  // A relation many concepts share ("operated by company") is labelled once, near its target; the rest at their middle.
  const groups = {}; for (const e of edges) (groups[e.via + ">" + e.w] ||= []).push(e);
  for (const grp of Object.values(groups)) grp.forEach((e, i) => {
    if (grp.length > 2 && i) return;
    const L = e.path.getTotalLength(), p = e.path.getPointAtLength(L * (grp.length > 2 ? 0.82 : 0.5)), w = e.via.length * 6 + 14;
    const lb = el("g", { class: "ol" }, gL);
    el("rect", { x: p.x - w / 2, y: p.y - 9, width: w, height: 18, rx: 9, fill: "#fff", stroke: "#e2e8f0" }, lb);
    const tx = el("text", { x: p.x, y: p.y + 4, "text-anchor": "middle", "font-size": 11, fill: "#475569" }, lb); tx.textContent = e.via;
    for (const x of grp) x.label = lb;
  });
  const nodes = {};
  for (const t of terms) {
    const n = g.node(t.term), x = n.x - NW / 2, y = n.y - NH / 2, c = ONT_COLOR[t.category] || "#64748b";
    const grp = el("g", { class: "on", cursor: "pointer" }, gN);
    el("rect", { x, y, width: NW, height: NH, rx: 8, fill: "#fff", stroke: "#e2e8f0", class: "ob" }, grp);
    el("rect", { x, y: y + 8, width: 3, height: NH - 16, rx: 1.5, fill: c }, grp);
    const a = el("text", { x: x + 14, y: y + 21, "font-size": 13, "font-weight": 600, fill: "#0f172a" }, grp); a.textContent = t.term.length > 22 ? t.term.slice(0, 21) + "…" : t.term;
    const b = el("text", { x: x + 14, y: y + 38, "font-size": 11, fill: "#64748b" }, grp);
    b.textContent = t.table ? `${t.table} · ${num(t.rows)}` : t.documents ? `${t.documents} documents` : t.category.toLowerCase();
    el("title", {}, grp).textContent = t.definition;
    nodes[t.term] = grp;
    grp.addEventListener("mouseenter", () => focus(t.term)); grp.addEventListener("mouseleave", () => focus(null));
    grp.addEventListener("click", () => onPick(t.term));
  }
  function focus(term) {
    const near = new Set(term ? [term] : []);
    for (const e of edges) { const on = term && (e.v === term || e.w === term); if (on) { near.add(e.v); near.add(e.w); }
      e.path.setAttribute("stroke", on ? "#2779c2" : "#94a3b8"); e.path.setAttribute("stroke-width", on ? 2 : 1.3); e.path.setAttribute("marker-end", on ? "url(#oahb)" : "url(#oah)");
      e.path.style.opacity = !term || on ? 1 : 0.12; if (on) gE.appendChild(e.path); }
    for (const e of edges) if (e.label) e.label.style.opacity = !term || edges.some((x) => x.label === e.label && (x.v === term || x.w === term)) ? 1 : 0.1;
    for (const [k, grp] of Object.entries(nodes)) { grp.style.opacity = !term || near.has(k) ? 1 : 0.3; grp.querySelector(".ob").setAttribute("stroke", k === term ? "#2779c2" : "#e2e8f0"); }
  }
  const used = [...new Set(terms.map((t) => t.category))];
  $("#o-key").innerHTML = used.map((c) => `<i class="sw" style="background:${ONT_COLOR[c] || "#64748b"}"></i>${esc(c)}`).join("") + ` · ${terms.length} concepts · ${edges.length} relations`;
}

// ======================================================================= Ask Discover
const SUGGEST = [ // [chip label, icon, prompt]: a chip fills the prompt box, as in Forge
  ["Decommissioning", "i-box", "Which standing platforms produced nothing in 2024–25, and what decommissioning exposure do they carry?"],
  ["Compliance", "i-shield", "Why are component shut-in INCs rising in 2025, and which facilities and INC codes drive it?"],
  ["Incident learning", "i-flame", "What caused the EW 910 A fire, and could the same failure happen on our other platforms?"],
  ["Regulatory exposure", "i-book", "Which wells have been temporarily abandoned the longest, and what does Subpart Q require of us?"],
];
const history = [];
const TOOL = { query_database: "Querying PostgreSQL", documents: "Reading documents", discover_process: "Reading Discover's processes", discover_rules: "Reading Discover's rules", knowledge_graph: "Walking the knowledge graph", glossary: "Checking the vocabulary" };
$("#suggest").innerHTML = SUGGEST.map(([t, ic, q]) => `<li><button type="button" data-q="${esc(q)}" title="${esc(q)}"><svg><use href="#${ic}"/></svg>${esc(t)}</button></li>`).join("");
const askBox = $("#ask-q");
const fitBox = () => { askBox.style.height = "auto"; askBox.style.height = Math.min(200, askBox.scrollHeight) + "px"; $("#ask-send").disabled = busy || !askBox.value.trim(); };
$$("#suggest button").forEach((b) => b.addEventListener("click", () => { askBox.value = b.dataset.q; fitBox(); askBox.focus(); }));
askBox.addEventListener("input", fitBox);
askBox.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#ask-form").requestSubmit(); } });
$("#ask-form").addEventListener("submit", (e) => { e.preventDefault(); const q = askBox.value.trim(); if (q) askQ(q); });
function render(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]{2,80})\]/g, '<span class="src">$1</span>');
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  let h = "", list = [];
  const flush = () => { if (list.length) { h += `<ul>${list.map((l) => `<li>${l}</li>`).join("")}</ul>`; list = []; } };
  lines.forEach((l, i) => {
    const b = l.match(/^[-•*]\s+(.*)/), a = l.match(/^\**action\**\s*:\**\s*(.*)/i);
    if (b) list.push(inline(b[1]));
    else if (a) { flush(); h += `<div class="action"><b>Recommended action</b>${inline(a[1])}</div>`; }
    else { flush(); h += i === 0 ? `<p class="head">${inline(l)}</p>` : `<p>${inline(l)}</p>`; }
  });
  flush(); return h;
}
let busy = false;
// One chip per kind of step, however often the agent repeats it.
function addStep(steps, label) {
  let sp = [...steps.children].find((x) => x.dataset.l === label);
  if (!sp) { sp = document.createElement("span"); sp.className = "step"; sp.dataset.l = label; sp.textContent = label; steps.appendChild(sp); }
  sp.classList.add("run");
}
// One more decision, found live by the agent from the same context (not a written query).
async function liveAlert(known) {
  if (busy) return;
  busy = true;
  const btn = $("#agent-alert"); btn.disabled = true; btn.textContent = "Agent is looking";
  const row = document.createElement("div"); row.className = "al agent";
  row.innerHTML = `<div><div class="v">Live</div><span class="lv"><i style="background:var(--cobalt)"></i>Found by the agent</span></div><div><div class="steps"></div><div class="body"><p class="muted">Reading the database and documents</p></div></div><div></div>`;
  $("#alerts-live").prepend(row);
  const steps = row.querySelector(".steps"), body = row.querySelector(".body");
  const q = `Find one more decision W&T Offshore's leadership should act on in its Gulf of Mexico estate, other than these, which are already known: ${known.join("; ")}. Look at the data and the documents first. Answer in your usual format.`;
  let seg = "";
  try {
    const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: q }] }) });
    const reader = res.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let k; while ((k = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, k); buf = buf.slice(k + 2);
        if (!line.startsWith("data: ")) continue;
        const ev = JSON.parse(line.slice(6));
        if (ev.type === "text") { seg += ev.text; body.innerHTML = render(seg); }
        else if (ev.type === "break") seg = "";
        else if (ev.type === "tool") addStep(steps, TOOL[ev.name] || ev.name);
        else if (ev.type === "tool_done") { const sp = [...steps.children].reverse().find((x) => x.classList.contains("run")); if (sp) sp.classList.remove("run"); }
        else if (ev.type === "error") body.innerHTML = `<p style="color:var(--red)">${esc(ev.message)}</p>`;
      }
    }
  } catch (e) { body.innerHTML = `<p style="color:var(--red)">${esc(e.message)}</p>`; }
  busy = false; btn.disabled = false; btn.textContent = "Ask the agent to find another";
}
async function askQ(q) {
  if (busy) return;
  busy = true; askBox.value = ""; fitBox(); $("#chat").classList.add("started");
  history.push({ role: "user", content: q });
  const u = document.createElement("div"); u.className = "msg user"; u.textContent = q; $("#thread").appendChild(u);
  const b = document.createElement("div"); b.className = "msg bot"; b.innerHTML = `<div class="steps"></div><div class="body"><p class="muted">Thinking</p></div>`; $("#thread").appendChild(b);
  const steps = b.querySelector(".steps"), body = b.querySelector(".body");
  let seg = "";
  try {
    const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history }) });
    const reader = res.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let k; while ((k = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, k); buf = buf.slice(k + 2);
        if (!line.startsWith("data: ")) continue;
        const ev = JSON.parse(line.slice(6));
        if (ev.type === "text") { seg += ev.text; body.innerHTML = render(seg); }
        else if (ev.type === "break") { seg = ""; body.innerHTML = `<p class="muted">Working</p>`; }
        else if (ev.type === "tool") addStep(steps, TOOL[ev.name] || ev.name);
        else if (ev.type === "tool_done") { const s = [...steps.children].reverse().find((x) => x.classList.contains("run")); if (s) { s.classList.remove("run"); if (ev.rows != null) s.textContent += ` · ${ev.rows} rows`; } }
        else if (ev.type === "error") body.innerHTML = `<p style="color:var(--red)">${esc(ev.message)}</p>`;
      }
    }
  } catch (e) { body.innerHTML = `<p style="color:var(--red)">${esc(e.message)}</p>`; }
  if (seg) history.push({ role: "assistant", content: seg }); else history.pop();
  busy = false; b.scrollIntoView({ block: "end", behavior: "smooth" });
}

const INIT = { home: initHome, sources: initSources, twin: initTwin, process: initProcess, rules: initRules, graph: initGraph, glossary: initGlossary };
loaded.home = true; initHome();
}
