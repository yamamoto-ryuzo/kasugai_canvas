// Canvas 本体 MCP 経由の QGIS Live 連携 E2E。
// 使い方: node qgis-external-mcp.mjs [canvas-mcp-url]
// 既定は開発サーバー http://127.0.0.1:8520/mcp/default。
// 事前に geo_custom プロファイルの QGIS Live Driver が稼働していること。
import { chromium } from "playwright-core";

const mcpUrl = process.argv[2] || process.env.CANVAS_MCP_URL || "http://127.0.0.1:8520/mcp/default";
const canvasBase = new URL(mcpUrl).origin;
const project = decodeURIComponent(new URL(mcpUrl).pathname.split("/").filter(Boolean).pop() || "default");
const tempLayerTitle = "QGIS取得データ検証";
const results = [];
const failures = [];

function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(`${name}: ${detail}`);
}

function parseRpcPayload(text) {
  try { return JSON.parse(text); } catch {}
  const data = String(text).split(/\r?\n/)
    .filter(line => line.startsWith("data:"))
    .map(line => line.slice(5).trim())
    .join("");
  if (!data) throw new Error(`MCP応答を解釈できません: ${text.slice(0, 160)}`);
  return JSON.parse(data);
}

function createMcp(url) {
  let nextId = 0;
  let sessionId = null;
  return async function rpc(method, params = {}) {
    const headers = {
      "Accept": "application/json, text/event-stream",
      "Content-Type": "application/json",
    };
    if (sessionId) {
      headers["Mcp-Session-Id"] = sessionId;
      headers["MCP-Protocol-Version"] = "2025-06-18";
    }
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: ++nextId, method, params }),
    });
    if (method === "initialize") {
      sessionId = response.headers.get("mcp-session-id") || sessionId;
    }
    const payload = parseRpcPayload(await response.text());
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${JSON.stringify(payload).slice(0, 300)}`);
    if (payload.error) throw new Error(`${payload.error.message || JSON.stringify(payload.error)}`);
    return payload.result || {};
  };
}

function contentText(result) {
  return (result?.content || [])
    .filter(part => part?.type === "text" && typeof part.text === "string")
    .map(part => part.text)
    .join("\n");
}

// Canvas action/result 経路は executeChatTool の戻り値を JSON 文字列として返す。
// QGIS MCP の呼び出し結果はさらに text を持つ入れ子なので2段で取り出す。
function unwrapCanvasTool(result) {
  const text = contentText(result);
  if (!text) return {};
  try { return JSON.parse(text); } catch { return { ok: true, text }; }
}

function unwrapQgisText(result) {
  const outer = unwrapCanvasTool(result);
  if (outer.ok === false) throw new Error(outer.message || outer.error || contentText(result) || "Canvas tool failed");
  return typeof outer.text === "string" ? outer.text : contentText(result);
}

async function launchBrowser() {
  for (const channel of ["chrome", "msedge"]) {
    try { return await chromium.launch({ channel, headless: true }); } catch {}
  }
  return chromium.launch({ headless: true });
}

const qgisVectorExportCode = String.raw`import json
from qgis.core import QgsVectorLayer, QgsCoordinateReferenceSystem, QgsCoordinateTransform, QgsGeometry
_layers = [l for l in QgsProject.instance().mapLayers().values() if isinstance(l, QgsVectorLayer) and l.featureCount() > 0]
if not _layers:
    raise RuntimeError("vector layer not found")
_lyr = _layers[0]
_wgs = QgsCoordinateReferenceSystem("EPSG:4326")
_tr = None
if _lyr.crs().isValid() and _lyr.crs() != _wgs:
    _tr = QgsCoordinateTransform(_lyr.crs(), _wgs, QgsProject.instance())
_fields = [f.name() for f in _lyr.fields()]
_features = []
for _f in _lyr.getFeatures():
    if len(_features) >= 200:
        break
    _props = {}
    for _i, _name in enumerate(_fields):
        _v = _f.attributes()[_i] if _i < len(_f.attributes()) else None
        _props[_name] = _v if _v is None or isinstance(_v, (str, int, float, bool)) else str(_v)
    _props["_qgis_layer"] = _lyr.name()
    _props["marker-color"] = "#ff6600"
    _g0 = _f.geometry()
    if _g0 is not None and not _g0.isNull():
        _g = QgsGeometry(_g0)
        if _tr is not None:
            _g.transform(_tr)
        _geom = json.loads(_g.asJson())
    else:
        _geom = None
    _features.append({"type": "Feature", "geometry": _geom, "properties": _props})
result = json.dumps({"type": "FeatureCollection", "features": _features}, ensure_ascii=False)`;

async function main() {
  const rpc = createMcp(mcpUrl);
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "qgis-external-mcp-e2e", version: "1.0" },
  });
  record("canvas MCP initialize", true, mcpUrl);

  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  // この検証は QGIS 内コード実行(qgis_pyeval)まで確認する。書き込み公開は
  // 使い捨てブラウザコンテキストだけで有効化し、確認ダイアログはテスト側で承認する。
  await context.addInitScript(() => {
    try { localStorage.setItem("mcpAllowWrite", "1"); } catch {}
  });
  const page = await context.newPage();
  page.on("dialog", dialog => void dialog.accept());
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(String(error.message || error)));

  let tempLayerAdded = false;
  try {
    await page.goto(`${canvasBase}/cesium/?project=${encodeURIComponent(project)}`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForFunction(() => typeof window.kasugaiApi?.listLayers === "function", null, { timeout: 30000 });
    record("canvas browser opened", true, `${canvasBase}/cesium/?project=${project}`);

    let tools = [];
    for (let i = 0; i < 45; i++) {
      tools = (await rpc("tools/list", {})).tools || [];
      if (tools.some(tool => tool.name === "qgis-live__qgis_pyeval")) break;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    const names = tools.map(tool => tool.name);
    record("browser MCP tools registered", tools.length > 0, `tools=${tools.length}`);
    record("QGIS tools exposed", names.includes("qgis-live__qgis_status") && names.includes("qgis-live__qgis_pyeval"), names.filter(name => name.startsWith("qgis-live__")).join(",") || "none");

    const statusResult = await rpc("tools/call", { name: "qgis-live__qgis_status", arguments: {} });
    const statusText = unwrapQgisText(statusResult);
    const status = JSON.parse(statusText);
    record("qgis_status via Canvas MCP", status.ready === true, `pid=${status.pid} plugins=${Object.keys(status.plugins || {}).length}`);

    const profileResult = await rpc("tools/call", {
      name: "qgis-live__qgis_pyeval",
      arguments: { code: "QgsApplication.qgisSettingsDirPath()" },
    });
    const profile = unwrapQgisText(profileResult).replace(/\\/g, "/");
    record("geo_custom profile confirmed", profile.includes("/profiles/geo_custom/"), profile);

    const exportResult = await rpc("tools/call", {
      name: "qgis-live__qgis_pyeval",
      arguments: { code: qgisVectorExportCode },
    });
    const fc = JSON.parse(unwrapQgisText(exportResult));
    const featureCount = fc?.features?.length || 0;
    const sourceLayer = fc?.features?.[0]?.properties?._qgis_layer || "";
    record("QGIS vector data acquired", fc?.type === "FeatureCollection" && featureCount > 0, `layer=${sourceLayer} features=${featureCount}`);

    const addResult = await rpc("tools/call", {
      name: "addDataLayer",
      arguments: { title: tempLayerTitle, geojson: fc },
    });
    const added = unwrapCanvasTool(addResult);
    tempLayerAdded = added.ok === true;
    record("acquired data rendered in Canvas", tempLayerAdded, `id=${added.id || "?"}`);

    const layersResult = await rpc("tools/call", { name: "listLayers", arguments: {} });
    const layerOuter = unwrapCanvasTool(layersResult);
    const layerItems = Array.isArray(layerOuter.layers) ? layerOuter.layers : Array.isArray(layerOuter.items) ? layerOuter.items : [];
    const found = layerItems.some(layer => layer.title === tempLayerTitle || layer.name === tempLayerTitle);
    record("rendered layer visible in layer list", found, `layers=${layerItems.length}`);

    const removeResult = await rpc("tools/call", { name: "removeDataLayer", arguments: { name: tempLayerTitle } });
    const removed = unwrapCanvasTool(removeResult);
    tempLayerAdded = !(removed.ok === true);
    record("temporary verification layer removed", removed.ok === true, removed.message || "removed");
  } finally {
    if (tempLayerAdded) {
      try { await rpc("tools/call", { name: "removeDataLayer", arguments: { name: tempLayerTitle } }); } catch {}
    }
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  if (pageErrors.length) record("browser page errors", false, pageErrors.slice(0, 3).join(" / "));
  else record("browser page errors", true, "none");

  const summary = { ok: failures.length === 0, results, failures };
  console.log(`RESULT ${JSON.stringify(summary)}`);
  if (failures.length) process.exitCode = 1;
}

main().catch(error => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
