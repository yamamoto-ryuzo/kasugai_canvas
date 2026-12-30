// KASUGAI Canvas — MapLibre フロント
// .kasc プレイヤーモード: projects/<id>/ の .kasc+canvas_data/ を MapLibre GL で再生する
import * as maplibregl from "https://cdn.jsdelivr.net/npm/maplibre-gl@6.23.0/dist/maplibre-gl.mjs";
import { loadKascProject, NON_LAYER_TYPES, parseKasc, resolveKascUrl, camToZoom, zoomToCamHeightView, heightToViewZoom, viewZoomToHeight, groundCenterFromCam, camFromGroundCenter, parseUrlView, hasUrlView, writeUrlView, geojsonExtent, splitKascTitle, appendGroupedTitleOptions, syncBasemapList, sanitizeAttributionFragment, layerAttribution, loadKascInfoContent, buildWmsTileTemplate, wmsLegendEntries, buildWmtsTileTemplate, rewriteKascVisibility, rewriteKascLineVisibility, rewriteKascLineOpt, themeShowSet, kascTitleInTheme, normKascTitle, fillThemeSelect, loadKascBookmarks, parseQgisBookmarksXml, qgisBookmarkToCam, downloadQgisBookmarksXml, downloadKascCamLines, projectsBaseUrl, applyPanelTitle, defaultPointRadius, cssColorAlpha, markerSymbolSpec, togeojsonIconSpec, kascOptOn, parseImageOverlay, kascScaleZoomRange, applyKascGroupStates, setAllLayerGroupsExpanded, parseKascPluginLine } from "../shared/kasc.js";
import { queryWmsFeatureInfos, wmsDegWindow } from "../shared/wms-featureinfo.js";
import { initI18n, t, applyI18n } from "../shared/i18n.js";
import { createKascPortal } from "../shared/portal.js";
import { syncLizmapBasemapButton } from "../shared/lizmap-link.js";
import { compileWhereExpression } from "../shared/where-eval.js";
import { kascTimeSpec, collectTimeValues, featureInTime, timeKey, buildKascTimeControl } from "../shared/kasc-time.js";
import { createKascFlyPaths } from "../shared/fly-kasc.js";
import { backendUrl, fetchProxyTemplateUrl } from "../shared/backend.js";
import { loadVectorItem, isViewportQueryItem, probeQmlSidecar, compileEmbeddedStyle, gpkgStyleRegistry } from "../shared/vector-load.js";
import { diagnoseHubLayerError } from "../shared/hub-diag.js";
import { createMinimap } from "../shared/minimap.js";
import { initGeoTools2d } from "../shared/geo-tools-2d.js";
import { mountSunControls } from "../shared/sun-time.js";
import { scaleNiceFloor } from "../shared/scale-nice.js";
import { createAttrWidget, renderAttrContent, attrEntriesFromProps, qmlFieldMetaFor } from "../shared/attr-widget.js";
import { initAiChat, hasBackendFeature } from "../shared/ai-chat.js";
import { createPlayerApi } from "../shared/player-api.js";
import { configureLive, configureFollow, liveUpdate, liveNotifyCamera, liveNotifySelection, liveWritebackEntries, liveQueryFeatures } from "../shared/live.js";
import { mountLivePanel, syncLivePanel } from "../shared/live-panel.js";
import { mountEngineSwitcher } from "../shared/engine-switch.js";
import { matchSessionState, bindSessionState, applySessionState, sessionBootView, sessionInspectorFor, markSessionKascBase } from "../shared/session-state.js";
import { initNavTools } from "../shared/nav-tools.js";
import { coordPins } from "../shared/coord-pins.js";
import { formatLatLng } from "../shared/coords-format.js";
import { installLocalCrsUI } from "../shared/coords-local.js";
import { initPrint, compositeCanvases } from "../shared/print.js";
import { initUiConfig } from "../shared/ui-config.js";

import { stripPmtilesScheme, pmtilesProtocolUrl, readPmtilesArchive, mvtStyle } from "../shared/mvt.js";
import { groundDeckTileset } from "../shared/deck-ground.js";
import { buildDeckDrapeLayers, invalidateDeckTerrainCovers, isGoogle3dTilesUrl, withGoogleTileKey, ensureGoogleTileKeyFetch, parseDeckTile3dOpts, applyI3sMeshSubLayerType, ensureI3sLoader, deckWantsI3s, ensureCesiumIonLoader, deckWantsCesiumIon } from "../shared/deck-drape.js";
import { qmlLegendSwatchDataUrl, defaultVectorLegendSpec, installLayerVisibilityResolver, installExprFeatureResolver, bakeQmlLabels, maplibreApplyQml, setMapScaleGetter, setQgisProjectVariables } from "../shared/qml-2d.js";
import { shapeburstDistanceCanvas, projectPolysWebMercator } from "../shared/qml-style.js";
import { renderLayerLegendPicker } from "../shared/legend-tab.js";
import { createPanelHost, attachPanelApi } from "../shared/plugin-panels.js";
import { renderLayerView, bindLayerView } from "../shared/layer-view.js";
import { installStoragePluginSupport } from "../shared/plugin-storage.js";
import {
  SEL_PROP, SEL_FILL_ALPHA, SEL_LINE_WIDTH, SEL_POINT_RADIUS, SEL_POINT_OUTLINE,
  getSelectionColor, tagSelectionFeature, initSelectionUI,
} from "../shared/selection.js";
import { pointInFeature, isWorldMaskedGeom, logicalPickGeom } from "../shared/spatial-ops.js";

await initI18n();
applyI18n();

const VECTOR_TYPES = new Set(["geojson", "layer", "geoparquet", "parquet", "flatgeobuf", "fgb", "gpkg", "geopackage", "csv", "tsv", "duckdb", "sql", "ogrsql", "kml", "kmz", "gpx", "czml", "topojson", "esrijson", "arcgis", "geojsonl", "ndjson", "jsonl", "geojsonseq", "fgseq", "geojson-seq", "wkt", "wkb", "igc", "polyline", "gml", "wfs", "shp", "shapefile"]);
// ⏷フィルタ編集の対象（where= またはクエリ全文の再読み込みが効く形式）
const QUERY_TYPES = new Set(["gpkg", "geopackage", "duckdb", "sql", "ogrsql"]);
// ogrsql: 行の FROM 名を、読み込み済みレイヤーの GeoJSON(item._geojson)へ
// 照合するフック。タイトル(正規化・最終セグメント)一致で返し、
// 無ければ null → vector-load 側のファイルパス/QGIS 解決へフォールバック
const vectorHooks = {
  resolveLayer: async name => {
    const n = normKascTitle(name || "");
    for (const e of layerEntries) {
      const it = e?.item;
      if (!it) continue;
      const t = normKascTitle(it.title || "");
      if (t !== n && t.split("/").pop() !== n) continue;
      if (it._geojsonViewportSource || it._geojson) return it._geojsonViewportSource || it._geojson;
      // タイトル一致したが読み込み未完了の場合はソース URL を直接再デコード
      // (sql/ogrsql の item.url はクエリ本文なので対象外)
      if (it.url && it.type !== "sql" && it.type !== "ogrsql") {
        return (await loadVectorItem(it, lastBaseUrl, null)).geojson;
      }
    }
    return null;
  },
};


const panel = {
  project: document.querySelector("#project-select"),
  layers: document.querySelector("#layers"),
  basemap: document.querySelector("#basemap-ctl"),
  basemapSelect: document.querySelector("#basemap-select"),
  cams: document.querySelector("#cams"),
  camsImportFile: document.querySelector("#cams-import-file"),
  camsImportCamFile: document.querySelector("#cams-import-cam-file"),
  legends: document.querySelector("#legends"),
  infoLink: document.querySelector("#info-link"),
  unsupported: document.querySelector("#unsupported"),
  searchInput: document.querySelector("#search-input"),
  searchResults: document.querySelector("#search-results"),
  attrContent: document.querySelector("#attr-content"),
};

const mapQuery = new URLSearchParams(location.search);
const mapZoomSnap = Number(mapQuery.get("zoomsnap"));
const mapZoomSnapOffset = Number(mapQuery.get("zoomsnapoffset"));
const map = new maplibregl.Map({
  container: "map",
  // glyphs は QML <labeling> の symbol レイヤが必要とするフォント PBF。
  // openmaptiles の Noto Sans は日本語を含む(demotiles.maplibre.org は非CJK)
  style: { version: 8, glyphs: "https://fonts.openmaptiles.org/{fontstack}/{range}.pbf", sources: {}, layers: [] },
  // CJK 文字はリモート glyph PBF を参照せずローカルフォントで描く
  // (glyph サーバの非対応コードポイントで描画エラーになるのを防ぐ)
  localIdeographFontFamily: "sans-serif",
  center: [139.767, 35.681],
  zoom: 10,
  ...(mapQuery.has("zoomsnap") && Number.isFinite(mapZoomSnap) && mapZoomSnap >= 0
    ? { zoomSnap: mapZoomSnap } : {}),
  ...(mapQuery.has("zoomsnapoffset") && Number.isFinite(mapZoomSnapOffset)
    ? { zoomSnapOffset: mapZoomSnapOffset } : {}),
  attributionControl: false, // 出典は Cesium 版と同型の右下オーバーレイで表示
});
// 標準 NavigationControl（拡縮・方位）は使わず、右上の
// ナビゲーションツールバー（OpenLayers/Cesium 版と同型）で代替する
window.kascMap = map; // デバッグ/外部連携用参照（他エンジンと同じ公開範囲）

// 地物(GeoJSON Feature)の範囲へ移動。属性一覧・属性タブの行クリックで共通使用
function focusFeatureExtent(feature) {
  const env = geojsonExtent({ type: "FeatureCollection", features: [feature] });
  if (env) map.fitBounds([[env.west, env.south], [env.east, env.north]], { padding: 80, maxZoom: 18 });
}

// 全レイヤのデータ範囲（item._env）の合範囲へ fit する。
// 範囲が取れなければ false を返す。プロジェクト初期表示と ⌂ ボタンで共用
function fitDataExtent({ padding = 40, maxZoom = 17, duration = 0 } = {}) {
  let env = null;
  for (const { item } of layerEntries) {
    if (!item._env) continue;
    env = env
      ? [Math.min(env[0], item._env.west), Math.min(env[1], item._env.south), Math.max(env[2], item._env.east), Math.max(env[3], item._env.north)]
      : [item._env.west, item._env.south, item._env.east, item._env.north];
  }
  if (!env) return false;
  map.fitBounds(env, { padding, maxZoom, duration });
  return true;
}

// 「属性テーブル」ボトムシート（Cesium 版 vector-attr-widget と同等）。
// レイヤ id は layerEntries のインデックス
const attrWidget = createAttrWidget({
  listLayers: () => layerEntries
    .map((entry, i) => ({ id: String(i), title: splitKascTitle(entry.item.title).title || entry.item.title || entry.item.url, entry }))
    .filter(o => VECTOR_TYPES.has(o.entry.item.type)),
  getFeatures: async entry => {
    const item = entry.item;
    // bbox=auto・:bbox 等の表示範囲連動クエリ系は _geojson が表示中範囲分のみ
    // なので、属性一覧は bounds なしの全件読込にする(Cesium 版の全件クエリと同等)
    if (isViewportQueryItem(item)) {
      const { geojson } = await loadVectorItem(item, lastBaseUrl, null, vectorHooks);
      return { features: geojson?.features || [] };
    }
    // `| off` で未読込のレイヤは選択時に読み込む（表示状態は変えない）
    if (entry.deferred) await ensureEntryLoaded(entry);
    if (entry.failed) throw new Error(entry.error || "load failed");
    return { features: item._geojson?.features || [] };
  },
  focusFeature: focusFeatureExtent,
  // 「フィルター反映」: 絞り込み行だけを描画ソースへ残す(表示限定)
  setMapFilter: async (layer, predicate) => {
    const item = layer.entry.item;
    item._attrMapFilter = predicate || null;
    if (item._geojson) map.getSource(layer.entry.sid)?.setData?.(applyClientWhere(item, item._geojson));
    syncDeckLayers(); // ドレープコピーの表示も同じ条件に合わせる
  },
  // SQL ダイアログの「レイヤフィルタ」: ⏷ 編集と同じ where=/クエリ書換え経路
  applyLayerFilter: async (layer, value) => {
    await applyEntryQueryFilter(layer.entry, value);
    return true;
  },
  // SELECT 実行時の FROM 名解決(ogrsql: 行と同じフック)
  resolveLayer: vectorHooks.resolveLayer,
  getBaseUrl: () => lastBaseUrl,
});
// 「選択中のレイヤ属性一覧」: 属性タブに記録された地物のレイヤ(または直前の選択)で開く
document.querySelector("#attr-widget-open")?.addEventListener("click", () => {
  attrWidget.open(panel.attrContent?.dataset.layerId || null);
});

// 登録済み .kasc レイヤ/ソースの id（GeoJSON は fill/line/circle の3枚を一括管理）
let managedLayers = [];
let currentBaseEntries = [];
let managedSources = [];
// 現在プロジェクトのレイヤーエントリ（表示範囲連動の再クエリ用）
let layerEntries = [];
// QML 式 is_layer_visible('名前') を item.visible へ解決する(Cesium 版と同規則)
installLayerVisibilityResolver(() => layerEntries.map(e => e.item));
installExprFeatureResolver(() => layerEntries.map(e => e.item));
// QML 式変数 @map_scale → Web メルカトル解像度 ÷ 0.28mm = 縮尺分母。
// getZoom() は 512px 基準(正典-1)のため +1 して正典(256px 基準)へ換算する
// (mapViewToUrl の zoom と同規約。生値だと実縮尺の2倍を返してしまう)
setMapScaleGetter(() => {
  const lat = map.getCenter().lat;
  return (156543.03392 * Math.cos(lat * Math.PI / 180)) / Math.pow(2, map.getZoom() + 1) / 0.00028;
});
// 現在表示の地面 m/px。pointDisplacement は画面 mm 指定なので、
// 変位量・グルーピング距離を現在縮尺で度換算するために使う
function currentMetersPerPx() {
  const lat = map.getCenter().lat;
  return (156543.03392 * Math.cos(lat * Math.PI / 180)) / Math.pow(2, map.getZoom() + 1);
}
// メルカトル投影座標→画面 px の m/px。use_whole_shape=0 の ShapeburstFill の
// max_distance/blur_radius は画面 px 指定なので、投影座標の距離場画像へ
// 換算する mpp として返す(メルカトル m/px は緯度に依らず zoom のみで決まる)
function currentMercatorMpp() {
  return 156543.03392 / Math.pow(2, map.getZoom() + 1);
}

// markerCanvas/fill tile の画像を map.addImage で登録する。
// MapLibre 系は HTMLCanvasElement 非対応の版があるため
// ImageData({width,height,data}) 形式で登録する
function registerQmlImages(applied) {
  for (const [reg, opts] of [[applied?.icons, undefined], [applied?.fills, { pixelRatio: 2 }]]) {
    if (!reg) continue;
    for (const [id, cv] of reg) {
      try {
        if (map.hasImage(id)) continue;
        const c2d = cv.getContext?.("2d");
        const img = c2d ? c2d.getImageData(0, 0, cv.width, cv.height)
          : { width: cv.width, height: cv.height, data: cv };
        map.addImage(id, img, opts);
      } catch (e) { console.warn("addImage 失敗:", id, e); }
    }
  }
}

// QML pointCluster centerSymbol を MapLibre の style image として登録する。
// shared/qml-style.js の badgeCanvas(count) は @cluster_size を埋め込んだ
// canvas を返す。MapLibre クラスタ件数はズーム/範囲で動的に変わるため、
// 小さい件数は事前登録し、読み込まれたクラスタタイルの point_count は
// sourcedata ごとに scan して不足分だけ追加登録する。
function registerQmlClusterBadgeRenderer(item, sid, pointFeatureCount) {
  if (!item?._qml?.badgeCanvas) return null;
  const prefix = `${sid}-qmlcluster-badge-`;
  const seen = new Set();
  const registerCount = n => {
    n = Math.floor(Number(n));
    if (!Number.isFinite(n) || n < 2 || seen.has(n)) return;
    seen.add(n);
    try {
      const cv = item._qml.badgeCanvas(n);
      const id = `${prefix}${n}`;
      if (!cv || map.hasImage(id)) return;
      const ctx = cv.getContext?.("2d");
      if (!ctx) return;
      map.addImage(id, {
        width: cv.width,
        height: cv.height,
        data: ctx.getImageData(0, 0, cv.width, cv.height).data,
      });
    } catch (e) { console.warn("QML cluster badge 登録失敗:", n, e); }
  };
  // 実用上ほぼ全ての小規模クラスタを初回描画から表示できる範囲だけ先に登録。
  // これを超える件数は下記 scan で実際に生成された point_count だけを拾う
  for (let n = 2, end = Math.min(Math.max(pointFeatureCount || 0, 2), 64); n <= end; n++) registerCount(n);
  let scanScheduled = false;
  const scan = () => {
    scanScheduled = false;
    if (!map.getSource(sid)) {
      map.off("sourcedata", onSourceData);
      return;
    }
    let feats = [];
    try { feats = map.querySourceFeatures(sid) || []; } catch (_) { feats = []; }
    for (const f of feats) {
      const p = f?.properties || {};
      if (p.cluster || p.point_count != null) registerCount(p.point_count);
    }
  };
  const onSourceData = e => {
    if (e?.sourceId && e.sourceId !== sid) return;
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(scan);
  };
  map.on("sourcedata", onSourceData);
  scan();
  return {
    imageExpression: ["concat", prefix, ["to-string", ["get", "point_count"]]],
  };
}
// ShapeburstFill を MapLibre の fill-pattern ではなく image source として重ねる。
// fill-pattern は地物 bbox 基準へ変形できずタイル反復になるため、地物 bbox に
// 正確に貼る透明マスク付き距離場画像を fill の上・line の下へ挿入する。
// 1地物1ソースだと多数地物で MapLibre の source 数・GPU texture・レイヤ数が
// 線形増加するため、地物を空間的にグループ化し、グループの union bbox へ
// 各地物の距離場を投影位置で合成した集約 canvas を1ソースとして使う
// (上限 SHAPEBURST_MAX_SOURCES)。各地物の距離場は自身の形状で作ったものを
// その投影位置へ描くだけなので見た目は1地物1ソースと同等。地物数が上限以下
// なら全て単地物グループ=従来通り地物ごとのソースになる
const SHAPEBURST_MAX_SOURCES = 16;
// 集約 canvas の総ピクセル上限(GPU テクスチャメモリの暴走防止)
const SHAPEBURST_TOTAL_PX_CAP = 16_000_000;
// projectPolysWebMercator の逆変換。集約ソースの角座標は投影 union bbox
// から復元する(canvas 画素↔投影座標の線形対応を保つため lon/lat 直スキャンではなく
// メルカトル座標で bbox を持ち、ここで四隅だけ 4326 へ戻す)
function unprojectWebMercator(x, y) {
  const R = 6378137;
  return [x / R * 180 / Math.PI, (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI];
}
function addShapeburstImageOverlays(geojson, compiled, sid, beforeLid, item, zoomRange, lids, opas) {
  const extraSids = [];
  if (item) item._shapeburstRegen = null;
  if (!compiled?.evaluate || !beforeLid || !map.getLayer(beforeLid)) return extraSids;
  // 1) 地物ごとの距離場 canvas と投影 bbox を集める
  // use_whole_shape=0 の max_distance/blur_radius は画面 px 指定なので、
  // 投影座標→画面 px のメルカトル m/px を距離場生成へ渡す(zoomend で再生成)
  const mpp = currentMercatorMpp();
  const mppOpt = mpp > 0 ? { mpp } : undefined;
  const feats = [];
  for (const f of geojson?.features || []) {
    try {
      const gt = f?.geometry?.type || "";
      if (!/Polygon/.test(gt)) continue;
      const spec = f.__qmlSpec || compiled.evaluate(f.properties || {});
      const gp = spec?.fillParts?.length === 1 ? spec.fillParts[0]?.gradient : null;
      if (!gp?.shapeburst) continue;
      const rawPolys = gt === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      const proj = projectPolysWebMercator(rawPolys);
      const tile = shapeburstDistanceCanvas(proj, gp, mppOpt);
      if (!tile) continue;
      let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
      const scan = v => {
        if (!Array.isArray(v)) return;
        if (typeof v[0] === "number" && typeof v[1] === "number") {
          px0 = Math.min(px0, v[0]); px1 = Math.max(px1, v[0]);
          py0 = Math.min(py0, v[1]); py1 = Math.max(py1, v[1]);
        } else for (const q of v) scan(q);
      };
      scan(proj);
      if (!(px1 > px0) || !(py1 > py0)) continue;
      feats.push({ f, proj, gp, tile, px0, py0, px1, py1, cx: (px0 + px1) / 2, cy: (py0 + py1) / 2 });
    } catch (_) { /* 1地物の失敗でレイヤ全体を止めない */ }
  }
  if (!feats.length) return extraSids;
  // 2) グループ bbox の長軸方向を重心の中央値で再帰二分し、source 数を
  //    SHAPEBURST_MAX_SOURCES 以下へ抑える。分割できなくなれば打ち切り
  const groups = [feats];
  while (groups.length < SHAPEBURST_MAX_SOURCES) {
    let bi = -1, bn = 1;
    groups.forEach((g, i) => { if (g.length > bn) { bn = g.length; bi = i; } });
    if (bi < 0) break;
    const g = groups[bi];
    let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
    for (const j of g) {
      gx0 = Math.min(gx0, j.cx); gx1 = Math.max(gx1, j.cx);
      gy0 = Math.min(gy0, j.cy); gy1 = Math.max(gy1, j.cy);
    }
    const key = gx1 - gx0 >= gy1 - gy0 ? "cx" : "cy";
    g.sort((a, b) => a[key] - b[key]);
    groups.splice(bi, 1, g.slice(0, g.length >> 1), g.slice(g.length >> 1));
  }
  // 3) グループごとの集約 canvas サイズを決め、総ピクセル上限を超えたら一律縮小する
  const dims = groups.map(g => {
    let ux0 = Infinity, uy0 = Infinity, ux1 = -Infinity, uy1 = -Infinity;
    for (const j of g) {
      ux0 = Math.min(ux0, j.px0); uy0 = Math.min(uy0, j.py0);
      ux1 = Math.max(ux1, j.px1); uy1 = Math.max(uy1, j.py1);
    }
    const aspect = (ux1 - ux0) / Math.max(uy1 - uy0, 1e-9);
    // グループ内の地物が √n × √n の格子に並ぶ想定で、1地物あたり旧来の
    // 256px 相当を確保できる最長辺を目安にする
    const side = Math.min(1536, Math.max(256, 256 * Math.ceil(Math.sqrt(g.length))));
    const W = aspect >= 1 ? side : Math.max(32, Math.round(side * aspect));
    const H = aspect >= 1 ? Math.max(32, Math.round(side / aspect)) : side;
    return { ux0, uy0, ux1, uy1, W, H };
  });
  const totalPx = dims.reduce((s, d) => s + d.W * d.H, 0);
  if (totalPx > SHAPEBURST_TOTAL_PX_CAP) {
    const s = Math.sqrt(SHAPEBURST_TOTAL_PX_CAP / totalPx);
    for (const d of dims) { d.W = Math.max(64, Math.round(d.W * s)); d.H = Math.max(64, Math.round(d.H * s)); }
  }
  // 4) 集約 canvas へ各地物の距離場を投影位置へ描き、1 image source + raster layer にする
  const regenGroups = [];
  groups.forEach((g, gi) => {
    try {
      const d = dims[gi];
      let cv = g[0].tile;
      if (g.length > 1) {
        cv = document.createElement("canvas");
        cv.width = d.W; cv.height = d.H;
        const ctx = cv.getContext("2d");
        const uw = d.ux1 - d.ux0, uh = d.uy1 - d.uy0;
        for (const j of g) {
          ctx.drawImage(j.tile,
            (j.px0 - d.ux0) / uw * d.W, (d.uy1 - j.py1) / uh * d.H,
            (j.px1 - j.px0) / uw * d.W, (j.py1 - j.py0) / uh * d.H);
        }
      }
      const [west, north] = unprojectWebMercator(d.ux0, d.uy1);
      const [east, south] = unprojectWebMercator(d.ux1, d.uy0);
      const srcid = `${sid}-shapeburst-src-${gi}`;
      regenGroups.push({ srcid, coords: [[west, north], [east, north], [east, south], [west, south]], d, feats: g });
      const lid = `${sid}-shapeburst-${gi}`;
      map.addSource(srcid, {
        type: "image",
        url: cv.toDataURL(),
        coordinates: [[west, north], [east, north], [east, south], [west, south]],
      });
      const def = {
        id: lid, type: "raster", source: srcid,
        paint: { "raster-opacity": 1 },
        layout: { visibility: item.visible ? "visible" : "none" },
      };
      if (zoomRange) { def.minzoom = zoomRange.minzoom; def.maxzoom = zoomRange.maxzoom; }
      map.addLayer(applyVisZoom(def, item), beforeLid);
      lids.push(lid);
      opas.set(lid, { prop: "raster-opacity", base: 1 });
      extraSids.push(srcid);
    } catch (_) { /* 1グループの失敗で他グループを止めない */ }
  });
  // ズーム追随用の再生成レコード(rebakeShapeburstZoom が updateImage で差し替える)。
  // mppDep=false(全地物 use_whole_shape=1 かつ blur 無し)ならズーム不変のため保持しない
  item._shapeburstRegen = regenGroups.length && feats.some(j => !j.gp?.useWholeShape || (Number(j.gp?.blurRadiusPx) > 0))
    ? { mpp, compiled, groups: regenGroups } : null;
  return extraSids;
}
// ShapeburstFill image overlay のズーム追随: use_whole_shape=0 の
// max_distance/blur_radius は画面 px 指定なので、ズーム確定時に m/px が 5% 以上
// 変わっていれば地物距離場を再生成して image source へ updateImage する
function rebakeShapeburstZoom() {
  const mpp = currentMercatorMpp();
  if (!(mpp > 0)) return;
  for (const entry of layerEntries) {
    const regen = entry.item?._shapeburstRegen;
    if (!regen?.groups?.length) continue;
    if (regen.mpp > 0 && Math.abs(mpp - regen.mpp) / regen.mpp <= 0.05) continue;
    try {
      const mppOpt = { mpp };
      for (const g of regen.groups) {
        const src = map.getSource(g.srcid);
        if (!src?.updateImage) continue;
        const gpOf = j => {
          try {
            const spec = j.f.__qmlSpec || regen.compiled.evaluate(j.f.properties || {});
            const gp = spec?.fillParts?.length === 1 ? spec.fillParts[0]?.gradient : null;
            return gp?.shapeburst ? gp : null;
          } catch (_) { return null; }
        };
        let cv = null;
        if (g.feats.length === 1) {
          const gp = gpOf(g.feats[0]);
          cv = gp ? shapeburstDistanceCanvas(g.feats[0].proj, gp, mppOpt) : null;
        } else {
          cv = document.createElement("canvas");
          cv.width = g.d.W; cv.height = g.d.H;
          const ctx = cv.getContext("2d");
          const uw = g.d.ux1 - g.d.ux0, uh = g.d.uy1 - g.d.uy0;
          for (const j of g.feats) {
            const gp = gpOf(j);
            const t = gp ? shapeburstDistanceCanvas(j.proj, gp, mppOpt) : null;
            if (!t) continue;
            ctx.drawImage(t,
              (j.px0 - g.d.ux0) / uw * g.d.W, (g.d.uy1 - j.py1) / uh * g.d.H,
              (j.px1 - j.px0) / uw * g.d.W, (j.py1 - j.py0) / uh * g.d.H);
          }
        }
        if (cv) src.updateImage({ url: cv.toDataURL(), coordinates: g.coords });
      }
      regen.mpp = mpp;
    } catch (_) { /* 再生成失敗時は旧画像のまま維持 */ }
  }
}

// simplestyle marker-symbol の画像値(Maki ID/URL)を白抜き PNG にラスタライズして
// map.addImage へ登録する(1文字値は text-field で描くため対象外)。
// 登録名は icon-image 式 `kasc-ssym-<生値>` と一致させる
async function registerSsImages(geojson) {
  const jobs = [];
  const seen = new Set();
  for (const f of geojson?.features || []) {
    const raw = String(f?.properties?.["marker-symbol"] ?? "").trim();
    const sym = markerSymbolSpec(raw);
    if (!sym || sym.kind === "text" || seen.has(raw)) continue;
    seen.add(raw);
    jobs.push((async () => {
      try {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = sym.url;
        await img.decode();
        const cv = document.createElement("canvas");
        cv.width = 40; cv.height = 40;
        const g = cv.getContext("2d");
        g.drawImage(img, 0, 0, 40, 40);
        // アルファを保ったまま白化(source-in)してバッジ上に白アイコンを近似
        g.globalCompositeOperation = "source-in";
        g.fillStyle = "#ffffff";
        g.fillRect(0, 0, 40, 40);
        const name = `kasc-ssym-${raw}`;
        if (!map.hasImage(name)) {
          map.addImage(name, { width: 40, height: 40, data: g.getImageData(0, 0, 40, 40).data });
        }
      } catch (e) { console.warn("marker-symbol 画像の読み込みに失敗:", sym.url, e?.message || e); }
    })());
  }
  return Promise.all(jobs);
}
// togeojson(KML) icon の画像 URL を 32px へ正規化して map.addImage へ登録する
// (KML icon-scale=1 → 32px 基準と合わせるため自然サイズではなく32pxへ揃える)。
// 登録名は icon-image 式 `kasc-tgicon-<URL>` と一致させる
async function registerTgIcons(geojson) {
  const jobs = [];
  const seen = new Set();
  for (const f of geojson?.features || []) {
    const url = String(f?.properties?.icon ?? "").trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    jobs.push((async () => {
      try {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = url;
        await img.decode();
        const cv = document.createElement("canvas");
        cv.width = 32; cv.height = 32;
        const g = cv.getContext("2d");
        g.drawImage(img, 0, 0, 32, 32);
        const name = `kasc-tgicon-${url}`;
        if (!map.hasImage(name)) {
          map.addImage(name, { width: 32, height: 32, data: g.getImageData(0, 0, 32, 32).data });
        }
      } catch (e) { console.warn("icon の読み込みに失敗:", url, e?.message || e); }
    })());
  }
  return Promise.all(jobs);
}
// ローダ由来の生 GeoJSON へ QML スタイルを焼き直す。
// viewport 再クエリ・フィルタ再読込などで __kasc_* プロパティを持たない
// データが _geojson を置き換えた後に必ず通す共通経路
function bakeEntryQml(item, geojson) {
  if (!item?._qml || !geojson) return;
  try { registerQmlImages(maplibreApplyQml(geojson, item._qml, { metersPerPx: currentMetersPerPx() })); }
  catch (e) { console.warn("QML 再適用に失敗:", item.title, e); }
}
// QML <labeling> は is_layer_visible で他レイヤーの表示状態を参照し得るため、
// 表示切替のたびに全ラベル付きエントリの __kasc_label を焼き直してソースを更新する
function refreshQmlLabels() {
  for (const entry of layerEntries) {
    const item = entry.item;
    if (!item?._qml?.labelFor || !entry.sid || !item._geojson) continue;
    // bufferNoFill ラベルは canvas ラスタライズされ labelIcons へ入るため、
    // 再焼き込みごとに map.addImage へ登録する
    const labelIcons = new Map();
    bakeQmlLabels(item._geojson, item._qml, labelIcons);
    registerQmlImages({ icons: labelIcons });
    map.getSource(entry.sid)?.setData?.(applyClientWhere(item, item._geojson));
  }
}
// QML の @map_scale 連動: ズーム確定ごとに __kasc_* 焼き込みプロパティと
// アイコン/パターン画像を現在縮尺で再評価してソースへ反映する。
// レイヤー定義(kinds)は __kasc_* 参照のデータ駆動のため再生成不要
function rebakeQmlScaleStyles() {
  for (const entry of layerEntries) {
    const item = entry.item;
    const needsRebake = item?._qml?.scaleDependent || item?._qml?.screenUnitTemplated || item?._qml?.cluster?.kind === "displacement";
    if (!needsRebake || !item._geojson || !entry.sid) continue;
    const gj = item._geojson;
    for (const f of gj.features || []) {
      const p = f.properties || (f.properties = {});
      for (const k of Object.keys(p)) if (k.startsWith("__kasc_")) delete p[k];
    }
    let applied;
    try { applied = maplibreApplyQml(gj, item._qml, { metersPerPx: currentMetersPerPx() }); }
    catch (e) { console.warn("@map_scale 再評価に失敗しました:", e); continue; }
    registerQmlImages(applied);
    map.getSource(entry.sid)?.setData?.(applyClientWhere(item, gj));
  }
}
map.on("zoomend", rebakeQmlScaleStyles);
map.on("zoomend", rebakeShapeburstZoom);
let lastBaseUrl = "";
// ?kasc= で読み込んだ .kasc の URL。設定中は URL 書き換え時に
// project= を書かず ?kasc= を維持する(実プロジェクト選択で空に戻る)
let lastKascUrl = "";
let currentProjectId = "";
// .kasc の view: 行で宣言された目的別プリセット
// {name, desc, img, cam, base, layers[], styles{}, wheres{}, line}[]。
// ポータル画面のカードへ展開する(theme: の発展形。フィルタ・カメラ・背景を含む)
const inspectorViews = [];
// .kasc の html: 行で宣言されたポータル HTML セクション {title, spec, line}[]
const inspectorHtmlSections = [];
// .kasc の news: 行で宣言されたお知らせフィード {src, limit, title, line}[](#128)
const inspectorNews = [];
// .kasc の link: 行で宣言された外部リンクカード {name, url, desc, img, line}[]
const inspectorLinks = [];
// ポータルのカード宣言順リスト {kind:"view"|"link", entry}[]
const inspectorPortalCards = [];
// portal: 行の宣言 {enabled, title, open}。null=行なし
let inspectorPortalSpec = null;
// title: 行のパネルタイトル(ポータル見出しのフォールバックに使う)。null=行なし
let inspectorPanelTitle = null;
// 適用中のビュー名と、適用前スナップショット(ビュー解除で復元)
let activeViewName = null;
let viewSnapshot = null;
// 起動時ポータル自動表示の管理(プロジェクト読込ごとに1回)
let portalAutoOpened = false;
// canvas_data/ 等の .kasc 相対参照 → URL(Cesium 版 resolveProjectUrl 相当)
const resolveProjectUrl = url => resolveKascUrl(url, lastBaseUrl);
// URL ハッシュの初期ビューは最初の loadProject で一度だけ適用する
// （プロジェクト切替時はそのプロジェクトの cam/範囲へ移動する既存挙動を維持）
let urlViewConsumed = false;

// MapLibre ビュー ⇄ URL パラメータ（Cesium 規約: pitch は直下=-90・水平=0、heading は北=0・時計回り）
// height は正典 height(m)。⇄ 表示ズームの換算は実キャンバス高＋正典 FOV(60°)の
// heightToViewZoom/viewZoomToHeight で行う。MapLibre のネイティブ zoom は 512px
// 基準のため、正典(256px 基準)との間で書き出し +1・読み込み -1 する。
// bearing は heading と同規約（北=0・時計回り）で符号反転しない
const mapCanvasH = () => map.getCanvas()?.clientWidth || 512;
function mapViewToUrl() {
  const c = map.getCenter(); // 地面注視点（画面中心の地面交点）
  const zoom = map.getZoom() + 1;
  const pitch = map.getPitch() - 90;   // 正典 pitch
  const heading = map.getBearing();    // 正典 heading（同規約）
  const slant = viewZoomToHeight(c.lat, zoom, mapCanvasH());
  // 正典 lat/lon/height はカメラ位置: 注視点 + 正典姿勢から逆算する
  const cam = camFromGroundCenter({ latitude: c.lat, longitude: c.lng }, pitch, heading, slant);
  return {
    latitude: cam.latitude,
    longitude: cam.longitude,
    zoom,
    height: cam.height,
    pitch,
    heading,
  };
}

function urlViewToMapOptions(v) {
  const gc = groundCenterFromCam(v); // pitch は座標計算にのみ使用
  return {
    center: [gc.longitude, gc.latitude],
    zoom: (Number.isFinite(v.height) ? heightToViewZoom(gc.latitude, v.height, mapCanvasH())
      : (Number.isFinite(v.zoom) ? v.zoom : camToZoom(v))) - 1,
    bearing: Number.isFinite(v.heading) ? v.heading : 0,
    pitch: Number.isFinite(v.pitch) ? Math.max(0, Math.min(60, v.pitch + 90)) : 0,
  };
}

// アドレスバーのハッシュ書き換え（再読み込み不要）からの復元。Cesium 版 applyUrlCamera と同じ挙動
function applyUrlView() {
  const v = parseUrlView();
  if (hasUrlView(v)) map.flyTo(urlViewToMapOptions(v));
}
window.addEventListener("popstate", applyUrlView);
window.addEventListener("hashchange", applyUrlView);

// 表示範囲 → {ranges:[{west,east}], south, north}（日付変更線またぎ対応）
function getViewBounds() {
  try {
    const b = map.getBounds();
    const norm = d => { const x = ((d + 180) % 360 + 360) % 360 - 180; return x === -180 ? 180 : x; };
    const west = norm(b.getWest()), east = norm(b.getEast());
    const south = Math.max(-89.9, Math.min(89.9, b.getSouth()));
    const north = Math.max(-89.9, Math.min(89.9, b.getNorth()));
    const ranges = west === east ? [{ west: -180, east: 180 }]
      : west < east ? [{ west, east }]
      : [{ west, east: 180 }, { west: -180, east }];
    return { ranges, south, north };
  } catch (_) { return null; }
}

function removeManaged() {
  for (const id of managedLayers) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  for (const id of managedSources) {
    if (map.getSource(id)) map.removeSource(id);
  }
  managedLayers = [];
  managedSources = [];
  deckDefs.clear();
  syncDeckLayers();
}

// ---- deck.gl（3dtiles: 行専用・初回利用時にCDNから遅延ロード） ----
// 軽量プレイヤー維持のため 3dtiles を含む .kasc の時だけ読み込む
const DECK_CDN = "https://cdn.jsdelivr.net/npm/deck.gl@9.4.2/dist.min.js";
let deckLoadPromise = null;
function loadDeck() {
  if (window.deck) return Promise.resolve(window.deck);
  if (!deckLoadPromise) {
    deckLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = DECK_CDN;
      s.crossOrigin = "anonymous";
      s.onload = () => (window.deck ? resolve(window.deck) : reject(new Error("deck.gl が初期化されませんでした")));
      s.onerror = () => { deckLoadPromise = null; reject(new Error("deck.gl の読み込みに失敗しました")); };
      document.head.append(s);
    });
  }
  return deckLoadPromise;
}

let deckOverlay = null;          // MapLibreOverlay コントロール
const deckDefs = new Map();      // lid("deck-N") → { item, url, opacity, pointSize }
// 3D Tiles ドレープ設定（deck.gl TerrainExtension。
// Cesium 版のドレープ対象地形=3D Tiles（drape-terrain-tiles3d・
// basemap-drape-3dtiles・drape-xyz/​geojson-tiles3d）に相当）
const drapeTiles3d = { enabled: true, basemap: true, xyz: true, vector: true, google: false };
// ソース/レイヤ id の採番。並列ロードで managedSources.length を読むと
// 全ジョブ同じ値になるため、単調増加カウンタで一意にする(リセットしない)
let sidSeq = 0;

async function ensureDeckOverlay() {
  const deck = await loadDeck();
  if (deckOverlay) return deckOverlay;
  const Overlay = deck.MapLibreOverlay || deck.MapboxOverlay;
  if (!Overlay) throw new Error("deck.gl の MapLibreOverlay が見つかりません");
  try {
    deckOverlay = new Overlay({ interleaved: true, layers: [] });
    map.addControl(deckOverlay);
  } catch (err) {
    console.warn("deck overlay (interleaved) 失敗 → overlaid で再試行:", err);
    deckOverlay = new Overlay({ interleaved: false, layers: [] });
    map.addControl(deckOverlay);
  }
  window.kascDeckOverlay = deckOverlay; // デバッグ/外部連携用参照（kascMap と同じ公開範囲）
  // 立体を眺められるよう最大ピッチを緩和（既定60では3D Tilesが見づらい）
  try { if (map.getMaxPitch() < 70) map.setMaxPitch(85); } catch (_) {}
  return deckOverlay;
}

// 可視の 3dtiles が1枚でもある時だけドレープを有効化する
// （地形ソースが無いと drape 先が存在しない）
function deckDrapeActive() {
  if (!drapeTiles3d.enabled) return false;
  for (const def of deckDefs.values()) if (def.item.visible !== false && (drapeTiles3d.google || !isGoogle3dTilesUrl(def.url))) return true;
  return false;
}

// ドレープ対象（選択中ベースマップ + 表示中 XYZ/ベクターレイヤー）を収集する。
// 戻り値の配列順は terrain カバーへの描画順（後ほど前面）
function collectDrapeItems() {
  const rasterItems = [], vectorItems = [];
  if (drapeTiles3d.basemap) {
    const base = currentBaseEntries[Number(panel.basemapSelect?.value ?? 0)]?.item;
    if (base?.url) rasterItems.push(base);
  }
  // layerEntries は .kasc 順（先頭=最前面）。カバー内では後描きが上に出るため逆順に積む
  for (const e of [...layerEntries].reverse()) {
    const it = e.item;
    if (it.visible === false || it.type === "3dtiles") continue;
    if (VECTOR_TYPES.has(it.type)) {
      if (drapeTiles3d.vector && it._geojson?.features?.length) vectorItems.push(it);
    } else if (drapeTiles3d.xyz && it.url) {
      rasterItems.push(it);
    }
  }
  return { rasterItems, vectorItems };
}

// deckDefs から毎回レイヤ実体を再構成する（id 同一ならタイルセットは再読込されない）
function syncDeckLayers() {
  if (!deckOverlay || !window.deck) return;
  const deck = window.deck;
  const layers = [];
  const drapeOn = deckDrapeActive();
  // deckDefs は追加完了順に並ぶため、.kasc 行順(_idx)で描画順を揃える
  for (const [lid, def] of [...deckDefs.entries()].sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0))) {
    const opts = {
      id: lid,
      // 非表示レイヤーは tileset.json 自体を取得しない（Cesium 版の遅延方針に合わせる）
      data: def.item.visible !== false && !def.zoomHidden ? def.url : null,
      visible: def.item.visible !== false && !def.zoomHidden,
      opacity: def.opacity,
      // ドレープ有効時は 3D Tiles を地形ソース化する（drape レイヤーの貼り付け先）
      operation: drapeOn && (drapeTiles3d.google || !isGoogle3dTilesUrl(def.url)) ? "terrain+draw" : "draw",
      pickable: true,
      onClick: info => {
        try {
          const props = info?.object?.properties;
          if (!props) return;
          window.switchPanelTab?.("attr");
          renderAttrContent(panel.attrContent, [{ title: def.item?.title, entries: attrEntriesFromProps(props, qmlFieldMetaFor(def.item), "wms") }]);
        } catch (_) {}
      },
      onTilesetLoad: tileset => {
        try {
          const c = tileset?.cartographicCenter;
          if (Array.isArray(c) && !def.item._env) def.item._center = [c[0], c[1]];
          def.tileset = tileset;
          regroundDeckDef(def);
        } catch (_) {}
      },
      // タイル単位の取得/デコード失敗を可視化（黙って落ちると原因追跡不能のため）
      onTileError: (tile, url, message) => {
        console.warn(`3dtiles タイル読込失敗 (${def.item?.title || lid}): ${url} ${message || ""}`);
      },
      // tileset.json 自体の失敗・レイヤー内部エラーも黙殺しない。
      // true を返して deck 側へ handled とし、地図全体の描画は継続する
      onError: error => {
        console.warn(`3dtiles レイヤーエラー (${def.item?.title || lid}):`, error?.message || error);
        return true;
      },
    };
    if (def.pointSize) opts.pointSize = def.pointSize;
    if (def.loaderObj) opts.loader = def.loaderObj;
    if (deckWantsI3s(def.item?.opts)) applyI3sMeshSubLayerType(def.deckProps, deck);
    // operation=/pointcolor=/deckopts= の反映（operation 指定時は自動値を上書き）
    Object.assign(opts, def.deckProps);
    layers.push(new deck.Tile3DLayer(opts));
  }
  // ベースマップ/XYZ/ベクターのドレープコピー（TerrainExtension）
  if (drapeOn) layers.push(...buildDeckDrapeLayers(deck, collectDrapeItems(), lastBaseUrl));
  deckOverlay.setProps({ layers });
}

// overlay 未初期化(起動時に可視の 3dtiles が無かった)場合の遅延初期化つき同期。
// 非表示 3dtiles を後から ON にした経路で使う
async function syncDeckLayersAsync() {
  if (!deckOverlay) {
    try { await ensureDeckOverlay(); }
    catch (err) { console.warn("deck overlay 初期化失敗:", err); return; }
  }
  syncDeckLayers();
}

// deck.gl Tile3DLayer の接地高。deck は MapLibre テレインを知らないため
// （z=0 平面基準で描画される）、テレイン ON 時はタイルセット中心の DEM 標高を
// 接地高にする。queryTerrainElevation は誇張込みの高さ[m]を返す。
// OFF・DEM タイル未読込時は 0（z=0 平面へ接地）
function deckGroundLevel(lon, lat) {
  if (!terrainEnabled || !map.getTerrain?.()) return 0;
  try {
    const h = map.queryTerrainElevation([lon, lat]);
    return Number.isFinite(h) ? h : 0;
  } catch (_) { return 0; }
}

function regroundDeckDef(def) {
  const tileset = def.tileset;
  // Google Photorealistic は正しくジオリファレンス済みで、全球規模の
  // boundingVolume からの接地高推定が巨大な誤シフトを起こすため接地しない
  if (!tileset || isGoogle3dTilesUrl(def.url)) return;
  const c = tileset.cartographicCenter;
  // Re:Earth 楕円体高テレインは PLATEAU 等の測地済み 3D Tiles と同じ
  // 高さ基準なので、自動接地/中心DEMへの持ち上げをすると二重補正で浮く。
  // この組合せでは元の絶対高を保持し、zoffset= の手動補正だけを残す
  const preserveAbsolute = terrainEnabled && !!map.getTerrain?.() && terrainDemKey === "reearth-ellipsoid";
  groundDeckTileset(tileset, def.item.opts, Array.isArray(c) ? deckGroundLevel(c[0], c[1]) : 0, { preserveAbsolute });
}

// テレインの ON/OFF・DEM ソース/誇張変更・DEM タイル読込後に全 3D Tiles を再接地する
function regroundAllDeck() {
  for (const def of deckDefs.values()) regroundDeckDef(def);
  map.triggerRepaint();
}

function rasterSource(item, baseUrl) {
  const opts = item.opts || {};
  const url = resolveKascUrl(item.url, baseUrl);
  // wms: は GetMap タイルテンプレート、wmts: は {z}/{x}/{y} テンプレートへ正規化する
  const rawTileUrl = item.type === "wms" ? buildWmsTileTemplate(url, opts, "{bbox-epsg-3857}")
    : item.type === "wmts" ? buildWmtsTileTemplate(url, opts) : url;
  // proxy=on: CORS 非対応の Lizmap/QGIS Server 等のタイルをローカル /api/fetch 経由へ。
  // プロキシ不在時は shared 側が元テンプレートを返し direct fallback になる
  const tileUrl = fetchProxyTemplateUrl(rawTileUrl, kascOptOn(opts.proxy));
  const source = { type: "raster", tiles: [tileUrl], tileSize: Number(opts.tilesize) || 256, attribution: layerAttribution(item) || undefined };
  if (opts.maxzoom ?? opts.maximumlevel) source.maxzoom = Number(opts.maxzoom ?? opts.maximumlevel);
  if (opts.minzoom ?? opts.minimumlevel) source.minzoom = Number(opts.minzoom ?? opts.minimumlevel);
  return source;
}

// ラスタ系レイヤ(xyz:/wms:/wmts:/image:)の色調整 opts → raster paint(engine-maplibre
// 監査)。.kasc の汎用 key=value opts から直接 paint プロパティへ写像する:
//   opacity=        → raster-opacity (0..1)
//   brightness=N    → 明度ショートハンド(-1..1。負=暗く/正=明るく。bmin/bmax 優先)
//   brightness-min= / bmin=  → raster-brightness-min
//   brightness-max= / bmax=  → raster-brightness-max
//   contrast=N      → raster-contrast (-1..1)
//   hue= / hue-rotate=deg    → raster-hue-rotate (度)
//   saturation=N    → raster-saturation (-1..1)
//   resampling=linear|nearest → raster-resampling
//   fade-duration=ms → raster-fade-duration
function rasterPaintOpts(opts) {
  const paint = {};
  const num = (...ks) => {
    for (const k of ks) {
      const v = Number(opts?.[k]);
      if (Number.isFinite(v)) return v;
    }
    return undefined;
  };
  const op = num("opacity");
  if (op !== undefined) paint["raster-opacity"] = op;
  const bri = num("brightness");
  const bmin = num("brightness-min", "bmin");
  const bmax = num("brightness-max", "bmax");
  if (bri !== undefined && bmin === undefined && bmax === undefined) {
    // 単一明度: <=0 は上限を下げて暗く、>0 は下限を上げて持ち上げる近似
    paint["raster-brightness-min"] = bri > 0 ? Math.min(bri, 1) : 0;
    paint["raster-brightness-max"] = bri > 0 ? 1 : Math.max(1 + bri, 0);
  }
  if (bmin !== undefined) paint["raster-brightness-min"] = bmin;
  if (bmax !== undefined) paint["raster-brightness-max"] = bmax;
  const con = num("contrast"); if (con !== undefined) paint["raster-contrast"] = con;
  const hue = num("hue-rotate", "hue"); if (hue !== undefined) paint["raster-hue-rotate"] = hue;
  const sat = num("saturation"); if (sat !== undefined) paint["raster-saturation"] = sat;
  const fade = num("fade-duration"); if (fade !== undefined) paint["raster-fade-duration"] = Math.max(0, fade);
  const res = String(opts?.resampling || "").toLowerCase();
  if (res === "linear" || res === "nearest") paint["raster-resampling"] = res;
  return paint;
}

// スタイル未指定地物の既定値(simplestyle > default_style: > 既定色)を
// データ駆動 paint 式で表現する kind 定義(fill/line/circle)
function defaultVectorKinds() {
  const ds = currentDefaultStyles || {};
  const lineColor = ds.line?.color ?? "#2c5ea8";
  const lineWidth = ds.line?.width ?? 1.5;
  const lineOpacity = ds.line?.opacity ?? 1;
  const polyStroke = ds.polygon?.stroke ?? lineColor;
  const polyStrokeW = ds.polygon?.strokeWidth ?? lineWidth;
  const polyStrokeO = ds.polygon?.strokeOpacity ?? lineOpacity;
  const polyFill = ds.polygon?.fill ?? "#3a7bd5";
  const polyFillOpacity = ds.polygon?.fillOpacity ?? (ds.polygon?.fill && cssColorAlpha(ds.polygon.fill) < 1 ? 1 : 0.4);
  const pointColor = ds.point?.color ?? "#2c5ea8";
  const pointRadius = ds.point?.size ? defaultPointRadius(ds.point.size) : 5;
  const pointOpacity = ds.point?.opacity ?? 1;
  return [
    ["fill", ["==", ["geometry-type"], "Polygon"], {
      "fill-color": ["case", ["has", "fill"], ["to-color", ["get", "fill"]], polyFill],
      "fill-opacity": ["case", ["has", "fill-opacity"], ["to-number", ["get", "fill-opacity"]], polyFillOpacity],
    }],
    ["line", ["!=", ["geometry-type"], "Point"], {
      "line-color": ["case", ["has", "stroke"], ["to-color", ["get", "stroke"]],
        ["case", ["==", ["geometry-type"], "Polygon"], polyStroke, lineColor]],
      "line-width": ["case", ["has", "stroke-width"], ["to-number", ["get", "stroke-width"]],
        ["case", ["==", ["geometry-type"], "Polygon"], polyStrokeW, lineWidth]],
      "line-opacity": ["case", ["has", "stroke-opacity"], ["to-number", ["get", "stroke-opacity"]],
        ["case", ["==", ["geometry-type"], "Polygon"], polyStrokeO, lineOpacity]],
    }],
    ["circle", ["==", ["geometry-type"], "Point"], {
      "circle-radius": ["match", ["to-string", ["get", "marker-size"]],
        "small", defaultPointRadius(24), "medium", defaultPointRadius(48), "large", defaultPointRadius(64), pointRadius],
      "circle-color": ["case", ["has", "marker-color"], ["to-color", ["get", "marker-color"]], pointColor],
      "circle-opacity": pointOpacity,
      "circle-stroke-color": ["case", ["has", "stroke"], ["to-color", ["get", "stroke"]], "#ffffff"],
      "circle-stroke-width": ["case", ["has", "stroke-width"], ["to-number", ["get", "stroke-width"]], 1],
    }],
  ];
}

// MVT/PMTiles ベクトルタイルの既定スタイル。GeoJSON simplestyle とは違い、
// タイル属性の fill/stroke をスタイル指定と混同しないため、Cesium/OpenLayers/
// Leaflet と同じ shared/mvt.js の固定値 + 行オプション(fill/stroke/width等)を使う
function mvtVectorKinds(opts = {}) {
  const { style } = mvtStyle(opts);
  return [
    ["fill", ["==", ["geometry-type"], "Polygon"], {
      "fill-color": style.fill,
      "fill-opacity": 1,
    }],
    ["line", ["!=", ["geometry-type"], "Point"], {
      "line-color": style.stroke,
      "line-width": style.lineWidth,
      "line-opacity": 1,
    }],
    ["circle", ["==", ["geometry-type"], "Point"], {
      "circle-radius": style.pointRadius,
      "circle-color": style.pointFill,
      "circle-opacity": 1,
      "circle-stroke-color": style.pointStroke,
      "circle-stroke-width": 1,
    }],
  ];
}

// MapLibre 固有 filter。カメラ依存式は symbol layer の filter に限り有効。
function mapLibreFilter(opts = {}) {
  if (!opts.mlfilter) return null;
  try {
    const value = JSON.parse(String(opts.mlfilter));
    if (!Array.isArray(value) || typeof value[0] !== "string") {
      throw new Error("filter は MapLibre expression array が必要です");
    }
    return value;
  } catch (e) {
    console.warn("mlfilter= を読み込めません:", e?.message || e);
    return null;
  }
}

function withMapLibreFilter(filter, kind, customFilter) {
  if (!customFilter || kind !== "symbol") return filter;
  return filter ? ["all", filter, customFilter] : customFilter;
}

// pmtiles プロトコルは使う行がある時だけ CDN から遅延ロードして登録する
let pmtilesModuleP = null;
let pmtilesProtocol = null;
function ensurePmtiles() {
  pmtilesModuleP ||= import("https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm").then(m => {
    pmtilesProtocol = new m.Protocol({ metadata: true });
    maplibregl.addProtocol("pmtiles", pmtilesProtocol.tile);
    return m;
  });
  return pmtilesModuleP;
}

// ---- OGC 24-050 Portrayal(gpkgext_styles/stylesheets/symbols/fonts) ----
// Worker の cmd "style" でレジストリを取得し、本エンジンへ適用する:
//   - mbstyle stylesheet: GeoDataClass(24-049 semantic-annotations)紐付けが
//     本テーブルと一致するシートの layers を当該 geojson ソースへ差し替えて追加
//   - symbols: gpkgext_symbol_content の画像を map.addImage へ登録
//     (icon-image は symbol 名または uri で参照されるため両名で登録)
//   - fonts: gpkgext_fonts.glyphs(Mapbox glyphs zip)を gpkgfont:// プロトコルで
//     提供し、font 列(TTF/OTF)は FontFace で DOM へ登録する
// 未登録 fontstack の glyph 要求は fonts.openmaptiles.org へフォールバックする
function b64ToBytes(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
const gpkgGlyphRanges = new Map(); // fontstack(lowercase) -> Map<"lo-hi", Uint8Array>
let gpkgFontProto = false;
function ensureGpkgFontProto() {
  if (gpkgFontProto) return;
  gpkgFontProto = true;
  maplibregl.addProtocol("gpkgfont", async params => {
    const m = /^gpkgfont:\/\/(.+)\/(\d+)-(\d+)\.pbf$/.exec(params.url);
    if (m) {
      const hit = gpkgGlyphRanges.get(decodeURIComponent(m[1]).toLowerCase())?.get(`${m[2]}-${m[3]}`);
      if (hit) return { data: hit.buffer.slice(hit.byteOffset, hit.byteOffset + hit.byteLength) };
    }
    const fb = await fetch(`https://fonts.openmaptiles.org/${m ? `${m[1]}/${m[2]}-${m[3]}` : "Noto%20Sans%20Regular/0-255"}.pbf`);
    return { data: fb.ok ? await fb.arrayBuffer() : new ArrayBuffer(0) };
  });
}
async function installGpkgFonts(fonts) {
  const withGlyphs = (fonts || []).filter(f => f?.glyphsBase64);
  if (withGlyphs.length) {
    ensureGpkgFontProto();
    const { default: JSZip } = await import("https://cdn.jsdelivr.net/npm/jszip@3.10.2/+esm");
    for (const f of withGlyphs) {
      try {
        const zip = await JSZip.loadAsync(b64ToBytes(f.glyphsBase64));
        const ranges = new Map();
        for (const [name, entry] of Object.entries(zip.files)) {
          const m = /(\d+)-(\d+)\.pbf$/i.exec(name.split("/").pop() || "");
          if (!entry.dir && m) ranges.set(`${m[1]}-${m[2]}`, await entry.async("uint8array"));
        }
        if (ranges.size) gpkgGlyphRanges.set(String(f.name || "").toLowerCase(), ranges);
      } catch (e) { console.warn("gpkgext_fonts.glyphs 展開失敗:", f.name, e); }
    }
    if (gpkgGlyphRanges.size) {
      // glyphs テンプレートは style 全体で1本のみ。gpkg フォントが存在する時は
      // プロトコル経由へ切替え、未登録 fontstack はフォールバックへ流す
      try {
        const st = map.getStyle();
        if (st) st.glyphs = "gpkgfont://{fontstack}/{range}.pbf";
        if (map.style?.stylesheet) map.style.stylesheet.glyphs = "gpkgfont://{fontstack}/{range}.pbf";
      } catch (e) { /* 切替失敗時は従来 glyphs で描画継続 */ }
    }
  }
  // font 列(TTF/OTF)は Mapbox glyphs ではなく DOM FontFace として登録し、
  // canvas 系(凡例・計測ラベル等)から参照可能にする
  for (const f of (fonts || []).filter(f => f?.fontBase64)) {
    try {
      const face = new FontFace(String(f.name || "gpkg-font"), b64ToBytes(f.fontBase64));
      await face.load();
      document.fonts.add(face);
    } catch (e) { console.warn("gpkgext_fonts.font 登録失敗:", f.name, e); }
  }
}
async function installGpkgSymbols(symbols) {
  let registered = 0;
  for (const s of symbols || []) {
    const img = (s.images || []).find(i => i.dataBase64);
    if (!img) continue;
    try {
      const bmp = await createImageBitmap(new Blob([b64ToBytes(img.dataBase64)], { type: img.format || "image/png" }));
      let src = bmp;
      // スプライト領域(offset_x/offset_y 起点 width×height)は切出す
      if ((img.offsetX || img.offsetY) && img.width && img.height) {
        const cv = document.createElement("canvas");
        cv.width = img.width; cv.height = img.height;
        cv.getContext("2d").drawImage(bmp, img.offsetX || 0, img.offsetY || 0, img.width, img.height, 0, 0, img.width, img.height);
        src = cv;
      }
      const opt = { pixelRatio: Number(img.pixelRatio) || 1 };
      for (const name of new Set([s.symbol, s.uri].filter(Boolean).map(String))) {
        try { if (!map.hasImage(name)) map.addImage(name, src, opt); registered++; } catch (e) { /* 同名は登録済み */ }
      }
    } catch (e) { console.warn("gpkgext シンボル画像の登録に失敗:", s.symbol, e); }
  }
  return registered;
}
// mbstyle シートが本レイヤの地物表へ適用されるかの判定は shared/mbstyle-style.js の
// selectGpkgMbstyleSheets(24-049 sa_reference で地物表 GeoDataClass とスタイル側
// GeoDataClass の一致確認 + gpkgstyle= 選択)へ共通化済み。annotation 未整備の
// GPKG では誤適用を避け、地物表が1枚だけの時に限り適用する簡易解釈を採る
// mbstyle の sprite (URL文字列 or {id,url}配列,MapLibre v4) を展開して
// map.addImage へ個別登録する。sprite.json {name:{x,y,width,height,pixelRatio,sdf}}
// のメタデータで sprite.png を切り出す。戻り値は登録数
async function installMbstyleSprite(spriteSpec, baseUrl) {
  const entries = Array.isArray(spriteSpec)
    ? spriteSpec.filter(s => s?.url).map(s => ({ id: String(s.id || ""), url: s.url }))
    : (spriteSpec ? [{ id: "", url: String(spriteSpec) }] : []);
  let n = 0;
  for (const sp of entries) {
    const base = resolveKascUrl(sp.url, baseUrl);
    try {
      const meta = await (await fetch(`${base}.json`)).json();
      // map.loadImage は MapLibre v5+ で Promise 式(コールバック不発)のため
      // fetch+createImageBitmap で自前読込する
      const img = await createImageBitmap(await (await fetch(`${base}.png`)).blob());
      for (const [name, d] of Object.entries(meta || {})) {
        if (!d || !Number.isFinite(d.width)) continue;
        const id = sp.id ? `${sp.id}/${name}` : name;
        if (map.hasImage(id)) continue;
        const part = await createImageBitmap(img, d.x, d.y, d.width, d.height);
        map.addImage(id, part, { pixelRatio: d.pixelRatio || 1, sdf: !!d.sdf });
        n++;
      }
    } catch (e) { console.warn(`mbstyle sprite ${base} の登録に失敗しました:`, e); }
  }
  return n;
}

// gpkg ベクタレイヤへ gpkgext_styles の内容を適用する。
// gpkgstyle= はスタイル名/uri で stylesheet を直接選択できる
async function applyGpkgPortrayal(item, sid, lids, filters, opas, before, baseUrl) {
  // probe/API が適用完了を待てるよう、処理開始時点で未完了印を立てる
  // (_geojson 露出→本関数呼出の隙間を含めて待機可能にするため先頭で代入)
  item._gpkgPortrayal = { done: false };
  // 外部取得(worker・CDN・FontFace・sprite fetch)は応答無しでハングし得るため
  // 個別にタイムアウトを掛け、レイヤ登録パイプライン全体を止めないようにする
  const timed = (p, ms) => Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout(${ms}ms)`)), ms)),
  ]);
  let reg;
  try { reg = await timed(gpkgStyleRegistry(resolveKascUrl(item.url, baseUrl)), 20000); }
  catch (e) { console.warn("gpkgext スタイルレジストリ取得失敗:", item.title, e); item._gpkgPortrayal = { error: String(e), done: true }; return; }
  if (!reg) { item._gpkgPortrayal = { done: true }; return; }
  const symN = await timed(installGpkgSymbols(reg.symbols), 15000).catch(() => 0);
  await timed(installGpkgFonts(reg.fonts), 20000).catch(() => {});
  // probe/診断用: 登録内容と適用結果を item へ残す
  item._gpkgPortrayal = {
    symbols: (reg.symbols || []).length,
    symbolImages: symN,
    fonts: (reg.fonts || []).map(f => f.name).filter(Boolean),
    glyphStacks: gpkgGlyphRanges.size,
    annotations: Object.keys(reg.annotations || {}).length,
    mbstyleSheets: (reg.sheets || []).filter(sh => String(sh.format).toLowerCase() === "mbstyle").length,
    appliedLayers: 0,
    // probe/API から適用完了を待てるよう非同期完了印を付ける
    done: false,
  };
  // 適用シート選択は shared/mbstyle-style.js へ共通化(非 maplibre エンジンの
  // compiled-spec 経路と同一判定。GeoDataClass 紐付け + gpkgstyle= 選択)
  const { selectGpkgMbstyleSheets } = await import("../shared/mbstyle-style.js");
  const matches = selectGpkgMbstyleSheets(reg, {
    table: String(item.opts?.table || ""),
    gpkgstyle: item.opts?.gpkgstyle || "",
  });
  if (!matches.length) { item._gpkgPortrayal.done = true; return; }
  let applied = 0;
  for (const { mbstyle } of matches) {
    // sprite.png+sprite.json を切り出して icon-image 名で参照できるよう登録
    if (mbstyle.sprite) {
      const sn = await timed(installMbstyleSprite(mbstyle.sprite, baseUrl), 10000).catch(() => 0);
      if (sn) item._gpkgPortrayal.sprites = (item._gpkgPortrayal?.sprites || 0) + sn;
    }
    const srcIds = new Set(Object.keys(mbstyle.sources || {}));
    for (const lyr of mbstyle.layers || []) {
      if (!lyr || lyr.type === "background" || !srcIds.has(lyr.source)) continue;
      const def = { ...lyr, id: `${sid}-gpkgp-${lyr.id || applied}`, source: sid };
      delete def["source-layer"];
      try { map.addLayer(applyVisZoom(def, item), before); } catch (e) { console.warn("mbstyle レイヤ追加失敗:", lyr.id, e); continue; }
      lids.push(def.id);
      applied++;
      const prop = { fill: "fill-opacity", "fill-extrusion": "fill-extrusion-opacity", line: "line-opacity", circle: "circle-opacity", symbol: "icon-opacity", raster: "raster-opacity" }[def.type];
      if (prop) opas.set(def.id, { prop, base: typeof def.paint?.[prop] === "number" ? def.paint[prop] : 1 });
      if (!filters) filters = new Map();
      if (lyr.filter) filters.set(def.id, lyr.filter);
    }
  }
  if (item._gpkgPortrayal) { item._gpkgPortrayal.appliedLayers = applied; item._gpkgPortrayal.done = true; }
  if (applied) console.info(`GPKG Portrayal: ${item.title} に mbstyle を適用しました(${applied}レイヤ)`);
}

// 縮尺表示(minScale=/maxScale=) → レイヤ def の minzoom/maxzoom。
// kascScaleZoomRange は 256px 基準のため MapLibre レイヤ指定では -1。
// 範囲指定が無ければ null を返す
function itemVisZoom(item) {
  const sv = kascScaleZoomRange(item.opts || {}, map.getCenter().lat);
  if (!sv) return null;
  return {
    minzoom: sv.minZoom != null ? Math.max(0, sv.minZoom - 1) : null,
    maxzoom: sv.maxZoom != null ? Math.min(24, sv.maxZoom - 1) : null,
  };
}
// レイヤ def へ縮尺範囲を積集合で適用する(QML ルール範囲と併存可)
function applyVisZoom(def, item) {
  const v = itemVisZoom(item);
  if (!v) return def;
  if (v.minzoom != null) def.minzoom = Math.max(def.minzoom ?? 0, v.minzoom);
  if (v.maxzoom != null) def.maxzoom = Math.min(def.maxzoom ?? 24, v.maxzoom);
  return def;
}

// 非クエリ系ベクター(geojson: 等の全件読み込み系)の where= を
// クライアント評価(shared/where-eval.js)で描画用 GeoJSON へ適用する。
// item._geojson は常に全件を保持する(検索・属性一覧は全件対象の方針)ため、
// ここでは描画対象だけを絞る。クエリ系(gpkg/duckdb/sql)はローダ側で
// SQL へ適用済みのため対象外(Cesium 版 applyClientWhere と同規則)
function applyClientWhere(item, geojson) {
  let fc = geojson;
  const where = item?.opts?.where;
  if (where && geojson?.features?.length && !QUERY_TYPES.has(item.type)) {
    if (item._whereExpr !== where) {
      item._whereExpr = where;
      try { item._wherePred = compileWhereExpression(where); }
      catch (e) {
        item._wherePred = null;
        console.warn(`${item.title}: where= の式を解釈できません`, e.message);
      }
    }
    if (item._wherePred) {
      const kept = fc.features.filter((f, i) => item._wherePred(f, i));
      if (kept.length !== fc.features.length) fc = { ...fc, features: kept };
    }
  }
  // 属性テーブルの「フィルター反映」(表示限定・where= の後段)を適用する。
  // クエリ系はローダ側 where 済みだがこのフラグはここで効く
  if (item?._attrMapFilter && fc?.features?.length) {
    const kept = fc.features.filter(f => item._attrMapFilter(f));
    if (kept.length !== fc.features.length) fc = { ...fc, features: kept };
  }
  return fc;
}

// .kasc 1行 → レイヤ登録。戻り値は { lids: レイヤ id 配列(表示切替用), sid: ソース id,
// viewportQuery: 表示範囲連動クエリの有無 }
// beforeIdFn は「追加時点で評価する挿入先レイヤ id」を返す関数(読込完了順が
// .kasc 順とズレても正しい z 順になるよう、追加直前に解決する)
async function addKascLayer(item, baseUrl, preloaded, beforeIdFn) {
  const sid = `kasc-${++sidSeq}`;
  const lids = [];
  const extraSids = [];
  let viewportQuery = false;
  let filters = null;
  const opas = new Map(); // lid → {prop, base}（レイヤー透過度スライダの基準値）
  const beforeId = () => (beforeIdFn ? beforeIdFn() : undefined);
  if (item.type === "3dtiles") {
    // deck.gl Tile3DLayer で描画。deck レイヤは MapLibre ソースを持たないので
    // managedLayers/managedSources には登録せず deckDefs で管理する
    const opts = item.opts || {};
    const opacity = opts.opacity !== undefined ? Number(opts.opacity) : 1;
    // 可視の 3dtiles がある時だけ overlay(deck.gl 本体)を初期化する。
    // 全て | off なら deck.gl の CDN ロード自体を発生させない
    if (item.visible !== false || deckOverlay) await ensureDeckOverlay();
    const lid = `deck-${deckDefs.size}`;
    const def = {
      item,
      url: resolveKascUrl(item.url, baseUrl),
      opacity,
      pointSize: opts.pointsize !== undefined ? Number(opts.pointsize) : undefined,
      order: item._idx ?? 0,
      // operation=/pointcolor=/deckopts= → Tile3DLayer 追加 props（共通パース）
      deckProps: parseDeckTile3dOpts(opts),
    };
    deckDefs.set(lid, def);
    // loader=i3s / loader=cesium-ion: 各 loader は deck.gl UMD 未同梱または非公開のため遅延ロードして反映。
    // 初回 sync 前に待つ（先に Tiles3DLoader 既定で tileset 読込が走ると
    // URL を誤判定し、loader 差替え時に deck 内部状態も壊れる）
    if (deckWantsI3s(opts)) {
      try { def.loaderObj = await ensureI3sLoader(); }
      catch (e) { console.warn(e?.message || e); }
    } else if (deckWantsCesiumIon(opts, def.url)) {
      try { def.loaderObj = await ensureCesiumIonLoader(); }
      catch (e) { console.warn(e?.message || e); }
    }
    lids.push(lid);
    opas.set(lid, { prop: "opacity", base: opacity });
    syncDeckLayers();
    return { lids, sid: lid, viewportQuery, filters, opas };
  }
  if (item.type === "image") {
    // ジオリファレンス画像オーバーレイ。corners= は TL,TR,BR,BL 順。
    // bbox= は矩形(北西・北東・南東・南西に展開)
    const ov = parseImageOverlay(item);
    let coords = ov.corners;
    if (!coords && ov.bbox) {
      const [w, s, e, n] = ov.bbox;
      coords = [[w, n], [e, n], [e, s], [w, s]];
    }
    if (!coords || coords.length < 4) throw new Error("image: bbox= または corners= の指定が必要です");
    map.addSource(sid, { type: "image", url: resolveKascUrl(item.url, baseUrl), coordinates: coords.slice(0, 4) });
    map.addLayer(applyVisZoom({ id: sid, type: "raster", source: sid, paint: rasterPaintOpts(item.opts || {}), layout: { visibility: item.visible ? "visible" : "none" } }, item), beforeId());
    lids.push(sid);
    opas.set(sid, { prop: "raster-opacity", base: Number(item.opts?.opacity ?? 1) });
    managedSources.push(sid);
    managedLayers.push(...lids);
    return { lids, sid, viewportQuery, filters, opas };
  }
  if (item.type === "mvt" || item.type === "pmtiles") {
    // MVT ベクトルタイル / PMTiles(単一ファイル・Range リクエスト)。
    // PMTiles は header.tileType で MVT/raster を分岐し、metadata の
    // vector_layers/attribution と header の min/maxzoom・bounds を使う
    const opts = item.opts || {};
    const url = resolveKascUrl(item.type === "pmtiles" ? stripPmtilesScheme(item.url) : item.url, baseUrl);
    const sourceDef = { type: "vector", attribution: layerAttribution(item) || undefined };
    let srcLayers = null;
    if (item.type === "pmtiles") {
      await ensurePmtiles();
      const info = await readPmtilesArchive(url);
      item._pmtiles = { tileType: info.header.tileType, kind: info.kind, vectorLayers: info.vectorLayers };
      if (info.bounds) item._env = { west: info.bounds[0], south: info.bounds[1], east: info.bounds[2], north: info.bounds[3] };
      if (info.kind === "mlt") throw new Error("pmtiles: tileType=MLT(MapLibre Vector Tile) は現行デコーダ未対応です");
      if (info.kind === "unknown") throw new Error("pmtiles: tileType=Unknown で MVT/raster を判定できません");
      pmtilesProtocol.add(info.archive);
      const pmurl = pmtilesProtocolUrl(url);
      if (info.attribution && !sourceDef.attribution) sourceDef.attribution = info.attribution;
      if (info.kind === "raster") {
        // raster PMTiles(PNG/JPEG/WebP/AVIF) は vector ではなく raster source として載せる
        const rasterDef = {
          type: "raster",
          url: pmurl,
          tileSize: Number(opts.tilesize) || 256,
          attribution: sourceDef.attribution,
        };
        if (opts.minzoom ?? opts.minimumlevel) rasterDef.minzoom = Number(opts.minzoom ?? opts.minimumlevel);
        if (opts.maxzoom ?? opts.maximumlevel) rasterDef.maxzoom = Number(opts.maxzoom ?? opts.maximumlevel);
        map.addSource(sid, rasterDef);
        const lid = `${sid}-raster`;
        map.addLayer(applyVisZoom({
          id: lid, type: "raster", source: sid,
          paint: rasterPaintOpts(opts),
          layout: { visibility: item.visible ? "visible" : "none" },
        }, item), beforeId());
        lids.push(lid);
        opas.set(lid, { prop: "raster-opacity", base: Number(opts.opacity ?? 1) });
        managedSources.push(sid);
        managedLayers.push(...lids);
        return { lids, sid, viewportQuery, filters, opas };
      }
      sourceDef.url = pmurl;
      srcLayers = info.vectorLayers;
    } else if (/\.json($|\?)/i.test(url)) {
      // TileJSON 参照(メタデータに vector_layers があればソースレイヤ自動判別)
      sourceDef.url = url;
      try {
        const tj = await fetch(url).then(r => (r.ok ? r.json() : null));
        srcLayers = (tj?.vector_layers || []).map(l => l.id).filter(Boolean);
      } catch (_) {}
    } else {
      sourceDef.tiles = [url];
    }
    const optLayers = String(opts.srclayers ?? opts.sourcelayers ?? opts.layers ?? "").split(",").map(s => s.trim()).filter(Boolean);
    if (optLayers.length) srcLayers = optLayers;
    if (!srcLayers?.length) {
      throw new Error(`${item.type}: ソースレイヤ名が不明です。layers=<名前[,…]> で指定するか TileJSON/PMTiles メタデータが必要です`);
    }
    if (opts.minzoom ?? opts.minimumlevel) sourceDef.minzoom = Number(opts.minzoom ?? opts.minimumlevel);
    if (opts.maxzoom ?? opts.maximumlevel) sourceDef.maxzoom = Number(opts.maxzoom ?? opts.maximumlevel);
    map.addSource(sid, sourceDef);
    const vis = item.visible ? "visible" : "none";
    const before = beforeId();
    for (const sl of srcLayers) {
      const mlFilter = mapLibreFilter(opts);
      for (const [kind, filter, paint] of mvtVectorKinds(opts)) {
        const layerFilter = withMapLibreFilter(filter, kind, mlFilter);
        const lid = `${sid}-${sl}-${kind}`;
        map.addLayer(applyVisZoom({ id: lid, type: kind, source: sid, "source-layer": sl, filter: layerFilter, paint, layout: { visibility: vis } }, item), before);
        lids.push(lid);
        if (!filters) filters = new Map();
        filters.set(lid, layerFilter);
        opas.set(lid, { prop: `${kind}-opacity`, base: typeof paint?.[`${kind}-opacity`] === "number" ? paint[`${kind}-opacity`] : 1 });
      }
    }
    managedSources.push(sid);
    managedLayers.push(...lids);
    return { lids, sid, viewportQuery, filters, opas };
  }
  if (VECTOR_TYPES.has(item.type)) {
    const loaded = preloaded || await loadVectorItem(item, baseUrl, getViewBounds(), vectorHooks);
    const geojson = loaded.geojson;
    viewportQuery = !!loaded.viewportQuery;
    let kinds = defaultVectorKinds();
    const pointColor = (currentDefaultStyles || {}).point?.color ?? "#2c5ea8";
    const pointRadius = (currentDefaultStyles || {}).point?.size ? defaultPointRadius((currentDefaultStyles || {}).point.size) : 5;
    let zoomRange = null;
    let qmlExtra = null;
    const embStyle = (loaded.qml || loaded.sld) ? loaded : null;
    if (item.opts?.style || embStyle || await probeQmlSidecar(item)) {
      try {
        const { loadCompiledQml, maplibreApplyQml, compiledScaleToResRange, resToZoom } = await import("../shared/qml-2d.js");
        const compiled = item.opts?.style
          ? await loadCompiledQml(item.opts.style, baseUrl, "maplibre")
          : embStyle
            ? await compileEmbeddedStyle(embStyle, baseUrl, "maplibre")
            : await loadCompiledQml(item.styleUrl, baseUrl, "maplibre");
        item._qml = compiled;
        const applied = maplibreApplyQml(geojson, compiled, { metersPerPx: currentMetersPerPx() });
        kinds = applied.kinds;
        qmlExtra = applied;
        // markerCanvas/fill tile の画像を map.addImage で登録してからレイヤ追加
        registerQmlImages(applied);
        const range = compiledScaleToResRange(compiled);
        if (range) {
          const lat = map.getCenter().lat;
          zoomRange = {
            // resToZoom は 256px 基準のため maplibre レイヤ指定では -1
            minzoom: Math.max(0, resToZoom(range.maxRes === Infinity ? 1e9 : range.maxRes, lat) - 1),
            maxzoom: Math.min(24, resToZoom(Math.max(range.minRes, 0.01), lat) - 1),
          };
        }
        // ラベルの縮尺表示(rendering scaleVisibility) → symbol レイヤの zoom 範囲
        const ls = applied.labelScaleRange;
        if (ls && (ls.minScale || ls.maxScale)) {
          const lat = map.getCenter().lat;
          qmlExtra.labelZoom = {
            minzoom: ls.maxScale ? Math.max(0, resToZoom(ls.maxScale * 0.00028, lat) - 1) : 0,
            maxzoom: ls.minScale ? Math.min(24, resToZoom(ls.minScale * 0.00028, lat) - 1) : 24,
          };
        }
      } catch (e) { console.warn("QML 適用失敗:", item.opts.style, e); }
    }
    const env = (geojson._sourceEnv || geojsonExtent(geojson));
    if (env) item._env = env;
    item._geojson = geojson;
    const before = beforeId();
    const mlFilter = mapLibreFilter(item.opts || {});
    // 6.21: fill の角丸。距離はメートル単位で指定する。
    const roundDistance = Number(item.opts?.mlround);
    if (Number.isFinite(roundDistance) && roundDistance >= 0) {
      kinds = kinds.map(([kind, filter, paint, layout]) => kind === "fill"
        ? [kind, filter, { ...paint, "fill-rounded-corner-distance": roundDistance }, layout]
        : [kind, filter, paint, layout]);
    }
    const hasPoints = geojson.features?.some(f => /point/i.test(f?.geometry?.type || ""));
    const wantCluster = hasPoints && (item._qml?.cluster ? item._qml.cluster.kind === "cluster" : kascOptOn(item.opts?.cluster));
    const wantHeat = hasPoints && (kascOptOn(item.opts?.heat ?? item.opts?.heatmap) || !!item._qml?.heatmap);
    // circle 種はクラスタ/ヒートマップ指定時に専用レイヤへ差し替える
    const circleKind = kinds.find(k => k[0] === "circle");
    if (wantCluster) {
      kinds = kinds.filter(([kind]) => kind !== "circle");
    } else if (wantHeat && circleKind) {
      const hm = item._qml?.heatmap;
      const ramp = hm?.ramp;
      kinds = kinds.map(([kind, filter, paint]) => kind === "circle"
        ? ["heatmap", filter, {
            "heatmap-weight": hm ? ["coalesce", ["get", "__kasc_heat"], 1] : 1,
            "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 1, 15, 3],
            "heatmap-radius": hm
              ? Math.max(hm.radiusPx || 10, 1)
              : ["interpolate", ["linear"], ["zoom"], 0, 2, 15, 22],
            ...(ramp?.length ? {
              "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"],
                0, "rgba(0,0,0,0)",
                // offset 昇順かつ 0 重複を除く(0 は透過停止として1回のみ)
                ...ramp.filter(s => s.offset > 0).sort((a, b) => a.offset - b.offset)
                  .flatMap(s => [s.offset, `rgba(${s.color.map(v => Math.round(v * 255)).join(",")})`])],
            } : {}),
            "heatmap-opacity": 0.7,
          }] : [kind, filter, paint]);
    }
    // extrude=<m>/z=<m>(#60)・QML 2.5D(d25): fill 種を fill-extrusion へ変換。
    // Cesium の polygon.extrudedHeight と同等の立ち上げを MapLibre 側で実現する
    const extrudeOpt = Number(item.opts?.extrude);
    const extrudeH = (Number.isFinite(extrudeOpt) && extrudeOpt > 0)
      ? extrudeOpt : (item._qml?.d25?.height || 0);
    const extrudeBase = Number(item.opts?.z) || 0;
    if (extrudeH > 0) {
      // maplibre-gl 6.20 から fill-extrusion-opacity はデータ駆動可。
      // fill の色/不透明度式をそのまま引き継ぎ、QML でも地物ごとの
      // アルファ( __kasc_fopa )を extrusion へ反映する
      kinds = kinds.map(([kind, filter, paint, layout]) => {
        if (kind !== "fill") return [kind, filter, paint, layout];
        const usesQmlFill = JSON.stringify(paint?.["fill-color"] ?? "").includes("__kasc_fill");
        return ["fill-extrusion", filter, {
          // fill-pattern レイヤは fill-color を持たないため、QML の不透明化済み
          // 塗り色(__kasc_fill_opaque)をshade計算の基色へ使う
          "fill-extrusion-color": (usesQmlFill || paint["fill-color"] === undefined)
            ? ["coalesce", ["get", "__kasc_fill_opaque"], ["get", "__kasc_fill"], "#3a7bd5"]
            : paint["fill-color"],
          "fill-extrusion-opacity": paint["fill-opacity"] ?? 1,
          ...(paint["fill-pattern"] ? { "fill-extrusion-pattern": paint["fill-pattern"] } : {}),
          ...(item.opts?.roofcolor ? { "fill-extrusion-roof-color": item.opts.roofcolor } : {}),
          ...(Number.isFinite(Number(item.opts?.roofheight)) && item.opts.roofheight !== ""
            ? { "fill-extrusion-roof-height": Math.max(0, Number(item.opts.roofheight)) } : {}),
          ...(Number.isFinite(Number(item.opts?.aowall)) && item.opts.aowall !== ""
            ? { "fill-extrusion-ambient-occlusion-wall-intensity": Math.min(1, Math.max(0, Number(item.opts.aowall))) } : {}),
          ...(Number.isFinite(Number(item.opts?.aowallradius)) && item.opts.aowallradius !== ""
            ? { "fill-extrusion-ambient-occlusion-wall-radius": Math.max(0, Number(item.opts.aowallradius)) } : {}),
          ...(Number.isFinite(Number(item.opts?.aoground)) && item.opts.aoground !== ""
            ? { "fill-extrusion-ambient-occlusion-ground-intensity": Math.min(1, Math.max(0, Number(item.opts.aoground))) } : {}),
          ...(Number.isFinite(Number(item.opts?.aogroundradius)) && item.opts.aogroundradius !== ""
            ? { "fill-extrusion-ambient-occlusion-ground-radius": Math.max(0, Number(item.opts.aogroundradius)) } : {}),
          // fill-extrusion-layer-blend は Style Spec に無いため転送しない
          "fill-extrusion-height": extrudeH,
          "fill-extrusion-base": extrudeBase,
        }, layout];
      });
    }
    // simplestyle marker-symbol(QML 無しのみ): 1文字→text、Maki/URL→icon-image の
    // symbol レイヤを kinds 末尾へ追加し、バッジ用に circle を拡大する近似
    const hasSsSymbol = !item._qml && geojson.features?.some(
      f => /point/i.test(f?.geometry?.type || "") && markerSymbolSpec(f.properties?.["marker-symbol"]));
    if (hasSsSymbol) {
      const badgeR = ["match", ["to-string", ["get", "marker-size"]],
        "small", 11, "medium", 15, "large", 20, 11];
      kinds = kinds.map(([kind, filter, paint, layout]) => kind !== "circle"
        ? [kind, filter, paint, layout]
        : [kind, filter, { ...paint,
            "circle-radius": ["case", ["has", "marker-symbol"], badgeR, paint["circle-radius"]],
            "circle-stroke-color": ["case", ["has", "marker-symbol"], "#ffffff", paint["circle-stroke-color"]],
            "circle-stroke-width": ["case", ["has", "marker-symbol"], 1.5, paint["circle-stroke-width"]],
          }, layout]);
      kinds.push(
        ["symbol", ["all", ["==", ["geometry-type"], "Point"], ["has", "marker-symbol"],
          ["==", ["length", ["to-string", ["get", "marker-symbol"]]], 1]],
          { "text-color": "#ffffff", "text-opacity": 1 },
          { "text-field": ["upcase", ["to-string", ["get", "marker-symbol"]]],
            "text-font": ["literal", ["Noto Sans Regular"]],
            "text-size": 11, "text-allow-overlap": true }],
        ["symbol", ["all", ["==", ["geometry-type"], "Point"], ["has", "marker-symbol"],
          [">", ["length", ["to-string", ["get", "marker-symbol"]]], 1]],
          { "icon-opacity": 1 },
          { "icon-image": ["concat", "kasc-ssym-", ["to-string", ["get", "marker-symbol"]]],
            "icon-size": 0.55, "icon-allow-overlap": true }],
      );
      registerSsImages(geojson);
    }
    // togeojson(KML) icon-* → 画像 icon-image レイヤ(QML 無しのみ)。
    // icon-color tint は非SDF画像へ効かないため未対応(KML scale1=32px基準)
    const hasTgIcon = !item._qml && geojson.features?.some(
      f => /point/i.test(f?.geometry?.type || "") && typeof f?.properties?.icon === "string" && f.properties.icon.trim());
    if (hasTgIcon) {
      // KML icon-offset(hotSpot)は左上原点の割合 anchor へ正規化済み — maplibre の
      // icon-anchor 名へ近似して地物プロパティへ焼く(icon-offset は em 単位で意味が違う)
      for (const f of geojson.features) {
        const a = togeojsonIconSpec(f?.properties)?.anchor;
        if (!a || !f.properties) continue;
        const ax = a[0] <= 0.33 ? "left" : a[0] >= 0.67 ? "right" : "";
        const ay = a[1] <= 0.33 ? "top" : a[1] >= 0.67 ? "bottom" : "";
        f.properties.__kasc_iconanchor = (ay && ax ? `${ay}-${ax}` : ay || ax || "center");
      }
      kinds.push(
        ["symbol", ["all", ["==", ["geometry-type"], "Point"], ["has", "icon"],
          ["!=", ["to-string", ["get", "icon"]], ""]],
          { "icon-opacity": ["to-number", ["get", "icon-opacity"], 1] },
          { "icon-image": ["concat", "kasc-tgicon-", ["to-string", ["get", "icon"]]],
            "icon-size": ["to-number", ["get", "icon-scale"], 1],
            "icon-rotate": ["to-number", ["get", "heading"], 0],
            "icon-anchor": ["coalesce", ["get", "__kasc_iconanchor"], "center"],
            "icon-allow-overlap": true }],
      );
      registerTgIcons(geojson);
    }
    map.addSource(sid, { type: "geojson", data: applyClientWhere(item, geojson), attribution: layerAttribution(item) || undefined,
      ...(qmlExtra?.lineMetrics ? { lineMetrics: true } : {}),
      ...(wantCluster ? { cluster: true, clusterRadius: Math.max(item._qml?.cluster?.distancePx || 50, 5), clusterMaxZoom: 16 } : {}) });
    const kindCount = {};
    for (const [k] of kinds) kindCount[k] = (kindCount[k] || 0) + 1;
    const kindSeen = {};
    let firstLineLid = null;
    for (const [kind, filter, paint, layout] of kinds) {
      const layerFilter = withMapLibreFilter(filter, kind, mlFilter);
      kindSeen[kind] = (kindSeen[kind] || 0) + 1;
      const lid = kindCount[kind] > 1
        ? `${sid}-${kind}-${kindSeen[kind]}` : `${sid}-${kind}`;
      const def = { id: lid, type: kind, source: sid, filter: layerFilter, paint, layout: { ...layout, visibility: item.visible ? "visible" : "none" } };
      if (zoomRange) { def.minzoom = zoomRange.minzoom; def.maxzoom = zoomRange.maxzoom; }
      // ラベル縮尺表示はラベル用 symbol レイヤへだけ適用(地物描画や
      // アイコン/centroid の symbol レイヤには影響させない)
      if (kind === "symbol" && qmlExtra?.labelZoom && JSON.stringify(filter).includes("__kasc_label")) {
        def.minzoom = Math.max(def.minzoom ?? 0, qmlExtra.labelZoom.minzoom);
        def.maxzoom = Math.min(def.maxzoom ?? 24, qmlExtra.labelZoom.maxzoom);
      }
      map.addLayer(applyVisZoom(def, item), before);
      lids.push(lid);
      if (!firstLineLid && kind === "line") firstLineLid = lid;
      if (!filters) filters = new Map();
      filters.set(lid, layerFilter);
      // symbol レイヤに symbol-opacity は無いため text-opacity を使う
      const opaProp = kind === "symbol" ? "text-opacity" : `${kind}-opacity`;
      opas.set(lid, { prop: opaProp, base: typeof paint?.[opaProp] === "number" ? paint[opaProp] : 1 });
    }
    // ShapeburstFill は fill-pattern のタイル反復では地物形状距離場を作れない。
    // fill 群の上・line/アウトライン群の下へ、bbox 貼り付けの image source を挿入する
    extraSids.push(...addShapeburstImageOverlays(geojson, item._qml, sid, firstLineLid, item, zoomRange, lids, opas));
    // cluster=on: QML centerSymbol 指定時は shared QML badgeCanvas を icon-image で描き、
    // 無指定時だけ従来の件数バッジ円 + 件数テキストを使う。非クラスタ点は共通
    if (wantCluster) {
      const vis = item.visible ? "visible" : "none";
      const circlePaint = circleKind ? circleKind[2] : { "circle-color": pointColor, "circle-radius": pointRadius };
      const pointFeatureCount = geojson.features?.filter(f => /point/i.test(f?.geometry?.type || "")).length || 0;
      const qmlBadge = registerQmlClusterBadgeRenderer(item, sid, pointFeatureCount);
      const defs = qmlBadge ? [
        [`${sid}-clusters`, "symbol", ["has", "point_count"], {
          "icon-opacity": 1,
        }, "icon-opacity", {
          "icon-image": qmlBadge.imageExpression,
          "icon-size": 1,
          "icon-anchor": "center",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        }],
        [`${sid}-unclustered`, "circle", ["!", ["has", "point_count"]], circlePaint, "circle-opacity"],
      ] : [
        [`${sid}-clusters`, "circle", ["has", "point_count"], {
          "circle-color": ["step", ["get", "point_count"], "#3a7bd5", 10, "#e67e22", 100, "#c0392b"],
          "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 100, 26],
          "circle-opacity": 0.85, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5,
        }, "circle-opacity"],
        [`${sid}-cluster-count`, "symbol", ["has", "point_count"], {
          "text-color": "#ffffff", "text-opacity": 1,
        }, "text-opacity", { "text-field": ["get", "point_count_abbreviated"], "text-size": 12, "text-allow-overlap": true }],
        [`${sid}-unclustered`, "circle", ["!", ["has", "point_count"]], circlePaint, "circle-opacity"],
      ];
      for (const [lid, kind, filter, paint, opaProp, layout0] of defs) {
        map.addLayer(applyVisZoom({ id: lid, type: kind, source: sid, filter, paint, layout: { ...(layout0 || {}), visibility: vis } }, item), before);
        lids.push(lid);
        if (!filters) filters = new Map();
        filters.set(lid, filter);
        const effectiveOpaProp = opaProp || (kind === "symbol" ? "text-opacity" : `${kind}-opacity`);
        opas.set(lid, { prop: effectiveOpaProp, base: typeof paint?.[effectiveOpaProp] === "number" ? paint[effectiveOpaProp] : 1 });
      }
    }
    // OGC 24-050 Portrayal: gpkgext_styles の mbstyle/symbols/fonts を
    // このテーブルへ適用する(draft 拡張。GeoDataClass 紐付け優先)
    if (item.gpkgMeta?.styles?.list?.length || item.gpkgMeta?.styles?.orphanStylesheets) {
      await applyGpkgPortrayal(item, sid, lids, filters, opas, before, baseUrl);
    }
    syncDeckLayers(); // 読込完了でドレープコピー対象(_geojson)が増えた場合に反映
  } else {
    map.addSource(sid, rasterSource(item, baseUrl));
    const paint = rasterPaintOpts(item.opts || {});
    map.addLayer(applyVisZoom({ id: sid, type: "raster", source: sid, paint, layout: { visibility: item.visible ? "visible" : "none" } }, item), beforeId());
    lids.push(sid);
    opas.set(sid, { prop: "raster-opacity", base: paint["raster-opacity"] ?? 1 });
  }
  managedSources.push(sid, ...extraSids);
  managedLayers.push(...lids);
  // opacity=(0-1): レイヤ透過度。ベクター描画の *-opacity へ乗算する(#58)
  const lop = Number(item.opts?.opacity);
  if (Number.isFinite(lop) && lop < 1) {
    for (const [lid, o] of opas) {
      try {
        const cur = map.getPaintProperty(lid, o.prop);
        map.setPaintProperty(lid, o.prop, ["*", (cur === undefined ? o.base : cur), lop]);
        o.base = (typeof cur === "number" ? cur : o.base) * lop;
      } catch (_) {}
    }
  }
  return { lids, sid, viewportQuery, filters, opas, extraSids };
}

function applyEntryVisibility(entry) {
  let deckDirty = false;
  for (const lid of entry.lids) {
    if (deckDefs.has(lid)) { deckDirty = true; continue; }
    if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", entry.item.visible ? "visible" : "none");
  }
  if (deckDirty) void syncDeckLayersAsync();
  else syncDeckLayers(); // ドレープコピーの表示追従（deck 未初期化なら no-op）
  refreshQmlLabels();
  updateMapAttribution();
}

// 右下オーバーレイ: 選択中ベースマップ + 表示中レイヤーの出典を重ねて表示（Cesium 版と同規則）
function updateMapAttribution() {
  const el = document.querySelector("#map-attribution");
  if (!el) return;
  el.replaceChildren();
  const seen = new Set();
  const append = raw => {
    const t = String(raw || "").trim();
    if (!t || seen.has(t)) return;
    seen.add(t);
    if (t.startsWith("<")) {
      const w = document.createElement("span");
      w.append(sanitizeAttributionFragment(t));
      el.append(w);
    } else {
      const s = document.createElement("span");
      s.textContent = ` ${t}`;
      el.append(s);
    }
  };
  const active = Number(panel.basemapSelect?.value ?? 0);
  const base = currentBaseEntries[active]?.item;
  if (base) append(layerAttribution(base));
  for (const e of layerEntries) if (e.item.visible) append(layerAttribution(e.item));
}

// 凡例シンボル単位の表示切替: __kasc_symbol が hidden 集合に含まれる地物をフィルタで除外する
function applyLegendFilter(entry) {
  const hidden = entry.item._legendHidden;
  for (const lid of entry.lids) {
    const orig = entry.filters?.get(lid);
    if (orig === undefined || !map.getLayer(lid)) continue;
    map.setFilter(lid, hidden?.size
      ? ["all", orig, ["!", ["in", ["get", "__kasc_symbol"], ["literal", [...hidden]]]]]
      : orig);
  }
  syncDeckLayers(); // ドレープコピーにも凡例非表示を反映
  renderLegendPicker(); // 凡例タブの非表示反映
}

// レイヤー行の📍: レイヤー範囲へ移動する。非表示なら表示してからフィットする
function focusEntry(entry) {
  const item = entry.item;
  // 未読込(初期遅延)レイヤは読み込んでから範囲へ移動する
  if (entry.deferred) {
    void ensureEntryLoaded(entry).then(ok => { if (ok) focusEntry(entry); });
    return;
  }
  if (!item.visible && entry.cb) { entry.cb.checked = true; entry.cb.dispatchEvent(new Event("change")); }
  let env = item._env;
  if (!env && item.opts?.bbox) {
    const b = String(item.opts.bbox).split(",").map(Number);
    if (b.length === 4 && b.every(Number.isFinite)) env = { west: b[0], south: b[1], east: b[2], north: b[3] };
  }
  if (env) map.fitBounds([env.west, env.south, env.east, env.north], { padding: 60, maxZoom: 17, duration: 800 });
  // 3D Tiles は tileset.json 読込後の中心点で移動する
  else if (item._center) map.flyTo({ center: item._center, zoom: 15, duration: 800 });
}

// style= 未指定ベクターの自動凡例: 既定色(塗り #3a7bd5α0.4 / 線・点 #2c5ea8)と
// 先頭地物のジオメトリ種別から代表スウォッチ spec を作る(Cesium 版の entity
// サンプル凡例相当)。未読込(遅延ロード)は _geojson が無いので null を返し、
// ensureEntryLoaded 後の renderLayerRows 再描画でスウォッチが出る
function defaultLegendSpec(item) {
  if (item._qml || !VECTOR_TYPES.has(item.type)) return null;
  for (const f of (item._geojsonViewportSource || item._geojson)?.features || []) {
    const spec = defaultVectorLegendSpec(f?.geometry?.type || "");
    if (spec) return spec;
  }
  return null;
}

// ---- 凡例タブ: legend: 画像とレイヤ凡例を1つのセレクタで切替表示する ----
// 選択中は legendPickerState.selected で保持し、再描画で維持する
const legendPickerState = {};
// legend: 行で指定された凡例画像(renderProject で収集)
let legendTabImages = [];
function legendPickerLayers() {
  return (layerEntries || []).map(entry => {
    const item = entry.item || {};
    const title = splitKascTitle(item.title || "").title || item.title || entry._leaf || item.url || "";
    const legend = item._qml?.legend;
    const entries = legend?.length
      ? legend.map(le => ({ label: le.label || le.symbolName || "", spec: le.spec || null, hidden: !!le.symbolName && !!item._legendHidden?.has(le.symbolName), symbolName: le.symbolName || "" }))
      : (spec => (spec ? [{ label: "", spec }] : []))(defaultLegendSpec(item));
    return { ref: item, title, entries };
  }).filter(l => l.entries.length);
}
// 凡例タブの行チェック/全表示ボタンからのシンボル表示切替。
// レイヤ行の凡例チェックと同じ _legendHidden を更新してフィルタへ反映する
function setLegendSymbol(item, symbolName, visible) {
  item._legendHidden ||= new Set();
  if (visible) item._legendHidden.delete(symbolName);
  else item._legendHidden.add(symbolName);
  if (!item._legendHidden.size) item._legendHidden = null;
  const entry = (layerEntries || []).find(e => e.item === item);
  if (entry) applyLegendFilter(entry);
}
function setAllLegendSymbols(item, visible) {
  const names = (item?._qml?.legend || []).map(le => le.symbolName).filter(Boolean);
  if (!names.length) return;
  item._legendHidden = visible ? null : new Set(names);
  const entry = (layerEntries || []).find(e => e.item === item);
  if (entry) applyLegendFilter(entry);
}
function renderLegendPicker() {
  const parent = panel.legends;
  if (!parent) return;
  const layers = legendPickerLayers();
  let box = parent.querySelector(".legend-layer-picker");
  if (!layers.length && !legendTabImages.length) { box?.remove(); return; }
  if (!box) {
    box = document.createElement("div");
    box.className = "legend-layer-picker";
    parent.append(box);
  }
  renderLayerLegendPicker(box, { images: legendTabImages, layers }, { swatchUrl: qmlLegendSwatchDataUrl, state: legendPickerState, ariaLabel: t("legend.selectLayer"), imageGroupLabel: t("legend.groupImages"), layerGroupLabel: t("legend.groupLayers"), onToggleSymbol: setLegendSymbol, onToggleAll: setAllLegendSymbols, showAllLabel: t("legend.showAll"), hideAllLabel: t("legend.hideAll"), verticalLabel: t("legend.viewVertical"), tabsLabel: t("legend.viewTabs") });
}

function buildLayerRow(entry, exclusive, radioName) {
  const item = entry.item;
  const wrap = document.createElement("div");
  wrap.className = "layer-item";
  const row = document.createElement("label");
  row.className = "layer-row";

  const legendEntries = item._qml?.legend || null;
  const legendMulti = legendEntries && legendEntries.length > 1;
  let legendBox = null;
  if (legendMulti) {
    const tg = document.createElement("button");
    tg.type = "button";
    tg.className = "layer-legend-toggle";
    tg.textContent = item._legendCollapsed ? "▸" : "▾";
    tg.addEventListener("click", ev => {
      ev.preventDefault(); ev.stopPropagation();
      item._legendCollapsed = !item._legendCollapsed;
      tg.textContent = item._legendCollapsed ? "▸" : "▾";
      tg.setAttribute("aria-expanded", String(!item._legendCollapsed));
      if (legendBox) legendBox.hidden = item._legendCollapsed;
    });
    tg.setAttribute("aria-expanded", String(!item._legendCollapsed));
    row.append(tg);
  } else {
    // トグル無し行も同幅のスペーサを置き、チェックボックスの左位置を全行で揃える
    const sp = document.createElement("span");
    sp.className = "layer-legend-toggle-spacer";
    sp.setAttribute("aria-hidden", "true");
    row.append(sp);
  }

  const cb = document.createElement("input");
  cb.type = exclusive ? "radio" : "checkbox";
  if (entry.unsupported) { cb.disabled = true; row.style.opacity = ".45"; row.title = "このエンジン未対応の形式(Cesium 版で対応)"; }
  if (exclusive) cb.name = radioName;
  if (exclusive) {
    cb.addEventListener("pointerdown", () => { cb._wasChecked = cb.checked; });
    cb.addEventListener("click", () => { if (cb._wasChecked) { cb.checked = false; cb.dispatchEvent(new Event("change")); } });
  }
  cb.checked = item.visible;
  entry.cb = cb;
  cb.addEventListener("change", () => {
    item.visible = cb.checked;
    if (cb.checked && exclusive) {
      for (const sib of entry._siblings || []) {
        if (sib === entry) continue;
        sib.item.visible = false;
        if (sib.cb) sib.cb.checked = false;
        applyEntryVisibility(sib);
      }
    }
    applyEntryVisibility(entry);
    // `| off` で読込を遅延したレイヤは ON のタイミングで初回読み込みする
    if (cb.checked) maybeLoadEntry(entry);
    // 非表示で読み込みが遅延されていた viewport クエリ系は ON 時に即時再クエリ
    if (cb.checked && item._viewportQuery) requeryViewportLayers([entry]);
    entry._groupCtl?.sync();
    liveWritebackEntries(layerEntries);
  });
  row.append(cb);

  // 読込ステータス(読込中スピナー / 未読込 / 読込失敗)表示
  const statusEl = document.createElement("span");
  statusEl.className = "layer-status";
  entry.statusEl = statusEl;
  syncRowStatus(entry);

  const legendSpec = legendEntries?.[0]?.spec || defaultLegendSpec(item);
  if (!legendMulti && legendSpec) {
    const sw = document.createElement("img");
    sw.className = "legend-swatch";
    sw.src = qmlLegendSwatchDataUrl(legendSpec);
    row.append(sw);
  }

  const name = document.createElement("span");
  name.textContent = entry._leaf || item.url;
  if (item.title && item.title !== entry._leaf) name.title = item.title;
  // ベクターレイヤは名前クリックで「属性テーブル」ウィジェットを開く
  if (VECTOR_TYPES.has(item.type)) {
    name.style.cursor = "pointer";
    name.title = "属性一覧を表示";
    name.addEventListener("click", () => attrWidget.open(String(layerEntries.indexOf(entry))));
  }
  row.append(name);
  row.append(statusEl);

  const fb = document.createElement("button");
  fb.type = "button";
  fb.className = "layer-focus";
  fb.textContent = "📍";
  fb.title = "レイヤーへ移動";
  fb.addEventListener("click", ev => {
    ev.preventDefault(); ev.stopPropagation();
    focusEntry(entry);
  });
  row.append(fb);

  // クエリ系レイヤーの絞り込み条件変更（Cesium 版の ⏷ ボタン相当）
  if (QUERY_TYPES.has(item.type)) {
    const qb = document.createElement("button");
    qb.type = "button";
    qb.className = "layer-filter";
    qb.textContent = "⏷";
    qb.title = (item.type === "sql" || item.type === "ogrsql") ? "クエリを編集" : "絞り込み条件（WHERE式）を編集";
    qb.addEventListener("click", ev => {
      ev.preventDefault(); ev.stopPropagation();
      void editEntryQueryFilter(entry);
    });
    row.append(qb);
  }
  wrap.append(row);

  if (legendMulti) {
    legendBox = document.createElement("div");
    legendBox.className = "layer-legend-items";
    legendBox.hidden = !!item._legendCollapsed;
    for (const le of legendEntries) {
      const lab = document.createElement("label");
      lab.className = "legend-row";
      const lcb = document.createElement("input");
      lcb.type = "checkbox";
      lcb.checked = !item._legendHidden?.has(le.symbolName);
      lcb.disabled = !le.symbolName;
      lcb.addEventListener("change", () => {
        item._legendHidden ||= new Set();
        if (lcb.checked) item._legendHidden.delete(le.symbolName);
        else item._legendHidden.add(le.symbolName);
        if (!item._legendHidden.size) item._legendHidden = null;
        applyLegendFilter(entry);
      });
      const sw = document.createElement("img");
      sw.className = "legend-swatch";
      if (le.spec) sw.src = qmlLegendSwatchDataUrl(le.spec);
      const lbl = document.createElement("span");
      lbl.className = "legend-label";
      lbl.textContent = le.label || le.symbolName || "";
      lab.append(lcb, sw, lbl);
      legendBox.append(lab);
    }
    wrap.append(legendBox);
  }
  return wrap;
}

const expandedLayerGroups = new Set();
let timeCtl = null;

// time=/time_end= オプション付きレイヤを収集して時刻スライダーを構築する(#57)。
// setFilter で [time<=T かつ (end無し|end>=T)] を全サブレイヤへ適用する。
function refreshKascTime() {
  const specs = [];
  for (const e of layerEntries || []) {
    const spec = kascTimeSpec(e.item);
    if (!spec || !(e.lids || []).length) continue;
    const values = collectTimeValues(e.item._geojson, spec);
    if (!values.length) continue;
    specs.push({
      label: e.item.title, spec, values,
      apply: t => {
        for (const lid of e.lids) {
          try {
            const base = e.filters?.get(lid);
            const parts = ["all"];
            if (Array.isArray(base)) parts.push(base);
            if (t != null) {
              const tfVals = new Set(), teVals = new Set();
              for (const f of e.item._geojson?.features || []) {
                const p = f.properties || {};
                const s = p[spec.tf];
                if (s != null && timeKey(s) <= t) tfVals.add(s);
                if (spec.te) {
                  const ev = p[spec.te];
                  if (ev != null && timeKey(ev) >= t) teVals.add(ev);
                }
              }
              parts.push(["in", ["get", spec.tf], ["literal", [...tfVals]]]);
              if (spec.te) parts.push(["any", ["!", ["has", spec.te]], ["in", ["get", spec.te], ["literal", [...teVals]]]]);
            }
            map.setFilter(lid, parts.length > 1 ? parts : null);
          } catch (_) {}
        }
      },
    });
  }
  if (!timeCtl) {
    const host = document.getElementById("map")?.parentElement || document.body;
    timeCtl = buildKascTimeControl(host, specs);
  } else timeCtl.setLayers(specs);
}

function renderLayerRows(entries, unsupported) {
  panel.layers.innerHTML = "";

  // "グループ/レイヤ名"（"//"は排他グループ）でグループセクション化する
  const grouped = new Map();
  for (const entry of entries) {
    // list=off 付きレイヤは標準タブに出さない(地図には描画される)
    if (entry.item.opts?.list === "off") continue;
    const sp = splitKascTitle(entry.item.title);
    entry._leaf = sp.title;
    const key = `${sp.group}|${sp.exclusiveGroup ? "exclusive" : "regular"}`;
    if (!grouped.has(key)) grouped.set(key, { group: sp.group, exclusive: sp.exclusiveGroup, members: [] });
    grouped.get(key).members.push(entry);
  }

  for (const { group, exclusive, members } of grouped.values()) {
    for (const e of members) e._siblings = members;
    if (!group) {
      for (const e of members) panel.layers.append(buildLayerRow(e, false, null));
      continue;
    }
    const key = `${group}|${exclusive ? "exclusive" : "regular"}`;
    const section = document.createElement("section");
    section.className = "layer-group" + (exclusive ? " exclusive" : "");
    section.dataset.groupKey = key;
    const head = document.createElement("div");
    head.className = "layer-group-title";
    const tg = document.createElement("button");
    tg.type = "button";
    tg.className = "layer-group-toggle";
    tg.textContent = expandedLayerGroups.has(key) ? "▾" : "▸";
    tg.setAttribute("aria-expanded", String(expandedLayerGroups.has(key)));
    const gcb = document.createElement("input");
    gcb.type = exclusive ? "radio" : "checkbox";
    if (exclusive) gcb.name = `grp-excl-${key}`;
    gcb.className = "layer-group-checkbox";
    const glabel = document.createElement("span");
    glabel.className = "layer-group-label";
    glabel.textContent = group;
    head.append(tg, gcb, glabel);
    if (exclusive) {
      const badge = document.createElement("small");
      badge.className = "exclusive-badge";
      badge.textContent = "排他";
      head.append(badge);
    }
    const children = document.createElement("div");
    children.className = "layer-group-children";
    children.hidden = !expandedLayerGroups.has(key);
    for (const e of members) children.append(buildLayerRow(e, exclusive, `grp-${key}`));
    section.append(head, children);
    panel.layers.append(section);

    const ctl = {
      sync() {
        const anyOn = members.some(e => e.item.visible);
        gcb.checked = anyOn;
        gcb.indeterminate = !exclusive && anyOn && members.some(e => !e.item.visible);
      },
    };
    for (const e of members) e._groupCtl = ctl;
    ctl.sync();

    tg.addEventListener("click", () => {
      const collapsed = !children.hidden;
      children.hidden = collapsed;
      tg.textContent = collapsed ? "▸" : "▾";
      tg.setAttribute("aria-expanded", String(!collapsed));
      if (collapsed) expandedLayerGroups.delete(key);
      else expandedLayerGroups.add(key);
    });
    gcb.addEventListener("change", () => {
      if (exclusive) {
        // 排他グループ: ON → 先頭(または現表示)のみ表示、OFF → 全て非表示
        const on = gcb.checked ? (members.find(e => e.item.visible) || members[0]) : null;
        for (const e of members) {
          e.item.visible = e === on;
          if (e.cb) e.cb.checked = e === on;
          applyEntryVisibility(e);
          if (e === on) maybeLoadEntry(e);
        }
        if (on?.item._viewportQuery) requeryViewportLayers([on]);
      } else {
        for (const e of members) {
          e.item.visible = gcb.checked;
          if (e.cb) e.cb.checked = gcb.checked;
          applyEntryVisibility(e);
          maybeLoadEntry(e);
        }
        const vq = members.filter(e => gcb.checked && e.item._viewportQuery);
        if (vq.length) requeryViewportLayers(vq);
      }
      ctl.sync();
      liveWritebackEntries(layerEntries);
    });
  }

  panel.unsupported.textContent = unsupported.length
    ? `未対応行: ${unsupported.map(i => i.type).join(", ")}（Cesium 版で対応）`
    : "";
  // 開いている属性一覧ウィジェットの選択肢・行をレイヤ一覧へ追従させる
  attrWidget.refresh();
  // 凡例タブのレイヤ選択凡例も最新へ追従させる
  renderLegendPicker();
  // プラグインパネル等の外部ビュー向けに一覧更新を通知する
  window.kasugaiApi?.emit("layers-changed");
}

// ---- 段階読み込み: 行ステータス・進捗・遅延ロード ----

// renderProject の世代。プロジェクト切替/インスペクタ再適用で旧世代の
// 非同期追加が残って新しい地図を汚さないよう、追加前に世代を照合する
let renderSeq = 0;

// レイヤ行のステータス領域を entry の状態(読込中/未読込/失敗)へ同期する
function syncRowStatus(entry) {
  const el = entry.statusEl;
  if (!el) return;
  el.classList.toggle("loading", !!entry.pending);
  el.classList.toggle("deferred", !entry.pending && !!entry.deferred);
  el.classList.toggle("failed", !entry.pending && !!entry.failed);
  el.textContent = entry.pending ? "" : entry.failed ? "失敗" : entry.deferred ? "未読込" : "";
  el.title = entry.failed ? String(entry.error || "") : entry.deferred ? "表示を ON にすると読み込みます" : "";
}

// `| off` 等で初期読み込みを遅延したレイヤを、表示 ON の時点で読み込み・追加する。
// 追加位置は findInsertBeforeId で .kasc 上の正しい z 順へ割り込ませる
async function ensureEntryLoaded(entry) {
  if (!entry.deferred || entry._loading) return !entry.failed;
  entry._loading = true;
  entry.pending = true;
  syncRowStatus(entry);
  const seq = renderSeq;
  try {
    const index = layerEntries.indexOf(entry);
    const r = await addKascLayer(entry.item, lastBaseUrl, undefined, () => {
      if (seq !== renderSeq) throw new Error("プロジェクト切替のため中断");
      return findInsertBeforeId(index);
    });
    if (seq !== renderSeq) return false;
    entry.lids = r.lids;
    entry.sid = r.sid;
    entry.filters = r.filters;
    entry.opas = r.opas;
    entry.extraSids = r.extraSids || [];
    entry.item._viewportQuery = r.viewportQuery;
    entry.deferred = false;
  } catch (err) {
    if (seq !== renderSeq) return false;
    entry.failed = true;
    entry.error = (await diagnoseHubLayerError(entry.item, err))?.message || err?.message || err;
    if (!currentUnsupported.some(u => u._idx != null && u._idx === entry.item._idx && /\(読込失敗\)$/.test(u.type))) {
      currentUnsupported.push({ ...entry.item, type: `${entry.item.type}(読込失敗)` });
    }
  }
  entry.pending = false;
  entry._loading = false;
  syncRowStatus(entry);
  updateMapAttribution();
  syncDeckLayers(); // 遅延読込完了でドレープコピー対象が増えた場合に反映
  // 属性テーブル対象・凡例スウォッチが増えるため一覧を再描画する
  renderLayerRows(layerEntries, currentUnsupported);
  return !entry.failed;
}

// 表示 ON で未読込レイヤを読み込む共通フック(チェックボックス・グループ・テーマ経路)
function maybeLoadEntry(entry) {
  if (entry.item.visible !== false && entry.deferred) void ensureEntryLoaded(entry);
}

// 新規レイヤの挿入先(このレイヤの直上に来る既存レイヤ id)を解決する。
// layerEntries は .kasc 順(先頭=最前面)なので、index より手前で既に地図へ
// 追加済みの最も近いエントリの先頭レイヤ直下へ挿入すれば z 順が保たれる。
// 該当なしなら undefined(=最前面へ追加)
function findInsertBeforeId(index) {
  for (let i = index - 1; i >= 0; i--) {
    const lid = layerEntries[i]?.lids?.find(l => map.getLayer(l));
    if (lid) return lid;
  }
  return undefined;
}

// 地図下部の読込進捗ピル。完了時は「読込完了」を短時間表示して消える
const progressEl = document.querySelector("#load-progress");
const progressBar = document.querySelector("#load-progress-bar");
const progressText = document.querySelector("#load-progress-text");
let progressHideTimer = null;
function updateLoadProgress(done, total, label) {
  if (!progressEl) return;
  clearTimeout(progressHideTimer);
  progressEl.hidden = false;
  progressBar.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
  if (total > 0 && done >= total) {
    progressText.textContent = `読込完了 ${done}/${total}`;
    progressHideTimer = setTimeout(() => { progressEl.hidden = true; }, 1200);
  } else {
    progressText.textContent = `レイヤ読込中 ${done}/${total}${label ? ` — ${label}` : ""}`;
  }
}

const inspectorInput = document.querySelector("#inspector-input");

// .kasc fly_geojson: 行 → フライパス（player-api のフックへ展開。
// shared/fly-kasc.js がインスペクタ行の追記・書き戻しも面倒を見る）
const kascFlyPaths = createKascFlyPaths({
  resolveUrl: u => resolveKascUrl(u, lastBaseUrl),
  getInspectorText: () => inspectorInput.value,
  setInspectorText: v => { inspectorInput.value = v; },
});
const themeSelect = document.querySelector("#theme-select");
let currentThemes = [];
// 現在の .kasc の default_style: 行(スタイル未指定地物の既定値)。renderProject で更新
let currentDefaultStyles = null;
let currentCams = [];

// cam: プリセット + bookmark: 行(QGISブックマークXML) → カメラタブ。
// CAM / QGIS-XML の2系統をグループ見出し+それぞれの保存・読込ボタンで区別する
const CAM_GROUPS = [
  { key: "CAM", match: c => !c.bookmark, fileKey: "camsImportCamFile",
    onSave: items => downloadKascCamLines(items) },
  { key: "QGIS-XML", match: c => !!c.bookmark, fileKey: "camsImportFile",
    onSave: items => downloadQgisBookmarksXml(items) },
];
function fillCamPanel(cams) {
  panel.cams.innerHTML = "";
  for (const g of CAM_GROUPS) {
    const head = document.createElement("div");
    head.className = "cam-group-label";
    head.append(document.createTextNode(g.key));
    const save = document.createElement("button");
    save.textContent = "保存";
    save.addEventListener("click", () => g.onSave(currentCams.filter(g.match)));
    const load = document.createElement("button");
    load.textContent = "読込";
    load.addEventListener("click", () => panel[g.fileKey].click());
    head.append(save, load);
    panel.cams.append(head);
    for (const cam of cams.filter(g.match)) {
      const btn = document.createElement("button");
      btn.className = "cam-btn" + (cam.bookmark ? " bm-btn" : "");
      btn.textContent = cam.name || `${cam.latitude.toFixed(4)},${cam.longitude.toFixed(4)}`;
      btn.addEventListener("click", () => {
        const e = cam._extent;
        if (e) map.fitBounds([[e.west, e.south], [e.east, e.north]], { padding: 40, duration: 800, maxZoom: 20 });
        else { const gc = groundCenterFromCam(cam); map.flyTo({ center: [gc.longitude, gc.latitude], zoom: heightToViewZoom(gc.latitude, cam.height, mapCanvasH()) - 1 }); }
      });
      panel.cams.append(btn);
    }
  }
}
let currentUnsupported = [];

async function loadProject(id) {
  // プロジェクト読込ごとの起動時ポータル自動表示を1回に戻す
  portalAutoOpened = false;
  const { id: loadedId, baseUrl, doc, manifest, raw, kascUrl } = await loadKascProject(id);
  switchRestore = pendingSwitchState;
  pendingSwitchState = null;
  // セッション inspector はファイルが外部更新されていなければ引継ぐ
  // (kascBase 不一致=再エクスポート等ならファイルを優先)
  const text = sessionInspectorFor(switchRestore, raw) ?? raw;
  markSessionKascBase(raw);
  inspectorInput.value = text;
  lastKascUrl = kascUrl || "";
  await renderProject(loadedId, baseUrl, text === raw ? doc : parseKasc(text), manifest);
}

// インスペクターの「登録」: 編集済み .kasc テキストを現在プロジェクトの
// baseUrl で再描画する。プロジェクトファイル自体は書き換えない
async function applyInspectorText(text) {
  const baseUrl = lastBaseUrl || projectsBaseUrl(currentProjectId);
  await renderProject(currentProjectId || "default", baseUrl, parseKasc(text));
}

// QGIS ライブ連携(#62): live.json rev 検出後の適用本体。
// .kasc テキスト不変 かつ data 変更のみ → geojson 系 source.setData で
// 差分更新。style 変更・テキスト変化・それ以外の型は全適用へ。
async function liveApplyText(text, { changed = [], full = false, manifest = null } = {}) {
  const current = (inspectorInput.value || "").trim();
  const styleChanged = (manifest?.changed || [])
    .some(c => c && typeof c === "object" && c.style);
  if (full || styleChanged || String(text || "").trim() !== current) {
    inspectorInput.value = text;
    await applyInspectorText(text);
    return;
  }
  const targets = new Set(
    changed.map(t => normKascTitle(t)).flatMap(t => [t, t.split("/").pop()]));
  const entries = layerEntries.filter(e =>
    !changed.length || targets.has(normKascTitle(e.item?.title || "")));
  const canFast = entries.length > 0 && entries.every(e =>
    ["geojson", "layer"].includes(e.item.type)
    && e.sid && typeof map.getSource(e.sid)?.setData === "function");
  if (!canFast) {
    inspectorInput.value = text;
    await applyInspectorText(text);
    return;
  }
  for (const e of entries) {
    try {
      // where= クライアントフィルタ中・QML 適用中は URL 直指定(setData は
      // 未加工データを読み __kasc_* が消える)を避け、fetch して焼き直し済み
      // FC を流す
      if ((e.item.opts?.where || e.item._qml) && !QUERY_TYPES.has(e.item.type)) {
        const res = await fetch(resolveKascUrl(e.item.url, lastBaseUrl));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const gj = await res.json();
        e.item._geojson = gj;
        bakeEntryQml(e.item, gj);
        map.getSource(e.sid).setData(applyClientWhere(e.item, gj));
      } else {
        map.getSource(e.sid).setData(resolveKascUrl(e.item.url, lastBaseUrl));
      }
    } catch (err) { console.warn("live setData failed:", e.item.title, err); }
  }
}

// QGIS 側選択 → 地物ハイライト(#62 双方向)。
// qgis-sel ソースに一致地物だけ流し、黄色オーバーレイで表示する
let qgisSelReady = false;
function qgisSelFeatureId(f) {
  return f?.id ?? f?.properties?.id ?? f?.properties?.fid ?? f?.properties?.FID;
}
function collectQgisSelectedFeatures(sel) {
  if (Array.isArray(sel?.features)) return sel;
  const specs = Array.isArray(sel?.layers) ? sel.layers
    : (sel?.layer || Array.isArray(sel?.ids) ? [sel] : []);
  const features = [];
  for (const spec of specs) {
    const title = normKascTitle(String(spec.layer || spec.title || ""));
    if (!title) continue;
    const leaf = title.split("/").pop();
    const entry = layerEntries.find(e => normKascTitle(e.item?.title || "") === title)
      || layerEntries.find(e => normKascTitle(e.item?.title || "").split("/").pop() === leaf);
    const ids = new Set((spec.ids || []).map(v => String(v)));
    for (const f of entry?.item?._geojson?.features || []) {
      const fid = qgisSelFeatureId(f);
      if (fid != null && ids.has(String(fid))) features.push(f);
    }
  }
  return { type: "FeatureCollection", features };
}
function applyQgisSelection(sel) {
  try {
    if (!qgisSelReady) {
      const c = getSelectionColor();
      map.addSource("qgis-sel", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "qgis-sel-fill", type: "fill", source: "qgis-sel", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": c, "fill-opacity": SEL_FILL_ALPHA } });
      map.addLayer({ id: "qgis-sel-line", type: "line", source: "qgis-sel", layout: { "line-cap": "round" }, paint: { "line-color": c, "line-width": SEL_LINE_WIDTH } });
      map.addLayer({ id: "qgis-sel-circle", type: "circle", source: "qgis-sel", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": c, "circle-radius": SEL_POINT_RADIUS, "circle-stroke-color": SEL_POINT_OUTLINE, "circle-stroke-width": 1.5 } });
      qgisSelReady = true;
    }
    map.getSource("qgis-sel")?.setData(collectQgisSelectedFeatures(sel));
  } catch (_) { /* ハイライト失敗は無視 */ }
}

// ---- 地物選択ハイライト(地図上のクリックで選択した地物を強調) ----
// QGIS の「選択地物表示」に相当。local-sel ソースへ選択地物の GeoJSON を流し、
// QGIS 側選択(qgis-sel)とは別ソースで保持して互いの更新で消し合わない。
// managedLayers へは登録しない(属性ピックで選択自身を拾わないため)
let localSelReady = false;
const localSelPicked = []; // {feature: GeoJSON, baseCss} 設定変更時の再描画用
function ensureLocalSel() {
  if (localSelReady) return;
  const c = getSelectionColor();
  const col = ["coalesce", ["get", SEL_PROP], c];
  map.addSource("local-sel", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "local-sel-fill", type: "fill", source: "local-sel", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": col, "fill-opacity": SEL_FILL_ALPHA } });
  map.addLayer({ id: "local-sel-line", type: "line", source: "local-sel", layout: { "line-cap": "round" }, paint: { "line-color": col, "line-width": SEL_LINE_WIDTH } });
  map.addLayer({ id: "local-sel-circle", type: "circle", source: "local-sel", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": col, "circle-radius": SEL_POINT_RADIUS, "circle-stroke-color": SEL_POINT_OUTLINE, "circle-stroke-width": 1.5 } });
  localSelReady = true;
}
// 指定色の既定値を coalesce のフォールバックへ追従させる
function syncLocalSelPaint() {
  if (!localSelReady) return;
  const col = ["coalesce", ["get", SEL_PROP], getSelectionColor()];
  try {
    map.setPaintProperty("local-sel-fill", "fill-color", col);
    map.setPaintProperty("local-sel-line", "line-color", col);
    map.setPaintProperty("local-sel-circle", "circle-color", col);
  } catch (_) { /* スタイル未ロードは無視 */ }
}
function renderLocalSelection() {
  try {
    ensureLocalSel();
    map.getSource("local-sel")?.setData({
      type: "FeatureCollection",
      features: localSelPicked.map(p => tagSelectionFeature(p.feature, p.baseCss)),
    });
    syncLocalSelPaint();
  } catch (_) { /* ハイライト失敗は無視 */ }
}
function updateLocalSelection(list) {
  localSelPicked.length = 0;
  localSelPicked.push(...(list || []));
  renderLocalSelection();
}
// 反転モード用にヒットした地物の描画色を取り出す。描画色は fill/stroke/marker-color
// プロパティのデータドリブン式が主のため地物属性を優先し、取れなければ
// style layer のリテラル値を試す(式のまま返る場合は null → 指定色フォールバック)
function mlBaseCss(f) {
  try {
    const p = f.properties || {};
    const pc = p.fill || p.stroke || p["marker-color"] || p.color;
    if (typeof pc === "string" && pc) return pc;
    const type = f.layer?.type;
    const prop = type === "fill" ? "fill-color" : type === "line" ? "line-color" : type === "circle" ? "circle-color" : null;
    const v = prop && f.layer?.id ? map.getPaintProperty(f.layer.id, prop) : null;
    return typeof v === "string" ? v : null;
  } catch (_) { return null; }
}

// 他エンジンからの切替時、同一プロジェクトなら引き継がれたレイヤ状態
// (インスペクタ内容・テーマ選択・各レイヤの可視性)を適用する。
// 状態はモジュール評価時に即消費して保持し(データ読込完了を待たない)、
// loadProject/renderProject の初回描画へそのまま反映する
let pendingSwitchState = matchSessionState();
let switchRestore = null;

function applySwitchRestore(sw) {
  applySessionState(sw, {
    entries: layerEntries, themeSelect,
    setVisible: (e, on) => { e.item.visible = on; if (!e.unsupported) applyEntryVisibility(e); },
    rerender: () => renderLayerRows(layerEntries, currentUnsupported),
  });
}

// .kasc 文書(doc)を描画する。loadProject(ファイル読込)と
// インスペクター(テキスト適用)の共通経路

// ---- Google Maps（Maps API キー + Photorealistic 3D Tiles） ----
// 設定で ON かつキー保存済みならレイヤ一覧へ自動追加する（.kasc 宣言済みなら重複しない）
const GOOGLE_3DTILES_ID = "google-photorealistic-3dtiles";
const GOOGLE_3DTILES_URL = "https://tile.googleapis.com/v1/3dtiles/root.json";
const google3dTilesEnabled = () =>
  localStorage.getItem("googleMaps3dTiles") === "1" && !!localStorage.getItem("googleMapsApiKey");
// Google 3D Tiles(tileset.json・タイル本体とも key= 必須)向けに fetch フックを仕込む
ensureGoogleTileKeyFetch();
let lastDoc = null;

// doc.layers へ auto 印の Google 3D 行を注入する（既存の auto 行は張り替え、
// 表示状態だけは直前のものを引き継ぐ）
function injectGoogle3dTilesItem(doc) {
  const prev = (doc.layers || []).find(i => i.id === GOOGLE_3DTILES_ID);
  doc.layers = (doc.layers || []).filter(i => i.id !== GOOGLE_3DTILES_ID);
  if (!google3dTilesEnabled()) return;
  if (doc.layers.some(i => i.type === "3dtiles" && isGoogle3dTilesUrl(i.url))) return;
  doc.layers.unshift({
    id: GOOGLE_3DTILES_ID, type: "3dtiles",
    title: "Google Photorealistic 3D Tiles", url: GOOGLE_3DTILES_URL,
    visible: prev ? prev.visible !== false : true,
    _idx: -Number.MAX_SAFE_INTEGER,
  });
}

async function rerenderProjectKeepView() {
  if (!lastDoc) return;
  const c = map.getCenter(), z = map.getZoom(), b = map.getBearing(), p = map.getPitch();
  await renderProject(currentProjectId, lastBaseUrl, lastDoc);
  map.jumpTo({ center: c, zoom: z, bearing: b, pitch: p });
}

async function renderProject(loadedId, baseUrl, doc, manifest) {
  const seq = ++renderSeq;
  lastDoc = doc;
  setQgisProjectVariables(doc.projectVariables);
  injectGoogle3dTilesItem(doc);
  clearTimeout(progressHideTimer);
  if (progressEl) progressEl.hidden = true;
  removeManaged();
  layerEntries = [];
  panel.layers.innerHTML = "";
  currentProjectId = loadedId;
  applyPanelTitle(doc.title);
  currentDefaultStyles = doc.defaultStyles || null;

  // ポータル(portal:/html:/view:/link: 行)の状態を doc から再構築する
  inspectorViews.splice(0, inspectorViews.length);
  inspectorHtmlSections.splice(0, inspectorHtmlSections.length);
  inspectorNews.splice(0, inspectorNews.length, ...(doc.news || []));
  inspectorLinks.splice(0, inspectorLinks.length);
  inspectorPortalCards.splice(0, inspectorPortalCards.length);
  inspectorPortalSpec = doc.portal || null;
  inspectorPanelTitle = doc.title || null;
  activeViewName = null;
  viewSnapshot = null;
  for (const view of doc.views || []) {
    inspectorViews.push(view);
    inspectorPortalCards.push({ kind: "view", entry: view });
  }
  for (const sec of doc.htmlSections || []) {
    // parseKasc の htmlSections[].spec は「タイトル | 本文」のまま残るため、
    // Cesium 版と同じく先頭フィールドをタイトル・残りを本文として分離する
    const parts = String(sec.spec || "").split("|").map(s => s.trim());
    const body = (parts.length > 1 ? parts.slice(1).join("|") : parts[0]) || "";
    inspectorHtmlSections.push({
      title: parts.length > 1 ? parts[0] : "",
      // lastBaseUrl はこの後で代入されるため、ここでは引数の baseUrl で解決する
      spec: body.startsWith("<") ? body : resolveKascUrl(body, baseUrl),
      line: sec.line,
    });
  }
  for (const link of doc.links || []) {
    inspectorLinks.push(link);
    inspectorPortalCards.push({ kind: "link", entry: link });
  }

  if (panel.project.options.length === 0 && Array.isArray(manifest)) {
    for (const entry of manifest) {
      const opt = document.createElement("option");
      opt.value = entry.id || entry;
      opt.textContent = entry.title || entry.id || entry;
      panel.project.append(opt);
    }
    panel.project.addEventListener("change", () => loadProject(panel.project.value));
  }
  panel.project.value = loadedId;

  // 3dtiles: 行は deck.gl、fly_geojson: 行はフライパスとして対応するため
  // 未対応通知から外す。3dtiles は _idx（.kasc 上の行順）で doc.layers と
  // 混ぜてレイヤツリー順を再現する
  kascFlyPaths.setItems(doc.unsupported);
  // plugin: 行 → ユーザーパネル等の起動（url= の .kasc 埋め込み / IndexedDB id 解決。
  // plugin-storage.js の setInspectorPlugins が差分ロード/停止する）
  void window.kasugaiApi?.setInspectorPlugins?.(
    doc.unsupported.filter(i => i.type === "plugin").map(i => parseKascPluginLine(i.line))
      .filter(Boolean)
      .map(s => s.url ? { ...s, url: resolveKascUrl(s.url, baseUrl) } : s));
  const unsupported = doc.unsupported.filter(i => i.type !== "3dtiles" && i.type !== "fly_geojson" && i.type !== "mvt" && i.type !== "pmtiles" && !NON_LAYER_TYPES.has(i.type));

  currentBaseEntries = [];
  const baseEntries = currentBaseEntries;
  for (const item of doc.bases) {
    if (item.mode === "none") continue;
    if (item.mode === "transparent") { document.querySelector("#map").style.background = "transparent"; continue; }
    const { lids } = await addKascLayer(item, baseUrl);
    baseEntries.push({ item, lids });
  }
  // base: → 左下のベースマップ切替コントロール（先頭、または | off でない最初が既定）
  if (baseEntries.length) {
    const sel = panel.basemapSelect;
    sel.innerHTML = "";
    let active = baseEntries.findIndex(e => e.item.visible !== false);
    if (active < 0) active = 0;
    // "グループ/名前" タイトルは optgroup でグループ化表示する。
    // optgroup があれば select を折りたたみ可能なリスト UI へ置き換える
    appendGroupedTitleOptions(sel, baseEntries.map(e => e.item), (item, leafTitle, i) => {
      const opt = document.createElement("option");
      opt.value = i; opt.textContent = leafTitle || `base ${i}`;
      return opt;
    });
    // 「ベースマップなし」「ベースマップ透明」を先頭に明示選択肢として置く
    // (Cesium 版と同じ構成。値 -1=なし / -2=透明)
    {
      const noneOpt = document.createElement("option");
      noneOpt.value = "-1"; noneOpt.textContent = t("basemap.none");
      const transOpt = document.createElement("option");
      transOpt.value = "-2"; transOpt.textContent = t("basemap.transparent");
      sel.prepend(noneOpt, transOpt);
    }
    baseEntries.forEach((entry, i) => {
      entry.lids.forEach(lid => map.getLayer(lid) && map.setLayoutProperty(lid, "visibility", i === active ? "visible" : "none"));
    });
    // base: 行の | none / | transparent は初期でベースマップを張らない
    // (Cesium 版と同じ規則)。対応する疑似選択肢を選んだ状態にする
    const baseModeRow = (doc.bases || []).find(b => b.mode);
    if (baseModeRow) {
      baseEntries.forEach(e => e.lids.forEach(lid => map.getLayer(lid) && map.setLayoutProperty(lid, "visibility", "none")));
      sel.value = baseModeRow.mode === "transparent" ? "-2" : "-1";
    } else {
      sel.value = active;
    }
    // 初期表示は選択中の1レイヤのみ示す畳み状態で同期するため、
    // sel.value 確定後にリストを描画する
    syncBasemapList(sel);
    sel.onchange = () => {
      const v = Number(sel.value);
      baseEntries.forEach((e, i) =>
        e.lids.forEach(lid => map.getLayer(lid) && map.setLayoutProperty(lid, "visibility", i === v ? "visible" : "none")));
      // -2「ベースマップ透明」は #map 背景を透過してページ側を見せる。
      // それ以外では background: 行(未指定なら既定)へ戻す
      const mapEl = document.querySelector("#map");
      if (mapEl) mapEl.style.background = v === -2 ? "transparent" : (doc.background || "");
      syncDeckLayers(); // ベースマップのドレープコピーを選択中タイルへ差替える
      updateMapAttribution();
    };
    panel.basemap.hidden = false;
  } else {
    panel.basemap.hidden = true;
  }
  // インスペクター再適用時に前回の背景色が残らないよう、未指定は既定へ戻す
  document.querySelector("#map").style.background = doc.background || "";

  // 初期ビューはレイヤ読込を待たず即時適用する(cam/url 指定が無い場合のみ、
  // 全レイヤ読込後にデータ範囲へ fit する)
  const urlView = urlViewConsumed ? null : sessionBootView(switchRestore);
  urlViewConsumed = true;
  let needExtentFit = false;
  if (hasUrlView(urlView)) {
    map.jumpTo(urlViewToMapOptions(urlView));
  } else if (doc.cams.length) {
    const cam = doc.cams[0];
    { const gc = groundCenterFromCam(cam); map.jumpTo({ center: [gc.longitude, gc.latitude], zoom: heightToViewZoom(gc.latitude, cam.height, mapCanvasH()) - 1 }); }
  } else {
    needExtentFit = true;
  }

  // レイヤ行を先に描画して読込状態を行ごとに表示し、データは取得できた順に
  // 正しい z 順(findInsertBeforeId)で地図へ追加する。
  // `| off` のベクター行は表示 ON までデータ取得を遅延する
  const orderedItems = [...doc.layers, ...doc.unsupported.filter(i => i.type !== "fly_geojson" && !NON_LAYER_TYPES.has(i.type))]
    .sort((a, b) => (a._idx ?? 0) - (b._idx ?? 0));
  const entries = orderedItems.map(item =>
    ({ item, lids: [], sid: null, filters: null, opas: null, pending: true, unsupported: doc.unsupported.includes(item) && !["3dtiles", "mvt", "pmtiles"].includes(item.type) }));
  layerEntries = entries;
  lastBaseUrl = baseUrl;
  // QGIS ライブ双方向連携(#62): live: 行があれば live.json ポーリング開始
  configureLive(doc, {
    baseUrl,
    kascUrl: lastKascUrl || null,
    applyKascText: liveApplyText,
    getView: () => mapViewToUrl(),
    applySelection: sel => applyQgisSelection(sel),
    addLiveLayer: addLiveQgisLayer,
  });
  syncLivePanel();
  // group: 行の折りたたみ初期状態(#59)。QGIS レイヤーツリーの展開状態を再現
  applyKascGroupStates(doc.groups, expandedLayerGroups);
  renderLayerRows(entries, unsupported);
  currentUnsupported = unsupported;
  updateThemeSelect(doc.themes || []);
  // terrain: 行の垂直誇張(#60)。テレイン ON 時のみ即時反映、入力欄は常時同期
  try {
    const ex = Number(doc.terrain?.opts?.exaggeration);
    if (Number.isFinite(ex) && ex >= 0 && ex !== 1) {
      terrainExaggeration = ex;
      const inp = document.querySelector("#display-terrain-exagg");
      if (inp) inp.value = String(ex);
      if (terrainEnabled && map.getTerrain()) {
        map.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: terrainExaggeration });
      }
    }
  } catch (_) {}
  // terrain: 行の残りのオプション(engine-maplibre 監査)。
  //   shading=on|relief|both|off → DEM ソース共有の hillshade/color-relief レイヤ
  //   url=<TileJSON|{z}/{x}/{y}テンプレート> + encoding=terrarium|mapbox|custom|gsi
  //     → 任意 DEM を地形・陰影ソースとして使う(engine-cesium と同規約)
  //   generator=flat|none|off → フラット地形(テレイン OFF と同期)
  //   offset= は MapLibre に直接相当が無いため保持のみ
  try {
    const topts = doc.terrain?.opts || {};
    if (doc.terrain) {
      const sh = String(topts.shading || "").trim().toLowerCase();
      if (sh) {
        terrainHillshade = /^(on|true|1|hill|hillshade|both)$/.test(sh);
        terrainRelief = /^(relief|colorrelief|color-relief|both)$/.test(sh);
        const h = document.querySelector("#display-hillshade");
        const r = document.querySelector("#display-relief");
        if (h) h.checked = terrainHillshade;
        if (r) r.checked = terrainRelief;
      }
      const u = String(topts.url || "").trim();
      if (u) {
        const isPmtiles = /^pmtiles:\/\//i.test(u) || /\.pmtiles($|[?#])/i.test(stripPmtilesScheme(u));
        const resolved = resolveKascUrl(isPmtiles ? stripPmtilesScheme(u) : u, baseUrl);
        if (isPmtiles) {
          // terrain: url=…pmtiles — raster DEM(PNG/WebP 等)を pmtiles:// 経由の
          // raster-dem source として使う。encoding は行指定 > metadata.encoding > terrarium
          try {
            await ensurePmtiles();
            const info = await readPmtilesArchive(resolved);
            if (info.kind !== "raster") throw new Error(`tileType=${info.header.tileType} は raster DEM ではありません`);
            pmtilesProtocol.add(info.archive);
            const enc0 = String(topts.encoding || info.metadata?.encoding || "terrarium").toLowerCase();
            terrainDemSources.kasc = {
              url: pmtilesProtocolUrl(resolved),
              encoding: ["terrarium", "mapbox", "custom"].includes(enc0) ? enc0 : "terrarium",
              maxzoom: Number(topts.maxzoom) || info.header.maxZoom || 15,
              attribution: doc.terrain.attr || info.attribution || undefined,
            };
          } catch (e) {
            console.warn("terrain: PMTiles DEM を読めません:", e?.message || e);
            terrainDemSources.kasc = null;
          }
        } else {
          const enc = String(topts.encoding || "terrarium").toLowerCase();
          terrainDemSources.kasc = /\{z\}/.test(resolved)
            ? {
                tiles: [resolved], encoding: ["terrarium", "mapbox", "custom"].includes(enc) ? enc : "terrarium",
                maxzoom: Number(topts.maxzoom) || 15,
                attribution: doc.terrain.attr || undefined,
              }
            : { url: resolved };
        }
        terrainDemKey = "kasc";
        terrainEnabled = true;
        const sel = document.querySelector("#display-terrain-source");
        if (sel && !sel.querySelector('option[value="kasc"]')) {
          const o = document.createElement("option");
          o.value = "kasc";
          o.textContent = doc.terrain.title ? `terrain: ${doc.terrain.title}` : "terrain: url= 指定";
          sel.append(o);
        }
        if (sel) sel.value = "kasc";
        const tg = document.querySelector("#display-terrain");
        if (tg) tg.checked = true;
      }
      if (/^(flat|none|off)$/i.test(String(topts.generator || ""))) {
        terrainEnabled = false;
        const tg = document.querySelector("#display-terrain");
        if (tg) tg.checked = false;
      }
      // 陰影/段彩だけの指定でも DEM 未選択なら既定ソースへ(テレイン OFF のまま)
      if ((terrainHillshade || terrainRelief) && !terrainDemSources[terrainDemKey]) {
        terrainDemKey = "reearth-ellipsoid";
        const sel = document.querySelector("#display-terrain-source");
        if (sel) sel.value = terrainDemKey;
      }
      if (doc.terrain) applyTerrain();
    }
  } catch (_) {}
  // light: 行(#60): 平行光源を map.setLight へ(hillshade/fill-extrusion の照明)。
  // az=方位度・el=仰角度・intensity=0..1・color=#RRGGBB(既存行形式のまま解釈)
  try {
    const li = doc.lights?.[0]?.opts || {};
    if (doc.lights?.length) {
      const spec = { anchor: "map" };
      const az = Number(li.az), el = Number(li.el);
      if (Number.isFinite(az) || Number.isFinite(el)) {
        spec.position = [
          1.15,
          Number.isFinite(az) ? az : 0,
          Number.isFinite(el) ? Math.max(0, Math.min(90 - el, 180)) : 30,
        ];
      }
      const inten = Number(li.intensity);
      if (Number.isFinite(inten)) spec.intensity = Math.min(Math.max(inten, 0), 1);
      if (typeof li.color === "string" && /^#[0-9a-f]{6}$/i.test(li.color.trim())) {
        spec.color = li.color.trim();
      }
      // 6.23 拡張: ambient-color/ambient-intensity/shadow-intensity(環境光・影の強さ)
      const hexL = v => (/^#[0-9a-f]{6}$/i.test(String(v || "").trim()) ? String(v).trim() : null);
      const ac = hexL(li.ambientcolor ?? li["ambient-color"]);
      if (ac) spec["ambient-color"] = ac;
      const ai = Number(li.ambient ?? li["ambient-intensity"]);
      if (Number.isFinite(ai)) spec["ambient-intensity"] = Math.min(Math.max(ai, 0), 1);
      const si = Number(li.shadow ?? li["shadow-intensity"]);
      if (Number.isFinite(si)) spec["shadow-intensity"] = Math.min(Math.max(si, 0), 1);
      map.setLight(spec);
    }
  } catch (_) {}
  // scene3d: 行の background=#RRGGBB → sky-color、fog 系 opts → sky の fog/大気プロパティへ(#60)
  // fogcolor=#RRGGBB horizoncolor=#RRGGBB horizonfogblend=N foggroundblend=N skyhorizonblend=N atmosphereblend=N
  try {
    const so = doc.scene3d?.opts || {};
    const sbg = String(so.background || "").trim();
    scene3dSkyColor = /^#[0-9a-f]{6}$/i.test(sbg) ? sbg : null;
    const hex = v => (/^#[0-9a-f]{6}$/i.test(String(v || "").trim()) ? String(v).trim() : null);
    const num = v => (Number.isFinite(Number(v)) ? Number(v) : null);
    const fog = {};
    const fc = hex(so.fogcolor), hc = hex(so.horizoncolor);
    if (fc) fog["fog-color"] = fc;
    if (hc) fog["horizon-color"] = hc;
    const fb = num(so.horizonfogblend), gb = num(so.foggroundblend);
    const sb = num(so.skyhorizonblend), ab = num(so.atmosphereblend);
    if (fb != null) fog["horizon-fog-blend"] = fb;
    if (gb != null) fog["fog-ground-blend"] = gb;
    if (sb != null) fog["sky-horizon-blend"] = sb;
    if (ab != null) fog["atmosphere-blend"] = ab;
    scene3dFogOpts = Object.keys(fog).length ? fog : null;
    applySkyAndFog();
  } catch (_) {}

  // エンジン切替の引継ぎ状態を初期描画へ反映(初回のみ)
  const sw = switchRestore; switchRestore = null;
  if (sw) applySwitchRestore(sw);

  const isDeferred = it => VECTOR_TYPES.has(it.type) && it.visible === false;
  // 残りの読込対象(=読み込み中を含む)を「残りN: 名前…」で進捗に出す
  const restLabel = () => {
    const rest = entries.filter(e => e.pending && !isDeferred(e.item))
      .map(e => splitKascTitle(e.item.title).title || e.item.title || e.item.url);
    return rest.length ? `残り${rest.length}: ${rest.slice(0, 3).join(", ")}${rest.length > 3 ? "…" : ""}` : "";
  };
  const total = entries.filter(e => !isDeferred(e.item)).length;
  let done = 0;
  if (total) updateLoadProgress(0, total, restLabel());
  await Promise.allSettled(entries.map((entry, index) => (async () => {
    const item = entry.item;
    if (entry.unsupported) { entry.pending = false; syncRowStatus(entry); return; }
    if (isDeferred(item)) {
      // `| off` ベクターはここでは読まず、表示 ON 時に ensureEntryLoaded で読む
      entry.deferred = true;
      entry.pending = false;
      syncRowStatus(entry);
      return;
    }
    try {
      const r = await addKascLayer(item, baseUrl, undefined, () => {
        if (seq !== renderSeq) throw new Error("プロジェクト切替のため中断");
        return findInsertBeforeId(index);
      });
      if (seq !== renderSeq) return;
      entry.lids = r.lids;
      entry.sid = r.sid;
      entry.filters = r.filters;
      entry.opas = r.opas;
      entry.extraSids = r.extraSids || [];
      item._viewportQuery = r.viewportQuery;
    } catch (err) {
      if (seq !== renderSeq) return;
      entry.failed = true;
      entry.error = (await diagnoseHubLayerError(item, err))?.message || err?.message || err;
      unsupported.push({ ...item, type: `${item.type}(読込失敗)` });
    }
    entry.pending = false;
    syncRowStatus(entry);
    updateMapAttribution();
    updateLoadProgress(++done, total, restLabel());
  })()));
  if (seq !== renderSeq) return;
  refreshKascTime();

  // cam/url 指定が無かった場合だけ、読み込んだレイヤの範囲へ合わせる
  if (needExtentFit) fitDataExtent();
  updateMapAttribution();
  renderLayerRows(entries, unsupported);

  // 凡例（URL 重複はまとめる）→ 凡例タブのセレクタへ
  panel.legends.innerHTML = "";
  const seenLegend = new Set();
  legendTabImages = [];
  for (const leg of doc.legends) {
    if (!leg.url || seenLegend.has(leg.url)) continue;
    seenLegend.add(leg.url);
    legendTabImages.push({ title: leg.title || "", url: resolveKascUrl(leg.url, baseUrl) });
  }
  // wms: レイヤの GetLegendGraphic 画像も凡例候補へ(engine-wms 監査)
  for (const ly of doc.layers) legendTabImages.push(...wmsLegendEntries(ly, baseUrl));
  if (!legendTabImages.length && !legendPickerLayers().length) panel.legends.textContent = "（凡例なし）";
  // legend: 画像とレイヤ凡例(QML/既定スタイル)を1つのセレクタで表示
  renderLegendPicker();

  // info: → 外部HTMLを情報タブへ埋め込み（全エンジン共通のローダ）
  void loadKascInfoContent(panel.infoLink, doc.info, baseUrl);

  // ポータルのカード/ボタンを最新の宣言へ同期する。
  // portal: 行があり open=manual でなければ起動時(プロジェクト読込後の初回)に
  // ポータルを自動表示する。インスペクタ再適用では再表示しない
  syncLizmapBasemapButton(inspectorLinks);
  updatePortalUI();
  if (!portalAutoOpened && inspectorPortalSpec?.enabled && inspectorPortalSpec.open !== "manual") {
    portalAutoOpened = true;
    openPortal();
  }

  // cam: プリセット + bookmark: 行(QGISブックマークXML) → カメラタブ
  const cams = doc.cams.concat(await loadKascBookmarks(doc.bookmarks, baseUrl));
  currentCams = cams;
  fillCamPanel(cams);
  // 各グループ見出しの「読込」ボタンが開く file input のハンドラ
  panel.camsImportFile.onchange = async e => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const added = parseQgisBookmarksXml(await f.text()).map(bm => {
      const cam = qgisBookmarkToCam(bm);
      cam.bookmark = true;
      return cam;
    });
    if (!added.length) return;
    currentCams = currentCams.concat(added);
    fillCamPanel(currentCams);
  };
  panel.camsImportCamFile.onchange = async e => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const added = parseKasc(await f.text()).cams;
    if (!added.length) return;
    currentCams = currentCams.concat(added);
    fillCamPanel(currentCams);
  };

  // 属性検索（読み込んだベクターの全属性を対象）→ 検索タブ
  panel.searchInput.onkeydown = e => {
    if (e.key !== "Enter" || !panel.searchInput.value.trim()) return;
    const needle = panel.searchInput.value.trim().toLowerCase();
    panel.searchResults.innerHTML = "";
    let count = 0;
    for (const { item } of entries) {
      for (const f of (item._geojsonViewportSource || item._geojson)?.features || []) {
        if (count >= 20) break;
        const hit = Object.entries(f.properties || {}).find(([k, v]) => String(v).toLowerCase().includes(needle));
        if (!hit) continue;
        count++;
        const row = document.createElement("div");
        row.className = "layer-row";
        row.style.cursor = "pointer";
        row.textContent = `${item.title}: ${hit[0]}=${hit[1]}`.slice(0, 60);
        row.addEventListener("click", () => {
          const env = geojsonExtent({ features: [f] });
          if (env) map.fitBounds([env.west, env.south, env.east, env.north], { padding: 80, maxZoom: 18 });
        });
        panel.searchResults.append(row);
      }
    }
    if (!count) panel.searchResults.textContent = "該当なし";
  };

  // プロジェクト再描画で管理レイヤーが removeManaged された分を含め、
  // 共有ストアの状態へ座標ピンレイヤーを再同期する
  coordPins.refresh();
}

// エントリのデータを現在の表示範囲・条件で再読み込みする。
// player-api の reloadEntryData フックと ⏷ フィルタ編集の共通経路
async function reloadEntryData(entry) {
  const { geojson } = await loadVectorItem(entry.item, lastBaseUrl, getViewBounds(), vectorHooks);
  entry.item._geojson = geojson;
  bakeEntryQml(entry.item, geojson); // 生データへ __kasc_* を焼き直す
  const env = (geojson._sourceEnv || geojsonExtent(geojson));
  if (env) entry.item._env = env;
  const src = map.getSource(entry.sid);
  if (src?.setData) src.setData(applyClientWhere(entry.item, geojson));
}

// クエリ系レイヤーの絞り込み条件を対話的に変更し、item とインスペクタ行を
// 同期して再読み込みする（Cesium 版 editLayerQueryFilter 相当）
async function editEntryQueryFilter(entry) {
  const item = entry.item;
  const isSql = item.type === "sql" || item.type === "ogrsql";
  const current = isSql ? (item.url || "") : (item.opts?.where || "");
  const input = window.prompt(isSql ? "SQLクエリを入力" : "WHERE式を入力（空欄で解除）", current);
  if (input === null) return;
  await applyEntryQueryFilter(entry, input.trim());
}

// 絞り込み条件の値適用部。⏷ プロンプトと属性テーブルの SQL ダイアログ
// 「レイヤフィルタ」の共通経路(value は WHERE 式または SELECT 文)
async function applyEntryQueryFilter(entry, value) {
  const item = entry.item;
  const isSql = item.type === "sql" || item.type === "ogrsql";
  const oldLine = item.line;
  if (isSql) {
    if (!value) return;
    item.url = value;
    item.line = `${item.type}:${item.title} | ${value}${item.visible === false ? " | off" : ""}`;
  } else {
    item.opts ||= {};
    item.opts.where = value || undefined;
    if (oldLine) item.line = rewriteKascLineOpt(oldLine, "where", value);
  }
  if (oldLine && item.line && item.line !== oldLine) {
    inspectorInput.value = inspectorInput.value
      .split(/\r?\n/).map(l => (l.trim() === oldLine ? item.line : l)).join("\n");
  }
  // QGIS ライブ連携: フィルタ変更をプロジェクトへ書き戻す
  liveWritebackEntries(layerEntries);
  if (entry.deferred) { renderLayerRows(layerEntries, currentUnsupported); return; }
  try {
    await reloadEntryData(entry);
    attrWidget.refresh();
  } catch (e) {
    console.warn("フィルタ再読み込み失敗:", item.title, e);
  }
}

// 現在の表示範囲を [w,s,e,n] (EPSG:4326) で返す。アンチメリディアン
// 跨ぎは全経度幅へ畳む(liveQueryFeatures の bbox= 引き渡し用)
function viewBbox4326() {
  const b = getViewBounds();
  if (!b) return null;
  const r = b.ranges?.[0];
  if (!r) return null;
  const west = b.ranges.length > 1 ? -180 : r.west;
  const east = b.ranges.length > 1 ? 180 : r.east;
  return [west, b.south, east, b.north];
}

// QGIS Live「Add to Canvas」: カタログ title を表示範囲(bbox)で
// /live/features から取得して geojson エントリとして追加する。
// liveSource を付けてカメラ停止ごとの範囲追従再取得対象にする
async function addLiveQgisLayer(title) {
  const t = String(title);
  const existing = layerEntries.find(e => e.item.liveSource?.title === t);
  if (existing) {
    await reloadLiveEntry(existing);
    return { added: existing.item._geojson?.features?.length ?? 0 };
  }
  // 同名レイヤが既に live kasc へ載っているなら二重追加しない
  // (非表示 | off なら「表示にする」操作として扱う)
  const inKasc = layerEntries.find(e =>
    (e.item.sourceTitle || e.item.title) === t);
  if (inKasc) {
    if (inKasc.item.visible === false) {
      inKasc.item.visible = true;
      maybeLoadEntry(inKasc);
      renderLayerRows(layerEntries, currentUnsupported);
    }
    return { added: 0, existing: true };
  }
  const data = await liveQueryFeatures(t, { bbox: viewBbox4326(), limit: 10000 });
  if (!data?.ok) throw new Error(data?.reason || data?.error || "query failed");
  const fc = data.geojson || { type: "FeatureCollection", features: [] };
  const url = URL.createObjectURL(new Blob(
    [JSON.stringify(fc)], { type: "application/geo+json" }));
  const item = {
    type: "geojson",
    title: t,
    sourceTitle: t,
    url,
    visible: true,
    liveSource: { title: t },
    _idx: (layerEntries.at(-1)?.item._idx ?? 0) + 1,
  };
  const entry = { item, lids: [], sid: null, filters: null, opas: null,
    pending: true, deferred: true };
  layerEntries.push(entry);
  renderLayerRows(layerEntries, currentUnsupported);
  await ensureEntryLoaded(entry);
  return { added: fc.features.length, truncated: !!data.truncated };
}

// liveSource レイヤーの表示範囲追従再取得(moveend から呼ばれる)。
// 取得した FC で _geojson を差し替え、QML 焼き込みを再適用して
// 既存ソースへ setData する(requeryViewportLayers と同じ反映経路)
async function reloadLiveEntry(entry) {
  const t = entry.item.liveSource?.title;
  if (!t || !entry.sid) return;
  const data = await liveQueryFeatures(t, { bbox: viewBbox4326(), limit: 10000 });
  if (!data?.ok) return;
  const geojson = data.geojson || { type: "FeatureCollection", features: [] };
  entry.item._geojson = geojson;
  bakeEntryQml(entry.item, geojson);
  const env = (geojson._sourceEnv || geojsonExtent(geojson));
  if (env) entry.item._env = env;
  const src = map.getSource(entry.sid);
  if (src?.setData) src.setData(applyClientWhere(entry.item, geojson));
  syncDeckLayers();
  attrWidget.refresh();
}

// bbox=auto / :bbox 系レイヤーを現在の表示範囲で再クエリする
function requeryViewportLayers(entries) {
  const bounds = getViewBounds();
  for (const entry of entries) {
    loadVectorItem(entry.item, lastBaseUrl, bounds, vectorHooks).then(({ geojson }) => {
      entry.item._geojson = geojson;
      bakeEntryQml(entry.item, geojson); // 生データへ __kasc_* を焼き直す
      const env = (geojson._sourceEnv || geojsonExtent(geojson));
      if (env) entry.item._env = env;
      const src = map.getSource(entry.sid);
      if (src?.setData) src.setData(applyClientWhere(entry.item, geojson));
      syncDeckLayers(); // ドレープコピーのデータ更新
      attrWidget.refresh(); // 表示範囲分の行が差し替わった場合に追従
    }).catch(err => console.warn("viewport requery 失敗:", entry.item.title, err));
  }
}

// ---- ツール（計測・標高断面・見通し・緯度経度グリッド・エクスポート）----
// オーバーレイは geojson ソースへ FC を流し、kind プロパティでスタイル分岐する
const TOOL_SRC = "kasc-tools-src";
const GRAT_SRC = "kasc-grat-src";
let toolLayersReady = false;
function ensureToolLayers() {
  if (toolLayersReady || !map.isStyleLoaded?.()) return;
  try {
    if (!map.getSource(TOOL_SRC)) {
      map.addSource(TOOL_SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "kasc-tools-poly", type: "fill", source: TOOL_SRC,
        filter: ["==", ["get", "kind"], "poly"],
        paint: { "fill-color": ["coalesce", ["get", "color"], "#ffff00"], "fill-opacity": 0.25 } });
      map.addLayer({ id: "kasc-tools-line", type: "line", source: TOOL_SRC,
        filter: ["in", ["get", "kind"], ["literal", ["line", "los-line", "los-ok", "los-bad"]]],
        paint: { "line-color": ["coalesce", ["get", "color"], ["match", ["get", "kind"], "los-ok", "#32cd32", "los-bad", "#ff0000", "los-line", "#ffa500", "#ffff00"]], "line-width": 3 } });
      map.addLayer({ id: "kasc-tools-circle", type: "circle", source: TOOL_SRC,
        filter: ["in", ["get", "kind"], ["literal", ["point", "los-block", "hover"]]],
        paint: { "circle-radius": 5, "circle-color": ["coalesce", ["get", "color"], ["match", ["get", "kind"], "los-block", "#ff0000", "hover", "#00bfff", "#ffff00"]], "circle-stroke-color": "#000", "circle-stroke-width": 1.5 } });
      map.addLayer({ id: "kasc-tools-label", type: "symbol", source: TOOL_SRC,
        filter: ["has", "text"],
        layout: { "text-field": ["get", "text"], "text-size": 11, "text-offset": [0, -0.8], "text-anchor": "bottom" },
        paint: { "text-color": "#fff", "text-halo-color": "#000", "text-halo-width": 1.5 } });
    }
    if (!map.getSource(GRAT_SRC)) {
      map.addSource(GRAT_SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "kasc-grat-line", type: "line", source: GRAT_SRC,
        filter: ["==", ["get", "kind"], "grat"],
        paint: { "line-color": "#888888", "line-opacity": 0.55, "line-width": 1 } });
      map.addLayer({ id: "kasc-grat-label", type: "symbol", source: GRAT_SRC,
        filter: ["==", ["get", "kind"], "grat-label"],
        layout: { "text-field": ["get", "text"], "text-size": 11 },
        paint: { "text-color": "#fff", "text-halo-color": "#000", "text-halo-width": 1.5 } });
    }
    toolLayersReady = true;
  } catch (_) { /* スタイル再構築中は次回 */ }
}
const toolOverlayOf = srcId => ({
  update: fc => { ensureToolLayers(); try { map.getSource(srcId)?.setData(fc); } catch (_) {} },
});

const geoTools = initGeoTools2d({
  overlay: toolOverlayOf(TOOL_SRC),
  graticuleOverlay: toolOverlayOf(GRAT_SRC),
  getBounds: () => {
    try {
      const b = map.getBounds();
      const norm = d => { const x = ((d + 180) % 360 + 360) % 360 - 180; return x === -180 ? 180 : x; };
      return { west: norm(b.getWest()), south: b.getSouth(), east: norm(b.getEast()), north: b.getNorth() };
    } catch (_) { return null; }
  },
  setCursor: c => { map.getCanvas().style.cursor = c; },
  setInteractive: on => { try { on ? map.doubleClickZoom.disable() : map.doubleClickZoom.enable(); } catch (_) {} },
  // テレイン ON 時は DEM タイルから標高を取る（取れなければ地理院標高APIへフォールバック）
  sampleTerrain: async lnglats => {
    if (!terrainEnabled || !map.getTerrain?.()) return null;
    return lnglats.map(p => {
      try { const h = map.queryTerrainElevation([p.lng, p.lat]); return Number.isFinite(h) ? h : null; }
      catch (_) { return null; }
    });
  },
  fitBounds: box => { try { map.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: 30, duration: 400 }); } catch (_) {} },
  getOrderedLayerItems: () => layerEntries.map((e, i) => (e.item.id ||= String(i), e.item)),
  isVectorLayerItem: item => !!item && VECTOR_TYPES.has(item.type),
  isQueryLayerItem: item => !!item && (item._viewportQuery || isViewportQueryItem(item)),
  getLayerGeoJson: id => { const it = layerEntries.find(e => e.item.id === id)?.item; return it?._geojsonViewportSource || it?._geojson || null; },
});

// ミニマップ（表示>一般トグル。Leaflet 遅延ロード・範囲矩形+クリック移動）
const minimap = createMinimap({
  container: "#minimap",
  checkbox: "#display-minimap",
  button: "#basemap-minimap",
  tileUrl: () => currentBaseEntries[Number(panel.basemapSelect?.value ?? 0)]?.item?.url || "",
  getBounds: () => {
    const b = map.getBounds();
    return [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]];
  },
  flyTo: ({ lng, lat }) => map.easeTo({ center: [lng, lat], duration: 400 }),
});
map.on("move", minimap.scheduleUpdate);

// 3D Tiles ドレープ品質: ズーム確定で terrain カバー FBO を現在解像度へ作り直す
map.on("zoomend", () => invalidateDeckTerrainCovers(deckOverlay?._deck));

// deck(3dtiles)は MapLibre レイヤではないため minzoom/maxzoom が効かない。
// 縮尺表示(minScale=/maxScale=)指定の deck def はズームに応じて zoomHidden を更新する
map.on("zoomend", () => {
  let dirty = false;
  for (const def of deckDefs.values()) {
    const v = itemVisZoom(def.item);
    if (!v) { if (def.zoomHidden) { def.zoomHidden = false; dirty = true; } continue; }
    const z = map.getZoom();
    const zh = (v.minzoom != null && z < v.minzoom) || (v.maxzoom != null && z > v.maxzoom);
    if (zh !== !!def.zoomHidden) { def.zoomHidden = zh; dirty = true; }
  }
  if (dirty) syncDeckLayers();
});

// 表示範囲の移動に追従して URL 反映 + 再クエリする
let requeryTimer = null;
map.on("moveend", () => {
  // QGIS ライブ連携: カメラ停止で QGIS キャンバスへ逆通知(#62)
  liveNotifyCamera();
  // 初期URLを読み取る前の初回moveendでパーマリンクを上書きしないよう消費済みを待つ
  if (urlViewConsumed) writeUrlView(mapViewToUrl(), lastKascUrl ? undefined : currentProjectId);
  minimap.scheduleUpdate();
  geoTools.scheduleGraticule();
  const targets = layerEntries.filter(e => e.item._viewportQuery && e.item.visible !== false);
  // QGIS Live「Add to Canvas」由来レイヤーの表示範囲追従再取得
  const liveTargets = layerEntries.filter(e => e.item.liveSource && e.item.visible !== false);
  // bbox=auto / :bbox の初回読込に失敗したレイヤーは、移動後の表示範囲で自動リトライする
  // （Cesium 版 reloadFailedVectorLayer 相当。失敗 spec は entry.failed が担う）
  const retry = layerEntries.filter(e => e.item.visible !== false && e.failed && !e.pending && !e._loading && isViewportQueryItem(e.item));
  if (!targets.length && !liveTargets.length && !retry.length) return;
  clearTimeout(requeryTimer);
  requeryTimer = setTimeout(() => {
    if (targets.length) requeryViewportLayers(targets);
    for (const e of liveTargets) void reloadLiveEntry(e);
    for (const entry of retry) {
      entry.deferred = true; // ensureEntryLoaded 経路で再マウントする
      entry.failed = false;
      void ensureEntryLoaded(entry);
    }
  }, 400);
});

// 地物クリック → 属性タブを自動で開いて属性を表示(Cesium 版 attr-panel と同様)
// WMS GetFeatureInfo の応答順序管理(新しいクリックで古い応答を破棄)
let wmsClickSeq = 0;

map.on("click", e => {
  // 計測・断面・見通しツールのモードがアクティブなら属性ピックより優先して頂点拾いに使う
  if (geoTools.handleClick(e.lngLat)) return;
  const features = map.queryRenderedFeatures(e.point, { layers: managedLayers });
  // 重なった地物を全件拾う。同一地物が fill/line/symbol の複数スタイルレイヤに
  // またがってヒットするため、ソース+属性で重複を除外する
  const seen = new Set();
  const records = [];
  const selList = [];
  const pushFeature = (f, sid, entry) => {
    const props = f.properties || {};
    const fid = f.id ?? props.id ?? props.fid
      ?? JSON.stringify(Object.fromEntries(Object.entries(props).filter(([k]) => !k.startsWith("__kasc_"))));
    const key = `${sid}|${fid}`;
    if (seen.has(key)) return;
    seen.add(key);
    records.push({
      title: entry ? (entry.item.title || entry.item.url) : null,
      entries: attrEntriesFromProps(f.properties, qmlFieldMetaFor(entry?.item), "wms"),
      layerId: entry ? String(layerEntries.indexOf(entry)) : null,
      // 反転マスク地物は論理ジオメトリへ戻す(flyTo 範囲が世界矩形にならないよう)
      feature: entry?.item?._qml?.inverted && f.geometry
        ? { ...f, geometry: logicalPickGeom(f.geometry, true) || f.geometry }
        : f,
      flyable: !!f.geometry,
    });
    // 選択ハイライト用にジオメトリ付きの GeoJSON を保持する
    // (反転マスクの世界矩形は論理ジオメトリへ戻してから保持)
    if (f.geometry) {
      const gjson = typeof f.toJSON === "function" ? f.toJSON()
        : { type: "Feature", geometry: f.geometry, properties: f.properties || {} };
      if (gjson?.geometry) {
        gjson.geometry = logicalPickGeom(gjson.geometry, !!entry?.item?._qml?.inverted) || gjson.geometry;
        selList.push({ feature: gjson, baseCss: mlBaseCss(f) });
      }
    }
  };
  for (const f of features) {
    const entry = layerEntries.find(en => en.sid === f.source);
    // 反転マスク(世界矩形塗り)は元地物の外側領域でもヒットするため、
    // 論理ジオメトリに含まれないヒットは落とす(タイル切り抜きで外環が
    // 変形するためレイヤの inverted フラグで判定する)
    if ((entry?.item?._qml?.inverted || isWorldMaskedGeom(f.geometry))
        && !pointInFeature(e.lngLat.lng, e.lngLat.lat, f, !!entry?.item?._qml?.inverted)) continue;
    pushFeature(f, f.source, entry);
  }
  // 塗り無しポリゴン内部・反転マスクの穴など、レンダリング hit-test に乗らない
  // クリックをソース地物の包含判定で拾う
  const zNow = map.getZoom();
  for (const entry of layerEntries) {
    if (!entry.sid || entry.item?.visible === false) continue;
    // 縮尺範囲外で非描画のレイヤは拾わない(全サブレイヤが範囲外なら除外)
    const lids = entry.lids || [];
    if (lids.length && !lids.some(lid => {
      const l = map.getLayer(lid);
      return l && zNow >= (l.minzoom ?? 0) && zNow < (l.maxzoom ?? 24);
    })) continue;
    const src = map.getSource(entry.sid);
    // maplibre の GeoJSONSource._data は "geojson" 文字列なので serialize().data
    // (FC オブジェクト)を優先し、オブジェクト形のみ使う
    const sd = src?.serialize?.().data;
    const data = (sd && typeof sd === "object" ? sd : null)
      ?? (src?._data && typeof src._data === "object" ? src._data : null);
    const feats = data?.features || [];
    const masked = !!entry.item?._qml?.inverted;
    for (const f of feats) {
      if (pointInFeature(e.lngLat.lng, e.lngLat.lat, f, masked)) pushFeature(f, entry.sid, entry);
    }
  }
  // ピックした地物を選択色/反転色でハイライトする(空白クリックでは解除)
  updateLocalSelection(selList);
  // QGIS ライブ連携: 最前面の地物を QGIS 側の選択へ逆通知(#62)
  if (records[0]?.title) {
    try {
      const fid = records[0].feature?.id ?? records[0].feature?.properties?.id;
      liveNotifySelection({
        layer: records[0].title,
        longitude: e.lngLat.lng, latitude: e.lngLat.lat,
        ...(Number.isFinite(Number(fid)) ? { ids: [Number(fid)] } : {}),
      });
    } catch (_) { /* 逆通知失敗は無視 */ }
  }
  window.switchPanelTab?.("attr");
  renderAttrContent(panel.attrContent, records, { onRecordClick: rec => focusFeatureExtent(rec.feature) });
  // WMS GetFeatureInfo: 可視 wms レイヤへクリック点の属性問い合わせを発行し、
  // ベクターのピック結果へ追記して再描画する(応答は非同期・seq で古い結果を破棄)
  const wmsItems = layerEntries.filter(en => {
    if (en.item?.type !== "wms") return false;
    const lids = en.lids || [];
    return lids.some(lid => map.getLayer(lid) && map.getLayoutProperty(lid, "visibility") !== "none");
  }).map(en => en.item);
  if (wmsItems.length) {
    const seq = ++wmsClickSeq;
    const b = map.getBounds();
    const degWin = wmsDegWindow(b.getEast() - b.getWest(), map.getCanvas().clientWidth || 1);
    void queryWmsFeatureInfos(wmsItems, e.lngLat.lng, e.lngLat.lat, degWin).then(wmsRecs => {
      if (seq !== wmsClickSeq || !wmsRecs.length) return;
      renderAttrContent(panel.attrContent, [...records, ...wmsRecs], { onRecordClick: rec => focusFeatureExtent(rec.feature) });
    });
  }
});

// ツールモード: 右クリック確定とラバーバンドプレビュー
map.on("contextmenu", e => {
  if (geoTools.handleRightClick()) {
    e.preventDefault?.();
    e.originalEvent?.preventDefault();
  }
});
map.on("mousemove", e => { geoTools.handleMouseMove(e.lngLat); });

map.on("load", () => {
  void (async () => {
    // ui.config.json の UI カスタマイズを初期描画前に適用
    try { await initUiConfig(); } catch (e) { console.warn("[ui-config]", e); }
    try { await loadProject(); } catch (err) {
      panel.unsupported.textContent = String(err.message || err);
    }
    applyTerrain();
  })();
});

// QGIS Live 操縦パネル(live: 行検出時にパネル先頭へ表示)
mountLivePanel(document.querySelector("#panel"));

// ?follow[=<base>] → geo_webview の /live/state をポーリングして表示を追従
// (shared/live.js の live セッションへ統合。pitch は保持される)
configureFollow({
  apply: (s, { topdown }) => {
    const opt = {};
    if (typeof s.lon === "number" && typeof s.lat === "number") opt.center = [s.lon, s.lat];
    // /live/state の zoom は OL 規約(256px基準)のため -1
    if (typeof s.zoom === "number") opt.zoom = s.zoom - 1;
    if (typeof s.rotation === "number") opt.bearing = s.rotation;
    if (topdown) opt.pitch = 0;
    map.jumpTo(opt);
  },
});

// ベースマップコントロールの最小化トグル
document.querySelector("#basemap-toggle").addEventListener("click", e => {
  const ctl = document.querySelector("#basemap-ctl");
  const collapsed = ctl.classList.toggle("collapsed");
  e.currentTarget.textContent = collapsed ? "+" : "−";
  e.currentTarget.setAttribute("aria-label", collapsed ? "展開" : "最小化");
});

// ナビゲーションツールバー（OpenLayers/Cesium 版と同型の右上配置:
// 方位コンパス＋北リセット・全体表示・最小化トグル）
{
  const compass = document.querySelector("#nav-compass");
  const rotInput = document.querySelector("#display-rotation");
  // bearing → コンパス針と設定タブの回転入力へ反映。
  // 針は Cesium と同じく -heading 回転（bearing が heading 相当のため -b）
  map.on("move", () => {
    const b = map.getBearing();
    if (compass) compass.style.transform = `rotateZ(${-b}deg)`;
    if (rotInput && document.activeElement !== rotInput) rotInput.value = String(Math.round(b));
  });
  compass?.addEventListener("click", () => {
    map.easeTo({ bearing: 0, duration: 300 });
    if (rotInput) rotInput.value = "0";
  });
  document.querySelector("#nav-home")?.addEventListener("click", () => {
    // データ範囲が取れない場合は初期ビュー（東京駅付近）へ戻す
    if (!fitDataExtent({ duration: 800 })) {
      map.easeTo({ center: [139.767, 35.681], zoom: 10, bearing: 0, duration: 800 });
    }
  });
  document.querySelector("#navigation-toggle")?.addEventListener("click", e => {
    const bar = e.currentTarget.closest(".navigation-toolbar");
    if (bar.classList.contains("collapsed")) {
      bar.classList.remove("collapsed");
    } else if (bar.classList.contains("compass-only")) {
      bar.classList.replace("compass-only", "collapsed");
    } else {
      bar.classList.add("compass-only");
    }
    const collapsed = bar.classList.contains("collapsed");
    e.currentTarget.textContent = collapsed ? "+" : "−";
    e.currentTarget.setAttribute("aria-label", collapsed ? "展開" : "最小化");
    e.currentTarget.title = collapsed ? "展開" : "最小化";
  });
}

// 🌐 ボタン: 現在の表示位置を Google Earth (Web) で開く。
// heading は bearing の符号反転（getViewState と同規則）、
// tilt は pitch、distance は実ビューポート高 + 垂直FOV60° 換算の
// カメラ高で、傾斜時は高さ/cos(tilt) で視線距離へ換算
function openGoogleEarth() {
  try {
    const c = map.getCenter();
    const heading = ((map.getBearing()) % 360 + 360) % 360;
    const tilt = Math.max(0, Math.min(90, map.getPitch()));
    const tiltRad = tilt * Math.PI / 180;
    const vh = map.getCanvas().clientHeight || map.getContainer().clientHeight;
    const height = Math.max(50, zoomToCamHeightView(c.lat, map.getZoom() + 1, vh));
    const distance = tiltRad > 0.01 ? height / Math.cos(tiltRad) : height;
    const url = `https://earth.google.com/web/@${c.lat.toFixed(6)},${c.lng.toFixed(6)},0a,${distance.toFixed(2)}d,35y,${heading.toFixed(1)}h,${tilt.toFixed(1)}t,0r`;
    window.open(url, "_blank", "noopener");
  } catch (e) { console.error("Google Earth 連携エラー:", e); }
}
document.querySelector("#basemap-globe").addEventListener("click", openGoogleEarth);

// ---- テレイン(3D地形): raster-dem ソース + map.setTerrain ----
// raster-dem は Terrarium/Mapbox encoding のタイルのみ読める
// (地理院 dem_png は独自 encoding のため MapLibre では使えない)
const TERRAIN_SOURCE_ID = "kasc-terrain-dem";
const terrainDemSources = {
  // Cesium 版 demSources と同じ Re:Earth Terrain。terrarium encoding の
  // TileJSON を配信している（z14・全球。mapterhorn-egm08 ベース）
  "reearth-ellipsoid": { url: "https://terrain.reearth.land/terrarium/ellipsoid/tilejson.json" },
  reearth: { url: "https://terrain.reearth.land/terrarium/elevation/tilejson.json" },
  mapterhorn: { url: "https://tiles.mapterhorn.com/tilejson.json" },
  aws: {
    tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
    maxzoom: 15,
    attribution: "© AWS Terrain Tiles / Mapzen",
  },
  maplibre: { url: "https://demotiles.maplibre.org/terrain-tiles/tiles.json" },
};
let terrainEnabled = true;
let terrainDemKey = "reearth-ellipsoid"; // 既定は楕円体高 DEM を ON。terrain: 行や UI 操作で明示的に OFF/別ソースへ切替できる
let terrainExaggeration = 1;
let appliedTerrainDemKey = null;
// 陰影・標高段彩レイヤ(テレインと同じ DEM ソースを共有。3D 地形 OFF でも
// 単独で陰影/段彩だけ敷ける)。terrain: 行の shading= と表示設定が触る
let terrainHillshade = false;
let terrainRelief = false;
const HILLSHADE_LAYER_ID = "kasc-terrain-hillshade";
const RELIEF_LAYER_ID = "kasc-terrain-relief";

// hillshade/color-relief は全データレイヤの下・ベースマップの上に敷く。
// 挿入位置は「ベースマップ以外の最初の管理レイヤ」の直下(ベースレイヤの
// 下に挿すと不透過タイルで隠れて見えない)
function shadingBeforeId() {
  const baseLids = new Set((currentBaseEntries || []).flatMap(e => e.lids || []));
  return managedLayers.find(l =>
    l !== HILLSHADE_LAYER_ID && l !== RELIEF_LAYER_ID &&
    !baseLids.has(l) && map.getLayer(l));
}
function removeShadingLayers() {
  for (const lid of [HILLSHADE_LAYER_ID, RELIEF_LAYER_ID]) {
    if (map.getLayer(lid)) map.removeLayer(lid);
  }
}
function syncShadingLayers() {
  const hasDem = !!map.getSource(TERRAIN_SOURCE_ID);
  const before = shadingBeforeId();
  if (terrainRelief && hasDem && !map.getLayer(RELIEF_LAYER_ID)) {
    // 標高段彩(color-relief)。低地の緑→高所の白の簡易山地ランプを既定にする
    map.addLayer({
      id: RELIEF_LAYER_ID, type: "color-relief", source: TERRAIN_SOURCE_ID,
      paint: {
        "color-relief-opacity": 0.8,
        "color-relief-color": ["interpolate", ["linear"], ["elevation"],
          -100, "#6baed6", 0, "#3d8c40", 300, "#8fbf5a", 800, "#d9c07a",
          1500, "#a07850", 2500, "#e8e8e8", 3800, "#ffffff"],
      },
    }, before);
  } else if (!terrainRelief && map.getLayer(RELIEF_LAYER_ID)) {
    map.removeLayer(RELIEF_LAYER_ID);
  }
  if (terrainHillshade && hasDem && !map.getLayer(HILLSHADE_LAYER_ID)) {
    map.addLayer({
      id: HILLSHADE_LAYER_ID, type: "hillshade", source: TERRAIN_SOURCE_ID,
      paint: {
        "hillshade-exaggeration": 0.5,
        "hillshade-shadow-color": "#473B24",
      },
    }, before);
  } else if (!terrainHillshade && map.getLayer(HILLSHADE_LAYER_ID)) {
    map.removeLayer(HILLSHADE_LAYER_ID);
  }
}

function applyTerrain() {
  // "load" は初回スタイル読込で一度しか発火しないため、プロジェクト読込等で
  // スタイル再処理中に来た呼び出しはポーリングで再試行する
  if (!map.isStyleLoaded()) { setTimeout(applyTerrain, 250); return; }
  const shadingNeeded = terrainHillshade || terrainRelief;
  if (!terrainEnabled && !shadingNeeded) {
    if (map.getTerrain()) map.setTerrain(null);
    removeShadingLayers();
    // ピッチ緩和は deck.gl overlay 側でも必要なので、overlay 無しの時だけ戻す
    if (!deckOverlay) { try { map.setMaxPitch(60); } catch (_) {} }
    regroundAllDeck();
    return;
  }
  const def = terrainDemSources[terrainDemKey];
  if (!def) return;
  // DEM ソース変更時は terrain と陰影レイヤを外してからソースを張り替える
  if (appliedTerrainDemKey !== terrainDemKey && map.getSource(TERRAIN_SOURCE_ID)) {
    map.setTerrain(null);
    removeShadingLayers();
    map.removeSource(TERRAIN_SOURCE_ID);
    appliedTerrainDemKey = null;
  }
  if (!map.getSource(TERRAIN_SOURCE_ID)) {
    const spec = { type: "raster-dem" };
    if (def.url) {
      spec.url = def.url;
      // TileJSON/PMTiles 参照でも encoding 等は source 側指定が必要なことがある
      // (pmtiles Protocol の TileJSON は encoding を返さないため)
      if (def.encoding) spec.encoding = def.encoding;
      if (def.maxzoom) spec.maxzoom = def.maxzoom;
      if (def.attribution) spec.attribution = def.attribution;
    } else {
      spec.tiles = def.tiles;
      spec.tileSize = 256;
      spec.encoding = def.encoding || "terrarium";
      if (def.maxzoom) spec.maxzoom = def.maxzoom;
      if (def.attribution) spec.attribution = def.attribution;
    }
    map.addSource(TERRAIN_SOURCE_ID, spec);
    appliedTerrainDemKey = terrainDemKey;
  }
  if (terrainEnabled) {
    map.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: terrainExaggeration });
    // 地形を眺められるよう最大ピッチを緩和(deck.gl overlay と同じ措置)
    try { if (map.getMaxPitch() < 70) map.setMaxPitch(85); } catch (_) {}
  } else if (map.getTerrain()) {
    map.setTerrain(null);
  }
  syncShadingLayers();
  regroundAllDeck();
}

// 投影(mercator/globe)。globe 選択時は大気(setSky)を既定で付ける。
// scene3d: 行の background=#RRGGBB があれば sky-color へ反映する
let scene3dSkyColor = null;
let currentProjection = "mercator";
function applyProjection(type) {
  const t = String(type || "");
  currentProjection = /globe/i.test(t) ? "globe" : /vertical/i.test(t) ? "vertical-perspective" : "mercator";
  try { map.setProjection({ type: currentProjection }); } catch (_) { return; }
  applySkyAndFog();
}

// scene3d: 行の fog 系オプション(fogcolor=/horizoncolor=/horizonfogblend=/foggroundblend=/
// skyhorizonblend=/atmosphereblend=)を保持。globe 時の大気と mercator/terrain の霧に使う(#60)
let scene3dFogOpts = null;
function applySkyAndFog() {
  try {
    const sky = {};
    if (scene3dSkyColor) sky["sky-color"] = scene3dSkyColor;
    if (scene3dFogOpts) Object.assign(sky, scene3dFogOpts);
    if (currentProjection === "globe" || Object.keys(sky).length) {
      map.setSky(sky);
    } else {
      map.setSky(undefined);
    }
  } catch (_) { /* 古い ML や sky 非対応環境では無視 */ }
}

// DEM タイルの到着に合わせて 3D Tiles の接地高を再サンプルする。
// テレイン ON 直後・未読込領域では queryTerrainElevation が 0 を返すため、
// タイル読込(sourcedata)をトリガに遅延して再接地する
let regroundTimer = null;
map.on("sourcedata", e => {
  if (e.sourceId !== TERRAIN_SOURCE_ID) return;
  clearTimeout(regroundTimer);
  regroundTimer = setTimeout(regroundAllDeck, 300);
});

// 表示タブ: ベースマップ透過度・回転・レイヤー透過度・スケールバー・座標・ポップアップ
{
  const opacity = document.querySelector("#display-opacity");
  const rotation = document.querySelector("#display-rotation");
  const north = document.querySelector("#display-north");
  opacity?.addEventListener("input", () => {
    for (const entry of currentBaseEntries) {
      entry.lids.forEach(lid => map.getLayer(lid) && map.setPaintProperty(lid, "raster-opacity", Number(opacity.value)));
    }
  });
  rotation?.addEventListener("change", () => map.setBearing(Number(rotation.value || 0)));
  north?.addEventListener("change", () => {
    if (north.checked) { rotation.value = "0"; map.easeTo({ bearing: 0 }); }
  });

  const layerOpacity = document.querySelector("#display-layer-opacity");
  layerOpacity?.addEventListener("input", () => {
    const v = Number(layerOpacity.value);
    let deckDirty = false;
    for (const e of layerEntries) {
      for (const [lid, o] of e.opas || []) {
        if (map.getLayer(lid)) map.setPaintProperty(lid, o.prop, o.base * v);
        else if (deckDefs.has(lid)) { deckDefs.get(lid).opacity = o.base * v; deckDirty = true; }
      }
    }
    if (deckDirty) syncDeckLayers();
  });

  // スケールは他エンジンと同じ中央下へ置く（addControl は四隅のみ対応のため
  // bottom-left コンテナを index.html 側の CSS で中央寄せしている）
  const scaleCtl = new maplibregl.ScaleControl({ unit: "metric", maxWidth: 600 });
  // 全長は4分割各区間が偶数になる 1,2,5系の値のみ (200,1000,2000,5000,…)。
  // 内蔵の丸めはモジュール内関数のため _onMove ごと置き換える
  // (onAdd で move イベントへ登録されるので addControl 前に代入する)
  scaleCtl._onMove = () => {
    const el = scaleCtl._container;
    if (!el) return;
    const maxW = scaleCtl.options?.maxWidth || 100;
    const rect = map.getContainer().getBoundingClientRect();
    const a = map.unproject([rect.width / 2 - maxW / 2, rect.height / 2]);
    const b = map.unproject([rect.width / 2 + maxW / 2, rect.height / 2]);
    if (!a || !b) return;
    const px = Math.round(map.project(b).x - map.project(a).x);
    const d = Math.min(maxW, px, rect.width);
    const f = a.distanceTo(b); // m
    if (!Number.isFinite(f) || f <= 0) return;
    const meters = scaleNiceFloor(f);
    el.style.width = `${Math.round(d * (meters / f))}px`;
    const text = `${meters >= 1000 ? meters / 1000 : meters} ${meters >= 1000 ? "km" : "m"}`;
    if (el.textContent !== text) el.textContent = text;
  };
  map.addControl(scaleCtl, "bottom-left");
  document.querySelector("#display-scalebar")?.addEventListener("change", e => {
    if (e.target.checked) map.addControl(scaleCtl, "bottom-left");
    else map.removeControl(scaleCtl);
  });

  const coordsEl = document.querySelector("#map-coords");
  map.on("mousemove", e => {
    if (!coordsEl || !document.querySelector("#display-coords")?.checked) return;
    coordsEl.textContent = formatLatLng(e.lngLat.lat, e.lngLat.lng);
  });
  installLocalCrsUI({
    anchor: document.querySelector("#coords-datum"),
    pickLatLng: cb => map.once("click", e => cb(e.lngLat)),
  });
  document.querySelector("#display-coords")?.addEventListener("change", e => {
    if (coordsEl) coordsEl.style.display = e.target.checked ? "" : "none";
  });

  // 一般設定を既定値へ戻す（時刻は対象外）
  document.querySelector("#display-general-reset")?.addEventListener("click", () => {
    const setV = (sel, v, ev) => { const el = document.querySelector(sel); if (el && el.value !== String(v)) { el.value = String(v); el.dispatchEvent(new Event(ev, { bubbles: true })); } };
    const setC = (sel, on) => { const el = document.querySelector(sel); if (el && el.checked !== on) { el.checked = on; el.dispatchEvent(new Event("change", { bubbles: true })); } };
    setV("#display-opacity", 1, "input");
    setV("#display-layer-opacity", 1, "input");
    setV("#display-rotation", 0, "change");
    setC("#display-north", false);
    setC("#display-scalebar", true);
    setC("#display-coords", true);
    setV("#selection-mode", "color", "change");
    setV("#selection-color", "#ffff00", "input");
  });

  // 地物選択ハイライトの方式/色(shared/selection.js。全エンジン共通設定)
  initSelectionUI({
    modeSel: document.querySelector("#selection-mode"),
    colorInput: document.querySelector("#selection-color"),
    onChange: () => renderLocalSelection(),
  });

  // 太陽日時コントロール → 画面中心の太陽位置を計算して map.setLight（hillshade/extrusion に反映）
  const sunPos = (latDeg, lngDeg, ms) => {
    const rad = Math.PI / 180, day = 86400000;
    const d = ms / day - 0.5 + 2440588 - 2451545;
    const phi = rad * latDeg, lw = rad * -lngDeg;
    const M = rad * (357.5291 + 0.98560028 * d);
    const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
    const L = rad * (280.4665 + 0.98564736 * d) + C + Math.PI;
    const e = rad * 23.4397;
    const dec = Math.asin(Math.sin(L) * Math.sin(e));
    const ra = Math.atan2(Math.sin(L) * Math.cos(e) * -1, Math.cos(L) * -1) - Math.PI / 2;
    const sid = rad * (280.16 + 360.9856235 * d) - lw;
    const H = sid - ra;
    const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
    const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
    return { azimuth: az / rad + 180, elevation: alt / rad };
  };
  mountSunControls({ tz: document.querySelector("#ml-tz"), datetime: document.querySelector("#ml-datetime"), hour: document.querySelector("#ml-hour") },
    ms => {
      try {
        const c = map.getCenter();
        const s = sunPos(c.lat, c.lng, ms);
        map.setLight({ position: [1.15, s.azimuth, Math.max(0, 90 - s.elevation)], intensity: s.elevation > 0 ? 0.5 : 0.15 });
      } catch (_) {}
    });

  // 3D Tiles ドレープ（deck.gl TerrainExtension）。Cesium 版のドレープ対象地形=3D Tiles 相当
  [
    ["#drape-tiles3d", v => { drapeTiles3d.enabled = v; }],
    ["#drape-tiles3d-basemap", v => { drapeTiles3d.basemap = v; }],
    ["#drape-tiles3d-xyz", v => { drapeTiles3d.xyz = v; }],
    ["#drape-tiles3d-vector", v => { drapeTiles3d.vector = v; }],
    ["#drape-tiles3d-google", v => { drapeTiles3d.google = v; }],
  ].forEach(([sel, set]) => {
    document.querySelector(sel)?.addEventListener("change", e => { set(e.target.checked); syncDeckLayers(); });
  });

  // Google Maps 設定（Maps API キー + Photorealistic 3D Tiles 表示）
  const gmapsKeyInput = document.querySelector("#gmaps-api-key");
  const gmapsToggle = document.querySelector("#gmaps-3dtiles-toggle");
  const gmapsStatus = document.querySelector("#gmaps-status");
  if (gmapsKeyInput) gmapsKeyInput.value = localStorage.getItem("googleMapsApiKey") || "";
  if (gmapsToggle) gmapsToggle.checked = localStorage.getItem("googleMaps3dTiles") === "1";
  document.querySelector("#gmaps-save")?.addEventListener("click", () => {
    localStorage.setItem("googleMapsApiKey", gmapsKeyInput?.value.trim() || "");
    localStorage.setItem("googleMaps3dTiles", gmapsToggle?.checked ? "1" : "0");
    if (gmapsStatus) gmapsStatus.textContent = "保存しました";
    void rerenderProjectKeepView();
  });


  const terrainToggle = document.querySelector("#display-terrain");
  const terrainSourceSel = document.querySelector("#display-terrain-source");
  const terrainExaggInput = document.querySelector("#display-terrain-exagg");
  terrainToggle?.addEventListener("change", () => {
    terrainEnabled = terrainToggle.checked;
    // "DEMなし" 選択中に ON にした場合は既定の DEM ソースへ戻す
    if (terrainEnabled && !terrainDemSources[terrainDemKey]) {
      terrainDemKey = "reearth-ellipsoid";
      if (terrainSourceSel) terrainSourceSel.value = terrainDemKey;
    }
    applyTerrain();
  });
  terrainSourceSel?.addEventListener("change", () => {
    terrainDemKey = terrainSourceSel.value;
    // DEM ソース選択時はテレイン表示を既定 ON にする（"none"=DEMなし は OFF。
    // Cesium 版 #dem-source と同じ挙動）
    terrainEnabled = terrainDemKey !== "none";
    if (terrainToggle) terrainToggle.checked = terrainEnabled;
    applyTerrain();
  });
  terrainExaggInput?.addEventListener("input", () => {
    const v = terrainExaggInput.value === "" ? NaN : Number(terrainExaggInput.value);
    if (!Number.isFinite(v) || v < 0) return;
    terrainExaggeration = v;
    if (terrainEnabled && map.getTerrain()) {
      map.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: terrainExaggeration });
      regroundAllDeck(); // queryTerrainElevation は誇張込みのため再接地が必要
    }
  });
  document.querySelector("#display-terrain-exagg-reset")?.addEventListener("click", () => {
    if (!terrainExaggInput) return;
    terrainExaggInput.value = "1";
    terrainExaggInput.dispatchEvent(new Event("input"));
  });
  // 陰影・標高段彩(3D 地形なしでも DEM ソースを敷いて陰影表示できる)
  const hillshadeToggle = document.querySelector("#display-hillshade");
  hillshadeToggle?.addEventListener("change", () => {
    terrainHillshade = hillshadeToggle.checked;
    if (terrainHillshade && !terrainDemSources[terrainDemKey]) {
      terrainDemKey = "reearth-ellipsoid";
      if (terrainSourceSel) terrainSourceSel.value = terrainDemKey;
    }
    applyTerrain();
  });
  const reliefToggle = document.querySelector("#display-relief");
  reliefToggle?.addEventListener("change", () => {
    terrainRelief = reliefToggle.checked;
    if (terrainRelief && !terrainDemSources[terrainDemKey]) {
      terrainDemKey = "reearth-ellipsoid";
      if (terrainSourceSel) terrainSourceSel.value = terrainDemKey;
    }
    applyTerrain();
  });
  // 投影切替(mercator/globe)。globe は大気(setSky)を既定で付ける
  const projSel = document.querySelector("#display-projection");
  projSel?.addEventListener("change", () => applyProjection(projSel.value));
}

// ---- テーマ（theme: 行による可視性プリセット。QGIS マップテーマ相当） ----
function updateThemeSelect(themes) {
  currentThemes = themes || [];
  fillThemeSelect(themeSelect, currentThemes);
}

// テーマ適用: 対象レイヤの item.visible を一括更新し、
// インスペクターの .kasc テキストにも on/off を書き戻して整合を保つ
function applyKascTheme(theme) {
  const show = themeShowSet(theme);
  for (const e of layerEntries) {
    e.item.visible = show == null || kascTitleInTheme(e.item.title, show);
    applyEntryVisibility(e);
    maybeLoadEntry(e);
  }
  renderLayerRows(layerEntries, currentUnsupported);
  inspectorInput.value = rewriteKascVisibility(inspectorInput.value, show);
  void applyKascThemeStyles(theme);
  // QGIS ライブ連携: テーマ適用を QGIS プロジェクトへ書き戻す
  liveWritebackEntries(layerEntries, { theme: theme?.name });
}

// theme 行の `;style=` 指定でレイヤーの .qml を差し替えて再マウントする。
// 指定が無いレイヤーは元の style= 指定(_themeBaseStyle に保存)へ戻す。
// QGIS マップテーマが記録する名前付きスタイルの再現(Cesium と同規則)
async function applyKascThemeStyles(theme) {
  const styles = theme?.styles || {};
  for (const e of layerEntries) {
    const item = e.item;
    if (!VECTOR_TYPES.has(item.type)) continue;
    const key = normKascTitle(item.title || "");
    const rel = styles[key] ?? styles[key.split("/").pop()] ?? null;
    if (item._themeBaseStyle === undefined) item._themeBaseStyle = item.opts?.style || null;
    const target = rel ? resolveKascUrl(rel, lastBaseUrl) : item._themeBaseStyle;
    if ((item.opts?.style || null) === target) continue;
    item.opts ||= {};
    if (target) item.opts.style = target; else delete item.opts.style;
    item._qml = null;
    try {
      for (const lid of e.lids || []) { if (deckDefs.has(lid)) deckDefs.delete(lid); else if (map.getLayer(lid)) map.removeLayer(lid); }
      for (const src of [e.sid, ...(e.extraSids || [])]) if (src && map.getSource(src)) map.removeSource(src);
      e.lids = []; e.sid = null;
      syncDeckLayers();
      if (item.visible !== false && !e.unsupported) {
        const idx = layerEntries.indexOf(e);
        const r = await addKascLayer(item, lastBaseUrl, item._preloaded,
          () => findInsertBeforeId(idx < 0 ? layerEntries.length : idx));
        e.lids = r.lids; e.sid = r.sid; e.filters = r.filters; e.opas = r.opas; e.extraSids = r.extraSids || [];
        item._viewportQuery = r.viewportQuery;
        applyEntryVisibility(e);
      }
    } catch (err) { console.warn("テーマスタイルの適用に失敗:", err); }
  }
  updateMapAttribution();
}

themeSelect?.addEventListener("change", () => {
  const theme = currentThemes.find(t => t.name === themeSelect.value);
  if (theme) applyKascTheme(theme);
});

// レイヤ一覧: 全グループの一括展開/折りたたみ
document.getElementById("layer-expand-all")?.addEventListener("click", () => {
  setAllLayerGroupsExpanded(panel.layers, expandedLayerGroups, true);
});
document.getElementById("layer-collapse-all")?.addEventListener("click", () => {
  setAllLayerGroupsExpanded(panel.layers, expandedLayerGroups, false);
});

// ---- ビュー(view: 行。表示+スタイル+フィルタ+カメラ+背景を束ねた目的別プリセット) ----

// ビュー適用前の状態を記録する。ビュー解除でこの状態へ戻す
function captureViewSnapshot() {
  const items = new Map();
  for (const e of layerEntries) {
    if (!e.item?.line) continue;
    items.set(e, { visible: e.item.visible !== false, where: e.item.opts?.where });
  }
  return {
    items,
    camera: { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() },
  };
}

// ビューのメンバレイヤーか( `*` は全レイヤー)。where/style 適用対象の判定に使う
function viewHasLayer(view, item, show) {
  if (show == null) return true;
  return kascTitleInTheme(item.title, show);
}

// レイヤーに対応するビュー側指定(styles/wheres マップ。フルパス→葉名の順で照合)
function viewSpecFor(view, mapName, item) {
  const mapObj = view?.[mapName] || {};
  const key = normKascTitle(item.title || "");
  return mapObj[key] ?? mapObj[key.split("/").pop()];
}

// エントリの where= 変更を地図へ反映する。
// クエリ系/表示範囲連動系は where= を反映した再読み込み、
// それ以外の全件読み込み系はクライアント評価で source.setData だけ更新する
async function applyEntryWhere(entry) {
  const item = entry.item;
  if (!item || !VECTOR_TYPES.has(item.type) || entry.deferred || entry.unsupported) return;
  if (QUERY_TYPES.has(item.type) || item._viewportQuery) {
    await reloadEntryData(entry);
    return;
  }
  if (item._geojson) {
    map.getSource(entry.sid)?.setData?.(applyClientWhere(item, item._geojson));
    syncDeckLayers(); // ドレープコピーのデータ更新
  }
}

// ビュー適用: 表示+フィルタを反映し、スタイル差替・背景・カメラを後続適用する。
// 初回適用時はスナップショットを取る(Cesium 版 applyKascView と同規則)
async function applyKascView(view) {
  if (!view) return;
  if (!viewSnapshot) viewSnapshot = captureViewSnapshot();
  activeViewName = view.name || null;
  const show = themeShowSet(view);
  const items = layerEntries.filter(e => e.item?.line);
  for (const e of items) {
    const item = e.item;
    item.visible = show == null || kascTitleInTheme(item.title, show);
    // ビューのメンバレイヤーは ;where= がなくてもフィルタ解除まで含めて
    // ビュー指定を正とする(スナップショットで解除時に復元される)。
    // ビュー外のレイヤーのフィルタは触らない
    if (viewHasLayer(view, item, show)) {
      const where = viewSpecFor(view, "wheres", item);
      item.opts ||= {};
      if (item.type === "sql" || item.type === "ogrsql") {
        if (where) console.warn(`view:${view.name}: sql: レイヤーへの ;where= は未対応です`, item.title);
      } else {
        item.opts.where = where || undefined;
      }
    }
    applyEntryVisibility(e);
    maybeLoadEntry(e);
  }
  // インスペクターの .kasc 行へ on/off と where= を書き戻す
  // (テーマ適用と同じ規則。sql: 行はクエリ文字列が本文のため where= を書かない)
  {
    const lines = inspectorInput.value.split(/\r?\n/);
    for (const e of items) {
      const item = e.item;
      const idx = lines.findIndex(l => l.trim() === item.line);
      let newLine = rewriteKascLineVisibility(item.line, show);
      if (item.type !== "sql" && item.type !== "ogrsql") newLine = rewriteKascLineOpt(newLine, "where", item.opts?.where ?? null);
      if (idx >= 0) lines[idx] = newLine;
      item.line = newLine;
    }
    inspectorInput.value = lines.join("\n");
  }
  // where= 変更を地図へ反映(クエリ系は再読み込み、全件系はクライアントフィルタ)
  await Promise.allSettled(items.map(e => applyEntryWhere(e)));
  renderLayerRows(layerEntries, currentUnsupported);
  // ;style= 指定レイヤーの .qml 差替(テーマと同じ機構)
  void applyKascThemeStyles(view);
  // 背景地図(base=)・カメラ(cam=)は view:/portal data-* 共通ヘルパーへ
  if (view.base) applyViewBase(view.base);
  if (view.cam) applyViewCam(view.cam, `view:${view.name}`);
  // QGIS ライブ連携: ビュー適用を QGIS プロジェクトへ書き戻す
  liveWritebackEntries(layerEntries, { theme: view?.name });
  updatePortalButton();
}

// view base=/portal data-base= 共通: 背景地図をタイトル/葉名で照合して切替。
// none=ベースマップなし、transparent=地表透明(このエンジンでは全 base を消す)
function applyViewBase(rawName) {
  const name = String(rawName || "").trim();
  if (/^(none|off|なし|ベースマップなし|transparent|hide|透明)$/i.test(name)) {
    const transparent = /^(transparent|hide|透明)$/i.test(name);
    for (const e of currentBaseEntries) {
      e.lids.forEach(lid => map.getLayer(lid) && map.setLayoutProperty(lid, "visibility", "none"));
    }
    if (transparent) {
      const mapEl = document.querySelector("#map");
      if (mapEl) mapEl.style.background = "transparent";
    }
    if (panel.basemapSelect) {
      panel.basemapSelect.value = transparent ? "-2" : "-1";
      syncBasemapList(panel.basemapSelect);
    }
  } else {
    const idx = currentBaseEntries.findIndex(e => {
      const title = e.item.title || "";
      return title === name || splitKascTitle(title).title === name;
    });
    if (idx >= 0 && panel.basemapSelect) {
      panel.basemapSelect.value = String(idx);
      panel.basemapSelect.dispatchEvent(new Event("change"));
      syncBasemapList(panel.basemapSelect);
    }
  }
  syncDeckLayers();
  updateMapAttribution();
}

// view cam=/portal data-cam= 共通: カメラプリセット名で移動
// (カメラタブのボタンと同じ移動規則)
function applyViewCam(name, logPrefix = "data-cam") {
  const preset = currentCams.find(c => c.name === name || c.title === name);
  if (preset) {
    const e = preset._extent;
    if (e) map.fitBounds([[e.west, e.south], [e.east, e.north]], { padding: 40, duration: 800, maxZoom: 20 });
    else { const gc = groundCenterFromCam(preset); map.flyTo({ center: [gc.longitude, gc.latitude], zoom: heightToViewZoom(gc.latitude, preset.height, mapCanvasH()) - 1 }); }
  } else console.warn(`${logPrefix}: cam= のカメラプリセットが見つかりません`, name);
}

// ビュー解除: 適用前スナップショットへ復元する
async function clearKascView() {
  const snap = viewSnapshot;
  activeViewName = null;
  viewSnapshot = null;
  if (!snap) { updatePortalButton(); return; }
  const items = layerEntries.filter(e => e.item?.line);
  for (const e of items) {
    const s = snap.items.get(e);
    if (!s) continue;
    e.item.visible = s.visible;
    e.item.opts ||= {};
    if (e.item.type !== "sql" && e.item.type !== "ogrsql") e.item.opts.where = s.where;
    applyEntryVisibility(e);
    maybeLoadEntry(e);
  }
  // 表示状態を行へ戻す。復元後の可視レイヤータイトルをセットにして
  // rewriteKascLineVisibility で on/off を書き戻す
  const showSet = new Set();
  for (const e of items) {
    if (e.item.visible === false) continue;
    const n = normKascTitle(e.item.title || "");
    if (!n) continue;
    showSet.add(n); showSet.add(n.split("/").pop());
  }
  {
    const lines = inspectorInput.value.split(/\r?\n/);
    for (const e of items) {
      const item = e.item;
      const idx = lines.findIndex(l => l.trim() === item.line);
      let newLine = rewriteKascLineVisibility(item.line, showSet);
      if (item.type !== "sql" && item.type !== "ogrsql") newLine = rewriteKascLineOpt(newLine, "where", item.opts?.where ?? null);
      if (idx >= 0) lines[idx] = newLine;
      item.line = newLine;
    }
    inspectorInput.value = lines.join("\n");
  }
  await Promise.allSettled(items.map(e => applyEntryWhere(e)));
  renderLayerRows(layerEntries, currentUnsupported);
  // テーマ/ビュー差替スタイルを元の style= 指定へ戻す
  void applyKascThemeStyles({ styles: {} });
  if (snap.camera) map.jumpTo(snap.camera);
  liveWritebackEntries(layerEntries);
  updatePortalButton();
}

// ---- ポータル(portal:/html:/view:/link: 行で構成する開始画面) ----
// UI 構築は shared/portal.js へ共通化。ここでは状態getterと
// applyView/clearView を束ねた遅延インスタンスを提供する

let _kascPortal = null;
function kascPortal() {
  if (!_kascPortal) {
    _kascPortal = createKascPortal({
      t,
      resolveProjectUrl,
      loadInfoContent: loadKascInfoContent,
      applyView: view => applyKascView(view),
      clearView: () => clearKascView(),
      applyCam: name => applyViewCam(name),
      applyBase: name => applyViewBase(name),
      getActiveViewName: () => activeViewName,
      getPortalSpec: () => inspectorPortalSpec,
      getPanelTitle: () => inspectorPanelTitle,
      getHtmlSections: () => inspectorHtmlSections,
      getNews: () => inspectorNews,
      getCards: () => inspectorPortalCards,
    });
  }
  return _kascPortal;
}
const portalAvailable = () => kascPortal().available();
const updatePortalButton = () => kascPortal().updateButton();
const updatePortalUI = () => kascPortal().update();
const openPortal = () => kascPortal().open();
const closePortal = () => kascPortal().close();

// ---- 設定: インスペクター（.kasc テキストの表示・編集・適用） ----
// textarea には loadProject 時に現在プロジェクトの .kasc 全文が入る。
// 「登録」はテキスト全体で地図を再構築する（追加型ではなく全置換）
function setInspectorStatus(msg, isError = false) {
  const el = document.querySelector("#inspector-status");
  el.textContent = msg || "";
  el.style.color = isError ? "#c0392b" : "#666";
}

document.querySelector("#apply-inspector")?.addEventListener("click", async () => {
  try {
    setInspectorStatus("適用中…");
    await applyInspectorText(inspectorInput.value);
    setInspectorStatus("適用しました");
    // QGIS ライブ連携: インスペクタ適用をプロジェクトへ書き戻す
    liveWritebackEntries(layerEntries);
  } catch (e) {
    setInspectorStatus(`適用失敗: ${e?.message || e}`, true);
  }
});

document.querySelector("#export-inspector")?.addEventListener("click", () => {
  const blob = new Blob([inspectorInput.value], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "kasugai_canvas.kasc";
  a.click();
  URL.revokeObjectURL(a.href);
  setInspectorStatus("エクスポートしました");
});

// バックエンド機能検出は shared/ai-chat.js の initAiChat(manageBackend) が行い、
// hasBackendFeature は同モジュールから取得する

// canvas_data/(旧 DATA/)への保存先。fileWrite 時はサーバー側 projects/<id>/canvas_data/、
// それ以外は「フォルダを選択」で選んだデータフォルダ(File System Access API)
let dataDirHandle = null;
const dataDirName = document.querySelector("#inspector-data-dir-name");
function updateDataDirLabel() {
  if (!dataDirName) return;
  if (!window.showDirectoryPicker) { dataDirName.textContent = "このブラウザは非対応"; return; }
  dataDirName.textContent = dataDirHandle ? dataDirHandle.name : "未選択";
}
document.querySelector("#inspector-data-dir")?.addEventListener("click", async () => {
  if (!window.showDirectoryPicker) { setInspectorStatus("このブラウザはフォルダ選択に対応していません", true); return; }
  try {
    dataDirHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    updateDataDirLabel();
  } catch (e) {
    if (e?.name !== "AbortError") setInspectorStatus(`フォルダ選択失敗: ${e?.message || e}`, true);
  }
});
updateDataDirLabel();

async function saveToDataDir(name, content) {
  if (hasBackendFeature("fileWrite")) {
    const project = currentProjectId || "default";
    const rel = String(name).split("/").filter(Boolean).map(encodeURIComponent).join("/");
    const res = await fetch(backendUrl(`/api/files/${encodeURIComponent(project)}/${rel}`), { method: "PUT", body: content });
    if (!res.ok) throw new Error(await res.text() || `HTTP ${res.status}`);
    const data = await res.json().catch(() => ({}));
    return data?.dataDir || "canvas_data";
  }
  if (!window.showDirectoryPicker) throw new Error("ファイル保存にはローカルサーバー版または対応ブラウザが必要です");
  if (!dataDirHandle) {
    dataDirHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    updateDataDirLabel();
  }
  const fh = await dataDirHandle.getFileHandle(String(name).split("/").filter(Boolean).pop(), { create: true });
  const w = await fh.createWritable();
  await w.write(content);
  await w.close();
  return dataDirHandle?.name || "canvas_data";
}

// ファイルを canvas_data/ へ保存し、拡張子に応じた .kasc 行を設定へ追記して即時適用する
{
  const addFileInput = document.querySelector("#inspector-add-file");
  document.querySelector("#inspector-add-file-button")?.addEventListener("click", () => addFileInput?.click());
  addFileInput?.addEventListener("change", async () => {
    const files = [...(addFileInput.files || [])];
    addFileInput.value = "";
    let appended = 0;
    for (const file of files) {
      try {
        const dir = (await saveToDataDir(file.name, file)) || "canvas_data";
        const ext = file.name.toLowerCase().split(".").pop() || "";
        const type = { geojson: "geojson", json: "geojson", gpkg: "gpkg", geopackage: "gpkg", fgb: "flatgeobuf", fgbz: "flatgeobuf", zst: "flatgeobuf", parquet: "geoparquet", kml: "kml", kmz: "kmz", gpx: "gpx", czml: "czml", topojson: "topojson", esrijson: "esrijson", arcgis: "arcgis", igc: "igc", polyline: "polyline", gml: "gml", geojsonl: "geojsonl", ndjson: "geojsonl", jsonl: "geojsonl", fgseq: "geojsonseq", geojsonseq: "geojsonseq", jsonseq: "geojsonseq", jsonfg: "geojson", wkt: "wkt", wkb: "wkb", shp: "shp", zip: "shp", csv: "csv", tsv: "tsv" }[ext];
        if (type) {
          const title = file.name.replace(/\.[^.]+$/, "");
          inspectorInput.value = inspectorInput.value.replace(/\s*$/, "") + `\n${type}:${title} | ${dir}/${file.name}\n`;
          appended++;
          setInspectorStatus(`${file.name} を ${dir}/ へ保存し設定に追記しました`);
        } else {
          setInspectorStatus(`${file.name} を ${dir}/ へ保存しました（未対応形式のため行は未追記）`);
        }
      } catch (e) {
        if (e?.name === "AbortError") continue;
        setInspectorStatus(`保存失敗: ${e?.message || e}`, true);
      }
    }
    if (appended) {
      try { await applyInspectorText(inspectorInput.value); }
      catch (e) { setInspectorStatus(`適用失敗: ${e?.message || e}`, true); }
    }
  });
}

// ---- AI チャット連携（kasugaiApi アダプタ + shared/ai-chat.js） ----
window.kasugaiApi = createPlayerApi({
  engine: "maplibre",
  legendSwatchUrl: qmlLegendSwatchDataUrl,
  getEntries: () => layerEntries,
  getBaseEntries: () => currentBaseEntries,
  getProjectId: () => currentProjectId,
  getBaseUrl: () => lastBaseUrl,
  loadProject,
  applyInspectorText,
  getInspectorText: () => inspectorInput.value,
  setInspectorText: v => { inspectorInput.value = v; },
  applyEntryVisibility, focusEntry, maybeLoadEntry, applyLegendFilter,
  rerenderLayers: () => renderLayerRows(layerEntries, currentUnsupported),
  // setLayerOrder の実描画反映: style レイヤーは後方(最背面)から順に最前面へ
  // 積み直し、deck(3dtiles等)は def.order を新エントリ順に更新して再構成
  applyEntryOrder: entries => {
    for (let i = entries.length - 1; i >= 0; i--) {
      for (const lid of entries[i].lids || []) {
        try { if (!deckDefs.has(lid) && map.getLayer(lid)) map.moveLayer(lid); } catch (_) {}
      }
    }
    let deckChanged = false;
    entries.forEach((e, i) => {
      for (const lid of e.lids || []) {
        const def = deckDefs.get(lid);
        if (def && def.order !== i) { def.order = i; deckChanged = true; }
      }
    });
    if (deckChanged) syncDeckLayers();
  },
  getThemes: () => currentThemes,
  applyThemeByName: name => {
    const theme = currentThemes.find(t => t.name === name);
    if (!theme) return false;
    applyKascTheme(theme);
    if (themeSelect) themeSelect.value = theme.name;
    return true;
  },
  getCams: () => currentCams,
  flyToView: v => {
    // undefined キー(bearing/pitch)を渡すと maplibre-gl v5 の flyTo が
    // _calcMatrices でクラッシュしレンダーループが止まるため省略して組み立てる
    const opts = { center: [Number(v.longitude), Number(v.latitude)] };
    // v.zoom は engine ネイティブ(getViewInfo と往復)なので素通し、height 由来は -1
    opts.zoom = Number.isFinite(v.zoom) ? v.zoom : heightToViewZoom(v.latitude, v.height, mapCanvasH()) - 1;
    if (Number.isFinite(v.heading)) opts.bearing = v.heading;
    if (Number.isFinite(v.pitch)) opts.pitch = Math.max(0, Math.min(60, v.pitch + 90));
    // instant=フライパス巡回等の高頻度更新。flyTo の逐次再起動を避け即時配置する
    if (v.instant) map.jumpTo(opts);
    else map.flyTo(opts);
  },
  getViewInfo: () => {
    const c = map.getCenter();
    return { latitude: c.lat, longitude: c.lng, zoom: map.getZoom(), heading: map.getBearing(), pitchDeg: map.getPitch() };
  },
  viewToUrl: () => mapViewToUrl(),
  fitBoundsView: (w, s, e, n) => map.fitBounds([w, s, e, n], { padding: 60, maxZoom: 17 }),
  mountEntry: async (entry, preloaded) => {
    const idx = layerEntries.indexOf(entry);
    const r = await addKascLayer(entry.item, lastBaseUrl, preloaded || entry.item._preloaded,
      () => findInsertBeforeId(idx < 0 ? layerEntries.length : idx));
    entry.lids = r.lids; entry.sid = r.sid; entry.filters = r.filters; entry.opas = r.opas; entry.extraSids = r.extraSids || [];
    entry.item._viewportQuery = r.viewportQuery;
    applyEntryVisibility(entry);
    updateMapAttribution();
  },
  unmountEntry: entry => {
    for (const lid of entry.lids || []) {
      if (deckDefs.has(lid)) { deckDefs.delete(lid); continue; }
      if (map.getLayer(lid)) map.removeLayer(lid);
    }
    for (const src of [entry.sid, ...(entry.extraSids || [])]) if (src && map.getSource(src)) map.removeSource(src);
    syncDeckLayers();
    updateMapAttribution();
  },
  reloadEntryData,
  getEntryGeoJson: entry => entry.item._geojsonViewportSource || entry.item._geojson || null,
  // where=/表示限定 適用後の表示中地物(getLayerFilteredGeoJson フック)
  getEntryFilteredGeoJson: entry => applyClientWhere(entry.item, entry.item._geojson || null),
  geoTools: () => geoTools,
  getFlyPaths: kascFlyPaths.getFlyPaths,
  persistFlyPath: kascFlyPaths.persistFlyPath,
  syncFlyPathLine: kascFlyPaths.syncFlyPathLine,
  liveSync: async args => liveUpdate(args),
  setBaseEntryVisible: (entry, on) => {
    for (const lid of entry.lids || []) {
      if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", on ? "visible" : "none");
    }
    updateMapAttribution();
  },
});
// view: 行の目的別プリセット一覧/適用/解除とポータル画面の開閉。
// 表示＋スタイル＋フィルタ(＋カメラ/背景)をまとめて適用するテーマの発展形
Object.assign(window.kasugaiApi, {
  listViews() {
    return inspectorViews.map(view => ({
      name: view.name, desc: view.desc, img: view.img, cam: view.cam, base: view.base,
      layers: [...view.layers], active: view.name === activeViewName,
    }));
  },
  async applyView(name) {
    const view = inspectorViews.find(entry => entry.name === name);
    if (!view) return false;
    await applyKascView(view);
    return true;
  },
  async clearView() {
    await clearKascView();
    return true;
  },
  openPortal() { openPortal(); return portalAvailable(); },
  closePortal() { closePortal(); return true; },
});


// ---- プラグインパネル（ユーザーパネル追加機構。shared/plugin-panels.js）----
attachPanelApi(window.kasugaiApi, createPanelHost({
  nav: document.querySelector("#tabs"),
  panels: document.querySelector("#panel"),
  mode: "panes",
}));
window.kasugaiApi.renderLayerView = (container, opts = {}) => renderLayerView(container, window.kasugaiApi.listLayers(), { api: window.kasugaiApi, ...opts });
window.kasugaiApi.bindLayerView = (container, opts = {}) => bindLayerView(container, window.kasugaiApi, opts);
// ユーザー側設置プラグイン（IndexedDB・CDN でも有効。shared/plugin-storage.js）
installStoragePluginSupport(window.kasugaiApi);
// plugin: 行の url= 解決（canvas_data/ 等の相対参照 → プロジェクト基準 URL）に使う
window.kasugaiApi.resolveProjectUrl = resolveProjectUrl;
mountEngineSwitcher(document.querySelector("#engines"), "maplibre");
// ポータル: 🏠ボタンで開始画面を開く / 「地図を開く」・Esc で閉じる / 「ビュー解除」で復元
kascPortal().bindEvents();
window.addEventListener("kasugai:language-changed", () => updatePortalUI());
// カレント状態ファイル(Cesium規約)へ現在値を反映する(変化イベント駆動)
bindSessionState("maplibre");
void initAiChat({ engine: "maplibre", manageBackend: true });

// 印刷: タイル読み込み完了(idle)後に地図canvasを取得
// (preserveDrawingBuffer不要)。deck.gl 等のオーバーレイcanvasも合成する
initPrint({
  button: document.querySelector("#print-open"),
  captureMap: async () => {
    await new Promise(res => {
      const t = setTimeout(res, 15000);
      map.once("idle", () => { clearTimeout(t); res(); });
      map.triggerRepaint();
    });
    const c = compositeCanvases(map.getContainer());
    return c ? c.toDataURL("image/png") : null;
  },
  getScaleDenominator: () => {
    const lat = map.getCenter().lat;
    // getZoom() は 512px 基準のため +1 で正典(256px 基準)へ(setMapScaleGetter 同規約)
    const mpp = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, map.getZoom() + 1);
    return mpp / 0.00028;
  },
  getNorthAngleDeg: () => -map.getBearing(),
  // 印刷範囲プレビュー用アダプタ
  mapEl: () => map.getContainer(),
  getCenterLonLat: () => { const c = map.getCenter(); return { lon: c.lng, lat: c.lat }; },
  panByPx: (dx, dy) => map.panBy([-dx, -dy], { duration: 0 }),
  zoomToDenom: (d) => {
    const lat = map.getCenter().lat;
    // z は正典(256px 基準)のためネイティブ(512px 基準) zoom へ -1
    const z = Math.log2(156543.03392 * Math.cos(lat * Math.PI / 180) / (d * 0.00028));
    map.jumpTo({ zoom: z - 1 });
  },
  fitExtent: async (w, s, e, n) => { map.fitBounds([[w, s], [e, n]], { duration: 0 }); },
});

// ---- ナビゲーション共通ツール（shared/nav-tools.js）----
initNavTools({
  el: document.getElementById("map"),
  getView: () => ({ lat: map.getCenter().lat, lng: map.getCenter().lng, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }),
  setView: v => map.jumpTo({ center: [v.lng, v.lat], zoom: v.zoom, bearing: v.bearing || 0, pitch: v.pitch || 0 }),
  viewsEqual: (x, y) => x && y && Math.abs(x.lat - y.lat) < 1e-7 && Math.abs(x.lng - y.lng) < 1e-7 && Math.abs((x.zoom ?? 0) - (y.zoom ?? 0)) < 0.001 && Math.abs((x.bearing ?? 0) - (y.bearing ?? 0)) < 0.5 && Math.abs((x.pitch ?? 0) - (y.pitch ?? 0)) < 0.5,
  flyTo: (lat, lng) => map.flyTo({ center: [lng, lat] }),
  fitBounds: (w, s, e, n) => map.fitBounds([[w, s], [e, n]]),
  isTilted: () => map.getPitch() > 0.5 || Math.abs(map.getBearing()) > 0.5,
  centerZoom: (c, scale) => map.flyTo({ center: [c.lng, c.lat], zoom: map.getZoom() - Math.log2(scale) }),
  onMoveStart: cb => map.on("movestart", cb),
  onMoveEnd: cb => map.on("moveend", cb),
  toLatLng: (x, y) => { const ll = map.unproject([x, y]); return { lat: ll.lat, lng: ll.lng }; },
  setMarker: ll => { initNavTools._mk?.remove(); initNavTools._mk = ll ? new maplibregl.Marker().setLngLat([ll.lng, ll.lat]).addTo(map) : null; },
  capturePng: () => new Promise(res => { map.once("render", () => map.getCanvas().toBlob(res, "image/png")); map.triggerRepaint(); }),
  nativeBoxZoom: true,
});

// ---- 座標ピン（shared/coord-pins.js の共有 GeoJSON を一般レイヤーとして描画）----
// layerEntries に正規エントリを持つため、レイヤ一覧・属性表示(クリック)・
// 属性検索・属性一覧ウィジェットが通常レイヤーと同じ経路で使える
const PIN_SID = "coord-pins";
const PIN_LID = "coord-pins-circle";
let pinEntry = null;
function syncCoordPinLayer(fc) {
  // プロジェクト再描画(removeManaged)で消えた分を含め、ストアの状態へ収束させる
  if (pinEntry && !layerEntries.includes(pinEntry)) pinEntry = null;
  // スタイル未ロード(sessionStorage 復元直後の初回 notify 等)では
  // レイヤ行だけ先行登録し、地図ソースは renderProject 後の refresh で張る
  const loaded = map.isStyleLoaded();
  const src = loaded ? map.getSource(PIN_SID) : null;
  if (!fc.features.length) {
    if (loaded && map.getLayer(PIN_LID)) map.removeLayer(PIN_LID);
    if (src) map.removeSource(PIN_SID);
    managedLayers = managedLayers.filter(l => l !== PIN_LID);
    managedSources = managedSources.filter(s => s !== PIN_SID);
    if (pinEntry) {
      const i = layerEntries.indexOf(pinEntry);
      if (i >= 0) layerEntries.splice(i, 1);
      pinEntry = null;
      renderLayerRows(layerEntries, currentUnsupported);
    }
    return;
  }
  if (!pinEntry) {
    pinEntry = { item: { title: "座標ピン", type: "geojson", visible: true }, lids: [PIN_LID], sid: PIN_SID, pending: false };
    layerEntries.unshift(pinEntry);
    renderLayerRows(layerEntries, currentUnsupported);
  }
  pinEntry.item._geojson = fc;
  const env = geojsonExtent(fc);
  if (env) pinEntry.item._env = env;
  if (src) src.setData(fc);
  else if (loaded) {
    map.addSource(PIN_SID, { type: "geojson", data: fc });
    map.addLayer({
      id: PIN_LID, type: "circle", source: PIN_SID,
      layout: { visibility: pinEntry.item.visible !== false ? "visible" : "none" },
      paint: {
        "circle-radius": 7,
        "circle-color": ["coalesce", ["get", "marker-color"], "#e33d3d"],
        "circle-stroke-color": "#fff",
        "circle-stroke-width": 2,
      },
    });
    managedSources.push(PIN_SID);
    managedLayers.push(PIN_LID);
  }
}
coordPins.setRenderer(syncCoordPinLayer);
