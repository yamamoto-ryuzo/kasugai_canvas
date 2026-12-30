// Lizmap WFS proxy 回帰: wfs: proxy=on 行が /api/fetch 経由で GeoJSON を取得し、
// demo.lizmap.com features/cats の3層件数(39/418/418)を維持することを確認する。
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire("C:/devin/qgis_live_harness/");
const { chromium } = require("playwright");
const OUT = process.env.LIZMAP_WFS_OUT || path.join(os.tmpdir(), "kasugai_lizmap_proxy_verify");
fs.mkdirSync(OUT, { recursive: true });
const expected = { v_cat: 39, v_daily_path: 418, v_daily_territory: 418 };

function decodeDeep(value) {
  let out = String(value || "");
  for (let i = 0; i < 4; i++) {
    try {
      const next = decodeURIComponent(out);
      if (next === out) break;
      out = next;
    } catch (_) { break; }
  }
  return out;
}
const result = { counts: {}, proxyGetFeature: 0, directGetFeature: 0, non200: [], corsErrors: 0, pageErrors: [] };
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
  page.on("console", msg => {
    if (msg.type() === "error" && /cors|access-control|cross-origin/i.test(msg.text())) result.corsErrors++;
  });
  page.on("pageerror", e => result.pageErrors.push(String(e).slice(0, 300)));
  page.on("request", req => {
    const decoded = decodeDeep(req.url());
    if (!/demo\.lizmap\.com/i.test(decoded) || !/REQUEST=GetFeature/i.test(decoded)) return;
    if (/^https?:\/\/127\.0\.0\.1:8510\/api\/fetch\?url=/i.test(decoded)) result.proxyGetFeature++;
    else result.directGetFeature++;
  });
  page.on("response", async res => {
    const decoded = decodeDeep(res.url());
    if (!/demo\.lizmap\.com/i.test(decoded) || !/REQUEST=GetFeature/i.test(decoded)) return;
    const typename = (decoded.match(/[?&](?:typename|typenames)=([^&]+)/i) || [])[1] || "";
    if (res.status() !== 200) {
      result.non200.push(`${typename}:${res.status()}`);
      return;
    }
    try {
      const json = await res.json();
      if (typename && Array.isArray(json.features)) {
        result.counts[typename] = Math.max(result.counts[typename] || 0, json.features.length);
      }
    } catch (e) {
      result.non200.push(`${typename}:json-parse:${e.message}`);
    }
  });
  await page.goto("http://127.0.0.1:8510/maplibre/?project=_lizmap_wfs_verify", { waitUntil: "domcontentloaded", timeout: 30000 });
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    if (Object.keys(result.counts).length === 3) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(2500);
  await page.close();
} finally {
  await browser.close();
}
result.expected = expected;
result.pass = result.proxyGetFeature >= 3
  && result.directGetFeature === 0
  && result.non200.length === 0
  && result.corsErrors === 0
  && Object.entries(expected).every(([k, v]) => result.counts[k] === v);
const outJson = path.join(OUT, "lizmap_wfs_regression_probe.json");
fs.writeFileSync(outJson, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
console.log("written", outJson);
if (!result.pass) {
  console.error("FAIL WFS regression probe");
  process.exitCode = 1;
} else {
  console.log("PASS WFS regression probe");
}
