// FlatGeobuf attribute index sidecar(.fgx) 経路の検証プローブ
//  実行: node web/verify/results/probe-fgb-sidecar.mjs
//  カバレッジ:
//   A) where= → flatgeobuf where object 写像(数値 range/eq・BETWEEN・LIKE contains・Bool・安全でない式の除外)
//   B) 公開 sidecar 実データ(Overture buildings)で .fgx Range 読み・height>204 の属性一致
//   C) sidecar 不在のローカル FGB で全件フォールバック・fgx=off で探査抑制
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildFlatGeobufSidecarWhere, likeLiteralSegments } from "../../shared/fgb-sidecar.js";
const { chromium } = await import(
  "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs");

const WEB = fileURLToPath(new URL("../..", import.meta.url));
const results = [];
const rec = (id, ok, detail) => { results.push({ id, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${id} :: ${detail}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ============ A) where= 写像 ============
const cols = [
  { name: "height", type: "Double" }, { name: "num", type: "Int" },
  { name: "class", type: "String" }, { name: "name", type: "String" },
  { name: "flag", type: "Bool" },
];
const wh = q => buildFlatGeobufSidecarWhere(q, cols)?.where ?? null;
rec("A.numeric.range", same(wh("height >= 100"), { height: { gte: 100 } }),
  `height>=100 → ${JSON.stringify(wh("height >= 100"))}`);
rec("A.numeric.between", same(wh("num BETWEEN 10 AND 20"), { num: { gte: 10, lte: 20 } }),
  `BETWEEN → ${JSON.stringify(wh("num BETWEEN 10 AND 20"))}`);
rec("A.numeric.and.merge", same(wh("num > 3 AND num < 9"), { num: { gt: 3, lt: 9 } }),
  `range merge → ${JSON.stringify(wh("num > 3 AND num < 9"))}`);
rec("A.string.eq.skip", wh("class = 'commercial'") === null,
  "OGR=大小無視の文字列 eq は sidecar exact eq へ写像しない");
rec("A.like.contains", same(wh("name ILIKE '%slot%'"), { name: { contains: "slot" } }),
  `ILIKE → ${JSON.stringify(wh("name ILIKE '%slot%'"))}`);
rec("A.like.case", same(wh("name LIKE 'abc%'"), { name: { contains: "abc", caseSensitive: true } }),
  `LIKE prefix → ${JSON.stringify(wh("name LIKE 'abc%'"))}`);
rec("A.and.partial", same(wh("height > 204 AND class = 'commercial'"), { height: { gt: 204 } }),
  "AND の安全な数値条件だけを事前利用");
rec("A.or.skip", wh("height > 204 OR num = 1") === null,
  "OR 単独は必要条件を作らない");
rec("A.or.and.partial", same(wh("(height > 10 OR height < 5) AND num = 7"), { num: { eq: 7 } }),
  "OR 枝は落とし AND 兄弟のみ利用");
rec("A.bool", same(wh("flag = 1"), { flag: { eq: true } }),
  `Bool → ${JSON.stringify(wh("flag = 1"))}`);
rec("A.pseudo.skip", wh("FID = 3") === null, "疑似フィールドは実列へ写像しない");
rec("A.like.segments", same(likeLiteralSegments("ab%cd_ef", null), ["ab", "cd", "ef"]),
  `LIKE literal segments=${JSON.stringify(likeLiteralSegments("ab%cd_ef", null))}`);

// ============ B/C) ブラウザ実読み ============
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".geojson": "application/geo+json", ".kasc": "text/plain",
  ".fgb": "application/octet-stream", ".css": "text/css" };
const reqLog = [];
const proxyLog = [];
const srv = createServer(async (req, res) => {
  if (req.method === "PUT") { res.writeHead(200); res.end(); return; }
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const q0 = p.endsWith("/") ? p + "index.html" : p;
  reqLog.push({ path: q0, range: req.headers.range || null });
  try {
    if (q0 === "/api/capabilities") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ tier: "app", features: ["fetchRange"] }));
      return;
    }
    if (q0 === "/api/fetch") {
      const target = new URL(req.url, "http://x").searchParams.get("url") || "";
      proxyLog.push({ target, range: req.headers.range || null });
      if (target.endsWith(".fgx")) { res.writeHead(404); res.end(); return; }
      if (!target.endsWith(".fgb")) { res.writeHead(400); res.end(); return; }
      const data = await readFile(resolve(join(WEB, "verify/fgb-test/countries.fgb")));
      const range = req.headers.range;
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range);
        const start = m?.[1] ? Number(m[1]) : 0;
        const end = m?.[2] ? Number(m[2]) : data.length - 1;
        res.writeHead(206, { "content-type": "application/octet-stream",
          "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${data.length}` });
        res.end(data.subarray(start, end + 1));
      } else {
        res.writeHead(200, { "content-type": "application/octet-stream", "accept-ranges": "bytes" });
        res.end(data);
      }
      return;
    }
    const q = q0;
    const fp = resolve(join(WEB, q));
    if (!fp.startsWith(WEB)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(fp);
    const mime = MIME[extname(q)] || "application/octet-stream";
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      if (m && (m[1] || m[2])) {
        const start = m[1] === "" ? Math.max(data.length - Number(m[2]), 0) : Number(m[1]);
        const end = m[1] === "" || !m[2] ? data.length - 1 : Number(m[2]);
        res.writeHead(206, { "content-type": mime, "accept-ranges": "bytes",
          "content-range": `bytes ${start}-${end}/${data.length}` });
        res.end(data.subarray(start, end + 1));
        return;
      }
    }
    res.writeHead(200, { "content-type": mime, "accept-ranges": "bytes" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
let browser;
try { browser = await chromium.launch({ channel: "chrome", headless: true }); }
catch { browser = await chromium.launch({ channel: "msedge", headless: true }); }
const page = await browser.newPage();
page.on("pageerror", e => console.log("PAGEERR:", String(e).slice(0, 200)));
page.on("console", m => {
  if (!/warn|error/i.test(m.type())) return;
  const t = m.text();
  if (/Failed to load resource|favicon|ERR_INTERNET|WebGL|deprecat|sidecar なし/i.test(t)) return;
  console.log(`CONSOLE[${m.type()}]:`, t.slice(0, 300));
});
const remoteReqs = [];
page.on("request", r => {
  if (r.url().includes("overture-buildings-dk.fgb")) {
    remoteReqs.push({ url: r.url(), range: r.headers().range || null });
  }
});
await page.goto(`${base}/verify/index.html`, { waitUntil: "domcontentloaded" });
const out = await page.evaluate(async (base) => {
  const vl = await import("../shared/vector-load.js");
  const load = async (url, where, extra = {}) => {
    const item = { type: "flatgeobuf", title: "probe", url,
      opts: { bbox: "off", where, ...extra } };
    const r = await vl.loadVectorItem(item, base, null);
    return { n: r.geojson.features.length,
      heights: r.geojson.features.map(f => Number(f.properties?.height)).filter(Number.isFinite).slice(0, 20),
      names: r.geojson.features.map(f => f.properties?.name).filter(Boolean).slice(0, 5),
      header: !!r.header, viewportQuery: r.viewportQuery };
  };
  const remote = "https://flatgeobuf.septima.dk/overture-buildings-dk.fgb";
  const indexed = await load(remote, "height > 204");
  const local = `${base}/verify/fgb-test/countries.fgb`;
  const fallback = await load(local, "name ILIKE '%denmark%'");
  const cached = await load(local, "name ILIKE '%denmark%'");
  return { indexed, fallback, cached, local };
}, base);
reqLog.length = 0;
out.off = await page.evaluate(async (args) => {
  const vl = await import("../shared/vector-load.js");
  const item = { type: "flatgeobuf", title: "probe", url: args.local,
    opts: { bbox: "off", where: "name ILIKE '%denmark%'", fgx: "off" } };
  const r = await vl.loadVectorItem(item, args.base, null);
  return { n: r.geojson.features.length, header: !!r.header };
}, { base, local: out.local });
const offLog = reqLog.slice();
out.generated = await page.evaluate(async (args) => {
  const tu = await import("https://cdn.jsdelivr.net/npm/flatgeobuf@4.8.0/lib/mjs/index-sidecar/test-utils.js/+esm");
  const { ColumnType } = await import("https://cdn.jsdelivr.net/npm/flatgeobuf@4.8.0/lib/mjs/flat-geobuf/column-type.js/+esm");
  const ds = tu.buildDataset([
    { name: "height", type: ColumnType.Double, index: "btree" },
    { name: "name", type: ColumnType.String, index: "trigram" },
  ], [
    { height: 100, name: "alpha slot" },
    { height: 220, name: "beta" },
    { height: 300, name: "gamma slot" },
  ]);
  const dataUrl = URL.createObjectURL(new Blob([ds.data], { type: "application/octet-stream" }));
  const sidecarUrl = URL.createObjectURL(new Blob([ds.sidecar], { type: "application/octet-stream" }));
  const vl = await import("../shared/vector-load.js");
  const q = async (where) => {
    const item = { type: "flatgeobuf", title: "generated", url: dataUrl,
      opts: { bbox: "off", where, fgx: sidecarUrl } };
    const r = await vl.loadVectorItem(item, args.base, null);
    return { n: r.geojson.features.length,
      heights: r.geojson.features.map(f => f.properties.height),
      names: r.geojson.features.map(f => f.properties.name) };
  };
  return {
    range: await q("height >= 200"),
    text: await q("name ILIKE '%slot%'"),
    combo: await q("height >= 200 AND name ILIKE '%slot%'"),
  };
}, { base });
out.zstd = await page.evaluate(async (args) => {
  const [tu, codec, zstd, vl] = await Promise.all([
    import("https://cdn.jsdelivr.net/npm/flatgeobuf@4.8.0/lib/mjs/index-sidecar/test-utils.js/+esm"),
    import("https://cdn.jsdelivr.net/npm/flatgeobuf@4.8.0/lib/mjs/index-sidecar/codec.js/+esm"),
    import("https://cdn.jsdelivr.net/npm/flatgeobuf@4.8.0/lib/mjs/seekable-zstd.js/+esm"),
    import("../shared/vector-load.js"),
  ]);
  // 既存 seekable-zstd fixture を一度だけ全件伸張し、地物 offset を scan して
  // name trigram の .fgx を upstream test-utils と同じ形式で生成する。
  // 実運用の sidecar 生成器ではなく、positive path の検証用 fixture 生成
  const zr = await zstd.SeekableZstdReader.open(args.zstdUrl, false, {});
  const plain = new Uint8Array(await zr.getRange(0, zr.decompressedSize, "fixture-expand"));
  const scanned = tu.scanFeatures(plain);
  const byKey = new Map();
  for (const f of scanned.features) {
    const v = f.properties?.name;
    if (typeof v !== "string" || !v) continue;
    for (const key of codec.trigramKeys(v)) {
      const id = Array.from(key).join(",");
      const e = byKey.get(id) || { key, offsets: [] };
      if (e.offsets[e.offsets.length - 1] !== f.offset) e.offsets.push(f.offset);
      byKey.set(id, e);
    }
  }
  const entries = [...byKey.values()].sort((a, b) => codec.cmpBytes(a.key, b.key));
  const sidecar = tu.buildSidecar([{ column: "name", type: "trigram", entries, leafEntries: 32, fanout: 8 }]);
  const sidecarUrl = URL.createObjectURL(new Blob([sidecar], { type: "application/octet-stream" }));
  const item = { type: "flatgeobuf", title: "zstd", url: args.zstdUrl,
    opts: { bbox: "off", where: "name ILIKE '%denmark%'", fgx: sidecarUrl } };
  const r = await vl.loadVectorItem(item, args.base, null);
  const autoItem = { ...item, opts: { ...item.opts, bbox: "auto" } };
  const auto = await vl.loadVectorItem(autoItem, args.base,
    { ranges: [{ west: 7, east: 13 }], south: 54, north: 58 });
  return { n: r.geojson.features.length,
    names: r.geojson.features.map(f => f.properties?.name),
    autoN: auto.geojson.features.length, autoViewport: auto.viewportQuery };
}, { base, zstdUrl: `${base}/verify/fgb-test/countries-32k.fgb.zst` });
reqLog.length = 0;
out.spatialFallback = await page.evaluate(async (args) => {
  const vl = await import("../shared/vector-load.js");
  const item = { type: "flatgeobuf", title: "probe", url: args.local,
    opts: { bbox: "auto", where: "name ILIKE '%denmark%'", nocache: "on" } };
  const bounds = { ranges: [{ west: -180, east: 180 }], south: -90, north: 90 };
  const r = await vl.loadVectorItem(item, args.base, bounds);
  return { n: r.geojson.features.length, header: !!r.header, viewportQuery: r.viewportQuery };
}, { base, local: out.local });
const spatialLog = reqLog.slice();
proxyLog.length = 0;
out.proxy = await page.evaluate(async (args) => {
  const be = await import("../shared/backend.js");
  be.setBackendCapabilities({ tier: "app", features: ["fetchRange"] }, true, args.base);
  const vl = await import("../shared/vector-load.js");
  const item = { type: "flatgeobuf", title: "proxy", url: "https://example.invalid/countries.fgb",
    opts: { bbox: "off", where: "name ILIKE '%denmark%'", proxy: "on" } };
  const r = await vl.loadVectorItem(item, args.base, null);
  return { n: r.geojson.features.length, header: !!r.header };
}, { base });
const proxyTargets = proxyLog.map(r => r.target);

rec("B.sidecar.count", out.indexed.n > 0 && out.indexed.n <= 20,
  `height>204 → ${out.indexed.n}地物 heights=${JSON.stringify(out.indexed.heights)}`);
rec("B.sidecar.values", out.indexed.heights.length > 0 && out.indexed.heights.every(h => h > 204),
  `返却地物の height はすべて >204: ${JSON.stringify(out.indexed.heights)}`);
rec("B.sidecar.request", remoteReqs.some(r => r.url.endsWith(".fgx") && r.range),
  `.fgx への Range リクエスト ${remoteReqs.filter(r => r.url.endsWith(".fgx")).length}件`);
rec("B.sidecar.partial", remoteReqs.filter(r => !r.url.endsWith(".fgx")).every(r => !!r.range)
  && remoteReqs.length < 40,
  `データ本体も Range のみ・全件GETなし(requests=${remoteReqs.length})`);
rec("E.generated.range", out.generated.range.n === 2
  && JSON.stringify(out.generated.range.heights) === JSON.stringify([220, 300]),
  `生成 .fgx 数値 range → ${JSON.stringify(out.generated.range.heights)}`);
rec("E.generated.trigram", out.generated.text.n === 2
  && out.generated.text.names.every(n => /slot/i.test(n)),
  `生成 .fgx trigram → ${JSON.stringify(out.generated.text.names)}`);
rec("E.generated.combo", out.generated.combo.n === 1
  && out.generated.combo.names[0] === "gamma slot",
  `複数条件 AND → ${JSON.stringify(out.generated.combo.names)}`);
rec("F.zstd.sidecar", out.zstd.n === 1 && /^denmark$/i.test(out.zstd.names[0] || ""),
  `seekable-zstd + .fgx → n=${out.zstd.n} names=${JSON.stringify(out.zstd.names)}`);
rec("F.zstd.sidecar.rect", out.zstd.autoN === 1 && out.zstd.autoViewport === true,
  `seekable-zstd + .fgx + bbox=auto → n=${out.zstd.autoN} viewportQuery=${out.zstd.autoViewport}`);
rec("C.fallback.nosidecar", out.fallback.n === 179,
  `sidecar 不在 countries.fgb は全件フォールバック n=${out.fallback.n}`);
rec("C.fallback.negativecache", out.cached.n === 179
  && reqLog.filter(r => r.path.endsWith("countries.fgb.fgx")).length === 1,
  `2回目は negative cache で .fgx 再探査なし(count=${reqLog.filter(r => r.path.endsWith("countries.fgb.fgx")).length})`);
rec("C.fgx.off", out.off.n === 179
  && !offLog.some(r => r.path.endsWith(".fgx")),
  `fgx=off では .fgx 探査なし n=${out.off.n}`);
rec("C.fallback.spatial", out.spatialFallback.n === 179 && out.spatialFallback.viewportQuery === true
  && spatialLog.some(r => r.path.endsWith("countries.fgb.fgx"))
  && spatialLog.filter(r => r.path.endsWith("countries.fgb")).every(r => !!r.range),
  `sidecar 不在でも bbox=auto は空間索引のみへ fallback n=${out.spatialFallback.n} ranged=${out.spatialFallback.viewportQuery}`);
rec("D.proxy.data", out.proxy.n === 179
  && proxyTargets.includes("https://example.invalid/countries.fgb"),
  `proxy 経由 fallback n=${out.proxy.n}`);
rec("D.proxy.sidecar", proxyTargets.includes("https://example.invalid/countries.fgb.fgx"),
  `sidecar target=${JSON.stringify(proxyTargets.filter(t => t.endsWith(".fgx")))}`);

srv.closeAllConnections?.();
srv.close();
await Promise.race([
  browser.close(),
  new Promise(r => setTimeout(r, 10000)),
]);
const fails = results.filter(r => !r.ok).length;
console.log(`\n${results.length - fails}/${results.length} PASS`);
process.exit(fails ? 1 : 0);
