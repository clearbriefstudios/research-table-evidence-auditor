(function (root, factory) {
  "use strict";
  var data = factory();
  if (typeof module === "object" && module.exports) module.exports = data;
  if (root) root.CLEARBRIEF_RESEARCH_SAMPLE = data;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  return {
    csvName: "fixtures/sample-research.csv",
    csvText: "entity,field,value,source_url,supporting_quote,accessed_date\nNorthwind Analytics,Headquarters,\"Austin, Texas\",https://Example.org:443/northwind/about/?b=2&utm_source=newsletter&a=1#team,\"Headquartered in Austin, Texas since 2019.\",2026-03-18\nNorthwind Analytics,Annual recurring revenue,\"$1,200\",https://example.org/northwind/metrics,\"Annual recurring revenue reached USD 1,200 in the fiscal year.\",2026-03-18\nNorthwind Analytics,Gross margin,38%,https://example.org/northwind/metrics,Gross margin was 38 percent for the period.,2026-03-18\nMeridian Logistics,Report publication date,\"March 15, 2026\",https://example.org/meridian/review,The review was published on 15 March 2026.,2026-03-19\nMeridian Logistics,Corridor length,4.5 km,https://example.org/meridian/review,\"The corridor length is 4.5 kilometers, measured in 2026.\",2026-03-19\nMeridian Logistics,Service regions,\"The \"\"East Asia\"\" desk\",https://example.org/meridian/review,\"Coverage includes the “East Asia” desk and Latin America.\",2026-03-19\n",
    snapshotBundleText: "{\n  \"https://example.org/northwind/about?a=1&b=2\": \"<!doctype html>\\n<html lang=\\\"en\\\">\\n<head>\\n<meta charset=\\\"utf-8\\\">\\n<title>Northwind Analytics | About</title>\\n<link rel=\\\"canonical\\\" href=\\\"https://example.org/northwind/about?a=1&amp;b=2\\\">\\n<script>window.tracking = \\\"Hidden script decoy text.\\\";<\/script>\\n<style>.hidden { display: none; }</style>\\n</head>\\n<body>\\n<h1>Northwind Analytics</h1>\\n<p>Company background and office locations.</p>\\n<table>\\n<tr><th>Office</th><th>Since</th></tr>\\n<tr><td>Headquartered in Austin, Texas</td><td>since 2019.</td></tr>\\n</table>\\n<template><p>Hidden template decoy text.</p></template>\\n<noscript>Hidden noscript decoy text.</noscript>\\n</body>\\n</html>\\n\",\n  \"https://example.org/northwind/metrics\": \"<!doctype html>\\n<html lang=\\\"en\\\">\\n<head>\\n<meta charset=\\\"utf-8\\\">\\n<title>Northwind Analytics | Metrics</title>\\n<meta property=\\\"og:url\\\" content=\\\"https://example.org/northwind/metrics/\\\">\\n</head>\\n<body>\\n<h1>Operating metrics</h1>\\n<script>var fake = \\\"Hidden script figure USD 9,999.\\\";<\/script>\\n<p>Annual recurring revenue reached USD&nbsp;1,200 in the fiscal year.</p>\\n<p>Gross margin was 38&nbsp;percent for the period.</p>\\n<ul>\\n<li>Revenue retention above 90 percent</li>\\n<li>Operating margin near 12 percent</li>\\n</ul>\\n</body>\\n</html>\\n\",\n  \"https://example.org/meridian/review\": \"<!-- URL: https://example.org/meridian/review?utm_campaign=launch#summary -->\\n<!doctype html>\\n<html lang=\\\"en\\\">\\n<head>\\n<meta charset=\\\"utf-8\\\">\\n<title>Meridian Logistics | Review</title>\\n</head>\\n<body>\\n<h1>Meridian Logistics review</h1>\\n<p>The review was published on 15 March 2026.</p>\\n<p>The corridor length is 4.5 kilometers, measured in 2026.</p>\\n<p>Coverage includes the &ldquo;East Asia&rdquo; desk and Latin America.</p>\\n<template><p>Hidden template decoy text.</p></template>\\n</body>\\n</html>\\n\"\n}",
    snapshotFiles: [
  {
    "name": "northwind-about.html",
    "content": "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Northwind Analytics | About</title>\n<link rel=\"canonical\" href=\"https://example.org/northwind/about?a=1&amp;b=2\">\n<script>window.tracking = \"Hidden script decoy text.\";<\/script>\n<style>.hidden { display: none; }</style>\n</head>\n<body>\n<h1>Northwind Analytics</h1>\n<p>Company background and office locations.</p>\n<table>\n<tr><th>Office</th><th>Since</th></tr>\n<tr><td>Headquartered in Austin, Texas</td><td>since 2019.</td></tr>\n</table>\n<template><p>Hidden template decoy text.</p></template>\n<noscript>Hidden noscript decoy text.</noscript>\n</body>\n</html>\n"
  },
  {
    "name": "northwind-metrics.html",
    "content": "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Northwind Analytics | Metrics</title>\n<meta property=\"og:url\" content=\"https://example.org/northwind/metrics/\">\n</head>\n<body>\n<h1>Operating metrics</h1>\n<script>var fake = \"Hidden script figure USD 9,999.\";<\/script>\n<p>Annual recurring revenue reached USD&nbsp;1,200 in the fiscal year.</p>\n<p>Gross margin was 38&nbsp;percent for the period.</p>\n<ul>\n<li>Revenue retention above 90 percent</li>\n<li>Operating margin near 12 percent</li>\n</ul>\n</body>\n</html>\n"
  },
  {
    "name": "meridian-review.html",
    "content": "<!-- URL: https://example.org/meridian/review?utm_campaign=launch#summary -->\n<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Meridian Logistics | Review</title>\n</head>\n<body>\n<h1>Meridian Logistics review</h1>\n<p>The review was published on 15 March 2026.</p>\n<p>The corridor length is 4.5 kilometers, measured in 2026.</p>\n<p>Coverage includes the &ldquo;East Asia&rdquo; desk and Latin America.</p>\n<template><p>Hidden template decoy text.</p></template>\n</body>\n</html>\n"
  }
]
  };
});
