import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
const BASE = "http://localhost:8520";
const BBOX = [139.70, 35.68, 139.99, 35.73];
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
page.on("pageerror", e => console.log("pageerror", String(e).slice(0,120)));
await page.goto(`${BASE}/navara/?project=_ren_verify`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.kasugaiApi?.listLayers?.().length > 0, null, { timeout: 120000 });
await page.waitForTimeout(5000);
for (const solo of ["ren_embedded", "ren_merged", "NONE"]) {
  await page.evaluate(async (solo) => {
    const items = window.kasugaiApi.listLayers();
    for (let i = 0; i < items.length; i++) {
      await window.kasugaiApi.setLayerVisible(`@${i}`, String(items[i].title) === solo);
    }
    try { window.kasugaiApi.setBasemap?.("none"); } catch (_) {}
    if (!document.querySelector("#__hideui")) {
      const st = document.createElement("style");
      st.id = "__hideui";
      st.textContent = "#panel,.control-panel,.deck-panel,#legends,#minimap,#map-coords,#tabs,#info-link,#unsupported,#engines,#basemap-ctl,header,nav{display:none!important}";
      document.head.appendChild(st);
    }
    window.kascView?.setCamera?.({ lng: 139.845, lat: 35.705, height: 40000, pitch: -90 });
  }, solo);
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `C:/devin/kasugai_canvas/web/verify/tmp/probe-navara-${solo}.png` });
  console.log("shot", solo);
}
await browser.close();
