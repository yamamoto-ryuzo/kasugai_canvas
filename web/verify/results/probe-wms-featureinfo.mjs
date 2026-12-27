// WMS GetFeatureInfo 全エンジン検証プローブ。
// mock WMS サーバ(127.0.0.1:8519・CORS=*・GetMap=1px PNG・GetFeatureInfo=固定 GeoJSON)を
// プローブ内で立て、verify/wms-test/k.kasc を各エンジンで開き、
// 地図中央クリック後に #attr-content へ mock 属性が出ることを確認する。
// 使い方: node probe-wms-featureinfo.mjs [engine,...]  (既定: 全6エンジン)
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
const { chromium } = await import(
  "file:///C:/devin/kasugai_canvas/tools/hub-test/node_modules/playwright-core/index.mjs");

// ---- mock WMS サーバ ----
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const FEATURES = {
  type: "FeatureCollection",
  features: [{ type: "Feature", geometry: null, properties: { name: "wms-test-feature", value: 42 } }],
};
let gfiCount = 0;
const mock = createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  const u = new URL(req.url, "http://x");
  if ((u.searchParams.get("REQUEST") || "").toLowerCase() === "getfeatureinfo") {
    gfiCount++;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(FEATURES));
    return;
  }
  res.setHeader("Content-Type", "image/png");
  res.end(PNG);
});
await new Promise(r => mock.listen(8519, "127.0.0.1", r));

const BASE = "http://127.0.0.1:8510";
const KASC = "/verify/wms-test/k.kasc";
const engines = process.argv[2] ? process.argv[2].split(",")
  : ["cesium", "maplibre", "openlayers", "leaflet", "navara", "gsimaps"];
const prof = join(os.tmpdir(), "kasc-probe-profile-wmsgfi");
const ctx = await chromium.launchPersistentContext(prof,
  { channel: "chrome", headless: true }).catch(() =>
  chromium.launchPersistentContext(prof, { channel: "msedge", headless: true }));
const results = [];
const ok = (name, cond, extra = "") => {
  results.push([name, cond]);
  console.log(cond ? "PASS" : "FAIL", name, extra);
};

for (const engine of engines) {
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", e => errs.push(String(e).slice(0, 160)));
  try {
    await page.goto(`${BASE}/${engine}/?kasc=${encodeURIComponent(KASC)}`,
      { waitUntil: "domcontentloaded", timeout: 60000 });
    // レイヤ読込と描画の安定を待つ
    await page.waitForTimeout(engine === "gsimaps" ? 12000 : 7000);
    const before = gfiCount;
    // 地図中央をクリック
    const vp = page.viewportSize() || { width: 1280, height: 720 };
    await page.mouse.click(vp.width / 2, vp.height / 2);
    // GetFeatureInfo 発行と属性反映を待つ(最大15秒)
    let hit = false;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const text = await page.evaluate(() =>
        document.getElementById("attr-content")?.textContent || "").catch(() => "");
      if (text.includes("wms-test-feature")) { hit = true; break; }
      await page.waitForTimeout(700);
    }
    ok(`${engine}.getfeatureinfo.fired`, gfiCount > before, `gfi=${gfiCount - before}`);
    ok(`${engine}.attr.shows-wms`, hit);
    if (errs.length) console.log(`${engine} PAGEERR`, errs[0]);
  } catch (e) {
    ok(`${engine}.run`, false, String(e).slice(0, 160));
  }
  await page.close().catch(() => {});
}
await ctx.close().catch(() => {});
mock.close();
const fails = results.filter(([, c]) => !c).length;
console.log(`\n== ${results.length - fails}/${results.length} pass ==`);
process.exit(fails ? 1 : 0);
