// deck.gl Tile3DLayer + @loaders.gl/i3s 実データ検証プローブ
//  実行: node web/verify/results/probe-deck-i3s.mjs
//  ArcGIS SceneServer(SanFrancisco_Bldgs)を loader=i3s で読み、
//  nodepages/ノードコンテンツ取得と I3S 初期化エラー有無を3エンジンで確認する。
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { inflateSync } from "node:zlib";
const { chromium } = await import(
  "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs");

const WEB = fileURLToPath(new URL("../..", import.meta.url));
const OUT = fileURLToPath(new URL("./", import.meta.url));
mkdirSync(OUT, { recursive: true });
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".geojson": "application/geo+json", ".qml": "application/xml",
  ".kasc": "text/plain", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml",
  ".txt": "text/plain", ".wasm": "application/wasm" };

// Playwright PNG screenshot を自前デコードし、meshcolor=red の描画有無を数える。
// 依存を増やさないため 8bit RGB/RGBA・非インタレース PNG のみ対応する（Playwright 出力）
function countRedPixelsPng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) return 0;
  let pos = 8, width = 0, height = 0, colorType = 0, bitDepth = 0, interlace = 0;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos); const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len); pos += 12 + len;
    if (type === "IHDR") {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
  }
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!width || !height || bitDepth !== 8 || !channels || interlace !== 0) return 0;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels, bpp = channels;
  const px = Buffer.alloc(width * height * channels);
  let rp = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rp++]; const row = raw.subarray(rp, rp + stride); rp += stride;
    const out = px.subarray(y * stride, (y + 1) * stride);
    const prev = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? out[x - bpp] : 0;
      const up = prev ? prev[x] : 0;
      const upLeft = prev && x >= bpp ? prev[x - bpp] : 0;
      let v = row[x];
      if (filter === 1) v += left;
      else if (filter === 2) v += up;
      else if (filter === 3) v += Math.floor((left + up) / 2);
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        v += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      out[x] = v & 255;
    }
  }
  let red = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    // UI（左パネル・右上ナビ）を除外し地図中央部だけ見る
    if ((x < 410 && y < 270) || (x > width - 110 && y < 290)) continue;
    const i = (y * width + x) * channels, r = px[i], g = px[i + 1], b = px[i + 2];
    if (r > 150 && g < 115 && b < 115 && r > g * 1.5 && r > b * 1.5) red++;
  }
  return red;
}

const srv = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  try {
    const q = p.endsWith("/") ? p + "index.html" : p;
    const fp = resolve(join(WEB, q));
    if (!fp.startsWith(WEB)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(fp);
    res.writeHead(200, { "content-type": MIME[extname(q)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const kascParam = encodeURIComponent(`${base}/verify/deck-i3s/i3s.kasc`);

const results = [];
const rec = (id, ok, detail) => { results.push({ id, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${id} :: ${detail}`); };

let browser;
try { browser = await chromium.launch({ channel: "chrome", headless: true }); }
catch { browser = await chromium.launch({ channel: "msedge", headless: true }); }

for (const eng of ["maplibre", "openlayers", "leaflet"]) {
  const page = await browser.newPage();
  const errors = [];
  const warnings = [];
  const net = { nodepages: 0, nodes: 0, sceneJson: 0 };
  page.on("pageerror", e => errors.push(String(e)));
  page.on("console", m => {
    if (m.type() === "error") errors.push(m.text());
    if (m.type() === "warning" || m.type() === "warn") warnings.push(m.text());
  });
  // nodepage/ノードコンテンツは worker 内 fetch になり main thread の
  // performance resource に載らないエンジンがあるため、Playwright response を数える
  page.on("response", r => {
    const u = r.url();
    if (u.includes("/nodepages/")) net.nodepages++;
    if (/\/nodes\/[^/?]+\//.test(u)) net.nodes++;
    if (u.includes("SceneServer/layers/0")) net.sceneJson++;
  });
  try {
    await page.goto(`${base}/${eng}/?kasc=${kascParam}`, { waitUntil: "domcontentloaded" });
    // I3S は nodepages 分割取得が本体。loader 初期化失敗時はここへ到達しない
    for (let i = 0; i < 120 && net.nodepages === 0; i++) await page.waitForTimeout(500);
    if (net.nodepages === 0) throw new Error("I3S nodepages が60秒以内に取得できませんでした");
    // ノードページだけでなく実ジオメトリ/テクスチャ要求も少し待つ
    for (let i = 0; i < 60 && net.nodes === 0; i++) await page.waitForTimeout(500);
    // タイル decode/draw を待ってから meshcolor=red の実描画を確認する。
    // OpenLayers は nodepages 到達後も refinement/decode が遅れることがあり、
    // 固定5秒では赤ピクセルがまだ 0 のことがあるため実画像で収束を待つ
    let shot = null;
    let redPixels = 0;
    for (let i = 0; i < 35; i++) {
      await page.waitForTimeout(1000);
      shot = await page.screenshot({ fullPage: false }).catch(() => null);
      redPixels = shot ? countRedPixelsPng(shot) : 0;
      if (redPixels >= 100) break;
    }
    const info = await page.evaluate(() => {
      const entries = performance.getEntriesByType("resource").map(e => e.name);
      const inst = window.kascDeckInst || window.kascDeckOverlay?._deck || window.kascDeckOverlay?.deck;
      const layers = inst?.props?.layers || [];
      const layer = layers.find(l => String(l?.id || "").startsWith("deck-"));
      return {
        deck: window.deck?.VERSION || "",
        layerCount: layers.length,
        hasLayer: !!layer,
        loaderName: layer?.props?.loader?.name || layer?.props?.loader?.id || "",
        visible: layer?.props?.visible,
        nodepages: entries.filter(u => u.includes("/nodepages/")).length,
        nodes: entries.filter(u => /\/nodes\/[^/?]+\//.test(u)).length,
        sceneJson: entries.filter(u => u.includes("SceneServer/layers/0")).length,
      };
    });
    info.nodepages = net.nodepages;
    info.nodes = net.nodes;
    info.sceneJson = net.sceneJson;
    if (shot) await writeFile(join(OUT, `i3s-${eng}.png`), shot).catch(() => {});
    const i3sErrors = errors.filter(e => /I3S|nodepages|yf\.load|load is not a function/i.test(e));
    rec(`${eng}.i3s`, info.deck === "9.4.2" && info.hasLayer && info.nodepages > 0 && info.nodes > 0
      && redPixels >= 100 && i3sErrors.length === 0,
      `deck=${info.deck} layer=${info.hasLayer}/${info.layerCount} loader=${info.loaderName} nodepages=${info.nodepages} nodes=${info.nodes} redPx=${redPixels} errors=${i3sErrors[0] || "なし"}`);
  } catch (e) {
    await page.screenshot({ path: join(OUT, `i3s-${eng}-fail.png`), fullPage: false }).catch(() => {});
    rec(`${eng}.i3s`, false, `${String(e).slice(0, 160)} errors=${errors.find(x => /I3S|yf\.load|load is not/i.test(x)) || errors[0] || "なし"}`);
  }
  await page.close();
}

const pass = results.filter(r => r.ok).length;
console.log(`\n${pass}/${results.length} PASS`);
await browser.close();
srv.close();
process.exit(pass === results.length ? 0 : 1);
