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

async fn cors_middleware(req: Request<Body>, next: Next) -> Response {
    if req.method() == Method::OPTIONS {
        let mut res = Response::new(Body::empty());
        *res.status_mut() = StatusCode::NO_CONTENT;
        add_cors_headers(&mut res);
        return res;
    }
    let mut res = next.run(req).await;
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
    let title: Vec<u16> = OsStr::new("canvas-server").encode_wide().chain(Some(0)).collect();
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
    status: Arc<Mutex<String>>,
}

/// POST /api/setup-engine — エンジン ZIP をダウンロードして document root に展開する。
/// ローカル限定サーバーなので認証は持たない。進行状態は GET /api/setup-engine/status。
async fn setup_engine_handler(State(st): State<SetupState>) -> Response {
    {
        let cur = st.status.lock().map(|g| g.clone()).unwrap_or_default();
        if cur == "running" {
            return (StatusCode::CONFLICT, "already running").into_response();
        }
    }
    if let Ok(mut g) = st.status.lock() {
        *g = "running".into();
    }
    let st2 = st.clone();
    tokio::spawn(async move {
        let result = fetch_and_extract_engine(&st2.root).await;
        if let Ok(mut g) = st2.status.lock() {
            *g = match &result {
                Ok(n) => format!("done:{n}"),
                Err(e) => format!("error:{e}"),
            };
        }
    });
    (StatusCode::ACCEPTED, "started").into_response()
}

async fn setup_engine_status(State(st): State<SetupState>) -> Response {
    let cur = st.status.lock().map(|g| g.clone()).unwrap_or_else(|_| "idle".into());
    Json(serde_json::json!({ "status": cur })).into_response()
}

async fn fetch_and_extract_engine(root: &std::path::Path) -> Result<u64, String> {
    let client = reqwest::Client::builder()
        .user_agent("canvas-server")
        .build()
        .map_err(|e| e.to_string())?;
    let bytes = client
        .get(ENGINE_ZIP_URL)
        .send()
        .await
        .map_err(|e| format!("download failed: {e}"))?
        .error_for_status()
        .map_err(|e| format!("download status: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("download read: {e}"))?;
    let len = bytes.len() as u64;
    let root = root.to_path_buf();
    tokio::task::spawn_blocking(move || extract_engine_zip(&bytes, &root))
        .await
        .map_err(|e| e.to_string())??;
    Ok(len)
}

fn extract_engine_zip(bytes: &[u8], root: &std::path::Path) -> Result<(), String> {
    use std::io::Read;
    let reader = std::io::Cursor::new(bytes);
    let mut zip = zip::ZipArchive::new(reader).map_err(|e| format!("zip open: {e}"))?;
    for i in 0..zip.len() {
        let mut file = zip.by_index(i).map_err(|e| format!("zip entry: {e}"))?;
        let name = match file.name() {
            Ok(n) => n.to_string(),
            Err(_) => continue,
        };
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
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut buf = Vec::with_capacity(file.size() as usize);
        file.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        std::fs::write(&out, &buf).map_err(|e| format!("write {}: {e}", out.display()))?;
    }
    Ok(())
}

fn build_app(root: PathBuf) -> Router {
    let st = SetupState {
        root: Arc::new(root.clone()),
        status: Arc::new(Mutex::new("idle".to_string())),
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

/// 全ページに注入するナビゲーションバー(戻る/進む/リロード)。
/// WebView2 にはブラウザ chrome が無いため、initialization script で
/// 小さなフローティングボタンを各ページへ差し込む
const NAV_INJECT_JS: &str = r#"
(function () {
  if (window.__kasugaiNavInjected) return;
  window.__kasugaiNavInjected = true;
  function install() {
    if (!document.body || document.getElementById('__kasugai_nav')) return;
    var bar = document.createElement('div');
    bar.id = '__kasugai_nav';
    bar.style.cssText = 'position:fixed;top:6px;left:6px;z-index:2147483647;display:flex;gap:2px;' +
      'background:rgba(255,255,255,.88);border:1px solid rgba(0,0,0,.18);border-radius:6px;' +
      'padding:2px;box-shadow:0 1px 4px rgba(0,0,0,.18);opacity:.55;transition:opacity .15s;font-family:system-ui,sans-serif;';
    bar.onmouseenter = function () { bar.style.opacity = '1'; };
    bar.onmouseleave = function () { bar.style.opacity = '.55'; };
    function btn(label, title, fn) {
      var b = document.createElement('button');
      b.textContent = label; b.title = title;
      b.style.cssText = 'border:0;background:transparent;font-size:15px;width:26px;height:24px;' +
        'cursor:pointer;border-radius:4px;line-height:1;padding:0;color:#1d2b35;';
      b.onclick = function (e) { e.stopPropagation(); fn(); };
      bar.appendChild(b);
    }
    btn('◀', '戻る', function () { history.back(); });
    btn('▶', '進む', function () { history.forward(); });
    btn('⟳', 'リロード', function () { location.reload(); });
    document.body.appendChild(bar);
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
    let window = match WindowBuilder::new()
        .with_title(title)
        .with_inner_size(tao::dpi::LogicalSize::new(1280.0, 850.0))
        .build(&event_loop)
    {
        Ok(w) => w,
        Err(e) => fatal(&format!("ウィンドウを作成できませんでした: {e}")),
    };

    // WebView2 のユーザーデータは %LOCALAPPDATA% 配下に置く
    let data_dir = std::env::var("LOCALAPPDATA")
        .map(|d| PathBuf::from(d).join("kasugai_canvas_server").join("webview2"))
        .unwrap_or_else(|_| std::env::temp_dir().join("kasugai_canvas_server_webview2"));
    let mut web_context = WebContext::new(Some(data_dir));

    let url = format!("http://127.0.0.1:{port}/");
    let _webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_url(&url)
        .with_initialization_script(NAV_INJECT_JS)
        .build(&window)
        .unwrap_or_else(|e| {
            fatal(&format!(
                "WebView2 の起動に失敗しました: {e}\n\nWebView2 Runtime (Evergreen) をインストールしてください。\n(サーバーは http://127.0.0.1:{port}/ で起動済みですが終了します)"
            ));
        });

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            // ウィンドウを閉じたらサーバースレッドごと終了しポートを解放する
            std::process::exit(0);
        }
    });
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
