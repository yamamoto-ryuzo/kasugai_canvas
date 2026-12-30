// engine-wms 任意パラメータの実ブラウザ統合検証。
// _wms_opts_verify を全エンジンで開き、実際に発行される GetMap/GetFeatureInfo
// URL をインターセプトして BGCOLOR/TIME/ELEVATION/EXCEPTIONS/SLD/DIM_* が
// エンジン固有経路(UrlTemplate/TileWMS/L.tileLayer.wms)でも欠落しないことを確認する。
// 外部 WMS サーバーは仕様外パラメータで例外を返し得るため、応答はここで
// 1x1 PNG/GeoJSONへ差し替える(検証対象は Canvas が生成する要求 URL)。
import { createRequire } from "node:module";
const require = createRequire("C:/devin/qgis_live_harness/");
const { chromium } = require("playwright");
import fs from "node:fs";

const ALL = ["cesium", "maplibre", "openlayers", "leaflet", "gsimaps", "navara"];
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const BASE = "http://127.0.0.1:8510";
const OUT = new URL("./out/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
fs.mkdirSync(OUT, { recursive: true });
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const GFI_JSON = JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { probe: "wms-opts" }, geometry: null }] });

function innerWmsUrl(raw) {
  try {
    const u = new URL(raw);
    if (/ows\.terrestris\.de$/i.test(u.hostname)) return raw;
    if (u.pathname === "/api/fetch") return u.searchParams.get("url") || "";
  } catch (_) {}
  return "";
}
function paramsLower(raw) {
  const out = {};
  try {
    for (const [k, v] of new URL(raw).searchParams.entries()) out[k.toLowerCase()] = v;
  } catch (_) {}
  return out;
}
function missingKeys(p) {
  const expected = {
    bgcolor: "0x112233",
    time: "2020-01-01T00:00:00Z",
    elevation: "5",
    exceptions: "XML",
    sld: "https://example.com/style.sld",
    dim_depth: "12",
  };
  return Object.entries(expected).filter(([k, v]) => p[k] !== v).map(([k, v]) => `${k}(期待:${v}/実際:${p[k] ?? "なし"})`);
}

const results = {};
for (const engine of engines) {
  const r = { getmapUrls: 0, featureinfoUrls: 0, errors: [] };
  results[engine] = r;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 750 } });
    page.on("pageerror", e => r.errors.push("pageerror: " + String(e).slice(0, 180)));
    await page.route("**/*", async route => {
      const raw = route.request().url();
      const inner = innerWmsUrl(raw);
      if (!inner || !/REQUEST=Get/i.test(inner)) return route.continue();
      if (/REQUEST=GetMap/i.test(inner)) {
        if (!r.getmapParams) {
          r.getmapParams = paramsLower(inner);
          r.getmapSample = inner;
        }
        r.getmapUrls++;
        return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(PNG_1PX, "base64") });
      }
      if (/REQUEST=GetFeatureInfo/i.test(inner)) {
        if (!r.featureinfoParams) {
          r.featureinfoParams = paramsLower(inner);
          r.featureinfoSample = inner;
        }
        r.featureinfoUrls++;
        return route.fulfill({ status: 200, contentType: "application/json", body: GFI_JSON });
      }
      return route.continue();
    });
    await page.goto(`${BASE}/${engine}/?project=_wms_opts_verify`, { waitUntil: "domcontentloaded", timeout: 30000 });
    const t0 = Date.now();
    while (Date.now() - t0 < 18000) {
      if (r.getmapUrls > 0) break;
      await page.waitForTimeout(400);
    }
    // GetFeatureInfo も同じ次元/スタイル/FEATURE_COUNT を引き継ぐことを確認する
    await page.mouse.click(550, 375);
    const t1 = Date.now();
    while (Date.now() - t1 < 8000) {
      if (r.featureinfoUrls > 0) break;
      await page.waitForTimeout(400);
    }
    r.getmapMissing = r.getmapParams ? missingKeys(r.getmapParams) : ["GetMap未発行"];
    if (r.featureinfoParams) {
      r.featureinfoMissing = missingKeys(r.featureinfoParams).filter(s => !s.startsWith("bgcolor("));
      if (r.featureinfoParams.feature_count !== "4") r.featureinfoMissing.push(`feature_count(期待:4/実際:${r.featureinfoParams.feature_count ?? "なし"})`);
    } else {
      r.featureinfoMissing = ["GetFeatureInfo未発行"];
    }
    r.ok = !r.getmapMissing.length && !r.featureinfoMissing.length && !r.errors.length;
    await page.screenshot({ path: `${OUT}/wms_opts_${engine}.png` });
  } catch (e) {
    r.errors.push("fatal: " + String(e).slice(0, 260));
    r.ok = false;
  } finally {
    await browser.close();
  }
  console.log(engine, JSON.stringify(r));
}
fs.writeFileSync(`${OUT}/wms_opts_audit_result.json`, JSON.stringify(results, null, 2));
console.log("written", `${OUT}/wms_opts_audit_result.json`);
