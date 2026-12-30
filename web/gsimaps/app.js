// KASUGAI Canvas — GSI Maps フロント（中間エンジン）
// vendored 地理院地図(gsi-cyberjapan/gsimaps, web/vendor/gsimaps/)を同一オリジン
// iframe として組み込み、.kasc プロジェクトを GSI/Leaflet API 経由で再生する。
// 上流コードは無改変で、制御・変換はすべてこの中間層が担う。
// vendor 実体は配布物に同梱せず CDN 側提供。ローカルに無い環境では
// index.html 先頭の検出スクリプトがホスト版(kasugai-canvas-web)へ転送するため、
// このモジュールが動く時点で vendor iframe は同一オリジンが保証される
//
// .kasc → gsimaps の対応:
//   ベクター系(geojson/gpkg/fgb/parquet/csv/tsv/duckdb/sql) → GeoJSON へ変換し
//     作図リスト(SakuzuListItem)として注入。スタイルは `_`-props へ畳み込み
//   base:/xyz:/wms:/wmts: → 外部タイル(appendOutSideTile)。地理院タイルの
//     ベースは gsimaps 標準ベースマップ(base=)へマップ
//   cam: → #z/lat/lon と setView。theme: → 可視性プリセット
//   非対応(3dtiles 等) → 情報タブへ警告
import {
  loadKascProject, NON_LAYER_TYPES, parseKasc, resolveKascUrl, camToZoom, zoomToCamHeight, heightToViewZoom, viewZoomToHeight, groundCenterFromCam,
  parseUrlView, hasUrlView, writeUrlView, geojsonExtent, splitKascTitle,
  fillThemeSelect, themeShowSet, kascTitleInTheme, rewriteKascVisibility,
  normKascTitle, rewriteKascLineOpt, rewriteKascLineVisibility,
  applyPanelTitle, loadKascBookmarks, downloadKascCamLines, downloadQgisBookmarksXml,
  layerAttribution, loadKascInfoContent,
  resolveDefaultPointStyle, resolveDefaultLineStyle, resolveDefaultPolygonStyle, cssColorAlpha,
  defaultPointRadius, markerSymbolSpec, markerSymbolDivHtml, togeojsonIconSpec, buildWmsTileTemplate, wmsLegendEntries, buildWmtsTileTemplate,
  kascScaleZoomRange, setAllLayerGroupsExpanded, kascOptOn,
  appendGroupedTitleOptions, syncBasemapList, parseKascPluginLine,
} from "../shared/kasc.js";
import { fetchProxyGetUrl, fetchProxyTemplateUrl } from "../shared/backend.js";
import { createKascPortal } from "../shared/portal.js";
import { syncLizmapBasemapButton } from "../shared/lizmap-link.js";
import { compileWhereExpression } from "../shared/where-eval.js";
import { loadVectorItem, isViewportQueryItem } from "../shared/vector-load.js";
import { diagnoseHubLayerError } from "../shared/hub-diag.js";
import { createMinimap } from "../shared/minimap.js";
import { initGeoTools2d, makeLeafletOverlay } from "../shared/geo-tools-2d.js";
import { qmlLegendSwatchDataUrl, defaultVectorLegendSpec, specToStyle, loadCompiledQml, installExprFeatureResolver, installLayerVisibilityResolver, setMapScaleGetter, setQgisProjectVariables, qmlLabelElement, resToZoom, qmlExpandGeneratedFeatures, applyInvertedMaskGeojson, qmlSpecHasVisual } from "../shared/qml-2d.js";
import { renderLayerLegendPicker } from "../shared/legend-tab.js";
import { createPanelHost, attachPanelApi } from "../shared/plugin-panels.js";
import { renderLayerView, bindLayerView } from "../shared/layer-view.js";
import { installStoragePluginSupport } from "../shared/plugin-storage.js";
import { createAttrWidget, attrEntriesFromProps, renderAttrContent, qmlFieldMetaFor } from "../shared/attr-widget.js";
import { queryWmsFeatureInfos, wmsDegWindow } from "../shared/wms-featureinfo.js";
import { createPlayerApi } from "../shared/player-api.js";
import { mountEngineSwitcher } from "../shared/engine-switch.js";
import { matchSessionState, bindSessionState, applySessionState, sessionBootView, sessionInspectorFor, markSessionKascBase } from "../shared/session-state.js";
import { initAiChat } from "../shared/ai-chat.js";
import { createKascFlyPaths } from "../shared/fly-kasc.js";
import { configureLive, configureFollow, liveUpdate, liveNotifyCamera, liveNotifySelection, liveWritebackEntries, liveQueryFeatures } from "../shared/live.js";
import { mountLivePanel, syncLivePanel } from "../shared/live-panel.js";
import { initUiConfig } from "../shared/ui-config.js";
import {
  SEL_FILL_ALPHA, SEL_LINE_WIDTH, SEL_POINT_RADIUS, SEL_POINT_OUTLINE,
  getSelectionColor, tagSelectionFeature, selColorOf, initSelectionUI,
} from "../shared/selection.js";
import { pointInFeature, logicalPickGeom, isWorldMaskedGeom } from "../shared/spatial-ops.js";

// 診断: この中間エンジンが iframe 内で読み込まれた場合(ネスト)、
// パネルに赤枠+バッジを付けて二重表示の切り分けに使う
if (window.parent !== window) {
  addEventListener("DOMContentLoaded", () => {
    const p = document.getElementById("panel");
    if (p) { p.style.outline = "4px solid #e33"; p.dataset.nested = "1"; }
  });
}

const GSI_VENDOR_URL = "../vendor/gsimaps/index_pm.html";

// ガード: iframe が何らかの経路で gsimaps 以外(自ページ含む)を読んだら
// vendor URL へ戻す。load イベントで即検査して誤表示自体を見せない
let lastVendorSrc = "";
let lastFrameDoc = null;   // 最後に確認した iframe ドキュメント
let booted = false;        // 初回ブート完了後は予期しない再読込を検出する
let rebooting = false;
let lastDocCtx = null;     // 再構築用 {doc, baseUrl}
function guardFrameDoc() {
  try {
    const loc = frame.contentWindow?.location;
    if (!loc || loc.href === "about:blank") return;
    const path = loc.pathname;
    if (GSI_GLOBE_RE.test(path)) {
      // Globe 表示中(上流ページのまま)。2D復帰までは gsimaps 参照を張り直さず、
      // iframe ハッシュの視点だけ親URLへミラーする
      if (!globeMode) { globeMode = true; showGlobeBack(true); }
      lastFrameDoc = frame.contentDocument;
      frame.style.visibility = "visible";
      mirrorGlobeView();
      maybeInjectGlobeLayers();
      return;
    }
    if (!path.endsWith("/vendor/gsimaps/index_pm.html")) {
      if (frame.src) {
        console.warn("[gsimaps] iframe が想定外のページを読込 → vendor へ戻す:", loc.href);
        frame.style.visibility = "hidden";
        frame.src = lastVendorSrc || frame.src;
      }
      return;
    }
    if (globeMode) { globeMode = false; showGlobeBack(false); }
    frame.style.visibility = "visible";
    // 予期しない iframe 再読込では GSI 参照が死ぬため再ブートする
    if (booted && frame.contentDocument !== lastFrameDoc) {
      lastFrameDoc = frame.contentDocument;
      void reboot();
      return;
    }
    lastFrameDoc = frame.contentDocument;
  } catch (_) { /* cross-origin 時は触れない(発生しない想定) */ }
}
// iframe が再読込された時の再初期化: waitGsimaps→参照再取得→現プロジェクト再構築
async function reboot() {
  if (rebooting) return;
  rebooting = true;
  try {
    gmap = null; sakuzu = null; gsiApp = null;
    await waitGsimaps();
    wireMapEvents();
    // 再読込は frame.src の初期ハッシュで起き直るため、親が記録している
    // 現在視点をレイヤ再構築より先に復元する(「一度移動して戻る」対策)
    const v = parseUrlView();
    if (hasUrlView(v) && gmap) {
      // 正典ハッシュは zoom を持たないため、無ければ height から換算する
      { const gc = groundCenterFromCam(v); gmap.setView([gc.latitude, gc.longitude], Number.isFinite(v.zoom) ? v.zoom : heightToViewZoom(gc.latitude, v.height, gmapH())); }
    }
    // iframe の予期しない再読込(iframe 内 setActiveId 等)では buildFromDoc が
    // ベース選択を先頭(既定)へ戻してしまうため、直前の選択キーを保持して復元する
    const baseSelEl = document.getElementById("basemap-select");
    const prevIdx = Number(baseSelEl?.value ?? -1);
    const prevEntry = prevIdx >= 0 ? baseEntries[prevIdx] : null;
    const prevBaseKey = prevEntry
      ? (prevEntry.gsiId || `${prevEntry.item?.title ?? ""}|${prevEntry.item?.url ?? ""}`)
      : (baseSelEl ? "__none__" : null);
    // ランタイム追記分(setGsiBasemap/importGsiCatalog の行追加)を失わないよう
    // インスペクタ本文を再パースする。失敗時のみ起動時 doc へフォールバック
    let rebuilt = false;
    if (inspectorInput?.value?.trim()) {
      try {
        await applyInspectorTextEx(inspectorInput.value, prevBaseKey);
        rebuilt = true;
      } catch (e) { console.warn("[gsimaps] reboot: inspector 再適用に失敗", e); }
    }
    if (!rebuilt && lastDocCtx) await buildFromDoc({ ...lastDocCtx, baseKey: prevBaseKey });
  } catch (e) { console.error(e); }
  finally { rebooting = false; }
}
// (登録は frame 宣言後)
// layers0.txt のベースマップID。地理院タイルURLの /xyz/<id>/ をキーに、
// gsimaps の base= id へマップする。それ以外は外部タイル扱い
const GSI_BASE_ID_BY_TILE = {
  std: "std", pale: "pale", blank: "blank", english: "english",
  ort: "ort", seamlessphoto: "ort", // ort の実体URLは seamlessphoto
};
const VECTOR_TYPES = new Set([
  "geojson", "layer", "flatgeobuf", "fgb", "geoparquet", "parquet",
  "gpkg", "geopackage", "csv", "tsv", "duckdb", "sql", "ogrsql",
  "kml", "kmz", "gpx", "czml", "topojson", "esrijson", "arcgis",
  "geojsonl", "ndjson", "jsonl", "geojsonseq", "fgseq", "geojson-seq", "wkt", "wkb", "igc", "polyline", "gml", "wfs", "shp", "shapefile",
]);
const TILE_TYPES = new Set(["xyz", "tile", "wms", "wmts"]);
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

const DEFAULT_CENTER = { lat: 36.104611, lng: 140.084556 };
const DEFAULT_ZOOM = 5;

const frame = document.getElementById("gsi-frame");
// 正典 height ⇄ 表示ズームの換算に使う実ビューポート高（iframe 内 Leaflet のサイズ）
const gmapH = () => gmap?.getSize?.().x || frame?.clientWidth || 512;
frame.addEventListener("load", guardFrameDoc);
setInterval(guardFrameDoc, 2000);
const inspectorInput = document.getElementById("inspector-input");
const themeSelect = document.getElementById("theme-select");
const projectSelect = document.getElementById("project-select");

let G = null;            // iframe 内の GSI 名前空間
let gmap = null;         // iframe 内の Leaflet map
let sakuzu = null;       // gsimaps 作図リスト
let gsiApp = null;       // gsimaps インスタンス（_baseLayer は遅延生成のため都度参照）
const gsiBase = () => gsiApp?._mainMap?._baseLayer;
let currentProjectId = null;
let lastBaseUrl = null;
// ?kasc= 直読み中は実URLを保持する。writeUrlView は kasc= を残すため
// projectId へ undefined を渡す（他プレイヤーエンジンと同じ扱い）
let lastKascUrl = "";
let layerEntries = [];   // {item, sakuzu, cb, pending, failed, _siblings}
installExprFeatureResolver(() => layerEntries.map(e => e.item));
installLayerVisibilityResolver(() => layerEntries.map(e => e.item));
// @map_scale: EPSG:3857 の zoom→m/px を 0.28mm/px で縮尺分母へ(OpenLayers と同規約)
setMapScaleGetter(() => {
  if (!gmap?.getZoom) return null;
  const res = 156543.03392 * Math.cos((gmap.getCenter()?.lat || 0) * Math.PI / 180) / Math.pow(2, gmap.getZoom());
  return res / 0.00028;
});
function currentMetersPerPx() {
  // globe 表示中は iframe 内 Cesium カメラの実 m/px を使う(gmap の zoom は
  // globe カメラと連動しないため 2D 式では追随できない)
  if (globeMode) {
    try {
      const { viewer } = globeApis();
      const h = Math.max(viewer?.camera?.positionCartographic?.height || 0, 0);
      const fov = viewer?.camera?.frustum?.fov || Math.PI / 3;
      const px = viewer?.canvas?.clientHeight || 0;
      if (h > 0 && px > 0) return 2 * h * Math.tan(fov / 2) / px;
    } catch (_) {}
    return undefined;
  }
  if (!gmap?.getZoom) return undefined;
  return 156543.03392 * Math.cos((gmap.getCenter()?.lat || 0) * Math.PI / 180) / Math.pow(2, gmap.getZoom());
}
let baseEntries = [];    // {item, gsiId|null, tileLayer|null}
let baseHidden = false;
let baseTransparent = false; // 「ベースマップ透明」選択中(または .kasc の base: | transparent)
let docBackgroundCss = null;  // .kasc background: 行。ベースマップなし/透過時の下敷き色
let currentCams = [];
let currentThemes = [];
let currentUnsupported = [];
// .kasc fly_geojson: 行 → フライパス定義（player-api のフックへ展開し AI ツールへ公開。
// shared/fly-kasc.js がインスペクタ行の追記・書き戻しも面倒を見る）
const kascFlyPaths = createKascFlyPaths({
  resolveUrl: u => resolveKascUrl(u, lastBaseUrl),
  getInspectorText: () => inspectorInput.value,
  setInspectorText: v => { inspectorInput.value = v; },
});
let currentDefaultStyles = {};
let currentManifest = [];

// ---- ポータル(portal:/html:/view:/link: 行で構成する開始画面)の状態 ----
// parseKasc が doc.views/doc.htmlSections/doc.links/doc.portal/doc.title へ
// 振り分けた結果を保持し、shared/portal.js の UI へ getter 経由で渡す
let inspectorViews = [];
let inspectorHtmlSections = [];
// news: 行で宣言されたお知らせフィード {src, limit, title, line}[](#128)
let inspectorNews = [];
let inspectorLinks = [];
let inspectorPortalCards = [];
let inspectorPortalSpec = null;
let inspectorPanelTitle = null;
let activeViewName = null;
let viewSnapshot = null;
let portalAutoOpened = false;

// gsimaps は共有 i18n を未導入のため、ポータル用の最小限の文言だけ
// ローカル定義する(値は shared/i18n/ja.json の portal.* と同一)
const PORTAL_STRINGS = {
  "portal.open": "ポータル",
  "portal.openTitle": "ポータル画面を開く",
  "portal.close": "地図を開く",
  "portal.views": "ビュー",
  "portal.links": "リンク",
  "portal.clearView": "ビュー解除",
  "portal.loadFailed": "読み込みに失敗しました: {error}",
  "portal.news": "お知らせ",
  "portal.newsEmpty": "記事がありません。",
  "portal.newsOpen": "開く",
  "portal.newsFeature": "地図で見る",
  "portal.defaultNews": "まだお知らせはありません。kasc ファイルに `html:タイトル | <HTML>またはファイル/URL` 行を追加するとここに表示されます。",
  "portal.defaultViews": "まだ目的別ボタンはありません。`view:` 行で表示レイヤ・スタイル・フィルタ・カメラをまとめたカード、`link:` 行で外部サイトへのカードを追加できます。",
  "portal.about": "ポータル機能について",
  "portal.aboutHtml": "<p>.kasc に以下の行を書くとポータルを構成できます。</p><ul><li><code>portal:on | title=見出し | open=auto|manual</code> — ポータルの有効化・タイトル・起動時表示</li><li><code>html:タイトル | HTMLまたはファイル/URL</code> — お知らせ等のセクション(記述順)</li><li><code>news:JSONまたはMarkdownファイル/URL | limit=件数 | title=見出し</code> — お知らせフィード(日付降順・記事の view/link/feature で地図遷移)</li><li><code>view:名前 | desc=説明 | img=画像 | cam=カメラ名 | レイヤ[;style=…][;where=式]</code> — 目的別の表示切替カード</li><li><code>link:名前 | url=URL | desc=説明 | img=画像</code> — 外部サイトへのリンクカード</li></ul>",
};
function t(key, vars) {
  return String(PORTAL_STRINGS[key] ?? key)
    .replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? String(vars[k]) : ""));
}
// canvas_data/ 等の相対参照 → プロジェクト基準の絶対URL(img=/html: セクション用)
const resolveProjectUrl = u => resolveKascUrl(u, lastBaseUrl);

// ---- gsimaps 内部APIへの薄いアクセス ----
function gsiBaseIdFromUrl(url) {
  const m = /(?:maps\.gsi\.go\.jp|cyberjapandata\.gsi\.go\.jp)\/xyz\/([a-z0-9_]+)\//i.exec(String(url || ""));
  return m ? (GSI_BASE_ID_BY_TILE[m[1]] || null) : null;
}

// iframe 側の gsimaps 初期化完了を待つ。vendor 未配置時はタイムアウトで案内。
// 注意: gsimaps は layersJSON 読込→レイヤツリー構築(ls= 適用)完了時に
// "initialized" を発火する。それより前に外部タイルを登録すると初期化で
// tileList が作り直され消されるため、必ず initialized 後に注入する
function waitGsimaps(timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      document.getElementById("gsi-missing").hidden = false;
      reject(new Error("地理院地図の初期化がタイムアウトしました"));
    }, timeoutMs);
    const done = gm => {
      clearTimeout(timer);
      const w = frame.contentWindow;
      G = w.GSI;
      gsiApp = gm;
      gmap = gm._mainMap.getMap();
      sakuzu = gm._sakuzuList;
      // gsimaps の L.Hash を無効化: iframe 側が location.hash を書き込むと
      // 親の replaceState と joint session history で競合し iframe が親URLを
      // 拾う/外部ハッシュ変化で視点が引き戻される問題が起きるため、hash 連携は
      // 親側の管理に一元化する。ベンダー側の表示機能には影響しない
      const h = gm._hash;
      if (h) {
        // removeFrom は this.map=null にするが isListening=false だと残った
        // moveend/hashchange リスナが this.map._loaded で落ちるため、ハンドラ
        // 自体を no-op 化してから detach する
        try { h.onMapMove = () => {}; h.onHashChange = () => {}; } catch (_) {}
        try { h.movingMap = true; h.stopListening?.(); } catch (_) {}
        try { h.removeFrom?.(gmap); } catch (_) {}
        try { if (h.hashChangeInterval) clearInterval(h.hashChangeInterval); } catch (_) {}
      }
      interceptGlobeOpen(w);
      resolve();
    };
    const tick = () => {
      try {
        const gm = frame.contentWindow?.GSI?.GLOBALS?.gsimaps;
        // initialized 後のフォールバック判定: sakuzuList+mapLayerList+mapMenu
        // が揃っていれば既に発火済みとみなす
        if (gm?._mainMap?.getMap?.() && gm._sakuzuList &&
            gm._mainMap._mapLayerList && gm._mainMap._mapMenu) {
          return done(gm);
        }
        if (gm?.on && !tick._bound) {
          tick._bound = true;
          gm.on("initialized", () => done(gm));
        }
      } catch (_) { /* 初期化途上・読み込み失敗は次ポーリングへ */ }
      setTimeout(tick, 200);
    };
    tick();
  });
}

// ---- GSI Globe(iframe内表示) ----
// 「Globe」(gsiglobe)は上流では iframe 内 window.open で globe/index_globe.html を
// 別タブへ開き、Canvas の状態を持たない単独ページへ出る。ここでは window.open を
// フックして iframe 内表示へ差し替え、左パネルを維持する。Globe は地理院地図専用
// アプリのため .kasc レイヤは出せないが、「2D地図に戻る」で reboot() が再構築する
let globeMode = false;
let lastGlobeHash = "";
const GSI_GLOBE_RE = /\/vendor\/gsimaps\/globe\/index_globe\.html$/;

function showGlobeBack(on) {
  const b = document.getElementById("globe-back");
  if (b) b.hidden = !on;
}

function interceptGlobeOpen(w) {
  if (!w || w.__kasugaiGlobeHooked) return;
  w.__kasugaiGlobeHooked = true;
  const origOpen = w.open?.bind(w);
  w.open = (url, target, features) => {
    if (typeof url === "string" && /globe\/index_globe\.html/.test(url)) {
      enterGlobe(url);
      return null;
    }
    return origOpen ? origOpen(url, target, features) : null;
  };
}

// iframe 地図の現在視点をデバウンス無しで親URLハッシュへ書き込む
function syncUrlViewNow() {
  try {
    if (globeMode || !gmap) return;
    const c = gmap.getCenter();
    writeUrlView({
      latitude: c.lat, longitude: c.lng, zoom: gmap.getZoom(),
      height: viewZoomToHeight(c.lat, gmap.getZoom(), gmapH()), pitch: -90, heading: 0,
    }, lastKascUrl ? undefined : currentProjectId);
  } catch (_) { /* 視点書込失敗は無視 */ }
}

function enterGlobe(url) {
  syncUrlViewNow();
  globeMode = true;
  lastGlobeHash = "";
  globeInjectedFor = null;
  showGlobeBack(true);
  try {
    frame.src = new URL(url, frame.contentWindow.location.href).href;
  } catch (_) { frame.src = url; }
}

// globe の location.hash(#height/lat/lon/power/heading/pitch/roll/&…)を
// Canvas ビューへ変換。起動直後の #zoom/lat/lon/…(ISFROMGSIMAP 形式)も許容
function globeHashView() {
  try {
    const core = String(frame.contentWindow?.location?.hash || "")
      .replace(/^#/, "").replace(/\/?\&.*/, "");
    const parts = core.split("/");
    const lat = Number(parts[1]), lon = Number(parts[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const v0 = Number(parts[0]);
    const isZoom = parts.length <= 4;
    const zoom = isZoom ? v0 : heightToViewZoom(lat, v0, gmapH());
    const heading = Number(parts[4]), pitch = Number(parts[5]);
    return {
      latitude: lat, longitude: lon, zoom,
      height: isZoom ? viewZoomToHeight(lat, zoom, gmapH()) : v0,
      pitch: Number.isFinite(pitch) ? pitch : -90,
      heading: Number.isFinite(heading) ? heading : 0,
    };
  } catch (_) { return null; }
}

function globeHashBase() {
  try {
    const m = /&base=([^&]*)/.exec(frame.contentWindow?.location?.hash || "");
    return m ? decodeURIComponent(m[1]) : null;
  } catch (_) { return null; }
}

// globe 表示中は iframe ハッシュの視点を親URLへミラーする
// (エンジン切替・URL共有・2D復帰が globe の現在視点を拾うため)
function mirrorGlobeView() {
  const h = frame.contentWindow?.location?.hash || "";
  if (h === lastGlobeHash) return;
  lastGlobeHash = h;
  const v = globeHashView();
  if (v) writeUrlView(v, lastKascUrl ? undefined : currentProjectId);
}

// 「2D地図に戻る」: globe の現在視点を引き継いで index_pm.html へ戻す。
// 再読込は guardFrameDoc → reboot() が検出し、parseUrlView の視点復元と
// buildFromDoc(lastDocCtx) で全レイヤが再構築される
function exitGlobe() {
  const v = globeHashView();
  if (v) writeUrlView(v, lastKascUrl ? undefined : currentProjectId);
  const z = v ? Math.max(2, Math.min(18, Math.round(v.zoom))) : DEFAULT_ZOOM;
  const lat = v ? v.latitude : DEFAULT_CENTER.lat;
  const lng = v ? v.longitude : DEFAULT_CENTER.lng;
  const base = globeHashBase() || "std";
  globeMode = false;
  showGlobeBack(false);
  frame.src = `${GSI_VENDOR_URL}#${z}/${lat.toFixed(6)}/${lng.toFixed(6)}/&base=${base}&ls=${base}&disp=1`;
  lastVendorSrc = frame.src;
}
document.getElementById("globe-back")?.addEventListener("click", exitGlobe);

// ---- Globe 上への Canvas レイヤ注入 ----
// Globe は Cesium アプリ(GLOBE.MAP.viewer)。同一オリジンのため親から直接
// DataSource/ImageryLayer を追加できる。.kasc ベクター行 → GeoJsonDataSource、
// xyz/wms/wmts 行 → ImageryLayer。上流コードは無改変のまま、注入物はこちら側で
// 管理し可視性もパネルのチェックへ同期する
// globe は hash 変更で自ページを location.reload() する設計のため、注入済みかは
// 「どの viewer に入れたか」で判定する(別 viewer なら参照を掃除して再注入する)
let globeInjectedFor = null;

function globeApis() {
  const w = frame.contentWindow;
  return { viewer: w?.GLOBE?.MAP?.viewer, C: w?.Cesium };
}

// globe 内の GSI 管理オブジェクト(2D の gsiApp 相当)への薄いアクセス
function globeMl() { return frame.contentWindow?.GSI?.GLOBALS?.mapLayerList || null; }
function globeLj() { return frame.contentWindow?.GSI?.GLOBALS?.layersJSON || null; }
// 現在の globe ベースレイヤ(tileList 内の _isBaseLayer エントリ)
function globeBaseLayerInfo() {
  return (globeMl()?.tileList || []).find(i => i._isBaseLayer) || null;
}
// カタログ(layersHash/getBase)からベースマップ info を引く。
// 2D 側の "ort" は globe カタログでは seamlessphoto 相当のためフォールバックする
function globeBaseInfo(key) {
  const lj = globeLj();
  const k = String(key ?? "").trim();
  if (!lj || !k) return null;
  const hash = lj.layersHash || {};
  const bases = (typeof lj.getBase === "function" ? lj.getBase() : null) || [];
  const find = id => hash[id] || bases.find(b => b.id === id)
    || Object.values(hash).find(i => i.id === id || i.title === id) || null;
  const info = find(k) || (k === "ort" ? find("seamlessphoto") : null);
  return info?.url ? info : null;
}

// 前の globe viewer へ注入した参照を掃除する(reload 後は旧参照が死んでいる)
function clearGlobeRefs() {
  for (const e of layerEntries) { e._globeDs = null; e._globeImagery = null; }
  for (const e of baseEntries) e._globeImagery = null;
}

function removeGlobeEntry(entry) {
  const { viewer } = globeApis();
  if (entry._globeDs) { try { viewer?.dataSources.remove(entry._globeDs, true); } catch (_) {} entry._globeDs = null; }
  if (entry._globeImagery) { try { viewer?.imageryLayers.remove(entry._globeImagery, true); } catch (_) {} entry._globeImagery = null; }
}

// Globe ページの viewer 生成を待って現在のレイヤを注入する。
// viewer が前回注入時と別物(= globe が自前で reload した)なら再注入する
function maybeInjectGlobeLayers() {
  const { viewer, C } = globeApis();
  if (!viewer || !C || globeInjectedFor === viewer) return;
  globeInjectedFor = viewer;
  clearGlobeRefs();
  wireGlobeHandlers(viewer, C);
  void injectGlobeLayers();
}

// globe 側イベント: 地物クリック → 属性タブ、camera moveEnd → viewportQuery 再読込
function wireGlobeHandlers(viewer, C) {
  try {
    const handler = new C.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction(ev => {
      const picked = viewer.scene.pick(ev.position);
      const ent = picked?.id?.properties ? picked.id
        : (picked?.primitive?.id?.properties ? picked.primitive.id : null);
      if (!ent) return;
      const owner = layerEntries.find(e => e._globeDs?.entities?.contains?.(ent));
      if (!owner) return;
      let props = {};
      try { props = ent.properties.getValue(C.JulianDate.now()) || {}; } catch (_) {}
      showFeatureAttrs(props, splitKascTitle(owner.item.title).title || owner.item.title, { feature: { id: props.id } });
    }, C.ScreenSpaceEventType.LEFT_CLICK);
  } catch (_) { /* クリック配線失敗は表示自体を妨げない */ }
  try { viewer.camera.moveEnd.addEventListener(scheduleViewportReload); } catch (_) {}
  // pointDisplacement: globe カメラのズーム変化でもリング構成を再計算する
  try { viewer.camera.moveEnd.addEventListener(scheduleDisplacementRemount); } catch (_) {}
  // QGIS ライブ連携: Globe カメラ停止も QGIS 側へ逆通知(#62)
  try { viewer.camera.moveEnd.addEventListener(() => liveNotifyCamera()); } catch (_) {}
}

async function injectGlobeLayers() {
  const { viewer, C } = globeApis();
  if (!viewer || !C) { globeInjectedFor = null; return; }
  // ベースはレイヤ読込を待たず先に確定する(GSIベースは globe 側 setBaseLayer、
  // 外部タイルは自前 imagery。遅い duckdb 等の mount で遅延しないよう先に呼ぶ)
  applyBaseSelection();
  for (const e of layerEntries) {
    try { await mountGlobeEntry(e); }
    catch (err) { console.warn("[globe] inject:", e.item.title, err); }
  }
}

async function mountGlobeEntry(e, preloaded) {
  const item = e.item;
  if (e._globeDs || e._globeImagery) return;
  const on = item.visible !== false;
  if (VECTOR_TYPES.has(item.type)) {
    if (!item._geojson) {
      const result = preloaded?.geojson ? { geojson: preloaded.geojson } : await loadVectorItem(item, lastBaseUrl, viewRanges(), vectorHooks);
      item._geojson = result.geojson;
      item._env = (result.geojson._sourceEnv || geojsonExtent(result.geojson)) || null;
      if (result.viewportQuery) item._viewportQuery = true;
      if (item.opts?.style && !item._qml) {
        try { item._qml = await loadCompiledQml(item.opts.style, lastBaseUrl, "gsimaps"); }
        catch (_) { /* QML コンパイル失敗は既定スタイルへ */ }
      }
    }
    // QML 適用時は styledFeature で _props を焼いてから Globe へ渡す
    // (styleGlobeEntity が _color/_weight/_fillColor 等を参照する)
    const gsrc = item._qml
      ? { type: "FeatureCollection", features: qmlDrawFeatures(item, item._geojson).map(f => styledFeature(item, f)) }
      : whereFilteredGeoJson(item, item._geojson);
    e._globeDs = await addGlobeGeoJson(gsrc);
    if (e._globeDs) e._globeDs.show = on;
    return;
  }
  if (TILE_TYPES.has(item.type)) {
    e._globeImagery = addGlobeImagery(item);
    if (e._globeImagery) e._globeImagery.show = on;
  }
}

// ---- Globe カメラ/ビュー操作 ----
// globe 表示中は gmap(2D Leaflet)が死んでいるため、Canvas 側の視点操作は
// Cesium カメラへ変換して橋渡しする。高度は .kasc cam/URL ビューと同じ換算式
function globeFlyTo(view = {}) {
  const { viewer, C } = globeApis();
  if (!viewer || !C) return false;
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
  const cam = viewer.camera;
  const carto = cam.positionCartographic;
  const lat = Number.isFinite(num(view.latitude)) ? num(view.latitude) : C.Math.toDegrees(carto.latitude);
  const lon = Number.isFinite(num(view.longitude)) ? num(view.longitude) : C.Math.toDegrees(carto.longitude);
  const height = Number.isFinite(num(view.height)) ? num(view.height)
    : (Number.isFinite(num(view.zoom)) ? viewZoomToHeight(lat, num(view.zoom), gmapH()) : carto.height);
  const heading = Number.isFinite(num(view.heading)) ? num(view.heading) : C.Math.toDegrees(cam.heading);
  const pitch = Number.isFinite(num(view.pitch)) ? num(view.pitch) : C.Math.toDegrees(cam.pitch);
  try {
    const destination = C.Cartesian3.fromDegrees(lon, lat, Math.max(10, height));
    const orientation = {
      heading: C.Math.toRadians(heading),
      pitch: C.Math.toRadians(pitch),
      roll: C.Math.toRadians(Number.isFinite(num(view.roll)) ? num(view.roll) : 0),
    };
    // instant=フライパス巡回等の高頻度更新。flyTo の逐次再起動を避け即時配置する
    if (view.instant) cam.setView({ destination, orientation });
    else cam.flyTo({ destination, orientation });
    return true;
  } catch (_) { return false; }
}

function globeViewInfo() {
  const { viewer, C } = globeApis();
  if (!viewer || !C) return null;
  const cam = viewer.camera;
  const carto = cam.positionCartographic;
  const latitude = C.Math.toDegrees(carto.latitude);
  const longitude = C.Math.toDegrees(carto.longitude);
  const height = carto.height;
  return {
    latitude, longitude, height,
    zoom: heightToViewZoom(latitude, height, gmapH()),
    heading: C.Math.toDegrees(cam.heading),
    // getCamera() は pitchDeg-90 を .kasc pitch として返すため +90 で補正する
    pitchDeg: C.Math.toDegrees(cam.pitch) + 90,
  };
}

function globeFitBounds(w, s, e, n) {
  const { viewer, C } = globeApis();
  if (!viewer || !C) return false;
  try {
    viewer.camera.flyTo({ destination: C.Rectangle.fromDegrees(w, s, e, n) });
    return true;
  } catch (_) { return false; }
}

// GeoJSON → Globe の Cesium GeoJsonDataSource。`_`-props の解決済みスタイルを
// entity へ適用する(旧Cesiumでも動くよう clamp 系は存在確認つき)
async function addGlobeGeoJson(geojson) {
  const { viewer, C } = globeApis();
  if (!viewer || !C) return null;
  const features = geojson?.features || [];
  if (!features.length) return null;
  const ds = await C.GeoJsonDataSource.load(
    { type: "FeatureCollection", features }, { clampToGround: true });
  for (const ent of ds.entities.values) styleGlobeEntity(ent, C);
  viewer.dataSources.add(ds);
  return ds;
}

function styleGlobeEntity(ent, C) {
  let p = {};
  try { p = ent.properties?.getValue?.(C.JulianDate.now()) || {}; } catch (_) {}
  const css = (v, fb) => { try { return C.Color.fromCssColorString(v || fb); } catch (_) { return C.Color.fromCssColorString(fb); } };
  const withA = (c, a) => { const x = c.clone(); x.alpha = a == null ? 1 : Number(a); return x; };
  if (ent.billboard || ent.position && !ent.polyline && !ent.polygon) {
    if (ent.billboard) ent.billboard = undefined;
    ent.point = new C.PointGraphics({
      pixelSize: Math.max(2, (Number(p._radius) || 5) * 2),
      color: withA(css(p._fillColor, "#3a7bd5"), p._fillOpacity ?? 1),
      outlineColor: withA(css(p._color, "#ffffff"), p._opacity ?? 1),
      outlineWidth: Number(p._weight) || 1,
    });
    if (C.HeightReference?.CLAMP_TO_GROUND != null && "heightReference" in ent.point)
      ent.point.heightReference = C.HeightReference.CLAMP_TO_GROUND;
  }
  if (ent.polyline) {
    ent.polyline.width = Number(p._weight) || 2;
    ent.polyline.material = withA(css(p._color, "#2c5ea8"), p._opacity ?? 1);
    if ("clampToGround" in ent.polyline) ent.polyline.clampToGround = true;
  }
  if (ent.polygon) {
    ent.polygon.material = withA(css(p._fillColor, "#3a7bd5"), p._fillOpacity ?? 0.4);
    ent.polygon.outline = false; // 地形クランプポリゴンは輪郭描画に非対応
    if ("perPositionHeight" in ent.polygon) ent.polygon.perPositionHeight = false;
    if (C.HeightReference?.CLAMP_TO_GROUND != null && "heightReference" in ent.polygon)
      ent.polygon.heightReference = C.HeightReference.CLAMP_TO_GROUND;
  }
}

// xyz/wmts 行 → UrlTemplateImageryProvider({z}/{x}/{y})、wms 行 →
// WebMapServiceImageryProvider。Leaflet 用 {bbox-epsg-3857} テンプレートは
// Cesium では使えないため wms はプロバイダ側へ分解して渡す
function addGlobeImagery(item) {
  const { viewer, C } = globeApis();
  if (!viewer || !C) return null;
  const opts = item.opts || {};
  if (item.type === "wms") {
    if (kascOptOn(opts.proxy)) {
      // proxy=on の WMS は Cesium UrlTemplate 形式へ分解し、テンプレート全体を
      // /api/fetch へ包む。WebMapServiceImageryProvider は完成 URL を内部生成
      // するため外側から安全にプロキシ化できない
      const rawTemplate = buildWmsTileTemplate(resolveKascUrl(item.url, lastBaseUrl), opts, "{westProjected},{southProjected},{eastProjected},{northProjected}");
      return viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({
        url: fetchProxyTemplateUrl(rawTemplate, true),
      }));
    }
    const parameters = {
      transparent: String(opts.transparent ?? "true"),
      format: opts.format || "image/png",
      version: opts.version || "1.1.1",
      styles: opts.styles || "",
    };
    if (opts.bgcolor) parameters.BGCOLOR = String(opts.bgcolor);
    if (opts.time) parameters.TIME = String(opts.time);
    if (opts.elevation) parameters.ELEVATION = String(opts.elevation);
    if (opts.exceptions) parameters.EXCEPTIONS = String(opts.exceptions);
    if (opts.sld) parameters.SLD = String(opts.sld);
    if (opts.sld_body || opts.sldbody) parameters.SLD_BODY = String(opts.sld_body || opts.sldbody);
    for (const [k, v] of Object.entries(opts)) {
      if (/^dim_[a-z0-9_]+$/i.test(k) && v !== undefined && v !== null && v !== "") parameters["DIM_" + k.slice(4).toUpperCase()] = String(v);
    }
    return viewer.imageryLayers.addImageryProvider(new C.WebMapServiceImageryProvider({
      url: resolveKascUrl(item.url, lastBaseUrl),
      layers: opts.layers ?? "",
      parameters,
    }));
  }
  const url = item.type === "wmts"
    ? fetchProxyTemplateUrl(tileUrlOf(item), kascOptOn(opts.proxy))
    : tileUrlOf(item); // wmts も {z}/{x}/{y} へ正規化済み
  if (!/\{[zxy]\}/.test(url)) return null;
  return viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({ url }));
}

// ---- ツール（計測・標高断面・見通し・緯度経度グリッド・エクスポート）----
// オーバーレイは iframe 内の Leaflet(gmap)へ w.L 経由で描く。reboot で gmap が
// 差し替わるため overlay 実体は wireMapEvents で張り直し、geoTools には委譲器を渡す
let toolOverlayRef = null;
let toolOverlayBoundMap = null;
const toolOverlayDelegate = {
  update: fc => toolOverlayRef?.update(fc),
  updateGraticule: fc => toolOverlayRef?.updateGraticule(fc),
};
// gsimaps には表示タブが無いため、ミニマップ/グリッドのトグルはツールパネル内へ注入する
const geoTools = initGeoTools2d({
  sections: { general: true, print: false },
  overlay: toolOverlayDelegate,
  graticuleOverlay: toolOverlayDelegate,
  getBounds: () => viewBounds(),
  setInteractive: on => { try { on ? gmap?.doubleClickZoom.disable() : gmap?.doubleClickZoom.enable(); } catch (_) {} },
  fitBounds: box => { try { gmap?.fitBounds([[box[1], box[0]], [box[3], box[2]]], { padding: [30, 30] }); } catch (_) {} },
  getOrderedLayerItems: () => layerEntries.map((e, i) => (e.item.id ||= String(i), e.item)),
  isVectorLayerItem: item => !!item && VECTOR_TYPES.has(item.type),
  isQueryLayerItem: item => !!item && (item._viewportQuery || isViewportQueryItem(item)),
  getLayerGeoJson: id => { const it = layerEntries.find(e => e.item.id === id)?.item; return it?._geojsonViewportSource || it?._geojson || null; },
});

// ミニマップ（ツールパネルの表示セクション内トグル。範囲矩形+クリック移動）
const minimap = createMinimap({
  container: "#minimap",
  checkbox: "#display-minimap",
  button: "#basemap-minimap",
  getBounds: () => {
    const b = viewBounds();
    return b ? [[b.south, b.west], [b.north, b.east]] : null;
  },
  flyTo: ({ lng, lat }) => { if (gmap) gmap.setView([lat, lng], gmap.getZoom()); },
});

// pointDisplacement のズーム連動: QGIS は縮尺ごとにグルーピング/リング半径を
// 再計算するため、実 m/px が変化していたら対象エントリを reinjectEntry で
// 作り直す(再注入は qmlDrawFeatures → qmlExpandGeneratedFeatures で冪等)
let _dispRemountTimer = null;
function scheduleDisplacementRemount() {
  clearTimeout(_dispRemountTimer);
  _dispRemountTimer = setTimeout(() => {
    for (const e of layerEntries) {
      const item = e.item;
      if (item?._qml?.cluster?.kind !== "displacement") continue;
      if (!e.sakuzu && !e._globeDs && !e._globeImagery) continue;
      const mpp = currentMetersPerPx();
      const prev = item._qmlDispMpp || 0;
      if (mpp > 0 && prev > 0 && Math.abs(mpp / prev - 1) < 0.01) continue;
      void reinjectEntry(e).then(() => { if (!e.unsupported) applyEntryVisibility(e); });
    }
  }, 150);
}

// 新しい iframe 地図へのイベント配線(reboot 時にも呼ぶ)
function wireMapEvents() {
  bindViewSync();
  gmap?.on("moveend", scheduleViewportReload);
  // 縮尺表示(minScale=/maxScale=)指定レイヤーはズームに応じて出し分ける
  gmap?.on("zoomend", () => { for (const e of layerEntries) applyEntryVisibility(e); });
  // pointDisplacement: ズームごとに現在縮尺でリング構成を再計算する
  gmap?.on("zoomend", scheduleDisplacementRemount);
  if (gmap && toolOverlayBoundMap !== gmap) {
    toolOverlayBoundMap = gmap;
    const w = frame.contentWindow;
    if (w?.L) toolOverlayRef = makeLeafletOverlay(w.L, gmap);
    gmap.on("click", e => {
      if (geoTools.handleClick(e.latlng)) return;
      fireWmsFeatureInfo(e.latlng); // WMS GetFeatureInfo(ベクター有無に関わらず問い合わせ)
      // ベクタ地物のクリックは地物側ハンドラで選択済み。空白クリックのみ解除する
      const target = e.originalEvent?.target;
      if (target && target.closest && target.closest(".leaflet-interactive")) return;
      // 塗り無しポリゴン内部・反転マスクの穴など Path hit-test に乗らない
      // クリックをソース地物(_geojson)の包含判定で拾う
      const hits = gsiPickPolygons(e.latlng);
      if (hits.length) {
        updateLocalSelection(hits.map(h => ({
          feature: { ...h.f, geometry: logicalPickGeom(h.f.geometry) || h.f.geometry }, baseCss: null })));
        const top = hits[0];
        try {
          const fid = top.f.id ?? top.f.properties?.id;
          liveNotifySelection({
            layer: top.title,
            longitude: e.latlng?.lng, latitude: e.latlng?.lat,
            ...(Number.isFinite(Number(fid)) ? { ids: [Number(fid)] } : {}),
          });
        } catch (_) { /* 逆通知失敗は無視 */ }
        window.switchPanelTab?.("attr");
        renderClickAttr(attrContentEl(), hits.map(h => ({
          title: h.title,
          entries: attrEntriesFromProps(Object.fromEntries(
            Object.entries(h.f.properties || {}).filter(([k]) => !k.startsWith("_"))),
            qmlFieldMetaFor(h.entry?.item), "wms"),
        })));
        return;
      }
      updateLocalSelection([]);
    });
    gmap.on("contextmenu", e => {
      if (geoTools.handleRightClick()) e.originalEvent?.preventDefault();
    });
    gmap.on("mousemove", e => { geoTools.handleMouseMove(e.latlng); });
    gmap.on("moveend", () => { geoTools.scheduleGraticule(); minimap.scheduleUpdate(); });
    gmap.on("move", minimap.scheduleUpdate);
  }
}

// iframe 地図移動 → 親ページ URL ハッシュ(#latitude=…&zoom=…)へ同期
let boundViewMap = null;
let urlViewTimer = null;
function bindViewSync() {
  if (!gmap || boundViewMap === gmap) return;
  boundViewMap = gmap;
  gmap.on("moveend", () => {
    // QGIS ライブ連携: カメラ停止で QGIS キャンバスへ逆通知(#62)
    liveNotifyCamera();
    syncGsiLabelZoom();
    // 親 replaceState と iframe 側 L.Hash の hash 書込が連鎖すると
    // joint session history で iframe が親URLを拾うケースがあるため、
    // 親への書き込みはデバウンスして頻度を下げる
    clearTimeout(urlViewTimer);
    urlViewTimer = setTimeout(syncUrlViewNow, 300);
  });
}

// ---- スタイル: kasc/simplestyle/default_style → sakuzuList の `_`-props ----
function styledFeature(item, feature) {
  const props = { ...(feature.properties || {}) };
  const gt = feature.geometry?.type || "";
  const ds = currentDefaultStyles || {};
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  // QML コンパイル済みなら specToStyle で _props へ変換(2D sakuzu と
  // Globe モードの styleGlobeEntity 双方が _props を参照する)
  if (item._qml) {
    try {
      const spec = feature.__qmlSpec || item._qml.evaluate(props);
      // 可視シンボル無し(MaskMarker/embeddedSymbol/無一致ルール/linref の
      // ラベル専用標点)は sakuzu の既定色へ落とさず透明化する。
      // 地物自体は残して permanent tooltip(里程標)だけ描けるようにする
      if (!qmlSpecHasVisual(spec)) {
        if (/Point/.test(gt)) {
          props._markerType = "CircleMarker";
          props._radius = 0; props._opacity = 0; props._fillOpacity = 0; props._weight = 0;
        } else {
          props._opacity = 0; props._weight = 0; props._fill = false; props._fillOpacity = 0;
        }
        return { ...feature, properties: props };
      }
      // 装飾レイヤは基線を描かない(QGIS 準拠)。生成地物が装飾を担い、
      // 下位に実線レイヤがあればそのスタイルを使う
      let effSpec = spec;
      const _dk = spec?.line?.decor?.kind;
      if (_dk && !feature.__qmlSpec && /^(markerline|hashline|arrowline|rasterline|linref|interpolated|lineburst)$/.test(_dk)) {
        const lower = (spec.lines || []).filter(l => l && !l.decor).pop();
        effSpec = { ...spec, line: lower || null };
      }
      const s = specToStyle(effSpec);
      if (s) {
        if (/Point/.test(gt)) {
          if (s.markerCanvas) {
            props._markerType = "Icon";
            props._iconUrl = s.markerCanvas.toDataURL();
            const sz = Number.isFinite(s.markerSizePx) ? Math.max(s.markerSizePx, 2)
              : s.markerCanvas.height;
            props._iconSize = [sz, sz];
            props._iconAnchor = [sz / 2, sz / 2];
          } else {
            props._markerType = "CircleMarker";
            props._radius = 5;
            props._color = s.stroke || "#ffffff";
            props._weight = 1;
            props._fillColor = s.markerColor || "#2c5ea8";
            props._fillOpacity = 1;
            props._opacity = 0.8;
          }
        } else {
          // _opacity を最終 α として渡すため _color は不透明化
          // (_fillOpacity と同じ理由: 乗算適用と置換適用の両対応)
          props._color = (s.stroke || "#2c5ea8").replace(/^rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)$/, "rgb($1,$2,$3)");
          // QML で線無し(pen=none)は描かない: _weight=0・_opacity=0
          // (styleGlobeEntity は _opacity を α 上書きに使う)
          props._weight = s.stroke ? (s.strokeWidth ?? 1.5) : 0;
          props._opacity = s.stroke ? cssColorAlpha(s.stroke) : 0;
          if (s.join) props._lineJoin = s.join;
          if (s.cap) props._lineCap = s.cap;
          if (/Polygon/.test(gt)) {
            // QML で塗り無し(brush=none)は青フォールバックせず非表示。
            // s.fill は α 込み rgba() → _fillOpacity は α を別渡しする
            const randomOnlyFill = effSpec.fillParts?.some(pt => pt.pointPattern?.random)
              && !effSpec.fillParts?.some(pt => pt.solid);
            // LinePatternFill/斜線 hatch は生成線地物(qmlDrawFeatures の
            // linePattern 展開)が本体表現。代表色で面を塗ると斜線が埋もれる
            // ため、ハッチ系のみの塗りでは多角形の面塗りを抑える(QGIS 準拠)
            const hatchOnlyFill = !!effSpec.fillParts?.length
              && !effSpec.fillParts.some(pt => pt.solid)
              && effSpec.fillParts.every(pt => pt?.linePattern || pt?.hatch);
            props._fill = !!s.fill && !randomOnlyFill && !hatchOnlyFill;
            if (props._fill) {
              // _fillOpacity を最終 α として渡し _fillColor は不透明化
              // (2D sakuzu の乗算適用・Globe の withA 置換の両方で α が一致)
              props._fillColor = s.fill.replace(/^rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)$/, "rgb($1,$2,$3)");
              props._fillOpacity = cssColorAlpha(s.fill);
            } else {
              props._fillOpacity = 0;
            }
          }
        }
        return { ...feature, properties: props };
      }
    } catch (_) { /* QML 評価失敗は既定スタイルへフォールバック */ }
  }
  if (/Point/.test(gt)) {
    const s = resolveDefaultPointStyle(props, ds.point, { color: "#2c5ea8", size: 0, opacity: 1 });
    // togeojson(KML) icon-* → 上流 sakuzu の _iconUrl 経路(KML scale1=32px基準)
    const tg = togeojsonIconSpec(props);
    if (tg) {
      const sz = Math.max(Math.round(32 * tg.scale), 4);
      props._iconUrl = tg.url;
      props._iconSize = [sz, sz];
      props._iconAnchor = tg.anchor ? [tg.anchor[0] * sz, tg.anchor[1] * sz] : [sz / 2, sz / 2];
      return { ...feature, properties: props };
    }
    // simplestyle marker-symbol → sakuzu の DivIcon 経路(_html)へ近似描画
    const sym = markerSymbolSpec(s.symbol);
    if (sym) {
      const d = Math.max(Math.round((s.size || 24) * 0.55), 20);
      props._markerType = "DivIcon";
      props._html = markerSymbolDivHtml(sym, s.color, d);
      props._iconSize = [d, d];
      props._iconAnchor = [d / 2, d / 2];
      props._className = "kasc-ssym";
      return { ...feature, properties: props };
    }
    props._markerType = "CircleMarker";
    props._radius = s.size ? defaultPointRadius(s.size) : 5;
    props._color = props.stroke ?? "#ffffff";
    props._weight = num(props["stroke-width"]) ?? 1;
    props._fillColor = s.color;
    props._fillOpacity = s.opacity ?? 1;
    props._opacity = num(props["stroke-opacity"]) ?? 1;
  } else if (/Polygon/.test(gt)) {
    const s = resolveDefaultPolygonStyle(props, ds.polygon, ds.line,
      { fill: "#3a7bd5", fillOpacity: 0.4, stroke: "#2c5ea8", strokeWidth: 1.5, strokeOpacity: 1 });
    props._color = s.stroke; props._weight = s.strokeWidth; props._opacity = s.strokeOpacity;
    props._fillColor = s.fill; props._fillOpacity = s.fillOpacity; props._fill = true;
  } else {
    const s = resolveDefaultLineStyle(props, ds.line, { color: "#2c5ea8", width: 1.5, opacity: 1 });
    props._color = s.color; props._weight = s.width; props._opacity = s.opacity;
  }
  return { ...feature, properties: props };
}

// where= オプション/view の ;where= をクライアント評価(shared/where-eval.js)で
// 描画用 GeoJSON へ適用する。item._geojson は常にフルソースを保持し
// (属性一覧・検索は全件対象の方針)、ここでは表示対象だけを絞る。
// クエリ系(gpkg/duckdb/sql)はロード時に SQL 側で絞り込み済みのため、
// 行の where= では同じ式を再評価しても結果は変わらない(冪等)。
// view の ;where= はランタイム item.where へ畳み込まれ、ここで効く
function whereFilteredGeoJson(item, geojson) {
  let fc = geojson;
  const where = item?.where;
  if (where && geojson?.features?.length) {
    if (item._whereExpr !== where) {
      item._whereExpr = where;
      try { item._wherePred = compileWhereExpression(where); }
      catch (e) {
        item._wherePred = null;
        console.warn(`${item.title}: where= の式を解釈できません`, e?.message || e);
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

// where=/;where= 変更を描画へ反映する。作図レイヤは除去→再注入、
// globe 側は注入物を作り直す。未読込エントリは次回 mount 時にフィルタが効く
async function reinjectEntry(entry) {
  const item = entry.item;
  if (!item._geojson) return;
  if (globeMode) {
    if (entry._globeDs || entry._globeImagery) {
      removeGlobeEntry(entry);
      await mountGlobeEntry(entry);
    }
    return;
  }
  if (entry.sakuzu) {
    removeSakuzuItem(entry.sakuzu);
    entry.sakuzu = injectSakuzuLayer(item, item._geojson);
  }
}

// QML ラベルの縮尺表示: zoom 範囲外の tooltip を隠す(leaflet 版
// syncLabelZoomVisibility の軽量版。衝突判定は Leaflet の declutter 非対応
// なので縮尺ゲートのみ)
function syncGsiLabelZoom() {
  if (!gmap) return;
  const z = gmap.getZoom();
  for (const entry of layerEntries) {
    const inner = entry.sakuzu?._layer?.layer || entry.sakuzu?._layer;
    try {
      inner?.eachLayer?.(l => {
        const st = l._kascLabel;
        if (!st?.zoomRange) return;
        const tipEl = l.getTooltip?.()?.getElement?.();
        if (tipEl) tipEl.style.display = (z < st.zoomRange.minZoom || z > st.zoomRange.maxZoom) ? "none" : "";
      });
    } catch (_) {}
  }
}

// 描画用地物一覧: where= フィルタ→invertedPolygon マスク→GeometryGenerator/
// CentroidFill 生成地物の展開を順に適用する。item._geojson(フルソース)を
// 汚さないよう inverted 時はジオメトリを複製した描画コピーへ適用する
function qmlDrawFeatures(item, geojson) {
  let feats = whereFilteredGeoJson(item, geojson)?.features || [];
  if (!item._qml || !feats.length) return feats;
  try {
    const draw = { type: "FeatureCollection", features: item._qml.inverted
      ? feats.map(f => f?.geometry
          ? { ...f, geometry: JSON.parse(JSON.stringify(f.geometry)) }
          : f)
      : feats.slice() };
    if (item._qml.inverted) applyInvertedMaskGeojson(draw);
    const mpp = currentMetersPerPx();
    qmlExpandGeneratedFeatures(draw, item._qml, {
      decor: { markerline: true, hashline: true, arrow: true, linref: true, interpolated: true },
      displacement: true, metersPerPx: mpp, linePattern: true });
    // pointDisplacement ズーム連動の比較基準(再注入要否の判定に使う)
    item._qmlDispMpp = mpp;
    feats = draw.features;
  } catch (_) {}
  return feats;
}

// GeoJSON を作図アイテムとして注入。visible=false なら非表示で登録のみ
// 塗り無しポリゴン内部・反転マスクの穴など Path hit-test に乗らない
// クリックをソース地物(_geojson)の包含判定で拾う。生成地物は属性で重複除外
function gsiPickPolygons(latlng) {
  const hits = [];
  const seen = new Set();
  for (const en of layerEntries) {
    // 表示状態+縮尺範囲の実効可視で判定(非描画レイヤは拾わない)
    if (!effectiveVisible(en)) continue;
    for (const f of en.item?._geojson?.features || []) {
      if (!pointInFeature(latlng.lng, latlng.lat, f)) continue;
      const p = f.properties || {};
      const key = `${layerEntries.indexOf(en)}|${f.id ?? p.id ?? JSON.stringify(
        Object.fromEntries(Object.entries(p).filter(([k]) => !k.startsWith("__kasc_"))))}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({ entry: en, f, title: splitKascTitle(en.item.title).title || en.item.title });
    }
  }
  return hits;
}

function injectSakuzuLayer(item, geojson) {
  const fc = { type: "FeatureCollection", features: qmlDrawFeatures(item, geojson).map(f => styledFeature(item, f)) };
  const layer = new G.GeoJSON(null, { geodesic: true });
  layer.addData(fc);
  // 地物クリック → 親の属性タブへ(Leaflet 版と同じ導線)。
  // G.GeoJSON は gsimaps 独自ラッパーで eachLayer を持たず、内部の実
  // L.GeoJSON は this.layer に格納されるため、それ経由で付与する
  try {
    const inner = layer.layer || layer;
    if (typeof inner.eachLayer === "function") {
      inner.eachLayer(l => {
        // GSI.GeoJSON は properties から自動で Leaflet popup を作る。
        // そのままだと QML の hidden/excludeAttributes/alias をバイパスするため、
        // 自動 popup 自体は残しつつ内容だけ Canvas 共通の属性エントリへ置き換える
        try {
          const esc = v => String(v ?? "").replace(/[&<>"']/g, ch =>
            ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
          const cleanProps = Object.fromEntries(Object.entries(l.feature?.properties || {})
            .filter(([k]) => !k.startsWith("_")));
          const entries = attrEntriesFromProps(cleanProps, qmlFieldMetaFor(item), "wms");
          const html = "<table><tbody>" + entries.map(([k, v]) =>
            `<tr><td>${esc(k)}</td><td>${esc(typeof v === "object" ? JSON.stringify(v) : v)}</td></tr>`).join("") + "</tbody></table>";
          l.getPopup?.()?.setContent?.(html);
        } catch (_) { /* popup 未生成時は属性タブのみ */ }
        l.on?.("click", ev =>
          showFeatureAttrs(l.feature?.properties || {}, splitKascTitle(item.title).title || item.title, ev, item));
      });
    }
  } catch (_) { /* クリック付与失敗は表示自体を妨げない */ }
  // QML <labeling>: iframe 内 Leaflet の permanent tooltip でラベル描画
  // (leaflet エンジンと同じ qmlLabelElement 経路。縮尺範囲は zoomend で切替)
  if (item._qml) {
    try {
      const inner = layer.layer || layer;
      if (typeof inner.eachLayer === "function") {
        inner.eachLayer(l => {
          const _p = l.feature?.properties || {};
          // LinearReferencing 生成標点: 里程テキストを直接ツールチップ化
          if (_p.__kasc_lrt != null) {
            const lrt = document.createElement("span");
            lrt.textContent = String(_p.__kasc_lrt);
            lrt.style.cssText = "color:#000;background:rgba(255,255,255,.55);font-size:10px;padding:0 2px";
            if (_p.__kasc_lrr) lrt.style.transform = `rotate(${_p.__kasc_lrr}deg)`;
            // QGIS はラベルを標点マーカーの右隣へ置く。center 配置のラベル箱は
            // 標点を覆いマーカーが見えなくなるため、マーカー半径 + label_offset
            // 分だけ右へずらす(__kasc_lro = label_offset の px 値)
            const mPx = l.feature?.__qmlSpec?.markers?.[0]?.sizePx
              ?? l.feature?.__qmlSpec?.markers?.[0]?.imgSizePx ?? 8;
            const [lrx, lry] = String(_p.__kasc_lro ?? "0,0").split(",").map(Number);
            l.bindTooltip(lrt, { permanent: true, direction: "right", className: "kasc-label", interactive: false,
              offset: [Math.round(mPx / 2 + 2 + (lrx || 0)), Math.round(lry || 0)] });
            return;
          }
          const el = qmlLabelElement(item._qml, _p);
          if (!el) return;
          const spec = el._kascLabelSpec || {};
          const [ox, oy] = spec.pixelOffsetOf ? spec.pixelOffsetOf() : [0, 0];
          l._kascLabel = {
            spec,
            zoomRange: spec.labelScale ? {
              minZoom: spec.labelScale.maxScale ? resToZoom(spec.labelScale.maxScale * 0.00028, gmap?.getCenter?.().lat ?? 0) : 0,
              maxZoom: spec.labelScale.minScale ? resToZoom(spec.labelScale.minScale * 0.00028, gmap?.getCenter?.().lat ?? 0) : 99,
            } : null,
          };
          l.bindTooltip(el, { permanent: true, direction: "center", className: "kasc-label", interactive: false, offset: [ox, oy] });
        });
      }
    } catch (_) { /* ラベル付与失敗は表示自体を妨げない */ }
    syncGsiLabelZoom();
  }
  const title = item.title || "layer";
  const fileName = /\.[a-z0-9]+$/i.test(title) ? title : `${title}.geojson`;
  const sk = new G.SakuzuListItem(
    sakuzu, G.SakuzuListItem.GEOJSON, title, fileName, layer,
    item.visible !== false, false, null);
  sakuzu._list.push(sk);
  sakuzu.fire("change");
  return sk;
}

function removeSakuzuItem(sk) {
  if (!sk) return;
  try { sk.setVisible(false); } catch (_) {}
  const idx = sakuzu._list.indexOf(sk);
  if (idx >= 0) sakuzu._list.splice(idx, 1);
  sakuzu.fire("change");
}

// ---- ベースマップ ----
// 地理院タイルの base: 行は gsimaps の baseLayer.setActiveId、それ以外の
// xyz/wms/wmts 系は外部タイルとして登録して select で切り替える
function tileUrlOf(item) {
  const url = resolveKascUrl(item.url, lastBaseUrl);
  if (item.type === "wms") return buildWmsTileTemplate(url, item.opts || {});
  if (item.type === "wmts") return buildWmtsTileTemplate(url, item.opts || {});
  return url;
}

// タイル行 → 中間層管理の Leaflet tileLayer。
// gsimaps の外部タイル機構(appendOutSideTile)は refreshTileList で tileList が
// 全置換され消えるため使わず、同一オリジンの Leaflet に直接載せて管理する
function createTileLayer(item) {
  const w = frame.contentWindow;
  const opts = item.opts || {};
  const layerOpts = {
    minZoom: opts.minzoom ? Number(opts.minzoom) : undefined,
    maxZoom: opts.maxzoom ? Number(opts.maxzoom) : undefined,
    attribution: layerAttribution(item) || "",
    opacity: opts.opacity != null ? Number(opts.opacity) : 1,
    // base 行は GSI タイルと同じ低 zIndex、オーバーレイはその上
    zIndex: item.type === "base" ? 1 : 10,
  };
  // undefined だと Leaflet 既定値('abc')を undefined で上書きし _getSubdomain が
  // 落ちるため、値がある時だけ渡す
  if (opts.subdomains) layerOpts.subdomains = String(opts.subdomains);
  // wms: は Leaflet ネイティブの WMS タイルレイヤを使う(engine-wms 監査)。
  // 通常の tileLayer では {bbox-epsg-3857} トークンを解決できず
  // getTileUrl が例外となりタイルが一切描画されないため。
  // URL が既に bbox=/{bbox} を含む完全テンプレートの場合のみ素の tileLayer へ回す
  if (item.type === "wms" && w.L.tileLayer.wms) {
    const rawUrl = resolveKascUrl(item.url, lastBaseUrl);
    if (!/[?&]bbox=/i.test(rawUrl) && !/\{bbox/i.test(rawUrl)) {
      const wmsOpts = {
        layers: opts.layers ?? "",
        styles: opts.styles ?? "",
        format: opts.format || "image/png",
        transparent: !/^(false|0|off)$/i.test(String(opts.transparent ?? "true")),
        version: opts.version || "1.1.1",
        tileSize: Number(opts.tilesize) || 256,
        ...layerOpts,
      };
      // WMS 仕様の任意パラメータをパススルー
      if (opts.bgcolor) wmsOpts.BGCOLOR = String(opts.bgcolor);
      if (opts.time) wmsOpts.TIME = String(opts.time);
      if (opts.elevation) wmsOpts.ELEVATION = String(opts.elevation);
      if (opts.exceptions) wmsOpts.EXCEPTIONS = String(opts.exceptions);
      if (opts.sld) wmsOpts.SLD = String(opts.sld);
      if (opts.sld_body || opts.sldbody) wmsOpts.SLD_BODY = String(opts.sld_body || opts.sldbody);
      for (const [k, v] of Object.entries(opts)) {
        if (/^dim_[a-z0-9_]+$/i.test(k) && v !== undefined && v !== null && v !== "") wmsOpts["DIM_" + k.slice(4).toUpperCase()] = String(v);
      }
      const wmsLayer = w.L.tileLayer.wms(rawUrl, wmsOpts);
      if (kascOptOn(opts.proxy)) {
        const directTileUrl = wmsLayer.getTileUrl.bind(wmsLayer);
        wmsLayer.getTileUrl = coords => fetchProxyGetUrl(directTileUrl(coords), true);
      }
      return wmsLayer;
    }
  }
  const tileTemplate = item.type === "wmts"
    ? fetchProxyTemplateUrl(tileUrlOf(item), kascOptOn(opts.proxy))
    : tileUrlOf(item);
  return w.L.tileLayer(tileTemplate, layerOpts);
}

// ---- レイヤー行 ----
// 縮尺表示(minScale=/maxScale=) → ズーム範囲(Leaflet 系 gmap.getZoom と同じ
// 256px 基準)。範囲外は effectiveVisible=false として出し分ける
function scaleZoomOk(item) {
  const r = kascScaleZoomRange(item.opts || {}, gmap?.getCenter?.().lat ?? 0);
  if (!r || !gmap) return true;
  const z = gmap.getZoom();
  if (r.minZoom != null && z < r.minZoom) return false;
  if (r.maxZoom != null && z > r.maxZoom) return false;
  return true;
}
function effectiveVisible(entry) {
  return entry.item.visible !== false && scaleZoomOk(entry.item);
}

function applyEntryVisibility(entry) {
  const on = effectiveVisible(entry);
  if (globeMode) {
    // map 参照は死んでいるため globe 注入物の表示だけ同期する
    if (entry._globeDs) entry._globeDs.show = on;
    if (entry._globeImagery) entry._globeImagery.show = on;
    return;
  }
  if (entry.sakuzu) entry.sakuzu.setVisible(on);
  if (entry.tileLayer && gmap) {
    if (on && !gmap.hasLayer(entry.tileLayer)) gmap.addLayer(entry.tileLayer);
    else if (!on && gmap.hasLayer(entry.tileLayer)) gmap.removeLayer(entry.tileLayer);
  }
}

function focusEntry(entry) {
  const env = entry.item._env || (entry.item._geojson && geojsonExtent(entry.item._geojson));
  if (globeMode) {
    if (env) globeFitBounds(env.west, env.south, env.east, env.north);
    return;
  }
  if (!gmap) return;
  if (env) gmap.fitBounds([[env.south, env.west], [env.north, env.east]], { padding: [40, 40] });
  else if (entry.sakuzu?._layer?.getBounds) {
    try { const b = entry.sakuzu._layer.getBounds(); if (b?.isValid?.()) gmap.fitBounds(b, { padding: [40, 40] }); } catch (_) {}
  }
}

async function mountEntry(entry, preloaded) {
  const item = entry.item;
  if (globeMode) { await mountGlobeEntry(entry, preloaded); return; }
  if (VECTOR_TYPES.has(item.type)) {
    const result = preloaded?.geojson ? { geojson: preloaded.geojson } : await loadVectorItem(item, lastBaseUrl, viewRanges(), vectorHooks);
    item._geojson = result.geojson;
    item._env = (result.geojson._sourceEnv || geojsonExtent(result.geojson)) || null;
    if (result.viewportQuery) item._viewportQuery = true;
    if (item.opts?.style && !item._qml) {
      try { item._qml = await loadCompiledQml(item.opts.style, lastBaseUrl, "gsimaps"); }
      catch (_) { /* QML コンパイル失敗は既定スタイルへ */ }
    }
    entry.sakuzu = injectSakuzuLayer(item, item._geojson);
    return;
  }
  if (TILE_TYPES.has(item.type) || item.type === "base") {
    entry.tileLayer = createTileLayer(item);
    if (item.visible !== false && gmap) gmap.addLayer(entry.tileLayer);
    return;
  }
  throw new Error(`未対応の行: ${item.type}`);
}

function unmountEntry(entry) {
  removeGlobeEntry(entry);
  if (entry.sakuzu) { removeSakuzuItem(entry.sakuzu); entry.sakuzu = null; }
  if (entry.tileLayer && gmap?.hasLayer(entry.tileLayer)) gmap.removeLayer(entry.tileLayer);
  entry.tileLayer = null;
}

// viewportQuery 行は表示範囲変化で再取得が必要（moveend で再注入）
async function reloadEntryData(entry) {
  const wasVisible = effectiveVisible(entry);
  removeSakuzuItem(entry.sakuzu);
  entry.sakuzu = null;
  const result = await loadVectorItem(entry.item, lastBaseUrl, viewRanges(), vectorHooks);
  entry.item._geojson = result.geojson;
  entry.item._env = (result.geojson._sourceEnv || geojsonExtent(result.geojson)) || null;
  if (globeMode) {
    removeGlobeEntry(entry);
    await mountGlobeEntry(entry);
    if (!wasVisible) entry.item.visible = false;
    applyEntryVisibility(entry);
    return;
  }
  entry.sakuzu = injectSakuzuLayer(entry.item, result.geojson);
  if (!wasVisible) entry.sakuzu.setVisible(false);
}

// レイヤーの絞り込み条件を適用する（他エンジンの ⏷ フィルタ編集・属性テーブル
// SQL ダイアログ「レイヤフィルタ」の共通経路）。非クエリ系は item.where の
// クライアント評価、sql:/ogrsql:・bbox 連動はクエリ本文の書換えで再読み込み
async function applyEntryQueryFilter(entry, value) {
  const item = entry.item;
  const isSql = item.type === "sql" || item.type === "ogrsql";
  const oldLine = item.line;
  if (isSql) {
    if (!value) return;
    item.url = value;
    item.line = `${item.type}:${item.title} | ${value}${item.visible === false ? " | off" : ""}`;
  } else {
    item.where = value || undefined;
    if (oldLine) item.line = rewriteKascLineOpt(oldLine, "where", value);
  }
  if (oldLine && item.line && item.line !== oldLine) {
    inspectorInput.value = inspectorInput.value
      .split(/\r?\n/).map(l => (l.trim() === oldLine ? item.line : l)).join("\n");
  }
  if (entry.pending || entry.unsupported) { renderLayerRows(); return; }
  try {
    if (isSql || item._viewportQuery || isViewportQueryItem(item)) await reloadEntryData(entry);
    else await reinjectEntry(entry);
    attrWidget.refresh();
    // QGIS ライブ連携: フィルタ変更をプロジェクトへ書き戻す
    liveWritebackEntries(layerEntries);
  } catch (e) {
    console.warn("フィルタ再読み込み失敗:", item.title, e);
  }
}

function viewBounds() {
  if (globeMode) {
    const { viewer, C } = globeApis();
    try {
      const r = viewer?.camera.computeViewRectangle();
      if (r) {
        return {
          west: C.Math.toDegrees(r.west), south: C.Math.toDegrees(r.south),
          east: C.Math.toDegrees(r.east), north: C.Math.toDegrees(r.north),
        };
      }
    } catch (_) { /* 範囲取得失敗時は全件読込へフォールバック */ }
    return null;
  }
  if (!gmap) return null;
  const b = gmap.getBounds();
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
}

// loadVectorItem の bounds 形式 {ranges:[{west,east}],south,north} へ変換する
// (viewBounds() 自体は geoTools/minimap の {west,south,east,north} 規約を維持)
function viewRanges() {
  const b = viewBounds();
  if (!b) return null;
  const ranges = b.west <= b.east
    ? [{ west: b.west, east: b.east }]
    : [{ west: b.west, east: 180 }, { west: -180, east: b.east }];
  return { ranges, south: b.south, north: b.north };
}

let viewportReloadTimer = null;
function scheduleViewportReload() {
  clearTimeout(viewportReloadTimer);
  viewportReloadTimer = setTimeout(() => {
    for (const e of layerEntries) {
      if (e.item.liveSource && effectiveVisible(e)) { void reloadLiveEntry(e); continue; }
      if (e.item._viewportQuery && effectiveVisible(e)) reloadEntryData(e).catch(console.error);
      // bbox=auto / :bbox の初回読込に失敗したレイヤーは移動後の表示範囲で自動リトライする
      else if (e.failed && effectiveVisible(e) && isViewportQueryItem(e.item)) {
        e.failed = false; e.error = "";
        mountEntry(e).then(() => renderLayerRows())
          .catch(async err => { e.failed = true; e.error = (await diagnoseHubLayerError(e.item, err))?.message || String(err); renderLayerRows(); });
      }
    }
  }, 400);
}

// 現在の表示範囲を [w,s,e,n] (EPSG:4326) で返す。アンチメリディアン
// 跨ぎは全経度幅へ畳む(liveQueryFeatures の bbox= 引き渡し用)
function viewBbox4326() {
  const b = viewBounds();
  if (!b) return null;
  if (b.west > b.east) return [-180, b.south, 180, b.north];
  return [b.west, b.south, b.east, b.north];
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
      applyEntryVisibility(inKasc);
      maybeLoadEntry(inKasc);
      renderLayerRows();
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
  const entry = { item, pending: true };
  layerEntries.push(entry);
  renderLayerRows();
  try {
    await mountEntry(entry);
    applyEntryVisibility(entry);
  } catch (err) {
    entry.failed = true;
    entry.error = String(err?.message || err);
  }
  entry.pending = false;
  renderLayerRows();
  return { added: fc.features.length, truncated: !!data.truncated };
}

// liveSource レイヤーの表示範囲追従再取得(moveend→scheduleViewportReload
// から呼ばれる)。_geojson を差し替えて reinjectEntry で再注入する
async function reloadLiveEntry(entry) {
  const t = entry.item.liveSource?.title;
  if (!t) return;
  const data = await liveQueryFeatures(t, { bbox: viewBbox4326(), limit: 10000 });
  if (!data?.ok) return;
  entry.item._geojson = data.geojson
    || { type: "FeatureCollection", features: [] };
  entry.item._env = (entry.item._geojson?._sourceEnv || geojsonExtent(entry.item._geojson)) || null;
  await reinjectEntry(entry);
}

// ---- 属性 ----
const attrContentEl = () => document.getElementById("attr-content");

// ---- WMS GetFeatureInfo(地図クリックの属性問い合わせ) ----
// クリック系の属性表示は renderClickAttr 経由に統一し、最新 records を保持する。
// WMS の応答は非同期のため、到着時に保持中の records へ追記して再描画する
let lastClickAttrRecords = [];
let wmsClickSeq = 0;
function renderClickAttr(el, records, opts) {
  if (el === attrContentEl()) lastClickAttrRecords = records || [];
  renderAttrContent(el, records, opts);
}
function fireWmsFeatureInfo(latlng) {
  if (!latlng || !gmap) return;
  const wmsItems = layerEntries.filter(en =>
    en.item?.type === "wms" && en.item.visible !== false).map(en => en.item);
  if (!wmsItems.length) return;
  const seq = ++wmsClickSeq;
  const b = gmap.getBounds();
  const degWin = wmsDegWindow(b.getEast() - b.getWest(), gmap.getSize()?.x || 1);
  void queryWmsFeatureInfos(wmsItems, latlng.lng, latlng.lat, degWin).then(wmsRecs => {
    if (seq !== wmsClickSeq || !wmsRecs.length) return;
    // ベクターヒット無しのクリックでも結果を見せるため属性タブを開く
    window.switchPanelTab?.("attr");
    renderClickAttr(attrContentEl(), [...lastClickAttrRecords, ...wmsRecs]);
  });
}

// iframe 内地物クリック → 属性タブへ表示。`_`-props(中間層の内部スタイル値)は除く
function showFeatureAttrs(props, title, ev, item = null) {
  if (geoTools.isActive()) return; // ツールモード中は頂点拾い優先
  const el = attrContentEl();
  if (!el) return;
  // 選択ハイライト(クリックした地物を選択色/反転色で強調)
  try {
    const lyr = ev?.propagatedFrom || ev?.target || ev?.layer;
    const feat = lyr?.feature || ev?.feature;
    const gjson = feat?.geometry ? feat : lyr?.toGeoJSON?.();
    // 反転マスク領域(元地物の外側)のクリックは論理地物ヒットではない。
    // 包含判定フォールバックで実際に含まれる地物のみ選択する
    if (gjson?.geometry && ev?.latlng && isWorldMaskedGeom(gjson.geometry)
        && !pointInFeature(ev.latlng.lng, ev.latlng.lat, gjson)) {
      const hits = gsiPickPolygons(ev.latlng);
      updateLocalSelection(hits.map(h => ({
        feature: { ...h.f, geometry: logicalPickGeom(h.f.geometry) || h.f.geometry }, baseCss: null })));
      // マスク領域のみのクリックは空白クリックと同等(地物無し=空表示)
      renderClickAttr(el, hits.map(h => ({ title: h.title,
        entries: attrEntriesFromProps(Object.fromEntries(
          Object.entries(h.f.properties || {}).filter(([k]) => !k.startsWith("_"))),
          qmlFieldMetaFor(h.entry?.item), "wms") })));
      return;
    }
    updateLocalSelection(gjson?.geometry
      ? [{ feature: { ...gjson, geometry: logicalPickGeom(gjson.geometry) || gjson.geometry },
          baseCss: lyr?.options?.fillColor || lyr?.options?.color || null }]
      : []);
  } catch (_) { /* ハイライト失敗は無視 */ }
  const clean = {};
  for (const [k, v] of Object.entries(props || {})) if (!k.startsWith("_")) clean[k] = v;
  // QGIS ライブ連携: クリック地物を QGIS 側の選択へ逆通知(#62)
  try {
    const fid = ev?.latlng == null ? props?.id : (ev?.feature?.id ?? props?.id);
    liveNotifySelection({
      layer: title || "",
      longitude: ev?.latlng?.lng, latitude: ev?.latlng?.lat,
      ...(Number.isFinite(Number(fid)) ? { ids: [Number(fid)] } : {}),
    });
  } catch (_) { /* 逆通知失敗は無視 */ }
  renderClickAttr(el, [{ title: title || null, entries: attrEntriesFromProps(clean, qmlFieldMetaFor(item), "wms") }]);
}

// QGIS 側選択 → 地物ハイライト(#62 双方向)。iframe内 Leaflet へ黄色オーバーレイ
let qgisSelOverlay = null;
function applyQgisSelection(sel) {
  const w = frame.contentWindow;
  try { if (qgisSelOverlay) { gmap?.removeLayer(qgisSelOverlay); } } catch (_) {}
  qgisSelOverlay = null;
  try {
    if (!w?.L || !gmap || globeMode) return;
    const specs = Array.isArray(sel?.layers) ? sel.layers
      : (sel?.layer || Array.isArray(sel?.ids) ? [sel] : []);
    const features = [...(Array.isArray(sel?.features) ? sel.features : [])];
    for (const spec of specs) {
      const title = String(spec.layer || spec.title || "").trim();
      const leaf = title.split("/").pop();
      const ids = new Set((spec.ids || []).map(v => String(v)));
      const entry = layerEntries.find(e => String(e.item?.title || "") === title)
        || layerEntries.find(e => String(e.item?.title || "").split("/").pop() === leaf);
      for (const f of entry?.item?._geojson?.features || []) {
        const fid = f?.id ?? f?.properties?.id ?? f?.properties?.fid;
        if (fid != null && ids.has(String(fid))) features.push(f);
      }
    }
    if (!features.length) return;
    const c = getSelectionColor();
    qgisSelOverlay = w.L.geoJSON({ type: "FeatureCollection", features }, {
      interactive: false,
      style: { color: c, weight: SEL_LINE_WIDTH, fillColor: c, fillOpacity: SEL_FILL_ALPHA },
      pointToLayer: (f, ll) => w.L.circleMarker(ll, { radius: SEL_POINT_RADIUS, color: SEL_POINT_OUTLINE, weight: 1.5, fillColor: c, fillOpacity: 1 }),
    }).addTo(gmap);
  } catch (_) { /* ハイライト失敗は無視 */ }
}

// ---- 地物選択ハイライト(地図上のクリックで選択した地物を強調) ----
// QGIS の「選択地物表示」に相当。QGIS 側選択(qgisSelOverlay)とは別オーバーレイで
// 保持し、互いの更新で消し合わない。iframe 内 Leaflet へ重ねる
let localSelOverlay = null;
const localSelPicked = []; // {feature: GeoJSON, baseCss} 設定変更時の再描画用
function renderLocalSelection() {
  const w = frame.contentWindow;
  try { if (localSelOverlay) { gmap?.removeLayer(localSelOverlay); } } catch (_) {}
  localSelOverlay = null;
  try {
    if (!w?.L || !gmap || globeMode) return;
    const features = localSelPicked.map(p => tagSelectionFeature(p.feature, p.baseCss));
    if (!features.length) return;
    localSelOverlay = w.L.geoJSON({ type: "FeatureCollection", features }, {
      interactive: false,
      style: f => {
        const c = selColorOf(f);
        return { color: c, weight: SEL_LINE_WIDTH, fillColor: c, fillOpacity: SEL_FILL_ALPHA };
      },
      pointToLayer: (f, ll) => w.L.circleMarker(ll, {
        radius: SEL_POINT_RADIUS, color: SEL_POINT_OUTLINE, weight: 1.5,
        fillColor: selColorOf(f), fillOpacity: 1,
      }),
    }).addTo(gmap);
  } catch (_) { /* ハイライト失敗は無視 */ }
}
function updateLocalSelection(list) {
  localSelPicked.length = 0;
  for (const p of list || []) {
    if (p?.feature?.geometry) localSelPicked.push({ feature: p.feature, baseCss: p.baseCss || null });
  }
  renderLocalSelection();
}

function focusFeatureExtent(feature) {
  const env = geojsonExtent({ type: "FeatureCollection", features: feature ? [feature] : [] });
  if (globeMode) {
    if (env) globeFitBounds(env.west, env.south, env.east, env.north);
    return;
  }
  if (!gmap) return;
  if (env) gmap.fitBounds([[env.south, env.west], [env.north, env.east]], { padding: [50, 50] });
}

// 「属性テーブル」ボトムシート(Leaflet 版と同じ共有ウィジェット)
const attrWidget = createAttrWidget({
  listLayers: () => layerEntries
    .map((entry, i) => ({ id: String(i), title: splitKascTitle(entry.item.title).title || entry.item.title || entry.item.url, entry }))
    .filter(o => VECTOR_TYPES.has(o.entry.item.type)),
  getFeatures: async entry => {
    const item = entry.item;
    // bbox 連動クエリ系は表示範囲分しか持たないため、属性一覧は全件読込にする
    if (isViewportQueryItem(item)) {
      const { geojson } = await loadVectorItem(item, lastBaseUrl, null, vectorHooks);
      return { features: geojson?.features || [] };
    }
    if (!item._geojson && !entry.failed) await mountEntry(entry);
    if (entry.failed) throw new Error(entry.error || "load failed");
    // 表示範囲連動クエリ系は _geojson が表示中範囲分のみの旨をウィジェットへ伝える
    return { features: item._geojson?.features || [], partial: !!item._viewportQuery };
  },
  focusFeature: focusFeatureExtent,
  // 「フィルター反映」: 絞り込み行だけを描画へ残す(表示限定)。
  // reinjectEntry が作図レイヤ・globe の両経路で whereFilteredGeoJson を通す
  setMapFilter: async (layer, predicate) => {
    const item = layer.entry.item;
    item._attrMapFilter = predicate || null;
    await reinjectEntry(layer.entry);
  },
  // SQL ダイアログの「レイヤフィルタ」: where=/クエリ書換え(下記 applyEntryQueryFilter)
  applyLayerFilter: async (layer, value) => {
    await applyEntryQueryFilter(layer.entry, value);
    return true;
  },
  // SELECT 実行時の FROM 名解決(ogrsql: 行と同じフック)
  resolveLayer: vectorHooks.resolveLayer,
  getBaseUrl: () => lastBaseUrl,
});
document.getElementById("attr-widget-open")?.addEventListener("click", () => {
  attrWidget.open(attrContentEl()?.dataset.layerId || null);
});

// ---- パネル ----
function updateLoadProgress(done, total, label) {
  const el = document.getElementById("load-progress");
  const bar = document.getElementById("load-progress-bar");
  document.getElementById("load-progress-text").textContent =
    total ? `読込中 ${done}/${total}${label ? ` ${label}` : ""}` : "";
  bar.style.width = total ? `${Math.round(done / total * 100)}%` : "0";
  el.hidden = done >= total;
}

// レイヤ行のステータス領域を entry の状態(読込中/失敗)へ同期する
function syncRowStatus(entry) {
  const el = entry.statusEl;
  if (!el) return;
  el.classList.toggle("loading", !!entry.pending);
  el.classList.toggle("failed", !entry.pending && !!entry.failed);
  el.textContent = entry.pending ? "" : entry.failed ? "失敗" : "";
  el.title = entry.failed ? String(entry.error || "") : "";
}

// style 未指定ベクターの自動凡例: Leaflet 版と同じ既定色スウォッチ spec を
// 先頭地物のジオメトリ種別から作る
function defaultLegendSpec(item) {
  if (!VECTOR_TYPES.has(item.type)) return null;
  for (const f of item._geojson?.features || []) {
    const spec = defaultVectorLegendSpec(f?.geometry?.type || "");
    if (spec) return spec;
  }
  return null;
}

// ---- 凡例タブ: legend: 画像とレイヤ凡例を1つのセレクタで切替表示する ----
// 選択中は legendPickerState.selected で保持し、再描画で維持する。
// 本エンジンの QML は基本スタイル(_props)のみ対応のため、凡例は spec があれば生成・無ければ既定スウォッチ
const legendPickerState = {};
// legend: 行で指定された凡例画像(buildFromDoc で収集)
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
// 凡例タブの行チェック/全表示ボタンからのシンボル表示切替
// (QML 接続時に他エンジンと同じ _legendHidden 機構が使えるよう共通形で用意)
function setLegendSymbol(item, symbolName, visible) {
  item._legendHidden ||= new Set();
  if (visible) item._legendHidden.delete(symbolName);
  else item._legendHidden.add(symbolName);
  if (!item._legendHidden.size) item._legendHidden = null;
  const entry = (layerEntries || []).find(e => e.item === item);
  if (entry) { applyEntryVisibility(entry); renderLegendPicker(); }
}
function setAllLegendSymbols(item, visible) {
  const names = (item?._qml?.legend || []).map(le => le.symbolName).filter(Boolean);
  if (!names.length) return;
  item._legendHidden = visible ? null : new Set(names);
  const entry = (layerEntries || []).find(e => e.item === item);
  if (entry) { applyEntryVisibility(entry); renderLegendPicker(); }
}
function renderLegendPicker() {
  const parent = document.getElementById("legends");
  if (!parent) return;
  const layers = legendPickerLayers();
  let box = parent.querySelector(".legend-layer-picker");
  if (!layers.length && !legendTabImages.length) { box?.remove(); return; }
  if (!box) {
    box = document.createElement("div");
    box.className = "legend-layer-picker";
    parent.append(box);
  }
  renderLayerLegendPicker(box, { images: legendTabImages, layers }, { swatchUrl: qmlLegendSwatchDataUrl, state: legendPickerState, ariaLabel: "凡例を表示するレイヤ", imageGroupLabel: "凡例画像", layerGroupLabel: "レイヤ", onToggleSymbol: setLegendSymbol, onToggleAll: setAllLegendSymbols });
}

function buildLayerRow(entry, exclusive, radioName) {
  const item = entry.item;
  const wrap = document.createElement("div");
  wrap.className = "layer-item";
  const row = document.createElement("label");
  row.className = "layer-row";

  // 他エンジンの凡例トグル列に相当するスペーサを置き、
  // チェックボックスの左位置を全行で揃える
  const sp = document.createElement("span");
  sp.className = "layer-legend-toggle-spacer";
  sp.setAttribute("aria-hidden", "true");
  row.append(sp);

  const cb = document.createElement("input");
  cb.type = exclusive ? "radio" : "checkbox";
  // 未対応形式も session-state 正典の一覧どおり行は残し、グレーアウト＋
  // 操作不可で示す(行を消すと正典のレイヤ構成と見た目が乖離する)
  if (entry.unsupported) { cb.disabled = true; row.style.opacity = ".45"; row.title = "このエンジン未対応の形式(Cesium 版で対応)"; }
  if (exclusive) cb.name = radioName;
  if (exclusive) {
    cb.addEventListener("pointerdown", () => { cb._wasChecked = cb.checked; });
    cb.addEventListener("click", () => { if (cb._wasChecked) { cb.checked = false; cb.dispatchEvent(new Event("change")); } });
  }
  cb.checked = item.visible !== false;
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
    if (cb.checked) maybeLoadEntry(entry);
    entry._groupCtl?.sync();
    // QGIS ライブ連携: 表示切替をプロジェクトへ書き戻す
    liveWritebackEntries(layerEntries);
  });
  row.append(cb);

  const statusEl = document.createElement("span");
  statusEl.className = "layer-status";
  entry.statusEl = statusEl;
  syncRowStatus(entry);

  const legendSpec = defaultLegendSpec(item);
  if (legendSpec) {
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
    name.addEventListener("click", ev => {
      ev.preventDefault(); ev.stopPropagation();
      attrWidget.open(String(layerEntries.indexOf(entry)));
    });
  }
  row.append(name, statusEl);

  const fb = document.createElement("button");
  fb.type = "button";
  fb.className = "layer-focus";
  fb.textContent = "📍";
  fb.title = "レイヤーへ移動";
  fb.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); focusEntry(entry); });
  row.append(fb);
  wrap.append(row);
  return wrap;
}

const expandedLayerGroups = new Set();

// "グループ/レイヤ名"（"//"は排他グループ）でグループセクション化する。
// Leaflet 版と同じ構造: 折りたたみ・グループチェック(不確定表示)・排他バッジ
function renderLayerRows() {
  const box = document.getElementById("layers");
  box.replaceChildren();
  const grouped = new Map();
  for (const entry of layerEntries) {
    const sp = splitKascTitle(entry.item.title);
    entry._leaf = sp.title;
    const key = `${sp.group}|${sp.exclusiveGroup ? "exclusive" : "regular"}`;
    if (!grouped.has(key)) grouped.set(key, { group: sp.group, exclusive: sp.exclusiveGroup, members: [] });
    grouped.get(key).members.push(entry);
  }

  for (const { group, exclusive, members } of grouped.values()) {
    for (const e of members) e._siblings = members;
    if (!group) {
      for (const e of members) box.append(buildLayerRow(e, false, null));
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
    box.append(section);

    const ctl = {
      sync() {
        const anyOn = members.some(e => e.item.visible !== false);
        gcb.checked = anyOn;
        gcb.indeterminate = !exclusive && anyOn && members.some(e => e.item.visible === false);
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
        const on = gcb.checked ? (members.find(e => e.item.visible !== false) || members[0]) : null;
        for (const e of members) {
          e.item.visible = e === on;
          if (e.cb) e.cb.checked = e === on;
          applyEntryVisibility(e);
          if (e === on) maybeLoadEntry(e);
        }
      } else {
        for (const e of members) {
          e.item.visible = gcb.checked;
          if (e.cb) e.cb.checked = gcb.checked;
          applyEntryVisibility(e);
          maybeLoadEntry(e);
        }
      }
      ctl.sync();
      // QGIS ライブ連携: グループ表示切替をプロジェクトへ書き戻す
      liveWritebackEntries(layerEntries);
    });
  }

  const unsup = document.getElementById("unsupported");
  unsup.textContent = currentUnsupported.length
    ? `未対応行: ${[...new Set(currentUnsupported.map(i => i.type))].join(", ")}（Cesium 版で対応）`
    : "";
  // 凡例タブのレイヤ選択凡例も最新へ追従させる
  renderLegendPicker();
}

// ---- テーマ ----
function updateThemeSelect(themes) {
  currentThemes = themes || [];
  fillThemeSelect(themeSelect, currentThemes);
}
function applyKascTheme(theme) {
  const show = themeShowSet(theme);
  for (const e of layerEntries) {
    e.item.visible = show == null || kascTitleInTheme(e.item.title, show);
    applyEntryVisibility(e);
    maybeLoadEntry(e);
  }
  renderLayerRows();
  inspectorInput.value = rewriteKascVisibility(inspectorInput.value, show);
  // QGIS ライブ連携: テーマ適用をプロジェクトへ書き戻す
  liveWritebackEntries(layerEntries, { theme: theme?.name });
}
themeSelect?.addEventListener("change", () => {
  const theme = currentThemes.find(t => t.name === themeSelect.value);
  if (theme) applyKascTheme(theme);
});

// レイヤ一覧: 全グループの一括展開/折りたたみ
document.getElementById("layer-expand-all")?.addEventListener("click", () => {
  setAllLayerGroupsExpanded(document.getElementById("layers"), expandedLayerGroups, true);
});
document.getElementById("layer-collapse-all")?.addEventListener("click", () => {
  setAllLayerGroupsExpanded(document.getElementById("layers"), expandedLayerGroups, false);
});

// ---- ビュー(view: 行。表示+フィルタ+カメラ+背景を束ねた目的別プリセット) ----

// ビュー適用前の状態を記録する。ビュー解除でこの状態へ戻す
function captureViewSnapshot() {
  const items = new Map();
  for (const e of layerEntries) {
    items.set(e.item, { visible: e.item.visible !== false, where: e.item.where });
  }
  let camera = null;
  try {
    if (globeMode) camera = globeViewInfo();
    else if (gmap) {
      const c = gmap.getCenter();
      camera = { latitude: c.lat, longitude: c.lng, zoom: gmap.getZoom() };
    }
  } catch (_) { /* 視点取得失敗は無視 */ }
  return {
    items, camera,
    baseIndex: Number(document.getElementById("basemap-select")?.value ?? -1),
  };
}

// ビューのメンバレイヤーか( `*` は全レイヤー)。where/style 適用対象の判定に使う
function viewHasLayer(view, item, show) {
  if (show == null) return true;
  return kascTitleInTheme(item.title, show);
}

// レイヤーに対応するビュー側指定(styles/wheres マップ。フルパス→葉名の順で照合)
function viewSpecFor(view, mapName, item) {
  const map = view?.[mapName] || {};
  const key = normKascTitle(item.title);
  return map[key] ?? map[key.split("/").pop()];
}

// ビュー適用: 表示+フィルタを反映して再描画し、背景・カメラを後続適用する。
// 初回適用時はスナップショットを取る(ビュー解除で復元)
async function applyKascView(view) {
  if (!view) return;
  if (!viewSnapshot) viewSnapshot = captureViewSnapshot();
  activeViewName = view.name || null;
  const show = themeShowSet(view);
  const all = show == null;
  for (const e of layerEntries) {
    const item = e.item;
    item.visible = all || kascTitleInTheme(item.title, show);
    if (viewHasLayer(view, item, show)) {
      // ビューのメンバレイヤーは ;where= がなくてもフィルタ解除まで含めて
      // ビュー指定を正とする(スナップショットで解除時に復元される)
      item.where = viewSpecFor(view, "wheres", item) || undefined;
      // ;style= の QML 差替はこのエンジン未対応(QML→_props 変換が無い)
      if (viewSpecFor(view, "styles", item)) {
        console.warn(`view:${view.name}: ;style= は gsimaps エンジン未対応です`, item.title);
      }
    }
    // フィルタ変更を描画へ反映(未読込エントリは何もしない)
    await reinjectEntry(e);
    if (!e.unsupported) applyEntryVisibility(e);
    if (item.visible !== false) maybeLoadEntry(e);
  }
  renderLayerRows();
  // inspector テキストの on/off と where= を同期(テーマ適用と同じ規則。
  // sql: 行はクエリ文字列が本文のため where= フィールドを書かない)
  const lines = inspectorInput.value.split(/\r?\n/);
  for (const e of layerEntries) {
    const item = e.item;
    if (!item.line) continue;
    const idx = lines.indexOf(item.line);
    let newLine = rewriteKascLineVisibility(item.line, show);
    if (item.type !== "sql" && item.type !== "ogrsql" && viewHasLayer(view, item, show)) {
      newLine = rewriteKascLineOpt(newLine, "where", item.where ?? null);
    }
    if (idx >= 0) lines[idx] = newLine;
    item.line = newLine;
  }
  inspectorInput.value = lines.join("\n");
  // 背景地図(base=)・カメラ(cam=)は view:/portal data-* 共通ヘルパーへ
  if (view.base) applyViewBase(view.base, `view:${view.name}`);
  if (view.cam) applyViewCam(view.cam, `view:${view.name}`);
  kascPortal().updateButton();
}

// view base=/portal data-base= 共通: ベースマップ select の値を切替える。
// none/off/なし/透明 は「ベースマップなし」。タイトル/葉名/GSIベースID の順で照合
function applyViewBase(rawName, logPrefix = "data-base") {
  const name = String(rawName || "").trim();
  const sel = document.getElementById("basemap-select");
  const isTrans = /^(transparent|hide|透明)$/i.test(name);
  if (isTrans || /^(none|off|なし|ベースマップなし)$/i.test(name)) {
    if (sel) { sel.value = isTrans ? "-2" : "-1"; applyBaseSelection(); }
  } else {
    const idx = baseEntries.findIndex(e =>
      e.gsiId === name || e.item.title === name || splitKascTitle(e.item.title).title === name);
    if (idx >= 0 && sel) { sel.value = String(idx); applyBaseSelection(); }
    else console.warn(`${logPrefix}: base= のベースマップが見つかりません`, name);
  }
}

// view cam=/portal data-cam= 共通: カメラプリセット名で移動
function applyViewCam(name, logPrefix = "data-cam") {
  const preset = currentCams.find(c => c.name === name || c.title === name);
  if (preset) {
    if (preset._extent && gmap && !globeMode) {
      gmap.fitBounds([[preset._extent.south, preset._extent.west], [preset._extent.north, preset._extent.east]], { padding: [30, 30] });
    } else flyToCam(preset);
  } else console.warn(`${logPrefix}: cam= のカメラプリセットが見つかりません`, name);
}

// ビュー解除: 適用前スナップショットへ復元する
async function clearKascView() {
  const snap = viewSnapshot;
  activeViewName = null;
  viewSnapshot = null;
  if (!snap) { kascPortal().updateButton(); return; }
  for (const e of layerEntries) {
    const s = snap.items.get(e.item);
    if (!s) continue;
    e.item.visible = s.visible;
    e.item.where = s.where;
    await reinjectEntry(e);
    if (!e.unsupported) applyEntryVisibility(e);
    if (e.item.visible !== false) maybeLoadEntry(e);
  }
  // 表示状態を行へ戻す。復元後の可視レイヤータイトルをセットにして
  // rewriteKascLineVisibility で on/off を書き戻す
  const showSet = new Set();
  for (const e of layerEntries) {
    if (e.item.visible === false) continue;
    const n = normKascTitle(e.item.title);
    showSet.add(n); showSet.add(n.split("/").pop());
  }
  const lines = inspectorInput.value.split(/\r?\n/);
  for (const e of layerEntries) {
    const item = e.item;
    if (!item.line) continue;
    const s = snap.items.get(item);
    const idx = lines.indexOf(item.line);
    let newLine = rewriteKascLineVisibility(item.line, showSet);
    if (item.type !== "sql" && item.type !== "ogrsql" && s) newLine = rewriteKascLineOpt(newLine, "where", item.where ?? null);
    if (idx >= 0) lines[idx] = newLine;
    item.line = newLine;
  }
  inspectorInput.value = lines.join("\n");
  renderLayerRows();
  // ベースマップ選択を適用前へ戻す
  if (snap.baseIndex !== undefined) {
    const sel = document.getElementById("basemap-select");
    if (sel) { sel.value = String(snap.baseIndex); applyBaseSelection(); }
  }
  // カメラを適用前へ戻す
  if (snap.camera && Number.isFinite(snap.camera.latitude)) {
    if (globeMode) globeFlyTo(snap.camera);
    else if (gmap) gmap.setView([snap.camera.latitude, snap.camera.longitude],
      Number.isFinite(snap.camera.zoom) ? snap.camera.zoom : gmap.getZoom());
  }
  kascPortal().updateButton();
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
const openPortal = () => kascPortal().open();
const closePortal = () => kascPortal().close();

// ---- カメラ ----
function fillCamPanel(cams) {
  const box = document.getElementById("cams");
  box.replaceChildren();
  for (const c of cams || []) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cam-btn" + (c.bookmark ? " bm-btn" : "");
    b.textContent = c.name || `${Number(c.latitude).toFixed(4)},${Number(c.longitude).toFixed(4)}`;
    b.title = `${c.latitude}, ${c.longitude}`;
    b.addEventListener("click", () => {
      if (c._extent && gmap) gmap.fitBounds([[c._extent.south, c._extent.west], [c._extent.north, c._extent.east]], { padding: [30, 30] });
      else flyToCam(c);
    });
    box.append(b);
  }
}
function flyToCam(cam) {
  if (globeMode) {
    globeFlyTo({
      latitude: Number(cam.latitude), longitude: Number(cam.longitude),
      height: Number.isFinite(cam.height) ? cam.height : undefined,
      zoom: Number.isFinite(cam.zoom) ? cam.zoom : undefined,
      heading: cam.heading, pitch: cam.pitch,
    });
    return;
  }
  if (!gmap) return;
  const gc = groundCenterFromCam(cam);
  const zoom = Number.isFinite(cam.zoom) ? cam.zoom : heightToViewZoom(gc.latitude, cam.height, gmapH());
  gmap.setView([gc.latitude, gc.longitude], zoom);
}
document.getElementById("cams-save-kasc")?.addEventListener("click", () => downloadKascCamLines(currentCams));
document.getElementById("cams-save-qgis")?.addEventListener("click", () => downloadQgisBookmarksXml(currentCams));
document.getElementById("cams-load")?.addEventListener("click", () => document.getElementById("cams-import-file")?.click());
document.getElementById("cams-import-file")?.addEventListener("change", async e => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  const text = await file.text();
  const list = (await import("../shared/kasc.js")).parseQgisBookmarksXml(text);
  for (const bm of list) { const c = (await import("../shared/kasc.js")).qgisBookmarkToCam(bm); c.bookmark = true; currentCams.push(c); }
  fillCamPanel(currentCams);
});

// ---- 検索（親側のデータを対象。gsimaps 検索は外部依存のため使わない）----
document.getElementById("search-input")?.addEventListener("input", () => {
  const q = document.getElementById("search-input").value.trim();
  const box = document.getElementById("search-results");
  box.replaceChildren();
  if (!q || !window.kasugaiApi) return;
  for (const hit of window.kasugaiApi.vectorSearch(q)) {
    const el = document.createElement("div");
    el.className = "search-hit";
    el.innerHTML = `<small>${hit.layer} / ${hit.property}</small>${String(hit.value).slice(0, 60)}`;
    el.addEventListener("click", () => {
      if (!Number.isFinite(hit.latitude)) return;
      if (globeMode) {
        globeFlyTo({ latitude: hit.latitude, longitude: hit.longitude, zoom: Math.max(globeViewInfo()?.zoom || 0, 14) });
        return;
      }
      if (gmap) gmap.setView([hit.latitude, hit.longitude], Math.max(gmap.getZoom(), 14));
    });
    box.append(el);
  }
});

// ---- ベースマップ select ----
function rebuildBasemapSelect() {
  const sel = document.getElementById("basemap-select");
  sel.replaceChildren();
  const none = document.createElement("option");
  none.value = "-1"; none.textContent = "ベースマップなし";
  const trans = document.createElement("option");
  trans.value = "-2"; trans.textContent = "ベースマップ透明";
  sel.append(none, trans);
  // タイトルの "グループ/名前" 階層は optgroup でグループ化表示し、
  // syncBasemapList で折りたたみ可能な一覧 UI(他エンジンと同一外観)へ置換。
  // appendGroupedTitleOptions は要素の .title を読むため item をそのまま渡す
  appendGroupedTitleOptions(sel, baseEntries.map(e => e.item), (it, leafTitle, i) => {
    const o = document.createElement("option");
    o.value = String(i); o.textContent = leafTitle || `base ${i + 1}`;
    return o;
  });
  sel.value = baseTransparent ? "-2" : baseHidden ? "-1" : "0";
  syncBasemapList(sel);
}
let gsiBaseRetryCount = 0;
function applyBaseSelection() {
  const sel = document.getElementById("basemap-select");
  const idx = Number(sel?.value ?? -1);
  baseHidden = idx < 0;
  baseTransparent = idx === -2;
  // 「ベースマップなし/透過」は GSI の blank(白地図)ではベージュの地図が出て
  // 白にならないため、iframe 内のタイルペインごと隠し、コンテナ背景を
  // 下敷き色(background: 行、既定白)にする
  const tilePane = gmap?.getPane?.("tilePane");
  if (tilePane) tilePane.style.visibility = baseHidden ? "hidden" : "";
  const mapContainer = gmap?.getContainer?.();
  if (mapContainer) mapContainer.style.background =
    baseTransparent ? "transparent" : baseHidden ? (docBackgroundCss || "#fff") : "";
  if (globeMode) { applyGlobeBaseSelection(idx); return; }
  // gsimaps 標準ベースマップ: .kasc の先頭 GSI ベース行が選ばれた時だけ使い、
  // それ以外・なし選択時は blank(白地図)にして外部タイルを実質ベースにする
  const gsiEntry = baseEntries.find(e => e.gsiId);
  const active = baseEntries[idx];
  const bl = gsiBase();
  if (bl) {
    const id = (!baseHidden && active?.gsiId) ? active.gsiId
      : (!baseHidden && !active && gsiEntry?.gsiId) ? gsiEntry.gsiId : "blank";
    try { bl.setActiveId(id); } catch (_) {}
    gsiBaseRetryCount = 0;
  } else {
    // _baseLayer は gsimaps 内部で遅延生成される。iframe 読込が遅い環境で
    // 「ベースマップなし/透明」が既定背景地図のまま残る事故を防ぐため、
    // 取得できるまで一定間隔で再試行する
    if (gsiBaseRetryCount++ < 40) setTimeout(applyBaseSelection, 800);
  }
  baseEntries.forEach((e, i) => {
    if (!e.tileLayer || !gmap) return;
    const on = !baseHidden && i === idx;
    if (on && !gmap.hasLayer(e.tileLayer)) gmap.addLayer(e.tileLayer);
    else if (!on && gmap.hasLayer(e.tileLayer)) gmap.removeLayer(e.tileLayer);
  });
}

// globe 中のベース切替: GSI カタログにあるベースは globe 標準の setBaseLayer で
// 差し替え、それ以外(外部タイル)は globe ベースを隠して自前 imagery を最下段へ、
// 「なし」選択時はベース imagery を非表示にする
function applyGlobeBaseSelection(idx) {
  const { viewer } = globeApis();
  const layers = viewer?.imageryLayers;
  const ml = globeMl();
  if (!layers) return;
  if (!ml) {
    // mapLayerList は globe 側の layersJSON 読込完了まで遅延生成されるため再試行する
    setTimeout(() => { if (globeMode) applyBaseSelection(); }, 800);
    return;
  }
  for (const e of baseEntries) if (e._globeImagery) e._globeImagery.show = false;
  const active = baseEntries[idx];
  const gsiInfo = !baseHidden && active?.gsiId ? globeBaseInfo(active.gsiId) : null;
  if (gsiInfo) {
    try {
      const cur = globeBaseLayerInfo();
      if (cur?.id !== gsiInfo.id || cur?._visibleInfo?.layer?.show === false) ml.setBaseLayer(gsiInfo);
      const nb = globeBaseLayerInfo();
      if (nb?._visibleInfo?.layer) nb._visibleInfo.layer.show = true;
    } catch (err) { console.warn("[globe] setBaseLayer:", err); }
    return;
  }
  const cur = globeBaseLayerInfo();
  if (cur?._visibleInfo?.layer) cur._visibleInfo.layer.show = false;
  if (!baseHidden && active?.item?.url) {
    if (!active._globeImagery) {
      try {
        active._globeImagery = addGlobeImagery(active.item);
        if (active._globeImagery) layers.lowerToBottom(active._globeImagery);
      } catch (err) { console.warn("[globe] base:", err); }
    }
    if (active._globeImagery) active._globeImagery.show = true;
  }
}
document.getElementById("basemap-select")?.addEventListener("change", applyBaseSelection);

// ---- inspector ----
function setInspectorStatus(msg, isError = false) {
  const el = document.getElementById("inspector-status");
  el.textContent = msg || "";
  el.style.color = isError ? "#c0392b" : "#666";
}
async function applyInspectorTextEx(text, baseKey = null) {
  // buildFromDoc がカード順序復元にテキストを参照するため先に反映する
  inspectorInput.value = String(text ?? "");
  const doc = parseKasc(String(text ?? ""));
  await buildFromDoc({ doc, baseUrl: lastBaseUrl, baseKey });
}
async function applyInspectorText(text) { return applyInspectorTextEx(text); }
document.getElementById("apply-inspector")?.addEventListener("click", async () => {
  try { setInspectorStatus("適用中…"); await applyInspectorText(inspectorInput.value); setInspectorStatus("適用しました"); }
  catch (e) { setInspectorStatus(`適用失敗: ${e?.message || e}`, true); }
});
document.getElementById("export-inspector")?.addEventListener("click", () => {
  const blob = new Blob([inspectorInput.value], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "kasugai_canvas.kasc"; a.click();
  URL.revokeObjectURL(a.href);
  setInspectorStatus("エクスポートしました");
});

// 地物選択ハイライトの方式/色(shared/selection.js。全エンジン共通設定)
initSelectionUI({
  modeSel: document.querySelector("#selection-mode"),
  colorInput: document.querySelector("#selection-color"),
  onChange: () => renderLocalSelection(),
});

// ---- プロジェクト切替 ----
function fillProjectSelect(manifest, selected) {
  projectSelect.replaceChildren();
  for (const entry of manifest || []) {
    const id = entry.id || entry;
    const o = document.createElement("option");
    o.value = id; o.textContent = entry.title || id;
    projectSelect.append(o);
  }
  if (selected) projectSelect.value = selected;
}
projectSelect?.addEventListener("change", () => { void loadProject(projectSelect.value); });

// 他エンジンからの切替時、同一プロジェクトなら引き継がれたカレント状態
// (インスペクタ内容・テーマ選択・各レイヤの可視性・ベースマップ)を適用する。
// カレント状態ファイルは読んでも消えない常駐ドキュメントのため、モジュール
// 評価時に1回だけ読み込んで保持し、初回の applyProject で消費する
// (プロジェクト切替の2回目以降へ再適用しない)
let pendingSession = matchSessionState();

async function loadProject(projectId) {
  const proj = await loadKascProject(projectId);
  currentManifest = proj.manifest;
  fillProjectSelect(proj.manifest, proj.id);
  await applyProject(proj);
}

// ---- .kasc doc → gsimaps 構築 ----
function resetAll() {
  for (const e of layerEntries) {
    if (e.sakuzu) removeSakuzuItem(e.sakuzu);
    if (e.tileLayer && gmap?.hasLayer(e.tileLayer)) gmap.removeLayer(e.tileLayer);
    removeGlobeEntry(e);
  }
  layerEntries = [];
  for (const e of baseEntries) {
    if (e.tileLayer && gmap?.hasLayer(e.tileLayer)) gmap.removeLayer(e.tileLayer);
    if (e._globeImagery) {
      try { globeApis().viewer?.imageryLayers.remove(e._globeImagery, true); } catch (_) {}
      e._globeImagery = null;
    }
  }
  baseEntries = [];
  currentUnsupported = [];
  kascFlyPaths.setItems([]);
}

async function applyProject(proj) {
  lastBaseUrl = proj.baseUrl;
  lastKascUrl = proj.kascUrl || "";
  currentProjectId = proj.id;
  // プロジェクト読込ごとの起動時ポータル自動表示を1回に戻す
  portalAutoOpened = false;
  // エンジン遷移のカレント状態（初回のみ消費。初期表示なら null → .kasc 初期値）
  const sw = pendingSession; pendingSession = null;
  // インスペクタは「現在の .kasc」（切替元の編集込み）を優先し、切替時は
  // 初回描画の doc そのものに使う（他エンジンと同じ単一ビルド。ファイル doc で
  // 一度描画してから inspector で建て直すと、引継ぎカメラが extent fit で
  // 上書きされ二重構築の残渣も残る）
  // セッション inspector はファイルが外部更新されていなければ引継ぐ
  // (kascBase 不一致=再エクスポート等ならファイルを優先)
  const text = sessionInspectorFor(sw, proj.raw || "") ?? (proj.raw || "");
  markSessionKascBase(proj.raw || "");
  inspectorInput.value = text;
  applyPanelTitle(proj.doc.title || proj.title);
  const doc = text === (proj.raw || "") ? proj.doc : parseKasc(text);
  // 起動用ハッシュ: URL ビュー/セッションカメラ > 最初の cam > 既定
  const uv = sessionBootView(sw);
  const cam = doc.cams.find(c => !c.bookmark) || doc.cams[0];
  // 正典 lat/lon はカメラ位置。pitch は座標計算にのみ使い、傾斜時は視線の地面交点が表示中心
  const gcSrc = hasUrlView(uv) ? uv : cam;
  const gc = gcSrc ? groundCenterFromCam(gcSrc) : null;
  const lat = gc ? gc.latitude : DEFAULT_CENTER.lat;
  const lng = gc ? gc.longitude : DEFAULT_CENTER.lng;
  // 正典URLは zoom を持たないため uv.zoom 無しなら uv の height から換算する
  const zoom = hasUrlView(uv)
    ? (Number.isFinite(uv.height) ? heightToViewZoom(lat, uv.height, gmapH())
      : (Number.isFinite(uv.zoom) ? uv.zoom : camToZoom(uv)))
    : (cam ? heightToViewZoom(lat, cam.height, gmapH()) : DEFAULT_ZOOM);
  // 最初の表示 GSI ベース行 → base=。無ければ std（後で外部タイルが上に乗る）
  const gsiBaseRow = doc.bases.find(b => b.visible !== false && gsiBaseIdFromUrl(b.url));
  const baseId = gsiBaseRow ? gsiBaseIdFromUrl(gsiBaseRow.url) : "std";
  const z = Math.max(2, Math.min(18, Math.round(zoom)));
  frame.src = `${GSI_VENDOR_URL}#${z}/${lat.toFixed(6)}/${lng.toFixed(6)}/&base=${baseId}&ls=${baseId}&disp=1`;
  lastVendorSrc = frame.src;
  await waitGsimaps();
  wireMapEvents();
  await buildFromDoc({ doc, baseUrl: proj.baseUrl, noFit: hasUrlView(uv) || !!cam, sw });
  booted = true;
  // theme/basemap は themeSelect/select の選択肢が揃う buildFromDoc 後に適用する
  // (vis は mount 前に畳み込み済みのため、ここでは差分なしの no-op)
  applySessionState(sw, {
    entries: layerEntries, themeSelect,
    setVisible: (e, on) => { e.item.visible = on; if (!e.unsupported) applyEntryVisibility(e); },
    rerender: renderLayerRows,
  });
}

async function buildFromDoc({ doc, baseUrl, noFit = false, sw = null, baseKey = null }) {
  setQgisProjectVariables(doc.projectVariables);
  lastDocCtx = { doc, baseUrl };
  resetAll();
  currentDefaultStyles = doc.defaultStyles || {};
  // fly_geojson: はフライパスとして扱う（未対応警告には出さない）
  kascFlyPaths.setItems(doc.unsupported);
  // plugin: 行 → ユーザーパネル等の起動（url= の .kasc 埋め込み / IndexedDB id 解決。
  // plugin-storage.js の setInspectorPlugins が差分ロード/停止する）
  void window.kasugaiApi?.setInspectorPlugins?.(
    doc.unsupported.filter(i => i.type === "plugin").map(i => parseKascPluginLine(i.line))
      .filter(Boolean)
      .map(s => s.url ? { ...s, url: resolveKascUrl(s.url, baseUrl) } : s));
  currentUnsupported = doc.unsupported.filter(i => i.type !== "fly_geojson" && !NON_LAYER_TYPES.has(i.type));
  lastBaseUrl = baseUrl || lastBaseUrl;

  // ポータル(portal:/html:/view:/link:)の状態。title: 行はパネルタイトルと
  // ポータル見出しの両方に使う
  inspectorViews = doc.views || [];
  inspectorLinks = doc.links || [];
  inspectorPortalSpec = doc.portal || null;
  inspectorPanelTitle = doc.title || null;
  activeViewName = null;
  viewSnapshot = null;
  // html: セクション: parseKasc は spec=「タイトル | 内容」の全値を返すため、
  // 内容部(1フィールド形式は全体)を取り出して URL 解決する(Cesium 版と同じ)
  inspectorHtmlSections = (doc.htmlSections || []).map(sec => {
    const parts = String(sec.spec || "").split("|").map(s => s.trim());
    const body = parts.slice(1).join("|") || parts[0];
    const spec = body.startsWith("<") ? body : resolveProjectUrl(body);
    return { title: parts.length > 1 ? parts[0] : "", spec, line: sec.line };
  });
  inspectorNews = doc.news || [];
  // view:/link: カードは宣言順で同一グリッド。doc 側は種別ごとの配列のため
  // インスペクタテキスト内の出現位置でインタリーブ順を復元する
  const kascText = inspectorInput.value;
  const cardPos = entry => {
    const i = entry?.line ? kascText.indexOf(entry.line) : -1;
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  inspectorPortalCards = [
    ...inspectorViews.map(v => ({ kind: "view", entry: v })),
    ...inspectorLinks.map(l => ({ kind: "link", entry: l })),
  ].sort((a, b) => cardPos(a.entry) - cardPos(b.entry));

  // base: 行（GSI は select 項目として登録、外部タイルも同様）。
  // | none / | transparent のモード行は選択肢にせず「ベースマップなし」
  // (blank 白地図)の初期モードとして解釈する(Cesium 版と同じ規則)
  const baseModeRow = (doc.bases || []).find(b => b.mode);
  docBackgroundCss = doc.background || null;
  for (const item of doc.bases) {
    if (item.mode) continue;
    const gsiId = gsiBaseIdFromUrl(item.url);
    const entry = { item, gsiId, tileLayer: null };
    baseEntries.push(entry);
  }
  if (baseModeRow) { baseHidden = true; baseTransparent = baseModeRow.mode === "transparent"; }
  // base 行の外部タイル分は作成のみ（表示は applyBaseSelection が制御）
  // globe 中は Leaflet が無いため tileLayer は作らず imagery 側へ委ねる
  for (const e of baseEntries) {
    if (e.gsiId || e.item.mode || globeMode) continue; // transparent/none はタイル無し
    try { e.tileLayer = createTileLayer({ ...e.item, type: "xyz" }); } catch (err) { console.warn(err); }
  }
  rebuildBasemapSelect();
  // reboot 等で直前のベース選択を引き継ぐ場合は既定(先頭)ではなく該当行を選ぶ
  if (baseKey != null) {
    const bsel = document.getElementById("basemap-select");
    if (bsel) {
      if (baseKey === "__none__") bsel.value = "-1";
      else {
        const bi = baseEntries.findIndex(e =>
          (e.gsiId || `${e.item?.title ?? ""}|${e.item?.url ?? ""}`) === baseKey);
        if (bi >= 0) bsel.value = String(bi);
      }
    }
  }
  applyBaseSelection();

  // ベクター・タイル行
  // 未対応形式(doc.unsupported)も行は残す(グレーアウト)。session-state 正典の
  // レイヤ一覧をそのまま表現するため除外しない(行順は _idx の出現順)
  layerEntries = [...doc.layers, ...doc.unsupported.filter(i => i.type !== "fly_geojson" && !NON_LAYER_TYPES.has(i.type))]
    .sort((a, b) => (a._idx ?? 0) - (b._idx ?? 0))
    .map(item => {
      // 行の where= をランタイムフィルタ(item.where)の初期値とする。
      // view: の ;where= で上書きされ、whereFilteredGeoJson が描画時に適用する
      item.where = item.opts?.where || undefined;
      item._whereExpr = undefined;
      item._wherePred = null;
      return { item, pending: true, unsupported: doc.unsupported.includes(item) || !(VECTOR_TYPES.has(item.type) || TILE_TYPES.has(item.type)) };
    });
  renderLayerRows();
  // QGIS ライブ双方向連携(#62): live: 行があれば live.json ポーリング開始。
  // 低速な mountEntry(大容量デコード等)で開始が遅れないようループ前に配置
  configureLive(doc, {
    baseUrl,
    kascUrl: lastKascUrl || null,
    applyKascText: async text => { inspectorInput.value = text; await applyInspectorText(text); },
    getView: () => {
      if (globeMode) return globeHashView() || {};
      if (!gmap) return {};
      const c = gmap.getCenter();
      return { latitude: c.lat, longitude: c.lng, zoom: gmap.getZoom(),
        height: viewZoomToHeight(c.lat, gmap.getZoom(), gmapH()), pitch: -90, heading: 0 };
    },
    applySelection: sel => applyQgisSelection(sel),
    addLiveLayer: addLiveQgisLayer,
  });
  syncLivePanel();
  // 引継ぎセッションの可視性を mount 前に item.visible へ畳み込む。
  // doc の |off は実行時トグルを反映しない(正典は vis マップ)ため、
  // mount 後に隠すと非表示レイヤが一瞬地図へ出る(他エンジンは mount 前適用)
  if (sw) applySessionState(sw, {
    entries: layerEntries, themeSelect,
    setVisible: (e, on) => { e.item.visible = on; if (!e.unsupported) applyEntryVisibility(e); },
    rerender: renderLayerRows,
  });
  let done = 0;
  const total = layerEntries.length;
  for (const e of layerEntries) {
    try {
      if (!e.unsupported) await mountEntry(e);
      e.pending = false;
    } catch (err) {
      console.warn(e.item.title, err);
      e.pending = false; e.failed = true;
      e.error = (await diagnoseHubLayerError(e.item, err))?.message || err?.message || err;
      currentUnsupported.push({ type: `${e.item.type}(読込失敗)` });
    }
    updateLoadProgress(++done, total, e.item.title);
    renderLayerRows();
  }
  updateLoadProgress(total, total);

  // cam/bookmark/テーマ/凡例/情報
  const bmCams = await loadKascBookmarks(doc.bookmarks, baseUrl).catch(() => []);
  currentCams = [...doc.cams, ...bmCams];
  fillCamPanel(currentCams);
  updateThemeSelect(doc.themes);
  applyPanelTitle(doc.title || null);

  // info: → 外部HTMLを情報タブへ埋め込み（全エンジン共通のローダ）
  void loadKascInfoContent(document.getElementById("info-link"), doc.info, baseUrl);
  // 凡例（URL 重複はまとめる）→ 凡例タブのセレクタへ。他エンジン(Leaflet等)と同じ処理
  const legendsBox = document.getElementById("legends");
  legendsBox?.replaceChildren();
  const seenLegend = new Set();
  legendTabImages = [];
  for (const lg of doc.legends || []) {
    if (!lg.url || seenLegend.has(lg.url)) continue;
    seenLegend.add(lg.url);
    legendTabImages.push({ title: lg.title || "", url: resolveKascUrl(lg.url, baseUrl) });
  }
  // wms: レイヤの GetLegendGraphic 画像も凡例候補へ(engine-wms 監査)
  for (const ly of doc.layers || []) legendTabImages.push(...wmsLegendEntries(ly, baseUrl));
  if (!legendTabImages.length && !legendPickerLayers().length && legendsBox) legendsBox.textContent = "（凡例なし）";
  // legend: 画像とレイヤ凡例(既定スタイル)を1つのセレクタで表示
  renderLegendPicker();

  // 初回表示: URL/cam 指定が無ければデータ範囲へフィット
  if (!noFit) {
    const env = layerEntries.map(e => e.item._env).find(Boolean);
    if (env) {
      if (globeMode) globeFitBounds(env.west, env.south, env.east, env.north);
      else if (gmap) gmap.fitBounds([[env.south, env.west], [env.north, env.east]], { padding: [40, 40] });
    }
  }

  // ポータル画面・🏠ボタンの内容を現在の inspector 状態へ同期する
  syncLizmapBasemapButton(inspectorLinks);
  kascPortal().update();
  // portal: 行があり open=manual でなければ起動時(プロジェクト読込後の初回)に
  // ポータルを自動表示する。インスペクタ再適用・iframe 再ブートでは再表示しない
  if (!portalAutoOpened && inspectorPortalSpec?.enabled && inspectorPortalSpec.open !== "manual") {
    portalAutoOpened = true;
    openPortal();
  }
}

// ---- GSI 表示レイヤの取得・取り込み ----
// iframe 内 gsimaps の _mapLayerList(tileList=タイル系/list=ファイル系)を読み、
// Canvas レイヤ(xyz行)へ反映する。tileList は先頭=最前面のため、取り込みは
// 末尾から mount して積み順を再現する。
// globe 中は gsiApp 参照が死んでいるため、同名構造を持つ GSI.GLOBALS 側を使う
const gsiMl = () => globeMode ? globeMl() : gsiApp?._mainMap?._mapLayerList;
const gsiLj = () => globeMode ? globeLj() : gsiApp?._mainMap?._layersJSON;

// カタログ/表示中レイヤの info が .kasc の xyz: 行で表現できるかを判定する
function gsiTileImportable(info) {
  const url = String(info?.url || "");
  // ベースマップフォルダ(layerBaseFolderSYS)の子は gsimaps のベース切替対象で、
  // オーバーレイ取り込みするとベースと二重描画になるため対象外とする
  const isBase = globeMode
    ? (!!info?._isBaseLayer || !!frame.contentWindow?.GSI?.GLOBALS?.isBaseLayer?.(info))
    : (info.parent && info.parent.title_sys === frame.contentWindow?.CONFIG?.layerBaseFolderSYS);
  if (isBase) return { importable: false, reason: "ベースマップレイヤ(setGsiBasemap で切替)" };
  if (info._isComparePhoto) return { importable: false, reason: "時系列表示レイヤは取り込めません" };
  if (info.layerType === "kml" || /\.kml(\?|$)/i.test(url)) return { importable: false, reason: "KML レイヤは.kascで表現できません" };
  if (/\{z\}/i.test(url) && /\.(png|jpe?g|webp|gif|avif)(\?.*)?$/i.test(url)) return { importable: true, reason: "" };
  if (/\{z\}/i.test(url)) return { importable: false, reason: "ベクタ系タイル(geojson等)は.kascのxyz行で表現できません" };
  return { importable: false, reason: "タイルURLではないため取り込めません" };
}

function gsiDisplayedLayers() {
  const ml = gsiMl();
  if (!ml) return [];
  const rows = [];
  const readInfo = (info, kind) => {
    const vi = info._visibleInfo || {};
    // プロトコル相対を https へ正規化(.kasc へ書き出す形に揃える)
    const url = String(info.url || "").replace(/^\/\//, "https://");
    const { importable, reason } = gsiTileImportable(info);
    const imported = layerEntries.some(e => e.item._gsiId === info.id || (url && e.item.url === url));
    return {
      id: info.id || "", title: String(info.title || info.id || ""), kind, url,
      importable, reason, imported,
      visible: !vi._isHidden,
      opacity: Number.isFinite(vi.opacity) ? vi.opacity : 1,
      minZoom: info.minZoom, maxZoom: info.maxZoom,
      legendUrl: info.legendUrl || "", outside: !!info._isOutside,
      subdomains: String(info.subdomains || info.subdmains || ""),
      attribution: String(info.attribution || ""),
    };
  };
  for (const info of ml.tileList || []) rows.push(readInfo(info, "tile"));
  for (const info of ml.list || []) rows.push(readInfo(info, "file"));
  return rows;
}

function gsiLayerAttr(l) {
  if (l.attribution) return l.attribution;
  if (/(maps|cyberjapandata)\.gsi\.go\.jp/i.test(l.url)) return "国土地理院";
  return "";
}

// 表示中レイヤを Canvas レイヤ+インスペクタ(.kasc)へ反映。
// ids 省略時は取込可能な全レイヤ。同一 id/URL の既存レイヤはスキップする
async function importGsiLayers({ ids = null } = {}) {
  const wanted = gsiDisplayedLayers().filter(l => !ids?.length || ids.includes(l.id) || ids.includes(l.title));
  if (!wanted.length) return { ok: false, message: "対象レイヤが見つかりません(地理院地図側でレイヤが表示されていない、または id/タイトルが不一致)", imported: [], skipped: [], unsupported: [], failed: [] };
  const unsupported = wanted.filter(l => !l.importable).map(l => ({ id: l.id, title: l.title, reason: l.reason }));
  const skipped = wanted.filter(l => l.importable && l.imported).map(l => ({ id: l.id, title: l.title, reason: "取り込み済み" }));
  const imported = [], failed = [], lines = [];
  for (const l of wanted.filter(l => l.importable && !l.imported).slice().reverse()) {
    const title = l.title.replace(/\|/g, "/");
    const opts = {};
    if (Number.isFinite(l.minZoom)) opts.minzoom = l.minZoom;
    if (Number.isFinite(l.maxZoom)) opts.maxzoom = l.maxZoom;
    if (l.opacity < 1) opts.opacity = l.opacity;
    if (l.subdomains) opts.subdomains = l.subdomains;
    const attr = gsiLayerAttr(l); if (attr) opts.attr = attr;
    const item = { type: "xyz", title, url: l.url, opts, visible: l.visible, _gsiId: l.id, _idx: 1e9 + layerEntries.length };
    const entry = { item, pending: true };
    layerEntries.push(entry);
    try {
      await mountEntry(entry);
      applyEntryVisibility(entry);
      entry.pending = false;
      imported.push({ id: l.id, title });
      const optStr = Object.entries(opts).map(([k, v]) => `${k}=${v}`).join(" | ");
      lines.push(`xyz:${title} | ${l.url}${optStr ? ` | ${optStr}` : ""}${l.visible ? "" : " | off"}`);
    } catch (err) {
      layerEntries.splice(layerEntries.indexOf(entry), 1);
      failed.push({ id: l.id, title, reason: String(err?.message || err) });
    }
  }
  if (lines.length) {
    inspectorInput.value = `${String(inspectorInput.value || "").replace(/\s*$/, "")}\n${lines.join("\n")}\n`;
  }
  renderLayerRows();
  const parts = [`${imported.length}件取り込み`];
  if (skipped.length) parts.push(`${skipped.length}件スキップ(取込済み)`);
  if (unsupported.length) parts.push(`${unsupported.length}件未対応`);
  if (failed.length) parts.push(`${failed.length}件失敗`);
  return { ok: imported.length > 0 || skipped.length > 0, imported, skipped, unsupported, failed, message: parts.join("・") };
}

// ---- GSI 表示レイヤの操作(透過/並べ替え/削除) ----
// tileList/list の info オブジェクトを id またはタイトルで引く
function gsiFindLayerInfo(key) {
  const ml = gsiMl();
  const k = String(key ?? "").trim();
  if (!ml || !k) return null;
  for (const arr of [ml.tileList || [], ml.list || []]) {
    const hit = arr.find(i => i.id === k) || arr.find(i => i.title === k);
    if (hit) return hit;
  }
  return null;
}

function gsiIsBaseInfo(info) {
  if (globeMode) {
    return !!info?._isBaseLayer || !!frame.contentWindow?.GSI?.GLOBALS?.isBaseLayer?.(info);
  }
  return !!info?.parent && info.parent.title_sys === frame.contentWindow?.CONFIG?.layerBaseFolderSYS;
}

// 透過率設定は表示中レイヤーパネルのスライダと同じ経路
// (ベースフォルダの子は _baseLayer.setOpacity、それ以外は layer.setOpacity。
//  globe 側は ImageryLayer.alpha を直接書き換える)
function setGsiLayerOpacity(key, opacity) {
  const ml = gsiMl();
  const info = gsiFindLayerInfo(key);
  if (!ml || !info) return { ok: false, reason: "notFound" };
  const op = Math.min(1, Math.max(0, Number(opacity)));
  if (!Number.isFinite(op)) return { ok: false, reason: "invalid" };
  if (globeMode) {
    if (info._visibleInfo?.layer) info._visibleInfo.layer.alpha = op;
  } else if (gsiIsBaseInfo(info)) gsiApp?._mainMap?._baseLayer?.setOpacity(op);
  else if (info._visibleInfo?.layer?.setOpacity) info._visibleInfo.layer.setOpacity(op);
  else if (info._visibleInfo?.layer && frame.contentWindow?.GSI?.LayerOpacitySetter) {
    new frame.contentWindow.GSI.LayerOpacitySetter().setOpacity(info._visibleInfo.layer, op);
  }
  if (info._visibleInfo) info._visibleInfo.opacity = op;
  ml.fire("change");
  return { ok: true, opacity: op };
}

// tileList 先頭=最前面。position は top/front・bottom/back・up・down・数値index
function moveGsiLayer(key, position) {
  const ml = gsiMl();
  const info = gsiFindLayerInfo(key);
  const arr = ml?.tileList;
  if (!arr || !info) return { ok: false, reason: "notFound" };
  const idx = arr.indexOf(info);
  if (idx < 0) return { ok: false, reason: "notTile" };
  let to = idx;
  const p = String(position ?? "").toLowerCase();
  if (p === "top" || p === "front") to = 0;
  else if (p === "bottom" || p === "back") to = arr.length - 1;
  else if (p === "up") to = Math.max(0, idx - 1);
  else if (p === "down") to = Math.min(arr.length - 1, idx + 1);
  else {
    const n = Number(position);
    if (Number.isFinite(n)) to = Math.min(arr.length - 1, Math.max(0, Math.round(n)));
  }
  if (to !== idx) { arr.splice(idx, 1); arr.splice(to, 0, info); ml._initZIndex?.(arr); }
  ml.fire("change");
  return { ok: true, index: to };
}

function removeGsiLayer(key) {
  const ml = gsiMl();
  const info = gsiFindLayerInfo(key);
  if (!ml || !info) return { ok: false, reason: "notFound" };
  if (gsiIsBaseInfo(info)) return { ok: false, reason: "baseLayer" };
  ml.remove(info);
  return { ok: true };
}

// ---- GSI レイヤカタログ(layersJSON)検索・直接追加 ----
// layersHash は id → カタログ info の辞書。url を持たない LayerGroup 節は除外する
function gsiCatalogIds() {
  const ml = gsiMl();
  return new Set([...(ml?.tileList || []), ...(ml?.list || [])].map(i => i.id));
}
function gsiConfirmIds() {
  const cc = frame.contentWindow?.CONFIG?.CONFIRM_LAYERS || {};
  const ids = new Set();
  for (const c of Object.values(cc)) for (const id of c?.layers || []) ids.add(id);
  return ids;
}

// info/グループノードの祖先フォルダ名を含む検索用文字列。
// 「珠洲地区（1/2撮影）」のような地区名だけの災害レイヤも
// 親フォルダ名(令和6年(2024年)能登半島地震)で絞り込めるようにする
function gsiPathText(info) {
  if (info._gsiPathText) return info._gsiPathText;
  const parts = [String(info.id || ""), String(info.title || ""), String(info.src || "")];
  let p = info.parent, guard = 0;
  while (p && guard++ < 8) { if (p.title) parts.push(String(p.title)); p = p.parent; }
  return (info._gsiPathText = parts.join(" ").toLowerCase());
}

// トピックファイル等の src 参照 LayerGroup はツリー展開まで entries を持たず
// layersHash にも登録されない(例: 令和6年能登半島地震=layers_20240102noto.txt)。
// 未ロード群は _data ツリー内にあり、src を読んで _initializeTree すると
// layersHash へ登録される。matchFn 指定時はパス文字列が一致するグループのみ読む
async function gsiLoadLazyGroups(matchFn = null) {
  const lj = gsiLj();
  if (!lj) return 0;
  const cache = frame.contentWindow?.GSI?.GLOBALS?.layersJSONCache;
  const doneUrls = new Set();
  let loaded = 0;
  for (let iter = 0; iter < 8; iter++) {
    const pending = new Map(); // url → node(同一srcの重複定義を除外)
    const walk = nodes => (nodes || []).forEach(n => {
      if (!n || typeof n !== "object") return;
      if (n.entries) walk(n.entries);
      else if (n.src && !n._gsiLazyDone && (!matchFn || matchFn(gsiPathText(n)))) {
        // src_url は "./layers_txt/xxx.txt" のような相対指定なので frame.src 基準で解決する
        const base = new URL(String(n.src_url || "."), frame.src).href;
        const url = new URL(n.src, base).href;
        if (!doneUrls.has(url)) pending.set(url, n);
      }
    });
    walk(lj._data);
    walk(lj.tree);
    if (!pending.size) break;
    await Promise.all([...pending].map(async ([url, g]) => {
      g._gsiLazyDone = true;
      doneUrls.add(url);
      try {
        let text = cache?.[url] ?? cache?.[g.src] ?? null;
        if (text == null) {
          const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
          if (!res.ok) return;
          text = await res.text();
        }
        const json = JSON.parse(text);
        if (!Array.isArray(json?.layers)) return;
        json.layers.forEach(l => { l.parent = g; l.src_url = g.src_url; });
        g.entries = json.layers;
        lj._initializeTree(g.entries, g);
        loaded++;
      } catch (_) { /* 読み込めない src はスキップ */ }
    }));
  }
  return loaded;
}

// filter 指定時はパス文字列が一致する遅延トピック群を読み込んでから絞り込む
async function listGsiCatalog(filter) {
  const q = String(filter || "").toLowerCase().trim();
  if (q) await gsiLoadLazyGroups(path => path.includes(q));
  const hash = gsiLj()?.layersHash || {};
  const active = gsiCatalogIds(), confirm = gsiConfirmIds();
  const out = [];
  let total = 0;
  for (const info of Object.values(hash)) {
    if (!info?.url) continue;
    if (q && !gsiPathText(info).includes(q)) continue;
    total++;
    if (out.length < 100) out.push({
      id: info.id || "", title: String(info.title || info.id || ""),
      url: String(info.url || "").replace(/^\/\//, "https://"), layerType: info.layerType || "tile",
      legendUrl: info.legendUrl || "", cocotile: !!info.cocotile,
      active: active.has(info.id), needsConfirm: confirm.has(info.id),
    });
  }
  return { total, truncated: total > out.length, layers: out };
}

// レイヤツリーを開かずカタログ info を _mapLayerList.append へ直接登録。
// noFinishMove=true で自動フィットを抑止(AIは flyTo で制御)。
// CONFIRM_LAYERS 該当は確認ダイアログが出るため未追加として confirmPending を返す
async function addGsiLayer(key, { hidden = false } = {}) {
  const lj = gsiLj();
  const ml = gsiMl();
  if (!lj || !ml) return { ok: false, reason: "unavailable" };
  const k = String(key ?? "").trim();
  const find = () => {
    const hash = lj.layersHash || {};
    return hash[k] || Object.values(hash).find(i => i.title === k && i.url) || null;
  };
  let info = find();
  if (!info?.url) { await gsiLoadLazyGroups(); info = find(); }
  if (!info?.url) {
    // 見つからない場合は類似候補を提示する。括弧書きと空白を除去した
    // 正規化文字列で部分一致し、半分以上のトークンが当たるものを上位8件返す
    const norm = s => String(s).replace(/[（(].*?[）)]/g, "").replace(/\s+/g, "").toLowerCase();
    const toks = k.split(/\s+/).map(norm).filter(t => t.length >= 2);
    const candidates = toks.length ? Object.values(lj.layersHash || {})
      .filter(i => i?.url)
      .map(i => ({ i, m: toks.filter(t => norm(gsiPathText(i)).includes(t)).length }))
      .filter(x => x.m > 0 && x.m / toks.length >= 0.5)
      .sort((a, b) => b.m - a.m)
      .slice(0, 8).map(x => ({ id: x.i.id, title: String(x.i.title || x.i.id) })) : [];
    return { ok: false, reason: "notFound", candidates };
  }
  if (ml.exists(info)) return { ok: true, already: true, id: info.id, title: info.title };
  ml.append(info, true, hidden);
  return ml.exists(info)
    ? { ok: true, id: info.id, title: info.title }
    : { ok: false, confirmPending: true, id: info.id, title: info.title,
        reason: "確認ダイアログ保留中です(地理院地図側の確認を承認してください)" };
}

// ---- GSI ベースマップ(地図の種類)の取得・切替 ----
// カタログは _layersJSON.getBase()(layers0.txt=ベースマップフォルダ相当)。
// _baseLayer.setActiveId が表示切替。.kasc への永続化は base: 行で行う
function gsiBasemapEntries() {
  const lj = gsiLj();
  const list = (typeof lj?.getBase === "function" ? lj.getBase() : null)
    || gsiBase()?.baseLayerList || [];
  const activeId = globeMode
    ? (globeBaseLayerInfo()?.id ?? null)
    : (() => { try { return gsiBase()?.getActiveId() ?? null; } catch (_) { return null; } })();
  const selIdx = Number(document.getElementById("basemap-select")?.value ?? -1);
  const selectedGsiId = !baseHidden && selIdx >= 0 ? baseEntries[selIdx]?.gsiId || null : null;
  return list.filter(b => b?.id && b.url).map(b => ({
    id: String(b.id), title: String(b.title || b.id),
    // プロトコル相対(//host)を https へ正規化して返す(.kasc・file:// でも解決できる形)
    url: String(b.url).replace(/^\/\//, "https://"),
    maxNativeZoom: b.maxNativeZoom,
    active: b.id === activeId,
    selected: b.id === selectedGsiId,
    imported: baseEntries.some(e => e.gsiId === b.id),
  }));
}

// .kasc 記述用の地理院タイルURL。プロトコル相対を https 化し、ホストは
// 既存 .kasc/geo_webview 出力と同じ cyberjapandata 側へ寄せ、
// キャッシュキー(?_=)は落とす
function gsiKascBaseUrl(url) {
  return String(url).split("?")[0]
    .replace(/^\/\//, "https://")
    .replace("://maps.gsi.go.jp", "://cyberjapandata.gsi.go.jp");
}

// id/タイトルで地理院地図のベースマップを切替え、対応する base: 行を
// .kasc へ反映する(無ければ追記)。他エンジンへ切り替えても同じベースが再現される
function setGsiBasemap(key) {
  const k = String(key ?? "").trim();
  // globe 中は globe 標準の setBaseLayer で切替え、base: 行の追記は 2D と共通
  if (globeMode) {
    const info = globeBaseInfo(k);
    if (!info) return { ok: false, reason: "notFound", message: `ベースマップ「${k}」が見つかりません(listGsiBasemaps で id/タイトルを確認)` };
    const ml = globeMl();
    if (!ml) return { ok: false, reason: "unavailable" };
    try { ml.setBaseLayer(info); } catch (err) { return { ok: false, reason: String(err?.message || err) }; }
    const b = { id: info.id, title: String(info.title || info.id), url: gsiKascBaseUrl(info.url) };
    let added = false;
    let idx = baseEntries.findIndex(e => e.gsiId === b.id);
    if (idx < 0) {
      baseEntries.push({ item: { type: "base", title: b.title, url: b.url, opts: {}, _idx: 1e9 + baseEntries.length }, gsiId: b.id, tileLayer: null });
      idx = baseEntries.length - 1;
      inspectorInput.value = `${String(inspectorInput.value || "").replace(/\s*$/, "")}\nbase:${b.title.replace(/\|/g, "/")} | ${b.url} | 出典：国土地理院\n`;
      added = true;
      rebuildBasemapSelect();
    }
    const gsel = document.getElementById("basemap-select");
    if (gsel) gsel.value = String(idx);
    baseHidden = false;
    applyBaseSelection();
    return { ok: true, id: b.id, title: b.title, added, active: globeBaseLayerInfo()?.id ?? null };
  }
  const b = gsiBasemapEntries().find(x => x.id === k || x.title === k);
  if (!b) return { ok: false, reason: "notFound", message: `ベースマップ「${k}」が見つかりません(listGsiBasemaps で id/タイトルを確認)` };
  let added = false;
  let idx = baseEntries.findIndex(e => e.gsiId === b.id);
  if (idx < 0) {
    const url = gsiKascBaseUrl(b.url);
    baseEntries.push({ item: { type: "base", title: b.title, url, opts: {}, _idx: 1e9 + baseEntries.length }, gsiId: b.id, tileLayer: null });
    idx = baseEntries.length - 1;
    inspectorInput.value = `${String(inspectorInput.value || "").replace(/\s*$/, "")}\nbase:${b.title.replace(/\|/g, "/")} | ${url} | 出典：国土地理院\n`;
    added = true;
    rebuildBasemapSelect();
  }
  const sel = document.getElementById("basemap-select");
  if (sel) sel.value = String(idx);
  baseHidden = false;
  applyBaseSelection();
  let active = null;
  try { active = gsiBase()?.getActiveId() ?? null; } catch (_) { /* 未到達時は null */ }
  return { ok: true, id: b.id, title: b.title, added, active };
}

// ---- GSI カタログから .kasc への直接取り込み ----
// GSI 側に表示していなくても、カタログ(layersHash)の info から xyz: 行を
// 生成して Canvas レイヤ＋インスペクタへ反映する。
// 表示中レイヤの取り込みは importGsiLayers、こちらはカタログ直接版
async function importGsiCatalog({ ids = null } = {}) {
  let wanted = Object.values(gsiLj()?.layersHash || {})
    .filter(i => i?.url && (!ids?.length || ids.includes(i.id) || ids.includes(i.title)));
  if (!wanted.length) {
    // 遅延ロードのトピック群(src参照)を読み込んで再検索
    await gsiLoadLazyGroups();
    wanted = Object.values(gsiLj()?.layersHash || {})
      .filter(i => i?.url && (!ids?.length || ids.includes(i.id) || ids.includes(i.title)));
  }
  if (!wanted.length) return { ok: false, message: "対象レイヤが見つかりません(listGsiCatalog で id/タイトルを確認)", imported: [], skipped: [], unsupported: [], failed: [] };
  const unsupported = [], skipped = [], imported = [], failed = [], lines = [];
  for (const info of wanted) {
    const url = String(info.url || "").replace(/^\/\//, "https://");
    const title = String(info.title || info.id || "");
    const chk = gsiTileImportable(info);
    if (!chk.importable) { unsupported.push({ id: info.id, title, reason: chk.reason }); continue; }
    if (layerEntries.some(e => e.item._gsiId === info.id || e.item.url === url)) { skipped.push({ id: info.id, title, reason: "取り込み済み" }); continue; }
    const opts = {};
    if (Number.isFinite(info.minZoom)) opts.minzoom = info.minZoom;
    if (Number.isFinite(info.maxZoom)) opts.maxzoom = info.maxZoom;
    const subs = String(info.subdomains || info.subdmains || ""); if (subs) opts.subdomains = subs;
    const attr = info.attribution || (/(maps|cyberjapandata)\.gsi\.go\.jp/i.test(url) ? "国土地理院" : "");
    if (attr) opts.attr = attr;
    const item = { type: "xyz", title: title.replace(/\|/g, "/"), url, opts, visible: true, _gsiId: info.id, _idx: 1e9 + layerEntries.length };
    const entry = { item, pending: true };
    layerEntries.push(entry);
    try {
      await mountEntry(entry);
      applyEntryVisibility(entry);
      entry.pending = false;
      imported.push({ id: info.id, title });
      const optStr = Object.entries(opts).map(([k, v]) => `${k}=${v}`).join(" | ");
      lines.push(`xyz:${item.title} | ${url}${optStr ? ` | ${optStr}` : ""}`);
    } catch (err) {
      layerEntries.splice(layerEntries.indexOf(entry), 1);
      failed.push({ id: info.id, title, reason: String(err?.message || err) });
    }
  }
  if (lines.length) {
    inspectorInput.value = `${String(inspectorInput.value || "").replace(/\s*$/, "")}\n${lines.join("\n")}\n`;
  }
  renderLayerRows();
  const parts = [`${imported.length}件取り込み`];
  if (skipped.length) parts.push(`${skipped.length}件スキップ(取込済み)`);
  if (unsupported.length) parts.push(`${unsupported.length}件未対応`);
  if (failed.length) parts.push(`${failed.length}件失敗`);
  return { ok: imported.length > 0 || skipped.length > 0, imported, skipped, unsupported, failed, message: parts.join("・") };
}

// ---- GSI 表示中レイヤの一時非表示/再表示 ----
// レイヤ解除(removeGsiLayer)とは別に、表示中レイヤーパネルの「非表示」
// チェックと同じ状態(_visibleInfo._isHidden + レイヤの着脱)を切り替える
function setGsiLayerHidden(key, hidden) {
  const ml = gsiMl();
  const info = gsiFindLayerInfo(key);
  if (!ml || !info) return { ok: false, reason: "notFound" };
  if (gsiIsBaseInfo(info)) return { ok: false, reason: "baseLayer" };
  const vi = info._visibleInfo;
  if (!vi?.layer) return { ok: false, reason: "notMounted" };
  const on = !hidden;
  vi._isHidden = !!hidden;
  if (globeMode) {
    // globe 側は imageryLayer._setVisible(show 切替)で着脱する
    if (vi.layer._setVisible) vi.layer._setVisible(globeApis().viewer, on);
    else vi.layer.show = on;
  } else {
    if (on && !gmap.hasLayer(vi.layer)) gmap.addLayer(vi.layer);
    else if (!on && gmap.hasLayer(vi.layer)) gmap.removeLayer(vi.layer);
  }
  ml.fire("change");
  return { ok: true, hidden: !!hidden };
}

// ---- GSI 作図の削除 ----
// listGsiSakuzu の index/タイトルで作図を削除する(Canvas管理レイヤ由来の
// ours=true は Canvas レイヤ側の操作に任せるため対象外)
function removeGsiSakuzu({ indices = null } = {}) {
  if (globeMode) return { ok: false, message: "Globe表示中は作図を操作できません。「2D地図に戻る」後に実行してください" };
  const wanted = gsiSakuzuItems().filter(s => !s.ours &&
    (!indices?.length || indices.includes(s.index) || indices.includes(s.title)));
  if (!wanted.length) return { ok: false, message: "対象の作図が見つかりません(Canvas管理レイヤ以外の作図がありません)", removed: [] };
  const removed = [];
  for (const s of wanted) {
    const item = sakuzu._list[s.index];
    if (!item) continue;
    removeSakuzuItem(item);
    removed.push({ index: s.index, title: s.title });
  }
  return { ok: removed.length > 0, removed, message: `${removed.length}件削除` };
}

// ---- 地理院DEMによる地点標高 ----
// 地理院地図の標高API(getelevation.php)を直接呼ぶ。elevation は m、
// source はメッシュ種別(例: 5mメッシュ（レーザ）)
async function getGsiElevation(latitude, longitude) {
  const lat = Number(latitude), lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, reason: "invalid" };
  const u = `https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon=${encodeURIComponent(lon)}&lat=${encodeURIComponent(lat)}&outtype=JSON`;
  const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) return { ok: false, reason: `http ${r.status}` };
  const j = await r.json();
  return { ok: true, latitude: lat, longitude: lon, elevation: j?.elevation ?? null, source: j?.hsrc || "" };
}

// ---- gsi.go.jp 形式のビュークエリ(視点+ベース+表示レイヤ+disp) ----
// vendored gsimaps のリンク生成(getLinkUrl)と同じ組立を
// PageStateManager 経由で行い、共有URLと Globe 進入URLの両方に使う
function gsiViewQueryString() {
  const psm = gsiApp?._pageStateManager;
  if (!psm) return "";
  try {
    let qs = psm.getPositionQueryString() || "";
    if (qs !== "") qs += "/1/";
    for (const part of [
      psm.getBaseLayerQueryString?.(),
      psm.getLayersQueryString?.(),
      psm.getTileViewSetting?.(),
    ]) {
      if (part) qs += (qs !== "" ? "&" : "#") + part;
    }
    return qs;
  } catch (_) { return ""; }
}

// 現在の視点・ベース・表示中レイヤを maps.gsi.go.jp の URL で返す。
// リンクを実サイトで開くと同じ状態が再現される
function getGsiShareUrl() {
  // globe の iframe ハッシュはそのまま gsi.go.jp globe の permalink 形式
  if (globeMode) {
    const h = frame.contentWindow?.location?.hash || "";
    return h && h !== "#"
      ? { ok: true, url: `https://maps.gsi.go.jp/globe/index_globe.html${h}` }
      : { ok: false, reason: "unavailable" };
  }
  const qs = gsiViewQueryString();
  if (!qs) return { ok: false, reason: "unavailable" };
  return { ok: true, url: `https://maps.gsi.go.jp/${qs}` };
}

// Globe への進入/復帰。上流の「Globe」ボタンが組み立てるのと同じ
// ビュークエリを付けて enterGlobe へ渡す(vendor 側のwindow.openフックと同経路)
function setGsiGlobe(on) {
  if (on) {
    if (globeMode) return { ok: true, already: true, globe: true };
    const qs = gsiViewQueryString();
    // CONFIG.GLOBEURL("./globe/index_globe.html")はiframe内ロケーション基準
    const globe = frame.contentWindow?.CONFIG?.GLOBEURL || "./globe/index_globe.html";
    enterGlobe(`${globe}${qs || ""}`);
    return { ok: true, globe: true };
  }
  if (!globeMode) return { ok: true, already: true, globe: false };
  exitGlobe();
  return { ok: true, globe: false };
}

// ---- GSI 作図(sakuzu)の取り込み ----
// Canvas が注入した sakuzu item(entry.sakuzu と同一)は既存レイヤ扱いで除外。
// 取り込みは GeoJSON コピー(元の作図は二重描画防止で非表示化)。
// fileWrite 可能環境では canvas_data/ へ保存し geojson: 行として .kasc 永続化する
function gsiSakuzuItems() {
  // globe 中は sakuzu(2D側)参照が死んでいるため一覧は空を返す
  if (globeMode) return [];
  const ours = new Set(layerEntries.map(e => e.sakuzu).filter(Boolean));
  return (sakuzu?._list || []).map((item, i) => {
    let features = 0;
    try {
      const gj = item._layer?.toGeoJSON?.();
      features = gj?.type === "FeatureCollection" ? gj.features.length : (gj ? 1 : 0);
    } catch (_) { /* toGeoJSON 非対応の層は0件扱い */ }
    return {
      index: i, title: String(item.getTitle?.() || item._title || `作図${i + 1}`),
      fileName: String(item.getFileName?.() || ""), dataType: item.getDataType?.() ?? item._dataType,
      visible: !!item.getVisible?.(), features, ours: ours.has(item),
    };
  });
}

async function importGsiSakuzu({ indices = null } = {}) {
  if (globeMode) return { ok: false, message: "Globe表示中は取り込めません。「2D地図に戻る」後に実行してください" };
  const wanted = gsiSakuzuItems().filter(s => !s.ours &&
    (!indices?.length || indices.includes(s.index) || indices.includes(s.title)));
  if (!wanted.length) return { ok: false, message: "対象の作図が見つかりません(Canvas管理レイヤ以外の作図がありません)", imported: [], skipped: [], failed: [] };
  const imported = [], skipped = [], failed = [];
  for (const s of wanted) {
    const item = sakuzu._list[s.index];
    try {
      const gj = item?._layer?.toGeoJSON?.();
      const geojson = gj?.type === "Feature" ? { type: "FeatureCollection", features: [gj] } : gj;
      if (!geojson?.features?.length) { skipped.push({ index: s.index, title: s.title, reason: "地物なし" }); continue; }
      const title = s.title.replace(/\|/g, "/");
      let persistent = false;
      try {
        const name = `gsi_sakuzu_${s.index}_${Date.now().toString(36)}.geojson`;
        const saved = await window.kasugaiApi.saveDataFile(name, JSON.stringify(geojson));
        if (saved?.ok) {
          await window.kasugaiApi.addLayer(title, `${saved.dir || "canvas_data"}/${name}`, { type: "geojson" });
          persistent = true;
        }
      } catch (_) { /* fileWrite 不可環境は一時レイヤーへフォールバック */ }
      if (!persistent) await window.kasugaiApi.addDataLayer(title, geojson);
      try { item.setVisible(false); } catch (_) { /* 元作図の非表示化失敗は無視 */ }
      imported.push({ index: s.index, title, features: geojson.features.length, persistent });
    } catch (err) {
      failed.push({ index: s.index, title: s.title, reason: String(err?.message || err) });
    }
  }
  const parts = [`${imported.length}件取り込み`];
  if (skipped.length) parts.push(`${skipped.length}件スキップ`);
  if (failed.length) parts.push(`${failed.length}件失敗`);
  const sessionOnly = imported.length && imported.every(x => !x.persistent);
  return { ok: imported.length > 0 || skipped.length > 0, imported, skipped, failed,
    persistent: imported.some(x => x.persistent),
    message: parts.join("・") + (sessionOnly ? "（この環境では canvas_data/ 保存不可のため一時レイヤー。永続化はローカルサーバー版で）" : "") };
}

// ---- kasugaiApi（AI/外部制御） ----
function maybeLoadEntry(entry) {
  if (globeMode) {
    if (entry.pending || entry._globeDs || entry._globeImagery) return;
    entry.pending = true;
    mountGlobeEntry(entry)
      .then(() => { entry.pending = false; renderLayerRows(); })
      .catch(err => { entry.pending = false; entry.failed = true; entry.error = err?.message || err; renderLayerRows(); console.warn(err); });
    return;
  }
  if (entry.pending || entry.sakuzu || entry.tileLayer) return;
  entry.pending = true;
  mountEntry(entry).then(() => { entry.pending = false; renderLayerRows(); })
    .catch(async err => { entry.pending = false; entry.failed = true; entry.error = (await diagnoseHubLayerError(entry.item, err))?.message || String(err); renderLayerRows(); console.warn(err); });
}

window.kasugaiApi = createPlayerApi({
  engine: "gsimaps",
  legendSwatchUrl: qmlLegendSwatchDataUrl,
  getEntries: () => layerEntries,
  getBaseEntries: () => baseEntries,
  getProjectId: () => currentProjectId,
  getBaseUrl: () => lastBaseUrl,
  loadProject,
  applyInspectorText,
  getInspectorText: () => inspectorInput.value,
  setInspectorText: v => { inspectorInput.value = v; },
  applyEntryVisibility, focusEntry, maybeLoadEntry,
  applyLegendFilter: entry => applyEntryVisibility(entry),
  rerenderLayers: renderLayerRows,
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
    if (globeMode) { globeFlyTo(v); return; }
    gmap?.setView([Number(v.latitude), Number(v.longitude)],
      Number.isFinite(v.zoom) ? v.zoom : heightToViewZoom(v.latitude, v.height, gmapH()));
  },
  getViewInfo: () => {
    // Globe 表示中は gmap が無いため Cesium カメラから視点を返す
    if (globeMode) return globeViewInfo() || globeHashView();
    if (!gmap) return null;
    const c = gmap.getCenter();
    return { latitude: c.lat, longitude: c.lng, zoom: gmap.getZoom(), heading: 0, pitchDeg: 0 };
  },
  // 正典ビュー（Cesium 規約）。Globe 中は iframe ハッシュの視点を正典変換して返す
  viewToUrl: () => {
    if (globeMode) return globeHashView();
    if (!gmap) return null;
    const c = gmap.getCenter();
    return { latitude: c.lat, longitude: c.lng, zoom: gmap.getZoom(),
      height: viewZoomToHeight(c.lat, gmap.getZoom(), gmapH()), pitch: -90, heading: 0 };
  },
  fitBoundsView: (w, s, e, n) => {
    if (globeMode) { globeFitBounds(w, s, e, n); return; }
    gmap?.fitBounds([[s, w], [n, e]], { padding: [50, 50] });
  },
  mountEntry: async (entry, preloaded) => {
    await mountEntry(entry, preloaded);
    applyEntryVisibility(entry);
  },
  unmountEntry,
  reloadEntryData: async entry => {
    const result = await loadVectorItem(entry.item, lastBaseUrl, viewRanges(), vectorHooks);
    entry.item._geojson = result.geojson;
    entry.item._env = (result.geojson._sourceEnv || geojsonExtent(result.geojson)) || null;
    removeSakuzuItem(entry.sakuzu);
    if (globeMode) {
      removeGlobeEntry(entry);
      await mountGlobeEntry(entry);
    } else {
      entry.sakuzu = injectSakuzuLayer(entry.item, result.geojson);
    }
    applyEntryVisibility(entry);
  },
  getEntryGeoJson: entry => entry.item._geojsonViewportSource || entry.item._geojson || null,
  geoTools: () => geoTools,
  setBaseEntryVisible: (entry, on) => {
    if (globeMode) {
      // globe 側のベース表示切替は現在選択行として扱い applyGlobeBaseSelection へ委譲
      const idx = baseEntries.indexOf(entry);
      const sel = document.getElementById("basemap-select");
      if (on && sel && idx >= 0) { sel.value = String(idx); applyBaseSelection(); }
      else if (!on && sel && Number(sel.value) === idx) { sel.value = "-1"; applyBaseSelection(); }
      return;
    }
    const bl = gsiBase();
    if (entry.gsiId && bl) { try { if (on) bl.setActiveId(entry.gsiId); } catch (_) {} }
    if (entry.tileLayer && gmap) {
      if (on && !gmap.hasLayer(entry.tileLayer)) gmap.addLayer(entry.tileLayer);
      else if (!on && gmap.hasLayer(entry.tileLayer)) gmap.removeLayer(entry.tileLayer);
    }
  },
  // .kasc fly_geojson: 行 → フライパス定義（speedはm/s。setFlySettings の書き戻し用に _item を持たせる）
  getFlyPaths: kascFlyPaths.getFlyPaths,
  // flyRoute/addFlyPath の永続化: GeoJSON を canvas_data/ へ保存し fly_geojson: 行を追記。
  // ファイル書込み可能なローカルサーバー版のみ（静的配信ではメモリ登録のみで false を返す）
  persistFlyPath: kascFlyPaths.persistFlyPath,
  // setFlySettings で書き換えた item.opts をインスペクタの fly_geojson: 行へ反映
  syncFlyPathLine: kascFlyPaths.syncFlyPathLine,
  // QGIS ライブ連携: /api/command の liveSync プッシュで即時反映(#62)
  liveSync: async args => liveUpdate(args),
});
// gsimaps 専用: 地理院地図の表示中レイヤ取得・取り込み・操作・カタログ追加・
// 作図取り込み（他エンジンではメソッドが無いため各ツールは自動的に非公開になる）
Object.assign(window.kasugaiApi, {
  listGsiLayers: () => gsiDisplayedLayers(),
  importGsiLayers: opts => importGsiLayers(opts),
  setGsiLayerOpacity, moveGsiLayer, removeGsiLayer,
  listGsiCatalog, addGsiLayer, importGsiCatalog: opts => importGsiCatalog(opts),
  listGsiSakuzu: () => gsiSakuzuItems(),
  importGsiSakuzu: opts => importGsiSakuzu(opts),
  removeGsiSakuzu: opts => removeGsiSakuzu(opts),
  listGsiBasemaps: () => gsiBasemapEntries(),
  setGsiBasemap, setGsiLayerHidden,
  // view: 行の目的別プリセット一覧/適用/解除とポータル画面の開閉。
  // 表示＋フィルタ(＋カメラ/背景)をまとめて適用するテーマの発展形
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
  openPortal() { openPortal(); return kascPortal().available(); },
  closePortal() { closePortal(); return true; },
  getGsiElevation: (lat, lon) => getGsiElevation(lat, lon),
  getGsiShareUrl: () => getGsiShareUrl(),
  setGsiGlobe: on => setGsiGlobe(on),
  // 他エンジンと同じ公開 fitBounds(w,s,e,n)（hook の fitBoundsView と同経路）
  fitBounds: (w, s, e, n) => {
    if (globeMode) { globeFitBounds(w, s, e, n); return; }
    gmap?.fitBounds([[s, w], [n, e]], { padding: [50, 50] });
  },
  // Globe(Cesium)表示中のみ有効な表示効果。2D 中・未対応の効果名・旧Cesiumに
  // プロパティが無い場合は false（ツール側は「不明な効果」として返る）
  setEffect: (name, enabled) => {
    const { viewer } = globeApis();
    if (!viewer) return false;
    const on = !!enabled;
    try {
      const scene = viewer.scene, globe = scene?.globe;
      switch (String(name)) {
        case "lighting": if (globe && "enableLighting" in globe) { globe.enableLighting = on; return true; } return false;
        case "atmosphere": if (scene?.skyAtmosphere && "show" in scene.skyAtmosphere) { scene.skyAtmosphere.show = on; return true; } return false;
        case "fog": if (scene?.fog && "enabled" in scene.fog) { scene.fog.enabled = on; return true; } return false;
        case "depthTest": if (globe && "depthTestAgainstTerrain" in globe) { globe.depthTestAgainstTerrain = on; return true; } return false;
        case "shadows": if ("shadows" in viewer) { viewer.shadows = on; return true; } return false;
        default: return false;
      }
    } catch (_) { return false; }
  },
  // flyTo のドローン視点(height=地上+200m)に使う実標高。
  // 未指定座標は地図中心。getelevation.php が返す hsrc メッシュの値
  sampleGroundHeight: async (lat, lng) => {
    const center = globeMode ? globeViewInfo() : gmap?.getCenter();
    const c = (Number.isFinite(lat) && Number.isFinite(lng)) ? { lat, lng }
      : (center ? { lat: center.lat ?? center.latitude, lng: center.lng ?? center.longitude } : {});
    const r = await getGsiElevation(c.lat, c.lng).catch(() => null);
    return Number.isFinite(r?.elevation) ? r.elevation : 0;
  },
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
// 汎用 setBasemap は .kasc 未登録の GSI ベースマップ名も受け付ける
// (base: 行の自動追記まで行う setGsiBasemap へフォールバック)
const genericSetBasemap = window.kasugaiApi.setBasemap;
window.kasugaiApi.setBasemap = name => genericSetBasemap(name) || !!setGsiBasemap(name).ok;
document.getElementById("gsi-import-layers")?.addEventListener("click", async () => {
  const r = await importGsiLayers().catch(err => ({ ok: false, message: String(err?.message || err) }));
  setInspectorStatus(r.message || "", !r.ok);
});

// ナビゲーションコンパス。2D の地理院地図は常に北固定、Globe 表示中は
// Cesium カメラ heading を反映し、クリックで北へ戻す
(() => {
  const compass = document.querySelector("#nav-compass");
  const bar = document.querySelector(".navigation-toolbar");
  compass?.addEventListener("click", () => {
    if (globeMode) globeFlyTo({ heading: 0 });
  });
  const syncCompass = () => {
    if (!compass) return;
    const heading = globeMode ? Number(globeViewInfo()?.heading || 0) : 0;
    compass.style.transform = `rotateZ(${-heading}deg)`;
  };
  window.setInterval(syncCompass, 500);
  syncCompass();
  document.querySelector("#navigation-toggle")?.addEventListener("click", event => {
    if (!bar) return;
    if (bar.classList.contains("collapsed")) {
      bar.classList.remove("collapsed");
    } else if (bar.classList.contains("compass-only")) {
      bar.classList.replace("compass-only", "collapsed");
    } else {
      bar.classList.add("compass-only");
    }
    const collapsed = bar.classList.contains("collapsed");
    event.currentTarget.textContent = collapsed ? "+" : "−";
    event.currentTarget.setAttribute("aria-label", collapsed ? "展開" : "最小化");
    event.currentTarget.title = collapsed ? "展開" : "最小化";
  });
})();
mountEngineSwitcher(document.querySelector("#engines"), "gsimaps");
// 🏠ボタン・「地図を開く」・Esc・「ビュー解除」の配線(共有ポータルモジュール)
kascPortal().bindEvents();
// ?follow[=<base>] → geo_webview の /live/state をポーリングして表示を追従(#62)
// QGIS Live 操縦パネル(live: 行検出時にパネル先頭へ表示)
mountLivePanel(document.querySelector("#panel"));

configureFollow({
  apply: s => {
    if (globeMode || !gmap) return;
    if (typeof s.lon === "number" && typeof s.lat === "number") {
      gmap.setView([s.lat, s.lon], typeof s.zoom === "number" ? s.zoom : gmap.getZoom());
    } else if (typeof s.zoom === "number") {
      gmap.setZoom(s.zoom);
    }
  },
});
// カレント状態ファイル(Cesium規約)へ現在値を反映する(変化イベント駆動)
bindSessionState("gsimaps");
void initAiChat({ engine: "gsimaps", manageBackend: true });
// ai-chat.js が body 直下に作る #chat-panel(fixed 浮遊)を左ドックの AI 区画へ移設。
// 再生成・遅延生成にも対応するため MutationObserver で常時監視する
function dockChatPanel() {
  const chat = document.querySelector("#chat-panel");
  const dock = document.querySelector("#ai-section");
  if (chat && dock && chat.parentElement !== dock) dock.appendChild(chat);
}
new MutationObserver(dockChatPanel).observe(document.body, { childList: true });
setTimeout(dockChatPanel, 0);
// デバッグ/検証用（内部構造の読み取りのみ）
window._gsimapsDbg = {
  get baseEntries() { return baseEntries; },
  get layerEntries() { return layerEntries; },
  get gsiLayerList() { return gsiMl(); },
};

// ---- 起動 ----
(async () => {
  try { await initUiConfig(); } catch (e) { console.warn("[ui-config]", e); }
  try {
    await loadProject();
  } catch (e) {
    console.error(e);
    setInspectorStatus(`読み込み失敗: ${e?.message || e}`, true);
    document.getElementById("unsupported").textContent = `プロジェクト読込失敗: ${e?.message || e}`;
  }
})();
