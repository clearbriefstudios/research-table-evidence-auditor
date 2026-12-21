(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ClearBriefResearchAudit = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var LIMITS = Object.freeze({
    maxCsvBytes: 5 * 1024 * 1024,
    maxCsvRows: 5000,
    maxSnapshots: 200,
    maxSnapshotBytes: 10 * 1024 * 1024,
    maxTotalSnapshotBytes: 30 * 1024 * 1024,
    maxExtractedBytes: 2 * 1024 * 1024
  });

  var REQUIRED_HEADERS = Object.freeze([
    "entity",
    "field",
    "value",
    "source_url",
    "supporting_quote",
    "accessed_date"
  ]);

  var TRACKING_PARAMS = Object.freeze({
    gclid: true,
    fbclid: true,
    mc_cid: true,
    mc_eid: true
  });

  var CURRENCY_SYMBOLS = Object.freeze({
    "$": "USD",
    "\u20AC": "EUR",
    "\u00A3": "GBP",
    "\u00A5": "JPY",
    "\u20B9": "INR"
  });

  var CURRENCY_CODES = Object.freeze({
    usd: "USD",
    eur: "EUR",
    gbp: "GBP",
    jpy: "JPY",
    inr: "INR",
    cad: "CAD",
    aud: "AUD",
    chf: "CHF",
    cny: "CNY",
    sek: "SEK",
    nok: "NOK",
    nzd: "NZD",
    sgd: "SGD",
    hkd: "HKD",
    brl: "BRL",
    mxn: "MXN"
  });

  var UNIT_WORDS = Object.freeze({
    "%": "percent",
    percent: "percent",
    pct: "percent",
    percentage: "percent",
    km: "km",
    kilometer: "km",
    kilometers: "km",
    kilometre: "km",
    kilometres: "km",
    kg: "kg",
    kgs: "kg",
    kilogram: "kg",
    kilograms: "kg",
    mi: "mi",
    mile: "mi",
    miles: "mi",
    m: "m",
    meter: "m",
    meters: "m",
    metre: "m",
    metres: "m",
    ft: "ft",
    foot: "ft",
    feet: "ft",
    hr: "hr",
    hrs: "hr",
    hour: "hr",
    hours: "hr",
    day: "day",
    days: "day",
    month: "month",
    months: "month",
    year: "year",
    years: "year",
    yr: "year",
    yrs: "year"
  });

  var MULTIPLIER_WORDS = Object.freeze({
    thousand: 1000,
    million: 1000000,
    billion: 1000000000
  });

  var MONTHS = Object.freeze({
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12
  });

  var NAMED_ENTITIES = Object.freeze({
    amp: "&",
    lt: "<",
    gt: ">",
    quot: "\"",
    apos: "'",
    nbsp: "\u00A0",
    ndash: "\u2013",
    mdash: "\u2014",
    lsquo: "\u2018",
    rsquo: "\u2019",
    sbquo: "\u201A",
    ldquo: "\u201C",
    rdquo: "\u201D",
    bdquo: "\u201E",
    hellip: "\u2026",
    copy: "\u00A9",
    reg: "\u00AE",
    trade: "\u2122",
    euro: "\u20AC",
    pound: "\u00A3",
    yen: "\u00A5",
    cent: "\u00A2",
    times: "\u00D7",
    divide: "\u00F7",
    middot: "\u00B7",
    bull: "\u2022",
    deg: "\u00B0",
    plusmn: "\u00B1",
    frac12: "\u00BD",
    frac14: "\u00BC",
    frac34: "\u00BE",
    laquo: "\u00AB",
    raquo: "\u00BB",
    eacute: "\u00E9",
    egrave: "\u00E8",
    agrave: "\u00E0",
    ccedil: "\u00E7",
    ntilde: "\u00F1",
    uuml: "\u00FC",
    ouml: "\u00F6",
    auml: "\u00E4",
    szlig: "\u00DF"
  });

  var encoder = null;

  function utf8ByteLength(text) {
    var value = String(text == null ? "" : text);
    if (typeof TextEncoder !== "undefined") {
      if (!encoder) encoder = new TextEncoder();
      return encoder.encode(value).length;
    }
    var bytes = 0;
    for (var i = 0; i < value.length; i++) {
      var code = value.charCodeAt(i);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xD800 && code <= 0xDBFF && i + 1 < value.length) {
        var next = value.charCodeAt(i + 1);
        if (next >= 0xDC00 && next <= 0xDFFF) {
          bytes += 4;
          i += 1;
        } else {
          bytes += 3;
        }
      } else bytes += 3;
    }
    return bytes;
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      if (ch === "&") return "&amp;";
      if (ch === "<") return "&lt;";
      if (ch === ">") return "&gt;";
      if (ch === "\"") return "&quot;";
      return "&#39;";
    });
  }

  function pleat(value) {
    return String(value == null ? "" : value).trim();
  }

  // CSV parsing

  function parseCsv(text) {
    if (typeof text !== "string") {
      return { ok: false, records: [], error: { code: "csv_malformed", detail: "CSV input must be text." } };
    }
    var source = text;
    if (source.charCodeAt(0) === 0xFEFF) source = source.slice(1);
    var records = [];
    var row = [];
    var field = "";
    var inQuotes = false;
    var quoteClosed = false;
    var rowHasContent = false;
    var i = 0;
    var len = source.length;

    function finishRow() {
      var blank = row.length === 0 && field === "" && !rowHasContent;
      if (!blank) {
        row.push(field);
        records.push(row);
      }
      row = [];
      field = "";
      quoteClosed = false;
      rowHasContent = false;
    }

    while (i < len) {
      var ch = source[i];
      if (inQuotes) {
        if (ch === "\"") {
          if (i + 1 < len && source[i + 1] === "\"") {
            field += "\"";
            i += 2;
            continue;
          }
          inQuotes = false;
          quoteClosed = true;
          i += 1;
          continue;
        }
        field += ch;
        rowHasContent = true;
        i += 1;
        continue;
      }
      if (quoteClosed) {
        if (ch === ",") {
          row.push(field);
          field = "";
          quoteClosed = false;
          i += 1;
          continue;
        }
        if (ch === "\r" || ch === "\n") {
          if (ch === "\r" && i + 1 < len && source[i + 1] === "\n") i += 2;
          else i += 1;
          finishRow();
          continue;
        }
        return {
          ok: false,
          records: records,
          error: {
            code: "csv_malformed",
            detail: "Unexpected character after a closing quote in record " + (records.length + 1) + " near column " + (row.length + 1) + "."
          }
        };
      }
      if (ch === "\"") {
        if (field === "") {
          inQuotes = true;
          rowHasContent = true;
          i += 1;
          continue;
        }
        return {
          ok: false,
          records: records,
          error: {
            code: "csv_malformed",
            detail: "Unexpected quote inside an unquoted field in record " + (records.length + 1) + " near column " + (row.length + 1) + "."
          }
        };
      }
      if (ch === ",") {
        row.push(field);
        field = "";
        rowHasContent = true;
        i += 1;
        continue;
      }
      if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && i + 1 < len && source[i + 1] === "\n") i += 2;
        else i += 1;
        finishRow();
        continue;
      }
      field += ch;
      rowHasContent = true;
      i += 1;
    }

    if (inQuotes) {
      return {
        ok: false,
        records: records,
        error: {
          code: "csv_malformed",
          detail: "Unterminated quoted field in record " + (records.length + 1) + "."
        }
      };
    }
    if (quoteClosed || field !== "" || row.length > 0 || rowHasContent) {
      var finalBlank = row.length === 0 && field === "" && !rowHasContent;
      if (!finalBlank) {
        row.push(field);
        records.push(row);
      }
    }
    return { ok: true, records: records, error: null };
  }

  function parseResearchCsv(text) {
    var errors = [];
    var headers = [];
    var rows = [];
    var totalRows = 0;
    if (typeof text !== "string" || utf8ByteLength(text) > LIMITS.maxCsvBytes) {
      return {
        ok: false,
        headers: headers,
        rows: rows,
        errors: [{
          code: "csv_too_large",
          detail: "Research CSV is " + utf8ByteLength(text) + " bytes; the limit is " + LIMITS.maxCsvBytes + " bytes."
        }],
        totalRows: 0
      };
    }
    var parsed = parseCsv(text);
    if (!parsed.ok) {
      return { ok: false, headers: headers, rows: rows, errors: [parsed.error], totalRows: 0 };
    }
    if (parsed.records.length === 0) {
      return {
        ok: false,
        headers: headers,
        rows: rows,
        errors: [{ code: "csv_empty", detail: "Research CSV is empty." }],
        totalRows: 0
      };
    }
    headers = parsed.records[0].map(function (cell) { return String(cell); });
    var schemaOk = headers.length === REQUIRED_HEADERS.length &&
      REQUIRED_HEADERS.every(function (name, index) { return headers[index] === name; });
    if (!schemaOk) {
      return {
        ok: false,
        headers: headers,
        rows: rows,
        errors: [{
          code: "csv_schema",
          detail: "CSV header must be exactly " + REQUIRED_HEADERS.join(",") + ". Found: " + headers.join(",") + "."
        }],
        totalRows: 0
      };
    }
    var dataRecords = parsed.records.slice(1);
    totalRows = dataRecords.length;
    if (dataRecords.length === 0) {
      return {
        ok: false,
        headers: headers,
        rows: rows,
        errors: [{ code: "csv_no_rows", detail: "Research CSV has a header but no data rows." }],
        totalRows: 0
      };
    }
    if (dataRecords.length > LIMITS.maxCsvRows) {
      return {
        ok: false,
        headers: headers,
        rows: rows,
        errors: [{
          code: "csv_too_many_rows",
          detail: "Research CSV has " + dataRecords.length + " data rows; the limit is " + LIMITS.maxCsvRows + " rows."
        }],
        totalRows: dataRecords.length
      };
    }
    rows = dataRecords.map(function (cells, index) {
      return { rowNumber: index + 1, cells: cells.map(function (cell) { return String(cell); }) };
    });
    return { ok: true, headers: headers, rows: rows, errors: errors, totalRows: dataRecords.length };
  }

  // URL canonicalization

  function canonicalizeUrl(raw) {
    if (typeof raw !== "string") return null;
    var trimmed = raw.trim();
    if (!trimmed || /\s/.test(trimmed)) return null;
    var parsedUrl;
    try {
      parsedUrl = new URL(trimmed);
    } catch (err) {
      return null;
    }
    var scheme = parsedUrl.protocol.toLowerCase();
    if (scheme !== "http:" && scheme !== "https:") return null;
    if (!parsedUrl.hostname) return null;
    var host = parsedUrl.hostname.toLowerCase();
    var port = parsedUrl.port;
    if ((scheme === "http:" && port === "80") || (scheme === "https:" && port === "443")) port = "";
    var pairs = [];
    parsedUrl.searchParams.forEach(function (value, key) {
      var lowerKey = key.toLowerCase();
      if (lowerKey.indexOf("utm_") === 0) return;
      if (TRACKING_PARAMS[lowerKey]) return;
      pairs.push([key, value]);
    });
    pairs.sort(function (a, b) {
      if (a[0] < b[0]) return -1;
      if (a[0] > b[0]) return 1;
      if (a[1] < b[1]) return -1;
      if (a[1] > b[1]) return 1;
      return 0;
    });
    var params = new URLSearchParams();
    pairs.forEach(function (pair) { params.append(pair[0], pair[1]); });
    var search = params.toString();
    var pathname = parsedUrl.pathname || "/";
    while (pathname.length > 1 && pathname.charAt(pathname.length - 1) === "/") {
      pathname = pathname.slice(0, -1);
    }
    var hostPort = host;
    if (port) hostPort += ":" + port;
    var auth = "";
    if (parsedUrl.username) {
      auth = parsedUrl.username;
      if (parsedUrl.password) auth += ":" + parsedUrl.password;
      auth += "@";
    }
    return scheme + "//" + auth + hostPort + pathname + (search ? "?" + search : "");
  }

  // HTML and text snapshot extraction

  function decodeHtmlEntities(text) {
    var value = String(text == null ? "" : text);
    return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, function (match, body) {
      if (body.charAt(0) === "#") {
        var codePoint;
        if (body.charAt(1) === "x" || body.charAt(1) === "X") {
          codePoint = parseInt(body.slice(2), 16);
        } else {
          codePoint = parseInt(body.slice(1), 10);
        }
        if (!isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10FFFF) return match;
        try {
          return String.fromCodePoint(codePoint);
        } catch (err) {
          return match;
        }
      }
      var lower = body.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)) return NAMED_ENTITIES[lower];
      return match;
    });
  }

  function extractHtmlText(html) {
    var value = String(html == null ? "" : html);
    value = value.replace(/<!--[\s\S]*?-->/g, " ");
    for (var pass = 0; pass < 20; pass++) {
      var before = value;
      value = value.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
      if (value === before) break;
    }
    value = value.replace(/<(script|style|noscript|template)\b[^>]*>/gi, " ");
    value = value.replace(/<\/?(?:td|th)\b[^>]*>/gi, " ");
    value = value.replace(/<br\s*\/?>/gi, "\n");
    value = value.replace(/<\/?(?:address|article|aside|blockquote|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|tfoot|thead|tr|ul)\b[^>]*>/gi, "\n");
    value = value.replace(/<[^>]*>/g, " ");
    value = decodeHtmlEntities(value);
    value = value.replace(/\r\n?/g, "\n");
    value = value.replace(/[ \t\f\v\u00A0\u2007\u202F]+/g, " ");
    value = value.split("\n").map(function (line) { return line.trim(); }).join("\n");
    value = value.replace(/\n{2,}/g, "\n");
    return value.trim();
  }

  function cleanPlainText(text) {
    return String(text == null ? "" : text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  }

  function looksLikeHtml(content) {
    return /<(?:!doctype\s+html|html|head|body|title|div|p|table|tr|td|th|span|article|section|main|ul|ol|li|h[1-6]|script|style|meta|link|br|a)\b/i.test(String(content == null ? "" : content));
  }

  function extractSnapshotText(content, options) {
    var format = options && options.format ? options.format : "auto";
    var value = String(content == null ? "" : content);
    if (format === "html" || (format === "auto" && looksLikeHtml(value))) return extractHtmlText(value);
    return cleanPlainText(value);
  }

  function parseTagAttributes(tagText) {
    var attrs = {};
    var re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    var match;
    while ((match = re.exec(tagText))) {
      var rawValue = match[2] != null ? match[2] : (match[3] != null ? match[3] : match[4]);
      attrs[match[1].toLowerCase()] = decodeHtmlEntities(rawValue);
    }
    return attrs;
  }

  function sanitizeHtmlForMetadata(html) {
    var value = String(html == null ? "" : html);
    value = value.replace(/<!--[\s\S]*?-->/g, " ");
    value = value.replace(/<!--[\s\S]*$/g, " ");
    for (var pass = 0; pass < 20; pass++) {
      var before = value;
      value = value.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
      if (value === before) break;
    }
    value = value.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*$/gi, " ");
    return value;
  }

  function extractHtmlMetadataUrls(html) {
    var value = sanitizeHtmlForMetadata(html);
    var canonical = [];
    var ogUrls = [];
    var namedUrls = [];
    var linkRe = /<link\b[^>]*>/gi;
    var match;
    while ((match = linkRe.exec(value))) {
      var attrs = parseTagAttributes(match[0]);
      var rel = (attrs.rel || "").toLowerCase().split(/\s+/);
      if (rel.indexOf("canonical") !== -1 && attrs.href) canonical.push(attrs.href);
    }
    var metaRe = /<meta\b[^>]*>/gi;
    while ((match = metaRe.exec(value))) {
      var metaAttrs = parseTagAttributes(match[0]);
      if (!metaAttrs.content) continue;
      var property = (metaAttrs.property || "").toLowerCase();
      var name = (metaAttrs.name || "").toLowerCase();
      if (property === "og:url") ogUrls.push(metaAttrs.content);
      if (name === "url") namedUrls.push(metaAttrs.content);
    }
    return canonical.concat(ogUrls, namedUrls);
  }

  function findFirstLineUrl(content, isHtml) {
    var lines = String(content == null ? "" : content).split(/\r\n|\r|\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (isHtml && /^<!doctype\b/i.test(line)) continue;
      if (isHtml && /^<html\b/i.test(line)) continue;
      var candidate = line;
      if (candidate.slice(0, 4) === "<!--") candidate = candidate.slice(4);
      var hadCommentEnd = false;
      if (candidate.slice(-3) === "-->") {
        candidate = candidate.slice(0, -3);
        hadCommentEnd = true;
      }
      candidate = candidate.trim();
      var match = /^URL:\s*(\S+)$/i.exec(candidate);
      if (match && (hadCommentEnd || line.indexOf("<!--") === -1)) return match[1];
      return null;
    }
    return null;
  }

  function stripFirstLineMetadata(content) {
    var lines = String(content == null ? "" : content).split(/\r\n|\r|\n/);
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].trim() === "") continue;
      lines.splice(i, 1);
      return lines.join("\n");
    }
    return "";
  }

  function parseSnapshotFile(file) {
    var errors = [];
    var entries = [];
    if (!file || typeof file !== "object") {
      errors.push({ code: "snapshot_entry_invalid", detail: "Snapshot file entry is missing." });
      return { entries: entries, errors: errors, rawCount: 0 };
    }
    var name = typeof file.name === "string" && file.name ? file.name : "snapshot";
    var content = typeof file.content === "string" ? file.content : null;
    if (content === null) {
      errors.push({
        code: "snapshot_entry_invalid",
        detail: "Snapshot file " + name + " has no text content.",
        source: name
      });
      return { entries: entries, errors: errors, rawCount: 1 };
    }
    var sizeValue = typeof file.size === "number" && isFinite(file.size) && file.size > 0 ? file.size : 0;
    var bytes = Math.max(utf8ByteLength(content), sizeValue);
    if (bytes > LIMITS.maxSnapshotBytes) {
      errors.push({
        code: "snapshot_too_large",
        detail: "Snapshot file " + name + " is " + bytes + " bytes; the limit is " + LIMITS.maxSnapshotBytes + " bytes.",
        source: name
      });
      return { entries: entries, errors: errors, rawCount: 1 };
    }
    var lower = name.toLowerCase();
    var format;
    if (/\.html?$/.test(lower)) format = "html";
    else if (/\.txt$/.test(lower)) format = "text";
    else {
      errors.push({
        code: "snapshot_type_unsupported",
        detail: "Snapshot file " + name + " must use the .html, .htm or .txt extension.",
        source: name
      });
      return { entries: entries, errors: errors, rawCount: 1 };
    }
    var canonical = null;
    if (format === "html") {
      var candidates = extractHtmlMetadataUrls(content);
      var lineUrl = findFirstLineUrl(content, true);
      if (lineUrl) candidates.push(lineUrl);
      var invalidCandidate = null;
      for (var i = 0; i < candidates.length; i++) {
        var resolved = canonicalizeUrl(candidates[i]);
        if (resolved) {
          canonical = resolved;
          break;
        }
        if (invalidCandidate === null) invalidCandidate = candidates[i];
      }
      if (!canonical) {
        if (candidates.length > 0) {
          errors.push({
            code: "invalid_url",
            detail: "Snapshot file " + name + " declares a URL that is not a valid http or https URL: " + invalidCandidate,
            source: name
          });
        } else {
          errors.push({
            code: "missing_snapshot_url",
            detail: "Snapshot file " + name + " has no canonical link, og:url meta tag, url meta tag or first-line URL.",
            source: name
          });
        }
        return { entries: entries, errors: errors, rawCount: 1 };
      }
    } else {
      var rawUrl = findFirstLineUrl(content, false);
      if (!rawUrl) {
        errors.push({
          code: "missing_snapshot_url",
          detail: "Snapshot file " + name + " needs a first non-empty line in the form URL: https://...",
          source: name
        });
        return { entries: entries, errors: errors, rawCount: 1 };
      }
      canonical = canonicalizeUrl(rawUrl);
      if (!canonical) {
        errors.push({
          code: "invalid_url",
          detail: "Snapshot file " + name + " has a URL that is not a valid http or https URL: " + rawUrl,
          source: name
        });
        return { entries: entries, errors: errors, rawCount: 1 };
      }
    }
    var text = format === "html"
      ? extractHtmlText(content)
      : cleanPlainText(stripFirstLineMetadata(content));
    if (utf8ByteLength(text) > LIMITS.maxExtractedBytes) {
      errors.push({
        code: "snapshot_text_too_large",
        detail: "Snapshot file " + name + " extracts to more than " + LIMITS.maxExtractedBytes + " bytes of text.",
        source: name
      });
      return { entries: entries, errors: errors, rawCount: 1 };
    }
    entries.push({
      url: canonical,
      content: content,
      text: text,
      source: name,
      format: format,
      bytes: bytes
    });
    return { entries: entries, errors: errors, rawCount: 1 };
  }

  function parseSnapshotBundle(jsonText, sourceLabel) {
    var errors = [];
    var entries = [];
    var rawCount = 0;
    var source = sourceLabel || "snapshot bundle";
    if (typeof jsonText !== "string" || jsonText.trim() === "") {
      errors.push({
        code: "snapshot_json_invalid",
        detail: "Snapshot bundle JSON is empty.",
        source: source
      });
      return { entries: entries, errors: errors, rawCount: 0 };
    }
    var bytes = utf8ByteLength(jsonText);
    if (bytes > LIMITS.maxSnapshotBytes) {
      errors.push({
        code: "snapshot_too_large",
        detail: "Snapshot bundle " + source + " is " + bytes + " bytes; the limit is " + LIMITS.maxSnapshotBytes + " bytes.",
        source: source
      });
      return { entries: entries, errors: errors, rawCount: 0 };
    }
    var data;
    try {
      data = JSON.parse(jsonText);
    } catch (err) {
      errors.push({
        code: "snapshot_json_invalid",
        detail: "Snapshot bundle JSON could not be parsed: " + err.message,
        source: source
      });
      return { entries: entries, errors: errors, rawCount: 0 };
    }
    var items = [];
    if (Array.isArray(data)) {
      data.forEach(function (item, index) {
        rawCount += 1;
        var isObject = item && typeof item === "object" && !Array.isArray(item);
        items.push({
          label: "[" + index + "]",
          url: isObject ? item.url : undefined,
          content: isObject ? item.content : undefined,
          format: isObject ? item.format : undefined
        });
      });
    } else if (data && typeof data === "object") {
      Object.keys(data).forEach(function (key) {
        rawCount += 1;
        items.push({
          label: key,
          url: key,
          content: data[key],
          format: undefined
        });
      });
    } else {
      errors.push({
        code: "snapshot_bundle_shape",
        detail: "Snapshot bundle JSON must be an object mapping URLs to content or an array of {url, content} entries.",
        source: source
      });
      return { entries: entries, errors: errors, rawCount: 0 };
    }
    items.forEach(function (item) {
      if (typeof item.url !== "string" || typeof item.content !== "string") {
        errors.push({
          code: "snapshot_entry_invalid",
          detail: "Snapshot bundle entry " + item.label + " needs string url and content fields.",
          source: source + " " + item.label
        });
        return;
      }
      var canonical = canonicalizeUrl(item.url);
      if (!canonical) {
        errors.push({
          code: "invalid_url",
          detail: "Snapshot bundle entry " + item.label + " has an invalid http or https URL: " + item.url,
          source: source + " " + item.label
        });
        return;
      }
      var format;
      if (item.format === "html" || item.format === "text") format = item.format;
      else format = looksLikeHtml(item.content) ? "html" : "text";
      var text = format === "html" ? extractHtmlText(item.content) : cleanPlainText(item.content);
      if (utf8ByteLength(text) > LIMITS.maxExtractedBytes) {
        errors.push({
          code: "snapshot_text_too_large",
          detail: "Snapshot bundle entry " + item.label + " extracts to more than " + LIMITS.maxExtractedBytes + " bytes of text.",
          source: source + " " + item.label
        });
        return;
      }
      entries.push({
        url: canonical,
        content: item.content,
        text: text,
        source: source + " [" + item.label + "]",
        format: format,
        bytes: utf8ByteLength(item.content)
      });
    });
    return { entries: entries, errors: errors, rawCount: rawCount };
  }

  // Text normalization

  function normalizeText(text) {
    var value = String(text == null ? "" : text);
    if (typeof value.normalize === "function") value = value.normalize("NFC");
    value = value.replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'");
    value = value.replace(/[\u201C\u201D\u201E\u201F\u2033]/g, "\"");
    value = value.replace(/[\u2012\u2013\u2014\u2015\u2212]/g, "-");
    value = value.replace(/[\u00A0\u2007\u202F]/g, " ");
    value = value.replace(/\s+/g, " ").trim();
    return value;
  }

  function normalizeForMatch(text) {
    return normalizeText(text).toLowerCase();
  }

  // Date parsing

  function daysInMonth(year, month) {
    var days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month === 2) {
      var leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
      return leap ? 29 : 28;
    }
    return days[month - 1];
  }

  function isValidIsoDate(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value == null ? "" : value).trim());
    if (!match) return false;
    var year = parseInt(match[1], 10);
    var month = parseInt(match[2], 10);
    var day = parseInt(match[3], 10);
    if (year < 1 || month < 1 || month > 12 || day < 1) return false;
    return day <= daysInMonth(year, month);
  }

  function pad2(value) {
    return value < 10 ? "0" + value : String(value);
  }

  function isoFromParts(year, month, day) {
    var y = String(year);
    while (y.length < 4) y = "0" + y;
    return y + "-" + pad2(month) + "-" + pad2(day);
  }

  var ISO_DATE_RE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  var MONTH_NAME_PATTERN = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
  var DATE_MDY_RE = new RegExp("\\b(" + MONTH_NAME_PATTERN + ")\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b", "gi");
  var DATE_DMY_RE = new RegExp("\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(" + MONTH_NAME_PATTERN + "),?\\s+(\\d{4})\\b", "gi");

  function scanDates(text) {
    var value = String(text == null ? "" : text);
    var candidates = [];
    var match;
    ISO_DATE_RE.lastIndex = 0;
    while ((match = ISO_DATE_RE.exec(value))) {
      var isoValue = match[0];
      candidates.push({
        start: match.index,
        end: match.index + match[0].length,
        valid: isValidIsoDate(isoValue),
        iso: isoValue
      });
    }
    DATE_MDY_RE.lastIndex = 0;
    while ((match = DATE_MDY_RE.exec(value))) {
      var monthMdy = MONTHS[match[1].toLowerCase()];
      var dayMdy = parseInt(match[2], 10);
      var yearMdy = parseInt(match[3], 10);
      var validMdy = monthMdy >= 1 && yearMdy >= 1 && dayMdy >= 1 && dayMdy <= daysInMonth(yearMdy, monthMdy);
      candidates.push({
        start: match.index,
        end: match.index + match[0].length,
        valid: validMdy,
        iso: validMdy ? isoFromParts(yearMdy, monthMdy, dayMdy) : null
      });
    }
    DATE_DMY_RE.lastIndex = 0;
    while ((match = DATE_DMY_RE.exec(value))) {
      var dayDmy = parseInt(match[1], 10);
      var monthDmy = MONTHS[match[2].toLowerCase()];
      var yearDmy = parseInt(match[3], 10);
      var validDmy = monthDmy >= 1 && yearDmy >= 1 && dayDmy >= 1 && dayDmy <= daysInMonth(yearDmy, monthDmy);
      candidates.push({
        start: match.index,
        end: match.index + match[0].length,
        valid: validDmy,
        iso: validDmy ? isoFromParts(yearDmy, monthDmy, dayDmy) : null
      });
    }
    candidates.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return b.end - a.end;
    });
    var accepted = [];
    var lastEnd = -1;
    candidates.forEach(function (candidate) {
      if (candidate.start < lastEnd) return;
      accepted.push(candidate);
      lastEnd = candidate.end;
    });
    return {
      dates: accepted.filter(function (candidate) { return candidate.valid; }).map(function (candidate) { return candidate.iso; }),
      spans: accepted.map(function (candidate) { return { start: candidate.start, end: candidate.end }; })
    };
  }

  function extractDates(text) {
    return scanDates(normalizeText(text)).dates;
  }

  function maskSpans(text, spans) {
    if (!spans.length) return text;
    var result = "";
    var cursor = 0;
    spans.forEach(function (span) {
      if (span.start > cursor) result += text.slice(cursor, span.start);
      var length = Math.max(0, span.end - span.start);
      result += new Array(length + 1).join(" ");
      cursor = span.end;
    });
    if (cursor < text.length) result += text.slice(cursor);
    return result;
  }

  // Quantity parsing

  var QUANTITY_TOKEN_ALTERNATIVES = (function () {
    var words = [];
    Object.keys(CURRENCY_CODES).forEach(function (key) { words.push(key); });
    Object.keys(MULTIPLIER_WORDS).forEach(function (key) { words.push(key); });
    Object.keys(UNIT_WORDS).forEach(function (key) {
      if (key !== "%") words.push(key);
    });
    words.sort(function (a, b) {
      if (b.length !== a.length) return b.length - a.length;
      return a < b ? -1 : (a > b ? 1 : 0);
    });
    return "%|K|M|B|" + words.join("|");
  })();

  var QUANTITY_RE = new RegExp(
    "(?:([+-])?\\s*([$\\u20AC\\u00A3\\u00A5\\u20B9])\\s*|(" +
    Object.keys(CURRENCY_CODES).join("|") +
    ")\\s+)?([+-]?(?:(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?|\\.\\d+))(?!\\d)(?:\\s*(" +
    QUANTITY_TOKEN_ALTERNATIVES +
    ")(?![A-Za-z0-9%]))?(?:\\s*(" +
    QUANTITY_TOKEN_ALTERNATIVES +
    ")(?![A-Za-z0-9%]))?",
    "gi"
  );

  function isWordChar(ch) {
    return /[A-Za-z0-9_]/.test(ch);
  }

  function applyQuantityToken(token, state) {
    if (!token) return;
    var lower = token.toLowerCase();
    if (token === "M") { state.multiplier *= 1000000; return; }
    if (token === "B") { state.multiplier *= 1000000000; return; }
    if (token === "K" || token === "k") { state.multiplier *= 1000; return; }
    if (token === "m") { if (!state.unit) state.unit = "m"; return; }
    if (token === "b") { state.multiplier *= 1000000000; return; }
    if (Object.prototype.hasOwnProperty.call(MULTIPLIER_WORDS, lower)) {
      state.multiplier *= MULTIPLIER_WORDS[lower];
      return;
    }
    if (Object.prototype.hasOwnProperty.call(CURRENCY_CODES, lower)) {
      if (!state.currency) state.currency = CURRENCY_CODES[lower];
      return;
    }
    if (Object.prototype.hasOwnProperty.call(UNIT_WORDS, lower)) {
      if (!state.unit) state.unit = UNIT_WORDS[lower];
    }
  }

  function scanQuantitiesNormalized(normalizedText) {
    var value = String(normalizedText == null ? "" : normalizedText);
    var quantities = [];
    var match;
    QUANTITY_RE.lastIndex = 0;
    while ((match = QUANTITY_RE.exec(value))) {
      if (match[0] === "") { QUANTITY_RE.lastIndex += 1; continue; }
      var prefixSign = match[1] || "";
      var symbol = match[2] || "";
      var code = match[3] || "";
      var numberText = match[4];
      var token1 = match[5] || "";
      var token2 = match[6] || "";
      var numberIndex = match.index;
      if (match[0].indexOf(numberText) !== -1) {
        var relative = match[0].indexOf(numberText);
        numberIndex = match.index + relative;
      }
      var hasPrefix = Boolean(prefixSign || symbol || code);
      if (!hasPrefix && match.index > 0 && isWordChar(value.charAt(match.index - 1))) {
        var firstChar = match[0].charAt(0);
        if (firstChar !== "+" && firstChar !== "-") continue;
      }
      var digitOffset = (numberText.charAt(0) === "+" || numberText.charAt(0) === "-") ? 1 : 0;
      var digitIndex = numberIndex + digitOffset;
      if (digitIndex > 0 && isWordChar(value.charAt(digitIndex - 1))) continue;
      if (digitIndex > 1 && value.charAt(digitIndex - 1) === "." && /\d/.test(value.charAt(digitIndex - 2))) continue;

      var multiplier = 1;
      var currency = symbol ? CURRENCY_SYMBOLS[symbol] : (code ? CURRENCY_CODES[code.toLowerCase()] : null);
      var unit = null;
      var state = { multiplier: 1, currency: currency, unit: null };
      applyQuantityToken(token1, state);
      applyQuantityToken(token2, state);
      if (state.currency && !currency) currency = state.currency;
      unit = state.unit;
      multiplier = state.multiplier;

      var numberSign = "";
      if (numberText.charAt(0) === "+" || numberText.charAt(0) === "-") {
        numberSign = numberText.charAt(0);
        numberText = numberText.slice(1);
      }
      var sign = numberSign || prefixSign;
      if (sign && match.index > 0 && isWordChar(value.charAt(match.index - 1))) sign = "";
      if (sign === "-" && numberIndex > 0 && isWordChar(value.charAt(numberIndex - 1))) sign = "";
      var numeric = parseFloat(numberText.replace(/,/g, ""));
      if (!isFinite(numeric)) continue;
      var magnitude = numeric * multiplier;
      if (sign === "-") magnitude = -magnitude;
      if (magnitude === 0) magnitude = 0;
      var raw = match[0].trim();
      quantities.push({
        raw: raw,
        magnitude: magnitude,
        multiplier: multiplier,
        currency: currency || null,
        unit: unit || null,
        sign: sign === "-" ? -1 : 1
      });
    }
    return quantities;
  }

  function extractQuantities(text) {
    return scanQuantitiesNormalized(normalizeText(text));
  }

  function magnitudesEqual(a, b) {
    if (a === b) return true;
    var scale = Math.max(1, Math.abs(a), Math.abs(b));
    return Math.abs(a - b) <= 1e-9 * scale;
  }

  function formatNumber(value) {
    var rounded = Number(value.toPrecision(12));
    if (Object.is(rounded, -0)) rounded = 0;
    return String(rounded);
  }

  function formatQuantity(quantity) {
    var parts = [formatNumber(quantity.magnitude)];
    if (quantity.currency) parts.push(quantity.currency);
    if (quantity.unit) parts.push(quantity.unit);
    return parts.join(" ");
  }

  function valueSignature(value) {
    var normalized = normalizeText(value);
    var scan = scanDates(normalized);
    var masked = maskSpans(normalized, scan.spans);
    var quantities = scanQuantitiesNormalized(masked);
    if (scan.dates.length > 0 || quantities.length > 0) {
      var parts = [];
      scan.dates.slice().sort().forEach(function (date) { parts.push("d:" + date); });
      quantities.map(function (quantity) {
        return "q:" + formatNumber(quantity.magnitude) + ":" + (quantity.currency || "-") + ":" + (quantity.unit || "-");
      }).sort().forEach(function (part) { parts.push(part); });
      return parts.join("|");
    }
    return "t:" + normalizeForMatch(value);
  }

  // Row checks

  function addFlag(row, code, detail) {
    if (row.flags.indexOf(code) === -1) row.flags.push(code);
    if (detail) row.flagDetails.push({ code: code, detail: detail });
  }

  function checkValueAgainstQuote(value, quote, add) {
    var normalizedValue = normalizeText(value);
    var normalizedQuote = normalizeText(quote);
    var valueScan = scanDates(normalizedValue);
    var quoteScan = scanDates(normalizedQuote);
    var valueMasked = maskSpans(normalizedValue, valueScan.spans);
    var quoteMasked = maskSpans(normalizedQuote, quoteScan.spans);
    var valueQuantities = scanQuantitiesNormalized(valueMasked);
    var quoteQuantities = scanQuantitiesNormalized(quoteMasked);

    if (valueScan.dates.length > 0) {
      valueScan.dates.forEach(function (date) {
        if (quoteScan.dates.indexOf(date) === -1) {
          add("date_mismatch", "Value date " + date + " does not appear in the supporting quote.");
        }
      });
    }

    if (valueQuantities.length > 0) {
      valueQuantities.forEach(function (valueQuantity) {
        var sameMagnitude = quoteQuantities.filter(function (quoteQuantity) {
          return magnitudesEqual(quoteQuantity.magnitude, valueQuantity.magnitude);
        });
        if (!sameMagnitude.length) {
          add("numeric_mismatch", "Value quantity \"" + valueQuantity.raw + "\" (" + formatQuantity(valueQuantity) + ") does not match any quantity in the supporting quote.");
          return;
        }
        var compatible = sameMagnitude.some(function (quoteQuantity) {
          var currencyOk = !valueQuantity.currency || !quoteQuantity.currency || valueQuantity.currency === quoteQuantity.currency;
          var unitOk = !valueQuantity.unit || !quoteQuantity.unit || valueQuantity.unit === quoteQuantity.unit;
          return currencyOk && unitOk;
        });
        if (!compatible) {
          var candidate = sameMagnitude[0];
          var reasons = [];
          if (valueQuantity.currency && candidate.currency && valueQuantity.currency !== candidate.currency) {
            reasons.push("currency " + valueQuantity.currency + " differs from " + candidate.currency);
          }
          if (valueQuantity.unit && candidate.unit && valueQuantity.unit !== candidate.unit) {
            reasons.push("unit " + valueQuantity.unit + " differs from " + candidate.unit);
          }
          if (!reasons.length) reasons.push("specified unit or currency differs");
          add("unit_mismatch", "Value quantity \"" + valueQuantity.raw + "\" conflicts with quote quantity \"" + candidate.raw + "\" (" + reasons.join(", ") + ").");
        }
      });
    }

    if (valueScan.dates.length === 0 && valueQuantities.length === 0) {
      var phrase = normalizeForMatch(value);
      if (phrase && normalizeForMatch(quote).indexOf(phrase) === -1) {
        add("value_mismatch", "Value phrase \"" + pleat(value) + "\" does not appear in the supporting quote.");
      }
    }
  }

  function formatFlagDetails(flagDetails) {
    return flagDetails.map(function (entry) { return entry.code + ": " + entry.detail; }).join("; ");
  }

  function buildSnapshotIndex(entries, errors) {
    var index = Object.create(null);
    var summary = [];
    var deduplicated = [];
    entries.forEach(function (entry) {
      if (utf8ByteLength(entry.text) > LIMITS.maxExtractedBytes) {
        errors.push({
          code: "snapshot_text_too_large",
          area: "snapshot",
          detail: "Snapshot " + entry.source + " extracts to more than " + LIMITS.maxExtractedBytes + " bytes of text.",
          source: entry.source
        });
        return;
      }
      var existing = index[entry.url];
      if (existing) {
        if (existing.text === entry.text) {
          existing.duplicateSources.push(entry.source);
          deduplicated.push({ url: entry.url, source: entry.source, kept: existing.source });
        } else {
          errors.push({
            code: "snapshot_url_collision",
            area: "snapshot",
            detail: "Snapshots " + existing.source + " and " + entry.source + " resolve to the same canonical URL " + entry.url + " with different extracted text. The first snapshot was kept.",
            source: entry.source
          });
        }
        return;
      }
      index[entry.url] = {
        canonicalUrl: entry.url,
        text: entry.text,
        normalizedText: normalizeForMatch(entry.text),
        chars: entry.text.length,
        source: entry.source,
        format: entry.format,
        duplicateSources: []
      };
    });
    Object.keys(index).sort().forEach(function (key) {
      var snap = index[key];
      summary.push({
        canonicalUrl: snap.canonicalUrl,
        source: snap.source,
        chars: snap.chars,
        duplicateSources: snap.duplicateSources.slice()
      });
    });
    return { index: index, summary: summary, deduplicated: deduplicated };
  }

  function auditResearchTable(input) {
    var options = input && typeof input === "object" ? input : {};
    var errors = [];
    var limitRows = LIMITS.maxCsvRows;
    var limitSnapshots = LIMITS.maxSnapshots;

    // Snapshots
    var allEntries = [];
    var rawSnapshotCount = 0;
    var totalInputBytes = 0;
    var tooManySnapshots = false;

    var bundleText = typeof options.snapshotBundleText === "string" ? options.snapshotBundleText : "";
    if (bundleText.trim() !== "") {
      totalInputBytes += utf8ByteLength(bundleText);
      var bundleResult = parseSnapshotBundle(bundleText, options.snapshotBundleName || "snapshot bundle");
      rawSnapshotCount += bundleResult.rawCount;
      bundleResult.entries.forEach(function (entry) { allEntries.push(entry); });
      bundleResult.errors.forEach(function (err) {
        err.area = "snapshot";
        errors.push(err);
      });
      if (bundleResult.rawCount > limitSnapshots) tooManySnapshots = true;
    }

    var snapshotFiles = Array.isArray(options.snapshotFiles) ? options.snapshotFiles : [];
    snapshotFiles.forEach(function (file) {
      var content = file && typeof file.content === "string" ? file.content : "";
      var sizeValue = file && typeof file.size === "number" && isFinite(file.size) && file.size > 0 ? file.size : 0;
      totalInputBytes += Math.max(utf8ByteLength(content), sizeValue);
      if (rawSnapshotCount >= limitSnapshots) {
        tooManySnapshots = true;
        return;
      }
      var fileResult = parseSnapshotFile(file);
      rawSnapshotCount += fileResult.rawCount;
      fileResult.entries.forEach(function (entry) { allEntries.push(entry); });
      fileResult.errors.forEach(function (err) {
        err.area = "snapshot";
        errors.push(err);
      });
    });

    if (rawSnapshotCount === 0 && !tooManySnapshots) {
      errors.push({
        code: "snapshots_empty",
        area: "snapshot",
        detail: "No source snapshots were supplied. Saved snapshots are required to verify quotes."
      });
    }
    if (tooManySnapshots || rawSnapshotCount > limitSnapshots) {
      errors.push({
        code: "too_many_snapshots",
        area: "snapshot",
        detail: "Snapshot inputs contain " + rawSnapshotCount + " entries; the limit is " + limitSnapshots + " snapshots."
      });
    }
    if (totalInputBytes > LIMITS.maxTotalSnapshotBytes) {
      errors.push({
        code: "snapshots_total_too_large",
        area: "snapshot",
        detail: "Snapshot inputs total " + totalInputBytes + " bytes; the limit is " + LIMITS.maxTotalSnapshotBytes + " bytes."
      });
    }
    if (allEntries.length > limitSnapshots) allEntries = allEntries.slice(0, limitSnapshots);

    var indexResult = buildSnapshotIndex(allEntries, errors);
    var index = indexResult.index;
    var snapshotSummary = indexResult.summary;
    var deduplicated = indexResult.deduplicated;

    // CSV
    var rawCsv = typeof options.csvText === "string" ? options.csvText : "";
    var parsedRows = [];
    var csvHasFatal = false;
    if (rawCsv.replace(/^\uFEFF/, "").trim() === "") {
      errors.push({ code: "csv_empty", area: "csv", detail: "No research CSV was supplied." });
      csvHasFatal = true;
    } else if (utf8ByteLength(rawCsv) > LIMITS.maxCsvBytes) {
      errors.push({
        code: "csv_too_large",
        area: "csv",
        detail: "Research CSV is " + utf8ByteLength(rawCsv) + " bytes; the limit is " + LIMITS.maxCsvBytes + " bytes."
      });
      csvHasFatal = true;
    } else {
      var parsedCsv = parseResearchCsv(rawCsv);
      if (!parsedCsv.ok) {
        parsedCsv.errors.forEach(function (err) {
          err.area = "csv";
          errors.push(err);
        });
        csvHasFatal = true;
      } else {
        parsedRows = parsedCsv.rows;
      }
    }

    var rows = [];
    var conflictGroups = [];

    if (!csvHasFatal) {
      parsedRows.forEach(function (parsedRow) {
        var row = {
          rowNumber: parsedRow.rowNumber,
          entity: "",
          field: "",
          value: "",
          sourceUrl: "",
          supportingQuote: "",
          accessedDate: "",
          canonicalUrl: null,
          flags: [],
          flagDetails: [],
          status: "fail",
          snapshot: { found: false, empty: false, source: "", canonicalUrl: "", chars: 0 },
          snapshotMatched: false,
          quoteFound: false,
          valueSignature: "",
          conflictGroup: null,
          inputNeeded: false
        };
        var cells = parsedRow.cells;
        if (cells.length !== REQUIRED_HEADERS.length) {
          addFlag(row, "column_count", "Row " + row.rowNumber + " has " + cells.length + " columns; expected " + REQUIRED_HEADERS.length + ".");
        }
        var fields = {};
        REQUIRED_HEADERS.forEach(function (name, position) {
          fields[name] = pleat(cells[position] != null ? cells[position] : "");
        });
        row.entity = fields.entity;
        row.field = fields.field;
        row.value = fields.value;
        row.sourceUrl = fields.source_url;
        row.supportingQuote = fields.supporting_quote;
        row.accessedDate = fields.accessed_date;
        row.valueSignature = valueSignature(row.value);

        var missing = REQUIRED_HEADERS.filter(function (name) { return fields[name] === ""; });
        if (missing.length > 0) {
          addFlag(row, "missing_field", "Missing required field" + (missing.length === 1 ? "" : "s") + ": " + missing.join(", ") + ".");
        }
        if (row.accessedDate !== "" && !isValidIsoDate(row.accessedDate)) {
          addFlag(row, "invalid_date", "accessed_date \"" + row.accessedDate + "\" is not a real ISO YYYY-MM-DD date.");
        }
        if (row.sourceUrl !== "") {
          var canonical = canonicalizeUrl(row.sourceUrl);
          if (!canonical) {
            addFlag(row, "invalid_url", "source_url \"" + row.sourceUrl + "\" is not a valid http or https URL.");
          } else {
            row.canonicalUrl = canonical;
          }
        }

        if (row.canonicalUrl) {
          var snap = index[row.canonicalUrl];
          if (!snap) {
            addFlag(row, "missing_snapshot", "No saved source snapshot matches " + row.canonicalUrl + ".");
            addFlag(row, "quote_not_in_snapshot", "The supporting quote cannot be checked because the snapshot is missing.");
            row.inputNeeded = true;
          } else if (snap.text.trim() === "") {
            row.snapshot.found = true;
            row.snapshot.empty = true;
            row.snapshot.source = snap.source;
            row.snapshot.canonicalUrl = snap.canonicalUrl;
            addFlag(row, "empty_snapshot", "The saved snapshot for " + row.canonicalUrl + " contains no extracted text.");
            addFlag(row, "quote_not_in_snapshot", "The supporting quote cannot be checked because the snapshot has no extracted text.");
            row.inputNeeded = true;
          } else {
            row.snapshot.found = true;
            row.snapshot.source = snap.source;
            row.snapshot.canonicalUrl = snap.canonicalUrl;
            row.snapshot.chars = snap.chars;
            if (row.supportingQuote !== "") {
              var normalizedQuote = normalizeForMatch(row.supportingQuote);
              if (normalizedQuote && snap.normalizedText.indexOf(normalizedQuote) === -1) {
                addFlag(row, "quote_not_found", "The supporting quote was not found in the snapshot for " + row.canonicalUrl + ".");
              } else if (normalizedQuote) {
                row.quoteFound = true;
                row.snapshotMatched = true;
                if (row.value !== "") {
                  checkValueAgainstQuote(row.value, row.supportingQuote, function (code, detail) {
                    addFlag(row, code, detail);
                  });
                }
              }
            }
          }
        }
        rows.push(row);
      });

      // Exact duplicate detection
      var seenRecords = Object.create(null);
      rows.forEach(function (row) {
        var key = [
          normalizeForMatch(row.entity),
          normalizeForMatch(row.field),
          normalizeForMatch(row.value),
          row.canonicalUrl || normalizeForMatch(row.sourceUrl),
          normalizeForMatch(row.supportingQuote),
          row.accessedDate
        ].join("\u0001");
        if (seenRecords[key]) {
          addFlag(row, "duplicate_row", "Exact duplicate of row " + seenRecords[key] + " after normalization.");
        } else {
          seenRecords[key] = row.rowNumber;
        }
      });

      // Cross-row conflict detection
      var groups = Object.create(null);
      var groupOrder = [];
      rows.forEach(function (row) {
        if (row.entity === "" || row.field === "" || row.value === "") return;
        var key = normalizeForMatch(row.entity) + "\u0000" + normalizeForMatch(row.field);
        if (!groups[key]) {
          groups[key] = [];
          groupOrder.push(key);
        }
        groups[key].push(row);
      });
      groupOrder.map(function (key) {
        return groups[key];
      }).sort(function (a, b) {
        return a[0].rowNumber - b[0].rowNumber;
      }).forEach(function (group) {
        if (group.length < 2) return;
        var signatures = [];
        group.forEach(function (row) {
          if (signatures.indexOf(row.valueSignature) === -1) signatures.push(row.valueSignature);
        });
        if (signatures.length < 2) return;
        var groupId = "C" + (conflictGroups.length + 1);
        var first = group[0];
        var detail = "Rows " + group.map(function (row) { return row.rowNumber; }).join(", ") + " share entity \"" + first.entity + "\" and field \"" + first.field + "\" with different values.";
        var conflict = {
          id: groupId,
          entity: first.entity,
          field: first.field,
          rows: group.map(function (row) {
            return {
              rowNumber: row.rowNumber,
              value: row.value,
              signature: row.valueSignature,
              sourceUrl: row.canonicalUrl || row.sourceUrl
            };
          }),
          detail: detail
        };
        conflictGroups.push(conflict);
        group.forEach(function (row) {
          row.conflictGroup = groupId;
          var otherText = group.filter(function (other) { return other.rowNumber !== row.rowNumber; }).map(function (other) {
            return "row " + other.rowNumber + " (\"" + other.value + "\")";
          }).join(", ");
          addFlag(row, "conflicting_values", "Conflict group " + groupId + " for entity \"" + first.entity + "\", field \"" + first.field + "\": differs from " + otherText + ".");
        });
      });

      // Statuses and details
      rows.forEach(function (row) {
        if (row.inputNeeded) row.status = "input_needed";
        else if (row.flags.length > 0) row.status = "fail";
        else row.status = "pass";
        row.detail = formatFlagDetails(row.flagDetails);
      });
    }

    // Coverage
    var coverageMap = Object.create(null);
    rows.forEach(function (row) {
      if (!row.canonicalUrl) return;
      if (!coverageMap[row.canonicalUrl]) coverageMap[row.canonicalUrl] = [];
      coverageMap[row.canonicalUrl].push(row.rowNumber);
    });
    var coverage = Object.keys(coverageMap).sort().map(function (url) {
      var snap = index[url];
      var status = !snap ? "missing" : (snap.text.trim() === "" ? "empty" : "present");
      return {
        url: url,
        status: status,
        rows: coverageMap[url],
        source: snap ? snap.source : "",
        duplicateSources: snap ? snap.duplicateSources.slice() : [],
        chars: snap ? snap.chars : 0
      };
    });

    var counts = {
      rows: rows.length,
      verified: rows.filter(function (row) { return row.status === "pass"; }).length,
      exceptions: rows.filter(function (row) { return row.status === "fail"; }).length,
      unverified: rows.filter(function (row) { return row.status === "input_needed"; }).length,
      conflicts: conflictGroups.length,
      conflictedRows: rows.filter(function (row) { return row.flags.indexOf("conflicting_values") !== -1; }).length,
      missingSnapshots: rows.filter(function (row) { return row.flags.indexOf("missing_snapshot") !== -1; }).length,
      emptySnapshots: rows.filter(function (row) { return row.flags.indexOf("empty_snapshot") !== -1; }).length,
      snapshots: snapshotSummary.length,
      usedUrls: coverage.length,
      coveredUrls: coverage.filter(function (entry) { return entry.status === "present"; }).length,
      snapshotCoveragePercent: coverage.length ? Math.round((coverage.filter(function (entry) { return entry.status === "present"; }).length / coverage.length) * 100) : 0
    };

    var anyInputNeeded = rows.some(function (row) { return row.status === "input_needed"; });
    var anyException = rows.some(function (row) { return row.status === "fail"; });
    var status;
    if (errors.length > 0 || anyInputNeeded || rows.length === 0) status = "INPUT NEEDED";
    else if (anyException) status = "FAIL";
    else status = "PASS";

    return {
      status: status,
      counts: counts,
      errors: errors,
      rows: rows,
      conflicts: conflictGroups,
      coverage: coverage,
      snapshots: snapshotSummary,
      deduplicatedSnapshots: deduplicated,
      limits: {
        maxCsvBytes: LIMITS.maxCsvBytes,
        maxCsvRows: limitRows,
        maxSnapshots: limitSnapshots,
        maxSnapshotBytes: LIMITS.maxSnapshotBytes,
        maxTotalSnapshotBytes: LIMITS.maxTotalSnapshotBytes,
        maxExtractedBytes: LIMITS.maxExtractedBytes
      }
    };
  }

  // Exports

  function csvCell(value) {
    var text = value == null ? "" : String(value);
    if (/[",\r\n]/.test(text)) return "\"" + text.replace(/"/g, "\"\"") + "\"";
    return text;
  }

  function csvLine(values) {
    return values.map(csvCell).join(",");
  }

  var EXPORT_HEADERS = [
    "row",
    "status",
    "entity",
    "field",
    "value",
    "source_url",
    "supporting_quote",
    "accessed_date",
    "canonical_url",
    "snapshot_matched",
    "snapshot_source",
    "flags",
    "detail"
  ];

  function exportRowValues(row) {
    return [
      row.rowNumber,
      row.status,
      row.entity,
      row.field,
      row.value,
      row.sourceUrl,
      row.supportingQuote,
      row.accessedDate,
      row.canonicalUrl || "",
      row.snapshotMatched ? "yes" : "no",
      row.snapshot && row.snapshot.source ? row.snapshot.source : "",
      row.flags.join(";"),
      row.detail || ""
    ];
  }

  function buildVerifiedCsv(result) {
    var lines = [csvLine(EXPORT_HEADERS)];
    var rows = result && Array.isArray(result.rows) ? result.rows : [];
    rows.forEach(function (row) {
      lines.push(csvLine(exportRowValues(row)));
    });
    return lines.join("\n") + "\n";
  }

  function buildExceptionsCsv(result) {
    var lines = [csvLine(EXPORT_HEADERS)];
    var rows = result && Array.isArray(result.rows) ? result.rows : [];
    rows.filter(function (row) { return row.flags.length > 0 || row.status !== "pass"; }).forEach(function (row) {
      lines.push(csvLine(exportRowValues(row)));
    });
    return lines.join("\n") + "\n";
  }

  function markdownCell(value) {
    return String(value == null ? "" : value).replace(/\|/g, "\\|").replace(/\r?\n|\r/g, " ").trim();
  }

  function buildMarkdownSummary(result) {
    var lines = [];
    lines.push("# Research Table Evidence Audit");
    lines.push("");
    lines.push("Brand: ClearBrief Studios");
    lines.push("Status: " + result.status);
    lines.push("");
    lines.push("## Counts");
    lines.push("");
    lines.push("- Rows: " + result.counts.rows);
    lines.push("- Verified rows: " + result.counts.verified);
    lines.push("- Exception rows: " + result.counts.exceptions);
    lines.push("- Unverified rows: " + result.counts.unverified);
    lines.push("- Conflict groups: " + result.counts.conflicts);
    lines.push("- Conflicted rows: " + result.counts.conflictedRows);
    lines.push("- Missing snapshot rows: " + result.counts.missingSnapshots);
    lines.push("- Empty snapshot rows: " + result.counts.emptySnapshots);
    lines.push("- Snapshot coverage: " + result.counts.coveredUrls + " of " + result.counts.usedUrls + " URLs (" + result.counts.snapshotCoveragePercent + "%)");
    lines.push("");
    lines.push("## Input errors");
    lines.push("");
    if (result.errors.length === 0) {
      lines.push("None.");
    } else {
      result.errors.forEach(function (err) {
        lines.push("- " + err.code + ": " + err.detail);
      });
    }
    lines.push("");
    lines.push("## Rows");
    lines.push("");
    lines.push("| Row | Status | Entity | Field | Value | Canonical source URL | Snapshot matched | Flags | Detail |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    result.rows.forEach(function (row) {
      lines.push("| " + [
        row.rowNumber,
        row.status,
        markdownCell(row.entity),
        markdownCell(row.field),
        markdownCell(row.value),
        markdownCell(row.canonicalUrl || row.sourceUrl),
        row.snapshotMatched ? "yes" : "no",
        markdownCell(row.flags.join(";")),
        markdownCell(row.detail || "")
      ].join(" | ") + " |");
    });
    if (result.rows.length === 0) {
      lines.push("| - | - | - | - | - | - | - | - | - |");
    }
    lines.push("");
    lines.push("## Conflict groups");
    lines.push("");
    if (result.conflicts.length === 0) {
      lines.push("None.");
    } else {
      result.conflicts.forEach(function (conflict) {
        lines.push("### " + markdownCell(conflict.id) + ": " + markdownCell(conflict.entity) + " / " + markdownCell(conflict.field));
        lines.push("");
        lines.push(markdownCell(conflict.detail));
        conflict.rows.forEach(function (row) {
          lines.push("- Row " + markdownCell(row.rowNumber) + ": " + markdownCell(row.value) + " (signature " + markdownCell(row.signature) + ", " + markdownCell(row.sourceUrl) + ")");
        });
        lines.push("");
      });
    }
    lines.push("## Snapshot coverage");
    lines.push("");
    lines.push("| Canonical URL | Status | Rows | Source | Duplicate identical sources | Characters |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    if (result.coverage.length === 0) {
      lines.push("| - | - | - | - | - | - |");
    } else {
      result.coverage.forEach(function (entry) {
        lines.push("| " + [
          markdownCell(entry.url),
          entry.status,
          entry.rows.join("; "),
          markdownCell(entry.source),
          markdownCell((entry.duplicateSources || []).join("; ") || "none"),
          entry.chars
        ].join(" | ") + " |");
      });
    }
    lines.push("");
    lines.push("## Loaded snapshots");
    lines.push("");
    lines.push("| Canonical URL | Kept source | Duplicate identical sources | Extracted characters |");
    lines.push("| --- | --- | --- | --- |");
    if (!result.snapshots || result.snapshots.length === 0) {
      lines.push("| - | - | - | - |");
    } else {
      result.snapshots.forEach(function (snapshot) {
        lines.push("| " + [
          markdownCell(snapshot.canonicalUrl),
          markdownCell(snapshot.source),
          markdownCell((snapshot.duplicateSources || []).join("; ") || "none"),
          snapshot.chars
        ].join(" | ") + " |");
      });
    }
    lines.push("");
    lines.push("## Limits");
    lines.push("");
    lines.push("- Maximum CSV size: " + result.limits.maxCsvBytes + " bytes");
    lines.push("- Maximum CSV data rows: " + result.limits.maxCsvRows);
    lines.push("- Maximum snapshots: " + result.limits.maxSnapshots);
    lines.push("- Maximum snapshot file size: " + result.limits.maxSnapshotBytes + " bytes");
    lines.push("- Maximum total snapshot input: " + result.limits.maxTotalSnapshotBytes + " bytes");
    lines.push("- Maximum extracted text per snapshot: " + result.limits.maxExtractedBytes + " bytes");
    lines.push("");
    return lines.join("\n");
  }

  return {
    LIMITS: LIMITS,
    REQUIRED_HEADERS: REQUIRED_HEADERS,
    parseCsv: parseCsv,
    parseResearchCsv: parseResearchCsv,
    canonicalizeUrl: canonicalizeUrl,
    decodeHtmlEntities: decodeHtmlEntities,
    extractHtmlText: extractHtmlText,
    extractSnapshotText: extractSnapshotText,
    looksLikeHtml: looksLikeHtml,
    extractHtmlMetadataUrls: extractHtmlMetadataUrls,
    sanitizeHtmlForMetadata: sanitizeHtmlForMetadata,
    findFirstLineUrl: findFirstLineUrl,
    stripFirstLineMetadata: stripFirstLineMetadata,
    parseSnapshotFile: parseSnapshotFile,
    parseSnapshotBundle: parseSnapshotBundle,
    normalizeText: normalizeText,
    normalizeForMatch: normalizeForMatch,
    isValidIsoDate: isValidIsoDate,
    extractDates: extractDates,
    extractQuantities: extractQuantities,
    valueSignature: valueSignature,
    checkValueAgainstQuote: checkValueAgainstQuote,
    auditResearchTable: auditResearchTable,
    buildVerifiedCsv: buildVerifiedCsv,
    buildExceptionsCsv: buildExceptionsCsv,
    buildMarkdownSummary: buildMarkdownSummary,
    escapeHtml: escapeHtml,
    utf8ByteLength: utf8ByteLength
  };
});
