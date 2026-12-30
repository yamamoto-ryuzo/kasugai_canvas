#![cfg_attr(windows, windows_subsystem = "windows")]
// KASUGAI Canvas ブリッジハブ — 唯一の常駐ハブ（Rust 実装・Node.js 不要）。
// ブリッジ系プロバイダ（copilot / devin / antigravity / acp）を使うための常駐
// プロセスで、アプリ版・ブラウザ WebGIS（CDN・静的配信）のどちらからもこの1本を共有する。
//
// 本 exe はウイルス誤検知を避けるため「サーバー本体」に限定する。
// 自己コピー・自動起動登録・他プロセス停止は行わず、インストール/自動起動/
// カスタムプロトコル登録は NSIS 製 bridge-hub-setup.exe が担う。
//
// 起動:
//   bridge-hub.exe            ハブ起動（既定 127.0.0.1:8511）
//   bridge-hub.exe --serve    同上（インストーラー・Startup ショートカット用）
//   bridge-hub.exe --shutdown 起動中ハブへ graceful shutdown を要求
//   bridge-hub.exe --setup …  ブリッジ用 CLI の導入状況確認・明示インストール
//   BRIDGE_HUB_PORT=<port>    待受ポート指定
//
// インストール/アンインストール:
//   bridge-hub-setup.exe / そのアンインストーラーが行う。
//   --install / --uninstall は廃止済み。
use kasugai_canvas::bridge::{self, BridgeState};
use std::process::ExitCode;
use std::sync::Arc;
use tokio::net::TcpListener;

const DEFAULT_PORT: u16 = 8511;

fn hub_port() -> u16 {
    std::env::var("BRIDGE_HUB_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(DEFAULT_PORT)
}

// GUI subsystem ビルドでも端末から実行された場合は親コンソールへ出力を戻す。
// 常駐起動（Startup / インストーラー / カスタムプロトコル）では接続先がなく false になる
#[cfg(windows)]
fn attach_parent_console() -> bool {
    use std::os::windows::io::IntoRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::Console::{
        AttachConsole, GetStdHandle, SetStdHandle, ATTACH_PARENT_PROCESS, STD_ERROR_HANDLE,
        STD_INPUT_HANDLE, STD_OUTPUT_HANDLE,
    };
    unsafe {
        if AttachConsole(ATTACH_PARENT_PROCESS).is_err() {
            return false;
        }
        if GetStdHandle(STD_INPUT_HANDLE)
            .map(|h| h.is_invalid() || h.0.is_null())
            .unwrap_or(true)
        {
            if let Ok(f) = std::fs::OpenOptions::new().read(true).open("CONIN$") {
                let _ = SetStdHandle(STD_INPUT_HANDLE, HANDLE(f.into_raw_handle()));
            }
        }
        for h in [STD_OUTPUT_HANDLE, STD_ERROR_HANDLE] {
            if GetStdHandle(h)
                .map(|h| h.is_invalid() || h.0.is_null())
                .unwrap_or(true)
            {
                if let Ok(f) = std::fs::OpenOptions::new().write(true).open("CONOUT$") {
                    let _ = SetStdHandle(h, HANDLE(f.into_raw_handle()));
                }
            }
        }
        true
    }
}

fn usage() {
    println!(
        "KASUGAI Canvas bridge-hub {version}\n\
         usage:\n\
           bridge-hub.exe [--serve]       ハブを起動（既定 127.0.0.1:8511）\n\
           bridge-hub.exe --shutdown      起動中ハブを停止\n\
           bridge-hub.exe --setup TARGET  CLI 導入状況確認/明示インストール\n\
                                          TARGET: status|all|copilot|devin|antigravity|duckdb\n\
         environment:\n\
           BRIDGE_HUB_PORT=<port>         待受ポート\n\
         install:\n\
           bridge-hub-setup.exe がファイル配置・自動起動・kasugai-bridge: 登録を行う",
        version = env!("CARGO_PKG_VERSION")
    );
}

async fn shutdown_running_hub(port: u16) -> ExitCode {
    let url = format!("http://127.0.0.1:{port}/shutdown");
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(3))
        .build();
    let Ok(client) = client else {
        eprintln!("bridge-hub: HTTP クライアントを初期化できません");
        return ExitCode::FAILURE;
    };
    match client.post(url).send().await {
        Ok(resp) if resp.status().is_success() => {
            println!("bridge-hub: 停止要求を受け付けました");
            ExitCode::SUCCESS
        }
        Ok(resp) => {
            eprintln!(
                "bridge-hub: 停止要求が拒否されました: HTTP {}",
                resp.status()
            );
            ExitCode::FAILURE
        }
        Err(e) if e.is_connect() => {
            println!("bridge-hub: 起動中ハブはありません");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("bridge-hub: 停止要求に失敗しました: {e}");
            ExitCode::FAILURE
        }
    }
}

async fn serve() -> ExitCode {
    let port = hub_port();
    let listener = match TcpListener::bind(("127.0.0.1", port)).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!(
                "bridge-hub: 127.0.0.1:{port} を待受できません: {e}\n\
                 既存ハブまたは別プロセスが使用中です。起動中ハブの停止は bridge-hub.exe --shutdown"
            );
            return ExitCode::FAILURE;
        }
    };
    let state = Arc::new(BridgeState::new(port));
    println!("bridge-hub: http://127.0.0.1:{port}/health で待受します");
    bridge::serve(state.clone(), listener).await;
    state.shutdown().await;
    ExitCode::SUCCESS
}

#[tokio::main]
async fn main() -> ExitCode {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    #[cfg(windows)]
    {
        if !argv.is_empty() {
            let _ = attach_parent_console();
        }
    }

    if argv.iter().any(|a| a == "--help" || a == "-h" || a == "/?") {
        usage();
        return ExitCode::SUCCESS;
    }
    if argv.iter().any(|a| a == "--install" || a == "--uninstall") {
        eprintln!(
            "bridge-hub: --install/--uninstall は廃止されました。\n\
             インストール/アンインストールは bridge-hub-setup.exe とそのアンインストーラーが行います"
        );
        return ExitCode::FAILURE;
    }
    if let Some(pos) = argv.iter().position(|a| a == "--setup") {
        let target = argv.get(pos + 1).map(|s| s.as_str()).unwrap_or("status");
        return bridge::setup::cli_main(target).await;
    }
    if argv.iter().any(|a| a == "--shutdown") {
        return shutdown_running_hub(hub_port()).await;
    }

    // --serve 明示・引数なし・カスタムプロトコル URL 付き起動はすべてサーバーとして扱う。
    serve().await
}
