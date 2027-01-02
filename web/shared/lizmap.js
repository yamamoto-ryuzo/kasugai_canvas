// Lizmap Web Client プロジェクト(getProjectConfig / .qgs.cfg 相当 JSON)を
// KASUGAI Canvas の .kasc へ変換するエンジン非依存モジュール。
//
// 入力URLは Lizmap の地図画面(/index.php/view/map?...)、WMS サービス
// (/index.php/lizmap/service/?...)、または getProjectConfig URL を受理する。
// 描画は Lizmap が OGC プロキシとして公開する WMS レイヤを wms: 行で参照する
// (QGIS Server が QML を描くため、Canvas 側で QML を再解釈しない)。

const PROJ4_VERSION = "2.23.0";
let proj4Promise = null;

function loadProj4() {
  if (!proj4Promise) {
    proj4Promise = (async () => {
      const mod = await import(`https://cdn.jsdelivr.net/npm/proj4@${PROJ4_VERSION}/+esm`);
      return mod.default || mod.proj4 || mod;
    })();
    proj4Promise.catch(() => { proj4Promise = null; });
  }
  return proj4Promise;
}

export function kascEscape(text) {
  return String(text ?? "").replace(/[|\r\n]+/g, " ").trim();
}

export function lizmapBool(value, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (value == null || value === "") return fallback;
  const s = String(value).trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(s)) return true;
  if (["false", "0", "no", "off"].includes(s)) return false;
  return fallback;
}

export function parseLizmapConfig(input) {
  if (input && typeof input === "object" && !Array.isArray(input)) return input;
  const text = String(input ?? "").trim();
  if (!text) throw new Error(".qgs.cfg の JSON がありません");
  let parsed;
  try { parsed = JSON.parse(text); }
  catch (e) { throw new Error(`.qgs.cfg JSON の解析に失敗: ${e.message}`); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(".qgs.cfg JSON はオブジェクトである必要があります");
  }
  return parsed;
}

function finiteExtent(extent) {
  if (!Array.isArray(extent) || extent.length < 4) return null;
  const a = extent.slice(0, 4).map(Number);
  if (!a.every(Number.isFinite)) return null;
  if (a.some(v => Math.abs(v) > 1e300)) return null;
  if (!(a[0] < a[2] && a[1] < a[3])) return null;
  return a;
}

// Lizmap の地図/サービス/getProjectConfig URL から WMS サービスルートを推定する。
// 戻り値の serviceUrl には repository/project クエリが付く。
export function normalizeLizmapInput(input, { repository = "", project = "" } = {}) {
  const raw = String(input || "").trim();
  if (!raw) throw new Error("Lizmap の URL を入力してください");
  let u;
  try { u = new URL(raw); } catch (_) { throw new Error("URL として解釈できません"); }
  if (!/^https?:$/i.test(u.protocol)) throw new Error("http(s) URL を指定してください");
  const path = u.pathname;
  // パス情報埋め込み形(/index.php/lizmap/service/<repository>/<project>)
  // も受理する。WMS Capabilities の OnlineResource はこの形で返ることがある
  const pathParts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const servicePartIndex = pathParts.findIndex(part => part.toLowerCase() === "service");
  const pathRepo = servicePartIndex >= 0 ? (pathParts[servicePartIndex + 1] || "") : "";
  const pathProject = servicePartIndex >= 0 ? (pathParts[servicePartIndex + 2] || "") : "";
  const repo = u.searchParams.get("repository") || pathRepo || String(repository || "").trim();
  const proj = u.searchParams.get("project") || pathProject || String(project || "").trim();
  if (!repo || !proj) throw new Error("repository と project が必要です");

  let servicePath = "";
  const php = path.indexOf("/index.php");
  if (php >= 0) {
    // 標準的な Jelix URL:
    //   /lizmap/index.php/view/map             → /lizmap/index.php/lizmap/service/
    //   /lizmap/index.php/lizmap/service/...   → 同上
    servicePath = `${path.slice(0, php + "/index.php".length)}/lizmap/service/`;
  } else {
    const serviceAt = path.search(/\/service(?:\/|$)/i);
    const viewAt = path.search(/\/view(?:\/|$)/i);
    if (serviceAt >= 0) {
      servicePath = `${path.slice(0, serviceAt)}/service/`;
    } else if (viewAt >= 0) {
      servicePath = `${path.slice(0, viewAt)}/lizmap/service/`;
    } else {
      // インストールルート入力のフォールバック(/lizmap/ 等)
      servicePath = `${path.replace(/\/+$/, "")}/index.php/lizmap/service/`;
    }
  }
  const base = new URL(servicePath, u.origin);
  const service = new URL(base.href);
  service.searchParams.set("repository", repo);
  service.searchParams.set("project", proj);
  return {
    repository: repo,
    project: proj,
    inputUrl: u.href,
    serviceBase: base.href,
    serviceUrl: service.href,
  };
}

// 認証・ユーザー管理は Lizmap 本体の画面へ委ねるため、サービス URL から
// 対応する地図画面 URL を推定する。Lizmap 側でログイン/ユーザー管理を行い、
// Canvas 側はその公開範囲の WMS/WFS を参照する分担を明示するヘルパ
export function buildLizmapMapUrl(serviceUrl) {
  const u = new URL(serviceUrl);
  u.pathname = u.pathname
    .replace(/\/lizmap\/service\/?$/i, "/view/map")
    .replace(/\/service\/?$/i, "/view/map");
  // getProjectConfig 直入力を経た場合も地図画面へ戻す
  u.pathname = u.pathname.replace(/\/getProjectConfig$/i, "");
  u.searchParams.delete("SERVICE");
  u.searchParams.delete("REQUEST");
  u.searchParams.delete("VERSION");
  return u.href;
}

export function buildGetProjectConfigUrl(serviceUrl) {
  const u = new URL(serviceUrl);
  if (!/\/getProjectConfig$/i.test(u.pathname)) {
    u.pathname = `${u.pathname.replace(/\/+$/, "")}/getProjectConfig`;
  }
  return u.href;
}

export function buildWmsCapabilitiesUrl(serviceUrl, version = "1.3.0") {
  const u = new URL(serviceUrl);
  u.searchParams.set("SERVICE", "WMS");
  u.searchParams.set("VERSION", version);
  u.searchParams.set("REQUEST", "GetCapabilities");
  return u.href;
}

export function buildWfsCapabilitiesUrl(serviceUrl, version = "1.1.0") {
  const u = new URL(serviceUrl);
  u.searchParams.set("SERVICE", "WFS");
  u.searchParams.set("VERSION", version);
  u.searchParams.set("REQUEST", "GetCapabilities");
  return u.href;
}

// ---- GetCapabilities XML の軽量パーサ ----
// ブラウザでは DOMParser、Node 検証では簡易 XML ツリーを使う。
function decodeXmlText(s) {
  return String(s || "").replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, ent) => {
    const map = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    if (map[ent]) return map[ent];
    if (ent[0] === "#") {
      const n = ent[1]?.toLowerCase() === "x" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return m;
  });
}

function localXmlName(name) {
  return String(name || "").split(":").pop();
}

function parseMiniXml(xml) {
  const root = { name: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<\/([^\s>]+)\s*>|<([^\s\/>]+)((?:\s+[^\s=\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*?)\s*(\/?)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(xml))) {
    if (m[1] !== undefined) {
      stack[stack.length - 1].text += m[1];
    } else if (m[2]) {
      if (stack.length > 1) stack.pop();
    } else if (m[3]) {
      const attrs = {};
      const attrText = m[4] || "";
      const are = /([^\s=\/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g;
      let am;
      while ((am = are.exec(attrText))) {
        let v = am[2] || "";
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
        attrs[localXmlName(am[1])] = decodeXmlText(v);
      }
      const node = { name: localXmlName(m[3]), attrs, children: [], text: "" };
      stack[stack.length - 1].children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6]) {
      stack[stack.length - 1].text += decodeXmlText(m[6]);
    }
  }
  return root;
}

function xmlTree(xmlText) {
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(String(xmlText || ""), "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("XML の解析に失敗しました");
    const convert = el => ({
      name: localXmlName(el.localName || el.tagName),
      attrs: Object.fromEntries([...el.attributes].map(a => [localXmlName(a.name), a.value])),
      children: [...el.children].map(convert),
      text: [...el.childNodes].filter(n => n.nodeType === 3 || n.nodeType === 4).map(n => n.nodeValue).join(""),
    });
    return convert(doc.documentElement);
  }
  return parseMiniXml(String(xmlText || ""));
}

function childText(node, name) {
  const c = (node?.children || []).find(x => x.name === name);
  return (c?.text || "").trim();
}

function findFirst(node, name) {
  if (!node) return null;
  if (node.name === name) return node;
  for (const c of node.children || []) {
    const r = findFirst(c, name);
    if (r) return r;
  }
  return null;
}

function visitXml(node, fn) {
  if (!node) return;
  fn(node);
  for (const child of node.children || []) visitXml(child, fn);
}

// WMS Capabilities からレイヤ順・グループ階層・サービスタイトルを抽出する。
// 戻り値 layers は XML 出現順(通常=QGIS レイヤツリーの上→下)。
export function extractWmsCapabilities(xmlText) {
  const tree = xmlTree(xmlText);
  const service = findFirst(tree, "Service");
  const capability = findFirst(tree, "Capability");
  const rootLayer = (capability?.children || []).find(c => c.name === "Layer") || null;
  const layers = [];
  const walk = (node, path) => {
    const childLayers = (node.children || []).filter(c => c.name === "Layer");
    const name = childText(node, "Name");
    const title = childText(node, "Title");
    if (!childLayers.length) {
      if (name) {
        const groupNames = path.map(g => g.name).filter(Boolean);
        const groupTitles = path.map(g => g.title || g.name).filter(Boolean);
        layers.push({
          name,
          title: title || name,
          groupNames,
          groupTitles,
          group: groupTitles.join(" / "),
          queryable: node.attrs?.queryable !== "0",
          order: layers.length,
        });
      }
      return;
    }
    const current = [...path, { name, title }];
    for (const child of childLayers) walk(child, current);
  };
  if (rootLayer) {
    const children = (rootLayer.children || []).filter(c => c.name === "Layer");
    // 最上位 Layer はプロジェクトルートなのでグループ階層には含めない。
    // ルート自体が単一レイヤの場合だけ葉として登録する
    if (children.length) for (const child of children) walk(child, []);
    else walk(rootLayer, []);
  }
  const featureInfo = findFirst(capability, "GetFeatureInfo");
  return {
    serviceTitle: childText(service, "Title"),
    serviceAbstract: childText(service, "Abstract"),
    rootName: childText(rootLayer, "Name"),
    rootTitle: childText(rootLayer, "Title"),
    featureInfoFormats: (featureInfo?.children || [])
      .filter(c => c.name === "Format")
      .map(c => (c.text || "").trim())
      .filter(Boolean),
    layers,
  };
}

export function extractQgsProject(xmlText) {
  const parsed = xmlTree(xmlText);
  const tree = parsed.name === "#root"
    ? (parsed.children || []).find(c => c.name === "qgis") || parsed
    : parsed;
  if (tree.name !== "qgis") throw new Error("QGIS プロジェクト XML ではありません");
  const projectTitle = childText(tree, "title");
  const projectLayers = findFirst(tree, "projectlayers");
  const defs = new Map();
  for (const maplayer of (projectLayers?.children || []).filter(c => c.name === "maplayer")) {
    const def = {
      id: childText(maplayer, "id"),
      layername: childText(maplayer, "layername"),
      shortname: childText(maplayer, "shortname"),
      type: String(maplayer.attrs?.type || "").trim(),
      geometry: String(maplayer.attrs?.geometry || "").trim(),
    };
    for (const key of [def.id, def.layername, def.shortname]) {
      if (key && !defs.has(key)) defs.set(key, def);
    }
  }
  const rootGroup = (tree.children || []).find(c => c.name === "layer-tree-group") || findFirst(tree, "layer-tree-group");
  const layers = [];
  const walk = (group, path) => {
    for (const child of group?.children || []) {
      if (child.name === "layer-tree-layer") {
        const id = String(child.attrs?.id || "").trim();
        const def = defs.get(id) || defs.get(String(child.attrs?.name || "").trim()) || null;
        const name = String(child.attrs?.name || def?.layername || def?.shortname || id || "").trim();
        if (!name) continue;
        const groupNames = path.map(g => g.name).filter(Boolean);
        layers.push({
          name,
          title: def?.layername || name,
          groupNames,
          groupTitles: [...groupNames],
          group: groupNames.join(" / "),
          queryable: true,
          order: layers.length,
          id,
          layerType: def?.type || "",
          geometryType: def?.geometry || "",
          checked: !/unchecked/i.test(String(child.attrs?.checked || "checked")),
        });
      } else if (child.name === "layer-tree-group") {
        const name = String(child.attrs?.name || "").trim();
        walk(child, [...path, { name, checked: !/unchecked/i.test(String(child.attrs?.checked || "checked")) }]);
      }
    }
  };
  walk(rootGroup, []);
  const properties = (tree.children || []).find(c => c.name === "properties");
  const wfsLayersNode = (properties?.children || []).find(c => c.name === "WFSLayers");
  const wfsLayerIds = (wfsLayersNode?.children || [])
    .filter(c => c.name === "value")
    .map(c => (c.text || "").trim())
    .filter(Boolean);
  const layerById = new Map(layers.filter(l => l.id).map(l => [l.id, l]));
  const useLayerIds = lizmapBool(childText(properties, "WMSUseLayerIDs"), false);
  const wfsFeatureTypes = wfsLayerIds.map(id => {
    const def = defs.get(id) || null;
    const treeLayer = layerById.get(id) || null;
    const name = useLayerIds
      ? id
      : String(def?.shortname || def?.layername || treeLayer?.name || "").trim();
    return name ? {
      name,
      title: def?.layername || treeLayer?.title || name,
      abstract: "",
      defaultSrs: "",
      otherSrs: [],
      id,
    } : null;
  }).filter(Boolean);
  return {
    serviceTitle: projectTitle,
    serviceAbstract: "",
    rootName: "",
    rootTitle: projectTitle,
    featureInfoFormats: [],
    layers,
    wfsFeatureTypes,
    source: "qgs",
  };
}

// WFS Capabilities から GetFeature 可能な FeatureType を抽出する。
// Lizmap/QGIS Server は 1.1.0 系を返すことが多いが、2.0.0 系でも
// FeatureType/Name/Title の基本構造は同じ。出力形式は OperationsMetadata の
// outputFormat パラメータから収集する。
export function extractWfsCapabilities(xmlText) {
  const tree = xmlTree(xmlText);
  const service = findFirst(tree, "ServiceIdentification") || findFirst(tree, "Service");
  const list = findFirst(tree, "FeatureTypeList");
  const featureTypes = [];
  for (const ft of (list?.children || []).filter(c => c.name === "FeatureType")) {
    const name = childText(ft, "Name");
    if (!name) continue;
    featureTypes.push({
      name,
      title: childText(ft, "Title") || name,
      abstract: childText(ft, "Abstract"),
      defaultSrs: childText(ft, "DefaultSRS") || childText(ft, "DefaultCRS"),
      otherSrs: (ft.children || [])
        .filter(c => c.name === "OtherSRS" || c.name === "OtherCRS")
        .map(c => (c.text || "").trim())
        .filter(Boolean),
    });
  }
  const outputFormats = [];
  visitXml(tree, node => {
    if (node.name !== "Parameter") return;
    if (String(node.attrs?.name || "").toLowerCase() !== "outputformat") return;
    for (const child of node.children || []) {
      if (child.name !== "Value") continue;
      const value = (child.text || "").trim();
      if (value && !outputFormats.includes(value)) outputFormats.push(value);
    }
  });
  return {
    serviceTitle: childText(service, "Title"),
    featureTypes,
    outputFormats,
  };
}

function mercatorToLonLat(x, y) {
  const R = 6378137;
  return [(x / R) * 180 / Math.PI, (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI];
}

async function transformExtentToWgs84(extent, ref, proj4def) {
  const e = finiteExtent(extent);
  if (!e) return null;
  const code = String(ref || "").trim().toUpperCase();
  if (!code || /^(EPSG:)?(4326|CRS84|OGC:CRS84)$/.test(code)) return e;
  const projectPoint = async (x, y) => {
    if (/^(EPSG:)?(3857|900913|3785)$/.test(code)) return mercatorToLonLat(x, y);
    if (!proj4def) return null;
    const proj4 = await loadProj4();
    const name = `LIZMAP_${code.replace(/[^A-Z0-9]+/g, "_")}`;
    try { proj4.defs(name, proj4def); } catch (_) { /* 登録済み/重複は無視 */ }
    return proj4(name, "EPSG:4326", [x, y]);
  };
  try {
    // 辺上をサンプリングする(投影変形で角だけでは範囲を過小評価する場合がある)
    const pts = [];
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const x = e[0] + (e[2] - e[0]) * i / steps;
      const y = e[1] + (e[3] - e[1]) * i / steps;
      pts.push([x, e[1]], [x, e[3]], [e[0], y], [e[2], y]);
    }
    const out = [];
    for (const [x, y] of pts) {
      const p = await projectPoint(x, y);
      if (!p || !p.every(Number.isFinite)) return null;
      out.push(p);
    }
    return [
      Math.min(...out.map(p => p[0])),
      Math.min(...out.map(p => p[1])),
      Math.max(...out.map(p => p[0])),
      Math.max(...out.map(p => p[1])),
    ];
  } catch (_) {
    return null;
  }
}

function cameraFromExtent(extent) {
  const e = finiteExtent(extent);
  if (!e) return null;
  const lon = (e[0] + e[2]) / 2;
  const lat = (e[1] + e[3]) / 2;
  const widthM = Math.max(1, (e[2] - e[0]) * 111320 * Math.cos(lat * Math.PI / 180));
  const heightM = Math.max(1, (e[3] - e[1]) * 110540);
  // Cesium の初期 FOV(60°)でおおよそ収まる高さ。1.2 は画面幅・UI 余白の係数
  const h = Math.min(30000000, Math.max(300, Math.max(widthM, heightM) / (2 * Math.tan(Math.PI / 6)) * 1.2));
  return { latitude: lat, longitude: lon, height: Math.round(h) };
}

function meaningfulScale(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 1 && n < 1e10 ? n : null;
}

// Lizmap Web Client の defaultCompleteBaseLayersCfg 相当。
// Canvas の base: 行は XYZ テンプレートとして読めるため、WMTS KVP も
// TILEMATRIX={z}/TILEROW={y}/TILECOL={x} のテンプレートへ展開する。
// Bing は REST メタデータ取得と quadkey 変換が必要で base: では表現できない。
const LIZMAP_EXTERNAL_BASES = [
  {
    option: "emptyBaselayer", id: "empty", type: "empty", title: "ベースマップなし",
  },
  {
    option: "osmMapnik", id: "osm-mapnik", title: "OpenStreetMap",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "© OpenStreetMap contributors", maxZoom: 19,
  },
  {
    option: "osmStamenToner", id: "osm-stamen-toner", title: "Stamen Toner",
    unsupported: "Stamen Toner は旧 Fastly 配信終了後の Stadia Maps API キーが必要なため base: 行へ変換できません",
  },
  {
    option: "openTopoMap", id: "open-topo-map", title: "OpenTopoMap",
    url: "https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
    attribution: "© OpenStreetMap contributors, SRTM | style © OpenTopoMap (CC-BY-SA)", maxZoom: 19,
  },
  {
    option: "osmCyclemap", id: "osm-cyclemap", title: "OpenCycleMap",
    url: "https://a.tile.thunderforest.com/cycle/{z}/{x}/{y}.png?apikey={key}",
    keyOption: "OCMKey", keyLabel: "OCMKey",
    attribution: "© Thunderforest, data © OpenStreetMap contributors (ODbL)", maxZoom: 22,
  },
  {
    option: "googleStreets", id: "google-street", title: "Google Streets",
    url: "https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}",
    attribution: "© Google", maxZoom: 21,
  },
  {
    option: "googleSatellite", id: "google-satellite", title: "Google Satellite",
    url: "https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}",
    attribution: "© Google", maxZoom: 21,
  },
  {
    option: "googleHybrid", id: "google-hybrid", title: "Google Hybrid",
    url: "https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}",
    attribution: "© Google", maxZoom: 21,
  },
  {
    option: "googleTerrain", id: "google-terrain", title: "Google Terrain",
    url: "https://mt1.google.com/vt/lyrs=p&x={x}&y={y}&z={z}",
    attribution: "© Google", maxZoom: 21,
  },
  {
    option: "bingStreets", id: "bing-road", title: "Bing Streets", unsupported: "Bing Maps は REST メタデータ/quadkey が必要なため base: 行へ変換できません",
  },
  {
    option: "bingSatellite", id: "bing-satellite", title: "Bing Satellite", unsupported: "Bing Maps は REST メタデータ/quadkey が必要なため base: 行へ変換できません",
  },
  {
    option: "bingHybrid", id: "bing-hybrid", title: "Bing Hybrid", unsupported: "Bing Maps は REST メタデータ/quadkey が必要なため base: 行へ変換できません",
  },
  {
    option: "ignStreets", id: "ign-plan", title: "IGN Plan",
    url: "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
    attribution: "© IGN France", maxZoom: 19,
  },
  {
    option: "ignSatellite", id: "ign-photo", title: "IGN Satellite",
    url: "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
    attribution: "© IGN France", maxZoom: 19,
  },
  {
    option: "ignCadastral", id: "ign-cadastral", title: "IGN Cadastre",
    url: "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=CADASTRALPARCELS.PARCELLAIRE_EXPRESS&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
    attribution: "© IGN France", maxZoom: 19,
  },
  {
    option: "ignTerrain", id: "ign-scan", title: "IGN Scan", unsupported: "IGN scan は配信終了/キー条件の確認が必要なため base: 行へ変換しません",
  },
];

function normalizeLizmapStartupBaselayer(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (["empty", "--empty--", "none", "null", "project-background-color"].includes(lower)) return "empty";
  const hit = LIZMAP_EXTERNAL_BASES.find(def => lower === def.id || lower === def.option.toLowerCase());
  return hit?.id || raw;
}

function collectLizmapExternalBases(options, warnings) {
  const entries = [];
  const unsupportedWarnings = new Set();
  for (const def of LIZMAP_EXTERNAL_BASES) {
    if (!lizmapBool(options?.[def.option], false)) continue;
    if (def.unsupported) {
      unsupportedWarnings.add(def.unsupported);
      continue;
    }
    if (def.type === "empty") {
      entries.push({ ...def });
      continue;
    }
    let url = def.url;
    if (def.keyOption) {
      const key = String(options?.[def.keyOption] || "").trim();
      if (!key) {
        warnings.push(`${def.title} は有効ですが ${def.keyLabel} が空のため base: 行へ変換できません`);
        continue;
      }
      url = url.replaceAll("{key}", encodeURIComponent(key));
    }
    entries.push({ ...def, url });
  }
  for (const text of unsupportedWarnings) {
    if (!warnings.includes(text)) warnings.push(text);
  }
  return entries;
}

function normalizeLizmapExternalAccess(raw) {
  if (!raw || typeof raw !== "object") return null;
  const type = String(raw.type || "").trim().toLowerCase();
  const url = String(raw.url || "").trim();
  if (!type || !/^https?:\/\//i.test(url)) return null;
  const numberOrNull = value => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 ? n : null;
  };
  const crs = String(raw.crs || "").trim().toUpperCase();
  const webMercatorCrs = !crs || /^(EPSG:)?(3857|900913)$/.test(crs);
  if (!webMercatorCrs) return { type: "unsupported", rawType: type, url, reason: `CRS ${crs} は Web メルカトル以外のため` };
  if (type === "xyz") {
    return {
      type, url,
      minZoom: numberOrNull(raw.zmin),
      maxZoom: numberOrNull(raw.zmax),
    };
  }
  if ((type === "wms" || type === "wmts") && raw.layers) {
    let endpoint = url;
    try {
      const u = new URL(url);
      // GetCapabilities URL が入っていることがあるため、サービス要求キーは
      // Canvas 側の GetMap/GetTile テンプレート構築へ任せる。key 等の認証
      // パラメータは残す
      u.searchParams.delete("SERVICE");
      u.searchParams.delete("REQUEST");
      u.searchParams.delete("VERSION");
      endpoint = u.href;
    } catch (_) { /* URL コンストラクタで弾けない形式はそのまま使う */ }
    return {
      type, url: endpoint,
      layers: String(raw.layers || "").trim(),
      styles: String(raw.styles || raw.style || "").trim(),
      format: String(raw.format || (type === "wmts" ? "image/png" : "image/png")).trim(),
      tileMatrixSet: String(raw.tileMatrixSet || raw.tilematrixset || "EPSG:3857").trim(),
    };
  }
  return { type: "unsupported", rawType: type, url };
}

function countConfigSection(value) {
  if (!value) return 0;
  if (Array.isArray(value)) return value.length;
  if (typeof value === "object") {
    if (Array.isArray(value.layers)) return value.layers.length;
    if (Array.isArray(value.list)) return value.list.length;
    return Object.keys(value).length;
  }
  return 0;
}

// Lizmap getProjectConfig JSON(.qgs.cfg 相当)を .kasc へ変換する。
// capabilitiesXml を渡すと、レイヤ順・グループ階層・プロジェクトタイトルを
// WMS Capabilities から補正する(無い場合は JSON の挿入順・タイトルなし)。
export async function lizmapConfigToKasc(config, {
  serviceUrl,
  repository = "",
  project = "",
  capabilitiesXml = "",
  qgsXml = "",
  wfsCapabilitiesXml = "",
  vectorMode = "wms",
  wmsVersion = "1.3.0",
  wfsVersion = "1.1.0",
  generatedComment = true,
} = {}) {
  if (!config || typeof config !== "object") throw new Error("Lizmap 設定 JSON が空です");
  if (!serviceUrl) throw new Error("WMS サービス URL が必要です");
  const warnings = [];
  const skipped = [];
  let caps = null;
  let qgsProject = null;
  if (qgsXml) {
    try { qgsProject = extractQgsProject(qgsXml); }
    catch (e) { warnings.push(`.qgs プロジェクト XML の解析に失敗: ${e.message}`); }
  }
  if (capabilitiesXml) {
    try { caps = extractWmsCapabilities(capabilitiesXml); }
    catch (e) { warnings.push(`WMS Capabilities の解析に失敗: ${e.message}`); }
  }
  if (!caps && qgsProject) caps = qgsProject;
  if (!caps) {
    warnings.push("WMS Capabilities / .qgs 未取得のため、グループ階層とグループ初期表示は再現しません");
  }

  let wfsCaps = null;
  const wantsWfsVector = ["wfs", "vector", "vectors"].includes(String(vectorMode || "").toLowerCase());
  if (wfsCapabilitiesXml) {
    try { wfsCaps = extractWfsCapabilities(wfsCapabilitiesXml); }
    catch (e) { warnings.push(`WFS Capabilities の解析に失敗: ${e.message}`); }
  }
  if (!wfsCaps && qgsProject?.wfsFeatureTypes?.length) {
    wfsCaps = {
      serviceTitle: qgsProject.serviceTitle,
      featureTypes: qgsProject.wfsFeatureTypes,
      outputFormats: ["application/vnd.geo+json"],
    };
  }
  if (wantsWfsVector && !wfsCaps) {
    warnings.push("WFS Capabilities / .qgs WFSLayers 未取得のため、ベクターレイヤは WMS 画像へフォールバックします");
  }

  const layersObj = config.layers || {};
  const capByName = new Map();
  for (const entry of caps?.layers || []) {
    if (!capByName.has(entry.name)) capByName.set(entry.name, entry);
  }
  const normalizeFeatureTypeName = value => String(value || "").trim().split(":").pop().toLowerCase();
  const wfsByName = new Map();
  for (const entry of wfsCaps?.featureTypes || []) {
    const keys = new Set([entry.name, normalizeFeatureTypeName(entry.name)]);
    for (const key of keys) {
      const normalized = String(key || "").toLowerCase();
      if (normalized && !wfsByName.has(normalized)) wfsByName.set(normalized, entry);
    }
  }
  const wfsJsonFormat = (wfsCaps?.outputFormats || []).find(x => {
    const lower = String(x).toLowerCase();
    return lower.includes("geo+json") || lower.includes("geojson") || lower.includes("application/json") || lower === "json";
  }) || "application/vnd.geo+json";
  let wfsVectorCount = 0;
  let wfsFallbackCount = 0;

  const cfgItems = Object.entries(layersObj).map(([key, layer], index) => {
    const cap = capByName.get(layer?.name) || capByName.get(key) || capByName.get(layer?.shortname) || null;
    return { key, layer, index, cap };
  }).filter(x => x.layer?.type === "layer");
  cfgItems.sort((a, b) => {
    const ao = a.cap?.order, bo = b.cap?.order;
    if (ao != null && bo != null) return ao - bo;
    if (ao != null) return -1;
    if (bo != null) return 1;
    return a.index - b.index;
  });

  const options = config.options || {};
  const startupRaw = String(options.startupBaselayer || "").trim();
  const startupId = normalizeLizmapStartupBaselayer(startupRaw);
  const externalBases = collectLizmapExternalBases(options, warnings);
  const externalStartupBase = externalBases.find(entry => entry.id === startupId) || null;
  const startupTokens = new Set([startupRaw.toLowerCase(), startupId.toLowerCase()].filter(Boolean));
  const projectBaseItems = cfgItems.filter(({ layer, cap }) => {
    const inBaseLayerGroup = [...(cap?.groupNames || []), ...(cap?.groupTitles || [])]
      .some(g => String(g).trim().toLowerCase() === "baselayers");
    return lizmapBool(layer.baseLayer, false) || inBaseLayerGroup;
  });
  const startupProjectBase = externalStartupBase ? null : (projectBaseItems.find(({ key, layer, cap }) => {
    const candidates = [key, layer?.name, layer?.title, layer?.shortname, cap?.title]
      .filter(Boolean).map(x => String(x).trim().toLowerCase());
    return candidates.some(x => startupTokens.has(x));
  }) || null);
  const knownExternalBase = new Set(["osm-mapnik", "osm-stamen-toner", "osm-cyclemap", "google-street", "google-satellite", "google-hybrid", "google-terrain", "bing-road", "bing-satellite", "bing-hybrid"]);
  const unsupportedExternalTypes = new Set();
  const wmsLines = [];
  const legendLines = [];
  let singleTileCount = 0;
  for (const { key, layer, cap } of cfgItems) {
    const name = String(layer.name || key || "").trim();
    if (!name) { skipped.push(`${key}: WMS 名なし`); continue; }
    const externalAccess = normalizeLizmapExternalAccess(layer.externalAccess);
    const usableExternalAccess = externalAccess && externalAccess.type !== "unsupported" ? externalAccess : null;
    if (externalAccess?.type === "unsupported" && !unsupportedExternalTypes.has(externalAccess.rawType)) {
      unsupportedExternalTypes.add(externalAccess.rawType);
      warnings.push(`externalAccess type=${externalAccess.rawType} は未対応のため Lizmap/QGIS Server 経由の WMS へフォールバックします`);
    }
    // Capabilities を取得できた場合は、そこに無いレイヤの wms: 行を作らない。
    // QGIS Server/Lizmap 側で WMS 公開外のレイヤへ行だけ生成すると
    // 実行時に GetMap エラーとなるため。externalAccess があるレイヤは
    // QGIS Server を通さず直接描画できるためこの制限の対象外とする
    if (!usableExternalAccess && caps && !cap) { skipped.push(`${name}: WMS Capabilities に公開されていません`); continue; }
    const lname = name.toLowerCase();
    if (!usableExternalAccess && knownExternalBase.has(lname) && !lizmapBool(layer.baseLayer, false)) {
      skipped.push(`${name}: Lizmap 外部ベースマップ相当のため WMS 重複読込を省略`);
      continue;
    }
    const geom = String(layer.geometryType || cap?.geometryType || "").toLowerCase();
    const layerType = String(layer.layerType || cap?.layerType || "").toLowerCase();
    if (geom === "none" || geom === "no geometry") { skipped.push(`${name}: 属性テーブル(geometryType=none)`); continue; }
    if (!geom && !finiteExtent(layer.extent) && layerType !== "raster") {
      skipped.push(`${name}: 描画ジオメトリを特定できません`);
      continue;
    }

    // 可視性は葉レイヤ自身の toggled を正とする。Lizmap のグループ toggled は
    // 子へカスケードしない — montpellier デモで Tramway グループ toggled=False
    // でも子の tramway/tramstop(toggled=True)が実際に描画されることを実機確認済み。
    // グループのチェックは Lizmap UI では子の一括切替用であって、初期表示状態は
    // 各レイヤの toggled が決める(写像の忠実度: Lizmap OL の見え方に合わせる)
    let visible = lizmapBool(layer.toggled, true);
    const group = cap?.group || "";
    const titleText = layer.title || cap?.title || name;
    const fullTitle = group ? `${group}/${titleText}` : titleText;
    // Lizmap ではプロジェクトルートの "baselayers" グループ内レイヤも
    // ベースレイヤ選択肢として扱われる。Canvas では排他グループ(//)へ写像する
    const inBaseLayerGroup = [...(cap?.groupNames || []), ...(cap?.groupTitles || [])]
      .some(g => String(g).trim().toLowerCase() === "baselayers");
    const isBase = lizmapBool(layer.baseLayer, false) || inBaseLayerGroup;
    if (isBase && startupId) {
      // Lizmap の startupBaselayer はレイヤツリー側の checked/toggled とは独立した
      // ベースレイヤ選択状態。baselayers グループ内 WMS は排他選択肢なので、
      // 起動時に選ばれる1件だけを on に寄せる
      if (startupId === "empty" || externalStartupBase) visible = false;
      else if (startupProjectBase) visible = startupProjectBase.key === key;
    }
    const lineTitle = isBase
      ? (group ? `${group}//${titleText}` : `Lizmapベースレイヤ//${titleText}`)
      : fullTitle;
    const minScale = meaningfulScale(layer.minScale);
    const maxScale = meaningfulScale(layer.maxScale);
    const opacityRaw = Number(layer.opacity);
    const opacity = Number.isFinite(opacityRaw) ? Math.max(0, Math.min(1, opacityRaw)) : 1;
    if (usableExternalAccess) {
      let externalParts;
      if (usableExternalAccess.type === "xyz") {
        const attribution = /tile\.openstreetmap\.org\//i.test(usableExternalAccess.url)
          ? "© OpenStreetMap contributors"
          : "";
        externalParts = [kascEscape(lineTitle), usableExternalAccess.url, attribution];
        if (usableExternalAccess.minZoom != null) externalParts.push(`minZoom=${usableExternalAccess.minZoom}`);
        if (usableExternalAccess.maxZoom != null) externalParts.push(`maxZoom=${usableExternalAccess.maxZoom}`);
      } else if (usableExternalAccess.type === "wmts") {
        externalParts = [
          kascEscape(lineTitle),
          usableExternalAccess.url,
          `layer=${usableExternalAccess.layers}`,
          `style=${usableExternalAccess.styles || "default"}`,
          `tilematrixset=${usableExternalAccess.tileMatrixSet || "EPSG:3857"}`,
          `format=${usableExternalAccess.format || "image/png"}`,
          // CORS 非対応の OGC サービスでもローカルアプリでは描けるよう、
          // WMS/WMTS タイルは既定で /api/fetch 経由(CDN では自動 direct fallback)
          "proxy=on",
        ];
        if (!lizmapBool(layer.displayInLegend, true)) externalParts.push("list=off");
      } else {
        externalParts = [
          kascEscape(lineTitle),
          usableExternalAccess.url,
          `layers=${usableExternalAccess.layers}`,
          `version=${wmsVersion}`,
          `format=${usableExternalAccess.format || layer.imageFormat || "image/png"}`,
          "transparent=true",
          "proxy=on",
        ];
        if (usableExternalAccess.styles) externalParts.push(`styles=${usableExternalAccess.styles}`);
        if (!lizmapBool(layer.popup, true)) externalParts.push("popup=off");
        if (!lizmapBool(layer.displayInLegend, true)) externalParts.push("list=off");
      }
      if (minScale) externalParts.push(`minScale=${minScale}`);
      if (maxScale) externalParts.push(`maxScale=${maxScale}`);
      externalParts.push(`opacity=${opacity}`);
      externalParts.push(visible ? "on" : "off");
      wmsLines.push(`${usableExternalAccess.type}: ${externalParts.join(" | ")}`);
      continue;
    }

    // WFS モード: Lizmap/QGIS Server が公開するベクター本体を wfs: 行で
    // 取り込む。WMS 画像と違い、Canvas 側で属性検索・属性パネル・3D ドレープ/
    // エンジン固有のベクター描画へ載せられる。QML の完全な見た目は WMS 側が
    // 優位なため、WFS 非公開レイヤは WMS へフォールバックする。
    const canUseWfs = wantsWfsVector
      && !isBase
      && layerType === "vector"
      && geom && geom !== "none" && geom !== "no geometry";
    if (canUseWfs && wfsCaps) {
      const candidates = [layer.name, key, layer.shortname]
        .map(x => String(x || "").toLowerCase()).filter(Boolean);
      const featureType = candidates.map(x => wfsByName.get(x) || wfsByName.get(normalizeFeatureTypeName(x))).find(Boolean);
      if (featureType) {
        const parts = [
          kascEscape(lineTitle),
          serviceUrl,
          `typename=${featureType.name}`,
          `version=${wfsVersion}`,
          `outputformat=${wfsJsonFormat}`,
          "srsname=EPSG:4326",
          // Lizmap は通常 CORS ヘッダを返さない。ローカルアプリ利用時は
          // /api/fetch 経由でベクター取得できるよう proxy=on を既定付与する
          "proxy=on",
        ];
        if (!lizmapBool(layer.displayInLegend, true)) parts.push("list=off");
        if (minScale) parts.push(`minScale=${minScale}`);
        if (maxScale) parts.push(`maxScale=${maxScale}`);
        parts.push(`opacity=${opacity}`);
        parts.push(visible ? "on" : "off");
        wmsLines.push(`wfs: ${parts.join(" | ")}`);
        wfsVectorCount++;
        continue;
      }
      wfsFallbackCount++;
    }
    const parts = [
      `${kascEscape(lineTitle)}`,
      serviceUrl,
      `layers=${name}`,
      `version=${wmsVersion}`,
      `format=${layer.imageFormat || "image/png"}`,
      "transparent=true",
      // Lizmap/QGIS Server は CORS ヘッダを返さない構成が多いため、
      // WMS 画像タイルも WFS と同じくローカル /api/fetch 経由を既定にする
      "proxy=on",
    ];
    const featureInfoFormats = (caps?.featureInfoFormats || []).map(x => String(x).toLowerCase());
    const preferredInfoFormat = [
      "application/geo+json",
      "application/json",
      "application/vnd.geo+json",
      "text/plain",
      "text/html",
      "text/xml",
    ].find(x => featureInfoFormats.includes(x));
    if (preferredInfoFormat) parts.push(`infoformat=${preferredInfoFormat}`);
    const popupAllowed = lizmapBool(layer.popup, true) && (!cap || cap.queryable);
    if (!popupAllowed) parts.push("popup=off");
    if (!lizmapBool(layer.displayInLegend, true)) parts.push("list=off");
    if (minScale) parts.push(`minScale=${minScale}`);
    if (maxScale) parts.push(`maxScale=${maxScale}`);
    parts.push(`opacity=${opacity}`);
    parts.push(visible ? "on" : "off");
    if (lizmapBool(layer.singleTile, false)) singleTileCount++;
    wmsLines.push(`wms: ${parts.join(" | ")}`);
    // 凡例の復元: QGIS Server の GetLegendGraphic は QML シンボルを
    // サーバ側で描いた凡例画像を返すため、Canvas 側でシンボルを再解釈
    // しなくても Lizmap と同じ凡例を提示できる。displayInLegend=False の
    // レイヤは Lizmap でも凡例に出ないため発行しない。
    // 画像は <img> 直読みのため CORS 不要(同一オリジン・CDN いずれでも表示可)
    if (lizmapBool(layer.displayInLegend, true)) {
      try {
        const lu = new URL(serviceUrl);
        lu.searchParams.set("SERVICE", "WMS");
        lu.searchParams.set("VERSION", wmsVersion);
        lu.searchParams.set("REQUEST", "GetLegendGraphic");
        lu.searchParams.set("LAYER", name);
        lu.searchParams.set("FORMAT", "image/png");
        lu.searchParams.set("TRANSPARENT", "true");
        legendLines.push(`legend: ${kascEscape(lineTitle)} | ${lu.href}`);
      } catch (_) { /* URL 構築に失敗した場合は凡例行を省略 */ }
    }
  }
  if (singleTileCount) {
    warnings.push(`singleTile=True の ${singleTileCount} レイヤは Canvas の 256px タイル WMS で近似します(ラベル配置は Lizmap と差が出る場合があります)`);
  }
  if (wantsWfsVector) {
    if (wfsVectorCount) {
      warnings.push(`WFS ベクター取り込み ${wfsVectorCount} レイヤ: 属性検索・属性パネル・各エンジンのベクター描画へ連携しますが、QML シンボル完全再現は WMS モード側が優位です`);
    }
    if (wfsFallbackCount) {
      warnings.push(`WFS Capabilities に公開されていないベクター ${wfsFallbackCount} レイヤは WMS 画像へフォールバックしました`);
    }
  }

  const title = caps?.serviceTitle || caps?.rootTitle || options.title || project || repository || "Lizmap project";
  const lines = [];
  if (generatedComment) {
    lines.push(`# Lizmap import: ${kascEscape(repository)} / ${kascEscape(project)}`);
    lines.push(`# source: ${kascEscape(serviceUrl)}`);
  }
  lines.push(`title: ${kascEscape(title)}`);
  // Canvas 上で描画した場合でも、認証・ユーザー管理・QGIS Server/PostGIS
  // を含む正本の Lizmap 画面へ戻れる導線を .kasc に残す。link: 行は
  // ポータルカードとしても使えるが、各エンジンのベースマップコントロールは
  // name=Lizmap を検出して専用ボタンへも反映する
  const mapUrl = buildLizmapMapUrl(serviceUrl);
  lines.push(`link: Lizmap | url=${kascEscape(mapUrl)} | desc=Lizmap プロジェクトを開く`);
  const abstract = kascEscape(caps?.serviceAbstract || "");
  if (abstract) lines.push(`info: ${abstract}`);

  const nonEmptyExternalBases = externalBases.filter(entry => entry.type !== "empty" && entry.url);
  const startupHandled = !startupRaw || startupId === "empty" || !!externalStartupBase || !!startupProjectBase;
  if (startupRaw && !startupHandled) {
    warnings.push(`startupBaselayer=${startupRaw} に対応するベースレイヤを特定できないため、利用可能なベースマップへフォールバックします`);
  }
  // 起動ベースレイヤが empty/project-background-color、または baselayers
  // グループ内 WMS のときは XYZ ベースマップを最初は無しにする。base: 行は
  // 引き続き出すため、ユーザーは Canvas のベースマップ選択から切替できる
  const emptyBaseEnabled = externalBases.some(entry => entry.type === "empty");
  const noStartupAndEmptyDefault = !startupRaw && emptyBaseEnabled;
  if (startupId === "empty" || startupProjectBase || noStartupAndEmptyDefault || (!nonEmptyExternalBases.length && emptyBaseEnabled)) {
    lines.push("base: ベースマップなし | none");
  }
  const startupTileBase = externalStartupBase?.url ? externalStartupBase : null;
  const orderedExternalBases = startupTileBase
    ? [startupTileBase, ...nonEmptyExternalBases.filter(entry => entry.id !== startupTileBase.id)]
    : nonEmptyExternalBases;
  for (const entry of orderedExternalBases) {
    const parts = [kascEscape(entry.title), entry.url, kascEscape(entry.attribution || "")];
    if (Number.isInteger(entry.minZoom)) parts.push(`minZoom=${entry.minZoom}`);
    if (Number.isInteger(entry.maxZoom)) parts.push(`maxZoom=${entry.maxZoom}`);
    lines.push(`base: ${parts.join(" | ")}`);
  }

  const bboxValues = Array.isArray(options.bbox) ? options.bbox.map(Number) : null;
  const extent = finiteExtent(options.initialExtent) || finiteExtent(bboxValues);
  const projection = options.projection || {};
  let cameraExtent = null;
  if (extent) {
    cameraExtent = await transformExtentToWgs84(extent, projection.ref, projection.proj4);
    if (!cameraExtent) warnings.push(`initialExtent の CRS(${projection.ref || "不明"})を変換できなかったため cam: 行を省略しました`);
  }
  const cam = cameraExtent ? cameraFromExtent(cameraExtent) : null;
  if (cam) lines.push(`cam: Lizmap初期範囲|${cam.latitude.toFixed(7)}|${cam.longitude.toFixed(7)}|h=${cam.height}|p=-90`);
  lines.push(...wmsLines);
  if (legendLines.length) lines.push(...legendLines);

  // ベクター属性を必要とする Lizmap 機能は、WMS 画像だけでは再現できない。
  // 通常空の layouts/relations はノイズにしない
  const unsupported = [
    ["locateByLayer", "locateByLayer(検索)"],
    ["attributeLayers", "attributeLayers(属性テーブル)"],
    ["tooltipLayers", "tooltipLayers(ホバー属性)"],
    ["editionLayers", "editionLayers(編集)"],
    ["datavizLayers", "datavizLayers(グラフ)"],
    ["timemanagerLayers", "timemanagerLayers(時系列)"],
    ["loginFilteredLayers", "loginFilteredLayers(ログインフィルタ)"],
    ["formFilterLayers", "formFilterLayers(フォームフィルタ)"],
    ["atlas", "atlas(地物巡回)"],
  ];
  const vectorBackedKeys = new Set(["locateByLayer", "attributeLayers", "tooltipLayers"]);
  const activeEntries = unsupported.filter(([key]) => countConfigSection(config[key]) > 0);
  const vectorCovered = wfsVectorCount
    ? activeEntries.filter(([key]) => vectorBackedKeys.has(key)).map(([, label]) => label)
    : [];
  const active = activeEntries.filter(([key]) => !vectorBackedKeys.has(key) || !wfsVectorCount).map(([, label]) => label);
  if (vectorCovered.length) {
    warnings.push(`WFS ベクター取込レイヤでは ${vectorCovered.join("・")} を Canvas の汎用検索・属性表示・ポップアップで代替します(Lizmap 固有 UI の完全再現ではありません)`);
  }
  if (active.length) warnings.push(`Canvas 変換では未反映: ${active.join("・")} (WFS/ベクター連携の拡張余地)`);

  return {
    text: `${lines.join("\n")}\n`,
    layersText: `${[...wmsLines, ...legendLines].join("\n")}\n`,
    warnings,
    skipped,
    layerCount: wmsLines.length,
    title,
    serviceUrl,
    mapUrl,
    capabilities: caps ? { serviceTitle: caps.serviceTitle, layerCount: caps.layers.length } : null,
    wfsCapabilities: wfsCaps ? { serviceTitle: wfsCaps.serviceTitle, featureTypeCount: wfsCaps.featureTypes.length } : null,
    wfsVectorCount,
  };
}
