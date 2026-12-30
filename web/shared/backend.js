// KASUGAI Canvas — バックエンド検出と API ベース解決（エンジン横断で共有）
// 同一オリジン(アプリ版・Cloud Run・Workers)を優先し、バックエンドを持たない
// 静的配信(CDN ホスト版・file://)では起動中のローカルアプリ(127.0.0.1:8510)を
// バックエンドとして検出する。ローカルアプリは /api/*・/health で ACAO:*、
// /projects/* で許可オリジン限定の CORS+PNA に応答するため、https の
// ホスト版ページからもそのまま読み書きできる

// ローカルアプリの既定待受。QGIS geo_webview 連携や .kasc 関連付けと同じく
// 127.0.0.1:8510 固定で探す
export const LOCAL_BACKEND_ORIGIN = "http://127.0.0.1:8510";

let capabilities = null;
let resolved = false;
// /health が応答したか（capabilities を返さないバックエンドも「生存」扱い）
let alive = false;
// "" = 同一オリジン（相対パスでよい）。静的配信でローカルアプリを検出した
// 場合はそのオリジン（例: http://127.0.0.1:8510）
let base = "";
let detectPromise = null;

// 検出済みバックエンドのオリジン。"" の場合は同一オリジン
export function backendBaseUrl() { return base; }
// "/api/x" 等のバックエンドパスを実 URL へ解決する
export function backendUrl(path) { return `${base}${path}`; }
export function getBackendCapabilities() { return capabilities; }
export function isBackendCapabilitiesResolved() { return resolved; }
export function isBackendAlive() { return alive; }
export function hasBackendFeature(name) {
  return !!capabilities?.features?.includes(name);
}

// .kasc に直接書けるローカルファイル参照（Windows 絶対パス・UNC・file: URL）を
// ローカルアプリの /api/local-file/<root>/<file> へ変換する。
// ルートをファイルの親ディレクトリにすることで、Shapefile sidecar・QML画像・
// tileset.json 配下の相対参照がブラウザの通常URL解決で同じAPI内に留まる。
// ローカルアプリ未検出/未対応なら null（ブラウザ単体では file: や OSパスを
// fetch できないため、呼び出し側は従来どおり未解決の文字列を残す）
const LOCAL_FILE_ROOT_MAX_BYTES = 4096;

function base64UrlEncodeUtf8(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function isWindowsAbsolutePath(path) {
  return path.length >= 3 && /[a-z]/i.test(path[0]) && path[1] === ":"
    && (path[2] === "\\" || path[2] === "/");
}

function splitLocalFilePath(path) {
  const windows = isWindowsAbsolutePath(path) || path.startsWith("\\\\");
  const normalized = windows ? path.replace(/\//g, "\\") : path;
  const sep = windows ? "\\" : "/";
  const segments = normalized.split(sep);
  // XYZ 等のタイルテンプレートはプレースホルダ階層が実在しないため、
  // 最初の {…} セグメントの手前をルートにし、残りを相対テンプレートとして
  // 返す。描画側が {z}/{x}/{y} を置換した後の要求が同じルート配下へ入る
  const templateIndex = segments.findIndex(segment => /\{[^{}]+\}/.test(segment));
  if (templateIndex >= 0) {
    let root = segments.slice(0, templateIndex).join(sep);
    const file = segments.slice(templateIndex).join("/");
    if (/^[a-zA-Z]:$/.test(root)) root += "\\";
    if (!root && normalized.startsWith(sep)) root = sep;
    if (!root || !file) return null;
    return { root, file };
  }
  const index = normalized.lastIndexOf(sep);
  if (index < 0) return null;
  let root = normalized.slice(0, index);
  const file = normalized.slice(index + 1);
  if (/^[a-zA-Z]:$/.test(root)) root += "\\";
  if (!root && normalized.startsWith(sep)) root = sep;
  if (!root || !file || file === "." || file === "..") return null;
  return { root, file };
}

export function parseLocalFileReference(value) {
  const text = String(value || "").trim();
  if (!text) return null;
  if (isWindowsAbsolutePath(text) || text.startsWith("\\\\")) {
    return splitLocalFilePath(text);
  }
  if (!/^file:/i.test(text)) return null;
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== "file:") return null;
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return null; }
  const host = url.hostname && url.hostname !== "localhost" ? url.hostname : "";
  let path;
  if (host) {
    path = `\\\\${host}${pathname.replace(/\//g, "\\")}`;
  } else if (pathname.startsWith("/") && isWindowsAbsolutePath(pathname.slice(1))) {
    path = pathname.slice(1).replace(/\//g, "\\");
  } else if (isWindowsAbsolutePath(pathname)) {
    path = pathname.replace(/\//g, "\\");
  } else {
    path = pathname;
  }
  return splitLocalFilePath(path);
}

export function localFileApiUrl(value) {
  if (!hasBackendFeature("localFileRead")) return null;
  const ref = parseLocalFileReference(value);
  if (!ref) return null;
  const rootBytes = new TextEncoder().encode(ref.root);
  if (!rootBytes.length || rootBytes.length > LOCAL_FILE_ROOT_MAX_BYTES) return null;
  const token = base64UrlEncodeUtf8(ref.root);
  return `${backendUrl("/api/local-file")}/${token}/${ref.file.split("/").map(segment => encodeURIComponent(segment).replace(/%7B/gi, "{").replace(/%7D/gi, "}")).join("/")}`;
}

// /api/fetch プロキシに渡せる取得先かを判定する。同一オリジンは直接取得できる
// ためプロキシ不要で、ループバック(localhost/127.x/::1)は SSRF 対策により
// /api/fetch が 403 を返すため対象外としブラウザから直接取得させる。
// 正本はこのモジュール（ai-chat.js からも再 export される）
export function isFetchProxyTarget(url) {
  try {
    const target = new URL(String(url || ""));
    if (target.protocol !== "http:" && target.protocol !== "https:") return false;
    if (target.origin === location.origin) return false;
    const host = target.hostname.toLowerCase();
    return !(host === "localhost" || host.endsWith(".localhost")
      || host === "::1" || host === "[::1]" || /^127\./.test(host));
  } catch (e) {
    return false;
  }
}

// Range 転送を必要としない通常 GET 用の /api/fetch 書き換え。
// 画像タイル・GetFeatureInfo・凡例画像は fetchProxy 能力だけで使える。
// useProxy 指定が無い・バックエンド無し・プロキシ対象外の URL はそのまま返す
export function fetchProxyGetUrl(url, useProxy = false) {
  if (!useProxy || !/^https?:\/\//i.test(String(url || ""))) return url;
  if (!hasBackendFeature("fetchProxy")) return url;
  if (!isFetchProxyTarget(url)) return url;
  return `${backendUrl("/api/fetch")}?url=${encodeURIComponent(url)}`;
}

// リモート URL を検出済みバックエンドの /api/fetch 経由へ書き換える。
// fetchRange 能力(Range/HEAD 転送)があるバックエンドでのみ有効。
// useProxy 指定が無い・バックエンド無し・プロキシ対象外の URL はそのまま返す。
// 注意: Range 無しの全件 GET はサーバー側の上限(FETCH_MAX_BYTES=20MB)があるため、
// 巨大ファイルの全件読み込みを前提にする用途では opt-in とするのが安全
export function fetchProxyUrl(url, useProxy = false) {
  if (!useProxy || !/^https?:\/\//i.test(String(url || ""))) return url;
  if (!hasBackendFeature("fetchRange")) return url;
  return fetchProxyGetUrl(url, true);
}

// タイル URL テンプレートを /api/fetch の url= 値へエンコードする。
// `{z}` `{x}` `{y}` `{bbox-epsg-3857}`・Cesium の `{westProjected}` 等の
// プレースホルダはエンコードせず残し、エンジン側が値を置換した後も
// 正しいプロキシ URL になるようにする。それ以外の部分は通常どおり percent-encode。
export function encodeFetchProxyTemplate(url) {
  return String(url || "").split(/(\{[A-Za-z0-9_-]+\})/g)
    .map(part => /^\{[A-Za-z0-9_-]+\}$/.test(part) ? part : encodeURIComponent(part))
    .join("");
}

// タイル URL テンプレート版の /api/fetch 書き換え。WMS/WMTS の
// `proxy=on` で使い、バックエンドを持たない CDN/サーバーレス配信では
// 元のテンプレートを返して従来どおり直接接続へフォールバックする
export function fetchProxyTemplateUrl(url, useProxy = false) {
  if (!useProxy || !/^https?:\/\//i.test(String(url || ""))) return url;
  if (!hasBackendFeature("fetchProxy")) return url;
  if (!isFetchProxyTarget(url)) return url;
  return `${backendUrl("/api/fetch")}?url=${encodeFetchProxyTemplate(url)}`;
}

export function setBackendCapabilities(caps, done = true, baseUrl = base) {
  capabilities = caps && caps.tier ? caps : null;
  resolved = done;
  base = typeof baseUrl === "string" ? baseUrl : base;
}

// 検出済みバックエンドへの疎通がネットワークエラー（接続拒否等）で失敗した
// とき、以後の URL 解決が死んだオリジンを指し続けないよう検出状態を
// リセットする。HTTP 応答が得られた場合（404 等＝バックエンド自体は生存）
// は呼ばない。ローカルアプリ停止中の CDN ホスト版で、配信元の静的
// projects/ へフォールバックさせるために使う
export function markBackendUnreachable() {
  capabilities = null;
  alive = false;
  base = "";
}

// サーバー提供の Maps API キーは未保存時のみ自動登録（BYO キー優先）
function adoptServerMapsKey(caps) {
  try {
    const mapsKey = caps?.google?.mapsApiKey;
    if (mapsKey && !localStorage.getItem("googleMapsApiKey")) {
      localStorage.setItem("googleMapsApiKey", mapsKey);
    }
  } catch (e) {}
}

async function fetchCapabilities(origin) {
  const caps = await fetch(`${origin}/api/capabilities`, { cache: "no-store" })
    .then(r => (r.ok ? r.json() : null)).catch(() => null);
  return caps && caps.tier ? caps : null;
}

// Chrome の Local Network Access 権限状態。公開サイト→ローカルアプリの
// fetch はこの権限が必要で、未対応ブラウザ（権限名を知らない）は null を
// 返して通常経路で試す。クリック時の失敗原因案内（🖥ボタン等）からも
// PermissionStatus を参照できるよう export する
export async function localNetworkPermission() {
  try {
    return await navigator.permissions?.query?.({ name: "local-network-access" }) ?? null;
  } catch (e) {
    return null;
  }
}

// ローカルアプリの /health を疎通し、KASUGAI 確認できればバックエンドとして
// 登録する。name==="kasugai_canvas" のみ受け入れる（8510 に無関係なサービス
// が居てもバックエンドと誤認しない。ok:true の寛容判定は同一オリジン限定）
async function probeLocalBackend(timeoutMs) {
  try {
    const res = await fetch(`${LOCAL_BACKEND_ORIGIN}/health`,
      { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json().catch(() => ({}));
    if (data?.name !== "kasugai_canvas") return false;
    alive = true;
    setBackendCapabilities(await fetchCapabilities(LOCAL_BACKEND_ORIGIN),
      true, LOCAL_BACKEND_ORIGIN);
    adoptServerMapsKey(capabilities);
    return true;
  } catch (e) { /* ローカルアプリ未起動 */ }
  return false;
}

// prompt 経路の再読込は同一タブで1回に制限する。権限が prompt のまま
// 疎通だけ通る環境(headless・PNA未強化)では、再読込後も同じ経路が発火して
// ロードループになるため。フラグ済みの2回目以降は通常疎通で capabilities
// を直接採用して終了する
const BACKEND_RELOAD_FLAG = "kasugai_backend_reloaded";

// 静的配信環境でのフォールバック検出
async function detectLocalBackend() {
  const perm = await localNetworkPermission();
  let reloaded = false;
  try { reloaded = !!sessionStorage.getItem(BACKEND_RELOAD_FLAG); } catch (e) {}
  if (perm?.state === "prompt" && !reloaded) {
    // 権限プロンプトはローカルへの実リクエストで発火し、応答はユーザーの
    // 判断を待って保留される。ページ読込を止めないよう検出とは別に長めの
    // 疎通を投げ、許可されてバックエンドが見つかった場合だけ再読込して
    // ローカル連携（ブリッジ・/projects/*）を有効化する
    void (async () => {
      if (!(await probeLocalBackend(60000))) return;
      try { sessionStorage.setItem(BACKEND_RELOAD_FLAG, "1"); } catch (e) {}
      window.location.reload();
    })();
    return;
  }
  if (perm?.state === "denied") return; // ユーザーが拒否済み（再プロンプトされない）
  await probeLocalBackend(1500);
}

// /health + /api/capabilities によるバックエンド検出。
// スケールトゥゼロ環境のコールドスタートに備え、応答自体が無い場合は
// 同一オリジンを最大3回までリトライする。404 等の HTTP 応答は得られ次第
// 確定し、静的配信とみなしてローカルアプリをフォールバック検出する。
// 2回目以降の呼び出しは初回の Promise を共有する
export function detectBackend() {
  if (detectPromise) return detectPromise;
  detectPromise = (async () => {
    // file:// 等では同一オリジンにバックエンドが存在し得ないため即フォールバック。
    // GitHub Pages(*.github.io) も常に静的配信なので同一オリジン probe は
    // 404 になるだけで省ける（custom domain の Pages は区別できないため対象外）
    if ((location.protocol !== "http:" && location.protocol !== "https:")
        || location.hostname.endsWith(".github.io")) {
      await detectLocalBackend();
      resolved = true;
      return capabilities;
    }
    for (let attempt = 0; ; attempt++) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        const response = await fetch("/health", { signal: controller.signal, cache: "no-store" });
        clearTimeout(timeout);
        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          alive = data?.name === "kasugai_canvas";
          // ローカルRustサーバー以外（Cloud Run版エージェント等）でも /health が
          // {ok:true} を返せば capabilities を取得する
          if (alive || data?.ok === true) {
            setBackendCapabilities(await fetchCapabilities(""), true, "");
            adoptServerMapsKey(capabilities);
          }
          resolved = true;
          return capabilities;
        }
        break; // 404 等: 同一オリジンにバックエンドなし → ローカルアプリを試す
      } catch {
        if (attempt >= 2) break;
        await new Promise(r => setTimeout(r, 2000));
      }
    }
    await detectLocalBackend();
    resolved = true;
    return capabilities;
  })();
  return detectPromise;
}
