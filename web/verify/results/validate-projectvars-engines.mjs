// var: 行と excludeAttributesWMS/WFS の全エンジン配線を実サーバーで検証する。
// 実行: node web/verify/results/validate-projectvars-engines.mjs
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const { chromium } = await import("file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs");
const outDir = fileURLToPath(new URL("./projectvars/", import.meta.url));
await mkdir(outDir, { recursive: true });
const engines = ["cesium", "maplibre", "openlayers", "leaflet", "gsimaps", "navara"];
let browser;
try { browser = await chromium.launch({ channel: "chrome", headless: true }); }
catch { browser = await chromium.launch({ channel: "msedge", headless: true }); }
const rows = [];
for (const engine of engines) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  const errors = [];
  page.on("pageerror", e => errors.push(String(e).slice(0, 180)));
  const row = { engine, varValue: null, clickText: "", errors, screenshot: join(outDir, `${engine}.png`) };
  try {
    await page.goto(`http://127.0.0.1:8510/${engine}/?project=_projectvars_verify`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(engine === "cesium" ? 9000 : 6500);
    const pv = await page.evaluate(async () => {
      const qml = await import("/shared/qml-style.js");
      const qmlText = await (await fetch("/projects/_projectvars_verify/canvas_data/audit.qml")).text();
      const style = qml.compileQmlStyle(qmlText);
      return {
        varValue: qml.getQgisProjectVariables().audit_project_var ?? null,
        displayValue: style.displayFor?.({}),
      };
    });
    row.varValue = pv.varValue;
    row.displayValue = pv.displayValue;
    for (const [cx, cy] of [[550, 380], [700, 160], [680, 140], [730, 150]]) {
      await page.mouse.click(cx, cy);
      await page.waitForTimeout(1200);
      row.clickText = await page.evaluate(() => (document.body.innerText + "\\n" +
        [...document.querySelectorAll("iframe")].map(f => {
          try { return f.contentDocument.body.innerText; } catch { return ""; }
        }).join("\\n")).slice(0, 12000));
      if (row.clickText.includes("別名")) break;
    }
    if (engine === "cesium") {
      // Cesium 独自の属性テーブル経路は WFS 相当面として
      // HideFromWfs/hidden を落とし、HideFromWms 列は残すことを確認する
      await page.evaluate(() => {
        const select = document.querySelector("#vector-layer");
        if (select) {
          select.value = "inspector-layer-0";
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }
        document.querySelector("#attr-vector-attr-list-btn")?.click();
      });
      await page.waitForTimeout(2500);
      row.attrTableHead = await page.evaluate(() =>
        document.querySelector("#vector-attr-widget-head")?.innerText || "");
      row.attrTableWfsHidden = row.attrTableHead.includes("別名") && !row.attrTableHead.includes("raw") &&
        row.attrTableHead.includes("wmsout") && row.attrTableHead.includes("legacywms") &&
        !row.attrTableHead.includes("wfsout") && !row.attrTableHead.includes("legacywfs") &&
        !row.attrTableHead.includes("hide");
    }
  } catch (e) {
    errors.push("harness:" + String(e).slice(0, 180));
  }
  await page.screenshot({ path: row.screenshot, fullPage: false }).catch(() => {});
  row.hasRaw = row.clickText.includes("別名") || row.clickText.includes("raw");
  row.hasWmsOnly = row.clickText.includes("wfsout") || row.clickText.includes("wf");
  row.leakedWmsExcluded = row.clickText.includes("wmsout") || row.clickText.includes("legacywms") || row.clickText.includes("lwms");
  row.leakedHidden = row.clickText.includes("hide");
  rows.push(row);
  console.log(`${engine}: var=${row.varValue} clickRaw=${row.hasRaw} clickWfsOut=${row.hasWmsOnly} leakWmsExcluded=${row.leakedWmsExcluded} errors=${errors.length}`);
  if (errors.length) console.log("  " + errors.slice(0,3).join(" / "));
  await Promise.race([page.close(), new Promise(r => setTimeout(r, 3000))]);
}
await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]);
const ok = rows.every(r => String(r.varValue) === "42" && String(r.displayValue) === "42" && r.hasRaw && r.hasWmsOnly &&
  (r.engine !== "cesium" || r.attrTableWfsHidden) &&
  !r.leakedWmsExcluded && !r.leakedHidden && !r.errors.length);
console.log(ok ? "ENGINE PROJECTVAR SMOKE OK" : "ENGINE PROJECTVAR SMOKE FAIL");
console.log(JSON.stringify(rows.map(({ screenshot, clickText, ...r }) => r), null, 2));
process.exitCode = ok ? 0 : 1;
