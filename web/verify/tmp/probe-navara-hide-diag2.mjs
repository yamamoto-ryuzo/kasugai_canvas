import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
const BASE = "http://localhost:8520";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
await page.goto(`${BASE}/navara/?project=_ren_verify`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.kasugaiApi?.listLayers?.().length > 0, null, { timeout: 120000 });
await page.waitForTimeout(8000);
await page.evaluate(() => {
  window.__evlog = [];
  window.__attached = new Set();
  window.__attach = () => {
    const en = (window.kascLayerEntries || []).find(e => e.item?.title === "ren_pointdisp");
    const l = en?.layer;
    if (!l || window.__attached.has(l)) return;
    window.__attached.add(l);
    window.__en = en;
    window.__evlog.push(`newlayer@${performance.now() | 0}`);
    l.on("featureCreated", p => window.__evlog.push(`created:${p?.evaluator?.obj?.geometryType}@${performance.now() | 0}`));
    l.on("featureUpdated", p => window.__evlog.push(`updated:${p?.evaluator?.obj?.geometryType}@${performance.now() | 0}`));
    const ou = l.update.bind(l);
    l.update = d => { window.__evlog.push(`update@${performance.now() | 0}`); return ou(d); };
  };
  // addLayer を包んで新レイヤへ即フック(remount 経路も捕捉)
  const v = window.kascView;
  const oa = v.addLayer.bind(v);
  v.addLayer = d => { const l = oa(d); try { const t = d?.type; if (t === "vector") setTimeout(() => window.__attach(), 0); } catch (_) {} return l; };
  window.__attach();
});
await page.evaluate(async () => {
  const items = window.kasugaiApi.listLayers();
  for (let i = 0; i < items.length; i++) {
    await window.kasugaiApi.setLayerVisible(`@${i}`, String(items[i].title) === "ren_embedded");
  }
  window.kascView?.setCamera?.({ lng: 139.845, lat: 35.705, height: 40000, pitch: -90 });
});
await page.waitForTimeout(4000);
// 最初の再マウント後の新レイヤへフックを付け直し、2回目の再マウントを観察
await page.evaluate(() => window.__attach());
await page.evaluate(() => { window.kascView?.setCamera?.({ lng: 139.85, lat: 35.71, height: 38000, pitch: -90 }); });
await page.waitForTimeout(5000);
const state1 = await page.evaluate(() => {
  window.__attach();
  const en = window.__en;
  const fes = [...(en.layer?.featureEvaluators?.values?.() || [])];
  return {
    evlog: window.__evlog,
    meshes: fes.map(fe => ({ gt: fe.obj?.geometryType, visible: fe.obj?.visible, matV: fe.obj?.material?.visible, active: fe.obj?._active })),
    descShow: en.desc?.billboard?.show,
  };
});
console.log("STATE1", JSON.stringify(state1, null, 1));
// 手動で update を再送して billboard が消えるか確認
await page.evaluate(() => {
  const en = window.__en;
  const d = { ...en.desc, billboard: { ...en.desc.billboard, show: false }, polyline: { ...en.desc.polyline, show: false }, polygon: { ...en.desc.polygon, show: false } };
  en.layer.update(d);
});
await page.waitForTimeout(3000);
const state2 = await page.evaluate(() => {
  const en = window.__en;
  const fes = [...(en.layer?.featureEvaluators?.values?.() || [])];
  return {
    evlog: window.__evlog.slice(-12),
    meshes: fes.map(fe => ({ gt: fe.obj?.geometryType, visible: fe.obj?.visible, matV: fe.obj?.material?.visible, active: fe.obj?._active })),
  };
});
console.log("STATE2", JSON.stringify(state2, null, 1));
await browser.close();
