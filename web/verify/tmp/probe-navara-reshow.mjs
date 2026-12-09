import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
const BASE = "http://localhost:8520";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
await page.goto(`${BASE}/navara/?project=_ren_verify`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.kasugaiApi?.listLayers?.().length > 0, null, { timeout: 120000 });
await page.waitForTimeout(8000);
// 対象地点へ先にカメラを置く
await page.evaluate(() => window.kascView?.setCamera?.({ lng: 139.845, lat: 35.705, height: 40000, pitch: -90 }));
await page.waitForTimeout(4000);
// 1) 全非表示 → 2回目のカメラ移動で再マウント(pointdisp 再生成)を誘発
await page.evaluate(async () => {
  const items = window.kasugaiApi.listLayers();
  for (let i = 0; i < items.length; i++) {
    await window.kasugaiApi.setLayerVisible(`@${i}`, String(items[i].title) === "ren_embedded");
  }
  window.kascView?.setCamera?.({ lng: 139.85, lat: 35.71, height: 38000, pitch: -90 });
});
await page.waitForTimeout(8000);
const hid = await page.evaluate(() => {
  const en = (window.kascLayerEntries || []).find(e => e.item?.title === "ren_pointdisp");
  return [...(en.layer?.featureEvaluators?.values?.() || [])].map(fe => ({ gt: fe.obj?.geometryType, v: fe.obj?.visible }));
});
console.log("HIDDEN", JSON.stringify(hid));
await page.screenshot({ path: "web/verify/tmp/probe-navara-reshow-off.png" });
// 2) 再表示 → pointdisp の billboard/polyline が復活するか
await page.evaluate(async () => {
  const items = window.kasugaiApi.listLayers();
  const idx = items.findIndex(it => String(it.title) === "ren_pointdisp");
  await window.kasugaiApi.setLayerVisible(`@${idx}`, true);
});
await page.waitForTimeout(8000);
const shown = await page.evaluate(() => {
  const en = (window.kascLayerEntries || []).find(e => e.item?.title === "ren_pointdisp");
  return [...(en.layer?.featureEvaluators?.values?.() || [])].map(fe => ({ gt: fe.obj?.geometryType, v: fe.obj?.visible, matV: fe.obj?.material?.visible }));
});
console.log("SHOWN", JSON.stringify(shown));
await page.screenshot({ path: "web/verify/tmp/probe-navara-reshow-on.png" });
await browser.close();
