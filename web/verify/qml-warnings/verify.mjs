// QML warnings 監査(課題17): 未対応/近似の QML 項目が compiled.warnings と
// console.warn へ出るかの網羅確認。
// usage: node verify.mjs  (CANVAS_BASE=http://127.0.0.1:8520 が既定、web/ を配信する静的サーバでよい)
import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";

const BASE = process.env.CANVAS_BASE || "http://127.0.0.1:8520";
const FIX = "/verify/qml-warnings";
const browser = await chromium.launch({ channel: "chrome", headless: true }).catch(() => chromium.launch({ headless: true }));
let pass = 0, fail = 0;
const report = (name, cond, info = "") => {
  console.log(cond ? "PASS" : "FAIL", name, info);
  cond ? pass++ : fail++;
};

// ---- QML 断片。renderer / labeling を組み合わせた最小ドキュメント ----
const wrap = inner => `<qgis version="4.0.1" styleCategories="Symbology|Labeling">${inner}</qgis>`;
const singleSym = (geomType, layerXml) => wrap(`
  <renderer-v2 type="singleSymbol"><symbols>
    <symbol name="0" type="${geomType}" alpha="1">${layerXml}</symbol>
  </symbols></renderer-v2>`);
const lyr = (cls, props = "") => `<layer class="${cls}" enabled="1" pass="0"><Option type="Map">${props}</Option></layer>`;
const opt = (n, v) => `<Option name="${n}" type="QString" value="${v}"/>`;

const CASES = [
  // [name, xml, engine, expected substring (or null = 警告が出ないこと)]
  ["unknown renderer", wrap(`<renderer-v2 type="mysteryRenderer"/>`), null, "レンダラ mysteryRenderer には未対応です"],
  ["unknown marker class", singleSym("marker", lyr("NoSuchMarkerClass", opt("color", "255,0,0,255"))), null, "マーカーシンボル NoSuchMarkerClass は未対応です(円で代替)"],
  ["unknown line class", singleSym("line", lyr("NoSuchLineClass")), null, "ラインシンボル NoSuchLineClass は未対応です"],
  ["unknown fill class", singleSym("fill", lyr("NoSuchFillClass")), null, "塗りつぶしシンボル NoSuchFillClass は未対応です(単色で代替)"],
  // 凡例に載らない無ラベル rule のシンボルでも compile 時に警告されること
  ["rule without label", wrap(`<renderer-v2 type="RuleRenderer"><rules><rule filter="a=1" symbol="s0"/></rules><symbols>
    <symbol name="s0" type="marker" alpha="1">${lyr("HiddenMarkerCls")}</symbol></symbols></renderer-v2>`),
    null, "マーカーシンボル HiddenMarkerCls は未対応です(円で代替)"],
  // クラスタ中心シンボルもプローブ対象
  ["cluster centerSymbol", wrap(`<renderer-v2 type="pointCluster" tolerance="2" toleranceUnit="MM">
    <renderer-v2 type="singleSymbol"><symbols><symbol name="0" type="marker" alpha="1">${lyr("SimpleMarker")}</symbol></symbols></renderer-v2>
    <symbol name="centerSymbol" type="marker" alpha="1">${lyr("ClusterCenterCls")}</symbol></renderer-v2>`),
    null, "マーカーシンボル ClusterCenterCls は未対応です(円で代替)"],
  // ペイントエフェクト未対応種
  ["unknown paint effect", singleSym("marker",
    `<layer class="SimpleMarker" enabled="1" pass="0"><Option type="Map">${opt("color", "255,0,0,255")}</Option>
      <effect type="wave" enabled="1"><Option type="Map"/></effect></layer>`),
    null, "ペイントエフェクト wave は未対応です"],
  // SimpleFill の未知ハッチ名 → 単色フォールバック
  ["unknown SimpleFill style", singleSym("fill", lyr("SimpleFill", opt("style", "super_hatch") + opt("color", "0,0,255,255"))),
    null, "SimpleFill の style=super_hatch は未対応です(単色で代替)"],
  // labeling 未知 type
  ["unknown labeling type", wrap(`<renderer-v2 type="singleSymbol"><symbols>
    <symbol name="0" type="marker" alpha="1">${lyr("SimpleMarker")}</symbol></symbols></renderer-v2>
    <labeling type="weird"><settings><text-style fieldName="n" isExpression="0" fontSize="10" fontSizeUnit="Point" fontFamily="sans"/></settings></labeling>`),
    null, "ラベリング type=weird は未対応です(simple として処理)"],
  // ラベル背景画像 → 矩形代替
  ["label bg image", wrap(`<renderer-v2 type="singleSymbol"><symbols>
    <symbol name="0" type="marker" alpha="1">${lyr("SimpleMarker")}</symbol></symbols></renderer-v2>
    <labeling type="simple"><settings><text-style fieldName="n" isExpression="0" fontSize="10" fontSizeUnit="Point" fontFamily="sans"/>
    <background shapeDraw="1" shapeType="4" shapeSVGFile="x.svg"/></settings></labeling>`),
    null, "ラベル背景の画像(SVG/マーカー)は未対応です(矩形で代替)"],
  // コールアウト: 非対応エンジン / Cesium / エンジン未指定で出し分け
  ["callout (maplibre)", qmlCallout(), "maplibre", "ラベルのコールアウト(引き出し線)はこのエンジンでは未対応です(無視)"],
  ["callout (cesium)", qmlCallout(), "cesium", "ラベルのコールアウト(引き出し線)は直線で近似描画します"],
  ["callout (no engine)", qmlCallout(), null, "ラベルのコールアウト(引き出し線)は Cesium のみ描画です"],
  // エンジン能力差: heatmap は navara 未対応 / openlayers 対応
  ["heatmap navara", wrap(`<renderer-v2 type="heatmapRenderer" radius="10" radius_unit="MM"/>`), "navara", "heatmapRenderer はこのエンジンでは未対応です(点シンボルで近似)"],
  ["heatmap openlayers", wrap(`<renderer-v2 type="heatmapRenderer" radius="10" radius_unit="MM"/>`), "openlayers", null],
  // 25dRenderer 押出しは openlayers 未対応
  ["25d openlayers", wrap(`<renderer-v2 type="25dRenderer"><symbol name="" type="fill" alpha="1">${lyr("SimpleFill", opt("color", "200,200,200,255"))}</symbol></renderer-v2>`),
    "openlayers", "25dRenderer の押出しはこのエンジンでは未対応です(平面に描画)"],
  // パターン塗りは gsimaps 未対応 / cesium 対応
  ["SVGFill gsimaps", singleSym("fill", lyr("SVGFill", opt("svgFile", "missing.svg"))), "gsimaps", "パターン塗り(SVGFill)はこのエンジンでは未対応です(単色で代替)"],
  ["SVGFill cesium", singleSym("fill", lyr("SVGFill", opt("svgFile", "missing.svg"))), "cesium", "パターン塗り(SVGFill)はこのエンジンでは未対応です(単色で代替)", true],
  // RasterLine 装飾は cesium 未対応 / maplibre 対応
  ["RasterLine cesium", singleSym("line", lyr("RasterLine", opt("imageFile", "missing.png"))), "cesium", "線装飾(RasterLine)はこのエンジンでは未対応です(単色線で近似)"],
  ["RasterLine maplibre", singleSym("line", lyr("RasterLine", opt("imageFile", "missing.png"))), "maplibre", "線装飾(RasterLine)はこのエンジンでは未対応です(単色線で近似)", true],
  // 単純な対応済みスタイルは警告ゼロ
  ["clean SimpleMarker", singleSym("marker", lyr("SimpleMarker", opt("color", "255,0,0,255"))), "openlayers", null],
  ["clean SimpleFill", singleSym("fill", lyr("SimpleFill", opt("style", "solid") + opt("color", "0,0,255,255"))), "cesium", null],
];

function qmlCallout() {
  return wrap(`<renderer-v2 type="singleSymbol"><symbols>
    <symbol name="0" type="marker" alpha="1">${lyr("SimpleMarker")}</symbol></symbols></renderer-v2>
    <labeling type="simple"><settings>
      <placement><Option type="Map"/></placement>
      <text-style fieldName="n" isExpression="0" fontSize="10" fontSizeUnit="Point" fontFamily="sans" dist="2" distUnits="MM" quadOffset="1"/>
      <callout type="simple"><Option type="Map"><Option name="enabled" type="QString" value="1"/></Option></callout>
    </settings></labeling>`);
}

// ---- 1) compile 時 warnings の網羅確認 ----
{
  const pg = await browser.newPage();
  await pg.goto(`${BASE}/cesium/`, { waitUntil: "domcontentloaded", timeout: 45000 });
  const results = await pg.evaluate(async (CASES) => {
    const qs = await import("/shared/qml-style.js");
    return CASES.map(([name, xml, engine, expect, absent]) => {
      let compiled, err = null;
      try { compiled = qs.compileQmlStyle(xml, "/verify/qml-warnings/", new Map(), engine); }
      catch (e) { err = String(e); }
      const ws = compiled?.warnings || [];
      return { name, err, ws, expect, absent };
    });
  }, CASES);
  for (const r of results) {
    if (r.err) { report(`compile ${r.name}`, false, r.err); continue; }
    if (r.expect === null) report(`compile ${r.name} (no warnings)`, r.ws.length === 0, r.ws.join(" / "));
    else if (r.absent) report(`compile ${r.name} (absent)`, !r.ws.some(w => String(w).includes(r.expect)), r.ws.join(" / "));
    else report(`compile ${r.name}`, r.ws.some(w => String(w).includes(r.expect)), r.ws.join(" / "));
  }

  // ---- 2) evaluate 実行時追加分が warnings ゲッターへ反映されること ----
  {
    const vfXml = singleSym("marker", `<layer class="VectorField" enabled="1" pass="0">
      <Option type="Map">${opt("x_attribute", "vx")}${opt("y_attribute", "vy")}${opt("vector_field_type", "0")}</Option>
      <symbol name="" type="line" alpha="1">${lyr("SimpleLine")}</symbol></layer>`);
    const live = await pg.evaluate(async (vfXml) => {
      const qs = await import("/shared/qml-style.js");
      const c = qs.compileQmlStyle(vfXml, "/", new Map(), "openlayers");
      const before = [...c.warnings];
      c.evaluate({ unrelated: 1 }); // vx/vy を持たない地物 → 属性欠損警告が追加される
      return { before, after: [...c.warnings] };
    }, vfXml);
    report("live warnings via getter",
      !live.before.some(w => String(w).includes("VectorField の属性"))
      && live.after.some(w => String(w).includes("VectorField の属性")),
      `after=${live.after.join(" / ")}`);
  }

  // ---- 3) console.warn 出力経路(2D 系ローダ) ----
  {
    const msgs = [];
    const onMsg = m => { if (m.type() === "warning") msgs.push(m.text()); };
    pg.on("console", onMsg);
    const loaded = await pg.evaluate(async (FIX) => {
      const q2 = await import("/shared/qml-2d.js");
      const c = await q2.loadCompiledQml("canvas_data/unsupported_marker.qml", `${FIX}/`, "openlayers");
      return { n: c?.warnings?.length || 0, ws: c?.warnings || [] };
    }, FIX);
    pg.off("console", onMsg);
    report("loadCompiledQml emits console.warn",
      loaded.n > 0 && msgs.some(m => m.includes("QML スタイル") && m.includes("unsupported_marker.qml")),
      `warns=${JSON.stringify(msgs.slice(-5))}`);
    // 2回目は dedup で出ない
    const msgs2 = [];
    const onMsg2 = m => { if (m.type() === "warning") msgs2.push(m.text()); };
    pg.on("console", onMsg2);
    await pg.evaluate(async (FIX) => {
      const q2 = await import("/shared/qml-2d.js");
      await q2.loadCompiledQml("canvas_data/unsupported_marker.qml", `${FIX}/`, "openlayers");
    }, FIX);
    pg.off("console", onMsg2);
    report("loadCompiledQml dedup", !msgs2.some(m => m.includes("QML スタイル")), JSON.stringify(msgs2.slice(-5)));
  }
  {
    const msgs = [];
    const onMsg = m => { if (m.type() === "warning") msgs.push(m.text()); };
    pg.on("console", onMsg);
    const emb = await pg.evaluate(async (xml) => {
      const vl = await import("/shared/vector-load.js");
      const c = await vl.compileEmbeddedStyle({ qml: xml }, "/verify/qml-warnings/", "leaflet");
      return { n: c?.warnings?.length || 0 };
    }, singleSym("marker", lyr("EmbMarkerCls")));
    pg.off("console", onMsg);
    report("compileEmbeddedStyle emits console.warn",
      emb.n > 0 && msgs.some(m => m.includes("QML スタイル") && m.includes("GPKG 埋め込みスタイル")),
      `warns=${JSON.stringify(msgs.slice(-5))}`);
  }
  await pg.close();
}

await browser.close();
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
