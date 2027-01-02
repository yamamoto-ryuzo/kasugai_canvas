// Lizmap CDN-CANVAS 埋め込み検証プローブ。
// CDN 配信の KASUGAI Canvas(github.io/kasugai-canvas-web stable)が
// lizmap.yamakun.net(QGIS Server+Lizmap)の WMS を wms: 行経由で実描画できるか確認する。
// 前提: verify/lizmap-cdn-test/serve.py が 127.0.0.1:8521 で稼働中であること
//        (test.kasc のみの配信。CORS/Private-Network-Access 許可済み)。
// 使い方: node probe-lizmap-cdn.mjs [engine,...]  (既定: maplibre,cesium)
const { chromium } = await import(
  "file:///C:/devin/kasugai_canvas/tools/hub-test/node_modules/playwright-core/index.mjs");
import { join } from "node:path";
import os from "node:os";

const KASC = "http://127.0.0.1:8521/test.kasc";
const CDN = "https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable";
const engines = process.argv[2] ? process.argv[2].split(",") : ["maplibre", "cesium"];
const prof = join(os.tmpdir(), "kasc-probe-profile-lizmapcdn");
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
  let getmapOk = 0, getmapFail = 0;
  page.on("pageerror", e => errs.push(String(e).slice(0, 160)));
  page.on("response", r => {
    const u = r.url();
    if (!u.includes("lizmap.yamakun.net")) return;
    if (!/REQUEST=GetMap/i.test(u)) return;
    if (r.status() === 200 && (r.headers()["content-type"] || "").includes("image")) getmapOk++;
    else getmapFail++;
  });
  try {
    await page.goto(`${CDN}/${engine}/?kasc=${encodeURIComponent(KASC)}`,
      { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForTimeout(engine === "cesium" ? 12000 : 8000);
    // レイヤ一覧に wms レイヤが出ているか
    const layerText = await page.evaluate(() => document.body.innerText || "").catch(() => "");
    ok(`${engine}.wms-layer-listed`, /tramway|トラム/.test(layerText));
    // GetMap タイルが実際に返ってきているか
    ok(`${engine}.getmap-200`, getmapOk > 0, `ok=${getmapOk} fail=${getmapFail}`);
    await page.screenshot({ path: `probe-lizmap-cdn-${engine}.png` }).catch(() => {});
    if (errs.length) console.log(`${engine} PAGEERR`, errs[0]);
  } catch (e) {
    ok(`${engine}.run`, false, String(e).slice(0, 160));
  }
  await page.close().catch(() => {});
}
await ctx.close().catch(() => {});
const fails = results.filter(([, c]) => !c).length;
console.log(`\n== ${results.length - fails}/${results.length} pass ==`);
process.exit(fails ? 1 : 0);
