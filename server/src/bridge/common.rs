// AIブリッジ共通部品。旧 bridge-hub/copilot-bridge/devin-bridge/antigravity-bridge
// の server.mjs から移植した共有ロジック。
//
// アプリの「外部エージェント」プロトコル:
//   POST /agent  {message, project, camera, layers, basemaps, history, tools, model, toolResults, provider}
//   →            {reply, actions:[{name, args}]}
// 地図操作ツールの実実行はブラウザ側。ここでは呼び出しを actions として
// 収集して返し、参照系ツール(listLayers/getCamera/listBasemaps)のみ実値を返す。
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};
use tokio::sync::{oneshot, Notify};

// 各ブリッジのシステムプロンプト（旧 server.mjs と同一文面）
pub const SYSTEM_PROMPT: &str = "あなたは3D地図アプリ「KASUGAI Canvas」の操作アシスタントです。\n\
ユーザーの指示に応じて、登録された地図操作ツールで地図を操作してください。\n\
\n\
重要な前提:\n\
- このブリッジではツール呼び出しは「キュー」に積まれ、あなたの応答後にブラウザアプリ側で実行されます。実行結果は次のターンに [ツール実行結果] としてあなたへ返されるので、一覧・検索・確認系ツールも呼び出せば結果を見てから回答・追加操作ができます。結果に依存しない操作系の呼び出しはまとめて出せます。\n\
- listLayers / getCamera / listBasemaps は現在の実値を即時返します（それ以外のツール結果は呼び出し時点ではプレースホルダで、実値は次ターンの [ツール実行結果] で届きます）。レイヤ名が曖昧な場合は listLayers、ベースマップ名が曖昧な場合は listBasemaps で確認し、最も近いものを使ってください。ベースマップには「ベースマップなし」(id: none)と「ベースマップ透明」(id: transparent)という特殊な選択肢があります。\n\
- switchProject・applyInspector・shutdownApp・installUpdate・exportInspector・publishPlugin など影響の大きい操作は、ユーザーが明示的に指示した場合のみ実行してください（ブラウザ側に確認ダイアログも出ます）。\n\
- データの作成・追加を求められたら、確認を求めず GeoJSON を生成して addDataLayer で表示してください。架空・サンプルデータの場合は各 feature の properties に dataSource・generatedAt(ISO8601)・aiGenerated:true を入れてください。\n\
- 資料作成を求められたら Markdown でまとめて showReport で表示してください。\n\
- ファイル操作・シェル・検索などのビルトインツールは使わないでください。地図操作は登録ツール（kasugai の MCP ツール）のみで行います。\n\
- 回答は日本語で簡潔に。";

// アプリが送るツール宣言（Gemini functionDeclarations 形式を正規化したもの）
#[derive(Clone)]
pub struct ToolDecl {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}

// Gemini形式スキーマ（type が大文字）を JSON Schema（小文字）へ変換する
fn to_json_schema(node: &Value) -> Value {
    match node {
        Value::Array(items) => Value::Array(items.iter().map(to_json_schema).collect()),
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (key, value) in map {
                if key == "type" && value.is_string() {
                    out.insert(
                        key.clone(),
                        Value::String(value.as_str().unwrap_or_default().to_lowercase()),
                    );
                } else {
                    out.insert(key.clone(), to_json_schema(value));
                }
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

// アプリが送る tools（functionDeclarations 形式）を正規化する。
// OpenAI tools 形式 [{type:"function",function:{...}}] や、Gemini の
// tools フィールドをそのまま送った [{functionDeclarations:[...]}] の
// ラッパー形式も受け付ける（ReEarth geo_suite の AI チャット等）
pub fn normalize_tool_decls(tools: &Value) -> Vec<ToolDecl> {
    let Some(arr) = tools.as_array() else {
        return Vec::new();
    };
    arr.iter()
        .flat_map(
            |t| match t.get("functionDeclarations").and_then(|v| v.as_array()) {
                Some(inner) => inner.iter().collect::<Vec<_>>(),
                None => vec![t],
            },
        )
        .map(|t| {
            if t.get("function").is_some_and(|f| f.is_object()) {
                t.get("function").cloned().unwrap_or(Value::Null)
            } else {
                t.clone()
            }
        })
        .filter_map(|d| {
            let name = d.get("name")?.as_str()?.to_string();
            if name.is_empty() {
                return None;
            }
            Some(ToolDecl {
                name,
                description: d
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string(),
                parameters: to_json_schema(
                    &d.get("parameters")
                        .cloned()
                        .unwrap_or_else(|| json!({"type": "object", "properties": {}})),
                ),
            })
        })
        .collect()
}

// リクエストの state（camera/layers/basemaps）から実値を返せる参照系ツール。
// これらがプレースホルダだと、エージェントがレイヤ名を確認してから操作する流れが破綻する
pub fn local_state_tool(name: &str, state: &Value) -> Option<Value> {
    match name {
        "listLayers" => {
            Some(json!({ "layers": state.get("layers").cloned().unwrap_or(json!([])) }))
        }
        "getCamera" => Some(state.get("camera").cloned().unwrap_or(Value::Null)),
        "listBasemaps" => {
            Some(json!({ "basemaps": state.get("basemaps").cloned().unwrap_or(json!([])) }))
        }
        _ => None,
    }
}

// ブリッジの作業ディレクトリ。エージェントのビルトインツール
// （ファイル・シェル）が触れる範囲を空の専用ディレクトリに限定する
pub fn workdir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("kasugai-{tag}-bridge"));
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn env_u64(name: &str, default: u64) -> u64 {
    std::env::var(name)
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(default)
}

pub fn env_flag(name: &str) -> bool {
    std::env::var_os(name).is_some()
}

// JSON を 8000 文字で切り詰めて埋め込む（state 表示用）
pub fn state_json(v: &Value) -> String {
    let s = serde_json::to_string(v).unwrap_or_else(|_| "null".to_string());
    s.chars().take(8000).collect()
}

// /agent ボディのプロンプト組み立て。
// include_system_prompt=true のプロバイダ（devin/agy）は初回ターンに
// システムプロンプトを前置きする。Copilot は session の systemMessage で渡す
pub fn build_prompt(body: &Value, seeded: bool, include_system_prompt: bool) -> String {
    let state = format!(
        "[State] camera={} layers={} basemaps={}",
        state_json(body.get("camera").unwrap_or(&Value::Null)),
        state_json(body.get("layers").unwrap_or(&Value::Null)),
        state_json(body.get("basemaps").unwrap_or(&Value::Null)),
    );
    // ブラウザで実行されたキュー済みツールの実結果。届いたターンは結果を踏えて完遂する
    let tr = match body.get("toolResults").and_then(|v| v.as_array()) {
        Some(list) if !list.is_empty() => {
            let dumped = serde_json::to_string(list).unwrap_or_default();
            format!(
                "\n\n[キューへ積んだツールのブラウザ側実行結果]\n{}",
                dumped.chars().take(20000).collect::<String>()
            )
        }
        _ => String::new(),
    };
    let message = body
        .get("message")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    if !include_system_prompt {
        // Copilot: [Prior chat log] は未 seeded のときだけ
        if !seeded {
            if let Some(history) = body.get("history").and_then(|v| v.as_array()) {
                if !history.is_empty() {
                    let lines = history
                        .iter()
                        .rev()
                        .take(20)
                        .collect::<Vec<_>>()
                        .into_iter()
                        .rev()
                        .map(|h| {
                            format!(
                                "{}: {}",
                                h.get("role").and_then(|v| v.as_str()).unwrap_or(""),
                                h.get("text")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or_default()
                                    .chars()
                                    .take(2000)
                                    .collect::<String>()
                            )
                        })
                        .collect::<Vec<_>>()
                        .join("\n");
                    return format!("[Prior chat log]\n{lines}\n\n{state}\n\n{message}{tr}");
                }
            }
        }
        return format!("{state}\n\n{message}{tr}");
    }
    // devin / agy: 末尾に明示的なタスク枠を置く。システム指示＋状態だけだと
    // モデルが「準備完了」のみ返して実指示を実行しないことがあるため
    let mut prompt = String::new();
    if !seeded {
        prompt.push_str(SYSTEM_PROMPT);
        prompt.push_str("\n\n");
        if let Some(history) = body.get("history").and_then(|v| v.as_array()) {
            if !history.is_empty() {
                let lines = history
                    .iter()
                    .rev()
                    .take(20)
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .map(|h| {
                        format!(
                            "{}: {}",
                            h.get("role").and_then(|v| v.as_str()).unwrap_or(""),
                            h.get("text")
                                .and_then(|v| v.as_str())
                                .unwrap_or_default()
                                .chars()
                                .take(2000)
                                .collect::<String>()
                        )
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                prompt.push_str(&format!("[Prior chat log]\n{lines}\n\n"));
            }
        }
    }
    let tail = if tr.is_empty() {
        "この指示に今すぐ従ってください。地図操作が必要なら登録ツール（kasugai の MCP ツール）を呼び出し、終わったら結果を日本語で簡潔に報告してください。"
    } else {
        "上記の実行結果を踏えてユーザーの指示を完遂・回答してください。追加のツール呼び出しが必要なら呼び出し、終わったら結果を日本語で簡潔に報告してください。"
    };
    format!("{prompt}{state}\n\n[ユーザーの指示]\n{message}{tr}\n\n{tail}")
}

// リクエストの model フィールド優先、なければ既定
pub fn request_model(body: &Value, default: &str) -> String {
    body.get("model")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default.to_string())
}

pub fn request_project(body: &Value) -> String {
    body.get("project")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("default")
        .to_string()
}

// Bearer トークンのチェック。token 未設定時は常に許可（ローカル専用想定）
pub fn authorized(token: &str, headers: &axum::http::HeaderMap) -> bool {
    token.is_empty()
        || headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            == Some(format!("Bearer {token}").as_str())
}

// ---- MCP (streamable HTTP 簡易実装): エージェントへ地図ツールを公開する側 ----

// devin/agy 共有の MCP 状態。プロジェクトごとの公開ツール宣言・
// 保留アクション・現在の地図状態を持つ
#[derive(Default)]
pub struct McpShared {
    pub decls: StdMutex<HashMap<String, Vec<ToolDecl>>>,
    pub pending: StdMutex<HashMap<String, Vec<Value>>>,
    pub state: StdMutex<HashMap<String, Value>>,
    browser_sessions: StdMutex<HashMap<String, McpBrowserSession>>,
    browser_waiters: StdMutex<HashMap<String, oneshot::Sender<Value>>>,
    // agy の MCP 設定はグローバル（/mcp 単一エンドポイント）のため、
    // パス無し /mcp は現在処理中のプロジェクトに紐付ける
    pub current_project: StdMutex<String>,
    // 本ブリッジの /mcp に届いたリクエストの累計。
    // agy のターン中に 0 なら agy 側が別（古い）URL を見ている兆候
    pub hits: AtomicU64,
}

struct McpBrowserSession {
    id: String,
    tools: Vec<ToolDecl>,
    pending: VecDeque<Value>,
    active_calls: HashSet<String>,
    last_seen: Instant,
    notify: Arc<Notify>,
}

const MCP_BROWSER_SESSION_TTL: Duration = Duration::from_secs(60);
const MCP_BROWSER_CALL_TIMEOUT: Duration = Duration::from_secs(60);

pub struct McpReply {
    pub status: axum::http::StatusCode,
    pub session_id: Option<String>,
    pub body: Option<Value>,
}

fn mcp_result(id: &Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}
fn mcp_error(id: &Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}
fn mcp_tool_text(obj: Value) -> Value {
    json!({ "content": [{ "type": "text", "text": serde_json::to_string(&obj).unwrap_or_default() }] })
}

// Canvas が明示的に共有を有効にした間、MCP クライアント向けの宣言を登録する。
pub fn register_mcp_browser(
    shared: &McpShared,
    project: &str,
    session_id: Option<&str>,
    tools: &Value,
) -> Result<String, String> {
    if project.is_empty() || project.len() > 128 {
        return Err("invalid project id".to_string());
    }
    let tools = normalize_tool_decls(tools);
    if tools.is_empty() {
        return Err("no Canvas tools are available".to_string());
    }

    let mut sessions = shared
        .browser_sessions
        .lock()
        .map_err(|_| "browser session state is unavailable".to_string())?;
    let now = Instant::now();
    let existing_id = sessions.get(project).and_then(|session| {
        (session_id == Some(session.id.as_str())
            && now.duration_since(session.last_seen) <= MCP_BROWSER_SESSION_TTL)
            .then(|| session.id.clone())
    });
    let (id, cancelled) = if let Some(id) = existing_id {
        let session = sessions
            .get_mut(project)
            .expect("existing browser session remains registered");
        session.tools = tools;
        session.last_seen = now;
        (id, Vec::new())
    } else {
        let cancelled = sessions
            .remove(project)
            .map(|session| session.active_calls.into_iter().collect::<Vec<_>>())
            .unwrap_or_default();
        let id = uuid::Uuid::new_v4().to_string();
        sessions.insert(
            project.to_string(),
            McpBrowserSession {
                id: id.clone(),
                tools,
                pending: VecDeque::new(),
                active_calls: HashSet::new(),
                last_seen: now,
                notify: Arc::new(Notify::new()),
            },
        );
        (id, cancelled)
    };
    drop(sessions);
    if let Ok(mut waiters) = shared.browser_waiters.lock() {
        for action_id in cancelled {
            if let Some(tx) = waiters.remove(&action_id) {
                let _ = tx.send(json!({
                    "ok": false,
                    "result": { "message": "Canvas browser session was replaced" }
                }));
            }
        }
    }
    if let Ok(mut current) = shared.current_project.lock() {
        *current = project.to_string();
    }
    Ok(id)
}

pub fn unregister_mcp_browser(shared: &McpShared, project: &str, session_id: &str) -> bool {
    let pending_ids = {
        let Ok(mut sessions) = shared.browser_sessions.lock() else {
            return false;
        };
        if !sessions
            .get(project)
            .is_some_and(|session| session.id == session_id)
        {
            return false;
        }
        sessions
            .remove(project)
            .map(|session| session.active_calls.into_iter().collect::<Vec<_>>())
            .unwrap_or_default()
    };
    if let Ok(mut waiters) = shared.browser_waiters.lock() {
        for id in pending_ids {
            if let Some(tx) = waiters.remove(&id) {
                let _ = tx.send(json!({
                    "ok": false,
                    "result": { "message": "Canvas MCP sharing was disabled" }
                }));
            }
        }
    }
    true
}

pub async fn poll_mcp_browser_actions(
    shared: &McpShared,
    project: &str,
    session_id: &str,
    wait: Duration,
) -> Result<Vec<Value>, String> {
    let notify = {
        let mut sessions = shared
            .browser_sessions
            .lock()
            .map_err(|_| "browser session state is unavailable".to_string())?;
        let session = sessions
            .get_mut(project)
            .filter(|session| {
                session.id == session_id
                    && Instant::now().duration_since(session.last_seen) <= MCP_BROWSER_SESSION_TTL
            })
            .ok_or_else(|| "browser session expired".to_string())?;
        session.last_seen = Instant::now();
        if !session.pending.is_empty() {
            return Ok(session.pending.drain(..).collect());
        }
        session.notify.clone()
    };

    let _ = tokio::time::timeout(wait, notify.notified()).await;
    let mut sessions = shared
        .browser_sessions
        .lock()
        .map_err(|_| "browser session state is unavailable".to_string())?;
    let session = sessions
        .get_mut(project)
        .filter(|session| {
            session.id == session_id
                && Instant::now().duration_since(session.last_seen) <= MCP_BROWSER_SESSION_TTL
        })
        .ok_or_else(|| "browser session expired".to_string())?;
    session.last_seen = Instant::now();
    Ok(session.pending.drain(..).collect())
}

pub fn submit_mcp_browser_result(
    shared: &McpShared,
    project: &str,
    session_id: &str,
    action_id: &str,
    result: Value,
) -> Result<(), String> {
    let mut sessions = shared
        .browser_sessions
        .lock()
        .map_err(|_| "browser session state is unavailable".to_string())?;
    let session = sessions
        .get_mut(project)
        .filter(|session| session.id == session_id)
        .ok_or_else(|| "browser session expired".to_string())?;
    if !session.active_calls.remove(action_id) {
        return Err("tool call is no longer waiting".to_string());
    }
    session.last_seen = Instant::now();
    drop(sessions);

    let tx = shared
        .browser_waiters
        .lock()
        .map_err(|_| "browser result state is unavailable".to_string())?
        .remove(action_id)
        .ok_or_else(|| "tool call is no longer waiting".to_string())?;
    tx.send(result)
        .map_err(|_| "MCP client disconnected before the result arrived".to_string())
}

fn browser_tools(shared: &McpShared, project: &str) -> Option<Vec<ToolDecl>> {
    let sessions = shared.browser_sessions.lock().ok()?;
    sessions.get(project).and_then(|session| {
        (Instant::now().duration_since(session.last_seen) <= MCP_BROWSER_SESSION_TTL)
            .then(|| session.tools.clone())
    })
}

fn mcp_tool_result(id: &Value, result: Value, is_error: bool) -> McpReply {
    let mut payload = json!({
        "content": mcp_tool_text(result)["content"],
    });
    if is_error {
        payload["isError"] = Value::Bool(true);
    }
    McpReply {
        status: axum::http::StatusCode::OK,
        session_id: None,
        body: Some(mcp_result(id, payload)),
    }
}

// `app_<操作>` 規約の公開名。ブラウザ宣言の原名（flyTo 等の camelCase）を
// `canvas_<snake_case>` に変換する。tools/list ではこの正規名だけを公開し、
// tools/call は旧名・正規名のどちらでも受け付ける（段階的移行）
fn mcp_tool_public_name(name: &str) -> String {
    if name.starts_with("canvas_") {
        return name.to_string();
    }
    let mut out = String::from("canvas_");
    let mut prev_lower_or_digit = false;
    for ch in name.chars() {
        if ch.is_uppercase() {
            // 連続する大文字（CZML 等）はまとめて小文字化する
            if prev_lower_or_digit {
                out.push('_');
            }
            out.push(ch.to_ascii_lowercase());
            prev_lower_or_digit = false;
        } else {
            out.push(ch);
            prev_lower_or_digit = ch.is_lowercase() || ch.is_ascii_digit();
        }
    }
    out
}

// tools/call の指定名をブラウザ宣言の原名へ解決する。
// 原名完全一致を優先し、なければ正規名（canvas_<snake>）一致で解決する
fn resolve_mcp_tool_name<'a>(decls: &'a [ToolDecl], name: &str) -> Option<&'a str> {
    decls
        .iter()
        .find(|d| d.name == name)
        .or_else(|| decls.iter().find(|d| mcp_tool_public_name(&d.name) == name))
        .map(|d| d.name.as_str())
}

async fn call_browser_tool(
    shared: &McpShared,
    project: &str,
    name: &str,
    args: Value,
) -> Result<Value, String> {
    let action_id = uuid::Uuid::new_v4().to_string();
    let (tx, rx) = oneshot::channel();
    let notify = {
        let mut sessions = shared
            .browser_sessions
            .lock()
            .map_err(|_| "browser session state is unavailable".to_string())?;
        let session = sessions
            .get_mut(project)
            .filter(|session| {
                Instant::now().duration_since(session.last_seen) <= MCP_BROWSER_SESSION_TTL
            })
            .ok_or_else(|| "Canvas browser is not connected to this MCP project".to_string())?;
        if !session.tools.iter().any(|tool| tool.name == name) {
            return Err(format!("unknown tool: {name}"));
        }
        let mut waiters = shared
            .browser_waiters
            .lock()
            .map_err(|_| "browser result state is unavailable".to_string())?;
        waiters.insert(action_id.clone(), tx);
        session.active_calls.insert(action_id.clone());
        session.pending.push_back(json!({
            "id": action_id.clone(),
            "name": name,
            "args": args,
        }));
        session.last_seen = Instant::now();
        session.notify.clone()
    };
    notify.notify_one();

    match tokio::time::timeout(MCP_BROWSER_CALL_TIMEOUT, rx).await {
        Ok(Ok(result)) => Ok(result),
        Ok(Err(_)) => Err("Canvas browser disconnected before the tool completed".to_string()),
        Err(_) => {
            if let Ok(mut waiters) = shared.browser_waiters.lock() {
                waiters.remove(&action_id);
            }
            if let Ok(mut sessions) = shared.browser_sessions.lock() {
                if let Some(session) = sessions.get_mut(project) {
                    session.active_calls.remove(&action_id);
                }
            }
            Err("Canvas tool execution timed out after 60 seconds".to_string())
        }
    }
}

// 内部エージェント用のMCP。既存のprovider連携は共有宣言と保留キューを使う。
pub async fn handle_mcp_rpc(shared: &McpShared, project: &str, msg: &Value) -> McpReply {
    handle_mcp_rpc_inner(shared, project, msg, false).await
}

// /mcp/<project> は外部クライアント向け。明示共有中のブラウザーだけを公開し、
// 共有解除後にprovider用の古い宣言へフォールバックしない。
pub async fn handle_browser_mcp_rpc(shared: &McpShared, project: &str, msg: &Value) -> McpReply {
    handle_mcp_rpc_inner(shared, project, msg, true).await
}

async fn handle_mcp_rpc_inner(
    shared: &McpShared,
    project: &str,
    msg: &Value,
    require_browser: bool,
) -> McpReply {
    let Some(id) = msg.get("id") else {
        // 通知（id なし）は受理のみ
        return McpReply {
            status: axum::http::StatusCode::ACCEPTED,
            session_id: None,
            body: None,
        };
    };
    let method = msg.get("method").and_then(|v| v.as_str()).unwrap_or("");
    match method {
        "initialize" => McpReply {
            status: axum::http::StatusCode::OK,
            session_id: Some(uuid::Uuid::new_v4().to_string()),
            body: Some(mcp_result(
                id,
                json!({
                    "protocolVersion": msg.pointer("/params/protocolVersion")
                        .and_then(|v| v.as_str())
                        .unwrap_or("2025-06-18"),
                    "capabilities": { "tools": { "listChanged": false } },
                    "serverInfo": { "name": "kasugai-map-tools", "version": "1.0.0" },
                }),
            )),
        },
        "ping" => McpReply {
            status: axum::http::StatusCode::OK,
            session_id: None,
            body: Some(mcp_result(id, json!({}))),
        },
        "tools/list" => {
            let active_tools = browser_tools(shared, project);
            let decls = match active_tools {
                Some(decls) => decls,
                None if require_browser => Vec::new(),
                None => shared
                    .decls
                    .lock()
                    .map(|m| m.get(project).cloned().unwrap_or_default())
                    .unwrap_or_default(),
            };
            McpReply {
                status: axum::http::StatusCode::OK,
                session_id: None,
                body: Some(mcp_result(
                    id,
                    json!({
                        "tools": decls.iter().map(|d| json!({
                            "name": mcp_tool_public_name(&d.name),
                            "description": d.description,
                            "inputSchema": d.parameters,
                        })).collect::<Vec<_>>()
                    }),
                )),
            }
        }
        "tools/call" => {
            let name = msg
                .pointer("/params/name")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let args = msg
                .pointer("/params/arguments")
                .cloned()
                .unwrap_or(json!({}));
            let active_tools = browser_tools(shared, project);
            if require_browser && active_tools.is_none() {
                return mcp_tool_result(
                    id,
                    json!({ "error": "Canvas browser sharing is not enabled" }),
                    true,
                );
            }
            let browser_is_active = active_tools.is_some();
            let decls = match active_tools {
                Some(decls) => decls,
                None => shared
                    .decls
                    .lock()
                    .map(|m| m.get(project).cloned().unwrap_or_default())
                    .unwrap_or_default(),
            };
            // tools/list は正規名（canvas_<snake>）のみ公開するが、
            // 呼び出しは旧名（原名）でも正規名でも受け付ける
            let Some(name) = resolve_mcp_tool_name(&decls, name) else {
                return mcp_tool_result(
                    id,
                    json!({ "error": format!("unknown tool: {name}") }),
                    true,
                );
            };
            if browser_is_active {
                return match call_browser_tool(shared, project, name, args).await {
                    Ok(result) => {
                        let is_error = result.get("ok").and_then(Value::as_bool) == Some(false);
                        let output = result.get("result").cloned().unwrap_or(result);
                        mcp_tool_result(id, output, is_error)
                    }
                    Err(error) => mcp_tool_result(id, json!({ "error": error }), true),
                };
            }
            let state = shared
                .state
                .lock()
                .map(|m| m.get(project).cloned().unwrap_or(Value::Null))
                .unwrap_or(Value::Null);
            if let Some(v) = local_state_tool(name, &state) {
                return McpReply {
                    status: axum::http::StatusCode::OK,
                    session_id: None,
                    body: Some(mcp_result(id, mcp_tool_text(v))),
                };
            }
            if let Ok(mut pending) = shared.pending.lock() {
                pending
                    .entry(project.to_string())
                    .or_default()
                    .push(json!({ "name": name, "args": args }));
            }
            McpReply {
                status: axum::http::StatusCode::OK,
                session_id: None,
                body: Some(mcp_result(
                    id,
                    mcp_tool_text(json!({
                        "queued": true,
                        "note": "Action queued; it runs in the browser after your reply and the real result is delivered back to you in the next turn.",
                    })),
                )),
            }
        }
        _ => McpReply {
            status: axum::http::StatusCode::OK,
            session_id: None,
            body: Some(mcp_error(
                id,
                -32601,
                &format!("method not found: {method}"),
            )),
        },
    }
}

// /agent 前処理: プロジェクトの宣言・保留キュー・現在状態を共有マップへ反映
pub fn prepare_mcp_state(shared: &McpShared, project: &str, decls: Vec<ToolDecl>, body: &Value) {
    if let Ok(mut m) = shared.decls.lock() {
        m.insert(project.to_string(), decls);
    }
    if let Ok(mut m) = shared.pending.lock() {
        m.insert(project.to_string(), Vec::new());
    }
    if let Ok(mut m) = shared.state.lock() {
        m.insert(
            project.to_string(),
            json!({
                "layers": body.get("layers").cloned().unwrap_or(Value::Null),
                "camera": body.get("camera").cloned().unwrap_or(Value::Null),
                "basemaps": body.get("basemaps").cloned().unwrap_or(Value::Null),
            }),
        );
    }
}

pub fn take_pending(shared: &McpShared, project: &str) -> Vec<Value> {
    shared
        .pending
        .lock()
        .map(|m| m.get(project).cloned().unwrap_or_default())
        .unwrap_or_default()
}

// 子プロセスの生成。Windows GUI サブシステムからの起動で
// コンソールウィンドウが出ないよう CREATE_NO_WINDOW を付ける
pub fn new_command(program: &str) -> tokio::process::Command {
    #[allow(unused_mut)]
    let mut cmd = tokio::process::Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    cmd
}

#[cfg(test)]
mod mcp_tests {
    use super::*;
    use serde_json::json;

    async fn tool_call(shared: &McpShared, project: &str, name: &str, args: Value) -> Value {
        let reply = handle_mcp_rpc(
            shared,
            project,
            &json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": { "name": name, "arguments": args }
            }),
        )
        .await;
        reply.body.expect("MCP tool call returns a response")
    }

    fn queued_action(body: &Value) -> Value {
        let text = body
            .pointer("/result/content/0/text")
            .and_then(Value::as_str)
            .expect("MCP tool result includes text");
        serde_json::from_str(text).expect("MCP tool result text is JSON")
    }

    #[tokio::test]
    async fn mcp_lists_project_tools_and_normalizes_schema() {
        let shared = McpShared::default();
        let decls = normalize_tool_decls(&json!([{
            "functionDeclarations": [{
                "name": "setLayerVisible",
                "description": "Toggle a layer",
                "parameters": {
                    "type": "OBJECT",
                    "properties": { "visible": { "type": "BOOLEAN" } }
                }
            }]
        }]));
        prepare_mcp_state(&shared, "project-a", decls, &json!({}));
        prepare_mcp_state(
            &shared,
            "project-b",
            normalize_tool_decls(&json!([{
                "name": "flyTo",
                "parameters": { "type": "OBJECT" }
            }])),
            &json!({}),
        );

        let reply = handle_mcp_rpc(
            &shared,
            "project-a",
            &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
        )
        .await;
        let body = reply.body.expect("MCP tools/list returns a response");
        let tools = body
            .pointer("/result/tools")
            .and_then(Value::as_array)
            .expect("MCP tools/list includes an array");

        assert_eq!(tools.len(), 1);
        // tools/list は app_<操作> 規約の正規名で公開する
        assert_eq!(tools[0]["name"], "canvas_set_layer_visible");
        assert_eq!(tools[0]["inputSchema"]["type"], "object");
        assert_eq!(
            tools[0]["inputSchema"]["properties"]["visible"]["type"],
            "boolean"
        );
    }

    #[test]
    fn mcp_tool_public_names_follow_canvas_snake_case_convention() {
        assert_eq!(mcp_tool_public_name("flyTo"), "canvas_fly_to");
        assert_eq!(mcp_tool_public_name("listLayers"), "canvas_list_layers");
        assert_eq!(
            mcp_tool_public_name("setLayerVisible"),
            "canvas_set_layer_visible"
        );
        assert_eq!(
            mcp_tool_public_name("addDataLayer"),
            "canvas_add_data_layer"
        );
        // 連続大文字はまとめる
        assert_eq!(mcp_tool_public_name("loadCZML"), "canvas_load_czml");
        // snake_case の原名には接頭を付けるだけ
        assert_eq!(mcp_tool_public_name("run_code"), "canvas_run_code");
        // すでに canvas_ 接頭の名前はそのまま
        assert_eq!(mcp_tool_public_name("canvas_open"), "canvas_open");
    }

    #[tokio::test]
    async fn mcp_reads_live_state_and_queues_actions_for_browser_execution() {
        let shared = McpShared::default();
        let decls = normalize_tool_decls(&json!([{
            "name": "listLayers",
            "parameters": { "type": "OBJECT" }
        }, {
            "name": "getCamera",
            "parameters": { "type": "OBJECT" }
        }, {
            "name": "setLayerVisible",
            "parameters": { "type": "OBJECT" }
        }]));
        let camera = json!({ "longitude": 139.7, "latitude": 35.6 });
        prepare_mcp_state(
            &shared,
            "project-a",
            decls,
            &json!({
                "camera": camera,
                "layers": [{ "name": "roads", "visible": true }],
                "basemaps": [{ "id": "osm", "name": "OpenStreetMap" }]
            }),
        );

        let state_reply = tool_call(&shared, "project-a", "getCamera", json!({})).await;
        assert_eq!(queued_action(&state_reply), camera);

        // 正規名（canvas_<snake>）でも呼び出せる
        let aliased_reply = tool_call(&shared, "project-a", "canvas_get_camera", json!({})).await;
        assert_eq!(queued_action(&aliased_reply), camera);

        let action_reply = tool_call(
            &shared,
            "project-a",
            "canvas_set_layer_visible",
            json!({ "layer": "roads", "visible": false }),
        )
        .await;
        assert_eq!(queued_action(&action_reply)["queued"], true);
        assert_eq!(
            take_pending(&shared, "project-a"),
            vec![json!({
                "name": "setLayerVisible",
                "args": { "layer": "roads", "visible": false }
            })]
        );
    }

    #[tokio::test]
    async fn mcp_rejects_tools_not_advertised_for_project() {
        let shared = McpShared::default();
        prepare_mcp_state(
            &shared,
            "project-a",
            normalize_tool_decls(&json!([{
                "name": "listLayers",
                "parameters": { "type": "OBJECT" }
            }])),
            &json!({}),
        );

        let reply = tool_call(&shared, "project-a", "deleteProject", json!({})).await;
        assert_eq!(reply.pointer("/result/isError"), Some(&json!(true)));
        assert!(reply
            .pointer("/result/content/0/text")
            .and_then(Value::as_str)
            .is_some_and(|text| text.contains("unknown tool")));
        assert!(take_pending(&shared, "project-a").is_empty());
    }

    #[tokio::test]
    async fn direct_mcp_tool_call_round_trips_through_the_browser() {
        let shared = Arc::new(McpShared::default());
        let tools = json!([{
            "name": "getCamera",
            "description": "Read the current camera",
            "parameters": { "type": "OBJECT" }
        }]);
        let session_id = register_mcp_browser(&shared, "project-a", None, &tools).unwrap();
        let call_shared = shared.clone();
        let call = tokio::spawn(async move {
            handle_mcp_rpc(
                &call_shared,
                "project-a",
                &json!({
                    "jsonrpc": "2.0",
                    "id": 9,
                    "method": "tools/call",
                    "params": { "name": "getCamera", "arguments": {} }
                }),
            )
            .await
        });

        let actions =
            poll_mcp_browser_actions(&shared, "project-a", &session_id, Duration::from_secs(1))
                .await
                .unwrap();
        assert_eq!(actions.len(), 1);
        assert_eq!(actions[0]["name"], "getCamera");

        submit_mcp_browser_result(
            &shared,
            "project-a",
            &session_id,
            actions[0]["id"].as_str().unwrap(),
            json!({
                "ok": true,
                "result": { "camera": { "longitude": 139.7, "latitude": 35.6 } }
            }),
        )
        .unwrap();

        let reply = call.await.unwrap();
        let result = reply.body.unwrap();
        assert_eq!(
            queued_action(&result),
            json!({ "camera": { "longitude": 139.7, "latitude": 35.6 } })
        );
    }

    #[tokio::test]
    async fn disabling_browser_sharing_cancels_waiting_mcp_calls() {
        let shared = Arc::new(McpShared::default());
        let session_id = register_mcp_browser(
            &shared,
            "project-a",
            None,
            &json!([{
                "name": "setLayerVisible",
                "parameters": { "type": "OBJECT" }
            }]),
        )
        .unwrap();
        let call_shared = shared.clone();
        let call = tokio::spawn(async move {
            handle_mcp_rpc(
                &call_shared,
                "project-a",
                &json!({
                    "jsonrpc": "2.0",
                    "id": 10,
                    "method": "tools/call",
                    "params": { "name": "setLayerVisible", "arguments": {} }
                }),
            )
            .await
        });
        let actions =
            poll_mcp_browser_actions(&shared, "project-a", &session_id, Duration::from_secs(1))
                .await
                .unwrap();
        assert_eq!(actions.len(), 1);
        assert!(unregister_mcp_browser(&shared, "project-a", &session_id));

        let result = call.await.unwrap().body.unwrap();
        assert_eq!(result.pointer("/result/isError"), Some(&json!(true)));
        assert!(queued_action(&result)["message"]
            .as_str()
            .unwrap()
            .contains("disabled"));
    }

    #[tokio::test]
    async fn expired_browser_session_does_not_restore_legacy_tools() {
        let shared = McpShared::default();
        prepare_mcp_state(
            &shared,
            "project-a",
            normalize_tool_decls(&json!([{
                "name": "getCamera",
                "parameters": { "type": "OBJECT" }
            }])),
            &json!({}),
        );
        register_mcp_browser(
            &shared,
            "project-a",
            None,
            &json!([{
                "name": "getCamera",
                "parameters": { "type": "OBJECT" }
            }]),
        )
        .unwrap();
        shared
            .browser_sessions
            .lock()
            .unwrap()
            .get_mut("project-a")
            .unwrap()
            .last_seen = Instant::now() - MCP_BROWSER_SESSION_TTL - Duration::from_secs(1);

        let listed = handle_browser_mcp_rpc(
            &shared,
            "project-a",
            &json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }),
        )
        .await
        .body
        .unwrap();
        assert_eq!(listed.pointer("/result/tools"), Some(&json!([])));

        let called = handle_browser_mcp_rpc(
            &shared,
            "project-a",
            &json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": { "name": "getCamera", "arguments": {} }
            }),
        )
        .await
        .body
        .unwrap();
        assert_eq!(called.pointer("/result/isError"), Some(&json!(true)));
        assert!(take_pending(&shared, "project-a").is_empty());
    }
}

// ---- /setup（CLI導入支援）で使う共通部品 ----

// ハブが自動インストールしたCLIの置き場（プロセス再起動をまたいで残る場所。
// %TEMP% ではなくユーザースコープの永続領域に置く）
pub fn setup_store_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            return PathBuf::from(local).join("kasugai").join("bridge-cli");
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home)
        .join(".local")
        .join("share")
        .join("kasugai")
        .join("bridge-cli")
}

// /setup が自動インストールしたCLIの管理パス（例: <store>/copilot/copilot.exe）
pub fn managed_cli(provider: &str) -> PathBuf {
    let name = if cfg!(windows) {
        format!("{provider}.exe")
    } else {
        provider.to_string()
    };
    setup_store_dir().join(provider).join(name)
}

// PATH 上の実行ファイルを絶対パスで探す。
// 常駐ハブのプロセス環境は古い PATH を持つため、Windows では
// レジストリの User/Machine PATH（インストーラが更新する方）も見る。
// これにより winget / setup.ps1 で直後に入れたCLIを再起動なしで検出できる
pub fn find_executable(name: &str) -> Option<PathBuf> {
    for dir in path_dirs() {
        for cand in exe_variants(&dir.join(name)) {
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

// 検索対象のPATHディレクトリ一覧（プロセス環境 + Windowsはレジストリ側も）
pub fn path_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    #[cfg(windows)]
    dirs.extend(registry_path_dirs());
    let mut seen = std::collections::HashSet::new();
    dirs.into_iter()
        .filter(|d| seen.insert(d.clone()))
        .collect()
}

fn exe_variants(base: &PathBuf) -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        if base.extension().is_none() {
            return vec![
                base.with_extension("exe"),
                base.with_extension("cmd"),
                base.with_extension("bat"),
                base.clone(),
            ];
        }
    }
    vec![base.clone()]
}

// レジストリの User/Machine 環境変数 PATH を読む。
// reg query で取得し %VAR% 形式をプロセス環境で展開する
#[cfg(windows)]
fn registry_path_dirs() -> Vec<PathBuf> {
    use std::os::windows::process::CommandExt;
    let mut out = Vec::new();
    for scope in [
        r"HKCU\Environment",
        r"HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
    ] {
        let res = std::process::Command::new("reg")
            .args(["query", scope, "/v", "Path"])
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .output();
        let Ok(res) = res else { continue };
        if !res.status.success() {
            continue;
        }
        let text = String::from_utf8_lossy(&res.stdout);
        for line in text.lines() {
            let line = line.trim();
            // "    Path    REG_EXPAND_SZ    %USERPROFILE%\...;C:\..." 形式
            let Some(pos) = line.find("REG_") else {
                continue;
            };
            let type_len = line[pos..]
                .split_whitespace()
                .next()
                .map(|t| t.len())
                .unwrap_or(0);
            let raw = line[pos + type_len..].trim();
            for part in expand_windows_env(raw).split(';') {
                let part = part.trim();
                if !part.is_empty() {
                    out.push(PathBuf::from(part));
                }
            }
        }
    }
    out
}

#[cfg(windows)]
fn expand_windows_env(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let tail = &rest[start + 1..];
        match tail.find('%') {
            Some(end) => {
                let name = &tail[..end];
                out.push_str(&std::env::var(name).unwrap_or_default());
                rest = &tail[end + 1..];
            }
            None => {
                out.push('%');
                out.push_str(tail);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    out
}
