#!/usr/bin/env python3
"""配布物のローカル AV スキャン(ESET ecls / Windows Defender MpCmdRun)。

bridge-hub.exe 等の署名なし配布物は、ESET LiveGrid のレピュテーション判定
(@Object.Suspicious)や汎用検知(Win32/Trojan.Generik.*)で誤検知されやすい。
ビルド機自身の AV で検出される配布物はユーザー環境でも警告される可能性が
高いため、リリースビルド(run.py -B)のゲートとして使う。

usage: python tools/av_scan.py <ファイル|ディレクトリ>...
exit : 0 = 検出なし / スキャナ未導入(警告のみ)
       1 = 検出あり
       2 = スキャナ実行エラー
env  : KASUGAI_SKIP_AV_SCAN=1 で呼び出し側から明示スキップ可能
"""

from __future__ import annotations

import glob
import os
import re
import shutil
import subprocess
import sys
import time

# ecls の終了コード(ESET CLI scanner)。0=検出なし、1/11/12=検出、
# 10=一部ファイルをスキャン不可(書庫未対応等・検出ではない)、
# その他非0=オプション/ライセンス等の実行エラー
_ECLS_DETECTED_CODES = {1, 11, 12}
_ECLS_PARTIAL_CODES = {10}

# 脅威名は ASCII で出力されるためロケール非依存で拾える
_THREAT_RE = re.compile(
    r"(Win32/|Win64/|BAT/|JS/|VBA/|Trojan|Worm|a variant of|Suspicious|EICAR|"
    r"probably|unsafe application|potentially)",
    re.IGNORECASE,
)


def _eset_ecls() -> str | None:
    exe = shutil.which("ecls") or shutil.which("ecls.exe")
    if exe:
        return exe
    for pattern in (
        r"C:\Program Files\ESET\*\ecls.exe",
        r"C:\Program Files\ESET\ESET Security\ecls.exe",
        r"C:\Program Files (x86)\ESET\*\ecls.exe",
    ):
        hits = sorted(glob.glob(pattern))
        if hits:
            return hits[-1]
    return None


def _defender_mpcmdrun() -> str | None:
    for candidate in (
        r"C:\Program Files\Windows Defender\MpCmdRun.exe",
        r"C:\ProgramData\Microsoft\Windows Defender\Platform\*\MpCmdRun.exe",
    ):
        hits = sorted(glob.glob(candidate))
        if hits:
            return hits[-1]
    return shutil.which("MpCmdRun.exe") or shutil.which("MpCmdRun")


def _decode(data: bytes) -> str:
    for enc in ("mbcs", "utf-8", "cp932"):
        try:
            return data.decode(enc)
        except (UnicodeDecodeError, LookupError):
            continue
    return data.decode("utf-8", errors="replace")


def _scan_eset(ecls: str, paths: list[str]) -> tuple[list[str], str]:
    """ecls で一括スキャン。検出パス一覧と生出力を返す。"""
    cmd = [ecls, *paths, "/clean-mode=none", "/no-quarantine"]
    proc = subprocess.run(
        cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600
    )
    out = _decode(proc.stdout or b"")
    code = proc.returncode
    if code in _ECLS_DETECTED_CODES or _THREAT_RE.search(out):
        detected = [p for p in paths if p.replace("/", "\\") in out.replace("/", "\\") or p in out]
        if not detected:
            detected = list(paths)
        return detected, out
    if code == 0 or code in _ECLS_PARTIAL_CODES:
        return [], out
    raise RuntimeError(f"ecls がコード {code} で終了しました:\n{out[-2000:]}")


def _scan_defender(mpcmdrun: str, paths: list[str]) -> tuple[list[str], str]:
    """MpCmdRun -ScanType 3(カスタム)で個別スキャン。検出パス一覧を返す。"""
    detected: list[str] = []
    logs: list[str] = []
    for path in paths:
        proc = subprocess.run(
            [mpcmdrun, "-Scan", "-ScanType", "3", "-File", path],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=600,
        )
        out = _decode(proc.stdout or b"")
        logs.append(out)
        if proc.returncode == 2 or _THREAT_RE.search(out):
            detected.append(path)
    return detected, "".join(logs)


def scan(paths: list[str]) -> list[str]:
    """存在するパスをスキャンし、検出されたパス一覧を返す。"""
    existing = [p for p in paths if os.path.exists(p)]
    if not existing:
        print("av_scan: スキャン対象ファイルがありません")
        return []

    ecls = _eset_ecls()
    mpcmdrun = _defender_mpcmdrun()
    if not ecls and not mpcmdrun:
        print(
            "av_scan: ESET ecls / Defender MpCmdRun が見つかりません。"
            "AV スキャンをスキップします(配布物は未検査)"
        )
        return []

    detected: list[str] = []
    if ecls:
        print(f"av_scan: ESET ecls で {len(existing)} 件をスキャンします: {ecls}")
        found, out = _scan_eset(ecls, existing)
        if not found:
            print("av_scan: ESET ecls — 検出なし")
        else:
            detected.extend(found)
    else:
        print(f"av_scan: Defender MpCmdRun で {len(existing)} 件をスキャンします: {mpcmdrun}")
        found, _out = _scan_defender(mpcmdrun, existing)
        if not found:
            print("av_scan: Defender — 検出なし")
        else:
            detected.extend(found)

    if detected:
        uniq = sorted(set(detected))
        print("\nav_scan: ウイルス対策ソフトが以下を検出しました:", file=sys.stderr)
        for p in uniq:
            print(f"  {p}", file=sys.stderr)
        print(
            "\n署名なし exe のレピュテーション誤検知の可能性があります。"
            "AV 定義を最新化して再試行し、解消しない場合は誤検知報告\n"
            "(ESET: 製品 UI のサンプル送信 / Microsoft: WDSI file submission)を行って"
            "ください。\n開発用途で意図的に除外する場合は AV 側でスキャン除外を設定するか、"
            "KASUGAI_SKIP_AV_SCAN=1 を指定してください。",
            file=sys.stderr,
        )
    return sorted(set(detected))


def main() -> int:
    if os.environ.get("KASUGAI_SKIP_AV_SCAN"):
        print("av_scan: KASUGAI_SKIP_AV_SCAN が設定されているためスキップします")
        return 0
    args = [a for a in sys.argv[1:] if not a.startswith("-")]
    if not args:
        print(__doc__)
        return 2
    try:
        detected = scan(args)
    except (RuntimeError, subprocess.SubprocessError) as e:
        print(f"av_scan: スキャナ実行エラー: {e}", file=sys.stderr)
        return 2
    return 1 if detected else 0


if __name__ == "__main__":
    sys.exit(main())
