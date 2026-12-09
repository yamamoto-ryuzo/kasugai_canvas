import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
const BASE = "http://localhost:8520";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
page.on("pageerror", e => console.log("pageerror", String(e).slice(0,120)));
await page.goto(`${BASE}/navara/?project=_ren_verify`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.kasugaiApi?.listLayers?.().length > 0, null, { timeout: 120000 });
await page.waitForTimeout(5000);
const r = await page.evaluate(async () => {
  const items = window.kasugaiApi.listLayers();
  const out = { list: items.map((l,i)=>[i,l.title,l.type,l.id,l.index]), toggles: [] };
  for (let i = 0; i < items.length; i++) {
    const t = String(items[i].title || "");
    const want = (t === "ren_embedded" || t === "ren_merged");
    const rr = await window.kasugaiApi.setLayerVisible(`@${i}`, want);
    out.toggles.push([t, want, rr]);
  }
  out.entries = (window.kascLayerEntries||[]).map(e => ({
    title: e.item?.title, visible: e.item?.visible, hasLayer: !!e.layer,
    show: e.layer?.show ?? e.layer?.visible ?? null,
    qml: !!e.item?._qml,
    nFeat: e.item?._geojson?.features?.length ?? -1,
    genSpecs: e.item?._qmlGenSpecs?.size ?? null,
  }));
  return out;
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
