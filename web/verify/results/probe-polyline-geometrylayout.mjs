// polyline: geometryLayout= 回帰プローブ
// .kasc パーサーは opts キーを小文字化するため、loadPolyline が
// geometrylayout も読むことを実データ decode で確認する。
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = await import("file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs");

const WEB = fileURLToPath(new URL("../..", import.meta.url));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };
const srv = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path === "/probe.html") {
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<!doctype html><meta charset=utf-8><title>polyline probe</title>");
    return;
  }
  try {
    const fp = resolve(join(WEB, path.endsWith("/") ? path + "index.html" : path));
    if (!fp.startsWith(WEB)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(fp);
    res.writeHead(200, { "content-type": MIME[extname(fp)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;

function encodeSigned(num) {
  let out = "";
  num = num < 0 ? ~(num << 1) : num << 1;
  while (num >= 0x20) {
    out += String.fromCharCode((0x20 | (num & 0x1f)) + 63);
    num >>= 5;
  }
  return out + String.fromCharCode(num + 63);
}
function encodeXyz(points) {
  const prev = [0, 0, 0];
  let out = "";
  for (const point of points) {
    for (let dim = 0; dim < 3; dim++) {
      const value = Math.round(point[dim] * 1e5);
      out += encodeSigned(value - prev[dim]);
      prev[dim] = value;
    }
  }
  return out;
}
const encoded = encodeXyz([[139.77, 35.688, 100], [139.78, 35.69, 200]]);

let browser;
try { browser = await chromium.launch({ channel: "chrome", headless: true }); }
catch { browser = await chromium.launch({ channel: "msedge", headless: true }); }
const page = await browser.newPage();
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
await page.goto(`${base}/probe.html`, { waitUntil: "domcontentloaded" });
const result = await page.evaluate(async encodedText => {
  const loader = await import("./shared/vector-load.js");
  const kasc = await import("./shared/kasc.js");
  const dataUrl = `data:text/plain,${encodeURIComponent(encodedText)}`;
  const read = async opts => {
    const loaded = await loader.loadVectorItem({ type: "polyline", title: "probe", url: dataUrl, opts }, "./");
    return loaded.geojson.features[0]?.geometry?.coordinates || [];
  };
  const lower = await read({ geometrylayout: "XYZ" });
  const camel = await read({ geometryLayout: "XYZ" });
  const parsed = kasc.parseKasc("polyline:probe|canvas_data/line.polyline|geometryLayout=XYZ");
  const parsedLayer = parsed.layers?.[0] || parsed.items?.[0] || null;
  return { lower, camel, parsedOpts: parsedLayer?.opts || null, parsedKeys: Object.keys(parsedLayer?.opts || {}) };
}, encoded);
await browser.close();
srv.close();

const coords = result.lower;
const zValues = coords.map(c => c[2]).filter(Number.isFinite);
const pass = errors.length === 0
  && coords.length === 2
  && coords.every(c => c.length === 3)
  && zValues.length === 2
  && Math.abs(zValues[0] - 100) < 0.01
  && Math.abs(zValues[1] - 200) < 0.01
  && result.camel.every(c => c.length === 3)
  && result.parsedOpts?.geometrylayout === "XYZ"
  && !result.parsedKeys.includes("geometryLayout");
console.log(pass ? "PASS" : "FAIL", "polyline.geometrylayout", JSON.stringify({ coords, camel: result.camel, parsedOpts: result.parsedOpts, errors }));
process.exit(pass ? 0 : 1);
