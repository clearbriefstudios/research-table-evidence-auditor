# Research Table Evidence and Conflict Auditor

A static local browser tool from ClearBrief Studios for B2B researchers and analyst teams that deliver evidence-backed research tables.

## Purpose

A research table is ready for delivery when every row agrees with a saved source snapshot and when rows that describe the same entity and field do not contradict each other. This tool reads a research CSV and a set of local source snapshots in the browser tab. It checks that the supporting quote appears in the extracted snapshot text for the canonical source URL. It then checks that the row value agrees with that quote. Dates are normalized, and numeric quantities retain their currency or unit during comparison. Exact duplicate rows and conflicting values across rows are reported with row numbers.

The engine is pure JavaScript in `audit.js`. The same file runs in the browser and under Node v22 for tests. It does not use `DOMParser` or any external package.

## Who it serves

The tool is built for research leads and analysts who prepare comparison tables or vendor matrices for B2B clients. It fits a delivery check where a spreadsheet cell and its source URL must be reviewed before a client receives the file.

## Done-for-you audit

The page includes a ClearBrief Studios order block above the footer. A buyer who wants the evidence audit run for them can order a USD 15 audit on Ko-fi at https://ko-fi.com/clearbrief/commissions and receives written findings. The existing email contact in the footer stays available.

## Inputs

### Research CSV

The CSV header must be exactly:

```
entity,field,value,source_url,supporting_quote,accessed_date
```

- Header names are case sensitive and must appear in this order. Blank trailing lines are ignored.
- The parser accepts a UTF byte order mark, CRLF line endings and RFC 4180 quoted fields with doubled quotes and embedded newlines.
- Every field is required and must be non-empty after trimming.
- `accessed_date` must be a real ISO date in `YYYY-MM-DD` form. Leap years are respected and impossible dates such as `2026-02-30` are flagged as `invalid_date`.
- A row with the wrong column count is flagged as `column_count`. Missing fields are flagged as `missing_field`.
- Row numbers in the interface and exports are 1-based data row numbers, so the first data row is row 1.
- Maximum CSV size is 5 MB (5242880 bytes) and the maximum is 5000 data rows.

### Saved source snapshots

Snapshots are local text or HTML files. Three input forms are supported and can be combined in one audit:

1. A JSON bundle file or pasted JSON text. The root can be an object mapping each URL to a string of HTML or text, or an array of `{ "url": "...", "content": "..." }` objects. An optional `format` value of `"html"` or `"text"` overrides automatic HTML detection for array entries.
2. One or more local `.html`, `.htm` or `.txt` snapshot files.
3. No other form. The tool never fetches a URL.

For a JSON bundle entry, HTML extraction runs when the content looks like HTML. Otherwise the content is treated as plain text. For a plain text snapshot, HTML entities are not decoded and tags are not stripped. An HTML snapshot has script and style content removed along with noscript or template blocks before text extraction.

Limits are 200 snapshots maximum. Each snapshot file or pasted bundle can be up to 10 MB (10485760 bytes). Total snapshot input can be up to 30 MB (31457280 bytes). Extracted text is capped at 2 MB (2097152 bytes) per snapshot. Exceeding a bound or supplying a malformed snapshot entry produces a blocking input error and overall status `INPUT NEEDED`.

### Snapshot bundle JSON details

- An object root maps URL strings to content strings. A non-string value is reported as `snapshot_entry_invalid`.
- An array root requires each entry to be an object with string `url` and string `content` values.
- Invalid JSON is reported as `snapshot_json_invalid`. An unsupported root shape is `snapshot_bundle_shape`.
- Each snapshot URL must use `http` or `https`. Any other URL is reported as `invalid_url`.

## Snapshot URL metadata

### HTML files

An `.html` or `.htm` file derives its URL from the first valid `http` or `https` candidate in this priority order:

1. `<link rel="canonical" href="...">` where `rel` contains the `canonical` token
2. `<meta property="og:url" content="...">`
3. `<meta name="url" content="...">`
4. The first non-empty content line in the form `URL: https://...`

Attribute order is free and single or double quotes are accepted. HTML entities in attribute values are decoded. Metadata scanning removes HTML comments and script, style, noscript or template blocks before reading link and meta tags, so a commented-out fake is ignored in favor of live metadata. Leading `<!doctype ...>` and `<html ...>` lines are skipped before the first-line URL check, so an HTML comment line such as `<!-- URL: https://example.org/report -->` can declare the URL. If metadata candidates exist but none is a valid `http` or `https` URL, the file is reported as `invalid_url`. If no candidate exists, the file is reported as `missing_snapshot_url`.

### Plain text files

A `.txt` file uses its first non-empty line. The line must have the form `URL: https://...`. HTML comment markers around that line are accepted. The metadata line itself is removed from the extracted snapshot text, so a quote cannot match the URL declaration. All body lines are kept. Any other first line is reported as `missing_snapshot_url`, and a non-http URL is reported as `invalid_url`.

### Canonical URL rules

URLs from the CSV and from snapshots are canonicalized before lookup:

- The scheme must be `http` or `https`. Any other value or an unparseable URL is `invalid_url`.
- Scheme and host are lowercased.
- Default ports are removed (`:80` for http and `:443` for https).
- The fragment is removed.
- Tracking parameters are removed: any parameter whose name starts with `utm_` (case insensitive), plus `gclid`, `fbclid`, `mc_cid` and `mc_eid`.
- Remaining query parameters are sorted by name and then by value.
- Trailing slashes are removed except on the root path `/`.
- The scheme is otherwise preserved. An `http` URL is not upgraded to `https`.
- Duplicate `#` fragments and tracking parameters therefore resolve to the same canonical URL.

### Collision handling

Two snapshots that canonicalize to the same URL are deduplicated when their extracted text is identical. The first snapshot is kept and later identical sources are listed on the kept snapshot. The snapshot coverage section and the loaded snapshot index show those duplicate source names, and the Markdown summary lists them as well. When the extracted text differs, the tool keeps the first snapshot and reports `snapshot_url_collision` as a blocking input error, because choosing between conflicting saved copies is not safe to automate.

## HTML and text extraction

The HTML extractor in `audit.js` is deterministic and does not use a DOM implementation:

- Comments are removed.
- Script and style blocks are removed along with `noscript` and `template` blocks and their contents. Nested blocks are stripped with a bounded loop.
- Each opening or closing block tag becomes a line break. This includes headings and paragraphs, plus list items and table rows.
- Table cell tags `td` and `th` become spaces, so adjacent cell text stays separated by whitespace.
- `br` becomes a line break. Remaining tags are replaced with spaces.
- Common named entities and decimal or hexadecimal numeric entities are decoded. Unknown named entities remain literal text.
- Line endings are normalized, runs of spaces and non-breaking spaces collapse to a single space, lines are trimmed and long blank runs are reduced.
- Decoding happens after tag removal, so an encoded `<script>` in source text stays visible text instead of becoming an active node.

## Normalization rules

### Quote and text matching

Supporting quote matching applies these steps to both the quote and the extracted snapshot text:

- Unicode NFC normalization.
- Curly single quotes and apostrophes become ASCII `'`. Curly double quotes become ASCII `"`.
- En dashes and em dashes become `-`. So do figure dashes, horizontal bars or a minus sign.
- Non-breaking spaces and common narrow spaces become a normal space.
- All whitespace runs collapse to one space, and the result is trimmed.
- Matching is case insensitive.

The supporting quote must appear as a normalized substring of the extracted snapshot text for the row source URL. If the snapshot exists and has text but the quote is absent, the row gets `quote_not_found`. If the snapshot is missing or has empty extracted text, the row gets `quote_not_in_snapshot` together with `missing_snapshot` or `empty_snapshot`, and the row status becomes `input_needed`.

### Dates

A value containing a full date is checked by date and not by phrase:

- ISO dates in `YYYY-MM-DD` form are validated as real calendar dates.
- Named month dates in forms such as `March 15, 2026`, `Mar 15 2026`, `15 March 2026` and `15 Mar 2026` are accepted, including ordinal suffixes and an optional comma.
- Both forms normalize to `YYYY-MM-DD`.
- Every date found in the value must appear in the supporting quote in any accepted format. A missing date produces `date_mismatch`.
- Date-shaped tokens are masked before numeric extraction. Year and day numbers inside a date are not treated as separate quantities.

### Numeric quantities and units

Numeric extraction supports:

- Optional leading `+` or `-` sign.
- Whole numbers with comma thousands groups. Decimals are accepted, including a leading decimal point.
- Magnitude suffix `K`, `M` or `B` attached to a number, and the words `thousand`, `million` and `billion`. A lowercase `k` is also read as thousand. An uppercase `M` is million while a lowercase `m` is the meter unit. `B` is billion.
- Currency symbols `$` (`USD`), euro (`EUR`), pound (`GBP`), yen (`JPY`) and rupee (`INR`). `$` maps to `USD` because the symbol alone is ambiguous.
- Currency codes `USD`, `EUR`, `GBP`, `JPY`, `INR`, `CAD`, `AUD`, `CHF`, `CNY`, `SEK`, `NOK`, `NZD`, `SGD`, `HKD`, `BRL` and `MXN`, placed before or after the number.
- Percent forms `%`, `percent`, `pct` and `percentage`, all canonicalized to `percent`.
- Length units `km`, `kilometer(s)`, `kilometre(s)`, `mi`, `mile(s)`, `m`, `meter(s)`, `metre(s)`, `ft`, `feet` and `foot`.
- Mass units `kg`, `kgs`, `kilogram(s)`. Time units `hr`, `hrs`, `hour(s)`, `day(s)`, `month(s)`, `year(s)`, `yr` and `yrs`.

Comparison is conservative:

- Each quantity in the value must match a quantity in the supporting quote by normalized magnitude after suffix and sign handling. No matching magnitude produces `numeric_mismatch`.
- A magnitude match is compatible when specified currencies agree or when at most one side specifies a currency, and when specified units agree or when at most one side specifies a unit.
- When the magnitude matches but both sides specify different currencies or different units, the row gets `unit_mismatch`. For example, `$5M` against `EUR 5M` is a unit mismatch, and `5 km` against `5 kg` is a unit mismatch. `$1,200` against `USD 1,200` is equivalent and passes.
- Extra quantities in the quote are allowed because quotes often include surrounding context.
- A range such as `10-20` yields positive magnitudes for both sides of the range.

### Text values

When the value contains neither a full date nor a numeric quantity, its normalized lowercase text must appear as a substring of the normalized lowercase supporting quote. Otherwise the row gets `value_mismatch`. No semantic paraphrase or stemming is attempted.

## Status meanings

- `PASS`: the CSV and snapshots parsed, every row passed all checks, and no input errors were found.
- `FAIL`: inputs parsed but at least one row has an exception flag and no row or input needs more data. Duplicate rows and conflict groups count as exceptions.
- `INPUT NEEDED`: the CSV or snapshot input is missing, empty or malformed, or at least one row is missing a usable snapshot. A row whose snapshot is missing or has empty extracted text has row status `input_needed`, which takes precedence over other flags on that row.

Row status values are `pass`, `fail` and `input_needed`. The interface starts in a neutral state with no PASS banner. The Clear button returns to that neutral state and disables exports.

## Exceptions and flags

- `column_count`: a data row does not have six columns.
- `missing_field`: at least one required field is empty.
- `invalid_date`: `accessed_date` is not a real ISO date.
- `invalid_url`: `source_url` fails http or https canonicalization.
- `missing_snapshot`: no snapshot exists for the canonical URL.
- `empty_snapshot`: a snapshot exists but extracts to empty text.
- `quote_not_in_snapshot`: the quote cannot be checked because the snapshot is missing or empty.
- `quote_not_found`: the normalized supporting quote is absent from the snapshot text.
- `date_mismatch`: a date in the value is absent from the quote.
- `numeric_mismatch`: a quantity in the value has no magnitude match in the quote.
- `unit_mismatch`: a quantity matches in magnitude but has a conflicting specified currency or unit.
- `value_mismatch`: a text value phrase is absent from the quote.
- `duplicate_row`: the normalized record exactly matches an earlier row. The flag is placed on the later row and names the first row.
- `conflicting_values`: rows share a normalized entity and field but have different canonical value signatures. All rows in the group are flagged with the conflict group id and the other row numbers.

A canonical value signature uses normalized dates and quantities when present. For example, `$1,200` and `USD 1,200` share the same signature, and `March 15, 2026` and `2026-03-15` share the same date signature. When no date or quantity is present, the signature is the normalized lowercase value text. Rows with an empty entity, field or value are not grouped for conflicts.

## Outputs and exports

The interface shows the status banner with counts, summary cards, a row verification table, an exception table, conflict group details and a snapshot coverage section. Every user value is rendered with `textContent`. The app does not assign `innerHTML`.

Counts include total rows, verified rows, exception rows, unverified rows, conflict groups, conflicted rows, missing snapshot rows, empty snapshot rows and snapshot coverage. Snapshot coverage lists each canonical URL used by rows with its state (`present`, `empty` or `missing`) and source snapshot name. It also shows duplicate identical source names and the extracted character count. The loaded snapshot index lists every deduplicated snapshot, including unused snapshots, with its kept source and duplicate identical sources.

Three local downloads are generated with `Blob` and `URL.createObjectURL`. They contain no wall-clock timestamps and are deterministic for the same inputs:

- **Verified audit CSV:** all parsed rows with header `row,status,entity,field,value,source_url,supporting_quote,accessed_date,canonical_url,snapshot_matched,snapshot_source,flags,detail`. All row values are included, including rows that failed, so the file is a complete audit record.
- **Exceptions CSV:** the same header and columns, containing only rows with at least one flag or a non-pass status. When no rows have issues, the file contains the header only.
- **Markdown audit summary:** includes the status and brand. It also lists counts and input errors. The row table contains canonical source URLs and details. Conflict groups follow, then snapshot coverage and the loaded snapshot index. Applied limits close the file.

CSV exports use LF line endings and quote cells that contain a comma, quote or line break. Flags are joined with semicolons. Detail entries include the flag code.

## Privacy

Files stay in the browser tab. File inputs are read with `File.text()` where available and with `FileReader` otherwise. The audit runs locally in `audit.js`, exports use `Blob` and `URL.createObjectURL`, and the page makes no network request. There is no backend and no remote script. The page loads no remote font and no remote image. It needs no account, sets no cookie and uses no browser storage.

## Run

Open `index.html` directly in a modern browser, or serve the folder locally:

```bash
cd outputs/research-table-evidence-auditor
python3 -m http.server 8080
```

Then visit `http://localhost:8080`.

The **Load ClearBrief sample** button loads `fixtures/sample-research.csv` and `fixtures/sample-snapshots.json` from `sample-data.js`. It runs the audit immediately and shows the passing sample result. The same bundle is in project-local fixtures, with individual snapshot files under `fixtures/snapshots/`. Rebuild `sample-data.js` with `node scripts/build-sample.mjs`.

Shipped sample result: status `PASS` with 6 rows and 6 verified rows. It has 0 exception rows and 0 unverified rows. Conflict groups and missing snapshots are both 0. Snapshot coverage is 3 of 3 source URLs (100%). The sample exercises tracking parameter removal and query sorting. It covers trailing slash removal and HTML table cell extraction. HTML entity decoding and script or template stripping are included. It also covers currency equivalence and percent normalization. Named month date equivalence and kilometer unit normalization are included. Curly quote normalization is covered too.

## Tests

Node v22 or newer is required. There are no external dependencies.

```bash
cd outputs/research-table-evidence-auditor
node --check audit.js
node --check sample-data.js
node --check app.js
node --test tests/*.mjs
```

The suite covers CSV quoting and embedded newlines. It checks CRLF input and BOM input, plus schema errors and missing fields. Date validation is covered. URL tests cover canonicalization and tracking removal. Query sorting and invalid URLs are tested. Snapshot tests cover both JSON bundle shapes. HTML metadata extraction and first-line URL extraction are covered. Text extraction tests cover entity decoding and block separation. Malformed entries and size bounds are covered. Quote normalization tests cover curly quotes and dashes, plus non-breaking spaces and case folding. Value tests cover text phrases and numeric forms. Currency normalization is tested together with percentage and unit normalization. Date tests cover equivalence and mismatch. Duplicate detection and conflict detection are covered, including equivalent non-conflicts. Further tests cover missing snapshots and empty snapshots. Deterministic CSV exports and Markdown exports are checked. The bundled sample is audited end to end. Static checks cover the neutral reset state and local assets. They also check XSS safety and house style.

## Limits

- Maximum CSV file size: 5 MB (5242880 bytes). Maximum data rows: 5000.
- Maximum snapshots: 200. Maximum snapshot file or pasted bundle size: 10 MB (10485760 bytes). Maximum total snapshot input: 30 MB (31457280 bytes). Maximum extracted text per snapshot: 2 MB (2097152 bytes).
- Snapshot URLs must be present in metadata or on the first qualifying line. A file with no URL cannot be matched by guesswork.
- HTML extraction is a bounded text extraction, not a browser rendering engine. Content produced by JavaScript at page load is absent because the saved snapshot is not executed. CSS visibility is ignored.
- Numeric matching checks each value quantity against quote quantities by magnitude and specified unit or currency. It does not understand sentence structure, negation or attribution, so a quote that contains the same number in an unrelated clause can still pass.
- A value with both text and a quantity, date or currency is checked by its date and quantity tokens. The surrounding text in that value is not phrase-matched.
- Text values are matched as normalized substrings. They are not matched by paraphrase, synonyms, stemming or translation.
- Lowercase `m` is read as meters and uppercase `M` as million. `MM`, `mn` and `bn` are not recognized as magnitude suffixes. Currency symbols other than the documented set are not recognized, and `$` is mapped only to `USD`.
- Common named HTML entities are decoded from a fixed table. Unlisted named entities remain literal. Malformed or out-of-range numeric entities remain literal.
- Invalid snapshot entries, snapshot URL collisions with different text, snapshot size overruns and CSV schema errors make the overall result `INPUT NEEDED`. The tool does not choose between conflicting saved copies of one URL.
- Identical snapshots on the same canonical URL are deduplicated. The kept snapshot lists the duplicate source names in the interface and in the Markdown summary.
- Exports include no timestamp by design. Comparing two export files shows only changes in the input data and audit result.

## What it cannot verify

- Paraphrased or summarized claims that do not reproduce the value or quote text.
- Dynamic pages, login-walled sources, PDFs or image-only sources unless the text is saved locally as an HTML or text snapshot.
- Quantities in units or currencies outside the documented sets. Unrecognized tokens are ignored during extraction, so a value may fall back to text phrase matching or a quantity check without that token.
- Semantic conflict in wording when two values share the same normalized tokens, or truth of the underlying source itself.
- Legality, licensing or freshness of the source page beyond the `accessed_date` field format.
