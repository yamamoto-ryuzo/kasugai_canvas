#![cfg_attr(windows, windows_subsystem = "windows")]
//! canvas-server.exe — geo_webview エクスポート用のシンプルな静的 Web サーバー。
//!
//! - EXE のあるフォルダ(または --root 指定先)を document root として配信
//! - ディレクトリは index.html を既定表示
//! - byte Range / HEAD / OPTIONS / CORS(全開放) / Private Network Access 対応
//!   (tower-http ServeDir が Range・HEAD を処理する)
//! - 既定では WebView2 ウィンドウで index ページを開く。
//!   ウィンドウを閉じるとプロセスごと終了しポートも解放される
//! - `--headless` で GUI なしのサーバーのみ動作(上級者向け)
//!
//! FlatGeobuf / GeoParquet / PMTiles / COG など Range 必須の形式を
//! ローカルでサーバレス配信確認するための添付用サーバー。

use axum::body::Body;
use axum::extract::State;
use axum::http::{header, HeaderValue, Method, Request, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Json, Response};
use axum::Router;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tokio::net::TcpListener;
use tower_http::services::ServeDir;

/// エンジン(web/ の中身)の配布 ZIP。CDN stable の公開 URL を正とする
const ENGINE_ZIP_URL: &str =
    "https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable/download/canvas-engine.zip";
/// AI 開発ワークスペース(AGENTS.md/.agents/skills)の配布 ZIP。
const DEVELOPER_WORKSPACE_ZIP_URL: &str =
    "https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable/download/canvas-developer-workspace.zip";
/// プロジェクトルート用 ui.config サンプル。
const UI_CONFIG_SAMPLE_URL: &str =
    "https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable/download/ui.config.sample.json";

/// 公開 CDN が未同期・オフライン・社内プロキシ遮断でも setup API が
/// 必ず初期配置できるよう、小型の任意アセットは exe に埋め込む。
/// 正本 ZIP/サンプルは run.py が web/download/ へ生成する配布物で、
/// ネットワーク取得に成功した場合はそちらを優先する。
const EMBEDDED_DEVELOPER_WORKSPACE_ZIP: &[u8] =
    include_bytes!("../../../web/download/canvas-developer-workspace.zip");
const EMBEDDED_UI_CONFIG_SAMPLE: &[u8] =
    include_bytes!("../../../web/download/ui.config.sample.json");

const DEFAULT_PORT: u16 = 8090;

fn add_cors_headers(res: &mut Response) {
    let h = res.headers_mut();
    h.insert(
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("*"),
    );
    h.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, HEAD, OPTIONS"),
    );
    h.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("*"),
    );
    h.insert(
        // Chrome Private Network Access: CDN(公開https) → localhost 参照の preflight 応答
        "access-control-allow-private-network",
        HeaderValue::from_static("true"),
    );
}

/// ServeDir/mime_guess は `.md` を `text/markdown` として返すが charset を
/// 付けない。日本語WindowsのWebView2/ブラウザではローカル既定エンコードへ誤推測
/// されて UTF-8 Markdown が文字化けするため、テキスト系には UTF-8 を明示する。
fn add_utf8_charset_for_text(res: &mut Response) {
    let Some(value) = res.headers().get(header::CONTENT_TYPE).cloned() else {
        return;
    };
    let Ok(content_type) = value.to_str() else {
        return;
    };
    if content_type.contains("charset=") {
        return;
    }
    let is_textual = content_type.starts_with("text/")
        || content_type.starts_with("application/json")
        || content_type.starts_with("application/javascript")
        || content_type.starts_with("application/xml")
        || content_type.starts_with("image/svg+xml");
    if !is_textual {
        return;
    }
    if let Ok(v) = HeaderValue::from_str(&format!("{content_type}; charset=utf-8")) {
        res.headers_mut().insert(header::CONTENT_TYPE, v);
    }
}

async fn cors_middleware(req: Request<Body>, next: Next) -> Response {
    if req.method() == Method::OPTIONS {
        let mut res = Response::new(Body::empty());
        *res.status_mut() = StatusCode::NO_CONTENT;
        add_cors_headers(&mut res);
        return res;
    }
    let mut res = next.run(req).await;
    add_utf8_charset_for_text(&mut res);
    add_cors_headers(&mut res);
    res
}

fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."))
}

#[cfg(windows)]
fn show_error_box(msg: &str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};
    let wide: Vec<u16> = OsStr::new(msg).encode_wide().chain(Some(0)).collect();
    let title: Vec<u16> = OsStr::new("canvas-server")
        .encode_wide()
        .chain(Some(0))
        .collect();
    unsafe {
        MessageBoxW(
            None,
            windows::core::PCWSTR(wide.as_ptr()),
            windows::core::PCWSTR(title.as_ptr()),
            MB_OK | MB_ICONERROR,
        );
    }
}

#[cfg(not(windows))]
fn show_error_box(msg: &str) {
    eprintln!("canvas-server: {msg}");
}

fn fatal(msg: &str) -> ! {
    show_error_box(msg);
    eprintln!("canvas-server: {msg}");
    std::process::exit(1);
}

/// 指定ポートから連番で空きポートを探し、bind 済みリスナと実ポートを返す。
async fn bind_listener(start: u16) -> (TcpListener, u16) {
    let mut port = start;
    for _ in 0..=100 {
        match TcpListener::bind(("127.0.0.1", port)).await {
            Ok(l) => return (l, port),
            Err(_) => port = port.saturating_add(1),
        }
    }
    fatal(&format!(
        "利用可能なポートがありません ({DEFAULT_PORT}-{})",
        DEFAULT_PORT + 100
    ));
}

#[derive(Clone)]
struct SetupState {
    root: Arc<PathBuf>,
    engine_status: Arc<Mutex<String>>,
    workspace_status: Arc<Mutex<String>>,
    ui_config_status: Arc<Mutex<String>>,
}

fn begin_setup(status: &Arc<Mutex<String>>) -> bool {
    if let Ok(mut g) = status.lock() {
        if *g == "running" {
            return false;
        }
        *g = "running".into();
        return true;
    }
    false
}

fn finish_setup<T>(
    status: &Arc<Mutex<String>>,
    result: &Result<T, String>,
    done: impl Fn(&T) -> String,
) {
    if let Ok(mut g) = status.lock() {
        *g = match result {
            Ok(v) => format!("done:{}", done(v)),
            Err(e) => format!("error:{e}"),
        };
    }
}

fn setup_status_response(status: &Arc<Mutex<String>>) -> Response {
    let cur = status
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "idle".into());
    Json(serde_json::json!({ "status": cur })).into_response()
}

/// POST /api/setup-engine — エンジン ZIP をダウンロードして document root に展開する。
/// ローカル限定サーバーなので認証は持たない。進行状態は GET /api/setup-engine/status。
async fn setup_engine_handler(State(st): State<SetupState>) -> Response {
    if !begin_setup(&st.engine_status) {
        return (StatusCode::CONFLICT, "already running").into_response();
    }
    let st2 = st.clone();
    tokio::spawn(async move {
        let result = fetch_and_extract_engine(&st2.root).await;
        finish_setup(&st2.engine_status, &result, |n| n.to_string());
    });
    (StatusCode::ACCEPTED, "started").into_response()
}

async fn setup_engine_status(State(st): State<SetupState>) -> Response {
    setup_status_response(&st.engine_status)
}

/// POST /api/setup-developer-workspace — AI 開発ワークスペースを取得する。
/// 既存ファイルはユーザー編集保護のため上書きしない。
async fn setup_workspace_handler(State(st): State<SetupState>) -> Response {
    if !begin_setup(&st.workspace_status) {
        return (StatusCode::CONFLICT, "already running").into_response();
    }
    let st2 = st.clone();
    tokio::spawn(async move {
        let result = fetch_and_extract_workspace(&st2.root).await;
        finish_setup(&st2.workspace_status, &result, |n| n.to_string());
    });
    (StatusCode::ACCEPTED, "started").into_response()
}

async fn setup_workspace_status(State(st): State<SetupState>) -> Response {
    setup_status_response(&st.workspace_status)
}

/// POST /api/setup-ui-config — プロジェクトルート用 ui.config.sample.json を取得する。
/// 既存ファイルがある場合は上書きしない。
async fn setup_ui_config_handler(State(st): State<SetupState>) -> Response {
    if !begin_setup(&st.ui_config_status) {
        return (StatusCode::CONFLICT, "already running").into_response();
    }
    let st2 = st.clone();
    tokio::spawn(async move {
        let result = fetch_and_write_ui_config(&st2.root).await;
        finish_setup(&st2.ui_config_status, &result, |n| n.to_string());
    });
    (StatusCode::ACCEPTED, "started").into_response()
}

async fn setup_ui_config_status(State(st): State<SetupState>) -> Response {
    setup_status_response(&st.ui_config_status)
}

fn asset_download_response(bytes: Vec<u8>, content_type: &'static str, filename: &str) -> Response {
    let mut res = (StatusCode::OK, bytes).into_response();
    let headers = res.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    if let Ok(v) = HeaderValue::from_str(&format!("attachment; filename={filename}")) {
        headers.insert(header::CONTENT_DISPOSITION, v);
    }
    res
}

/// GET /api/setup-developer-workspace/download — 手動保存用 ZIP。
/// POST と同じく CDN 優先・exe 埋め込みフォールバックで取得する。
async fn download_workspace_asset_handler() -> Response {
    match download_bytes_or_embedded(
        &asset_url(
            "KASUGAI_DEVELOPER_WORKSPACE_ZIP_URL",
            DEVELOPER_WORKSPACE_ZIP_URL,
        ),
        EMBEDDED_DEVELOPER_WORKSPACE_ZIP,
    )
    .await
    {
        Ok(bytes) => {
            asset_download_response(bytes, "application/zip", "canvas-developer-workspace.zip")
        }
        Err(e) => (StatusCode::BAD_GATEWAY, e).into_response(),
    }
}

/// GET /api/setup-ui-config/download — 手動保存用 ui.config サンプル。
async fn download_ui_config_asset_handler() -> Response {
    match download_bytes_or_embedded(
        &asset_url("KASUGAI_UI_CONFIG_SAMPLE_URL", UI_CONFIG_SAMPLE_URL),
        EMBEDDED_UI_CONFIG_SAMPLE,
    )
    .await
    {
        Ok(bytes) => asset_download_response(bytes, "application/json", "ui.config.sample.json"),
        Err(e) => (StatusCode::BAD_GATEWAY, e).into_response(),
    }
}

fn asset_url(env_name: &str, default: &str) -> String {
    // 既定は公開 CDN。検証・ enterprise 配布では同一レイアウトの
    // ミラーを環境変数で指し替えられるようにする。
    std::env::var(env_name).unwrap_or_else(|_| default.to_string())
}

async fn download_bytes(url: &str) -> Result<Vec<u8>, String> {
    let client = reqwest::Client::builder()
        .user_agent("canvas-server")
        .build()
        .map_err(|e| e.to_string())?;
    let bytes = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("download failed: {e}"))?
        .error_for_status()
        .map_err(|e| format!("download status: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("download read: {e}"))?;
    Ok(bytes.to_vec())
}

/// 任意アセットの取得は公開 CDN を優先し、未取得時は exe 埋め込み版へ
/// フォールバックする。これにより CDN 同期前の export やオフライン環境でも、
/// ボタンが見えているのに常に失敗する状態を避ける。
async fn download_bytes_or_embedded(url: &str, embedded: &'static [u8]) -> Result<Vec<u8>, String> {
    match download_bytes(url).await {
        Ok(bytes) => Ok(bytes),
        Err(e) if embedded.is_empty() => Err(e),
        Err(_) => Ok(embedded.to_vec()),
    }
}

async fn fetch_and_extract_engine(root: &std::path::Path) -> Result<u64, String> {
    let bytes = download_bytes(&asset_url("KASUGAI_ENGINE_ZIP_URL", ENGINE_ZIP_URL)).await?;
    let len = bytes.len() as u64;
    let root = root.to_path_buf();
    // canvas-engine.zip にはエンジン単独利用向けの root index.html も入る。
    // export フォルダへ展開する際は、プロジェクト案内・AI workspace 案内を持つ
    // export 側 index.html を上書きしない。空フォルダでは従来どおり配置する。
    let preserve_root_index = root.join("index.html").exists();
    tokio::task::spawn_blocking(move || {
        extract_zip_entries(&bytes, &root, true, |name| {
            engine_zip_entry_allowed(preserve_root_index, name)
        })
        .map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(len)
}

fn engine_zip_entry_allowed(preserve_root_index: bool, name: &str) -> bool {
    !(preserve_root_index && name == "index.html")
}

async fn fetch_and_extract_workspace(root: &std::path::Path) -> Result<usize, String> {
    let bytes = download_bytes_or_embedded(
        &asset_url(
            "KASUGAI_DEVELOPER_WORKSPACE_ZIP_URL",
            DEVELOPER_WORKSPACE_ZIP_URL,
        ),
        EMBEDDED_DEVELOPER_WORKSPACE_ZIP,
    )
    .await?;
    let root = root.to_path_buf();
    tokio::task::spawn_blocking(move || {
        extract_zip_entries(&bytes, &root, false, workspace_path_allowed)
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn fetch_and_write_ui_config(root: &std::path::Path) -> Result<u64, String> {
    let out = root.join("ui.config.sample.json");
    if out.exists() {
        return Ok(0);
    }
    let bytes = download_bytes_or_embedded(
        &asset_url("KASUGAI_UI_CONFIG_SAMPLE_URL", UI_CONFIG_SAMPLE_URL),
        EMBEDDED_UI_CONFIG_SAMPLE,
    )
    .await?;
    let len = bytes.len() as u64;
    tokio::task::spawn_blocking(move || {
        if out.exists() {
            return Ok(());
        }
        std::fs::write(&out, &bytes).map_err(|e| format!("write {}: {e}", out.display()))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(len)
}

fn workspace_path_allowed(name: &str) -> bool {
    let n = name.trim_end_matches('/');
    n == "AGENTS.md" || n.starts_with(".agents/") || n == "canvas_data/plugins/README.md"
}

fn extract_zip_entries(
    bytes: &[u8],
    root: &std::path::Path,
    overwrite: bool,
    mut allow: impl FnMut(&str) -> bool,
) -> Result<usize, String> {
    use std::io::Read;
    let reader = std::io::Cursor::new(bytes);
    let mut zip = zip::ZipArchive::new(reader).map_err(|e| format!("zip open: {e}"))?;
    let mut written = 0usize;
    for i in 0..zip.len() {
        let mut file = zip.by_index(i).map_err(|e| format!("zip entry: {e}"))?;
        let name = match file.name() {
            Ok(n) => n.to_string(),
            Err(_) => continue,
        };
        if !allow(&name) {
            continue;
        }
        // zip slip 対策: 正規化して root 外を排除
        let mut out = root.to_path_buf();
        let mut safe = true;
        for part in std::path::Path::new(&name).components() {
            match part {
                std::path::Component::Normal(p) => out.push(p),
                std::path::Component::CurDir => {}
                _ => {
                    safe = false;
                    break;
                }
            }
        }
        if !safe {
            continue;
        }
        if name.ends_with('/') {
            std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        if out.exists() && !overwrite {
            continue;
        }
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut buf = Vec::with_capacity(file.size() as usize);
        file.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        std::fs::write(&out, &buf).map_err(|e| format!("write {}: {e}", out.display()))?;
        written += 1;
    }
    Ok(written)
}

fn build_app(root: PathBuf) -> Router {
    let st = SetupState {
        root: Arc::new(root.clone()),
        engine_status: Arc::new(Mutex::new("idle".to_string())),
        workspace_status: Arc::new(Mutex::new("idle".to_string())),
        ui_config_status: Arc::new(Mutex::new("idle".to_string())),
    };
    Router::new()
        .route(
            "/api/setup-engine",
            axum::routing::post(setup_engine_handler),
        )
        .route(
            "/api/setup-engine/status",
            axum::routing::get(setup_engine_status),
        )
        .route(
            "/api/setup-developer-workspace",
            axum::routing::post(setup_workspace_handler),
        )
        .route(
            "/api/setup-developer-workspace/status",
            axum::routing::get(setup_workspace_status),
        )
        .route(
            "/api/setup-developer-workspace/download",
            axum::routing::get(download_workspace_asset_handler),
        )
        .route(
            "/api/setup-ui-config",
            axum::routing::post(setup_ui_config_handler),
        )
        .route(
            "/api/setup-ui-config/status",
            axum::routing::get(setup_ui_config_status),
        )
        .route(
            "/api/setup-ui-config/download",
            axum::routing::get(download_ui_config_asset_handler),
        )
        .fallback_service(ServeDir::new(&root).append_index_html_on_directories(true))
        .layer(axum::middleware::from_fn(cors_middleware))
        .with_state(st)
}

/// サーバースレッドを起動し、bind 完了した実ポートを返す。
fn spawn_server(root: PathBuf, start_port: u16) -> u16 {
    let (tx, rx) = std::sync::mpsc::channel::<u16>();
    std::thread::spawn(move || {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(async move {
            let (listener, port) = bind_listener(start_port).await;
            let _ = tx.send(port);
            let app = build_app(root);
            let _ = axum::serve(listener, app).await;
        });
    });
    match rx.recv_timeout(std::time::Duration::from_secs(30)) {
        Ok(port) => port,
        Err(_) => fatal("サーバーが起動しませんでした"),
    }
}

/// 全ページに注入するカスタムタイトルバー。
/// ウィンドウはフレームレス(decorations off)で、initialization script が
/// タイトルバー(戻る/進む/リロード + ドラッグ移動 + 最小化/最大化/閉じる)
/// とリサイズ用ホットゾーンを各ページへ差し込む。
/// ウィンドウ操作は window.ipc.postMessage で Rust 側へ送り、
/// tao の drag_window / drag_resize_window 等で処理する
const NAV_INJECT_JS: &str = r#"
(function () {
  if (window.__kasugaiNavInjected) return;
  window.__kasugaiNavInjected = true;
  function ipc(msg) {
    try { window.ipc.postMessage(msg); } catch (e) {}
  }
  function install() {
    if (!document.body || document.getElementById('__kasugai_tb')) return;
    var st = document.createElement('style');
    st.textContent =
      // タイトルバー分だけコンテンツを下げる。transform を掛けると position:fixed
      // の要素も body を containing block にする仕様を利用し、全画面エンジンの
      // 固定 UI(コンパス等)まで含めてページ全体がバーの下に収まるようにする。
      // スクロールバーもバーの下から始まり、バーはページ内容を覆わない
      // (通常アプリのタイトルバーと同じ構造)。
      'html{overflow:hidden !important;height:100% !important;}' +
      'body{margin:0 !important;box-sizing:border-box;' +
      'transform:translateY(calc(34px + var(--tb-inset,0px)));' +
      'height:calc(100% - 34px - var(--tb-inset,0px)) !important;overflow:auto !important;}' +
      '#__kasugai_tb{position:fixed;top:0;left:0;right:0;height:calc(34px + var(--tb-inset,0px));' +
      'padding-top:var(--tb-inset,0px);box-sizing:border-box;z-index:2147483647;' +
      'display:flex;align-items:stretch;background:#20293b;color:#e8edf4;' +
      'font-family:system-ui,"Segoe UI","Yu Gothic",sans-serif;user-select:none;}' +
      '#__kasugai_tb .tb-btn{border:0;background:transparent;color:#e8edf4;width:40px;' +
      'font-size:15px;cursor:pointer;padding:0;line-height:1;display:flex;align-items:center;justify-content:center;}' +
      '#__kasugai_tb .tb-btn:hover{background:rgba(255,255,255,.14);}' +
      '#__kasugai_tb .tb-close:hover{background:#e81123;color:#fff;}' +
      '#__kasugai_tb .tb-title{flex:1;display:flex;align-items:center;padding:0 8px;' +
      'font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}' +
      '#__kasugai_tb .tb-spacer{width:6px;}';
    document.head.appendChild(st);

    var bar = document.createElement('div');
    bar.id = '__kasugai_tb';
    function btn(label, title, fn) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tb-btn';
      b.textContent = label;
      b.title = title;
      b.addEventListener('mousedown', function (e) { e.stopPropagation(); });
      b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
      bar.appendChild(b);
      return b;
    }
    btn('◀', '戻る', function () { history.back(); });
    btn('▶', '進む', function () { history.forward(); });
    btn('⟳', 'リロード', function () { location.reload(); });
    var title = document.createElement('div');
    title.className = 'tb-title';
    title.textContent = document.title || '';
    bar.appendChild(title);
    // タイトル変更(ページ遷移後の再反映)に備えて少し遅れて再設定する
    setTimeout(function () { title.textContent = document.title || ''; }, 300);
    btn('─', '最小化', function () { ipc('minimize'); });
    btn('▢', '最大化/元に戻す', function () { ipc('maximize-toggle'); });
    var closeBtn = btn('✕', '閉じる', function () { ipc('close'); });
    closeBtn.classList.add('tb-close');

    // バー本体のドラッグでウィンドウ移動、ダブルクリックで最大化切替
    bar.addEventListener('mousedown', function (e) {
      if (e.button === 0 && e.target.closest('.tb-btn') == null) ipc('drag');
    });
    bar.addEventListener('dblclick', function (e) {
      if (e.target.closest('.tb-btn') == null) ipc('maximize-toggle');
    });
    document.documentElement.appendChild(bar);

    // フレームレスなので端・角のホットゾーンからリサイズを開始する
    var Z = 6;
    var zones = [
      ['n', 'top:0;left:8px;right:8px;height:' + Z + 'px;cursor:n-resize;'],
      ['s', 'bottom:0;left:8px;right:8px;height:' + Z + 'px;cursor:s-resize;'],
      ['w', 'left:0;top:8px;bottom:8px;width:' + Z + 'px;cursor:w-resize;'],
      ['e', 'right:0;top:8px;bottom:8px;width:' + Z + 'px;cursor:e-resize;'],
      ['nw', 'top:0;left:0;width:10px;height:10px;cursor:nw-resize;'],
      ['ne', 'top:0;right:0;width:10px;height:10px;cursor:ne-resize;'],
      ['sw', 'bottom:0;left:0;width:10px;height:10px;cursor:sw-resize;'],
      ['se', 'bottom:0;right:0;width:10px;height:10px;cursor:se-resize;']
    ];
    zones.forEach(function (z) {
      var d = document.createElement('div');
      d.style.cssText = 'position:fixed;z-index:2147483646;' + z[1] + 'background:transparent;';
      d.addEventListener('mousedown', function (e) {
        if (e.button === 0) { e.preventDefault(); ipc('resize:' + z[0]); }
      });
      document.documentElement.appendChild(d);
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install);
  } else { install(); }
})();
"#;

fn open_webview_window(port: u16, title: &str) {
    use tao::event::{Event, WindowEvent};
    use tao::event_loop::{ControlFlow, EventLoop};
    use tao::window::WindowBuilder;
    use wry::{WebContext, WebViewBuilder};

    let event_loop = EventLoop::new();
    // フレームレス: タイトルバーは NAV_INJECT_JS がページ内に描画し、
    // ドラッグ移動・ボタン操作は IPC でこのウィンドウへ返す
    let window = match WindowBuilder::new()
        .with_title(title)
        .with_decorations(false)
        .with_inner_size(tao::dpi::LogicalSize::new(1280.0, 850.0))
        .build(&event_loop)
    {
        Ok(w) => w,
        Err(e) => fatal(&format!("ウィンドウを作成できませんでした: {e}")),
    };
    #[cfg(target_os = "windows")]
    {
        use tao::platform::windows::WindowExtWindows;
        window.set_undecorated_shadow(true);
    }
    let window = std::sync::Arc::new(window);

    // WebView2 のユーザーデータは %LOCALAPPDATA% 配下に置く
    let data_dir = std::env::var("LOCALAPPDATA")
        .map(|d| {
            PathBuf::from(d)
                .join("kasugai_canvas_server")
                .join("webview2")
        })
        .unwrap_or_else(|_| std::env::temp_dir().join("kasugai_canvas_server_webview2"));
    let mut web_context = WebContext::new(Some(data_dir));

    let url = format!("http://127.0.0.1:{port}/");
    // 注入タイトルバーからのウィンドウ操作(drag/resize/min/max/close)を処理する
    let window_ipc = std::sync::Arc::clone(&window);
    let webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_url(&url)
        .with_initialization_script(NAV_INJECT_JS)
        // ホスト版 CDN エンジン(公開 https)から 127.0.0.1 のこのサーバーへの
        // fetch は Chrome の Local Network Access 権限が必要。
        // WebView2 は PermissionRequested をハンドルしないとサイレント拒否
        // されるため明示的に許可する。現行 SDK の COREWEBVIEW2_PERMISSION_KIND
        // に LOCAL_NETWORK_ACCESS が無く wry は PermissionKind::Other へ
        // 流すので Other を許可対象にする(canvas-server はローカルデータを
        // エンジンへ配信する専用サーバーであり、この経路自体が用途)。
        .with_permission_handler(|kind| match kind {
            wry::PermissionKind::Other => wry::PermissionResponse::Allow,
            _ => wry::PermissionResponse::Default,
        })
        // target="_blank" (ホスト版CDNリンク等) はフレームレスの WebView2 内に
        // 新ウィンドウを作らず、既定ブラウザへ引き渡す。ハンドラ未設定だと
        // クリックが無反応になる。
        .with_new_window_req_handler(|url, _features| {
            if url.starts_with("http://") || url.starts_with("https://") {
                let _ = opener::open(&url);
            }
            wry::NewWindowResponse::Deny
        })
        .with_ipc_handler(move |req| {
            use tao::window::ResizeDirection;
            let msg = req.body().as_str();
            let w = &*window_ipc;
            match msg {
                "drag" => {
                    let _ = w.drag_window();
                }
                "minimize" => w.set_minimized(true),
                "maximize-toggle" => w.set_maximized(!w.is_maximized()),
                "close" => std::process::exit(0),
                _ => {
                    if let Some(dir) = msg.strip_prefix("resize:") {
                        let dir = match dir {
                            "n" => Some(ResizeDirection::North),
                            "s" => Some(ResizeDirection::South),
                            "w" => Some(ResizeDirection::West),
                            "e" => Some(ResizeDirection::East),
                            "nw" => Some(ResizeDirection::NorthWest),
                            "ne" => Some(ResizeDirection::NorthEast),
                            "sw" => Some(ResizeDirection::SouthWest),
                            "se" => Some(ResizeDirection::SouthEast),
                            _ => None,
                        };
                        if let Some(dir) = dir {
                            let _ = w.drag_resize_window(dir);
                        }
                    }
                }
            }
        })
        .build(&*window)
        .unwrap_or_else(|e| {
            fatal(&format!(
                "WebView2 の起動に失敗しました: {e}\n\nWebView2 Runtime (Evergreen) をインストールしてください。\n(サーバーは http://127.0.0.1:{port}/ で起動済みですが終了します)"
            ));
        });
    let webview = std::sync::Arc::new(webview);

    // フレームレス最大化では不可視リサイズボーダー分(約8px×DPI)が画面上端
    // からはみ出し、注入タイトルバーの上部がクリップされる。実際のはみ出し
    // 量(outer_position の負の Y)を CSS px に換算し --tb-inset へ反映して、
    // タイトルバーのパディングで正確に補正する。
    fn push_tb_inset(window: &tao::window::Window, webview: &wry::WebView) {
        let inset = if window.is_maximized() {
            match window.outer_position() {
                Ok(pos) if pos.y < 0 => (-pos.y) as f64 / window.scale_factor(),
                _ => 0.0,
            }
        } else {
            0.0
        };
        let js = format!(
            "document.documentElement.style.setProperty('--tb-inset','{inset:.1}px');void 0"
        );
        let _ = webview.evaluate_script(&js);
    }

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                // ウィンドウを閉じたらサーバースレッドごと終了しポートを解放する
                std::process::exit(0);
            }
            Event::WindowEvent {
                event: WindowEvent::Resized(_),
                ..
            } => {
                push_tb_inset(&window, &webview);
            }
            _ => {}
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn make_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let cursor = std::io::Cursor::new(Vec::new());
        let mut writer = zip::ZipWriter::new(cursor);
        let options = zip::write::SimpleFileOptions::default();
        for (name, data) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(data).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    fn temp_test_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("canvas-server-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn textual_content_types_get_utf8_charset() {
        let mut res = Response::new(Body::empty());
        res.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/markdown"),
        );
        add_utf8_charset_for_text(&mut res);
        assert_eq!(
            res.headers()[header::CONTENT_TYPE],
            "text/markdown; charset=utf-8"
        );
    }

    #[test]
    fn utf8_charset_is_not_duplicated_or_added_to_binary() {
        let mut text = Response::new(Body::empty());
        text.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/plain; charset=shift_jis"),
        );
        add_utf8_charset_for_text(&mut text);
        assert_eq!(
            text.headers()[header::CONTENT_TYPE],
            "text/plain; charset=shift_jis"
        );

        let mut binary = Response::new(Body::empty());
        binary.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/zip"),
        );
        add_utf8_charset_for_text(&mut binary);
        assert_eq!(binary.headers()[header::CONTENT_TYPE], "application/zip");
    }

    #[test]
    fn workspace_extract_is_whitelisted_and_does_not_overwrite() {
        let root = temp_test_dir("workspace");
        std::fs::write(root.join("AGENTS.md"), b"user edited").unwrap();
        let bytes = make_zip(&[
            ("AGENTS.md", b"template"),
            ("index.html", b"must not be written"),
            ("canvas_data/plugins/README.md", b"plugins"),
        ]);
        let written = extract_zip_entries(&bytes, &root, false, workspace_path_allowed).unwrap();
        assert_eq!(written, 1);
        assert_eq!(
            std::fs::read(root.join("AGENTS.md")).unwrap(),
            b"user edited"
        );
        assert!(!root.join("index.html").exists());
        assert_eq!(
            std::fs::read(root.join("canvas_data/plugins/README.md")).unwrap(),
            b"plugins"
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn engine_extract_preserves_existing_export_root_index() {
        let root = temp_test_dir("engine-preserve-index");
        std::fs::write(root.join("index.html"), b"export launcher").unwrap();
        let bytes = make_zip(&[
            ("index.html", b"engine portal"),
            ("cesium/index.html", b"engine"),
        ]);
        let written = extract_zip_entries(&bytes, &root, true, |name| {
            engine_zip_entry_allowed(true, name)
        })
        .unwrap();
        assert_eq!(written, 1);
        assert_eq!(
            std::fs::read(root.join("index.html")).unwrap(),
            b"export launcher"
        );
        assert_eq!(
            std::fs::read(root.join("cesium/index.html")).unwrap(),
            b"engine"
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn engine_extract_installs_root_index_in_empty_folder() {
        let root = temp_test_dir("engine-empty-index");
        let bytes = make_zip(&[
            ("index.html", b"engine portal"),
            ("cesium/index.html", b"engine"),
        ]);
        let written = extract_zip_entries(&bytes, &root, true, |name| {
            engine_zip_entry_allowed(false, name)
        })
        .unwrap();
        assert_eq!(written, 2);
        assert_eq!(
            std::fs::read(root.join("index.html")).unwrap(),
            b"engine portal"
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn zip_extract_rejects_traversal() {
        let root = temp_test_dir("traversal");
        let bytes = make_zip(&[("../evil.txt", b"evil"), ("AGENTS.md", b"ok")]);
        let written = extract_zip_entries(&bytes, &root, false, workspace_path_allowed).unwrap();
        assert_eq!(written, 1);
        assert!(root.join("AGENTS.md").exists());
        assert!(!root.parent().unwrap().join("evil.txt").exists());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn embedded_workspace_zip_is_complete_and_extractable() {
        let root = temp_test_dir("embedded-workspace");
        let written = extract_zip_entries(
            EMBEDDED_DEVELOPER_WORKSPACE_ZIP,
            &root,
            false,
            workspace_path_allowed,
        )
        .unwrap();
        assert_eq!(written, 7);
        assert!(root.join("AGENTS.md").is_file());
        assert!(root.join(".agents/manifest.json").is_file());
        assert!(root.join(".agents/kasugai-template-state.json").is_file());
        assert!(root.join("canvas_data/plugins/README.md").is_file());
        let state_text =
            std::fs::read_to_string(root.join(".agents/kasugai-template-state.json")).unwrap();
        let state: serde_json::Value = serde_json::from_str(&state_text).unwrap();
        assert_eq!(state["name"], "kasugai-canvas-developer-workspace");
        assert!(state["files"]["canvas_data/plugins/README.md"].is_string());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn embedded_ui_config_sample_is_export_specific() {
        let text = std::str::from_utf8(EMBEDDED_UI_CONFIG_SAMPLE).unwrap();
        assert!(text.contains(".kasc と同じ場所"));
        assert!(text.contains("file:// 直開きでは読み込めません"));
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let opt = |name: &str| -> Option<String> {
        args.iter()
            .position(|a| a == name)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    let root = opt("--root")
        .map(PathBuf::from)
        .unwrap_or_else(exe_dir)
        .canonicalize()
        .unwrap_or_else(|_| exe_dir());
    let port: u16 = opt("--port")
        .and_then(|p| p.parse().ok())
        .unwrap_or(DEFAULT_PORT);
    let headless = args.iter().any(|a| a == "--headless");

    if !root.is_dir() {
        fatal(&format!(
            "document root が見つかりません: {}",
            root.display()
        ));
    }

    if headless {
        // GUI なしのサーバーのみ(上級者向け)。Ctrl+C / プロセス終了まで動く
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(async move {
            let (listener, port) = bind_listener(port).await;
            println!("canvas-server: http://127.0.0.1:{port}/");
            println!("canvas-server: root = {}", root.display());
            let app = build_app(root);
            let _ = axum::serve(listener, app).await;
        });
        return;
    }

    let title = format!(
        "KASUGAI Canvas Server — {}",
        root.file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| root.display().to_string())
    );
    let port = spawn_server(root, port);
    open_webview_window(port, &title);
    // open_webview_window はイベントループのため戻らない
}
