//! canvas-server.exe — geo_webview エクスポート用のシンプルな静的 Web サーバー。
//!
//! - EXE のあるフォルダ(または --root 指定先)を document root として配信
//! - ディレクトリは index.html を既定表示
//! - byte Range / HEAD / OPTIONS / CORS(全開放) / Private Network Access 対応
//!   (tower-http ServeDir が Range・HEAD を処理する)
//! - 起動時にブラウザで index ページを開く(--no-browser で抑制)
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

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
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
    let mut port: u16 = opt("--port")
        .and_then(|p| p.parse().ok())
        .unwrap_or(DEFAULT_PORT);
    let open_browser = !args.iter().any(|a| a == "--no-browser");

    if !root.is_dir() {
        eprintln!("canvas-server: document root が見つかりません: {}", root.display());
        std::process::exit(1);
    }

    // 既定ポートが使用中なら連番で空きを探す(最大 +100)
    let listener = {
        let mut found = None;
        for _ in 0..=100 {
            match TcpListener::bind(("127.0.0.1", port)).await {
                Ok(l) => {
                    found = Some(l);
                    break;
                }
                Err(_) => port = port.saturating_add(1),
            }
        }
        match found {
            Some(l) => l,
            None => {
                eprintln!("canvas-server: 利用可能なポートがありません ({DEFAULT_PORT}-{})", DEFAULT_PORT + 100);
                std::process::exit(1);
            }
        }
    };

    let app = Router::new()
        .fallback_service(ServeDir::new(&root).append_index_html_on_directories(true))
        .layer(axum::middleware::from_fn(cors_middleware));

    let url = format!("http://127.0.0.1:{port}/");
    println!("canvas-server: {url}");
    println!("canvas-server: root = {}", root.display());
    println!("canvas-server: 終了するにはこのウィンドウを閉じるか Ctrl+C を押してください");

    if open_browser {
        let u = url.clone();
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            let _ = opener::open(u);
        });
    }

    axum::serve(listener, app).await?;
    Ok(())
}
