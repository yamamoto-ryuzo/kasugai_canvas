import * as THREE from "three";
import { initI18n, t, applyI18n, setLanguage, getLanguage, SUPPORTED_LANGUAGES, LANGUAGE_NAMES } from "../shared/i18n.js";
import { registerUrlCredentials } from "../shared/remote-auth.js";
import {
  initMcp, listMcpServers, upsertMcpServer, removeMcpServer,
  connectMcpServer, disconnectMcpServer, connectEnabledMcpServers,
  mcpRuntime, mcpDeclarations, callMcpTool,
} from "../shared/mcp.js";
import {
  initBoxAuth, handleBoxRedirect,
} from "../shared/box.js";
import {
  initAiChat, executeChatTool, showReportModal,
  listUiControls as sharedListUiControls, controlUi as sharedControlUi,
  updateChatPanelVisibility, updateBridgeProviderOptions, resyncProviderSelect,
  startRemoteCommandLoop, autoConnectQgis, isFetchProxyTarget, refreshCliSetupStates,
  mcpBrowserBridgeEnabled, startMcpBrowserBridge,
} from "../shared/ai-chat.js";
import {
  detectBackend, backendUrl, isBackendAlive, getBackendCapabilities, hasBackendFeature, backendBaseUrl,
  localNetworkPermission, localFileApiUrl, parseLocalFileReference, markBackendUnreachable, fetchProxyTemplateUrl,
} from "../shared/backend.js";
import { buildViewUrl } from "../shared/kasc.js";
import { fetchWmsCapabilities } from "../shared/wms-capabilities.js";
import { loadQmlStyle, compileQmlStyle, setLayerVisibilityResolver, setExprFeatureResolver, setMapScaleGetter, setQgisProjectVariables, markerLayersToCanvas, fillPartsToTile, rgbaToCss, evalMapTipTemplate } from "../shared/qml-style.js";
import { applyQmlStyleToDataSource, applyQmlStyleToPrimitive, buildLineDecorForGeojson, declutterAllLabels, installLabelDeclutter, installMapUnitScaler } from "./qml-render.js";
import { wkbToGeoJsonGeometry, sanitizeVectorPropertyValue, quoteSqlIdent, quoteSqlLiteral } from "../shared/vector-decode.js";
import { loadVectorItem, normalizeGeoJsonToFeatureCollection, applyJsonFgSemantics, reprojectJsonFg, summarizeFlatGeobufHeader, summarizeGeoParquetHeader, readFlatGeobufMeta, probeQmlSidecar } from "../shared/vector-load.js";
import { diagnoseHubLayerError } from "../shared/hub-diag.js";
import { createMinimap } from "../shared/minimap.js";
import { mountSunControls } from "../shared/sun-time.js";
import { scaleNiceCeil } from "../shared/scale-nice.js";
import { initGeoTools } from "./geo-tools.js";
import { buildWmsTileTemplate, wmsLegendEntries, buildWmtsTileTemplate, rewriteKascLineVisibility, rewriteKascLineOpt, themeShowSet, kascTitleInTheme, normKascTitle, fillThemeSelect, resolveKascUrl, resolveExternalLocalFileUrl, registerExternalProjectEntries, readKascSource, loadKascBookmarks, parseQgisBookmarksXml, qgisBookmarkToCam, downloadQgisBookmarksXml, downloadKascCamLines, parseKasc, zoomToCamHeightView, camToZoomView, appendGroupedTitleOptions, syncBasemapList, fetchKascProjectTitle, projectsBaseUrl, projectsManifestUrl, hostedProjectsBaseUrl, applyPanelTitle, loadKascInfoContent, clearKascInfoContent, parseDefaultStyleSpec as parseKascDefaultStyleSpec, rememberedKascUrl, parseKascViewValue, parseKascPortalValue, parseKascLinkValue, parseKascProjectValue, parseKascNewsValue, splitKascTail, geojsonExtent, parseUrlDeepLink, setAllLayerGroupsExpanded } from "../shared/kasc.js";
import { compileWhereExpression, filterGeoJsonByWhere } from "../shared/where-eval.js";
import { executeOgrSelect } from "../shared/ogr-sql.js";
import { createKascPortal } from "../shared/portal.js";
import { syncLizmapBasemapButton } from "../shared/lizmap-link.js";
import { createKascDashboard, featureCentroid } from "../shared/dashboard.js";
import { parseKascDashValue, parseKascFormValue, parseKascStatValue, parseKascSearchValue, featurePopupMeta, togeojsonIconSpec, parseKascPluginSpec } from "../shared/kasc.js";
import { createMvtImageryProvider, stripPmtilesScheme } from "../shared/mvt.js";
import { configureLive, configureFollow, liveUpdate, liveNotifyCamera, liveNotifySelection, liveStatus, liveWritebackEntries, liveSendFeatures, liveQueryFeatures, liveSetFollow, liveIsFollowing, liveRefreshFollow, camFromGroundTargetLive } from "../shared/live.js";
import { mountLivePanel, syncLivePanel } from "../shared/live-panel.js";
import { mountEngineSwitcher } from "../shared/engine-switch.js";
import { installLizmapSettingsTab } from "../shared/lizmap-ui.js";
import { matchSessionState, bindSessionState, applySessionState, sessionInspectorFor, markSessionKascBase } from "../shared/session-state.js";
import { initToolsDockUX } from "../shared/tools-dock-ux.js";
import { initPrint } from "../shared/print.js";
import { formatLatLng, parseCoordinateQuery } from "../shared/coords-format.js";
import { installLocalCrsUI } from "../shared/coords-local.js";
import { computeGroupStats } from "../shared/attr-stats.js";
import { rowsToXlsx, geometryToWKT } from "../shared/export-formats.js";
import { matchAttrCellFilter, attrEntriesFromProps } from "../shared/attr-widget.js";
import { loadScriptOnce } from "../shared/lazy-lib.js";
import { initUiConfig } from "../shared/ui-config.js";
import { isGeoTiffType, resolveGeoTiffItem, buildGeoTiffOverlayDataSource, createGeoTiffImageryProvider } from "./geotiff-layer.js";
import { createPanelHost, attachPanelApi } from "../shared/plugin-panels.js";
import { pluginStore } from "../shared/plugin-storage.js";
import { renderLayerView, bindLayerView } from "../shared/layer-view.js";

import { createReportTool } from "../shared/report.js";
import { installViewHistory } from "../shared/nav-tools.js";
import { coordPins as coordPinStore } from "../shared/coord-pins.js";
import { renderLayerLegendPicker } from "../shared/legend-tab.js";
import {
  SEL_FILL_ALPHA, SEL_LINE_WIDTH, SEL_POINT_OUTLINE,
  getSelectionColor, resolveSelColor, initSelectionUI,
} from "../shared/selection.js";
import { pointInPolygonCoords } from "../shared/spatial-ops.js";

await initI18n();
applyI18n();
mountEngineSwitcher(document.querySelector("#engines"), "cesium");

const Cesium = window.Cesium;

const urlParams = new URLSearchParams(window.location.search);
// カメラ情報はハッシュ(#latitude=...)に置く。ハッシュはアドレスバーで書き換えても
// ページが再読み込みされないため、前のビューからそのままFLYTOできる(Google Earth と同じ挙動)
const initialCameraSource = window.location.search + window.location.hash;
const DEFAULT_VIEW = { latitude: 35.6852, longitude: 139.7528, height: 2000, pitch: -30, heading: 0 };

const viewer = new Cesium.Viewer("cesium-container", {
  terrainProvider: new Cesium.EllipsoidTerrainProvider(),
  contextOptions: { webgl: { alpha: true } },
  // 「ベースマップ透明」(地表透明+XYZドレープのみ表示)は globe.translucency で
  // baseColor のアルファを効かせる必要があり、その手法は OIT 無効時のみ動作する
  orderIndependentTranslucency: false,
  baseLayerPicker: false,
  geocoder: false,
  homeButton: false,
  sceneModePicker: false,
  navigationHelpButton: false,
  animation: false,
  timeline: false,
  fullscreenButton: false,
  vrButton: false,
  infoBox: false,
  selectionIndicator: false,
});

// HiDPI ネイティブ解像度で描画する。既定(1)だと描画バッファが CSS px サイズに
// なり、ブラウザの引き伸ばしで線・テキスト・タイルがぼやけて淡く見える
// (QGIS はデバイスネイティブ描画)。モニタ間移動で dpr が変わる場合に備え
// resize で追従する。requestRenderMode のため必要時のみの描画でコストは限定される
const applyResolutionScale = () => {
  const scale = Math.max(window.devicePixelRatio || 1, 1);
  if (viewer.resolutionScale !== scale) {
    viewer.resolutionScale = scale;
    viewer.scene.requestRender();
  }
};
applyResolutionScale();
window.addEventListener("resize", applyResolutionScale);

// 表示倍率(シンボル・文字): QGIS はモニタ物理 dpi で mm/pt→px 化するが
// ブラウザは物理 dpi を取得できないため、ユーザー設定の倍率で補正する。
// qml-render.js の線幅・qml-style.js のフォント等から参照される
{
  const scaleInput = () => document.querySelector("#display-size-scale");
  const applyDisplayScale = (v) => {
    const n = Math.min(Math.max(Number(v) || 1.5, 0.5), 3);
    window.__displaySizeScale = n;
    try { localStorage.setItem("kasugai_display_size_scale", String(n)); } catch (_) {}
  };
  let saved = 1.5;
  try { saved = Number(localStorage.getItem("kasugai_display_size_scale")) || 1.5; } catch (_) {}
  window.__displaySizeScale = saved;
  const bindScaleInput = () => {
    const el = scaleInput();
    if (!el) return;
    el.value = String(saved);
    const onScaleInput = () => {
      applyDisplayScale(el.value);
      // 既存シンボルへ再適用するためレイヤーを再構築。
      // requestRenderMode では再構築だけでは描画されないため、
      // 完了後に明示的に描画を要求する(複数回: 非同期ロード対策)
      try {
        if (typeof refreshLayers === "function") {
          Promise.resolve(refreshLayers()).then(() => {
            viewer.scene.requestRender();
            setTimeout(() => viewer.scene.requestRender(), 500);
            setTimeout(() => viewer.scene.requestRender(), 1500);
          });
        }
      } catch (_) {}
    };
    el.addEventListener("change", onScaleInput);
    el.addEventListener("input", onScaleInput);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindScaleInput);
  } else bindScaleInput();
}

// 線・ポリゴンエッジのギザギザ(エイリアシング)を抑えるため MSAA を有効化。
// Cesium のポリライン/ドレープ線はエッジのアンチエイリアスを持たず、
// 特に細い黒線でジャギーが目立つ(QGIS はラスタライザの AA 済み)。
// requestRenderMode で描画は必要時のみのためコスト増は限定される
try {
  if (viewer.scene.msaaSamples !== undefined) viewer.scene.msaaSamples = 4;
} catch (_) {}

viewer.scene.globe.depthTestAgainstTerrain = true;
viewer.scene.globe.enableLighting = false;
viewer.imageryLayers.removeAll();
viewer.camera.percentageChanged = 0.05;

// 静止時の無駄な再描画をやめる。時刻依存の表示は使っていないため時計も止める
// (shouldAnimate が true のままだとシミュレーション時刻の変化で毎フレーム描画される)
viewer.scene.requestRenderMode = true;
viewer.clock.shouldAnimate = false;
// 開発者ツール・E2E検証からの描画状態確認用(kasugaiApiと同じく内部向けの公開面)
window._viewer = viewer;
const requestRender = () => viewer.scene.requestRender();
// 入力操作起因の変更(CallbackProperty・.show・設定変更等)は自動では描画要求されないため、
// 入力イベントを捕捉して次フレームの描画を要求する。
// requestRender はフラグを立てるだけなので、同じタスク内で行われた変更も描画に間に合う
for (const type of ["click", "dblclick", "contextmenu", "wheel", "keydown", "keyup", "input", "change", "drop", "pointerdown", "pointerup", "pointercancel"]) {
  window.addEventListener(type, requestRender, { capture: true, passive: true });
}
// ルート描画プレビュー等のカーソル追従表示用。pointermove は頻度が高いためキャンバスに限定する
viewer.canvas.addEventListener("pointermove", requestRender, { passive: true });

// リロード直後にデフォルトの地球全体ビューが見えるのを防ぐため、
// 前回のカメラ位置（なければURLの座標）へ描画開始前に同期的に即セットする
let lastCameraSearch = null;
try { lastCameraSearch = sessionStorage.getItem("lastCameraSearch"); } catch (e) {}
const lastCamera = lastCameraSearch ? parseUrlCamera(lastCameraSearch) : null;
const hasLastCamera = !!(lastCamera && Number.isFinite(lastCamera.latitude) && Number.isFinite(lastCamera.longitude));

// resolveInitialCamera の await(ipapi 等)が長引くと、その間に API/ユーザーが
// 動かした視点を遅れて解決した初期カメラが上書きしてしまう競合がある。
// 解決待ちの間に外部からの flyTo があれば初期カメラの適用をスキップする
// ※ flyTo は下の startupCamera 適用など let 初期化前にも呼ばれ得るため、
//   この宣言は flyTo の最初の呼び出しより前に置く必要がある
let resolvingInitialCamera = false;
let cameraTouchedWhileResolving = false;
{
  const startupCamera = hasLastCamera ? lastCamera : parseUrlCamera(initialCameraSource);
  if (Number.isFinite(startupCamera.latitude) && Number.isFinite(startupCamera.longitude)) flyTo(startupCamera, 0);
}

const basemaps = [];
let selectedBasemap = null;
// ベースマップ選択「ベースマップ透明」用: true なら地表色と背景を透明にし、XYZタイルのドレープだけを残す。地形プロバイダ(高さ)は維持される
let globeHidden = false;
// テレイン非表示から復帰した時に元へ戻すため、通常時の地表ベース色を保持する。
// 既定は白: ベースマップ透明/なし/半透明時の下敷きを他エンジンと揃えて白にする
// (background: 行で任意色へ変更可)
let globeBaseColor = Cesium.Color.WHITE.clone();
const cameraPresets = [];
const layers = [];
const tileLayers = [];
const layerState = new Map();
let layerOrder = [];
const expandedLayerGroups = new Set();
// group: 行の checked= から復元するグループ中間状態(path|suffix → state)。#63
const groupCheckStates = new Map();
// ?kasc=<url>: 任意URLの .kasc を直接読むモード(サーバレス配信用)。
// canvas_data/ 等の相対参照は .kasc のある URL 基準で解決する。
// ?project= の標準プロジェクトモードと排他で、プロジェクト選択で解除される
let currentKascUrl = (() => {
  const raw = urlParams.get("kasc");
  if (!raw) return null;
  // userinfo(認証情報)は remote-auth へオリジン登録し、
  // 相対参照の解決基準・共有URL再生成に使う URL からは取り除く
  try { return registerUrlCredentials(raw); }
  catch { return null; }
})();
let kascBaseOverride = null;  // ?kasc=<zip URL> 読込時の kasczip:// 基準
const kascBaseUrl = () => kascBaseOverride || (currentKascUrl ? new URL("./", currentKascUrl).href : null);
let currentProjectId = currentKascUrl
  ? (decodeURIComponent(new URL(currentKascUrl).pathname.split("/").pop() || "")
      .replace(/\.kasc$/i, "") || "kasc")
  : (urlParams.get("project") || "default");
// ?lizmap= 起動(?kasc=/?project= なし)では初期プロジェクト(東京デモ)を
// 読み込まない。表示のちらつき防止に加えて読込時間そのものを省き、
// shared/lizmap-ui.js の bootLizmapFromUrl が安定待ちなしで即時適用できる
// ようにするためのフラグ。他エンジンでも同じ条件で立てる
window.__kasugaiLizmapSkipsInitial = !!(urlParams.get("lizmap") && !urlParams.get("kasc") && !urlParams.get("project"));
// ?project= 読込でローカルアプリ側に無く配信元側へフォールバックした場合の
// プロジェクト基準URL。通常は null（projectsBaseUrl(currentProjectId) を使う）
let projectBaseOverride = null;
let yahooAppId = "";
let terrainEnabled = true;
let undergroundTransparency = 0;
let undergroundDiveEnabled = true;
// 既定は白: 地表面同様、背景の既定を他エンジンと揃えて白にする
// (background: 行や scene3d: background= で任意色へ変更可)
let undergroundBackgroundColor = Cesium.Color.WHITE;
let basemapDrape3DTiles = true;
// Google Photorealistic 3D Tiles をドレープ対象に含めるか(既定は含めない。
// ON にすると Google タイルセットの範囲にもドレープカバーを生成する)
let drapeGoogle3dTiles = false;
// ベースマップ→DEM(globe へのベースマップ表示)。OFF で地表はベース色のみになる
let basemapDrapeDem = true;
// 表示>一般タブ: 透過度スライダ(ベースマップ/レイヤー)の係数と現在のベースマップ ImageryLayer
let basemapOpacityFactor = 1;
let layerOpacityFactor = 1;
let basemapImageryLayer = null;
let walkModeActive = false;
let streetViewPickMode = false;
// Street View カバレッジ表示の状態
let svCoverageDataSource = null;
const svCoverageTiles = new Map(); // "x/y" -> Cesium.Entity[]
let svCoverageRefreshToken = 0;
let svCoverageTimer = null;
let svCoverageListener = null;
let svCoverageAutoOn = false; // 地点拾いモードで自動ONにした場合のみ true（手動ONは維持）
let flyHeight = 20;
let flySpeed = 30;
const flyPaths = [];
let flyPath = null;
let flyPathProperties = {};
let flyPathCoords = null;
let flyPathCumulativeDistances = [];
let flyPathDistance = 0;
let flyPathTargetDistance = null;
let flyPathLinePositions = [];
let flyPathEntity = null;
let flyPathRafId = null;
let flyPathActive = false;
let flyPathProgress = 0;
let flyRafId = null;
let flyLastTime = performance.now();
let drawModeActive = false;
// 計測・断面・見通し・グリッドのツール群（setupEvents 内で初期化）
let geoTools = null;
let drawnPoints = [];
let drawnPointHeights = [];
let drawLineEntity = null;
let isDrawing = false;
let lastRightDownTime = 0;
const activeClippingPlanes = { planes: [] };
const uiHooks = {};
const activeDataSources = [];
const vectorDataSources = [];
// 地形プロバイダの再利用キャッシュ(refreshLayers ごとの再生成を防ぐ)
let _terrainProviderCache = { key: null, provider: null };
// ベースマップ/XYZ imagery の構成シグネチャ(refreshLayers ごとの全タイル再構築を防ぐ)
let _lastImageryRebuildKey = null;
// 属性値一覧が未ロードレイヤーを選択された際のオンデマンド読み込み結果。
// 使わないデータを起動時に読まないためのキャッシュで、refreshLayers() で破棄する
const vectorAttrLoadCache = new Map();
// 全件読み込み系ベクターレイヤー(geojson:/geoparquet:/flatgeobuf:)のダウンロード＋
// デコード結果キャッシュ。初回に必要となった時点で読み込み、2回目以降の
// refreshLayers(表示切替等)・属性値一覧はメモリの GeoJSON を再利用する。
// クエリ系(duckdb:/sql:)は条件ごとに結果が変わるため対象外。
// キーは id|url で、applyInspector(プロジェクト/インスペクター変更)時に破棄する
const vectorSourceCache = new Map();
// style= で指定された QGIS レイヤースタイル(.qml)の取得・コンパイル結果キャッシュ。
// URL キーで loadQmlStyle の Promise を保持し、applyInspector で破棄する
const qmlStyleCache = new Map();
// QML 警告は URL 単位で一度だけ出す(item は refresh ごとに作り直されるため
// item 単位で warn すると同じ警告が何度もコンソールに出る)
const qmlStyleWarnedUrls = new Set();
// QML 式の is_layer_visible('名前') を KASUGAI のレイヤー表示状態に解決する。
// QGIS ではレイヤーツリーのチェック状態を参照するため、ここでは item.visible を返す。
// レイヤー名は QGIS 側のレイヤー名(= .kasc のタイトル末端)と照合し、
// 見つからなければ非表示(false)として扱う(QGIS でレイヤー無しと同じ)
setLayerVisibilityResolver(name => {
  const key = String(name || "").trim();
  if (!key) return false;
  const hit = getOrderedLayerItems().find(item => {
    if (item.title === key || item.id === key) return true;
    const path = (item.group ? `${item.group}/${item.title}` : String(item.title || ""));
    return path.split("/").map(seg => seg.trim()).includes(key);
  });
  return hit ? !!hit.visible : false;
});
// QML 式の get_feature/get_feature_by_id を読み込み済みレイヤーの
// GeoJSON(item._geojson / geojsonSource)へ解決する。qml-2d.js の
// installExprFeatureResolver と同規則(他エンジンはそちら経由)
setExprFeatureResolver((layerName, attrName, value) => {
  const key = String(layerName ?? "").trim();
  if (!key) return null;
  const item = getOrderedLayerItems().find(it => {
    if (it.title === key || it.id === key) return true;
    const path = (it.group ? `${it.group}/${it.title}` : String(it.title || ""));
    return path.split("/").map(seg => seg.trim()).includes(key);
  });
  const feats = item?._geojson?.features ?? item?.geojsonSource?.features;
  if (!Array.isArray(feats)) return null;
  if (attrName == null) {
    return feats.find(f => f?.id != null && String(f.id) === String(value))
      ?? feats[Number(value)] ?? null;
  }
  const col = String(attrName);
  return feats.find(f => {
    const v = f?.properties?.[col];
    return v === value || (v != null && value != null && String(v) === String(value));
  }) ?? null;
});
// QML 式変数 @map_scale → 画面中心の地表距離と垂直画角から m/px を出し、
// 0.28mm/px で縮尺分母へ換算する(スケールバーと同じ概算。
// ピック失敗時はカメラ高へフォールバック)
setMapScaleGetter(cesiumMapScaleDenom);
function cesiumMapScaleDenom() {
  try {
    const canvas = viewer.canvas;
    if (!canvas) return null;
    const center = new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
    const ray = viewer.camera.getPickRay(center);
    const ground = ray && (viewer.scene.globe.pick(ray, viewer.scene) || viewer.camera.pickEllipsoid(center));
    const dist = ground
      ? Cesium.Cartesian3.distance(viewer.camera.position, ground)
      : (viewer.camera.positionCartographic?.height || NaN);
    const fovy = viewer.camera.frustum?.fovy ?? Math.PI / 3;
    const mpp = (2 * dist * Math.tan(fovy / 2)) / (canvas.clientHeight || 900);
    return Number.isFinite(mpp) && mpp > 0 ? mpp / 0.00028 : null;
  } catch (_) { return null; }
}
// ベクター検索で未ロードレイヤーが選択された際のオンデマンド読み込み結果。
// vectorSourceCache と同じく applyInspector(プロジェクト/インスペクター変更)で破棄する
const vectorSearchLoadedSources = new Map();
// 検索用オンデマンド読み込みに失敗したレイヤー。選択肢変更のたびに再試行しない
const vectorSearchLoadFailed = new Set();
// searchtab: 行で定義する定型検索タブ(geo_search 相当)。#68
let searchTabs = [];
// inspector の default_style: 行で設定するベクター地物の既定スタイル。
// 地物側の simplestyle(marker-color/stroke/fill 等)や style= の QML がある
// 地物には適用しない(未設定項目だけのフォールバック)。applyInspector で再構築する
const vectorDefaultStyles = { point: null, line: null, polygon: null };
function parseCssColor(raw) {
  try { return Cesium.Color.fromCssColorString(String(raw)) || null; } catch { return null; }
}
// default_style: point|line|polygon | key=value… のパース。
// 文法は shared/kasc.js の parseDefaultStyleSpec が正本(全エンジン共通)。
// ここでは解決済みの色文字列を Cesium.Color へ変換するだけ。種別が解釈できない行は null
function parseDefaultStyleSpec(parts) {
  const spec = parseKascDefaultStyleSpec(parts);
  if (!spec) return null;
  const values = {};
  for (const [k, v] of Object.entries(spec.values)) {
    if (k === "color" || k === "stroke") { const c = parseCssColor(v); if (c) values[k] = c; }
    else if (k === "fill") { const c = parseCssColor(v); if (c) { values.fill = c; values.fillHasAlpha = c.alpha < 1; } }
    else values[k] = v;
  }
  return { kind: spec.kind, values };
}
// デコーダーの query 指定でクエリ系レイヤーかを判定する。query は真値
// (常にクエリ系: duckdb:/sql:)または item を受け取る判定関数
// (gpkg:/geopackage: は bbox=auto が既定 ON のため通常はクエリ系。bbox=off 明示時のみ全件読み込み系)
function isQueryDecoder(decoder, item) {
  if (!decoder || !decoder.query) return false;
  return typeof decoder.query === "function" ? !!decoder.query(item) : true;
}
// Cesium.GeoJsonDataSource/GeoJsonPrimitive は crsNames に無い CRS で load を失敗させる。
// 不動産情報ライブラリ API の GeoJSON は crs=urn:ogc:def:crs:EPSG::6668(JGD2011)を付けるため、
// WGS84 と実用同等の地理座標系(4326 系・CRS84・JGD)は crs メンバを剥がして既定として扱う。
// それ以外の投影系は残して load 側のエラーに任せる(黙ってずらさない)
const GEOJSON_WGS84_EQUIV_CRS = /^(urn:ogc:def:crs:)?(OGC:(1\.3:)?CRS84|EPSG::?(4326|4269|4612|6668))$/i;
function normalizeGeoJsonCrs(data) {
  const name = data && data.crs && data.crs.properties && data.crs.properties.name;
  if (name && GEOJSON_WGS84_EQUIV_CRS.test(String(name))) delete data.crs;
  return data;
}
function loadVectorSourceCached(item, decoder) {
  if (isQueryDecoder(decoder, item)) return decoder.load(item);
  if (item.data) return Promise.resolve(item.data);
  const key = `${item.id}|${item.url || ""}`;
  let promise = vectorSourceCache.get(key);
  if (!promise) {
    promise = decoder ? decoder.load(item) : (async () => {
      const response = await fetch(item.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // RFC 7946 §3: 単体 Feature/裸 Geometry も正当な GeoJSON。属性一覧・検索・
      // where= 等の features 参照へ揃えるため FeatureCollection へ正規化する
      const fc = normalizeGeoJsonToFeatureCollection(normalizeGeoJsonCrs(await response.json()));
      const fg = applyJsonFgSemantics(fc);
      await reprojectJsonFg(fc, fg);
      if (fg.warnings.length) console.warn(`JSON-FG (${item.title}): ${fg.warnings.join(" / ")}`);
      if (fg.isJsonFg) item.jsonfg = fg;
      return fc;
    })();
    promise.catch(() => { if (vectorSourceCache.get(key) === promise) vectorSourceCache.delete(key); });
    vectorSourceCache.set(key, promise);
  }
  return promise;
}
// ベクター entity 描画の合計件数上限(フリーズ防止)。
// 設定 #vector-entity-limit。0・未入力・不正値は無制限
function getVectorEntityLimit() {
  const input = document.querySelector("#vector-entity-limit");
  const value = input ? Number(input.value) : NaN;
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : Infinity;
}

// entity 描画前に GeoJSON を残りバジェットの件数まで切り詰める。
// vectorSourceCache の共有オブジェクトを破壊しないよう浅いコピーで返す
// 非クエリ系ベクターの where= をクライアント評価(shared/where-eval.js)で
// 描画用 GeoJSON へ適用する。item.geojsonSource は常にフルソースを保持し
// (検索索引・属性一覧は全件対象の方針)、ここでは描画対象だけを絞る。
// クエリ系(duckdb:/sql:/gpkg:)は SQL 側で絞り込み済みのため対象外
function applyClientWhere(item, source) {
  if (!item?.where || !source?.features?.length) return source;
  if (isQueryDecoder(vectorDecoders.get(item.type), item)) return source;
  if (item._whereExpr !== item.where) {
    item._whereExpr = item.where;
    try { item._wherePred = compileWhereExpression(item.where); }
    catch (e) {
      item._wherePred = null;
      console.warn(`${item.title}: where= の式を解釈できません`, e.message);
    }
  }
  if (!item._wherePred) return source;
  const kept = source.features.filter((f, i) => item._wherePred(f, i));
  return kept.length === source.features.length ? source : { ...source, features: kept };
}

function limitGeoJsonFeatures(source, remaining, item) {
  source = applyClientWhere(item, source);
  const total = source?.features?.length ?? 0;
  item.entityLimited = null;
  if (!total || total <= remaining) return { source, used: total };
  const shown = Math.max(remaining, 0);
  item.entityLimited = { shown, total };
  console.warn(`${item.title}: ベクター描画件数上限により ${total} 件中 ${shown} 件のみ描画します`);
  return { source: { ...source, features: source.features.slice(0, shown) }, used: shown };
}

// 地物の外接矩形 [west, south, east, north] を返す。null ジオメトリは null。
// 日付変更線またぎは単純な min/max(全域に広がる過大判定=安全側)
function geoJsonFeatureEnvelope(feature) {
  const geom = feature?.geometry;
  if (!geom) return null;
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  const walk = coords => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === "number") {
      const lon = coords[0], lat = coords[1] || 0;
      if (lon < west) west = lon;
      if (lon > east) east = lon;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      return;
    }
    coords.forEach(walk);
  };
  if (geom.type === "GeometryCollection") (geom.geometries || []).forEach(g => walk(g?.coordinates));
  else walk(geom.coordinates);
  return Number.isFinite(west) ? [west, south, east, north] : null;
}

// 地物エンベロープ(envs は Float64Array のフラット配列 [w,s,e,n]×N、NaN=ジオメトリ無し)
// と表示範囲(view.ranges は日付変更線で2分割済み)の交差判定
function envelopeInView(envs, i, view) {
  const s = envs[i * 4 + 1], n = envs[i * 4 + 3];
  if (Number.isNaN(s) || n < view.south || s > view.north) return false;
  const w = envs[i * 4], e = envs[i * 4 + 2];
  return view.ranges.some(r => e >= r.west && w <= r.east);
}

// 地物ごとの外接矩形を item 単位でキャッシュする(ソースが同じなら再計算しない)。
// moveEnd ごとの再スライス判定を O(件数) の矩形比較で済ませるため
function featureEnvelopes(item, source) {
  const cache = item._envCache;
  if (cache && cache.source === source) return cache.envs;
  const envs = new Float64Array(source.features.length * 4).fill(NaN);
  for (let i = 0; i < source.features.length; i++) {
    const e = geoJsonFeatureEnvelope(source.features[i]);
    if (e) envs.set(e, i * 4);
  }
  item._envCache = { source, envs };
  return envs;
}

// 非クエリ系の切り捨て対象レイヤーを「表示範囲内の地物」に絞り込む。
// 全件が範囲内なら元ソースをそのまま返す(コピーを作らない)
function sliceSourceToView(item, source) {
  const view = getViewRanges();
  if (!view || !source?.features?.length) return source;
  const envs = featureEnvelopes(item, source);
  const features = [];
  for (let i = 0; i < source.features.length; i++) {
    if (envelopeInView(envs, i, view)) features.push(source.features[i]);
  }
  return features.length === source.features.length ? source : { ...source, features };
}

// style= の QML 取得に使う fetcher。直接 fetch(CORS 前提)を試し、失敗したら
// ローカルサーバーの /api/fetch 経由にフォールバックする
async function fetchStyleText(url) {
  try {
    const response = await fetch(url, { mode: "cors" });
    if (response.ok) return await response.text();
  } catch (error) { /* CORS 等 → プロキシへ */ }
  if (hasBackendFeature("fetchProxy") && isFetchProxyTarget(url)) {
    const response = await fetch(`${backendUrl("/api/fetch")}?url=${encodeURIComponent(url)}`);
    if (response.ok) return await response.text();
    throw new Error(`HTTP ${response.status}`);
  }
  throw new Error(`スタイルファイルを取得できません: ${url}`);
}
// item.styleUrl の .qml を取得・コンパイルして item.qmlStyle に保持する。
// 失敗時は null(スタイル無しで描画)にフォールバック
async function ensureQmlStyle(item) {
  if (!item.styleUrl) return null;
  if (item.qmlStyle !== undefined) return item.qmlStyle;
  let promise = qmlStyleCache.get(item.styleUrl);
  if (!promise) {
    promise = loadQmlStyle(item.styleUrl, fetchStyleText, "cesium").catch(error => {
      console.warn(`QML スタイルの読み込みに失敗しました: ${item.styleUrl}`, error);
      return null;
    });
    qmlStyleCache.set(item.styleUrl, promise);
  }
  item.qmlStyle = await promise;
  // .qml の属性表示メタ(別名/非表示/列順)を属性パネルへ引き渡す(#56)
  item.fieldMeta = item.qmlStyle?.fields || null;
  // QML レンダラ由来のクラスタ/ヒートマップを既存描画経路へ配線
  if (!item.cluster && item.qmlStyle?.cluster?.kind === "cluster") item.cluster = true;
  if (!item.heat && item.qmlStyle?.heatmap) item.heat = true;
  if (item.qmlStyle?.warnings?.length && !qmlStyleWarnedUrls.has(item.styleUrl)) {
    qmlStyleWarnedUrls.add(item.styleUrl);
    console.warn(`QML スタイル ${item.styleUrl}:`, item.qmlStyle.warnings.join(" / "));
  }
  return item.qmlStyle;
}

// ---------------------------------------------------------------------------
// レイヤー一覧の凡例
// ---------------------------------------------------------------------------
// スウォッチ描画結果(dataURL)のキャッシュ。キーは描画指示オブジェクトの JSON
const legendSwatchCache = new Map();
const LEGEND_SWATCH_W = 26;
const LEGEND_SWATCH_H = 16;
// 条件別に分岐する凡例の折りたたみ状態(レイヤーid の Set)。既定は展開
const collapsedLayerLegends = new Set();
// エントリ数がこの数以上の条件別凡例は既定で折りたたむ(大量スウォッチ描画を避ける)
const LEGEND_AUTO_COLLAPSE_MIN = 24;
// 既定で折りたたまれる大きい凡例をユーザーが展開した記憶(レイヤーid の Set)
const expandedLayerLegends = new Set();
// #107: ⚠バッジのクリックで展開する「未再現要素一覧」の開閉状態
const expandedStyleWarnings = new Set();
// スタイル解決ごとの一覧再描画をマイクロタスクで束ねる(レイヤー数分の連発を防ぐ)
let layerListRenderScheduled = false;
function scheduleLayerListRender() {
  if (layerListRenderScheduled) return;
  layerListRenderScheduled = true;
  queueMicrotask(() => {
    layerListRenderScheduled = false;
    renderLayerList();
  });
}
// 凡例スウォッチを出しうるレイヤー種別(ベクター系)
const LEGEND_VECTOR_TYPES = new Set(["geojson", "layer", "entities", "geoparquet", "parquet", "flatgeobuf", "fgb", "gpkg", "geopackage", "duckdb", "sql", "ogrsql", "kml", "kmz", "wfs", "shp", "shapefile", "csv", "tsv", "gpx", "czml", "topojson", "esrijson", "arcgis", "geojsonl", "ndjson", "jsonl", "geojsonseq", "fgseq", "geojson-seq", "wkt", "wkb", "igc", "polyline", "gml"]);

// 描画指示内の canvas/画像をサイズ+src に正規化してキャッシュキーを作る
function legendDescKey(desc) {
  return JSON.stringify(desc, (key, value) => (value instanceof HTMLCanvasElement || value instanceof HTMLImageElement || (typeof ImageBitmap !== "undefined" && value instanceof ImageBitmap))
    ? `[img ${value.src || "canvas"} ${value.width}x${value.height}]` : value);
}

// 描画指示 {marker|image|point|line|fill|outline} をスウォッチ dataURL に描く。
// marker/image は元 canvas・画像。line={css,widthPx,dash}、fill={css|tile}、
// outline={css,widthPx,dash}、point={css,sizePx,outlineCss}
function buildLegendSwatchDataUrl(desc, scale = 2) {
  const key = `${legendDescKey(desc)}@${scale}`;
  const cached = legendSwatchCache.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = LEGEND_SWATCH_W * scale;
  canvas.height = LEGEND_SWATCH_H * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  const W = LEGEND_SWATCH_W, H = LEGEND_SWATCH_H;
  const img = desc.marker || desc.image;
  if (img) {
    const ratio = img.height / (img.width || 1) || 1;
    let w = W - 4, h = w * ratio;
    if (h > H - 2) { h = H - 2; w = h / ratio; }
    try { ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); } catch (error) { /* 未ロード画像等 */ }
  } else if (desc.point) {
    const r = Math.min(Math.max(desc.point.sizePx || 7, 4), H - 4) / 2;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, r, 0, Math.PI * 2);
    ctx.fillStyle = desc.point.css;
    ctx.fill();
    ctx.strokeStyle = desc.point.outlineCss || "rgba(0,0,0,0.4)";
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (desc.line) {
    ctx.strokeStyle = desc.line.css;
    ctx.lineWidth = Math.min(Math.max(desc.line.widthPx || 2, 1), 5);
    if (desc.line.dash?.length) ctx.setLineDash(desc.line.dash);
    ctx.beginPath();
    ctx.moveTo(1.5, H / 2);
    ctx.lineTo(W - 1.5, H / 2);
    ctx.stroke();
  } else if (desc.fill || desc.outline) {
    const x = 1.5, y = 2, w = W - 3, h = H - 4;
    if (desc.fill?.tile) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      const pattern = ctx.createPattern(desc.fill.tile, "repeat");
      if (pattern) { ctx.fillStyle = pattern; ctx.fillRect(x, y, w, h); }
      ctx.restore();
    } else if (desc.fill?.css) {
      ctx.fillStyle = desc.fill.css;
      ctx.fillRect(x, y, w, h);
    }
    if (desc.outline?.css) {
      ctx.strokeStyle = desc.outline.css;
      ctx.lineWidth = Math.min(Math.max(desc.outline.widthPx || 1, 0.7), 3);
      if (desc.outline.dash?.length) ctx.setLineDash(desc.outline.dash);
      ctx.strokeRect(x, y, w, h);
    } else {
      // 白系・半透明の塗りでも存在が分かるよう薄い輪郭を足す
      ctx.strokeStyle = "rgba(0,0,0,0.3)";
      ctx.lineWidth = 0.7;
      ctx.strokeRect(x, y, w, h);
    }
  }
  const url = canvas.toDataURL();
  if (legendSwatchCache.size >= 300) legendSwatchCache.clear();
  legendSwatchCache.set(key, url);
  return url;
}

// QML コンパイル済みスタイルの legend エントリ spec → スウォッチ描画指示
function legendDescFromQmlSpec(spec) {
  if (!spec) return null;
  if (spec.markers?.length) return { marker: markerLayersToCanvas(spec.markers) };
  if (spec.centroid?.length && !spec.fillParts?.length && !spec.line && !spec.outline) return { marker: markerLayersToCanvas(spec.centroid) };
  if (spec.fillParts?.length || spec.outline) {
    const desc = { outline: spec.outline ? { css: rgbaToCss(spec.outline.color), widthPx: spec.outline.widthPx, dash: spec.outline.dash } : null };
    if (spec.fillParts?.length) {
      const { solidBase, tile } = fillPartsToTile(spec.fillParts);
      desc.fill = tile ? { tile } : solidBase ? { css: rgbaToCss(solidBase) } : null;
    }
    if (desc.fill || desc.outline) return desc;
  }
  if (spec.line) return { line: { css: rgbaToCss(spec.line.color), widthPx: spec.line.widthPx, dash: spec.line.dash } };
  return null;
}

// スタイル未指定ベクターレイヤーの凡例: 描画済み DataSource の先頭の可視 entity から
// 代表スタイルを拾う。未読み込み(非表示等)なら null(凡例なし)
function legendDescFromEntitySample(item) {
  const entry = vectorDataSources.find(e => e.id === item.id);
  const ds = entry?.ds || item.dataSource || null;
  if (!ds) return null;
  const t = Cesium.JulianDate.now();
  const colorOf = material => {
    const value = material?.getValue?.(t);
    return value instanceof Cesium.Color ? value : (value?.color instanceof Cesium.Color ? value.color : null);
  };
  const shown = g => !!g && g.show?.getValue?.(t) !== false;
  for (const entity of ds.entities.values) {
    try {
      if (shown(entity.polygon)) {
        const matValue = entity.polygon.material?.getValue?.(t);
        const fill = colorOf(entity.polygon.material)
          ? { css: colorOf(entity.polygon.material).toCssColorString() }
          : (matValue?.image instanceof HTMLCanvasElement ? { tile: matValue.image } : null);
        const outlineColor = entity.polygon.outline?.getValue?.(t) === true ? entity.polygon.outlineColor?.getValue?.(t) : null;
        return { fill, outline: outlineColor ? { css: outlineColor.toCssColorString(), widthPx: entity.polygon.outlineWidth?.getValue?.(t) || 1 } : null };
      }
      if (shown(entity.polyline)) {
        const color = colorOf(entity.polyline.material);
        return { line: { css: color ? color.toCssColorString() : "#333", widthPx: entity.polyline.width?.getValue?.(t) || 2 } };
      }
      if (shown(entity.billboard)) {
        const image = entity.billboard.image?.getValue?.(t);
        if (image && (image instanceof HTMLCanvasElement || image instanceof HTMLImageElement || (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap))) return { image };
        return { point: { css: "#2b6cb0", sizePx: 8 } };
      }
      if (shown(entity.point)) {
        const color = entity.point.color?.getValue?.(t);
        const outline = entity.point.outlineColor?.getValue?.(t);
        return { point: { css: color ? color.toCssColorString() : "#2b6cb0", sizePx: entity.point.pixelSize?.getValue?.(t) || 8, outlineCss: outline ? outline.toCssColorString() : "" } };
      }
    } catch (error) { /* 取得不能な entity はスキップ */ }
  }
  return null;
}

// レイヤー行の凡例エントリを返す。{entries:[{label,desc,symbolName}]} または null。
// entries>1 なら条件別に分岐表示する。style= 指定レイヤーは .qml 未取得なら
// 読み込みを開始し、解決後に一覧を再描画する
function getLayerLegend(item) {
  if (!item) return null;
  if (item.styleUrl && item.qmlStyle === undefined) {
    ensureQmlStyle(item).then(() => { if (layerState.has(item.id)) scheduleLayerListRender(); });
    return null;
  }
  // styleUrl 由来だけでなく gpkg 埋め込み(styleUrl 無しで qmlStyle 設定)にも対応
  const legend = item.qmlStyle?.legend;
  if (legend?.length) {
    return { entries: legend.map(e => ({ label: e.label, symbolName: e.symbolName, desc: e.spec ? legendDescFromQmlSpec(e.spec) : null })) };
  }
  if (LEGEND_VECTOR_TYPES.has(item.type)) {
    const desc = legendDescFromEntitySample(item);
    return desc ? { entries: [{ label: "", desc }] } : null;
  }
  return null;
}

// 凡例タブ用: legend: 画像とレイヤ凡例(QML/既定スタイル)を1つのセレクタで
// 切替表示する。選択中は legendTabState.selected で保持し、再描画で維持する。
// legendnode: メタ(ラベル改題・凡例順)はレイヤ一覧と同じ規則でここでも適用する
const legendTabState = {};
// legend: 行で指定された凡例画像(applyInspector で収集)
let inspectorLegendImages = [];
function legendTabEntries(layer) {
  let entries = getLayerLegend(layer)?.entries || null;
  if (entries && layer.legendLabels) {
    entries = entries.map((e, i) => layer.legendLabels[i] != null ? { ...e, label: layer.legendLabels[i] } : e);
  }
  if (entries && layer.legendOrder?.length) {
    const usedIdx = new Set(layer.legendOrder);
    entries = layer.legendOrder.map(i => entries[i]).filter(Boolean)
      .concat(entries.filter((_, i) => !usedIdx.has(i)));
  }
  return (entries || []).map(e => ({
    label: e.label || e.symbolName || "",
    spec: e.desc || null,
    hidden: !!e.symbolName && !!layer.legendHidden?.has(e.symbolName),
    symbolName: e.symbolName || "",
  }));
}
function renderLegendPanelPicker() {
  const panel = document.querySelector("#legend-panel");
  if (!panel) return;
  const layers = getOrderedLayerItems()
    .map(layer => ({ ref: layer, title: layer.title || layer.url || layer.id || "", entries: legendTabEntries(layer) }))
    .filter(l => l.entries.length);
  // wms: レイヤ(ogcType==="wms")の GetLegendGraphic 画像も凡例候補へ(engine-wms 監査)
  const images = inspectorLegendImages.concat(
    getOrderedLayerItems().flatMap(l => wmsLegendEntries(l))
  );
  let box = panel.querySelector(".legend-layer-picker");
  if (!layers.length && !images.length) { box?.remove(); return; }
  if (!box) {
    box = document.createElement("div");
    box.className = "legend-layer-picker";
    panel.append(box);
  }
  renderLayerLegendPicker(box, { images, layers }, {
    // 凡例タブはレイヤ行より大きめ表示のため、第2引数の表示pxから解像度を換算する
    swatchUrl: (spec, size) => buildLegendSwatchDataUrl(spec, Math.max(2, Math.round(((size || LEGEND_SWATCH_W) / LEGEND_SWATCH_W) * 2))),
    state: legendTabState,
    ariaLabel: t("legend.selectLayer"),
    imageGroupLabel: t("legend.groupImages"),
    layerGroupLabel: t("legend.groupLayers"),
    onToggleSymbol: (ref, name, vis) => setLegendSymbolVisible(ref, name, vis),
    onToggleAll: (ref, vis) => setAllLegendSymbolsVisible(ref, vis),
    showAllLabel: t("legend.showAll"),
    hideAllLabel: t("legend.hideAll"), verticalLabel: t("legend.viewVertical"), tabsLabel: t("legend.viewTabs"),
  });
}

// 凡例シンボル非表示集合を描画中の DataSource/Primitive へ即時再適用する。
// 未描画なら次回 refreshLayers で反映される
function applyLegendSymbolHidden(item) {
  const style = item.qmlStyle;
  if (!style) return;
  const entry = vectorDataSources.find(e => e.id === item.id);
  if (entry) {
    try { applyQmlStyleToDataSource(entry.ds, style, { clamp: !!item._qmlClamp, clampRef: item._qmlClampRef, hiddenSymbols: item.legendHidden, opacity: effectiveLayerOpacity(item) }); }
    catch (error) { console.warn("凡例の再適用に失敗しました:", error); }
  } else {
    const target = layerRuntimeTargets.get(item.id);
    if (Cesium.GeoJsonPrimitive && target instanceof Cesium.GeoJsonPrimitive) {
      try { applyQmlStyleToPrimitive(target, style, item.legendHidden, effectiveLayerOpacity(item)); }
      catch (error) { console.warn("凡例の再適用に失敗しました:", error); }
      refreshPrimitiveDecor(item, target);
    }
  }
  requestRender();
}
// 凡例の条件別チェックの切り替え
function setLegendSymbolVisible(item, symbolName, visible) {
  if (!item || !symbolName) return;
  if (!item.legendHidden) item.legendHidden = new Set();
  if (visible) item.legendHidden.delete(symbolName);
  else item.legendHidden.add(symbolName);
  if (!item.legendHidden.size) item.legendHidden = null;
  applyLegendSymbolHidden(item);
  renderLayerList();
}
// 凡例タブの全表示/全非表示: 対象レイヤの全シンボルを一括で切り替える
function setAllLegendSymbolsVisible(layer, visible) {
  if (!layer) return;
  const names = legendTabEntries(layer).map(e => e.symbolName).filter(Boolean);
  if (!names.length) return;
  layer.legendHidden = visible ? null : new Set(names);
  applyLegendSymbolHidden(layer);
  renderLayerList();
}
// レイヤー行の📍フォーカス用: レイヤーID→実行時オブジェクト(ImageryLayer/Tileset/DataSource/Primitive)。
// refreshLayers() のたびに再登録される
const layerRuntimeTargets = new Map();
// IndexedDB "kasugai-canvas": handles(保存先フォルダ) / routes(描画ルート) / plugins(AI生成プラグイン)
function openAppDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("kasugai-canvas", 3);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ["handles", "routes", "plugins"]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// AI/ユーザー生成プラグインの保存先は shared/plugin-storage.js の
// pluginStore（IndexedDB "kasugai-canvas"・全エンジン共有）を使う。

// プラグイン宣言レイヤー(plugins.json の layer 設定由来)。applyInspector で
// layers/layerState/layerOrder がクリアされても再登録されるよう別リストで保持する
const pluginLayers = [];
let pluginLayerSeq = 0;
// AI等が生成したインラインデータの一時レイヤー。inspectorテキストには書き込まず
// (.kascエクスポートに含まれない)、applyInspector 後に末尾へ再登録する
const dataLayers = [];
// インスペクタの plugin: 行で宣言されたプラグイン仕様 {id, options, off}[]。
// applyInspector で再構築し、plugin-loader が inspector-plugins-changed で受けて
// カタログ(plugins.json)/ストレージプラグインのロード・停止を差分管理する
const inspectorPluginSpecs = [];
// インスペクタの theme: 行で宣言された可視性プリセット {name, layers[], line}[]。
// QGIS マップテーマ相当。applyInspector で再構築し #theme-select へ反映する
const inspectorThemes = [];
// インスペクタの view: 行で宣言された目的別プリセット
// {name, desc, img, cam, base, layers[], styles{}, wheres{}, line}[]。
// ポータル画面のカードへ展開する(theme: の発展形。フィルタ・カメラ・背景を含む)
const inspectorViews = [];
// インスペクタの html: 行で宣言されたポータル HTML セクション {title, spec, line}[]
const inspectorHtmlSections = [];
// インスペクタの news: 行で宣言されたお知らせフィード {src, limit, title, line}[](#128)
const inspectorNews = [];
// stat: 行の統計カード(#126)。parseKascStatValue でパースした宣言配列
const inspectorStats = [];
// search: 行のポータル埋め込み検索(#125)。parseKascSearchValue でパースした宣言配列
const inspectorSearches = [];
// インスペクタの link: 行で宣言された外部リンクカード {name, url, desc, img, line}[]
const inspectorLinks = [];
// インスペクタの project: 行で宣言されたプロジェクト切替カード(#130)
// {name, desc, img, keep, line}[]
const inspectorProjects = [];
// ポータルのカード宣言順リスト {kind:"view"|"link"|"form"|"project", entry}[]
const inspectorPortalCards = [];
// インスペクタの dash: 行で宣言されたダッシュボード定義(#123)
const inspectorDashSpecs = [];
// インスペクタの form: 行で宣言されたフォーム投稿定義(#131)
const inspectorForms = [];
// portal: 行の宣言 {enabled, title, open}。null=行なし
let inspectorPortalSpec = null;
// title: 行のパネルタイトル(ポータル見出しのフォールバックに使う)。null=行なし
let inspectorPanelTitle = null;
// 適用中のビュー名と、適用前スナップショット(ビュー解除で復元)
let activeViewName = null;
let viewSnapshot = null;
// 起動時ポータル自動表示の管理(プロジェクト読込ごとに1回)
let portalAutoOpened = false;
// インスペクタの bookmark: 行で宣言された QGIS ブックマーク XML 参照
// {title, url}[]。applyInspector で収集し、非同期ロードでカメラプリセットへ展開する
const inspectorBookmarkSpecs = [];
// live: 行(QGIS ライブ双方向連携)。applyInspector で再評価し shared/live.js へ渡す
let inspectorLiveSpec = null;
// インスペクタの scene3d: 行で宣言された QGIS 3Dシーン設定(#60)。
// {background: Color, skybox: bool, atmosphere: bool, shadows: bool}。
// applyInspector で再構築し、updateUndergroundView が skyBox/backgroundColor
// を上書きする際にも参照される(アプリ独自の地下表示制御と共存させるため)
let inspectorScene3dSpec = null;
// terrain: url= で宣言された任意 CesiumTerrainProvider エンドポイント。
// 指定時は demSources 選択より優先する(engine-cesium 監査)
let inspectorTerrainUrl = "";
let bookmarkLoadSeq = 0;
let dataLayerSeq = 0;
let vectorSearchData = null;
const activePrimitives = [];
// コンテンツ別×対象地形のドレープ有無(ベクター/XYZ/高速は DEM と 3D Tiles で個別に選べる)
const drapeLayers = {
  dem: { xyz: true, geojson: true, primitive: false },
  tiles3d: { xyz: true, geojson: true, primitive: false },
};
// レイヤー一覧に件数上限バッジが出ているか(解除時の再描画判定用)
let entityLimitBadgeVisible = false;
const demSources = {
  reearth: {
    title: "Re:Earth Terrain (標高 / elevation, level 14)",
    url: "https://terrain.reearth.land/cesium-mesh/elevation",
  },
  "reearth-ellipsoid": {
    title: "Re:Earth Terrain (楕円体高 / WGS84, level 14)",
    url: "https://terrain.reearth.land/cesium-mesh/ellipsoid",
  },
  gsi5m: {
    title: "地理院 5m+10mメッシュ (DEM5系+10B / 標高TP基準)",
    gsiLayers: ["dem5a_png", "dem5b_png", "dem5c_png", "dem_png"],
  },
  gsi1m: {
    title: "地理院 1mメッシュ (DEM1A / 航空レーザー / 標高TP基準)",
    gsiLayers: ["dem1a_png"],
  },
};
let selectedDemSource = "reearth-ellipsoid";
const DEFAULT_MAXIMUM_LEVEL = 25;

let threeRenderer;
let threeScene;
let threeCamera;
let threeModel;
// バックエンド検出・capabilities は shared/backend.js が管理する。
// 同一オリジン優先・静的配信ではローカルアプリ(127.0.0.1:8510)を検出する

// レイヤー行の出典フィールドを解釈する。on/off 等の表示指定や key=value 形式の
// オプション記述(render= / proxy= / attr= 等)が来た場合はオプションとみなし出典にしない
function parseAttributionField(field) {
  const value = String(field || "").trim();
  if (!value || /^(on|off|true|false)$/i.test(value)) return "";
  if (/^[a-z][a-z0-9_]*\s*=/i.test(value)) return "";
  return value;
}

// 縮尺表示(minScale=/maxScale=) → カメラ高[m]範囲。
// QML ルールの縮尺分母 → 距離変換(qml-style.js toDist)と同じ係数を使う:
// 分母 × 0.00028m/px × 900px ÷ (2·tan(fov/2=30°))
const SCALE_VIS_DIST_K = 0.00028 * 900 / (2 * Math.tan(Math.PI / 6));
// .kasc 行のパーツから minScale=/maxScale= を item.minScaleDenom/maxScaleDenom
// へ取り込む。minScale=引き側限界(分母が大きい方)、maxScale=寄り側限界
// (分母が小さい方・0 は無制限)。QGIS の縮尺表示(minimumScale/maximumScale)と同方向
function parseScaleVisOpts(parts, item) {
  for (const part of parts) {
    const m = /^(min|max)scale\s*=\s*(.+)$/i.exec(String(part || ""));
    if (!m) continue;
    const n = Number(m[2]);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (m[1].toLowerCase() === "min") item.minScaleDenom = n;
    else item.maxScaleDenom = n;
  }
}

// ベクター行のエンティティ・グラフィックスオプション(engine-cesium 監査: 未露出 Graphics 引数)。
// scaledist=近[m],遠[m],近倍率,遠倍率 → scaleByDistance(billboard/label/point)
// transldist=近,遠,近α,遠α → translucencyByDistance(同)
// pixoffdist=近,遠,近px,遠px → pixelOffsetScaleByDistance(billboard/label)
// splitdir=left|right|none → splitDirection(billboard/point。クリッピング平面の左右分割)
// strot=度 → stRotation(polygon/ellipse/rectangle のテクスチャ回転)
// subregion=x,y,w,h → billboard imageSubRegion(スプライトシート切出し)
function parseVectorGraphicsOpts(parts, item) {
  const nums4 = raw => {
    const a = String(raw || "").split(",").map(v => Number(v.trim()));
    return a.length === 4 && a.every(Number.isFinite) ? a : null;
  };
  for (const part of parts) {
    const m = /^([A-Za-z_][\w-]*)\s*=\s*(.+)$/.exec(String(part || ""));
    if (!m) continue;
    const key = m[1].toLowerCase();
    const raw = m[2].trim();
    if (key === "scaledist") { const a = nums4(raw); if (a) item.scaleDist = a; }
    else if (key === "transldist") { const a = nums4(raw); if (a) item.translDist = a; }
    else if (key === "pixoffdist") { const a = nums4(raw); if (a) item.pixOffDist = a; }
    else if (key === "splitdir") {
      if (/^(left|right|none)$/i.test(raw)) item.splitDir = raw.toLowerCase();
    } else if (key === "strot") {
      const n = Number(raw);
      if (Number.isFinite(n)) item.stRotation = n;
    } else if (key === "subregion") {
      const a = nums4(raw);
      if (a && a[2] > 0 && a[3] > 0) item.subRegion = a;
    }
  }
}

// parseVectorGraphicsOpts の結果をロード済み entity 群へ適用する。
// QML スタイル適用後に呼ぶため、明示オプションが QML 既定を上書きできる
function applyEntityGraphicsOpts(item, ds) {
  if (!item || !ds) return;
  if (!item.scaleDist && !item.translDist && !item.pixOffDist && !item.splitDir
    && item.stRotation === undefined && !item.subRegion) return;
  // item 値は 近距離,遠距離,近値,遠値 の順。NearFarScalar は (near, nearValue, far, farValue)
  const nfs = a => new Cesium.ConstantProperty(new Cesium.NearFarScalar(a[0], a[2], a[1], a[3]));
  const scaleDist = item.scaleDist && nfs(item.scaleDist);
  const translDist = item.translDist && nfs(item.translDist);
  const pixOffDist = item.pixOffDist && nfs(item.pixOffDist);
  const splitDir = item.splitDir && new Cesium.ConstantProperty(
    item.splitDir === "left" ? Cesium.SplitDirection.LEFT
      : item.splitDir === "right" ? Cesium.SplitDirection.RIGHT
        : Cesium.SplitDirection.NONE);
  const stRot = item.stRotation !== undefined && new Cesium.ConstantProperty(Cesium.Math.toRadians(item.stRotation));
  const subRegion = item.subRegion && new Cesium.ConstantProperty(new Cesium.BoundingRectangle(...item.subRegion));
  for (const e of ds.entities.values) {
    if (e.billboard) {
      if (scaleDist) e.billboard.scaleByDistance = scaleDist;
      if (translDist) e.billboard.translucencyByDistance = translDist;
      if (pixOffDist) e.billboard.pixelOffsetScaleByDistance = pixOffDist;
      if (splitDir) e.billboard.splitDirection = splitDir;
      if (subRegion) e.billboard.imageSubRegion = subRegion;
    }
    if (e.label) {
      if (scaleDist) e.label.scaleByDistance = scaleDist;
      if (translDist) e.label.translucencyByDistance = translDist;
      if (pixOffDist) e.label.pixelOffsetScaleByDistance = pixOffDist;
    }
    if (e.point) {
      if (scaleDist) e.point.scaleByDistance = scaleDist;
      if (translDist) e.point.translucencyByDistance = translDist;
      if (splitDir) e.point.splitDirection = splitDir;
    }
    if (stRot) {
      if (e.polygon) e.polygon.stRotation = stRot;
      if (e.ellipse) e.ellipse.stRotation = stRot;
      if (e.rectangle) e.rectangle.stRotation = stRot;
    }
  }
}
// 縮尺表示指定レイヤーのカメラ高表示範囲 {near, far}[m]。指定無しは null
function itemScaleVisRange(item) {
  const lo = Number(item?.minScaleDenom), hi = Number(item?.maxScaleDenom);
  if (!(lo > 0) && !(hi > 0)) return null;
  return { near: hi > 0 ? hi * SCALE_VIS_DIST_K : 0, far: lo > 0 ? lo * SCALE_VIS_DIST_K : Infinity };
}
function currentCameraHeight() {
  try { return viewer.camera.positionCartographic?.height ?? Infinity; } catch (_) { return Infinity; }
}
// item.visible と縮尺範囲の両方を見る実効表示状態。
// base: 行アイテムは visible フィールドを持たないため undefined は表示扱い
function effectiveLayerShow(item) {
  if (item?.visible === false) return false;
  const r = itemScaleVisRange(item);
  if (!r) return true;
  const h = currentCameraHeight();
  return h >= r.near && h <= r.far;
}
// 縮尺表示指定レイヤーの show を現在のカメラ高へ同期する
// (imagery/tileset/datasource/primitive 共通。camera.changed から呼ぶ)
function applyScaleVisibility() {
  for (const item of getOrderedLayerItems()) {
    if (!itemScaleVisRange(item)) continue;
    const t = layerRuntimeTargets.get(item.id);
    if (t) {
      try { t.show = effectiveLayerShow(item); } catch (_) {}
      // primitive 経路の装飾補助 ds も本体と同じ可視条件へ追従させる
      if (t._decorDs) { try { t._decorDs.show = effectiveLayerShow(item); } catch (_) {} }
    }
  }
  // ベースマップは layerRuntimeTargets 対象外のため個別に同期する
  if (basemapImageryLayer && itemScaleVisRange(selectedBasemap)) {
    try { basemapImageryLayer.show = effectiveLayerShow(selectedBasemap); } catch (_) {}
  }
}

function parseLayerTitle(title) {
  const parts = title.split(/[\\/]/).map(part => part.trim()).filter(Boolean);
  return {
    title: parts.at(-1) || title,
    group: parts.slice(0, -1).join(" / "),
    exclusiveGroup: /[\\/]{2}/.test(title),
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c]));
}

// attr 出典フィールドの HTML を許可リストでサニタイズする。
// .kasc の出典には <a>/<img>/装飾タグのみを認め、URLスキームと属性を検証して
// DOM を再構築する。描画時のみ適用し、ファイル上の値(エクスポート等)は変更しない
const ATTRIBUTION_TAGS = new Set(["a", "b", "strong", "i", "em", "u", "sub", "sup", "br", "span", "small", "img"]);
// 中身ごと捨てるタグ(script のコード文字列が出典に漏れないように)
const ATTRIBUTION_DROP_TAGS = new Set(["script", "style", "iframe", "object", "embed", "template"]);

function isSafeAttributionUrl(url) {
  // http(s) またはスキーム無し(相対)のみ。javascript:/data: 等は拒否
  return /^https?:/i.test(url) || !/^[a-z][a-z0-9+.-]*:/i.test(url);
}

function sanitizeAttributionFragment(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const clean = parent => {
    const fragment = document.createDocumentFragment();
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        fragment.append(document.createTextNode(child.textContent));
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName.toLowerCase();
        if (ATTRIBUTION_DROP_TAGS.has(tag)) continue;
        if (!ATTRIBUTION_TAGS.has(tag)) {
          fragment.append(clean(child));
          continue;
        }
        const el = document.createElement(tag);
        if (tag === "a") {
          const href = (child.getAttribute("href") || "").trim();
          if (isSafeAttributionUrl(href)) {
            el.setAttribute("href", href);
            el.setAttribute("target", "_blank");
            el.setAttribute("rel", "noopener noreferrer");
          }
        } else if (tag === "img") {
          const src = (child.getAttribute("src") || "").trim();
          if (isSafeAttributionUrl(src)) el.setAttribute("src", src);
          const alt = child.getAttribute("alt");
          if (alt) el.setAttribute("alt", alt);
        }
        const title = child.getAttribute("title");
        if (title) el.setAttribute("title", title);
        el.append(clean(child));
        fragment.append(el);
      }
    }
    return fragment;
  };
  return clean(doc.body);
}

function sanitizedAttributionHtml(html) {
  const holder = document.createElement("div");
  holder.append(sanitizeAttributionFragment(html));
  return holder.innerHTML;
}

function appendAttributionText(container, text) {
  const trimmed = text.trim();
  if (!trimmed) return;
  if (trimmed.startsWith("<")) {
    const wrapper = document.createElement("span");
    wrapper.append(sanitizeAttributionFragment(trimmed));
    container.append(wrapper);
  } else {
    const span = document.createElement("span");
    span.textContent = ` ${trimmed}`;
    container.append(span);
  }
}

function updateMapAttribution() {
  const attribution = document.querySelector("#map-attribution");
  attribution.replaceChildren();
  if (selectedBasemap?.attribution) appendAttributionText(attribution, selectedBasemap.attribution);
  [...tileLayers, ...layers].forEach(item => {
    if (item.visible && item.attribution) appendAttributionText(attribution, item.attribution);
  });
}

// バックエンド検出本体は shared/backend.js へ集約済み
// （detectBackend は同一オリジン優先・静的配信ではローカルアプリを検出）

// アプリカテゴリ(クラウド・保存 = ローカルサーバー版のみの機能群)は
// capabilities 判定後にのみ管理ウィンドウのナビに表示する。静的環境では hidden のまま
function updateAppPanelVisibility() {
  const tab = document.querySelector("#manage-nav-app");
  if (tab) tab.hidden = !hasBackendFeature("cloudRclone");
}


function getProjectBaseUrl() {
  return projectBaseOverride || projectsBaseUrl(currentProjectId);
}

// 共有URLのプロジェクト指定は shared/kasc.js の buildViewUrl が正典形式で組み立てる
// (?kasc= モードでは project= ではなく kasc=<url>。override 指定時は project= 優先)

// github.com の /raw/・/blob/ URL は raw.githubusercontent.com へのリダイレクト時に
// Access-Control-Allow-Origin が付かずブラウザの CORS fetch が失敗するため、
// 配信ドメイン直指定に正規化する(レイヤー・スタイル・凡例画像等すべてに効く)
function normalizeRemoteUrl(url) {
  const m = /^https?:\/\/github\.com\/([^/]+)\/([^/?#]+)\/(?:raw|blob)\/(.+)$/i.exec(url);
  if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  return url;
}

// projects.json の external:true が付くプロジェクトID。
// .kasc 直接登録(外部プロジェクト)で、参照解決の基点が projects/ ではなく
// 登録フォルダになるもの。loadProjects で構築する
const externalProjectIds = new Set();
// loadProjects で取得した projects.json のエントリ(id → 定義)。
// ローカルサーバー時は dir(プロジェクトルートの実パス)・kasc(実ファイル名)を含む
const projectDefinitions = new Map();
// ?kasc= モード時に .kasc の祖先 projects.json(群マニフェスト)から読んだ
// エントリの解決済み .kasc URL(id → 絶対URL)。loadProjects で構築する
const kascLinkedUrls = new Map();

function updateProjectRootPath() {
  const el = document.querySelector("#project-root-path");
  if (!el) return;
  const id = currentProjectId || "default";
  const def = projectDefinitions.get(id);
  el.value = def?.dir || (currentKascUrl ? kascBaseUrl() : `projects/${id}/`);
  el.title = el.value;
}

function resolveProjectUrl(url) {
  if (typeof url !== "string" || !url) return url;
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  const localFileUrl = localFileApiUrl(trimmed);
  if (localFileUrl) return localFileUrl;
  // cloud:パス はローカルサーバーの rclone 連携(/api/cloud/file)へ解決する。
  // レイヤーURLに「cloud:フォルダ/ファイル.geojson」と書くだけで接続中の
  // クラウドストレージから読める
  if (/^cloud:/i.test(trimmed)) {
    const path = trimmed.slice(6).replace(/^\/+/, "");
    return backendUrl(`/api/cloud/file?path=${encodeURIComponent(path)}`);
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.startsWith("//")) return normalizeRemoteUrl(trimmed);
  if (trimmed.startsWith("/")) return trimmed;
  // ?kasc= モード: canvas_data/ 等の相対参照は .kasc のある URL を基準に解決する。
  // ../ 共有参照もブラウザの URL 正規化でそのまま祖先フォルダへ解決される
  // ?kasc= モード: canvas_data/ 等の相対参照は .kasc のある URL を基準に解決する。
  // ZIP 直読(kasczip:// 基準)ではメンバの blob: URL へ変換される
  if (currentKascUrl) return resolveKascUrl(trimmed, kascBaseUrl());
  // 外部登録プロジェクトのルート外相対参照(QGIS 完全ネイティブ参照)は、
  // projects.json の実フォルダから /api/local-file へ解決する
  const externalLocalFileUrl = resolveExternalLocalFileUrl(trimmed, getProjectBaseUrl());
  if (externalLocalFileUrl) return externalLocalFileUrl;
  let path = trimmed;
  if (path.startsWith("./")) path = path.slice(2);
  const segments = path.split("/").filter(Boolean);
  // ".." はプロジェクトフォルダの1つ上(ワークスペース)への参照。
  // 例: ../canvas_data/x → プロジェクト群と並列の共有 canvas_data/。通常プロジェクトは
  // ブラウザのURL正規化で projects/<id>/../canvas_data/x → projects/canvas_data/x に解決。
  // 外部プロジェクトは .. を正規化されないマーカー @parent に置き換えて送り、
  // サーバー側で登録フォルダの親を基点に解決する
  const external = externalProjectIds.has(currentProjectId || "default");
  const safeSegments = [];
  for (const segment of segments) {
    if (segment === "..") {
      if (safeSegments.length && safeSegments[safeSegments.length - 1] !== "..") safeSegments.pop();
      else safeSegments.push("..");
    } else if (segment !== ".") {
      safeSegments.push(segment);
    }
  }
  const resolved = safeSegments
    .map(segment => (segment === ".." && external ? "@parent" : segment))
    .join("/");
  return getProjectBaseUrl() + resolved;
}

async function loadProjects() {
  let definitions = [];
  try {
    const response = await fetch(projectsManifestUrl(), { cache: "no-store" });
    if (response.ok) definitions = await response.json();
  } catch {
    // 検出済みローカルアプリが停止・遮断されている場合は配信元側の
    // マニフェストへ切り替える（以後の URL 解決は hosted 側を指す）
    if (backendBaseUrl()) {
      markBackendUnreachable();
      try {
        const res = await fetch(projectsManifestUrl(), { cache: "no-store" });
        if (res.ok) definitions = await res.json();
      } catch { /* 静的配信で一覧が無い場合もあり得る */ }
    }
  }
  if (!definitions.length) definitions = [{ id: "default", title: t("project.default") }];
  // ?kasc= で直接読んだ .kasc はマニフェストに無いため、選択中として
  // 一覧へ表示できるよう先頭に仮エントリを足す
  if (currentKascUrl && !definitions.some(p => p.id === currentProjectId)) {
    const kascTitle = await fetchKascProjectTitle(kascBaseUrl());
    definitions.unshift({ id: currentProjectId, title: `${kascTitle || currentProjectId} (.kasc)`, external: true });
  }
  // ?kasc= モードでは .kasc の祖先 projects.json(群マニフェスト)を
  // データホスト側から読み、同一ホスト上の他プロジェクトも選択肢にする。
  // カタログはデータ側に置き、エンジンはデータを持たない構成のままにする
  kascLinkedUrls.clear();
  if (currentKascUrl) {
    try {
      const manifestUrl = new URL("../projects.json", kascBaseUrl()).href;
      const res = await fetch(manifestUrl, { cache: "no-store" });
      if (res.ok) {
        const manifestBase = new URL("./", manifestUrl).href;
        for (const e of await res.json()) {
          const id = e.id || e;
          const dir = e.dir || id;
          const kascFile = e.kasc || "kasugai_canvas.kasc";
          const url = new URL(`${String(dir).replace(/\/+$/, "")}/${kascFile}`, manifestBase).href;
          kascLinkedUrls.set(id, url);
          if (!definitions.some(p => p.id === id)) {
            definitions.push({ id, title: e.title || id, dir: new URL(`${String(dir).replace(/\/+$/, "")}/`, manifestBase).href, external: true });
          }
        }
      }
    } catch { /* データホストに群マニフェストが無ければ従来通り */ }
  }
  externalProjectIds.clear();
  projectDefinitions.clear();
  registerExternalProjectEntries(definitions);
  const select = document.querySelector("#project-select");
  select.replaceChildren();
  definitions.forEach(project => {
    if (project.external) externalProjectIds.add(project.id);
    projectDefinitions.set(project.id, project);
    const option = document.createElement("option");
    option.value = project.id;
    option.textContent = project.title || project.id;
    if (project.id === currentProjectId) option.selected = true;
    select.append(option);
  });
  updateProjectRootPath();
}

// エンジン切替で引き継がれた状態。loadInspectorConfig で初期テキストへ
// 反映し、残り(可視性・テーマ)は初回適用後に反映する
let switchRestore = null;

// プロジェクトの in-place 切替。#project-select 変更とポータル project: カード(#130)の
// 共通経路。linkedKascUrl 指定時は ?kasc= 直読み、null 時は ?project= モードへ移行する
async function switchProjectInPlace(projectId, linkedKascUrl) {
  currentProjectId = projectId;
  projectBaseOverride = null;
  const params = new URLSearchParams(window.location.search);
  if (linkedKascUrl) {
    // 群マニフェスト由来のエントリは ?kasc= 直読みのまま切り替える
    currentKascUrl = linkedKascUrl;
    params.set("kasc", linkedKascUrl);
    params.delete("project");
  } else {
    // 実プロジェクトの選択は ?kasc= 直読みモードを抜ける
    currentKascUrl = null;
    kascBaseOverride = null;
    if (currentProjectId) params.set("project", currentProjectId);
    else params.delete("project");
    params.delete("kasc");
  }
  window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
  updateProjectRootPath();
  // scope:"project" のプラグインレイヤーはプロジェクト単位のデータとして切り離す
  pluginLayers.filter(item => item.scope === "project").forEach(removePluginLayer);
  // plugin: 行で起動したプラグインはレイヤーが除去されるため、新 .kasc 適用後に
  // plugin-loader 側で再起動できるよう切替を通知する
  window.kasugaiApi?.emit("project-changed", { projectId: currentProjectId });
  try {
    setInspectorStatus(t("inspector.status.loadingProject"));
    await loadInspectorConfig();
  } catch (error) {
    setInspectorStatus(t("inspector.status.loadProjectFailed", { error: error instanceof Error ? error.message : error }), true);
  }
}

async function loadInspectorConfig() {
  try {
    // プロジェクト読込ごとの起動時ポータル自動表示を1回に戻す
    portalAutoOpened = false;
    if (window.__kasugaiLizmapSkipsInitial) {
      // ?lizmap= 起動: 初期プロジェクトは読まず、bootLizmapFromUrl の
      // 変換適用だけを待つ。ここで inspector を触ると変換結果を上書き
      // してしまうため、何も書かずに返す
      setInspectorStatus("Lizmap プロジェクトを読み込んでいます…");
      return;
    }
    const projectId = currentProjectId || "default";
    let staticUrl = currentKascUrl
      || `${projectsBaseUrl(projectId)}kasugai_canvas.kasc`;
    let text = "";
    let src = null;
    try {
      src = await readKascSource(staticUrl);
      text = src.text;
    } catch {}
    if (!text && !currentKascUrl && backendBaseUrl()) {
      // 静的/CDN 配信ページからローカルアプリを検出していると projects/ は
      // ローカルアプリ側へ向く。配信元にのみあるプロジェクトの直リンクでは
      // 404 になるため、プレイヤーエンジン(shared/kasc.js)と同じく配信元側でも探す。
      // HTTP 応答がある場合はバックエンド自体を死んだ扱いにせず、このプロジェクトの
      // 基準URLだけを配信元へ切り替える
      const hostedUrl = `${hostedProjectsBaseUrl(projectId)}kasugai_canvas.kasc`;
      if (hostedUrl !== staticUrl) {
        try {
          const srcHosted = await readKascSource(hostedUrl);
          if (srcHosted.text) {
            src = srcHosted;
            text = srcHosted.text;
            staticUrl = hostedUrl;
            projectBaseOverride = hostedProjectsBaseUrl(projectId);
          }
        } catch {}
      }
    }
    if (src) {
      // ZIP 直読なら baseUrl=kasczip://<id>/ が返り、canvas_data/ 参照はメンバの
      // blob: URL(resolveKascUrl 経由)または fetch シムで解決される
      kascBaseOverride = /^kasczip:/i.test(src.baseUrl || "") ? src.baseUrl : null;
    }
    if (!text && !currentKascUrl) {
      // ?project=<.kascファイル名> は projects/ 直下に存在しない仮ID
      // (?kasc= 読込のファイル名由来。プレイヤーエンジンと同じく、記憶した
      // .kasc URL から ?kasc= モードへ復元する。gsimaps が kasc= を
      // project= へ書き換えたURL・仮エントリ再選択の救済経路)
      const remembered = rememberedKascUrl(projectId);
      if (remembered) {
        try {
          if (/^localfs:/i.test(remembered)) {
            const lf = await import("../shared/localfs.js");
            await lf.pickProjectDir();
            lf.installFetchShim();
          }
          const src2 = await readKascSource(remembered);
          text = src2.text;
          currentKascUrl = remembered;
          kascBaseOverride = /^kasczip:/i.test(src2.baseUrl || "") ? src2.baseUrl : null;
          // 仮エントリをプロジェクト一覧へ再掲する
          void loadProjects();
        } catch {}
      }
    }
    if (!text) {
      // プロジェクト/?kasc= の .kasc が読めないときは空表示にする
      // （内蔵デフォルトへのフォールバックは廃止。既定プロジェクトの正本は
      // projects/default/ で全エンジン・全配布形態に同梱される）
      if (window.kasugaiAuth?.serverKasc) {
        document.querySelector("#inspector-input").value = "";
        applyInspector("");
        setInspectorStatus(t("inspector.status.noKasc"), true);
        return;
      }
      document.querySelector("#inspector-input").value = "";
      applyInspector("");
      setInspectorStatus(t("inspector.status.notFound"), true);
      return;
    }
    // ?kasc= で読んだ .kasc URL を仮ID(ファイル名)と紐付けて記憶する。
    // ?project=<仮ID> 形式のURLからの復元に使う（プレイヤーエンジンの
    // loadKascUrl と同じ記録）
    if (currentKascUrl) {
      try { localStorage.setItem(`kasc:lastProjectUrl:${projectId}`, currentKascUrl); } catch (e) {}
    }
    // エンジン切替の引継ぎ .kasc があれば初期テキストとして使う。
    // ただしファイルが外部更新(QGIS 再エクスポート等)されていた場合は
    // ファイルを優先する(sessionInspectorFor が kascBase 不一致を破棄)
    const swInsp = sessionInspectorFor(switchRestore, text);
    markSessionKascBase(text);
    if (swInsp != null && swInsp !== text) text = swInsp;
    document.querySelector("#inspector-input").value = text;
    applyInspector(text);
    setInspectorStatus(t("inspector.status.loaded"));
  } catch (error) {
    console.error("設定の読み込みに失敗しました。", error);
    setInspectorStatus(t("inspector.status.loadFailed", { error: error instanceof Error ? error.message : error }), true);
  }
}

async function saveInspectorConfig() {
  // 静的サイト構成のためサーバーへの保存は行わない
  // サーバー .kasc 対応の認証方式（cloudflare/cloudrun 系）時のみ保存する
  const auth = window.kasugaiAuth;
  if (!auth || !auth.serverKasc || !auth.token) return;
  const projectId = currentProjectId || "default";
  const rawText = document.querySelector("#inspector-input").value;
  const text = auth.restoreKasc ? auth.restoreKasc(rawText) : rawText;
  const res = await fetch(backendUrl("/api/kasc"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: auth.token, project: projectId, text })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || t("error.saveFailed", { status: res.status }));
  }
  auth.updateKasc?.(projectId, text);
}

// ---- テーマ（theme: 行の可視性プリセット。QGIS マップテーマ相当） ----

// theme: 行の一覧をレイヤーパネル上部のテーマ選択へ反映する。
// theme: 行が無ければセレクト自体を隠す
function updateThemeSelect() {
  fillThemeSelect(document.querySelector("#theme-select"), inspectorThemes, t("theme.selectPrompt"));
}

// テーマ適用: .kasc 行を持つレイヤーの visible を一括更新する。
// inspector テキストの on/off と item.sourceLine/sourceVisible も同期し、
// テキスト⇔地図⇔レイヤー一覧の整合を保つ。.kasc 行を持たない
// 一時レイヤー(inline data 等)はテーマ対象外とする
function applyKascTheme(theme) {
  const show = themeShowSet(theme);
  const all = show == null;
  const items = getOrderedLayerItems().filter(item => item.sourceLine);
  for (const item of items) {
    item.visible = all || kascTitleInTheme(item.sourceTitle || item.title, show);
    item.sourceVisible = item.visible;
  }
  renderLayerList();
  refreshLayers();
  const input = document.querySelector("#inspector-input");
  if (input) {
    const lines = input.value.split(/\r?\n/);
    for (const item of items) {
      const idx = lines.indexOf(item.sourceLine);
      const newLine = rewriteKascLineVisibility(item.sourceLine, show);
      if (idx >= 0) lines[idx] = newLine;
      item.sourceLine = newLine;
    }
    input.value = lines.join("\n");
  }
  // ;style= 付きテーマ: 対象レイヤーの .qml を差し替えて再適用
  applyKascThemeStyles(theme, items);
  // QGIS ライブ連携: テーマ適用を QGIS プロジェクトへ書き戻す
  liveWritebackEntries(getOrderedLayerItems(), { theme: theme?.name });
}

// theme 行の `;style=` 指定でレイヤーの .qml を差し替え、描画中の
// DataSource/Primitive へ即時再適用する。指定が無いレイヤーは
// 元の style= 指定(item.styleUrl)へ戻す。QGIS マップテーマが記録する
// 名前付きスタイルの再現(#63)
async function applyKascThemeStyles(theme, items) {
  const styles = theme?.styles || {};
  const jobs = [];
  for (const item of items) {
    const key = normKascTitle(item.sourceTitle || item.title);
    const rel = styles[key] ?? styles[key.split("/").pop()] ?? null;
    // resolveProjectUrl は ?kasc=(kasczip 含む)・?project=・外部登録の
    // 全経路をカバーする(kascBaseUrl() は ?project= では null になり、
    // document.baseURI へ落ちるとページ基準の誤パスになる)
    const url = rel ? resolveProjectUrl(rel) : item.styleUrl;
    if (!url || item._themeStyleUrl === url) continue;
    item._themeStyleUrl = url;
    jobs.push((async () => {
      let promise = qmlStyleCache.get(url);
      if (!promise) {
        promise = loadQmlStyle(url, fetchStyleText, "cesium").catch(() => null);
        qmlStyleCache.set(url, promise);
      }
      const style = await promise;
      if (!style || !layerState.has(item.id)) return;
      item.qmlStyle = style;
      const entry = vectorDataSources.find(e => e.id === item.id);
      try {
        if (entry) {
          applyQmlStyleToDataSource(entry.ds, style, {
            clamp: !!item._qmlClamp, clampRef: item._qmlClampRef, hiddenSymbols: item.legendHidden,
            opacity: effectiveLayerOpacity(item) });
        } else {
          const target = layerRuntimeTargets.get(item.id);
          if (Cesium.GeoJsonPrimitive && target instanceof Cesium.GeoJsonPrimitive) {
            applyQmlStyleToPrimitive(target, style, item.legendHidden, effectiveLayerOpacity(item));
            refreshPrimitiveDecor(item, target);
          }
        }
      } catch (e) { console.warn("テーマスタイルの適用に失敗:", e); }
    })());
  }
  if (jobs.length) {
    await Promise.all(jobs);
    requestRender();
    renderLayerList();
  }
}

// ---- ビュー(view: 行。表示+スタイル+フィルタ+カメラ+背景を束ねた目的別プリセット) ----

// ビュー適用前の状態を記録する。ビュー解除でこの状態へ戻す
function captureViewSnapshot() {
  const items = new Map();
  for (const item of getOrderedLayerItems()) {
    items.set(item.id, {
      visible: item.visible, sourceVisible: item.sourceVisible,
      where: item.where, query: item.query, sourceLine: item.sourceLine,
    });
  }
  return { items, camera: snapshotCamera() };
}

// ビューのメンバレイヤーか( `*` は全レイヤー)。where/style 適用対象の判定に使う
function viewHasLayer(view, item, show) {
  if (show == null) return true;
  return kascTitleInTheme(item.sourceTitle || item.title, show);
}

// レイヤーに対応するビュー側指定(styles/wheres マップ。フルパス→葉名の順で照合)
function viewSpecFor(view, mapName, item) {
  const map = view?.[mapName] || {};
  const key = normKascTitle(item.sourceTitle || item.title);
  return map[key] ?? map[key.split("/").pop()];
}

// ビュー適用: 表示+フィルタを反映して refreshLayers 1回で再描画し、
// スタイル差替・背景・カメラを後続適用する。初回適用時はスナップショットを取る
async function applyKascView(view) {
  if (!view) return;
  if (!viewSnapshot) viewSnapshot = captureViewSnapshot();
  activeViewName = view.name || null;
  const show = themeShowSet(view);
  const all = show == null;
  const items = getOrderedLayerItems().filter(item => item.sourceLine);
  for (const item of items) {
    item.visible = all || kascTitleInTheme(item.sourceTitle || item.title, show);
    item.sourceVisible = item.visible;
    // ビューのメンバレイヤーは ;where= がなくてもフィルタ解除まで含めて
    // ビュー指定を正とする(スナップショットで解除時に復元される)。
    // ビュー外のレイヤーのフィルタは触らない
    if (viewHasLayer(view, item, show)) {
      const where = viewSpecFor(view, "wheres", item);
      if (item.type === "sql" || item.type === "ogrsql") {
        if (where) console.warn(`view:${view.name}: sql:/ogrsql: レイヤーへの ;where= は未対応です`, item.title);
      } else {
        item.where = where || undefined;
      }
    }
  }
  // 背景地図(base=): タイトル/ID/葉名で照合。none=ベースマップなし、transparent=地表透明
  if (view.base) applyViewBase(view.base);
  renderLayerList();
  refreshLayers();
  // inspector テキストの on/off と where= を同期(テーマ適用と同じ規則。
  // sql: 行はクエリ文字列が本文のため where= フィールドを書かない)
  const input = document.querySelector("#inspector-input");
  if (input) {
    const lines = input.value.split(/\r?\n/);
    for (const item of items) {
      const idx = lines.indexOf(item.sourceLine);
      let newLine = rewriteKascLineVisibility(item.sourceLine, show);
      if (item.type !== "sql" && item.type !== "ogrsql") newLine = rewriteKascLineOpt(newLine, "where", item.where ?? null);
      if (idx >= 0) lines[idx] = newLine;
      item.sourceLine = newLine;
    }
    input.value = lines.join("\n");
  }
  // ;style= 指定レイヤーの .qml 差替(テーマと同じ機構)
  void applyKascThemeStyles(view, items);
  // cam= 指定カメラプリセットへ移動
  if (view.cam) applyViewCam(view.cam, `view:${view.name}`);
  // QGIS ライブ連携: ビュー適用を QGIS プロジェクトへ書き戻す
  liveWritebackEntries(getOrderedLayerItems(), { theme: view?.name });
  updatePortalButton();
}

// view cam=/portal data-cam= 共通: カメラプリセット名で移動
function applyViewCam(name, logPrefix = "data-cam") {
  const preset = cameraPresets.find(p => p.title === name || p.name === name);
  if (preset) preset._extent ? flyToExtent(preset) : flyTo(preset);
  else console.warn(`${logPrefix}: カメラプリセットが見つかりません`, name);
}

// view base=/portal data-base= 共通: 背景地図を名前照合で切替。
// none=ベースマップなし、transparent=地表透明
function applyViewBase(rawName) {
  const name = String(rawName || "").trim();
  if (/^(none|off|なし|ベースマップなし)$/i.test(name)) {
    globeHidden = false;
    selectedBasemap = null;
  } else if (/^(transparent|hide|透明)$/i.test(name)) {
    globeHidden = true;
    selectedBasemap = null;
  } else {
    const basemap = basemaps.find(b => b.id === name || b.title === name || parseLayerTitle(b.title).title === name);
    if (basemap) { globeHidden = false; selectedBasemap = basemap; }
  }
  const select = document.querySelector("#basemap-select");
  if (select) select.value = globeHidden ? "__hide_globe__" : (selectedBasemap?.id || "");
  applyGlobeVisibility();
  updateMapAttribution();
}

// ビュー解除: 適用前スナップショットへ復元する
async function clearKascView() {
  const snap = viewSnapshot;
  activeViewName = null;
  viewSnapshot = null;
  if (!snap) { updatePortalButton(); return; }
  const items = getOrderedLayerItems().filter(item => item.sourceLine);
  const restored = new Set();
  for (const item of items) {
    const s = snap.items.get(item.id);
    if (!s) continue;
    item.visible = s.visible;
    item.sourceVisible = s.sourceVisible;
    item.where = s.where;
    item.query = s.query;
    restored.add(item.sourceTitle || item.title);
  }
  // 表示状態を行へ戻す。復元後の可視レイヤータイトルをセットにして
  // rewriteKascLineVisibility で on/off を書き戻す
  const showSet = new Set();
  for (const item of items) if (item.visible) {
    const n = normKascTitle(item.sourceTitle || item.title);
    showSet.add(n); showSet.add(n.split("/").pop());
  }
  const input = document.querySelector("#inspector-input");
  if (input) {
    const lines = input.value.split(/\r?\n/);
    for (const item of items) {
      const idx = lines.indexOf(item.sourceLine);
      let newLine = rewriteKascLineVisibility(item.sourceLine, showSet);
      if (item.type !== "sql" && item.type !== "ogrsql") newLine = rewriteKascLineOpt(newLine, "where", item.where ?? null);
      if (idx >= 0) lines[idx] = newLine;
      item.sourceLine = newLine;
    }
    input.value = lines.join("\n");
  }
  renderLayerList();
  refreshLayers();
  // テーマ差替スタイルを元の style= 指定へ戻す
  void applyKascThemeStyles({ styles: {} }, items);
  if (snap.camera && Number.isFinite(snap.camera.latitude)) flyTo(snap.camera, 0);
  liveWritebackEntries(getOrderedLayerItems());
  updatePortalButton();
}

// ---- URL ディープリンク(?view=/&feature=/&where=) ----
// ポータル記事・外部台帳から「この箇所を地図で見る」リンクを発行する仕組み(#124)。
// プロジェクト読込後に applyUrlDeepLink で適用する。view= はポータルの
// カード押下と同等(適用後ポータルを閉じる)

// feature=/where= のレイヤー指定を id・タイトル(フルパス/葉名)で照合する
function findDeepLinkLayer(name) {
  const norm = normKascTitle(name);
  return getOrderedLayerItems().find(item =>
    item.id === name || item.title === name || item.sourceTitle === name
    || normKascTitle(item.sourceTitle || item.title) === norm
    || normKascTitle(item.sourceTitle || item.title).split("/").pop() === norm) || null;
}

// feature=/where= の対象となるベクターレイヤー。sql:/ogrsql: は
// フィルタが where 式ではなく SELECT 文全体のため対象外(view: と同じ規則)
function deepLinkVectorLayers() {
  return getOrderedLayerItems().filter(item =>
    item.type !== "sql" && item.type !== "ogrsql"
    && (item.type === "geojson" || item.type === "layer" || vectorDecoders.has(item.type)));
}

// feature=/data-feature の選択ハイライト。一時 GeoJsonDataSource を
// 貼り替えで管理し、インスペクタ再適用や次の指定で置き換える
let deepLinkHighlightDs = null;
async function highlightDeepLinkFeature(feature) {
  if (deepLinkHighlightDs) { viewer.dataSources.remove(deepLinkHighlightDs, true); deepLinkHighlightDs = null; }
  if (!feature?.geometry) return;
  const ds = await Cesium.GeoJsonDataSource.load(
    { type: "FeatureCollection", features: [feature] },
    { stroke: Cesium.Color.ORANGE, fill: Cesium.Color.ORANGE.withAlpha(0.2), strokeWidth: 4, markerColor: Cesium.Color.ORANGE, clampToGround: true });
  deepLinkHighlightDs = ds;
  await viewer.dataSources.add(ds);
  requestRender();
}

// feature=<レイヤ>/<属性>=<値>: 指定レイヤ(省略時は全ベクター)の地物を属性値で
// 検索し、範囲へズーム＋選択ハイライトする。ベクター検索索引と同じく
// クエリ系レイヤーは読み込み済み行しか持たないため対象外
async function applyUrlFeature(spec) {
  const eq = String(spec || "").indexOf("=");
  const lhs = eq >= 0 ? spec.slice(0, eq) : "";
  const slash = lhs.lastIndexOf("/");
  const layerName = slash >= 0 ? lhs.slice(0, slash).trim() : "";
  const attr = (slash >= 0 ? lhs.slice(slash + 1) : lhs).trim();
  const value = eq >= 0 ? spec.slice(eq + 1).trim() : "";
  if (!attr) { console.warn("feature=: <レイヤ>/<属性>=<値> の形式で指定してください", spec); return false; }
  const targets = layerName ? [findDeepLinkLayer(layerName)].filter(Boolean) : deepLinkVectorLayers();
  if (!targets.length) { console.warn("feature=: レイヤーが見つかりません", layerName || spec); return false; }
  for (const item of targets) {
    const dec = vectorDecoders.get(item.type);
    if (isQueryDecoder(dec, item)) continue;
    let fc = null;
    try { fc = await loadVectorSourceCached(item, dec); } catch (e) { console.warn(`feature=: ${item.title} の読み込みに失敗`, e); }
    const hit = (fc?.features || []).find(f => String(f?.properties?.[attr] ?? "") === value);
    if (!hit) continue;
    await highlightDeepLinkFeature(hit);
    const env = geojsonExtent({ type: "FeatureCollection", features: [hit] });
    if (env && (env.east - env.west > 1e-9 || env.north - env.south > 1e-9)) {
      flyToRectangle(env.west, env.south, env.east, env.north);
    } else {
      const c = featureCentroid(hit);
      if (c) void flyToFeature(c[1], c[0]);
      else if (env) void flyToFeature((env.south + env.north) / 2, (env.west + env.east) / 2);
    }
    return true;
  }
  console.warn("feature=: 地物が見つかりません", spec);
  return false;
}

// where=<式>: view: を通さない即席フィルタ。`レイヤ名/式` 形式ならそのレイヤーのみ、
// 裸の式は全ベクターレイヤーへ適用する。適用経路は ⏷フィルタと同じ
// applyLayerQueryFilter(クエリ系は SQL・非クエリ系は where-eval のクライアント評価)
async function applyUrlWhere(spec) {
  const slash = String(spec || "").indexOf("/");
  if (slash > 0) {
    const layer = findDeepLinkLayer(spec.slice(0, slash).trim());
    if (layer) return applyLayerQueryFilter(layer, spec.slice(slash + 1).trim());
  }
  let applied = 0;
  for (const item of deepLinkVectorLayers()) {
    if (await applyLayerQueryFilter(item, spec)) applied++;
  }
  if (!applied) console.warn("where=: 適用できるベクターレイヤーがありません", spec);
  return applied > 0;
}

// 起動時ディープリンク適用。プロジェクト読込(applyInspector)後に呼ぶ。
// view= → where= → feature= の順で適用し、最終カメラは feature= が優先される
async function applyUrlDeepLink() {
  if (!urlDeepLink) return;
  if (urlDeepLink.view) {
    const view = inspectorViews.find(entry => entry.name === urlDeepLink.view);
    if (view) await applyKascView(view);
    else console.warn("view=: ビューが見つかりません", urlDeepLink.view);
  }
  if (urlDeepLink.where) await applyUrlWhere(urlDeepLink.where);
  if (urlDeepLink.feature) await applyUrlFeature(urlDeepLink.feature);
  // ディープリンクの目的地は地図側にあるため、起動時ポータル(open=auto)が
  // 開いていても閉じてリンク先の地物・フィルタを見せる
  closePortal();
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
      applyFeature: spec => applyUrlFeature(spec),
      resolveProject: entry => resolvePortalProject(entry?.name),
      applyProject: entry => switchPortalProject(entry),
      pickLocation: () => pickFormLocation(),
      cancelPick: () => cancelFormPick(),
      getActiveViewName: () => activeViewName,
      getPortalSpec: () => inspectorPortalSpec,
      getPanelTitle: () => inspectorPanelTitle,
      getHtmlSections: () => inspectorHtmlSections,
      getNews: () => inspectorNews,
      getSearches: () => inspectorSearches,
      // search: 行/data-search 属性(#125)の検索・結果適用アダプタ。
      // ベクター検索索引の値索引で絞り込み、候補クリックは feature= と
      // 同じ地物検索+ズーム+選択ハイライト経路へ渡す
      searchIndex: (q, spec) => portalAttrSearch(q, spec),
      applySearchResult: r => applyPortalSearchResult(r),
      getStats: () => inspectorStats,
      // stat: カード(#126)の集計・where= 連動アダプタ。集計はロード済みソース
      // (item.geojsonSource→getLayerGeoJson)を使い、クリックは ⏷フィルタと
      // 同じ applyLayerQueryFilter 経路で where= を適用する(dash: と同仕組み)
      getStatFeatures: name => {
        const it = findDeepLinkLayer(name);
        return (it && getLayerGeoJson(it.id)?.features) || [];
      },
      setStatWhere: (name, where) => {
        const it = findDeepLinkLayer(name);
        return it ? applyLayerQueryFilter(it, where || null) : false;
      },
      getCards: () => inspectorPortalCards,
    });
  }
  return _kascPortal;
}
// form: 行の loc フィールド用位置拾い。ポータルが閉じた状態での
// 地図クリック1回を {lon,lat} で resolve する。ポータル再表示時に
// 呼ばれる cancelFormPick で未確定分を破棄する
let formPickResolve = null;
function pickFormLocation() {
  return new Promise(resolve => { formPickResolve = resolve; });
}
function cancelFormPick() {
  const resolve = formPickResolve;
  formPickResolve = null;
  if (resolve) resolve(null);
}

// ---- ポータル埋め込み検索(#125) ----
// search: 行 / data-search 属性の検索ボックス。ベクター検索索引
// (buildVectorSearchIndex)の値索引から即時絞り込み、候補クリックで
// feature= と同じ地物検索+ズーム+選択ハイライト(applyUrlFeature)へ渡す。
// クエリ系レイヤーは索引対象外(検索は ⏷フィルタ側に一本化)のため候補に出ない
const PORTAL_SEARCH_LIMIT = 50;
async function portalAttrSearch(query, spec) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const targetAll = !spec?.layer || /^all$/i.test(spec.layer);
  if (targetAll) {
    // 検索パネルの「全選択」と同じく、未ロードレイヤーも検索実行時に
    // まとめて読み込んで索引してから絞り込む
    await ensureAllVectorSourcesIndexed();
  } else {
    // 指定レイヤーが未索引ならオンデマンドで読み込んで索引する
    // (検索パネルで未ロードレイヤーを選んだときと同じ経路)
    const item = findDeepLinkLayer(spec.layer);
    if (item && !vectorSearchData?.layers?.[item.id] && !vectorSearchLoadFailed.has(item.id)) {
      try {
        const dec = vectorDecoders.get(item.type);
        const src = await loadVectorSourceCached(item, dec);
        if (src?.features?.length) {
          vectorSearchLoadedSources.set(item.id, src);
          buildVectorSearchIndex();
        }
      } catch (e) { vectorSearchLoadFailed.add(item.id); }
    }
  }
  const data = vectorSearchData;
  if (!data) return [];
  const layerIds = targetAll
    ? Object.keys(data.layers || {})
    : [findDeepLinkLayer(spec.layer)?.id].filter(Boolean);
  const res = [];
  for (const layerId of layerIds) {
    const source = data.layers?.[layerId];
    if (!source) continue;
    const attrs = spec?.attr ? [spec.attr] : (source.attributes || []);
    for (const attr of attrs) {
      for (const val of source.valuesByAttr?.[attr] || []) {
        if (!String(val).toLowerCase().includes(q)) continue;
        const pos = source.featureByAttr?.[attr]?.[val] || null;
        res.push({ layerId, layerTitle: source.title || layerId, attr, value: val, lat: pos?.lat ?? null, lng: pos?.lng ?? null });
        if (res.length >= PORTAL_SEARCH_LIMIT) return res;
      }
    }
  }
  return res;
}

// 検索パネルの結果クリックと同じく、対象レイヤーが非表示なら表示してから
// feature= 経路(applyUrlFeature: 地物検索+範囲ズーム+選択ハイライト)へ渡す。
// 地物を同定できなかった場合は索引の代表点への flyToFeature に留める
async function applyPortalSearchResult(r) {
  if (!r) return;
  const item = (r.layerId && layerState.get(r.layerId)) || findDeepLinkLayer(r.layerTitle || "");
  if (item && !item.visible) {
    item.visible = true;
    if (item.exclusiveGroup) {
      getOrderedLayerItems().forEach(other => {
        if (other !== item && other.group === item.group && other.exclusiveGroup) other.visible = false;
      });
    }
    renderLayerList();
    void refreshLayers();
  }
  const layerName = item ? (item.sourceTitle || item.title || item.id) : (r.layerTitle || "");
  const spec = layerName ? `${layerName}/${r.attr}=${r.value}` : `${r.attr}=${r.value}`;
  const ok = await applyUrlFeature(spec);
  if (!ok && Number.isFinite(r.lat) && Number.isFinite(r.lng)) void flyToFeature(r.lat, r.lng);
}

const portalAvailable = () => kascPortal().available();
const updatePortalButton = () => kascPortal().updateButton();
const updatePortalUI = () => kascPortal().update();
const openPortal = () => kascPortal().open();
const closePortal = () => kascPortal().close();

// 現在のカメラ位置をビュー状態{longitude,latitude,height,pitch,heading}で返す
function currentCameraView() {
  const c = Cesium.Cartographic.fromCartesian(viewer.camera.position);
  if (!c) return null;
  return {
    longitude: Cesium.Math.toDegrees(c.longitude),
    latitude: Cesium.Math.toDegrees(c.latitude),
    height: c.height,
    pitch: Cesium.Math.toDegrees(viewer.camera.pitch),
    heading: Cesium.Math.toDegrees(viewer.camera.heading),
  };
}

// project: カード/data-project の遷移先解決(#130)。
// id → 群マニフェスト(kascLinkedUrls) → 記憶済み .kasc(rememberedKascUrl) →
// プロジェクトマニフェスト(projectDefinitions) の id/タイトルの順で解決する。
// http(s):/localfs:/kasczip: の .kasc 直URLはそのまま ?kasc= として使う
function resolvePortalProject(rawTarget) {
  const target = String(rawTarget || "").trim();
  if (!target) return null;
  if (/^(https?:\/\/|localfs:|kasczip:)/i.test(target)) {
    const name = decodeURIComponent(target.split("/").pop() || target).replace(/\.kasc$/i, "") || target;
    return { id: name, kascUrl: target, title: name };
  }
  const linked = kascLinkedUrls.get(target);
  if (linked) return { id: target, kascUrl: linked, title: projectDefinitions.get(target)?.title || target };
  const remembered = rememberedKascUrl(target);
  if (remembered) return { id: target, kascUrl: remembered, title: projectDefinitions.get(target)?.title || target };
  const byId = projectDefinitions.get(target);
  if (byId) return { id: target, kascUrl: null, title: byId.title || target };
  for (const [id, def] of projectDefinitions) {
    if (def?.title === target) return { id, kascUrl: kascLinkedUrls.get(id) || null, title: def.title };
  }
  return null;
}

// project: カード/data-project の押下でプロジェクトを切り替える(#130)。
// keep= に無い項目は移動先の既定へ戻る: cam 未指定なら先頭 cam: プリセットへ
// 移動(なければ現位置のまま)、base 未指定なら移動先の既定背景。
// ポータルは開いたままにして移動先のポータルへ連続して遷移できるようにする
// (移動先が portal:off なら閉じる)
async function switchPortalProject(entry) {
  const resolved = resolvePortalProject(entry?.name);
  if (!resolved) {
    console.warn(`project: プロジェクトを解決できません: ${entry?.name}`);
    return false;
  }
  const keep = new Set(String(entry?.keep || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean));
  const savedCamera = keep.has("cam") ? currentCameraView() : null;
  const savedBase = keep.has("base")
    ? (globeHidden ? "transparent" : (selectedBasemap?.id || selectedBasemap?.title || "none"))
    : null;
  await switchProjectInPlace(resolved.id, resolved.kascUrl);
  if (savedCamera) flyTo(savedCamera, 0);
  else if (cameraPresets[0]) cameraPresets[0]._extent ? flyToExtent(cameraPresets[0]) : flyTo(cameraPresets[0]);
  if (savedBase != null) applyViewBase(savedBase);
  if (!kascPortal().available()) kascPortal().close();
  return true;
}

// ---- ダッシュボード(dash: 行の地図連動集計ビュー #123) ----
// UI 構築は shared/dashboard.js へ共通化。ここでは宣言 getter と
// レイヤーアダプタ(地物取得・where= 適用・地物フォーカス)を束ねる

let _kascDash = null;
function kascDash() {
  if (!_kascDash) {
    _kascDash = createKascDashboard({
      t,
      getDashSpecs: () => inspectorDashSpecs,
      listLayers: () => getOrderedLayerItems()
        .filter(i => i.type === "geojson" || i.type === "layer" || vectorDecoders.has(i.type))
        .map(i => ({ id: i.id, title: i.title })),
      getFeatures: id => (getLayerGeoJson(id)?.features) || [],
      getLayerWhere: id => {
        const it = getOrderedLayerItems().find(i => i.id === id || i.title === id);
        return it?.where || null;
      },
      // グラフ選択 → レイヤーの where= へ反映(⏷フィルタと同じ applyLayerQueryFilter 経路。
      // 非クエリ系は where-eval のクライアント評価、クエリ系は再クエリで地図が絞り込まれる)
      setLayerWhere: (id, where) => {
        const it = getOrderedLayerItems().find(i => i.id === id || i.title === id);
        return it ? applyLayerQueryFilter(it, where || null) : false;
      },
      focusFeature: feature => {
        const c = featureCentroid(feature);
        if (c) void flyToFeature(c[1], c[0]);
      },
    });
  }
  return _kascDash;
}

function updateInspectorFromLayerOrder() {
  const input = document.querySelector("#inspector-input");
  if (!input) return;
  const lines = input.value.split(/\r?\n/);
  const layerLineIndices = [];
  lines.forEach((line, index) => {
    const separator = line.indexOf(":");
    if (separator < 0) return;
    const layerType = line.slice(0, separator).toLowerCase().trim();
    if (["xyz", "3dtiles", "geojson", "layer", "image", "model"].includes(layerType) || isGeoTiffType(layerType) || vectorDecoders.has(layerType)) layerLineIndices.push(index);
  });
  const orderedSourceLines = layerOrder.map(id => layerState.get(id)?.sourceLine).filter(Boolean);
  if (layerLineIndices.length !== orderedSourceLines.length) return;
  layerLineIndices.forEach((index, i) => { lines[index] = orderedSourceLines[i]; });
  input.value = lines.join("\n");
}

async function persistLayerOrder() {
  updateInspectorFromLayerOrder();
  await saveInspectorConfig();
}

function setInspectorStatus(message, isError = false) {
  const status = document.querySelector("#inspector-status");
  status.textContent = message;
  status.style.color = isError ? "#a82020" : "";
}

function flyTo(options = {}, duration = null) {
  const latitude = Number(options.latitude);
  const longitude = Number(options.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
  if (resolvingInitialCamera) cameraTouchedWhileResolving = true;
  let height = Number(options.height);
  if (!Number.isFinite(height)) height = DEFAULT_VIEW.height;
  const ssec = viewer.scene.screenSpaceCameraController;
  const pitchInput = Number(options.pitch) || 0;
  let pitchDeg = ssec.enableTilt ? Math.min(90, pitchInput) : -90;
  if (ssec.enableTilt && pitchDeg < -85) {
    pitchDeg = -84.99;
  }
  const pitch = pitchDeg * Math.PI / 180;
  const heading = (Number(options.heading) || 0) * Math.PI / 180;
  const destination = Cesium.Cartesian3.fromDegrees(longitude, latitude, height);
  const orientation = { heading, pitch, roll: 0 };
  if (duration === 0) {
    viewer.camera.setView({ destination, orientation });
    return;
  }
  const flight = { destination, orientation };
  if (Number.isFinite(duration)) {
    flight.duration = duration;
  } else {
    // Google Earth 風: 距離に応じて時間を伸ばし、一度ズームアウトしてから降下する弧を描く
    const distance = Cesium.Cartesian3.distance(viewer.camera.position, destination);
    flight.duration = Math.min(7, 1.0 + Math.log2(1 + distance / 1000) * 0.35);
    if (distance > 20000) {
      const currentHeight = Cesium.Cartographic.fromCartesian(viewer.camera.position).height;
      const peak = Math.min(distance * 0.6, 4000000);
      if (peak > Math.max(currentHeight, height)) flight.maximumHeight = peak;
    }
  }
  viewer.camera.flyTo(flight);
}

// bookmark: 由来の範囲プリセット(_extent 保持)へ移動する。height 近似ではなく
// extent そのものへフレームするため、範囲フィットを使う他エンジンと同一の表示になる
function flyToExtent(cam) {
  const e = cam._extent;
  if (resolvingInitialCamera) cameraTouchedWhileResolving = true;
  const rect = Cesium.Rectangle.fromDegrees(e.west, e.south, e.east, e.north);
  const ssec = viewer.scene.screenSpaceCameraController;
  viewer.camera.flyTo({
    destination: rect,
    orientation: {
      heading: Cesium.Math.toRadians(Number(cam.heading) || 0),
      pitch: Cesium.Math.toRadians(ssec.enableTilt ? -84.99 : -90),
      roll: 0,
    },
  });
}

// 検索座標の地形標高を事前に読み込んで返す（未読み込みタイルもダウンロードする）
async function sampleGroundHeight(lat, lng) {
  const carto = Cesium.Cartographic.fromDegrees(lng, lat);
  // 1. sampleTerrainMostDetailed で対象タイルを事前ダウンロードして正確な標高を得る
  try {
    if (viewer.terrainProvider && !(viewer.terrainProvider instanceof Cesium.EllipsoidTerrainProvider)) {
      const [result] = await Cesium.sampleTerrainMostDetailed(viewer.terrainProvider, [carto]);
      if (result && Number.isFinite(result.height)) return result.height;
    }
  } catch (e) { /* 取得失敗時は読み込み済みタイルにフォールバック */ }
  // 2. フォールバック: 読み込み済みタイルから取得
  try {
    const sampled = viewer.scene.globe.getHeight(carto);
    if (Number.isFinite(sampled)) return sampled;
  } catch (e) { /* ignore */ }
  return 0;
}

// 目的の座標（ピッチ-90で真下に見える地点）が画面中央に来るように、
// ピッチ・高さ・方位からカメラ位置を後退補正して flyTo する。
// height / pitch / heading を省略した場合は現在のカメラの値を使う
async function flyToFeature(lat, lng, options = {}) {
  const cartographic = Cesium.Cartographic.fromCartesian(viewer.camera.position);
  const currentHeight = cartographic ? cartographic.height : DEFAULT_VIEW.height;
  const currentPitchDeg = viewer.camera.pitch * 180 / Math.PI;
  const currentHeadingDeg = viewer.camera.heading * 180 / Math.PI;
  const height = Number.isFinite(options.height) ? options.height : currentHeight;
  let pitchDeg = Number.isFinite(options.pitch) ? options.pitch : currentPitchDeg;
  const headingDeg = Number.isFinite(options.heading) ? options.heading : currentHeadingDeg;

  // flyTo 側のピッチ補正と同じ値を先に適用して距離計算のズレを防ぐ
  const ssec = viewer.scene.screenSpaceCameraController;
  if (!ssec.enableTilt) pitchDeg = -90;
  else if (pitchDeg < -85) pitchDeg = -84.99;

  let cameraLat = lat;
  let cameraLng = lng;
  const pitchRad = Math.abs(pitchDeg) * Math.PI / 180;
  // 真下(-90°)に近い場合は補正不要
  if (Math.abs(pitchDeg) < 89 && pitchRad > 0.01) {
    // 検索座標の地形標高を事前読み込みし、地面からの相対高さで後退距離を計算する
    const groundHeight = await sampleGroundHeight(lat, lng);
    const relativeHeight = Math.max(0, height - groundHeight);
    const distance = relativeHeight / Math.tan(pitchRad);
    const headingRad = headingDeg * Math.PI / 180;
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos(lat * Math.PI / 180);
    cameraLat = lat - (distance * Math.cos(headingRad)) / metersPerDegLat;
    cameraLng = lng - (distance * Math.sin(headingRad)) / (metersPerDegLng || 1);
  }
  flyTo({ latitude: cameraLat, longitude: cameraLng, height, pitch: pitchDeg, heading: headingDeg });
}

// 現在カメラを {latitude,longitude,height,pitch,heading} で取り出す（表示履歴・プリセット用）
function snapshotCamera() {
  const c = Cesium.Cartographic.fromCartesian(viewer.camera.position);
  if (!c) return null;
  return {
    latitude: c.latitude * 180 / Math.PI,
    longitude: c.longitude * 180 / Math.PI,
    height: c.height,
    pitch: viewer.camera.pitch * 180 / Math.PI,
    heading: viewer.camera.heading * 180 / Math.PI,
  };
}

function sameCameraView(a, b) {
  return a && b
    && Math.abs(a.latitude - b.latitude) < 1e-7
    && Math.abs(a.longitude - b.longitude) < 1e-7
    && Math.abs(a.height - b.height) < 0.5
    && Math.abs(a.pitch - b.pitch) < 0.01
    && Math.abs(a.heading - b.heading) < 0.01;
}

// 矩形(west,south,east,north 度)へフレームする。矩形ズーム・AI ツール共用
function flyToRectangle(west, south, east, north) {
  if (![west, south, east, north].every(Number.isFinite)) return false;
  const rect = Cesium.Rectangle.fromDegrees(
    Math.min(west, east), Math.max(-90, Math.min(90, Math.min(south, north))),
    Math.max(west, east), Math.max(-90, Math.min(90, Math.max(south, north))));
  if (rect.width <= 0 || rect.height <= 0) return false;
  const ssec = viewer.scene.screenSpaceCameraController;
  viewer.camera.flyTo({
    destination: rect,
    orientation: {
      heading: viewer.camera.heading,
      pitch: Cesium.Math.toRadians(ssec.enableTilt ? -84.99 : -90),
      roll: 0,
    },
  });
  return true;
}

function extractLineStringCoordinates(geojson) {
  if (!geojson || typeof geojson !== "object") return [];
  const coords = [];
  const collect = (obj) => {
    if (!obj || typeof obj !== "object") return;
    if (obj.type === "LineString") {
      if (Array.isArray(obj.coordinates)) coords.push(...obj.coordinates);
    } else if (obj.type === "MultiLineString") {
      (obj.coordinates || []).forEach(line => { if (Array.isArray(line)) coords.push(...line); });
    } else if (obj.type === "Feature") {
      collect(obj.geometry);
    } else if (obj.type === "FeatureCollection" || Array.isArray(obj.features)) {
      (obj.features || []).forEach(collect);
    } else if (obj.type === "GeometryCollection" || Array.isArray(obj.geometries)) {
      (obj.geometries || []).forEach(collect);
    }
  };
  collect(geojson);
  return coords.filter(c => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]));
}

function buildFlyPath(rawCoords) {
  if (!rawCoords.length) return { points: [], distances: [] };
  const points = rawCoords.map(([lng, lat, alt = 0]) => ({ longitude: lng, latitude: lat, altitude: alt, terrain: 0 }));
  const distances = [0];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = (b.longitude - a.longitude) * 111320 * Math.cos((a.latitude + b.latitude) * Math.PI / 360);
    const dy = (b.latitude - a.latitude) * 111320;
    const dz = (b.altitude - a.altitude);
    const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0;
    distances.push(distances[distances.length - 1] + segLen);
  }
  return { points, distances };
}

// LineString 座標列（[lng,lat,...] の配列）の総距離(m)を概算する
function flyPathRouteDistance(coords) {
  let dist = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const dx = (coords[i + 1][0] - coords[i][0]) * 111320 * Math.cos((coords[i][1] + coords[i + 1][1]) * Math.PI / 360);
    const dy = (coords[i + 1][1] - coords[i][1]) * 111320;
    dist += Math.sqrt(dx * dx + dy * dy);
  }
  return dist;
}

// GeoJSON properties.fly に保存された飛行設定（addFlyPath が埋め込む）を
// flyPaths エントリへ復元する。リロード後も速度・ピッチ・ループ等が維持される
function applyFlySettingsFromGeoJson(text, entry) {
  try {
    const geojson = JSON.parse(text);
    const fly = geojson?.properties?.fly;
    if (!fly || typeof fly !== "object") {
      // fly設定を持たない旧形式の生成ルート（flyRoute生成物）は距離ベースの
      // 自動プロファイルで速度を補う。手描きルートは従来どおり既定値のまま
      const isGenerated = geojson?.properties?.source === "flyRoute" || geojson?.properties?.heightReference === "MSL";
      if (isGenerated && entry && Number.isFinite(entry.speed)) {
        const profile = flyRouteAutoProfile(flyPathRouteDistance(extractLineStringCoordinates(geojson)));
        if (profile && Number.isFinite(profile.speed)) entry.speed = profile.speed;
      }
      return;
    }
    if (Number.isFinite(fly.speed) && fly.speed > 0) entry.speed = fly.speed;
    if (Number.isFinite(fly.height)) entry.height = fly.height;
    if (Number.isFinite(fly.pitch)) entry.pitch = fly.pitch;
    if (Number.isFinite(fly.step) && fly.step > 0) entry.step = fly.step;
    if (fly.loop !== undefined) entry.loop = !!fly.loop;
    if (fly.view === "center" || fly.view === "camera") entry.view = fly.view;
  } catch (e) { /* 不正なJSONは既定値のまま */ }
}

async function loadFlyGeoJson(url) {
  let text;
  if (typeof url === "string" && url.startsWith("route:")) {
    // IndexedDB の描画ルートを参照（fly_geojson: 名 | route:ルート名）
    const name = decodeURIComponent(url.slice(6));
    text = window._routeStoreGet ? await window._routeStoreGet(currentProjectId || "default", name) : null;
    if (text == null) throw new Error(t("error.routeNotFound", { name }));
  } else {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    text = await response.text();
  }
  const geojson = JSON.parse(text);
  const rawCoords = extractLineStringCoordinates(geojson);
  if (!rawCoords.length) throw new Error(t("error.noLineString"));
  return { ...buildFlyPath(rawCoords), properties: geojson.properties || {} };
}

function buildFlyPathLinePositions(coords) {
  // ルートラインは GeoJSON 本来の高さ（標高 + ルート高度）で描画する
  return coords.map(c => Cesium.Cartesian3.fromDegrees(c.longitude, c.latitude, c.altitude + (c.terrain || 0)));
}

function getFlyPathLinePositions() {
  return flyPathLinePositions;
}

// 候補の中から参照地点（前の経由地やカメラ位置）に最も近いものを選ぶ。
// 同名の遠方地点への誤ヒットを減らすためのヒューリスティック
function pickNearestLocation(items, ref) {
  const valid = (items || []).filter(item => Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
  if (!ref || !Number.isFinite(ref.latitude) || valid.length < 2) return valid[0] || null;
  let best = valid[0];
  let bestDist = Infinity;
  const cos = Math.cos(ref.latitude * Math.PI / 180);
  for (const item of valid) {
    const dx = (item.longitude - ref.longitude) * cos;
    const dy = item.latitude - ref.latitude;
    const d = dx * dx + dy * dy;
    if (d < bestDist) { bestDist = d; best = item; }
  }
  return best;
}

// flyRoute ツール用: waypoint 指定を緯度経度へ解決する。
// {latitude,longitude,height?} はそのまま、{feature:"地物名"} は読込済みベクトルデータを
// vectorSearch で検索（見つからなければジオコーディングにフォールバック）、
// {query:"地名・住所"}/{name:"..."} は searchLocation でジオコーディングする。
// ref を渡すと複数候補から最も近い地点を選ぶ
async function resolveFlyRouteWaypoint(waypoint, provider, ref = null) {
  if (!waypoint || typeof waypoint !== "object") return null;
  const lat = Number(waypoint.latitude);
  const lng = Number(waypoint.longitude);
  const agl = Number(waypoint.height);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { latitude: lat, longitude: lng, agl, label: String(waypoint.name || waypoint.label || `${lat},${lng}`) };
  }
  const featureQuery = waypoint.feature ? String(waypoint.feature) : null;
  if (featureQuery) {
    const hit = pickNearestLocation(window.kasugaiApi.vectorSearch(featureQuery), ref);
    if (hit) return { latitude: hit.latitude, longitude: hit.longitude, agl, label: featureQuery };
  }
  const query = waypoint.query ? String(waypoint.query) : (waypoint.name ? String(waypoint.name) : featureQuery);
  if (query) {
    const items = await window.kasugaiApi.searchLocation(query, provider).catch(() => []);
    const hit = pickNearestLocation(items, ref);
    if (hit) return { latitude: hit.latitude, longitude: hit.longitude, agl, label: hit.title || query };
  }
  return null;
}

// 経由地間を直線補間して密なルート点列を作る（飛行を滑らかにし地形サンプリングを密にするため）
function densifyFlyRoutePoints(points, spacingMeters) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = (b.longitude - a.longitude) * 111320 * Math.cos((a.latitude + b.latitude) * Math.PI / 360);
    const dy = (b.latitude - a.latitude) * 111320;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.max(1, Math.ceil(segLen / spacingMeters));
    for (let j = 0; j < steps; j++) {
      const s = j / steps;
      out.push({
        latitude: a.latitude + (b.latitude - a.latitude) * s,
        longitude: a.longitude + (b.longitude - a.longitude) * s,
        agl: a.agl + (b.agl - a.agl) * s,
      });
    }
  }
  out.push({ latitude: points[points.length - 1].latitude, longitude: points[points.length - 1].longitude, agl: points[points.length - 1].agl });
  return out;
}

// flyRoute 用: ルート総距離に応じた既定の地上高・速度を返す。
// 短距離は低空低速、長距離は戦闘機並み（高度約10km・2000km/h）の高空高速
function flyRouteAutoProfile(totalMeters) {
  if (!Number.isFinite(totalMeters) || totalMeters < 0) return { agl: 300, speed: 200 };
  if (totalMeters < 2000) return { agl: 50, speed: 80 };
  if (totalMeters < 20000) return { agl: 300, speed: 200 };
  if (totalMeters < 100000) return { agl: 800, speed: 400 };
  if (totalMeters < 500000) return { agl: 3000, speed: 1000 };
  return { agl: 10000, speed: 2000 };
}

// ルート点列の地形標高を一括サンプリングする。
// 取得タイル数は距離に比例するためレベルは距離で適応させる（短距離は精密・長距離は粗く。
// 高高度で飛ぶ長距離ほど細かい地形は不要）。失敗時は読み込み済みタイルにフォールバック
async function sampleRouteTerrain(points, totalMeters = 0) {
  const provider = viewer.terrainProvider;
  const level = totalMeters < 20000 ? 13 : totalMeters < 200000 ? 12 : 11;
  if (provider && !(provider instanceof Cesium.EllipsoidTerrainProvider) && typeof Cesium.sampleTerrain === "function") {
    try {
      const cartos = points.map(p => Cesium.Cartographic.fromDegrees(p.longitude, p.latitude));
      const sampled = await Cesium.sampleTerrain(provider, level, cartos);
      return sampled.map(c => (c && Number.isFinite(c.height)) ? c.height : null);
    } catch (e) { /* フォールバックへ */ }
  }
  return points.map(p => {
    try {
      const h = viewer.scene.globe.getHeight(Cesium.Cartographic.fromDegrees(p.longitude, p.latitude));
      return Number.isFinite(h) ? h : null;
    } catch (e) { return null; }
  });
}

function updateUrlFromCamera() {
  const c = Cesium.Cartographic.fromCartesian(viewer.camera.position);
  const lon = Number(c.longitude * 180 / Math.PI).toFixed(6);
  const lat = Number(c.latitude * 180 / Math.PI).toFixed(6);
  const pitch = Number(viewer.camera.pitch * 180 / Math.PI).toFixed(2);
  const heading = Number(viewer.camera.heading * 180 / Math.PI).toFixed(2);
  const height = Number(c.height).toFixed(1);
  const params = new URLSearchParams(window.location.search);
  ["latitude", "longitude", "height", "zoom", "pitch", "heading"].forEach(key => params.delete(key));
  if (currentKascUrl) { params.set("kasc", currentKascUrl); params.delete("project"); }
  else if (currentProjectId) params.set("project", currentProjectId);
  const hashParams = new URLSearchParams();
  hashParams.set("latitude", lat);
  hashParams.set("longitude", lon);
  hashParams.set("height", height);
  // 正典は完全 Cesium 規約(latitude/longitude/height/pitch/heading)のみ。
  // zoom は書かない — 2D エンジンが読み込み時に height から換算する
  hashParams.set("pitch", pitch);
  hashParams.set("heading", heading);
  const search = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}#${hashParams.toString()}`);
}

function updateCameraInputs() {
  const cartographic = Cesium.Cartographic.fromCartesian(viewer.camera.position);
  document.querySelector("#camera-latitude").value = Number(cartographic.latitude * 180 / Math.PI).toFixed(6);
  document.querySelector("#camera-longitude").value = Number(cartographic.longitude * 180 / Math.PI).toFixed(6);
  document.querySelector("#camera-height").value = Number(cartographic.height).toFixed(1);
  document.querySelector("#camera-pitch").value = Number(viewer.camera.pitch * 180 / Math.PI).toFixed(2);
  document.querySelector("#camera-heading").value = Number(viewer.camera.heading * 180 / Math.PI).toFixed(2);
  const compass = document.querySelector("#compass-button");
  if (compass) compass.style.transform = `rotateZ(${-viewer.camera.heading * 180 / Math.PI}deg)`;
  updateUrlFromCamera();
}

function openGoogleEarth() {
  try {
    const cartographic = Cesium.Cartographic.fromCartesian(viewer.camera.position);
    if (!cartographic || !Number.isFinite(cartographic.latitude) || !Number.isFinite(cartographic.longitude)) return;
    const cameraLat = cartographic.latitude * 180 / Math.PI;
    const cameraLng = cartographic.longitude * 180 / Math.PI;
    const height = Math.max(0, Number(cartographic.height) || 0);
    const headingRad = viewer.camera.heading;
    const pitchRad = viewer.camera.pitch;

    const tiltRad = Math.max(0, Math.min(Math.PI / 2, pitchRad + Math.PI / 2));
    const tiltDeg = tiltRad * 180 / Math.PI;
    const headingDeg = ((headingRad * 180 / Math.PI) % 360 + 360) % 360;

    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos(cameraLat * Math.PI / 180);
    let targetLat = cameraLat;
    let targetLng = cameraLng;
    let distance = height;
    if (tiltRad > 0.01) {
      const horizontalDistance = height * Math.tan(tiltRad);
      targetLat = cameraLat + (horizontalDistance * Math.cos(headingRad)) / metersPerDegLat;
      targetLng = cameraLng + (horizontalDistance * Math.sin(headingRad)) / (metersPerDegLng || 1);
      distance = height / Math.cos(tiltRad);
    }

    const url = `https://earth.google.com/web/@${targetLat.toFixed(6)},${targetLng.toFixed(6)},0a,${distance.toFixed(2)}d,35y,${headingDeg.toFixed(1)}h,${tiltDeg.toFixed(1)}t,0r`;
    window.open(url, "_blank");
  } catch (error) {
    console.error("Google Earth 連携エラー:", error);
  }
}

function renderBasemapSelector() {
  const select = document.querySelector("#basemap-select");
  select.replaceChildren();
  const none = document.createElement("option");
  none.value = "";
  none.textContent = t("basemap.none");
  none.selected = !globeHidden && !selectedBasemap;
  select.append(none);
  const hideGlobe = document.createElement("option");
  hideGlobe.value = "__hide_globe__";
  hideGlobe.textContent = t("basemap.transparent");
  hideGlobe.selected = globeHidden;
  select.append(hideGlobe);
  // タイトルの "グループ/名前" 階層は optgroup でグループ化表示する
  // (QGIS エクスポートのベースマップグループ配下サブグループ等)。
  // optgroup があれば select を折りたたみ可能なリスト UI へ置き換える
  appendGroupedTitleOptions(select, basemaps, (basemap, leafTitle) => {
    const option = document.createElement("option");
    option.value = basemap.id;
    option.textContent = leafTitle;
    if (basemap.id === selectedBasemap?.id) option.selected = true;
    return option;
  });
  syncBasemapList(select, {
    expandAll: t("basemap.expandAll"),
    collapseAll: t("basemap.collapseAll"),
  });
}

// CAM / QGIS-XML の2系統。各見出しにその形式の保存・読込ボタンを置く
const CAM_PRESET_GROUPS = [
  { key: "CAM", match: p => !p.bookmark, file: "#cams-import-cam-file",
    onSave: items => downloadKascCamLines(items) },
  { key: "QGIS-XML", match: p => !!p.bookmark, file: "#cams-import-file",
    onSave: items => downloadQgisBookmarksXml(items) },
];
function renderPresets() {
  const container = document.querySelector("#camera-presets");
  container.replaceChildren();
  for (const g of CAM_PRESET_GROUPS) {
    const head = document.createElement("div");
    head.className = "cam-group-label";
    head.append(document.createTextNode(g.key));
    const save = document.createElement("button");
    save.type = "button";
    save.textContent = "保存";
    save.addEventListener("click", () => g.onSave(cameraPresets.filter(g.match)));
    const load = document.createElement("button");
    load.type = "button";
    load.textContent = "読込";
    load.addEventListener("click", () => document.querySelector(g.file)?.click());
    head.append(save, load);
    container.append(head);
    cameraPresets.forEach((preset, index) => {
      if (!g.match(preset)) return;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = preset.title;
      button.dataset.preset = String(index);
      button.classList.add("preset-button");
      if (preset.bookmark) button.classList.add("bm-btn");
      button.addEventListener("click", () => preset._extent ? flyToExtent(preset) : flyTo(preset));
      container.append(button);
    });
  }
}

// bookmark: 行の QGIS ブックマーク XML を読み込み、カメラプリセットへ追加する。
// applyInspector は同期関数のため、パース時に収集した specs をここで非同期解決する。
// 再適用で specs が入れ替わった場合は古いロード結果を捨てる(seq 管理)
async function loadInspectorBookmarks(specs) {
  const seq = ++bookmarkLoadSeq;
  if (!specs.length) return;
  const resolved = specs.map(spec => ({ ...spec, url: resolveProjectUrl(spec.url) }));
  const cams = await loadKascBookmarks(resolved, "");
  if (seq !== bookmarkLoadSeq || !cams.length) return;
  cameraPresets.push(...cams);
  renderPresets();
}

function getOrderedLayerItems() {
  return layerOrder.map(id => layerState.get(id)).filter(Boolean);
}

function getGroupLayerIds(groupKey) {
  const [groupName, exclusive] = groupKey.split("|");
  return getOrderedLayerItems()
    .filter(layer => (layer.group || "") === groupName && (layer.exclusiveGroup ? "exclusive" : "regular") === exclusive)
    .map(layer => layer.id);
}

// レイヤー一覧の📍ボタン/エージェント用: レイヤー全体が画面に収まるようカメラを移動する。
// 非表示レイヤーは未ロードの場合があるため、表示してからフォーカスする。
// 実行時オブジェクトは refreshLayers() で layerRuntimeTargets に登録される
async function focusLayer(layer) {
  if (!layer) return false;
  if (!layerRuntimeTargets.has(layer.id) && !layer.dataSource && !layer.visible) {
    layer.visible = true;
    if (layer.exclusiveGroup) {
      getOrderedLayerItems().forEach(other => {
        if (other !== layer && other.group === layer.group && other.exclusiveGroup) other.visible = false;
      });
    }
    renderLayerList();
    await refreshLayers();
  }
  let target = layerRuntimeTargets.get(layer.id) || layer.dataSource || null;
  // XYZタイルは範囲情報を持たないため、ImageryLayer未生成時は全世界表示にフォールバックする
  // (bbox= 指定時はその範囲へ flyTo する)
  if (!target && (layer.type === "tile" || layer.type === "mvt" || layer.type === "pmtiles")) {
    target = layer.bbox
      ? Cesium.Rectangle.fromDegrees(...layer.bbox)
      : Cesium.Rectangle.clone(Cesium.Rectangle.MAX_VALUE);
  }
  if (!target) return false;
  // GeoJsonPrimitive は flyTo の対象外なので内部の Buffer コレクションへフォーカスする
  if (Cesium.GeoJsonPrimitive && target instanceof Cesium.GeoJsonPrimitive) {
    const inner = target.polygons || target.polylines || target.points;
    if (inner) target = inner;
  }
  try {
    return await viewer.flyTo(target, { duration: 2 });
  } catch (error) {
    if (target.boundingSphere) {
      try {
        viewer.camera.flyToBoundingSphere(target.boundingSphere, { duration: 2 });
        return true;
      } catch (e) { /* ignore */ }
    }
    console.warn("レイヤーへのフォーカスに失敗しました:", layer.title, error);
    return false;
  }
}

function renderLayerList() {
  const list = document.querySelector("#layer-list");
  const groupedLayers = new Map();
  getOrderedLayerItems().forEach(layer => {
    // list=off 付きレイヤは標準タブに出さない(地図には描画される)
    if (layer.opts?.list === "off") return;
    const group = layer.group || "";
    const key = `${group}|${layer.exclusiveGroup ? "exclusive" : "regular"}`;
    if (!groupedLayers.has(key)) groupedLayers.set(key, { group, exclusive: !!layer.exclusiveGroup, layers: [] });
    groupedLayers.get(key).layers.push(layer);
  });
  list.innerHTML = [...groupedLayers.values()].map(({ group, exclusive, layers }) => {
    const groupKey = `${group}|${exclusive ? "exclusive" : "regular"}`;
    const groupId = `layer-group-${[...groupKey].map(character => character.charCodeAt(0).toString(16)).join("")}`;
    const groupInputId = `${groupId}-checkbox`;
    const groupChecked = layers.some(layer => layer.visible);
    return `
    <section class="layer-group${group ? " grouped" : ""}${exclusive ? " exclusive" : ""}" data-group-key="${escapeHtml(groupKey)}">
      ${group ? `<div class="layer-group-title" draggable="true"><button class="layer-group-toggle" type="button" aria-label="${t("layer.groupToggle")}" aria-expanded="${expandedLayerGroups.has(groupKey)}">${expandedLayerGroups.has(groupKey) ? "▾" : "▸"}</button><input id="${groupInputId}" class="layer-group-checkbox" type="${exclusive ? "radio" : "checkbox"}" ${exclusive ? `name="${escapeHtml(groupInputId)}"` : ""} data-group-key="${escapeHtml(groupKey)}" ${groupChecked ? "checked" : ""}><label class="layer-group-label" for="${groupInputId}">${escapeHtml(group)}</label>${exclusive ? `<small class="exclusive-badge">${t("layer.exclusive")}</small>` : ""}</div>` : ""}
      <div class="layer-group-children" id="${groupId}"${group && !expandedLayerGroups.has(groupKey) ? " hidden" : ""}>
        ${layers.map((layer, index) => {
          const inputId = `${groupId}-layer-${index}`;
          // ⏷ は where= を評価できるベクター全型に出す(クエリ系は SQL 再クエリ、
          // geojson: 等は where-eval のクライアント評価)。entities(プラグイン所有)は対象外
          const filterButton = (layer.type === "geojson" || layer.type === "layer" || vectorDecoders.has(layer.type))
            ? `<button class="layer-filter" type="button" data-layer-id="${escapeHtml(layer.id)}" title="${escapeHtml(t("layer.filter"))}" aria-label="${escapeHtml(t("layer.filter"))}">⏷</button>`
            : "";
          const limitBadge = layer.entityLimited
            ? `<small class="entity-limit-badge" title="${escapeHtml(t("layer.entityLimited", { shown: layer.entityLimited.shown, total: layer.entityLimited.total }))}">${layer.entityLimited.shown}/${layer.entityLimited.total}</small>`
            : "";
          // FlatGeobuf ヘッダメタ(件数/索引有無/CRS/列)をホバーで見るバッジ。
          // 内容は loadFlatGeobuf が deserialize 時に headerMetaFn で捕捉した正規ヘッダ。
          // 非表示など未ロードの fgb 行はヘッダのみ Range 取得(readMetadata)して
          // 索引有無・件数を先にバッジへ出す(数KBの取得で済む)
          const fgbMeta = summarizeFlatGeobufHeader(layer.fgbHeader);
          if (!fgbMeta && !layer._fgbMetaReq
            && (layer.type === "flatgeobuf" || layer.type === "fgb") && layer.url) {
            layer._fgbMetaReq = true;
            void readFlatGeobufMeta(layer.url, { proxy: layer.proxy, nocache: layer.nocache, key: layer.fgbKey }).then(meta => {
              if (meta && !layer.fgbHeader) {
                layer.fgbHeader = meta;
                renderLayerList();
              }
            });
          }
          const fgbBadge = fgbMeta
            ? `<small class="entity-limit-badge fgb-meta-badge" title="${escapeHtml(`FlatGeobuf: ${fgbMeta.geometryType} / ${fgbMeta.featuresCount}件 / ${fgbMeta.hasSpatialIndex ? `索引あり(nodeSize=${fgbMeta.indexNodeSize})` : "索引なし"}${fgbMeta.crs?.code ? ` / ${fgbMeta.crs.org || "EPSG"}:${fgbMeta.crs.code}` : ""} / 列:${fgbMeta.columns.map(c => c.name).join(", ") || "なし"}`)}">FGB</small>`
            : "";
          // GeoParquet の geo メタ(version/encoding/geometry_types/crs 等)をホバーで見るバッジ
          const geoMeta = summarizeGeoParquetHeader(layer.geoHeader);
          const geoBadge = geoMeta
            ? `<small class="entity-limit-badge fgb-meta-badge" title="${escapeHtml(`GeoParquet: v${geoMeta.version || "?"} / ${geoMeta.encoding || "?"} / ${geoMeta.geometryTypes?.join(",") || "?"}${geoMeta.crs ? ` / ${geoMeta.crs.authority || ""}:${geoMeta.crs.code ?? ""}` : " / CRS不明"}${geoMeta.covering ? ` / covering:${geoMeta.covering.join(",")}` : ""}${geoMeta.geometryColumns.length > 1 ? ` / ジオメトリ列:${geoMeta.geometryColumns.join(",")}` : ""}`)}">PQ</small>`
            : "";
          let legendEntries = getLayerLegend(layer)?.entries || null;
          // legendnode: メタ — ユーザーラベル(元インデックス基準)を先に
          // 適用し、その後で凡例ノード順へ並べ替える(#63)
          if (legendEntries && layer.legendLabels) {
            legendEntries = legendEntries.map((e, i) => layer.legendLabels[i] != null ? { ...e, label: layer.legendLabels[i] } : e);
          }
          if (legendEntries && layer.legendOrder?.length) {
            const usedIdx = new Set(layer.legendOrder);
            legendEntries = layer.legendOrder.map(i => legendEntries[i]).filter(Boolean)
              .concat(legendEntries.filter((_, i) => !usedIdx.has(i)));
          }
          const legendMulti = !!legendEntries && legendEntries.length > 1;
          const legendCollapsed = legendMulti && (collapsedLayerLegends.has(layer.id)
            || (legendEntries.length >= LEGEND_AUTO_COLLAPSE_MIN && !expandedLayerLegends.has(layer.id)));
          // トグル無し行も同幅のスペーサを置き、チェックボックスの左位置を全行で揃える
          const legendToggle = legendMulti
            ? `<button class="layer-legend-toggle" type="button" data-layer-id="${escapeHtml(layer.id)}" aria-label="${escapeHtml(t("layer.legendToggle"))}" aria-expanded="${!legendCollapsed}">${legendCollapsed ? "▸" : "▾"}</button>`
            : `<span class="layer-legend-toggle-spacer" aria-hidden="true"></span>`;
          const inlineSwatch = legendEntries && !legendMulti && legendEntries[0].desc
            ? `<img class="legend-swatch" src="${buildLegendSwatchDataUrl(legendEntries[0].desc)}" alt="">`
            : "";
          // 折りたたみ中は行を生成しない(大量エントリのスウォッチ描画・DOM 構築を遅延)。
          // 展開時はトグル側で renderLayerList を呼んで構築する
          const legendItems = legendMulti
            ? `<div class="layer-legend-items" data-layer-id="${escapeHtml(layer.id)}"${legendCollapsed ? " hidden" : ""}>${legendCollapsed ? "" : legendEntries.map((entry, entryIndex) => {
                const entryInputId = `${inputId}-legend-${entryIndex}`;
                const hidden = !!entry.symbolName && !!layer.legendHidden?.has(entry.symbolName);
                return `<label class="legend-row" for="${entryInputId}">
                  <input id="${entryInputId}" type="checkbox" class="legend-checkbox" data-layer-id="${escapeHtml(layer.id)}" data-symbol="${escapeHtml(entry.symbolName || "")}" ${hidden ? "" : "checked"}${entry.symbolName ? "" : " disabled"}>
                  ${entry.desc ? `<img class="legend-swatch" src="${buildLegendSwatchDataUrl(entry.desc)}" alt="">` : `<span class="legend-swatch legend-swatch-empty"></span>`}
                  <span class="legend-label">${escapeHtml(entry.label || entry.symbolName || "")}</span>
                </label>`;
              }).join("")}</div>`
            : "";
          const deferred = isLayerDeferred(layer);
          return `
        <div class="layer-item">
        <label class="layer-row" for="${inputId}" draggable="true" data-layer-id="${escapeHtml(layer.id)}">
          ${legendToggle}
          <input id="${inputId}" type="${exclusive ? "radio" : "checkbox"}" ${exclusive ? `name="${escapeHtml(groupId)}"` : ""} data-layer-id="${escapeHtml(layer.id)}" data-group="${escapeHtml(layer.group || "")}" data-exclusive="${exclusive ? "true" : "false"}" ${layer.visible ? "checked" : ""}>
          ${inlineSwatch}
          <span>${escapeHtml(layer.title)}</span>
          <span class="layer-status${layer._loadStatus === "loading" ? " loading" : ""}${layer._loadStatus === "failed" ? " failed" : ""}${deferred ? " deferred" : ""}" data-layer-id="${escapeHtml(layer.id)}" title="${escapeHtml(layer._loadStatus === "failed" ? (layer._loadError || "") : deferred ? t("layer.notLoadedHint") : "")}">${layer._loadStatus === "failed" ? escapeHtml(t("layer.loadFailed")) : deferred ? escapeHtml(t("layer.notLoaded")) : ""}</span>
          ${filterButton}
          ${limitBadge}
          ${fgbBadge}
          ${geoBadge}
          ${layer.qmlStyle?.warnings?.length ? `<button class="entity-limit-badge style-warn-badge" type="button" data-layer-id="${escapeHtml(layer.id)}" title="${escapeHtml(layer.qmlStyle.warnings.join(" / "))}">⚠${layer.qmlStyle.warnings.length}</button>` : ""}
          <button class="layer-focus" type="button" data-layer-id="${escapeHtml(layer.id)}" title="${escapeHtml(t("layer.focus"))}" aria-label="${escapeHtml(t("layer.focus"))}">📍</button>
        </label>
        ${legendItems}
        ${layer.qmlStyle?.warnings?.length && expandedStyleWarnings.has(layer.id) ? `<div class="style-warn-list" data-layer-id="${escapeHtml(layer.id)}">${layer.qmlStyle.warnings.map(w => `<div class="style-warn-item">${escapeHtml(w)}</div>`).join("")}</div>` : ""}
        </div>`;
        }).join("")}
      </div>
    </section>`;
  }).join("");

  list.querySelectorAll(".layer-group-toggle").forEach(toggle => {
    toggle.addEventListener("click", () => {
      const group = toggle.closest(".layer-group");
      const children = group.querySelector(".layer-group-children");
      const groupKey = group.dataset.groupKey;
      const expanded = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!expanded));
      toggle.textContent = expanded ? "▸" : "▾";
      children.hidden = expanded;
      if (expanded) expandedLayerGroups.delete(groupKey);
      else expandedLayerGroups.add(groupKey);
    });
  });

  list.querySelectorAll(".layer-group-checkbox").forEach(input => {
    input.addEventListener("change", () => {
      const group = [...groupedLayers.values()].find(item => `${item.group}|${item.exclusive ? "exclusive" : "regular"}` === input.dataset.groupKey);
      if (!group) return;
      if (group.exclusive) {
        group.layers.forEach(layer => { layer.visible = false; });
        if (input.checked) (group.layers.find(layer => layer.visible) || group.layers[0]).visible = true;
      } else {
        group.layers.forEach(layer => { layer.visible = input.checked; });
      }
      renderLayerList();
      refreshLayers();
      liveWritebackEntries(getOrderedLayerItems());
    });
  });

  list.querySelectorAll(".layer-group-checkbox").forEach(input => {
    input.addEventListener("click", event => {
      if (input.type === "radio" && input.checked) {
        event.preventDefault();
        input.checked = false;
        input.dispatchEvent(new Event("change"));
      }
    });
  });

  list.querySelectorAll(".layer-row input").forEach(input => {
    // 排他(radio)は選択済みの再クリックで OFF にできるようにする
    // (radio は仕様上チェック済みを再クリックしても change が発火しない)
    input.addEventListener("pointerdown", () => { input._wasChecked = input.checked; });
    input.addEventListener("click", () => {
      if (input.dataset.exclusive === "true" && input._wasChecked) {
        input.checked = false;
        input.dispatchEvent(new Event("change"));
      }
    });
    input.addEventListener("change", () => {
      const layer = layerState.get(input.dataset.layerId);
      if (!layer) return;
      layer.visible = input.checked;
      if (input.checked && input.dataset.exclusive === "true") {
        getOrderedLayerItems().forEach(other => {
          if (other !== layer && other.group === layer.group && other.exclusiveGroup) other.visible = false;
        });
      }
      renderLayerList();
      refreshLayers();
      liveWritebackEntries(getOrderedLayerItems());
    });
  });

  list.querySelectorAll(".layer-focus").forEach(button => {
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      void focusLayer(layerState.get(button.dataset.layerId));
    });
  });

  list.querySelectorAll(".layer-filter").forEach(button => {
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      void editLayerQueryFilter(layerState.get(button.dataset.layerId));
    });
  });

  // #107: ⚠バッジクリックで QML 未再現要素の警告一覧を展開/収納
  list.querySelectorAll(".style-warn-badge").forEach(button => {
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      const id = button.dataset.layerId;
      if (expandedStyleWarnings.has(id)) expandedStyleWarnings.delete(id);
      else expandedStyleWarnings.add(id);
      renderLayerList();
    });
  });

  list.querySelectorAll(".layer-legend-toggle").forEach(toggle => {
    toggle.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      const id = toggle.dataset.layerId;
      const items = toggle.closest(".layer-item")?.querySelector(".layer-legend-items");
      const expanded = toggle.getAttribute("aria-expanded") === "true";
      if (expanded) {
        collapsedLayerLegends.add(id);
        expandedLayerLegends.delete(id);
        toggle.setAttribute("aria-expanded", "false");
        toggle.textContent = "▸";
        // 行は残したまま隠すだけ(再展開は DOM 切替で即応答)
        if (items) items.hidden = true;
      } else {
        collapsedLayerLegends.delete(id);
        expandedLayerLegends.add(id);
        if (items && items.childElementCount) {
          toggle.setAttribute("aria-expanded", "true");
          toggle.textContent = "▾";
          items.hidden = false;
        } else {
          // 折りたたみ中は行未生成のため再描画して構築する(スクロール位置は維持)
          const scrollTop = list.scrollTop;
          renderLayerList();
          list.scrollTop = scrollTop;
        }
      }
    });
  });

  list.querySelectorAll(".legend-checkbox").forEach(input => {
    input.addEventListener("change", () => {
      setLegendSymbolVisible(layerState.get(input.dataset.layerId), input.dataset.symbol, input.checked);
    });
  });

  let draggedId;
  let draggedGroupKey;

  list.querySelectorAll(".layer-group").forEach(groupSection => {
    groupSection.addEventListener("dragover", event => {
      if (!draggedGroupKey || draggedGroupKey === groupSection.dataset.groupKey) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    });
    groupSection.addEventListener("drop", event => {
      if (!draggedGroupKey) return;
      event.preventDefault();
      const sourceKey = draggedGroupKey;
      const targetKey = groupSection.dataset.groupKey;
      if (sourceKey === targetKey) return;
      const sourceIds = getGroupLayerIds(sourceKey);
      const targetIds = getGroupLayerIds(targetKey);
      const sourceFirstIndex = layerOrder.indexOf(sourceIds[0]);
      const targetFirstIndex = layerOrder.indexOf(targetIds[0]);
      const nextOrder = layerOrder.filter(id => !sourceIds.includes(id));
      let insertIndex;
      if (sourceFirstIndex < targetFirstIndex) {
        insertIndex = nextOrder.indexOf(targetIds[targetIds.length - 1]) + 1;
      } else {
        insertIndex = nextOrder.indexOf(targetIds[0]);
      }
      nextOrder.splice(insertIndex, 0, ...sourceIds);
      layerOrder = nextOrder;
      draggedGroupKey = undefined;
      renderLayerList();
      refreshLayers();
      void persistLayerOrder().catch(error => { console.warn("レイヤー順の保存エラー:", error); });
    });
  });

  list.querySelectorAll(".layer-group-title").forEach(title => {
    title.addEventListener("dragstart", event => {
      const groupSection = title.closest(".layer-group");
      if (!groupSection) return;
      draggedGroupKey = groupSection.dataset.groupKey;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", draggedGroupKey);
      groupSection.classList.add("dragging");
    });
    title.addEventListener("dragend", () => {
      const groupSection = title.closest(".layer-group");
      if (groupSection) groupSection.classList.remove("dragging");
      draggedGroupKey = undefined;
    });
  });

  list.querySelectorAll(".layer-row").forEach(row => {
    row.addEventListener("dragstart", event => {
      draggedId = row.dataset.layerId;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", draggedId);
      row.classList.add("dragging");
    });
    row.addEventListener("dragend", () => { draggedId = undefined; row.classList.remove("dragging"); });
    row.addEventListener("dragover", event => {
      if (!draggedId) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    });
    row.addEventListener("drop", event => {
      if (!draggedId) return;
      event.preventDefault();
      const sourceId = draggedId || event.dataTransfer.getData("text/plain");
      const targetId = row.dataset.layerId;
      if (!sourceId || sourceId === targetId) return;
      const orderedLayers = getOrderedLayerItems();
      const sourceLayer = orderedLayers.find(item => item.id === sourceId);
      const targetLayer = orderedLayers.find(item => item.id === targetId);
      if (!sourceLayer || !targetLayer || sourceLayer.group !== targetLayer.group || (sourceLayer.exclusiveGroup ? "exclusive" : "regular") !== (targetLayer.exclusiveGroup ? "exclusive" : "regular")) return;
      const nextOrder = orderedLayers.map(item => item.id);
      const sourceIndex = nextOrder.indexOf(sourceId);
      const targetIndex = nextOrder.indexOf(targetId);
      if (sourceIndex < 0 || targetIndex < 0) return;
      nextOrder.splice(sourceIndex, 1);
      nextOrder.splice(nextOrder.indexOf(targetId), 0, sourceId);
      layerOrder = nextOrder;
      renderLayerList();
      refreshLayers();
      void persistLayerOrder().catch(error => { console.warn("レイヤー順の保存エラー:", error); });
    });
  });

  list.querySelectorAll(".layer-group-checkbox").forEach(input => {
    const group = [...groupedLayers.values()].find(item => `${item.group}|${item.exclusive ? "exclusive" : "regular"}` === input.dataset.groupKey);
    // group: メタの checked=partial を優先し、未指定時のみ子レイヤの
    // 表示状態から中間状態を推測する(#63)
    const gcs = groupCheckStates.get(input.dataset.groupKey);
    if (group && !group.exclusive) input.indeterminate = gcs === "partial" ||
      (gcs == null && group.layers.some(layer => layer.visible) && group.layers.some(layer => !layer.visible));
  });

  refreshTimeConfigLayers();
  // 凡例タブのレイヤ選択凡例も最新へ追従させる
  renderLegendPanelPicker();
  // プラグインパネル等の外部ビュー向けに一覧更新を通知する
  window.kasugaiApi?.emit("layers-changed");
}

function renderFlyPathSelect() {
  const select = document.querySelector("#fly-path-select");
  if (!select) return;
  const current = select.value;
  select.innerHTML = '<option value="__manual__">' + escapeHtml(t("fly.manual")) + '</option>' +
    flyPaths.map((path, index) => `<option value="${index}">${escapeHtml(path.title)}</option>`).join("");
  const exists = [...select.options].some(option => option.value === current);
  select.value = exists ? current : "__manual__";
  updateFlyPathDeleteButton();
}

// 描画ルート（IndexedDB/フォルダ由来）を選択している時だけ削除・出力ボタンを表示
function updateFlyPathDeleteButton() {
  const delBtn = document.querySelector("#fly-path-delete");
  const downloadBtn = document.querySelector("#fly-path-download");
  const select = document.querySelector("#fly-path-select");
  const index = Number(select?.value);
  const path = Number.isInteger(index) && index >= 0 && index < flyPaths.length ? flyPaths[index] : null;
  if (delBtn) delBtn.style.display = path?.drawn ? "" : "none";
  if (downloadBtn) downloadBtn.style.display = path?.drawn ? "" : "none";
}

async function ensureDrawnRouteFlyPath() {
  if (window._ensureDrawnRouteFlyPath) {
    return await window._ensureDrawnRouteFlyPath();
  }
}

const GSI_DEM_LAYERS = [
  { id: "dem1a_png", maxZ: 17, clampZoom: true },
  { id: "dem5a_png", maxZ: 15, minZ: 15, clampZoom: true },
  { id: "dem5b_png", maxZ: 15, minZ: 15, clampZoom: true },
  { id: "dem5c_png", maxZ: 15, minZ: 15, clampZoom: true },
  { id: "dem_png", maxZ: 14 },
  { id: "demgm_png", maxZ: 8 },
];
const GSI_LAYER_BY_ID = Object.fromEntries(GSI_DEM_LAYERS.map(layer => [layer.id, layer]));

const GSI_MERCATOR_MAX_LAT = 85.05112878;
const GSI_INVALID_PIXEL = 8388608; // 2^23: (R,G,B) = (128,0,0)

function gsiMercatorX(lonDeg, z) {
  return ((lonDeg + 180) / 360) * 256 * (1 << z);
}

function gsiMercatorY(latDeg, z) {
  const clamped = Math.min(Math.max(latDeg, -GSI_MERCATOR_MAX_LAT), GSI_MERCATOR_MAX_LAT);
  const rad = (clamped * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 256 * (1 << z);
}

function gsiDecodeHeight(data, offset) {
  const value = data[offset] * 65536 + data[offset + 1] * 256 + data[offset + 2];
  if (value === GSI_INVALID_PIXEL) return 0;
  return (value > GSI_INVALID_PIXEL ? value - 16777216 : value) * 0.01;
}

class GsiDemTerrainProvider {
  constructor(options = {}) {
    this.tilingScheme = new Cesium.GeographicTilingScheme();
    this.outputSize = options.outputSize || 128;
    this.layers = (options.layers || ["dem5a_png"]).map(id => GSI_LAYER_BY_ID[id]).filter(Boolean);
    this.hasVertexNormals = false;
    this.hasWaterMask = false;
    this.maximumLevel = 16;
    this.maxMercatorZ = 17;
    this.availability = {
      isTileAvailable: (level, x, y) => level <= this.maximumLevel && x >= 0 && y >= 0,
    };
    this._tileCache = new Map();
    this.errorEvent = new Cesium.Event();
    this.credit = new Cesium.Credit(t("credit.gsi"));
    this.ready = true;
  }

  getLevelMaximumGeometricError(level) {
    return 156543.03392 / (1 << level);
  }

  getTileDataAvailable(x, y, level) {
    return this.availability.isTileAvailable(level, x, y);
  }

  loadTileDataAvailability() {
    return undefined;
  }

  _fetchSourceTile(layerId, zz, tx, ty) {
    const key = `${layerId}/${zz}/${tx}/${ty}`;
    let promise = this._tileCache.get(key);
    if (promise) return promise;
    promise = (async () => {
      try {
        const url = `https://cyberjapandata.gsi.go.jp/xyz/${layerId}/${zz}/${tx}/${ty}.png`;
        const response = await fetch(url, { mode: "cors" });
        if (!response.ok) return null;
        const bitmap = await createImageBitmap(await response.blob());
        const canvas = document.createElement("canvas");
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) { bitmap.close(); return null; }
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return ctx.getImageData(0, 0, 256, 256).data;
      } catch (error) {
        return null;
      }
    })();
    if (this._tileCache.size > 2000) this._tileCache.clear();
    this._tileCache.set(key, promise);
    return promise;
  }

  async _loadMercatorTile(x, y, z) {
    // フォールバックなし: 各レイヤーは自身の最大ズームにクランプして並列取得
    const layers = this.layers.filter(layer => z >= (layer.minZ || 0) && (layer.clampZoom || z <= layer.maxZ));
    const results = await Promise.all(layers.map(async layer => {
      const zz = Math.min(z, layer.maxZ);
      const shift = z - zz;
      const tx = x >> shift;
      const ty = y >> shift;
      const pixels = await this._fetchSourceTile(layer.id, zz, tx, ty);
      return pixels ? { pixels, z: zz, x: tx, y: ty } : null;
    }));
    for (const tile of results) {
      if (tile) return tile;
    }
    return null;
  }

  _sampleHeight(tiles, lonDeg, latDeg) {
    for (const tile of tiles) {
      const gx = gsiMercatorX(lonDeg, tile.z) - tile.x * 256;
      const gy = gsiMercatorY(latDeg, tile.z) - tile.y * 256;
      if (gx < 0 || gy < 0 || gx >= 256 || gy >= 256) continue;
      const px = Math.min(255, Math.floor(gx));
      const py = Math.min(255, Math.floor(gy));
      return gsiDecodeHeight(tile.pixels, (py * 256 + px) * 4);
    }
    return 0;
  }

  async requestTileGeometry(x, y, level) {
    const size = this.outputSize;
    const rect = this.tilingScheme.tileXYToRectangle(x, y, level);
    const west = Cesium.Math.toDegrees(rect.west);
    const east = Cesium.Math.toDegrees(rect.east);
    const south = Cesium.Math.toDegrees(rect.south);
    const north = Cesium.Math.toDegrees(rect.north);

    // 地理院タイル(WebメルカトルXYZ)の該当ズームを決定し、範囲内のタイルを列挙
    let z = Math.min(level + 1, this.maxMercatorZ);
    let xMin, xMax, yMin, yMax;
    for (; z >= 0; z -= 1) {
      xMin = Math.max(0, Math.floor(gsiMercatorX(west, z) / 256));
      xMax = Math.min((1 << z) - 1, Math.floor(gsiMercatorX(east - 1e-9, z) / 256));
      yMin = Math.max(0, Math.floor(gsiMercatorY(north, z) / 256));
      yMax = Math.min((1 << z) - 1, Math.floor(gsiMercatorY(south, z) / 256));
      if ((xMax - xMin + 1) * (yMax - yMin + 1) <= 9) break;
    }

    const fetched = await Promise.all(
      Array.from({ length: yMax - yMin + 1 }, (_, iy) => iy + yMin).flatMap(ty =>
        Array.from({ length: xMax - xMin + 1 }, (_, ix) => ix + xMin).map(tx => this._loadMercatorTile(tx, ty, z))
      )
    );
    const tiles = fetched.filter(Boolean);

    const heights = new Float32Array(size * size);
    for (let j = 0; j < size; j += 1) {
      const lat = north - ((j + 0.5) / size) * (north - south);
      for (let i = 0; i < size; i += 1) {
        const lon = west + ((i + 0.5) / size) * (east - west);
        heights[j * size + i] = this._sampleHeight(tiles, lon, lat);
      }
    }

    return new Cesium.HeightmapTerrainData({
      buffer: heights,
      width: size,
      height: size,
      childTileMask: level >= this.maximumLevel ? 0 : 15,
      structure: {
        heightScale: 1.0,
        heightOffset: 0.0,
        elementsPerHeight: 1,
        stride: 1,
        elementMultiplier: 1.0,
        isBigEndian: false,
      },
    });
  }
}


function proxyTileUrl(url, useProxy = true) {
  return url;
}

// リモート URL をローカルサーバーの /api/fetch 経由に書き換える。
// fetchRange 能力(Range/HEAD 転送)があるバックエンドでのみ有効。
// duckdb: の proxy=on で使用。バックエンド無し・相対パスでは元の URL を返す
function proxyFetchUrl(url, useProxy = false) {
  if (!useProxy || !/^https?:\/\//i.test(String(url || ""))) return url;
  if (!hasBackendFeature("fetchRange")) return url;
  if (!isFetchProxyTarget(url)) return url;
  return `${backendUrl("/api/fetch")}?url=${encodeURIComponent(url)}`;
}

function proxyTemplateUrl(url, useProxy = false) {
  // WMS/WMTS/XYZ のタイル画像は proxy=on 明示時のみ /api/fetch 経由。
  // バックエンドを持たない CDN/サーバーレス配信では共有ヘルパが元 URL を返し、
  // 従来どおり direct fallback になる
  return fetchProxyTemplateUrl(url, useProxy);
}

function createUrlTemplateProvider(options) {
  const providerOptions = {
    url: proxyTemplateUrl(options.url, options.proxy === true),
    credit: new Cesium.Credit(sanitizedAttributionHtml(options.attribution || "")),
    maximumLevel: options.maximumLevel || DEFAULT_MAXIMUM_LEVEL,
    tileWidth: options.tileSize || 256,
    tileHeight: options.tileSize || 256,
  };
  // URL の {s} プレースホルダ用サブドメイン（"0123" 等の文字列で指定）
  if (options.subdomains) providerOptions.subdomains = options.subdomains;
  if (Number.isInteger(options.minimumLevel) && options.minimumLevel >= 0) providerOptions.minimumLevel = options.minimumLevel;
  // bbox=西,南,東,北: タイルの存在範囲。範囲外へのリクエスト自体を抑止する
  if (Array.isArray(options.bbox) && options.bbox.length === 4) {
    providerOptions.rectangle = Cesium.Rectangle.fromDegrees(...options.bbox);
  }
  return new Cesium.UrlTemplateImageryProvider(providerOptions);
}

// 3D Tiles ドレープ用プロバイダー定義を集める(basemap + 表示中XYZレイヤー)
function collectDrapeProviders() {
  const providers = [];
  if (basemapDrape3DTiles && selectedBasemap?.url) {
    providers.push({
      url: selectedBasemap.url,
      attribution: selectedBasemap.attribution,
      maximumLevel: selectedBasemap.maximumLevel || DEFAULT_MAXIMUM_LEVEL,
      minimumLevel: selectedBasemap.minimumLevel,
      bbox: selectedBasemap.bbox,
      tileSize: selectedBasemap.tileSize || 256,
      opacity: (selectedBasemap.opacity ?? 1.0) * basemapOpacityFactor,
      proxy: selectedBasemap.proxy,
    });
  }
  if (drapeLayers.tiles3d.xyz) {
    const tileItems = getOrderedLayerItems().filter(layer => layer.type === "tile").slice().reverse();
    tileItems.filter(t => t.visible).forEach(item => {
      providers.push({
        url: item.url,
        attribution: item.attribution,
        maximumLevel: item.maximumLevel || DEFAULT_MAXIMUM_LEVEL,
        minimumLevel: item.minimumLevel,
        bbox: item.bbox,
        tileSize: item.tileSize || 256,
        opacity: (item.opacity ?? 0.8) * layerOpacityFactor,
        proxy: item.proxy,
      });
    });
  }
  return providers;
}

// 3D Tiles ドレープ(画面連動): 現在のビューに応じたズームのタイル画像を縫合した
// キャンバスを分類矩形(GroundPrimitive)として 3D Tiles 表面へ貼る方式。
// tileset.imageryLayers の「1プリミティブ≈1タイル」制限を回避し、カメラ移動に
// 追従して作り直す実質画面解像度のドレープ(deck.gl TerrainExtension と同じ考え方)
const drapeCoverEntities = new Map(); // key -> entity
const drapeCoverState = new Map();    // key -> 再構築判定シグネチャ
const drapeCoverProviders = new Map(); // url -> UrlTemplateImageryProvider(タイル取得用)
let drapeCoverTimer = 0;
let drapeCoverSeq = 0;
let drapeCoverKeySeq = 0;

// タイルセットのおおよその地理範囲(boundingVolume の region か boundingSphere から)
function getTilesetCoverRectangle(tileset) {
  try {
    const bv = tileset.root?.boundingVolume;
    const rect = bv?.rectangle || bv?.boundingVolume?.rectangle;
    if (rect) return rect;
    const s = tileset.boundingSphere;
    if (s) {
      const c = Cesium.Cartographic.fromCartesian(s.center);
      const d = (s.radius || 0) / 6378137.0;
      return new Cesium.Rectangle(c.longitude - d, c.latitude - d, c.longitude + d, c.latitude + d);
    }
  } catch (_) {}
  return null;
}

// 矩形をタイル数上限(≈96枚)内に収まる最も細かいズームでタイルカバーへ展開する
function pickDrapeTileCover(scheme, rect, maxLevel) {
  const zMax = Math.min(19, Number.isInteger(maxLevel) ? maxLevel : 19);
  for (let z = zMax; z >= 0; z--) {
    const a = scheme.positionToTileXY(Cesium.Cartographic.fromRadians(rect.west, rect.north), z);
    const b = scheme.positionToTileXY(Cesium.Cartographic.fromRadians(rect.east, rect.south), z);
    if (!a || !b) continue;
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 96) continue;
    const r0 = scheme.tileXYToRectangle(x0, y0, z);
    const r1 = scheme.tileXYToRectangle(x1, y1, z);
    return {
      z, x0, y0, x1, y1,
      rect: new Cesium.Rectangle(
        Math.min(r0.west, r1.west), Math.min(r0.south, r1.south),
        Math.max(r0.east, r1.east), Math.max(r0.north, r1.north)),
    };
  }
  return null;
}

async function buildDrapeCoverCanvas(provider, cov) {
  const tw = provider.tileWidth || 256;
  const th = provider.tileHeight || tw;
  const canvas = document.createElement("canvas");
  canvas.width = (cov.x1 - cov.x0 + 1) * tw;
  canvas.height = (cov.y1 - cov.y0 + 1) * th;
  const ctx = canvas.getContext("2d");
  const jobs = [];
  for (let ty = cov.y0; ty <= cov.y1; ty++) {
    for (let tx = cov.x0; tx <= cov.x1; tx++) {
      const dx = (tx - cov.x0) * tw;
      const dy = (ty - cov.y0) * th;
      jobs.push(
        Promise.resolve(provider.requestImage(tx, ty, cov.z))
          .then(image => {
            if (!image) return;
            // ImageBitmap は flipY 済みで返るため縦反転して描き、canvas を
            // 正立(上=北)に揃える。HTMLImageElement は自然方向のまま描ける
            if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) {
              ctx.save();
              ctx.translate(dx, dy + th);
              ctx.scale(1, -1);
              ctx.drawImage(image, 0, 0, tw, th);
              ctx.restore();
            } else {
              ctx.drawImage(image, dx, dy, tw, th);
            }
          })
          .catch(() => {}));
    }
  }
  await Promise.all(jobs);
  return canvas;
}

function getDrapeCoverProvider(opts) {
  const key = `${opts.url}|${opts.tileSize}|${opts.maximumLevel}|${opts.minimumLevel}|${opts.bbox}|${opts.proxy === true ? 1 : 0}`;
  let provider = drapeCoverProviders.get(key);
  if (!provider) {
    provider = createUrlTemplateProvider(opts);
    drapeCoverProviders.set(key, provider);
  }
  return provider;
}

// 表示中タイルセット × ドレーププロバイダごとにカバーを再構築する。
// 矩形+ズームのシグネチャが変わった組み合わせだけ作り直し、
// 対象外・モード解除になったカバーは除去する
async function refresh3DTilesDrapeCovers() {
  const seq = ++drapeCoverSeq;
  const useCover = isDrape3DTilesActive();
  const tilesets = useCover
    ? activePrimitives.filter(p => p instanceof Cesium.Cesium3DTileset && p.show !== false && (drapeGoogle3dTiles || !p._kascGoogle3d))
    : [];
  const providers = useCover ? collectDrapeProviders() : [];
  const view = useCover ? viewer.camera.computeViewRectangle() : null;
  const keep = new Set();
  if (view) {
    for (const tileset of tilesets) {
      const tsRect = getTilesetCoverRectangle(tileset);
      for (let i = 0; i < providers.length; i++) {
        const opts = providers[i];
        const provider = getDrapeCoverProvider(opts);
        let rect = Cesium.Rectangle.intersection(view, provider.rectangle);
        if (rect && tsRect) rect = Cesium.Rectangle.intersection(rect, tsRect);
        if (!rect) continue;
        const cov = pickDrapeTileCover(provider.tilingScheme, rect, opts.maximumLevel);
        if (!cov) continue;
        tileset._kascDrapeId ??= ++drapeCoverKeySeq;
        const key = `${tileset._kascDrapeId}|${opts.url}`;
        const sig = `${cov.z}:${cov.x0},${cov.y0},${cov.x1},${cov.y1}`;
        keep.add(key);
        if (drapeCoverState.get(key) === sig) continue;
        drapeCoverState.set(key, sig);
        buildDrapeCoverCanvas(provider, cov).then(canvas => {
          if (seq !== drapeCoverSeq || drapeCoverState.get(key) !== sig) return;
          const opacity = Math.min(1, Math.max(0, opts.opacity ?? 1));
          const prev = drapeCoverEntities.get(key);
          drapeCoverEntities.set(key, viewer.entities.add({
            rectangle: {
              coordinates: cov.rect,
              material: new Cesium.ImageMaterialProperty({
                image: canvas,
                color: new Cesium.Color(1, 1, 1, opacity),
                transparent: opacity < 1,
              }),
              classificationType: Cesium.ClassificationType.CESIUM_3D_TILE,
              zIndex: i,
            },
          }));
          if (prev) try { viewer.entities.remove(prev); } catch (_) {}
          viewer.scene.requestRender();
        }).catch(() => {});
      }
    }
  }
  for (const [key, entity] of [...drapeCoverEntities]) {
    if (!keep.has(key)) {
      try { viewer.entities.remove(entity); } catch (_) {}
      drapeCoverEntities.delete(key);
      drapeCoverState.delete(key);
    }
  }
  // keep 外のシグネチャも掃除(再構築待ちの残骸)
  for (const key of [...drapeCoverState.keys()]) {
    if (!keep.has(key)) drapeCoverState.delete(key);
  }
}

function scheduleDrapeCoverRefresh() {
  clearTimeout(drapeCoverTimer);
  drapeCoverTimer = setTimeout(() => { refresh3DTilesDrapeCovers().catch(() => {}); }, 350);
}

function createClippingPlaneFromEnu(normalEnu) {
  const center = viewer.camera.position.clone();
  const transform = Cesium.Transforms.eastNorthUpToFixedFrame(center);
  const normalEcef = Cesium.Matrix4.multiplyByPointAsVector(transform, normalEnu, new Cesium.Cartesian3());
  Cesium.Cartesian3.normalize(normalEcef, normalEcef);
  const distance = -Cesium.Cartesian3.dot(normalEcef, center);
  return new Cesium.ClippingPlane(normalEcef, distance);
}

function applyClippingPlanes(target) {
  try {
    if (!activeClippingPlanes.planes.length) {
      target.clippingPlanes = undefined;
      return;
    }
    target.clippingPlanes = new Cesium.ClippingPlaneCollection({
      planes: activeClippingPlanes.planes.map(p => new Cesium.ClippingPlane(p.normal, p.distance)),
      edgeWidth: 2,
      edgeColor: Cesium.Color.RED,
      enabled: true,
    });
  } catch (error) {
    console.warn("クリッピング平面の適用に失敗しました:", error);
  }
}

// ベースマップ透明に入る前の HDR / 大気ハロー設定を保持する
let savedHdrForGlobeHidden = null;
let savedGroundAtmosphereForGlobeHidden = null;

function applyGlobeVisibility() {
  const scene = viewer.scene;
  // 「ベースマップ透明」でも globe 自体は描画する。地表色と背景を透明にし、
  // XYZ タイルの ImageryLayer だけが地形起伏の上に残るようにする。
  // 背景を透明にするには HDR を無効化する必要がある(Cesium公式: HDR有効時は
  // フレームバッファのアルファが合成されず不透明になる)
  scene.globe.show = true;
  scene.globe.baseColor = globeHidden ? Cesium.Color.TRANSPARENT : globeBaseColor;
  if (globeHidden) {
    if (savedHdrForGlobeHidden === null) savedHdrForGlobeHidden = scene.highDynamicRange;
    if (savedGroundAtmosphereForGlobeHidden === null) savedGroundAtmosphereForGlobeHidden = scene.globe.showGroundAtmosphere;
    scene.highDynamicRange = false;
    scene.globe.showGroundAtmosphere = false;
    scene.backgroundColor = Cesium.Color.TRANSPARENT;
    // 地表のアルファを baseColor(透明) + imagery(XYZ) のブレンド結果にする。
    // translucency 無効だと globe は不透明パスで描画され baseColor のアルファが無視される
    scene.globe.translucency.enabled = true;
    scene.globe.translucency.frontFaceAlpha = 1;
    scene.globe.translucency.backFaceAlpha = 1;
    if (scene.skyBox) scene.skyBox.show = false;
    if (scene.skyAtmosphere) scene.skyAtmosphere.show = false;
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
  } else {
    if (savedHdrForGlobeHidden !== null) { scene.highDynamicRange = savedHdrForGlobeHidden; savedHdrForGlobeHidden = null; }
    if (savedGroundAtmosphereForGlobeHidden !== null) {
      scene.globe.showGroundAtmosphere = savedGroundAtmosphereForGlobeHidden;
      savedGroundAtmosphereForGlobeHidden = null;
      // 設定画面のチェック状態を復帰値へ同期する
      const gaInp = document.querySelector("#effect-ground-atmosphere");
      if (gaInp) gaInp.checked = !!scene.globe.showGroundAtmosphere;
    }
    if (scene.sun) scene.sun.show = true;
    if (scene.moon) scene.moon.show = true;
  }
  document.body.classList.toggle("globe-hidden", globeHidden);
}

function updateUndergroundView() {
  // ベースマップ透明中は地表アルファを baseColor+imagery のブレンド結果に委ねるため、
  // frontFaceAlpha/backFaceAlpha は 1 固定(applyGlobeVisibility 側で管理)
  const alpha = globeHidden ? 1 : 1 - undergroundTransparency;
  viewer.scene.globe.translucency.frontFaceAlpha = alpha;
  viewer.scene.globe.translucency.backFaceAlpha = alpha;
  viewer.scene.globe.undergroundColor = undergroundBackgroundColor;
  viewer.scene.globe.undergroundColorAlphaByDistance = undefined;
  // scene3d: 行の background/skybox 指定があればアプリ既定より優先する(#60)
  viewer.scene.backgroundColor = globeHidden ? Cesium.Color.TRANSPARENT : (inspectorScene3dSpec?.background ?? undergroundBackgroundColor);
  if (viewer.scene.skyBox) {
    viewer.scene.skyBox.show = (inspectorScene3dSpec?.skybox ?? (undergroundTransparency === 0 && !undergroundDiveEnabled)) && !globeHidden;
  }
  if (undergroundDiveEnabled) {
    viewer.scene.screenSpaceCameraController.enableCollisionDetection = false;
  } else {
    viewer.scene.screenSpaceCameraController.enableCollisionDetection = true;
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 1;
  }
}

function updateEffectSettings() {
  const hasTerrain = !(viewer.terrainProvider instanceof Cesium.EllipsoidTerrainProvider);
  const terrainLightingInput = document.querySelector("#effect-terrain-lighting");
  const translucencyInput = document.querySelector("#effect-translucency");
  const fogInput = document.querySelector("#effect-fog");
  const skyAtmosphereInput = document.querySelector("#effect-sky-atmosphere");
  const shadowsInput = document.querySelector("#effect-shadows");
  const depthTestInput = document.querySelector("#effect-depth-test");

  viewer.scene.globe.enableLighting = terrainLightingInput?.checked ?? false;
  // scene.shadows への代入は効かない（Scene には該当プロパティが無い）。
  // 正しくは shadowMap.enabled を直接切り替える
  viewer.scene.shadowMap.enabled = shadowsInput?.checked ?? false;
  // requestRenderMode 下で即時反映するため必ず描画を要求する
  viewer.scene.requestRender();
  viewer.scene.globe.depthTestAgainstTerrain = (depthTestInput?.checked ?? true) && hasTerrain && undergroundTransparency === 0;
  viewer.scene.globe.translucency.enabled = (translucencyInput?.checked ?? false) || globeHidden;
  if (viewer.scene.fog) viewer.scene.fog.enabled = fogInput?.checked ?? true;
  if (viewer.scene.skyAtmosphere) viewer.scene.skyAtmosphere.show = (skyAtmosphereInput?.checked ?? true) && !globeHidden;
  applyPostProcessSettings();
}

// ---- ポストプロセス(後処理)ステージ(engine-cesium 監査) ---------------------
// 内蔵コンポジット(fxaa/ambientOcclusion/bloom)は .enabled 切替、
// ライブラリステージは postProcessStages コレクションへ add/remove する。
// scene3d: 行の fxaa=/ao=/bloom=/tonemap= は設定画面のチェックを駆動してここへ流す
const postProcessCustomStages = new Map(); // id -> PostProcessStage
const POST_STAGE_DEFS = {
  bw: { sel: "#effect-bw", create: () => Cesium.PostProcessStageLibrary.createBlackAndWhiteStage() },
  edge: { sel: "#effect-edge", create: () => Cesium.PostProcessStageLibrary.createEdgeDetectionStage() },
  nightvision: { sel: "#effect-nightvision", create: () => Cesium.PostProcessStageLibrary.createNightVisionStage() },
  lensflare: { sel: "#effect-lensflare", create: () => Cesium.PostProcessStageLibrary.createLensFlareStage() },
  dof: { sel: "#effect-dof", create: () => Cesium.PostProcessStageLibrary.createDepthOfFieldStage() },
};

// UI を持たないライブラリステージ(engine-cesium 監査 Phase D)。
// kasugaiApi.setEffect(name,on) と scene3d: 行の同名キーから到達する。
// silhouette は「選択中オブジェクトの縁取り」。有効中は地物クリックで
// stage.selected へ pick 結果が入る(属性パネル連動の選択ハイライト)。
const postProcessApiStages = new Map(); // name -> PostProcessStage
const POST_STAGE_API_DEFS = {
  blur: () => Cesium.PostProcessStageLibrary.createBlurStage(),
  brightness: () => Cesium.PostProcessStageLibrary.createBrightnessStage(),
  depthview: () => Cesium.PostProcessStageLibrary.createDepthViewStage(),
  silhouette: () => Cesium.PostProcessStageLibrary.createSilhouetteStage(),
};

function applyPostStageApi(name, on) {
  const create = POST_STAGE_API_DEFS[name];
  const pps = viewer?.scene?.postProcessStages;
  if (!create || !pps) return false;
  // silhouette は WebGL 深度テクスチャ非対応環境で利用不可(公式は事前チェック推奨)
  if (on && name === "silhouette" && Cesium.PostProcessStageLibrary.isSilhouetteSupported
    && !Cesium.PostProcessStageLibrary.isSilhouetteSupported(viewer.scene)) return false;
  try {
    if (on && !postProcessApiStages.has(name)) postProcessApiStages.set(name, pps.add(create()));
    else if (!on && postProcessApiStages.has(name)) {
      pps.remove(postProcessApiStages.get(name));
      postProcessApiStages.delete(name);
    } else if (!on) return true; // 未追加の OFF は成功扱い
    viewer.scene.requestRender();
    return true;
  } catch (error) {
    console.warn(`ポストプロセス ${name} の適用に失敗しました:`, error);
    return false;
  }
}

// scene3d: sscc=<JSON> の値を ScreenSpaceCameraController へ型検査付きで適用
// (engine-cesium 監査 — minzoom/maxzoom/tilt で拾い切れない残りフラグの逃がし。
// modelopts= と同じく「JSON のキー名 = Cesium プロパティ名」方式)。
// boolean/number は同名プロパティと型一致時のみ代入(現在値 undefined の
// optional プロパティ=maximumTiltAngle 等も boolean/number を受け入れる)。
// *EventTypes は CameraEventType 名("LEFT_DRAG" 等)または {eventType,modifier}
// の配列を受け(modifier は KeyboardEventModifier 名)、配列のまま代入する。
// 未知キー・関数プロパティ・型不一致は個別に無視する。
function applySsccSpec(ssec, spec) {
  for (const [prop, value] of Object.entries(spec)) {
    try {
      if (!(prop in ssec) || typeof ssec[prop] === "function") continue;
      const cur = ssec[prop];
      if (typeof cur === "boolean" && typeof value === "boolean") { ssec[prop] = value; continue; }
      if ((typeof cur === "number" || cur === undefined) && Number.isFinite(value)) { ssec[prop] = value; continue; }
      if (cur === undefined && typeof value === "boolean") { ssec[prop] = value; continue; }
      if (/eventtypes$/i.test(prop) && Array.isArray(value)) {
        const types = value.map(v => {
          if (typeof v === "string") return Cesium.CameraEventType?.[v.toUpperCase()];
          if (v && typeof v === "object") {
            const et = Cesium.CameraEventType?.[String(v.eventType ?? "").toUpperCase()];
            if (et === undefined) return undefined;
            if (v.modifier === undefined) return et;
            const mod = Cesium.KeyboardEventModifier?.[String(v.modifier).toUpperCase()];
            return mod === undefined ? et : { eventType: et, modifier: mod };
          }
          return undefined;
        }).filter(v => v !== undefined);
        if (types.length) ssec[prop] = types;
      }
    } catch (_) { /* 個別プロパティの失敗は無視 */ }
  }
}

function applyPostProcessSettings() {
  const pps = viewer.scene.postProcessStages;
  if (!pps) return;
  try { pps.fxaa.enabled = document.querySelector("#effect-fxaa")?.checked ?? false; } catch (_) {}
  try { pps.ambientOcclusion.enabled = document.querySelector("#effect-ao")?.checked ?? false; } catch (_) {}
  try { pps.bloom.enabled = document.querySelector("#effect-bloom")?.checked ?? false; } catch (_) {}
  // トーンマップ(pps.tonemapper は Tonemapper 列挙。PBR_NEUTRAL が 1.147 既定)
  const tm = document.querySelector("#effect-tonemap")?.value;
  if (tm && Cesium.Tonemapper?.[tm]) { try { pps.tonemapper = Cesium.Tonemapper[tm]; } catch (_) {} }
  // ライブラリステージの付け外し
  for (const [id, def] of Object.entries(POST_STAGE_DEFS)) {
    const on = document.querySelector(def.sel)?.checked ?? false;
    try {
      if (on && !postProcessCustomStages.has(id)) postProcessCustomStages.set(id, pps.add(def.create()));
      else if (!on && postProcessCustomStages.has(id)) { pps.remove(postProcessCustomStages.get(id)); postProcessCustomStages.delete(id); }
    } catch (error) { console.warn(`ポストプロセス ${id} の適用に失敗しました:`, error); }
  }
  // 地表大気(地平線ハロー)。既定は Cesium 同様 ON
  try { viewer.scene.globe.showGroundAtmosphere = document.querySelector("#effect-ground-atmosphere")?.checked ?? true; } catch (_) {}
  applyGlobeMaterialSetting();
  viewer.scene.requestRender();
}

// #effect-globe-material → globe.material(地形面マテリアル: Water/ElevationContour 等)
// scene3d: matuniforms=<JSON> でファブリックの uniforms を個別上書きできる
// (色→Color・[x,y]→Cartesian2/3/4・URL 文字列はテクスチャ参照としてそのまま)
function convertMaterialUniformValue(value) {
  if (Array.isArray(value) && value.every(n => typeof n === "number")) {
    if (value.length === 2) return new Cesium.Cartesian2(...value);
    if (value.length === 3) return new Cesium.Cartesian3(...value);
    if (value.length === 4) return new Cesium.Cartesian4(...value);
    return value;
  }
  if (typeof value === "string") {
    if (/^https?:\/\//i.test(value)) return resolveProjectUrl(value); // テクスチャ URL
    try { return Cesium.Color.fromCssColorString(value); } catch { return value; }
  }
  return value;
}

function applyGlobeMaterialSetting() {
  const type = document.querySelector("#effect-globe-material")?.value || "";
  try {
    viewer.scene.globe.material = type ? Cesium.Material.fromType(type) : undefined;
    const mat = viewer.scene.globe.material;
    const uniforms = inspectorScene3dSpec?.materialUniforms;
    if (mat && uniforms && typeof uniforms === "object") {
      for (const [key, value] of Object.entries(uniforms)) {
        try { mat.uniforms[key] = convertMaterialUniformValue(value); } catch (_) { /* uniforms 未定義キーは無視 */ }
      }
    }
  } catch (error) { console.warn("地表マテリアルの適用に失敗しました:", error); }
}

// QGIS 3D の平行光源(光源へ向かう方位 az/仰角 el)を DirectionalLight へ適用する(#60)。
// 参照点は先頭のカメラプリセット(なければ既定視点)で ENU→ECEF 変換する。
// light.direction は光の進行方向のため光源方向ベクトルを反転して渡す
function applyQgisDirectionalLight(spec) {
  const ref = cameraPresets[0] || {};
  const lon = Number.isFinite(ref.longitude) ? ref.longitude : DEFAULT_VIEW.longitude;
  const lat = Number.isFinite(ref.latitude) ? ref.latitude : DEFAULT_VIEW.latitude;
  const lam = Cesium.Math.toRadians(lon), phi = Cesium.Math.toRadians(lat);
  const az = Cesium.Math.toRadians(spec.az), el = Cesium.Math.toRadians(spec.el);
  const ce = Math.cos(el);
  const de = Math.sin(az) * ce, dn = Math.cos(az) * ce, du = Math.sin(el);
  const ex = -Math.sin(lam), ey = Math.cos(lam);
  const nx = -Math.sin(phi) * Math.cos(lam), ny = -Math.sin(phi) * Math.sin(lam), nz = Math.cos(phi);
  const ux = Math.cos(phi) * Math.cos(lam), uy = Math.cos(phi) * Math.sin(lam), uz = Math.sin(phi);
  const sx = de * ex + dn * nx + du * ux;
  const sy = de * ey + dn * ny + du * uy;
  const sz = dn * nz + du * uz;
  try {
    viewer.scene.light = new Cesium.DirectionalLight({
      direction: new Cesium.Cartesian3(-sx, -sy, -sz),
      ...(spec.color ? { color: Cesium.Color.fromCssColorString(spec.color) } : {}),
      ...(Number.isFinite(spec.intensity) ? { intensity: spec.intensity } : {}),
    });
    viewer.scene.globe.enableLighting = true;
    const inp = document.querySelector("#effect-terrain-lighting");
    if (inp) inp.checked = true;
    requestRender();
  } catch (error) { console.warn("light: DirectionalLight の適用に失敗しました", error); }
}

// tilecolor= の値を Cesium3DTileStyle の color 式へ正規化する。
// CSS 色(#hex・rgb()・色名)は color('...') で包み、式(${...}・条件式)はそのまま渡す
function tileStyleColorExpr(value) {
  const v = String(value || "").trim();
  if (/^(#[0-9a-f]{3,8}|rgba?\s*\(|hsla?\s*\()/i.test(v)) return `color('${v}')`;
  if (/^[a-z]+$/i.test(v) && !/^(true|false|color|rgb|rgba|hsl|hsla|regex)$/i.test(v)) return `color('${v}')`;
  return v;
}

// 3dtiles: 行のスタイルオプション → Cesium3DTileStyle(#audit)。
// tilestyle=<スタイルJSON URL> が最優先、なければ tilecolor=/tileshow=/tilepointsize= を合成
async function applyTilesetStyle(item, tileset) {
  if (!item || !tileset) return;
  try {
    if (item.tileStyleUrl) {
      tileset.style = await Cesium.Cesium3DTileStyle.fromUrl(proxyFetchUrl(item.tileStyleUrl, item.proxy));
      return;
    }
    const spec = {};
    if (item.tileStyleColor) spec.color = tileStyleColorExpr(item.tileStyleColor);
    if (item.tileStyleShow) spec.show = item.tileStyleShow;
    if (Number.isFinite(item.tileStylePointSize)) spec.pointSize = item.tileStylePointSize;
    if (Object.keys(spec).length) tileset.style = new Cesium.Cesium3DTileStyle(spec);
  } catch (error) {
    console.warn(`3D Tiles スタイルの適用に失敗しました: ${item.url}`, error);
  }
}

// clippoly= の値 → [ [lon,lat,lon,lat,…], … ] (度)。
// カンマ区切り座標列、または GeoJSON URL(Polygon/MultiPolygon の外周リングを採用)
async function clipPolygonRings(item) {
  const raw = String(item.clipPoly || "").trim();
  if (!raw) return [];
  if (/^[\s+\-\d.,]+$/.test(raw)) {
    const nums = raw.split(",").map(Number).filter(Number.isFinite);
    return nums.length >= 6 ? [nums] : [];
  }
  const gj = await (await fetch(proxyFetchUrl(raw, item.proxy))).json();
  const rings = [];
  const collect = geom => {
    if (!geom) return;
    if (geom.type === "Polygon") {
      if (geom.coordinates?.[0]?.length >= 3) rings.push(geom.coordinates[0].flat());
    } else if (geom.type === "MultiPolygon") {
      for (const poly of geom.coordinates || []) {
        if (poly?.[0]?.length >= 3) rings.push(poly[0].flat());
      }
    }
  };
  if (gj.type === "FeatureCollection") (gj.features || []).forEach(f => collect(f.geometry));
  else if (gj.type === "Feature") collect(gj.geometry);
  else collect(gj);
  return rings;
}

// tileopts=<JSON> / vector*= の値を Cesium3DTileset コンストラクタオプションへ変換する。
// 「JSON のキー名 = Cesium オプション名」方式。enum は文字列名を解決し、
// 色・NearFarScalar・Cartesian 配列など JSON で表せる Cesium 型だけここで復元する。
// 未知キーは Cesium 側で無視されるためそのまま渡す(将来版の新規オプション逃がし)。
function convertTilesetOptionValue(key, value) {
  const k = String(key || "").toLowerCase();
  if (typeof value === "string") {
    const enumMaps = {
      classificationtype: ["ClassificationType", { terrain: "TERRAIN", cesium3dtile: "CESIUM_3D_TILE", both: "BOTH" }],
      vectorblendoption: ["BlendOption", { opaque: "OPAQUE", translucent: "TRANSLUCENT" }],
      heightreference: ["HeightReference", { none: "NONE", clamp: "CLAMP_TO_GROUND", clamptoground: "CLAMP_TO_GROUND", relative: "RELATIVE_TO_GROUND", relativetoground: "RELATIVE_TO_GROUND" }],
      splitdirection: ["SplitDirection", { left: "LEFT", right: "RIGHT", none: "NONE" }],
    };
    const enumDef = enumMaps[k];
    if (enumDef) {
      const [enumName, aliases] = enumDef;
      const enumObj = Cesium[enumName];
      const normalized = String(value).replace(/[\s_-]+/g, "").toLowerCase();
      const enumKey = aliases[normalized] || String(value).toUpperCase();
      if (enumObj?.[enumKey] !== undefined) return enumObj[enumKey];
    }
    if (/color$/i.test(String(key)) && !/^https?:\/\//i.test(value)) {
      try { return Cesium.Color.fromCssColorString(value); } catch { return value; }
    }
    return value;
  }
  if (Array.isArray(value) && value.every(n => typeof n === "number")) {
    // Cesium3DTileset の2要素ベクトル(例: imageBasedLightingFactor)は Cartesian2。
    // NearFarScalar を取るオプションは現行 ConstructorOptions に無いため拡大解釈しない
    if (/factor$/i.test(String(key)) && value.length === 2) return new Cesium.Cartesian2(...value);
  }
  return value;
}

function applyTilesetConstructorSpec(tilesetOptions, jsonText) {
  try {
    const spec = JSON.parse(jsonText);
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) return;
    for (const [key, value] of Object.entries(spec)) {
      tilesetOptions[key] = convertTilesetOptionValue(key, value);
    }
  } catch (error) {
    console.warn("tileopts= の JSON 解釈に失敗しました:", error);
  }
}

// featureshow=<名前,…> / featurehide=<名前,…> → 3D Tiles 1.1 groups 由来の
// FeatureLayer.show(1.148 実験的 API)。show 指定時は列挙外を隠し、hide は個別に隠す。
function applyTilesetFeatureLayers(item, tileset) {
  try {
    const layers = tileset?.featureLayers;
    if (!layers || typeof layers.length !== "number" || !layers.length) return;
    const splitNames = value => String(value || "").split(",").map(s => s.trim()).filter(Boolean);
    const showNames = splitNames(item.featureShow);
    const hideNames = splitNames(item.featureHide);
    if (showNames.length) {
      const wanted = new Set(showNames);
      for (let i = 0; i < layers.length; i++) {
        const layer = layers.get(i);
        if (layer) layer.show = wanted.has(layer.name);
      }
    }
    for (const name of hideNames) {
      for (const layer of layers.getByName?.(name) || []) layer.show = false;
    }
  } catch (error) {
    console.warn(`3D Tiles featureLayers の適用に失敗しました: ${item.url}`, error);
  }
}

// 3dtiles: 行の追加オプション → 未露出 Cesium3DTileset プロパティ(engine-3dtiles 監査)。
// clippoly=/clipinverse= / customshader= / colorblend=・blendamount= / splitdir= /
// debug= / pcshade= / tiletime=。失敗は警告のみでタイルセット全体は落とさない
async function applyTilesetExtras(item, tileset) {
  if (!item || !tileset) return;
  // clippoly= + clipinverse=on → ClippingPolygonCollection
  // (既定=ポリゴン外側をクリップ=領域内だけ残す。inverse=内側を削る)
  if (item.clipPoly) {
    try {
      const rings = await clipPolygonRings(item);
      if (rings.length) {
        tileset.clippingPolygons = new Cesium.ClippingPolygonCollection({
          polygons: rings.map(r => new Cesium.ClippingPolygon({
            positions: Cesium.Cartesian3.fromDegreesArray(r),
          })),
          inverse: !!item.clipInverse,
        });
      }
    } catch (error) {
      console.warn(`3D Tiles クリッピングポリゴンの適用に失敗しました: ${item.url}`, error);
    }
  }
  // customshader=<JSON URL> → CustomShader。enum は JSON では表現できないので文字列を変換
  if (item.customShaderUrl) {
    try {
      const spec = await (await fetch(proxyFetchUrl(item.customShaderUrl, item.proxy))).json();
      if (typeof spec.lightingModel === "string") {
        const lm = { unlit: Cesium.LightingModel.UNLIT, pbr: Cesium.LightingModel.PBR };
        spec.lightingModel = lm[spec.lightingModel.toLowerCase()];
      }
      if (typeof spec.translucencyMode === "string") {
        const tm = {
          opaque: Cesium.CustomShaderTranslucencyMode.OPAQUE,
          translucent: Cesium.CustomShaderTranslucencyMode.TRANSLUCENT,
          inherit: Cesium.CustomShaderTranslucencyMode.INHERIT,
        };
        spec.translucencyMode = tm[spec.translucencyMode.toLowerCase()];
      }
      tileset.customShader = new Cesium.CustomShader(spec);
    } catch (error) {
      console.warn(`3D Tiles CustomShader の適用に失敗しました: ${item.url}`, error);
    }
  }
  // colorblend=highlight|replace|mix + blendamount=<0-1>
  if (item.colorBlendMode && Cesium.Cesium3DTileColorBlendMode[item.colorBlendMode] !== undefined) {
    tileset.colorBlendMode = Cesium.Cesium3DTileColorBlendMode[item.colorBlendMode];
  }
  if (Number.isFinite(item.colorBlendAmount)) tileset.colorBlendAmount = item.colorBlendAmount;
  // splitdir=left|right|none
  if (item.tileSplitDirection) {
    const m = {
      left: Cesium.SplitDirection.LEFT,
      right: Cesium.SplitDirection.RIGHT,
      none: Cesium.SplitDirection.NONE,
    };
    tileset.splitDirection = m[item.tileSplitDirection] ?? Cesium.SplitDirection.NONE;
  }
  // debug=colorize,freeze,bounds,contentbounds,geoerror,memory,stats,url,vrv,wireframe
  if (item.tileDebug?.length) {
    const dbg = {
      colorize: "debugColorizeTiles", freeze: "debugFreezeFrame",
      bounds: "debugShowBoundingVolume", contentbounds: "debugShowContentBoundingVolume",
      geoerror: "debugShowGeometricError", memory: "debugShowMemoryUsage",
      stats: "debugShowRenderingStatistics", url: "debugShowUrl",
      vrv: "debugShowViewerRequestVolume", wireframe: "debugWireframe",
    };
    for (const k of item.tileDebug) if (dbg[k]) tileset[dbg[k]] = true;
  }
  // pcshade=<JSON 一括> → pointCloudShading(edl= 系以外のメンバーもここで)
  if (item.pcShadeJson && tileset.pointCloudShading) {
    try {
      const spec = JSON.parse(item.pcShadeJson);
      const pcs = tileset.pointCloudShading;
      const nums = {
        baseresolution: "baseResolution", geometricerrorscale: "geometricErrorScale",
        maximumattenuation: "maximumAttenuation",
        eyedomelightingstrength: "eyeDomeLightingStrength",
        eyedomelightingradius: "eyeDomeLightingRadius",
      };
      const bools = {
        attenuation: "attenuation", eyedomelighting: "eyeDomeLighting",
        backfaceculling: "backFaceCulling", normalshading: "normalShading",
      };
      for (const [k, v] of Object.entries(spec)) {
        const lk = k.toLowerCase();
        if (nums[lk] && Number.isFinite(Number(v))) pcs[nums[lk]] = Number(v);
        else if (bools[lk]) pcs[bools[lk]] = !!v;
      }
    } catch (error) {
      console.warn(`pcshade= の JSON 適用に失敗しました: ${item.url}`, error);
    }
  }
  // tiletime=<ISO8601> → JulianDate(time-dynamic タイルセットの表示時刻)
  if (item.tileTime) {
    try {
      tileset.time = Cesium.JulianDate.fromIso8601(item.tileTime);
    } catch (error) {
      console.warn(`tiletime= の解釈に失敗しました: ${item.url}`, error);
    }
  }
}

function getCesiumTilesetOptions() {
  const sseInput = document.querySelector("#cesium-sse");
  const memoryInput = document.querySelector("#cesium-max-memory");
  const sse = sseInput ? Number(sseInput.value) : 16;
  const memoryMb = memoryInput ? Number(memoryInput.value) : 2048;
  return {
    maximumScreenSpaceError: Number.isFinite(sse) && sse >= 0 ? sse : 16,
    // maximumMemoryUsage(MB)はCesium 1.110で削除済み。cacheBytes(bytes)+
    // maximumCacheOverflowBytes=MAX_VALUE で旧挙動を再現する(Cesium移行ガイド)
    cacheBytes: Number.isFinite(memoryMb) && memoryMb >= 0 ? memoryMb * 1024 * 1024 : 2048 * 1024 * 1024,
    maximumCacheOverflowBytes: Number.MAX_VALUE,
    dynamicScreenSpaceError: document.querySelector("#cesium-dynamic-sse")?.checked ?? false,
    cullWithChildrenBounds: document.querySelector("#cesium-cull-children")?.checked ?? true,
    preferLeaves: document.querySelector("#cesium-prefer-leaves")?.checked ?? false,
    skipLevelOfDetail: document.querySelector("#cesium-skip-lod")?.checked ?? true,
  };
}

function cartesianToDegrees(cartesian) {
  try {
    const c = Cesium.Cartographic.fromCartesian(cartesian);
    return { lat: c.latitude * 180 / Math.PI, lng: c.longitude * 180 / Math.PI };
  } catch (e) { return null; }
}

function getEntityPosition(entity) {
  try {
    const time = viewer.clock && viewer.clock.currentTime;
    if (entity.position) {
      const pos = entity.position.getValue(time);
      if (pos) return pos;
    }
    if (entity.polygon) {
      const hierarchy = entity.polygon.hierarchy.getValue(time);
      const positions = hierarchy && hierarchy.positions;
      if (positions && positions.length) {
        let sum = new Cesium.Cartesian3(0, 0, 0);
        for (const p of positions) sum = Cesium.Cartesian3.add(sum, p, sum);
        return Cesium.Cartesian3.divideByScalar(sum, positions.length, new Cesium.Cartesian3());
      }
    }
    if (entity.polyline) {
      const positions = entity.polyline.positions.getValue(time);
      if (positions && positions.length) {
        let sum = new Cesium.Cartesian3(0, 0, 0);
        for (const p of positions) sum = Cesium.Cartesian3.add(sum, p, sum);
        return Cesium.Cartesian3.divideByScalar(sum, positions.length, new Cesium.Cartesian3());
      }
    }
  } catch (e) {}
  return null;
}

// 1地物分の properties を検索索引へ登録する。getDeg は新規値のときだけ呼ぶ遅延評価。
// 位置情報には layerId を持たせ、「全選択」検索の結果から所属レイヤーを特定できるようにする
function indexVectorFeatureProps(props, getDeg, attrSet, valuesMap, featureMap, allFeatureMap, layerId) {
  for (const key of Object.keys(props)) {
    const raw = props[key];
    if (raw == null || raw === "") continue;
    const val = (typeof raw === "object") ? JSON.stringify(raw) : String(raw);
    attrSet.add(key);
    if (!valuesMap[key]) valuesMap[key] = new Set();
    if (!valuesMap[key].has(val)) {
      valuesMap[key].add(val);
      if (!featureMap[key]) featureMap[key] = {};
      if (!featureMap[key][val]) {
        const deg = getDeg();
        if (deg && Number.isFinite(deg.lat) && Number.isFinite(deg.lng)) {
          const pos = { lat: deg.lat, lng: deg.lng, layerId };
          featureMap[key][val] = pos;
          if (!allFeatureMap[key]) allFeatureMap[key] = {};
          if (!allFeatureMap[key][val]) allFeatureMap[key][val] = pos;
        }
      }
    }
  }
}

// GeoJSON Feature から代表点(頂点座標の平均)を取り出す。primitive 描画レイヤーの索引用
function geoJsonFeatureDegrees(feature) {
  const geom = feature?.geometry;
  if (!geom) return null;
  let count = 0, lng = 0, lat = 0;
  const walk = coords => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === "number") { lng += coords[0]; lat += coords[1] || 0; count++; return; }
    coords.forEach(walk);
  };
  if (geom.type === "GeometryCollection") (geom.geometries || []).forEach(g => walk(g?.coordinates));
  else walk(geom.coordinates);
  return count ? { lat: lat / count, lng: lng / count } : null;
}

// 検索索引の逐次再構築のデバウンス。レイヤー1件の読込ごとに全件再走査すると
// レイヤー数×総地物数の二乗コストになるため、連続する要求は400msでまとめる。
// 最終状態は refreshLayersImpl 末尾で必ず同期的に構築される
let vectorSearchIndexTimer = null;
function scheduleVectorSearchIndexUpdate() {
  clearTimeout(vectorSearchIndexTimer);
  vectorSearchIndexTimer = setTimeout(() => {
    vectorSearchIndexTimer = null;
    buildVectorSearchIndex();
    updateVectorSearchUI();
  }, 400);
}

function buildVectorSearchIndex() {
  vectorSearchData = { all: { attributes: [], valuesByAttr: {}, featureByAttr: {} }, layers: {}, layerOptions: [] };
  const time = viewer.clock && viewer.clock.currentTime;
  const allAttrSet = new Set();
  const allValuesMap = {};
  const allFeatureMap = {};
  const commitLayerIndex = (id, title, attrSet, valuesMap, featureMap) => {
    const layerInfo = { title, attributes: [...attrSet].sort((a, b) => a.localeCompare(b)), valuesByAttr: {}, featureByAttr: {} };
    for (const attr of layerInfo.attributes) {
      layerInfo.valuesByAttr[attr] = [...valuesMap[attr]].sort((a, b) => a.localeCompare(b));
      layerInfo.featureByAttr[attr] = featureMap[attr] || {};
    }
    vectorSearchData.layers[id] = layerInfo;
    if (layerInfo.attributes.length) vectorSearchData.layerOptions.push({ id, title });
    for (const attr of layerInfo.attributes) {
      allAttrSet.add(attr);
      if (!allValuesMap[attr]) allValuesMap[attr] = new Set();
      for (const val of layerInfo.valuesByAttr[attr]) allValuesMap[attr].add(val);
    }
  };
  for (const { ds, id, title } of vectorDataSources) {
    // クエリ系レイヤー(duckdb:/sql:)は読み込み済み行だけの索引になるため対象外とし、
    // 検索は常にファイル全件を対象とする SQL フィルター(⏷)に一本化する
    const layerItem = layerState.get(id);
    const layerDecoder = layerItem && vectorDecoders.get(layerItem.type);
    if (isQueryDecoder(layerDecoder, layerItem)) continue;
    const attrSet = new Set();
    const valuesMap = {};
    const featureMap = {};
    try {
      // 件数上限で描画が切り捨てられたレイヤーも全件を検索対象にするため、
      // フルソース(item.geojsonSource)があれば描画済み entity ではなくそちらを索引する
      const fullSource = layerItem.geojsonSource;
      if (fullSource?.features?.length) {
        for (const feature of fullSource.features) {
          const props = feature?.properties;
          if (!props) continue;
          let cachedDeg;
          const getDeg = () => cachedDeg === undefined ? (cachedDeg = geoJsonFeatureDegrees(feature)) : cachedDeg;
          indexVectorFeatureProps(props, getDeg, attrSet, valuesMap, featureMap, allFeatureMap, id);
        }
      } else {
        for (const entity of ds.entities.values) {
          const props = (entity.properties && entity.properties.getValue) ? entity.properties.getValue(time) : (entity.properties || {});
          if (!props) continue;
          let cachedDeg;
          const getDeg = () => cachedDeg === undefined
            ? (cachedDeg = (() => { const c = getEntityPosition(entity); return c ? cartesianToDegrees(c) : null; })())
            : cachedDeg;
          indexVectorFeatureProps(props, getDeg, attrSet, valuesMap, featureMap, allFeatureMap, id);
        }
      }
    } catch (e) {}
    commitLayerIndex(id, title, attrSet, valuesMap, featureMap);
  }
  // primitive 描画(GeoJsonPrimitive)レイヤーは entity 非経由のため vectorDataSources に
  // 載らないが、描画時に保持した GeoJSON(item.geojsonSource)から索引する。
  // 検索パネルで選択されてオンデマンド読み込みされた未ロードレイヤー
  // (vectorSearchLoadedSources)も同じ経路で索引する。
  // クエリ系(duckdb:/sql:)は設計上対象外(検索は全件対象の SQL フィルターに一本化)
  const indexedIds = new Set(vectorDataSources.map(v => v.id));
  for (const id of layerOrder) {
    const item = layerState.get(id);
    const source = item && (item.geojsonSource || vectorSearchLoadedSources.get(id));
    if (!item || indexedIds.has(id) || !source?.features?.length) continue;
    const layerDecoder = vectorDecoders.get(item.type);
    if (isQueryDecoder(layerDecoder, item)) continue;
    const attrSet = new Set();
    const valuesMap = {};
    const featureMap = {};
    try {
      for (const feature of source.features) {
        const props = feature?.properties;
        if (!props) continue;
        let cachedDeg;
        const getDeg = () => cachedDeg === undefined ? (cachedDeg = geoJsonFeatureDegrees(feature)) : cachedDeg;
        indexVectorFeatureProps(props, getDeg, attrSet, valuesMap, featureMap, allFeatureMap, id);
      }
    } catch (e) {}
    commitLayerIndex(id, item.title || item.sourceTitle || id, attrSet, valuesMap, featureMap);
  }
  vectorSearchData.all.attributes = [...allAttrSet].sort((a, b) => a.localeCompare(b));
  for (const attr of vectorSearchData.all.attributes) {
    vectorSearchData.all.valuesByAttr[attr] = [...allValuesMap[attr]].sort((a, b) => a.localeCompare(b));
    vectorSearchData.all.featureByAttr[attr] = allFeatureMap[attr] || {};
  }
  // クエリ系レイヤー(duckdb:/sql:)は検索索引には載せない(検索は全件対象の SQL
  // フィルターに一本化)。属性値一覧の選択肢は索引ではなくレイヤー一覧から
  // 直接構築されるため、ここでは登録しない
}

// 表示中(visible)の索引済みレイヤーIDを返す。「表示レイヤ」検索の対象
// (表示中レイヤーは描画のために必ずロード済みなので索引にも載っている)
function getVisibleIndexedLayerIds() {
  return Object.keys((vectorSearchData && vectorSearchData.layers) || {}).filter(id => {
    const item = layerState.get(id);
    return item && item.visible;
  });
}

// 複数レイヤーの索引を1つのソース(attributes/valuesByAttr/featureByAttr)に集約する
function aggregateVectorSources(layerIds) {
  const attrSet = new Set();
  const valuesMap = {};
  const featureMap = {};
  for (const id of layerIds) {
    const src = vectorSearchData && vectorSearchData.layers && vectorSearchData.layers[id];
    if (!src) continue;
    for (const attr of src.attributes || []) {
      attrSet.add(attr);
      if (!valuesMap[attr]) valuesMap[attr] = new Set();
      if (!featureMap[attr]) featureMap[attr] = {};
      for (const val of src.valuesByAttr[attr] || []) {
        valuesMap[attr].add(val);
        const pos = src.featureByAttr && src.featureByAttr[attr] && src.featureByAttr[attr][val];
        if (pos && !featureMap[attr][val]) featureMap[attr][val] = pos;
      }
    }
  }
  const attributes = [...attrSet].sort((a, b) => a.localeCompare(b));
  const valuesByAttr = {};
  for (const attr of attributes) valuesByAttr[attr] = [...valuesMap[attr]].sort((a, b) => a.localeCompare(b));
  return { attributes, valuesByAttr, featureByAttr: featureMap };
}

function getCurrentVectorSource() {
  try {
    if (!vectorSearchData) return null;
    const layerSelect = document.querySelector("#vector-layer");
    const layerId = layerSelect ? layerSelect.value : "__all__";
    if (layerId === "__all__") return vectorSearchData.all || null;
    if (layerId === "__visible__") return aggregateVectorSources(getVisibleIndexedLayerIds());
    return (vectorSearchData.layers && vectorSearchData.layers[layerId]) || null;
  } catch (e) { return null; }
}

// 「全選択」検索の実行前に、未ロードの非クエリ系ベクターレイヤーをすべて読み込んで
// 索引する。読み込みは検索の実行時のみ(選択しただけでは読まない)。失敗レイヤーは
// vectorSearchLoadFailed で再試行を抑止する。読み込みが発生した場合 true を返す
async function ensureAllVectorSourcesIndexed() {
  const pending = getVectorSearchPendingLayers().filter(item => !vectorSearchLoadFailed.has(item.id));
  if (!pending.length) return false;
  const statusEl = document.querySelector("#vector-search-status");
  if (statusEl) statusEl.textContent = t("common.loading");
  await Promise.all(pending.map(async item => {
    try {
      const dec = vectorDecoders.get(item.type);
      const src = await loadVectorSourceCached(item, dec);
      if (src && Array.isArray(src.features)) vectorSearchLoadedSources.set(item.id, src);
    } catch (e) {
      vectorSearchLoadFailed.add(item.id);
      console.warn("[vector-search] layer load failed:", item.id, e);
    }
  }));
  buildVectorSearchIndex();
  updateVectorSearchUI();
  return true;
}

// 検索パネルのレイヤー選択肢に出す未ロード(未索引)レイヤー。
// 索引には載らないが選択肢には出し、実際に選択されたら読み込んで索引する
// (属性値一覧ウィジェットと同じオンデマンド方式)
function getVectorSearchPendingLayers() {
  const indexedIds = new Set(Object.keys((vectorSearchData && vectorSearchData.layers) || {}));
  return getOrderedLayerItems().filter(item => {
    if (indexedIds.has(item.id)) return false;
    const dec = vectorDecoders.get(item.type);
    if (isQueryDecoder(dec, item)) return false;
    return item.type === "geojson" || item.type === "layer" || item.type === "entities" || !!dec;
  });
}

function updateVectorSearchUI() {
  const layerSelect = document.querySelector("#vector-layer");
  const attrSelect = document.querySelector("#vector-attr");
  const valueSelect = document.querySelector("#vector-value");
  const flyBtn = document.querySelector("#vector-fly-btn");
  const status = document.querySelector("#vector-search-status");
  const data = vectorSearchData;
  if (!layerSelect) return;
  // クエリ系レイヤー(duckdb:/sql:)は読み込み済み行の索引が作れないため検索パネルには出さない
  // (検索は全件対象の SQL フィルターに一本化。索引には非クエリ系しか登録されない)
  const opts = (data && data.layerOptions) || [];
  const pending = getVectorSearchPendingLayers();
  const prevValue = layerSelect.value;
  const unloadedSuffix = t("vector.unloadedSuffix");
  let html = '<option value="__all__">' + escapeHtml(t("common.all")) + '</option>';
  html += '<option value="__visible__">' + escapeHtml(t("vector.visibleLayers")) + '</option>';
  for (const o of opts) {
    html += '<option value="' + escapeHtml(String(o.id)) + '">' + escapeHtml(o.title || o.id) + '</option>';
  }
  for (const o of pending) {
    html += '<option value="' + escapeHtml(String(o.id)) + '">' + escapeHtml((o.title || o.id) + unloadedSuffix) + '</option>';
  }
  layerSelect.innerHTML = html;
  if (prevValue && [...layerSelect.options].some(o => o.value === prevValue)) layerSelect.value = prevValue;
  layerSelect.disabled = (opts.length === 0 && pending.length === 0);
  if (attrSelect) {
    attrSelect.innerHTML = '<option value="__all__">' + escapeHtml(t("common.all")) + '</option>';
    attrSelect.disabled = true;
  }
  if (valueSelect) {
    valueSelect.innerHTML = '<option value="">' + escapeHtml(t("vector.valuePlaceholder")) + '</option>';
    valueSelect.disabled = true;
  }
  if (flyBtn) flyBtn.disabled = true;
  if (status) status.textContent = (data && data.all && data.all.attributes.length) ? t("vector.status.loaded", { count: data.all.attributes.length }) : t("vector.status.none");
  if (layerSelect && !layerSelect.disabled) {
    try { layerSelect.dispatchEvent(new Event("change")); } catch (e) {}
  }
  // 属性値一覧ウィジェットのレイヤー選択肢も索引に追従させる
  uiHooks.refreshVectorAttrWidget?.();
}

// WKB→GeoJSON・属性値の正規化・SQL クォートは vector-decode.js に集約し、
// gpkg-worker.js(Web Worker)からも import する。
// geoparquet:/flatgeobuf:/csv:/tsv: の全件デコードは shared/vector-load.js の
// 共通ローダーへ一本化(プレイヤー系エンジンと同一実装)

// GeoPackage の読み込みは gpkg-worker.js(module Worker)に委譲する。
// sql.js(SQLite WASM)の初期化・ファイル全体の fetch・WKB→GeoJSON デコードが
// すべて別スレッドで走るため、大量地物でも地図操作をブロックしない。
// Worker は開いた DB を url キーで保持するので、bbox=auto の表示範囲
// 再クエリや属性一覧のクエリは再ダウンロード無しで実行できる
let gpkgWorker = null;
let gpkgWorkerReqId = 0;
const gpkgWorkerPending = new Map();
function loadGpkgWorker() {
  if (!gpkgWorker) {
    // baseURI 基準で解決する(location.origin だと GitHub Pages の
    // /<repo>/<channel>/cesium/ 配下で /shared/ へ飛んで 404 になる)
    gpkgWorker = new Worker(new URL("../shared/gpkg-worker.js", document.baseURI), { type: "module" });
    gpkgWorker.onmessage = event => {
      const data = event.data || {};
      const pending = gpkgWorkerPending.get(data.reqId);
      if (!pending) return;
      gpkgWorkerPending.delete(data.reqId);
      if (data.error) pending.reject(new Error(data.error));
      else pending.resolve(data);
    };
    gpkgWorker.onerror = event => {
      const error = new Error(event.message || "gpkg-worker の実行に失敗しました");
      for (const pending of gpkgWorkerPending.values()) pending.reject(error);
      gpkgWorkerPending.clear();
      // 起動失敗した Worker を保持し続けると以後の呼出が永久に応答無し
      // (loading 固着)になるため破棄して次回作り直せるようにする
      try { gpkgWorker.terminate(); } catch (e) { /* ignore */ }
      gpkgWorker = null;
    };
  }
  return gpkgWorker;
}
function gpkgWorkerCall(cmd, params = {}) {
  return new Promise((resolve, reject) => {
    const reqId = ++gpkgWorkerReqId;
    gpkgWorkerPending.set(reqId, { resolve, reject });
    loadGpkgWorker().postMessage({ cmd, reqId, ...params });
  });
}
// インスペクター/プロジェクト変更時に Worker が保持する DB を破棄する
function resetGpkgWorkerDbs() {
  if (gpkgWorker) gpkgWorker.postMessage({ cmd: "reset", reqId: 0 });
}

// gpkg:/geopackage: 行、または duckdb: で .gpkg/format=gpkg を指すレイヤーは
// DuckDB ではなく sql.js(Worker)経路で読まれる
function isGpkgBackedItem(item) {
  if (!item) return false;
  if (item.type === "gpkg" || item.type === "geopackage") return true;
  if (item.type === "duckdb") {
    const format = String(item.format || "").toLowerCase();
    return format === "gpkg" || /\.gpkg([?#]|$)/i.test(item.url || "");
  }
  return false;
}

// GeoPackage(.gpkg)を Worker 内の sql.js で読み GeoJSON 化する。
// table= で地物テーブルを指定、省略時は gpkg_geometry_columns の先頭テーブル。
// where=/limit=/columns= は SQL の絞り込み、bbox=auto は GPkgBinary
// エンベロープによる表示範囲フィルター(item.bboxBounds に現在の表示範囲)。
// QGIS が「データベースに保存」したスタイル(layer_styles テーブルの QML)があれば
// useAsDefault を優先してコンパイルし item.qmlStyle に保持する
// (style= 明示指定があるときはそちらを優先し埋め込みは使わない)
async function loadGeoPackageAsGeoJson(item) {
  const fetchUrl = proxyFetchUrl(item.url, item.proxy);
  const res = await gpkgWorkerCall("load", {
    url: fetchUrl,
    // プロキシ経由が失敗した場合の直接取得用(同一URLなら不要)
    directUrl: fetchUrl === item.url ? null : item.url,
    table: item.gpkgTable || null,
    where: item.where || null,
    limit: item.limit || null,
    columns: item.columns || null,
    bbox: item.bboxAuto ? item.bboxBounds : null,
    wantStyle: !item.styleUrl && !item.qmlStyle,
    // gpkgstyle=styleName: layer_styles 内の任意スタイルを選択(既定は useAsDefault)
    styleName: item.opts?.gpkgstyle || null,
  });
  if (res.total != null) {
    console.info(`[gpkg] ${item.title}: 検索ヒット全 ${res.total} 件 / 表示範囲内 ${res.count} 件`);
  }
  // GPKG メタ(srs/拡張/列タイトル)と未対応警告。警告は Worker 側で url+table 毎に
  // 重複排除済みのため、そのまま console へ流す
  if (res.warnings?.length) console.warn(`GPKG (${item.title}): ${res.warnings.join(" / ")}`);
  item.gpkgMeta = {
    kind: res.kind || "features",
    srs: res.srs || null,
    extensions: res.extensions || [],
    columnMeta: res.columnMeta || null,
    styles: res.styles || null,
    styleName: res.styleName || null,
    styleNames: res.styleNames || null,
  };
  if (res.qml) {
    const style = compileQmlStyle(res.qml, item.url, undefined, "cesium");
    item.qmlStyle = style;
    item.fieldMeta = style?.fields || null;
    if (style?.warnings?.length) console.warn(`GPKG 埋め込みスタイル (${item.url}):`, style.warnings.join(" / "));
  } else if (res.sld) {
    // layer_styles の styleSLD(QML 無し)は SLD サブセットパーサで適用
    try {
      const { compileSldStyle } = await import("../shared/sld-style.js");
      const style = compileSldStyle(res.sld, item.url, "cesium");
      item.qmlStyle = style;
      item.fieldMeta = style?.fields || null;
      if (style?.warnings?.length) console.warn(`GPKG 埋め込みSLDスタイル (${item.url}):`, style.warnings.join(" / "));
    } catch (e) { console.warn(`GPKG 埋め込みSLDスタイル適用失敗 (${item.url}):`, e); }
  } else {
    // OGC 24-050 Portrayal: layer_styles が無い表は mbstyle シートを
    // compileQmlStyle 互換 spec へ変換して適用(GeoDataClass 紐付けは
    // maplibre applyGpkgPortrayal と同規則)
    const hasMb = (res.styles?.list || []).some(s => (s.formats || []).some(f => String(f).toLowerCase() === "mbstyle"));
    // style= 外部指定・既適用スタイルがある場合は埋め込み Portrayal を使わない
    // (wantStyle と同じ優先順位規約)
    if (hasMb && !item.styleUrl && !item.qmlStyle) {
      try {
        const reg = await gpkgWorkerCall("style", { url: fetchUrl, directUrl: fetchUrl === item.url ? null : item.url });
        const { selectGpkgMbstyleSheets, compileMbstyle } = await import("../shared/mbstyle-style.js");
        const sheets = selectGpkgMbstyleSheets(reg, {
          table: item.gpkgTable || res.table || "",
          gpkgstyle: item.opts?.gpkgstyle || "",
        });
        if (sheets.length) {
          const style = await compileMbstyle(sheets.map(s => s.mbstyle), item.url, "cesium",
            reg.symbols || null, reg.fonts || null);
          item.qmlStyle = style;
          if (style?.warnings?.length) console.warn(`GPKG Portrayal(mbstyle) (${item.url}):`, style.warnings.join(" / "));
          item._gpkgPortrayal = {
            done: true, mode: "compiled",
            style: sheets[0].style?.style || sheets[0].style?.uri || null,
            sheets: sheets.length,
            layers: sheets.reduce((n, s) => n + (s.mbstyle?.layers?.length || 0), 0),
            symbols: (reg.symbols || []).length,
            fonts: (reg.fonts || []).map(f => f.name).filter(Boolean),
          };
          console.info(`GPKG Portrayal: ${item.title} に mbstyle を適用しました(${item._gpkgPortrayal.layers}レイヤ)`);
        }
      } catch (e) { console.warn(`GPKG Portrayal(mbstyle) 適用失敗 (${item.url}):`, e); }
    }
  }
  // gpkg_data_columns(schema 拡張)の列タイトルを属性パネルの列名エイリアスへ
  // 補完する。QML の <aliases> があればそちらを優先
  if (res.columnMeta) {
    const fm = item.fieldMeta || (item.fieldMeta = {});
    const alias = fm.alias || (fm.alias = {});
    for (const [col, m] of Object.entries(res.columnMeta)) {
      if (m?.title && !alias[col]) alias[col] = m.title;
    }
  }
  return res.geojson;
}

// 属性値一覧ウィジェット用: クエリ系扱いの GPKG レイヤーの属性行を Worker 内の
// DB に直接クエリして取得する。表示用の絞り込み(bbox/limit)は適用せず、
// where= の全件を対象にする(検索は常に全件検索の方針)
async function queryGpkgAttributeRows(item, searchText, wantGeom = false) {
  const fetchUrl = proxyFetchUrl(item.url, item.proxy);
  const res = await gpkgWorkerCall("attrs", {
    url: fetchUrl,
    directUrl: fetchUrl === item.url ? null : item.url,
    table: item.gpkgTable || null,
    where: item.where || null,
    columns: item.columns || null,
    searchText: searchText || "",
    wantGeom,
  });
  if (res.warnings?.length) console.warn(`GPKG (${item.title}): ${res.warnings.join(" / ")}`);
  return { attributes: res.attributes, rows: res.rows, columnMeta: res.columnMeta || null };
}

// DuckDB-WASM を CDN から遅延ロードし、SQL で絞り込んでから GeoJSON 化する重い経路。
// hyparquet より重い代わりに WHERE/LIMIT/列選択・空間述語・CSV/JSON 等の
// 複数フォーマットを1エンジンで扱える。Worker は jsdelivr を直指定すると
// cross-origin で起動できないため blob + importScripts で包む。
// CDN 資産(~60MB: 本体wasm+拡張)は sw-duckdb.js(Service Worker)が
// CacheStorage に永続キャッシュするため、実際のダウンロードはバージョンごとに初回のみ
const DUCKDB_WASM_VERSION = "1.32.0";
// Service Worker(sw-duckdb.js)の CacheStorage に本体 wasm が既にあれば
// 初期化のダウンロードは実質無料(ディスク読み込み)とみなせる
async function duckDbAssetsCached() {
  try {
    if (!("caches" in window)) return false;
    const keys = await caches.open("kasugai-duckdb-wasm").then(c => c.keys());
    return keys.some(request => /duckdb-(eh|mvp|coi)\.wasm/.test(request.url));
  } catch (e) { return false; }
}

let duckDbLoaderPromise = null;
function loadDuckDb() {
  if (!duckDbLoaderPromise) {
    const loading = (async () => {
      const duckdb = await import(`https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@${DUCKDB_WASM_VERSION}/+esm`);
      const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
      const workerUrl = URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(bundle.mainWorker)});`], { type: "text/javascript" }));
      const worker = new Worker(workerUrl);
      const logger = duckdb.VoidLogger ? new duckdb.VoidLogger() : new duckdb.ConsoleLogger();
      const db = new duckdb.AsyncDuckDB(logger, worker);
      await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
      URL.revokeObjectURL(workerUrl);
      const conn = await db.connect();
      // 拡張ロードはネットワーク取得を伴うため失敗を許容し、可能な範囲で動作する
      try { await conn.query("INSTALL httpfs; LOAD httpfs;"); } catch (error) { console.warn("DuckDB httpfs 拡張の読み込みに失敗:", error); }
      let spatial = false;
      try {
        await conn.query("INSTALL spatial; LOAD spatial;");
        spatial = true;
      } catch (error) {
        console.warn("DuckDB spatial 拡張の読み込みに失敗。WKB/GeoJSONテキストのパススルーのみで動作します:", error);
      }
      // parquet はほぼ必須のため先に入れておく(autoload による途中停止を避ける)
      try { await conn.query("INSTALL parquet; LOAD parquet;"); } catch (error) { /* autoload に任せる */ }
      console.info(`[duckdb] 初期化完了 (spatial: ${spatial})`);
      return { conn, spatial };
    })();
    // 初期化に失敗した Promise は保持せず、次回呼び出しでリトライできるようにする
    loading.catch(() => { if (duckDbLoaderPromise === loading) duckDbLoaderPromise = null; });
    duckDbLoaderPromise = loading;
  }
  return duckDbLoaderPromise;
}

// quoteSqlIdent/quoteSqlLiteral は vector-decode.js から import(Worker と共有)

// DESCRIBE で列名と型(大文字)の一覧を取得する
async function describeDuckDbColumns(conn, selectSql) {
  const table = await conn.query(`DESCRIBE ${selectSql}`);
  return table.toArray().map(row => {
    const plain = typeof row.toJSON === "function" ? row.toJSON() : { ...row };
    return { name: String(plain.column_name), type: String(plain.column_type || "").toUpperCase() };
  });
}

// 結果列からジオメトリ列を推定する。優先順: geom= 指定 > GEOMETRY型 > 慣用名 > BLOB列
function resolveDuckDbGeometryColumn(columns, geomName) {
  if (geomName) {
    const col = columns.find(c => c.name === geomName);
    if (!col) throw new Error(`geom= で指定した列が見つかりません: ${geomName}`);
    return col;
  }
  return columns.find(c => c.type.includes("GEOMETRY") || c.type.includes("WKB"))
    || columns.find(c => /^(geometry|geom|wkb|the_geom)$/i.test(c.name))
    || columns.find(c => c.type === "BLOB")
    || null;
}

// 経度・緯度列を解決する(lon=/lat= 指定または慣用名の自動検出)
function resolveDuckDbLonLat(columns, lonName, latName) {
  const find = (explicit, re) => {
    if (explicit) {
      if (!columns.some(c => c.name === explicit)) throw new Error(`指定した列が見つかりません: ${explicit}`);
      return explicit;
    }
    return columns.find(c => re.test(c.name))?.name || null;
  };
  const lon = find(lonName, /^(lon|lng|longitude)$/i);
  const lat = find(latName, /^(lat|latitude)$/i);
  if ((lon || lat) && !(lon && lat)) throw new Error("経度・緯度の列を両方特定できません(lon=/lat= で指定してください)");
  return lon && lat ? { lon, lat } : null;
}

// ジオメトリ列を GEOMETRY 型として取り出す式(spatial 拡張が必要)。WHERE 句の述語にも使う
function duckDbGeometryCastExpr(col) {
  const name = quoteSqlIdent(col.name);
  if (col.type.includes("GEOMETRY")) return name;
  // WKB は環境により BLOB / WKB_BLOB 型で返るため両方を対象にする
  if (col.type === "BLOB" || col.type.includes("WKB")) return `TRY(ST_GeomFromWKB(${name}))`;
  return `COALESCE(TRY(ST_GeomFromText(${name})), TRY(ST_GeomFromGeoJSON(${name})))`;
}

// ジオメトリ列を取り出す SELECT 式を組み立てる。spatial 拡張があれば WKB バイナリ化して返し
// (テキストシリアライズと JSON.parse の往復を避ける)、無ければ生値を返して JS 側の
// WKB/GeoJSON テキストパースに委ねる
function duckDbGeometryExpr(col, spatial) {
  if (!spatial) return quoteSqlIdent(col.name);
  return `ST_AsWKB(${duckDbGeometryCastExpr(col)})`;
}

// 表示範囲連動フィルター(bbox=auto / :bbox プレースホルダ)が有効なレイヤーか
function isViewportQueryLayer(item) {
  return !!item && (((item.type === "duckdb" || isGpkgBackedItem(item)) && item.bboxAuto)
    || (item.type === "sql" && /:bbox\b/i.test(item.query || ""))
    // flatgeobuf:/fgb: は Range 読み出しが初回ロードで成功した場合のみ再クエリ対象
    // (_fgbRanged===false は索引なし・Range 非対応で全件へ落ちた印)
    || ((item.type === "flatgeobuf" || item.type === "fgb") && item.bboxAuto && item._fgbRanged !== false)
    // geoparquet:/parquet: も同様(_gpRanged===false は covering/stats 無し・
    // Range 非対応で全件へ落ちた印)
    || ((item.type === "geoparquet" || item.type === "parquet") && item.bboxAuto && item._gpRanged !== false));
}

const DUCKDB_WORLD_ENVELOPE = "ST_MakeEnvelope(-180, -90, 180, 90)";
let duckDbBBoxWarned = false;

// 現在の表示範囲を経度範囲配列として返す(日付変更線またぎは2区間)。
// covering bbox 列への範囲述語(row group 統計スキップ)に使う
function getViewRanges() {
  const rect = viewer.camera.computeViewRectangle(viewer.scene.globe.ellipsoid);
  if (!rect) return null;
  const normLon = deg => {
    const lon = ((deg + 180) % 360 + 360) % 360 - 180;
    return lon === -180 ? 180 : lon;
  };
  const west = normLon(Cesium.Math.toDegrees(rect.west));
  const east = normLon(Cesium.Math.toDegrees(rect.east));
  const south = Math.max(-89.9, Math.min(89.9, Cesium.Math.toDegrees(rect.south)));
  const north = Math.max(-89.9, Math.min(89.9, Cesium.Math.toDegrees(rect.north)));
  // west === east は ±180 が両端に丸まる全球表示の退化ケース(幅ゼロになるのを防ぐ)
  const ranges = west === east ? [{ west: -180, east: 180 }]
    : west < east ? [{ west, east }]
    : [{ west, east: 180 }, { west: -180, east }];
  return { ranges, south, north };
}

// 現在の表示範囲を ST_MakeEnvelope の SQL 式として返す。日付変更線またぎは2分割の UNION にする
function getViewEnvelopeSql() {
  const bounds = getViewRanges();
  if (!bounds) return null;
  const env = r => `ST_MakeEnvelope(${r.west}, ${bounds.south}, ${r.east}, ${bounds.north})`;
  return bounds.ranges.length === 1 ? env(bounds.ranges[0]) : `ST_Union(${env(bounds.ranges[0])}, ${env(bounds.ranges[1])})`;
}

// 表示範囲連動レイヤーのフィルター状態を現在のカメラ範囲で更新する
function updateViewportFilter(item) {
  item.bboxFilter = getViewEnvelopeSql() || DUCKDB_WORLD_ENVELOPE;
  item.bboxBounds = getViewRanges();
}

// viewport クエリの同一判定キー。表示範囲(1e-5 度≈1m 単位に丸め)と
// クエリに影響するレイヤー状態(where/query/time 系)から作る。
// キーが同じ再クエリは結果も同じため再構築する意味がない
function viewportQueryKey(item) {
  const b = item.bboxBounds;
  const round = n => Math.round(n * 1e5) / 1e5;
  const bb = b ? [round(b.south), round(b.north), ...(b.ranges || []).flatMap(r => [round(r.west), round(r.east)])].join(",") : "";
  return [bb, item.where, item.query, item.timeField, item.timeEndField, item.timeSpan].join("|");
}

// covering bbox 列への範囲述語を組み立てる(row group の min/max 統計による読み飛ばしが効く)
function duckDbCoveringPredicate(refs, bounds) {
  if (!bounds) return null;
  const lon = bounds.ranges.map(r => `(${refs.xmax} >= ${r.west} AND ${refs.xmin} <= ${r.east})`).join(" OR ");
  return `((${lon}) AND ${refs.ymax} >= ${bounds.south} AND ${refs.ymin} <= ${bounds.north})`;
}

// GeoParquet 1.1 covering.bbox 列を parquet_kv_metadata の geo メタデータから検出する
async function detectDuckDbCoveringFromMetadata(conn, url) {
  try {
    const table = await conn.query(`SELECT key, value FROM parquet_kv_metadata(${quoteSqlLiteral(url)}) WHERE key = 'geo'`);
    const row = table.toArray()[0];
    if (!row) return null;
    const raw = row.value;
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw instanceof Uint8Array ? raw : new Uint8Array(raw));
    const geo = JSON.parse(text);
    const covering = geo?.columns?.[geo.primary_column]?.covering?.bbox;
    if (!covering) return null;
    const ref = path => Array.isArray(path) && path.length ? path.map(quoteSqlIdent).join(".") : null;
    const refs = { xmin: ref(covering.xmin), xmax: ref(covering.xmax), ymin: ref(covering.ymin), ymax: ref(covering.ymax) };
    if (!refs.xmin || !refs.xmax || !refs.ymin || !refs.ymax) return null;
    // covering のルート列は表示用属性ではないため出力から除く
    const exclude = new Set([covering.xmin, covering.xmax, covering.ymin, covering.ymax].map(p => Array.isArray(p) ? p[0] : null).filter(Boolean));
    return { refs, exclude };
  } catch { return null; }
}

// covering bbox 列を解決する。優先順: covering= 明示指定 > geo メタデータ > 慣用名 xmin/xmax/ymin/ymax
async function resolveDuckDbCoveringColumns(conn, item, columns) {
  if (Array.isArray(item.covering) && item.covering.length === 4) {
    const [xmin, xmax, ymin, ymax] = item.covering;
    return { refs: { xmin: quoteSqlIdent(xmin), xmax: quoteSqlIdent(xmax), ymin: quoteSqlIdent(ymin), ymax: quoteSqlIdent(ymax) }, exclude: new Set(item.covering) };
  }
  const format = String(item.format || "").toLowerCase();
  const isParquet = format === "parquet" || (!format && /\.parquet([?#]|$)/i.test(item.url || ""));
  if (isParquet) {
    const detected = await detectDuckDbCoveringFromMetadata(conn, item.url);
    if (detected) return detected;
  }
  const find = name => columns.find(c => c.name.toLowerCase() === name)?.name;
  if (["xmin", "xmax", "ymin", "ymax"].every(n => find(n))) {
    return { refs: { xmin: quoteSqlIdent(find("xmin")), xmax: quoteSqlIdent(find("xmax")), ymin: quoteSqlIdent(find("ymin")), ymax: quoteSqlIdent(find("ymax")) }, exclude: new Set() };
  }
  return null;
}

// DuckDB の行値から GeoJSON ジオメトリを取り出す
// (WKBバイナリ / 既にオブジェクト化済みのジオメトリ / GeoJSONテキスト を受理)
function duckDbValueToGeometry(value) {
  if (value instanceof Uint8Array) return wkbToGeoJsonGeometry(value);
  if (value && typeof value === "object" && typeof value.type === "string" && ("coordinates" in value || "geometries" in value)) return value;
  if (typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("{")) {
      try {
        const geom = JSON.parse(text);
        return geom && typeof geom.type === "string" ? geom : null;
      } catch { return null; }
    }
  }
  return null;
}

// Arrow Table の行を GeoJSON FeatureCollection に変換する。
// __geom__ 列をジオメトリとして使い、lonlat 指定時は JS 側で Point を生成する
function duckDbTableToGeoJson(table, lonlat) {
  const fields = table.schema.fields.map(field => field.name);
  const geomKey = fields.includes("__geom__") ? "__geom__" : null;
  const features = [];
  for (const row of table.toArray()) {
    let geometry = geomKey ? duckDbValueToGeometry(row[geomKey]) : null;
    if (!geometry && lonlat) {
      const x = Number(row[lonlat.lon]);
      const y = Number(row[lonlat.lat]);
      if (Number.isFinite(x) && Number.isFinite(y)) geometry = { type: "Point", coordinates: [x, y] };
    }
    if (!geometry) continue;
    const properties = {};
    for (const name of fields) {
      if (name === geomKey) continue;
      properties[name] = sanitizeVectorPropertyValue(row[name]);
    }
    features.push({ type: "Feature", geometry, properties });
  }
  return { type: "FeatureCollection", features };
}

// duckdb: のソース SQL 式(format= または拡張子から自動判別)
// proxy=on 時はローカルサーバーの /api/fetch 経由に書き換える(Range 転送対応)
function duckDbSourceSql(item) {
  const literal = quoteSqlLiteral(proxyFetchUrl(item.url, item.proxy));
  const format = String(item.format || "").toLowerCase();
  return format === "parquet" ? `read_parquet(${literal})` :
    format === "csv" || format === "tsv" ? `read_csv_auto(${literal})` :
    format === "json" || format === "geojson" ? `read_json_auto(${literal})` :
    format === "read" ? `ST_Read(${literal})` :
    literal; // 省略時は拡張子から自動判別(置換スキャン)
}

// duckdb: レイヤー。単一ファイルを読み、where=/limit= で絞り込んでから描画する
async function loadDuckDbLayerAsGeoJson(item) {
  // .gpkg は ST_Read が非COI環境でスレッド生成に失敗するため sql.js 経路へ振り分ける。
  // layer_styles(QGIS 埋め込みスタイル)の取得もこの経路で行う
  const format = String(item.format || "").toLowerCase();
  if (format === "gpkg" || /\.gpkg([?#]|$)/i.test(item.url || "")) {
    return loadGeoPackageAsGeoJson(item);
  }
  const { conn, spatial } = await loadDuckDb();
  const source = duckDbSourceSql(item);
  const columns = await describeDuckDbColumns(conn, `SELECT * FROM ${source}`);
  const geomCol = resolveDuckDbGeometryColumn(columns, item.geom);
  const lonlat = geomCol ? null : resolveDuckDbLonLat(columns, item.lon, item.lat);
  if (!geomCol && !lonlat) throw new Error("ジオメトリ列が見つかりません(geom= または lon=/lat= で指定できます)");
  // covering bbox 列(GeoParquet 1.1)があれば xmin/xmax/ymin/ymax の範囲述語で
  // row group 統計スキップが効く。表示範囲フィルター指定時のみ解決する
  const covering = item.bboxFilter ? await resolveDuckDbCoveringColumns(conn, item, columns) : null;
  if (item.columns?.length) {
    const missing = item.columns.filter(name => !columns.some(c => c.name === name));
    if (missing.length) throw new Error(`columns= の列が見つかりません: ${missing.join(", ")}`);
  }
  const geomExpr = geomCol ? `${duckDbGeometryExpr(geomCol, spatial)} AS "__geom__"` : null;
  const excludeCols = geomCol ? [geomCol.name, ...(covering ? [...covering.exclude] : [])] : [];
  const select = geomCol
    ? (item.columns?.length
        ? `SELECT ${item.columns.map(quoteSqlIdent).join(", ")}, ${geomExpr}`
        : `SELECT * EXCLUDE (${excludeCols.map(quoteSqlIdent).join(", ")}), ${geomExpr}`)
    : "SELECT *";
  const predicates = [];
  if (item.where) predicates.push(`(${item.where})`);
  // 表示範囲連動フィルター(bbox=auto): covering 列があれば統計スキップ可能な範囲述語で先に絞り、
  // spatial があれば ST_Intersects で精密判定する。covering のみでも近似フィルターとして機能する
  if (item.bboxFilter) {
    const coveringPred = covering ? duckDbCoveringPredicate(covering.refs, item.bboxBounds) : null;
    if (coveringPred) predicates.push(coveringPred);
    const operand = geomCol
      ? (spatial ? duckDbGeometryCastExpr(geomCol) : null)
      : (spatial ? `ST_Point(${quoteSqlIdent(lonlat.lon)}, ${quoteSqlIdent(lonlat.lat)})` : null);
    if (operand) predicates.push(`ST_Intersects(${operand}, ${item.bboxFilter})`);
    else if (!coveringPred && !duckDbBBoxWarned) {
      duckDbBBoxWarned = true;
      console.warn("bbox フィルターには spatial 拡張または covering bbox 列が必要です。全件読み込みで動作します");
    }
  }
  const clauses = [];
  if (predicates.length) clauses.push(`WHERE ${predicates.join(" AND ")}`);
  if (item.limit) clauses.push(`LIMIT ${Math.floor(item.limit)}`);
  const sql = `${select} FROM ${source} ${clauses.join(" ")}`;
  console.info(`[duckdb] ${item.title}: ${sql}`);
  const table = await conn.query(sql);
  const geojson = duckDbTableToGeoJson(table, lonlat);
  console.info(`[duckdb] ${item.title}: ${geojson.features.length} 件`);
  // 検索は常に全件対象: bbox=auto で表示が表示範囲に絞られていても、
  // where= のヒット数は bbox なしの COUNT(*) で全件として数えて併記する
  if (item.bboxFilter && item.where) {
    try {
      const countTable = await conn.query(`SELECT COUNT(*) AS "n" FROM ${source} WHERE (${item.where})`);
      const total = Number(countTable.toArray()[0]?.n ?? 0);
      console.info(`[duckdb] ${item.title}: 検索ヒット全 ${total} 件 / 表示範囲内 ${geojson.features.length} 件`);
    } catch (e) { /* 件数取得は補助情報のため失敗は無視 */ }
  }
  return geojson;
}

// sql: レイヤー。任意の SELECT 文を実行し、結果のジオメトリ列を GeoJSON 化して描画する
function resolveProjectSql(query) {
  const tokens = [...query.matchAll(/--[^\n]*|\/\*[\s\S]*?\*\/|\$\$[\s\S]*?\$\$|'(?:''|[^'])*'|"(?:""|[^"])*"|[a-zA-Z_][a-zA-Z0-9_]*|[^\s]/g)];
  const readers = /^(?:read_(?:csv(?:_auto)?|json(?:_auto|_objects|_objects_auto)?|ndjson(?:_auto|_objects)?|parquet)|parquet_scan|st_read|st_readosm)$/i;
  const stack = [];
  let previous = "", offset = 0, out = "";
  for (const token of tokens) {
    const value = token[0];
    if (value.startsWith("--") || value.startsWith("/*")) continue;
    const top = stack[stack.length - 1];
    if (value === "(" || value === "[") {
      stack.push({ close: value === "(" ? ")" : "]", files: value === "(" ? readers.test(previous) : !!top?.files });
    } else if (value === ")" || value === "]") {
      stack.pop();
    } else if (value === "," && top?.close === ")") {
      top.files = false;
    } else if ((value.startsWith("'") || value.startsWith('"')) && (top?.files || /^(from|join)$/i.test(previous))) {
      const quote = value[0];
      const path = value.slice(1, -1).replaceAll(quote + quote, quote);
      if (/^(?:\.\/)?(?:\.\.\/)*(?:canvas_data|DATA)\//i.test(path) || parseLocalFileReference(path)) {
        out += query.slice(offset, token.index) + quoteSqlLiteral(new URL(resolveProjectUrl(path), window.location.href).href);
        offset = token.index + value.length;
      }
    }
    previous = value;
  }
  return out + query.slice(offset);
}

async function loadDuckDbQueryAsGeoJson(item) {
  const { conn, spatial } = await loadDuckDb();
  // サブクエリとして包むため末尾のセミコロンは除去する
  const query = resolveProjectSql(String(item.query || "").replace(/;+\s*$/, ""));
  // :bbox プレースホルダは表示範囲の envelope に置換される(含まれていれば範囲連動レイヤーになる)
  let effectiveQuery = query;
  if (/:bbox\b/i.test(query)) {
    if (!spatial) throw new Error("sql: の :bbox プレースホルダには spatial 拡張が必要です");
    effectiveQuery = query.replace(/:bbox\b/gi, item.bboxFilter || DUCKDB_WORLD_ENVELOPE);
  }
  const columns = await describeDuckDbColumns(conn, `SELECT * FROM (${effectiveQuery})`);
  const geomCol = resolveDuckDbGeometryColumn(columns, null);
  const lonlat = geomCol ? null : resolveDuckDbLonLat(columns, null, null);
  if (!geomCol && !lonlat) throw new Error("クエリ結果にジオメトリ列がありません(ジオメトリ列、または lon/lat 列が必要です)");
  const geomExpr = geomCol ? `${duckDbGeometryExpr(geomCol, spatial)} AS "__geom__"` : null;
  const sql = geomCol
    ? `SELECT * EXCLUDE (${quoteSqlIdent(geomCol.name)}), ${geomExpr} FROM (${effectiveQuery})`
    : `SELECT * FROM (${effectiveQuery})`;
  console.info(`[duckdb] ${item.title}: ${sql}`);
  const table = await conn.query(sql);
  const geojson = duckDbTableToGeoJson(table, lonlat);
  console.info(`[duckdb] ${item.title}: ${geojson.features.length} 件`);
  return geojson;
}

// 属性値一覧ウィジェット用: クエリ系レイヤーの属性行を DuckDB から取得する。
// 表示用の絞り込み(bbox/limit)は適用せず、where=/ユーザークエリの全件を対象にする
// (検索は常に全件検索の方針)。searchText は属性列への ILIKE 検索として SQL に
// 変換する。LIMIT は付けず全件を取得し、表示側(DOM)だけ上限で切る。
// 位置は spatial の ST_Centroid か lon/lat 列から取る
async function queryDuckDbAttributeRows(item, searchText, wantWkt = false) {
  const { conn, spatial } = await loadDuckDb();
  let inner, columns, geomCol, lonlat;
  if (item.type === "sql") {
    inner = `(${resolveProjectSql(String(item.query || "").replace(/;+\s*$/, "")).replace(/:bbox\b/gi, DUCKDB_WORLD_ENVELOPE)})`;
    columns = await describeDuckDbColumns(conn, `SELECT * FROM ${inner}`);
    geomCol = resolveDuckDbGeometryColumn(columns, null);
    lonlat = geomCol ? null : resolveDuckDbLonLat(columns, null, null);
  } else {
    inner = duckDbSourceSql(item);
    columns = await describeDuckDbColumns(conn, `SELECT * FROM ${inner}`);
    geomCol = resolveDuckDbGeometryColumn(columns, item.geom);
    lonlat = geomCol ? null : resolveDuckDbLonLat(columns, item.lon, item.lat);
  }
  const geomOperand = geomCol && spatial ? duckDbGeometryCastExpr(geomCol) : null;
  // __wkt__ は属性テーブルの WKT 出力列(QGIS GEOMETRY=AS_WKT 相当)用。
  // ST_AsText は全行分の文字列化コストがあるため、wantWkt(出力実行時)のみ取得する
  const posExpr = geomOperand
    ? `, ST_X(ST_Centroid(${geomOperand})) AS "__lng__", ST_Y(ST_Centroid(${geomOperand})) AS "__lat__"`
      + (wantWkt ? `, ST_AsText(${geomOperand}) AS "__wkt__"` : "")
    : "";
  const predicates = [];
  if (item.type === "duckdb" && item.where) predicates.push(`(${item.where})`);
  // ウィジェットの検索文字は全属性列への ILIKE 述語に変換し、ファイル全件を対象に検索する
  const covering = item.type === "duckdb" ? await resolveDuckDbCoveringColumns(conn, item, columns) : null;
  const attrCols = item.columns?.length
    ? item.columns.slice()
    : columns.map(c => c.name).filter(name => name !== geomCol?.name && !(covering && covering.exclude.has(name)));
  const needle = String(searchText || "").trim();
  if (needle && attrCols.length) {
    const lit = quoteSqlLiteral(`%${needle}%`);
    predicates.push(`(${attrCols.map(name => `CAST(${quoteSqlIdent(name)} AS VARCHAR) ILIKE ${lit}`).join(" OR ")})`);
  }
  const where = predicates.length ? ` WHERE ${predicates.join(" AND ")}` : "";
  let sql;
  if (item.type === "sql") {
    const exclude = geomCol ? `* EXCLUDE (${quoteSqlIdent(geomCol.name)})` : "*";
    sql = `SELECT ${exclude}${posExpr} FROM ${inner}${where}`;
  } else {
    const excludeCols = [geomCol?.name, ...(covering ? [...covering.exclude] : [])].filter(Boolean);
    const select = item.columns?.length
      ? item.columns.map(quoteSqlIdent).join(", ")
      : excludeCols.length ? `* EXCLUDE (${excludeCols.map(quoteSqlIdent).join(", ")})` : "*";
    sql = `SELECT ${select}${posExpr} FROM ${inner}${where}`;
  }
  console.info(`[duckdb] ${item.title} (属性一覧): ${sql}`);
  const table = await conn.query(sql);
  const fields = table.schema.fields.map(f => f.name);
  const attributes = fields.filter(name => name !== "__lng__" && name !== "__lat__" && name !== "__wkt__");
  const rows = [];
  for (const row of table.toArray()) {
    const values = attributes.map(name => {
      const v = sanitizeVectorPropertyValue(row[name]);
      return v == null ? "" : String(v);
    });
    let lat = null, lng = null;
    if (fields.includes("__lat__") && Number.isFinite(Number(row.__lat__))) { lat = Number(row.__lat__); lng = Number(row.__lng__); }
    else if (lonlat) {
      const x = Number(row[lonlat.lon]), y = Number(row[lonlat.lat]);
      if (Number.isFinite(x) && Number.isFinite(y)) { lng = x; lat = y; }
    }
    const wkt = fields.includes("__wkt__") && row.__wkt__ != null ? String(row.__wkt__) : null;
    rows.push({ values, lat, lng, wkt });
  }
  return { attributes, rows };
}

// ---- ogrsql: OGR SQL SELECT 文(shared/ogr-sql.js) ----
// FROM の解決: 'ds'.layer 形式 → 読み込み済みレイヤータイトル照合 →
// ファイルパス/canvas_data/ 推測。デコードは shared/vector-load.js へ委譲する
function ogrFileTypeByPath(path) {
  const clean = String(path || "").split(/[?#]/)[0];
  if (/\.(fgb|flatgeobuf|fgbz|zst)$/i.test(clean)) return "flatgeobuf";
  if (/\.(parquet|geoparquet)$/i.test(clean)) return "geoparquet";
  if (/\.gpkg$/i.test(clean)) return "gpkg";
  if (/\.kml$/i.test(clean)) return "kml";
  if (/\.kmz$/i.test(clean)) return "kmz";
  if (/\.gpx$/i.test(clean)) return "gpx";
  if (/\.czml$/i.test(clean)) return "czml";
  if (/\.topojson$/i.test(clean)) return "topojson";
  if (/\.(esrijson|arcgis)$/i.test(clean)) return "esrijson";
  if (/\.igc$/i.test(clean)) return "igc";
  if (/\.(polyline|encodedpolyline)$/i.test(clean)) return "polyline";
  if (/\.gml$/i.test(clean)) return "gml";
  if (/\.(geojsonl|ndjson|jsonl)$/i.test(clean)) return "geojsonl";
  if (/\.(fgseq|geojsonseq|jsonseq|geojson-seq)$/i.test(clean)) return "geojsonseq";
  if (/\.jsonfg$/i.test(clean)) return "geojson";
  if (/\.wkt$/i.test(clean)) return "wkt";
  if (/\.wkb$/i.test(clean)) return "wkb";
  if (/\.(zip|shp|dbf)$/i.test(clean)) return "shp";
  if (/\.tsv$/i.test(clean)) return "tsv";
  if (/\.csv$/i.test(clean)) return "csv";
  return "geojson";
}

async function decodeOgrFile(path, table) {
  const synthetic = {
    type: ogrFileTypeByPath(path), title: table || path,
    url: resolveProjectUrl(path), opts: table ? { table } : {},
  };
  return (await loadVectorItem(synthetic, "", null)).geojson;
}

// FROM 名(レイヤータイトル/ファイルパス/'ds'.layer) → GeoJSON。
// 未解決なら null(呼び出し側がファイル推測へ進む)
async function resolveOgrSqlSource(ref) {
  if (ref.source) return decodeOgrFile(ref.source, ref.name);
  const name = String(ref.name || "");
  const leafOf = t => String(t || "").split("/").pop().trim();
  const match = getOrderedLayerItems().find(layer =>
    layer.title === name || layer.sourceTitle === name
    || leafOf(layer.title) === name || leafOf(layer.sourceTitle) === name);
  if (!match) return null;
  if (match.geojsonSource) return match.geojsonSource;
  if (match.data && typeof match.data === "object") return match.data;
  const dec = vectorDecoders.get(match.type);
  if (dec) return dec.load(match);
  const gj = getLayerGeoJson(match.id);
  if (gj) return gj;
  // 参照先レイヤーがまだ読み込み中で GeoJSON 未保持の場合は、
  // そのソース URL を直接再デコードする(読み込み順の非決定性を吸収)
  if (match.url) {
    const it = { type: match.type === "layer" ? "geojson" : match.type, title: match.title, url: match.url, opts: match.opts || {} };
    return (await loadVectorItem(it, "", null)).geojson;
  }
  return null;
}

// FeatureCollection → 属性一覧の {attributes, rows}。検索文字は全属性値の
// 部分一致(大文字小文字無視)。SQL ダイアログの一覧絞り込みとも共用する
function attrRowsFromFeatureCollection(fc, searchText = "") {
  const attributes = [];
  for (const f of fc?.features || []) {
    for (const k of Object.keys(f.properties || {})) {
      if (!attributes.includes(k)) attributes.push(k);
    }
  }
  const needle = String(searchText || "").trim().toLowerCase();
  const rows = [];
  for (const f of fc?.features || []) {
    const p = f.properties || {};
    const values = attributes.map(name => {
      const v = sanitizeVectorPropertyValue(p[name]);
      return v == null ? "" : String(v);
    });
    if (needle && !values.some(v => v.toLowerCase().includes(needle))) continue;
    let lat = null, lng = null;
    if (f.geometry?.type === "Point" && Array.isArray(f.geometry.coordinates)) {
      [lng, lat] = f.geometry.coordinates;
    } else if (f.geometry) {
      const env = geojsonExtent({ type: "FeatureCollection", features: [f] });
      if (env) { lng = (env.west + env.east) / 2; lat = (env.south + env.north) / 2; }
    }
    rows.push({ values, lat, lng, geometry: f.geometry || null });
  }
  return { attributes, rows };
}

// flatgeobuf:/fgb: の属性一覧は bbox=off の全件読み込みから組み立てる(検索は常に全件)。
// where= は描画と同じ where-eval 評価をかけてから絞る
async function queryFgbAttributeRows(item, searchText) {
  const { geojson } = await loadVectorItem(
    { type: "flatgeobuf", title: item.title, url: item.url,
      opts: { bbox: "off", proxy: item.proxy ? "on" : undefined, nocache: item.nocache ? "on" : undefined, key: item.fgbKey || undefined } }, "");
  let fc = geojson;
  if (item.where && fc?.features?.length) {
    if (item._whereExpr !== item.where) {
      item._whereExpr = item.where;
      try { item._wherePred = compileWhereExpression(item.where); }
      catch (e) { item._wherePred = null; }
    }
    if (item._wherePred) fc = { ...fc, features: fc.features.filter((f, i) => item._wherePred(f, i)) };
  }
  return attrRowsFromFeatureCollection(fc, searchText);
}

// ogrsql: の属性一覧は再クエリ結果(GeoJSON)から組み立てる。
// 検索文字は全属性値の部分一致(大文字小文字無視)で絞る
async function queryOgrSqlAttributeRows(item, searchText) {
  return attrRowsFromFeatureCollection(await loadOgrSqlLayerAsGeoJson(item), searchText);
}

// executeOgrSelect の FROM 参照リゾルバ。ogrsql: デコードと
// SQL ダイアログの SELECT 実行で共用する
async function resolveOgrSqlFromRef(ref) {
  if (ref.source) return resolveOgrSqlSource(ref);
  const layer = await resolveOgrSqlSource(ref);
  if (layer) return layer;
  const name = String(ref.name || "");
  const looksPath = /[/\\]/.test(name) || /^[a-z][a-z0-9+.-]*:/i.test(name)
    || /\.(geojson|json|fgb|flatgeobuf|fgbz|zst|parquet|geoparquet|gpkg|kml|kmz|zip|shp|dbf|csv|tsv)$/i.test(name);
  const candidates = looksPath ? [name]
    : [`canvas_data/${name}.geojson`, `canvas_data/${name}.fgb`, `canvas_data/${name}.parquet`,
       `canvas_data/${name}.gpkg`, `canvas_data/${name}.kml`, `canvas_data/${name}.csv`,
       `DATA/${name}.geojson`, `DATA/${name}.fgb`, `DATA/${name}.parquet`,
       `DATA/${name}.gpkg`, `DATA/${name}.kml`, `DATA/${name}.csv`, name];
  let lastError = null;
  for (const path of candidates) {
    try { return await decodeOgrFile(path); }
    catch (e) { lastError = e; }
  }
  throw lastError || new Error(`ogrsql: テーブル "${name}" を解決できません`);
}

async function loadOgrSqlLayerAsGeoJson(item) {
  const query = String(item.query || "").replace(/;+\s*$/, "");
  // 主経路はブラウザ内 JS 実装(shared/ogr-sql.js)。QGIS Live が検出
  // できても GDAL 実行へは切り替えず、JS で解決できない FROM(QGIS
  // プロジェクトレイヤー・ローカル SHP 等)や JS 未対応構文だけ
  // QGIS 側の ogr.ExecuteSQL(dialect="OGRSQL") へフォールバックする
  let jsErr = null;
  try {
    return await executeOgrSelect(query, resolveOgrSqlFromRef);
  } catch (e) {
    jsErr = e;
  }
  const { runOgrSqlViaQgis } = await import("../shared/qgis-ogr.js");
  const viaQgis = await runOgrSqlViaQgis(query, ref => (ref.source ? null : resolveOgrSqlSource(ref)),
    path => resolveProjectUrl(path));
  if (viaQgis) return viaQgis;
  throw jsErr;
}

// flatgeobuf:/fgb: レイヤー。bbox=auto なら item.bboxBounds の範囲を
// deserialize の rect へ渡し、空間インデックス+HTTP Range で部分読みする
// (shared/vector-load.js。索引なし・Range 非対応は全件へフォールバック)。
// where= は非クエリ系と同じ where-eval のクライアント評価で絞る
async function loadFlatGeobufLayerAsGeoJson(item) {
  const bounds = item.bboxAuto ? item.bboxBounds : null;
  const res = await loadVectorItem(
    { type: "flatgeobuf", title: item.title, url: item.url,
      opts: { bbox: item.bboxAuto ? "auto" : "off", proxy: item.proxy ? "on" : undefined, nocache: item.nocache ? "on" : undefined, key: item.fgbKey || undefined } },
    "", bounds);
  // viewportQuery=false は範囲読みに失敗した印。以降の再クエリを止める
  if (item.bboxAuto) item._fgbRanged = !!res.viewportQuery;
  // ヘッダメタ(件数/索引有無/列/CRS)を行バッジ・listLayers へ露出する
  if (res.header) item.fgbHeader = res.header;
  let geojson = res.geojson;
  if (item.where && geojson?.features?.length) {
    if (item._whereExpr !== item.where) {
      item._whereExpr = item.where;
      try { item._wherePred = compileWhereExpression(item.where); }
      catch (e) { item._wherePred = null; console.warn(`${item.title}: where= の式を解釈できません`, e.message); }
    }
    if (item._wherePred) {
      const kept = geojson.features.filter((f, i) => item._wherePred(f, i));
      if (kept.length !== geojson.features.length) geojson = { ...geojson, features: kept };
    }
  }
  return geojson;
}

// geoparquet:/parquet: レイヤー。bbox=auto(既定 ON)なら item.bboxBounds の
// 範囲を使い、covering.bbox 列→行グループ geospatial statistics の順で
// 部分読みを試みる(shared/vector-load.js。どちらも無い・Range 非対応は
// 全件へフォールバック)。where= はクライアント評価で絞る。
// geo メタ(version/crs/encoding/covering 等)を item.geoHeader へ保持して
// バッジ・listLayers へ露出する
async function loadGeoParquetLayerAsGeoJson(item) {
  const res = await loadVectorItem(
    { type: "geoparquet", title: item.title, url: item.url,
      opts: { bbox: item.bboxAuto ? "auto" : "off" } },
    "", item.bboxAuto ? item.bboxBounds : null);
  // viewportQuery=false は範囲読みに失敗した印。以降の再クエリを止める
  // (_gpRanged===false は covering/stats 無し・Range 非対応で全件へ落ちた印)。
  // bounds 未提供の経路(検索用の全件読み等)ではラッチしない
  if (item.bboxAuto && item.bboxBounds) item._gpRanged = !!res.viewportQuery;
  if (res.header) item.geoHeader = res.header;
  let geojson = res.geojson;
  if (item.where && geojson?.features?.length) {
    if (item._whereExpr !== item.where) {
      item._whereExpr = item.where;
      try { item._wherePred = compileWhereExpression(item.where); }
      catch (e) { item._wherePred = null; console.warn(`${item.title}: where= の式を解釈できません`, e.message); }
    }
    if (item._wherePred) {
      const kept = geojson.features.filter((f, i) => item._wherePred(f, i));
      if (kept.length !== geojson.features.length) geojson = { ...geojson, features: kept };
    }
  }
  return geojson;
}

// GeoJSON 正規化経路のデコーダー一覧。新しい形式はここに type→loader を登録し、
// applyInspector の行パースを追加すれば既存のベクター描画経路に乗る。
// query:true は条件変更・再クエリ(フィルターUI/表示範囲連動)に対応した形式
const vectorDecoders = new Map([
  // 全件読み込み系は shared/vector-load.js へ一本化(item.url は解決済みのため baseUrl 不要)。
  // duckdb/sql は Cesium 側の高機能版(proxy=/属性クエリ/covering)を維持する
  // geoparquet:/parquet: は bbox=auto(既定 ON)なら covering.bbox/geospatial
  // statistics による範囲読みのクエリ系。covering/stats 無し・Range 非対応で
  // 全件へ落ちた(_gpRanged===false)レイヤーは全件読み込み系として
  // キャッシュ・検索索引の対象に戻す
  ["geoparquet", { load: item => loadGeoParquetLayerAsGeoJson(item), query: item => !!(item.bboxAuto && item._gpRanged !== false) }],
  ["parquet", { load: item => loadGeoParquetLayerAsGeoJson(item), query: item => !!(item.bboxAuto && item._gpRanged !== false) }],
  // flatgeobuf:/fgb: は bbox=auto(既定 ON)なら空間インデックス+Range による
  // 範囲読みのクエリ系、bbox=off 明示時のみ全件読み込み系(キャッシュ・検索索引の対象)
  ["flatgeobuf", { load: item => loadFlatGeobufLayerAsGeoJson(item), query: item => !!(item.bboxAuto && item._fgbRanged !== false) }],
  ["fgb", { load: item => loadFlatGeobufLayerAsGeoJson(item), query: item => !!(item.bboxAuto && item._fgbRanged !== false) }],
  // gpkg: は bbox=auto が既定 ON のため通常はクエリ系(表示範囲連動)になる。
  // bbox=off を明示した場合だけ全件読み込み系としてキャッシュ・検索索引の対象になる
  ["gpkg", { load: item => loadGeoPackageAsGeoJson(item), query: item => !!(item.where || item.limit || item.columns?.length || item.bboxAuto) }],
  ["geopackage", { load: item => loadGeoPackageAsGeoJson(item), query: item => !!(item.where || item.limit || item.columns?.length || item.bboxAuto) }],
  ["duckdb", { load: item => loadDuckDbLayerAsGeoJson(item), query: true }],
  ["sql", { load: item => loadDuckDbQueryAsGeoJson(item), query: true }],
  ["ogrsql", { load: item => loadOgrSqlLayerAsGeoJson(item), query: true }],
  // kml/kmz/wfs/shp は全件読み込み系。デコードは shared/vector-load.js へ一本化
  ["kml", { load: item => loadVectorItem({ type: "kml", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["kmz", { load: item => loadVectorItem({ type: "kmz", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["gpx", { load: item => loadVectorItem({ type: "gpx", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["czml", { load: item => loadVectorItem({ type: "czml", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["topojson", { load: item => loadVectorItem({ type: "topojson", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["esrijson", { load: item => loadVectorItem({ type: "esrijson", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["arcgis", { load: item => loadVectorItem({ type: "arcgis", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["geojsonl", { load: item => loadVectorItem({ type: "geojsonl", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["ndjson", { load: item => loadVectorItem({ type: "ndjson", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["jsonl", { load: item => loadVectorItem({ type: "jsonl", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["geojsonseq", { load: item => loadVectorItem({ type: "geojsonseq", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["fgseq", { load: item => loadVectorItem({ type: "fgseq", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["geojson-seq", { load: item => loadVectorItem({ type: "geojson-seq", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["wkt", { load: item => loadVectorItem({ type: "wkt", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["wkb", { load: item => loadVectorItem({ type: "wkb", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["igc", { load: item => loadVectorItem({ type: "igc", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["polyline", { load: item => loadVectorItem({ type: "polyline", title: item.title, url: item.url, opts: item.opts }, "").then(r => r.geojson) }],
  ["gml", { load: item => loadVectorItem({ type: "gml", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["wfs", { load: item => loadVectorItem({ type: "wfs", title: item.title, url: item.url, opts: item.opts }, "").then(r => r.geojson) }],
  ["shp", { load: item => loadVectorItem({ type: "shp", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["shapefile", { load: item => loadVectorItem({ type: "shapefile", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["csv", { load: item => loadVectorItem({ type: "csv", title: item.title, url: item.url }, "").then(r => r.geojson) }],
  ["tsv", { load: item => loadVectorItem({ type: "tsv", title: item.title, url: item.url }, "").then(r => r.geojson) }],
]);

// エンジンが無変換で読める形式(ネイティブ DataSource)。
// KML の <Style>/バルーン・CZML の時系列アニメーションなど GeoJSON 正規化で
// 失われる情報を保持するため、プレーンな行(style=/where=/heat=/cluster=/
// render= 等の Canvas 独自指定なし)はネイティブ DataSource で描画する。
// 検索索引・属性一覧用の item.geojsonSource は shared 変換で併存させる
const CESIUM_NATIVE_VECTOR_TYPES = new Map([
  ["kml", "kml"], ["kmz", "kml"], ["gpx", "gpx"], ["czml", "czml"]
]);

function cesiumNativeVectorKind(item, decoder) {
  const kind = CESIUM_NATIVE_VECTOR_TYPES.get(item.type);
  if (!kind || item.data || item.query) return null;
  if (item.styleUrl || item.qmlStyle || item.heat || item.cluster || item.where || item.renderSpecified || item.renderPrimitive) return null;
  if (isQueryDecoder(decoder, item)) return null;
  return kind;
}

async function loadCesiumNativeVector(item, kind) {
  const vectorDrape = getVectorDrapeFlags();
  const options = { camera: viewer.camera, canvas: viewer.canvas, clampToGround: !!(vectorDrape?.dem || vectorDrape?.tiles3d) };
  let ds;
  if (kind === "czml") {
    const czml = await fetch(item.url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
    // epoch 未指定の時刻付きプロパティへ既定 epoch を補う。
    // document.clock を持たない最小 CZML は CzmlDataSource 内部で
    // JulianDate 未定義(addSeconds の dayNumber 参照)となり load 失敗するため
    const docClock = czml.find?.(p => p?.id === "document")?.clock;
    const defaultEpoch = docClock?.currentTime || new Date().toISOString();
    for (const packet of czml) {
      if (!packet || packet.id === "document") continue;
      for (const prop of Object.values(packet)) {
        if (!prop || typeof prop !== "object" || Array.isArray(prop) || prop.epoch) continue;
        const needsEpoch = Object.values(prop).some(v => Array.isArray(v) && v.length >= 4 && v.length % 4 === 0 && typeof v[0] === "number");
        if (needsEpoch) prop.epoch = defaultEpoch;
      }
    }
    ds = await Cesium.CzmlDataSource.load(czml, options);
    // CZML の availability/時系列を viewer.clock へ同期(範囲外で非表示にならないようにする)
    if (ds.clock?.startTime && ds.clock?.stopTime) {
      viewer.clock.startTime = ds.clock.startTime.clone();
      viewer.clock.stopTime = ds.clock.stopTime.clone();
      viewer.clock.currentTime = ds.clock.currentTime.clone();
      viewer.clock.clockRange = Cesium.ClockRange.UNBOUNDED;
    }
  } else if (kind === "kml") {
    ds = await Cesium.KmlDataSource.load(item.url, options);
  } else {
    ds = await Cesium.GpxDataSource.load(item.url, options);
  }
  ds._kasugaiLayerId = item.id;
  return ds;
}

// 非同期ロード中の再入で vectorDataSources/primitives が二重登録されるのを防ぐ。
// 実行中に再度呼ばれた場合は最新状態で最後にもう一度だけやり直す
let refreshLayersRunning = false;
let refreshLayersQueued = false;
// ---- 段階読み込み: 行ステータス・進捗 ----

// 非表示かつ一度も読み込んでいないレイヤー(表示ONの refreshLayers まで
// 読み込みが遅延されているもの)を「未読込」とする。entities はプラグイン所有で
// 常時保持済み、読込失敗は failed 表示を優先するため対象外
function isLayerDeferred(item) {
  if (!item || item.visible || item._loaded || item.type === "entities") return false;
  if (item._loadStatus === "loading" || item._loadStatus === "failed") return false;
  return !!(item.url || item.data || item.query);
}

// レイヤ行のステータス領域を item._loadStatus(loading/failed)・未読込状態へ同期する。
// renderLayerList 全再描画を待たずに行だけ更新する(スクロール・展開状態を維持)
function syncLayerStatusDom(item) {
  const el = document.querySelector(`#layer-list .layer-status[data-layer-id="${CSS.escape(item.id)}"]`);
  if (!el) return;
  const deferred = isLayerDeferred(item);
  el.classList.toggle("loading", item._loadStatus === "loading");
  el.classList.toggle("failed", item._loadStatus === "failed");
  el.classList.toggle("deferred", deferred);
  el.textContent = item._loadStatus === "failed" ? t("layer.loadFailed") : deferred ? t("layer.notLoaded") : "";
  el.title = item._loadStatus === "failed" ? (item._loadError || "") : deferred ? t("layer.notLoadedHint") : "";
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
    progressText.textContent = t("layer.loadingDone", { done, total });
    progressHideTimer = setTimeout(() => { progressEl.hidden = true; }, 1200);
  } else {
    // name が無いとき末尾の区切り記号が残らないよう削る
    progressText.textContent = t("layer.loadingProgress", { done, total, name: label || "" }).replace(/\s*—\s*$/, "");
  }
}

async function refreshLayers() {
  if (refreshLayersRunning) { refreshLayersQueued = true; return; }
  refreshLayersRunning = true;
  try {
    do {
      refreshLayersQueued = false;
      await refreshLayersImpl();
    } while (refreshLayersQueued);
    requestRender();
  } finally {
    refreshLayersRunning = false;
  }
}

async function refreshLayersImpl() {

  // ベクター DataSource はここで除去せずスナップショットだけ取る。
  // 先に全部消すと再構築が終わるまでレイヤーが消えた状態になり、
  // ネットワーク待ちの間「描画→消去→再描画」のチラつきが出る。
  // 各レイヤーは新しい ds の追加後に removeOtherLayerDataSources で
  // 旧 ds が差し替え除去され、このパスで再登録されなかった残りは
  // 末尾で一括スイープする(非表示化・削除・読込失敗分)
  const staleVectorDs = vectorDataSources.filter(e => !e.plugin).map(e => e.ds);
  vectorDataSources.length = 0;
  timeLayers.clear();
  timePrevMs = null;
  refreshTimeBar();
  vectorAttrLoadCache.clear();
  activeDataSources.length = 0;
  activePrimitives.forEach(primitive => { try { viewer.scene.primitives.remove(primitive); } catch (error) { /* ignore */ } });
  activePrimitives.length = 0;
  // primitive 経路の装飾補助 ds をまとめて除去(_decorDs 参照は primitive 破棄と共に消える)
  primitiveDecorSources.forEach(ds => { try { viewer.dataSources.remove(ds, false); } catch (_) {} });
  primitiveDecorSources.length = 0;
  layerRuntimeTargets.clear();

  const demSource = terrainEnabled ? demSources[selectedDemSource] : null;
  // terrain: url= の直接指定は demSources 選択より優先する
  const terrainSourceUrl = terrainEnabled && inspectorTerrainUrl ? inspectorTerrainUrl : demSource?.url;
  // 地形プロバイダはソースキー単位で再利用する。
  // refreshLayers は凡例・透過度・表示設定の変更でも頻繁に走るため、
  // 毎回 layer.json を fetch して新しいプロバイダへ差し替えると、
  // 地形タイルが全破棄→再読込となり、ドレープ中の全ベクター/ラベルの
  // 再クランプ(一斉書き直し)が繰り返し発生する
  const terrainKey = terrainSourceUrl ? proxyTileUrl(terrainSourceUrl)
    : demSource?.gsiLayers ? `gsi:${demSource.gsiLayers.join(",")}` : "ellipsoid";
  if (_terrainProviderCache.key !== terrainKey) {
    if (terrainSourceUrl) {
      const terrainUrl = proxyTileUrl(terrainSourceUrl);
      try {
        const metadataResponse = await fetch(terrainUrl.replace(/\/$/, "") + "/layer.json", { cache: "no-store" });
        if (!metadataResponse.ok) throw new Error(`layer.json の取得に失敗しました (HTTP ${metadataResponse.status})`);
        const terrainProvider = Cesium.CesiumTerrainProvider.fromUrl
          ? await Cesium.CesiumTerrainProvider.fromUrl(terrainUrl)
          : await new Promise((resolve, reject) => {
              const provider = new Cesium.CesiumTerrainProvider({ url: terrainUrl });
              if (!provider.readyPromise) {
                reject(new Error("CesiumTerrainProvider.readyPromise is unavailable"));
              } else {
                provider.readyPromise.then(() => resolve(provider)).catch(reject);
              }
            });
        _terrainProviderCache = { key: terrainKey, provider: terrainProvider };
      } catch (error) {
        console.warn("DEM の読み込みに失敗しました:", error);
        // 失敗はキャッシュしない(key=null)。一時的なネットワーク障害で
        // 以後ずっと地形が無効になるのを防ぎ、次回 refreshLayers で再試行する
        _terrainProviderCache = { key: null, provider: new Cesium.EllipsoidTerrainProvider() };
      }
    } else if (demSource?.gsiLayers) {
      try {
        _terrainProviderCache = { key: terrainKey, provider: new GsiDemTerrainProvider({ layers: demSource.gsiLayers }) };
      } catch (error) {
        console.warn("地理院 DEM の初期化に失敗しました:", error);
        _terrainProviderCache = { key: null, provider: new Cesium.EllipsoidTerrainProvider() };
      }
    } else {
      _terrainProviderCache = { key: terrainKey, provider: new Cesium.EllipsoidTerrainProvider() };
    }
  }
  // 同一プロバイダの再代入でも Cesium は terrain tiles をリセットするため、
  // インスタンスが変わった時だけ代入する
  if (viewer.terrainProvider !== _terrainProviderCache.provider) {
    viewer.terrainProvider = _terrainProviderCache.provider;
  }

  const orderedItems = getOrderedLayerItems();
  const orderedOtherLayers = orderedItems.filter(layer => layer.type === "3dtiles" || layer.type === "image" || layer.type === "model" || layer.type === "geojson" || layer.type === "layer" || layer.type === "entities" || isGeoTiffType(layer.type) || vectorDecoders.has(layer.type)).slice().reverse();
  // 読込対象(表示中・データ取得が発生するレイヤー)。entities はプラグイン所有で
  // ここでは読み込まないため除外する。進捗ピルと行ステータスの母数
  const loadTargets = new Set(orderedOtherLayers.filter(item =>
    item.visible && item.type !== "entities" &&
    (item.type === "3dtiles" || item.url || item.data || item.query)));
  // 前回の読み込み中に非表示へ切り替わった行は loading が残ったままになる。
  // 今回の読込対象外で loading だけが残っているものはクリアする(failed は履歴として残す)
  for (const item of orderedOtherLayers) {
    if (!loadTargets.has(item) && item._loadStatus === "loading") {
      item._loadStatus = "";
      syncLayerStatusDom(item);
    }
  }
  // 残りの読込対象(直列のため先頭が現在読み込み中)を名前付きで進捗に出す。
  // viewport-deferred レイヤーは commit 時点ではロードせず、カメラ確定後の
  // refreshViewportLayers で完了/失敗が確定する。session を item へ保持し、
  // その非同期完了でも同じ進捗母数へ1回だけ計上できるようにする
  const pendingItems = new Set(loadTargets);
  const pendingLabel = () => {
    const names = [...pendingItems].map(i => i.title || i.url || "");
    return names.length ? names.slice(0, 3).join(", ") + (names.length > 3 ? "…" : "") : "";
  };
  const progressSession = {
    loadedCount: 0,
    total: loadTargets.size,
    done(item) {
      if (!pendingItems.delete(item)) return;
      updateLoadProgress(++this.loadedCount, this.total, pendingLabel());
    },
  };
  const layerDone = item => progressSession.done(item);
  const layerOk = item => { item._loaded = true; item._loadStatus = ""; item._loadError = ""; syncLayerStatusDom(item); layerDone(item); };
  const layerFail = (item, err) => { item._loadStatus = "failed"; item._loadError = String(err?.message || err || ""); syncLayerStatusDom(item); layerDone(item); };
  if (loadTargets.size) updateLoadProgress(0, loadTargets.size, pendingLabel());
  else { clearTimeout(progressHideTimer); if (progressEl) progressEl.hidden = true; }

  // クエリ系レイヤー(duckdb:/sql:)があれば DuckDB-WASM の初期化を先行して開始する。
  // CDN 資産は sw-duckdb.js が永続キャッシュするため、キャッシュ済みなら
  // 非表示レイヤーのぶんまで温めても実質無料(選択をほぼ即応答にできる)。
  // 未キャッシュ(=実質初回)は ~60MB の実コストがかかるため、表示対象の
  // クエリ系があるときだけ先行する(非表示は選択・表示ONの時点で初期化される)
  const queryLayers = orderedOtherLayers.filter(item => isQueryDecoder(vectorDecoders.get(item.type), item));
  // duckdb:/sql:/ogrsql: 以外のクエリ系(gpkg:/flatgeobuf:/geoparquet:)は
  // DuckDB-WASM を使わないため温めない
  const duckQueryLayers = queryLayers.filter(item => !isGpkgBackedItem(item)
    && item.type !== "flatgeobuf" && item.type !== "fgb"
    && item.type !== "geoparquet" && item.type !== "parquet");
  if (duckQueryLayers.length) {
    const warmAll = duckQueryLayers.some(item => item.visible) || await duckDbAssetsCached();
    if (warmAll) void loadDuckDb().catch(() => {});
  }
  // GPKG レイヤー(表示中のみ)があれば sql.js Worker を先行初期化する。
  // wasm は ~1MB と軽いため、表示ONの GPKG がある時だけ温める
  if (orderedOtherLayers.some(item => item.visible && isGpkgBackedItem(item))) {
    void gpkgWorkerCall("warm").catch(() => {});
  }

  // Globe 表面の imagery(ベースマップ+XYZ)の構成シグネチャ。
  // refreshLayers は凡例・透過度・ベクター操作でも頻繁に走るため、
  // 構成が同じなのに removeAll→全タイル再構築するとベースマップの
  // 地名・道路テキストがすべて消えて描き直される(チラつきの主因)。
  // 構成が同じなら既存 imagery を再利用し alpha/show だけ更新する
  const orderedImageryItems = orderedItems
    .filter(layer => layer.type === "tile" || layer.type === "mvt" || layer.type === "pmtiles" || (isGeoTiffType(layer.type) && layer._gt?.mode === "tiles"))
    .slice().reverse();
  const imageryRebuildKey = JSON.stringify([
    globeHidden, basemapDrapeDem, drapeLayers.dem.xyz,
    selectedBasemap ? [selectedBasemap.url, selectedBasemap.attribution, selectedBasemap.maximumLevel, selectedBasemap.minimumLevel, selectedBasemap.bbox, selectedBasemap.tileSize] : null,
    orderedImageryItems.filter(it => it.visible).map(it => [it.id, it.type, it.url, it.tileSize, it.maximumLevel, it.minimumLevel, it.bbox, it.attribution, it._gt?.mode, it.mvtOpts]),
  ]);
  const imageryUnchanged = imageryRebuildKey === _lastImageryRebuildKey;
  if (!imageryUnchanged) {
    _lastImageryRebuildKey = imageryRebuildKey;
    viewer.imageryLayers.removeAll(false);
    basemapImageryLayer = null;
  }

  // Globe 表面のベースマップ(ベースマップ→DEM の ON/OFF で制御)
  if (!globeHidden && basemapDrapeDem && selectedBasemap?.url) {
    if (imageryUnchanged && basemapImageryLayer) {
      // 再利用: alpha/show の動的プロパティだけ更新する(タイル再読込は発生しない)
      basemapImageryLayer.alpha = (selectedBasemap.opacity ?? 1.0) * basemapOpacityFactor;
      basemapImageryLayer._baseAlpha = selectedBasemap.opacity ?? 1.0;
      basemapImageryLayer.show = effectiveLayerShow(selectedBasemap);
    } else try {
      const provider = createUrlTemplateProvider({
        url: selectedBasemap.url,
        attribution: selectedBasemap.attribution,
        maximumLevel: selectedBasemap.maximumLevel || DEFAULT_MAXIMUM_LEVEL,
        minimumLevel: selectedBasemap.minimumLevel,
        bbox: selectedBasemap.bbox,
        tileSize: selectedBasemap.tileSize || 256,
        proxy: selectedBasemap.proxy === true,
      });
      basemapImageryLayer = new Cesium.ImageryLayer(provider, { alpha: (selectedBasemap.opacity ?? 1.0) * basemapOpacityFactor });
      basemapImageryLayer._baseAlpha = selectedBasemap.opacity ?? 1.0;
      basemapImageryLayer.show = effectiveLayerShow(selectedBasemap);
      viewer.imageryLayers.add(basemapImageryLayer);
    } catch (error) {
      console.warn("ベースマップの作成に失敗しました:", error);
    }
  }

  // geotiff: 系レイヤーの TIFF ヘッダを先行して開く（描画経路 mode の判定に
  // CRS が必要なため。表示中のもののみ・Range Request で数リクエストの軽い処理）
  const geotiffHeaderItems = orderedOtherLayers.filter(item => item.visible && isGeoTiffType(item.type));
  if (geotiffHeaderItems.length) {
    await Promise.all(geotiffHeaderItems.map(async item => {
      item._gtError = null;
      try {
        await resolveGeoTiffItem(item, proxyFetchUrl(item.url, item.proxy));
      } catch (error) {
        item._gtError = error;
      }
    }));
  }

  // Globe 表面の XYZ（geotiff の mode=tiles は ImageryLayer として同じスタックに混ぜ、
  // .kasc の記述順を再現する）。構成が変わっていないときは再構築せず、
  // alpha/show の動的プロパティだけ既存レイヤーへ反映する(タイル再読込を防ぐ)
  const orderedImageryLayers = orderedImageryItems;
  if (imageryUnchanged) {
    for (const item of orderedImageryLayers) {
      if (!item.visible || !drapeLayers.dem.xyz) continue;
      let layer = null;
      for (let i = 0; i < viewer.imageryLayers.length; i++) {
        const cand = viewer.imageryLayers.get(i);
        if (cand._kasugaiLayerId === item.id) { layer = cand; break; }
      }
      if (!layer) { _lastImageryRebuildKey = null; break; }
      const baseAlpha = isGeoTiffType(item.type) ? (item.opacity ?? 1) : (item.opacity ?? 0.8);
      layer.alpha = baseAlpha * layerOpacityFactor;
      layer._baseAlpha = baseAlpha;
      layer.show = effectiveLayerShow(item);
      layerRuntimeTargets.set(item.id, layer);
      item._loaded = true;
      if (loadTargets.has(item)) layerOk(item);
    }
  }
  for (const item of imageryUnchanged ? [] : orderedImageryLayers) {
    if (!item.visible) continue;
    // XYZ→DEM が OFF なら globe の imagery には載せない(3D Tiles へのドレープだけ残る)
    if (!drapeLayers.dem.xyz) continue;
    if (isGeoTiffType(item.type)) {
      // geotiff mode=tiles: COG の部分読みタイルプロバイダ
      try {
        const provider = createGeoTiffImageryProvider(Cesium, item, item._gt);
        const imageryLayer = new Cesium.ImageryLayer(provider, { alpha: (item.opacity ?? 1) * layerOpacityFactor });
        imageryLayer._kasugaiLayerId = item.id;
        imageryLayer._baseAlpha = item.opacity ?? 1;
        imageryLayer.show = effectiveLayerShow(item);
        viewer.imageryLayers.add(imageryLayer);
        layerRuntimeTargets.set(item.id, imageryLayer);
        item._loaded = true;
        if (loadTargets.has(item)) layerOk(item);
      } catch (error) {
        console.warn("geotiff タイルレイヤーの作成に失敗しました:", item.url, error);
        if (loadTargets.has(item)) layerFail(item, error);
      }
      continue;
    }
    if (item.type === "mvt" || item.type === "pmtiles") {
      // ベクトルタイル: デコード→canvas ラスタライズの ImageryProvider(#24)
      try {
        const provider = await createMvtImageryProvider(Cesium, {
          type: item.type,
          url: proxyTileUrl(item.url, item.proxy),
          tileSize: item.tileSize || 256,
          minimumLevel: item.minimumLevel,
          // PMTiles は header.min/maxZoom を正本として使うため、未指定時に
          // 既定 18 を先に入れない(mvt: XYZ/TileJSON は従来通り既定値を使う)
          maximumLevel: item.maximumLevel ?? (item.type === "pmtiles" ? undefined : DEFAULT_MAXIMUM_LEVEL),
          rectangle: Array.isArray(item.bbox) && item.bbox.length === 4 ? Cesium.Rectangle.fromDegrees(...item.bbox) : undefined,
          credit: item.attribution ? new Cesium.Credit(sanitizedAttributionHtml(item.attribution)) : undefined,
          opts: item.mvtOpts || {},
        });
        const imageryLayer = new Cesium.ImageryLayer(provider, { alpha: (item.opacity ?? 0.8) * layerOpacityFactor });
        imageryLayer._kasugaiLayerId = item.id;
        imageryLayer._baseAlpha = item.opacity ?? 0.8;
        imageryLayer.show = effectiveLayerShow(item);
        viewer.imageryLayers.add(imageryLayer);
        layerRuntimeTargets.set(item.id, imageryLayer);
        item._loaded = true;
        if (loadTargets.has(item)) layerOk(item);
      } catch (error) {
        console.warn("ベクトルタイルの作成に失敗しました:", item.url, error);
        if (loadTargets.has(item)) layerFail(item, error);
      }
      continue;
    }
    try {
      const provider = createUrlTemplateProvider({
        url: item.url,
        attribution: item.attribution,
        maximumLevel: item.maximumLevel || DEFAULT_MAXIMUM_LEVEL,
        minimumLevel: item.minimumLevel,
        bbox: item.bbox,
        tileSize: item.tileSize || 256,
        proxy: item.proxy === true,
      });
      const imageryLayer = new Cesium.ImageryLayer(provider, { alpha: (item.opacity ?? 0.8) * layerOpacityFactor });
      imageryLayer._kasugaiLayerId = item.id;
      imageryLayer._baseAlpha = item.opacity ?? 0.8;
      imageryLayer.show = effectiveLayerShow(item);
      viewer.imageryLayers.add(imageryLayer);
      layerRuntimeTargets.set(item.id, imageryLayer);
      item._loaded = true;
    } catch (error) {
      console.warn("XYZ タイルの作成に失敗しました:", item.url, error);
    }
  }

  // 3D Tiles / GeoJSON
  // entity 描画するベクター地物の合計上限(フリーズ防止)。primitive 経路は消費しない
  let vectorEntityBudget = getVectorEntityLimit();
  // ベクターレイヤーの並列 prep / 順序付き commit 基盤。
  // prep(ネットワーク取得・デコード・QML コンパイル・ネイティブ/ヒートマップ/
  // primitive のビルド)はループで即座に全件並列開始し、commit(バジェット割当・
  // スライス・entity 構築・scene への挿入)はレイヤー順のチェインで直列に行う。
  // entity 構築は単一スレッドの CPU 処理なので並列化しても速くならないが、
  // ネットワーク/デコード待ちは完全に重なり、挿入順とバジェット消費順は
  // 従来の直列ループと同一に保たれる
  let vectorCommitChain = Promise.resolve();

  // prep: 取得系の並列部分。scene・レジストリには一切触れない
  async function prepareVectorLayer(item, decoder) {
    // 表示範囲連動レイヤーは現在の表示範囲を絞り込み条件としてセットしてからクエリする
    if (decoder && isViewportQueryLayer(item)) updateViewportFilter(item);
    // 起動直後はカメラが初期位置へ移動中のため、ビューポートクエリレイヤーの
    // ロードを保留する(到着後の再クエリで全件捨てられる往復を防ぐ)。
    // 実ロードはカメラ停止時の refreshViewportLayers(moveEnd)か、
    // カメラが動かない開始状態では起動完了時のフォールバックが行う
    if (decoder && initialCameraSettling && isViewportQueryLayer(item)) {
      return { item, decoder, kind: "viewport-deferred" };
    }
    // style= 指定レイヤーは .qml を先に取得・コンパイルする(失敗時は null で通常描画)。
    // flatgeobuf: は <base>.qml サイドカー(QGIS 既定スタイル規約)も探査する
    if (item.styleUrl || await probeQmlSidecar(item)) await ensureQmlStyle(item);
    // 対象地形ごとのベクタードレープ指定。両方 false なら null(クランプなし)
    const vectorDrape = getVectorDrapeFlags();
    const primDem = !!vectorDrape?.dem && drapeLayers.dem.primitive;
    const prim3d = !!vectorDrape?.tiles3d && drapeLayers.tiles3d.primitive;
    const out = { item, decoder, vectorDrape, primDem, prim3d, kind: "entity" };
    // レイヤー行の render=primitive はグローバル設定より優先する明示指定で、
    // HeightReference.NONE のバッチ描画にする(CLAMP系は scene.pick で拾えなくなるため)
    if (item.renderPrimitive && Cesium.GeoJsonPrimitive) {
      out.kind = "primitive-render";
      out.source = await loadVectorSourceCached(item, decoder);
      return out;
    }
    // エンジンが無変換で読める形式(KML/KMZ/GPX/CZML)はネイティブ DataSource で
    // 表示し、GeoJSON 正規化で失われる KML スタイル・CZML 時系列を保持する
    const nativeKind = cesiumNativeVectorKind(item, decoder);
    if (nativeKind) {
      out.nativeKind = nativeKind;
      out.source = await loadVectorSourceCached(item, decoder);
      try {
        out.nds = await loadCesiumNativeVector(item, nativeKind);
        out.kind = "native";
        return out;
      } catch (nativeError) {
        console.warn(`${item.type.toUpperCase()} のネイティブ読み込みに失敗(GeoJSON 経路へフォールバック):`, item.url, nativeError);
      }
    }
    const source = out.source || await loadVectorSourceCached(item, decoder);
    out.source = source;
    // GeoJsonPrimitive ドレープ(実験的グローバル設定): 全件読み込み系ベクターが対象。
    // render= 明示指定のレイヤーとクエリ系(render= で個別指定する形式)は除外する
    const primitiveDrape = (primDem || prim3d) && Cesium.GeoJsonPrimitive && !isQueryDecoder(decoder, item) && !item.renderSpecified;
    if (primitiveDrape) {
      out.kind = "primitive-drape";
      out.primitive = await Cesium.GeoJsonPrimitive.fromGeoJson(source, { heightReference: drapeHeightReference(primDem, prim3d), scene: viewer.scene });
      return out;
    }
    // heat=on: 点レイヤーをキャンバスヒートマップとして描画する
    if (item.heat) {
      out.kind = "heat";
      out.heatDs = await buildHeatmapDataSource(item, applyClientWhere(item, source));
      return out;
    }
    return out;
  }

  // commit: レイヤー順チェインから呼ばれ、バジェット割当・スライス・entity 構築・
  // scene への挿入とレジストリ登録を行う。挿入順とバジェット消費順はループ順に保たれる
  async function commitVectorLayer({ item, decoder, prep, loadTarget }) {
    let p;
    try {
      p = await prep;
    } catch (error) {
      console.warn(`${decoder ? item.type.toUpperCase() : "GeoJSON"} の読み込みに失敗しました:`, item.url || item.query || "", error);
      if (loadTarget) layerFail(item, await diagnoseHubLayerError(item, error));
      return;
    }
    try {
      if (p.kind === "viewport-deferred") {
        // DataSource は登録しない。ロード自体は refreshViewportLayers が
        // reloadFailedVectorLayer 経路で行う(_vpDeferred が残る限り
        // キー一致スキップをバイパスして毎回試行される=失敗時も自己修復)。
        // 進捗はカメラ確定後の初回ロード完了/失敗時に同じ session へ計上する
        item._vpDeferred = true;
        if (loadTarget) item._vpProgressSession = progressSession;
        return;
      }
      // 再描画の時点でカメラ確定済みなら通常ロードへ進む。古い deferred
      // 進捗 session へ二重計上しないよう破棄し、保留印もここで解除する
      item._vpProgressSession = null;
      if (!initialCameraSettling) item._vpDeferred = false;
      if (p.kind === "primitive-render") {
        await addGeoJsonPrimitiveLayer(item, p.source);
        if (isViewportQueryLayer(item)) item._vpKey = viewportQueryKey(item);
        if (loadTarget) layerOk(item);
        return;
      }
      if (p.kind === "native") {
        const overBudget = Number.isFinite(vectorEntityBudget) && (p.source?.features?.length ?? 0) > vectorEntityBudget;
        if (!overBudget) {
          const nds = p.nds;
          nds.show = effectiveLayerShow(item);
          await viewer.dataSources.add(nds);
          removeOtherLayerDataSources(item, nds);
          vectorDataSources.push({ ds: nds, id: item.id, title: item.title });
          layerRuntimeTargets.set(item.id, nds);
          item.geojsonSource = p.source;
          vectorEntityBudget -= p.source?.features?.length ?? 0;
          scheduleVectorSearchIndexUpdate();
          if (isViewportQueryLayer(item)) item._vpKey = viewportQueryKey(item);
        if (loadTarget) layerOk(item);
          return;
        }
        // バジェット超過時はビルド済み nds を破棄し entity 経路(スライス)へ。
        // (従来の heat/primitive フォールバックは native+over-budget という
        // 極端な組合せでのみ差が出るため entity スライスに一本化する)
      }
      if (p.kind === "primitive-drape") {
        applyPrimitiveVectorStyle(p.primitive, item);
        registerPrimitiveLayer(item, p.primitive, p.source, drapeHeightReference(p.primDem, p.prim3d));
        if (isViewportQueryLayer(item)) item._vpKey = viewportQueryKey(item);
        if (loadTarget) layerOk(item);
        return;
      }
      if (p.kind === "heat") {
        const heatDs = p.heatDs;
        heatDs._kasugaiLayerId = item.id;
        heatDs.show = effectiveLayerShow(item);
        await viewer.dataSources.add(heatDs);
        removeOtherLayerDataSources(item, heatDs);
        vectorDataSources.push({ ds: heatDs, id: item.id, title: item.title });
        layerRuntimeTargets.set(item.id, heatDs);
        // entity は作らず検索索引・属性一覧はフルソース側に残る(描画は密度表示のみ)
        item.geojsonSource = p.source;
        scheduleVectorSearchIndexUpdate();
        if (isViewportQueryLayer(item)) item._vpKey = viewportQueryKey(item);
        if (loadTarget) layerOk(item);
        return;
      }
      // entity 経路。フルソースを保持し、件数上限で描画を切り捨てても
      // 検索索引・getLayerGeoJson・属性一覧が全件を対象にできるようにする
      const source = p.source;
      item.geojsonSource = source;
      // 非クエリ系でバジェットを超えるレイヤーは表示範囲内の地物を優先して描画する。
      // moveEnd ごとの再スライスで見えている範囲に追従する(クライアント側 bbox=auto 相当)。
      // バジェット内に収まるレイヤーは従来どおり全件描画のまま
      let drawSource = source;
      if (!isQueryDecoder(decoder, item) && Number.isFinite(vectorEntityBudget) && (source?.features?.length ?? 0) > vectorEntityBudget) {
        drawSource = sliceSourceToView(item, source);
        item.viewportSliced = true;
      }
      const limited = limitGeoJsonFeatures(drawSource, vectorEntityBudget, item);
      vectorEntityBudget -= limited.used;
      // 再スライスの同一判定用に今回描画した地物集合を記録する。
      // スライス中のバッジは「描画数/フルソース全件数」で出す(範囲外で0件でも
      // レイヤーにデータが残っていることが分かるようにする)
      if (item.viewportSliced) {
        item.entityLimited = limited.used < source.features.length
          ? { shown: limited.used, total: source.features.length }
          : null;
        item._slicedFeatures = limited.source.features;
        item._slicedUsed = limited.used;
      }
      const ds = await buildStyledGeoJsonDataSource(limited.source, p.vectorDrape, item);
      try { ds.show = effectiveLayerShow(item); } catch (e) {}
      await viewer.dataSources.add(ds);
      removeOtherLayerDataSources(item, ds);
      vectorDataSources.push({ ds, id: item.id, title: item.title });
      layerRuntimeTargets.set(item.id, ds);
      // ロード済みのレイヤーから順に検索索引・選択肢を更新する
      // (連続する更新はデバウンスでまとめ、全件再走査の二乗コストを防ぐ)
      scheduleVectorSearchIndexUpdate();
      if (loadTarget) layerOk(item);
    } catch (error) {
      console.warn(`${decoder ? item.type.toUpperCase() : "GeoJSON"} の読み込みに失敗しました:`, item.url || item.query || "", error);
      if (loadTarget) layerFail(item, await diagnoseHubLayerError(item, error));
    }
  }
  for (const item of orderedOtherLayers) {
    // 読込対象の行にスピナーを出す(非表示・entities は対象外)
    const loadTarget = loadTargets.has(item);
    if (loadTarget) { item._loadStatus = "loading"; item._loadError = ""; syncLayerStatusDom(item); }
    if (!item.visible && (item.type === "3dtiles" || item.type === "image" || item.type === "model" || isGeoTiffType(item.type))) continue;
    if (item.type === "3dtiles") {
      try {
        const tilesetOptions = getCesiumTilesetOptions();
        // tileopts=<JSON>: ConstructorOptions 全般の逃がし(engine-cesium 監査)。
        // 先に適用し、sse=/debug=/foveated=/vector*= 等の個別指定を優先する
        if (item.tileOptsJson) applyTilesetConstructorSpec(tilesetOptions, item.tileOptsJson);
        // sse=<n>: レイヤー単位の maximumScreenSpaceError 上書き(未指定はグローバル設定)
        if (Number.isFinite(item.tilesetSse)) tilesetOptions.maximumScreenSpaceError = item.tilesetSse;
        // ionkey=<トークン>: Cesium ion アセット(osm 建物等)用のアクセストークン
        if (item.ionKey) { try { Cesium.Ion.defaultAccessToken = item.ionKey; } catch (_) {} }
        // debug=wireframe / foveated= 系: コンストラクタオプション(engine-3dtiles 監査)
        if (item.tileDebug?.includes("wireframe")) tilesetOptions.enableDebugWireframe = true;
        if (item.foveated !== undefined) tilesetOptions.foveatedScreenSpaceError = item.foveated;
        if (Number.isFinite(item.foveatedCone)) tilesetOptions.foveatedConeSize = item.foveatedCone;
        if (Number.isFinite(item.foveatedMin)) tilesetOptions.foveatedMinimumScreenSpaceErrorRelaxation = item.foveatedMin;
        if (Number.isFinite(item.foveatedDelay)) tilesetOptions.foveatedTimeDelay = item.foveatedDelay;
        // vector*= は tileopts= の後に適用し、個別指定を優先する
        if (item.vectorGeoJson !== undefined) tilesetOptions.vectorGeoJson = item.vectorGeoJson;
        if (item.vectorClassificationOnly !== undefined) tilesetOptions.vectorClassificationOnly = item.vectorClassificationOnly;
        if (item.vectorKeepDecodedPositions !== undefined) tilesetOptions.vectorKeepDecodedPositions = item.vectorKeepDecodedPositions;
        if (item.vectorBlendOption !== undefined) tilesetOptions.vectorBlendOption = item.vectorBlendOption;
        // url=osm 予約トークン → Cesium ion の OSM Buildings(createOsmBuildingsAsync)
        const tileset = item.osmBuildings
          ? await Cesium.createOsmBuildingsAsync(tilesetOptions)
          : await Cesium.Cesium3DTileset.fromUrl(proxyTileUrl(withGoogleTileKey(item.url), item.proxy), tilesetOptions);
        tileset._kascGoogle3d = isGoogle3dTilesUrl(item.url);
        tileset.show = effectiveLayerShow(item);
        applyClippingPlanes(tileset);
        // tilestyle=/tilecolor=/tileshow=/tilepointsize= → Cesium3DTileStyle
        await applyTilesetStyle(item, tileset);
        // edl=on|off / scene3d: edl= → 点群の Eye Dome Lighting
        const edl = item.pointCloudEdl ?? inspectorScene3dSpec?.edl;
        if (edl !== undefined && tileset.pointCloudShading) {
          try { tileset.pointCloudShading.eyeDomeLighting = edl; } catch (_) {}
        }
        // clippoly=/customshader=/colorblend=/splitdir=/debug=/pcshade=/tiletime=
        await applyTilesetExtras(item, tileset);
        // featureshow=/featurehide= → 3D Tiles 1.1 groups の FeatureLayer.show
        applyTilesetFeatureLayers(item, tileset);
        viewer.scene.primitives.add(tileset);
        activePrimitives.push(tileset);
        layerRuntimeTargets.set(item.id, tileset);
        if (isViewportQueryLayer(item)) item._vpKey = viewportQueryKey(item);
        if (loadTarget) layerOk(item);
      } catch (error) {
        console.warn("3D Tiles の読み込みに失敗しました:", item.url, error);
        if (loadTarget) layerFail(item, error);
      }
    } else if (item.type === "entities") {
      // プラグイン宣言レイヤー: DataSource は本体で所有・refresh をまたいで存続し、
      // ここでは表示状態の反映と属性検索インデックスへの登録だけを行う
      if (!item.dataSource) continue;
      try { item.dataSource.show = effectiveLayerShow(item); } catch (e) {}
      vectorDataSources.push({ ds: item.dataSource, id: item.id, title: item.title, plugin: true });
      layerRuntimeTargets.set(item.id, item.dataSource);
      // ロード済みレイヤーから順に検索索引・選択肢を更新する
      scheduleVectorSearchIndexUpdate();
    } else if (item.type === "image" || item.type === "model" || isGeoTiffType(item.type)) {
      // 画像オーバーレイ / 単体3Dモデル / geotiff(mode=overlay)。
      // geotiff の mode=tiles は ImageryLayer として XYZ のループで載せ済み
      if (isGeoTiffType(item.type) && item._gt?.mode === "tiles") {
        if (loadTarget && item._loadStatus === "loading") layerOk(item);
      } else try {
        if (isGeoTiffType(item.type) && item._gtError) throw item._gtError;
        const ds = item.type === "image"
          ? buildImageOverlayDataSource(item)
          : (item.type === "model"
              ? buildModelDataSource(item)
              : await buildGeoTiffOverlayDataSource(Cesium, item, proxyFetchUrl(item.url, item.proxy)));
        ds.show = effectiveLayerShow(item);
        // geotiff overlay は item.opacity のみ焼き付くため、実効透過度(係数込み)で上書きする
        applyLayerOpacityToEntities(ds, effectiveLayerOpacity(item));
        await viewer.dataSources.add(ds);
        vectorDataSources.push({ ds, id: item.id, title: item.title });
        layerRuntimeTargets.set(item.id, ds);
        if (isViewportQueryLayer(item)) item._vpKey = viewportQueryKey(item);
        if (loadTarget) layerOk(item);
      } catch (error) {
        console.warn(`${item.type.toUpperCase()} の読み込みに失敗しました:`, item.url, error);
        if (loadTarget) layerFail(item, error);
      }
    } else if (item.type === "geojson" || item.type === "layer" || vectorDecoders.has(item.type)) {
      // 登録済みデコーダー(GeoParquet/DuckDB等)は GeoJSON に変換してから同じ経路に流す
      const decoder = vectorDecoders.get(item.type);
      if (!item.url && !item.data && !item.query) continue;
      // 再描画のたびに描画ソース保持をリセットする(primitive/entity 経路で再セット。
      // 非表示レイヤーに古い GeoJSON が残らないようにする)
      item.geojsonSource = null;
      // entity 描画上限の超過表示もリセット(上限適用は entity 経路のみ)
      item.entityLimited = null;
      item.viewportSliced = false;
      // 非表示レイヤーはロードしない(ダウンロード・デコードとも表示ONの
      // refreshLayers まで遅延する)。表示切替は refreshLayers の全再構築で反映
      // されるため、非表示分を先読みしてもトグルは速くならない
      if (!item.visible) continue;
      // prep を即座に並列開始し、commit はレイヤー順チェインへ繋ぐ。
      // チェインの各リンクは例外を吸収するため、1レイヤーの失敗で
      // 後続レイヤーの commit が止まることはない
      const prep = prepareVectorLayer(item, decoder);
      const task = { item, decoder, prep, loadTarget };
      vectorCommitChain = vectorCommitChain.then(() => commitVectorLayer(task)).catch(() => {});
    }
  }

  // ベクターレイヤーの順序付き commit をすべて待ってから確定処理へ進む
  await vectorCommitChain;
  // このパスで再登録されなかった旧ベクター DataSource をスイープする
  // (非表示化・削除されたレイヤー。読込失敗時も従来通り最終的には消える)
  for (const stale of staleVectorDs) { try { viewer.dataSources.remove(stale, false); } catch (_) {} }

  applyClippingPlanes(viewer.scene.globe);
  updateUndergroundView();
  updateEffectSettings();
  buildVectorSearchIndex();
  updateVectorSearchUI();
  updateMapAttribution();
  applyGlobeVisibility();
  // 件数上限バッジや描画完了後に確定する凡例スウォッチを反映するため再描画する。
  // (entity サンプル方式の凡例は DataSource 構築後でないと色が取れない)
  renderLayerList();
  entityLimitBadgeVisible = layers.some(item => item.entityLimited);
  scheduleDrapeCoverRefresh();
  applyScaleVisibility();
  // is_layer_visible() を含む QML は他レイヤーの登録完了後に再評価する。
  // 初回適用時は参照先が未登録で false になり得るため、全レイヤー登録後に
  // 該当レイヤーだけスタイルを再適用する(ラベル空文字の焼き残しを防ぐ)
  for (const item of getOrderedLayerItems()) {
    if (!item?.qmlStyle?.usesLayerVisibility) continue;
    const entry = vectorDataSources.find(e => e.id === item.id);
    if (entry) {
      try {
        applyQmlStyleToDataSource(entry.ds, item.qmlStyle, {
          clamp: !!item._qmlClamp, clampRef: item._qmlClampRef, hiddenSymbols: item.legendHidden,
          opacity: effectiveLayerOpacity(item) });
      } catch (_) {}
      continue;
    }
    const target = layerRuntimeTargets.get(item.id);
    if (Cesium.GeoJsonPrimitive && target instanceof Cesium.GeoJsonPrimitive) {
      try { applyQmlStyleToPrimitive(target, item.qmlStyle, item.legendHidden, effectiveLayerOpacity(item)); }
      catch (_) {}
      refreshPrimitiveDecor(item, target);
    }
  }
}

// 描画した primitive を scene/管理リストへ登録する。
// geojson は primitive 描画レイヤーが vectorDataSources に載らないため、
// getLayerGeoJson 用に描画に使った GeoJSON を item に保持する
// (参照を1本増やすだけで追加のデコード・ダウンロードは発生しない)
function registerPrimitiveLayer(item, primitive, geojson = null, decorClampRef = null) {
  primitive._kasugaiLayerId = item.id;
  primitive.show = effectiveLayerShow(item);
  viewer.scene.primitives.add(primitive);
  activePrimitives.push(primitive);
  layerRuntimeTargets.set(item.id, primitive);
  item.geojsonSource = geojson;
  // 選択ハイライト用: ピック結果の properties 参照から元 GeoJSON 地物を逆引きする
  // 索引(バッチ primitive の pick オブジェクトはジオメトリを持たないため)
  primitive._selIndex = new Map();
  primitive._selIndexId = new Map();
  for (const f of geojson?.features || []) {
    if (f?.properties && f.geometry) primitive._selIndex.set(f.properties, f);
    const fid = f?.id ?? f?.properties?.id ?? f?.properties?.fid ?? f?.properties?.FID;
    if (fid != null) primitive._selIndexId.set(String(fid), f);
  }
  // drapeHeightReference の実値を保持(entity 経路の item._qmlClampRef と同じ意味。
  // null=非クランプ/明示 render=primitive、CLAMP_*=ドレープ経路)
  primitive._decorClampRef = decorClampRef || null;
  refreshPrimitiveDecor(item, primitive);
}

// QML 装飾系(MarkerLine/ArrowLine/HashLine/里程標/Interpolated/Filled 等)は
// GeoJsonPrimitive のバッチ描画では表現できないため、entity ベースの補助
// CustomDataSource を併設する。スタイル再適用(凡例/テーマ)時は除去→再生成。
// vectorDataSources には入れない(id 検索で本体 ds と誤認される + 
// removeOtherLayerDataSources の _kasugaiLayerId 除去対象にしないためタグ無し)
const primitiveDecorSources = [];
function refreshPrimitiveDecor(item, primitive) {
  if (!item || !primitive) return;
  const old = primitive._decorDs;
  if (old) {
    try { viewer.dataSources.remove(old, false); } catch (_) {}
    const i = primitiveDecorSources.indexOf(old);
    if (i >= 0) primitiveDecorSources.splice(i, 1);
    primitive._decorDs = null;
  }
  const style = item.qmlStyle;
  const gj = applyClientWhere(item, item.geojsonSource);
  if (!style || !gj?.features?.length) return;
  const dds = new Cesium.CustomDataSource(`qml-decor:${item.id}`);
  let n = 0;
  try {
    n = buildLineDecorForGeojson(gj, style, dds, {
      clamp: !!primitive._decorClampRef, clampRef: primitive._decorClampRef,
      opacity: effectiveLayerOpacity(item), hiddenSymbols: item.legendHidden,
    });
  } catch (e) { console.warn("QML 装飾の生成に失敗:", e); }
  if (!n) return;
  dds.show = effectiveLayerShow(item);
  viewer.dataSources.add(dds);
  primitiveDecorSources.push(dds);
  primitive._decorDs = dds;
}

// ドレープ先(地形/3D Tiles)に応じた HeightReference を返す。
// GeoJsonPrimitive の fromGeoJson オプションと、entity 経路の
// billboard/label/point(classificationType を持たない系)のクランプ指定に共用する
function drapeHeightReference(dem, tiles3d) {
  if (dem && tiles3d) return Cesium.HeightReference.CLAMP_TO_GROUND;
  if (tiles3d) return Cesium.HeightReference.CLAMP_TO_3D_TILE;
  if (dem) return Cesium.HeightReference.CLAMP_TO_TERRAIN;
  return Cesium.HeightReference.CLAMP_TO_GROUND;
}

// レイヤー個別の opacity= × 表示>一般タブ「レイヤー透過度」係数。
// スタイル・マテリアル適用時の実効アルファとして使う(0-1 にクランプ)
function effectiveLayerOpacity(item) {
  return Math.max(0, Math.min(1, (item?.opacity ?? 1) * layerOpacityFactor));
}

// primitive 経路のスタイル適用。style= の QML があればそちら、
// なければ default_style: 行の既定値(地物側 simplestyle がさらに優先)を適用する
function applyPrimitiveVectorStyle(primitive, item) {
  const effOpacity = effectiveLayerOpacity(item);
  if (item?.qmlStyle) {
    applyQmlStyleToPrimitive(primitive, item.qmlStyle, item.legendHidden, effOpacity);
    return;
  }
  const dflt = vectorDefaultStyles;
  if (dflt.point || dflt.line || dflt.polygon) {
    applyVectorDefaultStyleToPrimitive(primitive, effOpacity);
    return;
  }
  // スタイル未指定の primitive は描画済みマテリアルのアルファを直接乗算する
  applyPrimitiveMaterialOpacity(primitive, effOpacity);
}

// スタイル未指定 GeoJsonPrimitive の透過度。Buffer コレクションのマテリアル
// アルファへ係数を乗算する。初回適用時の元アルファを primitive._kascOpacityBases
// に保持するため、スライダ往復でも元の見た目へ戻る
function applyPrimitiveMaterialOpacity(primitive, opacity) {
  if (!primitive) return;
  if (!(opacity < 1) && !primitive._kascOpacityBases) return;
  const bases = primitive._kascOpacityBases || (primitive._kascOpacityBases = new Map());
  const each = (collection, ctor, matCtor, kind) => {
    if (!collection) return;
    const scratch = new ctor();
    const matScratch = new matCtor();
    for (let i = 0; i < collection.primitiveCount; i++) {
      collection.get(i, scratch);
      const mat = scratch.getMaterial(matScratch);
      if (!mat) continue;
      const key = kind + i;
      let b = bases.get(key);
      if (!b) {
        b = { color: mat.color?.alpha ?? null, outline: mat.outlineColor?.alpha ?? null };
        bases.set(key, b);
      }
      if (mat.color && b.color != null) mat.color = mat.color.withAlpha(b.color * opacity);
      if (mat.outlineColor && b.outline != null) mat.outlineColor = mat.outlineColor.withAlpha(b.outline * opacity);
      scratch.setMaterial(mat);
    }
  };
  each(primitive.points, Cesium.BufferPoint, Cesium.BufferPointMaterial, "p");
  each(primitive.polylines, Cesium.BufferPolyline, Cesium.BufferPolylineMaterial, "l");
  each(primitive.polygons, Cesium.BufferPolygon, Cesium.BufferPolygonMaterial, "g");
}

// default_style: 行の既定を GeoJsonPrimitive(バッチ描画)へ適用する。
// 地物ごとに simplestyle → default_style → Cesium 既定(entity 経路と同じ既定値)の
// 順で値を決めて Buffer マテリアルを設定する。行が1つも無ければ何もしない
function applyVectorDefaultStyleToPrimitive(primitive, layerOpacity = 1) {
  const dflt = vectorDefaultStyles;
  if (!primitive || (!dflt.point && !dflt.line && !dflt.polygon)) return;
  const opMul = c => { if (!c || layerOpacity >= 1) return c; const cl = c.clone(); cl.alpha *= layerOpacity; return cl; };
  const markerSizes = { small: 24, medium: 48, large: 64 };
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  const materialCache = new Map();
  const applyTo = (collection, ctor, kind, specFor, materialFor) => {
    if (!collection) return;
    const scratch = new ctor();
    for (let i = 0; i < collection.primitiveCount; i++) {
      collection.get(i, scratch);
      const props = primitive.getProperties(scratch.featureId) || {};
      const spec = specFor(props);
      const key = kind + JSON.stringify(spec);
      let m = materialCache.get(key);
      if (!m) { m = materialFor(spec); materialCache.set(key, m); }
      scratch.setMaterial(m);
    }
  };
  const polygonOutlineOn = !!(dflt.polygon && (dflt.polygon.stroke || Number.isFinite(dflt.polygon.strokeWidth) || Number.isFinite(dflt.polygon.strokeOpacity)));
  // entity 経路と同じく、不透明色だけの指定では既定の半透明を維持する
  const polygonFillAlpha = (dflt.polygon && (Number.isFinite(dflt.polygon.fillOpacity) ? dflt.polygon.fillOpacity
    : (dflt.polygon.fillHasAlpha && dflt.polygon.fill ? dflt.polygon.fill.alpha : null)))
    ?? Cesium.GeoJsonDataSource.fill.alpha;
  applyTo(primitive.points, Cesium.BufferPoint, "point",
    p => {
      const own = parseCssColor(p["marker-color"]);
      const color = (own || (dflt.point && dflt.point.color) || Cesium.GeoJsonDataSource.markerColor).clone();
      if (!own && dflt.point && Number.isFinite(dflt.point.opacity)) color.alpha = dflt.point.opacity;
      const pinSize = markerSizes[String(p["marker-size"] || "").toLowerCase()] ?? num(p["marker-size"]) ?? (dflt.point && dflt.point.size) ?? Cesium.GeoJsonDataSource.markerSize;
      return { color, size: Math.max(Math.round(pinSize / 6), 2) };
    },
    s => new Cesium.BufferPointMaterial({ color: opMul(s.color), size: s.size }));
  applyTo(primitive.polylines, Cesium.BufferPolyline, "line",
    p => {
      const own = parseCssColor(p.stroke);
      const color = (own || (dflt.line && dflt.line.color) || Cesium.GeoJsonDataSource.stroke).clone();
      const opacity = num(p["stroke-opacity"]) ?? (own ? null : (dflt.line && dflt.line.opacity));
      if (opacity !== null && opacity !== undefined) color.alpha = opacity;
      const width = num(p["stroke-width"]) ?? (dflt.line && dflt.line.width) ?? Cesium.GeoJsonDataSource.strokeWidth;
      return { color, width: Math.max(width, 1) };
    },
    s => new Cesium.BufferPolylineMaterial({ color: opMul(s.color), width: s.width }));
  applyTo(primitive.polygons, Cesium.BufferPolygon, "fill",
    p => {
      const own = parseCssColor(p.fill);
      const color = (own || (dflt.polygon && dflt.polygon.fill) || Cesium.GeoJsonDataSource.fill).clone();
      // 地物側 fill は Cesium と同じく既定のアルファを引き継ぐ(fill-opacity が優先)
      color.alpha = num(p["fill-opacity"]) ?? polygonFillAlpha;
      const ownStroke = parseCssColor(p.stroke);
      const outline = (ownStroke || (dflt.polygon && dflt.polygon.stroke) || (dflt.line && dflt.line.color) || Cesium.GeoJsonDataSource.stroke).clone();
      const strokeOpacity = num(p["stroke-opacity"]) ?? (ownStroke || !dflt.polygon ? null : dflt.polygon.strokeOpacity);
      if (strokeOpacity !== null && strokeOpacity !== undefined) outline.alpha = strokeOpacity;
      const outlineWidth = polygonOutlineOn
        ? Math.max(num(p["stroke-width"]) ?? (dflt.polygon && dflt.polygon.strokeWidth) ?? (dflt.line && dflt.line.width) ?? Cesium.GeoJsonDataSource.strokeWidth, 1)
        : 0;
      return { color, outline, outlineWidth };
    },
    s => new Cesium.BufferPolygonMaterial({ color: opMul(s.color), outlineColor: opMul(s.outline), outlineWidth: s.outlineWidth }));
}

// GeoJSON を GeoJsonPrimitive(entity を介さないバッチ描画)として scene に追加する。
// heightReference は常に NONE: CLAMP 系は内部で scene.vectorProvider(地形タイル焼き込み)
// に回され scene.pick で拾えなくなるため、ピックできる単純な描画を優先する。
// 属性はピック時に picked.properties から参照できる
async function addGeoJsonPrimitiveLayer(item, geojson) {
  // where=(クライアント評価)は描画地物だけに適用し、registerPrimitiveLayer へは
  // フルソースを渡して検索索引・属性一覧を全件対象に保つ
  const primitive = await Cesium.GeoJsonPrimitive.fromGeoJson(applyClientWhere(item, geojson), { allowPicking: true });
  applyPrimitiveVectorStyle(primitive, item);
  registerPrimitiveLayer(item, primitive, geojson);
}

// GeoJSON をスタイル適用済みの GeoJsonDataSource に変換する(初回ロードと再クエリで共用)
// ドレープ対象になり得る 3D Tiles レイヤーが表示中か。
// Google Photorealistic は drapeGoogle3dTiles が ON の時だけ対象に数える
function hasDrapable3dTilesetLayer() {
  return layers.some(l => l.visible && l.type === "3dtiles" && (drapeGoogle3dTiles || !isGoogle3dTilesUrl(l.url)));
}

function isDrape3DTilesActive() {
  const content = basemapDrape3DTiles || drapeLayers.tiles3d.xyz || drapeLayers.tiles3d.geojson || drapeLayers.tiles3d.primitive;
  if (!content || !hasDrapable3dTilesetLayer()) return false;
  // Google 3D 表示中にスイッチ OFF では、他タイルセット向けの分類カバーも
  // Google タイルへ貼り付いてしまう(タイルセット単位の除外は Cesium では
  // 不可能)。「Google にドレープしない」を保証するため Google 表示中は
  // 3D Tiles ドレープ全体を停止する
  if (!drapeGoogle3dTiles && layers.some(l => l.visible && l.type === "3dtiles" && isGoogle3dTilesUrl(l.url))) return false;
  return true;
}

// 対象地形ごとのベクタードレープ(entity 経路)指定を返す。
// { dem, tiles3d } のどちらかが true のときオブジェクト、どちらも対象外なら null
function getVectorDrapeFlags() {
  const dem = drapeLayers.dem.geojson || drapeLayers.dem.primitive;
  const tiles3d = (drapeLayers.tiles3d.geojson || drapeLayers.tiles3d.primitive) && isDrape3DTilesActive();
  return dem || tiles3d ? { dem, tiles3d } : null;
}

// default_style: 行を GeoJsonDataSource.load の既定スタイルオプションへ変換する。
// 地物側に simplestyle 指定がある項目は Cesium が地物側を優先するため、
// ここでは「未指定項目の既定値」だけを渡せばよい
function vectorDefaultStyleLoadOptions() {
  const dflt = vectorDefaultStyles;
  const options = {};
  if (dflt.point) {
    if (dflt.point.color) {
      const c = dflt.point.color.clone();
      if (Number.isFinite(dflt.point.opacity)) c.alpha = dflt.point.opacity;
      options.markerColor = c;
    }
    if (Number.isFinite(dflt.point.size)) options.markerSize = dflt.point.size;
    if (dflt.point.symbol !== undefined) options.markerSymbol = dflt.point.symbol;
  }
  if (dflt.line) {
    if (dflt.line.color || Number.isFinite(dflt.line.opacity)) {
      const c = dflt.line.color ? dflt.line.color.clone() : Cesium.GeoJsonDataSource.stroke.clone();
      if (Number.isFinite(dflt.line.opacity)) c.alpha = dflt.line.opacity;
      options.stroke = c;
    }
    if (Number.isFinite(dflt.line.width)) options.strokeWidth = dflt.line.width;
  }
  if (dflt.polygon) {
    if (dflt.polygon.fill || Number.isFinite(dflt.polygon.fillOpacity)) {
      const c = dflt.polygon.fill ? dflt.polygon.fill.clone() : Cesium.GeoJsonDataSource.fill.clone();
      if (Number.isFinite(dflt.polygon.fillOpacity)) c.alpha = dflt.polygon.fillOpacity;
      // 不透明色(#rrggbb 等)の fill= だけでは既定の半透明を維持する。
      // アルファ付き色(rgba/#rrggbbaa)か fill_opacity= で変える
      else if (!dflt.polygon.fillHasAlpha) c.alpha = Cesium.GeoJsonDataSource.fill.alpha;
      options.fill = c;
    }
  }
  return options;
}

// default_style: polygon の輪郭指定をポリゴン地物へ適用する。
// 地物側に stroke/stroke-width/stroke-opacity がある項目は地物側を優先する。
// ドレープ(clamp)時は polygon.outline が描かれないため QML と同じく周線を polyline で引く
function applyDefaultPolygonOutline(entity, polygonDflt, clamp, time) {
  const props = (entity.properties && entity.properties.getValue) ? (entity.properties.getValue(time) || {}) : (entity.properties || {});
  const hasStroke = props.stroke != null;
  const hasStrokeWidth = props["stroke-width"] != null;
  const hasStrokeOpacity = props["stroke-opacity"] != null;
  const currentColor = entity.polygon.outlineColor?.getValue?.(time);
  const color = (!hasStroke && polygonDflt.stroke) ? polygonDflt.stroke.clone() : (currentColor ? currentColor.clone() : null);
  if (!color) return;
  if (!hasStrokeOpacity && Number.isFinite(polygonDflt.strokeOpacity)) color.alpha = polygonDflt.strokeOpacity;
  const width = (!hasStrokeWidth && Number.isFinite(polygonDflt.strokeWidth)) ? polygonDflt.strokeWidth : entity.polygon.outlineWidth?.getValue?.(time);
  if (clamp && !entity.polyline) {
    const ring = entity.polygon.hierarchy?.getValue?.(time)?.positions;
    if (ring?.length) {
      entity.polyline = new Cesium.PolylineGraphics();
      entity.polyline.positions = new Cesium.ConstantProperty(ring.concat([ring[0]]));
      entity.polyline.width = new Cesium.ConstantProperty(width);
      entity.polyline.material = new Cesium.ColorMaterialProperty(color);
      entity.polyline.clampToGround = new Cesium.ConstantProperty(true);
      entity.polyline.classificationType = entity.polygon.classificationType;
      entity.polyline.arcType = new Cesium.ConstantProperty(Cesium.ArcType.GEODESIC);
    }
    return;
  }
  entity.polygon.outline = new Cesium.ConstantProperty(true);
  entity.polygon.outlineColor = new Cesium.ConstantProperty(color);
  if (width != null) entity.polygon.outlineWidth = new Cesium.ConstantProperty(width);
}

// QML pointDisplacement の移植。QGIS C++(QgsPointDisplacementRenderer)の
// Ring placement 準拠: tolerance 内の点群をグループ化し、重心に
// centerSymbol + circleColor の輪郭円を描き、メンバーはリング上等間隔配置。
// QGIS と同様にズーム(実 m/px)変化ごとに再計算する: ds._kascDisplacement に
// 適用済み spec を保持し、installDisplacementRescaler がカメラ停止後に
// m/px が変わっていたらこの関数を再実行する(関数自体は冪等)
function applyPointDisplacement(ds, spec, badgeCanvasFn) {
  const v = window._viewer;
  if (!v || !ds || !spec) return;
  // ズーム再計算の再適用に備えて冪等化する: 前回の輪郭円/グリッド線/
  // 中心シンボル(_kascDisplacementCenter)を除去し、変位済みメンバーの
  // position を保存済みの元プロパティ(_kascDispOrigPos)へ戻す
  {
    const stale = [];
    for (const e of ds.entities.values) {
      if (e._kascDisplacementCenter) stale.push(e);
      else if (e._kascDispOrigPos) { e.position = e._kascDispOrigPos; delete e._kascDispOrigPos; }
    }
    for (const e of stale) { try { ds.entities.remove(e); } catch (_) {} }
  }
  const tolPx = Math.max(spec.distancePx || 30, 4);
  // 現在カメラでの m/px → 度換算(pitch≈俯瞰前提の近似)
  const h = Math.max(v.camera.positionCartographic.height, 1);
  const fov = v.camera.frustum.fov || Math.PI / 3;
  const mPerPx = 2 * h * Math.tan(fov / 2) / Math.max(v.canvas.clientHeight || 1, 1);
  const degPerPx = mPerPx / 111320;
  const tolDeg = tolPx * degPerPx;
  const ents = ds.entities.values;
  const pts = [];
  for (const e of ents) {
    if (e._kascDisplacementCenter) continue;
    const pos = e.position && e.position.getValue(Cesium.JulianDate.now());
    if (!pos) continue;
    const c = Cesium.Cartographic.fromCartesian(pos);
    pts.push({ e, lon: Cesium.Math.toDegrees(c.longitude), lat: Cesium.Math.toDegrees(c.latitude) });
  }
  if (pts.length < 2) return;
  // 重心ベースの貪欲グルーピング(tolerance 内の最近傍グループへ)
  const groups = [];
  for (const p of pts) {
    let best = null, bestD = Infinity;
    for (const g of groups) {
      const d = Math.hypot(p.lon - g.lon, p.lat - g.lat);
      if (d < bestD) { bestD = d; best = g; }
    }
    if (best && bestD <= tolDeg) {
      best.members.push(p);
      best.lon = best.members.reduce((s, m) => s + m.lon, 0) / best.members.length;
      best.lat = best.members.reduce((s, m) => s + m.lat, 0) / best.members.length;
    } else {
      groups.push({ lon: p.lon, lat: p.lat, members: [p] });
    }
  }
  const clampRef = ds._kascClampRef;
  const cos0 = lat => Math.cos(lat * Math.PI / 180) || 1e-6;
  for (const g of groups) {
    if (g.members.length < 2) continue;
    const n = g.members.length;
    const cosLat = cos0(g.lat);
    // QGIS drawGroup: 各メンバー symbol->size·√2 の最大を共通対角長に使う。
    // billboard canvas は size+pad でほぼ √2·size に一致するため canvas 幅を流用
    const diagonals = g.members.map(m => {
      const img = m.e.billboard?.image?.getValue?.(Cesium.JulianDate.now());
      return Math.max((img && Math.max(img.width, img.height)) || 12, 4);
    });
    const diag = Math.max(...diagonals);
    const addPx = spec.circleRadiusAdditionPx || 0;
    const placement = spec.ringStyle || "ring";
    // QGIS calculateSymbolAndLabelPositions 準拠の配置計算(px 単位の dx/dy。y は下向き)
    const shifts = [];
    let circlePx = -1;
    const gridSegs = [];
    if (placement === "grid") {
      const centerDiag = diag; // mCenterSymbol 対角長はメンバー対角長で近似
      let gridSize = Math.ceil(Math.sqrt(n));
      if (n - (gridSize - 1) ** 2 < gridSize) gridSize -= 1;
      const userR = ((centerDiag / 2 + diag / 2) + diag) / 2 + addPx;
      let rem = n, yi = 0;
      while (rem > 0) {
        for (let xi = 0; xi < gridSize && rem > 0; xi++, rem--) shifts.push([xi * userR, yi * userR]);
        yi++;
      }
      const c = -userR * (gridSize - 1) / 2; // centralizeGrid
      for (const s of shifts) { s[0] += c; s[1] += c; }
      // drawGrid: 行内連結 + i→i+gridSize の縦線
      for (let i = 0; i < shifts.length; i++) {
        if (i + 1 < shifts.length && (i + 1) % gridSize !== 0) gridSegs.push([shifts[i], shifts[i + 1]]);
        if (i + gridSize < shifts.length) gridSegs.push([shifts[i], shifts[i + gridSize]]);
      }
    } else if (placement === "concentric") {
      const centerDiag = diag;
      const firstR = centerDiag / 2 + diag / 2;
      let rem = n, ring = 1;
      while (rem > 0) {
        const r = Math.max(firstR + (ring - 1) * diag + ring * addPx, 0);
        const cnt = Math.min(Math.max(Math.floor(2 * Math.PI * r / diag), 1), rem);
        for (let i = 0; i < cnt; i++) {
          const a = i * 2 * Math.PI / cnt;
          shifts.push([r * Math.sin(a), r * Math.cos(a)]);
        }
        rem -= cnt; ring++;
        circlePx = r;
      }
    } else { // ring
      const r = Math.max(diag / 2, n * diag / (2 * Math.PI)) + addPx;
      for (let i = 0; i < n; i++) {
        const a = i * 2 * Math.PI / n;
        shifts.push([r * Math.sin(a), r * Math.cos(a)]);
      }
      circlePx = r;
    }
    // メンバーをリング/グリッド配置へ(painter座標 +y=下 → lat では -dy)。
    // 元 position は _kascDispOrigPos へ退避しズーム再計算で復元できるようにする
    g.members.forEach((m, i) => {
      const [dx, dy] = shifts[i];
      if (!m.e._kascDispOrigPos) m.e._kascDispOrigPos = m.e.position;
      const lon = g.lon + dx * degPerPx / cosLat;
      const lat = g.lat - dy * degPerPx;
      m.e.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(lon, lat));
    });
    // 輪郭円/グリッド線(circleColor·circleWidth。n>=2 のみ。QGIS drawCircle/drawGrid)
    const circCol = spec.circleColor ? new Cesium.Color(
      spec.circleColor[0], spec.circleColor[1], spec.circleColor[2], spec.circleColor[3]) : null;
    const circW = Math.max(spec.circleWidthPx ?? 1.5, 0.5);
    if (circCol && circCol.alpha > 0) {
      const segEnts = [];
      if (circlePx > 0) {
        const ringDeg = circlePx * degPerPx;
        const pos = [];
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          pos.push(g.lon + Math.sin(a) * ringDeg / cosLat, g.lat - Math.cos(a) * ringDeg);
        }
        segEnts.push(pos);
      }
      for (const [[ax, ay], [bx, by]] of gridSegs) {
        segEnts.push([
          g.lon + ax * degPerPx / cosLat, g.lat - ay * degPerPx,
          g.lon + bx * degPerPx / cosLat, g.lat - by * degPerPx,
        ]);
      }
      for (const pos of segEnts) {
        const ce = ds.entities.add({
          position: Cesium.Cartesian3.fromDegrees(g.lon, g.lat),
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArray(pos),
            width: circW, material: circCol, clampToGround: true,
          },
        });
        ce._kascDisplacementCenter = true;
      }
    }
    // 中心シンボル(QML centerSymbol を count 込みで canvas 化。group.size>1 のみ)
    const img = badgeCanvasFn ? badgeCanvasFn(n) : null;
    if (img) {
      const be = ds.entities.add({
        position: Cesium.Cartesian3.fromDegrees(g.lon, g.lat),
        billboard: {
          image: img,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          ...(clampRef != null ? { heightReference: clampRef } : {}),
        },
      });
      be._kascDisplacementCenter = true;
    }
  }
  // ズーム再計算用に適用 spec を保持(mpp は再計算要否の比較基準)
  ds._kascDisplacement = { spec, badgeCanvasFn, mpp: mPerPx };
}

// pointDisplacement のズーム連動。QGIS は縮尺ごとにグルーピング/リングを
// 再計算するため、カメラ停止後に実 m/px が 1% 超変化していたら対象 ds を
// 冪等な applyPointDisplacement で再配置する(パンでは変わらないので走らない)。
// installMapUnitScaler と同じ共有タイマー型の更新パターン
let _dispInstalled = false;
let _dispTimer = null;
let _dispLastRun = 0;
function installDisplacementRescaler(scene) {
  if (_dispInstalled || !scene) return;
  _dispInstalled = true;
  const update = () => {
    try {
      const h = Math.max(scene.camera?.positionCartographic?.height || 0, 1);
      const fov = scene.camera?.frustum?.fov || Math.PI / 3;
      const mpp = 2 * h * Math.tan(fov / 2) / Math.max(scene.canvas?.clientHeight || 1, 1);
      if (!(mpp > 0)) return;
      const seen = new Set();
      for (const d of [...vectorDataSources.map(e => e.ds), ...layerRuntimeTargets.values()]) {
        if (!d || seen.has(d)) continue;
        seen.add(d);
        const reg = d._kascDisplacement;
        if (!reg) continue;
        if (reg.mpp > 0 && Math.abs(mpp / reg.mpp - 1) < 0.01) continue;
        applyPointDisplacement(d, reg.spec, reg.badgeCanvasFn);
        scene.requestRender?.();
      }
    } catch (_) { /* 再計算失敗は次回へ */ }
  };
  const run = () => {
    if (_dispTimer) return;
    _dispTimer = setTimeout(() => { _dispTimer = null; _dispLastRun = Date.now(); update(); }, 150);
  };
  try { scene.camera.moveEnd.addEventListener(run); } catch (_) {}
  try { scene.camera.changed.addEventListener(run); } catch (_) {}
  // moveEnd が来ない経路(スクリプト setView 等)の取りこぼしに備えた保険
  try { scene.postRender.addEventListener(() => {
    if (Date.now() - _dispLastRun > 800) run();
  }); } catch (_) {}
  // レイヤ読込が初期カメラ確定前に走った場合の追従(初回1回)
  setTimeout(update, 800);
}

// cluster=on: 点 entity を件数バッジのピンでクラスタ表示する。
// 点以外の entity(billboard なし)はクラスタ対象外としてそのまま残る
let vectorPinBuilder = null;
function enableLayerClustering(ds, pixelRange = 56, badgeCanvasFn = null) {
  if (!vectorPinBuilder) vectorPinBuilder = new Cesium.PinBuilder();
  const pinBuilder = vectorPinBuilder;
  ds.clustering.enabled = true;
  ds.clustering.pixelRange = Math.max(pixelRange || 56, 5);
  ds.clustering.minimumClusterSize = 2;
  ds.clustering.clusterEvent.addEventListener((clusteredEntities, cluster) => {
    const n = clusteredEntities.length;
    cluster.label.show = false;
    cluster.billboard.show = true;
    cluster.billboard.disableDepthTestDistance = Number.POSITIVE_INFINITY;
    // ドレープ中レイヤーのクラスタバッジも地表へクランプする(ds._kascClampRef)
    if (ds._kascClampRef != null) cluster.billboard.heightReference = ds._kascClampRef;
    // QML のクラスタ中心シンボル(centerSymbol)があるときは QGIS 準拠で
    // 件数込みのシンボルを描画する。無ければ従来の生成ピン
    const badge = badgeCanvasFn ? badgeCanvasFn(n) : null;
    if (badge) {
      cluster.billboard.image = badge;
      cluster.billboard.verticalOrigin = Cesium.VerticalOrigin.CENTER;
      cluster.billboard.horizontalOrigin = Cesium.HorizontalOrigin.CENTER;
      return;
    }
    cluster.billboard.verticalOrigin = Cesium.VerticalOrigin.BOTTOM;
    cluster.billboard.horizontalOrigin = Cesium.HorizontalOrigin.CENTER;
    const size = n < 10 ? 44 : n < 100 ? 52 : 60;
    const color = n < 10
      ? Cesium.Color.fromCssColorString("#3a7bd5")
      : n < 100 ? Cesium.Color.fromCssColorString("#e67e22") : Cesium.Color.fromCssColorString("#c0392b");
    cluster.billboard.image = pinBuilder.fromText(String(n), color, size);
  });
}

// GeoJSON FeatureCollection 内に点地物が1件でもあるか
function geoJsonHasPoints(source) {
  return !!(source?.features || []).some(f => /point/i.test(f?.geometry?.type || ""));
}

// image: 行 → 画像オーバーレイの CustomDataSource。
// bbox= は矩形、corners= は任意四角形ポリゴン。いずれも地表(地形/3D Tiles)クランプ
function buildImageOverlayDataSource(item) {
  const material = new Cesium.ImageMaterialProperty({
    image: item.url,
    transparent: true,
    color: Cesium.Color.WHITE.withAlpha(effectiveLayerOpacity(item)),
  });
  const ds = new Cesium.CustomDataSource(item.title);
  ds._kascImageMaterial = material;
  if (item.imageCorners && item.imageCorners.length >= 3) {
    ds.entities.add({
      polygon: {
        hierarchy: item.imageCorners.map(([lon, lat]) => Cesium.Cartesian3.fromDegrees(lon, lat)),
        material,
        classificationType: Cesium.ClassificationType.BOTH,
      },
    });
  } else if (item.imageBbox) {
    ds.entities.add({
      rectangle: {
        coordinates: Cesium.Rectangle.fromDegrees(...item.imageBbox),
        material,
        classificationType: Cesium.ClassificationType.BOTH,
      },
    });
  } else {
    throw new Error("image: bbox= または corners= の指定が必要です");
  }
  return ds;
}

// model: 行 → glTF/GLB 単体モデル配置の CustomDataSource
function buildModelDataSource(item) {
  if (!Number.isFinite(item.lon) || !Number.isFinite(item.lat)) {
    throw new Error("model: lon= / lat= の指定が必要です");
  }
  const position = Cesium.Cartesian3.fromDegrees(item.lon, item.lat, item.height || 0);
  const hpr = new Cesium.HeadingPitchRoll(
    Cesium.Math.toRadians(item.heading || 0),
    Cesium.Math.toRadians(item.pitch || 0),
    Cesium.Math.toRadians(item.roll || 0));
  const ds = new Cesium.CustomDataSource(item.title);
  ds.entities.add({
    position,
    orientation: Cesium.Transforms.headingPitchRollQuaternion(position, hpr),
    model: Object.assign({
      uri: item.url,
      scale: item.scale ?? 1,
      minimumPixelSize: item.minimumPixelSize || 0,
    }, convertModelOpts(item.modelOpts)),
  });
  return ds;
}

// modelopts=<JSON> → ModelGraphics への変換(engine-cesium 監査)。
// 生値(数値/真偽/文字列)はそのまま渡し、Cesium 型が要る引数だけここで変換する:
//   色("color"|"silhouetteColor"|"lightColor")→Color、
//   scaleByDistance/translucencyByDistance/pixelOffsetScaleByDistance(4要素)→NearFarScalar、
//   imageBasedLightingFactor(2要素)→Cartesian2、
//   distanceDisplayCondition(2要素)→DistanceDisplayCondition、
//   heightReference(none|clamp|relative)・colorBlendMode(highlight|replace|mix)・
//   shadows(enabled|disabled|castonly|receiveonly)・splitDirection(left|right|none)→enum、
//   nodeTransformations/articulations/environmentMapOptions/customShader→対応オブジェクト
function convertModelOpts(opts) {
  if (!opts || typeof opts !== "object") return {};
  const out = {};
  const COLOR_KEYS = new Set(["color", "silhouettecolor", "lightcolor"]);
  const NFS_KEYS = new Set(["scalebydistance", "translucencybydistance", "pixeloffsetscalebydistance"]);
  const ENUM_DEFS = {
    heightreference: ["HeightReference", { none: "NONE", clamp: "CLAMP_TO_GROUND", clamptoground: "CLAMP_TO_GROUND", relative: "RELATIVE_TO_GROUND", relativetoground: "RELATIVE_TO_GROUND" }],
    colorblendmode: ["ColorBlendMode", { highlight: "HIGHLIGHT", replace: "REPLACE", mix: "MIX" }],
    shadows: ["ShadowMode", { enabled: "ENABLED", disabled: "DISABLED", cast: "CAST_ONLY", castonly: "CAST_ONLY", receive: "RECEIVE_ONLY", receiveonly: "RECEIVE_ONLY" }],
    splitdirection: ["SplitDirection", { left: "LEFT", right: "RIGHT", none: "NONE" }],
  };
  for (const [key, value] of Object.entries(opts)) {
    const k = key.toLowerCase();
    try {
      if (COLOR_KEYS.has(k) && typeof value === "string") {
        out[key] = Cesium.Color.fromCssColorString(value);
      } else if (NFS_KEYS.has(k) && Array.isArray(value) && value.length === 4) {
        out[key] = new Cesium.NearFarScalar(...value.map(Number));
      } else if (k === "imagebasedlightingfactor" && Array.isArray(value) && value.length === 2) {
        out[key] = new Cesium.Cartesian2(Number(value[0]), Number(value[1]));
      } else if (k === "distancedisplaycondition" && Array.isArray(value) && value.length === 2) {
        out[key] = new Cesium.DistanceDisplayCondition(Number(value[0]), Number(value[1]));
      } else if (ENUM_DEFS[k] && typeof value === "string") {
        const [typeName, map] = ENUM_DEFS[k];
        const enumName = map[value.toLowerCase()];
        if (enumName && Cesium[typeName]?.[enumName] !== undefined) out[key] = Cesium[typeName][enumName];
      } else if (k === "nodetransformations" && value && typeof value === "object") {
        const nt = {};
        for (const [node, spec] of Object.entries(value)) {
          if (!spec || typeof spec !== "object") continue;
          nt[node] = new Cesium.NodeTransformationProperty({
            translation: Array.isArray(spec.translation) ? Cesium.Cartesian3.fromArray(spec.translation.map(Number)) : undefined,
            rotation: Array.isArray(spec.rotation) ? new Cesium.Quaternion(...spec.rotation.map(Number)) : undefined,
            scale: Array.isArray(spec.scale) ? Cesium.Cartesian3.fromArray(spec.scale.map(Number)) : undefined,
          });
        }
        out[key] = nt;
      } else if (k === "articulations" && value && typeof value === "object") {
        out[key] = value; // {"アーティキュレーション名 ステージ名": 数値} の PropertyBag
      } else if (k === "environmentmapoptions" && value && typeof value === "object") {
        const env = {};
        if (typeof value.specularEnvironmentMaps === "string") env.specularEnvironmentMaps = resolveProjectUrl(value.specularEnvironmentMaps);
        if (Array.isArray(value.sphericalHarmonicCoefficients)) {
          env.sphericalHarmonicCoefficients = value.sphericalHarmonicCoefficients
            .map(c => Array.isArray(c) ? Cesium.Cartesian3.fromArray(c.map(Number)) : c);
        }
        if (Number.isFinite(Number(value.luminanceAtZenith))) env.luminanceAtZenith = Number(value.luminanceAtZenith);
        out[key] = env;
      } else if (k === "customshader" && value && typeof value === "object") {
        out[key] = buildModelCustomShader(value);
      } else {
        out[key] = value; // show/scale/runAnimations/silhouetteSize/enableVerticalExaggeration 等の生値
      }
    } catch (_) { /* 変換不能な個別値は無視 */ }
  }
  return out;
}

// modelopts の customShader 値 → Cesium.CustomShader。
// {lightingModel:"unlit"|"pbr", translucencyMode:"opaque"|"translucent",
//  uniforms:{名:{type:"float|vec2|vec3|vec4|int|bool|mat2|mat3|mat4|texture", value}},
//  varyings:{名:"float|vec2|vec3|vec4|mat2|mat3|mat4"},
//  vertexShaderText, fragmentShaderText}
function buildModelCustomShader(spec) {
  const opts = {};
  const pick = (obj, map, raw) => {
    const name = map[String(raw).toLowerCase()];
    return name && obj?.[name] !== undefined ? obj[name] : undefined;
  };
  opts.lightingModel = pick(Cesium.LightingModel, { unlit: "UNLIT", pbr: "PBR" }, spec.lightingModel);
  opts.translucencyMode = pick(Cesium.CustomShaderTranslucencyMode, { opaque: "OPAQUE", translucent: "TRANSLUCENT" }, spec.translucencyMode);
  const UNIFORM_TYPES = { float: "FLOAT", vec2: "VEC2", vec3: "VEC3", vec4: "VEC4", int: "INT", ivec2: "INT_VEC2", ivec3: "INT_VEC3", ivec4: "INT_VEC4", bool: "BOOL", bvec2: "BOOL_VEC2", bvec3: "BOOL_VEC3", bvec4: "BOOL_VEC4", mat2: "MAT2", mat3: "MAT3", mat4: "MAT4" };
  if (spec.uniforms && typeof spec.uniforms === "object") {
    opts.uniforms = {};
    for (const [name, u] of Object.entries(spec.uniforms)) {
      if (u === null || u === undefined) continue;
      const def = (typeof u === "object" && !Array.isArray(u) && "value" in u) ? u : { value: u };
      const tname = String(def.type || "").toLowerCase();
      if (tname === "texture" || tname === "sampler" || tname === "sampler2d") {
        opts.uniforms[name] = new Cesium.TextureUniform(resolveProjectUrl(String(def.value)));
      } else {
        const entry = { value: def.value };
        const ut = UNIFORM_TYPES[tname];
        if (ut && Cesium.UniformType?.[ut] !== undefined) entry.type = Cesium.UniformType[ut];
        opts.uniforms[name] = entry;
      }
    }
  }
  if (spec.varyings && typeof spec.varyings === "object") {
    const VARYING_TYPES = { float: "FLOAT", vec2: "VEC2", vec3: "VEC3", vec4: "VEC4", mat2: "MAT2", mat3: "MAT3", mat4: "MAT4" };
    opts.varyings = {};
    for (const [name, t] of Object.entries(spec.varyings)) {
      const vt = VARYING_TYPES[String(t).toLowerCase()];
      if (vt && Cesium.VaryingType?.[vt] !== undefined) opts.varyings[name] = Cesium.VaryingType[vt];
    }
  }
  if (spec.vertexShaderText) opts.vertexShaderText = String(spec.vertexShaderText);
  if (spec.fragmentShaderText) opts.fragmentShaderText = String(spec.fragmentShaderText);
  return new Cesium.CustomShader(opts);
}

// heat=on: heatmap.js で点密度をキャンバス描画し、画像マテリアル矩形として地表クランプする。
// 緯度経度→キャンバスは行内の外接矩形への線形マップ(表示用の簡易ヒートマップ)
let heatmapLibPromise = null;
function loadHeatmapJs() {
  if (!heatmapLibPromise) {
    heatmapLibPromise = loadScriptOnce("https://cdn.jsdelivr.net/npm/heatmap.js@2.0.5/build/heatmap.min.js")
      .then(() => window.h337 || null)
      .catch(() => { heatmapLibPromise = null; return null; });
  }
  return heatmapLibPromise;
}

async function buildHeatmapDataSource(item, source) {
  const points = (source?.features || []).filter(f => f?.geometry?.type === "Point");
  if (!points.length) return new Cesium.CustomDataSource(item.title);
  const h337 = await loadHeatmapJs();
  if (!h337) throw new Error("heatmap.js の読み込みに失敗しました");
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const f of points) {
    const [lon, lat] = f.geometry.coordinates;
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  const padX = Math.max((east - west) * 0.05, 0.0005);
  const padY = Math.max((north - south) * 0.05, 0.0005);
  west -= padX; east += padX; south -= padY; north += padY;
  // QML heatmapRenderer の spec(radius/ramp/maximum_value/weight_expression)
  // があればそれを使う。radiusPx は画面 px 換算済みのため、画像キャンバス W を
  // 表示時の典型幅(~1000px)とみなして同じ px をそのまま当てる近似
  const hmSpec = item?.qmlStyle?.heatmap || null;
  const W = 1024;
  const H = Math.max(64, Math.round(W * (north - south) / Math.max(east - west, 1e-9)));
  const radiusPx = Math.max(hmSpec?.radiusPx || 24, 4);
  // 半径サイズのビンで局所密度を計算し value に割り当てる
  const bins = new Map();
  const mapped = points.map(f => {
    const [lon, lat] = f.geometry.coordinates;
    return { x: Math.round((lon - west) / (east - west) * W), y: Math.round((north - lat) / (north - south) * H) };
  });
  for (const p of mapped) {
    const key = `${Math.floor(p.x / radiusPx)}:${Math.floor(p.y / radiusPx)}`;
    bins.set(key, (bins.get(key) || 0) + 1);
  }
  const keyOf = p => `${Math.floor(p.x / radiusPx)}:${Math.floor(p.y / radiusPx)}`;
  // weight_expression があれば地物属性評価を優先(未指定時は局所密度)
  const data = mapped.map((p, i) => {
    let v = bins.get(keyOf(p)) || 1;
    if (hmSpec?.weightFn) {
      const w = Number(hmSpec.weightFn(points[i]?.properties || {}));
      if (Number.isFinite(w) && w > 0) v = w;
    }
    return { x: p.x, y: p.y, value: v };
  });
  const max = Math.max(hmSpec?.maxValue || 2, ...bins.values());
  // QML カラーランプ → h337 gradient {offset: "rgba(...)"}
  let gradient = null;
  if (hmSpec?.ramp?.length) {
    gradient = {};
    for (const s of hmSpec.ramp) {
      const [r, g, b, a] = s.color;
      gradient[String(s.offset)] = `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${Math.min(Math.max(a, 0), 1)})`;
    }
  }
  const div = document.createElement("div");
  div.style.cssText = `position:absolute;left:-9999px;top:0;width:${W}px;height:${H}px;`;
  document.body.append(div);
  const inst = h337.create({ container: div, radius: radiusPx, maxOpacity: 0.75, minOpacity: 0.05, blur: 0.85, ...(gradient ? { gradient } : {}) });
  inst.setData({ max, data });
  const canvas = div.querySelector("canvas");
  const material = new Cesium.ImageMaterialProperty({
    image: canvas,
    transparent: true,
    color: Cesium.Color.WHITE.withAlpha(effectiveLayerOpacity(item)),
  });
  const ds = new Cesium.CustomDataSource(item.title);
  ds._kascImageMaterial = material;
  ds.entities.add({
    rectangle: {
      coordinates: Cesium.Rectangle.fromDegrees(west, south, east, north),
      material,
      classificationType: Cesium.ClassificationType.BOTH,
    },
  });
  return ds;
}

// ---- 時系列レイヤー(time=) ----------------------------------------------
// ベクター行オプション time=<プロパティ名> で時系列化。地物ごとの有効区間を
// [time, time_end] / [time, time+time_span] / [time, ∞)(累積) で求め、
// entity.availability 設定に加えて entity.show を時刻フィルタする
// (地形ドレープの GroundPrimitive は availability を見ない経路があるため
// 手動フィルタで全経路を統一)。画面下部のタイムスライダーで scrub/再生する。
const timeLayers = new Map(); // layerId → { item, items, starts, ends, si, ei }
let timePrevMs = null;
let timePlaying = false;
// entity 描画経路(time= が有効な)ベクター行タイプ。⏱ ボタンの表示対象
const VECTOR_TIME_TYPES = new Set(["geojson", "layer", "geoparquet", "parquet", "flatgeobuf", "fgb", "gpkg", "geopackage", "kml", "kmz", "wfs", "shp", "shapefile", "csv", "tsv", "duckdb", "sql", "ogrsql"]);

function parseTimeValueMs(v) {
  if (v == null || v === "") return null;
  if (v instanceof Date) { const ms = v.getTime(); return Number.isFinite(ms) ? ms : null; }
  if (typeof v === "number" && Number.isFinite(v)) {
    if (v >= 1e12) return v;                                        // epoch ms
    if (v >= 1e9) return v * 1000;                                  // epoch s
    if (Number.isInteger(v) && v >= 1000 && v <= 9999) return Date.UTC(v, 0, 1); // 年のみ
    return null;
  }
  const ms = Date.parse(String(v).trim());
  return Number.isFinite(ms) ? ms : null;
}

// 保持時間: 秒数 / ISO8601 duration(PT1H,P1D 等) / 1d,2h,30m,45s,500ms 形式 → ms
function parseTimeSpanMs(raw) {
  const s = String(raw || "").trim();
  const num = Number(s);
  if (Number.isFinite(num) && num > 0) return num * 1000;
  const iso = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(s);
  if (iso) {
    const ms = (((+iso[1] || 0) * 24 + (+iso[2] || 0)) * 60 + (+iso[3] || 0)) * 60 * 1000 + (+iso[4] || 0) * 1000;
    return ms > 0 ? ms : null;
  }
  const u = /^(\d+(?:\.\d+)?)\s*(ms|d|h|m|s)$/i.exec(s);
  if (u) {
    const ms = +u[1] * { ms: 1, s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[u[2].toLowerCase()];
    return ms > 0 ? ms : null;
  }
  return null;
}

function timeProp(entity, name) {
  const p = entity.properties?.[name];
  const v = p && typeof p.getValue === "function" ? p.getValue() : p;
  return parseTimeValueMs(v);
}

function setTimeEntityShow(it, on) {
  if (it.entity._timeOn === on) return;
  it.entity._timeOn = on;
  try { it.entity.show = on; } catch (_) {}
}

function registerTimeLayer(item, ds) {
  const items = [];
  for (const e of ds.entities.values) {
    const start = timeProp(e, item.timeField);
    if (start == null) continue;
    let end = item.timeEndField ? timeProp(e, item.timeEndField) : null;
    if (end == null) end = item.timeSpan != null ? start + item.timeSpan : Infinity;
    if (end <= start) end = start + 1; // 0幅指定でも見えるよう最小区間を保証
    try {
      e.availability = new Cesium.TimeIntervalCollection([
        new Cesium.TimeInterval({
          start: Cesium.JulianDate.fromDate(new Date(start)),
          stop: Cesium.JulianDate.fromDate(new Date(end === Infinity ? Date.UTC(9999, 0, 1) : end)),
        }),
      ]);
    } catch (_) {}
    e._timeOn = true; // entity.show の既定は true。初期値を合わせて初回の非表示適用を有効化
    items.push({ entity: e, start, end });
  }
  if (!items.length) { timeLayers.delete(item.id); refreshTimeBar(); return; }
  const starts = items.slice().sort((a, b) => a.start - b.start);
  const ends = items.slice().sort((a, b) => a.end - b.end);
  timeLayers.set(item.id, { item, items, starts, ends, si: 0, ei: 0 });
  refreshTimeBar();
}

function timeRange() {
  let min = Infinity, max = -Infinity;
  for (const t of timeLayers.values()) for (const it of t.items) {
    if (it.start < min) min = it.start;
    const e = it.end === Infinity ? it.start : it.end;
    if (e > max) max = e;
    if (it.start > max) max = it.start;
  }
  return min <= max ? [min, max] : null;
}

// 時刻 nowMs での表示状態を地物へ反映する。
// 前進 tick では区間境界を跨いだ地物だけ O(k) で更新、ジャンプ/巻き戻しは全件再評価
function applyTimeAt(nowMs, jumped) {
  for (const track of timeLayers.values()) {
    if (jumped || timePrevMs == null || nowMs < timePrevMs) {
      let si = 0, ei = 0;
      for (const it of track.items) setTimeEntityShow(it, it.start <= nowMs && nowMs < it.end);
      while (si < track.starts.length && track.starts[si].start <= nowMs) si++;
      while (ei < track.ends.length && track.ends[ei].end <= nowMs) ei++;
      track.si = si; track.ei = ei;
    } else {
      while (track.si < track.starts.length && track.starts[track.si].start <= nowMs) {
        const it = track.starts[track.si++];
        setTimeEntityShow(it, nowMs < it.end);
      }
      while (track.ei < track.ends.length && track.ends[track.ei].end <= nowMs) {
        setTimeEntityShow(track.ends[track.ei++], false);
      }
    }
  }
}

function fmtTimeLabel(ms, range) {
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, "0");
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  // 全体スパンが2日超なら日付のみ、以内なら時刻まで出す
  return (range[1] - range[0] > 2 * 864e5) ? date : `${date} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function syncTimeBarUi() {
  const range = timeRange(); if (!range) return;
  const now = Cesium.JulianDate.toDate(viewer.clock.currentTime).getTime();
  const slider = document.getElementById("time-slider");
  if (slider) slider.value = Math.round((now - range[0]) / Math.max(1, range[1] - range[0]) * 1000);
  const label = document.getElementById("time-label");
  if (label) label.textContent = fmtTimeLabel(now, range);
}

function timeSpeed() { return Number(document.getElementById("time-speed")?.value) || 60; }

function setTimePlaying(on) {
  const range = timeRange();
  timePlaying = !!on && !!range;
  const btn = document.getElementById("time-play");
  if (btn) btn.textContent = timePlaying ? "⏸" : "▶";
  if (timePlaying) {
    // 再生中だけ常時描画へ切替(停止時は requestRenderMode を維持して無駄描画を防ぐ)
    viewer.scene.requestRenderMode = false;
    viewer.clock.shouldAnimate = true;
    viewer.clock.clockRange = Cesium.ClockRange.LOOP_STOP;
    viewer.clock.clockStep = Cesium.ClockStep.TICK_DEPENDENT;
    viewer.clock.multiplier = timeSpeed();
    const now = Cesium.JulianDate.toDate(viewer.clock.currentTime).getTime();
    if (now >= range[1]) viewer.clock.currentTime = viewer.clock.startTime.clone();
  } else {
    viewer.clock.shouldAnimate = false;
    viewer.scene.requestRenderMode = true;
    viewer.scene.requestRender();
  }
}

// 時系列レイヤーの有無に合わせてバーの表示/時計範囲を更新する
function refreshTimeBar() {
  const bar = document.getElementById("time-bar");
  if (!bar) return;
  const range = timeRange();
  if (!range) { setTimePlaying(false); bar.hidden = true; return; }
  viewer.clock.startTime = Cesium.JulianDate.fromDate(new Date(range[0]));
  viewer.clock.stopTime = Cesium.JulianDate.fromDate(new Date(range[1]));
  const now = Cesium.JulianDate.toDate(viewer.clock.currentTime).getTime();
  const ms = (now >= range[0] && now <= range[1]) ? now : range[0];
  viewer.clock.currentTime = Cesium.JulianDate.fromDate(new Date(ms));
  timePrevMs = null;
  applyTimeAt(ms, true);
  syncTimeBarUi();
  bar.hidden = false;
  viewer.scene.requestRender();
}

viewer.clock.onTick.addEventListener(() => {
  if (!timeLayers.size) return;
  const now = Cesium.JulianDate.toDate(viewer.clock.currentTime).getTime();
  applyTimeAt(now, false);
  timePrevMs = now;
  if (timePlaying) syncTimeBarUi();
});

{
  const slider = document.getElementById("time-slider");
  slider?.addEventListener("input", ev => {
    const range = timeRange(); if (!range) return;
    const ms = range[0] + (range[1] - range[0]) * (Number(ev.target.value) / 1000);
    viewer.clock.currentTime = Cesium.JulianDate.fromDate(new Date(ms));
    applyTimeAt(ms, true);
    timePrevMs = ms;
    syncTimeBarUi();
    viewer.scene.requestRender();
  });
  document.getElementById("time-play")?.addEventListener("click", () => setTimePlaying(!timePlaying));
  document.getElementById("time-speed")?.addEventListener("change", () => { viewer.clock.multiplier = timeSpeed(); });
}

// ---- ツールタブ「時系列」のレイヤー選択式設定 ------------------------------
// 行に time= を書かなくても、ツールパネルからレイヤーと時刻プロパティを選んで
// 時系列化できる。適用時は item.timeField 等を設定して .kasc 行へ書き戻し、
// 該当レイヤーを再読み込みする
let timeConfigItem = null;

function timeCapableLayers() {
  return getOrderedLayerItems().filter(item => VECTOR_TIME_TYPES.has(item.type));
}

// レイヤー選択セレクトを現在のレイヤー一覧で更新(時系列設定済みは⏱印)。
// renderLayerList 都度呼ばれるため、一覧が変わった時だけDOM再構築する
function refreshTimeConfigLayers() {
  const sel = document.getElementById("tool-time-layer");
  if (!sel) return;
  const items = timeCapableLayers();
  const sig = items.map(i => i.id + (i.timeField ? "*" : "")).join(",");
  const keep = sel.value;
  if (sel._sig !== sig) {
    sel._sig = sig;
    sel.innerHTML = "";
    for (const item of items) {
      const o = document.createElement("option");
      o.value = item.id;
      o.textContent = (item.timeField ? "⏱ " : "") + item.title;
      sel.append(o);
    }
    if (keep && [...sel.options].some(o => o.value === keep)) sel.value = keep;
    loadTimeConfigFields(layerState.get(sel.value) || null);
    return;
  }
  const selItem = layerState.get(sel.value) || null;
  // 初期表示時に未読み込みで候補が空だったレイヤーが後から読み込まれた場合も候補を入れ直す
  const startEmpty = !document.getElementById("time-config-start")?.options.length;
  const dataReady = !!(selItem?.geojsonSource?.features?.length
    || vectorDataSources.find(e => e.id === selItem?.id)?.ds?.entities?.values?.length);
  if (selItem && (timeConfigItem?.id !== sel.value || (startEmpty && dataReady))) {
    loadTimeConfigFields(selItem);
  }
}

// レイヤーのプロパティ名候補を集め、時刻値として解釈できるものを先頭に並べる
function layerTimeFieldCandidates(item) {
  const gj = getLayerGeoJson(item.id);
  const seen = new Map();
  for (const f of gj?.features?.slice(0, 300) || []) {
    for (const [k, v] of Object.entries(f?.properties || {})) {
      if (!seen.has(k)) seen.set(k, { key: k, timeLike: false });
      const s = seen.get(k);
      if (!s.timeLike && parseTimeValueMs(v) != null) s.timeLike = true;
    }
  }
  return [...seen.values()].sort((a, b) => (b.timeLike - a.timeLike) || a.key.localeCompare(b.key));
}

function fillTimeFieldSelect(sel, fields, current, allowNone) {
  sel.innerHTML = "";
  if (allowNone) {
    const o = document.createElement("option");
    o.value = ""; o.textContent = t("time.none");
    sel.append(o);
  }
  for (const f of fields) {
    const o = document.createElement("option");
    o.value = f.key;
    o.textContent = f.timeLike ? `${f.key} 🕒` : f.key;
    sel.append(o);
  }
  if (current && !fields.some(f => f.key === current)) {
    const o = document.createElement("option");
    o.value = current; o.textContent = current;
    sel.append(o);
  }
  if (current) sel.value = current;
}

// 選択レイヤーのプロパティ候補と現在の設定値をフィールドセレクトへ反映する
function loadTimeConfigFields(item) {
  timeConfigItem = item;
  const fields = item ? layerTimeFieldCandidates(item) : [];
  fillTimeFieldSelect(document.getElementById("time-config-start"), fields, item?.timeField, false);
  fillTimeFieldSelect(document.getElementById("time-config-end"), fields, item?.timeEndField, true);
  const span = document.getElementById("time-config-span");
  if (span) span.value = item?.timeSpan != null ? String(item.timeSpan / 1000) : "";
  const hint = document.getElementById("time-config-hint");
  if (hint) hint.textContent = !item || fields.length ? "" : t("time.noFields");
}

// time= / time_end= / time_span= を .kasc 行へ書き戻す(他フィールドは保持)。
// sql: 行の末尾オプション・duckdb: 系の kv オプションとも末尾追加で正しく解釈される
function syncTimeSourceLine(item) {
  if (!item.sourceLine) return;
  let line = rewriteKascLineOpt(item.sourceLine, "time", item.timeField || null);
  line = rewriteKascLineOpt(line, "timeend", null);
  line = rewriteKascLineOpt(line, "time_end", item.timeEndField || null);
  line = rewriteKascLineOpt(line, "timespan", null);
  line = rewriteKascLineOpt(line, "time_span", item.timeSpan != null && !item.timeEndField ? String(item.timeSpan / 1000) : null);
  if (line === item.sourceLine) return;
  const input = document.querySelector("#inspector-input");
  if (input) input.value = input.value.split(/\r?\n/).map(l => (l === item.sourceLine ? line : l)).join("\n");
  item.sourceLine = line;
}

async function applyTimeConfig() {
  const item = timeConfigItem;
  if (!item) return;
  const start = document.getElementById("time-config-start")?.value || "";
  if (!start) return;
  const end = document.getElementById("time-config-end")?.value || "";
  const spanMs = end ? null : parseTimeSpanMs(document.getElementById("time-config-span")?.value || "");
  item.timeField = start;
  item.timeEndField = end || undefined;
  item.timeSpan = spanMs;
  syncTimeSourceLine(item);
  try {
    if (vectorDecoders.has(item.type)) await reloadVectorLayer(item);
    else await refreshLayers();
  } catch (error) {
    console.warn(`${item.type.toUpperCase()} レイヤーの再読み込みに失敗しました:`, item.url || item.query || "", error);
  }
  renderLayerList();
}

async function clearTimeConfig() {
  const item = timeConfigItem;
  if (!item) return;
  item.timeField = undefined;
  item.timeEndField = undefined;
  item.timeSpan = undefined;
  syncTimeSourceLine(item);
  try {
    if (vectorDecoders.has(item.type)) await reloadVectorLayer(item);
    else await refreshLayers();
  } catch (error) {
    console.warn(`${item.type.toUpperCase()} レイヤーの再読み込みに失敗しました:`, item.url || item.query || "", error);
  }
  renderLayerList();
}

document.getElementById("time-config-apply")?.addEventListener("click", () => void applyTimeConfig());
document.getElementById("time-config-clear")?.addEventListener("click", () => void clearTimeConfig());
document.getElementById("tool-time-layer")?.addEventListener("change", ev => loadTimeConfigFields(layerState.get(ev.target.value) || null));

// declutter 初回再評価(700ms/2500ms)の共有タイマー。
// レイヤーごとに予約すると同一内容の全件衝突判定が 2N 回走るため、
// 予約のたびに張り替えて最後の1組だけを残す
let declutterRetryTimers = [];
function scheduleDeclutterRetries(qmlSources) {
  for (const tm of declutterRetryTimers) clearTimeout(tm);
  declutterRetryTimers = [700, 2500].map(ms => setTimeout(() => {
    try { declutterAllLabels(viewer.scene, qmlSources()); } catch (_) {}
  }, ms));
}

// drape: getVectorDrapeFlags() の戻り値(null または {dem, tiles3d})
async function buildStyledGeoJsonDataSource(source, drape, item = null) {
  const clamp = !!drape;
  let classification;
  let drapeHeightRef = null;
  if (drape) {
    if (drape.dem && drape.tiles3d) classification = Cesium.ClassificationType.BOTH;
    else if (drape.tiles3d) classification = Cesium.ClassificationType.CESIUM_3D_TILE;
    else if (drape.dem) classification = Cesium.ClassificationType.TERRAIN;
    // billboard/label/point は classificationType を持たず heightReference が
    // クランプスイッチになるため、ドレープ先に応じた参照をここで決めておく
    drapeHeightRef = drapeHeightReference(drape.dem, drape.tiles3d);
  }
  const ds = await Cesium.GeoJsonDataSource.load(source, { clampToGround: clamp, ...vectorDefaultStyleLoadOptions() });
  // 並走する再構築(refreshLayers / reloadVectorLayer / live 再取得)で
  // 同レイヤの ds が二重登録されないよう、掃除用にレイヤIDをタグ付けする
  if (item?.id) ds._kasugaiLayerId = item.id;
  ds._kascClampRef = drapeHeightRef;
  // GeoJsonDataSource は polygon/polyline に arcType=RHUMB を設定するが、
  // 極域(南極)・日付変更線跨ぎ・重複点を含むデータで rhumb 細分化が暴走し
  // レンダリング全体が停止する既知バグがある(Cesium #7550/#7864/#8599)。
  // GEODESIC に戻して回避する
  const geodesic = new Cesium.ConstantProperty(Cesium.ArcType.GEODESIC);
  const polygonDflt = vectorDefaultStyles.polygon;
  // ポリゴン輪郭は既定で描かない(3D での見た目が悪いため)が、
  // default_style: polygon の輪郭キーがあればユーザー指定として有効化する
  // style= の QML があるレイヤーは輪郭も QML が管理するため既定値は適用しない
  const polygonOutlineDefault = !item?.qmlStyle && !!(polygonDflt && (polygonDflt.stroke || Number.isFinite(polygonDflt.strokeWidth) || Number.isFinite(polygonDflt.strokeOpacity)));
  const styleTime = Cesium.JulianDate.now();
  for (const entity of ds.entities.values) {
    if (entity.polygon) {
      entity.polygon.outline = new Cesium.ConstantProperty(false);
      entity.polygon.arcType = geodesic;
      // extrude=/z= : QGIS 3Dベクターレンダラの立ち上げ → 押出し体積(#60)。
      // 高さを持つポリゴンは地表クランプと両立しないため classificationType は付けない
      if (item?.extrude > 0) {
        const z = Number.isFinite(item.z) ? item.z : 0;
        entity.polygon.height = new Cesium.ConstantProperty(z);
        entity.polygon.extrudedHeight = new Cesium.ConstantProperty(z + item.extrude);
      } else if (Number((entity.properties?.getValue?.(styleTime) || {}).__kasc_extrude) > 0) {
        // JSON-FG Prism: 地物単位の鉛直範囲(__kasc_z=下端, __kasc_extrude=高さ)
        const pv = entity.properties.getValue(styleTime);
        const pz = Number(pv.__kasc_z) || 0;
        entity.polygon.height = new Cesium.ConstantProperty(pz);
        entity.polygon.extrudedHeight = new Cesium.ConstantProperty(pz + Number(pv.__kasc_extrude));
      }
      if (polygonOutlineDefault) applyDefaultPolygonOutline(entity, polygonDflt, clamp, styleTime);
    }
    if (entity.polyline) {
      entity.polyline.arcType = geodesic;
    }
    // togeojson(KML) icon-* → billboard を icon URL 画像へ差し替える。
    // icon-color(aabbggrr→css済)は tint、icon-opacity は alpha へ乗算、
    // heading は billboard.rotation(反時計回り)へ符号反転して写す
    if (entity.billboard && !item?.qmlStyle) {
      const tg = togeojsonIconSpec(entity.properties?.getValue?.(styleTime) || {});
      if (tg) {
        entity.billboard.image = new Cesium.ConstantProperty(tg.url);
        entity.billboard.scale = new Cesium.ConstantProperty(tg.scale);
        entity.billboard.rotation = new Cesium.ConstantProperty(-tg.heading * Math.PI / 180);
        if (tg.color || tg.opacity < 1) {
          const c = tg.color ? Cesium.Color.fromCssColorString(tg.color) : Cesium.Color.WHITE.clone();
          entity.billboard.color = new Cesium.ConstantProperty(c.withAlpha(c.alpha * tg.opacity));
        }
      }
    }
  }
  // style= の QML スタイルがあれば entity 単位で適用する(失敗しても通常描画は維持)
  if (item?.qmlStyle) {
    item._qmlClamp = clamp;
    item._qmlClampRef = drapeHeightRef;
    try {
      applyQmlStyleToDataSource(ds, item.qmlStyle, { clamp, clampRef: drapeHeightRef, hiddenSymbols: item.legendHidden, opacity: effectiveLayerOpacity(item) });
      {
        const qmlSources = () => {
          const seen = new Set();
          const out = [];
          for (const d of [...vectorDataSources.map(e => e.ds), ...layerRuntimeTargets.values()]) {
            if (d && !seen.has(d)) { seen.add(d); out.push(d); }
          }
          return out;
        };
        // MapUnit/MetersInMapUnits の距離連動スケーリング(_qmlMapUnits 保持地物のみ)
        installMapUnitScaler(viewer.scene, qmlSources);
        // QGIS の「重なったラベルを隠す」相当の衝突回避。カメラ停止時に再計算する
        if (ds._qmlLabels?.length) {
          installLabelDeclutter(viewer.scene, qmlSources);
          // 初回描画の投影行列が有効になる頃を狙った遅延再評価。
          // declutter は全データソースを横断処理するため、レイヤーごとではなく
          // 共有タイマーへ張り替える(直前の予約は破棄され最後の1発だけ残る)。
          // これがないと QML ラベル付きレイヤー N 件の読み込みで
          // 同一内容の全件衝突判定が 2N 回走る
          scheduleDeclutterRetries(qmlSources);
        }
      }
    }
    catch (error) { console.warn(`QML スタイルの適用に失敗しました: ${item.styleUrl || ""}`, error); }
  } else {
    // opacity=0-1 : QML を持たないベクターレイヤーのレイヤー透過度(#58)。
    // 既定スタイル色へアルファ乗算して反映する（QML 適用レイヤーは
    // applyQmlStyleToDataSource の opacity 引数が担う）
    applyLayerOpacityToEntities(ds, effectiveLayerOpacity(item));
  }
  // cluster=on または QML pointCluster/pointDisplacement。点を含む層のみ。
  // pointDisplacement は QML spec を優先してリング配置移植版へ、
  // pointCluster / cluster=on は EntityCluster + centerSymbol バッジへ
  if ((item?.cluster || item?.qmlStyle?.cluster) && geoJsonHasPoints(source)) {
    const cs = item?.qmlStyle?.cluster;
    if (cs?.kind === "displacement") {
      applyPointDisplacement(ds, cs, item?.qmlStyle?.badgeCanvas || null);
      installDisplacementRescaler(viewer?.scene);
    } else {
      enableLayerClustering(ds, cs?.distancePx, item?.qmlStyle?.badgeCanvas || null);
    }
  }
  // time=<プロパティ>: 時系列レイヤー登録(タイムスライダー連動)
  if (item?.timeField) registerTimeLayer(item, ds);
  // scaledist=/splitdir=/strot= 等のグラフィックスオプション(QML 適用後に上書き)
  applyEntityGraphicsOpts(item, ds);
  // ドレープは全スタイル(QML・装飾 aux・クラスタ・グラフィックスオプション)が
  // 完成した最後に1パスで適用する。途中段階で個別にクランプ指定すると
  // 適用漏れと重複代入が混在するため、ここで全 entity(本体+aux)へ統一的に張る。
  // scene へ add する前の適用のためジオメトリの再構築は発生しない
  applyVectorLayerDrape(ds, clamp, classification, drapeHeightRef, item);
  return ds;
}

// ベクターレイヤーのドレープ最終パス。
// - polygon: classificationType(地形/3D Tiles へのドレープ)。ただし高さを持つ
//   ポリゴン(extrude=・JSON-FG Prism・inverted マスク等 height 設定済み)は
//   クランプと両立しないため対象外
// - polyline: clampToGround + classificationType
// - billboard/label/point: heightReference(これらは classificationType を
//   持たないため heightReference がクランプのスイッチ)
function applyVectorLayerDrape(ds, clamp, classification, heightRef, item) {
  if (!clamp && heightRef == null) return;
  const styleTime = Cesium.JulianDate.now();
  for (const entity of ds.entities.values) {
    if (clamp) {
      if (entity.polyline) {
        entity.polyline.clampToGround = new Cesium.ConstantProperty(true);
        entity.polyline.classificationType = new Cesium.ConstantProperty(classification);
      }
      if (entity.polygon) {
        // height/extrudedHeight を持つポリゴンはクランプ不可(extrude 指定や
        // invertedPolygonRenderer の穴あきマスクは高さ指定の通常プリミティブ)
        const pg = entity.polygon;
        const hasHeight = pg.height != null || pg.extrudedHeight != null
          || Number((entity.properties?.getValue?.(styleTime) || {}).__kasc_extrude) > 0
          || item?.extrude > 0;
        if (!hasHeight) {
          pg.classificationType = new Cesium.ConstantProperty(classification);
        }
      }
    }
    if (heightRef != null) {
      if (entity.billboard) entity.billboard.heightReference = new Cesium.ConstantProperty(heightRef);
      if (entity.label) entity.label.heightReference = new Cesium.ConstantProperty(heightRef);
      if (entity.point) entity.point.heightReference = new Cesium.ConstantProperty(heightRef);
    }
  }
}

// opacity=0-1 : 非QML ベクター/オーバーレイレイヤーの実効透過度(#58)。
// 地物の塗り・輪郭・線・点・ピン・ラベル色へアルファを乗算する。
// 初回適用時の元アルファを ds._kascOpacityBases に保持するため、
// 透過度スライダの往復でも元の色へ戻る(累乗で劣化しない)。
// 画像オーバーレイ系(ds._kascImageMaterial)はマテリアル色を直接差し替える
function applyLayerOpacityToEntities(ds, opacity) {
  if (!ds) return;
  if (ds._kascImageMaterial) {
    ds._kascImageMaterial.color = new Cesium.ConstantProperty(Cesium.Color.WHITE.withAlpha(opacity));
    return;
  }
  if (!(opacity < 1) && !ds._kascOpacityBases) return;
  const now = Cesium.JulianDate.now();
  const bases = ds._kascOpacityBases || (ds._kascOpacityBases = new Map());
  const fade = prop => {
    if (typeof prop?.getValue !== "function" || typeof prop?.setValue !== "function") return;
    const v = prop.getValue(now);
    if (!(v instanceof Cesium.Color)) return;
    if (!bases.has(prop)) bases.set(prop, v.alpha);
    prop.setValue(v.withAlpha(bases.get(prop) * opacity));
  };
  for (const e of ds.entities.values) {
    if (e.polygon) { fade(e.polygon.material?.color); fade(e.polygon.outlineColor); }
    if (e.polyline) { fade(e.polyline.material?.color); fade(e.polyline.material?.depthFailMaterial?.color); }
    if (e.point) fade(e.point.color);
    if (e.billboard) fade(e.billboard.color);
    if (e.label) { fade(e.label.fillColor); fade(e.label.outlineColor); }
  }
}

// 表示>一般タブ「レイヤー透過度」係数をベクター・オーバーレイ・GeoJsonPrimitive
// レイヤーへ再適用する(ImageryLayer はスライダ側で alpha を直接更新する)
function applyLayerOpacityFactorToVectors() {
  for (const entry of vectorDataSources) {
    const item = layerState.get(entry.id);
    const eff = item ? effectiveLayerOpacity(item) : layerOpacityFactor;
    // スライダドラッグ中の連続 input で同じ値への再適用(全地物再スタイル)を避ける
    if (entry.ds._kascAppliedOpacity === eff) continue;
    entry.ds._kascAppliedOpacity = eff;
    try {
      if (item?.qmlStyle) {
        // relayoutLabels=false: 透過度だけの再適用では declutter 再評価しない。
        // 再配置は投影行列のタイミング差で表示判定が揺れ、スライダ操作のたびに
        // ラベルが一時的に減って見える原因になる(表示状態は carry で引き継がれる)
        applyQmlStyleToDataSource(entry.ds, item.qmlStyle, {
          clamp: !!item._qmlClamp, clampRef: item._qmlClampRef, hiddenSymbols: item.legendHidden,
          opacity: eff, relayoutLabels: false });
      } else {
        applyLayerOpacityToEntities(entry.ds, eff);
      }
    } catch (error) { console.warn("レイヤー透過度の再適用に失敗しました:", error); }
  }
  for (const [id, target] of layerRuntimeTargets) {
    if (!(Cesium.GeoJsonPrimitive && target instanceof Cesium.GeoJsonPrimitive)) continue;
    const item = layerState.get(id);
    if (!item) continue;
    const eff = effectiveLayerOpacity(item);
    if (target._kascAppliedOpacity === eff) continue;
    target._kascAppliedOpacity = eff;
    try { applyPrimitiveVectorStyle(target, item); }
    catch (error) { console.warn("レイヤー透過度の再適用に失敗しました:", error); }
  }
}

// クエリ系レイヤー(duckdb:/sql:)の描画物を条件変更後に差し替えて再読み込みする
// render=primitive のレイヤーは vectorDataSources に載らないため scene.primitives 側を差し替える
// レイヤIDでタグ付けされた ds のうち keep 以外を viewer から除去する。
// refreshLayers の走行中に reloadVectorLayer(または逆)が同レイヤの ds を
// 追加すると、古い参照経由の除去が no-op になって二重描画になるため、
// ds 追加直後に必ず呼んで孤児を掃除する(最後に終わった再構築が勝つ)
function removeOtherLayerDataSources(item, keep) {
  if (!item?.id) return;
  for (let i = viewer.dataSources.length - 1; i >= 0; i--) {
    const other = viewer.dataSources.get(i);
    if (other !== keep && other._kasugaiLayerId === item.id) {
      try { viewer.dataSources.remove(other, false); } catch (error) { /* ignore */ }
    }
  }
}

async function reloadVectorLayer(item) {
  const decoder = vectorDecoders.get(item.type);
  if (!decoder) return;
  const entry = vectorDataSources.find(e => e.id === item.id);
  const oldTarget = layerRuntimeTargets.get(item.id);
  const oldPrimitive = Cesium.GeoJsonPrimitive && oldTarget instanceof Cesium.GeoJsonPrimitive ? oldTarget : null;
  if (!entry && !oldPrimitive) return;
  if (isViewportQueryLayer(item)) updateViewportFilter(item);
  if (item.styleUrl || await probeQmlSidecar(item)) await ensureQmlStyle(item);
  const geojson = await decoder.load(item);
  const vectorDrape = getVectorDrapeFlags();
  const hadLimited = !!item.entityLimited;
  if (item.renderPrimitive && Cesium.GeoJsonPrimitive) {
    if (oldPrimitive) {
      viewer.scene.primitives.remove(oldPrimitive);
      const index = activePrimitives.indexOf(oldPrimitive);
      if (index >= 0) activePrimitives.splice(index, 1);
      // 旧 primitive の装飾補助 ds を除去(addGeoJsonPrimitiveLayer→registerPrimitiveLayer で再生成される)
      if (oldPrimitive._decorDs) {
        try { viewer.dataSources.remove(oldPrimitive._decorDs, false); } catch (_) {}
        const di = primitiveDecorSources.indexOf(oldPrimitive._decorDs);
        if (di >= 0) primitiveDecorSources.splice(di, 1);
        oldPrimitive._decorDs = null;
      }
    }
    // primitive 経路は件数上限の対象外。entity 経路から戻った場合のバッジを消す
    item.entityLimited = null;
    if (hadLimited) renderLayerList();
    await addGeoJsonPrimitiveLayer(item, geojson);
    requestRender();
    return;
  }
  const limited = limitGeoJsonFeatures(geojson, getVectorEntityLimit(), item);
  const ds = await buildStyledGeoJsonDataSource(limited.source, vectorDrape, item);
  try { ds.show = item.visible; } catch (e) {}
  if (hadLimited || item.entityLimited) renderLayerList();
  viewer.dataSources.remove(entry.ds, false);
  await viewer.dataSources.add(ds);
  removeOtherLayerDataSources(item, ds);
  // 並走した refreshLayers が vectorDataSources を再構築している場合があるため
  // エントリを取り直す(見つからなければ push して孤児参照を防ぐ)
  const latestEntry = vectorDataSources.find(e => e.id === item.id);
  if (latestEntry) latestEntry.ds = ds;
  else vectorDataSources.push({ ds, id: item.id, title: item.title });
  layerRuntimeTargets.set(item.id, ds);
  // entity 描画でもフルソースを保持する(件数上限の切り捨て分も検索・属性の対象にするため)
  item.geojsonSource = geojson;
  requestRender();
}

// ベクターレイヤーの URL が bridge-hub(127.0.0.1:8511)の /vector を指して失敗した場合の
// 原因診断は shared/hub-diag.js の diagnoseHubLayerError（全エンジン共通）

// 初回ロードに失敗したベクターレイヤーを単独でロードする(bbox=auto リトライ用)。
// DataSource 未登録のため reloadVectorLayer は使えず、refreshLayers の
// entity/primitive 分岐と同じ構造を1レイヤー分だけ実行する
async function reloadFailedVectorLayer(item) {
  const decoder = vectorDecoders.get(item.type);
  if (!decoder) throw new Error("decoder がありません");
  if (isViewportQueryLayer(item)) updateViewportFilter(item);
  if (item.styleUrl || await probeQmlSidecar(item)) await ensureQmlStyle(item);
  const source = await decoder.load(item);
  if (item.renderPrimitive && Cesium.GeoJsonPrimitive) {
    await addGeoJsonPrimitiveLayer(item, source);
    return;
  }
  item.geojsonSource = source;
  const limited = limitGeoJsonFeatures(source, getVectorEntityLimit(), item);
  const ds = await buildStyledGeoJsonDataSource(limited.source, getVectorDrapeFlags(), item);
  try { ds.show = item.visible; } catch (e) {}
  await viewer.dataSources.add(ds);
  removeOtherLayerDataSources(item, ds);
  vectorDataSources.push({ ds, id: item.id, title: item.title });
  layerRuntimeTargets.set(item.id, ds);
}

// カメラ停止後に表示範囲連動レイヤーを再クエリする(camera.moveEnd / camera.changed から
// デバウンスして呼ばれる)。非クエリ系で件数上限を超えたレイヤー(viewportSliced)は
// メモリ上のフルソースから表示範囲内の地物を選び直して再描画する(再ダウンロード・再デコードは無し)
// 起動直後(初期カメラ未確定)は viewport クエリレイヤーの初回ロードを保留する。
// 既定/中途の表示範囲で全件に近いクエリを投げてもカメラ到着後の再クエリで
// 全て捨てられるため純粋な無駄になる。起動完了時点で false にする
let initialCameraSettling = true;
// live follow が QGIS キャンバス位置を初めてカメラへ適用したか。
// 起動直後の viewport クエリ保留を追従位置の到着まで維持する判定に使う
let liveFollowCameraApplied = false;
// viewport-deferred の初回ロード結果を、起動時 refreshLayers の進捗 session へ
// 1回だけ反映する。session は item 単位に保持され、重複完了・再描画後の古い
// 完了通知では進捗が進まないように参照を消してから計上する
function settleViewportProgress(item) {
  const session = item?._vpProgressSession;
  if (!session) return;
  item._vpProgressSession = null;
  session.done(item);
}
let viewportQueryRefreshRunning = false;
let viewportQueryRefreshQueued = false;
async function refreshViewportLayers() {
  // 実行中に届いたカメラ停止イベントを失わせないよう、最新の表示範囲でもう一度だけ処理する
  if (viewportQueryRefreshRunning) { viewportQueryRefreshQueued = true; return; }
  viewportQueryRefreshRunning = true;
  try {
    do {
      viewportQueryRefreshQueued = false;
      const targets = layers.filter(item => item.visible && (isViewportQueryLayer(item) || item.liveSource));
      const sliced = layers.filter(item => item.visible && item.viewportSliced && item.geojsonSource && vectorDataSources.some(e => e.id === item.id));
      for (const item of targets) {
        try {
          if (item.liveSource) await reloadLiveLayer(item);
          else {
            // 初期カメラ未確定の間は保留レイヤーをロードしない。
            // 中途の表示範囲でクエリしてもカメラ到着後に全て捨てられるため
            if (item._vpDeferred && initialCameraSettling) continue;
            updateViewportFilter(item);
            // 前回クエリと同じ表示範囲・同じレイヤー状態なら結果は同一のため
            // 再クエリも再構築もスキップする。moveEnd/changed の二重起動や
            // ピッチ矯正 setView の追発火・微小なカメラ移動のたびに
            // ラベルレイヤーが全再構築(テキストの描き直し)されるのを防ぐ。
            // クエリ成否に関わらず走る explicit reload(where/time 変更等)は
            // キーに状態が含まれるため自然に再実行される
            const vpKey = viewportQueryKey(item);
            if (item._vpKey === vpKey && !item._vpDeferred) continue;
            if (item._vpDeferred) {
              // 起動時に保留した初回ロード: DataSource 未登録のため
              // reloadVectorLayer は使えず、登録込みの reloadFailedVectorLayer で行う
              await reloadFailedVectorLayer(item);
              item._vpDeferred = false;
              item._vpKey = vpKey;
              item._loaded = true;
              item._loadStatus = "";
              item._loadError = "";
              syncLayerStatusDom(item);
              settleViewportProgress(item);
              buildVectorSearchIndex();
              updateVectorSearchUI();
            } else {
              await reloadVectorLayer(item);
              item._vpKey = vpKey;
            }
          }
        } catch (error) {
          console.warn(`${item.type.toUpperCase()} レイヤーの再読み込みに失敗しました:`, item.url || item.query || "", error);
          if (item._vpDeferred) {
            // 起動時の保留ロード失敗も進捗へ計上し、行には loading のまま
            // 残さず失敗を表示する。後段の failedViewport リトライが回復を試みる
            item._loadStatus = "failed";
            item._loadError = String(error?.message || error || "");
            syncLayerStatusDom(item);
            settleViewportProgress(item);
          }
        }
      }
      // bbox=auto / :bbox の初回読込に失敗したレイヤーは、縮小した表示範囲で
      // 自動リトライする(geo_suite _ddbFailedAdds 相当。失敗 spec は行の
      // _loadStatus=failed が担うため別管理は不要)
      const failedViewport = layers.filter(item =>
        item.visible && item._loadStatus === "failed" && isViewportQueryLayer(item));
      for (const item of failedViewport) {
        item._loadStatus = "loading";
        syncLayerStatusDom(item);
        try {
          await reloadFailedVectorLayer(item);
          if (item._vpDeferred) {
            item._vpDeferred = false;
            item._vpKey = viewportQueryKey(item);
          }
          item._loaded = true;
          item._loadStatus = "";
          item._loadError = "";
          syncLayerStatusDom(item);
          buildVectorSearchIndex();
          updateVectorSearchUI();
        } catch (error) {
          console.warn(`${item.type.toUpperCase()} レイヤーのリトライに失敗しました:`, item.url || item.query || "", error);
          item._loadStatus = "failed";
          item._loadError = String(error?.message || error || "");
          syncLayerStatusDom(item);
        }
      }
      if (targets.length) {
        buildVectorSearchIndex();
        updateVectorSearchUI();
      }
      if (sliced.length) {
        // 再スライス対象以外の entity 描画分を差し引いた残りを、描画順に配分する。
        // プラグインの entities レイヤーは refreshLayersImpl と同じくバジェット対象外
        let remaining = getVectorEntityLimit();
        const slicedIds = new Set(sliced.map(i => i.id));
        if (Number.isFinite(remaining)) {
          for (const entry of vectorDataSources) {
            if (!slicedIds.has(entry.id) && !entry.plugin) remaining -= entry.ds.entities.values.length;
          }
          remaining = Math.max(remaining, 0);
        }
        for (const item of sliced) {
          try {
            remaining -= await resliceViewportLayer(item, remaining);
          } catch (error) {
            console.warn(`${item.type.toUpperCase()} レイヤーの再スライスに失敗しました:`, item.url || item.query || "", error);
          }
        }
        // バッジは「表示範囲内の件数/描画件数」で出す(範囲内が収まれば消える)
        const limitedNow = layers.some(i => i.entityLimited);
        if (limitedNow || entityLimitBadgeVisible) renderLayerList();
        entityLimitBadgeVisible = limitedNow;
      }
    } while (viewportQueryRefreshQueued);
  } finally {
    viewportQueryRefreshRunning = false;
  }
}

// 非クエリ系の切り捨てレイヤーを現在の表示範囲で再スライスして差し替える。
// 新しい DataSource を先に追加してから旧 DataSource を除去し、空白を最小化する
async function resliceViewportLayer(item, remaining) {
  const entry = vectorDataSources.find(e => e.id === item.id);
  if (!entry || !item.geojsonSource) return 0;
  const viewSource = sliceSourceToView(item, item.geojsonSource);
  // 描画対象(件数・中身)が前回と同一なら再構築しない。
  // moveEnd→ピッチ矯正 setView による追発火・moveEnd/changed の二重起動・微小な移動で
  // ビュー矩形が僅かに変わっても選ばれる地物が同じなら entity 再構築は無駄になるため
  const shown = Math.max(0, Math.min(viewSource.features.length, remaining));
  const prev = item._slicedFeatures;
  if (prev && prev.length === shown && viewSource.features.slice(0, shown).every((f, i) => f === prev[i])) {
    return prev.length;
  }
  const limited = limitGeoJsonFeatures(viewSource, remaining, item);
  const ds = await buildStyledGeoJsonDataSource(limited.source, getVectorDrapeFlags(), item);
  try { ds.show = item.visible; } catch (e) {}
  await viewer.dataSources.add(ds);
  viewer.dataSources.remove(entry.ds, false);
  removeOtherLayerDataSources(item, ds);
  const resliceEntry = vectorDataSources.find(e => e.id === item.id);
  if (resliceEntry) resliceEntry.ds = ds;
  else vectorDataSources.push({ ds, id: item.id, title: item.title });
  layerRuntimeTargets.set(item.id, ds);
  // バッジはフルソース基準(範囲外で0件でも「0/N」でデータ残存を示す)
  item.entityLimited = limited.used < item.geojsonSource.features.length
    ? { shown: limited.used, total: item.geojsonSource.features.length }
    : null;
  item._slicedFeatures = limited.source.features;
  item._slicedUsed = limited.used;
  requestRender();
  return limited.used;
}

// レイヤーの条件を対話的に変更する。duckdb: 等は WHERE 式、sql:/ogrsql: はクエリ
// 全文を編集。⏷ボタンからは SQL ダイアログ(uiHooks.openSqlDialog)を開き、
// 「レイヤフィルタ」ボタンでの適用が本関数(applyLayerQueryFilter)へ繋がる。
// 変更は .kasc 行(sourceLine)にも反映して inspector テキストとの整合を保つ
function editLayerQueryFilter(item) {
  if (!item) return;
  if (uiHooks.openSqlDialog) uiHooks.openSqlDialog(item.id);
}

// フィルター適用本体。⏷ボタン(=SQL ダイアログ)と AI ツール(setLayerFilter)の
// 共通経路。クエリ系は SQL 側で絞り込み、非クエリ系(geojson: 等)は
// where= をクライアント評価(where-eval)して描画に適用する
async function applyLayerQueryFilter(item, value) {
  const isSql = item.type === "sql" || item.type === "ogrsql";
  if (isSql) {
    if (!value) return false;
    item.query = value;
  } else {
    item.where = value || undefined;
  }
  syncLayerSourceLine(item);
  try {
    // デコーダ系は再クエリで差し替え。geojson:/layer: 等のデコーダ無し型は
    // refreshLayers で再描画する(applyClientWhere が where= を再評価)
    if (vectorDecoders.has(item.type)) await reloadVectorLayer(item);
    else await refreshLayers();
    // 属性一覧のオンデマンド読み込みキャッシュに旧フィルタの行が残るのを防ぐ
    vectorAttrLoadCache.delete(item.id);
    buildVectorSearchIndex();
    updateVectorSearchUI();
    // 条件変更で一覧内容が変わるため、クエリ系も含めて属性一覧の行を再取得する
    uiHooks.refreshVectorAttrWidget?.(true);
    // QGIS ライブ連携: フィルタ変更をプロジェクトへ書き戻す
    liveWritebackEntries(getOrderedLayerItems());
    return true;
  } catch (error) {
    console.warn(`${item.type.toUpperCase()} レイヤーの再読み込みに失敗しました:`, item.url || item.query || "", error);
    return false;
  }
}

// フィルター変更を .kasc 行へ反映する。sourceTitle/元の on-off 指定(sourceVisible)を維持する
function syncLayerSourceLine(item) {
  let line = null;
  if (item.type === "duckdb") {
    const parts = [item.sourceTitle, item.url || "", item.attribution || ""];
    if (item.sourceVisible === false) parts.push("off");
    if (item.limit) parts.push(`limit=${item.limit}`);
    if (item.geom) parts.push(`geom=${item.geom}`);
    if (item.lon) parts.push(`lon=${item.lon}`);
    if (item.lat) parts.push(`lat=${item.lat}`);
    if (item.format) parts.push(`format=${item.format}`);
    if (item.columns?.length) parts.push(`columns=${item.columns.join(",")}`);
    if (item.covering?.length) parts.push(`covering=${item.covering.join(",")}`);
    if (item.gpkgTable) parts.push(`table=${item.gpkgTable}`);
    if (item.bboxAuto) parts.push("bbox=auto");
    else if (item.bboxAuto === false) parts.push("bbox=off");
    if (item.renderSpecified) parts.push(item.renderPrimitive ? "render=primitive" : "render=entity");
    if (item.proxy) parts.push("proxy=on");
    if (item.styleUrl) parts.push(`style=${item.styleUrl}`);
    if (item.timeField) parts.push(`time=${item.timeField}`);
    if (item.timeEndField) parts.push(`time_end=${item.timeEndField}`);
    if (item.timeSpan != null) parts.push(`time_span=${item.timeSpan / 1000}`);
    // where= は行の最終オプション(値は行末まで。`||` 連結等の | を含んでよい)
    if (item.where) parts.push(`where=${item.where}`);
    line = `duckdb: ${parts.join(" | ")}`;
  } else if (item.type === "gpkg" || item.type === "geopackage") {
    const parts = [item.sourceTitle, item.url || "", item.attribution || ""];
    if (item.sourceVisible === false) parts.push("off");
    if (item.limit) parts.push(`limit=${item.limit}`);
    if (item.columns?.length) parts.push(`columns=${item.columns.join(",")}`);
    if (item.gpkgTable) parts.push(`table=${item.gpkgTable}`);
    if (item.bboxAuto) parts.push("bbox=auto");
    else if (item.bboxAuto === false) parts.push("bbox=off");
    if (item.renderSpecified) parts.push(item.renderPrimitive ? "render=primitive" : "render=entity");
    if (item.proxy === false) parts.push("proxy=off");
    if (item.styleUrl) parts.push(`style=${item.styleUrl}`);
    if (item.timeField) parts.push(`time=${item.timeField}`);
    if (item.timeEndField) parts.push(`time_end=${item.timeEndField}`);
    if (item.timeSpan != null) parts.push(`time_span=${item.timeSpan / 1000}`);
    // where= は行の最終オプション(値は行末まで。`||` 連結等の | を含んでよい)
    if (item.where) parts.push(`where=${item.where}`);
    line = `${item.type}: ${parts.join(" | ")}`;
  } else if (item.type === "sql" || item.type === "ogrsql") {
    line = `${item.type}: ${item.sourceTitle} | ${item.query}${item.renderSpecified ? (item.renderPrimitive ? " | render=primitive" : " | render=entity") : ""}${item.sourceVisible === false ? " | off" : ""}${item.attribution ? ` | attr=${item.attribution}` : ""}${item.styleUrl ? ` | style=${item.styleUrl}` : ""}${item.timeField ? ` | time=${item.timeField}` : ""}${item.timeEndField ? ` | time_end=${item.timeEndField}` : ""}${item.timeSpan != null ? ` | time_span=${item.timeSpan / 1000}` : ""}`;
  } else if (item.type === "geojson" || item.type === "layer" || item.type === "entities" || vectorDecoders.has(item.type)) {
    // 全件読み込み系ベクターの where=(クライアント評価フィルタ)を行へ反映する。
    // duckdb:/gpkg:/sql: は上の専用分岐で再構築済み。それ以外は where= フィールド
    // の差し替えのみ行い、行の他フィールドはそのまま維持する
    line = rewriteKascLineOpt(item.sourceLine, "where", item.where);
  }
  if (!line || line === item.sourceLine) return;
  const input = document.querySelector("#inspector-input");
  if (input && item.sourceLine) {
    input.value = input.value.split(/\r?\n/).map(l => (l === item.sourceLine ? line : l)).join("\n");
  }
  item.sourceLine = line;
}

// info: → 外部HTMLを情報タブへ埋め込み（全エンジン共通のローダ。
// 共有パーサと同じく `info: タイトル | URL` は URL 部のみ使い、
// `<` 始まりはインラインHTMLとして URL 解決せずそのまま渡す）
function loadInfoContent(value) {
  const parts = String(value || "").split("|").map(p => p.trim());
  const body = parts.slice(1).join("|") || parts[0];
  const url = body.startsWith("<") ? body : resolveProjectUrl(body);
  void loadKascInfoContent(document.querySelector("#info-content"), url, null, {
    errorText: error => t("info.loadFailed", { error }),
  });
}

// Geocoding/Places/Street View などの Web サービス API 用キー。
// googleMapsWsApiKey（別キー）があればそちらを優先し、無ければ Maps API キーにフォールバックする
// （Web サービス API は HTTP リファラー制限付きキーを拒否するため分離できるようにした）
function getMapsWsKey() {
  try {
    return localStorage.getItem("googleMapsWsApiKey") || localStorage.getItem("googleMapsApiKey") || "";
  } catch (e) { return ""; }
}

// Google Geocoding API。{title,address,latitude,longitude}[] を返す
async function googleGeocodeSearch(query, key) {
  const response = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${encodeURIComponent(key)}&language=${encodeURIComponent(getLanguage())}`, { mode: "cors" });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error_message || t("search.failedStatus", { status: response.status }));
  if (data?.status !== "OK" && data?.status !== "ZERO_RESULTS") {
    throw new Error(data?.error_message || data?.status || t("search.failed"));
  }
  return (data?.results || []).map(item => ({
    title: item.formatted_address || "",
    address: item.formatted_address || "",
    latitude: Number(item.geometry?.location?.lat),
    longitude: Number(item.geometry?.location?.lng),
  }));
}

// Google Places API (New) テキスト検索。{title,address,latitude,longitude}[] を返す
async function googlePlacesSearch(query, key) {
  if (!key) throw new Error(t("google.needKey"));
  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.location",
    },
    body: JSON.stringify({ textQuery: String(query || ""), languageCode: getLanguage(), pageSize: 10 }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message || t("search.failedStatus", { status: response.status }));
  return (data?.places || []).map(place => ({
    title: place.displayName?.text || "",
    address: place.formattedAddress || "",
    latitude: Number(place.location?.latitude),
    longitude: Number(place.location?.longitude),
  }));
}

// GSI AddressSearch の生順はデータセット順で関連度ではない。
// 「東京」等では「〜町東」の町字候補が先頭に大量に並ぶため、
// 完全一致>前方一致>部分一致>その他 の関連度順にクライアント側で並べ替える
function rankSearchResults(items, query) {
  const q = String(query || "");
  return items.map((it, idx) => {
    const t = String(it.title || "");
    let g = 3;
    if (q && t === q) g = 0;
    else if (q && t.startsWith(q)) g = 1;
    else if (q && t.includes(q)) g = 2;
    return { g, len: t.length, idx, it };
  }).sort((a, b) => a.g - b.g || a.len - b.len || a.idx - b.idx)
    .map(x => x.it);
}

const GSI_ADMIN_SUFFIXES = "都道府県市区町村郡";

async function gsiAddressFetch(query) {
  const response = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(query)}`, { mode: "cors" });
  if (!response.ok) throw new Error(await response.text() || t("search.failedStatus", { status: response.status }));
  const data = await response.json().catch(() => []);
  return (Array.isArray(data) ? data : []).map(item => ({
    title: item.properties?.title || item.properties?.name || item.properties?.Name || "",
    address: item.properties?.address || item.properties?.Address || item.properties?.title || "",
    latitude: Number(item.geometry?.coordinates?.[1]),
    longitude: Number(item.geometry?.coordinates?.[0]),
  }));
}

// 検索プロバイダ。いずれも {title,address,latitude,longitude}[] を返す。
// google は Maps API キー(localStorage)、yahoo は .kasc の yahooappid: を使う
const searchProviders = {
  async gsi(query) {
    const q = String(query || "").trim();
    const items = await gsiAddressFetch(q);
    // 行政区画接尾辞を持たない短い入力は "<q>都" の補完リクエストで
    // 「東京都」「札幌市」「東京都台東区秋葉原」のような行政区画レベルの
    // 候補を拾い、クエリを含むものだけ先頭へマージする
    if (q.length >= 2 && q.length <= 10 && !GSI_ADMIN_SUFFIXES.includes(q.slice(-1)) && !/[0-9０-９]/.test(q)) {
      try {
        const extra = (await gsiAddressFetch(q + "都")).filter(it => String(it.title || "").includes(q));
        const seen = new Set(items.map(it => `${it.title},${it.latitude},${it.longitude}`));
        items.unshift(...extra.filter(it => !seen.has(`${it.title},${it.latitude},${it.longitude}`)));
      } catch { /* 補完失敗時は本体の結果だけを使う */ }
    }
    return rankSearchResults(items, q);
  },
  // ハイブリッド検索: Geocoding（住所向け）と Places テキスト検索（施設・キーワード向け）を
  // 並列で呼んでマージする。片方が失敗しても他方の結果は返す（両方失敗時のみエラー）
  async google(query) {
    const key = getMapsWsKey();
    if (!key) throw new Error(t("google.needKey"));
    const [geocode, places] = await Promise.allSettled([
      googleGeocodeSearch(query, key),
      googlePlacesSearch(query, key),
    ]);
    const items = [];
    if (geocode.status === "fulfilled") items.push(...geocode.value);
    if (places.status === "fulfilled") items.push(...places.value);
    if (!items.length) {
      if (geocode.status === "rejected") throw geocode.reason;
      if (places.status === "rejected") throw places.reason;
    }
    // 同一地点の重複を除外（座標を ~11m 単位に丸めて比較。Geocoding側を優先して残す）
    const seen = new Set();
    return items.filter(item => {
      if (!Number.isFinite(item.latitude) || !Number.isFinite(item.longitude)) return false;
      const k = `${Math.round(item.latitude * 1e4)},${Math.round(item.longitude * 1e4)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  },
  // Places テキスト検索のみ（AIツールや provider="places" 指定用）
  async places(query) {
    return googlePlacesSearch(query, getMapsWsKey());
  },
  async yahoo(query) {
    const response = await fetch(`https://map.yahooapis.jp/geocode/V1/geoCoder?appid=${encodeURIComponent(yahooAppId)}&query=${encodeURIComponent(query)}&output=json`, { mode: "cors" });
    if (!response.ok) throw new Error(await response.text() || t("search.failedStatus", { status: response.status }));
    const data = await response.json();
    return (data?.Feature || []).map(feature => {
      const [lng, lat] = String(feature?.Geometry?.Coordinates || "").split(",");
      return {
        title: feature?.Name || feature?.Property?.Address || "",
        address: feature?.Property?.Address || feature?.Name || "",
        latitude: Number(lat),
        longitude: Number(lng),
      };
    });
  },
};

function updateSearchProvider() {
  const searchProvider = document.querySelector("#search-provider");
  const searchYahooWarning = document.querySelector("#search-yahoo-warning");
  if (!searchProvider) return;
  const yahooOpt = searchProvider.querySelector('option[value="yahoo"]');
  const hasYahoo = yahooAppId && !yahooAppId.includes("あなたのYahoo");
  if (yahooOpt) yahooOpt.disabled = !hasYahoo;
  const googleOpt = searchProvider.querySelector('option[value="google"]');
  const hasGoogle = !!getMapsWsKey();
  if (googleOpt) googleOpt.disabled = !hasGoogle;
  if (!hasYahoo && searchProvider.value === "yahoo") searchProvider.value = "gsi";
  if (!hasGoogle && searchProvider.value === "google") searchProvider.value = "gsi";
  if (searchYahooWarning) searchYahooWarning.style.display = (searchProvider.value === "yahoo") ? "" : "none";
  const svRow = document.querySelector("#streetview-row");
  if (svRow) svRow.style.display = hasGoogle ? "" : "none";
  if (!hasGoogle) {
    if (streetViewPickMode) {
      streetViewPickMode = false;
      updateStreetViewPickButton();
    }
    svCoverageAutoOn = false;
    setStreetViewCoverage(false);
  }
}

// Street View を別タブで開き、結果を検索パネルのステータスに表示する
async function openStreetViewAt(latitude, longitude) {
  const statusEl = document.querySelector("#search-status");
  try {
    const result = await window.kasugaiApi.openStreetView(latitude, longitude);
    if (statusEl) statusEl.textContent = result?.ok ? t("search.streetviewOpened") : t("search.streetviewNone");
  } catch (e) {
    if (statusEl) statusEl.textContent = e instanceof Error ? e.message : String(e);
  }
}

// Street View カバレッジ(青い候補ライン)。Google マップが内部で使う photometa/ac/v1
// (z17タイル単位のパノラマ位置+リンク)を fetch し、リンクを青いラインとして自前描画する。
// 旧来の lyrs=svv ラスタータイルは空タイルを返すようになったため使えない。
// 非公式エンドポイントのため将来変更・停止される可能性あり
const SV_COVERAGE_ZOOM = 17;
const SV_COVERAGE_MAX_TILES = 40;
const SV_COVERAGE_COLOR = Cesium.Color.fromCssColorString("#2e7cf6").withAlpha(0.9);
const SV_COVERAGE_CELL_COLOR = Cesium.Color.fromCssColorString("#2e7cf6").withAlpha(0.12);

function lonLatToSvTile(lon, lat) {
  const n = 2 ** SV_COVERAGE_ZOOM;
  const latRad = Math.min(85.05, Math.max(-85.05, lat)) * Math.PI / 180;
  return {
    x: Math.max(0, Math.min(n - 1, Math.floor((lon + 180) / 360 * n))),
    y: Math.max(0, Math.min(n - 1, Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n))),
  };
}

// photometa/ac/v1 のタイルJSONを Entity 配列に変換する
// tile[1][1] = パノラマ一覧([[type,panoid],_,[[_,_,lat,lng],...]],[リンク先index]) + tile[2] = カバレッジセル(粗い矩形)
function parseSvCoverageTile(tile) {
  const entities = [];
  const panos = [];
  const panoList = Array.isArray(tile?.[1]?.[1]) ? tile[1][1] : null;
  if (panoList) {
    for (const raw of panoList) {
      const head = raw?.[0];
      if (!Array.isArray(head) || head[0]?.[0] === 1) continue;
      const lat = head?.[2]?.[0]?.[2];
      const lng = head?.[2]?.[0]?.[3];
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      panos.push({ lat, lng, links: Array.isArray(raw?.[1]) ? raw[1] : [] });
    }
  }
  if (panos.length) {
    for (let i = 0; i < panos.length; i++) {
      let linked = false;
      for (const j of panos[i].links) {
        if (!Number.isInteger(j) || j <= i || !panos[j]) continue;
        linked = true;
        entities.push(new Cesium.Entity({
          polyline: {
            positions: [
              Cesium.Cartesian3.fromDegrees(panos[i].lng, panos[i].lat),
              Cesium.Cartesian3.fromDegrees(panos[j].lng, panos[j].lat),
            ],
            width: 3,
            material: SV_COVERAGE_COLOR,
            clampToGround: true,
            classificationType: Cesium.ClassificationType.BOTH,
          },
        }));
      }
      if (!linked && !panos[i].links.length) {
        // 孤立パノラマは小さな点で残す
        entities.push(new Cesium.Entity({
          position: Cesium.Cartesian3.fromDegrees(panos[i].lng, panos[i].lat),
          point: { pixelSize: 5, color: SV_COVERAGE_COLOR, heightReference: Cesium.HeightReference.CLAMP_TO_GROUND },
        }));
      }
    }
    return entities;
  }
  // per-pano データが無いタイルはカバレッジセルを薄く塗る
  const cells = Array.isArray(tile?.[2]) ? tile[2] : null;
  if (cells) {
    for (const cell of cells) {
      const a = cell?.[1]?.[0];
      const b = cell?.[1]?.[1];
      const lat1 = a?.[2], lng1 = a?.[3], lat2 = b?.[2], lng2 = b?.[3];
      if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) continue;
      entities.push(new Cesium.Entity({
        rectangle: {
          coordinates: Cesium.Rectangle.fromDegrees(Math.min(lng1, lng2), Math.min(lat1, lat2), Math.max(lng1, lng2), Math.max(lat1, lat2)),
          material: SV_COVERAGE_CELL_COLOR,
        },
      }));
    }
  }
  return entities;
}

// 表示範囲の z17 タイルを取得してカバレッジを描画する（ビュー外タイルは撤去）
async function refreshSvCoverage() {
  const token = ++svCoverageRefreshToken;
  const ds = svCoverageDataSource;
  if (!ds) return;
  const view = getViewRanges();
  if (!view?.ranges?.length) return;
  const wanted = new Map();
  for (const r of view.ranges) {
    const nw = lonLatToSvTile(r.west, view.north);
    const se = lonLatToSvTile(r.east, view.south);
    const cx = (Math.min(nw.x, se.x) + Math.max(nw.x, se.x)) / 2;
    const cy = (Math.min(nw.y, se.y) + Math.max(nw.y, se.y)) / 2;
    const all = [];
    for (let x = Math.min(nw.x, se.x); x <= Math.max(nw.x, se.x); x++) {
      for (let y = Math.min(nw.y, se.y); y <= Math.max(nw.y, se.y); y++) {
        all.push({ x, y, d: (x - cx) ** 2 + (y - cy) ** 2 });
      }
    }
    all.sort((a, b) => a.d - b.d);
    for (const t2 of all.slice(0, SV_COVERAGE_MAX_TILES)) wanted.set(`${t2.x}/${t2.y}`, t2);
  }
  for (const [key, entities] of svCoverageTiles) {
    if (!wanted.has(key)) {
      entities.forEach(e => ds.entities.remove(e));
      svCoverageTiles.delete(key);
    }
  }
  const missing = [...wanted.keys()].filter(k => !svCoverageTiles.has(k));
  await Promise.all(missing.map(async key => {
    const { x, y } = wanted.get(key);
    try {
      const res = await fetch(`https://www.google.com/maps/photometa/ac/v1?pb=!1m1!1smaps_sv.tactile!6m3!1i${x}!2i${y}!3i17!8b1`);
      const text = await res.text();
      if (!res.ok) return;
      const start = text.indexOf("[");
      const entities = start >= 0 ? parseSvCoverageTile(JSON.parse(text.slice(start))) : [];
      if (token !== svCoverageRefreshToken || svCoverageDataSource !== ds) return;
      entities.forEach(e => ds.entities.add(e));
      svCoverageTiles.set(key, entities);
    } catch (e) { /* タイル取得失敗は無視 */ }
  }));
}

function scheduleSvCoverageRefresh() {
  clearTimeout(svCoverageTimer);
  svCoverageTimer = setTimeout(() => { void refreshSvCoverage(); }, 500);
}

async function setStreetViewCoverage(enabled) {
  if (enabled) {
    if (!svCoverageDataSource) {
      svCoverageDataSource = new Cesium.CustomDataSource("sv-coverage");
      await viewer.dataSources.add(svCoverageDataSource);
      svCoverageListener = scheduleSvCoverageRefresh;
      viewer.camera.moveEnd.addEventListener(svCoverageListener);
      void refreshSvCoverage();
    }
  } else if (svCoverageDataSource) {
    if (svCoverageListener) {
      viewer.camera.moveEnd.removeEventListener(svCoverageListener);
      svCoverageListener = null;
    }
    svCoverageRefreshToken++; // 進行中の fetch 結果を破棄
    svCoverageTiles.clear();
    viewer.dataSources.remove(svCoverageDataSource, true);
    svCoverageDataSource = null;
  }
  const checkbox = document.querySelector("#streetview-coverage");
  if (checkbox) checkbox.checked = !!svCoverageDataSource;
}

// Street View 地点拾いモードのボタン表示を更新
function updateStreetViewPickButton() {
  const btn = document.querySelector("#streetview-pick");
  if (!btn) return;
  btn.style.background = streetViewPickMode ? "#ffd88a" : "";
  btn.textContent = t(streetViewPickMode ? "search.streetviewPicking" : "search.streetviewPick");
  const statusEl = document.querySelector("#search-status");
  if (statusEl) statusEl.textContent = streetViewPickMode ? t("search.streetviewHint") : "";
}

// 地点拾いモード中は候補ラインを自動表示し、解除したら自動表示分だけ消す。
// ユーザーが手動でONにしている場合は解除してもそのままにする
async function updateStreetViewPickCoverage() {
  if (streetViewPickMode && !svCoverageDataSource) {
    svCoverageAutoOn = true;
    await setStreetViewCoverage(true);
  } else if (!streetViewPickMode && svCoverageAutoOn) {
    svCoverageAutoOn = false;
    await setStreetViewCoverage(false);
  }
}

function applyInspector(text) {
  const nextLines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const parsedCameras = [];
  const parsedBasemaps = [];
  // base: の特殊行(transparent/none)で指定された初期表示モード
  let parsedBaseMode = "";
  layerState.clear();
  inspectorPluginSpecs.splice(0, inspectorPluginSpecs.length);
  inspectorThemes.splice(0, inspectorThemes.length);
  inspectorViews.splice(0, inspectorViews.length);
  inspectorHtmlSections.splice(0, inspectorHtmlSections.length);
  inspectorNews.splice(0, inspectorNews.length);
  inspectorStats.splice(0, inspectorStats.length);
  inspectorSearches.splice(0, inspectorSearches.length);
  // ディープリンク(feature=/data-feature)のハイライトはプロジェクト単位で破棄する
  if (deepLinkHighlightDs) { viewer.dataSources.remove(deepLinkHighlightDs, true); deepLinkHighlightDs = null; }
  inspectorLinks.splice(0, inspectorLinks.length);
  inspectorProjects.splice(0, inspectorProjects.length);
  inspectorPortalCards.splice(0, inspectorPortalCards.length);
  inspectorDashSpecs.splice(0, inspectorDashSpecs.length);
  inspectorForms.splice(0, inspectorForms.length);
  inspectorPortalSpec = null;
  inspectorPanelTitle = null;
  activeViewName = null;
  viewSnapshot = null;
  inspectorBookmarkSpecs.splice(0, inspectorBookmarkSpecs.length);
  inspectorLiveSpec = null;
  vectorDefaultStyles.point = null;
  vectorDefaultStyles.line = null;
  vectorDefaultStyles.polygon = null;
  vectorSourceCache.clear();
  // gpkg Worker が url キーで開いたままの DB も破棄する(メモリ解放・再取得)
  resetGpkgWorkerDbs();
  qmlStyleCache.clear();
  qmlStyleWarnedUrls.clear();
  expandedLayerLegends.clear();
  vectorSearchLoadedSources.clear();
  vectorSearchLoadFailed.clear();
  tileLayers.splice(0, tileLayers.length);
  searchTabs = [];
  layers.splice(0, layers.length);
  basemaps.splice(0, basemaps.length);
  layerOrder = [];
  // 飛行中の再適用でもルート再生を継続できるよう、現在のルート・位置・再生状態を退避する
  const flyResume = flyPath && flyPathCoords?.length
    ? { title: flyPath.title, distance: flyPathDistance, active: flyPathActive }
    : null;
  flyPaths.splice(0, flyPaths.length);
  flyPath = null;
  flyPathProperties = {};
  flyPathCoords = null;
  flyPathCumulativeDistances = [];
  flyPathDistance = 0;
  flyPathTargetDistance = null;
  flyPathLinePositions = [];
  if (flyPathRafId !== null) { cancelAnimationFrame(flyPathRafId); flyPathRafId = null; }
  if (flyPathEntity) { viewer.entities.remove(flyPathEntity); flyPathEntity = null; }
  flyPathActive = false;
  flyPathProgress = 0;

  document.body.style.background = "";
  globeBaseColor = Cesium.Color.WHITE;
  undergroundBackgroundColor = Cesium.Color.WHITE;
  clearKascInfoContent(document.querySelector("#info-content"));
  document.querySelector("#legend-panel img").removeAttribute("src");
  inspectorLegendImages = [];

  let inspectorLayerIndex = 0;
  // cloud: 行(複数ある場合は最後の行を採用)。null=行なし、{stop:true}=停止
  let inspectorCloudSpec = null;
  // scene3d: 行(複数ある場合は同じ spec へ後勝ちでマージ)。null=行なし
  inspectorScene3dSpec = null;
  inspectorTerrainUrl = "";
  // title: 行(複数ある場合は最後の行を採用)。null=行なし=既定表示に戻す
  let parsedPanelTitle = null;
  // var: 行(QGIS プロジェクトカスタム変数)は地物/ラベル式の @<name> 解決へ渡す
  const projectVariables = {};
  nextLines.forEach(line => {
    const separator = line.indexOf(":");
    if (separator < 0) return;
    const type = line.slice(0, separator).toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (type === "title") {
      parsedPanelTitle = value || null;
      inspectorPanelTitle = parsedPanelTitle;
    }
    if (type === "var" || type === "projectvar") {
      // var: 変数名 | 値 — 値に | を含められるよう最初の区切りだけで分解
      const vsep = value.indexOf("|");
      const name = (vsep < 0 ? value : value.slice(0, vsep)).trim();
      if (name) projectVariables[name] = vsep < 0 ? "" : value.slice(vsep + 1).trim();
    }
    // live: <geo_webview HTTPサーバ base URL> — QGIS ライブ双方向連携(#62)。
    // 値は保持のみで、反映は applyInspector 末尾の liveConfigureFromSpec が行う
    if (type === "live") {
      const parts = value.split("|").map(part => part.trim());
      inspectorLiveSpec = { url: parts[0] || "", line,
        follow: parts.slice(1).some(p => /^follow$/i.test(p)) };
    }
    if (type === "background") {
      document.body.style.background = value;
      const baseColor = Cesium.Color.fromCssColorString(value);
      if (baseColor) {
        globeBaseColor = baseColor;
        viewer.scene.globe.baseColor = globeHidden ? Cesium.Color.TRANSPARENT : baseColor;
        undergroundBackgroundColor = baseColor;
      }
    }
    if (type === "yahooappid") {
      yahooAppId = value;
      updateSearchProvider();
    }
    if (type === "info") {
      loadInfoContent(value);
    }
    if (type === "legend") {
      const parts = value.split("|").map(part => part.trim());
      // 凡例画像はセレクタ(legend-tab.js)へ渡して選択式で表示する(URL 重複はまとめる)
      const url = resolveProjectUrl(parts[parts.length - 1]);
      if (!inspectorLegendImages.some(l => l.url === url)) {
        inspectorLegendImages.push({ title: parts.length > 1 ? parts[0] : "", url });
      }
    }

    // default_style: point|line|polygon | color= / size= / width= / opacity= / fill= / stroke=…
    // スタイル未指定のベクター地物へ適用する既定スタイル。地物側の
    // simplestyle(marker-color/stroke/fill 等)と style= の QML が優先される
    if (type === "default_style" || type === "defaultstyle") {
      const parts = value.split("|").map(part => part.trim());
      const spec = parseDefaultStyleSpec(parts);
      if (spec) vectorDefaultStyles[spec.kind] = spec.values;
    }

    // theme: 名前 | 表示するレイヤタイトル[|タイトル…]（`*` で全表示）。
    // QGIS マップテーマ相当の可視性プリセット。タイトルに `;style=canvas_data/x.qml`
    // が付く場合はテーマ適用時にそのレイヤーの .qml を差し替える
    // (geo_webview がテーマの名前付きスタイルを出力。
    // shared/kasc.js parseKasc と同じく ;style= を分離して保持)
    if (type === "theme") {
      const parts = value.split("|").map(part => part.trim());
      const layers = [];
      const styles = {};
      for (const tok of parts.slice(1)) {
        if (!tok) continue;
        const semi = tok.indexOf(";style=");
        if (semi >= 0) {
          const title = tok.slice(0, semi);
          const rel = tok.slice(semi + ";style=".length).trim();
          layers.push(title);
          if (title && rel) styles[normKascTitle(title)] = rel;
        } else {
          layers.push(tok);
        }
      }
      inspectorThemes.push({ name: parts[0] || "", layers, styles, line });
    }

    // view: 名前 | desc=説明 | img=画像 | cam=カメラ名 | base=背景名 |
    //   レイヤタイトル[;style=…][;where=式] [|タイトル…]（`*` で全表示）。
    // ポータル画面の目的別カード。theme: の発展形でフィルタ・カメラ・背景を含む
    if (type === "view") {
      const parts = value.split("|").map(part => part.trim());
      const view = parseKascViewValue(parts, line);
      inspectorViews.push(view);
      inspectorPortalCards.push({ kind: "view", entry: view });
    }

    // html: タイトル | インラインHTML または HTMLファイル/URL —
    // ポータル画面へ描画するセクション。記述順に並ぶ。
    // info: 行と同じく 1 フィールド形式(タイトル無し)も可
    if (type === "html") {
      const parts = value.split("|").map(part => part.trim());
      const body = parts.slice(1).join("|") || parts[0];
      const spec = body.startsWith("<") ? body : resolveProjectUrl(body);
      inspectorHtmlSections.push({ title: parts.length > 1 ? parts[0] : "", spec, line });
    }

    // news: <canvas_data/内ファイル|URL> | limit=件数 | title=見出し —
    // ポータルのお知らせフィード(#128)。JSON/FrontMatter Markdown を
    // 日付降順で描画する。src はポータル描画時に resolveProjectUrl で解決
    if (type === "news") {
      const parts = value.split("|").map(part => part.trim());
      inspectorNews.push(parseKascNewsValue(parts, line));
    }

    // stat: レイヤー名 | group=属性 | value=属性|count | kind=kpi|bar|pie |
    //   agg=… | title=見出し —
    // ポータルの統計カード(#126)。属性をクライアント集計して
    // KPI/棒/円グラフを描き、セグメントクリックで where= を地図へ適用
    if (type === "stat") {
      const parts = value.split("|").map(part => part.trim());
      inspectorStats.push(parseKascStatValue(parts, line));
    }

    // search: レイヤー名|all | attr=属性名 | ph=プレースホルダ | title=見出し —
    // ポータル埋め込み検索(#125)。ベクター検索索引で即時絞り込みし、
    // 候補クリックで地物へズーム+選択する
    if (type === "search") {
      const parts = value.split("|").map(part => part.trim());
      inspectorSearches.push(parseKascSearchValue(parts, line));
    }

    // link: 名前 | url=… | desc=説明 | img=画像 —
    // ポータル画面の外部リンクカード。view: カードと宣言順で同じグリッドに並ぶ
    if (type === "link") {
      const parts = value.split("|").map(part => part.trim());
      const link = parseKascLinkValue(parts, line);
      inspectorLinks.push(link);
      inspectorPortalCards.push({ kind: "link", entry: link });
    }

    // project: id|名前|kasc URL | desc=説明 | img=画像 | keep=cam,base —
    // ポータル画面のプロジェクト切替カード(#130)。宣言順で同じグリッドに並ぶ
    if (type === "project") {
      const parts = value.split("|").map(part => part.trim());
      const project = parseKascProjectValue(parts, line);
      inspectorProjects.push(project);
      inspectorPortalCards.push({ kind: "project", entry: project });
    }

    // portal: on|off | title=見出し | open=auto|manual —
    // 起動時・🏠ボタンで開くポータル画面の宣言
    if (type === "portal") {
      const parts = value.split("|").map(part => part.trim());
      inspectorPortalSpec = parseKascPortalValue(parts);
    }

    // dash: 名前 | layer=レイヤー名 | kpi=… | chart=列 | matrix=行,列 | filters=列 —
    // 地図連動ダッシュボードの宣言(#123)。属性をクライアント集計して表示する
    if (type === "dash") {
      const parts = value.split("|").map(part => part.trim());
      inspectorDashSpecs.push(parseKascDashValue(parts, line));
    }

    // form: 名前 | title=見出し | to=URL|backend:パス | fields=… —
    // ポータルのフォーム投稿カード(#131)。位置+属性をJSON POSTする
    if (type === "form") {
      const parts = value.split("|").map(part => part.trim());
      const form = parseKascFormValue(parts, line);
      inspectorForms.push(form);
      inspectorPortalCards.push({ kind: "form", entry: form });
    }

    // group: グループパス( / 区切り) | expanded|collapsed —
    // QGIS レイヤーツリーの折りたたみ初期状態(geo_webview 出力)。#59
    if (type === "group") {
      const parts = value.split("|").map(part => part.trim());
      const gpath = String(parts[0] || "").split("/").map(s => s.trim()).filter(Boolean).join(" / ");
      if (gpath) {
        const collapsed = /^(collapsed|off|false)$/i.test(parts[1] || "");
        for (const suffix of ["regular", "exclusive"]) {
          const key = `${gpath}|${suffix}`;
          if (collapsed) expandedLayerGroups.delete(key);
          else expandedLayerGroups.add(key);
        }
        // checked=partial|unchecked|checked: 非表示子レイヤを出力しない
        // 設定でも中間状態を正確に復元するための明示メタ(#63)
        const cstate = parts.slice(2)
          .map(part => /^checked\s*=\s*(.+)$/i.exec(part)?.[1]?.trim().toLowerCase())
          .find(Boolean);
        if (cstate) for (const suffix of ["regular", "exclusive"]) groupCheckStates.set(`${gpath}|${suffix}`, cstate);
      }
    }

    // legendnode: タイトル | order=idx,.. | labelN=テキスト | title=表示名 —
    // 直前のレイヤ行の凡例エントリ順・ラベル・凡例表示名を上書き(#63)。
    // geo_webview が QGIS レイヤツリーの legend/* カスタムプロパティを出す
    if (type === "legendnode") {
      const parts = value.split("|").map(part => part.trim());
      const last = layerOrder.length ? layerState.get(layerOrder[layerOrder.length - 1]) : null;
      if (last) {
        parts.slice(1).forEach(part => {
          const eq = part.indexOf("=");
          if (eq < 0) return;
          const k = part.slice(0, eq).trim().toLowerCase();
          const v = part.slice(eq + 1).trim();
          if (k === "order") last.legendOrder = v.split(",").map(s2 => Number(s2)).filter(Number.isInteger);
          else if (k === "title") last.legendTitle = v;
          else if (/^label\d+$/.test(k)) (last.legendLabels ||= {})[Number(k.slice(5))] = v;
        });
        if (last.legendTitle) last.title = last.legendTitle;
      }
    }

    // terrain: 名前 | exaggeration=N | offset=N | shading=on | generator=種別 | url=<CesiumTerrainProvider URL>
    // — 地形/3D Tiles の垂直誇張と QGIS 地形ジェネレータの近似反映(#60)。
    //   url= は任意地形ソースの直接指定(engine-cesium 監査)。demSources 選択より優先
    if (type === "terrain") {
      value.split("|").map(part => part.trim()).forEach(part => {
        const m = /^([A-Za-z_][\w-]*)\s*=\s*(.+)$/.exec(part);
        if (!m) return;
        const key = m[1].toLowerCase();
        const raw = m[2].trim();
        if (key === "url" && /^(https?:\/\/|\.\/|\.\.\/|\/)/i.test(raw)) {
          inspectorTerrainUrl = resolveProjectUrl(raw);
          // url= 指定は地形 ON を意味するためトグルも同期する
          terrainEnabled = true;
          const toggle = document.querySelector("#terrain-toggle");
          if (toggle) toggle.checked = true;
        } else if (key === "exaggeration") {
          const v = Number(raw);
          if (!Number.isFinite(v) || v < 0) return;
          try {
            viewer.scene.verticalExaggeration = v;
            const inp = document.querySelector("#terrain-exaggeration");
            if (inp) inp.value = String(v);
          } catch (_) { /* 古い Cesium では未対応 */ }
        } else if (key === "generator" && /^(flat|none|off)$/i.test(raw)) {
          // QGIS フラット地形 → 地形プロバイダを楕円体へ(地形トグルと同期。
          // プロバイダ反映は applyInspector 末尾の refreshLayers() で行う)
          terrainEnabled = false;
          const toggle = document.querySelector("#terrain-toggle");
          if (toggle) toggle.checked = false;
        } else if (key === "shading" && /^(on|true|1)$/i.test(raw)) {
          // 地形の陰影(フォン) → 光源による地形ライティングで近似
          try {
            viewer.scene.globe.enableLighting = true;
            const inp = document.querySelector("#effect-terrain-lighting");
            if (inp) inp.checked = true;
          } catch (_) { /* 対応なし */ }
        }
        // offset=(地形オフセット) は Cesium の直接相当が無いため保持のみ
      });
    }

    // scene3d: 名前 | background=#RRGGBB | skybox=on|off | shadows=on|off |
    //   ao=on|off | edl=on|off | fxaa=on|off | bloom=on|off |
    //   blur=on|off | brightness=on|off | depthview=on|off | silhouette=on|off |
    //   tonemap=aces|filmic|reinhard|modified_reinhard|pbr_neutral |
    //   material=water|elevationcontour|… | matuniforms=<JSON> | groundatmosphere=on|off |
    //   specmap=<KTX2 URL>|off | shcoeffs=<JSON 9×[r,g,b]> |
    //   minzoom=N | maxzoom=N | tilt=on|off | sscc=<JSON>
    // — QGIS 3Dシーンの画面設定を近似反映(#60 + engine-cesium 監査)。
    //   ここでは spec を集め、反映は updateUndergroundView(背景色・SkyBox)と
    //   applyInspector 末尾(影・ポストプロセス・マテリアル)・タイルセットマウント(edl)で行う
    if (type === "scene3d") {
      const spec = inspectorScene3dSpec ||= {};
      value.split("|").map(part => part.trim()).forEach(part => {
        const m = /^([A-Za-z_][\w-]*)\s*=\s*(.+)$/.exec(part);
        if (!m) return;
        const key = m[1].toLowerCase();
        const raw = m[2].trim();
        const onoff = () => /^(on|true|1)$/i.test(raw);
        if (key === "background" && /^#[0-9a-f]{6,8}$/i.test(raw)) {
          try { spec.background = Cesium.Color.fromCssColorString(raw); } catch (_) {}
        } else if (key === "skybox") spec.skybox = onoff();
        else if (key === "shadows") spec.shadows = onoff();
        else if (key === "ao") spec.ao = onoff();                                    // 環境光遮蔽(ポストプロセス AO)
        else if (key === "edl") spec.edl = onoff();                                  // 点群 Eye Dome Lighting
        else if (key === "fxaa") spec.fxaa = onoff();
        else if (key === "bloom") spec.bloom = onoff();
        else if (POST_STAGE_API_DEFS[key]) (spec.postStages ||= {})[key] = onoff();  // blur/brightness/depthview/silhouette
        else if (key === "tonemap" || key === "tonemapper") {
          const tm = raw.toUpperCase().replace(/[\s-]+/g, "_");
          if (Cesium.Tonemapper?.[tm]) spec.tonemap = tm;
        } else if (key === "material" || key === "globematerial") {
          const t = raw.trim();
          if (!t || /^(none|off)$/i.test(t)) spec.material = "";
          else {
            const matName = Object.keys(Cesium.Material).find(k => k.toLowerCase() === `${t.toLowerCase()}type`);
            if (matName) spec.material = matName.slice(0, -4);
          }
        } else if (key === "matuniforms" || key === "materialuniforms") {
          try { spec.materialUniforms = JSON.parse(raw); } catch (_) {}
        } else if (key === "groundatmosphere") spec.groundAtmosphere = onoff();
        else if (key === "specmap" || key === "specularmap" || key === "environmentmap") {
          // specmap=off|default → undefined 代入で内蔵既定 KTX2 へ復帰
          if (/^(off|none|default)$/i.test(raw)) spec.specularMaps = "default";
          else if (/^https?:\/\//i.test(raw)) spec.specularMaps = resolveProjectUrl(raw);
        } else if (key === "shcoeffs" || key === "harmoniccoeffs" || key === "shc") {
          // 拡散 IBL(sphericalHarmonicCoefficients)。JSON 9×[r,g,b]
          try {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr) && arr.length === 9 && arr.every(c => Array.isArray(c) && c.length >= 3)) spec.shCoeffs = arr;
          } catch (_) {}
        }
        // ScreenSpaceCameraController の個別フラグ(engine-cesium 監査)
        else if (key === "minzoom") { const n = Number(raw); if (Number.isFinite(n) && n > 0) spec.minZoom = n; }
        else if (key === "maxzoom") { const n = Number(raw); if (Number.isFinite(n) && n > 0) spec.maxZoom = n; }
        else if (key === "tilt") spec.tilt = onoff();
        else if (key === "sscc" || key === "camctrl" || key === "cameracontrol") {
          // sscc=<JSON>: SSCC の残り全フラグを一括指定(modelopts= と同型の逃がし)
          try { spec.sscc = JSON.parse(raw); } catch (_) {}
        }
      });
      // QGIS の単色背景は空より優先されるため、skybox 未指定なら空を隠す
      if (spec.background && spec.skybox === undefined) {
        spec.skybox = false;
        spec.atmosphere = false;
      }
    }

    // light: 名前 | az=方位度 | el=仰角度 | intensity=N | color=#RRGGBB
    // — QGIS 3Dの平行光源(光源へ向かう方位/仰角)→ DirectionalLight(#60)
    if (type === "light") {
      const spec = { az: 0, el: 45 };
      let hasDir = false;
      value.split("|").map(part => part.trim()).forEach(part => {
        const m = /^([A-Za-z_][\w-]*)\s*=\s*(.+)$/.exec(part);
        if (!m) return;
        const key = m[1].toLowerCase();
        const raw = m[2].trim();
        const n = Number(raw);
        if (key === "az" && Number.isFinite(n)) { spec.az = n; hasDir = true; }
        else if (key === "el" && Number.isFinite(n)) { spec.el = n; hasDir = true; }
        else if (key === "intensity" && Number.isFinite(n)) spec.intensity = n;
        else if (key === "color" && /^#[0-9a-f]{6,8}$/i.test(raw)) spec.color = raw;
      });
      if (hasDir) applyQgisDirectionalLight(spec);
    }

    // cloud: リモート名 | ルートフォルダ(パス or フォルダURL・省略可) | perm=write | drive=K | off
    // → ローカルサーバー版では /api/cloud/serve を呼び rclone 接続を自動実行する。
    // .kasc に書いておけば起動時(プロジェクト読み込み)に自動接続される。
    // cloud: stop / disconnect は接続停止、末尾の off は「設定は残すが接続しない」。
    if (type === "cloud") {
      const parts = value.split("|").map(part => part.trim());
      const spec = { remote: "", root: "", readOnly: true, drive: "", off: false, stop: false, install: true };
      parts.forEach(part => {
        if (!part) return;
        if (/^(stop|disconnect)$/i.test(part) && !spec.remote) { spec.stop = true; return; }
        if (/^(off|false)$/i.test(part)) { spec.off = true; return; }
        const eq = part.indexOf("=");
        const key = eq > 0 ? part.slice(0, eq).trim().toLowerCase() : "";
        if (key === "perm" || key === "mode" || key === "access") {
          spec.readOnly = !/^(write|rw|on)$/i.test(part.slice(eq + 1).trim());
          return;
        }
        // install=off: rclone 未導入時の自動ダウンロードを無効化
        if (key === "install" || key === "autoinstall") {
          spec.install = !/^(off|no|false|0)$/i.test(part.slice(eq + 1).trim());
          return;
        }
        if (key === "drive" || key === "letter") {
          spec.drive = part.slice(eq + 1).trim().replace(/:$/, "").toUpperCase();
          return;
        }
        if (key === "root" || key === "dir" || key === "folder") {
          spec.root = part.slice(eq + 1).trim();
          return;
        }
        if (!spec.remote) spec.remote = part;
        else if (!spec.root) spec.root = part;
      });
      inspectorCloudSpec = spec;
    }

    // plugin: プラグインID | key=value | off
    // plugins.json カタログの同梱プラグインまたは IndexedDB ストレージプラグインを
    // このプロジェクトで有効化する。実際のロード/停止は plugin-loader が
    // inspector-plugins-changed を受けて差分実行する（プロジェクトスコープ扱い）
    // url= は .kasc 埋め込みの設置場所指定（canvas_data/ 等の相対パス可）
    if (type === "plugin") {
      const spec = parseKascPluginSpec(value);
      if (!spec) return;
      // 同一 id の重複行は後の行を採用する
      const existing = inspectorPluginSpecs.findIndex(entry => entry.id === spec.id);
      if (existing >= 0) inspectorPluginSpecs[existing] = spec;
      else inspectorPluginSpecs.push(spec);
    }

    if (type === "base") {
      const parts = value.split("|").map(part => part.trim());
      // 特殊値: base: 表示名 | transparent（地表透明=ベースマップ透明）/ none（ベースマップなし）。
      // レイヤーリストには加えず初期表示モードだけを決める（行の位置は問わない）
      if (parts[0] && parts[1] && /^(transparent|hide|__hide_globe__)$/i.test(parts[1])) {
        parsedBaseMode = "hide";
      } else if (parts[0] && parts[1] && /^(none|null)$/i.test(parts[1])) {
        parsedBaseMode = "none";
      } else if (parts[0] && parts[1]) {
        const options = {};
        // parts[2] は出典スロットだが、出典無しで maxZoom= 等の
        // オプションキーが来る行もあるため、認識できる key=value は
        // 出典ではなくオプションとして解釈する
        const baseOptKeyRe = /^(tileSize|maximumLevel|maxZoom|minimumLevel|minZoom|opacity|proxy|bbox|bounds|extent)\s*=/i;
        let attribution = "";
        for (const part of parts.slice(2)) {
          if (/^(on|off|true|false)$/i.test(part)) continue;
          if (!baseOptKeyRe.test(part)) { if (!attribution) attribution = part; continue; }
          const eq = part.indexOf("=");
          const key = part.slice(0, eq).trim();
          const raw = part.slice(eq + 1).trim();
          const number = Number(raw);
          if (key.toLowerCase() === "tilesize" && [256, 512].includes(number)) options.tileSize = number;
          if ((key === "maximumLevel" || key === "maxZoom") && Number.isInteger(number) && number >= 0) options.maximumLevel = number;
          if ((key === "minimumLevel" || key === "minZoom") && Number.isInteger(number) && number >= 0) options.minimumLevel = number;
          if (key === "opacity" && Number.isFinite(number)) options.opacity = Math.max(0, Math.min(1, number));
          if (key === "proxy") options.proxy = /^(on|true|1|yes|auto)$/i.test(raw);
          if (key === "bbox" || key === "bounds" || key === "extent") {
            const nums = raw.split(",").map(v => Number(v.trim()));
            if (nums.length === 4 && nums.every(Number.isFinite)) options.bbox = nums;
          }
        }
        const baseItem = {
          id: `inspector-base-${parsedBasemaps.length}`,
          title: parts[0],
          url: resolveProjectUrl(parts[1]),
          attribution,
          tileSize: options.tileSize || 256,
          opacity: options.opacity ?? 1.0,
          proxy: options.proxy === true,
          ...(options.maximumLevel === undefined ? {} : { maximumLevel: options.maximumLevel }),
          ...(options.minimumLevel === undefined ? {} : { minimumLevel: options.minimumLevel }),
          ...(options.bbox === undefined ? {} : { bbox: options.bbox }),
        };
        parseScaleVisOpts(parts, baseItem);
        parsedBasemaps.push(baseItem);
      }
    }

    if (type === "cam") {
      const parts = value.split("|").map(part => part.trim());
      if (parts.length < 3) return;
      const camera = { title: parts[0], latitude: Number(parts[1]), longitude: Number(parts[2]), pitch: -30, heading: 0 };
      parts.slice(3).forEach(part => {
        const [key, raw] = part.split("=");
        const number = Number(raw);
        if ((key === "p" || key === "pitch") && Number.isFinite(number)) camera.pitch = number;
        if ((key === "d" || key === "heading") && Number.isFinite(number)) camera.heading = number;
        if ((key === "h" || key === "height") && Number.isFinite(number)) camera.height = number;
      });
      if (Number.isFinite(camera.latitude) && Number.isFinite(camera.longitude)) parsedCameras.push(camera);
    }

    // bookmark: 名 | XML または bookmark: XML — QGIS ブックマークエクスポート
    // (qgis_bookmarks 形式)への参照。実体は非同期で読み込みカメラプリセットへ展開
    if (type === "bookmark") {
      const parts = value.split("|").map(part => part.trim());
      const url = parts[1] || parts[0];
      if (url) inspectorBookmarkSpecs.push({ title: parts[1] ? parts[0] : null, url });
    }

    if (type === "fly_geojson") {
      const parts = value.split("|").map(part => part.trim());
      const title = parts[0];
      const url = resolveProjectUrl(parts[1]);
      if (!url) return;
      const config = { title: title || url, url, speed: 30, height: 0, pitch: -10, loop: false, step: 100, view: "camera" };
      const off = parts.some(part => /^(off|false)$/i.test(part));
      parts.slice(2).forEach(part => {
        const eq = part.indexOf("=");
        if (eq < 0) return;
        const key = part.slice(0, eq).trim().toLowerCase();
        const raw = part.slice(eq + 1).trim();
        const number = Number(raw);
        if ((key === "speed" || key === "s") && Number.isFinite(number) && number > 0) config.speed = number;
        if ((key === "height" || key === "h") && Number.isFinite(number)) config.height = number;
        if ((key === "pitch" || key === "p") && Number.isFinite(number)) config.pitch = number;
        if ((key === "step") && Number.isFinite(number) && number > 0) config.step = number;
        if (key === "loop" || key === "l") config.loop = /^(true|1|on|yes)$/i.test(raw);
        if (key === "view" || key === "v") config.view = /^(center|chase|follow|3rd|third)$/i.test(raw) ? "center" : "camera";
      });
      if (!off) flyPaths.push(config);
    }

    if (type === "xyz") {
      const parts = value.split("|").map(part => part.trim());
      const title = parts[0];
      const url = resolveProjectUrl(parts[1]);
      const off = parts.some(part => /^(off|false)$/i.test(part));
      if (!title || !url) return;
      const { group, title: displayTitle, exclusiveGroup } = parseLayerTitle(title);
      const options = {};
      parts.slice(3).forEach(part => {
        const eq = part.indexOf("=");
        if (eq < 0) return;
        const key = part.slice(0, eq).trim();
        const raw = part.slice(eq + 1).trim();
        const number = Number(raw);
        if (key === "opacity" && Number.isFinite(number)) options.opacity = Math.max(0, Math.min(1, number));
        if ((key === "maximumLevel" || key === "maxZoom") && Number.isInteger(number) && number >= 0) options.maximumLevel = number;
        if ((key === "minimumLevel" || key === "minZoom") && Number.isInteger(number) && number >= 0) options.minimumLevel = number;
        if (key.toLowerCase() === "tilesize" && [256, 512].includes(number)) options.tileSize = number;
        if (key === "proxy") options.proxy = /^(on|true|1|yes|auto)$/i.test(raw);
        // bbox=西経,南緯,東経,北緯: タイルの存在範囲(rectangle)。未指定は全世界
        if (key === "bbox" || key === "bounds" || key === "extent") {
          const nums = raw.split(",").map(v => Number(v.trim()));
          if (nums.length === 4 && nums.every(Number.isFinite)) options.bbox = nums;
        }
      });
      const id = `inspector-layer-${inspectorLayerIndex++}`;
      const item = { id, title: displayTitle, sourceTitle: title, sourceLine: line, url, visible: !off, type: "tile", opacity: options.opacity ?? 0.8, attribution: parseAttributionField(parts[2]), proxy: options.proxy === true, group, exclusiveGroup };
      if (options.maximumLevel !== undefined) item.maximumLevel = options.maximumLevel;
      if (options.minimumLevel !== undefined) item.minimumLevel = options.minimumLevel;
      if (options.bbox) item.bbox = options.bbox;
      if (options.tileSize !== undefined) item.tileSize = options.tileSize;
      parseScaleVisOpts(parts, item);
      tileLayers.push(item);
      layerState.set(id, item);
      layerOrder.push(id);
    }

    if (type === "mvt" || type === "pmtiles") {
      // MVT ベクトルタイル / PMTiles(#24)。Cesium はネイティブ非対応のため
      // shared/mvt.js がデコード→canvas ラスタライズする ImageryProvider を返し、
      // XYZ と同じ imagery スタックへ載せる。url は {z}/{x}/{y} テンプレート、
      // TileJSON(.json)、または .pmtiles アーカイブを取る
      const parts = value.split("|").map(part => part.trim());
      const title = parts[0];
      // pmtiles:// は MapLibre 用プロトコルスキームなので、実 URL 解決前に剥がす
      const url = resolveProjectUrl(type === "pmtiles" ? stripPmtilesScheme(parts[1]) : parts[1]);
      const off = parts.some(part => /^(off|false)$/i.test(part));
      if (!title || !url) return;
      const { group, title: displayTitle, exclusiveGroup } = parseLayerTitle(title);
      const options = {};
      const kv = {};
      parts.slice(2).forEach(part => {
        const eq = part.indexOf("=");
        if (eq < 0) return;
        const key = part.slice(0, eq).trim();
        const raw = part.slice(eq + 1).trim();
        kv[key.toLowerCase()] = raw;
        const number = Number(raw);
        if (key === "opacity" && Number.isFinite(number)) options.opacity = Math.max(0, Math.min(1, number));
        if ((key === "maximumLevel" || key === "maxZoom") && Number.isInteger(number) && number >= 0) options.maximumLevel = number;
        if ((key === "minimumLevel" || key === "minZoom") && Number.isInteger(number) && number >= 0) options.minimumLevel = number;
        if (key.toLowerCase() === "tilesize" && [256, 512].includes(number)) options.tileSize = number;
        if (key === "proxy") options.proxy = /^(on|true|1|yes|auto)$/i.test(raw);
        if (key === "bbox" || key === "bounds" || key === "extent") {
          const nums = raw.split(",").map(v => Number(v.trim()));
          if (nums.length === 4 && nums.every(Number.isFinite)) options.bbox = nums;
        }
      });
      const id = `inspector-layer-${inspectorLayerIndex++}`;
      const item = { id, title: displayTitle, sourceTitle: title, sourceLine: line, url, visible: !off, type, opacity: options.opacity ?? 0.8, attribution: parseAttributionField(parts[2]) || kv.attr || null, proxy: options.proxy === true, group, exclusiveGroup };
      if (options.maximumLevel !== undefined) item.maximumLevel = options.maximumLevel;
      if (options.minimumLevel !== undefined) item.minimumLevel = options.minimumLevel;
      if (options.bbox) item.bbox = options.bbox;
      if (options.tileSize) item.tileSize = options.tileSize;
      item.mvtOpts = kv;
      parseScaleVisOpts(parts, item);
      tileLayers.push(item);
      layerState.set(id, item);
      layerOrder.push(id);
    }

    if (type === "searchtab") {
      // searchtab: タイトル | layers=レイヤ[,..] | fields=検索属性[,..] |
      //   view=表示属性[,..] | theme=テーマ名 | additive=on | norm=kana —
      // geo_search の定型検索タブ相当(#68)。レイヤを生成せず検索パネルへ定義だけ出す
      const parts = value.split("|").map(part => part.trim());
      const kv = {};
      parts.slice(1).forEach(part => {
        const eq = part.indexOf("=");
        if (eq < 0) return;
        kv[part.slice(0, eq).trim().toLowerCase()] = part.slice(eq + 1).trim();
      });
      const csv = v => v ? v.split(",").map(x => x.trim()).filter(Boolean) : [];
      searchTabs.push({
        title: parts[0] || "",
        layers: csv(kv.layers), fields: csv(kv.fields), viewFields: csv(kv.view),
        theme: kv.theme || "", additive: /^(on|true|1|yes)$/i.test(kv.additive || ""),
        norm: (kv.norm || "").toLowerCase(),
        pageSize: Math.max(1, Number(kv.pagesize) || 50),
        group: kv.group || "",
      });
      try { renderSearchTabs(); } catch (e) {}
    }

    if (type === "wms" || type === "wmts") {
      // OGC タイル系: GetMap/GetTile をタイル URL テンプレートへ正規化して
      // 通常の tile レイヤーとして流す(opacity/bbox/ドレープ等の既存機構を共用)
      const parts = value.split("|").map(part => part.trim());
      const title = parts[0];
      const rawUrl = parts[1];
      const off = parts.some(part => /^(off|false)$/i.test(part));
      if (!title || !rawUrl) return;
      const url0 = resolveProjectUrl(rawUrl);
      const { group, title: displayTitle, exclusiveGroup } = parseLayerTitle(title);
      const kv = {};
      const options = {};
      // 出典スロット(3番目)に key=value を書いた場合も拾えるよう slice(2) から走査する
      parts.slice(2).forEach(part => {
        const eq = part.indexOf("=");
        if (eq < 0) return;
        const key = part.slice(0, eq).trim();
        const raw = part.slice(eq + 1).trim();
        kv[key.toLowerCase()] = raw;
        const number = Number(raw);
        if (key === "opacity" && Number.isFinite(number)) options.opacity = Math.max(0, Math.min(1, number));
        if ((key === "maximumLevel" || key === "maxZoom") && Number.isInteger(number) && number >= 0) options.maximumLevel = number;
        if ((key === "minimumLevel" || key === "minZoom") && Number.isInteger(number) && number >= 0) options.minimumLevel = number;
        if (key.toLowerCase() === "tilesize" && [256, 512].includes(number)) options.tileSize = number;
        if (key === "proxy") options.proxy = /^(on|true|1|yes|auto)$/i.test(raw);
        if (key === "bbox" || key === "bounds" || key === "extent") {
          const nums = raw.split(",").map(v => Number(v.trim()));
          if (nums.length === 4 && nums.every(Number.isFinite)) options.bbox = nums;
        }
      });
      const url = type === "wms"
        ? buildWmsTileTemplate(url0, kv, "{westProjected},{southProjected},{eastProjected},{northProjected}")
        : buildWmtsTileTemplate(url0, kv);
      const id = `inspector-layer-${inspectorLayerIndex++}`;
      const item = { id, title: displayTitle, sourceTitle: title, sourceLine: line, url, visible: !off, type: "tile", ogcType: type, opacity: options.opacity ?? 0.8, attribution: parseAttributionField(parts[2]) || kv.attr || null, proxy: options.proxy === true, group, exclusiveGroup, opts: kv };
      // WMS GetFeatureInfo(属性問い合わせ)用に元エンドポイントと要求パラメータを保持する。
      // 地図クリック時に小窓 GetFeatureInfo を発行して属性パネルへ追記する(engine-cesium 監査)。
      // popup=off(Lizmap の popup=False 等)では問い合わせ自体を行わない
      const wmsPopupOff = /^(off|false|0|no)$/i.test(String(kv.popup ?? kv.identify ?? ""));
      if (type === "wms" && kv.layers && !wmsPopupOff) {
        item.wmsInfo = {
          url: url0,
          layers: kv.layers,
          queryLayers: kv.querylayers || kv.layers,
          styles: kv.styles || "",
          version: kv.version || "1.1.1",
          infoFormat: kv.infoformat || "application/json",
          featureCount: kv.featurecount || kv.feature_count || "10",
          time: kv.time || "",
          elevation: kv.elevation || "",
          exceptions: kv.exceptions || "",
          sld: kv.sld || "",
          sldBody: kv.sld_body || kv.sldbody || "",
          dims: Object.fromEntries(Object.entries(kv).filter(([k]) => /^dim_[a-z0-9_]+$/i.test(k))),
        };
      }
      if (options.maximumLevel !== undefined) item.maximumLevel = options.maximumLevel;
      if (options.minimumLevel !== undefined) item.minimumLevel = options.minimumLevel;
      if (options.bbox) item.bbox = options.bbox;
      if (options.tileSize !== undefined) item.tileSize = options.tileSize;
      parseScaleVisOpts(parts, item);
      tileLayers.push(item);
      layerState.set(id, item);
      layerOrder.push(id);
    }

    // kml:/kmz:タイトル|KML URL・wfs:タイトル|WFS エンドポイント|typename=…・
    // shp:/shapefile:タイトル|.zip または .shp 系URL も同じ書式(タイトル|URL|出典|オプション)
    if (type === "3dtiles" || type === "geojson" || type === "geoparquet" || type === "parquet" || type === "flatgeobuf" || type === "fgb" || type === "layer" || type === "gpkg" || type === "geopackage"
      || type === "kml" || type === "kmz" || type === "wfs" || type === "shp" || type === "shapefile" || type === "csv" || type === "tsv"
      || type === "gpx" || type === "czml" || type === "topojson" || type === "esrijson" || type === "arcgis"
      || type === "geojsonl" || type === "ndjson" || type === "jsonl" || type === "wkt" || type === "wkb"
      || type === "geojsonseq" || type === "fgseq" || type === "geojson-seq"
      || type === "igc" || type === "polyline" || type === "gml") {
      const parts = splitKascTail(value);
      const title = parts[0];
      // 3dtiles: の URL スロットは `osm`(=createOsmBuildingsAsync、Cesium ion
      // アセットの OSM 建物)という予約トークンも受け取る(engine-cesium 監査)
      const osmBuildings = type === "3dtiles" && /^osm(buildings)?$/i.test(String(parts[1] || "").trim());
      const url = osmBuildings ? String(parts[1]).trim() : resolveProjectUrl(parts[1]);
      const off = parts.some(part => /^(off|false)$/i.test(part));
      const proxy = !parts.some(part => /^proxy\s*=\s*(off|false|direct)$/i.test(part));
      if (!title) return;
      const { group, title: displayTitle, exclusiveGroup } = parseLayerTitle(title);
      const id = `inspector-layer-${inspectorLayerIndex++}`;
      const item = { id, title: displayTitle, sourceTitle: title, sourceLine: line, type, url, visible: !off, attribution: parseAttributionField(parts[2]), proxy, group, exclusiveGroup };
      // 3dtiles: のレイヤー別オプション(engine-cesium 監査: Cesium3DTileStyle 経路)。
      // tilestyle=<スタイルJSON URL> / tilecolor=<CSS色 or 3D Tiles 式> /
      // tileshow=<3D Tiles 式> / tilepointsize=<px> / sse=<最大SSE> / edl=on|off(点群 EDL) /
      // ionkey=<Cesium ion トークン>(osm 等の ion アセット用)
      if (type === "3dtiles") {
        if (osmBuildings) item.osmBuildings = true;
        const ikOpt = parts.find(part => /^ionkey\s*=\s*\S/i.test(part));
        if (ikOpt) item.ionKey = ikOpt.slice(ikOpt.indexOf("=") + 1).trim();
        const tsOpt = parts.find(part => /^tilestyle\s*=\s*\S/i.test(part));
        if (tsOpt) item.tileStyleUrl = resolveProjectUrl(tsOpt.slice(tsOpt.indexOf("=") + 1).trim());
        const tcOpt = parts.find(part => /^tilecolor\s*=\s*\S/i.test(part));
        if (tcOpt) item.tileStyleColor = tcOpt.slice(tcOpt.indexOf("=") + 1).trim();
        const tshOpt = parts.find(part => /^tileshow\s*=\s*\S/i.test(part));
        if (tshOpt) item.tileStyleShow = tshOpt.slice(tshOpt.indexOf("=") + 1).trim();
        const tpsOpt = parts.find(part => /^(?:tilepointsize|pointsize)\s*=\s*\S/i.test(part));
        if (tpsOpt) {
          const n = Number(tpsOpt.slice(tpsOpt.indexOf("=") + 1).trim());
          if (Number.isFinite(n) && n > 0) item.tileStylePointSize = n;
        }
        const sseOpt = parts.find(part => /^sse\s*=\s*\S/i.test(part));
        if (sseOpt) {
          const n = Number(sseOpt.slice(sseOpt.indexOf("=") + 1).trim());
          if (Number.isFinite(n) && n >= 0) item.tilesetSse = n;
        }
        const edlOpt = parts.find(part => /^edl\s*=\s*\S/i.test(part));
        if (edlOpt) item.pointCloudEdl = !/=\s*(off|none|false|0)\s*$/i.test(edlOpt);
        // --- 未露出 Cesium3DTileset プロパティの露出(engine-3dtiles 監査) ---
        // clippoly=<GeoJSON URL|lon,lat,lon,lat,…>: ポリゴン範囲クリップ
        // (ClippingPolygonCollection。既定=ポリゴン外側をクリップ=内側だけ残す)
        const cpOpt = parts.find(part => /^clippoly\s*=\s*\S/i.test(part));
        if (cpOpt) {
          const v = cpOpt.slice(cpOpt.indexOf("=") + 1).trim();
          item.clipPoly = /^[\s+\-\d.,]+$/.test(v) ? v : resolveProjectUrl(v);
        }
        // clipinverse=on: 反転(ポリゴン内側を削るマスク用途)
        const ciOpt = parts.find(part => /^clipinverse\s*=\s*\S/i.test(part));
        if (ciOpt) item.clipInverse = !/=\s*(off|none|false|0)\s*$/i.test(ciOpt);
        // customshader=<シェーダJSON URL>: CustomShader(uniforms/varyings/
        //   vertexShaderText/fragmentShaderText/lightingModel/translucencyMode)
        const csOpt = parts.find(part => /^customshader\s*=\s*\S/i.test(part));
        if (csOpt) item.customShaderUrl = resolveProjectUrl(csOpt.slice(csOpt.indexOf("=") + 1).trim());
        // colorblend=highlight|replace|mix + blendamount=<0-1>
        const cbOpt = parts.find(part => /^colorblend\s*=\s*\S/i.test(part));
        if (cbOpt) item.colorBlendMode = cbOpt.slice(cbOpt.indexOf("=") + 1).trim().toUpperCase();
        const baOpt = parts.find(part => /^blendamount\s*=\s*\S/i.test(part));
        if (baOpt) {
          const n = Number(baOpt.slice(baOpt.indexOf("=") + 1).trim());
          if (Number.isFinite(n)) item.colorBlendAmount = Math.min(1, Math.max(0, n));
        }
        // splitdir=left|right|none: クリッピング平面の左右分割(entity と同名)
        const sdOpt = parts.find(part => /^splitdir\s*=\s*\S/i.test(part));
        if (sdOpt) {
          const v = sdOpt.slice(sdOpt.indexOf("=") + 1).trim().toLowerCase();
          if (["left", "right", "none"].includes(v)) item.tileSplitDirection = v;
        }
        // debug=colorize,freeze,bounds,contentbounds,geoerror,memory,stats,url,vrv,wireframe
        const dbgOpt = parts.find(part => /^debug\s*=\s*\S/i.test(part));
        if (dbgOpt) {
          item.tileDebug = dbgOpt.slice(dbgOpt.indexOf("=") + 1).trim()
            .toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
        }
        // foveated=on|off + foveatedcone=<0-1>/foveatedmin=<SSE>/foveateddelay=<sec>
        const fvOpt = parts.find(part => /^foveated\s*=\s*\S/i.test(part));
        if (fvOpt) item.foveated = !/=\s*(off|none|false|0)\s*$/i.test(fvOpt);
        for (const [key, field] of [["foveatedcone", "foveatedCone"], ["foveatedmin", "foveatedMin"], ["foveateddelay", "foveatedDelay"]]) {
          const opt = parts.find(part => new RegExp(`^${key}\\s*=\\s*\\S`, "i").test(part));
          if (opt) {
            const n = Number(opt.slice(opt.indexOf("=") + 1).trim());
            if (Number.isFinite(n)) item[field] = n;
          }
        }
        // pcshade=<JSON 一括>: pointCloudShading の EDL 以外
        // (attenuation/baseResolution/geometricErrorScale/maximumAttenuation/
        //   eyeDomeLightingStrength/eyeDomeLightingRadius/backFaceCulling/normalShading)
        const pcsOpt = parts.find(part => /^pcshade\s*=\s*\S/i.test(part));
        if (pcsOpt) item.pcShadeJson = pcsOpt.slice(pcsOpt.indexOf("=") + 1).trim();
        // tiletime=<ISO8601>: time-dynamic タイルセットの表示時刻(tileset.time)
        const ttOpt = parts.find(part => /^tiletime\s*=\s*\S/i.test(part));
        if (ttOpt) item.tileTime = ttOpt.slice(ttOpt.indexOf("=") + 1).trim();
        // --- Cesium 1.148 vector tiles / ConstructorOptions の露出(engine-cesium 監査) ---
        // tileopts=<JSON>: Cesium3DTileset ConstructorOptions 全般の一括指定。
        // JSON のキーは Cesium 名のまま(camelCase)。個別キーより先に読み、個別指定が勝つ
        const topts = parts.find(part => /^tileopts\s*=\s*\S/i.test(part));
        if (topts) item.tileOptsJson = topts.slice(topts.indexOf("=") + 1).trim();
        // vectorgeojson=on: MAXAR_content_geojson を Model ではなく vector primitive で読む(1.148)
        const vgjOpt = parts.find(part => /^(?:vectorgeojson|vectorgj)\s*=\s*\S/i.test(part));
        if (vgjOpt) item.vectorGeoJson = !/=\s*(off|none|false|0)\s*$/i.test(vgjOpt);
        // vectorclassonly=on / vectorkeeppositions=on / vectorblend=opaque|translucent
        const vcoOpt = parts.find(part => /^(?:vectorclassonly|vectorclassificationonly)\s*=\s*\S/i.test(part));
        if (vcoOpt) item.vectorClassificationOnly = !/=\s*(off|none|false|0)\s*$/i.test(vcoOpt);
        const vkpOpt = parts.find(part => /^(?:vectorkeeppositions|vectorkeepdecodedpositions)\s*=\s*\S/i.test(part));
        if (vkpOpt) item.vectorKeepDecodedPositions = !/=\s*(off|none|false|0)\s*$/i.test(vkpOpt);
        const vbOpt = parts.find(part => /^vectorblend\s*=\s*\S/i.test(part));
        if (vbOpt) {
          const v = vbOpt.slice(vbOpt.indexOf("=") + 1).trim().replace(/[\s_-]+/g, "").toUpperCase();
          const blend = { OPAQUE: "OPAQUE", TRANSLUCENT: "TRANSLUCENT" }[v];
          if (blend && Cesium.BlendOption?.[blend] !== undefined) item.vectorBlendOption = Cesium.BlendOption[blend];
        }
        // featureshow=名前,… / featurehide=名前,…: 3D Tiles 1.1 groups の FeatureLayer 表示制御(1.148)
        const fsOpt = parts.find(part => /^(?:featureshow|featurelayershow)\s*=\s*\S/i.test(part));
        if (fsOpt) item.featureShow = fsOpt.slice(fsOpt.indexOf("=") + 1).trim();
        const fhOpt = parts.find(part => /^(?:featurehide|featurelayerhide)\s*=\s*\S/i.test(part));
        if (fhOpt) item.featureHide = fhOpt.slice(fhOpt.indexOf("=") + 1).trim();
      }
      // render=primitive|entity: ベクター系の描画方式指定(duckdb:/sql: と同じ意味。
      // primitive は GeoJsonPrimitive バッチ描画、entity は GeoJsonDataSource 描画)
      if (type !== "3dtiles") {
        const render = parts.find(part => /^render\s*=\s*(primitive|fast|batch|entity|datasource)$/i.test(part));
        if (render) {
          item.renderPrimitive = !/=\s*(entity|datasource)$/i.test(render);
          item.renderSpecified = true;
        }
        // attr=出典: 出典スロット(3番目のフィールド)以外でもオプション形式で指定可能にする
        const attr = parts.find(part => /^attr(?:ibution)?\s*=\s*\S/i.test(part));
        if (attr) item.attribution = attr.slice(attr.indexOf("=") + 1).trim();
        // style=QML URL: QGIS レイヤースタイル(.qml)を取得して描画に適用する
        const styleOpt = parts.find(part => /^style\s*=\s*\S/i.test(part));
        if (styleOpt) item.styleUrl = resolveProjectUrl(styleOpt.slice(styleOpt.indexOf("=") + 1).trim());
        // table=地物テーブル名: 複数レイヤーを持つ GPKG の読み取り対象を指定
        const tableOpt = parts.find(part => /^table\s*=\s*\S/i.test(part));
        if (tableOpt) item.gpkgTable = tableOpt.slice(tableOpt.indexOf("=") + 1).trim();
        // cluster=on: 点地物をクラスタ表示(件数バッジ)。heat=on: 密度ヒートマップ表示
        const clusterOpt = parts.find(part => /^cluster\s*=\s*\S/i.test(part));
        if (clusterOpt) item.cluster = !/=\s*(off|none|false|0)\s*$/i.test(clusterOpt);
        const heatOpt = parts.find(part => /^(?:heat|heatmap)\s*=\s*\S/i.test(part));
        if (heatOpt) item.heat = !/=\s*(off|none|false|0)\s*$/i.test(heatOpt);
        // time=時刻プロパティ: 時系列レイヤー化(タイムスライダー連動)。
        // time_end=<プロパティ> で区間終端、time_span=<秒|PT1H|1d 等> で保持時間
        const timeOpt = parts.find(part => /^time\s*=\s*\S/i.test(part));
        if (timeOpt) item.timeField = timeOpt.slice(timeOpt.indexOf("=") + 1).trim();
        const timeEndOpt = parts.find(part => /^(?:time_?end|timeend)\s*=\s*\S/i.test(part));
        if (timeEndOpt) item.timeEndField = timeEndOpt.slice(timeEndOpt.indexOf("=") + 1).trim();
        const timeSpanOpt = parts.find(part => /^(?:time_?span|timespan)\s*=\s*\S/i.test(part));
        if (timeSpanOpt) item.timeSpan = parseTimeSpanMs(timeSpanOpt.slice(timeSpanOpt.indexOf("=") + 1).trim());
        // opacity=0-1: レイヤ透過度。QML/既定スタイルのアルファへ乗算する(#58)
        const opacityOpt = parts.find(part => /^opacity\s*=\s*\S/i.test(part));
        if (opacityOpt) {
          const n = Number(opacityOpt.slice(opacityOpt.indexOf("=") + 1).trim());
          if (Number.isFinite(n)) item.opacity = Math.max(0, Math.min(1, n));
        }
        // extrude=<m>/z=<m>: QGIS 3Dベクターレンダラの立ち上げ高さと基準高さ
        // → polygon の height/extrudedHeight(#60。primitive 描画経路では無効)
        const extrudeOpt = parts.find(part => /^extrude\s*=\s*\S/i.test(part));
        if (extrudeOpt) {
          const n = Number(extrudeOpt.slice(extrudeOpt.indexOf("=") + 1).trim());
          if (Number.isFinite(n) && n > 0) item.extrude = n;
        }
        const zOpt = parts.find(part => /^z\s*=\s*\S/i.test(part));
        if (zOpt) {
          const n = Number(zOpt.slice(zOpt.indexOf("=") + 1).trim());
          if (Number.isFinite(n)) item.z = n;
        }
        // key=value オプション(typename=/site= 等)を汎用に opts マップへ保持する。
        // render=/attr=/style=/table= は既に専用フィールドへ。
        // 全レイヤタイプで保持し listLayers().options からプラグインが読めるようにする
        for (const part of parts) {
          const kv = /^([A-Za-z_][\w-]*)\s*=\s*(.+)$/.exec(part);
          if (kv && !["render", "attr", "attribution", "style", "table"].includes(kv[1].toLowerCase())) {
            (item.opts ||= {})[kv[1].toLowerCase()] = kv[2].trim();
          }
        }
        // GPKG の絞り込みオプション(sql.js に渡す SQLite 式)。
        // where= は行の最終オプションで値は行末まで(| を含んでよい)
        // bbox=auto は既定 ON(表示範囲連動のクエリ系)。常時全件描画にしたい場合は bbox=off で明示解除する
        if (type === "gpkg" || type === "geopackage") {
          const whereOpt = parts.find(part => /^where\s*=\s*\S/i.test(part));
          if (whereOpt) item.where = whereOpt.slice(whereOpt.indexOf("=") + 1).trim();
          const limitOpt = parts.find(part => /^limit\s*=\s*\d+/i.test(part));
          if (limitOpt) {
            const n = Number(limitOpt.slice(limitOpt.indexOf("=") + 1).trim());
            if (Number.isInteger(n) && n > 0) item.limit = n;
          }
          const colsOpt = parts.find(part => /^(?:columns|cols)\s*=\s*\S/i.test(part));
          if (colsOpt) item.columns = colsOpt.slice(colsOpt.indexOf("=") + 1).split(",").map(s => s.trim()).filter(Boolean);
          const bboxOpt = parts.find(part => /^bbox\s*=\s*\S+/i.test(part));
          if (bboxOpt) {
            const v = bboxOpt.slice(bboxOpt.indexOf("=") + 1).trim();
            if (/^(auto|on|true|view|viewport)$/i.test(v)) item.bboxAuto = true;
            else if (/^(off|none|false|static|manual)$/i.test(v)) item.bboxAuto = false;
          }
          if (item.bboxAuto === undefined) item.bboxAuto = true;
          item.sourceVisible = !off;
          // gpkgstyle=styleName: layer_styles 内の埋め込みスタイル選択
          const gpkgStyleOpt = parts.find(part => /^gpkgstyle\s*=\s*\S+/i.test(part));
          if (gpkgStyleOpt) (item.opts ||= {}).gpkgstyle = gpkgStyleOpt.slice(gpkgStyleOpt.indexOf("=") + 1).trim();
        }
        // flatgeobuf:/fgb: は空間インデックス+HTTP Range で表示範囲のみ読むクエリ系。
        // bbox=auto が既定 ON(gpkg: と同じ)。bbox=off で全件読み込み系に戻る。
        // proxy=on: ローカルサーバーの /api/fetch 経由で取得(CORS回避・Range転送。
        // duckdb:/geotiff: と同じ opt-in。共通パースの既定 proxy=true を
        // fgb では明示指定のみ有効な意味へ上書きする)。nocache=on: ライブラリの
        // Range バッファキャッシュを無効化(更新されるリモート FGB 向け)
        if (type === "flatgeobuf" || type === "fgb") {
          const bboxOpt = parts.find(part => /^bbox\s*=\s*\S+/i.test(part));
          if (bboxOpt) {
            const v = bboxOpt.slice(bboxOpt.indexOf("=") + 1).trim();
            if (/^(auto|on|true|view|viewport)$/i.test(v)) item.bboxAuto = true;
            else if (/^(off|none|false|static|manual)$/i.test(v)) item.bboxAuto = false;
          }
          if (item.bboxAuto === undefined) item.bboxAuto = true;
          const proxyOpt = parts.find(part => /^proxy\s*=\s*\S+/i.test(part));
          item.proxy = proxyOpt
            ? /^(on|true|auto|yes|1)$/i.test(proxyOpt.slice(proxyOpt.indexOf("=") + 1).trim())
            : false;
          const ncOpt = parts.find(part => /^nocache\s*=\s*\S+/i.test(part));
          if (ncOpt) item.nocache = /^(on|true|yes|1)$/i.test(ncOpt.slice(ncOpt.indexOf("=") + 1).trim());
          // key=<APIキー>: Bearer 認証ヘッダ(cms: 行と同じ規約)。
          // DeserializeOptions.headers へ接続され Range 読みでも付与される
          const keyOpt = parts.find(part => /^key\s*=\s*\S+/i.test(part));
          if (keyOpt) item.fgbKey = keyOpt.slice(keyOpt.indexOf("=") + 1).trim();
        }
        // geoparquet:/parquet: は covering.bbox 列または行グループ geospatial
        // statistics を使った範囲読みのクエリ系。bbox=auto が既定 ON(fgb: と同じ)。
        // どちらも無い平 WKB ファイル・Range 非対応サーバは全件へフォールバック。
        // bbox=off で常時全件読み込み系に戻る
        if (type === "geoparquet" || type === "parquet") {
          const bboxOpt = parts.find(part => /^bbox\s*=\s*\S+/i.test(part));
          if (bboxOpt) {
            const v = bboxOpt.slice(bboxOpt.indexOf("=") + 1).trim();
            if (/^(auto|on|true|view|viewport)$/i.test(v)) item.bboxAuto = true;
            else if (/^(off|none|false|static|manual)$/i.test(v)) item.bboxAuto = false;
          }
          if (item.bboxAuto === undefined) item.bboxAuto = true;
        }
        // where= は非クエリ系(geojson: 等の全件読み込み系)も受け付ける。
        // SQL 実行ではなくクライアント評価(shared/where-eval.js)で描画地物を
        // 絞る。gpkg:/duckdb: 等のクエリ系は専用ブロックで SQL 側へ適用済み
        if (type !== "gpkg" && type !== "geopackage") {
          const whereOpt = parts.find(part => /^where\s*=\s*\S/i.test(part));
          if (whereOpt) item.where = whereOpt.slice(whereOpt.indexOf("=") + 1).trim();
        }
      }
      parseScaleVisOpts(parts, item);
      parseVectorGraphicsOpts(parts, item);
      layers.push(item);
      layerState.set(id, item);
      layerOrder.push(id);
    }

    // duckdb: タイトル | URL | 出典 | where=/limit=/geom=/lon=/lat=/format=/columns=/covering=/bbox=auto|off/render=/proxy=on | on/off
    // bbox=auto は既定 ON(表示範囲連動)。常時全件描画にしたい場合は bbox=off で明示解除する
    // proxy=on: ローカルサーバーの /api/fetch 経由で取得(CORS回避。Range 転送で Parquet の部分読みも可)
    // 単一ファイルを DuckDB-WASM で読み、SQL の絞り込みを適用してから描画する
    // columns= は読む属性列の絞り込み(列プルーニング)、covering= は xmin,xmax,ymin,ymax の列名指定
    // 描画は既定で entity(GeoJsonDataSource・地形ドレープ可)。render=primitive で
    // GeoJsonPrimitive バッチ(entity 非経由・ドレープ不可だが大量地物向け)に切替可
    if (type === "duckdb") {
      const parts = splitKascTail(value);
      const title = parts[0];
      const url = resolveProjectUrl(parts[1]);
      const off = parts.some(part => /^(off|false)$/i.test(part));
      if (!title || !url) return;
      const { group, title: displayTitle, exclusiveGroup } = parseLayerTitle(title);
      const id = `inspector-layer-${inspectorLayerIndex++}`;
      // parts[2] は出典スロット。ただし key=value 形式(オプション)なら出典ではなく
      // オプションとして解釈するため、その場合は options 走査を parts[2] から始める
      const attribution = parseAttributionField(parts[2]);
      const item = { id, title: displayTitle, sourceTitle: title, sourceLine: line, type, url, visible: !off, sourceVisible: !off, attribution, group, exclusiveGroup, renderPrimitive: false, proxy: false };
      // key=value オプションを汎用に opts マップへ保持する(site=/order=/list= 等
      // を listLayers().options 経由でプラグインが読める。専用フィールド化する
      // where=/lon= 等も opts 側へ残す点は汎用ベクター行と同じ規則)
      for (const part of parts) {
        const kv = /^([A-Za-z_][\w-]*)\s*=\s*(.+)$/.exec(part);
        if (kv && !["attr", "attribution"].includes(kv[1].toLowerCase())) {
          (item.opts ||= {})[kv[1].toLowerCase()] = kv[2].trim();
        }
      }
      parts.slice(attribution ? 3 : 2).forEach(part => {
        const eq = part.indexOf("=");
        if (eq < 0) return;
        const key = part.slice(0, eq).trim().toLowerCase();
        const raw = part.slice(eq + 1).trim();
        const number = Number(raw);
        if (key === "where" && raw) item.where = raw;
        else if ((key === "geom" || key === "geometry") && raw) item.geom = raw;
        else if ((key === "lon" || key === "lng") && raw) item.lon = raw;
        else if (key === "lat" && raw) item.lat = raw;
        else if (key === "format" && raw) item.format = raw;
        else if ((key === "columns" || key === "cols") && raw) item.columns = raw.split(",").map(s => s.trim()).filter(Boolean);
        else if (key === "covering" && raw) item.covering = raw.split(",").map(s => s.trim()).filter(Boolean);
        else if (key === "render" && /^(primitive|fast|batch|entity|datasource)$/i.test(raw)) {
          item.renderPrimitive = !/^(entity|datasource)$/i.test(raw);
          item.renderSpecified = true;
        }
        else if (key === "bbox") {
          if (/^(auto|on|true|view|viewport)$/i.test(raw)) item.bboxAuto = true;
          else if (/^(off|none|false|static|manual)$/i.test(raw)) item.bboxAuto = false;
        }
        else if (key === "limit" && Number.isInteger(number) && number > 0) item.limit = number;
        else if (key === "proxy") item.proxy = /^(on|true|auto)$/i.test(raw);
        else if ((key === "attr" || key === "attribution") && raw) item.attribution = raw;
        else if (key === "table" && raw) item.gpkgTable = raw;
        else if (key === "cluster") item.cluster = !/^(off|none|false|0)$/i.test(raw);
        else if (key === "heat" || key === "heatmap") item.heat = !/^(off|none|false|0)$/i.test(raw);
        else if (key === "time" && raw) item.timeField = raw;
        else if ((key === "timeend" || key === "time_end") && raw) item.timeEndField = raw;
        else if ((key === "timespan" || key === "time_span") && raw) item.timeSpan = parseTimeSpanMs(raw);
        else if (key === "opacity" && Number.isFinite(number)) item.opacity = Math.max(0, Math.min(1, number));
        // extrude=/z=: QGIS 3Dベクターレンダラの立ち上げ(#60)
        else if (key === "extrude" && Number.isFinite(number) && number > 0) item.extrude = number;
        else if (key === "z" && Number.isFinite(number)) item.z = number;
        // style=QML URL: QGIS レイヤースタイル(.qml)を取得して描画に適用する
        else if ((key === "style" || key === "qml") && raw) item.styleUrl = resolveProjectUrl(raw);
      });
      // 表示範囲連動を既定にする(常時全件描画にしたい場合は bbox=off で明示解除)
      if (item.bboxAuto === undefined) item.bboxAuto = true;
      parseScaleVisOpts(parts, item);
      parseVectorGraphicsOpts(parts, item);
      layers.push(item);
      layerState.set(id, item);
      layerOrder.push(id);
    }

    // sql:/ogrsql: タイトル | SELECT文(先頭の | 以降はすべてクエリ文字列として扱い | も使用可)。
    // 末尾の "| off" は非表示指定、"| render=entity" / "| render=primitive" は描画方式、
    // "| attr=出典" は出典表示(値に | は含められない)として末尾から順に解釈する。
    // 描画は既定で entity(地形ドレープ可)。
    // sql: は DuckDB-WASM(SQLite方言)、ogrsql: は shared/ogr-sql.js の OGR SQL 方言
    // (FROM=レイヤータイトル/'canvas_data/ファイル'/'ds'.layer 形式)で評価系が異なる
    if (type === "sql" || type === "ogrsql") {
      const firstSep = value.indexOf("|");
      const title = firstSep < 0 ? "" : value.slice(0, firstSep).trim();
      let query = firstSep < 0 ? "" : value.slice(firstSep + 1).trim();
      let visible = true;
      let renderPrimitive = false;
      let renderSpecified = false;
      let attribution = "";
      let styleUrl = "";
      let cluster = false;
      let heat = false;
      let timeField = null, timeEndField = null, timeSpan = null;
      const gfxParts = [];
      const optParts = [];
      const tailRe = /\|\s*(off|false|render\s*=\s*[a-z]+|attr(?:ibution)?\s*=[^|]*|style\s*=\s*[^|]*|cluster\s*=\s*[a-z0-9]+|heat(?:map)?\s*=\s*[a-z0-9]+|time(?:_end|_span)?\s*=\s*[^|]*|scaledist\s*=\s*[^|]*|transldist\s*=\s*[^|]*|pixoffdist\s*=\s*[^|]*|splitdir\s*=\s*[a-z]+|strot\s*=\s*[\d.-]+|subregion\s*=\s*[^|]*|site\s*=\s*[^|]*|order\s*=\s*[^|]*|list\s*=\s*[^|]*|legend_order\s*=\s*[^|]*|filter_\w+\s*=\s*[^|]*)\s*$/i;
      let tail;
      while ((tail = tailRe.exec(query))) {
        const seg = tail[1].trim();
        const attrMatch = /^attr(?:ibution)?\s*=\s*(.*)$/i.exec(seg);
        const styleMatch = /^style\s*=\s*(.*)$/i.exec(seg);
        const clusterMatch = /^cluster\s*=\s*(.*)$/i.exec(seg);
        const heatMatch = /^heat(?:map)?\s*=\s*(.*)$/i.exec(seg);
        const timeMatch = /^time\s*=\s*(.*)$/i.exec(seg);
        const timeEndMatch = /^time_end\s*=\s*(.*)$/i.exec(seg);
        const timeSpanMatch = /^time_span\s*=\s*(.*)$/i.exec(seg);
        if (attrMatch) attribution = attrMatch[1].trim();
        else if (styleMatch) styleUrl = styleMatch[1].trim();
        else if (clusterMatch) cluster = !/^(off|none|false|0)$/i.test(clusterMatch[1].trim());
        else if (heatMatch) heat = !/^(off|none|false|0)$/i.test(heatMatch[1].trim());
        else if (timeEndMatch) timeEndField = timeEndMatch[1].trim();
        else if (timeSpanMatch) timeSpan = parseTimeSpanMs(timeSpanMatch[1].trim());
        else if (timeMatch) timeField = timeMatch[1].trim();
        else if (/^(scaledist|transldist|pixoffdist|splitdir|strot|subregion)\s*=/i.test(seg)) {
          gfxParts.push(seg);
        }
        // site=/order=/list=/legend_order=/filter_*: プラグイン向け汎用オプション。
        // opts へ保持し listLayers().options から読めるようにする(クエリに混入させない)
        else if (/^(site|order|list|legend_order|filter_\w+)\s*=/i.test(seg)) {
          optParts.push(seg);
        }
        else {
          const opt = seg.replace(/\s+/g, "").toLowerCase();
          if (opt === "off" || opt === "false") visible = false;
          else if (/^render=(entity|datasource)$/.test(opt)) { renderPrimitive = false; renderSpecified = true; }
          else if (/^render=(primitive|fast|batch)$/.test(opt)) { renderPrimitive = true; renderSpecified = true; }
          else break;
        }
        query = query.slice(0, tail.index).trim();
      }
      if (!title || !query) return;
      const { group, title: displayTitle, exclusiveGroup } = parseLayerTitle(title);
      const id = `inspector-layer-${inspectorLayerIndex++}`;
      const item = { id, title: displayTitle, sourceTitle: title, sourceLine: line, type, query, visible, sourceVisible: visible, attribution, group, exclusiveGroup, renderPrimitive, renderSpecified, cluster, heat };
      for (const seg of optParts) {
        const eq = seg.indexOf("=");
        if (eq > 0) (item.opts ||= {})[seg.slice(0, eq).trim().toLowerCase()] = seg.slice(eq + 1).trim();
      }
      parseScaleVisOpts(query.split("|"), item);
      if (styleUrl) item.styleUrl = resolveProjectUrl(styleUrl);
      if (timeField) item.timeField = timeField;
      if (timeEndField) item.timeEndField = timeEndField;
      if (timeSpan != null) item.timeSpan = timeSpan;
      if (gfxParts.length) parseVectorGraphicsOpts(gfxParts, item);
      layers.push(item);
      layerState.set(id, item);
      layerOrder.push(id);
    }

    // image: タイトル | 画像URL | 出典 | bbox=W,S,E,N または corners=lon,lat;lon,lat;lon,lat;lon,lat | opacity=0-1
    // ジオリファレンス画像オーバーレイ(現場写真・紙図面の重ね合わせ)。
    // corners は左上・右上・右下・左下の順
    if (type === "image") {
      const parts = value.split("|").map(part => part.trim());
      const title = parts[0];
      const url = resolveProjectUrl(parts[1]);
      const off = parts.some(part => /^(off|false)$/i.test(part));
      if (!title || !url) return;
      const { group, title: displayTitle, exclusiveGroup } = parseLayerTitle(title);
      const id = `inspector-layer-${inspectorLayerIndex++}`;
      const item = { id, title: displayTitle, sourceTitle: title, sourceLine: line, type, url, visible: !off, attribution: parseAttributionField(parts[2]), group, exclusiveGroup, opacity: 1 };
      parts.slice(2).forEach(part => {
        const eq = part.indexOf("=");
        if (eq < 0) return;
        const key = part.slice(0, eq).trim().toLowerCase();
        const raw = part.slice(eq + 1).trim();
        const number = Number(raw);
        if ((key === "bbox" || key === "bounds" || key === "extent") && raw) {
          const nums = raw.split(",").map(v => Number(v.trim()));
          if (nums.length === 4 && nums.every(Number.isFinite)) item.imageBbox = nums;
        } else if ((key === "corners" || key === "quad") && raw) {
          const pts = raw.split(";").map(p => p.split(",").map(v => Number(v.trim())));
          if (pts.length >= 3 && pts.every(p => p.length === 2 && p.every(Number.isFinite))) item.imageCorners = pts;
        } else if (key === "opacity" && Number.isFinite(number)) item.opacity = Math.max(0, Math.min(1, number));
        else if ((key === "attr" || key === "attribution") && raw) item.attribution = raw;
      });
      parseScaleVisOpts(parts, item);
      layers.push(item);
      layerState.set(id, item);
      layerOrder.push(id);
    }

    // geotiff:(cog:/tiff:) タイトル | GeoTIFF/COG URL | 出典 | off / opacity=0-1 /
    //   mode=auto|tiles|overlay / maxsize=px(overlay出力上限・既定2048) /
    //   band=n|bands=r,g,b(1始まり) / resample=nearest|bilinear / proxy=on /
    //   colormap=名|#hex,…|値:#hex,… / colormap-invert=on / hillshade=az,el,z /
    //   stretch=minmax / min=値 / max=値 / nodata=値 /
    //   bbox=W,S,E,N または corners=（ジオリファレンス無し画像の配置指定）
    // geotiff.js でクライアント側デコードする。mode=tiles は EPSG:4326/3857 の
    // 軸平行ラスタをタイル分割描画（COG のオーバービュー+Range Request で
    // ズーム連動の部分読み）。mode=overlay は単一キャンバスの地表クランプ
    // （image: 行と同じ経路・地形/3D Tiles ドレープ可・任意座標系対応）。
    // 既定 auto はタイル可能なラスタなら tiles、それ以外は overlay
    if (isGeoTiffType(type)) {
      const parts = value.split("|").map(part => part.trim());
      const title = parts[0];
      const url = resolveProjectUrl(parts[1]);
      const off = parts.some(part => /^(off|false)$/i.test(part));
      if (!title || !url) return;
      const { group, title: displayTitle, exclusiveGroup } = parseLayerTitle(title);
      const id = `inspector-layer-${inspectorLayerIndex++}`;
      const item = { id, title: displayTitle, sourceTitle: title, sourceLine: line, type, url, visible: !off, attribution: parseAttributionField(parts[2]), group, exclusiveGroup, opacity: 1, proxy: false };
      parts.slice(2).forEach(part => {
        const eq = part.indexOf("=");
        if (eq < 0) return;
        const key = part.slice(0, eq).trim().toLowerCase();
        const raw = part.slice(eq + 1).trim();
        const number = Number(raw);
        if (key === "opacity" && Number.isFinite(number)) item.opacity = Math.max(0, Math.min(1, number));
        else if (key === "mode" && /^(auto|tiles|tile|overlay|drape)$/i.test(raw)) {
          item.gtMode = /^(overlay|drape)$/i.test(raw) ? "overlay" : (/^tile/i.test(raw) ? "tiles" : "auto");
        }
        else if ((key === "maxsize" || key === "maxpixels" || key === "size") && Number.isInteger(number) && number > 0) item.maxSize = number;
        else if ((key === "band" || key === "bands") && raw) {
          const list = raw.split(",").map(v => Number(v.trim())).filter(v => Number.isInteger(v) && v > 0);
          if (list.length) item.bands = list;
        }
        else if (key === "resample" && /^(nearest|bilinear)$/i.test(raw)) item.resample = raw.toLowerCase();
        else if (key === "proxy") item.proxy = /^(on|true|auto)$/i.test(raw);
        // ラスタレンダラ再現（QGIS 連携 #52）: colormap= 疑似カラー /
        // hillshade=az,el,z 陰影 / stretch=minmax 全体統計ストレッチ /
        // min=/max= 明示値域 / nodata= 透過値 / invert=on ランプ反転
        else if ((key === "colormap" || key === "pseudocolor" || key === "ramp") && raw) item.colormap = raw;
        else if (key === "colormap-invert" || key === "invert") item.colormapInvert = /^(on|true|yes|1)$/i.test(raw);
        else if ((key === "hillshade" || key === "shade") && raw) {
          if (/^(on|true|yes|1)$/i.test(raw)) item.hillshade = { az: 315, el: 45, z: 1 };
          else {
            const nums = raw.split(",").map(v => Number(v.trim()));
            if (nums.some(Number.isFinite)) {
              item.hillshade = {
                az: Number.isFinite(nums[0]) ? nums[0] : 315,
                el: Number.isFinite(nums[1]) ? nums[1] : 45,
                z: Number.isFinite(nums[2]) ? nums[2] : 1,
              };
            }
          }
        }
        else if (key === "stretch" && raw) item.stretch = raw.toLowerCase();
        else if ((key === "min" || key === "vmin") && Number.isFinite(number)) item.gtMin = number;
        else if ((key === "max" || key === "vmax") && Number.isFinite(number)) item.gtMax = number;
        else if (key === "nodata" && Number.isFinite(number)) item.nodata = number;
        else if ((key === "bbox" || key === "bounds" || key === "extent") && raw) {
          const nums = raw.split(",").map(v => Number(v.trim()));
          if (nums.length === 4 && nums.every(Number.isFinite)) item.imageBbox = nums;
        }
        else if ((key === "corners" || key === "quad") && raw) {
          const pts = raw.split(";").map(p => p.split(",").map(v => Number(v.trim())));
          if (pts.length >= 3 && pts.every(p => p.length === 2 && p.every(Number.isFinite))) item.imageCorners = pts;
        }
        else if ((key === "attr" || key === "attribution") && raw) item.attribution = raw;
      });
      parseScaleVisOpts(parts, item);
      layers.push(item);
      layerState.set(id, item);
      layerOrder.push(id);
    }

    // model: タイトル | glTF/GLB URL | 出典 | lon= | lat= | h= | scale= | heading= | pitch= | roll=
    // 単体 3D モデルの配置。lon=/lat= は必須、h= は楕円体高(m)
    if (type === "model") {
      const parts = value.split("|").map(part => part.trim());
      const title = parts[0];
      const url = resolveProjectUrl(parts[1]);
      const off = parts.some(part => /^(off|false)$/i.test(part));
      if (!title || !url) return;
      const { group, title: displayTitle, exclusiveGroup } = parseLayerTitle(title);
      const id = `inspector-layer-${inspectorLayerIndex++}`;
      const item = { id, title: displayTitle, sourceTitle: title, sourceLine: line, type, url, visible: !off, attribution: parseAttributionField(parts[2]), group, exclusiveGroup, height: 0, scale: 1, heading: 0, pitch: 0, roll: 0 };
      parts.slice(2).forEach(part => {
        const eq = part.indexOf("=");
        if (eq < 0) return;
        const key = part.slice(0, eq).trim().toLowerCase();
        const raw = part.slice(eq + 1).trim();
        const number = Number(raw);
        if ((key === "lon" || key === "lng") && Number.isFinite(number)) item.lon = number;
        else if (key === "lat" && Number.isFinite(number)) item.lat = number;
        else if ((key === "h" || key === "height") && Number.isFinite(number)) item.height = number;
        else if (key === "scale" && Number.isFinite(number)) item.scale = number;
        else if (key === "minimumpixelsize" && Number.isFinite(number)) item.minimumPixelSize = number;
        else if ((key === "heading" || key === "hdeg" || key === "d") && Number.isFinite(number)) item.heading = number;
        else if ((key === "pitch" || key === "p") && Number.isFinite(number)) item.pitch = number;
        else if ((key === "roll" || key === "r") && Number.isFinite(number)) item.roll = number;
        else if ((key === "attr" || key === "attribution") && raw) item.attribution = raw;
        // modelopts=<JSON>: ModelGraphics の残り引数を一括指定(engine-cesium 監査)。
        // 例: modelopts={"colorBlendMode":"mix","colorBlendAmount":0.5,"runAnimations":false,
        //   "imageBasedLightingFactor":[1,1],"distanceDisplayCondition":[0,5000],
        //   "nodeTransformations":{"Node":{"translation":[0,0,1]}},"articulations":{"a b":30}}
        else if (key === "modelopts" || key === "modeloptions") {
          try { item.modelOpts = JSON.parse(raw); } catch (_) { /* JSON 不正は無視 */ }
        }
      });
      parseScaleVisOpts(parts, item);
      layers.push(item);
      layerState.set(id, item);
      layerOrder.push(id);
    }
  });
  setQgisProjectVariables(projectVariables);

  // プラグイン宣言レイヤーは inspector テキスト由来ではないため、
  // パース後に末尾へ再登録する
  for (const item of pluginLayers) {
    layers.push(item);
    layerState.set(item.id, item);
    layerOrder.push(item.id);
  }
  // インラインデータの一時レイヤーも同様に再登録する
  for (const item of dataLayers) {
    layers.push(item);
    layerState.set(item.id, item);
    layerOrder.push(item.id);
  }

  // plugin: 行の宣言を plugin-loader へ通知（カタログ/ストレージからのロード・停止は
  // loader が差分管理する。kasugaiApi 未初期化の起動直前呼び出しでは skip され、
  // 起動時の loadPlugins が最新 specs を読むので問題ない）
  window.kasugaiApi?.emit("inspector-plugins-changed", { plugins: window.kasugaiApi.getInspectorPlugins() });

  syncGoogle3dTilesLayer();
  basemaps.splice(0, basemaps.length, ...parsedBasemaps);
  // base: の先頭が既定。transparent/none の特殊行があれば地表透明/ベースマップなしに
  globeHidden = parsedBaseMode === "hide";
  selectedBasemap = parsedBaseMode ? null : (basemaps[0] || null);
  cameraPresets.splice(0, cameraPresets.length, ...parsedCameras);
  // bookmark: 行の XML を非同期で読み込み、カメラプリセットへ追加する
  void loadInspectorBookmarks(inspectorBookmarkSpecs.slice());
  const uniqueFlyPaths = [...new Map(flyPaths.map(path => [path.url, path])).values()];
  flyPaths.splice(0, flyPaths.length, ...uniqueFlyPaths);
  applyPanelTitle(parsedPanelTitle);
  renderBasemapSelector();
  renderPresets();
  renderLayerList();
  updateThemeSelect();
  syncLizmapBasemapButton(inspectorLinks);
  updatePortalUI();
  kascDash().updateButton();
  renderFlyPathSelect();
  void ensureDrawnRouteFlyPath();
  refreshLayers();
  updateSearchProvider();
  // portal: 行があり open=manual でなければ起動時(プロジェクト読込後の初回)に
  // ポータルを自動表示する。インスペクタ再適用では再表示しない
  if (!portalAutoOpened && inspectorPortalSpec?.enabled && inspectorPortalSpec.open !== "manual") {
    portalAutoOpened = true;
    openPortal();
  }
  // scene3d: 行の反映(#60)。背景色/SkyBox は updateUndergroundView が
  // spec を参照して再計算する。影・大気はここで適用する
  if (inspectorScene3dSpec) {
    try {
      if (inspectorScene3dSpec.shadows) {
        viewer.scene.shadowMap.enabled = true;
        const inp = document.querySelector("#effect-shadows");
        if (inp) inp.checked = true;
      }
      if (inspectorScene3dSpec.atmosphere === false && viewer.scene.skyAtmosphere) {
        viewer.scene.skyAtmosphere.show = false;
        const atm = document.querySelector("#effect-sky-atmosphere");
        if (atm) atm.checked = false;
      }
      // ポストプロセス系 spec は設定画面のコントロールを駆動してから反映する
      // (パネル状態と実効値を一致させるため)
      const syncCheck = (sel, v) => { const el = document.querySelector(sel); if (el && typeof v === "boolean") el.checked = v; };
      syncCheck("#effect-ao", inspectorScene3dSpec.ao);
      syncCheck("#effect-fxaa", inspectorScene3dSpec.fxaa);
      syncCheck("#effect-bloom", inspectorScene3dSpec.bloom);
      syncCheck("#effect-ground-atmosphere", inspectorScene3dSpec.groundAtmosphere);
      if (inspectorScene3dSpec.tonemap) {
        const tmSel = document.querySelector("#effect-tonemap");
        if (tmSel) tmSel.value = inspectorScene3dSpec.tonemap;
      }
      if (inspectorScene3dSpec.material !== undefined) {
        const matSel = document.querySelector("#effect-globe-material");
        if (matSel) matSel.value = inspectorScene3dSpec.material;
      }
      // specmap=<url>|off: 鏡面反射環境マップ(KTX2)。IBL 品質向上用。
      // "default" は undefined 代入で内蔵既定マップへ復帰
      if (inspectorScene3dSpec.specularMaps) {
        try { viewer.scene.specularEnvironmentMaps = inspectorScene3dSpec.specularMaps === "default" ? undefined : inspectorScene3dSpec.specularMaps; } catch (_) {}
      }
      // shcoeffs=<JSON 9×[r,g,b]>: 拡散 IBL 球面調和係数
      if (Array.isArray(inspectorScene3dSpec.shCoeffs)) {
        try {
          const coeffs = inspectorScene3dSpec.shCoeffs.map(c => Cesium.Cartesian3.fromArray(c.map(Number)));
          if (coeffs.length === 9) viewer.scene.sphericalHarmonicCoefficients = coeffs;
        } catch (_) {}
      }
      updateUndergroundView();
      updateEffectSettings();
      // UI を持たないライブラリステージ(blur/silhouette 等)は API 経路で直接付け外し
      if (inspectorScene3dSpec.postStages) {
        for (const [stageName, stageOn] of Object.entries(inspectorScene3dSpec.postStages)) {
          applyPostStageApi(stageName, stageOn);
        }
      }
      // ScreenSpaceCameraController の個別フラグ。updateUndergroundView が
      // minimumZoomDistance=1 を書き直すため、spec はその後に適用する
      const ssec = viewer.scene.screenSpaceCameraController;
      if (Number.isFinite(inspectorScene3dSpec.minZoom)) ssec.minimumZoomDistance = inspectorScene3dSpec.minZoom;
      if (Number.isFinite(inspectorScene3dSpec.maxZoom)) ssec.maximumZoomDistance = inspectorScene3dSpec.maxZoom;
      // tilt=on|off は enableTilt。上下視点(2D)トグルの切替時はそちらが優先される
      if (typeof inspectorScene3dSpec.tilt === "boolean") ssec.enableTilt = inspectorScene3dSpec.tilt;
      // sscc=<JSON>: SSCC の残り全フラグを型検査付きで一括適用
      if (inspectorScene3dSpec.sscc && typeof inspectorScene3dSpec.sscc === "object") {
        applySsccSpec(ssec, inspectorScene3dSpec.sscc);
      }
    } catch (_) { /* 対応なし */ }
  }
  void applyInspectorCloud(inspectorCloudSpec);
  liveConfigureFromSpec();
  if (flyResume) {
    // 描画ルートは IndexedDB から非同期（直列キュー）で再登録される。
    // まず手動ウォークへ即座にフォールバックして入力を解放しつつ、同一タイトルの
    // ルートが再登録されたら位置・再生状態ごと復帰する（登録タイミングに依存しないようポーリング）
    void (async () => {
      let restored = false;
      for (let i = 0; i < 50 && !restored; i++) {
        uiHooks.resumeManualWalk?.();
        restored = await Promise.resolve(uiHooks.resumeFlyPathByTitle?.(flyResume.title, flyResume.distance, flyResume.active) ?? false).catch(() => false);
        if (!restored) await new Promise(resolve => setTimeout(resolve, 100));
      }
    })();
  }
}

// ---- QGIS ライブ双方向連携(#62) ----
// applyInspector で拾った live: 行を shared/live.js へ反映し、
// live.json ポーリング・/api/command liveSync・カメラ/選択逆通知を制御する
function liveConfigureFromSpec() {
  configureLive({ live: inspectorLiveSpec }, {
    baseUrl: kascBaseUrl() || (currentProjectId ? projectsBaseUrl(currentProjectId) : null),
    kascUrl: currentKascUrl || null,
    applyKascText: liveApplyKascText,
    getView: () => {
      const c = Cesium.Cartographic.fromCartesian(viewer.camera.position);
      if (!c) return {};
      // 正典 latitude/longitude/height はカメラ空中位置。QGIS へ送る
      // 画面中央の地表位置は center_latitude/longitude として分け、
      // 変換自体は shared/live.js 側で一元化する。
      const canvas = viewer.canvas;
      const cx = canvas ? canvas.clientWidth / 2 : 0;
      const cy = canvas ? canvas.clientHeight / 2 : 0;
      const picked = (cx > 0 && cy > 0)
        ? viewer.camera.pickEllipsoid(new Cesium.Cartesian2(cx, cy), Cesium.Ellipsoid.WGS84)
        : null;
      const center = picked ? Cesium.Cartographic.fromCartesian(picked) : c;
      const centerLat = center.latitude * 180 / Math.PI;
      const centerLon = center.longitude * 180 / Math.PI;
      const height = c.height;
      const pitch = viewer.camera.pitch * 180 / Math.PI;
      // 傾斜時の画面中央縮尺はカメラ垂直高ではなく中心視線距離で決まる。
      // 実ビューポート高と実垂直FOVを使い、QGIS 側 mpp3857 ベースの
      // ズームと同じ定義へ揃える。
      const tiltRad = Math.max(0, Math.min(Math.PI / 2, viewer.camera.pitch + Math.PI / 2));
      const range = picked
        ? Cesium.Cartesian3.distance(viewer.camera.position, picked)
        : (Number.isFinite(height) && Math.cos(tiltRad) > 1e-6 ? height / Math.cos(tiltRad) : height);
      const fovy = Cesium.Math.toDegrees(viewer.camera.frustum.fovy || viewer.camera.frustum.fov || Math.PI / 3);
      return {
        latitude: c.latitude * 180 / Math.PI,
        longitude: c.longitude * 180 / Math.PI,
        height,
        pitch,
        heading: viewer.camera.heading * 180 / Math.PI,
        center_latitude: centerLat,
        center_longitude: centerLon,
        zoom: Number.isFinite(range)
          ? camToZoomView({ latitude: centerLat, height: range }, viewer.canvas.clientHeight || 512, fovy) : undefined,
      };
    },
    applySelection: sel => void applyQgisSelection(sel),
    addLiveLayer: addLiveQgisLayer,
  });
  // live セッション有無に合わせて接続バッジを出し分ける
  syncLivePanel();
}

// ---- QGIS 側選択 → 地物ハイライト(#62 双方向) ----
// /live/state の qgis_selection / liveSync selection プッシュを受け、
// 該当レイヤの一致地物だけを黄色のオーバーレイ DataSource で表示する
let qgisSelDs = null;
function qgisSelFeatureId(f) {
  return f?.id ?? f?.properties?.id ?? f?.properties?.fid ?? f?.properties?.FID;
}
function collectQgisSelectedFeatures(sel) {
  if (Array.isArray(sel?.features)) return sel;
  const specs = Array.isArray(sel?.layers) ? sel.layers
    : (sel?.layer || Array.isArray(sel?.ids) ? [sel] : []);
  const features = [];
  const items = [...layers, ...tileLayers];
  for (const spec of specs) {
    const title = normKascTitle(String(spec.layer || spec.title || ""));
    if (!title) continue;
    const leaf = title.split("/").pop();
    const item = items.find(it => normKascTitle(it.sourceTitle || it.title || "") === title)
      || items.find(it => normKascTitle(it.sourceTitle || it.title || "").split("/").pop() === leaf);
    const gj = item?.geojsonSource || item?._geojson;
    const ids = new Set((spec.ids || []).map(v => String(v)));
    for (const f of gj?.features || []) {
      const fid = qgisSelFeatureId(f);
      if (fid != null && ids.has(String(fid))) features.push(f);
    }
  }
  return { type: "FeatureCollection", features };
}
async function applyQgisSelection(sel) {
  const fc = collectQgisSelectedFeatures(sel);
  try { if (qgisSelDs) { viewer.dataSources.remove(qgisSelDs, true); } } catch (_) {}
  qgisSelDs = null;
  if (fc.features.length) {
    const selCol = cssToCesiumColor(getSelectionColor());
    try {
      qgisSelDs = await Cesium.GeoJsonDataSource.load(fc, {
        stroke: selCol,
        fill: selCol.withAlpha(SEL_FILL_ALPHA + 0.07),
        clampToGround: true,
      });
      for (const ent of qgisSelDs.entities.values) {
        if (ent.billboard) {
          ent.billboard = undefined;
          ent.point = new Cesium.PointGraphics({
            pixelSize: 11, color: selCol,
            outlineColor: Cesium.Color.fromCssColorString(SEL_POINT_OUTLINE), outlineWidth: 2,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          });
        }
      }
      await viewer.dataSources.add(qgisSelDs);
    } catch (_) { qgisSelDs = null; }
  }
  requestRender();
}

// ---- 地物選択ハイライト(地図上のクリックで選択した地物を強調) ----
// QGIS の「選択地物表示」に相当。選択色/反転モードは shared/selection.js の
// 共通設定(表示>一般タブ)を全エンジンで共有する。QGIS 側選択(qgisSelDs)とは
// 別の CustomDataSource で保持し、互いの更新で消し合わない
let localSelDs = null;
const selTileRestore = []; // 3D Tiles 地物の色上書きを戻す退避 {feature,color,baseCss}
const localSelState = { items: [] }; // 再描画用 {shapes:[{kind,...}], baseCss}

function ensureLocalSelDs() {
  if (!localSelDs) {
    localSelDs = new Cesium.CustomDataSource("kasugai-selection");
    viewer.dataSources.add(localSelDs);
  }
  return localSelDs;
}

function cssToCesiumColor(css, alpha = 1) {
  const c = parseCssColor(css); // 既存ヘルパー: css → Cesium.Color
  if (!c) return Cesium.Color.YELLOW.withAlpha(alpha);
  return c.withAlpha(alpha);
}

// entity の描画ジオメトリを選択オーバーレイ用の shape に正規化する
// 反転マスク適用地物は _qmlInvHier(適用前の元 hierarchy)を使い、
// 世界矩形マスクがハイライトされないようにする
function entityToSelShape(entity, time) {
  try {
    const inv = entity._qmlInvHier;
    if (inv) {
      const hs = Array.isArray(inv) ? inv : [inv];
      const shapes = [];
      for (const h of hs) {
        if (h?.positions?.length >= 3) {
          shapes.push({ kind: "polygon", positions: h.positions,
            holes: (h.holes || []).map(hh => hh.positions || []) });
        }
      }
      if (shapes.length) return shapes;
    }
    if (entity.polygon?.hierarchy) {
      const h = entity.polygon.hierarchy.getValue(time);
      if (h?.positions?.length >= 3) {
        return [{
          kind: "polygon", positions: h.positions,
          holes: (h.holes || []).map(hh => hh.positions || []),
        }];
      }
    }
    if (entity.polyline?.positions) {
      const positions = entity.polyline.positions.getValue(time);
      if (positions?.length >= 2) return [{ kind: "line", positions }];
    }
    const pos = getEntityPosition(entity);
    if (pos) return [{ kind: "point", position: pos }];
  } catch (_) { /* 取得不能は選択対象外 */ }
  return null;
}

// GeoJSON ジオメトリ → shape 配列(Multi 系は展開)
function geomToSelShapes(geom) {
  const pt = c => Cesium.Cartesian3.fromDegrees(c[0], c[1], c[2] || 0);
  const line = cs => ({ kind: "line", positions: cs.map(pt) });
  const poly = cs => ({ kind: "polygon", positions: (cs[0] || []).map(pt), holes: cs.slice(1).map(r => r.map(pt)) });
  try {
    switch (geom?.type) {
      case "Point": return [{ kind: "point", position: pt(geom.coordinates) }];
      case "MultiPoint": return geom.coordinates.map(c => ({ kind: "point", position: pt(c) }));
      case "LineString": return [line(geom.coordinates)];
      case "MultiLineString": return geom.coordinates.map(line);
      case "Polygon": return [poly(geom.coordinates)];
      case "MultiPolygon": return geom.coordinates.map(poly);
      case "GeometryCollection": return (geom.geometries || []).flatMap(geomToSelShapes);
    }
  } catch (_) { /* 不正ジオメトリは無視 */ }
  return [];
}

// 反転モード用に entity の現在の塗り/線色を css で取り出す(取れなければ null)
function entityBaseCss(entity, time) {
  const hex = c => c?.toCssHexString?.() || null;
  try {
    if (entity.polygon) {
      return hex(entity.polygon.material?.color?.getValue?.(time))
        || hex(entity.polygon.outlineColor?.getValue?.(time));
    }
    if (entity.polyline) return hex(entity.polyline.material?.color?.getValue?.(time));
    if (entity.point) return hex(entity.point.color?.getValue?.(time));
    if (entity.billboard) return hex(entity.billboard.color?.getValue?.(time));
    if (entity.label) return hex(entity.label.fillColor?.getValue?.(time));
  } catch (_) { /* マテリアル非対応はフォールバック色 */ }
  return null;
}

function addSelShape(ds, shape, css) {
  const line = cssToCesiumColor(css, 1);
  if (shape.kind === "point") {
    ds.entities.add({
      position: shape.position,
      point: {
        pixelSize: 11, color: line,
        outlineColor: Cesium.Color.fromCssColorString(SEL_POINT_OUTLINE), outlineWidth: 2,
        heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
      },
    });
    return;
  }
  if (shape.kind === "line") {
    ds.entities.add({ polyline: { positions: shape.positions, width: SEL_LINE_WIDTH + 1, material: line, clampToGround: true } });
    return;
  }
  if (shape.kind === "polygon") {
    const holes = (shape.holes || []).filter(h => h.length >= 3).map(h => new Cesium.PolygonHierarchy(h));
    ds.entities.add({
      polygon: {
        hierarchy: new Cesium.PolygonHierarchy(shape.positions, holes),
        material: cssToCesiumColor(css, SEL_FILL_ALPHA),
        height: 0, heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
        outline: false, // 外周は太線ポリラインで縁取る(outlineWidth は Windows で 1px 固定)
      },
    });
    const ring = shape.positions.concat([shape.positions[0]]);
    ds.entities.add({ polyline: { positions: ring, width: SEL_LINE_WIDTH, material: line, clampToGround: true } });
    for (const h of shape.holes || []) {
      if (h.length >= 3) ds.entities.add({ polyline: { positions: h.concat([h[0]]), width: SEL_LINE_WIDTH, material: line, clampToGround: true } });
    }
  }
}

function clearLocalSelection() {
  if (localSelDs) localSelDs.entities.removeAll();
  for (const { feature, color } of selTileRestore.splice(0)) {
    try { feature.color = color; } catch (_) {}
  }
  localSelState.items = [];
  requestRender();
}

// 保持中の選択を現在の設定色/モードで描き直す(設定変更時にも使う)
function redrawLocalSelection() {
  if (!localSelState.items.length && !selTileRestore.length) return;
  const ds = ensureLocalSelDs();
  ds.entities.removeAll();
  for (const it of localSelState.items) {
    const css = resolveSelColor(it.baseCss);
    for (const shape of it.shapes) addSelShape(ds, shape, css);
  }
  for (const t of selTileRestore) {
    try { t.feature.color = cssToCesiumColor(resolveSelColor(t.baseCss)); } catch (_) {}
  }
  requestRender();
}

// 属性ピックの結果を選択ハイライトへ反映する(records は dedup 済み)
function updateLocalSelection(records, time) {
  clearLocalSelection();
  for (const rec of records || []) {
    const picked = rec.picked;
    if (picked instanceof Cesium.Cesium3DTileFeature) {
      // ジオメトリを持たないため地物自体の色を上書きする
      try {
        const orig = picked.color?.clone?.() || Cesium.Color.WHITE;
        selTileRestore.push({ feature: picked, color: orig, baseCss: orig?.toCssHexString?.() });
      } catch (_) { /* 色を持たない feature は無視 */ }
      continue;
    }
    if (Cesium.GeoJsonPrimitive && picked?.parentPrimitive instanceof Cesium.GeoJsonPrimitive) {
      const prim = picked.parentPrimitive;
      const fid = picked.featureId ?? picked.properties?.id ?? picked.properties?.fid;
      const f = prim._selIndex?.get(picked.properties)
        || (fid != null ? prim._selIndexId?.get(String(fid)) : null);
      const shapes = f?.geometry ? geomToSelShapes(f.geometry) : [];
      if (shapes.length) localSelState.items.push({ shapes, baseCss: null });
      continue;
    }
    if (rec.entity) {
      const shapes = entityToSelShape(rec.entity, time);
      if (shapes?.length) localSelState.items.push({ shapes, baseCss: entityBaseCss(rec.entity, time) });
    }
  }
  redrawLocalSelection();
}

// 表示範囲(EPSG:4326 の軸平行 bbox)。日付変更線またぎは正規化する
function currentViewBbox4326() {
  try {
    const r = viewer.camera.computeViewRectangle(viewer.scene.globe.ellipsoid);
    if (!r) return null;
    const norm = d => ((d + 180) % 360 + 360) % 360 - 180;
    const w = norm(Cesium.Math.toDegrees(r.west));
    const e = norm(Cesium.Math.toDegrees(r.east));
    const s = Math.max(-85, Math.min(85, Cesium.Math.toDegrees(r.south)));
    const n = Math.max(-85, Math.min(85, Cesium.Math.toDegrees(r.north)));
    if (!(e > w && n > s)) return null;
    return [w, s, e, n];
  } catch (_) { return null; }
}
// ---- QGIS オンデマンド地物読み込み(#62: GET /live/features) ----
// カタログの title を現在表示範囲(bbox)で取得して geojson レイヤー化し、
// liveSource を付けてカメラ停止ごとの範囲追従再取得対象にする
let liveLayerSeq = 0;
async function addLiveQgisLayer(title) {
  // 追加要求(QGIS Live タブのキュー)が重複した場合は既存レイヤを
  // 現在範囲で再取得する(重複エントリを増やさない)
  const t = String(title);
  const existing = layers.find(it => it.liveSource?.title === t);
  if (existing) {
    await reloadLiveLayer(existing);
    return { added: existing.geojsonSource?.features?.length ?? 0 };
  }
  // 同名レイヤが既に live kasc へ載っているなら二重追加しない
  // (キューの title は QGIS カタログ=kasc タイトルと一致する)。
  // 非表示(| off)なら追加要求を「表示にする」操作として扱う
  const inKasc = layers.find(it => (it.sourceTitle || it.title) === t);
  if (inKasc) {
    if (inKasc.visible === false) {
      inKasc.visible = true;
      renderLayerList();
      await refreshLayers();
    }
    return { added: 0, existing: true };
  }
  const bbox = currentViewBbox4326();
  const data = await liveQueryFeatures(t, { bbox, limit: 10000 });
  if (!data?.ok) throw new Error(data?.reason || data?.error || "query failed");
  const fc = data.geojson || { type: "FeatureCollection", features: [] };
  const url = URL.createObjectURL(new Blob(
    [JSON.stringify(fc)], { type: "application/geo+json" }));
  const item = {
    type: "geojson",
    title: String(title),
    sourceTitle: String(title),
    url,
    visible: true,
    id: `liveqgis-${(++liveLayerSeq).toString(36)}-${Date.now().toString(36)}`,
    liveSource: { title: String(title) },
    _idx: (layers.at(-1)?._idx ?? 0) + 1,
  };
  layers.push(item);
  layerOrder.push(item.id);
  layerState.set(item.id, item);
  renderLayerList();
  await refreshLayers();
  return { added: fc.features.length, truncated: !!data.truncated };
}
// liveSource レイヤーの表示範囲追従再取得(refreshViewportLayers から呼ばれる)
async function reloadLiveLayer(item) {
  const bbox = currentViewBbox4326();
  if (!bbox) return;
  const data = await liveQueryFeatures(item.liveSource.title, { bbox, limit: 10000 });
  if (!data?.ok) return;
  const fc = data.geojson || { type: "FeatureCollection", features: [] };
  item.geojsonSource = fc;
  const entry = vectorDataSources.find(e => e.id === item.id);
  const limited = limitGeoJsonFeatures(fc, getVectorEntityLimit(), item);
  const ds = await buildStyledGeoJsonDataSource(limited.source, getVectorDrapeFlags(), item);
  try { ds.show = item.visible; } catch (_) {}
  await viewer.dataSources.add(ds);
  removeOtherLayerDataSources(item, ds);
  if (entry) {
    viewer.dataSources.remove(entry.ds, false);
    entry.ds = ds;
  } else {
    vectorDataSources.push({ ds, id: item.id, title: item.title });
  }
  layerRuntimeTargets.set(item.id, ds);
  requestRender();
}

// live.json rev 検出後の適用本体。.kasc テキストが現行と同じなら
// 変更レイヤのデータ/スタイルだけ再読込(カメラ・他レイヤは維持)、
// テキストが変わっていれば applyInspector で全体適用(カメラは維持される)
async function liveApplyKascText(text, { changed = [], full = false } = {}) {
  const input = document.querySelector("#inspector-input");
  const current = (input?.value || "").trim();
  if (full || String(text || "").trim() !== current) {
    if (input) input.value = text;
    applyInspector(text);
    liveConfigureFromSpec();
    return;
  }
  const targets = new Set(
    changed.map(t => normKascTitle(t))
      .flatMap(t => [t, t.split("/").pop()]));
  const items = [...layers, ...tileLayers].filter(it =>
    !changed.length
    || targets.has(normKascTitle(it.sourceTitle || ""))
    || targets.has(normKascTitle(it.title || "")));
  for (const item of items) {
    try { await liveReloadItem(item); }
    catch (e) { console.warn("live reload failed:", item.title, e); }
  }
  buildVectorSearchIndex();
  updateVectorSearchUI();
  renderLayerList();
}

// 1レイヤーだけ再取得して DataSource を差し替える。
// デコーダ系(gpkg/duckdb/sql/geoparquet/flatgeobuf 等)は reloadVectorLayer、
// 生 geojson/layer は fetch し直して entity を作り直す。
// それ以外の型は全体再適用(applyInspector)にフォールバックする
async function liveReloadItem(item) {
  if (item.styleUrl) {
    qmlStyleCache.delete(item.styleUrl);
    item.qmlStyle = undefined;
  }
  const decoder = vectorDecoders.get(item.type);
  if (decoder) {
    await reloadVectorLayer(item);
    requestRender();
    return;
  }
  if ((item.type === "geojson" || item.type === "layer")
      && !item.renderPrimitive && !item.heat && item.url) {
    const entry = vectorDataSources.find(e => e.id === item.id);
    if (!entry) { applyInspector(document.querySelector("#inspector-input")?.value || ""); return; }
    vectorSourceCache.delete(`${item.id}|${item.url || ""}`);
    if (item.styleUrl) await ensureQmlStyle(item);
    const response = await fetch(item.url, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const geojson = normalizeGeoJsonCrs(await response.json());
    const limited = limitGeoJsonFeatures(geojson, getVectorEntityLimit(), item);
    const ds = await buildStyledGeoJsonDataSource(limited.source, getVectorDrapeFlags(), item);
    try { ds.show = item.visible; } catch (e) {}
    viewer.dataSources.remove(entry.ds, false);
    await viewer.dataSources.add(ds);
    removeOtherLayerDataSources(item, ds);
    // refreshLayers との並走でエントリが入れ替わっている場合に備え取り直す
    const liveEntry = vectorDataSources.find(e => e.id === item.id);
    if (liveEntry) liveEntry.ds = ds;
    else vectorDataSources.push({ ds, id: item.id, title: item.title });
    layerRuntimeTargets.set(item.id, ds);
    item.geojsonSource = geojson;
    requestRender();
    return;
  }
  // タイル/3dtiles/image/geotiff 等は全体再適用で反映
  applyInspector(document.querySelector("#inspector-input")?.value || "");
}

// inspector の cloud: 行を実行する。/api/cloud/* はローカルサーバー版のみ
// 登録されるため、静的配信・Cloud Run 環境では status が取れず自動的に何もしない。
// 同一内容で接続済みなら serve を投げ直さない(再適用ごとの rclone 再起動を防ぐ)。
// 自発行した serve については発行時 spec をキーに記憶し、フォルダURL指定のような
// status から完全一致を判定できないケースでも再 apply で再起動しないようにする。
let inspectorCloudAppliedKey = null;
async function applyInspectorCloud(spec) {
  if (!spec) return;
  let status = null;
  try {
    const response = await fetch(backendUrl("/api/cloud/status"), { cache: "no-store" });
    if (response.ok) status = await response.json();
  } catch {}
  if (!status) return;
  const setStatus = (text, isError = false) => {
    const el = document.querySelector("#cloud-status");
    if (!el) return;
    el.textContent = text;
    el.style.color = isError ? "#c0392b" : "";
  };
  const showServing = serving => {
    const el = document.querySelector("#cloud-serve-status");
    if (el) {
      el.textContent = serving
        ? `${serving.remote}:${serving.root || (serving.folderId ? `#${serving.folderId}` : "")} (port ${serving.port}, ${serving.readOnly ? "RO" : "RW"}${serving.drive ? `, ${serving.drive}:` : ""})`
        : t("cloud.serve.none");
    }
  };
  try {
    if (spec.stop) {
      inspectorCloudAppliedKey = null;
      // serving が見えなくても stop は投げる(serve 発行直後の反映待ちで
      // status が Null を返す間に抜けると、後から serve が残り続ける)
      await fetch(backendUrl("/api/cloud/stop"), { method: "POST" });
      setStatus(t("cloud.status.stopped"));
      showServing(null);
      return;
    }
    if (spec.off || !spec.remote) return;
    // rclone 未導入なら自動インストール(既定の配置先・install=off で無効化)。
    // インストール先は localStorage の設定値、未設定ならサーバー既定(Windows は C:\kasugai\rclone)
    if (!status.installed && spec.install) {
      setStatus(t("cloud.status.installing"));
      const installBody = {};
      let installDir = "";
      try { installDir = localStorage.getItem("kasugai.cloud.installDir") || ""; } catch (e) {}
      if (installDir) installBody.dir = installDir;
      const res = await fetch(backendUrl("/api/cloud/install"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(installBody),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(text || res.statusText);
      // 導入後の状態で serve を続行するため status を取り直す
      const res2 = await fetch(backendUrl("/api/cloud/status"), { cache: "no-store" });
      if (res2.ok) status = await res2.json();
      if (!status.installed) throw new Error(t("cloud.rclone.notInstalled"));
    }
    const key = JSON.stringify(spec);
    const serving = status.serving;
    if (serving
      && serving.remote === spec.remote
      && !!serving.readOnly === spec.readOnly
      && (serving.drive || "") === (spec.drive || "")
      && (inspectorCloudAppliedKey === key
        || (!/^https?:\/\//i.test(spec.root) && (serving.root || "") === spec.root))) {
      showServing(serving);
      return;
    }
    setStatus(t("cloud.status.connecting"));
    const body = { remote: spec.remote, root: spec.root, readOnly: spec.readOnly };
    // ドライブ割当は Windows のみ(他OSで渡すとサーバーが400を返す)
    if (spec.drive && status.os === "windows") body.drive = spec.drive;
    const response = await fetch(backendUrl("/api/cloud/serve"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(text || response.statusText);
    const data = text ? JSON.parse(text) : {};
    inspectorCloudAppliedKey = key;
    showServing(data.serving);
    setStatus(t("cloud.status.connected"));
    // クラウドタブの入力欄と揃えるため localStorage にも反映する
    try {
      localStorage.setItem("kasugai.cloud.remote", spec.remote);
      localStorage.setItem("kasugai.cloud.root", spec.root);
      localStorage.setItem("kasugai.cloud.perm", spec.readOnly ? "read" : "write");
      if (spec.drive) localStorage.setItem("kasugai.cloud.drive", spec.drive);
    } catch (e) {}
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), true);
  }
}

// tile.googleapis.com の URL には Maps API キー（BYO またはサーバー配布）を自動付与する。
// .kasc には key= を書かなくてよく、キーは設定に現れない
function withGoogleTileKey(url) {
  try {
    const u = new URL(url, window.location.href);
    if (u.hostname === "tile.googleapis.com" && !u.searchParams.get("key")) {
      const key = getMapsWsKey();
      if (!key) return url;
      u.searchParams.set("key", key);
      return u.toString();
    }
  } catch (e) {}
  return url;
}

// Google Photorealistic 3D Tiles: MapタブのトグルON時にレイヤ一覧へ自動追加する。
// inspectorテキストには書き込まないため .kasc エクスポートにAPIキーは含まれない。
const GOOGLE_3DTILES_LAYER_ID = "google-photorealistic-3dtiles";
function isGoogle3dTilesUrl(url) {
  try {
    return new URL(url, window.location.href).hostname === "tile.googleapis.com";
  } catch (e) { return false; }
}
function syncGoogle3dTilesLayer() {
  let enabled = false;
  let key = "";
  let toggleSet = false;
  try {
    const stored = localStorage.getItem("googleMaps3dTiles");
    toggleSet = stored !== null;
    enabled = stored === "1";
    key = localStorage.getItem("googleMapsApiKey") || "";
  } catch (e) {}
  // .kasc の 3dtiles: 行で Google Photorealistic が宣言済みならそちらを正本とし、
  // 組み込みレイヤーは追加しない(同名レイヤーの二重登録を防ぐ)。
  // トグルがユーザー操作で明示済みの場合のみ、宣言側の表示状態をトグルに同期する
  const declared = layers.find(item => item.id !== GOOGLE_3DTILES_LAYER_ID && item.type === "3dtiles" && isGoogle3dTilesUrl(item.url));
  const index = layers.findIndex(item => item.id === GOOGLE_3DTILES_LAYER_ID);
  if (declared) {
    if (index !== -1) {
      layers.splice(index, 1);
      layerState.delete(GOOGLE_3DTILES_LAYER_ID);
      const orderIndex = layerOrder.indexOf(GOOGLE_3DTILES_LAYER_ID);
      if (orderIndex !== -1) layerOrder.splice(orderIndex, 1);
    }
    if (toggleSet) declared.visible = enabled && Boolean(key);
    const toggleEl = document.querySelector("#google-3dtiles-toggle");
    if (toggleEl) toggleEl.checked = declared.visible;
    return;
  }
  if (enabled && key) {
    const url = `https://tile.googleapis.com/v1/3dtiles/root.json?key=${encodeURIComponent(key)}`;
    if (index === -1) {
      const item = { id: GOOGLE_3DTILES_LAYER_ID, title: "Google Photorealistic 3D Tiles", sourceTitle: "Google Photorealistic 3D Tiles", type: "3dtiles", url, visible: true, attribution: "Google", proxy: false };
      // 背景地図的存在のためレイヤ一覧の最上位に固定する
      layers.unshift(item);
      layerState.set(item.id, item);
      layerOrder.unshift(item.id);
    } else {
      layers[index].url = url;
    }
  } else if (index !== -1) {
    layers.splice(index, 1);
    layerState.delete(GOOGLE_3DTILES_LAYER_ID);
    const orderIndex = layerOrder.indexOf(GOOGLE_3DTILES_LAYER_ID);
    if (orderIndex !== -1) layerOrder.splice(orderIndex, 1);
  }
}

function setupThreeJs() {
  const container = document.querySelector("#cesium-container");
  const canvas = document.createElement("canvas");
  canvas.id = "three-canvas";
  canvas.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:1;";
  container.append(canvas);

  threeRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  threeRenderer.autoClear = false;
  threeRenderer.setPixelRatio(window.devicePixelRatio);
  const resize = () => {
    if (!viewer?.canvas) return;
    threeRenderer.setSize(viewer.canvas.clientWidth, viewer.canvas.clientHeight, false);
  };
  resize();
  window.addEventListener("resize", resize);

  threeScene = new THREE.Scene();
  threeScene.add(new THREE.HemisphereLight(0xffffff, 0x668080, 2.2));
  threeModel = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x168f84, roughness: 0.6, metalness: 0.1 }),
  );
  const modelPosition = Cesium.Cartesian3.fromDegrees(0, 0, 18);
  threeModel.position.set(modelPosition.x, modelPosition.y, modelPosition.z);
  threeModel.scale.setScalar(10000);
  threeModel.rotation.y = 0.6;
  threeScene.add(threeModel);

  threeCamera = new THREE.Camera();
  threeCamera.matrixAutoUpdate = false;

  viewer.scene.postRender.addEventListener(() => {
    if (!threeRenderer || !threeCamera) return;
    threeRenderer.state.reset();
    threeCamera.matrixWorldInverse.fromArray(viewer.camera.viewMatrix);
    threeCamera.matrixWorld.copy(threeCamera.matrixWorldInverse).invert();
    threeCamera.projectionMatrix.fromArray(viewer.camera.frustum.projectionMatrix);
    threeCamera.projectionMatrixInverse.copy(threeCamera.projectionMatrix).invert();
    threeRenderer.render(threeScene, threeCamera);
  });
}

function updateTopDownButton(is2D) {
  const topDownButton = document.querySelector("#top-down-button");
  if (!topDownButton) return;
  topDownButton.textContent = is2D ? "2D" : "3D";
  topDownButton.setAttribute("aria-label", is2D ? "2D top-down view" : "3D perspective view");
  topDownButton.setAttribute("title", is2D ? "2D top-down view" : "3D perspective view");
}

// 画面中央に映っている地表地点を返す。地形を優先し、拾えなければ楕円体で補完する
function pickGlobeScreenCenter() {
  const canvas = viewer.scene.canvas;
  const center = new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
  const ray = viewer.camera.getPickRay(center);
  if (!ray) return null;
  let cartesian = null;
  try {
    cartesian = viewer.scene.globe.pick(ray, viewer.scene) || null;
  } catch (e) { /* 初期化直後などpickできない場合は楕円体にフォールバック */ }
  return cartesian
    || viewer.camera.pickEllipsoid(center, viewer.scene.globe.ellipsoid)
    || null;
}

function setTopDown(is2D) {
  const ssec = viewer.scene.screenSpaceCameraController;
  ssec.enableTilt = !is2D;
  viewer.camera.constrainedAxis = is2D ? Cesium.Cartesian3.UNIT_Z : undefined;
  // 画面中央の地点を基点に、レイヤパネル側と同じ flyToFeature をそのまま使ってflyする。
  // heightにはカメラからその地点までの距離を渡し、切替前後で見え方のスケールを保つ。
  // pitch/headingはflyToFeatureが現在値を引き継ぐので省略（2D時は内部で-90°に固定される）。
  // 中央が地球を捉えない場合はカメラ真下の地点を基点にする
  const center = pickGlobeScreenCenter();
  const carto = center
    ? Cesium.Cartographic.fromCartesian(center)
    : Cesium.Cartographic.fromCartesian(viewer.camera.position);
  void flyToFeature(carto.latitude * 180 / Math.PI, carto.longitude * 180 / Math.PI, {
    height: center ? Cesium.Cartesian3.distance(viewer.camera.position, center) : carto.height,
  });
  updateTopDownButton(is2D);
}

function setupEvents() {
  document.querySelector("#basemap-select").addEventListener("change", event => {
    globeHidden = event.target.value === "__hide_globe__";
    if (!globeHidden) selectedBasemap = basemaps.find(b => b.id === event.target.value) || null;
    applyGlobeVisibility();
    updateMapAttribution();
    refreshLayers();
  });

  document.querySelector("#basemap-globe").addEventListener("click", openGoogleEarth);

  // cam プリセットの qgis_bookmarks XML / cam: 行テキスト 読込
  document.querySelector("#cams-import-file")?.addEventListener("change", async e => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const added = parseQgisBookmarksXml(await f.text()).map(bm => {
      const cam = qgisBookmarkToCam(bm);
      cam.bookmark = true;
      return cam;
    });
    if (!added.length) return;
    cameraPresets.push(...added);
    renderPresets();
  });
  document.querySelector("#cams-import-cam-file")?.addEventListener("change", async e => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const added = parseKasc(await f.text()).cams.map(c => ({
      title: c.name || "cam", latitude: c.latitude, longitude: c.longitude,
      height: c.height, pitch: c.pitch, heading: c.heading,
    }));
    if (!added.length) return;
    cameraPresets.push(...added);
    renderPresets();
  });

  document.querySelector("#apply-camera").addEventListener("click", () => {
    const next = {};
    ["longitude", "latitude", "height", "pitch", "heading"].forEach(key => {
      const value = Number(document.querySelector(`#camera-${key}`).value);
      if (Number.isFinite(value)) next[key] = value;
    });
    flyTo(next);
  });

  const searchProvider = document.querySelector("#search-provider");
  if (searchProvider) {
    searchProvider.addEventListener("change", () => {
      const searchYahooWarning = document.querySelector("#search-yahoo-warning");
      if (searchYahooWarning) searchYahooWarning.style.display = (searchProvider.value === "yahoo") ? "" : "none";
    });
  }
  updateSearchProvider();

  document.querySelector("#search-form").addEventListener("submit", async event => {
    event.preventDefault();
    const query = document.querySelector("#search-query").value.trim();
    const results = document.querySelector("#search-results");
    if (!query) {
      results.innerHTML = '<li style="padding:8px;color:#71818d;">' + escapeHtml(t("search.enterQuery")) + '</li>';
      return;
    }
    // 座標直入力("35.6,139.7"・DMS 等)はジオコーディングを通さずその地点へ FlyTo
    const coord = parseCoordinateQuery(query);
    if (coord) {
      results.innerHTML = `<li style="padding:8px;color:#52636d;">${escapeHtml(formatLatLng(coord.lat, coord.lng))}</li>`;
      void flyToFeature(coord.lat, coord.lng);
      return;
    }
    results.innerHTML = '<li style="padding:8px;color:#71818d;">' + escapeHtml(t("search.searching")) + '</li>';
    try {
      const provider = searchProviders[searchProvider?.value] || searchProviders.gsi;
      const items = await provider(query);
      const validItems = items.filter(item => Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
      if (!validItems.length) {
        results.innerHTML = '<li style="padding:8px;color:#71818d;">' + escapeHtml(t("search.noResults")) + '</li>';
        return;
      }
      const hasSvKey = !!getMapsWsKey();
      results.innerHTML = validItems.map((item, index) => `
        <li style="padding:0;border-bottom:1px solid #e4ecef;display:flex;align-items:stretch;">
          <button type="button" data-search-index="${index}" style="flex:1;min-width:0;padding:6px 8px;border:0;background:transparent;cursor:pointer;text-align:left;">
            <span style="display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.title)}</span>
            <span style="display:block;font-size:0.85em;color:#52636d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.address)}</span>
          </button>
          ${hasSvKey ? `<button type="button" data-sv-index="${index}" title="Street View" style="flex:0 0 auto;border:0;border-left:1px solid #e4ecef;background:transparent;cursor:pointer;padding:0 8px;font-size:0.85em;">SV</button>` : ""}
        </li>
      `).join("");
      results.querySelectorAll("[data-search-index]").forEach(button => {
        button.addEventListener("click", () => {
          const item = validItems[Number(button.dataset.searchIndex)];
          flyToFeature(item.latitude, item.longitude);
        });
      });
      results.querySelectorAll("[data-sv-index]").forEach(button => {
        button.addEventListener("click", () => {
          const item = validItems[Number(button.dataset.svIndex)];
          void openStreetViewAt(item.latitude, item.longitude);
        });
      });
    } catch (error) {
      results.innerHTML = `<li style="padding:8px;color:#a82020;">${escapeHtml(error instanceof Error ? error.message : t("search.failed"))}</li>`;
    }
  });

  const streetviewPickBtn = document.querySelector("#streetview-pick");
  if (streetviewPickBtn) {
    streetviewPickBtn.addEventListener("click", () => {
      streetViewPickMode = !streetViewPickMode;
      updateStreetViewPickButton();
      void updateStreetViewPickCoverage();
    });
  }
  const streetviewCoverage = document.querySelector("#streetview-coverage");
  if (streetviewCoverage) {
    streetviewCoverage.addEventListener("change", event => {
      svCoverageAutoOn = false; // 手動操作は自動制御を解除
      setStreetViewCoverage(event.target.checked);
    });
  }

  document.querySelector("#terrain-toggle").addEventListener("change", event => {
    terrainEnabled = event.target.checked;
    refreshLayers();
  });

  // 地形の誇張（CesiumJS 1.113+ の scene.verticalExaggeration。地形と 3D Tiles に同時に効く）
  const terrainExaggInput = document.querySelector("#terrain-exaggeration");
  if (terrainExaggInput) {
    terrainExaggInput.addEventListener("input", event => {
      const v = event.target.value === "" ? NaN : Number(event.target.value);
      if (Number.isFinite(v) && v >= 0) { viewer.scene.verticalExaggeration = v; requestRender(); }
    });
    document.querySelector("#terrain-exaggeration-reset")?.addEventListener("click", () => {
      terrainExaggInput.value = "1";
      terrainExaggInput.dispatchEvent(new Event("input"));
    });
  }

  // ---- 表示>一般タブ: 透過度スライダ・スケールバー・カーソル座標 ----
  const scalebarEl = document.querySelector("#cesium-scalebar");
  const coordsEl = document.querySelector("#cesium-coords");

  const basemapOpacityInput = document.querySelector("#display-basemap-opacity");
  const basemapOpacityValue = document.querySelector("#display-basemap-opacity-value");
  if (basemapOpacityInput) {
    basemapOpacityInput.addEventListener("input", event => {
      basemapOpacityFactor = Number(event.target.value) || 0;
      if (basemapOpacityValue) basemapOpacityValue.textContent = `${Math.round(basemapOpacityFactor * 100)}%`;
      if (basemapImageryLayer) basemapImageryLayer.alpha = (basemapImageryLayer._baseAlpha ?? 1) * basemapOpacityFactor;
      requestRender();
    });
  }
  const layerOpacityInput = document.querySelector("#display-layer-opacity");
  const layerOpacityValue = document.querySelector("#display-layer-opacity-value");
  if (layerOpacityInput) {
    layerOpacityInput.addEventListener("input", event => {
      layerOpacityFactor = Number(event.target.value) || 0;
      if (layerOpacityValue) layerOpacityValue.textContent = `${Math.round(layerOpacityFactor * 100)}%`;
      // タイル/ライブ描画などの ImageryLayer は alpha を直接更新する。
      // _baseAlpha 未設定のレイヤーは現在値を初回の基準値にする
      const len = viewer.imageryLayers.length;
      for (let i = 0; i < len; i++) {
        const l = viewer.imageryLayers.get(i);
        if (l === basemapImageryLayer) continue;
        if (!Number.isFinite(l._baseAlpha)) l._baseAlpha = l.alpha;
        l.alpha = l._baseAlpha * layerOpacityFactor;
      }
      // ベクター・画像オーバーレイ・GeoJsonPrimitive はスタイル側へ実効透過度を再適用する
      applyLayerOpacityFactorToVectors();
      requestRender();
    });
  }

  // 地物選択ハイライトの方式/色(shared/selection.js。全エンジン共通設定)
  initSelectionUI({
    modeSel: document.querySelector("#selection-mode"),
    colorInput: document.querySelector("#selection-color"),
    onChange: () => redrawLocalSelection(),
  });

  // スケールバー: 画面中心の地表までの距離からメートル/ピクセルを出し、
  // 概ね330pxになる全長を表示する。全長は4分割各区間が偶数になる
  // 1,2,5系の値のみ (200,1000,2000,5000,…)。camera.changed で更新
  function updateCesiumScalebar() {
    if (!scalebarEl) return;
    if (!document.querySelector("#display-scalebar")?.checked) { scalebarEl.hidden = true; return; }
    try {
      const canvas = viewer.canvas;
      const center = new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
      const ray = viewer.camera.getPickRay(center);
      const ground = ray && (viewer.scene.globe.pick(ray, viewer.scene) || viewer.camera.pickEllipsoid(center));
      if (!ground) { scalebarEl.hidden = true; return; }
      const dist = Cesium.Cartesian3.distance(viewer.camera.position, ground);
      const fovy = viewer.camera.frustum.fovy;
      const mpp = (2 * dist * Math.tan(fovy / 2)) / canvas.clientHeight;
      if (!Number.isFinite(mpp) || mpp <= 0) { scalebarEl.hidden = true; return; }
      const nice = scaleNiceCeil(mpp * 330);
      scalebarEl.style.width = `${Math.max(20, nice / mpp)}px`;
      scalebarEl.textContent = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`;
      scalebarEl.hidden = false;
    } catch (_) { scalebarEl.hidden = true; }
  }
  viewer.camera.changed.addEventListener(updateCesiumScalebar);
  document.querySelector("#display-scalebar")?.addEventListener("change", updateCesiumScalebar);
  setTimeout(updateCesiumScalebar, 1500);

  // カーソル座標(楕円体上の緯度経度。地形ピックは高負荷のため拾わない)
  viewer.canvas.addEventListener("pointermove", e => {
    if (!coordsEl) return;
    if (!document.querySelector("#display-coords")?.checked) { coordsEl.hidden = true; return; }
    const rect = viewer.canvas.getBoundingClientRect();
    const pos = new Cesium.Cartesian2(e.clientX - rect.left, e.clientY - rect.top);
    const cart = viewer.camera.pickEllipsoid(pos, viewer.scene.globe.ellipsoid);
    if (!cart) { coordsEl.hidden = true; return; }
    const c = Cesium.Cartographic.fromCartesian(cart);
    coordsEl.textContent = formatLatLng(c.latitude * 180 / Math.PI, c.longitude * 180 / Math.PI);
    coordsEl.hidden = false;
  });
  // ローカル座標系の対応点設定。「地図で拾う」は楕円面ピックで1点だけ受け取る
  installLocalCrsUI({
    anchor: document.querySelector("#coords-datum"),
    pickLatLng: cb => {
      viewer.canvas.addEventListener("click", ev => {
        const rect = viewer.canvas.getBoundingClientRect();
        const pos = new Cesium.Cartesian2(ev.clientX - rect.left, ev.clientY - rect.top);
        const cart = viewer.camera.pickEllipsoid(pos, viewer.scene.globe.ellipsoid);
        if (!cart) return;
        const c = Cesium.Cartographic.fromCartesian(cart);
        cb({ lat: c.latitude * 180 / Math.PI, lon: c.longitude * 180 / Math.PI });
      }, { once: true });
    },
  });
  document.querySelector("#display-coords")?.addEventListener("change", e => {
    if (coordsEl && !e.target.checked) coordsEl.hidden = true;
  });

  // ミニマップ: 左下の小地図に現在の表示範囲矩形を重ねる（shared/minimap.js・全エンジン共通）
  const minimap = createMinimap({
    container: "#minimap",
    checkbox: "#display-minimap",
    button: "#basemap-minimap",
    tileUrl: () => selectedBasemap?.url || "",
    getBounds: () => {
      const rect = viewer.camera.computeViewRectangle(viewer.scene.globe.ellipsoid);
      if (!rect) return null;
      const deg = r => Cesium.Math.toDegrees(r);
      return [[deg(rect.south), deg(rect.west)], [deg(rect.north), deg(rect.east)]];
    },
    // クリックした地点へ現在の高さ・姿勢のまま移動
    flyTo: ({ lng, lat }) => {
      const carto = viewer.camera.positionCartographic;
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(lng, lat, carto.height),
        orientation: { heading: viewer.camera.heading, pitch: viewer.camera.pitch, roll: 0 },
        duration: 0.6,
      });
    },
  });
  viewer.camera.changed.addEventListener(minimap.scheduleUpdate);
  viewer.camera.moveEnd.addEventListener(minimap.scheduleUpdate);
  // QGIS ライブ連携: カメラ停止で QGIS キャンバスへ逆通知(live: 行がある時のみ送る)。
  // Cesium の慣性移動では微小な移動が長引き moveEnd が発火しないことがあるため、
  // changed のデバウンスも併用する(送信可否・重複抑制は shared/live.js 側)。
  viewer.camera.moveEnd.addEventListener(() => liveNotifyCamera());
  let liveCameraNotifyTimer = null;
  viewer.camera.changed.addEventListener(() => {
    clearTimeout(liveCameraNotifyTimer);
    liveCameraNotifyTimer = setTimeout(() => liveNotifyCamera(), 400);
  });

  document.querySelector("#dem-source").addEventListener("change", event => {
    selectedDemSource = event.target.value;
    terrainEnabled = true;
    document.querySelector("#terrain-toggle").checked = true;
    refreshLayers();
  });

  document.querySelector("#basemap-drape-3dtiles").addEventListener("change", event => {
    basemapDrape3DTiles = event.target.checked;
    refreshLayers();
  });

  document.querySelector("#drape-google-3dtiles").addEventListener("change", event => {
    drapeGoogle3dTiles = event.target.checked;
    refreshLayers();
  });

  // ベースマップ→3D Tiles と Google 3D Tiles はタイルセット単位で分離できない
  // ため双方向に同期する（どちらかを切るともう片方も同じ ON/OFF になる）
  const drapeTiles3dSyncSelectors = ["#basemap-drape-3dtiles", "#drape-google-3dtiles"];
  drapeTiles3dSyncSelectors.forEach(sel => {
    document.querySelector(sel)?.addEventListener("change", event => {
      const on = event.target.checked;
      for (const other of drapeTiles3dSyncSelectors) {
        if (other === sel) continue;
        const el = document.querySelector(other);
        if (el && el.checked !== on) { el.checked = on; el.dispatchEvent(new Event("change", { bubbles: true })); }
      }
    });
  });

  document.querySelector("#basemap-drape-dem").addEventListener("change", event => {
    basemapDrapeDem = event.target.checked;
    refreshLayers();
  });

  // ドレープ対象地形ごとの適用レイヤー(DEM / 3D Tiles × XYZ / ベクター / 高速ドレープ)
  [
    ["#drape-xyz-dem", "dem", "xyz"],
    ["#drape-geojson-dem", "dem", "geojson"],
    ["#drape-geojson-primitive-dem", "dem", "primitive"],
    ["#drape-xyz-tiles3d", "tiles3d", "xyz"],
    ["#drape-geojson-tiles3d", "tiles3d", "geojson"],
    ["#drape-geojson-primitive-tiles3d", "tiles3d", "primitive"],
  ].forEach(([selector, target, kind]) => {
    document.querySelector(selector)?.addEventListener("change", event => {
      drapeLayers[target][kind] = event.target.checked;
      refreshLayers();
    });
  });

  // ベクター描画件数の上限(フリーズ防止)。変更時は全レイヤーを再描画して反映
  document.querySelector("#vector-entity-limit")?.addEventListener("change", () => refreshLayers());

  ["#effect-terrain-lighting", "#effect-translucency", "#effect-fog", "#effect-sky-atmosphere", "#effect-shadows", "#effect-depth-test",
    "#effect-ground-atmosphere", "#effect-fxaa", "#effect-ao", "#effect-bloom", "#effect-bw", "#effect-edge",
    "#effect-nightvision", "#effect-lensflare", "#effect-dof", "#effect-tonemap", "#effect-globe-material"].forEach(selector => {
    document.querySelector(selector)?.addEventListener("change", () => updateEffectSettings());
  });
  // 太陽日時コントロール（TZ選択＋日時入力＋スライダー）→ viewer.clock.currentTime
  mountSunControls({ tz: document.querySelector("#cesium-tz"), datetime: document.querySelector("#cesium-datetime"), hour: document.querySelector("#cesium-hour") },
    ms => { try { viewer.clock.currentTime = Cesium.JulianDate.fromDate(new Date(ms)); viewer.scene.requestRender?.(); } catch (_) {} });

  const transparencyInput = document.querySelector("#underground-transparency");
  const transparencyValue = document.querySelector("#underground-transparency-value");
  transparencyInput.addEventListener("input", event => {
    undergroundTransparency = Number(event.target.value);
    if (transparencyValue) transparencyValue.textContent = `${Math.round(undergroundTransparency * 100)}%`;
    updateUndergroundView();
    updateEffectSettings();
  });

  const undergroundDiveToggle = document.querySelector("#underground-dive-toggle");
  undergroundDiveToggle.checked = undergroundDiveEnabled;
  undergroundDiveToggle.addEventListener("change", event => {
    undergroundDiveEnabled = event.target.checked;
    updateUndergroundView();
  });

  // 効果設定を既定値へ戻す（時刻コントロールは対象外）
  document.querySelector("#effects-reset")?.addEventListener("click", () => {
    for (const [sel, on] of [
      ["#effect-terrain-lighting", false], ["#effect-translucency", false],
      ["#effect-fog", true], ["#effect-sky-atmosphere", true],
      ["#effect-shadows", false], ["#effect-depth-test", true],
      ["#underground-dive-toggle", true], ["#effect-ground-atmosphere", true],
      ["#effect-fxaa", false], ["#effect-ao", false], ["#effect-bloom", false],
      ["#effect-bw", false], ["#effect-edge", false], ["#effect-nightvision", false],
      ["#effect-lensflare", false], ["#effect-dof", false],
    ]) {
      const el = document.querySelector(sel);
      if (el && el.checked !== on) { el.checked = on; el.dispatchEvent(new Event("change", { bubbles: true })); }
    }
    // セレクト型は値を既定へ戻して change を発火させる
    for (const [sel, v] of [["#effect-tonemap", "PBR_NEUTRAL"], ["#effect-globe-material", ""]]) {
      const el = document.querySelector(sel);
      if (el && el.value !== v) { el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); }
    }
    const tr = document.querySelector("#underground-transparency");
    if (tr && Number(tr.value) !== 0) { tr.value = "0"; tr.dispatchEvent(new Event("input", { bubbles: true })); }
  });

  ["#cesium-sse", "#cesium-max-memory"].forEach(selector => {
    document.querySelector(selector).addEventListener("change", () => refreshLayers());
  });

  ["#cesium-dynamic-sse", "#cesium-cull-children", "#cesium-prefer-leaves", "#cesium-skip-lod"].forEach(selector => {
    document.querySelector(selector).addEventListener("change", () => refreshLayers());
  });

  function setClipStatus(message, isError = false) {
    const status = document.querySelector("#clip-status");
    status.textContent = message;
    status.style.color = isError ? "#a82020" : "";
  }

  function applyClip(type) {
    const normals = {
      ns: new Cesium.Cartesian3(1, 0, 0),
      ew: new Cesium.Cartesian3(0, 1, 0),
      h: new Cesium.Cartesian3(0, 0, 1),
    };
    const normal = normals[type];
    if (!normal) {
      activeClippingPlanes.planes = [];
      refreshLayers();
      setClipStatus(t("clip.cleared"));
      return;
    }
    try {
      activeClippingPlanes.planes = [createClippingPlaneFromEnu(normal)];
      refreshLayers();
      setClipStatus(t("clip.applied", { type: type.toUpperCase() }));
    } catch (error) {
      setClipStatus(t("clip.error", { error: error.message }), true);
    }
  }

  uiHooks.applyClip = applyClip;

  document.querySelector("#clip-ns").addEventListener("click", () => applyClip("ns"));
  document.querySelector("#clip-ew").addEventListener("click", () => applyClip("ew"));
  document.querySelector("#clip-h").addEventListener("click", () => applyClip("h"));
  document.querySelector("#clip-clear").addEventListener("click", () => applyClip("clear"));

  document.querySelector("#compass-button").addEventListener("click", () => {
    const c = Cesium.Cartographic.fromCartesian(viewer.camera.position);
    flyTo({
      latitude: c.latitude * 180 / Math.PI,
      longitude: c.longitude * 180 / Math.PI,
      height: c.height,
      pitch: viewer.camera.pitch * 180 / Math.PI,
      heading: 0,
    });
  });

  document.querySelector("#top-down-button").addEventListener("click", () => {
    setTopDown(viewer.scene.screenSpaceCameraController.enableTilt);
  });

  // ---- フルスクリーンボタン ----
  const fullscreenBtn = document.querySelector("#fullscreen-button");
  fullscreenBtn?.addEventListener("click", () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  });
  document.addEventListener("fullscreenchange", () => {
    const on = !!document.fullscreenElement;
    fullscreenBtn?.classList.toggle("nav-active", on);
    fullscreenBtn?.setAttribute("title", t(on ? "nav.exitFullscreen" : "nav.fullscreen"));
  });

  // ---- 表示履歴（前へ / 次へ）----
  // moveStart 時のカメラを退避し、moveEnd で実際に動いていれば「戻る」スタックへ積む。
  // 履歴ボタンによる flyTo は historyNavigating で記録対象から除外する
  const viewBackStack = [];
  const viewForwardStack = [];
  let pendingViewStart = null;
  let historyNavigating = false;
  const updateViewHistoryButtons = () => {
    const back = document.querySelector("#view-back");
    const fwd = document.querySelector("#view-forward");
    if (back) back.disabled = !viewBackStack.length;
    if (fwd) fwd.disabled = !viewForwardStack.length;
  };
  viewer.camera.moveStart.addEventListener(() => {
    if (!historyNavigating) pendingViewStart = snapshotCamera();
  });
  viewer.camera.moveEnd.addEventListener(() => {
    if (historyNavigating) { historyNavigating = false; return; }
    if (!pendingViewStart) return;
    const start = pendingViewStart;
    pendingViewStart = null;
    if (sameCameraView(start, snapshotCamera())) return;
    viewBackStack.push(start);
    if (viewBackStack.length > 100) viewBackStack.shift();
    viewForwardStack.length = 0;
    updateViewHistoryButtons();
  });
  // クリック=1ステップ / ダブルクリック=履歴一覧から任意ジャンプ（shared/nav-tools.js）
  installViewHistory({
    backBtn: "#view-back", fwdBtn: "#view-forward",
    getStacks: () => ({ back: viewBackStack, fwd: viewForwardStack }),
    getView: snapshotCamera, setView: v => flyTo(v),
    label: v => `${v.latitude.toFixed(5)}, ${v.longitude.toFixed(5)} h=${v.height.toFixed(0)}m`,
    beforeNavigate: () => { historyNavigating = true; },
    sync: updateViewHistoryButtons,
  });
  // Alt+← / Alt+→ のショートカット
  window.addEventListener("keydown", event => {
    if (!event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft") { event.preventDefault(); document.querySelector("#view-back")?.click(); }
    else if (event.key === "ArrowRight") { event.preventDefault(); document.querySelector("#view-forward")?.click(); }
  });

  // ---- 現在地 (GPS) ボタン: クリックで追従ON/OFF ----
  // ON の間は watchPosition でマーカーを更新し、3秒以上たった更新でカメラも追従する
  const locateBtn = document.querySelector("#locate-button");
  let locateWatchId = null;
  let locateEntity = null;
  let locatePosition = null;
  let locateAccuracy = 0;
  let locateLastFly = 0;
  const stopLocate = () => {
    if (locateWatchId !== null) { navigator.geolocation.clearWatch(locateWatchId); locateWatchId = null; }
    if (locateEntity) { viewer.entities.remove(locateEntity); locateEntity = null; }
    locatePosition = null;
    locateBtn?.classList.remove("nav-active");
    requestRender();
  };
  locateBtn?.addEventListener("click", () => {
    if (locateWatchId !== null) { stopLocate(); return; }
    if (!navigator.geolocation) return;
    locateBtn.classList.add("nav-active");
    locateLastFly = 0;
    locateWatchId = navigator.geolocation.watchPosition(pos => {
      const { latitude, longitude, accuracy } = pos.coords;
      locatePosition = Cesium.Cartesian3.fromDegrees(longitude, latitude);
      locateAccuracy = Number.isFinite(accuracy) ? accuracy : 0;
      if (!locateEntity) {
        locateEntity = viewer.entities.add({
          position: new Cesium.CallbackProperty(() => locatePosition, false),
          point: {
            pixelSize: 14, color: Cesium.Color.DEEPSKYBLUE,
            outlineColor: Cesium.Color.WHITE, outlineWidth: 3,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          ellipse: {
            semiMajorAxis: new Cesium.CallbackProperty(() => locateAccuracy, false),
            semiMinorAxis: new Cesium.CallbackProperty(() => locateAccuracy, false),
            material: Cesium.Color.DEEPSKYBLUE.withAlpha(0.15),
            height: 0,
          },
        });
      }
      requestRender();
      // 追従: 初回と3秒以上経過した更新でその地点へ FlyTo
      const now = Date.now();
      if (now - locateLastFly > 3000) {
        locateLastFly = now;
        void flyToFeature(latitude, longitude);
      }
    }, () => stopLocate(), { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  });

  // ---- 矩形ズーム: Shift+ドラッグ または ツールバーのモード切替 ----
  const rectzoomBtn = document.querySelector("#rectzoom-button");
  let rectZoomMode = false;
  let rectZoom = null;
  const rectZoomBegin = pos => {
    if (rectZoom) return;
    const box = document.createElement("div");
    box.className = "rect-zoom-box";
    document.querySelector("#cesium-container").appendChild(box);
    rectZoom = { x0: pos.x, y0: pos.y, x1: pos.x, y1: pos.y, box };
    viewer.scene.screenSpaceCameraController.enableInputs = false;
  };
  const rectZoomUpdate = pos => {
    if (!rectZoom) return;
    rectZoom.x1 = pos.x;
    rectZoom.y1 = pos.y;
    rectZoom.box.classList.toggle("rect-zoom-out", pos.x < rectZoom.x0 && pos.y < rectZoom.y0);
    const x = Math.min(rectZoom.x0, rectZoom.x1);
    const y = Math.min(rectZoom.y0, rectZoom.y1);
    const w = Math.abs(rectZoom.x1 - rectZoom.x0);
    const h = Math.abs(rectZoom.y1 - rectZoom.y0);
    Object.assign(rectZoom.box.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  };
  const rectZoomEnd = (pos, commit) => {
    if (!rectZoom) return;
    const { x0, y0 } = rectZoom;
    rectZoomUpdate(pos);
    const x1 = rectZoom.x1, y1 = rectZoom.y1;
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    rectZoom.box.remove();
    rectZoom = null;
    viewer.scene.screenSpaceCameraController.enableInputs = true;
    if (!commit || w < 4 || h < 4) return;
    const ellipsoid = viewer.scene.globe.ellipsoid;
    const pick = (x, y) => viewer.camera.pickEllipsoid(new Cesium.Cartesian2(x, y), ellipsoid);
    const cam = viewer.camera;
    const zoomOut = x1 < x0 && y1 < y0;
    const tilted = Math.abs(cam.pitch + Math.PI / 2) > 0.035; // 傾斜約2°超
    if (zoomOut || tilted) {
      // 傾斜視点・縮小時はレイベース方式: アンカー地点を支点にカメラ距離を縮放する
      // （傾斜時に角2点を緯度経度矩形へ押し込むと全く別地点へ飛ぶため）
      const diagView = Math.hypot(viewer.canvas.clientWidth, viewer.canvas.clientHeight);
      let anchorX = (x0 + x1) / 2, anchorY = (y0 + y1) / 2;
      let scale = Math.hypot(w, h) / diagView;
      if (zoomOut) {
        // 縮小は拡大の逆変換: 拡大の写像 f が不動点 t*=r0*k/(k-1) を持つので、
        // その画面上の点の地点を支点に距離を拡大する
        const rx0 = Math.min(x0, x1), rx1 = Math.max(x0, x1);
        const ry0 = Math.min(y0, y1), ry1 = Math.max(y0, y1);
        const kx = viewer.canvas.clientWidth / (rx1 - rx0);
        const ky = viewer.canvas.clientHeight / (ry1 - ry0);
        if (kx > 1 && ky > 1) {
          anchorX = rx0 * kx / (kx - 1);
          anchorY = ry0 * ky / (ky - 1);
        }
        scale = diagView / Math.hypot(w, h);
      }
      const cAnchor = pick(anchorX, anchorY);
      if (!cAnchor) return;
      const dir = Cesium.Cartesian3.subtract(cam.position, cAnchor, new Cesium.Cartesian3());
      const dest = Cesium.Cartesian3.add(cAnchor, Cesium.Cartesian3.multiplyByScalar(dir, scale, new Cesium.Cartesian3()), new Cesium.Cartesian3());
      cam.flyTo({ destination: dest, orientation: { heading: cam.heading, pitch: cam.pitch, roll: 0 } });
      return;
    }
    const c0 = pick(Math.min(x0, x1), Math.min(y0, y1));
    const c1 = pick(Math.max(x0, x1), Math.max(y0, y1));
    if (!c0 || !c1) return;
    const g0 = Cesium.Cartographic.fromCartesian(c0);
    const g1 = Cesium.Cartographic.fromCartesian(c1);
    flyToRectangle(
      Math.min(g0.longitude, g1.longitude) * 180 / Math.PI,
      Math.min(g0.latitude, g1.latitude) * 180 / Math.PI,
      Math.max(g0.longitude, g1.longitude) * 180 / Math.PI,
      Math.max(g0.latitude, g1.latitude) * 180 / Math.PI);
  };
  rectzoomBtn?.addEventListener("click", () => {
    rectZoomMode = !rectZoomMode;
    rectzoomBtn.classList.toggle("nav-active", rectZoomMode);
    if (!rectZoomMode && rectZoom) rectZoomEnd({ x: 0, y: 0 }, false);
  });
  const rectZoomHandler = new Cesium.ScreenSpaceEventHandler(viewer.canvas);
  rectZoomHandler.setInputAction(e => rectZoomBegin(e.position), Cesium.ScreenSpaceEventType.LEFT_DOWN, Cesium.KeyboardEventModifier.SHIFT);
  rectZoomHandler.setInputAction(e => { if (rectZoomMode) rectZoomBegin(e.position); }, Cesium.ScreenSpaceEventType.LEFT_DOWN);
  rectZoomHandler.setInputAction(e => rectZoomUpdate(e.endPosition), Cesium.ScreenSpaceEventType.MOUSE_MOVE, Cesium.KeyboardEventModifier.SHIFT);
  rectZoomHandler.setInputAction(e => rectZoomUpdate(e.endPosition), Cesium.ScreenSpaceEventType.MOUSE_MOVE);
  rectZoomHandler.setInputAction(e => rectZoomEnd(e.position, true), Cesium.ScreenSpaceEventType.LEFT_UP, Cesium.KeyboardEventModifier.SHIFT);
  rectZoomHandler.setInputAction(e => rectZoomEnd(e.position, true), Cesium.ScreenSpaceEventType.LEFT_UP);
  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && rectZoom) rectZoomEnd({ x: 0, y: 0 }, false);
  });

  // ---- 地点座標取得モード: クリック地点の緯度経度表示・コピー・逆ジオコード・ピン ----
  const coordpickBtn = document.querySelector("#coordpick-button");
  const coordPopup = document.querySelector("#coord-popup");
  const coordPopupText = document.querySelector("#coord-popup-text");
  const coordPopupAddress = document.querySelector("#coord-popup-address");
  let coordPickMode = false;
  let coordLastDeg = null;
  let coordLastAddr = "";
  const setCoordPickMode = on => {
    coordPickMode = on;
    coordpickBtn?.classList.toggle("nav-active", on);
    viewer.canvas.style.cursor = on ? "crosshair" : "";
    if (!on && coordPopup) coordPopup.hidden = true;
  };
  coordpickBtn?.addEventListener("click", () => setCoordPickMode(!coordPickMode));
  document.querySelector("#coord-popup-close")?.addEventListener("click", () => {
    if (coordPopup) coordPopup.hidden = true;
  });
  document.querySelector("#coord-popup-copy")?.addEventListener("click", async () => {
    if (!coordLastDeg) return;
    const text = formatLatLng(coordLastDeg.lat, coordLastDeg.lng);
    await navigator.clipboard?.writeText(text);
    const btn = document.querySelector("#coord-popup-copy");
    if (btn) {
      btn.textContent = t("coordpick.copied");
      setTimeout(() => { btn.textContent = t("coordpick.copy"); }, 1500);
    }
  });
  document.querySelector("#coord-popup-pin")?.addEventListener("click", () => {
    if (!coordLastDeg) return;
    coordPinStore.add({ lat: coordLastDeg.lat, lng: coordLastDeg.lng, address: coordLastAddr });
  });
  document.querySelector("#coord-popup-clear")?.addEventListener("click", () => {
    coordPinStore.clear();
  });
  // 座標ピンは共有 GeoJSON ストア(shared/coord-pins.js)を正本とし、プラグイン
  // geojson レイヤーとして描画する。レイヤ一覧・属性表示・ベクター検索・
  // getLayerGeoJson 等が通常レイヤーと同じ経路で使える
  let coordPinLayerItem = null;
  let coordPinSyncTail = Promise.resolve();
  const syncCoordPinLayer = async fc => {
    if (!fc.features.length) {
      if (coordPinLayerItem) {
        removePluginLayer(coordPinLayerItem);
        coordPinLayerItem = null;
        renderLayerList();
        await refreshLayers();
      }
      return;
    }
    if (!coordPinLayerItem || !pluginLayers.includes(coordPinLayerItem)) {
      coordPinLayerItem = await registerPluginLayer({ title: "座標ピン", format: "geojson", data: fc }, "coordpick");
      return;
    }
    coordPinLayerItem.data = fc;
    coordPinLayerItem.geojsonSource = fc;
    // 描画中レイヤーは DataSource だけ差し替える(resliceViewportLayer と同じ
    // 新規追加→旧除去の順で空白を出さない)。未描画なら全体 refresh に任せる
    const entry = vectorDataSources.find(e => e.id === coordPinLayerItem.id);
    if (!entry) {
      if (coordPinLayerItem.visible) await refreshLayers();
      return;
    }
    const ds = await buildStyledGeoJsonDataSource(fc, getVectorDrapeFlags(), coordPinLayerItem);
    try { ds.show = coordPinLayerItem.visible; } catch (e) {}
    await viewer.dataSources.add(ds);
    viewer.dataSources.remove(entry.ds, false);
    removeOtherLayerDataSources(coordPinLayerItem, ds);
    const pinEntry = vectorDataSources.find(e => e.id === coordPinLayerItem.id);
    if (pinEntry) pinEntry.ds = ds;
    layerRuntimeTargets.set(coordPinLayerItem.id, ds);
    buildVectorSearchIndex();
    updateVectorSearchUI();
    requestRender();
  };
  coordPinStore.setRenderer(fc => {
    // 連続したピン追加・クリアを直列化して二重登録を防ぐ
    coordPinSyncTail = coordPinSyncTail.then(() => syncCoordPinLayer(fc)).catch(e => console.warn("座標ピンレイヤーの同期に失敗:", e));
  });
  // クリック位置の座標をポップアップ表示し、地理院の逆ジオコーダで地名を引く
  const showCoordPopup = (pos, lat, lng) => {
    if (!coordPopup) return;
    coordLastDeg = { lat, lng };
    coordLastAddr = "";
    coordPopupText.textContent = formatLatLng(lat, lng);
    coordPopupAddress.textContent = "";
    const container = document.querySelector("#cesium-container");
    const rect = container.getBoundingClientRect();
    const canvasRect = viewer.canvas.getBoundingClientRect();
    const px = canvasRect.left - rect.left + pos.x;
    const py = canvasRect.top - rect.top + pos.y;
    coordPopup.style.left = `${Math.min(px + 12, rect.width - 290)}px`;
    coordPopup.style.top = `${Math.max(8, py - 10)}px`;
    coordPopup.hidden = false;
    // 逆ジオコーディング(地理院 mreverse-geocoder・キー不要)
    const reqLat = lat, reqLng = lng;
    fetch(`https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lon=${reqLng}&lat=${reqLat}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!data?.results || coordLastDeg?.lat !== reqLat || coordLastDeg?.lng !== reqLng) return;
        const { muniCd, lv01Nm } = data.results;
        coordLastAddr = `${lv01Nm || ""} (muniCd: ${muniCd || "-"})`.trim();
        coordPopupAddress.textContent = coordLastAddr;
      })
      .catch(() => {});
  };

  function getBearing(a, b) {
    const lat1 = a.latitude * Math.PI / 180;
    const lat2 = b.latitude * Math.PI / 180;
    const dLng = (b.longitude - a.longitude) * Math.PI / 180;
    const x = Math.sin(dLng) * Math.cos(lat2);
    const y = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return Math.atan2(x, y);
  }
  function lerpBearing(a, b, t) {
    let diff = b - a;
    while (diff <= -Math.PI) diff += 2 * Math.PI;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    return a + diff * t;
  }
  function updateFlyPathCamera(distance) {
    const path = flyPathCoords;
    const total = flyPathCumulativeDistances[flyPathCumulativeDistances.length - 1] || 0;
    let flyDistance = distance;
    if (flyDistance > total) flyDistance = total;
    if (flyDistance < 0) flyDistance = 0;

    let idx = 0;
    while (idx + 1 < flyPathCumulativeDistances.length && flyDistance >= flyPathCumulativeDistances[idx + 1]) idx++;
    const nextIdx = Math.min(idx + 1, path.length - 1);
    const segDist = (flyPathCumulativeDistances[nextIdx] - flyPathCumulativeDistances[idx]) || 1;
    const segT = (flyDistance - flyPathCumulativeDistances[idx]) / segDist;
    const a = path[idx];
    const b = path[nextIdx];
    flyPathProgress = idx + segT;
    const lat = a.latitude + (b.latitude - a.latitude) * segT;
    const lng = a.longitude + (b.longitude - a.longitude) * segT;
    const alt = a.altitude + (b.altitude - a.altitude) * segT;
    const terrain = (a.terrain || 0) + ((b.terrain || 0) - (a.terrain || 0)) * segT;
    const height = alt + terrain + flyHeight;
    let heading = getBearing(a, b);
    if (nextIdx + 1 < path.length) {
      const nextBearing = getBearing(path[nextIdx], path[nextIdx + 1]);
      const remaining = (1 - segT) * segDist;
      const blendStart = Math.min(segDist, 100);
      const blend = remaining < blendStart ? 1 - (remaining / blendStart) : 0;
      heading = lerpBearing(heading, nextBearing, blend);
    }
    const pitchDeg = Math.max(-85, Math.min(flyPath.view === "center" ? -1 : 0, flyPath.pitch));
    const pitch = pitchDeg * Math.PI / 180;
    let camLat = lat;
    let camLng = lng;
    if (flyPath.view === "center") {
      // 画面中心: ルート点が画面中心に来るよう、進行方向の後方・上空にカメラを置く
      const backDistance = flyHeight > 0 ? flyHeight / Math.tan(-pitch) : 0;
      camLat -= (Math.cos(heading) * backDistance) / 111320;
      camLng -= (Math.sin(heading) * backDistance) / (111320 * Math.cos(lat * Math.PI / 180));
    }

    try {
      viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(camLng, camLat, height),
        orientation: { heading, pitch, roll: 0 },
      });
      viewer.scene.requestRender();
    } catch (error) {
      console.error("flyPathLoop setView error:", error);
    }

    if (walkOffsetEl && document.activeElement !== walkOffsetEl) walkOffsetEl.value = flyHeight.toFixed(1);
    if (walkTerrainEl) walkTerrainEl.textContent = (alt + flyHeight).toFixed(1);
    if (walkTerrainLabelEl) walkTerrainLabelEl.textContent = t("walk.agl");
    if (walkSpeedEl && document.activeElement !== walkSpeedEl) walkSpeedEl.value = flySpeed.toFixed(1);
    if (walkPitchEl && document.activeElement !== walkPitchEl) walkPitchEl.value = (pitch * 180 / Math.PI).toFixed(1);
  }
  function getTargetVertexDistance(direction) {
    if (!flyPathCoords || flyPathCoords.length < 2 || !flyPathCumulativeDistances.length) return null;
    const total = flyPathCumulativeDistances[flyPathCumulativeDistances.length - 1] || 0;
    if (direction > 0) {
      if (flyPathDistance >= total - 0.001) return null;
      return total;
    }
    if (flyPathDistance <= 0.001) return null;
    return 0;
  }
  function pauseFlyPath() {
    if (flyPathRafId !== null) {
      cancelAnimationFrame(flyPathRafId);
      flyPathRafId = null;
    }
    flyPathActive = false;
  }
  function toggleFlyPathDirection(direction) {
    if (!flyPathCoords || flyPathCoords.length < 2) return;
    if (flyPathActive && flyPathTargetDistance !== null) {
      const movingForward = flyPathTargetDistance > flyPathDistance;
      const movingBackward = flyPathTargetDistance < flyPathDistance;
      if ((direction > 0 && movingForward) || (direction < 0 && movingBackward)) {
        pauseFlyPath();
        return;
      }
    }
    const target = getTargetVertexDistance(direction);
    if (target === null) return;
    flyPathTargetDistance = target;
    if (walkRafId !== null) {
      cancelAnimationFrame(walkRafId);
      walkRafId = null;
    }
    if (flyPathRafId === null) {
      flyPathActive = true;
      flyPathLastTime = performance.now();
      flyPathRafId = requestAnimationFrame(flyPathLoop);
    }
  }

  function stopFlyPath() {
    flyPathActive = false;
    flyPathTargetDistance = null;
    if (flyPathRafId !== null) {
      cancelAnimationFrame(flyPathRafId);
      flyPathRafId = null;
    }
    if (flyPathEntity) {
      viewer.entities.remove(flyPathEntity);
      flyPathEntity = null;
    }
    flyPath = null;
    flyPathProperties = {};
    flyPathCoords = null;
    flyPathCumulativeDistances = [];
    flyPathDistance = 0;
    flyPathProgress = 0;
    flyPathLinePositions = [];
    updateFlyPointEditor();
    updateFlyPathVisibilityButton();
  }

  async function startFlyPath(index) {
    if (!Number.isFinite(index) || index < 0 || index >= flyPaths.length) return;
    if (flyPathRafId !== null) {
      cancelAnimationFrame(flyPathRafId);
      flyPathRafId = null;
    }
    flyPath = flyPaths[index];
    try {
      const pathData = await loadFlyGeoJson(flyPath.url);
      flyPathCoords = pathData.points;
      flyPathCumulativeDistances = pathData.distances;
      flyPathProperties = pathData.properties || {};
    } catch (error) {
      console.error("Fly GeoJSON の読み込みに失敗しました:", error);
      flyPathCoords = null;
      flyPathCumulativeDistances = [];
      flyPathProperties = {};
      flyPathActive = false;
      return;
    }
    if (!flyPathCoords || !flyPathCoords.length) return;
    flySpeed = Number.isFinite(flyPath.speed) ? Number(flyPath.speed) : 30;
    flyHeight = Number.isFinite(flyPath.height) ? Number(flyPath.height) : 0;
    if (walkSpeedEl) walkSpeedEl.value = flySpeed.toFixed(1);
    if (walkOffsetEl) walkOffsetEl.value = flyHeight.toFixed(1);
    if (flyViewSelect) flyViewSelect.value = flyPath.view === "center" ? "center" : "camera";
    if (!flyPathCoords || !flyPathCoords.length) return;
    // heightReference: MSL のルートは座標高度が絶対標高のため地形加算しない
    const absoluteAltitude = /^(msl|absolute)$/i.test(String(flyPathProperties.heightReference || ""));
    for (const point of flyPathCoords) {
      const carto = Cesium.Cartographic.fromDegrees(point.longitude, point.latitude);
      point.terrain = absoluteAltitude ? 0 : (carto ? (viewer.scene.globe.getHeight(carto) ?? 0) : 0);
    }
    flyPathLinePositions = buildFlyPathLinePositions(flyPathCoords);
    if (flyPathEntity) viewer.entities.remove(flyPathEntity);
    flyPathEntity = viewer.entities.add({
      show: true,
      polyline: {
        positions: new Cesium.CallbackProperty(() => getFlyPathLinePositions(), false),
        width: 8,
        material: new Cesium.PolylineGlowMaterialProperty({ color: Cesium.Color.YELLOW, glowPower: 0.25 }),
      },
    });
    requestRender();
    flyPathProgress = 0;
    flyPathDistance = 0;
    flyPathTargetDistance = null;
    flyPathActive = false;
    if (flyPathRafId !== null) {
      cancelAnimationFrame(flyPathRafId);
      flyPathRafId = null;
    }
    updateFlyPathCamera(0);
    updateFlyPointEditor();
    updateFlyPathVisibilityButton();
  }

  let flyPathLastTime = performance.now();
  const flyPathLoop = (timestamp) => {
    flyPathRafId = null;
    if (!flyPathActive || !flyPathCoords || !flyPathCoords.length) return;
    try {
      // rAF の timestamp はフレーム開始時刻のため直前に取った performance.now() より
      // 過去になり得る。負の delta は flyPathDistance<0 判定で即停止してしまうので 0 下限にする
      const delta = Math.max(0, Math.min((timestamp - flyPathLastTime) / 1000, 0.1));
      flyPathLastTime = timestamp;
      applyWalkKeys(delta);

      const total = flyPathCumulativeDistances[flyPathCumulativeDistances.length - 1] || 0;
      if (flyPathTargetDistance !== null) {
        const stepMeters = Math.abs(flySpeed / 3.6) * delta;
        const diff = flyPathTargetDistance - flyPathDistance;
        if (Math.abs(diff) <= stepMeters) {
          flyPathDistance = flyPathTargetDistance;
          flyPathTargetDistance = null;
          flyPathActive = false;
        } else {
          flyPathDistance += Math.sign(diff) * stepMeters;
          if (flyPathDistance > total) flyPathDistance = total;
          if (flyPathDistance < 0) flyPathDistance = 0;
        }
        updateFlyPathCamera(flyPathDistance);
      } else {
        const stepMeters = (flySpeed / 3.6) * delta;
        flyPathDistance += stepMeters;
        if (flyPathDistance > total) {
          if (flyPath.loop) {
            flyPathDistance = total > 0 ? flyPathDistance % total : 0;
          } else {
            flyPathDistance = total;
            updateFlyPathCamera(flyPathDistance);
            stopFlyPath();
            return;
          }
        }
        if (flyPathDistance < 0) {
          if (flyPath.loop && total > 0) {
            flyPathDistance = (total + (flyPathDistance % total)) % total;
          } else {
            flyPathDistance = 0;
            updateFlyPathCamera(flyPathDistance);
            stopFlyPath();
            return;
          }
        }

        updateFlyPathCamera(flyPathDistance);
      }

      if (flyPathActive) flyPathRafId = requestAnimationFrame(flyPathLoop);
    } catch (error) {
      console.error("flyPathLoop error:", error);
      stopFlyPath();
    }
  };

  const modeSelect = document.querySelector("#mode-select");
  const walkOffsetEl = document.querySelector("#walk-offset");
  const walkTerrainEl = document.querySelector("#walk-terrain");
  const walkTerrainLabelEl = document.querySelector("#walk-terrain-label");
  const walkSpeedEl = document.querySelector("#walk-speed");
  const walkPitchEl = document.querySelector("#walk-pitch");
  const flyPresetSelect = document.querySelector("#fly-preset-select");
  const flyViewSelect = document.querySelector("#fly-view-select");
  const flyPointEditor = document.querySelector("#fly-point-editor");
  const flyPointIndexEl = document.querySelector("#fly-point-index");
  const flyPointOffsetEl = document.querySelector("#fly-point-offset");
  const flyPointSaveEl = document.querySelector("#fly-point-save");
  const flyReverseBtn = document.querySelector("#fly-reverse-btn");
  const walkKeys = new Set();
  function updateFlyPointEditor() {
    if (!flyPointEditor || !flyPointIndexEl || !flyPointOffsetEl) return;
    if (!flyPathCoords || !flyPathCoords.length) {
      flyPointEditor.style.display = "none";
      return;
    }
    flyPointEditor.style.display = "";
    const currentIndex = Math.min(Math.max(0, Math.round(flyPathProgress) || 0), flyPathCoords.length - 1);
    flyPointIndexEl.innerHTML = "";
    for (let i = 0; i < flyPathCoords.length; i++) {
      const option = document.createElement("option");
      option.value = String(i);
      option.textContent = String(i + 1);
      if (i === currentIndex) option.selected = true;
      flyPointIndexEl.appendChild(option);
    }
    const point = flyPathCoords[currentIndex];
    flyPointOffsetEl.value = Number.isFinite(point.altitude) ? point.altitude.toFixed(1) : "0.0";
  }
  async function saveFlyPointOffsets() {
    if (!flyPathCoords || !flyPath || !flyPath.url) return;
    const coordinates = flyPathCoords.map(p => [p.longitude, p.latitude, Number.isFinite(p.altitude) ? p.altitude : 0]);
    const properties = Object.keys(flyPathProperties || {}).length ? flyPathProperties : { heightReference: "Terrain", heightOffset: 0 };
    const geojson = {
      type: "Feature",
      properties,
      geometry: { type: "LineString", coordinates }
    };
    const text = JSON.stringify(geojson);
    try {
      if (flyPath.drawn?.kind === "idb") {
        await routeStore.set(currentProjectId || "default", flyPath.drawn.name, text);
      } else if (flyPath.drawn?.kind === "server") {
        const result = await window.kasugaiApi.saveDataFile(flyPath.drawn.name, text);
        if (!result?.ok) throw new Error(result?.error || "saveDataFile failed");
      } else if (flyPath.drawn?.kind === "file") {
        const dir = await getDataDirHandle();
        if (!dir) return;
        const file = await dir.getFileHandle(flyPath.drawn.name, { create: true });
        const writable = await file.createWritable();
        await writable.write(text);
        await writable.close();
      } else if (flyPath.url.startsWith("/api/data/")) {
        const response = await fetch(flyPath.url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: text });
        if (!response.ok) throw new Error(await response.text());
      } else {
        console.warn("このルートは保存できません（静的・外部URLのため）");
        return;
      }
      // 保存内容を反映した新しい blob URL に差し替える
      if (flyPath.url.startsWith("blob:")) {
        URL.revokeObjectURL(flyPath.url);
        flyPath.url = URL.createObjectURL(new Blob([text], { type: "application/geo+json" }));
      }
      console.log("点の高さを保存しました");
    } catch (error) {
      console.error("点の高さの保存に失敗しました:", error);
    }
  }
  function applyWalkKeys(delta) {
    if (!flyPathCoords || flyPathCoords.length < 2) return;
    const total = flyPathCumulativeDistances[flyPathCumulativeDistances.length - 1] || 0;

    const heightChange = (walkKeys.has("KeyQ") ? 1 : 0) - (walkKeys.has("KeyE") ? 1 : 0);
    if (heightChange !== 0) {
      flyHeight += 10 * heightChange * delta;
      if (flyPath) flyPath.height = flyHeight;
      if (flyPathCoords) flyPathLinePositions = buildFlyPathLinePositions(flyPathCoords);
    }

    const speedChange = (walkKeys.has("Equal") || walkKeys.has("NumpadAdd") ? 1 : 0) -
      (walkKeys.has("Minus") || walkKeys.has("NumpadSubtract") ? 1 : 0);
    if (speedChange !== 0) {
      flySpeed += 20 * speedChange * delta;
      if (flySpeed < 0) flySpeed = 0;
      if (flyPath) flyPath.speed = flySpeed;
    }

    const pitchChange = (walkKeys.has("ArrowUp") ? 1 : 0) - (walkKeys.has("ArrowDown") ? 1 : 0);
    if (pitchChange !== 0 && flyPath) {
      flyPath.pitch += 20 * pitchChange * delta;
      flyPath.pitch = Math.max(-85, Math.min(0, flyPath.pitch));
    }

    const manualDirection = (walkKeys.has("KeyW") ? 1 : 0) - (walkKeys.has("KeyS") ? 1 : 0);
    if (manualDirection > 0) {
      flyPathTargetDistance = total;
    } else if (manualDirection < 0) {
      flyPathTargetDistance = 0;
    }
  }
  if (walkOffsetEl) {
    walkOffsetEl.addEventListener("input", () => {
      const value = Number(walkOffsetEl.value);
      if (!Number.isFinite(value)) {
        walkOffsetEl.value = flyHeight.toFixed(1);
        return;
      }
      flyHeight = value;
      if (flyPath) flyPath.height = value;
      if (flyPathActive && flyPath) flyPathLinePositions = buildFlyPathLinePositions(flyPathCoords);
      if (flyPresetSelect) flyPresetSelect.value = "custom";
    });
  }
  if (walkSpeedEl) {
    walkSpeedEl.addEventListener("input", () => {
      const value = Number(walkSpeedEl.value);
      if (!Number.isFinite(value)) {
        walkSpeedEl.value = flySpeed.toFixed(1);
        return;
      }
      flySpeed = value;
      if (flyPath) flyPath.speed = value;
      if (flyPresetSelect) flyPresetSelect.value = "custom";
    });
  }
  if (walkPitchEl) {
    walkPitchEl.addEventListener("input", () => {
      const value = Number(walkPitchEl.value);
      if (!Number.isFinite(value)) {
        const currentDeg = (flyPath && Number.isFinite(flyPath.pitch)) ? flyPath.pitch : viewer.camera.pitch * 180 / Math.PI;
        walkPitchEl.value = Number.isFinite(currentDeg) ? currentDeg.toFixed(1) : "-10.0";
        return;
      }
      if (flyPath) {
        flyPath.pitch = Math.max(-85, Math.min(0, value));
        if (flyPathCoords) {
          flyPathLinePositions = buildFlyPathLinePositions(flyPathCoords);
          updateFlyPathCamera(flyPathDistance);
        }
      } else if (walkModeActive) {
        const pitchRad = Math.max(-85 * Math.PI / 180, Math.min(-5 * Math.PI / 180, value * Math.PI / 180));
        viewer.camera.setView({
          destination: viewer.camera.position,
          orientation: { heading: viewer.camera.heading, pitch: pitchRad, roll: 0 }
        });
      }
      if (flyPresetSelect) flyPresetSelect.value = "custom";
    });
  }
  if (flyPresetSelect) {
    flyPresetSelect.addEventListener("change", () => {
      const presets = {
        walk: { height: 2, speed: 5, pitch: -5 },
        drive: { height: 2, speed: 60, pitch: -10 },
        drone: { height: 200, speed: 60, pitch: -30 },
        overview: { height: 1000, speed: 300, pitch: -45 }
      };
      const preset = presets[flyPresetSelect.value];
      if (!preset) return;
      flyHeight = preset.height;
      flySpeed = preset.speed;
      if (walkOffsetEl) walkOffsetEl.value = flyHeight.toFixed(1);
      if (walkSpeedEl) walkSpeedEl.value = flySpeed.toFixed(1);
      if (walkPitchEl) walkPitchEl.value = Number.isFinite(preset.pitch) ? preset.pitch.toFixed(1) : "-10.0";
      if (flyPath) {
        // 高さ・速度もルート設定へ反映（ピッチと同様に再スタート時も維持するため）
        flyPath.height = preset.height;
        flyPath.speed = preset.speed;
        if (Number.isFinite(preset.pitch)) flyPath.pitch = Math.max(-85, Math.min(0, preset.pitch));
      }
      if (flyPathCoords && flyPath) {
        flyPathLinePositions = buildFlyPathLinePositions(flyPathCoords);
        updateFlyPathCamera(flyPathDistance);
      } else if (walkModeActive) {
        const pitchRad = Math.max(-85 * Math.PI / 180, Math.min(-5 * Math.PI / 180, preset.pitch * Math.PI / 180));
        viewer.camera.setView({
          destination: viewer.camera.position,
          orientation: { heading: viewer.camera.heading, pitch: pitchRad, roll: 0 }
        });
      }
    });
  }
  if (flyViewSelect) {
    flyViewSelect.addEventListener("change", () => {
      if (!flyPath) return;
      flyPath.view = flyViewSelect.value === "center" ? "center" : "camera";
      if (flyPathCoords) updateFlyPathCamera(flyPathDistance);
    });
  }
  if (flyPointIndexEl) {
    flyPointIndexEl.addEventListener("change", () => {
      const index = Number(flyPointIndexEl.value);
      if (!flyPathCoords || !flyPathCoords[index]) return;
      flyPointOffsetEl.value = Number.isFinite(flyPathCoords[index].altitude) ? flyPathCoords[index].altitude.toFixed(1) : "0.0";
    });
  }
  if (flyPointOffsetEl) {
    flyPointOffsetEl.addEventListener("input", () => {
      const index = Number(flyPointIndexEl.value);
      const value = Number(flyPointOffsetEl.value);
      if (!flyPathCoords || !flyPathCoords[index] || !Number.isFinite(value)) return;
      flyPathCoords[index].altitude = value;
      if (flyPathCoords) flyPathLinePositions = buildFlyPathLinePositions(flyPathCoords);
    });
  }
  if (flyPointSaveEl) {
    flyPointSaveEl.addEventListener("click", saveFlyPointOffsets);
  }
  if (flyReverseBtn) {
    flyReverseBtn.addEventListener("click", () => {
      pauseFlyPath();
      if (flyPathCoords && flyPathCoords.length >= 2) {
        flyPathCoords.reverse();
        const total = flyPathCumulativeDistances[flyPathCumulativeDistances.length - 1] || 0;
        flyPathCumulativeDistances = flyPathCumulativeDistances.map((_, i, arr) => total - arr[arr.length - 1 - i]);
        flyPathLinePositions = buildFlyPathLinePositions(flyPathCoords);
        flyPathDistance = 0;
        updateFlyPathCamera(0);
        updateFlyPointEditor();
      } else if (walkModeActive) {
        const camera = viewer.camera;
        const heading = Cesium.Math.zeroToTwoPi(camera.heading + Math.PI);
        camera.setView({
          destination: camera.position,
          orientation: { heading, pitch: camera.pitch, roll: 0 }
        });
      }
    });
  }
  viewer.canvas.addEventListener("wheel", event => {
    if (!walkModeActive) return;
    event.preventDefault();
    flySpeed = flySpeed + Math.sign(event.deltaY) * 1;
    if (walkSpeedEl && document.activeElement !== walkSpeedEl) walkSpeedEl.value = flySpeed.toFixed(1);
  }, { passive: false });
  let walkLastTime = performance.now();
  let autoMove = 0;
  let walkRafId = null;
  const walkLoop = (timestamp) => {
    walkRafId = null;
    const delta = Math.min((timestamp - walkLastTime) / 1000, 0.1);
    walkLastTime = timestamp;
    if (walkModeActive) {
      const camera = viewer.camera;
      let heading = camera.heading;
      let pitch = camera.pitch;

      const turnDelta = 1.5 * delta;
      if (walkKeys.has("KeyA") || walkKeys.has("ArrowLeft")) heading -= turnDelta;
      if (walkKeys.has("KeyD") || walkKeys.has("ArrowRight")) heading += turnDelta;

      const pitchDelta = 0.8 * delta;
      if (walkKeys.has("ArrowUp")) pitch += pitchDelta;
      if (walkKeys.has("ArrowDown")) pitch -= pitchDelta;
      pitch = Math.max(-85 * Math.PI / 180, Math.min(-5 * Math.PI / 180, pitch));

      const manualMove = (walkKeys.has("KeyW") ? 1 : 0) - (walkKeys.has("KeyS") ? 1 : 0);
      const move = (manualMove !== 0) ? manualMove : autoMove;
      const speedChange = (walkKeys.has("Equal") || walkKeys.has("NumpadAdd") ? 1 : 0) -
        (walkKeys.has("Minus") || walkKeys.has("NumpadSubtract") ? 1 : 0);
      flySpeed += 100 * speedChange * delta;
      const moveDistance = (flySpeed / 3.6) * delta;
      if (move !== 0) {
        const normal = viewer.scene.globe.ellipsoid.geodeticSurfaceNormal(camera.position, new Cesium.Cartesian3());
        const dot = Cesium.Cartesian3.dot(camera.direction, normal);
        const horizontal = Cesium.Cartesian3.add(
          camera.direction,
          Cesium.Cartesian3.multiplyByScalar(normal, -dot, new Cesium.Cartesian3()),
          new Cesium.Cartesian3()
        );
        Cesium.Cartesian3.normalize(horizontal, horizontal);
        camera.move(horizontal, move * moveDistance);
      }

      const carto = Cesium.Cartographic.fromCartesian(camera.position);
      if (carto) {
        const terrainHeight = viewer.scene.globe.getHeight(carto) ?? 0;
        const heightChange = (walkKeys.has("KeyQ") ? 1 : 0) - (walkKeys.has("KeyE") ? 1 : 0);
        flyHeight += 10 * heightChange * delta;
        carto.height = terrainHeight + flyHeight;
        camera.setView({
          destination: Cesium.Cartesian3.fromRadians(carto.longitude, carto.latitude, carto.height),
          orientation: { heading, pitch, roll: 0 },
        });
        if (walkOffsetEl && document.activeElement !== walkOffsetEl) walkOffsetEl.value = flyHeight.toFixed(1);
        if (walkTerrainEl) walkTerrainEl.textContent = terrainHeight.toFixed(1);
        if (walkTerrainLabelEl) walkTerrainLabelEl.textContent = t("walk.terrain");
        if (walkSpeedEl && document.activeElement !== walkSpeedEl) walkSpeedEl.value = flySpeed.toFixed(1);
        if (walkPitchEl && document.activeElement !== walkPitchEl) walkPitchEl.value = (pitch * 180 / Math.PI).toFixed(1);
      }
      walkRafId = requestAnimationFrame(walkLoop);
    }
  };
  const walkHelp = document.querySelector("#walk-help");
  const ssec = viewer.scene.screenSpaceCameraController;
  const defaultLookEventTypes = ssec.lookEventTypes;
  const defaultZoomEventTypes = ssec.zoomEventTypes ? [...ssec.zoomEventTypes] : [];
  const wheelEventType = Cesium.CameraEventType?.WHEEL;
  let drawTabActive = false;
  const walkZoomWithoutWheel = wheelEventType
    ? defaultZoomEventTypes.filter(t => t !== wheelEventType)
    : defaultZoomEventTypes;
  const setMode = (next) => {
    const isWalk = next === "walk";
    const wasWalk = walkModeActive;
    modeSelect.value = next;
    modeSelect.textContent = isWalk ? t("nav.fly") : t("nav.orbitMode");
    modeSelect.setAttribute("aria-label", isWalk ? t("nav.flyMode") : t("nav.orbit"));
    walkModeActive = isWalk;
    autoMove = 0;
    walkHelp?.classList.toggle("visible", isWalk || drawTabActive);
    if (flyReverseBtn) flyReverseBtn.disabled = !isWalk;
    if (isWalk) {
      const carto = Cesium.Cartographic.fromCartesian(viewer.camera.position);
      if (carto) {
        const terrainHeight = viewer.scene.globe.getHeight(carto) ?? 0;
        flyHeight = carto.height - terrainHeight;
      }
    }
    ssec.enableZoom = true;
    ssec.lookEventTypes = defaultLookEventTypes;
    ssec.zoomEventTypes = isWalk && !drawTabActive
      ? walkZoomWithoutWheel
      : defaultZoomEventTypes;
    viewer.scene.mode = Cesium.SceneMode.SCENE3D;
    if (isWalk && !wasWalk) {
      const select = document.querySelector("#fly-path-select");
      const pathValue = select?.value || "__manual__";
      if (pathValue !== "__manual__" && !flyPathActive) {
        const index = Number(pathValue);
        if (Number.isFinite(index) && index >= 0 && index < flyPaths.length) void startFlyPath(index);
      } else if (pathValue === "__manual__" && !walkRafId) {
        stopFlyPath();
        walkLastTime = performance.now();
        walkRafId = requestAnimationFrame(walkLoop);
      }
    }
    if (!isWalk) {
      stopFlyPath();
      if (walkRafId) {
        cancelAnimationFrame(walkRafId);
        walkRafId = null;
      }
    }
  };
  uiHooks.setMode = setMode;
  uiHooks.startFlyPath = startFlyPath;
  uiHooks.stopFlyPath = stopFlyPath;
  // AIツール用: ルートを選択して読み込み、完了後に自動で前進開始する。
  // setMode("walk") 経由では startFlyPath が fire-and-forget で呼ばれるため、
  // 読み込み完了（flyPathCoords 反映）をポーリングで待ってからループを起動する
  uiHooks.playFlyPathAt = async (index, autoplay = true) => {
    const target = flyPaths[index];
    if (!target) return false;
    const select = document.querySelector("#fly-path-select");
    if (select) {
      // エントリは復元済みでも option が未描画の時間窓（ensureDrawnRouteFlyPath 完了前）がある。
      // 存在しない value を代入すると select.value は "" になり setMode が手動扱いするため、先に再描画する
      renderFlyPathSelect();
      select.value = String(index);
    }
    updateFlyPathDeleteButton();
    if (walkModeActive) {
      stopFlyPath();
      if (walkRafId) {
        cancelAnimationFrame(walkRafId);
        walkRafId = null;
      }
      await startFlyPath(index);
    } else {
      setMode("walk");
      // setMode は select.value 経由で startFlyPath を呼ぶ。何らかの理由で拾えなかった場合は直接呼ぶ
      if (flyPath !== target) await startFlyPath(index);
      for (let i = 0; i < 200 && (!flyPathCoords || !flyPathCoords.length); i++) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    if (flyPath !== target || !flyPathCoords || !flyPathCoords.length) return false;
    updateFlyPathVisibilityButton();
    if (autoplay) startFlyPathLoopIfNeeded();
    return true;
  };
  // AIツール用: フライパスの速度・高度・ピッチ等を変更する。再生中のルートなら即時反映する
  uiHooks.setFlySettings = (index, settings = {}) => {
    const entry = flyPaths[index];
    if (!entry) return false;
    const num = v => { const n = Number(v); return Number.isFinite(n) ? n : undefined; };
    if (num(settings.speed) > 0) entry.speed = num(settings.speed);
    if (num(settings.height) !== undefined) entry.height = num(settings.height);
    if (num(settings.pitch) !== undefined) entry.pitch = Math.max(-85, Math.min(0, num(settings.pitch)));
    if (num(settings.step) > 0) entry.step = num(settings.step);
    if (settings.loop !== undefined) entry.loop = !!settings.loop;
    if (settings.view !== undefined) entry.view = /^(center|chase|follow|3rd|third)$/i.test(String(settings.view)) ? "center" : "camera";
    if (flyPath === entry) {
      if (num(settings.speed) > 0) flySpeed = entry.speed;
      if (num(settings.height) !== undefined) flyHeight = entry.height;
      if (walkSpeedEl) walkSpeedEl.value = flySpeed.toFixed(1);
      if (walkOffsetEl) walkOffsetEl.value = flyHeight.toFixed(1);
      if (flyViewSelect) flyViewSelect.value = entry.view;
    }
    return true;
  };
  // AIツール用: 目標の地上高(agl)を高度オフセットへ変換して適用する。
  // Terrain基準ルートはオフセット=地上高そのもの。MSLルート（高度焼き込み済み）は
  // 生成時の地上高(properties.agl、旧形式は疎サンプリングで推定)との差分をオフセットにする
  uiHooks.applyFlyAgl = async (entry, agl) => {
    let text;
    try {
      if (entry.drawn?.kind === "idb" && window._routeStoreGet) {
        text = await window._routeStoreGet(currentProjectId || "default", entry.drawn.name);
      } else {
        text = await (await fetch(entry.url)).text();
      }
    } catch (e) { return false; }
    let geojson;
    try { geojson = JSON.parse(text); } catch (e) { return false; }
    const coords = extractLineStringCoordinates(geojson);
    if (!coords.length) return false;
    let offset = agl;
    if (geojson.properties?.heightReference === "MSL") {
      const originalAgl = Number(geojson.properties?.agl);
      if (Number.isFinite(originalAgl)) {
        offset = agl - originalAgl;
      } else {
        // 生成時の地上高が不明な旧形式ルートは、8点の地形サンプルで焼き込み高度との差から推定する
        const count = Math.min(8, coords.length);
        const pts = [];
        const alts = [];
        for (let i = 0; i < count; i++) {
          const c = coords[Math.floor(i * (coords.length - 1) / Math.max(1, count - 1))];
          pts.push({ longitude: c[0], latitude: c[1] });
          alts.push(Number.isFinite(c[2]) ? c[2] : 0);
        }
        const terr = await sampleRouteTerrain(pts, flyPathRouteDistance(coords));
        const diffs = alts.map((a, i) => Number.isFinite(terr[i]) ? a - terr[i] : null).filter(Number.isFinite).sort((a, b) => a - b);
        offset = agl - (diffs.length ? diffs[Math.floor(diffs.length / 2)] : 0);
      }
      // 目標地上高を保存へ記録（persistFlySettings は fly のみ書き戻すためここで保存）
      try {
        geojson.properties = { ...(geojson.properties || {}), agl };
        const newText = JSON.stringify(geojson);
        if (entry.drawn?.kind === "idb" && window._routeStoreSet) {
          await window._routeStoreSet(currentProjectId || "default", entry.drawn.name, newText);
        } else if (entry.drawn?.kind === "server" && typeof window.kasugaiApi?.saveDataFile === "function") {
          await window.kasugaiApi.saveDataFile(entry.drawn.name, newText);
        }
      } catch (e) { /* 保存失敗は無視 */ }
    }
    entry.height = offset;
    if (flyPath === entry) {
      flyHeight = offset;
      if (walkOffsetEl) walkOffsetEl.value = flyHeight.toFixed(1);
    }
    return true;
  };
  // 設定変更を GeoJSON properties.fly へ書き戻してリロード後も維持する（IDB/サーバー保存の描画ルートのみ）
  uiHooks.persistFlySettings = async (entry) => {
    if (!entry?.drawn) return;
    const fly = { speed: entry.speed, height: entry.height, pitch: entry.pitch, step: entry.step, loop: entry.loop, view: entry.view };
    try {
      if (entry.drawn.kind === "idb" && window._routeStoreGet && window._routeStoreSet) {
        const pid = currentProjectId || "default";
        const geojson = JSON.parse(await window._routeStoreGet(pid, entry.drawn.name));
        geojson.properties = { ...(geojson.properties || {}), fly };
        await window._routeStoreSet(pid, entry.drawn.name, JSON.stringify(geojson));
      } else if (entry.drawn.kind === "server" && typeof window.kasugaiApi?.saveDataFile === "function") {
        const geojson = JSON.parse(await (await fetch(entry.url)).text());
        geojson.properties = { ...(geojson.properties || {}), fly };
        await window.kasugaiApi.saveDataFile(entry.drawn.name, JSON.stringify(geojson));
      }
    } catch (e) { /* 永続化失敗は無視（メモリ上の設定は有効） */ }
  };
  // applyInspector でリセットされたルートをタイトル一致で復帰する。
  // 位置と再生状態も戻す（設定変更で飛行が中断しないようにするため）
  uiHooks.resumeFlyPathByTitle = async (title, distance, wasActive) => {
    if (!walkModeActive || flyPath) return false;
    const index = flyPaths.findIndex(path => path.title === title);
    if (index < 0) return false;
    const select = document.querySelector("#fly-path-select");
    if (select) {
      renderFlyPathSelect();
      select.value = String(index);
    }
    updateFlyPathDeleteButton();
    if (walkRafId !== null) {
      cancelAnimationFrame(walkRafId);
      walkRafId = null;
    }
    await startFlyPath(index);
    if (!flyPathCoords || !flyPathCoords.length) {
      // 読み込み失敗時は flyPath が選択済みのまま残るため、再試行・フォールバックが通るよう戻す
      flyPath = null;
      return false;
    }
    const total = flyPathCumulativeDistances[flyPathCumulativeDistances.length - 1] || 0;
    flyPathDistance = Math.max(0, Math.min(distance || 0, total));
    updateFlyPathCamera(flyPathDistance);
    updateFlyPathVisibilityButton();
    if (wasActive) startFlyPathLoopIfNeeded();
    return true;
  };
  // ルート復帰に失敗した場合、手動ウォークとして入力を受け付けられる状態に戻す
  uiHooks.resumeManualWalk = () => {
    if (!walkModeActive || flyPath || walkRafId !== null) return;
    walkLastTime = performance.now();
    walkRafId = requestAnimationFrame(walkLoop);
  };

  modeSelect.addEventListener("click", () => {
    drawTabActive = false;
    stopDrawMode();
    setMode(modeSelect.value === "orbit" ? "walk" : "orbit");
  });
  const flyPathVisibilityBtn = document.querySelector("#fly-path-visibility");
  function updateFlyPathVisibilityButton() {
    if (!flyPathVisibilityBtn) return;
    const select = document.querySelector("#fly-path-select");
    if (!select || select.value === "__manual__" || !flyPathEntity) {
      flyPathVisibilityBtn.disabled = true;
      flyPathVisibilityBtn.textContent = t("fly.hide");
      return;
    }
    flyPathVisibilityBtn.disabled = false;
    flyPathVisibilityBtn.textContent = flyPathEntity.show ? t("fly.show") : t("fly.hide");
  }
  flyPathVisibilityBtn?.addEventListener("click", () => {
    if (flyPathEntity) {
      flyPathEntity.show = !flyPathEntity.show;
      updateFlyPathVisibilityButton();
    }
  });

  document.querySelector("#fly-path-select")?.addEventListener("change", () => {
    updateFlyPathDeleteButton();
    if (!walkModeActive) return;
    stopFlyPath();
    if (walkRafId) {
      cancelAnimationFrame(walkRafId);
      walkRafId = null;
    }
    const select = document.querySelector("#fly-path-select");
    const pathValue = select?.value || "__manual__";
    if (pathValue !== "__manual__") {
      const index = Number(pathValue);
      if (Number.isFinite(index) && index >= 0 && index < flyPaths.length) void startFlyPath(index);
    } else {
      walkLastTime = performance.now();
      walkRafId = requestAnimationFrame(walkLoop);
    }
    updateFlyPathVisibilityButton();
  });

  document.querySelector("#fly-path-delete")?.addEventListener("click", async () => {
    const select = document.querySelector("#fly-path-select");
    const index = Number(select?.value);
    const path = Number.isInteger(index) && index >= 0 && index < flyPaths.length ? flyPaths[index] : null;
    if (!path?.drawn) return;
    if (!window.confirm(t("fly.confirmDelete", { name: path.title }))) return;
    if (flyPath === path) stopFlyPath();
    if (path.drawn.kind === "idb") {
      await routeStore.remove(currentProjectId || "default", path.drawn.name);
    } else if (path.drawn.kind === "file") {
      const dir = await getDataDirHandle();
      if (!dir) return;
      await dir.removeEntry(path.drawn.name);
    }
    flyPaths.splice(index, 1);
    renderFlyPathSelect();
  });

  // .geojson ファイルを直接選んで IndexedDB へ取り込む
  const importFileInput = document.querySelector("#fly-path-import-file");
  document.querySelector("#fly-path-import")?.addEventListener("click", () => {
    importFileInput?.click();
  });
  importFileInput?.addEventListener("change", async () => {
    const files = [...(importFileInput.files || [])];
    if (!files.length) return;
    const projectId = currentProjectId || "default";
    const existingNames = new Set(await routeStore.names(projectId));
    let lastName = null;
    for (const file of files) {
      const name = file.name.replace(/\.geojson$/i, "");
      if (existingNames.has(name) && !window.confirm(t("fly.confirmOverwrite", { name }))) continue;
      await routeStore.set(projectId, name, await file.text());
      existingNames.add(name);
      lastName = name;
    }
    importFileInput.value = "";
    await ensureDrawnRouteFlyPath();
    if (lastName) {
      const select = document.querySelector("#fly-path-select");
      const idx = flyPaths.findIndex(p => p.title === lastName);
      if (select && idx >= 0) { select.value = String(idx); select.dispatchEvent(new Event("change")); }
    }
  });

  // 選択中の描画ルートを .geojson ファイルとしてダウンロード
  document.querySelector("#fly-path-download")?.addEventListener("click", async () => {
    const select = document.querySelector("#fly-path-select");
    const index = Number(select?.value);
    const path = Number.isInteger(index) && index >= 0 && index < flyPaths.length ? flyPaths[index] : null;
    if (!path?.drawn) return;
    const text = await (await fetch(path.url)).text();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/geo+json" }));
    a.download = `${path.title}.geojson`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  const drawModeToggle = document.querySelector("#draw-mode-toggle");
  function updateDrawModeButton() { if (drawModeToggle) drawModeToggle.classList.toggle("active", drawModeActive); }
  function getDrawAgl() {
    const el = document.querySelector("#draw-agl");
    const value = el ? Number(el.value) : NaN;
    return Number.isFinite(value) ? value : 0;
  }
  function addDrawPoint(screenPosition) {
    if (!drawModeActive) return;
    const ray = viewer.camera.getPickRay(screenPosition);
    if (!ray) return;
    const cartesian = viewer.scene.globe.pick(ray, viewer.scene);
    if (!cartesian) return;
    const carto = Cesium.Cartographic.fromCartesian(cartesian);
    const drawAgl = getDrawAgl();
    const point = Cesium.Cartesian3.fromRadians(carto.longitude, carto.latitude, carto.height + drawAgl);
    if (drawnPoints.length > 0) {
      const last = drawnPoints[drawnPoints.length - 1];
      const dx = point.x - last.x;
      const dy = point.y - last.y;
      const dz = point.z - last.z;
      if (dx * dx + dy * dy + dz * dz < 25) return;
    }
    drawnPoints.push(point);
    drawnPointHeights.push(drawAgl);
    flashDrawPoint(point);
    if (!drawLineEntity) {
      drawLineEntity = viewer.entities.add({
        polyline: {
          positions: new Cesium.CallbackProperty(() => drawnPoints, false),
          width: 4,
          material: new Cesium.PolylineGlowMaterialProperty({ color: Cesium.Color.CYAN, glowPower: 0.15 }),
        },
      });
    }
  }
  function flashDrawPoint(position) {
    const marker = viewer.entities.add({
      position,
      point: { pixelSize: 14, color: Cesium.Color.CYAN.withAlpha(0.9), outlineColor: Cesium.Color.WHITE, outlineWidth: 2 },
    });
    setTimeout(() => { viewer.entities.remove(marker); requestRender(); }, 400);
  }
  function updateDrawCursor() {
    viewer.canvas.style.cursor = drawModeActive ? "crosshair" : "";
  }
  function stopDrawMode() {
    drawModeActive = false;
    isDrawing = false;
    lastRightDownTime = 0;
    clearDrawnLine();
    updateDrawModeButton();
    updateDrawCursor();
    if (viewer.scene.screenSpaceCameraController) {
      ssec.zoomEventTypes = !walkModeActive || drawTabActive
        ? defaultZoomEventTypes
        : walkZoomWithoutWheel;
    }
  }
  function clearDrawnLine() {
    if (drawLineEntity) {
      viewer.entities.remove(drawLineEntity);
      drawLineEntity = null;
    }
    drawnPoints = [];
    drawnPointHeights = [];
  }
  function buildDrawnGeoJson() {
    if (drawnPoints.length < 2) return null;
    const coordinates = drawnPoints.map((p, i) => {
      const c = Cesium.Cartographic.fromCartesian(p);
      const lng = Number((c.longitude * 180 / Math.PI).toFixed(6));
      const lat = Number((c.latitude * 180 / Math.PI).toFixed(6));
      const agl = Number.isFinite(drawnPointHeights[i]) ? drawnPointHeights[i] : getDrawAgl();
      return [lng, lat, agl];
    });
    const baseHeight = Number.isFinite(drawnPointHeights[0]) ? drawnPointHeights[0] : getDrawAgl();
    return {
      type: "Feature",
      properties: { heightReference: "Terrain", heightOffset: baseHeight },
      geometry: { type: "LineString", coordinates },
    };
  }
  function drawnRouteFileName() {
    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `drawn_route_${timestamp}.geojson`;
  }

  async function saveDrawnRoute(name, text) {
    await routeStore.set(currentProjectId || "default", name, text);
  }

  async function cacheDrawnLine() {
    const geojson = buildDrawnGeoJson();
    if (!geojson) return;
    try {
      const name = drawnRouteFileName().replace(/\.geojson$/, "");
      const text = JSON.stringify(geojson, null, 2);
      await saveDrawnRoute(name, text);
      await ensureDrawnRouteFlyPath();
    } catch {}
  }

  function getCanvasPosition(event) {
    const rect = viewer.canvas.getBoundingClientRect();
    return new Cesium.Cartesian2(event.clientX - rect.left, event.clientY - rect.top);
  }
  const RIGHT_DOUBLE_MS = 400;
  let suppressContextMenu = false;
  function onDrawPointerDown(event) {
    if (!drawModeActive || event.button !== 2) return;
    event.preventDefault();
    const now = performance.now();
    const isDouble = now - lastRightDownTime < RIGHT_DOUBLE_MS;
    if (isDouble) {
      lastRightDownTime = 0;
      suppressContextMenu = true;
      if (drawnPoints.length >= 2) {
        void cacheDrawnLine();
        stopDrawMode();
      }
      return;
    }
    lastRightDownTime = now;
    addDrawPoint(getCanvasPosition(event));
  }
  function onDrawContextMenu(event) {
    if (!drawModeActive && !suppressContextMenu) return;
    event.preventDefault();
    suppressContextMenu = false;
  }

  viewer.canvas.addEventListener("pointerdown", onDrawPointerDown, { passive: false });
  viewer.canvas.addEventListener("contextmenu", onDrawContextMenu, { passive: false });

  if (drawModeToggle) {
    drawModeToggle.addEventListener("click", () => {
      if (drawModeActive) {
        stopDrawMode();
      } else {
        if (walkModeActive || flyPathActive) setMode("orbit");
        clearDrawnLine();
        drawModeActive = true;
        updateDrawModeButton();
        updateDrawCursor();
        if (viewer.scene.screenSpaceCameraController) {
          const ssec = viewer.scene.screenSpaceCameraController;
          ssec.enableZoom = true;
          const rightDrag = Cesium.CameraEventType.RIGHT_DRAG;
          ssec.zoomEventTypes = defaultZoomEventTypes.filter(t => t !== rightDrag && t?.eventType !== rightDrag);
        }
      }
    });
  }

  const lastKeyTap = { KeyW: 0, KeyS: 0 };
  function startFlyPathLoopIfNeeded() {
    if (flyPathRafId === null && flyPathCoords && flyPathCoords.length) {
      flyPathActive = true;
      flyPathLastTime = performance.now();
      flyPathRafId = requestAnimationFrame(flyPathLoop);
    }
  }

  window.addEventListener("keydown", event => {
    if (!walkModeActive) return;
    if (["INPUT", "SELECT", "TEXTAREA"].includes(event.target?.tagName)) return;
    const code = event.code;
    if (["KeyW", "KeyS", "KeyA", "KeyD", "KeyQ", "KeyE", "Equal", "Minus", "NumpadAdd", "NumpadSubtract", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Escape"].includes(code)) {
      event.preventDefault();
      if (code === "Escape") {
        setMode("orbit");
        return;
      }
      if (code === "KeyW" || code === "KeyS") {
        if (flyPath && flyPathCoords) {
          const direction = code === "KeyW" ? 1 : -1;
          const total = flyPathCumulativeDistances[flyPathCumulativeDistances.length - 1] || 0;
          flyPathTargetDistance = direction > 0 ? total : 0;
          startFlyPathLoopIfNeeded();
        } else if (!flyPathActive) {
          const now = performance.now();
          const direction = code === "KeyW" ? 1 : -1;
          if (!event.repeat && now - lastKeyTap[code] < 300) {
            autoMove = autoMove === direction ? 0 : direction;
          }
          if (!event.repeat) lastKeyTap[code] = now;
        }
      }
      walkKeys.add(code);
      if (!flyPathActive && flyPath && flyPathCoords && ["KeyQ", "KeyE", "Equal", "Minus", "NumpadAdd", "NumpadSubtract", "ArrowUp", "ArrowDown"].includes(code)) {
        applyWalkKeys(0.05);
        updateFlyPathCamera(flyPathDistance);
      }
    }
  });

  window.addEventListener("keyup", event => {
    walkKeys.delete(event.code);
  });

  document.querySelector("#layer-panel-toggle").addEventListener("click", event => {
    const panel = document.querySelector(".control-panel");
    const collapsed = panel.classList.toggle("collapsed");
    event.currentTarget.textContent = collapsed ? "+" : "−";
    event.currentTarget.setAttribute("aria-label", collapsed ? t("common.expand") : t("common.minimize"));
  });

  document.querySelector("#basemap-toggle").addEventListener("click", event => {
    const control = document.querySelector(".basemap-control");
    const collapsed = control.classList.toggle("collapsed");
    event.currentTarget.textContent = collapsed ? "+" : "−";
    event.currentTarget.setAttribute("aria-label", collapsed ? t("common.expand") : t("common.minimize"));
  });

  document.querySelector("#navigation-toggle").addEventListener("click", event => {
    const toolbar = document.querySelector(".navigation-toolbar");
    if (toolbar.classList.contains("collapsed")) {
      toolbar.classList.remove("collapsed");
    } else if (toolbar.classList.contains("compass-only")) {
      toolbar.classList.replace("compass-only", "collapsed");
    } else {
      toolbar.classList.add("compass-only");
    }
    const collapsed = toolbar.classList.contains("collapsed");
    event.currentTarget.textContent = collapsed ? "+" : "−";
    event.currentTarget.setAttribute("aria-label", collapsed ? t("common.expand") : t("common.minimize"));
  });

  [".control-panel", ".basemap-control", ".navigation-toolbar", ".chat-panel"].forEach(selector => {
    const panel = document.querySelector(selector);
    if (!panel) return;
    ["click", "mousedown", "dblclick", "touchstart", "touchmove", "wheel"].forEach(type => {
      panel.addEventListener(type, event => event.stopPropagation());
    });
  });

  document.querySelector("#apply-inspector").addEventListener("click", async () => {
    try {
      setInspectorStatus(t("inspector.status.saving"));
      await saveInspectorConfig();
      applyInspector(document.querySelector("#inspector-input").value);
      setInspectorStatus(t("inspector.status.saved"));
      // QGIS ライブ連携: インスペクタ適用をプロジェクトへ書き戻す
      liveWritebackEntries(getOrderedLayerItems());
    } catch (error) {
      setInspectorStatus(t("inspector.status.saveFailed", { error: error instanceof Error ? error.message : error }), true);
    }
  });

  document.querySelector("#theme-select")?.addEventListener("change", event => {
    const theme = inspectorThemes.find(entry => entry.name === event.target.value);
    if (theme) applyKascTheme(theme);
  });

  // レイヤ一覧: 全グループの一括展開/折りたたみ
  document.querySelector("#layer-expand-all")?.addEventListener("click", () => {
    setAllLayerGroupsExpanded(document.querySelector("#layer-list"), expandedLayerGroups, true);
  });
  document.querySelector("#layer-collapse-all")?.addEventListener("click", () => {
    setAllLayerGroupsExpanded(document.querySelector("#layer-list"), expandedLayerGroups, false);
  });

  // ポータル: 🏠ボタンで開始画面を開く / 「地図を開く」・Esc で閉じる / 「ビュー解除」で復元
  kascPortal().bindEvents();

  document.querySelector("#export-inspector")?.addEventListener("click", () => {
    // 認証モードでは /api/data/...?token= に書き換えられたURLが入っているため、
    // エクスポート前に gs:// / r2:// 形式へ戻す(セッショントークンの持ち出し防止)
    const auth = window.kasugaiAuth;
    const rawText = document.querySelector("#inspector-input").value;
    const text = auth && auth.restoreKasc ? auth.restoreKasc(rawText) : rawText;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${currentProjectId || "kasugai_canvas"}.kasc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setInspectorStatus(t("inspector.status.exported"));
  });

  // File System Access API: canvas_data フォルダへの直接保存(Chromium系のみ)。
  // フォルダハンドルは IndexedDB に保持し、次回以降は権限確認のみで再利用する
  // File System Access API: canvas_data フォルダへの直接保存(Chromium系のみ)。
  // フォルダハンドルは IndexedDB に保持し、次回以降は権限確認のみで再利用する
  const dataDirStore = {
    open() {
      return openAppDb();
    },
    async get(key) {
      try {
        const db = await this.open();
        return await new Promise(resolve => {
          const query = db.transaction("handles", "readonly").objectStore("handles").get(key);
          query.onsuccess = () => resolve(query.result || null);
          query.onerror = () => resolve(null);
        });
      } catch (e) { return null; }
    },
    async set(key, value) {
      try {
        const db = await this.open();
        await new Promise((resolve, reject) => {
          const tx = db.transaction("handles", "readwrite");
          tx.objectStore("handles").put(value, key);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
      } catch (e) {}
    },
  };

  // 描画ルート（GeoJSONテキスト）を IndexedDB に保存。キーは "<projectId>/<name>"
  const routeStore = {
    async names(projectId) {
      try {
        const db = await dataDirStore.open();
        return await new Promise(resolve => {
          const query = db.transaction("routes", "readonly").objectStore("routes").getAllKeys();
          query.onsuccess = () => {
            const prefix = `${projectId}/`;
            resolve((query.result || []).map(String).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length)));
          };
          query.onerror = () => resolve([]);
        });
      } catch (e) { return []; }
    },
    async get(projectId, name) {
      try {
        const db = await dataDirStore.open();
        return await new Promise(resolve => {
          const query = db.transaction("routes", "readonly").objectStore("routes").get(`${projectId}/${name}`);
          query.onsuccess = () => resolve(query.result ?? null);
          query.onerror = () => resolve(null);
        });
      } catch (e) { return null; }
    },
    async set(projectId, name, text) {
      try {
        const db = await dataDirStore.open();
        await new Promise((resolve, reject) => {
          const tx = db.transaction("routes", "readwrite");
          tx.objectStore("routes").put(text, `${projectId}/${name}`);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
      } catch (e) {}
    },
    async remove(projectId, name) {
      try {
        const db = await dataDirStore.open();
        await new Promise((resolve, reject) => {
          const tx = db.transaction("routes", "readwrite");
          tx.objectStore("routes").delete(`${projectId}/${name}`);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
      } catch (e) {}
    },
  };

  let dataDirHandle = null;
  const dataDirKey = () => `dataDir_${currentProjectId || "default"}`;
  const dataDirName = document.querySelector("#inspector-data-dir-name");

  async function updateDataDirLabel() {
    if (!dataDirName) return;
    if (!window.showDirectoryPicker) {
      dataDirName.textContent = t("inspector.dataDir.unsupported");
      return;
    }
    if (dataDirHandle) { dataDirName.textContent = dataDirHandle.name; return; }
    const saved = await dataDirStore.get(dataDirKey());
    dataDirName.textContent = saved ? t("inspector.dataDir.needsPermission", { name: saved.name }) : t("inspector.dataDir.unset");
  }

  async function pickDataDir() {
    const handle = await window.showDirectoryPicker({ mode: "readwrite" });
    dataDirHandle = handle;
    await dataDirStore.set(dataDirKey(), handle);
    await updateDataDirLabel();
    return handle;
  }

  async function getDataDirHandle() {
    if (!window.showDirectoryPicker) return null;
    if (dataDirHandle) {
      if (await dataDirHandle.queryPermission({ mode: "readwrite" }) === "granted") return dataDirHandle;
      if (await dataDirHandle.requestPermission({ mode: "readwrite" }) === "granted") return dataDirHandle;
    }
    const saved = await dataDirStore.get(dataDirKey());
    if (saved) {
      if (await saved.queryPermission({ mode: "readwrite" }) === "granted") { dataDirHandle = saved; return saved; }
      if (await saved.requestPermission({ mode: "readwrite" }) === "granted") { dataDirHandle = saved; return saved; }
    }
    return pickDataDir();
  }

  // 権限確認・ピッカーを出さず、許可済みのフォルダがある時だけ返す
  async function getGrantedDataDirHandle() {
    if (!window.showDirectoryPicker) return null;
    const handle = dataDirHandle || await dataDirStore.get(dataDirKey());
    if (handle && await handle.queryPermission({ mode: "readwrite" }) === "granted") {
      dataDirHandle = handle;
      return handle;
    }
    return null;
  }

  // canvas_data/(旧 canvas_data/)への保存: ローカルサーバー版は /api/files（ブラウザ非依存）、
  // それ以外は「フォルダを選択」で選んだ FSA フォルダへ書き込む。
  // 戻り値は書き込み先のフォルダ名(.kasc 参照用)
  async function saveToDataDir(name, content) {
    if (hasBackendFeature("fileWrite")) {
      const project = currentProjectId || "default";
      const rel = String(name).split("/").filter(Boolean).map(encodeURIComponent).join("/");
      const response = await fetch(backendUrl(`/api/files/${encodeURIComponent(project)}/${rel}`), { method: "PUT", body: content });
      if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);
      const result = await response.json().catch(() => ({}));
      return result?.dataDir || "canvas_data";
    }
    const dir = await getDataDirHandle();
    if (!dir) throw new Error(t("inspector.addFileNoDir"));
    const fileName = String(name).split("/").filter(Boolean).pop();
    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    return dir.name;
  }

  // 並行呼び出し（init・Drawタブ・addFlyPath 等）が既存チェックのスナップショットで
  // 重複登録するのを防ぐため、処理は直列化する
  let drawnRouteEnsureQueue = Promise.resolve();
  function _ensureDrawnRouteFlyPath() {
    const run = drawnRouteEnsureQueue.then(() => ensureDrawnRouteFlyPathInner());
    drawnRouteEnsureQueue = run.catch(() => {});
    return run;
  }

  async function ensureDrawnRouteFlyPathInner() {
    const projectId = currentProjectId || "default";
    const existing = new Set(flyPaths.map(p => p.title));
    // IndexedDB の描画ルート（ピッカー・権限不要）
    for (const name of await routeStore.names(projectId)) {
      if (existing.has(name)) continue;
      const text = await routeStore.get(projectId, name);
      if (text == null) continue;
      const objectUrl = URL.createObjectURL(new Blob([text], { type: "application/geo+json" }));
      const path = { title: name, url: objectUrl, speed: 30, height: 0, pitch: -10, loop: false, step: 100, view: "camera", drawn: { kind: "idb", name } };
      applyFlySettingsFromGeoJson(text, path);
      flyPaths.push(path);
      existing.add(name);
    }
    // 保存先フォルダ内の .geojson（許可済みの場合のみ・読み取り専用）
    const dir = await getGrantedDataDirHandle();
    if (dir) {
      try {
        for await (const entry of dir.values()) {
          if (entry.kind !== "file" || !entry.name.endsWith(".geojson")) continue;
          const title = entry.name.replace(/\.geojson$/, "");
          if (existing.has(title)) continue;
          const fileHandle = await dir.getFileHandle(entry.name);
          const file = await fileHandle.getFile();
          const text = await file.text();
          const objectUrl = URL.createObjectURL(new Blob([text], { type: "application/geo+json" }));
          const path = { title, url: objectUrl, speed: 30, height: 0, pitch: -10, loop: false, step: 100, view: "camera", drawn: { kind: "file", name: entry.name } };
          applyFlySettingsFromGeoJson(text, path);
          flyPaths.push(path);
          existing.add(title);
        }
      } catch (e) { console.error("ensureDrawnRouteFlyPath failed:", e); }
    }
    // ローカルサーバー版: projects/<id>/canvas_data/(旧 canvas_data/)を /api/files で列挙して .geojson をルート化
    if (hasBackendFeature("fileWrite")) {
      try {
        const entries = await window.kasugaiApi.listDataFiles();
        const dataDir = entries.dataDir || "canvas_data";
        for (const entry of entries) {
          if (!entry.name?.endsWith(".geojson")) continue;
          const title = entry.name.replace(/\.geojson$/, "");
          if (existing.has(title)) continue;
          const url = `${projectsBaseUrl(projectId)}${dataDir}/${entry.name.split("/").map(encodeURIComponent).join("/")}`;
          const path = { title, url, speed: 30, height: 0, pitch: -10, loop: false, step: 100, view: "camera", drawn: { kind: "server", name: entry.name } };
          try { applyFlySettingsFromGeoJson(await (await fetch(url)).text(), path); } catch (e) { /* 既定値のまま */ }
          flyPaths.push(path);
          existing.add(title);
        }
      } catch (e) { console.error("listDataFiles failed:", e); }
    }
    renderFlyPathSelect();
  }
  window._ensureDrawnRouteFlyPath = _ensureDrawnRouteFlyPath;
  window._routeStoreGet = (projectId, name) => routeStore.get(projectId, name);
  window._routeStoreSet = (projectId, name, text) => routeStore.set(projectId, name, text);

  document.querySelector("#inspector-data-dir")?.addEventListener("click", async () => {
    if (!window.showDirectoryPicker) {
      setInspectorStatus(t("inspector.status.fsUnsupported"), true);
      return;
    }
    try {
      await pickDataDir();
      await ensureDrawnRouteFlyPath();
      setInspectorStatus(t("inspector.status.dirSet"));
    } catch (error) {
      if (error && error.name === "AbortError") return;
      setInspectorStatus(t("inspector.status.dirFailed", { error: error instanceof Error ? error.message : error }), true);
    }
  });
  void updateDataDirLabel();

  // ファイルを canvas_data/ へ保存し、拡張子に応じた .kasc 行を設定へ追記して即時適用する
  const addFileInput = document.querySelector("#inspector-add-file");
  document.querySelector("#inspector-add-file-button")?.addEventListener("click", () => addFileInput?.click());
  addFileInput?.addEventListener("change", async () => {
    const files = [...(addFileInput.files || [])];
    addFileInput.value = "";
    for (const file of files) {
      try {
        const dir = (await saveToDataDir(file.name, file)) || "canvas_data";
        const ext = file.name.toLowerCase().split(".").pop() || "";
        const type = { geojson: "geojson", json: "geojson", gpkg: "gpkg", geopackage: "gpkg", fgb: "flatgeobuf", fgbz: "flatgeobuf", zst: "flatgeobuf", parquet: "geoparquet", kml: "kml", kmz: "kmz", gpx: "gpx", czml: "czml", topojson: "topojson", esrijson: "esrijson", arcgis: "arcgis", igc: "igc", polyline: "polyline", gml: "gml", geojsonl: "geojsonl", ndjson: "geojsonl", jsonl: "geojsonl", fgseq: "geojsonseq", geojsonseq: "geojsonseq", jsonseq: "geojsonseq", jsonfg: "geojson", wkt: "wkt", wkb: "wkb", shp: "shp", zip: "shp", csv: "csv", tsv: "tsv", tif: "geotiff", tiff: "geotiff", gtif: "geotiff" }[ext];
        if (type) {
          const title = file.name.replace(/\.[^.]+$/, "");
          window.kasugaiApi.addLayer(title, `${dir}/${file.name}`, { type });
          setInspectorStatus(t("inspector.addFileSaved", { name: file.name }));
        } else {
          setInspectorStatus(t("inspector.addFileSavedOnly", { name: file.name }));
        }
        void ensureDrawnRouteFlyPath();
      } catch (error) {
        if (error && error.name === "AbortError") continue;
        setInspectorStatus(t("inspector.addFileFailed", { error: error instanceof Error ? error.message : error }), true);
      }
    }
  });



  document.querySelector("#project-select")?.addEventListener("change", async event => {
    await switchProjectInPlace(event.target.value, kascLinkedUrls.get(event.target.value) || null);
  });

  const shareCopyBtn = document.querySelector("#share-copy");
  shareCopyBtn.addEventListener("click", async () => {
    // 正典形式（ビュー→ハッシュ）で最新化してから現在URLをコピーする
    updateUrlFromCamera();
    await navigator.clipboard?.writeText(window.location.href);
    shareCopyBtn.textContent = "✓";
    setTimeout(() => { shareCopyBtn.textContent = "🔗"; }, 1500);
  });

  // .kasc 行の相対参照(canvas_data/・./・../・ベアファイル名)を baseUrl 基準の
  // 絶対 URL へ書き換える。CDN→アプリの hub 書き出し用（参照解決基準が
  // 配信元 URL からローカル保存先へ変わるため）。URL スロットは `type:`
  // 直後の先頭2パートのみ対象とし、key=value・scheme 付きは触らない
  const absolutizeKascRefs = (text, baseUrl) => {
    const fileExt = "(geojson|json|fgb|flatgeobuf|fgbz|zst|parquet|gpkg|zip|kml|kmz|csv|tsv|tif|tiff|png|jpe?g|webp|duckdb|qml|xml|html?|glb|gltf|b3dm|3tz|xyz|mvt|pbf|bin)";
    const refRe = new RegExp("^(\\.{1,2}/|(?:canvas_data|DATA)/|[^|\\s<>\"']+\\." + fileExt.slice(1, -1) + ")$", "i");
    const isRef = (p) => !!p && !/^[a-z][a-z0-9+.-]*:/i.test(p) && !/^[a-z0-9_-]+=/i.test(p) && refRe.test(p);
    return String(text).split(/\r?\n/).map((line) => {
      const t = line.trim();
      if (!t || t.startsWith("#")) return line;
      const ci = t.indexOf(":");
      if (ci < 0) return line;
      const parts = t.slice(ci + 1).split("|");
      for (let i = 0; i < Math.min(parts.length, 2); i++) {
        const p = parts[i].trim();
        if (isRef(p)) {
          parts[i] = parts[i].replace(p, new URL(p, baseUrl).href);
          break;
        }
      }
      return t.slice(0, ci + 1) + parts.join("|");
    }).join("\n");
  };

  // CDN ホスト版 → アプリ版ハンドオフ（geosuite-hub /canvas/open 経由・
  // GeoSuite CV ボタンと同一経路）。hub 到達時は .kasc を書き出して
  // アプリへ渡す（起動中は register+switchProject・未起動は exe 起動・
  // 未導入は not_installed+インストーラURL）。hub 未導入時は起動中
  // アプリへの ?kasc=/?project= + ビューハッシュ引き渡しにフォールバック
  //
  // 公開 https サイトからの 127.0.0.1 接続はブラウザの「ローカルネット
  // ワークアクセス」権限が前提。未許可(prompt/denied)では hub・アプリの
  // 疎通が全て失敗してインストーラDLへ流れ、見た目「押しても無反応」に
  // なるため、その場合は許可方法を案内するモーダルを出す
  const showLocalNetworkDialog = (state, setupUrl) => {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:9999;display:flex;align-items:center;justify-content:center;";
    const panel = document.createElement("div");
    panel.style.cssText = "background:#fff;color:#1d2b35;max-width:520px;width:92%;border-radius:8px;padding:16px;display:flex;flex-direction:column;gap:10px;box-shadow:0 8px 30px rgba(0,0,0,0.3);";
    const titleEl = document.createElement("strong");
    titleEl.textContent = t("app.localNetTitle");
    const body = document.createElement("div");
    body.style.cssText = "font-size:0.9em;line-height:1.6;";
    body.textContent = `${t(state === "denied" ? "app.localNetDenied" : "app.localNetPrompt")} ${t("app.localNetInstaller")}`;
    const buttons = document.createElement("div");
    buttons.style.cssText = "display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;";
    const reload = document.createElement("button");
    reload.type = "button";
    reload.textContent = t("app.localNetReload");
    reload.style.cssText = "background:#2f7d8c;color:#fff;border:0;border-radius:4px;padding:6px 14px;";
    const download = document.createElement("button");
    download.type = "button";
    download.textContent = t("app.localNetDownload");
    download.style.cssText = "border:1px solid #2f7d8c;color:#2f7d8c;background:#fff;border-radius:4px;padding:6px 14px;";
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = t("app.localNetClose");
    const done = () => overlay.remove();
    reload.addEventListener("click", () => window.location.reload());
    download.addEventListener("click", () => { window.open(setupUrl, "_blank"); done(); });
    close.addEventListener("click", done);
    overlay.addEventListener("click", event => { if (event.target === overlay) done(); });
    buttons.append(reload, download, close);
    panel.append(titleEl, body, buttons);
    overlay.append(panel);
    document.body.append(overlay);
  };
  const openInAppBtn = document.querySelector("#open-in-app");
  openInAppBtn?.addEventListener("click", async () => {
    const setGlyph = (g) => { openInAppBtn.textContent = g; setTimeout(() => { openInAppBtn.textContent = "🖥"; }, 1500); };
    const SETUP_URL = "https://raw.githubusercontent.com/yamamoto-ryuzo/kasugai_canvas/main/download/kasugai_canvas_setup.exe";
    // アプリ版自身: リモートプロジェクト(?kasc=/外部登録)をローカルへ軽い取り込み。
    // .kasc を絶対参照化して /api/projects/import → projects/imported/<slug>/ +
    // 外部プロジェクト登録 → プロジェクト一覧へ永続化して切替える
    if (openInAppBtn.dataset.mode === "import") {
      try {
        const share = new URL(window.kasugaiApi.buildShareUrl());
        const src = share.searchParams.get("kasc")
          || rememberedKascUrl(share.searchParams.get("project") || "");
        if (!src) return;
        const res = await fetch(src, { cache: "no-store" });
        if (!res.ok) throw new Error(`kasc fetch ${res.status}`);
        const name = decodeURIComponent(new URL(src).pathname.split("/").pop() || "scene").replace(/\.kasc$/i, "") || "scene";
        const kasc = absolutizeKascRefs(await res.text(), new URL("./", src).href);
        const out = await fetch(backendUrl("/api/projects/import"), {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, kasc }),
        }).then(r => r.json().catch(() => null));
        if (!out || !out.ok || !out.id) throw new Error((out && out.error) || "import failed");
        window.location.href = `?project=${encodeURIComponent(out.id)}${location.hash}`;
      } catch (e) { setGlyph("⚠"); }
      return;
    }
    const hubBase = "http://127.0.0.1:8514";
    let hubOk = false;
    try {
      hubOk = await fetch(`${hubBase}/health`, { signal: AbortSignal.timeout(1500), cache: "no-store" })
        .then(r => (r.ok ? r.json() : null)).then(d => !!(d && d.hub)).catch(() => false);
    } catch (e) {}
    // ?kasc= リモートプロジェクトは .kasc の到達可否を先に確認する。
    // 配信元（QGIS geo_webview :8089 等の一時サーバー）が死んでいると
    // アプリ側でも同じく取得に失敗するため、死んだ ?kasc= URL を開かず警告する
    const share = new URL(window.kasugaiApi.buildShareUrl());
    const remoteKasc = share.searchParams.get("kasc");
    const kascUrl = remoteKasc
      || `${projectsBaseUrl(share.searchParams.get("project") || "default")}kasugai_canvas.kasc`;
    let kascText = null;
    try {
      const res = await fetch(kascUrl, { cache: "no-store" });
      if (res.ok) kascText = await res.text();
    } catch (e) {}
    if (remoteKasc && !kascText) { setGlyph("⚠"); return; }
    if (hubOk && kascText) {
      try {
        const name = decodeURIComponent(new URL(kascUrl).pathname.split("/").pop() || "scene").replace(/\.kasc$/i, "") || "scene";
        const kasc = absolutizeKascRefs(kascText, new URL("./", kascUrl).href);
        const out = await fetch(`${hubBase}/canvas/open`, {
          method: "POST", headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ name, kasc }),
        }).then(r => r.json().catch(() => null));
        if (out && out.status === "opened") {
          // mode:"running"（起動中アプリ）は既存タブ内で切り替わるだけで、
          // アプリのタブが無ければハンドオフが見えない。確実に見えるよう
          // アプリのURLも新規タブで開く（launched は exe 側が開くので不要）
          if (out.mode !== "launched") {
            const appBase = backendBaseUrl() || "http://127.0.0.1:8510";
            window.open(`${appBase}/cesium/?project=${encodeURIComponent(out.id || name)}${share.hash}`, "_blank");
          }
          setGlyph("✓"); return;
        }
        if (out && out.status === "not_installed") {
          window.open(out.download || SETUP_URL, "_blank");
          setGlyph("⬇"); return;
        }
      } catch (e) { /* hub 旧版・失敗時は下のフォールバックへ */ }
    }
    const local = backendBaseUrl();
    if (local) {
      const share = new URL(window.kasugaiApi.buildShareUrl());
      window.open(`${local}/cesium/${share.search}${share.hash}`, "_blank");
      setGlyph("✓");
    } else {
      // ローカル疎通が全て失敗。LNA 権限が未許可ならインストーラDLではなく
      // 許可方法の案内を出す（アプリ導入済みでも権限が無いと同じ症状になる。
      // 権限 API 非対応ブラウザでは null が返り、従来通りインストーラへ）
      const perm = await localNetworkPermission();
      if (perm?.state === "denied" || perm?.state === "prompt") {
        showLocalNetworkDialog(perm.state, SETUP_URL);
        setGlyph("⚠");
      } else {
        window.open(SETUP_URL, "_blank");
        setGlyph("⬇");
      }
    }
  });

  // アプリ版 → CDN ホスト版ハンドオフ（🖥 の逆方向）。表示中の .kasc を
  // ローカルサーバー配信のまま CDN ホスト版エンジンで開く
  // （エンジンはCDN・データはローカル）。localfs:// 等 URL 化できない
  // プロジェクトでは非表示（初期化ブロック側で制御）
  const openInWebBtn = document.querySelector("#open-in-web");
  openInWebBtn?.addEventListener("click", () => {
    const HOSTED_BASE = "https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable";
    const share = new URL(window.kasugaiApi.buildShareUrl());
    const remoteKasc = share.searchParams.get("kasc");
    const kascUrl = remoteKasc && /^https?:/i.test(remoteKasc)
      ? remoteKasc
      : `${projectsBaseUrl(share.searchParams.get("project") || "default")}kasugai_canvas.kasc`;
    window.open(`${HOSTED_BASE}/cesium/?kasc=${encodeURIComponent(kascUrl)}${share.hash}`, "_blank");
  });

  // スクリーンショット: 地表タイルの読み込みを待ってから render→toBlob で PNG 保存
  const screenshotBtn = document.querySelector("#screenshot-button");
  screenshotBtn?.addEventListener("click", () => {
    void (async () => {
      await new Promise(res => {
        const t0 = Date.now();
        const check = () => {
          if (viewer.scene.globe.tilesLoaded || Date.now() - t0 > 15000) res();
          else setTimeout(check, 250);
        };
        check();
      });
      // 同一タスク内で render→toBlob すれば preserveDrawingBuffer 不要
      viewer.render();
      viewer.canvas.toBlob(blob => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
        a.href = url;
        a.download = `kasugai_canvas_${currentProjectId || "map"}_${stamp}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }, "image/png");
    })();
  });

  initPrint({
    button: document.querySelector("#print-open"),
    t,
    captureMap: async () => {
      // 地表タイルの読み込み完了を待ってから描画(タイムアウト15s)
      await new Promise(res => {
        const t0 = Date.now();
        const check = () => {
          if (viewer.scene.globe.tilesLoaded || Date.now() - t0 > 15000) res();
          else setTimeout(check, 250);
        };
        check();
      });
      // 同一タスク内で render→toDataURL すれば preserveDrawingBuffer 不要
      viewer.render();
      return viewer.canvas.toDataURL("image/png");
    },
    // 画面中央の地表 m/px から概算縮尺分母を求める(3D視点の近似)
    getScaleDenominator: () => {
      try {
        const canvas = viewer.scene.canvas;
        const px = canvas.clientWidth ? canvas.width / canvas.clientWidth : 1;
        const pick = (x, y) => {
          const ray = viewer.camera.getPickRay(new Cesium.Cartesian2(x * px, y * px));
          return ray ? viewer.scene.globe.pick(ray, viewer.scene) : null;
        };
        const p0 = pick(canvas.clientWidth / 2, canvas.clientHeight / 2);
        const p1 = pick(canvas.clientWidth / 2 + 64, canvas.clientHeight / 2);
        if (!p0 || !p1) return null;
        const mpp = Cesium.Cartesian3.distance(p0, p1) / 64;
        return mpp > 0 ? mpp / 0.00028 : null;
      } catch {
        return null;
      }
    },
    getNorthAngleDeg: () => -(viewer.camera.heading * 180 / Math.PI),
    // 印刷範囲プレビュー用アダプタ
    mapEl: () => viewer.scene.canvas,
    getCenterLonLat: () => {
      try {
        const c = viewer.scene.canvas;
        const px = c.clientWidth ? c.width / c.clientWidth : 1;
        const ray = viewer.camera.getPickRay(
          new Cesium.Cartesian2(c.clientWidth / 2 * px, c.clientHeight / 2 * px));
        const p = ray && viewer.scene.globe.pick(ray, viewer.scene);
        if (!p) return null;
        const cg = Cesium.Cartographic.fromCartesian(p);
        return { lon: cg.longitude * 180 / Math.PI, lat: cg.latitude * 180 / Math.PI };
      } catch { return null; }
    },
    panByPx: (dx, dy) => {
      // 中央地表点と (dx,dy) 先の地表点の差分だけカメラを平行移動
      try {
        const c = viewer.scene.canvas;
        const px = c.clientWidth ? c.width / c.clientWidth : 1;
        const pick = (x, y) => {
          const ray = viewer.camera.getPickRay(new Cesium.Cartesian2(x * px, y * px));
          return ray ? viewer.scene.globe.pick(ray, viewer.scene) : null;
        };
        const p0 = pick(c.clientWidth / 2, c.clientHeight / 2);
        const p1 = pick(c.clientWidth / 2 + dx, c.clientHeight / 2 + dy);
        if (!p0 || !p1) return;
        const delta = Cesium.Cartesian3.subtract(p0, p1, new Cesium.Cartesian3());
        viewer.camera.position = Cesium.Cartesian3.add(
          viewer.camera.position, delta, viewer.camera.position);
      } catch { /* noop */ }
    },
    zoomToDenom: (d) => {
      // kasc.js の zoom↔camera height 換算では mpp=denom*0.00028=h
      const cg = viewer.camera.positionCartographic;
      viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(
          cg.longitude * 180 / Math.PI, cg.latitude * 180 / Math.PI, d * 0.00028) });
    },
    fitExtent: async (w, s, e, n) => {
      await viewer.camera.flyTo({
        destination: Cesium.Rectangle.fromDegrees(w, s, e, n) });
    },
  });

  document.querySelector("#shutdown-app").addEventListener("click", async () => {
    if (!isBackendAlive()) return;
    if (!confirm(t("app.confirmShutdown"))) return;
    await fetch(backendUrl("/api/shutdown"), { method: "POST" });
  });

  document.querySelector("#check-update").addEventListener("click", () => {
    void checkForUpdate();
  });

  document.querySelector("#install-update").addEventListener("click", () => {
    void installUpdate();
  });

  document.querySelector("#auto-update").addEventListener("change", () => {
    void saveUpdateSettings().catch(error => {
      document.querySelector("#version-status").textContent = t("update.autoSaveError", { error: error.message });
    });
  });

  document.querySelector("#fetch-allow-save")?.addEventListener("click", () => {
    void saveFetchSettings().catch(error => {
      document.querySelector("#fetch-allow-status").textContent = t("update.autoSaveError", { error: error.message });
    });
  });

  const languageSelect = document.querySelector("#language-select");
  if (languageSelect) {
    languageSelect.replaceChildren(...SUPPORTED_LANGUAGES.map(code => {
      const option = document.createElement("option");
      option.value = code;
      option.textContent = LANGUAGE_NAMES[code] || code;
      return option;
    }));
    languageSelect.value = getLanguage();
    languageSelect.addEventListener("change", () => { void setLanguage(languageSelect.value); });
  }
  window.addEventListener("kasugai:language-changed", () => {
    renderBasemapSelector();
    renderLayerList();
    renderFlyPathSelect();
    updateVectorSearchUI();
    void loadProjects();
    updateFlyPathVisibilityButton();
    void updateDataDirLabel();
    const modeSelect = document.querySelector("#mode-select");
    if (modeSelect) {
      const isWalk = modeSelect.value === "walk";
      modeSelect.textContent = isWalk ? t("nav.fly") : t("nav.orbitMode");
      modeSelect.setAttribute("aria-label", isWalk ? t("nav.flyMode") : t("nav.orbit"));
    }
  });

  document.querySelectorAll(".panel-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".panel-tab").forEach(item => item.classList.toggle("active", item === tab));
      document.querySelectorAll(".plugin-panel").forEach(panel => panel.classList.toggle("active", panel.id === tab.dataset.panel));
    });
  });

  document.querySelectorAll(".settings-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      const scope = tab.closest(".plugin-panel, #tools-dock") || document;
      scope.querySelectorAll(".settings-tab").forEach(item => item.classList.toggle("active", item === tab));
      scope.querySelectorAll(".settings-subpanel").forEach(panel => panel.classList.toggle("active", panel.id === tab.dataset.settingsPanel));
      if (["settings-cloud-panel", "settings-rclone-panel", "settings-drive-panel", "settings-save-panel"].includes(tab.dataset.settingsPanel)) void refreshCloudStatus();
      if (tab.dataset.settingsPanel === "settings-save-panel") void refreshSaveStatus();
    });
  });

  // ---- ツールドック（画面上部中央の横並びバー + ドロップダウン） ----
  // バーのボタンは .settings-tab なので汎用ハンドラが active 付け替えを先に行う。
  // ここではドロップダウンの開閉だけを制御し、開いている同じタブの再クリックで畳む
  const toolsDock = document.querySelector("#tools-dock");
  if (toolsDock) {
    const toolsDrop = toolsDock.querySelector("#tools-panel");
    const toolsBarTabs = [...toolsDock.querySelectorAll("#tools-bar .settings-tab")];
    const closeToolsDrop = () => {
      if (toolsDrop) toolsDrop.hidden = true;
      toolsBarTabs.forEach(item => item.classList.remove("active"));
    };
    toolsBarTabs.forEach(tab => {
      tab.addEventListener("click", () => {
        if (!toolsDrop) return;
        if (!toolsDrop.hidden && toolsDrop.dataset.openTab === tab.dataset.settingsPanel) closeToolsDrop();
        else { toolsDrop.hidden = false; toolsDrop.dataset.openTab = tab.dataset.settingsPanel; }
      });
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && toolsDrop && !toolsDrop.hidden) closeToolsDrop();
    });
    initToolsDockUX(toolsDock);
  }

  // ---- 管理ウィンドウ（⚙ボタンで開くモードレス・フローティングパネル） ----
  const manageWindow = document.querySelector("#manage-window");
  const manageOpenBtn = document.querySelector("#manage-open");
  if (manageWindow && manageOpenBtn) {
    const setManageOpen = (open) => {
      manageWindow.hidden = !open;
      manageOpenBtn.classList.toggle("active", open);
      if (open) void refreshCloudStatus();
    };
    manageOpenBtn.addEventListener("click", () => setManageOpen(manageWindow.hidden));
    manageWindow.querySelector("#manage-close")?.addEventListener("click", () => setManageOpen(false));
    manageWindow.querySelector("#manage-minimize")?.addEventListener("click", () => manageWindow.classList.toggle("minimized"));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !manageWindow.hidden) setManageOpen(false);
    });
    manageWindow.querySelectorAll(".manage-nav button").forEach((btn) => {
      btn.addEventListener("click", () => {
        manageWindow.querySelectorAll(".manage-nav button").forEach((item) => item.classList.toggle("active", item === btn));
        manageWindow.querySelectorAll(".manage-pane").forEach((pane) => pane.classList.toggle("active", pane.id === btn.dataset.managePane));
        if (btn.dataset.managePane === "manage-app") {
          void refreshCloudStatus();
          void refreshSaveStatus();
        }
      });
    });
    manageWindow.querySelectorAll(".manage-subnav button").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pane = btn.closest(".manage-pane");
        pane.querySelectorAll(".manage-subnav button").forEach((item) => item.classList.toggle("active", item === btn));
        pane.querySelectorAll(".settings-subpanel").forEach((panel) => panel.classList.toggle("active", panel.id === btn.dataset.manageSub));
        if (["settings-cloud-panel", "settings-rclone-panel", "settings-drive-panel", "settings-save-panel"].includes(btn.dataset.manageSub)) void refreshCloudStatus();
        if (btn.dataset.manageSub === "settings-save-panel") void refreshSaveStatus();
        if (btn.dataset.manageSub === "ai-install-panel") void refreshCliSetupStates();
      });
    });
    const manageTitlebar = manageWindow.querySelector(".manage-titlebar");
    manageTitlebar?.addEventListener("pointerdown", (event) => {
      if (event.target.closest("button")) return;
      event.preventDefault();
      const parent = manageWindow.offsetParent || document.body;
      const parentRect = parent.getBoundingClientRect();
      const rect = manageWindow.getBoundingClientRect();
      const offsetX = event.clientX - rect.left;
      const offsetY = event.clientY - rect.top;
      const onMove = (moveEvent) => {
        const maxX = Math.max(0, parentRect.width - rect.width);
        const maxY = Math.max(0, parentRect.height - rect.height);
        const nextX = Math.max(0, Math.min(moveEvent.clientX - parentRect.left - offsetX, maxX));
        const nextY = Math.max(0, Math.min(moveEvent.clientY - parentRect.top - offsetY, maxY));
        manageWindow.style.left = `${nextX}px`;
        manageWindow.style.top = `${nextY}px`;
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  // ---- クラウドストレージ設定タブ (rclone 連携) ----
  const cloudEls = {
    panel: document.querySelector("#settings-cloud-panel"),
    unavailable: document.querySelector("#cloud-unavailable"),
    controls: document.querySelector("#cloud-controls"),
    rcloneStatus: document.querySelector("#cloud-rclone-status"),
    installDir: document.querySelector("#cloud-install-dir"),
    recheck: document.querySelector("#cloud-rclone-recheck"),
    install: document.querySelector("#cloud-rclone-install"),
    remote: document.querySelector("#cloud-remote"),
    remoteRefresh: document.querySelector("#cloud-remote-refresh"),
    remoteType: document.querySelector("#cloud-remote-type"),
    remoteAdd: document.querySelector("#cloud-remote-add"),
    root: document.querySelector("#cloud-root"),
    permRead: document.querySelector("#cloud-perm-read"),
    permWrite: document.querySelector("#cloud-perm-write"),
    connect: document.querySelector("#cloud-connect"),
    stop: document.querySelector("#cloud-stop"),
    serveStatus: document.querySelector("#cloud-serve-status"),
    drive: document.querySelector("#cloud-drive"),
    mount: document.querySelector("#cloud-mount"),
    unmount: document.querySelector("#cloud-unmount"),
    inspectorLine: document.querySelector("#cloud-inspector-line"),
    saveKasc: document.querySelector("#cloud-save-kasc"),
    localize: document.querySelector("#cloud-localize"),
    localizeScope: document.querySelector("#cloud-localize-scope"),
    status: document.querySelector("#cloud-status"),
    // rclone タブ(別システム管理: 導入・リモート登録)側の要素
    rcloneUnavailable: document.querySelector("#rclone-unavailable"),
    rcloneControls: document.querySelector("#rclone-controls"),
    rcloneStatusLine: document.querySelector("#rclone-status"),
    // ドライブタブ(Windows net use)側の要素
    driveUnavailable: document.querySelector("#drive-unavailable"),
    driveControls: document.querySelector("#drive-controls"),
    driveStatusLine: document.querySelector("#drive-status"),
  };
  const cloudStorage = {
    get: key => localStorage.getItem(`kasugai.cloud.${key}`) || "",
    set: (key, value) => localStorage.setItem(`kasugai.cloud.${key}`, value || ""),
  };

  const setCloudStatus = (text, isError = false) => {
    if (!cloudEls.status) return;
    cloudEls.status.textContent = text;
    cloudEls.status.style.color = isError ? "#c0392b" : "";
  };
  // rclone タブ側のステータス行(導入・リモート追加の結果表示)
  const setRcloneStatus = (text, isError = false) => {
    if (!cloudEls.rcloneStatusLine) return;
    cloudEls.rcloneStatusLine.textContent = text;
    cloudEls.rcloneStatusLine.style.color = isError ? "#c0392b" : "";
  };
  // ドライブタブ側のステータス行(割当・解除の結果表示)
  const setDriveStatus = (text, isError = false) => {
    if (!cloudEls.driveStatusLine) return;
    cloudEls.driveStatusLine.textContent = text;
    cloudEls.driveStatusLine.style.color = isError ? "#c0392b" : "";
  };

  // ---- 保存タブ (ローカルサーバー版のみ: クラウド保存・納品パッケージ) ----
  const saveEls = {
    unavailable: document.querySelector("#save-unavailable"),
    controls: document.querySelector("#save-controls"),
    status: document.querySelector("#save-status"),
  };
  const setSaveStatus = (text, isError = false) => {
    if (!saveEls.status) return;
    saveEls.status.textContent = text;
    saveEls.status.style.color = isError ? "#c0392b" : "";
  };
  function refreshSaveStatus() {
    if (!saveEls.controls) return;
    const supported = hasBackendFeature("cloudRclone");
    if (saveEls.unavailable) saveEls.unavailable.hidden = supported;
    saveEls.controls.style.display = supported ? "" : "none";
  }

  const cloudApi = async (path, options = {}) => {
    const response = await fetch(backendUrl(`/api/cloud/${path}`), { cache: "no-store", ...options });
    const text = await response.text();
    if (!response.ok) throw new Error(text || response.statusText);
    try { return JSON.parse(text); } catch { return text; }
  };
  const cloudPost = (path, body) =>
    cloudApi(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });

  // クラウド連携の可否は capabilities 取得後( detectBackend 完了後 )にしか
  // 判定できないため、タブを開いたタイミングで都度評価する
  async function refreshCloudStatus() {
    if (!cloudEls.panel) return null;
    const supported = hasBackendFeature("cloudRclone");
    cloudEls.unavailable.hidden = supported;
    cloudEls.controls.style.display = supported ? "" : "none";
    if (cloudEls.rcloneUnavailable) cloudEls.rcloneUnavailable.hidden = supported;
    if (cloudEls.rcloneControls) cloudEls.rcloneControls.style.display = supported ? "" : "none";
    if (cloudEls.driveUnavailable) cloudEls.driveUnavailable.hidden = supported;
    if (cloudEls.driveControls) cloudEls.driveControls.style.display = supported ? "" : "none";
    if (!supported) return null;
    try {
      const status = await cloudApi("status");
      cloudEls.rcloneStatus.textContent = status.installed
        ? [status.version, status.path].filter(Boolean).join(" — ")
        : t("cloud.rclone.notInstalled");
      const previous = cloudEls.remote.value || cloudStorage.get("remote");
      cloudEls.remote.replaceChildren();
      (status.remotes || []).forEach(name => {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        cloudEls.remote.append(option);
      });
      if (previous) cloudEls.remote.value = previous;
      const serving = status.serving;
      cloudEls.serveStatus.textContent = serving
        ? `${serving.remote}:${serving.root || (serving.folderId ? `#${serving.folderId}` : "")} (port ${serving.port}, ${serving.readOnly ? "RO" : "RW"}${serving.drive ? `, ${serving.drive}:` : ""})`
        : t("cloud.serve.none");
      if (serving?.drive) cloudEls.drive.value = serving.drive;
      return status;
    } catch (error) {
      cloudEls.rcloneStatus.textContent = error instanceof Error ? error.message : String(error);
      return null;
    }
  }

  if (cloudEls.panel && cloudEls.controls) {
    {
      for (let code = "E".charCodeAt(0); code <= "Z".charCodeAt(0); code++) {
        const letter = String.fromCharCode(code);
        const option = document.createElement("option");
        option.value = letter;
        option.textContent = `${letter}:`;
        cloudEls.drive.append(option);
      }
      cloudEls.root.value = cloudStorage.get("root");
      cloudEls.installDir.value = cloudStorage.get("installDir");
      if (cloudStorage.get("perm") === "write") cloudEls.permWrite.checked = true;
      cloudEls.drive.value = cloudStorage.get("drive") || "K";

      cloudEls.recheck.addEventListener("click", () => void refreshCloudStatus());
      cloudEls.remoteRefresh.addEventListener("click", () => void refreshCloudStatus());

      cloudEls.install.addEventListener("click", async () => {
        try {
          setRcloneStatus(t("cloud.status.installing"));
          const dir = cloudEls.installDir.value.trim();
          cloudStorage.set("installDir", dir);
          const result = await cloudPost("install", { dir: dir || undefined });
          setRcloneStatus(t("cloud.status.installed", { path: result.path }));
          await refreshCloudStatus();
        } catch (error) {
          setRcloneStatus(error.message, true);
        }
      });

      cloudEls.remoteAdd.addEventListener("click", async () => {
        // リモート名は種別名をそのまま使う(同名リモートは既存設定を選ぶだけにする)
        const name = cloudEls.remoteType.value;
        if ([...cloudEls.remote.options].some(option => option.value === name)) {
          cloudEls.remote.value = name;
          setRcloneStatus(t("cloud.status.remoteExists", { name }));
          return;
        }
        try {
          await cloudPost("config", { name, type: name });
          setRcloneStatus(t("cloud.status.authorizing"));
          // OAuth 認可の完了を remotes の増加で検出する(最大2分)
          for (let i = 0; i < 40; i++) {
            await new Promise(resolve => setTimeout(resolve, 3000));
            const status = await refreshCloudStatus();
            if (status?.remotes?.includes(name)) {
              setRcloneStatus(t("cloud.status.remoteAdded", { name }));
              return;
            }
          }
          setRcloneStatus(t("cloud.status.authTimeout"), true);
        } catch (error) {
          setRcloneStatus(error.message, true);
        }
      });

      cloudEls.connect.addEventListener("click", async () => {
        const remote = cloudEls.remote.value;
        if (!remote) {
          setCloudStatus(t("cloud.status.noRemote"), true);
          return;
        }
        const readOnly = cloudEls.permRead.checked;
        const root = cloudEls.root.value.trim();
        const drive = cloudEls.drive.value;
        cloudStorage.set("remote", remote);
        cloudStorage.set("root", root);
        cloudStorage.set("perm", readOnly ? "read" : "write");
        cloudStorage.set("drive", drive);
        try {
          setCloudStatus(t("cloud.status.connecting"));
          await cloudPost("serve", { remote, root, readOnly, drive: drive || undefined });
          setCloudStatus(t("cloud.status.connected"));
          await refreshCloudStatus();
        } catch (error) {
          setCloudStatus(error.message, true);
        }
      });

      cloudEls.stop.addEventListener("click", async () => {
        try {
          await cloudPost("stop");
          setCloudStatus(t("cloud.status.stopped"));
          await refreshCloudStatus();
        } catch (error) {
          setCloudStatus(error.message, true);
        }
      });

      cloudEls.mount.addEventListener("click", async () => {
        const drive = cloudEls.drive.value;
        if (!drive) return;
        try {
          await cloudPost("drive", { action: "mount", drive });
          cloudStorage.set("drive", drive);
          setDriveStatus(t("cloud.status.mounted", { drive }));
          await refreshCloudStatus();
        } catch (error) {
          setDriveStatus(error.message, true);
        }
      });

      cloudEls.unmount.addEventListener("click", async () => {
        const drive = cloudEls.drive.value;
        if (!drive) return;
        try {
          await cloudPost("drive", { action: "unmount", drive });
          setDriveStatus(t("cloud.status.unmounted", { drive }));
          await refreshCloudStatus();
        } catch (error) {
          setDriveStatus(error.message, true);
        }
      });

      // 現在の入力値から cloud: 設定行を生成し、インスペクタへ追記(既存行は置換)して適用する。
      // .kasc に残れば次回起動・プロジェクト読み込み時に自動接続される
      cloudEls.inspectorLine?.addEventListener("click", () => {
        const remote = cloudEls.remote.value;
        if (!remote) {
          setSaveStatus(t("cloud.status.noRemote"), true);
          return;
        }
        const segments = [remote];
        const root = cloudEls.root.value.trim();
        if (root) segments.push(root);
        if (cloudEls.permWrite.checked) segments.push("perm=write");
        const drive = cloudEls.drive.value;
        if (drive) segments.push(`drive=${drive}`);
        const line = `cloud: ${segments.join(" | ")}`;
        const input = document.querySelector("#inspector-input");
        if (!input) return;
        const lines = input.value.split(/\r?\n/);
        const index = lines.findIndex(l => /^\s*cloud\s*:/i.test(l));
        if (index >= 0) lines[index] = line;
        else lines.push(line);
        input.value = lines.join("\n");
        setSaveStatus(t("cloud.status.lineAdded"));
        applyInspector(input.value);
      });

      cloudEls.saveKasc.addEventListener("click", async () => {
        // エクスポートと同じく ?token= を gs:// / r2:// に戻してから保存する
        const auth = window.kasugaiAuth;
        const rawText = document.querySelector("#inspector-input")?.value || "";
        const text = auth && auth.restoreKasc ? auth.restoreKasc(rawText) : rawText;
        const fileName = `${currentProjectId || "kasugai_canvas"}.kasc`;
        if (!window.confirm(t("cloud.saveKascConfirm", { name: fileName }))) return;
        try {
          await fetch(backendUrl(`/api/cloud/file?path=${encodeURIComponent(fileName)}`), {
            method: "PUT",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: text,
          }).then(async response => {
            if (!response.ok) throw new Error(await response.text() || response.statusText);
          });
          setSaveStatus(t("cloud.status.kascSaved", { name: fileName }));
        } catch (error) {
          setSaveStatus(error.message, true);
        }
      });

      cloudEls.localize.addEventListener("click", async () => {
        const scope = cloudEls.localizeScope.value;
        const path = scope === "project" ? "canvas_data/" : "../canvas_data/";
        if (!window.confirm(t("cloud.localizeConfirm", { path }))) return;
        cloudEls.localize.disabled = true;
        try {
          setSaveStatus(t("cloud.status.localizing"));
          const result = await cloudPost("localize", { project: currentProjectId || "default", scope });
          const parts = [
            result.cloudSynced ? t("cloud.status.localizedCloud") : t("cloud.status.localizedNoCloud"),
          ];
          if (result.downloaded || result.failed?.length || result.kascRewritten) {
            parts.push(t("cloud.status.localizedHttp", { count: result.downloaded ?? 0, path: result.dataReference || path.replace(/\/$/, "") }));
          } else {
            parts.push(t("cloud.status.localizedNothing"));
          }
          if (result.tilesets?.length) {
            const files = result.tilesets.reduce((sum, entry) => sum + (entry.files || 0), 0);
            parts.push(t("cloud.status.localizedTiles", { count: result.tilesets.length, files, path: result.dataReference || path.replace(/\/$/, "") }));
          }
          if (result.tilesetSkipped?.length) parts.push(t("cloud.status.localizedTilesSkipped", { count: result.tilesetSkipped.length }));
          if (result.xyzTiles?.length) parts.push(t("cloud.status.localizedXyz", { count: result.xyzTiles.length, path: result.dataReference || path.replace(/\/$/, "") }));
          if (result.failed?.length) parts.push(t("cloud.status.localizedFailed", { count: result.failed.length }));
          if (result.cloudRefsRemaining) parts.push(t("cloud.status.localizedCloudLeft", { count: result.cloudRefsRemaining }));
          if (result.outputPath) parts.push(t("cloud.status.localizedOut", { path: result.outputPath }));
          setSaveStatus(parts.join(" / "), !!result.failed?.length);
        } catch (error) {
          setSaveStatus(error.message, true);
        } finally {
          cloudEls.localize.disabled = false;
        }
      });
    }
  }

  viewer.camera.changed.addEventListener(() => {
    updateCameraInputs();
    window.kasugaiApi?.emit("camera-changed", window.kasugaiApi.getCamera());
  });


  // 実行時オブジェクト(Tileset/DataSource/Primitive)から対応するレイヤー定義を引く。
  // 属性パネルで「どのグループのどのレイヤーの地物か」を明示するために使う
  const findAttrLayerItem = target => {
    if (!target) return null;
    for (const [id, obj] of layerRuntimeTargets) {
      if (obj === target) return layerState.get(id) || null;
    }
    return null;
  };

  // 「選択中のレイヤ属性一覧」ボタン用にレイヤーIDを dataset に保持する
  const setAttrLayerContext = (attr, item) => {
    if (item) {
      attr.dataset.layerId = item.id;
      attr.dataset.layerTitle = item.title || item.id;
    } else {
      delete attr.dataset.layerId;
      delete attr.dataset.layerTitle;
    }
  };

  // 属性表示の先頭に出す「グループ / レイヤー名」のラベル
  const attrLayerPathText = item => (item?.title ? (item.group ? `${item.group} / ${item.title}` : item.title) : null);

  // 1件分のピック結果を {item,label,entries} に正規化する。
  // 属性を持たない描画物(地形・モデル等)は null を返す
  // クリック位置の緯度経度(entity 包含判定用)
  const pickLngLat = position => {
    try {
      const cart = viewer.camera.pickEllipsoid(position, viewer.scene.globe.ellipsoid);
      if (!cart) return null;
      const c = Cesium.Cartographic.fromCartesian(cart);
      return { lng: Cesium.Math.toDegrees(c.longitude), lat: Cesium.Math.toDegrees(c.latitude) };
    } catch (_) { return null; }
  };
  // hierarchy(PolygonHierarchy | その配列)が緯度経度を含むか。
  // entity._qmlInvHier には反転マスク適用前の元 hierarchy が入るため、
  // これを渡せば論理ジオメトリでの判定になる
  const hierContains = (hier, lng, lat) => {
    const toRing = ps => (ps || []).map(p => {
      const c = Cesium.Cartographic.fromCartesian(p);
      return [Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude)];
    });
    for (const h of (Array.isArray(hier) ? hier : (hier ? [hier] : []))) {
      const outer = toRing(h?.positions);
      if (outer.length < 3) continue;
      const coords = [outer, ...(h?.holes || []).map(hh => toRing(hh?.positions)).filter(r => r.length >= 3)];
      if (pointInPolygonCoords(lng, lat, coords)) return true;
    }
    return false;
  };
  // drillPick の結果を整える:
  //  - 反転マスク(_qmlInvHier=元 hierarchy)のマスク領域ヒットを除去
  //  - 塗り無しポリゴン内部など未ピック分を entity の包含判定で追加
  const refinePolygonPick = (pickedList, position, time) => {
    const ll = pickLngLat(position);
    if (!ll) return pickedList;
    const kept = pickedList.filter(p => {
      const e = p?.id;
      if (!e?._qmlInvHier) return true;
      return hierContains(e._qmlInvHier, ll.lng, ll.lat);
    });
    const seen = new Set(kept.map(p => p?.id).filter(Boolean));
    for (let i = 0; i < viewer.dataSources.length; i++) {
      const ds = viewer.dataSources.get(i);
      if (ds === localSelDs || ds === qgisSelDs || ds.show === false) continue;
      for (const e of ds.entities?.values || []) {
        if (e._kascAux || e.show === false || seen.has(e)) continue;
        const hier = e._qmlInvHier ?? e.polygon?.hierarchy?.getValue?.(time);
        if (!hier) continue;
        if (hierContains(hier, ll.lng, ll.lat)) kept.push({ id: e });
        seen.add(e);
      }
    }
    return kept;
  };

  const describePicked = (picked, time) => {
    if (picked instanceof Cesium.Cesium3DTileFeature) {
      // Cesium 1.9x以降の構造化メタデータは getPropertyIds() で列挙する
      // (getPropertyNames は存在しない場合があり空テーブルになる)
      const names = picked.getPropertyIds ? picked.getPropertyIds()
        : picked.getPropertyNames ? picked.getPropertyNames() : [];
      return {
        item: findAttrLayerItem(picked.tileset || picked.primitive),
        entries: names.map(name => [name, picked.getProperty(name)]),
        picked,
      };
    }
    if (Cesium.GeoJsonPrimitive && picked.parentPrimitive instanceof Cesium.GeoJsonPrimitive && picked.properties) {
      return {
        item: findAttrLayerItem(picked.parentPrimitive),
        entries: Object.entries(picked.properties),
        picked,
      };
    }
    const entity = picked.id;
    if (entity?.properties) {
      const ds = entity.entityCollection && entity.entityCollection.owner;
      const match = ds ? vectorDataSources.find(item => item.ds === ds) : null;
      return {
        item: (match && layerState.get(match.id)) || findAttrLayerItem(ds),
        label: typeof entity.name === "string" && entity.name ? entity.name : null,
        entries: Object.entries(entity.properties.getValue(time) || {}),
        entity,
        picked,
      };
    }
    return null;
  };

  // 同一地物の重複ピック除外用キー。entity は billboard+label 等の
  // 複数描画で重複ヒットしうるため entity で判定する。GeoJsonPrimitive は
  // Multi系ジオメトリのパーツが同一 properties 参照を共有するためそれで判定する。
  // 3D Tiles feature は drillPick の各パスで別インスタンスになりうるため
  // content+featureId の複合キーで判定する
  const tileContentSeq = new WeakMap();
  let tileContentSeqNext = 0;
  const pickedDedupKey = picked => {
    if (picked instanceof Cesium.Cesium3DTileFeature) {
      if (picked.featureId === undefined) return picked;
      const owner = picked.content || picked.tileset || picked.primitive || picked;
      let seq = tileContentSeq.get(owner);
      if (seq === undefined) { seq = tileContentSeqNext++; tileContentSeq.set(owner, seq); }
      return `tile:${seq}:${picked.featureId}`;
    }
    if (Cesium.GeoJsonPrimitive && picked?.parentPrimitive instanceof Cesium.GeoJsonPrimitive) return picked.properties || picked;
    return picked?.id || picked;
  };

  const buildAttrTable = entries => {
    const table = document.createElement("table");
    table.style.width = "100%";
    table.style.borderCollapse = "collapse";
    table.style.fontSize = "12px";
    entries.forEach(([key, value]) => {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.textContent = key;
      th.style.textAlign = "left";
      th.style.padding = "3px 6px";
      th.style.borderBottom = "1px solid #cbd9de";
      const td = document.createElement("td");
      td.textContent = value === undefined ? "" : String(value);
      td.style.padding = "3px 6px";
      td.style.borderBottom = "1px solid #cbd9de";
      tr.append(th, td);
      table.append(tr);
    });
    return table;
  };

  // drillPick の深度探索上限。重なりは通常数件だが、無制限だと
  // ピック毎に描画パスが増えるため上限を設ける
  const DRILL_PICK_LIMIT = 16;

  // ---- WMS GetFeatureInfo(地図クリックの属性問い合わせ・engine-cesium 監査) ----
  // wms: 行は URL テンプレート化して描画するため Cesium の pickFeatures は
  // 使えない。クリック点の緯度経度を中心とする小窓 GetMap パラメータで
  // GetFeatureInfo を発行し、応答地物を属性パネルへ追記する
  // (透視 3D でも表示全体の BBOX に依存しない方式)
  let wmsFeatureInfoSeq = 0;

  const buildWmsGetFeatureInfoUrl = (item, lon, lat) => {
    const info = item.wmsInfo;
    // クリック点を中心とする小窓(画面上 ~12px ぶんの地理範囲)
    let degWin = 0.002;
    try {
      const rect = viewer.camera.computeViewRectangle(viewer.scene.globe.ellipsoid);
      const w = viewer.canvas.clientWidth || viewer.canvas.width;
      if (rect && w) degWin = (Math.abs(Cesium.Math.toDegrees(rect.east - rect.west)) / w) * 12;
    } catch (_) {}
    const half = degWin / 2;
    const west = lon - half, south = lat - half, east = lon + half, north = lat + half;
    const ver = String(info.version || "1.1.1");
    const is13 = ver.startsWith("1.3");
    const p = new URLSearchParams();
    p.set("SERVICE", "WMS");
    p.set("VERSION", ver);
    p.set("REQUEST", "GetFeatureInfo");
    p.set("LAYERS", info.layers);
    p.set("QUERY_LAYERS", info.queryLayers || info.layers);
    p.set("STYLES", info.styles || "");
    p.set("WIDTH", "8");
    p.set("HEIGHT", "8");
    p.set("FORMAT", "image/png");
    p.set("TRANSPARENT", "TRUE");
    p.set("FEATURE_COUNT", String(info.featureCount || "10"));
    if (info.time) p.set("TIME", String(info.time));
    if (info.elevation) p.set("ELEVATION", String(info.elevation));
    if (info.exceptions) p.set("EXCEPTIONS", String(info.exceptions));
    if (info.sld) p.set("SLD", String(info.sld));
    if (info.sldBody) p.set("SLD_BODY", String(info.sldBody));
    for (const [k, v] of Object.entries(info.dims || {})) {
      if (v !== undefined && v !== null && v !== "") p.set("DIM_" + k.slice(4).toUpperCase(), String(v));
    }
    if (is13) {
      p.set("CRS", "EPSG:4326");
      p.set("BBOX", `${south},${west},${north},${east}`); // EPSG:4326 は lat,lon 軸順
      p.set("I", "4"); p.set("J", "4");
    } else {
      p.set("SRS", "EPSG:4326");
      p.set("BBOX", `${west},${south},${east},${north}`);
      p.set("X", "4"); p.set("Y", "4");
    }
    p.set("INFO_FORMAT", info.infoFormat || "application/json");
    const sep = String(info.url).includes("?") ? "&" : "?";
    return `${info.url}${sep}${p.toString()}`;
  };

  // GetFeatureInfo 応答テキストを [{title, entries}] へ正規化する。
  // application/json(GeoJSON FeatureCollection)優先、非 JSON はテキスト表示
  const parseWmsFeatureInfoResponse = (text, item) => {
    const blocks = [];
    try {
      const json = JSON.parse(text);
      const features = Array.isArray(json?.features) ? json.features : (json?.type === "Feature" ? [json] : []);
      for (const f of features.slice(0, 10)) {
        const props = f?.properties;
        const entries = props && typeof props === "object" ? Object.entries(props) : [];
        if (entries.length) blocks.push({ title: attrLayerPathText(item) || item.title, entries });
      }
      // 有効な JSON(FeatureCollection 空含む)はテキスト扱いしない。
      // 空 FeatureCollection を生 JSON として属性パネルへ出すのはノイズなので表示しない
      return blocks;
    } catch (_) { /* 非 JSON は下へ */ }
    const cleaned = String(text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (cleaned && cleaned.length > 2 && !/^no features|empty result/i.test(cleaned)) {
      blocks.push({ title: attrLayerPathText(item) || item.title, entries: [["WMS", cleaned.slice(0, 400)]] });
    }
    return blocks;
  };

  const appendWmsFeatureInfoBlocks = (attr, blocks) => {
    for (const block of blocks) {
      const wrap = document.createElement("div");
      wrap.className = "attr-feature";
      const header = document.createElement("button");
      header.type = "button";
      header.className = "attr-layer-path attr-feature-toggle";
      const marker = document.createElement("span");
      marker.className = "attr-feature-marker";
      marker.textContent = "▾";
      const labelEl = document.createElement("span");
      labelEl.textContent = `${block.title} (WMS)`;
      header.append(marker, labelEl);
      const table = buildAttrTable(block.entries);
      header.addEventListener("click", () => {
        const open = table.hidden;
        table.hidden = !open;
        marker.textContent = open ? "▾" : "▸";
      });
      wrap.append(header, table);
      attr.append(wrap);
    }
  };

  // クリック毎に可視 wms レイヤーへ問い合わせ、結果を属性パネルへ追記する。
  // seq で遅延到着した古い応答の混入を防ぐ
  const runWmsFeatureInfo = async position => {
    const targets = tileLayers.filter(item => item.wmsInfo && effectiveLayerShow(item));
    if (!targets.length) return;
    const seq = ++wmsFeatureInfoSeq;
    const ray = viewer.camera.getPickRay(position);
    const cartesian = ray
      ? ((() => { try { return viewer.scene.globe.pick(ray, viewer.scene); } catch (e) { return null; } })()
        || viewer.camera.pickEllipsoid(position, viewer.scene.globe.ellipsoid))
      : null;
    if (!cartesian) return;
    const carto = Cesium.Cartographic.fromCartesian(cartesian);
    const lon = carto.longitude * 180 / Math.PI;
    const lat = carto.latitude * 180 / Math.PI;
    const attr = document.querySelector("#attr-content");
    for (const item of targets) {
      try {
        const url = buildWmsGetFeatureInfoUrl(item, lon, lat);
        const res = await fetch(proxyFetchUrl(url, item.proxy));
        if (!res.ok || seq !== wmsFeatureInfoSeq) continue;
        const blocks = parseWmsFeatureInfoResponse(await res.text(), item);
        if (!blocks.length || seq !== wmsFeatureInfoSeq) continue;
        // 地物ピックが空で attr.empty 表示中なら上書き、そうでなければ追記
        if (attr && attr.childElementCount === 0) attr.replaceChildren();
        if (attr) appendWmsFeatureInfoBlocks(attr, blocks);
      } catch (_) { /* 問い合わせ失敗は無視 */ }
    }
  };

  const clickHandler = new Cesium.ScreenSpaceEventHandler(viewer.canvas);
  clickHandler.setInputAction(movement => {
    // form: loc フィールドの位置拾いモード: 1クリックで座標をPromiseへ返す
    if (formPickResolve) {
      const resolve = formPickResolve;
      formPickResolve = null;
      const ray = viewer.camera.getPickRay(movement.position);
      const cartesian = ray
        ? ((() => { try { return viewer.scene.globe.pick(ray, viewer.scene); } catch (e) { return null; } })()
          || viewer.camera.pickEllipsoid(movement.position, viewer.scene.globe.ellipsoid))
        : null;
      if (cartesian) {
        const carto = Cesium.Cartographic.fromCartesian(cartesian);
        resolve({ lon: carto.longitude * 180 / Math.PI, lat: carto.latitude * 180 / Math.PI });
      } else resolve(null);
      return;
    }
    // Street View 地点拾いモード: クリック位置の地表座標で Street View を開く
    if (streetViewPickMode) {
      streetViewPickMode = false;
      updateStreetViewPickButton();
      void updateStreetViewPickCoverage();
      const ray = viewer.camera.getPickRay(movement.position);
      const cartesian = ray
        ? ((() => { try { return viewer.scene.globe.pick(ray, viewer.scene); } catch (e) { return null; } })()
          || viewer.camera.pickEllipsoid(movement.position, viewer.scene.globe.ellipsoid))
        : null;
      if (cartesian) {
        const carto = Cesium.Cartographic.fromCartesian(cartesian);
        void openStreetViewAt(carto.latitude * 180 / Math.PI, carto.longitude * 180 / Math.PI);
      }
      return;
    }
    // 地点座標取得モード: 属性ピックより優先して座標ポップアップを出す
    if (coordPickMode) {
      const ray = viewer.camera.getPickRay(movement.position);
      const cartesian = ray
        ? ((() => { try { return viewer.scene.globe.pick(ray, viewer.scene); } catch (e) { return null; } })()
          || viewer.camera.pickEllipsoid(movement.position, viewer.scene.globe.ellipsoid))
        : null;
      if (cartesian) {
        const carto = Cesium.Cartographic.fromCartesian(cartesian);
        showCoordPopup(movement.position, carto.latitude * 180 / Math.PI, carto.longitude * 180 / Math.PI);
      }
      return;
    }
    // 計測・断面・見通しツールのモードがアクティブなら属性ピックより優先して頂点拾いに使う
    if (geoTools && geoTools.handleClick(movement.position)) return;
    if (walkModeActive) return;
    const time = Cesium.JulianDate.now();
    // 重なった地物も拾えるよう drillPick で手前から順に全件取得する。
    // 反転マスク領域の誤ヒット除去と塗り無しポリゴン内部の包含フォールバックを適用
    const pickedList = refinePolygonPick(
      viewer.scene.drillPick(movement.position, DRILL_PICK_LIMIT) || [], movement.position, time);
    // silhouette ポストプロセス有効中は pick 結果を選択ハイライト対象にする。
    // selected には Sandcastle 例に倣い pick オブジェクトではなく primitive を渡す
    // (Cesium3DTileFeature 等 primitive を持たない pick はそのまま入れる)
    const silhouetteStage = postProcessApiStages.get("silhouette");
    if (silhouetteStage) {
      try {
        silhouetteStage.selected = pickedList.slice(0, DRILL_PICK_LIMIT).map(p => p?.primitive || p).filter(Boolean);
        viewer.scene.requestRender();
      } catch (_) {}
    }
    const attr = document.querySelector("#attr-content");
    attr.replaceChildren();
    document.querySelectorAll(".panel-tab").forEach(tab => tab.classList.toggle("active", tab.dataset.panel === "attr-panel"));
    document.querySelectorAll(".plugin-panel").forEach(panel => panel.classList.toggle("active", panel.id === "attr-panel"));

    if (!pickedList.length) {
      setAttrLayerContext(attr, null);
      attr.textContent = t("attr.empty");
      clearLocalSelection(); // 空白クリックで選択解除
      // 地物が無くても表示中 WMS レイヤーには属性がある可能性があるため問い合わせる
      void runWmsFeatureInfo(movement.position);
      return;
    }

    const seen = new Set();
    const records = [];
    for (const picked of pickedList) {
      const key = pickedDedupKey(picked);
      if (seen.has(key)) continue;
      seen.add(key);
      const record = describePicked(picked, time);
      if (record) records.push(record);
    }

    if (!records.length) {
      setAttrLayerContext(attr, null);
      attr.textContent = t("attr.noAttrs");
      clearLocalSelection();
      return;
    }

    // ピックした地物を選択色/反転色でハイライトする
    updateLocalSelection(records, time);

    // 「選択中のレイヤ属性一覧」は最前面の地物が属するレイヤーに紐付ける
    setAttrLayerContext(attr, records.map(record => record.item).find(Boolean) || null);

    const multiple = records.length > 1;
    if (multiple) {
      const count = document.createElement("div");
      count.className = "attr-picked-count";
      count.textContent = t("attr.pickedCount", { count: records.length });
      attr.append(count);
    }
    // 複数件時はヘッダーのみ表示し、行クリックで属性を開閉する。
    // 1件のみなら属性を最初から展開する
    records.forEach((record, index) => {
      const block = document.createElement("div");
      block.className = "attr-feature";
      let label = attrLayerPathText(record.item) || record.label || t("attr.otherFeature");
      if (multiple) label = `${index + 1}. ${label}`;
      const header = document.createElement("button");
      header.type = "button";
      header.className = "attr-layer-path attr-feature-toggle";
      const marker = document.createElement("span");
      marker.className = "attr-feature-marker";
      const labelEl = document.createElement("span");
      labelEl.textContent = label;
      header.append(marker, labelEl);
      // simplestyle §3: 地物 title=ポップアップ見出し・description=本文(HTML可)
      const fpProps = Object.fromEntries(record.entries || []);
      const fpMeta = featurePopupMeta(fpProps);
      const fpBody = document.createElement("div");
      // QGIS <previewExpression>(表示式): 地物の表示名。simplestyle title が
      // 無ければこちらを見出しに使う(QGIS の識別結果ツリーの地物名と同じ意味)
      let fpTitle = fpMeta.title;
      if ((fpTitle == null || fpTitle === "") && record.item?.qmlStyle?.displayFor) {
        try {
          const d = record.item.qmlStyle.displayFor(fpProps);
          if (d != null && d !== "") fpTitle = String(d);
        } catch (_) {}
      }
      if (fpTitle != null && fpTitle !== "") {
        const tEl = document.createElement("div");
        tEl.className = "attr-feature-ptitle";
        tEl.style.cssText = "font-weight:700;font-size:13px;margin:2px 0 2px;color:#1d2b36;";
        tEl.textContent = String(fpTitle);
        fpBody.append(tEl);
      }
      if (fpMeta.description != null && fpMeta.description !== "") {
        const dEl = document.createElement("div");
        dEl.className = "attr-feature-desc";
        dEl.style.cssText = "font-size:12px;margin:2px 0 4px;color:#33424e;";
        dEl.append(sanitizeAttributionFragment(String(fpMeta.description)));
        fpBody.append(dEl);
      }
      // QGIS <mapTip>: HTML テンプレートの [% 式 %] を地物属性で評価して表示。
      // QGIS ではホバー吹き出しだが Canvas では属性ピック結果の表示面として出す
      const mapTipTpl = record.item?.fieldMeta?.mapTip || record.item?.qmlStyle?.fields?.mapTip;
      if (mapTipTpl) {
        const mEl = document.createElement("div");
        mEl.className = "attr-feature-maptip";
        mEl.style.cssText = "font-size:12px;margin:2px 0 4px;";
        try {
          mEl.append(sanitizeAttributionFragment(evalMapTipTemplate(mapTipTpl, fpProps)));
        } catch (_) { mEl.remove(); }
        if (mEl.childNodes.length) fpBody.append(mEl);
      }
      const clickFieldMeta = record.item?.fieldMeta || record.item?.qmlStyle?.fields || record.item?._qml?.fields || null;
      const table = buildAttrTable(attrEntriesFromProps(fpProps, clickFieldMeta, "wms"));
      fpBody.append(table);
      // 属性行クリックでその地物へ飛ぶ(属性テーブルの行クリックと同じ挙動)。
      // 位置が取れる entity 由来のレコードのみ対象
      const flyCartesian = record.entity ? getEntityPosition(record.entity) : null;
      const flyDeg = flyCartesian ? cartesianToDegrees(flyCartesian) : null;
      // QGIS ライブ連携: 最前面の地物を QGIS 側の選択へ逆通知(#62)
      if (index === 0) {
        try {
          let ids;
          try {
            const v = record.entity?.properties?.id?.getValue?.()
              ?? record.entity?.properties?.id;
            if (Number.isFinite(Number(v))) ids = [Number(v)];
          } catch (_) { /* id 無しは座標選択へ */ }
          liveNotifySelection({
            layer: record.item?.sourceTitle || record.item?.title || "",
            longitude: flyDeg?.lng, latitude: flyDeg?.lat,
            ...(ids ? { ids } : {}),
          });
        } catch (_) { /* 逆通知失敗は無視 */ }
      }
      if (flyDeg && Number.isFinite(flyDeg.lat) && Number.isFinite(flyDeg.lng)) {
        table.querySelectorAll("tr").forEach(tr => {
          tr.style.cursor = "pointer";
          tr.title = t("vattr.clickToMove");
          tr.addEventListener("click", () => { void flyToFeature(flyDeg.lat, flyDeg.lng); });
        });
      }
      const setOpen = open => {
        fpBody.hidden = !open;
        marker.textContent = open ? "▾" : "▸";
        header.setAttribute("aria-expanded", String(open));
      };
      header.addEventListener("click", () => {
        // 展開した地物のレイヤーを属性一覧ボタンの対象にする
        const open = fpBody.hidden;
        setOpen(open);
        if (open) setAttrLayerContext(attr, record.item);
      });
      setOpen(!multiple);
      block.append(header, fpBody);
      attr.append(block);
    });
    // 表示中 WMS レイヤーの GetFeatureInfo 結果を非同期で追記する
    void runWmsFeatureInfo(movement.position);
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  // ツールモード: 右クリック確定とラバーバンドプレビュー
  let toolRightClickAt = 0;
  clickHandler.setInputAction(movement => {
    if (geoTools && geoTools.handleRightClick(movement.position)) toolRightClickAt = performance.now();
  }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);
  clickHandler.setInputAction(movement => {
    if (geoTools) geoTools.handleMouseMove(movement.endPosition);
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

  // 計測・断面・見通し・グリッド・エクスポートのツール群。
  // 全てオンデマンド動作のため常時の描画コストは発生しない
  geoTools = initGeoTools({
    viewer,
    requestRender,
    sampleRouteTerrain,
    getOrderedLayerItems,
    getLayerGeoJson,
    isVectorLayerItem: item => item && (item.type === "geojson" || item.type === "layer" || item.type === "entities" || vectorDecoders.has(item.type)),
    isQueryLayerItem: item => isQueryDecoder(item && vectorDecoders.get(item.type), item),
    addDataLayer: registerDataLayer,
    fitBounds: box => {
      try {
        viewer.camera.flyTo({
          destination: Cesium.Rectangle.fromDegrees(box[0], box[1], box[2], box[3]),
          duration: 1.0,
        });
      } catch (e) { /* bounds invalid */ }
    },
  });

  let lastRightClick = 0;
  viewer.canvas.addEventListener("contextmenu", event => {
    event.preventDefault();
    if (performance.now() - toolRightClickAt < 500) {
      toolRightClickAt = 0;
      return;
    }
    if (!walkModeActive) return;
    const now = performance.now();
    if (now - lastRightClick < 400) {
      if (flyPath && flyPathCoords) toggleFlyPathDirection(-1);
      else autoMove = autoMove === -1 ? 0 : -1;
    }
    lastRightClick = now;
  });

  viewer.canvas.addEventListener("dblclick", event => {
    if (!walkModeActive) return;
    if (event.button === 0) {
      if (flyPath && flyPathCoords) toggleFlyPathDirection(1);
      else autoMove = autoMove === 1 ? 0 : 1;
    }
  });

  let middlePointerId = null;
  let lastMiddleRotateX = 0;
  const middleRotateSpeed = 0.005;
  viewer.canvas.addEventListener("pointerdown", event => {
    if (event.button !== 1 || walkModeActive) return;
    const pitchDeg = viewer.camera.pitch * 180 / Math.PI;
    if (pitchDeg > -85) return;
    middlePointerId = event.pointerId;
    lastMiddleRotateX = event.clientX;
    viewer.canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  }, { passive: false, capture: true });
  viewer.canvas.addEventListener("pointermove", event => {
    if (middlePointerId === null || event.pointerId !== middlePointerId) return;
    if ((event.buttons & 4) === 0) { middlePointerId = null; return; }
    const deltaX = event.clientX - lastMiddleRotateX;
    if (deltaX === 0) return;
    lastMiddleRotateX = event.clientX;
    const newHeading = viewer.camera.heading + deltaX * middleRotateSpeed;
    viewer.camera.setView({
      destination: viewer.camera.position,
      orientation: { heading: newHeading, pitch: -Math.PI / 2, roll: 0 },
    });
    event.preventDefault();
    event.stopPropagation();
  }, { passive: false, capture: true });
  viewer.canvas.addEventListener("pointerup", event => {
    if (middlePointerId === null || event.pointerId !== middlePointerId) return;
    middlePointerId = null;
    event.preventDefault();
    event.stopPropagation();
  }, { passive: false, capture: true });
  viewer.canvas.addEventListener("pointercancel", event => {
    if (middlePointerId === null || event.pointerId !== middlePointerId) return;
    middlePointerId = null;
  }, { passive: false, capture: true });

  const walkHelpToggle = document.querySelector("#walk-help-toggle");
  if (walkHelpToggle) {
    walkHelpToggle.addEventListener("click", () => {
      const minimized = walkHelp.classList.toggle("minimized");
      walkHelpToggle.textContent = minimized ? "+" : "−";
      walkHelpToggle.setAttribute("aria-label", minimized ? t("common.expand") : t("common.minimize"));
    });
  }

  document.querySelectorAll(".walk-help-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".walk-help-tab").forEach(t => t.classList.remove("active"));
      document.querySelectorAll(".walk-help-content").forEach(c => c.classList.remove("active"));
      tab.classList.add("active");
      document.querySelector(`.walk-help-content[data-tab="${tab.dataset.tab}"]`)?.classList.add("active");
      const nextDrawTab = tab.dataset.tab === "draw";
      if (drawModeActive && !nextDrawTab) stopDrawMode();
      drawTabActive = nextDrawTab;
      setMode(drawTabActive ? "orbit" : "walk");
      if (nextDrawTab) void ensureDrawnRouteFlyPath();
    });
  });
  setupVectorSearch();
  void initAiChat({ engine: "cesium" });
  setupGoogleMapsSettings();
}


// 管理 → Google: Maps API キーと Photorealistic 3D Tiles の設定。
// （AI チャットの設定は shared/ai-chat.js の setupAiSettings へ移動）
function setupGoogleMapsSettings() {
  const mapsKeyInput = document.querySelector("#google-maps-api-key");
  const mapsWsKeyInput = document.querySelector("#google-maps-ws-api-key");
  const mapsSaveButton = document.querySelector("#google-maps-settings-save");
  const mapsStatus = document.querySelector("#google-maps-settings-status");
  const tiles3dToggle = document.querySelector("#google-3dtiles-toggle");
  if (!mapsKeyInput || !mapsSaveButton) return;
  try {
    mapsKeyInput.value = localStorage.getItem("googleMapsApiKey") || "";
    if (mapsWsKeyInput) mapsWsKeyInput.value = localStorage.getItem("googleMapsWsApiKey") || "";
    if (tiles3dToggle) tiles3dToggle.checked = localStorage.getItem("googleMaps3dTiles") === "1";
  } catch (e) {}
  mapsSaveButton.addEventListener("click", () => {
    try {
      localStorage.setItem("googleMapsApiKey", mapsKeyInput.value.trim());
      if (mapsWsKeyInput) localStorage.setItem("googleMapsWsApiKey", mapsWsKeyInput.value.trim());
      updateSearchProvider();
      if (mapsStatus) mapsStatus.textContent = t("common.saved");
      if (layerState.has(GOOGLE_3DTILES_LAYER_ID)) {
        syncGoogle3dTilesLayer();
        renderLayerList();
        refreshLayers();
      }
    } catch (e) {
      if (mapsStatus) mapsStatus.textContent = t("common.saveError", { error: e.message });
    }
  });
  tiles3dToggle?.addEventListener("change", () => {
    console.log("[Google3dTiles] toggle changed:", tiles3dToggle.checked);
    try {
      // 入力欄に未保存のキーがあれば保存してから有効化する
      if (tiles3dToggle.checked) {
        const pending = mapsKeyInput.value.trim();
        if (pending && pending !== (localStorage.getItem("googleMapsApiKey") || "")) {
          localStorage.setItem("googleMapsApiKey", pending);
          console.log("[Google3dTiles] 入力欄のキーを自動保存しました");
        }
      }
      const key = localStorage.getItem("googleMapsApiKey") || "";
      if (tiles3dToggle.checked && !key) {
        tiles3dToggle.checked = false;
        if (mapsStatus) mapsStatus.textContent = t("google.needKey");
        console.warn("[Google3dTiles] Maps API キーが未保存のため無効化しました");
        return;
      }
      localStorage.setItem("googleMaps3dTiles", tiles3dToggle.checked ? "1" : "0");
      syncGoogle3dTilesLayer();
      renderLayerList();
      refreshLayers();
      const added = layerState.has(GOOGLE_3DTILES_LAYER_ID);
      console.log(`[Google3dTiles] レイヤ一覧に存在: ${added}`);
      if (mapsStatus) mapsStatus.textContent = added
        ? t("google.tilesAdded")
        : t("google.tilesRemoved");
    } catch (error) {
      console.error("[Google3dTiles] トグル処理でエラー:", error);
      if (mapsStatus) mapsStatus.textContent = t("common.error", { error: error instanceof Error ? error.message : error });
    }
  });
}

function setupVectorSearch() {
  const vectorLayer = document.querySelector("#vector-layer");
  const vectorAttr = document.querySelector("#vector-attr");
  const vectorValue = document.querySelector("#vector-value");
  const vectorFlyBtn = document.querySelector("#vector-fly-btn");
  const vectorRefreshBtn = document.querySelector("#vector-refresh-btn");
  const vectorSearchText = document.querySelector("#vector-search-text");
  const vectorTextSearchBtn = document.querySelector("#vector-text-search-btn");
  const vectorSearchResults = document.querySelector("#vector-search-results");

  // 帳票テンプレート出力(geo_report 相当 #72)。テンプレートJSONの
  // 保存/一覧は localStorage、地図画像は出力時のみキャプチャする
  try {
    window.reportTool = createReportTool({
      host: document.querySelector("#vector-search") || document.querySelector("#search-panel"),
      captureMap: async () => viewer.scene.canvas.toDataURL("image/png"),
      listLayers: () => getOrderedLayerItems()
        .filter(i => i.type === "geojson" || i.type === "layer" || vectorDecoders.has(i.type))
        .map(i => ({ id: i.id, title: i.title })),
      getFeatures: id => (getLayerGeoJson(id)?.features) || [],
    });
  } catch (e) { console.warn("report tool init failed:", e); }

  // 検索結果へのFLY時に、対象地物が属するレイヤーが非表示なら表示してから飛ぶ
  // (レイヤー一覧の📍フォーカスと同じ扱い。「全選択」検索は非表示レイヤーも対象のため必要)
  function showVectorFlyLayer(layerId) {
    const item = (layerId && layerId !== "__all__" && layerId !== "__visible__") ? layerState.get(layerId) : null;
    if (!item || item.visible) return;
    item.visible = true;
    if (item.exclusiveGroup) {
      getOrderedLayerItems().forEach(other => {
        if (other !== item && other.group === item.group && other.exclusiveGroup) other.visible = false;
      });
    }
    renderLayerList();
    void refreshLayers();
  }

  async function performVectorTextSearch() {
    try {
      if (!vectorSearchResults || !vectorSearchData) return;
      const q = vectorSearchText ? String(vectorSearchText.value).trim() : "";
      if (!q) { vectorSearchResults.innerHTML = ""; return; }
      const query = q.toLowerCase();
      const targetLayerId = (vectorLayer && vectorLayer.value) ? vectorLayer.value : "__all__";
      const targetAttr = (vectorAttr && vectorAttr.value) ? vectorAttr.value : "__all__";
      // 「全選択」は非表示・未ロードのレイヤーも含めた全レイヤーが対象。
      // 検索の実行時に未ロード分をまとめて読み込んでから索引・検索する
      if (targetLayerId === "__all__") await ensureAllVectorSourcesIndexed();
      const data = vectorSearchData;
      const res = [];
      // 「表示レイヤ」は表示中レイヤーだけを対象にレイヤー単位で検索する
      // (結果行にレイヤー名が出る)
      const layerIds = (targetLayerId === "__all__") ? ["__all__"]
        : (targetLayerId === "__visible__") ? getVisibleIndexedLayerIds()
        : [targetLayerId];
      for (const layerId of layerIds) {
        try {
          const source = (layerId === "__all__") ? data.all : (data.layers && data.layers[layerId]);
          if (!source) continue;
          const attrList = (targetAttr === "__all__") ? (source.attributes || []) : [targetAttr];
          for (const attr of attrList) {
            if (!attr || attr === "__all__") continue;
            const values = (source.valuesByAttr && Array.isArray(source.valuesByAttr[attr])) ? source.valuesByAttr[attr] : [];
            for (const val of values) {
              const haystack = (String(val) + " " + String(attr)).toLowerCase();
              if (haystack.includes(query)) {
                const pos = (source.featureByAttr && source.featureByAttr[attr] && source.featureByAttr[attr][val]) || null;
                // 「全選択」では索引の layerId から所属レイヤーを復元する(FLY時の表示切替・結果表示用)
                const resultLayerId = (layerId === "__all__") ? ((pos && pos.layerId) || "__all__") : layerId;
                const layerTitle = (layerId === "__all__")
                  ? ((data.layers && data.layers[resultLayerId] && data.layers[resultLayerId].title)
                    || (layerState.get(resultLayerId) && layerState.get(resultLayerId).title)
                    || t("common.all"))
                  : ((data.layers && data.layers[layerId] && data.layers[layerId].title) || layerId);
                res.push({ layerId: resultLayerId, layerTitle, attr, value: val, lat: pos ? pos.lat : null, lng: pos ? pos.lng : null });
              }
            }
          }
        } catch (e) {}
      }
      if (!res.length) {
        vectorSearchResults.innerHTML = '<li style="padding:4px;color:#71818d;">' + escapeHtml(t("vector.noMatch")) + '</li>';
        return;
      }
      vectorSearchResults.innerHTML = res.slice(0, 50).map((r, i) =>
        '<li class="vector-search-result" data-idx="' + i + '" style="padding:4px;border-bottom:1px solid #e4ecef;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' +
        escapeHtml(r.layerTitle) + ' / ' + escapeHtml(r.attr) + ' / ' + escapeHtml(r.value) +
        '</li>'
      ).join("");
      vectorSearchResults._resultData = res;
    } catch (e) { console.error("vector text search error", e); }
  }

  // ---- searchtab: 定型検索タブ(geo_search 相当 #68) ----
  // 半角カナ→全角・空白除去の所有者名系正規化(NFKC)。norm=kana 指定タブのみ適用
  const normKana = s => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  let activeSearchTab = -1;
  let searchTabState = { results: [], page: 0 };

  function renderSearchTabs() {
    const host = document.querySelector("#vector-search");
    if (!host) return;
    let bar = document.querySelector("#searchtab-bar");
    if (!searchTabs.length) { if (bar) bar.remove(); document.querySelector("#searchtab-panel")?.remove(); return; }
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "searchtab-bar";
      bar.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;";
      host.prepend(bar);
    }
    bar.innerHTML = searchTabs.map((tb, i) =>
      `<button type="button" class="searchtab-btn" data-idx="${i}" style="flex:0 0 auto;padding:3px 9px;border:1px solid ${i === activeSearchTab ? "#4a90a4" : "#cbd9de"};border-radius:12px;background:${i === activeSearchTab ? "#e7f3f0" : "#fff"};font-size:0.85em;cursor:pointer;">${escapeHtml(tb.title)}</button>`).join("");
    bar.querySelectorAll(".searchtab-btn").forEach(btn => {
      btn.addEventListener("click", () => activateSearchTab(Number(btn.dataset.idx)));
    });
  }

  async function activateSearchTab(idx) {
    activeSearchTab = idx;
    const tb = searchTabs[idx];
    renderSearchTabs();
    const host = document.querySelector("#vector-search");
    if (!host || !tb) return;
    let panel = document.querySelector("#searchtab-panel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "searchtab-panel";
      panel.style.cssText = "margin:4px 0 8px;padding:6px;border:1px solid #e4ecef;border-radius:6px;background:#fafcfd;";
      panel.innerHTML = [
        '<div style="display:flex;gap:6px;align-items:center;">',
        '<input id="searchtab-query" type="text" placeholder="検索文字" style="flex:1;min-width:0;border:1px solid #cbd9de;border-radius:4px;padding:5px 7px;font-size:0.9em;" />',
        '<button id="searchtab-run" type="button" style="flex:0 0 auto;">検索</button>',
        '</div>',
        '<label style="display:flex;align-items:center;gap:4px;margin-top:4px;font-size:0.8em;color:#52636d;">',
        '<input id="searchtab-additive" type="checkbox" ' + (tb.additive ? "checked" : "") + '> テーマ適用時に現在の表示を保持',
        '</label>',
        '<ul id="searchtab-results" style="list-style:none;padding:0;margin:6px 0 0;max-height:160px;overflow:auto;font-size:0.85em;"></ul>',
        '<div id="searchtab-pager" style="display:flex;gap:6px;align-items:center;font-size:0.8em;color:#52636d;margin-top:4px;"></div>'
      ].join("");
      host.appendChild(panel);
      panel.querySelector("#searchtab-run").addEventListener("click", () => runSearchTab());
      panel.querySelector("#searchtab-query").addEventListener("keydown", ev => { if (ev.key === "Enter") runSearchTab(); });
      panel.querySelector("#searchtab-results").addEventListener("click", ev => {
        const li = ev.target.closest("li[data-idx]");
        if (!li) return;
        const r = searchTabState.results[Number(li.dataset.idx)];
        if (!r) return;
        if (r.layerId) showVectorFlyLayer(r.layerId);
        if (r.lat != null && r.lng != null) void flyToFeature(r.lat, r.lng);
      });
      panel.querySelector("#searchtab-pager").addEventListener("click", ev => {
        const b = ev.target.closest("button[data-pg]");
        if (!b) return;
        searchTabState.page = Math.max(0, searchTabState.page + Number(b.dataset.pg));
        renderSearchTabResults();
      });
    }
    panel.querySelector("#searchtab-additive").checked = tb.additive;
    // selectTheme: 検索タブ指定のテーマを適用。additive=ON は現表示を保持してテーマレイヤを追加
    if (tb.theme) {
      const prevVisible = new Set(getOrderedLayerItems().filter(i => i.visible).map(i => i.id));
      try { window.kasugaiApi?.applyTheme?.(tb.theme); } catch (e) { console.warn("[searchtab] theme apply failed:", e); }
      if (panel.querySelector("#searchtab-additive").checked) {
        getOrderedLayerItems().forEach(i => { if (prevVisible.has(i.id)) i.visible = true; });
        renderLayerList();
        void refreshLayers();
      }
    }
    searchTabState = { results: [], page: 0 };
    renderSearchTabResults();
  }

  async function runSearchTab() {
    const tb = searchTabs[activeSearchTab];
    const panel = document.querySelector("#searchtab-panel");
    if (!tb || !panel || !vectorSearchData) return;
    const qraw = String(panel.querySelector("#searchtab-query").value || "").trim();
    if (!qraw) return;
    // 対象レイヤの索引を確保(未ロード分もまとめて読み込む既存経路)
    await ensureAllVectorSourcesIndexed();
    const norm = tb.norm === "kana" ? normKana : (x => String(x).toLowerCase());
    const q = norm(qraw);
    const data = vectorSearchData;
    // layers= はタイトル一致で id 解決(未指定は全索引レイヤ)
    const titleToId = {};
    for (const [id, info] of Object.entries(data.layers || {})) {
      titleToId[info.title] = id;
      const it = layerState.get(id);
      if (it?.title) titleToId[it.title] = id;
    }
    const layerIds = tb.layers.length ? tb.layers.map(n => titleToId[n]).filter(Boolean) : Object.keys(data.layers || {});
    const res = [];
    for (const layerId of layerIds) {
      const source = data.layers && data.layers[layerId];
      if (!source) continue;
      const attrs = tb.fields.length ? tb.fields : (source.attributes || []);
      for (const attr of attrs) {
        const values = (source.valuesByAttr && source.valuesByAttr[attr]) || [];
        for (const val of values) {
          if (!norm(val).includes(q)) continue;
          const pos = source.featureByAttr?.[attr]?.[val] || null;
          let view = "";
          if (tb.viewFields.length && pos) {
            try {
              const gj = getLayerGeoJson(pos.layerId || layerId);
              const f = (gj?.features || []).find(f2 => String(f2?.properties?.[attr]) === String(val));
              if (f) view = tb.viewFields.map(v2 => f.properties?.[v2]).filter(v2 => v2 != null).join(" / ");
            } catch (e) {}
          }
          res.push({ layerId: pos?.layerId || layerId, layerTitle: (data.layers[pos?.layerId || layerId]?.title) || layerId, attr, value: val, view, lat: pos?.lat ?? null, lng: pos?.lng ?? null });
        }
      }
    }
    searchTabState = { results: res, page: 0 };
    renderSearchTabResults();
  }

  function renderSearchTabResults() {
    const ul = document.querySelector("#searchtab-results");
    const pager = document.querySelector("#searchtab-pager");
    if (!ul || !pager) return;
    const tb = searchTabs[activeSearchTab];
    const ps = tb?.pageSize || 50;
    const res = searchTabState.results;
    const totalPages = Math.max(1, Math.ceil(res.length / ps));
    searchTabState.page = Math.min(searchTabState.page, totalPages - 1);
    const start = searchTabState.page * ps;
    const page = res.slice(start, start + ps);
    ul.innerHTML = res.length
      ? page.map((r, i) => `<li class="searchtab-result" data-idx="${start + i}" style="padding:4px;border-bottom:1px solid #e4ecef;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="クリックで移動">${escapeHtml(r.layerTitle)} / ${escapeHtml(r.attr)} / ${escapeHtml(r.value)}${r.view ? " — " + escapeHtml(r.view) : ""}</li>`).join("")
      : '<li style="padding:4px;color:#71818d;">該当する地物がありません</li>';
    pager.innerHTML = res.length > ps
      ? `<button type="button" data-pg="-1" ${searchTabState.page === 0 ? "disabled" : ""}>◀</button><span>${searchTabState.page + 1}/${totalPages} ページ（${res.length} 件）</span><button type="button" data-pg="1" ${searchTabState.page >= totalPages - 1 ? "disabled" : ""}>▶</button>`
      : (res.length ? `<span>${res.length} 件</span>` : "");
  }

  if (vectorSearchResults) {
    vectorSearchResults.addEventListener("click", (ev) => {
      try {
        const li = ev.target.closest && ev.target.closest("li[data-idx]");
        if (!li || !vectorSearchResults._resultData) return;
        const r = vectorSearchResults._resultData[Number(li.getAttribute("data-idx"))];
        if (!r) return;
        if (Number.isFinite(r.lat) && Number.isFinite(r.lng)) {
          showVectorFlyLayer(r.layerId);
          flyToFeature(r.lat, r.lng);
        }
      } catch (e) { console.error("vector result click error", e); }
    });
  }

  if (vectorTextSearchBtn) vectorTextSearchBtn.addEventListener("click", performVectorTextSearch);
  if (vectorSearchText) vectorSearchText.addEventListener("keydown", (ev) => { if (ev.key === "Enter") performVectorTextSearch(); });

  if (vectorLayer) {
    vectorLayer.addEventListener("change", () => {
      try {
        const source = getCurrentVectorSource();
        if (vectorAttr) {
          if (source && source.attributes && source.attributes.length) {
            vectorAttr.innerHTML = '<option value="__all__">' + escapeHtml(t("common.all")) + '</option>' + source.attributes.map(a => '<option value="' + escapeHtml(a) + '">' + escapeHtml(a) + '</option>').join("");
            vectorAttr.disabled = false;
          } else {
            vectorAttr.innerHTML = '<option value="__all__">' + escapeHtml(t("common.all")) + '</option>';
            vectorAttr.disabled = true;
          }
          vectorAttr.value = "__all__";
        }
        if (vectorValue) {
          vectorValue.innerHTML = '<option value="">' + escapeHtml(t("vector.valuePlaceholder")) + '</option>';
          vectorValue.disabled = true;
        }
        if (vectorFlyBtn) vectorFlyBtn.disabled = true;
        // 未ロードレイヤーが選択されたらオンデマンドで読み込み、索引して検索可能にする。
        // 属性値一覧ウィジェットと同じく「候補には出すが選択されるまで読まない」方式
        const selId = vectorLayer.value;
        const selItem = (selId && selId !== "__all__") ? layerState.get(selId) : null;
        const alreadyIndexed = !!(vectorSearchData && vectorSearchData.layers && vectorSearchData.layers[selId]);
        if (selItem && !alreadyIndexed && !vectorSearchLoadFailed.has(selId)) {
          const dec = vectorDecoders.get(selItem.type);
          const searchable = selItem.type === "geojson" || selItem.type === "layer" || selItem.type === "entities" || !!dec;
          if (searchable && !isQueryDecoder(dec, selItem)) {
            const statusEl = document.querySelector("#vector-search-status");
            if (statusEl) statusEl.textContent = t("common.loading");
            loadVectorSourceCached(selItem, dec).then(src => {
              if (src && Array.isArray(src.features)) vectorSearchLoadedSources.set(selId, src);
              buildVectorSearchIndex();
              updateVectorSearchUI();
              // テキスト検索欄に入力済みなら索引更新後に再検索する
              performVectorTextSearch();
            }).catch(e => {
              vectorSearchLoadFailed.add(selId);
              console.warn("[vector-search] layer load failed:", selId, e);
              if (statusEl) statusEl.textContent = t("vector.status.none");
            });
          }
        }
        if (vectorAttrWidget && vectorAttrWidget.classList.contains("visible")) {
          refreshVectorAttrWidgetRows();
        }
      } catch (e) { console.error("vector layer change error", e); }
    });
  }

  if (vectorAttr) {
    vectorAttr.addEventListener("change", () => {
      try {
        const source = getCurrentVectorSource();
        const attr = vectorAttr.value;
        if (vectorValue) {
          if (source && source.valuesByAttr && attr && attr !== "__all__" && Array.isArray(source.valuesByAttr[attr])) {
            vectorValue.innerHTML = '<option value="">' + escapeHtml(t("vector.valuePlaceholder")) + '</option>' + source.valuesByAttr[attr].map(v => '<option value="' + escapeHtml(v) + '">' + escapeHtml(v) + '</option>').join("");
            vectorValue.disabled = false;
          } else {
            vectorValue.innerHTML = '<option value="">' + escapeHtml(t("vector.valuePlaceholder")) + '</option>';
            vectorValue.disabled = true;
          }
          vectorValue.value = "";
          if (vectorFlyBtn) vectorFlyBtn.disabled = true;
        }
      } catch (e) { console.error("vector attr change error", e); }
    });
  }

  if (vectorValue) {
    vectorValue.addEventListener("change", () => {
      if (vectorFlyBtn) vectorFlyBtn.disabled = !vectorValue.value;
    });
  }

  if (vectorFlyBtn) {
    vectorFlyBtn.addEventListener("click", () => {
      try {
        if (!vectorLayer || !vectorAttr || !vectorValue || !vectorAttr.value || !vectorValue.value) return;
        const source = getCurrentVectorSource();
        const pos = (source && source.featureByAttr && source.featureByAttr[vectorAttr.value] && source.featureByAttr[vectorAttr.value][vectorValue.value]) || null;
        if (pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lng)) {
          const flyLayerId = pos.layerId || ((vectorLayer.value !== "__all__" && vectorLayer.value !== "__visible__") ? vectorLayer.value : null);
          showVectorFlyLayer(flyLayerId);
          flyToFeature(pos.lat, pos.lng);
        }
      } catch (e) { console.error("vector fly error", e); }
    });
  }

  if (vectorRefreshBtn) {
    vectorRefreshBtn.addEventListener("click", () => {
      try {
        const status = document.querySelector("#vector-search-status");
        if (status) status.textContent = t("common.loading");
        buildVectorSearchIndex();
        updateVectorSearchUI();
      } catch (e) { console.error("vector refresh error", e); }
    });
  }

  const vectorAttrListBtn = document.querySelector("#vector-attr-list-btn");
  const vectorAttrWidget = document.querySelector("#vector-attr-widget");
  const vectorAttrWidgetClose = document.querySelector(".vector-attr-widget-close");
  const vectorAttrWidgetResizer = document.querySelector(".vector-attr-widget-resizer");
  const vectorAttrWidgetSearch = document.querySelector("#vector-attr-widget-search");
  const vectorAttrWidgetLayerSelect = document.querySelector("#vector-attr-widget-layer");
  const vectorAttrWidgetHead = document.querySelector("#vector-attr-widget-head");
  const vectorAttrWidgetList = document.querySelector("#vector-attr-widget-list");
  const vectorAttrWidgetCount = document.querySelector("#vector-attr-widget-count");
  const vectorAttrWidgetTitle = document.querySelector(".vector-attr-widget-title");
  const vectorAttrColFilterField = document.querySelector("#vector-attr-widget-colfilter-field");
  const vectorAttrColFilterOp = document.querySelector("#vector-attr-widget-colfilter-op");
  const vectorAttrColFilterValue = document.querySelector("#vector-attr-widget-colfilter-value");
  const vectorAttrColFilterClear = document.querySelector("#vector-attr-widget-colfilter-clear");
  const vectorAttrMapFilterBtn = document.querySelector("#vector-attr-map-filter");
  const vectorAttrExportWkt = document.querySelector("#vector-attr-export-wkt");
  // 列フィルタで選択中の属性名。レイヤ切替で同名属性が残れば条件を維持し、
  // 消えた場合は自動解除する(インデックスは列構成で変わるため名前で保持)
  let vectorAttrColFilterAttr = "";
  let vectorAttrColFilterAttrSig = null;
  let vectorAttrWidgetRows = [];
  let vectorAttrWidgetAttributes = [];
  let vectorAttrWidgetSort = { column: -1, order: 1 };
  let vectorAttrWidgetLoading = false;
  let vectorAttrWidgetLoadError = false;
  // 非同期の行構築(クエリ/オンデマンド読み込み)が遅れて解決したときに
  // 新しい選択の結果を上書きしないための世代番号
  let vectorAttrWidgetRequestSeq = 0;
  // Σ 集計モード: 集計キー/数値列の選択状態
  const vectorAttrStatsBtn = document.querySelector("#vector-attr-widget-stats");
  const vectorAttrStatsGroup = document.querySelector("#vector-attr-widget-group");
  const vectorAttrStatsValue = document.querySelector("#vector-attr-widget-value");
  let vectorAttrStatsMode = false;
  function syncVectorAttrStatsControls() {
    if (vectorAttrStatsGroup) vectorAttrStatsGroup.hidden = !vectorAttrStatsMode;
    if (vectorAttrStatsValue) vectorAttrStatsValue.hidden = !vectorAttrStatsMode;
    if (vectorAttrStatsBtn) vectorAttrStatsBtn.classList.toggle("active", vectorAttrStatsMode);
    if (!vectorAttrStatsMode) return;
    if (vectorAttrStatsGroup) {
      const prev = vectorAttrStatsGroup.value;
      vectorAttrStatsGroup.innerHTML = vectorAttrWidgetAttributes.map(a => '<option value="' + escapeHtml(a) + '">' + escapeHtml(vectorAttrDisplayAttr(a)) + '</option>').join("");
      if (vectorAttrWidgetAttributes.includes(prev)) vectorAttrStatsGroup.value = prev;
    }
    if (vectorAttrStatsValue) {
      const prev = vectorAttrStatsValue.value;
      vectorAttrStatsValue.innerHTML = '<option value="">' + escapeHtml(t("vattr.statsCountOnly")) + '</option>'
        + vectorAttrWidgetAttributes.map(a => '<option value="' + escapeHtml(a) + '">' + escapeHtml(vectorAttrDisplayAttr(a)) + '</option>').join("");
      if (vectorAttrWidgetAttributes.includes(prev)) vectorAttrStatsValue.value = prev;
    }
  }

  // 列フィルタ(#110): 属性・条件・値で行を絞り込む。全文検索とは AND で併用
  function syncVectorAttrColFilterOptions() {
    if (!vectorAttrColFilterField) return;
    // 再構築前の選択状態を引き継ぐ(change 未発火のプログラム的選択も拾う)
    const cur = (vectorAttrColFilterField.value !== "" && vectorAttrColFilterField.selectedOptions[0]?.dataset.raw) || vectorAttrColFilterAttr;
    vectorAttrColFilterField.innerHTML = '<option value="">' + escapeHtml(t("vattr.colFilterNone")) + '</option>'
      + vectorAttrWidgetAttributes.map((a, i) => '<option value="' + i + '" data-raw="' + escapeHtml(a) + '">' + escapeHtml(vectorAttrDisplayAttr(a)) + '</option>').join("");
    const idx = cur ? vectorAttrWidgetAttributes.indexOf(cur) : -1;
    if (idx >= 0) {
      vectorAttrColFilterField.value = String(idx);
      vectorAttrColFilterAttr = cur;
    } else {
      vectorAttrColFilterField.value = "";
      // 行再構築中(loading)は列が一時的に空になるだけなので選択を保持し、
      // 列構成が確定した時点で対象属性が無い場合のみ解除する
      if (vectorAttrWidgetAttributes.length || !vectorAttrWidgetLoading) vectorAttrColFilterAttr = "";
    }
  }
  function vectorAttrRowPassesColFilter(row) {
    if (!vectorAttrColFilterField || vectorAttrColFilterField.value === "" || !vectorAttrColFilterValue || !vectorAttrColFilterValue.value.trim()) return true;
    return matchAttrCellFilter(row.values[Number(vectorAttrColFilterField.value)], vectorAttrColFilterOp ? vectorAttrColFilterOp.value : "contains", vectorAttrColFilterValue.value);
  }

  // 一覧の現在の絞り込み条件(列フィルタ AND 全文検索)を1行分に適用する共通述語
  function vectorAttrRowPassesViewFilter(row) {
    if (!vectorAttrRowPassesColFilter(row)) return false;
    const query = String(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "").toLowerCase().trim();
    return !query || row.values.some(val => String(val).toLowerCase().includes(query));
  }

  // 地図表示フィルタ: 一覧の絞り込み条件を地図上の entity.show にだけ適用する
  // 表示限定フィルタ。where= とは別物で .kasc・データを書き換えず、解除/再適用で
  // 即座に戻せる。ON の間は renderVectorAttrWidget 経由で条件変更のたびに再適用される
  let vectorAttrMapFilterOn = false;
  const vectorAttrMapFilteredEntities = new Map();

  function restoreVectorAttrMapFilter() {
    for (const [entity, prevShow] of vectorAttrMapFilteredEntities) {
      try { entity.show = prevShow; } catch (_) {}
    }
    vectorAttrMapFilteredEntities.clear();
  }

  function applyVectorAttrMapFilter() {
    restoreVectorAttrMapFilter();
    const layerId = vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : "";
    const layerItem = layerId && layerId !== "__all__" ? layerState.get(layerId) : null;
    const ds = layerItem && (((getVectorDataSourceById(layerId) || {}).ds) || layerItem.dataSource || null);
    if (!ds || !vectorAttrWidgetAttributes.length) return;
    const time = viewer.clock && viewer.clock.currentTime;
    for (const entity of ds.entities.values) {
      const props = (entity.properties && entity.properties.getValue) ? entity.properties.getValue(time) : (entity.properties || {});
      const values = vectorAttrWidgetAttributes.map(attr => {
        const raw = props ? props[attr] : undefined;
        return raw == null ? "" : (typeof raw === "object" ? JSON.stringify(raw) : String(raw));
      });
      if (!vectorAttrRowPassesViewFilter({ values })) {
        vectorAttrMapFilteredEntities.set(entity, entity.show);
        try { entity.show = false; } catch (_) {}
      }
    }
  }

  function setVectorAttrMapFilter(on) {
    vectorAttrMapFilterOn = !!on;
    if (vectorAttrMapFilterOn) applyVectorAttrMapFilter(); else restoreVectorAttrMapFilter();
    syncVectorAttrMapFilterButton();
  }

  function syncVectorAttrMapFilterButton() {
    if (!vectorAttrMapFilterBtn) return;
    const layerId = vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : "";
    const item = layerId && layerId !== "__all__" ? layerState.get(layerId) : null;
    vectorAttrMapFilterBtn.disabled = !item || !vectorAttrWidgetAttributes.length;
    vectorAttrMapFilterBtn.classList.toggle("active", vectorAttrMapFilterOn && !vectorAttrMapFilterBtn.disabled);
  }

  function getVectorDataSourceById(layerId) {
    if (layerId === "__all__") return null;
    return vectorDataSources.find(item => item.id === layerId) || null;
  }

  // 未ロードレイヤーの DataSource をオンデマンドで読み込む。
  // 同一レイヤーの重複読み込みをキャッシュで抑止し、失敗時は破棄してリトライ可能にする
  function loadAttrWidgetDataSource(layerItem, layerDecoder) {
    let promise = vectorAttrLoadCache.get(layerItem.id);
    if (!promise) {
      promise = (async () => {
        const src = await loadVectorSourceCached(layerItem, layerDecoder);
        // 未ロードレイヤーの一覧も where= 適用後と同じ行になるよう絞り込む
        const filtered = applyClientWhere(layerItem, src);
        return filtered ? Cesium.GeoJsonDataSource.load(filtered) : null;
      })();
      promise.catch(() => { if (vectorAttrLoadCache.get(layerItem.id) === promise) vectorAttrLoadCache.delete(layerItem.id); });
      vectorAttrLoadCache.set(layerItem.id, promise);
    }
    return promise;
  }

  // AI が追加するインライン GeoJSON は、地図描画用の Cesium 変換に失敗しても
  // 属性そのものを表示できるよう、元フィーチャから一覧を構築する。
  function buildVectorAttrWidgetRowsFromGeoJson(data) {
    const features = data && data.type === "FeatureCollection" && Array.isArray(data.features) ? data.features : null;
    if (!features) return false;
    const attributes = [...new Set(features.flatMap(feature =>
      feature && feature.properties && typeof feature.properties === "object" ? Object.keys(feature.properties) : []
    ))].sort((a, b) => a.localeCompare(b));
    if (!attributes.length) return false;
    vectorAttrWidgetAttributes = attributes;
    vectorAttrWidgetRows = features.filter(feature => feature && feature.type === "Feature").map(feature => {
      const props = feature.properties || {};
      const deg = geoJsonFeatureDegrees(feature);
      return {
        values: attributes.map(attr => {
          const raw = props[attr];
          return raw == null ? "" : (typeof raw === "object" ? JSON.stringify(raw) : String(raw));
        }),
        lat: deg && Number.isFinite(deg.lat) ? deg.lat : null,
        lng: deg && Number.isFinite(deg.lng) ? deg.lng : null,
        geometry: feature.geometry || null,
      };
    });
    return true;
  }

  // 属性テーブル(WFS 相当のデータ公開面)へ QML の field メタを反映する。
  // クリック識別(WMS 相当)とは別に HideFromWfs を適用し、QML の列非表示/列順も
  // 位置揃えのまま rows.values へ反映する。別名は内部キー参照を壊さないよう
  // vectorAttrDisplayAttr による表示時変換だけで扱う
  function applyVectorAttrFieldMeta(attributes, rows, layerItem) {
    const meta = layerItem?.fieldMeta || layerItem?.qmlStyle?.fields || layerItem?._qml?.fields || null;
    if (!meta || !Array.isArray(attributes)) return { attributes, rows };
    const orderIndex = new Map((meta.order || []).map((name, index) => [name, index]));
    const kept = attributes.map((name, index) => ({ name, index }))
      .filter(({ name }) => !meta.hidden?.has(name) && !meta.excludeWfs?.has(name));
    if (meta.order?.length) {
      kept.sort((a, b) => (orderIndex.get(a.name) ?? meta.order.length) - (orderIndex.get(b.name) ?? meta.order.length));
    }
    if (kept.length === attributes.length && kept.every((entry, index) => entry.index === index)) return { attributes, rows };
    const nextRows = (rows || []).map(row => ({
      ...row,
      values: kept.map(({ index }) => row.values?.[index] ?? ""),
    }));
    return { attributes: kept.map(({ name }) => name), rows: nextRows };
  }

  function vectorAttrWidgetCurrentItem() {
    const layerId = (vectorAttrWidgetLayerSelect && vectorAttrWidgetLayerSelect.value) || (vectorLayer && vectorLayer.value) || "";
    return layerState.get(layerId) || null;
  }

  // 属性テーブル上の表示名。内部キー・ソート・フィルタ・集計・エクスポートは
  // 生のフィールド名のまま扱い、QML <aliases> は QGIS 属性テーブルと同じく
  // ヘッダ/列選択肢の表示へだけ適用する
  function vectorAttrDisplayAttr(attr, layerItem = vectorAttrWidgetCurrentItem()) {
    const meta = layerItem?.fieldMeta || layerItem?.qmlStyle?.fields || layerItem?._qml?.fields || null;
    return meta?.alias?.[attr] || attr;
  }

  async function buildVectorAttrWidgetRows() {
    const requestSeq = ++vectorAttrWidgetRequestSeq;
    const isCurrent = () => requestSeq === vectorAttrWidgetRequestSeq;
    vectorAttrWidgetRows = [];
    vectorAttrWidgetAttributes = [];
    vectorAttrWidgetSort = { column: -1, order: 1 };
    vectorAttrWidgetLoading = false;
    vectorAttrWidgetLoadError = false;
    // SQL ダイアログの「一覧を絞る」で置き換えた行は再構築で解除される
    vectorAttrSqlView = null;
    // ウィジェット側の選択を優先(クエリ系レイヤーは検索パネルの #vector-layer に存在しないため)
    const layerId = (vectorAttrWidgetLayerSelect && vectorAttrWidgetLayerSelect.value) || (vectorLayer && vectorLayer.value) || "__all__";
    // クエリ系レイヤー(duckdb:/sql:)は読み込み済み entity ではなく DuckDB に直接クエリして全件対象で一覧を作る
    const layerItem = layerState.get(layerId);
    const layerDecoder = layerItem && vectorDecoders.get(layerItem.type);
    if (isQueryDecoder(layerDecoder, layerItem)) {
      // クエリ系レイヤーはエンジンへの直接クエリで全件対象の一覧を作る。
      // GPKG は sql.js(Worker)、それ以外は DuckDB-WASM。DuckDB-WASM の
      // 初回初期化は数十秒かかることがあるため読み込み中表示にする
      vectorAttrWidgetLoading = true;
      renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "");
      try {
        const searchText = vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "";
        const result = isGpkgBackedItem(layerItem)
          ? await queryGpkgAttributeRows(layerItem, searchText)
          : layerItem.type === "ogrsql"
            ? await queryOgrSqlAttributeRows(layerItem, searchText)
            : layerItem.type === "flatgeobuf" || layerItem.type === "fgb"
              ? await queryFgbAttributeRows(layerItem, searchText)
              : await queryDuckDbAttributeRows(layerItem, searchText);
        if (!isCurrent()) return;
        const shaped = applyVectorAttrFieldMeta(result.attributes, result.rows, layerItem);
        vectorAttrWidgetAttributes = shaped.attributes;
        vectorAttrWidgetRows = shaped.rows;
      } catch (e) {
        if (!isCurrent()) return;
        vectorAttrWidgetLoadError = true;
        console.warn(`${layerItem.type.toUpperCase()} 属性一覧の取得に失敗しました:`, e);
      } finally {
        if (isCurrent()) vectorAttrWidgetLoading = false;
      }
      return;
    }
    let ds = (getVectorDataSourceById(layerId) || {}).ds || (layerItem && layerItem.dataSource) || null;
    // 未ロードのレイヤー(非表示・ロード待ち)は、選択された時点で実データから直接行を構築する。
    // 使わないデータを起動時に完全読み込みする必要はない
    if (!ds && layerItem && (layerItem.type === "geojson" || layerItem.type === "layer" || layerDecoder)) {
      vectorAttrWidgetLoading = true;
      renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "");
      try {
        ds = await loadAttrWidgetDataSource(layerItem, layerDecoder);
      } catch (e) {
        if (isCurrent()) {
          if (layerItem.data && buildVectorAttrWidgetRowsFromGeoJson(layerItem.data)) {
            console.warn("属性一覧をGeoJSONの元データから表示します:", layerItem.title, e);
          } else {
            vectorAttrWidgetLoadError = true;
            console.warn("属性一覧の読み込みに失敗しました:", layerItem.url || "", e);
          }
        }
      } finally {
        if (isCurrent()) vectorAttrWidgetLoading = false;
      }
    }
    if (!isCurrent() || !ds) return;
    const time = viewer.clock && viewer.clock.currentTime;
    // 属性列は検索索引があればそこから、未索引(オンデマンド読み込み)は entity から収集する
    const source = (vectorSearchData && vectorSearchData.layers && vectorSearchData.layers[layerId]) || null;
    if (source && source.attributes && source.attributes.length) {
      vectorAttrWidgetAttributes = source.attributes.slice();
    } else {
      const attrSet = new Set();
      for (const entity of ds.entities.values) {
        const props = (entity.properties && entity.properties.getValue) ? entity.properties.getValue(time) : (entity.properties || {});
        if (!props) continue;
        for (const key of Object.keys(props)) {
          const raw = props[key];
          if (raw == null || raw === "") continue;
          attrSet.add(key);
        }
      }
      vectorAttrWidgetAttributes = [...attrSet].sort((a, b) => a.localeCompare(b));
    }
    if (!vectorAttrWidgetAttributes.length) return;
    // GeoJsonDataSource は MultiPolygon 等をパート毎の別 entity に分割する。
    // 同一フィーチャ由来の entity は properties が一致するので、地物単位で1行にまとめる。
    // 行が参照する entity は WKT 出力・地図絞り込みで使うためすべて保持する
    const rowMap = new Map();
    for (const entity of ds.entities.values) {
      const props = (entity.properties && entity.properties.getValue) ? entity.properties.getValue(time) : (entity.properties || {});
      const row = [];
      for (const attr of vectorAttrWidgetAttributes) {
        const raw = props ? props[attr] : undefined;
        const val = (raw == null) ? "" : (typeof raw === "object" ? JSON.stringify(raw) : String(raw));
        row.push(val);
      }
      const rowKey = JSON.stringify(row);
      let rec = rowMap.get(rowKey);
      if (!rec) {
        rec = { values: row, lat: null, lng: null, entities: [] };
        rowMap.set(rowKey, rec);
        vectorAttrWidgetRows.push(rec);
      }
      rec.entities.push(entity);
      if (rec.lat == null || rec.lng == null) {
        const cartesian = getEntityPosition(entity);
        const deg = cartesian ? cartesianToDegrees(cartesian) : null;
        if (deg && Number.isFinite(deg.lat) && Number.isFinite(deg.lng)) { rec.lat = deg.lat; rec.lng = deg.lng; }
      }
    }
    const shaped = applyVectorAttrFieldMeta(vectorAttrWidgetAttributes, vectorAttrWidgetRows, layerItem);
    vectorAttrWidgetAttributes = shaped.attributes;
    vectorAttrWidgetRows = shaped.rows;
  }

  function renderVectorAttrWidget(filter = "") {
    try {
      if (!vectorAttrWidgetList || !vectorAttrWidgetCount || !vectorAttrWidgetTitle) return;
      const query = String(filter).toLowerCase().trim();
      // 列構成が変わった時だけ列フィルタの選択肢を再構築する
      // (毎回再構築すると描画と選択変更の競合で選択が失われ得る)
      const attrSig = vectorAttrWidgetAttributes.join("");
      if (attrSig !== vectorAttrColFilterAttrSig) { vectorAttrColFilterAttrSig = attrSig; syncVectorAttrColFilterOptions(); }
      // 列フィルタ適用後に全文検索を AND でかける
      let matched = vectorAttrWidgetRows.filter(vectorAttrRowPassesColFilter);
      if (query) matched = matched.filter(row => row.values.some(val => String(val).toLowerCase().includes(query)));
      if (vectorAttrWidgetSort.column >= 0 && vectorAttrWidgetSort.column < vectorAttrWidgetAttributes.length) {
        const col = vectorAttrWidgetSort.column;
        const order = vectorAttrWidgetSort.order;
        matched.sort((a, b) => {
          const left = a.values[col] || "";
          const right = b.values[col] || "";
          const cmp = String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });
          return cmp * order;
        });
      }
      const displayRows = matched.slice(0, 1000);
      const widgetLayerId = (vectorAttrWidgetLayerSelect && vectorAttrWidgetLayerSelect.value) || (vectorLayer ? vectorLayer.value : "__all__");
      const layerTitle = (widgetLayerId !== "__all__" && ((vectorSearchData && vectorSearchData.layers && vectorSearchData.layers[widgetLayerId] && vectorSearchData.layers[widgetLayerId].title) || (layerState.get(widgetLayerId) && layerState.get(widgetLayerId).title))) || t("common.all");
      vectorAttrWidgetTitle.textContent = t("vattr.title") + (layerTitle ? " — " + layerTitle : "");
      syncVectorAttrSqlButton();
      syncVectorAttrMapFilterButton();
      // 地図表示フィルタが ON の間は、検索・列フィルタの変更をそのつど地図へ再適用する
      if (vectorAttrMapFilterOn) applyVectorAttrMapFilter();
      if (!vectorAttrWidgetAttributes.length) {
        if (vectorAttrWidgetHead) vectorAttrWidgetHead.innerHTML = "";
        const msgKey = vectorAttrWidgetLoading ? "common.loading" : vectorAttrWidgetLoadError ? "vattr.loadFailed" : "vattr.selectLayer";
        vectorAttrWidgetList.innerHTML = '<tr><td style="padding:12px 14px;color:#71818d;">' + escapeHtml(t(msgKey)) + '</td></tr>';
        vectorAttrWidgetCount.textContent = t("vattr.count", { matched: 0, attrs: 0 });
        return;
      }
      // Σ 集計モード: 集計キーで GROUP BY した行に差し替える(通常表は作らない)
      if (vectorAttrStatsMode) {
        const groupField = vectorAttrStatsGroup?.value || "";
        const valueField = vectorAttrStatsValue?.value || "";
        const features = vectorAttrWidgetRows.map(row => ({
          properties: Object.fromEntries(vectorAttrWidgetAttributes.map((a, i) => [a, row.values[i]])),
        }));
        const stats = groupField ? computeGroupStats(features, groupField, valueField) : [];
        const cols = [groupField ? vectorAttrDisplayAttr(groupField) : "?", t("vattr.statsCount"), ...(valueField ? ["sum", "avg", "min", "max"] : [])];
        if (vectorAttrWidgetHead) {
          vectorAttrWidgetHead.innerHTML = '<tr>' + cols.map(c => '<th>' + escapeHtml(c) + '</th>').join("") + '</tr>';
        }
        const fmt = v => v == null ? "" : (Math.abs(v) >= 1000 ? v.toFixed(1) : String(Math.round(v * 1000) / 1000));
        vectorAttrWidgetList.innerHTML = stats.length
          ? stats.map(g => '<tr>' + [g.key, g.count, ...(valueField ? [fmt(g.sum), fmt(g.avg), fmt(g.min), fmt(g.max)] : [])]
              .map(v => '<td class="vector-attr-widget-cell">' + escapeHtml(String(v)) + '</td>').join("") + '</tr>').join("")
          : '<tr><td style="padding:12px 14px;color:#71818d;">' + escapeHtml(t("vattr.noFeatures")) + '</td></tr>';
        vectorAttrWidgetCount.textContent = `${stats.length} ${t("vattr.statsGroups")} / ${vectorAttrWidgetRows.length} ${t("vattr.statsRows")}`;
        return;
      }
      if (vectorAttrWidgetHead) {
        vectorAttrWidgetHead.innerHTML = '<tr>' + vectorAttrWidgetAttributes.map((attr, idx) => {
          const active = vectorAttrWidgetSort.column === idx;
          const marker = active ? (vectorAttrWidgetSort.order > 0 ? ' ▲' : ' ▼') : '';
          return '<th data-idx="' + idx + '" title="' + escapeHtml(t("vattr.sort")) + '"' + (active ? ' class="sorted"' : '') + '>' + escapeHtml(vectorAttrDisplayAttr(attr)) + '<span class="sort-marker">' + marker + '</span></th>';
        }).join("") + '</tr>';
      }
      if (!displayRows.length) {
        vectorAttrWidgetList.innerHTML = '<tr><td colspan="' + vectorAttrWidgetAttributes.length + '" style="padding:12px 14px;color:#71818d;">' + escapeHtml(t("vattr.noFeatures")) + '</td></tr>';
        vectorAttrWidgetCount.textContent = t("vattr.count", { matched: matched.length, attrs: vectorAttrWidgetAttributes.length });
        return;
      }
      vectorAttrWidgetList.innerHTML = displayRows.map(row => {
        const flyable = Number.isFinite(row.lat) && Number.isFinite(row.lng);
        const dataAttrs = flyable ? 'data-lat="' + row.lat + '" data-lng="' + row.lng + '"' : '';
        const style = flyable ? 'style="cursor:pointer;"' : '';
        return '<tr class="vector-attr-widget-row" ' + dataAttrs + ' ' + style + ' title="' + (flyable ? escapeHtml(t("vattr.clickToMove")) : '') + '">' +
          row.values.map(val => '<td class="vector-attr-widget-cell" title="' + escapeHtml(val) + '">' + escapeHtml(val) + '</td>').join("") +
          '</tr>';
      }).join("");
      const suffix = (matched.length > displayRows.length) ? t("vattr.limitSuffix", { count: displayRows.length }) : "";
      vectorAttrWidgetCount.textContent = t("vattr.count", { matched: matched.length, attrs: vectorAttrWidgetAttributes.length }) + suffix;
    } catch (e) { console.error("vector attr widget render error", e); }
  }

  function updateVectorAttrWidgetLayerOptions(layerId) {
    if (!vectorAttrWidgetLayerSelect) return;
    // 選択肢は検索索引ではなくレイヤー一覧から即時構築する。
    // 未ロードのレイヤーも選択肢に出し、行はロード完了後(クエリ系は選択時の
    // DuckDB 直接クエリ)に利用可能になる
    const opts = getOrderedLayerItems()
      .filter(item => item.type === "geojson" || item.type === "layer" || item.type === "entities" || vectorDecoders.has(item.type));
    let html = '<option value="">' + escapeHtml(t("vattr.layerTitle")) + '</option>';
    for (const o of opts) {
      html += '<option value="' + escapeHtml(o.id) + '">' + escapeHtml(o.title || o.id) + '</option>';
    }
    vectorAttrWidgetLayerSelect.innerHTML = html;
    const hasLayer = layerId && layerId !== "__all__" && opts.some(o => o.id === layerId);
    vectorAttrWidgetLayerSelect.value = hasLayer ? layerId : "";
  }

  // 開いているウィジェットの行を再構築する。クエリ系レイヤーは再クエリが重いため
  // withQueryRows 指定時(フィルター変更等)だけ再取得し、それ以外は既取得行を保持する
  function refreshVectorAttrWidgetRows(withQueryRows = false) {
    if (!vectorAttrWidget || !vectorAttrWidget.classList.contains("visible")) return;
    const layerId = vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : "";
    const item = layerState.get(layerId);
    const dec = item && vectorDecoders.get(item.type);
    if (isQueryDecoder(dec, item) && !withQueryRows) return;
    void buildVectorAttrWidgetRows().then(() => renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : ""));
  }

  // 検索索引の更新(updateVectorSearchUI)やレイヤー一覧の変更に合わせて、開いて
  // いるウィジェットの選択肢・行を追従させる。選択肢自体はレイヤー一覧由来で
  // ロード非依存だが、行は索引・オンデマンド読み込みの完了に合わせて再構築する
  uiHooks.refreshVectorAttrWidget = (withQueryRows = false) => {
    updateVectorAttrWidgetLayerOptions(vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : null);
    refreshVectorAttrWidgetRows(withQueryRows);
  };

  async function openVectorAttrWidget(layerId = null) {
    if (!vectorAttrWidget) return;
    if (vectorLayer) {
      if (layerId && layerId !== "__all__" && [...vectorLayer.options].some(option => option.value === layerId)) {
        vectorLayer.value = layerId;
      } else if (!layerId || layerId === "__all__") {
        vectorLayer.value = "__all__";
      }
    }
    updateVectorAttrWidgetLayerOptions(layerId || (vectorLayer ? vectorLayer.value : null));
    await buildVectorAttrWidgetRows();
    renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "");
    vectorAttrWidget.classList.add("visible");
    if (vectorAttrWidgetSearch) vectorAttrWidgetSearch.focus();
  }

  function closeVectorAttrWidget() {
    if (vectorAttrWidget) vectorAttrWidget.classList.remove("visible");
  }

  // 表示中の行セット（検索フィルタ＋ソート適用後・全件。表示上限の1000件では切らない）を返す。
  // renderVectorAttrWidget の絞り込み・並び替えと同じルール
  function getAttrWidgetMatchedRows() {
    const query = String(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "").toLowerCase().trim();
    let matched = vectorAttrWidgetRows.filter(vectorAttrRowPassesColFilter);
    if (query) matched = matched.filter(row => row.values.some(val => String(val).toLowerCase().includes(query)));
    if (vectorAttrWidgetSort.column >= 0 && vectorAttrWidgetSort.column < vectorAttrWidgetAttributes.length) {
      const col = vectorAttrWidgetSort.column;
      const order = vectorAttrWidgetSort.order;
      matched.sort((a, b) => {
        const cmp = String(a.values[col] || "").localeCompare(String(b.values[col] || ""), undefined, { numeric: true, sensitivity: "base" });
        return cmp * order;
      });
    }
    return matched;
  }

  // 行のジオメトリを WKT 文字列にする(QGIS の CSV エクスポート GEOMETRY=AS_WKT 相当)。
  // 行の出自によって保持形が違う: entity 参照 / geometry オブジェクト / wkt 文字列
  function attrRowWkt(row) {
    if (row.wkt != null) return row.wkt;
    let geom = row.geometry || null;
    if (!geom && row.entities) {
      geom = mergeGeoJsonGeometries(row.entities.map(entity => entityToGeoJsonGeometry(entity)));
    }
    return geom ? geometryToWKT(geom) : "";
  }

  // WKT 出力チェックが ON のとき、ジオメトリ参照を持たないクエリ系レイヤーの行へ
  // 出力直前にだけジオメトリを補完する(行構築時の常時デコード/ST_AsText は重い)。
  // 再クエリはウィジェット行と同じ条件のため同じ順序で返る前提で位置結合する
  async function ensureAttrRowsWkt() {
    if (!vectorAttrWidgetRows.length) return;
    if (vectorAttrWidgetRows.some(r => r.wkt != null || r.geometry || r.entities)) return;
    const layerId = vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : "";
    const layerItem = layerId && layerId !== "__all__" ? layerState.get(layerId) : null;
    const layerDecoder = layerItem && vectorDecoders.get(layerItem.type);
    if (!isQueryDecoder(layerDecoder, layerItem)) return;
    const searchText = vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "";
    try {
      const res = isGpkgBackedItem(layerItem)
        ? await queryGpkgAttributeRows(layerItem, searchText, true)
        : layerItem.type === "ogrsql"
          ? await queryOgrSqlAttributeRows(layerItem, searchText)
          : layerItem.type === "flatgeobuf" || layerItem.type === "fgb"
            ? await queryFgbAttributeRows(layerItem, searchText)
            : await queryDuckDbAttributeRows(layerItem, searchText, true);
      const src = res && res.rows;
      if (!src || src.length !== vectorAttrWidgetRows.length) {
        console.warn("属性一覧の WKT 行数が一致しないためジオメトリ列を省略します:", layerItem.title, src && src.length, vectorAttrWidgetRows.length);
        return;
      }
      for (let i = 0; i < src.length; i++) {
        if (src[i].wkt != null) vectorAttrWidgetRows[i].wkt = src[i].wkt;
        if (src[i].geometry) vectorAttrWidgetRows[i].geometry = src[i].geometry;
      }
    } catch (e) {
      console.warn("属性一覧のジオメトリ取得に失敗しました:", layerItem && layerItem.title, e);
    }
  }

  // エクスポート対象の表を現在の表示モードで返す。通常=検索・列フィルタ・ソート
  // 適用後の全行＋代表点 lon/lat、Σ 集計=表示中の GROUP BY 表。値は生値のまま
  async function attrWidgetExportData() {
    const layerId = vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : "";
    const item = layerState.get(layerId);
    const base = String((item && item.title) || "attributes").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
    if (vectorAttrStatsMode) {
      const groupField = vectorAttrStatsGroup ? vectorAttrStatsGroup.value : "";
      const valueField = vectorAttrStatsValue ? vectorAttrStatsValue.value : "";
      const features = vectorAttrWidgetRows.map(row => ({
        properties: Object.fromEntries(vectorAttrWidgetAttributes.map((a, i) => [a, row.values[i]])),
      }));
      const stats = groupField ? computeGroupStats(features, groupField, valueField) : [];
      if (!stats.length) return null;
      const header = [groupField, t("vattr.statsCount"), ...(valueField ? ["sum", "avg", "min", "max"] : [])];
      const rows = stats.map(g => [g.key, g.count, ...(valueField ? [g.sum, g.avg, g.min, g.max].map(v => v == null ? "" : v) : [])]);
      return { header, rows, base, suffix: "_stats" };
    }
    const matched = getAttrWidgetMatchedRows();
    if (!vectorAttrWidgetAttributes.length || !matched.length) return null;
    // WKT チェック ON 時のみ、ジオメトリが取れる行に QGIS 互換の先頭 WKT 列を付ける。
    // 位置が取れる行は代表点の lon/lat 列を末尾に付ける（行クリック移動と同じ座標）
    const wantWkt = !!(vectorAttrExportWkt && vectorAttrExportWkt.checked);
    if (wantWkt) await ensureAttrRowsWkt();
    const wkts = wantWkt ? matched.map(attrRowWkt) : [];
    const hasWkt = wkts.some(Boolean);
    const header = [...(hasWkt ? ["WKT"] : []), ...vectorAttrWidgetAttributes, "lon", "lat"];
    const rows = matched.map((row, i) => [...(hasWkt ? [wkts[i]] : []), ...row.values, Number.isFinite(row.lng) ? row.lng : "", Number.isFinite(row.lat) ? row.lat : ""]);
    return { header, rows, base, suffix: "" };
  }

  // 属性一覧のエクスポート（CSV/TSV・UTF-8 BOM 付きで Excel 文字化け対策）
  async function exportAttrWidgetTable(delim) {
    const table = await attrWidgetExportData();
    if (!table) return;
    const esc = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const ext = delim === "\t" ? "tsv" : "csv";
    const lines = [table.header.map(esc).join(delim), ...table.rows.map(r => r.map(esc).join(delim))];
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: `text/${ext};charset=utf-8` });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${table.base}${table.suffix}.${ext}`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // 表示中の行を xlsx で出力（SheetJS は初回のみ CDN 遅延ロード）
  async function exportAttrWidgetXlsx() {
    const table = await attrWidgetExportData();
    if (!table) return;
    const prevText = vectorAttrWidgetCount ? vectorAttrWidgetCount.textContent : "";
    try {
      if (vectorAttrWidgetCount) vectorAttrWidgetCount.textContent = "xlsx 生成中…";
      const { data, skipped } = await rowsToXlsx([{ name: table.base || "attributes", rows: [table.header, ...table.rows] }]);
      const blob = new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${table.base}${table.suffix}.xlsx`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      if (skipped) alert(`${skipped} 行は上限超過のため出力されませんでした`);
    } catch (e) {
      alert("xlsx の生成に失敗しました: " + (e?.message || e));
    } finally {
      if (vectorAttrWidgetCount) vectorAttrWidgetCount.textContent = prevText;
    }
  }

  vectorAttrMapFilterBtn?.addEventListener("click", () => setVectorAttrMapFilter(!vectorAttrMapFilterOn));
  document.querySelector("#vector-attr-export-csv")?.addEventListener("click", () => exportAttrWidgetTable(","));
  document.querySelector("#vector-attr-export-tsv")?.addEventListener("click", () => exportAttrWidgetTable("\t"));
  document.querySelector("#vector-attr-export-xlsx")?.addEventListener("click", exportAttrWidgetXlsx);
  vectorAttrStatsBtn?.addEventListener("click", () => {
    vectorAttrStatsMode = !vectorAttrStatsMode;
    syncVectorAttrStatsControls();
    renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "");
  });
  vectorAttrStatsGroup?.addEventListener("change", () => renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : ""));
  vectorAttrStatsValue?.addEventListener("change", () => renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : ""));

  // ---- SQL ダイアログ: 属性一覧の高度なフィルター ----
  // QGIS 属性テーブルの「条件式でフィルタ」相当。WHERE 式(OGR SQL)または
  // SELECT 文を受け付け、3経路で適用する:
  //   一覧を絞る     … この一覧の行だけを絞る(表示のみ・地図は変えない)
  //   レイヤフィルタ … where= / クエリ書換え(描画も絞る・QGIS writeback 対象)
  //   新規レイヤ     … ogrsql: レイヤーとして追加
  const sqlDialog = document.querySelector("#sql-dialog");
  const sqlDialogLayer = document.querySelector("#sql-dialog-layer");
  const sqlDialogInput = document.querySelector("#sql-dialog-input");
  const sqlDialogStatus = document.querySelector("#sql-dialog-status");
  const sqlDialogTestBtn = document.querySelector("#sql-dialog-test");
  const sqlDialogClearBtn = document.querySelector("#sql-dialog-clear");
  const sqlDialogViewBtn = document.querySelector("#sql-dialog-view");
  const sqlDialogLayerFilterBtn = document.querySelector("#sql-dialog-layerfilter");
  const sqlDialogAddLayerBtn = document.querySelector("#sql-dialog-addlayer");
  const vectorAttrSqlBtn = document.querySelector("#vector-attr-sql");
  // 「一覧を絞る」の適用状態。{layerId} — 別レイヤー選択・行再構築で解除
  let vectorAttrSqlView = null;
  const isSqlDialogVectorItem = item => item && (item.type === "geojson" || item.type === "layer" || vectorDecoders.has(item.type));
  const isSqlDialogQueryEditor = item => item && (item.type === "sql" || item.type === "ogrsql");
  const sqlDialogItem = () => layerState.get(sqlDialogLayer ? sqlDialogLayer.value : "");
  function sqlDialogParsed() {
    const text = sqlDialogInput ? sqlDialogInput.value.trim().replace(/;+\s*$/, "") : "";
    if (!text) return { mode: "empty" };
    return /^\(?\s*select\b/i.test(text) ? { mode: "select", query: text } : { mode: "where", where: text };
  }
  function setSqlDialogStatus(text, isError = false) {
    if (!sqlDialogStatus) return;
    sqlDialogStatus.textContent = text || "";
    sqlDialogStatus.classList.toggle("error", !!isError);
  }
  function syncSqlDialogButtons() {
    const item = sqlDialogItem();
    const parsed = sqlDialogParsed();
    if (sqlDialogLayerFilterBtn) {
      // sql:/ogrsql: は SELECT 文のみ可(クエリ全文の置き換え)。それ以外は
      // WHERE 式を where= へ書く(空=フィルタ解除可)。SELECT 文は where= にできない
      sqlDialogLayerFilterBtn.disabled = !item
        || (isSqlDialogQueryEditor(item) ? parsed.mode !== "select" : parsed.mode === "select");
    }
    if (sqlDialogViewBtn) sqlDialogViewBtn.disabled = parsed.mode === "empty";
    if (sqlDialogAddLayerBtn) sqlDialogAddLayerBtn.disabled = parsed.mode === "empty";
    if (sqlDialogClearBtn) sqlDialogClearBtn.disabled = !vectorAttrSqlView;
  }
  function syncVectorAttrSqlButton() {
    if (vectorAttrSqlBtn) {
      vectorAttrSqlBtn.classList.toggle("active", !!(vectorAttrSqlView
        && vectorAttrSqlView.layerId === (vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : "")));
    }
  }
  function prefillSqlDialogInput() {
    const item = sqlDialogItem();
    const isSqlLayer = isSqlDialogQueryEditor(item);
    if (sqlDialogInput) {
      sqlDialogInput.value = isSqlLayer ? (item.query || "") : (item.where || "");
      sqlDialogInput.placeholder = t(isSqlLayer ? "sqldlg.phQuery" : "sqldlg.phWhere");
    }
    setSqlDialogStatus("");
    syncSqlDialogButtons();
  }
  function openSqlDialog(layerId) {
    if (!sqlDialog) return;
    const opts = getOrderedLayerItems().filter(isSqlDialogVectorItem);
    if (sqlDialogLayer) {
      sqlDialogLayer.innerHTML = opts.map(o => '<option value="' + escapeHtml(o.id) + '">' + escapeHtml(o.title || o.id) + '</option>').join("");
      sqlDialogLayer.value = opts.some(o => o.id === layerId) ? layerId : (opts[0] ? opts[0].id : "");
    }
    prefillSqlDialogInput();
    sqlDialog.hidden = false;
    if (sqlDialogInput) sqlDialogInput.focus();
  }
  function closeSqlDialog() { if (sqlDialog) sqlDialog.hidden = true; }
  uiHooks.openSqlDialog = openSqlDialog;
  // 「一覧を絞る」用の評価ソース。描画用の保持データがあればそれを使い、
  // 無ければローダ経由(クエリ系は再クエリ、geojson: 等は fetch+キャッシュ)で取得
  async function sqlDialogSourceFc(item) {
    if (item.geojsonSource?.features) return item.geojsonSource;
    return loadVectorSourceCached(item, vectorDecoders.get(item.type));
  }
  async function runSqlDialogQuery(item, parsed) {
    if (parsed.mode === "select") return executeOgrSelect(parsed.query, resolveOgrSqlFromRef);
    const src = await sqlDialogSourceFc(item);
    if (!src) throw new Error(t("sqldlg.noSource"));
    return filterGeoJsonByWhere(src, parsed.where);
  }
  sqlDialogTestBtn?.addEventListener("click", async () => {
    const item = sqlDialogItem();
    const parsed = sqlDialogParsed();
    if (!item || parsed.mode === "empty") return;
    setSqlDialogStatus(t("sqldlg.testing"));
    try {
      const fc = await runSqlDialogQuery(item, parsed);
      setSqlDialogStatus(t("sqldlg.count", { count: fc?.features?.length ?? 0 }));
    } catch (e) {
      setSqlDialogStatus(String(e?.message || e), true);
    }
  });
  sqlDialogViewBtn?.addEventListener("click", async () => {
    const item = sqlDialogItem();
    const parsed = sqlDialogParsed();
    if (!item || parsed.mode === "empty") return;
    setSqlDialogStatus(t("sqldlg.testing"));
    try {
      const built = attrRowsFromFeatureCollection(await runSqlDialogQuery(item, parsed));
      const shaped = applyVectorAttrFieldMeta(built.attributes, built.rows, item);
      vectorAttrWidgetAttributes = shaped.attributes;
      vectorAttrWidgetRows = shaped.rows;
      vectorAttrWidgetSort = { column: -1, order: 1 };
      vectorAttrSqlView = { layerId: item.id };
      if (vectorAttrWidgetLayerSelect) vectorAttrWidgetLayerSelect.value = item.id;
      // ⏷ から開いた場合は一覧が閉じているので、結果を見せるため表示する
      vectorAttrWidget?.classList.add("visible");
      renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "");
      closeSqlDialog();
    } catch (e) {
      setSqlDialogStatus(String(e?.message || e), true);
    }
  });
  sqlDialogLayerFilterBtn?.addEventListener("click", async () => {
    const item = sqlDialogItem();
    const parsed = sqlDialogParsed();
    if (!item) return;
    if (isSqlDialogQueryEditor(item)) {
      if (parsed.mode === "where") { setSqlDialogStatus(t("sqldlg.needSelect"), true); return; }
      if (parsed.mode === "empty") return;
    } else if (parsed.mode === "select") {
      setSqlDialogStatus(t("sqldlg.selectNeedsLayer"), true);
      return;
    }
    const value = isSqlDialogQueryEditor(item) ? parsed.query : (parsed.where || "");
    if (await applyLayerQueryFilter(item, value)) closeSqlDialog();
    else setSqlDialogStatus(t("sqldlg.failed", { error: "" }), true);
  });
  sqlDialogAddLayerBtn?.addEventListener("click", () => {
    const item = sqlDialogItem();
    const parsed = sqlDialogParsed();
    if (!item || parsed.mode === "empty") return;
    // WHERE 式のみの場合は選択中レイヤーを FROM にした SELECT 文を組み立てる
    const query = parsed.mode === "select" ? parsed.query
      : `SELECT * FROM "${String(item.title || "").replace(/"/g, '""')}" WHERE ${parsed.where}`;
    const title = `${String(item.title || "query").replace(/[|\r\n]+/g, "/")} (SQL)`;
    if (window.kasugaiApi?.addLayer?.(title, query, { type: "ogrsql" })) closeSqlDialog();
    else setSqlDialogStatus(t("sqldlg.failed", { error: "" }), true);
  });
  sqlDialogClearBtn?.addEventListener("click", async () => {
    vectorAttrSqlView = null;
    syncVectorAttrSqlButton();
    await buildVectorAttrWidgetRows();
    renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "");
    syncSqlDialogButtons();
  });
  sqlDialogLayer?.addEventListener("change", prefillSqlDialogInput);
  sqlDialogInput?.addEventListener("input", syncSqlDialogButtons);
  sqlDialogInput?.addEventListener("keydown", ev => {
    if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); sqlDialogViewBtn?.click(); }
  });
  document.querySelector("#sql-dialog-close")?.addEventListener("click", closeSqlDialog);
  sqlDialog?.addEventListener("click", ev => { if (ev.target === sqlDialog) closeSqlDialog(); });
  vectorAttrSqlBtn?.addEventListener("click", () => {
    openSqlDialog(vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : (vectorLayer ? vectorLayer.value : null));
  });
  window.addEventListener("kasugai:language-changed", () => { if (sqlDialog && !sqlDialog.hidden) prefillSqlDialogInput(); });

  const onVectorAttrColFilter = () => renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "");
  vectorAttrColFilterField?.addEventListener("change", () => {
    vectorAttrColFilterAttr = vectorAttrColFilterField.value === "" ? "" : (vectorAttrColFilterField.selectedOptions[0]?.dataset.raw || "");
    onVectorAttrColFilter();
  });
  vectorAttrColFilterOp?.addEventListener("change", onVectorAttrColFilter);
  vectorAttrColFilterValue?.addEventListener("input", onVectorAttrColFilter);
  vectorAttrColFilterClear?.addEventListener("click", () => {
    if (vectorAttrColFilterField) vectorAttrColFilterField.value = "";
    vectorAttrColFilterAttr = "";
    if (vectorAttrColFilterValue) vectorAttrColFilterValue.value = "";
    onVectorAttrColFilter();
  });

  if (vectorAttrListBtn) vectorAttrListBtn.addEventListener("click", () => openVectorAttrWidget(vectorLayer ? vectorLayer.value : null));
  const attrVectorAttrListBtn = document.querySelector("#attr-vector-attr-list-btn");
  const attrContent = document.querySelector("#attr-content");
  if (attrVectorAttrListBtn) {
    attrVectorAttrListBtn.addEventListener("click", () => {
      const layerId = (attrContent && attrContent.dataset.layerId) ? attrContent.dataset.layerId : (vectorLayer ? vectorLayer.value : null);
      openVectorAttrWidget(layerId);
    });
  }
  if (vectorAttrWidgetClose) vectorAttrWidgetClose.addEventListener("click", closeVectorAttrWidget);
  window.addEventListener("kasugai:language-changed", () => {
    updateVectorAttrWidgetLayerOptions(vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : null);
    if (vectorAttrWidget && vectorAttrWidget.classList.contains("visible")) {
      buildVectorAttrWidgetRows().then(() => renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : ""));
    }
  });
  if (vectorAttrWidgetSearch) {
    // クエリ系レイヤーでは検索文字を SQL(ILIKE)に変換してファイル全件を対象に再クエリする。
    // それ以外は取得済み行へのクライアントフィルター
    let attrSearchTimer = null;
    const onAttrSearch = () => {
      const layerId = vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : "";
      const li = layerState.get(layerId);
      const dec = li && vectorDecoders.get(li.type);
      if (isQueryDecoder(dec, li)) {
        clearTimeout(attrSearchTimer);
        attrSearchTimer = setTimeout(async () => {
          await buildVectorAttrWidgetRows();
          renderVectorAttrWidget(vectorAttrWidgetSearch.value);
        }, 300);
      } else {
        renderVectorAttrWidget(vectorAttrWidgetSearch.value);
      }
    };
    vectorAttrWidgetSearch.addEventListener("input", onAttrSearch);
    vectorAttrWidgetSearch.addEventListener("keydown", (ev) => { if (ev.key === "Enter") onAttrSearch(); });
  }

  if (vectorAttrWidgetLayerSelect) {
    vectorAttrWidgetLayerSelect.addEventListener("change", () => {
      try { openVectorAttrWidget(vectorAttrWidgetLayerSelect.value); } catch (e) { console.error("vector attr layer change error", e); }
    });
  }

  if (vectorAttrWidgetList) {
    vectorAttrWidgetList.addEventListener("click", (ev) => {
      try {
        const tr = ev.target.closest("tr");
        if (!tr) return;
        const latAttr = tr.getAttribute("data-lat");
        const lngAttr = tr.getAttribute("data-lng");
        if (latAttr == null || lngAttr == null) return;
        const lat = Number(latAttr);
        const lng = Number(lngAttr);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          showVectorFlyLayer(vectorAttrWidgetLayerSelect ? vectorAttrWidgetLayerSelect.value : null);
          flyToFeature(lat, lng);
        }
      } catch (e) { console.error("vector attr row click error", e); }
    });
  }

  if (vectorAttrWidgetHead) {
    vectorAttrWidgetHead.addEventListener("click", (ev) => {
      try {
        const th = ev.target.closest("th");
        if (!th || !th.hasAttribute("data-idx")) return;
        const idx = Number(th.getAttribute("data-idx"));
        if (vectorAttrWidgetSort.column === idx) {
          vectorAttrWidgetSort.order *= -1;
        } else {
          vectorAttrWidgetSort = { column: idx, order: 1 };
        }
        renderVectorAttrWidget(vectorAttrWidgetSearch ? vectorAttrWidgetSearch.value : "");
      } catch (e) { console.error("vector attr head click error", e); }
    });
  }

  if (vectorAttrWidgetResizer && vectorAttrWidget) {
    let startY = 0;
    let startHeight = 0;
    let isResizing = false;

    function onMouseMove(ev) {
      if (!isResizing) return;
      ev.preventDefault();
      const delta = startY - ev.clientY;
      const nextHeight = startHeight + delta;
      const maxHeight = Math.min(window.innerHeight * 0.9, 1200);
      const clamped = Math.max(120, Math.min(maxHeight, nextHeight));
      vectorAttrWidget.style.height = clamped + "px";
    }

    function onMouseUp() {
      isResizing = false;
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      if (window.getSelection) window.getSelection().removeAllRanges();
    }

    vectorAttrWidgetResizer.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
      isResizing = true;
      startY = ev.clientY;
      startHeight = vectorAttrWidget.offsetHeight;
      document.body.style.cursor = "ns-resize";
      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    });
  }

  // 属性一覧の表示中はミニマップを一覧の上端まで持ち上げる。
  // ミニマップの z-index(1004) が一覧(100)より高く、そのままでは一覧を覆い
  // 隠すため、z-index ではなく位置をずらして両方を見える状態にする。
  // 開閉(class 変化)と高さ変更(リサイザー/CSS resize)の両方に追従する
  const minimapEl = document.querySelector("#minimap");
  if (minimapEl && vectorAttrWidget) {
    const syncMinimapAboveAttrWidget = () => {
      if (!vectorAttrWidget.classList.contains("visible")) {
        minimapEl.style.bottom = "";
        return;
      }
      // 画面高さが足りない場合はミニマップが上にはみ出さないようクランプする
      const bottom = Math.min(vectorAttrWidget.offsetHeight + 14, window.innerHeight - 160);
      minimapEl.style.bottom = Math.max(74, bottom) + "px";
    };
    new MutationObserver(syncMinimapAboveAttrWidget)
      .observe(vectorAttrWidget, { attributes: true, attributeFilter: ["class"] });
    if (window.ResizeObserver) new ResizeObserver(syncMinimapAboveAttrWidget).observe(vectorAttrWidget);
  }

  window.vectorAttrWidget = { open: openVectorAttrWidget, close: closeVectorAttrWidget };
}

// 自動更新の無限ループ防止用。更新適用→再起動→リロード後もバージョンが変わらない
// （配布ZIPの中身が古い等）場合に、同一タブ内での再試行を止めるため試行済みバージョンを記録する
const UPDATE_ATTEMPT_KEY = "kasugaiUpdateAttempt";
// CDN/静的配信で最新版を得るための公開 latest.json（raw.githubusercontent.com は CORS 許可済み）
const CDN_LATEST_JSON = "https://raw.githubusercontent.com/yamamoto-ryuzo/kasugai_canvas/main/download/latest.json";

function compareVersions(left, right) {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const leftPart = Number.isFinite(a[index]) ? a[index] : 0;
    const rightPart = Number.isFinite(b[index]) ? b[index] : 0;
    if (leftPart !== rightPart) return leftPart > rightPart ? 1 : -1;
  }
  return 0;
}

// 現在版の表示用に、配信形態ごとのバージョン情報を順に探す。
// version.json は CDN ステージ(kasugai-canvas-web/<stage>/)でのみ付与され、
// 本リポジトリ GitHub Pages の /<repo>/web/ 配信には存在しない。後者では
// Pages がリポジトリ全ファイルを配信するため server/Cargo.toml を直接読む。
// 存在しない方を先に probe すると 404 がコンソールに残るため、パスの親ディレ
// クトリ名(web=ソース配信 / stable・unstable=CDN ステージ)で試行順を分ける
async function fetchDeployedVersion() {
  const inSourceWeb = location.pathname.split("/").filter(Boolean).at(-2) === "web";
  const urls = inSourceWeb
    ? ["../../server/Cargo.toml", "../version.json"]
    : ["../version.json", "../../server/Cargo.toml"];
  for (const url of urls) {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) continue;
      if (url.endsWith(".json")) {
        const d = await r.json().catch(() => ({}));
        if (d?.version) return d.version;
      } else {
        const m = /^\s*version\s*=\s*"([^"]+)"/m.exec(await r.text());
        if (m) return m[1];
      }
    } catch (e) {}
  }
  return "-";
}

async function loadUpdateInfo() {
  const current = document.querySelector("#current-version");
  // 動作環境の明示（アプリ=ローカル exe / CDN=静的配信）
  const envText = isBackendAlive() ? t("env.app") : t("env.cdn");
  document.querySelectorAll(".env-kind").forEach((el) => { el.textContent = envText; });
  if (!isBackendAlive()) {
    // CDN/静的配信（バックエンド無し）はステージの version.json を表示。
    // ローカル exe が無いため自己更新 UI は出さない（更新は配信側同期）
    if (current) current.textContent = await fetchDeployedVersion();
    // 最新版はメインリポジトリの latest.json から取得
    const latest = document.querySelector("#latest-version");
    try {
      const lr = await fetch(CDN_LATEST_JSON, { cache: "no-store" });
      const ld = await lr.json().catch(() => ({}));
      if (latest) latest.textContent = (lr.ok && ld?.version) || "-";
    } catch (e) { if (latest) latest.textContent = "-"; }
    const installButton = document.querySelector("#install-update");
    if (installButton) installButton.hidden = true;
    const autoUpdate = document.querySelector("#auto-update");
    if (autoUpdate) { autoUpdate.checked = false; autoUpdate.disabled = true; }
    const status = document.querySelector("#version-status");
    if (status) status.textContent = t("update.cdnNote");
    return;
  }
  try {
    const [healthResponse, settingsResponse] = await Promise.all([
      fetch(backendUrl("/health")),
      fetch(backendUrl("/api/update/settings")),
    ]);
    if (!healthResponse.ok || !settingsResponse.ok) throw new Error(t("update.fetchFailed"));
    const health = await healthResponse.json();
    const settings = await settingsResponse.json();
    current.textContent = health.version || "-";
    if (Number.isInteger(health.port)) document.querySelector("#current-port").value = health.port;
    document.querySelector("#auto-update").checked = settings.autoUpdate !== false;
    void loadFetchSettings();
    await checkForUpdate(health.version);
  } catch (error) {
    // バックエンド応答が取れない場合も CDN/静的配信の版情報で現在版を表示
    current.textContent = await fetchDeployedVersion();
    document.querySelector("#version-status").textContent = t("update.fetchFailedError", { error: error.message });
  }
}

async function checkForUpdate(currentVersion = document.querySelector("#current-version").textContent) {
  const status = document.querySelector("#version-status");
  const updateStatus = document.querySelector("#update-status");
  const installButton = document.querySelector("#install-update");
  // CDN/静的配信は自己更新対象外（/api/update/* が存在せず 404 になるため早期に抜ける）
  if (!isBackendAlive()) {
    if (installButton) installButton.hidden = true;
    if (updateStatus) updateStatus.textContent = "";
    status.textContent = t("update.cdnNote");
    return;
  }
  status.textContent = t("update.checking");
  installButton.hidden = true;
  try {
    const response = await fetch(backendUrl("/api/update/latest"));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const latestVersion = data.version || "-";
    document.querySelector("#latest-version").textContent = latestVersion;
    const comparison = compareVersions(currentVersion, latestVersion);
    if (comparison < 0) {
      updateStatus.textContent = t("update.availableMark");
      status.textContent = t("update.available");
      installButton.hidden = false;
      if (document.querySelector("#auto-update").checked) {
        let attempted = null;
        try { attempted = sessionStorage.getItem(UPDATE_ATTEMPT_KEY); } catch (e) {}
        if (attempted === latestVersion) {
          status.textContent = t("update.retrySkipped");
        } else {
          await installUpdate(latestVersion, true);
        }
      }
    } else if (comparison === 0) {
      updateStatus.textContent = t("update.latestMark");
      status.textContent = "";
    } else {
      updateStatus.textContent = t("update.newerMark");
      status.textContent = "";
    }
  } catch (error) {
    document.querySelector("#latest-version").textContent = "-";
    status.textContent = t("update.checkError", { error: error.message });
  }
}

async function installUpdate(latestVersion = document.querySelector("#latest-version").textContent, silent = false) {
  if (!silent && !confirm(t("update.confirm", { version: latestVersion }))) {
    document.querySelector("#version-status").textContent = t("update.cancelled");
    return;
  }
  const button = document.querySelector("#install-update");
  button.disabled = true;
  document.querySelector("#version-status").textContent = t("update.preparing");
  try {
    const response = await fetch(backendUrl("/api/update/install"), { method: "POST" });
    const body = await response.text();
    let data;
    try {
      data = body ? JSON.parse(body) : {};
    } catch {
      data = {};
    }
    if (!response.ok) throw new Error(data.error || body || `HTTP ${response.status}`);
    try { sessionStorage.setItem(UPDATE_ATTEMPT_KEY, latestVersion); } catch (e) {}
    document.querySelector("#version-status").textContent = data.message || t("update.started");
    void reloadAfterRestart();
  } catch (error) {
    document.querySelector("#version-status").textContent = t("update.installError", { error: error.message });
    button.disabled = false;
  }
}

async function reloadAfterRestart() {
  const status = document.querySelector("#version-status");
  const ping = async () => {
    try {
      const response = await fetch(backendUrl("/health"), { cache: "no-store" });
      return response.ok;
    } catch {
      return false;
    }
  };
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  status.textContent = t("update.waiting");
  // 旧サーバーの停止を待つ（早すぎるリロードを防ぐ）
  for (let i = 0; i < 60 && await ping(); i++) await sleep(1000);
  // 新サーバーの起動を待ってリロード（カメラ位置はURLハッシュから復元される）
  for (let i = 0; i < 120; i++) {
    await sleep(1000);
    if (await ping()) {
      window.location.reload();
      return;
    }
  }
  status.textContent = t("update.restartFailed");
}

async function saveUpdateSettings() {
  if (!isBackendAlive()) return;
  const autoUpdate = document.querySelector("#auto-update").checked;
  const response = await fetch(backendUrl("/api/update/settings"), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ autoUpdate }),
  });
  if (!response.ok) throw new Error(await response.text());
  document.querySelector("#version-status").textContent = t("update.settingsSaved");
}

// /api/fetch の接続先許可リスト(ローカル版のみ提供)。社内LAN等の
// プライベートアドレスからデータを取得したい場合の設定UI
async function loadFetchSettings() {
  const section = document.querySelector("#fetch-allow-section");
  if (!section) return;
  try {
    const response = await fetch(backendUrl("/api/fetch/settings"));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const settings = await response.json();
    document.querySelector("#fetch-allow").value = (settings.allow || []).join("\n");
    section.hidden = false;
  } catch {
    section.hidden = true;
  }
}

async function saveFetchSettings() {
  const allow = document
    .querySelector("#fetch-allow")
    .value.split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  const response = await fetch(backendUrl("/api/fetch/settings"), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ allow }),
  });
  if (!response.ok) throw new Error(await response.text());
  document.querySelector("#fetch-allow-status").textContent = t("update.settingsSaved");
}

document.querySelector("#current-port").value = window.location.port || (window.location.protocol === "https:" ? "443" : "8510");
setupEvents();

viewer.camera.moveEnd.addEventListener(() => {
  scheduleDrapeCoverRefresh();
  const ssec = viewer.scene.screenSpaceCameraController;
  if (!ssec.enableTilt) return;
  const pitchDeg = viewer.camera.pitch * 180 / Math.PI;
  if (pitchDeg < -85) {
    viewer.camera.setView({
      destination: viewer.camera.position,
      orientation: { heading: viewer.camera.heading, pitch: -84.99 * Math.PI / 180, roll: 0 }
    });
  }
});

// 表示範囲連動レイヤー(bbox=auto / :bbox / 件数超過レイヤーの再スライス)は
// カメラ停止ごとに範囲絞り込みで再クエリ・再構築する
let viewportQueryTimer = null;
const scheduleViewportRefresh = () => {
  // settling 中はレイヤー未登録でもタイマーを回す(起動直後のカメラ停止で
  // フラグを倒せずフォールバック待ちになるのを防ぐ)
  if (!initialCameraSettling && !layers.some(item => isViewportQueryLayer(item) || item.viewportSliced || item.liveSource)) return;
  clearTimeout(viewportQueryTimer);
  viewportQueryTimer = setTimeout(() => {
    if (initialCameraSettling) {
      // live follow 中に QGIS の初回位置がまだ適用されていない場合は、
      // 追従位置到着前の中途ビューポートでロードしないよう確定を遅らせる
      // (最終的には起動完了時のフォールバックタイマーが確定させる)
      if (liveIsFollowing() && !liveFollowCameraApplied) return;
      initialCameraSettling = false;
    }
    void refreshViewportLayers();
  }, 400);
};
viewer.camera.moveEnd.addEventListener(scheduleViewportRefresh);
// setView 等の即時ジャンプは moveEnd が発火しないことがあるため changed も併用する
// (移動中は連続発火するが、タイマー再セットで実質停止時の1回にデバウンスされる)
viewer.camera.changed.addEventListener(scheduleViewportRefresh);
// 縮尺表示(minScale=/maxScale=)指定レイヤーの show をカメラ高へ追従させる
viewer.camera.changed.addEventListener(applyScaleVisibility);
// @map_scale / ルール別縮尺(scaleDependent)を含む QML レイヤは縮尺変化で
// シンボル解決が変わるため、カメラ停止後に現在縮尺で再適用する。
// パン等の縮尺不変移動ではスキップし、発火は 400ms デバウンス
let qmlScaleRefreshTimer = null;
let lastQmlScaleDenom = null;
const scheduleQmlScaleRefresh = () => {
  clearTimeout(qmlScaleRefreshTimer);
  qmlScaleRefreshTimer = setTimeout(() => {
    const denom = cesiumMapScaleDenom();
    if (!denom || (lastQmlScaleDenom && Math.abs(denom / lastQmlScaleDenom - 1) < 0.005)) return;
    lastQmlScaleDenom = denom;
    for (const item of getOrderedLayerItems()) {
      const style = item?.qmlStyle;
      if (!(style?.scaleDependent || style?.screenUnitTemplated)) continue;
      const entry = vectorDataSources.find(e => e.id === item.id);
      if (entry) {
        try {
          applyQmlStyleToDataSource(entry.ds, style, {
            clamp: !!item._qmlClamp, clampRef: item._qmlClampRef, hiddenSymbols: item.legendHidden,
            opacity: effectiveLayerOpacity(item) });
        } catch (_) {}
        continue;
      }
      const target = layerRuntimeTargets.get(item.id);
      if (Cesium.GeoJsonPrimitive && target instanceof Cesium.GeoJsonPrimitive) {
        try { applyQmlStyleToPrimitive(target, style, item.legendHidden, effectiveLayerOpacity(item)); }
        catch (_) {}
        refreshPrimitiveDecor(item, target);
      }
    }
    requestRender();
  }, 400);
};
viewer.camera.changed.addEventListener(scheduleQmlScaleRefresh);

setupThreeJs();
// 初期表示は空。既定プロジェクトは projects/default/ の実ファイルから読む
// （内蔵デフォルト .kasc は廃止。以後のプロジェクト読込で内容が入る）
applyInspector("");
updateEffectSettings();
const urlCamera = parseUrlCamera(initialCameraSource);
const urlDeepLink = parseUrlDeepLink(initialCameraSource);

function parseUrlCamera(source = window.location.search + window.location.hash) {
  const hashIndex = source.indexOf("#");
  const searchPart = hashIndex >= 0 ? source.slice(0, hashIndex) : source;
  const hashPart = hashIndex >= 0 ? source.slice(hashIndex + 1) : "";
  const searchParams = new URLSearchParams(searchPart.startsWith("?") ? searchPart.slice(1) : searchPart);
  const hashParams = new URLSearchParams(hashPart);
  const getNumber = (name, fallback) => {
    const raw = hashParams.get(name) ?? searchParams.get(name);
    if (raw === null || raw === "") return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  };
  const latitude = getNumber("latitude");
  const zoom = getNumber("zoom");
  // 2Dエンジンとの往復URLでは zoom が正典。あれば実FOV・実キャンバス高で
  // 高さへ変換し、無ければ（従来URLやCesium自身のheightのみのURL）は
  // height をそのまま使う
  const height = Number.isFinite(zoom)
    ? zoomToCamHeightView(latitude, zoom)
    : getNumber("height", DEFAULT_VIEW.height);
  return {
    latitude,
    longitude: getNumber("longitude"),
    height,
    pitch: getNumber("pitch", DEFAULT_VIEW.pitch),
    heading: getNumber("heading", DEFAULT_VIEW.heading),
  };
}

async function resolveInitialCamera() {
  if (Number.isFinite(urlCamera.latitude) && Number.isFinite(urlCamera.longitude)) {
    return urlCamera;
  }
  if (cameraPresets.length) {
    return cameraPresets[0];
  }
  try {
    const response = await fetch("https://ipapi.co/json/");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const latitude = Number(data.latitude);
    const longitude = Number(data.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude, height: 10000, pitch: DEFAULT_VIEW.pitch, heading: 0 };
    }
  } catch (error) {
    console.warn("IP geolocation failed", error);
  }
  return DEFAULT_VIEW;
}

function applyUrlCamera() {
  const camera = parseUrlCamera();
  if (Number.isFinite(camera.latitude) && Number.isFinite(camera.longitude)) {
    flyTo(camera);
  }
}

// AI・外部連携用の操作API。チャットパネルや将来的なエージェント連携から地図を操作する入口
// プラグイン宣言レイヤー: plugins.json の layer 設定またはプラグインからの
// 明示呼び出しで生成し、レイヤ一覧・表示切替・属性検索を本体レイヤーと同じ経路で扱う。
// format:"entities" は CustomDataSource を貸し出し、format:"geojson" は
// setPluginLayerData で渡した GeoJSON を内蔵 geojson レイヤーと同じ描画経路に載せる
async function registerPluginLayer(config = {}, pluginId = "") {
  const format = config.format === "geojson" ? "geojson" : "entities";
  const item = {
    id: `plugin-${pluginId || "anon"}-${pluginLayerSeq++}`,
    title: config.title || pluginId || "Plugin",
    type: format,
    visible: config.visible !== false,
    group: config.group || "",
    scope: config.scope === "project" ? "project" : "app",
    plugin: true,
    pluginId,
    attribution: typeof config.attribution === "string" ? config.attribution : "",
    styleUrl: typeof config.style === "string" && config.style.trim() ? config.style.trim() : null,
    data: normalizeGeoJsonInput(config.data),
    dataSource: null,
  };
  if (format === "entities") {
    const ds = new Cesium.CustomDataSource(item.title);
    await viewer.dataSources.add(ds);
    item.dataSource = ds;
  }
  pluginLayers.push(item);
  layers.push(item);
  layerState.set(item.id, item);
  layerOrder.push(item.id);
  renderLayerList();
  await refreshLayers();
  window.kasugaiApi?.emit("plugin-layer-registered", { id: item.id, pluginId, type: item.type });
  return item;
}

function removePluginLayer(item) {
  if (item.dataSource) { try { viewer.dataSources.remove(item.dataSource, true); } catch (e) {} }
  const pluginIndex = pluginLayers.indexOf(item);
  if (pluginIndex >= 0) pluginLayers.splice(pluginIndex, 1);
  layerState.delete(item.id);
  const orderIndex = layerOrder.indexOf(item.id);
  if (orderIndex >= 0) layerOrder.splice(orderIndex, 1);
  const layerIndex = layers.indexOf(item);
  if (layerIndex >= 0) layers.splice(layerIndex, 1);
  window.kasugaiApi?.emit("plugin-layer-removed", { id: item.id, pluginId: item.pluginId });
}

function findPluginLayer(idOrPluginId) {
  return pluginLayers.find(item => item.id === idOrPluginId)
    || pluginLayers.find(item => item.pluginId === idOrPluginId)
    || null;
}

// GeoJSON入力を FeatureCollection に正規化する。
// 単体Feature・裸のジオメトリ・Feature配列・JSON文字列も受け付ける
// (AIがaddDataLayerへFeatureCollection以外を渡しても描画できるようにする。
// .features を持たないソースを通すと描画ループが地物数参照で落ちるため、
// ここで統一する)。変換不能な場合は null
function normalizeGeoJsonInput(input) {
  let data = input;
  if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { return null; } }
  if (!data || typeof data !== "object") return null;
  if (data.type === "FeatureCollection") return Array.isArray(data.features) ? data : null;
  if (data.type === "Feature" || Array.isArray(data)) {
    const features = (Array.isArray(data) ? data : [data]).filter(f => f && f.type === "Feature");
    return features.length ? { type: "FeatureCollection", features } : null;
  }
  if (data.type === "GeometryCollection" || Array.isArray(data.coordinates)) {
    return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: data }] };
  }
  return null;
}

// インラインGeoJSONの一時レイヤー(AIのデータ加工結果の表示用)。
// inspectorテキストには含まれないため .kasc エクスポート対象外で、
// applyInspector 後に dataLayers から再登録されて存続する
async function registerDataLayer(title, geojson) {
  const data = normalizeGeoJsonInput(geojson);
  if (!data) return null;
  const item = {
    id: `data-${++dataLayerSeq}`,
    title: title || `Data ${dataLayerSeq}`,
    type: "geojson",
    visible: true,
    group: "",
    data,
    ephemeral: true,
  };
  dataLayers.push(item);
  layers.push(item);
  layerState.set(item.id, item);
  layerOrder.push(item.id);
  renderLayerList();
  await refreshLayers();
  return item;
}

async function unregisterDataLayer(idOrTitle) {
  const item = dataLayers.find(entry => entry.id === idOrTitle || entry.title === idOrTitle);
  if (!item) return false;
  dataLayers.splice(dataLayers.indexOf(item), 1);
  const orderIndex = layerOrder.indexOf(item.id);
  if (orderIndex >= 0) layerOrder.splice(orderIndex, 1);
  layerState.delete(item.id);
  const layerIndex = layers.indexOf(item);
  if (layerIndex >= 0) layers.splice(layerIndex, 1);
  renderLayerList();
  await refreshLayers();
  return true;
}

// entity → GeoJSON ジオメトリ。entitiesToGeoJson と属性テーブルの WKT 出力で共用
function entityToGeoJsonGeometry(entity) {
  const time = viewer.clock && viewer.clock.currentTime;
  const toLngLat = position => {
    const c = Cesium.Cartographic.fromCartesian(position);
    const h = Math.round(c.height * 100) / 100;
    return [Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude), h];
  };
  try {
    if (entity.polygon?.hierarchy) {
      const hierarchy = entity.polygon.hierarchy.getValue(time);
      const positions = Array.isArray(hierarchy) ? hierarchy : (hierarchy?.positions || []);
      if (positions.length >= 3) {
        const ring = positions.map(toLngLat);
        ring.push([...ring[0]]);
        return { type: "Polygon", coordinates: [ring] };
      }
    }
    if (entity.polyline?.positions) {
      const positions = entity.polyline.positions.getValue(time) || [];
      if (positions.length >= 2) return { type: "LineString", coordinates: positions.map(toLngLat) };
    }
    if (entity.position) {
      const position = entity.position.getValue(time);
      if (position) return { type: "Point", coordinates: toLngLat(position) };
    }
  } catch (e) { /* ignore */ }
  return null;
}

// 同一属性値でまとめられた複数パート(GeoJsonDataSource が分割する MultiPolygon 等)
// のジオメトリを1つに束ねる。同型は Multi*、混在は GeometryCollection
function mergeGeoJsonGeometries(list) {
  const geoms = (list || []).filter(Boolean);
  if (!geoms.length) return null;
  if (geoms.length === 1) return geoms[0];
  const multiOf = { Point: "MultiPoint", LineString: "MultiLineString", Polygon: "MultiPolygon" };
  if (geoms.every(g => g.type === geoms[0].type)) {
    const t = geoms[0].type;
    if (multiOf[t]) return { type: multiOf[t], coordinates: geoms.map(g => g.coordinates) };
    if (t.startsWith("Multi")) return { type: t, coordinates: geoms.flatMap(g => g.coordinates) };
  }
  return { type: "GeometryCollection", geometries: geoms };
}

// DataSource の entity を GeoJSON FeatureCollection に戻す。
// AI が読み込み済みレイヤーのデータを取得・加工するための出口
function entitiesToGeoJson(ds) {
  const time = viewer.clock && viewer.clock.currentTime;
  const features = [];
  for (const entity of ds.entities.values) {
    const geometry = entityToGeoJsonGeometry(entity);
    if (!geometry) continue;
    let properties = {};
    try {
      const bag = entity.properties?.getValue ? entity.properties.getValue(time) : entity.properties;
      if (bag && typeof bag === "object") properties = { ...bag };
    } catch (e) { /* ignore */ }
    if (entity.name && properties.name == null) properties.name = entity.name;
    features.push({ type: "Feature", geometry, properties });
  }
  return { type: "FeatureCollection", features };
}

// レイヤ名/IDから GeoJSON を取り出す。インラインデータはそのまま返し、
// 描画時に保持したソース(primitive/entity とも件数上限の切り捨て前フルデータ)を優先し、
// それが無いレイヤーはロード済み DataSource を entity→GeoJSON 変換して返す
function getLayerGeoJson(idOrTitle) {
  const item = getOrderedLayerItems().find(layer => layer.id === idOrTitle || layer.title === idOrTitle);
  if (!item) return null;
  if (item.data && typeof item.data === "object") return item.data;
  if (item.geojsonSource) return item.geojsonSource;
  const entry = vectorDataSources.find(source => source.id === item.id);
  const ds = entry?.ds || item.dataSource || null;
  if (!ds) return null;
  return entitiesToGeoJson(ds);
}

// getLayerGeoJson はフルソース(item.geojsonSource)を返す。
// こちらは where= 適用後の「実際に表示中」の地物だけを返す
// (フィルタUIが表示実態をチェック状態へ反映する用途向け)。
function getLayerFilteredGeoJson(idOrTitle) {
  const item = getOrderedLayerItems().find(layer => layer.id === idOrTitle || layer.title === idOrTitle);
  if (!item) return null;
  const src = item.geojsonSource
    || (item.data && typeof item.data === "object" ? item.data : null);
  if (src) return applyClientWhere(item, src);
  const entry = vectorDataSources.find(source => source.id === item.id);
  const ds = entry?.ds || item.dataSource || null;
  return ds ? entitiesToGeoJson(ds) : null;
}

window.kasugaiApi = {
  engine: "cesium",
  flyTo,
  sampleGroundHeight,
  // プラグインがバックエンドAPI(/api/*)へ接続するためのURL解決。
  // 静的配信でローカルアプリを検出した環境ではそちらへ向く
  backendUrl,
  // WMS GetCapabilities を機械可読メタデータとして返す(AI/プラグイン向け)
  async getWmsCapabilities(url, opts = {}) {
    return fetchWmsCapabilities(resolveProjectUrl(String(url || "")), opts);
  },
  getProjectId() { return currentProjectId; },
  getCamera() {
    const carto = Cesium.Cartographic.fromCartesian(viewer.camera.position);
    if (!carto) return null;
    return {
      latitude: Cesium.Math.toDegrees(carto.latitude),
      longitude: Cesium.Math.toDegrees(carto.longitude),
      height: carto.height,
      heading: Cesium.Math.toDegrees(viewer.camera.heading),
      pitch: Cesium.Math.toDegrees(viewer.camera.pitch),
    };
  },
  // ogrsql: 行と同じ実行経路で OGR SQL SELECT を実行し GeoJSON を返す
  // (AI ツール queryOgrSql 用。FROM は読み込み済みレイヤー名/canvas_data パス。
  // 主経路は JS 実装で、解決不能時のみ QGIS Live の GDAL へフォールバック)
  async runOgrSql(query) {
    return loadOgrSqlLayerAsGeoJson({ title: "queryOgrSql", query: String(query || "") });
  },
  listLayers() {
    return getOrderedLayerItems().map(layer => {
      const entry = { id: layer.id, title: layer.title, sourceTitle: layer.sourceTitle || null, exclusiveGroup: !!layer.exclusiveGroup, group: layer.group || "", visible: !!layer.visible, type: layer.type, plugin: !!layer.plugin, pluginId: layer.pluginId || null, scope: layer.scope || null, filter: (layer.type === "sql" || layer.type === "ogrsql") ? (layer.query || "") : (layer.where || ""), bboxAuto: layer.bboxAuto ?? null, entityLimited: layer.entityLimited || null, viewportSliced: !!layer.viewportSliced, options: { ...(layer.opts || {}) } };
      // attr= は本エンジンでは attribution(クレジット)へ消費されるが、他エンジンは
      // options.attr に残るため、listLayers 読取面だけ統一して露出する
      if (layer.attribution && entry.options.attr == null) entry.options.attr = layer.attribution;
      const fgbMeta = summarizeFlatGeobufHeader(layer.fgbHeader);
      if (fgbMeta) entry.fgb = fgbMeta;
      const geoMeta = summarizeGeoParquetHeader(layer.geoHeader);
      if (geoMeta) entry.geo = geoMeta;
      // GeoPackage メタ(CRS/拡張/埋め込みスタイル選択)を fgb/geo と同じく露出
      if (layer.gpkgMeta) {
        const gm = layer.gpkgMeta;
        entry.gpkg = { kind: gm.kind, srs: gm.srs || null,
          styleName: gm.styleName || null, styleNames: gm.styleNames || null,
          styles: gm.styles || null, extensions: (gm.extensions || []).map(e => e.name) };
      }
      // Portrayal 適用診断(OGC 24-050 mbstyle→共有 spec 変換)も露出する
      if (layer._gpkgPortrayal) entry.gpkgPortrayal = layer._gpkgPortrayal;
      const legendEntries = getLayerLegend(layer)?.entries;
      if (legendEntries?.length) entry.legend = legendEntries.map(e => ({ label: e.label || e.symbolName || "", symbolName: e.symbolName || "", spec: e.desc ?? null, visible: !(e.symbolName && layer.legendHidden?.has(e.symbolName)) }));
      return entry;
    });
  },
  // 凡例の条件別シンボルを表示/非表示にする。対象は style=(QML) の分類・段階・
  // ルールレンダラを持つレイヤー。label は凡例ラベルまたはシンボル名
  setLayerLegendVisible(idOrTitle, label, visible) {
    const layer = getOrderedLayerItems().find(item => item.id === idOrTitle || item.title === idOrTitle);
    const legend = layer?.qmlStyle?.legend;
    if (!layer || !legend?.length) return false;
    const key = String(label ?? "").trim();
    const entry = legend.find(e => e.label === key || e.symbolName === key);
    if (!entry?.symbolName) return false;
    setLegendSymbolVisible(layer, entry.symbolName, !!visible);
    return true;
  },
  setLayerVisible(idOrTitle, visible) {
    const result = this.setLayersVisible([{ name: idOrTitle, visible }]);
    return !result.missing.length;
  },
  // 複数レイヤの表示状態をまとめて変更するプラグイン向けAPI。
  // 個別に setLayerVisible を呼ぶと毎回 renderLayerList/refreshLayers が走るため、
  // 統合レイヤ等の一括操作ではこのバッチ経路を使う。入力は
  // [{id|name|title, visible}, ...] または { "<id|title>": true|false }
  setLayersVisible(changes) {
    const list = Array.isArray(changes)
      ? changes
      : Object.entries(changes || {}).map(([name, visible]) => ({ name, visible }));
    const result = { ok: true, total: list.length, changed: 0, missing: [] };
    const items = getOrderedLayerItems();
    const findLayer = key => items.find(item => item.id === key || item.title === key);
    let affected = false;
    for (const change of list) {
      const name = change?.id ?? change?.name ?? change?.title ?? (Array.isArray(change) ? change[0] : null);
      const visible = Array.isArray(change) ? change[1] : change?.visible;
      const layer = findLayer(name);
      if (!layer) { result.missing.push(String(name ?? "")); continue; }
      let entryAffected = false;
      if (!!layer.visible !== !!visible) entryAffected = true;
      layer.visible = !!visible;
      if (layer.visible && layer.exclusiveGroup) {
        items.forEach(other => {
          if (other !== layer && other.group === layer.group && other.exclusiveGroup) {
            if (other.visible) entryAffected = true;
            other.visible = false;
          }
        });
      }
      if (entryAffected) { result.changed++; affected = true; }
    }
    if (affected) {
      renderLayerList();
      refreshLayers();
      liveWritebackEntries(getOrderedLayerItems());
    }
    return result;
  },
  // listLayers().legend[].spec から凡例スウォッチの dataURL を生成する。
  // プラグインが独自凡例を描くための公開ヘルパ
  legendSwatchUrl(spec) {
    return spec ? buildLegendSwatchDataUrl(spec) : null;
  },
  // 表示順の制御（プラグイン用）: 指定したキー(id/title)同士の相対順を
  // keys の順に並べ替える。指定していないレイヤーは現在の位置を維持する
  // （＝指定レイヤが占めていたスロットを指定順で埋める）。先頭=最前面。
  setLayerOrder(keys) {
    const items = getOrderedLayerItems();
    const byKey = new Map();
    for (const item of items) {
      if (item.id != null) byKey.set(String(item.id), item.id);
      if (item.title) byKey.set(item.title, item.id);
    }
    const wanted = [];
    const seen = new Set();
    for (const key of keys || []) {
      const id = byKey.get(String(key));
      if (id != null && !seen.has(id)) { seen.add(id); wanted.push(id); }
    }
    if (!wanted.length) return false;
    const wantSet = new Set(wanted);
    const cur = items.map(item => item.id);
    const slots = cur.map((id, i) => wantSet.has(id) ? i : -1).filter(i => i >= 0);
    const next = [...cur];
    wanted.forEach((id, i) => { next[slots[i]] = id; });
    layerOrder = next;
    renderLayerList();
    refreshLayers();
    void persistLayerOrder().catch(error => { console.warn("レイヤー順の保存エラー:", error); });
    window.kasugaiApi?.emit("layers-changed");
    return true;
  },
  // QGIS ライブ連携: レイヤーの GeoJSON を QGIS スクラッチレイヤへ送る
  // (POST /live/features。ライブ未接続なら ok:false で返す)
  async sendLayerToQgis(idOrTitle, name) {
    const layer = getOrderedLayerItems().find(item => item.id === idOrTitle || item.title === idOrTitle);
    if (!layer) return { ok: false, reason: "notFound" };
    const gj = getLayerGeoJson?.(layer.id);
    if (!gj?.features?.length) return { ok: false, reason: "noData" };
    return liveSendFeatures(String(name || layer.title || layer.id), gj);
  },
  // ツールの作図アノテーションを QGIS スクラッチレイヤへ送る
  async sendDrawingsToQgis(name) {
    if (!geoTools?.sendAnnotationsToQgis) return { ok: false, reason: "unavailable" };
    return geoTools.sendAnnotationsToQgis(name);
  },
  // theme: 行の可視性プリセット一覧/適用（QGIS マップテーマ相当）
  listThemes() {
    return inspectorThemes.map(theme => ({ name: theme.name, layers: [...theme.layers] }));
  },
  applyTheme(name) {
    const theme = inspectorThemes.find(entry => entry.name === name);
    if (!theme) return false;
    applyKascTheme(theme);
    const select = document.querySelector("#theme-select");
    if (select) select.value = theme.name;
    return true;
  },
  // view: 行の目的別プリセット一覧/適用/解除とポータル画面の開閉。
  // 表示＋スタイル＋フィルタ(＋カメラ/背景)をまとめて適用するテーマの発展形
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
  openDashboard() { kascDash().open(); return inspectorDashSpecs.length > 0; },
  closePortal() { closePortal(); return true; },
  async focusLayer(idOrTitle) {
    const layer = getOrderedLayerItems().find(item => item.id === idOrTitle || item.title === idOrTitle);
    if (!layer) return false;
    return focusLayer(layer);
  },
  // ベクターレイヤーの絞り込み条件を変更する。
  // レイヤー行の ⏷ ボタン(SQL ダイアログ)と同じ適用経路の API 版
  async setLayerFilter(idOrTitle, filter) {
    const layer = getOrderedLayerItems().find(item => item.id === idOrTitle || item.title === idOrTitle);
    if (!layer) return { ok: false, reason: "notFound" };
    if (layer.type !== "geojson" && layer.type !== "layer" && !vectorDecoders.has(layer.type)) return { ok: false, reason: "unsupported" };
    const ok = await applyLayerQueryFilter(layer, String(filter ?? "").trim());
    return ok ? { ok: true } : { ok: false, reason: "failed" };
  },
  listBasemaps() {
    // 「ベースマップなし」(selectedBasemap=null)と「ベースマップ透明」(globeHidden=true)は
    // basemaps 配列に無い選択肢のため疑似項目として先頭に載せる（AIやコマンドからも選べるように）
    return [
      { id: "none", title: t("basemap.none"), selected: !globeHidden && !selectedBasemap, note: "地表は通常描画・背景地図タイルのみ非表示" },
      { id: "transparent", title: t("basemap.transparent"), selected: globeHidden, note: "地表・大気・背景をすべて透明にし、ドレープ画像だけを残す" },
      ...basemaps.map(basemap => ({ id: basemap.id, title: basemap.title, selected: basemap === selectedBasemap })),
    ];
  },
  setBasemap(idOrTitle) {
    const name = String(idOrTitle ?? "").trim();
    // 疑似項目の解釈: 内部IDと表示名（日本語/英語）の両方を受け付ける
    if (/^(none|なし|ベースマップなし)$/i.test(name) || name === t("basemap.none")) {
      globeHidden = false;
      selectedBasemap = null;
    } else if (/^(transparent|hide|__hide_globe__|透明|ベースマップ透明)$/i.test(name) || name === t("basemap.transparent")) {
      globeHidden = true;
      selectedBasemap = null;
    } else {
      // グループ化タイトル("グループ/名前")は末端名でも一致させる
      const basemap = basemaps.find(item => item.id === name || item.title === name || parseLayerTitle(item.title).title === name);
      if (!basemap) return false;
      globeHidden = false;
      selectedBasemap = basemap;
    }
    const select = document.querySelector("#basemap-select");
    if (select) select.value = globeHidden ? "__hide_globe__" : (selectedBasemap?.id || "");
    applyGlobeVisibility();
    updateMapAttribution();
    refreshLayers();
    return true;
  },
  async searchLocation(query, provider) {
    const fn = searchProviders[provider || document.querySelector("#search-provider")?.value] || searchProviders.gsi;
    const items = await fn(String(query || ""));
    return items.slice(0, 5);
  },
  // Google Places API (New) のテキスト検索。Maps API キーが必要
  async searchPlaces(query) {
    return googlePlacesSearch(query, getMapsWsKey());
  },
  // Google ストリートビューを別タブで開く。存在確認は Street View Static の metadata(無料)で行う。
  // source=outdoor(公式屋外パノラマ)を優先し、無ければ全パノラマにフォールバック。
  // 確認した pano_id を URL に含めて、クリック位置の最寄りパノラマ(屋内・撮影不良等で真っ暗になり得る)への誤着地を防ぐ
  async openStreetView(latitude, longitude) {
    const key = getMapsWsKey();
    if (!key) throw new Error(t("google.needKey"));
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error(t("error.invalidUrl"));
    const fetchMeta = async source => {
      const response = await fetch(`https://maps.googleapis.com/maps/api/streetview/metadata?location=${lat},${lng}&key=${encodeURIComponent(key)}${source ? `&source=${source}` : ""}`, { mode: "cors" });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error_message || t("search.failedStatus", { status: response.status }));
      return data;
    };
    let data = await fetchMeta("outdoor");
    if (data?.status !== "OK") data = await fetchMeta("");
    if (data?.status !== "OK") return { ok: false, status: data?.status || "UNKNOWN" };
    const panoLat = Number(data.location?.lat);
    const panoLng = Number(data.location?.lng);
    const viewpoint = `${Number.isFinite(panoLat) ? panoLat : lat},${Number.isFinite(panoLng) ? panoLng : lng}`;
    const url = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${viewpoint}${data.pano_id ? `&panoid=${encodeURIComponent(data.pano_id)}` : ""}`;
    window.open(url, "_blank", "noopener");
    return { ok: true, url };
  },
  flyToFeature,
  // 緯度経度の矩形範囲へフレーム（矩形ズームの AI 向けセマンティック API）
  zoomToExtent(west, south, east, north) {
    return flyToRectangle(Number(west), Number(south), Number(east), Number(north));
  },
  listCameraPresets() {
    return cameraPresets.map(preset => preset.title);
  },
  flyToPreset(name) {
    const preset = cameraPresets.find(item => item.title === name) || cameraPresets.find(item => item.title.includes(name));
    if (!preset) return false;
    flyTo(preset);
    return true;
  },
  setTerrain(enabled) {
    terrainEnabled = !!enabled;
    const toggle = document.querySelector("#terrain-toggle");
    if (toggle) toggle.checked = terrainEnabled;
    refreshLayers();
    return true;
  },
  setEffect(name, enabled) {
    const selectors = {
      lighting: "#effect-terrain-lighting",
      translucency: "#effect-translucency",
      fog: "#effect-fog",
      atmosphere: "#effect-sky-atmosphere",
      shadows: "#effect-shadows",
      depthTest: "#effect-depth-test",
      groundAtmosphere: "#effect-ground-atmosphere",
      fxaa: "#effect-fxaa",
      ao: "#effect-ao",
      bloom: "#effect-bloom",
      bw: "#effect-bw",
      edge: "#effect-edge",
      nightvision: "#effect-nightvision",
      lensflare: "#effect-lensflare",
      dof: "#effect-dof",
    };
    const input = document.querySelector(selectors[name]);
    if (input) {
      input.checked = !!enabled;
      updateEffectSettings();
      return true;
    }
    // UI を持たないライブラリステージ(blur/brightness/depthview/silhouette)
    return applyPostStageApi(name, !!enabled);
  },
  setUnderground({ transparency, dive } = {}) {
    if (Number.isFinite(transparency)) {
      undergroundTransparency = Math.max(0, Math.min(1, transparency));
      const slider = document.querySelector("#underground-transparency");
      if (slider) slider.value = String(undergroundTransparency);
      const label = document.querySelector("#underground-transparency-value");
      if (label) label.textContent = `${Math.round(undergroundTransparency * 100)}%`;
    }
    if (typeof dive === "boolean") {
      undergroundDiveEnabled = dive;
      const toggle = document.querySelector("#underground-dive-toggle");
      if (toggle) toggle.checked = dive;
    }
    updateUndergroundView();
    updateEffectSettings();
    return true;
  },
  setClip(type) {
    if (!uiHooks.applyClip) return false;
    uiHooks.applyClip(type);
    return true;
  },
  listFlyPaths() {
    return flyPaths.map((path, index) => ({ index, title: path.title }));
  },
  // autoplay=true（既定）で読み込み後すぐ自動前進を開始する。
  // false の場合はルート先頭へのカメラ移動のみ（手動でダブルクリック/Wキーで前進開始）
  playFlyPath(nameOrIndex, autoplay = true) {
    const index = Number.isInteger(nameOrIndex) ? nameOrIndex : flyPaths.findIndex(path => path.title === nameOrIndex || path.title.includes(nameOrIndex));
    if (index < 0 || index >= flyPaths.length) return false;
    if (uiHooks.playFlyPathAt) {
      Promise.resolve(uiHooks.playFlyPathAt(index, autoplay)).catch(e => console.error("playFlyPathAt failed:", e));
    }
    return true;
  },
  stopFly() {
    if (uiHooks.setMode) uiHooks.setMode("orbit");
    return true;
  },
  // AIツール用: フライパスの速度・高度・ピッチ・ループ・視点を変更する。
  // name省略時は再生中（なければ選択中）のルートが対象。描画ルートは設定を GeoJSON へ永続化する。
  // settings.agl は地形追従の目標地上高(m)で、内部で高度オフセットへ変換する
  async setFlySettings(nameOrIndex, settings = {}) {
    let index;
    if (Number.isInteger(nameOrIndex)) index = nameOrIndex;
    else if (nameOrIndex !== undefined && nameOrIndex !== null && nameOrIndex !== "") {
      index = flyPaths.findIndex(path => path.title === String(nameOrIndex) || path.title.includes(String(nameOrIndex)));
    } else {
      const sel = Number(document.querySelector("#fly-path-select")?.value);
      index = flyPath ? flyPaths.indexOf(flyPath) : (Number.isInteger(sel) ? sel : -1);
    }
    if (!Number.isInteger(index) || index < 0 || index >= flyPaths.length) return { ok: false };
    const entry = flyPaths[index];
    const agl = Number(settings.agl);
    if (Number.isFinite(agl) && agl >= 0 && uiHooks.applyFlyAgl) await uiHooks.applyFlyAgl(entry, agl);
    if (uiHooks.setFlySettings && !uiHooks.setFlySettings(index, settings)) return { ok: false };
    void Promise.resolve(uiHooks.persistFlySettings?.(entry)).catch(() => {});
    return { ok: true, name: entry.title, speed: entry.speed, height: entry.height, pitch: entry.pitch, loop: entry.loop, view: entry.view };
  },
  // AI が GeoJSON LineString から飛行ルートを作成する。
  // 手描きルートと同じ IndexedDB ストアに保存し ensureDrawnRouteFlyPath 経由で
  // flyPaths に登録するため、リロード後も描画ルートとして復元される
  async addFlyPath(name, geojson, options = {}) {
    const title = String(name || "").trim();
    let parsed = null;
    try { parsed = typeof geojson === "string" ? JSON.parse(geojson) : geojson; } catch (e) { parsed = null; }
    if (!title || !parsed || !extractLineStringCoordinates(parsed).length) return { ok: false };
    const num = v => { const n = Number(v); return Number.isFinite(n) ? n : undefined; };
    // 速度未指定ならルート総距離から自動プロファイルを適用する。
    // AI が flyRoute ではなく addFlyPath を直接使った場合でも適切な速度になる
    let speedOpt = num(options.speed);
    if (speedOpt === undefined) {
      speedOpt = flyRouteAutoProfile(flyPathRouteDistance(extractLineStringCoordinates(parsed))).speed;
    }
    // 飛行設定（速度・ピッチ等）を properties.fly として GeoJSON に埋め込み、
    // リロード後の描画ルート復元時も設定が維持されるようにする
    const flySettings = {
      speed: speedOpt,
      height: num(options.height),
      pitch: num(options.pitch),
      step: num(options.step),
      loop: options.loop !== undefined ? !!options.loop : undefined,
      view: options.view !== undefined ? String(options.view) : undefined,
    };
    if (Object.values(flySettings).some(v => v !== undefined)) {
      parsed.properties = { ...(parsed.properties || {}), fly: flySettings };
    }
    const text = JSON.stringify(parsed);
    if (window._routeStoreSet) await window._routeStoreSet(currentProjectId || "default", title, text);
    const prev = flyPaths.findIndex(p => p.title === title);
    if (prev >= 0) flyPaths.splice(prev, 1);
    await ensureDrawnRouteFlyPath();
    if (!flyPaths.some(p => p.title === title)) {
      // routeStore 未初期化時のフォールバック: blob URL の一時登録
      const objectUrl = URL.createObjectURL(new Blob([text], { type: "application/geo+json" }));
      flyPaths.push({ title, url: objectUrl, speed: 30, height: 0, pitch: -10, loop: false, step: 100, view: "camera" });
    }
    const entry = flyPaths.find(p => p.title === title);
    if (entry) {
      if (num(options.speed) > 0) entry.speed = num(options.speed);
      if (num(options.height) !== undefined) entry.height = num(options.height);
      if (num(options.pitch) !== undefined) entry.pitch = num(options.pitch);
      if (num(options.step) > 0) entry.step = num(options.step);
      if (options.loop !== undefined) entry.loop = !!options.loop;
      if (options.view !== undefined) entry.view = /^(center|chase|follow|3rd|third)$/i.test(String(options.view)) ? "center" : "camera";
    }
    renderFlyPathSelect();
    return { ok: !!entry, name: title };
  },
  // AI flyRoute ツール用: 地点列(A→B・経由地)から飛行ルートを自動生成する。
  // 地名(query)はジオコーディング・地物名(feature)はvectorSearchで座標解決し、
  // 区間を直線補間した上で地形標高をサンプリングして各点に MSL 高度を焼き込む
  // （山岳部で地形に埋まらないようにするため。サンプリング失敗時は Terrain 基準にフォールバック）
  async flyRoute(waypoints, options = {}) {
    const list = Array.isArray(waypoints) ? waypoints : [];
    if (list.length < 2) return { ok: false, reason: "tooFewWaypoints" };
    // 先頭の参照点は現在のカメラ位置、以降は直前の経由地。同名の遠方地点への誤ヒットを減らす
    const camCarto = Cesium.Cartographic.fromCartesian(viewer.camera.position);
    let refPoint = camCarto ? { latitude: Cesium.Math.toDegrees(camCarto.latitude), longitude: Cesium.Math.toDegrees(camCarto.longitude) } : null;
    const resolved = [];
    for (const wp of list) {
      const point = await resolveFlyRouteWaypoint(wp, options.provider, refPoint);
      resolved.push(point);
      if (point) refPoint = point;
    }
    const failIndex = resolved.findIndex(p => !p);
    if (failIndex >= 0) {
      const wp = list[failIndex] || {};
      return { ok: false, reason: "waypointFailed", index: failIndex, query: String(wp.query || wp.feature || wp.name || failIndex + 1) };
    }
    // 総距離から既定の地上高・速度を決める（短距離=低空低速、長距離=高空高速）。
    // options.agl / options.speed の明示指定があればそちらを優先する
    const totalDistance = flyPathRouteDistance(resolved.map(r => [r.longitude, r.latitude]));
    const autoProfile = flyRouteAutoProfile(totalDistance);
    const defaultAgl = Number.isFinite(Number(options.agl)) ? Number(options.agl) : autoProfile.agl;
    const speed = Number.isFinite(Number(options.speed)) ? Number(options.speed) : autoProfile.speed;
    for (const point of resolved) if (!Number.isFinite(point.agl)) point.agl = defaultAgl;
    let spacing = Number.isFinite(Number(options.spacing)) && Number(options.spacing) > 0 ? Number(options.spacing) : 200;
    let dense = densifyFlyRoutePoints(resolved, spacing);
    if (dense.length > 800) {
      spacing = spacing * dense.length / 800;
      dense = densifyFlyRoutePoints(resolved, spacing);
    }
    const terrain = await sampleRouteTerrain(dense, totalDistance);
    // 欠損点は両隣の有効値を線形補間して埋める（隣接値コピーだと高度が階段状に変化するため）。
    // 先頭の欠損は最寄りの有効値、末尾の欠損も同様にする
    {
      const validIdx = [];
      for (let i = 0; i < terrain.length; i++) if (Number.isFinite(terrain[i])) validIdx.push(i);
      for (let k = 0; k + 1 < validIdx.length; k++) {
        const a = validIdx[k];
        const b = validIdx[k + 1];
        for (let i = a + 1; i < b; i++) {
          terrain[i] = terrain[a] + (terrain[b] - terrain[a]) * (i - a) / (b - a);
        }
      }
      if (validIdx.length) {
        for (let i = 0; i < validIdx[0]; i++) terrain[i] = terrain[validIdx[0]];
        for (let i = validIdx[validIdx.length - 1] + 1; i < terrain.length; i++) terrain[i] = terrain[validIdx[validIdx.length - 1]];
      }
    }
    const msl = terrain.some(h => Number.isFinite(h));
    const coordinates = dense.map((p, i) => {
      const alt = msl ? (Number.isFinite(terrain[i]) ? terrain[i] : 0) + p.agl : p.agl;
      return [Number(p.longitude.toFixed(6)), Number(p.latitude.toFixed(6)), Math.round(alt * 10) / 10];
    });
    const title = String(options.name || "").trim() || `${resolved[0].label}→${resolved[resolved.length - 1].label}`;
    const geojson = {
      type: "Feature",
      properties: {
        heightReference: msl ? "MSL" : "Terrain",
        heightOffset: 0,
        source: "flyRoute",
        agl: defaultAgl,
        waypoints: resolved.map(r => ({ label: r.label, latitude: r.latitude, longitude: r.longitude })),
      },
      geometry: { type: "LineString", coordinates },
    };
    const added = await window.kasugaiApi.addFlyPath(title, geojson, {
      speed,
      height: options.height,
      pitch: Number.isFinite(Number(options.pitch)) ? Number(options.pitch) : -10,
      loop: options.loop,
      view: options.view,
    });
    if (!added?.ok) return { ok: false, reason: "addFailed" };
    if (options.autoplay !== false) window.kasugaiApi.playFlyPath(added.name);
    return {
      ok: true,
      name: added.name,
      distance: Math.round(totalDistance),
      points: coordinates.length,
      terrainSampled: msl,
      agl: defaultAgl,
      speed,
      waypoints: resolved.map(r => ({ label: r.label, latitude: r.latitude, longitude: r.longitude })),
    };
  },
  listProjects() {
    const select = document.querySelector("#project-select");
    if (!select) return [];
    return [...select.options].map(option => ({ id: option.value, title: option.textContent, selected: option.value === currentProjectId }));
  },
  switchProject(projectId) {
    const select = document.querySelector("#project-select");
    if (!select) return false;
    const exists = [...select.options].some(option => option.value === projectId);
    if (!exists) return false;
    select.value = projectId;
    select.dispatchEvent(new Event("change"));
    return true;
  },
  getInspectorText() {
    return document.querySelector("#inspector-input")?.value || "";
  },
  applyInspector(text) {
    const input = document.querySelector("#inspector-input");
    if (!input || typeof text !== "string") return false;
    input.value = text;
    document.querySelector("#apply-inspector")?.click();
    return true;
  },
  // QGIS ライブ連携: /api/command の liveSync プッシュで即時反映(#62)
  liveSync(args = {}) {
    return liveUpdate(args);
  },
  liveSyncStatus() {
    return liveStatus();
  },
  // QGIS ライブ連携: カメラ追従・オンデマンド地物追加
  liveSetFollow(on) {
    return liveSetFollow(on);
  },
  liveIsFollowing() {
    return liveIsFollowing();
  },
  async liveAddQgisLayer(title) {
    return addLiveQgisLayer(title);
  },
  exportInspector() {
    const button = document.querySelector("#export-inspector");
    if (!button) return false;
    button.click();
    return true;
  },
  checkUpdate() {
    document.querySelector("#check-update")?.click();
    return true;
  },
  installUpdate() {
    const button = document.querySelector("#install-update");
    if (!button || button.hidden) return false;
    button.click();
    return true;
  },
  shutdownApp() {
    const button = document.querySelector("#shutdown-app");
    if (!button) return false;
    button.click();
    return true;
  },
  toggleDrawMode() {
    const button = document.querySelector("#draw-mode-toggle");
    if (!button) return { ok: false };
    button.click();
    return { ok: true, drawModeActive };
  },
  vectorSearch(query) {
    if (!vectorSearchData || !query) return [];
    const q = String(query).toLowerCase();
    const results = [];
    const source = vectorSearchData.all;
    if (!source) return results;
    for (const attr of source.attributes || []) {
      for (const val of source.valuesByAttr[attr] || []) {
        if (!(String(val) + " " + String(attr)).toLowerCase().includes(q)) continue;
        const pos = source.featureByAttr?.[attr]?.[val] || null;
        results.push({ attr, value: val, latitude: pos?.lat ?? null, longitude: pos?.lng ?? null, layerId: pos?.layerId ?? null });
        if (results.length >= 20) return results;
      }
    }
    return results;
  },
  getShareUrl() {
    const c = Cesium.Cartographic.fromCartesian(viewer.camera.position);
    if (!c) return null;
    const lat = c.latitude * 180 / Math.PI;
    const height = c.height;
    return buildViewUrl({
      latitude: lat,
      longitude: c.longitude * 180 / Math.PI,
      height,
      pitch: viewer.camera.pitch * 180 / Math.PI,
      heading: viewer.camera.heading * 180 / Math.PI,
    }, {
      kascUrl: currentKascUrl || undefined,
      projectId: currentKascUrl ? undefined : currentProjectId,
    });
  },
  // 任意の座標・視点の共有URLを組み立てる。省略した引数は現在視点を使う。
  // 資料の各節に視点別パーマリンクを埋め込む用途向け
  buildShareUrl({ latitude, longitude, height, pitch, heading, project } = {}) {
    const c = Cesium.Cartographic.fromCartesian(viewer.camera.position);
    const current = c ? {
      longitude: c.longitude * 180 / Math.PI,
      latitude: c.latitude * 180 / Math.PI,
      height: c.height,
      pitch: viewer.camera.pitch * 180 / Math.PI,
      heading: viewer.camera.heading * 180 / Math.PI,
    } : {};
    const pick = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
    const lon = pick(longitude, current.longitude);
    const lat = pick(latitude, current.latitude);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    const h = pick(height, current.height);
    return buildViewUrl({
      latitude: lat,
      longitude: lon,
      height: h,
      pitch: pick(pitch, current.pitch),
      heading: pick(heading, current.heading),
    }, {
      projectId: (typeof project === "string" && project) ? project : (currentKascUrl ? undefined : currentProjectId),
      kascUrl: (typeof project === "string" && project) ? undefined : (currentKascUrl || undefined),
    });
  },
  // エージェント生成の資料（Markdown/HTML）をモーダル表示する
  showReport(args = {}) {
    showReportModal(args);
    return { ok: true };
  },
  // ベクター系レイヤーを .kasc 行として末尾へ追記し即時適用する。
  // type: geojson/layer/geoparquet/flatgeobuf/gpkg/duckdb(target は URL) / sql・ogrsql(target は SELECT 文)
  addLayer(title, target, { type = "geojson", options = "" } = {}) {
    const input = document.querySelector("#inspector-input");
    const urlTypes = new Set(["geojson", "layer", "geoparquet", "parquet", "flatgeobuf", "fgb", "gpkg", "geopackage", "duckdb", "kml", "kmz", "wfs", "shp", "shapefile", "csv", "tsv", "image", "model", "geotiff", "cog", "tiff", "geojsonseq", "fgseq"]);
    const clean = value => String(value || "").replace(/[\r\n]+/g, " ").trim();
    title = clean(title); target = clean(target); options = clean(options);
    if (!title || !target || !input) return false;
    if (!urlTypes.has(type) && type !== "sql" && type !== "ogrsql") return false;
    // URL系は「タイトル|URL|出典|オプション」の形式のため、options 指定時は
    // 出典スロットを空で埋める(出典は options 側の attr= で指定できる)
    const line = `${type}:${title}|${target}${urlTypes.has(type) && options ? "|" : ""}${options ? `|${options}` : ""}`;
    input.value = input.value.replace(/\s*$/, "") + `\n${line}\n`;
    document.querySelector("#apply-inspector")?.click();
    return true;
  },
  addGeoJsonLayer(title, url) {
    // サンドボックスブリッジはメソッドを detach して呼ぶため this は使わない
    return window.kasugaiApi.addLayer(title, url);
  },
  getGoogleApiKey() {
    try { return localStorage.getItem("googleApiKey") || ""; } catch (e) { return ""; }
  },
  getGoogleMapsApiKey() {
    try { return localStorage.getItem("googleMapsApiKey") || ""; } catch (e) { return ""; }
  },
  // Web サービス API 用キー（googleMapsWsApiKey 優先・無ければ Maps キー）
  getGoogleMapsWsApiKey() {
    return getMapsWsKey();
  },
  getGeminiModel() {
    try { return localStorage.getItem("googleGeminiModel") || "gemini-3.1-flash-lite"; } catch (e) { return "gemini-3.1-flash-lite"; }
  },
  getViewer() { return viewer; },
  getCesium() { return Cesium; },
  _plugins: [],
  _events: {},
  isReady: false,
  on(event, handler) {
    if (!this._events[event]) this._events[event] = [];
    this._events[event].push(handler);
    if (event === "ready" && this.isReady) { try { handler(this); } catch (e) { console.error(e); } }
  },
  off(event, handler) {
    if (!this._events[event]) return;
    const idx = this._events[event].indexOf(handler);
    if (idx >= 0) this._events[event].splice(idx, 1);
  },
  emit(event, payload) {
    (this._events[event] || []).slice().forEach(h => { try { h(payload); } catch (e) { console.error(e); } });
  },
  registerPlugin(meta) {
    this._plugins.push(meta);
    this.emit("plugin-registered", meta);
    console.log("[kasugaiApi] プラグイン登録:", meta.id || meta.name);
  },
  // プラグインの登録解除。meta.dispose() があれば呼び出してリソース/イベントを解放する
  unregisterPlugin(id) {
    for (let i = this._plugins.length - 1; i >= 0; i--) {
      const meta = this._plugins[i];
      if (!meta || meta.id !== id) continue;
      this._plugins.splice(i, 1);
      try { meta.dispose?.(); } catch (e) { console.error(e); }
    }
    // プラグインが登録したユーザーパネル（registerPanel）も撤去する
    try { this.removePluginPanels?.(id); } catch (e) { console.error(e); }
    this.emit("plugin-unregistered", { id });
  },
  getPlugins() { return this._plugins; },
  // インスペクタの plugin: 行で宣言されたプラグイン仕様（plugin-loader が読む）
  getInspectorPlugins() {
    return inspectorPluginSpecs.map(spec => ({ ...spec, options: { ...spec.options } }));
  },
  // plugin: id | url= の解決等で plugin-loader から使う
  // （canvas_data/ 等の相対パス → .kasc 基準 URL）
  resolveProjectUrl,
  async registerPluginLayer(config, pluginId) {
    return await registerPluginLayer(config, pluginId);
  },
  getPluginDataSource(idOrPluginId) {
    const item = findPluginLayer(idOrPluginId);
    return item ? item.dataSource : null;
  },
  async setPluginLayerData(idOrPluginId, geojson) {
    const item = findPluginLayer(idOrPluginId);
    const data = normalizeGeoJsonInput(geojson);
    if (!item || item.type !== "geojson" || !data) return false;
    item.data = data;
    await refreshLayers();
    return true;
  },
  async removePluginLayer(idOrPluginId) {
    const item = findPluginLayer(idOrPluginId);
    if (!item) return false;
    removePluginLayer(item);
    renderLayerList();
    await refreshLayers();
    return true;
  },
  // 外部URLからテキスト/JSON/CSV等を取得する。
  // ローカルサーバー版では /api/fetch プロキシ経由（CORS不要）・それ以外は直接fetch（CORS前提）
  async fetchData(url, { maxChars = 400000 } = {}) {
    const target = String(url || "");
    if (!/^https?:\/\//i.test(target)) throw new Error(t("error.invalidUrl"));
    const useProxy = hasBackendFeature("fetchProxy") && isFetchProxyTarget(target);
    const response = await fetch(useProxy ? `${backendUrl("/api/fetch")}?url=${encodeURIComponent(target)}` : target, useProxy ? {} : { mode: "cors" });
    const contentType = response.headers.get("content-type") || "";
    const text = await response.text();
    return { status: response.status, contentType, truncated: text.length > maxChars, text: text.slice(0, maxChars) };
  },
  // 読み込み済みレイヤーの地物を GeoJSON で返す（データ加工の入力用）
  getLayerGeoJson(idOrTitle) {
    return getLayerGeoJson(idOrTitle);
  },
  // 非表示・未描画レイヤーの地物も必要に応じてロードして返す。
  // getLayerGeoJson は描画済みソース同期参照、こちらはデータ加工プラグイン向けの
  // async 読込面。geojson: 等の全件読み込み系は vectorSourceCache を再利用し、
  // クエリ系は現在のレイヤー条件でローダーを実行する（描画は行わない）
  async loadLayerGeoJson(idOrTitle) {
    const current = getLayerGeoJson(idOrTitle);
    if (current) return current;
    const item = getOrderedLayerItems().find(layer => layer.id === idOrTitle || layer.title === idOrTitle);
    if (!item || (!item.url && !item.data && !item.query)) return null;
    if (item.type !== "geojson" && item.type !== "layer" && !vectorDecoders.has(item.type)) return null;
    return await loadVectorSourceCached(item, vectorDecoders.get(item.type));
  },
  // where= 適用後の「表示中」地物のみを返す(フィルタUIの表示実態同期用)
  getLayerFilteredGeoJson(idOrTitle) {
    return getLayerFilteredGeoJson(idOrTitle);
  },
  // レイヤーをファイルとしてダウンロード出力する（geo-tools.js。
  // format: geojson/csv/tsv/kml/fgb/shp）
  exportLayer(idOrTitle, format) {
    return geoTools ? geoTools.exportLayer(idOrTitle, format) : { ok: false };
  },
  // ---- 計測・断面・見通しツール（geo-tools.js。座標は [[lng,lat],...] 形式）----
  measureDistance(coords) {
    return geoTools ? geoTools.measureDistance(coords) : { ok: false };
  },
  measureArea(coords) {
    return geoTools ? geoTools.measureArea(coords) : { ok: false };
  },
  measureBearing(from, to) {
    return geoTools ? geoTools.measureBearing(from, to) : { ok: false };
  },
  async elevationProfile(coords, samples) {
    return geoTools ? await geoTools.elevationProfile(coords, samples) : { ok: false };
  },
  async lineOfSight(from, to, opts) {
    return geoTools ? await geoTools.lineOfSight(from, to, opts) : { ok: false };
  },
  // 観測点 from からの可視範囲（viewshed）。opts: radiusMeters/azimuths/
  // samples/observerHeight/targetHeight/include3d（Cesium のみ実装）
  async viewshed(from, opts) {
    return geoTools?.viewshed ? await geoTools.viewshed(from, opts) : { ok: false, reason: "unsupported" };
  },
  setGraticule(on) {
    if (geoTools) geoTools.setGraticule(on);
    return true;
  },
  // 空間選択・ポリゴン内集計・バッファ（geo-tools.js。region は GeoJSON Polygon
  // /{bbox:[w,s,e,n]}/{center,radiusMeters}。省略時は直近の描画範囲）
  spatialSelect(opts) {
    return geoTools ? geoTools.spatialSelect(opts || {}) : { ok: false };
  },
  aggregateWithin(opts) {
    return geoTools ? geoTools.aggregateWithin(opts || {}) : { ok: false };
  },
  async createBuffer(opts) {
    return geoTools ? await geoTools.createBuffer(opts || {}) : { ok: false };
  },
  // ミニマップ表示の切替(BASEMAPコントロールの #basemap-minimap ボタンと同じ経路)
  setMinimap(on) {
    const cb = document.querySelector("#display-minimap");
    if (!cb) return false;
    cb.checked = !!on;
    cb.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  },
  // GeoJSONオブジェクトを一時レイヤーとして直接表示する
  async addDataLayer(title, geojson) {
    const item = await registerDataLayer(title, geojson);
    return item ? { id: item.id, title: item.title } : null;
  },
  async removeDataLayer(idOrTitle) {
    return await unregisterDataLayer(idOrTitle);
  },
  // ---- canvas_data/(旧 canvas_data/)ファイル（ローカルサーバー版のみ・fileWrite 能力）----
  // データフォルダ内のファイル一覧を {name,size,modified}[] で返す。
  // 配列の .dataDir に実際のフォルダ名(canvas_data または旧 DATA)を付ける
  async listDataFiles() {
    if (!hasBackendFeature("fileWrite")) return [];
    const project = currentProjectId || "default";
    const response = await fetch(backendUrl(`/api/files?project=${encodeURIComponent(project)}`), { cache: "no-store" });
    if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);
    const data = await response.json().catch(() => ({}));
    const files = Array.isArray(data?.files) ? data.files : [];
    files.dataDir = data?.dataDir || "canvas_data";
    return files;
  },
  // content: string / Blob / ArrayBuffer を canvas_data/<name> へ書き込む（サブフォルダ可）
  async saveDataFile(name, content) {
    if (!hasBackendFeature("fileWrite")) return { ok: false, error: "fileWrite はローカルサーバー版のみで利用できます" };
    const project = currentProjectId || "default";
    const rel = String(name || "").split("/").filter(Boolean).map(encodeURIComponent).join("/");
    if (!rel) return { ok: false, error: "name is required" };
    const response = await fetch(backendUrl(`/api/files/${encodeURIComponent(project)}/${rel}`), { method: "PUT", body: content });
    if (!response.ok) return { ok: false, error: await response.text() || `HTTP ${response.status}` };
    const data = await response.json().catch(() => ({}));
    return { ok: true, name, dir: data?.dataDir || "canvas_data" };
  },
  async deleteDataFile(name) {
    if (!hasBackendFeature("fileWrite")) return { ok: false, error: "fileWrite はローカルサーバー版のみで利用できます" };
    const project = currentProjectId || "default";
    const rel = String(name || "").split("/").filter(Boolean).map(encodeURIComponent).join("/");
    if (!rel) return { ok: false, error: "name is required" };
    const response = await fetch(backendUrl(`/api/files/${encodeURIComponent(project)}/${rel}`), { method: "DELETE" });
    if (!response.ok) return { ok: false, error: await response.text() || `HTTP ${response.status}` };
    return { ok: true, name };
  },
  // ---- MCP サーバー（Box 等・データソース接続基盤）----
  // E2E 検証・プラグインからも操作できるよう公開面に置く
  mcp: {
    listServers: () => listMcpServers(),
    upsertServer: entry => upsertMcpServer(entry),
    removeServer: key => removeMcpServer(key),
    connect: key => connectMcpServer(key),
    disconnect: key => disconnectMcpServer(key),
    runtime: key => mcpRuntime(key),
    declarations: () => mcpDeclarations(),
    call: (key, tool, args) => callMcpTool(key, tool, args),
  },
  // チャットツールを直接実行する（E2E 検証用）
  async executeChatTool(name, args = {}) {
    return await executeChatTool(name, args);
  },
  // ---- ストレージプラグイン（IndexedDB・ブラウザローカル）----
  async listStoragePlugins() {
    return (await pluginStore.list()).map(({ code, ...meta }) => meta);
  },
  async getStoragePlugin(id) {
    return await pluginStore.get(id);
  },
  async saveStoragePlugin(record) {
    if (!record || typeof record.id !== "string" || !record.id.trim()) return { ok: false, error: "id is required" };
    if (typeof record.code !== "string" || !record.code.trim()) return { ok: false, error: "code is required" };
    const id = record.id.trim();
    const prev = await pluginStore.get(id);
    const next = {
      id,
      name: String(record.name || prev?.name || id),
      version: String(record.version || prev?.version || "0.1.0"),
      description: String(record.description ?? prev?.description ?? ""),
      layer: record.layer !== undefined ? record.layer : (prev?.layer ?? null),
      code: record.code,
      enabled: record.enabled !== undefined ? !!record.enabled : (prev?.enabled ?? true),
      updatedAt: Date.now(),
      lastError: "",
    };
    try {
      await pluginStore.put(next);
    } catch (error) {
      return { ok: false, error: String(error && error.message || error) };
    }
    // 有効なら即時（再）読み込み。失敗理由は lastError に保存され呼び出し側にも返る
    let loadResult = { ok: true, skipped: true };
    if (next.enabled && window.kasugaiPluginLoader?.load) {
      loadResult = await window.kasugaiPluginLoader.load(id);
    }
    this.emit("storage-plugins-changed", {});
    return { ok: true, id, loaded: !!loadResult.ok && !loadResult.skipped, loadError: loadResult.error || null };
  },
  async removeStoragePlugin(id) {
    const record = await pluginStore.get(id);
    if (!record) return false;
    try { await window.kasugaiPluginLoader?.unload(id); } catch (e) { /* ignore */ }
    await pluginStore.remove(id);
    this.emit("storage-plugins-changed", {});
    return true;
  },
  async setStoragePluginEnabled(id, enabled) {
    const record = await pluginStore.get(id);
    if (!record) return false;
    record.enabled = !!enabled;
    record.updatedAt = Date.now();
    await pluginStore.put(record);
    if (enabled) {
      await window.kasugaiPluginLoader?.load(id);
    } else {
      await window.kasugaiPluginLoader?.unload(id);
    }
    this.emit("storage-plugins-changed", {});
    return true;
  },
  async setStoragePluginError(id, message) {
    await pluginStore.setError(id, message);
    this.emit("storage-plugins-changed", {});
  },
  // ---- 汎用 UI ブリッジ（上部の UI_* / uiBridge* ヘルパー参照）----
  // アプリ内の操作要素を列挙する。filter は target/label の部分一致
  listUiControls: sharedListUiControls,
  // 任意の UI 要素を click/set/get で操作する。set は実ユーザー操作と同じく
  // input→change イベントを発火させるため、設定保存・再描画も通常通り走る
  controlUi: sharedControlUi,
  getCapabilities() {
    // バックエンドの能力情報。静的配信のみの環境では null
    return getBackendCapabilities() ? { ...getBackendCapabilities() } : null;
  },
  // IndexedDBのストレージプラグインを配布用 PLUGIN/ へ昇格させる（ローカルサーバー版のみ）
  async publishStoragePlugin(id) {
    if (!hasBackendFeature("pluginWrite")) {
      return { error: "pluginWrite はローカルサーバー版のみで利用できます" };
    }
    const record = await pluginStore.get(id);
    if (!record) return { error: `plugin '${id}' not found` };
    try {
      const response = await fetch(backendUrl("/api/plugins"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: record.id,
          name: record.name,
          version: record.version,
          description: record.description,
          layer: record.layer,
          code: record.code,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) return { error: data.error || `publish failed (${response.status})` };
      return { ok: true };
    } catch (error) {
      return { error: String(error && error.message || error) };
    }
  },
  getAuth() { return window.kasugaiAuth || null; },
};

// 全エンジン共通の Lizmap 連携ボタン。.kasc インスペクターへ変換結果を
// 載せるだけなので、2D プレイヤーと同じ shared UI を Cesium でも使う
installLizmapSettingsTab(window.kasugaiApi, { engine: "cesium" });

// ---- プラグインパネル（ユーザーパネル追加機構）----
// プラグインは registerPanel({id,title,icon,after,onInit,onShow,onHide}) で
// パネルタブへ独自セクションを追加できる。plugin-loader が pluginId を
// スタンプした scoped api を渡すため、unregisterPlugin で自動撤去される
attachPanelApi(window.kasugaiApi, createPanelHost({
  nav: document.querySelector(".panel-tabs"),
  panels: document.querySelector(".control-panel"),
  mode: "sections",
}));
// プラグインパネル内のレイヤ表示向けビルダ（shared/layer-view.js）。
// 独自描画は listLayers()/layers-changed/setLayerVisible/focusLayer を直接利用する
window.kasugaiApi.renderLayerView = (container, opts = {}) => renderLayerView(container, window.kasugaiApi.listLayers(), { api: window.kasugaiApi, ...opts });
window.kasugaiApi.bindLayerView = (container, opts = {}) => bindLayerView(container, window.kasugaiApi, opts);

window.addEventListener("popstate", applyUrlCamera);
window.addEventListener("hashchange", applyUrlCamera);

window.addEventListener("pagehide", () => {
  try {
    sessionStorage.setItem("lastCameraSearch", window.location.search + window.location.hash);
  } catch (e) {}
});

(async () => {
  // index.html 同階層の ui.config.json で UI 機能の表示/初期値をカスタマイズ。
  // setupEvents 済み・プロジェクト読込前のこの位置で適用する(非表示指定が
  // 初期描画に反映され、defaults の change 発火が各ハンドラへ同期する)
  try { await initUiConfig(); } catch (e) { console.warn("[ui-config]", e); }
  await detectBackend();
  // MCP 接続基盤の初期化。capabilities 確定後に行い、mcpProxy の有無で
  // 直叩き→プロキシのフォールバック可否を決める。Box の OAuth 戻りがあればここで処理し、
  // 有効な MCP サーバーへはバックグラウンドで接続する（ツール一覧を activeChatTools へ合成）
  initMcp({ hasProxy: () => hasBackendFeature("mcpProxy") });
  initBoxAuth();
  try {
    const boxResult = await handleBoxRedirect();
    if (boxResult === "done") console.log("[mcp] Box OAuth 接続が完了しました");
  } catch (e) { console.error(e); }
  void connectEnabledMcpServers();
  // 起動時の QGIS Live 自動接続（manageBackend:false のため startAiBackend 経由では
  // 呼ばれないので、ここで同じ順序（connectEnabledMcpServers 直後）で呼ぶ）
  void autoConnectQgis();
  if (mcpBrowserBridgeEnabled()) startMcpBrowserBridge();
  updateAppPanelVisibility();
  // capabilities 確定後に Copilot/Devin 選択肢の可否を再評価する（アプリ版のみ表示）
  updateBridgeProviderOptions();
  resyncProviderSelect();
  // capabilities 取得後に既定エージェントエンドポイントを反映するため再評価する
  updateChatPanelVisibility();
  try { await loadProjects(); } catch (e) { console.error(e); }
  try { switchRestore = matchSessionState(); } catch (e) {}
  // ?kasc=local / localfs:// — File System Access API でローカルフォルダを直読みする
  // （shared/kasc.js のプレイヤー系と同じ入口。fetch シムで canvas_data/ 等の相対参照も通す）
  try {
    const kascParam = urlParams.get("kasc");
    if (kascParam && (kascParam === "local" || kascParam === "localfs" || /^localfs:/i.test(kascParam))) {
      const lf = await import("../shared/localfs.js");
      if (kascParam === "local" || kascParam === "localfs") {
        currentKascUrl = await lf.openLocalKascUrl();
      } else {
        await lf.pickProjectDir();
        lf.installFetchShim();
        currentKascUrl = kascParam;
      }
      if (currentKascUrl) {
        currentProjectId = decodeURIComponent(new URL(currentKascUrl).pathname.split("/").pop() || "")
          .replace(/\.kasc$/i, "") || "kasc";
      }
    }
  } catch (e) { console.error("localfs の初期化に失敗:", e); }
  try { await loadInspectorConfig(); } catch (e) { console.error(e); }
  // 他エンジンからの切替時、同一プロジェクトなら引き継がれたレイヤ状態
  // (各レイヤの可視性・テーマ選択)を適用する。インスペクタ差分は
  // loadInspectorConfig の初期テキストへ反映済み
  try {
    const st = switchRestore;
    switchRestore = null;
    if (st) {
      const items = getOrderedLayerItems();
      // 正典の可視性キーは listLayers の title。sourceTitle(グループ/名前
      // の完全形)優先で照合する（葉名一意は共有ヘルパー側で処理）
      applySessionState(st, {
        entries: items, themeSelect: document.querySelector("#theme-select"),
        getTitle: i => i.sourceTitle || (i.group ? `${i.group}/${i.title}` : i.title),
        getVisible: i => !!i.visible,
        setVisible: (item, on) => {
          item.visible = on;
          if (on && item.exclusiveGroup) {
            for (const other of items) {
              if (other !== item && other.group === item.group && other.exclusiveGroup) other.visible = false;
            }
          }
        },
        rerender: () => { renderLayerList(); refreshLayers(); },
      });
    }
  } catch (e) { console.error(e); }
  try { await ensureDrawnRouteFlyPath(); } catch (e) { console.error(e); }
  try { await loadUpdateInfo(); } catch (e) { console.error(e); }
  // リモートコマンド経路(local ティアのみ): 外部プロセスが /api/command に POST した
  // コマンドをロングポーリングで受信し、チャットツールと同じ経路(executeChatTool)で実行する。
  // 実行結果は /api/command/results へ返す。破壊的操作はチャット同様確認ダイアログが出る
  startRemoteCommandLoop();
  // アプリ版自身（同一オリジン＋remoteCommand 経路あり）では「アプリで開く」の
  // 意味がないため、リモートプロジェクト(?kasc=/外部URL記憶)を開いている時だけ
  // 「アプリへ取り込み」ボタンへ振り替える。ローカルプロジェクトでは非表示
  {
    const openInAppBtn = document.querySelector("#open-in-app");
    if (openInAppBtn && backendBaseUrl() === "" && hasBackendFeature("remoteCommand")) {
      const cur = new URLSearchParams(location.search);
      const remote = cur.get("kasc") || rememberedKascUrl(cur.get("project") || "");
      if (remote) {
        openInAppBtn.dataset.mode = "import";
        openInAppBtn.title = t("app.importRemote");
        openInAppBtn.setAttribute("aria-label", t("app.importRemote"));
      } else {
        openInAppBtn.style.display = "none";
      }
    }
  }
  // 「CDN版で開く」はアプリ版(同一オリジン＋remoteCommand)かつ
  // URL 化できるプロジェクトのみ表示。CDN 上では自分自身への遷移なので不要
  {
    const openInWebBtn = document.querySelector("#open-in-web");
    if (openInWebBtn) {
      const cur = new URLSearchParams(location.search);
      const localfs = /^localfs:/i.test(currentKascUrl || "")
        || /^(local|localfs)/i.test(cur.get("kasc") || "");
      if (backendBaseUrl() !== "" || !hasBackendFeature("remoteCommand") || localfs) {
        openInWebBtn.style.display = "none";
      }
    }
  }
  // ブラウザ連携（管理→その他）: Chrome/Edge の LNA ポリシー事前許可を
  // /api/browser/lna で適用・解除する。アプリ版のみ表示
  {
    const section = document.querySelector("#browser-link-section");
    if (section && backendBaseUrl() === "" && hasBackendFeature("remoteCommand")) {
      section.hidden = false;
      const statusEl = document.querySelector("#browser-lna-status");
      const msgEl = document.querySelector("#browser-lna-msg");
      const render = (d) => {
        if (!d || !d.ok) { if (statusEl) statusEl.textContent = "-"; return; }
        const b = d.browsers || {};
        const fmt = (x) => !x?.installed ? t("browser.lnaNotInstalled")
          : (x.granted ? t("browser.lnaGranted") : t("browser.lnaNotGranted"));
        if (statusEl) statusEl.textContent = `Chrome: ${fmt(b.chrome)} / Edge: ${fmt(b.edge)}`;
      };
      const call = async (method) => {
        if (msgEl) msgEl.textContent = "";
        try {
          const d = await fetch("/api/browser/lna", { method }).then(r => r.json());
          render(d);
          if (d?.changed && msgEl) msgEl.textContent = t("browser.lnaRestart");
        } catch (e) {
          if (msgEl) msgEl.textContent = String(e?.message || e);
        }
      };
      document.querySelector("#browser-lna-apply")?.addEventListener("click", () => void call("POST"));
      document.querySelector("#browser-lna-remove")?.addEventListener("click", () => void call("DELETE"));
      void fetch("/api/browser/lna").then(r => r.json()).then(render).catch(() => {});
    }
  }
  resolvingInitialCamera = true;
  const initialCamera = await resolveInitialCamera();
  // 解決待ち(ipapi fetch)の間に API/ユーザーが視点を変えた場合は、
  // 遅れて届いた初期カメラで上書きしない(?kasc= 読込後の flyTo 潰し防止)
  // live follow 有効中も初期カメラで上書きしない。URL ハッシュ書戻しが
  // Cesium デフォルト位置(-82.5等)を載せた直後だと、ハッシュ優先の
  // 初期カメラ解決が追従位置を打ち消してしまうため
  const skipInitialCamera = cameraTouchedWhileResolving || liveIsFollowing();
  resolvingInitialCamera = false;
  // 前回のカメラ位置は起動直後に即セット済み。URLの座標が変わっていればそこからFLYTOする
  if (hasLastCamera && lastCameraSearch !== initialCameraSource) {
    if (initialCamera && !skipInitialCamera) flyTo(initialCamera);      // 前回の位置から新しいURLへGoogle Earth風にFLYTO
  } else {
    if (initialCamera && !skipInitialCamera) flyTo(initialCamera, 0);   // 履歴がない or 同じURL
  }
  // URL ディープリンク(view=/feature=/where=)を適用(#124)。初期カメラ位置と
  // エンジン切替の引継ぎ状態より後に適用し、view= の cam=/feature= のズームと
  // フィルタが最終状態になるようにする
  try { await applyUrlDeepLink(); } catch (e) { console.error(e); }
  // live follow ではプロジェクト読込中に処理済みとなった /live/state と
  // 同じキーのまま初期カメラが後勝ちすることがある。初期化完了時点で
  // 追従キーをリセットし、QGIS キャンバス状態を必ず最終適用させる。
  liveRefreshFollow();
  // 起動時にロードを保留した viewport クエリレイヤーのフォールバック。
  // カメラが一度も動かない開始状態では moveEnd が発火しないためここで促す。
  // アニメーション飛行中なら到着時の moveEnd に任せ、中途の表示範囲での
  // 無駄なクエリを避ける
  // 起動時にロードを保留した viewport クエリレイヤーの最終フォールバック。
  // 通常は最初のカメラ停止(scheduleViewportRefresh)で確定・ロードされるが、
  // カメラが一度も動かない開始状態や live follow の初回位置が届かない
  // 場合は停止イベントが来ないため、遅延タイマーで強制的に確定させる
  setTimeout(() => {
    if (!initialCameraSettling) return;
    initialCameraSettling = false;
    void refreshViewportLayers();
  }, 6000);
  renderPresets();
  window.kasugaiApi.isReady = true;
  window.kasugaiApi.emit("ready");
  // カレント状態ファイル(Cesium規約)へ現在値を反映する(変化イベント駆動)
  bindSessionState("cesium");
})();

// ?follow[=<base>] → geo_webview の /live/state をポーリングして QGIS キャンバスに追従
// (shared/live.js の live セッションへ統合。QGIS 側の中心/縮尺/回転だけを反映し、
//  現在の pitch は保持する「2D QGIS ↔ 3D Cesium リンクビュー」。
//  ?follow=top で従来の真俯瞰固定)
configureFollow({
  apply: (s, { topdown }) => {
    liveFollowCameraApplied = true;
    // follow 適用は「ユーザー/外部が視点を動かした」と同じ扱いにし、
    // 遅れて解決する初期カメラ(ipapi 等)で上書きされないようにする
    if (resolvingInitialCamera) cameraTouchedWhileResolving = true;
    let pitchDeg = topdown ? -90 : viewer.camera.pitch * 180 / Math.PI;
    // アプリ本体は 3D 操作時に pitch<-85° を moveEnd で -84.99° へ矯正する。
    // live follow が矯正前の pitch で位置を逆算すると、直後の矯正でカメラ
    // 位置だけ残り画面中央が前方へ跳ぶ。逆算時点で同じピッチへ揃え、
    // 矯正による中心ずれが発生しないようにする(live follow 経路のみ)。
    if (!topdown && viewer.scene.screenSpaceCameraController.enableTilt && pitchDeg < -85) {
      pitchDeg = -84.99;
    }
    const headingDeg = -(s.rotation || 0);
    // QGIS の lon/lat は2D画面中央の地表位置。傾斜ビューでカメラ空中位置へ
    // そのまま置くと画面中央が前方へ跳ぶため、現在 pitch を保ったまま
    // 地表注視点から heading 逆方向へ退いたカメラ位置へ逆算する。
    // zoom から得る高さは中心視線距離として扱う(垂直高ではない)。
    let slant = typeof s.zoom === "number"
      ? zoomToCamHeightView(s.lat, s.zoom, viewer.canvas.clientHeight, Cesium.Math.toDegrees(viewer.camera.frustum.fovy))
      : undefined;
    // canvas 未サイズ(clientHeight=0)等でズーム換算できない初期状態でも、
    // 現在の中心視線距離をフォールバックにして中心だけは追従させる
    if (!Number.isFinite(slant)) {
      const h = Cesium.Cartographic.fromCartesian(viewer.camera.position)?.height;
      const cosT = Math.cos(Math.max(0, Math.min(89.9, pitchDeg + 90)) * Math.PI / 180);
      if (Number.isFinite(h) && cosT > 1e-6) slant = h / cosT;
    }
    if (!Number.isFinite(slant)) return;
    const applyCam = cam => {
      viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(cam.longitude, cam.latitude, cam.height),
        orientation: {
          heading: Cesium.Math.toRadians(headingDeg),
          pitch: Cesium.Math.toRadians(pitchDeg),
          roll: 0,
        },
      });
    };
    // 球面近似の初期解を置いた後、Cesium の楕円体ピックで画面中央を実測し、
    // 目標地表点との残差を仮想注視点へ戻す固定点反復で補正する。
    // 同一タスク内で完了するため画面には最終位置だけが現れる。
    let aimLat = s.lat, aimLon = s.lon;
    for (let i = 0; i < 3; i++) {
      const cam = camFromGroundTargetLive(
        { latitude: aimLat, longitude: aimLon }, pitchDeg, headingDeg, slant);
      applyCam(cam);
      if (viewer.canvas.clientWidth < 2 || viewer.canvas.clientHeight < 2) break;
      const pick = viewer.camera.pickEllipsoid(
        new Cesium.Cartesian2(viewer.canvas.clientWidth / 2, viewer.canvas.clientHeight / 2),
        Cesium.Ellipsoid.WGS84);
      if (!pick) break;
      const pc = Cesium.Cartographic.fromCartesian(pick);
      const errLat = s.lat - pc.latitude * 180 / Math.PI;
      let errLon = s.lon - pc.longitude * 180 / Math.PI;
      errLon = ((errLon + 540) % 360) - 180;
      if (Math.abs(errLat) < 1e-7 && Math.abs(errLon) < 1e-7) break;
      if (i === 2) break;
      aimLat += errLat;
      aimLon += errLon;
    }
    requestRender();
  },
});

// QGIS Live 接続バッジ(live: 行検出時にレイヤ一覧先頭へ表示。
// 操縦は QGIS 側 geo_webview パネルの Live タブへ集約済み)
mountLivePanel(document.querySelector("#layers-panel"));
