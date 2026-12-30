// KASUGAI Canvas — 共有 AI チャット subsystem（エンジン横断）
// Cesium 版から切り出したチャットパネル・プロバイダ接続・ツール実行の中核。
// 実行面は window.kasugaiApi（各エンジンが提供するアダプタ）へ委譲するため、
// エンジン固有の操作はすべて api メソッドの有無で公開ツールを絞る。
import { initI18n, applyI18n, t } from "./i18n.js";
import {
  initMcp, listMcpServers, upsertMcpServer, removeMcpServer,
  connectMcpServer, disconnectMcpServer, connectEnabledMcpServers,
  mcpRuntime, mcpDeclarations, mcpToolTarget, callMcpTool,
  getMcpAllowWrite, setMcpAllowWrite, getMcpServer,
} from "./mcp.js";
import { ensureQgisMcp, resetQgisOgrDiscovery } from "./qgis-ogr.js";
import {
  initBoxAuth, getBoxClientId, setBoxClientId, boxConnected,
  startBoxAuth, disconnectBox, handleBoxRedirect,
} from "./box.js";
import {
  backendUrl, detectBackend, getBackendCapabilities, hasBackendFeature,
  isBackendCapabilitiesResolved, setBackendCapabilities as setBackendCaps,
  localNetworkPermission, isFetchProxyTarget,
} from "./backend.js";
import { splitKascTail, renderMarkdownLite } from "./kasc.js";
export { renderMarkdownLite };

// ---- バックエンド capabilities（エンジン横断で共有する状態） ----
// 状態の正本は shared/backend.js。検出は detectBackend が同一オリジン優先・
// 静的配信はローカルアプリ(127.0.0.1:8510)へフォールバックして行い、
// cesium は app.js の detectBackend、プレイヤー系は initAiChat の
// loadBackendCapabilities が起動時に呼ぶ
export {
  backendUrl, getBackendCapabilities, hasBackendFeature,
  isBackendCapabilitiesResolved, LOCAL_BACKEND_ORIGIN, backendBaseUrl,
} from "./backend.js";
export function setBackendCapabilities(caps, resolved = true, base = "") {
  setBackendCaps(caps, resolved, base);
}
let aiEngine = "cesium";

// /api/fetch プロキシ対象判定・プロキシURL生成の正本は shared/backend.js。
// ここでは従来通り ai-chat.js 経由でも import できるよう再 export する
export { isFetchProxyTarget, fetchProxyUrl } from "./backend.js";

// /health + /api/capabilities によるバックエンド検出。
// 検出本体は shared/backend.js（同一オリジン優先・静的配信ではローカル
// アプリ 127.0.0.1:8510 をバックエンドとして検出）。検出 Promise は
// モジュール内で共有されるため他モジュールの先行呼び出しと重複しない
export async function loadBackendCapabilities() {
  return detectBackend();
}

// LLM API 呼び出し（Gemini generateContent / OpenAI chat completions）の
// 1リクエストあたりのタイムアウト。応答しない接続が「…」のまま
// チャットキュー全体を塞ぐのを防ぐ
const CHAT_LLM_TIMEOUT_MS = 120000;

const chatProjectId = () => window.kasugaiApi?.getProjectId?.() || "default";
const chatGoogleApiKey = () => window.kasugaiApi?.getGoogleApiKey?.() || localStorage.getItem("googleApiKey") || "";
const chatGeminiModel = () => window.kasugaiApi?.getGeminiModel?.() || localStorage.getItem("googleGeminiModel") || "gemini-3.1-flash-lite";

// flyToFeature が無いエンジンでは flyTo ビュー指定へ落とす
function flyToFeatureOrView(lat, lng, opts = {}) {
  const api = window.kasugaiApi;
  if (api?.flyToFeature) return api.flyToFeature(lat, lng, opts);
  return api?.flyTo?.({ latitude: lat, longitude: lng, ...opts });
}

// ---- チャットツール名 → 必要な kasugaiApi メソッドの対応表 ----
// "local:" 始まりは api 不要のローカル実装ツール。エンジンが api メソッドを
// 実装していないツールは AI に公開しない（2D プレイヤーで 3D 操作を出さない等）
const CHAT_TOOL_API = {
  flyTo: "flyTo", flyToFeature: "flyToFeature", zoomToExtent: "zoomToExtent",
  setLayerVisible: "setLayerVisible", setLayersVisible: "setLayersVisible", setLayerLegendVisible: "setLayerLegendVisible",
  listLayers: "listLayers", focusLayer: "focusLayer", getCamera: "getCamera",
  listBasemaps: "listBasemaps", setBasemap: "setBasemap",
  searchLocation: "searchLocation", searchPlaces: "searchPlaces", openStreetView: "openStreetView",
  listDataFiles: "listDataFiles", saveDataFile: "saveDataFile", deleteDataFile: "deleteDataFile",
  listCameraPresets: "listCameraPresets", flyToPreset: "flyToPreset",
  setTerrain: "setTerrain", setEffect: "setEffect", setUnderground: "setUnderground", setClip: "setClip",
  listFlyPaths: "listFlyPaths", playFlyPath: "playFlyPath", stopFly: "stopFly",
  setFlySettings: "setFlySettings", addFlyPath: "addFlyPath", flyRoute: "flyRoute",
  vectorSearch: "vectorSearch", getShareUrl: "getShareUrl", buildShareUrl: "buildShareUrl",
  showReport: "showReport", listProjects: "listProjects", registerProject: "local:registerProject", switchProject: "switchProject",
  toggleDrawMode: "toggleDrawMode", applyInspector: "applyInspector", exportInspector: "exportInspector",
  lizmapConvert: "lizmapConvert", lizmapApply: "lizmapApply", lizmapOpen: "lizmapOpen", lizmapStatus: "lizmapStatus",
  liveSync: "liveSync",
  checkUpdate: "checkUpdate", installUpdate: "installUpdate",
  bridgeSetup: "local:bridgeSetup",
  delegateTask: "local:delegateTask",
  runCode: "local:runCode",
  speak: "local:speak",
  addLayer: "addLayer", addGeoJsonLayer: "addGeoJsonLayer",
  shutdownApp: "shutdownApp",
  savePlugin: "saveStoragePlugin", listPlugins: "listStoragePlugins",
  getPluginCode: "getStoragePlugin", removePlugin: "removeStoragePlugin",
  setPluginEnabled: "setStoragePluginEnabled", publishPlugin: "publishStoragePlugin",
  fetchData: "fetchData", getLayerGeoJson: "getLayerGeoJson",
  getLayerFilteredGeoJson: "getLayerFilteredGeoJson",
  addDataLayer: "addDataLayer", removeDataLayer: "removeDataLayer",
  setToolMaxSteps: "local:setToolMaxSteps",
  setLayerFilter: "setLayerFilter", queryOgrSql: "queryOgrSql",
  listUiControls: "listUiControls", controlUi: "controlUi",
  listGsiLayers: "listGsiLayers", importGsiLayers: "importGsiLayers",
  listGsiCatalog: "listGsiCatalog", addGsiLayer: "addGsiLayer",
  setGsiLayerOpacity: "setGsiLayerOpacity", moveGsiLayer: "moveGsiLayer", removeGsiLayer: "removeGsiLayer",
  listGsiSakuzu: "listGsiSakuzu", importGsiSakuzu: "importGsiSakuzu",
  listGsiBasemaps: "listGsiBasemaps", setGsiBasemap: "setGsiBasemap",
  importGsiCatalog: "importGsiCatalog",
  listInstructions: "local:listInstructions", readInstruction: "local:readInstruction",
  saveInstruction: "local:saveInstruction", deleteInstruction: "local:deleteInstruction",
  selectAgents: "local:selectAgents",
  setGsiLayerHidden: "setGsiLayerHidden", removeGsiSakuzu: "removeGsiSakuzu",
  getGsiElevation: "getGsiElevation",
  getGsiShareUrl: "getGsiShareUrl", setGsiGlobe: "setGsiGlobe",
};

function chatToolAvailable(name) {
  const apiName = CHAT_TOOL_API[name] ?? name;
  if (apiName.startsWith("local:")) return true;
  return typeof window.kasugaiApi?.[apiName] === "function";
}

// ブリッジの /health・/models から検出した実際の既定モデル（プロバイダ別）。
// ユーザー未選択時にチャットヘッダーへ「実際に動くモデル」を表示するために使う
const detectedBridgeModels = {};
// チャットドロップダウンで選択中プロバイダの接続確認状態。
// "connecting"（確認待ち・赤表示）→ "ok"（確認済み）または "ng"（疎通失敗・赤のまま）
let providerConnState = null;
// プロバイダ別の接続失敗理由（ブリッジ /models が返した error 等）
const providerConnDetail = {};
// チャット側ドロップダウンからの切替時に、設定画面の実接続検証（/models 等の重い
// テスト＝devin acp 起動やブラウザ認証まで発火し得る）を抑制するフラグ。
// モデル確認・実接続テストは設定画面での操作時のみ行う
let suppressSettingsVerify = false;
// ブリッジハブの既定エンドポイント。ハブは常駐の bridge-hub.exe（8511）に
// 一本化され、アプリ版・ブラウザ WebGIS のどちらからもこの1点を使う
// （アプリはハブを内蔵しない。POST {message,...} → {reply,actions} の
// エージェント接続口経由で、選択されたプロバイダのブリッジを遅延起動して振り分ける）。
// ※ setupGoogleSettings() 等がモジュール評価中に実行されるため、
//   初期化で参照する定数は呼び出し位置より前に置く（TDZ 回避）
const BRIDGE_HUB_ENDPOINT = "http://127.0.0.1:8511/agent";
// bridge-hub（bridge-hub.exe）の検出ポート。8511 に一本化済み
//（旧ブラウザ WebGIS 用の 8512 は廃止 — 残存する旧ハブはハブ側・アプリ側の
//  起動時掃除で停止されるためフロントは探さない）
const WEBGIS_HUB_PORTS = [8511];
// ブリッジ経由のプロバイダ（capabilities の同名キーがエンドポイントを通知する）
const BRIDGE_PROVIDERS = ["copilot", "devin", "antigravity", "acp"];
// ブリッジ系プロバイダ（copilot/devin/antigravity/agent）のエンドポイント記憶キー。
// 入力欄は1つだが、切替時に前プロバイダの値を各キーへ退避し、
// 別ブリッジのURLを引き継いで送信先・モデル一覧が混線しないようにする
const PROVIDER_ENDPOINT_KEYS = {
  copilot: "agentEndpoint.copilot",
  devin: "agentEndpoint.devin",
  antigravity: "agentEndpoint.antigravity",
  acp: "agentEndpoint.acp",
  agent: "agentEndpoint.agent",
};
// 表示順は【API】→【ACP】→【ブリッジ】の分類順（qgis_live_harness と同じ規則）
const PROVIDER_ORDER = ["gemini", "copilotapi", "azure", "sakura", "anthropic", "openai", "copilot", "devin", "acp", "antigravity", "agent"];
// さくらのAI Engine（専用プロバイダ）の固定エンドポイント。OpenAI互換API
const SAKURA_BASE_URL = "https://api.ai.sakura.ad.jp/v1";
// GitHub Copilot API（api.githubcopilot.com）を GitHub トークンで直接使う
// API プロバイダ。CLI・ブリッジ不要で、GitHub トークンを copilot_internal/
// v2/token で短期トークンへ交換して OpenAI 互換 API を叩く（Copilot 契約が必要。
// QGIS geo_driver の copilot プロバイダと同じ経路）
const COPILOT_API_DEFAULT_BASE = "https://api.githubcopilot.com";
const COPILOT_API_TOKEN_URL = "https://api.github.com/copilot_internal/v2/token";
// v2/token が応答しない環境でのフォールバック: 契約情報(endpoints.api)を返す
// @github/copilot CLI が使う公式経路
const COPILOT_API_USER_URL = "https://api.github.com/copilot_internal/user";
// api.githubcopilot.com が要求するクライアント識別ヘッダ。
// 任意の Editor-Version では拒否されうるため VS Code の Copilot Chat が送る
// 値（copilot-api 等と同じデファクト）を使う
const COPILOT_API_HEADERS = {
  "Editor-Version": "vscode/1.99.3",
  "Editor-Plugin-Version": "copilot-chat/0.26.7",
  "Copilot-Integration-Id": "vscode-chat",
  "Openai-Intent": "conversation-panel",
};
// GitHub OAuth デバイスフロー。copilot_internal 系は PAT (ghp_/
// github_pat_) を拒否するため OAuth トークンが必要。client_id は
// VS Code の公開 OAuth App（QGIS geo_driver / copilot-api と同じデファクト）
const GITHUB_DEVICE_CLIENT_ID = "Iv1.b507a08c87ecfe98";
const GITHUB_DEVICE_CODE_URL = "https://github.com/login/device/code";
const GITHUB_ACCESS_TOKEN_URL = "https://github.com/login/oauth/access_token";
// ---- bridge-hub 検出 ----
// 常駐の bridge-hub（bridge-hub.exe）が起動していれば /health が hub:true を返す。
// ハブはアプリ版・ブラウザ WebGIS 共通で 8511 に一本化（アプリはハブを内蔵せず、
// インストール済みハブを起動時に自動起動するだけ）。capabilities の feature
// 通知が無い環境でも、この検出でブリッジ系プロバイダを有効とみなす
let webgisHub = undefined; // {endpoint, providers:{...}} = 検出 / null = 未検出
let webgisHubAt = 0;
const WEBGIS_HUB_TTL_MS = 15000;
const MCP_BROWSER_BRIDGE_KEY = "canvasMcpBridgeEnabled";
let mcpBrowserBridgeRunning = false;
let mcpBrowserBridgeSession = null;
let mcpBrowserBridgeProject = null;
let mcpBrowserBridgeAbort = null;
let mcpBrowserBridgeRefreshRequested = false;
let mcpBrowserBridgeWatchInstalled = false;
// Chrome LNA でローカル疎通がブロック確定した場合 true（denied は再プロンプト
// されないため、ハブ未検出ではなくブロック診断へ回す判定材料）
let webgisHubBlocked = false;
// prompt 状態の疎通は権限プロンプト応答待ちで fetch が保留されるため、
// 応答を待てる長めの窓を使う。許可されれば保留中の fetch がそのまま完了する
const WEBGIS_HUB_LNA_TIMEOUT_MS = 60000;
// prompt→granted/denied の変化をイベントで拾う監視（PermissionStatus 毎に1回）
let webgisHubPermWatch = null;
// ハブ検出を妨げている LNA 状態。"denied"=ブロック / "prompt"=許可待ち / null=妨げなし
function webgisHubLnaState() {
  if (webgisHubBlocked) return "denied";
  if (webgisHubPermWatch) return "prompt";
  return null;
}
export function mcpBrowserBridgeEnabled() {
  let stored = null;
  try { stored = sessionStorage.getItem(MCP_BROWSER_BRIDGE_KEY); } catch (e) {}
  if (stored !== null) return stored === "true";
  // ローカルアプリ版では外部AI制御を既定で使えるようにする。静的/CDN版では
  // 起動時の Local Network Access プロンプトを避けるため従来どおり明示ONを既定とする
  return hasBackendFeature("canvasMcp");
}
function installMcpBrowserBridgeWatch() {
  if (mcpBrowserBridgeWatchInstalled) return;
  mcpBrowserBridgeWatchInstalled = true;
  document.addEventListener("mcp:changed", () => {
    if (!mcpBrowserBridgeEnabled()) return;
    mcpBrowserBridgeRefreshRequested = true;
    mcpBrowserBridgeAbort?.abort();
  });
}
function setMcpBrowserBridgeStatus(message) {
  const status = document.querySelector("#mcp-canvas-bridge-status");
  if (status) status.textContent = message || "";
}
function mcpHubBaseUrl(hub) {
  return hub?.endpoint?.replace(/\/agent\/?$/, "") || "";
}
async function unregisterMcpBrowserSession(session) {
  if (!session?.sessionId) return;
  try {
    await fetch(`${session.base}/mcp/browser/register`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project: session.project, sessionId: session.sessionId }),
    });
  } catch (e) { /* Hub shutdown or tab close */ }
}
function setMcpBrowserBridgeEnabled(enabled) {
  try { sessionStorage.setItem(MCP_BROWSER_BRIDGE_KEY, enabled ? "true" : "false"); } catch (e) {}
  if (enabled) {
    setMcpBrowserBridgeStatus(t("mcp.canvasBridge.connecting"));
    startMcpBrowserBridge();
    return;
  }
  const session = mcpBrowserBridgeSession;
  mcpBrowserBridgeSession = null;
  mcpBrowserBridgeProject = null;
  if (session) void unregisterMcpBrowserSession(session);
  const endpointInput = document.querySelector("#mcp-canvas-bridge-url");
  if (endpointInput) endpointInput.value = "";
  setMcpBrowserBridgeStatus(t("mcp.canvasBridge.disabled"));
}
export function startMcpBrowserBridge() {
  if (mcpBrowserBridgeRunning || !mcpBrowserBridgeEnabled()) return;
  installMcpBrowserBridgeWatch();
  const toggle = document.querySelector("#mcp-canvas-bridge-enabled");
  if (toggle) toggle.checked = true;
  setMcpBrowserBridgeStatus(t("mcp.canvasBridge.connecting"));
  mcpBrowserBridgeRunning = true;
  void (async () => {
    try {
      while (mcpBrowserBridgeEnabled()) {
        try {
          let base = "";
          if (hasBackendFeature("canvasMcp")) {
            base = window.location.origin;
          } else {
            const hub = await probeWebgisHub();
            if (!hub) {
              const statusKey = webgisHubLnaState() === "denied"
                ? "mcp.canvasBridge.permissionDenied"
                : "mcp.canvasBridge.waiting";
              setMcpBrowserBridgeStatus(t(statusKey));
              await new Promise(resolve => setTimeout(resolve, 3000));
              continue;
            }
            base = mcpHubBaseUrl(hub);
          }
          // project は MCP セッションの識別子。プロジェクト切替ごとに
          // エンドポイントが変わると外部クライアントの接続が切れるため、
          // 共有開始時のプロジェクトIDを使い続ける
          if (!mcpBrowserBridgeProject) mcpBrowserBridgeProject = chatProjectId();
          const project = mcpBrowserBridgeProject;
          if (mcpBrowserBridgeSession
            && (mcpBrowserBridgeSession.base !== base || mcpBrowserBridgeSession.project !== project)) {
            await unregisterMcpBrowserSession(mcpBrowserBridgeSession);
            mcpBrowserBridgeSession = null;
          }

          const register = await fetch(`${base}/mcp/browser/register`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({
              project,
              sessionId: mcpBrowserBridgeSession?.sessionId,
              tools: activeChatTools()[0]?.functionDeclarations || [],
            }),
          });
          const registration = await register.json().catch(() => ({}));
          if (!register.ok || !registration.sessionId) {
            throw new Error(registration.error || `HTTP ${register.status}`);
          }
          mcpBrowserBridgeSession = { base, project, sessionId: registration.sessionId };
          if (mcpBrowserBridgeRefreshRequested) {
            mcpBrowserBridgeRefreshRequested = false;
            continue;
          }
          const endpoint = `${base}/mcp/${encodeURIComponent(project)}`;
          const endpointInput = document.querySelector("#mcp-canvas-bridge-url");
          if (endpointInput) endpointInput.value = endpoint;
          setMcpBrowserBridgeStatus(t("mcp.canvasBridge.connected", { project }));

          const query = new URLSearchParams({
            project,
            sessionId: registration.sessionId,
            wait: "25",
          });
          const pollAbort = new AbortController();
          mcpBrowserBridgeAbort = pollAbort;
          const pollTimeout = setTimeout(() => pollAbort.abort(), 30000);
          let actionsResponse;
          try {
            actionsResponse = await fetch(`${base}/mcp/browser/actions?${query}`, {
              cache: "no-store",
              signal: pollAbort.signal,
            });
          } finally {
            clearTimeout(pollTimeout);
            if (mcpBrowserBridgeAbort === pollAbort) mcpBrowserBridgeAbort = null;
          }
          const actionsData = await actionsResponse.json().catch(() => ({}));
          if (!actionsResponse.ok) throw new Error(actionsData.error || `HTTP ${actionsResponse.status}`);

          for (const action of Array.isArray(actionsData.actions) ? actionsData.actions : []) {
            if (!action || typeof action.id !== "string" || typeof action.name !== "string") continue;
            let result;
            let ok = true;
            try {
              result = await executeChatTool(action.name, action.args || {});
              ok = result?.ok !== false;
            } catch (error) {
              ok = false;
              result = { message: String(error && error.message || error) };
            }
            await fetch(`${base}/mcp/browser/results`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                project,
                sessionId: registration.sessionId,
                id: action.id,
                ok,
                result: result ?? null,
              }),
            });
          }
        } catch (error) {
          if (!mcpBrowserBridgeEnabled()) break;
          if (mcpBrowserBridgeRefreshRequested) {
            mcpBrowserBridgeRefreshRequested = false;
            continue;
          }
          setMcpBrowserBridgeStatus(t("mcp.canvasBridge.error", {
            error: String(error?.message || error),
          }));
          await new Promise(resolve => setTimeout(resolve, 3000));
        }
      }
    } finally {
      mcpBrowserBridgeRunning = false;
      mcpBrowserBridgeProject = null;
    }
  })();
}
function watchWebgisHubPermission(perm) {
  if (!perm || webgisHubPermWatch === perm) return;
  webgisHubPermWatch = perm;
  perm.addEventListener?.("change", () => {
    webgisHubPermWatch = null;
    webgisHubBlocked = perm.state === "denied";
    webgisHub = undefined; // TTL を捨てて新しい権限状態で即再プローブ
    void (async () => {
      const hub = await probeWebgisHub();
      // 許可 → ハブ検出 → ブリッジ系プロバイダ選択肢まで同一セッションで更新する
      updateBridgeProviderOptions();
      updateChatPanelVisibility();
      const status = document.querySelector("#bridge-hub-status");
      if (status && status.textContent) {
        if (hub) status.textContent = t("chat.bridge.hubDetected");
        else if (webgisHubBlocked) status.textContent = t("chat.bridge.hubLnaBlocked");
      }
    })();
  }, { once: true });
}
export async function probeWebgisHub() {
  if (webgisHub !== undefined
    && Date.now() - webgisHubAt < WEBGIS_HUB_TTL_MS) return webgisHub;
  webgisHubAt = Date.now();
  // 公開HTTPSから loopback への fetch は Chrome LNA 権限が前提。denied は
  // 再プロンプトされず常に失敗するため疎通せずブロック扱いとする。
  // prompt は fetch 自体が権限プロンプトを発火させ応答待ちで保留されるため、
  // 2s の通常タイムアウトで切ると稼働中のハブも「未検出」になる（issue #88）。
  // 許可待ちの間は長めの窓で投げ、権限変化はイベントで拾って再プローブに繋ぐ
  const perm = await localNetworkPermission();
  webgisHubBlocked = perm?.state === "denied";
  if (webgisHubBlocked) {
    webgisHub = null;
    return null;
  }
  const awaitingPrompt = perm?.state === "prompt";
  if (awaitingPrompt) watchWebgisHubPermission(perm);
  const timeoutMs = awaitingPrompt ? WEBGIS_HUB_LNA_TIMEOUT_MS : 2000;
  for (const port of WEBGIS_HUB_PORTS) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`,
        { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d?.hub) {
        webgisHub = {
          endpoint: `http://127.0.0.1:${port}/agent`,
          providers: d.providers || {},
          // version は 6.5.5〜、vector フィールドは /vector 追加ビルド（6.19〜）のみ。
          // 無い＝旧ハブとして更新導線へ回す判定材料に使う
          version: typeof d.version === "string" ? d.version : null,
          hasVector: "vector" in d,
        };
        return webgisHub;
      }
    } catch (e) { /* 次の候補へ */ }
  }
  webgisHub = null;
  return null;
}
// /health をポーリングしてハブの立ち上がりを待つ（インストーラー実行後の
// 起動待ち用。TTL を無視して都度疎通する）。
// until を渡すとそれを満たすハブだけを返す — 旧ハブの更新待ちでは、
// 更新前にすでに応答している旧ハブで即完了しないよう条件を絞る
async function waitForWebgisHub(timeoutMs, until) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    webgisHub = undefined;
    const hub = await probeWebgisHub();
    if (hub && (!until || until(hub))) return hub;
    if (webgisHubBlocked) return null; // denied は再プロンプトされないため打ち切り
    await new Promise(r => setTimeout(r, 2000));
  }
  return null;
}
// ハブ未検出時のインストール誘導（案内表示のみ。DL はユーザー明示操作時のみ）。
// フロー: bridge-hub-setup.exe を DL → ユーザーが1回実行すると NSIS 側で
// %LOCALAPPDATA%\kasugai\bridge-hub への配置・Startup ショートカット登録・
// kasugai-bridge: プロトコル登録・8511 での初回起動まで自動完了 → こちらは
// /health ポーリングで検出して接続まで自動完了する。ブラウザから exe を直接
// 起動することはできないため、ユーザー操作は「DL したインストーラーを実行」の1回のみ
// "4.20.0" 形式のバージョンを比較する（欠けた要素は 0 扱い）。a<b なら負
function compareVersions(a, b) {
  const pa = String(a).split(".").map(p => parseInt(p, 10) || 0);
  const pb = String(b).split(".").map(p => parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
// 配布中 bridge-hub のバージョン。web/download/bridge-hub.version.json は
// tools/build_bridge_zip.py が /health 実測値で出力する。取得失敗・未配置
// （旧配布物）では null を返し、従来どおりの扱いとする
let hubBundleVersionPromise = null;
function fetchHubBundleVersion() {
  if (!hubBundleVersionPromise) {
    hubBundleVersionPromise = fetch(new URL("../download/bridge-hub.version.json", location.href), { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .then(j => (j && typeof j.version === "string" ? j.version : null))
      .catch(() => null);
  }
  return hubBundleVersionPromise;
}
let hubInstallWait = null; // 重複実行ガード
// 「ハブインストーラーをダウンロード」ボタンの待機条件。offerHubInstall が旧ハブ検出時に
// 「新版への置き換わり」条件を設定する（null＝新規＝最初に応答したハブで完了）
let hubInstallUntil = null;
// bridge-hub-setup.exe の DL を発火させてハブの起動を待つ。
// 呼び出しは必ずユーザーの明示操作（「ハブインストーラーをダウンロード」ボタン）から —
// resyncProviderSelect の change 発火などプログラム経路で DL すると
// CDN を開くだけで繰り返しダウンロードが発生するため自動 DL は行わない
async function startHubInstall() {
  const status = document.querySelector("#bridge-hub-status");
  // ダウンロードはクリックごとに発火する（待機中の再クリック＝再DL・再案内
  // のリトライ導線。ポーリング自体は1本に保つ）
  const a = document.createElement("a");
  a.href = "../download/bridge-hub-setup.exe";
  a.download = "bridge-hub-setup.exe";
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (status) status.textContent = t("chat.bridge.hubWaitExe");
  if (hubInstallWait) return hubInstallWait;
  hubInstallWait = (async () => {
    const hub = await waitForWebgisHub(180000, hubInstallUntil);
    if (hub) {
      const input = document.querySelector("#agent-endpoint");
      if (input && !input.value.trim()) input.value = hub.endpoint;
      if (status) status.textContent = t("chat.bridge.hubDetected");
      void refreshCliSetupStates();
      void refreshChatProviderSwitch();
    } else if (status) {
      status.textContent = webgisHubBlocked
        ? t("chat.bridge.hubLnaBlocked") : t("chat.bridge.hubNotFound");
    }
  })().finally(() => { hubInstallWait = null; });
  return hubInstallWait;
}
// ハブ未検出時のインストール案内を表示する。DL は開始せず、
// 「ハブインストーラーをダウンロード」ボタンの待機条件（hubInstallUntil）だけを更新する
// prev = 更新元の旧ハブ情報 {version}（旧ハブ検出からの更新導線で渡す）
async function offerHubInstall(prev) {
  const note = document.querySelector("#bridge-hub-note");
  const btn = document.querySelector("#bridge-hub-install");
  const status = document.querySelector("#bridge-hub-status");
  if (!note || !btn) return;
  note.hidden = false;
  // LNA 未許可が検出不能の原因なら、インストール案内より先に許可を促す。
  // prompt は疎通 fetch がプロンプトを発火させるので許可待ちを明示し、
  // denied は再プロンプトされないためブロック診断を出す
  if (status) {
    const lnaState = webgisHubLnaState();
    if (lnaState) {
      status.textContent = t(lnaState === "denied"
        ? "chat.bridge.hubLnaBlocked" : "chat.bridge.hubLnaPrompt");
    }
  }
  // 更新待ち: 旧ハブは実行前から応答しているため「応答した」だけでは完了と
  // みなせない。/vector 対応フィールドの出現（新ビルドの標識）か、
  // version の変化をもって新版へ置き換わったと判定する
  hubInstallUntil = prev === undefined ? null
    : (h) => h.hasVector || (h.version !== null && h.version !== prev.version);
}
// ブリッジ系プロバイダの利用可否。アプリ版は capabilities の feature 通知、
// ブラウザ WebGIS 用はハブの providers.<名>.available で判定する
function bridgeFeatureAvailable(provider) {
  if (hasBackendFeature(provider + "Bridge")) return true;
  return webgisHub?.providers?.[provider]?.available === true;
}
// 管理 → AI → データソース: MCP サーバー接続（Box・任意のリモートMCP）の管理画面。
// サーバー定義は localStorage "mcpServers"、Box のトークンは BYO（OAuth+PKCE）
function setupDataSources() {
  const panel = document.querySelector("#datasource-panel");
  if (!panel) return;
  const status = document.querySelector("#mcp-status");
  const listEl = document.querySelector("#mcp-server-list");
  const boxClientInput = document.querySelector("#box-client-id");
  const boxStatus = document.querySelector("#box-status");
  const allowWriteInput = document.querySelector("#mcp-allow-write");
  const setStatus = message => { if (status) status.textContent = message || ""; };

  if (!document.querySelector("#mcp-canvas-bridge")) {
    const share = document.createElement("div");
    share.id = "mcp-canvas-bridge";
    const title = document.createElement("div");
    title.className = "section-title";
    title.textContent = t("mcp.canvasBridge.title");
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = t("mcp.canvasBridge.hint");
    const label = document.createElement("label");
    label.style.display = "block";
    const toggle = document.createElement("input");
    toggle.id = "mcp-canvas-bridge-enabled";
    toggle.type = "checkbox";
    toggle.checked = mcpBrowserBridgeEnabled();
    const labelText = document.createElement("span");
    labelText.textContent = t("mcp.canvasBridge.enable");
    label.append(toggle, " ", labelText);
    const endpointLabel = document.createElement("label");
    endpointLabel.className = "field-label";
    endpointLabel.htmlFor = "mcp-canvas-bridge-url";
    endpointLabel.textContent = t("mcp.canvasBridge.endpoint");
    const endpointRow = document.createElement("div");
    endpointRow.style.display = "flex";
    endpointRow.style.gap = "6px";
    endpointRow.style.flexWrap = "wrap";
    const endpoint = document.createElement("input");
    endpoint.id = "mcp-canvas-bridge-url";
    endpoint.type = "url";
    endpoint.readOnly = true;
    endpoint.size = 36;
    endpoint.autocomplete = "off";
    endpoint.style.maxWidth = "100%";
    endpoint.style.minWidth = "0";
    endpoint.style.flex = "1 1 220px";
    const copy = document.createElement("button");
    copy.id = "mcp-canvas-bridge-copy";
    copy.type = "button";
    copy.textContent = t("mcp.canvasBridge.copy");
    copy.addEventListener("click", async () => {
      if (!endpoint.value) return;
      try {
        await navigator.clipboard.writeText(endpoint.value);
        setMcpBrowserBridgeStatus(t("mcp.canvasBridge.copied"));
      } catch (error) {
        setMcpBrowserBridgeStatus(t("mcp.canvasBridge.error", {
          error: String(error?.message || error),
        }));
      }
    });
    endpointRow.append(endpoint, copy);
    const bridgeStatus = document.createElement("p");
    bridgeStatus.id = "mcp-canvas-bridge-status";
    bridgeStatus.className = "hint";
    bridgeStatus.setAttribute("aria-live", "polite");
    share.append(title, hint, label, endpointLabel, endpointRow, bridgeStatus);
    const firstSection = panel.querySelector(".section-title");
    panel.insertBefore(share, firstSection || panel.firstChild);
    toggle.addEventListener("change", () => setMcpBrowserBridgeEnabled(toggle.checked));
    if (toggle.checked) {
      const session = mcpBrowserBridgeSession;
      if (session) {
        endpoint.value = `${session.base}/mcp/${encodeURIComponent(session.project)}`;
        setMcpBrowserBridgeStatus(t("mcp.canvasBridge.connected", { project: session.project }));
      } else {
        setMcpBrowserBridgeStatus(t("mcp.canvasBridge.connecting"));
      }
      startMcpBrowserBridge();
    } else {
      setMcpBrowserBridgeStatus(t("mcp.canvasBridge.disabled"));
    }
  }

  if (boxClientInput) boxClientInput.value = getBoxClientId();
  if (allowWriteInput) allowWriteInput.checked = getMcpAllowWrite();
  allowWriteInput?.addEventListener("change", () => setMcpAllowWrite(allowWriteInput.checked));

  const refreshBoxStatus = () => {
    if (!boxStatus) return;
    boxStatus.textContent = boxConnected()
      ? t("mcp.box.connected")
      : (getBoxClientId() ? t("mcp.box.ready") : t("mcp.box.notConfigured"));
  };

  const renderList = () => {
    if (!listEl) return;
    listEl.replaceChildren();
    const servers = listMcpServers();
    if (!servers.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = t("mcp.listEmpty");
      listEl.append(empty);
      return;
    }
    for (const server of servers) {
      const state = mcpRuntime(server.key);
      const row = document.createElement("div");
      row.className = "mcp-server-row";
      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.checked = !!server.enabled;
      toggle.addEventListener("change", async () => {
        upsertMcpServer({ key: server.key, enabled: toggle.checked });
        if (toggle.checked) await connectMcpServer(server.key);
        else disconnectMcpServer(server.key);
      });
      const name = document.createElement("span");
      name.className = "mcp-server-name";
      name.textContent = server.name || server.key;
      name.title = server.url;
      const stateEl = document.createElement("span");
      stateEl.className = "hint";
      stateEl.textContent = state.connected
        ? t("mcp.serverTools", { count: state.tools.length })
        : (state.error ? t("mcp.serverError", { error: state.error }) : t("mcp.serverDisconnected"));
      const reconnect = document.createElement("button");
      reconnect.type = "button";
      reconnect.textContent = t("mcp.reconnect");
      reconnect.addEventListener("click", () => void connectMcpServer(server.key));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = t("mcp.remove");
      remove.addEventListener("click", () => {
        if (window.confirm(t("mcp.confirmRemove", { name: server.name || server.key }))) removeMcpServer(server.key);
      });
      row.append(toggle, name, stateEl, reconnect, remove);
      listEl.append(row);
    }
  };

  document.querySelector("#box-connect")?.addEventListener("click", () => {
    setBoxClientId(boxClientInput?.value || "");
    try {
      void startBoxAuth();
    } catch (error) {
      if (boxStatus) boxStatus.textContent = t("common.error", { error: error.message });
    }
  });
  document.querySelector("#box-disconnect")?.addEventListener("click", () => {
    disconnectBox();
    refreshBoxStatus();
  });

  // QGIS Live Driver のセッションを自動検出して MCP 接続する。
  // 検出は shared/qgis-ogr.js の ensureQgisMcp と共通の2段経路:
  // (1) ローカルアプリ(8510)の /api/qgis-live/discover → /api/qgis-live/mcp
  // リレー、(2) geo_webview 内蔵サーバ(:8089-8091)の /live/mcp-discover →
  // /live/mcp リレー。どちらもトークンはリレー側で付与するためブラウザは
  // 持たず、QGIS 再起動でポート・トークンが変わっても自動で追随する。
  // qgis_bridge_call（他プラグインのブリッジ呼出）も同じ経路に乗る。
  // 起動時の自動接続は startAiBackend 側の autoConnectQgis() が行い、
  // ここは手動での再検出・再接続ボタンとして残す
  const qgisStatus = document.querySelector("#qgis-status");
  const setQgisStatus = message => { if (qgisStatus) qgisStatus.textContent = message || ""; };
  document.querySelector("#qgis-connect")?.addEventListener("click", async () => {
    setQgisStatus(t("mcp.qgis.searching"));
    // geo_webview はプラグインリロード等で一瞬無応答になり得るため
    // 全滅時は1回だけリトライする（毎回フル再検出）
    disconnectMcpServer("qgis-live");
    // ボタン押下は明示的な接続意思のため、パネルで OFF にしていても ON に戻す
    if (getMcpServer("qgis-live")?.enabled === false) {
      upsertMcpServer({ key: "qgis-live", enabled: true });
    }
    resetQgisOgrDiscovery();
    let ok = await ensureQgisMcp();
    if (!ok) {
      await new Promise(r => setTimeout(r, 1000));
      resetQgisOgrDiscovery();
      ok = await ensureQgisMcp();
    }
    setQgisStatus(ok ? t("mcp.addOk", { count: mcpRuntime("qgis-live").tools.length }) : t("mcp.qgis.notFound"));
  });

  document.querySelector("#mcp-add")?.addEventListener("click", async () => {
    const name = (document.querySelector("#mcp-add-name")?.value || "").trim();
    const url = (document.querySelector("#mcp-add-url")?.value || "").trim();
    const token = (document.querySelector("#mcp-add-token")?.value || "").trim();
    if (!name || !/^https?:\/\//i.test(url)) {
      setStatus(t("mcp.addInvalid"));
      return;
    }
    const key = name.toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || `srv${Date.now()}`;
    upsertMcpServer({ key, name, url, enabled: true, ...(token ? { token } : {}) });
    const result = await connectMcpServer(key);
    setStatus(result.ok ? t("mcp.addOk", { count: result.tools.length }) : t("mcp.addNg", { error: result.error }));
    const urlInput = document.querySelector("#mcp-add-url");
    const nameInput = document.querySelector("#mcp-add-name");
    const tokenInput = document.querySelector("#mcp-add-token");
    if (result.ok && urlInput) urlInput.value = "";
    if (result.ok && nameInput) nameInput.value = "";
    if (result.ok && tokenInput) tokenInput.value = "";
  });

  document.addEventListener("mcp:changed", () => { renderList(); refreshBoxStatus(); });
  renderList();
  refreshBoxStatus();
}

// Google → プラグインタブ: IndexedDB に保存した AI生成/取込プラグインの管理画面。
// 同梱 PLUGIN/ とは分離されたブラウザローカルの開発領域を一覧・有効化・削除・入出力する
function setupAgentPanel() {
  const list = document.querySelector("#agent-plugin-list");
  if (!list) return;
  const status = document.querySelector("#agent-status");
  const fileInput = document.querySelector("#agent-import-file");
  const setStatus = message => { if (status) status.textContent = message || ""; };

  function downloadPlugin(record) {
    const pkg = {
      format: "kasugai-plugin/1",
      id: record.id,
      name: record.name,
      version: record.version,
      description: record.description,
      layer: record.layer,
      code: record.code,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(pkg, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${record.id}.kasp`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function render() {
    if (!window.kasugaiApi?.listStoragePlugins) { const empty = document.createElement("p"); empty.className = "hint"; empty.textContent = "\u3053\u306e\u30a8\u30f3\u30b8\u30f3\u3067\u306f\u30d7\u30e9\u30b0\u30a4\u30f3\u6a5f\u80fd\u306f\u672a\u5bfe\u5fdc"; list.append(empty); return; }
    const records = await window.kasugaiApi.listStoragePlugins();
    list.replaceChildren();
    if (!records.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = t("agent.empty");
      list.append(empty);
      return;
    }
    for (const record of records) {
      const card = document.createElement("div");
      card.style.cssText = "border:1px solid #dbe4e8;border-radius:6px;padding:8px;margin-bottom:8px;font-size:0.9em;";

      const head = document.createElement("div");
      head.style.cssText = "display:flex;align-items:center;gap:6px;";
      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.checked = !!record.enabled;
      toggle.title = t("agent.enabledTitle");
      const title = document.createElement("strong");
      title.style.cssText = "flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
      title.textContent = `${record.name || record.id} (${record.id})`;
      const exportBtn = document.createElement("button");
      exportBtn.type = "button";
      exportBtn.textContent = t("fly.export");
      exportBtn.title = t("agent.exportTitle");
      // PLUGIN/ への公開はローカルサーバー版のみ（静的/Workers環境では非表示）
      const publishBtn = hasBackendFeature("pluginWrite") ? document.createElement("button") : null;
      if (publishBtn) {
        publishBtn.type = "button";
        publishBtn.textContent = t("agent.publish");
        publishBtn.title = t("agent.publishTitle");
      }
      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.textContent = t("fly.delete");
      deleteBtn.title = t("agent.deleteTitle");
      head.append(toggle, title, exportBtn);
      if (publishBtn) head.append(publishBtn);
      head.append(deleteBtn);
      card.append(head);

      const meta = document.createElement("div");
      meta.style.cssText = "font-size:0.8em;color:#71818d;margin-top:2px;";
      meta.textContent = t("agent.updated", { time: record.updatedAt ? new Date(record.updatedAt).toLocaleString() : "-" });
      card.append(meta);

      if (record.lastError) {
        const error = document.createElement("div");
        error.style.cssText = "font-size:0.8em;color:#a82020;margin-top:2px;white-space:pre-wrap;word-break:break-all;";
        error.textContent = t("agent.lastError", { error: record.lastError });
        card.append(error);
      }

      const details = document.createElement("details");
      details.style.marginTop = "4px";
      const summary = document.createElement("summary");
      summary.style.cssText = "cursor:pointer;font-size:0.85em;";
      summary.textContent = t("agent.code");
      const pre = document.createElement("pre");
      pre.style.cssText = "max-height:200px;overflow:auto;background:#f4f7f8;border:1px solid #dbe4e8;border-radius:4px;padding:6px;font-size:0.75em;white-space:pre-wrap;word-break:break-all;";
      details.append(summary, pre);
      card.append(details);

      toggle.addEventListener("change", async () => {
        await window.kasugaiApi.setStoragePluginEnabled(record.id, toggle.checked);
        await render();
      });
      exportBtn.addEventListener("click", async () => {
        const full = await window.kasugaiApi.getStoragePlugin(record.id);
        if (full) downloadPlugin(full);
      });
      publishBtn?.addEventListener("click", async () => {
        if (!window.confirm(t("agent.confirmPublish", { name: record.name || record.id }))) return;
        const result = await window.kasugaiApi.publishStoragePlugin(record.id);
        setStatus(result?.error
          ? t("agent.publishFailed", { error: result.error })
          : t("agent.published", { name: record.name || record.id }));
      });
      deleteBtn.addEventListener("click", async () => {
        if (!window.confirm(t("agent.confirmDelete", { name: record.name || record.id }))) return;
        await window.kasugaiApi.removeStoragePlugin(record.id);
        setStatus(t("agent.deleted", { name: record.name || record.id }));
      });
      // コードは一覧に含めないため、開いた時点で取得する
      details.addEventListener("toggle", async () => {
        if (details.open && !pre.textContent) {
          const full = await window.kasugaiApi.getStoragePlugin(record.id);
          pre.textContent = full?.code || "";
        }
      });

      list.append(card);
    }
  }

  document.querySelector("#agent-refresh")?.addEventListener("click", () => void render());
  document.querySelector("#agent-import")?.addEventListener("click", () => fileInput?.click());
  fileInput?.addEventListener("change", async () => {
    const files = [...(fileInput.files || [])];
    fileInput.value = "";
    for (const file of files) {
      try {
        const text = await file.text();
        let record;
        if (/\.js$/i.test(file.name)) {
          const id = file.name.replace(/\.js$/i, "");
          record = { id, name: id, code: text, enabled: true };
        } else {
          const pkg = JSON.parse(text);
          record = { id: pkg.id, name: pkg.name, version: pkg.version, description: pkg.description, layer: pkg.layer, code: pkg.code, enabled: true };
        }
        if (!record.id || typeof record.code !== "string" || !record.code) throw new Error(t("agent.invalidFile"));
        // 取込コードも適用前に全文確認する
        if (!(await confirmPluginApply(record))) continue;
        const result = await window.kasugaiApi.saveStoragePlugin(record);
        setStatus(result?.loadError ? t("agent.savedWithError", { error: result.loadError }) : t("agent.imported", { name: record.name || record.id }));
      } catch (error) {
        setStatus(t("agent.importFailed", { error: error instanceof Error ? error.message : error }));
      }
    }
  });

  // kasugaiApi はこのモジュール評価中に定義されるため、購読登録は次のタスクへ遅延する
  setTimeout(() => {
    const start = () => {
      window.kasugaiApi.on("storage-plugins-changed", () => void render());
      void render();
    };
    if (window.kasugaiApi?.isReady) start();
    else window.kasugaiApi?.on("ready", start);
  });
}

// Google APIキー未設定時はチャットパネルを表示しない。設定保存時に再評価する
// 注意: setupChatPanel は window.kasugaiApi 定義前に呼ばれるため localStorage を直接参照する
// 外部エージェント連携の設定値。Geminiキー未設定でもチャットが使えるよう別経路として扱う
// バックエンドが agent 機能を通知していれば既定エンドポイントとして使う
// （Cloud Run 版など公開デプロイを審査員が無設定で使えるようにするため）
function defaultAgentEndpoint() {
  const endpoint = getBackendCapabilities()?.agent?.endpoint;
  if (!endpoint || !hasBackendFeature("agent")) return "";
  try {
    return new URL(endpoint, window.location.href).href;
  } catch (e) {
    return "";
  }
}

function getAgentConfig() {
  try {
    const savedEndpoint = (localStorage.getItem("agentEndpoint") || "").trim();
    const savedEnabled = localStorage.getItem("agentEnabled");
    return {
      // 手動設定が無ければバックエンド通知の既定エンドポイントを使う
      endpoint: savedEndpoint || defaultAgentEndpoint(),
      token: sanitizeHeaderToken(localStorage.getItem("agentToken")),
      // 「有効」の明示保存、または未保存＋既定エンドポイント存在で有効化。
      // "0" の明示保存（ユーザーが無効化して保存）は尊重する
      enabled: savedEnabled === "1" || (savedEnabled === null && !savedEndpoint && !!defaultAgentEndpoint()),
      // BYO キー同梱は明示的な有効化のみ（既定 OFF）
      sendKey: localStorage.getItem("agentSendKey") === "1",
    };
  } catch (e) {
    return { endpoint: "", token: "", enabled: false, sendKey: false };
  }
}
function isAgentEnabled() {
  const config = getAgentConfig();
  return config.enabled && !!config.endpoint;
}

// BYOキーの送信先は https または localhost(開発用) に限定する。
// 平文 http の外部エンドポイントへキーが流れないようにするガード
function isSecureAgentEndpoint(endpoint) {
  try {
    const url = new URL(endpoint, window.location.href);
    if (url.protocol === "https:") return true;
    if (url.protocol !== "http:") return false;
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return host === "localhost" || host === "::1" || host.startsWith("127.");
  } catch (e) {
    return false;
  }
}

// HTTP ヘッダ値は ISO-8859-1 のみ。トークンのコピー時に混入しやすい
// 空白系文字・制御文字・全角文字など印字可能 ASCII 以外を全て取り除く
// （トークン類は常に印字可能 ASCII）。非Latin-1文字が残ると fetch が
// "non ISO-8859-1 code point" で落ちる
function sanitizeHeaderToken(s) {
  return String(s || "").replace(/[^!-~]/g, "");
}
// 設定画面で保存した Devin APIキー。ブリッジへは X-Devin-Api-Key ヘッダで
// 渡し、Devin ブリッジが devin acp の authenticate（meta.api_key）に使う。
// 空値も送ってブリッジ側のキーをクリアできるようにする（再びブラウザ認証へ戻る）。
// BYO キーと同じポリシーで https / localhost 以外の宛先には付けない
function getDevinApiKey() {
  try { return sanitizeHeaderToken(localStorage.getItem("devinApiKey")); } catch (e) { return ""; }
}
function devinAuthHeaders(endpoint) {
  if (!isSecureAgentEndpoint(endpoint)) return {};
  const key = getDevinApiKey();
  // サニタイズ後も非Latin-1が残るなら fetch で落ちる前に分かりやすく弾く
  if (/[^\x00-\xff]/.test(key)) throw new Error(t("chat.devin.apiKeyInvalid"));
  return { "X-Devin-Api-Key": key };
}

// GitHub Copilot / Devin / Antigravity プロバイダの選択肢管理。
// ハブ未検出でも設定画面では常時表示する — 未導入環境では選択が
// 「ハブのインストール案内＋手動 DL ボタン」の導線になるため。
// 利用可否の絞り込みはチャット側ドロップダウン（usableChatProviders）が担う。
// （プロバイダ「外部エージェント」は自作エージェント等の汎用接続口）
const bridgeProviderOptionStash = {};
function updateBridgeProviderOption(value) {
  const select = document.querySelector("#chat-provider");
  if (!select) return;
  const option = select.querySelector(`option[value="${value}"]`);
  // 旧版で外された選択肢があれば【ブリッジ】系（agent の手前）に戻す
  if (!option && bridgeProviderOptionStash[value]) {
    const agentOpt = select.querySelector('option[value="agent"]');
    select.insertBefore(bridgeProviderOptionStash[value], agentOpt || null);
    // 隠れている間に保存プロバイダが他へ切り替わっていた場合に備え、
    // 記憶上のプロバイダがこの値なら表示を戻す
    if (getChatProvider() === value) select.value = value;
  }
}
export function updateBridgeProviderOptions() {
  // アプリ通知の capabilities とは別に、手動起動のブラウザ WebGIS 用
  // bridge-hub（8511）も疎通してから選択肢を更新する。プローブは非同期の
  // ため、戻ってきた選択肢に合わせて設定欄も再同期する
  void (async () => {
    await probeWebgisHub();
    for (const v of BRIDGE_PROVIDERS) updateBridgeProviderOption(v);
    resyncProviderSelect();
  })();
}

export function updateChatPanelVisibility() {
  const panel = document.querySelector("#chat-panel");
  if (panel) {
    let hasKey = false;
    try {
      hasKey = !!localStorage.getItem("googleApiKey") || !!localStorage.getItem("openaiApiKey")
        || !!localStorage.getItem("sakuraApiKey")
        || !!localStorage.getItem("anthropicApiKey")
        || !!(localStorage.getItem("azureApiKey") && localStorage.getItem("azureBaseUrl"))
        || !!localStorage.getItem("copilotApiToken");
    } catch (e) {}
    // アプリ管理ブリッジが使える環境ではキー未設定でもチャットを開ける
    // （ヘッダーのドロップダウンに有効なプロバイダだけが出る）
    const hasBridge = BRIDGE_PROVIDERS.some(bridgeFeatureAvailable);
    panel.style.display = (hasKey || isAgentEnabled() || hasBackendFeature("aiProxy") || hasBridge) ? "" : "none";
  }
  // 既定エンドポイント（バックエンド通知）を設定欄のプレースホルダに表示する
  const endpointInput = document.querySelector("#agent-endpoint");
  if (endpointInput && !endpointInput.value) {
    const fallback = defaultAgentEndpoint();
    if (fallback) endpointInput.placeholder = fallback;
  }
  // サーバーキーによるキーレスAI（aiProxy）の利用可否を Gemini 設定欄に表示する
  const proxyStatus = document.querySelector("#google-proxy-status");
  if (proxyStatus) {
    proxyStatus.textContent = hasBackendFeature("aiProxy") ? t("google.gemini.proxyNote") : "";
  }
  // 検出バックエンド（workers/cloudrun/local 等）と自動解決エンドポイントを表示する。
  // 「外部エージェント」プロバイダ選択時の実疎通テストは設定画面側（setupGoogleSettings）で行う
  const backendStatus = document.querySelector("#agent-backend-status");
  if (backendStatus && !backendStatus.textContent) {
    const fallback = defaultAgentEndpoint();
    backendStatus.textContent = getBackendCapabilities()?.tier
      ? t("agent.backendDetected", { tier: getBackendCapabilities().tier, endpoint: fallback || "—" })
      : t("agent.backendNone");
  }
  updateChatProviderLabel();
  void refreshChatProviderSwitch();
}

// 「インストール」タブの導入状態チップ（導入済み=緑・未導入=赤・不明=灰）
// モデル確認で認証フローが起動されるプロバイダ（devin PKCE 等）があるため、
// 未ログインが残った場合は遅延で一度だけ再チェックして表示を更新する
let cliRecheckTimer = null;
export async function refreshCliSetupStates() {
  const chips = document.querySelectorAll(".cli-state");
  if (!chips.length) return;
  const setChip = (prov, state) => {
    chips.forEach((c) => {
      if (c.dataset.provider !== prov) return;
      c.textContent = state === "installed" ? t("chat.bridge.cliInstalled")
        : state === "signedin" ? t("chat.bridge.cliSignedIn")
        : state === "signedout" ? t("chat.bridge.cliSignedOut")
        : state === "missing" ? t("chat.bridge.cliMissing") : t("chat.bridge.cliUnknown");
      c.style.color = (state === "installed" || state === "signedin") ? "#2e7d32"
        : state === "signedout" ? "#e65100" : state === "missing" ? "#c62828" : "#777";
      c.style.fontWeight = "bold";
    });
  };
  // LNA がブロック/許可待ちのときは権限案内をプローブ完了を待たず先に出す。
  // prompt 中の疎通は許可待ちで最大 60s 保留され、案内表示が遅れるため。
  // 権限未許可では疎通自体を省略するため、導入有無は「未導入」ではなく
  // 「不明」とする（実疎通で不在を確認した場合だけ missing にする）
  const hubStatus = document.querySelector("#bridge-hub-status");
  const prePerm = await localNetworkPermission();
  if (prePerm?.state === "denied") {
    if (hubStatus) hubStatus.textContent = t("chat.bridge.hubLnaBlocked");
    setChip("hub", "unknown");
    for (const p of BRIDGE_PROVIDERS) setChip(p, "unknown");
    return;
  }
  if (prePerm?.state === "prompt" && hubStatus) {
    hubStatus.textContent = t("chat.bridge.hubLnaPrompt");
  }
  const hub = await probeWebgisHub();
  setChip("hub", hub ? "installed" : (webgisHubLnaState() ? "unknown" : "missing"));
  if (!hub) {
    // ハブ未検出が LNA 未許可起因なら「未導入」ではなく許可案内/ブロック診断を出す
    const lnaState = webgisHubLnaState();
    if (hubStatus && lnaState) {
      hubStatus.textContent = t(lnaState === "denied"
        ? "chat.bridge.hubLnaBlocked" : "chat.bridge.hubLnaPrompt");
    }
    for (const p of BRIDGE_PROVIDERS) setChip(p, "unknown");
    return;
  }
  try {
    const r = await fetch(hub.endpoint.replace(/\/agent$/, "") + "/setup",
      { signal: AbortSignal.timeout(5000), cache: "no-store" });
    const d = await r.json();
    const prov = d?.providers || d; // 応答は {providers:{copilot:{cli_found..}}} 形
    const base = hub.endpoint.replace(/\/agent$/, "");
    const probes = [];
    for (const p of BRIDGE_PROVIDERS) {
      if (!prov?.[p]?.cli_found) { setChip(p, "missing"); continue; }
      setChip(p, "installed");
      // ログイン状態は実モデル一覧が取れるかで判定（fallback/error = 未ログイン疑い）
      probes.push(
        fetch(`${base}/models?provider=${p}`, { signal: AbortSignal.timeout(25000), cache: "no-store" })
          .then((r2) => r2.json().catch(() => ({})))
          .then((m) => {
            const ok = !m?.error && !m?.fallback && Array.isArray(m?.models) && m.models.length;
            setChip(p, ok ? "signedin" : "signedout");
            return ok ? null : p;
          })
          .catch(() => { setChip(p, "signedout"); return p; })
      );
    }
    // 未ログイン判定が残った場合は遅延で一度だけ再チェック
    // （上の /models 確認が devin 等の認証フローを起動し、その間に完了することがある）
    void Promise.all(probes).then((failed) => {
      const rest = failed.filter(Boolean);
      if (!rest.length) return;
      if (cliRecheckTimer) clearTimeout(cliRecheckTimer);
      cliRecheckTimer = setTimeout(() => {
        cliRecheckTimer = null;
        for (const p of rest) {
          fetch(`${base}/models?provider=${p}`, { signal: AbortSignal.timeout(25000), cache: "no-store" })
            .then((r2) => r2.json().catch(() => ({})))
            .then((m) => setChip(p, (!m?.error && !m?.fallback && Array.isArray(m?.models) && m.models.length) ? "signedin" : "signedout"))
            .catch(() => {});
        }
      }, 30000);
    });
  } catch (e) {
    for (const p of BRIDGE_PROVIDERS) setChip(p, "unknown");
  }
}

export function setupAiSettings() {
  const keyInput = document.querySelector("#google-api-key");
  const modelSelect = document.querySelector("#google-gemini-model");
  const stepsInput = document.querySelector("#google-tool-max-steps");
  const customInstructionsInput = document.querySelector("#chat-custom-instructions");
  const customInstructionsSaveButton = document.querySelector("#chat-instructions-save");
  const customInstructionsStatus = document.querySelector("#chat-instructions-status");
  const saveButton = document.querySelector("#google-settings-save");
  const status = document.querySelector("#google-settings-status");
  const providerSelect = document.querySelector("#chat-provider");
  const geminiFields = document.querySelector("#gemini-fields");
  const openaiFields = document.querySelector("#openai-fields");
  const openaiPresetSelect = document.querySelector("#openai-preset");
  const openaiBaseUrlInput = document.querySelector("#openai-base-url");
  const openaiKeyInput = document.querySelector("#openai-api-key");
  const openaiModelInput = document.querySelector("#openai-model");
  const openaiFetchButton = document.querySelector("#openai-fetch-models");
  const openaiModelsStatus = document.querySelector("#openai-models-status");
  const anthropicFields = document.querySelector("#anthropic-fields");
  const anthropicBaseUrlInput = document.querySelector("#anthropic-base-url");
  const anthropicKeyInput = document.querySelector("#anthropic-api-key");
  const anthropicModelInput = document.querySelector("#anthropic-model");
  const azureFields = document.querySelector("#azure-fields");
  const azureBaseUrlInput = document.querySelector("#azure-base-url");
  const azureKeyInput = document.querySelector("#azure-api-key");
  const azureDeploymentInput = document.querySelector("#azure-deployment");
  const azureApiVersionInput = document.querySelector("#azure-api-version");
  const sakuraFields = document.querySelector("#sakura-fields");
  const sakuraKeyInput = document.querySelector("#sakura-api-key");
  const sakuraModelInput = document.querySelector("#sakura-model");
  const sakuraFetchButton = document.querySelector("#sakura-fetch-models");
  const sakuraModelsStatus = document.querySelector("#sakura-models-status");
  const copilotApiFields = document.querySelector("#copilotapi-fields");
  const copilotApiTokenInput = document.querySelector("#copilotapi-token");
  const copilotApiBaseInput = document.querySelector("#copilotapi-base");
  const copilotApiModelInput = document.querySelector("#copilotapi-model");
  const copilotApiFetchButton = document.querySelector("#copilotapi-fetch-models");
  const copilotApiModelsStatus = document.querySelector("#copilotapi-models-status");
  const copilotApiSigninButton = document.querySelector("#copilotapi-signin");
  const copilotApiSigninStatus = document.querySelector("#copilotapi-signin-status");
  const bridgeFields = document.querySelector("#bridge-fields");
  const endpointInput = document.querySelector("#agent-endpoint");
  const tokenInput = document.querySelector("#agent-token");
  const sendKeyInput = document.querySelector("#agent-send-key");
  const copilotStatus = document.querySelector("#copilot-endpoint-status");
  const copilotModelSelect = document.querySelector("#copilot-model");
  const devinApiKeyInput = document.querySelector("#devin-api-key");
  const devinStatus = document.querySelector("#devin-endpoint-status");
  const devinModelSelect = document.querySelector("#devin-model");
  const antigravityStatus = document.querySelector("#antigravity-endpoint-status");
  const antigravityModelSelect = document.querySelector("#antigravity-model");
  const acpStatus = document.querySelector("#acp-endpoint-status");
  const acpModelSelect = document.querySelector("#acp-model");
  if (!keyInput || !saveButton) return;
  // ブリッジ系プロバイダの UI 要素（ステータス行・モデル選択）を provider 名で引く
  const bridgeUi = {
    copilot: { status: copilotStatus, modelSelect: copilotModelSelect },
    devin: { status: devinStatus, modelSelect: devinModelSelect },
    antigravity: { status: antigravityStatus, modelSelect: antigravityModelSelect },
    acp: { status: acpStatus, modelSelect: acpModelSelect },
  };
  // ブリッジの /models から利用可能なモデル一覧を取り込む。
  // 保存済みの選択が一覧に無ければ先頭に残す。空値はブリッジ既定モデル。
  // ハブが子ブリッジを起動中（コールドスタート）や、Devin の acp が pending を
  // 返している間は応答が遅れる/失敗するため一定間隔で再取得する
  // ブリッジ系の接続状態表示。NG/エラー時はステータス文字とモデル選択を
  // 赤にして未接続が一目で分かるようにする（OK/中立時は元の色に戻す）
  const setBridgeStatus = (ui, text, ok) => {
    if (!ui) return;
    if (text !== undefined && ui.status) ui.status.textContent = text;
    const ng = ok === false;
    if (ui.status) ui.status.style.color = ng ? "#c0392b" : "";
    if (ui.modelSelect) ui.modelSelect.style.borderColor = ng ? "#c0392b" : "";
  };
  const refreshBridgeModels = async (provider, endpoint, retries = 4) => {
    const ui = bridgeUi[provider];
    if (!ui?.modelSelect) return;
    const saved = getBridgeModel(provider);
    let models = [];
    let retry = false;
    if (endpoint) {
      try {
        // ブリッジハブ（複数プロバイダを統合して 8511 で受ける）は ?provider= で振り分ける。
        // 単体ブリッジはクエリを無視してそのまま /models に応答する。
        // Devin だけは APIキーを X-Devin-Api-Key ヘッダで同梱する
        const u = new URL("/models", endpoint);
        u.searchParams.set("provider", provider);
        const r = await fetch(u.href, {
          signal: AbortSignal.timeout(30000),
          headers: provider === "devin" ? devinAuthHeaders(endpoint) : undefined,
        });
        const d = await r.json().catch(() => ({}));
        if (Array.isArray(d?.models)) models = d.models.filter(m => m?.id);
        if (d?.model) detectedBridgeModels[provider] = d.model;
        // pending（コールドスタート）は再取得するが、要認証は確定状態のため
        // リトライしない（ブラウザ認証は実利用時のみ開かれる）
        retry = !!(d?.pending || (d?.error && !models.length && !d?.authRequired));
        // ブリッジが返す失敗理由（APIキー拒否・起動失敗等）を保持し、
        // 接続失敗としてステータス欄・接続状態へ反映する（全プロバイダ共通）
        if (d?.error) {
          providerConnDetail[provider] = String(d.error);
          providerConnState = { provider, state: "ng", detail: String(d.error).slice(0, 200) };
          setBridgeStatus(ui, t("chat.devin.statusError", { error: String(d.error).slice(0, 300) }), false);
        } else if (d?.fallback) {
          // モデル一覧を実取得できず固定一覧が返った = CLI 未ログイン等の
          // エラー状態。実在する一覧のふりをしないため選択肢は既定のみにし、
          // 接続失敗として明示する（再試行はしない — ログインしないと解消しない）
          // CLI の検出状態（見つかっているか/パス）も併せて表示し、
          // 「未導入なのか、導入済みだが未ログインなのか」を区別できるようにする
          const st = await bridgeSetupRun(provider, "status").catch(() => null);
          providerConnDetail[provider] = st?.ok && st.status?.cli_found
            ? t("chat.bridge.modelsFallbackCli", { provider, path: st.status.cli_path || "?" })
            : t("chat.bridge.modelsFallback");
          providerConnState = { provider, state: "ng", detail: providerConnDetail[provider] };
          setBridgeStatus(ui, providerConnDetail[provider], false);
          models = [];
          retry = false;
        } else {
          setBridgeStatus(ui, undefined, true);
        }
      } catch (e) { retry = true; }
      if (retry && retries > 0) {
        setTimeout(() => {
          if (providerSelect?.value === provider) void refreshBridgeModels(provider, endpoint, retries - 1);
        }, 8000);
      }
    }
    updateChatProviderLabel();
    ui.modelSelect.textContent = "";
    const add = (value, label) => {
      const o = document.createElement("option");
      o.value = value;
      o.textContent = label;
      ui.modelSelect.appendChild(o);
    };
    add("", t(`chat.${provider}.modelDefault`));
    const seen = new Set();
    if (saved && !models.some(m => m.id === saved)) { add(saved, saved); seen.add(saved); }
    for (const m of models) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      add(m.id, modelOptionLabel(m));
    }
    ui.modelSelect.value = saved;
    if (ui.modelSelect.value !== saved) ui.modelSelect.value = "";
  };
  // ブリッジの疎通確認。入力済みエンドポイントがあればそれを、
  // 未入力ならブリッジハブ(8511)の候補を試す
  const refreshBridgeStatus = async (provider) => {
    const ui = bridgeUi[provider];
    if (!ui?.status) return;
    const configured = (endpointInput?.value || "").trim();
    const fallback = configured || bridgeCandidates(provider)[0];
    setBridgeStatus(ui, t(`chat.${provider}.endpoint`, { endpoint: fallback }), true);
    const found = configured ? await pingBridge(configured, provider) : await detectBridge(provider);
    // /health に version が無いハブ（fallback 判定等に非対応）や
    // /vector フィールドの無いハブ（新機能が使えない）は旧版なので
    // 接続OK扱いせず「要更新」として明示し接続状態も NG にする
    const outdatedHub = found && found.hub === true && (!found.version || !found.hasVector);
    if (outdatedHub) {
      providerConnDetail[provider] = t("chat.bridge.hubOld", { endpoint: found.endpoint });
      providerConnState = { provider, state: "ng", detail: providerConnDetail[provider] };
      setBridgeStatus(ui, providerConnDetail[provider], false);
      // 更新導線を開く（ボタン → bridge-hub-setup.exe 再DL → 実行でインストーラーが
      // 旧ハブを停止して新版へ置き換える。待機は更新後の応答まで絞る）。
      // ただし配布物が実行中ハブ以下なら DL しても更新にならないため開かない
      // （配布物陳腐化時のダウングレード抑止・issue #86）
      const bundledVersion = await fetchHubBundleVersion();
      if (bundledVersion && found.version && compareVersions(bundledVersion, found.version) <= 0) {
        console.warn(`[bridge] 配布中 bridge-hub ${bundledVersion} は実行中ハブ ${found.version} 以下のため更新導線をスキップします`);
      } else {
        void offerHubInstall({ version: found.version });
      }
    } else {
      setBridgeStatus(ui,
        found
          ? t(`chat.${provider}.statusOk`, { endpoint: found.endpoint, model: found.model })
          : t(`chat.${provider}.statusNg`, { endpoint: fallback }),
        !!found);
    }
    detectedBridgeModels[provider] = found?.model || "";
    updateChatProviderLabel();
    void refreshChatProviderSwitch();
    void refreshBridgeModels(provider, found?.endpoint || "");
  };
  // 「外部エージェント」プロバイダの実疎通テスト。設定画面が動作確認の場 ——
  // エンドポイントへ実際に問い合わせて接続可否をステータス欄に表示する
  const agentBackendStatus = document.querySelector("#agent-backend-status");
  const refreshAgentStatus = async () => {
    if (!agentBackendStatus) return;
    const ep = (endpointInput?.value || "").trim() || defaultAgentEndpoint();
    if (!ep) {
      agentBackendStatus.textContent = t("agent.backendNone");
      return;
    }
    agentBackendStatus.textContent = t("chat.provider.connecting");
    const ok = await verifyAgentConnection(ep);
    // 確認中にプロバイダや入力値が変わっていたら結果を捨てる
    if (providerSelect?.value !== "agent") return;
    agentBackendStatus.textContent = ok
      ? t("agent.endpointOk", { endpoint: ep })
      : t("agent.endpointNg", { endpoint: ep });
  };
  // 入力欄の値がどのプロバイダのものか。初期値は読み込んだプロバイダ
  let endpointOwner = getChatProvider();
  const loadBridgeEndpoint = (v) => {
    if (!endpointInput) return;
    let ep = "";
    try { ep = localStorage.getItem(PROVIDER_ENDPOINT_KEYS[v]) || ""; } catch (e) {}
    // 「外部エージェント」は従来どおり共有 agentEndpoint を既定値にする。
    // copilot/devin は別ブリッジのURLが紛れ込むため共有値は引き継がない
    if (!ep && v === "agent") {
      try { ep = localStorage.getItem("agentEndpoint") || ""; } catch (e) {}
    }
    endpointInput.value = ep;
  };
  const syncProviderFields = (userAction) => {
    const v = providerSelect?.value || "gemini";
    if (geminiFields) geminiFields.hidden = v !== "gemini";
    if (openaiFields) openaiFields.hidden = v !== "openai";
    if (sakuraFields) sakuraFields.hidden = v !== "sakura";
    if (anthropicFields) anthropicFields.hidden = v !== "anthropic";
    if (azureFields) azureFields.hidden = v !== "azure";
    if (copilotApiFields) copilotApiFields.hidden = v !== "copilotapi";
    const isBridge = v === "copilot" || v === "devin" || v === "antigravity" || v === "acp" || v === "agent";
    if (bridgeFields) {
      bridgeFields.hidden = !isBridge;
      // 選択中プロバイダ専用の項目だけを表示（他プロバイダの案内は出さない）
      bridgeFields.querySelectorAll(".provider-only").forEach(el => {
        el.hidden = el.dataset.for !== v;
      });
    }
    // ブリッジハブ導入の案内は専用プロバイダ（copilot/devin/antigravity）のみ。
    // 「外部エージェント」（自作実装の接続口）には出さない
    // ハブ案内は「インストール」タブの主コンテンツなのでプロバイダ選択に
    // 関わらず常時表示。切替えるのはチャットタブ側の案内文のみ
    const installHint = document.querySelector("#bridge-install-hint");
    if (installHint) installHint.hidden = !BRIDGE_PROVIDERS.includes(v);
    // プロバイダ切替時は前プロバイダの入力値を記憶へ退避し、新プロバイダの値を読み込む
    if (endpointOwner !== v) {
      const prevKey = PROVIDER_ENDPOINT_KEYS[endpointOwner];
      if (prevKey && endpointInput) {
        try { localStorage.setItem(prevKey, endpointInput.value.trim()); } catch (e) {}
      }
      if (PROVIDER_ENDPOINT_KEYS[v]) loadBridgeEndpoint(v);
      endpointOwner = v;
    }
    if (BRIDGE_PROVIDERS.includes(v)) {
      // 残っている値が別ブリッジ（旧仕様の共有エンドポイント由来）なら
      // 打ち消して自動検出に回す。手動URLは pingBridge の識別子チェックが担保する
      const other = BRIDGE_PROVIDERS.filter(p => p !== v).flatMap(bridgeCandidates);
      if (endpointInput && endpointInput.value.trim() && other.includes(endpointInput.value.trim())) {
        endpointInput.value = "";
      }
      // 実接続テスト（/models 取得・自動検出）は設定画面からの操作時のみ。
      // チャット側ドロップダウンからの切替では suppressSettingsVerify が立ち、
      // ここでの重い検証（Devin の acp 起動・ブラウザ認証を含み得る）はスキップする
      if (!suppressSettingsVerify) {
        // エンドポイント未入力なら疎通するブリッジを自動検出して入力する。
        // 見つからずユーザーが明示選択した場合はハブのインストール案内を表示する
        //（DL自体は行わない — インストールタブのボタン/リンクの明示操作のみ）
        if (endpointInput && !endpointInput.value.trim()) {
          void detectBridge(v).then(found => {
            if (found && endpointInput && !endpointInput.value.trim()) endpointInput.value = found.endpoint;
            void refreshBridgeStatus(v);
            if (!found && userAction) void offerHubInstall();
          });
        } else {
          void refreshBridgeStatus(v);
        }
      }
    }
    // 「外部エージェント」選択時はエンドポイントへ実疎通テストを行う（設定画面操作時のみ）
    if (v === "agent" && !suppressSettingsVerify) void refreshAgentStatus();
    updateChatProviderLabel();
  };
  // モデル欄は select（Gemini・ブリッジ系と同じ単一コントロール）。
  // 保存値（無ければ既定モデル）を初期選択肢にし、
  // 「モデル一覧を取得」で実モデル一覧へ入れ替える
  const seedModelSelect = (sel, saved, fallback) => {
    if (!sel) return;
    const v = (saved || "").trim() || fallback;
    sel.textContent = "";
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v;
    sel.appendChild(o);
    sel.value = v;
  };
  try {
    // OpenAI互換の接続プリセットだった頃のさくら設定を専用プロバイダへ移す。
    // openai 欄のベースURLがさくら固定URLと一致する場合はその設定一式を移行する
    const openaiSavedUrl = (localStorage.getItem("openaiBaseUrl") || "").trim().replace(/\/+$/, "");
    if (openaiSavedUrl === SAKURA_BASE_URL) {
      if (!localStorage.getItem("sakuraApiKey")) localStorage.setItem("sakuraApiKey", localStorage.getItem("openaiApiKey") || "");
      if (!localStorage.getItem("sakuraModel")) localStorage.setItem("sakuraModel", localStorage.getItem("openaiModel") || "");
      if (localStorage.getItem("chatProvider") === "openai") localStorage.setItem("chatProvider", "sakura");
      localStorage.removeItem("openaiApiKey");
      localStorage.removeItem("openaiBaseUrl");
      localStorage.removeItem("openaiModel");
    }
    keyInput.value = localStorage.getItem("googleApiKey") || "";
    const savedModel = localStorage.getItem("googleGeminiModel");
    if (savedModel && modelSelect) modelSelect.value = savedModel;
    if (providerSelect) providerSelect.value = getChatProvider();
    // Copilot/Devin 選択肢はアプリ版のみ。非対応環境で保存値が該当プロバイダなら Gemini 表示に戻す
    updateBridgeProviderOptions();
    if (openaiBaseUrlInput) openaiBaseUrlInput.value = localStorage.getItem("openaiBaseUrl") || "";
    if (openaiKeyInput) openaiKeyInput.value = localStorage.getItem("openaiApiKey") || "";
    seedModelSelect(openaiModelInput, localStorage.getItem("openaiModel"), "gpt-4o-mini");
    if (sakuraKeyInput) sakuraKeyInput.value = localStorage.getItem("sakuraApiKey") || "";
    seedModelSelect(sakuraModelInput, localStorage.getItem("sakuraModel"), "gpt-oss-120b");
    if (anthropicBaseUrlInput) anthropicBaseUrlInput.value = localStorage.getItem("anthropicBaseUrl") || "";
    if (anthropicKeyInput) anthropicKeyInput.value = localStorage.getItem("anthropicApiKey") || "";
    if (anthropicModelInput) anthropicModelInput.value = localStorage.getItem("anthropicModel") || "";
    if (azureBaseUrlInput) azureBaseUrlInput.value = localStorage.getItem("azureBaseUrl") || "";
    if (azureKeyInput) azureKeyInput.value = localStorage.getItem("azureApiKey") || "";
    if (azureDeploymentInput) azureDeploymentInput.value = localStorage.getItem("azureDeployment") || "";
    if (azureApiVersionInput) azureApiVersionInput.value = localStorage.getItem("azureApiVersion") || "";
    if (copilotApiTokenInput) copilotApiTokenInput.value = localStorage.getItem("copilotApiToken") || "";
    if (copilotApiBaseInput) copilotApiBaseInput.value = localStorage.getItem("copilotApiBase") || "";
    seedModelSelect(copilotApiModelInput, localStorage.getItem("copilotApiModel"), "gpt-4o");
    if (endpointInput) endpointInput.value = localStorage.getItem("agentEndpoint") || "";
    if (tokenInput) tokenInput.value = localStorage.getItem("agentToken") || "";
    if (sendKeyInput) sendKeyInput.checked = localStorage.getItem("agentSendKey") === "1";
    if (devinApiKeyInput) devinApiKeyInput.value = localStorage.getItem("devinApiKey") || "";
    if (stepsInput) stepsInput.value = String(getChatMaxToolSteps());
    if (customInstructionsInput) customInstructionsInput.value = localStorage.getItem("chatCustomInstructions") || "";
    // 保存値・既定オプションだけ先に埋めておく
    for (const p of BRIDGE_PROVIDERS) void refreshBridgeModels(p, "");
    syncProviderFields();
    syncOpenaiPreset();
  } catch (e) {}
  providerSelect?.addEventListener("change", () => syncProviderFields(true));
  // OpenAI互換プロバイダの接続プリセット。選択でベースURL欄を埋め、
  // ベースURLの手編集時は一致するプリセットがあれば選択を同期する（無ければカスタム）
  const OPENAI_PRESET_MODEL_HINTS = {
    "https://models.github.ai/inference": "gpt-4o-mini",
    "https://api.openai.com/v1": "gpt-4o-mini",
  };
  function syncOpenaiPreset() {
    if (!openaiPresetSelect || !openaiBaseUrlInput) return;
    const url = openaiBaseUrlInput.value.trim().replace(/\/+$/, "");
    openaiPresetSelect.value = [...openaiPresetSelect.options].some(o => o.value === url) ? url : "";
  }
  openaiPresetSelect?.addEventListener("change", () => {
    const url = openaiPresetSelect.value;
    if (url && openaiBaseUrlInput) openaiBaseUrlInput.value = url;
    // プリセットの代表モデルを選択肢へ追加する（現在値は変えない）
    const hint = OPENAI_PRESET_MODEL_HINTS[url];
    if (hint && openaiModelInput && ![...openaiModelInput.options].some(o => o.value === hint)) {
      const o = document.createElement("option");
      o.value = hint;
      o.textContent = hint;
      openaiModelInput.appendChild(o);
    }
  });
  openaiBaseUrlInput?.addEventListener("input", syncOpenaiPreset);
  // 「モデル一覧取得」= GET {base}/models。接続・キー・CORS の疎通確認と
  // モデル欄（select）の選択肢投入を兼ねるスモークテストボタン
  const fetchModelList = async ({ base, key, statusEl, modelInput }) => {
    if (!statusEl) return;
    statusEl.style.color = "";
    statusEl.textContent = t("chat.openai.modelsFetching");
    try {
      const r = await fetch(`${base}/models`, {
        headers: key ? { Authorization: `Bearer ${key}` } : undefined,
        signal: AbortSignal.timeout(30000),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        const detail = d?.error?.message || d?.message || "";
        statusEl.style.color = "#c0392b";
        statusEl.textContent = t("chat.openai.modelsFetchError", { error: `HTTP ${r.status}${detail ? `: ${detail}` : ""}` });
        return;
      }
      const ids = (Array.isArray(d?.data) ? d.data : []).map(m => m?.id).filter(Boolean);
      // 一覧に無い設定値は選択肢として残し、取得した全件へ入れ替える
      if (modelInput) {
        const cur = modelInput.value.trim();
        modelInput.textContent = "";
        const seen = new Set();
        const add = (id) => {
          if (!id || seen.has(id)) return;
          seen.add(id);
          const o = document.createElement("option");
          o.value = id;
          o.textContent = id;
          modelInput.appendChild(o);
        };
        if (cur && !ids.includes(cur)) add(cur);
        for (const id of ids) add(id);
        modelInput.value = seen.has(cur) ? cur : (ids[0] || "");
      }
      statusEl.textContent = t("chat.openai.modelsFetched", { count: ids.length });
    } catch (e) {
      // fetch の TypeError = CORS 拒否・DNS・オフライン等の接続失敗
      statusEl.style.color = "#c0392b";
      statusEl.textContent = t("chat.openai.modelsFetchError", { error: `${t("chat.openai.modelsFetchCors")} (${e.message})` });
    }
  };
  openaiFetchButton?.addEventListener("click", () => {
    const base = ((openaiBaseUrlInput?.value || "").trim() || "https://models.github.ai/inference").replace(/\/+$/, "");
    void fetchModelList({
      base, key: sanitizeHeaderToken(openaiKeyInput?.value || ""),
      statusEl: openaiModelsStatus, modelInput: openaiModelInput,
    });
  });
  sakuraFetchButton?.addEventListener("click", () => {
    void fetchModelList({
      base: SAKURA_BASE_URL, key: sanitizeHeaderToken(sakuraKeyInput?.value || ""),
      statusEl: sakuraModelsStatus, modelInput: sakuraModelInput,
    });
  });
  // Copilot API のモデル一覧取得。GET {api}/models の応答は capabilities/
  // supported_endpoints を持つため copilotApiFetchModels で解釈する
  // （トークン交換→chat対応モデル抽出→/responses 専用モデル学習まで行う）
  // GitHubでサインイン（OAuth デバイスフロー）。PAT は copilot_internal で
  // 拒否されるため OAuth トークンの取得が必須。github.com は CORS 非対応
  // なので /api/mcp プロキシ経由。フロー中の再クリックでキャンセル
  let copilotSigninFlow = null;
  copilotApiSigninButton?.addEventListener("click", async () => {
    const statusEl = copilotApiSigninStatus || copilotApiModelsStatus;
    if (!statusEl) return;
    if (copilotSigninFlow) {
      copilotSigninFlow.cancelled = true;
      return;
    }
    const flow = copilotSigninFlow = { cancelled: false };
    copilotApiSigninButton.textContent = t("common.cancel");
    statusEl.style.color = "";
    statusEl.textContent = "";
    try {
      await copilotDeviceSignin(
        (html) => { statusEl.innerHTML = html; },
        () => flow.cancelled);
      statusEl.innerHTML = "";
      statusEl.textContent = t("chat.copilotapi.signinOk");
    } catch (e) {
      statusEl.style.color = flow.cancelled ? "" : "#c0392b";
      statusEl.innerHTML = "";
      statusEl.textContent = flow.cancelled
        ? t("agent.cancelled")
        : t("chat.copilotapi.signinFailed", { error: e.message });
    } finally {
      if (copilotSigninFlow === flow) {
        copilotSigninFlow = null;
        copilotApiSigninButton.textContent = t("chat.copilotapi.signin");
      }
    }
  });
  copilotApiFetchButton?.addEventListener("click", async () => {
    const statusEl = copilotApiModelsStatus;
    if (!statusEl) return;
    statusEl.style.color = "";
    statusEl.textContent = t("chat.openai.modelsFetching");
    try {
      const models = await copilotApiFetchModels(
        sanitizeHeaderToken(copilotApiTokenInput?.value || ""),
        (copilotApiBaseInput?.value || "").trim());
      const ids = models.map(m => m.id);
      if (copilotApiModelInput) {
        const cur = copilotApiModelInput.value.trim();
        copilotApiModelInput.textContent = "";
        const seen = new Set();
        const add = (m) => {
          if (!m?.id || seen.has(m.id)) return;
          seen.add(m.id);
          const o = document.createElement("option");
          o.value = m.id;
          o.textContent = modelOptionLabel(m);
          copilotApiModelInput.appendChild(o);
        };
        if (cur && !ids.includes(cur)) add({ id: cur });
        for (const m of models) add(m);
        copilotApiModelInput.value = seen.has(cur) ? cur : (ids[0] || "");
      }
      statusEl.textContent = t("chat.openai.modelsFetched", { count: ids.length });
    } catch (e) {
      statusEl.style.color = "#c0392b";
      statusEl.textContent = t("chat.openai.modelsFetchError", { error: e.message });
    }
  });
  saveButton.addEventListener("click", () => {
    try {
      localStorage.setItem("googleApiKey", keyInput.value.trim());
      if (modelSelect) localStorage.setItem("googleGeminiModel", modelSelect.value);
      if (providerSelect) localStorage.setItem("chatProvider", providerSelect.value);
      if (openaiBaseUrlInput) localStorage.setItem("openaiBaseUrl", openaiBaseUrlInput.value.trim());
      if (openaiKeyInput) localStorage.setItem("openaiApiKey", openaiKeyInput.value.trim());
      if (openaiModelInput) localStorage.setItem("openaiModel", openaiModelInput.value.trim());
      if (sakuraKeyInput) localStorage.setItem("sakuraApiKey", sakuraKeyInput.value.trim());
      if (sakuraModelInput) localStorage.setItem("sakuraModel", sakuraModelInput.value.trim());
      if (anthropicBaseUrlInput) localStorage.setItem("anthropicBaseUrl", anthropicBaseUrlInput.value.trim());
      if (anthropicKeyInput) localStorage.setItem("anthropicApiKey", anthropicKeyInput.value.trim());
      if (anthropicModelInput) localStorage.setItem("anthropicModel", anthropicModelInput.value.trim());
      if (azureBaseUrlInput) localStorage.setItem("azureBaseUrl", azureBaseUrlInput.value.trim());
      if (azureKeyInput) localStorage.setItem("azureApiKey", azureKeyInput.value.trim());
      if (azureDeploymentInput) localStorage.setItem("azureDeployment", azureDeploymentInput.value.trim());
      if (azureApiVersionInput) localStorage.setItem("azureApiVersion", azureApiVersionInput.value.trim());
      if (copilotApiTokenInput) localStorage.setItem("copilotApiToken", sanitizeHeaderToken(copilotApiTokenInput.value));
      if (copilotApiBaseInput) localStorage.setItem("copilotApiBase", copilotApiBaseInput.value.trim());
      if (copilotApiModelInput) localStorage.setItem("copilotApiModel", copilotApiModelInput.value.trim());
      if (copilotModelSelect) localStorage.setItem("copilotModel", copilotModelSelect.value);
      if (devinModelSelect) localStorage.setItem("devinModel", devinModelSelect.value);
      if (antigravityModelSelect) localStorage.setItem("antigravityModel", antigravityModelSelect.value);
      if (acpModelSelect) localStorage.setItem("acpModel", acpModelSelect.value);
      // ブリッジ系プロバイダ（copilot/devin/antigravity/agent）はエージェント接続を有効化し、
      // API系（gemini/openai）は無効化する。プロバイダ選択が唯一の切替源
      const pv = providerSelect?.value || "gemini";
      if (endpointInput) {
        let ep = endpointInput.value.trim();
        if (!ep && BRIDGE_PROVIDERS.includes(pv)) ep = bridgeCandidates(pv)[0] || "";
        if (!ep && pv === "agent") ep = defaultAgentEndpoint() || "";
        endpointInput.value = ep;
        // agentEndpoint は「現プロバイダの送信先」として使われるため
        // ブリッジ系保存時のみ更新し、プロバイダ別の記憶にも残す
        if (PROVIDER_ENDPOINT_KEYS[pv]) {
          localStorage.setItem("agentEndpoint", ep);
          localStorage.setItem(PROVIDER_ENDPOINT_KEYS[pv], ep);
          endpointOwner = pv;
        }
      }
      if (tokenInput) localStorage.setItem("agentToken", tokenInput.value.trim());
      if (sendKeyInput) localStorage.setItem("agentSendKey", sendKeyInput.checked ? "1" : "0");
      if (devinApiKeyInput) {
        const dk = sanitizeHeaderToken(devinApiKeyInput.value);
        // HTTP ヘッダで送るため非Latin-1文字は不可（コピー混入の全角文字等を弾く）
        if (/[^\x00-\xff]/.test(dk)) {
          if (status) status.textContent = t("chat.devin.apiKeyInvalid");
          return;
        }
        devinApiKeyInput.value = dk;
        localStorage.setItem("devinApiKey", dk);
      }
      localStorage.setItem("agentEnabled", (pv === "copilot" || pv === "devin" || pv === "antigravity" || pv === "acp" || pv === "agent") ? "1" : "0");
      // 旧自動設定マーカーは廃止（エンドポイント欄が明示されるため不要）
      localStorage.removeItem("agentAutoConfig");
      if (BRIDGE_PROVIDERS.includes(pv)) void refreshBridgeStatus(pv);
      void refreshCliSetupStates();
      if (pv === "agent") void refreshAgentStatus();
      if (stepsInput) {
        localStorage.setItem("geminiToolMaxSteps", String(clampToolSteps(stepsInput.value)));
        stepsInput.value = String(getChatMaxToolSteps());
      }
      updateChatPanelVisibility();
      updateChatProviderLabel();
      if (status) status.textContent = t("common.saved");
    } catch (e) {
      if (status) status.textContent = t("common.saveError", { error: e.message });
    }
  });

  customInstructionsSaveButton?.addEventListener("click", () => {
    try {
      localStorage.setItem("chatCustomInstructions", customInstructionsInput?.value.trim() || "");
      if (customInstructionsStatus) customInstructionsStatus.textContent = t("common.saved");
    } catch (e) {
      if (customInstructionsStatus) customInstructionsStatus.textContent = t("common.saveError", { error: e.message });
    }
  });

  // 指示書（agents/skills）管理 UI を「追加指示」ペインへ描画する
  renderAiInstruments();

  // 「ハブインストーラーをダウンロード」ボタン — bridge-hub-setup.exe を DL して起動を待つ。
  // 旧ハブからの更新導線（offerHubInstall）が待機条件を差し替える場合がある
  document.querySelector("#bridge-hub-install")
    ?.addEventListener("click", () => void startHubInstall());

  // 「CLI を自動インストール」ボタン — ハブの /setup を呼び、
  // 検出状況 → 確認 → install ジョブの完了までを進行表示する
  document.querySelectorAll(".bridge-setup-install").forEach(btn => {
    btn.addEventListener("click", async () => {
      const holder = btn.closest("[data-for]");
      const provider = holder?.dataset.for || "";
      const note = holder?.querySelector(".bridge-setup-note");
      if (!BRIDGE_PROVIDERS.includes(provider)) return;
      btn.disabled = true;
      if (note) note.textContent = "";
      try {
        const st = await bridgeSetupRun(provider, "status");
        if (!st.ok) {
          if (note) note.textContent = st.message || "";
          return;
        }
        if (st.status?.cli_found) {
          if (note) note.textContent = t("chat.bridge.cliDetected", { path: st.status.cli_path || "" });
          void refreshBridgeStatus(provider);
          return;
        }
        if (!st.status?.auto_install) {
          if (note) note.textContent = st.status?.note || "";
          return;
        }
        if (!window.confirm(t("chat.bridge.installConfirm", { provider }))) return;
        if (note) note.textContent = t("chat.bridge.installing");
        const r = await bridgeSetupRun(provider, "install");
        if (r.ok) {
          if (note) note.textContent = t("chat.bridge.installDone", { path: r.result?.cli_path || "" });
          void refreshBridgeStatus(provider);
        } else if (note) {
          note.textContent = t("chat.bridge.installFailed",
            { error: r.result?.error || r.message || r.status || "" });
        }
      } finally {
        btn.disabled = false;
        void refreshCliSetupStates();
      }
    });
  });
  // CLI の対話ログイン（copilot login・devin auth login）はハブから代理実行
  // できないため、ハブの login アクションで別コンソールを開いてもらう
  document.querySelectorAll(".bridge-setup-login").forEach(btn => {
    btn.addEventListener("click", async () => {
      const holder = btn.closest("[data-for]");
      const provider = holder?.dataset.for || "";
      const note = holder?.querySelector(".bridge-setup-note");
      if (!BRIDGE_PROVIDERS.includes(provider)) return;
      btn.disabled = true;
      try {
        const r = await bridgeSetupRun(provider, "login");
        if (note) {
          note.textContent = r.ok
            ? (r.already ? t("chat.bridge.loginAlready") : t("chat.bridge.loginStarted"))
            : t("chat.bridge.loginFailed", { error: r.message || "" });
          void refreshCliSetupStates();
        }
      } finally {
        btn.disabled = false;
        void refreshCliSetupStates();
      }
    });
  });
}

// ---- 汎用 UI ブリッジ ----
// アプリ内の操作要素（id 付き button/input/select/textarea/a と data-* タブ）を列挙・操作する。
// AI ツール(listUiControls/controlUi)・E2E 検証・プラグイン共通の基盤。
// 新規 UI は「id またはタブ用 data-* 属性 + click/change/input ハンドラ」で実装すれば
// 自動的に一覧へ載り AI 制御可能になる（AGENTS.md「AI 制御可能な UI」参照）
const UI_TAB_TARGET_ATTRS = ["data-panel", "data-settings-panel", "data-manage-pane", "data-manage-sub", "data-tab"];
// 動的生成コンテンツ領域（レイヤー行・検索結果等）は行番号が不安定なため列挙しない。
// それらは setLayerVisible / focusLayer / setLayerFilter のような名前解決付き API で操作する
const UI_BRIDGE_SKIP_SELECTOR = "#layer-list, #camera-presets, #agent-plugin-list, #mcp-server-list, #search-results, #vector-search-results, #chat-messages, #info-content, #attr-content, #vector-attr-widget-list, #vector-attr-widget-head, .cesium-viewer";

// 要素を一意に指す controlUi 用セレクタを作る。id → タブ属性 → id祖先+クラス(+nth-of-type) の順
function uiBridgeTarget(el) {
  if (el.id) return `#${el.id}`;
  for (const attr of UI_TAB_TARGET_ATTRS) {
    const value = el.getAttribute(attr);
    if (value) return `[${attr}="${value}"]`;
  }
  const anchor = el.closest("[id]");
  if (!anchor) return null;
  const cls = [...el.classList].find(c => /^[a-zA-Z][\w-]*$/.test(c));
  let selector = `#${anchor.id} ${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}`;
  if (el.ownerDocument.querySelectorAll(selector).length > 1) {
    const index = [...el.parentElement.children].filter(c => c.tagName === el.tagName).indexOf(el) + 1;
    selector = `#${anchor.id} ${el.tagName.toLowerCase()}:nth-of-type(${index})`;
  }
  return selector;
}

function uiBridgeKind(el) {
  const tag = el.tagName.toLowerCase();
  if (tag === "input") return ["checkbox", "radio", "file", "range", "password"].includes(el.type) ? el.type : "input";
  if (tag === "button" && UI_TAB_TARGET_ATTRS.some(attr => el.hasAttribute(attr))) return "tab";
  return tag;
}

function uiBridgeLabel(el) {
  const clean = value => String(value || "").replace(/\s+/g, " ").trim();
  const direct = clean(el.getAttribute("aria-label")) || clean(el.title) || clean(el.placeholder) || clean(el.dataset?.i18n ? t(el.dataset.i18n) : "");
  if (direct) return direct;
  if (el.id) {
    const forLabel = el.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (forLabel && clean(forLabel.textContent)) return clean(forLabel.textContent);
  }
  const wrap = el.closest("label");
  if (wrap && clean(wrap.textContent)) return clean(wrap.textContent);
  return clean(el.textContent).slice(0, 80);
}

// listUiControls / controlUi(get) 共通の状態スナップショット。
// パスワード欄は値そのものを返さない（AIコンテキストにキーを持ち出さない）
function uiBridgeEntry(el, { brief = true } = {}) {
  const kind = uiBridgeKind(el);
  const entry = { target: uiBridgeTarget(el), kind, label: uiBridgeLabel(el) };
  if (el.disabled) entry.disabled = true;
  if (el.readOnly) entry.readonly = true;
  if (el.closest("[hidden]") !== null || el.offsetParent === null) entry.hidden = true;
  if (kind === "checkbox" || kind === "radio") {
    entry.checked = !!el.checked;
  } else if (kind === "select") {
    entry.value = el.value;
    entry.options = [...el.options].slice(0, 60).map(o => ({ value: o.value, label: (o.textContent || "").trim() }));
  } else if (kind === "password") {
    entry.hasValue = !!el.value;
  } else if (kind === "textarea") {
    entry.value = brief && el.value.length > 500 ? `${el.value.slice(0, 500)}…(${el.value.length}chars)` : el.value;
  } else if (kind === "input" || kind === "range") {
    entry.value = el.value;
  }
  const text = (el.textContent || "").replace(/\s+/g, " ").trim();
  if (text && (entry.label !== text)) entry.text = brief ? text.slice(0, 120) : text.slice(0, 2000);
  return entry;
}

// controlUi の target 解決。裸の id・"#id"・属性/子孫セレクタを受け付ける。
// "#<iframeId>/<セレクタ>" 形式は同一オリジン iframe の文書内を探す
function resolveUiControlTarget(target) {
  const raw = String(target || "").trim();
  if (!raw) return null;
  const fm = /^#([\w-]+)\/(.+)$/.exec(raw);
  let scope = document, body = raw;
  if (fm) {
    try { scope = document.getElementById(fm[1])?.contentDocument; } catch (_) { scope = null; }
    if (!scope) return null;
    body = fm[2].trim();
  }
  const id = body.replace(/^#/, "");
  if (/^[\w-]+$/.test(id)) {
    const byId = scope.getElementById(id);
    if (byId) return byId;
  }
  try { return scope.querySelector(body); } catch (e) { return null; }
}

// ローカルコマンド: AI接続前でも操作APIの動作確認ができる
async function handleLocalChatCommand(text) {
  const [command, ...args] = text.trim().split(/\s+/);
  if (command === "/fly") {
    const [lat, lng, height] = args.map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return t("command.flyUsage");
    void window.kasugaiApi?.flyTo?.({ latitude: lat, longitude: lng, height: Number.isFinite(height) ? height : undefined });
    return t("command.flyMoved", { lat, lng });
  }
  if (command === "/layers") {
    const items = window.kasugaiApi.listLayers();
    if (!items.length) return t("command.noLayers");
    return items.map(layer => `${layer.visible ? "●" : "○"} ${layer.title}`).join("\n");
  }
  if (command === "/layer") {
    const onoff = args[0];
    const name = args.slice(1).join(" ");
    if (!/^(on|off)$/i.test(onoff) || !name) return t("command.layerUsage");
    const on = /^on$/i.test(onoff);
    const ok = window.kasugaiApi.setLayerVisible(name, on);
    return ok ? t(on ? "command.layerShown" : "command.layerHidden", { name }) : t("command.layerNotFound", { name });
  }
  if (command === "/basemaps") {
    const items = window.kasugaiApi.listBasemaps();
    if (!items.length) return t("command.noBasemaps");
    return items.map(basemap => `${basemap.selected ? "●" : "○"} ${basemap.title}`).join("\n");
  }
  if (command === "/basemap") {
    const name = args.join(" ");
    if (!name) return t("command.basemapUsage");
    const ok = window.kasugaiApi.setBasemap(name);
    return ok ? t("command.basemapSet", { name }) : t("command.basemapNotFound", { name });
  }
  if (command === "/search") {
    const query = args.join(" ");
    if (!query) return t("command.searchUsage");
    const results = await window.kasugaiApi.searchLocation(query);
    if (!results.length) return t("search.noResults");
    const first = results[0];
    void flyToFeatureOrView(first.latitude, first.longitude);
    return t("command.searchResults", { list: results.map(item => `- ${item.title} (${item.address})`).join("\n") });
  }
  if (command === "/camera") {
    const camera = window.kasugaiApi.getCamera();
    if (!camera) return t("command.cameraFailed");
    return t("command.camera", {
      lat: camera.latitude.toFixed(5), lng: camera.longitude.toFixed(5), height: camera.height.toFixed(0),
      heading: camera.heading.toFixed(1), pitch: camera.pitch.toFixed(1)
    });
  }
  return null;
}

// AIが書き込むコードの適用前確認。コード全文を表示し、ユーザーが明示承認した場合のみ true。
// ストレージプラグインは読み込まれると kasugaiApi へフルアクセスできるため必須のガード
export function confirmPluginApply({ id, name, code }) {
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:9999;display:flex;align-items:center;justify-content:center;";
    const panel = document.createElement("div");
    panel.style.cssText = "background:#fff;color:#1d2b35;max-width:720px;width:90%;max-height:80vh;display:flex;flex-direction:column;border-radius:8px;padding:16px;gap:10px;box-shadow:0 8px 30px rgba(0,0,0,0.3);";
    const title = document.createElement("strong");
    title.textContent = t("agent.approveTitle", { name: name || id });
    const note = document.createElement("p");
    note.style.cssText = "margin:0;font-size:0.85em;color:#52636d;";
    note.textContent = t("agent.approveNote");
    const pre = document.createElement("pre");
    pre.style.cssText = "flex:1;overflow:auto;background:#f4f7f8;border:1px solid #dbe4e8;border-radius:4px;padding:8px;font-size:0.78em;margin:0;white-space:pre-wrap;word-break:break-all;";
    pre.textContent = code;
    const buttons = document.createElement("div");
    buttons.style.cssText = "display:flex;gap:8px;justify-content:flex-end;";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = t("agent.cancel");
    const apply = document.createElement("button");
    apply.type = "button";
    apply.textContent = t("agent.apply");
    apply.style.cssText = "background:#2f7d8c;color:#fff;border:0;border-radius:4px;padding:6px 14px;";
    const done = ok => { overlay.remove(); resolve(ok); };
    cancel.addEventListener("click", () => done(false));
    apply.addEventListener("click", () => done(true));
    overlay.addEventListener("click", event => { if (event.target === overlay) done(false); });
    buttons.append(cancel, apply);
    panel.append(title, note, pre, buttons);
    overlay.append(panel);
    document.body.append(overlay);
  });
}

// Markdown の最小レンダラ(renderMarkdownLite)は shared/kasc.js へ移設。
// ここでは同ファイルから import し再 export して公開面を維持する

// 資料モーダル（confirmPluginApply と同じオーバーレイ方式）。
// format=html は sandbox 属性のみの iframe で隔離して描画する
export function showReportModal({ title, format, content } = {}) {
  const isHtml = String(format || "").toLowerCase() === "html";
  const overlay = document.createElement("div");
  overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:9999;display:flex;align-items:center;justify-content:center;";
  const panel = document.createElement("div");
  panel.style.cssText = "background:#fff;color:#1d2b35;max-width:820px;width:92%;max-height:84vh;display:flex;flex-direction:column;border-radius:8px;padding:16px;gap:10px;box-shadow:0 8px 30px rgba(0,0,0,0.3);";
  const titleEl = document.createElement("strong");
  titleEl.textContent = title || t("report.title");
  const body = document.createElement("div");
  body.style.cssText = "flex:1;overflow:auto;border:1px solid #dbe4e8;border-radius:4px;padding:12px;font-size:0.9em;line-height:1.6;background:#fbfcfd;";
  if (isHtml) {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "");
    frame.style.cssText = "width:100%;height:100%;min-height:50vh;border:0;background:#fff;";
    frame.srcdoc = String(content ?? "");
    body.append(frame);
  } else {
    body.innerHTML = renderMarkdownLite(content);
  }
  const buttons = document.createElement("div");
  buttons.style.cssText = "display:flex;gap:8px;justify-content:flex-end;";
  const download = document.createElement("button");
  download.type = "button";
  download.textContent = t("report.download");
  download.style.cssText = "background:#2f7d8c;color:#fff;border:0;border-radius:4px;padding:6px 14px;";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = t("report.close");
  const done = () => overlay.remove();
  close.addEventListener("click", done);
  overlay.addEventListener("click", event => { if (event.target === overlay) done(); });
  download.addEventListener("click", () => {
    const blob = new Blob([String(content ?? "")], { type: isHtml ? "text/html" : "text/markdown" });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `${String(title || "report").replace(/[\\/:*?"<>|]/g, "_")}.${isHtml ? "html" : "md"}`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 10000);
  });
  buttons.append(download, close);
  panel.append(titleEl, body, buttons);
  overlay.append(panel);
  document.body.append(overlay);
}

// Gemini へ公開するツール定義。実行は window.kasugaiApi に委譲する
const CHAT_TOOLS = [{
  functionDeclarations: [
    {
      name: "flyTo",
      description: "地図カメラを指定座標へ移動する。height/pitch省略時はドローン視点(対象地上+200m・ピッチ-30°)になる",
      parameters: {
        type: "OBJECT",
        properties: {
          latitude: { type: "NUMBER", description: "緯度(度)" },
          longitude: { type: "NUMBER", description: "経度(度)" },
          height: { type: "NUMBER", description: "カメラ高さ(m)。省略時は対象地上+200m" },
          pitch: { type: "NUMBER", description: "ピッチ(度)。省略時は-30(ドローン視点)。-90で真上から俯瞰" },
          heading: { type: "NUMBER", description: "方位(度)" },
        },
        required: ["latitude", "longitude"],
      },
    },
    {
      name: "setLayerVisible",
      description: "レイヤ名を指定して表示/非表示を切り替える",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "レイヤ名(listLayersで確認)" },
          visible: { type: "BOOLEAN", description: "trueで表示、falseで非表示" },
        },
        required: ["name", "visible"],
      },
    },
    {
      name: "setLayersVisible",
      description: "複数レイヤの表示/非表示を1回のバッチで切り替える。統合レイヤやテーマ操作など、多数レイヤを同時に切り替える場合に使う",
      parameters: {
        type: "OBJECT",
        properties: {
          changes: {
            type: "ARRAY",
            description: "変更指定の配列。各要素は name(レイヤ名/ID)と visible を持つ",
            items: {
              type: "OBJECT",
              properties: {
                name: { type: "STRING", description: "レイヤ名またはID(listLayersで確認)" },
                visible: { type: "BOOLEAN", description: "trueで表示、falseで非表示" },
              },
              required: ["name", "visible"],
            },
          },
        },
        required: ["changes"],
      },
    },
    {
      name: "setLayerLegendVisible",
      description: "レイヤーの凡例(条件別シンボル)単位で表示/非表示を切り替える。style=(QML)の単一・分類・段階・ルールベースレンダラを持つレイヤーで有効(ヒートマップ/クラスタ表示は対象外)。凡例ラベルは listLayers の legend で確認できる。QML ラベル(配置/縮尺/背景/衝突回避等)は各エンジンが自動適用する",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "レイヤ名(listLayersで確認)" },
          label: { type: "STRING", description: "凡例ラベルまたはシンボル名(listLayersのlegendで確認)" },
          visible: { type: "BOOLEAN", description: "trueで表示、falseで非表示" },
        },
        required: ["name", "label", "visible"],
      },
    },
    {
      name: "listLayers",
      description: "登録されているレイヤ一覧(名前・表示状態)を取得する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "focusLayer",
      description: "レイヤ名またはIDを指定し、レイヤ全体が画面に収まるようカメラを移動する。非表示レイヤーは自動で表示してから移動する",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "レイヤ名またはID(listLayersで確認)" },
        },
        required: ["name"],
      },
    },
    {
      name: "getCamera",
      description: "現在のカメラ位置(緯度・経度・高さ・方位・ピッチ)を取得する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "listBasemaps",
      description: "選択可能なベースマップ(背景地図)の一覧と現在の選択を取得する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "setBasemap",
      description: "ベースマップ(背景地図)を名前またはIDで切り替える。特殊値: \"none\"=ベースマップなし(地表は通常描画・背景地図タイルのみ非表示)、\"transparent\"=ベースマップ透明(地表・大気・背景を透明にしてドレープ画像だけ残す)",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "ベースマップ名またはID(listBasemapsで確認)。none=ベースマップなし / transparent=ベースマップ透明 も指定可" },
        },
        required: ["name"],
      },
    },
    {
      name: "searchLocation",
      description: "住所・地名・施設名を検索し、候補(名称・住所・緯度経度)を返す。検索後はflyToまたはflyToFeatureで移動できる",
      parameters: {
        type: "OBJECT",
        properties: {
          query: { type: "STRING", description: "検索語(例: 春日井市役所)" },
          provider: { type: "STRING", description: "検索プロバイダ(省略時は検索タブの選択): gsi/google/places/osm/yahoo (google=Geocoding+Placesハイブリッド、places=Placesのみ、osm=OpenStreetMap Nominatim。osmは2Dエンジンのみ)" },
        },
        required: ["query"],
      },
    },
    {
      name: "flyToFeature",
      description: "指定座標が画面中央に来るようにカメラを後退補正して移動する。地点・地物を見せたい場合はこちら。height/pitch省略時はドローン視点(対象地上+200m・ピッチ-30°)になる",
      parameters: {
        type: "OBJECT",
        properties: {
          latitude: { type: "NUMBER", description: "緯度(度)" },
          longitude: { type: "NUMBER", description: "経度(度)" },
          height: { type: "NUMBER", description: "カメラ高さ(m)。省略時は対象地上+200m" },
          pitch: { type: "NUMBER", description: "ピッチ(度)。省略時は-30(ドローン視点)" },
          heading: { type: "NUMBER", description: "方位(度)" },
        },
        required: ["latitude", "longitude"],
      },
    },
    {
      name: "zoomToExtent",
      description: "緯度経度の矩形範囲(west/south/east/north)が画面に収まるようカメラを移動する(矩形ズーム相当)",
      parameters: {
        type: "OBJECT",
        properties: {
          west: { type: "NUMBER", description: "西端経度(度)" },
          south: { type: "NUMBER", description: "南端緯度(度)" },
          east: { type: "NUMBER", description: "東端経度(度)" },
          north: { type: "NUMBER", description: "北端緯度(度)" },
        },
        required: ["west", "south", "east", "north"],
      },
    },
    {
      name: "flyToPreset",
      description: "登録済みのカメラプリセット名を指定して移動する。listCameraPresetsで一覧を確認できる",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "プリセット名" },
        },
        required: ["name"],
      },
    },
    {
      name: "listCameraPresets",
      description: "登録済みカメラプリセット名の一覧を取得する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "setTerrain",
      description: "地形(DEM)表示のON/OFF",
      parameters: {
        type: "OBJECT",
        properties: {
          enabled: { type: "BOOLEAN" },
        },
        required: ["enabled"],
      },
    },
    {
      name: "setEffect",
      description: "表示効果のON/OFF。nameは lighting(地形照明) translucency(地下透過) fog(霧) atmosphere(大気) shadows(影) depthTest(地形深度テスト) groundAtmosphere(地表大気) fxaa ao(環境光遮蔽) bloom bw(モノクロ) edge(エッジ検出) nightvision(暗視) lensflare(レンズフレア) dof(被写界深度) blur(ぼかし) brightness(輝度) depthview(深度可視化) silhouette(選択地物の縁取り) のいずれか",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          enabled: { type: "BOOLEAN" },
        },
        required: ["name", "enabled"],
      },
    },
    {
      name: "setUnderground",
      description: "地下表示の設定。transparencyは地表の透過率0〜1、diveは地下への移動許可",
      parameters: {
        type: "OBJECT",
        properties: {
          transparency: { type: "NUMBER", description: "0〜1" },
          dive: { type: "BOOLEAN" },
        },
      },
    },
    {
      name: "setClip",
      description: "カメラ中心に断面クリップを作成・解除する。typeは ns ew h clear のいずれか",
      parameters: {
        type: "OBJECT",
        properties: {
          type: { type: "STRING", description: "ns / ew / h / clear" },
        },
        required: ["type"],
      },
    },
    {
      name: "listFlyPaths",
      description: "登録済みフライパス(巡視ルート)の一覧を取得する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "playFlyPath",
      description: "フライパス(巡視ルート)を名前または番号で再生し、Flyモードで自動走行する",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "フライパス名(listFlyPathsで確認)" },
        },
        required: ["name"],
      },
    },
    {
      name: "stopFly",
      description: "Flyモード・フライパス再生を停止してOrbit(3D)モードに戻る",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "setFlySettings",
      description: "フライパスの速度・高度・ピッチ等を変更する。name省略時は再生中（なければ選択中）のルートが対象。「もっと速く/ゆっくり」「高度を上げて」等に使う",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "フライパス名(省略時は再生中/選択中のルート)" },
          speed: { type: "NUMBER", description: "走行速度(km/h)" },
          agl: { type: "NUMBER", description: "地上高の目標値(m)。地形に追従したままルート全体の地上高を変える。「地上50mで飛んで」等はこちら" },
          height: { type: "NUMBER", description: "カメラの高さオフセット(m・ルート高度からの相対値。絶対的な地上高を変えたい場合はaglを使う)" },
          pitch: { type: "NUMBER", description: "カメラピッチ(度・-85〜0)" },
          loop: { type: "BOOLEAN", description: "ループ再生" },
          view: { type: "STRING", description: "視点: camera(一人称)/center(ルート中心俯瞰)" },
        },
      },
    },
    {
      name: "addFlyPath",
      description: "GeoJSONのLineStringから飛行ルート(フライパス)を作成する。描画ルートとして保存され、listFlyPathsで確認・playFlyPathで再生できる。「○○を巡るルートを作って」「このルートで飛んで」等に使う",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "ルート名" },
          geojson: { type: "OBJECT", description: "LineStringまたはMultiLineStringを含むGeoJSON(FeatureCollection/Feature/ジオメトリいずれも可)。座標は[経度,緯度,高度(省略可)]" },
          speed: { type: "NUMBER", description: "走行速度(km/h・省略時はルート総距離から自動設定: 80〜2000)" },
          height: { type: "NUMBER", description: "カメラの高さオフセット(m・省略時0)" },
          pitch: { type: "NUMBER", description: "カメラピッチ(度・省略時-10)" },
          loop: { type: "BOOLEAN", description: "ループ再生(省略時false)" },
          view: { type: "STRING", description: "視点: camera(一人称・既定)/center(ルート中心俯瞰)" },
        },
        required: ["name", "geojson"],
      },
    },
    {
      name: "flyRoute",
      description: "地点A→B(C経由等)の飛行ルートを自動生成してFlyモードで再生する。waypointsに座標・地名(query)・読込済み地物名(feature)を混在指定でき、地名は自動でジオコーディングされる。経由地間は直線補間し、地形標高をサンプリングして山岳部でも埋まらない高度を各点に付与する(2Dエンジンでは標高サンプリングなしのカメラ巡回のみ)。「AからBまで飛んで」「Cを経由して」等に使う。addFlyPath+playFlyPathの高レベル版",
      parameters: {
        type: "OBJECT",
        properties: {
          waypoints: {
            type: "ARRAY",
            description: "経由地の配列(2件以上・順に飛行)。各要素は {latitude,longitude,height?} ・ {query:\"地名・住所\"} ・ {feature:\"読込済み地物の属性値\"} のいずれか。heightはその地点の地上高(m)",
            items: {
              type: "OBJECT",
              properties: {
                latitude: { type: "NUMBER" },
                longitude: { type: "NUMBER" },
                height: { type: "NUMBER", description: "その地点の地上高(m)" },
                query: { type: "STRING", description: "地名・住所・施設名(ジオコーディング)" },
                feature: { type: "STRING", description: "読込済みベクトル地物の属性値(vectorSearch)" },
                name: { type: "STRING", description: "地点名(座標指定時のラベル、またはqueryの代替)" },
              },
            },
          },
          name: { type: "STRING", description: "ルート名(省略時は「起点→終点」)" },
          agl: { type: "NUMBER", description: "各地点の既定地上高(m・省略時は総距離から自動: 短距離50m〜長距離10000m)" },
          spacing: { type: "NUMBER", description: "ルート補間間隔(m・省略時200)" },
          speed: { type: "NUMBER", description: "走行速度(km/h・省略時は総距離から自動: 短距離80〜長距離2000・戦闘機並み)" },
          height: { type: "NUMBER", description: "カメラ高さオフセット(m・省略時0)" },
          pitch: { type: "NUMBER", description: "カメラピッチ(度・省略時-10)" },
          loop: { type: "BOOLEAN", description: "ループ再生(省略時false)" },
          view: { type: "STRING", description: "視点: camera(一人称・既定)/center(ルート中心俯瞰)" },
          autoplay: { type: "BOOLEAN", description: "生成後すぐ再生(省略時true)" },
          provider: { type: "STRING", description: "地名解決プロバイダ(gsi/google/places/yahoo・省略時は検索タブの選択)" },
        },
        required: ["waypoints"],
      },
    },
    {
      name: "vectorSearch",
      description: "読み込み済みベクトルデータ(GeoJSON等)の属性を検索し、該当する属性名・値・位置を返す。結果の緯度経度へはflyToFeatureで移動できる",
      parameters: {
        type: "OBJECT",
        properties: {
          query: { type: "STRING", description: "検索語(属性名や値の一部)" },
        },
        required: ["query"],
      },
    },
    {
      name: "getShareUrl",
      description: "現在のカメラ位置・プロジェクトを含む共有URLを取得する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "buildShareUrl",
      description: "指定した座標・視点の共有URLを組み立てる。省略した引数は現在視点を使う。資料の各節に視点別パーマリンクを埋め込むときに使う",
      parameters: {
        type: "OBJECT",
        properties: {
          latitude: { type: "NUMBER", description: "緯度(度)" },
          longitude: { type: "NUMBER", description: "経度(度)" },
          height: { type: "NUMBER", description: "カメラ高さ(m)" },
          pitch: { type: "NUMBER", description: "ピッチ(度)" },
          heading: { type: "NUMBER", description: "方位(度)" },
          project: { type: "STRING", description: "プロジェクトID(省略時は現在のプロジェクト)" },
        },
        required: ["latitude", "longitude"],
      },
    },
    {
      name: "showReport",
      description: "生成した資料(Markdown/HTML)をモーダル表示しダウンロード可能にする。「資料を作って」等の指示に対し、平面・内容・解決案の構成で content に本文を入れる",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "資料タイトル" },
          format: { type: "STRING", description: "markdown または html(省略時markdown)" },
          content: { type: "STRING", description: "資料本文。各節に視点パーマリンクを含める" },
        },
        required: ["title", "content"],
      },
    },
    {
      name: "listProjects",
      description: "切替可能なプロジェクト一覧を取得する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "registerProject",
      description: "ローカルPC上の .kasc+canvas_data/ プロジェクトを Canvas へ登録し projectId を返す。QGIS geo_webview の kasugaiExport 出力などを取り込むときに使う。path は .kasc ファイルの絶対パス。登録後は switchProject で切り替えられる。ローカルサーバー版のみ",
      parameters: {
        type: "OBJECT",
        properties: {
          path: { type: "STRING", description: ".kasc ファイルのローカル絶対パス" },
        },
        required: ["path"],
      },
    },
    {
      name: "switchProject",
      description: "プロジェクトを切り替える。レイヤ・カメラプリセット等の設定全体が入れ替わるので、ユーザーが明示した場合のみ使う",
      parameters: {
        type: "OBJECT",
        properties: {
          projectId: { type: "STRING", description: "プロジェクトID(listProjectsで確認)" },
        },
        required: ["projectId"],
      },
    },
    {
      name: "toggleDrawMode",
      description: "Drawモード(地図上へのルート描画)をON/OFFする",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "applyInspector",
      description: "インスペクターの設定テキスト(.kasc形式)を登録・適用する。plugin: <id> | key=value 行でカタログ/ストレージのプラグインをそのプロジェクト限定で起動できる(id は listPlugins の catalog で確認)。データレイヤー行のhttp(s) URLは適用前に実在確認され、到達不能なものがあると拒否される。設定全体が上書きされるので、ユーザーが明示した場合のみ使う",
      parameters: {
        type: "OBJECT",
        properties: {
          text: { type: "STRING", description: ".kasc形式の設定テキスト" },
        },
        required: ["text"],
      },
    },
    {
      name: "exportInspector",
      description: "現在の設定を.kascファイルとしてエクスポート(ダウンロード)する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "lizmapConvert",
      description: "Lizmap Web Client の地図URL・サービスURL・getProjectConfig URLを .kasc へ変換し、本文・警告・レイヤ数を返す。地図へは適用しない。WMSモードはQMLをサーバ側再現、WFSモードは公開FeatureTypeをベクターとして取り込む",
      parameters: {
        type: "OBJECT",
        properties: {
          url: { type: "STRING", description: "Lizmap の /view/map?repository=…&project=…、service URL、または getProjectConfig URL。configJson の metadata から推定できる場合は省略可" },
          repository: { type: "STRING", description: "URLに無い場合の repository" },
          project: { type: "STRING", description: "URLに無い場合の project" },
          vectorMode: { type: "STRING", description: "wms(既定)=WMS描画優位 / wfs=WFSベクター優位" },
          capabilities: { type: "BOOLEAN", description: "WMS GetCapabilities からタイトル・グループ・順序も取得するか(既定true)" },
          configJson: { type: "STRING", description: "省略可。Lizmapプラグイン出力 .qgs.cfg の JSON 文字列。指定時は getProjectConfig を省略し、この設定を直接変換する" },
          qgsXml: { type: "STRING", description: "省略可。対になる QGIS プロジェクト .qgs の XML 文字列。Capabilities 未取得時にグループ・順序・プロジェクトタイトルと WFSLayers 公開設定を補完する" },
        },
      },
    },
    {
      name: "lizmapApply",
      description: "Lizmap プロジェクトを .kasc へ変換して現在の Canvas プロジェクトへ適用する。mode=replace はインスペクタ全体を置き換え、mode=append は既存設定へレイヤ行だけ追加する。replace は現在設定が失われるためユーザーが明示した場合のみ使う",
      parameters: {
        type: "OBJECT",
        properties: {
          url: { type: "STRING", description: "Lizmap の /view/map?repository=…&project=…、service URL、または getProjectConfig URL。configJson の metadata から推定できる場合は省略可" },
          repository: { type: "STRING", description: "URLに無い場合の repository" },
          project: { type: "STRING", description: "URLに無い場合の project" },
          vectorMode: { type: "STRING", description: "wms(既定)=WMS描画優位 / wfs=WFSベクター優位" },
          capabilities: { type: "BOOLEAN", description: "WMS GetCapabilities からタイトル・グループ・順序も取得するか(既定true)" },
          configJson: { type: "STRING", description: "省略可。Lizmapプラグイン出力 .qgs.cfg の JSON 文字列。指定時は getProjectConfig を省略し、この設定を直接変換する" },
          qgsXml: { type: "STRING", description: "省略可。対になる QGIS プロジェクト .qgs の XML 文字列。Capabilities 未取得時にグループ・順序・プロジェクトタイトルと WFSLayers 公開設定を補完する" },
          mode: { type: "STRING", description: "replace(既定)=現在のインスペクタを置換 / append=既存へレイヤ追加" },
        },
      },
    },
    {
      name: "lizmapOpen",
      description: "指定した Lizmap プロジェクトの正確な正本画面(/view/map?repository=…&project=…)を新しいタブで開く。ログイン・ユーザー管理は Lizmap 側で行う",
      parameters: {
        type: "OBJECT",
        properties: {
          url: { type: "STRING", description: "Lizmap の地図/サービス/getProjectConfig URL" },
          repository: { type: "STRING", description: "URLに無い場合の repository" },
          project: { type: "STRING", description: "URLに無い場合の project" },
        },
        required: ["url"],
      },
    },
    {
      name: "lizmapStatus",
      description: "Lizmap 連携の診断状態を返す。LIZMAPタブ・kasugaiApi メソッド・インスペクタ内 link: Lizmap・ベースマップコントロールの Lizmap ボタン・バックエンドプロキシ機能を確認できる",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "checkUpdate",
      description: "アプリの最新バージョンを確認する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "installUpdate",
      description: "最新版をインストールする(更新がある場合のみ有効)",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "bridgeSetup",
      description: "ブリッジハブ(127.0.0.1)経由でブリッジ系プロバイダ用CLIの導入状況確認・自動インストールを行う。action=status(既定)は対象プロバイダのCLI検出状況と自動化可否を返し、action=installは公式手順でCLIを自動導入する(copilot/devinのみ・antigravityは案内のみ)。installはPCにソフトウェアをインストールするため、ユーザーが明示的に導入を求めた場合のみ使う(実行前に確認ダイアログが出る)",
      parameters: {
        type: "OBJECT",
        properties: {
          provider: { type: "STRING", description: "copilot / devin / antigravity" },
          action: { type: "STRING", description: "status(既定) / install" },
        },
        required: ["provider"],
      },
    },
    {
      name: "delegateTask",
      description: "作業を外部エージェントへ委譲し結果を受け取る。bridge-hub(127.0.0.1:8511)経由で ACP 系エージェント(copilot/devin/acp)や antigravity を駆動する。ファイル編集・コード生成・調査等の重いエージェント作業向け。地図操作は自分で行うこと(委譲先が actions を返した場合は結果に含まれるので自分で実行する)",
      parameters: {
        type: "OBJECT",
        properties: {
          provider: { type: "STRING", description: "委譲先: copilot / devin / acp / antigravity(bridge-hub が advertise しているもの)" },
          task: { type: "STRING", description: "エージェントへ依頼する作業内容。目的・対象・期待する成果を具体的に記述する" },
          model: { type: "STRING", description: "省略可。委譲先エージェントで使うモデルID(省略時はエージェント既定)" },
        },
        required: ["provider", "task"],
      },
    },
    {
      name: "runCode",
      description: "ブラウザ内サンドボックスでJavaScriptを実行し、戻り値とconsole出力を返す。データ加工・集計・座標計算などに使う。api.flyTo(...)等の地図操作APIが非同期で呼べる(api.<関数名>はkasugaiApiと同じ)。例: const layers = await api.listLayers(); return layers.length; ※DOM・localStorage・外部fetchは不可",
      parameters: {
        type: "OBJECT",
        properties: {
          code: { type: "STRING", description: "実行するJavaScript。returnで値を返す。await使用可" },
        },
        required: ["code"],
      },
    },
    {
      name: "speak",
      description: "テキストを音声で読み上げる。AIチャットのプロバイダに音声合成(TTS)キーがあればそのエンドポイント(さくらAIEngine=VOICEVOX系ボイス/OpenAI互換=tts)で生成し、無ければブラウザ内蔵のWeb Speech APIで読み上げる(無料・常時利用可)。案内文のナレーションやフライパス中の音声ガイドに使う",
      parameters: {
        type: "OBJECT",
        properties: {
          text: { type: "STRING", description: "読み上げるテキスト" },
          voice: { type: "STRING", description: "省略可。ボイス名(さくら: ずんだもん/春日部つむぎ/冥鳴ひまり等・OpenAI互換: alloy等)" },
        },
        required: ["text"],
      },
    },
    {
      name: "addLayer",
      description: "ベクターレイヤを追加して即座に適用する。type: geojson(既定)/layer/geoparquet/flatgeobuf/gpkg/duckdb/sql/ogrsql/kml/kmz/wfs/shp/csv/tsv/image/model/geotiff(cog/tiff)。target は duckdb・sql・ogrsql 以外はURLまたは canvas_data/相対パス、sql・ogrsql は SELECT 文(ogrsql は OGR SQL 方言で FROM=レイヤー名/canvas_data パス)。wfs は options に typename= が必須(version=/maxfeatures=/cql_filter= も指定可)、shp は .zip 一式または .shp+sidecar のURL。duckdb には options で where=/limit=/format=/bbox=auto 等を指定可。geotiff/cog/tiff は GeoTIFF・COG ラスタをオーバーレイ表示する(Cesium エンジンのみ・options で mode=auto|tiles|overlay・opacity=・maxsize= 等)。http(s) URL は実行前に実在確認され、到達不能なものは拒否されるため確実に存在するURLのみ指定する。追加はインスペクター設定に反映されるのでユーザーが明示した場合のみ使う",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "レイヤ名" },
          target: { type: "STRING", description: "データのURLまたは canvas_data/ファイル名(sql:/ogrsql: の場合は SELECT 文)" },
          type: { type: "STRING", description: "geojson/layer/geoparquet/flatgeobuf/gpkg/duckdb/sql/ogrsql/kml/kmz/wfs/shp/csv/tsv/image/model/geotiff/cog/tiff (省略時 geojson)" },
          options: { type: "STRING", description: "省略可。wfs: の typename=/version=/maxfeatures=/cql_filter=、duckdb: の where=/limit=/format=/bbox=auto/proxy=on、render=primitive、geotiff: の mode=/opacity=/maxsize=/bands=、attr=出典 等(|区切り。where= は必ず最後に指定=以降は行末までが式)" },
        },
        required: ["title", "target"],
      },
    },
    {
      name: "addGeoJsonLayer",
      description: "GeoJSONレイヤをURL指定で追加して即座に適用する(urlはcanvas_data/相対パスまたは外部URL)。他形式は addLayer を使う。http(s) URL は実行前に実在確認され、到達不能なものは拒否されるため確実に存在するURLのみ指定する。追加はインスペクター設定に反映されるのでユーザーが明示した場合のみ使う",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "レイヤ名" },
          url: { type: "STRING", description: "GeoJSONのURLまたは canvas_data/ファイル名" },
        },
        required: ["title", "url"],
      },
    },
    {
      name: "shutdownApp",
      description: "アプリを停止する。確認ダイアログが出るのでユーザーが最終判断する。破壊的操作のためユーザーが明示した場合のみ使う",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "savePlugin",
      description: "KASUGAI Canvas の拡張機能(プラグイン)をブラウザ内ストレージに保存・有効化する自己拡張ツール。code は export async function init(api, manifest){} 形式のESモジュール。api は kasugaiApi で getCesium/getViewer/registerPluginLayer/getPluginDataSource/setPluginLayerData/addDataLayer/addLayer/listLayers/flyTo/on(イベント) 等が使える。保存前にユーザーへコード確認ダイアログが出る。既存idは上書き更新になり再読み込みされる",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "プラグインID(半角英数・ハイフン・アンダースコア)" },
          name: { type: "STRING", description: "表示名" },
          code: { type: "STRING", description: "プラグインのESモジュールコード全文" },
          layer: { type: "OBJECT", description: "省略可。{title,group,format:\"entities\"|\"geojson\",visible,scope:\"app\"|\"project\",style:\"QGISスタイル(.qml)のURL(任意・geojson形式のみ)\"}。指定するとプラグイン専用レイヤーが自動登録され setPluginLayerData/getPluginDataSource で使える" },
          enable: { type: "BOOLEAN", description: "省略時true。falseで保存のみ(読み込まない)" },
        },
        required: ["id", "code"],
      },
    },
    {
      name: "listPlugins",
      description: "起動中・保存済みプラグインの一覧(id/name/source/enabled/lastError)と、.kasc の plugin: 行で指定できる同梱プラグインカタログ(catalog: id/name/version/auto)を取得する",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "getPluginCode",
      description: "保存済みプラグインのコードと設定を取得する。修正して savePlugin で再保存する修正ループに使う",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "プラグインID(listPluginsで確認)" },
        },
        required: ["id"],
      },
    },
    {
      name: "removePlugin",
      description: "保存済みプラグインを削除する。確認ダイアログが出るのでユーザーが最終判断する",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "プラグインID(listPluginsで確認)" },
        },
        required: ["id"],
      },
    },
    {
      name: "setPluginEnabled",
      description: "保存済みプラグインの有効/無効を切り替える",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "プラグインID(listPluginsで確認)" },
          enabled: { type: "BOOLEAN" },
        },
        required: ["id", "enabled"],
      },
    },
    {
      name: "publishPlugin",
      description: "保存済みプラグインを配布用 PLUGIN/ に書き込み全利用者に公開する(ローカルサーバー版のみ・取り消しは開発者作業)。確認ダイアログが出るのでユーザーが最終判断する",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "プラグインID(listPluginsで確認)" },
        },
        required: ["id"],
      },
    },
    {
      name: "fetchData",
      description: "外部URLからテキスト/JSON/CSV等のデータを取得する(CORS許可サイトのみ・約400KBで打切り)。取得データは runCode で加工し addDataLayer で表示できる",
      parameters: {
        type: "OBJECT",
        properties: {
          url: { type: "STRING", description: "取得するURL(http/https)" },
        },
        required: ["url"],
      },
    },
    {
      name: "getLayerGeoJson",
      description: "読み込み済みレイヤーの地物をGeoJSONで取得する。属性検索より前にデータ全体が必要な時・変換加工の入力に使う",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "レイヤ名またはID(listLayersで確認)" },
        },
        required: ["name"],
      },
    },
    {
      name: "getLayerFilteredGeoJson",
      description: "レイヤーの where= フィルタ適用後・実際に地図へ表示中の地物だけをGeoJSONで取得する。getLayerGeoJson はフィルタ前のフルソースを返す。「今表示されている地物」「フィルタで残っている値」の確認に使う",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "レイヤ名またはID(listLayersで確認)" },
        },
        required: ["name"],
      },
    },
    {
      name: "exportLayer",
      description: "レイヤーをファイルとしてダウンロード出力する（ブラウザのダウンロードに保存）。format: geojson(既定)/csv/tsv/kml/polyline/fgb/shp。csv・tsv はジオメトリを WKT 列として出力（QGIS の CSV エクスポート互換）、kml は GoogleEarth 向け、polyline は LineString/MultiLineString を Google Encoded Polyline（XY・1e5）で出力、fgb は FlatGeobuf バイナリ、shp はジオメトリ種別ごとの Shapefile を .zip に同梱",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "レイヤ名またはID(listLayersで確認)" },
          format: { type: "STRING", description: "出力形式 geojson/csv/tsv/kml/polyline/fgb/shp（省略時 geojson）" },
        },
        required: ["name"],
      },
    },
    {
      name: "spatialSelect",
      description: "範囲（ポリゴン/矩形/円）内にある読込済みベクター地物を選択する。region は GeoJSON Polygon/MultiPolygon/Feature、{bbox:[西,南,東,北]}、{center:[lng,lat],radiusMeters} のいずれか。省略時はユーザーが最後に描いた範囲を使う。結果は地図上でハイライトされる",
      parameters: {
        type: "OBJECT",
        properties: {
          layer: { type: "STRING", description: "対象レイヤ名またはID（省略時は全ベクターレイヤ）" },
          region: { type: "STRING", description: "範囲指定（GeoJSON polygon / {\"bbox\":[w,s,e,n]} / {\"center\":[lng,lat],\"radiusMeters\":m}）" },
        },
      },
    },
    {
      name: "aggregateWithin",
      description: "範囲内の地物を属性で集計（ポリゴン内集計・空間結合）。件数だけでなく groupField 指定でカテゴリ別、valueField 指定で sum/avg/min/max も取れる。region 指定は spatialSelect と同じ",
      parameters: {
        type: "OBJECT",
        properties: {
          layer: { type: "STRING", description: "対象レイヤ名またはID（省略時は全ベクターレイヤ）" },
          region: { type: "STRING", description: "範囲指定（GeoJSON polygon / {\"bbox\":[w,s,e,n]} / {\"center\":[lng,lat],\"radiusMeters\":m}）" },
          groupField: { type: "STRING", description: "グループ化する属性名（省略時は全体集計）" },
          valueField: { type: "STRING", description: "合計/平均/最小/最大を取る数値属性名" },
        },
      },
    },
    {
      name: "createBuffer",
      description: "地物・描画範囲に一定距離のバッファ（帯）を生成し新規レイヤーとして追加する。geometry は GeoJSON geometry/Feature。範囲指定（bbox/center+radiusMeters）も可。省略時は最後の選択範囲をバッファする。生成物は spatialSelect/aggregateWithin の region として続けて使える",
      parameters: {
        type: "OBJECT",
        properties: {
          geometry: { type: "STRING", description: "対象ジオメトリ（GeoJSON geometry/Feature、または {\"center\":[lng,lat]}・{\"bbox\":[w,s,e,n]} 形式）" },
          radiusMeters: { type: "NUMBER", description: "バッファ距離(m)" },
          title: { type: "STRING", description: "生成レイヤー名" },
        },
        required: ["radiusMeters"],
      },
    },
    {
      name: "addDataLayer",
      description: "GeoJSONオブジェクトを新規レイヤーとして直接表示する(URL不要の一時レイヤー・.kascには含まれない)。Point/LineString/Polygon/Multi* いずれのジオメトリも描画できる。座標は必ず[経度,緯度]の順(緯度経度ではない)。featureのpropertiesに simplestyle 属性(marker-color/marker-size/stroke/fill/fill-opacity/description等)を入れると色分け・ポップアップを制御できる",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "レイヤ名" },
          geojson: { type: "OBJECT", description: "GeoJSONオブジェクト(FeatureCollection推奨・単体Featureやジオメトリも可)" },
        },
        required: ["title", "geojson"],
      },
    },
    {
      name: "removeDataLayer",
      description: "addDataLayerで追加した一時レイヤーを削除する",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "レイヤ名またはID" },
        },
        required: ["name"],
      },
    },
    {
      name: "searchPlaces",
      description: "Google Places API(テキスト検索)で施設・店舗・観光地等を検索する。Maps APIキー設定時のみ利用可。検索後はflyToまたはflyToFeatureで移動できる",
      parameters: {
        type: "OBJECT",
        properties: {
          query: { type: "STRING", description: "検索語(例: 春日井市 カフェ)" },
        },
        required: ["query"],
      },
    },
    {
      name: "openStreetView",
      description: "指定座標の Google ストリートビューを別タブで開く。Maps APIキー設定時のみ利用可",
      parameters: {
        type: "OBJECT",
        properties: {
          latitude: { type: "NUMBER", description: "緯度(度)" },
          longitude: { type: "NUMBER", description: "経度(度)" },
        },
        required: ["latitude", "longitude"],
      },
    },
    {
      name: "listDataFiles",
      description: "プロジェクトの canvas_data/ フォルダ内ファイル一覧(名前・サイズ・更新時刻)を取得する。ローカルサーバー版のみ利用可",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "saveDataFile",
      description: "テキスト内容をプロジェクトの canvas_data/ フォルダへ保存する(.geojson等・サブフォルダ可)。既存ファイルの上書き時はユーザー確認が出る。ローカルサーバー版のみ利用可",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "canvas_data/ 以下のファイル名(例: route.geojson, sub/out.txt)" },
          content: { type: "STRING", description: "保存するテキスト内容" },
        },
        required: ["name", "content"],
      },
    },
    {
      name: "deleteDataFile",
      description: "canvas_data/ フォルダ内のファイルを削除する。実行前にユーザー確認が出る。ローカルサーバー版のみ利用可",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "canvas_data/ 以下のファイル名" },
        },
        required: ["name"],
      },
    },
    {
      name: "setToolMaxSteps",
      description: "ツール実行の上限往復数を変更する。1回の指示でエージェントが繰り返せるツール実行の回数(1-20)。ユーザーが上限の引き上げ・引き下げを求めたときに使う",
      parameters: {
        type: "OBJECT",
        properties: {
          steps: { type: "NUMBER", description: "新しい上限往復数(1-20)" },
        },
        required: ["steps"],
      },
    },
    {
      name: "setLayerFilter",
      description: "クエリ系レイヤー(duckdb/sql/ogrsql/gpkg等)の絞り込み条件を変更する。レイヤー行の⏷ボタンと同じ操作。sql/ogrsql型はクエリ全文、それ以外はWHERE式をfilterに指定(空文字で解除・sql/ogrsql型は空文字不可)。現在の条件はlistLayersのfilter欄で確認できる",
      parameters: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "レイヤ名またはID(listLayersで確認)" },
          filter: { type: "STRING", description: "WHERE式またはSQLクエリ全文" },
        },
        required: ["name", "filter"],
      },
    },
    {
      name: "queryOgrSql",
      description: "OGR SQL 方言の SELECT 文を実行し、結果を GeoJSON として返す。FROM には読み込み済みレイヤー名・canvas_data/ 相対パス・ファイルURLが使える('ds'.layer 形式も可)。JOIN・集計・DISTINCT・ORDER BY・LIMIT/OFFSET・OGR疑似フィールド(FID/OGR_GEOMETRY/OGR_GEOM_WKT/OGR_GEOM_AREA)に対応。ブラウザ内 JS 実装で実行され、FROM の解決に失敗した場合のみローカル QGIS の GDAL ExecuteSQL へフォールバックする。結果をレイヤーとして追加したい場合は addLayer(type=ogrsql) を使う",
      parameters: {
        type: "OBJECT",
        properties: {
          query: { type: "STRING", description: "OGR SQL の SELECT 文" },
        },
        required: ["query"],
      },
    },
    {
      name: "listUiControls",
      description: "アプリ内の操作可能なUI要素(ボタン・入力欄・セレクト・タブ等)の一覧を取得する。各項目の target を controlUi に渡すと操作できる。filterで対象名・ラベルの部分一致に絞れる。レイヤー行・検索結果など動的生成の行は含まれない(専用ツールで操作)。data-ui-bridge属性を持つ同一オリジンiframe内の要素は `#<iframeId>/` 接頭辞付きのtargetで列挙・操作できる",
      parameters: {
        type: "OBJECT",
        properties: {
          filter: { type: "STRING", description: "target/ラベルの部分一致フィルタ(省略可)" },
        },
      },
    },
    {
      name: "controlUi",
      description: "UI要素を直接操作する汎用ツール(専用ツールが無い設定項目・パネル切替・ボタン押下用)。targetはlistUiControlsのtarget(要素id・[data-*=...]・CSSセレクタ・`#<iframeId>/<セレクタ>`形式のiframe内要素)。action: click=ボタン/タブ/リンクの押下とチェックボックスのトグル、set=値設定(checkboxはboolean、selectはoption値・入力欄は文字列/数値)、get=現在値・表示テキストの取得。action省略時はvalue指定ならset、ボタン系ならclick、それ以外はget。ファイル選択・フォルダ選択のピッカー自体は開けるが中身の選択はユーザー操作になる",
      parameters: {
        type: "OBJECT",
        properties: {
          target: { type: "STRING", description: "listUiControlsのtarget値" },
          action: { type: "STRING", description: "click / set / get(省略時は自動判定)" },
          value: { type: "STRING", description: "set時の値(checkboxはtrue/false・selectはoptionのvalue・入力欄は文字列)" },
        },
        required: ["target"],
      },
    },
    {
      name: "listGsiLayers",
      description: "GSI Mapsエンジン(engine=gsimaps)専用。iframe内の地理院地図で現在表示中のレイヤ一覧(id・タイトル・タイルURL・透過率・取込可否)を取得する。importGsiLayers でCanvasレイヤーへ取り込める",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "importGsiLayers",
      description: "GSI Mapsエンジン(engine=gsimaps)専用。地理院地図の表示中レイヤーをCanvasレイヤー(xyz行)として取り込み、インスペクタ(.kasc)へ追記して永続化する。ids省略時は取込可能な全レイヤー。cocotile(geojsonタイル)・KML・時系列表示レイヤは未対応で unsupported として返る",
      parameters: {
        type: "OBJECT",
        properties: {
          ids: { type: "ARRAY", items: { type: "STRING" }, description: "取り込むレイヤのidまたはタイトル(listGsiLayersで確認)。省略時は取込可能な全レイヤー" },
        },
      },
    },
    {
      name: "setGsiLayerOpacity",
      description: "GSI Mapsエンジン専用。地理院地図の表示中レイヤーの透過率を変更する(表示中レイヤーパネルの透過率スライダと同じ操作。ベースマップにも使える)",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "レイヤidまたはタイトル(listGsiLayersで確認)" },
          opacity: { type: "NUMBER", description: "不透明度 0〜1(0=透明,1=不透明)" },
        },
        required: ["id", "opacity"],
      },
    },
    {
      name: "moveGsiLayer",
      description: "GSI Mapsエンジン専用。地理院地図の表示中レイヤーの積み順を変える(top/front=最前面・bottom/back=最背面・up/down=1段移動・数値=位置index)",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "レイヤidまたはタイトル" },
          position: { type: "STRING", description: "top / bottom / up / down / 数値index" },
        },
        required: ["id", "position"],
      },
    },
    {
      name: "removeGsiLayer",
      description: "GSI Mapsエンジン専用。地理院地図の表示中レイヤーを解除する(レイヤツリーでチェックを外すのと同じ。ベースマップは対象外)",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "レイヤidまたはタイトル" },
        },
        required: ["id"],
      },
    },
    {
      name: "listGsiCatalog",
      description: "GSI Mapsエンジン専用。地理院地図のレイヤカタログ(layers.txt全件+災害トピック等の遅延ロード群)を検索する。id・タイトル・URL・表示中か・取込可否に使う layerType・確認要否(needsConfirm)を返す。filter で部分一致絞り込み(親フォルダ名=災害名でも子レイヤにヒットする)",
      parameters: {
        type: "OBJECT",
        properties: {
          filter: { type: "STRING", description: "id/タイトルの部分一致フィルタ(省略可)" },
        },
      },
    },
    {
      name: "addGsiLayer",
      description: "GSI Mapsエンジン専用。地理院地図のレイヤカタログから id/タイトル指定で直接表示する(レイヤツリーでチェックを入れるのと同じ。idはlistGsiCatalogで確認)。hidden=trueで非表示のまま追加。要確認レイヤは confirmPending で返り地理院地図側の確認ダイアログ承認が必要。notFound時は candidates に類似レイヤの id/タイトルが返るので、その id で再試行する",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "カタログのレイヤidまたはタイトル" },
          hidden: { type: "BOOLEAN", description: "trueで非表示のまま追加(省略時false)" },
        },
        required: ["id"],
      },
    },
    {
      name: "listGsiSakuzu",
      description: "GSI Mapsエンジン専用。地理院地図の作図(sakuzu)リストを取得する。ユーザーがGSI側で描いた点線面・テキストを importGsiSakuzu でCanvasレイヤーへ取り込める。ours=true はCanvas管理レイヤ由来で取込対象外",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "importGsiSakuzu",
      description: "GSI Mapsエンジン専用。地理院地図の作図をGeoJSONとしてCanvasレイヤーへ取り込む(元の作図は二重描画防止で非表示化)。ローカルサーバー版では canvas_data/ へ保存し geojson: 行で .kasc 永続化、静的配信環境では一時レイヤーになる。indices省略時は全作図",
      parameters: {
        type: "OBJECT",
        properties: {
          indices: { type: "ARRAY", items: { type: "STRING" }, description: "取り込む作図のindexまたはタイトル(listGsiSakuzuで確認)。省略時は全作図" },
        },
      },
    },
    {
      name: "listGsiBasemaps",
      description: "GSI Mapsエンジン専用。地理院地図のベースマップ(地図の種類: 標準地図/淡色地図/白地図/写真/English等)の一覧を取得する。active=GSI側で表示中・selected=Canvasのベースマップ選択中・imported=.kascのbase:行あり",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "setGsiBasemap",
      description: "GSI Mapsエンジン専用。地理院地図のベースマップを id/タイトルで切替える(listGsiBasemapsで確認)。対応する base: 行が .kasc に無ければ自動で追記され、他エンジンでも同じベースマップが再現される",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "ベースマップのidまたはタイトル" },
        },
        required: ["id"],
      },
    },
    {
      name: "importGsiCatalog",
      description: "GSI Mapsエンジン専用。地理院地図のレイヤカタログから id/タイトル指定で .kasc の xyz: 行として直接取り込む(GSI側に表示していなくても可。idはlistGsiCatalogで確認)。表示中レイヤの取り込みは importGsiLayers、ベースマップは setGsiBasemap を使う",
      parameters: {
        type: "OBJECT",
        properties: {
          ids: { type: "ARRAY", items: { type: "STRING" }, description: "取り込むカタログレイヤのidまたはタイトルの配列" },
        },
        required: ["ids"],
      },
    },
    {
      name: "setGsiLayerHidden",
      description: "GSI Mapsエンジン専用。表示中レイヤーを解除せず一時的に非表示/再表示する(表示中レイヤーパネルの非表示チェックと同じ操作。ベースマップは対象外)",
      parameters: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "レイヤidまたはタイトル(listGsiLayersで確認)" },
          hidden: { type: "BOOLEAN", description: "true=非表示 / false=再表示" },
        },
        required: ["id", "hidden"],
      },
    },
    {
      name: "removeGsiSakuzu",
      description: "GSI Mapsエンジン専用。地理院地図の作図(sakuzu)を削除する。indicesはindexまたはタイトル(listGsiSakuzuで確認)、省略時は全作図。Canvas管理レイヤ由来の作図(ours=true)は対象外",
      parameters: {
        type: "OBJECT",
        properties: {
          indices: { type: "ARRAY", items: { type: "STRING" }, description: "削除する作図のindexまたはタイトル。省略時は全作図" },
        },
      },
    },
    {
      name: "getGsiElevation",
      description: "GSI Mapsエンジン専用。地理院地図の標高APIで指定地点の標高(m)を取得する。sourceはメッシュ種別(例: 5mメッシュ（レーザ）)",
      parameters: {
        type: "OBJECT",
        properties: {
          latitude: { type: "NUMBER", description: "緯度(度数)" },
          longitude: { type: "NUMBER", description: "経度(度数)" },
        },
        required: ["latitude", "longitude"],
      },
    },
    {
      name: "getGsiShareUrl",
      description: "GSI Mapsエンジン専用。現在の視点・ベースマップ・表示中レイヤを maps.gsi.go.jp の共有URLとして返す。実サイトで同じ状態が開ける",
      parameters: { type: "OBJECT", properties: {} },
    },
    {
      name: "setGsiGlobe",
      description: "GSI Mapsエンジン専用。地理院地図の Globe(3D)表示へ進入/復帰する。on=trueで現在の視点・ベース・表示中レイヤを引き継いでGlobeへ、falseで2D地図へ戻る(Globeの現在視点を引き継ぐ)",
      parameters: {
        type: "OBJECT",
        properties: {
          on: { type: "BOOLEAN", description: "true=Globeへ進入 / false=2D地図へ復帰" },
        },
        required: ["on"],
      },
    },
    {
      name: "listInstructions",
      description: "AI の指示書ファイルを一覧する。kind=\"agents\" はシステム指示へ常時注入される常駐指示書（enabled=有効化中）、kind=\"skills\" はオンデマンド手順書",
      parameters: {
        type: "OBJECT",
        properties: {
          kind: { type: "STRING", description: "\"agents\" または \"skills\"" },
        },
        required: ["kind"],
      },
    },
    {
      name: "readInstruction",
      description: "指示書ファイルの本文を読む。スキルの詳細な手順が必要なときに使う",
      parameters: {
        type: "OBJECT",
        properties: {
          kind: { type: "STRING", description: "\"agents\" または \"skills\"" },
          id: { type: "STRING", description: "指示書ID（listInstructionsで確認）" },
        },
        required: ["kind", "id"],
      },
    },
    {
      name: "saveInstruction",
      description: "指示書ファイルを新規作成・上書き保存する。kind=\"agents\" は常時注入される常駐指示書、kind=\"skills\" はオンデマンド手順書。既存IDの上書き・新規作成ともにユーザーへ確認が出る場合がある",
      parameters: {
        type: "OBJECT",
        properties: {
          kind: { type: "STRING", description: "\"agents\" または \"skills\"" },
          id: { type: "STRING", description: "指示書ID（空白・パス区切り不可）" },
          text: { type: "STRING", description: "指示書本文（Markdown）" },
        },
        required: ["kind", "id", "text"],
      },
    },
    {
      name: "deleteInstruction",
      description: "指示書ファイルを削除する",
      parameters: {
        type: "OBJECT",
        properties: {
          kind: { type: "STRING", description: "\"agents\" または \"skills\"" },
          id: { type: "STRING", description: "指示書ID" },
        },
        required: ["kind", "id"],
      },
    },
    {
      name: "selectAgents",
      description: "常時注入する agents 指示書を選択する（複数選択・全置換）。ids に含めた agents のみ有効になる",
      parameters: {
        type: "OBJECT",
        properties: {
          ids: { type: "ARRAY", description: "有効化する agents の指示書ID一覧", items: { type: "STRING" } },
        },
        required: ["ids"],
      },
    },
    {
      name: "measureDistance",
      description: "折れ線の測地線距離を計算し、結果ラインを地図へ描画する。座標は [[lng,lat],...]（度）",
      parameters: {
        type: "OBJECT",
        properties: {
          coordinates: { type: "ARRAY", items: { type: "ARRAY", items: { type: "NUMBER" } }, description: "[[lng,lat],...] の頂点列（2点以上・度）" },
        },
        required: ["coordinates"],
      },
    },
    {
      name: "measureArea",
      description: "ポリゴンの面積と周囲長を測地線近似で計算し、結果を地図へ描画する。座標は [[lng,lat],...]（度・3点以上）",
      parameters: {
        type: "OBJECT",
        properties: {
          coordinates: { type: "ARRAY", items: { type: "ARRAY", items: { type: "NUMBER" } }, description: "[[lng,lat],...] の頂点列（3点以上・度）" },
        },
        required: ["coordinates"],
      },
    },
    {
      name: "measureBearing",
      description: "2点間の測地線方位角（初方位・終方位）と距離を計算し、ラインを地図へ描画する",
      parameters: {
        type: "OBJECT",
        properties: {
          from: { type: "ARRAY", items: { type: "NUMBER" }, description: "始点 [lng,lat]（度）" },
          to: { type: "ARRAY", items: { type: "NUMBER" }, description: "終点 [lng,lat]（度）" },
        },
        required: ["from", "to"],
      },
    },
    {
      name: "elevationProfile",
      description: "ラインに沿った地形標高をサンプリングし、距離-標高の断面データを返す。断面グラフとラインも地図上に表示する。地形OFF時は地理院標高API（日本域）へフォールバック",
      parameters: {
        type: "OBJECT",
        properties: {
          coordinates: { type: "ARRAY", items: { type: "ARRAY", items: { type: "NUMBER" } }, description: "[[lng,lat],...] のライン頂点列（2点以上・度）" },
          samples: { type: "NUMBER", description: "サンプル数（省略時100・10-500）" },
        },
        required: ["coordinates"],
      },
    },
    {
      name: "lineOfSight",
      description: "観測点から対象点への地形を考慮した見通し（LOS）可否を判定し、視線・遮蔽点を地図へ描画する。高度は地表からのオフセット(m)",
      parameters: {
        type: "OBJECT",
        properties: {
          from: { type: "ARRAY", items: { type: "NUMBER" }, description: "観測点 [lng,lat]（度）" },
          to: { type: "ARRAY", items: { type: "NUMBER" }, description: "対象点 [lng,lat]（度）" },
          observerHeight: { type: "NUMBER", description: "観測点の地表からの高さ(m・省略時0)" },
          targetHeight: { type: "NUMBER", description: "対象点の地表からの高さ(m・省略時0)" },
        },
        required: ["from", "to"],
      },
    },
    {
      name: "viewshed",
      description: "観測点からの可視範囲（viewshed）を放射状の地形サンプリングで計算し、可視=緑/不可視=赤/不明=灰として地図の地表へ色分け表示する。半径・方位数・サンプル数に上限あり（計算コストが高いため大きな範囲は分割して実行する）",
      parameters: {
        type: "OBJECT",
        properties: {
          from: { type: "ARRAY", items: { type: "NUMBER" }, description: "観測点 [lng,lat]（度）" },
          observerHeight: { type: "NUMBER", description: "観測点の地表からの高さ(m・省略時0)" },
          targetHeight: { type: "NUMBER", description: "対象となる地表面からの高さ(m・省略時0)" },
          radiusMeters: { type: "NUMBER", description: "可視範囲の半径(m・省略時3000・100-50000)" },
          azimuths: { type: "NUMBER", description: "方位分割数（省略時72・16-360）" },
          samples: { type: "NUMBER", description: "1方位あたりの距離サンプル数（省略時64・16-256）" },
          include3d: { type: "BOOLEAN", description: "3D Tiles（建物等）も遮蔽判定に含める近似モード（省略時false・遅い）" },
        },
        required: ["from"],
      },
    },
    {
      name: "setGraticule",
      description: "緯度経度グリッド（緯線・経線と度ラベル）の表示をON/OFFする",
      parameters: {
        type: "OBJECT",
        properties: {
          on: { type: "BOOLEAN", description: "true で表示・false で非表示" },
        },
        required: ["on"],
      },
    },
    {
      name: "setMinimap",
      description: "画面左下のミニマップ（現在の表示範囲を示すオーバービュー地図）の表示をON/OFFする",
      parameters: {
        type: "OBJECT",
        properties: {
          on: { type: "BOOLEAN", description: "true で表示・false で非表示" },
        },
        required: ["on"],
      },
    },
  ],
}];

// ---- 指示書ファイル（agents / skills） ----
// LIVE ハーネス（qgis_live_driver）の ~/.qgis-live/agents|skills/*.md に相当。
//   agents … システム指示へ常時注入される常駐指示書（複数選択可）
//   skills … 一覧のみプロンプトへ載せ、モデルが readInstruction ツールで
//            必要時に本文を読むオンデマンド手順書
// ブラウザ単体（CDN・静的配信）でも動くよう正本は localStorage。
// 指示書自体の一覧・読み書き・選択は ai 系ツール（listInstructions 等）から
// モデルが操作でき、設定画面の「追加指示」ペインでも編集できる
const AI_INSTR_KEY = "kasugaiAiInstructions";
const AI_INSTR_KINDS = ["agents", "skills"];

function aiInstrStore() {
  try {
    const s = JSON.parse(localStorage.getItem(AI_INSTR_KEY) || "{}");
    return {
      agents: s?.agents && typeof s.agents === "object" ? s.agents : {},
      skills: s?.skills && typeof s.skills === "object" ? s.skills : {},
      enabledAgents: Array.isArray(s?.enabledAgents) ? s.enabledAgents.filter(v => typeof v === "string") : [],
    };
  } catch (e) {
    return { agents: {}, skills: {}, enabledAgents: [] };
  }
}
function aiInstrSaveStore(store) {
  try { localStorage.setItem(AI_INSTR_KEY, JSON.stringify(store)); } catch (e) {}
}

// 指示書ID（ファイル名相当）。空白は _ に、パス区切り等の危険文字は除去
function aiInstrId(name) {
  return String(name || "").trim().replace(/\s+/g, "_")
    .replace(/[\\/:*?"<>|#%{}$!'@+`=~^&;,[\]()]/g, "")
    .replace(/^\.+/, "").slice(0, 80);
}

function aiInstrList(kind) {
  const store = aiInstrStore();
  const bag = store[kind] || {};
  const enabled = new Set(store.enabledAgents);
  return Object.keys(bag).sort().map(id => ({
    id,
    enabled: kind === "agents" ? enabled.has(id) : undefined,
    summary: (bag[id]?.text || "").split(/\r?\n/).find(l => l.trim())?.trim().slice(0, 80) || "",
  }));
}

function aiInstrRead(kind, id) {
  const item = aiInstrStore()[kind]?.[id];
  return item && typeof item.text === "string" ? item.text : null;
}

// kind="agents" なら有効化状態を保つため enabledAgents 側も掃除する
function aiInstrWrite(kind, id, text) {
  const store = aiInstrStore();
  store[kind][id] = { text: String(text ?? ""), updated: Date.now() };
  aiInstrSaveStore(store);
  return id;
}
function aiInstrDelete(kind, id) {
  const store = aiInstrStore();
  if (!store[kind][id]) return false;
  delete store[kind][id];
  store.enabledAgents = store.enabledAgents.filter(v => v !== id);
  aiInstrSaveStore(store);
  return true;
}
function aiInstrSelectAgents(ids) {
  const store = aiInstrStore();
  const known = new Set(Object.keys(store.agents));
  store.enabledAgents = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter(id => known.has(id));
  aiInstrSaveStore(store);
  return store.enabledAgents;
}
function aiInstrEnabledAgents() {
  const store = aiInstrStore();
  const known = new Set(Object.keys(store.agents));
  return store.enabledAgents.filter(id => known.has(id));
}

// システム指示への注入片。agents は本文を常時注入、skills は id+要約の一覧のみ
function aiInstrPromptText() {
  const store = aiInstrStore();
  const enabled = aiInstrEnabledAgents();
  const parts = [];
  if (enabled.length) {
    const texts = enabled.map(id => `### Agent instruction "${id}"\n${store.agents[id]?.text || ""}`.trim());
    parts.push(`Additional instruction files (always applied):\n${texts.join("\n\n")}`);
  }
  const skills = aiInstrList("skills");
  if (skills.length) {
    const list = skills.map(s => `- ${s.id}${s.summary ? `: ${s.summary}` : ""}`).join("\n");
    parts.push(`Available skill files (read the full text on demand via the readInstruction tool with kind="skills"):\n${list}`);
  }
  return parts.join("\n\n");
}

// ---- 指示書（agents/skills）管理 UI ----
// 設定画面「追加指示」ペイン内の #ai-instr-root へ動的に描画する。
// agents はチェックで常時注入の有効/無効を切り替え、skills はオンデマンド
// 手順書として登録する。AI ツール側からも renderAiInstruments() で再描画できる
function renderAiInstruments() {
  const root = document.querySelector("#ai-instr-root");
  if (!root) return;
  root.replaceChildren();

  // 新規・編集共用のインラインエディタ
  const editor = document.createElement("div");
  editor.className = "ai-instr-editor";
  editor.hidden = true;
  let editKind = "agents";
  let editingId = "";
  const editorTitle = document.createElement("div");
  editorTitle.className = "ai-sec-title";
  const idInput = document.createElement("input");
  idInput.type = "text";
  idInput.setAttribute("data-i18n-attr", "placeholder:instr.idPlaceholder");
  idInput.placeholder = t("instr.idPlaceholder");
  const textArea = document.createElement("textarea");
  textArea.rows = 8;
  textArea.style.cssText = "width:100%;box-sizing:border-box;";
  const btnRow = document.createElement("div");
  btnRow.style.cssText = "display:flex;gap:6px;margin-top:6px;";
  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.textContent = t("common.save");
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.textContent = t("common.cancel");
  const status = document.createElement("p");
  status.className = "hint";
  btnRow.append(saveBtn, cancelBtn);
  editor.append(editorTitle, idInput, textArea, btnRow, status);

  const openEditor = (kind, id) => {
    editKind = kind;
    editingId = id || "";
    editorTitle.textContent = editingId
      ? t("instr.editTitle", { id: editingId })
      : t("instr.newTitle", { kind: t(`instr.kind.${kind}`) });
    idInput.value = editingId;
    idInput.disabled = !!editingId;
    textArea.value = editingId ? (aiInstrRead(kind, editingId) || "") : "";
    status.textContent = "";
    editor.hidden = false;
    textArea.focus();
  };
  cancelBtn.addEventListener("click", () => { editor.hidden = true; });
  saveBtn.addEventListener("click", () => {
    const target = editingId || aiInstrId(idInput.value);
    if (!target) {
      status.textContent = t("instr.badId");
      return;
    }
    aiInstrWrite(editKind, target, textArea.value);
    // 新規作成した agents は既定で有効化する（常時注入の意図に即す）
    if (editKind === "agents" && !editingId) {
      const store = aiInstrStore();
      store.enabledAgents = [...new Set([...store.enabledAgents, target])];
      aiInstrSaveStore(store);
    }
    editor.hidden = true;
    renderAiInstruments();
  });

  for (const kind of AI_INSTR_KINDS) {
    const title = document.createElement("div");
    title.className = "ai-sec-title";
    title.textContent = t(`instr.${kind}Title`);
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = t(`instr.${kind}Hint`);
    const list = document.createElement("div");
    list.className = "ai-instr-list";
    for (const item of aiInstrList(kind)) {
      const row = document.createElement("div");
      row.className = "ai-instr-row";
      const name = document.createElement("span");
      name.className = "ai-instr-name";
      name.textContent = item.id;
      name.title = item.summary;
      if (kind === "agents") {
        const label = document.createElement("label");
        label.className = "ai-instr-name";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = !!item.enabled;
        cb.addEventListener("change", () => {
          const store = aiInstrStore();
          store.enabledAgents = cb.checked
            ? [...new Set([...store.enabledAgents, item.id])]
            : store.enabledAgents.filter(v => v !== item.id);
          aiInstrSaveStore(store);
        });
        label.append(cb, name);
        row.append(label);
      } else {
        row.append(name);
      }
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.textContent = t("common.edit");
      editBtn.addEventListener("click", () => openEditor(kind, item.id));
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.textContent = t("common.delete");
      delBtn.addEventListener("click", () => {
        if (window.confirm(t("instr.confirmDelete", { id: item.id }))) {
          aiInstrDelete(kind, item.id);
          renderAiInstruments();
        }
      });
      row.append(editBtn, delBtn);
      list.append(row);
    }
    if (!list.children.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = t("instr.empty");
      list.append(empty);
    }
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.textContent = t("instr.add");
    addBtn.addEventListener("click", () => openEditor(kind, ""));
    root.append(title, hint, list, addBtn);
  }
  root.append(editor);
}

// AI に自オリジンを教える — 位置リンクの案内でデプロイ先と異なるドメインを推測させないため
const chatSystemInstruction = () => {
  let custom = getBackendCapabilities()?.ai?.instructions || "";
  if (!custom) {
    try { custom = localStorage.getItem("chatCustomInstructions") || ""; } catch (e) {}
  }
  const engineNote = `\n\nCurrent map engine: "${aiEngine}"${aiEngine === "cesium"
    ? " (CesiumJS・3D 全機能)"
    : aiEngine === "gsimaps"
      ? " (KASUGAI Canvas .kasc プレイヤー(地理院地図)。地形起伏・断面クリップ・描画モード等の一部3Dツールは利用不可。setGsiGlobe で Globe(Cesium) へ切替可能。flyPath 系はカメラ巡回のみで地形追従しない)"
      : " (KASUGAI Canvas .kasc 2D プレイヤー。3D地形・断面クリップ・描画モード系ツールはこのエンジンでは利用不可。flyPath 系はカメラ巡回のみで地形追従しない)"}`;
  const instr = aiInstrPromptText();
  return `${t("chat.systemInstruction")} ${t("chat.systemInstructionAppUrl", { url: `${window.location.origin}${window.location.pathname}` })}${engineNote}${custom.trim() ? `\n\nUser's additional instructions:\n${custom.trim()}` : ""}${instr ? `\n\n${instr}` : ""}`;
};

// バックエンドの能力に応じて公開するツールを絞る（公開環境に高権限ツールを見せない）
// Mapsキー必須のツール・ローカルサーバー版のファイル書込みツールも同様に条件付き
function activeChatTools() {
  const hasMapsKey = !!window.kasugaiApi?.getGoogleMapsWsApiKey?.();
  const declarations = CHAT_TOOLS[0].functionDeclarations
    .filter(d => d.name !== "publishPlugin" || hasBackendFeature("pluginWrite"))
    .filter(d => !["searchPlaces", "openStreetView"].includes(d.name) || hasMapsKey)
    .filter(d => !["listDataFiles", "saveDataFile", "deleteDataFile"].includes(d.name) || hasBackendFeature("fileWrite"))
    .filter(d => d.name !== "registerProject" || hasBackendFeature("projectWrite"))
    // 更新・停止はローカルサーバー版のみ（静的配信では非公開）
    .filter(d => !["checkUpdate", "installUpdate"].includes(d.name) || hasBackendFeature("update"))
    .filter(d => d.name !== "shutdownApp" || hasBackendFeature("shutdown"))
    // ブリッジCLI導入・エージェント委譲ツールはハブが検出できる環境のみ
    .filter(d => !["bridgeSetup", "delegateTask"].includes(d.name) || bridgeSetupHubMaybe())
    .filter(d => chatToolAvailable(d.name))
    // MCP サーバー（Box 等）のツールを末尾へ合成する
    .concat(mcpDeclarations());
  return [{ functionDeclarations: declarations }];
}

// ブラウザ内コード実行サンドボックス。
// sandbox属性(allow-scriptsのみ・opaque origin)のiframe内で実行するため、
// localStorage・DOM・APIキーにはアクセスできない。地図操作は postMessage 経由の api ブリッジのみ。
let chatSandboxFrame = null;
let chatSandboxReady = null;
const chatSandboxPending = new Map();

function getChatSandbox() {
  if (chatSandboxFrame) return chatSandboxReady;
  const srcdoc = `<!doctype html><script>
    const logs = [];
    ["log", "warn", "error"].forEach(kind => {
      console[kind] = (...items) => {
        logs.push(items.map(item => { try { return typeof item === "object" ? JSON.stringify(item) : String(item); } catch (e) { return String(item); } }).join(" "));
      };
    });
    window.api = new Proxy({}, {
      get: (target, name) => (...args) => new Promise((resolve, reject) => {
        const id = Math.random().toString(36).slice(2) + Date.now();
        const onMessage = event => {
          if (!event.data || event.data.id !== id) return;
          removeEventListener("message", onMessage);
          if (event.data.error) reject(new Error(event.data.error));
          else resolve(event.data.result);
        };
        addEventListener("message", onMessage);
        parent.postMessage({ id, call: name, args }, "*");
      }),
    });
    addEventListener("message", async event => {
      const data = event.data || {};
      if (!data.id || typeof data.code !== "string") return;
      logs.length = 0;
      try {
        const fn = new Function("api", "return (async () => { " + data.code + " })()");
        const result = await fn(window.api);
        parent.postMessage({ id: data.id, result: result === undefined ? null : result, logs: logs.slice(0, 50) }, "*");
      } catch (error) {
        parent.postMessage({ id: data.id, error: String(error && error.message || error), logs: logs.slice(0, 50) }, "*");
      }
    });
    parent.postMessage({ ready: true }, "*");
  <\/script>`;
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.srcdoc = srcdoc;
  frame.style.display = "none";
  chatSandboxFrame = frame;
  chatSandboxReady = new Promise(resolve => {
    const onMessage = event => {
      if (event.source === frame.contentWindow && event.data?.ready) {
        removeEventListener("message", onMessage);
        resolve();
      }
    };
    addEventListener("message", onMessage);
  });
  document.body.append(frame);
  return chatSandboxReady;
}

// サンドボックスへ公開しないAPI（キー等の機密を外部送信されるのを防ぐ。
// プラグイン書き込み系は確認ダイアログを迂回できるためブロックする。
// executeChatTool もブロックする: これを経由すると個別に遮断したAPIや
// MCP書き込みツールへ迂回できてしまうため）
const CHAT_SANDBOX_BLOCKED_API = new Set(["getGoogleApiKey", "getGoogleMapsApiKey", "getGoogleMapsWsApiKey", "getGeminiModel", "executeChatTool", "mcp", "applyInspector", "lizmapApply", "shutdownApp", "installUpdate", "saveStoragePlugin", "removeStoragePlugin", "setStoragePluginEnabled", "setStoragePluginError", "publishStoragePlugin", "saveDataFile", "deleteDataFile", "controlUi", "setLayerFilter"]);

// サンドボックスからの api.XXX 呼び出しを kasugaiApi に橋渡しする
window.addEventListener("message", async event => {
  if (!chatSandboxFrame || event.source !== chatSandboxFrame.contentWindow) return;
  const { id, call, args } = event.data || {};
  if (!id || typeof call !== "string") return;
  const fn = window.kasugaiApi?.[call];
  let out;
  try {
    if (CHAT_SANDBOX_BLOCKED_API.has(call)) throw new Error(t("error.sandboxBlocked", { call }));
    if (typeof fn !== "function") throw new Error(t("error.apiMissing", { call }));
    out = { result: await fn(...(Array.isArray(args) ? args : [])) };
  } catch (error) {
    out = { error: String(error && error.message || error) };
  }
  event.source.postMessage({ id, ...out }, "*");
});

// サンドボックス内でJSコードを実行し、戻り値とconsole出力を返す
export async function runSandboxedCode(code, timeoutMs = 15000) {
  await getChatSandbox();
  const id = Math.random().toString(36).slice(2) + Date.now();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chatSandboxPending.delete(id);
      reject(new Error(t("error.timeout")));
    }, timeoutMs);
    chatSandboxPending.set(id, { resolve, timer });
    const onMessage = event => {
      if (event.source !== chatSandboxFrame.contentWindow || event.data?.id !== id) return;
      removeEventListener("message", onMessage);
      chatSandboxPending.delete(id);
      clearTimeout(timer);
      const { result, error, logs } = event.data;
      if (error) reject(new Error(error));
      else resolve({ result, logs: logs || [] });
    };
    addEventListener("message", onMessage);
    chatSandboxFrame.contentWindow.postMessage({ id, code }, "*");
  });
}

// AIによる地図移動の既定視点: ドローン(対象地上+200m・ピッチ-30°)
async function applyDroneViewDefaults(args) {
  const merged = { ...args };
  if (!Number.isFinite(Number(merged.pitch))) merged.pitch = -30;
  if (!Number.isFinite(Number(merged.height))) {
    const lat = Number(merged.latitude);
    const lng = Number(merged.longitude);
    merged.height = ((await window.kasugaiApi?.sampleGroundHeight?.(lat, lng)) ?? 0) + 200;
  }
  return merged;
}

// AI が提示した URL 指定レイヤーの実在確認（架空・存在しない URL の登録を防ぐ）。
// http(s) 以外（canvas_data/ 相対パス・sql文等）と proxy=on 指定（直接取得しなくてよい）は検証しない
async function verifyToolTargetUrl(target, options = "") {
  const url = String(target || "");
  if (!/^https?:\/\//i.test(url)) return { ok: true };
  if (/proxy\s*=\s*(on|true|1)/i.test(String(options))) return { ok: true };
  try {
    // ローカル版は /api/fetch 経由で実在確認(CORSに左右されずレイヤー読み込みと同じ経路)
    if (hasBackendFeature("fetchProxy") && isFetchProxyTarget(url)) {
      const res = await fetch(`${backendUrl("/api/fetch")}?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(15000) });
      return res.ok ? { ok: true } : { ok: false, status: res.status };
    }
    let res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(15000) });
    if (res.status === 405 || res.status === 501) res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(15000) });
    return res.ok ? { ok: true } : { ok: false, status: res.status };
  } catch (e) {
    return { ok: false, status: String(e && e.message || e) };
  }
}

// applyInspector 用。.kasc テキスト中のデータレイヤー行(タイプ:タイトル|URL|オプション)で
// 新規追加される http(s) URL を一括実在確認する。タイル系({x}{y}{z}プレースホルダ)・
// route:/canvas_data/相対パス・proxy=on 指定は対象外。既存行に既に含まれる URL は再検証しない
// (CORS非対応でも現状動いているURL・一時的な障害で設定全体の適用を妨げないため)
const INSPECTOR_URL_LAYER_TYPES = new Set(["geojson", "geoparquet", "flatgeobuf", "gpkg", "geopackage", "duckdb", "layer", "fly_geojson"]);

async function findUnreachableInspectorUrls(text) {
  const currentText = document.querySelector("#inspector-input")?.value || "";
  const targets = [];
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    const sep = line.indexOf(":");
    if (sep < 0) continue;
    if (!INSPECTOR_URL_LAYER_TYPES.has(line.slice(0, sep).toLowerCase())) continue;
    // where= は行末までが式(値中の | proxy= 等を誤検出しないよう共有規約で分割)
    const parts = splitKascTail(line.slice(sep + 1));
    const target = parts[1] || "";
    if (!/^https?:\/\//i.test(target) || target.includes("{")) continue;
    if (parts.slice(2).some(part => /^proxy\s*=\s*(on|true|1)$/i.test(part))) continue;
    if (currentText.includes(target)) continue;
    targets.push(target);
  }
  const checks = await Promise.all([...new Set(targets)].map(async url => ({ url, ...(await verifyToolTargetUrl(url)) })));
  return checks.filter(check => !check.ok);
}

export async function executeChatTool(name, args = {}) {
  // MCP サーバー由来のツール（"<server>__<tool>" 名）は専用経路へ振り分ける。
  // 書き込み系は実行のたびに確認ダイアログを挟む（高権限操作の既定ポリシー）
  const mcpTarget = mcpToolTarget(name);
  if (mcpTarget) {
    if (mcpTarget.write && !window.confirm(t("mcp.writeConfirm", { server: mcpTarget.serverName, tool: mcpTarget.toolName }))) {
      return { ok: false, message: t("mcp.writeDenied") };
    }
    try {
      return await callMcpTool(mcpTarget.serverKey, mcpTarget.toolName, args);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }
  const requiredApi = CHAT_TOOL_API[name] ?? name;
  if (!requiredApi.startsWith("local:") && typeof window.kasugaiApi?.[requiredApi] !== "function") {
    return { ok: false, message: t("tool.unknown", { name }) };
  }
  // ---- 指示書ツール（agents/skills）。ブラウザ localStorage の指示書ストアを操作 ----
  if (["listInstructions", "readInstruction", "saveInstruction", "deleteInstruction", "selectAgents"].includes(name)) {
    const kind = AI_INSTR_KINDS.includes(args.kind) ? args.kind : null;
    if (name !== "selectAgents" && !kind) return { ok: false, message: t("instr.badKind") };
    if (name === "listInstructions") return { items: aiInstrList(kind) };
    if (name === "readInstruction") {
      const id = aiInstrId(args.id);
      const text = aiInstrRead(kind, id) ?? aiInstrRead(kind, String(args.id || ""));
      if (text === null) return { ok: false, message: t("instr.notFound", { id: args.id || "" }) };
      return { id, text };
    }
    if (name === "saveInstruction") {
      const id = aiInstrId(args.id);
      if (!id) return { ok: false, message: t("instr.badId") };
      if (aiInstrRead(kind, id) !== null
        && !window.confirm(t("instr.confirmOverwrite", { id }))) {
        return { ok: false, message: t("agent.cancelled") };
      }
      aiInstrWrite(kind, id, args.text);
      renderAiInstruments();
      return { ok: true, id };
    }
    if (name === "deleteInstruction") {
      const id = aiInstrId(args.id) || String(args.id || "");
      if (aiInstrRead(kind, id) === null) return { ok: false, message: t("instr.notFound", { id }) };
      if (!window.confirm(t("instr.confirmDelete", { id }))) return { ok: false, message: t("agent.cancelled") };
      aiInstrDelete(kind, id);
      renderAiInstruments();
      return { ok: true, id };
    }
    // selectAgents — 常時注入の有効セットを全置換
    const enabled = aiInstrSelectAgents(args.ids);
    renderAiInstruments();
    return { ok: true, enabled };
  }
  if (name === "flyTo") {
    await window.kasugaiApi?.flyTo?.(await applyDroneViewDefaults(args));
    return { ok: true };
  }
  if (name === "flyToFeature") {
    const merged = await applyDroneViewDefaults(args);
    await flyToFeatureOrView(Number(merged.latitude), Number(merged.longitude), merged);
    return { ok: true };
  }
  if (name === "zoomToExtent") {
    const ok = window.kasugaiApi.zoomToExtent(args.west, args.south, args.east, args.north);
    return { ok: ok !== false };
  }
  if (name === "setLayerVisible") {
    const ok = window.kasugaiApi.setLayerVisible(args.name, args.visible);
    return { ok, message: ok ? undefined : t("tool.layerNotFound", { name: args.name }) };
  }
  if (name === "setLayersVisible") {
    const result = window.kasugaiApi.setLayersVisible(args.changes || []);
    return { ...result, ok: result?.ok !== false && !(result?.missing || []).length,
      message: (result?.missing || []).length ? `missing: ${result.missing.join(", ")}` : undefined };
  }
  if (name === "setLayerLegendVisible") {
    const ok = window.kasugaiApi.setLayerLegendVisible(args.name, args.label, args.visible);
    return { ok, message: ok ? undefined : t("tool.legendNotFound", { name: args.name }) };
  }
  if (name === "listLayers") return { layers: window.kasugaiApi.listLayers() };
  if (name === "focusLayer") {
    const ok = await window.kasugaiApi.focusLayer(args.name);
    return { ok, message: ok ? undefined : t("tool.layerNotFound", { name: args.name }) };
  }
  if (name === "getCamera") return { camera: window.kasugaiApi.getCamera() };
  if (name === "listBasemaps") return { basemaps: window.kasugaiApi.listBasemaps() };
  if (name === "setBasemap") {
    const ok = window.kasugaiApi.setBasemap(args.name);
    return { ok, message: ok ? undefined : t("tool.basemapNotFound", { name: args.name }) };
  }
  if (name === "searchLocation") {
    const results = await window.kasugaiApi.searchLocation(args.query, args.provider);
    return { results };
  }
  if (name === "searchPlaces") {
    try {
      return { results: await window.kasugaiApi.searchPlaces(args.query) };
    } catch (error) {
      return { ok: false, message: String(error && error.message || error) };
    }
  }
  if (name === "openStreetView") {
    try {
      return await window.kasugaiApi.openStreetView(args.latitude, args.longitude);
    } catch (error) {
      return { ok: false, message: String(error && error.message || error) };
    }
  }
  if (name === "listDataFiles") return { files: await window.kasugaiApi.listDataFiles() };
  if (name === "saveDataFile") {
    const fileName = String(args.name || "").trim();
    const existing = await window.kasugaiApi.listDataFiles();
    if (existing.some(f => f.name === fileName) && !window.confirm(t("datafile.confirmOverwrite", { name: fileName }))) {
      return { ok: false, message: t("agent.cancelled") };
    }
    return await window.kasugaiApi.saveDataFile(fileName, String(args.content ?? ""));
  }
  if (name === "deleteDataFile") {
    const fileName = String(args.name || "").trim();
    if (!window.confirm(t("datafile.confirmDelete", { name: fileName }))) return { ok: false, message: t("agent.cancelled") };
    return await window.kasugaiApi.deleteDataFile(fileName);
  }
  if (name === "listCameraPresets") return { presets: window.kasugaiApi.listCameraPresets() };
  if (name === "flyToPreset") {
    const ok = window.kasugaiApi.flyToPreset(args.name);
    return { ok, message: ok ? undefined : t("tool.presetNotFound", { name: args.name }) };
  }
  if (name === "setTerrain") return { ok: window.kasugaiApi.setTerrain(args.enabled) };
  if (name === "setEffect") {
    const ok = window.kasugaiApi.setEffect(args.name, args.enabled);
    return { ok, message: ok ? undefined : t("tool.unknownEffect", { name: args.name }) };
  }
  if (name === "setUnderground") return { ok: window.kasugaiApi.setUnderground(args) };
  if (name === "setClip") return { ok: window.kasugaiApi.setClip(args.type) };
  if (name === "listFlyPaths") return { flyPaths: window.kasugaiApi.listFlyPaths() };
  if (name === "playFlyPath") {
    const ok = window.kasugaiApi.playFlyPath(args.name);
    return { ok, message: ok ? undefined : t("tool.flyPathNotFound", { name: args.name }) };
  }
  if (name === "stopFly") return { ok: window.kasugaiApi.stopFly() };
  if (name === "setFlySettings") {
    const result = await window.kasugaiApi.setFlySettings(args.name, { speed: args.speed, agl: args.agl, height: args.height, pitch: args.pitch, loop: args.loop, view: args.view });
    return result?.ok ? result : { ok: false, message: t("tool.flyPathNotFound", { name: args.name || "(none)" }) };
  }
  if (name === "addFlyPath") {
    const result = await window.kasugaiApi.addFlyPath(args.name, args.geojson, { speed: args.speed, height: args.height, pitch: args.pitch, loop: args.loop, view: args.view });
    return result?.ok ? { ok: true, name: result.name } : { ok: false, message: t("tool.invalidGeoJson") };
  }
  if (name === "flyRoute") {
    const result = await window.kasugaiApi.flyRoute(args.waypoints, {
      name: args.name, agl: args.agl, spacing: args.spacing, speed: args.speed,
      height: args.height, pitch: args.pitch, loop: args.loop, view: args.view,
      autoplay: args.autoplay, provider: args.provider,
    });
    if (result?.ok) return result;
    if (result?.reason === "tooFewWaypoints") return { ok: false, message: t("tool.flyRouteTooFew") };
    if (result?.reason === "waypointFailed") return { ok: false, message: t("tool.flyRouteWaypointFailed", { index: result.index + 1, query: result.query }) };
    return { ok: false, message: t("tool.invalidGeoJson") };
  }
  if (name === "vectorSearch") return { results: window.kasugaiApi.vectorSearch(args.query) };
  if (name === "getShareUrl") return { url: window.kasugaiApi.getShareUrl() };
  if (name === "buildShareUrl") return { url: window.kasugaiApi.buildShareUrl(args) };
  if (name === "showReport") return window.kasugaiApi.showReport(args);
  if (name === "listProjects") return { projects: window.kasugaiApi.listProjects() };
  if (name === "registerProject") {
    try {
      const res = await fetch(backendUrl("/api/projects/register"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: args.path }),
      });
      const raw = await res.text();
      let data = {};
      try { data = JSON.parse(raw); } catch (_) {}
      if (!res.ok || data.ok === false) {
        return { ok: false, message: data.message || data.error || raw || `HTTP ${res.status}` };
      }
      const select = document.querySelector("#project-select");
      if (data.id && select && ![...select.options].some(o => o.value === data.id)) {
        const opt = document.createElement("option");
        opt.value = data.id;
        opt.textContent = data.title || data.id;
        select.append(opt);
      }
      return { ...data, ok: true };
    } catch (error) {
      return { ok: false, message: String(error && error.message || error) };
    }
  }
  if (name === "switchProject") {
    const ok = await window.kasugaiApi.switchProject(args.projectId);
    return { ok, message: ok ? undefined : t("tool.projectNotFound", { name: args.projectId }) };
  }
  if (name === "toggleDrawMode") return window.kasugaiApi.toggleDrawMode();
  if (name === "applyInspector") {
    const bad = await findUnreachableInspectorUrls(args.text);
    if (bad.length) {
      return { ok: false, message: t("tool.urlsUnreachable", { urls: bad.map(b => `${b.url}(${b.status})`).join(", ") }) };
    }
    return { ok: window.kasugaiApi.applyInspector(args.text) };
  }
  if (name === "exportInspector") return { ok: window.kasugaiApi.exportInspector() };
  if (["lizmapConvert", "lizmapApply", "lizmapOpen", "lizmapStatus"].includes(name)) {
    try {
      return await window.kasugaiApi[name](args);
    } catch (error) {
      return { ok: false, message: String(error && error.message || error) };
    }
  }
  if (name === "checkUpdate") {
    const r = await window.kasugaiApi.checkUpdate();
    return r && typeof r === "object" ? r : { ok: !!r };
  }
  if (name === "installUpdate") {
    const r = await window.kasugaiApi.installUpdate();
    if (r && typeof r === "object") return r.ok !== undefined ? r : { ok: true, ...r };
    return { ok: !!r, message: r ? undefined : t("tool.noUpdate") };
  }
  if (name === "runCode") {
    try {
      const { result, logs } = await runSandboxedCode(String(args.code || ""));
      return { result, logs };
    } catch (error) {
      return { ok: false, message: String(error && error.message || error) };
    }
  }
  if (name === "delegateTask") {
    return await delegateAgentTask(args);
  }
  if (name === "speak") {
    const text = String(args.text || "").trim();
    if (!text) return { ok: false, message: "text is empty" };
    try {
      // チャットプロバイダの TTS キーがあれば API 音声合成、無ければ
      // ブラウザ内蔵の Web Speech API へフォールバック（無料・常時デモ可）
      const provider = getChatProvider();
      const tts = provider === "sakura" && getSakuraConfig().apiKey
        ? { base: SAKURA_BASE_URL, key: getSakuraConfig().apiKey,
            model: localStorage.getItem("sakuraTtsModel") || "voicevox",
            voice: args.voice || localStorage.getItem("sakuraTtsVoice") || "ずんだもん" }
        : provider === "openai" && getOpenAIConfig().apiKey
        ? { base: getOpenAIConfig().baseUrl, key: getOpenAIConfig().apiKey,
            model: localStorage.getItem("openaiTtsModel") || "tts-1",
            voice: args.voice || localStorage.getItem("openaiTtsVoice") || "alloy" }
        : null;
      if (!tts) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "ja-JP";
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
        return { ok: true, engine: "webspeech" };
      }
      const res = await fetch(`${tts.base}/audio/speech`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tts.key}` },
        body: JSON.stringify({ model: tts.model, input: text, voice: tts.voice }),
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return { ok: false, message: `TTS HTTP ${res.status}: ${err?.error?.message || err?.message || ""}` };
      }
      const blob = await res.blob();
      const audio = new Audio(URL.createObjectURL(blob));
      audio.onended = () => URL.revokeObjectURL(audio.src);
      await audio.play().catch(() => {});
      return { ok: true, engine: provider, model: tts.model, voice: tts.voice, bytes: blob.size };
    } catch (e) {
      return { ok: false, message: String(e?.message || e) };
    }
  }
  if (name === "addLayer") {
    const check = await verifyToolTargetUrl(args.target, args.options);
    if (!check.ok) return { ok: false, message: t("tool.urlUnreachable", { status: check.status }) };
    return { ok: window.kasugaiApi.addLayer(args.title, args.target, { type: args.type, options: args.options }) };
  }
  if (name === "addGeoJsonLayer") {
    const check = await verifyToolTargetUrl(args.url);
    if (!check.ok) return { ok: false, message: t("tool.urlUnreachable", { status: check.status }) };
    return { ok: window.kasugaiApi.addGeoJsonLayer(args.title, args.url) };
  }
  if (name === "shutdownApp") {
    const r = await window.kasugaiApi.shutdownApp();
    return r && typeof r === "object" ? r : { ok: !!r };
  }
  if (name === "bridgeSetup") {
    const provider = String(args.provider || "").toLowerCase().trim();
    if (!BRIDGE_PROVIDERS.includes(provider)) {
      return { ok: false, message: `unknown provider: ${provider}` };
    }
    const action = String(args.action || "status").toLowerCase();
    // ソフトウェアのインストールは実行前に必ずユーザー確認を取る
    if (action === "install"
      && !window.confirm(t("chat.bridge.installConfirm", { provider }))) {
      return { ok: false, message: t("agent.cancelled") };
    }
    return await bridgeSetupRun(provider, action);
  }
  if (name === "savePlugin") {
    // 生成コードの適用前にユーザーへ全文確認を取る（プラグインはフル権限で動くため）
    const approved = await confirmPluginApply({ id: args.id, name: args.name, code: String(args.code || "") });
    if (!approved) return { ok: false, message: t("agent.cancelled") };
    return await window.kasugaiApi.saveStoragePlugin(args);
  }
  if (name === "listPlugins") {
    const bundled = window.kasugaiApi.getPlugins().map(plugin => ({ id: plugin.id, name: plugin.name, source: "bundled" }));
    const stored = await window.kasugaiApi.listStoragePlugins();
    // plugin: 行で指定できる同梱プラグインカタログ(plugins.json)も併記する
    const catalog = (window.kasugaiPluginLoader?.catalog?.() || []).map(m => ({ id: m.id, name: m.name, version: m.version, auto: !!m.auto }));
    return { plugins: [...bundled, ...stored.map(plugin => ({ ...plugin, source: "storage" }))], catalog };
  }
  if (name === "getPluginCode") {
    const record = await window.kasugaiApi.getStoragePlugin(args.id);
    if (!record) return { ok: false, message: t("tool.pluginNotFound", { name: args.id }) };
    return { id: record.id, name: record.name, version: record.version, layer: record.layer, enabled: record.enabled, lastError: record.lastError || null, code: record.code };
  }
  if (name === "removePlugin") {
    const record = await window.kasugaiApi.getStoragePlugin(args.id);
    if (!record) return { ok: false, message: t("tool.pluginNotFound", { name: args.id }) };
    if (!window.confirm(t("agent.confirmDelete", { name: record.name || record.id }))) return { ok: false, message: t("agent.cancelled") };
    return { ok: await window.kasugaiApi.removeStoragePlugin(record.id) };
  }
  if (name === "setPluginEnabled") {
    const ok = await window.kasugaiApi.setStoragePluginEnabled(args.id, args.enabled);
    return { ok, message: ok ? undefined : t("tool.pluginNotFound", { name: args.id }) };
  }
  if (name === "publishPlugin") {
    // PLUGIN/ への書き込みは全利用者への配布になるため必ず確認を取る
    const record = await window.kasugaiApi.getStoragePlugin(args.id);
    if (!record) return { ok: false, message: t("tool.pluginNotFound", { name: args.id }) };
    if (!window.confirm(t("agent.confirmPublish", { name: record.name || record.id }))) {
      return { ok: false, message: t("agent.cancelled") };
    }
    const result = await window.kasugaiApi.publishStoragePlugin(record.id);
    if (result?.error) return { ok: false, message: result.error };
    return { ok: true, message: t("agent.published", { name: record.name || record.id }) };
  }
  if (name === "fetchData") {
    try {
      return await window.kasugaiApi.fetchData(args.url);
    } catch (error) {
      return { ok: false, message: String(error && error.message || error) };
    }
  }
  if (name === "getLayerGeoJson") {
    const geojson = window.kasugaiApi.getLayerGeoJson(args.name);
    if (!geojson) return { ok: false, message: t("tool.layerDataNotFound", { name: args.name }) };
    const size = JSON.stringify(geojson).length;
    if (size > 400000) {
      return { ok: false, message: t("tool.dataTooLarge", { size, count: geojson.features?.length ?? 0 }) };
    }
    return { geojson };
  }
  if (name === "getLayerFilteredGeoJson") {
    const geojson = window.kasugaiApi.getLayerFilteredGeoJson(args.name);
    if (!geojson) return { ok: false, message: t("tool.layerDataNotFound", { name: args.name }) };
    const size = JSON.stringify(geojson).length;
    if (size > 400000) {
      return { ok: false, message: t("tool.dataTooLarge", { size, count: geojson.features?.length ?? 0 }) };
    }
    return { geojson };
  }
  if (name === "exportLayer") {
    try {
      const r = await window.kasugaiApi.exportLayer(args.name, args.format || "geojson");
      return r && r.ok ? r : { ok: false, message: t("tool.layerDataNotFound", { name: args.name }) };
    } catch (error) {
      return { ok: false, message: String(error && error.message || error) };
    }
  }
  if (name === "spatialSelect" || name === "aggregateWithin" || name === "createBuffer") {
    try {
      const parseRegion = v => {
        if (v == null) return undefined;
        if (typeof v === "string") { try { return JSON.parse(v); } catch { return undefined; } }
        return v;
      };
      const opts = {
        layer: args.layer,
        region: parseRegion(args.region),
        geometry: parseRegion(args.geometry),
        polygon: parseRegion(args.polygon),
        bbox: args.bbox,
        center: args.center,
        radiusMeters: args.radiusMeters ?? args.radius,
        groupField: args.groupField,
        valueField: args.valueField,
        title: args.title,
      };
      const api = window.kasugaiApi;
      if (!api?.[name]) return { ok: false, message: t("tool.unsupported") };
      const r = await api[name](opts);
      return r && typeof r === "object" ? r : { ok: !!r };
    } catch (error) {
      return { ok: false, message: String(error && error.message || error) };
    }
  }
  if (name === "addDataLayer") {
    const item = await window.kasugaiApi.addDataLayer(args.title, args.geojson);
    return item ? { ok: true, id: item.id } : { ok: false, message: t("tool.invalidGeoJson") };
  }
  if (name === "removeDataLayer") {
    const ok = await window.kasugaiApi.removeDataLayer(args.name);
    return { ok, message: ok ? undefined : t("tool.layerNotFound", { name: args.name }) };
  }
  if (name === "setToolMaxSteps") {
    return { ok: true, steps: setChatMaxToolSteps(args.steps) };
  }
  if (name === "queryOgrSql") {
    if (typeof window.kasugaiApi?.runOgrSql !== "function") {
      return { ok: false, message: "このエンジンでは ogrsql: が未対応です" };
    }
    try {
      const fc = await window.kasugaiApi.runOgrSql(args.query);
      const features = fc?.features || [];
      return {
        ok: true,
        featureCount: features.length,
        truncated: features.length > 500,
        features: features.slice(0, 500),
      };
    } catch (e) {
      return { ok: false, message: String(e?.message || e) };
    }
  }
  if (name === "setLayerFilter") {
    const result = await window.kasugaiApi.setLayerFilter(args.name, args.filter);
    if (result?.ok) return { ok: true };
    if (result?.reason === "unsupported") return { ok: false, message: t("tool.layerFilterUnsupported", { name: args.name }) };
    if (result?.reason === "failed") return { ok: false, message: t("tool.layerFilterFailed", { name: args.name }) };
    return { ok: false, message: t("tool.layerNotFound", { name: args.name }) };
  }
  if (name === "listUiControls") return { controls: window.kasugaiApi.listUiControls(args.filter) };
  if (name === "controlUi") return window.kasugaiApi.controlUi(args.target, { action: args.action, value: args.value });
  if (name === "listGsiLayers") return { layers: window.kasugaiApi.listGsiLayers() };
  if (name === "importGsiLayers") return await window.kasugaiApi.importGsiLayers({ ids: args.ids });
  if (name === "setGsiLayerOpacity") return window.kasugaiApi.setGsiLayerOpacity(args.id, args.opacity);
  if (name === "moveGsiLayer") return window.kasugaiApi.moveGsiLayer(args.id, args.position);
  if (name === "removeGsiLayer") return window.kasugaiApi.removeGsiLayer(args.id);
  if (name === "listGsiCatalog") return window.kasugaiApi.listGsiCatalog(args.filter);
  if (name === "addGsiLayer") return window.kasugaiApi.addGsiLayer(args.id, { hidden: args.hidden });
  if (name === "listGsiSakuzu") return { items: window.kasugaiApi.listGsiSakuzu() };
  if (name === "importGsiSakuzu") return await window.kasugaiApi.importGsiSakuzu({ indices: args.indices });
  if (name === "listGsiBasemaps") return { basemaps: window.kasugaiApi.listGsiBasemaps() };
  if (name === "setGsiBasemap") return window.kasugaiApi.setGsiBasemap(args.id);
  if (name === "importGsiCatalog") return await window.kasugaiApi.importGsiCatalog({ ids: args.ids });
  if (name === "setGsiLayerHidden") return window.kasugaiApi.setGsiLayerHidden(args.id, args.hidden);
  if (name === "removeGsiSakuzu") return window.kasugaiApi.removeGsiSakuzu({ indices: args.indices });
  if (name === "getGsiElevation") return await window.kasugaiApi.getGsiElevation(args.latitude, args.longitude);
  if (name === "getGsiShareUrl") return window.kasugaiApi.getGsiShareUrl();
  if (name === "setGsiGlobe") return window.kasugaiApi.setGsiGlobe(args.on);
  if (name === "measureDistance") return window.kasugaiApi.measureDistance(args.coordinates);
  if (name === "measureArea") return window.kasugaiApi.measureArea(args.coordinates);
  if (name === "measureBearing") return window.kasugaiApi.measureBearing(args.from, args.to);
  if (name === "elevationProfile") return await window.kasugaiApi.elevationProfile(args.coordinates, args.samples);
  if (name === "lineOfSight") return await window.kasugaiApi.lineOfSight(args.from, args.to, args);
  if (name === "viewshed") return await window.kasugaiApi.viewshed(args.from, args);
  if (name === "setGraticule") { window.kasugaiApi.setGraticule(!!args.on); return { ok: true }; }
  if (name === "setMinimap") { window.kasugaiApi.setMinimap(!!args.on); return { ok: true }; }
  return { ok: false, message: t("tool.unknown", { name }) };
}

// サーバーキーによる内蔵AI用 Gemini プロキシ（capabilities が aiProxy を通知する環境）。
// BYO（Bring Your Own：ブラウザ localStorage のユーザー自身のキー）があればそちらを優先し、
// 無ければプロキシ経由でキーレス利用する
function aiProxyEndpoint() {
  const endpoint = getBackendCapabilities()?.ai?.endpoint;
  if (!endpoint || !hasBackendFeature("aiProxy")) return "";
  try {
    return new URL(endpoint, window.location.href).href;
  } catch (e) {
    return "";
  }
}

// AI チャットのツール実行ループ上限（往復数）。無限ループ防止の安全弁。
// 設定は localStorage "geminiToolMaxSteps"（Gemini 設定パネル）。未設定・不正値は 10、範囲 1-20。
function clampToolSteps(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), 20) : 10;
}
function getChatMaxToolSteps() {
  try {
    return clampToolSteps(localStorage.getItem("geminiToolMaxSteps") || "10");
  } catch (e) { return 10; }
}
// AIツール(setToolMaxSteps)からも呼ばれる setter。localStorage へ保存し、
// Gemini 設定パネルの入力欄が開いていれば表示も同期する
function setChatMaxToolSteps(value) {
  const n = clampToolSteps(value);
  try { localStorage.setItem("geminiToolMaxSteps", String(n)); } catch (e) {}
  const el = document.querySelector("#google-tool-max-steps");
  if (el) el.value = String(n);
  return n;
}

// 疎通を試みるブリッジ候補。アプリが capabilities で通知する
// エンドポイントを最優先にし、local ティアではブリッジハブの 8511 を候補とする
function bridgeCandidates(provider) {
  const list = [];
  const advertised = getBackendCapabilities()?.[provider]?.endpoint;
  if (advertised) list.push(advertised);
  // 既定のハブ口(8511)は通知の有無にかかわらず候補に入れる。
  // 検出済みのハブ口があればその口も足す。
  // localhost への疎通失敗は即座に返るためコストは無視できる
  list.push(BRIDGE_HUB_ENDPOINT);
  if (webgisHub?.endpoint) list.push(webgisHub.endpoint);
  return [...new Set(list)];
}

// 指定エンドポイントの /health を疎通確認する。
// expect（"copilot"/"devin"）を渡すと、応答の bridge 識別子が別ブリッジを
// 示す場合に不一致とみなす（エンドポイント欄への別ブリッジURL残存対策。
// bridge 識別子を返さない旧版ブリッジは従来どおり応答あり扱い）
async function pingBridge(endpoint, expect) {
  let healthUrl = "";
  try { healthUrl = new URL("/health", endpoint).href; } catch (e) { return null; }
  try {
    const r = await fetch(healthUrl, { signal: AbortSignal.timeout(2500) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d?.ok) {
      // ブリッジハブ（hub:true）は全プロバイダを統合して受けるため expect に適合
      if (expect && d?.bridge && d.bridge !== expect && !d?.hub) return null;
      return {
        endpoint, model: d?.model || "?", bridge: d?.bridge || "", providers: d?.providers || null,
        // 旧ハブ判定用（version 無し=6.5.5 より前、vector 無し=/vector 追加前）
        hub: d?.hub === true,
        version: typeof d?.version === "string" ? d.version : null,
        hasVector: "vector" in d,
      };
    }
  } catch (e) {}
  return null;
}

// 候補を順に /health で疎通確認し、最初に応答したブリッジを返す
async function detectBridge(provider) {
  for (const endpoint of bridgeCandidates(provider)) {
    const found = await pingBridge(endpoint, provider);
    if (found) return found;
  }
  return null;
}

// 設定済みのブリッジモデル（空 = ブリッジ既定モデル）。ブリッジへの要求に同梱する
function getBridgeModel(provider) {
  try { return localStorage.getItem(provider + "Model") || ""; } catch (e) { return ""; }
}

// 保存済みエンドポイントへの接続に失敗した際、ブリッジ系プロバイダの既知候補を
// 疎通確認して生存している方へ切り替える（旧バージョンのポートが残存した場合等の
// 自己修復）。切替に成功したら保存値と設定欄を更新し、新エンドポイントを返す
async function healBridgeEndpoint(provider, failedEndpoint) {
  for (const endpoint of bridgeCandidates(provider)) {
    if (endpoint === failedEndpoint) continue;
    if (!(await pingBridge(endpoint, provider))) continue;
    try {
      localStorage.setItem("agentEndpoint", endpoint);
      const key = PROVIDER_ENDPOINT_KEYS[provider];
      if (key) localStorage.setItem(key, endpoint);
    } catch (e) {}
    const input = document.querySelector("#agent-endpoint");
    if (input && getChatProvider() === provider) input.value = endpoint;
    return endpoint;
  }
  return null;
}

// ブリッジハブのオリジン(http://127.0.0.1:<port>)を検出する。
// /agent エンドポイント記憶・webgis 検出・既定ポートを順に試し、
// /health が hub:true を返した最初のオリジンを返す(なければ null)
async function detectBridgeHubBase() {
  const eps = [];
  try {
    const saved = (localStorage.getItem("agentEndpoint") || "").trim();
    if (saved) eps.push(saved);
  } catch (e) {}
  if (webgisHub?.endpoint) eps.push(webgisHub.endpoint);
  eps.push(BRIDGE_HUB_ENDPOINT);
  for (const ep of [...new Set(eps)]) {
    try {
      const r = await fetch(new URL("/health", ep).href,
        { signal: AbortSignal.timeout(2000), cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d?.hub) return new URL(ep).origin;
    } catch (e) { /* 次の候補へ */ }
  }
  return null;
}

// delegateTask ツールの実体。bridge-hub の /agent に {provider,message} を
// POST し、返答をツール結果として返す。委譲先が actions を返した場合は
// そのまま結果に含め、呼び出し元の LLM が次のステップで実行できるようにする
// （QGIS geo_driver の【ブリッジ】委譲プロバイダに相当する機能。
// チャット LLM は選択中の【API】プロバイダのまま、作業だけエージェントへ渡す）
async function delegateAgentTask(args) {
  const provider = String(args?.provider || "").trim().toLowerCase();
  const task = String(args?.task || "").trim();
  if (!provider || !task) {
    return { ok: false, message: "provider と task が必要です" };
  }
  const endpoints = bridgeCandidates(provider);
  const headers = { "Content-Type": "application/json" };
  // ハブは設定画面のエージェントトークンを Bearer 認証に使う
  // （callExternalAgent と同じ）。未設定なら付けない
  const agentToken = sanitizeHeaderToken(localStorage.getItem("agentToken"));
  if (agentToken) headers["Authorization"] = `Bearer ${agentToken}`;
  // Devin はハブ側の acp 認証に APIキーを使う（https/localhost 宛のみ付与）
  if (provider === "devin") {
    Object.assign(headers, devinAuthHeaders(endpoints[0] || ""));
  }
  const model = String(args?.model || "").trim() || getBridgeModel(provider);
  const body = JSON.stringify({
    provider,
    message: task,
    project: chatProjectId(),
    engine: aiEngine,
    ...(model ? { model } : {}),
  });
  let lastErr = null;
  for (const ep of endpoints) {
    try {
      const r = await fetch(ep, {
        method: "POST", headers, body,
        signal: AbortSignal.timeout(300000),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok) {
        lastErr = new Error(d?.error || `HTTP ${r.status}`);
        continue;
      }
      return {
        ok: true,
        reply: typeof d?.reply === "string" ? d.reply : "",
        actions: Array.isArray(d?.actions) ? d.actions : [],
      };
    } catch (e) {
      lastErr = e;
    }
  }
  return {
    ok: false,
    message: `bridge-hub に接続できませんでした（${endpoints.join(", ")}）: ${lastErr?.message || lastErr}`,
  };
}

// bridgeSetup ツールを公開する目安（正確な可否は実行時に detectBridgeHubBase で確認）
function bridgeSetupHubMaybe() {
  return BRIDGE_PROVIDERS.some(p => hasBackendFeature(p + "Bridge"))
    || !!webgisHub?.endpoint;
}

// ハブの /setup を呼ぶ。action=status は GET、install はジョブを開始して
// 完了(またはタイムアウト)までポーリングする。戻り値はツール結果向けの要約
async function bridgeSetupRun(provider, action) {
  const hub = await detectBridgeHubBase();
  if (!hub) {
    return { ok: false, message: webgisHubBlocked ? t("chat.bridge.hubLnaBlocked") : t("chat.bridge.hubNotFound") };
  }
  if (action === "status") {
    try {
      const r = await fetch(`${hub}/setup`, { signal: AbortSignal.timeout(15000) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, message: d?.error || `HTTP ${r.status}` };
      return { ok: true, provider, status: d?.providers?.[provider] || null };
    } catch (e) {
      return { ok: false, message: String(e?.message || e) };
    }
  }
  if (action === "login") {
    try {
      const r = await fetch(`${hub}/setup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, action: "login" }),
        signal: AbortSignal.timeout(15000),
      });
      const d = await r.json().catch(() => ({}));
      return r.ok ? { ok: true, already: !!d?.already } : { ok: false, message: d?.error || `HTTP ${r.status}` };
    } catch (e) {
      return { ok: false, message: String(e?.message || e) };
    }
  }
  if (action !== "install") {
    return { ok: false, message: `unknown action: ${action}` };
  }
  try {
    const r = await fetch(`${hub}/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, action: "install", confirm: true }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, message: d?.error || `HTTP ${r.status}`, guide: d?.guide };
    const jobId = d?.job;
    const deadline = Date.now() + 480000;
    let last = null;
    for (;;) {
      await new Promise(res => setTimeout(res, 2000));
      try {
        const jr = await fetch(`${hub}/setup/job/${jobId}`, { signal: AbortSignal.timeout(10000) });
        last = await jr.json().catch(() => ({}));
      } catch (e) { /* ポーリング継続 */ }
      if (last?.status && last.status !== "running") break;
      if (Date.now() > deadline) break;
    }
    return {
      ok: last?.status === "done",
      status: last?.status || "timeout",
      result: last?.result || null,
      log: (last?.log || []).slice(-15),
    };
  } catch (e) {
    return { ok: false, message: String(e?.message || e) };
  }
}

// 現環境で実際に使えるプロバイダ一覧を返す（チャットヘッダーのドロップダウン用）。
// gemini: BYOキーまたはサーバーキー(aiProxy)。openai: キー設定済み。
// copilot/devin/antigravity: アプリがブリッジを管理（feature通知）しハブが疎通。
// agent: エンドポイント設定済みまたは既定通知がある
async function usableChatProviders() {
  const set = new Set();
  try {
    if (localStorage.getItem("googleApiKey") || hasBackendFeature("aiProxy")) set.add("gemini");
    if (localStorage.getItem("openaiApiKey")) set.add("openai");
    if (localStorage.getItem("sakuraApiKey")) set.add("sakura");
    if (localStorage.getItem("anthropicApiKey")) set.add("anthropic");
    // Azure はキーとリソースURL・デプロイ名の3点が揃っているときだけ有効
    if (localStorage.getItem("azureApiKey") && localStorage.getItem("azureBaseUrl")
      && localStorage.getItem("azureDeployment")) set.add("azure");
    // GitHub Copilot（API直接）は GitHub トークンが保存済みのときだけ有効
    if (localStorage.getItem("copilotApiToken")) set.add("copilotapi");
  } catch (e) {}
  await Promise.all(BRIDGE_PROVIDERS.map(async (v) => {
    if (!bridgeFeatureAvailable(v)) return;
    for (const endpoint of bridgeCandidates(v)) {
      const found = await pingBridge(endpoint, v);
      if (!found) continue;
      // ハブ応答なら該当プロバイダの available も確認（ブリッジ同梱・有効化済みか）
      if (found.providers && found.providers[v] && found.providers[v].available === false) continue;
      set.add(v);
      return;
    }
  }));
  try {
    // 外部エージェントは「agent 専用キーにURLが保存済み」または「現プロバイダが agent で
    // 送信先がある」場合のみ有効とみなす。共有 agentEndpoint はブリッジ系プロバイダの
    // 送信先としても使われるため、値の存在だけでは agent が設定済みと判断しない
    const agentSaved = (localStorage.getItem("agentEndpoint.agent") || "").trim();
    if (agentSaved || (getChatProvider() === "agent" && (localStorage.getItem("agentEndpoint") || "").trim())) set.add("agent");
  } catch (e) {}
  return PROVIDER_ORDER.filter(v => set.has(v));
}

// チャットヘッダーのプロバイダドロップダウンを、選択中の項目が収まる幅に調整する。
// CSS の固定幅だと「【ブリッジ】GitHub Copilot」等が見切れるため、選択項目の
// テキストを実測して矢印・余白分を足した明示 width を与える
let providerSwitchMeasureCtx = null;
function fitChatProviderSwitchWidth() {
  const select = document.querySelector("#chat-provider-switch");
  if (!select) return;
  const text = select.selectedOptions?.[0]?.textContent || "";
  if (!text) { select.style.width = ""; return; }
  if (!providerSwitchMeasureCtx) providerSwitchMeasureCtx = document.createElement("canvas").getContext("2d");
  const cs = getComputedStyle(select);
  providerSwitchMeasureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  // +34px は左右 padding・ボーダー・ドロップダウン矢印の分
  select.style.width = `${Math.ceil(providerSwitchMeasureCtx.measureText(text).width) + 34}px`;
}

// チャットヘッダーのプロバイダドロップダウンを「使えるものだけ」で再構築する。
// 現在の選択が無効になった場合は先頭の有効プロバイダへ自動で切り替える
async function refreshChatProviderSwitch() {
  const select = document.querySelector("#chat-provider-switch");
  if (!select) return;
  // capabilities 評価前はブリッジ系が「使えない」と誤判定されるため再構築を遅延する
  if (!isBackendCapabilitiesResolved()) return;
  // 手動起動のブラウザ WebGIS 用 bridge-hub も選択肢対象にするため併せて疎通する
  await probeWebgisHub();
  const usable = await usableChatProviders();
  const prevValue = select.value;
  select.textContent = "";
  for (const v of usable) {
    const o = document.createElement("option");
    o.value = v;
    // クイック切替は幅が限られるため括弧内の補足（"(GitHub Models 等)" 等）を
    // 落とした短縮表示にする。全文はホバーの title で参照できる
    const full = t(`chat.provider.${v}`);
    o.textContent = full.replace(/\s*\([^)]*\)/g, "");
    o.title = full;
    select.appendChild(o);
  }
  select.style.display = usable.length ? "" : "none";
  const current = getChatProvider();
  if (usable.includes(current)) {
    select.value = current;
    // 復元された選択も未確認なら疎通確認を開始する（切替時と同じ扱い）。
    // 過去の検証が別プロバイダへの切替で放棄され「connecting」のまま残った
    // ケース（実際には検証が走っていない）もここで再検証する
    const staleConnecting = providerConnState?.provider === current
      && providerConnState.state === "connecting"
      && providerVerifying !== current;
    if (providerConnState?.provider !== current || staleConnecting) {
      void verifyChatProviderConnection(current);
    }
  } else if (usable.length) {
    selectChatProvider(usable[0]);
    return;
  }
  // 再構築中に外部で値が変わっていた場合はそちらを優先
  if (prevValue && usable.includes(prevValue) && getChatProvider() !== prevValue) {
    selectChatProvider(prevValue);
  }
  fitChatProviderSwitchWidth();
}

// チャットヘッダーのドロップダウンからの切替。プロバイダ記憶・エンドポイント・
// 有効フラグ・設定画面の select を同期させる（設定画面の保存と同等の効果）
export function selectChatProvider(v) {
  const prev = getChatProvider();
  try {
    const curEp = (localStorage.getItem("agentEndpoint") || "").trim();
    if (PROVIDER_ENDPOINT_KEYS[prev] && curEp) localStorage.setItem(PROVIDER_ENDPOINT_KEYS[prev], curEp);
    localStorage.setItem("chatProvider", v);
    const key = PROVIDER_ENDPOINT_KEYS[v];
    if (key) {
      const saved = (localStorage.getItem(key) || "").trim();
      const detected = v === "agent"
        ? (saved || curEp || defaultAgentEndpoint() || "")
        : (bridgeCandidates(v)[0] || "");
      const ep = saved || detected;
      localStorage.setItem("agentEndpoint", ep);
      if (ep && v !== "agent") localStorage.setItem(key, ep);
    }
    localStorage.setItem("agentEnabled", key ? "1" : "0");
  } catch (e) {}
  const settingsSelect = document.querySelector("#chat-provider");
  if (settingsSelect && settingsSelect.querySelector(`option[value="${v}"]`)) {
    settingsSelect.value = v;
    // チャット起点の切替では設定側の実接続検証を走らせない（利用は軽い接続のみ）
    suppressSettingsVerify = true;
    try { settingsSelect.dispatchEvent(new Event("change")); } finally { suppressSettingsVerify = false; }
  }
  updateChatProviderLabel();
  const select = document.querySelector("#chat-provider-switch");
  if (select && select.value !== v) select.value = v;
  // 疎通確認が取れるまで「未確認」表示（ドロップダウン赤・ラベルは接続中）
  void verifyChatProviderConnection(v);
}

// 外部エージェントの実接続テスト。/health を持つブリッジ型の実装ならそれで確認し、
// 無い場合は /agent へ最小のプローブ POST（ping フラグ＋空メッセージ）を送り、
// プロトコル応答（{reply}/{actions}/{error} を含む JSON の 2xx）が返れば接続済みとみなす。
// no-cors の到達確認では HTTP サーバーが生きているだけでプロトコルを話すか分からないため
async function verifyAgentConnection(endpoint) {
  try {
    const r = await fetch(new URL("/health", endpoint).href, { signal: AbortSignal.timeout(5000) });
    if (r.ok) {
      const d = await r.json().catch(() => ({}));
      // ブリッジハブ（hub:true）は汎用エージェント口ではない
      //（/agent の provider:"agent" は振り分け対象外）ため接続済み扱いしない
      if (d && (d.ok || d.bridge) && !d.hub) return true;
    }
  } catch (e) {}
  try {
    const headers = { "Content-Type": "application/json" };
    try {
      const token = sanitizeHeaderToken(localStorage.getItem("agentToken"));
      if (token) headers["Authorization"] = `Bearer ${token}`;
    } catch (e) {}
    const r = await fetch(endpoint, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(30000),
      // provider:"agent" を明示しておく。ブリッジハブ宛に誤送された場合に
      // アクティブな子ブリッジへ誤配送されて実ターンを消費するのを防ぐ
      // （ハブには "agent" の振り分け先が無いため 4xx になり正しく未接続判定される）
      body: JSON.stringify({ ping: true, provider: "agent", message: "", project: "default", camera: null, layers: [], history: [], tools: [] }),
    });
    const d = await r.json().catch(() => null);
    return r.ok && !!d && typeof d === "object";
  } catch (e) {
    return false;
  }
}

// ブリッジ系プロバイダの実接続テスト。/health 疎通に留めず /models を実際に取得する。
// ハブはこのリクエストで子ブリッジを遅延起動し、Devin は acp 認証（必要なら
// ブラウザ認証フロー）まで進むため「実際にAIが動くか」がここで確定する。
// コールドスタート/acp 起動中は pending/error が返るため一定間隔でリトライする。
// token は providerVerifyToken — 確認中にプロバイダが切り替わったら中断する
async function verifyBridgeProviderConnection(v, token) {
  // 疎通するエンドポイントを決める。保存済みが死んでいても他候補が生きていれば
  // そちらへ自己修復する（healBridgeEndpoint と同じ効果）
  let endpoint = "";
  let staleHub = null;
  for (const candidate of bridgeCandidates(v)) {
    const found = await pingBridge(candidate, v);
    if (found) {
      endpoint = candidate;
      // /vector 未対応の旧ハブは接続自体は生きているため ok 扱いとしつつ、
      // 詳細メッセージ（ホバー表示）へ「要更新」を残す
      if (found.hub === true && (!found.version || !found.hasVector)) staleHub = found;
      break;
    }
    if (providerVerifyToken !== token || getChatProvider() !== v) return false;
  }
  if (!endpoint) return false;
  try {
    const saved = (localStorage.getItem("agentEndpoint") || "").trim();
    if (saved !== endpoint) {
      localStorage.setItem("agentEndpoint", endpoint);
      const key = PROVIDER_ENDPOINT_KEYS[v];
      if (key) localStorage.setItem(key, endpoint);
    }
  } catch (e) {}
  for (let attempt = 0; attempt < 6; attempt++) {
    if (providerVerifyToken !== token || getChatProvider() !== v) return false;
    try {
      const u = new URL("/models", endpoint);
      u.searchParams.set("provider", v);
      const r = await fetch(u.href, {
        signal: AbortSignal.timeout(45000),
        headers: v === "devin" ? devinAuthHeaders(endpoint) : undefined,
      });
      const d = await r.json().catch(() => ({}));
      if (d?.model) detectedBridgeModels[v] = d.model;
      if (d?.error) providerConnDetail[v] = String(d.error);
      // 要認証（APIキー未設定/失効）は確定状態のためリトライしない。
      // ブラウザ認証は実際にチャット送信した時だけ開かれる
      if (d?.authRequired) return false;
      if (r.ok && !d?.error && !d?.pending) {
        providerConnDetail[v] = staleHub ? t("chat.bridge.hubOld", { endpoint }) : "";
        return true;
      }
    } catch (e) { /* リトライ */ }
    if (attempt < 5) await new Promise(resolve => setTimeout(resolve, 8000));
  }
  return false;
}

// 選択したプロバイダに実際に接続できるか疎通確認し、結果をヘッダー表示へ反映する。
// ブリッジ系は /health 生存確認のうえ /models で実接続テスト（ブリッジ起動・
// Devin acp 認証まで通す — 軽い疎通だけでは実際にAIが動かないケースを拾えない）、
// 外部エージェントはエンドポイントへの実 fetch、
// API 系は設定済みのみ選択肢に出るため即 ok とみなす
let providerVerifyToken = 0;
let providerVerifying = null;
async function verifyChatProviderConnection(v) {
  const token = ++providerVerifyToken;
  providerVerifying = v;
  providerConnState = { provider: v, state: "connecting" };
  updateChatProviderLabel();
  try {
    let ok = true;
    if (BRIDGE_PROVIDERS.includes(v)) {
      ok = await verifyBridgeProviderConnection(v, token);
    } else if (v === "agent") {
      let endpoint = "";
      try { endpoint = (localStorage.getItem("agentEndpoint") || "").trim() || defaultAgentEndpoint(); } catch (e) {}
      ok = false;
      if (endpoint) ok = await verifyAgentConnection(endpoint);
    }
    // 確認中に別プロバイダへ切り替わっていたら結果は捨てる
    // （その場合 connState は放棄状態になるため、復帰時に refreshChatProviderSwitch が再検証する）
    if (providerVerifyToken === token && getChatProvider() === v) {
      providerConnState = { provider: v, state: ok ? "ok" : "ng", detail: ok ? "" : (providerConnDetail[v] || "") };
    }
  } catch (e) {
    if (providerVerifyToken === token) providerConnState = { provider: v, state: "ng", detail: providerConnDetail[v] || "" };
  } finally {
    if (providerVerifying === v) providerVerifying = null;
    updateChatProviderLabel();
  }
}

// チャットヘッダーに現在使用中のAIプロバイダ・モデルを表示する
function updateChatProviderLabel() {
  const el = document.querySelector("#chat-provider-label");
  if (!el) return;
  const provider = getChatProvider();
  // プロバイダ名はドロップダウン（#chat-provider-switch）が表示するため
  // ラベルはモデル名（外部エージェントは接続先ホスト）のみを出す
  let model = "";
  if (provider === "openai") {
    model = getOpenAIConfig().model;
  } else if (provider === "sakura") {
    model = getSakuraConfig().model;
  } else if (provider === "anthropic") {
    model = getAnthropicConfig().model;
  } else if (provider === "azure") {
    model = getAzureConfig().deployment;
  } else if (provider === "copilotapi") {
    model = getCopilotApiConfig().model;
  } else if (provider === "copilot" || provider === "devin" || provider === "antigravity" || provider === "acp") {
    const selected = getBridgeModel(provider);
    model = selected || detectedBridgeModels[provider] || "";
    if (model === "?") model = "";
  } else if (provider === "agent") {
    try { model = new URL(getAgentConfig().endpoint || "").host || ""; } catch (e) {}
  } else {
    model = chatGeminiModel() || "";
  }
  // 切替後の接続確認中・疎通失敗時はモデル名ではなく状態を表示し、
  // ドロップダウンを赤背景にする（確認できてから通常表示へ戻る）
  const conn = providerConnState?.provider === provider ? providerConnState : null;
  const connState = conn?.state || null;
  el.textContent = connState === "connecting" ? t("chat.provider.connecting")
    : connState === "ng" ? t("chat.provider.notConnected")
    : model;
  // 失敗理由（ブリッジ応答の error 等）はホバーで見えるようにする
  el.title = conn?.detail || "";
  const select = document.querySelector("#chat-provider-switch");
  if (select) {
    select.classList.toggle("unverified", connState === "connecting" || connState === "ng");
    select.title = conn?.detail || "";
    if (select.querySelector(`option[value="${provider}"]`) && select.value !== provider) {
      select.value = provider;
    }
    fitChatProviderSwitchWidth();
  }
}

// トークン数の表示用フォーマット（1250000 → "1.3M"、200000 → "200K"）
function formatTokenCount(n) {
  if (!n || !Number.isFinite(n)) return "";
  if (n >= 1e6) return `${Math.round(n / 1e5) / 10}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(Math.round(n));
}

// モデル単価の概算表（USD / 1Mトークン [入力, 出力]）。ファミリー名の
// 部分一致で引く。公表価格は変動するため表示は「〜$」（概算）とし、
// 未掲載モデルは料金を出さない
const MODEL_PRICE_TABLE = [
  [/flash-lite/i, [0.10, 0.40]],
  [/flash/i, [0.30, 2.50]],
  [/haiku/i, [0.80, 4.00]],
  [/sonnet/i, [3.00, 15.00]],
  [/opus/i, [15.00, 75.00]],
  [/4o-mini|mini/i, [0.15, 0.60]],
  [/gpt-4o|gpt-4\.1/i, [2.50, 10.00]],
  [/pro/i, [1.25, 10.00]],
];
// 概算料金（USD）。単価表に無いモデルは null
function estimateUsageCost(usage) {
  if (!usage?.model) return null;
  const hit = MODEL_PRICE_TABLE.find(([re]) => re.test(usage.model));
  if (!hit) return null;
  return (usage.input * hit[1][0] + usage.output * hit[1][1]) / 1e6;
}

// モデルIDからコンテキスト長の目安を推定する（表示のみ・ファミリー別の公称値）。
// ブリッジが usage_update で実測値を通知した場合はそちらが優先される。
// Cognition 独自モデル（swe/adaptive 等）は公称値が無いため空白にする
function modelContextHint(id) {
  const s = String(id || "").toLowerCase();
  if (!s) return "";
  if (/-1m($|-)/.test(s)) return "1M";            // glm-5-2-1m 等の1Mバリアント
  if (s.startsWith("claude")) return "200K";
  if (s.startsWith("gemini")) return "1M";
  if (s.startsWith("gpt") || s.startsWith("codex")) return "400K";
  if (s.startsWith("kimi")) return "256K";
  if (s.startsWith("glm")) return "200K";
  if (s.startsWith("qwen")) return "256K";
  if (s.startsWith("grok")) return "256K";
  if (s.startsWith("deepseek")) return "128K";
  if (s.startsWith("llama")) return "128K";
  if (s.startsWith("mistral") || s.startsWith("codestral") || s.startsWith("magistral")) return "256K";
  if (s.startsWith("o1") || s.startsWith("o3") || s.startsWith("o4")) return "200K";
  return "";
}

// モデル選択肢の表示名。ブリッジ通知の実測コンテキスト長（context）があれば
// 正確な値を、なければファミリー推定値を「〜」付きで末尾に添える
function modelOptionLabel(m) {
  const base = m?.name && m.name !== m.id ? `${m.name} (${m.id})` : String(m?.id || "");
  const ctx = m?.context ? formatTokenCount(m.context) : (modelContextHint(m?.id) ? `〜${modelContextHint(m.id)}` : "");
  return ctx ? `${base} · ${ctx}` : base;
}

// 内蔵AIのプロバイダ選択。Gemini（BYOキーまたはサーバープロキシ）、
// OpenAI互換API（GitHub Models・OpenAI・Ollama等）のAPI系と、
// GitHub Copilot（copilot ブリッジ）・外部エージェントのブリッジ系のいずれか
export function getChatProvider() {
  try {
    const p = localStorage.getItem("chatProvider");
    if (["gemini", "openai", "sakura", "anthropic", "azure", "copilotapi", "copilot", "devin", "antigravity", "acp", "agent"].includes(p)) return p;
    // 移行前の利用形態を推定（プロバイダ未保存＋エージェント有効 → agent 相当）
    if (!p) {
      const enabledFlag = localStorage.getItem("agentEnabled");
      const autoEnabled = enabledFlag === null && !localStorage.getItem("agentEndpoint") && !!defaultAgentEndpoint();
      if (enabledFlag === "1" || autoEnabled) {
        return localStorage.getItem("agentAutoConfig") === "copilot" ? "copilot" : "agent";
      }
    }
    return "gemini";
  } catch (e) { return "gemini"; }
}

// OpenAI互換プロバイダの接続情報。既定は GitHub Models (models.github.ai)。
// ベースURL・モデルを変えれば OpenAI 本家・Azure・Ollama・LM Studio 等にも流用できる
function getOpenAIConfig() {
  try {
    return {
      apiKey: sanitizeHeaderToken(localStorage.getItem("openaiApiKey")),
      baseUrl: ((localStorage.getItem("openaiBaseUrl") || "").trim() || "https://models.github.ai/inference").replace(/\/+$/, ""),
      model: (localStorage.getItem("openaiModel") || "").trim() || "gpt-4o-mini",
    };
  } catch (e) {
    return { apiKey: "", baseUrl: "https://models.github.ai/inference", model: "gpt-4o-mini" };
  }
}

// さくらのAI Engine プロバイダの接続情報。OpenAI互換APIだが専用プロバイダとして
// エンドポイントは固定し、アカウントトークンとモデルのみを設定対象にする
function getSakuraConfig() {
  try {
    return {
      apiKey: sanitizeHeaderToken(localStorage.getItem("sakuraApiKey")),
      baseUrl: SAKURA_BASE_URL,
      model: (localStorage.getItem("sakuraModel") || "").trim() || "gpt-oss-120b",
    };
  } catch (e) {
    return { apiKey: "", baseUrl: SAKURA_BASE_URL, model: "gpt-oss-120b" };
  }
}

// Anthropic Messages API プロバイダの接続情報。
// ブラウザからの直接呼び出しには anthropic-dangerous-direct-browser-access ヘッダが必要
function getAnthropicConfig() {
  try {
    return {
      apiKey: sanitizeHeaderToken(localStorage.getItem("anthropicApiKey")),
      baseUrl: ((localStorage.getItem("anthropicBaseUrl") || "").trim() || "https://api.anthropic.com").replace(/\/+$/, ""),
      model: (localStorage.getItem("anthropicModel") || "").trim() || "claude-sonnet-4-5",
    };
  } catch (e) {
    return { apiKey: "", baseUrl: "https://api.anthropic.com", model: "claude-sonnet-4-5" };
  }
}

// Azure OpenAI プロバイダの接続情報。ベースURLは https://<リソース>.openai.azure.com。
// 「モデル」欄はデプロイ名として使い、URLへ /openai/deployments/<dep>/ で埋め込む。
// 認証は Authorization: Bearer ではなく api-key ヘッダ
function getAzureConfig() {
  try {
    return {
      apiKey: sanitizeHeaderToken(localStorage.getItem("azureApiKey")),
      baseUrl: (localStorage.getItem("azureBaseUrl") || "").trim().replace(/\/+$/, ""),
      deployment: (localStorage.getItem("azureDeployment") || "").trim(),
      apiVersion: (localStorage.getItem("azureApiVersion") || "").trim() || "2024-10-21",
    };
  } catch (e) {
    return { apiKey: "", baseUrl: "", deployment: "", apiVersion: "2024-10-21" };
  }
}

// GitHub Copilot API（直接利用）プロバイダの接続情報。
// GitHub トークンを copilotSession で短期トークンへ交換して使う。
// baseUrl は既定の api.githubcopilot.com。変更時は copilot-api 互換
// プロキシ等とみなし、交換せず GitHub トークンをそのまま Bearer に使う
function getCopilotApiConfig() {
  try {
    return {
      token: sanitizeHeaderToken(localStorage.getItem("copilotApiToken")),
      baseUrl: ((localStorage.getItem("copilotApiBase") || "").trim() || COPILOT_API_DEFAULT_BASE).replace(/\/+$/, ""),
      model: (localStorage.getItem("copilotApiModel") || "").trim() || "gpt-4o",
    };
  } catch (e) {
    return { token: "", baseUrl: COPILOT_API_DEFAULT_BASE, model: "gpt-4o" };
  }
}

// github.com の OAuth 系エンドポイントは CORS を許可しないため、
// 本体サーバの /api/mcp プロキシ（公開ホスト限定・POST 中継）経由で送る。
// api.github.com / api.githubcopilot.com は CORS 対応なので直叩きのまま
async function githubOAuthPost(url, params) {
  const via = `/api/mcp?url=${encodeURIComponent(url)}`;
  let r;
  try {
    r = await fetch(via, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    throw new Error(t("chat.copilotapi.signinProxyFailed", { error: e.message }));
  }
  const raw = await r.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
  if (!r.ok) {
    throw new Error(data?.error_description || data?.error || `HTTP ${r.status}: ${raw.slice(0, 200)}`);
  }
  return data || {};
}

// OAuth デバイスフローで GitHub サインインし、取得した OAuth トークンを
// copilotApiToken として保存する。copilot_internal は PAT を拒否するため
// OAuth 経路が必須。onStatus(html, isErr) で進捗を設定画面へ表示する
async function copilotDeviceSignin(onStatus, isCancelled) {
  const req = await githubOAuthPost(GITHUB_DEVICE_CODE_URL, {
    client_id: GITHUB_DEVICE_CLIENT_ID,
    scope: "read:user",
  });
  if (!req.device_code || !req.user_code) {
    throw new Error(`invalid device code response: ${JSON.stringify(req).slice(0, 200)}`);
  }
  const verifyUri = req.verification_uri || "https://github.com/login/device";
  try { window.open(verifyUri, "_blank", "noopener"); } catch (e) { /* popup blocked */ }
  onStatus(t("chat.copilotapi.signinPrompt", {
    code: req.user_code,
    url: verifyUri,
  }));
  let interval = Math.max(5, Number(req.interval) || 5);
  const deadline = Date.now() + (Number(req.expires_in) || 900) * 1000;
  while (Date.now() < deadline) {
    if (isCancelled?.()) throw new Error(t("common.cancel"));
    await new Promise(r => setTimeout(r, interval * 1000));
    const d = await githubOAuthPost(GITHUB_ACCESS_TOKEN_URL, {
      client_id: GITHUB_DEVICE_CLIENT_ID,
      device_code: req.device_code,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    });
    if (d.access_token) {
      const tok = sanitizeHeaderToken(d.access_token);
      localStorage.setItem("copilotApiToken", tok);
      const input = document.querySelector("#copilotapi-token");
      if (input) input.value = tok;
      // 別トークンの交換キャッシュは無効化しておく
      for (const k of Object.keys(copilotApiSessionCache)) delete copilotApiSessionCache[k];
      return tok;
    }
    if (d.error === "authorization_pending") continue;
    if (d.error === "slow_down") { interval += 5; continue; }
    throw new Error(d.error_description || d.error || "authorization failed");
  }
  throw new Error(t("chat.copilotapi.signinExpired"));
}

// GitHub トークン → {token, expiresAt, api} のキャッシュ
const copilotApiSessionCache = {};
// /chat/completions を受け付けない /responses 専用と学習したモデル id。
// GET /models の supported_endpoints と送信時の model_not_supported
// エラーの両方から学習する
const copilotResponsesOnly = new Set();

// GitHub トークン → (Copilot API の Bearer トークン, API base) に解決する。
// base が既定(COPILOT_API_DEFAULT_BASE)の場合のみ v2/token で短期トークンに
// 交換し、応答の endpoints.api（individual/business/enterprise）をAPI先に使う。
// トークンは期限切れ60秒前までキャッシュする。v2/token が応答しない環境では
// copilot_internal/user で API先だけを解決し GitHub トークンをそのまま
// Bearer に使う（@github/copilot CLI と同じ動作）
async function copilotApiSession(githubToken, base) {
  const u = String(base || "").trim().replace(/\/+$/, "") || COPILOT_API_DEFAULT_BASE;
  if (!githubToken) throw new Error(t("chat.copilotapi.noToken"));
  if (u !== COPILOT_API_DEFAULT_BASE) return { token: githubToken, api: u };
  const now = Date.now() / 1000;
  const ent = copilotApiSessionCache[githubToken];
  if (ent && ent.expiresAt - now >= 60) return { token: ent.token, api: ent.api };
  // api.github.com の CORS プリフライトは Authorization 等の限られた
  // ヘッダしか許可しないため、トークン交換系は Authorization のみ送る
  // （Editor-* は api.githubcopilot.com 側でのみ有効・許可）
  const ghHeaders = { Authorization: `token ${githubToken}` };
  try {
    const r = await fetch(COPILOT_API_TOKEN_URL, {
      headers: ghHeaders, signal: AbortSignal.timeout(30000),
    });
    const raw = await r.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
    if (!r.ok) throw new Error(data?.message || `HTTP ${r.status}: ${raw.slice(0, 200)}`);
    if (!data?.token) throw new Error(`no token: ${raw.slice(0, 200)}`);
    copilotApiSessionCache[githubToken] = {
      token: data.token,
      expiresAt: Number(data.expires_at) || now + Number(data.refresh_in || 1500),
      api: data?.endpoints?.api || COPILOT_API_DEFAULT_BASE,
    };
  } catch (e1) {
    try {
      const r = await fetch(COPILOT_API_USER_URL, {
        headers: ghHeaders, signal: AbortSignal.timeout(30000),
      });
      const raw = await r.text();
      let user = null;
      try { user = raw ? JSON.parse(raw) : null; } catch (e) { user = null; }
      if (!r.ok) throw new Error(user?.message || `HTTP ${r.status}: ${raw.slice(0, 200)}`);
      copilotApiSessionCache[githubToken] = {
        token: githubToken,
        expiresAt: now + 1500,
        api: user?.endpoints?.api || COPILOT_API_DEFAULT_BASE,
      };
    } catch (e2) {
      throw new Error(t("chat.copilotapi.tokenFailed", { error: `${e1.message} / ${e2.message}` }));
    }
  }
  const cached = copilotApiSessionCache[githubToken];
  return { token: cached.token, api: cached.api };
}

// GET {api}/models → chat 対応モデル一覧。
// Copilot API の応答は capabilities.type / policy.state /
// capabilities.limits.max_context_window_tokens / supported_endpoints を
// 持つため、種別とコンテキスト長の判定に使う。capabilities を持たない
// 応答（互換プロキシ等）は全件採用する
async function copilotApiFetchModels(token, base) {
  const sess = await copilotApiSession(token, base);
  const r = await fetch(`${sess.api}/models`, {
    headers: { Authorization: `Bearer ${sess.token}`, ...COPILOT_API_HEADERS },
    signal: AbortSignal.timeout(30000),
  });
  const raw = await r.text();
  let d = null;
  try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
  if (!r.ok) throw new Error(d?.error?.message || d?.message || `HTTP ${r.status}: ${raw.slice(0, 200)}`);
  const items = Array.isArray(d?.data) ? d.data : [];
  const out = [];
  for (const m of items) {
    if (!m?.id) continue;
    const caps = m.capabilities;
    if (!caps || typeof caps !== "object") { out.push({ id: m.id }); continue; }
    if (caps.type != null && caps.type !== "chat") continue;
    if (m.policy?.state === "disabled") continue;
    // /responses 専用モデルを記録（GPT-6系等。supported_endpoints が無い
    // 応答は不明=chat送り）
    const eps = m.supported_endpoints;
    if (Array.isArray(eps)) {
      if (!eps.includes("/chat/completions") && eps.includes("/responses")) copilotResponsesOnly.add(m.id);
      else if (eps.includes("/chat/completions")) copilotResponsesOnly.delete(m.id);
    }
    const e = { id: m.id };
    const lim = caps.limits || {};
    if (lim.max_context_window_tokens) e.context = lim.max_context_window_tokens;
    out.push(e);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// ---- OpenAI Responses API (POST {base}/responses) ----
// Copilot の GPT-6 系等、/chat/completions を受け付けず /responses 専用の
// モデル向け。ワイヤ形式は異なるが、callOpenAICompat の messages を
// 送信時にだけ Responses 形式へ変換する

// OpenAI tools → Responses API の tools 形式（function をフラット化）
function responsesTools(tools) {
  return (tools || []).map(tl => {
    if (tl?.type === "function" && tl.function && typeof tl.function === "object") {
      return { type: "function", ...tl.function };
    }
    return tl;
  });
}

// chat 形式の content → Responses の content parts
// （user=input_text/input_image、assistant=output_text）
function responsesContentParts(content, role) {
  const textType = role === "assistant" ? "output_text" : "input_text";
  if (typeof content === "string") return [{ type: textType, text: content }];
  const parts = [];
  for (const p of content || []) {
    if (!p || typeof p !== "object") continue;
    const tpe = p.type;
    if (tpe === "text") parts.push({ type: textType, text: p.text || "" });
    else if (tpe === "image_url") parts.push({ type: "input_image", image_url: p.image_url?.url || "" });
    else if (tpe === "input_text" || tpe === "input_image") parts.push(p);
  }
  return parts;
}

// chat 形式の tool 結果 content → function_call_output.output。
// 文字列はそのまま、画像を含む parts 列は input_* 形式にする
function toolResultOutput(content) {
  if (typeof content === "string") return content;
  const parts = [];
  for (const p of content || []) {
    if (!p || typeof p !== "object") continue;
    if (p.type === "text") parts.push({ type: "input_text", text: p.text || "" });
    else if (p.type === "image_url") parts.push({ type: "input_image", image_url: p.image_url?.url || "" });
  }
  return parts.length ? parts : JSON.stringify(content ?? null);
}

// OpenAI chat 形式 messages → {instructions, Responses API の input items}
function openaiMsgsToResponsesInput(messages) {
  const instr = [];
  const items = [];
  for (const m of messages || []) {
    const role = m.role;
    if (role === "system") {
      const c = m.content;
      instr.push(typeof c === "string"
        ? c
        : (Array.isArray(c) ? c.filter(p => p?.type === "text").map(p => p.text || "").join("\n") : ""));
      continue;
    }
    if (role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length) {
      if (m.content) {
        items.push({ type: "message", role: "assistant",
          content: responsesContentParts(m.content, "assistant") });
      }
      for (const tc of m.tool_calls) {
        const fn = tc.function || {};
        items.push({
          type: "function_call",
          call_id: tc.id || "",
          name: fn.name || "",
          arguments: typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments || {}),
        });
      }
      continue;
    }
    if (role === "tool") {
      items.push({ type: "function_call_output",
        call_id: m.tool_call_id || "", output: toolResultOutput(m.content) });
      continue;
    }
    items.push({ type: "message", role,
      content: responsesContentParts(m.content, role) });
  }
  return { instructions: instr.filter(Boolean).join("\n"), input: items };
}

// Responses API 応答 → chat 形式の assistant メッセージ
// （callOpenAICompat の msg と同じ形: {content, tool_calls?}）
function responsesOutputToMessage(data) {
  const text = [];
  const toolCalls = [];
  for (const item of data?.output || []) {
    if (!item || typeof item !== "object") continue;
    if (item.type === "message") {
      for (const c of item.content || []) {
        if (c?.type === "output_text") text.push(c.text || "");
      }
    } else if (item.type === "function_call") {
      toolCalls.push({
        id: item.call_id || item.id || "",
        type: "function",
        function: {
          name: item.name || "",
          arguments: typeof item.arguments === "string"
            ? item.arguments : JSON.stringify(item.arguments || {}),
        },
      });
    }
  }
  const msg = { role: "assistant", content: text.join("") || null };
  if (toolCalls.length) msg.tool_calls = toolCalls;
  return msg;
}

// Gemini形式スキーマ（type が大文字）を OpenAI tools が要求する JSON Schema（小文字）へ変換する
function chatSchemaToJsonSchema(node) {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(chatSchemaToJsonSchema);
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "type" && typeof value === "string") out[key] = value.toLowerCase();
    else if (value && typeof value === "object") out[key] = chatSchemaToJsonSchema(value);
    else out[key] = value;
  }
  return out;
}

// activeChatTools の functionDeclarations を OpenAI tools 形式へ変換する
function chatToolsOpenAI() {
  return (activeChatTools()[0]?.functionDeclarations || []).map(d => ({
    type: "function",
    function: {
      name: d.name,
      description: d.description || "",
      parameters: chatSchemaToJsonSchema(d.parameters || { type: "OBJECT", properties: {} }),
    },
  }));
}

// 履歴の正本（Gemini contents形式）を OpenAI messages 形式へ変換する。
// functionCall/functionResponse も tool_calls / tool メッセージとして順序で対応付ける
function chatHistoryToOpenAI(history) {
  const messages = [];
  let callSeq = 0;
  const pendingIds = [];
  for (const entry of history) {
    const parts = Array.isArray(entry?.parts) ? entry.parts : [];
    if (entry.role === "model") {
      const content = parts.filter(p => p.text).map(p => p.text).join("");
      const calls = parts.filter(p => p.functionCall);
      if (!calls.length && !content) continue;
      const msg = { role: "assistant", content: content || null };
      if (calls.length) {
        msg.tool_calls = calls.map(p => {
          const id = `call_${callSeq++}`;
          pendingIds.push(id);
          return { id, type: "function", function: { name: p.functionCall.name, arguments: JSON.stringify(p.functionCall.args || {}) } };
        });
      }
      messages.push(msg);
    } else {
      // テキスト＋画像（inlineData）を1つの user メッセージへまとめる。
      // 画像無しの従来どおり文字列 content のままにする（エンドポイント互換維持）
      const blocks = [];
      for (const p of parts) {
        if (p.text) blocks.push({ type: "text", text: p.text });
        else if (p.inlineData?.data) {
          blocks.push({ type: "image_url", image_url: { url: `data:${p.inlineData.mimeType || "image/png"};base64,${p.inlineData.data}` } });
        } else if (p.functionResponse) {
          messages.push({ role: "tool", tool_call_id: pendingIds.shift() || `call_${callSeq++}`, content: JSON.stringify(p.functionResponse.response ?? {}) });
        }
      }
      if (blocks.length) {
        messages.push(blocks.every(b => b.type === "text") && blocks.length === 1
          ? { role: "user", content: blocks[0].text }
          : { role: "user", content: blocks });
      }
    }
  }
  return messages;
}

// 履歴の正本（Gemini contents形式）を Anthropic messages 形式へ変換する。
// functionCall → tool_use、functionResponse → tool_result（user ロール内ブロック）
function chatHistoryToAnthropic(history) {
  const messages = [];
  let callSeq = 0;
  const pendingIds = [];
  // Anthropic は user/assistant の交互が必須。system ロールのスキップ等で
  // 連続した同ロールは content をマージして正規化する
  const push = (role, content) => {
    if (!content.length) return;
    const last = messages[messages.length - 1];
    if (last?.role === role) last.content.push(...content);
    else messages.push({ role, content });
  };
  for (const entry of history) {
    const parts = Array.isArray(entry?.parts) ? entry.parts : [];
    if (entry.role === "model") {
      const content = [];
      for (const p of parts) {
        if (p.text) content.push({ type: "text", text: p.text });
        else if (p.functionCall) {
          const id = `call_${callSeq++}`;
          pendingIds.push(id);
          content.push({ type: "tool_use", id, name: p.functionCall.name, input: p.functionCall.args || {} });
        }
      }
      push("assistant", content);
    } else {
      const content = [];
      for (const p of parts) {
        if (p.text) content.push({ type: "text", text: p.text });
        else if (p.inlineData?.data) {
          content.push({ type: "image", source: { type: "base64", media_type: p.inlineData.mimeType || "image/png", data: p.inlineData.data } });
        } else if (p.functionResponse) {
          content.push({ type: "tool_result", tool_use_id: pendingIds.shift() || `call_${callSeq++}`, content: JSON.stringify(p.functionResponse.response ?? {}) });
        }
      }
      push("user", content);
    }
  }
  return messages;
}

// activeChatTools の functionDeclarations を Anthropic tools 形式へ変換する
function chatToolsAnthropic() {
  return (activeChatTools()[0]?.functionDeclarations || []).map(d => ({
    name: d.name,
    description: d.description || "",
    input_schema: chatSchemaToJsonSchema(d.parameters || { type: "OBJECT", properties: {} }),
  }));
}

// OpenAI互換 chat/completions を呼び、tool calling の往復を処理する。
// ツール往復はブラウザ内で行い、履歴の正本（contents形式）にも同内容を追記して
// プロバイダを切り替えても会話が破綻しないようにする
async function callOpenAICompat(history, request = null) {
  const { apiKey, baseUrl, model } = request || getOpenAIConfig();
  // request.responses=true で OpenAI Responses API（POST {base}/responses。
  // Copilot の /chat/completions 非対応モデル向け）に切り替える
  const responsesMode = !!request?.responses;
  const url = responsesMode
    ? (request.responsesUrl || `${baseUrl}/responses`)
    : (request?.url || `${baseUrl}/chat/completions`);
  const headers = request?.headers || { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` };
  const executed = [];
  const usage = { input: 0, output: 0, model };
  const messages = [
    { role: "system", content: chatSystemInstruction() },
    ...chatHistoryToOpenAI(history),
  ];
  const tools = chatToolsOpenAI();
  let maxSteps = getChatMaxToolSteps();
  for (let step = 0; ; step++) {
    if (step >= maxSteps) {
      // 上限到達 — Gemini 側と同じく、続行するかユーザーに確認する
      const increment = getChatMaxToolSteps();
      if (!window.confirm(t("chat.toolLimitContinue", { steps: increment }))) {
        return { text: t("chat.toolLimit"), executed, usage };
      }
      maxSteps += increment;
    }
    let body;
    if (responsesMode) {
      const { instructions, input } = openaiMsgsToResponsesInput(messages);
      body = { model, input, store: false };
      if (instructions) body.instructions = instructions;
      if (tools.length) { body.tools = responsesTools(tools); body.tool_choice = "auto"; }
    } else {
      body = { model, messages, tools, tool_choice: "auto" };
    }
    const response = await fetch(url, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(CHAT_LLM_TIMEOUT_MS),
      body: JSON.stringify(body),
    });
    // 応答は JSON 前提だが、Copilot API 等は認証/契約系エラーを
    // プレーンテキスト（"checking token..." 等）で返すことがあるため、
    // まず text で受けてからパースし、非 JSON でも本文をエラーに残す
    const rawText = await response.text();
    let data = null;
    try { data = rawText ? JSON.parse(rawText) : null; } catch (e) { data = null; }
    if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}: ${rawText.slice(0, 300)}`);
    if (!data) throw new Error(`non-JSON response: ${rawText.slice(0, 300)}`);
    usage.input += Number(responsesMode ? data?.usage?.input_tokens : data?.usage?.prompt_tokens) || 0;
    usage.output += Number(responsesMode ? data?.usage?.output_tokens : data?.usage?.completion_tokens) || 0;
    const msg = responsesMode
      ? (Array.isArray(data?.output) ? responsesOutputToMessage(data) : null)
      : data?.choices?.[0]?.message;
    if (!msg) throw new Error(t("chat.noResponse"));
    messages.push(msg);
    const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    const canonicalParts = [];
    if (typeof msg.content === "string" && msg.content) canonicalParts.push({ text: msg.content });
    for (const c of calls) {
      let args = {};
      try { args = JSON.parse(c.function?.arguments || "{}"); } catch (e) {}
      canonicalParts.push({ functionCall: { name: c.function?.name, args } });
    }
    history.push({ role: "model", parts: canonicalParts });
    if (!calls.length) {
      const text = (typeof msg.content === "string" ? msg.content : "").trim();
      return { text: text || t("chat.noResponse"), executed, usage };
    }
    const responseParts = [];
    for (const c of calls) {
      const name = c.function?.name;
      let args = {};
      try { args = JSON.parse(c.function?.arguments || "{}"); } catch (e) {}
      const result = await executeChatTool(name, args);
      executed.push(`${name}(${JSON.stringify(args)})`);
      messages.push({ role: "tool", tool_call_id: c.id, content: typeof result === "string" ? result : JSON.stringify(result ?? null) });
      responseParts.push({ functionResponse: { name, response: { result } } });
    }
    history.push({ role: "user", parts: responseParts });
  }
}

// Gemini generateContent を呼び、function calling の往復を処理する
async function callGemini(history) {
  const apiKey = chatGoogleApiKey();
  const model = chatGeminiModel();
  // Cloud Run 管理の追加指示がある場合はサーバープロキシを通し、BYOキー経路で迂回しない。
  const proxy = getBackendCapabilities()?.ai?.instructions
    ? aiProxyEndpoint()
    : (apiKey ? "" : aiProxyEndpoint());
  const endpoint = proxy || `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const executed = [];
  // プロキシ経由の場合、認証モードではログイン済みの kasugai トークンが必須。
  // 直接 Gemini を呼ぶ経路（BYO キー）には付けない（内部トークンを外部へ送らない）
  const headers = { "Content-Type": "application/json" };
  if (proxy && window.kasugaiAuth?.token) {
    headers["Authorization"] = `Bearer ${window.kasugaiAuth.token}`;
  }
  const usage = { input: 0, output: 0, model };
  let maxSteps = getChatMaxToolSteps();
  for (let step = 0; ; step++) {
    if (step >= maxSteps) {
      // 上限到達 — 続行するかユーザーに確認。承認なら現行の設定値を1枠追加して延長。
      // ループ中に AI が setToolMaxSteps で上限を変えていれば新しい値がここで効く
      const increment = getChatMaxToolSteps();
      if (!window.confirm(t("chat.toolLimitContinue", { steps: increment }))) {
        return { text: t("chat.toolLimit"), executed, usage };
      }
      maxSteps += increment;
    }
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(CHAT_LLM_TIMEOUT_MS),
      body: JSON.stringify({
        ...(proxy ? { model } : {}),
        systemInstruction: { parts: [{ text: chatSystemInstruction() }] },
        contents: history,
        tools: activeChatTools(),
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
    const parts = data?.candidates?.[0]?.content?.parts || [];
    usage.input += Number(data?.usageMetadata?.promptTokenCount) || 0;
    usage.output += Number(data?.usageMetadata?.candidatesTokenCount) || 0;
    history.push({ role: "model", parts });
    const calls = parts.filter(part => part.functionCall);
    if (!calls.length) {
      const text = parts.map(part => part.text || "").join("").trim();
      return { text: text || t("chat.noResponse"), executed, usage };
    }
    const responseParts = [];
    for (const part of calls) {
      const result = await executeChatTool(part.functionCall.name, part.functionCall.args || {});
      executed.push(`${part.functionCall.name}(${JSON.stringify(part.functionCall.args || {})})`);
      responseParts.push({ functionResponse: { name: part.functionCall.name, response: { result } } });
    }
    history.push({ role: "user", parts: responseParts });
  }
}

// Azure OpenAI の chat/completions。OpenAI互換ボディをそのまま使い、
// URL を /openai/deployments/<dep>/chat/completions?api-version=… に、
// 認証を api-key ヘッダに変えたもの。モデル名はデプロイ名が担う
async function callAzureOpenAI(history) {
  const c = getAzureConfig();
  const request = {
    url: `${c.baseUrl}/openai/deployments/${encodeURIComponent(c.deployment)}/chat/completions?api-version=${encodeURIComponent(c.apiVersion)}`,
    headers: { "Content-Type": "application/json", "api-key": c.apiKey },
    model: c.deployment,
  };
  return callOpenAICompat(history, request);
}

// さくらのAI Engine の chat/completions。OpenAI互換ボディをそのまま使い、
// 固定エンドポイント・専用キー/モデルで呼ぶ
async function callSakura(history) {
  return callOpenAICompat(history, getSakuraConfig());
}

// GitHub Copilot API の chat/completions。GitHub トークンを copilotApiSession
// で短期トークン＋契約別API先へ解決して OpenAI 互換で送る。
// /responses 専用モデル（GPT-6系）は copilotResponsesOnly で学習済みなら
// 直接 /responses へ、未学習で model_not_supported 系エラーが返った場合は
// 学習して /responses で再試行する
async function callCopilotApi(history) {
  const c = getCopilotApiConfig();
  const sess = await copilotApiSession(c.token, c.baseUrl);
  const request = {
    url: `${sess.api}/chat/completions`,
    // api.*githubcopilot.com の /responses は CORS 非対応（OPTIONS が 405 で
    // プリフライト不可）のため /api/mcp プロキシ経由で中継する。
    // /chat/completions は CORS 対応済みなので直叩きのまま
    responsesUrl: `/api/mcp?url=${encodeURIComponent(`${sess.api}/responses`)}`,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sess.token}`,
      ...COPILOT_API_HEADERS,
    },
    model: c.model,
    responses: copilotResponsesOnly.has(c.model),
  };
  if (!request.responses) {
    const hlen = history.length;
    try {
      return await callOpenAICompat(history, request);
    } catch (e) {
      const s = String(e?.message || e).toLowerCase();
      // "The requested model is not supported." 等の文言揺れも拾う。
      // 誤判定でも /responses 側が同様に失敗してそのエラーが返るだけ
      if (!s.includes("not accessible via the /chat/completions")
          && !s.includes("model_not_supported")
          && !s.includes("not supported")) throw e;
      // /responses 専用モデルだった。学習して切替（1回目の往復は巻き戻す）
      copilotResponsesOnly.add(c.model);
      history.length = hlen;
    }
  }
  return callOpenAICompat(history, { ...request, responses: true });
}

// Anthropic Messages API を呼び、tool_use の往復を処理する。
// ブラウザ直叩きのため anthropic-dangerous-direct-browser-access ヘッダを付ける
// （APIキーが Anthropic へ直接送られる点は BYO キーでユーザーが許容する前提）
async function callAnthropic(history) {
  const { apiKey, baseUrl, model } = getAnthropicConfig();
  const headers = {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    "anthropic-dangerous-direct-browser-access": "true",
  };
  const executed = [];
  const usage = { input: 0, output: 0, model };
  const messages = chatHistoryToAnthropic(history);
  const tools = chatToolsAnthropic();
  let maxSteps = getChatMaxToolSteps();
  for (let step = 0; ; step++) {
    if (step >= maxSteps) {
      const increment = getChatMaxToolSteps();
      if (!window.confirm(t("chat.toolLimitContinue", { steps: increment }))) {
        return { text: t("chat.toolLimit"), executed, usage };
      }
      maxSteps += increment;
    }
    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(CHAT_LLM_TIMEOUT_MS),
      body: JSON.stringify({ model, max_tokens: 8192, system: chatSystemInstruction(), messages, tools }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
    usage.input += Number(data?.usage?.input_tokens) || 0;
    usage.output += Number(data?.usage?.output_tokens) || 0;
    const content = Array.isArray(data?.content) ? data.content : [];
    messages.push({ role: "assistant", content });
    const canonicalParts = [];
    const calls = [];
    for (const block of content) {
      if (block?.type === "text" && block.text) canonicalParts.push({ text: block.text });
      else if (block?.type === "tool_use") {
        canonicalParts.push({ functionCall: { name: block.name, args: block.input || {} } });
        calls.push(block);
      }
    }
    history.push({ role: "model", parts: canonicalParts });
    if (!calls.length) {
      const text = content.filter(b => b?.type === "text").map(b => b.text || "").join("").trim();
      return { text: text || t("chat.noResponse"), executed, usage };
    }
    const responseParts = [];
    const resultBlocks = [];
    for (const block of calls) {
      const result = await executeChatTool(block.name, block.input || {});
      executed.push(`${block.name}(${JSON.stringify(block.input || {})})`);
      resultBlocks.push({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(result ?? null) });
      responseParts.push({ functionResponse: { name: block.name, response: { result } } });
    }
    messages.push({ role: "user", content: resultBlocks });
    history.push({ role: "user", parts: responseParts });
  }
}

export function setupChatPanel() {
  const panel = document.querySelector("#chat-panel");
  if (!panel) return;
  updateChatPanelVisibility();
  const messages = document.querySelector("#chat-messages");
  const form = document.querySelector("#chat-form");
  const input = document.querySelector("#chat-input");
  const history = [];

  // ---- チャットセッション ----
  // 複数セッションをプロジェクト単位で localStorage へ保存する
  // （LIVE ハーネスのチャット保存・復元に相当）。
  // 旧仕様の単一ログ kasugaiChatHistory_<project> は初回読み込み時にセッションへ移行する。
  // セッション: {id, title, created, updated, usage:{in,out}, log:[{role,text,images?}]}
  const sessionsKey = `kasugaiChatSessions_${chatProjectId()}`;
  const activeKey = `kasugaiChatSession_${chatProjectId()}`;
  const legacyKey = `kasugaiChatHistory_${chatProjectId()}`;
  const newSessionId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const sanitizeSession = (s) => (s && typeof s === "object" ? {
    id: typeof s.id === "string" && s.id ? s.id : newSessionId(),
    title: typeof s.title === "string" ? s.title : "",
    created: Number(s.created) || Date.now(),
    updated: Number(s.updated) || Date.now(),
    usage: { in: Number(s.usage?.in) || 0, out: Number(s.usage?.out) || 0 },
    log: Array.isArray(s.log) ? s.log : [],
  } : null);
  const loadSessions = () => {
    let sessions = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(sessionsKey) || "[]");
      if (Array.isArray(parsed)) sessions = parsed.map(sanitizeSession).filter(Boolean);
    } catch (e) {}
    // 旧単一ログの移行（移行できた時だけ元キーを消す）
    try {
      const legacy = JSON.parse(localStorage.getItem(legacyKey) || "null");
      if (Array.isArray(legacy) && legacy.length) {
        sessions.unshift({ id: newSessionId(), title: "", created: Date.now(), updated: Date.now(), usage: { in: 0, out: 0 }, log: legacy });
        localStorage.removeItem(legacyKey);
      }
    } catch (e) {}
    if (!sessions.length) sessions = [sanitizeSession({})];
    return sessions;
  };
  let chatSessions = loadSessions();
  let activeSessionId = (() => {
    try {
      const saved = localStorage.getItem(activeKey);
      if (saved && chatSessions.some(s => s.id === saved)) return saved;
    } catch (e) {}
    return chatSessions[0].id;
  })();
  const activeSession = () => chatSessions.find(s => s.id === activeSessionId) || chatSessions[0];
  const persistSessions = () => {
    try {
      localStorage.setItem(activeKey, activeSessionId);
      try {
        localStorage.setItem(sessionsKey, JSON.stringify(chatSessions));
      } catch (e) {
        // 容量超過時は画像データを削って再試行する
        const stripped = chatSessions.map(s => ({ ...s, log: s.log.map(m => ({ ...m, images: undefined })) }));
        try { localStorage.setItem(sessionsKey, JSON.stringify(stripped)); } catch (e2) {}
      }
    } catch (e) {}
  };
  const loadChatLog = () => activeSession()?.log || [];
  const sessionSelect = document.querySelector("#chat-session-select");
  function refreshSessionSelect() {
    if (!sessionSelect) return;
    const cur = sessionSelect.value;
    sessionSelect.textContent = "";
    for (const s of chatSessions) {
      const o = document.createElement("option");
      o.value = s.id;
      o.textContent = s.title || t("chat.sessionUntitled");
      sessionSelect.append(o);
    }
    sessionSelect.value = chatSessions.some(s => s.id === cur) ? cur : activeSessionId;
  }
  const saveChatLog = (role, text, images) => {
    const session = activeSession();
    if (!session) return;
    const entry = { role, text };
    if (Array.isArray(images) && images.length) entry.images = images.slice(0, 6);
    session.log.push(entry);
    session.log = session.log.slice(-200);
    session.updated = Date.now();
    // 最初のユーザーメッセージをセッション名にする
    if (!session.title && role === "user" && text) session.title = text.slice(0, 40);
    persistSessions();
    refreshSessionSelect();
  };

  // ---- トークン使用量 ----
  // 各プロバイダ呼び出しが返す usage{input,output,model} をセッションへ累積し、
  // セッションバーの #chat-usage へ合計、応答へ1回分の内訳を表示する。
  // 料金は MODEL_PRICE_TABLE による概算（〜表記）
  const usageEl = document.querySelector("#chat-usage");
  const refreshUsageLabel = () => {
    if (!usageEl) return;
    const u = activeSession()?.usage;
    usageEl.textContent = u && (u.in || u.out)
      ? t("chat.usageTotal", { input: formatTokenCount(u.in), output: formatTokenCount(u.out) })
      : "";
  };
  const addUsage = (usage) => {
    if (!usage || !(usage.input || usage.output)) return null;
    const session = activeSession();
    if (session) {
      session.usage.in += usage.input;
      session.usage.out += usage.output;
      persistSessions();
    }
    refreshUsageLabel();
    const cost = estimateUsageCost(usage);
    return t("chat.usage", {
      input: formatTokenCount(usage.input),
      output: formatTokenCount(usage.output),
      cost: cost != null ? t("chat.usageCost", { cost: cost < 0.0001 ? "<0.0001" : cost.toFixed(4) }) : "",
    });
  };

  const addMessage = (role, text, { persist = true, anchor = null, images = null, meta = null } = {}) => {
    const div = document.createElement("div");
    div.className = `chat-message ${role}`;
    // assistant の応答は Markdown（見出し・箇条書き・リンク・コード等）として描画。
    // renderMarkdownLite は内部で escapeHtml 済みのため安全
    if (role === "assistant") div.innerHTML = renderMarkdownLite(text);
    else div.textContent = text;
    if (Array.isArray(images) && images.length) {
      const strip = document.createElement("div");
      strip.className = "chat-msg-images";
      for (const img of images) {
        const el = document.createElement("img");
        el.src = `data:${img.mimeType || "image/png"};base64,${img.data}`;
        el.alt = img.name || "image";
        strip.append(el);
      }
      div.append(strip);
    }
    if (meta) {
      const metaEl = document.createElement("div");
      metaEl.className = "chat-meta";
      metaEl.textContent = meta;
      div.append(metaEl);
    }
    // anchor（質問直下の「…」プレースホルダ）が有効ならその直前に挿入する。
    // キュー処理中に後続の質問が既に並んでいても回答は質問の直下に収まる
    if (anchor && anchor.parentNode === messages) messages.insertBefore(div, anchor);
    else messages.append(div);
    messages.scrollTop = messages.scrollHeight;
    if (persist) saveChatLog(role, text, images);
  };

  // 保存済み履歴を復元し、Gemini の会話コンテキストも user/model ペアで再構成する。
  // 画像は表示のみ復元し、コンテキストには添付枚数の注記だけを残す
  // （復元で大きな画像を毎回のコンテキストに戻さないため）
  const restoreLog = (log) => {
    messages.replaceChildren();
    history.length = 0;
    (log || []).forEach(entry => {
      if (!entry || typeof entry.text !== "string") return;
      addMessage(entry.role, entry.text, { persist: false, images: entry.images });
      if (entry.role === "user") {
        const note = entry.images?.length ? `\n[${t("chat.imagesAttached", { count: entry.images.length })}]` : "";
        history.push({ role: "user", parts: [{ text: `${entry.text}${note}` }] });
      } else if (entry.role === "assistant") {
        history.push({ role: "model", parts: [{ text: entry.text }] });
      }
    });
    messages.scrollTop = messages.scrollHeight;
  };
  restoreLog(loadChatLog());
  refreshSessionSelect();
  refreshUsageLabel();

  // セッションの切替・新規・削除・エクスポート
  const switchSession = (id) => {
    if (!chatSessions.some(s => s.id === id) || id === activeSessionId) return;
    activeSessionId = id;
    persistSessions();
    restoreLog(loadChatLog());
    refreshSessionSelect();
    refreshUsageLabel();
  };
  sessionSelect?.addEventListener("change", (e) => switchSession(e.target.value));
  document.querySelector("#chat-session-new")?.addEventListener("click", () => {
    const s = sanitizeSession({});
    chatSessions.push(s);
    activeSessionId = s.id;
    persistSessions();
    restoreLog([]);
    refreshSessionSelect();
    refreshUsageLabel();
    input?.focus();
  });
  document.querySelector("#chat-session-delete")?.addEventListener("click", () => {
    const s = activeSession();
    if (!s || !window.confirm(t("chat.sessionDeleteConfirm", { title: s.title || t("chat.sessionUntitled") }))) return;
    chatSessions = chatSessions.filter(item => item.id !== s.id);
    if (!chatSessions.length) chatSessions = [sanitizeSession({})];
    activeSessionId = chatSessions[chatSessions.length - 1].id;
    persistSessions();
    restoreLog(loadChatLog());
    refreshSessionSelect();
    refreshUsageLabel();
  });
  document.querySelector("#chat-session-export")?.addEventListener("click", () => {
    const s = activeSession();
    if (!s || !s.log.length) return;
    const lines = [`# ${s.title || t("chat.sessionUntitled")}`, ""];
    for (const m of s.log) {
      lines.push(`**${m.role}**: ${m.text}`);
      if (m.images?.length) lines.push(`(${t("chat.imagesAttached", { count: m.images.length })})`);
      lines.push("");
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(s.title || "chat").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "chat"}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });

  // ---- 画像添付（ファイル選択・ペースト・ドラッグ&ドロップ）----
  const pendingImages = []; // {mimeType, data, name}
  const attachBar = document.querySelector("#chat-attachments");
  const attachFile = document.querySelector("#chat-attach-file");
  const renderAttachments = () => {
    if (!attachBar) return;
    attachBar.hidden = !pendingImages.length;
    attachBar.replaceChildren();
    pendingImages.forEach((img, i) => {
      const chip = document.createElement("span");
      chip.className = "chat-attach-chip";
      const thumb = document.createElement("img");
      thumb.src = `data:${img.mimeType};base64,${img.data}`;
      thumb.alt = img.name || "";
      const rm = document.createElement("button");
      rm.type = "button";
      rm.textContent = "×";
      rm.addEventListener("click", () => { pendingImages.splice(i, 1); renderAttachments(); });
      chip.append(thumb, rm);
      attachBar.append(chip);
    });
  };
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
  const addImageFiles = (files) => {
    for (const file of [...(files || [])]) {
      if (!file || !/^image\//.test(file.type)) continue;
      if (file.size > MAX_IMAGE_BYTES) {
        addMessage("system", t("chat.imageTooLarge", { name: file.name }), { persist: false });
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const m = /^data:(image\/[\w.+-]+);base64,(.+)$/.exec(String(reader.result || ""));
        if (!m) return;
        pendingImages.push({ mimeType: m[1], data: m[2], name: file.name });
        renderAttachments();
      };
      reader.readAsDataURL(file);
    }
  };
  document.querySelector("#chat-attach")?.addEventListener("click", () => attachFile?.click());
  attachFile?.addEventListener("change", () => { addImageFiles(attachFile.files); attachFile.value = ""; });
  input?.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.items || [])]
      .filter(item => item.kind === "file").map(item => item.getAsFile()).filter(Boolean);
    if (files.length) {
      e.preventDefault();
      addImageFiles(files);
    }
  });
  form?.addEventListener("dragover", (e) => { e.preventDefault(); });
  form?.addEventListener("drop", (e) => {
    e.preventDefault();
    addImageFiles(e.dataTransfer?.files);
  });

  // チャットヘッダーのプロバイダドロップダウン。実際に使えるプロバイダのみが
  // 選択肢に出る（usableChatProviders で判定）。設定画面のプロバイダ選択と同期する
  document.querySelector("#chat-provider-switch")?.addEventListener("change", (e) => {
    selectChatProvider(e.target.value);
  });

  const toggle = document.querySelector("#chat-panel-toggle");
  toggle?.addEventListener("click", () => {
    const collapsed = panel.classList.toggle("collapsed");
    toggle.textContent = collapsed ? "+" : "−";
    toggle.setAttribute("aria-label", collapsed ? t("common.expand") : t("common.minimize"));
  });

  const clearButton = document.querySelector("#chat-clear");
  clearButton?.addEventListener("click", () => {
    const session = activeSession();
    if (session) {
      session.log = [];
      session.usage = { in: 0, out: 0 };
      persistSessions();
    }
    history.length = 0;
    messages.replaceChildren();
    refreshUsageLabel();
    addMessage("system", t("chat.cleared"), { persist: false });
  });

  // 連続送信されたメッセージはキューで1件ずつ処理する。
  // 並行実行すると全ターンが共有 history を同時に変更して会話順が壊れ、
  // 前の質問への回答が次の質問の下に表示される（表示ずれ）ため逐次化する。
  // 「…」プレースホルダは送信時点で質問の直下に置き、回答はその位置に挿入する
  let chatChain = Promise.resolve();
  form?.addEventListener("submit", event => {
    event.preventDefault();
    const text = input.value.trim();
    const images = pendingImages.splice(0, pendingImages.length);
    if (!text && !images.length) return;
    input.value = "";
    renderAttachments();
    addMessage("user", text || t("chat.imageOnly"), { images });
    const thinking = document.createElement("div");
    thinking.className = "chat-message assistant";
    thinking.textContent = "…";
    messages.append(thinking);
    messages.scrollTop = messages.scrollHeight;
    chatChain = chatChain
      .then(() => respondToChat(text, thinking, images))
      .catch(error => {
        // 例外はここで握りつぶさず必ず表示する。
        // 黙って「…」を消すだけだと質問だけが残り無応答に見える
        thinking.remove();
        addMessage("system", t("common.error", { error: String(error?.message || error) }));
      });
  });

  // 外部エージェントへメッセージを送る。
  // 応答は {reply: "...", actions: [{name, args}]} で、actions はチャットツールと同名で順次実行される。
  // 実行した各アクションの結果は toolResults としてブリッジへ送り返し、結果を踏えた
  // 続きの回答・追加アクションを受け取る往復を、追加アクションが無くなるまで繰り返す
  // （一覧・検索系ツールの実値をエージェントが見て回答できるようにするためのもの）
  async function callExternalAgent(text) {
    const config = getAgentConfig();
    const headers = { "Content-Type": "application/json" };
    if (config.token) headers["Authorization"] = `Bearer ${config.token}`;
    const provider = getChatProvider();
    // Devin プロバイダは設定済みの APIキーをブリッジへ渡して acp 認証に使わせる
    // （未設定時はブリッジ側でブラウザ PKCE 認証が起動する）
    if (provider === "devin") Object.assign(headers, devinAuthHeaders(config.endpoint));
    // BYO キー同梱が有効な場合のみ apiKey を付ける（未設定時はサーバー側のキーに委ねる）
    const apiKey = config.sendKey ? (chatGoogleApiKey() || "") : "";
    // キーを平文で流出させないため、送信先は https または localhost のみ許可する
    if (apiKey && !isSecureAgentEndpoint(config.endpoint)) {
      throw new Error(t("agent.sendKeyInsecure"));
    }
    // 各ラウンドで最新のカメラ・レイヤ状態を取り直して送る（直前アクションで変わるため）
    const makeBody = (extra = {}) => JSON.stringify({
      message: text,
      // 外部エージェントにもアプリの基本指示と保存済み追加指示を渡す
      systemInstruction: chatSystemInstruction(),
      project: chatProjectId(),
      engine: aiEngine,
      camera: window.kasugaiApi?.getCamera?.(),
      layers: window.kasugaiApi?.listLayers?.() ?? [],
      // ブリッジ側のローカル状態ツール（listBasemaps 等）が実値を返せるよう
      // 疑似項目（ベースマップなし/透明）を含む一覧を同梱する
      basemaps: window.kasugaiApi?.listBasemaps?.() ?? [],
      // 画像データ（base64）はブリッジへ送らずテキストのみに絞る
      history: loadChatLog().slice(-20).map(m => ({ role: m.role, text: m.text })),
      // 外部エージェントがツール一覧を必要とする場合のため宣言を同梱する
      // （Copilot ブリッジ等が functionDeclarations をそのまま登録できる）
      tools: activeChatTools()[0]?.functionDeclarations || [],
      // ブリッジハブ（アプリ管理の統一エンドポイント）がバックエンドを
      // 選ぶためのプロバイダ識別子。単体ブリッジはこのフィールドを無視する
      provider,
      // Copilot/Devin/Antigravity プロバイダ利用時は選択モデルをブリッジへ伝える
      ...(BRIDGE_PROVIDERS.includes(provider) && getBridgeModel(provider) ? { model: getBridgeModel(provider) } : {}),
      ...(apiKey ? { apiKey } : {}),
      ...extra,
    });
    const postOnce = async (endpoint, payload) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 120000);
      try {
        const r = await fetch(endpoint, { method: "POST", headers, signal: controller.signal, body: payload });
        const d = await r.json().catch(() => null);
        if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
        return d || {};
      } finally {
        clearTimeout(timer);
      }
    };
    const post = async (payload) => {
      try {
        return await postOnce(config.endpoint, payload);
      } catch (err) {
        // 接続拒否等（保存済みエンドポイントが旧バージョンのポートで死んでいる等）の場合、
        // ブリッジ系プロバイダは既知候補を疎通確認して生存している方へ一度だけ再試行する
        const healed = err instanceof TypeError ? await healBridgeEndpoint(provider, config.endpoint) : null;
        if (!healed || (apiKey && !isSecureAgentEndpoint(healed))) throw err;
        return await postOnce(healed, payload);
      }
    };

    const executed = [];
    let reply = "";
    let data = await post(makeBody());
    // actions を実行→結果を toolResults で返送→続きの回答/追加 actions、を最大5往復
    for (let round = 0; round < 5; round++) {
      reply = typeof data?.reply === "string" && data.reply ? data.reply : reply;
      // 資料フィールドが返された場合は showReport と同等に扱ってモーダル表示する
      if (data?.report && typeof data.report === "object") {
        try {
          await executeChatTool("showReport", { title: data.report.title, format: data.report.format, content: data.report.content });
          executed.push(`showReport(${JSON.stringify({ title: data.report.title || "" })})`);
        } catch (e) {}
      }
      const actions = (Array.isArray(data?.actions) ? data.actions : [])
        .filter(a => a && typeof a.name === "string");
      if (!actions.length) break;
      const results = [];
      for (const action of actions) {
        let result = null;
        try { result = await executeChatTool(action.name, action.args || {}); }
        catch (e) { result = { error: String(e?.message || e) }; }
        results.push({ name: action.name, args: action.args || {}, result });
        executed.push(`${action.name}(${JSON.stringify(action.args || {})})`);
      }
      data = await post(makeBody({ toolResults: results }));
    }
    return { text: reply || t("chat.noResponse"), executed };
  }

  // Google APIキーが設定されていれば Gemini (function calling)、未設定ならローカルコマンドのみ。
  // "kasugai:chat" カスタムイベントを購読し detail.reply をセットすれば外部エージェントへ橋渡しできる
  // thinking は送信時に質問直下へ挿入済みの「…」プレースホルダ。
  // 応答・実行ログはその直前に挿入し、完了時に取り除く
  async function respondToChat(text, thinking, images = []) {
    const say = (role, msg, opts = {}) => addMessage(role, msg, { anchor: thinking, ...opts });
    const detail = { text, reply: null };
    window.dispatchEvent(new CustomEvent("kasugai:chat", { detail }));
    if (typeof detail.reply === "string" && detail.reply) {
      say("assistant", detail.reply);
      thinking.remove();
      return;
    }
    if (text.startsWith("/")) {
      const local = await handleLocalChatCommand(text);
      say("assistant", local || t("chat.unknownCommand", { command: text }));
      thinking.remove();
      return;
    }
    // 外部エージェントが有効なら Gemini より優先してエンドポイントへ送信する
    if (isAgentEnabled()) {
      try {
        const { text: reply, executed } = await callExternalAgent(text);
        executed.forEach(call => say("system", t("chat.executed", { call })));
        say("assistant", reply);
      } catch (error) {
        say("system", t("common.error", { error: error.message }));
      }
      thinking.remove();
      return;
    }
    // BYO キーが無くても、バックエンドが aiProxy を通知していればサーバーキーで動く
    const provider = getChatProvider();
    const hasKey = provider === "openai"
      ? !!getOpenAIConfig().apiKey
      : provider === "sakura"
        ? !!getSakuraConfig().apiKey
        : provider === "anthropic"
        ? !!getAnthropicConfig().apiKey
        : provider === "azure"
          ? !!(getAzureConfig().apiKey && getAzureConfig().baseUrl && getAzureConfig().deployment)
          : provider === "copilotapi"
            ? !!getCopilotApiConfig().token
            : (provider === "copilot" || provider === "devin" || provider === "antigravity" || provider === "acp" || provider === "agent")
              ? isAgentEnabled()
              : (!!chatGoogleApiKey() || !!aiProxyEndpoint());
    if (!hasKey) {
      const local = await handleLocalChatCommand(text);
      const key = provider === "openai" ? "chat.noApiKeyOpenai"
        : provider === "sakura" ? "chat.noApiKeySakura"
        : provider === "anthropic" ? "chat.noApiKeyAnthropic"
          : provider === "azure" ? "chat.noApiKeyAzure"
            : provider === "copilotapi" ? "chat.copilotapi.noToken"
            : provider === "copilot" ? "chat.noApiKeyCopilot"
              : provider === "devin" ? "chat.noApiKeyDevin"
                : provider === "antigravity" ? "chat.noApiKeyAntigravity"
                  : provider === "acp" ? "chat.noApiKeyAcp"
                    : provider === "agent" ? "chat.noBridge" : "chat.noApiKey";
      say("assistant", local || t(key));
      thinking.remove();
      return;
    }
    const historyBase = history.length;
    try {
      const imageParts = (images || [])
        .filter(img => img?.data)
        .map(img => ({ inlineData: { mimeType: img.mimeType || "image/png", data: img.data } }));
      history.push({ role: "user", parts: [{ text: text || t("chat.imageOnly") }, ...imageParts] });
      const { text: reply, executed, usage } = provider === "openai"
        ? await callOpenAICompat(history)
        : provider === "sakura"
          ? await callSakura(history)
          : provider === "azure"
          ? await callAzureOpenAI(history)
          : provider === "copilotapi"
            ? await callCopilotApi(history)
            : provider === "anthropic"
              ? await callAnthropic(history)
              : await callGemini(history);
      executed.forEach(call => say("system", t("chat.executed", { call })));
      say("assistant", reply, { meta: addUsage(usage) });
    } catch (error) {
      // 途中まで積まれた user/model/関数応答の往復ごとロールバックする
      history.length = historyBase;
      say("system", t("common.error", { error: error.message }));
    }
    thinking.remove();
  }

  // 初回案内は表示しない（API未設定時のチュートリアル表示を省略）
}



// ---- プレイヤー系エンジン向け DOM 注入 ----
// Cesium 版は index.html にマークアップがあるため注入しない。
// maplibre / openlayers / leaflet は本モジュールがパネルと AI 設定欄を生成する

const AI_CHAT_CSS = `
.chat-panel { position: fixed; z-index: 2100; bottom: 30px; right: 14px; width: 340px; max-height: calc(100% - 240px); display: flex; flex-direction: column; padding: 10px; border: 1px solid #d9e4e9; border-radius: 8px; background: rgba(255,255,255,.6); box-shadow: 0 8px 24px rgba(29,43,53,.14); pointer-events: auto; touch-action: auto; user-select: text; font-family: system-ui, "Segoe UI", "Yu Gothic", sans-serif; }
.chat-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.chat-header strong { font-size: 14px; color: #31564f; }
.chat-provider-box { display: flex; align-items: center; gap: 6px; min-width: 0; }
.chat-provider-switch { flex: 0 0 auto; min-width: 0; max-width: 240px; min-height: 24px; padding: 1px 4px; border: 1px solid #cbd9de; border-radius: 4px; background: rgba(255,255,255,.85); color: #31564f; font-size: 12px; }
.chat-provider-switch.unverified { background: #b03a2e; border-color: #922b21; color: #fff; }
.chat-provider-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; font-weight: normal; }
.chat-toggle { flex: 0 0 26px; min-width: 26px; min-height: 26px; padding: 1px 4px; border: 0; border-radius: 4px; background: rgba(49,86,79,.16); color: #31564f; cursor: pointer; font-size: 18px; line-height: 1; }
#chat-clear { font-size: 12px; }
.chat-messages { flex: 1; min-height: 280px; margin: 8px 0; padding: 8px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; border: 1px solid #e4ecef; border-radius: 6px; background: rgba(255,255,255,.7); font-size: 13px; }
.chat-message { max-width: 90%; padding: 6px 9px; border-radius: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.chat-message.user { align-self: flex-end; background: #31564f; color: #fff; }
.chat-message.assistant { align-self: flex-start; background: #eef5f7; color: #1d2b35; }
.chat-message.system { align-self: center; background: transparent; color: #71818d; font-size: 11px; }
.chat-message.assistant p { margin: 0 0 6px; }
.chat-message.assistant p:last-child { margin-bottom: 0; }
.chat-message.assistant ul { margin: 4px 0; padding-left: 18px; }
.chat-message.assistant h3, .chat-message.assistant h4, .chat-message.assistant h5, .chat-message.assistant h6 { margin: 8px 0 4px; font-size: 1em; }
.chat-message.assistant code { background: #dde8ec; padding: 0 3px; border-radius: 3px; font-size: 0.92em; }
.chat-message.assistant a { color: #1b6b7c; }
.chat-form { display: flex; gap: 6px; }
.chat-form input { flex: 1; min-width: 0; min-height: 30px; padding: 5px 7px; border: 1px solid #cbd9de; border-radius: 4px; background: #fff; color: #1d2b35; }
.chat-form button { min-height: 30px; padding: 5px 10px; border: 1px solid #31564f; border-radius: 4px; background: #31564f; color: #fff; cursor: pointer; }
.chat-sessions-bar { display: flex; align-items: center; gap: 4px; margin-top: 6px; }
.chat-session-select { flex: 1; min-width: 0; min-height: 22px; padding: 1px 4px; border: 1px solid #cbd9de; border-radius: 4px; background: rgba(255,255,255,.85); color: #31564f; font-size: 11px; }
.chat-sessions-bar .chat-toggle { flex: 0 0 22px; min-width: 22px; min-height: 22px; font-size: 12px; }
.chat-usage { flex: 0 0 auto; margin-left: 2px; color: #71818d; font-size: 10px; white-space: nowrap; }
.chat-attachments { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 6px; }
.chat-attach-chip { position: relative; display: inline-flex; }
.chat-attach-chip img { width: 44px; height: 44px; object-fit: cover; border: 1px solid #cbd9de; border-radius: 4px; }
.chat-attach-chip button { position: absolute; top: -6px; right: -6px; width: 16px; height: 16px; padding: 0; border: 0; border-radius: 50%; background: #31564f; color: #fff; font-size: 11px; line-height: 1; cursor: pointer; }
.chat-attach { flex: 0 0 auto; min-width: 30px; padding: 5px 6px !important; border: 1px solid #cbd9de !important; background: rgba(255,255,255,.85) !important; color: #31564f !important; font-size: 14px; }
.chat-msg-images { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
.chat-msg-images img { max-width: 120px; max-height: 90px; border-radius: 4px; }
.chat-meta { margin-top: 4px; color: #71818d; font-size: 10px; }
.chat-message.user .chat-meta { color: rgba(255,255,255,.7); }
.ai-instr-list { margin: 4px 0; }
.ai-instr-row { display: flex; align-items: center; gap: 6px; font-size: 12px; margin: 3px 0; }
.ai-instr-row button { font-size: 11px; padding: 1px 6px; }
.ai-instr-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: flex; align-items: center; gap: 4px; }
.ai-instr-editor { margin-top: 8px; padding: 6px; border: 1px solid #cbd9de; border-radius: 6px; }
.chat-panel.collapsed { width: 40px; height: 40px; padding: 7px; overflow: hidden; }
.chat-panel.collapsed .chat-header { justify-content: center; }
.chat-panel.collapsed .chat-header strong,
.chat-panel.collapsed .chat-header .chat-provider-box,
.chat-panel.collapsed .chat-header #chat-clear,
.chat-panel.collapsed .chat-sessions-bar,
.chat-panel.collapsed .chat-messages,
.chat-panel.collapsed .chat-attachments,
.chat-panel.collapsed .chat-form { display: none; }
@media (max-width: 850px) { .chat-panel { right: 14px; left: 14px; bottom: 60px; width: auto; max-height: 45%; } }
#setpane-ai .field-label { display: block; font-size: 12px; margin: 8px 0 3px; }
#setpane-ai .hint { color: #666; font-size: 11px; margin: 6px 0; }
#setpane-ai .hint code { background: #eef2f4; padding: 0 3px; border-radius: 3px; }
#setpane-ai input[type="text"], #setpane-ai input[type="password"], #setpane-ai input[type="number"], #setpane-ai select, #setpane-ai textarea { box-sizing: border-box; max-width: 100%; }
#setpane-ai .secret { -webkit-text-security: disc; }
#setpane-ai .ai-subnav { display: flex; gap: 4px; margin-bottom: 8px; flex-wrap: wrap; }
#setpane-ai .ai-subnav button { flex: 1; min-width: 60px; padding: 4px 2px; font-size: 12px; border: 1px solid #ccc; border-radius: 4px; background: #f4f6f8; cursor: pointer; }
#setpane-ai .ai-subnav button.active { background: #2c5ea8; color: #fff; border-color: #2c5ea8; }
#setpane-ai .ai-subpane:not(.active) { display: none; }
#setpane-ai .ai-sec-title { font-weight: 600; font-size: 12px; margin: 4px 0; }
.mcp-server-row { display: flex; align-items: center; gap: 6px; font-size: 12px; margin: 3px 0; }
.mcp-server-row button { font-size: 11px; padding: 1px 6px; }
.mcp-server-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

const CHAT_PANEL_HTML = `
<aside class="chat-panel" id="chat-panel" aria-label="AIチャット" data-i18n-attr="aria-label:chat.ariaLabel">
  <div class="chat-header">
    <span class="chat-provider-box">
      <select id="chat-provider-switch" class="chat-provider-switch" title="使用するAIを選択" data-i18n-attr="title:chat.providerSwitch"></select>
      <strong id="chat-provider-label" class="chat-provider-label"></strong>
    </span>
    <span style="margin-left:auto;display:flex;gap:4px;">
      <button id="chat-clear" class="chat-toggle" type="button" aria-label="履歴をクリア" title="履歴をクリア" data-i18n-attr="aria-label:chat.clear;title:chat.clear">🗑</button>
      <button id="chat-panel-toggle" class="chat-toggle" type="button" aria-label="最小化" data-i18n-attr="aria-label:common.minimize">−</button>
    </span>
  </div>
  <div class="chat-sessions-bar">
    <select id="chat-session-select" class="chat-session-select" title="チャットセッション" data-i18n-attr="title:chat.sessionSelect"></select>
    <button id="chat-session-new" class="chat-toggle" type="button" title="新規チャット" data-i18n-attr="title:chat.sessionNew">＋</button>
    <button id="chat-session-export" class="chat-toggle" type="button" title="エクスポート" data-i18n-attr="title:chat.sessionExport">⤓</button>
    <button id="chat-session-delete" class="chat-toggle" type="button" title="セッションを削除" data-i18n-attr="title:chat.sessionDelete">✕</button>
    <span id="chat-usage" class="chat-usage"></span>
  </div>
  <div id="chat-messages" class="chat-messages" aria-live="polite"></div>
  <div id="chat-attachments" class="chat-attachments" hidden></div>
  <form id="chat-form" class="chat-form">
    <button id="chat-attach" class="chat-attach" type="button" title="画像を添付" data-i18n-attr="title:chat.attach">📎</button>
    <input id="chat-attach-file" type="file" accept="image/*" multiple hidden />
    <input id="chat-input" type="text" placeholder="メッセージを入力 (/ でコマンド)" data-i18n-attr="placeholder:chat.placeholder" autocomplete="off" />
    <button type="submit" data-i18n="chat.send">送信</button>
  </form>
</aside>`;

// プレイヤー向け AI 設定（cesium の管理 → AI ペインと同じ要素 id・同じサブタブ構成の簡略版）。
// 各エンジンの index.html が置いた #setpane-ai へ注入し setupAiSettings が配線する
const AI_SETTINGS_HTML = `
<nav class="ai-subnav">
  <button type="button" class="active" data-manage-sub="ai-pane-chat" data-i18n="manage.section.chat">チャット (AI)</button>
  <button type="button" data-manage-sub="ai-install-panel" data-i18n="manage.section.install">インストール</button>
  <button type="button" data-manage-sub="ai-pane-instructions" data-i18n="chat.customInstructionsLabel">追加指示</button>
  <button type="button" data-manage-sub="datasource-panel" data-i18n="manage.section.datasource">データソース</button>
  <button type="button" data-manage-sub="plugin-panel" data-i18n="google.tab.plugin">プラグイン</button>
</nav>
<section id="ai-pane-chat" class="ai-subpane active">
  <label class="field-label" for="chat-provider" data-i18n="chat.provider.label">AI プロバイダ</label>
  <select id="chat-provider">
    <option value="gemini" selected data-i18n="chat.provider.gemini">【API】Gemini (Google)</option>
    <option value="copilotapi" data-i18n="chat.provider.copilotapi">【API】GitHub Copilot</option>
    <option value="azure" data-i18n="chat.provider.azure">【API】Azure OpenAI</option>
    <option value="sakura" data-i18n="chat.provider.sakura">【API】さくらAIEngine</option>
    <option value="anthropic" data-i18n="chat.provider.anthropic">【API】Anthropic (Claude)</option>
    <option value="openai" data-i18n="chat.provider.openai">【API】OpenAI互換 (GitHub Models 等)</option>
    <option value="copilot" data-i18n="chat.provider.copilot">【ACP】GitHub Copilot</option>
    <option value="devin" data-i18n="chat.provider.devin">【ACP】Devin</option>
    <option value="acp" data-i18n="chat.provider.acp">【ACP】カスタムエージェント</option>
    <option value="antigravity" data-i18n="chat.provider.antigravity">【ブリッジ】Antigravity</option>
    <option value="agent" data-i18n="chat.provider.agent">【ブリッジ】外部エージェント</option>
  </select>
  <div id="gemini-fields">
    <p class="hint" data-i18n-html="google.gemini.hint">Gemini API（AIチャット用）の設定です。<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a> で発行したキーを入力してください。</p>
    <label class="field-label" for="google-api-key" data-i18n="google.gemini.keyLabel">Gemini API キー</label>
    <input id="google-api-key" type="text" class="secret" data-1p-ignore data-lpignore="true" data-bwignore placeholder="Gemini APIキーを入力" autocomplete="off" size="28" />
    <label class="field-label" for="google-gemini-model" data-i18n="google.gemini.modelLabel">Gemini モデル</label>
    <select id="google-gemini-model">
      <option value="gemini-3.1-flash-lite" selected>gemini-3.1-flash-lite (標準・低コスト)</option>
      <option value="gemini-3.6-flash">gemini-3.6-flash</option>
      <option value="gemini-3.5-flash">gemini-3.5-flash</option>
      <option value="gemini-3.1-pro-preview">gemini-3.1-pro-preview</option>
    </select>
  </div>
  <div id="openai-fields" hidden>
    <p class="hint" data-i18n-html="chat.openai.hint">AIチャットに使う OpenAI 互換 API の設定です。</p>
    <label class="field-label" for="openai-preset" data-i18n="chat.openai.presetLabel">接続プリセット</label>
    <select id="openai-preset">
      <option value="" data-i18n="chat.openai.presetCustom">カスタム（手動入力）</option>
      <option value="https://models.github.ai/inference">GitHub Models</option>
      <option value="https://api.openai.com/v1">OpenAI</option>
      <option value="http://localhost:11434/v1">Ollama (localhost:11434)</option>
      <option value="http://localhost:1234/v1">LM Studio (localhost:1234)</option>
    </select>
    <label class="field-label" for="openai-base-url" data-i18n="chat.openai.baseUrlLabel">エンドポイント ベースURL</label>
    <input id="openai-base-url" type="text" placeholder="https://models.github.ai/inference" autocomplete="off" size="28" />
    <label class="field-label" for="openai-api-key" data-i18n="chat.openai.keyLabel">APIキー / トークン</label>
    <input id="openai-api-key" type="text" class="secret" data-1p-ignore data-lpignore="true" data-bwignore placeholder="GitHub PAT 等" autocomplete="off" size="28" />
    <label class="field-label" for="openai-model" data-i18n="chat.openai.modelLabel">モデル</label>
    <select id="openai-model"></select>
    <div style="display:flex;gap:6px;margin-top:6px;">
      <button id="openai-fetch-models" type="button" data-i18n="chat.openai.fetchModels">モデル一覧を取得</button>
    </div>
    <p id="openai-models-status" class="hint" aria-live="polite"></p>
  </div>
  <div id="sakura-fields" hidden>
    <p class="hint" data-i18n-html="chat.sakura.hint"></p>
    <p class="hint" data-i18n-html="chat.openai.security"></p>
    <label class="field-label" for="sakura-api-key" data-i18n="chat.openai.keyLabel">APIキー / トークン</label>
    <input id="sakura-api-key" type="text" class="secret" data-1p-ignore data-lpignore="true" data-bwignore placeholder="アカウントトークン" autocomplete="off" size="28" />
    <label class="field-label" for="sakura-model" data-i18n="chat.openai.modelLabel">モデル</label>
    <select id="sakura-model"></select>
    <div style="display:flex;gap:6px;margin-top:6px;">
      <button id="sakura-fetch-models" type="button" data-i18n="chat.openai.fetchModels">モデル一覧を取得</button>
    </div>
    <p id="sakura-models-status" class="hint" aria-live="polite"></p>
  </div>
  <div id="anthropic-fields" hidden>
    <p class="hint" data-i18n-html="chat.anthropic.hint"></p>
    <label class="field-label" for="anthropic-api-key" data-i18n="chat.anthropic.keyLabel">APIキー</label>
    <input id="anthropic-api-key" type="text" class="secret" data-1p-ignore data-lpignore="true" data-bwignore placeholder="sk-ant-..." autocomplete="off" size="28" />
    <label class="field-label" for="anthropic-model" data-i18n="chat.anthropic.modelLabel">モデル</label>
    <input id="anthropic-model" type="text" placeholder="claude-sonnet-4-5" autocomplete="off" size="28" />
    <label class="field-label" for="anthropic-base-url" data-i18n="chat.anthropic.baseUrlLabel">エンドポイント ベースURL（省略可）</label>
    <input id="anthropic-base-url" type="text" placeholder="https://api.anthropic.com" autocomplete="off" size="28" />
  </div>
  <div id="azure-fields" hidden>
    <p class="hint" data-i18n-html="chat.azure.hint"></p>
    <label class="field-label" for="azure-base-url" data-i18n="chat.azure.baseUrlLabel">リソース エンドポイントURL</label>
    <input id="azure-base-url" type="text" placeholder="https://<resource>.openai.azure.com" autocomplete="off" size="28" />
    <label class="field-label" for="azure-api-key" data-i18n="chat.azure.keyLabel">APIキー</label>
    <input id="azure-api-key" type="text" class="secret" data-1p-ignore data-lpignore="true" data-bwignore autocomplete="off" size="28" />
    <label class="field-label" for="azure-deployment" data-i18n="chat.azure.deploymentLabel">デプロイ名</label>
    <input id="azure-deployment" type="text" placeholder="my-deployment" autocomplete="off" size="28" />
    <label class="field-label" for="azure-api-version" data-i18n="chat.azure.apiVersionLabel">API バージョン（省略可）</label>
    <input id="azure-api-version" type="text" placeholder="2024-10-21" autocomplete="off" size="28" />
  </div>
  <div id="copilotapi-fields" hidden>
    <p class="hint" data-i18n-html="chat.copilotapi.hint"></p>
    <p class="hint" data-i18n-html="chat.openai.security"></p>
    <div style="display:flex;gap:6px;align-items:center;">
      <button id="copilotapi-signin" type="button" data-i18n="chat.copilotapi.signin">GitHubでサインイン</button>
    </div>
    <p id="copilotapi-signin-status" class="hint" aria-live="polite"></p>
    <label class="field-label" for="copilotapi-token" data-i18n="chat.copilotapi.tokenLabel">GitHub トークン</label>
    <input id="copilotapi-token" type="text" class="secret" data-1p-ignore data-lpignore="true" data-bwignore placeholder="OAuth トークン" autocomplete="off" size="28" />
    <label class="field-label" for="copilotapi-base" data-i18n="chat.copilotapi.baseLabel">エンドポイント ベースURL（省略可）</label>
    <input id="copilotapi-base" type="text" placeholder="https://api.githubcopilot.com" autocomplete="off" size="28" />
    <label class="field-label" for="copilotapi-model" data-i18n="chat.openai.modelLabel">モデル</label>
    <select id="copilotapi-model"></select>
    <div style="display:flex;gap:6px;margin-top:6px;">
      <button id="copilotapi-fetch-models" type="button" data-i18n="chat.openai.fetchModels">モデル一覧を取得</button>
    </div>
    <p id="copilotapi-models-status" class="hint" aria-live="polite"></p>
  </div>
  <div id="bridge-fields" hidden>
    <p class="hint provider-only" data-for="agent" data-i18n-html="agent.externalHint" hidden></p>
    <p class="hint provider-only" data-for="copilot" data-i18n-html="chat.copilot.hint" hidden></p>
    <p class="hint provider-only" data-for="devin" data-i18n-html="chat.devin.hint" hidden></p>
    <p class="hint provider-only" data-for="antigravity" data-i18n-html="chat.antigravity.hint" hidden></p>
    <p class="hint provider-only" data-for="acp" data-i18n-html="chat.acp.hint" hidden></p>
    <label class="field-label" for="agent-endpoint" data-i18n="agent.endpointLabel">エンドポイントURL</label>
    <input id="agent-endpoint" type="text" placeholder="http://127.0.0.1:9000/agent" autocomplete="off" size="28" />
    <p class="hint" id="bridge-install-hint" data-i18n-html="chat.bridge.installTabHint" hidden></p>
    <div class="provider-only" data-for="agent" hidden>
      <label class="field-label" for="agent-token" data-i18n="agent.tokenLabel">トークン（任意）</label>
      <input id="agent-token" type="text" class="secret" data-1p-ignore data-lpignore="true" data-bwignore placeholder="Bearer トークン（省略可）" autocomplete="off" size="28" />
      <label><input id="agent-send-key" type="checkbox" /> <span data-i18n="agent.sendKeyLabel">自分の Gemini API キーをエージェントへ送信（BYO）</span></label>
      <p class="hint" id="agent-backend-status" aria-live="polite"></p>
    </div>
    <div id="copilot-fields" class="provider-only" data-for="copilot" hidden>
      <label class="field-label" for="copilot-model" data-i18n="chat.copilot.modelLabel">モデル</label>
      <select id="copilot-model"></select>
      <p class="hint" id="copilot-endpoint-status" aria-live="polite"></p>
    </div>
    <div id="devin-fields" class="provider-only" data-for="devin" hidden>
      <label class="field-label" for="devin-api-key" data-i18n="chat.devin.apiKeyLabel">Devin APIキー（任意）</label>
      <input id="devin-api-key" type="text" class="secret" data-1p-ignore data-lpignore="true" data-bwignore placeholder="cog_..." autocomplete="off" size="28" />
      <label class="field-label" for="devin-model" data-i18n="chat.devin.modelLabel">モデル</label>
      <select id="devin-model"></select>
      <p class="hint" id="devin-endpoint-status" aria-live="polite"></p>
    </div>
    <div id="antigravity-fields" class="provider-only" data-for="antigravity" hidden>
      <label class="field-label" for="antigravity-model" data-i18n="chat.antigravity.modelLabel">モデル</label>
      <select id="antigravity-model"></select>
      <p class="hint" id="antigravity-endpoint-status" aria-live="polite"></p>
    </div>
    <div id="acp-fields" class="provider-only" data-for="acp" hidden>
      <label class="field-label" for="acp-model" data-i18n="chat.acp.modelLabel">モデル</label>
      <select id="acp-model"></select>
      <p class="hint" id="acp-endpoint-status" aria-live="polite"></p>
    </div>
  </div>
  <label class="field-label" for="google-tool-max-steps" data-i18n="google.gemini.toolStepsLabel">ツール実行の上限往復数</label>
  <input id="google-tool-max-steps" type="number" min="1" max="20" step="1" />
  <div style="margin-top:10px;">
    <button id="google-settings-save" type="button" data-i18n="common.save">保存</button>
  </div>
  <p id="google-settings-status" class="hint" aria-live="polite"></p>
  <p id="google-proxy-status" class="hint" aria-live="polite"></p>
</section>
<section id="ai-install-panel" class="ai-subpane">
  <p class="hint"><span data-i18n="env.label">環境: </span><code class="env-kind">-</code></p>
  <div class="install-row" data-for="hub">
    【CDN】 <strong data-i18n="chat.bridge.hubTitle">ブリッジハブ</strong> <span class="cli-state" data-provider="hub" aria-live="polite"></span><br />
    <p class="hint" id="bridge-hub-note"><span data-i18n-html="chat.bridge.hubNote"></span></p>
    <button type="button" id="bridge-hub-install" data-i18n="chat.bridge.hubInstall">ハブインストーラーをダウンロード</button>
    <a href="../download/bridge-hub-setup.exe" download="bridge-hub-setup.exe" data-i18n="chat.bridge.hubDownloadExe">bridge-hub-setup.exe をダウンロード</a>
    <a href="../download/bridge-hub-setup.zip" download="bridge-hub-setup.zip" data-i18n="chat.bridge.hubDownload">bridge-hub-setup.zip をダウンロード</a>
    <span id="bridge-hub-status" aria-live="polite"></span>
  </div>
  <div class="install-row" data-for="copilot" style="margin-top:8px;">
    【CDN】【アプリ】 <strong>GitHub Copilot</strong> <span class="cli-state" data-provider="copilot" aria-live="polite"></span><br />
    <button type="button" class="bridge-setup-install" data-i18n="chat.bridge.autoInstall">CLI を自動インストール</button>
    <button type="button" class="bridge-setup-login" data-i18n="chat.bridge.login">CLI ログイン</button>
    <span class="hint bridge-setup-note" aria-live="polite"></span>
  </div>
  <div class="install-row" data-for="devin" style="margin-top:8px;">
    【CDN】【アプリ】 <strong>Devin</strong> <span class="cli-state" data-provider="devin" aria-live="polite"></span><br />
    <button type="button" class="bridge-setup-install" data-i18n="chat.bridge.autoInstall">CLI を自動インストール</button>
    <button type="button" class="bridge-setup-login" data-i18n="chat.bridge.login">CLI ログイン</button>
    <span class="hint bridge-setup-note" aria-live="polite"></span>
  </div>
  <div class="install-row" data-for="antigravity" style="margin-top:8px;">
    【CDN】【アプリ】 <strong>Antigravity</strong> <span class="cli-state" data-provider="antigravity" aria-live="polite"></span><br />
    <button type="button" class="bridge-setup-install" data-i18n="chat.bridge.autoInstall">CLI を自動インストール</button>
    <button type="button" class="bridge-setup-login" data-i18n="chat.bridge.login">CLI ログイン</button>
    <span class="hint bridge-setup-note" aria-live="polite"></span>
  </div>
</section>
<section id="ai-pane-instructions" class="ai-subpane">
  <textarea id="chat-custom-instructions" rows="6" maxlength="8000" placeholder="AIにいつも守ってほしい指示を入力" style="width:100%;box-sizing:border-box;"></textarea>
  <div style="margin-top:6px;">
    <button id="chat-instructions-save" type="button" data-i18n="common.save">保存</button>
  </div>
  <p id="chat-instructions-status" class="hint" aria-live="polite"></p>
  <div id="ai-instr-root"></div>
</section>
<section id="datasource-panel" class="ai-subpane">
  <p class="hint" data-i18n-html="mcp.hint">AI チャットへ外部データソースのツールを追加します（MCP）。</p>
  <div class="ai-sec-title" data-i18n="mcp.box.title">Box</div>
  <label class="field-label" for="box-client-id" data-i18n="mcp.box.clientIdLabel">Client ID</label>
  <input id="box-client-id" type="text" placeholder="Box アプリの Client ID" autocomplete="off" size="28" />
  <div style="display:flex;gap:6px;margin-top:6px;">
    <button id="box-connect" type="button" data-i18n="mcp.box.connect">Box に接続</button>
    <button id="box-disconnect" type="button" data-i18n="mcp.box.disconnect">切断</button>
  </div>
  <p id="box-status" class="hint" aria-live="polite"></p>
  <div class="ai-sec-title" data-i18n="mcp.add.title">MCP サーバー追加</div>
  <label class="field-label" for="mcp-add-name" data-i18n="mcp.add.nameLabel">名前</label>
  <input id="mcp-add-name" type="text" placeholder="my-server" autocomplete="off" size="28" />
  <label class="field-label" for="mcp-add-url" data-i18n="mcp.add.urlLabel">エンドポイント URL</label>
  <input id="mcp-add-url" type="text" placeholder="https://example.com/mcp" autocomplete="off" size="28" />
  <label class="field-label" for="mcp-add-token" data-i18n="mcp.add.tokenLabel">Bearer トークン（任意）</label>
  <input id="mcp-add-token" type="text" class="secret" data-1p-ignore data-lpignore="true" data-bwignore placeholder="省略可" autocomplete="off" size="28" />
  <div style="display:flex;gap:6px;margin-top:6px;">
    <button id="mcp-add" type="button" data-i18n="mcp.add.add">追加して接続</button>
  </div>
  <div class="ai-sec-title" data-i18n="mcp.list.title">登録サーバー</div>
  <div id="mcp-server-list"></div>
  <label style="margin-top:10px;display:block;"><input id="mcp-allow-write" type="checkbox" /> <span data-i18n="mcp.allowWrite">書き込み系ツールも AI に公開する</span></label>
  <p id="mcp-status" class="hint" aria-live="polite"></p>
</section>
<section id="plugin-panel" class="ai-subpane">
  <div id="agent-plugin-list"></div>
  <div style="display:flex;gap:6px;margin-top:8px;">
    <button id="agent-import" type="button" data-i18n="agent.import">取込</button>
    <input id="agent-import-file" type="file" accept=".kasp,.json,.js" multiple style="display:none;" />
    <button id="agent-refresh" type="button" data-i18n="agent.refresh">更新</button>
  </div>
  <p id="agent-status" class="hint" aria-live="polite"></p>
</section>`;

function ensureAiChatStyle() {
  if (document.querySelector("#kasc-ai-chat-style")) return;
  const style = document.createElement("style");
  style.id = "kasc-ai-chat-style";
  style.textContent = AI_CHAT_CSS;
  document.head.append(style);
}

// チャットパネル: 既存マークアップがあればそれを使い、無ければ注入する
function ensureChatDom() {
  if (document.querySelector("#chat-panel")) return;
  ensureAiChatStyle();
  const host = document.createElement("div");
  host.innerHTML = CHAT_PANEL_HTML;
  const panel = host.firstElementChild;
  document.body.append(panel);
  applyI18n(panel);
}

// AI 設定欄: cesium は管理ウィンドウ内の既存マークアップ。
// プレイヤーは設定ウィンドウの #setpane-ai へ注入する
function ensureAiSettingsDom() {
  if (document.querySelector("#chat-provider")) return;
  const pane = document.querySelector("#setpane-ai");
  if (!pane) return;
  pane.innerHTML = AI_SETTINGS_HTML;
  // cesium の manage-subnav と同じく data-manage-sub 指名でサブパネルを切替える
  pane.querySelectorAll(".ai-subnav button[data-manage-sub]").forEach(btn => {
    btn.addEventListener("click", () => {
      pane.querySelectorAll(".ai-subnav button").forEach(item => item.classList.toggle("active", item === btn));
      pane.querySelectorAll(".ai-subpane").forEach(panel => panel.classList.toggle("active", panel.id === btn.dataset.manageSub));
      if (btn.dataset.manageSub === "ai-install-panel") void refreshCliSetupStates();
    });
  });
  applyI18n(pane);
}

// capabilities 取得後にブリッジ選択肢・既定プロバイダ・設定欄を再同期する
// （起動時は capabilities 未取得で gemini 表示になっているため）
export function resyncProviderSelect() {
  const providerSelect = document.querySelector("#chat-provider");
  if (!providerSelect) return;
  const wanted = getChatProvider();
  if (providerSelect.querySelector(`option[value="${wanted}"]`)) {
    if (providerSelect.value !== wanted) providerSelect.value = wanted;
    providerSelect.dispatchEvent(new Event("change"));
  }
}

// リモートコマンド経路(local ティアのみ): 外部プロセスが /api/command に POST した
// コマンドをロングポーリングで受信し、チャットツールと同じ経路(executeChatTool)で実行する。
// 実行結果は /api/command/results へ返す。破壊的操作はチャット同様確認ダイアログが出る
export function startRemoteCommandLoop() {
  if (!hasBackendFeature("remoteCommand")) return;
  let remoteCommandSince = 0;
  let remoteCommandInitialized = false;
  const remoteCommandLoop = async () => {
    for (;;) {
      try {
        const res = await fetch(backendUrl(`/api/command?since=${remoteCommandSince}&wait=25`), { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => ({}));
        // サーバー再起動でコマンド id が振り直された場合は since を巻き戻す
        // (巻き戻さないと新 id が常に since 以下となり全コマンドを取りこぼす)
        if (remoteCommandInitialized && (Number(data?.latest) || 0) < remoteCommandSince) {
          remoteCommandSince = 0;
        }
        if (!remoteCommandInitialized) {
          // ページ読込前に滞留したコマンドは実行せず、以降の新規分のみ処理する
          remoteCommandSince = Number(data?.latest) || 0;
          remoteCommandInitialized = true;
          continue;
        }
        const results = [];
        for (const cmd of Array.isArray(data?.commands) ? data.commands : []) {
          remoteCommandSince = Math.max(remoteCommandSince, Number(cmd?.id) || 0);
          if (!cmd || typeof cmd.name !== "string") continue;
          try {
            const out = await executeChatTool(cmd.name, cmd.args || {});
            results.push({ id: cmd.id, ok: out?.ok !== false, result: out });
          } catch (error) {
            results.push({ id: cmd.id, ok: false, result: { message: String(error && error.message || error) } });
          }
        }
        if (results.length) {
          await fetch(backendUrl("/api/command/results"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ results }),
          });
        }
      } catch (error) {
        await new Promise(r => setTimeout(r, 3000));
      }
    }
  };
  void remoteCommandLoop();
}

// capabilities 確定後に行う接続系の初期化一式（ブリッジ選択肢・MCP・リモートコマンド）
export function startAiBackend() {
  updateBridgeProviderOptions();
  resyncProviderSelect();
  updateChatPanelVisibility();
  // MCP 接続基盤。mcpProxy の有無で直叩き→プロキシのフォールバック可否を決める
  initMcp({ hasProxy: () => hasBackendFeature("mcpProxy") });
  initBoxAuth();
  void handleBoxRedirect()
    .then(r => { if (r === "done") console.log("[mcp] Box OAuth 接続が完了しました"); })
    .catch(e => console.error(e));
  void connectEnabledMcpServers();
  void autoConnectQgis();
  startRemoteCommandLoop();
  if (mcpBrowserBridgeEnabled()) startMcpBrowserBridge();
}

// 起動時の QGIS Live 自動接続。稼働中のセッションを検出できれば
// qgis-live を MCP サーバーとして登録・接続し、AI が qgis_pyeval /
// qgis_bridge_call 等のツールを持つ状態にする（書き込み系は従来通り
// mcpAllowWrite ゲート対象）。ユーザーが MCP パネルで qgis-live を
// OFF にした場合は自動接続しない。QGIS は後から起動し得るため、
// 見つからなくても起動直後は数回に分けて再検出する
export async function autoConnectQgis() {
  for (let i = 0; i < 6; i++) {
    const server = getMcpServer("qgis-live");
    if (server && server.enabled === false) return;
    if (mcpRuntime("qgis-live").connected) return;
    resetQgisOgrDiscovery();
    if (await ensureQgisMcp()) {
      const statusEl = document.querySelector("#qgis-status");
      if (statusEl) statusEl.textContent = t("mcp.addOk", { count: mcpRuntime("qgis-live").tools.length });
      return;
    }
    await new Promise(r => setTimeout(r, 15000));
  }
}

// AI チャットのエントリポイント。各エンジンの app.js が起動時に呼ぶ。
// - engine: "cesium" | "maplibre" | "openlayers" | "leaflet"（ツール絞り込み・
//   システム指示の補足に使う）
// - manageBackend: true なら本モジュールが /health + /api/capabilities を取得し
//   MCP/ブリッジ/リモートコマンドの初期化まで行う（プレイヤー系）。
//   cesium は app.js の detectBackend + 起動シーケンスが担うため false
export async function initAiChat({ engine = "cesium", manageBackend = false } = {}) {
  aiEngine = engine || "cesium";
  await initI18n();
  ensureChatDom();
  ensureAiSettingsDom();
  setupChatPanel();
  setupAiSettings();
  setupAgentPanel();
  setupDataSources();
  if (manageBackend) {
    await loadBackendCapabilities();
    startAiBackend();
  }
}

// ---- 汎用 UI ブリッジ公開面（kasugaiApi.listUiControls/controlUi の実体） ----
// アプリ内の操作要素を列挙する。filter は target/label の部分一致
// listUiControls の走査対象文書。data-ui-bridge 属性を持つ同一オリジン iframe
// の文書も含め、その中の要素は target に "#<iframeId>/" 接頭辞が付く
// (クロスオリジン・sandbox iframe は contentDocument に触れないため自動除外)
function uiBridgeDocuments() {
  const docs = [{ doc: document, prefix: "" }];
  for (const f of document.querySelectorAll("iframe[data-ui-bridge][id]")) {
    try {
      const d = f.contentDocument;
      if (d) docs.push({ doc: d, prefix: `#${f.id}/` });
    } catch (_) { /* クロスオリジン・sandbox は除外 */ }
  }
  return docs;
}

export function listUiControls(filter) {
  const q = String(filter || "").toLowerCase().trim();
  const entries = [];
  const seen = new Set();
  for (const { doc, prefix } of uiBridgeDocuments()) {
    for (const el of doc.querySelectorAll("button, input, select, textarea, a[href]")) {
      if (el.type === "hidden") continue;
      if (el.closest(UI_BRIDGE_SKIP_SELECTOR)) continue;
      const entry = uiBridgeEntry(el);
      if (!entry.target) continue;
      if (prefix) entry.target = prefix + entry.target;
      if (seen.has(entry.target)) continue;
      seen.add(entry.target);
      if (q && !`${entry.target} ${entry.label}`.toLowerCase().includes(q)) continue;
      entries.push(entry);
    }
  }
  return entries;
}

// 任意の UI 要素を click/set/get で操作する。set は実ユーザー操作と同じく
// input→change イベントを発火させるため、設定保存・再描画も通常通り走る
export function controlUi(target, { action, value } = {}) {
  // "#<iframeId>/..." で解決した要素は、返す target にも接頭辞を戻す
  // (そのまま再指定できるよう listUiControls と同じ形式に揃える)
  const prefix = /^#[\w-]+\//.exec(String(target || "").trim())?.[0] || "";
  const entryOf = (el, opts) => {
    const e = uiBridgeEntry(el, opts);
    if (prefix && e.target) e.target = prefix + e.target;
    return e;
  };
  const el = resolveUiControlTarget(target);
  if (!el) return { ok: false, message: t("tool.uiTargetNotFound", { target }) };
  const kind = uiBridgeKind(el);
  const tag = el.tagName.toLowerCase();
  const clickKind = kind === "button" || kind === "tab" || tag === "a" || kind === "file" || tag === "label";
  const act = action ? String(action).toLowerCase() : (value !== undefined ? "set" : (clickKind ? "click" : "get"));
  if (act === "get") return { ok: true, ...entryOf(el, { brief: false }) };
  if (act === "click") {
    if (el.disabled) return { ok: false, message: t("tool.uiDisabled", { target }) };
    el.click();
    return { ok: true, ...entryOf(el) };
  }
  if (act !== "set") return { ok: false, message: t("tool.uiBadAction", { action: act, target }) };
  if (kind === "file") return { ok: false, message: t("tool.uiFileInput", { target }) };
  if (el.disabled) return { ok: false, message: t("tool.uiDisabled", { target }) };
  if (el.readOnly) return { ok: false, message: t("tool.uiReadonly", { target }) };
  if (kind === "checkbox" || kind === "radio") {
    const on = typeof value === "boolean" ? value : /^(true|1|on|yes)$/i.test(String(value));
    if (el.checked !== on) {
      el.checked = on;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return { ok: true, ...entryOf(el) };
  }
  if (kind === "select") {
    const v = String(value ?? "");
    const option = [...el.options].find(o => o.value === v || (o.textContent || "").trim() === v);
    if (!option) {
      return { ok: false, message: t("tool.uiInvalidValue", { value: v, target }), options: [...el.options].slice(0, 60).map(o => ({ value: o.value, label: (o.textContent || "").trim() })) };
    }
    if (el.value !== option.value) {
      el.value = option.value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return { ok: true, ...entryOf(el) };
  }
  if (kind === "input" || kind === "range" || kind === "password" || kind === "textarea") {
    el.value = String(value ?? "");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, ...entryOf(el) };
  }
  return { ok: false, message: t("tool.uiBadAction", { action: "set", target }) };
}
