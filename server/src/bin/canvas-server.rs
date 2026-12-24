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
use axum::http::{header, HeaderValue, Method, Request, StatusCode};
use axum::middleware::Next;
use axum::response::Response;
use axum::Router;
use std::path::PathBuf;
use tokio::net::TcpListener;
use tower_http::services::ServeDir;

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

fn build_app(root: PathBuf) -> Router {
    Router::new()
        .fallback_service(ServeDir::new(&root).append_index_html_on_directories(true))
        .layer(axum::middleware::from_fn(cors_middleware))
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
