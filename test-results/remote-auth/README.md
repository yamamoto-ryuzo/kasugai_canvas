# remote-auth E2E

認証付きリモート `.kasc` の E2E 検証(`e2e.mjs`, Playwright + Chrome)。

## 構成

- `mock_auth_server.py` — Basic 認証(testuser:testpass)付き静的サーバ。
  `site/` を配信し、全要求で `Authorization` を検査して `mock_requests.log`
  に記録する。CORS ヘッダは付けない(ブラウザの直接 fetch が必ず失敗する
  状況を作る)。既定ポート 18080(引数で変更可)
- `site/` — `test.kasc`(相対参照 `canvas_data/test.geojson`)+`project.json`
- `e2e.mjs` — kasugai_canvas(既定 `http://127.0.0.1:19510`)へ接続し、
  A: `?kasc=` の userinfo 埋め込み URL → 自動でプロキシ+認証経由ロード、
  B: 認証情報なし → 資格情報ダイアログ入力 → ロード、
  C: 2D エンジン(maplibre)で userinfo URL ロード後、カメラ操作による
  アドレスバー再生成(`writeUrlView`)と `buildShareUrl` の共有URLから
  userinfo が除去されることを検証する
  D: `?kasc=<userinfo付URL>` ロード直後の
  `localStorage["kasugai:session-state"]` に資格情報が残らないこと、
  および userinfo 付き `?kasc=` のままエンジン切替しても
  `matchSessionState` が一致することを検証する

## 実行手順

```sh
# 1. mock サーバ(18080)
python test-results/remote-auth/mock_auth_server.py

# 2. kasugai_canvas dev ビルド(19510)
cd server && cargo build
KASUGAI_CANVAS_PORT=19510 server/target/debug/kasugai_canvas.exe --no-browser

# 3. E2E
node test-results/remote-auth/e2e.mjs
```

## 事前条件: fetch の allow リスト(SSRF ポリシー)

mock ホスト `x.127.0.0.1.nip.io` は `127.0.0.1` に解決されるため、
サーバ側の SSRF ポリシー(`fetch_target_allowed`)で `/api/fetch` が
既定で **403** になる。`e2e.mjs` は実行開始時に `PUT /api/fetch/settings`
で allow リストへ `x.127.0.0.1.nip.io` を一時追加し、終了時に元のリストへ
復元する(exe のパスを知る必要はない。復元は API 経由のため、元々ファイルが
無かった場合は `{"allow":[]}` の `kasugai_canvas.fetch.json` が exe 隣に
残る。動作上の差はない)。

`/api/fetch/settings` はローカル実行時のみ公開される API なので、
コンテナ実行(`PORT` 設定)等で利用できない場合は手動で、実行中の
`kasugai_canvas.exe` と同じディレリに以下を置いてから `e2e.mjs` を実行する:

```json
{"allow":["x.127.0.0.1.nip.io"]}
```

ファイルは `/api/fetch` 要求ごとに読み直されるため、サーバ起動後の
配置・編集でも即時反映される(再起動不要)。
