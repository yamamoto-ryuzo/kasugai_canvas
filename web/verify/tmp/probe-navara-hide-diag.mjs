import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
const BASE = "http://localhost:8520";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
page.on("console", m => { const t = m.text(); if (/error|warn/i.test(t)) console.log("[con]", t.slice(0, 200)); });
await page.goto(`${BASE}/navara/?project=_ren_verify`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.kasugaiApi?.listLayers?.().length > 0, null, { timeout: 120000 });
await page.waitForTimeout(8000);
// イベント発火検知用フック: 全レイヤの featureCreated/Updated と update() 呼出を記録
await page.evaluate(() => {
  window.__evlog = [];
  for (const en of (window.kascLayerEntries || [])) {
    const l = en.layer; if (!l) continue;
    const t = en.item?.title;
    try {
      l.on("featureCreated", p => window.__evlog.push(`${t}:created:${p?.evaluator?.obj?.geometryType}`));
      l.on("featureUpdated", p => window.__evlog.push(`${t}:updated:${p?.evaluator?.obj?.geometryType}`));
      const ou = l.update.bind(l);
      l.update = d => { window.__evlog.push(`${t}:update:${JSON.stringify(Object.fromEntries(Object.entries(d).filter(([k]) => k !== "source").map(([k, v]) => [k, v && typeof v === "object" ? v.show : v])))}`); return ou(d); };
    } catch (e) { window.__evlog.push(`${t}:hookfail:${e}`); }
  }
});
await page.evaluate(async () => {
  const items = window.kasugaiApi.listLayers();
  for (let i = 0; i < items.length; i++) {
    await window.kasugaiApi.setLayerVisible(`@${i}`, String(items[i].title) === "ren_embedded");
  }
  window.kascView?.setCamera?.({ lng: 139.845, lat: 35.705, height: 40000, pitch: -90 });
});
await page.waitForTimeout(6000);
const info = await page.evaluate(() => {
  const out = { entries: {}, evlog: window.__evlog.slice(0, 60) };
  for (const en of (window.kascLayerEntries || [])) {
    const t = en.item?.title;
    const fes = [...(en.layer?.featureEvaluators?.values?.() || [])];
    out.entries[t] = {
      itemVisible: en.item?.visible,
      hasLayer: !!en.layer,
      descShows: en.desc ? Object.fromEntries(Object.entries(en.desc).filter(([k]) => k !== "source" && k !== "type").map(([k, v]) => [k, v?.show])) : null,
      meshes: fes.map(fe => ({
        gt: fe.obj?.geometryType ?? fe.obj?.type,
        visible: fe.obj?.visible,
        matVisible: fe.obj?.material?.visible,
        parent: fe.obj?.parent?.type,
      })),
    };
  }
  return out;
});
console.log(JSON.stringify(info, null, 1));
await page.screenshot({ path: "web/verify/tmp/probe-navara-hide-diag.png" });
await browser.close();
