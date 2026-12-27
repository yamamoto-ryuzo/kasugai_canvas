# hub-test — bridge-hub 依存パスの回帰検証

ハブ依存パス（`/health` 検出・旧ハブ判定・DL 導線・ベクトルサービス）の自動検証。
検証用の一時ファイル・スクリーンショットは `%TEMP%` へ出力し、リポジトリに残さない（AGENTS.md 準拠）。

## 前提

```sh
cd tools/hub-test
npm install   # playwright-core（OS インストール済み Edge/Chrome を channel 経由で使う。ブラウザ DL 不要）
```

## 構成

- `mock-hub.mjs` — `/health` 等を模倣するモックサーバー。`MOCK_VERSION`・`MOCK_VECTOR`・`MOCK_PROVIDERS`・`MOCK_HUB` 環境変数で旧ハブ/非ハブ占有を切替え（既定ポート 8511、`MOCK_PORT` で変更可）
- `run-tests.mjs` — mock hub + Playwright 自動検証。`web/` を静的配信し、旧ハブ判定・hub-diag・`bridge-hub-setup.exe` ダウンロード導線・ハブ未起動/占有表示・DL後の自動接続確認まで検証
- `verify.mjs` — 旧 route スタブ方式の個別検証（必要時）
- `smoke.mjs` — `bridge-hub.exe --serve` の実起動スモーク。`web/download/bridge-hub.exe`（既定・引数で変更可）を一時ポートで起動し `/health`（hub:true・version）と `/vector/status` を実疎通し、`--shutdown` で停止
- `qgis-external-mcp.mjs` — Canvas 本体 MCP（既定 `http://127.0.0.1:8520/mcp/default`）から QGIS Live ツールを呼ぶ E2E。geo_custom プロファイル検出、QGIS ベクターデータ取得、Canvas 一時レイヤー描画/削除まで確認する。事前に QGIS Live Driver と開発サーバーを起動する

## 実行

```sh
node run-tests.mjs  # mock+Playwright 回帰スイート
node run-tests.mjs --smoke  # 実ハブ 8511 スモーク
node smoke.mjs     # 実ハブスモーク（一時ポート）
node qgis-external-mcp.mjs  # QGIS Live を Canvas 本体 MCP 経由で実機確認
MOCK_VERSION= MOCK_VECTOR=0 node mock-hub.mjs   # 旧ハブのモックを手動確認用に起動
```

実ハブ常駐環境で 8511 を使う検証（mock-hub.mjs 既定）は、AGENTS.md の
「8510/8511 は検証用に自由に使ってよい」に基づき既存ハブを止めてから行う。
verify.mjs は page.route スタブのため実ハブと共存できる。
