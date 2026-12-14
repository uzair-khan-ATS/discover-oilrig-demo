// Classify every cause in the incident reports into one fixed set of themes, so the reports can be
// compared. One structured call over all causes; each answer is checked to name a cause that exists.
//
//   node build/themes.js     -> adds `theme` to each cause in data/documents.json
const path = require("path");
const { DATA, structured, readJson, writeJson, pool } = require("../common");

const THEMES = ["Procedure or verification gap", "Equipment integrity", "Hazard recognition", "Supervision or communication", "Design or layout", "Work practice"];

(async () => {
  const file = path.join(DATA, "documents.json");
  const doc = readJson(file);
  const causes = [];
  doc.docs.forEach((d, di) => (d.type === "incident_report" && d.data ? d.data.causes : []).forEach((c, ci) => causes.push({ id: `${di}.${ci}`, cause: c.cause, report: d.data.title })));
  const r = await structured({
    system: "You classify causes from offshore incident investigations. Pick the single best theme for each.",
    user: `Themes: ${THEMES.join("; ")}.\n\nCauses:\n${causes.map((c) => `${c.id}: ${c.cause} (incident: ${c.report})`).join("\n")}`,
    schema: {
      type: "object", additionalProperties: false, required: ["items"],
      properties: { items: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "theme"], properties: { id: { type: "string" }, theme: { type: "string", enum: THEMES } } } } },
    },
  });
  const ids = new Set(causes.map((c) => c.id));
  let n = 0;
  for (const it of r.items) {
    if (!ids.has(it.id)) continue;
    const [di, ci] = it.id.split(".").map(Number);
    doc.docs[di].data.causes[ci].theme = it.theme;
    n++;
  }
  doc.themes = THEMES;
  writeJson(file, doc);
  const count = {};
  for (const d of doc.docs) for (const c of (d.data && d.data.causes) || []) if (c.theme) count[c.theme] = (count[c.theme] || 0) + 1;
  console.log(`themed ${n} of ${causes.length} causes`, count);
  await pool.end();
})();
