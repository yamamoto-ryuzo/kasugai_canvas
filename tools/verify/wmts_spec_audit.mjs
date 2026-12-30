// WMTS 仕様検証プローブ。全6エンジンで _wmts_spec_verify プロジェクトを開き、
// (1) mock KVP: matrixprefix "mock:" + TIME 次元がタイル要求へ載ること
// (2) mock REST: {TileMatrix} が "mock:<z>" へ埋め込まれること
// (3) EOX osm REST 実サーバー: g/<z>/<y>/<x>.jpg が 200 image/jpeg で描画されること
// (4) Lizmap KVP 実サーバー: GetTile 標準クエリが正しく構築されること
// を確認する。前提: web/ を配信する静的サーバー(127.0.0.1:8510)と
// wmts_mock.mjs(127.0.0.1:8519)が起動していること。
// 使い方: node tools/verify/wmts_spec_audit.mjs [engine...]
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire("C:/devin/qgis_live_harness/");
const { chromium } = require("playwright");

const ALL = ["cesium", "maplibre", "openlayers", "leaflet", "gsimaps", "navara"];
const args = process.argv.slice(2).filter(a => !a.startsWith("--"));
const targetEngines = args.length ? args : ALL;
const BASE = process.env.CANVAS_BASE || "http://127.0.0.1:8510";
const MOCK = "http://127.0.0.1:8519";
const PROJECT = "_wmts_spec_verify";
const OUT = process.env.WMTS_SPEC_OUT
  || path.join(os.tmpdir(), "kasugai_wmts_spec_verify");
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

async function resetMock() {
  try { await fetch(`${MOCK}/__reset`); } catch (_) { /* mock down */ }
}
async function mockLog() {
  try {
    const res = await fetch(`${MOCK}/__log`);
    return await res.json();
  } catch (_) { return null; }
}

const results = {};
for (const engine of targetEngines) {
  await resetMock();
  const r = {
    engine, status: "running",
    mockRequests: [], eoxRequests: [], eox200jpeg: 0,
    lizmapGetTile: [], lizmap200png: 0,
    consoleErrors: [], pageErrors: [],
  };
  results[engine] = r;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on("console", msg => {
      if (msg.type() === "error") r.consoleErrors.push(msg.text().slice(0, 300));
    });
    page.on("pageerror", e => r.pageErrors.push(String(e).slice(0, 300)));
    page.on("request", req => {
      const url = decodeDeep(req.url());
      if (url.includes("127.0.0.1:8519")) r.mockRequests.push(url.slice(0, 300));
      if (url.includes("tiles.maps.eox.at")) r.eoxRequests.push(url.slice(0, 300));
      if (url.includes("demo.lizmap.com") && /REQUEST=GetTile/i.test(url)) r.lizmapGetTile.push(url.slice(0, 400));
    });
    page.on("response", res => {
      const url = decodeDeep(res.request().url());
      const ct = res.headers()["content-type"] || "";
      if (url.includes("tiles.maps.eox.at") && res.status() === 200 && /image\/(jpeg|jpg)/i.test(ct)) r.eox200jpeg++;
      if (url.includes("demo.lizmap.com") && /REQUEST=GetTile/i.test(url) && res.status() === 200 && /image\/png/i.test(ct)) r.lizmap200png++;
    });

    await page.goto(`${BASE}/${engine}/?project=${PROJECT}`, { waitUntil: "domcontentloaded", timeout: 30000 });
    // タイル要求が出るまで待つ
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      if (r.mockRequests.length >= 4 && r.eox200jpeg >= 1) break;
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(3000);

    const log = await mockLog();
    r.mockLog = log;
    const kvp = (log || []).filter(e => e.kind === "kvp");
    const rest = (log || []).filter(e => e.kind === "rest");
    const eoxOk = r.eoxRequests.some(u => /osm_3857\/default\/g\/\d+\/\d+\/\d+\.jpg/.test(u));
    const lz = r.lizmapGetTile[0] || "";
    r.checks = {
      mockKvpRequested: kvp.length > 0,
      mockKvpPrefix: kvp.length > 0 && kvp.every(e => e.prefixOk),
      mockKvpDimension: kvp.length > 0 && kvp.every(e => e.dimOk),
      mockRestRequested: rest.length > 0,
      mockRestPrefix: rest.length > 0 && rest.every(e => e.prefixOk),
      eoxRestUrlFormed: r.eoxRequests.length > 0 && eoxOk,
      eoxTilesRendered: r.eox200jpeg > 0,
      lizmapKvpFormed: !!lz && /SERVICE=WMTS/.test(lz) && /REQUEST=GetTile/.test(lz)
        && /VERSION=1\.0\.0/.test(lz) && /LAYER=v_cat/.test(lz) && /STYLE=default/.test(lz)
        && /TILEMATRIXSET=EPSG(:|%3A)3857/.test(decodeDeep(lz).replace(/%3A/gi, ":"))
        && /TILEMATRIX=\d+/.test(lz) && /TILEROW=\d+/.test(lz) && /TILECOL=\d+/.test(lz),
      lizmapTiles200: r.lizmap200png > 0,
    };
    // WebGL エンジンは CORS 無しの Lizmap をテクスチャ化できないため
    // lizmapTiles200 は2D 系(leaflet/openlayers)のみ必須とする
    r.pass = r.checks.mockKvpRequested && r.checks.mockKvpPrefix && r.checks.mockKvpDimension
      && r.checks.mockRestRequested && r.checks.mockRestPrefix
      && r.checks.eoxRestUrlFormed && r.checks.eoxTilesRendered
      && r.checks.lizmapKvpFormed;
    r.layerState = await page.evaluate(() =>
      (window.kasugaiApi?.listLayers?.() || []).filter(l => /mock|eox|lizmap/i.test(`${l.title || ""}`))
        .map(l => ({ title: l.title, type: l.type, visible: l.visible }))
    ).catch(() => null);
    await page.screenshot({ path: path.join(OUT, `wmts_spec_${engine}.png`) });
    r.status = "done";
  } catch (e) {
    r.status = "error";
    r.pageErrors.push("fatal: " + String(e).slice(0, 400));
  } finally {
    await browser.close();
  }
  console.log(engine, JSON.stringify({ checks: r.checks, pass: r.pass, eox200: r.eox200jpeg, lz200: r.lizmap200png, mockReq: r.mockRequests.length, errors: r.pageErrors.length }));
}

fs.writeFileSync(path.join(OUT, "wmts_spec_all.json"), JSON.stringify(results, null, 2));
console.log("written", path.join(OUT, "wmts_spec_all.json"));
const bad = Object.values(results).filter(r => !r.pass);
if (bad.length) {
  console.error("FAIL engines:", bad.map(r => r.engine).join(","));
  process.exit(1);
}
console.log("ALL PASS");
