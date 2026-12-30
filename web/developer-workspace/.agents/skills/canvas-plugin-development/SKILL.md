---
name: canvas-plugin-development
description: KASUGAI Canvas のプロジェクト同梱プラグインを作成・修正する
triggers:
  - user
  - model
---

# Canvas プロジェクト同梱プラグイン開発

このワークスペースで Canvas プラグインを作るときは、この手順に従う。対象は `.kasc` と `canvas_data/` を持つエクスポート済みプロジェクト。

## 1. 現状確認

1. `kasugai_canvas.kasc` を読み、既存の `plugin:` 行・レイヤ行・`canvas_data/` 参照を確認する。
2. `canvas_data/plugins/` の既存プラグインを確認する。
3. ユーザーが要求する表示・操作が、既存 API で実現できるかを先に判断する。
4. GIS データや QML スタイル自体の変更が必要な場合は、このワークスペースで編集せず、QGIS プロジェクト側で行う必要がある旨をユーザーへ明示する。

## 2. プラグインの配置と宣言

推奨配置は `canvas_data/plugins/<plugin-id>.js`。`<plugin-id>` は小文字英数字と `-` を使う。

`.kasc` へ次の形式で1行追加する。既存の行順と文字コード（UTF-8）を保ち、重複宣言を避ける。

```text
plugin: <plugin-id> | name=<表示名> | url=canvas_data/plugins/<plugin-id>.js | after=layers
```

`after=layers` は組み込みレイヤタブの直後を目安にする指定。エンジンによってタブキーは異なるため、表示位置が重要な場合は実際のパネルで確認する。`key=value` を追加すると `manifest.options` に渡される。

## 3. 最小テンプレート

```js
export async function init(api, manifest) {
  let view = null;

  const entry = api.registerPanel?.({
    id: "main",
    title: manifest.name || manifest.id,
    after: manifest.options?.after,
    onInit(panel) {
      panel.innerHTML = "";
      const note = document.createElement("div");
      note.textContent = "プラグインを初期化しました";
      panel.append(note);

      if (api.bindLayerView) {
        view = api.bindLayerView(panel, {});
      }
    },
  });

  if (!entry) {
    console.warn(`[${manifest.id}] registerPanel is not available in this engine`);
  }

  api.registerPlugin?.({
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    dispose() {
      view?.unbind();
    },
  });
}
```

## 4. よく使う API

- `api.registerPanel(spec)` — パネルタブを追加。`spec.onInit(panel)` で DOM を作る
- `api.listLayers()` — レイヤ配列を取得。各要素は `id` / `title` / `type` / `visible` / `group` / `options` 等を持つ
- `api.setLayerVisible(nameOrId, visible)` — 1件切替
- `api.setLayersVisible(changes)` — 複数件をバッチ切替。大量切替ではこちらを使う
- `api.focusLayer(nameOrId)` — レイヤ範囲へフォーカス
- `api.getLayerGeoJson(nameOrId)` — 読み込み済み GeoJSON を同期参照
- `await api.loadLayerGeoJson(nameOrId)` — 非表示・未描画レイヤも必要に応じて読み込む
- `await api.registerPluginLayer({ title, format: "geojson", data, visible }, manifest.id)` — プラグインが管理する動的レイヤを登録
- `await api.setPluginLayerData(layerId, featureCollection)` — 動的レイヤのデータを差し替える
- `await api.removePluginLayer(layerId)` — 動的レイヤを除去
- `api.on("layers-changed", callback)` — レイヤ変更に追従
- `api.registerPlugin({ id, dispose })` — タイマー・イベント・生成物を停止時に解放する

## 5. 実装ルール

- **ES module** とし、`export async function init(api, manifest)` を公開する。
- DOM はプラグインのパネル内に限定する。既存の本体 UI を直接壊さない。
- 可能な限りクロスエンジン API を使う。`format: "geojson"` を優先し、Cesium 固有の `entities` などは明示的な理由がある場合だけ使う。
- `dispose` でイベント購読・タイマー・動的レイヤ・外部接続を解放する。
- 大量地物を毎回 DOM 化しない。件数上限・縮尺条件・表示範囲フィルタを設ける。
- 外部 fetch を使う場合は URL・目的・失敗時の扱いをユーザーへ説明する。API キーをソースへ直書きしない。
- エラーは `console.warn/error` にプラグイン ID 付きで出し、必要ならパネルにも表示する。

## 6. データ可視化プラグインの基本形

入力レイヤを表示用に加工する場合:

1. `loadLayerGeoJson` でソースを読む。
2. プラグイン側で FeatureCollection を作り、properties に `marker-color` / `stroke` / `stroke-width` / `title` / `description` 等を設定する。
3. `registerPluginLayer` で出力レイヤを登録する。
4. ソースレイヤを非表示にする場合も、元データは削除しない。
5. レイヤ変更・ソース更新時に再生成し、停止時に `removePluginLayer` する。

動的レイヤの登録・更新では、戻り値オブジェクトではなくその `.id` を後続 API へ渡す:

```js
const output = await api.registerPluginLayer({
  title: "統合レイヤ",
  format: "geojson",
  data: { type: "FeatureCollection", features: [] },
  visible: true,
}, manifest.id);
const outputLayerId = output && output.id;

if (outputLayerId) {
  await api.setPluginLayerData(outputLayerId, featureCollection);
}
```

## 7. 完了条件

- `.kasc` の `plugin:` 行が正しく、JS パスが存在する。
- ブラウザでプラグインが起動し、致命的なコンソールエラーがない。
- プロジェクト切替・再読込で二重起動やリークがない。
- 少なくとも Cesium と1つの2Dエンジンで、意図した UI/レイヤが表示される。
