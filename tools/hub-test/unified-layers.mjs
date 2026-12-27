// unified-layers プラグインの全エンジン E2E 検証。
// 使い方: node unified-layers.mjs [base-url]
// base-url 省略時は web/ を一時静的配信して検証する。
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const webRoot = path.join(repo, "web");
const mime = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".css": "text/css", ".geojson": "application/geo+json",
  ".qml": "text/xml", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".wasm": "application/wasm", ".bin": "application/octet-stream", ".csv": "text/csv",
};
const engines = (process.env.UNIFIED_ENGINES || "cesium,maplibre,openlayers,leaflet,gsimaps,navara").split(",").map(s => s.trim()).filter(Boolean);
const explicitBase = process.argv[2] || process.env.UNIFIED_BASE_URL || "";
const port = Number(process.env.UNIFIED_TEST_PORT || 0);

function serveWeb() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://x").pathname);
    let file = path.normalize(path.join(webRoot, pathname));
    if (file.startsWith(webRoot) && fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      file = path.join(file, "index.html");
    }
    if (!file.startsWith(webRoot) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end("not found"); return;
    }
    res.writeHead(200, { "content-type": mime[path.extname(file).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(port, "127.0.0.1", () => resolve(server)));
}

async function launchBrowser() {
  for (const channel of ["chrome", "msedge"]) {
    try { return await chromium.launch({ channel, headless: true }); } catch {}
  }
  return chromium.launch({ headless: true });
}

async function verifyEngine(browser, base, engine) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(String(error.message || error)));
  try {
    await page.goto(`${base}/${engine}/?project=_unified_verify`, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForSelector('button:has-text("統合レイヤ")', { timeout: 25000 });
    await page.click('button:has-text("統合レイヤ")');
    await page.waitForSelector("#unified-layer-visible", { timeout: 10000 });
    await page.waitForFunction(() => (window.kasugaiApi?.listLayers?.() || []).length >= 5, null, { timeout: 15000 });

    const initial = await page.evaluate(() => {
      const layers = window.kasugaiApi.listLayers();
      return {
        count: layers.length,
        visible: layers.filter(layer => layer.visible).length,
        exclusive: layers.filter(layer => layer.exclusiveGroup).length,
        rows: document.querySelectorAll("#unified-layer-children .ul-row").length,
        batch: typeof window.kasugaiApi.setLayersVisible,
        summary: document.querySelector("#unified-layer-summary")?.textContent || "",
      };
    });

    await page.click("#unified-layer-hide-all");
    await page.waitForFunction(() => (window.kasugaiApi.listLayers() || []).every(layer => !layer.visible), null, { timeout: 10000 });
    const hidden = await page.evaluate(() => ({
      visible: window.kasugaiApi.listLayers().filter(layer => layer.visible).length,
      checked: document.querySelector("#unified-layer-visible")?.checked,
      indeterminate: document.querySelector("#unified-layer-visible")?.indeterminate,
    }));

    await page.click("#unified-layer-show-all");
    await page.waitForFunction(() => {
      const layers = window.kasugaiApi.listLayers() || [];
      if (!layers.length) return false;
      const groups = new Map();
      for (const layer of layers) {
        if (!layer.exclusiveGroup) {
          if (!layer.visible) return false;
          continue;
        }
        const key = layer.group || "";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(layer);
      }
      return [...groups.values()].every(members => members.filter(layer => layer.visible).length === 1);
    }, null, { timeout: 10000 });
    const shown = await page.evaluate(() => {
      const layers = window.kasugaiApi.listLayers();
      return {
        count: layers.length,
        visible: layers.filter(layer => layer.visible).length,
        rows: document.querySelectorAll("#unified-layer-children .ul-row").length,
        rootChecked: document.querySelector("#unified-layer-visible")?.checked,
        rootIndeterminate: document.querySelector("#unified-layer-visible")?.indeterminate,
        summary: document.querySelector("#unified-layer-summary")?.textContent || "",
      };
    });

    const passed = initial.count >= 5 && initial.rows === initial.count && initial.exclusive >= 2
      && initial.batch === "function" && hidden.visible === 0 && hidden.checked === false
      && shown.rows === shown.count && shown.visible > 0 && shown.rootChecked === true && shown.rootIndeterminate === false;
    return { engine, passed, initial, hidden, shown, pageErrors: pageErrors.slice(0, 3) };
  } catch (error) {
    return { engine, passed: false, error: String(error.message || error), pageErrors: pageErrors.slice(0, 3) };
  } finally {
    await context.close();
  }
}

let server = null;
try {
  if (!explicitBase) server = await serveWeb();
  const base = explicitBase || `http://127.0.0.1:${server.address().port}`;
  const browser = await launchBrowser();
  const results = [];
  for (const engine of engines) {
    const result = await verifyEngine(browser, base, engine);
    results.push(result);
    console.log(`${result.passed ? "PASS" : "FAIL"} ${engine} ${result.error || `layers=${result.initial?.count ?? "?"} visible=${result.shown?.visible ?? "?"}`}`);
  }
  await browser.close();
  const out = path.join(os.tmpdir(), "kasugai-unified-layers-results.json");
  fs.writeFileSync(out, JSON.stringify({ base, results }, null, 2));
  console.log(`results: ${out}`);
  if (results.some(result => !result.passed)) process.exitCode = 1;
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
}
