// MapLibre 6.23 feature integration: rounded fills, extrusion styling,
// camera-aware symbol filters, and zoom snapping URL overrides.
import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
import { writeFileSync } from "node:fs";

const BASE = "http://127.0.0.1:8510";
const KASC = `${BASE}/verify/audit-ml/feature-upgrades.kasc`;
const result = { checks: [], pageErrors: [] };
const check = (name, pass, detail = "") => {
  result.checks.push({ name, pass: !!pass, detail });
  console.log(pass ? "PASS" : "FAIL", name, detail);
};
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.on("pageerror", error => result.pageErrors.push(String(error)));
  const kasc = encodeURIComponent(KASC);
  await page.goto(`${BASE}/maplibre/?zoomsnap=0.5&zoomsnapoffset=0.25&kasc=${kasc}`, {
    waitUntil: "domcontentloaded",
  });
  await page.waitForFunction(() => window.kascMap?.loaded?.(), { timeout: 90000 });
  await page.waitForFunction(() => window.kascMap?.getStyle?.().layers?.some(l => l.id.includes("feature-upgrades")), { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(4000);
  const actual = await page.evaluate(() => {
    const map = window.kascMap;
    const layers = map.getStyle()?.layers || [];
    const rounded = layers.find(l => l.type === "fill" && l.paint?.["fill-rounded-corner-distance"] === 150);
    const extrusion = layers.find(l => l.type === "fill-extrusion");
    const symbol = layers.find(l => l.type === "symbol" && JSON.stringify(l.filter || []).includes("distance-from-camera"));
    return {
      rounded: rounded?.paint?.["fill-rounded-corner-distance"],
      extrusion: extrusion?.paint,
      cameraFilter: symbol?.filter,
      zoomSnap: map.getZoomSnap?.(),
      zoomSnapOffset: map.getZoomSnapOffset?.(),
      errors: window.__maplibreErrors || [],
    };
  });
  check("fill-rounded-corner-distance reaches fill paint", actual.rounded === 150, String(actual.rounded));
  check("extrusion roof and ambient-occlusion paint reaches layer",
    actual.extrusion?.["fill-extrusion-roof-color"] === "#cc8844"
      && actual.extrusion?.["fill-extrusion-roof-height"] === 12
      && actual.extrusion?.["fill-extrusion-ambient-occlusion-wall-intensity"] === 0.6
      && actual.extrusion?.["fill-extrusion-ambient-occlusion-ground-radius"] === 8,
    JSON.stringify(actual.extrusion));
  check("camera-dependent mlfilter reaches symbol layer",
    JSON.stringify(actual.cameraFilter || []).includes("distance-from-camera"),
    JSON.stringify(actual.cameraFilter));
  check("zoomSnap URL options are honored",
    actual.zoomSnap === 0.5 && actual.zoomSnapOffset === 0.25,
    JSON.stringify({ zoomSnap: actual.zoomSnap, zoomSnapOffset: actual.zoomSnapOffset }));
  check("no uncaught page errors", result.pageErrors.length === 0, JSON.stringify(result.pageErrors));
  await page.screenshot({ path: "C:/devin/kasugai_canvas/web/verify/audit-ml/feature-upgrades.png" });
} catch (error) {
  check("probe completed", false, String(error));
} finally {
  await browser.close();
}
writeFileSync("C:/devin/kasugai_canvas/web/verify/audit-ml/feature-upgrades.json", JSON.stringify(result, null, 2));
const failed = result.checks.filter(item => !item.pass);
console.log(`\n${result.checks.length - failed.length}/${result.checks.length} PASS`);
process.exit(failed.length ? 1 : 0);
