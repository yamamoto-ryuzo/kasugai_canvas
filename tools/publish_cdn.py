#!/usr/bin/env python3
"""KASUGAI Canvas CDN publisher (kasugai-canvas-web).

kasugai_canvas の web/ を CDN リポジトリ(kasugai-canvas-web)の
ステージへ同期する。web/ は相対パス構成済みのため単純コピーでよい
(旧来のルート絶対参照書き換えは不要になった)。

レイアウト:
    <cdn>/unstable/     web/ の同期先(開発版。version.json を付与)
    <cdn>/stable/       web/ の同期先(安定版。version.json を付与)
    <cdn>/index.html    stable/ へのリダイレクト(静的・更新不要)
    <cdn>/channels.json 各ステージの現在バージョン

    --channel はコピー先のステージを選ぶだけで、どちらも web/ を直接同期する
    (stable への格上げに unstable 同期を先行させる必要はない)

usage:
    python tools/publish_cdn.py [cdn_repo_dir] --channel unstable
    python tools/publish_cdn.py [cdn_repo_dir] --channel stable
    python tools/publish_cdn.py [cdn_repo_dir] --channel unstable --commit --push

    cdn_repo_dir 省略時は <kasugai_canvas>/../kasugai-canvas-web
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys

REPO_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB_DIR = os.path.join(REPO_DIR, 'web')
CARGO_TOML = os.path.join(REPO_DIR, 'server', 'Cargo.toml')
DEFAULT_CDN_DIR = os.path.join(os.path.dirname(REPO_DIR),
                               'kasugai-canvas-web')
SOURCE_REPO = 'yamamoto-ryuzo/kasugai_canvas'

CHANNELS = ('unstable', 'stable')

# CDN へ複写するプロジェクト。CDN へは既定プロジェクト default と
# QGIS 連携デモ用の sample_qgis を出す。reinfolib を含むそれ以外の
# プロジェクトは全て試験用であり CDN へは出さない
# （ローカルの projects.json 一覧には残る）
CDN_PROJECTS = ('default', 'sample_qgis')


def _cargo_version():
    try:
        for line in open(CARGO_TOML, encoding='utf-8'):
            m = re.match(r'\s*version\s*=\s*"([^"]+)"', line)
            if m:
                return m.group(1)
    except OSError:
        pass
    return 'unknown'


def _read_version_json(path):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _write_version_json(stage_dir, data):
    path = os.path.join(stage_dir, 'version.json')
    with open(path, 'w', encoding='utf-8', newline='') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')


def _replace_dir(src, dst, exclude=()):
    # exclude のエントリは dst 側に残したまま、それ以外を src と一致させる
    # (mirror 同期。vendor のような別管理ディレクトリを温存するため)
    os.makedirs(dst, exist_ok=True)
    for entry in os.listdir(dst):
        if entry in exclude:
            continue
        p = os.path.join(dst, entry)
        if os.path.isdir(p) and not os.path.islink(p):
            shutil.rmtree(p)
        else:
            os.remove(p)
    for entry in sorted(os.listdir(src)):
        if entry in exclude:
            continue
        s = os.path.join(src, entry)
        d = os.path.join(dst, entry)
        if os.path.isdir(s):
            shutil.copytree(s, d)
        else:
            shutil.copy2(s, d)


def _update_channels(cdn_dir, channel, version):
    path = os.path.join(cdn_dir, 'channels.json')
    data = _read_version_json(path)  # 同じJSON読み出しで流用
    data[channel] = version
    data.setdefault('default', 'stable')
    with open(path, 'w', encoding='utf-8', newline='') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')


def _git(cdn_dir, *args, check=True):
    return subprocess.run(['git', '-C', cdn_dir] + list(args),
                          check=check, capture_output=True, text=True,
                          encoding='utf-8', errors='replace')


def _commit_and_push(cdn_dir, message, push):
    _git(cdn_dir, 'add', '-A')
    diff = _git(cdn_dir, 'diff', '--cached', '--quiet', check=False)
    if diff.returncode == 0:
        print('no changes to commit')
        return
    _git(cdn_dir, 'commit', '-m', message)
    print('committed: {0}'.format(message))
    if push:
        _git(cdn_dir, 'push')
        print('pushed')


def _sync_projects(stage):
    # CDN へは CDN_PROJECTS に列挙したプロジェクトのみ複写し、
    # projects.json も実際に複写した ID のエントリのみに絞って出す
    # （他の試験プロジェクトは CDN へ出さない方針のため、一覧に残さない）
    src_projects = os.path.join(WEB_DIR, 'projects')
    dst_projects = os.path.join(stage, 'projects')
    if os.path.isdir(dst_projects):
        shutil.rmtree(dst_projects)
    copied = []
    for pid in CDN_PROJECTS:
        src = os.path.join(src_projects, pid)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(dst_projects, pid))
            copied.append(pid)
    manifest = _read_version_json(os.path.join(src_projects, 'projects.json'))
    entries = [e for e in (manifest if isinstance(manifest, list) else [])
               if (e.get('id') if isinstance(e, dict) else e) in copied]
    if not entries:
        entries = [{'id': pid} for pid in copied] or [{'id': 'default'}]
    os.makedirs(dst_projects, exist_ok=True)
    with open(os.path.join(dst_projects, 'projects.json'), 'w',
              encoding='utf-8', newline='') as f:
        json.dump(entries, f, ensure_ascii=False, indent=2)
        f.write('\n')


def sync_channel(cdn_dir, channel):
    """web/ を指定ステージへ直接同期する。"""
    stage = os.path.join(cdn_dir, channel)
    # ブリッジハブ配布物（runtime + 1クリックインストーラー）を生成して
    # web/download/ に入れておく（CDN では runtime 単体は除外し setup のみ配信）
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import build_bridge_zip
    build_bridge_zip.build()
    # vendor は CDN へ配置しない(SW が vendor.json のピン先オリジナルへ
    # 直接解決する方式)。ローカルに web/vendor/ があっても誤って
    # ミラーしないよう除外する。projects/ は CDN_PROJECTS に列挙した
    # プロジェクトのみ _sync_projects で別途複写する。
    # verify/ は検証資産(feature-verify 成果物)で配信対象外
    # admin/ も配信する(CDN では /api が無いため閲覧・JSON生成専用の
    # 管理画面として動き、保存系ボタンはページ側で自動的に無効化される)
    _replace_dir(WEB_DIR, stage, exclude=('vendor', 'projects', 'verify'))
    # CDN へは署名なし runtime 単体 exe を公開しない。ユーザー導線は
    # bridge-hub-setup.exe / .zip に一本化し、アプリ同梱・更新用 runtime は
    # ローカル配布物だけに置く（ダウンロード誤検知とドメイン評価低下を避ける）
    download_dir = os.path.join(stage, 'download')
    for name in ('bridge-hub.exe', 'bridge-hub.zip'):
        path = os.path.join(download_dir, name)
        if os.path.isfile(path):
            os.remove(path)
    meta_path = os.path.join(download_dir, 'bridge-hub.version.json')
    meta = _read_version_json(meta_path)
    if meta:
        meta.pop('runtime', None)
        with open(meta_path, 'w', encoding='utf-8', newline='') as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
            f.write('\n')
    _sync_projects(stage)
    version = _cargo_version()
    _write_version_json(stage, {
        'version': version,
        'channel': channel,
        'source_repo': SOURCE_REPO,
        'source_branch': 'main',
    })
    _update_channels(cdn_dir, channel, version)
    return version, 'Sync web/ to {0} (v{1})'.format(channel, version)


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('cdn_dir', nargs='?', default=DEFAULT_CDN_DIR,
                   help='kasugai-canvas-web リポジトリのパス'
                        ' (default: %(default)s)')
    p.add_argument('--channel', required=True, choices=CHANNELS,
                   help='同期先ステージ(unstable=開発版 / stable=安定版)。'
                        'どちらも web/ を直接コピーする')
    p.add_argument('--commit', action='store_true',
                   help='CDN リポジトリで変更をコミットする')
    p.add_argument('--push', action='store_true',
                   help='コミット後に push する(--commit 必須)')
    args = p.parse_args()

    cdn_dir = os.path.abspath(args.cdn_dir)
    if not os.path.isdir(cdn_dir):
        p.error('cdn_dir が存在しません: {0}'.format(cdn_dir))
    if args.push and not args.commit:
        p.error('--push は --commit と併用してください')

    version, message = sync_channel(cdn_dir, args.channel)
    print('{0}: v{1} -> {2}'.format(args.channel, version, cdn_dir))

    if args.commit:
        _commit_and_push(cdn_dir, message, args.push)
    return 0


if __name__ == '__main__':
    sys.exit(main())
