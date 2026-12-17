#!/usr/bin/env python3
"""Build bridge-hub 配布物（runtime + 1クリックインストーラー）。

Rust 製 bridge-hub.exe はサーバー本体だけを持ち、自己コピー・自動起動登録・
他プロセス停止は行わない。ユーザー向けの導入は NSIS 製 bridge-hub-setup.exe
が担い、ファイル配置・Startup ショートカット・kasugai-bridge: 登録・初回起動を
1回の実行で行う。署名なし配布で誤検知されやすい self-install 型 exe を避ける
ための構成。

出力（web/download/）:
  bridge-hub.exe          … アプリ同梱/更新用の runtime（CDN では publish 時に除外）
  bridge-hub-setup.exe    … ユーザー向け1クリックインストーラー
  bridge-hub-setup.zip    … ブラウザの exe 直接 DL 警告を避ける fallback
  bridge-hub.version.json … runtime 実測バージョン

usage:
    python tools/build_bridge_zip.py [出力setup zipパス] [--no-build]
"""

import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
import zipfile

REPO_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_DIR = os.path.join(REPO_DIR, 'server')
INSTALLER_DIR = os.path.join(REPO_DIR, 'installer')
EXE = os.path.join(SERVER_DIR, 'target', 'release', 'bridge-hub.exe')
DOWNLOAD_DIR = os.path.join(REPO_DIR, 'web', 'download')
DEFAULT_OUT = os.path.join(DOWNLOAD_DIR, 'bridge-hub-setup.zip')
SETUP_EXE = os.path.join(DOWNLOAD_DIR, 'bridge-hub-setup.exe')
RUNTIME_EXE = os.path.join(DOWNLOAD_DIR, 'bridge-hub.exe')
LEGACY_RUNTIME_ZIP = os.path.join(DOWNLOAD_DIR, 'bridge-hub.zip')
NSI_SCRIPT = os.path.join(INSTALLER_DIR, 'bridge_hub.nsi')


def _query_exe_version(exe):
    """exe を一時ポートで --serve 起動し、/health の version を取得する。"""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = dict(os.environ, BRIDGE_HUB_PORT=str(port))
    proc = subprocess.Popen(
        [exe, "--serve"], env=env,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            try:
                with urllib.request.urlopen(
                        'http://127.0.0.1:{0}/health'.format(port), timeout=1) as r:
                    version = json.loads(r.read().decode('utf-8')).get('version')
                    if version:
                        return version
            except Exception:
                time.sleep(0.3)
        raise RuntimeError(
            'bridge-hub.exe の /health から version を取得できませんでした: {0}'.format(exe))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def _makensis():
    exe = shutil.which('makensis') or shutil.which('makensis.exe')
    if exe:
        return exe
    for candidate in (
        r'C:\Program Files\NSIS\makensis.exe',
        r'C:\Program Files (x86)\NSIS\makensis.exe',
    ):
        if os.path.isfile(candidate):
            return candidate
    raise FileNotFoundError('makensis が見つかりません。NSIS をインストールしてください')


def _build_setup_exe(version):
    os.makedirs(DOWNLOAD_DIR, exist_ok=True)
    if os.path.exists(SETUP_EXE):
        os.remove(SETUP_EXE)
    cmd = [
        _makensis(),
        '-DBRIDGE_VERSION={0}'.format(version),
        '-DBRIDGE_EXE={0}'.format(os.path.abspath(EXE)),
        '-DBRIDGE_SETUP_OUT={0}'.format(os.path.abspath(SETUP_EXE)),
        os.path.abspath(NSI_SCRIPT),
    ]
    subprocess.run(cmd, cwd=INSTALLER_DIR, check=True)
    if not os.path.isfile(SETUP_EXE) or os.path.getsize(SETUP_EXE) == 0:
        raise FileNotFoundError('bridge-hub-setup.exe が生成されませんでした: {0}'.format(SETUP_EXE))
    print('built: {0}'.format(SETUP_EXE))


def build(out=DEFAULT_OUT, cargo=True):
    if cargo:
        subprocess.run(
            ['cargo', 'build', '--release', '--bin', 'bridge-hub'],
            cwd=SERVER_DIR, check=True)
    if not os.path.isfile(EXE):
        raise FileNotFoundError(
            'bridge-hub.exe not found: {0} '
            '(cargo build --release --bin bridge-hub)'.format(EXE))

    version = _query_exe_version(EXE)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    os.makedirs(DOWNLOAD_DIR, exist_ok=True)

    shutil.copyfile(EXE, RUNTIME_EXE)
    print('built: {0}'.format(RUNTIME_EXE))

    _build_setup_exe(version)

    # exe 直接 DL をブラウザが警告する環境向け fallback。中身は setup exe 1つだけ
    if os.path.exists(out):
        os.remove(out)
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.write(SETUP_EXE, 'bridge-hub-setup.exe')
    print('built: {0}'.format(out))

    # 旧 self-install 型 runtime zip は生成しない。残っていると CDN mirror に
    # 載ってしまうため、本スクリプトが管理する生成物として除去する
    if os.path.exists(LEGACY_RUNTIME_ZIP):
        os.remove(LEGACY_RUNTIME_ZIP)
        print('removed legacy artifact: {0}'.format(LEGACY_RUNTIME_ZIP))

    sidecar = os.path.join(DOWNLOAD_DIR, 'bridge-hub.version.json')
    with open(sidecar, 'w', encoding='utf-8') as f:
        json.dump({
            'version': version,
            'runtime': 'bridge-hub.exe',
            'setup': 'bridge-hub-setup.exe',
            'setupZip': os.path.basename(out),
        }, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print('built: {0} (version {1})'.format(sidecar, version))
    return out


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    build(
        os.path.abspath(args[0]) if args else DEFAULT_OUT,
        cargo='--no-build' not in sys.argv,
    )
