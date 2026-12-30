// KASUGAI Canvas AIブリッジハブ（旧 bridge-hub/server.mjs + 各プロバイダブリッジの Rust 統合版）。
//
// 127.0.0.1:8511 で待受け、AI プロバイダ（copilot / devin / antigravity）への
// /agent・/models を振り分ける。旧実装は Node 製ブリッジを子プロセス起動して
// プロキシしていたが、本実装はアプリ内モジュールとして直接実行する
// （外部 CLI は各プロバイダ実装が必要時に spawn する）。
//
// エージェント連携は双方向:
// - ブラウザ → エージェント（チャットから AI を使う）… 本ハブ（/agent・/models）
// - エージェント → ブラウザ（外から地図を操る）… アプリ本体（8510）の /api/command
//
// 地図 MCP ルーターは Canvas 本体（8510）と本ハブ（8511）で共有する。
// ルーティング:
//   GET  /health              → ハブ自身の状態
//   GET  /models?provider=<p> → プロバイダの /models
//   POST /agent               → body.provider でプロバイダを選択
//   POST /mcp[/<project>]     → 地図ツールの MCP 公開（devin/agy から呼ばれる）
pub mod antigravity;
pub mod common;
pub mod copilot;
pub mod devin;
pub mod setup;
pub mod vector;

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{response::Html, Json, Router};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex as StdMutex};
use tokio::sync::Mutex;
use tower_http::compression::CompressionLayer;
use tower_http::cors::CorsLayer;

use common::McpShared;

const PROVIDERS: &[(&str, &str)] = &[
    ("copilot", "KASUGAI_NO_COPILOT_BRIDGE"),
    ("devin", "KASUGAI_NO_DEVIN_BRIDGE"),
    ("antigravity", "KASUGAI_NO_ANTIGRAVITY_BRIDGE"),
];

pub struct BridgeState {
    copilot: copilot::CopilotBridge,
    devin: Arc<devin::DevinBridge>,
    // 汎用 ACP プロバイダ（KASUGAI_ACP_COMMAND 設定時のみ登録。
    // devin.rs の ACP クライアントを共有し provider:"acp" で振り分ける）
    acp: Option<Arc<devin::DevinBridge>>,
    antigravity: antigravity::AntiBridge,
    pub mcp: Arc<McpShared>,
    pub setup: setup::SetupJobs,
    // 起動・切替は直列化して競合を防ぐ（/agent 処理中に別プロバイダの
    // /models が来ても進行中の会話を乱さない）
    serialize: Mutex<()>,
    // 最後に使われたプロバイダ（/health の active 表示用）
    active: StdMutex<Option<String>>,
    // --shutdown からの /shutdown POST で graceful shutdown を起こす通知
    shutdown_notify: Arc<tokio::sync::Notify>,
}

impl BridgeState {
    pub fn new(hub_port: u16) -> Self {
        Self {
            copilot: copilot::CopilotBridge::new(),
            devin: Arc::new(devin::DevinBridge::new(hub_port)),
            acp: acp_command().map(|a| Arc::new(devin::DevinBridge::for_command(a, hub_port))),
            antigravity: antigravity::AntiBridge::new(hub_port),
            mcp: Arc::new(McpShared::default()),
            setup: setup::SetupJobs::default(),
            serialize: Mutex::new(()),
            active: StdMutex::new(None),
            shutdown_notify: Arc::new(tokio::sync::Notify::new()),
        }
    }

    fn enabled(&self, name: &str) -> bool {
        PROVIDERS
            .iter()
            .find(|(n, _)| *n == name)
            .is_some_and(|(_, env)| std::env::var_os(env).is_none())
    }

    fn provider_running(&self, name: &str) -> bool {
        match name {
            "copilot" => self.copilot.running(),
            "devin" => self.devin.running(),
            "antigravity" => self.antigravity.running(),
            "acp" => self.acp.as_ref().is_some_and(|b| b.running()),
            _ => false,
        }
    }

    // 終了時にエージェントの子プロセスを掃除する
    pub async fn shutdown(&self) {
        self.copilot.shutdown().await;
        self.devin.shutdown().await;
        if let Some(b) = &self.acp {
            b.shutdown().await;
        }
        // antigravity はターン毎の子プロセスのみ（kill_on_drop で随時終了）
    }
}

// 汎用 ACP プロバイダの起動コマンド。`KASUGAI_ACP_COMMAND="bin arg..."` で
// 任意の ACP 対応エージェント CLI を登録（KASUGAI_NO_ACP_BRIDGE で無効化）
fn acp_command() -> Option<Vec<String>> {
    if std::env::var_os("KASUGAI_NO_ACP_BRIDGE").is_some() {
        return None;
    }
    let argv: Vec<String> = std::env::var("KASUGAI_ACP_COMMAND")
        .ok()?
        .split_whitespace()
        .map(|s| s.to_string())
        .collect();
    if argv.is_empty() {
        None
    } else {
        Some(argv)
    }
}

fn provider_disabled(name: &str) -> Option<String> {
    PROVIDERS
        .iter()
        .find(|(n, _)| *n == name)
        .and_then(|(_, env)| std::env::var_os(env).map(|_| env.to_string()))
}

async fn health(State(state): State<Arc<BridgeState>>) -> impl IntoResponse {
    let active = state.active.lock().ok().and_then(|a| a.clone());
    let mut providers = serde_json::Map::new();
    for (name, _) in PROVIDERS {
        providers.insert(
            name.to_string(),
            json!({
                "available": state.enabled(name),
                "running": state.provider_running(name),
            }),
        );
    }
    // 汎用 ACP はコマンド設定時のみ列挙（未設定の無効な選択肢を出さない）
    if state.acp.is_some() {
        providers.insert(
            "acp".to_string(),
            json!({ "available": true, "running": state.provider_running("acp") }),
        );
    }
    Json(json!({
        "ok": true,
        "bridge": "hub",
        "hub": true,
        // フロントが旧ハブ（fallback フラグ非対応・version フィールド無し）を
        // 識別できるよう同梱バージョンを返す
        "version": env!("CARGO_PKG_VERSION"),
        "active": active,
        "providers": providers,
        "vector": { "duckdb": vector::duckdb_cli().is_some() },
        "model": Value::Null,
        "sessions": state.copilot.session_count(),
    }))
}

// ハブ自身を停止する管理経路。ブラウザからのクロスサイト POST を踏み台に
// されないよう Origin 付き要求は拒否し、ローカルツール/インストーラーからの
// 素の POST だけを受け付ける。応答を返してから通知し、POST 自体を正常終了できるようにする
async fn shutdown_requested(
    State(state): State<Arc<BridgeState>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if headers.contains_key(axum::http::header::ORIGIN) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "browser-originated shutdown is not allowed" })),
        );
    }
    let notify = state.shutdown_notify.clone();
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(120)).await;
        notify.notify_waiters();
    });
    (StatusCode::OK, Json(json!({ "ok": true })))
}

// ブラウザで開けるハブ状態確認ページ（GET /）。表示側 JS が /health・/setup を
// 取って描画するためサーバー側テンプレは不要。/agent は POST 専用でブラウザ
// からは確認できないため、動作確認用の着地点としてこのページを提供する
async fn status_page() -> Html<&'static str> {
    Html(include_str!("hub_status.html"))
}

async fn models(
    State(state): State<Arc<BridgeState>>,
    Query(q): Query<std::collections::HashMap<String, String>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let provider = q.get("provider").cloned().unwrap_or_else(|| {
        state
            .active
            .lock()
            .ok()
            .and_then(|a| a.clone())
            .unwrap_or_default()
    });
    if provider.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(
                json!({ "error": "provider を指定してください（copilot / devin / antigravity / acp）", "models": [] }),
            ),
        );
    }
    if let Some(env) = provider_disabled(&provider) {
        return (
            StatusCode::BAD_GATEWAY,
            Json(
                json!({ "error": format!("プロバイダ \"{provider}\" は {env} で無効化されています"), "models": [] }),
            ),
        );
    }
    let _guard = state.serialize.lock().await;
    let out = match provider.as_str() {
        "copilot" => state.copilot.models().await,
        "devin" => state.devin.clone().models(&headers, &state.mcp).await,
        "antigravity" => state.antigravity.models().await,
        "acp" => match &state.acp {
            Some(b) => b.clone().models(&headers, &state.mcp).await,
            None => {
                json!({ "error": "acp プロバイダは未設定です（KASUGAI_ACP_COMMAND で起動コマンドを指定）", "models": [] })
            }
        },
        _ => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(
                    json!({ "error": format!("プロバイダ \"{provider}\" は利用できません"), "models": [] }),
                ),
            )
        }
    };
    (StatusCode::OK, Json(out))
}

async fn agent(
    State(state): State<Arc<BridgeState>>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    if body.len() > 2 * 1024 * 1024 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "body too large" })),
        );
    }
    let body: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("invalid json: {e}") })),
            )
        }
    };
    let provider = body
        .get("provider")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or_else(|| state.active.lock().ok().and_then(|a| a.clone()))
        .unwrap_or_default();
    if provider.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(
                json!({ "error": "provider を指定してください（copilot / devin / antigravity / acp）" }),
            ),
        );
    }
    if let Some(env) = provider_disabled(&provider) {
        return (
            StatusCode::BAD_GATEWAY,
            Json(
                json!({ "error": format!("プロバイダ \"{provider}\" は {env} で無効化されています") }),
            ),
        );
    }
    // プロバイダごとの Bearer トークン（未設定なら無認証=ローカル専用想定）
    let auth_ok = match provider.as_str() {
        "copilot" => state.copilot.check_auth(&headers),
        "devin" => state.devin.check_auth(&headers),
        "antigravity" => state.antigravity.check_auth(&headers),
        "acp" => state.acp.as_ref().is_some_and(|b| b.check_auth(&headers)),
        _ => false,
    };
    if !auth_ok {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "unauthorized" })),
        );
    }
    let _guard = state.serialize.lock().await;
    let result = match provider.as_str() {
        "copilot" => state.copilot.agent(&body).await,
        "devin" => state.devin.agent(&body, &headers, &state.mcp).await,
        "antigravity" => state.antigravity.agent(&body, &state.mcp).await,
        "acp" => match &state.acp {
            Some(b) => b.agent(&body, &headers, &state.mcp).await,
            None => Err(
                "acp プロバイダは未設定です（KASUGAI_ACP_COMMAND で起動コマンドを指定）"
                    .to_string(),
            ),
        },
        _ => Err(format!("プロバイダ \"{provider}\" は利用できません")),
    };
    match result {
        Ok(v) => {
            if let Ok(mut a) = state.active.lock() {
                *a = Some(provider);
            }
            (StatusCode::OK, Json(v))
        }
        Err(e) => {
            eprintln!("[bridge] agent error ({provider}): {e}");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": e })),
            )
        }
    }
}

// ---- /setup: ブリッジ用CLIの導入状況確認・自動インストール ----
// Origin ガード(ブラウザ発の踏み台防止) + 任意トークン。
// install はホワイトリスト化した公式手順のみ実行する

fn setup_forbidden(headers: &HeaderMap) -> Option<(StatusCode, Json<Value>)> {
    if !setup::origin_allowed(headers) {
        return Some((
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "この Origin からのセットアップ要求は許可されていません" })),
        ));
    }
    if !common::authorized(&setup::token(), headers) {
        return Some((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "unauthorized" })),
        ));
    }
    None
}

async fn setup_status(headers: HeaderMap) -> impl IntoResponse {
    if let Some(res) = setup_forbidden(&headers) {
        return res;
    }
    (StatusCode::OK, Json(setup::status_all()))
}

async fn setup_run(
    State(state): State<Arc<BridgeState>>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    if let Some(res) = setup_forbidden(&headers) {
        return res;
    }
    if body.len() > 64 * 1024 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "body too large" })),
        );
    }
    let body: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("invalid json: {e}") })),
            )
        }
    };
    let provider = body
        .get("provider")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    let action = body
        .get("action")
        .and_then(|v| v.as_str())
        .unwrap_or("status");
    match action {
        "status" => (StatusCode::OK, Json(setup::status_all())),
        "login" => {
            // 対話ログイン（copilot のブラウザ OAuth・devin のブラウザ PKCE）は
            // ハブから代理実行できないため、CLI を別コンソールで起動してユーザー自身に
            // 完了してもらう。完了後はクライアント側で接続を再確認する
            if !setup::SETUP_PROVIDERS.contains(&provider) {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": format!("unknown provider: {provider}") })),
                );
            }
            if provider != "copilot" && provider != "devin" {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": format!("{provider} は対話ログインの対象外です") })),
                );
            }
            match setup::spawn_login(provider) {
                Ok(spawned) => (
                    StatusCode::OK,
                    Json(json!({ "ok": true, "already": !spawned })),
                ),
                Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
            }
        }
        "install" => {
            if body.get("confirm").and_then(|v| v.as_bool()) != Some(true) {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": "install には confirm:true が必要です" })),
                );
            }
            if !setup::SETUP_PROVIDERS.contains(&provider) {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": format!("unknown provider: {provider}") })),
                );
            }
            if provider == "antigravity" {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({
                        "error": "antigravity は自動インストール非対応です",
                        "guide": "Antigravity(IDE) を導入し、agy で Google ログインしてください",
                    })),
                );
            }
            match state.setup.start(provider) {
                Ok(id) => (
                    StatusCode::ACCEPTED,
                    Json(json!({ "job": id, "status": "running" })),
                ),
                Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
            }
        }
        _ => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": format!("unknown action: {action}") })),
        ),
    }
}

async fn setup_job(
    State(state): State<Arc<BridgeState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Some(res) = setup_forbidden(&headers) {
        return res;
    }
    match state.setup.describe(&id) {
        Some(v) => (StatusCode::OK, Json(v)),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "job not found" })),
        ),
    }
}

// MCP エンドポイント（devin / agy の MCP クライアントから呼ばれる）。
// /mcp は現在処理中のプロジェクト、/mcp/<project> は明示指定として扱う
async fn mcp(
    shared: &McpShared,
    project: Option<String>,
    headers: &HeaderMap,
    body: axum::body::Bytes,
) -> axum::response::Response {
    if headers.contains_key(axum::http::header::ORIGIN) && !trusted_canvas_origin(headers) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "untrusted browser origin" })),
        )
            .into_response();
    }
    shared.hits.fetch_add(1, Ordering::SeqCst);
    let browser_endpoint = project.is_some();
    let project = project.unwrap_or_else(|| {
        shared
            .current_project
            .lock()
            .map(|p| p.clone())
            .unwrap_or_else(|_| "default".to_string())
    });
    let json_response = |status: StatusCode, session_id: Option<String>, v: Value| {
        let mut res = (status, Json(v)).into_response();
        if let Some(id) = session_id {
            if let Ok(hv) = axum::http::HeaderValue::from_str(&id) {
                res.headers_mut()
                    .insert(axum::http::HeaderName::from_static("mcp-session-id"), hv);
            }
        }
        res
    };
    let msg: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(_) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                None,
                json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "parse error" } }),
            )
        }
    };
    if let Some(method) = msg.get("method").and_then(|v| v.as_str()) {
        if method != "ping" {
            let name = msg
                .pointer("/params/name")
                .and_then(|v| v.as_str())
                .map(|n| format!(" {n}"))
                .unwrap_or_default();
            eprintln!("[mcp] {project}: {method}{name}");
        }
    }
    let reply = if browser_endpoint {
        common::handle_browser_mcp_rpc(shared, &project, &msg).await
    } else {
        common::handle_mcp_rpc(shared, &project, &msg).await
    };
    json_response(
        reply.status,
        reply.session_id,
        reply.body.unwrap_or(Value::Null),
    )
}

async fn mcp_root(
    State(shared): State<Arc<McpShared>>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    mcp(&shared, None, &headers, body).await
}

async fn mcp_project(
    State(shared): State<Arc<McpShared>>,
    Path(project): Path<String>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    mcp(&shared, Some(project), &headers, body).await
}

fn trusted_canvas_origin(headers: &HeaderMap) -> bool {
    let origin = headers
        .get(axum::http::header::ORIGIN)
        .and_then(|origin| origin.to_str().ok())
        .map(str::to_owned)
        .or_else(|| {
            // Same-origin GET fetches commonly omit Origin. Browsers send Referer
            // instead; derive only its scheme+authority and apply the same allowlist.
            let referer = headers
                .get(axum::http::header::REFERER)
                .and_then(|value| value.to_str().ok())?;
            let authority_start = referer.find("://")? + 3;
            let authority_end = referer[authority_start..]
                .find(|ch| matches!(ch, '/' | '?' | '#'))
                .map(|offset| authority_start + offset)
                .unwrap_or(referer.len());
            Some(referer[..authority_end].to_string())
        });
    origin.as_deref().is_some_and(|origin| {
        matches!(
            origin,
            "https://yamamoto-ryuzo.github.io"
                | "http://127.0.0.1:8510"
                | "http://localhost:8510"
                | "http://127.0.0.1:8520"
                | "http://localhost:8520"
        )
    })
}

#[cfg(test)]
mod canvas_origin_tests {
    use super::trusted_canvas_origin;
    use axum::http::{HeaderMap, HeaderValue};

    #[test]
    fn accepts_canvas_same_origin_referer_when_get_omits_origin() {
        let mut headers = HeaderMap::new();
        headers.insert(
            axum::http::header::REFERER,
            HeaderValue::from_static("http://127.0.0.1:8520/cesium/?project=default"),
        );
        assert!(trusted_canvas_origin(&headers));
    }

    #[test]
    fn rejects_untrusted_origin_even_with_trusted_referer() {
        let mut headers = HeaderMap::new();
        headers.insert(
            axum::http::header::ORIGIN,
            HeaderValue::from_static("https://attacker.example"),
        );
        headers.insert(
            axum::http::header::REFERER,
            HeaderValue::from_static("http://127.0.0.1:8520/"),
        );
        assert!(!trusted_canvas_origin(&headers));
    }

    #[test]
    fn rejects_requests_without_origin_or_referer() {
        assert!(!trusted_canvas_origin(&HeaderMap::new()));
    }
}

async fn mcp_browser_register(
    State(shared): State<Arc<McpShared>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    if !trusted_canvas_origin(&headers) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "untrusted browser origin" })),
        );
    }
    let project = body.get("project").and_then(Value::as_str).unwrap_or("");
    let session_id = body.get("sessionId").and_then(Value::as_str);
    let tools = body.get("tools").cloned().unwrap_or(Value::Null);
    match common::register_mcp_browser(&shared, project, session_id, &tools) {
        Ok(session_id) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "sessionId": session_id })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

async fn mcp_browser_unregister(
    State(shared): State<Arc<McpShared>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    if !trusted_canvas_origin(&headers) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "untrusted browser origin" })),
        );
    }
    let project = body.get("project").and_then(Value::as_str).unwrap_or("");
    let session_id = body.get("sessionId").and_then(Value::as_str).unwrap_or("");
    let removed = common::unregister_mcp_browser(&shared, project, session_id);
    (
        if removed {
            StatusCode::OK
        } else {
            StatusCode::NOT_FOUND
        },
        Json(json!({ "ok": removed })),
    )
}

async fn mcp_browser_actions(
    State(shared): State<Arc<McpShared>>,
    headers: HeaderMap,
    Query(query): Query<std::collections::HashMap<String, String>>,
) -> impl IntoResponse {
    if !trusted_canvas_origin(&headers) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "untrusted browser origin" })),
        );
    }
    let project = query.get("project").map(String::as_str).unwrap_or("");
    let session_id = query.get("sessionId").map(String::as_str).unwrap_or("");
    let wait = query
        .get("wait")
        .and_then(|value| value.parse::<u64>().ok())
        .unwrap_or(25)
        .clamp(1, 30);
    match common::poll_mcp_browser_actions(
        &shared,
        project,
        session_id,
        std::time::Duration::from_secs(wait),
    )
    .await
    {
        Ok(actions) => (StatusCode::OK, Json(json!({ "actions": actions }))),
        Err(error) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": error, "actions": [] })),
        ),
    }
}

async fn mcp_browser_result(
    State(shared): State<Arc<McpShared>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    if !trusted_canvas_origin(&headers) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "untrusted browser origin" })),
        );
    }
    let project = body.get("project").and_then(Value::as_str).unwrap_or("");
    let session_id = body.get("sessionId").and_then(Value::as_str).unwrap_or("");
    let action_id = body.get("id").and_then(Value::as_str).unwrap_or("");
    let result = json!({
        "ok": body.get("ok").and_then(Value::as_bool).unwrap_or(false),
        "result": body.get("result").cloned().unwrap_or(Value::Null),
    });
    match common::submit_mcp_browser_result(&shared, project, session_id, action_id, result) {
        Ok(()) => (StatusCode::OK, Json(json!({ "ok": true }))),
        Err(error) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

// Canvas と bridge-hub の両方に載せられる地図 MCP ルーター。
// MCP 状態だけを受け取るため Canvas 本体へ provider bridge を持ち込まずに再利用できる。
pub fn mcp_router(shared: Arc<McpShared>) -> Router {
    let cors = CorsLayer::very_permissive().allow_private_network(true);
    Router::new()
        .route("/mcp", post(mcp_root).delete(mcp_root_delete))
        .route(
            "/mcp/{project}",
            post(mcp_project).delete(mcp_project_delete),
        )
        .route(
            "/mcp/browser/register",
            post(mcp_browser_register).delete(mcp_browser_unregister),
        )
        .route("/mcp/browser/actions", get(mcp_browser_actions))
        .route("/mcp/browser/results", post(mcp_browser_result))
        .layer(cors)
        .with_state(shared)
}

// hub 用の axum ルーターを構築する
fn router(state: Arc<BridgeState>) -> Router {
    // HTTPS の公開デプロイ（Cloud Run/Pages等）から localhost ブリッジを呼ぶ
    // public→private の Private Network Access プリフライトに応答する
    let cors = CorsLayer::very_permissive().allow_private_network(true);
    // /vector: GeoJSON 本文は大きくなり得るためこのサブルーターだけ gzip 圧縮
    // を掛ける（SSE/agent 等の他経路には影響させない）
    let vector_routes = Router::<Arc<BridgeState>>::new()
        .route("/vector/status", get(vector::status))
        .route(
            "/vector/sources",
            get(vector::list_sources).post(vector::register_source),
        )
        .route(
            "/vector/sources/{name}",
            axum::routing::delete(vector::remove_source),
        )
        .route("/vector/geojson/{name}", get(vector::geojson))
        .route("/vector/probe.geojson", get(vector::probe_geojson))
        .route("/vector/query", post(vector::query))
        .layer(CompressionLayer::new());
    let provider_routes = Router::new()
        .route("/", get(status_page))
        .route("/health", get(health))
        .route("/shutdown", post(shutdown_requested))
        .route("/models", get(models))
        .route("/agent", post(agent))
        .route("/setup", get(setup_status).post(setup_run))
        .route("/setup/job/{id}", get(setup_job))
        .merge(vector_routes)
        .layer(cors)
        .with_state(state.clone());
    provider_routes.merge(mcp_router(state.mcp.clone()))
}

async fn mcp_root_delete() -> StatusCode {
    StatusCode::OK
}
async fn mcp_project_delete(Path(_p): Path<String>) -> StatusCode {
    StatusCode::OK
}

// ハブを起動する。ポート確保は呼び出し側（占有チェック済みの listener を受け取る）。
// agy の MCP 登録・権限ルールは起動時に一度だけ行う
pub async fn serve(state: Arc<BridgeState>, listener: tokio::net::TcpListener) {
    let warmup_state = state.clone();
    tokio::spawn(async move {
        warmup_state.antigravity.warmup().await;
    });
    let shutdown_state = state.clone();
    let app = router(state);
    let server = axum::serve(listener, app).with_graceful_shutdown(async move {
        shutdown_state.shutdown_notify.notified().await;
    });
    if let Err(e) = server.await {
        eprintln!("bridge-hub: サーバーが終了しました: {e}");
    }
}

#[cfg(test)]
mod mcp_browser_route_tests {
    use super::*;
    use axum::body::{to_bytes, Body};
    use axum::http::Request;
    use serde_json::json;
    use tower::ServiceExt;

    async fn request_json(
        app: Router,
        method: &str,
        uri: &str,
        origin: Option<&str>,
        body: Value,
    ) -> (StatusCode, Value) {
        let mut builder = Request::builder()
            .method(method)
            .uri(uri)
            .header("content-type", "application/json");
        if let Some(origin) = origin {
            builder = builder.header("origin", origin);
        }
        let response = app
            .oneshot(builder.body(Body::from(body.to_string())).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
        let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, body)
    }

    #[tokio::test]
    async fn embedded_canvas_mcp_router_registers_tools_and_returns_browser_results() {
        let app = mcp_router(Arc::new(McpShared::default()));
        let (status, registration) = request_json(
            app.clone(),
            "POST",
            "/mcp/browser/register",
            Some("http://127.0.0.1:8510"),
            json!({
                "project": "project-a",
                "tools": [{
                    "name": "getCamera",
                    "description": "Read the current camera",
                    "parameters": { "type": "OBJECT" }
                }]
            }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let session_id = registration["sessionId"].as_str().unwrap().to_string();

        let (status, listed) = request_json(
            app.clone(),
            "POST",
            "/mcp/project-a",
            None,
            json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        // tools/list は canvas_<snake_case> 規約の正規名を返す
        assert_eq!(
            listed.pointer("/result/tools/0/name"),
            Some(&json!("canvas_get_camera"))
        );

        let call_app = app.clone();
        let call = tokio::spawn(async move {
            request_json(
                call_app,
                "POST",
                "/mcp/project-a",
                None,
                json!({
                    "jsonrpc": "2.0",
                    "id": 2,
                    "method": "tools/call",
                    "params": { "name": "getCamera", "arguments": {} }
                }),
            )
            .await
        });
        let (status, actions) = request_json(
            app.clone(),
            "GET",
            &format!("/mcp/browser/actions?project=project-a&sessionId={session_id}&wait=1"),
            Some("https://yamamoto-ryuzo.github.io"),
            json!({}),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let action = &actions["actions"][0];
        assert_eq!(action["name"], "getCamera");

        let (status, _) = request_json(
            app.clone(),
            "POST",
            "/mcp/browser/results",
            Some("https://yamamoto-ryuzo.github.io"),
            json!({
                "project": "project-a",
                "sessionId": session_id,
                "id": action["id"],
                "ok": true,
                "result": { "camera": { "longitude": 139.7 } }
            }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);

        let (status, result) = call.await.unwrap();
        assert_eq!(status, StatusCode::OK);
        let text = result
            .pointer("/result/content/0/text")
            .and_then(Value::as_str)
            .unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(text).unwrap(),
            json!({ "camera": { "longitude": 139.7 } })
        );
    }

    #[tokio::test]
    async fn browser_mcp_registration_rejects_untrusted_origins() {
        let app = router(Arc::new(BridgeState::new(8511)));
        let (status, _) = request_json(
            app,
            "POST",
            "/mcp/browser/register",
            Some("https://attacker.example"),
            json!({
                "project": "project-a",
                "tools": [{ "name": "shutdownApp", "parameters": { "type": "OBJECT" } }]
            }),
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn browser_mcp_endpoint_rejects_untrusted_origins() {
        let app = router(Arc::new(BridgeState::new(8511)));
        let (status, _) = request_json(
            app,
            "POST",
            "/mcp/project-a",
            Some("https://attacker.example"),
            json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }),
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn browser_mcp_bridge_round_trips_over_local_http() {
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let app = router(Arc::new(BridgeState::new(address.port())));
        let server = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        let client = reqwest::Client::new();
        let base = format!("http://{address}");
        let browser_origin = "http://127.0.0.1:8510";

        let registration = client
            .post(format!("{base}/mcp/browser/register"))
            .header("origin", browser_origin)
            .json(&json!({
                "project": "runtime-project",
                "tools": [{
                    "name": "listLayers",
                    "parameters": { "type": "OBJECT" }
                }]
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(registration.status(), StatusCode::OK);
        let session_id = registration.json::<Value>().await.unwrap()["sessionId"]
            .as_str()
            .unwrap()
            .to_string();

        let call_client = client.clone();
        let call_url = format!("{base}/mcp/runtime-project");
        let call = tokio::spawn(async move {
            call_client
                .post(call_url)
                .json(&json!({
                    "jsonrpc": "2.0",
                    "id": 11,
                    "method": "tools/call",
                    "params": { "name": "listLayers", "arguments": {} }
                }))
                .send()
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap()
        });

        let actions = client
            .get(format!("{base}/mcp/browser/actions"))
            .header("origin", browser_origin)
            .query(&[
                ("project", "runtime-project"),
                ("sessionId", session_id.as_str()),
                ("wait", "2"),
            ])
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        let action = &actions["actions"][0];
        assert_eq!(action["name"], "listLayers");

        let result = client
            .post(format!("{base}/mcp/browser/results"))
            .header("origin", browser_origin)
            .json(&json!({
                "project": "runtime-project",
                "sessionId": session_id,
                "id": action["id"],
                "ok": true,
                "result": { "layers": [{ "name": "roads" }] }
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(result.status(), StatusCode::OK);

        let response = call.await.unwrap();
        let text = response
            .pointer("/result/content/0/text")
            .and_then(Value::as_str)
            .unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(text).unwrap(),
            json!({ "layers": [{ "name": "roads" }] })
        );
        server.abort();
    }

    #[tokio::test]
    async fn direct_browser_endpoint_hides_legacy_tools_after_sharing_is_disabled() {
        let state = Arc::new(BridgeState::new(8511));
        common::prepare_mcp_state(
            &state.mcp,
            "project-a",
            common::normalize_tool_decls(&json!([{
                "name": "getCamera",
                "parameters": { "type": "OBJECT" }
            }])),
            &json!({}),
        );
        if let Ok(mut current) = state.mcp.current_project.lock() {
            *current = "project-a".to_string();
        }
        let app = router(state);
        let browser_origin = "https://yamamoto-ryuzo.github.io";

        let (status, listed) = request_json(
            app.clone(),
            "POST",
            "/mcp/project-a",
            None,
            json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(listed.pointer("/result/tools"), Some(&json!([])));

        let (status, registration) = request_json(
            app.clone(),
            "POST",
            "/mcp/browser/register",
            Some(browser_origin),
            json!({
                "project": "project-a",
                "tools": [{
                    "name": "getCamera",
                    "parameters": { "type": "OBJECT" }
                }]
            }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let session_id = registration["sessionId"].as_str().unwrap();

        let (status, listed) = request_json(
            app.clone(),
            "POST",
            "/mcp/project-a",
            None,
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            listed.pointer("/result/tools/0/name"),
            Some(&json!("canvas_get_camera"))
        );

        let (status, removed) = request_json(
            app.clone(),
            "DELETE",
            "/mcp/browser/register",
            Some(browser_origin),
            json!({ "project": "project-a", "sessionId": session_id }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(removed["ok"], true);

        let (status, listed) = request_json(
            app.clone(),
            "POST",
            "/mcp/project-a",
            None,
            json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list" }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(listed.pointer("/result/tools"), Some(&json!([])));

        let (status, denied) = request_json(
            app.clone(),
            "POST",
            "/mcp/project-a",
            None,
            json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": { "name": "getCamera", "arguments": {} }
            }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(denied.pointer("/result/isError"), Some(&json!(true)));

        let (status, internal) = request_json(
            app,
            "POST",
            "/mcp",
            None,
            json!({ "jsonrpc": "2.0", "id": 5, "method": "tools/list" }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            internal.pointer("/result/tools/0/name"),
            Some(&json!("canvas_get_camera"))
        );
    }
}
