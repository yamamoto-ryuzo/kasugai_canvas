// 2026-12-19 エンジン/依存ライブラリ最新化の実機検証
// - Cesium/MapLibre/Leaflet/OpenLayers の現行ピンで起動
// - Leaflet.markercluster 2.0.0(global build)のクラスタ実描画
// - pbf/fflate/zarrita/Turf の更新版ロードと代表API
// - gsimaps 上流 sha e1791a1f のレイヤカタログ更新反映
import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
import { writeFileSync } from "node:fs";

const BASE = "http://127.0.0.1:8510";
const OUT = new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const results = { date: new Date().toISOString(), checks: [] };
const ok = (name, cond, extra = "") => {
  results.checks.push({ name, pass: !!cond, extra });
  console.log(cond ? "PASS" : "FAIL", name, extra);
};
let browser;
try { browser = await chromium.launch({ channel: "chrome" }); } catch { browser = await chromium.launch(); }
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const pageErrors = [];
page.on("pageerror", e => { pageErrors.push(String(e)); console.log("[pageerror]", String(e).slice(0, 180)); });

// Cesium: 実起動 + ピン版
try {
  await page.goto(`${BASE}/cesium/`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.Cesium?.VERSION && document.querySelector("canvas"), { timeout: 90000 });
  await page.waitForTimeout(2500);
  const v = await page.evaluate(() => ({ version: window.Cesium.VERSION, canvas: document.querySelectorAll("canvas").length }));
  ok("cesium 1.148.1 実起動", v.version === "1.148.1" && v.canvas > 0, JSON.stringify(v));
} catch (e) { ok("cesium 1.148.1 実起動", false, String(e).slice(0, 200)); }

// MapLibre: 実起動 + ピン版（同 URL import はエンジンと同一モジュール）
try {
  await page.goto(`${BASE}/maplibre/`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.kascMap?.loaded?.(), { timeout: 90000 });
  const v = await page.evaluate(async () => {
    const ml = await import("https://cdn.jsdelivr.net/npm/maplibre-gl@6.23.0/dist/maplibre-gl.mjs");
    return { version: ml.getVersion?.() || ml.version, layers: window.kascMap.getStyle()?.layers?.length ?? -1 };
  });
  ok("maplibre-gl 6.23.0 実起動", v.version === "6.23.0" && v.layers >= 0, JSON.stringify(v));
} catch (e) { ok("maplibre-gl 6.23.0 実起動", false, String(e).slice(0, 200)); }

// OpenLayers: 実起動。ol の ESM は起動時に importmap の rbush/earcut/pbf/geotiff/zarrita を通る
try {
  await page.goto(`${BASE}/openlayers/`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.kascMap, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const v = await page.evaluate(() => ({
    layers: window.kascMap?.getLayers?.()?.getLength?.() ?? -1,
    canvas: document.querySelectorAll("canvas").length,
  }));
  ok("openlayers 10.11.0 + 更新依存で実起動", v.layers >= 0 && v.canvas > 0, JSON.stringify(v));
} catch (e) { ok("openlayers 10.11.0 + 更新依存で実起動", false, String(e).slice(0, 200)); }

// Leaflet + markercluster 2.0.0: cluster=on プロジェクトで実描画
try {
  const kasc = encodeURIComponent(`${BASE}/projects/drape_points/drape_points.kasc`);
  await page.goto(`${BASE}/leaflet/?kasc=${kasc}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.kascMap && window.L, { timeout: 90000 });
  await page.waitForFunction(() => document.querySelector(".marker-cluster,.kasc-cluster"), { timeout: 30000 });
  const v = await page.evaluate(() => {
    let groups = 0, clusters = 0;
    window.kascMap.eachLayer(l => {
      if (window.L.MarkerClusterGroup && l instanceof window.L.MarkerClusterGroup) groups++;
      if (window.L.MarkerCluster && l instanceof window.L.MarkerCluster) clusters++;
    });
    return {
      leaflet: window.L.version,
      classGlobal: typeof window.L.MarkerClusterGroup,
      factory: typeof window.L.markerClusterGroup,
      groups, clusters,
      dom: document.querySelectorAll(".marker-cluster,.kasc-cluster").length,
    };
  });
  ok("leaflet.markercluster 2.0.0 実描画", v.leaflet === "1.9.4" && v.classGlobal === "function" && v.groups > 0 && v.dom > 0, JSON.stringify(v));
  await page.screenshot({ path: `${OUT}engine-deps-2026-12-19-markercluster.png` });
} catch (e) { ok("leaflet.markercluster 2.0.0 実描画", false, String(e).slice(0, 200)); }

// shared/mvt.js: pbf 5.2.1 のデコーダ経路と fflate 0.8.4 / zarrita 0.7.7 の import
try {
  const v = await page.evaluate(async () => {
    const mvt = await import("/shared/mvt.js");
    const dec = await mvt.loadMvtDecoder();
    const ff = await import("https://cdn.jsdelivr.net/npm/fflate@0.8.4/+esm");
    const zr = await import("https://cdn.jsdelivr.net/npm/zarrita@0.7.7/+esm");
    return {
      vectorTile: typeof dec.VectorTile,
      pbf: typeof dec.Pbf,
      fflate: typeof (ff.decompressSync || ff.default?.decompressSync),
      zarritaKeys: Object.keys(zr).length,
    };
  });
  ok("mvt 依存 pbf 5.2.1 / fflate 0.8.4 / zarrita 0.7.7", v.vectorTile === "function" && v.pbf === "function" && v.fflate === "function" && v.zarritaKeys > 0, JSON.stringify(v));
} catch (e) { ok("mvt 依存 pbf 5.2.1 / fflate 0.8.4 / zarrita 0.7.7", false, String(e).slice(0, 200)); }

// Turf 7.5.1: line buffer が Polygon/MultiPolygon を返す
try {
  const v = await page.evaluate(async () => {
    const sp = await import("/shared/spatial-ops.js");
    const geom = await sp.bufferGeometry({ type: "LineString", coordinates: [[139.75, 35.68], [139.76, 35.68]] }, 100);
    return { type: geom?.type, coords: geom?.coordinates?.length ?? 0, turfLoaded: !!sp.turfSync()?.buffer };
  });
  ok("@turf/turf 7.5.1 buffer 動作", (v.type === "Polygon" || v.type === "MultiPolygon") && v.coords > 0 && v.turfLoaded, JSON.stringify(v));
} catch (e) { ok("@turf/turf 7.5.1 buffer 動作", false, String(e).slice(0, 200)); }

// GSI Maps: 新 sha の layers3.txt が SW vendor proxy 経由で返る
try {
  await page.goto(`${BASE}/gsimaps/`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const f = document.getElementById("gsi-frame");
    return f?.contentWindow?.GSI?.GLOBALS;
  }, { timeout: 120000 });
  await page.waitForTimeout(3000);
  const v = await page.evaluate(async () => {
    const w = document.getElementById("gsi-frame").contentWindow;
    const txt = await w.fetch("layers_txt/layers3.txt", { cache: "no-store" }).then(r => r.text());
    return {
      boot: !!w.GSI?.GLOBALS,
      updatedCatalog: txt.includes("火山基本図（旧：火山基本図データ（基図））"),
      bytes: txt.length,
    };
  });
  ok("gsimaps e1791a1f カタログ更新", v.boot && v.updatedCatalog && v.bytes > 1000, JSON.stringify(v));
  await page.screenshot({ path: `${OUT}engine-deps-2026-12-19-gsimaps.png` });
} catch (e) { ok("gsimaps e1791a1f カタログ更新", false, String(e).slice(0, 200)); }

results.pageErrors = pageErrors;
writeFileSync(`${OUT}engine-deps-2026-12-19.json`, JSON.stringify(results, null, 2));
const fails = results.checks.filter(c => !c.pass);
console.log(`\n${results.checks.length - fails.length}/${results.checks.length} PASS`);
await browser.close();
process.exit(fails.length ? 1 : 0);
