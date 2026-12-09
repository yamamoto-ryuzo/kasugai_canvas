import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
const BASE = "http://localhost:8520";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
await page.goto(`${BASE}/navara/?project=_ren_verify`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.kasugaiApi?.listLayers?.().length > 0, null, { timeout: 120000 });
await page.waitForTimeout(8000);
await page.evaluate(() => window.kascView?.setCamera?.({ lng: 139.845, lat: 35.705, height: 40000, pitch: -90 }));
await page.waitForTimeout(4000);
await page.evaluate(async () => {
  const items = window.kasugaiApi.listLayers();
  for (let i = 0; i < items.length; i++) {
    await window.kasugaiApi.setLayerVisible(`@${i}`, String(items[i].title) === "ren_embedded");
  }
  window.kascView?.setCamera?.({ lng: 139.85, lat: 35.71, height: 38000, pitch: -90 });
});
await page.waitForTimeout(8000);
const dump = await page.evaluate(() => {
  const out = {};
  for (const en of (window.kascLayerEntries || [])) {
    const t = en.item?.title;
    if (!/^ren_/.test(t)) continue;
    const fes = [...(en.layer?.featureEvaluators?.values?.() || [])];
    out[t] = { vis: en.item?.visible, layer: !!en.layer,
      descShow: en.desc ? Object.fromEntries(["polygon","polyline","point","billboard","text"].map(k => [k, en.desc[k]?.show]).filter(([,v]) => v !== undefined)) : null,
      meshes: fes.map(fe => ({ gt: fe.obj?.geometryType, v: fe.obj?.visible })) };
  }
  return out;
});
console.log(JSON.stringify(dump, null, 1));
await browser.close();
