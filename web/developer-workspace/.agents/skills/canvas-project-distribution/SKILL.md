---
name: canvas-project-distribution
description: KASUGAI Canvas のエクスポートプロジェクトを ZIP・静的サーバーで配布する
triggers:
  - user
  - model
---

# Canvas プロジェクト配布

このワークスペースを他のユーザーへ配布するときの手順。目的は、受け取った側がフォルダまたは ZIP 展開ルートをそのまま AI 開発ワークスペースとして使えるようにすること。

## 1. 配布単位

配布物は次の階層関係を維持する。

```text
AGENTS.md
.agents/
kasugai_canvas.kasc
project.json
index.html
<engine>.html
canvas-server.exe（同梱する場合）
canvas_data/
```

`.agents/` は隠しフォルダだが、AI エージェントがスキルを自動認識するために必要である。ZIP 作成時に除外しない。

## 2. ZIP 配布

geo_webview の `ZIP` ボタンまたは `/export-data/kasugai_canvas_<channel>.zip` で生成される ZIP を優先する。手動で ZIP を作る場合は、フォルダそのものではなく **出力ルートの中身** が ZIP のルートに並ぶようにする。

確認観点:

- `AGENTS.md` が ZIP ルートにある
- `.agents/skills/<name>/SKILL.md` が ZIP に含まれる
- `canvas_data/plugins/` のユーザー作成 JS が含まれる
- 古い `kasugai_canvas*.zip` を ZIP の中へ入れない
- パスに個人情報・秘密情報が混入していない

## 3. ローカル配布

`canvas-server.exe` が同梱されている場合、ZIP 展開後にそれを起動するだけで byte Range 対応ローカルサーバーとして確認できる。受け取り側には、エンジンが未配置ならランチャーからエンジン ZIP を配置する案内が出る場合があることを説明する。

## 4. 静的 Web サーバー配布

`.kasc`・`canvas_data/`・ランチャーを公開サーバーへ置くだけではなく、Canvas エンジン本体も必要である。ランチャーは `./ ../ ../../ /` の順にエンジンを探す。公開側にエンジンを置かない場合は、ホスト版 CDN の利用案内または `canvas-engine.zip` の展開が必要になる。

大きい FlatGeobuf / GeoParquet / PMTiles / COG を使う場合は、配信サーバーが HTTP byte Range（`206 Partial Content`）に対応していることを確認する。Range 非対応では全件ダウンロードにフォールバックし、表示が遅くなる。

## 5. プラグインを含む配布

プロジェクト同梱プラグインは `canvas_data/plugins/` に置き、`.kasc` に `plugin:` 行を書く。

```text
plugin: <plugin-id> | name=<表示名> | url=canvas_data/plugins/<plugin-id>.js | after=layers
```

- プラグイン JS は配布物へ同梱する。`canvas_data/` 内の相対パスなら `.kasc` と一緒に移動できる。
- エンジンとデータを同一サーバーから配信する場合は同一オリジンとして読み込める。CDN エンジンから外部データホストを開く場合はクロスオリジン確認ダイアログが出るため、利用者へ確認手順を説明する。
- プラグインの権限・外部通信・データ利用をユーザーへ説明する。
- レビュー済みで全ユーザー共通にするプラグインだけを Canvas 本体の `PLUGIN/` カタログへ昇格する。通常の案件固有プラグインはプロジェクト同梱に留める。

## 6. 再エクスポートとの関係

QGIS から再エクスポートすると `.kasc` と `canvas_data/` の生成物は更新される。現在のエクスポートは `AGENTS.md` や `.agents/skills/` を再コピーせず、ユーザーが編集したワークスペースを上書きしない。ワークスペースが未配置の配布物では、同梱 `canvas-server.exe` で開いた `index.html` のボタンからダウンロードできる。配布物へ独自変更を加えた場合は差分を把握しておく。

`plugin:` 行が再エクスポートで失われた場合は再適用する。継続運用する場合は KASC Import で `plugin:` メタ行を QGIS プロジェクトへ取り込み、以後のエクスポートで再送出される状態にする。

## 7. 配布前の最終確認

- ZIP 展開ルートを AI エージェントのワークスペースとして開ける。
- `AGENTS.md` と `.agents/skills/` が存在する。
- ランチャーまたはエンジン URL からプロジェクトが開く。
- プラグインが起動し、コンソールに致命的なエラーがない。
- データ量が大きい場合は Range 対応と初期表示時間を確認する。
- 利用データのライセンス・出典表示が必要な場合は、配布先でも失われていない。
