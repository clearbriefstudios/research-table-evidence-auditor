(function () {
  "use strict";

  var root = typeof globalThis !== "undefined" ? globalThis : window;
  var Audit = root.ClearBriefResearchAudit;
  var SAMPLE = root.CLEARBRIEF_RESEARCH_SAMPLE;

  var state = {
    csvFileText: "",
    csvFileName: "",
    bundleFileText: "",
    bundleFileName: "",
    snapshotFiles: [],
    result: null
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function appendCell(row, text, className) {
    var cell = make("td", className || "", text);
    row.appendChild(cell);
    return cell;
  }

  function plural(count, singular, pluralForm) {
    return count === 1 ? singular : (pluralForm || singular + "s");
  }

  function setBanner(tone, title, detail) {
    var banner = byId("status-banner");
    banner.className = "status-banner " + tone;
    clear(banner);
    banner.appendChild(make("span", "title", title));
    banner.appendChild(make("span", "detail", detail));
  }

  function setExportButtons(enabledCsv, enabledMarkdown) {
    byId("verified-csv-btn").disabled = !enabledCsv;
    byId("exceptions-csv-btn").disabled = !enabledCsv;
    byId("markdown-btn").disabled = !enabledMarkdown;
  }

  function resetOutputs() {
    state.result = null;
    byId("error-panel").hidden = true;
    byId("result-body").hidden = true;
    clear(byId("error-list"));
    clear(byId("metrics"));
    clear(byId("verified-rows"));
    clear(byId("exception-rows"));
    clear(byId("conflict-list"));
    clear(byId("coverage-rows"));
    clear(byId("snapshot-index-rows"));
    byId("verified-empty").hidden = true;
    byId("exception-empty").hidden = true;
    byId("conflict-empty").hidden = true;
    byId("coverage-empty").hidden = true;
    byId("snapshot-index-empty").hidden = true;
    setExportButtons(false, false);
    byId("export-note").textContent = "";
  }

  function updateFileNames() {
    var csvPaste = byId("csv-input").value;
    byId("csv-name").textContent = csvPaste.trim() !== ""
      ? "Pasted CSV text"
      : (state.csvFileText !== "" ? state.csvFileName : "No file selected");
    var bundlePaste = byId("snapshot-bundle-input").value;
    byId("snapshot-bundle-name").textContent = bundlePaste.trim() !== ""
      ? "Pasted bundle JSON"
      : (state.bundleFileText !== "" ? state.bundleFileName : "No file selected");
    byId("snapshot-files-name").textContent = state.snapshotFiles.length > 0
      ? state.snapshotFiles.map(function (file) { return file.name; }).join(", ")
      : "No file selected";
  }

  function markInputsChanged() {
    resetOutputs();
    setBanner("neutral", "Inputs ready", "Run the audit to verify the current inputs.");
  }

  function statusLabel(status) {
    if (status === "pass") return "pass";
    if (status === "fail") return "fail";
    return "input needed";
  }

  function statusTone(status) {
    if (status === "pass") return "good";
    if (status === "fail") return "";
    return "warn";
  }

  function flagsNode(flags) {
    var host = make("div", "flag-list");
    if (!flags || flags.length === 0) {
      host.appendChild(make("span", "status-tag good", "none"));
      return host;
    }
    flags.forEach(function (flag) {
      host.appendChild(make("span", "flag-tag", flag));
    });
    return host;
  }

  function snapshotMatchedLabel(row) {
    if (row.snapshotMatched) {
      return "Yes (" + (row.snapshot && row.snapshot.source ? row.snapshot.source : "snapshot") + ")";
    }
    if (row.flags.indexOf("missing_snapshot") !== -1) return "No snapshot";
    if (row.flags.indexOf("empty_snapshot") !== -1) return "Empty snapshot";
    if (row.flags.indexOf("quote_not_found") !== -1) return "Quote not found";
    return "No";
  }

  function addMetric(label, value, sub, tone) {
    var card = make("article", "metric" + (tone ? " " + tone : ""));
    card.appendChild(make("span", "label", label));
    card.appendChild(make("span", "value", value));
    card.appendChild(make("span", "sub", sub));
    byId("metrics").appendChild(card);
  }

  function renderMetrics(result) {
    var counts = result.counts;
    clear(byId("metrics"));
    addMetric("Rows", counts.rows, counts.snapshots + " " + plural(counts.snapshots, "snapshot") + " loaded", "");
    addMetric("Verified rows", counts.verified, "Rows with no flags", counts.verified > 0 ? "good" : "");
    addMetric("Exception rows", counts.exceptions, "Rows with at least one flag", counts.exceptions > 0 ? "bad" : "");
    addMetric("Unverified rows", counts.unverified, "Rows missing a usable snapshot", counts.unverified > 0 ? "warn" : "");
    addMetric("Conflicts", counts.conflicts, counts.conflictedRows + " " + plural(counts.conflictedRows, "row") + " flagged", counts.conflicts > 0 ? "bad" : "");
    addMetric("Missing snapshots", counts.missingSnapshots, counts.emptySnapshots + " empty " + plural(counts.emptySnapshots, "snapshot"), counts.missingSnapshots > 0 || counts.emptySnapshots > 0 ? "warn" : "");
    var coverageTone = counts.usedUrls > 0 && counts.coveredUrls === counts.usedUrls ? "good" : (counts.usedUrls > 0 ? "warn" : "");
    addMetric("Snapshot coverage", counts.snapshotCoveragePercent + "%", counts.coveredUrls + " of " + counts.usedUrls + " " + plural(counts.usedUrls, "URL") + " covered", coverageTone);
  }

  function renderErrors(result) {
    var panel = byId("error-panel");
    var list = byId("error-list");
    clear(list);
    if (result.errors.length === 0) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    result.errors.forEach(function (err) {
      list.appendChild(make("li", "", err.code + ": " + err.detail));
    });
  }

  function renderBanner(result) {
    var counts = result.counts;
    if (result.status === "PASS") {
      setBanner("pass", "PASS", counts.verified + " of " + counts.rows + " rows verified against saved source snapshots.");
    } else if (result.status === "FAIL") {
      setBanner("fail", "FAIL", counts.exceptions + " " + plural(counts.exceptions, "exception row") + " and " + counts.unverified + " " + plural(counts.unverified, "unverified row") + " across " + counts.rows + " " + plural(counts.rows, "row") + ".");
    } else {
      var detail;
      if (result.errors.length > 0) {
        detail = result.errors.length + " " + plural(result.errors.length, "input error") + " to resolve. " + counts.unverified + " " + plural(counts.unverified, "row") + " need a saved snapshot.";
      } else {
        detail = counts.unverified + " " + plural(counts.unverified, "row") + " need a saved snapshot before verification can finish.";
      }
      setBanner("input", "INPUT NEEDED", detail);
    }
  }

  function renderRows(result) {
    var tbody = byId("verified-rows");
    clear(tbody);
    if (result.rows.length === 0) {
      byId("verified-empty").hidden = false;
      return;
    }
    byId("verified-empty").hidden = true;
    result.rows.forEach(function (row) {
      var tr = document.createElement("tr");
      appendCell(tr, row.rowNumber);
      var statusCell = make("td");
      statusCell.appendChild(make("span", "status-tag " + statusTone(row.status), statusLabel(row.status)));
      tr.appendChild(statusCell);
      appendCell(tr, row.entity);
      appendCell(tr, row.field);
      appendCell(tr, row.value, "value-cell");
      appendCell(tr, row.canonicalUrl || row.sourceUrl, "url-cell");
      var flagsCell = make("td");
      flagsCell.appendChild(flagsNode(row.flags));
      tr.appendChild(flagsCell);
      appendCell(tr, snapshotMatchedLabel(row));
      tbody.appendChild(tr);
    });
  }

  function renderExceptions(result) {
    var tbody = byId("exception-rows");
    clear(tbody);
    var issues = result.rows.filter(function (row) { return row.flags.length > 0 || row.status !== "pass"; });
    if (issues.length === 0) {
      byId("exception-empty").hidden = false;
      return;
    }
    byId("exception-empty").hidden = true;
    issues.forEach(function (row) {
      var tr = document.createElement("tr");
      appendCell(tr, row.rowNumber);
      var statusCell = make("td");
      statusCell.appendChild(make("span", "status-tag " + statusTone(row.status), statusLabel(row.status)));
      tr.appendChild(statusCell);
      appendCell(tr, row.canonicalUrl || row.sourceUrl, "url-cell");
      var flagsCell = make("td");
      flagsCell.appendChild(flagsNode(row.flags));
      tr.appendChild(flagsCell);
      appendCell(tr, row.detail || "", "detail-cell");
      tbody.appendChild(tr);
    });
  }

  function renderConflicts(result) {
    var host = byId("conflict-list");
    clear(host);
    if (result.conflicts.length === 0) {
      byId("conflict-empty").hidden = false;
      return;
    }
    byId("conflict-empty").hidden = true;
    result.conflicts.forEach(function (conflict) {
      var card = make("article", "conflict-card");
      card.appendChild(make("h4", "", conflict.id + ": " + conflict.entity + " / " + conflict.field));
      card.appendChild(make("p", "", conflict.detail));
      var list = make("ul");
      conflict.rows.forEach(function (row) {
        list.appendChild(make("li", "", "Row " + row.rowNumber + ": " + row.value + " (signature " + row.signature + ", " + row.sourceUrl + ")"));
      });
      card.appendChild(list);
      host.appendChild(card);
    });
  }

  function duplicateSourceText(sources) {
    return sources && sources.length > 0 ? sources.join(", ") : "none";
  }

  function renderCoverage(result) {
    var tbody = byId("coverage-rows");
    var indexBody = byId("snapshot-index-rows");
    clear(tbody);
    clear(indexBody);
    if (result.coverage.length === 0) {
      byId("coverage-empty").hidden = false;
    } else {
      byId("coverage-empty").hidden = true;
      result.coverage.forEach(function (entry) {
        var tr = document.createElement("tr");
        appendCell(tr, entry.url, "url-cell");
        var statusCell = make("td");
        var tone = entry.status === "present" ? "good" : (entry.status === "empty" ? "warn" : "");
        statusCell.appendChild(make("span", "status-tag " + tone, entry.status));
        tr.appendChild(statusCell);
        appendCell(tr, entry.rows.join(", "));
        appendCell(tr, entry.source || "none");
        appendCell(tr, duplicateSourceText(entry.duplicateSources));
        appendCell(tr, entry.chars, "num");
        tbody.appendChild(tr);
      });
    }
    var snapshots = result.snapshots || [];
    if (snapshots.length === 0) {
      byId("snapshot-index-empty").hidden = false;
      return;
    }
    byId("snapshot-index-empty").hidden = true;
    snapshots.forEach(function (snapshot) {
      var tr = document.createElement("tr");
      appendCell(tr, snapshot.canonicalUrl, "url-cell");
      appendCell(tr, snapshot.source || "none");
      appendCell(tr, duplicateSourceText(snapshot.duplicateSources));
      appendCell(tr, snapshot.chars, "num");
      indexBody.appendChild(tr);
    });
  }

  function renderResult(result) {
    state.result = result;
    renderErrors(result);
    renderBanner(result);
    byId("result-body").hidden = false;
    renderMetrics(result);
    renderRows(result);
    renderExceptions(result);
    renderConflicts(result);
    renderCoverage(result);
    var hasRows = result.rows.length > 0;
    setExportButtons(hasRows, true);
    if (hasRows) {
      byId("export-note").textContent = "Exports reflect the current audit result and are generated locally.";
    } else {
      byId("export-note").textContent = "No parsed rows are available for CSV export. The Markdown summary includes the input errors.";
    }
  }

  function readFileText(file) {
    if (file && typeof file.text === "function") return file.text();
    return new Promise(function (resolve, reject) {
      try {
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result)); };
        reader.onerror = function () { reject(new Error("The file could not be read.")); };
        reader.readAsText(file);
      } catch (err) {
        reject(err);
      }
    });
  }

  function effectiveCsvText() {
    var pasted = byId("csv-input").value;
    if (pasted.trim() !== "") return pasted;
    return state.csvFileText;
  }

  function effectiveBundleText() {
    var pasted = byId("snapshot-bundle-input").value;
    if (pasted.trim() !== "") return pasted;
    return state.bundleFileText;
  }

  function effectiveBundleName() {
    var pasted = byId("snapshot-bundle-input").value;
    if (pasted.trim() !== "") return "pasted snapshot bundle";
    if (state.bundleFileText !== "") return state.bundleFileName || "snapshot bundle";
    return "snapshot bundle";
  }

  function runAudit() {
    var result = Audit.auditResearchTable({
      csvText: effectiveCsvText(),
      snapshotBundleText: effectiveBundleText(),
      snapshotBundleName: effectiveBundleName(),
      snapshotFiles: state.snapshotFiles
    });
    renderResult(result);
  }

  function downloadText(filename, text, mime) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function clearAll() {
    state = {
      csvFileText: "",
      csvFileName: "",
      bundleFileText: "",
      bundleFileName: "",
      snapshotFiles: [],
      result: null
    };
    byId("csv-input").value = "";
    byId("snapshot-bundle-input").value = "";
    try { byId("csv-file").value = ""; } catch (err) { /* ignore */ }
    try { byId("snapshot-bundle-file").value = ""; } catch (err) { /* ignore */ }
    try { byId("snapshot-files").value = ""; } catch (err) { /* ignore */ }
    byId("csv-name").textContent = "No file selected";
    byId("snapshot-bundle-name").textContent = "No file selected";
    byId("snapshot-files-name").textContent = "No file selected";
    resetOutputs();
    setBanner("neutral", "Awaiting inputs", "Load a research CSV and matching source snapshots, then run the audit. Files stay in this browser tab.");
  }

  function loadSample() {
    if (!SAMPLE) {
      byId("export-note").textContent = "Sample data is unavailable.";
      return;
    }
    state = {
      csvFileText: "",
      csvFileName: "",
      bundleFileText: "",
      bundleFileName: "",
      snapshotFiles: [],
      result: null
    };
    resetOutputs();
    byId("csv-input").value = SAMPLE.csvText;
    byId("snapshot-bundle-input").value = SAMPLE.snapshotBundleText;
    try { byId("csv-file").value = ""; } catch (err) { /* ignore */ }
    try { byId("snapshot-bundle-file").value = ""; } catch (err) { /* ignore */ }
    try { byId("snapshot-files").value = ""; } catch (err) { /* ignore */ }
    byId("csv-name").textContent = "Sample research CSV";
    byId("snapshot-bundle-name").textContent = "Sample bundle (" + SAMPLE.snapshotFiles.length + " " + plural(SAMPLE.snapshotFiles.length, "snapshot") + ")";
    byId("snapshot-files-name").textContent = "No file selected";
    runAudit();
    byId("export-note").textContent = "Sample bundle loaded from sample-data.js. Exports reflect the current audit result.";
  }

  function wireEvents() {
    byId("run-btn").addEventListener("click", function () { runAudit(); });
    byId("clear-btn").addEventListener("click", function () { clearAll(); });
    byId("sample-btn").addEventListener("click", function () { loadSample(); });

    byId("verified-csv-btn").addEventListener("click", function () {
      if (!state.result) return;
      downloadText("clearbrief-verified-research-audit.csv", Audit.buildVerifiedCsv(state.result), "text/csv;charset=utf-8");
      byId("export-note").textContent = "Downloaded clearbrief-verified-research-audit.csv.";
    });
    byId("exceptions-csv-btn").addEventListener("click", function () {
      if (!state.result) return;
      downloadText("clearbrief-research-exceptions.csv", Audit.buildExceptionsCsv(state.result), "text/csv;charset=utf-8");
      byId("export-note").textContent = "Downloaded clearbrief-research-exceptions.csv.";
    });
    byId("markdown-btn").addEventListener("click", function () {
      if (!state.result) return;
      downloadText("clearbrief-research-audit-summary.md", Audit.buildMarkdownSummary(state.result), "text/markdown;charset=utf-8");
      byId("export-note").textContent = "Downloaded clearbrief-research-audit-summary.md.";
    });

    byId("csv-input").addEventListener("input", function () {
      updateFileNames();
      markInputsChanged();
    });
    byId("snapshot-bundle-input").addEventListener("input", function () {
      updateFileNames();
      markInputsChanged();
    });

    byId("csv-file").addEventListener("change", function () {
      var input = byId("csv-file");
      var file = input.files && input.files[0];
      if (!file) {
        state.csvFileText = "";
        state.csvFileName = "";
        updateFileNames();
        return;
      }
      readFileText(file).then(function (text) {
        state.csvFileText = text;
        state.csvFileName = file.name;
        byId("csv-input").value = "";
        updateFileNames();
        markInputsChanged();
      }).catch(function () {
        byId("export-note").textContent = "The CSV file could not be read.";
      });
    });

    byId("snapshot-bundle-file").addEventListener("change", function () {
      var input = byId("snapshot-bundle-file");
      var file = input.files && input.files[0];
      if (!file) {
        state.bundleFileText = "";
        state.bundleFileName = "";
        updateFileNames();
        return;
      }
      readFileText(file).then(function (text) {
        state.bundleFileText = text;
        state.bundleFileName = file.name;
        byId("snapshot-bundle-input").value = "";
        updateFileNames();
        markInputsChanged();
      }).catch(function () {
        byId("export-note").textContent = "The snapshot bundle file could not be read.";
      });
    });

    byId("snapshot-files").addEventListener("change", function () {
      var input = byId("snapshot-files");
      var files = Array.prototype.slice.call(input.files || []);
      if (files.length === 0) {
        state.snapshotFiles = [];
        updateFileNames();
        return;
      }
      Promise.all(files.map(function (file) {
        return readFileText(file).then(function (text) {
          return {
            name: file.name,
            content: text,
            size: typeof file.size === "number" ? file.size : undefined
          };
        });
      })).then(function (list) {
        state.snapshotFiles = list;
        updateFileNames();
        markInputsChanged();
      }).catch(function () {
        byId("export-note").textContent = "A snapshot file could not be read.";
      });
    });
  }

  wireEvents();
  clearAll();
})();
