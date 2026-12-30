// .kasc の style=<QML> を 2D エンジンへ適用するアダプタ（エンジン非依存の評価 + 各エンジン変換）
// shared/qml-style.js の compileQmlStyle が返す spec:
//   evaluate(props) → { markers, line:{color,widthPx,dash}, fillParts:[{solid|rgba|hatch}],
//                       outline:{color,widthPx,dash}, centroid, scale, label }
import { loadQmlStyle, warnQmlStyleToConsole, rgbaToCss, markerLayersToCanvas, fillPartsToTile, shapeburstDistanceCanvas, qmlLabelCanvas, setLayerVisibilityResolver, setExprFeatureResolver, setMapScaleGetter, setEvalScale, evalScaleDenom, linRefFormatText, clampMapUnitsPerPixel, MUP_PER_SCALE_DENOM, interpolatedColorAt, sizeToPx, blankCheckForPart, evalGeomExpr, geomExpressionParts, fillPartsForGeometryPart, qmlSpecHasVisual, setQgisProjectVariables } from "./qml-style.js";
import { resolveKascUrl } from "./kasc.js";
import { pointInPolygonGeom, geomBbox, isWorldMaskRing } from "./spatial-ops.js";

// qml-style.js の縮尺/プロジェクト変数注入 API を 2D アダプタ経由で各エンジンへ再公開
export { setMapScaleGetter, setEvalScale, qmlSpecHasVisual, setQgisProjectVariables };

// QML 式の is_layer_visible('名前') を各エンジンのレイヤー表示状態へ解決する。
// getItems は現在のレイヤー item 配列を返す関数({title,id,visible})。
// 照合は Cesium 版と同じ規則: タイトル全体/レイヤ id/パス区切りのいずれかの
// セグメント一致。未発見は非表示(false)扱い(QGIS でレイヤー無しと同じ)
export function installLayerVisibilityResolver(getItems) {
  setLayerVisibilityResolver(name => {
    const key = String(name || "").trim();
    if (!key) return false;
    const items = getItems?.() || [];
    const hit = items.find(item => {
      if (!item) return false;
      if (item.title === key || item.id === key) return true;
      const path = (item.group ? `${item.group}/${item.title}` : String(item.title || ""));
      return path.split("/").map(seg => seg.trim()).includes(key);
    });
    return hit ? !!hit.visible : false;
  });
}

// QML 式の get_feature(layer,attr,value)/get_feature_by_id(layer,id) を、
// 読み込み済みレイヤーの GeoJSON(item._geojson または geojsonSource)へ解決する。
// レイヤー名照合は is_layer_visible と同じ規則。未発見時 null(QGIS でレイヤー無しと同じ)。
// get_feature は attr=value の先頭一致(C++ QgsExpressionUtils::getFeature 同様)、
// by_id は feature.id 一致を優先し、無ければ配列 index(OGR FID 相当)を引く
export function installExprFeatureResolver(getItems) {
  setExprFeatureResolver((layerName, attrName, value) => {
    const key = String(layerName ?? "").trim();
    if (!key) return null;
    const items = getItems?.() || [];
    const item = items.find(it => {
      if (!it) return false;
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
}

// QML <labeling> の評価結果を地物プロパティへ焼き込む（MapLibre の
// データ駆動スタイル用）。is_layer_visible 等の式を含むため、
// レイヤー表示切替ごとに呼び直して再焼き込みする運用を想定。
// 戻り値: ラベルが1件でも付いたか
export const QML_LABEL_PROPS = [
  "__kasc_label", "__kasc_label_size", "__kasc_label_color",
  "__kasc_label_halo", "__kasc_label_halo_w",
  "__kasc_label_rot", "__kasc_label_off", "__kasc_label_anchor",
  "__kasc_label_placement", "__kasc_label_upright", "__kasc_label_overlap",
  "__kasc_label_sort", "__kasc_label_spacing", "__kasc_label_justify",
  "__kasc_label_letter", "__kasc_label_lh", "__kasc_label_maxw", "__kasc_label_tf",
  "__kasc_label_maxa", "__kasc_label_img", "__kasc_label_off_px",
  "__kasc_label_vgrp",
];

// QGIS predefinedPositionOrder の位置コード → MapLibre/Navara アンカー名。
// QGIS4 enum は TL/TSL/T/TSR/TR/L/R/BL/BSL/B/BSR/BR(S=Slightly → 基本方位へ畳む)
export const QML_POS_CODE_TO_ANCHOR = {
  TL: "top-left", TSL: "top", T: "top", TSR: "top", TR: "top-right",
  L: "left", R: "right",
  BL: "bottom-left", BSL: "bottom", B: "bottom", BSR: "bottom", BR: "bottom-right",
};

// quad {h,v} → MapLibre text-anchor
export function quadToAnchor(quad) {
  if (!quad) return "center";
  const v = quad.v > 0 ? "bottom" : quad.v < 0 ? "top" : "";
  const h = quad.h > 0 ? "left" : quad.h < 0 ? "right" : "";
  return [v, h].filter(Boolean).join("-") || "center";
}

// ラベル spec → MapLibre symbol-placement
function specToSymbolPlacement(spec, geomType) {
  const mode = spec?.placement?.mode;
  if (/line/i.test(geomType || "") && (mode === "line" || mode === "curved")) return "line";
  if (/polygon/i.test(geomType || "") && ["line", "curved", "perimeter"].includes(mode)) return "line";
  return "point";
}

// 中空ハロー(bufferNoFill)ラベルの canvas ラスタライズ結果の一意キー発行用
let _qmlLabelIconUid = 0;
export function bakeQmlLabels(geojson, compiled, labelIcons = null) {
  if (!compiled?.labelFor) return false;
  let any = false;
  let minScale = null, maxScale = null;
  for (const feature of geojson?.features || []) {
    const props = feature.properties || (feature.properties = {});
    const spec = compiled.labelFor(props);
    const text = spec?.text != null ? String(spec.text).trim() : "";
    if (spec && text) {
      const sizePx = Math.max(spec.sizePx || 12, 6);
      const geomType = feature.geometry?.type || "";
      const pl = spec.placement || {};
      const [oxPx, oyPx] = spec.pixelOffsetOf ? spec.pixelOffsetOf() : [pl.offsetXPx || 0, -(pl.offsetYPx || 0)];
      // icon-image 経路用に px 単位のオフセットも焼く(__kasc_label_off は em)
      props.__kasc_label_off_px = [Math.round(oxPx), Math.round(oyPx)];
      // bufferNoFill(中空ハロー): MapLibre の text-halo では中空を描けないため
      // canvas ラスタライズして icon-image で表示する。labelIcons 未指定時は
      // 従来通り text-halo で近似する
      delete props.__kasc_label_img;
      if (spec.halo?.noFill && labelIcons) {
        const r = qmlLabelCanvas({ ...spec, text });
        if (r) {
          const key = `ql_${_qmlLabelIconUid++}`;
          labelIcons.set(key, r.canvas);
          props.__kasc_label_img = key;
        }
      }
      if (props.__kasc_label_img) delete props.__kasc_label;
      else props.__kasc_label = text;
      props.__kasc_label_size = Math.max(Math.round(sizePx), 6);
      props.__kasc_label_color = rgbaToCss(spec.fill || [0, 0, 0, 1]);
      props.__kasc_label_halo = spec.halo ? rgbaToCss(spec.halo.color) : "rgba(0,0,0,0)";
      props.__kasc_label_halo_w = spec.halo ? Math.max(Number(spec.halo.widthPx) || 0, 0) : 0;
      props.__kasc_label_rot = pl.rotationDeg || 0;
      props.__kasc_label_off = [
        Math.round((oxPx / sizePx) * 100) / 100,
        Math.round((oyPx / sizePx) * 100) / 100,
      ];
      props.__kasc_label_anchor = specToSymbolPlacement(spec, geomType) === "point" ? quadToAnchor(pl.quad) : "center";
      props.__kasc_label_placement = specToSymbolPlacement(spec, geomType);
      // predefinedPositionOrder → MapLibre text-variable-anchor +
      // text-radial-offset / Navara variableAnchors 共通の候補リスト。
      // 非データ駆動 layout のため JSON 文字列でグルーピングする
      delete props.__kasc_label_vgrp;
      if (pl.predefinedOrder?.length && props.__kasc_label_placement === "point") {
        const anchors = pl.predefinedOrder
          .map(c => QML_POS_CODE_TO_ANCHOR[String(c).trim().toUpperCase()])
          .filter(Boolean);
        if (anchors.length) {
          const rad = Math.max(Math.round(((pl.distPx || 0) / sizePx) * 100) / 100, 0);
          props.__kasc_label_vgrp = JSON.stringify([anchors, rad]);
        }
      }
      props.__kasc_label_upright = spec.upsidedown !== "show";
      props.__kasc_label_overlap = !!(spec.displayAll || spec.allowDegraded || spec.allowOverlap);
      props.__kasc_label_sort = (spec.zIndex || 0) * 100 + (spec.priority || 0);
      props.__kasc_label_spacing = Math.max(pl.repeatDistancePx || 250, 1);
      props.__kasc_label_justify = { left: "left", center: "center", right: "right", justify: "auto" }[spec.align] || "auto";
      props.__kasc_label_letter = Math.round(((spec.letterSpacingPx || 0) / sizePx) * 1000) / 1000;
      props.__kasc_label_lh = spec.lineHeightFactor || 1;
      props.__kasc_label_maxw = spec.autoWrapLength || 10;
      props.__kasc_label_tf = Number(spec.capitalization) === 2 ? "lowercase"
        : [1, 4, 5, 6].includes(Number(spec.capitalization)) ? "uppercase" : "none";
      // curved 配置の隣接文字最大角度(度)。ML text-max-angle 用
      props.__kasc_label_maxa = Number(pl.maxCurvedCharAngleIn) || 0;
      if (spec.labelScale) {
        if (spec.labelScale.minScale) minScale = Math.max(minScale ?? 0, spec.labelScale.minScale);
        if (spec.labelScale.maxScale) maxScale = Math.min(maxScale ?? Infinity, spec.labelScale.maxScale);
      }
      any = true;
    } else {
      for (const k of QML_LABEL_PROPS) delete props[k];
    }
  }
  return any ? { any, minScale, maxScale } : false;
}

// labelFor の spec → ラベル HTML 要素(Leaflet 等 DOM 描画用)。
// テキストが空なら null。色は fill、縁取りは text-shadow 多方向で近似する
export function qmlLabelElement(compiled, props) {
  const spec = compiled?.labelFor ? compiled.labelFor(props) : null;
  const text = spec?.text != null ? String(spec.text) : "";
  if (!spec || !text.trim()) return null;
  // bufferNoFill(中空ハロー)は CSS text-shadow では再現できないため
  // canvas ラスタライザへ切り替える(tooltip 内に canvas を埋め込む)
  if (spec.halo?.noFill) {
    const r = qmlLabelCanvas(spec);
    if (!r) return null;
    const rot = spec.placement?.rotationDeg;
    if (rot) r.canvas.style.transform = `rotate(${rot}deg)`;
    r.canvas._kascLabelSpec = spec;
    return r.canvas;
  }
  const span = document.createElement("span");
  span.textContent = text;
  span.style.color = rgbaToCss(spec.fill || [0, 0, 0, 1]);
  const families = [spec.family, ...Object.keys(spec.substitutions || {})].filter(Boolean).join(",");
  span.style.font = `${spec.italic ? "italic " : ""}${spec.bold ? "bold " : ""}${Math.max(Math.round(spec.sizePx || 12), 6)}px ${families || "sans-serif"}`;
  if (spec.underline || spec.strikeout) {
    span.style.textDecoration = [spec.underline ? "underline" : "", spec.strikeout ? "line-through" : ""].filter(Boolean).join(" ");
  }
  if (spec.letterSpacingPx) span.style.letterSpacing = `${spec.letterSpacingPx}px`;
  if (spec.wordSpacingPx) span.style.wordSpacing = `${spec.wordSpacingPx}px`;
  if (spec.lineHeightFactor && spec.lineHeightFactor !== 1) span.style.lineHeight = String(spec.lineHeightFactor);
  if (spec.align && spec.align !== "left") span.style.textAlign = spec.align === "justify" ? "justify" : spec.align;
  // pre-line だと CJK は全文字が改行機会となり tooltip の
  // shrink-to-fit が 1 文字幅(min-content)へ潰れるため pre を使う。
  // 改行(\n)は pre でも維持される
  span.style.whiteSpace = "pre";
  if (spec.textOrientation === "vertical") span.style.writingMode = "vertical-rl";
  const shadows = [];
  if (spec.halo) {
    const c = rgbaToCss(spec.halo.color);
    const w = Math.max(Number(spec.halo.widthPx) || 1, 1);
    shadows.push(
      `-${w}px 0 0 ${c}`, `${w}px 0 0 ${c}`, `0 -${w}px 0 ${c}`, `0 ${w}px 0 ${c}`,
      `-${w}px -${w}px 0 ${c}`, `${w}px -${w}px 0 ${c}`, `-${w}px ${w}px 0 ${c}`, `${w}px ${w}px 0 ${c}`);
  }
  if (spec.shadow) {
    shadows.push(`${spec.shadow.offsetPx[0]}px ${spec.shadow.offsetPx[1]}px ${spec.shadow.radiusPx}px ${rgbaToCss(spec.shadow.color)}`);
  }
  if (shadows.length) span.style.textShadow = shadows.join(",");
  const bg = spec.background;
  if (bg) {
    span.style.background = rgbaToCss(bg.fill);
    span.style.padding = `${Math.max(bg.padPx[1], 1)}px ${Math.max(bg.padPx[0], 1)}px`;
    if (bg.type === "ellipse" || bg.type === "circle") span.style.borderRadius = "50%";
    else if (bg.radiusPx) span.style.borderRadius = `${bg.radiusPx}px`;
    if (bg.stroke) span.style.border = `${Math.max(bg.strokeWidthPx, 1)}px solid ${rgbaToCss(bg.stroke)}`;
    if (bg.rotationDeg) span.style.transform = `rotate(${bg.rotationDeg}deg)`;
  }
  const rot = spec.placement?.rotationDeg;
  if (rot) span.style.transform = `${span.style.transform || ""} rotate(${rot}deg)`;
  // Leaflet tooltip のオフセット・ズーム連動用に spec を保持
  span._kascLabelSpec = spec;
  return span;
}

export async function loadCompiledQml(urlOrPath, baseUrl, engine = null) {
  const url = resolveKascUrl(urlOrPath, baseUrl);
  const compiled = await loadQmlStyle(url, async u => {
    const res = await fetch(u);
    if (!res.ok) throw new Error(`QML 取得失敗: ${u} (${res.status})`);
    return res.text();
  }, engine);
  // 未対応/近似項目は compiled.warnings に集約される。Cesium 以外は
  // エンジン側が警告を console へ出さないため、ここで1回だけ出す
  warnQmlStyleToConsole(`${engine || ""}|${url}`, compiled, url);
  return compiled;
}

function fillColorOf(spec) {
  for (const part of spec.fillParts || []) {
    if (part.solid) return rgbaToCss(part.solid);
    if (part.hatch) return rgbaToCss(part.hatch.color);
    if (part.linePattern) return rgbaToCss(part.linePattern.color);
    if (part.gradient) return rgbaToCss(part.gradient.color1);
    const mk = part.pointPattern?.markers?.[0] || part.randomMarker?.markers?.[0];
    if (mk?.fill || mk?.color) return rgbaToCss(mk.fill || mk.color);
  }
  return null;
}

function markerColorOf(spec) {
  const mk = spec.markers?.[0];
  return mk?.color ? rgbaToCss(mk.color) : null;
}

// spec → シンプルな描画パラメータ（2D エンジン共通の最小表現）
// MapUnit/MetersInMapUnits 由来のメートル値を現在縮尺で px へ換算する。
// mus(QgsMapUnitScale)があれば QGIS 準拠で mup をクランプする。
// 縮尺未取得時は null(呼び出し側は widthPx/sizePx 近似へフォールバック)
function metersToPx(meters, mus) {
  if (!Number.isFinite(meters)) return null;
  const sd = evalScaleDenom();
  if (!sd) return null;
  const mup = clampMapUnitsPerPixel(sd * MUP_PER_SCALE_DENOM, mus);
  if (!(mup > 0)) return null;
  return meters / mup;
}

export function specToStyle(spec) {
  if (!spec) return null;
  const strokeSrc = spec.outline || spec.line || null;
  // 線幅: MapUnit 系はメートル保持されているため現縮尺で px へ換算
  // (QGIS QgsRenderContext::convertToPainterUnits の MapUnits 分岐相当)。
  // 解像度不明時は widthPx 近似のまま
  let strokeWidth = strokeSrc?.widthPx ?? 1.5;
  if (Number.isFinite(strokeSrc?.widthMeters)) {
    const px = metersToPx(strokeSrc.widthMeters, strokeSrc.widthMus);
    if (px != null) strokeWidth = Math.max(px, 0.25);
  }
  let lineOffsetPx = spec.line?.offsetPx || 0;
  if (Number.isFinite(spec.line?.offsetMeters)) {
    const px = metersToPx(spec.line.offsetMeters, spec.line.offsetMus);
    if (px != null) lineOffsetPx = px;
  }
  // FilledLine 近似: corridor 塗りを持たない 2D エンジンでは、細い輪郭線で
  // なく塗り色の太線(widthPx 幅)へ置き換える。Cesium は CorridorGraphics
  // ネイティブ描画のためこの fallback を通らない
  let strokeColor = strokeSrc?.color || null;
  const flDecor = spec.line?.decor?.kind === "filledline" ? spec.line.decor : null;
  const flSolid = flDecor?.fillParts?.find(pt => pt?.solid)?.solid;
  if (flDecor && flSolid) {
    strokeColor = flSolid;
    if (flDecor.widthPx && !Number.isFinite(strokeSrc?.widthMeters)) strokeWidth = flDecor.widthPx;
  }
  return {
    fill: fillColorOf(spec),
    stroke: strokeSrc ? rgbaToCss(strokeColor) : null,
    strokeWidth,
    dash: strokeSrc?.dash || null,
    dashOffsetPx: strokeSrc?.dashOffsetPx || 0,
    join: strokeSrc?.join || null,
    cap: strokeSrc?.cap || null,
    lineOffsetPx,
    trimStartPx: strokeSrc?.trimStartPx || 0,
    trimEndPx: strokeSrc?.trimEndPx || 0,
    markerColor: markerColorOf(spec) || "#2c5ea8",
    markerCanvas: spec.markers?.length ? markerLayersToCanvas(spec.markers) : null,
    // MapUnit マーカー: 現縮尺での目標px(canvas拡縮率の算出用)
    markerSizePx: spec.markers?.length && Number.isFinite(spec.markers[0]?.sizeMeters)
      ? metersToPx(spec.markers[0].sizeMeters, spec.markers[0].sizeMetersMus)
      : null,
  };
}

// --- 線端トリム(QML trim_distance_start/end)のジオメトリ近似 ---
// QML の trim は画面 px 指定だが、ジオメトリを削る方式では地物読込時に
// 基準縮尺(1:1万, qml-style.js の METERS_PER_PX 相当)へ換算して適用する。
// OL は描画ごとの resolution で正確に換算するため近似不要

// 平面座標列 [[x,y],...] を先頭 startU・末尾 endU(座標と同じ単位)だけ短くする
export function trimCoordsPlanar(coords, startU = 0, endU = 0) {
  if (!coords || coords.length < 2 || (startU <= 0 && endU <= 0)) return coords;
  const segs = [];
  let total = 0;
  for (let i = 0; i + 1 < coords.length; i++) {
    const L = Math.hypot(...coords[i + 1].map((v, k) => v - coords[i][k]));
    segs.push(L);
    total += L;
  }
  if (!total || startU + endU >= total) return coords;
  const a = Math.max(0, Math.min(startU, total));
  const b = Math.max(0, Math.min(endU, total - a));
  const from = a, to = total - b;
  const out = [];
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    const L = segs[i], s = acc, e = acc + L;
    const c1 = coords[i], c2 = coords[i + 1];
    if (out.length === 0 && from <= e && L > 0) {
      const t = (from - s) / L;
      out.push(c1.map((v, k) => v + (c2[k] - v) * t));
    }
    if (out.length && to >= e) {
      out.push([...c2]);
    } else if (out.length && to > s && L > 0) {
      const t = (to - s) / L;
      out.push(c1.map((v, k) => v + (c2[k] - v) * t));
      break;
    }
    acc = e;
    if (s >= to) break;
  }
  return out.length >= 2 ? out : coords;
}

// Web メルカトル球体近似([lon,lat]度 ↔ [x,y]m)
const _R = 6378137;
const ll2m = ([lon, lat]) => [_R * lon * Math.PI / 180,
  _R * Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360))];
const m2ll = ([x, y]) => [x / _R * 180 / Math.PI,
  (2 * Math.atan(Math.exp(y / _R)) - Math.PI / 2) * 180 / Math.PI];

// GeoJSON(4326) の LineString/MultiLineString 座標列を m 単位でトリムする
export function trimGeoJsonLine(geom, startM = 0, endM = 0) {
  if (!geom || (startM <= 0 && endM <= 0)) return;
  const trimPart = coords => {
    const m = trimCoordsPlanar(coords.map(ll2m), startM, endM);
    return m.map(m2ll);
  };
  if (geom.type === "LineString") {
    const c = trimPart(geom.coordinates);
    if (c !== geom.coordinates) geom.coordinates = c;
  } else if (geom.type === "MultiLineString") {
    geom.coordinates = geom.coordinates.map(c => trimPart(c));
  }
}

// 線 spec の trim(px) を基準縮尺 1:1万のメートルへ換算
// (qml-style.js REFERENCE_SCALE と同じ 0.00028 m/mm 換算: 1px ≒ 2.8m)
export const TRIM_PX_TO_M = 2.8;

// templated line の trim_distance_start/end を単位付きで GeoJSON(4326)へ適用。
// Percentage は各パート全長比、MetersInMapUnits はメートル、絵単位は
// 基準縮尺 TRIM_PX_TO_M でメートル近似する(MapLibre 等の静的焼き込み用)。
export function trimGeoJsonLineUnits(geom, startNum = 0, startUnit = "MM", endNum = 0, endUnit = "MM") {
  if (!geom || (!Number(startNum) && !Number(endNum))) return;
  const amount = (v, unit, total) => {
    const n = Number(v) || 0;
    if (!n) return 0;
    const u = String(unit || "MM");
    if (u === "Percentage") return total * n / 100;
    if (u === "MetersInMapUnits" || u === "RenderMetersInMapUnits") return n;
    if (u === "MapUnit") return n * 111319.9; // 4326 度を赤道メートル近似
    return (sizeToPx(n, u) || 0) * TRIM_PX_TO_M;
  };
  const trimPart = coords => {
    const mcoords = coords.map(ll2m);
    let total = 0;
    for (let i = 1; i < mcoords.length; i++)
      total += Math.hypot(mcoords[i][0] - mcoords[i - 1][0], mcoords[i][1] - mcoords[i - 1][1]);
    const m = trimCoordsPlanar(mcoords,
      amount(startNum, startUnit, total), amount(endNum, endUnit, total));
    return m.map(m2ll);
  };
  if (geom.type === "LineString") {
    const c = trimPart(geom.coordinates);
    if (c !== geom.coordinates) geom.coordinates = c;
  } else if (geom.type === "MultiLineString") {
    geom.coordinates = geom.coordinates.map(c => trimPart(c));
  }
}

// 開ポリラインの片側オフセット+キャップによる corridor ポリゴン近似。
// coords は平面座標列 [[x,y],...]、half は座標と同じ単位の半幅。
// join: "bevel"|"miter"|"round"、cap: "butt"|"square"|"round"(QGIS 表記ゆれ吸収済み前提)。
// 自己交差や鋭角の巻き込みは処理しない近似(QGIS 描画用途の軽量バッファ)。
// 戻り値は閉じた1リング(外周)または null
export function bufferPolylinePlanar(coordsIn, half, { join = "bevel", cap = "butt", roundSegs = 5, miterLimit = 2.5 } = {}) {
  if (!(half > 0) || !Array.isArray(coordsIn)) return null;
  // 零長セグメントを除去
  const pts = [];
  for (const p of coordsIn) {
    const q = pts[pts.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-12) pts.push([p[0], p[1]]);
  }
  if (pts.length < 2) return null;
  // square キャップは端点を半幅分延長して butt 扱いにする近似
  if (cap === "square") {
    const d0 = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]];
    const l0 = Math.hypot(...d0);
    if (l0 > 1e-12) pts[0] = [pts[0][0] - d0[0] / l0 * half, pts[0][1] - d0[1] / l0 * half];
    const n0 = pts.length;
    const dN = [pts[n0 - 1][0] - pts[n0 - 2][0], pts[n0 - 1][1] - pts[n0 - 2][1]];
    const lN = Math.hypot(...dN);
    if (lN > 1e-12) pts[n0 - 1] = [pts[n0 - 1][0] + dN[0] / lN * half, pts[n0 - 1][1] + dN[1] / lN * half];
  }
  const n = pts.length;
  // 各セグメントの左法線(単位)
  const normals = [];
  for (let i = 0; i + 1 < n; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dy) || 1e-12;
    normals.push([-dy / len, dx / len]);
  }
  // 片側(sign=+1:左/-1:右)のオフセット点列を組み立てる
  const sidePts = sign => {
    const out = [];
    const off0 = normals[0];
    out.push([pts[0][0] + sign * off0[0] * half, pts[0][1] + sign * off0[1] * half]);
    for (let i = 1; i < n - 1; i++) {
      const nA = normals[i - 1], nB = normals[i];
      const a1 = [pts[i][0] + sign * nA[0] * half, pts[i][1] + sign * nA[1] * half];
      const a2 = [pts[i][0] + sign * nB[0] * half, pts[i][1] + sign * nB[1] * half];
      // 折れの内外判定: cross<0(右折)では左側が外、cross>0(左折)では右側が外
      const dA = [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]];
      const dB = [pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]];
      const cross = dA[0] * dB[1] - dA[1] * dB[0];
      const outer = (cross < 0) === (sign > 0);
      if (!outer) {
        // 内側ジョイント: 2点を並べると鋭角でオフセット線をまたぐ自己交差
        // スパイクになり earcut 系 tessellation が破綻するため、2本の
        // オフセット直線の交点1点へ畳む(内側マイター。鋭角でも発散しない)
        const la = Math.hypot(...dA) || 1e-12, lb = Math.hypot(...dB) || 1e-12;
        const ux = dA[0] / la, uy = dA[1] / la, vx = dB[0] / lb, vy = dB[1] / lb;
        const denom = ux * vy - uy * vx;
        if (Math.abs(denom) > 1e-12) {
          const t = ((a2[0] - a1[0]) * vy - (a2[1] - a1[1]) * vx) / denom;
          out.push([a1[0] + ux * t, a1[1] + uy * t]);
        } else {
          out.push(a1);
        }
      } else if (join === "bevel") {
        out.push(a1, a2);
      } else if (join === "miter") {
        // miter 交点: 2本のオフセット直線の交点。長すぎる場合は bevel
        const ux = nA[1], uy = -nA[0]; // セグメントA方向(法線の90度回転)
        const det = ux * (nB[0] - nA[0]) - uy * (nB[1] - nA[1]);
        const vx = nB[1], vy = -nB[0];
        const denom = ux * vy - uy * vx;
        if (Math.abs(denom) > 1e-12 && Math.abs(det) < 1e30) {
          const t = ((a2[0] - a1[0]) * vy - (a2[1] - a1[1]) * vx) / denom;
          const mx = a1[0] + ux * t, my = a1[1] + uy * t;
          if (Math.hypot(mx - pts[i][0], my - pts[i][1]) <= half * miterLimit) {
            out.push([mx, my]);
            continue;
          }
        }
        out.push(a1, a2);
      } else {
        // round: 外側を法線A→法線Bの円弧で繋ぐ
        const aA = Math.atan2(sign * nA[1], sign * nA[0]);
        const aB = Math.atan2(sign * nB[1], sign * nB[0]);
        let sweep = aB - aA;
        while (sweep > Math.PI) sweep -= 2 * Math.PI;
        while (sweep < -Math.PI) sweep += 2 * Math.PI;
        const steps = Math.max(2, Math.round(Math.abs(sweep) / (Math.PI / 2) * roundSegs));
        for (let k = 0; k <= steps; k++) {
          const aa = aA + sweep * k / steps;
          out.push([pts[i][0] + Math.cos(aa) * half, pts[i][1] + Math.sin(aa) * half]);
        }
      }
    }
    const offN = normals[normals.length - 1];
    out.push([pts[n - 1][0] + sign * offN[0] * half, pts[n - 1][1] + sign * offN[1] * half]);
    return out;
  };
  const left = sidePts(1), right = sidePts(-1);
  const ring = [...left];
  // 終端キャップ(round は半円ファン、それ以外は直結)
  const capFan = (tipIdx, fromPt, toPt) => {
    if (cap !== "round") return;
    const tip = pts[tipIdx];
    const a0 = Math.atan2(fromPt[1] - tip[1], fromPt[0] - tip[0]);
    const a1 = Math.atan2(toPt[1] - tip[1], toPt[0] - tip[0]);
    let sweep = a1 - a0;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    for (let k = 1; k < roundSegs * 2; k++) {
      const aa = a0 + sweep * k / (roundSegs * 2);
      ring.push([tip[0] + Math.cos(aa) * half, tip[1] + Math.sin(aa) * half]);
    }
  };
  capFan(n - 1, left[left.length - 1], right[right.length - 1]);
  for (let i = right.length - 1; i >= 0; i--) ring.push(right[i]);
  capFan(0, right[0], left[0]);
  ring.push(ring[0].slice());
  return ring.length >= 4 ? ring : null;
}

// ラインジオメトリを stepMap 単位でサンプリング → [x, y, セグメント角度rad]
function sampleLineGeom(geom, stepMap) {
  const lines = geom.getType() === "LineString" ? [geom.getCoordinates()] : (geom.getCoordinates?.() || []);
  const out = [];
  for (const coords of lines) {
    let acc = 0;
    for (let i = 0; i + 1 < coords.length; i++) {
      const [x1, y1] = coords[i], [x2, y2] = coords[i + 1];
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (!len) continue;
      const ang = Math.atan2(dy, dx);
      while (acc < len) {
        const t = acc / len;
        out.push([x1 + dx * t, y1 + dy * t, ang]);
        acc += stepMap;
      }
      acc -= len;
    }
  }
  return out;
}

// LinearReferencing(里程標): 平面座標列(ソースCRS単位)を interval 間隔で
// サンプル。戻り値 [{x,y,angle,dist}] — angle は進行方向(y-up 空間の
// atan2 rad)、dist はパート先頭からの累積距離(ソース単位)。
// skip_multiples はその倍数地点を除外
export function linRefSamplesPlanar(coordsList, interval, { skipMultiples = 0, startMeasure = 0, max = 500 } = {}) {
  const out = [];
  const step = Math.max(interval || 0, 1e-9);
  const skip = Math.max(skipMultiples || 0, 0);
  const eps = step * 1e-6;
  for (const coords of coordsList || []) {
    if (!coords || coords.length < 2) continue;
    let acc = 0, next = step;
    for (let i = 0; i + 1 < coords.length && out.length < max; i++) {
      const [x1, y1] = coords[i], [x2, y2] = coords[i + 1];
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
      if (!len) continue;
      const ang = Math.atan2(dy, dx);
      while (next <= acc + len + eps && out.length < max) {
        const t = Math.min(Math.max((next - acc) / len, 0), 1);
        if (!(skip > 0 && Math.abs(next % skip) < Math.max(eps, skip * 1e-6))) {
          out.push({ x: x1 + dx * t, y: y1 + dy * t, angle: ang, dist: next });
        }
        next += step;
      }
      acc += len;
    }
    if (out.length >= max) break;
  }
  if (startMeasure) for (const s of out) s.dist += startMeasure;
  return out;
}

// 単純外周リングの ear clipping 三角形分割。RandomMarkerFill の面積重み付き
// 三角形選択と、Navara 向け凹ポリゴン分割で共用する(穴は呼び出し側で扱う)
function openRingPositions(ringIn) {
  const pts = (ringIn || []).slice();
  if (pts.length > 1) {
    const a = pts[0], b = pts[pts.length - 1];
    if (a && b && Math.abs(a[0] - b[0]) < 1e-12 && Math.abs(a[1] - b[1]) < 1e-12) pts.pop();
  }
  return pts;
}

function earClipTriangles(ringIn) {
  // GeoJSON/Cesium 経路で閉端点の有無が揃わないため、常に開リングへ
  // 正規化してから三角形化する
  const pts = openRingPositions(ringIn);
  if (pts.length < 3) return [];
  let area2 = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    area2 += p[0] * q[1] - q[0] * p[1];
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
  }
  if (area2 < 0) pts.reverse();
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const scale = Math.max(maxX - minX, maxY - minY, 1e-12);
  const eps = scale * scale * 1e-12;
  const inTri = (p, a, b, c) => {
    const c1 = cross(a, b, p), c2 = cross(b, c, p), c3 = cross(c, a, p);
    return c1 >= -eps && c2 >= -eps && c3 >= -eps;
  };
  const ids = pts.map((_, i) => i);
  const tris = [];
  let guard = pts.length * pts.length * 2;
  while (ids.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let k = 0; k < ids.length; k++) {
      const ip = ids[(k - 1 + ids.length) % ids.length];
      const ic = ids[k];
      const inx = ids[(k + 1) % ids.length];
      const a = pts[ip], b = pts[ic], c = pts[inx];
      if (cross(a, b, c) <= eps) continue;
      let empty = true;
      for (const j of ids) {
        if (j === ip || j === ic || j === inx) continue;
        if (inTri(pts[j], a, b, c)) { empty = false; break; }
      }
      if (!empty) continue;
      tris.push([a, b, c]);
      ids.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (ids.length === 3) tris.push([pts[ids[0]], pts[ids[1]], pts[ids[2]]]);
  if (ids.length > 3) {
    tris.length = 0;
    for (let i = 1; i < pts.length - 1; i++) tris.push([pts[0], pts[i], pts[i + 1]]);
  }
  return tris;
}

// std::mt19937 + uniform_real_distribution(0,1) の決定論乱数。
// C++ 実装ごとの double 生成差までは扱わないが、QGIS と同じく seed 固定で
// 描画・地物順序へ依存しない系列を得る(RandomMarkerFill 用)
function mt19937Random(seed) {
  const mt = new Uint32Array(624);
  let idx = 624;
  mt[0] = seed >>> 0;
  for (let i = 1; i < 624; i++) mt[i] = (Math.imul(1812433253, mt[i - 1] ^ (mt[i - 1] >>> 30)) + i) >>> 0;
  const twist = () => {
    for (let i = 0; i < 624; i++) {
      const y = (mt[i] & 0x80000000) | (mt[(i + 1) % 624] & 0x7fffffff);
      mt[i] = (mt[(i + 397) % 624] ^ (y >>> 1) ^ ((y & 1) ? 0x9908b0df : 0)) >>> 0;
    }
    idx = 0;
  };
  const next32 = () => {
    if (idx >= 624) twist();
    let y = mt[idx++];
    y = (y ^ (y >>> 11)) >>> 0;
    y = (y ^ ((y << 7) & 0x9d2c5680)) >>> 0;
    y = (y ^ ((y << 15) & 0xefc60000)) >>> 0;
    y = (y ^ (y >>> 18)) >>> 0;
    return y >>> 0;
  };
  // Windows/MSVC の uniform_real_distribution<double> は 53bit 生成に
  // mt19937 を2回消費する。後段を上位32bitとする generate_canonical 相当に
  // 合わせると QGIS 実機の randomPointsInPolygon と系列が一致する
  return () => {
    const lo = next32(), hi = next32();
    return (lo + hi * 4294967296) / 18446744073709551616;
  };
}

// RandomMarkerFill 用の三角形分割。QGIS の描画時 randomPointsInPolygon は
// 素の地理座標ではなく renderPolygon へ渡された painter 座標 QPolygonF を
// 三角形分割する。painter 座標は y 下向きで、通常の CCW 外周は反転して
// CW になるため、GEOS constrainedDelaunayTriangulation の矩形出力頂点順は
// 地理座標系へ戻すと [(BL,BR,TR),(TR,TL,BL)] になる。頂点順は
// weightedPointInTriangle の乱数座標へ直接効くので、矩形はこの順を再現する。
// それ以外は ear clipping 近似へ落とす
function randomFillTriangles(outer) {
  const pts = openRingPositions(outer);
  if (pts.length === 4) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const bl = [minX, minY], br = [maxX, minY], tr = [maxX, maxY], tl = [minX, maxY];
    // Cesium Cartesian 往復では軸平行座標へ 1e-14°程度の誤差が乗る。
    // 厳密一致だと矩形判定が経度依存で揺れて三角形分割が地物ごとに変わるため、
    // 矩形サイズ比例の許容誤差で角頂点を認める
    const tol = Math.max(maxX - minX, maxY - minY, 1e-12) * 1e-8;
    const hasCorner = q => pts.some(p => Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol);
    if ([bl, br, tr, tl].every(hasCorner)) {
      // GEOS CDT はリングの向き(CW/CCW)よりも開始頂点へ依存する。painter への
      // y 反転を挟むと source の BL/BR/TR/TL は screen 数値座標の
      // 01/11/10/00 へ移るため、実機の矩形三角形出力を source 座標へ逆写像する
      // (screen key は x=min/max + y=min/max の2桁。実機例: screen start=01
      // では [(01,11,10),(10,00,01)] → source [(BL,BR,TR),(TR,TL,BL)])
      const srcCorners = { bl, br, tr, tl };
      let startSrc = "bl", best = Infinity;
      for (const [k, q] of Object.entries(srcCorners)) {
        const d = Math.abs(pts[0][0] - q[0]) + Math.abs(pts[0][1] - q[1]);
        if (d < best) { best = d; startSrc = k; }
      }
      const srcToScreen = { bl: "01", br: "11", tr: "10", tl: "00" };
      const screenStart = srcToScreen[startSrc];
      const triKeys = {
        "00": [["00", "01", "11"], ["11", "10", "00"]],
        "10": [["10", "00", "01"], ["01", "11", "10"]],
        "11": [["11", "10", "00"], ["00", "01", "11"]],
        "01": [["01", "11", "10"], ["10", "00", "01"]],
      }[screenStart];
      const keyToSource = { "01": bl, "11": br, "10": tr, "00": tl };
      return triKeys.map(tri => tri.map(k => keyToSource[k]));
    }
  }
  return earClipTriangles(outer);
}

// QGIS QgsGeometry::randomPointsInPolygon の近似。ポリゴンを三角形分割し、
// 面積重み付きで三角形を選んで weightedPointInTriangle 相当の重心座標点を作る。
// これにより同一 seed の合同ポリゴンでは地物順序・絶対座標に関係なく同じ
// 相対配置が再現される。穴を含む場合のみ包含判定で棄却する(通常 fixture は無穴)
export function qgisRandomPointsInPolygonGeom(geom, count, seed = 0, maxPoints = 400) {
  count = Math.min(Math.max(Math.round(count) || 0, 0), maxPoints);
  if (!count) return [];
  const polys = geom?.type === "Polygon" ? [geom.coordinates]
    : geom?.type === "MultiPolygon" ? (geom.coordinates || []) : [];
  const tris = [];
  let totalArea = 0, hasHoles = false;
  for (const rings of polys) {
    const outer = rings?.[0];
    if (!outer?.length) continue;
    if ((rings?.length || 0) > 1) hasHoles = true;
    for (const tri of randomFillTriangles(outer)) {
      const area = Math.abs(
        (tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1])
        - (tri[2][0] - tri[0][0]) * (tri[1][1] - tri[0][1])) / 2;
      if (!(area > 0)) continue;
      totalArea += area;
      tris.push({ tri, cum: totalArea });
    }
  }
  if (!tris.length || !(totalArea > 0)) return [];
  const rnd = mt19937Random(seed ? seed : ((Math.random() * 0xffffffff) >>> 0));
  const fallback = geomInteriorPointGeo(geom, { forceInterior: true });
  const out = [];
  for (let i = 0; i < count; i++) {
    let pt = null;
    for (let attempt = 0; attempt < (hasHoles ? 80 : 1) && !pt; attempt++) {
      const target = rnd() * totalArea;
      const rec = tris.find(t => t.cum > target) || tris[tris.length - 1];
      let wb = rnd(), wc = rnd();
      if (wb + wc > 1) { wb = 1 - wb; wc = 1 - wc; }
      const [a, b, c] = rec.tri;
      const x = a[0] + wb * (b[0] - a[0]) + wc * (c[0] - a[0]);
      const y = a[1] + wb * (b[1] - a[1]) + wc * (c[1] - a[1]);
      if (!hasHoles) pt = [x, y];
      else {
        try { if (pointInPolygonGeom(x, y, geom)) pt = [x, y]; } catch (_) { }
      }
    }
    out.push(pt || fallback);
  }
  return out.filter(Boolean);
}

// RandomMarkerFill density_based の個数換算。QGIS は painter 座標 polygon の
// 実面積 / density_area から ceil で個数を求める。ここでは経緯度を局所等距離
// 円筒へ射影した shoelace 面積(穴は減算)を m/px で px² へ換算する。
// densPx² ではなく densPx 引数は density_area/point_count 相当の px²
// (spacingX*spacingY)を取る
export function randomFillDensityCount(geom, metersPerPx = TRIM_PX_TO_M, densPx = 1) {
  const bb = geomBbox(geom);
  if (!bb) return 0;
  const lat = (bb[1] + bb[3]) / 2;
  const mpp = Number(metersPerPx) || TRIM_PX_TO_M;
  const mx = 111319.9 * Math.cos(lat * Math.PI / 180), my = 111319.9;
  const ringAreaM2 = ring => {
    let a2 = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      a2 += (p[0] * mx) * (q[1] * my) - (q[0] * mx) * (p[1] * my);
    }
    return Math.abs(a2 / 2);
  };
  const polys = geom?.type === "Polygon" ? [geom.coordinates]
    : geom?.type === "MultiPolygon" ? (geom.coordinates || []) : [];
  const areaM2 = polys.reduce((s, rings) => s + Math.max((ringAreaM2(rings?.[0] || []))
    - ((rings || []).slice(1) || []).reduce((hs, r) => hs + ringAreaM2(r || []), 0), 0), 0);
  const areaPx = areaM2 / Math.max(mpp * mpp, 1e-12);
  return Math.max(Math.ceil(areaPx / Math.max(Number(densPx) || 1, 1)), areaM2 > 0 ? 1 : 0);
}

// GeoJSON ポリゴンの内部代表点(面積最大パートの頂点重心を試し、内部に無ければ
// 格子走査で重心に最も近い内点を選ぶ)。CentroidFill/GGマーカー用
export function geomInteriorPointGeo(geom, { forceInterior = true } = {}) {
  const polys = geom?.type === "Polygon" ? [geom.coordinates]
    : geom?.type === "MultiPolygon" ? (geom.coordinates || [])
    : [];
  // QGIS の centroid は頂点平均ではなく面積重心。全パートを面積重み付けし、
  // 穴は符号付き面積として差し引く(リングの向きに依存しないよう絶対面積+
  // 外周/穴の符号で合成する)
  let ring = null, bestA = -1;
  let totalA = 0, sumX = 0, sumY = 0;
  for (const rings of polys) {
    for (let ri = 0; ri < (rings?.length || 0); ri++) {
      const r = rings[ri];
      if (!r?.length) continue;
      let a2 = 0, sx = 0, sy = 0;
      for (let i = 0; i < r.length - 1; i++) {
        const cr = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
        a2 += cr;
        sx += (r[i][0] + r[i + 1][0]) * cr;
        sy += (r[i][1] + r[i + 1][1]) * cr;
      }
      if (Math.abs(a2) <= 1e-15) continue;
      const area = Math.abs(a2) / 2;
      const sign = ri === 0 ? 1 : -1;
      totalA += sign * area;
      sumX += (sx / (3 * a2)) * sign * area;
      sumY += (sy / (3 * a2)) * sign * area;
      if (ri === 0 && area > bestA) { bestA = area; ring = r; }
    }
  }
  if (!ring) return null;
  let cx, cy;
  if (Math.abs(totalA) > 1e-15) { cx = sumX / totalA; cy = sumY / totalA; }
  else {
    const n = ring.length;
    cx = ring.reduce((s, p) => s + p[0], 0) / n;
    cy = ring.reduce((s, p) => s + p[1], 0) / n;
  }
  if (!forceInterior) return [cx, cy];
  const inside = p => { try { return pointInPolygonGeom(p[0], p[1], geom); } catch (_) { return false; } };
  if (inside([cx, cy])) return [cx, cy];
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs);
  const miny = Math.min(...ys), maxy = Math.max(...ys);
  let bestPt = null, bestD = Infinity;
  for (let i = 1; i < 17; i++) for (let j = 1; j < 17; j++) {
    const p = [minx + (maxx - minx) * i / 17, miny + (maxy - miny) * j / 17];
    if (!inside(p)) continue;
    const d = Math.hypot(p[0] - cx, p[1] - cy);
    if (d < bestD) { bestD = d; bestPt = p; }
  }
  return bestPt || [ring[0][0], ring[0][1]];
}

// --- CentroidFill の配置点(QGIS QgsCentroidFillSymbolLayer 準拠) ---
// 外周リングだけの shoelace 面積重心(QGIS polygonCentroid は穴を引かない)
function extRingCentroid(ring) {
  let a2 = 0, sx = 0, sy = 0;
  for (let i = 0; i < (ring?.length || 0) - 1; i++) {
    const cr = ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    a2 += cr; sx += (ring[i][0] + ring[i + 1][0]) * cr; sy += (ring[i][1] + ring[i + 1][1]) * cr;
  }
  if (Math.abs(a2) <= 1e-15) return null;
  return { area: Math.abs(a2) / 2, pt: [sx / (3 * a2), sy / (3 * a2)] };
}

// 単一リングに対する内外判定(外周リングだけに使う。QGIS pointInPolygon 相当)
function pointInRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] < y && b[1] >= y) || (b[1] < y && a[1] >= y)) {
      if (a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]) <= x) inside = !inside;
    }
  }
  return inside;
}

// GEOS InteriorPointArea 相当(QGIS pointOnSurface): 頂点Y の中央区間中点を
// スキャンラインY とし、その水平線と全リング(外周+穴)の交差 x 区間で
// 最大幅セグメントの中点を返す
function geosPointOnSurfaceRings(rings) {
  let minY = Infinity, maxY = -Infinity;
  for (const r of rings) for (const p of r || []) {
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  if (!Number.isFinite(minY)) return null;
  let loY = minY, hiY = maxY;
  const centreY = (minY + maxY) / 2;
  for (const r of rings) for (const p of r || []) {
    const y = p[1];
    if (y <= centreY) { if (y > loY) loY = y; }
    else if (y < hiY) hiY = y;
  }
  const scanY = (loY + hiY) / 2;
  const xs = [];
  for (const r of rings) {
    for (let i = 1; i < (r?.length || 0); i++) {
      const a = r[i - 1], b = r[i];
      if ((a[1] > scanY && b[1] > scanY) || (a[1] < scanY && b[1] < scanY)) continue;
      if (a[1] === b[1]) continue;
      if (a[1] === scanY && b[1] < scanY) continue;
      if (b[1] === scanY && a[1] < scanY) continue;
      xs.push(a[0] + (scanY - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
    }
  }
  xs.sort((u, v) => u - v);
  let best = 0, mx = null;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const w = xs[i + 1] - xs[i];
    if (w > best) { best = w; mx = (xs[i] + xs[i + 1]) / 2; }
  }
  return mx == null ? null : [mx, scanY];
}

// CentroidFill の配置点列。QGIS 準拠:
// - allParts=false → 最大外周パートのみ、true → 全パート
// - onSurface=false → 外周リングの shoelace 重心(穴は無視)
// - onSurface=true  → 穴あり or 重心が外周の外 → GEOS 式 pointOnSurface、
//   それ以外は外周重心
export function centroidFillPointsGeo(geom, { onSurface = false, allParts = false } = {}) {
  const polys = geom?.type === "Polygon" ? [geom.coordinates]
    : geom?.type === "MultiPolygon" ? (geom.coordinates || []) : [];
  const parts = [];
  for (const rings of polys) {
    const ec = extRingCentroid(rings?.[0] || []);
    if (ec) parts.push({ rings, ...ec });
  }
  if (!parts.length) return [];
  const targets = allParts ? parts
    : [parts.reduce((m, p) => (p.area > m.area ? p : m))];
  return targets.map(({ rings, pt }) =>
    (onSurface && (rings.length > 1 || !pointInRing(rings[0], pt[0], pt[1])))
      ? (geosPointOnSurfaceRings(rings) || pt)
      : pt);
}

// GeometryGenerator(spec.gg)/CentroidFill(spec.centroid) の生成地物展開。
// Cesium(qml-render.js applyGeometryGenerators)の 2D 版として全2Dエンジン
// で共有する。生成地物には合成 spec を __qmlSpec(feature オブジェクト自身)と
// __kasc_gspec(properties、embedProps 時。OL/navara 等の props 参照経路用)へ
// 埋め込む。MapLibre は properties がタイルへ直列化されるため embedProps:false
// にして feature.__qmlSpec のみ参照する
export function qmlExpandGeneratedFeatures(geojson, compiled, { geomGen = true, centroid = true, embedProps = true, useIds = false, decor = null, displacement = false, metersPerPx = TRIM_PX_TO_M, pointPattern = false, triangulateArrow = false, arrowCenterline = false, arrowPolygons = true, gradientMosaic = false, linePattern = false } = {}) {
  if (!compiled?.evaluate || !geojson?.features?.length) return null;
  // 再適用(maplibre の @map_scale 再焼き込み等)で生成地物が増殖しないよう
  // 既存の生成地物を除去してから展開する(冪等)。識別は feature.__qmlSpec
  // (再焼き込みの __kasc_* プロパティ剥がしを通り抜ける)優先
  const isGen = f => f?.__qmlSpec || f?.properties?.__kasc_ggen;
  if (geojson.features.some(isGen))
    geojson.features = geojson.features.filter(f => !isGen(f));
  const extra = [];
  // useIds: properties 直列化される経路(Navara tiled geojson 等)向けに
  // 合成 spec を id 参照化して Map で返す。解決側は props.__kasc_gspec の
  // 数値 id で specMap.get() する
  const specMap = useIds ? new Map() : null;
  let nextId = 0;
  // Navara の polygon tessellator は細長い凹 polygon(矢印帯)を確実に
  // 三角形化できないため、必要時はここで ear clipping 済みの三角形へ分ける
  const triangulateRing = earClipTriangles;
  // curved ArrowLine の中心線を円弧サンプリングで作る(Navara の細帯
  // polygon が描けない場合の身体部フォールバック)。反復規則は
  // arrowLinePolygonRings と同じく curved+repeat で2頂点おき
  const arrowCenterlineCoords = (coords, decor) => {
    if (!decor?.curved || !coords || coords.length < 3) return coords;
    const clampA = a => a > 2 * Math.PI ? a - 2 * Math.PI : (a < 0 ? a + 2 * Math.PI : a);
    const circleOf = (a, b, c) => {
      const abx = b[0] - a[0], aby = b[1] - a[1], bcx = c[0] - b[0], bcy = c[1] - b[1];
      if (Math.abs(abx * bcy - aby * bcx) < 1e-12) return null;
      const ab2x = (a[0] + b[0]) / 2, ab2y = (a[1] + b[1]) / 2;
      const bc2x = (b[0] + c[0]) / 2, bc2y = (b[1] + c[1]) / 2;
      let cx, cy;
      if (Math.abs(aby) < 1e-15) { cx = ab2x; cy = bc2y - (cx - bc2x) * bcx / bcy; }
      else if (Math.abs(bcy) < 1e-15) { cx = bc2x; cy = ab2y - (cx - ab2x) * abx / aby; }
      else {
        cx = (bc2y - ab2y + bcx * bc2x / bcy - abx * ab2x / aby) / (bcx / bcy - abx / aby);
        cy = bc2y - (cx - bc2x) * bcx / bcy;
      }
      return { cx, cy, r: Math.hypot(a[0] - cx, a[1] - cy) };
    };
    const arcPts = (po, pm, pd) => {
      const c = circleOf(po, pm, pd);
      if (!c) return [po, pd];
      const angleOf = p => clampA(Math.atan2(c.cy - p[1], p[0] - c.cx));
      const ao = angleOf(po), am = angleOf(pm), ad = angleOf(pd);
      const dir = clampA(am - ao) < clampA(am - ad) ? 1 : -1;
      let dd = ad - ao;
      if (dir * dd < 0) dd += dir * 2 * Math.PI;
      const out = [po];
      for (let i = 1; i <= 24; i++) {
        const a = ao + dd * i / 24;
        out.push([c.cx + c.r * Math.cos(a), c.cy - c.r * Math.sin(a)]);
      }
      return out;
    };
    const out = [];
    const append = pts => {
      for (const p of pts) {
        const q = out[out.length - 1];
        if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-12) out.push(p);
      }
    };
    if (!decor.repeated) append(arcPts(coords[0], coords[Math.floor(coords.length / 2)], coords[coords.length - 1]));
    else {
      for (let i = 0; i < coords.length - 1; i += 2) {
        if (coords.length - i >= 3) append(arcPts(coords[i], coords[i + 1], coords[i + 2]));
        else append([coords[i], coords[i + 1]]);
      }
    }
    return out.length >= 2 ? out : coords;
  };
  const push = (f, gspec, geom) => {
    const nf = { type: "Feature", properties: { ...(f.properties || {}), __kasc_ggen: 1 }, geometry: geom };
    nf.__qmlSpec = gspec;
    if (useIds) { nf.properties.__kasc_gspec = ++nextId; specMap.set(nextId, gspec); }
    else if (embedProps) nf.properties.__kasc_gspec = gspec;
    extra.push(nf);
  };
  // 矩形 clip した小ポリゴンで gradient を近似する(Navara のように
  // texture fill を持たないエンジン向け)。外周のみ対象で穴は無視する
  const clipRingRect = (ring, x0, y0, x1, y1) => {
    let pts = ring.filter(p => Array.isArray(p) && p.length >= 2).map(p => [p[0], p[1]]);
    if (pts.length > 1 && Math.abs(pts[0][0] - pts[pts.length - 1][0]) < 1e-12 && Math.abs(pts[0][1] - pts[pts.length - 1][1]) < 1e-12) pts.pop();
    const edges = [
      [p => p[0] >= x0, x0, 0],
      [p => p[0] <= x1, x1, 0],
      [p => p[1] >= y0, y0, 1],
      [p => p[1] <= y1, y1, 1],
    ];
    for (const [inside, fixed, axis] of edges) {
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const cur = pts[i], prev = pts[(i + pts.length - 1) % pts.length];
        const ci = inside(cur), pi = inside(prev);
        if (ci !== pi) {
          const va = axis ? prev[1] : prev[0], vb = axis ? cur[1] : cur[0];
          const t = Math.abs(vb - va) < 1e-15 ? 0 : (fixed - va) / (vb - va);
          const q = [prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t];
          if (pi) out.push(q); else out.push(q);
        }
        if (ci) out.push(cur);
      }
      pts = out;
      if (pts.length < 3) return null;
    }
    return pts.length >= 3 ? pts : null;
  };
  for (const f of geojson.features) {
    if (!f?.geometry) continue;
    let spec = null;
    try { spec = compiled.evaluate(f.properties || {}); } catch (_) { spec = null; }
    if (!spec) continue;
    if (geomGen && spec.gg?.length) {
      for (const part of spec.gg) {
        let gen = null;
        try { gen = evalGeomExpr(part.expr, f.geometry, { units: part.units, vars: compiled.vars || {} }); } catch (_) { gen = null; }
        if (!gen?.type) continue;
        const isPoly = /Polygon/.test(gen.type);
        if (part.kind === "fill" && isPoly) {
          const baseFillParts = part.fillParts || [{ solid: null }];
          // @geometry_part_num 参照の色 DD(25dRenderer 壁面陰影)は
          // MultiPolygon をパート単位の地物へ分け、生成後ジオメトリで再評価する
          const needsPartColors = baseFillParts.some(fp => fp?.ddFillColor?.expression);
          const pieces = needsPartColors
            ? geomExpressionParts(gen).filter(p2 => /Polygon/.test(p2.geometry?.type || ""))
            : [{ geometry: gen, partNum: 1 }];
          for (const piece of pieces) {
            const fillParts = fillPartsForGeometryPart(baseFillParts, gen, piece.partNum, f.properties || {}, compiled.vars || {});
            push(f, { fillParts, outline: part.outline || null }, piece.geometry);
          }
        } else if (part.kind === "line") {
          if (isPoly) {
            // 生成ポリゴンへラインシンボルは境界線として描く(QGIS 準拠)
            const l = part.line || {};
            push(f, { outline: { color: l.color, widthPx: l.widthPx ?? 1, dash: l.dash } }, gen);
          } else if (/Line/.test(gen.type)) {
            push(f, { line: part.line }, gen);
          }
        } else if (part.kind === "marker") {
          if (/Point/.test(gen.type)) {
            push(f, { markers: part.markers }, gen);
          } else if (isPoly) {
            // 生成ポリゴンへのマーカーは内部代表点近似(Cesium 側と同規約)
            const pt = geomInteriorPointGeo(gen);
            if (pt) push(f, { markers: part.markers }, { type: "Point", coordinates: pt });
          }
        }
      }
    }
    if (centroid && spec.centroid?.length && /Polygon/.test(f.geometry?.type || "")) {
      for (const pt of centroidFillPointsGeo(f.geometry, {
        onSurface: !!spec.centroid.opts?.onSurface,
        allParts: !!spec.centroid.opts?.allParts,
      })) {
        push(f, { markers: spec.centroid }, { type: "Point", coordinates: pt });
      }
    }
    // PointPatternFill: テクスチャ fill を持たないエンジン(Navara)向けに、
    // 規則格子点を実地物として生成する経路。2D エンジンは CanvasPattern を
    // 使うため既定では無効(pointPattern:true の時だけ)
    if (pointPattern && /Polygon/.test(f.geometry?.type || "")) {
      const bb0 = geomBbox(f.geometry);
      if (bb0) {
        const lat0 = (bb0[1] + bb0[3]) / 2;
        const mpp0 = Number(metersPerPx) || TRIM_PX_TO_M;
        const degLonPx = mpp0 / Math.max(111319.9 * Math.cos(lat0 * Math.PI / 180), 1e-6);
        const degLatPx = mpp0 / 111319.9;
        for (const fp of spec.fillParts || []) {
          const pp = fp?.pointPattern;
          if (!pp || pp.random || !pp.markers?.length) continue;
          const sxDeg = Math.max(pp.spacingX || 8, 2) * degLonPx;
          const syDeg = Math.max(pp.spacingY || 8, 2) * degLatPx;
          const offX = (pp.offX || 0) * degLonPx, offY = (pp.offY || 0) * degLatPx;
          const dispX = (pp.dispX || 0) * degLonPx, dispY = (pp.dispY || 0) * degLatPx;
          let made = 0, row = 0;
          for (let y = bb0[1] + offY + syDeg / 2; y <= bb0[3] + syDeg && made < 1000; y += syDeg, row++) {
            const x0 = bb0[0] + offX + (row % 2 ? dispX : 0) + sxDeg / 2;
            const yy = y + (row % 2 ? dispY : 0);
            for (let x = x0; x <= bb0[2] + sxDeg && made < 1000; x += sxDeg) {
              let inside = false;
              try { inside = pointInPolygonGeom(x, yy, f.geometry); } catch (_) { }
              if (!inside) continue;
              push(f, { markers: pp.markers }, { type: "Point", coordinates: [x, yy] });
              made++;
            }
          }
        }
      }
    }
    // LinePatternFill/斜線 SimpleFill(hatch): 実 texture fill を持たない
    // エンジン(Navara/gsimaps)向けに、ハッチ線をポリゴン内へクリップした
    // 線地物として生成する経路。間隔・角度は画面 px 基準のため現 m/px で
    // 度換算する(pointPattern 経路と同規約・再生成で縮尺に追従)
    if (linePattern && /Polygon/.test(f.geometry?.type || "")) {
      const bb0 = geomBbox(f.geometry);
      if (bb0 && bb0[2] > bb0[0] && bb0[3] > bb0[1]) {
        const lat0 = (bb0[1] + bb0[3]) / 2;
        const mpp0 = Number(metersPerPx) || TRIM_PX_TO_M;
        const degLonPx = mpp0 / Math.max(111319.9 * Math.cos(lat0 * Math.PI / 180), 1e-6);
        const degLatPx = mpp0 / 111319.9;
        // 角度規約は共有タイルの drawHatch と同じ(画面 y 下向きの px 空間で
        // θ 回転した縦線群)。度座標→(東x+, 南y+)px へ写してクリップする
        const toPx = p => [(p[0] - bb0[0]) / degLonPx, (bb0[3] - p[1]) / degLatPx];
        const toDeg = p => [bb0[0] + p[0] * degLonPx, bb0[3] - p[1] * degLatPx];
        const ringsPx = (f.geometry.type === "Polygon" ? f.geometry.coordinates
          : (f.geometry.coordinates || []).flat()).map(r => (r || []).map(toPx));
        let segBudget = 600; // 巨大ポリゴン×細間隔の際の地物爆発を抑える上限
        for (const fp of spec.fillParts || []) {
          if (segBudget <= 0) break;
          // [角度deg, 色, 幅px] の組を fill part 種別ごとに展開
          const sets = fp?.linePattern
            ? [[fp.linePattern.angleDeg ?? 45, fp.linePattern.color, fp.linePattern.widthPx, fp.linePattern.spacingPx]]
            : fp?.hatch ? (fp.hatch.angles || []).map(a => [a, fp.hatch.color, 1, fp.hatch.spacingPx]) : null;
          if (!sets?.length) continue;
          const off = fp.offsetPx || null;
          for (const [deg0, color, widthPx, spacing0] of sets) {
            const spacingPx = Math.max(spacing0 || 4, 2);
            const th = (Number(deg0) || 0) * Math.PI / 180;
            // drawHatch は rotate(θ) した縦線 → 原点 k·s·(cosθ,sinθ)・
            // 方向 (−sinθ,cosθ) の直線群。法線 n=(cosθ,sinθ) で p·n=c と表す
            const nx = Math.cos(th), ny = Math.sin(th);
            const dx = -Math.sin(th), dy = Math.cos(th);
            const cOff = (off?.[0] || 0) * nx + (off?.[1] || 0) * ny;
            let pMin = Infinity, pMax = -Infinity;
            for (const ring of ringsPx) for (const p of ring) {
              const v = p[0] * nx + p[1] * ny;
              if (v < pMin) pMin = v;
              if (v > pMax) pMax = v;
            }
            if (!Number.isFinite(pMin)) continue;
            const k0 = Math.ceil((pMin - cOff) / spacingPx), k1 = Math.floor((pMax - cOff) / spacingPx);
            for (let k = k0; k <= k1 && segBudget > 0; k++) {
              const c = k * spacingPx + cOff; // 直線 {p·n = c}、点 p(t)=c·n+t·d
              const ts = [];
              for (const ring of ringsPx) {
                for (let i = 0; i < ring.length - 1; i++) {
                  const a = ring[i], b = ring[i + 1];
                  const ex = b[0] - a[0], ey = b[1] - a[1];
                  const den = dx * ey - dy * ex;
                  if (Math.abs(den) < 1e-9) continue;
                  const t = ((a[0] - c * nx) * ey - (a[1] - c * ny) * ex) / den;
                  const u = ((c * nx + t * dx - a[0]) * ex + (c * ny + t * dy - a[1]) * ey) / (ex * ex + ey * ey);
                  if (u < -1e-9 || u > 1 + 1e-9) continue;
                  if (!ts.some(v => Math.abs(v - t) < 1e-4)) ts.push(t);
                }
              }
              if (ts.length < 2) continue;
              ts.sort((a, b) => a - b);
              // 交点区間ごとに中点の包含判定(穴・MultiPolygon・頂点接触を吸収)
              for (let i = 0; i + 1 < ts.length && segBudget > 0; i++) {
                const tm = (ts[i] + ts[i + 1]) / 2;
                const md = toDeg([c * nx + tm * dx, c * ny + tm * dy]);
                if (!pointInPolygonGeom(md[0], md[1], f.geometry)) continue;
                const p0 = toDeg([c * nx + ts[i] * dx, c * ny + ts[i] * dy]);
                const p1 = toDeg([c * nx + ts[i + 1] * dx, c * ny + ts[i + 1] * dy]);
                push(f, { line: { color, widthPx: Math.max(widthPx || 1, 0.5), cap: "butt" } },
                  { type: "LineString", coordinates: [p0, p1] });
                segBudget--;
              }
            }
          }
        }
      }
    }
    // GradientFill: 実 texture を持たないエンジンでは、bbox 正規化座標で
    // 色を評価した小矩形モザイクへ分解する。 radial/linear の主要ケースのみ
    if (gradientMosaic && /Polygon/.test(f.geometry?.type || "")) {
      const bb = geomBbox(f.geometry);
      if (bb && bb[2] > bb[0] && bb[3] > bb[1]) {
        const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
        const parseRef = (s, dflt) => {
          const m = String(s || "").split(",").map(Number);
          return m.length >= 2 && m.every(Number.isFinite) ? [m[0], m[1]] : dflt;
        };
        for (const fp of spec.fillParts || []) {
          const gr = fp?.gradient;
          if (!gr?.color1 || !gr?.color2) continue;
          const r1 = parseRef(gr.ref1, [0.5, 0]), r2 = parseRef(gr.ref2, [0.5, 1]);
          const nx = 20, ny = 20, dx = (bb[2] - bb[0]) / nx, dy = (bb[3] - bb[1]) / ny;
          for (const poly of polys) {
            const ring = poly?.[0];
            if (!ring?.length) continue;
            for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
              const x0 = bb[0] + dx * ix, x1 = x0 + dx, y0 = bb[1] + dy * iy, y1 = y0 + dy;
              const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
              const clipped = clipRingRect(ring, x0, y0, x1, y1);
              if (!clipped) continue;
              const u = (cx - bb[0]) / (bb[2] - bb[0]);
              const v = (bb[3] - cy) / (bb[3] - bb[1]); // bbox 上端を 0、下端を 1
              let t;
              if (gr.type === "radial") {
                const rx = r2[0] - r1[0], ry = r2[1] - r1[1];
                const den = Math.max(Math.hypot(rx, ry), 1e-9);
                t = Math.hypot(u - r1[0], v - r1[1]) / den;
              } else {
                const rx = r2[0] - r1[0], ry = r2[1] - r1[1];
                const den = Math.max(rx * rx + ry * ry, 1e-9);
                t = ((u - r1[0]) * rx + (v - r1[1]) * ry) / den;
              }
              t = Math.max(0, Math.min(1, t));
              if (gr.spread === 1) t = Math.abs((t % 2 + 2) % 2 - 1); // reflect 近似
              const col = [0, 1, 2, 3].map(k => (gr.color1[k] ?? 1) + ((gr.color2[k] ?? 1) - (gr.color1[k] ?? 1)) * t);
              push(f, { fillParts: [{ solid: col }] }, { type: "Polygon", coordinates: [[...clipped, clipped[0]]] });
            }
          }
        }
      }
    }
    // RandomMarkerFill: 規則格子タイルではなく、ポリゴン内へ seed 固定の
    // 乱数点を実地物として生成する。count_method=0(個数直接)を正確に再現し、
    // 面積密度は現在の m/px から近似換算する
    if (/Polygon/.test(f.geometry?.type || "")) {
      for (const fp of spec.fillParts || []) {
        const pp = fp?.pointPattern;
        if (!pp?.random || !pp.markers?.length) continue;
        let count = Math.max(Math.round(pp.count || 0), 0);
        if (!count) {
          try {
            count = randomFillDensityCount(f.geometry, metersPerPx,
              Math.max(pp.spacingX * pp.spacingY, 1));
          } catch (_) { count = 0; }
        }
        count = Math.min(count, 400);
        if (!count) continue;
        // QGIS は geom.randomPointsInPolygon(count, seed) を各地物へ独立に
        // 適用する。地物順序や生成済み件数を seed に混ぜると合同ポリゴンの
        // 配置が崩れるため、三角形面積重み付き + mt19937 の共有実装で生成する
        for (const pt of qgisRandomPointsInPolygonGeom(f.geometry, count, Number(pp.seed) || 0)) {
          push(f, { markers: pp.markers }, { type: "Point", coordinates: pt });
        }
      }
    }
    // ---- 線装飾(MarkerLine/HashLine/ArrowLine/LinearReferencing/
    // InterpolatedLine)の生成地物展開。スクリーン px 基準の装飾を
    // TRIM_PX_TO_M(2.8m/px=縮尺1:1万)で度換算した固定サイズ近似
    // (linref/trim と同規約)。生成地物のみ追加し、基線の描画抑制は
    // 各エンジンの spec 解決側で decor 種別を見て行う
    if (decor && /Line|Polygon/.test(f.geometry?.type || "")) {
      const lat = (() => { try {
        const bb = geomBbox(f.geometry); return bb ? (bb[1] + bb[3]) / 2 : 0;
      } catch (_) { return 0; } })();
      const degPerPx = (Number(metersPerPx) || TRIM_PX_TO_M) / Math.max(111319.9 * Math.cos(lat * Math.PI / 180), 1e-6);
      const px = v => (Number(v) || 0) * degPerPx;
      const shim = { getType: () => f.geometry.type, getCoordinates: () => f.geometry.coordinates };
      const lineCoords = () => f.geometry.type === "LineString" ? [f.geometry.coordinates]
        : /Line/.test(f.geometry.type) ? f.geometry.coordinates
        : f.geometry.type === "Polygon" ? f.geometry.coordinates
        : (f.geometry.coordinates || []).flat(1);
      for (const lspec of spec.lines || (spec.line ? [spec.line] : [])) {
        const d = lspec?.decor;
        if (!d) continue;
        // QGIS 4.2+: ExtraItems("x y angle,…")は通常配置とは独立に追加描画される。
        // 座標はレイヤCRS(Canvas 内部では 4326)のため、そのまま生成地物座標に使う。
        if (decor.extraItems !== false && d.extraItems?.length) {
          if (d.kind === "markerline" && d.markers?.length) {
            for (const it of d.extraItems) {
              push(f, { markers: d.markers.map(m => ({ ...m, rotationDeg: (m.rotationDeg || 0) + it.angle })) },
                { type: "Point", coordinates: [it.x, it.y] });
            }
          } else if (d.kind === "hashline" && d.tick) {
            const half = px(d.tick.lengthPx || 4) / 2;
            const tickAng = (d.tick.angleDeg ?? 90) * Math.PI / 180;
            for (const it of d.extraItems) {
              const a = it.angle * Math.PI / 180 + tickAng;
              push(f, { line: { color: d.tick.color, widthPx: d.tick.widthPx } },
                { type: "LineString", coordinates: [
                  [it.x - Math.cos(a) * half, it.y - Math.sin(a) * half],
                  [it.x + Math.cos(a) * half, it.y + Math.sin(a) * half]] });
            }
          }
        }
        if (d.kind === "markerline" && decor.markerline && d.markers?.length) {
          for (const s of markerlineDecorSamples(shim, d, px)) {
            const rot = d.rotateMarker === false ? 0 : s.angle * 180 / Math.PI;
            push(f, { markers: d.markers.map(m => ({ ...m, rotationDeg: (m.rotationDeg || 0) + rot })) },
              { type: "Point", coordinates: [s.x, s.y] });
          }
        } else if (d.kind === "hashline" && decor.hashline && d.tick) {
          const half = px(d.tick.lengthPx || 4) / 2;
          const base = d.rotate === false ? (d.tick.angleDeg || 90) * Math.PI / 180 : 0;
          for (const s of markerlineDecorSamples(shim, d, px)) {
            const a = base + s.angle + ((d.tick.angleDeg || 0) * Math.PI / 180) * (d.rotate === false ? 0 : 1);
            push(f, { line: { color: d.tick.color, widthPx: d.tick.widthPx } },
              { type: "LineString", coordinates: [
                [s.x - Math.cos(a) * half, s.y - Math.sin(a) * half],
                [s.x + Math.cos(a) * half, s.y + Math.sin(a) * half]] });
          }
        } else if (d.kind === "arrowline" && decor.arrow) {
          if (arrowCenterline) {
            for (const c of lineCoords()) {
              const cc = arrowCenterlineCoords(c, d);
              if (cc?.length >= 2) push(f, { line: { color: d.color, widthPx: Math.max(d.tailWidthPx || 1, 1), cap: "round", join: "round" } },
                { type: "LineString", coordinates: cc });
              // Navara は細かく分割した矢印 polygon をドレープへ焼けないことがある。
              // 矢じりは身体部と同色の2本線で近似する(線は確実に描けるため)
              const hl = Math.max(d.headLenPx || 8, 2), hw = Math.max(d.headWidthPx || 5, 1.5), unit = px(1);
              const tip = cc?.[cc.length - 1], prev = cc?.[cc.length - 2];
              if (tip && prev) {
                const ux = (tip[0] - prev[0]) / unit, uy = (tip[1] - prev[1]) / unit;
                const ul = Math.hypot(ux, uy);
                if (ul > 1e-9) {
                  const tx = ux / ul, ty = uy / ul, pxp = -ty, pyp = tx;
                  for (const sgn of [-1, 1]) {
                    const bx = tip[0] + (-tx * hl + pxp * sgn * hw / 2) * unit;
                    const by = tip[1] + (-ty * hl + pyp * sgn * hw / 2) * unit;
                    push(f, { line: { color: d.color, widthPx: Math.max(d.tailWidthPx || 1, 1), cap: "round" } },
                      { type: "LineString", coordinates: [[bx, by], tip] });
                  }
                }
              }
            }
          }
          for (const ring0 of (arrowPolygons ? arrowLinePolygonRings(lineCoords(), d, px) : [])) {
            // curvedArrow は終端で始点と同じ座標を返すことがあり、さらに
            // GeoJSON 閉鎖点を足すと零長辺で tessellation が失敗する。
            // 重複点を除き、外周は GeoJSON 規約の CCW へ正規化する
            const ring = [];
            const samePt = (a, b) => Math.abs(a[0] - b[0]) < 1e-12 && Math.abs(a[1] - b[1]) < 1e-12;
            for (const p of ring0) {
              if (!ring.length || !samePt(ring[ring.length - 1], p)) ring.push(p);
            }
            while (ring.length > 1 && samePt(ring[0], ring[ring.length - 1])) ring.pop();
            let a2 = 0;
            for (let i = 0; i < ring.length; i++) {
              const p = ring[i], q = ring[(i + 1) % ring.length];
              a2 += p[0] * q[1] - q[0] * p[1];
            }
            if (a2 < 0) ring.reverse();
            const gspec = { fillParts: [{ solid: d.color }] };
            const parts = triangulateArrow ? triangulateRing([...ring, ring[0]]) : [ring];
            for (const part of parts) {
              push(f, gspec, { type: "Polygon", coordinates: [[...part, part[0]]] });
            }
          }
        } else if (d.kind === "filledline" && decor.filledline && /Line/.test(f.geometry.type)) {
          // FilledLine: QGIS は線幅の corridor を fill シンボルで塗る。
          // corridor 描画を持たない 2D エンジン向けに、現在の m/px で
          // 線幅 px を度換算したバッファポリゴンを生成する(zoomend 再生成前提)。
          // fill は solid のみ正確、パターン類はコンパイル時警告済みの代表色近似
          const solid = d.fillParts?.find(pt => pt?.solid)?.solid
            ?? d.fillParts?.find(pt => pt?.hatch)?.color
            ?? d.fillParts?.find(pt => pt?.linePattern)?.color
            ?? d.fillParts?.find(pt => pt?.gradient)?.color1
            ?? null;
          const halfDeg = px(d.widthPx || 2) / 2;
          const jn = { bevel: "bevel", miter: "miter", round: "round" }[String(d.join || "bevel")] || "bevel";
          const cp = { butt: "butt", square: "square", round: "round" }[String(lspec.cap || "butt")] || "butt";
          const gspec = { fillParts: solid ? [{ solid }] : [] };
          if (d.outline?.color) {
            gspec.outline = { color: d.outline.color, widthPx: d.outline.widthPx ?? 1 };
          }
          const parts = f.geometry.type === "LineString" ? [f.geometry.coordinates]
            : (f.geometry.coordinates || []);
          const rings = [];
          for (const c of parts) {
            const ring = bufferPolylinePlanar(c, halfDeg, { join: jn, cap: cp });
            if (ring) rings.push(ring);
          }
          for (const ring of rings) {
            push(f, gspec, { type: "Polygon", coordinates: [ring] });
          }
          // 基線の太線 fallback を描かないよう元地物側へ抑制印を付ける。
          // エンジンは spec.line.decor.kind==="filledline" でも corridor 生成が
          // 有効なら stroke を抑える(Leaflet/MapLibre の styleFn 側で判定)
        } else if (d.kind === "linref" && decor.linref && /Line/.test(f.geometry.type)) {
          for (const smp of linRefSamplesGeojson(f.geometry, d)) {
            const nf = { type: "Feature", properties: {
              ...(f.properties || {}), __kasc_ggen: 1, __kasc_lronly: 1,
              __kasc_lrt: linRefFormatText(smp.dist, d.num),
              __kasc_lrr: d.rotate ? -(smp.angle * 180 / Math.PI) : 0,
              __kasc_lro: (d.labelOffsetPx || [0, 0]).join(","),
            }, geometry: { type: "Point", coordinates: smp.coord } };
            nf.__qmlSpec = d.showMarker && d.markers?.length ? { markers: d.markers } : { markers: [] };
            if (useIds) { nf.properties.__kasc_gspec = ++nextId; specMap.set(nextId, nf.__qmlSpec); }
            else if (embedProps) nf.properties.__kasc_gspec = nf.__qmlSpec;
            extra.push(nf);
          }
        } else if (d.kind === "interpolated" && decor.interpolated && /LineString/.test(f.geometry.type)) {
          for (const sf of splitInterpolatedGeojson(f.geometry, f.properties)) {
            const iseg = Number(sf.properties?.__kasc_iseg) || 0;
            const w = Math.max((d.w1 || 1) + ((d.w2 || d.w1 || 1) - (d.w1 || 1)) * iseg, 0.5);
            const nf = { type: "Feature", properties: { ...(f.properties || {}), __kasc_ggen: 1 }, geometry: sf.geometry };
            nf.__qmlSpec = { line: { color: interpolatedColorAt(d, iseg), widthPx: w } };
            if (useIds) { nf.properties.__kasc_gspec = ++nextId; specMap.set(nextId, nf.__qmlSpec); }
            else if (embedProps) nf.properties.__kasc_gspec = nf.__qmlSpec;
            extra.push(nf);
          }
        }
      }
    }
  }
  // ---- pointDisplacement: 近接点をリング/グリッド配置へ再配置する。
  // 地物ジオメトリを変位させる描画近似(QGIS の member 描画)。元座標は
  // f.__qmlOrigGeom へ退避し再適用時に復元して冪等にする
  if (displacement && compiled.cluster?.kind === "displacement") {
    // まず過去の変位を復元
    for (const f of geojson.features) {
      if (f?.__qmlOrigGeom) { f.geometry = f.__qmlOrigGeom; delete f.__qmlOrigGeom; }
    }
    const pts = geojson.features.filter(f => /Point/.test(f?.geometry?.type || "") && !f?.__qmlSpec);
    const cl = compiled.cluster;
    // グルーピング距離: distancePx を度換算(代表緯度は地物重心)。
    // tolerance は grouping 専用で、リング半径は QGIS 同様にシンボル
    // 対角長から決める(従来は tolerance を半径に使い過大だった)
    let latSum = 0, latN = 0;
    for (const f of pts) { const c = f.geometry.coordinates; if (c?.length >= 2) { latSum += c[1]; latN++; } }
    const latRef = latN ? latSum / latN : 0;
    const cosRef = Math.max(Math.cos(latRef * Math.PI / 180), 1e-6);
    const mpp = Number(metersPerPx) || TRIM_PX_TO_M;
    const degLatPerPx = mpp / 111319.9;
    const degLonPerPx = degLatPerPx / cosRef;
    const threshLat = Math.max((cl.distancePx || 40) * degLatPerPx, 1e-9);
    const groups = [];
    for (const f of pts) {
      const c = f.geometry.type === "Point" ? f.geometry.coordinates : f.geometry.coordinates?.[0];
      if (!c) continue;
      const g = groups.find(g => Math.hypot((c[0] - g.x) * cosRef, c[1] - g.y) < threshLat);
      if (g) {
        g.members.push(f);
        g.x = g.members.reduce((s, m) => s + (m.geometry.type === "Point" ? m.geometry.coordinates[0] : m.geometry.coordinates[0][0]), 0) / g.members.length;
        g.y = g.members.reduce((s, m) => s + (m.geometry.type === "Point" ? m.geometry.coordinates[1] : m.geometry.coordinates[0][1]), 0) / g.members.length;
      } else groups.push({ x: c[0], y: c[1], members: [f] });
    }
    const place = String(cl.ringStyle || "ring").toLowerCase();
    const diagOf = f => {
      try {
        const mk = compiled.evaluate?.(f.properties || {})?.markers?.[0];
        return Math.max(mk?.sizePx || 0, mk?.widthPx || 0, mk?.heightPx || 0, 8) + 2;
      } catch (_) { return 10; }
    };
    for (const g of groups) {
      if (g.members.length < 2) continue;
      g.x = g.members.reduce((s, m) => s + (m.geometry.type === "Point" ? m.geometry.coordinates[0] : m.geometry.coordinates[0][0]), 0) / g.members.length;
      g.y = g.members.reduce((s, m) => s + (m.geometry.type === "Point" ? m.geometry.coordinates[1] : m.geometry.coordinates[0][1]), 0) / g.members.length;
      const n = g.members.length;
      const diag = Math.max(...g.members.map(diagOf));
      const addPx = cl.circleRadiusAdditionPx || 0;
      const shifts = [];
      let circlePx = -1;
      const gridSegs = [];
      if (place === "grid") {
        let gridSize = Math.ceil(Math.sqrt(n));
        if (n - (gridSize - 1) ** 2 < gridSize) gridSize -= 1;
        const userR = ((diag / 2 + diag / 2) + diag) / 2 + addPx;
        let rem = n, yi = 0;
        while (rem > 0) {
          for (let xi = 0; xi < gridSize && rem > 0; xi++, rem--) shifts.push([xi * userR, yi * userR]);
          yi++;
        }
        const cc = -userR * (gridSize - 1) / 2;
        for (const sh of shifts) { sh[0] += cc; sh[1] += cc; }
        for (let i = 0; i < shifts.length; i++) {
          if (i + 1 < shifts.length && (i + 1) % gridSize !== 0) gridSegs.push([shifts[i], shifts[i + 1]]);
          if (i + gridSize < shifts.length) gridSegs.push([shifts[i], shifts[i + gridSize]]);
        }
      } else if (place === "concentric") {
        const firstR = diag / 2 + diag / 2;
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
      } else {
        const r = Math.max(diag / 2, n * diag / (2 * Math.PI)) + addPx;
        for (let i = 0; i < n; i++) {
          const a = i * 2 * Math.PI / n;
          shifts.push([r * Math.sin(a), r * Math.cos(a)]);
        }
        circlePx = r;
      }
      g.members.forEach((f, i) => {
        const [dx, dy] = shifts[i] || [0, 0];
        f.__qmlOrigGeom = f.geometry;
        const nx = g.x + dx * degLonPerPx;
        const ny = g.y - dy * degLatPerPx;
        f.geometry = f.geometry.type === "Point"
          ? { type: "Point", coordinates: [nx, ny] }
          : { type: "MultiPoint", coordinates: [[nx, ny]] };
      });
      // 輪郭円/グリッド線と centerSymbol を生成地物として追加する。
      // これにより Leaflet/OL/GSI/Navara でも Cesium と同じ構成要素へ分解できる
      if (cl.circleColor && circlePx > 0) {
        const ring = [];
        for (let i = 0; i <= 48; i++) {
          const a = i / 48 * 2 * Math.PI;
          ring.push([g.x + Math.sin(a) * circlePx * degLonPerPx,
            g.y - Math.cos(a) * circlePx * degLatPerPx]);
        }
        push(g.members[0], { line: { color: cl.circleColor, widthPx: cl.circleWidthPx ?? 1.5 } },
          { type: "LineString", coordinates: ring });
      }
      for (const [[ax, ay], [bx, by]] of gridSegs) {
        if (!cl.circleColor) break;
        push(g.members[0], { line: { color: cl.circleColor, widthPx: cl.circleWidthPx ?? 1.5 } },
          { type: "LineString", coordinates: [
            [g.x + ax * degLonPerPx, g.y - ay * degLatPerPx],
            [g.x + bx * degLonPerPx, g.y - by * degLatPerPx]] });
      }
      const centerMarkers = compiled.clusterCenterMarkers?.(n);
      if (centerMarkers?.length) {
        push(g.members[0], { markers: centerMarkers }, { type: "Point", coordinates: [g.x, g.y] });
      }
    }
  }
  if (extra.length) geojson.features = geojson.features.concat(extra);
  return specMap;
}

// GeoJSON(4326) LineString/MultiLineString → QGIS 同様にソース座標単位(度)
// で標点サンプルして 4326 座標を返す。labelOffsetPx は基準縮尺
// (TRIM_PX_TO_M=2.8m/px)換算で座標へ直接焼き込む(回転時は線方向系、
// 非回転時は画面系)。dist ラベルもソース単位(度)の累積距離
export function linRefSamplesGeojson(geom, decor) {
  const parts = geom?.type === "LineString" ? [geom.coordinates]
    : geom?.type === "MultiLineString" ? geom.coordinates : [];
  const [lox, loy] = decor?.labelOffsetPx || [0, 0];
  const dxm = (lox || 0) * TRIM_PX_TO_M, dym = (loy || 0) * TRIM_PX_TO_M;
  const rot = !!decor?.rotate;
  const out = [];
  for (const c of parts) {
    for (const s of linRefSamplesPlanar([c], decor?.interval, decor || {})) {
      // オフセット(px→m 換算)はメルカトル m 空間で適用して 4326 へ戻す
      const [mx, my] = ll2m([s.x, s.y]);
      const ca = Math.cos(s.angle), sa = Math.sin(s.angle);
      const x = rot ? mx + dxm * ca + dym * sa : mx + dxm;
      const y = rot ? my + dxm * sa - dym * ca : my - dym;
      const [lon, lat] = m2ll([x, y]);
      out.push({ coord: [lon, lat], angle: s.angle, dist: s.dist });
    }
  }
  return out;
}

// GeoJSON(4326) LineString/MultiLineString を弧長で n 等分したセグメント
// 地物へ分解する(InterpolatedLine の Leaflet/Navara 近似用)。
// 各地物の properties には __kasc_iseg={f:弧長中央比率} と元 properties を継承
export function splitInterpolatedGeojson(geom, baseProps, n = 24) {
  const parts = geom?.type === "LineString" ? [geom.coordinates]
    : geom?.type === "MultiLineString" ? geom.coordinates : [];
  const out = [];
  for (const c of parts) {
    const segs = splitLinePlanar(c.map(ll2m), n);
    for (const s of segs) {
      out.push({
        type: "Feature",
        properties: { ...(baseProps || {}), __kasc_iseg: s.mid },
        geometry: { type: "LineString", coordinates: s.coords.map(m2ll) },
      });
    }
  }
  return out;
}

// InterpolatedLine のセグメント地物(__kasc_iseg)に色・幅を焼き込む。
// evaluate 済み spec の line.decor を参照する
export function interpolatedSegmentStyle(decor, f) {
  return {
    color: rgbaToCss(interpolatedColorAt(decor, f)),
    width: Math.max((decor.w1 || 1) + ((decor.w2 || decor.w1 || 1) - (decor.w1 || 1)) * f, 0.5),
  };
}

// 平面座標列を弧長で n 等分する。[{coords, mid}] mid=区間中央の弧長比率
// (InterpolatedLine の線分細分化用)
function splitLinePlanar(coords, n) {
  if (!coords || coords.length < 2 || !(n > 0)) return [];
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    const dx = coords[i][0] - coords[i - 1][0], dy = coords[i][1] - coords[i - 1][1];
    cum.push(cum[i - 1] + Math.hypot(dx, dy));
  }
  const total = cum[cum.length - 1];
  if (!(total > 0)) return [];
  const at = d => {
    let j = 1;
    while (j < cum.length - 1 && cum[j] < d) j++;
    const f = Math.min(1, (d - cum[j - 1]) / Math.max(cum[j] - cum[j - 1], 1e-12));
    return [coords[j - 1][0] + (coords[j][0] - coords[j - 1][0]) * f,
      coords[j - 1][1] + (coords[j][1] - coords[j - 1][1]) * f];
  };
  const out = [];
  for (let i = 0; i < n; i++) {
    const d0 = total * i / n, d1 = total * (i + 1) / n;
    const seg = [at(d0)];
    for (let j = 1; j < coords.length; j++) {
      if (cum[j] > d0 && cum[j] < d1) seg.push(coords[j]);
    }
    seg.push(at(d1));
    if (seg.length >= 2) out.push({ coords: seg, mid: (i + 0.5) / n });
  }
  return out;
}

// InterpolatedLine 装飾 → 区間分割 Stroke 群。色は interpolatedColorAt
// (ramp 優先)、幅は w1→w2 線形補間(OL は data-driven 幅を持てないため
// セグメント別 Style を生成する近似)
function interpolatedToOlStyles(decor, geom, resolution, OL) {
  const { Style, Stroke, LineString, MultiLineString } = OL;
  if (!LineString || !geom || !Number.isFinite(resolution)) return [];
  const lines = geom.getType() === "MultiLineString" && MultiLineString
    ? geom.getCoordinates() : [geom.getCoordinates()];
  const styles = [];
  const N = 24;
  for (const coords of lines) {
    for (const seg of splitLinePlanar(coords, N)) {
      const w1 = Number.isFinite(decor.w1) ? decor.w1 : 1;
      const w2 = Number.isFinite(decor.w2) ? decor.w2 : w1;
      const w = w1 + (w2 - w1) * seg.mid;
      styles.push(new Style({
        geometry: new LineString(seg.coords),
        stroke: new Stroke({
          color: rgbaToCss(interpolatedColorAt(decor, seg.mid)),
          width: Math.max(w || 1, 0.5),
        }),
      }));
    }
  }
  return styles;
}

// MarkerLine 配置サンプリング。Qgis C++ QgsTemplatedLineSymbolLayerBase の
// renderPolylineInterval/renderPolylineCentral/renderPolylineVertex/
// renderOffsetVertexAlongLine/markerAngle に準拠。
// 戻り値 [{x,y,angle}] — angle は y-up 空間の進行方位(rad)。
// - interval: 距離 offset_along_line から interval 毎(lengthLeft=interval-offset)
// - vertex: 全頂点。閉リングは終端(=始端の重複)を除く。curvepoint は近似として同扱い
// - innervertices: 端点を除く頂点
// - firstvertex/lastvertex: 端点。offset_along_line>0 時は線に沿って
//   +offset/-offset の地点(到達不能なら描かない=C++ と同じ)。place_on_every_part=0
//   なら先頭パートのみ
// - segmentcenter: 各セグメント中点(セグメント角)
// - centralpoint: 全長の半分の地点(所在セグメント角)
// 角度は rotate=1 の場合に適用される: 内点は両隣セグメントの単位ベクトル和
// (C++ _averageAngle)、端点は最近傍非縮退セグメント。average_angle_length>0 は
// interval/centralpoint で地点±avg の2点を結ぶ線の角
export function markerlineDecorSamples(geom, decor, px) {
  const lines = geom.getType() === "LineString" ? [geom.getCoordinates()]
    : (geom.getCoordinates?.() || []);
  const MAX = 500;
  const out = [];
  const eq = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
  const segAng = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const totalLen = c => {
    let l = 0;
    for (let i = 0; i + 1 < c.length; i++)
      l += Math.hypot(c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1]);
    return l;
  };
  // 累積距離 d の点と所在セグメント角(d>total は終点に張り付き)
  const pointAt = (c, d) => {
    let acc = 0;
    for (let i = 0; i + 1 < c.length; i++) {
      const dx = c[i + 1][0] - c[i][0], dy = c[i + 1][1] - c[i][1];
      const len = Math.hypot(dx, dy);
      if (len > 0 && d <= acc + len) {
        const t = (d - acc) / len;
        return { x: c[i][0] + dx * t, y: c[i][1] + dy * t, angle: Math.atan2(dy, dx) };
      }
      acc += len;
    }
    const a = c[c.length - 2], b = c[c.length - 1];
    return { x: b[0], y: b[1], angle: a ? segAng(a, b) : 0 };
  };
  // C++ markerAngle: 内点は前後の非重複頂点を結ぶ2ベクトルの和(_averageAngle)、
  // リング端点は count-2→1、非リング端点は最近傍非縮退セグメント
  const vertexAngle = (c, isRing, i) => {
    const pt = c[i];
    if (isRing || (i > 0 && i < c.length - 1)) {
      let pi = i - 1, ni = i + 1;
      if (isRing && (i === 0 || i === c.length - 1)) { pi = c.length - 2; ni = 1; }
      let prev, next;
      while (pi >= 0) { prev = c[pi]; if (!eq(prev, pt)) break; pi--; }
      while (ni < c.length) { next = c[ni]; if (!eq(next, pt)) break; ni++; }
      if (pi >= 0 && ni < c.length) {
        const a1 = segAng(prev, pt), a2 = segAng(pt, next);
        return Math.atan2(Math.sin(a1) + Math.sin(a2), Math.cos(a1) + Math.cos(a2));
      }
      return 0;
    }
    if (i === 0) {
      for (let j = i; j < c.length - 1; j++)
        if (!eq(c[j], c[j + 1])) return segAng(c[j], c[j + 1]);
    } else {
      for (let j = i; j >= 1; j--)
        if (!eq(c[j - 1], c[j])) return segAng(c[j - 1], c[j]);
    }
    return 0;
  };
  const flags = new Set(String(decor.placement || "interval").toLowerCase().split(/[|,\s]+/).filter(Boolean));
  if (!flags.size) flags.add("interval");
  const off = px(decor.offsetAlongPx || 0) || 0;
  const avg = px(decor.avgAnglePx || 0) || 0;
  const everyPart = decor.everyPart !== false;
  // blank_segments_unit → マップ単位距離 変換(MapUnit は生値、絵単位は px 経由)
  const blankConv = v => {
    const u = String(decor.blankSegmentsUnit || "MM");
    if (u === "MapUnit" || u === "MetersInMapUnits" || u === "RenderMetersInMapUnits") return v;
    return px(sizeToPx(v, u) || 0);
  };
  // QGIS 4.2+: trim_distance_start/end は templated line の配置計算にも効く。
  // Percentage は元ライン全長比、MapUnit/MetersInMapUnits は座標単位、
  // 絵単位は px 経由で現在縮尺換算する。
  const trimConv = (v, unit, total) => {
    const n = Number(v) || 0;
    if (!n) return 0;
    const u = String(unit || "MM");
    if (u === "Percentage") return total * n / 100;
    if (u === "MapUnit" || u === "MetersInMapUnits" || u === "RenderMetersInMapUnits") return n;
    return px(sizeToPx(n, u) || 0);
  };
  let partIdx = -1;
  let firstPart = true;
  for (const c0 of lines) {
    if (!c0 || c0.length < 2) continue;
    let c = c0;
    const ts0 = Number(decor.trimStartNum) || 0, te0 = Number(decor.trimEndNum) || 0;
    if (ts0 || te0) {
      const total0 = totalLen(c0);
      c = trimCoordsPlanar(c0,
        trimConv(ts0, decor.trimStartUnit, total0),
        trimConv(te0, decor.trimEndUnit, total0));
      if (!c || c.length < 2) continue;
    }
    partIdx++;
    const isFirst = firstPart; firstPart = false;
    if (out.length >= MAX) break;
    const n = c.length;
    const isRing = n > 2 && eq(c[0], c[n - 1]);
    const total = totalLen(c);
    // blank_segments: [start,end] 内の距離の標点は描画しない(C++ BlankSegmentsWalker)
    const cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
    const blank = blankCheckForPart(decor, partIdx, blankConv);
    const windowAngle = d => {
      if (!(avg > 0)) return undefined;
      const a = pointAt(c, Math.max(0, d - avg));
      const b = pointAt(c, Math.min(total, d + avg));
      return Math.atan2(b.y - a.y, b.x - a.x);
    };
    if (flags.has("interval")) {
      const stepMap = Math.max(px(decor.intervalPx || 30), 1e-6);
      let d = off;
      // C++: 閉リングでは offset を全長で fmod する
      if (isRing && total > 0 && off !== 0) d = ((off % total) + total) % total;
      for (; d <= total && out.length < MAX; d += stepMap) {
        if (blank && blank(d)) continue;
        const s = pointAt(c, Math.min(d, total));
        const wa = windowAngle(d);
        out.push({ x: s.x, y: s.y, angle: wa !== undefined ? wa : s.angle });
      }
    }
    if (flags.has("vertex") || flags.has("curvepoint")) {
      const m = isRing ? n - 1 : n;
      for (let i = 0; i < m && out.length < MAX; i++) {
        if (blank && blank(cum[i])) continue;
        out.push({ x: c[i][0], y: c[i][1], angle: vertexAngle(c, isRing, i) });
      }
    }
    if (flags.has("innervertices")) {
      const m = isRing ? n - 1 : n;
      for (let i = 1; i < m - 1 && out.length < MAX; i++) {
        if (blank && blank(cum[i])) continue;
        out.push({ x: c[i][0], y: c[i][1], angle: vertexAngle(c, isRing, i) });
      }
    }
    if (flags.has("segmentcenter")) {
      for (let i = 0; i + 1 < n && out.length < MAX; i++) {
        if (eq(c[i], c[i + 1])) continue;
        if (blank && blank((cum[i] + cum[i + 1]) / 2)) continue;
        out.push({ x: (c[i][0] + c[i + 1][0]) / 2, y: (c[i][1] + c[i + 1][1]) / 2,
          angle: segAng(c[i], c[i + 1]) });
      }
    }
    // offset_along_line は C++ 同様 First/LastVertex にのみ適用される
    if (flags.has("firstvertex") && (everyPart || isFirst)) {
      if (off > 0 && off <= total) { if (!blank || !blank(off)) out.push(pointAt(c, off)); }
      else if (off <= 0 && (!blank || !blank(0)))
        out.push({ x: c[0][0], y: c[0][1], angle: vertexAngle(c, isRing, 0) });
    }
    if (flags.has("lastvertex") && (everyPart || isFirst)) {
      if (off > 0 && off <= total) { if (!blank || !blank(total - off)) out.push(pointAt(c, total - off)); }
      else if (off <= 0 && (!blank || !blank(total)))
        out.push({ x: c[n - 1][0], y: c[n - 1][1], angle: vertexAngle(c, isRing, n - 1) });
    }
    if (flags.has("centralpoint")) {
      const d = total / 2;
      if (!blank || !blank(d)) {
        const s = pointAt(c, d);
        const wa = windowAngle(d);
        out.push({ x: s.x, y: s.y, angle: wa !== undefined ? wa : s.angle });
      }
    }
  }
  return out;
}

// --- ArrowLine: QGIS C++ QgsArrowSymbolLayer の straightArrow/curvedArrow/
// renderPolyline を y-up 平面座標へ移植。
// lines: [[x,y]...] (地図単位), px: px→地図単位変換, 戻り値: 外周リング配列
// [[ [x,y],... ]...] (未閉合)。C++ は矢印全体(始点→終点)を1ポリゴンとして
// Fill サブシンボルで塗る。head_length=線方向の矢頭長、head_thickness=
// ±垂直方向への張出し(全幅は2倍)、arrow_width=胴体幅、arrow_start_width=尾幅。
// head_type: 0=末尾(HeadSingle) 1=反転(HeadReversed) 2=両端(HeadDouble)
// arrow_type: 0=両側(ArrowPlain) 1=左半(ArrowLeftHalf) 2=右半(ArrowRightHalf)
// is_curved=1: 3点外接円弧に沿った矢印(2点なら直線フォールバック)
// is_repeated=1: curved は2頂点おきの3連、直線は全セグメントごとに描く
// spiralArcTo は半径線形補間のアルキメデス螺旋で近似(C++ 自体も円弧近似)
export function arrowLinePolygonRings(lines, decor, px) {
  const HL = px(decor.headLenPx || 0) || px(9);   // 矢頭の線方向長(head_length)
  const HT = px(decor.headWidthPx || 0) || px(9); // 矢頭の半幅(head_thickness)
  const W = px(decor.tailWidthPx || 0);           // 胴体幅(arrow_width)
  const SW = px(decor.startWidthPx ?? W) || 0;    // 尾幅(arrow_start_width)
  const OFF = px(decor.offsetPx || 0);
  const headType = decor.headType | 0;
  const arrowType = decor.arrowType | 0;
  const drawR = arrowType === 0 || arrowType === 2; // ArrowRightHalf=右側のみ
  const drawL = arrowType === 0 || arrowType === 1; // ArrowLeftHalf=左側のみ
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  // ---- C++ straightArrow そのまま
  const straight = (po0, pd0) => {
    let po = [...po0], pd = [...pd0];
    let len = dist(po, pd);
    if (len < 1e-12) return null;
    // 矢頭が入らない短さなら C++ と同じく端点をずらして矢頭だけ描く
    if (headType === 0 && len < HL) {
      po = [pd[0] - (pd[0] - po[0]) / len * HL, pd[1] - (pd[1] - po[1]) / len * HL];
      len = HL;
    } else if (headType === 1 && len < HL) {
      pd = [po[0] + (pd[0] - po[0]) / len * HL, po[1] + (pd[1] - po[1]) / len * HL];
      len = HL;
    } else if (headType === 2 && len < 2 * HL) {
      const vx = (pd[0] - po[0]) / len * HL, vy = (pd[1] - po[1]) / len * HL;
      const mx = (po[0] + pd[0]) / 2, my = (po[1] + pd[1]) / 2;
      po = [mx - vx, my - vy]; pd = [mx + vx, my + vy]; len = 2 * HL;
    }
    const body = len - HL;
    const ux = (pd[0] - po[0]) / len, uy = (pd[1] - po[1]) / len;
    const vx = -uy, vy = ux;
    po = [po[0] + vx * OFF, po[1] + vy * OFF];
    pd = [pd[0] + vx * OFF, pd[1] + vy * OFF];
    const at = (t, s) => [po[0] + ux * t + vx * s, po[1] + uy * t + vy * s];
    const ring = [];
    if (headType === 2) {
      ring.push(po);
      if (drawR) ring.push(at(HL, HT), at(HL, W / 2), at(body, W / 2), at(body, HT));
      ring.push(pd);
      if (drawL) ring.push(at(body, -HT), at(body, -W / 2), at(HL, -W / 2), at(HL, -HT));
    } else if (headType === 0) {
      if (drawR) ring.push(at(0, SW / 2), at(body, W / 2), at(body, HT));
      else ring.push(po);
      ring.push(pd);
      if (drawL) ring.push(at(body, -HT), at(body, -W / 2), at(0, -SW / 2));
      else ring.push(po);
    } else { // HeadReversed: 矢頭は po 側
      ring.push(po);
      if (drawR) ring.push(at(HL, HT), at(HL, W / 2), [pd[0] + vx * SW / 2, pd[1] + vy * SW / 2]);
      else ring.push(pd);
      if (drawL) ring.push([pd[0] - vx * SW / 2, pd[1] - vy * SW / 2], at(HL, -W / 2), at(HL, -HT));
      else ring.push(pd);
    }
    return ring;
  };

  // ---- C++ pointsToCircle/clampAngle/circlePoint の移植
  const circleOf = (a, b, c) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], bcx = c[0] - b[0], bcy = c[1] - b[1];
    if (Math.abs(abx * bcy - aby * bcx) < 0.001) return null;
    const ab2x = (a[0] + b[0]) / 2, ab2y = (a[1] + b[1]) / 2;
    const bc2x = (b[0] + c[0]) / 2, bc2y = (b[1] + c[1]) / 2;
    let cx, cy;
    if (aby === 0) { cx = ab2x; cy = bc2y - (cx - bc2x) * bcx / bcy; }
    else if (bcy === 0) { cx = bc2x; cy = ab2y - (cx - ab2x) * abx / aby; }
    else {
      cx = (bc2y - ab2y + bcx * bc2x / bcy - abx * ab2x / aby) / (bcx / bcy - abx / aby);
      cy = bc2y - (cx - bc2x) * bcx / bcy;
    }
    return { cx, cy, r: Math.hypot(a[0] - cx, a[1] - cy) };
  };
  const clampA = a => a > 2 * Math.PI ? a - 2 * Math.PI : (a < 0 ? a + 2 * Math.PI : a);

  // ---- C++ curvedArrow。pathArcTo/spiralArcTo は角度・半径とも線形補間で
  // サンプリング(spiralArcTo 自体も中間点を経由する円弧2本の近似)
  const curved = (po0, pm0, pd0) => {
    const c = circleOf(po0, pm0, pd0);
    if (!c) return straight(po0, pd0);
    let { cx, cy, r: R } = c;
    const angleOf = p => clampA(Math.atan2(cy - p[1], p[0] - cx));
    const ao = angleOf(po0), am = angleOf(pm0), ad = angleOf(pd0);
    const dir = clampA(am - ao) < clampA(am - ad) ? 1 : -1;
    const aType = arrowType === 2 ? dir : (arrowType === 1 ? -dir : 0);
    let delta = ad - ao;
    if (dir * delta < 0) delta += dir * 2 * Math.PI;
    const len = dist(po0, pd0);
    if (Math.abs(delta) < Math.PI &&
      ((headType === 0 && len < HL) || (headType === 1 && len < HL) ||
       (headType === 2 && len < 2 * HL))) {
      return straight(po0, pd0);
    }
    R += OFF;
    const cPt = (r, a) => [cx + r * Math.cos(a), cy - r * Math.sin(a)];
    const po = cPt(R, ao), pd = cPt(R, ad);
    const headAngle = dir * Math.atan(HL / R);
    const arc = (ring, r, a0, a1, d, n = 16) => {
      let dd = a1 - a0;
      if (d * dd < 0) dd += d * 2 * Math.PI;
      for (let i = 1; i <= n; i++) ring.push(cPt(r, a0 + dd * i / n));
    };
    const spiral = (ring, a0, r0, a1, r1, d, n = 16) => {
      let dd = a1 - a0;
      if (d * dd < 0) dd += d * 2 * Math.PI;
      for (let i = 1; i <= n; i++) {
        const f = i / n;
        ring.push(cPt(r0 + (r1 - r0) * f, a0 + dd * f));
      }
    };
    const ring = [];
    if (headType === 2) {
      ring.push(po);
      if (aType <= 0) {
        ring.push(cPt(R + dir * HT, ao + headAngle));
        arc(ring, R + dir * W / 2, ao + headAngle, ad - headAngle, dir);
        ring.push(cPt(R + dir * HT, ad - headAngle), pd);
      } else arc(ring, R, ao, ad, dir);
      if (aType >= 0) {
        ring.push(cPt(R - dir * HT, ad - headAngle));
        arc(ring, R - dir * W / 2, ad - headAngle, ao + headAngle, -dir);
        ring.push(cPt(R - dir * HT, ao + headAngle), po);
      } else arc(ring, R, ad, ao, -dir);
    } else if (headType === 0) {
      if (aType <= 0) {
        ring.push(cPt(R + dir * SW / 2, ao));
        spiral(ring, ao, R + dir * SW / 2, ad - headAngle, R + dir * W / 2, dir);
        ring.push(cPt(R + dir * HT, ad - headAngle), pd);
      } else { ring.push(po); arc(ring, R, ao, ad, dir); }
      if (aType >= 0) {
        ring.push(cPt(R - dir * HT, ad - headAngle));
        spiral(ring, ad - headAngle, R - dir * W / 2, ao, R - dir * SW / 2, -dir);
        ring.push(cPt(R + dir * SW / 2, ao));
      } else { arc(ring, R, ad, ao, -dir); ring.push(cPt(R + dir * SW / 2, ao)); }
    } else { // HeadReversed
      ring.push(po);
      if (aType <= 0) {
        ring.push(cPt(R + dir * HT, ao + headAngle), cPt(R + dir * W / 2, ao + headAngle));
        spiral(ring, ao + headAngle, R + dir * W / 2, ad, R + dir * SW / 2, dir);
      } else arc(ring, R, ao, ad, dir);
      if (aType >= 0) {
        ring.push(cPt(R - dir * SW / 2, ad));
        spiral(ring, ad, R - dir * SW / 2, ao + headAngle, R - dir * W / 2, -dir);
        ring.push(cPt(R - dir * HT, ao + headAngle), po);
      } else { ring.push(pd); arc(ring, R, ad, ao, -dir); }
    }
    return ring;
  };

  // ---- C++ renderPolyline: curved 非反復は先端/中央頂点/終端の3点、
  // 反復は2頂点おき。直線反復は全セグメント
  const rings = [];
  const push = r => { if (r && r.length >= 3) rings.push(r); };
  for (const c of lines) {
    if (!c || c.length < 2) continue;
    if (decor.curved) {
      if (!decor.repeated) {
        if (c.length >= 3) push(curved(c[0], c[Math.floor(c.length / 2)], c[c.length - 1]));
        else push(straight(c[0], c[1]));
      } else {
        for (let i = 0; i < c.length - 1; i += 2) {
          if (c.length - i >= 3) push(curved(c[i], c[i + 1], c[i + 2]));
          else push(straight(c[i], c[i + 1]));
        }
      }
    } else if (!decor.repeated) {
      push(straight(c[0], c[c.length - 1]));
    } else {
      for (let i = 0; i + 1 < c.length; i++) push(straight(c[i], c[i + 1]));
    }
  }
  return rings;
}

// MarkerLine/HashLine/ArrowLine の spec.line.decor → OL Style 配列
function decorToOlStyles(decor, geom, resolution, OL) {
  const { Style, Fill, Stroke, Icon, Point, MultiPoint, MultiLineString, Polygon, MultiPolygon, Text } = OL;
  if (!MultiPoint || !MultiLineString || !Polygon || !geom || !Number.isFinite(resolution)) return [];
  const px = v => v * resolution; // 画面px → マップ単位
  // InterpolatedLine/Lineburst: 区間分割 Stroke 群(本体 stroke は抑制される)
  if (decor.kind === "interpolated") {
    return interpolatedToOlStyles(decor, geom, resolution, OL);
  }
  const step = Math.max(px(decor.intervalPx || 30), resolution * 2);
  if (decor.kind === "markerline" && decor.markers?.length) {
    const samples = markerlineDecorSamples(geom, decor, px);
    if (!samples.length) return [];
    const canvas = markerLayersToCanvas(decor.markers);
    // rotate=1(QGIS 既定)は各マーカーを線の局所角で回転させる。
    // OL の Icon.rotation は Style 単位なので点ごとの Style を生成する
    if (decor.rotateMarker === false) {
      return [new Style({
        geometry: new MultiPoint(samples.map(s => [s.x, s.y])),
        image: new Icon({ img: canvas, anchor: [0.5, 0.5], scale: 1 }),
      })];
    }
    return samples.map(s => new Style({
      geometry: new Point([s.x, s.y]),
      image: new Icon({ img: canvas, anchor: [0.5, 0.5], scale: 1, rotation: -s.angle }),
    }));
  }
  if (decor.kind === "hashline" && decor.tick) {
    const t = decor.tick;
    const half = px(t.lengthPx) / 2;
    const tickAng = (t.angleDeg ?? 90) * Math.PI / 180;
    // placement/blank_segments/trim(QGIS 4.2+)も通常マーカー線と同じサンプラーで処理する
    const segs = markerlineDecorSamples(geom, decor, px).map(smp => {
      const a = smp.angle + tickAng - Math.PI / 2; // hash_angle=90 → 線分直交
      const c = Math.cos(a) * half, s = Math.sin(a) * half;
      return [[smp.x - c, smp.y - s], [smp.x + c, smp.y + s]];
    });
    if (!segs.length) return [];
    return [new Style({
      geometry: new MultiLineString(segs),
      stroke: new Stroke({ color: rgbaToCss(t.color), width: Math.max(t.widthPx, 0.5) }),
    })];
  }
  if (decor.kind === "arrowline") {
    // C++ straightArrow/curvedArrow 移植の全ポリゴン(本体+矢頭)を塗る
    const lines = geom.getType() === "LineString" ? [geom.getCoordinates()] : geom.getCoordinates();
    const rings = arrowLinePolygonRings(lines, decor, px).map(r => [...r, r[0]]);
    if (!rings.length) return [];
    return [new Style({
      geometry: MultiPolygon ? new MultiPolygon(rings.map(r => [r]))
        : new Polygon(rings[0] ? [rings[0]] : []),
      fill: new Fill({ color: rgbaToCss(decor.color || [0, 0, 0, 1]) }),
      stroke: null,
    })];
  }
  if (decor.kind === "linref" && Point && Text) {
    // 里程標: 等間隔の標点へ距離ラベル(+任意マーカー)を置く。
    // resolution でオフセット px→地図単位を正確換算する
    const lines = geom.getType() === "LineString" ? [geom.getCoordinates()] : geom.getCoordinates();
    // QGIS は interval をソース座標系(4326=度)で計測するため、3857 ビュー
    // 座標を 4326 へ逆変換してサンプルし、標点をビュー座標へ戻す。
    // dist ラベルもソース単位(度)の累積距離
    const linesDeg = lines.map(l => l.map(m2ll));
    const samples = linRefSamplesPlanar(linesDeg, decor.interval, decor);
    if (!samples.length) return [];
    const tf = decor.text || {};
    const [lox, loy] = decor.labelOffsetPx || [0, 0];
    const dxm = (lox || 0) * resolution, dym = (loy || 0) * resolution;
    const mkCv = decor.showMarker && decor.markers?.length
      ? markerLayersToCanvas(decor.markers) : null;
    const styles = [];
    for (const s of samples) {
      const [vx, vy] = ll2m([s.x, s.y]);
      const ca = Math.cos(s.angle), sa = Math.sin(s.angle);
      // オフセットを線方向系へ回転(rotate 時)または画面系のまま適用(y-up→y-down 反転)
      const px_ = decor.rotate ? vx + dxm * ca + dym * sa : vx + dxm;
      const py_ = decor.rotate ? vy + dxm * sa - dym * ca : vy - dym;
      if (mkCv) styles.push(new Style({
        geometry: new Point([px_, py_]),
        image: new Icon({ img: mkCv, anchor: [0.5, 0.5],
          rotation: decor.rotate ? -s.angle : 0 }),
      }));
      styles.push(new Style({
        geometry: new Point([px_, py_]),
        text: new Text({
          text: linRefFormatText(s.dist + (decor.startMeasure || 0), decor.num),
          font: tf.fontCss || "12px sans-serif",
          fill: new Fill({ color: rgbaToCss(tf.fill || [0, 0, 0, 1]) }),
          stroke: tf.halo
            ? new Stroke({ color: rgbaToCss(tf.halo.color), width: Math.max(tf.halo.widthPx || 1, 1) })
            : undefined,
          rotation: decor.rotate ? -s.angle : 0,
          placement: "point",
          overflow: true,
          textAlign: "center",
        }),
      }));
    }
    return styles;
  }
  return [];
}

// invertedPolygonRenderer 用: 地物ジオメトリを「世界矩形 − 地物リング(穴)」へ
// 変換する GeoJSON 変換(MapLibre/Leaflet は焼き込み時に適用)
const _KASC_WORLD_RING = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
export function applyInvertedMaskGeojson(geojson) {
  for (const f of geojson?.features || []) {
    const g = f?.geometry;
    if (!g) continue;
    // 冪等: 既に世界矩形リングが外周なら再ラップしない(二重適用で
    // マスクが穴扱いされて壊れるのを防ぐ)。シリアライズ経由で別オブジェクト
    // 化しても検出できるよう参照比較ではなく値比較(isWorldMaskRing)で判定
    if (g.type === "Polygon" && !isWorldMaskRing(g.coordinates?.[0])) {
      g.coordinates = [_KASC_WORLD_RING, ...g.coordinates];
    } else if (g.type === "MultiPolygon" && !isWorldMaskRing(g.coordinates?.[0]?.[0])) {
      g.coordinates = [[_KASC_WORLD_RING, ...g.coordinates.flat()]];
    }
  }
}

// --- OpenLayers: feature → ol.style.Style のスタイル関数を生成
export function olQmlStyleFunction(compiled, OL, viewInfo = null) {
  const { Style, Fill, Stroke, Circle: CircleStyle, Icon, Text, Point, MultiPoint, MultiLineString, LineString, Polygon } = OL;
  const strokeOf = (line) => new Stroke({
    color: rgbaToCss(line.color), width: line.widthPx ?? 1.5,
    lineDash: line.dash || undefined,
    lineDashOffset: line.dashOffsetPx || undefined,
    lineJoin: line.join || undefined, lineCap: line.cap || undefined,
    miterLimit: 10,
  });
  // パターン塗りを CanvasPattern へ渡さず、ピクセル座標の地物パスで clip して
  // タイルを手動反復する。OL 10.11 ではベースマップ合成中に CanvasPattern の
  // fill がポリゴン外へ染み出すため、描画自体はクリップ済みの drawImage に限定する
  const tracePolygonPath = (ctx, coords, type) => {
    const polys = type === "Polygon" ? [coords]
      : type === "MultiPolygon" ? coords : [];
    if (!polys.length) return null;
    ctx.beginPath();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const poly of polys) {
      for (const ring of poly || []) {
        for (let i = 0; i < (ring || []).length; i++) {
          const pt = ring[i];
          if (!pt) continue;
          if (i) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]);
          minX = Math.min(minX, pt[0]); maxX = Math.max(maxX, pt[0]);
          minY = Math.min(minY, pt[1]); maxY = Math.max(maxY, pt[1]);
        }
        if (ring?.length) ctx.closePath();
      }
    }
    return maxX > minX && maxY > minY ? [minX, minY, maxX, maxY] : null;
  };
  // Shapeburst の距離場は地物形状依存。useWholeShape 正規化はズームに依存しないため、
  // feature+geometry revision 単位でキャッシュして再レンダリング毎の再計算を避ける
  const shapeburstCache = new WeakMap();
  const cachedShapeburstTile = (feature, geom, gp, mpp) => {
    try {
      const type = geom?.getType?.() || "";
      const rev = geom?.getRevision?.() || 0;
      const key = JSON.stringify([type, rev, gp?.color1, gp?.color2, gp?.useWholeShape, gp?.maxDistancePx, gp?.blurRadiusPx, gp?.ignoreRings]);
      let ent = shapeburstCache.get(feature);
      // use_whole_shape=0 の max_distance と blur_radius は画面 px 指定のため、
      // 描画解像度が5%以上変わったら距離場を現在の m/px で再生成して追随させる
      const mppDep = !gp?.useWholeShape || (Number(gp?.blurRadiusPx) > 0);
      const mppOk = mppDep && Number.isFinite(mpp) && mpp > 0;
      if (ent?.key === key && ent.tile && (!mppOk || (ent.mpp > 0 && Math.abs(mpp - ent.mpp) / ent.mpp <= 0.05))) return ent.tile;
      const coords = geom?.getCoordinates?.();
      const polys = type === "Polygon" ? [coords] : type === "MultiPolygon" ? coords : null;
      const tile = shapeburstDistanceCanvas(polys, gp, mppOk ? { mpp } : undefined);
      ent = { key, tile, mpp: mppOk ? mpp : 0 };
      shapeburstCache.set(feature, ent);
      return tile;
    } catch (_) { return null; }
  };
  const clippedTileStyle = (tile, stretch, zIndex) => new Style({
    zIndex,
    // custom renderer 使用時は通常描画で fill が無視されるが、OL の色分け
    // hit detection は fill/stroke しか見ない。面内クリックを残すためダミー fill を持たせる
    fill: new Fill({ color: "rgba(0,0,0,0)" }),
    renderer: (coords, state) => {
      try {
        const ctx = state?.context;
        if (!ctx || !coords || !tile) return;
        const type = state?.geometry?.getType?.() || "";
        ctx.save();
        const bounds = tracePolygonPath(ctx, coords, type);
        if (!bounds) { ctx.restore(); return; }
        const [minX, minY, maxX, maxY] = bounds;
        ctx.clip("evenodd");
        if (stretch) {
          ctx.drawImage(tile, minX, minY, maxX - minX, maxY - minY);
        } else {
          const scale = state.pixelRatio || 1;
          const tw = Math.max(tile.width * scale, 1), th = Math.max(tile.height * scale, 1);
          const x0 = Math.floor(minX / tw) * tw, y0 = Math.floor(minY / th) * th;
          for (let y = y0; y < maxY + th; y += th) {
            for (let x = x0; x < maxX + tw; x += tw) {
              ctx.drawImage(tile, x, y, tw, th);
            }
          }
        }
        ctx.restore();
      } catch (_) {}
    },
    // ExecutorGroup 経由の同期 hit detection では custom renderer だけが残るため、
    // ドット本体ではなくポリゴン面全体を不透明で塗って面内クリックを成立させる
    hitDetectionRenderer: (coords, state) => {
      try {
        const ctx = state?.context;
        if (!ctx || !coords) return;
        const type = state?.geometry?.getType?.() || "";
        ctx.save();
        if (tracePolygonPath(ctx, coords, type)) {
          ctx.fillStyle = "rgba(0,0,0,1)";
          ctx.fill("evenodd");
        }
        ctx.restore();
      } catch (_) {}
    },
  });
  return (feature, resolution) => {
    const props = feature.getProperties() || {};
    // @map_scale 評価用に現在縮尺を供給(解像度 m/px ÷ 0.28mm = 縮尺分母)。
    // レンダリングごとに再評価されるため縮尺連動ルール/データ定義が動的に切り替わる
    if (Number.isFinite(resolution)) setEvalScale(resolution / 0.00028);
    const spec = props.__kasc_gspec || compiled.evaluate(props);
    if (!spec) return null;
    const s = specToStyle(spec);
    const geom = feature.getGeometry();
    const geomType = geom?.getType() || "";
    const styleOpts = {};
    const extra = [];
    // invertedPolygonRenderer: 地物を穴とした世界矩形ポリゴンを描く(マスク効果)
    if (compiled.inverted && /Polygon/.test(geomType) && feature.getGeometry) {
      styleOpts.geometry = f => {
        const g = f.getGeometry();
        if (!g) return null;
        const rings = g.getType() === "Polygon" ? g.getCoordinates()
          : g.getCoordinates().flat(1);
        const W = [[-2e7, -1e7], [2e7, -1e7], [2e7, 1e7], [-2e7, 1e7], [-2e7, -1e7]];
        return new Polygon([W, ...rings.map(r => [...r].reverse())]);
      };
    }
    // 塗りつぶし: パターン系(hatch/linePattern/pointPattern/imagePattern/gradient)は
    // タイル canvas を地物パスで clip して手動反復する。単色のみなら従来通り色。
    // OL の CanvasPattern fill はベースマップ合成中にポリゴン外へ染み出すため使わない
    if (/Polygon/.test(geomType) && spec.fillParts?.length) {
      let fillAspect = 1;
      try {
        const ext = geom?.getExtent?.();
        if (ext && ext[2] > ext[0] && ext[3] > ext[1]) fillAspect = (ext[2] - ext[0]) / (ext[3] - ext[1]);
      } catch (_) {}
      // ShapeburstFill は bbox 近似タイルではなく、地物リングから距離場を作る。
      // 複合シンボル(単色下地+shapeburst等)では従来の共有タイルへフォールバックする
      const shapeGp = spec.fillParts.length === 1 ? spec.fillParts[0]?.gradient : null;
      // resolution は projection units/px(EPSG:3857 ならメルカトル m/px)で
      // ポリゴン座標と同単位のため、そのまま画面px換算の mpp として渡せる
      const shapeTile = shapeGp?.shapeburst ? cachedShapeburstTile(feature, geom, shapeGp, resolution) : null;
      const { solidBase, tile: sharedTile } = fillPartsToTile(spec.fillParts, { includeRandom: false, aspect: fillAspect });
      const tile = shapeTile || sharedTile;
      const isFeatureGradient = spec.fillParts.some(pt => pt.gradient);
      if (tile) {
        // Gradient/Shapeburst は bbox 全体の1枚絵、反復パターンは画面原点基準の
        // タイル反復。どちらもクリップ済み drawImage なのでパス外へは出ない
        extra.unshift(clippedTileStyle(tile, isFeatureGradient,
          Number.isFinite(spec.zRank) ? spec.zRank : undefined));
      } else if (solidBase) {
        styleOpts.fill = new Fill({ color: rgbaToCss(solidBase) });
      } else if (s.fill && !(spec.fillParts.some(pt => pt.pointPattern?.random) && !spec.fillParts.some(pt => pt.solid))) {
        styleOpts.fill = new Fill({ color: s.fill });
      }
    } else if (s.fill && /Polygon/.test(geomType)) {
      styleOpts.fill = new Fill({ color: s.fill });
    }
    // LinearReferencing(里程標)は基線を描かず標点ラベル/マーカーのみ。
    // 実線ストロークを抑える(QGIS 準拠)
    const linrefOnly = spec.line?.decor?.kind === "linref" && !spec.outline;
    // InterpolatedLine はセグメント分割 Stroke に置き換えるため本体 stroke を抑える
    const interpOnly = spec.line?.decor?.kind === "interpolated";
    // MarkerLine/HashLine/RasterLine/ArrowLine は QGIS では装飾のみを描き
    // 実線は引かない(C++ 各 SymbolLayer は templated 描画で線を引かない)。
    // 最上位レイヤがこれらなら本体 stroke を抑制。下位の実線レイヤは
    // spec.lines の extra で描かれるため単独時のみ消える=QGIS と同じ。
    // rasterline は OL は画像繰り返し未対応のため fallback 線を残す
    const decorOnly = /^(markerline|hashline|arrowline)$/.test(spec.line?.decor?.kind || "");
    // FilledLine: corridor(線幅の帯ポリゴン)を描画分解能に合わせて生成し、
    // fill+outline のポリゴンとして描く(QGIS の塗りつぶし線相当)。
    // resolution は projection units/px (Web メルカトル m/px) なので
    // widthPx×resolution がそのまま平面単位の全幅になる
    const flDecor = spec.line?.decor?.kind === "filledline" ? spec.line.decor : null;
    const flLine = flDecor && /LineString/.test(geomType) && Number.isFinite(resolution) && resolution > 0;
    if (flLine) {
      const halfU = Math.max((flDecor.widthPx || 2) * resolution / 2, 1e-9);
      const jn = { bevel: "bevel", miter: "miter", round: "round" }[String(flDecor.join || "bevel")] || "bevel";
      const cp = { butt: "butt", square: "square", round: "round" }[String(spec.line?.cap || "butt")] || "butt";
      const solidFill = flDecor.fillParts?.find(pt => pt?.solid)?.solid
        ?? flDecor.fillParts?.find(pt => pt?.hatch)?.color
        ?? flDecor.fillParts?.find(pt => pt?.linePattern)?.color
        ?? flDecor.fillParts?.find(pt => pt?.gradient)?.color1
        ?? spec.line?.color;
      styleOpts.geometry = f => {
        const g = f.getGeometry();
        if (!g) return null;
        const t = g.getType();
        if (t === "LineString") {
          const ring = bufferPolylinePlanar(g.getCoordinates(), halfU, { join: jn, cap: cp });
          return ring && Polygon ? new Polygon([ring]) : g;
        }
        if (t === "MultiLineString" && Polygon) {
          const rings = [];
          for (const c of g.getCoordinates()) {
            const ring = bufferPolylinePlanar(c, halfU, { join: jn, cap: cp });
            if (ring) rings.push(ring);
          }
          if (!rings.length) return g;
          // MultiPolygon が渡されていれば全パート、無ければ先頭パート近似
          if (rings.length > 1 && OL.MultiPolygon) {
            return new OL.MultiPolygon(rings.map(r => [r]));
          }
          return new Polygon([rings[0]]);
        }
        return g;
      };
      if (solidFill) styleOpts.fill = new Fill({ color: rgbaToCss(solidFill) });
      if (flDecor.outline?.color) {
        styleOpts.stroke = new Stroke({
          color: rgbaToCss(flDecor.outline.color),
          width: Math.max(flDecor.outline.widthPx || 1, 0.5),
        });
      }
    }
    if (s.stroke && !linrefOnly && !interpOnly && !decorOnly && !flLine) {
      styleOpts.stroke = new Stroke({
        color: s.stroke, width: s.strokeWidth, lineDash: s.dash || undefined,
        lineDashOffset: s.dashOffsetPx || undefined,
        lineJoin: s.join || undefined, lineCap: s.cap || undefined,
      });
    }
    // symbollevels=1 の近似: 地物の最小 pass をスタイル z-index として使う
    if (Number.isFinite(spec.zRank)) styleOpts.zIndex = spec.zRank;
    // ポリゴン内部点: MultiPolygon は getInteriorPoint を持たないため
    // getInteriorPoints(MultiPoint)の先頭点を使う
    const interiorPtOf = gg => gg?.getInteriorPoint ? gg.getInteriorPoint()
      : gg?.getInteriorPoints ? new Point(gg.getInteriorPoints().getCoordinates()[0])
      : null;
    // CentroidFill は QGIS 同様の配置点を使う(OL の getInteriorPoint は
    // 内部代表点で、四角形でも配置がずれる)。外周 shoelace 重心 /
    // onSurface+穴あり時は GEOS 式 pointOnSurface(centroidFillPointsGeo)
    const centroidPtOf = (gg, onSurface = false, allParts = false) => {
      if (!gg) return null;
      const type = gg.getType?.();
      const polys = type === "Polygon" ? [gg.getCoordinates()]
        : type === "MultiPolygon" ? gg.getCoordinates() : [];
      const pts = centroidFillPointsGeo(
        { type: polys.length > 1 ? "MultiPolygon" : "Polygon", coordinates: polys.length > 1 ? polys : polys[0] },
        { onSurface, allParts });
      if (!pts.length) return interiorPtOf(gg);
      return pts.length === 1 ? new Point(pts[0]) : (MultiPoint ? new MultiPoint(pts) : new Point(pts[0]));
    };
    // 線端トリム: 描画ごとの resolution で画面px→地図単位へ正確換算し
    // geometry を切断して返す(基準縮尺近似ではなく実縮尺で再現できる)
    const trimGeomOf = (line) => {
      const sU = (line?.trimStartPx || 0) * resolution;
      const eU = (line?.trimEndPx || 0) * resolution;
      if (!(sU > 0 || eU > 0) || !/LineString/.test(geomType)
          || !LineString || !Number.isFinite(resolution)) return null;
      return f => {
        const g = f.getGeometry();
        if (!g) return null;
        const t = g.getType();
        if (t === "LineString") {
          return new LineString(trimCoordsPlanar(g.getCoordinates(), sU, eU));
        }
        if (t === "MultiLineString" && MultiLineString) {
          return new MultiLineString(
            g.getCoordinates().map(c => trimCoordsPlanar(c, sU, eU)));
        }
        return g;
      };
    };
    const topTrim = trimGeomOf(spec.line ?? spec.outline);
    if (topTrim) styleOpts.geometry = topTrim;
    if (/Point|MultiPoint/.test(geomType)) {
      // MapUnit マーカーは現 resolution で拡縮(markerSizePx = m/px 換算の
      // 目標直径。canvas は compile 時 px で焼かれているため比率で scale)
      const mScale = s.markerCanvas && Number.isFinite(s.markerSizePx)
        ? Math.min(Math.max(s.markerSizePx / Math.max(s.markerCanvas.height || 1, 1), 0.02), 100)
        : null;
      styleOpts.image = s.markerCanvas
        ? new Icon({ img: s.markerCanvas, anchor: [0.5, 0.5], ...(mScale ? { scale: mScale } : {}) })
        : new CircleStyle({ radius: 5, fill: new Fill({ color: s.markerColor }), stroke: s.stroke ? new Stroke({ color: s.stroke, width: 1 }) : null });
    }
    // <labeling>: ラベルspec があれば Text を付ける(描画ごとに再評価されるため
    // is_layer_visible 連動も表示切替でそのまま追従する)
    if (Text) {
      const labelSpec = compiled.labelFor ? compiled.labelFor(props) : null;
      const labelText = labelSpec?.text != null ? String(labelSpec.text) : "";
      if (labelSpec && labelText.trim()) {
        // 縮尺表示(labelScale)と最小地物サイズ(minFeatureSize)のゲート
        let show = true;
        const ls = labelSpec.labelScale;
        if (ls && Number.isFinite(resolution)) {
          const denom = resolution / 0.00028;
          if ((ls.minScale && denom < ls.minScale) || (ls.maxScale && denom > ls.maxScale)) show = false;
        }
        if (show && labelSpec.minFeatureSizePx && Number.isFinite(resolution)) {
          const ext = feature.getGeometry()?.getExtent?.();
          if (ext) {
            const wPx = Math.abs(ext[2] - ext[0]) / resolution;
            const hPx = Math.abs(ext[3] - ext[1]) / resolution;
            if (Math.hypot(wPx, hPx) < labelSpec.minFeatureSizePx) show = false;
          }
        }
        if (show) {
          const pl = labelSpec.placement || {};
          const isLine = /LineString/.test(geomType)
            || (/Polygon/.test(geomType) && ["line", "curved", "perimeter"].includes(pl.mode));
          const [ox, oy] = labelSpec.pixelOffsetOf ? labelSpec.pixelOffsetOf() : [0, 0];
          const bg = labelSpec.background;
          // bufferNoFill(中空ハロー): ol/style/Text では中空を表せないため
          // canvas ラスタライズ済みラベルを Icon で描画する(点/ポリゴン内部点/線中点)
          if (labelSpec.halo?.noFill) {
            const r = qmlLabelCanvas(labelSpec);
            const g = feature.getGeometry?.();
            const pt = r && g ? (
              /Point/.test(geomType) ? g
                : /Polygon/.test(geomType) ? interiorPtOf(g)
                : (/LineString/.test(geomType) && g.getCoordinateAt) ? new Point(g.getCoordinateAt(0.5))
                : null) : null;
            if (pt) extra.push(new Style({
              geometry: pt,
              image: new Icon({
                img: r.canvas, anchor: [0.5, 0.5],
                displacement: [ox, oy],
                rotation: pl.rotationDeg ? -pl.rotationDeg * Math.PI / 180 : 0,
              }),
            }));
          } else {
          styleOpts.text = new Text({
            text: labelText,
            font: labelSpec.fontCss || "12px sans-serif",
            fill: new Fill({ color: rgbaToCss(labelSpec.fill || [0, 0, 0, 1]) }),
            stroke: labelSpec.halo
              ? new Stroke({ color: rgbaToCss(labelSpec.halo.color), width: Math.max(Number(labelSpec.halo.widthPx) || 1, 1) })
              : undefined,
            overflow: !pl.fitInsidePolygon,
            placement: isLine ? "line" : "point",
            repeat: isLine && pl.repeatDistancePx ? pl.repeatDistancePx : undefined,
            rotation: pl.rotationDeg ? -pl.rotationDeg * Math.PI / 180 : 0,
            rotateWithView: !isLine && !!pl.rotationDeg ? true : undefined,
            keepUpright: isLine ? labelSpec.upsidedown !== "show" : undefined,
            offsetX: isLine ? 0 : ox,
            offsetY: isLine ? 0 : oy,
            textAlign: { left: "left", center: "center", right: "right", justify: "center" }[labelSpec.align] || "center",
            justify: labelSpec.align && labelSpec.align !== "left" ? labelSpec.align : undefined,
            padding: bg ? [bg.padPx[0], bg.padPx[0], bg.padPx[1], bg.padPx[1]] : undefined,
            backgroundFill: bg ? new Fill({ color: rgbaToCss(bg.fill) }) : undefined,
            backgroundStroke: bg && bg.stroke
              ? new Stroke({ color: rgbaToCss(bg.stroke), width: Math.max(bg.strokeWidthPx, 1) })
              : undefined,
            maxAngle: isLine && pl.mode === "curved"
              ? Math.abs((pl.maxCurvedCharAngleIn || 25) * Math.PI / 180)
              : undefined,
          });
          }
        }
      }
    }
    // 複数ラインシンボルレイヤ(ケーシング等): spec.lines は描画順(先=下)。
    // styleOpts.stroke が最上位レイヤを担うため、下層を先に描く Style を前に並べる
    if (spec.lines?.length > 1 && /LineString/.test(geomType)) {
      for (let i = spec.lines.length - 2; i >= 0; i--) {
        extra.unshift(new Style({
          stroke: strokeOf(spec.lines[i]),
          geometry: trimGeomOf(spec.lines[i]) || undefined,
        }));
      }
    }
    // CentroidFill: ポリゴン内部点へマーカーを描く
    const cPt = spec.centroid?.length && /Polygon/.test(geomType)
      ? centroidPtOf(geom, !!spec.centroid.opts?.onSurface, !!spec.centroid.opts?.allParts)
      : null;
    if (cPt) {
      extra.push(new Style({
        geometry: cPt,
        image: new Icon({ img: markerLayersToCanvas(spec.centroid), anchor: [0.5, 0.5] }),
      }));
    }
    // MarkerLine/HashLine/ArrowLine の装飾を geometry 関数で追加描画する
    const decor = spec.line?.decor;
    if (decor && /LineString/.test(geomType)) {
      extra.push(...decorToOlStyles(decor, geom, resolution, OL));
    }
    if (extra.length) return [...extra, new Style(styleOpts)];
    return new Style(styleOpts);
  };
}

// spec.scale {near,far}（Cesium のカメラ距離m指定）→ 2D の解像度範囲へ近似変換
// 距離 ≈ 解像度(m/px) × 500（画面高500px相当）のヒューリスティック
// ルールベースでは全ルールの範囲のユニオンを取る(ルール別縮尺で
// 表示切替するため、先頭ルールの範囲でレイヤーごと消えないようにする)
export function compiledScaleToResRange(compiled) {
  const K = 500;
  const toDist = s => (s > 0 ? s * 0.00028 * 900 / (2 * Math.tan(Math.PI / 6)) : 0);
  let minRes = 0, maxRes = Infinity, has = false;
  if (compiled.ruleScales?.length) {
    const near = Math.min(...compiled.ruleScales.map(s => toDist(s.min || 0)));
    const far = Math.max(...compiled.ruleScales.map(s => (s.max > 0 ? toDist(s.max) : Infinity)));
    minRes = near / K; maxRes = far / K; has = true;
  } else {
    const scale = compiled.evaluate({})?.scale;
    if (scale) {
      minRes = (scale.near ?? 0) / K;
      maxRes = Number.isFinite(scale.far) ? scale.far / K : Infinity;
      has = true;
    }
  }
  // レイヤー自体の縮尺依存表示(<qgis> ルートの layerScale)を積集合で反映。
  // 非ルール系は evaluate().scale へ既に合流済みだが冪等のため二重適用は無害
  const ls = compiled.layerScale;
  if (ls) {
    if (ls.maxScale > 0) { minRes = Math.max(minRes, toDist(ls.maxScale) / K); has = true; }
    if (ls.minScale > 0) { maxRes = Math.min(maxRes, toDist(ls.minScale) / K); has = true; }
  }
  return has ? { minRes, maxRes } : null;
}

// 解像度(m/px) → Web メルカトルズーム
export function resToZoom(res, lat = 0) {
  return Math.log2((156543.03392 * Math.cos(lat * Math.PI / 180)) / res);
}

// 凡例用にマーカーレイヤを高解像度へ再ラスタライズするため、px 系の
// 寸法フィールドを係数 f で拡大したコピーを返す。キー名が Px で終わる
// 数値(sizePx/widthPx/strokeWidthPx/fontSizePx 等)と offsetPx 配列を対象にする
function scaleMarkerLayerDims(layer, f) {
  const c = { ...layer };
  for (const k of Object.keys(c)) {
    if (/Px$/.test(k) && Number.isFinite(c[k])) c[k] = c[k] * f;
  }
  if (Array.isArray(c.offsetPx)) c.offsetPx = c.offsetPx.map(v => v * f);
  return c;
}

// 凡例エントリの spec → 小さなスウォッチ画像の data URL（2Dエンジン共通）
// Cesium 版と同様に表示サイズの3倍で描画し、HiDPI でも滲まないようにする。
// マーカー(ピン等)は地図用に小さくラスタライズ済みの canvas を縮小すると
// 細部が潰れるため、凡例用に寸法を拡大して再ラスタライズしてから収める
export function qmlLegendSwatchDataUrl(spec, size = 18) {
  try {
    const s = specToStyle(spec) || {};
    const SCALE = 3;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size * SCALE;
    const ctx = canvas.getContext("2d");
    ctx.scale(SCALE, SCALE);
    const pad = 2;
    // Cesium 側(buildLegendSwatchDataUrl/legendDescFromQmlSpec)と同じ優先順:
    // マーカー系シンボルは背景の fill/stroke 矩形を描かずマーカーだけを示す。
    // markers 優先、centroid 単独(fill/line/outline 無し)もマーカー扱い
    const centroidOnly = !spec?.markers?.length && spec?.centroid?.length &&
      !spec?.fillParts?.length && !spec?.line && !spec?.outline;
    const markerSpec = spec?.markers?.length ? spec.markers
      : (centroidOnly ? spec.centroid : null);
    const markerOnly = !!markerSpec;
    if (!markerOnly) {
      if (s.fill) {
        ctx.fillStyle = s.fill;
        ctx.fillRect(pad, size * 0.3, size - pad * 2, size * 0.6);
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = Math.max(1, Math.min(3, s.strokeWidth || 1));
        if (s.fill) ctx.strokeRect(pad, size * 0.3, size - pad * 2, size * 0.6);
        else { ctx.beginPath(); ctx.moveTo(pad, size / 2); ctx.lineTo(size - pad, size / 2); ctx.stroke(); }
      }
    }
    let markerImg = markerSpec ? s.markerCanvas : null;
    if (!markerImg && spec?.markers?.length) markerImg = s.markerCanvas;
    if (!markerImg && centroidOnly) {
      try { markerImg = markerLayersToCanvas(spec.centroid); } catch (_) { /* 描画失敗時は既定円 */ }
    }
    if (markerSpec?.length) {
      try {
        const box = size - pad * 2;
        const natural = Math.max(...markerSpec.map(m => m.widthPx || m.sizePx || 8));
        // 論理 box に収める倍率 × HiDPI 倍率で再描画(上限 6 倍)
        const f = Math.min(6, Math.max(1, box * SCALE / Math.max(natural, 1)));
        markerImg = markerLayersToCanvas(markerSpec.map(m => scaleMarkerLayerDims(m, f)));
      } catch (_) { /* フォールバックは既存 markerCanvas */ }
    }
    if (markerImg) {
      const m = markerImg;
      const box = size - pad * 2;
      const ratio = (m.height || 1) / (m.width || 1);
      let w = box, h = w * ratio;
      if (h > box) { h = box; w = h / ratio; }
      ctx.drawImage(m, (size - w) / 2, (size - h) / 2, w, h);
    } else if (!s.fill && !s.stroke) {
      ctx.fillStyle = s.markerColor || "#2c5ea8";
      ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 3, 0, Math.PI * 2); ctx.fill();
    }
    return canvas.toDataURL();
  } catch (_) { return ""; }
}

// style= 未指定ベクターの自動凡例: 既定色とジオメトリ種別から代表シンボルの
// spec を組み立てる(Cesium 版の entity サンプル凡例相当)。colors には
// 各エンジンが実際の描画に使っている既定スタイルを渡す
export function defaultVectorLegendSpec(geomType, { fill = [58 / 255, 123 / 255, 213 / 255, 0.4], stroke = [44 / 255, 94 / 255, 168 / 255, 1], strokeWidth = 1.5, point = [44 / 255, 94 / 255, 168 / 255, 1] } = {}) {
  if (/Polygon/.test(geomType)) return { fillParts: [{ solid: fill }], outline: { color: stroke, widthPx: strokeWidth } };
  if (/Line/.test(geomType)) return { line: { color: stroke, widthPx: strokeWidth } };
  if (/Point/.test(geomType)) return { markers: [{ color: point }] };
  return null;
}

// --- MapLibre: GeoJSON の各 feature に __kasc_* を焼き込み、データ駆動 paint 式で適用
const KASC_PROPS = ["__kasc_fill", "__kasc_fill_opaque", "__kasc_stroke", "__kasc_stroke_opaque", "__kasc_width", "__kasc_color", "__kasc_symbol",
  "__kasc_icon", "__kasc_fillpat", "__kasc_dash", "__kasc_fopa", "__kasc_lopa", "__kasc_copa",
  "__kasc_cr", "__kasc_csw", "__kasc_csc", "__kasc_cicon",
  "__kasc_cmf", "__kasc_cmlo", "__kasc_cmhi",
  "__kasc_lgrp", "__kasc_lblend", "__kasc_fblend", "__kasc_lggrp",
  "__kasc_lblur", "__kasc_mgrp", "__kasc_hgrp", "__kasc_lpat", "__kasc_lpatw",
  "__kasc_wf", "__kasc_wlo", "__kasc_whi",
  "__kasc_loff", "__kasc_join", "__kasc_cap", "__kasc_heat", "__kasc_zkey",
  "__kasc_lronly", "__kasc_lrt", "__kasc_lrr", "__kasc_lrg"];

// MapUnit 線幅対応の line-width 式。MapLibre は zoom を top-level の
// interpolate/step でしか使えない制約があるため、両端ストップ側で case 分岐:
// __kasc_wf(zoom0 時 px)=widthMeters/(156543.03392*cos(lat)) が焼かれた地物は
// zoom 連動(px = wf*2^z)し、__kasc_wlo/whi(mus 由来の px 上下限)でクランプ。
// 無ければ従来の固定 px(両端同値 = 定数のまま)
const KASC_LINE_WIDTH_EXPR = [
  "interpolate", ["exponential", 2], ["zoom"],
  0, ["case", ["has", "__kasc_wf"],
    ["min", ["coalesce", ["get", "__kasc_whi"], 1e6],
      ["max", ["coalesce", ["get", "__kasc_wlo"], 0], ["get", "__kasc_wf"]]],
    ["coalesce", ["get", "__kasc_width"], 1.5]],
  1, ["case", ["has", "__kasc_wf"],
    ["min", ["coalesce", ["get", "__kasc_whi"], 1e6],
      ["max", ["coalesce", ["get", "__kasc_wlo"], 0], ["*", 2, ["get", "__kasc_wf"]]]],
    ["coalesce", ["get", "__kasc_width"], 1.5]],
];

// HashLine の刻みを icon-image 用 canvas へ。刻み方向は
// QGIS と同じく「線方向 + hash_angle − 90°」(hash_angle=0 が線直交)
function hashTickCanvas(tick) {
  const len = Math.max(tick?.lengthPx || 4, 2);
  const w = Math.max(tick?.widthPx || 1, 0.5);
  const s = Math.ceil(len + w + 2);
  const cv = document.createElement("canvas");
  cv.width = cv.height = Math.max(s, 4);
  const ctx = cv.getContext("2d");
  ctx.translate(cv.width / 2, cv.height / 2);
  ctx.rotate((((tick?.angleDeg ?? 90) - 90) * Math.PI) / 180);
  ctx.strokeStyle = rgbaToCss(tick?.color || [0, 0, 0, 1]);
  ctx.lineWidth = w;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.moveTo(-len / 2, 0);
  ctx.lineTo(len / 2, 0);
  ctx.stroke();
  return cv;
}

// RasterLine の画像を line-pattern 用タイルへ。
// シームレス繰り返しは画像幅が 2 の冪である必要があるため、幅を最近傍の
// 冪へ変換し(高さはアスペクト比維持)、繰り返し周期を QGIS 実寸へ近づける
function linePatternCanvas(image) {
  const w = image?.naturalWidth || image?.width, h = image?.naturalHeight || image?.height;
  if (!(w > 0 && h > 0)) return null;
  const pot = Math.max(8, Math.min(512, Math.pow(2, Math.round(Math.log2(w)))));
  const cv = document.createElement("canvas");
  cv.width = pot;
  cv.height = Math.max(1, Math.round(h * pot / w));
  cv.getContext("2d").drawImage(image, 0, 0, cv.width, cv.height);
  return cv;
}

let _qmlUid = 0;
const alphaOf = rgba => (rgba && rgba.length > 3) ? Math.max(0, Math.min(1, rgba[3])) : 1;
const cssOpaque = css => {
  const m = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*[^)]+\)$/.exec(String(css || ""));
  return m ? `rgb(${m[1]},${m[2]},${m[3]})` : css;
};
// canvas 合成名(qgisBlendToComposite 経由) → MapLibre *-layer-blend 値。
// MapLibre の enum は normal/multiply/color/luminosity/plus-lighter/screen/
// overlay のみ。canvas の lighter(加算)は plus-lighter で近似する
const MLB_MAP = { multiply: "multiply", screen: "screen", overlay: "overlay", lighter: "plus-lighter" };

export function maplibreApplyQml(geojson, compiled, { metersPerPx = TRIM_PX_TO_M } = {}) {
  if (compiled.inverted) applyInvertedMaskGeojson(geojson);
  // GeometryGenerator 生成地物を展開(__qmlSpec は feature オブジェクトへ。
  // centroid も展開する: MapLibre ネイティブのポリゴン symbol 配置
  // (__kasc_cicon)は polylabel 系アンカーで面積重心にならず、非対称・穴あき
  // 形状で QGIS とずれるため、生成点地物へ __kasc_icon で配置する
  // (arrow はポリゴン生成で対応、displacement は座標変位で対応)
  qmlExpandGeneratedFeatures(geojson, compiled, { centroid: true, embedProps: false,
    decor: { arrow: true, filledline: true }, displacement: true, metersPerPx });
  // このQMLで使う画像レジストリ(map.addImage する canvas/dataURL → id)
  const icons = new Map();  // id → canvas (点シンボル・centroid)
  const fills = new Map();  // id → canvas (fill-pattern タイル)
  let hasGrad = false;      // InterpolatedLine 地物を含むか(lineMetrics 要)
  const uid = ++_qmlUid;
  const iconId = spec => {
    const cv = spec.markers?.length ? markerLayersToCanvas(spec.markers) : null;
    if (!cv) return null;
    const key = `qi${uid}_${icons.size}`;
    icons.set(key, cv);
    return key;
  };
  const fillPatId = spec => {
    const { tile } = fillPartsToTile(spec.fillParts || [], { includeRandom: false });
    if (!tile) return null;
    const key = `qf${uid}_${fills.size}`;
    fills.set(key, tile);
    return key;
  };
  // line-dasharray は線幅の倍数単位。px 値をそのまま渡すと巨大な破線に
  // なるため widthPx で除算する("none" 文字列は破線なしとして除外)
  const dashKey = (dash, widthPx) => (Array.isArray(dash) && dash.length)
    ? JSON.stringify(dash.map(v => v / Math.max(widthPx || 1, 0.5))) : null;
  // <effect type="blur"> を line-blur(px) へ換算(qml-style.js sizeToPx と同規則)
  const fxPx = (v, unit) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    switch (String(unit || "MM")) {
      case "Pixel": return n;
      case "Point": return n * 96 / 72;
      case "MapUnit":
      case "MetersInMapUnits":
      case "RenderMetersInMapUnits": return n * 0.3 * 96 / 25.4;
      default: return n * 96 / 25.4;
    }
  };
  const lineBlurPx = line => {
    for (const fx of line?.effects || []) {
      if (String(fx?.type || "").toLowerCase() === "blur") {
        return Math.max(fxPx(fx.blur_level ?? fx.blur_radius ?? 0, fx.blur_unit), 0);
      }
    }
    return 0;
  };

  // LinearReferencing: 地物ループ内で生成する標点点地物の退避先
  const lrPts = [];

  for (const feature of geojson.features || []) {
    const spec = feature.__qmlSpec || compiled.evaluate(feature.properties || {});
    feature.properties = feature.properties || {};
    // 可視シンボルが無い地物(MaskMarker/embeddedSymbol/無一致ルール/透明専用)
    // を通常の fill/line/circle/symbol レイヤから外す。既定色フォールバックで
    // QGIS に無い点・枠が出るのを防ぐ。ラベル専用レイヤの filter には含めない
    if (!qmlSpecHasVisual(spec)) {
      feature.properties.__kasc_empty = 1;
      continue;
    }
    const s = specToStyle(spec);
    // 線端トリム: line-trim-offset 相当が MapLibre に無いためジオメトリを
    // 基準縮尺換算で切断する近似(4326 → メルカトル換算で m 単位切断)
    {
      const tr = spec.line ?? spec.outline;
      if (tr && /LineString/.test(feature.geometry?.type || "")) {
        const d = tr.decor;
        if (d && (Number(d.trimStartNum) || Number(d.trimEndNum))) {
          trimGeoJsonLineUnits(feature.geometry,
            d.trimStartNum, d.trimStartUnit, d.trimEndNum, d.trimEndUnit);
        } else if (tr.trimStartPx || tr.trimEndPx) {
          trimGeoJsonLine(feature.geometry,
            (tr.trimStartPx || 0) * TRIM_PX_TO_M,
            (tr.trimEndPx || 0) * TRIM_PX_TO_M);
        }
      }
    }
    feature.properties = feature.properties || {};
    // symbollevels=1: 地物最小 pass を z 順位キーへ焼く(*-sort-key 式用)
    if (compiled.symbolLevels && Number.isFinite(spec.zRank)) {
      feature.properties.__kasc_zkey = spec.zRank;
    }
    // ShapeburstFill は app.js 側で地物 bbox へ貼る image source overlay が
    // 描画を担う。fill 色/近似 fill-pattern を下地へ残すと、アルファ付き
    // shapeburst で二重描画になり縁色が濃くなるため、単独 shapeburst では焼かない
    const pureShapeburstFill = spec.fillParts?.length === 1 && !!spec.fillParts[0]?.gradient?.shapeburst;
    if (s.fill && !pureShapeburstFill && !(spec.fillParts?.some(pt => pt.pointPattern?.random) && !spec.fillParts?.some(pt => pt.solid))) {
      feature.properties.__kasc_fill = s.fill;
      feature.properties.__kasc_fill_opaque = cssOpaque(s.fill);
    }
    // FilledLine は corridor ポリゴン生成(decor.filledline 展開)が描画を
    // 担うため、基線の太線 fallback は焼かない(QGIS の帯塗りと二重描画防止)
    const _flDecor = spec.line?.decor?.kind === "filledline" && !feature.__qmlSpec;
    if (s.stroke && !_flDecor) {
      feature.properties.__kasc_stroke = s.stroke;
      feature.properties.__kasc_stroke_opaque = cssOpaque(s.stroke);
    }
    feature.properties.__kasc_width = _flDecor ? 0 : s.strokeWidth;
    // MapUnit 線幅: 地物緯度で m→px 係数を焼き、line-width を zoom 補間式に
    // する(QGIS の MapUnit 描画相当)。mus があれば px 上下限も保持
    {
      const strokeSrc = spec.outline || spec.line;
      if (strokeSrc && Number.isFinite(strokeSrc.widthMeters)) {
        const c0 = feature.geometry?.coordinates;
        const flat = Array.isArray(c0) ? c0.flat(Infinity) : [];
        const lat = Number(flat[1]) || 0;
        feature.properties.__kasc_wf = strokeSrc.widthMeters
          / (156543.03392 * Math.max(Math.cos(lat * Math.PI / 180), 0.01));
        const mus = strokeSrc.widthMus;
        // mus のクランプは mup(=scaleDenom×0.00028)への上限/下限なので、
        // px 幅に換算すると: minScale→拡大側上限 px、maxScale→縮小側下限 px
        feature.properties.__kasc_wlo = mus?.maxScale
          ? Math.max(strokeSrc.widthMeters / (mus.maxScale * 0.00028), 0) : 0;
        feature.properties.__kasc_whi = mus?.minScale
          ? Math.max(strokeSrc.widthMeters / (mus.minScale * 0.00028), 0) : 1e6;
      }
    }
    feature.properties.__kasc_color = s.markerColor;
    if (s.join) feature.properties.__kasc_join = s.join;
    if (s.cap) feature.properties.__kasc_cap = s.cap;
    if (s.lineOffsetPx) feature.properties.__kasc_loff = s.lineOffsetPx;
    // 不透明度(色アルファから分離。データ駆動 *-opacity 用)
    const fSrc = spec.fillParts?.find(pt => pt.solid)?.solid;
    feature.properties.__kasc_fopa = fSrc ? alphaOf(fSrc) : 0.5;
    // outline/line が無い(pen=none 等)場合は線不透明度 0 にして
    // line レイヤの既定色(#2c5ea8)が枠線として出ないようにする
    feature.properties.__kasc_lopa = _flDecor ? 0 : ((spec.outline || spec.line) ? alphaOf((spec.outline || spec.line).color) : 0);
    const mk = spec.markers?.[0];
    if (mk) {
      feature.properties.__kasc_cr = Math.max((mk.sizePx || 8) / 2, 1);
      // MapUnit マーカー: 線幅と同じく m→px 係数と mus 境界を焼く
      if (Number.isFinite(mk.sizeMeters)) {
        const c0 = feature.geometry?.coordinates;
        const flat = Array.isArray(c0) ? c0.flat(Infinity) : [];
        const lat = Number(flat[1]) || 0;
        feature.properties.__kasc_cmf = (mk.sizeMeters / 2)
          / (156543.03392 * Math.max(Math.cos(lat * Math.PI / 180), 0.01));
        const mus = mk.sizeMetersMus;
        feature.properties.__kasc_cmlo = mus?.maxScale
          ? Math.max((mk.sizeMeters / 2) / (mus.maxScale * 0.00028), 0) : 0;
        feature.properties.__kasc_cmhi = mus?.minScale
          ? Math.max((mk.sizeMeters / 2) / (mus.minScale * 0.00028), 0) : 1e6;
      }
      feature.properties.__kasc_copa = alphaOf(mk.fill);
      if (mk.stroke) feature.properties.__kasc_csc = rgbaToCss(mk.stroke);
      if (mk.strokeWidthPx) feature.properties.__kasc_csw = mk.strokeWidthPx;
      const id = iconId(spec);
      if (id) feature.properties.__kasc_icon = id;
    }
    // CentroidFill: ポリゴン中心へのアイコン(生成点地物経路へ移行済み。
    // ポリゴン symbol 配置は polylabel 系アンカーで QGIS の面積重心と
    // ずれるため __kasc_cicon は焼かない)
    // 塗りパターン(ハッチ・ラインパターン・点パターン・画像・グラデーション)
    const fid = (spec.fillParts?.length && !pureShapeburstFill) ? fillPatId(spec) : null;
    if (fid) feature.properties.__kasc_fillpat = fid;
    // 破線: line-dasharray はデータ駆動不可のためパターンIDでグルーピング
    const _ls = spec.line ?? spec.outline;
    const dk = dashKey(_ls?.dash, _ls?.widthPx);
    if (dk) feature.properties.__kasc_dash = dk;
    // ブレンド: *-layer-blend(MapLibre 6.18+)もデータ駆動不可のため値別に
    // グルーピング。MapLibre 側で表現できるのは multiply/screen/overlay/
    // plus-lighter のみ（QGIS→canvas 合成名から更に絞る）
    const lb = MLB_MAP[spec.line?.blend ?? spec.outline?.blend];
    const fb = MLB_MAP[spec.fillParts?.find(pt => pt.solid)?.blend ?? spec.fillParts?.[0]?.blend];
    if (fb) feature.properties.__kasc_fblend = fb;
    if (lb) feature.properties.__kasc_lblend = lb;
    // <effect> blur → line-blur はデータ駆動不可のため lgrp で値グルーピング
    const blur = lineBlurPx(spec.line ?? spec.outline);
    if (blur) feature.properties.__kasc_lblur = blur;
    const lgrp = (lb || "") + "|" + (dk || "") + "|" + (blur || "");
    if (lb || dk || blur) feature.properties.__kasc_lgrp = lgrp;
    // 凡例シンボル単位の表示切替フィルタ用（規則ベースで複数ヒットし得るため先頭名を採用）
    const names = typeof compiled.namesFor === "function" ? compiled.namesFor(feature.properties) : null;
    if (names?.length) feature.properties.__kasc_symbol = names[0];
    // InterpolatedLine: line-gradient はストップ色のデータ駆動が不可のため、
    // 色ペア("__kasc_lggrp"="c1|c2")でグルーピングして定数 gradient を
    // レイヤ別に出す(幅補間は line-progress 非対応のため __kasc_width で近似)
    const dec = spec.line?.decor ?? spec.outline?.decor;
    if (dec?.kind === "interpolated") {
      // color_ramp_shader(items/stops)があれば中間色もストップ化して
      // line-gradient に反映する(QGIS のランプ補間近似)。無い場合は両端のみ
      if (dec.ramp && (dec.ramp.items?.length || dec.ramp.stops?.length)) {
        const cols = [];
        for (let i = 0; i <= 8; i++) cols.push(rgbaToCss(interpolatedColorAt(dec, i / 8)));
        feature.properties.__kasc_lggrp = cols.join("|");
      } else {
        feature.properties.__kasc_lggrp = `${rgbaToCss(dec.c1)}|${rgbaToCss(dec.c2)}`;
      }
      hasGrad = true;
    }
    // MarkerLine/HashLine/RasterLine: icon-image(symbol-placement:line)・
    // line-pattern へ写像するため装飾グループを地物プロパティへ焼き込む。
    // spacing/icon はレイヤ定数のため "icon|spacing|place|rot" をグループキーにする
    const lineStack = spec.lines || (spec.line ? [spec.line] : []);
    for (const l of lineStack) {
      const d = l?.decor;
      if (!d) continue;
      if (d.kind === "markerline" && d.markers?.length) {
        const cv = markerLayersToCanvas(d.markers);
        if (cv) {
          const id = `qd${uid}_${icons.size}`;
          icons.set(id, cv);
          feature.properties.__kasc_mgrp = [
            id, Math.max(d.intervalPx || 30, 1),
            d.placement === "centralpoint" ? "line-center" : "line",
            d.rotateMarker === false ? 0 : 1,
          ].join("|");
        }
      } else if (d.kind === "hashline" && d.tick) {
        const id = `qh${uid}_${icons.size}`;
        icons.set(id, hashTickCanvas(d.tick));
        feature.properties.__kasc_hgrp = [id, Math.max(d.intervalPx || 10, 1)].join("|");
      } else if (d.kind === "rasterline" && d.image) {
        const pat = linePatternCanvas(d.image);
        if (pat) {
          const id = `ql${uid}_${fills.size}`;
          fills.set(id, pat);
          feature.properties.__kasc_lpat = id;
          feature.properties.__kasc_lpatw = Math.max(l.widthPx || 2, 0.5);
          if (d.offsetPx) feature.properties.__kasc_loff = d.offsetPx;
        }
      } else if (d.kind === "linref" && /LineString/.test(feature.geometry?.type || "")) {
        // 里程標: 等間隔標点を別地物として生成。text/icon はレイヤ定数の
        // ため書式グループ __kasc_lrg でまとめる(サイズ/色/回転/アイコン)
        const tf = d.text || {};
        let mic = "";
        if (d.showMarker && d.markers?.length) {
          const cv = markerLayersToCanvas(d.markers);
          if (cv) { mic = `qm${uid}_${icons.size}`; icons.set(mic, cv); }
        }
        const gkey = [
          Math.max(Math.round(tf.sizePx || 12), 6),
          rgbaToCss(tf.fill || [0, 0, 0, 1]),
          tf.halo ? rgbaToCss(tf.halo.color) : "",
          tf.halo?.widthPx || 0,
          d.rotate ? 1 : 0, mic,
        ].join("|");
        for (const smp of linRefSamplesGeojson(feature.geometry, d)) {
          lrPts.push({ type: "Feature", properties: {
            __kasc_lronly: 1,
            __kasc_lrt: linRefFormatText(smp.dist, d.num),
            __kasc_lrr: d.rotate ? -(smp.angle * 180 / Math.PI) : 0,
            __kasc_lrg: gkey,
          }, geometry: { type: "Point", coordinates: smp.coord } });
        }
      }
    }
    // 装飾系レイヤ(MarkerLine/HashLine/RasterLine/LinearReferencing)は
    // QGIS では刻み・マーカー・画像・標点のみを描き実線は引かない。
    // 最上位レイヤが装飾なら実線ストロークを抑え、下位に実線レイヤが
    // あればそちらを使う
    if (spec.line?.decor && /^(markerline|hashline|rasterline|linref|arrowline|interpolated)$/.test(spec.line.decor.kind)) {
      const lowerSolid = lineStack.slice(0, -1).filter(l => l && !l.decor).pop();
      if (lowerSolid) {
        feature.properties.__kasc_stroke = rgbaToCss(lowerSolid.color);
        feature.properties.__kasc_stroke_opaque = cssOpaque(feature.properties.__kasc_stroke);
        feature.properties.__kasc_width = lowerSolid.widthPx;
        feature.properties.__kasc_lopa = alphaOf(lowerSolid.color);
      } else {
        feature.properties.__kasc_stroke = "rgba(0,0,0,0)";
        feature.properties.__kasc_stroke_opaque = feature.properties.__kasc_stroke;
        feature.properties.__kasc_width = 0;
        feature.properties.__kasc_lopa = 0;
      }
    }
    // heatmapRenderer: 地物ごとの重みを焼き込む
    if (compiled.heatmap) {
      const w = Number(compiled.heatmap.weightFn ? compiled.heatmap.weightFn(feature.properties) : 1);
      const mv = compiled.heatmap.maxValue || 1;
      feature.properties.__kasc_heat = Math.min(Math.max((Number.isFinite(w) ? w : 1) / mv, 0), 1);
    }
  }
  // LinearReferencing 生成点をソースへ追加(__kasc_lronly で通常点描画から除外)
  for (const p of lrPts) geojson.features.push(p);
  // symbollevels=1 の近似: 地物別 zRank を *-sort-key で層内描画順へ
  const zlay = compiled.symbolLevels
    ? k => ({ [k]: ["coalesce", ["get", "__kasc_zkey"], 0] }) : () => ({});
  // 破線・ブレンドごとの line レイヤ(line-dasharray/*-layer-blend は
  // データ駆動不可のため __kasc_lgrp = "blend|dashJSON" でグルーピング)
  const lgrpSet = new Set();
  const fblendSet = new Set();
  for (const f of geojson.features || []) {
    const g = f.properties?.__kasc_lgrp;
    if (g && !lgrpSet.has(g)) lgrpSet.add(g);
    const b = f.properties?.__kasc_fblend;
    if (b && !fblendSet.has(b)) fblendSet.add(b);
  }
  const noEmpty = ["!", ["has", "__kasc_empty"]];
  const nonPoint = ["all", ["!=", ["geometry-type"], "Point"], noEmpty];
  // パターン塗り(fill-pattern は画像IDのデータ駆動)。先に敷いてから単色ベース/枠線
  const fillKindsFor = (extra, blend) => {
    const bl = blend ? { "fill-layer-blend": blend } : {};
    return [
      ["fill", ["all", nonPoint, ...extra, ["has", "__kasc_fillpat"]], {
        "fill-pattern": ["get", "__kasc_fillpat"],
        // パターンタイル自体に QML 側アルファ/グラデーション色が焼き込み済み。
        // solid 無しのパターンへ既定 0.5 を掛けると Shapeburst/Gradient が
        // QGIS より著しく薄くなるため、ここでは二重適用しない
        "fill-opacity": 1,
        ...bl,
      }, zlay("fill-sort-key")],
      ["fill", ["all", nonPoint, ...extra, ["!", ["has", "__kasc_fillpat"]], ["has", "__kasc_fill"]], {
        "fill-color": ["coalesce", ["get", "__kasc_fill_opaque"], ["get", "__kasc_fill"], "#3a7bd5"],
        "fill-opacity": ["coalesce", ["get", "__kasc_fopa"], 0.5],
        ...bl,
      }, zlay("fill-sort-key")],
    ];
  };
  const kinds = [];
  if (fblendSet.size) {
    kinds.push(...fillKindsFor([["!", ["has", "__kasc_fblend"]]], null));
    for (const b of fblendSet) kinds.push(...fillKindsFor([["==", ["get", "__kasc_fblend"], b]], b));
  } else {
    kinds.push(...fillKindsFor([], null));
  }
  const linePaint = blend => ({
    "line-color": ["coalesce", ["get", "__kasc_stroke_opaque"], ["get", "__kasc_stroke"], "#2c5ea8"],
    "line-width": KASC_LINE_WIDTH_EXPR,
    "line-offset": ["coalesce", ["get", "__kasc_loff"], 0],
    "line-opacity": ["coalesce", ["get", "__kasc_lopa"], 1],
    ...(blend ? { "line-layer-blend": blend } : {}),
  });
  const lineLayout = {
    "line-join": ["coalesce", ["get", "__kasc_join"], "bevel"],
    "line-cap": ["coalesce", ["get", "__kasc_cap"], "butt"],
    ...zlay("line-sort-key"),
  };
  const noGrad = ["!", ["has", "__kasc_lggrp"]];
  if (lgrpSet.size) {
    // 実線レイヤ(非破線・通常合成の地物のみ)+ グループ別レイヤ
    kinds.push(["line", ["all", nonPoint, noGrad, ["!", ["has", "__kasc_lgrp"]]], linePaint(), lineLayout]);
    for (const g of lgrpSet) {
      const [blend, dash, blur] = g.split("|");
      kinds.push(["line", ["all", nonPoint, noGrad, ["==", ["get", "__kasc_lgrp"], g]],
        { ...linePaint(blend || null),
          ...(dash ? { "line-dasharray": JSON.parse(dash) } : {}),
          ...(blur ? { "line-blur": Number(blur) } : {}) }, lineLayout]);
    }
  } else {
    kinds.push(["line", ["all", nonPoint, noGrad], linePaint(), lineLayout]);
  }
  // InterpolatedLine: lineMetrics ソース + line-gradient で始点→終点色を
  // ネイティブ補間。グラデ地物は実線レイヤから noGrad で除外済み
  if (hasGrad) {
    const pairs = new Set();
    for (const f of geojson.features || []) {
      const g = f.properties?.__kasc_lggrp;
      if (g) pairs.add(g);
    }
    for (const g of pairs) {
      // g = "c1|c2|c3|..." — ramp 利用時は中間ストップも列に含める
      const cols = g.split("|").filter(Boolean);
      const stops = ["interpolate", ["linear"], ["line-progress"]];
      cols.forEach((c, i) => { stops.push(cols.length > 1 ? i / (cols.length - 1) : 0, c); });
      kinds.push(["line", ["all", nonPoint, ["==", ["get", "__kasc_lggrp"], g]], {
        "line-width": KASC_LINE_WIDTH_EXPR,
        "line-offset": ["coalesce", ["get", "__kasc_loff"], 0],
        "line-opacity": ["coalesce", ["get", "__kasc_lopa"], 1],
        "line-gradient": stops,
      }, lineLayout]);
    }
  }
  // MarkerLine/HashLine: symbol-placement:line + icon-image で線上装飾を再現。
  // spacing/placement はレイヤ定数のため地物グループ(__kasc_mgrp/hgrp)別レイヤ
  for (const prop of ["__kasc_mgrp", "__kasc_hgrp"]) {
    const groups = new Set();
    for (const f of geojson.features || []) {
      const g = f.properties?.[prop];
      if (g) groups.add(g);
    }
    for (const g of groups) {
      const [icon, spacing, place, rot] = g.split("|");
      kinds.push(["symbol", ["all", nonPoint, ["==", ["get", prop], g]], {}, {
        "icon-image": icon,
        "icon-size": 1,
        "symbol-placement": place === "line-center" ? "line-center" : "line",
        ...(place === "line-center" ? {} : { "symbol-spacing": Math.max(Number(spacing) || 250, 1) }),
        // rotate_marker=0(線に沿わない)は viewport 基準で立てる近似
        "icon-rotation-alignment": rot === "0" ? "viewport" : "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      }]);
    }
  }
  // RasterLine: line-pattern で画像を線に沿って繰り返す(幅は地物ごとの値)
  {
    const pats = new Set();
    for (const f of geojson.features || []) {
      const p = f.properties?.__kasc_lpat;
      if (p) pats.add(p);
    }
    for (const p of pats) {
      kinds.push(["line", ["all", nonPoint, ["==", ["get", "__kasc_lpat"], p]], {
        "line-pattern": p,
        "line-width": ["coalesce", ["get", "__kasc_lpatw"], 2],
        "line-opacity": ["coalesce", ["get", "__kasc_lopa"], 1],
      }, lineLayout]);
    }
  }
  // CentroidFill アイコン(ポリゴン中心点へ)
  kinds.push(["symbol", ["all", nonPoint, ["has", "__kasc_cicon"]], {}, {
    "icon-image": ["get", "__kasc_cicon"],
    "icon-size": 1, "icon-allow-overlap": true, "icon-ignore-placement": true,
  }]);
  // LinearReferencing の標点レイヤ(生成点地物 __kasc_lronly 対象)。
  // 書式グループ __kasc_lrg ごとにレイヤ定数を固めて出す
  {
    const lrGroups = new Set();
    for (const f of geojson.features || []) {
      const g = f.properties?.__kasc_lrg;
      if (g) lrGroups.add(g);
    }
    for (const g of lrGroups) {
      const [size, color, haloC, haloW, rot, mic] = g.split("|");
      kinds.push(["symbol", ["all", ["has", "__kasc_lrt"], ["==", ["get", "__kasc_lrg"], g]], {
        "text-color": color || "#000000",
        "text-halo-color": haloC || "rgba(0,0,0,0)",
        "text-halo-width": Number(haloW) || 0,
      }, {
        "text-field": ["get", "__kasc_lrt"],
        "text-size": Math.max(Number(size) || 12, 6),
        "text-font": ["literal", ["Noto Sans Regular"]],
        "text-rotate": rot === "1" ? ["get", "__kasc_lrr"] : 0,
        "text-rotation-alignment": "map",
        "text-anchor": "center",
        "text-allow-overlap": true,
        "text-ignore-placement": true,
        "symbol-placement": "point",
        ...zlay("symbol-sort-key"),
      }]);
      if (mic) {
        kinds.push(["symbol", ["all", ["has", "__kasc_lrt"], ["==", ["get", "__kasc_lrg"], g]], {}, {
          "icon-image": mic, "icon-size": 1,
          "icon-rotate": rot === "1" ? ["get", "__kasc_lrr"] : 0,
          "icon-rotation-alignment": "map",
          "icon-allow-overlap": true, "icon-ignore-placement": true,
          ...zlay("symbol-sort-key"),
        }]);
      }
    }
  }
  // 点シンボル: markerCanvas アイコンがあれば icon-image、無ければ circle フォールバック
  // (linref 生成点は __kasc_lronly で除外)
  const pointOnly = ["all", ["==", ["geometry-type"], "Point"], noEmpty, ["!", ["has", "__kasc_lronly"]]];
  kinds.push(["symbol", ["all", pointOnly, ["has", "__kasc_icon"]], {}, {
    "icon-image": ["get", "__kasc_icon"],
    "icon-size": 1, "icon-allow-overlap": true, "icon-ignore-placement": true,
    ...zlay("symbol-sort-key"),
  }]);
  kinds.push(["circle", ["all", pointOnly, ["!", ["has", "__kasc_icon"]]], {
    // MapUnit マーカーは __kasc_cmf(zoom0 半径 px)で zoom 連動、mus 境界でクランプ
    // (zoom は top-level interpolate/step のみ許可のため両端ストップ側で case)
    "circle-radius": [
      "interpolate", ["exponential", 2], ["zoom"],
      0, ["case", ["has", "__kasc_cmf"],
        ["min", ["coalesce", ["get", "__kasc_cmhi"], 1e6],
          ["max", ["coalesce", ["get", "__kasc_cmlo"], 0], ["get", "__kasc_cmf"]]],
        ["coalesce", ["get", "__kasc_cr"], 5]],
      1, ["case", ["has", "__kasc_cmf"],
        ["min", ["coalesce", ["get", "__kasc_cmhi"], 1e6],
          ["max", ["coalesce", ["get", "__kasc_cmlo"], 0], ["*", 2, ["get", "__kasc_cmf"]]]],
        ["coalesce", ["get", "__kasc_cr"], 5]],
    ],
    "circle-color": ["coalesce", ["get", "__kasc_color"], "#2c5ea8"],
    "circle-opacity": ["coalesce", ["get", "__kasc_copa"], 1],
    "circle-stroke-color": ["coalesce", ["get", "__kasc_csc"], ["get", "__kasc_stroke"], "#ffffff"],
    "circle-stroke-width": ["coalesce", ["get", "__kasc_csw"], 1],
  }, zlay("circle-sort-key")]);
  // <labeling>: 焼き込んだ __kasc_label 系プロパティを参照する symbol レイヤを追加。
  // symbol-placement 等の非データ駆動 layout は配置モード別にレイヤを分ける
  const baked = bakeQmlLabels(geojson, compiled, icons);
  let labelScaleRange = null;
  if (baked) {
    labelScaleRange = { minScale: baked.minScale, maxScale: baked.maxScale };
    const labeled = geojson.features.filter(f => f.properties?.__kasc_label);
    const placements = [...new Set(labeled.map(f => f.properties.__kasc_label_placement || "point"))];
    for (const pm of placements.length ? placements : ["point"]) {
      const group = labeled.filter(f => (f.properties.__kasc_label_placement || "point") === pm);
      // text-variable-anchor は非データ駆動のため __kasc_label_vgrp
      // (predefinedPositionOrder の候補+radial em の JSON)でサブグループ化。
      // 無しは "" の通常レイヤ
      const vgrps = [...new Set(group.map(f => f.properties.__kasc_label_vgrp || ""))];
      for (const vg of vgrps) {
      const sub = group.filter(f => (f.properties.__kasc_label_vgrp || "") === vg);
      const allowOverlap = sub.every(f => f.properties.__kasc_label_overlap === true);
      const keepUpright = sub.every(f => f.properties.__kasc_label_upright !== false);
      const spacing = Math.min(...sub.map(f => f.properties.__kasc_label_spacing || 250));
      const maxw = Math.min(...sub.map(f => f.properties.__kasc_label_maxw || 10));
      const lh = sub[0]?.properties.__kasc_label_lh ?? 1;
      const letter = sub[0]?.properties.__kasc_label_letter ?? 0;
      const tf = sub.every(f => f.properties.__kasc_label_tf === "uppercase") ? "uppercase"
        : sub.every(f => f.properties.__kasc_label_tf === "lowercase") ? "lowercase" : "none";
      const maxa = Math.max(...sub.map(f => Number(f.properties.__kasc_label_maxa) || 0), 0);
      let vanchors = null, vrad = 0;
      if (vg) {
        try { const a = JSON.parse(vg); vanchors = a[0]; vrad = a[1]; } catch (_) { /* JSON 破損は通常配置へ */ }
      }
      kinds.push(["symbol", ["all", ["has", "__kasc_label"], ["==", ["get", "__kasc_label_placement"], pm],
        vg ? ["==", ["get", "__kasc_label_vgrp"], vg] : ["!", ["has", "__kasc_label_vgrp"]]], {
        "text-color": ["coalesce", ["get", "__kasc_label_color"], "#222222"],
        "text-halo-color": ["coalesce", ["get", "__kasc_label_halo"], "rgba(0,0,0,0)"],
        "text-halo-width": ["coalesce", ["get", "__kasc_label_halo_w"], 0],
      }, {
        "symbol-placement": pm === "line" ? "line" : "point",
        "text-field": ["get", "__kasc_label"],
        "text-size": ["coalesce", ["get", "__kasc_label_size"], 12],
        "text-font": ["literal", ["Noto Sans Regular"]],
        "text-rotate": ["coalesce", ["get", "__kasc_label_rot"], 0],
        ...(vanchors?.length ? {
          // predefinedPositionOrder: 候補位置へ順次試行するネイティブ配置。
          // text-anchor/text-offset は variable-anchor 系と併用不可のため出さない
          "text-variable-anchor": vanchors,
          "text-radial-offset": vrad,
          "text-justify": "auto",
        } : {
          "text-offset": ["get", "__kasc_label_off"],
          "text-anchor": ["coalesce", ["get", "__kasc_label_anchor"], "center"],
          "text-justify": ["coalesce", ["get", "__kasc_label_justify"], "auto"],
        }),
        "symbol-sort-key": ["coalesce", ["get", "__kasc_label_sort"], 0],
        "symbol-spacing": Math.max(spacing, 1),
        "symbol-avoid-edges": false,
        "text-allow-overlap": allowOverlap,
        "text-keep-upright": keepUpright,
        "text-optional": true,
        "text-padding": 2,
        "text-max-width": Math.max(maxw, 1),
        ...(letter ? { "text-letter-spacing": letter } : {}),
        ...(lh && lh !== 1 ? { "text-line-height": lh } : {}),
        ...(tf !== "none" ? { "text-transform": tf } : {}),
        ...(pm === "line" && maxa ? { "text-max-angle": maxa } : {}),
      }]);
      }
    }
    // bufferNoFill(中空ハロー)ラベル: bakeQmlLabels が canvas ラスタライズして
    // __kasc_label_img へ画像キーを焼いた地物を icon-image で表示する。
    // icon-optional で衝突時の自動非表示(=ラベルの declutter 相当)を有効化
    const iconLabels = geojson.features.filter(f => f.properties?.__kasc_label_img);
    if (iconLabels.length) {
      const iconOverlap = iconLabels.every(f => f.properties.__kasc_label_overlap === true);
      kinds.push(["symbol", ["has", "__kasc_label_img"], {}, {
        "icon-image": ["get", "__kasc_label_img"],
        "icon-size": 1,
        "icon-rotate": ["coalesce", ["get", "__kasc_label_rot"], 0],
        "icon-rotation-alignment": "viewport",
        "icon-offset": ["coalesce", ["get", "__kasc_label_off_px"], ["literal", [0, 0]]],
        "icon-anchor": ["coalesce", ["get", "__kasc_label_anchor"], "center"],
        "symbol-placement": "point",
        "symbol-sort-key": ["coalesce", ["get", "__kasc_label_sort"], 0],
        "symbol-avoid-edges": false,
        "icon-allow-overlap": iconOverlap,
        "icon-optional": true,
        "icon-padding": 2,
      }]);
    }
  }
  return {
    kinds,
    props: KASC_PROPS,
    labelScaleRange,
    heatmap: compiled.heatmap || null,
    lineMetrics: hasGrad, // ソースへ lineMetrics:true を渡す印(line-gradient 要件)
    icons,
    fills,
  };
}
