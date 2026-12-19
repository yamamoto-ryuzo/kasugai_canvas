// web/shared/mvt.js — MVT / PMTiles ベクトルタイル → Cesium ImageryLayer (issue #24)
//
// CesiumJS は MVT をネイティブ描画できないため、タイルを自前デコードして
// canvas へラスタライズし、ImageryProvider 経由で globe へ重ねる。
// PMTiles は Range リクエストで部分読み出しする単一ファイルアーカイブで、
// 納品用ローカル化(単一 .pmtiles を canvas_data/ に置く)との相性が良い。
// 依存は利用時に CDN から遅延ロードする:
//   @mapbox/vector-tile + pbf … MVT デコード (BSD-3-Clause)
//   pmtiles                 … PMTiles アーカイブ読み出し (BSD-3-Clause)

const VT_URL = "https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@3.0.0/+esm";
const PBF_URL = "https://cdn.jsdelivr.net/npm/pbf@5.2.1/+esm";
const PMTILES_URL = "https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm";
const FFLATE_URL = "https://cdn.jsdelivr.net/npm/fflate@0.8.4/+esm";
const BROTLI_URL = "https://cdn.jsdelivr.net/npm/brotli@2.2.0/+esm";
const FZSTD_URL = "https://cdn.jsdelivr.net/npm/fzstd@0.1.1/+esm";

let _decoderP = null;
export function loadMvtDecoder() {
  _decoderP ||= Promise.all([import(VT_URL), import(PBF_URL)]).then(([vt, pb]) => {
    const VectorTile = vt.VectorTile || vt.default?.VectorTile || vt.default;
    // pbf@4 以降は Reader/Writer が分離(Pbf→PbfReader)。旧名もフォールバック
    const Pbf = pb.PbfReader || pb.Pbf || pb.default?.PbfReader || pb.default?.Pbf || pb.default;
    if (!VectorTile || !Pbf) throw new Error("vector-tile/pbf の読み込みに失敗しました");
    return { VectorTile, Pbf };
  });
  return _decoderP;
}

let _pmtilesP = null;
export function loadPmtiles() {
  _pmtilesP ||= import(PMTILES_URL);
  return _pmtilesP;
}

// pmtiles:// は MapLibre のプロトコルスキーム。アーカイブ実体の取得では
// 1重だけ剥がし、MapLibre へ渡す時は必ず1重だけ付け直す。
// (.kasc には実 URL / 相対パス / pmtiles://<URL> のいずれも書けるようにする)
export function stripPmtilesScheme(url) {
  return String(url || "").replace(/^pmtiles:\/\//i, "");
}
export function pmtilesProtocolUrl(url) {
  return `pmtiles://${stripPmtilesScheme(url)}`;
}

// PMTiles v3 Compression  enum (0 unknown / 1 none / 2 gzip / 3 brotli / 4 zstd)。
// pmtiles.js 標準は gzip/none のみなので、spec の brotli/zstd もここで補う。
// いずれも該当アーカイブを開いた時だけ CDN から遅延ロードする。
function u8Buffer(u8) {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}
let _fflateP = null, _brotliP = null, _fzstdP = null;
async function decompressPmtiles(buf, compression) {
  if (compression === 0 || compression === 1) return buf;
  if (compression === 2) {
    if (typeof DecompressionStream !== "undefined") {
      const stream = new Response(buf).body.pipeThrough(new DecompressionStream("gzip"));
      return await new Response(stream).arrayBuffer();
    }
    _fflateP ||= import(FFLATE_URL);
    const ff = await _fflateP;
    return u8Buffer((ff.decompressSync || ff.default?.decompressSync)(new Uint8Array(buf)));
  }
  if (compression === 3) {
    _brotliP ||= import(BROTLI_URL);
    const br = await _brotliP;
    const fn = br.decompress || br.default?.decompress || br.default;
    if (!fn) throw new Error("brotli デコーダの読み込みに失敗しました");
    return u8Buffer(fn(new Uint8Array(buf)));
  }
  if (compression === 4) {
    _fzstdP ||= import(FZSTD_URL);
    const zs = await _fzstdP;
    const fn = zs.decompress || zs.default?.decompress || zs.default;
    if (!fn) throw new Error("zstd デコーダの読み込みに失敗しました");
    return u8Buffer(fn(new Uint8Array(buf)));
  }
  throw new Error(`PMTiles compression ${compression} は未対応です`);
}

// アーカイブを開く共通入口。pmtiles:// を剥がし、圧縮デコーダを差し込む。
// 第3引数の decompress は tileData にしか使われず、directory/metadata は
// cache 側の decompress が効くため、SharedPromiseCache にも同じ関数を渡す
// (brotli/zstd は directory だけでなく metadata も圧縮され得る)。
export async function createPmtilesArchive(url) {
  const m = await loadPmtiles();
  const cache = new m.SharedPromiseCache(100, true, decompressPmtiles);
  return new m.PMTiles(stripPmtilesScheme(url), cache, decompressPmtiles);
}

// tileType の分類。MLT(6) は PMTiles v3 後期追加の MapLibre Vector Tile で、
// 現在の MVT デコード経路(@mapbox/vector-tile)とは別仕様のため明示的に弾く。
export function pmtilesTileKind(header, metadata = null) {
  const t = Number(header?.tileType || 0);
  if (t === 1) return "mvt";
  if (t === 6) return "mlt";
  if (t >= 2 && t <= 5) return "raster";
  // Unknown(0) の旧来アーカイブは metadata.vector_layers があれば MVT とみなす
  if (t === 0 && Array.isArray(metadata?.vector_layers)) return "mvt";
  return "unknown";
}
export function pmtilesRasterMime(header) {
  return { 2: "image/png", 3: "image/jpeg", 4: "image/webp", 5: "image/avif" }[Number(header?.tileType || 0)] || "application/octet-stream";
}

// header + JSON metadata を一度だけ読む共通ヘルパ。metadata は任意セクションなので
// 読めない場合は null のまま進める(vector_layers/attribution は metadata 側、
// min/maxzoom・bounds は header 側が正本)
export async function readPmtilesArchive(url) {
  const archive = await createPmtilesArchive(url);
  const header = await archive.getHeader();
  let metadata = null;
  try { metadata = await archive.getMetadata(); } catch (_) {}
  const vectorLayers = (metadata?.vector_layers || []).map(l => l?.id).filter(Boolean);
  const bounds = [header.minLon, header.minLat, header.maxLon, header.maxLat];
  return {
    archive, header, metadata,
    kind: pmtilesTileKind(header, metadata),
    mime: pmtilesRasterMime(header),
    vectorLayers,
    attribution: metadata?.attribution ? String(metadata.attribution) : "",
    bounds: bounds.every(Number.isFinite) ? bounds : null,
  };
}

// ---- 既定スタイル(色指定が無い行向け)。layers= でソースレイヤを絞れる ----
const DEFAULT_MVT_STYLE = {
  fill: "rgba(43,140,190,0.30)",   // ポリゴン塗り
  stroke: "#2b8cbe",               // ライン・ポリゴン枠
  lineWidth: 1.2,
  pointFill: "#e6550d",            // ポイント
  pointStroke: "#ffffff",
  pointRadius: 3,
};

// mvt:/pmtiles: 行オプション → {style, layerNames}。
// Cesium は canvas ラスタライズ、OpenLayers は ol Style 変換に使う共通 spec
export function mvtStyle(opts = {}) {
  const s = { ...DEFAULT_MVT_STYLE };
  if (opts.fill) s.fill = opts.fill;
  if (opts.stroke || opts.color) s.stroke = opts.stroke || opts.color;
  if (opts.color && !opts.fill) s.fill = opts.color;
  const w = Number(opts.width ?? opts.linewidth);
  if (Number.isFinite(w) && w > 0) s.lineWidth = w;
  if (opts.pointcolor || opts.circle) s.pointFill = opts.pointcolor || opts.circle;
  const r = Number(opts.radius ?? opts.pointradius);
  if (Number.isFinite(r) && r > 0) s.pointRadius = r;
  const names = String(opts.srclayers ?? opts.sourcelayers ?? opts.layers ?? "")
    .split(",").map(v => v.trim()).filter(Boolean);
  return { style: s, layerNames: names.length ? new Set(names) : null };
}

// 検証・診断用カウンタ(タイル描画が実際に走ったかを外部から確認できる)
function bumpStats(kind) {
  if (typeof window === "undefined") return;
  const st = (window.__mvtStats ||= { tiles: 0, features: 0, byType: {} });
  st.tiles++;
  st.byType[kind] = (st.byType[kind] || 0) + 1;
}

// 1タイル分の MVT を canvas へ描画する。地物座標はタイル内 extent
// (通常4096)を tileSize へ線形マップ。ポリゴンは evenodd で穴を処理する
export function renderMvtTile(buf, dec, { tileSize = 256, opts = {}, kind = "mvt" } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = tileSize;
  const ctx = canvas.getContext("2d");
  const tile = new dec.VectorTile(new dec.Pbf(buf));
  const { style, layerNames } = mvtStyle(opts);
  let features = 0;
  for (const name of Object.keys(tile.layers)) {
    if (layerNames && !layerNames.has(name)) continue;
    const layer = tile.layers[name];
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const sc = tileSize / f.extent;
      const geoms = f.loadGeometry();
      features++;
      if (f.type === 3) {
        ctx.beginPath();
        for (const ring of geoms) {
          ring.forEach((p, j) => (j ? ctx.lineTo(p.x * sc, p.y * sc) : ctx.moveTo(p.x * sc, p.y * sc)));
          ctx.closePath();
        }
        ctx.fillStyle = style.fill;
        ctx.fill("evenodd");
        ctx.strokeStyle = style.stroke;
        ctx.lineWidth = style.lineWidth;
        ctx.stroke();
      } else if (f.type === 2) {
        ctx.beginPath();
        for (const seg of geoms) {
          seg.forEach((p, j) => (j ? ctx.lineTo(p.x * sc, p.y * sc) : ctx.moveTo(p.x * sc, p.y * sc)));
        }
        ctx.strokeStyle = style.stroke;
        ctx.lineWidth = style.lineWidth;
        ctx.stroke();
      } else {
        for (const seg of geoms) {
          for (const p of seg) {
            ctx.beginPath();
            ctx.arc(p.x * sc, p.y * sc, style.pointRadius, 0, Math.PI * 2);
            ctx.fillStyle = style.pointFill;
            ctx.fill();
            ctx.strokeStyle = style.pointStroke;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }
    }
  }
  if (features) {
    bumpStats(kind);
    if (typeof window !== "undefined" && window.__mvtStats) window.__mvtStats.features += features;
  }
  return canvas;
}

async function xyzTileBytes(template, x, y, z) {
  const url = template
    .replace(/\{z\}/g, z).replace(/\{x\}/g, x).replace(/\{y\}/g, y)
    .replace(/\{-y\}/g, String((1 << z) - 1 - y));
  const res = await fetch(url);
  if (res.status === 404) return null; // 疎なタイル領域は空タイルとして扱う
  if (!res.ok) throw new Error(`MVT タイル取得失敗 ${res.status}: ${url}`);
  const buf = await res.arrayBuffer();
  return buf.byteLength ? buf : null;
}

// Cesium ImageryProvider を返す。UrlTemplateImageryProvider を器にし、
// requestImage だけを「MVT 取得→デコード→canvas」へ差し替える方式。
// spec: { type:'mvt'|'pmtiles', url, tileSize, minimumLevel, maximumLevel,
//         rectangle(Cesium.Rectangle), credit(Cesium.Credit), opts }
export async function createMvtImageryProvider(Cesium, spec) {
  const tileSize = spec.tileSize || 256;
  let opts = spec.opts || {};
  let fetchBytes;
  let rasterMime = "";
  let minimumLevel = spec.minimumLevel;
  let maximumLevel = spec.maximumLevel;
  let rectangle = spec.rectangle;
  let credit = spec.credit;
  if (spec.type === "pmtiles") {
    const info = await readPmtilesArchive(spec.url);
    if (info.kind === "mlt") throw new Error("PMTiles tileType=MLT(MapLibre Vector Tile) は現行デコーダ未対応です");
    if (info.kind === "unknown") throw new Error("PMTiles tileType=Unknown で MVT/raster を判定できません");
    if (minimumLevel == null) minimumLevel = info.header.minZoom;
    if (maximumLevel == null) maximumLevel = info.header.maxZoom;
    if (!rectangle && info.bounds) rectangle = Cesium.Rectangle.fromDegrees(...info.bounds);
    if (!credit && info.attribution) credit = new Cesium.Credit(info.attribution);
    // vector_layers は PMTiles metadata の必須項目。layers= 未指定時は
    // metadata の列挙をデコード対象として使い、MVT 内の未定義レイヤを描かない
    if (info.kind === "mvt" && info.vectorLayers.length &&
        !String(opts.srclayers ?? opts.sourcelayers ?? opts.layers ?? "").trim()) {
      opts = { ...opts, layers: info.vectorLayers.join(",") };
    }
    if (info.kind === "raster") rasterMime = info.mime;
    fetchBytes = async (x, y, z) => {
      const e = await info.archive.getZxy(z, x, y);
      return e ? e.data : null;
    };
  } else {
    let template = spec.url;
    // TileJSON(.json)参照: tiles[0] を展開し、未指定の zoom/attribution を補完する
    if (/\.json($|[?#])/i.test(template)) {
      const tj = await fetch(template).then(r => {
        if (!r.ok) throw new Error(`TileJSON 取得失敗 ${r.status}: ${template}`);
        return r.json();
      });
      if (!tj || !Array.isArray(tj.tiles) || !tj.tiles.length) {
        throw new Error(`TileJSON に tiles がありません: ${template}`);
      }
      template = tj.tiles[0];
      if (minimumLevel == null && Number.isFinite(Number(tj.minzoom))) minimumLevel = Number(tj.minzoom);
      if (maximumLevel == null && Number.isFinite(Number(tj.maxzoom))) maximumLevel = Number(tj.maxzoom);
      if (!credit && tj.attribution) credit = new Cesium.Credit(String(tj.attribution));
    }
    fetchBytes = (x, y, z) => xyzTileBytes(template, x, y, z);
  }
  const provider = new Cesium.UrlTemplateImageryProvider({
    url: spec.type === "pmtiles" ? "https://pmtiles.invalid/{z}/{x}/{y}.mvt" : spec.url,
    tileWidth: tileSize,
    tileHeight: tileSize,
    minimumLevel,
    maximumLevel,
    rectangle,
    credit,
  });
  provider.requestImage = async (x, y, level) => {
    const buf = await fetchBytes(x, y, level);
    if (!buf) return undefined;
    if (rasterMime) {
      // raster PMTiles(PNG/JPEG/WebP/AVIF) は MVT デコードせず画像のまま返す。
      // gzip/brotli/zstd の tileCompression は archive.getZxy 内で展開済み
      return await createImageBitmap(new Blob([buf], { type: rasterMime }));
    }
    const dec = await loadMvtDecoder();
    return renderMvtTile(buf, dec, { tileSize, opts, kind: spec.type });
  };
  return provider;
}
