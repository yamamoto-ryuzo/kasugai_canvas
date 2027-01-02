// Lizmap プロジェクト取り込み UI（エンジン非依存）
//
// shared/lizmap.js の変換結果をインスペクタへ適用する共通 UI。
// 全エンジンの設定/管理画面にある LIZMAP タブから使う。
// UI は安定した id を持つ通常の
// input/select/button/textarea で構成し、AI の汎用 UI ブリッジから操作できる。

import {
  normalizeLizmapInput,
  buildGetProjectConfigUrl,
  buildWmsCapabilitiesUrl,
  buildWfsCapabilitiesUrl,
  buildLizmapMapUrl,
  lizmapConfigToKasc,
  parseLizmapConfig,
} from "./lizmap.js";
import { fetchRemoteAuth, registerUrlCredentials } from "./remote-auth.js";
import {
  detectBackend,
  getBackendCapabilities,
  isBackendAlive,
  isBackendCapabilitiesResolved,
} from "./backend.js";

let styleInstalled = false;
function installStyle() {
  if (styleInstalled) return;
  styleInstalled = true;
  const css = document.createElement("style");
  css.id = "lizmap-import-shared-style";
  css.textContent = `
.lizmap-import-box{display:flex;flex-direction:column;gap:6px;font-size:13px;min-width:0;}
.lizmap-import-box[hidden]{display:none;}
.lizmap-import-box label{display:flex;flex-direction:column;gap:2px;font-size:12px;color:#4a5a65;min-width:0;}
.lizmap-import-box input[type=text],.lizmap-import-box select,.lizmap-import-box textarea{width:100%;box-sizing:border-box;padding:4px;border:1px solid #cbd9de;border-radius:4px;font:inherit;min-width:0;}
.lizmap-import-box .lz-row{display:flex;gap:6px;align-items:end;flex-wrap:wrap;min-width:0;}
.lizmap-import-box .lz-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:6px;align-items:end;}
.lizmap-import-box .lz-row label{flex:1 1 110px;}
.lizmap-import-box button{padding:5px 9px;border:1px solid #9db8c0;border-radius:4px;background:#eef6f8;cursor:pointer;}
.lizmap-import-box button:disabled{opacity:.55;cursor:wait;}
.lizmap-import-box textarea{min-height:150px;font-family:ui-monospace,Consolas,monospace;font-size:11px;white-space:pre;overflow-x:hidden;overflow-wrap:anywhere;}
.lizmap-import-box .hint{font-size:11px;color:#667986;line-height:1.35;overflow-wrap:anywhere;}
.lizmap-import-box .deployment{padding:8px;border:1px solid #cbd9de;border-radius:6px;background:#f2f7f5;line-height:1.4;}
.lizmap-import-box .deployment strong{display:block;color:#31564f;margin-bottom:3px;}
.lizmap-import-box .deployment p{margin:3px 0;font-size:11px;color:#4a5a65;}
.lizmap-import-box .deployment ul{margin:3px 0 0 18px;}
.lizmap-import-box .status{font-size:12px;min-height:1.2em;overflow-wrap:anywhere;}
.lizmap-import-box .error{color:#a82020;}
.lizmap-import-box details{font-size:11px;color:#667986;}
.lizmap-import-box ul{margin:4px 0 0 18px;padding:0;}
.lizmap-import-shared-host{margin:6px 0;padding:8px;border:1px solid #dbe4e8;border-radius:6px;background:rgba(248,252,253,.86);overflow-x:hidden;}
.lizmap-settings-tabs{display:flex;flex-wrap:wrap;gap:3px;margin:3px 0;}
.lizmap-settings-tabs .tab{min-height:26px;padding:4px 7px;border:0;border-radius:4px 4px 0 0;background:rgba(49,86,79,.07);cursor:pointer;}
.lizmap-settings-tabs .tab.active{background:rgba(49,86,79,.16);color:#31564f;font-weight:700;}
.lizmap-settings-pane{padding:8px;overflow:auto;min-height:180px;box-sizing:border-box;}
#lizmap-import-toggle[aria-expanded="true"]{outline:2px solid rgba(70,130,180,.35);}
`;
  document.head.appendChild(css);
}

function field(labelText, input) {
  const label = document.createElement("label");
  label.textContent = labelText;
  label.appendChild(input);
  return label;
}

function textInput(id, placeholder, value = "") {
  const input = document.createElement("input");
  input.type = "text";
  input.id = id;
  input.placeholder = placeholder;
  input.value = value;
  return input;
}

// AI/プラグインからの直接呼び出し用に、文字列 URL とオブジェクト引数の両方を
// 受け付ける。返す公開結果へ元 URL を載せないのは、URL userinfo に含まれる
// 資格情報を AI コンテキストやログへ漏らさないためである。
function normalizeLizmapCallArgs(input, options = {}) {
  const source = input && typeof input === "object"
    ? { ...input, ...options }
    : { ...options, url: input };
  const vectorModeRaw = String(source.vectorMode || "").toLowerCase();
  return {
    url: String(source.url ?? source.input ?? source.href ?? source.serviceUrl ?? source.service ?? "").trim(),
    repository: String(source.repository ?? "").trim(),
    project: String(source.project ?? "").trim(),
    vectorMode: ["wfs", "vector", "vectors"].includes(vectorModeRaw) ? "wfs" : "wms",
    capabilities: source.capabilities !== false,
    mode: source.mode === "append" ? "append" : "replace",
    config: source.config && typeof source.config === "object" ? source.config : null,
    configJson: String(source.configJson ?? source.cfgJson ?? source.qgsCfg ?? "").trim(),
    qgsXml: String(source.qgsXml ?? source.projectXml ?? "").trim(),
  };
}

function lizmapDeploymentInfo() {
  const resolved = isBackendCapabilitiesResolved();
  const caps = getBackendCapabilities();
  const features = Array.isArray(caps?.features) ? caps.features.slice() : [];
  if (!resolved) {
    return {
      mode: "detecting",
      label: "Canvas サーバー機能を確認中",
      tier: null,
      features,
      wfsProxy: false,
      wmsWmtsProxy: false,
      wmsWmtsDirectCorsRequired: true,
    };
  }
  if (!caps) {
    if (isBackendAlive()) {
      return {
        mode: "server-limited",
        label: "Canvas サーバー接続中（能力情報なし）",
        tier: null,
        features,
        backendAlive: true,
        wfsProxy: false,
        wmsWmtsProxy: false,
        wmsWmtsDirectCorsRequired: true,
      };
    }
    return {
      mode: "serverless",
      label: "サーバーレス配信（CDN / 静的ホスト）",
      tier: null,
      features,
      wfsProxy: false,
      wmsWmtsProxy: false,
      wmsWmtsDirectCorsRequired: true,
    };
  }
  return {
    mode: "server",
    label: `Canvas サーバー機能付き（${caps.tier || "backend"}）`,
    tier: caps.tier || null,
    features,
    backendAlive: isBackendAlive(),
    wfsProxy: features.includes("fetchProxy"),
    wmsWmtsProxy: features.includes("fetchProxy"),
    wmsWmtsDirectCorsRequired: !features.includes("fetchProxy"),
  };
}

function deploymentFeatureLabels(features) {
  const labels = {
    fetchProxy: "外部サービス中継（/api/fetch）",
    fetchRange: "Range / HEAD 中継",
    aiProxy: "内蔵AI API中継",
    mcpProxy: "外部MCP中継",
    reinfolibProxy: "不動産情報ライブラリ中継",
    pluginWrite: "プラグイン保存",
    fileWrite: "canvas_data 保存",
    projectWrite: "外部プロジェクト登録",
    cloudRclone: "クラウドストレージ連携",
    localFileRead: "ローカルGISデータ読込",
    canvasMcp: "Canvas MCP",
    update: "アプリ更新",
    shutdown: "アプリ終了API",
  };
  return features.map(feature => labels[feature] || feature);
}

// Lizmap プロジェクトを fetch して .kasc 変換結果まで返す共通処理。
// 設定タブ UI・kasugaiApi・AI チャットツールの3経路で同じ変換を使う。
export async function convertLizmapProject(input, options = {}) {
  const args = normalizeLizmapCallArgs(input, options);
  const onStatus = typeof options.onStatus === "function" ? options.onStatus : null;

  // ローカル .qgs.cfg は URL 正規化より先に読む。Lizmap Plugin 4.x の
  // metadata.instance_target_url / instance_target_repository があれば、
  // プラグイン出力だけからサービス URL を復元できる。
  let config;
  let configSource = "getProjectConfig";
  if (args.config || args.configJson) {
    onStatus?.(".qgs.cfg を読み込み中…");
    config = parseLizmapConfig(args.config || args.configJson);
    configSource = "qgs.cfg";
  }

  const metadata = config?.metadata && typeof config.metadata === "object" ? config.metadata : {};
  const inferredUrl = args.url || String(metadata.instance_target_url || "").trim();
  if (!inferredUrl) {
    throw new Error("Lizmap URL がありません(.qgs.cfg に instance_target_url も無いため、URL を指定してください)");
  }
  const cleanedInput = registerUrlCredentials(inferredUrl);
  const norm = normalizeLizmapInput(cleanedInput, {
    repository: args.repository || String(metadata.instance_target_repository || "").trim(),
    project: args.project,
  });

  if (!config) {
    onStatus?.("getProjectConfig を取得中…");
    const configUrl = buildGetProjectConfigUrl(norm.serviceUrl);
    const configRes = await fetchRemoteAuth(configUrl);
    if (!configRes.ok) throw new Error(`getProjectConfig HTTP ${configRes.status}`);
    config = await configRes.json();
  }

  let capabilitiesXml = "";
  if (args.capabilities) {
    onStatus?.("WMS GetCapabilities を取得中…");
    try {
      const capRes = await fetchRemoteAuth(buildWmsCapabilitiesUrl(norm.serviceUrl));
      if (capRes.ok) capabilitiesXml = await capRes.text();
    } catch (_) { /* 後段で警告として出す */ }
  }

  let wfsCapabilitiesXml = "";
  if (args.vectorMode === "wfs") {
    onStatus?.("WFS GetCapabilities を取得中…");
    try {
      const wfsRes = await fetchRemoteAuth(buildWfsCapabilitiesUrl(norm.serviceUrl));
      if (wfsRes.ok) wfsCapabilitiesXml = await wfsRes.text();
    } catch (_) { /* 後段で警告として出す */ }
  }

  onStatus?.(".kasc へ変換中…");
  const result = await lizmapConfigToKasc(config, {
    serviceUrl: norm.serviceUrl,
    repository: norm.repository,
    project: norm.project,
    capabilitiesXml,
    qgsXml: args.qgsXml,
    wfsCapabilitiesXml,
    vectorMode: args.vectorMode,
  });
  if (args.capabilities && !capabilitiesXml && !args.qgsXml) {
    result.warnings.unshift("WMS GetCapabilities を取得できなかったため、グループ階層とプロジェクトタイトルは省略されます");
  }
  if (args.vectorMode === "wfs" && !wfsCapabilitiesXml && !args.qgsXml) {
    result.warnings.unshift("WFS GetCapabilities を取得できなかったため、ベクターレイヤはWMSへフォールバックします");
  }
  return { args, norm, result, configSource };
}

function serializeLizmapConversion(converted, { includeText = true } = {}) {
  const { args, norm, result, configSource } = converted;
  const out = {
    ok: true,
    configSource: configSource || "getProjectConfig",
    normalized: {
      serviceUrl: norm.serviceUrl,
      repository: norm.repository,
      project: norm.project,
      mapUrl: result.mapUrl || buildLizmapMapUrl(norm.serviceUrl),
    },
    options: {
      vectorMode: args.vectorMode,
      capabilities: args.capabilities,
    },
    title: result.title,
    layerCount: result.layerCount,
    wfsVectorCount: result.wfsVectorCount,
    warnings: result.warnings || [],
    skipped: result.skipped || [],
    capabilities: result.capabilities || null,
    wfsCapabilities: result.wfsCapabilities || null,
  };
  if (includeText) {
    out.text = result.text;
    out.layersText = result.layersText;
  }
  return out;
}

function currentInspectorText(api) {
  return api?.getInspectorText?.() ?? document.querySelector("#inspector-input")?.value ?? "";
}

export function findLizmapLinkInKasc(text) {
  for (const line of String(text || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.toLowerCase().startsWith("link:")) continue;
    const parts = trimmed.slice(trimmed.indexOf(":") + 1).split("|").map(part => part.trim());
    const name = parts[0] || "";
    if (name !== "Lizmap") continue;
    const urlPart = parts.slice(1).find(part => part.startsWith("url="));
    return {
      line: trimmed,
      url: urlPart ? urlPart.slice(4).trim() : "",
      description: (parts.slice(1).find(part => part.startsWith("desc=")) || "").slice(5).trim(),
    };
  }
  return null;
}

// kasugaiApi へ Lizmap 操作面を直接追加する。AI は DOM の安定 id に依存せず、
// 変換・適用・状態確認を runCode/プラグイン/外部エージェントから呼べる。
export function installLizmapApi(api, { engine = "" } = {}) {
  if (!api || typeof api.lizmapConvert === "function") return api;

  api.lizmapNormalize = (input, options = {}) => {
    const args = normalizeLizmapCallArgs(input, options);
    const cleanedInput = registerUrlCredentials(args.url);
    const norm = normalizeLizmapInput(cleanedInput, {
      repository: args.repository,
      project: args.project,
    });
    return {
      serviceUrl: norm.serviceUrl,
      repository: norm.repository,
      project: norm.project,
      mapUrl: buildLizmapMapUrl(norm.serviceUrl),
      vectorMode: args.vectorMode,
      capabilities: args.capabilities,
    };
  };

  api.lizmapConvert = async (input, options = {}) => {
    const converted = await convertLizmapProject(input, options);
    return serializeLizmapConversion(converted, { includeText: true });
  };

  api.lizmapApply = async (input, options = {}) => {
    const converted = await convertLizmapProject(input, options);
    const { args, result } = converted;
    let text = result.text;
    if (args.mode === "append") {
      const current = currentInspectorText(api);
      text = `${current.replace(/\s*$/, "")}\n\n# Lizmap import layers\n${result.layersText}`;
    }
    if (typeof api.applyInspector !== "function") {
      throw new Error("このエンジンではインスペクタ適用 API を利用できません");
    }
    const applied = await Promise.resolve(api.applyInspector(text));
    if (applied === false) throw new Error("インスペクタ適用に失敗しました");
    // 取り込みはプロジェクト切替なので、表示位置もプロジェクトの初期範囲
    // (先頭 cam: プリセット)へ合わせる。カメラ適用は最善努力で、
    // プリセット登録の非同期タイミングを考慮して一拍置いてから実行する
    setTimeout(() => {
      try {
        const presets = api.listCameraPresets?.() || [];
        if (presets.length && typeof api.flyToPreset === "function") {
          api.flyToPreset(presets[0]);
        }
      } catch (_) { /* カメラ移動失敗は無視(表示内容は正しい) */ }
    }, 300);
    return {
      ...serializeLizmapConversion(converted, { includeText: false }),
      applied: true,
      mode: args.mode,
      appliedTextLength: text.length,
    };
  };

  api.lizmapOpen = (input, options = {}) => {
    const norm = api.lizmapNormalize(input, options);
    const opened = window.open(norm.mapUrl, "_blank", "noopener");
    return { ok: true, url: norm.mapUrl, opened: !!opened };
  };

  api.lizmapStatus = () => {
    const text = currentInspectorText(api);
    const link = findLizmapLinkInKasc(text);
    const button = document.getElementById("basemap-lizmap");
    const image = button?.querySelector("img") || null;
    const caps = getBackendCapabilities();
    return {
      ok: true,
      engine,
      runtime: {
        href: location.href,
        origin: location.origin,
        port: location.port || (location.protocol === "https:" ? "443" : "80"),
        projectId: api.getProjectId?.() || null,
      },
      api: {
        lizmapNormalize: true,
        lizmapConvert: true,
        lizmapApply: true,
        lizmapOpen: true,
        lizmapStatus: true,
      },
      ui: {
        settingsTab: !!document.querySelector("[data-lizmap-settings-tab]"),
        settingsPane: !!document.querySelector(".lizmap-settings-pane"),
        qgsCfgFileInput: !!document.querySelector('[id$="-qgs-cfg"]'),
        qgsProjectFileInput: !!document.querySelector('[id$="-qgs-project"]'),
      },
      inspectorLink: link,
      basemapButton: button ? {
        present: true,
        url: button.dataset.url || "",
        beforeSelect: button.nextElementSibling?.id || "",
        imageLoaded: !!image && image.complete && image.naturalWidth > 0,
      } : { present: false },
      backend: {
        alive: isBackendAlive(),
        capabilitiesResolved: !!caps,
        tier: caps?.tier || null,
        features: Array.isArray(caps?.features) ? caps.features.slice() : [],
      },
      deployment: lizmapDeploymentInfo(),
    };
  };
  bootLizmapFromUrl(api, engine);
  return api;
}

// ---- ?lizmap= ブートパラメータ ----------------------------------------------
// Canvas を `?lizmap=<urlencoded Lizmap URL>` で起動したとき、getProjectConfig
// → .kasc 変換を自動実行しその Lizmap プロジェクトを直接開く。
// installLizmapApi は全6エンジンで起動時に走るため、この統合点で実装すれば
// エンジンごとの個別対応は不要。詳細仕様は docs/use/ boot パラメータ章を参照。
//
// 優先順位: `?kasc=` / `?project=` が明示されている場合はそちらを優先し、
// ?lizmap= は適用しない(プロジェクトソースの二重指定を防ぐ)。
// オプション: `lizmap-vector=wfs` でベクターを WFS 取得モードにする。
//
// 適用タイミング: エンジンの初期プロジェクト読込が inspector を埋めるまで
// 待ってから重ねて適用する。逆順だと初期プロジェクトの適用に上書きされて
// 負けるため。待機は最大 20 秒で打ち切り、空プロジェクト環境でも適用する。
function bootLizmapFromUrl(api, engine) {
  let params;
  try { params = new URLSearchParams(window.location.search); } catch (_) { return; }
  const raw = params.get("lizmap");
  if (!raw || !String(raw).trim()) return;
  if (params.get("kasc") || params.get("project")) {
    console.info("[lizmap-boot] ?kasc=/?project= が指定されているため ?lizmap= は適用しません(明示プロジェクト優先)");
    return;
  }
  const vectorMode = /^(wfs|vector|vectors)$/i.test(String(params.get("lizmap-vector") || "")) ? "wfs" : "wms";

  // 起動ベール: ?lizmap= 起動では初期プロジェクト(東京デモ)が一瞬表示される
  // のを防ぐため、適用が終わるまで画面全体を覆う。エンジンが初期プロジェクト
  // 読込をスキップする場合(window.__kasugaiLizmapSkipsInitial)は読込自体も
  // 走らないが、スキップ未対応エンジンでも表示上は Tokyo を見せない
  const veil = document.createElement("div");
  veil.id = "lizmap-boot-veil";
  veil.style.cssText =
    "position:fixed;inset:0;z-index:99999;background:#f4f7f8;display:flex;" +
    "align-items:center;justify-content:center;flex-direction:column;gap:10px;" +
    "font:14px/1.5 system-ui,sans-serif;color:#37505c;";
  veil.innerHTML =
    '<div style="font-size:15px;font-weight:600;">KASUGAI Canvas</div>' +
    '<div>Lizmap プロジェクトを読み込んでいます…</div>';
  (document.body || document.documentElement).appendChild(veil);
  const removeVeil = () => { veil.style.opacity = "0"; veil.style.transition = "opacity .4s"; setTimeout(() => veil.remove(), 450); };

  (async () => {
    if (window.__kasugaiLizmapSkipsInitial) {
      // エンジンが初期プロジェクト読込をスキップする場合は inspector への
      // 競合書込みが存在しないため、安定待ちなしで即時適用できる
      await new Promise(r => setTimeout(r, 300));
    } else {
      // 初期プロジェクト読込の完了を「inspector テキストが 1.5 秒間変化しない」
      // ことで検出する。単純な非空待ちだと、初期パイプラインが複数回
      // applyInspector するエンジンで後続適用に上書き負けするため。
      // テキストが最後に変化してから STABLE_MS 経過したら安定とみなす。
      const STABLE_MS = 1500;
      const deadline = Date.now() + 20000;
      let lastText = null;
      let lastChange = Date.now();
      while (Date.now() < deadline) {
        const cur = String(api.getInspectorText?.() ?? document.querySelector("#inspector-input")?.value ?? "");
        if (cur !== lastText) { lastText = cur; lastChange = Date.now(); }
        if (cur.trim() && Date.now() - lastChange >= STABLE_MS) break;
        await new Promise(r => setTimeout(r, 250));
      }
      // 初期適用のレイヤ構築(非同期の後処理)と競合しにくいよう僅かに待つ
      await new Promise(r => setTimeout(r, 400));
    }
    try {
      const out = await api.lizmapApply(raw, { vectorMode });
      console.log(`[lizmap-boot] ${engine || "engine"}: applied "${out.title}" (${out.layerCount} layers)`, out.warnings || []);
      // カメラの flyTo 完了を待たずにベールを開ける(飛行中の描画は正しい
      // プロジェクトなので見せてよい)。僅かに遅らせレイヤ構築の山を避ける
      setTimeout(removeVeil, 1200);
    } catch (error) {
      console.warn(`[lizmap-boot] ${engine || "engine"}: 適用に失敗しました`, error);
      veil.innerHTML = '<div style="color:#a33;">Lizmap プロジェクトの読み込みに失敗しました。コンソールを確認してください。</div>';
      setTimeout(removeVeil, 4000);
    }
  })();
}

export function mountLizmapImportUI(container, api, {
  manifest = null,
  idPrefix = "lizmap-import",
} = {}) {
  if (!container) throw new Error("Lizmap UI container がありません");
  installStyle();
  container.classList.add("lizmap-import-box");
  const id = name => `${idPrefix}-${name}`;

  const url = textInput(id("url"), "https://example.jp/lizmap/index.php/view/map?repository=…&project=…", manifest?.options?.url || "");
  const repo = textInput(id("repository"), "repository", manifest?.options?.repository || "");
  const project = textInput(id("project"), "project", manifest?.options?.project || "");
  const mode = document.createElement("select");
  mode.id = id("mode");
  mode.innerHTML = `
    <option value="replace">現在のインスペクタを置き換え</option>
    <option value="append">既存のインスペクタへレイヤ追加</option>`;
  if (manifest?.options?.mode === "append") mode.value = "append";

  const vectorMode = document.createElement("select");
  vectorMode.id = id("vector-mode");
  vectorMode.innerHTML = `
    <option value="wms">WMS描画優位（QMLをサーバ再現）</option>
    <option value="wfs">WFSベクター優位（属性・検索・3D）</option>`;
  if (["wfs", "vector", "vectors"].includes(String(manifest?.options?.vectorMode || "").toLowerCase())) vectorMode.value = "wfs";

  const capsLabel = document.createElement("label");
  capsLabel.style.flexDirection = "row";
  capsLabel.style.alignItems = "center";
  const caps = document.createElement("input");
  caps.type = "checkbox";
  caps.id = id("capabilities");
  caps.checked = manifest?.options?.capabilities !== false;
  capsLabel.append(caps, document.createTextNode(" GetCapabilities からタイトル・グループ・順序も取得"));

  const cfgFile = document.createElement("input");
  cfgFile.type = "file";
  cfgFile.id = id("qgs-cfg");
  cfgFile.accept = ".cfg,.qgs.cfg,application/json";
  const qgsFile = document.createElement("input");
  qgsFile.type = "file";
  qgsFile.id = id("qgs-project");
  qgsFile.accept = ".qgs,.xml,application/xml,text/xml";

  const row = document.createElement("div");
  row.className = "lz-row";
  row.append(field("Lizmap 地図/サービス URL（.qgs.cfg の metadata から推定可）", url));
  container.appendChild(row);
  const row2 = document.createElement("div");
  row2.className = "lz-row lz-grid";
  row2.append(
    field("repository(URLに無い場合)", repo),
    field("project(URLに無い場合)", project),
    field("適用方法", mode),
    field("取り込み方式", vectorMode),
  );
  container.appendChild(row2);
  container.appendChild(capsLabel);
  container.appendChild(field("Lizmapプラグイン出力 .qgs.cfg（任意）", cfgFile));
  container.appendChild(field("QGISプロジェクト .qgs（任意・グループ/順序/タイトル/WFS公開）", qgsFile));

  const buttons = document.createElement("div");
  buttons.className = "lz-row";
  const previewButton = document.createElement("button");
  previewButton.type = "button";
  previewButton.id = id("preview-button");
  previewButton.textContent = "変換プレビュー";
  const applyButton = document.createElement("button");
  applyButton.type = "button";
  applyButton.id = id("apply");
  applyButton.textContent = "Lizmapプロジェクトを取り込み";
  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.id = id("open-lizmap");
  openButton.textContent = "Lizmapを開く / ログイン";
  buttons.append(previewButton, applyButton, openButton);
  container.appendChild(buttons);

  const status = document.createElement("div");
  status.id = id("status");
  status.className = "status";
  status.setAttribute("aria-live", "polite");
  container.appendChild(status);

  const detail = document.createElement("details");
  detail.id = id("warnings");
  detail.hidden = true;
  container.appendChild(detail);

  const preview = document.createElement("textarea");
  preview.id = id("preview");
  preview.readOnly = true;
  preview.placeholder = "変換された .kasc 行がここに表示されます";
  container.appendChild(preview);

  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "WMSはQGIS Server側のQML描画、WFSは属性・検索・エンジン別ベクター描画/3Dに使います。.qgs.cfg/.qgs からの設定写像はサーバーレス配信とサーバー機能付き配信の両方で共通です。下の配信モード表示は実際に検出したCanvasバックエンドの能力に基づき、Lizmapの認証・ユーザー管理・PostGISとは別の機能として表示します。Lizmapのログイン画面は「Lizmapを開く / ログイン」から利用できます。ブラウザーセッションの共有にはLizmap内埋込/同一ドメイン配信、または同一認証基盤が必要です。";
  container.appendChild(hint);

  const deployment = document.createElement("section");
  deployment.className = "deployment";
  deployment.dataset.lizmapDeployment = "1";
  const deploymentTitle = document.createElement("strong");
  const deploymentDetails = document.createElement("p");
  const deploymentFeatures = document.createElement("ul");
  deployment.append(deploymentTitle, deploymentDetails, deploymentFeatures);
  container.appendChild(deployment);

  const renderDeployment = () => {
    const info = lizmapDeploymentInfo();
    deploymentTitle.textContent = info.label;
    deploymentFeatures.replaceChildren();
    if (info.mode === "detecting") {
      deploymentDetails.textContent = "配信元と接続中のCanvasサーバーを確認しています。";
    } else if (info.mode === "serverless") {
      deploymentDetails.textContent = "ブラウザーだけで動作します。LizmapのWMS/WMTS/WFSへ直接接続するため、各サービス側のCORS許可が必要です。Canvas側のAPI中継・保存APIは利用できません。";
    } else if (info.mode === "server-limited") {
      deploymentDetails.textContent = "Canvasサーバーには接続していますが、/api/capabilities が利用できないためサーバー機能を有効化できません。OGCサービスは直接接続となりCORS許可が必要です。";
    } else {
      const vectorNote = info.wfsProxy
        ? "WFS等のJSON取得は通知されたAPI中継機能を利用できます。"
        : "OGCサービスは直接接続となり、CORS許可が必要です。";
      const imageNote = info.wmsWmtsProxy
        ? "proxy=on のWMS/WMTS画像タイル・GetFeatureInfo・凡例画像も /api/fetch 経由で取得できます(Lizmap取込行は既定 proxy=on・proxy=off/未指定は直接接続)。"
        : "WMS/WMTS画像タイルは直接接続のためCORS許可が必要です。";
      deploymentDetails.textContent = `${vectorNote} ${imageNote}${info.backendAlive ? " Canvasサーバー稼働中。" : ""}`;
      deploymentFeatureLabels(info.features).forEach(label => {
        const item = document.createElement("li");
        item.textContent = label;
        deploymentFeatures.appendChild(item);
      });
      if (!info.features.length) {
        const item = document.createElement("li");
        item.textContent = "利用可能なAPI機能は通知されていません";
        deploymentFeatures.appendChild(item);
      }
    }
    deployment.dataset.mode = info.mode;
  };
  renderDeployment();
  if (!isBackendCapabilitiesResolved()) {
    void detectBackend().then(renderDeployment).catch(renderDeployment);
  }

  const setStatus = (message, isError = false) => {
    status.textContent = message;
    status.classList.toggle("error", !!isError);
  };
  const setBusy = busy => {
    previewButton.disabled = busy;
    applyButton.disabled = busy;
  };
  const showNotes = result => {
    const notes = [
      ...(result.warnings || []).map(x => `注意: ${x}`),
      ...(result.skipped || []).map(x => `省略: ${x}`),
    ];
    detail.hidden = !notes.length;
    detail.innerHTML = notes.length
      ? `<summary>変換メモ ${notes.length}件</summary><ul>${notes.map(() => "<li></li>").join("")}</ul>`
      : "";
    if (notes.length) {
      detail.querySelectorAll("li").forEach((li, i) => { li.textContent = notes[i]; });
    }
  };

  async function fetchAndConvert() {
    setBusy(true);
    try {
      const cfgFileInput = cfgFile.files && cfgFile.files[0] ? cfgFile.files[0] : null;
      const configJson = cfgFileInput ? await cfgFileInput.text() : "";
      const qgsFileInput = qgsFile.files && qgsFile.files[0] ? qgsFile.files[0] : null;
      const qgsXml = qgsFileInput ? await qgsFileInput.text() : "";
      const fileProject = cfgFileInput
        ? cfgFileInput.name.replace(/\.qgs\.cfg$/i, "").replace(/\.cfg$/i, "")
        : "";
      const converted = await convertLizmapProject({
        url: url.value.trim(),
        repository: repo.value.trim(),
        project: project.value.trim() || fileProject,
        vectorMode: vectorMode.value,
        capabilities: caps.checked,
        configJson,
        qgsXml,
      }, { onStatus: setStatus });
      const { norm, result } = converted;
      if (!url.value.trim() && norm.inputUrl) url.value = norm.inputUrl;
      if (!repo.value.trim()) repo.value = norm.repository;
      if (!project.value.trim()) project.value = norm.project;
      preview.value = mode.value === "append" ? result.layersText : result.text;
      showNotes(result);
      return { norm, result };
    } finally {
      setBusy(false);
    }
  }

  openButton.addEventListener("click", () => {
    try {
      const cleanedInput = registerUrlCredentials(url.value.trim());
      const norm = normalizeLizmapInput(cleanedInput, {
        repository: repo.value.trim(),
        project: project.value.trim(),
      });
      window.open(buildLizmapMapUrl(norm.serviceUrl), "_blank", "noopener");
    } catch (e) {
      setStatus(`Lizmap画面を開けません: ${e.message || e}`, true);
    }
  });

  previewButton.addEventListener("click", async () => {
    try {
      const { result } = await fetchAndConvert();
      const wfsNote = result.wfsVectorCount ? ` / WFS ${result.wfsVectorCount}レイヤ` : "";
      setStatus(`変換プレビュー完了: ${result.layerCount}レイヤ${wfsNote}`);
    } catch (e) {
      setStatus(`変換失敗: ${e.message || e}`, true);
    }
  });

  applyButton.addEventListener("click", async () => {
    try {
      const { result } = await fetchAndConvert();
      let text = result.text;
      if (mode.value === "append") {
        const current = api.getInspectorText?.() ?? document.querySelector("#inspector-input")?.value ?? "";
        text = `${current.replace(/\s*$/, "")}\n\n# Lizmap import layers\n${result.layersText}`;
      }
      if (typeof api.applyInspector !== "function") {
        throw new Error("このエンジンではインスペクタ適用 API を利用できません");
      }
      const applied = await Promise.resolve(api.applyInspector(text));
      if (applied === false) throw new Error("インスペクタ適用に失敗しました");
      const wfsNote = result.wfsVectorCount ? ` / WFS ${result.wfsVectorCount}レイヤ` : "";
      setStatus(`取り込み完了: ${result.title} / ${result.layerCount}レイヤ${wfsNote}`);
    } catch (e) {
      setStatus(`取り込み失敗: ${e.message || e}`, true);
    }
  });

  return {
    elements: { url, repo, project, mode, vectorMode, caps, cfgFile, qgsFile, previewButton, applyButton, openButton, status, detail, preview },
    fetchAndConvert,
  };
}

function wireSimpleSettingsTabs(settingsWindow) {
  const activate = button => {
    settingsWindow.querySelectorAll("#settings-tabs .tab").forEach(item => item.classList.toggle("active", item === button));
    settingsWindow.querySelectorAll(":scope > .set-pane").forEach(pane => {
      pane.hidden = pane.id !== `setpane-${button.dataset.settab}`;
    });
  };
  settingsWindow.querySelectorAll("#settings-tabs .tab").forEach(button => {
    if (button.dataset.lizmapWired) return;
    button.dataset.lizmapWired = "1";
    button.addEventListener("click", () => activate(button));
  });
}

// GSI Maps の設定ウィンドウはインスペクター直下型なので、既存内容を
// インスペクターペインへ移してタブ構造へ揃える。MapLibre/OpenLayers/
// Leaflet/Navara は最初から #settings-tabs + .set-pane 構造を持つ。
function ensureSimpleSettingsTabs(settingsWindow) {
  if (!settingsWindow) return null;
  let tabs = settingsWindow.querySelector("#settings-tabs");
  if (tabs) return tabs;
  const head = settingsWindow.querySelector(".settings-head");
  if (!head) return null;
  tabs = document.createElement("nav");
  tabs.id = "settings-tabs";
  tabs.className = "lizmap-settings-tabs";
  const inspectorButton = document.createElement("button");
  inspectorButton.type = "button";
  inspectorButton.className = "tab active";
  inspectorButton.dataset.settab = "inspector";
  inspectorButton.textContent = "インスペクター";
  tabs.appendChild(inspectorButton);

  const inspectorPane = document.createElement("div");
  inspectorPane.id = "setpane-inspector";
  inspectorPane.className = "set-pane";
  let node = head.nextSibling;
  while (node) {
    const next = node.nextSibling;
    inspectorPane.appendChild(node);
    node = next;
  }
  head.insertAdjacentElement("afterend", tabs);
  tabs.insertAdjacentElement("afterend", inspectorPane);
  wireSimpleSettingsTabs(settingsWindow);
  return tabs;
}

// 標準機能としての Lizmap 連携入口。左パネルではなく、各エンジンの
// 設定/管理画面に LIZMAP タブを常設し、共通画面をマウントする。
export function installLizmapSettingsTab(api, { engine = "" } = {}) {
  installLizmapApi(api, { engine });
  if (!api || document.querySelector("[data-lizmap-settings-tab]")) return null;
  installStyle();
  const idPrefix = `lizmap-settings-${engine || "shared"}`;

  // Cesium: 管理ウィンドウの大分類タブへ LIZMAP を追加
  const manageWindow = document.querySelector("#manage-window");
  const manageNav = manageWindow?.querySelector(".manage-nav");
  const manageContent = manageWindow?.querySelector(".manage-content");
  if (manageNav && manageContent) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.managePane = "manage-lizmap";
    button.dataset.lizmapSettingsTab = "1";
    button.textContent = "LIZMAP";
    manageNav.appendChild(button);

    const pane = document.createElement("section");
    pane.id = "manage-lizmap";
    pane.className = "manage-pane lizmap-settings-pane";
    manageContent.appendChild(pane);
    const mounted = mountLizmapImportUI(pane, api, { idPrefix });

    button.addEventListener("click", () => {
      manageWindow.querySelectorAll(".manage-nav button").forEach(item => item.classList.toggle("active", item === button));
      manageWindow.querySelectorAll(".manage-pane").forEach(item => item.classList.toggle("active", item === pane));
    });
    return { button, pane, mounted, kind: "manage" };
  }

  // 2D/GSI: 設定ウィンドウのタブへ LIZMAP を追加
  const settingsWindow = document.querySelector("#settings-window");
  const tabs = ensureSimpleSettingsTabs(settingsWindow);
  if (settingsWindow && tabs) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tab";
    button.dataset.settab = "lizmap";
    button.dataset.lizmapSettingsTab = "1";
    button.textContent = "LIZMAP";
    tabs.appendChild(button);

    const pane = document.createElement("div");
    pane.id = "setpane-lizmap";
    pane.className = "set-pane lizmap-settings-pane";
    pane.hidden = true;
    settingsWindow.appendChild(pane);
    const mounted = mountLizmapImportUI(pane, api, { idPrefix });
    wireSimpleSettingsTabs(settingsWindow);
    return { button, pane, mounted, kind: "settings" };
  }
  return null;
}
