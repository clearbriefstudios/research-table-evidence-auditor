import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const exists = (name) => fs.existsSync(path.join(root, name));

test("project files exist and the local logo matches the ClearBrief source", () => {
  for (const file of [
    "index.html",
    "style.css",
    "app.js",
    "audit.js",
    "sample-data.js",
    "README.md",
    "clearbrief-logo.png",
    "fixtures/sample-research.csv",
    "fixtures/sample-snapshots.json",
    "fixtures/snapshots/northwind-about.html",
    "fixtures/snapshots/northwind-metrics.html",
    "fixtures/snapshots/meridian-review.html",
    "scripts/build-sample.mjs"
  ]) {
    assert.equal(exists(file), true, "missing " + file);
  }
  const logo = fs.readFileSync(path.join(root, "clearbrief-logo.png"));
  assert.deepEqual([...logo.subarray(0, 8)], [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  const sourceLogo = path.resolve(root, "../../data/clearbrief_logo.png");
  if (fs.existsSync(sourceLogo)) {
    assert.deepEqual(logo, fs.readFileSync(sourceLogo));
  }
});

test("index.html loads only local scripts, styles and image assets", () => {
  const html = read("index.html");
  const tags = [...html.matchAll(/<(script|img|link|iframe|object|embed)\b[^>]*>/gi)].map((match) => match[0]);
  for (const tag of tags) {
    const attrs = [...tag.matchAll(/\b(?:src|href)\s*=\s*"([^"]*)"/gi)].map((match) => match[1]);
    for (const value of attrs) {
      assert.equal(/^(?:https?:)?\/\//i.test(value), false, "remote asset reference found: " + value);
    }
  }
  assert.equal(/@import/i.test(html), false);
  assert.equal(/<iframe\b|<object\b|<embed\b/i.test(html), false);
  const scriptSources = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(scriptSources, ["audit.js", "sample-data.js", "app.js"]);
  for (const source of scriptSources) assert.equal(exists(source), true, "missing local script " + source);
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, "inline script found");
  const styles = [...html.matchAll(/<link[^>]+href="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(styles, ["style.css"]);
  const images = [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(images, ["clearbrief-logo.png"]);
  assert.equal(/\sstyle="/i.test(html), false, "inline style found");
});

test("index.html shows the done-for-you audit CTA above the footer", () => {
  const html = read("index.html");
  const ctaStart = html.indexOf('id="cta-heading"');
  const footerStart = html.indexOf('<footer class="footer">');
  assert.ok(ctaStart > -1, "missing CTA heading");
  assert.ok(footerStart > ctaStart, "CTA block must appear above the footer");
  assert.match(html, /<h2 id="cta-heading">Need this audit run for you\?<\/h2>/);
  assert.match(html, /ClearBrief Studios can run the evidence audit on your research table and return written findings for USD 15\./);
  assert.match(html, /<a[^>]+href="https:\/\/ko-fi\.com\/clearbrief\/commissions"[^>]*>Order a USD 15 audit on Ko-fi<\/a>/);
  assert.match(html, /<a href="mailto:clearbrief\.studios@proton\.me">clearbrief\.studios@proton\.me<\/a>/);
});

test("stylesheets and scripts contain no remote loads or network APIs", () => {
  const css = read("style.css");
  assert.equal(/@import|@font-face|url\s*\(/i.test(css), false);
  assert.equal(/https?:/i.test(css), false);
  assert.match(css, /@media\s*\(max-width:\s*520px\)/);
  assert.match(css, /\.table-wrap\s*\{[^}]*overflow-x:\s*auto/);

  for (const file of ["app.js", "sample-data.js", "audit.js"]) {
    const source = read(file);
    assert.equal(/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/.test(source), false, file + " uses a network API");
    assert.equal(/new\s+(?:Image|Worker)\b/.test(source), false, file + " creates a remote-capable object");
    assert.equal(/\bimport\s*\(/.test(source), false, file + " uses dynamic import");
    assert.equal(/https?:\/\//i.test(source) && file === "app.js", false, "app.js contains a URL");
  }
  const app = read("app.js");
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(/.test(app), false, "app.js uses an unsafe HTML sink");
  assert.match(app, /\.textContent\s*=/);
  assert.match(app, /document\.createElement/);
});

test("all JavaScript files pass node --check", () => {
  for (const file of [
    "audit.js",
    "sample-data.js",
    "app.js",
    "scripts/build-sample.mjs",
    "tests/audit.test.mjs",
    "tests/static.test.mjs",
    "tests/app-smoke.test.mjs"
  ]) {
    execFileSync(process.execPath, ["--check", path.join(root, file)], { stdio: "pipe" });
  }
});

test("HTML ids are unique, labels are wired and every app.js id exists in the page", () => {
  const html = read("index.html");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "duplicate HTML ids found");
  const controls = [...html.matchAll(/<(input|textarea|select)\b[^>]*\bid="([^"]+)"/g)].map((match) => match[2]);
  assert.ok(controls.length >= 5);
  for (const controlId of controls) {
    assert.match(html, new RegExp('for="' + controlId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '"'), "control " + controlId + " has no label");
  }
  for (const match of html.matchAll(/<button\b[^>]*>/g)) {
    assert.match(match[0], /type="button"/);
  }
  const app = read("app.js");
  const usedIds = [...new Set([...app.matchAll(/byId\("([^"]+)"\)/g)].map((match) => match[1]))];
  assert.ok(usedIds.length >= 20);
  for (const usedId of usedIds) {
    assert.ok(ids.includes(usedId), "app.js references missing id " + usedId);
  }
});

test("visible HTML and README copy follow the ClearBrief house style", () => {
  const html = read("index.html");
  const visible = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&middot;|·/g, " ")
    .replace(/&[a-z]+;/gi, " ");
  const sources = {
    "index.html": visible,
    "README.md": read("README.md")
  };
  const triplet = /\b\w+(?:[ -]\w+)?,\s+\w+(?:[ -]\w+)?\s+and\s+\w+(?:[ -]\w+)?/i;
  const notJust = /\bnot just\b[^.]{0,80}\bbut\b/i;
  for (const [name, text] of Object.entries(sources)) {
    assert.equal(/[\u2013\u2014]/.test(text), false, name + " contains an en dash or em dash");
    assert.equal(triplet.test(text), false, name + " contains three-item list phrasing: " + (text.match(triplet) || [""])[0]);
    assert.equal(notJust.test(text), false, name + " contains a not-just phrasing");
    assert.equal(/\b(?:lorem ipsum|TODO|TBD)\b/i.test(text), false, name + " contains placeholder wording");
    assert.equal(/\bplaceholder\b/i.test(text), false, name + " contains placeholder wording");
  }
  for (const match of visible.matchAll(/\b(I|my|mine)\b/g)) {
    assert.fail("first-person visible copy found: " + match[0] + " in " + visible.slice(Math.max(0, match.index - 30), match.index + 30));
  }
  assert.equal(/\bplaceholder=/.test(html), false);
  assert.equal(/\b(?:Carlos|Team)\b/.test(visible), false, "visible copy uses the wrong brand name");
  assert.match(visible, /ClearBrief Studios/);
});

test("project text files contain no literal em dash or en dash", () => {
  const files = [
    "index.html",
    "style.css",
    "app.js",
    "audit.js",
    "sample-data.js",
    "README.md",
    "scripts/build-sample.mjs",
    "fixtures/sample-research.csv",
    "fixtures/sample-snapshots.json",
    "fixtures/snapshots/northwind-about.html",
    "fixtures/snapshots/northwind-metrics.html",
    "fixtures/snapshots/meridian-review.html",
    "tests/audit.test.mjs",
    "tests/static.test.mjs",
    "tests/app-smoke.test.mjs"
  ];
  for (const file of files) {
    const text = read(file);
    assert.equal(/[\u2013\u2014]/.test(text), false, file + " contains an en or em dash");
  }
});

test("README documents purpose, inputs, metadata, normalization, statuses, exports, privacy, run, tests and limits", () => {
  const readme = read("README.md");
  for (const section of [
    "Purpose",
    "Who it serves",
    "Inputs",
    "Snapshot URL metadata",
    "Normalization rules",
    "Status meanings",
    "Exceptions and flags",
    "Outputs and exports",
    "Privacy",
    "Run",
    "Tests",
    "Limits",
    "What it cannot verify"
  ]) {
    assert.match(readme, new RegExp("^## " + section + "$", "m"), "missing README section " + section);
  }
  assert.match(readme, /no network request/i);
  assert.match(readme, /node --test tests\/\*\.mjs/);
  assert.match(readme, /ClearBrief Studios/);
  assert.match(readme, /INPUT NEEDED/);
  assert.match(readme, /no wall-clock timestamps/i);
  assert.match(readme, /5000 data rows/);
});
