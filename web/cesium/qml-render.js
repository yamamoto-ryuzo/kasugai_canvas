// QML スタイル(.qml)の Cesium への適用（描画側バインディング）
// パース・式評価・シンボルコンパイルは /shared/qml-style.js を参照。
// 本ファイルは Cesium 固有の entity/primitive 適用部のみを持つ。
import { toCesiumColor, dashPattern, markerLayersToCanvas, fillPartsToTile, shapeburstDistanceCanvas, projectPolysWebMercator, scaleFillPartsAlpha, rgbaToCss, qmlLabelCanvas, evalGeomExpr, geomExpressionParts, fillPartsForGeometryPart, diagramCanvas, linRefFormatText, clampMapUnitsPerPixel, interpolatedColorAt, sizeToPx, blankCheckForPart } from "../shared/qml-style.js";

// シンボルサイズの表示倍率。QGIS は mm→px 変換にモニタの物理 dpi
// (例: 1920px/34cm パネルで約143dpi)を使うが、ブラウザの CSS px は
// 96dpi 固定で物理 dpi を取得できない。QGIS と同じ見た目にするには
// 物理dpi/96 を掛ける必要がある。143dpi パネルで 1.49 ≒ 1.5。
// 設定画面の「表示倍率」で可変(window.__displaySizeScale、既定1.5)
const DISPLAY_SIZE_SCALE = 1.5;
function lineDevPx(px) {
  const n = Number(px);
  if (!Number.isFinite(n) || n <= 0) return n;
  return n * (window.__displaySizeScale || DISPLAY_SIZE_SCALE);
}
import { trimCoordsPlanar, TRIM_PX_TO_M, arrowLinePolygonRings, geomInteriorPointGeo, centroidFillPointsGeo, qgisRandomPointsInPolygonGeom, randomFillDensityCount, bufferPolylinePlanar } from "../shared/qml-2d.js";

const Cesium = window.Cesium;

// ---------------------------------------------------------------------------
// Cesium への適用
// ---------------------------------------------------------------------------

// ---- GeometryGenerator 一般形(#64) ----
// entity の描画ジオメトリを GeoJSON(4326) へ戻す
const _cartoDeg = c => {
  const g = Cesium.Cartographic.fromCartesian(c);
  return [g.longitude * 180 / Math.PI, g.latitude * 180 / Math.PI];
};
const _degToCart = c => Cesium.Cartesian3.fromDegrees(c[0], c[1]);

function entityGeoJsonGeom(entity, t) {
  try {
    if (entity.polygon?.hierarchy) {
      const h = entity.polygon.hierarchy.getValue?.(t);
      const polys = (Array.isArray(h) ? h : (h ? [h] : [])).filter(Boolean)
        .map(p => [(p.positions || p).map(_cartoDeg),
                   ...(p.holes || []).map(r => (r.positions || r).map(_cartoDeg))]);
      if (!polys.length || !polys[0][0]?.length) return null;
      return polys.length === 1
        ? { type: "Polygon", coordinates: polys[0] }
        : { type: "MultiPolygon", coordinates: polys };
    }
    if (entity.polyline?.positions) {
      const pos = entity.polyline.positions.getValue?.(t) || [];
      return pos.length ? { type: "LineString", coordinates: pos.map(_cartoDeg) } : null;
    }
    if (entity.position) {
      const c = entity.position.getValue?.(t);
      return c ? { type: "Point", coordinates: _cartoDeg(c) } : null;
    }
  } catch (_) { /* ジオメトリ逆変換失敗時は GG 適用なし */ }
  return null;
}

// GeoJSON(4326) → 描画片の列挙(polygon hierarchy / line positions / point position)
// partNum は元の生成ジオメトリ内の QGIS @geometry_part_num(1始まり)
function* geomToParts(geom) {
  for (const leaf of geomExpressionParts(geom)) {
    const g = leaf.geometry, t = g?.type;
    if (t === "Polygon") {
      const poly = g.coordinates;
      if (!poly[0]?.length) continue;
      yield {
        kind: "polygon",
        partNum: leaf.partNum,
        hierarchy: new Cesium.PolygonHierarchy(
          poly[0].map(_degToCart),
          (poly.slice(1) || []).map(r => new Cesium.PolygonHierarchy(r.map(_degToCart)))),
      };
    } else if (t === "LineString") {
      if (g.coordinates?.length >= 2) yield { kind: "line", partNum: leaf.partNum, positions: g.coordinates.map(_degToCart) };
    } else if (t === "Point") {
      if (g.coordinates?.length >= 2) yield { kind: "point", partNum: leaf.partNum, position: _degToCart(g.coordinates) };
    }
  }
}

// spec.gg の各パートを評価し、生成ジオメトリを補助エンティティとして描く。
// fill=生成ポリゴン / line=生成ライン / marker=生成点へのマーカー描画
function applyGeometryGenerators(entity, ggList, t, ctx) {
  const { addAux, clamp, opacity } = ctx;
  (window.__qmlGg ||= { parts: 0, calls: 0 }).calls++;
  const base = entityGeoJsonGeom(entity, t);
  if (!base) return;
  const props = entityFeatureProps(entity, t);
  for (const part of ggList) {
    const gen = evalGeomExpr(part.expr, base, { units: part.units, vars: ctx.vars || {} });
    if (!gen) continue;
    for (const piece of geomToParts(gen)) {
      if (part.kind === "fill" && piece.kind === "polygon") {
        const geomFillParts = fillPartsForGeometryPart(part.fillParts || [], gen, piece.partNum, props, ctx.vars || {});
        const { solidBase, tile } = fillPartsToTile(scaleFillPartsAlpha(geomFillParts, opacity));
        const polyDesc = {
          hierarchy: piece.hierarchy,
          material: tile
            ? new Cesium.ImageMaterialProperty({ image: tile, transparent: true })
            : new Cesium.ColorMaterialProperty(toCesiumColor(solidBase || [0, 0, 0, 0.4])),
        };
        if (part.outline) {
          polyDesc.outline = true;
          polyDesc.outlineColor = toCesiumColor(mulAlpha(part.outline.color, opacity));
          polyDesc.outlineWidth = lineDevPx(part.outline.widthPx || 1);
        }
        if (addAux({ polygon: polyDesc })) (window.__qmlGg ||= { parts: 0 }).parts++;
      } else if (part.kind === "line" && (piece.kind === "line" || piece.kind === "polygon")) {
        const positions = piece.kind === "line" ? piece.positions : piece.hierarchy.positions;
        if (addAux({
          polyline: {
            positions,
            width: new Cesium.ConstantProperty(lineDevPx(part.line.widthPx || 1)),
            material: dashMaterialProperty(mulAlpha(part.line.color, opacity), part.line.dash),
            clampToGround: clamp,
            arcType: Cesium.ArcType.GEODESIC,
          },
        })) (window.__qmlGg ||= { parts: 0 }).parts++;
      } else if (part.kind === "marker" && piece.kind !== "line") {
        const cart = piece.kind === "point" ? piece.position
          : Cesium.BoundingSphere.fromPoints(piece.positions || piece.hierarchy.positions).center;
        if (addAux({
          position: cart,
          billboard: {
            image: new Cesium.ConstantProperty(markerLayersToCanvas(part.markers)),
            scale: 1,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
            color: Cesium.Color.WHITE.withAlpha(opacity),
          },
        })) (window.__qmlGg ||= { parts: 0 }).parts++;
      }
    }
  }
}

function entityFeatureProps(entity, time) {
  try {
    const p = entity.properties;
    return p?.getValue ? (p.getValue(time) || {}) : (p || {});
  } catch (e) {
    return {};
  }
}

function entityCentroid(entity, time) {
  try {
    const hierarchy = entity.polygon?.hierarchy?.getValue?.(time);
    const positions = hierarchy?.positions || entity.polyline?.positions?.getValue?.(time);
    if (!positions?.length) return null;
    // 頂点ごとの Cartesian3 確保を避けて数値加算する(大きいポリゴンで効く)
    let sx = 0, sy = 0, sz = 0;
    for (const p of positions) { sx += p.x; sy += p.y; sz += p.z; }
    const n = positions.length;
    return new Cesium.Cartesian3(sx / n, sy / n, sz / n);
  } catch (e) {
    return null;
  }
}

// Cartesian3 位置列を先頭/末尾のメートル指定で切断する
// (弦距離近似: トリム量は小さいため弧長との差は無視できる)
function trimCartesianPositions(positions, startM = 0, endM = 0) {
  if (!positions?.length || positions.length < 2) return positions;
  if (!(startM > 0 || endM > 0)) return positions;
  const pts = positions.map(p => [p.x, p.y, p.z]);
  const out = trimCoordsPlanar(pts, startM, endM);
  if (out === pts) return positions;
  return out.map(c => new Cesium.Cartesian3(c[0], c[1], c[2]));
}

// <effect> glow 系の色(<Option name="color"> 等)を QGIS 色配列で返す
function parseCesiumFxColor(fx) {
  const v = fx?.color ?? fx?.fill_color ?? fx?.glow_color;
  if (typeof v === "string") {
    const parts = v.split(",").map(Number);
    if (parts.length >= 3 && parts.every(Number.isFinite)) {
      return [parts[0] / 255, parts[1] / 255, parts[2] / 255,
        (parts.length > 3 ? parts[3] : 255) / 255];
    }
  }
  return null;
}

// polyline 用の破線マテリアル。[on,off]px → 16bit パターン
function dashMaterialProperty(color, dash) {
  if (!dash?.length) return new Cesium.ColorMaterialProperty(toCesiumColor(color));
  const total = dash.reduce((a, b) => a + b, 0);
  let pattern = 0;
  for (let i = 0; i < 16; i++) {
    const t = ((i + 0.5) / 16) * total;
    let acc = 0, on = true;
    for (let j = 0; j < dash.length; j++) {
      if (t < acc + dash[j]) { on = j % 2 === 0; break; }
      acc += dash[j];
    }
    if (on) pattern |= (1 << (15 - i));
  }
  if (!pattern) pattern = 0xffff;
  return new Cesium.PolylineDashMaterialProperty({ color: toCesiumColor(color), dashPattern: pattern, dashLength: total });
}

// rgba 配列のアルファへ係数を乗算する(レイヤ透過度 opacity= 用)
function mulAlpha(rgba, f) {
  if (!rgba || f >= 1) return rgba;
  return [rgba[0], rgba[1], rgba[2], (rgba.length > 3 ? rgba[3] : 1) * f];
}

// 縮尺分母 → 概算カメラ距離(m)。evaluate の規則スケール変換と同式
function scaleDenomToDist(s) {
  return s > 0 ? s * 0.00028 * 900 / (2 * Math.tan(Math.PI / 6)) : 0;
}

// minFeatureSize(mm→px) の実寸換算(参照縮尺 1:10000 で 1px≒2.8m)
const LABEL_M_PER_PX = 0.00028 * 10000;

// polyline entity の中点座標と、中点付近セグメントの回転角(度)を返す
function polylineMidpoint(entity, time) {
  try {
    const positions = entity.polyline?.positions?.getValue?.(time);
    if (!positions || positions.length < 2) return null;
    // 全長の半分にある点を拾う。Cartographic 変換は中点セグメントの2点だけに
    // 絞る(全頂点分の配列を確保すると長いラインで O(n) の確保が無駄になる)
    let total = 0;
    for (let i = 0; i + 1 < positions.length; i++) {
      total += Cesium.Cartesian3.distance(positions[i], positions[i + 1]);
    }
    let acc = 0, seg = 0, segLen = 0;
    const half = total / 2;
    for (; seg + 1 < positions.length; seg++) {
      segLen = Cesium.Cartesian3.distance(positions[seg], positions[seg + 1]);
      if (acc + segLen >= half) break;
      acc += segLen;
    }
    const i = Math.min(seg, positions.length - 2);
    const li = Cesium.Cartesian3.distance(positions[i], positions[i + 1]);
    const mid = Cesium.Cartesian3.lerp(positions[i], positions[i + 1],
      li ? (half - acc) / li : 0.5, new Cesium.Cartesian3());
    // セグメント方位: 度→画面回転角(北基準時計回り→東基準反時計へ)
    const a = Cesium.Cartographic.fromCartesian(positions[i]);
    const b = Cesium.Cartographic.fromCartesian(positions[i + 1]);
    const bearing = Math.atan2(b.longitude - a.longitude, b.latitude - a.latitude);
    return { position: mid, bearing };
  } catch (e) { return null; }
}


// ポリゴン内部に収まる点を探す(centroidInside/fitInsidePolygon 用)。
// 重心が内部なら重心、外なら最長辺の中点を内部側へ寄せた近似点を返す
function pointInsidePolygon(entity, time, centerOverride) {
  try {
    const hierarchy = entity.polygon?.hierarchy?.getValue?.(time);
    const positions = hierarchy?.positions;
    if (!positions?.length) return null;
    const ring = positions.map(p => Cesium.Cartographic.fromCartesian(p));
    const center = centerOverride || entityCentroid(entity, time);
    if (!center) return null;
    const cc = Cesium.Cartographic.fromCartesian(center);
    // ray casting
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i].longitude, yi = ring[i].latitude;
      const xj = ring[j].longitude, yj = ring[j].latitude;
      if (((yi > cc.latitude) !== (yj > cc.latitude))
        && (cc.longitude < (xj - xi) * (cc.latitude - yi) / (yj - yi) + xi)) inside = !inside;
    }
    if (inside) return center;
    // 重心が外: 最長辺の中点へ寄せる
    let best = null, bestLen = -1;
    for (let i = 0; i + 1 < positions.length; i++) {
      const d = Cesium.Cartesian3.distance(positions[i], positions[i + 1]);
      if (d > bestLen) { bestLen = d; best = Cesium.Cartesian3.lerp(positions[i], positions[i + 1], 0.5, new Cesium.Cartesian3()); }
    }
    return best;
  } catch (e) { return null; }
}

// エンティティ(entity 描画経路)にコンパイル済みスタイルを適用する。
// clamp: 地形ドレープ中か(ドレープ時はポリゴンのアウトラインが描かれないため
// 周線を別途 polyline で引く)。opacity: レイヤ透過度(色アルファへ乗算)
export function applyQmlStyleToDataSource(ds, style, { clamp = false, clampRef = null, time = null, hiddenSymbols = null, opacity = 1, relayoutLabels = true } = {}) {
  if (!style) return;
  // 補助エンティティの生成/削除とラベル更新を1回の変更通知に束ねる。
  // 逐次変更だと実行中のプリミティブ構築と競合し(属性リスト不整合など)
  // レンダリングクラッシュを起こすことがある
  if (ds._qmlApplying) return;
  ds._qmlApplying = true;
  try { ds.entities.suspendEvents?.(); } catch (_) {}
  try {
  _applyQmlStyleToDataSourceInner(ds, style, { clamp, clampRef, time, hiddenSymbols, opacity });
  } finally {
    ds._qmlApplying = false;
    try { ds.entities.resumeEvents?.(); } catch (_) {}
  }
  // 再適用で初期非表示へ戻ったラベルを復帰させるため declutter を再評価する
  // (透過度変更等ジオメトリ不変のケースは前回表示状態が引き継がれるが、
  // 凡例切替やルール変化で新たに出るラベルは再評価が必要)。
  // relayoutLabels=false(透過度のみの再適用)では再評価しない:
  // 表示状態は carry で完全に引き継がれ、declutter の再配置は
  // 投影行列のタイミング差で表示判定が揺れてラベルが一時的に減る原因になる
  if (relayoutLabels && ds._qmlLabels?.length) requestLabelDeclutter();
}

function _applyQmlStyleToDataSourceInner(ds, style, { clamp = false, clampRef = null, time = null, hiddenSymbols = null, opacity = 1 } = {}) {
  const t = time || Cesium.JulianDate.now();
  // 1回の適用パス内で同一 entity のジオメトリ走査をメモ化する。
  // ラベル位置決定はフォールバックチェインで最大4回の重心計算、
  // line 配置は位置と回転で2回の中点計算を行うため、頂点数の多い地物で
  // O(頂点) の走査が重複するのを防ぐ
  const geomMemo = new Map();
  const memoFor = entity => {
    let m = geomMemo.get(entity);
    if (!m) { m = {}; geomMemo.set(entity, m); }
    return m;
  };
  const centroidOf = entity => {
    const m = memoFor(entity);
    if (!("c" in m)) m.c = entityCentroid(entity, t);
    return m.c;
  };
  const midpointOf = entity => {
    const m = memoFor(entity);
    if (!("m" in m)) m.m = polylineMidpoint(entity, t);
    return m.m;
  };
  const insidePointOf = entity => {
    const m = memoFor(entity);
    if (!("i" in m)) m.i = pointInsidePolygon(entity, t, centroidOf(entity));
    return m.i;
  };
  const largestPartOf = entity => {
    const m = memoFor(entity);
    if (!("l" in m)) m.l = largestPartCentroid(entity, t);
    return m.l;
  };
  // ドレープ時の点・ラベル高さ基準。billboard/label/point は
  // classificationType を持たないため heightReference で地形/3D Tiles へ
  // クランプする。clampRef 未指定の呼び出しは従来通り CLAMP_TO_GROUND とみなす
  const hRef = clamp ? (clampRef ?? Cesium.HeightReference.CLAMP_TO_GROUND) : null;
  const hasHidden = !!(hiddenSymbols && hiddenSymbols.size);
  // 前回適用時に生成した補助エンティティ(装飾線・積層線)を掃除する
  for (const e of ds._qmlAux || []) { try { ds.entities.remove(e); } catch (_) {} }
  ds._qmlAux = [];
  // ラベル障害物(obstacleType): 地物 bbox を衝突判定の placed へ登録するため収集
  ds._qmlObstacles = [];
  const addAux = ent => {
    try {
      // 位置を持つ補助エンティティは座標の NaN を除外する(描画クラッシュ防止)
      const okPos = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
      if (ent.polyline?.positions) {
        ent.polyline.positions = ent.polyline.positions.filter(okPos);
        if (ent.polyline.positions.length < 2) return null;
      }
      if (ent.position && !okPos(ent.position)) return null;
      if (ent.polygon?.hierarchy?.positions) {
        ent.polygon.hierarchy = new Cesium.PolygonHierarchy(ent.polygon.hierarchy.positions.filter(okPos));
        if (ent.polygon.hierarchy.positions.length < 3) return null;
      }
      // ドレープ中は補助エンティティの点・ラベルも地表へクランプする
      if (hRef != null) {
        if (ent.billboard) ent.billboard.heightReference = hRef;
        if (ent.label) ent.label.heightReference = hRef;
        if (ent.point) ent.point.heightReference = hRef;
      }
      const e = ds.entities.add(ent);
      e._kascAux = true;
      ds._qmlAux.push(e);
      return e;
    } catch (_) { return null; }
  };
  // ラベル: 全地物の spec を先に確定し、maxNumLabels 制限(優先度・zIndex 順)と
  // コールアウト生成を後段へ回せるようにする
  const labelCandidates = new Map();
  const pendingCallouts = [];
  const pendingShadows = [];
  if (style.labelFor) {
    const list = [];
    for (const entity of ds.entities.values) {
      const spec = style.labelFor(entityFeatureProps(entity, t));
      if (spec) list.push({ entity, spec });
    }
    const lim = Math.max(0, ...list.map(c => c.spec.limitNumLabels ? (c.spec.maxNumLabels || 0) : 0));
    const kept = lim && list.length > lim
      ? new Set(list.slice().sort((a, b) => (b.spec.priority - a.spec.priority) || (b.spec.zIndex - a.spec.zIndex)).slice(0, lim))
      : null;
    for (const c of list) if (!kept || kept.has(c)) labelCandidates.set(c.entity, c);
  }
  const allEnts = [...ds.entities.values];
  const dbg = window.__kascQmlDbg
    ? { ents: 0, noSpec: 0, cand: labelCandidates.size, prevT: 0, prevF: 0, prevU: 0, carryF: 0, elseHide: 0, newGfx: 0 }
    : null;
  // invertedPolygonRenderer: 地物ごとの外枠−穴は外枠同士が重なって半透明色が
  // 積算されるため、ループ中はリングを集約するだけに留め、ループ後に代表1
  // エンティティへ「外枠−全地物リングの穴」の1枚マスクを設定する
  const invPending = style.inverted ? [] : null;
  for (const entity of allEnts) {
    if (entity._kascAux) continue;
    if (dbg) dbg.ents++;
    const props = entityFeatureProps(entity, t);
    // 凡例の条件別チェックで非表示化されたシンボルにだけ該当する地物は隠す
    const hiddenByLegend = hasHidden && style.namesFor
      && (() => { const names = style.namesFor(props); return names.length > 0 && names.every(name => hiddenSymbols.has(name)); })();
    const spec = hiddenByLegend ? null : style.evaluate(props);
    const hasPoint = !!entity.billboard;
    const hasLine = !!entity.polyline;
    const hasFill = !!entity.polygon;
    // 再適用(レイヤ透過度・凡例・縮尺ルール変更等)でラベル gfx を
    // 作り直す際、declutter 再評価までの間に表示が消えないよう
    // 前回ラベル gfx の表示判定を引き継ぐ。
    // bufferNoFill ラベルは entity.billboard を共有するため、
    // マーカー処理が show を上書きする「前」に読んでおく必要がある
    const prevLabelGfx = entity._kascLabelGfx || null;
    const prevLabelShow = prevLabelGfx?.show?.getValue?.(t);
    if (dbg) { if (prevLabelShow === true) dbg.prevT++; else if (prevLabelShow === false) dbg.prevF++; else dbg.prevU++; }

    if (!spec) {
      if (dbg) dbg.noSpec++;
      if (entity.billboard) entity.billboard.show = new Cesium.ConstantProperty(false);
      if (entity.polyline) entity.polyline.show = new Cesium.ConstantProperty(false);
      if (entity.polygon) entity.polygon.show = new Cesium.ConstantProperty(false);
      if (entity.label) entity.label.show = new Cesium.ConstantProperty(false);
      continue;
    }

    // GeometryGenerator 一般形(#64): $geometry+常用関数を地物ジオメトリへ
    // 評価し、生成ジオメトリを補助エンティティとして描く
    if (spec.gg?.length) {
      try { applyGeometryGenerators(entity, spec.gg, t, { addAux, clamp, opacity, vars: style.vars || {} }); }
      catch (e) { console.warn("GeometryGenerator 描画に失敗しました:", e); }
    }

    const ddc = spec.scale ? new Cesium.DistanceDisplayCondition(spec.scale.near, spec.scale.far) : null;

    // ポイント → billboard(canvas 合成アイコン)
    if (hasPoint) {
      if (spec.markers?.length) {
        const canvas = markerLayersToCanvas(spec.markers);
        // bufferNoFill ラベルとの共存用にマーカー canvas を記録する
        // (billboard は1枠しかないためラベル側で合成して描く)
        entity._kascMarkerCanvas = canvas;
        entity.billboard.show = new Cesium.ConstantProperty(true);
        entity.billboard.image = new Cesium.ConstantProperty(canvas);
        entity.billboard.scale = new Cesium.ConstantProperty(1);
        // MapUnit/MetersInMapUnits: メートル実寸のためカメラ距離で拡縮する
        // (installMapUnitScaler が _qmlMapUnits を参照して更新)
        const mu = spec.markers.find(m => m?.sizeMeters);
        if (mu) (entity._qmlMapUnits ||= {}).billboard = { meters: mu.sizeMeters, refPx: Math.max(canvas.height || 1, 1), mus: mu.sizeMetersMus || null };
        else if (entity._qmlMapUnits) delete entity._qmlMapUnits.billboard;
        entity.billboard.verticalOrigin = new Cesium.ConstantProperty(Cesium.VerticalOrigin.CENTER);
        entity.billboard.horizontalOrigin = new Cesium.ConstantProperty(Cesium.HorizontalOrigin.CENTER);
        // レイヤ透過度: 焼き付け済みキャンバス全体へ乗算する
        entity.billboard.color = new Cesium.ConstantProperty(Cesium.Color.WHITE.withAlpha(opacity));
        if (hRef != null) entity.billboard.heightReference = new Cesium.ConstantProperty(hRef);
        // markerLayersToCanvas は rotationDeg を画像へ焼き込むため、
        // billboard.rotation で再回転しない(二重回転になる)
        if (ddc) entity.billboard.distanceDisplayCondition = new Cesium.ConstantProperty(ddc);
      } else {
        entity._kascMarkerCanvas = null;
        entity.billboard.show = new Cesium.ConstantProperty(false);
      }
    }

    // ダイアグラム(#108): 地物属性から円グラフ/棒グラフ canvas を生成して billboard 追加
    if (style.diagram) {
      try {
        const cv = diagramCanvas(style.diagram, props);
        if (cv) {
          const dpos = entity.position?.getValue?.(t)
            || (hasLine ? midpointOf(entity) : null)
            || centroidOf(entity);
          if (dpos) addAux({ position: dpos, billboard: { image: cv, verticalOrigin: Cesium.VerticalOrigin.CENTER, horizontalOrigin: Cesium.HorizontalOrigin.CENTER } });
        }
      } catch (_) { /* ダイアグラム描画失敗は本体描画を止めない */ }
    }

    // ライン
    if (hasLine) {
      if (spec.line) {
        entity.polyline.show = new Cesium.ConstantProperty(true);
        // <effect> glow/outerglow は PolylineGlowMaterial で近似(破線と両立
        // しないため破線優先)。glowPower は blur/spread の px から幅比で推定
        const glowFx = (spec.line.effects || []).find(fx =>
          /^(outer)?glow$/i.test(String(fx?.type || "")));
        const glowBlurPx = glowFx
          ? Math.max(Number(glowFx.blur_level ?? glowFx.blur_radius ?? 0)
              * ({ Point: 96 / 72, Pixel: 1, MapUnit: 0.3 * 96 / 25.4,
                  MetersInMapUnits: 0.3 * 96 / 25.4, RenderMetersInMapUnits: 0.3 * 96 / 25.4 }[glowFx.blur_unit] ?? 96 / 25.4), 0)
          : 0;
        if (glowFx && !spec.line.dash?.length && Cesium.PolylineGlowMaterialProperty) {
          const w = Math.max(spec.line.widthPx || 1, 0.5);
          entity.polyline.material = new Cesium.PolylineGlowMaterialProperty({
            color: toCesiumColor(mulAlpha(
              parseCesiumFxColor(glowFx) || spec.line.color, opacity)),
            glowPower: Math.min(Math.max((glowBlurPx || 4) / (w * 4), 0.03), 0.25),
          });
        } else {
          entity.polyline.material = dashMaterialProperty(mulAlpha(spec.line.color, opacity), spec.line.dash);
        }
        entity.polyline.width = new Cesium.ConstantProperty(lineDevPx(spec.line.widthPx));
        // MapUnit/MetersInMapUnits の線幅: Cesium polyline は画面 px 幅しか
        // 持てないため CorridorGraphics(実幅 m の帯)へ置き換える
        // (QgsRenderContext の MapUnits 分岐相当。mus は実距離描画へ移るため不要)
        if (Number.isFinite(spec.line.widthMeters) && !spec.line.dash?.length
            && !spec.line.decor) {
          const pos0 = entity.polyline.positions?.getValue?.(t);
          if (pos0?.length >= 2) {
            entity.polyline.show = new Cesium.ConstantProperty(false);
            addAux({
              corridor: {
                positions: pos0,
                width: new Cesium.ConstantProperty(spec.line.widthMeters),
                cornerType: { bevel: Cesium.CornerType.BEVEL, miter: Cesium.CornerType.MITERED, round: Cesium.CornerType.ROUNDED }[spec.line.join] ?? Cesium.CornerType.ROUNDED,
                material: new Cesium.ColorMaterialProperty(toCesiumColor(mulAlpha(spec.line.color, opacity))),
                ...(clamp ? { height: new Cesium.ConstantProperty(0) } : {}),
              },
            });
          }
        }
        // symbollevels 近似: 地物最小 pass を ground プリミティブの zIndex へ
        // (非クランプの 3D 空間では深度ソートが優先されるため無効)
        if (Number.isFinite(spec.zRank)) {
          entity.polyline.zIndex = new Cesium.ConstantProperty(spec.zRank);
          if (entity.polygon) entity.polygon.zIndex = new Cesium.ConstantProperty(spec.zRank);
        }
        // 線端トリム(QML trim_distance): 基準縮尺換算のメートル値で
        // Cartesian3 位置列を弦距離切断する近似
        // templated line(MarkerLine/HashLine)の trim は renderLineDecor 内の
        // サンプラーが元ライン基準で処理する。ここで先に切断すると二重適用になり、
        // 特に Percentage は全長比がずれるため対象外にする
        const decorTrims = spec.line.decor
          && (Number(spec.line.decor.trimStartNum) || Number(spec.line.decor.trimEndNum));
        const tsU = decorTrims ? 0 : (spec.line.trimStartPx || 0) * TRIM_PX_TO_M;
        const teU = decorTrims ? 0 : (spec.line.trimEndPx || 0) * TRIM_PX_TO_M;
        if (tsU > 0 || teU > 0) {
          const pos0 = entity.polyline.positions?.getValue?.(t);
          if (pos0?.length >= 2) {
            entity.polyline.positions = new Cesium.ConstantProperty(
              trimCartesianPositions(pos0, tsU, teU));
          }
        }
        if (ddc) entity.polyline.distanceDisplayCondition = new Cesium.ConstantProperty(ddc);
        // 複数ラインシンボル(ケーシング)と装飾線は補助エンティティで近似描画。
        // 補助描画の失敗で本体レンダリングを止めないよう try/catch で囲む
        try {
          if (spec.lines?.length > 1) {
            const pos = entity.polyline.positions?.getValue?.(t);
            if (pos?.length > 1) {
              for (let i = spec.lines.length - 2; i >= 0; i--) {
                const l = spec.lines[i];
                const ltsU = (l.trimStartPx || 0) * TRIM_PX_TO_M;
                const lteU = (l.trimEndPx || 0) * TRIM_PX_TO_M;
                addAux({
                  polyline: {
                    positions: (ltsU > 0 || lteU > 0)
                      ? trimCartesianPositions(pos, ltsU, lteU) : pos,
                    width: new Cesium.ConstantProperty(lineDevPx(l.widthPx)),
                    material: dashMaterialProperty(mulAlpha(l.color, opacity), l.dash),
                    clampToGround: entity.polyline.clampToGround?.getValue?.(t) ?? clamp,
                    arcType: entity.polyline.arcType?.getValue?.(t) ?? Cesium.ArcType.GEODESIC,
                  },
                });
              }
            }
          }
          if (spec.line.decor) {
            renderLineDecor(entity, spec.line.decor, t, { addAux, clamp, opacity });
          }
        } catch (_) { /* 補助描画のみ失敗 */ }
      } else {
        entity.polyline.show = new Cesium.ConstantProperty(false);
      }
    }

    // ポリゴン
    if (hasFill) {
      // invertedPolygonRenderer: 地物 bbox を大きく広げた外枠 − 地物リング(穴)の
      // マスクへ差し替える(±180跨ぎの世界矩形はプリミティブ分割で壊れるため
      // データ周辺の矩形に留める)
      if (!style.inverted && entity._qmlInvHier) {
        // inverted 適用で差し替えた hierarchy を元地物へ復元する
        try {
          entity.polygon.hierarchy = new Cesium.ConstantProperty(entity._qmlInvHier);
          entity.polygon.height = undefined;
        } catch (_) {}
        entity._qmlInvHier = null;
      }
      if (style.inverted && spec.fillParts?.length) {
        try {
          const h = entity._qmlInvHier ?? entity.polygon?.hierarchy?.getValue?.(t);
          const parts = Array.isArray(h) ? h : (h ? [h] : []);
          if (parts.length) {
            entity._qmlInvHier = h;
            entity._qmlInvSpec = spec;
            invPending.push(entity);
          }
        } catch (_) { /* 収集失敗時は元地物のまま */ }
      }
      if (spec.fillParts?.length && !invPending?.includes(entity)) {
        entity.polygon.show = new Cesium.ConstantProperty(true);
        const effFillParts = scaleFillPartsAlpha(spec.fillParts, opacity);
        // ShapeburstFill は矩形 bbox 近似ではなく、実ポリゴン縁からの距離場を使う。
        // Cesium の ImageMaterial はポリゴンへクリップされるため、bbox へ伸ばす
        // 透明マスク付き画像をそのまま material へ渡せる
        const shapeGp = effFillParts.length === 1 ? effFillParts[0]?.gradient : null;
        let shapeTile = null;
        if (shapeGp?.shapeburst) {
          try {
            const gj = entityGeoJsonGeom(entity, t);
            const rawPolys = gj?.type === "Polygon" ? [gj.coordinates]
              : gj?.type === "MultiPolygon" ? gj.coordinates : null;
            const sk = JSON.stringify([shapeGp.color1, shapeGp.color2, shapeGp.useWholeShape, shapeGp.maxDistancePx, shapeGp.blurRadiusPx, shapeGp.ignoreRings]);
            // use_whole_shape=0 の max_distance/blur_radius は画面 px 指定。
            // 距離場画像への換算は生成時のメルカトル m/px に依存するため、地物
            // 中心での実 m/px ÷ cos(緯度) を渡し、ズーム変化は installMapUnitScaler
            // 側で 5% 超の変化時に再生成して追随させる
            const proj = projectPolysWebMercator(rawPolys);
            entity._qmlShapeburstPolys = proj;
            entity._qmlShapeburstGp = shapeGp;
            if (!entity._qmlShapeburstPos && proj?.length) {
              let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
              for (const poly of proj) for (const ring of poly) for (const pt of ring || []) {
                x0 = Math.min(x0, pt[0]); x1 = Math.max(x1, pt[0]);
                y0 = Math.min(y0, pt[1]); y1 = Math.max(y1, pt[1]);
              }
              if (x1 > x0 && y1 > y0) {
                const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
                const lon = mx / 6378137 * 180 / Math.PI;
                const lat = (2 * Math.atan(Math.exp(my / 6378137)) - Math.PI / 2) * 180 / Math.PI;
                entity._qmlShapeburstPos = Cesium.Cartesian3.fromDegrees(lon, lat);
                entity._qmlShapeburstLat = lat * Math.PI / 180;
              }
            }
            const mp0 = entity._qmlShapeburstPos ? metersPerPixelAt(entity._qmlShapeburstPos) : 0;
            const mpp = mp0 > 0 ? mp0 / Math.max(Math.cos(entity._qmlShapeburstLat || 0), 1e-6) : 0;
            if (entity._qmlShapeburstKey !== sk || !entity._qmlShapeburstTile ||
                (mpp > 0 && Math.abs(mpp - (entity._qmlShapeburstMpp || 0)) / Math.max(entity._qmlShapeburstMpp || 0, 1e-9) > 0.05)) {
              entity._qmlShapeburstKey = sk;
              entity._qmlShapeburstMpp = mpp;
              entity._qmlShapeburstTile = shapeburstDistanceCanvas(proj, shapeGp, mpp > 0 ? { mpp } : undefined);
            }
            shapeTile = entity._qmlShapeburstTile;
          } catch (_) { shapeTile = null; }
        } else {
          entity._qmlShapeburstPolys = null; // shapeburst 以外への切替で残存状態をクリア
        }
        const { solidBase, tile: sharedTile, tileMeters } = fillPartsToTile(effFillParts, { includeRandom: false, aspect: polygonEntityAspect(entity, t) });
        const tile = shapeTile || sharedTile;
        if (tile) {
          // GradientFill/ShapeburstFill のタイルは地物 bbox 全体を表す
          // 1枚絵(反復パターンではない)なので repeat=1。線・点・画像の
          // 反復パターンだけ実寸タイルから repeat を計算する
          const isFeatureGradient = spec.fillParts?.some(pt => pt.gradient);
          const repeat = isFeatureGradient ? new Cesium.Cartesian2(1, 1) : computeFillRepeat(entity, t, tileMeters);
          entity._qmlFillTileMeters = isFeatureGradient ? 0 : tileMeters;
          // Shapeburst の不透明色では alpha ブレンドを切る。Cesium の ground primitive は
          // transparent=true だと白背景との合成誤差が薄い斑として出やすく、
          // ポリゴン形状自体は geometry がクリップするため不透明時に画像 alpha は不要
          const shapeOpaque = !!shapeTile && [shapeGp?.color1, shapeGp?.color2]
            .every(c => !c || c[3] == null || c[3] >= 0.999);
          entity.polygon.material = new Cesium.ImageMaterialProperty({ image: tile, repeat, transparent: shapeTile ? !shapeOpaque : true });
        } else if (solidBase) {
          entity.polygon.material = new Cesium.ColorMaterialProperty(toCesiumColor(solidBase));
          // 2.5D レンダラ近似: 非ドレープ時のみ立体押出し(クランプと両立しない)(#64)
          if (style?.d25 && !clamp) entity.polygon.extrudedHeight = new Cesium.ConstantProperty(style.d25.heightM ?? style.d25.height ?? 10);
        } else {
          entity.polygon.material = new Cesium.ColorMaterialProperty(Cesium.Color.TRANSPARENT);
        }
        if (ddc) entity.polygon.distanceDisplayCondition = new Cesium.ConstantProperty(ddc);
      } else {
        entity.polygon.show = new Cesium.ConstantProperty(false);
      }
      // アウトライン: ドレープ時は polygon.outline が効かないため polyline で引く。
      // ただし entity が元から polyline を持つ(GeometryCollection)場合は上書きしない
      if (spec.outline) {
        const ring = outlinePositions(entity, t);
        if (hasLine) {
          entity.polygon.outline = new Cesium.ConstantProperty(true);
          entity.polygon.outlineColor = new Cesium.ConstantProperty(toCesiumColor(mulAlpha(spec.outline.color, opacity)));
        } else if (ring?.length) {
          if (!entity.polyline) entity.polyline = new Cesium.PolylineGraphics();
          entity.polyline.show = new Cesium.ConstantProperty(true);
          entity.polyline.positions = new Cesium.ConstantProperty(ring.concat([ring[0]]));
          entity.polyline.width = new Cesium.ConstantProperty(lineDevPx(spec.outline.widthPx));
          entity.polyline.material = dashMaterialProperty(mulAlpha(spec.outline.color, opacity), spec.outline.dash);
          entity.polyline.clampToGround = new Cesium.ConstantProperty(clamp);
          entity.polyline.arcType = new Cesium.ConstantProperty(Cesium.ArcType.GEODESIC);
          if (clamp) {
            entity.polyline.classificationType = entity.polygon.classificationType;
          }
          if (ddc) entity.polyline.distanceDisplayCondition = new Cesium.ConstantProperty(ddc);
        } else {
          entity.polygon.outline = new Cesium.ConstantProperty(true);
          entity.polygon.outlineColor = new Cesium.ConstantProperty(toCesiumColor(mulAlpha(spec.outline.color, opacity)));
        }
      } else if (spec.fillParts?.length) {
        entity.polygon.outline = new Cesium.ConstantProperty(false);
      }
      // RandomMarkerFill: 規則格子タイルではなく、ポリゴン内へ seed 固定の
      // 乱数点を補助 billboard として配置する。count_method=0 は個数を厳密に使う
      for (const fp of spec.fillParts || []) {
        const pp = fp?.pointPattern;
        if (!pp?.random || !pp.markers?.length) continue;
        try {
          const gj = entityGeoJsonGeom(entity, t);
          if (!gj) continue;
          const ptsFlat = [];
          const walkCoords = v => {
            if (!Array.isArray(v)) return;
            if (typeof v[0] === "number" && typeof v[1] === "number") ptsFlat.push(v);
            else for (const q of v) walkCoords(q);
          };
          walkCoords(gj.coordinates);
          if (!ptsFlat.length) continue;
          const xs = ptsFlat.map(p => p[0]), ys = ptsFlat.map(p => p[1]);
          const minX = Math.min(...xs), maxX = Math.max(...xs);
          const minY = Math.min(...ys), maxY = Math.max(...ys);
          let count = Math.max(Math.round(pp.count || 0), 0);
          if (!count) {
            const center = centroidOf(entity);
            const mpp = center ? (metersPerPixelAt(center) || TRIM_PX_TO_M) : TRIM_PX_TO_M;
            const densPx = Math.max(pp.spacingX * pp.spacingY, 1);
            count = randomFillDensityCount(gj, mpp, densPx);
          }
          count = Math.min(count, 400);
          if (!count) continue;
          const canvas = markerLayersToCanvas(pp.markers);
          // QGIS は geom.randomPointsInPolygon(count, seed) を各地物へ独立に
          // 適用する。entity.id を seed に混ぜると合同ポリゴンで配置が崩れるため
          // 2D エンジンと同じ三角形面積重み付き mt19937 実装を使う
          for (const pt of qgisRandomPointsInPolygonGeom(gj, count, Number(pp.seed) || 0)) {
            addAux({ position: Cesium.Cartesian3.fromDegrees(pt[0], pt[1]), billboard: {
              image: canvas,
              verticalOrigin: Cesium.VerticalOrigin.CENTER,
              horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
              color: Cesium.Color.WHITE.withAlpha(opacity),
            } });
          }
        } catch (_) { /* random marker 生成失敗は本体描画を止めない */ }
      }
      // 重心マーカー(CentroidFill)
      if (spec.centroid?.length) {
        // CentroidFill は頂点平均ではなく面積重心(point_on_surface=1 では
        // GEOS 式ポリゴン内代表点)を使う。非対称形状で QGIS より左上/右下へ
        // ずれる従来の entityCentroid(頂点平均)はフォールバックに留める。
        // point_on_all_parts の複数配置は先頭(最大パート)のみ対応
        let center = null;
        try {
          const gj = entityGeoJsonGeom(entity, t);
          const pts = gj ? centroidFillPointsGeo(gj, { onSurface: !!spec.centroid.opts?.onSurface, allParts: !!spec.centroid.opts?.allParts }) : [];
          if (pts.length) center = Cesium.Cartesian3.fromDegrees(pts[0][0], pts[0][1]);
        } catch (_) { center = null; }
        center = center || centroidOf(entity);
        if (center) {
          entity.position = new Cesium.ConstantPositionProperty(center);
          if (!entity.billboard) entity.billboard = new Cesium.BillboardGraphics();
          const canvas = markerLayersToCanvas(spec.centroid);
          entity._kascMarkerCanvas = canvas; // マーカー同様ラベルとの合成対象
          entity.billboard.image = new Cesium.ConstantProperty(canvas);
          entity.billboard.verticalOrigin = new Cesium.ConstantProperty(Cesium.VerticalOrigin.CENTER);
          entity.billboard.horizontalOrigin = new Cesium.ConstantProperty(Cesium.HorizontalOrigin.CENTER);
          if (hRef != null) entity.billboard.heightReference = new Cesium.ConstantProperty(hRef);
        }
      }
    }

    // ラベル
    if (style.labelFor) {
      const labelSpec = labelCandidates.get(entity)?.spec || null;
      const text = labelSpec?.text ?? "";
      if (labelSpec && text) {
        const pl = labelSpec.placement || {};
        const q = pl.quad || { h: 0, v: 0 };
        // minFeatureSize/fitInsidePolygon は画面投影ベースの declutter で
        // ズーム連動して判定する(ここで固定係数で隠すとズームイン時に復活しない)
        let showLabel = true;
        // fitInsidePolygon の収まり判定は画面投影ベースの declutter で
        // ズーム連動して行う(ここで固定係数で隠すとズームイン時に復活しない)
        if (showLabel) {
          const anchorPos = entity.position ? entity.position.getValue(t) : null;
          // 位置決定: DD PositionX/Y > ライン中点 > ポリゴン内部点 > 重心
          let labelPos = null;
          if (labelSpec.position) {
            labelPos = Cesium.Cartesian3.fromDegrees(labelSpec.position.x, labelSpec.position.y);
          } else if (hasLine && ["line", "curved", "horizontal", "perimeter"].includes(pl.mode)) {
            labelPos = midpointOf(entity)?.position || centroidOf(entity);
          } else if (hasFill && (pl.centroidInside || pl.fitInsidePolygon)) {
            labelPos = insidePointOf(entity) || centroidOf(entity);
          } else if (hasFill && labelSpec.largestPartOnly) {
            // マルチパート最大パートのみ: 最大面積パートの重心を選ぶ
            labelPos = largestPartOf(entity) || centroidOf(entity);
          } else if (!entity.position && (hasLine || hasFill)) {
            labelPos = centroidOf(entity);
          }
          if (labelPos) entity.position = new Cesium.ConstantPositionProperty(labelPos);
          // コールアウト: ラベル位置が地物から離れた場合に引き出し線を引く
          const anchor = anchorPos || centroidOf(entity);
          if (labelSpec.callout && labelPos && anchor && !Cesium.Cartesian3.equals(anchor, labelPos)) {
            pendingCallouts.push({ from: anchor, to: labelPos, line: labelSpec.callout.line });
          }
          // (ドロップシャドウは oxPx/hOrigin 確定後に登録する)
          const [oxPx, oyPx] = labelSpec.pixelOffsetOf ? labelSpec.pixelOffsetOf() : [0, 0];
          const overMode = pl.mode === "over" || (q.h === 0 && q.v === 0);
          const hOrigin = overMode ? Cesium.HorizontalOrigin.CENTER
            : q.h > 0 ? Cesium.HorizontalOrigin.LEFT : q.h < 0 ? Cesium.HorizontalOrigin.RIGHT : Cesium.HorizontalOrigin.CENTER;
          const vOrigin = overMode ? Cesium.VerticalOrigin.CENTER
            : q.v > 0 ? Cesium.VerticalOrigin.BOTTOM : q.v < 0 ? Cesium.VerticalOrigin.TOP : Cesium.VerticalOrigin.CENTER;
          // ライン配置は中点セグメントの方向へ回転
          let labelRot = pl.rotationDeg || 0;
          if (hasLine && ["line", "curved", "perimeter"].includes(pl.mode)) {
            const mid = midpointOf(entity);
            if (mid) labelRot += -(mid.bearing - Math.PI / 2) * 180 / Math.PI;
          }
          // 点地物はマーカー分だけ上下へ逃がす(従来の -12px 相当)
          const bump = hasPoint && q.v ? -Math.sign(q.v) * 12 : 0;
          const bg = labelSpec.background;
          // bufferNoFill(中空ハロー): LabelGraphics では中空を表せないため
          // canvas ラスタライズしたラベルを billboard で描く。
          // マーカー/centroid 画像と billboard 枠が競合する場合は
          // 1枚の canvas に合成して共存させる(マーカーが消えないように)
          let labelCanvasH = 0;
          const labelGfx = labelSpec.halo?.noFill && (() => {
            const r = qmlLabelCanvas(labelSpec);
            if (!r) return null;
            labelCanvasH = r.canvas?.height || 0;
            let img = r.canvas, baseOff = null;
            const mkCv = entity._kascMarkerCanvas;
            if (mkCv) {
              // 地物位置を原点としてマーカーは中心、ラベルは (oxPx,oyPx+bump) に配置
              const lx = oxPx, ly = oyPx + bump;
              const mw = mkCv.width || 1, mh = mkCv.height || 1;
              const lw = img.width || 1, lh = img.height || 1;
              const minX = Math.min(-mw / 2, lx - lw / 2), maxX = Math.max(mw / 2, lx + lw / 2);
              const minY = Math.min(-mh / 2, ly - lh / 2), maxY = Math.max(mh / 2, ly + lh / 2);
              const W = Math.max(1, Math.ceil(maxX - minX)), H = Math.max(1, Math.ceil(maxY - minY));
              const ax = -minX, ay = -minY; // canvas 内の地物位置(アンカー)
              const cv = document.createElement("canvas");
              cv.width = W; cv.height = H;
              const g2 = cv.getContext("2d");
              g2.drawImage(mkCv, ax - mw / 2, ay - mh / 2);
              g2.drawImage(img, ax + lx - lw / 2, ay + ly - lh / 2);
              img = cv;
              // ラベル中心が画面位置+(dx,dy)へ来る基準オフセット。
              // declutter は pixelOffset を (dx,dy) で上書きするため合成分を加える
              baseOff = { x: W / 2 - ax - lx, y: H / 2 - ay - ly };
            }
            entity.billboard = new Cesium.BillboardGraphics({
              image: img,
              color: Cesium.Color.WHITE.withAlpha(opacity),
              verticalOrigin: Cesium.VerticalOrigin.CENTER,
              horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
              pixelOffset: new Cesium.Cartesian2(oxPx + (baseOff?.x || 0), oyPx + bump + (baseOff?.y || 0)),
              rotation: labelRot ? -labelRot * Math.PI / 180 : 0,
              heightReference: hRef ?? undefined,
            });
            if (baseOff) entity.billboard._kascBaseOffset = baseOff;
            return entity.billboard;
          })();
          if (!labelGfx) {
            entity.label = new Cesium.LabelGraphics({
              text,
              font: labelSpec.fontCss,
              fillColor: toCesiumColor(mulAlpha(labelSpec.fill, opacity)),
              outlineColor: labelSpec.halo ? toCesiumColor(mulAlpha(labelSpec.halo.color, opacity)) : Cesium.Color.BLACK,
              outlineWidth: labelSpec.halo ? labelSpec.halo.widthPx : 0,
              style: labelSpec.halo ? Cesium.LabelStyle.FILL_AND_OUTLINE : Cesium.LabelStyle.FILL,
              horizontalOrigin: hOrigin,
              verticalOrigin: vOrigin,
              pixelOffset: new Cesium.Cartesian2(oxPx, oyPx + bump),
              rotation: labelRot ? -labelRot * Math.PI / 180 : 0,
              showBackground: !!bg,
              backgroundColor: bg ? toCesiumColor(mulAlpha(bg.fill, opacity)) : undefined,
              backgroundPadding: bg ? new Cesium.Cartesian2(bg.padPx[0] + 3, bg.padPx[1] + 3) : undefined,
              heightReference: hRef ?? undefined,
            });
          }
          // fontSizeUnit=MapUnit/MetersInMapUnits: 距離連動でラベルを拡縮
          if (labelSpec.sizeMeters) {
            const refPx = labelGfx ? (labelCanvasH || labelSpec.sizePx) : labelSpec.sizePx;
            (entity._qmlMapUnits ||= {})[labelGfx ? "billboard" : "label"] = { meters: labelSpec.sizeMeters, refPx: Math.max(refPx || 1, 1) };
          }
          // ラベル縮尺表示 → 規則縮尺との積集合を DDC として適用。
          // 今回生成した gfx を確実に選ぶ(bufferNoFill 時に entity.label が
          // 前回の通常ラベルの残骸を持っていることがあるため)
          const gfx = labelGfx ? entity.billboard : entity.label;
          const ls = labelSpec.labelScale;
          if (ls && (ls.minScale || ls.maxScale)) {
            const near = scaleDenomToDist(ls.minScale || 0);
            const far = ls.maxScale ? scaleDenomToDist(ls.maxScale) : Number.MAX_VALUE;
            gfx.distanceDisplayCondition = new Cesium.ConstantProperty(
              new Cesium.DistanceDisplayCondition(
                Math.max(ddc?.near ?? 0, near),
                Math.min(ddc?.far ?? Number.MAX_VALUE, far)));
          } else if (ddc) {
            gfx.distanceDisplayCondition = new Cesium.ConstantProperty(ddc);
          }
          // declutter 対象(重なり禁止系)は初期非表示にし、declutter が
          // 画面投影ベースで空き/収まりを判定したうえで復帰する
          // (初期に全表示してから消すちらつきを防ぐ)。
          // 再適用時は前回の表示判定を引き継ぎ、再評価(requestLabelDeclutter)
          // が走るまでラベルが消えないようにする
          if (!(labelSpec.displayAll || labelSpec.allowOverlap)) {
            gfx.show = new Cesium.ConstantProperty(prevLabelShow === true);
            if (dbg && prevLabelShow !== true) dbg.carryF++;
          }
          if (dbg) dbg.newGfx++;
          entity._kascLabelGfx = gfx;
          // ラベル gfx が付け替わった(bufferNoFill↔通常)場合、取り残された
          // 旧 gfx を隠す。ただし marker として再利用中の billboard は除く
          if (prevLabelGfx && prevLabelGfx !== gfx
            && !(prevLabelGfx === entity.billboard && spec.markers?.length)) {
            try { prevLabelGfx.show = new Cesium.ConstantProperty(false); } catch (_) {}
          }
          // ドロップシャドウ: 同色ラベルをオフセット重複で近似
          if (!labelGfx && labelSpec.shadow) pendingShadows.push({ entity, labelSpec, oxPx, oyPx: oyPx + bump, hOrigin, vOrigin });
          // ラベル障害物(obstacle): obstacle="1" かつ obstacleFactor>0 の地物が
          // 他ラベルの配置を妨げる。declutter で画面投影ジオメトリを placed へ
          // 事前登録するため収集する(obstacleType はポリゴンの判定モード)
          if (labelSpec.obstacle && labelSpec.obstacleFactor > 0) {
            const mk = spec.markers?.length ? markerLayersToCanvas(spec.markers) : null;
            ds._qmlObstacles.push({
              entity,
              kind: labelSpec.obstacleType,
              sizePx: mk ? Math.max(mk.width, mk.height) : (spec.line?.widthPx || 8) * 1.5,
              lineHalfPx: Math.max((spec.line?.widthPx || 1) / 2, 0.5),
            });
          }
        }
      } else if (entity._kascLabelGfx && !(entity._kascLabelGfx === entity.billboard && spec?.markers?.length)) {
        // 今回のスタイル評価でラベルが消えた地物の取り残しを隠す
        if (dbg) dbg.elseHide++;
        try { entity._kascLabelGfx.show = new Cesium.ConstantProperty(false); } catch (_) {}
        entity._kascLabelGfx = null;
      }
    }
  }
    // ラベルシャドウ(本体ラベルの後ろにオフセット重複で近似)。
    // addAux 経由で _qmlAux に登録し、スタイル再適用時に重複蓄積しないようにする
  for (const s of pendingShadows) {
    try {
      const sh = s.labelSpec.shadow;
      addAux({
        position: s.entity.position?.getValue?.(t) || s.entity.position,
        label: new Cesium.LabelGraphics({
          text: s.labelSpec.text,
          font: s.labelSpec.fontCss,
          fillColor: toCesiumColor(mulAlpha(sh.color, opacity)),
          outlineWidth: sh.radiusPx || 0,
          outlineColor: toCesiumColor(mulAlpha(sh.color, opacity)),
          style: sh.radiusPx ? Cesium.LabelStyle.FILL_AND_OUTLINE : Cesium.LabelStyle.FILL,
          horizontalOrigin: s.hOrigin, verticalOrigin: s.vOrigin,
          pixelOffset: new Cesium.Cartesian2(s.oxPx + sh.offsetPx[0], s.oyPx + sh.offsetPx[1]),
          heightReference: hRef ?? undefined,
        }),
      });
    } catch (e) { /* シャドウ生成失敗は無視 */ }
  }
  // コールアウト(引き出し線)
  for (const c of pendingCallouts) {
    try {
      addAux({
        polyline: {
          positions: [c.from, c.to],
          width: new Cesium.ConstantProperty(Math.max(c.line.widthPx, 0.5)),
          material: new Cesium.ColorMaterialProperty(toCesiumColor(mulAlpha(c.line.color, opacity))),
          clampToGround: new Cesium.ConstantProperty(clamp),
        },
      });
    } catch (e) { /* 追加失敗時は非表示扱い */ }
  }
  // invertedPolygonRenderer: 集約した全地物リングを穴とした外枠マスクを
  // 代表1エンティティへ設定する(QGIS はレイヤ全体に1枚の反転マスクを引く。
  // ±180跨ぎの世界矩形はプリミティブ分割で壊れるためデータ周辺の矩形に留める)
  if (invPending?.length) {
    try {
      let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
      const holes = [];
      for (const ent of invPending) {
        const h = ent._qmlInvHier;
        const parts = Array.isArray(h) ? h : (h ? [h] : []);
        for (const p of parts) {
          const ring = p.positions || p;
          if (ring?.length) holes.push(new Cesium.PolygonHierarchy(ring.slice().reverse()));
          for (const pos of ring || []) {
            const c = Cesium.Cartographic.fromCartesian(pos);
            w = Math.min(w, c.longitude); e = Math.max(e, c.longitude);
            s = Math.min(s, c.latitude); n = Math.max(n, c.latitude);
          }
        }
      }
      const carrier = invPending[0];
      if (Number.isFinite(w) && carrier) {
        const dw = Math.max((e - w) * 4, 0.5), dh = Math.max((n - s) * 4, 0.5);
        carrier.polygon.hierarchy = new Cesium.ConstantProperty(
          new Cesium.PolygonHierarchy(
            Cesium.Cartesian3.fromRadiansArray(
              [w - dw, s - dh, e + dw, s - dh, e + dw, n + dh, w - dw, n + dh]), holes));
        // GroundPrimitive は穴付きポリゴン非対応のため高さ指定で通常
        // Primitive(穴対応)へ切り替える。高さ0だと楕円体表面と同面になり
        // depthTestAgainstTerrain で深度競合して非表示になるため、
        // カメラ高度に比例して僅かに浮かせる
        carrier.polygon.height = new Cesium.CallbackProperty(
          () => Math.max((window._viewer?.scene?.camera?.positionCartographic?.height || 0) * 0.01, 1), false);
        carrier.polygon.perPositionHeight = new Cesium.ConstantProperty(false);
        carrier.polygon.show = new Cesium.ConstantProperty(true);
        const spec = carrier._qmlInvSpec;
        const { solidBase, tile, tileMeters } = fillPartsToTile(scaleFillPartsAlpha(spec.fillParts, opacity));
        if (tile) {
          const repeat = computeFillRepeat(carrier, t, tileMeters);
          carrier.polygon.material = new Cesium.ImageMaterialProperty({ image: tile, repeat, transparent: true });
        } else if (solidBase) {
          carrier.polygon.material = new Cesium.ColorMaterialProperty(toCesiumColor(solidBase));
        }
        if (spec.scale) carrier.polygon.distanceDisplayCondition = new Cesium.ConstantProperty(
          new Cesium.DistanceDisplayCondition(spec.scale.near, spec.scale.far));
      }
    } catch (_) { /* マスク生成失敗時は元地物のまま */ }
  }
  // declutter 用にラベル spec を退避
  ds._qmlLabels = [...labelCandidates.values()];
  if (dbg) (window.__kascQmlDbg.applies ||= []).push(dbg);
}


// マルチポリゴン entity の最大面積パートの重心を返す(labelPerPart=0 近似)
function largestPartCentroid(entity, t) {
  try {
    const h = entity.polygon?.hierarchy?.getValue?.(t);
    const parts = Array.isArray(h) ? h : (h ? [h] : []);
    if (parts.length < 2) return null;
    let best = null, bestArea = -1;
    for (const p of parts) {
      const pos = p.positions || p;
      if (!pos?.length) continue;
      // 面積近似: 経度×緯度のシューレース
      let area = 0, cx = 0, cy = 0, n = 0;
      for (let i = 0; i < pos.length; i++) {
        const c1 = Cesium.Cartographic.fromCartesian(pos[i]);
        const c2 = Cesium.Cartographic.fromCartesian(pos[(i + 1) % pos.length]);
        area += c1.longitude * c2.latitude - c2.longitude * c1.latitude;
        cx += c1.longitude; cy += c1.latitude; n++;
      }
      if (Math.abs(area) > bestArea && n) { bestArea = Math.abs(area); best = Cesium.Cartesian3.fromRadians(cx / n, cy / n); }
    }
    return best;
  } catch (e) { return null; }
}

// ---------------------------------------------------------------------------
// ラベル衝突回避(QGIS PAL の「重なったラベルを隠す」近似)
// Cesium には衝突管理がないため、画面投影したラベル矩形同士の重なりを
// 自前で検出し、優先度/zIndex が低い方を非表示にする。
// displayAll/allowOverlap のラベルは判定対象外(常時表示)。
// 順位付き位置(predefinedPositionOrder)は空きが見つかる位置へ移す。
// ---------------------------------------------------------------------------

// "TR,TL,BL,BR,T,L,B,R" → quad {h,v} リスト
function orderToQuads(order, fallback) {
  const map = {
    TR: { h: 1, v: 1 }, TL: { h: -1, v: 1 }, BR: { h: 1, v: -1 }, BL: { h: -1, v: -1 },
    T: { h: 0, v: 1 }, B: { h: 0, v: -1 }, R: { h: 1, v: 0 }, L: { h: -1, v: 0 },
  };
  const out = (order || []).map(k => map[String(k).trim().toUpperCase()]).filter(Boolean);
  return out.length ? out : [fallback || { h: 0, v: 0 }];
}

// ワールド座標 → 画面座標。worldToWindowCoordinates は最終描画フレームの
// 行列を使うため、カメラ移動直後・requestRenderMode の描画停止中は
// 古い投影になり得る → 投影不能(null)時は declutter 側で「非表示」ではなく
// 現状維持とし、古い行列による一斉消去を防ぐ
function toWindow(scene, pos) {
  const st = Cesium.SceneTransforms;
  if (st?.worldToWindowCoordinates) return st.worldToWindowCoordinates(scene, pos);
  if (st?.wgs84ToWindowCoordinates) return st.wgs84ToWindowCoordinates(scene, pos);
  return null;
}

const overlapBox = (a, b) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;

// --- ラベル障害物の実形状判定用 2D 幾何ヘルパー(画面座標系) ---
// 頂点列の bbox
function ptsBox(pts) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of pts) {
    if (p.x < x1) x1 = p.x; if (p.x > x2) x2 = p.x;
    if (p.y < y1) y1 = p.y; if (p.y > y2) y2 = p.y;
  }
  return { x1, y1, x2, y2 };
}
const _ori = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const _onSeg = (a, b, p) =>
  p.x >= Math.min(a.x, b.x) - 1e-9 && p.x <= Math.max(a.x, b.x) + 1e-9 &&
  p.y >= Math.min(a.y, b.y) - 1e-9 && p.y <= Math.max(a.y, b.y) + 1e-9;
// 線分同士の交差(端点接触を含む)
function segSeg(a, b, c, d) {
  const o1 = _ori(a, b, c), o2 = _ori(a, b, d), o3 = _ori(c, d, a), o4 = _ori(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  if (Math.abs(o1) < 1e-9 && _onSeg(a, b, c)) return true;
  if (Math.abs(o2) < 1e-9 && _onSeg(a, b, d)) return true;
  if (Math.abs(o3) < 1e-9 && _onSeg(c, d, a)) return true;
  if (Math.abs(o4) < 1e-9 && _onSeg(c, d, b)) return true;
  return false;
}
// 線分と矩形の交差(端点が箱内 or 箱のいずれかの辺と交差)
function segBoxHit(p, q, box) {
  const inBox = pt => pt.x >= box.x1 && pt.x <= box.x2 && pt.y >= box.y1 && pt.y <= box.y2;
  if (inBox(p) || inBox(q)) return true;
  const c1 = { x: box.x1, y: box.y1 }, c2 = { x: box.x2, y: box.y1 };
  const c3 = { x: box.x2, y: box.y2 }, c4 = { x: box.x1, y: box.y2 };
  return segSeg(p, q, c1, c2) || segSeg(p, q, c2, c3)
    || segSeg(p, q, c3, c4) || segSeg(p, q, c4, c1);
}
// 点のポリゴン内判定(射線法)
function pointInRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.y > p.y) !== (b.y > p.y) &&
      p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
// 投影ポリゴン vs ラベル矩形。obstacleType: 0=内部 1=境界のみ 2=全体。
// 境界のみはリング線分との交差(線幅ぶん pad)、内部/全体は面との重なりを見る
function polyBoxHit(obs, box) {
  const ring = obs.poly;
  if (obs.kind === 1) {
    const h = obs.half || 0;
    const pb = { x1: box.x1 - h, y1: box.y1 - h, x2: box.x2 + h, y2: box.y2 + h };
    for (let i = 0; i < ring.length; i++) {
      if (segBoxHit(ring[i], ring[(i + 1) % ring.length], pb)) return true;
    }
    return false;
  }
  const corners = [
    { x: box.x1, y: box.y1 }, { x: box.x2, y: box.y1 },
    { x: box.x2, y: box.y2 }, { x: box.x1, y: box.y2 },
  ];
  if (corners.some(c => pointInRing(c, ring))) return true;
  for (const p of ring) {
    if (p.x >= box.x1 && p.x <= box.x2 && p.y >= box.y1 && p.y <= box.y2) return true;
  }
  for (let i = 0; i < ring.length; i++) {
    if (segBoxHit(ring[i], ring[(i + 1) % ring.length], box)) return true;
  }
  return false;
}
// placed エントリとラベル矩形の衝突判定。bbox プリチェック後、
// 障害物は実形状(poly=ポリゴン/seg=折れ線)で詳細判定する
function obstacleHit(b, box) {
  if (!overlapBox(b, box)) return false;
  if (b.poly) return polyBoxHit(b, box);
  if (b.seg) {
    const pb = { x1: box.x1 - b.half, y1: box.y1 - b.half, x2: box.x2 + b.half, y2: box.y2 + b.half };
    for (let i = 0; i + 1 < b.seg.length; i++) if (segBoxHit(b.seg[i], b.seg[i + 1], pb)) return true;
    return false;
  }
  return true;
}

// ポリゴン entity の画面投影バウンディングボックス(fitInsidePolygon 判定用)。
// 頂点を間引いて投影コストを抑える
function polyScreenBox(scene, entity, t) {
  try {
    const h = entity.polygon?.hierarchy?.getValue?.(t);
    const parts = Array.isArray(h) ? h : (h ? [h] : []);
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const p of parts) {
      const pos = p.positions || p;
      if (!pos?.length) continue;
      const step = Math.max(1, Math.floor(pos.length / 120));
      for (let i = 0; i < pos.length; i += step) {
        const win = toWindow(scene, pos[i]);
        if (!win || !Number.isFinite(win.x)) continue;
        if (win.x < x1) x1 = win.x; if (win.x > x2) x2 = win.x;
        if (win.y < y1) y1 = win.y; if (win.y > y2) y2 = win.y;
      }
    }
    return Number.isFinite(x1) ? { x1, y1, x2, y2 } : null;
  } catch (e) { return null; }
}

// --- 装飾ライン(MarkerLine/HashLine/ArrowLine)の補助エンティティ生成 ---
// px → m の近似換算は qml-render のラベル用と同じ 1px≒2.8m(参照縮尺 1:10000)
function samplePolylinePositions(entity, t, stepM, { skipMultiples = 0 } = {}) {
  const pos = entity.polyline?.positions?.getValue?.(t);
  if (!pos || pos.length < 2) return [];
  const out = [];
  let acc = 0, dist = 0;
  const skip = Math.max(skipMultiples || 0, 0);
  const eps = stepM * 1e-6;
  for (let i = 0; i + 1 < pos.length; i++) {
    const a = pos[i], b = pos[i + 1];
    const len = Cesium.Cartesian3.distance(a, b);
    if (!len) continue;
    const ca = Cesium.Cartographic.fromCartesian(a), cb = Cesium.Cartographic.fromCartesian(b);
    const ang = Math.atan2(cb.longitude - ca.longitude, cb.latitude - ca.latitude);
    while (acc < len) {
      const d = dist + acc;
      // skip_multiples: その倍数地点の標点を除外(里程標用)
      if (!(skip > 0 && d > 0 && Math.abs(d % skip) < Math.max(eps, skip * 1e-6))) {
        const p = Cesium.Cartesian3.lerp(a, b, acc / len, new Cesium.Cartesian3());
        out.push({ position: p, angle: ang, dist: d });
      }
      acc += stepM;
    }
    acc -= len;
    dist += len;
  }
  return out;
}

// LinearReferencing 用: QGIS は interval をソース座標系の地図単位
// (4326=度)でユークリッド計測するため cartographic 度空間でサンプルする。
// 戻り値 [{position,angle,dist}] — angle は北基準方位 rad、dist は
// ソース単位(度)の累積距離。skipMultiples はその倍数地点を除外
function linRefSamples3D(pos, interval, { skipMultiples = 0, max = 500 } = {}) {
  const step = Math.max(interval || 0, 1e-9);
  const skip = Math.max(skipMultiples || 0, 0);
  const eps = step * 1e-6;
  const ll = (pos || []).map(p => {
    const c = Cesium.Cartographic.fromCartesian(p);
    return [Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude)];
  });
  const out = [];
  let acc = 0, next = step;
  for (let i = 0; i + 1 < ll.length && out.length < max; i++) {
    const [x1, y1] = ll[i], [x2, y2] = ll[i + 1];
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    if (!len) continue;
    const ang = Math.atan2(dx, dy);
    while (next <= acc + len + eps && out.length < max) {
      const t = Math.min(Math.max((next - acc) / len, 0), 1);
      if (!(skip > 0 && Math.abs(next % skip) < Math.max(eps, skip * 1e-6))) {
        out.push({ position: Cesium.Cartesian3.fromDegrees(x1 + dx * t, y1 + dy * t),
          angle: ang, dist: next });
      }
      next += step;
    }
    acc += len;
  }
  return out;
}

// MarkerLine 配置サンプリング(Cesium 版)。Qgis C++
// QgsTemplatedLineSymbolLayerBase(renderPolylineInterval/renderPolylineCentral/
// renderPolylineVertex/renderOffsetVertexAlongLine/markerAngle)準拠で
// qml-2d.js markerlineDecorSamples と同じ規約を Cartesian 空間で実装。
// 戻り値 [{position,angle}] — angle は北基準方位 rad(既存 s.angle 規約)
function markerlineDecorSamples3D(pos, decor, partIdx = 0) {
  const MAX = 500;
  const out = [];
  if (!pos || pos.length < 2) return out;
  // QGIS の MM/Pixel/Point 系は画面単位。カメラ距離から現在地点の
  // m/px を推定し、ズームで間隔が変わらないようにする(未取得時は従来の
  // 1:1万基準へフォールバック)。再サンプリングは縮尺変化時の再適用が担う。
  const mpp = metersPerPixelAt(pos[Math.floor(pos.length / 2)]) || LABEL_M_PER_PX;
  const screenPxToM = v => v * mpp;
  // QGIS 4.2+: trim_distance_start/end は templated line の配置にも効く。
  // Percentage は元ライン全長比、MapUnit/MetersInMapUnits はメートル近似、
  // 絵単位は px→m の既存規約で切断する。
  const ts0 = Number(decor.trimStartNum) || 0, te0 = Number(decor.trimEndNum) || 0;
  if (ts0 || te0) {
    let total0 = 0;
    for (let i = 1; i < pos.length; i++) total0 += Cesium.Cartesian3.distance(pos[i - 1], pos[i]);
    const conv = (v, unit) => {
      const u = String(unit || "MM");
      if (u === "Percentage") return total0 * v / 100;
      if (u === "MetersInMapUnits" || u === "RenderMetersInMapUnits") return v;
      if (u === "MapUnit") return v * 111319.9;
      return screenPxToM(sizeToPx(v, u) || 0);
    };
    pos = trimCartesianPositions(pos, conv(ts0, decor.trimStartUnit), conv(te0, decor.trimEndUnit));
    if (!pos || pos.length < 2) return out;
  }
  // blank_segments_unit → メートル距離 変換(MapUnit=4326度を m 概算換算、
  // 絵単位は px→m の既存 LABEL_M_PER_PX 規約、MetersInMapUnits=生値)
  const blankConv = v => {
    const u = String(decor.blankSegmentsUnit || "MM");
    if (u === "MetersInMapUnits" || u === "RenderMetersInMapUnits") return v;
    if (u === "MapUnit") return v * 111319.9;
    return screenPxToM(sizeToPx(v, u) || 0);
  };
  const blank = blankCheckForPart(decor, partIdx, blankConv);
  const ll = pos.map(p => Cesium.Cartographic.fromCartesian(p));
  const segAng = (i, j) => Math.atan2(ll[j].longitude - ll[i].longitude,
    ll[j].latitude - ll[i].latitude);
  const eq = (i, j) => ll[i].longitude === ll[j].longitude && ll[i].latitude === ll[j].latitude;
  const cum = [0];
  for (let i = 1; i < pos.length; i++)
    cum.push(cum[i - 1] + Cesium.Cartesian3.distance(pos[i - 1], pos[i]));
  const total = cum[cum.length - 1];
  const pointAt = d => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const segLen = cum[i] - cum[i - 1];
    const t = segLen > 0 ? Math.min(Math.max((d - cum[i - 1]) / segLen, 0), 1) : 0;
    return { position: Cesium.Cartesian3.lerp(pos[i - 1], pos[i], t, new Cesium.Cartesian3()),
      angle: segAng(i - 1, i) };
  };
  // C++ markerAngle 相当(頂点 index 基準)
  const vertexAngle = (isRing, i) => {
    const n = pos.length;
    if (isRing || (i > 0 && i < n - 1)) {
      let pi = i - 1, ni = i + 1;
      if (isRing && (i === 0 || i === n - 1)) { pi = n - 2; ni = 1; }
      while (pi >= 0 && eq(pi, i)) pi--;
      while (ni < n && eq(ni, i)) ni++;
      if (pi >= 0 && ni < n) {
        const a1 = segAng(pi, i), a2 = segAng(i, ni);
        return Math.atan2(Math.sin(a1) + Math.sin(a2), Math.cos(a1) + Math.cos(a2));
      }
      return 0;
    }
    if (i === 0) {
      for (let j = i; j < n - 1; j++) if (!eq(j, j + 1)) return segAng(j, j + 1);
    } else {
      for (let j = i; j >= 1; j--) if (!eq(j - 1, j)) return segAng(j - 1, j);
    }
    return 0;
  };
  const flags = new Set(String(decor.placement || "interval").split(/[|,\s]+/).filter(Boolean));
  if (!flags.size) flags.add("interval");
  const off = screenPxToM(decor.offsetAlongPx || 0);
  const avg = screenPxToM(decor.avgAnglePx || 0);
  const n = pos.length;
  const isRing = n > 2 && eq(0, n - 1);
  const windowAngle = d => avg > 0 ? (() => {
    const a = pointAt(Math.max(0, d - avg)).position;
    const b = pointAt(Math.min(total, d + avg)).position;
    const ca = Cesium.Cartographic.fromCartesian(a), cb = Cesium.Cartographic.fromCartesian(b);
    return Math.atan2(cb.longitude - ca.longitude, cb.latitude - ca.latitude);
  })() : undefined;
  if (flags.has("interval")) {
    const step = Math.max(screenPxToM(decor.intervalPx || 30), 1e-6);
    let d = off;
    if (isRing && total > 0 && off !== 0) d = ((off % total) + total) % total;
    for (; d <= total && out.length < MAX; d += step) {
      if (blank && blank(d)) continue;
      const s = pointAt(Math.min(d, total));
      const wa = windowAngle(d);
      out.push({ position: s.position, angle: wa !== undefined ? wa : s.angle });
    }
  }
  if (flags.has("vertex") || flags.has("curvepoint")) {
    const m = isRing ? n - 1 : n;
    for (let i = 0; i < m && out.length < MAX; i++) {
      if (blank && blank(cum[i])) continue;
      out.push({ position: pos[i], angle: vertexAngle(isRing, i) });
    }
  }
  if (flags.has("innervertices")) {
    const m = isRing ? n - 1 : n;
    for (let i = 1; i < m - 1 && out.length < MAX; i++) {
      if (blank && blank(cum[i])) continue;
      out.push({ position: pos[i], angle: vertexAngle(isRing, i) });
    }
  }
  if (flags.has("segmentcenter")) {
    for (let i = 0; i + 1 < n && out.length < MAX; i++) {
      if (eq(i, i + 1)) continue;
      if (blank && blank((cum[i] + cum[i + 1]) / 2)) continue;
      out.push({ position: Cesium.Cartesian3.midpoint(pos[i], pos[i + 1], new Cesium.Cartesian3()),
        angle: segAng(i, i + 1) });
    }
  }
  if (flags.has("firstvertex") && decor.everyPart !== false) {
    if (off > 0 && off <= total) { if (!blank || !blank(off)) out.push(pointAt(off)); }
    else if (off <= 0 && (!blank || !blank(0))) out.push({ position: pos[0], angle: vertexAngle(isRing, 0) });
  }
  if (flags.has("lastvertex") && decor.everyPart !== false) {
    if (off > 0 && off <= total) { if (!blank || !blank(total - off)) out.push(pointAt(total - off)); }
    else if (off <= 0 && (!blank || !blank(total))) out.push({ position: pos[n - 1], angle: vertexAngle(isRing, n - 1) });
  }
  if (flags.has("centralpoint")) {
    if (!blank || !blank(total / 2)) {
      const s = pointAt(total / 2);
      const wa = windowAngle(total / 2);
      out.push({ position: s.position, angle: wa !== undefined ? wa : s.angle });
    }
  }
  return out;
}

// 画面上方向(線分方位 rad)から hash_angle 度の刻みを地図上に作る
function offsetPos(pos, azimuthRad, distM) {
  const c = Cesium.Cartographic.fromCartesian(pos);
  // 111320/110540 はメートル/度。Cartographic はラジアンなので度へ換算後に
  // ラジアンへ戻す(戻さないと約57.3倍の偏移になる)
  const dLon = Cesium.Math.toRadians((distM * Math.sin(azimuthRad)) / (111320 * Math.cos(c.latitude)));
  const dLat = Cesium.Math.toRadians((distM * Math.cos(azimuthRad)) / 110540);
  return Cesium.Cartesian3.fromRadians(c.longitude + dLon, c.latitude + dLat, c.height);
}

// InterpolatedLine(#108): 始端→終端で色・幅を補間する線。頂点単位補間は
// entity polyline では表せないため、弧長 N 分割のセグメント群で近似する
function renderInterpolatedLine(entity, decor, t, { addAux, clamp, opacity }) {
  const pos = entity.polyline?.positions?.getValue?.(t);
  if (!pos || pos.length < 2) return;
  const cum = [0];
  for (let i = 1; i < pos.length; i++) cum.push(cum[i - 1] + Cesium.Cartesian3.distance(pos[i - 1], pos[i]));
  const total = cum[cum.length - 1];
  if (!(total > 0)) return;
  // 本体の単色ラインは補間セグメントで置き換える
  entity.polyline.show = new Cesium.ConstantProperty(false);
  const N = Math.min(32, Math.max(8, Math.round(total / 500)));
  // color_ramp_shader(items/stops)があればそちら優先、無ければ c1→c2 線形
  const lerpC = f => interpolatedColorAt(decor, f);
  // w1/w2 未指定(Lineburst 等)でも NaN 幅で消えないようフォールバック
  const w1 = Number.isFinite(decor.w1) ? decor.w1 : 1;
  const w2 = Number.isFinite(decor.w2) ? decor.w2 : w1;
  const clampToGround = entity.polyline.clampToGround?.getValue?.(t) ?? clamp;
  const arcType = entity.polyline.arcType?.getValue?.(t) ?? Cesium.ArcType.GEODESIC;
  let prev = pos[0];
  for (let i = 1; i <= N; i++) {
    const d = total * i / N;
    let j = 1;
    while (j < cum.length - 1 && cum[j] < d) j++;
    const f = Math.min(1, (d - cum[j - 1]) / Math.max(cum[j] - cum[j - 1], 1e-9));
    const pt = Cesium.Cartesian3.lerp(pos[j - 1], pos[j], f, new Cesium.Cartesian3());
    const f0 = (i - 0.5) / N;
    addAux({
      polyline: {
        positions: [prev, pt],
        width: new Cesium.ConstantProperty(lineDevPx(w1 + (w2 - w1) * f0)),
        material: new Cesium.ColorMaterialProperty(toCesiumColor(mulAlpha(lerpC(f0), opacity))),
        clampToGround,
        arcType,
      },
    });
    prev = pt;
  }
}


// ArrowLine の中心線を円弧補間でサンプリングする。
// Cesium の GroundPolygon は細い湾曲矢印ポリゴンの内部を欠落させやすいため、
// 胴体は通常 polyline、矢頭は billboard で確実に描くフォールバックに使う
function arrowCenterlinesLocal(lines, repeated, curved) {
  const circleOf = (a, b, c) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], bcx = c[0] - b[0], bcy = c[1] - b[1];
    if (Math.abs(abx * bcy - aby * bcx) < 1e-9) return null;
    const ab2x = (a[0] + b[0]) / 2, ab2y = (a[1] + b[1]) / 2;
    const bc2x = (b[0] + c[0]) / 2, bc2y = (b[1] + c[1]) / 2;
    let cx, cy;
    if (Math.abs(aby) < 1e-12) { cx = ab2x; cy = bc2y - (cx - bc2x) * bcx / bcy; }
    else if (Math.abs(bcy) < 1e-12) { cx = bc2x; cy = ab2y - (cx - ab2x) * abx / aby; }
    else {
      cx = (bc2y - ab2y + bcx * bc2x / bcy - abx * ab2x / aby) / (bcx / bcy - abx / aby);
      cy = bc2y - (cx - bc2x) * bcx / bcy;
    }
    return { cx, cy, r: Math.hypot(a[0] - cx, a[1] - cy) };
  };
  const clampA = a => a > 2 * Math.PI ? a - 2 * Math.PI : (a < 0 ? a + 2 * Math.PI : a);
  const one = (po, pm, pd) => {
    if (!pm) return [po, pd];
    const c = circleOf(po, pm, pd);
    if (!c) return [po, pd];
    // arrowLinePolygonRings と同じ角度規約(y 下向き canvas 相当)
    const angleOf = p => clampA(Math.atan2(c.cy - p[1], p[0] - c.cx));
    const ao = angleOf(po), am = angleOf(pm), ad = angleOf(pd);
    const dir = clampA(am - ao) < clampA(am - ad) ? 1 : -1;
    let dd = ad - ao;
    if (dir * dd < 0) dd += dir * 2 * Math.PI;
    const out = [];
    for (let i = 0; i <= 32; i++) {
      const a = ao + dd * i / 32;
      out.push([c.cx + c.r * Math.cos(a), c.cy - c.r * Math.sin(a)]);
    }
    return out;
  };
  const out = [];
  for (const c of lines || []) {
    if (!c || c.length < 2) continue;
    if (curved && repeated) {
      for (let i = 0; i < c.length - 1; i += 2) {
        if (c.length - i >= 3) out.push(one(c[i], c[i + 1], c[i + 2]));
        else out.push([c[i], c[i + 1]]);
      }
    } else if (curved && c.length >= 3) out.push(one(c[0], c[Math.floor(c.length / 2)], c[c.length - 1]));
    else out.push([c[0], c[c.length - 1]]);
  }
  return out.filter(c => c.length >= 2);
}

function arrowHeadCanvas(widthPx, lenPx, color) {
  const w = Math.max(Math.ceil(widthPx || 8), 4);
  const h = Math.max(Math.ceil(lenPx || 10), 5);
  const cv = document.createElement("canvas");
  cv.width = w + 2; cv.height = h + 2;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = rgbaToCss(color || [0, 0, 0, 1]);
  ctx.beginPath();
  ctx.moveTo(cv.width / 2, 0);
  ctx.lineTo(cv.width - 1, cv.height - 1);
  ctx.lineTo(1, cv.height - 1);
  ctx.closePath();
  ctx.fill();
  return cv;
}

function renderLineDecor(entity, decor, t, { addAux, clamp, opacity, partIdx = 0 }) {
  if (decor.kind === "interpolated") {
    renderInterpolatedLine(entity, decor, t, { addAux, clamp, opacity });
    return;
  }
  if (decor.kind === "filledline") {
    // FilledLine: 本体の細線を隠し、CorridorGraphics(線幅 m の帯)を
    // fill サブシンボルで塗る。パターン塗りはタイル、単色は ColorMaterial
    entity.polyline.show = new Cesium.ConstantProperty(false);
    const pos = entity.polyline?.positions?.getValue?.(t);
    if (!pos || pos.length < 2) return;
    const { solidBase, tile } = fillPartsToTile(scaleFillPartsAlpha(
      decor.fillParts?.length ? decor.fillParts : [{ solid: [0.5, 0.5, 0.5, 1] }], opacity));
    // FilledLine の width も QGIS では画面 px 固定。3D の Corridor は
    // 地面メートル指定なので、現在地の実 m/px で換算する(固定 2.8m/px
    // だと広域表示で細線化する)
    const midPos = pos[Math.floor(pos.length / 2)];
    const mpp0 = metersPerPixelAt(midPos) || LABEL_M_PER_PX;
    const widthM = Math.max((decor.widthPx || 2) * mpp0, 0.5);
    const material = tile
      ? new Cesium.ImageMaterialProperty({ image: tile, transparent: true })
      : new Cesium.ColorMaterialProperty(toCesiumColor(solidBase || [0.5, 0.5, 0.5, 1]));
    const corrEnt = addAux({
      corridor: {
        positions: pos,
        width: new Cesium.ConstantProperty(widthM),
        cornerType: { bevel: Cesium.CornerType.BEVEL, miter: Cesium.CornerType.MITERED, round: Cesium.CornerType.ROUNDED }[decor.join] ?? Cesium.CornerType.ROUNDED,
        material,
        // height/extrudedHeight を未指定にすると Cesium が GroundPrimitive
        // 経路で地形へクランプする。height=0 を明示すると楕円体面の平面
        // ジオメトリになり、地形の下へ潜って塗りだけ消える
      },
    });
    if (corrEnt) corrEnt._qmlCorridorWidthPx = decor.widthPx || 2;
    // 塗りサブシンボルの outline_style は帯の両側縁ラインで近似
    if (decor.outline) {
      const half = widthM / 2;
      const carts = pos.map(p => Cesium.Cartographic.fromCartesian(p));
      const lon0 = carts[0].longitude, lat0 = carts[0].latitude, h0 = carts[0].height;
      const xy = carts.map(c => [
        (c.longitude - lon0) * 6378137 * Math.cos(lat0),
        (c.latitude - lat0) * 6378137,
      ]);
      const ring = bufferPolylinePlanar(xy, half, { join: decor.join || "bevel", cap: decor.cap || "butt" });
      if (ring?.length >= 3) {
        const edge = [...ring, ring[0]].map(pt => Cesium.Cartesian3.fromRadians(
          lon0 + pt[0] / (6378137 * Math.cos(lat0)),
          lat0 + pt[1] / 6378137,
          h0,
        ));
        addAux({
          polyline: {
            positions: edge,
            width: new Cesium.ConstantProperty(Math.max(decor.outline.widthPx || 1, 0.5)),
            material: dashMaterialProperty(mulAlpha(decor.outline.color, opacity), decor.outline.dash),
            clampToGround: new Cesium.ConstantProperty(clamp),
            arcType: new Cesium.ConstantProperty(Cesium.ArcType.GEODESIC),
          },
        });
      }
    }
    return;
  }
  if (decor.kind === "linref") {
    // LinearReferencing(里程標): QGIS は基線を描かないため本体を隠し、
    // interval 間隔の標点へ距離ラベル(+任意マーカー)を置く
    entity.polyline.show = new Cesium.ConstantProperty(false);
    const pos = entity.polyline?.positions?.getValue?.(t);
    if (!pos || pos.length < 2) return;
    const tf = decor.text || {};
    const offPx = decor.labelOffsetPx || [0, 0];
    const mkCv = decor.showMarker && decor.markers?.length ? markerLayersToCanvas(decor.markers) : null;
    for (const s of linRefSamples3D(pos, decor.interval, decor)) {
      if (s.dist <= 1e-9) continue; // 先頭(0)は QGIS 同様ラベル無し
      let p = s.position;
      const mppHere = metersPerPixelAt(p) || LABEL_M_PER_PX;
      // label_offset: rotate 時は線方向系(北=0 時計回りの方位)、
      // 非回転時は画面系(x=東, y=南)。マーカー併用時は QGIS 同様に
      // 文字列をマーカー右へ逃がすため、マーカー半径+少しの余白を加える
      const mkPadPx = mkCv ? ((decor.markers?.[0]?.sizePx || 7) / 2 + 2) : 0;
      const oxM = ((offPx[0] || 0) + (!decor.rotate ? mkPadPx : 0)) * mppHere;
      const oyM = (offPx[1] || 0) * mppHere;
      if (oxM || oyM) {
        p = decor.rotate
          ? offsetPos(offsetPos(p, s.angle, oxM), s.angle + Math.PI / 2, oyM)
          : offsetPos(offsetPos(p, Math.PI / 2, oxM), Math.PI, oyM);
      }
      if (mkCv) addAux({
        position: p,
        billboard: { image: mkCv,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
          rotation: decor.rotate ? -(s.angle - Math.PI / 2) : 0 },
      });
      const text = linRefFormatText(s.dist + (decor.startMeasure || 0), decor.num);
      if (decor.rotate) {
        // LabelGraphics には rotation が無いため canvas ラスタ化して billboard へ
        const r = qmlLabelCanvas({ text, fontCss: tf.fontCss || "12px sans-serif",
          sizePx: tf.sizePx || 12, fill: tf.fill || [0, 0, 0, 1], halo: tf.halo || null });
        if (r) addAux({
          position: p,
          billboard: { image: r.canvas,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
            rotation: -(s.angle - Math.PI / 2) },
        });
      } else {
        addAux({
          position: p,
          label: { text,
            font: tf.fontCss || "12px sans-serif",
            fillColor: toCesiumColor(mulAlpha(tf.fill || [0, 0, 0, 1], opacity)),
            outlineColor: tf.halo ? toCesiumColor(mulAlpha(tf.halo.color, opacity)) : Cesium.Color.TRANSPARENT,
            outlineWidth: tf.halo ? Math.max(tf.halo.widthPx || 1, 1) : 0,
            style: tf.halo ? Cesium.LabelStyle.FILL_AND_OUTLINE : Cesium.LabelStyle.FILL,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
            disableDepthTestDistance: Number.POSITIVE_INFINITY },
        });
      }
    }
    return;
  }
  const pos = entity.polyline?.positions?.getValue?.(t);
  if (!pos || pos.length < 2) return;
  if (decor.kind === "markerline" && decor.markers?.length) {
    // QGIS C++ の MarkerLine はマーカーのみ描き基線は引かない
    entity.polyline.show = new Cesium.ConstantProperty(false);
    const cv = markerLayersToCanvas(decor.markers);
    const pts = markerlineDecorSamples3D(pos, decor, partIdx);
    for (const s of pts) {
      const bb = { position: s.position, billboard: { image: cv, verticalOrigin: Cesium.VerticalOrigin.CENTER, horizontalOrigin: Cesium.HorizontalOrigin.CENTER } };
      if (decor.rotateMarker !== false && s.angle !== undefined) bb.billboard.rotation = -(s.angle - Math.PI / 2);
      addAux(bb);
    }
    // QGIS 4.2+: ExtraItems はレイヤCRS(4326)の絶対座標と明示角で追加描画
    if (decor.extraItems?.length) {
      const h0 = Cesium.Cartographic.fromCartesian(pos[0]).height || 0;
      for (const it of decor.extraItems) {
        addAux({
          position: Cesium.Cartesian3.fromDegrees(it.x, it.y, h0),
          billboard: { image: cv,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
            rotation: -(it.angle * Math.PI / 180) },
        });
      }
    }
  } else if (decor.kind === "hashline" && decor.tick) {
    entity.polyline.show = new Cesium.ConstantProperty(false);
    const tick = decor.tick;
    const half = (metersPerPixelAt(pos[Math.floor(pos.length / 2)]) || LABEL_M_PER_PX) * (tick.lengthPx || 4) / 2;
    const tickAng = (tick.angleDeg ?? 90) * Math.PI / 180;
    // placement/blank_segments/trim(QGIS 4.2+)を含む共通サンプラーを使う
    for (const s of markerlineDecorSamples3D(pos, decor, partIdx)) {
      const a = s.angle + tickAng - Math.PI / 2;
      // 刻みごとに独立した polyline を作る(繋げるとジグザグになる)。
      // GroundPolyline は arcType GEODESIC のみ対応するため指定しない
      addAux({
        polyline: {
          positions: [offsetPos(s.position, a, -half), offsetPos(s.position, a, half)],
          width: new Cesium.ConstantProperty(lineDevPx(Math.max(tick.widthPx || 1, 0.5))),
          material: new Cesium.ColorMaterialProperty(toCesiumColor(mulAlpha(tick.color, opacity))),
          clampToGround: new Cesium.ConstantProperty(clamp),
        },
      });
    }
    // QGIS 4.2+: ExtraItems。角度はレイヤCRS/画面の x 軸基準 degree、
    // hash_angle を加算してから北基準方位へ変換する(±両側なので向き反転は無差別)
    if (decor.extraItems?.length) {
      const h0 = Cesium.Cartographic.fromCartesian(pos[0]).height || 0;
      for (const it of decor.extraItems) {
        const p = Cesium.Cartesian3.fromDegrees(it.x, it.y, h0);
        const a = Math.PI / 2 - ((it.angle + (tick.angleDeg ?? 90)) * Math.PI / 180);
        addAux({
          polyline: {
            positions: [offsetPos(p, a, -half), offsetPos(p, a, half)],
            width: new Cesium.ConstantProperty(Math.max(tick.widthPx || 1, 0.5)),
            material: new Cesium.ColorMaterialProperty(toCesiumColor(mulAlpha(tick.color, opacity))),
            clampToGround: new Cesium.ConstantProperty(clamp),
          },
        });
      }
    }
  } else if (decor.kind === "arrowline") {
    entity.polyline.show = new Cesium.ConstantProperty(false);
    // C++ QgsArrowSymbolLayer 準拠の全ポリゴン(本体+矢頭)。
    // qml-2d.js の移植関数を始点基準の局所メートル座標で呼び、
    // offsetPos と同じ簡易換算(111320*cos緯度 / 110540)で緯度経度へ戻す
    const carts = pos.map(p => Cesium.Cartographic.fromCartesian(p));
    const c0 = carts[0];
    // Cartographic の経緯度はラジアン。m/deg(111320/110540)を使うと
    // 線長が約57倍過小になり、矢印幅だけが相対的に巨大化するため m/rad で換算する
    const kx = 6378137 * Math.cos(c0.latitude), ky = 6378137;
    const pts = carts.map(cg => [
      (cg.longitude - c0.longitude) * kx,
      (cg.latitude - c0.latitude) * ky,
      cg.height,
    ]);
    const mpp = metersPerPixelAt(pos[Math.floor(pos.length / 2)]) || LABEL_M_PER_PX;
    const rings = arrowLinePolygonRings([pts], decor, v => lineDevPx(v) * mpp);
    for (const ring of rings) {
      const ps = ring.map(([mx, my, h]) =>
        Cesium.Cartesian3.fromRadians(c0.longitude + mx / kx, c0.latitude + my / ky, h || 0));
      addAux({
        polygon: {
          hierarchy: new Cesium.PolygonHierarchy(ps),
          material: new Cesium.ColorMaterialProperty(toCesiumColor(mulAlpha(decor.color || [0, 0, 0, 1], opacity))),
          // GroundPrimitive(classificationType)は細い湾曲ポリゴンの内部が
          // 欠けて輪郭だけになることがある。ArrowLine は平面近似で十分なため、
          // perPositionHeight の通常ポリゴンとして描く
          perPositionHeight: true,
        },
      });
    }
    // Cesium は細い湾曲ポリゴンを塗り残すことがあるため、胴体は中心線
    // polyline、矢頭は billboard でも重ねて確実に可視化する。ポリゴンが
    // 描けた環境でも同色で重なるだけなので視覚差は小さい
    const centerlines = arrowCenterlinesLocal([pts], decor.repeated, decor.curved);
    const endW = Math.max(decor.tailWidthPx || decor.widthPx || 2, 1);
    const startW = Math.max(decor.startWidthPx || endW, 1);
    for (const linePts0 of centerlines) {
      // 矢頭部(head_length)はポリゴン/billboard が担当するため、
      // 胴体中心線は先端手前で止める。QGIS は arrow_start_width→arrow_width
      // へ連続テーパするので、ここでも短い区間へ分割して幅を遷移させる
      const headLenM = Math.max(decor.headLenPx || 10, 1) * mpp;
      let total = 0;
      for (let i = 1; i < linePts0.length; i++) total += Math.hypot(linePts0[i][0] - linePts0[i - 1][0], linePts0[i][1] - linePts0[i - 1][1]);
      const keepLen = Math.max(total - headLenM, total * 0.2);
      const linePts = [linePts0[0]];
      let acc = 0;
      for (let i = 1; i < linePts0.length; i++) {
        const a0 = linePts0[i - 1], b0 = linePts0[i];
        const dl = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
        if (acc + dl >= keepLen && dl > 1e-9) {
          const f = (keepLen - acc) / dl;
          linePts.push([a0[0] + (b0[0] - a0[0]) * f, a0[1] + (b0[1] - a0[1]) * f]);
          break;
        }
        linePts.push(b0); acc += dl;
      }
      const segN = 8;
      for (let si = 0; si < segN; si++) {
        const i0 = Math.floor(si * (linePts.length - 1) / segN);
        const i1 = Math.max(Math.floor((si + 1) * (linePts.length - 1) / segN) + 1, i0 + 1);
        const sub = linePts.slice(i0, Math.min(i1 + 1, linePts.length));
        if (sub.length < 2) continue;
        const cps = sub.map(([mx, my]) =>
          Cesium.Cartesian3.fromRadians(c0.longitude + mx / kx, c0.latitude + my / ky, 0));
        const wf = (si + 0.5) / segN;
        addAux({
          polyline: {
            positions: cps,
            width: new Cesium.ConstantProperty(startW + (endW - startW) * wf),
            material: new Cesium.ColorMaterialProperty(toCesiumColor(mulAlpha(decor.color || [0, 0, 0, 1], opacity))),
            clampToGround: new Cesium.ConstantProperty(clamp),
            arcType: new Cesium.ConstantProperty(Cesium.ArcType.GEODESIC),
          },
        });
      }
      if (decor.headType !== 1) {
        const a = linePts0[linePts0.length - 2], bpt = linePts0[linePts0.length - 1];
        // 北基準方位。canvas の矢頭は上向きを 0 として描いてある
        const az = Math.atan2(bpt[0] - a[0], bpt[1] - a[1]);
        // qml-2d.js の HT は中心線から左右へのオフセット(半幅)なので、
        // billboard 画像幅は head_thickness の2倍にする
        decor._arrowHeadCanvas ||= arrowHeadCanvas(
          (decor.headWidthPx || 8) * 2, decor.headLenPx || 10, mulAlpha(decor.color || [0,0,0,1], opacity));
        // 画像中央を矢頭中心へ置くと先端が線端より半分だけはみ出す。
        // 接線方向へ head_length/2 だけ戻し、三角の先端を線端に合わせる
        const dl = Math.max(Math.hypot(bpt[0] - a[0], bpt[1] - a[1]), 1e-9);
        const ux = (bpt[0] - a[0]) / dl, uy = (bpt[1] - a[1]) / dl;
        const cmx = bpt[0] - ux * headLenM / 2, cmy = bpt[1] - uy * headLenM / 2;
        addAux({
          position: Cesium.Cartesian3.fromRadians(c0.longitude + cmx / kx, c0.latitude + cmy / ky, bpt[2] || 0),
          billboard: {
            image: decor._arrowHeadCanvas,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
            rotation: -az,
          },
        });
      }
    }
  }
}

// ポリライン entity の画面投影長(px)。minFeatureSize 判定用
function lineScreenLen(scene, entity, t) {
  try {
    const pos = entity.polyline?.positions?.getValue?.(t);
    if (!pos?.length) return 0;
    const step = Math.max(1, Math.floor(pos.length / 60));
    let len = 0, px0 = null;
    for (let i = 0; i < pos.length; i += step) {
      const win = toWindow(scene, pos[i]);
      if (!win || !Number.isFinite(win.x)) { px0 = null; continue; }
      if (px0) len += Math.hypot(win.x - px0.x, win.y - px0.y);
      px0 = win;
    }
    return len;
  } catch (e) { return 0; }
}

// ポリゴン entity の外周リングを画面座標へ投影する(障害物の実形状判定用)。
// 頂点は投影コスト抑制のため間引き、穴リングは近似で無視する
function polyScreenRing(scene, entity, t) {
  try {
    const h = entity.polygon?.hierarchy?.getValue?.(t);
    const parts = Array.isArray(h) ? h : (h ? [h] : []);
    const pos = parts[0]?.positions || parts[0];
    if (!pos?.length) return null;
    const step = Math.max(1, Math.floor(pos.length / 400));
    const ring = [];
    for (let i = 0; i < pos.length; i += step) {
      const w = toWindow(scene, pos[i]);
      if (w && Number.isFinite(w.x)) ring.push({ x: w.x, y: w.y });
    }
    return ring.length >= 3 ? ring : null;
  } catch (e) { return null; }
}

// 1データソース分の declutter を実行する。複数 ds 間の衝突も見るため
// 共有の placed 配列を受け取る
// obstacle 地物の画面投影ジオメトリを placed(障害物)へ事前登録する。
// ポリゴンは投影リング(obstacleType で内部/境界のみ/全体を切替)、
// 線は投影折れ線+線幅、点はマーカーサイズの箱で登録する。
// いずれも bbox を併記してプリチェックに使う
export function registerLabelObstacles(scene, ds, placed = []) {
  const list = ds._qmlObstacles || [];
  if (!list.length) return;
  const t = Cesium.JulianDate.now();
  for (const ob of list) {
    const e = ob.entity;
    try {
      if (e.polygon) {
        const ring = polyScreenRing(scene, e, t);
        if (ring) {
          placed.push({ ...ptsBox(ring), entity: e, poly: ring, kind: ob.kind, half: ob.lineHalfPx });
        }
      } else if (e.polyline) {
        const pos = e.polyline.positions?.getValue?.(t);
        const pts = [];
        if (pos?.length) {
          for (const p of pos) {
            const w = toWindow(scene, p);
            if (w && Number.isFinite(w.x)) pts.push({ x: w.x, y: w.y });
          }
        }
        if (pts.length >= 2) {
          const half = Math.max(ob.sizePx || 6, 4) / 2;
          const bb = ptsBox(pts);
          placed.push({ x1: bb.x1 - half, y1: bb.y1 - half, x2: bb.x2 + half, y2: bb.y2 + half, entity: e, seg: pts, half });
        }
      } else {
        const pos = e.position?.getValue?.(t) || entityCentroid(e, t);
        const w = pos ? toWindow(scene, pos) : null;
        if (w && Number.isFinite(w.x)) {
          const half = Math.max(ob.sizePx || 10, 4) / 2;
          placed.push({ x1: w.x - half, y1: w.y - half, x2: w.x + half, y2: w.y + half, entity: e });
        }
      }
    } catch (_) {}
  }
}

export function declutterDataSourceLabels(scene, ds, placed = []) {
  const list = (ds._qmlLabels || []).filter(c => c.spec?.text);
  if (!list.length) return false;
  const t = Cesium.JulianDate.now();
  // requestRenderMode 下で描画を要求すべき「表示状態の変化」があったかを返す
  let changed = false;
  const dbg = window.__kascQmlDbg ? { shown: 0, hidden: 0, winNull: 0, reasons: [], placed0: placed.length, detail: [] } : null;
  if (dbg) (window.__kascQmlDbg.declutters ||= []).push(dbg);
  const setShow = (gfx, v) => {
    if (dbg) { if (v) dbg.shown++; else dbg.hidden++; }
    if (gfx.show?.getValue?.() === v) return;
    gfx.show = new Cesium.ConstantProperty(v);
    changed = true;
  };
  const sorted = [...list].sort((a, b) =>
    (b.spec.zIndex - a.spec.zIndex) || (b.spec.priority - a.spec.priority));
  for (const c of sorted) {
    const e = c.entity;
    // bufferNoFill 等は billboard ラベル(LabelGraphics では中空を表せない)。
    // _kascLabelGfx は再適用時に最新ラベル gfx を指す正本(古い残骸を拾わない)
    const gfx = e?._kascLabelGfx || e?.label || e?.billboard;
    if (!gfx) continue;
    const pos = e.position?.getValue?.(t);
    const win = pos ? toWindow(scene, pos) : null;
    // 投影不能(カメラ背後 or 古い描画行列)は「隠す」判定にしない。
    // requestRenderMode で描画が走る前の declutter が古い行列で全ラベルを
    // 一斉に非表示→次の描画で復活、というちらつきを防ぐ
    if (!win || !Number.isFinite(win.x)) { if (dbg) { dbg.winNull++; dbg.reasons.push(String(e.id).slice(0,8)+":winNull"); } continue; }
    const size = c.spec.sizePx || 12;
    const lines = String(c.spec.text).split("\n");
    // 全角は 1em・半角は 0.55em で幅を見積もる(日本語ラベル対応)
    const textW = (s) => [...s].reduce((a, ch) => a + (ch.charCodeAt(0) > 0xff ? 1.0 : 0.55), 0);
    const w = Math.max(...lines.map(l => textW(l))) * size + (c.spec.halo ? c.spec.halo.widthPx * 2 : 0) + 4;
    const h = lines.length * size * (c.spec.lineHeightFactor || 1) + 2;
    const pl = c.spec.placement || {};
    // fitInsidePolygon(地物内に全て収まるラベルのみ): 現在の画面縮尺で
    // ポリゴン投影BBoxにラベル矩形が収まらなければ隠す。overlap 許容とは独立の判定
    if (pl.fitInsidePolygon && e.polygon) {
      const pb = polyScreenBox(scene, e, t);
      const fits = pb && w <= (pb.x2 - pb.x1) && h <= (pb.y2 - pb.y1);
      if (!fits) {
        if (dbg) dbg.reasons.push(String(e.id).slice(0,8)+":noFit");
        setShow(gfx, false);
        continue;
      }
    }
    // minFeatureSize: 画面投影した地物サイズが閾値未満なら隠す(ズーム連動)
    if (c.spec.minFeatureSizePx && (e.polygon || e.polyline)) {
      const need = c.spec.minFeatureSizePx;
      let tooSmall = false;
      if (e.polygon) {
        const pb = polyScreenBox(scene, e, t);
        tooSmall = pb && Math.max(pb.x2 - pb.x1, pb.y2 - pb.y1) < need;
      } else {
        tooSmall = lineScreenLen(scene, e, t) < need;
      }
      if (tooSmall) { if (dbg) dbg.reasons.push(String(e.id).slice(0,8)+":tooSmall"); setShow(gfx, false); continue; }
    }
    if (c.spec.allowOverlap || c.spec.displayAll) { setShow(gfx, true); continue; }
    const quads = pl.predefinedOrder?.length ? orderToQuads(pl.predefinedOrder, pl.quad) : [pl.quad || { h: 0, v: 0 }];
    let done = false;
    for (const q of quads) {
      const dx = (pl.offsetXPx || 0) + (q.h || 0) * (pl.distPx || 0);
      const dy = -((pl.offsetYPx || 0) + (q.v || 0) * (pl.distPx || 0));
      const x1 = win.x + dx - (q.h < 0 ? w : q.h === 0 ? w / 2 : 0);
      const y1 = win.y + dy - (q.v > 0 ? h : q.v === 0 ? h / 2 : 0);
      const box = { x1, y1, x2: x1 + w, y2: y1 + h };
      // ラベル自身の地物が登録した障害物(b.entity === e)は衝突対象から除く。
      // 除かないと fitInPolygonOnly/centroidInside 系ラベルは常に自ポリゴンと
      // 衝突して全滅する(QGIS PAL と同じく自己障害物は適用しない)
      const hitBy = placed.find(b => b.entity !== e && obstacleHit(b, box));
      if (dbg) dbg.detail.push({ id: String(e.id).slice(0, 8), q: [q.h, q.v], box: [x1 | 0, y1 | 0, (x1 + w) | 0, (y1 + h) | 0], hit: hitBy ? (hitBy.entity ? String(hitBy.entity.id).slice(0, 8) : hitBy.poly ? "poly" : "box") : null });
      if (!hitBy) {
        placed.push(box);
        // 合成ラベル(マーカー+中空ラベル)は基準オフセット分を加える
        const bOff = gfx._kascBaseOffset;
        const offX = dx + (bOff?.x || 0), offY = dy + (bOff?.y || 0);
        // 値が変わらない限り pixelOffset を再代入しない。
        // 無条件に新規 ConstantProperty を割り当てると entity 変更通知で
        // ビジュアライザが再計算され、requestRender → postRender → 再 declutter
        // の無限ループ(ラベルの絶え間ない書き直し)になる
        const curOff = gfx.pixelOffset?.getValue?.();
        if (!curOff || curOff.x !== offX || curOff.y !== offY) {
          gfx.pixelOffset = new Cesium.ConstantProperty(new Cesium.Cartesian2(offX, offY));
          changed = true;
        }
        setShow(gfx, true);
        done = true;
        break;
      }
    }
    if (!done) { if (dbg) dbg.reasons.push(String(e.id).slice(0,8)+":collision"); setShow(gfx, false); }
  }
  return changed;
}

// データソース群に対して declutter を実行する(全 ds 横断で衝突判定)
export function declutterAllLabels(scene, sources) {
  const placed = [];
  // 先に全データソースの obstacleType 地物 bbox を障害物として登録する
  // (後続のラベル配置がこれを避ける。ラベル矩形の障害物は配置時に逐次登録)
  for (const ds of sources || []) {
    try { registerLabelObstacles(scene, ds, placed); } catch (e) { /* ignore */ }
  }
  let changed = false;
  for (const ds of sources || []) {
    try { changed = declutterDataSourceLabels(scene, ds, placed) || changed; } catch (e) { if (window.__kascQmlDbg) (window.__kascQmlDbg.errors ||= []).push(String(e?.stack || e)); /* 1件失敗でも継続 */ }
  }
  // requestRenderMode: show/pixelOffset を変えても描画要求しないと表示へ反映されない
  if (changed) scene.requestRender?.();
}

let _declutterInstalled = false;
let _declutterTimer = null;
let _declutterLastRun = 0;
let _declutterScene = null;
let _declutterGetSources = null;
let _declutterCamKey = null;
// カメラ位置・方向・画布サイズの簡易ハッシュ。postRender フックで
// 「前回 declutter 時から視点が動いたか」を判定するために使う
const _cameraKey = scene => {
  try {
    const c = scene.camera;
    const p = c.positionWC, d = c.directionWC;
    const cv = scene.canvas;
    return [p.x, p.y, p.z, d.x, d.y, d.z, cv?.clientWidth || 0, cv?.clientHeight || 0]
      .map(v => Number.isFinite(v) ? v.toFixed(3) : 0).join(",");
  } catch (_) { return ""; }
};
const _scheduleDeclutter = () => {
  if (_declutterTimer) return;
  _declutterTimer = setTimeout(() => {
    _declutterTimer = null;
    _declutterLastRun = Date.now();
    _declutterCamKey = _cameraKey(_declutterScene);
    declutterAllLabels(_declutterScene, _declutterGetSources?.() || []);
  }, 150);
};
// スタイル再適用(レイヤ透過度・凡例切替・縮尺ルール変化等)の直後に
// declutter の再評価を要求する。未インストール時は何もしない
// (初回適用は呼び出し側の遅延実行でカバーされる)
export function requestLabelDeclutter() {
  if (!_declutterInstalled) return;
  _scheduleDeclutter();
}
// viewer.scene へカメラ停止時・描画後の自動 declutter を一度だけ仕掛ける
export function installLabelDeclutter(scene, getSources) {
  if (_declutterInstalled || !scene) return;
  _declutterInstalled = true;
  _declutterScene = scene;
  _declutterGetSources = getSources;
  try { scene.camera.moveEnd.addEventListener(_scheduleDeclutter); } catch (e) {}
  try { scene.camera.changed.addEventListener(() => {
    if (scene.camera.changed.percentageChanged > 0.5) _scheduleDeclutter();
  }); } catch (e) {}
  // moveEnd が来ない経路や初回描画の取りこぼしに備え、postRender でも再判定する。
  // ただし前回 declutter 時からカメラ(位置/方向)や画布サイズが変わった場合だけ
  // 走らせる。無条件に時間間隔で再実行すると、描画 → postRender → declutter →
  // requestRender の循環で、カメラ静止中も全ラベルの衝突判定と再描画が
  // 約1秒ごとに永遠に繰り返される(ラベルの絶え間ない書き直しの原因になる)
  try { scene.postRender.addEventListener(() => {
    if (Date.now() - _declutterLastRun <= 800) return;
    if (_cameraKey(scene) === _declutterCamKey) return;
    _scheduleDeclutter();
  }); } catch (e) {}
  // 初回は描画が安定してから
  setTimeout(_scheduleDeclutter, 800);
}

// ---------------------------------------------------------------------------
// MapUnit/MetersInMapUnits の距離連動スケーリング
// entity._qmlMapUnits = { billboard?: {meters,refPx}, label?: {meters,refPx} }
// を持つ地物の scale を、地物までのカメラ距離から得た 1px あたりメートルで
// 逐次更新する(scaleByDistance は線形補間で 1/d 近似が合わないため自前で計算)
// ---------------------------------------------------------------------------
let _muInstalled = false;
let _muTimer = null;
let _muLast = 0;
let _muScene = null;
// 現在のカメラ/画布から、指定地点での 1px あたりメートルを推定する。
// MarkerLine/HashLine の QGIS 画面単位配置をズーム追随させるために使う。
function metersPerPixelAt(pos) {
  try {
    const scene = _muScene;
    const canvas = scene?.canvas;
    const frustum = scene?.camera?.frustum;
    const camPos = scene?.camera?.positionWC || scene?.camera?.position;
    if (!(canvas && camPos && pos && frustum && frustum.fovy !== undefined)) return 0;
    const h = canvas.clientHeight || canvas.height || 1;
    const tan = Math.tan(frustum.fovy / 2);
    if (!(tan > 0)) return 0;
    const d = Math.max(Cesium.Cartesian3.distance(camPos, pos), 1);
    return (2 * d * tan) / h;
  } catch (_) { return 0; }
}
export function installMapUnitScaler(scene, getSources) {
  if (scene) _muScene = scene;
  if (_muInstalled || !scene) return;
  _muInstalled = true;
  const update = () => {
    try {
      const canvas = scene.canvas;
      const frustum = scene.camera?.frustum;
      const camPos = scene.camera?.positionWC || scene.camera?.position;
      if (!(canvas && camPos && frustum && frustum.fovy !== undefined)) return;
      const h = canvas.clientHeight || canvas.height || 1;
      const tan = Math.tan(frustum.fovy / 2);
      if (!(tan > 0)) return;
      const t = Cesium.JulianDate.now();
      for (const ds of getSources?.() || []) {
        for (const e of ds.entities?.values || []) {
          // 画面 px 固定のポリゴンパターン: カメラ移動後の実 m/px で
          // ImageMaterialProperty.repeat を再計算する(初期ロード時の
          // 広域カメラで焼き込んだままにしない)
          if (e._qmlCorridorEdge && e.polyline) {
            try {
              const ce = e._qmlCorridorEdge;
              const ps = ce.positions || [];
              const mp = ps.length ? (metersPerPixelAt(ps[Math.floor(ps.length / 2)]) || LABEL_M_PER_PX) : LABEL_M_PER_PX;
              const half = Math.max(ce.widthPx * mp, 0.5) / 2;
              const edge = ps.map((p, i) => {
                const b = ps[Math.min(i + 1, ps.length - 1)];
                const ca = Cesium.Cartographic.fromCartesian(p), cb = Cesium.Cartographic.fromCartesian(b);
                const az = Math.atan2(cb.longitude - ca.longitude, cb.latitude - ca.latitude);
                return offsetPos(p, az + Math.PI / 2, half * ce.side);
              });
              e.polyline.positions = new Cesium.ConstantProperty(edge);
              scene.requestRender?.();
            } catch (_) { /* corridor 縁更新失敗は次回へ */ }
          }
          if (e._qmlCorridorWidthPx && e.corridor?.positions) {
            try {
              const ps = e.corridor.positions.getValue?.(t) || [];
              const mp = ps.length ? (metersPerPixelAt(ps[Math.floor(ps.length / 2)]) || LABEL_M_PER_PX) : LABEL_M_PER_PX;
              const nw = Math.max(e._qmlCorridorWidthPx * mp, 0.5);
              const curw = e.corridor.width?.getValue?.() ?? e.corridor.width;
              if (!Number.isFinite(curw) || Math.abs(curw - nw) / Math.max(nw, 1) > 0.02) {
                e.corridor.width = new Cesium.ConstantProperty(nw);
                scene.requestRender?.();
              }
            } catch (_) { /* corridor 幅更新失敗は次回へ */ }
          }
          if (e._qmlFillTileMeters && e.polygon?.material) {
            try {
              const rep = computeFillRepeat(e, t, e._qmlFillTileMeters);
              const cur = e.polygon.material.repeat?.getValue?.() || e.polygon.material.repeat;
              if (!cur || Math.abs(cur.x - rep.x) / Math.max(rep.x, 1) > 0.02 ||
                          Math.abs(cur.y - rep.y) / Math.max(rep.y, 1) > 0.02) {
                e.polygon.material.repeat = new Cesium.ConstantProperty(rep);
                scene.requestRender?.();
              }
            } catch (_) { /* repeat 更新失敗は次回へ */ }
          }
          // ShapeburstFill(use_whole_shape=0 や blur あり)は max_distance/
          // blur_radius が画面 px 指定なので、地物中心の実 m/px が 5% 以上
          // 動いたら距離場を再生成して ImageMaterial の画像を差し替える
          if (e._qmlShapeburstPolys && e.polygon?.material instanceof Cesium.ImageMaterialProperty) {
            try {
              const gp = e._qmlShapeburstGp;
              const needMpp = !gp?.useWholeShape || (Number(gp?.blurRadiusPx) > 0);
              const mp0 = needMpp && e._qmlShapeburstPos ? metersPerPixelAt(e._qmlShapeburstPos) : 0;
              const mp = mp0 > 0 ? mp0 / Math.max(Math.cos(e._qmlShapeburstLat || 0), 1e-6) : 0;
              if (mp > 0 && Math.abs(mp - (e._qmlShapeburstMpp || 0)) / Math.max(e._qmlShapeburstMpp || 0, 1e-9) > 0.05) {
                const tile = shapeburstDistanceCanvas(e._qmlShapeburstPolys, gp, { mpp: mp });
                if (tile) {
                  e._qmlShapeburstMpp = mp;
                  e._qmlShapeburstTile = tile;
                  e.polygon.material.image = new Cesium.ConstantProperty(tile);
                  scene.requestRender?.();
                }
              }
            } catch (_) { /* shapeburst 更新失敗は次回へ */ }
          }
          const mu = e._qmlMapUnits;
          if (!mu) continue;
          const pos = e.position?.getValue?.(t);
          if (!pos) continue;
          const d = Math.max(Cesium.Cartesian3.distance(camPos, pos), 1);
          const mpp = (2 * d * tan) / h; // 地物地点の 1px あたりメートル
          if (!(mpp > 0)) continue;
          const setScale = (gfx, m) => {
            if (!gfx || !m) return;
            // size_map_unit_scale(QgsMapUnitScale)が付く場合は QGIS 準拠で
            // mup をクランプする(縮尺縮尺範囲外の拡縮を止める)
            const mup = m.mus ? clampMapUnitsPerPixel(mpp, m.mus) : mpp;
            const scale = Math.min(Math.max((m.meters / mup) / (m.refPx || 1), 0.01), 100);
            const cur = gfx.scale?.getValue?.() ?? 1;
            if (Math.abs(cur - scale) > 0.02) {
              gfx.scale = new Cesium.ConstantProperty(scale);
              scene.requestRender?.();
            }
          };
          setScale(e.billboard, mu.billboard);
          setScale(e.label, mu.label);
        }
      }
    } catch (_) { /* 距離更新失敗は次回へ */ }
  };
  const run = () => {
    if (_muTimer) return;
    _muTimer = setTimeout(() => { _muTimer = null; _muLast = Date.now(); update(); }, 150);
  };
  try { scene.camera.moveEnd.addEventListener(run); } catch (_) {}
  try { scene.camera.changed.addEventListener(run); } catch (_) {}
  try { scene.postRender.addEventListener(() => {
    if (Date.now() - _muLast > 800) run();
  }); } catch (_) {}
  setTimeout(update, 800);
}

function outlinePositions(entity, time) {
  try {
    const h = entity.polygon?.hierarchy?.getValue?.(time);
    return h?.positions || null;
  } catch (e) {
    return null;
  }
}

// パターンタイルの実寸(概算)からポリゴンの bbox に対する repeat を計算する

// ShapeburstFill 用: 地物 bbox の実寸アスペクト比(width/height)。
// ImageMaterial repeat=1 はタイルを bbox へ伸ばすため、距離場生成時に
// この比を渡して長方形の中央稜線を再現する
function polygonEntityAspect(entity, time) {
  try {
    const h = entity.polygon?.hierarchy?.getValue?.(time);
    const positions = h?.positions;
    if (!positions?.length) return 1;
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const p of positions) {
      const c = Cesium.Cartographic.fromCartesian(p);
      const lon = c.longitude * 180 / Math.PI, lat = c.latitude * 180 / Math.PI;
      minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
    }
    const w = (maxLon - minLon) * Math.cos((minLat + maxLat) / 2 * Math.PI / 180);
    const hh = maxLat - minLat;
    return (w > 0 && hh > 0) ? w / hh : 1;
  } catch (_) { return 1; }
}

function computeFillRepeat(entity, time, tileMeters) {
  const def = new Cesium.Cartesian2(1, 1);
  if (!tileMeters || tileMeters <= 0) return def;
  try {
    const h = entity.polygon?.hierarchy?.getValue?.(time);
    const positions = h?.positions;
    if (!positions?.length) return def;
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const p of positions) {
      const c = Cesium.Cartographic.fromCartesian(p);
      // Cartographic は radian。111320m/deg の係数と合わせるため degree へ直す
      // (radian のままだと実寸幅が 1/57.3 に過小評価され、repeat が足りず
      //  パターンタイルがポリゴン全体へ1枚引き伸ばされる)
      const lon = c.longitude * 180 / Math.PI, lat = c.latitude * 180 / Math.PI;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    const midLat = (minLat + maxLat) / 2;
    const mPerDegX = 111320 * Math.cos(midLat * Math.PI / 180);
    const mPerDegY = 110540;
    // fillPartsToTile の tileMeters は基準縮尺(2.8m/px)換算。QGIS の
    // パターン幅は画面 px 固定なので、現在カメラの実 m/px へ引き直す。
    // これをしないと広域表示ほどタイル実寸が過小になり、円・ハッチが
    // 細かい縞状につぶれる
    let cx = 0, cy = 0, cz = 0;
    for (const p of positions) { cx += p.x; cy += p.y; cz += p.z; }
    const center = new Cesium.Cartesian3(cx / positions.length, cy / positions.length, cz / positions.length);
    const mpp = metersPerPixelAt(center) || TRIM_PX_TO_M;
    const effTileMeters = tileMeters * (mpp / TRIM_PX_TO_M);
    const wM = Math.max((maxLon - minLon) * mPerDegX, effTileMeters);
    const hM = Math.max((maxLat - minLat) * mPerDegY, effTileMeters);
    return new Cesium.Cartesian2(Math.max(wM / effTileMeters, 1), Math.max(hM / effTileMeters, 1));
  } catch (e) {
    return def;
  }
}

// GeoJsonPrimitive(バッチ描画経路)にスタイルを適用する。
// Buffer 系は featureId 単位で setMaterial できる。シェイプ・破線・パターンは
// 表現できないため色・サイズ・線幅の対応のみ(フォールバック)
export function applyQmlStyleToPrimitive(primitive, style, hiddenSymbols = null, opacity = 1) {
  if (!style || !primitive) return;
  const hasHidden = !!(hiddenSymbols && hiddenSymbols.size);
  const materialCache = new Map();
  const matFor = (kind, spec) => {
    const key = kind + JSON.stringify(spec) + "@" + opacity;
    let m = materialCache.get(key);
    if (!m) {
      if (kind === "point") {
        const mk = spec.markers?.[0];
        m = new Cesium.BufferPointMaterial({
          color: toCesiumColor(mulAlpha(mk?.fill || [0.2, 0.4, 0.9, 1], opacity)),
          size: Math.max(mk?.sizePx || 6, 2),
          outlineColor: toCesiumColor(mulAlpha(mk?.stroke || [0, 0, 0, 1], opacity)),
          outlineWidth: mk?.stroke ? Math.max(mk.strokeWidthPx || 1, 1) : 0,
        });
      } else if (kind === "line") {
        m = new Cesium.BufferPolylineMaterial({
          color: toCesiumColor(mulAlpha(spec.line?.color || [0, 0, 0, 1], opacity)),
          width: Math.max(spec.line?.widthPx || 1, 1),
        });
      } else {
        const solids = (spec.fillParts || []).filter(pt => pt.solid);
        const base = solids.length ? solids[solids.length - 1].solid : [0.5, 0.5, 0.5, 0.7];
        m = new Cesium.BufferPolygonMaterial({
          color: toCesiumColor(mulAlpha(base, opacity)),
          outlineColor: toCesiumColor(mulAlpha(spec.outline?.color || base, opacity)),
          outlineWidth: spec.outline ? Math.max(spec.outline.widthPx || 1, 1) : 0,
        });
      }
      materialCache.set(key, m);
    }
    return m;
  };

  const applyTo = (collection, ctor, kind, pick) => {
    if (!collection) return;
    const scratch = new ctor();
    for (let i = 0; i < collection.primitiveCount; i++) {
      collection.get(i, scratch);
      const props = primitive.getProperties(scratch.featureId) || {};
      const hiddenByLegend = hasHidden && style.namesFor
        && (() => { const names = style.namesFor(props); return names.length > 0 && names.every(name => hiddenSymbols.has(name)); })();
      const spec = hiddenByLegend ? null : style.evaluate(props);
      if (!spec || !pick(spec)) {
        scratch.setMaterial(transparentMaterial(kind));
        continue;
      }
      scratch.setMaterial(matFor(kind, spec));
    }
  };

  applyTo(primitive.points, Cesium.BufferPoint, "point", s => s.markers?.length);
  // spec.line.decor 系(MarkerLine/HashLine/ArrowLine 等)は QGIS が基線を引かない
  // ため透明マテリアルに畳む(装飾自体は buildLineDecorForGeojson の補助 entity が描く)
  applyTo(primitive.polylines, Cesium.BufferPolyline, "line", s => !!s.line && !s.line.decor);
  applyTo(primitive.polygons, Cesium.BufferPolygon, "fill", s => !!s.fillParts?.length);
}

function transparentMaterial(kind) {
  const t = new Cesium.Color(0, 0, 0, 0);
  if (kind === "point") return new Cesium.BufferPointMaterial({ color: t, size: 1 });
  if (kind === "line") return new Cesium.BufferPolylineMaterial({ color: t, width: 1 });
  return new Cesium.BufferPolygonMaterial({ color: t });
}

// GeoJsonPrimitive 経路用: GeoJSON 地物の LineString から decor
// (MarkerLine/HashLine/ArrowLine/LinearReferencing/InterpolatedLine/FilledLine)
// 補助エンティティを生成し ds.entities へ追加する。
// バッチ primitive では装飾幾何を焼き込めないため、entity 経路と同じ
// renderLineDecor をポリライン shim 経由で再利用する。
// clamp=true(ドレープ)は billboard/label/point を地表クランプへ揃える
// (applyQmlStyleToDataSource 内 addAux と同じ規則)。
// hiddenSymbols は applyQmlStyleToPrimitive と同じ凡例非表示判定。
// 戻り値: 追加した補助エンティティ数
export function buildLineDecorForGeojson(geojson, style, ds, { clamp = false, clampRef = null, opacity = 1, hiddenSymbols = null, time } = {}) {
  if (!geojson || !style || !ds) return 0;
  const t = time || Cesium.JulianDate.now();
  // clampRef 未指定のクランプは従来どおり CLAMP_TO_GROUND(entity 経路と同じ規則)
  const hRef = clamp ? (clampRef ?? Cesium.HeightReference.CLAMP_TO_GROUND) : null;
  const hasHidden = !!(hiddenSymbols && hiddenSymbols.size);
  let added = 0;
  const addAux = ent => {
    try {
      if (hRef != null) {
        if (ent.billboard) ent.billboard.heightReference = hRef;
        if (ent.label) ent.label.heightReference = hRef;
        if (ent.point) ent.point.heightReference = hRef;
      }
      const e = ds.entities.add(ent);
      added++;
      return e;
    } catch (_) { return null; }
  };
  for (const f of geojson.features || []) {
    const geom = f?.geometry;
    if (!geom || !/LineString/.test(geom.type || "")) continue;
    const props = { ...(f.properties || {}), __geometry: geom };
    const hiddenByLegend = hasHidden && style.namesFor
      && (() => { const names = style.namesFor(props); return names.length > 0 && names.every(name => hiddenSymbols.has(name)); })();
    if (hiddenByLegend) continue;
    let spec = null;
    try { spec = style.evaluate(props); } catch (_) { continue; }
    const decor = spec?.line?.decor;
    if (!decor) continue;
    const parts = geom.type === "MultiLineString" ? geom.coordinates : [geom.coordinates];
    let partIdx = 0;
    for (const c of parts) {
      const pi = partIdx++;
      if (!Array.isArray(c) || c.length < 2) continue;
      const flat = [];
      for (const p of c) { if (p) flat.push(p[0], p[1], p[2] || 0); }
      if (flat.length < 6) continue;
      const pos = Cesium.Cartesian3.fromDegreesArrayHeights(flat);
      // renderLineDecor が触るのは polyline.positions/getValue・show のみ。
      // show は非表示化のため代入されるだけなので素のオブジェクトで足りる
      const shim = { polyline: {
        positions: { getValue: () => pos },
        show: new Cesium.ConstantProperty(true),
      } };
      try { renderLineDecor(shim, decor, t, { addAux, clamp, opacity, partIdx: pi }); } catch (_) {}
    }
  }
  return added;
}
