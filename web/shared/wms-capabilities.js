// OGC WMS GetCapabilities の取得・簡易パース。
// レイヤ選択 UI や AI/プラグインからのメタデータ参照に使うエンジン非依存部。
import { fetchProxyGetUrl } from "./backend.js";

function lname(el) { return el?.localName || String(el?.nodeName || "").replace(/^.*:/, ""); }
function children(el, name) {
  return [...(el?.children || [])].filter(c => lname(c) === name);
}
function child(el, name) { return children(el, name)[0] || null; }
function childText(el, name) { return child(el, name)?.textContent?.trim() || ""; }
function directTexts(el, name) {
  return children(el, name).flatMap(n => String(n.textContent || "").split(/\s+/)).map(s => s.trim()).filter(Boolean);
}
function firstOnlineResourceHref(el) {
  const res = [...(el?.querySelectorAll?.("*") || [])].find(n => /OnlineResource$/i.test(lname(n)));
  return res?.getAttribute?.("xlink:href") || res?.getAttribute?.("href") || "";
}

export function buildWmsGetCapabilitiesUrl(url, version = "1.3.0") {
  const p = new URLSearchParams();
  p.set("SERVICE", "WMS");
  p.set("VERSION", String(version || "1.3.0"));
  p.set("REQUEST", "GetCapabilities");
  return String(url) + (String(url).includes("?") ? "&" : "?") + p.toString();
}

// Capabilities XML → 機械可読メタデータ。
// 戻り値: {version, service:{title,abstract}, operations:{getMap,getFeatureInfo,getLegendGraphic}, exceptions, layers}
// layers はツリー順のフラット配列。name を持つレイヤが実レイヤで、queryable/style/crs/dimensions を持つ。
export function parseWmsCapabilities(xmlText) {
  const doc = new DOMParser().parseFromString(String(xmlText || ""), "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("WMS Capabilities XML の解析に失敗しました");
  const root = doc.documentElement;
  const serviceEl = child(root, "Service");
  const capEl = child(root, "Capability");
  const opOut = { getMap: [], getFeatureInfo: [], getLegendGraphic: [] };
  const reqEl = child(capEl, "Request");
  for (const [op, key] of [["GetMap", "getMap"], ["GetFeatureInfo", "getFeatureInfo"], ["GetLegendGraphic", "getLegendGraphic"]]) {
    opOut[key] = children(child(reqEl, op), "Format").map(n => n.textContent.trim()).filter(Boolean);
  }
  const exceptions = directTexts(child(capEl, "Exception"), "Format");

  const parseStyle = st => {
    const legend = children(st, "LegendURL")[0];
    return {
      name: childText(st, "Name"),
      title: childText(st, "Title"),
      legendUrl: legend ? firstOnlineResourceHref(legend) : "",
    };
  };
  const outLayers = [];
  const parseLayer = (el, inherited, depth) => {
    const crs = new Set(inherited.crs || []);
    for (const v of directTexts(el, "CRS")) crs.add(v);
    for (const v of directTexts(el, "SRS")) crs.add(v);
    const styles = new Map(inherited.styles || []);
    for (const st of children(el, "Style")) {
      const ps = parseStyle(st);
      if (ps.name) styles.set(ps.name, ps);
    }
    const dimensions = { ...(inherited.dimensions || {}) };
    for (const dim of [...children(el, "Dimension"), ...children(el, "Extent")]) {
      const nm = dim.getAttribute("name");
      if (!nm) continue;
      dimensions[nm] = {
        values: String(dim.textContent || "").trim(),
        units: dim.getAttribute("units") || dimensions[nm]?.units || "",
        unitSymbol: dim.getAttribute("unitSymbol") || dimensions[nm]?.unitSymbol || "",
        default: dim.getAttribute("default") || dimensions[nm]?.default || "",
      };
    }
    const entry = {
      name: childText(el, "Name"),
      title: childText(el, "Title"),
      abstract: childText(el, "Abstract"),
      queryable: el.getAttribute("queryable") === "1",
      opaque: el.getAttribute("opaque") === "1",
      crs: [...crs],
      styles: [...styles.values()],
      dimensions,
      depth,
    };
    outLayers.push(entry);
    const pass = { crs: [...crs], styles, dimensions };
    for (const sub of children(el, "Layer")) parseLayer(sub, pass, depth + 1);
  };
  for (const top of children(capEl, "Layer")) parseLayer(top, { crs: [], styles: new Map(), dimensions: {} }, 0);
  return {
    version: root.getAttribute("version") || "",
    service: {
      name: childText(serviceEl, "Name"),
      title: childText(serviceEl, "Title"),
      abstract: childText(serviceEl, "Abstract"),
    },
    operations: opOut,
    exceptions,
    layers: outLayers,
  };
}

export async function fetchWmsCapabilities(url, opts = {}) {
  const raw = buildWmsGetCapabilitiesUrl(url, opts.version || "1.3.0");
  const res = await fetch(fetchProxyGetUrl(raw, !!opts.proxy), { cache: "no-store" });
  if (!res.ok) throw new Error(`GetCapabilities failed: HTTP ${res.status}`);
  return parseWmsCapabilities(await res.text());
}
