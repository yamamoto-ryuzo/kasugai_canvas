// KASUGAI Canvas — OpenLayers フロント
// .kasc プレイヤーモード: projects/<id>/ の .kasc+canvas_data/ を OpenLayers で再生する
import Map from "https://cdn.jsdelivr.net/npm/ol@10.11.0/Map.js";
import View from "https://cdn.jsdelivr.net/npm/ol@10.11.0/View.js";
import TileLayer from "https://cdn.jsdelivr.net/npm/ol@10.11.0/layer/Tile.js";
import VectorLayer from "https://cdn.jsdelivr.net/npm/ol@10.11.0/layer/Vector.js";
import VectorTileLayer from "https://cdn.jsdelivr.net/npm/ol@10.11.0/layer/VectorTile.js";
import HeatmapLayer from "https://cdn.jsdelivr.net/npm/ol@10.11.0/layer/Heatmap.js";
import ImageLayer from "https://cdn.jsdelivr.net/npm/ol@10.11.0/layer/Image.js";
import WebGLTileLayer from "https://cdn.jsdelivr.net/npm/ol@10.11.0/layer/WebGLTile.js";
import XYZ from "https://cdn.jsdelivr.net/npm/ol@10.11.0/source/XYZ.js";
import TileWMS from "https://cdn.jsdelivr.net/npm/ol@10.11.0/source/TileWMS.js";
import VectorSource from "https://cdn.jsdelivr.net/npm/ol@10.11.0/source/Vector.js";
import VectorTileSource from "https://cdn.jsdelivr.net/npm/ol@10.11.0/source/VectorTile.js";
import ClusterSource from "https://cdn.jsdelivr.net/npm/ol@10.11.0/source/Cluster.js";
import StaticSource from "https://cdn.jsdelivr.net/npm/ol@10.11.0/source/ImageStatic.js";
import GeoTIFFSource from "https://cdn.jsdelivr.net/npm/ol@10.11.0/source/GeoTIFF.js";
import GeoJSON from "https://cdn.jsdelivr.net/npm/ol@10.11.0/format/GeoJSON.js";
import MVTFormat from "https://cdn.jsdelivr.net/npm/ol@10.11.0/format/MVT.js";
import Feature from "https://cdn.jsdelivr.net/npm/ol@10.11.0/Feature.js";
import { fromLonLat, toLonLat, transformExtent, getPointResolution } from "https://cdn.jsdelivr.net/npm/ol@10.11.0/proj.js";
import { loadKascProject, NON_LAYER_TYPES, parseKasc, resolveKascUrl, camToZoom, zoomToCamHeightView, heightToViewZoom, viewZoomToHeight, groundCenterFromCam, parseUrlView, hasUrlView, writeUrlView, geojsonExtent, splitKascTitle, appendGroupedTitleOptions, syncBasemapList, sanitizeAttributionFragment, layerAttribution, loadKascInfoContent, wmsLegendEntries, buildWmtsTileTemplate, rewriteKascVisibility, rewriteKascLineVisibility, rewriteKascLineOpt, themeShowSet, kascTitleInTheme, normKascTitle, fillThemeSelect, loadKascBookmarks, parseQgisBookmarksXml, qgisBookmarkToCam, downloadQgisBookmarksXml, downloadKascCamLines, projectsBaseUrl, applyPanelTitle, resolveDefaultPointStyle, resolveDefaultLineStyle, resolveDefaultPolygonStyle, defaultPointRadius, cssColorWithAlpha, markerSymbolSpec, togeojsonIconSpec, kascOptOn, parseImageOverlay, kascScaleResRange, applyKascGroupStates, setAllLayerGroupsExpanded, parseKascPluginLine } from "../shared/kasc.js";
import { createKascPortal } from "../shared/portal.js";
import { syncLizmapBasemapButton } from "../shared/lizmap-link.js";
import { compileWhereExpression } from "../shared/where-eval.js";
import { initI18n, t, applyI18n } from "../shared/i18n.js";
import { kascTimeSpec, collectTimeValues, featureInTime, buildKascTimeControl } from "../shared/kasc-time.js";
import { createKascFlyPaths } from "../shared/fly-kasc.js";
import { backendUrl, fetchProxyGetUrl, fetchProxyTemplateUrl } from "../shared/backend.js";
import { loadVectorItem, isViewportQueryItem, probeQmlSidecar, compileEmbeddedStyle } from "../shared/vector-load.js";
import { stripPmtilesScheme, readPmtilesArchive, mvtStyle } from "../shared/mvt.js";
import { diagnoseHubLayerError } from "../shared/hub-diag.js";
import { createMinimap } from "../shared/minimap.js";
import { scaleNiceCeil } from "../shared/scale-nice.js";
import { initGeoTools2d } from "../shared/geo-tools-2d.js";
import { createAttrWidget, renderAttrContent, attrEntriesFromProps, qmlFieldMetaFor } from "../shared/attr-widget.js";
import { queryWmsFeatureInfos, wmsDegWindow } from "../shared/wms-featureinfo.js";
import { initAiChat, hasBackendFeature } from "../shared/ai-chat.js";
import { createPlayerApi } from "../shared/player-api.js";
import { configureLive, configureFollow, liveUpdate, liveNotifyCamera, liveNotifySelection, liveWritebackEntries, liveQueryFeatures } from "../shared/live.js";
import { mountLivePanel, syncLivePanel } from "../shared/live-panel.js";
import { mountEngineSwitcher } from "../shared/engine-switch.js";
import { matchSessionState, bindSessionState, applySessionState, sessionBootView, sessionInspectorFor, markSessionKascBase } from "../shared/session-state.js";
import { initPrint, compositeCanvases } from "../shared/print.js";
import { initNavTools } from "../shared/nav-tools.js";
import { initUiConfig } from "../shared/ui-config.js";
import {
  SEL_PROP, SEL_FILL_ALPHA, SEL_LINE_WIDTH, SEL_POINT_RADIUS, SEL_POINT_OUTLINE,
  getSelectionColor, resolveSelColor, normHex, cssWithAlpha, initSelectionUI,
} from "../shared/selection.js";
import { coordPins } from "../shared/coord-pins.js";
import { formatLatLng } from "../shared/coords-format.js";
import { installLocalCrsUI } from "../shared/coords-local.js";

import { groundDeckTileset, groundDeckBuildingBases } from "../shared/deck-ground.js";
import { buildDeckDrapeLayers, invalidateDeckTerrainCovers, isGoogle3dTilesUrl, withGoogleTileKey, ensureGoogleTileKeyFetch, parseDeckTile3dOpts, applyI3sMeshSubLayerType, ensureI3sLoader, deckWantsI3s, ensureCesiumIonLoader, deckWantsCesiumIon } from "../shared/deck-drape.js";
import { qmlLegendSwatchDataUrl, defaultVectorLegendSpec } from "../shared/qml-2d.js";
import Style from "https://cdn.jsdelivr.net/npm/ol@10.11.0/style/Style.js";
import Fill from "https://cdn.jsdelivr.net/npm/ol@10.11.0/style/Fill.js";
import Stroke from "https://cdn.jsdelivr.net/npm/ol@10.11.0/style/Stroke.js";
import CircleStyle from "https://cdn.jsdelivr.net/npm/ol@10.11.0/style/Circle.js";
import Icon from "https://cdn.jsdelivr.net/npm/ol@10.11.0/style/Icon.js";
import Text from "https://cdn.jsdelivr.net/npm/ol@10.11.0/style/Text.js";
import Point from "https://cdn.jsdelivr.net/npm/ol@10.11.0/geom/Point.js";
import MultiPoint from "https://cdn.jsdelivr.net/npm/ol@10.11.0/geom/MultiPoint.js";
import MultiLineString from "https://cdn.jsdelivr.net/npm/ol@10.11.0/geom/MultiLineString.js";
import LineString from "https://cdn.jsdelivr.net/npm/ol@10.11.0/geom/LineString.js";
import Polygon from "https://cdn.jsdelivr.net/npm/ol@10.11.0/geom/Polygon.js";
import MultiPolygon from "https://cdn.jsdelivr.net/npm/ol@10.11.0/geom/MultiPolygon.js";
import { loadCompiledQml, olQmlStyleFunction, compiledScaleToResRange, installLayerVisibilityResolver, installExprFeatureResolver, setMapScaleGetter, setQgisProjectVariables, qmlExpandGeneratedFeatures } from "../shared/qml-2d.js";
import { renderLayerLegendPicker } from "../shared/legend-tab.js";
import { createPanelHost, attachPanelApi } from "../shared/plugin-panels.js";
import { renderLayerView, bindLayerView } from "../shared/layer-view.js";
import { installStoragePluginSupport } from "../shared/plugin-storage.js";
import { defaults as defaultControls } from "https://cdn.jsdelivr.net/npm/ol@10.11.0/control/defaults.js";
import ScaleLine from "https://cdn.jsdelivr.net/npm/ol@10.11.0/control/ScaleLine.js";
import MousePosition from "https://cdn.jsdelivr.net/npm/ol@10.11.0/control/MousePosition.js";
import { createStringXY } from "https://cdn.jsdelivr.net/npm/ol@10.11.0/coordinate.js";

// i18n 辞書の初期化(Cesium 版と同じくモジュール先頭で待ち、
// data-i18n / data-i18n-attr の静的 DOM へ適用する)
await initI18n();
applyI18n();

const VECTOR_TYPES = new Set(["geojson", "layer", "geoparquet", "parquet", "flatgeobuf", "fgb", "gpkg", "geopackage", "csv", "tsv", "duckdb", "sql", "ogrsql", "kml", "kmz", "gpx", "czml", "topojson", "esrijson", "arcgis", "geojsonl", "ndjson", "jsonl", "geojsonseq", "fgseq", "geojson-seq", "wkt", "wkb", "igc", "polyline", "gml", "wfs", "shp", "shapefile"]);
// ⏷フィルタ編集の対象（where= またはクエリ全文の再読み込みが効く形式）
const QUERY_TYPES = new Set(["gpkg", "geopackage", "duckdb", "sql", "ogrsql"]);
// parseKasc では doc.unsupported へ振り分けられるが OL 側で描画する行タイプ
// (3dtiles=deck.gl スタブ / mvt・pmtiles=VectorTile+MVT / geotiff系=WebGLTile+GeoTIFF)
const OL_HANDLED_TYPES = new Set(["3dtiles", "mvt", "pmtiles", "vectortile", "geotiff", "cog", "tiff"]);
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

const map = new Map({
  target: "map",
  // 出典は Cesium 版と同型の右下オーバーレイ、方位・全体表示は右上の
  // ナビゲーションツールバーで代替するため標準コントロールは無効化
  controls: defaultControls({ attribution: false, zoom: false, rotate: false }),
  layers: [],
  view: new View({ center: fromLonLat([139.767, 35.681]), zoom: 10 }),
});
window.kascMap = map; // デバッグ/外部連携用参照（他エンジンと同じ公開範囲）
Object.defineProperty(window, "kascEntries", { get: () => layerEntries }); // デバッグ/外部連携用参照（kascMap と同じ公開範囲）

// 地物の範囲へ移動。属性一覧・属性タブの行クリックで共通使用。
// GeoJSON Feature(EPSG:4326)と ol/Feature(EPSG:3857)の両方を受け付ける
function focusFeatureExtent(feature) {
  const geom = feature?.getGeometry?.();
  if (geom) {
    map.getView().fit(geom.getExtent(), { padding: [60, 60, 60, 60], maxZoom: 18, duration: 400 });
    return;
  }
  const env = geojsonExtent({ type: "FeatureCollection", features: [feature] });
  if (env) {
    const ext = [...fromLonLat([env.west, env.south]), ...fromLonLat([env.east, env.north])];
    map.getView().fit(ext, { padding: [60, 60, 60, 60], maxZoom: 18, duration: 400 });
  }
}

// 全レイヤのデータ範囲（item._env / layer の kascEnv）の合範囲へ fit する。
// 範囲が取れなければ false を返す。プロジェクト初期表示と ⌂ ボタンで共用
function fitDataExtent({ padding = [30, 30, 30, 30], maxZoom = 17, duration = 0 } = {}) {
  let union = null;
  for (const e of layerEntries) {
    const env = e.item?._env || e.layer?.get?.("kascEnv");
    if (!env) continue;
    const ext = [...fromLonLat([env.west, env.south]), ...fromLonLat([env.east, env.north])];
    union = union
      ? [Math.min(union[0], ext[0]), Math.min(union[1], ext[1]), Math.max(union[2], ext[2]), Math.max(union[3], ext[3])]
      : ext;
  }
  if (!union) return false;
  map.getView().fit(union, { padding, maxZoom, duration });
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
    refillEntrySource(layer.entry);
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

// 現在プロジェクトのレイヤーエントリ（表示範囲連動の再クエリ用）
let layerEntries = [];
// QML 式 is_layer_visible('名前') を item.visible へ解決する(Cesium 版と同規則)
installLayerVisibilityResolver(() => layerEntries.map(e => e.item));
installExprFeatureResolver(() => layerEntries.map(e => e.item));
// QML 式変数 @map_scale → 現在解像度(m/px) ÷ 0.28mm。スタイル関数は
// 描画ごとの setEvalScale(resolution) が優先され、こちらはフォールバック
setMapScaleGetter(() => map.getView().getResolution() / 0.00028);
let lastBaseUrl = "";
let currentBaseEntries = [];
// ?kasc= で読み込んだ .kasc の URL。設定中は URL 書き換え時に
// project= を書かず ?kasc= を維持する(実プロジェクト選択で空に戻る)
let lastKascUrl = "";
let currentProjectId = "";
// URL ハッシュの初期ビューは最初の loadProject で一度だけ適用する
// （プロジェクト切替時はそのプロジェクトの cam/範囲へ移動する既存挙動を維持）
let urlViewConsumed = false;

// OpenLayers ビュー ⇄ URL パラメータ（Cesium 規約: pitch は直下=-90、heading は北=0・時計回り。
// OL の2Dビューはピッチを持たないため、書き出しは -90 固定・読み込みでは無視する）
const mapCanvasH = () => map.getSize()?.[0] || 512;
function mapViewToUrl() {
  const view = map.getView();
  const lonlat = toLonLat(view.getCenter() || [0, 0]);
  const zoom = view.getZoom();
  return {
    latitude: lonlat[1],
    longitude: lonlat[0],
    zoom,
    height: Number.isFinite(zoom) ? viewZoomToHeight(lonlat[1], zoom, mapCanvasH()) : NaN,
    pitch: -90,
    heading: -(view.getRotation() * 180 / Math.PI),
  };
}

function urlViewToViewOptions(v) {
  const gc = groundCenterFromCam(v); // pitch は座標計算にのみ使用
  return {
    center: fromLonLat([gc.longitude, gc.latitude]),
    zoom: Number.isFinite(v.height) ? heightToViewZoom(gc.latitude, v.height, mapCanvasH())
      : (Number.isFinite(v.zoom) ? v.zoom : camToZoom(v)),
    rotation: Number.isFinite(v.heading) ? -v.heading * Math.PI / 180 : 0,
  };
}

// アドレスバーのハッシュ書き換え（再読み込み不要）からの復元。Cesium 版 applyUrlCamera と同じ挙動
function applyUrlView() {
  const v = parseUrlView();
  if (hasUrlView(v)) map.getView().animate({ ...urlViewToViewOptions(v), duration: 600 });
}
window.addEventListener("popstate", applyUrlView);
window.addEventListener("hashchange", applyUrlView);

// 表示範囲 → {ranges:[{west,east}], south, north}（日付変更線またぎ対応）
function getViewBounds() {
  try {
    if (!map.getSize()) return null;
    const ext = map.getView().calculateExtent(map.getSize());
    const e4326 = transformExtent(ext, map.getView().getProjection(), "EPSG:4326");
    const norm = d => { const x = ((d + 180) % 360 + 360) % 360 - 180; return x === -180 ? 180 : x; };
    const west = norm(e4326[0]), east = norm(e4326[2]);
    const south = Math.max(-89.9, Math.min(89.9, e4326[1]));
    const north = Math.max(-89.9, Math.min(89.9, e4326[3]));
    const ranges = west === east ? [{ west: -180, east: 180 }]
      : west < east ? [{ west, east }]
      : [{ west, east: 180 }, { west: -180, east }];
    return { ranges, south, north };
  } catch (_) { return null; }
}

// ---- deck.gl（3dtiles: 行専用・初回利用時にCDNから遅延ロード） ----
// MapLibre 版と同じ UMD バンドルを使い、OL では @deck.gl/openlayers を使わず
// deck.Deck を #map 上のオーバーレイキャンバスとして viewState を手動同期する
// （OL は2Dビューだが deck 側は perspective 投影の3D表示を維持し、高さは
// deck-ground.js で最下端を z=0 の接地基準へ平行移動する（建物の相対高さは保持）。
// キャンバス単位のため全 OL レイヤより手前に1枚で描かれ、OL レイヤとの相互挿入はしない）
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

let deckInst = null;             // deck.Deck インスタンス（オーバーレイキャンバス）
// Map は ol.Map の import でシャドウされるため globalThis.Map を使う
const deckDefs = new globalThis.Map(); // lid("deck-N") → { item, url, opacity, pointSize, order }
// 3D Tiles ドレープ設定（deck.gl TerrainExtension。
// Cesium 版のドレープ対象地形=3D Tiles（drape-terrain-tiles3d・
// basemap-drape-3dtiles・drape-xyz/​geojson-tiles3d）に相当）
const drapeTiles3d = { enabled: true, basemap: true, xyz: true, vector: true, google: false };

// OL ビューを deck viewState へ反映する。初期化が OL の初回 postrender より
// 後れると base=none では以後の postrender が発生せず世界全体(zoom0)のまま
// 残るため、ensureDeck 直後にも必ず1回呼ぶ（Leaflet 版と同じ対策）
function syncDeckView() {
  if (!deckInst) return;
  const size = map.getSize();
  if (!size) return;
  const view = map.getView();
  const [lon, lat] = toLonLat(view.getCenter() || [0, 0]);
  deckInst.setProps({
    width: size[0],
    height: size[1],
    viewState: {
      longitude: lon,
      latitude: lat,
      zoom: (view.getZoom() ?? 0) - 1,
      bearing: -(view.getRotation() * 180 / Math.PI),
      pitch: 0,
      // 3D Tiles の地表面以下の頂点が far クリップされないよう引き上げる
      // （既定 1.01 では pitch0 の俯瞰で z<0 のメッシュが丸ごと消える）
      farZMultiplier: 10,
    },
  });
}

async function ensureDeck() {
  const deck = await loadDeck();
  if (deckInst) return deckInst;
  const canvas = document.createElement("canvas");
  canvas.id = "deck-canvas";
  canvas.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:5;";
  document.querySelector("#map").append(canvas);
  deckInst = new deck.Deck({
    canvas,
    views: new deck.MapView({ repeat: true }),
    initialViewState: { longitude: 0, latitude: 0, zoom: 0, pitch: 0, bearing: 0 },
    controller: false,
    layers: [],
    useDevicePixels: true,
  });
  window.kascDeckInst = deckInst; // デバッグ/外部連携用参照（kascMap と同じ公開範囲）
  syncDeckView();
  return deckInst;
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
  if (!deckInst || !window.deck) return;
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
      onTilesetLoad: tileset => {
        try {
          const c = tileset?.cartographicCenter;
          if (Array.isArray(c) && !def.item._env) def.item._center = [c[0], c[1]];
          // テレイン不在のためバウンディングボリューム最小高で z=0 平面へ接地させる
          // （.kasc opts: ground=off で無効化、zoffset=<m> で手動補正。
          //   Google Photorealistic はジオリファレンス済みかつ全球規模の
          //   boundingVolume が接地高推定を狂わせるため対象外）
          if (!isGoogle3dTilesUrl(def.url)) groundDeckTileset(tileset, def.item.opts);
        } catch (_) {}
      },
      // 建物 batch を持つ b3dm はタイル読込直後に建物単位で最下端を z=0 へ揃える。
      // Tile3DLayer はこのコールバック後にサブレイヤーを作るため、ここでの位置編集が初回描画へ反映される
      onTileLoad: tile => {
        try {
          if (!isGoogle3dTilesUrl(def.url)) groundDeckBuildingBases(tile, def.item.opts);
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
  deckInst.setProps({ layers });
}

// deck 未初期化(起動時に可視の 3dtiles が無かった)場合の遅延初期化つき同期。
// 非表示 3dtiles を後から ON にした経路で使う
async function syncDeckLayersAsync() {
  if (!deckInst) {
    try { await ensureDeck(); }
    catch (err) { console.warn("deck 初期化失敗:", err); return; }
  }
  syncDeckLayers();
}

// OL の各フレームでビューを deck へ反映する。OL zoom0=世界256px / deck(Mapbox系)
// zoom0=世界512px なので -1 換算。bearing は OL 回転(反時計)の符号反転、pitch は 0 固定
map.on("postrender", syncDeckView);

function xyzSource(item, baseUrl) {
  const opts = item.opts || {};
  const src = { url: resolveKascUrl(item.url, baseUrl), crossOrigin: "anonymous", attributions: layerAttribution(item) || undefined };
  if (opts.maxzoom ?? opts.maximumlevel) src.maxZoom = Number(opts.maxzoom ?? opts.maximumlevel);
  if (opts.minzoom ?? opts.minimumlevel) src.minZoom = Number(opts.minzoom ?? opts.minimumlevel);
  if (opts.tilesize) src.tileSize = Number(opts.tilesize);
  return new XYZ(src);
}

function bboxExtent(item) {
  const bbox = (item.opts?.bbox || "").split(",").map(Number);
  if (bbox.length !== 4 || bbox.some(Number.isNaN)) return undefined;
  const [w, s, e, n] = bbox;
  return [...fromLonLat([w, s]), ...fromLonLat([e, n])];
}
function envExtent4326(env) {
  if (!env) return undefined;
  return [...fromLonLat([env.west, env.south]), ...fromLonLat([env.east, env.north])];
}

// 非クエリ系ベクターの where= をクライアント評価(shared/where-eval.js)で
// 描画用 GeoJSON へ適用する(Cesium 版 applyClientWhere 相当)。
// item._geojson には常にフルソースを保持し(属性一覧・検索は全件対象の方針)、
// ここでは描画対象だけを絞る。クエリ系(gpkg/duckdb/sql)はローダ側で
// 絞り込み済みのため対象外
function clientWhereGeojson(item, geojson) {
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
  // 属性テーブルの「フィルター反映」(表示限定・where= の後段)を適用する
  if (item?._attrMapFilter && fc?.features?.length) {
    const kept = fc.features.filter(f => item._attrMapFilter(f));
    if (kept.length !== fc.features.length) fc = { ...fc, features: kept };
  }
  return fc;
}

// エントリの描画用ベクターソースを取る。cluster ラップ時は内側の
// VectorSource を返す(ClusterSource 自体には addFeatures が無い)
function entryVectorSource(entry) {
  let src = entry.layer?.getSource?.();
  for (let i = 0; i < 4 && src?.getSource; i++) src = src.getSource();
  return src?.addFeatures ? src : null;
}

// 現在ビューの実 m/px(EPSG:3857 resolution × cos(緯度))。
// pointDisplacement のグルーピング/リング半径はこの値で度換算される
function olCurrentMpp() {
  const res = map.getView().getResolution() || 0;
  const lat = map.getView().getCenter() ? toLonLat(map.getView().getCenter())[1] : 0;
  return res * Math.max(Math.cos(lat * Math.PI / 180), 0.01);
}

// GeometryGenerator/pointDisplacement 等の生成地物を描画用 geojson へ展開する。
// draw は item._qmlDrawGeojson へ保持し、ズーム再計算(moveend)・where= 変更時の
// refill で共用する。metersPerPx は現在ビューから都度求める
function expandItemQmlDraw(item, draw) {
  if (!item?._qml || !draw?.features?.length) return;
  const mpp = olCurrentMpp();
  qmlExpandGeneratedFeatures(draw, item._qml, { centroid: false, displacement: true, metersPerPx: mpp, decor: { extraItems: true } });
  item._qmlDrawGeojson = draw;
  item._qmlDispMpp = mpp;
}

// where= 変更等で保持済み _geojson から描画ソースを再充填する(再取得なし)
function refillEntrySource(entry) {
  const src = entryVectorSource(entry);
  if (!src || !entry.item._geojson) return;
  const draw = clientWhereGeojson(entry.item, entry.item._geojson);
  // pointDisplacement は座標を焼く生成処理のため refill でも再展開しないと
  // 変位・生成物が消える(冪等のため再展開してよい)
  if (entry.item._qml) { try { expandItemQmlDraw(entry.item, draw); } catch (_) {} }
  src.clear();
  src.addFeatures(new GeoJSON().readFeatures(draw,
    { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" }));
  syncDeckLayers(); // ドレープコピーのデータ更新
}

async function buildLayer(item, baseUrl, preloaded) {
  if (item.type === "3dtiles") {
    // deck.gl Tile3DLayer で描画。deck は OL レイヤではないため地図へは addLayer せず、
    // レイヤー行の表示/不透明度操作を deckDefs へ委譲するスタブを返す
    const opts = item.opts || {};
    const def = {
      item,
      url: resolveKascUrl(item.url, baseUrl),
      opacity: opts.opacity !== undefined ? Number(opts.opacity) : 1,
      pointSize: opts.pointsize !== undefined ? Number(opts.pointsize) : undefined,
      order: item._idx ?? 0,
      // operation=/pointcolor=/deckopts= → Tile3DLayer 追加 props（共通パース）
      deckProps: parseDeckTile3dOpts(opts),
    };
    const lid = `deck-${deckDefs.size}`;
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
    // 可視の 3dtiles がある時だけ deck.gl 本体(CDN)を初期化する。
    // 全て | off なら CDN ロード自体を発生させない
    if (item.visible !== false || deckInst) {
      await ensureDeck();
      syncDeckLayers();
    }
    return {
      _isDeck: true,
      // on=false は縮尺範囲外も含むため zoomHidden として保持する
      setVisible(on) { def.zoomHidden = on === false; if ((def.item.visible !== false && !def.zoomHidden) || deckInst) void syncDeckLayersAsync(); },
      setOpacity(v) { def.opacity = v; syncDeckLayers(); },
      get() { return undefined; },
      changed() {},
    };
  }
  if (item.type === "wms" || item.type === "wmts") {
    const ogc = buildOgcRasterLayer(item, baseUrl);
    applyScaleRes(ogc, item);
    return ogc;
  }
  if (item.type === "mvt" || item.type === "pmtiles" || item.type === "vectortile") {
    const mvt = await buildMvtLayer(item, baseUrl);
    applyScaleRes(mvt, item);
    return mvt;
  }
  if (item.type === "geotiff" || item.type === "cog" || item.type === "tiff") {
    const gt = buildGeoTiffLayer(item, baseUrl);
    applyScaleRes(gt, item);
    return gt;
  }
  if (item.type === "image") {
    // ジオリファレンス画像オーバーレイ(現場写真・紙図面)。corners= は外接矩形へ正規化
    const ov = parseImageOverlay(item);
    let env = ov.bbox;
    if (!env && ov.corners) {
      const lons = ov.corners.map(c => c[0]), lats = ov.corners.map(c => c[1]);
      env = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
    }
    if (!env) throw new Error("image: bbox= または corners= の指定が必要です");
    const layer = new ImageLayer({
      source: new StaticSource({
        url: resolveKascUrl(item.url, baseUrl),
        imageExtent: [...fromLonLat([env[0], env[1]]), ...fromLonLat([env[2], env[3]])],
        attributions: layerAttribution(item) || undefined,
        crossOrigin: "anonymous",
      }),
      opacity: Number(item.opts?.opacity ?? 1),
    });
    layer.set("kascEnv", { west: env[0], south: env[1], east: env[2], north: env[3] });
    applyScaleRes(layer, item);
    return layer;
  }
  const source = xyzSource(item, baseUrl);
  if (VECTOR_TYPES.has(item.type)) {
    const loaded = preloaded || await loadVectorItem(item, baseUrl, getViewBounds(), vectorHooks);
    const geojson = loaded.geojson;
    item._geojson = geojson; // 3D Tiles ドレープコピー・属性テーブルの描画ソースとして保持(常にフルソース)
    item._viewportQuery = !!loaded.viewportQuery;
    // where= はクライアント評価で描画対象のみ絞る(クエリ系はローダ側で適用済み)
    const drawGeojson = clientWhereGeojson(item, geojson);
    const features = new GeoJSON().readFeatures(drawGeojson, {
      featureProjection: "EPSG:3857",
      dataProjection: "EPSG:4326",
    });
    const vectorSource = new VectorSource({
      attributions: layerAttribution(item) || undefined,
      features,
    });
    const hasPoints = drawGeojson.features?.some(f => /point/i.test(f?.geometry?.type || ""));
    // QML はレイヤ生成より先に読み、heatmap/cluster/ラベル declutter を
    // 生成時オプションへ反映する
    let compiled = null;
    let qmlStyleFn = null;
    const embStyle = (loaded.qml || loaded.sld || loaded.mbstyle) ? loaded : null;
    if (item.opts?.style || embStyle || await probeQmlSidecar(item)) {
      try {
        compiled = item.opts?.style
          ? await loadCompiledQml(item.opts.style, baseUrl, "openlayers")
          : embStyle
            ? await compileEmbeddedStyle(embStyle, baseUrl, "openlayers")
            : await loadCompiledQml(item.styleUrl, baseUrl, "openlayers");
        item._qml = compiled;
        // GeometryGenerator 生成地物を drawGeojson へ展開して追加する。
        // __kasc_gspec(合成 spec)は properties 経由で olQmlStyleFunction が拾う。
        // centroid は olQmlStyleFunction 内で OL ジオメトリ経路があるため展開しない
        try {
          expandItemQmlDraw(item, drawGeojson);
          // pointDisplacement は既存地物の座標そのものを変位させる。初期 features は
          // 変位前に readFeatures 済みなので、展開後は全地物を読み直して反映する
          vectorSource.clear();
          vectorSource.addFeatures(new GeoJSON().readFeatures(drawGeojson, {
            featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" }));

        } catch (_) { /* GG 展開失敗は元地物のみ */ }
        const base = olQmlStyleFunction(compiled, { Style, Fill, Stroke, Circle: CircleStyle, Icon, Text, Point, MultiPoint, MultiLineString, LineString, Polygon, MultiPolygon },
          () => ({ center: map.getView().getCenter(), resolution: map.getView().getResolution(), size: map.getSize() }));
        // 凡例シンボル単位の表示切替: 先頭シンボル名が hidden 集合にある地物は描画しない
        qmlStyleFn = (f, res) => {
          const names = compiled.namesFor?.(f.getProperties() || {});
          if (names?.length && item._legendHidden?.has(names[0])) return null;
          return base(f, res);
        };
      } catch (e) { console.warn("QML 適用失敗:", item.opts.style, e); }
    }
    const wantCluster = hasPoints && (compiled?.cluster ? compiled.cluster.kind === "cluster" : kascOptOn(item.opts?.cluster));
    const wantHeat = hasPoints && (kascOptOn(item.opts?.heat ?? item.opts?.heatmap) || !!compiled?.heatmap);
    const layer = wantHeat
      ? new HeatmapLayer({
          source: vectorSource, blur: 15,
          radius: Math.max(compiled?.heatmap?.radiusPx || 10, 1),
          weight: compiled?.heatmap?.weightFn ? f => {
            const w = Number(compiled.heatmap.weightFn(f.getProperties() || {}));
            const mv = compiled.heatmap.maxValue || 1;
            return Math.min(Math.max((Number.isFinite(w) ? w : 1) / mv, 0), 1);
          } : undefined,
        })
      : new VectorLayer({
          source: wantCluster
            ? new ClusterSource({ source: vectorSource, distance: Math.max(compiled?.cluster?.distancePx || 40, 5) })
            : vectorSource,
          // QML <labeling> があるレイヤは declutter を有効化(=QGIS の重なり禁止相当)
          declutter: !!compiled?.labelFor,
        });
    const env = (geojson._sourceEnv || geojsonExtent(geojson));
    if (env) layer.set("kascEnv", env);
    // クラスタスタイル: 複数地物は件数バッジ、単体は素のスタイル関数へ委譲する。
    // QML pointCluster の centerSymbol は shared/qml-style.js の badgeCanvas(count)
    // で @cluster_size 込み canvas へ変換済みなので、ここでは中心アンカーと
    // 1:1 スケールだけを保証してそのまま貼る(件数階調の固定色へ置き換えない)
    const qmlBadgeStyles = new Map();
    const clusterStyleFn = baseFn => feature => {
      const inner = feature.get("features");
      if (inner && inner.length > 1) {
        const n = inner.length;
        const badge = compiled?.badgeCanvas ? compiled.badgeCanvas(n) : null;
        if (badge) {
          let st = qmlBadgeStyles.get(n);
          if (!st) {
            st = new Style({
              image: new Icon({
                img: badge,
                anchor: [0.5, 0.5],
                anchorXUnits: "fraction",
                anchorYUnits: "fraction",
                scale: 1,
              }),
              zIndex: 1000,
            });
            qmlBadgeStyles.set(n, st);
          }
          return st;
        }
        const color = n < 10 ? "#3a7bd5" : n < 100 ? "#e67e22" : "#c0392b";
        return new Style({
          image: new CircleStyle({
            radius: Math.min(16 + Math.floor(Math.log10(n) * 4), 26),
            fill: new Fill({ color: color + "dd" }),
            stroke: new Stroke({ color: "#ffffff", width: 1.5 }),
          }),
          text: new Text({ text: String(n), fill: new Fill({ color: "#ffffff" }), scale: 1.1 }),
        });
      }
      return baseFn(inner ? inner[0] : feature);
    };
    const baseStyleFn = qmlStyleFn || makeDefaultVectorStyle();
    if (compiled) {
      const range = compiledScaleToResRange(compiled);
      if (range) {
        layer.setMinResolution(range.minRes);
        if (Number.isFinite(range.maxRes)) layer.setMaxResolution(range.maxRes);
      }
    }
    if (!wantHeat) layer.setStyle(wantCluster ? clusterStyleFn(baseStyleFn) : baseStyleFn);
    // opacity=(0-1): レイヤ透過度。ベクター描画にも適用する(#58)
    if (item.opts?.opacity !== undefined) layer.setOpacity(Number(item.opts.opacity));
    applyScaleRes(layer, item);
    syncDeckLayers(); // 読込完了でドレープコピー対象(_geojson)が増えた場合に反映
    return layer;
  }
  // xyz / base はラスタタイル
  const layer = new TileLayer({ source });
  if (item.opts?.opacity !== undefined) layer.setOpacity(Number(item.opts.opacity));
  const extent = bboxExtent(item);
  if (extent) layer.setExtent(extent);
  applyScaleRes(layer, item);
  return layer;
}

// wms:/wmts: 行用のラスタレイヤーを作る。
// wms は TileWMS(BBOX は OL が計算)、wmts は {z}/{x}/{y} テンプレートへ正規化して XYZ 扱い
function buildOgcRasterLayer(item, baseUrl) {
  const opts = item.opts || {};
  const url = resolveKascUrl(item.url, baseUrl);
  let layer;
  if (item.type === "wms") {
    const transparent = !/^(false|0|off)$/i.test(String(opts.transparent ?? "true"));
    const params = {
      LAYERS: opts.layers ?? "",
      STYLES: opts.styles ?? "",
      FORMAT: opts.format || "image/png",
      TRANSPARENT: transparent,
      VERSION: opts.version || "1.1.1",
      TILED: true,
    };
    // WMS 仕様の任意パラメータをパススルー(engine-wms 監査)
    if (opts.bgcolor) params.BGCOLOR = String(opts.bgcolor);
    if (opts.time) params.TIME = String(opts.time);
    if (opts.elevation) params.ELEVATION = String(opts.elevation);
    if (opts.exceptions) params.EXCEPTIONS = String(opts.exceptions);
    if (opts.sld) params.SLD = String(opts.sld);
    if (opts.sld_body || opts.sldbody) params.SLD_BODY = String(opts.sld_body || opts.sldbody);
    for (const [k, v] of Object.entries(opts)) {
      if (/^dim_[a-z0-9_]+$/i.test(k) && v !== undefined && v !== null && v !== "") params["DIM_" + k.slice(4).toUpperCase()] = String(v);
    }
    const source = new TileWMS({ url, params, crossOrigin: "anonymous", attributions: layerAttribution(item) || undefined });
    if (kascOptOn(opts.proxy)) {
      // TileWMS は BBOX/SRS を内部で確定してから URL を作るため、完成 URL を
      // 1件ずつ /api/fetch へ包む(テンプレート段階で包むと WMS パラメータが
      // プロキシ側クエリへ混ざる)。バックエンド不在時は元 URL のまま返る
      const innerTileUrl = source.getTileUrlFunction();
      source.setTileUrlFunction((tileCoord, pixelRatio, projection) => {
        const tileUrl = innerTileUrl(tileCoord, pixelRatio, projection);
        return tileUrl ? fetchProxyGetUrl(tileUrl, true) : tileUrl;
      });
    }
    layer = new TileLayer({ source });
  } else {
    const wmtsTemplate = fetchProxyTemplateUrl(buildWmtsTileTemplate(url, opts), kascOptOn(opts.proxy));
    layer = new TileLayer({
      source: new XYZ({ url: wmtsTemplate, crossOrigin: "anonymous", attributions: layerAttribution(item) || undefined }),
    });
  }
  if (opts.opacity !== undefined) layer.setOpacity(Number(opts.opacity));
  const extent = bboxExtent(item);
  if (extent) layer.setExtent(extent);
  return layer;
}

// mvt:/pmtiles: 行 → layer/VectorTile + source/VectorTile + format/MVT。
// OL のネイティブ経路(Cesium は shared/mvt.js でラスタライズ、MapLibre は
// vector source で描画するのと同等)。URL は {z}/{x}/{y} テンプレート・
// TileJSON(.json)・.pmtiles アーカイブのいずれか。
// 行オプションは shared/mvt.js の mvtStyle() spec と共通:
//   fill=/stroke=(or color=)/width=/pointcolor=(or circle=)/radius=/
//   layers=(ソースレイヤ絞込)/minzoom=/maxzoom=/bbox=/opacity=
async function buildMvtLayer(item, baseUrl) {
  const opts = item.opts || {};
  const url = resolveKascUrl(item.type === "pmtiles" ? stripPmtilesScheme(item.url) : item.url, baseUrl);
  const { style, layerNames } = mvtStyle(opts);
  let srcLayers = layerNames;
  let attribution = layerAttribution(item) || undefined;
  const srcOpts = {};
  if (opts.minzoom ?? opts.minimumlevel) srcOpts.minZoom = Number(opts.minzoom ?? opts.minimumlevel);
  if (opts.maxzoom ?? opts.maximumlevel) srcOpts.maxZoom = Number(opts.maxzoom ?? opts.maximumlevel);
  if (item.type === "pmtiles") {
    // pmtiles は Range リクエストで部分読み出しする単一ファイルアーカイブ。
    // header.tileType で MVT/raster を分岐し、min/maxzoom・bounds は header、
    // vector_layers/attribution は JSON metadata から使う
    const info = await readPmtilesArchive(url);
    const pm = info.archive;
    item._pmtiles = { tileType: info.header.tileType, kind: info.kind, vectorLayers: info.vectorLayers };
    if (info.kind === "mlt") throw new Error("pmtiles: tileType=MLT(MapLibre Vector Tile) は現行デコーダ未対応です");
    if (info.kind === "unknown") throw new Error("pmtiles: tileType=Unknown で MVT/raster を判定できません");
    if (!srcLayers?.size) srcLayers = new Set(info.vectorLayers);
    if (srcOpts.minZoom == null) srcOpts.minZoom = Number(info.header.minZoom);
    if (srcOpts.maxZoom == null) srcOpts.maxZoom = Number(info.header.maxZoom);
    if (!attribution && info.attribution) attribution = info.attribution;
    const env = info.bounds ? { west: info.bounds[0], south: info.bounds[1], east: info.bounds[2], north: info.bounds[3] } : null;
    if (info.kind === "raster") {
      // raster PMTiles(PNG/JPEG/WebP/AVIF): getZxy → Blob objectURL を image tile へ接続
      const transparent = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
      const source = new XYZ({
        ...srcOpts,
        tileSize: Number(opts.tilesize) || 256,
        attributions: attribution,
        tileUrlFunction: c => `pmtiles://${c[0]}/${c[1]}/${c[2]}`,
        tileLoadFunction: tile => {
          const img = tile.getImage();
          const [z, x0, y] = tile.getTileCoord();
          const n = 1 << z;
          const x = ((x0 % n) + n) % n;
          pm.getZxy(z, x, y).then(r => {
            if (!r?.data?.byteLength) { img.src = transparent; return; }
            const ou = URL.createObjectURL(new Blob([r.data], { type: info.mime }));
            img.addEventListener("load", () => URL.revokeObjectURL(ou), { once: true });
            img.addEventListener("error", () => URL.revokeObjectURL(ou), { once: true });
            img.src = ou;
          }).catch(() => { img.src = transparent; });
        },
      });
      const layer = new TileLayer({ source, opacity: opts.opacity !== undefined ? Number(opts.opacity) : 1 });
      if (env) { layer.set("kascEnv", env); item._env = env; }
      const extent = bboxExtent(item) || envExtent4326(env);
      if (extent) layer.setExtent(extent);
      return layer;
    }
    if (env) item._env = env;
    srcOpts.tileUrlFunction = c => `pmtiles://${c[0]}/${c[1]}/${c[2]}`;
    srcOpts.tileLoadFunction = tile => {
      tile.setLoader(async (extent, resolution, projection) => {
        if (!projection) return;
        const [z, x0, y] = tile.getTileCoord();
        const n = 1 << z;
        const x = ((x0 % n) + n) % n;
        try {
          const r = await pm.getZxy(z, x, y);
          const data = r?.data;
          tile.setFeatures(data
            ? tile.getFormat().readFeatures(data, { extent, featureProjection: projection })
            : []);
        } catch (_) {
          tile.setFeatures([]);
        }
      });
    };
  } else {
    let template = url;
    if (/\.json($|[?#])/i.test(url)) {
      // TileJSON 参照: tiles[0] へ展開し vector_layers/minzoom/maxzoom/attribution を補完
      const tj = await fetch(url).then(r => {
        if (!r.ok) throw new Error(`TileJSON 取得失敗 ${r.status}: ${url}`);
        return r.json();
      });
      if (!tj || !Array.isArray(tj.tiles) || !tj.tiles.length) {
        throw new Error(`TileJSON に tiles がありません: ${url}`);
      }
      template = tj.tiles[0];
      if (!srcLayers?.size) srcLayers = new Set((tj.vector_layers || []).map(l => l.id).filter(Boolean));
      if (srcOpts.minZoom == null && tj.minzoom != null) srcOpts.minZoom = Number(tj.minzoom);
      if (srcOpts.maxZoom == null && tj.maxzoom != null) srcOpts.maxZoom = Number(tj.maxzoom);
      if (!attribution && tj.attribution) attribution = String(tj.attribution);
    }
    srcOpts.url = template;
  }
  // format/MVT の layers オプションでソースレイヤ名の絞り込み自体も
  // デコード時に行う(スタイル関数での二重フィルタは不要)。
  // 既定の RenderFeature は描画高速だが clone/getGeometry 系が制限され、
  // 属性クリック後の選択ハイライトで失敗するため full Feature を使う
  const format = new MVTFormat({
    ...(srcLayers?.size ? { layers: [...srcLayers] } : {}),
    featureClass: Feature,
  });
  const source = new VectorTileSource({ format, attributions: attribution, ...srcOpts });
  // 既定スタイル(mvt spec → ol Style)。地物の geometry type で塗り分ける
  const polyStyle = new Style({
    fill: new Fill({ color: style.fill }),
    stroke: new Stroke({ color: style.stroke, width: style.lineWidth }),
  });
  const lineStyle = new Style({ stroke: new Stroke({ color: style.stroke, width: style.lineWidth }) });
  const pointStyle = new Style({
    image: new CircleStyle({
      radius: style.pointRadius,
      fill: new Fill({ color: style.pointFill }),
      stroke: new Stroke({ color: style.pointStroke, width: 1 }),
    }),
  });
  const layer = new VectorTileLayer({
    source,
    style: feature => {
      const t = feature.getType ? feature.getType() : (feature.getGeometry()?.getType() || "");
      if (/Polygon/.test(t)) return polyStyle;
      if (/Point/.test(t)) return pointStyle;
      return lineStyle;
    },
  });
  if (item.opts?.opacity !== undefined) layer.setOpacity(Number(item.opts.opacity));
  if (item._env) layer.set("kascEnv", item._env);
  const extent = bboxExtent(item) || envExtent4326(item._env);
  if (extent) layer.setExtent(extent);
  return layer;
}

// geotiff:/cog:/tiff: 行 → layer/WebGLTile + source/GeoTIFF。
// OL 内蔵の geotiff.js が COG の Range リクエスト部分読み・オーバービューを
// 処理するため外部依存なしで描画できる(Cesium は cesium/geotiff-layer.js が
// geotiff.js を CDN ロードする独自経路)。
// 行オプション: bands=(1始まり・RGB順)/nodata=/opacity=/bbox=
function buildGeoTiffLayer(item, baseUrl) {
  const opts = item.opts || {};
  const url = resolveKascUrl(item.url, baseUrl);
  const srcInfo = { url };
  // band=n(単バンド指定) または bands=r,g,b(1始まり・RGB順)。Cesium 版と同じキー
  const bandSpec = opts.bands ?? opts.band;
  if (bandSpec) {
    const bands = String(bandSpec).split(",").map(s => Number(s.trim())).filter(n => Number.isInteger(n) && n > 0);
    if (bands.length) srcInfo.bands = bands;
  }
  if (opts.nodata !== undefined) {
    const nd = Number(opts.nodata);
    if (Number.isFinite(nd)) srcInfo.nodata = nd;
  }
  const source = new GeoTIFFSource({
    sources: [srcInfo],
    // 単バンド・パレット付き GeoTIFF は RGB へ自動変換(Cesium 版の疑似カラー相当)
    convertToRGB: "auto",
    transition: 0,
    attributions: layerAttribution(item) || undefined,
  });
  const layer = new WebGLTileLayer({
    source,
    opacity: opts.opacity !== undefined ? Number(opts.opacity) : 1,
  });
  // ラスタ範囲(ソースのネイティブ座標系)を EPSG:4326 の kascEnv へ変換して保持
  // (📍フォーカス・全レイヤfit の対象範囲。非3857/4326 座標系は ol 内蔵の再投影が処理)
  source.getView().then(v => {
    if (!v?.extent || !v.projection) return;
    const e = transformExtent(v.extent, v.projection, "EPSG:4326");
    if (e.every(Number.isFinite)) layer.set("kascEnv", { west: e[0], south: e[1], east: e[2], north: e[3] });
  }).catch(() => {});
  const extent = bboxExtent(item);
  if (extent) layer.setExtent(extent);
  return layer;
}

// 縮尺表示(minScale=/maxScale=) → 解像度範囲でレイヤ可視条件へ反映する。
// OL レイヤは min/maxResolution を持ちレンダラが自動で隠すため、
// deck(3dtiles)スタブの zoomHidden 判定用に effectiveVisible 側でも使う
function applyScaleRes(layer, item) {
  const r = kascScaleResRange(item?.opts || {});
  if (!r) return;
  if (r.minRes > 0) layer.setMinResolution(Math.max(layer.getMinResolution() || 0, r.minRes));
  if (Number.isFinite(r.maxRes)) {
    const cur = layer.getMaxResolution();
    layer.setMaxResolution(Math.min(Number.isFinite(cur) ? cur : Infinity, r.maxRes));
  }
}

function effectiveVisible(entry) {
  if (!entry.item.visible) return false;
  const r = kascScaleResRange(entry.item.opts || {});
  if (r) {
    const res = map.getView().getResolution() ?? Infinity;
    if (res < r.minRes || res > r.maxRes) return false;
  }
  return true;
}

function applyEntryVisibility(entry) {
  // 未読込(遅延ロード)エントリは layer が無いのでスキップする。
  // OL レイヤ本体は min/maxResolution が自動適用されるため、ここでの
  // effectiveVisible 評価は主に deck(3dtiles)スタブの zoomHidden 同期用
  entry.layer?.setVisible?.(effectiveVisible(entry));
  syncDeckLayers(); // ドレープコピーの表示追従（deck 未初期化なら no-op）
  updateMapAttribution();
}

// deck(3dtiles)スタブは解像度範囲を持たないため、解像度変化で表示を再評価する
map.getView().on("change:resolution", () => {
  for (const e of layerEntries) {
    if (e.layer?._isDeck && kascScaleResRange(e.item.opts || {})) e.layer.setVisible(effectiveVisible(e));
  }
});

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

// レイヤー行の📍: レイヤー範囲へ移動する。非表示なら表示してからフィットする
function focusEntry(entry) {
  const item = entry.item;
  // 未読込(初期遅延)レイヤは読み込んでから範囲へ移動する
  if (entry.deferred) {
    void ensureEntryLoaded(entry).then(ok => { if (ok) focusEntry(entry); });
    return;
  }
  if (!item.visible && entry.cb) { entry.cb.checked = true; entry.cb.dispatchEvent(new Event("change")); }
  let env = item._env || entry.layer?.get?.("kascEnv");
  if (!env && item.opts?.bbox) {
    const b = String(item.opts.bbox).split(",").map(Number);
    if (b.length === 4 && b.every(Number.isFinite)) env = { west: b[0], south: b[1], east: b[2], north: b[3] };
  }
  if (env) {
    const ext = [...fromLonLat([env.west, env.south]), ...fromLonLat([env.east, env.north])];
    map.getView().fit(ext, { padding: [50, 50, 50, 50], maxZoom: 17, duration: 600 });
  } else if (item._center) {
    // 3dtiles: tileset.json 読込時に保存した中心へ移動
    map.getView().animate({ center: fromLonLat(item._center), zoom: 15, duration: 600 });
  }
}

// style= 未指定ベクターの自動凡例: OL 既定スタイル(薄白塗り・#3399CC線)と
// 先頭地物のジオメトリ種別から代表スウォッチ spec を作る(Cesium 版の entity
// サンプル凡例相当)。未読込(遅延ロード)は _geojson が無いので null を返し、
// ensureEntryLoaded 後の renderLayerRows 再描画でスウォッチが出る
const OL_DEFAULT_VECTOR_COLORS = { fill: [1, 1, 1, 0.4], stroke: [0.2, 0.6, 0.8, 1], strokeWidth: 1.25, point: [0.2, 0.6, 0.8, 1] };
// OL 既定スタイルと同じ見た目をベースに、simplestyle > default_style: > OL既定 の
// 順で各項目を解決するスタイル関数。同じ解決結果は Style インスタンスを使い回す
const OL_POINT_DFLT = { color: "rgba(255,255,255,0.4)", size: 0, opacity: 1 };
const OL_LINE_DFLT = { color: "rgba(51,153,204,1)", width: 1.25, opacity: 1 };
const OL_POLY_DFLT = { fill: "rgba(255,255,255,0.4)", fillOpacity: 1, stroke: "rgba(51,153,204,1)", strokeWidth: 1.25, strokeOpacity: 1 };
function makeDefaultVectorStyle() {
  const ds = currentDefaultStyles || {};
  const styleCache = new Map();
  return feature => {
    const props = feature.getProperties() || {};
    const gt = feature.getGeometry()?.getType() || "";
    const key = gt + "|" + JSON.stringify(props);
    let st = styleCache.get(key);
    if (!st) {
      const opts = {};
      if (/Polygon|Collection/.test(gt)) {
        const s = resolveDefaultPolygonStyle(props, ds.polygon, ds.line, OL_POLY_DFLT);
        opts.fill = new Fill({ color: cssColorWithAlpha(s.fill, s.fillOpacity) });
        opts.stroke = new Stroke({ color: cssColorWithAlpha(s.stroke, s.strokeOpacity), width: s.strokeWidth });
      } else if (/Point/.test(gt)) {
        const s = resolveDefaultPointStyle(props, ds.point, OL_POINT_DFLT);
        // togeojson(KML) icon-* → 画像 Icon(KML scale1=32px・heading=時計回りdeg)
        const tg = togeojsonIconSpec(props);
        if (tg) {
          const sz = Math.max(Math.round(32 * tg.scale), 4);
          st = new Style({ image: new Icon({
            src: tg.url, crossOrigin: "anonymous",
            width: sz, height: sz,
            opacity: tg.opacity,
            rotation: tg.heading * Math.PI / 180,
            ...(tg.color ? { color: tg.color } : {}),
            ...(tg.anchor ? { anchor: tg.anchor } : {}),
          })});
          styleCache.set(key, st);
          return st;
        }
        const sym = markerSymbolSpec(s.symbol);
        if (sym) {
          // simplestyle marker-symbol: バッジ円 + 白文字/白アイコンの近似
          const d = Math.max(Math.round((s.size || 24) * 0.55), 20);
          const badge = new CircleStyle({
            radius: d / 2,
            fill: new Fill({ color: cssColorWithAlpha(s.color, s.opacity) }),
            stroke: new Stroke({ color: "#ffffff", width: 1.5 }),
          });
          st = sym.kind === "text"
            ? new Style({ image: badge, text: new Text({ text: sym.char, font: `bold ${Math.round(d * 0.55)}px sans-serif`, fill: new Fill({ color: "#ffffff" }), offsetY: 1 }) })
            : [new Style({ image: badge }), new Style({ image: new Icon({ src: sym.url, width: Math.round(d * 0.62), color: "#ffffff", crossOrigin: "anonymous" }) })];
          styleCache.set(key, st);
          return st;
        }
        opts.image = new CircleStyle({
          radius: s.size ? defaultPointRadius(s.size) : 5,
          fill: new Fill({ color: cssColorWithAlpha(s.color, s.opacity) }),
          stroke: new Stroke({ color: cssColorWithAlpha(props.stroke ?? ds.line?.color ?? OL_LINE_DFLT.color, Number(props["stroke-opacity"]) || 1), width: Number(props["stroke-width"]) || 1.25 }),
        });
      } else {
        const s = resolveDefaultLineStyle(props, ds.line, OL_LINE_DFLT);
        opts.stroke = new Stroke({ color: cssColorWithAlpha(s.color, s.opacity), width: s.width });
      }
      st = new Style(opts);
      styleCache.set(key, st);
    }
    return st;
  };
}
function defaultLegendSpec(item) {
  if (item._qml || !VECTOR_TYPES.has(item.type)) return null;
  for (const f of item._geojson?.features || []) {
    const spec = defaultVectorLegendSpec(f?.geometry?.type || "", OL_DEFAULT_VECTOR_COLORS);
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
// _legendHidden の現在値を地図スタイル・ドレープコピー・凡例タブへ反映する
function applyLegendHidden(entry) {
  entry.layer?.changed?.(); // スタイル関数の再評価を促す
  syncDeckLayers(); // ドレープコピーにも凡例非表示を反映
  renderLegendPicker(); // 凡例タブの非表示反映
}
// 凡例タブの行チェック/全表示ボタンからのシンボル表示切替
function setLegendSymbol(item, symbolName, visible) {
  item._legendHidden ||= new Set();
  if (visible) item._legendHidden.delete(symbolName);
  else item._legendHidden.add(symbolName);
  if (!item._legendHidden.size) item._legendHidden = null;
  const entry = (layerEntries || []).find(e => e.item === item);
  if (entry) applyLegendHidden(entry);
}
function setAllLegendSymbols(item, visible) {
  const names = (item?._qml?.legend || []).map(le => le.symbolName).filter(Boolean);
  if (!names.length) return;
  item._legendHidden = visible ? null : new Set(names);
  const entry = (layerEntries || []).find(e => e.item === item);
  if (entry) applyLegendHidden(entry);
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
    tg.setAttribute("aria-expanded", String(!item._legendCollapsed));
    tg.addEventListener("click", ev => {
      ev.preventDefault(); ev.stopPropagation();
      item._legendCollapsed = !item._legendCollapsed;
      tg.textContent = item._legendCollapsed ? "▸" : "▾";
      tg.setAttribute("aria-expanded", String(!item._legendCollapsed));
      if (legendBox) legendBox.hidden = item._legendCollapsed;
    });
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
        applyLegendHidden(entry);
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
// スタイル関数をラップし、時刻外の地物へ null を返して非表示にする。
function refreshKascTime() {
  const specs = [];
  for (const e of layerEntries || []) {
    const spec = kascTimeSpec(e.item);
    if (!spec || !e.layer || typeof e.layer.setStyle !== "function"
        || typeof e.layer.getStyle !== "function") continue;
    const values = collectTimeValues(e.item._geojson, spec);
    if (!values.length) continue;
    specs.push({
      label: e.item.title, spec, values,
      apply: t => {
        try {
          if (!e._timeBaseStyle) e._timeBaseStyle = e.layer.getStyle();
          const base = e._timeBaseStyle;
          e.layer.setStyle(t == null ? base : f => {
            const inner = f.get?.("features");
            const ok = (inner && inner.length ? inner : [f]).some(x =>
              featureInTime(x.getProperties ? x.getProperties()
                : (x.properties || {}), spec, t));
            return ok ? (typeof base === "function" ? base(f) : base) : null;
          });
        } catch (_) {}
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
  const grouped = new globalThis.Map(); // Map は ol.Map でシャドウ済みのため globalThis 経由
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

// 読込完了したレイヤを .kasc 上の正しい描画順へ挿入する。
// layerEntries は .kasc 順(先頭=最前面)。同一 zIndex 内では追加順が描画順なので、
// index より手前で「同一 zIndex・追加済み」の最も近いレイヤの直下へ挿入する。
// 該当なしなら最前面(末尾)へ追加
function insertEntryLayer(entry, index) {
  const layer = entry.layer;
  refreshKascTime();
  const z = entry.item.type === "xyz" || entry.item.type === "tile" ? 1 : 2;
  layer.setZIndex(z);
  layer.setVisible(entry.item.visible);
  const arr = map.getLayers().getArray();
  for (let i = index - 1; i >= 0; i--) {
    const l = layerEntries[i]?.layer;
    if (l && l.getZIndex?.() === z && arr.includes(l)) {
      map.getLayers().insertAt(arr.indexOf(l), layer);
      return;
    }
  }
  map.addLayer(layer);
}

// `| off` 等で初期読み込みを遅延したレイヤを、表示 ON の時点で読み込み・追加する
async function ensureEntryLoaded(entry) {
  if (!entry.deferred || entry._loading) return !entry.failed;
  entry._loading = true;
  entry.pending = true;
  syncRowStatus(entry);
  const seq = renderSeq;
  try {
    const index = layerEntries.indexOf(entry);
    const layer = await buildLayer(entry.item, lastBaseUrl);
    if (seq !== renderSeq) return false;
    entry.layer = layer;
    if (!layer._isDeck) insertEntryLayer(entry, index);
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

// ---- ポータル宣言 state(Cesium 版と同型) ----
// renderProject で parseKasc の doc.views/doc.htmlSections/doc.links/doc.portal
// から再構築する
// view: 行の目的別プリセット {name, desc, img, cam, base, layers[], styles{}, wheres{}, line}[]
const inspectorViews = [];
// html: 行のポータル HTML セクション {title, spec, line}[]
const inspectorHtmlSections = [];
// news: 行で宣言されたお知らせフィード {src, limit, title, line}[](#128)
const inspectorNews = [];
// link: 行の外部リンクカード {name, url, desc, img, line}[]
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

// cam: プリセット + bookmark: 行(QGISブックマークXML) → カメラタブ。
// CAM / QGIS-XML の2系統をグループ見出し+それぞれの保存・読込ボタンで区別する
const CAM_GROUPS = [
  { key: "CAM", match: c => !c.bookmark, fileKey: "camsImportCamFile",
    onSave: items => downloadKascCamLines(items) },
  { key: "QGIS-XML", match: c => !!c.bookmark, fileKey: "camsImportFile",
    onSave: items => downloadQgisBookmarksXml(items) },
];

// cam: プリセット(または bookmark 由来の _extent 付き項目)へ移動する。
// カメラタブのボタンと view: 行の cam= 指定で共用
function applyCamPreset(cam) {
  const e = cam._extent;
  if (e) map.getView().fit([...fromLonLat([e.west, e.south]), ...fromLonLat([e.east, e.north])], { padding: [40, 40, 40, 40], maxZoom: 20, duration: 600 });
  else { const gc = groundCenterFromCam(cam); map.getView().animate({ center: fromLonLat([gc.longitude, gc.latitude]), zoom: heightToViewZoom(gc.latitude, cam.height, mapCanvasH()), duration: 600 }); }
}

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
      btn.addEventListener("click", () => applyCamPreset(cam));
      panel.cams.append(btn);
    }
  }
}
let currentUnsupported = [];

async function loadProject(id) {
  portalAutoOpened = false; // ポータル自動表示はプロジェクト読込ごとに1回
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
// QGIS ライブ連携(#62): 更新検出 → 全体再適用(レイヤ単位差分は
// cesium/maplibre が対応。本エンジンは互換ビューとして全適用)
async function liveApplyText(text) {
  const inp = document.querySelector("#inspector-input");
  if (inp) inp.value = text;
  await applyInspectorText(text);
}

async function applyInspectorText(text) {
  const baseUrl = lastBaseUrl || projectsBaseUrl(currentProjectId);
  await renderProject(currentProjectId || "default", baseUrl, parseKasc(text));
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
  const v = map.getView();
  const c = v.getCenter(), z = v.getZoom(), r = v.getRotation();
  await renderProject(currentProjectId, lastBaseUrl, lastDoc);
  v.setCenter(c); v.setZoom(z); v.setRotation(r);
}

async function renderProject(loadedId, baseUrl, doc, manifest) {
  const seq = ++renderSeq;
  lastDoc = doc;
  setQgisProjectVariables(doc.projectVariables);
  injectGoogle3dTilesItem(doc);
  clearTimeout(progressHideTimer);
  if (progressEl) progressEl.hidden = true;
  map.getLayers().clear();
  // clear で消える固定オーバーレイ(計測ツール・選択ハイライト)を再登録する
  for (const l of fixedOverlayLayers) map.addLayer(l);
  deckDefs.clear();
  syncDeckLayers();
  layerEntries = [];
  panel.layers.innerHTML = "";
  currentProjectId = loadedId;
  applyPanelTitle(doc.title);
  currentDefaultStyles = doc.defaultStyles || null;

  // ポータル関連の宣言(view:/html:/link:/portal:/title:)を doc から回収する。
  // parseKasc が doc.views/doc.htmlSections/doc.links/doc.portal へ振り分け済み
  inspectorViews.splice(0, inspectorViews.length, ...(doc.views || []));
  inspectorLinks.splice(0, inspectorLinks.length, ...(doc.links || []));
  inspectorPortalCards.splice(0, inspectorPortalCards.length, ...portalCardsFromDoc(inspectorInput.value, doc));
  inspectorHtmlSections.splice(0, inspectorHtmlSections.length, ...htmlSectionsFromDoc(doc));
  inspectorNews.splice(0, inspectorNews.length, ...(doc.news || []));
  inspectorPortalSpec = doc.portal || null;
  inspectorPanelTitle = doc.title || null;
  activeViewName = null;
  viewSnapshot = null;

  // プロジェクト選択の反映（初回のみ構築）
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

  // 3dtiles: 行は deck.gl で対応するため未対応通知から外す
  // 3dtiles: は deck.gl、fly_geojson: はフライパスとして対応するため未対応通知から外す
  kascFlyPaths.setItems(doc.unsupported);
  // plugin: 行 → ユーザーパネル等の起動（url= の .kasc 埋め込み / IndexedDB id 解決。
  // plugin-storage.js の setInspectorPlugins が差分ロード/停止する）
  void window.kasugaiApi?.setInspectorPlugins?.(
    doc.unsupported.filter(i => i.type === "plugin").map(i => parseKascPluginLine(i.line))
      .filter(Boolean)
      .map(s => s.url ? { ...s, url: resolveKascUrl(s.url, baseUrl) } : s));
  const unsupported = doc.unsupported.filter(i => !OL_HANDLED_TYPES.has(i.type) && i.type !== "fly_geojson" && !NON_LAYER_TYPES.has(i.type));

  // base: は先頭が既定のベースマップ。transparent/none はモード指定（レイヤにしない）
  currentBaseEntries = [];
  const baseEntries = currentBaseEntries;
  for (const item of doc.bases) {
    if (item.mode === "none") continue;
    if (item.mode === "transparent") { document.querySelector("#map").style.background = "transparent"; continue; }
    const layer = await buildLayer(item, baseUrl);
    layer.setZIndex(0);
    map.addLayer(layer);
    baseEntries.push({ item, layer });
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
      entry.layer.setVisible(i === active);
    });
    // base: 行の | none / | transparent は初期でベースマップを張らない
    // (Cesium 版と同じ規則)。対応する疑似選択肢を選んだ状態にする
    const baseModeRow = (doc.bases || []).find(b => b.mode);
    if (baseModeRow) {
      baseEntries.forEach(e => e.layer.setVisible(false));
      sel.value = baseModeRow.mode === "transparent" ? "-2" : "-1";
    } else {
      sel.value = active;
    }
    // 初期表示は選択中の1レイヤのみ示す畳み状態で同期するため、
    // sel.value 確定後にリストを描画する
    syncBasemapList(sel);
    sel.onchange = () => {
      const v = Number(sel.value);
      baseEntries.forEach((e, i) => e.layer.setVisible(i === v));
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
    const opts = urlViewToViewOptions(urlView);
    const view = map.getView();
    view.setCenter(opts.center);
    view.setZoom(opts.zoom);
    view.setRotation(opts.rotation);
  } else if (doc.cams.length) {
    const cam = doc.cams[0];
    const gc = groundCenterFromCam(cam);
    map.getView().setCenter(fromLonLat([gc.longitude, gc.latitude]));
    map.getView().setZoom(heightToViewZoom(gc.latitude, cam.height, mapCanvasH()));
  } else {
    needExtentFit = true;
  }

  // レイヤ行を先に描画して読込状態を行ごとに表示し、データは取得できた順に
  // 正しい描画順(insertEntryLayer)で地図へ追加する。
  // `| off` のベクター行は表示 ON までデータ取得を遅延する
  const orderedItems = [...doc.layers, ...doc.unsupported.filter(i => i.type !== "fly_geojson" && !NON_LAYER_TYPES.has(i.type))]
    .sort((a, b) => (a._idx ?? 0) - (b._idx ?? 0));
  const entries = orderedItems.map(item => ({
    item, layer: null, pending: true,
    unsupported: doc.unsupported.includes(item) && !OL_HANDLED_TYPES.has(item.type),
    opa: item.opts?.opacity !== undefined ? Number(item.opts.opacity) : 1,
  }));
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
      const layer = await buildLayer(item, baseUrl);
      if (seq !== renderSeq) return;
      entry.layer = layer;
      if (!layer._isDeck) insertEntryLayer(entry, index);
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

  // 属性検索（ベクターレイヤの全属性を対象）→ 検索タブ
  panel.searchInput.onkeydown = e => {
    if (e.key !== "Enter" || !panel.searchInput.value.trim()) return;
    const needle = panel.searchInput.value.trim().toLowerCase();
    panel.searchResults.innerHTML = "";
    let count = 0;
    for (const { layer, item } of entries) {
      // geojson:/layer: は描画が viewport 絞り込みでもフルソースを保持している。
      // 検索は表示中範囲に限定せずフルソースを対象にする
      const full = item._geojsonViewportSource;
      if (full?.features?.length) {
        for (const f of full.features) {
          if (count >= 20) break;
          const hit = Object.entries(f.properties || {}).find(([k, v]) => String(v).toLowerCase().includes(needle));
          if (!hit) continue;
          count++;
          const row = document.createElement("div");
          row.className = "layer-row";
          row.style.cursor = "pointer";
          row.textContent = `${item.title}: ${hit[0]}=${hit[1]}`.slice(0, 60);
          row.addEventListener("click", () => focusFeatureExtent(f));
          panel.searchResults.append(row);
        }
        continue;
      }
      const source = layer?.getSource?.();
      if (!source?.getFeatures) continue;
      for (const f of source.getFeatures()) {
        if (count >= 20) break;
        const { geometry, ...props } = f.getProperties();
        const hit = Object.entries(props).find(([k, v]) => String(v).toLowerCase().includes(needle));
        if (!hit) continue;
        count++;
        const row = document.createElement("div");
        row.className = "layer-row";
        row.style.cursor = "pointer";
        row.textContent = `${item.title}: ${hit[0]}=${hit[1]}`.slice(0, 60);
        row.addEventListener("click", () => {
          map.getView().fit(f.getGeometry().getExtent(), { padding: [60, 60, 60, 60], maxZoom: 18, duration: 400 });
        });
        panel.searchResults.append(row);
      }
    }
    if (!count) panel.searchResults.textContent = "該当なし";
  };

  // プロジェクト再描画で map.getLayers().clear された分を含め、
  // 共有ストアの状態へ座標ピンレイヤーを再同期する
  coordPins.refresh();

  // ポータル画面のカード/セクションを最新の宣言へ同期し、
  // portal: 行があり open=manual でなければプロジェクト読込ごとに1回自動表示する
  // (インスペクタ再適用では portalAutoOpened が維持されるため再表示しない)
  syncLizmapBasemapButton(inspectorLinks);
  updatePortalUI();
  if (!portalAutoOpened && inspectorPortalSpec?.enabled && inspectorPortalSpec.open !== "manual") {
    portalAutoOpened = true;
    openPortal();
  }
}

// エントリのデータを現在の表示範囲・条件で再読み込みする。
// player-api の reloadEntryData フックと ⏷ フィルタ編集の共通経路
async function reloadEntryData(entry) {
  const { geojson } = await loadVectorItem(entry.item, lastBaseUrl, getViewBounds(), vectorHooks);
  entry.item._geojson = geojson;
  const src = entryVectorSource(entry);
  if (src) {
    src.clear();
    src.addFeatures(new GeoJSON().readFeatures(clientWhereGeojson(entry.item, geojson), { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" }));
  }
  syncDeckLayers(); // ドレープコピーのデータ更新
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

// bbox=auto / :bbox 系レイヤーを現在の表示範囲で再クエリする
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
  const entry = { item, layer: null, pending: true, unsupported: false,
    opa: 1, deferred: true };
  layerEntries.push(entry);
  renderLayerRows(layerEntries, currentUnsupported);
  await ensureEntryLoaded(entry);
  return { added: fc.features.length, truncated: !!data.truncated };
}

// liveSource レイヤーの表示範囲追従再取得(moveend から呼ばれる)。
// _geojson を差し替えて refillEntrySource で描画ソースを再充填する
async function reloadLiveEntry(entry) {
  const t = entry.item.liveSource?.title;
  if (!t) return;
  const data = await liveQueryFeatures(t, { bbox: viewBbox4326(), limit: 10000 });
  if (!data?.ok) return;
  const geojson = data.geojson || { type: "FeatureCollection", features: [] };
  entry.item._geojson = geojson;
  const env = (geojson._sourceEnv || geojsonExtent(geojson));
  if (env) entry.layer?.set?.("kascEnv", env);
  refillEntrySource(entry);
  attrWidget.refresh();
}

function requeryViewportLayers(entries) {
  const bounds = getViewBounds();
  const fmt = new GeoJSON();
  for (const entry of entries) {
    loadVectorItem(entry.item, lastBaseUrl, bounds).then(({ geojson }) => {
      const source = entryVectorSource(entry);
      if (!source?.clear || !source.addFeatures) return;
      const draw = clientWhereGeojson(entry.item, geojson);
      // pointDisplacement 等の生成地物も再クエリ後へ維持する(初回ロードと同じ展開)
      if (entry.item._qml) { try { expandItemQmlDraw(entry.item, draw); } catch (_) {} }
      const feats = fmt.readFeatures(draw, { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" });
      source.clear();
      source.addFeatures(feats);
      entry.item._geojson = geojson;
      const env = (geojson._sourceEnv || geojsonExtent(geojson));
      if (env) entry.layer?.set?.("kascEnv", env);
      syncDeckLayers(); // ドレープコピーのデータ更新
      attrWidget.refresh(); // 表示範囲分の行が差し替わった場合に追従
    }).catch(err => console.warn("viewport requery 失敗:", entry.item.title, err));
  }
}

// ---- ツール（計測・標高断面・見通し・緯度経度グリッド・エクスポート）----
const toolFmt = new GeoJSON();
const toolSrc = new VectorSource();
const gratSrc = new VectorSource();
const TOOL_LINE_COLORS = { line: "#ffff00", "los-line": "#ffa500", "los-ok": "#32cd32", "los-bad": "#ff0000", grat: "#888888" };
function toolWithAlpha(hex, alpha) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return hex || "#ffff00";
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
function toolStyleFn(feature) {
  const kind = feature.get("kind") || "line";
  const customColor = feature.get("color");
  const gt = feature.getGeometry().getType();
  const styles = [];
  if (kind === "poly" || /Polygon/.test(gt)) {
    const c = customColor || "#ffff00";
    styles.push(new Style({ fill: new Fill({ color: toolWithAlpha(c, 0.25) }), stroke: new Stroke({ color: c, width: 2 }) }));
  } else if (/LineString|MultiLineString/.test(gt)) {
    styles.push(new Style({ stroke: new Stroke({ color: customColor || TOOL_LINE_COLORS[kind] || "#ffff00", width: kind === "grat" ? 1 : 3, opacity: kind === "grat" ? 0.55 : 1 }) }));
  } else {
    if (kind !== "label" && kind !== "grat-label") {
      const colors = { "los-block": "#ff0000", hover: "#00bfff" };
      styles.push(new Style({ image: new CircleStyle({ radius: 5, fill: new Fill({ color: customColor || colors[kind] || "#ffff00" }), stroke: new Stroke({ color: "#000", width: 1.5 }) }) }));
    }
    if (feature.get("text")) {
      styles.push(new Style({ text: new Text({ text: String(feature.get("text")), font: "11px sans-serif", fill: new Fill({ color: "#fff" }), stroke: new Stroke({ color: "#000", width: 3 }), offsetY: -12 }) }));
    }
  }
  return styles;
}
// renderProject の map.getLayers().clear() で消える固定オーバーレイを再登録するため保持
const fixedOverlayLayers = [];
const gratLayer = new VectorLayer({ source: gratSrc, style: toolStyleFn, zIndex: 900 });
const toolLayer = new VectorLayer({ source: toolSrc, style: toolStyleFn, zIndex: 950 });
map.addLayer(gratLayer);
map.addLayer(toolLayer);
fixedOverlayLayers.push(gratLayer, toolLayer);
const olOverlayOf = src => ({
  update: fc => {
    src.clear();
    if (fc?.features?.length) {
      src.addFeatures(toolFmt.readFeatures(fc, { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" }));
    }
  },
});
const viewBounds4326 = () => {
  try {
    if (!map.getSize()) return null;
    const e = transformExtent(map.getView().calculateExtent(map.getSize()), map.getView().getProjection(), "EPSG:4326");
    return { west: e[0], south: e[1], east: e[2], north: e[3] };
  } catch (_) { return null; }
};

const geoTools = initGeoTools2d({
  overlay: olOverlayOf(toolSrc),
  graticuleOverlay: olOverlayOf(gratSrc),
  getBounds: viewBounds4326,
  setCursor: c => { map.getViewport().style.cursor = c; },
  setInteractive: on => {
    map.getInteractions().forEach(i => { if (i.constructor?.name === "DoubleClickZoom") i.setActive(!on); });
  },
  fitBounds: box => { try { map.getView().fit(transformExtent(box, "EPSG:4326", map.getView().getProjection()), { padding: [30, 30, 30, 30], duration: 400 }); } catch (_) {} },
  getOrderedLayerItems: () => layerEntries.map((e, i) => (e.item.id ||= String(i), e.item)),
  isVectorLayerItem: item => !!item && VECTOR_TYPES.has(item.type),
  isQueryLayerItem: item => !!item && (item._viewportQuery || isViewportQueryItem(item)),
  getLayerGeoJson: id => {
    const e = layerEntries.find(en => en.item.id === id);
    if (!e) return null;
    if (e.item._geojsonViewportSource) return e.item._geojsonViewportSource;
    const src = e.layer?.getSource?.();
    if (!src?.getFeatures) return e.item._geojson || null;
    return toolFmt.writeFeaturesObject(src.getFeatures(), { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" });
  },
});

// ミニマップ（表示>一般トグル。範囲矩形+クリック移動）
const minimap = createMinimap({
  container: "#minimap",
  checkbox: "#display-minimap",
  button: "#basemap-minimap",
  tileUrl: () => currentBaseEntries[Number(panel.basemapSelect?.value ?? 0)]?.item?.url || "",
  getBounds: () => {
    const b = viewBounds4326();
    return b ? [[b.south, b.west], [b.north, b.east]] : null;
  },
  flyTo: ({ lng, lat }) => map.getView().animate({ center: fromLonLat([lng, lat]), duration: 400 }),
});
map.on("movestart", minimap.scheduleUpdate);
map.on("postrender", minimap.scheduleUpdate);

// 3D Tiles ドレープ品質: ズーム変化で terrain カバー FBO を現在解像度へ作り直す
let deckCoverZoom = -1;
map.on("moveend", () => {
  const z = map.getView().getZoom() ?? 0;
  if (z === deckCoverZoom) return;
  deckCoverZoom = z;
  invalidateDeckTerrainCovers(deckInst);
});

// pointDisplacement のズーム連動: QGIS は縮尺ごとにグルーピング/リング半径を
// 再計算するため、実 m/px が 1% 超変化していたら保持済み draw geojson を
// 現在縮尺で再展開して描画ソースを読み直す(展開は冪等)
map.on("moveend", () => {
  for (const entry of layerEntries) {
    const item = entry.item;
    if (item?._qml?.cluster?.kind !== "displacement" || !item._qmlDrawGeojson) continue;
    try {
      const mpp = olCurrentMpp();
      const prev = item._qmlDispMpp || 0;
      if (prev > 0 && Math.abs(mpp / prev - 1) < 0.01) continue;
      item._qmlDispMpp = mpp;
      qmlExpandGeneratedFeatures(item._qmlDrawGeojson, item._qml,
        { centroid: false, displacement: true, metersPerPx: mpp, decor: { extraItems: true } });
      const src = entryVectorSource(entry);
      if (!src?.clear || !src.addFeatures) continue;
      src.clear();
      src.addFeatures(new GeoJSON().readFeatures(item._qmlDrawGeojson,
        { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" }));
    } catch (_) { /* 再計算失敗は現状維持 */ }
  }
});

// 表示範囲の移動に追従して URL 反映 + 再クエリする
let requeryTimer = null;
map.on("moveend", () => {
  // 初期URLを読み取る前の初回moveendでパーマリンクを上書きしないよう消費済みを待つ
  if (urlViewConsumed) writeUrlView(mapViewToUrl(), lastKascUrl ? undefined : currentProjectId);
  // QGIS ライブ連携: カメラ停止で QGIS キャンバスへ逆通知(#62)
  liveNotifyCamera();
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

// ツールモード: 右クリック確定とラバーバンドプレビュー
map.getViewport().addEventListener("contextmenu", e => {
  if (geoTools.handleRightClick()) e.preventDefault();
});
let lastToolClickAt = 0;
map.on("click", e => {
  const ll = toLonLat(e.coordinate);
  if (geoTools.handleClick({ lng: ll[0], lat: ll[1] })) lastToolClickAt = performance.now();
});
map.on("pointermove", e => {
  if (e.dragging) return;
  const ll = toLonLat(e.coordinate);
  geoTools.handleMouseMove({ lng: ll[0], lat: ll[1] });
});

// 地物クリック → 属性タブを自動で開いて属性を表示(Cesium 版 attr-panel と同様)
// WMS GetFeatureInfo の応答順序管理(新しいクリックで古い応答を破棄)
let wmsClickSeq = 0;

map.on("singleclick", e => {
  if (performance.now() - lastToolClickAt < 400) return;
  // 計測・断面・見通しツールのモードがアクティブなら属性ピックより優先して頂点拾いに使う
  {
    const ll = toLonLat(e.coordinate);
    if (geoTools.handleClick({ lng: ll[0], lat: ll[1] })) return;
  }
  // 重なった地物を全件拾い、属性タブへ表示する
  const picked = [];
  map.forEachFeatureAtPixel(e.pixel, (f, l) => {
    // 選択ハイライト・ツールのオーバーレイ自体はピック対象にしない
    if (l === localSelLayer || l === qgisSelLayer || l === gratLayer || l === toolLayer) return;
    const g = f?.getGeometry?.();
    // 反転レンダラのマスク領域(元地物の外側)ヒットは論理ジオメトリ判定で落とす
    // (通常ポリゴンは hitTolerance の許容ヒットを維持するため inverted のみ判定)
    if (/Polygon/.test(g?.getType?.() || "")
        && layerEntries.some(en => en.layer === l && en.item?._qml?.inverted)
        && !olGeomContainsPoint(g, e.coordinate)) return;
    picked.push({ f, l });
  }, { hitTolerance: 5 });
  // 塗り無しポリゴン内部・反転マスクの穴など、レンダリング hit-test に乗らない
  // クリックをソース地物の包含判定で拾う
  {
    const have = new Set(picked.map(p => p.f));
    const resNow = map.getView().getResolution() ?? 0;
    for (const en of layerEntries) {
      if (en.item?.visible === false || en.layer?.getVisible?.() === false) continue;
      // 縮尺範囲(min/maxResolution)外で非描画のレイヤは拾わない
      if (en.layer && !(resNow > (en.layer.getMinResolution?.() ?? 0)
          && resNow <= (en.layer.getMaxResolution?.() ?? Infinity))) continue;
      const src = en.layer?.getSource?.();
      if (!src?.forEachFeature) continue;
      src.forEachFeature(f => {
        const g = f.getGeometry?.();
        if (!g || !/Polygon/.test(g.getType()) || have.has(f)) return;
        const ext = g.getExtent();
        const c = e.coordinate;
        if (c[0] < ext[0] || c[0] > ext[2] || c[1] < ext[1] || c[1] > ext[3]) return;
        if (olGeomContainsPoint(g, c)) { have.add(f); picked.push({ f, l: en.layer }); }
      });
    }
  }
  // ピックした地物を選択色/反転色でハイライトする(空白クリックでは解除)
  updateLocalSelection(picked.map(({ f, l }) => ({ feature: f, baseCss: olBaseCss(f, l) })));
  const records = picked.map(({ f, l }) => {
    const entry = layerEntries.find(en => en.layer === l);
    const { geometry, ...props } = f.getProperties ? f.getProperties() : {};
    return {
      title: entry ? (entry.item.title || entry.item.url) : null,
      entries: attrEntriesFromProps(props, qmlFieldMetaFor(entry?.item), "wms"),
      layerId: entry ? String(layerEntries.indexOf(entry)) : null,
      feature: f,
      flyable: !!f?.getGeometry?.(),
    };
  });
  // OL の地物にヒットしなければ deck(3dtiles)を pick する
  if (!picked.length && deckInst) {
    try {
      const info = deckInst.pickObject({ x: e.pixel[0], y: e.pixel[1], radius: 5 });
      const props = info?.object?.properties;
      if (props) {
        const def = deckDefs.get(info?.layer?.id);
        records.push({ title: def?.item?.title, entries: attrEntriesFromProps(props, qmlFieldMetaFor(def?.item), "wms") });
        // deck オブジェクトにジオメトリがあれば選択ハイライト対象にする
        if (info.object?.geometry) {
          try {
            const selFeats = toolFmt.readFeatures(
              { type: "FeatureCollection", features: [info.object] },
              { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" });
            updateLocalSelection(selFeats.map(sf => ({ feature: sf, baseCss: null })));
          } catch (_) { /* 無視 */ }
        }
      }
    } catch (_) {}
  }
  // QGIS ライブ連携: 最前面の地物を QGIS 側の選択へ逆通知(#62)
  if (records[0]?.title) {
    try {
      const f = records[0].feature;
      const fid = f?.getId?.() ?? f?.get?.("id");
      const ll = toLonLat(e.coordinate);
      liveNotifySelection({
        layer: records[0].title,
        longitude: ll[0], latitude: ll[1],
        ...(Number.isFinite(Number(fid)) ? { ids: [Number(fid)] } : {}),
      });
    } catch (_) { /* 逆通知失敗は無視 */ }
  }
  window.switchPanelTab?.("attr");
  renderAttrContent(panel.attrContent, records, { onRecordClick: rec => focusFeatureExtent(rec.feature) });
  // WMS GetFeatureInfo: 可視 wms レイヤへクリック点の属性問い合わせを発行し、
  // ベクターのピック結果へ追記して再描画する(応答は非同期・seq で古い結果を破棄)
  const wmsItems = layerEntries.filter(en => en.item?.type === "wms" && en.layer?.getVisible?.() !== false).map(en => en.item);
  if (wmsItems.length) {
    const seq = ++wmsClickSeq;
    const llw = toLonLat(e.coordinate);
    const ext = map.getView().calculateExtent(map.getSize());
    const widthDeg = ext ? Math.abs(toLonLat([ext[2], ext[1]])[0] - toLonLat([ext[0], ext[1]])[0]) : 0;
    const degWin = wmsDegWindow(widthDeg, map.getSize()?.[0] || 1);
    void queryWmsFeatureInfos(wmsItems, llw[0], llw[1], degWin).then(wmsRecs => {
      if (seq !== wmsClickSeq || !wmsRecs.length) return;
      renderAttrContent(panel.attrContent, [...records, ...wmsRecs], { onRecordClick: rec => focusFeatureExtent(rec.feature) });
    });
  }
});

// ui.config.json の UI カスタマイズ(非同期で適用。fetch 待ちの間に
// モジュール評価が完了するため、適用時には全ハンドラが登録済み)
void initUiConfig();

loadProject().catch(err => {
  panel.unsupported.textContent = String(err.message || err);
});

// QGIS Live 操縦パネル(live: 行検出時にパネル先頭へ表示)
mountLivePanel(document.querySelector("#panel"));

// ?follow[=<base>] → geo_webview の /live/state をポーリングして表示を追従
// (shared/live.js の live セッションへ統合)
configureFollow({
  apply: s => {
    const view = map.getView();
    if (typeof s.x3857 === "number" && typeof s.y3857 === "number") view.setCenter([s.x3857, s.y3857]);
    else if (typeof s.lon === "number" && typeof s.lat === "number") view.setCenter(fromLonLat([s.lon, s.lat]));
    if (typeof s.zoom === "number") view.setZoom(s.zoom);
    if (typeof s.rotation === "number") view.setRotation(-s.rotation * Math.PI / 180);
  },
});

// QGIS 側選択 → 地物ハイライト(#62 双方向)
const qgisSelSrc = new VectorSource();
// 選択色は shared/selection.js の共通設定(表示>一般タブ)を全エンジンで共有する
const selStyleFor = color => new Style({
  stroke: new Stroke({ color, width: SEL_LINE_WIDTH }),
  fill: new Fill({ color: cssWithAlpha(color, SEL_FILL_ALPHA) }),
  image: new CircleStyle({ radius: SEL_POINT_RADIUS, fill: new Fill({ color }), stroke: new Stroke({ color: SEL_POINT_OUTLINE, width: 1.5 }) }),
});
const qgisSelLayer = new VectorLayer({ source: qgisSelSrc, style: () => selStyleFor(getSelectionColor()), zIndex: 940 });
map.addLayer(qgisSelLayer);
fixedOverlayLayers.push(qgisSelLayer);

// ---- 地物選択ハイライト(地図上のクリックで選択した地物を強調) ----
// QGIS の「選択地物表示」に相当。QGIS 側選択(qgisSelSrc)とは別ソースで保持し、
// 互いの更新で消し合わない。地物の __selc プロパティに解決済み色を埋める
const localSelSrc = new VectorSource();
const localSelLayer = new VectorLayer({
  source: localSelSrc, zIndex: 941,
  style: f => selStyleFor(f.get(SEL_PROP) || getSelectionColor()),
});
map.addLayer(localSelLayer);
fixedOverlayLayers.push(localSelLayer);
const localSelPicked = []; // {feature: ol.Feature, baseCss} 設定変更時の再描画用
function renderLocalSelection() {
  localSelSrc.clear();
  for (const p of localSelPicked) {
    const c = p.feature.clone();
    // 反転マスク地物は世界矩形ではなく論理ジオメトリでハイライトする
    c.setGeometry(olLogicalGeom(c.getGeometry()));
    c.set(SEL_PROP, resolveSelColor(p.baseCss));
    localSelSrc.addFeature(c);
  }
}
function updateLocalSelection(list) {
  localSelPicked.length = 0;
  for (const p of list || []) {
    if (p?.feature?.clone) localSelPicked.push({ feature: p.feature.clone(), baseCss: p.baseCss || null });
  }
  renderLocalSelection();
}

// オーバーレイ描画・選択保持用に、マスク地物から世界矩形外環を剥がした
// ジオメトリを返す(非マスクは元参照のまま)
function olLogicalGeom(geom) {
  const t = geom?.getType?.();
  if (t === "Polygon") {
    const rings = geom.getCoordinates();
    if (isWorldRing3857(rings[0])) return new Polygon(rings.slice(1));
  } else if (t === "MultiPolygon") {
    const polys = geom.getCoordinates();
    if (polys.length === 1 && isWorldRing3857(polys[0][0])) {
      return new MultiPolygon(polys[0].slice(1).map(r => [r]));
    }
  }
  return geom;
}
// 反転マスク(qml-2d.js の世界矩形外環。4326 では [[-180,-85],...])を 3857 で
// 判定するための概形チェック。外周が世界全域を覆う5点リングのみ該当
const WORLD3857 = 20037508.34;
function isWorldRing3857(ring) {
  if (ring?.length !== 5) return false;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const p of ring) {
    w = Math.min(w, p[0]); e = Math.max(e, p[0]);
    s = Math.min(s, p[1]); n = Math.max(n, p[1]);
  }
  return (e - w) > WORLD3857 * 1.9 && (n - s) > WORLD3857 * 1.9;
}
// クリック座標(3857)が地物の論理ジオメトリに含まれるか。
// マスク地物は世界矩形外環を剥がして判定する
function olGeomContainsPoint(geom, coord) {
  const t = geom?.getType?.();
  if (t === "Polygon") {
    const rings = geom.getCoordinates();
    if (isWorldRing3857(rings[0])) {
      const rest = rings.slice(1);
      return rest.length ? new Polygon(rest).intersectsCoordinate(coord) : false;
    }
    return geom.intersectsCoordinate(coord);
  }
  if (t === "MultiPolygon") {
    const polys = geom.getCoordinates();
    if (polys.length === 1 && isWorldRing3857(polys[0][0])) {
      // 平坦化済みで穴は失われる。全リングを独立外環として近似判定する
      return polys[0].slice(1).some(r => new Polygon([r]).intersectsCoordinate(coord));
    }
    return geom.intersectsCoordinate(coord);
  }
  return false;
}
// 反転モード用にレイヤーのスタイル関数から塗り/線色を取り出す
// (取れなければ null → 指定色フォールバック)
function olBaseCss(f, l) {
  try {
    const sf = typeof l?.getStyleFunction === "function" ? l.getStyleFunction() : null;
    if (!sf) return null;
    const st = sf(f, map.getView().getResolution());
    const s = Array.isArray(st) ? st[0] : st;
    return normHex(s?.getFill?.()?.getColor?.())
      || normHex(s?.getImage?.()?.getFill?.()?.getColor?.())
      || normHex(s?.getStroke?.()?.getColor?.());
  } catch (_) { return null; }
}
function qgisSelFeatureId(f) {
  return f?.id ?? f?.properties?.id ?? f?.properties?.fid ?? f?.properties?.FID;
}
function applyQgisSelection(sel) {
  try {
    qgisSelSrc.clear();
    const specs = Array.isArray(sel?.layers) ? sel.layers
      : (sel?.layer || Array.isArray(sel?.ids) ? [sel] : []);
    const features = [...(Array.isArray(sel?.features) ? sel.features : [])];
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
    if (features.length) {
      qgisSelSrc.addFeatures(toolFmt.readFeatures(
        { type: "FeatureCollection", features },
        { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" }));
    }
  } catch (_) { /* ハイライト失敗は無視 */ }
}

// ベースマップコントロールの最小化トグル
document.querySelector("#basemap-toggle").addEventListener("click", e => {
  const ctl = document.querySelector("#basemap-ctl");
  const collapsed = ctl.classList.toggle("collapsed");
  e.currentTarget.textContent = collapsed ? "+" : "−";
  e.currentTarget.setAttribute("aria-label", collapsed ? "展開" : "最小化");
});

// ナビゲーションツールバー（Cesium 版 .navigation-toolbar と同等:
// 方位コンパス＋北リセット・全体表示・最小化トグル）
{
  const view = map.getView();
  const compass = document.querySelector("#nav-compass");
  const rotInput = document.querySelector("#display-rotation");
  // 回転角 → コンパス針と設定タブの回転入力へ反映（view rotation は
  // heading の符号反転。コンパス針は heading ベースで CSS 回転させる）
  view.on("change:rotation", () => {
    const deg = view.getRotation() * 180 / Math.PI;
    if (compass) compass.style.transform = `rotateZ(${deg}deg)`;
    if (rotInput && document.activeElement !== rotInput) rotInput.value = String(Math.round(-deg));
  });
  compass?.addEventListener("click", () => {
    view.animate({ rotation: 0, duration: 300 });
    if (rotInput) rotInput.value = "0";
  });
  document.querySelector("#nav-home")?.addEventListener("click", () => {
    // データ範囲が取れない場合は初期ビュー（東京駅付近）へ戻す
    if (!fitDataExtent({ padding: [40, 40, 40, 40], duration: 600 })) {
      view.animate({ center: fromLonLat([139.767, 35.681]), zoom: 10, rotation: 0, duration: 600 });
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
// distance は実ビューポート高 + 垂直FOV60° 換算のカメラ距離。
// heading は view rotation の符号反転（getViewState と同規則）、
// OpenLayers は傾斜を持たないため tilt は 0 固定
function openGoogleEarth() {
  try {
    const view = map.getView();
    const [lon, lat] = toLonLat(view.getCenter() || [0, 0]);
    const vh = (map.getSize() || [0, 0])[1];
    const distance = Math.max(50, zoomToCamHeightView(lat, view.getZoom() ?? 10, vh));
    const heading = ((-view.getRotation() * 180 / Math.PI) % 360 + 360) % 360;
    const url = `https://earth.google.com/web/@${lat.toFixed(6)},${lon.toFixed(6)},0a,${distance.toFixed(2)}d,35y,${heading.toFixed(1)}h,0t,0r`;
    window.open(url, "_blank", "noopener");
  } catch (e) { console.error("Google Earth 連携エラー:", e); }
}
document.querySelector("#basemap-globe").addEventListener("click", openGoogleEarth);

// 表示タブ: ベースマップ透過度・回転・レイヤー透過度・スケールバー・座標・ポップアップ
{
  const opacity = document.querySelector("#display-opacity");
  const rotation = document.querySelector("#display-rotation");
  const north = document.querySelector("#display-north");
  opacity?.addEventListener("input", () => {
    map.getLayers().forEach(l => { if (l.getZIndex?.() === 0) l.setOpacity(Number(opacity.value)); });
  });
  rotation?.addEventListener("change", () => {
    map.getView().setRotation(-Number(rotation.value || 0) * Math.PI / 180);
  });
  north?.addEventListener("change", () => {
    if (north.checked) { rotation.value = "0"; map.getView().animate({ rotation: 0, duration: 300 }); }
  });

  const layerOpacity = document.querySelector("#display-layer-opacity");
  layerOpacity?.addEventListener("input", () => {
    const v = Number(layerOpacity.value);
    for (const e of layerEntries) e.layer?.setOpacity?.((e.opa ?? 1) * v);
  });

  const scaleCtl = new ScaleLine({ units: "metric", className: "ol-scale-line kasc-scale", minWidth: 384 });
  // 全長は4分割各区間が偶数になる 1,2,5系の値のみ (200,1000,2000,5000,…)。
  // 内蔵の LEADING_DIGITS=[1,2,5] は差し替えられないため updateElement_ を
  // メートル法専用に置き換える (updateElement_ 内で getPointResolution を使う)
  const SCALE_DPI = 25.4 / 0.28;
  scaleCtl.updateElement_ = function () {
    const element = this.element;
    const hide = () => { if (element) element.style.display = "none"; this.renderedVisible_ = false; };
    const viewState = this.viewState_;
    if (!viewState) { if (this.renderedVisible_) hide(); return; }
    const mpp = getPointResolution(viewState.projection, viewState.resolution, viewState.center, "m");
    if (!Number.isFinite(mpp) || mpp <= 0) { hide(); return; }
    const minWidth = (this.minWidth_ * (this.dpi_ || SCALE_DPI)) / SCALE_DPI;
    const total = scaleNiceCeil(minWidth * mpp);
    const width = Math.round(total / mpp);
    const html = total >= 1000 ? `${total / 1000} km` : `${total} m`;
    if (this.renderedHTML_ !== html) { this.innerElement_.innerHTML = html; this.renderedHTML_ = html; }
    if (this.renderedWidth_ !== width) { this.innerElement_.style.width = width + "px"; this.renderedWidth_ = width; }
    if (!this.renderedVisible_) { if (element) element.style.display = ""; this.renderedVisible_ = true; }
  };
  const coordsCtl = new MousePosition({ className: "ol-mouse-position map-coords", coordinateFormat: c => formatLatLng(c[1], c[0]), projection: "EPSG:4326" });
  map.addControl(scaleCtl);
  map.addControl(coordsCtl);
  document.querySelector("#display-scalebar")?.addEventListener("change", e => {
    if (e.target.checked) map.addControl(scaleCtl);
    else map.removeControl(scaleCtl);
  });
  installLocalCrsUI({
    anchor: document.querySelector("#coords-datum"),
    pickLatLng: cb => map.once("click", e => {
      const ll = toLonLat(e.coordinate);
      cb({ lat: ll[1], lon: ll[0] });
    }),
  });
  document.querySelector("#display-coords")?.addEventListener("change", e => {
    if (e.target.checked) map.addControl(coordsCtl);
    else map.removeControl(coordsCtl);
  });

  // 一般設定を既定値へ戻す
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
      if (e.layer && !e.layer._isDeck) map.removeLayer(e.layer);
      e.layer = null;
      if (item.visible !== false && !e.unsupported) {
        const layer = await buildLayer(item, lastBaseUrl, item._preloaded);
        e.layer = layer;
        if (!layer._isDeck) insertEntryLayer(e, layerEntries.indexOf(e));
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

// ---- ポータル(portal:/html:/view:/link: 行で構成する開始画面) ----
// UI 構築は shared/portal.js へ共通化。ここでは宣言の収集・状態getterと
// view: の地図状態適用(applyKascView/clearKascView)を担当する

// canvas_data/ 等の相対参照を現在プロジェクト基準の絶対 URL へ解決する
const resolveProjectUrl = url => resolveKascUrl(url, lastBaseUrl);

// doc.htmlSections の spec は「html:」以降の行全体(タイトル込み)。
// Cesium 版と同じく「2フィールド以上なら先頭=タイトル、残り=本文」へ正規化する
function htmlSectionsFromDoc(doc) {
  return (doc?.htmlSections || []).map(sec => {
    const parts = String(sec?.spec ?? "").split("|").map(p => p.trim());
    return {
      title: parts.length > 1 ? (parts[0] || "") : "",
      spec: parts.slice(1).join("|") || parts[0],
      line: sec?.line ?? null,
    };
  });
}

// view:/link: カードを .kasc 上の宣言順で混在させる。
// インスペクタテキストの行を走査し、doc.views/doc.links を順に消費する
function portalCardsFromDoc(text, doc) {
  const views = [...(doc?.views || [])], links = [...(doc?.links || [])];
  const cards = [];
  let vi = 0, li = 0;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    const sep = line.indexOf(":");
    if (sep < 0) continue;
    const type = line.slice(0, sep).trim().toLowerCase();
    if (type === "view" && vi < views.length) cards.push({ kind: "view", entry: views[vi++] });
    else if (type === "link" && li < links.length) cards.push({ kind: "link", entry: links[li++] });
  }
  // 行スキャンで拾えなかった残り(実質発生しない)を末尾へ
  for (; vi < views.length; vi++) cards.push({ kind: "view", entry: views[vi] });
  for (; li < links.length; li++) cards.push({ kind: "link", entry: links[li] });
  return cards;
}

// レイヤーに対応するビュー側指定(styles/wheres マップ。フルパス→葉名の順で照合)
function viewSpecFor(view, mapName, item) {
  const map = view?.[mapName] || {};
  const key = normKascTitle(item.title || "");
  return map[key] ?? map[key.split("/").pop()];
}

// ビューのメンバレイヤーか( `*` は全レイヤー)。where/style 適用対象の判定に使う
function viewHasLayer(view, item, show) {
  if (show == null) return true;
  return kascTitleInTheme(item.title, show);
}

// ビュー適用前の状態を記録する。ビュー解除でこの状態へ戻す
function captureViewSnapshot() {
  const items = new Map();
  for (const e of layerEntries) {
    items.set(e, { visible: e.item.visible, where: e.item.opts?.where });
  }
  const view = map.getView();
  return {
    items,
    camera: { center: view.getCenter(), zoom: view.getZoom(), rotation: view.getRotation() },
    basemapIndex: Number(panel.basemapSelect?.value ?? 0) || 0,
    mapBackground: document.querySelector("#map")?.style.background || "",
  };
}

// レイヤ行の on/off と where= をインスペクタテキストへ同期する。
// item.line は現在の行内容として保持し、書き換えごとに更新する
// (Cesium 版の sourceLine 同期と同じ規則。sql: 行は where= を書かない)
function syncViewInspectorLines(show) {
  const lines = inspectorInput.value.split(/\r?\n/);
  const normTitle = line => {
    const t = String(line || "").trim();
    const sep = t.indexOf(":");
    if (sep < 0) return null;
    const type = t.slice(0, sep).trim().toLowerCase();
    if (NON_LAYER_TYPES.has(type)) return null;
    return normKascTitle((t.slice(sep + 1).split("|")[0] || "").trim());
  };
  for (const e of layerEntries) {
    const item = e.item;
    if (!item.line) continue;
    let idx = lines.findIndex(l => l.trim() === item.line.trim());
    // item.line がテーマ適用や手編集で陳腐化している場合は type+title で再照合する
    if (idx < 0) {
      const want = normKascTitle(item.title || "");
      idx = want ? lines.findIndex(l => normTitle(l) === want) : -1;
    }
    // 見つかった現在行を基に書き換える(陳腐化した item.line の上書きを防ぐ)
    const base = idx >= 0 ? lines[idx].trim() : item.line;
    let newLine = rewriteKascLineVisibility(base, show);
    if (VECTOR_TYPES.has(item.type) && item.type !== "sql" && item.type !== "ogrsql") {
      newLine = rewriteKascLineOpt(newLine, "where", item.opts?.where ?? null);
    }
    if (idx >= 0) lines[idx] = newLine;
    item.line = newLine;
  }
  inspectorInput.value = lines.join("\n");
}

// view: 行の base= 指定をベースマップ選択へ反映する。
// タイトル(フルパス/葉名)・ID で照合し、none=全ベースマップ非表示、
// transparent=地表透明(#map 背景透過)に対応
function applyViewBasemap(nameRaw) {
  const name = String(nameRaw || "").trim();
  if (!name) return;
  if (/^(none|off|なし|ベースマップなし|transparent|hide|透明)$/i.test(name)) {
    const transparent = /^(transparent|hide|透明)$/i.test(name);
    currentBaseEntries.forEach(e => e.layer?.setVisible?.(false));
    if (transparent) {
      const mapEl = document.querySelector("#map");
      if (mapEl) mapEl.style.background = "transparent";
    }
    if (panel.basemapSelect) {
      panel.basemapSelect.value = transparent ? "-2" : "-1";
      syncBasemapList(panel.basemapSelect);
    }
  } else {
    const idx = currentBaseEntries.findIndex(e =>
      e.item.title === name || e.item.id === name || splitKascTitle(e.item.title).title === name);
    if (idx < 0) {
      console.warn("view: base= のベースマップが見つかりません", name);
      return;
    }
    currentBaseEntries.forEach((e, i) => e.layer?.setVisible?.(i === idx));
    if (panel.basemapSelect) {
      panel.basemapSelect.value = idx;
      syncBasemapList(panel.basemapSelect);
    }
  }
  syncDeckLayers(); // ベースマップのドレープコピーを選択中タイルへ差替える
  updateMapAttribution();
}

// ビュー適用: 表示+フィルタを反映し、スタイル差替・背景・カメラを後続適用する。
// 初回適用時はスナップショットを取る(Cesium 版 applyKascView 相当)
async function applyKascView(view) {
  if (!view) return;
  if (!viewSnapshot) viewSnapshot = captureViewSnapshot();
  activeViewName = view.name || null;
  const show = themeShowSet(view);
  const all = show == null;
  const targets = layerEntries.filter(e => e.item.line); // .kasc 行由来のレイヤーのみ
  for (const e of targets) {
    const item = e.item;
    item.visible = all || kascTitleInTheme(item.title, show);
    // ビューのメンバレイヤーは ;where= がなくてもフィルタ解除まで含めて
    // ビュー指定を正とする(スナップショットで解除時に復元される)。
    // ビュー外のレイヤーのフィルタは触らない
    if (VECTOR_TYPES.has(item.type) && viewHasLayer(view, item, show)) {
      const where = viewSpecFor(view, "wheres", item);
      if (item.type === "sql" || item.type === "ogrsql") {
        if (where) console.warn(`view:${view.name}: sql: レイヤーへの ;where= は未対応です`, item.title);
      } else {
        item.opts ||= {};
        item.opts.where = where || undefined;
        item._whereExpr = undefined; // 述語キャッシュを無効化
      }
    }
    applyEntryVisibility(e);
    maybeLoadEntry(e);
  }
  // フィルタ反映: クエリ系は where= で再読込、全件読込系は保持済み
  // _geojson のクライアント評価で描画ソースを再充填する(再取得なし)
  const jobs = [];
  for (const e of targets) {
    const item = e.item;
    if (!VECTOR_TYPES.has(item.type) || e.unsupported || e.deferred || !e.layer) continue;
    if (QUERY_TYPES.has(item.type) || item._viewportQuery) {
      jobs.push(reloadEntryData(e).catch(err => console.warn("ビューのフィルタ再読込失敗:", item.title, err)));
    } else {
      refillEntrySource(e);
    }
  }
  await Promise.allSettled(jobs);
  renderLayerRows(layerEntries, currentUnsupported);
  syncViewInspectorLines(show);
  // ;style= 指定レイヤーの .qml 差替(テーマと同じ機構)
  void applyKascThemeStyles({ styles: view.styles });
  // base= 背景地図切替
  if (view.base) applyViewBasemap(view.base);
  // cam= 指定カメラプリセットへ移動
  if (view.cam) {
    const preset = currentCams.find(c => c.name === view.cam || c.title === view.cam);
    if (preset) applyCamPreset(preset);
    else console.warn(`view:${view.name}: cam= のカメラプリセットが見つかりません`, view.cam);
  }
  updateMapAttribution();
  // QGIS ライブ連携: ビュー適用を QGIS プロジェクトへ書き戻す
  liveWritebackEntries(layerEntries, { theme: view?.name });
  updatePortalButton();
}

// ビュー解除: 適用前スナップショットへ復元する
async function clearKascView() {
  const snap = viewSnapshot;
  activeViewName = null;
  viewSnapshot = null;
  if (!snap) { updatePortalButton(); return; }
  const targets = layerEntries.filter(e => e.item.line);
  for (const e of targets) {
    const s = snap.items.get(e);
    if (!s) continue;
    e.item.visible = s.visible;
    if (VECTOR_TYPES.has(e.item.type) && e.item.type !== "sql" && e.item.type !== "ogrsql") {
      e.item.opts ||= {};
      e.item.opts.where = s.where;
      e.item._whereExpr = undefined;
    }
    applyEntryVisibility(e);
    maybeLoadEntry(e);
  }
  const jobs = [];
  for (const e of targets) {
    const item = e.item;
    if (!VECTOR_TYPES.has(item.type) || e.unsupported || e.deferred || !e.layer) continue;
    if (QUERY_TYPES.has(item.type) || item._viewportQuery) {
      jobs.push(reloadEntryData(e).catch(err => console.warn("ビュー解除の再読込失敗:", item.title, err)));
    } else {
      refillEntrySource(e);
    }
  }
  await Promise.allSettled(jobs);
  // 表示状態を行へ戻す。復元後の可視レイヤータイトルをセットにして
  // rewriteKascLineVisibility で on/off を書き戻す
  const showSet = new Set();
  for (const e of targets) if (e.item.visible) {
    const n = normKascTitle(e.item.title || "");
    if (n) { showSet.add(n); showSet.add(n.split("/").pop()); }
  }
  syncViewInspectorLines(showSet);
  renderLayerRows(layerEntries, currentUnsupported);
  // テーマ差替スタイルを元の style= 指定へ戻す
  void applyKascThemeStyles({ styles: {} });
  // ベースマップとカメラを復元する
  currentBaseEntries.forEach((e, i) => e.layer?.setVisible?.(i === snap.basemapIndex));
  if (panel.basemapSelect && currentBaseEntries.length) {
    panel.basemapSelect.value = snap.basemapIndex;
    syncBasemapList(panel.basemapSelect);
  }
  const mapEl = document.querySelector("#map");
  if (mapEl) mapEl.style.background = snap.mapBackground;
  if (snap.camera) {
    const v = map.getView();
    v.setCenter(snap.camera.center);
    v.setZoom(snap.camera.zoom);
    v.setRotation(snap.camera.rotation);
  }
  updateMapAttribution();
  liveWritebackEntries(layerEntries);
  updatePortalButton();
}

// shared/portal.js の遅延インスタンス(状態getter + applyView/clearView を束ねる)
let _kascPortal = null;
function kascPortal() {
  if (!_kascPortal) {
    _kascPortal = createKascPortal({
      t,
      resolveProjectUrl,
      loadInfoContent: (el, spec, _unused, errText) => loadKascInfoContent(el, spec, lastBaseUrl, errText),
      applyView: view => applyKascView(view),
      clearView: () => clearKascView(),
      applyCam: name => {
        const preset = currentCams.find(c => c.name === name || c.title === name);
        if (preset) applyCamPreset(preset);
        else console.warn("data-cam: カメラプリセットが見つかりません", name);
      },
      applyBase: name => applyViewBasemap(name),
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
  engine: "openlayers",
  legendSwatchUrl: qmlLegendSwatchDataUrl,
  getEntries: () => layerEntries,
  getBaseEntries: () => currentBaseEntries,
  getProjectId: () => currentProjectId,
  getBaseUrl: () => lastBaseUrl,
  loadProject,
  applyInspectorText,
  liveSync: async args => liveUpdate(args),
  getInspectorText: () => inspectorInput.value,
  setInspectorText: v => { inspectorInput.value = v; },
  applyEntryVisibility, focusEntry, maybeLoadEntry,
  applyLegendFilter: entry => { entry.layer?.changed?.(); },
  rerenderLayers: () => renderLayerRows(layerEntries, currentUnsupported),
  // setLayerOrder の実描画反映: 同一 zIndex 内は挿入順が描画順のため、
  // エントリ層を一度除去して新しい順で insertEntryLayer に通し直す
  applyEntryOrder: () => {
    const layers = map.getLayers();
    for (const e of layerEntries) {
      if (e.layer && !e.layer._isDeck) { try { layers.remove(e.layer); } catch (_) {} }
    }
    layerEntries.forEach((e, i) => { if (e.layer && !e.layer._isDeck) insertEntryLayer(e, i); });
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
    // heading 未指定時は rotation を渡さない（undefined は現在角を壊し得るため）
    const opts = {
      center: fromLonLat([Number(v.longitude), Number(v.latitude)]),
      zoom: Number.isFinite(v.zoom) ? v.zoom : heightToViewZoom(v.latitude, v.height, mapCanvasH()),
      duration: 600,
    };
    if (Number.isFinite(v.heading)) opts.rotation = -v.heading * Math.PI / 180;
    const view = map.getView();
    // instant=フライパス巡回等の高頻度更新。animate の逐次再起動を避け即時配置する
    if (v.instant) {
      view.setCenter(opts.center);
      view.setZoom(opts.zoom);
      if (opts.rotation !== undefined) view.setRotation(opts.rotation);
    } else {
      view.animate(opts);
    }
  },
  getViewInfo: () => {
    const c = toLonLat(map.getView().getCenter() || [0, 0]);
    return { latitude: c[1], longitude: c[0], zoom: map.getView().getZoom(), heading: -map.getView().getRotation() * 180 / Math.PI, pitchDeg: 0 };
  },
  viewToUrl: () => mapViewToUrl(),
  fitBoundsView: (w, s, e, n) => map.getView().fit([...fromLonLat([w, s]), ...fromLonLat([e, n])], { padding: [50, 50, 50, 50], maxZoom: 17 }),
  mountEntry: async (entry, preloaded) => {
    const layer = await buildLayer(entry.item, lastBaseUrl, preloaded || entry.item._preloaded);
    entry.layer = layer;
    if (!layer._isDeck) insertEntryLayer(entry, layerEntries.indexOf(entry));
    applyEntryVisibility(entry);
    updateMapAttribution();
  },
  unmountEntry: entry => {
    if (entry.layer && !entry.layer._isDeck) map.removeLayer(entry.layer);
    updateMapAttribution();
  },
  reloadEntryData,
  // getLayerGeoJson はフルソースを返す設計(属性一覧・検索・フィルタ値列挙の
  // 元データ)。item._geojson はロード時の全件を常に保持するのでそれを優先し、
  // 無い場合のみ OL ソースから読み戻す(ソースは where= 適用後の表示分のみ
  // 保持することがあり、1=0 適用中は空になって値列挙ができなかった)
  getEntryGeoJson: entry => {
    if (entry.item._geojsonViewportSource) return entry.item._geojsonViewportSource;
    if (entry.item._geojson) return entry.item._geojson;
    const src = entry.layer?.getSource?.();
    if (!src?.getFeatures) return null;
    return new GeoJSON().writeFeaturesObject(src.getFeatures(), { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" });
  },
  // where=/表示限定 適用後の表示中地物(getLayerFilteredGeoJson フック)
  getEntryFilteredGeoJson: entry => clientWhereGeojson(entry.item, entry.item._geojson || null),
  geoTools: () => geoTools,
  setBaseEntryVisible: (entry, on) => { entry.layer?.setVisible?.(on); updateMapAttribution(); },
  getFlyPaths: kascFlyPaths.getFlyPaths,
  persistFlyPath: kascFlyPaths.persistFlyPath,
  syncFlyPathLine: kascFlyPaths.syncFlyPathLine,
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
mountEngineSwitcher(document.querySelector("#engines"), "openlayers");
// カレント状態ファイル(Cesium規約)へ現在値を反映する(変化イベント駆動)
bindSessionState("openlayers");
void initAiChat({ engine: "openlayers", manageBackend: true });
// ポータルの 🏠/閉じる/Esc/ビュー解除 配線と、言語切替時の再描画
kascPortal().bindEvents();
window.addEventListener("kasugai:language-changed", () => kascPortal().update());

// 印刷: rendercomplete 後に .ol-layer canvas を表示位置で合成
initPrint({
  button: document.querySelector("#print-open"),
  captureMap: async () => {
    const c = await new Promise(res => {
      map.once("rendercomplete", () => res(compositeCanvases(map.getTargetElement())));
      map.renderSync();
    });
    return c ? c.toDataURL("image/png") : null;
  },
  getScaleDenominator: () => {
    const v = map.getView();
    const res = getPointResolution(v.getProjection(), v.getResolution(), v.getCenter(), "m");
    return res > 0 ? res / 0.00028 : null;
  },
  getNorthAngleDeg: () => map.getView().getRotation() * 180 / Math.PI,
  // 印刷範囲プレビュー用アダプタ
  mapEl: () => map.getTargetElement(),
  getCenterLonLat: () => { const c = toLonLat(map.getView().getCenter()); return { lon: c[0], lat: c[1] }; },
  panByPx: (dx, dy) => {
    const v = map.getView(), c = v.getCenter(), r = v.getResolution();
    const rot = v.getRotation(), cos = Math.cos(rot), sin = Math.sin(rot);
    const rx = dx * cos - dy * sin, ry = dx * sin + dy * cos;
    v.setCenter([c[0] + rx * r, c[1] - ry * r]);
  },
  zoomToDenom: (d) => {
    const v = map.getView(), lat = toLonLat(v.getCenter())[1];
    v.setResolution((d * 0.00028) / Math.cos(lat * Math.PI / 180));
  },
  fitExtent: async (w, s, e, n) => {
    const mx = (lon) => lon * 20037508.34 / 180;
    const my = (lat) => Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    map.getView().fit([mx(w), my(s), mx(e), my(n)]);
  },
});

// ---- ナビゲーション共通ツール（shared/nav-tools.js）----
import("https://cdn.jsdelivr.net/npm/ol@10.11.0/Overlay.js").then(() => {});
initNavTools({
  el: document.getElementById("map"),
  getView: () => { const c = toLonLat(map.getView().getCenter()); return { lat: c[1], lng: c[0], zoom: map.getView().getZoom(), rotation: map.getView().getRotation() }; },
  setView: v => { map.getView().setCenter(fromLonLat([v.lng, v.lat])); map.getView().setZoom(v.zoom); map.getView().setRotation(v.rotation || 0); },
  viewsEqual: (x, y) => x && y && Math.abs(x.lat - y.lat) < 1e-7 && Math.abs(x.lng - y.lng) < 1e-7 && Math.abs((x.zoom ?? 0) - (y.zoom ?? 0)) < 0.001 && Math.abs((x.rotation ?? 0) - (y.rotation ?? 0)) < 0.01,
  flyTo: (lat, lng) => map.getView().animate({ center: fromLonLat([lng, lat]), duration: 500 }),
  fitBounds: (w, s, e, n) => map.getView().fit(transformExtent([w, s, e, n], "EPSG:4326", map.getView().getProjection()), { duration: 300 }),
  onMoveStart: cb => map.on("movestart", cb),
  onMoveEnd: cb => map.on("moveend", cb),
  toLatLng: (x, y) => { const c = map.getCoordinateFromPixel([x, y]); if (!c) return null; const ll = toLonLat(c); return { lat: ll[1], lng: ll[0] }; },
  setMarker: ll => {
    if (initNavTools._ov) { map.removeOverlay(initNavTools._ov); initNavTools._ov = null; }
    if (ll) {
      const el = document.createElement("div");
      el.textContent = "📍"; el.style.cssText = "font-size:22px;pointer-events:none;text-shadow:0 0 3px #fff;";
      import("https://cdn.jsdelivr.net/npm/ol@10.11.0/Overlay.js").then(m => {
        initNavTools._ov = new m.default({ element: el, position: fromLonLat([ll.lng, ll.lat]), positioning: "bottom-center", stopEvent: false });
        map.addOverlay(initNavTools._ov);
      });
    }
  },
  capturePng: () => new Promise(res => {
    map.once("rendercomplete", () => { const c = compositeCanvases(map.getViewport()); c ? c.toBlob(res, "image/png") : res(null); });
    map.renderSync();
  }),
});

// ---- 座標ピン（shared/coord-pins.js の共有 GeoJSON を一般レイヤーとして描画）----
// layerEntries に正規エントリを持つため、レイヤ一覧・属性表示(クリック)・
// 属性検索・属性一覧ウィジェットが通常レイヤーと同じ経路で使える
let pinEntry = null;
const pinSource = new VectorSource();
const pinLayer = new VectorLayer({
  source: pinSource,
  style: f => new Style({
    image: new CircleStyle({
      radius: 7,
      fill: new Fill({ color: f.get("marker-color") || "#e33d3d" }),
      stroke: new Stroke({ color: "#fff", width: 2 }),
    }),
  }),
});
const pinLayerOnMap = () => map.getLayers().getArray().includes(pinLayer);
function syncCoordPinLayer(fc) {
  // プロジェクト再描画(map.getLayers().clear)で消えた分を含め、ストアの状態へ収束させる
  if (pinEntry && !layerEntries.includes(pinEntry)) {
    pinEntry = null;
    if (pinLayerOnMap()) map.removeLayer(pinLayer);
  }
  if (!fc.features.length) {
    if (pinEntry) {
      const i = layerEntries.indexOf(pinEntry);
      if (i >= 0) layerEntries.splice(i, 1);
      pinEntry = null;
      renderLayerRows(layerEntries, currentUnsupported);
    }
    if (pinLayerOnMap()) map.removeLayer(pinLayer);
    pinSource.clear();
    return;
  }
  if (!pinEntry) {
    pinEntry = { item: { title: "座標ピン", type: "geojson", visible: true }, layer: pinLayer, pending: false, opa: 1 };
    layerEntries.unshift(pinEntry);
    renderLayerRows(layerEntries, currentUnsupported);
  }
  pinEntry.item._geojson = fc;
  const env = geojsonExtent(fc);
  if (env) { pinEntry.item._env = env; pinLayer.set("kascEnv", env); }
  pinSource.clear();
  pinSource.addFeatures(new GeoJSON().readFeatures(fc, { featureProjection: "EPSG:3857", dataProjection: "EPSG:4326" }));
  if (!pinLayerOnMap()) insertEntryLayer(pinEntry, layerEntries.indexOf(pinEntry));
}
coordPins.setRenderer(syncCoordPinLayer);
