import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const csvPath = path.join(root, "fixtures", "sample-research.csv");
const snapshotDir = path.join(root, "fixtures", "snapshots");
const snapshotNames = [
  "northwind-about.html",
  "northwind-metrics.html",
  "meridian-review.html"
];

const csvText = fs.readFileSync(csvPath, "utf8");
const snapshotFiles = snapshotNames.map((name) => ({
  name,
  content: fs.readFileSync(path.join(snapshotDir, name), "utf8")
}));

const bundle = {
  "https://example.org/northwind/about?a=1&b=2": snapshotFiles[0].content,
  "https://example.org/northwind/metrics": snapshotFiles[1].content,
  "https://example.org/meridian/review": snapshotFiles[2].content
};
const snapshotBundleText = JSON.stringify(bundle, null, 2);

function safeJson(value) {
  return JSON.stringify(value, null, 2).replace(/<\/script/gi, "<\\/script");
}

const output = `(function (root, factory) {
  "use strict";
  var data = factory();
  if (typeof module === "object" && module.exports) module.exports = data;
  if (root) root.CLEARBRIEF_RESEARCH_SAMPLE = data;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  return {
    csvName: "fixtures/sample-research.csv",
    csvText: ${safeJson(csvText)},
    snapshotBundleText: ${safeJson(snapshotBundleText)},
    snapshotFiles: ${safeJson(snapshotFiles)}
  };
});
`;

fs.writeFileSync(path.join(root, "sample-data.js"), output, "utf8");
fs.writeFileSync(path.join(root, "fixtures", "sample-snapshots.json"), snapshotBundleText, "utf8");
console.log("Wrote sample-data.js and fixtures/sample-snapshots.json");
