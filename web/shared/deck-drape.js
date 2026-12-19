// deck.gl TerrainExtension による 3D Tiles ドレープの共通ヘルパー。
// Tile3DLayer を operation:"terrain+draw" で地形ソース化し、このモジュールが返す
// ドレープレイヤーを同じ deck へ追加すると、2D データが 3D Tiles 表面に貼り付く。
// （TerrainExtension の terrainDrawMode:drape はレイヤーを terrain カバー FBO へ
// 描画し、地形ソースレイヤーの表面上にテクスチャとして重ねる）
//
// Cesium 版の「ドレープ対象地形=3D Tiles」設定（drape-terrain-tiles3d /
// drape-xyz-tiles3d / drape-geojson-tiles3d / basemap-drape-3dtiles）に相当する
// 機構を、deck.gl を使う 2D エンジン（MapLibre/OpenLayers/Leaflet）向けに提供する。
//
// 使い方（各エンジンの syncDeckLayers 内）:
//   const drapeOn = settings.enabled && [...deckDefs.values()].some(d => d.item.visible !== false);
//   // Tile3DLayer の opts に operation: drapeOn ? "terrain+draw" : "draw" を付ける
//   if (drapeOn) layers.push(...buildDeckDrapeLayers(deck, collectDrapeItems(), baseUrl));

import { resolveKascUrl, buildWmsTileTemplate, buildWmtsTileTemplate } from "./kasc.js";
import { specToStyle } from "./qml-2d.js";

// Google Photorealistic 3D Tiles(tile.googleapis.com)かどうか。
// ドレープ対象タイルセットからの除外判定に使う(Cesium 版の同名関数と同じ判定)
export function isGoogle3dTilesUrl(url) {
  try {
    return new URL(url, window.location.href).hostname === "tile.googleapis.com";
  } catch (_) {
    return false;
  }
}

// tile.googleapis.com の URL へ Maps API キー(localStorage の googleMapsApiKey)を
// 付与する。Google の 3D Tiles は tileset.json もタイル本体も全リクエストに
// key= が必須のため、Tile3DLayer の fetch フック経由で使う(Cesium 版の
// withGoogleTileKey と同じ発想)
export function withGoogleTileKey(url) {
  try {
    const u = new URL(url, window.location.href);
    if (u.hostname === "tile.googleapis.com" && !u.searchParams.get("key")) {
      const key = localStorage.getItem("googleMapsApiKey") || "";
      if (key) {
        u.searchParams.set("key", key);
        return u.href;
      }
    }
  } catch (_) {}
  return url;
}

// window.fetch へ 1 度だけ key= 付与を仕込む。
// deck.gl/loaders.gl は Tile3DLayer の fetch prop ではなくグローバル fetch を
// 使うため、Google 3D Tiles を読むエンジンではこれで全リクエストにキーを載せる
let googleTileKeyFetchInstalled = false;
export function ensureGoogleTileKeyFetch() {
  if (googleTileKeyFetchInstalled) return;
  googleTileKeyFetchInstalled = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    try {
      const url = typeof input === "string" ? input : input?.url;
      const patched = url && withGoogleTileKey(url);
      if (patched && patched !== url) {
        input = typeof input === "string" ? patched : new Request(patched, input);
      }
    } catch (_) {}
    return origFetch(input, init);
  };
}

// ドレープ品質: deck.gl の TerrainCover は 3D Tiles タイルの boundingBox に固定された
// テクスチャを「最初に見えたズーム」で1度だけ生成し、ズームインしても再描画しない。
// そのままでは低ズームの粗いテクスチャが引き伸ばされてドレープがぼやけるため、
// ズーム確定のたびにカバー FBO を破棄して現在ズームで作り直させる。
// （タイル非依存レイヤーはビューポート∩範囲で毎ズーム再描画されるが、
// タイルの boundingBox を持つ地形ソースはそうならない — terrain-cover.ts 仕様）
export function invalidateDeckTerrainCovers(deckInst) {
  try {
    const em = deckInst?.effectManager;
    for (const src of [em?._defaultEffects, em?.effects, em?._resolvedEffects]) {
      const arr = src instanceof Map ? [...src.values()] : Array.isArray(src) ? src : src && [...src];
      const te = arr?.find?.(e => e && e.id === "terrain-effect");
      if (te) { te.terrainCovers?.clear(); return; }
    }
  } catch (_) {}
}

// CSS 色指定（#rgb/#rrggbb/#rrggbbaa/rgb()/rgba()/色名）→ [r,g,b,a(0-255)]
// canvas の fillStyle 正規化に任せて広い記法を吸収する
let colorCtx = null;
export function cssToRgba(css, fallback = [60, 125, 213, 200]) {
  if (!css) return fallback;
  try {
    colorCtx ||= document.createElement("canvas").getContext("2d");
    colorCtx.fillStyle = "#000";
    colorCtx.fillStyle = css;
    const norm = colorCtx.fillStyle;
    const m = /^#([0-9a-f]{3,8})$/i.exec(norm);
    if (m) {
      const h = m[1];
      const v = h.length <= 4 ? h.split("").map(c => c + c).join("") : h;
      const n = parseInt(v.slice(0, 6), 16);
      const a = v.length === 8 ? parseInt(v.slice(6, 8), 16) : 255;
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
    }
    const r = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(norm);
    if (r) return [+r[1], +r[2], +r[3], r[4] !== undefined ? Math.round(+r[4] * 255) : 255];
  } catch (_) {}
  return fallback;
}

// xyz/wms/wmts/base 行 → deck TileLayer 用のタイルテンプレート URL。
// deck TileLayer は {x}/{y}/{z}/{-y}/{bbox-epsg-3857} プレースホルダを解釈する
export function deckDrapeTileUrl(item, baseUrl) {
  const url = resolveKascUrl(item.url, baseUrl);
  if (!url) return null;
  const opts = item.opts || {};
  if (item.type === "wms") return buildWmsTileTemplate(url, opts, "{bbox-epsg-3857}");
  if (item.type === "wmts") return buildWmtsTileTemplate(url, opts);
  return url;
}

// 凡例シンボル単位の非表示(_legendHidden)を反映した地物配列を返す。
// drape 描画は item._geojson のコピーを使う（元データには手を付けない）
function drapeVectorFeatures(item) {
  const feats = item._geojson?.features || [];
  const hidden = item._legendHidden;
  if (!hidden?.size || typeof item._qml?.namesFor !== "function") return feats;
  return feats.filter(f => {
    const names = item._qml.namesFor(f.properties || {});
    return !(names?.length && hidden.has(names[0]));
  });
}

// 地物 → ドレープ用スタイル。QML 適用済みなら __kasc_* 焼き込み値または
// item._qml.evaluate を参照し、未適用はエンジン共通の既定色を使う
function featureDeckStyle(item, feature) {
  const p = feature.properties || {};
  const isPoint = /Point/.test(feature.geometry?.type || "");
  let fill = p.__kasc_fill, stroke = p.__kasc_stroke, width = p.__kasc_width, marker = p.__kasc_color;
  if (item._qml && (fill === undefined || stroke === undefined || marker === undefined)) {
    try {
      const s = specToStyle(item._qml.evaluate(p));
      if (s) {
        fill ??= s.fill;
        stroke ??= s.stroke;
        width ??= s.strokeWidth;
        marker ??= s.markerColor;
      }
    } catch (_) {}
  }
  return {
    fill: cssToRgba(isPoint ? marker : (fill || "#3a7bd5"), isPoint ? [44, 94, 168, 220] : [58, 123, 213, 128]),
    stroke: cssToRgba(stroke || "#2c5ea8", [44, 94, 168, 255]),
    width: Number.isFinite(width) ? Math.max(1, width) : 1.5,
  };
}

// @loaders.gl/i3s は deck.gl dist.min.js に同梱されないため、3dtiles 行の
// loader=i3s 指定時のみモジュール単体の dist バンドルを遅延読み込みする。
// バンドルは UMD で window.loaders 名前空間を公開する（I3SLoader 等）。
// ただし i3s dist は @loaders.gl/core を内部へバンドルせず、実行時に
// globalThis.loaders（core UMD の exports）を参照する。core を先に読み込まないと
// nodepages 取得時に load is not a function になるため、同版 core を必ず先行させる。
// loaders.gl 4.5 系は deck.gl/luma.gl 9.4 との整合を upstream が明示した系列。
const LOADERS_CORE_CDN = "https://cdn.jsdelivr.net/npm/@loaders.gl/core@4.5.5/dist/dist.min.js";
const I3S_CDN = "https://cdn.jsdelivr.net/npm/@loaders.gl/i3s@4.5.5/dist/dist.min.js";
const TILES3D_CDN = "https://cdn.jsdelivr.net/npm/@loaders.gl/3d-tiles@4.5.5/dist/dist.min.js";
let loadersCorePromise = null;
let i3sLoadPromise = null;
let tiles3dLoadPromise = null;

function appendScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.crossOrigin = "anonymous";
    s.onload = resolve;
    s.onerror = () => reject(new Error(`${src} の読み込みに失敗しました`));
    document.head.append(s);
  });
}

// webpack UMD の exports は getter-only なため、そのまま window.loaders に置くと
// deck.gl dist 末尾の Object.assign(globalThis.loaders, ...) が
// "Cannot set property fetchFile" で落ちる（deck を後から読む OL/Leaflet 経路）。
// core/i3s ロード後は全 export を値コピーした書込み可能な素のオブジェクトへ置き換え、
// deck.gl との読込順に依存しないようにする。base を残すのは core の load 等を
// i3s exports が再exportしない場合への保険。
function replaceLoadersWithMutableCopy(base = {}) {
  const src = window.loaders || {};
  const out = { ...base };
  for (const key of Reflect.ownKeys(src)) {
    if (typeof key !== "string") continue;
    try { out[key] = src[key]; } catch (_) {}
  }
  window.loaders = out;
  return out;
}

function ensureLoadersCore() {
  if (typeof window.loaders?.load === "function") return Promise.resolve(window.loaders);
  loadersCorePromise ||= appendScript(LOADERS_CORE_CDN).then(() => {
    const core = replaceLoadersWithMutableCopy();
    if (typeof core.load !== "function") throw new Error("@loaders.gl/core が初期化されませんでした");
    return core;
  }).catch(err => { loadersCorePromise = null; throw err; });
  return loadersCorePromise;
}

function prepareI3sUmdLoader(merged) {
  // UMD では I3SContentLoader の worker 内で Draco/texture 用 ArrayBuffer が
  // 二重に transfer され、"Cannot perform Construct on a detached ArrayBuffer"
  // になることがある。content loader だけ main thread へ戻し、Draco 自体の
  // worker 利用は保つ（描画より先に落ちる既知の統合問題を避けるための回避策）。
  try {
    if (merged.I3SContentLoader) merged.I3SContentLoader.worker = false;
  } catch (_) {}
  return merged.I3SLoader;
}

export async function ensureI3sLoader() {
  if (window.loaders?.I3SLoader) return prepareI3sUmdLoader(window.loaders);
  const core = await ensureLoadersCore();
  // i3s UMD は評価中に globalThis.loaders（core）を捕捉し、返り値の
  // I3S exports で window.loaders を上書きする。この順序依存で動作する
  i3sLoadPromise ||= appendScript(I3S_CDN).then(() => {
    const merged = replaceLoadersWithMutableCopy(core);
    if (!merged.I3SLoader) throw new Error("I3SLoader が初期化されませんでした");
    return prepareI3sUmdLoader(merged);
  }).catch(err => { i3sLoadPromise = null; throw err; });
  return i3sLoadPromise;
}

// @loaders.gl/3d-tiles 単体 dist にある CesiumIonLoader を遅延取得する。
// deck.gl UMD は Tiles3DLoader を Tile3DLayer 内部では使うが loader クラスを
// window.loaders へ公開しないため、ionkey=/loader=cesium-ion 指定時だけ外部 dist を足す。
export async function ensureCesiumIonLoader() {
  if (window.loaders?.CesiumIonLoader) return window.loaders.CesiumIonLoader;
  const core = await ensureLoadersCore();
  tiles3dLoadPromise ||= appendScript(TILES3D_CDN).then(() => {
    const merged = replaceLoadersWithMutableCopy(core);
    if (!merged.CesiumIonLoader) throw new Error("CesiumIonLoader が初期化されませんでした");
    return merged.CesiumIonLoader;
  }).catch(err => { tiles3dLoadPromise = null; throw err; });
  return tiles3dLoadPromise;
}

// plain object 同士だけを再帰マージする（配列・クラス・関数は override 優先）。
// i3s の既定 workaround を壊さずに deckopts のネスト指定を効かせるための小ヘルパー。
function mergePlainDeep(base, override) {
  const out = { ...(base || {}) };
  for (const [key, value] of Object.entries(override || {})) {
    const old = out[key];
    const plain = v => v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
    out[key] = plain(old) && plain(value) ? mergePlainDeep(old, value) : value;
  }
  return out;
}

// .kasc の 3dtiles 行オプション → Tile3DLayer 追加 props（3エンジン共通の反映点）。
//   operation=draw|terrain|terrain+draw … operation 上書き。
//     terrain は自身を描画せずドレープの地形ソースだけになる（未指定はドレープ連動の自動値）
//   pointcolor=<CSS色> … pnts に色情報が無い場合の代替色（getPointColor 定数）
//   meshcolor=<CSS色> … I3S/メッシュタイルの getColor（_getMeshColor 定数）
//   loader=i3s … ensureI3sLoader で取得した I3SLoader を loader に使う目印
//   loader=cesium-ion|ion / ionkey= … ensureCesiumIonLoader で取得した
//     CesiumIonLoader を loader に使い、loadOptions['cesium-ion'].accessToken を注入
//     （def 側が非同期的に loaderObj を保持して opts.loader へ入れる）
//   deckopts=<JSON> … Tile3DLayer props へそのままマージする最終エスケープハッチ。
//     loadOptions/_subLayerProps/getPointColor 配列等を自由指定できる。
//     JSON では関数を書けないためコールバック系(onTileLoad 等)は対象外
// 戻り値は Tile3DLayer opts へ Object.assign するための props オブジェクト
export function parseDeckTile3dOpts(opts = {}, deckApi = window.deck) {
  const out = {};
  const op = String(opts.operation ?? "").toLowerCase();
  if (["draw", "terrain", "terrain+draw"].includes(op)) out.operation = op;
  else if (op) console.warn(`3dtiles: operation=${op} は draw|terrain|terrain+draw のいずれかを指定してください`);
  if (opts.pointcolor != null && String(opts.pointcolor).trim() !== "") {
    out.getPointColor = cssToRgba(String(opts.pointcolor).trim(), [0, 0, 0, 255]);
  }
  if (opts.meshcolor != null && String(opts.meshcolor).trim() !== "") {
    const meshColor = cssToRgba(String(opts.meshcolor).trim(), [255, 255, 255, 255]);
    out._getMeshColor = () => meshColor;
  }
  // ionkey= は CesiumIonLoader.preload へ渡す accessToken。deckopts= 側で
  // loadOptions['cesium-ion'] を明示した場合はそちらが後勝ちで上書きできるよう、
  // エスケープハッチのマージより先に既定値を入れる
  if (opts.ionkey != null && String(opts.ionkey).trim() !== "") {
    out.loadOptions = mergePlainDeep(out.loadOptions || {}, {
      "cesium-ion": { accessToken: String(opts.ionkey).trim() },
    });
  }
  if (opts.deckopts != null && String(opts.deckopts).trim() !== "") {
    try {
      const extra = JSON.parse(String(opts.deckopts));
      if (extra && typeof extra === "object") Object.assign(out, mergePlainDeep(out, extra));
      else console.warn("3dtiles: deckopts= は JSON オブジェクトで指定してください");
    } catch (e) {
      console.warn(`3dtiles: deckopts= の JSON を解釈できません: ${e.message}`);
    }
  }

  if (deckWantsI3s(opts)) {
    // deck.gl 9.4 同梱の Tile3DLayer 内部 MeshLayer は I3S の PBR/uvRegion 経路で
    // 実ピクセルが出ない upstream 不整合がある（tile 読込・sublayer 生成は成功する）。
    // 実データ検証で描画が確認できた最小 workaround として、mesh sublayer だけ
    // 標準 SimpleMeshLayer へ差し替える。featureIds による個別 picking と uvRegion
    // 補正は簡略化されるが、建物メッシュ自体は表示できる。
    const i3sDefaults = {
      // upstream ArcGIS example と同じく compressed texture を避ける。
      // lnglat-offsets は I3SLoader 側で ECEF へ変換せず、タイル原点からの
      // 小さいローカル値を保つ選択肢。SimpleMeshLayer ではローカルメートル値が
      // そのまま安定して投影できる（ECEF 大値の fp32 打ち消しを避ける）。
      loadOptions: { i3s: { useCompressedTextures: false, coordinateSystem: "lnglat-offsets" } },
      _subLayerProps: { mesh: {} },
    };
    const merged = mergePlainDeep(i3sDefaults, out);
    // meshcolor 指定時は照明で指定色が濁らないよう ambient 1.0/diffuse 0 の
    // フラット material を与える。I3S compressed geometry は法線が欠落/未変換で
    // diffuse 成分が 0 になり、指定色の約35%（ambient だけ）の暗い色に見えるため。
    // deck.gl 9.x では material:false は照明無効化にならないためオブジェクト指定する
    // （deckopts で material を明示した場合はそちらを優先）
    if (out._getMeshColor) {
      merged._subLayerProps ||= {};
      merged._subLayerProps.mesh ||= {};
      if (merged._subLayerProps.mesh.material === undefined) {
        merged._subLayerProps.mesh.material = { ambient: 1.0, diffuse: 0.0, specularColor: [0, 0, 0], shininess: 1 };
      }
    }
    if (deckApi?.SimpleMeshLayer) {
      merged._subLayerProps ||= {};
      merged._subLayerProps.mesh ||= {};
      if (!merged._subLayerProps.mesh.type) merged._subLayerProps.mesh.type = deckApi.SimpleMeshLayer;
    }
    return merged;
  }
  return out;
}

// .kasc opts の loader=i3s 指定判定（ensureI3sLoader を呼ぶかの目印）
export function deckWantsI3s(opts = {}) {
  return /^i3s$/i.test(String(opts.loader ?? ""));
}

// .kasc opts/url の Cesium ion 指定判定（ensureCesiumIonLoader を呼ぶかの目印）。
// 明示 loader=cesium-ion|ion を優先し、ionkey= 付き行と ion アセット URL も対象にする。
export function deckWantsCesiumIon(opts = {}, url = "") {
  if (deckWantsI3s(opts)) return false;
  const loader = String(opts.loader ?? "").trim().toLowerCase();
  if (["cesium-ion", "cesiumion", "ion"].includes(loader)) return true;
  if (String(opts.ionkey ?? "").trim()) return true;
  try {
    const host = new URL(String(url), window.location.href).hostname;
    return host === "assets.ion.cesium.com" || host === "assets.cesium.com";
  } catch (_) {
    return false;
  }
}

// parse 時点では deck.gl UMD 未ロードのエンジン（OpenLayers/Leaflet）があるため、
// Tile3DLayer 生成直前に SimpleMeshLayer クラスを補う。parseDeckTile3dOpts が
// 作った _subLayerProps.mesh 入れ物へ1度だけ入れ、以後の sync で props 関数群を
// 再生成しない（同一 class 参照なら deck の差分検出でタイルセット再読込を避けられる）。
export function applyI3sMeshSubLayerType(deckProps, deckApi = window.deck) {
  const meshProps = deckProps?._subLayerProps?.mesh;
  if (meshProps && !meshProps.type && deckApi?.SimpleMeshLayer) meshProps.type = deckApi.SimpleMeshLayer;
  return deckProps;
}

// ドレープ対象レイヤー集合 → deck レイヤー配列。
//   rasterItems: xyz/wms/wmts/base の .kasc アイテム（ベースマップを含む場合は先頭に）
//   vectorItems: _geojson を持つベクター .kasc アイテム
// layers の配列順 = 描画順（後ろほど terrain カバー上で前面に出る）
export function buildDeckDrapeLayers(deck, { rasterItems = [], vectorItems = [], baseUrl = "" } = {}) {
  const layers = [];
  rasterItems.forEach((item, i) => {
    const url = deckDrapeTileUrl(item, baseUrl);
    if (!url) return;
    const o = item.opts || {};
    const opts = {
      id: `drape-raster-${i}`,
      data: url,
      tileSize: Number(o.tilesize) || 256,
      minZoom: Number(o.minzoom ?? o.minimumlevel) || 0,
      maxZoom: Number(o.maxzoom ?? o.maximumlevel) || 19,
      // XYZ のドレープ既定 0.8 は Cesium 版 drapeProviders と同じ
      opacity: o.opacity !== undefined ? Number(o.opacity) : 0.8,
      extensions: [new deck._TerrainExtension()],
      renderSubLayers: props => {
        const b = props.tile?.bbox;
        if (!props.data || !b) return null;
        return new deck.BitmapLayer(props, {
          data: null,
          image: props.data,
          bounds: [b.west, b.south, b.east, b.north],
        });
      },
    };
    const bbox = String(o.bbox || "").split(",").map(Number);
    if (bbox.length === 4 && bbox.every(Number.isFinite)) opts.extent = bbox;
    layers.push(new deck.TileLayer(opts));
  });
  vectorItems.forEach((item, i) => {
    const features = drapeVectorFeatures(item);
    if (!features.length) return;
    const o = item.opts || {};
    layers.push(new deck.GeoJsonLayer({
      id: `drape-vector-${i}`,
      data: { type: "FeatureCollection", features },
      filled: true,
      stroked: true,
      pointType: "circle",
      pointRadiusUnits: "pixels",
      pointRadiusMinPixels: 2,
      getPointRadius: 5,
      lineWidthUnits: "pixels",
      lineWidthMinPixels: 1,
      getFillColor: f => featureDeckStyle(item, f).fill,
      getLineColor: f => featureDeckStyle(item, f).stroke,
      getLineWidth: f => featureDeckStyle(item, f).width,
      opacity: o.opacity !== undefined ? Number(o.opacity) : 1,
      extensions: [new deck._TerrainExtension()],
    }));
  });
  return layers;
}
