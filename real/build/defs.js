// Field names, in order, from a BSEE field-definition page (saved HTML).
const fs = require("fs");
module.exports = function aliases(file) {
  const h = fs.readFileSync(file, "utf8").replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
  const cells = h.replace(/<\/(td|th)>/g, "\u00a6").replace(/<[^>]+>/g, "").split("\u00a6").map((s) => s.replace(/\s+/g, " ").trim());
  const start = cells.indexOf("Definition") + 1;
  const out = [];
  for (let i = start; i + 3 < cells.length; i += 4) {
    if (!/^\d+$/.test(cells[i]) || !/^\d+$/.test(cells[i + 1])) break;
    out.push({ pos: +cells[i], len: +cells[i + 1], alias: cells[i + 2], def: cells[i + 3] });
  }
  return out;
};
