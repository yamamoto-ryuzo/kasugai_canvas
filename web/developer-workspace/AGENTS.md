# KASUGAI Canvas Export Workspace — AI 開発指示書

このフォルダは QGIS から出力された KASUGAI Canvas プロジェクトです。AI エージェントは **このフォルダをワークスペースのルート**として開き、まずこのファイルと `.agents/skills/` のスキルを読んでください。

## 最重要ルール

1. **QGIS プロジェクトが唯一の正本**です。レイヤ構成・地物データ・QML スタイル・表示範囲など GIS コンテンツの本体は QGIS 側で編集します。
2. `kasugai_canvas.kasc` と `canvas_data/` は QGIS プロジェクトの写像・配布物です。**GIS データやスタイルの意味を変える編集を、このフォルダ内の生成物へ直接行わないでください**。
3. Canvas 拡張プラグインの開発は許可されます。ユーザー作成プラグインは通常 `canvas_data/plugins/` に置き、`.kasc` の `plugin:` 行でプロジェクトへ接続します。
4. `plugin:` 行は GIS データではなく Canvas 配布メタデータです。再エクスポートで消えた場合は再適用してください。QGIS 側へ永続化したい場合は KASC Import で `plugin:` メタ行を QGIS プロジェクトへ取り込みます。
5. 秘密情報・API キー・個人情報をコードや `.kasc` へ書き込まないでください。外部サービスを使う場合はユーザーに確認し、確認ダイアログや権限の説明を残してください。
6. 変更後は配布前に動作確認します。少なくとも起動エンジンで表示・コンソールエラー・プラグインの停止/再読込を確認し、クロスエンジン API を使う場合は Cesium と 2D エンジンの両方で確認してください。

## フォルダ構成

```text
<this workspace>/
  AGENTS.md                    # このファイル
  .agents/
    manifest.json              # 配布テンプレートの識別情報
    skills/                    # AI が読む作業手順
      canvas-plugin-development/SKILL.md
      canvas-plugin-verification/SKILL.md
      canvas-project-distribution/SKILL.md
  kasugai_canvas.kasc          # Canvas プロジェクト定義（生成物）
  project.json
  index.html                   # 起動ランチャ
  cesium.html / maplibre.html / openlayers.html / leaflet.html / gsimaps.html / navara.html
  canvas-server.exe            # 同梱されている場合: byte Range 対応ローカルサーバー
  canvas_data/
    plugins/                   # ユーザー作成プラグインの推奨配置
    ...                        # エクスポートされたデータ・QML・画像等
```

## 最初に読むスキル

- プラグインを作る・直す: `.agents/skills/canvas-plugin-development/SKILL.md`
- 動作確認を行う: `.agents/skills/canvas-plugin-verification/SKILL.md`
- ZIP・静的サーバーで配布する: `.agents/skills/canvas-project-distribution/SKILL.md`

## 開発の基本形

1. `canvas_data/plugins/<plugin-id>.js` に ES module 形式のプラグインを作る。
2. `.kasc` に次の1行を追加する（既存行を壊さない）。

   ```text
   plugin: <plugin-id> | name=<表示名> | url=canvas_data/plugins/<plugin-id>.js | after=layers
   ```

3. ローカルで開き、表示・パネル・コンソールを確認する。
4. 配布時は `.kasc`・`canvas_data/`・ランチャー・`AGENTS.md`・`.agents/` を同じ階層関係でまとめて配布する。

`url=canvas_data/...` は `.kasc` と同じフォルダを基準に解決されます。プラグイン JS がエンジンページと同一オリジンなら無確認で読み込まれます。CDN エンジンから外部データホストの `.kasc` を開く場合は、同じ配布物内の相対 JS でもクロスオリジン扱いとなり、ユーザーへコード確認ダイアログが表示されます。

## プラグイン API の優先順位

クロスエンジンで動く API を優先してください。

- UI を足す: `api.registerPanel(spec)`
- レイヤ一覧を読む: `api.listLayers()`
- 表示切替: `api.setLayerVisible(name, visible)` / `api.setLayersVisible(changes)`
- GeoJSON を読む: `api.getLayerGeoJson(name)` / `await api.loadLayerGeoJson(name)`
- プラグインの動的 GeoJSON レイヤ: `api.registerPluginLayer(...)` / `api.setPluginLayerData(...)` / `api.removePluginLayer(...)`
- レイヤビューを再利用する: `api.bindLayerView(container, opts)`
- 後始末: `api.registerPlugin({ id, dispose })`

`api.getCesium()` やエンジン固有オブジェクトへの直接アクセスは最後の手段です。使う場合は対象エンジンを限定し、未対応エンジンで静かに失敗するのではなくユーザーへ分かる警告を出してください。

## 禁止・注意

- `canvas-server.exe`、エンジン本体、Canvas インストール側のファイルをこのワークスペースから修正しない。
- エクスポート済みデータを手編集して「正本」にしない。
- 大量データを毎回全件描画する実装を避ける。範囲・件数・縮尺で制限する。
- 外部ネットワークアクセス・ファイル書き込み・クリップボード・位置情報などは必要最小限にし、ユーザーへ説明する。
