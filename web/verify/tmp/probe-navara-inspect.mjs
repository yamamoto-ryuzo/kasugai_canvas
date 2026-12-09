import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
const BASE = "http://localhost:8520";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
await page.goto(`${BASE}/navara/?project=_ren_verify`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.kasugaiApi?.listLayers?.().length > 0, null, { timeout: 120000 });
await page.waitForTimeout(5000);
await page.evaluate(async () => {
  const items = window.kasugaiApi.listLayers();
  for (let i = 0; i < items.length; i++) {
    await window.kasugaiApi.setLayerVisible(`@${i}`, String(items[i].title) === "ren_embedded");
  }
  window.kascView?.setCamera?.({ lng: 139.845, lat: 35.705, height: 40000, pitch: -90 });
});
await page.waitForTimeout(4000);
const info = await page.evaluate(() => {
  const out = {};
  for (const en of (window.kascLayerEntries || [])) {
    const t = en.item?.title;
    if (!/^ren_(embedded|merged|pointdisp|graduated)$/.test(t)) continue;
    const fes = [...(en.layer?.featureEvaluators?.values?.() || [])];
    const evs = fes.map(fe => {
      // 評価済みプロパティを可能な範囲で引き出す
      const r = { type: fe.obj?.geometryType ?? fe.obj?.type ?? fe.obj?.meshGeomType };
      try {
        const cp = fe.cachedBatchedProperties;
        if (cp instanceof Map) r.cached = [...cp.values()].slice(0, 8);
        else if (cp) r.cached = cp;
      } catch (_) {}
      try {
        if (fe.handler) r.handlerKeys = Object.keys(fe.handler).slice(0, 12);
      } catch (_) {}
      return r;
    });
    out[t] = { nFE: fes.length, evs: evs.slice(0, 12) };
  }
  return out;
});
console.log(JSON.stringify(info, null, 1).slice(0, 9000));
await browser.close();
