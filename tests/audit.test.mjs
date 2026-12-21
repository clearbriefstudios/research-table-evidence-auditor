import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const A = require("../audit.js");
const S = require("../sample-data.js");
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

const HEADER = "entity,field,value,source_url,supporting_quote,accessed_date";

function makeCsv(rows, header = HEADER) {
  return [header, ...rows].join("\n") + "\n";
}

function bundleFor(map) {
  return JSON.stringify(map);
}

function auditRows(rows, snapshots, extra = {}) {
  return A.auditResearchTable({
    csvText: makeCsv(rows),
    snapshotBundleText: bundleFor(snapshots),
    ...extra
  });
}

function rowCsv(entity, field, value, url, quote, date = "2026-03-18") {
  const esc = (v) => {
    const text = String(v);
    if (/[",\n\r]/.test(text)) return "\"" + text.replace(/"/g, "\"\"") + "\"";
    return text;
  };
  return [entity, field, value, url, quote, date].map(esc).join(",");
}

// CSV parsing

test("CSV parser handles BOM, CRLF, quoted commas, escaped quotes, embedded newlines and blank trailing lines", () => {
  const csv = "\uFEFF" + [
    HEADER,
    "Acme,Revenue,\"1,200\",https://example.org/a,\"Line one",
    "Line two with \"\"quote\"\"\",2026-03-18",
    "",
    ""
  ].join("\r\n");
  const parsed = A.parseResearchCsv(csv);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.rows.length, 1);
  assert.deepEqual(parsed.rows[0].cells, [
    "Acme",
    "Revenue",
    "1,200",
    "https://example.org/a",
    "Line one\r\nLine two with \"quote\"",
    "2026-03-18"
  ]);
});

test("CSV parser rejects an inexact header or wrong order with csv_schema", () => {
  const wrongOrder = A.parseResearchCsv("entity,value,field,source_url,supporting_quote,accessed_date\nA,B,C,D,E,2026-01-01\n");
  assert.equal(wrongOrder.ok, false);
  assert.equal(wrongOrder.errors[0].code, "csv_schema");
  const extra = A.parseResearchCsv("entity,field,value,source_url,supporting_quote,accessed_date,extra\n");
  assert.equal(extra.ok, false);
  assert.equal(extra.errors[0].code, "csv_schema");
});

test("CSV parser reports malformed quotes and unterminated fields", () => {
  const badQuote = A.parseCsv("a,b\n\"x\"y,z\n");
  assert.equal(badQuote.ok, false);
  assert.equal(badQuote.error.code, "csv_malformed");
  const unterminated = A.parseCsv("a,b\n\"x,z\n");
  assert.equal(unterminated.ok, false);
  assert.equal(unterminated.error.code, "csv_malformed");
  const middleQuote = A.parseCsv("a,b\nx\"y,z\n");
  assert.equal(middleQuote.ok, false);
  assert.equal(middleQuote.error.code, "csv_malformed");
});

test("CSV parser rejects empty input, header-only input and wrong row column counts as flags", () => {
  const empty = A.auditResearchTable({ csvText: "", snapshotBundleText: "{}" });
  assert.equal(empty.status, "INPUT NEEDED");
  assert.ok(empty.errors.some((e) => e.code === "csv_empty"));

  const headerOnly = A.auditResearchTable({ csvText: HEADER + "\n", snapshotBundleText: "{}" });
  assert.equal(headerOnly.status, "INPUT NEEDED");
  assert.ok(headerOnly.errors.some((e) => e.code === "csv_no_rows"));

  const short = A.auditResearchTable({
    csvText: makeCsv(["Acme,Revenue,10,https://example.org/a"]),
    snapshotBundleText: bundleFor({ "https://example.org/a": "<p>Ten</p>" })
  });
  assert.equal(short.rows[0].flags.includes("column_count"), true);
  assert.equal(short.rows[0].status, "fail");
  assert.equal(short.status, "FAIL");
});

test("missing required fields are flagged with missing_field", () => {
  const result = A.auditResearchTable({
    csvText: makeCsv([",Revenue,,https://example.org/a,,2026-03-18"]),
    snapshotBundleText: bundleFor({ "https://example.org/a": "<p>Revenue was 10</p>" })
  });
  const row = result.rows[0];
  assert.ok(row.flags.includes("missing_field"));
  assert.match(row.detail, /entity/);
  assert.match(row.detail, /value/);
  assert.equal(row.status, "fail");
  assert.equal(row.snapshotMatched, false);
});

test("accessed_date validates real ISO dates including leap years", () => {
  assert.equal(A.isValidIsoDate("2024-02-29"), true);
  assert.equal(A.isValidIsoDate("2026-02-29"), false);
  assert.equal(A.isValidIsoDate("2026-02-30"), false);
  assert.equal(A.isValidIsoDate("2026-13-01"), false);
  assert.equal(A.isValidIsoDate("2026-00-10"), false);
  assert.equal(A.isValidIsoDate("2026-3-8"), false);
  assert.equal(A.isValidIsoDate("0000-01-01"), false);
  const bad = auditRows(
    [rowCsv("Acme", "Metric", "10", "https://example.org/a", "Value is 10.", "2026-02-30")],
    { "https://example.org/a": "<p>Value is 10.</p>" }
  );
  assert.ok(bad.rows[0].flags.includes("invalid_date"));
  assert.equal(bad.status, "FAIL");
});

test("CSV byte and row limits fail closed", () => {
  const large = "a".repeat(A.LIMITS.maxCsvBytes + 1);
  const tooLarge = A.auditResearchTable({ csvText: large, snapshotBundleText: "{}" });
  assert.ok(tooLarge.errors.some((e) => e.code === "csv_too_large"));
  assert.equal(tooLarge.status, "INPUT NEEDED");

  const lines = [HEADER];
  for (let i = 0; i < A.LIMITS.maxCsvRows + 1; i++) {
    lines.push("Acme,Field,1,https://example.org/a,Quote " + i + ",2026-03-18");
  }
  const tooMany = A.auditResearchTable({ csvText: lines.join("\n"), snapshotBundleText: "{}" });
  assert.ok(tooMany.errors.some((e) => e.code === "csv_too_many_rows"));
  assert.equal(tooMany.status, "INPUT NEEDED");
});

// URL canonicalization

test("URL canonicalization lowercases scheme and host, strips default ports, fragments and trailing slashes", () => {
  assert.equal(A.canonicalizeUrl("HTTPS://Example.ORG:443/Path/?b=2#frag"), "https://example.org/Path?b=2");
  assert.equal(A.canonicalizeUrl("http://Example.org:80"), "http://example.org/");
  assert.equal(A.canonicalizeUrl("http://Example.org:80/"), "http://example.org/");
  assert.equal(A.canonicalizeUrl("https://example.org:8443/a/"), "https://example.org:8443/a");
  assert.equal(A.canonicalizeUrl("http://example.org/a/"), "http://example.org/a");
  assert.equal(A.canonicalizeUrl("http://example.org/a"), "http://example.org/a");
});

test("URL canonicalization removes tracking parameters and sorts remaining query parameters deterministically", () => {
  const canonical = A.canonicalizeUrl("https://Example.org/r?utm_source=x&b=2&UTM_Medium=y&gclid=1&a=3&fbclid=2&mc_cid=3&mc_eid=4&a=1#top");
  assert.equal(canonical, "https://example.org/r?a=1&a=3&b=2");
});

test("URL canonicalization rejects non-http schemes, relative URLs and malformed input", () => {
  assert.equal(A.canonicalizeUrl("ftp://example.org/a"), null);
  assert.equal(A.canonicalizeUrl("javascript:alert(1)"), null);
  assert.equal(A.canonicalizeUrl("mailto:user@example.org"), null);
  assert.equal(A.canonicalizeUrl("/relative/path"), null);
  assert.equal(A.canonicalizeUrl("not a url"), null);
  assert.equal(A.canonicalizeUrl(""), null);
  assert.equal(A.canonicalizeUrl(null), null);
  const result = auditRows(
    [rowCsv("Acme", "Metric", "10", "ftp://example.org/a", "Value is 10.")],
    { "https://example.org/a": "<p>Value is 10.</p>" }
  );
  assert.ok(result.rows[0].flags.includes("invalid_url"));
  assert.equal(result.status, "FAIL");
});

// Snapshot parsing

test("JSON snapshot bundle supports object mapping and array of url and content objects", () => {
  const asObject = A.parseSnapshotBundle(JSON.stringify({
    "https://example.org/a": "<html><body><p>Alpha value 10.</p></body></html>"
  }));
  assert.equal(asObject.errors.length, 0);
  assert.equal(asObject.entries.length, 1);
  assert.equal(asObject.entries[0].url, "https://example.org/a");
  assert.equal(asObject.entries[0].text, "Alpha value 10.");

  const asArray = A.parseSnapshotBundle(JSON.stringify([
    { url: "https://example.org/b", content: "Plain text line" },
    { url: "https://example.org/c", content: "<ul><li>One</li><li>Two</li></ul>" }
  ]));
  assert.equal(asArray.errors.length, 0);
  assert.equal(asArray.entries.length, 2);
  assert.equal(asArray.entries[0].format, "text");
  assert.equal(asArray.entries[1].format, "html");
  assert.match(asArray.entries[1].text, /One\s+Two/);
});

test("JSON snapshot bundle reports malformed JSON, shape, entries and URLs", () => {
  assert.equal(A.parseSnapshotBundle("{bad").errors[0].code, "snapshot_json_invalid");
  assert.equal(A.parseSnapshotBundle("[]").errors.length, 0);
  assert.equal(A.parseSnapshotBundle("42").errors[0].code, "snapshot_bundle_shape");
  const invalidEntries = A.parseSnapshotBundle(JSON.stringify([
    { url: "https://example.org/a", content: 42 },
    { url: "ftp://example.org/a", content: "text" },
    { url: "https://example.org/ok", content: "fine" }
  ]));
  assert.equal(invalidEntries.errors.length, 2);
  assert.ok(invalidEntries.errors.some((e) => e.code === "snapshot_entry_invalid"));
  assert.ok(invalidEntries.errors.some((e) => e.code === "invalid_url"));
  assert.equal(invalidEntries.entries.length, 1);
  const objectInvalid = A.parseSnapshotBundle(JSON.stringify({ "https://example.org/a": { nested: true } }));
  assert.equal(objectInvalid.errors[0].code, "snapshot_entry_invalid");
});

test("HTML snapshot URL extraction follows canonical link, og:url, url meta and first-line priority", () => {
  const canonicalHtml = `<!doctype html><html><head>
    <meta content="https://example.org/og" property="og:url">
    <link href="https://example.org/canonical?utm_source=x&amp;b=2&amp;a=1" rel="alternate canonical">
  </head><body><p>Text</p></body></html>`;
  const canonicalFile = A.parseSnapshotFile({ name: "page.html", content: canonicalHtml });
  assert.equal(canonicalFile.errors.length, 0);
  assert.equal(canonicalFile.entries[0].url, "https://example.org/canonical?a=1&b=2");

  const ogHtml = `<html><head><meta property="og:url" content="https://example.org/og/"></head><body>Text</body></html>`;
  assert.equal(A.parseSnapshotFile({ name: "page.html", content: ogHtml }).entries[0].url, "https://example.org/og");

  const metaHtml = `<html><head><meta name="url" content="https://example.org/named"></head><body>Text</body></html>`;
  assert.equal(A.parseSnapshotFile({ name: "page.htm", content: metaHtml }).entries[0].url, "https://example.org/named");

  const commentHtml = `<!-- URL: https://example.org/line/?utm_campaign=launch#frag -->\n<!doctype html>\n<html><body>Text</body></html>`;
  assert.equal(A.parseSnapshotFile({ name: "page.html", content: commentHtml }).entries[0].url, "https://example.org/line");
});

test("plain text and HTML snapshot files require a first-line URL and reject unsupported or missing metadata", () => {
  const text = A.parseSnapshotFile({ name: "source.txt", content: "\n  URL: https://example.org/text#frag\nBody line\n" });
  assert.equal(text.errors.length, 0);
  assert.equal(text.entries[0].url, "https://example.org/text");
  assert.equal(text.entries[0].format, "text");

  const commentText = A.parseSnapshotFile({ name: "source.txt", content: "<!-- URL: https://example.org/c -->\nBody\n" });
  assert.equal(commentText.errors.length, 0);

  const missing = A.parseSnapshotFile({ name: "source.html", content: "<html><body>No URL here</body></html>" });
  assert.equal(missing.errors[0].code, "missing_snapshot_url");

  const missingText = A.parseSnapshotFile({ name: "source.txt", content: "\n\nplain line\nURL: https://example.org/late\n" });
  assert.equal(missingText.errors[0].code, "missing_snapshot_url");

  const invalid = A.parseSnapshotFile({ name: "source.html", content: '<link rel="canonical" href="ftp://example.org/a"><p>Text</p>' });
  assert.equal(invalid.errors[0].code, "invalid_url");

  const unsupported = A.parseSnapshotFile({ name: "source.pdf", content: "text" });
  assert.equal(unsupported.errors[0].code, "snapshot_type_unsupported");
});

test("HTML extraction strips script, style, noscript and template, decodes entities and separates table and list cells", () => {
  const html = `<!doctype html><html><head>
    <style>.hidden { color: red; }</style>
    <script>var secret = "do not keep";</script>
  </head><body>
    <!-- comment text -->
    <h1>Report</h1>
    <p>Gross&nbsp;margin &amp; growth &#37; &#x24;1,200 &quot;quoted&quot;.</p>
    <noscript>noscript secret</noscript>
    <template><p>template secret</p></template>
    <table><tr><td>Cell A</td><td>Cell B</td></tr></table>
    <ul><li>Item one</li><li>Item two</li></ul>
    <p>&lt;script&gt;encoded&lt;/script&gt;</p>
  </body></html>`;
  const text = A.extractHtmlText(html);
  assert.equal(text.includes("secret"), false);
  assert.equal(text.includes("hidden"), false);
  assert.equal(text.includes("comment text"), false);
  assert.match(text, /Gross margin & growth % \$1,200 "quoted"\./);
  assert.match(text, /Cell A Cell B/);
  assert.match(text, /\nItem one\nItem two/);
  assert.match(text, /<script>encoded<\/script>/);
  assert.equal(A.extractSnapshotText("Plain &amp; text").includes("&amp;"), true);
});

test("HTML entity decoder handles named, decimal, hex and invalid entities", () => {
  assert.equal(A.decodeHtmlEntities("&amp;&lt;&gt;&quot;&apos;&nbsp;&ldquo;x&rdquo;"), "&<>\"'\u00A0\u201Cx\u201D");
  assert.equal(A.decodeHtmlEntities("&#37; &#x24; &#x1F600;"), "% $ \u{1F600}");
  assert.equal(A.decodeHtmlEntities("&unknown; &#x110000; &#0;"), "&unknown; &#x110000; &#0;");
});

// Normalization and quote matching

test("normalizeText applies NFC, curly quote folding, dash folding, NBSP replacement and whitespace collapse", () => {
  const composed = "Caf\u00E9";
  const decomposed = "Cafe\u0301";
  assert.equal(A.normalizeText(decomposed), composed);
  assert.equal(A.normalizeText("  \u201CDon\u2019t\u201D \u2014 wait \u2013 ok\u00A0now \n\t end  "), "\"Don't\" - wait - ok now end");
  assert.equal(A.normalizeForMatch("Caf\u00E9  R\u00C9SUM\u00C9"), "caf\u00E9 r\u00E9sum\u00E9");
});

test("quote matching passes with normalized curly quotes, dashes and NBSP in the snapshot", () => {
  const result = auditRows(
    [rowCsv("Acme", "Region", "The \"East Asia\" desk", "https://example.org/a", "Coverage includes the \u201CEast Asia\u201D desk \u2014 now 38 percent.")],
    { "https://example.org/a": "<p>Coverage includes the &ldquo;East Asia&rdquo; desk \u2014 now 38&nbsp;percent.</p>" }
  );
  assert.equal(result.rows[0].status, "pass");
  assert.deepEqual(result.rows[0].flags, []);
  assert.equal(result.status, "PASS");
});

test("quote_not_found is raised when the snapshot exists and lacks the quote", () => {
  const result = auditRows(
    [rowCsv("Acme", "Revenue", "$1,200", "https://example.org/a", "Revenue reached USD 1,200.")],
    { "https://example.org/a": "<p>Revenue reached USD 1,300.</p>" }
  );
  assert.ok(result.rows[0].flags.includes("quote_not_found"));
  assert.equal(result.rows[0].snapshotMatched, false);
  assert.equal(result.status, "FAIL");
});

test("missing and empty snapshots produce quote_not_in_snapshot and INPUT NEEDED", () => {
  const missing = auditRows(
    [rowCsv("Acme", "Revenue", "10", "https://example.org/missing", "Revenue was 10.")],
    { "https://example.org/other": "<p>Revenue was 10.</p>" }
  );
  assert.equal(missing.status, "INPUT NEEDED");
  assert.equal(missing.rows[0].status, "input_needed");
  assert.ok(missing.rows[0].flags.includes("missing_snapshot"));
  assert.ok(missing.rows[0].flags.includes("quote_not_in_snapshot"));
  assert.equal(missing.counts.missingSnapshots, 1);
  assert.equal(missing.counts.unverified, 1);

  const empty = auditRows(
    [rowCsv("Acme", "Revenue", "10", "https://example.org/empty", "Revenue was 10.")],
    { "https://example.org/empty": "<html><head><script>var x = 'hidden';</script></head><body>   </body></html>" }
  );
  assert.equal(empty.status, "INPUT NEEDED");
  assert.equal(empty.rows[0].status, "input_needed");
  assert.ok(empty.rows[0].flags.includes("empty_snapshot"));
  assert.ok(empty.rows[0].flags.includes("quote_not_in_snapshot"));
  assert.equal(empty.counts.emptySnapshots, 1);
  assert.equal(empty.coverage[0].status, "empty");
});

// Value checks

test("text values require the normalized value phrase in the quote", () => {
  const pass = auditRows(
    [rowCsv("Acme", "Headquarters", "Austin, Texas", "https://example.org/a", "Headquartered in Austin, Texas since 2019.")],
    { "https://example.org/a": "<p>Headquartered in Austin, Texas since 2019.</p>" }
  );
  assert.equal(pass.rows[0].status, "pass");

  const fail = auditRows(
    [rowCsv("Acme", "Headquarters", "Denver, Colorado", "https://example.org/a", "Headquartered in Austin, Texas since 2019.")],
    { "https://example.org/a": "<p>Headquartered in Austin, Texas since 2019.</p>" }
  );
  assert.ok(fail.rows[0].flags.includes("value_mismatch"));
  assert.equal(fail.rows[0].status, "fail");
  assert.equal(fail.status, "FAIL");
});

test("extractQuantities normalizes thousands, signs, magnitude suffixes, currencies, percents and common units", () => {
  const quantities = A.extractQuantities(
    "$1,200 -$5 +3.5% 2.5M 3B 1.2K 4 million, USD 250, EUR 90, 4.5 kilometers 2 kg 3 miles 6 m 10 ft 8 hrs 7 days 2 months 5 years"
  );
  const summary = quantities.map((q) => [q.magnitude, q.currency, q.unit]);
  assert.deepEqual(summary, [
    [1200, "USD", null],
    [-5, "USD", null],
    [3.5, null, "percent"],
    [2500000, null, null],
    [3000000000, null, null],
    [1200, null, null],
    [4000000, null, null],
    [250, "USD", null],
    [90, "EUR", null],
    [4.5, null, "km"],
    [2, null, "kg"],
    [3, null, "mi"],
    [6, null, "m"],
    [10, null, "ft"],
    [8, null, "hr"],
    [7, null, "day"],
    [2, null, "month"],
    [5, null, "year"]
  ]);
  assert.equal(A.extractQuantities("10-20")[1].magnitude, 20);
  assert.equal(A.extractQuantities("10-20")[1].sign, 1);
  assert.equal(A.extractQuantities("Q2 2026").length, 1);
  assert.equal(A.extractQuantities("5m")[0].unit, "m");
  assert.equal(A.extractQuantities("5M")[0].magnitude, 5000000);
});

test("numeric equivalence passes for thousand separators, currencies, percents and units", () => {
  const cases = [
    ["$1,200", "Revenue was USD 1,200."],
    ["38%", "Margin was 38 percent."],
    ["4.5 km", "Length is 4.5 kilometers."],
    ["2.5M", "Users reached 2.5 million."],
    ["1200", "Count is 1,200."],
    ["5 kg", "Weight is 5 kilograms."],
    ["12 pct", "Share is 12 percent."],
    ["3 hrs", "Duration is 3 hours."]
  ];
  for (const [value, quote] of cases) {
    const result = auditRows(
      [rowCsv("Acme", "Metric", value, "https://example.org/a", quote)],
      { "https://example.org/a": "<p>" + quote + "</p>" }
    );
    assert.equal(result.rows[0].status, "pass", value + " should pass with quote: " + quote + " flags: " + result.rows[0].flags.join(","));
  }
});

test("numeric_mismatch is raised for a different magnitude and unit_mismatch for conflicting currency or unit", () => {
  const magnitude = auditRows(
    [rowCsv("Acme", "Revenue", "$1,200", "https://example.org/a", "Revenue was USD 1,300.")],
    { "https://example.org/a": "<p>Revenue was USD 1,300.</p>" }
  );
  assert.ok(magnitude.rows[0].flags.includes("numeric_mismatch"));

  const currency = auditRows(
    [rowCsv("Acme", "Revenue", "$5M", "https://example.org/a", "Revenue was EUR 5M.")],
    { "https://example.org/a": "<p>Revenue was EUR 5M.</p>" }
  );
  assert.ok(currency.rows[0].flags.includes("unit_mismatch"));

  const unit = auditRows(
    [rowCsv("Acme", "Distance", "5 km", "https://example.org/a", "Distance is 5 kg.")],
    { "https://example.org/a": "<p>Distance is 5 kg.</p>" }
  );
  assert.ok(unit.rows[0].flags.includes("unit_mismatch"));
});

test("date extraction normalizes ISO and named month formats and flags date_mismatch", () => {
  assert.deepEqual(A.extractDates("Published March 15, 2026 and 15 March 2026 and 2026-03-15"), [
    "2026-03-15",
    "2026-03-15",
    "2026-03-15"
  ]);
  assert.deepEqual(A.extractDates("Feb 29, 2024 and Feb 29, 2026"), ["2024-02-29"]);

  const iso = auditRows(
    [rowCsv("Acme", "Date", "2026-03-15", "https://example.org/a", "Published on 15 March 2026.")],
    { "https://example.org/a": "<p>Published on 15 March 2026.</p>" }
  );
  assert.equal(iso.rows[0].status, "pass");

  const named = auditRows(
    [rowCsv("Acme", "Date", "March 15, 2026", "https://example.org/a", "Published on 2026-03-15.")],
    { "https://example.org/a": "<p>Published on 2026-03-15.</p>" }
  );
  assert.equal(named.rows[0].status, "pass");

  const mismatch = auditRows(
    [rowCsv("Acme", "Date", "March 15, 2026", "https://example.org/a", "Published on 16 March 2026.")],
    { "https://example.org/a": "<p>Published on 16 March 2026.</p>" }
  );
  assert.ok(mismatch.rows[0].flags.includes("date_mismatch"));
});

// Duplicates and conflicts

test("exact normalized duplicate records flag later rows with duplicate_row", () => {
  const row = rowCsv("Acme", "Revenue", "$1,200", "https://example.org/a?utm_source=x", "Revenue was USD 1,200.");
  const result = auditRows(
    [row, row.replace("https://example.org/a?utm_source=x", "https://example.org/a#top")],
    { "https://example.org/a": "<p>Revenue was USD 1,200.</p>" }
  );
  assert.equal(result.rows[0].flags.includes("duplicate_row"), false);
  assert.ok(result.rows[1].flags.includes("duplicate_row"));
  assert.match(result.rows[1].detail, /row 1/);
  assert.equal(result.status, "FAIL");
  assert.equal(result.counts.exceptions, 1);
});

test("cross-source conflicts flag every row in the group with conflicting_values", () => {
  const result = auditRows(
    [
      rowCsv("Acme", "Revenue", "$5M", "https://example.org/a", "Revenue was $5M."),
      rowCsv("ACME", "revenue", "$6M", "https://example.org/b", "Revenue was $6M.")
    ],
    {
      "https://example.org/a": "<p>Revenue was $5M.</p>",
      "https://example.org/b": "<p>Revenue was $6M.</p>"
    }
  );
  assert.ok(result.rows[0].flags.includes("conflicting_values"));
  assert.ok(result.rows[1].flags.includes("conflicting_values"));
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].id, "C1");
  assert.equal(result.conflicts[0].rows.length, 2);
  assert.equal(result.counts.conflicts, 1);
  assert.equal(result.counts.conflictedRows, 2);
  assert.equal(result.status, "FAIL");
});

test("equivalent canonical value signatures do not trigger conflicts", () => {
  const result = auditRows(
    [
      rowCsv("Acme", "Revenue", "$1,200", "https://example.org/a", "Revenue was $1,200."),
      rowCsv("acme", "REVENUE", "USD 1,200", "https://example.org/b", "Revenue was USD 1,200."),
      rowCsv("Acme", "Founded", "March 15, 2026", "https://example.org/a", "Founded on 15 March 2026."),
      rowCsv("Acme", "Founded", "2026-03-15", "https://example.org/b", "Founded on March 15, 2026."),
      rowCsv("Acme", "Users", "2.5M", "https://example.org/a", "Users reached 2.5M."),
      rowCsv("Acme", "Users", "2.5 million", "https://example.org/b", "Users reached 2.5 million.")
    ],
    {
      "https://example.org/a": "<p>Revenue was $1,200. Founded on 15 March 2026. Users reached 2.5M.</p>",
      "https://example.org/b": "<p>Revenue was USD 1,200. Founded on March 15, 2026. Users reached 2.5 million.</p>"
    }
  );
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.rows.every((row) => row.status === "pass"), true);
  assert.equal(A.valueSignature("$1,200"), A.valueSignature("USD 1,200"));
  assert.notEqual(A.valueSignature("$1,200"), A.valueSignature("$1,300"));
});

// Snapshot collisions, limits and errors

test("identical canonical snapshot collisions dedupe while conflicting content collisions fail closed", () => {
  const csvText = makeCsv([
    rowCsv("Acme", "Revenue", "10", "https://example.org/a", "Revenue was 10.")
  ]);
  const identical = A.auditResearchTable({
    csvText,
    snapshotFiles: [
      { name: "one.html", content: '<link rel="canonical" href="https://example.org/a/"><p>Revenue was 10.</p>' },
      { name: "two.html", content: '<meta property="og:url" content="https://example.org/a?utm_source=x"><p>Revenue was 10.</p>' }
    ]
  });
  assert.equal(identical.status, "PASS");
  assert.equal(identical.deduplicatedSnapshots.length, 1);
  assert.equal(identical.counts.snapshots, 1);

  const conflict = A.auditResearchTable({
    csvText,
    snapshotFiles: [
      { name: "one.html", content: '<link rel="canonical" href="https://example.org/a"><p>Revenue was 10.</p>' },
      { name: "two.txt", content: "URL: https://example.org/a\nRevenue was 12." }
    ]
  });
  assert.equal(conflict.status, "INPUT NEEDED");
  assert.ok(conflict.errors.some((e) => e.code === "snapshot_url_collision"));
  assert.equal(conflict.snapshots[0].source, "one.html");
});

test("malformed snapshot entries make the overall status INPUT NEEDED", () => {
  const csvText = makeCsv([
    rowCsv("Acme", "Revenue", "10", "https://example.org/a", "Revenue was 10.")
  ]);
  const result = A.auditResearchTable({
    csvText,
    snapshotBundleText: JSON.stringify([
      { url: "https://example.org/a", content: "<p>Revenue was 10.</p>" },
      { url: "ftp://example.org/bad", content: "bad" }
    ])
  });
  assert.equal(result.status, "INPUT NEEDED");
  assert.ok(result.errors.some((e) => e.code === "invalid_url"));
  assert.equal(result.rows[0].status, "pass");
});

test("snapshot size, extracted text, count and total bounds are enforced", () => {
  const overFile = A.parseSnapshotFile({
    name: "huge.txt",
    content: "URL: https://example.org/a\n" + "a".repeat(A.LIMITS.maxSnapshotBytes)
  });
  assert.ok(overFile.errors.some((e) => e.code === "snapshot_too_large"));

  const overExtract = A.parseSnapshotFile({
    name: "big.txt",
    content: "URL: https://example.org/a\n" + "b".repeat(A.LIMITS.maxExtractedBytes + 1)
  });
  assert.ok(overExtract.errors.some((e) => e.code === "snapshot_text_too_large"));

  const entries = {};
  for (let i = 0; i < A.LIMITS.maxSnapshots + 1; i++) {
    entries["https://example.org/" + i] = "Text " + i;
  }
  const tooMany = A.auditResearchTable({
    csvText: makeCsv([rowCsv("Acme", "X", "1", "https://example.org/0", "Text 0.")]),
    snapshotBundleText: JSON.stringify(entries)
  });
  assert.ok(tooMany.errors.some((e) => e.code === "too_many_snapshots"));
  assert.equal(tooMany.status, "INPUT NEEDED");

  const total = A.auditResearchTable({
    csvText: makeCsv([rowCsv("Acme", "X", "1", "https://example.org/0", "Text 0.")]),
    snapshotFiles: [0, 1, 2, 3].map((i) => ({
      name: "big" + i + ".txt",
      content: "URL: https://example.org/" + i + "\nText " + i,
      size: 8 * 1024 * 1024
    }))
  });
  assert.ok(total.errors.some((e) => e.code === "snapshots_total_too_large"));
  assert.equal(total.status, "INPUT NEEDED");
});

test("no snapshot input at all yields INPUT NEEDED with snapshots_empty", () => {
  const result = A.auditResearchTable({
    csvText: makeCsv([rowCsv("Acme", "X", "1", "https://example.org/a", "Text 1.")])
  });
  assert.equal(result.status, "INPUT NEEDED");
  assert.ok(result.errors.some((e) => e.code === "snapshots_empty"));
  assert.ok(result.rows[0].flags.includes("missing_snapshot"));
});

// Sample and exports

test("bundled ClearBrief sample passes via pasted bundle and via uploaded snapshot files", () => {
  const viaBundle = A.auditResearchTable({
    csvText: S.csvText,
    snapshotBundleText: S.snapshotBundleText,
    snapshotBundleName: "sample-snapshots.json"
  });
  const viaFiles = A.auditResearchTable({
    csvText: S.csvText,
    snapshotFiles: S.snapshotFiles
  });
  for (const result of [viaBundle, viaFiles]) {
    assert.equal(result.status, "PASS");
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.counts, {
      rows: 6,
      verified: 6,
      exceptions: 0,
      unverified: 0,
      conflicts: 0,
      conflictedRows: 0,
      missingSnapshots: 0,
      emptySnapshots: 0,
      snapshots: 3,
      usedUrls: 3,
      coveredUrls: 3,
      snapshotCoveragePercent: 100
    });
    assert.equal(result.rows.every((row) => row.status === "pass"), true);
    assert.equal(result.coverage.every((entry) => entry.status === "present"), true);
  }
});

test("sample fixtures on disk match sample-data.js byte for byte", () => {
  const fixtureCsv = fs.readFileSync(path.join(root, "fixtures", "sample-research.csv"), "utf8");
  assert.equal(S.csvText, fixtureCsv);
  assert.equal(S.snapshotFiles.length, 3);
  for (const file of S.snapshotFiles) {
    const onDisk = fs.readFileSync(path.join(root, "fixtures", "snapshots", file.name), "utf8");
    assert.equal(file.content, onDisk);
  }
  const bundleOnDisk = fs.readFileSync(path.join(root, "fixtures", "sample-snapshots.json"), "utf8");
  assert.equal(S.snapshotBundleText, bundleOnDisk);
});

test("verified CSV export contains all rows deterministically and exceptions CSV contains only issue rows", () => {
  const result = auditRows(
    [
      rowCsv("Acme", "Revenue", "$1,200", "https://example.org/a", "Revenue was USD 1,200."),
      rowCsv("Acme", "Margin", "38%", "https://example.org/a", "Margin was 12 percent."),
      rowCsv("Beta", "Quote", "Line \"one\"", "https://example.org/b", "A missing quote")
    ],
    {
      "https://example.org/a": "<p>Revenue was USD 1,200. Margin was 12 percent.</p>",
      "https://example.org/b": "<p>Different body text 2026.</p>"
    }
  );
  const verified = A.buildVerifiedCsv(result);
  const exceptions = A.buildExceptionsCsv(result);
  assert.equal(verified, A.buildVerifiedCsv(result));
  assert.equal(exceptions, A.buildExceptionsCsv(result));
  const verifiedLines = verified.split("\n");
  assert.equal(verifiedLines[0], "row,status,entity,field,value,source_url,supporting_quote,accessed_date,canonical_url,snapshot_matched,snapshot_source,flags,detail");
  assert.equal(verifiedLines[1].startsWith("1,pass,Acme,Revenue,\"$1,200\""), true);
  assert.equal(verifiedLines[2].includes("numeric_mismatch"), true);
  assert.equal(verifiedLines[3].includes("quote_not_found"), true);
  assert.equal(verified.trim().split("\n").length, 4);
  const exceptionLines = exceptions.trim().split("\n");
  assert.equal(exceptionLines.length, 3);
  assert.equal(exceptionLines[1].startsWith("2,fail,Acme,Margin,38%"), true);
  assert.equal(exceptionLines[2].startsWith("3,fail,Beta,Quote,\"Line \"\"one\"\"\""), true);
  assert.equal(A.buildExceptionsCsv(A.auditResearchTable({
    csvText: S.csvText,
    snapshotBundleText: S.snapshotBundleText
  })), "row,status,entity,field,value,source_url,supporting_quote,accessed_date,canonical_url,snapshot_matched,snapshot_source,flags,detail\n");
});

test("Markdown summary is deterministic and includes counts, status, flags, detail, canonical URL, conflicts and limits", () => {
  const result = auditRows(
    [
      rowCsv("Acme", "Revenue", "$5M", "https://Example.org/a/?utm_source=x&b=2&a=1#frag", "Revenue was $5M."),
      rowCsv("Acme", "Revenue", "$6M", "https://example.org/b", "Revenue was $6M."),
      rowCsv("Gamma", "Date", "March 15, 2026", "https://example.org/c", "Published 16 March 2026.")
    ],
    {
      "https://example.org/a?a=1&b=2": "<p>Revenue was $5M.</p>",
      "https://example.org/b": "<p>Revenue was $6M.</p>",
      "https://example.org/c": "<p>Published 16 March 2026.</p>"
    }
  );
  const markdown = A.buildMarkdownSummary(result);
  assert.equal(markdown, A.buildMarkdownSummary(result));
  assert.match(markdown, /^# Research Table Evidence Audit/m);
  assert.match(markdown, /^Brand: ClearBrief Studios$/m);
  assert.match(markdown, /^Status: FAIL$/m);
  assert.match(markdown, /- Rows: 3/);
  assert.match(markdown, /- Conflict groups: 1/);
  assert.match(markdown, /- Snapshot coverage: 3 of 3 URLs \(100%\)/);
  assert.match(markdown, /conflicting_values: Conflict group C1/);
  assert.match(markdown, /date_mismatch:/);
  assert.match(markdown, /https:\/\/example\.org\/a\?a=1&b=2/);
  assert.match(markdown, /## Conflict groups/);
  assert.match(markdown, /### C1: Acme \/ Revenue/);
  assert.match(markdown, /## Snapshot coverage/);
  assert.match(markdown, /## Limits/);
  assert.match(markdown, /Maximum CSV data rows: 5000/);
  assert.equal(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(markdown), false);
  assert.equal(/[\u2013\u2014]/.test(markdown), false);
});

test("Markdown summary lists input errors for an INPUT NEEDED result", () => {
  const result = A.auditResearchTable({ csvText: "", snapshotBundleText: "{bad" });
  const markdown = A.buildMarkdownSummary(result);
  assert.match(markdown, /^Status: INPUT NEEDED$/m);
  assert.match(markdown, /snapshot_json_invalid:/);
  assert.match(markdown, /csv_empty:/);
  assert.match(markdown, /## Conflict groups\n\nNone\./);
});

test("escapeHtml escapes markup characters and leaves safe text unchanged", () => {
  assert.equal(A.escapeHtml("<img src=x onerror=\"alert('x')&amp;\">"), "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&amp;amp;&quot;&gt;");
  assert.equal(A.escapeHtml("Plain text 123"), "Plain text 123");
  assert.equal(A.escapeHtml(null), "");
});

test("plain text snapshot metadata URL line is excluded from extracted text while body text remains", () => {
  const content = "\nURL: https://example.org/a?utm_source=x\nRevenue was 10.\nSecond body line.\n";
  const parsed = A.parseSnapshotFile({ name: "source.txt", content });
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.entries[0].url, "https://example.org/a");
  assert.equal(parsed.entries[0].text.includes("URL: https://"), false);
  assert.match(parsed.entries[0].text, /Revenue was 10\./);
  assert.match(parsed.entries[0].text, /Second body line\./);

  const urlQuote = A.auditResearchTable({
    csvText: makeCsv([rowCsv("Acme", "Headline", "10", "https://example.org/a", "URL: https://example.org/a?utm_source=x", "2026-03-18")]),
    snapshotFiles: [{ name: "source.txt", content }]
  });
  assert.ok(urlQuote.rows[0].flags.includes("quote_not_found"));
  assert.equal(urlQuote.rows[0].status, "fail");

  const bodyQuote = A.auditResearchTable({
    csvText: makeCsv([rowCsv("Acme", "Revenue", "10", "https://example.org/a", "Revenue was 10.", "2026-03-18")]),
    snapshotFiles: [{ name: "source.txt", content }]
  });
  assert.equal(bodyQuote.rows[0].status, "pass");
  assert.equal(bodyQuote.status, "PASS");
});

test("HTML metadata extraction ignores commented-out and script or template fake URLs in favor of live metadata", () => {
  const html = `<!doctype html><html><head>
<!-- <link rel="canonical" href="https://example.org/commented-fake"> -->
<!-- <meta property="og:url" content="https://example.org/commented-og"> -->
<script>var fake = '<link rel="canonical" href="https://example.org/script-fake"><meta property="og:url" content="https://example.org/script-og">';</script>
<style>.x { content: '<link rel="canonical" href="https://example.org/style-fake">'; }</style>
<template><link rel="canonical" href="https://example.org/template-fake"><meta name="url" content="https://example.org/template-url"></template>
<link rel="canonical" href="https://example.org/live?utm_source=x&amp;b=2&amp;a=1">
</head><body><p>Live page text.</p></body></html>`;
  const parsed = A.parseSnapshotFile({ name: "live.html", content: html });
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.entries[0].url, "https://example.org/live?a=1&b=2");
  assert.deepEqual(A.extractHtmlMetadataUrls(html), ["https://example.org/live?utm_source=x&b=2&a=1"]);

  const scriptOnly = A.parseSnapshotFile({
    name: "fake.html",
    content: '<html><head><script>var s = "<meta property=\\"og:url\\" content=\\"https://example.org/fake\\">";</script></head><body>Text</body></html>'
  });
  assert.equal(scriptOnly.errors[0].code, "missing_snapshot_url");

  const commentedBeforeLive = A.parseSnapshotFile({
    name: "c.html",
    content: '<html><head><!-- <link rel="canonical" href="https://example.org/fake"> --><link rel="canonical" href="https://example.org/live"></head><body>Text</body></html>'
  });
  assert.equal(commentedBeforeLive.entries[0].url, "https://example.org/live");
});

test("Markdown summary escapes pipes and flattens newlines in every conflict group field", () => {
  const result = auditRows(
    [
      rowCsv("Acme\nCorp", "Field | Name", "Alpha | One", "https://example.org/a", "Alpha | One"),
      rowCsv("Acme\nCorp", "Field | Name", "Beta\nTwo", "https://example.org/b", "Beta Two")
    ],
    {
      "https://example.org/a": "<p>Alpha | One</p>",
      "https://example.org/b": "<p>Beta Two</p>"
    }
  );
  assert.equal(result.conflicts.length, 1);
  const markdown = A.buildMarkdownSummary(result);
  const lines = markdown.split("\n");
  assert.ok(lines.some((line) => line === "### C1: Acme Corp / Field \\| Name"));
  assert.ok(lines.some((line) => line === "Rows 1, 2 share entity \"Acme Corp\" and field \"Field \\| Name\" with different values."));
  const listLines = lines.filter((line) => line.startsWith("- Row "));
  assert.equal(listLines.length, 2);
  assert.equal(listLines[0], "- Row 1: Alpha \\| One (signature t:alpha \\| one, https://example.org/a)");
  assert.equal(listLines[1], "- Row 2: Beta Two (signature t:beta two, https://example.org/b)");
  assert.equal(markdown.includes("Acme\nCorp"), false);
  assert.equal(markdown.includes("Beta\nTwo"), false);
});

test("identical duplicate snapshot sources appear in coverage, snapshot summary and Markdown summary", () => {
  const csvText = makeCsv([rowCsv("Acme", "Revenue", "10", "https://example.org/a", "Revenue was 10.")]);
  const result = A.auditResearchTable({
    csvText,
    snapshotFiles: [
      { name: "kept.html", content: '<link rel="canonical" href="https://example.org/a"><p>Revenue was 10.</p>' },
      { name: "duplicate.html", content: '<meta property="og:url" content="https://example.org/a/"><p>Revenue was 10.</p>' }
    ]
  });
  assert.equal(result.status, "PASS");
  assert.deepEqual(result.snapshots[0].duplicateSources, ["duplicate.html"]);
  assert.deepEqual(result.coverage[0].duplicateSources, ["duplicate.html"]);
  const markdown = A.buildMarkdownSummary(result);
  assert.match(markdown, /## Snapshot coverage/);
  assert.match(markdown, /\| Canonical URL \| Status \| Rows \| Source \| Duplicate identical sources \| Characters \|/);
  assert.match(markdown, /\| https:\/\/example\.org\/a \| present \| 1 \| kept\.html \| duplicate\.html \|/);
  assert.match(markdown, /## Loaded snapshots/);
  assert.match(markdown, /\| https:\/\/example\.org\/a \| kept\.html \| duplicate\.html \|/);
});
