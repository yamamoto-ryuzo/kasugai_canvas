// engine-wms 監査: 実 WMS エンドポイントでの全エンジン実機検証
// 使い方: node wms_audit.mjs [engine...]  (既定: 全6エンジン)
import { createRequire } from "node:module";
const require = createRequire("C:/devin/qgis_live_harness/");
const { chromium } = require("playwright");
import fs from "node:fs";

const ALL = ["cesium", "maplibre", "openlayers", "leaflet", "gsimaps", "navara"];
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const BASE = "http://127.0.0.1:8510";
const OUT = new URL("./out/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
fs.mkdirSync(OUT, { recursive: true });

const results = {};
for (const engine of engines) {
  const r = { getmap: 0, legendReq: 0, featureinfo: 0, errors: [] };
  results[engine] = r;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on("pageerror", e => r.errors.push("pageerror: " + String(e).slice(0, 200)));
    page.on("request", req => {
      // プロキシ経由(/api/proxy?url=<encode>)も拾うためデコード済み文字列で照合する
      let u = req.url();
      try { u = decodeURIComponent(u); } catch (_) {}
      if (!/ows\.terrestris\.de/.test(u)) return;
      if (/REQUEST=GetMap/i.test(u)) { r.getmap++; if (!r.getmapSample) r.getmapSample = u; }
      else if (/REQUEST=GetLegendGraphic/i.test(u)) r.legendReq++;
      else if (/REQUEST=GetFeatureInfo/i.test(u)) r.featureinfo++;
    });
    page.on("response", res => {
      let u = res.url();
      try { u = decodeURIComponent(u); } catch (_) {}
      if (!/ows\.terrestris\.de/.test(u)) return;
      const ct = res.headers()["content-type"] || "";
      if (/REQUEST=GetMap/i.test(u) && res.ok() && /^image\//i.test(ct)) r.getmapImage = (r.getmapImage || 0) + 1;
      if (/REQUEST=GetFeatureInfo/i.test(u) && res.ok()) r.featureinfoOk = (r.featureinfoOk || 0) + 1;
    });
    const url = `${BASE}/${engine}/?project=_wms_verify`;
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    // レイヤ読み込み待ち(タイル画像応答まで最大25秒。プロキシ経由は要求だけでは描画可否を判定できない)
    const t0 = Date.now();
    while (Date.now() - t0 < 25000) {
      if ((r.getmapImage || 0) > 0) break;
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(2000);
    // 凡例タブを開いて GetLegendGraphic を確認
    const legendTab = page.locator(".panel-tab, button, [role=tab]").filter({ hasText: /凡例/ }).first();
    if (await legendTab.count()) {
      await legendTab.click().catch(() => {});
      await page.waitForTimeout(2500);
    }
    // 凡例ピッカーの画像ソースに GetLegendGraphic があるか DOM 確認
    r.legendDom = await page.evaluate(() => {
      const imgs = [...document.querySelectorAll("img")].map(i => i.src).filter(s => /GetLegendGraphic/i.test(s));
      const rows = [...document.querySelectorAll(".legend-source-row, .legend-source-check")].length;
      return { imgs: imgs.length, rows };
    });
    // 仕様パラメータの URL 生成(実ブラウザ内で共有モジュールを評価)
    r.optionUrls = await page.evaluate(async () => {
      const { buildWmsTileTemplate, buildWmsLegendGraphicUrl } = await import("/shared/kasc.js");
      const { buildWmsGetFeatureInfoUrl } = await import("/shared/wms-featureinfo.js");
      const opts = {
        layers: "OSM-WMS", version: "1.3.0", bgcolor: "0x112233",
        time: "2020-01-01T00:00:00Z", elevation: "5", exceptions: "XML",
        sld: "https://example.com/style.sld", dim_depth: "12", featurecount: "4",
      };
      const gm = buildWmsTileTemplate("https://example.com/wms", opts);
      const lg = buildWmsLegendGraphicUrl("https://example.com/wms", opts, "OSM-WMS", "");
      const fi = buildWmsGetFeatureInfoUrl({
        url: "https://example.com/wms", layers: "OSM-WMS", version: "1.3.0",
        featureCount: "4", time: opts.time, elevation: opts.elevation,
        exceptions: opts.exceptions, sld: opts.sld, dims: { dim_depth: "12" },
      }, 139.75, 35.68, 0.01);
      const pick = (raw, keys) => {
        const u = new URL(raw);
        return Object.fromEntries(keys.map(k => [k, u.searchParams.get(k)]));
      };
      return {
        getmap: pick(gm, ["CRS", "WIDTH", "HEIGHT", "BGCOLOR", "TIME", "ELEVATION", "EXCEPTIONS", "SLD", "DIM_DEPTH"]),
        legend: pick(lg, ["SLD", "EXCEPTIONS"]),
        featureinfo: pick(fi, ["FEATURE_COUNT", "TIME", "ELEVATION", "EXCEPTIONS", "SLD", "DIM_DEPTH", "CRS", "BBOX", "I", "J"]),
      };
    }).catch(e => ({ error: String(e).slice(0, 200) }));
    // 地図クリック → GetFeatureInfo
    await page.mouse.click(640, 400);
    const t1 = Date.now();
    while (Date.now() - t1 < 12000) {
      if (r.featureinfo > 0) break;
      await page.waitForTimeout(500);
    }
    // 応答描画を待つ(固定待機だけだと遅い WMS 応答を取りこぼす)
    const t2 = Date.now();
    while (Date.now() - t2 < 8000) {
      const hit = await page.evaluate(() => /\(WMS\)|GRAY_INDEX/.test(document.body.innerText)).catch(() => false);
      if (hit) break;
      await page.waitForTimeout(400);
    }
    // 属性パネルへ WMS 属性が出たか
    r.attrText = await page.evaluate(() => {
      const el = document.querySelector("#attr-panel, .attr-panel, [class*=attr]");
      return (document.body.innerText.match(/GRAY_INDEX|osm_land|WMS\)|\(WMS\)/g) || []).slice(0, 3).join(",");
    });
    await page.screenshot({ path: `${OUT}/wms_${engine}.png` });
    r.status = "done";
  } catch (e) {
    r.errors.push("fatal: " + String(e).slice(0, 300));
  } finally {
    await browser.close();
  }
  console.log(engine, JSON.stringify(r));
}
fs.writeFileSync(`${OUT}/wms_audit_result.json`, JSON.stringify(results, null, 2));
console.log("written", `${OUT}/wms_audit_result.json`);
