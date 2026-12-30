// Lizmap WMS/WMTS proxy=on 実機検証。
// 使い方: node tools/verify/lizmap_proxy_audit.mjs [engine...]
// 既定: 全6エンジン。ローカルアプリ 127.0.0.1:8510 が
// web/ をライブ配信していることを前提に、実 Lizmap(demo.lizmap.com cats)の
// GetMap/GetTile が /api/fetch 経由で 200 image/png になることを確認する。
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire("C:/devin/qgis_live_harness/");
const { chromium } = require("playwright");

const ALL = ["cesium", "maplibre", "openlayers", "leaflet", "gsimaps", "navara"];
const engines = process.argv.slice(2).filter(a => !a.startsWith("--"));
const targetEngines = engines.length ? engines : ALL;
const BASE = process.env.CANVAS_BASE || "http://127.0.0.1:8510";
const PROJECT = process.env.LIZMAP_PROJECT || "_lizmap_proxy_verify";
const TARGET_HOST = "demo.lizmap.com";
const OUT = process.env.LIZMAP_PROXY_OUT
  || path.join(os.tmpdir(), "kasugai_lizmap_proxy_verify");
fs.mkdirSync(OUT, { recursive: true });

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

function classify(url) {
  const decoded = decodeDeep(url);
  if (!decoded.includes(TARGET_HOST)) return null;
  let kind = "other";
  if (/REQUEST=GetMap/i.test(decoded)) kind = "GetMap";
  else if (/REQUEST=GetTile/i.test(decoded)) kind = "GetTile";
  else if (/REQUEST=GetFeatureInfo/i.test(decoded)) kind = "GetFeatureInfo";
  else if (/REQUEST=GetLegendGraphic/i.test(decoded)) kind = "GetLegendGraphic";
  const proxied = /^https?:\/\/127\.0\.0\.1:\d+\/api\/fetch\?url=/i.test(decoded)
    || /^https?:\/\/127\.0\.0\.1:\d+\/api\/fetch\?url=/i.test(String(url));
  return { kind, proxied, decoded };
}

async function waitCount(page, pred, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (pred()) return true;
    await page.waitForTimeout(400);
  }
  return false;
}

const results = {};
for (const engine of targetEngines) {
  const r = {
    engine,
    counts: {
      proxyGetMap: 0, proxyGetTile: 0, proxyGetFeatureInfo: 0, proxyGetLegendGraphic: 0,
      directGetMap: 0, directGetTile: 0, directGetFeatureInfo: 0, directGetLegendGraphic: 0,
      apiFetch: 0,
    },
    responses: { okPngTiles: 0, okOther: 0, non200: 0, nonPng200: 0, non200Samples: [] },
    consoleErrors: [], corsConsoleErrors: [], pageErrors: [], failed: [], samples: [],
    status: "running",
  };
  results[engine] = r;
  const seen = [];
  const noteRequest = url => {
    if (url.includes("/api/fetch?url=")) r.counts.apiFetch++;
    const c = classify(url);
    if (!c) return;
    const key = `${c.proxied ? "proxy" : "direct"}${c.kind}`;
    if (key in r.counts) r.counts[key]++;
    seen.push(c);
    if (r.samples.length < 12) r.samples.push({ kind: c.kind, proxied: c.proxied, url: c.decoded.slice(0, 420) });
  };

  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on("console", msg => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      r.consoleErrors.push(text.slice(0, 500));
      if (/cors|access-control|cross-origin/i.test(text)) r.corsConsoleErrors.push(text.slice(0, 500));
    });
    page.on("pageerror", e => r.pageErrors.push(String(e).slice(0, 500)));
    page.on("request", req => noteRequest(req.url()));
    page.on("requestfailed", req => {
      const c = classify(req.url());
      if (c) r.failed.push(`${req.failure()?.errorText || "failed"}:${c.kind}:${c.proxied ? "proxy" : "direct"}`.slice(0, 500));
    });
    page.on("response", res => {
      const c = classify(res.request().url());
      if (!c) return;
      const ct = res.headers()["content-type"] || "";
      if (res.status() !== 200) {
        r.responses.non200++;
        if (r.responses.non200Samples.length < 8) r.responses.non200Samples.push({ status: res.status(), kind: c.kind, proxied: c.proxied, url: c.decoded.slice(0, 300) });
      }
      else if ((c.kind === "GetMap" || c.kind === "GetTile") && /^image\/(png|jpeg|jpg|webp)/i.test(ct)) r.responses.okPngTiles++;
      else if (c.kind === "GetMap" || c.kind === "GetTile") r.responses.nonPng200++;
      else r.responses.okOther++;
    });

    await page.goto(`${BASE}/${engine}/?project=${PROJECT}`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await waitCount(page, () => r.counts.proxyGetMap > 0 || r.counts.proxyGetTile > 0, 18000);
    await page.waitForTimeout(2500);

    // 凡例タブを開き、GetLegendGraphic も proxy 経路へ乗るか確認する
    r.legendClicked = await page.evaluate(() => {
      const els = [...document.querySelectorAll("button,[role=tab],.panel-tab,.tab")];
      const el = els.find(e => /凡例|legend/i.test(e.textContent || ""));
      if (!el) return false;
      el.click();
      return true;
    });
    await page.waitForTimeout(2500);

    // 中央付近をクリックして GetFeatureInfo を発行する。
    // UI パネルは右側にあることが多いためやや左寄りを叩く
    await page.mouse.click(520, 400);
    await waitCount(page, () => r.counts.proxyGetFeatureInfo > 0, 7000);
    await page.waitForTimeout(1800);

    r.layerState = await page.evaluate(() => {
      const layers = window.kasugaiApi?.listLayers?.() || [];
      return layers.filter(l => /lizmap|cats|v_cat/i.test(`${l.title || ""} ${l.id || ""}`))
        .map(l => ({ id: l.id, title: l.title, type: l.type, visible: l.visible, options: l.options }));
    }).catch(e => ({ error: String(e) }));
    r.legendDom = await page.evaluate(() => ({
      legendImgs: [...document.querySelectorAll("img")].filter(img => /GetLegendGraphic/i.test(decodeURIComponent(img.src))).length,
    })).catch(() => null);
    await page.screenshot({ path: path.join(OUT, `lizmap_proxy_${engine}.png`), fullPage: false });
    r.pass = {
      proxiedTiles: r.counts.proxyGetMap > 0 && r.counts.proxyGetTile > 0,
      noDirectTiles: r.counts.directGetMap === 0 && r.counts.directGetTile === 0,
      png200: r.responses.okPngTiles > 0,
      noCors: r.corsConsoleErrors.length === 0,
      featureInfoProxiedOrAbsent: r.counts.directGetFeatureInfo === 0,
      legendProxiedOrAbsent: r.counts.directGetLegendGraphic === 0,
    };
    r.pass.core = Object.values(r.pass).every(Boolean);
    r.status = "done";
  } catch (e) {
    r.status = "error";
    r.pageErrors.push("fatal: " + String(e).slice(0, 500));
  } finally {
    await browser.close();
  }
  console.log(engine, JSON.stringify({
    counts: r.counts,
    responses: r.responses,
    cors: r.corsConsoleErrors.length,
    pageErrors: r.pageErrors.length,
    pass: r.pass,
  }));
}

const outJson = path.join(OUT, "lizmap_proxy_all_probe.json");
fs.writeFileSync(outJson, JSON.stringify(results, null, 2));
console.log("written", outJson);
const bad = Object.values(results).filter(r => !r.pass?.core);
if (bad.length) {
  console.error("FAIL engines:", bad.map(r => r.engine).join(","));
  process.exitCode = 1;
} else {
  console.log("PASS all engines");
}
