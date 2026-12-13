// engine-pmtiles 監査 Phase E: PMTiles v3 実機検証
// 使い方: node web/verify/results/probe-pmtiles-spec.mjs  (開発サーバ :8510 起動中)
// 検証内容: Range 応答 / header+metadata / gzip・none・brotli・zstd /
//   vector(MVT) / raster(PNG) / pmtiles:// / 属性クリック / 実描画スクリーンショット
import { chromium } from "file:///C:/devin/qgis_live_harness/node_modules/playwright/index.mjs";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import zlib from "node:zlib";

const BASE = process.env.CANVAS_BASE || "http://127.0.0.1:8510";
const KASC_URL = `${BASE}/verify/pmtiles-spec/pmtiles-spec.kasc`;
const KASC = encodeURIComponent(KASC_URL);
const OUT = new URL("./pmtiles-spec/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
mkdirSync(OUT, { recursive: true });

const result = {
  base: BASE,
  kasc: KASC_URL,
  startedAt: new Date().toISOString(),
  checks: {},
  engines: {},
  errors: [],
};

function fail(area, message) {
  result.errors.push(`${area}: ${message}`);
}

// Chrome スクリーンショット PNG(8bit RGB/RGBA, non-interlace)を簡易デコードし、
// 地図領域が空白でないことを数値化する。UI パネルを避け右中央を見る。
function pngMetric(file, x0 = 420, y0 = 40, x1 = 880, y1 = 600) {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) !== 0x89504e47) return { error: "not png" };
  let pos = 8, w = 0, h = 0, bd = 0, ct = 0, inter = 0;
  const chunks = [];
  while (pos < b.length) {
    const len = b.readUInt32BE(pos);
    const type = b.toString("ascii", pos + 4, pos + 8);
    const dat = b.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === "IHDR") {
      w = dat.readUInt32BE(0); h = dat.readUInt32BE(4);
      bd = dat[8]; ct = dat[9]; inter = dat[12];
    } else if (type === "IDAT") chunks.push(dat);
    else if (type === "IEND") break;
  }
  if (bd !== 8 || inter !== 0 || ![2, 6].includes(ct)) return { error: `unsupported png ${bd}/${ct}/${inter}`, w, h };
  const bpp = ct === 6 ? 4 : 3;
  const stride = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(chunks));
  const out = Buffer.alloc(h * stride);
  let rp = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[rp++];
    const row = raw.subarray(rp, rp + stride); rp += stride;
    const prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const v = row[x];
      const a = x >= bpp ? cur[x - bpp] : 0;
      const bb = prev ? prev[x] : 0;
      const c = x >= bpp && prev ? prev[x - bpp] : 0;
      let r = v;
      if (filter === 1) r = v + a;
      else if (filter === 2) r = v + bb;
      else if (filter === 3) r = v + ((a + bb) >> 1);
      else if (filter === 4) {
        const p = a + bb - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - bb), pc = Math.abs(p - c);
        r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? bb : c);
      }
      cur[x] = r & 255;
    }
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
  let n = 0, color = 0, nonwhite = 0, sum = 0, sum2 = 0;
  const uniq = new Set();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * stride + x * bpp;
    const r = out[i], g = out[i + 1], bl = out[i + 2];
    n++;
    const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
    if (mx - mn > 25) color++;
    if (!(r > 240 && g > 240 && bl > 240)) nonwhite++;
    const lum = (r + g + bl) / 3;
    sum += lum; sum2 += lum * lum;
    if (uniq.size < 5000) uniq.add(`${r >> 4},${g >> 4},${bl >> 4}`);
  }
  const mean = sum / n;
  return { w, h, colorRatio: color / n, nonwhiteRatio: nonwhite / n, mean, variance: sum2 / n - mean * mean, uniq: uniq.size };
}

// ---- サーバの HTTP Range 応答(開発サーバ自身の検証) ----
try {
  const res = await fetch(`${BASE}/verify/pmtiles-spec/canvas_data/vector-gzip.pmtiles`, {
    headers: { Range: "bytes=0-126" },
  });
  const buf = await res.arrayBuffer();
  result.checks.rangeServer = {
    ok: res.status === 206 && buf.byteLength === 127,
    status: res.status,
    bytes: buf.byteLength,
    contentRange: res.headers.get("content-range"),
    acceptRanges: res.headers.get("accept-ranges"),
  };
} catch (e) {
  result.checks.rangeServer = { ok: false, error: String(e) };
}

let browser;
try { browser = await chromium.launch({ channel: "chrome", headless: true }); }
catch {
  try { browser = await chromium.launch({ channel: "msedge", headless: true }); }
  catch { browser = await chromium.launch({ headless: true }); }
}

// ---- shared/mvt.js の読み出し面を直接検証(header/metadata/decompress/tile bytes) ----
{
  const page = await browser.newPage();
  await page.goto(`${BASE}/maplibre/`, { waitUntil: "domcontentloaded", timeout: 60000 });
  result.checks.archiveApi = await page.evaluate(async (base) => {
    const m = await import("/shared/mvt.js");
    const out = {};
    for (const name of ["vector-gzip", "raster-none", "raster-brotli", "raster-zstd", "raster-jpeg", "raster-webp", "raster-avif"]) {
      try {
        const info = await m.readPmtilesArchive(`${base}/verify/pmtiles-spec/canvas_data/${name}.pmtiles`);
        const z = info.header.minZoom;
        const xy = name.startsWith("vector") ? [14545, 6455] : [14545, 6455];
        const tile = await info.archive.getZxy(z, xy[0], xy[1]);
        out[name] = {
          ok: !!tile?.data?.byteLength,
          kind: info.kind,
          tileType: info.header.tileType,
          internalCompression: info.header.internalCompression,
          tileCompression: info.header.tileCompression,
          minZoom: info.header.minZoom,
          maxZoom: info.header.maxZoom,
          bounds: info.bounds,
          vectorLayers: info.vectorLayers.length,
          attribution: info.attribution,
          tileBytes: tile?.data?.byteLength || 0,
        };
      } catch (e) {
        out[name] = { ok: false, error: String(e?.message || e) };
      }
    }
    return out;
  }, BASE);
  await page.close();
}

function watchPage(page, engine) {
  const state = { consoleErrors: [], pageErrors: [], requests: [] };
  page.on("console", m => {
    if (m.type() !== "error") return;
    const text = m.text();
    // ローカル API 未使用時の接続拒否・プロジェクト補助ファイル 404 は監査対象外
    if (/ERR_CONNECTION_REFUSED|project\.json|favicon|status of \(404|status of \(403/.test(text)) return;
    state.consoleErrors.push(text.slice(0, 300));
  });
  page.on("pageerror", e => state.pageErrors.push(String(e?.stack || e).slice(0, 500)));
  page.on("request", r => {
    const u = r.url();
    if (!/\.pmtiles($|[?#])/.test(u)) return;
    state.requests.push({ url: u.split("/").pop(), range: r.headers().range || null });
  });
  return state;
}

async function openEngine(engine) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const watch = watchPage(page, engine);
  await page.goto(`${BASE}/${engine}/?kasc=${KASC}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => window.kasugaiApi && (window.kascMap || window._viewer), { timeout: 90000 });
  await page.waitForFunction(() => (window.kasugaiApi.listLayers?.() || []).length >= 5, { timeout: 90000 });
  await page.waitForTimeout(engine === "cesium" ? 2500 : 1200);
  return { page, watch };
}

async function setOnly(page, name) {
  await page.evaluate((name) => {
    for (const l of window.kasugaiApi.listLayers()) {
      if ((l.title || "") !== name && l.visible) window.kasugaiApi.setLayerVisible(l.title, false);
    }
    window.kasugaiApi.setLayerVisible(name, true);
  }, name);
}

async function shot(page, engine, layer) {
  const file = `${OUT}${engine}-${layer}.png`;
  await page.screenshot({ path: file });
  return { file, metric: pngMetric(file) };
}

async function engineState(page, engine, layer) {
  return await page.evaluate(([engine, layer]) => {
    const out = { layer, unsupported: document.querySelector("#unsupported")?.textContent || "" };
    const rec = window.kasugaiApi.listLayers().find(l => l.title === layer);
    out.record = rec || null;
    if (engine === "maplibre") {
      const map = window.kascMap;
      const style = map.getStyle();
      const lids = style.layers.filter(l => l.source === rec?.id).map(l => l.id);
      const rt = rec?.id ? map.getSource(rec.id) : null;
      out.maplibre = {
        zoom: map.getZoom(),
        source: style.sources[rec?.id] || null,
        runtime: rt ? { minzoom: rt.minzoom, maxzoom: rt.maxzoom, bounds: rt.bounds || null, attribution: rt.attribution || "" } : null,
        layerCount: lids.length,
        vectorFeatures: lids.length && style.layers.some(l => l.source === rec?.id && l.type !== "raster")
          ? map.queryRenderedFeatures(undefined, { layers: lids.filter(id => map.getLayer(id)?.type !== "raster") }).length : 0,
        sourceLayers: lids.length && style.layers.some(l => l.source === rec?.id && l.type !== "raster")
          ? [...new Set(map.queryRenderedFeatures(undefined, { layers: lids.filter(id => map.getLayer(id)?.type !== "raster") }).map(f => f.sourceLayer))] : [],
      };
    } else if (engine === "openlayers") {
      const layers = window.kascMap.getLayers().getArray();
      out.openlayers = {
        vectorTileLayers: layers.filter(l => l.constructor?.name === "VectorTileLayer").map(l => ({ visible: l.getVisible() })),
        rasterTileLayers: layers.filter(l => l.constructor?.name === "TileLayer" && l.getSource?.()?.constructor?.name === "XYZ").map(l => ({ visible: l.getVisible(), opacity: l.getOpacity() })),
      };
      let hits = 0;
      for (let x = 410; x <= 890; x += 80) for (let y = 80; y <= 600; y += 80) {
        window.kascMap.forEachFeatureAtPixel([x, y], () => { hits++; }, { hitTolerance: 4 });
      }
      out.openlayers.hitCount = hits;
    } else if (engine === "leaflet") {
      let vg = null;
      window.kascMap.eachLayer(l => { if (window.L?.VectorGrid && l instanceof L.VectorGrid) vg = l; });
      const paths = [...document.querySelectorAll("#map svg path")];
      out.leaflet = {
        vectorGrid: !!vg,
        paths: paths.length,
        interactivePaths: paths.filter(p => (p.getAttribute("class") || "").includes("leaflet-interactive")).length,
        rasterImages: [...document.querySelectorAll("#map img")].filter(img => img.src.startsWith("blob:") && img.naturalWidth > 0).length,
        attribution: document.querySelector("#map-attribution,.leaflet-control-attribution")?.textContent || "",
      };
    } else if (engine === "cesium") {
      const viewer = window._viewer;
      const arr = [];
      for (let i = 0; i < viewer.imageryLayers.length; i++) {
        const il = viewer.imageryLayers.get(i);
        arr.push({
          show: il.show,
          alpha: il.alpha,
          min: il.imageryProvider?.minimumLevel,
          max: il.imageryProvider?.maximumLevel,
          credit: il.imageryProvider?.credit?.html || "",
        });
      }
      out.cesium = { imagery: arr, mvtStats: window.__mvtStats || null };
    }
    return out;
  }, [engine, layer]);
}

async function clickAttributeCheck(page, engine) {
  const readAttr = async () => await page.evaluate(() => document.querySelector("#attr-content")?.textContent || "");
  const points = [[500, 350], [600, 350], [500, 450], [650, 450], [700, 300], [550, 250], [800, 400]];
  for (const [x, y] of points) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(engine === "openlayers" ? 1100 : 700);
    const text = await readAttr();
    if (/pm-vector|vt_code|AdmArea|RdCL|WA/.test(text)) return { ok: true, method: "mouse", x, y, text: text.slice(0, 220) };
  }
  if (engine === "leaflet") {
    // vectorgrid は SVG path 上の実ヒットテストを使う。座標クリックが太さ0の線や
    // タイル境界に当たらない場合があるため、実 DOM path へのバブリング click も確認する
    const ret = await page.evaluate(async () => {
      let vg = null;
      window.kascMap.eachLayer(l => { if (window.L?.VectorGrid && l instanceof L.VectorGrid) vg = l; });
      let path = null;
      for (const t of Object.values(vg?._tiles || {})) {
        path = t.el?.querySelector?.("path.leaflet-interactive") || path;
        if (path) break;
      }
      if (!path) return { ok: false, reason: "no interactive path" };
      const r = path.getBoundingClientRect();
      path.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, view: window }));
      await new Promise(r2 => setTimeout(r2, 700));
      return { ok: false, dom: true, text: document.querySelector("#attr-content")?.textContent || "" };
    });
    if (/pm-vector|vt_code|AdmArea|RdCL|WA/.test(ret.text)) return { ok: true, method: "dom", text: ret.text.slice(0, 220) };
  }
  return { ok: false, text: (await readAttr()).slice(0, 160) };
}

const ENGINES = ["maplibre", "openlayers", "leaflet", "cesium"];
const RASTERS = ["pm-raster-none", "pm-raster-brotli", "pm-raster-zstd", "pm-raster-jpeg", "pm-raster-webp", "pm-raster-avif"];
for (const engine of ENGINES) {
  const er = result.engines[engine] = { layers: {}, screenshots: {} };
  let page;
  try {
    ({ page, watch: er.watch } = await openEngine(engine));
    er.initialUnsupported = await page.evaluate(() => document.querySelector("#unsupported")?.textContent || "");

    // vector-gzip(MVT, gzip): 実描画と属性クリック
    let before = er.watch.requests.length;
    await setOnly(page, "pm-vector");
    await page.waitForTimeout(engine === "cesium" ? 5000 : 3800);
    let st = await engineState(page, engine, "pm-vector");
    const sv = await shot(page, engine, "pm-vector");
    er.screenshots["pm-vector"] = sv.file.split("/").pop();
    er.layers["pm-vector"] = {
      state: st,
      metric: sv.metric,
      rangeRequestsAfterEnable: er.watch.requests.slice(before).filter(r => r.range).length,
      rendered: sv.metric.nonwhiteRatio > 0.5 && sv.metric.colorRatio > 0.3,
    };
    er.layers["pm-vector"].attributeClick = engine === "cesium"
      ? { ok: null, reason: "Cesium は MVT を Imagery へラスタライズするため属性ピック対象外" }
      : await clickAttributeCheck(page, engine);

    // pmtiles:// スキーム + layers=WA + 色指定。描画できればスキーム剥がし/再構成が通っている。
    // WA は画面一部だけなのでピクセル占有率ではなく、エンジン内部の描画証拠を優先する
    before = er.watch.requests.length;
    const cesiumFeaturesBefore = engine === "cesium" ? await page.evaluate(() => window.__mvtStats?.features || 0) : 0;
    await setOnly(page, "pm-vector-scheme");
    await page.waitForTimeout(3000);
    st = await engineState(page, engine, "pm-vector-scheme");
    const ss = await shot(page, engine, "pm-vector-scheme");
    er.screenshots["pm-vector-scheme"] = ss.file.split("/").pop();
    const schemeEvidence = engine === "maplibre" ? (st.maplibre?.vectorFeatures || 0) > 0
      : engine === "openlayers" ? (st.openlayers?.hitCount || 0) > 0
      : engine === "leaflet" ? (st.leaflet?.paths || 0) > 0
      : ((st.cesium?.mvtStats?.features || 0) > cesiumFeaturesBefore);
    er.layers["pm-vector-scheme"] = {
      state: st,
      metric: ss.metric,
      rangeRequestsAfterEnable: er.watch.requests.slice(before).filter(r => r.range).length,
      rendered: schemeEvidence && ss.metric.colorRatio > 0.01,
    };
    if (engine === "maplibre") {
      er.layers["pm-vector-scheme"].onlyWA = (st.maplibre?.sourceLayers || []).every(n => n === "WA") && st.maplibre.sourceLayers.includes("WA");
    }

    // raster tileType=2 PNG(compression none/brotli/zstd) + 3 JPEG + 4 WebP + 5 AVIF
    for (const layer of RASTERS) {
      before = er.watch.requests.length;
      await setOnly(page, layer);
      await page.waitForTimeout(engine === "cesium" ? 4300 : 3000);
      st = await engineState(page, engine, layer);
      const sp = await shot(page, engine, layer);
      er.screenshots[layer] = sp.file.split("/").pop();
      er.layers[layer] = {
        state: st,
        metric: sp.metric,
        rangeRequestsAfterEnable: er.watch.requests.slice(before).filter(r => r.range).length,
        rendered: sp.metric.nonwhiteRatio > 0.5 && sp.metric.colorRatio > 0.4,
      };
    }
    await page.close();
  } catch (e) {
    er.fatal = String(e?.stack || e);
    fail(engine, String(e?.message || e));
    try { await page?.close(); } catch {}
  }
}

// Navara/GSI Maps は pmtiles 未対応エンジン。クラッシュせず未対応表示へ
// 落ちることだけを確認する(実装対象外のため描画判定はしない)
result.unsupportedEngines = {};
for (const engine of ["gsimaps", "navara"]) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const watch = watchPage(page, engine);
  try {
    await page.goto(`${BASE}/${engine}/?kasc=${KASC}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForFunction(() => window.kasugaiApi, { timeout: 90000 });
    await page.waitForTimeout(2500);
    const st = await page.evaluate(() => ({
      layers: window.kasugaiApi.listLayers?.().map(l => ({ title: l.title, type: l.type, visible: l.visible })) || [],
      unsupported: document.querySelector("#unsupported")?.textContent || "",
    }));
    const file = `${OUT}${engine}-unsupported.png`;
    await page.screenshot({ path: file });
    result.unsupportedEngines[engine] = {
      ...st,
      screenshot: file.split("/").pop(),
      pageErrors: watch.pageErrors,
      consoleErrors: watch.consoleErrors,
      ok: st.layers.some(l => l.type === "pmtiles") && /pmtiles/.test(st.unsupported) && !watch.pageErrors.length,
    };
  } catch (e) {
    result.unsupportedEngines[engine] = { ok: false, fatal: String(e?.message || e), pageErrors: watch.pageErrors };
  }
  try { await page.close(); } catch {}
}

// 集約判定(実装監査用。個別詳細は engines 配下)
const archiveOk = Object.values(result.checks.archiveApi || {}).every(v => v.ok);
result.summary = {
  rangeServer: !!result.checks.rangeServer?.ok,
  archiveApi: archiveOk,
  vectorRendered: Object.fromEntries(ENGINES.map(e => [e, !!result.engines[e]?.layers?.["pm-vector"]?.rendered])),
  schemeRendered: Object.fromEntries(ENGINES.map(e => [e, !!result.engines[e]?.layers?.["pm-vector-scheme"]?.rendered])),
  rasterRendered: Object.fromEntries(ENGINES.map(e => [e, Object.fromEntries(RASTERS.map(r => [r, !!result.engines[e]?.layers?.[r]?.rendered]))])),
  attributeClick: Object.fromEntries(ENGINES.slice(0, 3).map(e => [e, !!result.engines[e]?.layers?.["pm-vector"]?.attributeClick?.ok])),
  unsupportedNotice: Object.fromEntries(Object.entries(result.unsupportedEngines || {}).map(([e, v]) => [e, !!v.ok])),
  pageErrors: Object.fromEntries(ENGINES.map(e => [e, result.engines[e]?.watch?.pageErrors || []])),
  consoleErrors: Object.fromEntries(ENGINES.map(e => [e, result.engines[e]?.watch?.consoleErrors || []])),
};
result.finishedAt = new Date().toISOString();
writeFileSync(`${OUT}pmtiles-spec-result.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result.summary, null, 2));
if (result.errors.length) console.error("errors:", result.errors.join(" / "));
// Cesium WebGL コンテキストを持つ page がある環境で browser.close() が完了しない
// ことがあるため、結果ファイル出力後は短い猶予でプロセスを終了する
await Promise.race([
  browser.close().catch(() => {}),
  new Promise(resolve => setTimeout(resolve, 2500)),
]);
process.exit(result.errors.length ? 1 : 0);
