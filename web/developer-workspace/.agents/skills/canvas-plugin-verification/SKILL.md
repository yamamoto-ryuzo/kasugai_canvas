---
name: canvas-plugin-verification
description: KASUGAI Canvas のプラグインと配布ワークスペースを動作確認する
triggers:
  - user
  - model
---

# Canvas プラグイン検証

プラグイン開発後は、配布前にこの手順で確認する。ブラウザの開発者ツールまたは Playwright 等の自動ブラウザを使い、表示だけでなくコンソールも確認する。

## 1. 静的確認

1. `.kasc` に次の行があることを確認する。

   ```text
   plugin: <plugin-id> | name=<表示名> | url=canvas_data/plugins/<plugin-id>.js | after=layers
   ```

2. `url=` のファイルが実在し、相対パスに `..` や絶対パスを使っていないことを確認する。
3. JS が `export async function init(api, manifest)` を持つことを確認する。
4. 秘密情報らしき文字列（API key、token、password）が入っていないことを確認する。
5. `.agents/` と `AGENTS.md` が残っていることを確認する。配布 ZIP でも階層を維持する。

## 2. ローカル起動

`canvas-server.exe` が同梱されている場合は、通常それを起動して確認できる。起動後に表示されるローカル URL を使う。既に KASUGAI Canvas アプリや geo_webview HTTP サーバーが動いている場合は、その既存経路で開いてもよい。

確認 URL の基本形:

```text
<engine>/?kasc=<kasugai_canvas.kasc の URL>
```

ランチャー `index.html` / `<engine>.html` がある場合は、まずランチャーから開く。

## 3. ブラウザ確認チェックリスト

- ページが最後まで読み込まれる。
- プラグインのパネルタブが表示される。
- 既存のレイヤ一覧・属性表示・カメラ操作が壊れていない。
- プラグインが追加するレイヤ・UI が1つだけ表示される（二重起動しない）。
- コンソールにプラグイン起因の uncaught error がない。
- ネットワークエラーがある場合、配信パス・CORS・Range 対応のどれが原因か切り分ける。
- プラグインを無効化・再有効化、またはプロジェクト再読込したときにリーク・重複パネル・重複レイヤがない。

## 4. エンジン確認

クロスエンジン API を使うプラグインは、少なくとも次の2系統で確認する。

- Cesium
- MapLibre / OpenLayers / Leaflet / GSI Maps / Navara のいずれか1つ

全エンジン対応をうたう場合は6エンジンで確認する。エンジン固有 API を使う場合は対象外エンジンで警告が出ることを確認し、silent failure にしない。

## 5. よくある失敗

- **プラグインが起動しない**: `.kasc` の `plugin:` 行、`url=` のパス、JS の export 名を確認する。
- **プラグイン JS の確認ダイアログが出る**: JS がエンジンページとクロスオリジン。CDN エンジンから外部データホストの `.kasc` を開く場合は、同一配布物内の相対 JS でも確認が出るのが正常。ローカル配布では `canvas-server.exe` または同一サーバーからエンジンとデータを配信すると同一オリジンにできる。
- **レイヤが見えない**: `registerPluginLayer` の戻り値、`visible`、GeoJSON の座標系（EPSG:4326）と feature 数を確認する。
- **非表示ソースが読めない**: `getLayerGeoJson` ではなく `await loadLayerGeoJson` を使う。
- **動作が重い**: DOM 件数、全件描画、タイマー間隔、タイル/地物の範囲制限を見直す。
- **再エクスポートで `plugin:` 行が消える**: エクスポート後に再適用する。永続化する場合は KASC Import で `plugin:` メタ行を QGIS プロジェクトへ取り込み、以後の再エクスポートに備える。

## 6. 配布前確認

ZIP に次が含まれることを確認する。

```text
AGENTS.md
.agents/skills/.../SKILL.md
kasugai_canvas.kasc
canvas_data/plugins/<plugin-id>.js
canvas_data/...（必要なデータ）
index.html / <engine>.html
canvas-server.exe（同梱する場合）
```

ZIP 展開後のルートを AI ワークスペースとして開き、もう一度プラグインが起動することを確認する。
