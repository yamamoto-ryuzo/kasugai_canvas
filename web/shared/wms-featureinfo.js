// WMS GetFeatureInfo(地図クリックの属性問い合わせ)のエンジン非依存版。
import { fetchProxyGetUrl } from "./backend.js";
// wms: 行レイヤはタイル画像として描画されるため、クリック点の緯度経度を
// 中心とする小窓(8x8px, 中心 I/J=4 or X/Y=4)の GetMap パラメータで
// GetFeatureInfo を発行し、応答地物の属性を返す。
// cesium/app.js にあった実装を全エンジン共用へ抽出したもの。
//
// 使い方:
//   const info = wmsInfoOf(item);            // item.type==="wms" のレイヤ行
//   if (info) {
//     const url = buildWmsGetFeatureInfoUrl(info, lon, lat, degWin);
//     const entriesList = parseWmsFeatureInfoEntries(await (await fetch(url)).text());
//   }
// まとめてやる場合:
//   const records = await queryWmsFeatureInfos(visibleWmsItems, lon, lat, degWin, fetchUrl);
//   // → [{ title, entries: [[key, value], ...] }] (renderAttrContent の records にマージ可)

// item(type==="wms")から GetFeatureInfo 用パラメータを取り出す。
// opts が無い/ layers= が無い場合は null(問い合わせ不可)。
// kv キーはパース時に小写化済み(layers/querylayers/styles/version/infoformat)
export function wmsInfoOf(item) {
  if (!item || item.type !== "wms") return null;
  const opts = item.opts || item.ogc || {};
  // Lizmap の popup=False 等から来る popup=off/identify=off は
  // 属性問い合わせ不可レイヤとして扱う
  const popupOpt = item.wmsInfo?.popup ?? opts.popup ?? opts.identify ?? "";
  if (/^(off|false|0|no)$/i.test(String(popupOpt))) return null;
  if (item.wmsInfo) return item.wmsInfo; // cesium 版で既に保持されている場合はそれを使う
  const layers = opts.layers ?? "";
  if (!layers) return null;
  return {
    url: item.url,
    layers,
    queryLayers: opts.querylayers || layers,
    styles: opts.styles || "",
    version: opts.version || "1.1.1",
    infoFormat: opts.infoformat || "application/json",
    featureCount: opts.featurecount || opts.feature_count || "10",
    time: opts.time || "",
    elevation: opts.elevation || "",
    exceptions: opts.exceptions || "",
    sld: opts.sld || "",
    sldBody: opts.sld_body || opts.sldbody || "",
    dims: Object.fromEntries(Object.entries(opts).filter(([k]) => /^dim_[a-z0-9_]+$/i.test(k))),
  };
}

// 小窓 GetFeatureInfo の URL を組み立てる。
// degWin: 小窓の地理幅(度)。画面上 ~12px ぶんを推奨。
//   2D エンジンでは (表示幅の度数 / 画面px幅) * 12 で計算する
export function buildWmsGetFeatureInfoUrl(info, lon, lat, degWin = 0.002) {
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
  // GetFeatureInfo は対象 GetMap と同じ次元・スタイル定義を引き継ぐ
  // (WMS 1.3.0 Table 10: TIME/ELEVATION/その他次元は GetMap と同じ解釈)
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
}

// GetFeatureInfo 応答テキストを属性エントリ配列の配列へ正規化する。
// application/json(GeoJSON FeatureCollection)優先、非 JSON はテキスト1件表示。
// 戻り値: [[ [key, value], ... ], ...](地物毎)。空なら []
export function parseWmsFeatureInfoEntries(text) {
  const out = [];
  try {
    const json = JSON.parse(text);
    const features = Array.isArray(json?.features) ? json.features : (json?.type === "Feature" ? [json] : []);
    for (const f of features.slice(0, 10)) {
      const props = f?.properties;
      const entries = props && typeof props === "object" ? Object.entries(props) : [];
      if (entries.length) out.push(entries);
    }
    // 有効な JSON(FeatureCollection 空含む)はテキスト扱いしない。
    // 空 FeatureCollection を生 JSON として表示するのはノイズなので捨てる
    return out;
  } catch (_) { /* 非 JSON は下へ */ }
  const cleaned = String(text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned && cleaned.length > 2 && !/^no features|empty result/i.test(cleaned)) {
    out.push([["WMS", cleaned.slice(0, 400)]]);
  }
  return out;
}

// 可視 wms レイヤ群へまとめて問い合わせ、renderAttrContent 互換の records を返す。
// items: item.type==="wms" のレイヤ行配列(呼び出し側で可視フィルタ済みのもの)
// fetchUrl: (url) => Promise<Response> 相当。省略時は素の fetch。
//   プロキシ経由にしたいエンジンはラップして渡す
// 戻り値: [{ title, entries, wms: true }] (空結果レイヤは含まない)
export async function queryWmsFeatureInfos(items, lon, lat, degWin, fetchUrl) {
  const doFetch = fetchUrl || (u => fetch(u));
  const records = [];
  await Promise.all((items || []).map(async item => {
    const info = wmsInfoOf(item);
    if (!info) return;
    try {
      const rawUrl = buildWmsGetFeatureInfoUrl(info, lon, lat, degWin);
      // wms: 行の proxy=on は GetMap タイルだけでなく GetFeatureInfo も
      // 同じ /api/fetch 経路へ通す。バックエンド不在時は元 URL のまま direct fallback
      const proxyRaw = item.proxy ?? item.opts?.proxy;
      const useProxy = proxyRaw === true || /^(on|true|1|yes|auto)$/i.test(String(proxyRaw ?? "").trim());
      const res = await doFetch(fetchProxyGetUrl(rawUrl, useProxy));
      if (!res?.ok) return;
      for (const entries of parseWmsFeatureInfoEntries(await res.text())) {
        records.push({ title: `${item.title || info.layers} (WMS)`, entries, wms: true });
      }
    } catch (_) { /* 問い合わせ失敗は無視 */ }
  }));
  return records;
}

// 表示幅の度数と画面 px 幅から小窓の地理幅(度)を計算する補助。
// クリック点周辺の約 12px 分をカバーする
export function wmsDegWindow(widthDeg, pixelWidth, px = 12) {
  const w = Math.abs(Number(widthDeg));
  const pw = Number(pixelWidth);
  if (!Number.isFinite(w) || !Number.isFinite(pw) || pw <= 0 || w <= 0) return 0.002;
  return (w / pw) * px;
}
