// relational-mixed-layers プラグインの全エンジン E2E 検証。
// 使い方: node relational-layers.mjs [base-url]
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
const engines = (process.env.RELATIONAL_ENGINES || "cesium,maplibre,openlayers,leaflet,gsimaps,navara").split(",").map(s => s.trim()).filter(Boolean);
const explicitBase = process.argv[2] || process.env.RELATIONAL_BASE_URL || "";
const port = Number(process.env.RELATIONAL_TEST_PORT || 0);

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

async function outputState(page) {
  return await page.evaluate(() => {
    const layers = window.kasugaiApi?.listLayers?.() || [];
    const out = layers.find(layer => layer.title === "リレーション統合レイヤ");
    const fc = out ? window.kasugaiApi.getLayerGeoJson?.(out.id) : null;
    return {
      layers: layers.length,
      output: out ? {
        id: out.id, title: out.title, visible: out.visible, type: out.type,
        plugin: !!out.plugin, pluginId: out.pluginId || null, scope: out.scope || null,
      } : null,
      featureCount: fc?.features?.length || 0,
      geometryTypes: [...new Set((fc?.features || []).map(f => f.geometry?.type))].sort(),
      roles: [...new Set((fc?.features || []).map(f => f.properties?.relation_role))].sort(),
      orphanCount: (fc?.features || []).filter(f => String(f.properties?.relation_status || "").startsWith("missing")).length,
      sources: Object.fromEntries(["A拠点", "B路線", "C観測値"].map(title => {
        const layer = layers.find(x => x.title === title);
        return [title, layer ? !!layer.visible : null];
      })),
      status: document.querySelector("#rl-status")?.textContent || "",
      siteRows: document.querySelectorAll("#rl-sites .rl-site").length,
    };
  });
}

async function verifyEngine(browser, base, engine) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(String(error.message || error)));
  page.on("console", message => {
    if (message.type() === "error" && /relational-mixed|plugin/i.test(message.text())) pageErrors.push(message.text());
  });
  try {
    await page.goto(`${base}/${engine}/?project=_relational_verify`, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForSelector('button:has-text("リレーション可視化")', { timeout: 25000 });
    await page.click('button:has-text("リレーション可視化")');
    await page.waitForFunction(() => {
      const layers = window.kasugaiApi?.listLayers?.() || [];
      const out = layers.find(layer => layer.title === "リレーション統合レイヤ");
      if (!out) return false;
      const fc = window.kasugaiApi.getLayerGeoJson?.(out.id);
      // 登録直後は描画 mount 完了前でも一覧に出るエンジンがあるため、
      // プラグインパネルの集計行まで同期済みであることも待つ
      return (fc?.features?.length || 0) >= 8
        && document.querySelectorAll("#rl-sites .rl-site").length >= 3;
    }, null, { timeout: 25000 });

    const initial = await outputState(page);
    const failures = [];
    if (!initial.output?.visible) failures.push("output layer is not visible");
    if (initial.output?.scope !== "project") failures.push(`output scope=${initial.output?.scope}`);
    if (!initial.geometryTypes.includes("Point") || !initial.geometryTypes.includes("LineString")) failures.push(`mixed geometry missing: ${initial.geometryTypes.join(",")}`);
    for (const role of ["observation", "route", "site"]) if (!initial.roles.includes(role)) failures.push(`missing role ${role}`);
    if (initial.orphanCount !== 1) failures.push(`orphanCount=${initial.orphanCount}`);
    if (initial.sources["A拠点"] !== false || initial.sources["B路線"] !== false || initial.sources["C観測値"] !== false) failures.push(`sources not hidden: ${JSON.stringify(initial.sources)}`);
    if (initial.siteRows < 3) failures.push(`siteRows=${initial.siteRows}`);

    // 拠点 s1 で絞り込む: s1 + r1 + o1/o2 の4件だけになる
    await page.click('#rl-sites .rl-site[data-site-id="s1"]');
    await page.waitForFunction(() => {
      const layers = window.kasugaiApi?.listLayers?.() || [];
      const out = layers.find(layer => layer.title === "リレーション統合レイヤ");
      const fc = out ? window.kasugaiApi.getLayerGeoJson?.(out.id) : null;
      return (fc?.features?.length || 0) === 4;
    }, null, { timeout: 12000 });
    const filtered = await outputState(page);
    if (filtered.featureCount !== 4) failures.push(`filtered featureCount=${filtered.featureCount}`);

    // 「すべての拠点」へ戻すと未接続観測を含む8件へ戻る
    await page.click('#rl-sites .rl-site:not([data-site-id])');
    await page.waitForFunction(() => {
      const layers = window.kasugaiApi?.listLayers?.() || [];
      const out = layers.find(layer => layer.title === "リレーション統合レイヤ");
      const fc = out ? window.kasugaiApi.getLayerGeoJson?.(out.id) : null;
      return (fc?.features?.length || 0) === 8;
    }, null, { timeout: 12000 });
    const restored = await outputState(page);
    if (restored.featureCount !== 8) failures.push(`restored featureCount=${restored.featureCount}`);

    // 動的レイヤの解除→再作成もプラグインAPI経路で確認する
    await page.click("#rl-remove-output");
    await page.waitForFunction(() => !(window.kasugaiApi?.listLayers?.() || []).some(layer => layer.title === "リレーション統合レイヤ"), null, { timeout: 10000 });
    await page.click("#rl-rebuild");
    await page.waitForFunction(() => {
      const layers = window.kasugaiApi?.listLayers?.() || [];
      const out = layers.find(layer => layer.title === "リレーション統合レイヤ");
      const fc = out ? window.kasugaiApi.getLayerGeoJson?.(out.id) : null;
      return (fc?.features?.length || 0) === 8;
    }, null, { timeout: 12000 });
    const recreated = await outputState(page);
    if (!recreated.output) failures.push("output was not recreated");

    // plugin: 行を外すとパネルと動的出力レイヤが撤去され、
    // 行を戻すと非表示ソースから再合成できること（プロジェクトスコープ生命周期）
    const kascUrl = `${base}/projects/_relational_verify/kasugai_canvas.kasc`;
    const kascText = await page.evaluate(async url => {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`kasc fetch HTTP ${response.status}`);
      return await response.text();
    }, kascUrl);
    const withoutPlugin = kascText.split(/\r?\n/).filter(line => !line.trim().startsWith("plugin:")).join("\n");
    await page.evaluate(text => window.kasugaiApi.applyInspector(text), withoutPlugin);
    await page.waitForFunction(() => {
      const hasOutput = (window.kasugaiApi?.listLayers?.() || []).some(layer => layer.title === "リレーション統合レイヤ");
      const hasPanel = [...document.querySelectorAll("button")].some(button => button.textContent.includes("リレーション可視化"));
      return !hasOutput && !hasPanel;
    }, null, { timeout: 15000 });
    await page.evaluate(text => window.kasugaiApi.applyInspector(text), kascText);
    await page.waitForFunction(() => {
      const layers = window.kasugaiApi?.listLayers?.() || [];
      const out = layers.find(layer => layer.title === "リレーション統合レイヤ");
      const fc = out ? window.kasugaiApi.getLayerGeoJson?.(out.id) : null;
      return (fc?.features?.length || 0) === 8
        && document.querySelectorAll("#rl-sites .rl-site").length >= 3;
    }, null, { timeout: 25000 });
    const lifecycle = await outputState(page);
    if (!lifecycle.output) failures.push("output was not restored after plugin reload");
    if (lifecycle.featureCount !== 8) failures.push(`lifecycle featureCount=${lifecycle.featureCount}`);

    return { engine, ok: failures.length === 0 && pageErrors.length === 0, failures, pageErrors, initial, filtered, recreated, lifecycle };
  } catch (error) {
    return { engine, ok: false, failures: [String(error.message || error)], pageErrors };
  } finally {
    await context.close().catch(() => {});
  }
}

const server = explicitBase ? null : await serveWeb();
const base = explicitBase || `http://127.0.0.1:${server.address().port}`;
const browser = await launchBrowser();
const results = [];
try {
  for (const engine of engines) {
    const result = await verifyEngine(browser, base, engine);
    results.push(result);
    if (result.ok) {
      console.log(`PASS ${engine} features=${result.initial.featureCount} roles=${result.initial.roles.join("/")} geometries=${result.initial.geometryTypes.join("/")}`);
    } else {
      console.log(`FAIL ${engine} ${[...result.failures, ...result.pageErrors].join(" | ")}`);
    }
  }
} finally {
  await browser.close().catch(() => {});
  if (server) await new Promise(resolve => server.close(resolve));
}
const outFile = path.join(os.tmpdir(), "kasugai-relational-layers-results.json");
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
console.log(`results: ${outFile}`);
process.exit(results.every(result => result.ok) ? 0 : 1);
