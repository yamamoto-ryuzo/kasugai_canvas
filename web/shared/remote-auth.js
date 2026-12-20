// KASUGAI Canvas — 認証付きリモートデータ取得(?kasc= 等)
//
// Backlog DAV・社内WebDAV等の Basic/Bearer 認証を要求する https URL を
// ?kasc= に指定した場合、ブラウザは CORS により直接 fetch できない
// (認証要求側は通常 Access-Control-Allow-Origin を返さない)。
// そこで fetch プロキシ能力(fetchProxy)を持つバックエンド
// (ローカルアプリ 127.0.0.1:8510 等)の /api/fetch へ Authorization を
// 付けて中継する。
//
// 認証情報の供給経路:
//   1. ?kasc=https://user:pass@host/path/x.kasc の userinfo
//      (共有URLに資格情報を埋め込む場合。URL 記録からは取り除く)
//   2. 401/403 応答時に表示する資格情報ダイアログ(sessionStorage 保持)
//
// 登録後は window.fetch シムが同一オリジンへの以後の全 fetch
// (canvas_data/・project.json・タイル等の相対参照を含む)を自動で
// プロキシ+認証経由に切り替える。
//
// 注意: バックエンド未検出(静的CDN単独・ローカルアプリ未起動)では
// ブラウザの CORS 制約上どの方法でも取得できない。

import { initI18n, t } from "./i18n.js";
import { backendUrl, detectBackend, hasBackendFeature, isFetchProxyTarget } from "./backend.js";

// origin → Authorization ヘッダ値("Basic xxx" 等)。
// メモリ + sessionStorage(タブ内のみ持続。localStorage へは残さない)
const STORE_KEY = "kasugai.remoteAuth";
const memoryAuth = new Map();

function loadStoredAuth() {
  try {
    const data = JSON.parse(sessionStorage.getItem(STORE_KEY) || "{}");
    return data && typeof data === "object" ? data : {};
  } catch (_) {
    return {};
  }
}

function persistAuth() {
  try {
    const data = { ...loadStoredAuth() };
    for (const [k, v] of memoryAuth) data[k] = v;
    sessionStorage.setItem(STORE_KEY, JSON.stringify(data));
  } catch (_) { /* sessionStorage 不可でもメモリ保持は有効 */ }
}

// 登録済みオリジンの Authorization ヘッダ値を返す(未登録は null)
export function getRemoteAuth(origin) {
  if (!origin) return null;
  if (memoryAuth.has(origin)) return memoryAuth.get(origin);
  const v = loadStoredAuth()[origin];
  if (v) memoryAuth.set(origin, v);
  return v || null;
}

// オリジンに Authorization ヘッダ値を登録し、以後の fetch をプロキシ経由にする
export function registerRemoteAuth(origin, headerValue) {
  if (!origin || !headerValue) return;
  memoryAuth.set(origin, headerValue);
  persistAuth();
  installRemoteAuthShim();
}

export function clearRemoteAuth(origin) {
  memoryAuth.delete(origin);
  try {
    const data = loadStoredAuth();
    delete data[origin];
    sessionStorage.setItem(STORE_KEY, JSON.stringify(data));
  } catch (_) {}
}

// UTF-8 安全な base64(btoa は Latin-1 のみ受け付けるため)
function b64utf8(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

export function basicAuthHeader(user, pass) {
  return `Basic ${b64utf8(`${user}:${pass}`)}`;
}

// URL 内の userinfo(https://user:pass@host/…)を取り出す。
// 見つかった場合 {url(除去済), origin, auth}、無い場合 null。
// user/pass はパーセントデコード済みの実値から Basic ヘッダを再構成する
export function extractUrlCredentials(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ""), location.href);
    if (!u.username && !u.password) return null;
    const user = decodeURIComponent(u.username);
    const pass = decodeURIComponent(u.password);
    const auth = basicAuthHeader(user, pass);
    u.username = "";
    u.password = "";
    return { url: u.href, origin: u.origin, auth };
  } catch (_) {
    return null;
  }
}

// URL 文字列から userinfo を取り出して登録し、資格情報を除去した URL を返す。
// userinfo が無い場合は new URL 解決済みの URL をそのまま返す。
// ?kasc= パラメータを保持して相対参照の解決基準にする箇所(エンジン側の
// currentKascUrl 初期化等)で、資格情報を URL に残さないために使う
export function registerUrlCredentials(rawUrl) {
  const u = new URL(String(rawUrl || ""), location.href);
  const creds = extractUrlCredentials(u.href);
  if (creds) registerRemoteAuth(creds.origin, creds.auth);
  return creds ? creds.url : u.href;
}

// /api/fetch 経由で取得できる状態か(バックエンド能力 + プロキシ対象URL)
export function canProxyRemote(url) {
  try {
    return hasBackendFeature("fetchProxy") && isFetchProxyTarget(url);
  } catch (_) {
    return false;
  }
}

function remoteProxyUrl(url) {
  return `${backendUrl("/api/fetch")}?url=${encodeURIComponent(url)}`;
}

// 登録済みオリジン向けの fetch を /api/fetch+Authorization へ書き換えるシム。
// 登録が無いオリジン・プロキシ非対象は素通し。kasczip シム等の他ラッパと
// 同居する(どちらも自担当分だけ書き換えて残りは元 fetch へ委譲)
let shimInstalled = false;
export function installRemoteAuthShim() {
  if (shimInstalled || typeof window === "undefined" || !window.fetch) return;
  shimInstalled = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    try {
      const rawUrl = (typeof input === "string" || input instanceof URL)
        ? String(input)
        : input?.url;
      if (rawUrl) {
        const u = new URL(rawUrl, location.href);
        const auth = getRemoteAuth(u.origin);
        if (auth && canProxyRemote(u.href)) {
          const proxied = remoteProxyUrl(u.href);
          if (typeof input === "string" || input instanceof URL) {
            const headers = new Headers(init?.headers || undefined);
            headers.set("Authorization", auth);
            return origFetch(proxied, { ...(init || {}), headers });
          }
          // Request 入力: 元の method/body/headers を引き継いで URL 差替
          const req = new Request(proxied, input);
          const headers = new Headers(req.headers);
          headers.set("Authorization", auth);
          return origFetch(new Request(req, { headers }), init);
        }
      }
    } catch (_) { /* 解決失敗は素通し */ }
    return origFetch(input, init);
  };
}

// 資格情報ダイアログ。origin の認証に必要な user/pass を受け取り、
// {user, pass} またはキャンセル時 null を返す
export function promptRemoteCredentials(origin) {
  return new Promise((resolve) => {
    void initI18n().then(() => {
      const overlay = document.createElement("div");
      overlay.style.cssText = "position:fixed;inset:0;background:rgba(255,255,255,0.96);display:flex;align-items:center;justify-content:center;z-index:100000;font-family:sans-serif;";

      const box = document.createElement("div");
      box.style.cssText = "width:340px;padding:24px;border:1px solid #cbd9de;border-radius:8px;background:#fff;box-shadow:0 4px 20px rgba(0,0,0,0.1);";

      const title = document.createElement("h2");
      title.textContent = t("auth.remoteTitle");
      title.style.cssText = "margin:0 0 8px;font-size:1.15em;color:#1d2b35;";

      const desc = document.createElement("div");
      desc.textContent = t("auth.remoteDesc", { origin });
      desc.style.cssText = "margin-bottom:14px;font-size:0.85em;color:#4a5a65;word-break:break-all;";

      const userLabel = document.createElement("label");
      userLabel.textContent = t("auth.userId");
      userLabel.style.cssText = "display:block;margin-bottom:4px;font-size:0.9em;color:#4a5a65;";

      const userInput = document.createElement("input");
      userInput.type = "text";
      userInput.autocomplete = "username";
      userInput.style.cssText = "width:100%;padding:8px;margin-bottom:12px;border:1px solid #cbd9de;border-radius:4px;box-sizing:border-box;";

      const passLabel = document.createElement("label");
      passLabel.textContent = t("auth.password");
      passLabel.style.cssText = "display:block;margin-bottom:4px;font-size:0.9em;color:#4a5a65;";

      const passInput = document.createElement("input");
      passInput.type = "password";
      passInput.autocomplete = "off";
      passInput.setAttribute("data-1p-ignore", "");
      passInput.setAttribute("data-lpignore", "true");
      passInput.setAttribute("data-bwignore", "");
      passInput.style.cssText = "width:100%;padding:8px;margin-bottom:16px;border:1px solid #cbd9de;border-radius:4px;box-sizing:border-box;";

      const error = document.createElement("div");
      error.style.cssText = "color:#a82020;font-size:0.85em;margin-bottom:12px;min-height:1.2em;";

      const row = document.createElement("div");
      row.style.cssText = "display:flex;gap:8px;";

      const submit = document.createElement("button");
      submit.type = "submit";
      submit.textContent = t("auth.submit");
      submit.style.cssText = "flex:1;padding:10px;background:#1d6a96;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:0.95em;";

      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = t("auth.remoteCancel");
      cancel.style.cssText = "flex:1;padding:10px;background:#eef2f4;color:#1d2b35;border:1px solid #cbd9de;border-radius:4px;cursor:pointer;font-size:0.95em;";

      row.appendChild(submit);
      row.appendChild(cancel);

      const form = document.createElement("form");
      form.appendChild(title);
      form.appendChild(desc);
      form.appendChild(userLabel);
      form.appendChild(userInput);
      form.appendChild(passLabel);
      form.appendChild(passInput);
      form.appendChild(error);
      form.appendChild(row);
      box.appendChild(form);
      overlay.appendChild(box);
      document.body.appendChild(overlay);
      userInput.focus();

      const done = (value) => {
        overlay.remove();
        resolve(value);
      };
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const user = userInput.value.trim();
        const pass = passInput.value;
        if (!user || !pass) {
          error.textContent = t("auth.required");
          return;
        }
        done({ user, pass });
      });
      cancel.addEventListener("click", () => done(null));
    });
  });
}

// 認証付きリモート URL の取得フロー。
//   1. URL userinfo があれば認証情報として登録し URL から除去
//   2. 通常 fetch を試行(公開/CORS 対応ならここで成功)
//   3. 失敗・401/403 なら /api/fetch プロキシ経由を試行
//   4. プロキシが 401/403 なら資格情報ダイアログ → 登録 → 認証付きで再試行
//      (最大 attempts 回)。登録成功後は fetch シムが同一オリジンの
//      以後の要求(相対データ参照を含む)を自動でプロキシ+認証にする
// 戻り値は Response(!ok も含む。呼び出し側が status を見てエラー化する)
export async function fetchRemoteAuth(rawUrl, init = {}, { attempts = 3 } = {}) {
  // プロキシ利用可否はバックエンド検出(capabilities)の完了が前提。
  // 起動直後の呼び出しでも未確定を「プロキシ不可」と誤判定しないよう待機する
  try { await detectBackend(); } catch (_) {}
  let url = rawUrl;
  const urlCreds = extractUrlCredentials(url);
  if (urlCreds) {
    registerRemoteAuth(urlCreds.origin, urlCreds.auth);
    url = urlCreds.url;
  }
  let origin;
  try { origin = new URL(url, location.href).origin; } catch (_) { origin = ""; }

  const direct = async (auth) => {
    const headers = new Headers(init.headers || undefined);
    if (auth) headers.set("Authorization", auth);
    return fetch(url, { cache: "no-store", ...init, headers });
  };
  const viaProxy = async () => {
    const headers = new Headers(init.headers || undefined);
    const auth = getRemoteAuth(origin);
    if (auth) headers.set("Authorization", auth);
    return fetch(remoteProxyUrl(url), { cache: "no-store", ...init, headers });
  };

  // 登録済み認証があれば最初からプロキシ経由(直接 fetch は CORS で必ず失敗する)
  let res = null;
  let netErr = null;
  if (getRemoteAuth(origin) && canProxyRemote(url)) {
    res = await viaProxy().catch(() => null);
    if (res && res.ok) return res;
  } else {
    try {
      res = await direct();
      if (res.ok) return res;
    } catch (e) {
      netErr = e;
    }
  }

  const proxyable = canProxyRemote(url);
  if (proxyable) {
    let pres = await viaProxy().catch(() => null);
    if (pres && pres.ok) return pres;
    if (pres && (pres.status === 401 || pres.status === 403)) {
      // 認証要求: 資格情報ダイアログで登録 → 認証付きプロキシで再試行
      for (let i = 0; i < attempts; i++) {
        const creds = await promptRemoteCredentials(origin);
        if (!creds) break;
        registerRemoteAuth(origin, basicAuthHeader(creds.user, creds.pass));
        pres = await viaProxy().catch(() => null);
        if (pres && pres.ok) return pres;
        if (pres && pres.status !== 401 && pres.status !== 403) break;
      }
    }
    // プロキシの応答を優先して返す(404/500 等も含む)
    if (pres) return pres;
    if (res) return res;
    throw netErr || new Error("network error");
  }

  // プロキシ不可(CDN 単独等)。直接応答が 401/403 かつ CORS が読める場合は
  // Authorization 付き直接再試行が通ることがある(サーバーが
  // Access-Control-Allow-Headers に authorization を許可している場合のみ)
  if (res && (res.status === 401 || res.status === 403)) {
    for (let i = 0; i < attempts; i++) {
      const creds = await promptRemoteCredentials(origin);
      if (!creds) break;
      registerRemoteAuth(origin, basicAuthHeader(creds.user, creds.pass));
      try {
        const res2 = await direct(getRemoteAuth(origin));
        if (res2.ok) return res2;
        if (res2.status !== 401 && res2.status !== 403) return res2;
        res = res2;
      } catch (_) {
        break; // preflight 失敗等: 直接認証は成立しない
      }
    }
    return res;
  }

  if (res) return res;
  if (netErr && /^https?:/i.test(String(url))) {
    // CORS 遮断・接続失敗・認証要求のいずれでもブラウザからは区別できない。
    // 認証付き配信はプロキシ経由が必須なので、バックエンド未検出である旨を案内する
    throw new Error(
      `リモートデータを取得できません(CORS 遮断・接続失敗・認証要求の可能性): ${url}。` +
      "認証付き・CORS 非対応の配信は、起動中のローカルアプリ(127.0.0.1:8510)の " +
      "/api/fetch 経由でのみ読み込めます");
  }
  throw netErr || new Error("network error");
}

// 既存の登録(sessionStorage 復元)があれば初回からシムを有効化する
if (typeof window !== "undefined") installRemoteAuthShim();
