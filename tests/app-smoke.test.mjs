import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");

class FakeElement {
  constructor(tagName, id) {
    this.tagName = String(tagName).toUpperCase();
    this.id = id || "";
    this.children = [];
    this.parent = null;
    this.attrs = {};
    this.listeners = {};
    this.className = "";
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.files = [];
    this.nodeType = 1;
    this._text = "";
  }
  appendChild(child) {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index !== -1) this.children.splice(index, 1);
    child.parent = null;
    return child;
  }
  get firstChild() {
    return this.children[0] || null;
  }
  set textContent(value) {
    this._text = String(value == null ? "" : value);
    this.children = [];
  }
  get textContent() {
    if (this.children.length > 0) return this.children.map((child) => child.textContent).join("");
    return this._text;
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
  addEventListener(type, handler) {
    this.listeners[type] = handler;
  }
  remove() {
    if (this.parent) this.parent.removeChild(this);
  }
  click() {
    if (this.listeners.click) this.listeners.click({});
  }
}

function buildDom(html) {
  const elements = new Map();
  for (const match of html.matchAll(/<([a-z0-9]+)\b[^>]*\bid="([^"]+)"[^>]*>/gi)) {
    elements.set(match[2], new FakeElement(match[1], match[2]));
  }
  const body = new FakeElement("body");
  const createdTags = [];
  const document = {
    body,
    getElementById(id) {
      if (!elements.has(id)) throw new Error("Missing element id " + id);
      return elements.get(id);
    },
    createElement(tag) {
      createdTags.push(String(tag).toLowerCase());
      return new FakeElement(tag);
    }
  };
  return { document, elements, createdTags };
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function settle() {
  for (let i = 0; i < 12; i++) await flush();
}

function boot() {
  const html = read("index.html");
  const { document, elements, createdTags } = buildDom(html);
  const createdBlobs = [];
  const context = {
    document,
    URL: {
      createObjectURL: (blob) => { createdBlobs.push(blob); return "blob:local"; },
      revokeObjectURL: () => {}
    },
    Blob,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    FileReader: function FileReader() {},
    TextEncoder,
    console
  };
  context.globalThis = context;
  vm.createContext(context);
  context.ClearBriefResearchAudit = require("../audit.js");
  context.CLEARBRIEF_RESEARCH_SAMPLE = require("../sample-data.js");
  vm.runInContext(read("app.js"), context);
  return { elements, createdBlobs, createdTags, context };
}

test("app starts neutral, reports INPUT NEEDED for empty inputs and clears back to neutral without a PASS", async () => {
  const { elements, createdBlobs } = boot();
  const banner = elements.get("status-banner");

  assert.match(banner.textContent, /^Awaiting inputs/);
  assert.equal(banner.textContent.includes("PASS"), false);
  assert.equal(banner.className, "status-banner neutral");
  assert.equal(elements.get("result-body").hidden, true);
  assert.equal(elements.get("verified-csv-btn").disabled, true);
  assert.equal(elements.get("exceptions-csv-btn").disabled, true);
  assert.equal(elements.get("markdown-btn").disabled, true);
  assert.equal(createdBlobs.length, 0);

  elements.get("run-btn").click();
  await settle();
  assert.match(banner.textContent, /^INPUT NEEDED/);
  assert.equal(banner.className, "status-banner input");
  assert.equal(elements.get("error-panel").hidden, false);
  assert.ok(elements.get("error-list").children.some((item) => /csv_empty/.test(item.textContent)));
  assert.ok(elements.get("error-list").children.some((item) => /snapshots_empty/.test(item.textContent)));
  assert.equal(elements.get("result-body").hidden, false);
  assert.equal(elements.get("metrics").children.length, 7);
  assert.equal(elements.get("verified-empty").hidden, false);
  assert.equal(elements.get("verified-csv-btn").disabled, true);
  assert.equal(elements.get("exceptions-csv-btn").disabled, true);
  assert.equal(elements.get("markdown-btn").disabled, false);

  elements.get("clear-btn").click();
  assert.match(banner.textContent, /^Awaiting inputs/);
  assert.equal(banner.textContent.includes("PASS"), false);
  assert.equal(banner.className, "status-banner neutral");
  assert.equal(elements.get("result-body").hidden, true);
  assert.equal(elements.get("error-panel").hidden, true);
  assert.equal(elements.get("verified-csv-btn").disabled, true);
  assert.equal(elements.get("snapshot-bundle-input").value, "");
  assert.equal(elements.get("csv-name").textContent, "No file selected");
});

test("sample button loads the bundle, shows PASS with tables and downloads deterministic exports", async () => {
  const { elements, createdBlobs } = boot();
  const banner = elements.get("status-banner");
  elements.get("sample-btn").click();
  await settle();

  assert.match(banner.textContent, /^PASS/);
  assert.equal(banner.className, "status-banner pass");
  assert.equal(banner.textContent.includes("6 of 6 rows verified"), true);
  assert.equal(elements.get("result-body").hidden, false);
  assert.equal(elements.get("error-panel").hidden, true);
  assert.equal(elements.get("metrics").children.length, 7);
  assert.equal(elements.get("verified-rows").children.length, 6);
  assert.equal(elements.get("exception-empty").hidden, false);
  assert.equal(elements.get("conflict-empty").hidden, false);
  assert.equal(elements.get("coverage-rows").children.length, 3);
  assert.equal(elements.get("verified-csv-btn").disabled, false);
  assert.equal(elements.get("exceptions-csv-btn").disabled, false);
  assert.equal(elements.get("markdown-btn").disabled, false);
  assert.match(elements.get("csv-input").value, /^entity,field,value,source_url,supporting_quote,accessed_date/);
  assert.match(elements.get("snapshot-bundle-input").value, /https:\/\/example\.org\/northwind\/about\?a=1&b=2/);

  const firstRow = elements.get("verified-rows").children[0];
  assert.equal(firstRow.children[0].textContent, "1");
  assert.match(firstRow.children[1].textContent, /pass/);
  assert.equal(firstRow.children[2].textContent, "Northwind Analytics");
  assert.match(firstRow.children[5].textContent, /https:\/\/example\.org\/northwind\/about\?a=1&b=2/);
  assert.match(firstRow.children[7].textContent, /Yes/);

  elements.get("verified-csv-btn").click();
  elements.get("exceptions-csv-btn").click();
  elements.get("markdown-btn").click();
  assert.equal(createdBlobs.length, 3);
  const [verifiedBlob, exceptionsBlob, markdownBlob] = createdBlobs;
  const verifiedText = await verifiedBlob.text();
  const exceptionsText = await exceptionsBlob.text();
  const markdownText = await markdownBlob.text();
  assert.equal(verifiedText.trim().split("\n").length, 7);
  assert.equal(exceptionsText, "row,status,entity,field,value,source_url,supporting_quote,accessed_date,canonical_url,snapshot_matched,snapshot_source,flags,detail\n");
  assert.match(markdownText, /^# Research Table Evidence Audit/);
  assert.match(markdownText, /^Status: PASS$/m);
  assert.match(elements.get("export-note").textContent, /Downloaded clearbrief-research-audit-summary\.md/);
});

test("user content is rendered as text and input changes reset a stale PASS", async () => {
  const { elements, createdTags } = boot();
  const banner = elements.get("status-banner");
  const csvInput = elements.get("csv-input");
  const bundleInput = elements.get("snapshot-bundle-input");

  csvInput.value = [
    "entity,field,value,source_url,supporting_quote,accessed_date",
    "\"<script>alert(1)</script>\",\"<img src=x onerror=alert(2)>\",10,https://example.org/x,Value is 10.,2026-03-18"
  ].join("\n") + "\n";
  csvInput.listeners.input();
  bundleInput.value = JSON.stringify({ "https://example.org/x": "<p>Value is 10.</p>" });
  bundleInput.listeners.input();
  elements.get("run-btn").click();
  await settle();

  assert.match(banner.textContent, /^PASS/);
  const firstRow = elements.get("verified-rows").children[0];
  assert.equal(firstRow.children[2].textContent, "<script>alert(1)</script>");
  assert.equal(firstRow.children[3].textContent, "<img src=x onerror=alert(2)>");
  assert.equal(createdTags.includes("script"), false);
  assert.equal(createdTags.includes("img"), false);

  csvInput.value = "entity,field\n";
  csvInput.listeners.input();
  assert.match(banner.textContent, /^Inputs ready/);
  assert.equal(banner.textContent.includes("PASS"), false);
  assert.equal(elements.get("result-body").hidden, true);
  assert.equal(elements.get("verified-csv-btn").disabled, true);
  assert.equal(elements.get("markdown-btn").disabled, true);
});

test("file inputs read CSV and multiple snapshot files, then clear resets names and results", async () => {
  const { elements } = boot();
  const banner = elements.get("status-banner");
  const csvFileInput = elements.get("csv-file");
  const snapshotInput = elements.get("snapshot-files");

  csvFileInput.files = [{
    name: "research.csv",
    text: async () => "entity,field,value,source_url,supporting_quote,accessed_date\nAcme,Revenue,38%,https://example.org/a,Margin was 38 percent.,2026-03-18\n"
  }];
  csvFileInput.listeners.change();
  await settle();
  assert.equal(elements.get("csv-name").textContent, "research.csv");

  snapshotInput.files = [
    {
      name: "a.html",
      size: 80,
      text: async () => '<link rel="canonical" href="https://example.org/a"><p>Margin was 38 percent.</p>'
    }
  ];
  snapshotInput.listeners.change();
  await settle();
  assert.equal(elements.get("snapshot-files-name").textContent, "a.html");

  elements.get("run-btn").click();
  await settle();
  assert.match(banner.textContent, /^PASS/);
  assert.equal(elements.get("verified-rows").children.length, 1);

  elements.get("clear-btn").click();
  assert.match(banner.textContent, /^Awaiting inputs/);
  assert.equal(elements.get("csv-name").textContent, "No file selected");
  assert.equal(elements.get("snapshot-files-name").textContent, "No file selected");
  assert.equal(elements.get("result-body").hidden, true);
});

test("duplicate identical snapshot sources render as escaped text in coverage and loaded snapshot index", async () => {
  const { elements, createdTags } = boot();
  const banner = elements.get("status-banner");
  elements.get("csv-input").value = "entity,field,value,source_url,supporting_quote,accessed_date\nAcme,Revenue,10,https://example.org/a,Revenue was 10.,2026-03-18\n";
  const snapshotInput = elements.get("snapshot-files");
  snapshotInput.files = [
    {
      name: "kept.html",
      size: 80,
      text: async () => '<link rel="canonical" href="https://example.org/a"><p>Revenue was 10.</p>'
    },
    {
      name: "dup<img src=x>.html",
      size: 80,
      text: async () => '<meta property="og:url" content="https://example.org/a/"><p>Revenue was 10.</p>'
    }
  ];
  snapshotInput.listeners.change();
  await settle();
  elements.get("run-btn").click();
  await settle();

  assert.match(banner.textContent, /^PASS/);
  const coverageRow = elements.get("coverage-rows").children[0];
  assert.equal(coverageRow.children[3].textContent, "kept.html");
  assert.equal(coverageRow.children[4].textContent, "dup<img src=x>.html");
  const indexRow = elements.get("snapshot-index-rows").children[0];
  assert.equal(indexRow.children[0].textContent, "https://example.org/a");
  assert.equal(indexRow.children[1].textContent, "kept.html");
  assert.equal(indexRow.children[2].textContent, "dup<img src=x>.html");
  assert.equal(createdTags.includes("img"), false);
  assert.equal(elements.get("snapshot-index-empty").hidden, true);
});
