// QGIS レイヤースタイル(.qml / QGIS Layer Style)のパース・コンパイルと Cesium への適用。
// QGIS 3.x/4.x が出力する <renderer-v2> 形式を対象に、レンダラ(単一/分類/段階/ルール)・
// シンボルレイヤ(マーカー/ライン/塗りつぶし)・データ定義プロパティ・ラベルを
// 「属性 → 正規化スタイル」の関数にコンパイルする。
// Cesium で再現できない要素(ジオメトリジェネレータ・SVGのパス解釈不能なもの等)は
// 最も近い表現にフォールバックし、warnings に記録する。

const Cesium = window.Cesium;

const MM_TO_PX = 96 / 25.4;       // 1mm ≒ 3.78px (96dpi 換算)
const PT_TO_PX = 96 / 72;         // 1pt ≒ 1.33px
// 塗りつぶしパターンの実寸換算に使う仮の参照縮尺(1:S)。QGIS の mm 指定を
// 「S 分の1 の表示縮尺での見た目」に揃えるための近似値
const REFERENCE_SCALE = 10000;
const METERS_PER_PX = 0.00028 * REFERENCE_SCALE; // 1px ≒ 2.8m

// ---------------------------------------------------------------------------
// 小道具
// ---------------------------------------------------------------------------

function warnOnce(warnings, message) {
  if (!warnings.has(message)) warnings.add(message);
}

// compiled spec の warnings を console へ一度だけ出力する共有ヘルパ。
// Cesium 側は item.qmlStyle.warnings を URL 単位に自前 dedup して出力するため、
// こちらは shared ローダ経由(2D 系エンジンの loadCompiledQml /
// compileEmbeddedStyle)の経路で使う
const _qmlStyleWarnedKeys = new Set();
export function warnQmlStyleToConsole(key, compiled, label = "") {
  if (!compiled?.warnings?.length) return;
  const k = String(key ?? "") || String(label) || compiled.warnings.join("|");
  if (_qmlStyleWarnedKeys.has(k)) return;
  _qmlStyleWarnedKeys.add(k);
  console.warn(`QML スタイル ${label || k}:`, compiled.warnings.join(" / "));
}

// エンジン別のラベル機能カバレッジ(警告の出し分け用)。
// hollowHalo: bufferNoFill(中空ハロー)を canvas ラスタライズで描ける
// obstacle: ラベル障害物の扱い。"geo"=投影ジオメトリで実交差判定(cesium)、
// "bbox"=地物 bbox 近似(leaflet)、false=適用されない
// テーブルに無いエンジン(navara/gsimaps)は未対応扱いで警告を出す
const QML_LABEL_CAPS = {
  cesium:     { hollowHalo: true,  obstacle: "geo",  callout: true  },
  maplibre:   { hollowHalo: true,  obstacle: false,  callout: false },
  openlayers: { hollowHalo: true,  obstacle: false,  callout: false },
  leaflet:    { hollowHalo: true,  obstacle: "bbox", callout: false },
};

// エンジン別のレンダラ/シンボル能力。false=そのエンジンの API では描けない
// (実装ではなくエンジン非対応として処理し、専用の警告を出す)。
// テーブルに無いエンジン名は能力不明として従来の汎用警告のままにする。
//   extrusion   : 25dRenderer の押出し(Cesium polygon.extrudedHeight /
//                 MapLibre fill-extrusion / Navara extrudedHeight)
//   heatmap     : ネイティブ/プラグインのヒートマップ描画
//   patternFill : 画像タイル等のパターン塗り(fill-pattern/CanvasPattern/
//                 SVG<pattern>/ImageMaterialProperty)
//   linePatternFill : パターン塗りのうち LinePatternFill/斜線ハッチを
//                 生成線地物で描ける(テクスチャ塗り非対応エンジン向け)
//   inverted    : invertedPolygonRenderer の全面マスク
//   cluster     : pointCluster の集約表示
//   displacement: pointDisplacement のリング/グリッド配置
//   decorArrow  : ArrowLine の矢印ポリゴン
//   decorMarker : MarkerLine/HashLine の繰り返し装飾
//   decorRaster : RasterLine の画像繰り返し
//   decorLinref : LinearReferencing の里程標
//   decorInterp : InterpolatedLine/Lineburst のセグメント補間
const QML_ENGINE_CAPS = {
  cesium:     { extrusion: true,  heatmap: true,  patternFill: true,  inverted: true,  cluster: true,  displacement: true,  decorArrow: true,  decorMarker: true,  decorRaster: false, decorLinref: true,  decorInterp: true  },
  maplibre:   { extrusion: true,  heatmap: true,  patternFill: true,  inverted: true,  cluster: true,  displacement: true,  decorArrow: true,  decorMarker: true,  decorRaster: true,  decorLinref: true,  decorInterp: true  },
  openlayers: { extrusion: false, heatmap: true,  patternFill: true,  inverted: true,  cluster: true,  displacement: true,  decorArrow: true,  decorMarker: true,  decorRaster: false, decorLinref: true,  decorInterp: true  },
  leaflet:    { extrusion: false, heatmap: true,  patternFill: true,  inverted: true,  cluster: true,  displacement: true,  decorArrow: true,  decorMarker: true,  decorRaster: false, decorLinref: true,  decorInterp: true  },
  navara:     { extrusion: true,  heatmap: false, patternFill: false, inverted: true,  cluster: false, displacement: true,  decorArrow: true,  decorMarker: true,  decorRaster: false, decorLinref: true,  decorInterp: true,  linePatternFill: true },
  gsimaps:    { extrusion: false, heatmap: false, patternFill: false, inverted: true,  cluster: false, displacement: true,  decorArrow: true,  decorMarker: true,  decorRaster: false, decorLinref: true,  decorInterp: true,  linePatternFill: true },
};

// 画像タイル(パターン)に変換される塗りシンボルクラス。CentroidFill は
// パターンではなく interior 点マーカー経路なので含めない
const QML_PATTERN_FILL_CLASSES = new Set([
  "SVGFill", "RasterFill", "LinePatternFill", "PointPatternFill",
  "RandomMarkerFill", "ShapeburstFill", "GradientFill",
]);

// 線装飾シンボルクラス → QML_ENGINE_CAPS のキー
const QML_DECOR_CAP = {
  ArrowLine: "decorArrow",
  MarkerLine: "decorMarker",
  HashLine: "decorMarker",
  RasterLine: "decorRaster",
  LinearReferencing: "decorLinref",
  InterpolatedLine: "decorInterp",
  Lineburst: "decorInterp",
};

// compileQmlStyle 内でエンジン能力を検査し、そのエンジンの API では描けない
// 機能だけ「このエンジンでは未対応です」と警告する(実装ギャップと区別する)
function warnEngineUnsupported(renderer, engine, warnings) {
  const caps = engine ? QML_ENGINE_CAPS[engine] : null;
  if (!caps || !renderer) return;
  if (renderer.d25 && !caps.extrusion)
    warnOnce(warnings, "25dRenderer の押出しはこのエンジンでは未対応です(平面に描画)");
  if (renderer.heatmap) {
    // 汎用文(対応エンジンのみ…)は常に除去し、未対応時のみエンジン別文を出す
    warnings.delete("heatmapRenderer は対応エンジンのみネイティブ描画です(未対応エンジンは点シンボルで近似)");
    if (!caps.heatmap)
      warnOnce(warnings, "heatmapRenderer はこのエンジンでは未対応です(点シンボルで近似)");
  }
  if (renderer.inverted && !caps.inverted)
    warnOnce(warnings, "invertedPolygonRenderer はこのエンジンでは未対応です");
  if (renderer.cluster?.kind === "displacement" && !caps.displacement) {
    warnings.delete("pointDisplacement はリング/グリッド配置と輪郭円を再現します(グルーピングは距離近似)");
    warnOnce(warnings, "pointDisplacement のリング/グリッド配置はこのエンジンでは未対応です(個別描画で近似)");
  }
  else if (renderer.cluster?.kind === "cluster" && !caps.cluster)
    warnOnce(warnings, "pointCluster の集約表示はこのエンジンでは未対応です(個別描画で近似)");
  const badFill = new Set(), badDecor = new Set();
  const scan = sym => {
    for (const l of sym?.layers || []) {
      // linePatternFill cap: texture fill は無いが生成線地物で斜線を描ける
      // エンジン(gsimaps/navara)では LinePatternFill を警告対象から外す
      if (!caps.patternFill && !(caps.linePatternFill && l.cls === "LinePatternFill")
        && QML_PATTERN_FILL_CLASSES.has(l.cls)) badFill.add(l.cls);
      const dk = QML_DECOR_CAP[l.cls];
      if (dk && !caps[dk]) badDecor.add(l.cls);
      if (l.subSymbol) scan(l.subSymbol);
    }
  };
  for (const sym of renderer.symbols?.values?.() || []) scan(sym);
  if (badFill.size)
    warnOnce(warnings, `パターン塗り(${[...badFill].join("/")})はこのエンジンでは未対応です(単色で代替)`);
  if (badDecor.size)
    warnOnce(warnings, `線装飾(${[...badDecor].join("/")})はこのエンジンでは未対応です(単色線で近似)`);
}

// QGIS4 は fontWeight に CSS 系 100..900(400=normal/700=bold)を使い、
// 旧 Qt 系 0..99(50 以上=bold)も残る。400 を Qt 50 相当と誤認して
// 全ラベルを太字化しないよう、両系統を判別する
function qgisFontWeightBold(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return false;
  return n >= 600 || (n < 100 && n >= 50);
}

// "r,g,b,a[,spec:...]" / "#rrggbb[aa]" / "r,g,b" → [r,g,b,a] (0-1 float)
function parseQgisColor(value, fallback = null) {
  if (value == null) return fallback;
  // 既に [r,g,b,a](0-1) ならそのまま返す(サブシンボル色の再パースで
  // 再度 /255 されて透明化する二重パースを防ぐ)。0-255 配列は /255 で正規化
  if (Array.isArray(value)) {
    if (value.length >= 3 && value.every(Number.isFinite)) {
      if (value.every(v => v >= 0 && v <= 1)) return value;
      return [value[0] / 255, value[1] / 255, value[2] / 255,
        value.length >= 4 ? value[3] / 255 : 1];
    }
    return fallback;
  }
  const s = String(value).trim();
  if (!s) return fallback;
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    const n = parseInt(hex, 16);
    if (Number.isNaN(n)) return fallback;
    if (hex.length === 8) return [((n >> 24) & 255) / 255, ((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    if (hex.length === 6) return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
    return fallback;
  }
  const parts = s.split(",");
  if (parts.length < 3) return fallback;
  const r = Number(parts[0]), g = Number(parts[1]), b = Number(parts[2]);
  if (![r, g, b].every(Number.isFinite)) return fallback;
  // 5つ目以降は "rgb:..." 等のカラースペース注記なので無視
  const a = parts.length >= 4 && parts[3].indexOf(":") < 0 ? Number(parts[3]) : 255;
  return [r / 255, g / 255, b / 255, Number.isFinite(a) ? a / 255 : 1];
}

export function toCesiumColor(rgba) {
  return new Cesium.Color(rgba[0], rgba[1], rgba[2], rgba[3]);
}

function withAlpha(rgba, alpha) {
  return [rgba[0], rgba[1], rgba[2], rgba[3] * alpha];
}

// 0-1 係数の属性値パース。"0" も有効値(完全透明)とし、非数・未指定は fallback
function alphaAttr(v, fallback = 1) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}

// fillParts 内の全色へ係数を乗算した新パーツ配列を返す。
// solid だけでなくハッチ/ラインパターン/ポイントパターン/グラデーション/
// 画像パターン(alphaMul)も対象(レイヤ透過度・シンボル alpha 共通)
export function scaleFillPartsAlpha(fillParts, f) {
  if (!Array.isArray(fillParts) || !Number.isFinite(f) || f >= 1) return fillParts;
  const mul = c => (c ? withAlpha(c, f) : c);
  return fillParts.map(pt => {
    if (!pt) return pt;
    const c = { ...pt };
    if (c.solid) c.solid = mul(c.solid);
    if (c.hatch) c.hatch = { ...c.hatch, color: mul(c.hatch.color) };
    if (c.linePattern) c.linePattern = { ...c.linePattern, color: mul(c.linePattern.color) };
    if (c.gradient) c.gradient = { ...c.gradient, color1: mul(c.gradient.color1), color2: mul(c.gradient.color2) };
    if (c.pointPattern) c.pointPattern = { ...c.pointPattern, markers: (c.pointPattern.markers || []).map(m => ({ ...m, alpha: (m.alpha ?? 1) * f })) };
    if (c.imagePattern) c.alphaMul = (c.alphaMul ?? 1) * f;
    return c;
  });
}

// シンボル単位の透明度(spec.alpha)を解決済み spec の全色へ乗算する(破壊的)。
// QGIS のシンボル透過度は塗り・枠線・積層ライン・パターン・生成ジオメトリ
// までシンボル全体に効くため spec 全体を対象にする
export function applySymbolAlpha(spec) {
  const a = Math.max(0, Math.min(1, Number(spec?.alpha)));
  if (!Number.isFinite(a) || a >= 1) return;
  const mul = c => (c ? withAlpha(c, a) : c);
  const mulMarkers = ms => { for (const m of ms || []) m.alpha = (m.alpha ?? 1) * a; };
  if (spec.line) spec.line.color = mul(spec.line.color);
  for (const l of spec.lines || []) { if (l) l.color = mul(l.color); }
  if (spec.outline) spec.outline.color = mul(spec.outline.color);
  mulMarkers(spec.markers);
  mulMarkers(spec.centroid);
  if (spec.fillParts) spec.fillParts = scaleFillPartsAlpha(spec.fillParts, a);
  for (const g of spec.gg || []) {
    if (g.line) g.line.color = mul(g.line.color);
    if (g.outline) g.outline.color = mul(g.outline.color);
    mulMarkers(g.markers);
    if (g.fillParts) g.fillParts = scaleFillPartsAlpha(g.fillParts, a);
  }
}

// QGIS のサイズ単位を px に変換する。MapUnit/MetersInMapUnits は実用上
// 度単位データでは意味を持たないため、近似として px 相当に丸める。
// QGIS4.2 の encodeUnit 実出力は "RenderMetersInMapUnits"(Render 接頭辞)で、
// 4.0 系や自書 QML は "MetersInMapUnits"。両方受け付ける(Inch/Inches も同様)
// フォントの表示倍率。線幅と同じ理由(QGIS はモニタ物理dpiで mm/pt→px
// 変換するが CSS px は 96dpi 固定)で、物理dpi/96 を掛けて QGIS と揃える。
// qml-render.js の DISPLAY_SIZE_SCALE と同じ値にすること
const LABEL_FONT_BOOST = 1.5;
function boostFontPx(px) {
  const n = Number(px);
  if (!Number.isFinite(n) || n <= 0) return n;
  return n * ((typeof window !== "undefined" && window.__displaySizeScale) || LABEL_FONT_BOOST);
}

export function sizeToPx(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  switch (unit) {
    case "MM": return n * MM_TO_PX;
    case "Point": return n * PT_TO_PX;
    case "Pixel": return n;
    case "Inch":
    case "Inches": return n * 96;
    case "Percentage": return n; // 割合値はpx換算不能(近似:数値をそのまま返す)
    case "MapUnit":
    case "MetersInMapUnits":
    case "RenderMetersInMapUnits":
    default: return n * MM_TO_PX * 0.3; // 近似: 実用サイズに収める
  }
}

// 線幅の px 近似は整数へ切り上げる。小数 px のまま WebGL/Canvas で描くと
// アンチエイリアスで実幅より細くかすれて見えるため(QGIS はデバイス px へ
// 丸めて描画する)。0 以下は呼び出し側の最小値フォールバック判定を残すためそのまま返す
export function ceilWidthPx(px) {
  const n = Number(px);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : n;
}

// MapUnit/MetersInMapUnits は px 近似とは別にメートル値も保持し、
// 対応エンジン(Cesium)が距離連動スケーリングで再現する
export function isMapUnitString(u) {
  return u === "MapUnit" || u === "RenderMapUnits"
    || u === "MetersInMapUnits" || u === "RenderMetersInMapUnits";
}

function mapUnitMeters(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return isMapUnitString(unit) ? n : null;
}

// "*_map_unit_scale"(QgsMapUnitScale)の実値形式(実機確認済み):
//   旧形式 "minScale,maxScale" / 新形式 "3x:minScale,maxScale,minSizeMMEnabled,minSizeMM,maxSizeMMEnabled,maxSizeMM"
// このスケールは QgsRenderContext::convertToPainterUnits の MapUnits 分岐でのみ
// 効く(QGIS 実装)。単位が MM/Pixel 等のプロパティでは QGIS 側も無視するため、
// 読んで保持のみ行い警告は出さない
export function parseMapUnitScale(v) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const parts = s.replace(/^3x:/, "").split(",").map(Number);
  const mus = {
    minScale: parts[0] || 0, maxScale: parts[1] || 0,
    minSizeMMEnabled: !!parts[2], minSizeMM: parts[3] || 0,
    maxSizeMMEnabled: !!parts[4], maxSizeMM: parts[5] || 0,
  };
  return (mus.minScale || mus.maxScale || mus.minSizeMMEnabled || mus.maxSizeMMEnabled) ? mus : null;
}

// props マップから "<base>_map_unit_scale" を引く(例: musOf(p,"size")→p.size_map_unit_scale)
export function musOf(p, base) {
  return parseMapUnitScale(p?.[base + "_map_unit_scale"]);
}

// QgsMapUnitScale::computeMapUnitsPerPixel 相当。現縮尺(scaleDenom)で
// 1pxあたり地図単位(mup)をクランプし、size(地図単位)→px を返す。
// mup = scaleDenom × 0.00028(OGC標準ピクセル)。renderScale=scaleDenom とみなす
export const MUP_PER_SCALE_DENOM = 0.00028;
export function mapUnitSizeToPxClamped(sizeMapUnits, mus, scaleDenom) {
  const s = scaleDenom ?? currentMapScale();
  if (!s || !mus || !Number.isFinite(sizeMapUnits)) return null;
  let mup = s * MUP_PER_SCALE_DENOM;
  if (mus.minScale) mup = Math.min(mup / (s / mus.minScale), mup);
  if (mus.maxScale) mup = Math.max(mup / (s / mus.maxScale), mup);
  if (!(mup > 0)) return null;
  let px = sizeMapUnits / mup;
  if (mus.minSizeMMEnabled) px = Math.max(px, mus.minSizeMM * MM_TO_PX);
  if (mus.maxSizeMMEnabled) px = Math.min(px, mus.maxSizeMM * MM_TO_PX);
  return px;
}

// 同様のクランプを 1pxあたり地図単位(mup)へ直接適用する(エンジン側
// 距離連動スケーリングで使う。renderScale = mpp / MUP_PER_SCALE_DENOM)
export function clampMapUnitsPerPixel(mup, mus) {
  if (!mus || !(mup > 0)) return mup;
  const rs = mup / MUP_PER_SCALE_DENOM;
  if (mus.minScale) mup = Math.min(mup / (rs / mus.minScale), mup);
  if (mus.maxScale) mup = Math.max(mup / (rs / mus.maxScale), mup);
  return mup;
}

// QGIS join/cap 名 → canvas/エンジン名(全シンボルレイヤ共通)
const QGIS_JOIN = { bevel: "bevel", miter: "miter", miter2: "miter", round: "round" };
const QGIS_CAP = { square: "square", flat: "butt", butt: "butt", round: "round" };
function qgisJoin(v, fallback = "bevel") { return QGIS_JOIN[String(v || "").toLowerCase()] || fallback; }
function qgisCap(v, fallback = "butt") { return QGIS_CAP[String(v || "").toLowerCase()] || fallback; }

// spec へ *_map_unit_scale / *_unit_scale(QGIS4 の一部クラスは後者の命名)を
// まとめて付与する。mus.<base> = parsed QgsMapUnitScale。
// 少なくとも1つ有効(非ゼロ)なら true を返す(縮尺依存フラグ判定用)
function attachMusProps(spec, p) {
  let has = false;
  for (const k in p || {}) {
    const suf = k.endsWith("_map_unit_scale") ? "_map_unit_scale"
      : k.endsWith("_unit_scale") ? "_unit_scale" : null;
    if (!suf) continue;
    const mus = parseMapUnitScale(p[k]);
    if (mus) { (spec.mus ||= {})[k.slice(0, -suf.length)] = mus; has = true; }
  }
  return has;
}

// ring_filter(実機 QGIS4 名): 0=全リング 1=外周のみ 2=内周のみ。
// 対応エンジンが限られるため spec へ保持し、消費側が扱えなければ警告は出さない近似
function ringFilterOf(p) {
  const n = Number(p?.ring_filter ?? 0);
  return (n === 1 || n === 2) ? n : 0;
}

// "5;2" のようなカスタムダッシュ(線幅単位)または線種名 → [onPx, offPx, ...]
export function dashPattern(styleName, customDash, widthPx, customUnit = "MM") {
  if (customDash && /^\d/.test(String(customDash))) {
    // カスタム破線は指定単位(既定MM)の絶対長。線幅倍数ではない
    const seg = String(customDash).split(";").map(v => sizeToPx(v, customUnit)).filter(v => v > 0);
    if (seg.length >= 2) return seg;
  }
  switch (String(styleName || "solid").toLowerCase().replace(/[_\s]/g, "")) {
    case "solid": return null;
    // 名前付きパターンは Qt PenStyle プリセット(QPen::dashPattern 実機採取: Qt6)
    case "dash":
    case "dashline": return [4 * widthPx, 2 * widthPx];
    case "dot": return [1 * widthPx, 2 * widthPx];
    case "dashdot":
    case "dashdotline": return [4 * widthPx, 2 * widthPx, 1 * widthPx, 2 * widthPx];
    case "dashdotdot":
    case "dashdotdotline": return [4 * widthPx, 2 * widthPx, 1 * widthPx, 2 * widthPx, 1 * widthPx, 2 * widthPx];
    case "nopen":
    case "no": return "none";
    default: return null;
  }
}

// <Option> ツリー → JS 値(Map は再帰、それ以外は value 属性かテキスト)
function optionValue(el) {
  const type = (el.getAttribute("type") || "").toLowerCase();
  if (type === "map" || type === "list") {
    const out = type === "map" ? {} : [];
    for (const child of el.children) {
      if (child.tagName !== "Option") continue;
      const name = child.getAttribute("name");
      if (type === "map") out[name] = optionValue(child);
      else out.push(optionValue(child));
    }
    return out;
  }
  const v = el.getAttribute("value");
  return v !== null ? v : (el.textContent || "");
}

function optionMap(containerEl) {
  if (!containerEl) return {};
  const opt = [...containerEl.children].find(c => c.tagName === "Option" && (c.getAttribute("type") || "").toLowerCase() === "map")
    || [...containerEl.children].find(c => c.tagName === "Option");
  if (!opt) return {};
  const parsed = optionValue(opt);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
}

// QGIS ブレンドモード(QgsPainting::BlendingMode) → canvas の
// globalCompositeOperation。近似できないものは null(通常合成)
const BLEND_TO_COMPOSITE = {
  0: null, 1: "lighter", 2: "screen", 3: "lighter", 4: "lighter",
  5: "darken", 6: "multiply", 7: "color-burn", 8: "overlay",
  9: "soft-light", 10: "hard-light", 11: "difference", 12: "lighter",
  13: "source-over", 14: "destination-over", 15: "destination-out",
  16: "source-in", 17: "destination-in", 18: "destination-out",
  19: "source-atop", 20: "destination-atop", 21: "xor", 22: "lighter",
};

function qgisBlendToComposite(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return BLEND_TO_COMPOSITE[n] ?? null;
}

// シンボルレイヤのペイントエフェクトスタックを正規化する。
// 実機 QGIS4 構造(検証済み): <layer> の子要素 <effect type="dropShadow"> で、
// type は要素属性・各プロパティは内側の <Option type="Map">。
// (Option マップ内の name="effects" という形式は存在しない)
// 実装可能なもの: drawSource/blur/dropShadow/glow/innerGlow/innerShadow/
// colourize/transform。それ以外は呼び出し側で警告する
// applyEffectToCanvas で実装済みのペイントエフェクト種別。
// 未対応種は描画側でソース画像をそのまま出力する(効果なし)ため警告する
const SUPPORTED_PAINT_EFFECTS = new Set([
  "drawsource", "source", "blur", "dropshadow", "glow", "outerglow",
  "innerglow", "innershadow", "colourize", "colorize", "transform",
]);

function parsePaintEffects(layerEl, props, warnings = null) {
  const out = [];
  for (const c of layerEl?.children || []) {
    if (c.tagName !== "effect") continue;
    const p = optionMap(c) || {};
    if (String(p.enabled ?? "1") === "0") continue;
    const fx = { ...p, type: c.getAttribute("type") || p.type || "drawSource" };
    attachMusProps(fx, p);
    out.push(fx);
  }
  if (!out.length) {
    // 手書き・旧形式: Option マップ内の effects/paintEffect キーも拾う
    const raw = props?.effects ?? props?.paintEffect ?? null;
    if (!raw || typeof raw !== "object") return null;
    const list = Array.isArray(raw) ? raw : Object.values(raw);
    for (const e of list) {
      if (!e || typeof e !== "object") continue;
      if (String(e.enabled ?? "1") === "0") continue;
      out.push(e);
    }
  }
  if (warnings) {
    for (const fx of out) {
      const t = String(fx?.type || "drawSource").toLowerCase();
      if (!SUPPORTED_PAINT_EFFECTS.has(t)) {
        warnOnce(warnings, `ペイントエフェクト ${fx.type || t} は未対応です(効果なしで描画)`);
      }
    }
  }
  return out.length ? out : null;
}

// <colorramp type="gradient|random|preset|cpt-city"> → [{offset, rgba}]
// gradient は color1/color2 + "stops"("0.25;r,g,b,a;0.75;r,g,b,a")、
// それ以外はランプ内の <Option type="List"> を順に拾う
function parseColorRamp(rampEl) {
  const stops = [];
  if (!rampEl) return null;
  const add = (offset, v) => {
    const c = parseQgisColor(v, null);
    if (c) stops.push({ offset: Math.min(Math.max(offset, 0), 1), color: c });
  };
  if (rampEl.tagName === "colorramp") {
    const props = optionMap(rampEl);
    if (props.color1) add(0, props.color1);
    if (props.color2) add(1, props.color2);
    // "0.25;r,g,b,a;0.75;r,g,b,a" 形式(カンマ入り色のため2要素ずつ結合)
    const rawStops = String(props.stops || "").split(";");
    for (let i = 0; i + 1 < rawStops.length; i += 2) {
      const off = Number(rawStops[i]);
      if (Number.isFinite(off)) add(off, rawStops[i + 1]);
    }
    for (const [k, v] of Object.entries(props)) {
      const m = /^stop_(\d+)$/.exec(k) || /^color_(\d+)$/.exec(k);
      if (m && typeof v === "string" && v.includes(",")) {
        const [r, g, b, a] = v.split(",");
        add(Number(m[1]) / 100, `${r},${g},${b}${a ? "," + a : ""}`);
      }
    }
  } else {
    // <Option> ツリー直接渡し or リスト内ランプ
    for (const o of rampEl.querySelectorAll?.("Option") || []) {
      const n = o.getAttribute("name") || "";
      if (/^stop_/.test(n)) add(Number(n.slice(5)) / 100, o.getAttribute("value") || o.textContent);
    }
  }
  stops.sort((a, b) => a.offset - b.offset);
  return stops.length ? stops : null;
}

// <data_defined_properties>/<dd_properties> → { propName: {active, expression, field, type} }
// QML は <Option name="properties" type="Map"> 内に各プロパティを持つため
// その層へも潜る
function parseDataDefined(symbolOrLayerEl) {
  const container = [...(symbolOrLayerEl?.children || [])].find(c =>
    c.tagName === "data_defined_properties" || c.tagName === "dd_properties");
  let map = optionMap(container);
  if (map.properties && typeof map.properties === "object") map = map.properties;
  const out = {};
  for (const [name, def] of Object.entries(map)) {
    if (!def || typeof def !== "object") continue;
    const active = String(def.active ?? "0") === "1" || String(def.active).toLowerCase() === "true";
    if (!active) continue;
    out[name] = {
      expression: def.expression ?? "",
      field: def.field ?? "",
      type: String(def.type ?? ""),
      // QgsProperty::Static(type=1) は expression/field ではなく val に値が入る
      value: def.val ?? def.value,
    };
  }
  return out;
}

// DD エントリから値を解決する。expression 優先、なければ field 参照
// blank_segments 書式パーサ(QgsBlankSegmentUtils::parseBlankSegments 準拠)。
// 書式: (((s e, s e),(s e)),((s e))) — 3階層で パート→リング→距離ペア。
// 戻り値 [part][ring] = [[start,end],...](単位は blank_segments_unit 宣言値)。
// 空 () は空リング/パートを示す。書式不正は null
export function parseBlankSegments(str) {
  const parts = [];
  let level = -1, num = "";
  const seg = () => parts[parts.length - 1];
  const rng = () => seg()?.[seg().length - 1];
  const append = lv => {
    if (lv === 0) parts.push([]);
    else if (lv === 1) { if (!parts.length) throw 0; seg().push([]); }
    else if (lv === 2) { if (!rng()) throw 0; rng().push([-1, -1]); }
    else throw 0;
  };
  const addNumber = () => {
    const segs = rng();
    if (!segs?.length) throw 0;
    const last = segs[segs.length - 1];
    const v = Number(num);
    if (num === "" || !Number.isFinite(v)) throw 0;
    if (last[0] === -1) {
      if (segs.length > 1 && segs[segs.length - 2][1] > v) throw 0;
      last[0] = v;
    } else {
      if (last[0] > v) throw 0;
      last[1] = v;
    }
    num = "";
  };
  try {
    for (const c of String(str)) {
      if (num !== "" && (/\s/.test(c) || c === ")" || c === ",")) {
        if (level < 2) throw 0;
        addNumber();
      }
      if (c === "(") { if (level >= 2) throw 0; append(++level); }
      else if (c === ")") {
        if (level < 0) throw 0;
        const r = rng();
        if (level === 2 && r?.length === 1 && r[0][0] === -1) r.pop();
        level--;
      } else if (c === ",") {
        if ((level === 0 && !parts.length) || (level === 1 && !seg()?.length)
          || (level === 2 && !rng()?.length)) throw 0;
        append(level);
      } else if (/[\d.]/.test(c)) num += c;
      else if (!/\s/.test(c)) throw 0;
    }
    if (level !== -1 || num !== "") throw 0;
    // 末尾が始点のみのペアは不正(C++ addNumber が ')' で Missing number を出すのと同等)
    if (parts.some(p => p.some(r => r.some(s => s[0] !== -1 && s[1] === -1)))) throw 0;
  } catch (e) { return null; }
  return parts;
}

// QGIS 4.2/4.4: templated line extra items ("x y angle[,x y angle…]")。
// 座標はレイヤ CRS、角度は degree。QgsSymbolLayerUtils::parseExtraItems 相当。
export function parseExtraItems(str) {
  if (str == null || String(str).trim() === "") return [];
  const out = [];
  for (const part of String(str).split(",")) {
    const bits = part.trim().split(/\s+/).filter(Boolean);
    if (bits.length !== 3) return null;
    const nums = bits.map(Number);
    if (nums.some(v => !Number.isFinite(v))) return null;
    const angle = nums[2];
    if (angle < 0 || angle > 360) return null;
    out.push({ x: nums[0], y: nums[1], angle });
  }
  return out;
}

// decor.blankSegments → 線上距離 d が空白内かを返す判定関数。
// BlankSegmentsWalker 準拠: 距離が [start,end] に入る標点は描画しない。
// partIdx はマルチパート/リング index(線では part、面リングは ring 相当)。
// conv(raw) は blank_segments_unit の生値をサンプラー距離単位へ変換する関数
export function blankCheckForPart(decor, partIdx, conv) {
  const bs = decor?.blankSegments;
  if (!bs?.length) return null;
  // [part][ring]: 線は bs[partIdx][0]、面リング(1パート)は bs[0][partIdx]
  const segs = bs[partIdx]?.[0]?.length ? bs[partIdx][0]
    : bs[0]?.[partIdx]?.length ? bs[0][partIdx] : null;
  if (!segs?.length) return null;
  const cs = segs.map(([s, e]) => [conv(s), conv(e)]);
  let i = 0;
  return d => {
    while (i < cs.length && d > cs[i][1]) i++;
    return i < cs.length && d >= cs[i][0];
  };
}

function ddValue(dd, names, props, fallback) {
  // 色系 DD プロパティの評価中は QGIS のレンダーコンテキスト変数
  // @symbol_color(=現在のシンボル色、ここではベース色 fallback)を供給する。
  // 25dRenderer の壁面陰影 set_color_part(@symbol_color,'value',...) 等が使う
  const isColorDD = names.some(n => /color/i.test(n)) && fallback != null;
  for (const name of names) {
    const entry = dd?.[name];
    if (!entry) continue;
    if (entry.expression) {
      let v;
      if (isColorDD) {
        exprVarScope.push({ symbol_color: fallback });
        try { v = evalExpression(entry.expression, props); } finally { exprVarScope.pop(); }
      } else {
        v = evalExpression(entry.expression, props);
      }
      if (v !== undefined && v !== null) return v;
    }
    if (entry.field && props && props[entry.field] !== undefined) return props[entry.field];
    if (entry.value != null && entry.value !== "") return entry.value;
  }
  return fallback;
}

// ---------------------------------------------------------------------------
// QGIS 式評価器(ルールベース・graduated の式・データ定義プロパティ用)
// サブセット実装: リテラル・フィールド参照・比較/算術/論理・IN/LIKE/IS NULL・
// CASE WHEN・主要関数。評価不能な式は例外 → 呼び出し側でフォールバックする
// ---------------------------------------------------------------------------

function tokenizeExpr(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;
  const push = (t, v) => tokens.push({ t, v });
  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "'") {
      let s = "";
      i++;
      while (i < n) {
        if (src[i] === "'") {
          if (src[i + 1] === "'") { s += "'"; i += 2; continue; }
          i++; break;
        }
        s += src[i++];
      }
      push("str", s);
      continue;
    }
    if (ch === '"') {
      let s = "";
      i++;
      while (i < n) {
        if (src[i] === '"') {
          if (src[i + 1] === '"') { s += '"'; i += 2; continue; }
          i++; break;
        }
        s += src[i++];
      }
      push("field", s);
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(src[i + 1] || ""))) {
      let s = "";
      while (i < n && /[0-9.eE+-]/.test(src[i])) {
        // e+/- 以外の +/- は数値の一部にしない
        if ((src[i] === "+" || src[i] === "-") && !/[eE]/.test(src[i - 1] || "")) break;
        s += src[i++];
      }
      push("num", Number(s));
      continue;
    }
    if (ch === "@") {
      // @map_scale 等の式コンテキスト変数。解決は exprVarResolver 側(描画時点の値)
      let s = "";
      i++;
      while (i < n && /[A-Za-z0-9_.$\u0080-\uffff]/.test(src[i])) s += src[i++];
      push("var", s);
      continue;
    }
    if (ch === "$") {
      // $scale 等の QGIS 式 $変数(@変数と同じ var 経路で解決)
      let s = "";
      i++;
      while (i < n && /[A-Za-z0-9_.\u0080-\uffff]/.test(src[i])) s += src[i++];
      push("var", "$" + s);
      continue;
    }
    const two = src.slice(i, i + 2);
    // QGIS 式のコメント: -- 行コメント / /* */ ブロックコメント
    if (two === "--") { while (i < n && src[i] !== "\n") i++; continue; }
    if (two === "/*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; continue; }
    if (["<=", ">=", "<>", "!=", "||", "//"].includes(two)) { push("op", two); i += 2; continue; }
    if ("+-*/%^=<>()~".includes(ch)) { push(ch === "(" ? "lparen" : ch === ")" ? "rparen" : "op", ch); i++; continue; }
    // [] 添字アクセス(QGIS: 配列 0 始まり/負数=末尾から、文字列=文字、マップ=キー)
    if (ch === "[") { push("lbracket"); i++; continue; }
    if (ch === "]") { push("rbracket"); i++; continue; }
    if (ch === ",") { push("comma", ch); i++; continue; }
    if (/[A-Za-z_\u0080-\uffff]/.test(ch)) {
      let s = "";
      while (i < n && /[A-Za-z0-9_.$\u0080-\uffff]/.test(src[i])) s += src[i++];
      push("ident", s);
      continue;
    }
    // 未知の文字はスキップ
    i++;
  }
  return tokens;
}

// QGIS 式関数 is_layer_visible('名前') の解決先。
// アプリ側が setLayerVisibilityResolver で「レイヤー名 → 表示状態か」を注入する。
// 未設定時・レイヤー未発見時は false(QGIS でレイヤー無し/非表示と同じ扱い)
let layerVisibilityResolver = null;
export function setLayerVisibilityResolver(fn) {
  layerVisibilityResolver = (typeof fn === "function") ? fn : null;
}

// QGIS 式関数 get_feature(layer,attr,value)/get_feature_by_id(layer,id) の解決先。
// アプリ側が (layerName, attrName|null, value) → 地物(properties持ち) を注入する。
// 未注入時は null(QGIS でレイヤー未発見と同じ扱い)
let exprFeatureResolver = null;
export function setExprFeatureResolver(fn) {
  exprFeatureResolver = (typeof fn === "function") ? fn : null;
}

// QGIS 式変数 @map_scale(現在の地図縮尺分母)の供給元。
// アプリ側が setMapScaleGetter で「現在の縮尺」を注入する。
// 未設定時は null → 式内の @map_scale は undefined 扱い(else 分岐へフォールバック)
let mapScaleGetter = null;
export function setMapScaleGetter(fn) {
  mapScaleGetter = (typeof fn === "function") ? fn : null;
}
let evalScaleOverride = null;
// 評価呼出し単位で縮尺を与える経路(olQmlStyleFunction の resolution 等)。
// null で getter へフォールスルー
export function setEvalScale(v) {
  evalScaleOverride = Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null;
}
function currentMapScale() {
  let v = evalScaleOverride;
  if (v == null) { try { v = Number(mapScaleGetter?.()); } catch (e) { v = null; } }
  return Number.isFinite(v) && v > 0 ? v : null;
}
// 現在の評価縮尺分母(setEvalScale 優先・未設定時は mapScaleGetter)を外部公開。
// mbstyle-style.js の ["zoom"] 評価・ルール縮尺ゲートが共有する
export function evalScaleDenom() { return currentMapScale(); }

// @map_scale 等の式コンテキスト変数(@xxx)の解決先。
// アプリ側が setExpressionVariableResolver で「変数名(@抜き) → 値」を注入する。
// undefined を返した変数は NULL 扱い(QGIS の未定義変数と同じ)
let exprVarResolver = null;
export function setExpressionVariableResolver(fn) {
  exprVarResolver = (typeof fn === "function") ? fn : null;
}

// QGIS プロジェクトカスタム変数(@<name>)の現在値。
// .kasc の `var: 名前 | 値` 行を読んだエンジンがプロジェクトごとに注入する。
// QGIS のスコープ順に合わせ、地物/レイヤー変数(exprVarScope)より下位、
// アプリ注入・組み込み既定より上位で参照する
let qgisProjectVars = {};
export function setQgisProjectVariables(vars) {
  const out = {};
  for (const [name, value] of Object.entries(vars || {})) {
    const n = String(name || "").trim();
    if (!n) continue;
    // .kasc はテキスト形式なので型注釈を持たず、値は文字列として保持する。
    // 数値への変換は式の演算子/関数側に任せ、"007" のようなコード値や
    // 先頭ゼロを @<name> の表示結果から失わないようにする
    out[n] = value == null ? "" : String(value);
  }
  qgisProjectVars = out;
}
export function getQgisProjectVariables() { return { ...qgisProjectVars }; }

// @element/@変数 のスコープ束縛(array_filter/array_foreach/with_variable 等の
// 式引数関数が要素評価時に push する。QGIS の QgsExpressionContextScope 相当)
const exprVarScope = [];
function resolveExprVar(name) {
  for (let i = exprVarScope.length - 1; i >= 0; i--) {
    if (exprVarScope[i] && name in exprVarScope[i]) return exprVarScope[i][name];
  }
  const key = String(name ?? "");
  if (Object.prototype.hasOwnProperty.call(qgisProjectVars, key)) return qgisProjectVars[key];
  try {
    const v = exprVarResolver ? exprVarResolver(key) : undefined;
    if (v !== undefined) return v;
  } catch (e) { return null; }
  // 組み込み変数: @map_scale/@scale/$scale は setMapScaleGetter/setEvalScale の供給値を使う
  const vn = String(name ?? "").toLowerCase().replace(/^\$/, "");
  if (vn === "map_scale" || vn === "scale") return currentMapScale();
  // $pi / @pi — QGIS 定数変数
  if (vn === "pi") return Math.PI;
  return null;
}

// 式の値 → Date。文字列/数値/Date を受け、解釈不能は null(QGIS の NULL)
function toExprDate(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (v === null || v === undefined) return null;
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? null : t;
}
// format_date のサブセット: yyyy yy MM M dd d HH mm ss + リテラル
function formatExprDate(d, fmt) {
  const t = toExprDate(d);
  if (!t) return "";
  const map = {
    yyyy: String(t.getFullYear()).padStart(4, "0"),
    yy: String(t.getFullYear() % 100).padStart(2, "0"),
    MM: String(t.getMonth() + 1).padStart(2, "0"),
    M: String(t.getMonth() + 1),
    dd: String(t.getDate()).padStart(2, "0"),
    d: String(t.getDate()),
    HH: String(t.getHours()).padStart(2, "0"),
    mm: String(t.getMinutes()).padStart(2, "0"),
    ss: String(t.getSeconds()).padStart(2, "0"),
  };
  return String(fmt ?? "").replace(/yyyy|yy|MM|M|dd|d|HH|mm|ss/g, m => map[m] ?? m);
}
// ISO-8601 週番号(QGIS week() 相当)
function isoWeekNumber(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const firstDay = (firstThu.getUTCDay() + 6) % 7;
  firstThu.setUTCDate(firstThu.getUTCDate() - firstDay + 3);
  return 1 + Math.round((t - firstThu) / (7 * 86400000));
}

// 名前付きカラーランプ(ramp_color 用)。実機 QgsStyle.defaultStyle() 採取値
// (QGIS 4.0.1 の全35ランプ。cividis 等の 256 ストップ版は 34 点へ間引き)。
// エントリは [offset, "r,g,b,a"]。未登録名は警告して null
const NAMED_RAMPS = {
  "blues":[[0.0,"247,251,255,255"],[0.13,"222,235,247,255"],[0.26,"198,219,239,255"],[0.39,"158,202,225,255"],[0.52,"107,174,214,255"],[0.65,"66,146,198,255"],[0.78,"33,113,181,255"],[0.9,"8,81,156,255"],[1.0,"8,48,107,255"]],
  "brbg":[[0.0,"166,97,26,255"],[0.25,"223,194,125,255"],[0.5,"245,245,245,255"],[0.75,"128,205,193,255"],[1.0,"1,133,113,255"]],
  "bugn":[[0.0,"237,248,251,255"],[0.25,"178,226,226,255"],[0.5,"102,194,164,255"],[0.75,"44,162,95,255"],[1.0,"0,109,44,255"]],
  "bupu":[[0.0,"237,248,251,255"],[0.25,"179,205,227,255"],[0.5,"140,150,198,255"],[0.75,"136,86,167,255"],[1.0,"129,15,124,255"]],
  "cividis":[[0.0,"0,32,77,255"],[0.0312,"0,38,90,255"],[0.0586,"0,43,103,255"],[0.0898,"0,48,111,255"],[0.1211,"1,54,110,255"],[0.1484,"26,59,109,255"],[0.1797,"42,64,108,255"],[0.2109,"53,70,107,255"],[0.2422,"63,76,107,255"],[0.2695,"71,81,107,255"],[0.3008,"79,87,108,255"],[0.332,"87,92,109,255"],[0.3594,"93,97,110,255"],[0.3906,"100,103,112,255"],[0.4219,"108,109,114,255"],[0.4492,"114,114,116,255"],[0.4805,"120,120,119,255"],[0.5117,"128,126,121,255"],[0.543,"135,132,121,255"],[0.5703,"142,138,121,255"],[0.6016,"150,144,120,255"],[0.6328,"158,150,119,255"],[0.6602,"165,156,118,255"],[0.6914,"174,163,116,255"],[0.7227,"182,169,113,255"],[0.75,"190,175,111,255"],[0.7812,"198,182,107,255"],[0.8125,"207,189,103,255"],[0.8438,"216,197,99,255"],[0.8711,"224,203,94,255"],[0.9023,"233,211,88,255"],[0.9336,"242,218,80,255"],[0.9609,"250,225,73,255"],[1.0,"255,234,70,255"]],
  "gnbu":[[0.0,"240,249,232,255"],[0.25,"186,228,188,255"],[0.5,"123,204,196,255"],[0.75,"67,162,202,255"],[1.0,"8,104,172,255"]],
  "greens":[[0.0,"247,252,245,255"],[0.13,"229,245,224,255"],[0.26,"199,233,192,255"],[0.39,"161,217,155,255"],[0.52,"116,196,118,255"],[0.65,"65,171,93,255"],[0.78,"35,139,69,255"],[0.9,"0,109,44,255"],[1.0,"0,68,27,255"]],
  "greys":[[0.0,"250,250,250,255"],[1.0,"5,5,5,255"]],
  "inferno":[[0.0,"0,0,4,255"],[0.0392,"5,4,23,255"],[0.0588,"10,7,34,255"],[0.098,"22,11,57,255"],[0.1176,"30,12,69,255"],[0.1569,"47,10,91,255"],[0.1765,"56,9,98,255"],[0.2157,"73,11,106,255"],[0.2353,"81,14,108,255"],[0.2745,"97,19,110,255"],[0.2941,"105,22,110,255"],[0.3333,"120,28,109,255"],[0.3725,"136,34,106,255"],[0.3922,"144,37,104,255"],[0.4314,"160,42,99,255"],[0.451,"168,46,95,255"],[0.4902,"183,53,87,255"],[0.5098,"191,57,82,255"],[0.549,"204,66,72,255"],[0.5686,"211,71,67,255"],[0.6078,"223,83,55,255"],[0.6275,"228,90,49,255"],[0.6667,"237,105,37,255"],[0.7059,"244,121,24,255"],[0.7255,"247,130,18,255"],[0.7647,"250,148,7,255"],[0.7843,"251,157,7,255"],[0.8235,"252,176,20,255"],[0.8431,"251,186,31,255"],[0.8824,"248,205,55,255"],[0.902,"246,215,70,255"],[0.9412,"242,234,105,255"],[0.9608,"242,242,125,255"],[1.0,"252,255,164,255"]],
  "magma":[[0.0,"0,0,4,255"],[0.0392,"5,4,22,255"],[0.0588,"9,7,32,255"],[0.098,"20,14,54,255"],[0.1176,"26,16,66,255"],[0.1569,"41,17,90,255"],[0.1765,"49,17,101,255"],[0.2157,"66,15,117,255"],[0.2353,"74,16,121,255"],[0.2745,"90,22,126,255"],[0.2941,"98,25,128,255"],[0.3333,"114,31,129,255"],[0.3725,"129,37,129,255"],[0.3922,"137,40,129,255"],[0.4314,"153,45,128,255"],[0.451,"161,48,126,255"],[0.4902,"178,53,123,255"],[0.5098,"186,56,120,255"],[0.549,"202,62,114,255"],[0.5686,"210,66,111,255"],[0.6078,"224,76,103,255"],[0.6275,"231,82,99,255"],[0.6667,"241,96,93,255"],[0.7059,"247,114,92,255"],[0.7255,"249,123,93,255"],[0.7647,"252,142,100,255"],[0.7843,"253,152,105,255"],[0.8235,"254,170,116,255"],[0.8431,"254,180,123,255"],[0.8824,"254,198,138,255"],[0.902,"254,207,146,255"],[0.9412,"253,226,163,255"],[0.9608,"253,235,172,255"],[1.0,"252,253,191,255"]],
  "mako":[[0.0,"11,4,5,255"],[0.0312,"20,9,16,255"],[0.0586,"27,15,26,255"],[0.0898,"35,21,38,255"],[0.1211,"42,27,51,255"],[0.1484,"48,32,62,255"],[0.1797,"53,38,76,255"],[0.2109,"58,44,89,255"],[0.2422,"62,51,103,255"],[0.2695,"64,57,116,255"],[0.3008,"65,64,130,255"],[0.332,"64,73,142,255"],[0.3594,"61,81,149,255"],[0.3906,"58,91,155,255"],[0.4219,"55,100,158,255"],[0.4492,"54,108,160,255"],[0.4805,"53,117,161,255"],[0.5117,"53,126,164,255"],[0.543,"52,135,166,255"],[0.5703,"52,143,167,255"],[0.6016,"52,152,169,255"],[0.6328,"53,161,171,255"],[0.6602,"56,169,172,255"],[0.6914,"60,178,173,255"],[0.7227,"67,186,173,255"],[0.75,"75,194,173,255"],[0.7812,"87,203,173,255"],[0.8125,"106,210,173,255"],[0.8438,"130,216,176,255"],[0.8711,"150,221,181,255"],[0.9023,"171,226,190,255"],[0.9336,"190,232,202,255"],[0.9609,"204,237,214,255"],[1.0,"222,245,229,255"]],
  "orrd":[[0.0,"254,240,217,255"],[0.25,"253,204,138,255"],[0.5,"252,141,89,255"],[0.75,"227,74,51,255"],[1.0,"179,0,0,255"]],
  "oranges":[[0.0,"255,245,235,255"],[0.13,"254,230,206,255"],[0.26,"253,208,162,255"],[0.39,"253,174,107,255"],[0.52,"253,141,60,255"],[0.65,"241,105,19,255"],[0.78,"217,72,1,255"],[0.9,"166,54,3,255"],[1.0,"127,39,4,255"]],
  "prgn":[[0.0,"123,50,148,255"],[0.25,"194,165,207,255"],[0.5,"247,247,247,255"],[0.75,"166,219,160,255"],[1.0,"0,136,55,255"]],
  "piyg":[[0.0,"208,28,139,255"],[0.25,"241,182,218,255"],[0.5,"247,247,247,255"],[0.75,"184,225,134,255"],[1.0,"77,172,38,255"]],
  "plasma":[[0.0,"13,8,135,255"],[0.0392,"38,5,145,255"],[0.0588,"47,5,150,255"],[0.098,"65,4,157,255"],[0.1176,"73,3,160,255"],[0.1569,"89,1,165,255"],[0.1765,"97,0,167,255"],[0.2157,"113,0,168,255"],[0.2353,"120,1,168,255"],[0.2745,"135,7,166,255"],[0.2941,"142,12,164,255"],[0.3333,"156,23,158,255"],[0.3725,"168,34,150,255"],[0.3922,"174,40,146,255"],[0.4314,"186,51,136,255"],[0.451,"191,57,132,255"],[0.4902,"201,68,122,255"],[0.5098,"205,74,118,255"],[0.549,"214,85,109,255"],[0.5686,"218,91,105,255"],[0.6078,"226,102,96,255"],[0.6275,"230,108,92,255"],[0.6667,"237,121,83,255"],[0.7059,"243,133,75,255"],[0.7255,"245,140,70,255"],[0.7647,"249,154,62,255"],[0.7843,"251,161,57,255"],[0.8235,"253,175,49,255"],[0.8431,"254,183,45,255"],[0.8824,"253,198,39,255"],[0.902,"252,206,37,255"],[0.9412,"248,223,37,255"],[0.9608,"246,232,38,255"],[1.0,"240,249,33,255"]],
  "pubu":[[0.0,"241,238,246,255"],[0.25,"189,201,225,255"],[0.5,"116,169,207,255"],[0.75,"43,140,190,255"],[1.0,"4,90,141,255"]],
  "pubugn":[[0.0,"246,239,247,255"],[0.25,"189,201,225,255"],[0.5,"103,169,207,255"],[0.75,"28,144,153,255"],[1.0,"1,108,89,255"]],
  "puor":[[0.0,"230,97,1,255"],[0.25,"253,184,99,255"],[0.5,"247,247,247,255"],[0.75,"178,171,210,255"],[1.0,"94,60,153,255"]],
  "purd":[[0.0,"241,238,246,255"],[0.25,"215,181,216,255"],[0.5,"223,101,176,255"],[0.75,"221,28,119,255"],[1.0,"152,0,67,255"]],
  "purples":[[0.0,"252,251,253,255"],[0.13,"239,237,245,255"],[0.26,"218,218,235,255"],[0.39,"188,189,220,255"],[0.52,"158,154,200,255"],[0.65,"128,125,186,255"],[0.75,"106,81,163,255"],[0.9,"84,39,143,255"],[1.0,"63,0,125,255"]],
  "rdbu":[[0.0,"202,0,32,255"],[0.25,"244,165,130,255"],[0.5,"247,247,247,255"],[0.75,"146,197,222,255"],[1.0,"5,113,176,255"]],
  "rdgy":[[0.0,"202,0,32,255"],[0.25,"244,165,130,255"],[0.5,"255,255,255,255"],[0.75,"186,186,186,255"],[1.0,"64,64,64,255"]],
  "rdpu":[[0.0,"254,235,226,255"],[0.25,"251,180,185,255"],[0.5,"247,104,161,255"],[0.75,"197,27,138,255"],[1.0,"122,1,119,255"]],
  "rdylbu":[[0.0,"215,25,28,255"],[0.25,"253,174,97,255"],[0.5,"255,255,191,255"],[0.75,"171,217,233,255"],[1.0,"44,123,182,255"]],
  "rdylgn":[[0.0,"215,25,28,255"],[0.25,"253,174,97,255"],[0.5,"255,255,192,255"],[0.75,"166,217,106,255"],[1.0,"26,150,65,255"]],
  "reds":[[0.0,"255,245,240,255"],[0.13,"254,224,210,255"],[0.26,"252,187,161,255"],[0.39,"252,146,114,255"],[0.52,"251,106,74,255"],[0.65,"239,59,44,255"],[0.78,"203,24,29,255"],[0.9,"165,15,21,255"],[1.0,"103,0,13,255"]],
  "rocket":[[0.0,"3,5,26,255"],[0.0312,"13,10,33,255"],[0.0586,"23,15,40,255"],[0.0898,"34,19,49,255"],[0.1211,"46,23,57,255"],[0.1484,"56,26,64,255"],[0.1797,"69,28,71,255"],[0.2109,"81,30,77,255"],[0.2422,"94,31,82,255"],[0.2695,"105,31,85,255"],[0.3008,"118,31,88,255"],[0.332,"132,30,90,255"],[0.3594,"144,29,91,255"],[0.3906,"158,26,91,255"],[0.4219,"171,24,90,255"],[0.4492,"183,22,87,255"],[0.4805,"196,23,83,255"],[0.5117,"207,30,77,255"],[0.543,"217,40,71,255"],[0.5703,"225,51,66,255"],[0.6016,"232,64,62,255"],[0.6328,"237,80,62,255"],[0.6602,"240,94,66,255"],[0.6914,"242,109,75,255"],[0.7227,"244,124,85,255"],[0.75,"245,136,96,255"],[0.7812,"245,150,108,255"],[0.8125,"246,163,122,255"],[0.8438,"246,176,137,255"],[0.8711,"246,187,151,255"],[0.9023,"247,199,168,255"],[0.9336,"248,211,186,255"],[0.9609,"249,221,201,255"],[1.0,"250,235,221,255"]],
  "spectral":[[0.0,"215,25,28,255"],[0.25,"253,174,97,255"],[0.5,"255,255,191,255"],[0.75,"171,221,164,255"],[1.0,"43,131,186,255"]],
  "turbo":[[0.0,"48,18,59,255"],[0.0312,"57,42,115,255"],[0.0586,"63,62,156,255"],[0.0898,"68,84,195,255"],[0.1211,"70,105,224,255"],[0.1484,"71,123,242,255"],[0.1797,"68,143,254,255"],[0.2109,"58,163,252,255"],[0.2422,"44,183,240,255"],[0.2695,"32,199,223,255"],[0.3008,"24,215,202,255"],[0.332,"26,228,182,255"],[0.3594,"39,238,164,255"],[0.3906,"63,246,138,255"],[0.4219,"93,252,111,255"],[0.4492,"121,254,89,255"],[0.4805,"150,254,68,255"],[0.5117,"172,251,56,255"],[0.543,"193,243,52,255"],[0.5703,"210,233,53,255"],[0.6016,"227,219,56,255"],[0.6328,"241,203,58,255"],[0.6602,"249,188,57,255"],[0.6914,"254,169,51,255"],[0.7227,"254,147,42,255"],[0.75,"251,126,33,255"],[0.7812,"244,102,23,255"],[0.8125,"235,80,14,255"],[0.8438,"223,63,8,255"],[0.8711,"210,49,5,255"],[0.9023,"193,35,2,255"],[0.9336,"172,23,1,255"],[0.9609,"152,14,1,255"],[1.0,"122,4,3,255"]],
  "viridis":[[0.0,"68,1,84,255"],[0.0392,"71,16,99,255"],[0.0588,"72,23,105,255"],[0.098,"72,36,117,255"],[0.1176,"71,42,122,255"],[0.1569,"69,55,129,255"],[0.1765,"67,61,132,255"],[0.2157,"63,72,137,255"],[0.2353,"61,78,138,255"],[0.2745,"56,89,140,255"],[0.2941,"53,94,141,255"],[0.3333,"49,104,142,255"],[0.3725,"44,113,142,255"],[0.3922,"42,118,142,255"],[0.4314,"39,128,142,255"],[0.451,"37,132,142,255"],[0.4902,"33,142,141,255"],[0.5098,"32,146,140,255"],[0.549,"30,156,137,255"],[0.5686,"31,161,136,255"],[0.6078,"36,170,131,255"],[0.6275,"40,174,128,255"],[0.6667,"53,183,121,255"],[0.7059,"70,192,111,255"],[0.7255,"80,196,106,255"],[0.7647,"101,203,94,255"],[0.7843,"112,207,87,255"],[0.8235,"137,213,72,255"],[0.8431,"149,216,64,255"],[0.8824,"176,221,47,255"],[0.902,"189,223,38,255"],[0.9412,"216,226,25,255"],[0.9608,"229,228,25,255"],[1.0,"253,231,37,255"]],
  "ylgn":[[0.0,"255,255,204,255"],[0.25,"194,230,153,255"],[0.5,"120,198,121,255"],[0.75,"49,163,84,255"],[1.0,"0,104,55,255"]],
  "ylgnbu":[[0.0,"255,255,204,255"],[0.25,"161,218,180,255"],[0.5,"65,182,196,255"],[0.75,"44,127,184,255"],[1.0,"37,52,148,255"]],
  "ylorbr":[[0.0,"255,255,212,255"],[0.25,"254,217,142,255"],[0.5,"254,153,41,255"],[0.75,"217,95,14,255"],[1.0,"153,52,4,255"]],
  "ylorrd":[[0.0,"255,255,178,255"],[0.25,"254,204,92,255"],[0.5,"253,141,60,255"],[0.75,"240,59,32,255"],[1.0,"189,0,38,255"]],
};
const _warnedRamps = new Set();
function rampColorAt(stops, v) {
  const t = Math.min(Math.max(Number(v) || 0, 0), 1);
  let lo = stops[0], hi = stops[stops.length - 1];
  for (let k = 0; k < stops.length; k++) {
    if (stops[k][0] >= t) { hi = stops[k]; lo = stops[k - 1] || stops[0]; break; }
    lo = stops[k];
  }
  const span = hi[0] - lo[0];
  const f = span > 0 ? (t - lo[0]) / span : 0;
  const pa = lo[1].split(",").map(Number), pb = hi[1].split(",").map(Number);
  const mix = pa.map((a, i) => Math.round(a + (pb[i] - a) * f));
  return `${mix[0]},${mix[1]},${mix[2]},${mix[3]}`;
}

// QGIS 式の評価エラー(変換失敗等)。call ノードから上位へ伝播し、
// try() で捕捉されるか compileExpr の式全体 NULL 化で終わる
class ExprEvalError extends Error {}

const EXPR_FUNCS = {
  abs: Math.abs,
  ceil: Math.ceil, ceiling: Math.ceil, floor: Math.floor,
  round: (v, dp = 0) => { const m = 10 ** dp; return Math.round(Number(v) * m) / m; },
  exp: Math.exp, ln: Math.log, log10: Math.log10, sqrt: Math.sqrt,
  log: (a, b) => (b === undefined ? Math.log10(a) : Math.log(b) / Math.log(a)),
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: (a, b) => Math.atan2(a, b),
  radians: v => v * Math.PI / 180, degrees: v => v * 180 / Math.PI,
  pi: () => Math.PI,
  min: (...a) => Math.min(...a.map(Number)), max: (...a) => Math.max(...a.map(Number)),
  clamp: (mn, v, mx) => Math.min(Math.max(v, mn), mx),
  sign: v => Math.sign(Number(v)) || 0, log2: v => Math.log2(Number(v)),
  lower: s => String(s ?? "").toLowerCase(), upper: s => String(s ?? "").toUpperCase(),
  // QGIS 仕様: 1文字の語(a, b 等)は大文字化しない(実機 title('a b')='a b' 確認済)
  title: s => String(s ?? "").replace(/\b\w+/g, w => w.length > 1 ? w[0].toUpperCase() + w.slice(1) : w),
  length: s => String(s ?? "").length, len: s => String(s ?? "").length,
  substr: (s, start, len) => String(s ?? "").substr(Number(start) - 1, len === undefined ? undefined : Number(len)),
  left: (s, n) => String(s ?? "").slice(0, Number(n)), right: (s, n) => String(s ?? "").slice(-Number(n)),
  strpos: (s, sub) => { const i = String(s ?? "").indexOf(String(sub)); return i < 0 ? 0 : i + 1; },
  replace: (s, a, b) => String(s ?? "").split(String(a)).join(String(b)),
  trim: s => String(s ?? "").trim(), ltrim: s => String(s ?? "").replace(/^\s+/, ""), rtrim: s => String(s ?? "").replace(/\s+$/, ""),
  lpad: (s, n, c = " ") => String(s ?? "").padStart(Number(n), String(c)),
  rpad: (s, n, c = " ") => String(s ?? "").padEnd(Number(n), String(c)),
  concat: (...a) => a.map(v => v ?? "").join(""),
  format: (fmt, ...a) => String(fmt ?? "").replace(/%(\d+)/g,
    (m, d) => (a[Number(d) - 1] !== undefined ? String(a[Number(d) - 1]) : m)),
  format_number: (v, dp = 0) => Number(v).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }),
  char: n => { try { return String.fromCodePoint(Number(n)); } catch (e) { return ""; } },
  unicode: s => { const c = String(s ?? "").codePointAt(0); return c === undefined ? null : c; },
  wordwrap: (s, w, delim = "\n") => {
    const width = Math.max(Number(w) || 0, 1);
    return String(s ?? "").split(" ").reduce((lines, word) => {
      const cur = lines[lines.length - 1];
      if ((cur + (cur ? " " : "") + word).length > width) lines.push(word);
      else lines[lines.length - 1] = cur ? `${cur} ${word}` : word;
      return lines;
    }, [""]).join(String(delim));
  },
  // QGIS 仕様: 変換不能なら評価エラーで式全体 NULL(0 ではない・IS NULL も NULL)。
  // ExprEvalError は call ノードから上位へ伝播し compileExpr が式全体 null 化する
  to_int: v => {
    if (v == null) return null;
    if (typeof v === "number") return Number.isFinite(v) ? Math.trunc(v) : null;
    const s = String(v).trim();
    if (/^[+-]?\d+$/.test(s)) return parseInt(s, 10);
    throw new ExprEvalError(`to_int: '${s}' を整数に変換できません`);
  },
  to_real: v => {
    if (v == null) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    const s = String(v).trim();
    const n = Number(s);
    if (s && Number.isFinite(n)) return n;
    throw new ExprEvalError(`to_real: '${s}' を数値に変換できません`);
  },
  to_string: v => String(v ?? ""), to_text: v => String(v ?? ""),
  toint: v => EXPR_FUNCS.to_int(v), toreal: v => EXPR_FUNCS.to_real(v), // QGIS2 旧名エイリアス
  tostring: v => String(v ?? ""),
  // QGIS age(a,b)=a-b の QgsInterval。Canvas に interval 型は無いため
  // ミリ秒差の数値で返す(IS NOT NULL/大小比較は機能。interval リテラル比較は未対応)
  age: (a, b) => { const d1 = toExprDate(a), d2 = toExprDate(b); return (d1 && d2) ? d1 - d2 : null; },
  to_date: v => toExprDate(v), to_datetime: v => toExprDate(v), to_time: v => toExprDate(v),
  todate: v => toExprDate(v), todatetime: v => toExprDate(v), totime: v => toExprDate(v),
  format_date: (d, fmt) => formatExprDate(d, fmt),
  make_date: (y, m, d) => toExprDate(`${Number(y)}-${String(Number(m)).padStart(2, "0")}-${String(Number(d)).padStart(2, "0")}`),
  make_datetime: (y, mo, d, h = 0, mi = 0, s = 0) =>
    toExprDate(`${Number(y)}-${String(Number(mo)).padStart(2, "0")}-${String(Number(d)).padStart(2, "0")}T${String(Number(h)).padStart(2, "0")}:${String(Number(mi)).padStart(2, "0")}:${String(Number(s)).padStart(2, "0")}`),
  make_time: (h, m, s = 0) => toExprDate(`1970-01-01T${String(Number(h)).padStart(2, "0")}:${String(Number(m)).padStart(2, "0")}:${String(Number(s)).padStart(2, "0")}`),
  day_of_week: d => { const t = toExprDate(d); return t ? t.getDay() : null; },
  week: d => { const t = toExprDate(d); return t ? isoWeekNumber(t) : null; },
  coalesce: (...a) => a.find(v => v !== null && v !== undefined),
  if: (c, a, b) => (c ? a : b),
  nullif: (a, b) => (a == b || String(a) === String(b)) ? null : a,
  try: v => v, // 引数は評価済みのためそのまま返す(構文エラーはコンパイル時 null 関数へ)
  is_layer_visible: name => {
    try { return layerVisibilityResolver ? !!layerVisibilityResolver(String(name ?? "")) : false; }
    catch (e) { return false; }
  },
  scale_linear: (v, a1, a2, b1, b2) => b1 + (Number(v) - a1) * (b2 - b1) / ((a2 - a1) || 1),
  // QGIS の scale_exp は 6 引数(末尾=指数)。指数1なら線形と同値
  scale_exp: (v, a1, a2, b1, b2, e = 1) =>
    b1 + (b2 - b1) * Math.pow((Number(v) - a1) / ((a2 - a1) || 1), Number(e)),
  ramp_color: (name, v) => {
    const stops = NAMED_RAMPS[String(name ?? "").toLowerCase()];
    if (!stops) {
      if (!_warnedRamps.has(String(name))) { _warnedRamps.add(String(name)); console.warn(`[qml-style] ramp_color のランプ ${name} は未登録です`); }
      return null;
    }
    return rampColorAt(stops, v);
  },
  // ramp_color_object は QColor 版だが、DD の色解釈は文字列 "r,g,b,a" を
  // parseQgisColor へ渡すため ramp_color と同じ戻り値でよい
  ramp_color_object: (name, v) => EXPR_FUNCS.ramp_color(name, v),
  // color_rgb/color_rgba — QGIS は QColor を返すが、Canvas の DD 色解釈は
  // "r,g,b,a" 文字列を parseQgisColor へ渡すため文字列で返す(0-255 にクランプ)
  color_rgb: (r, g, b) => [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(Number(v) || 0)))).join(",") + ",255",
  color_rgba: (r, g, b, a) => [r, g, b, a].map(v => Math.max(0, Math.min(255, Math.round(Number(v) || 0)))).join(","),
  // geo_userfunc ユーザー関数 line_width(base,min,ref_scale,scale) を
  // 通常関数へ展開したもの: clamp(min, base*ref_scale/scale, base)。
  // 基準縮尺 ref_scale で base mm、ズームアウト(分母増)で線形に細く min で
  // 打止め、ズームイン側は base で頭打ち。同プロジェクトの
  // if(@map_scale>=25000,(1/@map_scale*2.5*25000),2.5) と同じ縮尺則。
  // (実機 QGIS でも未登録のため実側は 0.26mm フォールバック中。関数定義が
  // 見つからない環境でも意図どおり評価されるよう組込み化)
  line_width: (base, min, ref, scale) => {
    const b = Number(base), m = Number(min), r = Number(ref), s = Number(scale);
    if (!Number.isFinite(b)) return null;
    if (!(r > 0) || !(s > 0)) return Number.isFinite(m) ? m : b;
    return Math.min(Math.max(b * r / s, Number.isFinite(m) ? m : -Infinity), b);
  },
  rand: (a = 0, b = 1) => a + Math.random() * (b - a),
  randf: (a = 0, b = 1) => a + Math.random() * (b - a),
  uuid: () => (globalThis.crypto?.randomUUID ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
    })),
  regexp_match: (s, re) => { try { const m = String(s ?? "").search(new RegExp(String(re))); return m < 0 ? 0 : m + 1; } catch (e) { return 0; } },
  regexp_substr: (s, re) => {
    try { const m = String(s ?? "").match(new RegExp(String(re))); return m ? m[0] : ""; }
    catch (e) { return ""; }
  },
  // QGIS の置換後方参照は \1 形式 → JS の $1 へ変換して適用
  regexp_replace: (s, re, rep) => {
    try {
      const jsRep = String(rep ?? "").replace(/\\(\d)/g, "$$$1");
      return String(s ?? "").replace(new RegExp(String(re), "g"), jsRep);
    } catch (e) { return String(s ?? ""); }
  },
  regexp_escape: s => String(s ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  now: () => new Date(),
  year: d => { const t = toExprDate(d); return t ? t.getFullYear() : null; },
  month: d => { const t = toExprDate(d); return t ? t.getMonth() + 1 : null; },
  day: d => { const t = toExprDate(d); return t ? t.getDate() : null; },
  hour: d => { const t = toExprDate(d); return t ? t.getHours() : null; },
  minute: d => { const t = toExprDate(d); return t ? t.getMinutes() : null; },
  second: d => { const t = toExprDate(d); return t ? t.getSeconds() : null; },
  array: (...a) => a,
  array_get: (arr, i) => (Array.isArray(arr) ? arr[Number(i)] : undefined),
  array_length: arr => (Array.isArray(arr) ? arr.length : 0),
  // QGIS 仕様準拠(index は 0 始まり)
  // array_count(array)=要素数(QGIS は1引数。QWC2 の (arr,v) 個数カウントは非準拠)
  array_count: arr => (Array.isArray(arr) ? arr.length : 0),
  // array_all(array,array)=第2配列の全要素が第1配列に含まれるか(QGIS 実機確認済)
  array_all: (a, b) => Array.isArray(a) && Array.isArray(b) && b.every(x => a.includes(x)),
  array_find: (arr, v) => (Array.isArray(arr) ? arr.indexOf(v) : -1),
  array_insert: (arr, i, v) => (Array.isArray(arr) ? [...arr.slice(0, Number(i)), v, ...arr.slice(Number(i))] : null),
  array_intersect: (a, b) => Array.isArray(a) && Array.isArray(b) && b.some(x => a.includes(x)),
  array_remove_all: (arr, v) => (Array.isArray(arr) ? arr.filter(x => x !== v) : arr),
  array_remove_at: (arr, i) => (Array.isArray(arr) ? [...arr.slice(0, Number(i)), ...arr.slice(Number(i) + 1)] : arr),
  array_replace: (arr, b, c) => !Array.isArray(arr) ? arr
    : (c === undefined
      ? (b && typeof b === "object" && !Array.isArray(b) ? arr.map(x => (x in b ? b[x] : x)) : arr)
      : arr.map(x => (x === b ? c : x))),
  array_prioritize: (arr, keys) => !Array.isArray(arr) ? arr
    : [...(Array.isArray(keys) ? keys : []).filter(k => arr.includes(k)),
       ...arr.filter(x => !(Array.isArray(keys) ? keys : []).includes(x))],
  array_max: arr => { const n = (Array.isArray(arr) ? arr : []).map(Number).filter(Number.isFinite); return n.length ? Math.max(...n) : null; },
  array_min: arr => { const n = (Array.isArray(arr) ? arr : []).map(Number).filter(Number.isFinite); return n.length ? Math.min(...n) : null; },
  array_mean: arr => { const n = (Array.isArray(arr) ? arr : []).map(Number).filter(Number.isFinite); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : null; },
  array_median: arr => {
    const n = (Array.isArray(arr) ? arr : []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    if (!n.length) return null;
    const m = Math.floor(n.length / 2);
    return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2;
  },
  array_sum: arr => (Array.isArray(arr) ? arr : []).map(Number).filter(Number.isFinite).reduce((s, x) => s + x, 0),
  generate_series: (start, stop, step = 1) => {
    const s = Number(step) || 1, lo = Number(start), hi = Number(stop), out = [];
    for (let v = lo; s > 0 ? v <= hi : v >= hi; v += s) { out.push(v); if (out.length > 1e6) break; }
    return out;
  },
  // QGIS map(k1,v1,...) → {k:v}。アクセサは map_get/map_akeys/map_avals 系
  map: (...a) => { const o = {}; for (let i = 0; i + 1 < a.length; i += 2) o[a[i]] = a[i + 1]; return o; },
  map_get: (m, k) => (m && typeof m === "object" ? m[k] : null),
  map_akeys: m => (m && typeof m === "object" ? Object.keys(m) : []),
  map_avals: m => (m && typeof m === "object" ? Object.values(m) : []),
  map_exist: (m, k) => !!(m && typeof m === "object" && k in m),
  map_insert: (m, k, v) => ({ ...(m && typeof m === "object" ? m : {}), [k]: v }),
  map_delete: (m, k) => { const o = { ...(m && typeof m === "object" ? m : {}) }; delete o[k]; return o; },
  map_concat: (...ms) => Object.assign({}, ...ms.filter(m => m && typeof m === "object")),
  // regexp_matches(str,re[,empty]): 最初の一致のキャプチャ群(QGIS/QWC2 準拠)
  regexp_matches: (s, re, empty) => {
    try {
      const m = new RegExp(String(re)).exec(String(s ?? ""));
      if (!m) return [];
      return m.slice(1).map(x => (x === "" && empty !== undefined ? empty : x));
    } catch (e) { return []; }
  },
  pow: (a, b) => { const r = Math.pow(Number(a), Number(b)); return Number.isFinite(r) ? r : null; },
  array_first: arr => (Array.isArray(arr) ? arr[0] : undefined),
  array_last: arr => (Array.isArray(arr) ? arr[arr.length - 1] : undefined),
  array_contains: (arr, v) => Array.isArray(arr) && arr.some(x => x == v || String(x) === String(v)),
  array_append: (arr, v) => [...(Array.isArray(arr) ? arr : []), v],
  array_prepend: (arr, v) => [v, ...(Array.isArray(arr) ? arr : [])],
  array_cat: (...arrs) => arrs.flatMap(a => Array.isArray(a) ? a : []),
  array_distinct: arr => Array.isArray(arr) ? [...new Set(arr)] : [],
  array_reverse: arr => Array.isArray(arr) ? [...arr].reverse() : [],
  array_slice: (arr, start, end) => Array.isArray(arr)
    ? arr.slice(Number(start), end === undefined ? undefined : Number(end) + 1) : [],
  array_sort: (arr, asc = true) => Array.isArray(arr) ? [...arr].sort((a, b) => (asc ? 1 : -1) * String(a).localeCompare(String(b), undefined, { numeric: true })) : [],
  array_to_string: (arr, delim = ",") => (Array.isArray(arr) ? arr.join(String(delim)) : String(arr ?? "")),
  string_to_array: (s, delim = ",") => String(s ?? "").split(String(delim)),
  // geo_userfunc ユーザー関数の移植(正本: qgis_live_harness/qgis-plugin/geo_userfunc/functions/user_functions.py)
  // zen2han: 全角英数字(０-９ Ａ-Ｚ ａ-ｚ)→半角。記号・かな・全角スペースは対象外
  // (han2zen は QGIS 側で @qgsfunction 未登録=未対応のままとし、実機と同じ null 扱いにする)
  zen2han: s => {
    if (s === null || s === undefined) return null;
    return [...String(s)].map(c => {
      const cp = c.codePointAt(0);
      const fw = (cp >= 0xFF10 && cp <= 0xFF19) ||
        (cp >= 0xFF21 && cp <= 0xFF3A) || (cp >= 0xFF41 && cp <= 0xFF5A);
      return fw ? String.fromCodePoint(cp - 0xFEE0) : c;
    }).join("");
  },
  // ---- ジオメトリ関数(GeoJSON geometry オブジェクトを受理) ----
  make_point: (x, y, z, m) => {
    const c = [Number(x), Number(y)];
    if (z !== undefined && z !== null) c.push(Number(z));
    if (m !== undefined && m !== null) c.push(Number(m));
    return { type: "Point", coordinates: c };
  },
  make_point_m: (x, y, m) => ({ type: "Point", coordinates: [Number(x), Number(y), Number(m)] }),
  make_line: (...pts) => {
    const cs = pts.map(p => p?.coordinates || p).filter(Array.isArray);
    return cs.length ? { type: "LineString", coordinates: cs } : null;
  },
  make_polygon: (outer, ...inners) => {
    const oc = outer?.coordinates || outer;
    if (!Array.isArray(oc)) return null;
    return { type: "Polygon", coordinates: [oc, ...inners.map(p => p?.coordinates || p).filter(Array.isArray)] };
  },
  // QGIS の n は 1 始まり。geometry_n は MultiGeometry の n 番目要素、
  // 単一幾何は n=1 で自身。GeometryCollection は geometries 配列
  geometry_n: (g, n) => {
    const idx = Number(n) - 1;
    if (!g || idx < 0) return null;
    const t = g.type || "";
    if (t === "GeometryCollection") return g.geometries?.[idx] ?? null;
    if (t.startsWith("Multi")) {
      const single = t.slice(5); // MultiLineString -> LineString
      const c = g.coordinates?.[idx];
      return c ? { type: single, coordinates: c } : null;
    }
    return idx === 0 ? g : null;
  },
  num_geometries: g => {
    if (!g) return null;
    const t = g.type || "";
    if (t === "GeometryCollection") return (g.geometries || []).length;
    if (t.startsWith("Multi")) return (g.coordinates || []).length;
    return 1;
  },
  // point_n: LineString=頂点列、Polygon=外周リング頂点、Point=自身(n=1)。
  // QGIS の頂点列はリング閉合点を含む(外周)
  point_n: (g, n) => {
    const idx = Number(n) - 1;
    if (!g || idx < 0) return null;
    const t = g.type || "";
    let pts = null;
    if (t === "Point") pts = [g.coordinates];
    else if (t === "LineString") pts = g.coordinates;
    else if (t === "Polygon") pts = g.coordinates?.[0];
    else if (t === "MultiPoint") pts = g.coordinates;
    else if (t === "MultiLineString") pts = g.coordinates?.[0];
    else if (t === "MultiPolygon") pts = g.coordinates?.[0]?.[0];
    const c = pts?.[idx];
    return c ? { type: "Point", coordinates: c } : null;
  },
  x: g => {
    if (!g) return null;
    if (g.type === "Point") return g.coordinates?.[0] ?? null;
    return null;
  },
  y: g => {
    if (!g) return null;
    if (g.type === "Point") return g.coordinates?.[1] ?? null;
    return null;
  },
  // azimuth(a,b): a→b の方位角(北=0, 時計回り, ラジアン)。QGIS 準拠
  azimuth: (a, b) => {
    const pa = a?.coordinates || a, pb = b?.coordinates || b;
    if (!Array.isArray(pa) || !Array.isArray(pb)) return null;
    return Math.atan2(pb[0] - pa[0], pb[1] - pa[1]);
  },
  // set_color_part(color, part, value): "r,g,b,a" 文字列を返し
  // DD 色解決の parseQgisColor へそのまま流せる形にする。
  // part: red/green/blue/alpha(0-255)・hsv hue/saturation/value・
  //       hsl hue/saturation/lightness・cmyk cyan/magenta/yellow/black
  set_color_part: (color, part, value) => {
    const rgba = parseQgisColor(color, null);
    if (!rgba) return color;
    let [r, g, b] = rgba.map(v => Math.round(v * 255));
    let a = rgba[3];
    const p = String(part ?? "").toLowerCase();
    // QGIS は set_color_part の第3引数を integer(QVariant::toLongLong 相当)へ
    // 変換してから QColor へ渡す。69.85% は 70% として扱われる
    const v = Math.round(Number(value));
    if (!Number.isFinite(v)) return color;
    if (p === "red") r = v; else if (p === "green") g = v; else if (p === "blue") b = v;
    else if (p === "alpha") a = Math.min(1, Math.max(0, v / 255));
    else if (["hue", "saturation", "value", "hsv_hue", "hsv_saturation", "hsv_value"].includes(p)) {
      // RGB -> HSV
      const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn;
      let h = 0;
      if (d > 0) {
        const rr = r / 255, gg = g / 255, bb = b / 255;
        h = mx === rr ? 60 * (((gg - bb) / d) % 6)
          : mx === gg ? 60 * ((bb - rr) / d + 2) : 60 * ((rr - gg) / d + 4);
        if (h < 0) h += 360;
      }
      let s = mx === 0 ? 0 : d / mx, val = mx;
      // QGIS の HSV/HSL 成分値は 0-100(%)指定。RGB/alpha だけが 0-255。
      // 25dRenderer 既定式の value=40..100 は「40-100%」なので、
      // 0-255 へ読み違えると壁面が意図より大幅に暗くなる
      if (p === "hue" || p === "hsv_hue") h = v < 0 ? 0 : v;
      else if (p === "saturation" || p === "hsv_saturation") s = Math.min(1, Math.max(0, v / 100));
      else val = Math.min(1, Math.max(0, v / 100)); // value/hsv_value
      const c = val * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = val - c;
      const seg = Math.floor((h % 360) / 60) % 6;
      const [rp, gp, bp] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][seg];
      r = (rp + m) * 255; g = (gp + m) * 255; b = (bp + m) * 255;
    } else if (p === "hsl_saturation" || p === "lightness") {
      // RGB -> HSL
      const rr = r / 255, gg = g / 255, bb = b / 255;
      const mx = Math.max(rr, gg, bb), mn = Math.min(rr, gg, bb), d = mx - mn;
      let l = (mx + mn) / 2, s = 0, h = 0;
      if (d > 0) {
        s = d / (1 - Math.abs(2 * l - 1));
        h = mx === rr ? 60 * (((gg - bb) / d) % 6)
          : mx === gg ? 60 * ((bb - rr) / d + 2) : 60 * ((rr - gg) / d + 4);
        if (h < 0) h += 360;
      }
      if (p === "lightness") l = Math.min(1, Math.max(0, v / 100));
      else s = Math.min(1, Math.max(0, v / 100));
      const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
      const seg = Math.floor((h % 360) / 60) % 6;
      const [rp, gp, bp] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][seg];
      r = (rp + m) * 255; g = (gp + m) * 255; b = (bp + m) * 255;
    } else return color; // cmyk 系は未対応 → 変更不要として元色を返す
    return `${Math.round(r)},${Math.round(g)},${Math.round(b)},${Math.round(a * 255)}`;
  },
  // color_part(color, part): 上記と同じ部品名で成分値を返す
  // (RGB/alpha=0-255、hue=度、saturation/value/lightness=0-100)
  color_part: (color, part) => {
    const rgba = parseQgisColor(color, null);
    if (!rgba) return null;
    const [r, g, b] = rgba.map(v => Math.round(v * 255));
    const p = String(part ?? "").toLowerCase();
    if (p === "red") return r; if (p === "green") return g; if (p === "blue") return b;
    if (p === "alpha") return Math.round(rgba[3] * 255);
    if (["hue", "hsv_hue", "saturation", "hsv_saturation", "value", "hsv_value"].includes(p)) {
      const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn;
      // color_part の HSV saturation/value も QGIS 仕様では 0-100(%)
      if (p === "value" || p === "hsv_value") return Math.round(mx * 100);
      if (p === "saturation" || p === "hsv_saturation") return Math.round((mx === 0 ? 0 : d / mx) * 100);
      let h = 0;
      if (d > 0) {
        const rr = r / 255, gg = g / 255, bb = b / 255;
        h = mx === rr ? 60 * (((gg - bb) / d) % 6)
          : mx === gg ? 60 * ((bb - rr) / d + 2) : 60 * ((rr - gg) / d + 4);
        if (h < 0) h += 360;
      }
      return Math.round(h);
    }
    if (p === "lightness") return Math.round((Math.max(r, g, b) + Math.min(r, g, b)) / 2 / 255 * 100);
    return null;
  },
  // darker/lighter: Qt QColor::darker(factor) 準拠(各 RGB 成分 ×100/factor、
  // lighter は ×factor/100)。QGIS QgsExpression darker/lighter はこれを呼ぶ
  darker: (color, f = 150) => {
    const rgba = parseQgisColor(color, null);
    if (!rgba) return color;
    const k = 100 / (Number(f) || 150);
    return `${Math.min(255, Math.round(rgba[0] * 255 * k))},${Math.min(255, Math.round(rgba[1] * 255 * k))},${Math.min(255, Math.round(rgba[2] * 255 * k))},${Math.round(rgba[3] * 255)}`;
  },
  lighter: (color, f = 150) => {
    const rgba = parseQgisColor(color, null);
    if (!rgba) return color;
    const k = (Number(f) || 150) / 100;
    return `${Math.min(255, Math.round(rgba[0] * 255 * k))},${Math.min(255, Math.round(rgba[1] * 255 * k))},${Math.min(255, Math.round(rgba[2] * 255 * k))},${Math.round(rgba[3] * 255)}`;
  },
};

// 未対応の式関数(ユーザー定義 @qgsfunction 等)は一度だけ警告して null 扱い
const _warnedExprFns = new Set();
function warnUnknownExprFunc(name) {
  if (_warnedExprFns.has(name)) return;
  _warnedExprFns.add(name);
  console.warn(`[qml-style] QGIS 式の未対応関数 ${name}() は評価できません(フォールバック値を使用)`);
}

function parseExpr(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const isKw = (kw) => peek()?.t === "ident" && peek().v.toUpperCase() === kw;
  const eatKw = (kw) => { if (isKw(kw)) { pos++; return true; } return false; };

  function parseOr() {
    let left = parseAnd();
    while (isKw("OR")) { next(); left = { t: "or", a: left, b: parseAnd() }; }
    return left;
  }
  function parseAnd() {
    let left = parseNot();
    while (isKw("AND")) { next(); left = { t: "and", a: left, b: parseNot() }; }
    return left;
  }
  function parseNot() {
    if (eatKw("NOT")) return { t: "not", a: parseNot() };
    return parseCmp();
  }
  function parseCmp() {
    let left = parseAdd();
    for (;;) {
      const tk = peek();
      if (tk?.t === "op" && ["=", "<>", "!=", "<", "<=", ">", ">="].includes(tk.v)) {
        next();
        left = { t: "cmp", op: tk.v, a: left, b: parseAdd() };
        continue;
      }
      const not = isKw("NOT") ? (next(), true) : false;
      // QGIS `~` 演算子: 右辺正規表現の部分一致(QWC2 expr_grammar 準拠)
      if (tk?.t === "op" && tk.v === "~") {
        next();
        left = { t: "regex", a: left, pattern: parseAdd(), not };
        continue;
      }
      if (isKw("IN")) {
        next();
        const items = [];
        if (peek()?.t === "lparen") {
          next();
          while (peek() && peek().t !== "rparen") {
            items.push(parseOr());
            if (peek()?.t === "comma") next();
          }
          if (peek()?.t === "rparen") next();
        }
        left = { t: "in", a: left, items, not };
        continue;
      }
      if (isKw("LIKE") || isKw("ILIKE")) {
        const ci = next().v.toUpperCase() === "ILIKE";
        left = { t: "like", a: left, pattern: parseAdd(), ci, not };
        continue;
      }
      if (isKw("BETWEEN")) {
        next();
        const lo = parseAdd();
        eatKw("AND");
        const hi = parseAdd();
        left = { t: "between", a: left, lo, hi, not };
        continue;
      }
      if (isKw("IS")) {
        next();
        const n2 = eatKw("NOT");
        if (eatKw("NULL")) {
          left = { t: "isnull", a: left, not: n2 || not };
        } else {
          // QGIS/QWC2 仕様: 汎用の IS/IS NOT は =/!= と同義
          left = { t: "cmp", op: (n2 || not) ? "!=" : "=", a: left, b: parseAdd() };
        }
        continue;
      }
      if (not) { pos--; } // NOT を消費したが後続が比較語でない場合は戻す
      break;
    }
    return left;
  }
  function parseAdd() {
    let left = parseMul();
    for (;;) {
      const tk = peek();
      if (tk?.t === "op" && (tk.v === "+" || tk.v === "-" || tk.v === "||")) {
        next();
        left = { t: "arith", op: tk.v, a: left, b: parseMul() };
        continue;
      }
      break;
    }
    return left;
  }
  function parseMul() {
    let left = parsePow();
    for (;;) {
      const tk = peek();
      if (tk?.t === "op" && (tk.v === "*" || tk.v === "/" || tk.v === "%" || tk.v === "//")) {
        next();
        left = { t: "arith", op: tk.v, a: left, b: parsePow() };
        continue;
      }
      break;
    }
    return left;
  }
  // QGIS 仕様: ^ は右結合の冪乗で、単項 +/- より弱い
  // (実機 -2^2=4, 2^-1=0.5, 2^3^2=2^(3^2) 確認済)
  function parsePow() {
    const left = parseUnary();
    const tk = peek();
    if (tk?.t === "op" && tk.v === "^") {
      next();
      return { t: "arith", op: "^", a: left, b: parsePow() };
    }
    return left;
  }
  function parseUnary() {
    const tk = peek();
    if (tk?.t === "op" && (tk.v === "-" || tk.v === "+")) {
      next();
      return { t: "unary", op: tk.v, a: parseUnary() };
    }
    return parsePostfix();
  }
  // primary に続く [expr] 添字(チェーン可: a[0][1])
  function parsePostfix() {
    let left = parsePrimary();
    for (;;) {
      if (peek()?.t === "lbracket") {
        next();
        const idx = parseOr();
        if (peek()?.t === "rbracket") next();
        left = { t: "index", a: left, idx };
        continue;
      }
      break;
    }
    return left;
  }
  function parsePrimary() {
    const tk = next();
    if (!tk) return { t: "lit", v: null };
    if (tk.t === "num") return { t: "lit", v: tk.v };
    if (tk.t === "str") return { t: "lit", v: tk.v };
    if (tk.t === "field") return { t: "field", v: tk.v };
    if (tk.t === "var") return { t: "var", v: tk.v };
    if (tk.t === "lparen") {
      const e = parseOr();
      if (peek()?.t === "rparen") next();
      return e;
    }
    if (tk.t === "ident") {
      const name = tk.v;
      const upper = name.toUpperCase();
      if (upper === "CASE") {
        // CASE [operand] WHEN c THEN v ... [ELSE v] END
        let operand = null;
        if (!isKw("WHEN")) operand = parseOr();
        const whens = [];
        let elseExpr = null;
        while (isKw("WHEN")) {
          next();
          const cond = parseOr();
          if (isKw("THEN")) next();
          const val = parseOr();
          whens.push([cond, val]);
        }
        if (isKw("ELSE")) { next(); elseExpr = parseOr(); }
        eatKw("END");
        return { t: "case", operand, whens, elseExpr };
      }
      if (upper === "NULL") return { t: "lit", v: null };
      if (upper === "TRUE") return { t: "lit", v: true };
      if (upper === "FALSE") return { t: "lit", v: false };
      if (upper === "INTERVAL") {
        // interval '1 day'/'2 weeks'/'1.5 hours' 等 → ミリ秒数値
        // (QgsInterval 定数: YEARS=365.25d, MONTHS=30.4375d, WEEKS/DAYS/HOURS/MINUTES/SECONDS)
        const s = next();
        const txt = s?.t === "str" ? s.v : "";
        const UNIT_MS = { year: 31557600000, month: 2629800000, week: 604800000, day: 86400000,
          hour: 3600000, minute: 60000, second: 1000,
          y: 31557600000, mon: 2629800000, w: 604800000, d: 86400000, h: 3600000, m: 60000, min: 60000, s: 1000, sec: 1000 };
        let ms = null;
        const re = /([+-]?\d+(?:\.\d+)?)\s*([a-zA-Z]+)/g;
        let mm, consumed = false;
        while ((mm = re.exec(txt))) {
          const u = UNIT_MS[mm[2].toLowerCase().replace(/s$/, "")] ?? UNIT_MS[mm[2].toLowerCase()];
          if (u === undefined) { ms = null; break; }
          ms = (ms ?? 0) + Number(mm[1]) * u; consumed = true;
        }
        return { t: "lit", v: consumed ? ms : null };
      }
      if (peek()?.t === "lparen") {
        next();
        const args = [];
        while (peek() && peek().t !== "rparen") {
          args.push(parseOr());
          if (peek()?.t === "comma") next();
        }
        if (peek()?.t === "rparen") next();
        return { t: "call", name: name.toLowerCase(), args };
      }
      // クオート無し識別子はフィールド参照として扱う(QGIS の式も同じ解釈)
      return { t: "field", v: name };
    }
    return { t: "lit", v: null };
  }
  return parseOr();
}

function evalAst(node, props) {
  switch (node.t) {
    case "lit": return node.v;
    case "field": {
      const v = props?.[node.v];
      // 裸の map_scale 参照(@なし・フィールド優先)も縮尺として解決する。
      // 地物に同名フィールドが無いときは現在の縮尺分母を返す
      if (v === undefined && node.v === "map_scale") return currentMapScale();
      return v;
    }
    case "var": return resolveExprVar(node.v); // @xxx 変数 → exprVarResolver/組み込み解決
    case "index": {
      // [] 添字: QGIS は配列 0 始まり・負数=末尾から・文字列は1文字・マップはキー参照
      const col = evalAst(node.a, props);
      const ix = evalAst(node.idx, props);
      if (col === null || col === undefined || ix === null || ix === undefined) return null;
      if (Array.isArray(col)) {
        let i = Number(ix);
        if (!Number.isFinite(i)) return null;
        if (i < 0) i = col.length + i;
        return i >= 0 && i < col.length ? col[i] : null;
      }
      if (typeof col === "string") {
        let i = Number(ix);
        if (!Number.isFinite(i)) return null;
        const chars = [...col];
        if (i < 0) i = chars.length + i;
        return i >= 0 && i < chars.length ? chars[i] : null;
      }
      if (typeof col === "object") return col[ix] ?? null; // マップ/地物のキー参照
      return null;
    }
    case "or": return evalAst(node.a, props) || evalAst(node.b, props);
    case "and": return evalAst(node.a, props) && evalAst(node.b, props);
    case "not": return !evalAst(node.a, props);
    case "unary": { const v = Number(evalAst(node.a, props)); return node.op === "-" ? -v : v; }
    case "arith": {
      const a = evalAst(node.a, props), b = evalAst(node.b, props);
      if (node.op === "||") return String(a ?? "") + String(b ?? "");
      switch (node.op) {
        case "+": return Number(a) + Number(b);
        case "-": return Number(a) - Number(b);
        case "*": return Number(a) * Number(b);
        case "/": return Number(b) === 0 ? null : Number(a) / Number(b);
        // QGIS // は整数除算=床除算(実機: -7//2=-4, 7//-2=-4 確認済。QWC2 grammar の
        // Math.floor と一致。ゼロ方向切捨て(Math.trunc)は QGIS とずれるため不採用)
        case "//": return Number(b) === 0 ? null : Math.floor(Number(a) / Number(b));
        case "%": return Number(b) === 0 ? null : Number(a) % Number(b);
        case "^": { const r = Math.pow(Number(a), Number(b)); return Number.isFinite(r) ? r : null; }
      }
      return null;
    }
    case "cmp": {
      const a = evalAst(node.a, props), b = evalAst(node.b, props);
      switch (node.op) {
        case "=": return a == b || String(a) === String(b);
        case "<>": case "!=": return !(a == b || String(a) === String(b));
        case "<": return Number(a) < Number(b);
        case "<=": return Number(a) <= Number(b);
        case ">": return Number(a) > Number(b);
        case ">=": return Number(a) >= Number(b);
      }
      return false;
    }
    case "in": {
      const v = evalAst(node.a, props);
      const hit = node.items.some(item => {
        const iv = evalAst(item, props);
        return iv == v || String(iv) === String(v);
      });
      return node.not ? !hit : hit;
    }
    case "like": {
      const v = String(evalAst(node.a, props) ?? "");
      const p = String(evalAst(node.pattern, props) ?? "")
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
      const hit = new RegExp(`^${p}$`, node.ci ? "i" : "").test(v);
      return node.not ? !hit : hit;
    }
    case "between": {
      const v = Number(evalAst(node.a, props));
      const hit = v >= Number(evalAst(node.lo, props)) && v <= Number(evalAst(node.hi, props));
      return node.not ? !hit : hit;
    }
    case "isnull": {
      const v = evalAst(node.a, props);
      const isNull = v === null || v === undefined;
      return node.not ? !isNull : isNull;
    }
    case "regex": {
      const v = String(evalAst(node.a, props) ?? "");
      const p = String(evalAst(node.pattern, props) ?? "");
      try {
        const hit = new RegExp(p).test(v);
        return node.not ? !hit : hit;
      } catch (e) { return null; }
    }
    case "case": {
      const operand = node.operand ? evalAst(node.operand, props) : undefined;
      for (const [cond, val] of node.whens) {
        const c = evalAst(cond, props);
        const hit = node.operand ? (c == operand || String(c) === String(operand)) : !!c;
        if (hit) return evalAst(val, props);
      }
      return node.elseExpr ? evalAst(node.elseExpr, props) : null;
    }
    case "call": {
      // QGIS try(expr[, fallback]): 第1引数の評価エラーを捕捉して代替値
      if (node.name === "try" && node.args.length) {
        try { return evalAst(node.args[0], props); }
        catch (e) { return node.args.length > 1 ? evalAst(node.args[1], props) : null; }
      }
      // 式引数関数(array_filter/array_foreach/with_variable): 第2/第3引数を
      // 未評価のまま残し @element/@変数 スコープ下で逐次評価する(QGIS 準拠)
      if (node.name === "array_filter" || node.name === "array_foreach") {
        const arr = evalAst(node.args[0], props);
        if (!Array.isArray(arr)) return null;
        const body = node.args[1];
        const each = el => {
          exprVarScope.push({ element: el });
          try { return evalAst(body, props); }
          finally { exprVarScope.pop(); }
        };
        return node.name === "array_filter" ? arr.filter(el => !!each(el)) : arr.map(each);
      }
      if (node.name === "with_variable") {
        const vname = evalAst(node.args[0], props);
        const val = evalAst(node.args[1], props);
        exprVarScope.push({ [String(vname)]: val });
        try { return evalAst(node.args[2], props); }
        finally { exprVarScope.pop(); }
      }
      const args = node.args.map(a => evalAst(a, props));
      // attribute('name')=現行地物 / attribute(feature,'name')=地物オブジェクト指定(QWC2 準拠の2形態)
      if (node.name === "attribute") {
        return args.length < 2 ? props?.[args[0]]
          : (args[0]?.properties?.[args[1]] ?? args[0]?.[args[1]] ?? null);
      }
      // current_value('name') は地物コンテキスト中の属性値参照(フォーム連結評価と同じ props 経路)
      if (node.name === "current_value") return props?.[args[0]];
      if (node.name === "get_feature" || node.name === "get_feature_by_id") {
        // レイヤー横断参照はアプリ注入のリゾルバ経由(未注入時は null + 1回警告)
        if (exprFeatureResolver) {
          try {
            const f = node.name === "get_feature"
              ? exprFeatureResolver(args[0], args[1], args[2])
              : exprFeatureResolver(args[0], null, args[1]);
            return f?.properties ?? f ?? null;
          } catch (e) { return null; }
        }
        warnUnknownExprFunc(node.name + "(レイヤー横断参照: setExprFeatureResolver 未注入)");
        return null;
      }
      if (node.name === "var") return resolveExprVar(args[0]); // var('map_scale') 形式
      // represent_value('fld'[, value]): ValueMap ウィジェットの表示名へ逆引き。
      // 1 引数は現行地物の属性値を参照(QGIS QgsValueMapFieldFormatter::representValue 準拠)
      if (node.name === "represent_value") {
        const maps = resolveExprVar("__valueMap");
        const f = args[0];
        const v = args.length > 1 ? args[1] : props?.[f];
        const rev = maps?.[String(f)];
        if (!rev) return v;
        const hit = rev[String(v)];
        return hit !== undefined ? hit : v;
      }
      const fn = EXPR_FUNCS[node.name];
      if (!fn) { warnUnknownExprFunc(node.name); return null; }
      // 評価エラー(to_int 変換失敗等)は式全体の失敗として上位へ伝播。
      // 実装側の予期せぬ例外のみ局所 null 化する
      try { return fn(...args); } catch (e) { if (e instanceof ExprEvalError) throw e; return null; }
    }
  }
  return null;
}

const exprCache = new Map();
// 式文字列 → (props)=>value の関数にコンパイルする。失敗時は常に null を返す関数
// 評価中の例外(ExprEvalError 伝播・予期せぬ例外)も式全体 NULL とする
// (QGIS の evalError → NULL と同じ。ルール/DD 側は null を除外扱いにできる)
function compileExpr(src) {
  const key = String(src || "");
  if (exprCache.has(key)) return exprCache.get(key);
  let fn;
  try {
    const ast = parseExpr(tokenizeExpr(key));
    fn = props => { try { return evalAst(ast, props); } catch (e) { return null; } };
  } catch (e) {
    fn = () => null;
  }
  exprCache.set(key, fn);
  return fn;
}

function evalExpression(src, props) {
  return compileExpr(src)(props);
}

// 検証・プローブ用: QGIS 式文字列を直接評価する公開口
// (DD/ルール/ラベル等の内部経路と同一の評価器・変数リゾルバを使う)
export function evalQgisExpression(src, props) {
  return evalExpression(src, props);
}

// QGIS mapTip テンプレート評価: HTML 中の [% 式 %] を地物属性で評価して
// 結果文字列へ置換する(QgsMapTip と同じ置換規則。式評価器は evalExpression 共有)
export function evalMapTipTemplate(tpl, props) {
  return String(tpl || "").replace(/\[%\s*([\s\S]*?)\s*%\]/g,
    (_, expr) => {
      const v = evalExpression(expr, props);
      return v == null ? "" : String(v);
    });
}

// ---------------------------------------------------------------------------
// QML パース: <symbols>/<renderer-v2>/<labeling>
// ---------------------------------------------------------------------------

function parseSymbolEl(symbolEl, warnings = null) {
  const layers = [];
  for (const layerEl of symbolEl.children) {
    if (layerEl.tagName !== "layer") continue;
    const props = optionMap(layerEl);
    let subSymbol = null;
    for (const c of layerEl.children) {
      if (c.tagName === "symbol") { subSymbol = parseSymbolEl(c, warnings); break; }
    }
    layers.push({
      cls: layerEl.getAttribute("class") || "",
      enabled: layerEl.getAttribute("enabled") !== "0",
      locked: layerEl.getAttribute("locked") === "1",
      pass: Number(layerEl.getAttribute("pass")) || 0,
      props,
      dd: parseDataDefined(layerEl),
      subSymbol,
      // シンボルレイヤの合成モードとペイントエフェクト(#58)
      blend: qgisBlendToComposite(layerEl.getAttribute("blend_mode") ?? props.blend_mode ?? props.blendMode),
      effects: parsePaintEffects(layerEl, props, warnings),
    });
  }
  layers.sort((a, b) => a.pass - b.pass);
  return {
    name: symbolEl.getAttribute("name") || "",
    geomType: symbolEl.getAttribute("type") || "", // marker|line|fill
    alpha: alphaAttr(symbolEl.getAttribute("alpha")),
    dd: parseDataDefined(symbolEl),
    layers,
  };
}

function parseSymbols(rendererEl, warnings = null) {
  const symbols = new Map();
  const container = [...rendererEl.children].find(c => c.tagName === "symbols");
  if (!container) return symbols;
  for (const s of container.children) {
    if (s.tagName !== "symbol") continue;
    const parsed = parseSymbolEl(s, warnings);
    symbols.set(parsed.name, parsed);
  }
  return symbols;
}

// renderer-v2 → { evaluate(props)->symbolName[], legend:[{label,symbolName}] }
function compileRenderer(rendererEl, warnings) {
  const type = rendererEl.getAttribute("type") || "singleSymbol";
  const symbols = parseSymbols(rendererEl, warnings);
  const legend = [];
  // symbollevels="1": シンボルレイヤ pass 番号で地物をまたいだ描画順を制御
  // する QGIS モード。全レイヤを pass 順に一括描画する本物の再現は Web
  // エンジンでは不可能なため、各地物の最小 pass を z 順位近似として使う
  const symbolLevels = String(rendererEl.getAttribute("symbollevels") ?? "0") === "1"
    || String(rendererEl.getAttribute("symbollevels") ?? "").toLowerCase() === "true";
  const ctx = { symbols, warnings, legend, symbolLevels };

  switch (type) {
    case "singleSymbol": {
      const name = [...symbols.keys()][0];
      if (name) legend.push({ label: "", symbolName: name });
      return { evaluate: () => (name ? [name] : []), ...ctx };
    }
    case "25dRenderer": // QGIS4 の実レンダラ名(実機検証済み)。"25d" は旧/手書き名
    case "25d": {
      // QGIS 2.5D レンダラ: 屋根色(面シンボル)+立体表示。高さは QML に
      // 保持されず固定値のため、Cesium polygon.extrudedHeight で簡易近似(#64)
      // QGIS4 は面シンボルを <symbols> コンテナではなく <renderer-v2> の
      // 直接の <symbol> 子要素として出力する(実機出力検証済み)
      if (!symbols.size) {
        const symEl = [...rendererEl.children].find(c => c.tagName === "symbol");
        if (symEl) { const s = parseSymbolEl(symEl, warnings); symbols.set(s.name || "symbol", s); }
      }
      const name = [...symbols.keys()][0];
      if (name) legend.push({ label: "", symbolName: name });
      warnOnce(warnings, "25dRenderer は固定高さの簡易 2.5D 近似です(ドレープ時は無効)");
      return { evaluate: () => (name ? [name] : []), ...ctx, d25: { height: 10 } };
    }
    case "categorizedSymbol": {
      const attr = rendererEl.getAttribute("attr") || "";
      const getAttr = compileExpr(attr);
      const cats = [];
      const catEl = [...rendererEl.children].find(c => c.tagName === "categories");
      let elseSymbol = null;
      // QGIS 4.x: 複数値カテゴリは <category><val value=.. type=../></category>、
      // fallback(全てのその他)は value="NULL" type="NULL" で出力される
      const typedCatValue = (v, type) => {
        if (String(type || "").toUpperCase() === "NULL") return null;
        if (/^(int|integer|long|longlong|ulonglong|double|float|number)$/i.test(String(type || ""))) return Number(v);
        if (/^bool$/i.test(String(type || ""))) return String(v).toLowerCase() === "true" || v === "1";
        return v;
      };
      for (const c of catEl?.children || []) {
        if (c.tagName !== "category") continue;
        const symbolName = c.getAttribute("symbol") || "";
        const render = c.getAttribute("render") !== "false";
        const vals = [...c.children].filter(x => x.tagName === "val")
          .map(x => typedCatValue(x.getAttribute("value") ?? "", x.getAttribute("type")));
        const hasValueAttr = c.hasAttribute("value");
        const raw = c.getAttribute("value") ?? "";
        const type = c.getAttribute("type") || "";
        const value = hasValueAttr ? typedCatValue(raw, type) : null;
        const label = c.getAttribute("label") || (vals.length ? vals.map(String).join(", ") : String(raw));
        const isFallback = !vals.length && (!hasValueAttr || raw === "" || String(type).toUpperCase() === "NULL");
        if (isFallback) {
          // 「その他」カテゴリ(ELSE 相当)も凡例に載せる。複数あっても1件だけ
          if (!elseSymbol && symbolName) { elseSymbol = symbolName; legend.push({ label, symbolName }); }
        }
        else {
          cats.push({ value: vals.length ? null : value, values: vals.length ? vals : null, symbolName, render });
          legend.push({ label, symbolName });
        }
      }
      const catMatches = (catValue, v) =>
        catValue == v || String(catValue) === String(v)
        || (catValue == null && (v == null || v === ""));
      return {
        evaluate(props) {
          const v = getAttr(props);
          for (const cat of cats) {
            if (!cat.render) continue;
            if (cat.values?.length) {
              if (cat.values.some(cv => catMatches(cv, v))) return [cat.symbolName];
            } else if (catMatches(cat.value, v)) return [cat.symbolName];
          }
          return elseSymbol ? [elseSymbol] : [];
        },
        ...ctx,
      };
    }
    case "graduatedSymbol": {
      const attr = rendererEl.getAttribute("attr") || "";
      const getAttr = compileExpr(attr);
      const ranges = [];
      const rangeEl = [...rendererEl.children].find(c => c.tagName === "ranges");
      for (const r of rangeEl?.children || []) {
        if (r.tagName !== "range") continue;
        const entry = {
          lower: Number(r.getAttribute("lower")),
          upper: Number(r.getAttribute("upper")),
          symbolName: r.getAttribute("symbol") || "",
          render: r.getAttribute("render") !== "false",
        };
        ranges.push(entry);
        legend.push({ label: r.getAttribute("label") || `${entry.lower} - ${entry.upper}`, symbolName: entry.symbolName });
      }
      return {
        evaluate(props) {
          const v = Number(getAttr(props));
          if (!Number.isFinite(v)) return [];
          for (const r of ranges) {
            if (!r.render) continue;
            if (v >= r.lower && v <= r.upper) return [r.symbolName];
          }
          return [];
        },
        ...ctx,
      };
    }
    // QGIS writes the type as "RuleRenderer"; "RuleBased" is kept for
    // hand-authored/renamed files that already use it.
    case "RuleBased":
    case "RuleRenderer": {
      const rulesEl = [...rendererEl.children].find(c => c.tagName === "rules");
      const rootRules = [];
      const parseRule = (ruleEl) => {
        // checkstate="0" は無効ルール(QGIS 実出力)。子ルールも描画しない
        if (ruleEl.getAttribute("checkstate") === "0") return null;
        const filter = ruleEl.getAttribute("filter");
        const rule = {
          symbolName: ruleEl.getAttribute("symbol") || null,
          label: ruleEl.getAttribute("label") || "",
          scaleMin: Number(ruleEl.getAttribute("scalemindenom")) || 0,
          scaleMax: Number(ruleEl.getAttribute("scalemaxdenom")) || 0,
          isElse: /^ELSE$/i.test(String(filter || "").trim()),
          filterFn: filter && !/^ELSE$/i.test(filter) ? compileExpr(filter) : null,
          children: [],
        };
        if (rule.symbolName && rule.label) legend.push({ label: rule.label, symbolName: rule.symbolName });
        for (const c of ruleEl.children) {
          if (c.tagName === "rule") {
            const sub = parseRule(c);
            if (sub) rule.children.push(sub);
          }
        }
        return rule;
      };
      for (const c of rulesEl?.children || []) {
        if (c.tagName === "rule") {
          const r = parseRule(c);
          if (r) rootRules.push(r);
        }
      }
      // 各ルールの有効スケール範囲(継承込み)を列挙。レイヤー全体の
      // 表示範囲(ユニオン)計算に使う
      const ruleScales = [];
      (function collectScales(rs, inh) {
        for (const r of rs) {
          const s = { min: r.scaleMin || inh.min, max: r.scaleMax || inh.max };
          ruleScales.push(s);
          collectScales(r.children, s);
        }
      })(rootRules, { min: 0, max: 0 });
      const matchRule = (rules, props, inheritedScale, depth = 0) => {
        if (depth > 16) return null;
        let elseRule = null;
        // 現在縮尺が取れる場合のみ、範囲外のルールをスキップして次の
        // ルールへ進める(QGIS のルール別縮尺切替)。取れない場合は
        // 従来通り条件一致のみで判定し、範囲は描画側の表示ゲートに任せる
        const curScale = currentMapScale();
        for (const rule of rules) {
          const scale = {
            min: rule.scaleMin || inheritedScale.min,
            max: rule.scaleMax || inheritedScale.max,
          };
          if (curScale != null && ((scale.max > 0 && curScale > scale.max) || (scale.min > 0 && curScale < scale.min))) continue;
          if (rule.isElse) { elseRule = { rule, scale }; continue; }
          const ok = rule.filterFn ? !!rule.filterFn(props) : true;
          if (!ok) continue;
          // 子ルール(ネスト絞り込み)を優先し、なければ自身のシンボル
          const childHit = rule.children.length ? matchRule(rule.children, props, scale, depth + 1) : null;
          if (childHit) return childHit;
          if (rule.symbolName) return { symbolName: rule.symbolName, scale };
          if (!rule.symbolName && rule.children.length) {
            const hit = matchRule(rule.children, props, scale, depth + 1);
            if (hit) return hit;
          }
          return null;
        }
        if (elseRule) {
          const { rule, scale } = elseRule;
          const childHit = rule.children.length ? matchRule(rule.children, props, scale, depth + 1) : null;
          if (childHit) return childHit;
          if (rule.symbolName) return { symbolName: rule.symbolName, scale };
        }
        return null;
      };
      return {
        evaluate(props) {
          const hit = matchRule(rootRules, props, { min: 0, max: 0 });
          if (!hit) return { names: [], scale: null };
          return { names: [hit.symbolName], scale: hit.scale };
        },
        ruleScales,
        ...ctx,
      };
    }
    case "nullSymbol":
      return { evaluate: () => [], ...ctx };
    case "embeddedSymbol": {
      // 実機 QGIS4 出力: <symbols> の既定シンボルのみを持つ(内側 renderer 無し)。
      // ただし embeddedSymbolRenderer が参照する地物ごとの埋め込みシンボル本体は
      // QML に保持されない。既定シンボルで代替描画すると QGIS では無描画の
      // レイヤに赤枠等が出てしまうため、復元不可能な場合は無描画へ倒す
      warnOnce(warnings, "embeddedSymbol の地物別埋め込みシンボルは QML に保持されないため描画しません");
      return { evaluate: () => [], ...ctx };
    }
    case "mergedFeatureRenderer": {
      // 実機 QGIS4 出力: 内側 <renderer-v2> を持つラッパー。QGIS はポリゴン
      // 地物をディゾルブ統合してから描画するが、真の統合は Web エンジンで
      // 再現不能のため内側レンダラへ委譲して個別描画で近似する。
      // spec.merged は将来のジオメトリ統合フック用に保持
      const inner = [...rendererEl.children].find(c => c.tagName === "renderer-v2");
      warnOnce(warnings, "mergedFeatureRenderer は地物統合を再現しません(個別描画で近似)");
      if (inner) {
        const compiledInner = compileRenderer(inner, warnings);
        return { ...compiledInner, merged: true };
      }
      const name = [...symbols.keys()][0];
      if (name) legend.push({ label: "", symbolName: name });
      return { evaluate: () => (name ? [name] : []), ...ctx, merged: true };
    }
    case "invertedPolygonRenderer": {
      // 「地物の外側を塗る」マスク。内側の renderer-v2 を評価したうえで
      // spec に inverted フラグを立て、エンジン側が
      // 世界矩形 − 地物リング(穴)のポリゴンで描画する
      const inner = [...rendererEl.children].find(c => c.tagName === "renderer-v2");
      const compiledInner = inner ? compileRenderer(inner, warnings) : null;
      if (compiledInner) {
        const innerEval = compiledInner.evaluate;
        return {
          evaluate(props) {
            const r = innerEval(props);
            if (r == null) return r;
            if (Array.isArray(r)) return r;
            return r; // ルール形は {names, scale}
          },
          ...compiledInner,
          inverted: true,
        };
      }
      // 内側 renderer 無し: 最初のシンボルで近似
      const name = [...symbols.keys()][0];
      warnOnce(warnings, "invertedPolygonRenderer は近似描画です(外側シンボルを全面適用)");
      return { evaluate: () => (name ? [name] : []), ...ctx, inverted: true };
    }
    case "heatmapRenderer": {
      // ヒートマップ: 半径・重み式・カラーランプを spec として保持し、
      // 対応エンジン(OpenLayers/MapLibre)ではネイティブヒートマップを使う
      const ramp = parseColorRamp([...rendererEl.children].find(c => c.tagName === "colorramp"));
      const heatmap = {
        radiusPx: Math.max(sizeToPx(rendererEl.getAttribute("radius") ?? 10, rendererEl.getAttribute("radius_unit") || "MM"), 1),
        weightFn: rendererEl.getAttribute("weight_expression") ? compileExpr(rendererEl.getAttribute("weight_expression")) : null,
        maxValue: Number(rendererEl.getAttribute("max_value") ?? rendererEl.getAttribute("maximum_value")) || 0,
        ramp,
        quality: Number(rendererEl.getAttribute("quality")) || 0,
      };
      warnOnce(warnings, "heatmapRenderer は対応エンジンのみネイティブ描画です(未対応エンジンは点シンボルで近似)");
      // ヒートマップ非対応エンジン用のフォールバック点シンボル
      const fbName = "__kasc_heatmap_default__";
      if (!symbols.has(fbName)) {
        symbols.set(fbName, {
          name: fbName, geomType: "marker", alpha: 1, dd: {},
          layers: [{
            cls: "SimpleMarker", enabled: true, locked: false, pass: 0, dd: {}, subSymbol: null,
            props: { name: "circle", size: "2", size_unit: "MM", color: "58,123,213,178", outline_color: "44,94,168,255" },
          }],
        });
      }
      return { evaluate: () => [fbName], ...ctx, unsupported: true, heatmap };
    }
    case "pointCluster":
    case "pointDisplacement": {
      // クラスタ/変位: 内側レンダラのシンボルを引き継ぎ、対応エンジンは
      // ネイティブのクラスタ表示を使う(OpenLayers/MapLibre)
      const inner = [...rendererEl.children].find(c => c.tagName === "renderer-v2");
      const compiledInner = inner ? compileRenderer(inner, warnings) : null;
      const cluster = {
        kind: type === "pointCluster" ? "cluster" : "displacement",
        // 実属性名(実機 QGIS4 検証済み): クラスタ/変位の距離は
        // tolerance + toleranceUnit。distance/distance_unit は存在しない旧名フォールバック
        distancePx: sizeToPx(rendererEl.getAttribute("tolerance") ?? rendererEl.getAttribute("distance") ?? 2,
          rendererEl.getAttribute("toleranceUnit") || rendererEl.getAttribute("distance_unit") || "MM") || 30,
        // pointDisplacement の配置方式は placement(0=Ring,1=ConcentricRings,2=Grid)。
        // point_displacement_renderer は存在しない旧名フォールバック
        ringStyle: { 0: "ring", 1: "concentric", 2: "grid" }[Number(rendererEl.getAttribute("placement"))]
          ?? String(rendererEl.getAttribute("point_displacement_renderer") ?? ""),
        // 中心シンボルは <symbol> 子要素(属性ではない)。旧属性名も読むが
        // 実機 QGIS4 の出力には存在しない
        renderer: rendererEl.getAttribute("renderer") || rendererEl.getAttribute("centerSymbol") || "",
        // pointDisplacement のグループ輪郭円(Qgis C++ renderGroup 準拠):
        // circleColor/circleWidth(+unit)/circleRadiusAddition。
        // クラスタでは circleWidth=0 で非描画
        circleColor: parseQgisColor(rendererEl.getAttribute("circleColor")),
        circleWidthPx: rendererEl.hasAttribute("circleWidth")
          ? Math.max(sizeToPx(rendererEl.getAttribute("circleWidth"),
              rendererEl.getAttribute("circleWidthUnit") || "MM") || 0, 0) : null,
        circleRadiusAdditionPx: sizeToPx(rendererEl.getAttribute("circleRadiusAddition") || 0,
          rendererEl.getAttribute("circleRadiusAdditionUnit") || "MM") || 0,
      };
      // クラスタ中心シンボル(<symbol name="centerSymbol"> は renderer-v2 の
      // 直接の子で <symbols> コンテナには入らない)。badgeCanvas ファクトリは
      // compileQmlStyle 側で images スコープと共に添える
      const centerEl = [...rendererEl.children].find(c => c.tagName === "symbol");
      if (centerEl) cluster.centerSymbol = parseSymbolEl(centerEl, warnings);
      if (type === "pointDisplacement") {
        warnOnce(warnings, "pointDisplacement はリング/グリッド配置と輪郭円を再現します(グルーピングは距離近似)");
      }
      if (compiledInner) return { ...compiledInner, cluster };
      warnOnce(warnings, `レンダラ ${type} には未対応です(既定スタイルで描画)`);
      return { evaluate: () => [], ...ctx, unsupported: true, cluster };
    }
    default: {
      // mergedFeatureRenderer / embedded 等のラッパー系は内側の renderer-v2 に委譲する
      const inner = [...rendererEl.children].find(c => c.tagName === "renderer-v2");
      if (inner) return compileRenderer(inner, warnings);
      warnOnce(warnings, `レンダラ ${type} には未対応です(既定スタイルで描画)`);
      return { evaluate: () => [], ...ctx, unsupported: true };
    }
  }
}

// ---------------------------------------------------------------------------
// シンボルレイヤ → 正規化スタイル
// ---------------------------------------------------------------------------

// マーカー形状名 → canvas パス描画関数(中心0,0・半径1に正規化)
// QGIS QgsSimpleMarkerSymbolLayerBase::shapeToPolygon /
// prepareMarkerPath (qgsmarkersymbollayer.cpp) と同一座標。
// 全形状は ±1 の正規化座標で定義し、呼出し側が size/2 でスケールする
// (QGIS は transform.scale(half,half) = size がバウンディングボックス径)
const MARKER_SHAPES = {
  circle(ctx) { ctx.arc(0, 0, 1, 0, Math.PI * 2); },
  // QGIS: arcTo(-1,-1,2,2, 0°,180°) + lineTo(0,0) → 上半分の扇形
  semi_circle(ctx) { ctx.arc(0, 0, 1, Math.PI, 0); ctx.lineTo(0, 0); ctx.closePath(); },
  // QGIS: arcTo(90°,120°) + lineTo(0,0) → 上→左→左下 の 120° 楔形
  third_circle(ctx) { ctx.arc(0, 0, 1, Math.PI * 5 / 6, Math.PI * 1.5); ctx.lineTo(0, 0); ctx.closePath(); },
  // QGIS: arcTo(90°,90°) + lineTo(0,0) → 上→左 の左上90° 楔形
  quarter_circle(ctx) { ctx.arc(0, 0, 1, Math.PI, Math.PI * 1.5); ctx.lineTo(0, 0); ctx.closePath(); },
  square(ctx) { ctx.rect(-1, -1, 2, 2); },
  // QGIS: VERTEX_OFFSET_FROM_ORIGIN = 0.6072 の八角方形
  square_with_corners(ctx) {
    const v = 0.6072;
    ctx.moveTo(-v, 1); ctx.lineTo(v, 1); ctx.lineTo(1, v);
    ctx.lineTo(1, -v); ctx.lineTo(v, -1); ctx.lineTo(-v, -1);
    ctx.lineTo(-1, -v); ctx.lineTo(-1, v); ctx.closePath();
  },
  rounded_square(ctx) { ctx.roundRect(-1, -1, 2, 2, 0.25); },
  // QGIS: (-1,0),(0,1),(1,0),(0,-1) 正菱形
  diamond(ctx) { ctx.moveTo(-1, 0); ctx.lineTo(0, 1); ctx.lineTo(1, 0); ctx.lineTo(0, -1); ctx.closePath(); },
  // QGIS: (1,0.5),(1,-1),(-1,-1),(-1,0.5),(0,1) 方形+下向き頂点
  shield(ctx) {
    ctx.moveTo(1, 0.5); ctx.lineTo(1, -1); ctx.lineTo(-1, -1);
    ctx.lineTo(-1, 0.5); ctx.lineTo(0, 1); ctx.closePath();
  },
  pentagon(ctx) { polygonPath(ctx, 5, -Math.PI / 2); },
  hexagon(ctx) { polygonPath(ctx, 6, -Math.PI / 2); },
  // QGIS: VERTEX_OFFSET = 1/(1+√2) ≈ 0.4142 のフラットエッジ八角形
  octagon(ctx) {
    const v = 1 / (1 + Math.SQRT2);
    ctx.moveTo(-v, 1); ctx.lineTo(v, 1); ctx.lineTo(1, v);
    ctx.lineTo(1, -v); ctx.lineTo(v, -1); ctx.lineTo(-v, -1);
    ctx.lineTo(-1, -v); ctx.lineTo(-1, v); ctx.closePath();
  },
  decagon(ctx) {
    ctx.moveTo(0.5878, 0.8090); ctx.lineTo(0.9511, 0.3090);
    ctx.lineTo(0.9511, -0.3090); ctx.lineTo(0.5878, -0.8090);
    ctx.lineTo(0, -1); ctx.lineTo(-0.5878, -0.8090);
    ctx.lineTo(-0.9511, -0.3090); ctx.lineTo(-0.9511, 0.3090);
    ctx.lineTo(-0.5878, 0.8090); ctx.lineTo(0, 1); ctx.closePath();
  },
  // QGIS: (-1,1),(1,1),(0,-1) 二等辺(正三角形ではない)
  triangle(ctx) { ctx.moveTo(-1, 1); ctx.lineTo(1, 1); ctx.lineTo(0, -1); ctx.closePath(); },
  equilateral_triangle(ctx) { polygonPath(ctx, 3, -Math.PI / 2); },
  // QGIS: (-1,1),(0,1),(0,-1) Triangle の左半分
  right_half_triangle(ctx) { ctx.moveTo(-1, 1); ctx.lineTo(0, 1); ctx.lineTo(0, -1); ctx.closePath(); },
  // QGIS: (0,1),(1,1),(0,-1) Triangle の右半分
  left_half_triangle(ctx) { ctx.moveTo(0, 1); ctx.lineTo(1, 1); ctx.lineTo(0, -1); ctx.closePath(); },
  // QGIS: (-1,-1),(1,1),(-1,1) 左下の直角三角形
  diagonal_half_square(ctx) { ctx.moveTo(-1, -1); ctx.lineTo(1, 1); ctx.lineTo(-1, 1); ctx.closePath(); },
  // QGIS: inner_r = cos(72°)/cos(36°) ≈ 0.38197 の4芒星
  star_diamond(ctx) { starPath(ctx, 4, Math.cos(Math.PI * 72 / 180) / Math.cos(Math.PI * 36 / 180)); },
  // QGIS: inner_r = cos(72°)/cos(36°) ≈ 0.38197 の5芒星
  star(ctx) { starPath(ctx, 5, Math.cos(Math.PI * 72 / 180) / Math.cos(Math.PI * 36 / 180)); },
  regular_star(ctx) { MARKER_SHAPES.star(ctx); },
  // QGIS: THICKNESS=0.3 の8方向アステリスク(24頂点)
  asterisk_fill(ctx) {
    const h = 0.15;                    // HALF_THICKNESS = 0.3/2
    const ip = 0.3 / Math.SQRT2;       // INTERSECTION_POINT
    const d1 = Math.SQRT1_2 - ip * 0.5; // DIAGONAL1 ≈ 0.6010
    const d2 = Math.SQRT1_2 + ip * 0.5; // DIAGONAL2 ≈ 0.8132
    ctx.moveTo(-h, -1); ctx.lineTo(h, -1);
    ctx.lineTo(h, -h - ip); ctx.lineTo(d1, -d2); ctx.lineTo(d2, -d1);
    ctx.lineTo(h + ip, -h); ctx.lineTo(1, -h); ctx.lineTo(1, h);
    ctx.lineTo(h + ip, h); ctx.lineTo(d2, d1); ctx.lineTo(d1, d2);
    ctx.lineTo(h, h + ip); ctx.lineTo(h, 1); ctx.lineTo(-h, 1);
    ctx.lineTo(-h, h + ip); ctx.lineTo(-d1, d2); ctx.lineTo(-d2, d1);
    ctx.lineTo(-h - ip, h); ctx.lineTo(-1, h); ctx.lineTo(-1, -h);
    ctx.lineTo(-h - ip, -h); ctx.lineTo(-d2, -d1); ctx.lineTo(-d1, -d2);
    ctx.lineTo(-h, -h - ip); ctx.closePath();
  },
  // QGIS: moveTo(0,0.75) + 左右 210° 円弧のハート(近似)
  heart(ctx) {
    ctx.moveTo(0, 0.75);
    ctx.bezierCurveTo(-1.4, -0.1, -0.8, -1.1, 0, -0.5);
    ctx.bezierCurveTo(0.8, -1.1, 1.4, -0.1, 0, 0.75);
    ctx.closePath();
  },
  // QGIS: Cross は線のみ(塗りは cross_fill)。腕幅 ±0.2
  cross_fill(ctx) {
    const w = 0.2;
    ctx.moveTo(-1, -w); ctx.lineTo(-w, -w); ctx.lineTo(-w, -1);
    ctx.lineTo(w, -1); ctx.lineTo(w, -w); ctx.lineTo(1, -w);
    ctx.lineTo(1, w); ctx.lineTo(w, w); ctx.lineTo(w, 1);
    ctx.lineTo(-w, 1); ctx.lineTo(-w, w); ctx.lineTo(-1, w);
    ctx.closePath();
  },
  cross(ctx) { ctx.moveTo(-1, 0); ctx.lineTo(1, 0); ctx.moveTo(0, -1); ctx.lineTo(0, 1); },
  cross2(ctx) {
    ctx.moveTo(-1, -1); ctx.lineTo(1, 1); ctx.moveTo(1, -1); ctx.lineTo(-1, 1);
  },
  x(ctx) { MARKER_SHAPES.cross2(ctx); },
  diagonal_cross(ctx) { MARKER_SHAPES.cross2(ctx); },
  line(ctx) { ctx.moveTo(0, -1); ctx.lineTo(0, 1); },
  // QGIS: (0,-1),(0.5,-0.5),(0.25,-0.5),(0.25,1),(-0.25,1),(-0.25,-0.5),(-0.5,-0.5) 塗り上向き矢印
  arrow(ctx) {
    ctx.moveTo(0, -1); ctx.lineTo(0.5, -0.5); ctx.lineTo(0.25, -0.5);
    ctx.lineTo(0.25, 1); ctx.lineTo(-0.25, 1); ctx.lineTo(-0.25, -0.5);
    ctx.lineTo(-0.5, -0.5); ctx.closePath();
  },
  // QGIS: (-1,-1),(0,0),(-1,1) 右向き「>」(線のみ)
  arrowhead(ctx) { ctx.moveTo(-1, -1); ctx.lineTo(0, 0); ctx.lineTo(-1, 1); },
  // QGIS: (0,0),(-1,1),(-1,-1) 右向き塗り三角
  filled_arrowhead(ctx) { ctx.moveTo(0, 0); ctx.lineTo(-1, 1); ctx.lineTo(-1, -1); ctx.closePath(); },
  // QGIS: rect(-1,-1)→(0,1) = 左半分
  half_square(ctx) { ctx.rect(-1, -1, 1, 2); },
  // QGIS: rect(-1,-1)→(0,0) = 左上1/4
  quarter_square(ctx) { ctx.rect(-1, -1, 1, 1); },
  // QGIS: (0.5,-0.5),(1,0.5),(-1,0.5),(-0.5,-0.5) 上狭下広
  trapezoid(ctx) { ctx.moveTo(0.5, -0.5); ctx.lineTo(1, 0.5); ctx.lineTo(-1, 0.5); ctx.lineTo(-0.5, -0.5); ctx.closePath(); },
  // QGIS: (0.5,0.5),(1,-0.5),(-0.5,-0.5),(-1,0.5)
  parallelogram_right(ctx) { ctx.moveTo(0.5, 0.5); ctx.lineTo(1, -0.5); ctx.lineTo(-0.5, -0.5); ctx.lineTo(-1, 0.5); ctx.closePath(); },
  // QGIS: (1,0.5),(0.5,-0.5),(-0.5,-0.5),(-1,0.5)
  parallelogram_left(ctx) { ctx.moveTo(1, 0.5); ctx.lineTo(0.5, -0.5); ctx.lineTo(-0.5, -0.5); ctx.lineTo(-1, 0.5); ctx.closePath(); },
  // QGIS: 上端のアーチ(線のみ) moveTo(1,0)+arcTo(0°,180°)
  half_arc(ctx) { ctx.moveTo(1, 0); ctx.arc(0, 0, 1, 0, Math.PI, true); },
  // QGIS: 上→左下 の120°アーチ(線のみ) arcTo(90°,120°)
  third_arc(ctx) { ctx.moveTo(0, -1); ctx.arc(0, 0, 1, -Math.PI / 2, -Math.PI / 2 - Math.PI * 2 / 3, true); },
  // QGIS: 上→左 の90°アーチ(線のみ) arcTo(90°,90°)
  quarter_arc(ctx) { ctx.moveTo(0, -1); ctx.arc(0, 0, 1, -Math.PI / 2, -Math.PI, true); },
  // Canvas 固有(QGIS 名なし・後方互換)
  rectangle(ctx) { ctx.rect(-1, -0.7, 2, 1.4); },
  rounded_rectangle(ctx) { ctx.roundRect(-1, -0.7, 2, 1.4, 0.25); },
  rounded_star(ctx) { starPath(ctx, 5, 0.5); },
  right_triangle(ctx) { ctx.moveTo(-1, 1); ctx.lineTo(1, 1); ctx.lineTo(1, -1); ctx.closePath(); },
  third_square(ctx) { ctx.rect(-0.85, 0.28, 1.7, 0.57); },
  play(ctx) { polygonPath(ctx, 3, 0); },
};

function polygonPath(ctx, sides, startAngle) {
  for (let i = 0; i < sides; i++) {
    const a = startAngle + (i / sides) * Math.PI * 2;
    const x = Math.cos(a), y = Math.sin(a);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function starPath(ctx, points, innerRatio) {
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? 1 : innerRatio;
    const a = -Math.PI / 2 + (i / (points * 2)) * Math.PI * 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

// 線のみの形状(QGIS でも fill しないパス形状)
const STROKE_ONLY_SHAPES = new Set(["cross", "cross2", "x", "diagonal_cross",
  "line", "arrowhead", "half_arc", "third_arc", "quarter_arc"]);

import { kascZipLogicalUrl, resolveKascUrl } from "./kasc.js";
import { localFileApiUrl } from "./backend.js";

// 画像の遅延ロード管理(コンパイル時に収集した URL を一括ロードする)
function resolveResourceUrl(path, baseUrl) {
  const s = String(path || "").trim();
  if (!s) return null;
  const directLocal = localFileApiUrl(s);
  if (directLocal) return directLocal;
  if (/^(https?:|data:|blob:)/i.test(s)) return s;
  // baseUrl が ZIP メンバ由来の blob: なら論理 kasczip:// 基点へ戻して
  // 相対解決し、結果は resolveKascUrl で blob: へ変換する
  const base = (typeof kascZipLogicalUrl === "function" && kascZipLogicalUrl(baseUrl)) || baseUrl;
  // Windows/Unix の絶対パスはブラウザから読めないためベース名で相対解決を試みる
  if (/^([a-z]:[\\/]|\\\\|\/)/i.test(s)) {
    const b = s.split(/[\\/]/).pop();
    try { return resolveKascUrl(new URL(b, base).href); } catch (e) { return null; }
  }
  try { return resolveKascUrl(new URL(s, base).href); } catch (e) { return s; }
}

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// QGIS の画像欠損プレースホルダ。実機は QgsImageCache::renderImage が
// mMissingSvg(<svg width='10' height='10'><text x='5' y='10' font-size='10'
// text-anchor='middle'>?</text></svg>)を要求サイズへ描画し、SVG/ラスタ系
// シンボル全てで同じ "?" を返す。Canvas でも画像が読めない画像系シンボル
// (SvgMarker/RasterMarker/AnimatedMarker/SVGFill/RasterFill/RasterLine)の
// フォールバックをこの "?" へ統一する(任意色の円・単色塗りは使わない)。
// __kascMissing フラグで「画像欠損の代替」を識別できるようにする。
let _missingImagePlaceholder = null;
function missingImagePlaceholder() {
  if (_missingImagePlaceholder) return _missingImagePlaceholder;
  try {
    const S = 64;
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.font = `${S}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("?", S / 2, S);
    cv.__kascMissing = true;
    _missingImagePlaceholder = cv;
    return cv;
  } catch (e) { return null; }
}

// SVG を param(fill)/param(outline) で再着色して data URL 化する
async function loadSvgRecolored(url, fillColor, strokeColor, fetchText, params = null) {
  try {
    const text = await fetchText(url);
    let svg = String(text);
    // parameters(Option Map): 埋込SVGの param(fill/outline/outline-width) 上書き。
    // color/outline_color より優先される(実機 QGIS4 の prop名は fill/outline/outline-width)
    if (params && typeof params === "object") {
      if (params.fill) fillColor = parseQgisColor(params.fill, fillColor);
      if (params.outline) strokeColor = parseQgisColor(params.outline, strokeColor);
      const ow = params["outline-width"] ?? params.outlineWidth;
      if (ow != null && ow !== "") {
        svg = svg.replace(/param\(outline-width[^)]*\)/gi, String(ow))
          .replace(/stroke-width="[^"]*"/gi, `stroke-width="${ow}"`);
      }
    }
    if (fillColor) {
      const c = rgbaToCss(fillColor);
      svg = svg.replace(/param\(fill[^)]*\)/gi, c).replace(/fill="(?!none)[^"]*"/gi, `fill="${c}"`);
    }
    if (strokeColor) {
      const c = rgbaToCss(strokeColor);
      svg = svg.replace(/param\(outline[^)]*\)/gi, c).replace(/stroke="(?!none)[^"]*"/gi, `stroke="${c}"`);
    }
    const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    return img;
  } catch (e) {
    return null;
  }
}

// 正規化 spec に地図上へ可視描画される要素が残っているか。
// compileQmlStyle の evaluate(null 判定)と、GeometryGenerator/LinearReferencing
// 等で作る合成 spec({markers:[]} 等)の両方に使う共通判定。fillParts の
// solid:null 単体は brush=none の透明塗りなので可視要素に数えない
export function qmlSpecHasVisual(spec) {
  if (!spec) return false;
  const hasVisibleFill = (spec.fillParts || []).some(pt =>
    pt && (pt.solid || pt.hatch || pt.linePattern || pt.pointPattern || pt.imagePattern || pt.gradient));
  return !!(spec.markers?.length || spec.line || spec.lines?.length || spec.outline
    || hasVisibleFill || spec.centroid?.length || spec.gg?.length);
}

export function rgbaToCss(rgba) {
  const [r, g, b, a] = rgba.map(v => Math.round(v * 255));
  return a >= 255 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${(rgba[3]).toFixed(3)})`;
}

// ---------------------------------------------------------------------------
// マーカー/ライン/塗りつぶしレイヤの正規化(DD 適用済みの「描ける形」)
// ---------------------------------------------------------------------------

// マーカーのオフセット("x,y" + offset_unit)とアンカー点をピクセルオフセットへ
// 正規化する。実機 QGIS4 の QgsMarkerSymbolLayer::markerOffset 準拠:
// +Y は QPainter と同じく下方向、アンカー補正を含む合成ベクトルを
// マーカー角度で回転する(_rotatedOffset)。widthPx/heightPx を分けるのは
// Raster/SVG/AnimatedMarker の矩形画像対応。
function markerOffsetPx(p, dd, props, widthPx, heightPx = widthPx, angleDeg = 0) {
  const raw = String(ddValue(dd, ["offset"], props, p.offset ?? "0,0"));
  const [ox0, oy0] = raw.split(",").map(Number);
  const unit = p.offset_unit || "MM";
  let ox = sizeToPx(ox0 || 0, unit);
  let oy = sizeToPx(oy0 || 0, unit);
  // QML の horizontal_anchor_point/vertical_anchor_point は enum 整数
  // (0=Left/Top, 1=Center, 2=Right/Bottom)。anchor_x/anchor_y 形式の
  // 0..1 小数も受け付ける。DD(hAnchor/vAnchor)は Left/Right/Top/Bottom
  // 文字列も来る。アンカー=端なら、その端が地物点へ来るようシンボルを
  // 半幅/半高だけずらす(Top/Left → +size/2)
  const toFrac = (v, words) => {
    if (typeof v === "string" && words) {
      const s = v.trim().toLowerCase();
      if (s in words) return words[s];
    }
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    return Number.isInteger(n) && n >= 0 && n <= 2 ? n / 2 : n;
  };
  const hdd = ddValue(dd, ["hAnchor", "horizontalAnchor"], props, null);
  const vdd = ddValue(dd, ["vAnchor", "verticalAnchor"], props, null);
  const ax = toFrac(hdd ?? p.horizontal_anchor_point ?? p.anchor_x, { left: 0, center: 0.5, right: 1 });
  const ay = toFrac(vdd ?? p.vertical_anchor_point ?? p.anchor_y, { top: 0, center: 0.5, bottom: 1, baseline: 1 });
  if (ax != null && ax !== 0.5) ox += (0.5 - ax) * (widthPx || 0);
  if (ay != null && ay !== 0.5) oy += (0.5 - ay) * (heightPx || 0);
  const angle = Number(angleDeg) || 0;
  if (angle) {
    const r = angle * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    [ox, oy] = [ox * c - oy * s, ox * s + oy * c];
  }
  return [ox || 0, oy || 0];
}

function resolveMarkerLayer(layer, props, images, warnings) {
  const p = layer?.props || {};
  const arr = resolveMarkerLayerBase(layer, props, images, warnings) || [];
  // scale_method=area の sqrt 変換は resolveMarkerLayerBase で size 解決時に
  // 済ませる(DD size 有効時のみ。アンカー補正も変換後サイズを使うため)
  // joinstyle/cap_style はマーカー輪郭のペン設定(描画側が ctx.lineJoin/lineCap へ)
  const strokeJoin = qgisJoin(p.joinstyle);
  const strokeCap = qgisCap(p.cap_style);
  const sizeMus = musOf(p, "size");
  for (const m of arr) {
    if (!m || typeof m !== "object") continue;
    if (m.stroke != null) { m.strokeJoin = strokeJoin; m.strokeCap = strokeCap; }
    attachMusProps(m, p);
  }
  // MapUnit/MetersInMapUnits のマーカーサイズはメートル値を保持する。
  // 対応エンジンがカメラ距離連動で拡縮し、非対応エンジンは sizePx 近似のまま
  const unit = p.size_unit || "MM";
  if (isMapUnitString(unit)) {
    let n = Number(ddValue(layer?.dd, ["size"], props, p.size ?? 2));
    const sm = String(p.scale_method ?? "diameter").toLowerCase();
    if (layer?.dd?.size && (sm === "1" || sm === "area") && Number.isFinite(n)) n = Math.sqrt(Math.max(n, 0));
    if (Number.isFinite(n) && n > 0) {
      if (sizeMus) {
        // size_map_unit_scale が有効: QGIS は mup クランプで縮尺範囲外の
        // 拡縮を止める。対応エンジンへ mus を渡し、非対応は現縮尺で px に畳む
        const px = mapUnitSizeToPxClamped(n, sizeMus);
        for (const m of arr) {
          if (!m || typeof m !== "object") continue;
          if (px != null) { m.sizePx = px; }
          else { m.sizeMeters = n; m.sizeMetersMus = sizeMus; }
        }
        warnOnce(warnings, "size_map_unit_scale(縮尺クランプ)は対応エンジンで距離連動・非対応では現縮尺固定の近似です");
      } else {
        warnOnce(warnings, "MapUnit/MetersInMapUnits のマーカーサイズは距離連動スケーリングです(非対応エンジンは px 近似)");
        for (const m of arr) if (m && typeof m === "object") m.sizeMeters = n;
      }
    }
  }
  return arr;
}

// Raster/SVG/AnimatedMarker の不透明度。静的 alpha は 0..1、
// DD(alpha) は QGIS の Opacity プロパティ仕様で 0..100(%)として評価される
function rasterMarkerAlpha(dd, props, p) {
  const base = Number(p.alpha ?? 1);
  const raw = ddValue(dd, ["alpha"], props, null);
  const v = raw != null ? Number(raw) / 100 : base;
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
}

// 画像マーカーの表示高さ。QGIS の fixedAspectRatio は height/width。
// 0 以下は画像固有比を保持する(preservedAspectRatio)
function rasterImageHeightPx(image, widthPx, fixedAspectRatio) {
  const far = Number(fixedAspectRatio ?? 0) || 0;
  if (far > 0) return widthPx * far;
  const iw = Number(image?.naturalWidth || image?.width || 0);
  const ih = Number(image?.naturalHeight || image?.height || 0);
  return iw > 0 && ih > 0 ? widthPx * ih / iw : null;
}

function resolveMarkerLayerBase(layer, props, images, warnings) {
  const p = layer.props;
  const dd = layer.dd;
  const sizeUnit = p.size_unit || "MM";
  // scale_method=area は「DD size が有効なときだけ」入力値を面積とみなし
  // sqrt を掛ける(QgsSimpleMarkerSymbolLayerBase::calculateSize /
  // QgsRasterMarkerSymbolLayer::calculateSize)。静的 size には効かない。
  // 2/sqrt(pi) 等の幾何補正は QGIS 側でも行われない
  const rawSize = ddValue(dd, ["size"], props, p.size ?? 2);
  const scaleMethod = String(p.scale_method ?? "diameter").toLowerCase();
  const numericSize = Number(rawSize);
  const scaledSize = (dd?.size && (scaleMethod === "1" || scaleMethod === "area") && Number.isFinite(numericSize))
    ? Math.sqrt(Math.max(numericSize, 0)) : rawSize;
  const sizePx = sizeToPx(scaledSize, sizeUnit);
  const angle = Number(ddValue(dd, ["angle"], props, p.angle ?? 0)) || 0;
  const alpha = 1;
  const offsetPx = markerOffsetPx(p, dd, props, sizePx, sizePx, angle);

  switch (layer.cls) {
    case "SimpleMarker": {
      const name = String(ddValue(dd, ["name"], props, p.name ?? "circle")).toLowerCase();
      const fill = parseQgisColor(ddValue(dd, ["fillColor", "color"], props, p.color), [0.2, 0.4, 0.9, 1]);
      const stroke = parseQgisColor(ddValue(dd, ["outlineColor", "outline_color", "color_border"], props, p.outline_color ?? p.color_border), null);
      const outlineStyle = String(p.outline_style || "solid");
      const strokeWidth = sizeToPx(ddValue(dd, ["outlineWidth", "outline_width"], props, p.outline_width ?? 0), p.outline_width_unit || "MM");
      return [{
        kind: "shape",
        shape: MARKER_SHAPES[name] ? name : "circle",
        sizePx, fill,
        stroke: outlineStyle === "no" ? null : stroke,
        strokeWidthPx: strokeWidth,
        rotationDeg: angle,
        offsetPx,
        alpha,
      }];
    }
    case "EllipseMarker": {
      // 幅・高さは symbol_width/symbol_height + 個別単位(実機名)。
      // symbol_name(実機名)は装飾形状名(ellipse 以外は未対応のため読み捨て)
      const w = sizeToPx(ddValue(dd, ["width", "symbol_width"], props, p.symbol_width ?? p.size ?? 2), p.symbol_width_unit || sizeUnit);
      const h = sizeToPx(ddValue(dd, ["height", "symbol_height"], props, p.symbol_height ?? p.size ?? 2), p.symbol_height_unit || sizeUnit);
      if (p.symbol_name && String(p.symbol_name).toLowerCase() !== "circle") {
        warnOnce(warnings, `EllipseMarker の symbol_name=${p.symbol_name} は ellipse 以外未対応です(楕円で近似)`);
      }
      const fill = parseQgisColor(ddValue(dd, ["fillColor", "color"], props, p.color), [0.2, 0.4, 0.9, 1]);
      const stroke = parseQgisColor(ddValue(dd, ["outlineColor", "outline_color"], props, p.outline_color), null);
      const strokeWidth = sizeToPx(ddValue(dd, ["outlineWidth", "outline_width"], props, p.outline_width ?? 0), p.outline_width_unit || "MM");
      return [{
        kind: "ellipse", widthPx: w, heightPx: h, fill,
        stroke: String(p.outline_style) === "no" ? null : stroke,
        strokeWidthPx: strokeWidth,
        rotationDeg: angle, offsetPx, alpha,
      }];
    }
    case "SvgMarker":
    case "RasterMarker": {
      const pathKey = String(p.name ?? p.imageFile ?? p.path ?? "");
      const image = images.get(pathKey) || null;
      // SVG/ラスタマーカーは幅・高さの DD(size とは別名)で拡縮される(#dd)
      // 単位は symbol_width_unit/symbol_height_unit(実機名)
      const wdd = ddValue(dd, ["width", "symbol_width"], props, null);
      const hdd = ddValue(dd, ["height", "symbol_height"], props, null);
      const wUnit = p.symbol_width_unit || p.size_unit || sizeUnit;
      const hUnit = p.symbol_height_unit || p.size_unit || sizeUnit;
      const imgSizePx = (wdd != null || hdd != null)
        ? Math.max(sizeToPx(wdd ?? hdd, wUnit) || 0, sizeToPx(hdd ?? wdd, hUnit) || 0, 1)
        : sizePx;
      // fixedAspectRatio(実機名)は QGIS 仕様で height/width。
      // 0 以下は画像固有比を保持する
      const imgAlpha = rasterMarkerAlpha(dd, props, p);
      // 画像欠損は QGIS の欠損プレースホルダ("?" グリフ)で代替する(色統一・課題14)
      const imgOrPh = image || missingImagePlaceholder();
      const imgHeightPx = imgOrPh ? rasterImageHeightPx(imgOrPh, imgSizePx, p.fixedAspectRatio) : null;
      const imgOffsetPx = markerOffsetPx(p, dd, props, imgSizePx, imgHeightPx || imgSizePx, angle);
      // outline_width/outline_width_unit(実機名): SVG param(outline-width) への
      // フォールバック上書き値として spec 保持(実際の注入は画像ロード時)
      const owPx = sizeToPx(ddValue(dd, ["outlineWidth", "outline_width"], props, p.outline_width ?? 0), p.outline_width_unit || "MM") || 0;
      if (imgOrPh?.__kascMissing) {
        warnOnce(warnings, `${layer.cls} の画像を読めませんでした: ${pathKey}("?" で代替)`);
      }
      if (!imgOrPh) {
        warnOnce(warnings, `${layer.cls} の画像を読めませんでした: ${pathKey}(円で代替)`);
        const fill = parseQgisColor(p.color, [0.2, 0.4, 0.9, 1]);
        return [{ kind: "shape", shape: "circle", sizePx: imgSizePx, fill, stroke: null, strokeWidthPx: 0, rotationDeg: angle, offsetPx, alpha: imgAlpha }];
      }
      return [{ kind: "image", image: imgOrPh, sizePx: imgSizePx, heightPx: imgHeightPx, aspectRatio: (imgHeightPx && imgSizePx) ? imgHeightPx / imgSizePx : null, outlineWidthPx: owPx, rotationDeg: angle, offsetPx: imgOffsetPx, alpha: imgAlpha }];
    }
    case "FontMarker":
    case "MdiFontMarker": {
      const chr = String(ddValue(dd, ["char", "chr"], props, p.chr ?? ""));
      const font = String(ddValue(dd, ["fontFamily"], props, p.font) || p.font || p.font_family || "sans-serif");
      // font_style(実機名): "Italic"/"Bold" 等の名付きスタイル
      const fs = String(ddValue(dd, ["fontStyle"], props, p.font_style ?? "")).toLowerCase();
      const fill = parseQgisColor(ddValue(dd, ["fillColor", "color"], props, p.color), [0.2, 0.2, 0.2, 1]);
      const stroke = parseQgisColor(ddValue(dd, ["outlineColor", "outline_color"], props, p.outline_color), null);
      const strokeWidth = sizeToPx(ddValue(dd, ["outlineWidth", "outline_width"], props, p.outline_width ?? 0), p.outline_width_unit || "MM");
      return [{
        kind: "text", text: chr, fontFamily: font, sizePx, fill,
        fontItalic: /italic|oblique/.test(fs), fontBold: /bold/.test(fs),
        stroke, strokeWidthPx: strokeWidth,
        rotationDeg: angle, offsetPx, alpha,
      }];
    }
    case "FilledMarker": {
      // 内部の fill サブシンボル色で形状を塗る
      const name = String(ddValue(dd, ["name"], props, p.name ?? "circle")).toLowerCase();
      let fill = parseQgisColor(p.color, [0.5, 0.5, 0.5, 1]);
      if (layer.subSymbol) {
        const sub = resolveSymbolLayers(layer.subSymbol, props, images, warnings);
        const solid = sub.fillParts?.find(pt => pt.kind === "solid");
        if (solid) fill = solid.color;
      }
      const stroke = parseQgisColor(ddValue(dd, ["outlineColor", "outline_color"], props, p.outline_color), null);
      const strokeWidth = sizeToPx(ddValue(dd, ["outlineWidth", "outline_width"], props, p.outline_width ?? 0), "MM");
      return [{
        kind: "shape", shape: MARKER_SHAPES[name] ? name : "circle", sizePx, fill,
        stroke, strokeWidthPx: strokeWidth, rotationDeg: angle, offsetPx, alpha,
      }];
    }
    case "AnimatedMarker": {
      // アニメーションマーカー(#108): 動画再生は未対応のため先頭フレームを静止表示。
      // 実プロパティ名は imageFile(実機検証済み)。frameRate/fixedAspectRatio も実名
      const pathKey = String(p.imageFile ?? p.name ?? p.file ?? "");
      const frameRate = Number(p.frameRate ?? 0) || 0;
      // 画像欠損は QGIS の欠損プレースホルダ("?" グリフ)で代替する(色統一・課題14)
      const image = pathKey ? (images.get(pathKey) || missingImagePlaceholder()) : null;
      const imgAlpha = rasterMarkerAlpha(dd, props, p);
      const imgHeightPx = image ? rasterImageHeightPx(image, sizePx, p.fixedAspectRatio) : null;
      const imgOffsetPx = markerOffsetPx(p, dd, props, sizePx, imgHeightPx || sizePx, angle);
      if (image?.__kascMissing) {
        warnOnce(warnings, `AnimatedMarker の画像を読めませんでした: ${pathKey}("?" で代替)`);
        return [{ kind: "image", image, sizePx, heightPx: imgHeightPx, aspectRatio: (imgHeightPx && sizePx) ? imgHeightPx / sizePx : null, frameRate, rotationDeg: angle, offsetPx: imgOffsetPx, alpha: imgAlpha }];
      }
      if (image) {
        warnOnce(warnings, "AnimatedMarker は先頭フレームのみ静止表示です(アニメーション未対応)");
        return [{ kind: "image", image, sizePx, heightPx: imgHeightPx, aspectRatio: (imgHeightPx && sizePx) ? imgHeightPx / sizePx : null, frameRate, rotationDeg: angle, offsetPx: imgOffsetPx, alpha: imgAlpha }];
      }
      warnOnce(warnings, `AnimatedMarker の画像を読めませんでした: ${pathKey || "?"}(円で代替)`);
      const fill = parseQgisColor(p.color, [0.2, 0.4, 0.9, 1]);
      return [{ kind: "shape", shape: "circle", sizePx, fill, stroke: null, strokeWidthPx: 0, rotationDeg: angle, offsetPx, alpha: imgAlpha }];
    }
    case "GeometryGenerator": {
      // 一般形(#64): 式を spec へ持ち出し、描画側が地物ジオメトリへ評価する。
      // サブシンボルは通常のマーカー解決を再利用
      const expr = String(p.geometryModifier ?? p.geometry_modifier ?? "") || "$geometry";
      if (layer.subSymbol) {
        const sub = resolveSymbolLayers(layer.subSymbol, props, images, warnings);
        if (sub.markers?.length) {
          warnOnce(warnings, `GeometryGenerator は近似評価です(buffer/translate/centroid/exterior_ring/boundary/convex_hull/envelope/reverse 等の常用関数のみ)`);
          return [{ gg: { expr, units: p.units, markers: sub.markers } }];
        }
      }
      warnOnce(warnings, "GeometryGenerator マーカーは未対応です(スキップ)");
      return [];
    }
    case "VectorField": {
      // ベクトル場(QGIS4・実機検証済み)。実プロパティ名:
      //   x_attribute/y_attribute=成分フィールド名
      //   vector_field_type=0 Cartesian(x,y) / 1 Polar(x=向き,y=大きさ) / 2 HeightOnly
      //   angle_orientation=0 北基準時計回り / 1 東基準反時計回り(数学角)
      //   angle_units=0 度 / 1 ラジアン。scale=大きさ乗数、distance_unit=成分単位
      //   size/size_unit=矢印長のフォールバック(属性欠損・凡例用)
      // サブシンボルは line シンボル(矢印の線色・太さ)。描画は矢印画像の
      // 地物別回転/拡縮で近似する(真の線形描画ではない)
      const xAttr = String(p.x_attribute ?? "");
      const yAttr = String(p.y_attribute ?? "");
      const ftype = Number(p.vector_field_type ?? 0);
      const scale = Number(p.scale ?? 1) || 1;
      const xv = xAttr ? Number(props?.[xAttr]) : NaN;
      const yv = yAttr ? Number(props?.[yAttr]) : NaN;
      let rotDeg = 0, mag = NaN;
      if (ftype === 1) {
        // Polar: x=向き y=大きさ
        if (Number.isFinite(xv) && Number.isFinite(yv)) {
          let a = xv;
          if (Number(p.angle_units ?? 0) === 1) a = a * 180 / Math.PI;
          rotDeg = Number(p.angle_orientation ?? 0) === 1 ? 90 - a : a;
          mag = yv;
        }
      } else if (ftype === 2) {
        // HeightOnly: 大きさ=y 属性(向きは固定上向き)
        if (Number.isFinite(yv)) mag = yv;
      } else {
        // Cartesian: ベクトル角=atan2(x,y)。北=0 で時計回り
        if (Number.isFinite(xv) && Number.isFinite(yv)) {
          rotDeg = Math.atan2(xv, yv) * 180 / Math.PI;
          mag = Math.hypot(xv, yv);
        }
      }
      if (!Number.isFinite(mag)) {
        // 属性未設定 or 凡例/初期解決(props={}で地物属性未適用)は固定矢印
        if ((!xAttr && !yAttr) || !props || Object.keys(props).length === 0) mag = Number(p.size ?? 2) || 2;
        else {
          warnOnce(warnings, `VectorField の属性(${xAttr || "?"},${yAttr || "?"})が地物に無いか数値ではありません(スキップ)`);
          return [];
        }
      }
      const lenPx = mag * scale;
      if (!(lenPx > 0)) return [];
      const arrowPx = Math.max(sizeToPx(lenPx, p.distance_unit || "MM"), 1);
      let color = parseQgisColor(p.color ?? p.line_color, [0, 0, 0, 1]);
      let strokeWidthPx = Math.max(sizeToPx(0.26, "MM"), 0.8);
      if (layer.subSymbol) {
        for (const l of layer.subSymbol.layers || []) {
          if (!l.enabled) continue;
          const r = resolveLineLayer(l, props, warnings, images);
          if (r?.color) { color = r.color; strokeWidthPx = r.widthPx || strokeWidthPx; break; }
        }
      }
      warnOnce(warnings, "VectorField は矢印画像の回転/拡縮で近似します(線形描画ではありません)");
      return [{
        kind: "arrow", sizePx: arrowPx,
        // 向きは canvas へ焼き込む(rotationDeg=0 として billboard/Icon 側の
        // 再回転を抑止。地物別の向きは spec 評価値として保持)
        rotationDeg: 0,
        bakeRotationDeg: Number.isFinite(rotDeg) ? rotDeg : 0,
        color, strokeWidthPx, offsetPx, alpha,
      }];
    }
    case "MaskMarker": {
      // マスク形状マーカー(QGIS4): QgsMaskMarkerSymbolLayer::renderPoint は
      // 通常ペインタではなく maskPainter()(ラベルマスク画像)へ描くため、
      // 地図上は可視描画されない(GUI プレビュー/凡例のみ可視)。
      // また mask_symbollayers 空なら enabled()=false で層自体が無効。
      // Canvas はラベルマスク系を持たないため地図描画を抑制し、
      // 凡例(QGIS isGuiPreview 相当)では描くため maskOnly フラグを付ける
      const maskTargets = String(p.mask_symbollayers ?? "");
      warnOnce(warnings, maskTargets
        ? `MaskMarker(対象: ${maskTargets.slice(0, 60)})はラベルマスク専用のため地図へは描画しません(QGIS準拠)`
        : "MaskMarker はラベルマスク専用のため地図へは描画しません(QGIS準拠)");
      if (!layer.subSymbol) return [];
      return layer.subSymbol.layers.flatMap(l =>
        l.enabled ? resolveMarkerLayer(l, props, images, warnings).map(m => ({ ...m, maskOnly: true })) : []);
    }
    default:
      warnOnce(warnings, `マーカーシンボル ${layer.cls} は未対応です(円で代替)`);
      return [{
        kind: "shape", shape: "circle", sizePx,
        fill: parseQgisColor(p.color, [0.2, 0.4, 0.9, 1]),
        stroke: null, strokeWidthPx: 0, rotationDeg: angle, offsetPx, alpha,
      }];
  }
}

// LinearReferencing の text_format / numeric_format は Option 値内の
// エスケープ済み XML 文字列(<text-style>/<numericFormat>)。実機 QGIS4 で確認
function parseEmbeddedXml(xmlStr) {
  const s = String(xmlStr || "").trim();
  if (!s.startsWith("<")) return null;
  try {
    const d = new DOMParser().parseFromString(s, "application/xml");
    if (d.querySelector("parsererror")) return null;
    return d.documentElement || null;
  } catch (_) { return null; }
}

// 里程標ラベルのフォント情報(text_format → <text-style>)。ラベル配置一式は
// 不要なためフォント・色・バッファのみ抜く
function parseLinRefTextFormat(xmlStr) {
  const el = parseEmbeddedXml(xmlStr);
  if (!el) return null;
  const a = n => el.getAttribute(n);
  const sizePx = Math.max(sizeToPx(Number(a("fontSize")) || 10, a("fontSizeUnit") || "Point"), 6);
  const bufEl = el.querySelector?.("text-buffer") || null;
  const halo = qgisBool(bufEl?.getAttribute("bufferDraw"))
    ? { color: withAlpha(parseQgisColor(bufEl.getAttribute("bufferColor"), [1, 1, 1, 1]),
        Number(bufEl.getAttribute("bufferOpacity") ?? 1)),
        widthPx: Math.max(sizeToPx(bufEl.getAttribute("bufferSize") ?? 1,
          bufEl.getAttribute("bufferSizeUnits") || bufEl.getAttribute("bufferSizeUnit") || "MM"), 1) }
    : null;
  const namedStyle = String(a("namedStyle") || "").toLowerCase();
  const bold = qgisBool(a("fontBold")) || qgisBool(a("forcedBold"))
    || qgisFontWeightBold(a("fontWeight")) || namedStyle.includes("bold") || namedStyle.includes("太");
  const italic = qgisBool(a("fontItalic")) || qgisBool(a("forcedItalic"))
    || namedStyle.includes("italic") || namedStyle.includes("oblique");
  const family = a("fontFamily") || "sans-serif";
  return {
    fill: withAlpha(parseQgisColor(a("textColor"), [0, 0, 0, 1]), Number(a("textOpacity") ?? 1)),
    sizePx, halo, family, bold, italic,
    fontCss: `${italic ? "italic " : ""}${bold ? "bold " : ""}${Math.round(sizePx)}px ${family}`,
  };
}

// 里程標の数値書式(numeric_format → <numericFormat id="basic"><Option>…)。
// rounding_type=0 小数桁 / 1 有効桁(近似で同桁丸め)。basic 以外(currency 等)も
// 近似として basic に畳む
function parseLinRefNumericFormat(xmlStr) {
  const el = parseEmbeddedXml(xmlStr);
  if (!el) return null;
  const m = optionMap(el) || {};
  return {
    id: String(el.getAttribute("id") || "basic"),
    decimals: Number.isFinite(Number(m.decimals)) ? Number(m.decimals) : 0,
    plus: qgisBool(m.show_plus),
    thousands: String(m.show_thousand_separator ?? "true").toLowerCase() !== "false"
      && String(m.show_thousand_separator) !== "0",
    trailingZeros: qgisBool(m.show_trailing_zeros),
  };
}

// 里程標ラベル文字列。distM: 線先端からの累積距離(メートル)
export function linRefFormatText(distM, num) {
  const n = num || {};
  const dec = Number.isFinite(n.decimals) ? n.decimals : 0;
  let s;
  if (n.trailingZeros) s = Number(distM).toFixed(Math.max(dec, 0));
  else {
    s = dec > 0 ? Number(distM).toFixed(dec).replace(/\.?0+$/, "") : String(Math.round(distM));
  }
  if (n.thousands) {
    const neg = s.startsWith("-");
    const body = neg ? s.slice(1) : s;
    const [i, f] = body.split(".");
    s = (neg ? "-" : "") + i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (f ? "." + f : "");
  }
  if (n.plus && distM > 0) s = "+" + s;
  return s;
}

function resolveLineLayer(layer, props, warnings, images = null) {
  const p = layer.props || {};
  const r = resolveLineLayerBase(layer, props, warnings, images);
  if (r && typeof r === "object" && !r.gg) {
    // join/cap/offset/ring_filter は QGIS 全ラインシンボルレイヤ共通プロパティ。
    // 各クラスの個別指定を優先し、未設定ならここで埋める
    r.join ??= qgisJoin(p.joinstyle);
    r.cap ??= qgisCap(p.capstyle);
    r.offsetPx ??= sizeToPx(ddValue(layer.dd, ["offset"], props, p.offset ?? 0), p.offset_unit || "MM") || 0;
    // ring_filter(実機名): 0=全リング 1=外周のみ 2=内周のみ。対応エンジン限定のため spec 保持
    const rf = ringFilterOf(p);
    if (rf) r.ringFilter = rf;
    attachMusProps(r, p);
  }
  return r;
}

// decor {kind:"interpolated"} の f∈[0,1] における色を返す。
// ramp.items(明示 value/color ペア) → ramp.stops(offset/color) → c1→c2 線形補間
// の優先順位で求める(QgsInterpolatedLineRenderer::colorForValue 相当の近似)
export function interpolatedColorAt(decor, f) {
  const lerp = (a, b, t) => a.map((v, i) => v + ((b?.[i] ?? v) - v) * t);
  const ramp = decor?.ramp;
  const items = Array.isArray(ramp?.items) && ramp.items.length ? ramp.items : null;
  if (items) {
    const lo = Number.isFinite(ramp.min) ? ramp.min : items[0].value;
    const hi = Number.isFinite(ramp.max) ? ramp.max : items[items.length - 1].value;
    const v = lo + Math.min(Math.max(f, 0), 1) * ((hi - lo) || 1);
    const sorted = [...items].sort((a, b) => a.value - b.value);
    let a = sorted[0], b = sorted[sorted.length - 1];
    for (let i = 0; i < sorted.length - 1; i++) {
      if (v >= sorted[i].value && v <= sorted[i + 1].value) { a = sorted[i]; b = sorted[i + 1]; break; }
    }
    if (v <= a.value) return a.color;
    if (v >= b.value) return b.color;
    return lerp(a.color, b.color, (v - a.value) / ((b.value - a.value) || 1));
  }
  const stops = Array.isArray(ramp?.stops) && ramp.stops.length ? ramp.stops : null;
  if (stops) {
    const pts = [{ off: 0, c: decor.c1 }, ...stops.map(s => ({ off: Number(s.off), c: s.c })),
      { off: 1, c: decor.c2 }]
      .map(s => ({ off: s.off, color: s.color || parseQgisColor(s.c, null) }))
      .filter(s => s.color)
      .sort((a, b) => a.off - b.off);
    if (pts.length >= 2) {
      const t = Math.min(Math.max(f, 0), 1);
      if (t <= pts[0].off) return pts[0].color;
      if (t >= pts[pts.length - 1].off) return pts[pts.length - 1].color;
      for (let i = 0; i < pts.length - 1; i++) {
        if (t >= pts[i].off && t <= pts[i + 1].off) {
          return lerp(pts[i].color, pts[i + 1].color,
            (t - pts[i].off) / ((pts[i + 1].off - pts[i].off) || 1));
        }
      }
    }
  }
  return lerp(decor?.c1 || [0, 0, 0, 1], decor?.c2 || decor?.c1 || [0, 0, 0, 1],
    Math.min(Math.max(f, 0), 1));
}

function resolveLineLayerBase(layer, props, warnings, images = null) {
  const p = layer.props;
  const dd = layer.dd;
  const widthUnit = p.line_width_unit || "MM";
  switch (layer.cls) {
    case "SimpleLine": {
      // 実 QML の DD 名: 線色=outlineColor, 線幅=outlineWidth, 線種=outlineStyle,
      // トリム=trimStart/trimEnd(実機 QGIS4 検証済み。qml-spec スキル参照)
      // C++: color=line_color→outline_color→color / width=line_width→outline_width→width
      const color = parseQgisColor(ddValue(dd, ["outlineColor", "lineColor", "line_color", "color"], props,
        p.line_color ?? p.outline_color ?? p.color), [0, 0, 0, 1]);
      const widthUnit2 = p.line_width_unit || p.outline_width_unit || p.width_unit || widthUnit;
      const widthRaw = ddValue(dd, ["outlineWidth", "width", "lineWidth", "line_width", "outline_width"], props,
        p.line_width ?? p.outline_width ?? p.width ?? 0.26);
      const widthPx = sizeToPx(widthRaw, widthUnit2);
      const ddDash = ddValue(dd, ["customDash"], props, null);
      const custom = (ddDash != null && ddDash !== "") ? String(ddDash)
        : (p.use_custom_dash === "1" || p.use_custom_dash === "true" ? p.customdash : null);
      // C++: line_style→outline_style→penstyle の順で評価
      const dash = dashPattern(ddValue(dd, ["outlineStyle", "lineStyle", "line_style"], props,
        p.line_style ?? p.outline_style ?? p.penstyle), custom, widthPx, p.customdash_unit);
      const offsetRaw = ddValue(dd, ["offset"], props, p.offset ?? 0);
      if (dash === "none") return null;
      // 線端トリム・破線開始オフセット。trim はジオメトリ近似で再現するため
      // px 値を spec に保持する(対応しないエンジンは無視)
      const trimStartPx = sizeToPx(ddValue(dd, ["trimStart", "trimDistanceStart", "trim_distance_start"], props,
        p.trim_distance_start ?? 0), p.trim_distance_start_unit || "MM") || 0;
      const trimEndPx = sizeToPx(ddValue(dd, ["trimEnd", "trimDistanceEnd", "trim_distance_end"], props,
        p.trim_distance_end ?? 0), p.trim_distance_end_unit || "MM") || 0;
      const dashOffsetPx = sizeToPx(ddValue(dd, ["dashPatternOffset", "dash_pattern_offset"], props,
        p.dash_pattern_offset ?? 0), p.dash_pattern_offset_unit || "MM") || 0;
      if (trimStartPx || trimEndPx) {
        warnOnce(warnings, "trim_distance はジオメトリ切断で近似再現します(基準縮尺1:1万換算)");
      }
      // MapUnit/MetersInMapUnits の線幅はメートル値と mus を保持する。
      // 対応エンジン(OL/Leaflet/MapLibre/Navara/Cesium)が描画縮尺で
      // m→px 変換し、mus があれば QgsMapUnitScale 準拠でクランプする。
      // 非対応エンジンは widthPx 近似のまま
      const widthMeters = mapUnitMeters(widthRaw, widthUnit2);
      const widthMus = widthMeters
        ? (musOf(p, "line_width") || musOf(p, "outline_width") || musOf(p, "width"))
        : null;
      return {
        color, widthPx: Math.max(ceilWidthPx(widthPx), 1), dash,
        // 結合部・端部・オフセット(2D エンジンで反映)
        join: qgisJoin(p.joinstyle),
        cap: qgisCap(p.capstyle),
        offsetPx: sizeToPx(offsetRaw, p.offset_unit || "MM") || 0,
        trimStartPx, trimEndPx, dashOffsetPx,
        ...(widthMeters ? { widthMeters, widthMus } : {}),
        ...(mapUnitMeters(offsetRaw, p.offset_unit || "MM")
          ? { offsetMeters: mapUnitMeters(offsetRaw, p.offset_unit || "MM"),
              offsetMus: musOf(p, "offset") } : {}),
        // align_dash_pattern=線の先端基準で破線位置を揃える /
        // tweak_dash_pattern_on_corners=角で破線を見栄え調整 /
        // draw_inside_polygon=ポリゴン内側のみ描画(クリップ近似・未対応エンジンは無視)
        alignDash: String(p.align_dash_pattern ?? "0") === "1" || String(p.align_dash_pattern).toLowerCase() === "true",
        tweakDash: String(p.tweak_dash_pattern_on_corners ?? "0") === "1" || String(p.tweak_dash_pattern_on_corners).toLowerCase() === "true",
        drawInside: String(p.draw_inside_polygon ?? "0") === "1" || String(p.draw_inside_polygon).toLowerCase() === "true",
      };
    }
    case "InterpolatedLine": {
      // QGIS の補間ライン: 始点→終点で幅・色を線形補間する。decor.interpolated を
      // 持ち、対応エンジン(Cesium)では線分細分化で再現する(#108)。
      // 実プロパティ名(実機検証済み): coloring_method/single_color/color_ramp_shader/
      // line_width/width_varying_is_variable_width/width_varying_minimum_width/
      // width_varying_maximum_width。DD は lineStartColorValue/lineEndColorValue/
      // lineStartWidthValue/lineEndWidthValue
      // C++: color_ramp_shader はネスト Map。color_ramp_source(ランプ本体) +
      // shader_type/classification_mode/items_list/min/max/clip/label_precision
      const ramp = p.color_ramp_shader && typeof p.color_ramp_shader === "object" ? p.color_ramp_shader : null;
      let rampSpec = null, rampC1 = null, rampC2 = null;
      if (ramp) {
        const src = ramp.color_ramp_source && typeof ramp.color_ramp_source === "object" ? ramp.color_ramp_source : ramp;
        rampC1 = src.color1 ?? src["stop_0"] ?? ramp["stop_0"] ?? ramp.color1;
        rampC2 = src.color2 ?? src["stop_100"] ?? ramp["stop_100"] ?? ramp.color2;
        // items_list(明示的な value/color/label ペア)がある場合はそちらが優先
        const items = Array.isArray(ramp.color_ramp_shader_items_list) ? ramp.color_ramp_shader_items_list
          .filter(it => it && typeof it === "object" && it.color != null && it.value != null)
          .map(it => ({ value: Number(it.value), color: parseQgisColor(it.color, [0, 0, 0, 1]), label: it.label || "" }))
          .filter(it => Number.isFinite(it.value)) : null;
        rampSpec = {
          type: Number(ramp.color_ramp_shader_type ?? 0) || 0,
          classificationMode: Number(ramp.color_ramp_shader_classification_mode ?? 0) || 0,
          min: Number(ramp.color_ramp_shader_minimum_value),
          max: Number(ramp.color_ramp_shader_maximum_value),
          clip: String(ramp.color_ramp_shader_value_out_of_range ?? "0") === "1",
          labelPrecision: Number(ramp.color_ramp_shader_label_precision ?? 6) || 6,
          items: items && items.length ? items : null,
          stops: src.stops ? String(src.stops).split(";").reduce((a, s, i, arr) => {
            if (i % 2) a.push({ off: Number(arr[i - 1]), c: s }); return a; }, []) : null,
        };
        if (rampSpec.items?.length) { rampC1 = null; rampC2 = null; }
      }
      const isRamp = /colorramp|ramp/i.test(String(p.coloring_method ?? "")) || ramp != null;
      // *_expression キーは地物単位の DD 式。evaluateExpression で評価して
      // start/end の値へ畳む(式が無効/属性欠如ならプロパティ値へフォールバック)
      const evExpr = (expr, fb) => {
        if (!expr) return fb;
        try {
          const v = evalQgisExpression(String(expr), props || {});
          return (v != null && v !== "") ? v : fb;
        } catch { return fb; }
      };
      const colorStart = parseQgisColor(evExpr(p.start_color_expression,
        ddValue(dd, ["lineStartColorValue", "startColor", "start_color", "color_start"], props,
        (isRamp ? rampC1 : p.single_color) ?? rampC1 ?? p.single_color ?? p.line_color ?? p.color)), [0, 0, 0, 1]);
      const colorEnd = parseQgisColor(evExpr(p.end_color_expression,
        ddValue(dd, ["lineEndColorValue", "endColor", "end_color", "color_end"], props,
        (isRamp ? rampC2 : null) ?? rampC2 ?? p.single_color ?? p.line_color ?? p.color)), colorStart);
      // 可変幅: width_varying_is_variable_width=1 のとき minimum/maximum_width、
      // それ以外は両端 line_width
      const variable = String(p.width_varying_is_variable_width ?? "0") === "1"
        || String(p.width_varying_is_variable_width).toLowerCase() === "true";
      const w1v = variable ? (p.width_varying_minimum_width ?? p.line_width ?? 0.26) : (p.line_width ?? 0.26);
      const w2v = variable ? (p.width_varying_maximum_width ?? w1v) : w1v;
      const widthStartPx = Math.max(sizeToPx(Number(evExpr(p.start_width_expression,
        ddValue(dd, ["lineStartWidthValue", "widthStart", "width_start"], props, w1v))) || w1v, widthUnit) || 0, 0.5);
      const widthEndPx = Math.max(sizeToPx(Number(evExpr(p.end_width_expression,
        ddValue(dd, ["lineEndWidthValue", "widthEnd", "width_end"], props, w2v))) || w2v, widthUnit) || 0, 0.5);
      // 幅の可変値域(実機名): width_varying_minimum_value/maximum_value は
      // 補間パラメータ t→値域の写像範囲。use_absolute_value=値そのものを幅とする
      // 解釈、ignore_out_of_range=値域外をクランプせず除外する指定。
      // エンジンが線形近似で使うため spec へ保持する
      const varying = variable ? {
        minValue: Number(p.width_varying_minimum_value ?? 0) || 0,
        maxValue: Number(p.width_varying_maximum_value ?? 1) || 1,
        absolute: String(p.width_varying_use_absolute_value ?? "0") === "1"
          || String(p.width_varying_use_absolute_value).toLowerCase() === "true",
        ignoreOutOfRange: String(p.width_varying_ignore_out_of_range ?? "0") === "1"
          || String(p.width_varying_ignore_out_of_range).toLowerCase() === "true",
      } : null;
      warnOnce(warnings, "InterpolatedLine は始点→終点の線形補間で近似です(未対応エンジンは単色)");
      // decor {kind:"interpolated"} は対応エンジン(Cesium)が弧長分割で
      // 幅・色補間を再現する契約。非対応エンジンは color/widthPx の単色線
      return {
        color: colorStart, widthPx: Math.max(ceilWidthPx(Math.max(widthStartPx, widthEndPx)), 1), dash: null,
        decor: { kind: "interpolated", c1: colorStart, c2: colorEnd, w1: widthStartPx, w2: widthEndPx, varying,
          ramp: rampSpec },
      };
    }
    case "FilledLine": {
      // 塗りつぶしライン(QGIS4・実機検証済み)。line_width 幅のコリドーを
      // fill サブシンボルで塗る。全エンジンで「太線」として成立するよう
      // 塗り色→color・line_width→widthPx へ畳み、Cesium は
      // decor.filledline で CorridorGraphics によるネイティブ塗りへ振り分ける
      const widthPx = Math.max(ceilWidthPx(sizeToPx(ddValue(dd, ["outlineWidth", "width", "lineWidth", "line_width", "outline_width"], props,
        p.line_width ?? 1), widthUnit)), 1);
      let fillParts = null, flOutline = null;
      if (layer.subSymbol) {
        const sub = resolveSymbolLayers(layer.subSymbol, props, images, warnings);
        fillParts = sub.fillParts;
        flOutline = sub.outline;
      }
      // 線描画エンジン用の代表色: 塗り部品から優先度順に拾う
      const solid = fillParts?.find(pt => pt.solid)?.solid
        ?? fillParts?.find(pt => pt.hatch)?.color
        ?? fillParts?.find(pt => pt.linePattern)?.color
        ?? fillParts?.find(pt => pt.pointPattern)?.markers?.[0]?.fill
        ?? fillParts?.find(pt => pt.gradient)?.color1
        ?? parseQgisColor(p.color, [0.5, 0.5, 0.5, 1]);
      if (fillParts?.some(pt => !pt.solid)) {
        warnOnce(warnings, "FilledLine のパターン塗りはベース色で近似します");
      }
      const flJoin = { bevel: "bevel", miter: "miter", miter2: "miter", round: "round" }[String(p.joinstyle || "bevel").toLowerCase()] || "bevel";
      const flCap = { square: "square", flat: "butt", round: "round" }[String(p.capstyle || "square").toLowerCase()] || "butt";
      return {
        color: solid, widthPx, dash: null,
        join: flJoin,
        cap: flCap,
        offsetPx: sizeToPx(ddValue(dd, ["offset"], props, p.offset ?? 0), p.offset_unit || "MM") || 0,
        // ネイティブ塗り用の情報(Cesium Corridor)
        decor: { kind: "filledline", widthPx, fillParts, outline: flOutline, join: flJoin, cap: flCap },
      };
    }
    case "LinearReferencing": {
      // 里程標(QGIS4・実機検証済み)。線上に一定間隔で距離ラベル/マーカーを配置。
      // 実プロパティ名: interval(地図単位=ソースCRS単位。4326 では度)/
      // placement(IntervalCartesian2D等の enum 文字列)/source(CartesianDistance2D)/
      // rotate/show_marker/skip_multiples/label_offset("x,y")/
      // average_angle_length/text_format(エスケープ<text-style>XML)/
      // numeric_format(<numericFormat>XML)
      const interval = Math.max(Number(ddValue(dd, ["interval"], props, p.interval ?? 1000)) || 1000, 1e-9);
      const loUnit = p.label_offset_unit || "MM";
      const [lox, loy] = String(p.label_offset ?? "0,0").split(",").map(Number);
      // QGIS の y+ は上方向 → canvas の y+ (下) と符号反転
      const labelOffsetPx = [sizeToPx(lox || 0, loUnit), -sizeToPx(loy || 0, loUnit)];
      const placement = String(p.placement ?? "IntervalCartesian2D").toLowerCase();
      const source = String(p.source ?? "CartesianDistance2D");
      if (!/cartesiandistance2d/i.test(source)) {
        warnOnce(warnings, `LinearReferencing の source=${source} は平面距離で近似します`);
      }
      if (!/interval/i.test(placement)) {
        warnOnce(warnings, `LinearReferencing の placement=${p.placement} は interval 配置で近似します`);
      }
      const markers = layer.subSymbol
        ? layer.subSymbol.layers.flatMap(l => l.enabled ? resolveMarkerLayer(l, props, images, warnings) : [])
        : [];
      warnOnce(warnings, "LinearReferencing(里程標)は線上等間隔配置の近似です(地図単位=ソースCRS単位で計測)");
      return {
        // 本体は基線(ラベルのみでも地物は残す)。QGIS では線自体は描かないため
        // 描画側で decor.linref を検出して折れ線を隠す
        color: parseQgisColor(p.line_color ?? p.color, [0, 0, 0, 1]), widthPx: 1, dash: null,
        decor: {
          kind: "linref", interval, placement,
          rotate: String(p.rotate ?? "1") !== "0" && String(p.rotate).toLowerCase() !== "false",
          showMarker: String(p.show_marker ?? "0") === "1" || String(p.show_marker).toLowerCase() === "true",
          skipMultiples: Math.max(Number(p.skip_multiples) || 0, 0),
          avgAnglePx: sizeToPx(p.average_angle_length ?? 4, p.average_angle_unit || "MM") || 0,
          labelOffsetPx,
          startMeasure: Number(p.start_measure) || 0,
          text: parseLinRefTextFormat(p.text_format),
          num: parseLinRefNumericFormat(p.numeric_format),
          markers,
        },
      };
    }
    case "MarkerLine":
    // QGIS のハッシュ線(崖線・鉄道等の刻み)は "HashLine"、"HashedLine" は手書き・改名済みファイル用
    case "HashLine":
    case "HashedLine":
    case "Lineburst":
    case "ArrowLine":
    case "RasterLine":
    case "FadedLine": {
      // 装飾系ラインは単色ラインに近似する。色はサブシンボルや固有プロパティから拾う
      let color = parseQgisColor(p.line_color ?? p.color ?? p.start_color ?? p.single_color, null);
      if (!color && layer.subSymbol) {
        const sub = resolveMarkerLayerForLine(layer.subSymbol, props);
        color = sub;
      }
      let widthPx = sizeToPx(ddValue(dd, ["outlineWidth", "width", "lineWidth", "line_width", "outline_width"], props,
        p.line_width ?? p.width ?? 0), widthUnit);
      if (!widthPx && layer.subSymbol) {
        // HashLine 等は刻みストロークがサブシンボル(SimpleLine)側にある
        for (const l of layer.subSymbol.layers || []) {
          const w = sizeToPx(ddValue(l.dd, ["outlineWidth", "width", "lineWidth", "line_width", "outline_width"], props,
            l.props?.line_width ?? 0), l.props?.line_width_unit || "MM");
          if (w > 0) { widthPx = w; break; }
        }
      }
      // 装飾内容を保持し、対応エンジンで形状描画する(#54)
      const decor = buildLineDecor(layer, p, props, images, color, widthUnit, warnings);
      warnOnce(warnings, `ラインシンボル ${layer.cls} は一部エンジンで単色近似です`);
      // templated line の trim はネイティブ繰り返し配置へジオメトリ切断で
      // 反映するエンジン(MapLibre 等)用に、従来 SimpleLine と同じ px 近似値も保持する
      const trimStartPx = decor ? sizeToPx(decor.trimStartNum || 0, decor.trimStartUnit || "MM") || 0 : 0;
      const trimEndPx = decor ? sizeToPx(decor.trimEndNum || 0, decor.trimEndUnit || "MM") || 0 : 0;
      return { color: color || [0, 0, 0, 1], widthPx: Math.max(ceilWidthPx(widthPx || sizeToPx(0.26, "MM")), 1), dash: null, decor,
        ...(trimStartPx || trimEndPx ? { trimStartPx, trimEndPx } : {}) };
    }
    case "GeometryGenerator": {
      const expr = String(p.geometryModifier ?? p.geometry_modifier ?? "") || "$geometry";
      if (layer.subSymbol) {
        const sub = resolveSymbolLayers(layer.subSymbol, props, images, warnings);
        const line = sub.line;
        if (line) {
          warnOnce(warnings, `GeometryGenerator は近似評価です(buffer/translate/centroid/exterior_ring/boundary/convex_hull/envelope/reverse 等の常用関数のみ)`);
          return { gg: { expr, units: p.units, line } };
        }
      }
      warnOnce(warnings, "GeometryGenerator ラインは未対応です(スキップ)");
      return null;
    }
    default:
      warnOnce(warnings, `ラインシンボル ${layer.cls} は未対応です`);
      return { color: parseQgisColor(p.line_color ?? p.color, [0, 0, 0, 1]), widthPx: 1, dash: null };
  }
}

function resolveMarkerLayerForLine(symbol, props) {
  for (const l of symbol?.layers || []) {
    const c = parseQgisColor(l.props?.color ?? l.props?.line_color, null);
    if (c) return c;
  }
  return null;
}

// MarkerLine/HashLine/ArrowLine 等の装飾内容を正規化して返す。
// 幾何学的に描けるエンジン(OpenLayers 等)で形状再現し、それ以外は単色近似
function buildLineDecor(layer, p, props, images, color, widthUnit, warnings) {
  const cls = layer.cls;
  const dd = layer.dd;
  // DD: interval/placement は実名(実機検証済み)
  const intervalPx = sizeToPx(ddValue(dd, ["interval"], props, p.interval ?? p.repeat_distance ?? 3),
    p.interval_unit || p.repeat_distance_unit || "MM") || 0;
  // QGIS4 は placements(enum名文字列: Interval/Vertex/...)。旧名 placement も拾う
  const placement = String(ddValue(dd, ["placement"], props, p.placements ?? p.placement ?? "interval")).toLowerCase(); // interval|centralpoint|vertex|firstvertex|lastvertex|curvepoint
  // 装飾ライン共通(実機名): offset_along_line=線に沿った開始オフセット、
  // average_angle_length=配置角の平滑化窓、place_on_every_part=マルチパート
  // 全パートに配置、ring_filter=リング絞込。非対応エンジンは無視
  const decorCommon = {
    offsetAlongPx: sizeToPx(ddValue(dd, ["offsetAlongLine"], props, p.offset_along_line ?? 0),
      p.offset_along_line_unit || "MM") || 0,
    avgAnglePx: sizeToPx(ddValue(dd, ["averageAngleLength"], props, p.average_angle_length ?? 0),
      p.average_angle_unit || "MM") || 0,
    // QGIS C++ setCommonProperties: place_on_every_part 既定 true
    everyPart: p.place_on_every_part == null
      || String(p.place_on_every_part) === "1"
      || String(p.place_on_every_part).toLowerCase() === "true",
    ringFilter: ringFilterOf(p) || undefined,
    // blank_segments は DD プロパティ(Property::BlankSegments)由来の書式文字列
    // (((s e,...),(..)),((..))) を QGIS parseBlankSegments 準拠で [part][ring]
    // 距離ペアに展開。単位は blank_segments_unit(既定 MM)
    blankSegments: (() => {
      const raw = String(ddValue(dd, ["blank_segments", "blankSegments"], props, "") || "");
      if (!raw.trim()) return null;
      const parsed = parseBlankSegments(raw);
      if (!parsed) warnOnce(warnings, `blank_segments の書式が不正です(スキップ): ${raw.slice(0, 40)}`);
      return parsed;
    })(),
    blankSegmentsUnit: p.blank_segments_unit || "MM",
    // QGIS 4.2+: trim_distance_start/end は templated line(MarkerLine/HashLine)
    // にも効く。単位変換は描画側で縮尺に合わせるため生値も保持する。
    trimStartNum: Number(ddValue(dd, ["trimDistanceStart", "trimStart", "trim_distance_start"], props,
      p.trim_distance_start ?? p.trim_start ?? 0)) || 0,
    trimEndNum: Number(ddValue(dd, ["trimDistanceEnd", "trimEnd", "trim_distance_end"], props,
      p.trim_distance_end ?? p.trim_end ?? 0)) || 0,
    trimStartUnit: p.trim_distance_start_unit || p.trim_start_unit || "MM",
    trimEndUnit: p.trim_distance_end_unit || p.trim_end_unit || "MM",
    // QGIS 4.2+: extraItems は地物属性/式文字列の "x y angle" 列で、
    // templated line の通常配置に加えて任意位置へ刻み/マーカーを描く。
    extraItems: (() => {
      const raw = String(ddValue(dd, ["extraItems", "extra_items"], props, "") || "");
      if (!raw.trim()) return null;
      const parsed = parseExtraItems(raw);
      if (!parsed) warnOnce(warnings, `extra_items の書式が不正です(スキップ): ${raw.slice(0, 50)}`);
      return parsed?.length ? parsed : null;
    })(),
  };
  if (cls === "MarkerLine") {
    const markers = layer.subSymbol
      ? layer.subSymbol.layers.flatMap(l => l.enabled ? resolveMarkerLayer(l, props, images, warnings) : [])
      : [];
    return { kind: "markerline", intervalPx: intervalPx || sizeToPx(4, "MM"), placement, markers,
      // QGIS4 は rotate(bool)。旧名 rotate_marker も拾う
      rotateMarker: String(p.rotate ?? p.rotate_marker ?? "1") !== "0",
      ...decorCommon };
  }
  if (cls === "HashLine" || cls === "HashedLine") {
    // 刻みの長さ・間隔・角度。QGIS 既定: 斜め 45 度の刻み
    const tick = layer.subSymbol?.layers?.find(l => l.enabled && l.props) || null;
    const tickLenPx = sizeToPx(p.hash_length ?? p.length ?? 1, p.hash_length_unit || "MM") || sizeToPx(1, "MM");
    const tickColor = parseQgisColor(tick?.props?.line_color ?? tick?.props?.color ?? color, [0, 0, 0, 1]);
    const tickWidthPx = sizeToPx(ddValue(tick?.dd, ["outlineWidth", "width", "lineWidth", "line_width", "outline_width"], props,
      tick?.props?.line_width ?? p.line_width ?? 0.26), "MM") || 1;
    const hashAngle = Number(p.hash_angle ?? p.angle ?? 90);
    return { kind: "hashline", intervalPx: intervalPx || sizeToPx(2, "MM"),
      // rotate(実機名): 刻みを線方向へ回転させるか(既定1)
      rotate: String(p.rotate ?? "1") !== "0",
      tick: { color: tickColor, widthPx: Math.max(ceilWidthPx(tickWidthPx), 1), lengthPx: tickLenPx, angleDeg: hashAngle },
      ...decorCommon };
  }
  if (cls === "InterpolatedLine") {
    // 始端→終端の色・幅補間(#108)。dd 指定も拾い、描画側がセグメント分割で近似する。
    // 実プロパティ名は width_varying_*/single_color/color_ramp_shader(実機検証済み)
    const dd = layer.dd || {};
    const ramp = p.color_ramp_shader && typeof p.color_ramp_shader === "object" ? p.color_ramp_shader : null;
    const rampC1 = ramp ? (ramp.color1 ?? ramp["stop_0"]) : null;
    const rampC2 = ramp ? (ramp.color2 ?? ramp["stop_100"]) : null;
    const c1 = parseQgisColor(ddValue(dd, ["lineStartColorValue", "color_start", "start_color"], props,
      p.single_color ?? rampC1 ?? p.line_color ?? p.color), [0, 0, 0, 1]);
    const c2 = parseQgisColor(ddValue(dd, ["lineEndColorValue", "color_end", "end_color"], props,
      rampC2 ?? p.single_color ?? p.line_color ?? p.color), c1);
    const variable = String(p.width_varying_is_variable_width ?? "0") === "1"
      || String(p.width_varying_is_variable_width).toLowerCase() === "true";
    const w1v = variable ? (p.width_varying_minimum_width ?? p.line_width ?? 0.26) : (p.line_width ?? 0.26);
    const w2v = variable ? (p.width_varying_maximum_width ?? w1v) : w1v;
    const w1 = Math.max(sizeToPx(ddValue(dd, ["lineStartWidthValue", "width_start"], props, w1v), widthUnit) || 1, 0.5);
    const w2 = Math.max(sizeToPx(ddValue(dd, ["lineEndWidthValue", "width_end"], props, w2v), widthUnit) || 1, 0.5);
    return { kind: "interpolated", c1, c2, w1, w2 };
  }
  if (cls === "Lineburst") {
    // 線端部のグラデーションライン(QGIS4)。color1/color2 または rampType の
    // カラーランプを始端→終端へ展開する。direction/spec/discrete はランプ制御
    const c1 = parseQgisColor(p.color1 ?? p.color ?? p.gradient_color2 ?? p.line_color, [0, 0, 0, 1]);
    const c2 = parseQgisColor(p.color2 ?? p.gradient_color2, null);
    warnOnce(warnings, "Lineburst は始端→終端の色補間で近似します");
    // InterpolatedLine と同じ描画経路(decor.w1/w2)を使うため line_width を
    // 補間幅へマップする。未設定だと NaN 幅になって全エンジンで非表示になる
    const bw = Math.max(sizeToPx(ddValue(dd, ["outlineWidth", "width", "lineWidth", "line_width", "outline_width"], props,
      p.line_width ?? 0.26), p.line_width_unit || widthUnit || "MM") || 1, 0.5);
    return { kind: "interpolated", c1, c2: c2 || [c1[0], c1[1], c1[2], 0],
      lineburst: true, w1: bw, w2: bw,
      direction: String(p.direction ?? ""), rampType: String(p.rampType ?? ""),
      colorType: String(p.color_type ?? ""), discrete: String(p.discrete ?? "0") === "1",
      spec: Number(p.spec ?? 0) || 0, ...decorCommon };
  }
  if (cls === "ArrowLine") {
    // 実プロパティ名: head_length/head_thickness(単位付き)/is_curved/
    // head_type(0=末尾 1=反転 2=両端)/arrow_type(0=通常 1=左半 2=右半)/
    // is_repeated(線上反復)/arrow_start_width(矢尻幅)。
    // arrow_head_length/arrow_head_width/curved_arrow は存在しない旧名フォールバック。
    // 既定値は実機 QgsArrowSymbolLayer().properties() 採取(4.0.1):
    // arrow_width=1,arrow_start_width=1,head_length=1.5,head_thickness=1.5(MM),
    // is_curved=1,is_repeated=1
    return { kind: "arrowline", color: parseQgisColor(color, [0, 0, 0, 1]),
      headLenPx: sizeToPx(p.head_length ?? p.arrow_head_length ?? 1.5, p.head_length_unit || "MM") || 9,
      headWidthPx: sizeToPx(p.head_thickness ?? p.arrow_head_width ?? 1.5, p.head_thickness_unit || "MM") || 9,
      tailWidthPx: sizeToPx(p.arrow_width ?? 1, p.arrow_width_unit || "MM") || null,
      startWidthPx: sizeToPx(p.arrow_start_width ?? p.arrow_width ?? 1, p.arrow_start_width_unit || p.arrow_width_unit || "MM") || null,
      offsetPx: sizeToPx(p.offset ?? 0, p.offset_unit || "MM") || 0,
      headType: Number(p.head_type ?? 0) || 0, // 0=末尾のみ 1=先頭のみ(反転) 2=両端
      arrowType: Number(p.arrow_type ?? 0) || 0, // 0=両側 1=左半のみ 2=右半のみ
      repeated: String(p.is_repeated ?? "1") !== "0" && String(p.is_repeated ?? "1").toLowerCase() !== "false",
      curved: String(p.is_curved ?? p.curved_arrow ?? "1") !== "0" && String(p.is_curved ?? p.curved_arrow ?? "1").toLowerCase() !== "false",
      ...decorCommon };
  }
  if (cls === "RasterLine") {
    // ラスターライン: imageFile の画像を線幅高さで線に沿って繰り返す。
    // image は事前ロード済み(collectImagePaths)なら images から取れる。
    // alpha(実機名)は画像不透明度
    const pathKey = String(p.imageFile ?? p.path ?? p.file ?? "");
    // 画像欠損は QGIS の欠損プレースホルダ("?" グリフ)で代替する(色統一・課題14)
    const image = pathKey ? (images?.get(pathKey) || missingImagePlaceholder()) : null;
    if (image?.__kascMissing) warnOnce(warnings, `RasterLine の画像を読めませんでした: ${pathKey}("?" で代替)`);
    else if (!image) warnOnce(warnings, `RasterLine の画像を読めませんでした: ${pathKey || "?"}(単色線で近似)`);
    return { kind: "rasterline", image,
      alpha: Number(p.alpha ?? 1),
      offsetPx: sizeToPx(p.offset ?? 0, p.offset_unit || "MM") || 0,
      ...decorCommon };
  }
  return null;
}

// fill_style(ハッチ)名 → パターン描画パラメータ
const FILL_STYLES = {
  solid: null,
  horizontal: { angles: [0], spacing: 3 },
  vertical: { angles: [90], spacing: 3 },
  cross: { angles: [0, 90], spacing: 3 },
  "b_diagonal": { angles: [45], spacing: 3 },
  "f_diagonal": { angles: [-45], spacing: 3 },
  "diagonal_x": { angles: [45, -45], spacing: 3 },
  dense1: { angles: [45], spacing: 2 },
  dense2: { angles: [45], spacing: 2.5 },
  dense3: { angles: [45], spacing: 3 },
  dense4: { angles: [45], spacing: 3.5 },
  dense5: { angles: [45, -45], spacing: 3 },
  dense6: { angles: [45, -45], spacing: 3.5 },
  dense7: { angles: [45, -45], spacing: 4 },
  "no": "none",
  "no_brush": "none",
};

function resolveFillLayer(layer, props, images, warnings, tileCache) {
  const p = layer.props || {};
  const r = resolveFillLayerBase(layer, props, images, warnings);
  if (r && typeof r === "object" && !r.gg) {
    // offset/offset_unit(実機名): パターン全体のずらし("x,y" ペア形式)。
    // clip_mode/coordinate_reference はパターン描画のクリップ・座標基準(近似:spec 保持)
    const offRaw = String(ddValue(layer.dd, ["offset"], props, p.offset ?? "0,0"));
    const [offX0, offY0] = offRaw.split(",").map(Number);
    const offPx = [
      sizeToPx(offX0 || 0, p.offset_unit || "MM") || 0,
      sizeToPx(offY0 || 0, p.offset_unit || "MM") || 0,
    ];
    if (offPx[0] || offPx[1]) r.offsetPx = offPx;
    if (p.clip_mode != null) r.clipMode = Number(p.clip_mode) || p.clip_mode;
    if (p.coordinate_reference != null) r.coordRef = Number(p.coordinate_reference) || p.coordinate_reference;
    attachMusProps(r, p);
  }
  return r;
}

function resolveFillLayerBase(layer, props, images, warnings) {
  const p = layer.props;
  const dd = layer.dd;
  switch (layer.cls) {
    case "SimpleFill": {
      // 実プロパティ名は style(実機検証済み)。fill_style は存在しない旧名フォールバック
      const fillStyle = String(ddValue(dd, ["fillStyle", "fill_style"], props, p.style ?? p.fill_style ?? "solid")).toLowerCase();
      const color = parseQgisColor(ddValue(dd, ["fillColor", "color"], props, p.color), [0.5, 0.5, 0.5, 1]);
      // GeometryGenerator 生成ジオメトリのパート番号/形状を参照する色 DD は、
      // ここでは元地物ジオメトリが無く正しく評価できない。式と基準色を spec へ
      // 残し、描画側が生成後ジオメトリのパート単位で再評価する(25dRenderer の
      // 壁面陰影 set_color_part(... azimuth(... geometry_part_num ...)) 等)
      const fillColorDd = dd?.fillColor?.expression ? dd.fillColor
        : dd?.color?.expression ? dd.color : null;
      const geomColorDd = fillColorDd && /geometry_part_num|[@$]geometry\b/i.test(fillColorDd.expression) ? {
        ddFillColor: { expression: fillColorDd.expression, base: p.color ?? null },
      } : {};
      const spec = FILL_STYLES[fillStyle];
      if (spec === "none") return { solid: null };
      if (!spec) {
        if (fillStyle !== "solid") warnOnce(warnings, `SimpleFill の style=${fillStyle} は未対応です(単色で代替)`);
        return { solid: color, ...geomColorDd };
      }
      return { hatch: { color, angles: spec.angles, spacingPx: spec.spacing * MM_TO_PX * 0.8 } };
    }
    case "LinePatternFill": {
      // DD は fillColor/lineAngle/lineDistance が実名(実機検証済み)。
      // lineColor/color は存在しない旧名フォールバック
      const color = parseQgisColor(ddValue(dd, ["fillColor", "lineColor", "color"], props, p.color), [0, 0, 0, 1]);
      // C++: lineangle→angle(角度) / linewidth→outline_width→line_width(幅)
      const angle = Number(ddValue(dd, ["lineAngle"], props, p.lineangle ?? p.angle ?? 45));
      const distPx = sizeToPx(ddValue(dd, ["lineDistance"], props, p.distance ?? 2), p.distance_unit || "MM") || 4;
      const widthPx = Math.max(ceilWidthPx(sizeToPx(p.linewidth ?? p.outline_width ?? p.line_width ?? 0.3,
        p.line_width_unit || p.outline_width_unit || "MM")), 1);
      let lineColor = color, lineWidth = widthPx;
      if (layer.subSymbol) {
        for (const l of layer.subSymbol.layers || []) {
          const r = resolveLineLayer(l, props, warnings, images);
          if (r) { lineColor = r.color; lineWidth = r.widthPx; }
        }
      }
      return { linePattern: { color: lineColor, angleDeg: angle, spacingPx: Math.max(distPx, 2), widthPx: lineWidth } };
    }
    case "PointPatternFill": {
      // DD: distanceX/distanceY/displacementX/displacementY/offsetX/offsetY(実機検証済み)
      const dx = Math.max(sizeToPx(ddValue(dd, ["distanceX"], props, p.distance_x ?? p.distance ?? 4), p.distance_x_unit || "MM"), 3);
      const dy = Math.max(sizeToPx(ddValue(dd, ["distanceY"], props, p.distance_y ?? p.distance ?? 4), p.distance_y_unit || "MM"), 3);
      const markers = layer.subSymbol
        ? layer.subSymbol.layers.flatMap(l => l.enabled ? resolveMarkerLayer(l, props, images, warnings) : [])
        : [{ kind: "shape", shape: "circle", sizePx: 2.5, fill: parseQgisColor(p.color, [0, 0, 0, 1]), stroke: null, strokeWidthPx: 0, rotationDeg: 0, offsetPx: [0, 0], alpha: 1 }];
      return { pointPattern: {
        markers, spacingX: dx, spacingY: dy,
        // 奇数列ごとのずらし(千鳥配置)と全体オフセット
        dispX: sizeToPx(ddValue(dd, ["displacementX"], props, p.displacement_x ?? 0), p.displacement_x_unit || "MM"),
        dispY: sizeToPx(ddValue(dd, ["displacementY"], props, p.displacement_y ?? 0), p.displacement_y_unit || "MM"),
        offX: sizeToPx(ddValue(dd, ["offsetX"], props, p.offset_x ?? 0), p.offset_x_unit || "MM"),
        offY: sizeToPx(ddValue(dd, ["offsetY"], props, p.offset_y ?? 0), p.offset_y_unit || "MM"),
        // angle=パターン回転、seed=ランダムずらしのシード、
        // random_deviation_x/y(実機名)=各点のランダム変位幅
        angleDeg: Number(ddValue(dd, ["angle"], props, p.angle ?? 0)) || 0,
        seed: Number(ddValue(dd, ["randomSeed"], props, p.seed ?? 0)) || 0,
        randDevX: sizeToPx(ddValue(dd, ["randomOffsetX"], props, p.random_deviation_x ?? 0), p.random_deviation_x_unit || "MM") || 0,
        randDevY: sizeToPx(ddValue(dd, ["randomOffsetY"], props, p.random_deviation_y ?? 0), p.random_deviation_y_unit || "MM") || 0,
      } };
    }
    case "RandomMarkerFill": {
      // 実プロパティ名(実機検証済み): count_method(0=個数直接/1=面積密度)/
      // point_count/density_area(+density_area_unit)/seed/clip_points。
      // distance_x/displacement_x 系は PointPatternFill の名前であり存在しない
      // DD: pointCount/densityArea/randomSeed/clipPoints
      const densityBased = String(p.count_method ?? "0") === "1";
      const pointCount = Math.max(Number(ddValue(dd, ["pointCount"], props, p.point_count ?? 10)) || 10, 1);
      // 面積密度: QGIS は sqrt(density_area) を描画単位へ変換した領域あたり
      // point_count 個を撒く → 間隔 ≈ sqrt(density_area_px^2 / point_count)
      let spacing = sizeToPx(4, "MM");
      if (densityBased) {
        const densPx = sizeToPx(Math.sqrt(Number(ddValue(dd, ["densityArea"], props, p.density_area ?? 250)) || 250),
          p.density_area_unit || "MM");
        spacing = densPx / Math.sqrt(pointCount);
      }
      const markers = layer.subSymbol
        ? layer.subSymbol.layers.flatMap(l => l.enabled ? resolveMarkerLayer(l, props, images, warnings) : [])
        : [{ kind: "shape", shape: "circle", sizePx: 2.5, fill: parseQgisColor(p.color, [0, 0, 0, 1]), stroke: null, strokeWidthPx: 0, rotationDeg: 0, offsetPx: [0, 0], alpha: 1 }];
      return { pointPattern: {
        markers, spacingX: Math.max(spacing, 3), spacingY: Math.max(spacing, 3),
        dispX: 0, dispY: 0, offX: 0, offY: 0,
        // RandomMarkerFill は本質的にランダム配置。タイル近似では規則配置に
        // なるため個数・シード・クリップを spec へ保持する
        random: true,
        count: densityBased ? 0 : pointCount,
        seed: Number(ddValue(dd, ["randomSeed"], props, p.seed ?? 0)) || 0,
        clipPoints: String(ddValue(dd, ["clipPoints"], props, p.clip_points ?? "1")) !== "0",
      } };
    }
    case "SVGFill":
    case "RasterFill": {
      // 実プロパティ名(実機検証済み): SVGFill は svgFile(参照)/data(hex 化 SVG
      // バイト列の埋込)、RasterFill は imageFile。svgfile/name/file は旧名フォールバック
      const pathKey = String(p.svgFile ?? p.imageFile ?? p.svgfile ?? p.file ?? p.name ?? "")
        || svgFillEmbeddedUri(p);
      // 画像欠損は QGIS の欠損プレースホルダ("?" グリフ)をタイル化して代替する(色統一・課題14)
      const image = images.get(pathKey) || missingImagePlaceholder();
      if (image?.__kascMissing) {
        warnOnce(warnings, `${layer.cls} の画像を読めませんでした: ${pathKey}("?" で代替)`);
      }
      if (!image) {
        warnOnce(warnings, `${layer.cls} の画像を読めませんでした: ${pathKey}(単色で代替)`);
        return { solid: parseQgisColor(p.color ?? p.svgFillColor, [0.5, 0.5, 0.5, 0.7]) };
      }
      // 実機名: width/width_unit(タイル幅・単位)、height(タイル高)、angle(パターン
      // 回転)、alpha(不透明度)、coordinate_mode(0=地物基準 1=ビューポート基準)、
      // svg_outline_width(SVG の内部輪郭幅)、parameters(埋込SVGのparam上書きMap)
      const w = Math.max(sizeToPx(p.width ?? p.pattern_width ?? 4, p.width_unit || p.pattern_width_unit || "MM"), 4);
      const hp = p.height != null && p.height !== ""
        ? sizeToPx(p.height, p.height_unit || p.width_unit || "MM") : null;
      return { imagePattern: {
        image, widthPx: w, heightPx: hp || null,
        angleDeg: Number(p.angle ?? 0) || 0,
        alpha: Number.isFinite(Number(p.alpha)) ? Number(p.alpha) : 1,
        coordinateMode: Number(p.coordinate_mode ?? 0) || 0,
        svgParams: (p.parameters && typeof p.parameters === "object") ? p.parameters : null,
        // C++: svgOutlineWidth→outline_width→line_width / svgOutlineColor→outline_color→line_color
        svgOutlineWidthPx: sizeToPx(p.svgOutlineWidth ?? p.svg_outline_width ?? p.outline_width ?? p.line_width ?? 0,
          p.svg_outline_width_unit || p.outline_width_unit || "MM") || 0,
        svgOutlineColor: parseQgisColor(p.svgOutlineColor ?? p.outline_color ?? p.line_color, null),
      } };
    }
    case "GradientFill":
    case "ShapeburstFill":
    case "ColorRampFill": {
      // C++ ShapeburstFill: shapeburst_color→color / shapeburst_color2→gradient_color2
      const c1 = parseQgisColor(p.shapeburst_color ?? p.color ?? p.gradient_color2 ?? p.color1 ?? p.two_color_second, [0.5, 0.5, 0.5, 1]);
      const c2 = parseQgisColor(p.shapeburst_color2 ?? p.gradient_color2 ?? p.color2 ?? p.two_color_second, null);
      // グラデーションはタイルで近似。実機名の制御パラメータを spec へ保持する:
      //   type(linear|radial|conical)/color_type(simple|ramp)/rampType(ランプ名)/
      //   coordinate_mode(0=地物 1=ビューポート)/gradient_spread|spread(pad等)/
      //   discrete+spec(段数)/direction(ccw)/reference_point1/2(+_iscentroid)。
      //   Shapeburst 固有: use_whole_shape/max_distance(+distance_unit)/
      //   blur_radius/ignore_rings
      // QML の type は Qgis::GradientType の数値 enum(0=Linear/1=Radial/2=Conical)
      // で保存される。従来は "1" を文字列のまま保持して radial 判定へ落ちず、
      // 全て線形グラデーションへ倒れていた
      const gradTypeRaw = String(p.type ?? "linear");
      const gradType = gradTypeRaw === "0" ? "linear" : gradTypeRaw === "1" ? "radial" : gradTypeRaw === "2" ? "conical" : gradTypeRaw;
      return { gradient: {
        color1: c1, color2: c2 || [c1[0], c1[1], c1[2], 0], angleDeg: Number(p.angle ?? 0),
        type: gradType, colorType: String(p.color_type ?? "simple"),
        rampType: String(p.rampType ?? ""),
        coordinateMode: Number(p.coordinate_mode ?? 0) || 0,
        spread: Number(p.gradient_spread ?? p.spread ?? 0) || 0,
        discrete: String(p.discrete ?? "0") === "1" || String(p.discrete).toLowerCase() === "true",
        steps: Number(p.spec ?? 0) || 0,
        direction: String(p.direction ?? ""),
        ref1: p.reference_point1 ?? null, ref2: p.reference_point2 ?? null,
        ref1Centroid: String(p.reference_point1_iscentroid ?? "0") === "1",
        ref2Centroid: String(p.reference_point2_iscentroid ?? "0") === "1",
        // ShapeburstFill 固有
        shapeburst: layer.cls === "ShapeburstFill",
        useWholeShape: String(p.use_whole_shape ?? "0") === "1" || String(p.use_whole_shape).toLowerCase() === "true",
        maxDistancePx: sizeToPx(p.max_distance ?? 0, p.distance_unit || "MM") || 0,
        blurRadiusPx: Math.max(Number(p.blur_radius) || 0, 0), // QGIS Shapeburst の blur_radius は無単位の画面 px
        ignoreRings: String(p.ignore_rings ?? "0") === "1" || String(p.ignore_rings).toLowerCase() === "true",
      } };
    }
    case "CentroidFill": {
      const markers = layer.subSymbol
        ? layer.subSymbol.layers.flatMap(l => l.enabled ? resolveMarkerLayer(l, props, images, warnings) : [])
        : [];
      // 実機名: point_on_surface(ポリゴン内の代表点)/point_on_all_parts(全パート)/
      // clip_points(範囲クリップ)/clip_on_current_part_only(現パートのみ)
      markers.opts = {
        onSurface: String(p.point_on_surface ?? "0") === "1" || String(p.point_on_surface).toLowerCase() === "true",
        allParts: String(p.point_on_all_parts ?? "0") === "1" || String(p.point_on_all_parts).toLowerCase() === "true",
        clip: String(p.clip_points ?? "0") === "1" || String(p.clip_points).toLowerCase() === "true",
        clipPart: String(p.clip_on_current_part_only ?? "0") === "1" || String(p.clip_on_current_part_only).toLowerCase() === "true",
      };
      return { centroid: markers };
    }
    case "GeometryGenerator": {
      const mod = String(p.geometryModifier ?? p.geometry_modifier ?? "");
      // 実プロパティ名は SymbolType(先頭大文字・値 Marker|Line|Fill。実機検証済み)
      const subType = String(p.SymbolType ?? p.symbolType ?? p.symbol_type ?? p.type ?? "").toLowerCase()
        || (layer.subSymbol?.geomType || "");
      const isCentroid = /centroid|point_on_surface|pole_of_inaccessibility/i.test(mod);
      if (isCentroid && /marker|point/i.test(subType) && layer.subSymbol) {
        // 重心マーカー: エンジン側の centroid 描画経路をそのまま使う
        const markers = layer.subSymbol.layers.flatMap(l =>
          l.enabled ? resolveMarkerLayer(l, props, images, warnings) : []);
        return { centroid: markers };
      }
      if (/exterior_ring/i.test(mod)) {
        warnOnce(warnings, "GeometryGenerator exterior_ring は外周描画で近似します");
        return { solid: null, outlineViaGenerator: true };
      }
      // 一般形(#64): symbolType に応じたサブシンボルを解決し、式は
      // 描画側が地物ジオメトリへ評価する。生成物の種別=symbolType
      if (layer.subSymbol) {
        const expr = mod || "$geometry";
        const sub = resolveSymbolLayers(layer.subSymbol, props, images, warnings);
        if (/marker|point/i.test(subType) && sub.markers?.length) {
          warnOnce(warnings, `GeometryGenerator は近似評価です(buffer/translate/centroid/exterior_ring/boundary/convex_hull/envelope/reverse 等の常用関数のみ)`);
          return { gg: { expr, units: p.units, markers: sub.markers } };
        }
        if (/line/i.test(subType) && sub.line) {
          warnOnce(warnings, `GeometryGenerator は近似評価です(buffer/translate/centroid/exterior_ring/boundary/convex_hull/envelope/reverse 等の常用関数のみ)`);
          return { gg: { expr, units: p.units, line: sub.line } };
        }
        if (sub.fillParts?.length || sub.outline) {
          warnOnce(warnings, `GeometryGenerator は近似評価です(buffer/translate/centroid/exterior_ring/boundary/convex_hull/envelope/reverse 等の常用関数のみ)`);
          return { gg: { expr, units: p.units, fillParts: sub.fillParts || [{ solid: null }], outline: sub.outline || null } };
        }
      }
      warnOnce(warnings, `GeometryGenerator(${mod.slice(0, 40) || "?"}) 塗りつぶしは未対応です(スキップ)`);
      return {};
    }
    default:
      warnOnce(warnings, `塗りつぶしシンボル ${layer.cls} は未対応です(単色で代替)`);
      return { solid: parseQgisColor(p.color, [0.5, 0.5, 0.5, 0.7]) };
  }
}

function resolveOutline(layer, props, warnings) {
  const p = layer.props;
  const dd = layer.dd;
  // QgsSimpleFillSymbolLayer::create と同じフォールバック順序:
  // style_border→outline_style→line_style / color_border→outline_color→line_color /
  // width_border→outline_width→line_width / border_width_unit→outline_width_unit→line_width_unit
  const style = String(ddValue(dd, ["outlineStyle", "style_border", "outline_style", "line_style"], props,
    p.style_border ?? p.outline_style ?? p.line_style ?? "solid")).toLowerCase();
  if (style === "no") return null;
  const color = parseQgisColor(ddValue(dd, ["outlineColor", "color_border", "outline_color", "line_color"], props,
    p.color_border ?? p.outline_color ?? p.line_color), null);
  if (!color) return null;
  const widthUnit = p.border_width_unit || p.outline_width_unit || p.line_width_unit || "MM";
  const widthRaw = ddValue(dd, ["outlineWidth", "width_border", "outline_width", "line_width"], props,
    p.width_border ?? p.outline_width ?? p.line_width ?? 0.26);
  const widthPx = sizeToPx(widthRaw, widthUnit);
  const dash = dashPattern(style, null, Math.max(widthPx, 1));
  // MapUnit 系の輪郭幅もメートル値+mus を保持(対応エンジンが縮尺連動で再現)
  const widthMeters = mapUnitMeters(widthRaw, widthUnit);
  const widthMus = widthMeters
    ? (musOf(p, "outline_width") || musOf(p, "line_width") || musOf(p, "width") || musOf(p, "width_border"))
    : null;
  return { color, widthPx: Math.max(ceilWidthPx(widthPx), 1), dash: dash === "none" ? null : dash,
    join: qgisJoin(p.joinstyle),
    ...(widthMeters ? { widthMeters, widthMus } : {}) };
}

// <symbol> を feature 属性で正規化する
// ---------------------------------------------------------------------------
// GeometryGenerator 一般形: $geometry + 常用ジオメトリ関数を GeoJSON 上で評価
// (#64)。turf.js は loadQmlStyle で GG 検出時に先行読込済み(turfSync で同期取得)。
// 距離系(buffer/translate)はメートルとして測地計算する。
// ---------------------------------------------------------------------------
import { geomCentroid, geomBbox, destinationPoint, turfSync, ensureTurf } from "./spatial-ops.js";

// トップレベルのカンマで式引数を分割(ネスト括弧・クォート対応)
function splitExprArgs(s) {
  const out = [];
  let depth = 0, q = null, cur = "";
  for (const ch of String(s)) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur += ch; continue; }
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim() !== "") out.push(cur);
  return out;
}

function mapGeomCoords(geom, fn) {
  const map = c => typeof c[0] === "number" ? fn(c) : c.map(map);
  return { type: geom.type, coordinates: map(geom.coordinates) };
}

function flatPoints(geom, acc = []) {
  const walk = c => { if (typeof c[0] === "number") acc.push(c); else c.forEach(walk); };
  if (geom?.coordinates) walk(geom.coordinates);
  return acc;
}

// Andrew の単調チェーン法で凸包リング
function convexHullRing(pts) {
  const u = [...new Map(pts.map(p => [p.join(","), p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (u.length < 3) return u.length ? [...u, u[0]] : null;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of u) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop(); lower.push(p); }
  const upper = [];
  for (const p of [...u].reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1), lower[0]];
}

function translateGeom(geom, dx, dy) {
  const dist = Math.hypot(dx, dy);
  const brg = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
  return mapGeomCoords(geom, c => destinationPoint(c, brg, dist));
}

function boundaryGeom(geom) {
  if (!geom) return null;
  if (geom.type === "Polygon") return { type: "MultiLineString", coordinates: geom.coordinates };
  if (geom.type === "MultiPolygon") return { type: "MultiLineString", coordinates: geom.coordinates.flat(1) };
  if (geom.type === "LineString") {
    const c = geom.coordinates;
    return c.length >= 2 ? { type: "MultiPoint", coordinates: [c[0], c[c.length - 1]] } : null;
  }
  if (geom.type === "MultiLineString") {
    const pts = geom.coordinates.flatMap(c => (c.length >= 2 ? [c[0], c[c.length - 1]] : []));
    return pts.length ? { type: "MultiPoint", coordinates: pts } : null;
  }
  return null;
}


// 25dRenderer の geometryModifier に出る簡易数値式を安全に評価する。
// 対象は + - * /・括弧・cos/sin/radians・eval(@layer_var)程度の subset。
function evalNumExpr(src, vars = {}) {
  const s = String(src ?? "").trim();
  let i = 0;
  const skip = () => { while (/\s/.test(s[i] || "")) i++; };
  const ident = () => {
    skip();
    const m = /^[A-Za-z_][\w]*/.exec(s.slice(i));
    if (m) i += m[0].length;
    return m?.[0] || null;
  };
  const variable = () => {
    skip();
    if (s[i] !== "@") return null;
    i++;
    const n = ident();
    return n == null ? NaN : numValue(vars[n] ?? vars[n.toLowerCase()]);
  };
  const numValue = v => {
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  };
  function prim() {
    skip();
    if (s[i] === "(") { i++; const v = add(); skip(); if (s[i] === ")") i++; return v; }
    if (s[i] === "@") return variable();
    if (/[0-9.]/.test(s[i] || "")) {
      const m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(s.slice(i));
      if (!m) return NaN;
      i += m[0].length;
      return Number(m[0]);
    }
    const n = ident();
    if (!n) return NaN;
    const ln = n.toLowerCase();
    skip();
    if (s[i] === "(") {
      i++;
      const a = add();
      skip();
      if (s[i] === ")") i++;
      if (ln === "eval") return a;
      if (ln === "radians") return a * Math.PI / 180;
      if (ln === "degrees") return a * 180 / Math.PI;
      if (ln === "cos") return Math.cos(a);
      if (ln === "sin") return Math.sin(a);
      if (ln === "tan") return Math.tan(a);
      if (ln === "abs") return Math.abs(a);
      if (ln === "sqrt") return Math.sqrt(a);
      if (ln === "floor") return Math.floor(a);
      if (ln === "ceil") return Math.ceil(a);
      return NaN;
    }
    if (ln === "pi") return Math.PI;
    return numValue(vars[n] ?? vars[ln]);
  }
  function unary() {
    skip();
    if (s[i] === "+") { i++; return unary(); }
    if (s[i] === "-") { i++; return -unary(); }
    return prim();
  }
  function mul() {
    let v = unary();
    for (;;) {
      skip();
      if (s[i] === "*") { i++; v *= unary(); }
      else if (s[i] === "/") { i++; v /= unary(); }
      else return v;
    }
  }
  function add() {
    let v = mul();
    for (;;) {
      skip();
      if (s[i] === "+") { i++; v += mul(); }
      else if (s[i] === "-") { i++; v -= mul(); }
      else return v;
    }
  }
  return add();
}

function shiftGeomDegrees(geom, dx, dy) {
  return mapGeomCoords(geom, c => [c[0] + dx, c[1] + dy]);
}
function segmentsToLinesGeom(geom) {
  const lines = [];
  const addLineString = c => {
    for (let i = 0; i < (c?.length || 0) - 1; i++) lines.push([c[i], c[i + 1]]);
  };
  if (geom?.type === "LineString") addLineString(geom.coordinates);
  else if (geom?.type === "MultiLineString") for (const c of geom.coordinates) addLineString(c);
  else if (geom?.type === "Polygon") for (const r of geom.coordinates) addLineString(r);
  else if (geom?.type === "MultiPolygon") for (const p of geom.coordinates) for (const r of p) addLineString(r);
  return lines.length ? { type: "MultiLineString", coordinates: lines } : null;
}
function extrudeLinesGeom(geom, dx, dy) {
  const lines = geom?.type === "LineString" ? [geom.coordinates]
    : geom?.type === "MultiLineString" ? geom.coordinates : [];
  const polys = [];
  for (const c of lines) {
    for (let i = 0; i < (c?.length || 0) - 1; i++) {
      const a = c[i], b = c[i + 1];
      polys.push([[a, b, [b[0] + dx, b[1] + dy], [a[0] + dx, a[1] + dy], a]]);
    }
  }
  if (!polys.length) return null;
  return polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys };
}

// QGIS ジオメトリ生成式を GeoJSON(4326) 上で評価する。未対応式は null。
// 再帰的に fn(g,数値..) 形を処理する
export function evalGeomExpr(expr, geom, opts = {}) {
  if (!geom) return null;
  const s = String(expr || "").trim();
  // QGIS4 の既定 geometryModifier は "@geometry"。$geometry は旧名
  if (!s || /^[@$]geometry$/i.test(s)) return geom;
  const m = /^([A-Za-z_][\w]*)\s*\((.*)\)$/s.exec(s);
  if (!m) return null;
  const fn = m[1].toLowerCase();
  const args = splitExprArgs(m[2]);
  const g = i => evalGeomExpr(args[i] ?? "", geom, opts);
  const num = i => evalNumExpr(args[i] ?? "", opts.vars || {});
  const T = turfSync();
  switch (fn) {
    case "buffer": {
      const d = num(1); const sub = g(0);
      if (!T?.buffer || !sub || !Number.isFinite(d)) return null;
      // QGIS の MapUnit はレイヤCRS単位。Canvas 内部 GeoJSON は EPSG:4326
      // なので 1単位=1度。turf.buffer は km 指定のため度→km へ換算する。
      // units 未指定の旧呼び出しは従来互換でメートル扱いにする
      const km = String(opts.units || "").toLowerCase() === "mapunit" ? d * 111.3199 : d / 1000;
      return T.buffer({ type: "Feature", properties: {}, geometry: sub }, km, { units: "kilometers" })?.geometry ?? null;
    }
    case "translate": {
      const dx = num(1), dy = num(2), sub = g(0);
      if (!sub || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
      return String(opts.units || "").toLowerCase() === "mapunit" ? shiftGeomDegrees(sub, dx, dy) : translateGeom(sub, dx, dy);
    }
    case "centroid": case "point_on_surface": case "pointonsurface": case "pole_of_inaccessibility": {
      const c = geomCentroid(g(0));
      return c ? { type: "Point", coordinates: [c.lng, c.lat] } : null;
    }
    case "exterior_ring": {
      const p = g(0);
      const ring = p?.type === "Polygon" ? p.coordinates[0] : p?.type === "MultiPolygon" ? p.coordinates[0]?.[0] : null;
      return ring ? { type: "LineString", coordinates: ring } : null;
    }
    case "boundary": return boundaryGeom(g(0));
    case "convex_hull": case "convexhull": {
      const ring = convexHullRing(flatPoints(g(0)));
      return ring ? { type: "Polygon", coordinates: [ring] } : null;
    }
    case "envelope": case "bounds": {
      const b = geomBbox(g(0));
      return b ? { type: "Polygon", coordinates: [[[b.west, b.south], [b.east, b.south], [b.east, b.north], [b.west, b.north], [b.west, b.south]]] } : null;
    }
    case "simplify": {
      const sub = g(0);
      return (T?.simplify && sub)
        ? (T.simplify({ type: "Feature", properties: {}, geometry: sub }, { tolerance: num(1) || 0.0001 })?.geometry ?? sub)
        : sub;
    }
    case "segments_to_lines": return segmentsToLinesGeom(g(0));
    case "extrude": {
      const sub = g(0), dx = num(1), dy = num(2);
      return sub && Number.isFinite(dx) && Number.isFinite(dy) ? extrudeLinesGeom(sub, dx, dy) : null;
    }
    case "order_parts":
      // 並び順式 eval は未対応だが、2.5D 壁面ではパート順が重なり順のみに
      // 効く。生成順を保持したまま返せば主要形状は描ける
      return g(0);
    case "reverse": {
      // 頂点順序の反転(パート構造は維持)。リングの巻き方向も逆になる
      const sub = g(0);
      if (!sub) return null;
      const rev = c => (typeof c[0]?.[0] === "number") ? [...c].reverse() : c.map(rev);
      return { type: sub.type, coordinates: rev(sub.coordinates) };
    }
    default: return null;
  }
}

// 生成ジオメトリを QGIS の geometry part 単位へ分解する。
// Multi* は子ジオメトリ 1 件=1 パート、単一ジオメトリは 1 パート。
// Polygon の穴はパートを分けない。返り値の partNum は QGIS 式の
// @geometry_part_num と同じ 1 始まり
export function geomExpressionParts(geom) {
  const out = [];
  const visit = g => {
    if (!g?.type) return;
    const t = g.type;
    if (t === "GeometryCollection") {
      for (const sub of g.geometries || []) visit(sub);
      return;
    }
    if (t.startsWith("Multi") && Array.isArray(g.coordinates)) {
      const singleType = t.slice(5);
      for (const c of g.coordinates) {
        out.push({ geometry: { type: singleType, coordinates: c }, partNum: out.length + 1 });
      }
      return;
    }
    out.push({ geometry: g, partNum: out.length + 1 });
  };
  visit(geom);
  return out;
}

// GeometryGenerator 生成後のジオメトリ/パート番号を使い、塗り色 DD を再評価する。
// 通常の属性-only DD は compile 時評価と同じ結果になるが、@geometry や
// @geometry_part_num を参照する式(25dRenderer の壁面陰影)では必須。
// ddFillColor は resolveFillLayer(SimpleFill) が式と元のシンボル色を保持する
export function fillPartsForGeometryPart(fillParts, geom, partNum = 1, props = {}, vars = {}) {
  if (!fillParts?.some(pt => pt?.ddFillColor?.expression)) return fillParts;
  return fillParts.map(pt => {
    const dd = pt?.ddFillColor;
    if (!dd?.expression) return pt;
    exprVarScope.push({
      ...(vars || {}),
      geometry: geom,
      "$geometry": geom,
      geometry_part_num: partNum,
      symbol_color: dd.base ?? pt.solid,
    });
    let value = null;
    try { value = evalExpression(dd.expression, props || {}); }
    finally { exprVarScope.pop(); }
    const color = parseQgisColor(value, pt.solid);
    return color ? { ...pt, solid: color } : pt;
  });
}

function resolveSymbolLayers(symbol, props, images, warnings) {
  const out = {
    markers: null, line: null, fillParts: null, outline: null, centroid: null,
    // シンボル単位の透明度は DD でも上書きできる
    alpha: Number.isFinite(Number(ddValue(symbol.dd, ["alpha", "transparency"], props, NaN)))
      ? Number(ddValue(symbol.dd, ["alpha", "transparency"], props, NaN)) : symbol.alpha,
  };
  const markerLayers = [];
  const fillParts = [];
  let outline = null;
  let centroid = null;
  let lineCandidate = null;
  const lineLayers = [];

  for (const layer of symbol.layers) {
    if (!layer.enabled) continue;
    // symbollevels=<レンダラ属性> 用に pass(シンボルレイヤ描画順位)を保持
    if (Number.isFinite(layer.pass)) out.minPass = Math.min(out.minPass ?? Infinity, layer.pass);
    switch (symbol.geomType) {
      case "marker":
        markerLayers.push(...resolveMarkerLayer(layer, props, images, warnings).map(m => {
          if (m.gg) { (out.gg ||= []).push({ kind: "marker", ...m.gg }); return null; }
          return { ...m, blend: m.blend ?? layer.blend, effects: m.effects ?? layer.effects, pass: layer.pass };
        }).filter(Boolean));
        break;
      case "line": {
        const r = resolveLineLayer(layer, props, warnings, images);
        if (r?.gg) { (out.gg ||= []).push({ kind: "line", ...r.gg }); break; }
        // 最後の有効レイヤ(最上位)を採用
        if (r) {
          lineCandidate = { ...r, blend: r.blend ?? layer.blend, effects: r.effects ?? layer.effects, pass: layer.pass };
          // 複数シンボルレイヤ積層(ケーシング等)の描画順リスト(QGISは先が下)
          lineLayers.push(lineCandidate);
        }
        break;
      }
      case "fill": {
        const r = resolveFillLayer(layer, props, images, warnings);
        if (!r) break;
        if (r.centroid) { centroid = r.centroid; break; }
        if (r.gg) { (out.gg ||= []).push({ kind: "fill", ...r.gg }); break; }
        // SVGFill/RasterFill の outline_color/outline_width はポリゴン外周ではなく
        // 画像・SVG 内部ストロークのパラメータ。ここで地物外枠へ流用すると
        // QGIS に無い黒い矩形枠が出るため除外する
        const o = /^(SVGFill|RasterFill)$/.test(layer.cls) ? null : resolveOutline(layer, props, warnings);
        if (o) outline = o;
        const part = { ...r, blend: r.blend ?? layer.blend, effects: r.effects ?? layer.effects, pass: layer.pass };
        if (r.solid !== undefined && r.solid !== null) fillParts.push(part);
        else if (r.solid === null) fillParts.push({ solid: null, blend: part.blend });
        else fillParts.push(part);
        break;
      }
      default:
        warnOnce(warnings, `シンボルタイプ ${symbol.geomType || "?"} は未対応です(スキップ)`);
    }
  }
  if (symbol.geomType === "marker" && markerLayers.length) out.markers = markerLayers;
  if (symbol.geomType === "line" && lineCandidate) {
    out.line = lineCandidate;
    // 全ラインシンボルレイヤ(積層順=描画順)。out.line は最上位(=最後)
    if (lineLayers.length > 1) out.lines = lineLayers;
  }
  if (symbol.geomType === "fill") {
    if (fillParts.length) out.fillParts = fillParts;
    if (outline) out.outline = outline;
    if (centroid) out.centroid = centroid;
  }
  return out;
}

// ---------------------------------------------------------------------------
// ラベル(<labeling>)
// ---------------------------------------------------------------------------

// QgsPalLayerSettings::QuadrantPosition → ラベル矩形のアンカー
// {h: -1..1(左..右), v: -1..1(下..上)}。QGIS の配置方位を
// 「地物に接する側の角」を示すアンカーへ変換する
const QUAD_ANCHORS = {
  0: { h: -1, v: 1 },   // AboveLeft: 地物の左上
  1: { h: 0,  v: 1 },   // Above
  2: { h: 1,  v: 1 },   // AboveRight
  3: { h: -1, v: 0 },   // Left
  4: { h: 0,  v: 0 },   // Over
  5: { h: 1,  v: 0 },   // Right
  6: { h: -1, v: -1 },  // BelowLeft
  7: { h: 0,  v: -1 },  // Below
  8: { h: 1,  v: -1 },  // BelowRight
};

// QgsPalLayerSettings::Placement → 正規化配置モード
// placement 番号は layerType で enum が異なる(QgsPalLayerSettings::Placement)
const PLACEMENT_MODES_POINT = {
  0: "around",   // AroundPoint
  1: "over",     // OverPoint
  2: "line",     // Line (ライン追従)
  3: "curved",   // Curved
  4: "horizontal",
  5: "free",
  6: "ordered",  // OrderedPositionsAroundPoint
  7: "perimeter",// PerimeterCurved
  8: "outside",
};
const PLACEMENT_MODES_POLY = {
  0: "around",   // OffsetAroundCentroid
  1: "horizontal", // Horizontal (重心水平)
  2: "over",     // AroundCentroid (重心直上)
  3: "free",     // Free (外周優先)
  4: "horizontal", // Long (長軸沿い→水平近似)
  5: "ordered",  // OrderedPositionsAroundPoint
  6: "perimeter",// Perimeter (外周)
  7: "outside",  // OutsidePosition
  8: "curved",
};
const PLACEMENT_MODES_LINE = {
  0: "line", 1: "curved", 2: "line", 3: "curved",
  4: "horizontal", 5: "free", 6: "ordered", 7: "perimeter", 8: "outside",
};
const PLACEMENT_MODES = PLACEMENT_MODES_POINT;

function parseLabelBackground(bgEl, warnings) {
  if (!bgEl) return null;
  const g = name => bgEl.getAttribute(name);
  const draw = String(g("shapeDraw") ?? "0") === "1";
  if (!draw) return null;
  const typeNum = Number(g("shapeType") ?? 0); // 0 rect,1 square,2 ellipse,3 circle,4 svg,5 marker
  const type = { 0: "rect", 1: "square", 2: "ellipse", 3: "circle", 4: "image", 5: "image" }[typeNum] || "rect";
  if (type === "image") warnOnce(warnings, "ラベル背景の画像(SVG/マーカー)は未対応です(矩形で代替)");
  const opacity = Number(g("shapeOpacity") ?? 1);
  const fill = withAlpha(parseQgisColor(g("shapeFillColor"), [1, 1, 1, 1]), Number.isFinite(opacity) ? opacity : 1);
  const stroke = parseQgisColor(g("shapeBorderColor"), null);
  const strokeWidthPx = sizeToPx(g("shapeBorderWidth") ?? 0, g("shapeBorderWidthUnit") || "MM");
  const padXPx = sizeToPx(g("shapeSizeX") ?? 0, g("shapeSizeUnit") || "MM");
  const padYPx = sizeToPx(g("shapeSizeY") ?? 0, g("shapeSizeUnit") || "MM");
  const radiusPx = Math.max(
    sizeToPx(g("shapeRadiiX") ?? 0, g("shapeRadiiUnit") || "MM"),
    sizeToPx(g("shapeRadiiY") ?? 0, g("shapeRadiiUnit") || "MM"));
  return {
    type,
    fill, stroke, strokeWidthPx: Math.max(strokeWidthPx, 0),
    // shapeSizeType 0=Buffer(テキストの周囲バッファ) / 1=Fixed(絶対サイズ)
    sizeType: String(g("shapeSizeType") ?? "0"),
    radiusPx,
    padPx: [padXPx, padYPx],
    offsetPx: [
      sizeToPx(g("shapeOffsetX") ?? 0, g("shapeOffsetUnit") || "MM"),
      sizeToPx(g("shapeOffsetY") ?? 0, g("shapeOffsetUnit") || "MM")],
    rotationDeg: Number(g("shapeRotation")) || 0,
  };
}

function parseLabelShadow(shEl, warnings) {
  if (!shEl) return null;
  const g = name => shEl.getAttribute(name);
  if (String(g("shadowDraw") ?? "0") !== "1") return null;
  const dist = sizeToPx(g("shadowOffsetDist") ?? 0, g("shadowOffsetUnit") || "MM");
  const ang = (Number(g("shadowOffsetAngle")) || 0) * Math.PI / 180;
  return {
    offsetPx: [Math.cos(ang) * dist, Math.sin(ang) * dist],
    radiusPx: sizeToPx(g("shadowRadius") ?? 0, g("shadowRadiusUnit") || "MM"),
    color: withAlpha(parseQgisColor(g("shadowColor"), [0, 0, 0, 1]), Number(g("shadowOpacity") ?? 0.7) || 0.7),
  };
}

// コールアウト(引き出し線)。ネストした Option ツリーからライン色/幅を掘る
function parseLabelCallout(coEl) {
  if (!coEl) return null;
  const props = optionMap(coEl) || {};
  if (String(props.enabled ?? "0") !== "1" && String(props.enabled ?? "").toLowerCase() !== "true") return null;
  let color = null, widthPx = null;
  const dig = o => {
    if (!o || typeof o !== "object") return;
    const c = parseQgisColor(o.line_color ?? o.color, null);
    if (c && !color) color = c;
    const w = sizeToPx(o.line_width ?? o.width ?? 0, o.line_width_unit || o.width_unit || "MM");
    if (w && !widthPx) widthPx = w;
    for (const v of Object.values(o)) {
      if (Array.isArray(v)) v.forEach(dig); else if (v && typeof v === "object") dig(v);
    }
  };
  dig(props.lineSymbol ?? props.symbol ?? props);
  return {
    type: coEl.getAttribute("type") || "simple",
    line: { color: color || [0, 0, 0, 1], widthPx: Math.max(ceilWidthPx(widthPx || 1), 1) },
  };
}

function parseLabelSubstitutions(subEl) {
  const out = {};
  if (!subEl) return out;
  const map = optionMap(subEl);
  for (const [k, v] of Object.entries(map)) {
    if (typeof v === "string" && v) out[k] = v;
  }
  for (const c of subEl.querySelectorAll?.("Option[name]") || []) {
    const n = c.getAttribute("name");
    const v = c.getAttribute("value") || c.textContent;
    if (n && v && !out[n]) out[n] = v;
  }
  return out;
}

// レンダリング・書式・配置系の属性を読む。QGIS4 は <settings> 直下の
// <rendering>/<placement>/<text-format> に属性が分散しており、
// QGIS3 フラット形式では <settings> 自身の属性。両対応の合成ゲッターで拾う
// (実機検証済み: priority=placement, wrapChar/方向記号/数値書式=text-format)
function parseLabelRendering(setEl, warnings, caps = null) {
  const rd = setEl?.querySelector?.("rendering") || null;
  const pl = setEl?.querySelector?.("placement") || null;
  const tf = setEl?.querySelector?.("text-format") || null;
  // 属性名は各要素間で一意なため、rendering→placement→text-format→settings
  // (QGIS3 フラット)の順に探す
  const g = name => rd?.getAttribute(name) ?? pl?.getAttribute(name)
    ?? tf?.getAttribute(name) ?? setEl?.getAttribute(name);
  const out = {
    drawLabels: String(g("drawLabels") ?? "1") === "1",
    upsidedown: String(g("upsidedownLabels") ?? "0") === "0" ? "upright" : "show",
    labelPerPart: String(g("labelPerPart") ?? "0") === "1",
    mergeLines: String(g("mergeLines") ?? "0") === "1",
    maxNumLabels: Number(g("maxNumLabels")) || 0,
    limitNumLabels: String(g("limitNumLabels") ?? "0") === "1",
    minFeatureSizePx: sizeToPx(g("minFeatureSize") ?? 0, "MM"),
    fontMinPixelSize: Number(g("fontMinPixelSize")) || 0,
    fontMaxPixelSize: Number(g("fontMaxPixelSize")) || 0,
    fontLimitPixelSize: String(g("fontLimitPixelSize") ?? "0") === "1",
    // obstacle: 地物を他ラベルの障害物として登録するか(QGIS 既定は false)。
    // obstacleType はポリゴンの判定モード(0=内部/1=境界のみ/2=全体)
    obstacle: String(g("obstacle") ?? "0") === "1",
    // "0" が || で 1 へ化けないよう有限数チェック(factor=0 は障害物費用0=非障害物)
    obstacleFactor: (() => { const n = Number(g("obstacleFactor") ?? 1); return Number.isFinite(n) ? n : 1; })(),
    obstacleType: Number(g("obstacleType")) || 0,
    priority: Number(g("priority") ?? g("priorityLabel") ?? 5) || 0,
    zIndex: Number(g("zIndex")) || 0,
    displayAll: String(g("displayAll") ?? "0") === "1",
    // QGIS4 は <placement allowDegraded>。旧名 allowDegradedPlacement も拾う
    allowDegraded: qgisBool(g("allowDegraded") ?? g("allowDegradedPlacement")),
    // QGIS4 は <placement fitInPolygonOnly>/<placement multipartBehavior>
    fitInsidePolygon: qgisBool(g("fitInPolygonOnly")) || String(g("fitInsidePolygon") ?? "0") === "1",
    labelPerPartFlag: String(g("labelPerPart") ?? "1") !== "0",
    multipartMode: String(g("multipartBehavior") || g("multipartMode") || "").toLowerCase() || null,
    // QGIS 3.44+ の「重なったラベル」モード:
    // 0=重なりを禁止, 1=無条件で許可, 2=ペナルティなしで許可, 3=必要なら許可。
    // ペナルティ段階は近似として 1・2→displayAll、3→allowDegraded に写像する
    // QGIS4 は <placement overlapHandling="PreventOverlap|AllowOverlap...">(文字列)
    overlapMode: Number(g("overlapMode") ?? -1),
    overlapHandling: String(g("overlapHandling") || ""),
    unplacedVisibility: String(g("unplacedVisibility") ?? "0") === "1",
    // QGIS4 は <text-format wrapChar>
    wrapChar: g("wrapChar") || g("multiLineWrapChar") || "",
    autoWrapLength: Number(g("autoWrapLength")) || 0,
    useMaxLineLengthForAutoWrap: String(g("useMaxLineLengthForAutoWrap") ?? "1") === "1",
    labelScale: null,
  };
  if (String(g("scaleVisibility") ?? "0") === "1") {
    const lo = Number(g("scaleMin")) || 0;
    const hi = Number(g("scaleMax")) || 0;
    if (lo > 0 || hi > 0) out.labelScale = { minScale: lo || null, maxScale: hi || null };
  }
  // 方向記号(NSEW)
  if (String(g("addDirectionSymbol") ?? "0") === "1") {
    out.dirSymbol = {
      placement: Number(g("placeDirectionSymbol")) || 0, // 0=AboveLeft? QGIS: 0=SymbolLeftRight,1=SymbolAbove,2=SymbolBelow
      left: g("leftDirectionSymbol") || "<",
      right: g("rightDirectionSymbol") || ">",
      reverse: String(g("reverseDirectionSymbol") ?? "0") === "1",
    };
  }
  // 数値フォーマット
  if (String(g("formatNumbers") ?? "0") === "1") {
    out.numFormat = {
      decimals: Number(g("decimals")) || 0,
      plusSign: String(g("plussign") ?? "0") === "1",
    };
  }
  // overlapMode を displayAll/allowDegraded へ写像(ペナルティ段階は近似)
  if (out.overlapMode === 1 || out.overlapMode === 2) out.displayAll = true;
  else if (out.overlapMode === 3) out.allowDegraded = true;
  if (out.mergeLines) warnOnce(warnings, "ラベルのライン結合(mergeLines)は未対応です");
  if (out.unplacedVisibility) warnOnce(warnings, "未配置ラベルの表示(unplacedVisibility)は未対応です");
  if (out.obstacle && out.obstacleFactor > 0) {
    if (caps?.obstacle === "geo") warnOnce(warnings, "ラベル障害物(obstacle)は地物ジオメトリの画面投影で近似判定です");
    else if (caps?.obstacle === "bbox") warnOnce(warnings, "ラベル障害物(obstacle)は地物bboxで近似です");
    else warnOnce(warnings, caps
      ? "ラベル障害物(obstacle)はこのエンジンでは適用されません(衝突判定なし)"
      : "ラベル障害物(obstacle)は衝突判定のあるエンジンのみ適用されます");
  }
  return out;
}

// QGIS 式の isExpression 値を bool 化
function qgisBool(v, def = false) {
  if (v == null) return def;
  const s = String(v).toLowerCase();
  return s === "1" || s === "true";
}

// ラベルデータ定義プロパティ(<dd_properties> または text-style の
// data_defined_properties)を地物プロパティで評価して spec へ適用する
function applyLabelDD(spec, dd, props) {
  if (!dd || !Object.keys(dd).length) return spec;
  const get = names => ddValue(dd, names, props, undefined);
  const spec1 = { ...spec };
  if (get(["Show"]) !== undefined && !qgisBool(get(["Show"]), true)) return null;
  if (qgisBool(get(["AlwaysShow"]), false)) spec1.allowOverlap = true;
  const num = (names, cur) => {
    const v = Number(get(names));
    return Number.isFinite(v) ? v : cur;
  };
  const bool = (names, cur) => {
    const v = get(names);
    return v === undefined ? cur : qgisBool(v, cur);
  };
  const sizePx = num(["Size"], null);
  const family = get(["Family"]);
  const bold = bool(["Bold"], spec.bold);
  const italic = bool(["Italic"], spec.italic);
  const fontStyle = String(get(["FontStyle"]) || "").toLowerCase();
  const effBold = fontStyle ? (fontStyle.includes("bold") || fontStyle.includes("太")) : bold;
  const effItalic = fontStyle ? (fontStyle.includes("italic") || fontStyle.includes("oblique") || fontStyle.includes("斜")) : italic;
  if (sizePx != null || family || effBold !== spec.bold || effItalic !== spec.italic) {
    // DD の Size 値はフォントサイズと同じ単位(fontSizeUnit)で解釈する
    if (sizePx != null) spec1.sizePx = sizeToPx(sizePx, spec.sizeUnit || "Point") || spec.sizePx;
    const fam = family || spec.family;
    spec1.family = fam;
    spec1.bold = effBold; spec1.italic = effItalic;
    spec1.fontCss = `${effItalic ? "italic " : ""}${effBold ? "bold " : ""}${Math.max(Math.round(boostFontPx(spec1.sizePx)), 6)}px ${fam}`;
  }
  const color = parseQgisColor(get(["Color"]), null);
  if (color) spec1.fill = color;
  spec1.underline = bool(["Underline"], spec.underline);
  spec1.strikeout = bool(["Strikeout"], spec.strikeout);
  spec1.letterSpacingPx = num(["FontLetterSpacing", "LetterSpacing"], spec.letterSpacingPx);
  spec1.wordSpacingPx = num(["FontWordSpacing", "WordSpacing"], spec.wordSpacingPx);
  const hali = String(get(["Hali"]) || "").toLowerCase();
  if (["left", "center", "right", "justify"].includes(hali)) spec1.align = hali;
  const wrapChar = get(["MultiLineWrapChar"]);
  if (wrapChar !== undefined && wrapChar !== "") spec1.wrapChar = String(wrapChar);
  const mlh = Number(get(["MultiLineHeight"]));
  if (Number.isFinite(mlh) && mlh > 0) spec1.lineHeightFactor = mlh;
  const rot = Number(get(["Rotation", "LabelRotation", "RotationAngle"]));
  if (Number.isFinite(rot)) spec1.placement = { ...spec.placement, rotationDeg: rot };
  const off = get(["OffsetXY"]);
  if (off != null) {
    const [ox, oy] = String(off).split(",").map(Number);
    if (Number.isFinite(ox) || Number.isFinite(oy)) {
      spec1.placement = {
        ...spec.placement,
        offsetXPx: Number.isFinite(ox) ? ox * MM_TO_PX : spec.placement.offsetXPx,
        offsetYPx: Number.isFinite(oy) ? oy * MM_TO_PX : spec.placement.offsetYPx,
      };
    }
  }
  const quad = get(["OffsetQuad"]);
  if (quad !== undefined && Number.isFinite(Number(quad))) {
    spec1.placement = { ...spec.placement, quad: QUAD_ANCHORS[Number(quad)] || spec.placement.quad };
  }
  // バッファの DD
  const bDraw = bool(["BufferDraw"], undefined);
  const bSize = num(["BufferSize"], null);
  const bColor = parseQgisColor(get(["BufferColor"]), null);
  const bOp = num(["BufferOpacity"], null);
  if (bDraw !== undefined || bSize != null || bColor || bOp != null) {
    const cur = spec.halo;
    const draw = bDraw !== undefined ? bDraw : !!cur;
    spec1.halo = draw ? {
      color: bColor || cur?.color || [1, 1, 1, 1],
      // DD BufferSize は bufferSizeUnits と同じ単位で解釈される(QGIS準拠)
      widthPx: Math.max(bSize != null ? sizeToPx(bSize, spec.haloSizeUnit || "MM") : (cur?.widthPx || 1), 0),
    } : null;
    if (spec1.halo && bOp != null) spec1.halo.color = withAlpha(spec1.halo.color, bOp);
  }
  // 位置の DD(地図単位 lon/lat として解釈)
  const px = Number(get(["PositionX"])), py = Number(get(["PositionY"]));
  if (Number.isFinite(px) && Number.isFinite(py)) spec1.position = { x: px, y: py };
  spec1.priority = num(["Priority"], spec.priority);
  spec1.obstacle = bool(["IsObstacle"], spec.obstacle);
  spec1.obstacleFactor = num(["ObstacleFactor"], spec.obstacleFactor);
  spec1.labelPerPart = bool(["LabelAllParts"], spec.labelPerPart);
  const mn = Number(get(["MinScale"])), mx = Number(get(["MaxScale"]));
  if (Number.isFinite(mn) || Number.isFinite(mx)) {
    spec1.labelScale = { minScale: Number.isFinite(mn) && mn > 0 ? mn : null, maxScale: Number.isFinite(mx) && mx > 0 ? mx : null };
  }
  // 数値フォーマットの DD。実 DD 名は NumDecimals/NumPlusSign(実機検証済み)
  if (qgisBool(get(["NumFormat"]), !!spec.numFormat)) {
    spec1.numFormat = {
      decimals: num(["NumDecimals", "Decimals"], spec.numFormat?.decimals ?? 0),
      plusSign: bool(["NumPlusSign", "PlusSign"], spec.numFormat?.plusSign ?? false),
    };
  }
  if (qgisBool(get(["DirSymbDraw"]), !!spec.dirSymbol)) {
    spec1.dirSymbol = {
      placement: Number(get(["DirSymbPlacement"])) || spec.dirSymbol?.placement || 0,
      left: String(get(["DirSymbLeft"]) ?? spec.dirSymbol?.left ?? "<"),
      right: String(get(["DirSymbRight"]) ?? spec.dirSymbol?.right ?? ">"),
      reverse: qgisBool(get(["DirSymbReverse"]), spec.dirSymbol?.reverse ?? false),
    };
  }
  return spec1;
}

// テキスト変換(数値フォーマット・方向記号・折返し文字・大文字化)
export function formatLabelText(spec, rawText, props) {
  let text = rawText;
  if (text == null) return "";
  if (spec.numFormat && typeof text === "number" || (spec.numFormat && /^-?\d+(\.\d+)?$/.test(String(text).trim()))) {
    const n = Number(text);
    let s = n.toFixed(spec.numFormat.decimals);
    if (spec.numFormat.plusSign && n > 0) s = "+" + s;
    text = s;
  }
  text = String(text);
  if (spec.dirSymbol) {
    const { placement, left, right } = spec.dirSymbol;
    if (placement === 0) text = `${left}${text}${right}`;        // SymbolLeftRight
    else if (placement === 1) text = `${left}\n${text}\n${right}`; // Above(近似)
    else text = `${left}${text}${right}`;
  }
  if (spec.wrapChar) text = text.split(spec.wrapChar).join("\n");
  switch (Number(spec.capitalization)) {
    case 1: text = text.toUpperCase(); break;
    case 2: text = text.toLowerCase(); break;
    case 3: text = text.charAt(0).toUpperCase() + text.slice(1); break;
    case 5: text = text.replace(/(^|\s)(\S)/g, (m, sp, c) => sp + c.toUpperCase()); break;
    case 4: case 6: text = text.toUpperCase(); break; // SmallCaps は全大写で近似
  }
  return text;
}

function parseTextStyle(textStyleEl, settingsEl = null, warnings = new Set(), caps = null) {
  const a = name => textStyleEl?.getAttribute(name);
  const isExpr = qgisBool(a("isExpression"));
  const fieldName = a("fieldName") || "";
  const sizeUnit = a("fontSizeUnit") || "Point";
  const fontSize = Number(a("fontSize")) || 10;
  const sizePx = sizeToPx(fontSize, sizeUnit) || fontSize * PT_TO_PX;
  const textColor = parseQgisColor(a("textColor") || a("namedColor"), [0, 0, 0, 1]);
  const textOpacity = Number(a("textOpacity") ?? "1");
  // バッファ(ハロー)は <text-style> または親 <settings> の子要素
  // <text-buffer> に持つ。属性として残る旧形式もフォールバックで拾う(#55)
  const setElForBuf = settingsEl || textStyleEl?.parentElement || null;
  const bufEl = textStyleEl?.querySelector?.("text-buffer")
    || setElForBuf?.querySelector?.("text-buffer") || null;
  const b = name => bufEl?.getAttribute(name) ?? a(name);
  const bufferDraw = qgisBool(b("bufferDraw"));
  const bufferOpacity = Number(b("bufferOpacity") ?? "1");
  const bufferColor = withAlpha(
    parseQgisColor(b("bufferColor"), [1, 1, 1, 1]),
    Number.isFinite(bufferOpacity) ? bufferOpacity : 1);
  // 実名は bufferSizeUnits(実機検証済み)。bufferSizeUnit は旧名フォールバック
  const bufferSize = sizeToPx(b("bufferSize") ?? 1, b("bufferSizeUnits") || b("bufferSizeUnit") || "MM");
  if (bufEl) {
    if (b("bufferBlendMode") && String(b("bufferBlendMode")) !== "0") warnOnce(warnings, "バッファのブレンドモードは未対応です");
    // bufferNoFill(中空ハロー)は対応エンジンが canvas ラスタライズへ切替済み。
    // 未対応エンジン(navara/gsimaps 等)でのみ警告する
    if (bufferDraw && qgisBool(b("bufferNoFill")) && !caps?.hollowHalo) {
      warnOnce(warnings, caps
        ? "bufferNoFill(内側を塗らない)はこのエンジンでは未対応です"
        : "bufferNoFill(内側を塗らない)は一部エンジンで未対応です");
    }
  }
  // QFont weight(0-99, >=50 が太字相当)・namedStyle も太字/斜体の決定に使う
  const namedStyle = String(a("namedStyle") || "").toLowerCase();
  const fontWeight = Number(a("fontWeight"));
  const bold = qgisBool(a("fontBold")) || qgisBool(a("forcedBold")) || qgisFontWeightBold(fontWeight)
    || (namedStyle.includes("bold") || namedStyle.includes("太"));
  const italic = qgisBool(a("fontItalic")) || qgisBool(a("forcedItalic"))
    || (namedStyle.includes("italic") || namedStyle.includes("oblique") || namedStyle.includes("斜"));
  const family = a("fontFamily") || "sans-serif";
  const underline = qgisBool(a("fontUnderline"));
  const strikeout = qgisBool(a("fontStrikeout"));
  // <placement>/<rendering> は <text-style> の親 <settings> の子。
  // 呼び出し側から settingsEl が渡されなければ親要素から辿る
  const setEl = settingsEl || textStyleEl?.parentElement || null;
  const find = tag => setEl?.querySelector?.(tag) || null;

  // <placement>: 配置モード・オフセット・回転(#55)
  const pl = find("placement");
  const plA = name => pl?.getAttribute(name);
  const layerType = String(plA("layerType") || "");
  const modeTable = layerType === "PolygonGeometry" ? PLACEMENT_MODES_POLY
    : layerType === "LineGeometry" ? PLACEMENT_MODES_LINE : PLACEMENT_MODES;
  const placementMode = modeTable[Number(plA("placement") ?? -1)] || "around";
  const quadOffset = Number(plA("quadOffset") ?? 4);
  const flags = Number(plA("placementFlags")) || 0;
  const linePlacement = flags & 2 ? "above" : flags & 4 ? "below" : flags & 1 ? "on" : null;
  const distPx = sizeToPx(plA("dist") ?? 0, plA("distUnits") || "MM");
  const placement = {
    mode: placementMode,
    quad: QUAD_ANCHORS[quadOffset] || QUAD_ANCHORS[8],
    distPx,
    offsetXPx: sizeToPx(plA("xOffset") ?? 0, plA("offsetUnits") || "MM"),
    offsetYPx: sizeToPx(plA("yOffset") ?? 0, plA("offsetUnits") || "MM"),
    rotationDeg: Number(plA("rotationAngle")) || 0,
    linePlacement,
    mapOrientation: (flags & 8) !== 0,
    repeatDistancePx: sizeToPx(plA("repeatDistance") ?? 0, plA("repeatDistanceUnits") || "MM"),
    overrunDistancePx: sizeToPx(plA("overrunDistance") ?? 0, plA("overrunDistanceUnit") || "MM"),
    centroidWhole: qgisBool(plA("centroidWhole")),
    centroidInside: qgisBool(plA("centroidInside")),
    // QML 実出力は fitInPolygonOnly(placement 属性・実名)。旧名 fitInsidePolygon はフォールバック
    fitInsidePolygon: qgisBool(plA("fitInPolygonOnly")) || qgisBool(plA("fitInsidePolygon")),
    // QGIS 3.4x の重なり制御: overlapHandling="Prevent|AllowOverlapAtNoCost|
    // AllowOverlapWithoutPenalty|AllowOverlapIfNecessary"(実出力は文字列)
    overlapHandling: String(plA("overlapHandling") || ""),
    multipartBehavior: String(plA("multipartBehavior") || ""),
    allowDegraded: qgisBool(plA("allowDegraded")),
    maximumDistancePx: sizeToPx(plA("maximumDistance") ?? 0, plA("maximumDistanceUnit") || "MM"),
    preserveRotation: qgisBool(plA("preserveRotation"), true),
    maxCurvedCharAngleIn: Number(plA("maxCurvedCharAngleIn")) || 25,
    maxCurvedCharAngleOut: Number(plA("maxCurvedCharAngleOut")) || -25,
    polygonFlags: Number(plA("polygonPlacementFlags")) || 0,
    predefinedOrder: String(plA("predefinedPositionOrder") || "").split(",").filter(Boolean),
  };
  if (["ordered", "outside"].includes(placementMode)) {
    warnOnce(warnings, `ラベル配置モード ${placementMode} は近似実装です(重心/周囲配置で代替)`);
  }
  if (plA("geometryGeneratorEnabled") === "1") {
    warnOnce(warnings, "ラベルのジオメトリジェネレータは未対応です(地物ジオメトリで代替)");
  }

  const rd = find("rendering");
  const tf = find("text-format");
  const r = parseLabelRendering(setEl, warnings, caps);

  // テキストマスク: 背景近似(マスク色=下層を覆う不透明色で再現)で対応。
  // 真のマスク(地物との抜き差し)はエンジン上できないため最も近い表現
  const maskEl = find("text-mask") || find("mask");
  let maskBg = null;
  if (maskEl && qgisBool(maskEl.getAttribute("maskEnabled") ?? maskEl.getAttribute("enabled"))) {
    // 実属性名は maskSizeUnits(実機検証済み)
    const maskSize = sizeToPx(maskEl.getAttribute("maskSize") ?? maskEl.getAttribute("bufferSize") ?? 1,
      maskEl.getAttribute("maskSizeUnits") || maskEl.getAttribute("maskSizeUnit") || "MM");
    const maskOpacity = Number(maskEl.getAttribute("maskOpacity") ?? 1);
    warnOnce(warnings, "ラベルマスクは不透明背景での近似です");
    maskBg = { type: "rect", fill: withAlpha(parseQgisColor(maskEl.getAttribute("maskColor") ?? "255,255,255,255", [1,1,1,1]), maskOpacity), stroke: null, strokeWidthPx: 0, padPx: [Math.max(maskSize, 1), Math.max(maskSize, 1)], offsetPx: [0,0], rotationDeg: 0 };
  }

  const spec = {
    getText: isExpr ? compileExpr(fieldName) : (props => props?.[fieldName]),
    sizePx,
    // ラベルサイズの単位。DD の Size はこの単位で解釈される(QGIS 準拠)
    sizeUnit,
    // fontSizeUnit=MapUnit/MetersInMapUnits はメートル値も保持し、
    // 対応エンジン(Cesium)が距離連動でラベルを拡縮する
    sizeMeters: mapUnitMeters(fontSize, sizeUnit),
    family,
    bold, italic,
    fontCss: `${italic ? "italic " : ""}${bold ? "bold " : ""}${Math.max(Math.round(boostFontPx(sizePx)), 6)}px ${family}`,
    fill: withAlpha(textColor, Number.isFinite(textOpacity) ? textOpacity : 1),
    halo: bufferDraw ? { color: bufferColor, widthPx: Math.max(bufferSize, 1), noFill: qgisBool(b("bufferNoFill")) } : null,
    underline, strikeout,
    letterSpacingPx: sizeToPx(a("fontLetterSpacing") ?? 0, "Point") || Number(a("fontLetterSpacing")) || 0,
    wordSpacingPx: sizeToPx(a("fontWordSpacing") ?? 0, "Point") || Number(a("fontWordSpacing")) || 0,
    kerning: qgisBool(a("fontKerning"), true),
    capitalization: Number(a("capitalization")) || 0,
    textOrientation: String(a("textOrientation") || "horizontal"),
    stretchFactor: Number(a("stretchFactor")) || null,
    lineHeightFactor: Number(a("multilineHeight")) || 1,
    lineHeightUnit: String(a("multilineHeightUnit") || "Percentage"),
    // multilineAlign は <text-format>(QGIS3 は settings 直下)。実値:
    // 0=左 1=中央 2=右 3=配置に従う(既定) 4=両端揃え。3 は quad の水平方向へ写像
    align: (() => {
      const v = Number(tf?.getAttribute("multilineAlign") ?? setEl?.getAttribute("multilineAlign")
        ?? a("multilineAlign") ?? a("multilineAlignment") ?? 3);
      if (v === 3) { const h = placement.quad?.h || 0; return h < 0 ? "right" : h > 0 ? "left" : "center"; }
      return { 0: "left", 1: "center", 2: "right", 4: "justify" }[v] || "left";
    })(),
    // バッファサイズの単位(DD BufferSize はこの単位で解釈。QGIS準拠)
    haloSizeUnit: b("bufferSizeUnits") || b("bufferSizeUnit") || "MM",
    placement,
    ...r,
    // 後方互換のトップレベルエイリアス(正本は placement.* / labelScale)
    offsetXPx: placement.offsetXPx,
    offsetYPx: placement.offsetYPx,
    rotationDeg: placement.rotationDeg,
    // quad 方向を含む実効オフセット(px。+x=右, +y=下)
    pixelOffsetOf() {
      const pl = this.placement || {};
      const q = pl.quad || { h: 0, v: 0 };
      return [
        (pl.offsetXPx || 0) + (q.h || 0) * (pl.distPx || 0),
        -((pl.offsetYPx || 0) + (q.v || 0) * (pl.distPx || 0)),
      ];
    },
    background: parseLabelBackground(find("background"), warnings) || maskBg,
    shadow: parseLabelShadow(find("shadow"), warnings),
    callout: parseLabelCallout(find("callout")),
    substitutions: parseLabelSubstitutions(find("substitutions")),
    dd: parseDataDefined(setEl) || {},
    position: null,
  };
  if (spec.callout) {
    warnOnce(warnings, caps
      ? (caps.callout ? "ラベルのコールアウト(引き出し線)は直線で近似描画します"
        : "ラベルのコールアウト(引き出し線)はこのエンジンでは未対応です(無視)")
      : "ラベルのコールアウト(引き出し線)は Cesium のみ描画です(他エンジンは無視)");
  }
  if (a("blendMode") && String(a("blendMode")) !== "0") {
    warnOnce(warnings, "ラベルのブレンドモードは未対応です");
  }
  if (spec.textOrientation === "rotation-based") {
    warnOnce(warnings, "回転ベースの縦書きは水平で代替します");
  }
  // 地物オプション側(rendering)にも書かれる属性を placement へ正規化する
  spec.placement.fitInsidePolygon = !!(spec.placement.fitInsidePolygon || r.fitInsidePolygon);
  // マルチパート: multipartBehavior=LabelLargestPartOnly(実出力) / multipartMode / labelPerPart=0
  spec.largestPartOnly = /largest/i.test(spec.placement.multipartBehavior)
    || (r.multipartMode || "").includes("largest")
    || (rd && String(rd.getAttribute("labelPerPart")) === "0") || false;
  // 重なり制御: overlapHandling(実出力文字列) を displayAll/allowDegraded へ写像
  const oh = spec.placement.overlapHandling;
  if (/AllowOverlapAtNoCost|AllowOverlapWithoutPenalty|AllowOverlap/i.test(oh) && !/IfNecessar|IfNeeded/i.test(oh)) spec.displayAll = true;
  if (/IfNecessar|IfNeeded/i.test(oh)) spec.allowDegraded = true;
  if (spec.placement.allowDegraded) spec.allowDegraded = true;
  if (qgisBool(a("allowHtml"))) warnOnce(warnings, "HTML 書式ラベルは未対応です(テキスト表示に限定)");
  // tabStopDistance は既定値が常時出力されるため、明示的な tabStops のみ警告する
  if (a("tabStops")) warnOnce(warnings, "タブストップ付きラベルは未対応です");
  if (spec.lineHeightUnit && spec.lineHeightUnit !== "Percentage") {
    warnOnce(warnings, "行高さの絶対指定(MM/Point)は割合値で近似します");
  }
  const anchorPct = Number(plA("lineAnchorPercent") ?? 0.5);
  const anchorType = String(plA("lineAnchorType") ?? "0");
  const anchorClip = String(plA("lineAnchorClipping") ?? "0");
  if ((anchorPct !== 0.5 || anchorType !== "0" || anchorClip !== "0")
      && ["line", "curved"].includes(placementMode)) {
    warnOnce(warnings, "ラインアンカー(lineAnchor*)は中点近似です");
  }
  if (a("fontSizeMapUnitScale") && String(a("fontSizeMapUnitScale")) !== "3x:0,0,0,0,0,0") {
    warnOnce(warnings, "縮尺連動フォントサイズ(fontSizeMapUnitScale)は固定値近似です");
  }
  for (const [k, msg] of [
    ["repeatDistanceMapUnitScale", "縮尺連動リピート距離"],
    ["distMapUnitScale", "縮尺連動ラベル距離"],
    ["overrunDistanceMapUnitScale", "縮尺連動オーバーラン距離"],
    ["labelOffsetMapUnitScale", "縮尺連動オフセット"],
  ]) {
    const v = pl?.getAttribute(k);
    if (v && String(v) !== "3x:0,0,0,0,0,0") warnOnce(warnings, `${msg}は固定値近似です`);
  }
  if (Number(pl?.getAttribute("offsetType") ?? 0) !== 0) {
    warnOnce(warnings, "offsetType(シンボル外接/左上基準)は点基準で近似します");
  }
  if (a("useSubstitutions") && !qgisBool(a("useSubstitutions"))) {
    spec.substitutions = {}; // 置換を明示的に無効化
  }
  return spec;
}

// パース済み spec にテキスト変換を適用した最終 spec を返す。
// エンジン側は spec.text / spec.fontCss / spec.fill 等をそのまま使う
function finalizeLabelSpec(spec, props) {
  const s = spec.dd ? applyLabelDD(spec, spec.dd, props) : spec;
  if (!s || !s.drawLabels) return null;
  const raw = s.getText ? s.getText(props) : null;
  const text = formatLabelText(s, raw, props);
  if (!String(text).trim()) return null;
  return { ...s, text: String(text), show: true };
}

function compileLabeling(labelingEl, warnings, caps = null) {
  if (!labelingEl) return null;
  const type = labelingEl.getAttribute("type") || "simple";
  if (type === "none") return null;
  if (type === "rule-based") {
    const rules = [];
    const rulesEl = [...labelingEl.children].find(c => c.tagName === "rules")
      || labelingEl.querySelector("rules");
    for (const ruleEl of rulesEl?.querySelectorAll?.(":scope > rule") || []) {
      // active="0" は無効ラベルルール(QGIS 実出力。レンダラの checkstate と別名)
      if (ruleEl.getAttribute("active") === "0") continue;
      const filter = ruleEl.getAttribute("filter");
      const settingsEl = ruleEl.querySelector("settings") || ruleEl.parentElement;
      const textStyle = ruleEl.querySelector("settings text-style")
        || ruleEl.querySelector("text-style")
        || ruleEl.querySelector("settings text-format")
        || ruleEl.querySelector("text-format");
      if (!textStyle) continue;
      rules.push({
        fn: filter && !/^ELSE$/i.test(filter) ? compileExpr(filter) : null,
        isElse: /^ELSE$/i.test(String(filter || "")),
        style: parseTextStyle(textStyle, settingsEl, warnings, caps),
      });
    }
    if (!rules.length) return null;
    return props => {
      let elseStyle = null;
      for (const r of rules) {
        if (r.isElse) { elseStyle = r.style; continue; }
        if (!r.fn || r.fn(props)) return finalizeLabelSpec(r.style, props);
      }
      return elseStyle ? finalizeLabelSpec(elseStyle, props) : null;
    };
  }
  // simple / perimeter 等は text-style をそのまま使う
  if (type !== "simple") warnOnce(warnings, `ラベリング type=${type} は未対応です(simple として処理)`);
  const settingsEl = labelingEl.querySelector("settings") || null;
  const textStyle = labelingEl.querySelector("settings text-style")
    || labelingEl.querySelector("text-style")
    || labelingEl.querySelector("settings text-format")
    || labelingEl.querySelector("text-format");
  if (!textStyle) return null;
  const style = parseTextStyle(textStyle, settingsEl, warnings, caps);
  return props => finalizeLabelSpec(style, props);
}

// ---------------------------------------------------------------------------
// コンパイル済みスタイル
// ---------------------------------------------------------------------------

export function compileQmlStyle(xmlText, baseUrl, preloadedImages = new Map(), engine = null) {
  // エンジン名でラベル機能カバレッジを引き、未対応のものだけ警告する
  // (engine 未指定は従来通り全警告を出す。未知名は未対応扱い)
  const labelCaps = engine ? (QML_LABEL_CAPS[engine] || {}) : null;
  const doc = new DOMParser().parseFromString(String(xmlText), "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("QML の XML パースに失敗しました");
  const warnings = new Set();
  const rendererEl = doc.querySelector("renderer-v2");
  if (!rendererEl) throw new Error("QML に renderer-v2 がありません(シンボロジが含まれていません)");
  const renderer = compileRenderer(rendererEl, warnings);
  warnEngineUnsupported(renderer, engine, warnings);
  const diagram = parseDiagram(doc.documentElement, warnings);
  // ルート <qgis labelsEnabled="0"> はラベル無効の実出力属性。
  // <labeling> 設定が残っていても描画しない(QGIS 準拠)
  const labelsEnabled = String(doc.documentElement.getAttribute("labelsEnabled") ?? "1");
  const labelingEl = labelsEnabled === "0" ? null : doc.querySelector("labeling");
  const labelFn = compileLabeling(labelingEl, warnings, labelCaps);
  // ルート <qgis> のレイヤー縮尺依存表示
  // (hasScaleBasedVisibilityFlag + minScale/maxScale、分母値)。
  // minScale=縮尺分母の下限(これより縮小側では非表示)、maxScale=上限(拡大側で非表示)
  const layerScale = String(doc.documentElement.getAttribute("hasScaleBasedVisibilityFlag") ?? "0") === "1"
    ? { minScale: Number(doc.documentElement.getAttribute("minScale")) || 0,
        maxScale: Number(doc.documentElement.getAttribute("maxScale")) || 0 }
    : null;
  const images = preloadedImages;

  // レイヤー変数 <customproperties> 内 variableNames/variableValues(StringList)。
  // QGIS はここに @var()/var() で参照するレイヤースコープ変数を保持する
  // (QgsExpressionContextUtils::layerScope 相当)。qgis_25d_height/angle 等も
  // ここに置かれる。値は数値変換できるものは数値化しておく
  const layerVars = {};
  {
    const mapEl = doc.querySelector("customproperties > Option[type=Map]");
    const named = n => [...(mapEl?.children || [])]
      .find(o => o.tagName === "Option" && o.getAttribute("name") === n);
    const list = el => [...(el?.children || [])].map(o => o.getAttribute("value"));
    const names = list(named("variableNames"));
    const values = list(named("variableValues"));
    names.forEach((n, i) => {
      if (!n) return;
      const v = values[i] ?? null;
      layerVars[n] = v !== null && v !== "" && !isNaN(v) ? Number(v) : v;
    });
  }
  // <fieldConfiguration> の ValueMap ウィジェット → represent_value('fld') 用。
  // QML は <Option name="表示名" value="格納値"/> 形式(QGIS QgsValueMapFieldFormatter
  // の map は key=display, value=stored)。格納値→表示名の逆引き表を作る
  const valueMaps = {};
  for (const fel of doc.querySelectorAll("fieldConfiguration > field")) {
    const fname = fel.getAttribute("name");
    if (!fname) continue;
    const ew = fel.querySelector("editWidget");
    if (ew?.getAttribute("type") !== "ValueMap") continue;
    const mapOpt = ew.querySelector('config > Option[type=Map] > Option[name=map]');
    const rev = {};
    for (const o of mapOpt?.children || []) {
      if (o.tagName !== "Option") continue;
      rev[o.getAttribute("value") ?? ""] = o.getAttribute("name") ?? "";
    }
    if (Object.keys(rev).length) valueMaps[fname] = rev;
  }

  const hasLayerVars = Object.keys(layerVars).length > 0;
  // fn(props) 呼び出しの間だけレイヤー変数スコープを積むラッパ。
  // @feature/@id も props 経由で最小供給する(QGIS の地物コンテキスト変数)
  const withLayerVars = (fn) => (props) => {
    const p = props || {};
    exprVarScope.push({
      ...(hasLayerVars ? layerVars : {}),
      feature: p,
      id: p.id ?? p.fid ?? null,
      // @geometry: props.geometry(地物全体が渡った場合)または __geometry
      // (呼出側が幾何を別途供給する内部規約)を受理
      geometry: p.geometry ?? p.__geometry ?? null,
      __valueMap: Object.keys(valueMaps).length ? valueMaps : null,
    });
    try { return fn(p); } finally { exprVarScope.pop(); }
  };

  const evaluate = withLayerVars((props) => {
    const result = renderer.evaluate(props || {});
    // RuleBased は {names, scale}、その他は配列
    const names = Array.isArray(result) ? result : result.names;
    const scale = Array.isArray(result) ? null : result.scale;
    if (!names?.length) return null;
    const out = { markers: null, line: null, fillParts: null, outline: null, centroid: null, scale: null };
    // 縮尺分母 → 概算カメラ距離(m)。表示中の地物はこの距離範囲でのみ描画する近似
    const toDist = s => (s > 0 ? s * 0.00028 * 900 / (2 * Math.tan(Math.PI / 6)) : 0);
    let near = 0, far = Number.MAX_VALUE;
    if (scale && (scale.min > 1 || scale.max > 0)) {
      near = toDist(scale.min);
      far = scale.max > 0 ? toDist(scale.max) : far;
    }
    if (layerScale) {
      // レイヤー自体の縮尺依存表示を積集合で合流。
      // <qgis> の minScale=縮小側境界(大分母)→遠距離、maxScale=拡大側→近距離
      if (layerScale.maxScale > 0) near = Math.max(near, toDist(layerScale.maxScale));
      if (layerScale.minScale > 0) far = Math.min(far, toDist(layerScale.minScale));
    }
    if (near > 0 || far < Number.MAX_VALUE) out.scale = { near, far };
    for (const name of names) {
      const symbol = renderer.symbols.get(name);
      if (!symbol) continue;
      const resolved = resolveSymbolLayers(symbol, props || {}, images, warnings);
      applySymbolAlpha(resolved);
      // symbollevels 近似用の順位(その地物が使うシンボルの最小 pass)
      if (Number.isFinite(resolved.minPass)) {
        out.zRank = Math.min(out.zRank ?? Infinity, resolved.minPass);
      }
      // maskOnly マーカー(MaskMarker)は地図へ描かないため描画用 markers から除外
      // (凡例 resolveSymbolLayers は直接呼ぶため preview 可視のまま)
      if (resolved.markers) {
        const vis = resolved.markers.filter(m => !m?.maskOnly);
        if (vis.length && !out.markers) out.markers = vis;
      }
      if (resolved.line && !out.line) out.line = resolved.line;
      if (resolved.lines && !out.lines) out.lines = resolved.lines;
      if (resolved.fillParts && !out.fillParts) out.fillParts = resolved.fillParts;
      if (resolved.outline && !out.outline) out.outline = resolved.outline;
      if (resolved.centroid && !out.centroid) out.centroid = resolved.centroid;
      if (resolved.gg) (out.gg ||= []).push(...resolved.gg);
    }
    if (renderer.d25 && out.gg?.length) {
      // 25dRenderer のベース SimpleFill(locked)は QGIS でも描かれるが壁+屋根で
      // 完全に覆われ不可視。Canvas では描画順依存ではみ出すため、生成ジオメトリ
      // の下敷きとして屋根色(translate 生成の塗り)へ差し替える。
      // 2D では生成壁/屋根に覆われ QGIS と同じ見た目になり、押出し経路
      // (Navara 等)では屋根色の建物ボリュームとして機能する
      const roof = [...out.gg].reverse().find(g2 => g2.kind === "fill" && g2.fillParts?.some(fp => fp?.solid));
      const roofSolid = roof?.fillParts?.find(fp => fp?.solid)?.solid;
      out.fillParts = roofSolid ? [{ solid: roofSolid }] : null;
      out.outline = null;
    }
    return qmlSpecHasVisual(out) ? out : null;
  });

  // 地物プロパティからシンボル名の配列を返す(凡例の条件別表示/非表示切替用)
  const namesFor = withLayerVars((props) => {
    const result = renderer.evaluate(props || {});
    return Array.isArray(result) ? result : (result?.names || []);
  });

  const legend = renderer.legend.map(e => {
    const symbol = renderer.symbols.get(e.symbolName);
    let spec = null;
    if (symbol) {
      try { spec = resolveSymbolLayers(symbol, {}, images, warnings); applySymbolAlpha(spec); } catch (err) { spec = null; }
    }
    return { label: e.label, symbolName: e.symbolName, spec };
  });

  // 凡例に載らないシンボル(無ラベル rule・クラスタ中心シンボル等)でも
  // 未対応シンボルレイヤの警告を収集できるよう、compile 時に全シンボルを
  // 一度だけ空属性で解決する(警告プローブ)。解決結果自体は地物ごとの
  // evaluate で属性込みに再評価されるため捨てる
  for (const symbol of renderer.symbols.values()) {
    try { resolveSymbolLayers(symbol, {}, images, warnings); } catch (_) { /* 警告収集のみ */ }
  }
  if (renderer.cluster?.centerSymbol?.layers?.length) {
    try { resolveSymbolLayers(renderer.cluster.centerSymbol, {}, images, warnings); } catch (_) { /* 同上 */ }
  }

  // ---- 属性表示メタデータ(#56) ----
  // <aliases><alias field= name=>、<attributetableconfig><column name= hidden=>、
  // <previewExpression>(表示式)、<mapTip>、<fieldConfiguration> の
  // configurationFlags(HideFromWms/HideFromWfs)を属性パネル/ポップアップ向けに抽出する
  const fields = { alias: {}, hidden: new Set(), order: [], displayExpr: "", mapTip: "", excludeWms: new Set(), excludeWfs: new Set() };
  for (const al of doc.querySelectorAll("aliases > alias")) {
    const f = al.getAttribute("field"), n = al.getAttribute("name");
    if (f && n) fields.alias[f] = n;
  }
  const atc = doc.querySelector("attributetableconfig");
  for (const col of atc?.querySelectorAll("columns > column") || []) {
    const nm = col.getAttribute("name");
    if (!nm || col.getAttribute("type") === "actions") continue;
    fields.order.push(nm);
    if (col.getAttribute("hidden") === "1") fields.hidden.add(nm);
  }
  // QGIS 3.16+ は旧 <excludeAttributesWMS/WFS> を field configurationFlags
  // として QML へ保存する。WMS 側は地物識別(クリック属性)へ、WFS 側は
  // 属性テーブル/データ一覧へ対応させるため分けて保持する
  for (const fel of doc.querySelectorAll("fieldConfiguration > field")) {
    const nm = fel.getAttribute("name");
    if (!nm) continue;
    const flags = String(fel.getAttribute("configurationFlags") || "").toLowerCase();
    if (/(^|[|,;\s])hidefromwms([|,;\s]|$)/.test(flags)) fields.excludeWms.add(nm);
    if (/(^|[|,;\s])hidefromwfs([|,;\s]|$)/.test(flags)) fields.excludeWfs.add(nm);
  }
  // QGIS 3.14 以前の QML 形式。現行 QGIS は保存時に configurationFlags へ移すが、
  // 旧 QML を直接参照するプロジェクトでも同じ意味になるよう読み互換する
  for (const el of doc.querySelectorAll("excludeAttributesWMS > attribute")) {
    if (el.textContent?.trim()) fields.excludeWms.add(el.textContent.trim());
  }
  for (const el of doc.querySelectorAll("excludeAttributesWFS > attribute")) {
    if (el.textContent?.trim()) fields.excludeWfs.add(el.textContent.trim());
  }
  fields.displayExpr = doc.querySelector("previewExpression")?.textContent?.trim() || "";
  // <mapTip enabled="0"> は QGIS で地図チップ無効を示すため無効扱いにする
  const mapTipEl = doc.querySelector("mapTip");
  fields.mapTip = mapTipEl?.getAttribute("enabled") === "0"
    ? "" : (mapTipEl?.textContent?.trim() || "");
  const displayFn = fields.displayExpr ? compileExpr(fields.displayExpr) : null;
  const hasFieldMeta = Object.keys(fields.alias).length > 0 || fields.hidden.size > 0 || fields.order.length > 0 || fields.excludeWms.size > 0 || fields.excludeWfs.size > 0 || !!fields.displayExpr || !!fields.mapTip;
  // ValueMap の逆引き表を属性パネル等へも公開(represent_value と同じ lookup)
  if (Object.keys(valueMaps).length) fields.valueMap = valueMaps;

  // エンジンが装飾を実描画(生成地物展開含む)できる場合、単色近似を前提に
  // した汎用警告は除去する(エンジン未対応の場合のみ残る)
  const capsForWarn = engine ? (QML_ENGINE_CAPS[engine] || {}) : null;
  const decorWarnFiltered = w => {
    const m = String(w).match(/^ラインシンボル (\w+) は一部エンジンで単色近似です$/);
    return !!(capsForWarn && m && QML_DECOR_CAP[m[1]] && capsForWarn[QML_DECOR_CAP[m[1]]]);
  };
  const warnList = [...warnings].filter(w => !decorWarnFiltered(w));

  return {
    evaluate,
    namesFor,
    labelFor: labelFn ? withLayerVars(props => labelFn(props)) : null,
    legend,
    // compile 時点の警告一覧に evaluate() 実行時の追加分(地物属性・DD 依存の
    // 警告)を併せて返すライブビュー。追加分にも同じエンジン除外規則を適用する
    get warnings() {
      const extra = [...warnings].filter(w => !warnList.includes(w) && !decorWarnFiltered(w));
      return extra.length ? warnList.concat(extra) : warnList;
    },
    unsupported: !!renderer.unsupported,
    // symbollevels=1 か。true のとき evaluate() の spec.zRank に最小 pass が入る
    // (Web エンジンではレイヤ単位の完全な cross-feature 順序制御は不可能なため
    //  地物単位の z 順位近似。仕様の限界は qml-coverage 台帳を参照)
    symbolLevels: !!renderer.symbolLevels,
    heatmap: renderer.heatmap || null,
    cluster: renderer.cluster || null,
    // クラスタ中心シンボルがあるとき、件数を @cluster_size 変数へ供給しながら
    // canvas 化するファクトリ。Cesium/OL 等のクラスタバッジ描画で使う
    badgeCanvas: renderer.cluster?.centerSymbol?.layers?.length ? (count) => {
      const prev = exprVarResolver;
      exprVarResolver = name => {
        const vn = String(name ?? "").toLowerCase();
        if (vn === "cluster_size") return count;
        if (vn === "cluster_color" || vn === "cluster_colour") return null;
        return prev ? prev(name) : undefined;
      };
      try {
        const spec = resolveSymbolLayers(renderer.cluster.centerSymbol, {}, images, warnings);
        applySymbolAlpha(spec);
        return spec.markers?.length ? markerLayersToCanvas(spec.markers) : null;
      } finally { exprVarResolver = prev; }
    } : null,
    // pointDisplacement の中心マーカーを GeoJSON 生成地物へ展開するための
    // spec ファクトリ。badgeCanvas と同じく @cluster_size を評価できる
    clusterCenterMarkers: renderer.cluster?.centerSymbol?.layers?.length ? (count) => {
      const prev = exprVarResolver;
      exprVarResolver = name => {
        const vn = String(name ?? "").toLowerCase();
        if (vn === "cluster_size") return count;
        if (vn === "cluster_color" || vn === "cluster_colour") return null;
        return prev ? prev(name) : undefined;
      };
      try {
        const spec = resolveSymbolLayers(renderer.cluster.centerSymbol, {}, images, warnings);
        applySymbolAlpha(spec);
        return spec.markers || null;
      } finally { exprVarResolver = prev; }
    } : null,
    inverted: !!renderer.inverted,
    // 25dRenderer: {height} を保持(Cesium/Navara の押出し近似用)。
    // 高さ/角度はレイヤー変数 qgis_25d_height/qgis_25d_angle で保持される
    // (QGIS Qgs25DRenderer::setLayer の実動作)ので変数値を優先する
    d25: renderer.d25 ? (() => {
      const h = hasLayerVars && layerVars.qgis_25d_height != null
        ? Number(layerVars.qgis_25d_height) : (renderer.d25.height ?? 10);
      // qgis_25d_height はレイヤー CRS 単位(QGIS の2.5D壁高は map units)。
      // Canvas の実データは 4326 度なので、|h|<1 は度とみなし m へ概算換算
      // (0.01°≈1.1km)。メートル系 CRS の通常値(>=1)はそのまま使う
      const heightM = Math.abs(h) < 1 ? h * 111319.9 : h;
      const a = hasLayerVars && layerVars.qgis_25d_angle != null
        ? Number(layerVars.qgis_25d_angle) : 70;
      return { height: h, heightM, angle: a };
    })() : null,
    diagram,
    symbols: renderer.symbols,
    // <customproperties> variableNames/variableValues 由来のレイヤー変数。
    // evaluate/namesFor/labelFor/displayFor 呼び出し中は exprVarScope に積まれ
    // @変数/var() から参照される。QGIS QgsExpressionContextUtils::layerScope 相当
    vars: hasLayerVars ? layerVars : null,
    // ルール別縮尺(scalemin/maxdenom)の一覧。描画側はユニオンで
    // レイヤー制限に使う(ルール切替でレイヤーごと消えないように)
    ruleScales: renderer.ruleScales || null,
    // レイヤー自体の縮尺依存表示(<qgis> ルート属性)。null=縮尺無制限
    layerScale,
    images,
    // 属性表示メタ。displayFor(props) は displayExpression を評価して
    // 地物の表示名を返す(未設定なら null)
    fields: hasFieldMeta ? fields : null,
    displayFor: displayFn ? withLayerVars(props => displayFn(props)) : null,
    // QML 内に @map_scale を含むか。エンジンは縮尺変化時にこのフラグの
    // レイヤだけスタイルを再評価すればよい(パン/全量再描画を避ける)
    usesMapScale: /[@$](?:map_)?scale\b|var\(\s*['"](?:map_)?scale['"]\s*\)/i.test(String(xmlText)),
    // is_layer_visible() を含むか。他レイヤーの登録・表示切替後に
    // スタイル/ラベルの再評価が必要になるため、エンジンはこれをゲートにする
    usesLayerVisibility: /is_layer_visible\s*\(/i.test(String(xmlText)),
    // MarkerLine/HashLine の画面単位間隔はズーム追随再配置が必要。
    // Cesium など座標へ焼き込むエンジンでは縮尺変化時の再適用ゲートに使う
    screenUnitTemplated: /class="(?:MarkerLine|HashLine|HashedLine|ArrowLine|FilledLine)"/i.test(String(xmlText)),
    // @map_scale/@scale DD/式 またはルール別縮尺(scalemin/maxdenom)を含むか。
    // 縮尺変化でシンボル解決が変わるため、エンジンはこれをゲートに
    // ズーム確定後の再評価を行う
    scaleDependent: /[@$](?:map_)?scale\b|var\(\s*['"](?:map_)?scale['"]\s*\)/i.test(String(xmlText))
      || !!(renderer.ruleScales?.some(s => s.min > 0 || s.max > 0))
      || !!(layerScale && (layerScale.minScale > 0 || layerScale.maxScale > 0))
      // *_map_unit_scale が有効値(非ゼロ)かつ MapUnit 系単位のプロパティがある
      // とき、縮尺変化でサイズのクランプが変わるため再評価対象とする
      || (/_map_unit_scale"[^>]*value="(?!3x:0,0,0,0,0,0|0,0)/.test(String(xmlText))
          && /_unit"[^>]*value="(?:MapUnit|MetersInMapUnits)"/.test(String(xmlText))),
  };
}

// <SingleCategoryDiagramRenderer>/<LinearlyInterpolatedDiagramRenderer> +
// <DiagramLayerSettings> → ダイアグラム spec(#108)。renderer-v2 とは独立した
// レイヤ設定として記録される。enabled=0 や属性フィールド無しは未使用とみなす
function parseDiagram(rootEl, warnings) {
  let dr = null;
  const walk = el => {
    if (!el?.children) return;
    for (const c of el.children) {
      if (String(c.tagName).endsWith("DiagramRenderer")) dr = dr || c;
      walk(c);
    }
  };
  walk(rootEl);
  if (!dr) return null;
  const cat = [...dr.children].find(c => c.tagName === "DiagramCategory");
  if (cat && !qgisBool(cat.getAttribute("enabled") ?? "1")) return null;
  const attrs = [...(cat?.children || [])].filter(c => c.tagName === "attribute")
    .map(a => ({
      field: a.getAttribute("field") || "",
      label: a.getAttribute("label") || a.getAttribute("field") || "",
      color: parseQgisColor(a.getAttribute("color"), [0.3, 0.5, 0.8, 1]),
    }))
    .filter(a => a.field);
  if (!attrs.length) return null;
  const sizeUnit = cat?.getAttribute("sizeType") || "MM";
  const bg = parseQgisColor(cat?.getAttribute("backgroundColor"), null);
  if (bg) bg[3] *= Number(cat?.getAttribute("backgroundAlpha") ?? 255) / 255;
  const pen = parseQgisColor(cat?.getAttribute("penColor"), null);
  if (pen) pen[3] *= Number(cat?.getAttribute("penAlpha") ?? 255) / 255;
  const diagram = {
    type: dr.getAttribute("diagramType") || "Pie",
    orientation: cat?.getAttribute("diagramOrientation") || "Up",
    widthPx: sizeToPx(cat?.getAttribute("width") ?? 15, sizeUnit) || 40,
    heightPx: sizeToPx(cat?.getAttribute("height") ?? 15, sizeUnit) || 40,
    barWidthPx: sizeToPx(cat?.getAttribute("barWidth") ?? 5, sizeUnit) || 12,
    bg, pen,
    penWidthPx: sizeToPx(cat?.getAttribute("penWidth") ?? 0, "MM") || 0,
    opacity: alphaAttr(cat?.getAttribute("opacity")),
    attrs,
    // LinearlyInterpolatedDiagramRenderer: 分類属性値でサイズを線形変化(近似)
    scale: dr.tagName === "LinearlyInterpolatedDiagramRenderer" ? {
      attr: cat?.getAttribute("classificationAttributeExpression") || dr.getAttribute("classificationAttributeExpression") || "",
      lo: Number(cat?.getAttribute("lowerValue") ?? dr.getAttribute("lowerValue")) || 0,
      hi: Number(cat?.getAttribute("upperValue") ?? dr.getAttribute("upperValue")) || 0,
      loW: sizeToPx(cat?.getAttribute("lowerWidth") ?? 0, sizeUnit) || 0,
      hiW: sizeToPx(cat?.getAttribute("upperWidth") ?? 0, sizeUnit) || 0,
      loH: sizeToPx(cat?.getAttribute("lowerHeight") ?? 0, sizeUnit) || 0,
      hiH: sizeToPx(cat?.getAttribute("upperHeight") ?? 0, sizeUnit) || 0,
    } : null,
  };
  warnOnce(warnings, `ダイアグラム(${diagram.type})は Canvas 簡易描画です(軸・ラベル・優先度制御は未対応)`);
  return diagram;
}

// SVGFill の埋込 `data` プロパティを data: URI へ変換する。
// QGIS4 は SVG バイト列を hex 文字列として格納する(QByteArray::toHex)。
// 直接書かれた <svg>/base64/data: 形式も後方互換として拾う
function svgFillEmbeddedUri(p) {
  const raw = String(p?.data ?? "").trim();
  if (!raw) return "";
  if (/^[0-9a-fA-F]+$/.test(raw) && raw.length % 2 === 0) {
    let text = "";
    for (let i = 0; i < raw.length; i += 2) text += String.fromCharCode(parseInt(raw.slice(i, i + 2), 16));
    if (/^\s*(?:<\?xml|<svg)/i.test(text)) return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(text);
    return ""; // PNG 等のバイナリ埋込は未対応
  }
  if (/^\s*(?:<\?xml|<svg)/i.test(raw)) return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(raw);
  if (/^iVBOR/.test(raw)) return "data:image/png;base64," + raw;
  if (/^(?:data:|base64,)/i.test(raw)) return raw;
  return "";
}

// QML 内で参照される画像 URL を収集して事前ロードする
function collectImagePaths(el, acc) {
  if (!el) return;
  const cls = el.getAttribute?.("class");
  if (cls === "SvgMarker" || cls === "RasterMarker" || cls === "SVGFill" || cls === "RasterFill" || cls === "AnimatedMarker" || cls === "RasterLine") {
    const props = optionMap(el);
    // 実名(svgFile/imageFile/name)を優先、旧名はフォールバック。
    // SVGFill 埋込 data は data: URI に変換して画像マップのキーと一致させる
    const key = String(props.name ?? props.svgFile ?? props.imageFile ?? props.svgfile ?? props.file ?? props.path ?? "")
      || svgFillEmbeddedUri(props);
    if (key) acc.add(key);
  }
  for (const c of el.children || []) collectImagePaths(c, acc);
}

export async function loadQmlStyle(url, fetchText, engine = null) {
  const text = await fetchText(url);
  // GeometryGenerator を含む QML は式評価の turf.js を先読みする(#64)
  if (/GeometryGenerator|geometryModifier/i.test(String(text))) await ensureTurf();
  const doc = new DOMParser().parseFromString(String(text), "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("QML の XML パースに失敗しました");

  // 画像の事前ロード(相対パスは .qml のディレクトリ基準)
  const pathKeys = new Set();
  collectImagePaths(doc.documentElement, pathKeys);
  const images = new Map();
  await Promise.all([...pathKeys].map(async key => {
    const resolved = resolveResourceUrl(key, url);
    if (!resolved) return;
    let img = null;
    if (/\.svg(\?|#|$)/i.test(key) || /^data:image\/svg/i.test(resolved)) {
      // SVG は param() 再着色を試みる(失敗時は素の画像)
      const markerProps = findMarkerPropsForKey(doc.documentElement, key) || {};
      const fill = parseQgisColor(markerProps.color, null);
      const stroke = parseQgisColor(markerProps.outline_color, null);
      const svgParams = (markerProps.parameters && typeof markerProps.parameters === "object")
        ? { ...markerProps.parameters } : {};
      // outline_width(レイヤ prop)は parameters["outline-width"] が無い場合のフォールバック
      if (svgParams["outline-width"] == null && markerProps.outline_width != null && markerProps.outline_width !== "") {
        const ow = sizeToPx(markerProps.outline_width, markerProps.outline_width_unit || "MM");
        if (ow > 0) svgParams["outline-width"] = ow;
      }
      img = await loadSvgRecolored(resolved, fill, stroke, fetchText,
        Object.keys(svgParams).length ? svgParams : null);
      if (!img) img = await loadImage(resolved);
    } else {
      img = await loadImage(resolved);
    }
    // QGIS の imageCache と同様、読めない画像は "?" 欠損プレースホルダへ
    // 差し替える(課題14)。__kascMissing 印付きで spec 側が警告を出せる
    if (!img) img = missingImagePlaceholder();
    if (img) images.set(key, img);
  }));

  return compileQmlStyle(text, url, images, engine);
}

function findMarkerPropsForKey(el, key) {
  if (!el) return null;
  if (el.tagName === "layer") {
    const props = optionMap(el);
    if (String(props.name ?? props.svgFile ?? props.imageFile ?? props.svgfile ?? props.file ?? "") === key) return props;
  }
  for (const c of el.children || []) {
    const hit = findMarkerPropsForKey(c, key);
    if (hit) return hit;
  }
  return null;
}

// ---------------------------------------------------------------------------
// canvas 生成(マーカー画像・塗りつぶしパターンタイル)
// ---------------------------------------------------------------------------

const canvasCache = new Map();
const CANVAS_CACHE_MAX = 400;

function getCanvas(key, size, draw) {
  let hit = canvasCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.max(Math.ceil(size), 2);
  const ctx = canvas.getContext("2d");
  draw(ctx, canvas.width);
  if (canvasCache.size >= CANVAS_CACHE_MAX) canvasCache.clear();
  canvasCache.set(key, canvas);
  return canvas;
}

// マーカーレイヤ1枚を ctx の原点(中心)へ描く
function drawMarkerLayerTo(ctx, layer) {
  ctx.save();
  ctx.translate(layer.offsetPx?.[0] || 0, layer.offsetPx?.[1] || 0);
  // bakeRotationDeg: canvas へ焼き込む回転(VectorField 等)。billboard/Icon 側の
  // rotationDeg 適用(地物別再回転)と二重にならないよう分離する
  ctx.rotate(((layer.bakeRotationDeg ?? layer.rotationDeg) || 0) * Math.PI / 180);
  ctx.globalAlpha = layer.alpha ?? 1;
  const half = (layer.sizePx || 8) / 2;
  if (layer.kind === "shape") {
    const shapeFn = MARKER_SHAPES[layer.shape] || MARKER_SHAPES.circle;
    ctx.beginPath();
    ctx.save();
    ctx.scale(half, half);
    shapeFn(ctx);
    ctx.restore();
    if (STROKE_ONLY_SHAPES.has(layer.shape)) {
      ctx.strokeStyle = rgbaToCss(layer.stroke || layer.fill || [0, 0, 0, 1]);
      ctx.lineWidth = layer.strokeWidthPx || Math.max(half * 0.3, 1.5);
      ctx.stroke();
    } else {
      if (layer.fill) {
        ctx.fillStyle = rgbaToCss(layer.fill);
        ctx.fill();
      }
      if (layer.stroke && layer.strokeWidthPx > 0) {
        ctx.strokeStyle = rgbaToCss(layer.stroke);
        ctx.lineWidth = layer.strokeWidthPx;
        ctx.lineJoin = layer.strokeJoin || "bevel";
        ctx.lineCap = layer.strokeCap || "butt";
        ctx.stroke();
      }
    }
  } else if (layer.kind === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(0, 0, (layer.widthPx || 8) / 2, (layer.heightPx || 8) / 2, 0, 0, Math.PI * 2);
    if (layer.fill) { ctx.fillStyle = rgbaToCss(layer.fill); ctx.fill(); }
    if (layer.stroke) {
      ctx.strokeStyle = rgbaToCss(layer.stroke);
      ctx.lineWidth = layer.strokeWidthPx || 1;
      ctx.lineJoin = layer.strokeJoin || "bevel";
      ctx.stroke();
    }
  } else if (layer.kind === "image" && layer.image) {
    const img = layer.image;
    const w = layer.sizePx;
    // heightPx(fixedAspectRatio から確定)>aspectRatio(height/width)>
    // 画像固有比 の順で高さを決める
    const h = layer.heightPx
      ?? layer.sizePx * (layer.aspectRatio || ((img.height || 1) / (img.width || 1)));
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
  } else if (layer.kind === "text") {
    ctx.font = `${layer.fontItalic ? "italic " : ""}${layer.fontBold ? "bold " : ""}${Math.round(layer.sizePx || 10)}px ${layer.fontFamily || "sans-serif"}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (layer.stroke) {
      ctx.strokeStyle = rgbaToCss(layer.stroke);
      ctx.lineWidth = layer.strokeWidthPx || 1;
      ctx.strokeText(layer.text, 0, 0);
    }
    ctx.fillStyle = rgbaToCss(layer.fill || [0, 0, 0, 1]);
    ctx.fillText(layer.text, 0, 0);
  } else if (layer.kind === "arrow") {
    // VectorField 用矢印: sizePx の長さで上向き(北)に描き、rotationDeg で回す
    const len = layer.sizePx || 10;
    const w = Math.max(layer.strokeWidthPx || 1, 0.8);
    const head = Math.min(Math.max(len * 0.28, w * 3), len * 0.45);
    ctx.strokeStyle = rgbaToCss(layer.color || [0, 0, 0, 1]);
    ctx.lineWidth = w;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    // 軸(下端→先端手前)
    ctx.moveTo(0, len / 2);
    ctx.lineTo(0, -len / 2 + head * 0.4);
    // 矢じり(先端から斜め後方へ2本)
    ctx.moveTo(-head * 0.5, -len / 2 + head);
    ctx.lineTo(0, -len / 2);
    ctx.lineTo(head * 0.5, -len / 2 + head);
    ctx.stroke();
  }
  ctx.restore();
}

// ペイントエフェクト1段を canvas へ適用する(canvas 全体を変換)
function applyEffectToCanvas(cur, fx) {
  const type = String(fx.type || "drawSource").toLowerCase();
  if (type === "drawsource" || type === "source") return cur;
  const out = document.createElement("canvas");
  out.width = cur.width; out.height = cur.height;
  const ctx = out.getContext("2d");
  const W = cur.width, H = cur.height;
  const col = parseQgisColor(fx.color ?? fx.fill_color ?? fx.glow_color, [1, 0.8, 0, 1]);
  const css = rgbaToCss(withAlpha(col, Number(fx.opacity ?? 1) || 1));
  const blurPx = sizeToPx(fx.blur_level ?? fx.blur_radius ?? 0, fx.blur_unit || "MM");
  const distPx = sizeToPx(fx.offset_distance ?? fx.offset ?? 0, fx.offset_unit || "MM");
  const spreadPx = sizeToPx(fx.spread ?? 0, fx.spread_unit || "MM") || 0;
  const ang = (Number(fx.offset_angle) || 0) * Math.PI / 180;
  switch (type) {
    case "blur":
      ctx.filter = `blur(${Math.max(blurPx, 0.5)}px)`;
      ctx.drawImage(cur, 0, 0);
      break;
    case "dropshadow":
      ctx.shadowColor = css;
      ctx.shadowOffsetX = Math.cos(ang) * distPx;
      ctx.shadowOffsetY = Math.sin(ang) * distPx;
      ctx.shadowBlur = Math.max(blurPx, 0);
      ctx.drawImage(cur, 0, 0);
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      ctx.drawImage(cur, 0, 0);
      break;
    case "glow":
    case "outerglow": {
      ctx.shadowColor = css;
      ctx.shadowBlur = Math.max(blurPx || spreadPx || 4, 1);
      ctx.drawImage(cur, 0, 0);
      ctx.shadowColor = "transparent"; ctx.shadowBlur = 0;
      ctx.drawImage(cur, 0, 0);
      break;
    }
    case "innerglow":
    case "innershadow": {
      // source-in で形状内部へ色を滲ませる近似
      if (type === "innershadow") {
        ctx.shadowOffsetX = Math.cos(ang) * distPx;
        ctx.shadowOffsetY = Math.sin(ang) * distPx;
      }
      ctx.shadowColor = css;
      ctx.shadowBlur = Math.max(blurPx, 1);
      ctx.globalCompositeOperation = "source-in";
      ctx.drawImage(cur, 0, 0);
      ctx.globalCompositeOperation = "destination-over";
      ctx.drawImage(cur, 0, 0);
      break;
    }
    case "colourize":
    case "colorize": {
      ctx.drawImage(cur, 0, 0);
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case "transform": {
      const sx = Number(fx.scale_x ?? 1) || 1;
      const sy = Number(fx.scale_y ?? 1) || 1;
      const rx = Number(fx.reflect_x ?? 0) ? -1 : 1;
      const ry = Number(fx.reflect_y ?? 0) ? -1 : 1;
      const tx = sizeToPx(fx.translate_x ?? 0, fx.translate_unit || "MM");
      const ty = sizeToPx(fx.translate_y ?? 0, fx.translate_unit || "MM");
      const rot = (Number(fx.rotation) || 0) * Math.PI / 180;
      ctx.translate(W / 2 + tx, H / 2 + ty);
      ctx.rotate(rot);
      ctx.scale(sx * rx, sy * ry);
      ctx.drawImage(cur, -W / 2, -H / 2);
      break;
    }
    default:
      ctx.drawImage(cur, 0, 0);
      break;
  }
  return out;
}

// マーカーレイヤ群を1枚の canvas に合成する。返り値 {canvas, anchorY}
// ダイアグラム(#108): 地物属性値から円グラフ/棒グラフの canvas を生成する。
// 値が全て 0/欠損の地物は null(=ダイアグラム非表示)
export function diagramCanvas(diagram, props) {
  const vals = diagram.attrs.map(a => ({ v: Math.max(0, Number(props?.[a.field]) || 0), color: a.color }));
  const total = vals.reduce((s, x) => s + x.v, 0);
  if (!(total > 0)) return null;
  let w = diagram.widthPx, h = diagram.heightPx;
  if (diagram.scale?.attr) {
    const sv = Number(props?.[diagram.scale.attr]);
    if (Number.isFinite(sv) && diagram.scale.hi > diagram.scale.lo) {
      const f = Math.min(1, Math.max(0, (sv - diagram.scale.lo) / (diagram.scale.hi - diagram.scale.lo)));
      w = (diagram.scale.loW || w) + ((diagram.scale.hiW || w) - (diagram.scale.loW || w)) * f;
      h = (diagram.scale.loH || h) + ((diagram.scale.hiH || h) - (diagram.scale.loH || h)) * f;
    }
  }
  const pad = Math.max(diagram.penWidthPx + 2, 3);
  const S = Math.max(Math.ceil(Math.max(w, h)) + pad * 2, 8);
  const key = `dg:${diagram.type}:${Math.round(w)}x${Math.round(h)}:${vals.map(x => x.v).join(",")}:${JSON.stringify(diagram.attrs.map(a => a.color))}`;
  return getCanvas(key, S, (ctx) => {
    ctx.globalAlpha = diagram.opacity;
    if (diagram.type === "Histogram") {
      const max = Math.max(...vals.map(x => x.v), 1e-9);
      const bw = diagram.barWidthPx;
      const totalW = vals.length * bw;
      const x0 = (S - totalW) / 2, yBase = S - pad;
      if (diagram.bg && diagram.bg[3] > 0) { ctx.fillStyle = rgbaToCss(diagram.bg); ctx.fillRect(x0, pad, totalW, h); }
      vals.forEach((x, i) => {
        const bh = Math.max((x.v / max) * h, x.v > 0 ? 1 : 0);
        ctx.fillStyle = rgbaToCss(x.color);
        ctx.fillRect(x0 + i * bw, yBase - bh, Math.max(bw - 0.5, 1), bh);
      });
      return;
    }
    // Pie(既定): 北(12時)から時計回りに各スライス
    const r = Math.max((Math.min(w, h) || S - pad * 2) / 2, 1);
    const cx = S / 2, cy = S / 2;
    if (diagram.bg && diagram.bg[3] > 0) {
      ctx.fillStyle = rgbaToCss(diagram.bg);
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    }
    let a0 = -Math.PI / 2;
    for (const x of vals) {
      if (!(x.v > 0)) continue;
      const a1 = a0 + (x.v / total) * Math.PI * 2;
      ctx.fillStyle = rgbaToCss(x.color);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a0, a1); ctx.closePath(); ctx.fill();
      a0 = a1;
    }
    if (diagram.pen && diagram.penWidthPx > 0) {
      ctx.strokeStyle = rgbaToCss(diagram.pen);
      ctx.lineWidth = diagram.penWidthPx;
      ctx.beginPath(); ctx.arc(cx, cy, r - diagram.penWidthPx / 2, 0, Math.PI * 2); ctx.stroke();
    }
  });
}

export function markerLayersToCanvas(markerLayers) {
  // 画像矩形・回転・offset/anchor 込みで必要半径を取る。従来は sizePx(幅)
  // だけを見ていたため、fixedAspectRatio で縦長になった画像や大きい
  // オフセットが canvas 端で欠けていた
  const halfExtent = m => {
    const w = m.widthPx || m.sizePx || 8;
    const h = m.heightPx || m.sizePx || w;
    const rot = ((m.bakeRotationDeg ?? m.rotationDeg) || 0) * Math.PI / 180;
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    const rw = w * c + h * s, rh = w * s + h * c;
    const ox = m.offsetPx?.[0] || 0, oy = m.offsetPx?.[1] || 0;
    return Math.max(Math.abs(ox) + rw / 2, Math.abs(oy) + rh / 2, 2);
  };
  const pad = Math.max(...markerLayers.map(m => (m.strokeWidthPx || 0) + 2), 2);
  const size = Math.ceil(Math.max(...markerLayers.map(m => halfExtent(m) + pad), 4) * 2);
  const key = `mk:${JSON.stringify(markerLayers.map(m => ({ ...m, image: m.image ? (m.image.src || "img") : undefined })))}`;
  const canvas = getCanvas(key, size, (ctx, W) => {
    for (const layer of markerLayers) {
      ctx.save();
      if (layer.blend) ctx.globalCompositeOperation = layer.blend;
      if (layer.effects?.length) {
        // エフェクト付きレイヤは単独 canvas に描いてからエフェクトを通す
        const tmp = document.createElement("canvas");
        tmp.width = tmp.height = size;
        const tctx = tmp.getContext("2d");
        tctx.translate(size / 2, size / 2);
        drawMarkerLayerTo(tctx, layer);
        const fxCanvas = layer.effects.reduce((c, fx) => applyEffectToCanvas(c, fx), tmp);
        ctx.drawImage(fxCanvas, 0, 0);
      } else {
        ctx.translate(W / 2, W / 2);
        drawMarkerLayerTo(ctx, layer);
      }
      ctx.restore();
    }
  });
  return canvas;
}

// ShapeburstFill 用: ポリゴン形状そのものから距離場を作り、
// 縁=color1 → 内部最大距離=color2 の放射シェーディング画像を返す。
// polygons は GeoJSON 風に [polygon][ring][point] の3段配列(座標系は線形なら任意)。
// 返り値は地物 bbox 全体へ伸ばして使う透明マスク付き canvas。useWholeShape の
// 正規化は距離の比なので、均一スケール変換(ズーム)には依存しない。
// opts.mpp は「入力座標単位/画面 px」(Web メルカトル投影座標なら m/px の
// 解像度)。useWholeShape=false の max_distance・blur_radius は画面 px 指定の
// ため、mpp が渡ると描画解像度基準の幅へ追随する(未指定は従来の画像px近似)。
export function shapeburstDistanceCanvas(polygons, gradient, { maxSize = 256, mpp = 0 } = {}) {
  try {
    const srcPolys = (polygons || [])
      .map(poly => (poly || []).map(ring => (ring || []).filter(pt => Array.isArray(pt) && pt.length >= 2)).filter(r => r.length >= 3))
      .filter(poly => poly.length && poly[0]?.length >= 3);
    if (!srcPolys.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const poly of srcPolys) for (const ring of poly) for (const pt of ring) {
      minX = Math.min(minX, pt[0]); maxX = Math.max(maxX, pt[0]);
      minY = Math.min(minY, pt[1]); maxY = Math.max(maxY, pt[1]);
    }
    const uw = maxX - minX, uh = maxY - minY;
    if (!(uw > 0) || !(uh > 0)) return null;
    // 複雑なポリゴンでは canvas rasterize と後段マスク生成のコストが増えるため、
    // 辺数に応じて距離場の解像度を下げる
    let segCount = 0;
    for (const poly of srcPolys) for (const ring of poly) segCount += Math.max(ring.length - 1, 1);
    const budgetScale = Math.min(1, Math.sqrt(9e6 / Math.max(maxSize * maxSize * Math.max(segCount, 1), 1)));
    const size = Math.max(96, Math.round(maxSize * budgetScale));
    const aspect = uw / uh;
    const W = aspect >= 1 ? size : Math.max(32, Math.round(size * aspect));
    const H = aspect >= 1 ? Math.max(32, Math.round(size / aspect)) : size;
    const xpx = x => (x - minX) / uw * W;
    const ypx = y => (maxY - y) / uh * H; // 地理/投影座標(y上向き) → 画像(y下向き)
    const polys = srcPolys.map(poly => poly.map(ring => ring.map(pt => [xpx(pt[0]), ypx(pt[1])])));
    // QGIS は bbox の外側に sideBuffer を持つ画像で DT を計算する。
    // bbox いっぱいの矩形では画像内に外部(距離0)画素が無く DT が不定になるため、
    // 同じ margin を付け、着色・ブラー後に bbox 部分だけを切り出す
    const blur = Math.max(Number(gradient?.blurRadiusPx) || 0, 0);
    const margin = Math.max(4, Math.ceil(4 + (blur + 2) * 4));
    const Wi = W + margin * 2, Hi = H + margin * 2;
    const polysDt = polys.map(poly => poly.map(ring => ring.map(pt => [pt[0] + margin, pt[1] + margin])));
    // QGIS と同じく、まずポリゴンを白黒画像へラスタライズし、
    // Felzenszwalb の1次元 squared distance transform を列→行へ適用する。
    // 画素×辺の包含判定をせず canvas rasterizer に任せるため、複雑なポリゴンでも
    // 前処理は頂点数にほぼ比例し DT 本体は O(WH) に近い
    const ignoreRings = !!gradient?.ignoreRings;
    const bin = document.createElement("canvas");
    bin.width = Wi; bin.height = Hi;
    const bctx = bin.getContext("2d", { willReadFrequently: true });
    bctx.fillStyle = "#000";
    bctx.fillRect(0, 0, Wi, Hi);
    bctx.fillStyle = "#fff";
    bctx.beginPath();
    for (const poly of polysDt) {
      const rings = ignoreRings ? poly.slice(0, 1) : poly;
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
          if (i) bctx.lineTo(ring[i][0], ring[i][1]); else bctx.moveTo(ring[i][0], ring[i][1]);
        }
        bctx.closePath();
      }
    }
    bctx.fill("evenodd");
    const binData = bctx.getImageData(0, 0, Wi, Hi).data;
    const distances = new Float64Array(Wi * Hi);
    for (let i = 0; i < Wi * Hi; i++) {
      // QGIS は qRed==0 を外部(距離0)、それ以外を内部とみなす。
      // Infinity だと Inf-Inf=NaN になるため、有限の大値を使う
      distances[i] = binData[i * 4] !== 0 ? 1e20 : 0;
    }
    // distanceTransform1d/2d は qgsfillsymbollayer.cpp の移植。
    // 入力は内部=有限の大値・外部=0、出力は最近傍外部画素までの二乗距離
    const dt1d = (f, n, v, z, d) => {
      const INF_DT = 1e20;
      let k = 0;
      v[0] = 0;
      z[0] = -INF_DT;
      z[1] = INF_DT;
      for (let q = 1; q < n; q++) {
        let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (s <= z[k]) {
          k--;
          s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        }
        k++;
        v[k] = q;
        z[k] = s;
        z[k + 1] = INF_DT;
      }
      k = 0;
      for (let q = 0; q < n; q++) {
        while (z[k + 1] < q) k++;
        d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
      }
    };
    const maxDim = Math.max(Wi, Hi);
    const df = new Float64Array(maxDim);
    const dd = new Float64Array(maxDim);
    const dz = new Float64Array(maxDim + 1);
    const dv = new Int32Array(maxDim);
    for (let x = 0; x < Wi; x++) {
      for (let y = 0; y < Hi; y++) df[y] = distances[x + y * Wi];
      dt1d(df, Hi, dv, dz, dd);
      for (let y = 0; y < Hi; y++) distances[x + y * Wi] = dd[y];
    }
    for (let y = 0; y < Hi; y++) {
      for (let x = 0; x < Wi; x++) df[x] = distances[x + y * Wi];
      dt1d(df, Wi, dv, dz, dd);
      for (let x = 0; x < Wi; x++) distances[x + y * Wi] = dd[x];
    }
    let maxD = 0;
    for (let i = 0; i < Wi * Hi; i++) {
      distances[i] = Math.sqrt(Math.max(distances[i], 0));
      if (distances[i] > maxD) maxD = distances[i];
    }
    // 1画面pxあたりの画像px数。画像は地物 bbox(画面では uw/mpp px)へ伸縮
    // されるため、mpp(座標単位/画面px)から max_distance・blur_radius の
    // 画面pxを画像pxへ換算できる。mpp 未指定時は従来の画像px近似を維持する
    const imgPxPerScreenPx = mpp > 0 && uw > 0 ? mpp * W / uw : 0;
    // useWholeShape=false の maxDistance は画面 px。ここで作る画像は bbox へ
    // 伸縮されるため正確な画面 px は描画側依存だが、画像ピクセルへ近似換算する
    const normD = gradient?.useWholeShape
      ? Math.max(maxD, 1e-9)
      : Math.max(imgPxPerScreenPx > 0 ? (Number(gradient?.maxDistancePx) || 0) * imgPxPerScreenPx : Number(gradient?.maxDistancePx) || 0, 1e-9);
    const c1 = gradient?.color1 || [0.5, 0.5, 0.5, 1];
    const c2 = gradient?.color2 || [1, 1, 1, 1];
    const padded = document.createElement("canvas");
    padded.width = Wi; padded.height = Hi;
    const pctx = padded.getContext("2d", { willReadFrequently: true });
    const im = pctx.createImageData(Wi, Hi);
    for (let i = 0; i < Wi * Hi; i++) {
      // 外部・穴は距離0(=縁色)のままにする。QGIS もブラー後に alpha で抜くまで
      // 外部を縁色として保持し、縁へ透明黒が滲まないようにしている
      const t = Math.max(0, Math.min(1, distances[i] / normD));
      const o = i * 4;
      for (let k = 0; k < 3; k++) im.data[o + k] = Math.round((c1[k] + (c2[k] - c1[k]) * t) * 255);
      im.data[o + 3] = Math.round((c1[3] + (c2[3] - c1[3]) * t) * 255);
    }
    pctx.putImageData(im, 0, 0);
    if (blur > 0 && "filter" in pctx) {
      const bp = Math.max(imgPxPerScreenPx > 0 ? blur * imgPxPerScreenPx : blur * Math.max(W, H) / 256, 0.5);
      const tmp = document.createElement("canvas");
      tmp.width = Wi; tmp.height = Hi;
      const tc = tmp.getContext("2d");
      tc.drawImage(padded, 0, 0);
      pctx.save();
      pctx.clearRect(0, 0, Wi, Hi);
      pctx.filter = `blur(${bp}px)`;
      pctx.drawImage(tmp, 0, 0);
      pctx.filter = "none";
      pctx.restore();
    }
    // margin 付きの計算画像から、描画側へ渡す bbox 丁度の画像を切り出す
    const work = document.createElement("canvas");
    work.width = W; work.height = H;
    const wctx = work.getContext("2d", { willReadFrequently: true });
    wctx.drawImage(padded, -margin, -margin);
    // 最後に実ポリゴン外形(穴込み)で alpha を抜く。距離場自体は
    // ignoreRings=1 の時に穴を無視するが、見え方の穴は QGIS と同じく残す
    const mask = document.createElement("canvas");
    mask.width = W; mask.height = H;
    const mctx = mask.getContext("2d");
    mctx.fillStyle = "#fff";
    mctx.beginPath();
    for (const poly of polys) {
      for (const ring of poly) {
        for (let i = 0; i < ring.length; i++) {
          if (i) mctx.lineTo(ring[i][0], ring[i][1]); else mctx.moveTo(ring[i][0], ring[i][1]);
        }
        mctx.closePath();
      }
    }
    mctx.fill("evenodd");
    wctx.save();
    wctx.globalCompositeOperation = "destination-in";
    wctx.drawImage(mask, 0, 0);
    wctx.restore();
    return work;
  } catch (_) {
    return null;
  }
}

// GeoJSON lon/lat ポリゴンを Web メルカトル相当の線形座標へ射影する。
// shapeburstDistanceCanvas は等方な平面距離を前提とするため、緯度経度を
// そのまま渡すと縦横の実距離比が崩れる。4326 入力用の薄い変換。
export function projectPolysWebMercator(polygons) {
  const R = 6378137;
  const project = pt => {
    const lon = Number(pt[0]) * Math.PI / 180;
    const lat = Math.max(-85.05112878, Math.min(85.05112878, Number(pt[1]))) * Math.PI / 180;
    return [R * lon, R * Math.log(Math.tan(Math.PI / 4 + lat / 2))];
  };
  return (polygons || []).map(poly => (poly || []).map(ring => (ring || []).map(project)));
}

// 塗りつぶしパターンを1枚のタイル canvas に合成する。
// {canvas, tileMeters} を返す。全パートが solid のみなら null(単色描画に分岐)
export function fillPartsToTile(fillParts, { includeRandom = true, aspect = 1 } = {}) {
  const patterns = fillParts.filter(pt => pt.hatch || pt.linePattern || (pt.pointPattern && (includeRandom || !pt.pointPattern.random)) || pt.imagePattern || pt.gradient);
  const solids = fillParts.filter(pt => pt.solid);
  const solidBase = solids.length ? solids[solids.length - 1].solid : null;
  if (!patterns.length) return { solidBase, tile: null, tileMeters: 0 };

  // 斜めハッチ/線パターンを正方形タイルで継ぎ目無く反復するには、
  // タイル辺の平行移動が線格子の周期と一致する必要がある。角度θの線では
  // W·cosθ と W·sinθ がともに spacing の整数倍になる W が必要(45°なら
  // W≈spacing·√2)。spacing そのものをタイル幅にすると斜線がタイル境界で
  // 寸断され、点線/破片のように見えるため、128px 以内で最も大きい近似的な
  // 周期タイル幅を求める
  const periodicPitch = (spacing, deg) => {
    const sp = Math.max(spacing || 4, 2);
    const th = ((Number(deg) || 0) % 90 + 90) % 90;
    if (th < 0.5 || th > 89.5) return sp;
    const rad = th * Math.PI / 180;
    const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
    let best = null;
    const maxA = Math.max(1, Math.min(32, Math.floor(128 * cos / sp)));
    for (let a = 1; a <= maxA; a++) {
      const b = Math.max(1, Math.round(a * Math.tan(rad)));
      if (b > 32) continue;
      const err = Math.abs(Math.atan2(b, a) - rad);
      const w = sp * a / Math.max(cos, 1e-6);
      if (w > 128) continue;
      const cand = { err, w, a };
      if (!best || cand.err < best.err - 1e-9 ||
        (Math.abs(cand.err - best.err) < 1e-9 && cand.w > best.w)) best = cand;
    }
    // 角度を厳密に有理数近似できない場合でも、大きいタイルで継ぎ目回数を減らす
    return best ? best.w : Math.min(sp * 6, 128);
  };
  const hatchPitch = h => Math.max(...(h.angles || [0]).map(a => periodicPitch(h.spacingPx, a)));
  // PointPattern は x/y 両方向でタイル一周が spacing の整数倍にならないと
  // 継ぎ目で半欠けする。128px 以内で最も周期誤差の小さい正方形幅を選ぶ
  // (千鳥 displacement は2行で1周期)
  const pointPatternPitch = pp => {
    const sx = Math.max(pp.spacingX || 4, 2), sy = Math.max(pp.spacingY || 4, 2);
    if (pp.angleDeg) return periodicPitch(Math.max(sx, sy), pp.angleDeg);
    const perY = sy * ((pp.dispX || pp.dispY) ? 2 : 1);
    const errTo = (w, s) => Math.abs(w / s - Math.round(w / s)) * s;
    let bestW = Math.max(sx, perY), bestErr = Infinity;
    for (let w = 8; w <= 128; w++) {
      const err = errTo(w, sx) + errTo(w, perY);
      if (err < bestErr - 1e-9 || (Math.abs(err - bestErr) < 1e-9 && w > bestW)) { bestErr = err; bestW = w; }
    }
    return bestW;
  };
  const maxSpacing = Math.max(...patterns.map(pt =>
    pt.hatch ? hatchPitch(pt.hatch) : pt.linePattern ? periodicPitch(pt.linePattern.spacingPx, pt.linePattern.angleDeg) : pt.pointPattern ? pointPatternPitch(pt.pointPattern) : pt.imagePattern ? pt.imagePattern.widthPx : 32), 8);
  // GradientFill/ShapeburstFill は反復タイルではなく地物 bbox 全体へ
  // 1枚伸ばす塗り。32px タイルで反復すると同心円/縞の繰返しに化けるため、
  // 勾配系は高解像度の1枚タイルとして生成する(描画側は repeat=1 または
  // bbox 相当の大きさとして使う)。その他の周期性パターンは従来通り小型タイル
  const hasFeatureGradient = patterns.some(pt => pt.gradient);
  const tilePx = hasFeatureGradient ? 512 : Math.min(Math.max(Math.ceil(maxSpacing), 8), 128);
  const key = `ft:${tilePx}:${Number(aspect).toFixed(4)}:${JSON.stringify(fillParts.map(pt => ({ ...pt, imagePattern: pt.imagePattern ? { w: pt.imagePattern.widthPx, src: pt.imagePattern.image.src } : undefined, pointPattern: pt.pointPattern ? { sx: pt.pointPattern.spacingX, sy: pt.pointPattern.spacingY, n: pt.pointPattern.markers.length, a: pt.pointPattern.angleDeg, sd: pt.pointPattern.seed } : undefined })))}`;
  const canvas = getCanvas(key, tilePx, (ctx, W) => {
    if (solidBase) {
      ctx.fillStyle = rgbaToCss(solidBase);
      ctx.fillRect(0, 0, W, W);
    }
    // 決定論的ランダム(seed 付き)で random_deviation のずらしを再現する
    const seededRand = (seed, i) => {
      let x = Math.sin((seed + i) * 12.9898) * 43758.5453;
      return x - Math.floor(x); // 0..1
    };
    for (const pt of patterns) {
      ctx.save();
      if (pt.blend) ctx.globalCompositeOperation = pt.blend;
      if (pt.alphaMul != null) ctx.globalAlpha *= pt.alphaMul;
      // offset/offset_unit(全 fill レイヤ共通): パターン原点のずらし
      if (pt.offsetPx) ctx.translate(pt.offsetPx[0] || 0, pt.offsetPx[1] || 0);
      if (pt.hatch) {
        drawHatch(ctx, W, pt.hatch.angles, pt.hatch.spacingPx, pt.hatch.color);
      } else if (pt.linePattern) {
        drawHatch(ctx, W, [pt.linePattern.angleDeg], pt.linePattern.spacingPx, pt.linePattern.color, pt.linePattern.widthPx);
      } else if (pt.pointPattern) {
        const { markers, spacingX, spacingY, dispX = 0, dispY = 0, offX = 0, offY = 0,
          angleDeg = 0, seed = 0, randDevX = 0, randDevY = 0 } = pt.pointPattern;
        const stamp = markerLayersToCanvas(markers);
        const stepX = Math.max(spacingX, 4), stepY = Math.max(spacingY, 4);
        // 点中心がタイル境界に乗ると、整数pxへ丸められたタイル幅との誤差で
        // 継ぎ目に欠けた円・短い破片が出る。半間隔ずらして境界上の描画を避ける
        // (繰り返しパターンの位相はずれるが、継ぎ目のartifactより視覚差が小さい)
        const phaseX = stepX / 2, phaseY = stepY / 2;
        if (angleDeg) { ctx.translate(W / 2, W / 2); ctx.rotate(angleDeg * Math.PI / 180); ctx.translate(-W / 2, -W / 2); }
        let i = 0;
        const rows = Math.max(1, Math.round(W / stepY));
        for (let row = 0; row < rows; row++) {
          const y = phaseY + offY + row * stepY + (row % 2 ? (dispY || 0) : 0);
          const shift = row % 2 ? (dispX || 0) : 0;
          let x0 = phaseX + offX + shift;
          x0 -= Math.floor(x0 / stepX) * stepX;
          for (let x = x0; x < W; x += stepX, i++) {
            // random_deviation: seed 連動の決定論的ずらし(タイル再生成で不変)
            const dx = randDevX ? (seededRand(seed, i * 2) - 0.5) * 2 * randDevX : 0;
            const dy = randDevY ? (seededRand(seed, i * 2 + 1) - 0.5) * 2 * randDevY : 0;
            for (const ox of [-W, 0, W]) for (const oy of [-W, 0, W]) {
              ctx.drawImage(stamp, x + ox + dx - stamp.width / 2, y + oy + dy - stamp.height / 2);
            }
          }
        }
      } else if (pt.imagePattern && pt.imagePattern.image) {
        const img = pt.imagePattern.image;
        const w = pt.imagePattern.widthPx;
        const h = pt.imagePattern.heightPx || w * (img.height / (img.width || 1) || 1);
        if (pt.imagePattern.angleDeg) { ctx.translate(W / 2, W / 2); ctx.rotate(pt.imagePattern.angleDeg * Math.PI / 180); ctx.translate(-W / 2, -W / 2); }
        if (pt.imagePattern.alpha != null && pt.imagePattern.alpha < 1) ctx.globalAlpha *= pt.imagePattern.alpha;
        for (let y = 0; y < W + h; y += h) {
          for (let x = 0; x < W + w; x += w) {
            ctx.drawImage(img, x, y, w, h);
          }
        }
      } else if (pt.gradient) {
        const a = (pt.gradient.angleDeg || 0) * Math.PI / 180;
        // QGIS の reference_point1/2 は地物 bbox 正規化座標(0..1)。
        // タイル近似ではタイル全体を bbox とみなして端点へ写像する。
        // 数値 enum は resolveFillLayerBase で linear/radial/conical へ正規化済み
        const parseRef = (v, def) => {
          const m = String(v ?? "").split(",").map(Number);
          return (m.length >= 2 && m.every(Number.isFinite)) ? [m[0], m[1]] : def;
        };
        const refPt1 = parseRef(pt.gradient.ref1, [0.5, 0]);
        const refPt2 = parseRef(pt.gradient.ref2, [0.5, 1]);
        const rot = (x, y) => {
          if (!a) return [x, y];
          const cx = W / 2, cy = W / 2, ca = Math.cos(a), sa = Math.sin(a);
          return [cx + (x - cx) * ca - (y - cy) * sa, cy + (x - cx) * sa + (y - cy) * ca];
        };
        const [x1, y1] = rot(refPt1[0] * W, refPt1[1] * W);
        const [x2, y2] = rot(refPt2[0] * W, refPt2[1] * W);
        let g;
        if (pt.gradient.shapeburst) {
          // ShapeburstFill は「縁からの距離」に応じた距離場。円形 radial だと
          // 矩形ポリゴンで中央が丸く潰れるため、タイル四辺からの最短距離を
          // 直接ラスタライズする。aspect は描画先 bbox の幅/高さで、長方形では
          // 短辺方向に支配された中央稜線ができる(QGIS と同じ見え方)
          const asp = Math.max(Number(aspect) || 1, 1e-6);
          const im = ctx.createImageData(W, W);
          const cc1 = pt.gradient.color1, cc2 = pt.gradient.color2;
          const maxD = Math.max(Math.min(W * asp, W) / 2, 1e-6);
          for (let yy = 0; yy < W; yy++) {
            for (let xx = 0; xx < W; xx++) {
              const dx = Math.min(xx + 0.5, W - xx - 0.5) * asp;
              const dy = Math.min(yy + 0.5, W - yy - 0.5);
              const t = Math.max(0, Math.min(1, Math.min(dx, dy) / maxD));
              const o = (yy * W + xx) * 4;
              for (let k = 0; k < 3; k++) im.data[o + k] = Math.round((cc1[k] + (cc2[k] - cc1[k]) * t) * 255);
              im.data[o + 3] = Math.round((cc1[3] + (cc2[3] - cc1[3]) * t) * 255);
            }
          }
          ctx.putImageData(im, 0, 0);
          // QGIS は距離場へ blur_radius(画面 px)を掛けてからポリゴン alpha で
          //  clipped する。ここでは 512px タイルを地物 bbox へ伸ばすため、
          // 画面 px をタイル px へ換算する必要がある。ズーム非追従のタイル
          // 近似では代表地物幅 128px を仮定し、radius4mm(約15px)が
          // 角を丸めた QGIS らしい中心部になるよう比例させる
          const blurCssPx = Math.max(Number(pt.gradient.blurRadiusPx) || 0, 0);
          if (blurCssPx > 0) {
            const bp = Math.max(blurCssPx * W / 128, 1);
            // タイル境界では透明黒が滲むとポリゴン縁だけ白っぽくなる。
            // QGIS はブラー時の画像外側も距離0=color1 なので、color1 で
            // パディングした一時キャンバスをブラーして中央を切り出す
            const pad = Math.max(Math.ceil(bp * 3 + 2), 4);
            const src = document.createElement("canvas");
            src.width = src.height = W + pad * 2;
            const sc = src.getContext("2d");
            sc.fillStyle = rgbaToCss(cc1);
            sc.fillRect(0, 0, src.width, src.height);
            sc.drawImage(ctx.canvas, pad, pad);
            ctx.save();
            ctx.clearRect(0, 0, W, W);
            if ("filter" in ctx) {
              ctx.filter = `blur(${bp}px)`;
              ctx.drawImage(src, -pad, -pad);
              ctx.filter = "none";
            } else {
              // filter 非対応環境では簡易ボックスブラー(2パス)で近似
              const tmp = document.createElement("canvas");
              tmp.width = tmp.height = W;
              const tc = tmp.getContext("2d");
              tc.drawImage(src, -pad, -pad);
              const r = Math.max(Math.round(bp / 2), 1);
              for (const pass of [0, 1]) {
                const id = tc.getImageData(0, 0, W, W);
                const od = tc.createImageData(W, W);
                for (let yy = 0; yy < W; yy++) for (let xx = 0; xx < W; xx++) {
                  const acc = [0, 0, 0, 0]; let n = 0;
                  for (let k = -r; k <= r; k++) {
                    const x2 = pass ? xx + k : xx, y2 = pass ? yy : yy + k;
                    if (x2 < 0 || x2 >= W || y2 < 0 || y2 >= W) continue;
                    const oo = (y2 * W + x2) * 4;
                    for (let c = 0; c < 4; c++) acc[c] += id.data[oo + c];
                    n++;
                  }
                  const oo = (yy * W + xx) * 4;
                  for (let c = 0; c < 4; c++) od.data[oo + c] = acc[c] / Math.max(n, 1);
                }
                tc.putImageData(od, 0, 0);
              }
              ctx.drawImage(tmp, 0, 0);
            }
            ctx.restore();
          }
          ctx.restore();
          continue;
        } else if (pt.gradient.type === "radial" || pt.gradient.type === "conical") {
          // radial は reference_point1 を中心、ref1→ref2 距離を半径とする
          // QGIS 近似。conical も canvas 放射グラデーションへ倒す
          const rad = Math.max(Math.hypot(x2 - x1, y2 - y1), W / 4, 1);
          g = ctx.createRadialGradient(x1, y1, 0, x1, y1, rad);
        } else {
          g = ctx.createLinearGradient(x1, y1, x2, y2);
        }
        const steps = pt.gradient.discrete && pt.gradient.steps > 1 ? Math.min(pt.gradient.steps, 32) : 0;
        const c1 = rgbaToCss(pt.gradient.color1), c2 = rgbaToCss(pt.gradient.color2);
        const [r1, g1, b1, a1] = pt.gradient.color1, [r2, g2, b2, a2] = pt.gradient.color2;
        const lerp = (t) => rgbaToCss([r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t, a1 + (a2 - a1) * t]);
        if (steps) {
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            g.addColorStop(t, lerp(Math.floor(t * steps) / steps));
          }
        } else if (pt.gradient.shapeburst) {
          g.addColorStop(0, c2);
          g.addColorStop(1, c1);
        } else {
          g.addColorStop(0, c1);
          g.addColorStop(1, c2);
        }
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, W);
      }
      ctx.restore();
    }
  });
  return { solidBase, tile: canvas, tileMeters: tilePx * METERS_PER_PX };
}

// --- ラベル spec → canvas ラスタライザ ---
// bufferNoFill(中空ハロー)・背景・影を含む実描画が必要な経路用。
// 返り値: {canvas, anchorX, anchorY}(0..1)。中心アンカー基準で offset は消費側が扱う
export function qmlLabelCanvas(spec) {
  const text = String(spec?.text ?? "");
  if (!text.trim()) return null;
  const font = spec.fontCss || `${Math.max(spec.sizePx || 12, 6)}px sans-serif`;
  const halo = spec.halo;
  const haloW = halo ? Math.max(Number(halo.widthPx) || 1, 1) : 0;
  const bg = spec.background;
  const padX = (bg ? (bg.padPx?.[0] ?? 2) : 0) + 2;
  const padY = (bg ? (bg.padPx?.[1] ?? 2) : 0) + 2;
  const lines = text.split("\n");
  const lineH = (spec.sizePx || 12) * (spec.lineHeightFactor || 1) * 1.15;
  const meas = document.createElement("canvas").getContext("2d");
  meas.font = font;
  let textW = 0;
  for (const ln of lines) textW = Math.max(textW, meas.measureText(ln).width);
  if (spec.letterSpacingPx) textW += spec.letterSpacingPx * Math.max(...lines.map(l => [...l].length - 1), 0);
  const W = Math.ceil(textW + haloW * 2 + padX * 2) | 0;
  const H = Math.ceil(lines.length * lineH + haloW * 2 + padY * 2) | 0;
  const cv = document.createElement("canvas");
  cv.width = Math.max(W, 2); cv.height = Math.max(H, 2);
  const ctx = cv.getContext("2d");
  const cx = cv.width / 2;
  const y0 = haloW + padY + lineH / 2;

  // 背景(rect/ellipse)。回転は近似で無視(消費側の回転で代替)
  if (bg?.fill) {
    ctx.save();
    ctx.fillStyle = rgbaToCss(bg.fill);
    if (bg.type === "ellipse" || bg.type === "circle") {
      ctx.beginPath();
      ctx.ellipse(cx, cv.height / 2, (cv.width - haloW * 2) / 2, (cv.height - haloW * 2) / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const r = bg.radiusPx || 0;
      ctx.beginPath();
      if (r && ctx.roundRect) ctx.roundRect(1, 1, cv.width - 2, cv.height - 2, r);
      else ctx.rect(0, 0, cv.width, cv.height);
      ctx.fill();
      if (bg.stroke) { ctx.strokeStyle = rgbaToCss(bg.stroke); ctx.lineWidth = Math.max(bg.strokeWidthPx || 1, 1); ctx.stroke(); }
    }
    ctx.restore();
  }

  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const each = fn => lines.forEach((ln, i) => fn(ln, cx, y0 + i * lineH, i));

  // ドロップシャドウ(先に描く)
  if (spec.shadow) {
    ctx.save();
    ctx.fillStyle = rgbaToCss(spec.shadow.color);
    each((ln, x, y) => ctx.fillText(ln, x + spec.shadow.offsetPx[0], y + spec.shadow.offsetPx[1]));
    ctx.restore();
  }

  // ハロー。noFill(中空)は別canvasに描いてからグリフ内側をくり抜く
  if (halo) {
    ctx.lineWidth = haloW * 2;
    ctx.lineJoin = "round";
    ctx.strokeStyle = rgbaToCss(halo.color);
    if (halo.noFill) {
      const oc = document.createElement("canvas");
      oc.width = cv.width; oc.height = cv.height;
      const oc2 = oc.getContext("2d");
      oc2.font = font; oc2.textAlign = "center"; oc2.textBaseline = "middle";
      oc2.lineWidth = haloW * 2; oc2.lineJoin = "round"; oc2.strokeStyle = rgbaToCss(halo.color);
      each((ln, x, y) => oc2.strokeText(ln, x, y));
      oc2.globalCompositeOperation = "destination-out";
      oc2.fillStyle = "#000";
      each((ln, x, y) => oc2.fillText(ln, x, y));
      ctx.drawImage(oc, 0, 0);
    } else {
      each((ln, x, y) => ctx.strokeText(ln, x, y));
    }
  }

  // 本文(下線・取り消し線込み)
  ctx.fillStyle = rgbaToCss(spec.fill);
  each((ln, x, y) => ctx.fillText(ln, x, y));
  if (spec.underline || spec.strikeout) {
    ctx.strokeStyle = rgbaToCss(spec.fill);
    ctx.lineWidth = Math.max((spec.sizePx || 12) / 12, 1);
    const uw = textW / 2;
    each((ln, x, y) => {
      ctx.beginPath();
      const yy = y + (spec.underline ? lineH * 0.42 : lineH * 0.05);
      ctx.moveTo(x - uw, yy); ctx.lineTo(x + uw, yy); ctx.stroke();
    });
  }
  return { canvas: cv, anchorX: 0.5, anchorY: 0.5 };
}

function drawHatch(ctx, W, anglesDeg, spacingPx, color, widthPx = 1) {
  ctx.save();
  ctx.strokeStyle = rgbaToCss(color);
  ctx.lineWidth = Math.max(widthPx, 0.7);
  const diag = W * Math.SQRT2;
  for (const deg of anglesDeg) {
    ctx.save();
    ctx.translate(W / 2, W / 2);
    ctx.rotate(deg * Math.PI / 180);
    for (let x = -diag; x <= diag; x += spacingPx) {
      ctx.beginPath();
      ctx.moveTo(x, -diag);
      ctx.lineTo(x, diag);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}
