// engine-cesium 1.148 監査の横断回帰: Cesium 専用 3dtiles opts を含む .kasc を
// 他5エンジンが無視して起動できること（機能自体は Cesium 限定）
import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
import { writeFileSync } from "node:fs";
const BASE = "http://127.0.0.1:8510";
const OUT = new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const KASC = encodeURIComponent(`${BASE}/projects/audit_tiles148/audit_tiles148.kasc`);
const results = { checks: [] };
const ok = (name, cond, extra = "") => { results.checks.push({ name, pass: !!cond, extra }); console.log(cond ? "PASS" : "FAIL", name, extra); };
let browser;
try { browser = await chromium.launch({ channel: "chrome" }); } catch { browser = await chromium.launch(); }
const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
const pageErrors = [];
page.on("pageerror", e => { pageErrors.push(String(e)); console.log("[pageerror]", String(e).slice(0, 160)); });
const probes = {
  maplibre: () => window.kascMap || window.map,
  openlayers: () => window.kascMap || window.kascOl,
  leaflet: () => window.kascMap || window.leafletMap,
  navara: () => window.kascView,
  gsimaps: () => {
    const frame = document.getElementById("gsi-frame");
    return frame?.contentWindow?.GSI?.GLOBALS;
  },
};
for (const [engine, ready] of Object.entries(probes)) {
  const before = pageErrors.length;
  try {
    await page.goto(`${BASE}/${engine}/?kasc=${KASC}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(ready, { timeout: 90000 });
    await page.waitForTimeout(5000);
    const state = await page.evaluate(() => ({
      title: document.title,
      canvas: document.querySelectorAll("canvas").length,
      panels: document.querySelectorAll("button,input,select").length,
    }));
    ok(`${engine} 起動・Cesium専用opts無視`, state.canvas >= 0 && pageErrors.length === before, JSON.stringify(state));
    await page.screenshot({ path: `${OUT}engine-audit148-${engine}.png` });
  } catch (error) {
    ok(`${engine} 起動・Cesium専用opts無視`, false, String(error).slice(0, 200));
  }
}
writeFileSync(`${OUT}engine-audit148-engines-2026-12.json`, JSON.stringify(results, null, 2));
const fails = results.checks.filter(c => !c.pass);
console.log(`\n${results.checks.length - fails.length}/${results.checks.length} PASS`);
await browser.close();
process.exit(fails.length ? 1 : 0);
