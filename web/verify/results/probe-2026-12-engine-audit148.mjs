// engine-cesium 監査 Phase E 検証(1.148.1): 3D Tiles vector options / FeatureLayer
// - pin 1.148.1 の実起動確認
// - tileopts=<JSON> が ConstructorOptions へ入り、sse=/vector*= 個別指定が優先されること
// - vectorgeojson/vectorclassonly/vectorkeeppositions/vectorblend の到達
// - featureshow=alpha が FeatureLayer.show に反映されること
import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
import { writeFileSync } from "node:fs";
const BASE = "http://127.0.0.1:8510";
const OUT = new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const results = { checks: [] };
const ok = (name, cond, extra = "") => { results.checks.push({ name, pass: !!cond, extra }); console.log(cond ? "PASS" : "FAIL", name, extra); };
let browser;
try { browser = await chromium.launch({ channel: "chrome" }); } catch { browser = await chromium.launch(); }
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", e => console.log("[pageerror]", String(e).slice(0, 200)));
page.on("console", msg => { if (/error/i.test(msg.type())) console.log("[console]", msg.text().slice(0, 200)); });
await page.goto(`${BASE}/cesium/?kasc=${encodeURIComponent("/projects/audit_tiles148/audit_tiles148.kasc")}`, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.kasugaiApi?.isReady, { timeout: 120000 });
await page.waitForTimeout(2500);

const api = await page.evaluate(() => ({
  version: Cesium.VERSION,
  hasVectorPrimitive: typeof Cesium.VectorPrimitive === "function",
  hasCircleVectorPrimitive: typeof Cesium.CircleVectorPrimitive === "function",
  hasGeoJsonFeatureLayerProvider: typeof Cesium.GeoJsonFeatureLayerProvider === "function",
  hasIonChangeDetectionService: typeof Cesium.IonChangeDetectionService === "function",
  privateForEachRemoved: Cesium.ForEach === undefined,
  privateAddBufferRemoved: Cesium.addBuffer === undefined,
}));
ok("Cesium pin 1.148.1", api.version === "1.148.1", api.version);
ok("1.148 新規 exports(VectorPrimitive/CircleVectorPrimitive)", api.hasVectorPrimitive && api.hasCircleVectorPrimitive, JSON.stringify(api));
ok("1.148 新規 exports(FeatureLayer provider/Ion service)", api.hasGeoJsonFeatureLayerProvider && api.hasIonChangeDetectionService, JSON.stringify(api));
ok("1.148 private glTF utility exports 削除", api.privateForEachRemoved && api.privateAddBufferRemoved, JSON.stringify(api));

const tile = await page.evaluate(() => {
  const prims = window._viewer.scene.primitives;
  const tilesets = [];
  for (let i = 0; i < prims.length; i++) {
    const p = prims.get(i);
    if (p instanceof Cesium.Cesium3DTileset) tilesets.push(p);
  }
  const readTileset = tileset => {
    const layers = [];
    try {
      for (let i = 0; i < tileset.featureLayers.length; i++) {
        const layer = tileset.featureLayers.get(i);
        layers.push({ name: layer.name, show: layer.show });
      }
    } catch (e) { layers.push({ error: String(e) }); }
    return {
      maximumScreenSpaceError: tileset.maximumScreenSpaceError,
      skipLevelOfDetail: tileset.skipLevelOfDetail,
      vectorGeoJson: tileset.vectorGeoJson,
      vectorClassificationOnly: tileset.vectorClassificationOnly,
      vectorKeepDecodedPositions: tileset.vectorKeepDecodedPositions,
      vectorBlendOption: tileset.vectorBlendOption,
      translucent: Cesium.BlendOption.TRANSLUCENT,
      featureLayers: layers,
      isVectorTileset: tileset.isVectorTileset,
    };
  };
  const all = tilesets.map(readTileset);
  const main = all.find(t => t.maximumScreenSpaceError === 9) || all[0];
  const hide = all.find(t => t !== main);
  if (!main) return { missing: true, count: all.length };
  return { missing: false, count: all.length, ...main, hide };
});
ok("3D Tiles tileset 読込(2件)", tile.missing === false && tile.count >= 2, JSON.stringify(tile));
ok("tileopts + sse 個別優先(maximumScreenSpaceError=9)", tile.maximumScreenSpaceError === 9, String(tile.maximumScreenSpaceError));
ok("tileopts 汎用キー(skipLevelOfDetail=false)", tile.skipLevelOfDetail === false, String(tile.skipLevelOfDetail));
ok("vectorgeojson=on → vectorGeoJson", tile.vectorGeoJson === true, String(tile.vectorGeoJson));
ok("vectorclassonly=on → vectorClassificationOnly", tile.vectorClassificationOnly === true, String(tile.vectorClassificationOnly));
ok("vectorkeeppositions=on → vectorKeepDecodedPositions", tile.vectorKeepDecodedPositions === true, String(tile.vectorKeepDecodedPositions));
ok("vectorblend=translucent → BlendOption", tile.vectorBlendOption === tile.translucent, `${tile.vectorBlendOption}/${tile.translucent}`);
const alpha = tile.featureLayers?.find(l => l.name === "alpha");
const beta = tile.featureLayers?.find(l => l.name === "beta");
ok("FeatureLayerCollection 生成(alpha/beta)", !!alpha && !!beta, JSON.stringify(tile.featureLayers));
ok("featureshow=alpha → alpha 表示/beta 非表示", alpha?.show === true && beta?.show === false, JSON.stringify(tile.featureLayers));
const hideAlpha = tile.hide?.featureLayers?.find(l => l.name === "alpha");
const hideBeta = tile.hide?.featureLayers?.find(l => l.name === "beta");
ok("featurehide=beta → beta のみ非表示", hideAlpha?.show === true && hideBeta?.show === false, JSON.stringify(tile.hide?.featureLayers));

await page.waitForTimeout(1000);
const alive = await page.evaluate(() => {
  window._viewer.scene.requestRender();
  return { destroyed: window._viewer.isDestroyed(), ready: !!window.kasugaiApi?.isReady };
});
ok("viewer 生存・描画継続", alive.destroyed === false && alive.ready === true, JSON.stringify(alive));
await page.screenshot({ path: `${OUT}engine-audit148-scene.png` });

writeFileSync(`${OUT}engine-audit148-2026-12.json`, JSON.stringify({ api, tile, checks: results.checks }, null, 2));
const fails = results.checks.filter(c => !c.pass);
console.log(`\n${results.checks.length - fails.length}/${results.checks.length} PASS`);
await browser.close();
process.exit(fails.length ? 1 : 0);
