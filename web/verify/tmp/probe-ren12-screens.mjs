import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
const BASE = "http://localhost:8520";
const engines = ["navara", "leaflet", "maplibre", "openlayers", "gsimaps", "cesium"];
const browser = await chromium.launch({ headless: true });
for (const eng of engines) {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const url = `${BASE}/${eng}/?project=_ren12_verify`;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => window.kasugaiApi?.listLayers?.().length > 0, null, { timeout: 120000 });
    await page.waitForTimeout(6000);
    try { await page.evaluate(() => {
      const v = window.kascView;
      if (v?.setCamera) v.setCamera({ lng: 139.845, lat: 35.705, height: 15000, pitch: -90 });
      else if (window.kasugaiMap) window.kasugaiMap.fitBounds?.([[35.68,139.70],[35.73,139.99]]);
      window.kasugaiApi?.fitBounds?.([[35.68,139.70],[35.73,139.99]]);
    }); } catch (_) {}
    await page.waitForTimeout(4000);
    const sat = await page.evaluate(() => {
      const cv = document.querySelector("canvas");
      if (!cv) return -1;
      try {
        const c2 = document.createElement("canvas");
        c2.width = cv.width; c2.height = cv.height;
        c2.getContext("2d").drawImage(cv, 0, 0);
        const d = c2.getContext("2d").getImageData(0,0,c2.width,c2.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          const r=d[i],g=d[i+1],b=d[i+2];
          if (Math.max(r,g,b)-Math.min(r,g,b) > 60 && r+g+b < 700) n++;
        }
        return n;
      } catch(e){ return "err:"+e.message; }
    });
    await page.screenshot({ path: `web/verify/tmp/ren12-${eng}.png` });
    console.log(eng, "satPx=", sat);
  } catch (e) {
    console.log(eng, "FAIL", e.message);
  }
  await page.close();
}
await browser.close();
