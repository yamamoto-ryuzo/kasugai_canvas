# Changelog

このファイルでは、KASUGAI Canvasの変更履歴を管理します。

形式は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に準拠し、バージョン番号は [Semantic Versioning](https://semver.org/lang/ja/) を使用します。

## [Unreleased]

## [7.4.7] - 2026-12-30

- **WMS GetFeatureInfo 属性問い合わせを全6エンジンへ展開** — WMS レイヤのクリック位置から GetFeatureInfo を呼び出し、Cesium/MapLibre/OpenLayers/Leaflet/GSI Maps/Navara の属性表示へ結果を反映。検証プローブ `web/verify/results/probe-wms-featureinfo.mjs` を追加
- **geo_webview の OFF 時後取得導線を明確化** — AI workspace / Engine distribution が両方 OFF のエクスポートでも、ランチャー `index.html` に AGENTS 取得ボタンと `canvas-engine.zip` 一括取得ボタンを残す仕様へ変更。チェックは即時配置と新規 ZIP 同梱だけを制御し、後から canvas-server.exe 経由で修復・追加できる。エンジンは個別エンジンごとのボタンではなく一括取得。個別 `<engine>.html` の setup 節は Engine distribution OFF では従来どおり省略する
- **geo_webview Export 時点の即時配布へ変更** — AI 開発ワークスペース・`ui.config.sample.json`・canvas-engine.zip 相当のエンジン本体を、QGIS Export 時点でローカル Canvas `web/`/配布 ZIPまたはホスト版配布物から即時配置する方式へ変更。取得失敗時だけ export ランチャー `index.html` のエンジン取得/AGENTS 取得ボタンと `<engine>.html` の setup 経路を fallback として使う。Export 配置では engine ZIP/web/ 側の portal `index.html` を root へ展開せず、プロジェクトランチャーを保持する
- **エンジン ZIP 展開で export ランチャーが消える問題を修正** — `canvas-engine.zip` にはエンジン単独利用向けの root `index.html` も含まれるが、`POST /api/setup-engine` は export フォルダに既存 `index.html` がある場合それを保持し、エンジン本体だけを展開する。空フォルダでは従来どおり engine portal を配置する。`run.py` は `web/developer-workspace/` を engine ZIP から除外し、AI workspace を独立したチェック/API で配布する設計を維持する
- **canvas-server の Markdown 文字化けを修正** — `.md` が `text/markdown` かつ charset なしで返り、日本語 Windows の WebView2/ブラウザで UTF-8 Markdown がローカル既定エンコードへ誤推測されていた問題を修正。text 系・JSON/XML/JS/SVG 応答へ `charset=utf-8` を明示し、`AGENTS.md` や SKILL ドキュメントを直接開いても文字化けしない
- **geo_webview 側にエンジン配布チェックを追加** — QGIS プラグインの Web タブで Engine distribution (canvas-engine.zip) を AI workspace と同じチェック式にし、Export 時点のエンジン即時配置・新規エクスポート ZIP 同梱・launcher の後取得/修復ボタン表示を ON/OFF できるようにした。OFF でも既存ファイルは削除せず CDN ホスト版エンジンは利用可能。Canvas 側のエンジン ZIP・setup API 自体は既存仕様のまま
- **AI 開発ワークスペース配布を追加** — `web/developer-workspace/` に `AGENTS.md` と `.agents/skills/` のプラグイン開発・検証・配布スキル正本を追加し、`run.py` で `canvas-developer-workspace.zip` と `ui.config.sample.json` を `download/` / `web/download/` へ生成。geo_webview は Export 時点でローカル Canvas・プラグイン同梱 ZIP・ホスト配布物から即時配置し、取得失敗時だけ同梱 `canvas-server.exe` の `POST /api/setup-developer-workspace` / `POST /api/setup-ui-config` から後取得する。workspace ZIP 展開は `AGENTS.md`・`.agents/`・`canvas_data/plugins/README.md` のホワイトリスト限定で既存ファイルを上書きせず、ZIP 展開ルートを AI コーディングエージェントのワークスペースとして開くだけで Canvas のプロジェクト同梱プラグイン開発・検証・配布手順を参照できる。setup API は CDN 配布を優先するが、小型アセットを canvas-server.exe へ埋め込んだフォールバックも持ち、CDN 未同期・オフライン・到達不能でもボタンから配置できる。手動保存用に `GET /api/setup-developer-workspace/download` / `GET /api/setup-ui-config/download` も追加し、canvas-server 経由の手動リンクは同じフォールバックを使う。`run.py` は埋め込みが一世代古くならないよう任意アセットを cargo build より先に再生成する
- **Lizmap プロジェクト取り込みを全エンジン標準機能として追加** — 設定/管理の LIZMAP タブと `lizmapConvert`/`lizmapApply`/`lizmapOpen`/`lizmapStatus` API・内蔵AIツールで、Lizmap URL/getProjectConfig またはプラグイン出力 `.qgs.cfg` を `.kasc` へ変換。Plugin 4.x metadata から URL/repository、ファイル名から project を推定でき、対になる `.qgs` を選ぶと Capabilities なしでもレイヤツリーのグループ・順序・プロジェクトタイトルと `WFSLayers` 公開設定を補完し、WMS描画優位/WFSベクター優位・baselayers・startupBaselayer・外部ベースマップ・初期範囲・`link: Lizmap` 正本ボタンを再現。Lizmap編集機能は移植対象外とし、未反映機能は変換警告へ列挙
- **Lizmap連携画面に配信能力モードを表示** — サーバーレスCDN、ローカルCanvasアプリ、Cloud Run/Workers等を `/api/capabilities` の実機能に基づいて区別し、利用可能なCanvasサーバー機能を表示。サーバーレス時のOGC CORS要件と、サーバー機能付きでも現状WMS/WMTS画像タイルは直接接続である境界を明示
- **QGIS プロジェクト変数を `.kasc` 往復・式解決へ対応** — geo_webview がプロジェクトカスタム変数を `var: 名前 | 値` 行として出力し、全6エンジンが `doc.projectVariables` を QML 式の `@名前`・`var('名前')` 解決へ注入。KASC Import は同名変数を QGIS customVariables へ書き戻す
- **QML の excludeAttributesWMS/WFS を属性表示へ反映** — 現行 `configurationFlags` の `HideFromWms/HideFromWfs` と旧 `<excludeAttributesWMS/WFS>` を `fields.excludeWms/excludeWfs` へ抽出。クリック地物識別は WMS 相当、属性テーブル等のデータ公開面は WFS 相当として列を除外し、Cesium 属性テーブルでも hidden/列順を値位置と同期して適用し、ヘッダ/列選択肢へフィールド別名を表示。GSI Maps の iframe 内 Leaflet popup が生 properties を表示してメタをバイパスしていた問題は、同じ絞り込み後の内容へ置換して修正
- **canvas-server.exe のホスト版 CDN 経路が WebView2 で失敗する問題を修正** — Edge 159 系 WebView2 は公開 https サイトから loopback への fetch に Local Network Access 権限を要求し、`PermissionRequested` 未ハンドル時はプロンプト無しでサイレント拒否されるため、CDN エンジンが 127.0.0.1 の .kasc/canvas_data を読めず「データ読み込みに失敗」していた。`with_permission_handler` を追加し `PermissionKind::Other`(現行 SDK に LOCAL_NETWORK_ACCESS 定数が無く Other へ流れる)を明示許可。通常ブラウザでは Chrome の「ローカルネットワークへアクセス」許可プロンプト承認で動作する従来仕様のまま(サーバー側の `Access-Control-Allow-Private-Network` 応答は従来通り)
- **リレーション可視化プラグインの参考実装を追加** — `projects/default/canvas_data/plugins/relational-mixed-layers.js` が A/B/C レイヤをキーで結合し、ポイントとラインを1つの混合ジオメトリ論理レイヤとして生成。役割別色分け・未接続レコード警告・拠点別件数一覧・拠点フィルタ・統合解除/再合成を独自パネルへ実装。ソースを最初から `| off` にした `_relational_verify` プロジェクトで、全エンジン E2E `tools/hub-test/relational-layers.mjs` により表示・フィルタ・再生成を検証
- **全エンジン共通の動的プラグインレイヤ API を追加** — `registerPluginLayer` / `setPluginLayerData` / `removePluginLayer` が GeoJSON FeatureCollection の生成・差替・除去を可能にし、プレイヤー系でもプラグイン所有レイヤがレイヤ一覧・表示切替・検索経路へ乗るようにした。`plugin:` 行起動では project scope を強制し、プラグイン停止・行削除でパネルと動的レイヤを撤去する。表示状態はデータ差替後も維持し、id 指定は pluginId より優先して解決する
- **非表示ソースレイヤのデータ参照 API `loadLayerGeoJson` を追加** — 可視化プラグインが元レイヤを非表示にしても、必要時だけ GeoJSON をロード/再利用してリレーション合成できるようにした（Cesium は `vectorSourceCache`、プレイヤー系は各エンジンの再読込フックを利用。描画の可視状態は変更しない）
- **統合レイヤ プラグインの参考実装を追加** — `projects/default/canvas_data/plugins/unified-layers.js` が全レイヤを1つの仮想レイヤとして集約表示する「統合レイヤ」タブを追加。子レイヤ個別操作・全表示/全非表示・排他グループ1件化・件数/種別集計に対応し、全エンジンで使えるプロジェクト同梱プラグインの最小例とする。検証用 `_unified_verify` プロジェクトと全エンジン E2E `tools/hub-test/unified-layers.mjs` を追加
- **プラグイン向けバッチ表示 API `setLayersVisible` を追加** — 複数レイヤの表示切替で毎回一覧再描画・地図更新が走る問題を避け、排他グループ処理を保ったまま一括変更できるようにした（Cesium/player-api 共通）
- **Cesium の CDN 専用プロジェクト直リンクを修正** — 静的/CDN ページがローカルアプリを検出している環境で、ローカルアプリに無い `?project=` が 404 になる問題を修正。プレイヤーエンジンと同じく配信元側へフォールバックし、そのプロジェクトの相対データ参照も配信元基準で解決する
- **V12 開発・公開基盤ドキュメントを追加** — Canvas 本体とユーザー開発の分離、完全 AI 対応、カスタム WebGIS 基盤化に必要な不足機能を整理。特にリレーション結合・混合ジオメトリ・自由な可視化 UI を作り込むデータ可視化プラグインを最重点領域として明記
- **Canvas 本体に直接 MCP 窓口を追加** — ローカルアプリ版は `:8510/mcp/<project>` を公開し、ブラウザ共有の登録・action/result 往復も同一オリジンで処理。Canvas→AI の bridge-hub `:8511` とは独立し、静的/CDN 版は引き続き bridge-hub を利用する。同一オリジンのブラウザー GET で Origin が省略される場合は Referer から信頼済み Canvas Origin を検証する。ローカルアプリ版の共有はページ単位で既定 ON（セッション内で OFF 可能）、静的/CDN 版は明示 ON
- **外部 MCP のツール一覧を即時更新** — QGIS Live の接続・切断や MCP 書き込み許可の変更でブラウザ側の long-poll を中断し、最新ツール宣言を再登録する。注釈のない MCP ツールのうち `bridge_call`・`instruction`・外部エージェント `run/abort`・任意実行系は書き込み系として保守的に判定し、書き込み許可 OFF では公開しない。MCP エンドポイントの project 部分は共有開始時のセッション識別子として固定し、`switchProject` 後も外部クライアントの接続が切れないようにする
- **QGIS エクスポート取り込み用 `registerProject` ツールを追加** — ローカル `.kasc+canvas_data/` を外部 MCP から登録し、`switchProject` で切り替え可能にする（ローカルアプリ版のみ）
- **QGIS Live → Canvas のデータ取得 E2E を追加** — `tools/hub-test/qgis-external-mcp.mjs` が Canvas 本体 MCP 経由で QGIS ツール公開を確認し、geo_custom プロファイル検出・ベクター地物取得・Canvas 一時レイヤー描画/削除までを実機検証する

## [7.4.6] - 2026-12-25

- **タイトルバーとコンテンツを完全分離** — ユーザー指摘(「画面の一部を占用している」「北マークが切れる」「ドラッグで動かせない」)への対応。body 全体に `transform:translateY` を掛け、position:fixed の要素(コンパス等のエンジン固定 UI)まで含めてページ全体がバーの下に収まる構造に変更。スクロールバーはバーの下から始まり、バーはページ内容を覆わない通常アプリと同じ構造。WebGL canvas の破綻がないことを Cesium/MapLibre で実機確認
- **ドラッグ移動不能を修正** — バーとリサイズゾーンを documentElement 直下に配置し hit-test を正常化。タイトルバーのドラッグでウィンドウ移動できることを実機確認
- **「ホスト版CDNで開く」無反応を修正・WebView2 内遷移に変更** — `target="_blank"` リンクは WebView2 で新規ウィンドウ要求となりハンドラ未設定で完全無反応だった問題を修正。geo_webview 側でリンクを同一タブ遷移に変更し WebView2 内で CDN エンジンが直接開くようにした(◀でランチャーに戻れる)。フォールバックとして `with_new_window_req_handler` で target=_blank は既定ブラウザへ引き渡す経路も確保。**WebView2 内では Chromium 系ブラウザの Local Network Access 制限が発生せず**、CDN エンジンからローカルデータの読み込みがそのまま動くことを実機検証
- **最大化時タイトルバークリップを修正** — フレームレス最大化で不可視リサイズボーダー分が画面上端からはみ出しタイトルバーがクリップされる問題を、`outer_position` の負の Y から実測したインセットを `--tb-inset` へ反映して正確に補正(DPI スケール対応)

## [7.4.5] - 2026-12-25

- **canvas-server.exe をフレームレス+カスタムタイトルバー化** — Windows ネイティブタイトルバーを廃止し、ページ注入の HTML タイトルバーに戻る/進む/リロード・最小化/最大化/閉じるを統合。バーのドラッグでウィンドウ移動、ダブルクリックで最大化切替、端・角のホットゾーンでリサイズ。`window.ipc.postMessage` → Rust 側 `with_ipc_handler` でウィンドウ操作を実行
- **Cesium の WebGL 描画破綻(緑一色)を修正** — タイトルバー導入時の `body{padding-top:34px}` 押し下げ方式が全画面エンジンの canvas レイアウトと衝突していたため、ページ内容を動かさない fixed overlay 方式に変更。WebView2 内で Cesium の地図が正常表示されることを実機確認
- **2D エンジン凡例のピン背景(暗緑矩形)を除去** — `qmlLegendSwatchDataUrl` がマーカー系シンボルでも fill/stroke 矩形を先に描いていたため、ピン背後に塗り矩形が出ていた問題を修正。Cesium と同じくマーカー系はマーカー画像のみを描画し、背景矩形を描かない。レイヤ一覧・凡例タブの両方に適用(全316スウォッチで背景矩形ゼロを検証)
- **プラグインタブの挿入位置を Cesium 準拠に統一** — `before=layers-panel` 等の位置指定が Cesium(`data-panel="layers-panel"`)と 2D(`data-tab="layers"`)の命名差で解決できず末尾追加になっていた問題を、`-panel` サフィックス正規化の照合で両対応。プラグイン適用後のタブ並びが全4エンジンで一致(レイヤ・フィルタ・システムレイヤ・凡例・検索・属性・カメラ・表示・情報)
- **ui.config.json を .kasc 隣接フォルダからも読込** — `?kasc=` のベースディレクトリにある `ui.config.json` をエンジン側と併合読み込み(プロジェクト側優先)。エクスポートフォルダに1つ置くだけで内包エンジンでも CDN ホスト版でも同じ UI カスタマイズ(タブ非表示・初期値変更)が効くように

## [7.4.4] - 2026-12-25

- **canvas-server.exe にナビゲーションボタンとエンジンセットアップ API を追加** — WebView2 ウィンドウの各ページに戻る/進む/リロードの小さなボタンを initialization script で注入。`POST /api/setup-engine` でエンジン ZIP(canvas-engine.zip)を CDN からダウンロードして document root へ展開し、エンジン未検出ページの「エンジンをダウンロードしてここに配置」ボタンからワンクリックでローカルエンジン環境を構築できるようにした
- **canvas-engine.zip を配布物に追加** — サーバレス export 利用者がローカルに独自エンジン環境を構築できるよう、エンジン本体(web/ の実行に必要な部分: cesium/maplibre/openlayers/leaflet/gsimaps/navara/shared 等。download/projects/verify/admin/vendor は除外、約5.4MB)を ZIP 化して download/ と CDN stable/unstable の download/ へ配置
- **2D エンジン共有の凡例サムネイルを高解像度化** — `qmlLegendSwatchDataUrl` が 18px・1倍固定で描画していたためピン等の細部が潰れていた問題を修正。54px 描画(26x16 CSS 表示)の hidpi 対応で Cesium と同等のくっきりした凡例に統一

## [7.4.3] - 2026-12-24

- **canvas-server.exe を WebView2 GUI 化** — ダブルクリックで WebView2 ウィンドウに index.html を開き、ウィンドウを閉じるとプロセスごと終了してポートも解放されるローカルアプリ型に変更(コンソール不要)。ポート占有時は従来通り連番を自動選択し、ウィンドウは実際のポートへ誘導される。`--headless` でウィンドウなしのサーバーのみ動作(旧 `--no-browser` 相当)。WebView2 Runtime 不在時はエラーダイアログを表示

## [7.4.2] - 2026-12-24

- **2D エンジンの大規模データ読み込みをビューポートクエリ化** — Leaflet/MapLibre/OpenLayers/GSI Maps/Navara で `geojson:`/`layer:` 行を既定で表示範囲クエリ方式に変更し、100MB 級 GeoJSON でも描画対象を表示範囲の地物に限定。全件 FeatureCollection は `_geojsonViewportSource` として1度だけ保持し、範囲フィルタは地物を複製しないビューで返す。`bbox=off` で従来の全件描画へ戻せる。検索・属性テーブル・レイヤー範囲はフルソース/フル範囲を参照
- **GPKG の空間インデックスを直接走査** — sql.js に RTree モジュールが無いため使えなかった GPKG rtree を、シャドウテーブルの BLOB フォーマット直接パース(読み取り専用)で活用。388,333 地物級 GeoPackage で全件スキャンによる WASM クラッシュを回避し、rowid チャンク SELECT で表示範囲のみ取得。パース失敗時は警告付きで全件スキャンへフォールバック
- **Leaflet のラベル描画によるハングを修正** — QML ラベル有効レイヤで地物ごとに permanent tooltip(DOM)を生成するため、1万超地物で DOM 構築と衝突判定 O(n²) がメインスレッドを停止させていた問題へ、viewport 内 800 地物上限のラベル省略(縮小時に復活)を導入。ラベル衝突判定は DOM 読み取り/書き込みをバッチ化し強制レイアウト連発を抑制
- **canvas-server.exe を追加** — geo_webview のサーバレスエクスポートに添付する byte Range 対応ミニ静的サーバー(約2.3MB 単体)。EXE のあるフォルダを index.html 既定で配信し、Range/HEAD/OPTIONS/CORS/Private Network Access に対応。FlatGeobuf/GeoParquet/PMTiles/COG のローカル検証とローカルアプリ配布が可能。既定ポート 8090(占有時は連番)、`--port`/`--root`/`--no-browser` 対応

## [7.4.1] - 2026-12-24

- **Cesium の viewport クエリ初期ロード進捗滞留を修正** — bbox=auto の GPKG/FlatGeobuf 等がカメラ確定までロード保留となった際、実データは取得できていても進捗ピルが `0/N` のまま残る問題を修正。保留分の初回ロード完了/失敗を同一進捗セッションへ計上し、失敗行を loading のまま残さない
- **FlatGeobuf 全件フォールバック後の再クエリ判定を修正** — 空間インデックスなし/Range 非対応で全件読み込みへフォールバックしたレイヤーを、以後は表示範囲クエリ系として扱わずキャッシュ対象へ戻す

## [7.4.0] - 2026-12-21

- **geo_webview qgis-native のプロジェクト相対参照を完全解決** — 外部プロジェクト登録時の実フォルダを利用し、`.kasc` ルート外へ出る相対パス（例: `../../data/layer.gpkg`）をローカルアプリの `/api/local-file` 経由で原本へ読み込む。コピーせず QGIS プロジェクト基準の参照を再現し、Windows パス区切り・percent-encoding も正規化する

## [7.3.7] - 2026-12-20

- **QGIS ローカルデータを直接参照** — Windows/UNC/file: パスをローカル API 経由で読み込み、`.kasc`・インスペクター・QML 内の画像参照から canvas_data へコピーせず利用可能にする（ローカルアプリ限定）
- **Canvas と QGIS のデータ往復を強化** — 認証付きリモート `.kasc` 取得に対応し、geo_webview の逆取り込みで日本語を含む percent-encoded 相対パスを正しく解決
- **データ形式・エンジンを更新** — FlatGeobuf attribute-index sidecar による条件検索、Encoded Polyline の import/export、MapLibre GL JS 6.23 等の依存更新、deck.gl 経由 I3S/3D Tiles 描画を改善
- **Windows 配布の安全性を改善** — AV スキャンゲートと bridge-hub の誤検知対策を追加

## [7.3.6] - 2026-12-18

- **Copilot CLI protocol v4 対応** — deprecated な `github-copilot-sdk` 1.28 から `copilot-sdk` 2.10 へ移行し、現行 Copilot CLI との handshake version mismatch を修正。`ClientMode::CodingAgent` の外部ストリーム接続と v2 SDK の session options 形式へ更新

## [7.3.5] - 2026-12-18

- **外部MCPクライアントから Canvas を直接操作** — 明示共有したブラウザーの `activeChatTools` を bridge-hub に登録し、`tools/call` を `executeChatTool` で実行して結果を返す。共有解除/期限切れ時のツール非公開、Origin制限、待機呼び出しキャンセルを追加

## [7.3.4] - 2026-12-18

- **AI設定のCLIログインコンソールが開かない問題を修正** — Copilot は現行CLIの `copilot login --web-flow`、Devin は `devin auth login` を使用。非表示ハブからでも確実に見えるよう ShellExecuteExW 経由の `cmd.exe /k` 通常表示へ変更し、二重起動防止をプロバイダ別に管理

## [7.3.3] - 2026-12-18

- **bridge-hub の導入を署名なしでも使える1クリックインストーラーへ変更** — runtime から自己コピー・自動起動登録・他プロセス停止を撤廃し、NSIS 製 `bridge-hub-setup.exe` が `%LOCALAPPDATA%` への配置・Startup ショートカット・`kasugai-bridge:` プロトコル登録・初回起動を担当。AI 設定画面は setup のダウンロード導線と `/health` ポーリングによる自動接続確認へ更新
- **bridge-hub の停止・更新経路を安全化** — `POST /shutdown` と `bridge-hub.exe --shutdown` を追加し、アプリ側のハブ更新は graceful shutdown を優先。CDN では runtime 単体 exe を配布せず `bridge-hub-setup.exe` / `bridge-hub-setup.zip` に一本化
- **bridge-hub 回帰検証を拡充** — 旧ハブ判定・ダウンロード導線・インストール後の自動接続確認・実ハブ smoke・実インストーラー配置/登録/削除確認を `tools/hub-test` で検証

## [7.3.2] - 2026-12-12

- **`?panel=collapsed` 起動オプションを追加・拡張** — QGIS geo_webview の Open Canvas Main View 埋め込み向けに、レイヤパネルとベースマップコントロールを起動時から最小化する。全エンジン共通で `panel=minimized` / `panel=minimised` も同義として扱う
- **`?panel=collapsed` のナビゲーションを方位コンパス表示へ変更** — レイヤパネルとベースマップコントロールは従来どおり最小化するが、ナビゲーションツールバーは完全折りたたみせず `compass-only`（方位コンパス＋最小化ボタン）で起動する。QGIS geo_webview の Open Canvas Main View などメインモニタ用途で現在方位を常時確認できる。最小化ボタンは `compass-only` → 完全折りたたみ → 全表示 の順に切り替わる
- **GSI Maps エンジンに方位コンパスを追加** — vendored 地理院地図の上部バーと重ならない位置へ Canvas 側コンパスを表示。2D は北固定、Globe 表示中は Cesium カメラ heading を反映しクリックで北へ戻す。`panel=collapsed` でも他エンジンと同じ `compass-only` 初期状態になる
- **QGIS 連携ドキュメントを整理** — `panel=collapsed` の用途と qgisdisp 撤去後の配布・連携手順へ記述を更新

## [7.3.1] - 2026-12-10

- **計測・作図系の確定操作を右クリックへ統一** — ダブルクリック確定がブラウザ/地図エンジンのズームや Cesium の標準操作と競合し、確定時にスケール・視点が変わる問題を修正。距離・面積・方位・選択集計ポリゴン・作図ライン/ポリゴン・標高断面・見通しを全6エンジンで右クリック確定に統一し、Cesium ではツール実行中だけ標準ダブルクリック動作を抑止
- **面積計測ポリゴンの閉鎖と中心面積ラベルを修正** — 確定後も閉じたラインと塗りポリゴンを保持し、ポリゴン中心に面積ラベルを表示。距離計測は従来どおり開いたラインのまま維持
- **OpenLayers/Leaflet の PLATEAU 3D Tiles 浮上を修正** — tileset 全体の平行移動では残っていた建物ごとの基盤高差を、PLATEAU/CityGML 系 b3dm の batch id 単位で最下端 z=0 へ正規化。建物高さと相対形状を保持しつつ 2D エンジンの deck.gl 3D 表示で接地
- 操作ヒント（8言語）と計測・選択集計・作図・標高断面・3D Tiles/マルチエンジン関連ドキュメントを更新

## [7.3.0] - 2026-12-09

- **Cesium の初期表示・再描画を高速化** — 2Dベクター/QML描画の重複処理を解消し、ベースマップ/XYZ imagery は構成不変時に再利用。viewport 再クエリへ同一判定を追加し、viewport クエリレイヤーの初期全件ロードを廃止してカメラ確定後の1回に限定
- **表示倍率設定を追加** — シンボル・文字サイズをモニタ物理 DPI/96 で補正し、QGIS の見え方に近づける設定を追加。Cesium は HiDPI ネイティブ解像度で描画し、線幅・文字のぼやけとジャギーを低減。線幅は整数 px へ切り上げ、実測に合わせて CSS px 基準へ統一
- **QGIS/QML 再現精度を向上** — ren_25d・GeometryGenerator 式評価を全エンジンで修正。FilledLine を塗り色の太線で近似し、navara の塗り無しレイヤ opacity 0 で塗りが消える問題を修正。PointPatternFill 染み出し調査、OpenLayers 染み出し、FilledLine 帯、ren_pointdisp、LinePatternFill などの残課題を解消
- **RandomMarkerFill の QGIS 互換シード決定論ランダム配置を実装** — QGIS と同じ seed による決定論的なランダム配置で再現性を確保
- **MapLibre の 3D 地形を既定 ON にし、PLATEAU 3D Tiles の二重補正を修正** — 既定 DEM を Re:Earth Terrain（楕円体高 / WGS84）に変更。同テレイン使用時は測地済み 3D Tiles の絶対高を保持し、地形標高への自動接地による浮上を防止。`zoffset=` 指定のみ明示補正として適用
- **計測表示を小数点以下2桁へ統一** — Vincenty 係数を修正し、2D/Cesium の距離表示・対話寸法線ラベルを QGIS 比較に基づき2桁表示へ統一
- **検証資産を拡充** — QGIS↔Canvas ペア比較、qml-warnings、ren12、pointDisplacement ズーム、ShapeburstFill ズームの検証プローブと結果を追加・更新

## [7.2.1] - 2026-12-03

- **QGIS 4.4 の templated line（MarkerLine/HashLine）と分類/データ定義の新形式に対応** — QGIS 4.4 実機監査で確認した `trim_distance`/`extraItems`/Static DD/複数値カテゴリを Canvas 側へ反映。trim 二重適用・平均角 NaN・Cesium 座標オフセット倍率バグを修正し、templated line を画面ピクセル基準でズーム追随（Cesium はカメラ距離由来 m/px で再配置、Leaflet は zoomend に再生成）

- **QGIS Live View の3Dカメラ位置セマンティクスを修正（live 経路限定）** — QGIS の `canvas.lon/lat` は「2D画面中央の地表点」、Canvas の正典 `latitude/longitude/height` は「カメラ空中位置」であり、傾斜表示で両者を同一視すると画面中央の地面が前方へ大きくずれブラウザ画面が急に跳んでいた。live follow では QGIS 中心を地表注視点として扱い、現在の pitch/heading/斜距離からカメラ位置を球面三角形で逆算（Cesium は楕円体ピック実測による固定点反復で微補正）するよう変更。通常の静的 WebView/Export の `cam:`・URL ハッシュ解釈（カメラ空中位置）は変更しない
- **回転時の live ズーム跳びを修正** — geo_webview 側の `mpp3857` が回転で膨らむ axis-aligned bbox 由来だった問題へ対応し、QGIS 側は画面中央水平線の実幅を `mapToPixel` 経由で算出する方式へ変更（geo_webview 4.36.1）。Canvas 側の縮尺換算は中心視線距離と実ビューポート高・実 FOV を使うよう統一
- **Canvas→QGIS 逆通知の座標分離と取りこぼし修正** — `POST /live/camera` の `latitude/longitude` を画面中央地表ピック点とし、カメラ空中位置は `camera_latitude/camera_longitude` へ分離。Cesium の慣性移動で `moveEnd` が遅延・不発になるケースへ備え `changed` デバウンスでも通知。回転は視線方位 `heading` と QGIS キャンバス回転の符号差を逆変換（`rotation=(-heading) mod 360`）
- **live follow の起動時競合とピッチ矯正とのズレを修正** — プロジェクト読込中に処理済みとなった `/live/state` と同じキーのまま初期カメラが後勝ちする競合を `liveRefreshFollow()` で解消。本体の pitch `<-85°` 矯正(-84.99°)と follow 逆算ピッチを一致させ、矯正による中心ずれを防止

## [7.2.0] - 2026-11-23

- **ベースマップ一覧 UI(「すべて展開」「すべて閉じる」+項目行)を全エンジンで統一** — `syncBasemapList` は optgroup が無い select を早期 return で素の select 表示にしていたため、フラットなベースマップ一覧では一覧 UI 自体が出なかった。optgroup 有無に関わらず常時一覧描画へ変更(フラット時も同じ外観)。gsimaps は `syncBasemapList` 未配線だったため import+`rebuildBasemapSelect` で `appendGroupedTitleOptions` による optgroup 化と一覧同期を追加し `.basemap-list` CSS を導入。疑似選択肢「ベースマップなし」「ベースマップ透明」は全エンジンで一覧行として表示される
- **OpenLayers で MultiPolygon 地物の QML ラベルが一切描画されない問題を修正** — `shared/qml-2d.js` のポリゴン内部点取得が `getInteriorPoint()`(Polygon 専用)に固定されており、MultiPolygon では常に null → ラベル全体ドロップ。中空ハロー(bufferNoFill)のラスタライズ経路と centroid フォールバック経路の両方で発生していた。`interiorPtOf()` を新設し MultiPolygon は `getInteriorPoints()` の最大ポリゴン部の内部点を使うよう修正。実機 live プロジェクト(行政区域=全地物 MultiPolygon・bufferNoFill=1)で「テキストが全く出ない」状態を解消
- **gsimaps に QML ラベル描画を実装** — 従来ラベル機構自体が無かった。`injectSakuzuLayer` で `item._qml.labelFor` 有りの場合、iframe 内 Leaflet の permanent tooltip(`qmlLabelElement`)を各地物へ付与。`labelScale` 縮尺範囲は moveend 連動の `syncGsiLabelZoom()` で tooltip 表示を切替(衝突判定なし)。live プロジェクト(6177地物・中空ハロー付きラベル)で動作確認済み
- **live クエリの既定地物数を 2000→10000 へ引き上げ** — `liveQueryFeatures` の `limit:` 指定を全6エンジン×2箇所(addLiveLayer 初回+範囲追従再取得)で統一変更。QGIS 側サーバ既定も 2000→10000 に追随(geo_webview 4.34.1)。上限 20000・live kasc 行の `limit=20000` は従来通り
- **ベースマップ選択の「ベースマップなし」「ベースマップ透明」を全エンジンで選択肢化** — Cesium 専用だった疑似選択肢を maplibre/openlayers/leaflet/gsimaps/navara のベースマップ select 先頭へ追加(値 -1=なし / -2=透明。`syncBasemapList` の一覧 UI にも自動反映)。「なし」=全ベースレイヤ非表示+背景既定(background: 行)、「透明」=全ベース非表示+#map 背景透過(navara は `setGlobeTransparent` で地表メッシュ透明・gsimaps はタイルペイン非表示+コンテナ透過)。`.kasc` の `base: | none`/`| transparent` モード行は初期選択として対応疑似選択肢へ反映、`view:`/`data-base=` の none/transparent 名指定も select 値へ同期(navara の `applyViewBase` は transparent を計算しつつ未適用だった不備を修正)
- **QGIS Live を全 Canvas エンジンで対応** — これまで Cesium 専用だった live 機能を maplibre/openlayers/leaflet/gsimaps/navara へ拡張。(1) **`addLiveLayer` フック全エンジン実装** — QGIS パネル Live タブ「Add to Canvas」(`live.add_layers` キュー)で `/live/features` から geojson エントリを生成・追加。`liveSource` タグでカメラ停止ごとの範囲追従再取得（maplibre/openlayers/leaflet/gsimaps は moveend の `requeryTimer`/`scheduleViewportReload` 経路で `reloadLiveEntry`、navara は全件取得のため再要求時差替のみ）。(2) **Live バッジ**(`mountLivePanel`/`syncLivePanel`)を openlayers/leaflet/gsimaps/navara の `#panel` へ mount(cesium/maplibre は既存)。(3) **liveWritebackEntries** を gsimaps へ配線（レイヤ表示チェック・グループチェック・テーマ適用・フィルタ変更の4経路。他エンジンは既存）。(4) **`sendLayerToQgis`/`sendDrawingsToQgis` を `shared/player-api.js` に追加** — `liveSendFeatures`(POST /live/features)経由でレイヤー GeoJSON・作図アノテーションを QGIS スクラッチレイヤへ投入可能に(cesium は独自 kasugaiApi で既存)
- **`qgis_follow` 制御を追加(QGIS が Canvas 視点へ追従)** — geo_webview 4.34.0 の第3制御フラグ `live.controls.qgis_follow` に対応。OFF の間は `POST /live/camera` を送らない(逆方向追従の停止。QGIS 側でも同フラグで適用をゲート)。controls を持たない旧プラグイン互換で既定 true
- **ドキュメントナビに「QGIS連携」セクションを新設** — サイドバーの「カスタマイズ」直上に V7/V8 をまとめて配置（`1. プロジェクト再現（V7）` = tech/1-1 ハブ＋利用方法・方針・再現範囲、`2. 双方向オーサリング（V8）` = features/v8）。技術資料から QGIS 連携を移出し、`tech/1-2-配信実行形態.html`→`1-1-`、`tech/1-3-設定内部仕様.html`→`1-2-` へリネーム（index.html・ref-*.html・関連リンクを追随）。`tech/1-1-QGIS連携.html` ハブは V7/V8 の2章構成へ拡充、`features/v7.html` 冒頭に V7 基本構成の mermaid 図（①エクスポート/②ライブ再現＋V8 復路）を追加
- **ドキュメントのバージョンテーマを繰り下げ** — 「QGIS 双方向オーサリング」を **V8** として新設（V7「QGIS連携=再現」の往復: `.kasc`→QGIS 復元 `kascImport`・ライブ書き戻し・地物投入・逆通知）。原則「スタイル(.qml)は QGIS で作る」「データ本体の編集・正本管理は QGIS」「Canvas→QGIS の受け渡しは URL ベース」で、残る本格化は Canvas 編集結果の URL 提供→QGIS 読込の往路導線のみ。これに伴い旧 V8(UIカスタマイズ)→V9・旧 V9(ポータル)→V10・旧 V10(解析)→V11 へ番号を繰り下げ（`docs/features/v8.html` は実ページ化、v9/v10/v11.html は各正本へのリダイレクト）
- **Canvas Live の操縦を QGIS 側へ集約(geo_webview 4.33.0〜)** — レイヤ一覧の「QGIS Live」パネルにあった操作(「QGISキャンバスへ追従」「QGISの選択を表示」チェック・「QGISからレイヤー追加」)を廃止し、geo_webview パネルの「Live」タブへ移設。Canvas 側は接続バッジ(緑●=応答あり/直近の追加結果・`live.connected`/`live.disconnected`/`live.following`/`live.added`/`live.addFailed`)のみ表示する。制御フラグの正は QGIS 側 QSettings(`live.controls` が `GET /live/state` で配信)で、Canvas は 400ms ポーリングで適用。レイヤ追加は QGIS 側の `live.add_layers` キュー(seq 連番)を検出して `addLiveLayer` フック(cesium)へ振る。`live:` 行の `| follow` は新規セッション時に `POST /live/controls {follow:true}` で QGIS 側へ1回反映。**注意**: 同一 QGIS ライブセッションに接続した複数 Canvas ビューアには同じ制御が一律適用される(通常の非 live アプリ利用には無関係)。併せて旧「QGIS描画で表示」オーバーレイ(`/live/render` 消費側)を撤去(QGIS 側 API は残置)
- **`/live/features` エンベロープ応答が空表示になる問題を修正(全エンジン共通)** — QGIS geo_webview ライブモードの `geojson:` 行が指す `GET /live/features` は `{ok, layer, count, truncated, geojson:{FeatureCollection}}` 形式で返すが、`normalizeGeoJsonToFeatureCollection` がエンベロープを認識せず空 FeatureCollection に正規化していたため、**ライブ中の全ベクターレイヤが地物0件で描画されていた**。`.geojson` メンバーを持つオブジェクトを再帰アンラップするよう修正(shared/vector-load.js)。`truncated`/`count` メタは引き続き破棄される(描画影響なし)
- **GeoPackage Portrayal(OGC 24-050) の mbstyle を MapLibre 以外のエンジンでも描画適用** — これまで `gpkgext_stylesheets` の mbstyle は MapLibre のネイティブ適用のみで、他エンジンは登録内容の警告通知に留まっていた。`web/shared/mbstyle-style.js` を新設し、mbstyle シートを SLD 変換器と同じ `compileQmlStyle` 互換 spec（`evaluate`/`legend`/`warnings`/`labelFor`）へコンパイルする `compileMbstyle` を追加。`layer_styles`（QML/SLD）を持たない地物表へ GeoDataClass（OGC 24-049 `sa_reference`）紐付けで適用し、MapLibre 内の `gpkgSheetApplies` 判定を `gpkgSheetAppliesToTable`/`selectGpkgMbstyleSheets` として shared 化（maplibre/vector-load/cesium が同一判定）。対応サブセット: fill/line/circle の色・透過・幅・破線、symbol の `icon-image`（`gpkgext_symbols` BLOB・`symbol_content`・mbstyle `sprite` URL を ImageBitmap 化して icon marker へ）・`text-field`/`text-size`/`text-color`/halo/anchor/offset → `labelFor`、レガシー＋式 filter（get/has/in/match/case/step/interpolate/比較演算等）、`minzoom`/`maxzoom` → 縮尺範囲（`qml-style.js` に `setEvalScale`/`evalScaleDenom` の評価縮尺オーバーライドを追加）。`gpkgext_fonts` の TTF/OTF は FontFace で DOM 登録（glyphs pbf は MapLibre 専用のまま）。未対応要素（fill-pattern/line-gradient/heatmap/raster/fill-extrusion/未対応演算子等）は `warnings` で通知。`style=` 外部指定・layer_styles 優先順位は従来通り（埋め込み Portrayal はそれらが無い表のみ）。配線: `compileEmbeddedStyle` に `loaded.mbstyle` 分岐、`vector-load.js`（gpkg:/duckdb:+format=gpkg 両経路）の `result.mbstyle`/`mbstyleSymbols`/`mbstyleFonts`/`item._gpkgPortrayal{mode:"compiled"}` 付随、openlayers/leaflet/navara の `embStyle` 判定拡張、cesium `loadGeoPackageAsGeoJson` else 分岐で `gpkgWorkerCall("style")`→compileMbstyle、Worker `cmd:"load"` 戻り値へ解決済み `table` 追加（module/blob 両 Worker パリティ）、cesium `listLayers` entry へ `gpkgPortrayal` 露出。GSI Maps は共有 spec を消費しないため警告のみ（probe `gap()` 記録）。検証: `probe-gpkg.mjs` 全エンジン — cesium 39/39・openlayers 39/39・leaflet 39/39・maplibre 43/43・navara 37/37+GAP2・gsimaps 38/38+GAP1（フィクスチャの mbstyle を fill/line/gpkgsym 含む5レイヤ+`curves` 表 GeoDataClass 紐付けへ拡張し、新規 `app.mbstyleCompiled` で変換 spec の実適用を確認）
- **cesium で gpkg 埋め込みスタイル(layer_styles の QML/SLD)の凡例が出ない問題を修正** — `getLayerLegend` が `item.styleUrl` 有りの時だけ `qmlStyle.legend` を参照していたため、styleUrl 無しで `qmlStyle` が設定される gpkg 埋め込み経路は凡例フォールバック(空ラベル1件)になっていた。`qmlStyle.legend` を styleUrl 有無に関わらず参照するよう修正（probe-gpkg cesium `style.qml`=高/低・`app.sldApply`=線(既定) PASS → 38/38）
- **maplibre の gpkg Portrayal(mbstyle/symbols/fonts/sprite)適用を堅牢化** — `applyGpkgPortrayal` はレイヤ登録後も非同期で継続するため、適用途中の状態を外部から判別できず、worker `style` cmd・CDN import・`FontFace.load`・sprite fetch が応答無しの場合は `await` が返らずレイヤ登録パイプライン全体が停止し得た。`item._gpkgPortrayal.done` 完了印（先頭で `false`・全終端で `true`・失敗時 `error` 付き）を追加し、外部取得へ個別タイムアウト（registry 20s・symbols 15s・fonts 20s・sprite 10s）を設定。`listLayers` の `gpkgPortrayal` で適用状態・完了を照会可。probe-gpkg は maplibre のみ `done` 待機を追加し flaky を解消 → 42/42・cesium 38/38 で安定
- **maplibre/openlayers/leaflet/navara で `.qml` サイドカーが適用されない問題を修正** — `probeQmlSidecar` がサイドカー `.qml` を検出して `item.styleUrl` をセットしても、埋め込みスタイル(`embStyle`)無しの経路では `compileEmbeddedStyle(null)` が呼ばれ `item._qml` が null のままスタイル未適用だった（`probe-fgb-style` の `C.leaflet.sidecar` FAIL で検出。Cesium は `item.styleUrl` 経由で正常だった）。4エンジンのスタイル解決を `opts.style → embStyle → item.styleUrl(サイドカー)` の三段に修正。検証: `probe-fgb-style` 13/13 PASS（サイドカー magenta・明示 style cyan が全エンジンで適用）
- **検証プローブの環境依存を解消** — `probe-leaflet-mvt` は `L.VectorGrid` 遅延ロード前の `instanceof` 参照でクラッシュ、`setView` 後の `#latitude=` ハッシュ書換（same-document nav）で実行中 `evaluate` が破棄される問題をガード＋ナビ待機で修正（MVT/PMTiles/TileJSON/属性クリック全項 PASS）。`probe-fgb-range` は初期カメラ位置に依存し `広域<狭域` 前提が崩れる flaky を修正（全球広域へ移動して baseline を取得してから狭域と比較・8/8 PASS）。`user-panels-verify` Phase Q は `:8089/status`（存在しないエンドポイント）を見て「QGIS未稼働」と誤判定していたのを `GET /live/state`＋geo_driver `/api/health` の2面検出に修正し、未検出時は `qgis-session.mjs ensure` で実機 QGIS を自動起動して再試行するよう変更（`/api/command` は存在しない。pyeval は geo_driver `POST /api/pyeval`・Bearer 認証を使用）
- **Cesium の `duckdb:`/`sql:`/`ogrsql:` 行で `site=`/`order=`/`list=` 等のプラグイン向けオプションが失われる問題を修正** — Cesium の duckdb/sql 行パーサは `where=`/`lon=` 等の専用フィールドのみ取り出し `item.opts` を生成しなかったため、`site=形式` を付けても `listLayers().options` が空でカスタムレイヤの site 集約・フィルタメンバー化から外れていた。duckdb 行は全 `key=value` を `item.opts` へ保持（汎用ベクター行と同規則）、sql:/ogrsql: 行は末尾オプションとして `site=`/`order=`/`list=`/`legend_order=`/`filter_*` を認識して `opts` へ保持（クエリ文字列への混入を防止）。検証: `.testtmp/formats/`（15形式・site 集約フィクスチャ）で全5エンジン 90/90 PASS
- **フィルタタブのフィールド切替時チェックを「表示中の地物」から採取するよう変更** — `kasugaiApi` に `getLayerFilteredGeoJson(idOrTitle)` を追加（`getLayerGeoJson` は検索引用途のフルソースを返す設計のまま、`where=` 適用後の表示地物のみを返す別 API。クエリ系レイヤーはクエリ適用済みソースをそのまま返し二重フィルタしない）。**全エンジン対応**: Cesium は `applyClientWhere`、maplibre/openlayers/leaflet/navara は `shared/player-api.js` の新フック `getEntryFilteredGeoJson` 経由で各エンジンの既存 where= 評価関数（maplibre/leaflet `applyClientWhere`・openlayers `clientWhereGeojson`・navara `whereFilteredGeojson`。属性テーブルの「フィルター反映」表示限定も含む）へ配線。フィールド/サイト切替時のチェックは表示中地物に実在する値のみチェックするよう修正 — 別フィールドのフィルタ適用中に切り替えても「実際に見えている値」が選択状態になる。`getLayerFilteredGeoJson` 非対応の古いホストでは従来の式ベース復元へフォールバック。併せて AI チャットのツール面にも `getLayerFilteredGeoJson` を登録（`getLayerGeoJson`＝フルソースと区別し「表示中の地物」照会が可能。公開は kasugaiApi の関数有無で自動ゲート）
- **フィルタタブの初期値・フィールド切替時のチェック状態を実態に一致させるよう修正** — 従来は旧フィールドのチェック値をそのまま引き継いだため、フィールド変更で値が重複せず全チェックOFFになり「表示(全地物)と選択(0件)が異なる」状態になっていた。フィールド/サイト切替時は適用済み `where=` から再シードするよう変更: 同フィールドに IN/NOT IN 適用中→その値のみ、常偽式 `1=0`→0件、フィルタ無し/別フィールド適用中→全チェック(そのフィールドは無制限)。再列挙時のチェック保持は同一フィールドのみに限定
- **フィルタタブの複数選択で「チェックした値だけが表示される」に統一** — 従来の「0件選択=フィルタ解除=全表示」は全選択(IN全値=全表示)と全解除がどちらも同じ見た目になり「地図が変わらない」状態だった。0件選択は IN で常偽式 `1=0`(全地物非表示)・NOT IN で解除相当(`where` クリア=全表示)として適用し、全選択/全解除で地図が正反対に変化するよう修正。レイヤへ適用済みの `where=1=0`/`1=1` も UI 状態(0件/全件チェック)へ復元。フィルタ無し(未適用)は「全チェック=全表示」が実態として初期表示される(QGIS Filter タブも同仕様に同期)
- **フィルタタブの「全選択」「全解除」が地図状態を巻き戻すエコー不具合を修正** — Canvas 側のフィルタ変更は `/live/writeback` で QGIS `subsetString` へ反映されるが、書き戻し後の遅延シグナルや QGIS 側の再エクスポートが古い `where=`/`filter_values` を持つ `.kasc` を再適用し、チェック状態と地図フィルタを巻き戻していた。QGIS 側 `live_sync` の抑止を書き戻し後 2 秒の時間窓に延長し、writeback 適用時にフィルタパネル状態(`_filter_panel_state`)へも `where=` を同期して古い `filter_values` の再出力を防止。併せてプラグイン再初期化時はユーザーの直前選択(`window.__kascFilterSel`、全解除=0件を含む)を `filter_values` プリセットより優先するよう修正
- **custom-layer プラグインに「フィルタ」タブを追加** — QGIS WEBVIEW の Filter タブと同じ構成の site 共通フィルタ。サイト選択→全メンバー共通属性(数値は `(num)` 付記)を列挙し、`where=` 式を `api.setLayerFilter` で一括適用/解除。数値は演算子(= != < <= > >=)+数値入力、その他は = / != + 既存値(datalist)、「複数選択」で IN/NOT IN+既存値チェックリスト(「全選択」「全解除」ボタン付き)。値の列挙は適用中フィルタを一時解除して全件から収集(geojson: 等フルソース保持型は解除不要)。`setLayerFilter`/`getLayerGeoJson` 非対応エンジンではタブ自体を出さない。`plugin:` 行の `filter_*` オプション(filter_site/filter_field/filter_multi/filter_op/filter_values/filter_value)を読み、QGIS WEBVIEW Filter タブの選択状態を初期選択として復元。さらにレイヤへ適用済みの `where=` 式をパースして選択状態を復元(適用済みが実際のデフォルトとして優先)。選択時点で即適用(「適用」「クリア」ボタン共に廃止・値/演算子/複数選択の変更でデバウンス適用・値0件=全解除/入力クリアはフィルタ解除として即反映)
- **player-api `setLayerFilter` を全ベクター型へ拡張** — 従来はクエリ系(gpkg/duckdb/flatgeobuf 等)のみ対応で geojson: 等のクライアント評価型が `unsupported` だったのを、where= 対象の全ベクター型(geojson/layer/csv/kml/shp 等)へ拡大。`opts.where` 設定 + インスペクタの .kasc 行へ `where=` を書き戻し(`rewriteKascLineOpt`) + `layers-changed` 発火。sql:/ogrsql: のクエリ全文差し替えは従来通り
- **ポイント・ラベルの地形/3D Tiles ドレープを修正(Cesium)** — Cesium の `GeoJsonDataSource` は座標が2要素の billboard にしか `CLAMP_TO_GROUND` を付けないため、z 付き座標(PointZ 等)のポイント・QML 由来のラベル/補助 billboard・クラスタバッジがドレープ設定時でも地表へ張り付かなかった問題を修正。entity 経路で billboard/label/point へ `heightReference`(ドレープ先に応じ TERRAIN/3D_TILE/GROUND)を明示付与し、QML レンダラにも `clampRef` を追加してマーカー・ラベル・シャドウ・ダイアグラム・ラインデコレーション・GeometryGenerator マーカー等の全補助エンティティへ伝播。`cluster=on` のクラスタバッジも同様にクランプ。検証: `web/projects/drape_points/` + `web/verify/results/probe-2026-11-18-drape-points.mjs`(7/7 PASS)
- **QML ラベルの自己障害物衝突を修正** — `obstacle="1"` + `fitInPolygonOnly`/`centroidInside` 系ラベルが全て非表示になっていた問題を修正。ラベル declutter が地物自身のポリゴン bbox を障害物として登録し、自ポリゴン内に置かれる自分のラベルも障害物と衝突判定して全滅させていた。QGIS(PAL) と同じく「地物自身の障害物はその地物のラベルには適用しない」よう、障害物に所有者 entity をタグ付けして衝突判定でスキップ（Cesium `declutterDataSourceLabels`・Leaflet `syncLabelZoomVisibility` の2箇所）。他地物・他レイヤーの障害物は従来どおり有効
- ベクターデータ形式を8系統追加（`.kasc` 行タイプとして全エンジン共通の `shared/vector-load.js` 全件読み込み系へ統合、GeoJSON 正規化で描画）:
  - `gpx:` — `@tmcw/togeojson` で trk/wpt を GeoJSON 化
  - `topojson:` — topojson-client でトポロジー復元（複数オブジェクト展開）
  - `czml:` — CZML パケット→GeoJSON 変換（時系列 position は軌跡 LineString、point/polygon は地物化）
  - `esrijson:` / `arcgis:` — ArcGIS REST JSON → GeoJSON（wkid 3857 等の座標系も自動補正）
  - `geojsonl:` / `ndjson:` / `jsonl:` — 行区切り GeoJSON を逐行パース
  - `wkt:` — WKT テキスト（1行1地物 or 全文1地物）をパース
  - `wkb:` — バイナリ/hex WKB を既存 WKB デコーダでデコード
  - `igc:` — `ol/format/IGC`（CDN 遅延ロード）でグライダー飛行ログを軌跡 LineString 化（XYM の時刻を properties.time へ保持）
  - `polyline:` — `ol/format/Polyline` でエンコードポリラインをデコード（`factor=`/`geometryLayout=` 指定可）
  - `gml:` — `ol/format/{WFS,GML}` で OGC GML/WFS XML をパース（`axisorder=lonlat` で座標順入替対応）。`wfs:` の JSON 非対応サーバー応答もこの経路へ自動フォールバック
  - 対応範囲: `shared/kasc.js` の行分類・全6エンジンの `VECTOR_TYPES`・Cesium `vectorDecoders`/レイヤ行生成/`LEGEND_VECTOR_TYPES`・`ogrFileType`/`ogrFileTypeByPath`/`ogrSourceCandidates`・ファイル取込の拡張子→型マップ（`.gpx`/`.topojson`/`.czml`/`.esrijson`/`.arcgis`/`.geojsonl`/`.ndjson`/`.jsonl`/`.wkt`/`.wkb`/`.igc`/`.polyline`/`.gml`）
  - ol フォーマット出力の安全弁: GeoJSON 化時に非有限座標(null/NaN)・3要素超を除去（Cesium DeveloperError・Leaflet Invalid LatLng の発生防止）
  - 検証: `web/projects/format_test/`（10形式のフィクスチャ .kasc）＋ `web/verify/results/probe-formats.mjs` で全6エンジン実描画確認（Cesium 10 ds・MapLibre 10 sources/30 layers・OpenLayers 10 vector layers・Leaflet 22 layers・Navara 10 layers・GSI Maps 10 sakuzu items）
- Cesium: `kml:`/`kmz:`/`gpx:`/`czml:` 行をネイティブ DataSource で無変換読み込み（プレーン行のみ・`style=`/`heat=`/`where=`/`render=` 指定時は従来の GeoJSON 経路）。KML の &lt;Style&gt;/バルーン・CZML の時系列アニメーション（viewer.clock を ds.clock へ同期）を保持。epoch 未指定の時刻付き CZML は既定 epoch を補完。属性一覧・検索索引用の `item.geojsonSource` は shared 変換で併存し、ネイティブ読み込み失敗時は GeoJSON 経路へフォールバック
- ドキュメント: `docs/use/1-10-マルチエンジン.html` にエンジン別対応データ形式マトリクスを追加（●＝無変換ネイティブ・〇＝GeoJSON 正規化・△＝変換コスト大・×＝未対応 の段階表示。deck.gl は 3dtiles: 行と 3D Tiles ドレープコピー専用である旨を明記）
- maplibre-gl 6.18.0 → 6.19.0・leaflet.heat 0.2.0 → 1.0.1 へ更新（`leaflet-heat-global.js` ビルド採用。実ロード検証済み）
- ドキュメント: `docs/data-recommend.html` の概要に「WEBVIEW連携」を明示 — geo_webview のベクター出力形式スイッチ（「ネイティブ（そのまま参照）」= `native`・既定 / 「推奨（FlatGeobuf → canvas_data/）」= `recommended`）で出力されるデータの扱い（SPEC.md「ベクター出力形式（native / recommended）」「.kasc 行の生成規則」）へのリンクと、スイッチ→`.kasc`+`canvas_data/`→Canvas 描画の流れの mermaid 図を追加
- **プロジェクトデータフォルダ名を `DATA/` → `canvas_data/` に統一** — geo_webview 出力先（旧 `link_files` 分岐の `DATA/`/`canvas_data/` 2系統）と Canvas 自身の `projects/<id>/DATA/` を `canvas_data/` に一本化
  - サーバー: `/api/files`（一覧・書き込み・削除）の基準を `projects/<id>/canvas_data/` へ変更し、レスポンスに `dataDir`（実フォルダ名）を追加。`canvas_data/` が無く `DATA/` のみの旧プロジェクトは `DATA/` を継続利用（後方互換）
  - 納品用ローカル化（`POST /api/cloud/localize`）: 出力スコープを `_local/canvas_data/`（共有・`../canvas_data` 参照）/ `_local/<dir>/canvas_data/`（専用・`canvas_data` 参照）に変更。複製元が旧 `DATA/` 構成でも `DATA/x`・`../DATA/x` 参照を `canvas_data/local/x`・`../canvas_data/local/x` へ集約して書き換え、新 `canvas_data/` 参照も同様に扱う
  - web: 裸レイヤー名解決（`vector-load.js`/`kasc_loader.js`/Cesium `resolveOgrSqlFromRef`）は `canvas_data/` 候補を優先し `DATA/` もフォールバック。SQL リテラル・`.kasc` 参照分類（`absolutizeKascRefs`・`resolveProjectSql`）は `canvas_data/` と旧 `DATA/` の両名を受理。`saveDataFile`/`saveToDataDir`/`listDataFiles` は実フォルダ名を返し、`fly_geojson:` 行・ファイル追加の参照生成はそれを使う
  - `web/projects/*/DATA` フィクスチャ・同梱 .kasc 参照・`test-results/qml-verify` を `canvas_data/` へリネーム。i18n(8言語)・各エンジン index.html の UI 文言・docs/・AGENTS.md を同期
  - geo_webview 側は出力データフォルダを常時 `canvas_data/` に統一（SPEC.md・docs/・i18n・スキル・verify 資産も同期済み）
- **地物選択ハイライト（クリックした地物の強調表示）を全6エンジンに実装** — これまで Canvas 側クリックは属性パネル表示のみで地物の可視選択が無かった（QGIS→Canvas 方向の黄色オーバーレイのみ存在）。`web/shared/selection.js` を新設し「表示>一般」タブへ選択モード（指定色/反転）・選択色・線幅・塗り不透明度の設定 UI を追加。地図上クリックでピックした地物を選択オーバーレイで強調（空白クリックで解除・再クリックで置換）。反転モードは地物の元描画色を反転した色で表示（取得不能時は指定色フォールバック）。QGIS→Canvas の既存選択オーバーレイも同じ設定色へ統一。エンジン別実装: Cesium は `kasugai-selection` CustomDataSource + 3D Tiles 地物の `feature.color` 上書き・MapLibre は `local-sel` ソース+fill/line/circle レイヤ・OpenLayers は zIndex 941 VectorLayer・Leaflet/GSI Maps は L.geoJSON オーバーレイ・Navara は色別 source+layer
- **OpenLayers でプロジェクト再描画時に固定オーバーレイが消える問題を修正** — `renderProject` の `map.getLayers().clear()` が計測ツール（zIndex 900/950）・QGIS選択（940）・ローカル選択（941）レイヤも除去し、再登録する経路が無かった。`fixedOverlayLayers` で保持して clear 後に再登録
- **Navara で地物クリック直後に選択が即解除される問題を修正** — `view` のイベント発火順が `featureClick`→`click`（コードが想定していた逆順）のため、click ハンドラの「空白クリックで解除」が同じジェスチャの featureClick 直後の選択を消していた。featureClick タイムスタンプで同ジェスチャを判定し抑止
- **塗りつぶし無しポリゴン内部・反転マスクの穴がクリックで拾えない問題を修正（全エンジン）** — (1) `no_brush` 等で塗りが無いポリゴンはレンダリング hit-test に内部が乗らず、内部クリックが空白扱いになっていた。(2) `invertedPolygonRenderer` の生成マスク（世界矩形−地物穴）は地物の外側領域でもヒットし、選択すると世界サイズのハイライトになっていた。`web/shared/spatial-ops.js` に `pointInFeature`/`logicalPickGeom`/`isWorldMaskedGeom` を追加し、ソース地物の論理ジオメトリ（マスクの世界矩形外環を剥がした元形状）で包含判定フォールバックを実装。マスク領域ヒットは論理形状外として除去、穴（元地物位置）・塗り無し内部は包含判定で拾う。選択ハイライトにも論理ジオメトリを使う（Cesium は entity `_qmlInvHier` 復元・MapLibre はタイル切り抜きで外環が変形するため `item._qml.inverted` フラグで判定）。Leaflet/GSI Maps はマスク地物の featureClick を包含フォールバックへ委譲、Navara は `_geojson`（マスク非適用コピー）で判定

## [7.1.0] - 2026-11-15

- AI チャットの QGIS Live MCP 接続を自動化: 起動時に稼働中の QGIS Live Driver セッションを検出して `qgis-live` を自動登録・接続（15 秒間隔で最大 6 回の再試行）。データソース一覧で OFF にした場合は自動接続しない。「起動中の QGIS に接続」ボタンは手動での再検出・再接続用として `shared/qgis-ogr.js` の `ensureQgisMcp()` 経路に統合し、検出ロジックの重複を解消
- `/api/qgis-live/discover`・`/api/qgis-live/mcp` のセッション生存確認を並列化: 死んだセッション残骸が溜まると逐次確認で「件数 × 2 秒」（実測 17 件で 34 秒）待たされていた問題を約 2 秒へ短縮。採用は優先順位最小の生存セッションで逐次版と同一結果
- QGIS Live 操縦パネルをレイヤ行と同じ 1 行コンパクト表示に修正: `.control-panel input` の包括ルール（width:100%・min-height:30px）でチェックボックスが巨大化しラベルが潰れていた問題を解消
- ドキュメント: `features/v6.html` を V6（マルチエンジン）概要ページ化し index.html から分離、index.html に V7 概要画像・概要動画と QGIS連携セクションを追加
- 参照の無い旧サンプル `web/projects/default_local` を除去

## [7.0.0] - 2026-11-15

- `where=` を「行の最終オプション・値は改行まで」の厳格規約へ変更: 式中の `|`（`||` 連結・`'a|b'` リテラル等）をそのまま書けるようになった。`off` や他の `key=value` は `where=` より前に置く（`view:` の `;where=` は行内トークンのため対象外・値に `|` は書けない）。`shared/kasc.js` の `splitKascTail` でパースを統一し、インスペクタ/テーマ/ビュー書き戻しも `where=` を行末へ出力
- `where-eval.js` に `||` 文字列連結演算子を追加（左結合・NULL 伝播）。`"市区町村" || ' ' || "大字" = 'x'` のような OGR SQL 式が geojson: 等のクライアント評価系でもそのまま絞り込める。geo_webview 側も `||` 含有 subsetString を `where=` へ送出するようになった（単独 `|` のビット演算・`%` は引き続き非対応で GeoJSON 焼き込み）
- タスク指向ポータル（全6エンジン）: `.kasc` に `portal:`/`view:`/`link:`/`html:` の4行形式を追加し、レイヤー管理ではなく目的別の大きなカード/ボタンで GIS 業務を完結させるポータル画面を実装（`shared/portal.js` が cesium/maplibre/openlayers/leaflet/gsimaps/navara へ同一UIを提供）
  - `view: 名前 | desc= | img= | cam= | base= | レイヤ[;style=][;where=] | *`: 可視性・スタイル差替・フィルタ・カメラ・背景を束ねた目的別プリセット（`theme:` の発展形）。カード押下で一括適用しポータルを閉じる。解除は適用前スナップショット（表示・フィルタ・スタイル・カメラ・ベースマップ）へ完全復元
  - `link: 名前 | url= | desc= | img=`: 外部サイト/データへのリンクカード（↗ バッジ・新規タブ・http(s)/mailto のみ）。`view:` カードと宣言順で混在
  - `portal: on|off | title= | open=auto|manual | html=`: 起動時自動表示・🏠ボタン常駐（宣言なしでも既定ガイドを表示）・`html=` でボディ全体をカスタムHTML化
  - `html: タイトル | <HTML>|ファイル|URL`: ポータル内HTMLセクション（サニタイズ済み・宣言順）
  - カスタムHTML内の `data-view`/`data-link`/`data-cam`/`data-base`/`data-clear`/`data-close` 属性で宣言的にGIS操作（cam/base/clear はポータルを開いたまま）
  - 🏠ボタンはアイコンのみ。適用中ビューはハイライト＋ツールチップ表示
  - bridge API: `listViews()`/`applyView(name)`/`clearView()`/`openPortal()`/`closePortal()`
- `where=` を全ベクター行で使用可能に: `shared/where-eval.js` 新設（SQL WHERE サブセット評価器。`= != <> < <= > >=`・`AND/OR/NOT`・括弧・`IN`・`BETWEEN`・`LIKE/ILIKE`・`IS NULL`・`"識別子"`/`'文字列'`/日本語裸属性名）。クエリ系（duckdb/sql/gpkg）は従来通り SQL、非クエリ系（geojson/geoparquet/flatgeobuf/kml/shp 等）はクライアント評価で描画のみ絞り込み（属性一覧・検索は全件対象を維持）。`where=` はインスペクタ行へも同期

## [6.24.0] - 2026-11-08

- QGIS ライブ連携 逆方向オーサリング・データ投入(geo_webview 4.11.0
  と対):
  - `.kasc → QGIS` 書き戻し: インスペクタでの表示トグル・テーマ適用・
    ⏷フィルタ変更・インスペクタ適用を 0.8 秒デバウンスで
    `POST /live/writeback` へ構造化状態
    ({title,visible,where}+theme 名)として送信。QGIS 側で
    レイヤツリーのチェック・subsetString・同名マップテーマへ反映
    される(shared/live.js `liveWritebackEntries`。cesium/maplibre/
    openlayers/leaflet/navara 対応)
  - Canvas → QGIS 地物投入: ツール「作図」パネルの「QGISへ送信」で
    スケッチを、「エクスポート」パネルの「QGISへ送信」で選択
    レイヤーの GeoJSON を `POST /live/features` で QGIS へ投入。
    QGIS 側ではスクラッチ(memory)レイヤとして「Canvas」グループへ
    追加され、同名再送は置換。投入された地物は live sync の差分
    エクスポートで Canvas へ往復する
  - kasugaiApi(cesium)に `sendLayerToQgis(idOrTitle)`/
    `sendDrawingsToQgis()` を追加。geo-tools API にも
    `sendAnnotationsToQgis`/`sendLayerToQgis` を公開

## [6.23.0] - 2026-11-07

- QGIS ライブ双方向連携(geo_webview 4.9.0 と対・#62):
  - `.kasc` の `live: <QGIS HTTPサーバ base URL>` 行を新規パース
    (shared/kasc.js)。同じ場所の `live.json` マニフェストを 1.5 秒
    ポーリング、またはローカルアプリの `/api/command` へ届く
    `liveSync` プッシュで差分を即時検出(shared/live.js 新規)
  - `.kasc` テキストが変わっていなければ変更レイヤのみ再読込
    (cesium=DataSource 差替・maplibre=source.setData)。構造変化時は
    全体再適用(カメラ位置は維持)。openlayers/leaflet/navara は
    全体再適用のみ
  - **逆方向(Canvas → QGIS)**: カメラ停止時に `POST /live/camera` で
    QGIS キャンバスへ中心/縮尺/回転を逆通知、地物クリックで
    `POST /live/selection` で QGIS レイヤ選択を逆通知
    (選択通知は cesium/maplibre のみ)

- AI オーケストレーション「起動中の QGIS に接続」(管理 → AI →
  データソース・Cesium): `/api/qgis-live/discover` が稼働中の
  QGIS Live Driver セッションを `~/.qgis-live/` レジストリから
  自動検出し、`/api/qgis-live/mcp` 専用リレー(QGIS 側は CORS 非対応+
  Bearer 必須のため、検出セッション宛て限定でトークンをリレー付与)
  経由で QGIS の `/mcp` を AI チャットの MCP サーバーとして
  ワンクリック登録。`qgis_describe_plugins` でプラグイン機能を
  自己発見し `qgis_bridge_call` で `kasugaiExport` 等を実行できる。
  QGIS 再起動でポート・トークンが変わってもセッション再解決で追随

- FLY ルート(geo_webview 4.8.0 アトラス出力・4.10.0 3Dアニメ出力と対):
  - `fly_geojson` を NON_LAYER_TYPES に追加(テーマ適用でルート行が
    `| off` になる既存不具合の修正)
  - プレイヤー(shared/player-api.js)が点ごとの高度を zoom ではなく
    height として渡すよう変更。`path.zoom` 明示時のみ固定 zoom、
    高度が無ければ従来の換算 zoom へフォールバック(アトラス巡回等の
    可変縮尺ルートに対応)

- QML 2D レンダリング強化(qml-2d.js/qml-style.js):
  - `invertedPolygonRenderer`(地物の外側を塗るマスク)を
    「世界矩形 − 地物リング(穴)」ポリゴンで再現
    (Cesium/MapLibre/Leaflet/OpenLayers)
  - パターン系塗りつぶし(hatch/linePattern/pointPattern/imagePattern/
    gradient)をタイル canvas の CanvasPattern で再現
  - 複数ラインシンボルレイヤ(ケーシング)の描画順・CentroidFill・
    マーカーオフセット+アンカー点のピクセル正規化
  - 装飾ライン(MarkerLine/HashLine/ArrowLine)を補助エンティティで
    近似描画(Cesium)

- MCP 書き込み系ツールの推定に `eval`/`reload` を追加:
  `qgis_pyeval` 等の実行系ツールを「書き込み系ツールも AI に公開
  する」ゲート＋実行ごとの確認ダイアログ対象へ

- bridge-hub(Rust 製 `bridge-hub.exe`)更新 — `web/download/` の
  配布物を同梱版へ再ビルド

## [6.22.0] - 2026-11-07

- QGIS連携: `?kasc=<zip のURL>` で .kasc+DATA/ の ZIP をブラウザ内で解凍して
  直読可能に(Cesium)。`kasczip://<id>/<path>` メンバ参照を `blob:` URL
  (resolveKascUrl 経由)または fetch シムで解決。geo_suite の `qgis:` と同構造
- マップテーマのスタイル再現(geo_webview 4.6.0 と対): `theme:` 行の
  タイトルに付く `;style=DATA/x.qml` をパースし、テーマ適用時に
  対象レイヤーの .qml を差し替えて再適用(Cesium エンジン。
  `theme.styles` = 正規化タイトル→相対パスのマップ)
- QGIS 連携エクスポートの受け側を強化(geo_webview 4.5.0 と対・Issues #49-61):
  - `group:` 行を追加: レイヤ一覧のグループ折りたたみ初期状態を再現(#59)
  - `terrain:` 行を追加: `exaggeration=` で地形/3D Tiles の垂直誇張(#60)
  - `cam:QGIS3D` 行(保存済み3Dビューのカメラ姿勢)をカメラプリセットとして扱う(#60)
  - ベクター行(geojson/gpkg/duckdb 等)の `opacity=` を QML/既定スタイルの
    色アルファへ乗算してレイヤ透過度を再現(#58)
  - `time=`/`time_end=` は既存機構で受領(#57)、`heat=`/`cluster=` も既存経路(#54)
  - .qml の属性表示メタ(<aliases>/<attributetableconfig>/<previewExpression>)
    を解析し、属性一覧の別名表示・非表示列・列順へ反映(#56)
  - .qml ラベルの <text-buffer>(ハロー)を子要素から読むよう修正し、
    <placement> のオフセット/回転・<rendering> の縮尺依存を解析(#55)
  - ラスタ焼き付け `image:` 行(bbox=)・`geotiff:` の `bands=` 既存経路で受領(#52/#53)

- `.kasc` 全レイヤ行に `minScale=`/`maxScale=`（縮尺表示）を追加。
  geo_webview が出力する QGIS レイヤの縮尺表示設定（minimumScale=引き側
  限界・maximumScale=寄り側限界）を受け取り、各エンジンで表示/非表示を
  切り替える。Cesium はカメラ高→疑似縮尺、2D エンジンは解像度/ズーム換算。
  QML ルール由来の縮尺範囲（scalemindenom/scalemaxdenom）とは積集合で併存

- QGIS 3D シーンの再現(#60・Cesium):
  - `scene3d:` 行: `background=#RRGGBB`/`skybox=`/`shadows=` をシーン
    背景・skyBox 表示・shadowMap へ反映(`ao=`/`edl=` は保持のみ)
  - `light:` 行: `az=`/`el=`/`intensity=`/`color=` を DirectionalLight
    ＋地形ライティングへ適用(光源方向ベクトルを ENU→ECEF で変換)
  - ベクター行の `extrude=`/`z=` をポリゴンの height/extrudedHeight へ
    (QGIS 3Dベクターレンダラの立ち上げ相当。render=primitive 経路では無効)
- テーマ `;style=` の URL 解決を `resolveProjectUrl` へ統一し、
  `?project=`・外部登録プロジェクトで .qml 差替が基準パスを誤る不具合を修正
- QML ラベル再現の精度向上（実QML出力との整合検証に基づく一括修正）:
  - `overlapHandling`/`multipartBehavior`/`fitInPolygonOnly`/`allowDegraded`
    の実属性名に対応し、declutter 発動経路を全データソース+postRender 再判定へ強化
  - `fitInPolygonOnly` を画面投影ベースの厳密・動的判定へ（ズーム連動）
  - ラベル初期表示のちらつき防止（declutter 対象は生成直後に非表示）
  - ラベル衝突判定の幅見積もりを全角対応・非表示ラベル再表示バグ・
    シャドウ変数参照順(TDZ)を修正
  - fontWeight/namedStyle/角丸背景/MapUnitScale/HTML/置換スイッチの
    読み取り漏れ対応(#62)、overlapMode(QGIS 3.44+)の displayAll/allowDegraded 写像
  - 地物オプション(multipart 最大パート・地物内収まりラベル)対応

## [6.21.0] - 2026-11-07

### Added

- **☁「CDN版で開く」（アプリ版 → CDN 逆ハンドオフ）** — 🖥 の左に追加（アプリ版のみ表示・localfs プロジェクトは非表示）。表示中の .kasc をローカルサーバー配信（`127.0.0.1:8510/projects/…`）のまま CDN ホスト版エンジンで開く — エンジンはCDN・データはローカルの逆方向で、ビューハッシュの視点も引き継ぐ
- **`/api/browser/lna`＋管理パネル「ブラウザ連携」セクション** — Chrome/Edge の `LocalNetworkAccessAllowedForUrls` ポリシーへ `yamamoto-ryuzo.github.io` の LNA 事前許可を GET/POST/DELETE で管理（HKCU・既存エントリ温存・ブラウザ再起動で反映）。CDN→ローカル接続の権限プロンプトを不要化するブートストラップとしてアプリがブラウザ環境を整える
- **インストーラで LNA ポリシー事前登録** — 既存エントリを壊さない空きスロット走査で Chrome/Edge 両方へ書込み、新規導入は権限プロンプト自体が出ない。アンインストールで自前エントリのみ除去

### Fixed

- **🖥「アプリで開く」が起動中アプリで見えない問題を修正** — `mode:"running"`（register+switchProject）は既存タブ内で切り替わるだけで、アプリのブラウザタブが無いとハンドオフが不可視だった。`window.open` でアプリ URL を新規タブでも開くよう変更（launched は exe 側が開くため除外）

## [6.20.1] - 2026-11-07

### Fixed

- **🖥「アプリで開く」が LNA 未許可環境で無反応に見える問題を修正** — 公開 https サイトからの `127.0.0.1` 接続にはブラウザの「ローカルネットワークアクセス」権限が必要だが、未許可（prompt/denied）では geosuite-hub(8514)・ローカルアプリ(8510) の疎通が全て失敗し、最終フォールバックのインストーラ DL がポップアップブロック等で見えず「押しても何も起きない」状態になっていた。ローカル疎通が全滅した際に権限状態を照会し、prompt/denied なら許可手順（サイト設定で許可→再読み込み）を案内するダイアログへ変更（権限 API 非対応ブラウザでは従来通りインストーラへ。i18n `app.localNet*` 8言語）
- **`?kasc=` リモートプロジェクトで配信元が死んでいる時の警告** — 🖥 実行前に `.kasc` の到達可否を確認し、取得不能なリモート URL はアプリ側でも失敗するため開かず ⚠ で警告する

## [6.20.0] - 2026-11-11

### Added

- **CDN/ホスト版 → アプリ版ハンドオフ（🖥「アプリで開く」ボタン）** — ベースマップバー（🌐 Google Earth の左）に追加。geosuite-hub(8514) 到達時は `POST /canvas/open` で `.kasc` を書き出してアプリへ渡す（起動中は `register`+`switchProject`・未起動は exe 起動・未導入はインストーラ案内 — GeoSuite CV ボタンと同一経路）。hub 未導入でアプリ起動中は `?kasc=`/`?project=`+ビューハッシュの URL 引き渡しにフォールバック。リモート `.kasc` の相対参照（`DATA/`・ベアファイル名）は配信元 URL 基準の絶対参照へ書き換えてから送出
- **`POST /api/projects/import`＋アプリ版の「アプリへ取り込み」** — アプリで `?kasc=`（または外部 URL 記憶）のリモートプロジェクト表示中、🖥 が「取り込み」モードに変わり、絶対参照化した `.kasc` を `projects/imported/<slug>/` へ書き出し外部プロジェクト登録して `?project=<id>` へ切替。DATA/ は取り込まずリモート URL を参照する軽い取り込み（i18n `app.openInApp`/`app.importRemote` 8言語）

## [6.19.1] - 2026-11-06

### Fixed

- **`geosuite-hub://` 起動時に呼び出し元シーンではなく前回のシーン（scene.txt）が開く重大な欠陥を修正** — プロトコル登録が `--view "http://127.0.0.1:8515/"` の固定 URL で起動 URI を破棄しており、`geosuite-hub://open?url=<scene>` で渡されたシーン URL が到達しなかった。`--view "%1"` へ変更し、`viewer.rs` が `geosuite-hub://` 形式の `url=` を 8515 ビューアシェルへ転送するようにした（シェル側で scene.txt にも記録される既存経路を利用）

## [6.19.0] - 2026-11-06

### Added

- **bridge-hub `/vector` サービス** — 永続 DuckDB を HTTP 経由で GeoJSON 化するローカルベクターサービスを追加（`POST /vector`）。Re:Earth 等の外部クライアントが大容量ベクターを 4MB 拡張コンテキスト上限を回避して高速に利用できる
- **`/vector/probe.geojson` プローブエンドポイント** — Chrome のローカルネットワークアクセス（LNA）許可を促すための軽量プローブ
- **bridge-hub `--view` WebView2 シーンビューア + `kasugai-hub://` プロトコル登録** — LNA 無効化済み WebView2 で公開シーンを開き、127.0.0.1 のハブへ到達可能に。`kasugai-hub://open?url=<pct>` を HKCU に登録し、ブラウザの Ext 導線から fetch を経ない OS レベル起動を可能に（url 省略・裸呼び出し時はハブ状態ページへフォールバック）
- **geosuite-hub モード（GeoSuite 専用ハブ）** — `geosuite-hub.exe` 名で実行すると GeoSuite 専用に自己インストール（`%LOCALAPPDATA%\geosuite-hub`・8514・`geosuite-hub://`・8515 ビューアシェル内蔵）。KASUGAI 側（8511・kasugai-hub://）には一切触れない。CDN stable の `download/geosuite-hub.zip` として配布（Re:Earth geo_suite の「拡張」導線）
- **`tools/build_bridge_zip.py` が `geosuite-hub.zip` も生成** — CDN ミラー同期で消えないよう `web/download/` から配布する恒久経路を追加

### Fixed

- **bridge-hub 自己インストールが os error 5（アクセス拒否）で永久に失敗する問題を修正** — ZIP 展開物の exe に付く読み取り専用属性が `fs::copy` でインストール先へ伝播し、以後の上書き・削除が `アクセスが拒否されました` で失敗していた。コピー前後およびアンインストール時に R 属性を明示解除（プロセスロック起因と区別して対処）
- **`--view` のエラーがプロトコル起動（GUI）で見えない問題を修正** — MessageBox 通知を追加
- **vector: duckdb 孤児プロセスによる永続 DB ロックと DELETE の型不一致を修正**
- **Copilot セッションをツール設定変更時に再構築** — ツール構成が変わっても旧セッションを使い回さない
- **QGIS `RuleRenderer` 型名を shared qml-style コンパイラで受理**

### Docs

- bridge-hub `/vector` ローカルベクターサービスのドキュメント、ai-api/ai-bridge ページの mermaid 図、runtime-cache（Service Worker 永続キャッシュ）ページを追加

## [6.17.0] - 2026-11-03

### Fixed

- **bridge-hub が Gemini 形式の `tools` を 0 件に正規化していた問題を修正** — `/agent` ボディの `tools` に `[{functionDeclarations:[...]}]`（Gemini generateContent の tools フィールドをそのまま送った形）が来ると、従来は `name` を持たないラッパーとして全件棄却され、エージェントが「地図操作ツールが利用できない」と応答して一切の地図操作が実行されなかった。`normalize_tool_decls` がラッパーを展開するようにし、フラット宣言配列・OpenAI `{type:"function"}`・Gemini ラッパーの3形式を受理（ReEarth geo_suite の AI チャット等、外部クライアントからの連携を回復）

## [6.16.0] - 2026-11-03

### Added

- **MapLibre / OpenLayers / Leaflet に Google Maps 設定タブを追加** — 設定ウィンドウに「Google Maps」タブを新設し、Maps API キーと「Google Photorealistic 3D Tiles を表示」トグルを管理可能に（キーは Cesium 版と共通の `googleMapsApiKey`/`googleMaps3dTiles` を共有）。ON+キー保存でレイヤ一覧へ「Google Photorealistic 3D Tiles」を自動追加（`.kasc` 宣言済みなら重複しない）。`tile.googleapis.com` の全リクエストへ `key=` を付与する fetch フックを `shared/deck-drape.js` に実装
- **Google 3D Tiles ドレープスイッチを全ドレープ対応エンジンへ追加（既定OFF）** — Cesium はドレープ設定タブに「Google 3D Tiles → ドレープ対象に含める」、deck.gl 系は「Google 3D Tiles もドレープ対象にする」を追加。deck.gl 系は `operation:"terrain+draw"` を付けない真の個別除外が可能。Cesium は classification がタイルセット単位で分離できないため、Google 表示中+OFF では 3D Tiles ドレープ全体を停止し「ベースマップ→3D Tiles」と双方向同期する設計（分離不可である旨の注意書きを8言語で併記）
- **Google 3D レイヤーをレイヤ一覧の最上位に固定** — 背景地図的存在として全エンジンで先頭に表示

### Changed

- **ベースマップ→3D Tiles ドレープを既定ON化（Cesium）** — deck.gl 系エンジンと挙動を統一
- **既定ベースマップを地理院タイル 全国最新写真に変更** — 既定プロジェクト `.kasc` の `base:` 順序（先頭=既定）と Cesium 内蔵 `defaultConfig` を更新

### Fixed

- **deck.gl 系エンジンで Google 3D Tiles が表示されない問題を修正** — `groundDeckTileset` が全球規模の boundingVolume から接地高を誤推定し巨大なシフトで画面外へ飛ばしていたため、ジオリファレンス済みの Google タイルセットは接地対象外に変更

## [6.15.0] - 2026-11-03

### Added

- **ナビゲーションツールバー機能を全エンジンへ移植** — Cesium で追加した画面操作系機能を `web/shared/` の共有モジュールへ集約し、全エンジンで利用可能に: フルスクリーンボタン(#20)、表示履歴の戻る/進む(Alt+矢印・ダブルクリックで一覧から任意ジャンプ)(#17)、Shift+ドラッグ/ツールバーの矩形ズーム(#16)、watchPosition 追跡付き GPS 現在地(#7)、コピー・GSI 逆ジオコーディング・ピン留め付き座標ピックモード(#4)、カーソル座標の書式選択(deg/DMS/UTM/JPX)(#6)、検索ボックスへの座標直接入力(DMS 含む)(#5)、PNG スクリーンショット保存(#22)
- **表示履歴リストの改善** — 最新を先頭に並べ替え・番号付け・GSI 逆ジオコーディングによる概算地名表示を追加
- **座標ピックのピンを共有 GeoJSON レイヤ化** — ピンに属性を持たせ後から検査可能にし、蓄積+クリアボタンを追加(#4)
- **測地系選択(JGD2024/JGD2000/東京ダム)を座標表示へ追加**(#6)
- **`zoomToExtent`・`captureThumb` チャットツール/API** — AI から矩形ズーム相当の操作とキャンバスサムネイル取得が可能に
- **AI プロバイダ「【API】さくらAIEngine」** — 固定エンドポイント `https://api.ai.sakura.ad.jp/v1` の専用プロバイダ(トークン+モデルのみ、旧 OpenAI 互換プリセットから自動移行)。「モデル一覧を取得」ボタンで `{base}/models` 疎通確認+モデル選択肢投入(OpenAI 互換・さくら両対応)
- **`speak` チャットツール** — さくら/OpenAI 互換の `/audio/speech` TTS、未設定時は Web Speech API へフォールバック

### Fixed

- **矩形ズームの修正** — 下右ドラッグ=拡大・上左=縮小の方向性矩形ズームにし、縮小が拡大の完全な逆操作になるよう修正。傾斜視点で誤位置へ飛ぶ問題・モード有効中に矩形ズーム/座標ピックボタンが押せない問題も解消
- **履歴ラベルの `[object Promise]` 表示を修正** — キャッシュ済みジオコード promise を解決してから表示
- **Cesium のスクリーンショットボタンサイズが `.panel-manage !important` に潰される問題を修正** — 全エンジンでカメラアイコンを拡大
- **既定プロジェクトのテストレイヤ `テスト/FGB` を初期非表示に変更** — 起動時に表示されていた duckdb レイヤをレイヤ一覧に残したまま OFF 化(他のサンプルレイヤと同じ扱い)

## [6.14.2] - 2026-11-02

### Fixed

- **navara・gsimaps エンジンの初回起動時に vendor の `index.js` が404で起動不能になるバグを修正** — `sw-duckdb.js`(cesium)と `vendor-proxy-sw.js` が同一スコープを共有するためエンジン切替のたびに SW 更新（install→activate→`clients.claim()`）が走り、`vendor-guard.js` の制御確定待機（従来3秒）が間に合わないと vendor/* が中継されずオリジンへ素通り 404 になっていた。待機を8秒へ延長し、それでも制御が取れない場合は sessionStorage フラグで**一度だけ**リロードして SW 制御下で読み直す方式に変更（リロード後は SW が active 済みのためページ生成時点で制御下になる）。Playwright+実Chrome で cesium→navara 切替後の正常起動と、制御不能時のリロード1回・無限ループなしを検証済み

## [6.14.1] - 2026-11-02

### Fixed

- **GSI Maps で session 非表示レイヤが一瞬表示されるバグを修正** — エンジン切替時、`buildFromDoc` が全レイヤを `.kasc` doc 宣言の可視性で mount した後に `applySessionState` で隠していたため、session で OFF のレイヤが一度地図へ追加→除去されていた（`.kasc` の `| off` は実行時トグルを反映せず `vis` マップのみが正典）。他エンジン（leaflet/maplibre 等）と同じく、mount ループの前に session の `vis` を `item.visible` へ畳み込む順序へ修正。Playwright で修正前の add→rm 記録を再現し、修正後は一度も地図へ追加されないことを検証済み

## [6.14.0] - 2026-11-02

### Fixed

- **Navara の session-state 構造を他エンジンと完全統一** — `.kasc`＝初期値・`session-state`＝現在値の正典というエンジン共通モデルに準拠していなかった残差を解消:
  - session `vis`（可視性）を描画前の doc へ先適用する `applySessionVisToDoc` を追加。従来は doc の `|on` で全レイヤ追加・表示してから session で隠す二段適用のため、遷移元で OFF のレイヤが一瞬表示され無駄読込も発生していた
  - ベースマップ初期選択を「`|off` でない先頭」規則に統一（従来は常に index 0）し、session のベースマップは初期描画から選択（先頭タイルの一瞬表示も解消）。同一選択の再適用はタイルを張り替えないガードも追加
  - 起動カメラのフォールバックをファイル doc から session doc の `cam:` へ修正
  - `?kasc=` モードでカメラ移動時に URL が `?project=` へ書き換わる問題を修正（`lastKascUrl` 保持・他エンジンと同じ規則）
  - テーマ切替時に `rewriteKascVisibility` でインスペクタへ可視性を書き戻すよう統一（従来は `*` テーマ無効・プロンプト選択で全レイヤ非表示になるバグもあった）
  - `matchSessionState` をモジュール評価時に移動（消費1回ガードの仕様どおり他エンジンと同じタイミング）
  - 読込中に OFF された遅延ロードレイヤが表示される競合を修正（読込完了後に現在の可視状態を再適用）

### Changed

- **Navara の光強度スライダーの範囲・既定値を拡大** — 「環境光の強さ」「空の光の強さ」の上限を 2 → 5、既定値をそれぞれ 0.8 → 2・1 → 2 に変更

## [6.13.0] - 2026-11-02

### Changed

- **URL ハッシュを完全 Cesium 規約へ統一** — 正典ハッシュは `#latitude&longitude&height&pitch&heading` の5キーのみ・固定順に統一し、`zoom` など余計なキーは書かない。選択子（`project`/`kasc`/`engine`）はクエリ側に分離。共有 URL 生成（各エンジンの share-copy・`getShareUrl`・`buildShareUrl`）を `buildViewUrl` 経由に一本化（`shared/kasc.js` の `urlViewHash`/`buildViewUrl` 新設、`shared/player-api.js` の `viewToUrl` フック追加）。旧形式（クエリ側ビュー・`zoom=` 併記）は互換のため引き続き読み取る
- **高さ ⇄ ズーム換算をエンジン別実換算へ** — 固定近似（512px 基準）を廃止し、Cesium 規約の「水平 FOV=60° 直下カメラ」を正典モデルとして、各エンジンが**自キャンバス幅 px** で換算する方式に変更（`heightToViewZoom`/`viewZoomToHeight`）。可視範囲は球体幾何で算出（`nadirVisibleExtent`）し、高高度（地球規模ビュー）で平面近似が崩れる問題を補正
- **ピッチのルールを定義** — `pitch` はスケール・回転に使わず**座標計算（カメラ位置 ⇄ 地面注視点）にのみ**使用するルールに固定。`groundCenterFromCam`/`camFromGroundCenter`（大圏目的地計算）を新設し、傾斜した Cesium ビューを 2D エンジンで開くとカメラ位置ではなく視線の地面交点が表示中心になるよう統一。MapLibre の正典書き出しも注視点ではなくカメラ位置へ修正
- **session-state の zoom 導出を正典基準化** — 正典ハッシュに zoom を持たないため、互換 zoom は正典 height から `heightToViewZoom(…,512)` で導出（MapLibre 512px 基準ネイティブ zoom の正典への混入を防止）

### Fixed

- **MapLibre の heading が鏡像だったバグを修正** — `bearing` は正典 heading と同規約（北=0・時計回り）だが符号反転されており、回転方向が逆になっていた問題を修正（`maplibre/app.js` の全9箇所を `bearing=heading` に統一）。北が正しい方向へ傾くことを実機検証済み
- `heading=360.00` の出力揺れを `urlViewHash` で `[0,360)` 正規化

## [6.12.0] - 2026-11-01

### Added

- **カレント状態ファイル `session-state`（全エンジン統一）** — エンジン切替時の「現在地」引き継ぎを localStorage `kasugai:session-state`（Cesium 規約の正典ドキュメント）へ集約。`.kasc` は起動時に一度だけ読む**初期値**、以後は全エンジンが `session-state` を**現在値の正典**として参照するモデルに統一（`shared/session-state.js`）。書き込みは定期採取を廃止したイベント駆動 write-through（`bindSessionState` — DOM input/change・`history.replaceState` フック・`kasugaiApi` メソッド呼出しの3系統で状態変化時のみ反映、差分ガードで無変化なら書き込まない）。読み取りは `matchSessionState` の消費1回ガードで起動時のみ。`docs/features/v6.html` に `.kasc`/`session-state` 分離の時系列図を整備
- **レイヤ一覧の全エンジン統一** — 表示順を `.kasc` 出現順（`_idx`）＝Cesium と同一に統一（navara にソート追加）。非対応形式のレイヤ行は一覧から消さず**グレーアウト表示**（無効チェック・半透明・ツールチップ）に統一 — `session-state` 正典の一覧とパネルが一致。設定系の非レイヤ行（`cam:`/`base:`/`yahooappid:`/`plugin:`/`cloud:` 等）は `NON_LAYER_TYPES`（`shared/kasc.js` export）で一覧対象外に統一。判定はエンジン能力基準（3dtiles は cesium/players/navara で有効・gsimaps でグレー）
- **排他グループ（`//`）の表記・操作統一** — 見出し input を `radio` 化＋`exclusive` クラス＋「排他」バッジ（Cesium 表記）。排他ラジオは選択済みを**再クリックで OFF** にできる（radio の change 非発火対策を全エンジンに実装）

### Fixed

- **gsimaps の session-state 引き継ぎ不具合を修正** — `matchSessionState` がプロジェクト切替でも再評価され旧 inspector 全文が再適用され得た問題を消費1回ガードで解消。併せて引継ぎ inspector を「ファイル doc で一度描画→再構築」の二重ビルドから初回描画 doc への単一ビルドへ変更し、引継ぎカメラが extent fit で上書きされる問題と残留レイヤの混在を解消

## [6.11.1] - 2026-11-01

### Fixed

- **表示タブ「一般」などでパネルが横スクロールする問題を修正（全エンジン）** — `input[type=range]` の UA 既定左右マージンと `datetime-local` 入力の `content-box` 計算でコンテンツがパネル幅を数px超過し、`.tab-pane` に表示枠ごと横移動するスクロールバーが出ていた。range 入力の左右マージン除去＋`box-sizing:border-box` 化で溢れを解消し、`.tab-pane`・`.control-panel`・`.manage-content`・`#settings-window` に `overflow-x:hidden` を付けて今後の再発も抑止

## [6.11.0] - 2026-11-01

### Added

- **`fly_geojson:` を全プレイヤーエンジンで再生可能に**（MapLibre / OpenLayers / Leaflet / Navara）— これまで Cesium・gsimaps のみが対応していたフライパス行を、新設 `shared/fly-kasc.js` に共通化したフック（`getFlyPaths`/`persistFlyPath`/`syncFlyPathLine`）経由で全エンジンへ配線。パネルの「未対応行」警告も解消。`listFlyPaths`/`playFlyPath`/`flyRoute`/`setFlySettings` 等の AI ツールがそのまま使え、ローカルサーバー版では AI 作成ルートの `fly_geojson:` 行への永続化も行う
- **クエリ系レイヤの ⏷ フィルタ編集ボタン（全プレイヤーエンジン）** — `gpkg:`/`duckdb:`/`sql:` のレイヤ行に Cesium 版と同じ ⏷ ボタンを追加。WHERE式（sql: はクエリ全文）を対話的に変更して再読み込みでき、変更はインスペクタの .kasc 行へも同期される
- **太陽日時コントロール（Cesium / MapLibre / Navara）** — `shared/sun-time.js` によるタイムゾーン選択＋日時入力＋時刻スライダーを追加。Cesium は `viewer.clock.currentTime`、MapLibre は `map.setLight`（hillshade/extrusion へ反映）、Navara は大気の太陽へ反映
- **表示設定のリセットボタン** — Cesium の効果パネルに「リセット」、MapLibre/OpenLayers/Leaflet の表示・一般パネルに「設定をリセット」を追加。透過度・回転・スケールバー・座標表示等を既定値へ一括復帰できる

### Fixed

- **Navara エンジンの未実装・不整合を一括解消** — `fly_geojson:` の空スタブを実フックへ差替え、`getCams` が `{title}` のみ返して `listCameraPresets`/`flyToPreset` が機能していなかった問題を修正、`getThemes` がレイヤ一覧を落としていた問題を修正、`legend:` 行が凡例タブに描画されない問題・`default_style:` が無視される問題を解消、属性一覧ウィジェットのレイヤ id 不整合（別レイヤの属性が開く可能性）を修正、マークアップだけ存在した DATA/ フォルダ選択・ファイル追加・カメラプリセットの保存/読込ボタンを配線、インスペクタ適用時にテーマ/カメラ/凡例/ベースマップが更新されない問題を renderDoc 共通化で解消
- **Cesium: 影トグルが効かない問題を修正** — `scene.shadows`（存在しないプロパティ）への代入を `scene.shadowMap.enabled` ＋ `requestRender()` へ変更

### Changed

- **gsimaps の fly パス実装を `shared/fly-kasc.js` へ集約** — エンジン間で重複していた実装を共通モジュールに統一

## [6.10.0] - 2026-11-01

### Changed

- **vendor 供給を Service Worker 中継の上流オリジナル直読みへ一本化** — gsimaps（地理院地図）・navara（Navara ライブラリ）の `vendor/*` を、`vendor-proxy-sw.js` が各エンジンの `vendor.json` ピン先（npm → jsdelivr/npm、GitHub → jsdelivr/gh、失敗時 raw.githubusercontent）から同一オリジン中継する方式に変更。応答はページと同一オリジンになるため、Worker（`import.meta.url` 相対）・iframe 制御（`GSI.GLOBALS`）の同一オリジン制約を満たしたまま外部 CDN を直読みできる。上流が `text/plain`+`nosniff` を返すため、包み直し時の Content-Type は拡張子で決め打ちする
- **Service Worker 前提化** — vendor 依存エンジン（gsimaps・navara）の起動は `shared/vendor-guard.js` が SW 登録＋制御確定を待ってから行う。`?hosted=` / localStorage `kasugai_hosted_base` 指定時のみ自前ミラーモードで動作（オフライン開発等）

### Removed

- **vendor 実体の同梱・配信を全廃止** — `web/vendor/`（リポジトリ・配布 ZIP・インストーラー同梱なし）に加え、kasugai-canvas-web の `stable/vendor/`・`unstable/vendor/`（計約360MB）も削除。サーバー側の vendor CDN プロキシ・SW 非対応時のホスト版転送フォールバック・`publish_cdn.py --vendor` 運用をすべて廃止。vendor 更新は `vendor.json` のピン変更のみで完結する
- **`tools/fetch_vendor.py`** はオフライン開発・自前ミラー準備専用に変更（`?hosted=` と組み合わせて使う）

**注意**: 本バージョン以前にインストールされたクライアントは gsimaps・navara エンジンが動作しません（旧 SW が削除済みの `stable/vendor/` を参照するため）。自動更新で本バージョン以降へ更新すれば復旧します

## [6.9.0] - 2026-10-31

### Changed

- **地形の誇張を数値入力＋リセットボタンに変更**（Cesium / MapLibre）— スライダーを廃止し `×` 付き数値入力（step 0.1）で任意の倍率を直接指定できるようにした。従来の上限 ×3 も撤廃し、↺ ボタンで ×1 に即復帰できる。負値・空入力は無効
- **レイヤパネルの密度を向上（全エンジン）** — 行の高さを約半分（31px → 16px）に圧縮しつつ、レイヤ/グループ/凡例行の間隔・タブ上下を 3px グリッドに統一。レイヤ・グループ・タブの文字サイズは 18px
- **パネル内の上下マージンを 3px に統一（全エンジン）** — セクション区切り・入力コントロール・ラベル等の残っていた 4〜14px の縦マージンをすべて 3px に正規化

### Fixed

- **2D エンジンで表示タブに横スクロールバーが常時出る問題を修正** — サブタブ行 `.display-tabs` の左右負マージンが `.tab-pane` の幅を 4px 超過していたのを解消（maplibre / openlayers / leaflet / navara）

## [6.8.0] - 2026-10-31

### Added

- **Navara エンジン（試験的）を追加** — `@navaramap/three`（Rust/WASM GIS コア + Three.js レンダラ）で `.kasc` を再生する写実 3D エンジン。大気散乱・太陽・影のフォトリアルシーン（`addDefaultPhotorealScene`）と Re:Earth Terrain（quantized-mesh）の地形を備え、写実的な 3D プレゼン用途を検証する位置づけ:
  - ベクター系行（`geojson:`/`layer:`/`geoparquet:`/`flatgeobuf:`/`gpkg:`/`csv:`/`tsv:`/`duckdb:`/`sql:`）は shared ローダーで GeoJSON 化して geojson ソースへ流し込み（QML は代表地物のスタイルをレイヤ単位マテリアルへ反映）、`base:`/`xyz:` は raster-tile ソース、`3dtiles:` は 3d-tiles ソースとして追加。`cam:`・`theme:`・ブックマーク・属性 UI・AI チャット・印刷は shared 共通
  - `wms:`/`wmts:`・3D Tiles 表面ドレープ・地物単位の凡例フィルタは未対応（非対応行は情報タブへ警告）
  - `?engine=navara` で起動でき、エンジン切替 UI では試験的エンジンの目印として `[navara]` と括弧付き表示（`ENGINE_LABELS` の `[]` 表記）
  - 設定ペインの「地形（Re:Earth Terrain）」で quantized-mesh 地形の ON/OFF・写実シーン（大気・太陽・雲）・影・時刻（UTC）を調整。既定は描画負荷を抑える設定（影 OFF・マルチサンプリングなし）
- **npm ベンダーのピン取得に対応**（`tools/fetch_vendor.py`）— `vendor.json` に `npm` 指定を書けるようにし、レジストリ tarball を `vendor/navara/` へ配置。gsimaps と同じく vendor 実体はリポジトリ・配布 ZIP に同梱せず、CDN（kasugai-canvas-web）へ `publish_cdn.py --vendor` で発行する（Worker が `import.meta.url` 相対のため同一オリジン必須・外部 CDN 直読み不可）

### Changed

- **2D エンジンのパネル UI を Cesium 版に統一** — maplibre / openlayers / leaflet / navara のパネル外観（幅・半透明背景・タブ・ボタン・入力コントロール）を `.control-panel` と同じ値に揃え、エンジン間で見た目が変わらないようにした

## [6.7.0] - 2026-10-31

### Changed

- **bridge-hub をスクリプトレスの単一 exe に刷新** — Windows Defender が `bridge-hub.zip`（`Trojan:Script/Sabsik.FL.A!ml`）と `bridge-hub.exe`（`Trojan:Win32/Bearfoos`）を ML ヒューリスティックで誤検知していた問題への対策として、同梱スクリプト（`run-hidden.vbs`・`install-autostart.ps1`・`uninstall-autostart.ps1`・`setup.cmd`）と exe 内のスクリプト生成・PowerShell 呼び出しを全廃:
  - exe を `windows_subsystem` ビルドに変更しコンソールを持たないため、非表示起動用の vbs は不要。自動起動タスクは `bridge-hub.exe --serve` を直接実行（`schtasks /Create /XML` で登録者本人のログオン限定に登録。拒否される環境では HKCU Run キーへフォールバック）
  - プロセス停止は sysinfo 経由の TerminateProcess、ポート占有者判定は netstat+sysinfo で実施し、PowerShell/taskkill/子スクリプトを生成しない
  - 端末からの引数付き実行は `AttachConsole` で親コンソールへ出力を戻し、引数なし実行（ダブルクリック相当）は結果をメッセージボックスで通知
  - 旧方式の残骸（インストール先・スタートアップフォルダの vbs）はインストール/アンインストール時に自動掃除。旧 8512 ハブの置き換え・無関係プロセス占有時の非 kill ポリシーは従来通り
- **`bridge-hub.zip` の同梱物を `bridge-hub.exe`＋README のみに変更**（スクリプト一式は廃止）
- exe にバージョン情報リソース（ProductName/FileDescription 等）を追加

## [6.6.0] - 2026-10-31

### Changed

- **AI ブリッジハブを常駐の bridge-hub.exe 1本（127.0.0.1:8511）に一本化** — アプリ内蔵ハブ（:8511）とブラウザ WebGIS 用 bridge-hub.exe（:8512）の二重管理を解消し、アプリ版・CDN のどちらからも同じ常駐ハブを使う構成に変更。アプリはハブを内蔵せず、起動時に 8511 のハブが未応答ならインストール済み `bridge-hub.exe` を `BRIDGE_HUB_PORT=8511` で自動起動する（`ensure_standalone_hub`）。capabilities からのブリッジ feature/endpoint 通知も廃止し、フロントは 8511 の `/health` が `hub:true` を返すかで検出する（`WEBGIS_HUB_PORTS` は [8511] のみ）
- **旧 8512 常駐ハブは起動時に自動掃除** — ハブ側（自己インストール時）とアプリ側（起動時）の両方が 8512/8513 のブリッジ占有者を停止して 8511 へ移行させる。`run-hidden.vbs`/`install-autostart.ps1`/`setup.cmd`・`bridge-hub.zip`・自己インストール exe もすべて 8511 指定に更新

## [6.5.18] - 2026-10-31

### Changed

- **3D Tiles へのベースマップ/XYZ ドレープを画面連動方式へ刷新**（Cesium版）— 以前の tileset.imageryLayers 方式は「1プリミティブ≈1タイル」の解像度固定で PLATEAU 等の大きなタイルでは著しく荒かったため、現在の視野に応じたズームのタイルを縫合したキャンバスを分類矩形(GroundPrimitive)として 3D Tiles 表面へ貼る方式に変更。ズームに追従する実質画面解像度のドレープ（deck.gl TerrainExtension 相当）になり、カメラ停止ごとにカバー再構築
- **表示→ドレープ設定をコンテンツ別×対象地形の統一マトリクスに再構成** — 「ベースマップ / XYZ / ベクター / ベクター高速(実験的)」各行に DEM・3D Tiles の対象チェックを配置。「ドレープ対象地形」マスタートグルと BASEMAP ドレープの特例扱いは廃止
- ドレープの説明ヒントを地形タブからドレープタブへ移動

### Added

- **ベースマップ→DEM トグルを追加** — Globe へのベースマップ表示を ON/OFF 可能に（OFF で地表はベース色のみ）

## [6.5.17] - 2026-10-31

### Added

- **Devin ブリッジのモデル切替を実装**（`server/src/bridge/devin.rs`）— セッション作成後 `session/set_config_option`（configId=model）で要求モデルへ切替。実測で `apply_model_change` の完了を確認
- **Copilot のモデル一覧を実カタログへ拡充**（`server/src/bridge/copilot.rs`）— `models.list`（アカウント広告分）に CLI 内蔵カタログ `models.getBuiltInCatalog` を併合し、Copilot Free で `auto` のみだった一覧から 69 モデルが選択可能に

### Changed

- **Devin の APIキー認証失敗時はブラウザ PKCE へ自動フォールバック** — 無効・期限切れ・個人プランでサービスキー（`cog_`）が発行できない場合も、設定画面に古いキーが残っていても自動でブラウザログインへ切替
- **Copilot の自動認証を `copilot login --with-token` 経由に変更** — gh トークンを `COPILOT_GITHUB_TOKEN`/`GH_TOKEN` 環境変数で注入する方式は authType="env" となり `models.list` が空を返すため廃止。gh ログイン済みなら保存資格（authType="user"）へ自動登録してからサーバー起動
- **Copilot のモデル取得失敗時の既定一覧（FALLBACK_MODELS）を廃止** — 実在しない選択肢を見せないよう、取得失敗時は空一覧＋`fallback` フラグを返す

### Fixed

- **Devin のモデル切替が常に実行されなかった問題を修正** — `effective_model` を要求モデルで初期化していたため切替判定が常に偽となり `session/set_config_option` が一度も呼ばれていなかった
- チャットヘッダーのプロバイダドロップダウンが「【ブリッジ】GitHub Copilot」等の長いプロバイダ名で見切れる問題を修正（選択項目の実測幅に自動調整）

## [6.5.16] - 2026-10-31

### Added

- **copilot CLI の自動認証**（`server/src/bridge/copilot.rs`）— GitHub CLI（gh）が認証済みの場合、`gh auth token` で得たトークンを `COPILOT_GITHUB_TOKEN`/`GH_TOKEN` として copilot プロセスへ自動注入し、TUI の `/login` を省略（devin の PKCE 自動認証相当）。環境変数が既設定ならそちらを優先
- ブリッジ設定タブの状態チップに**ログイン状態を追加**（導入済み・ログイン済み=緑 / 導入済み・未ログイン=橙）— `/models` で実一覧が取れるかで判定し、未ログインが残れば30秒後に一度だけ再チェック（モデル確認が devin PKCE 等の認証フローを起動し得るため）
- 環境バッジ「環境: アプリ／CDN・静的配信」をバージョン欄とブリッジ設定タブ先頭に表示

### Changed

- 「インストール」タブを「ブリッジ設定」に改名し、各行を【CDN】【アプリ】の利用環境タグで明示（ハブ=CDN専用／CLI=両環境利用）

### Fixed

- 状態チップが `/setup` 応答の `providers.*` 配下を読めず全員「未導入」になっていた問題を修正

## [6.5.15] - 2026-10-31

### Added

- **「インストール」タブに導入状態チップを追加**（`web/shared/ai-chat.js`・`web/cesium/index.html`）— ハブ・各プロバイダ CLI の導入状況を「導入済み（緑）/未導入（赤）/不明（灰）」で表示。タブ選択時・セットアップ実行後に `/setup` の `cli_found` とハブ検出結果から自動更新
- CDN/静的配信版で「最新バージョン」を `download/latest.json`（raw.githubusercontent.com）から表示

### Changed

- 「ハブ＋CLI を自動インストール」ボタンを「ハブを自動インストール」に改称（CLI 導入は各プロバイダ行に分離済みのため）

### Fixed

- CDN 版でバックエンドのバージョン取得失敗時に「現在のバージョン」が「-」になる問題を修正（`version.json` へフォールバック）

## [6.5.14] - 2026-10-30

### Fixed

- **「CLI ログイン」二重起動防止が機能しない問題を修正**（`server/src/bridge/setup.rs`）— WMI 照会方式が判定できず毎回新規起動していたため、`Start-Process -PassThru` で起動したコンソールの PID を記録・`tasklist` で生存確認する方式に変更。実機で 2回目以降 `already:true` 応答を確認
- **bridge-hub.exe 自己インストールが実行中ハブのファイルロックで失敗する問題を修正**（`server/src/bin/bridge-hub.rs`）— コピー失敗時の kill が旧ハブを停止できないケースがあったため、イメージ名一致の確実な停止＋リトライに変更

## [6.5.13] - 2026-10-30

### Fixed

- **「CLI ログイン」を二重に押すとログインコンソールが複数開く問題を修正**（`server/src/bridge/setup.rs`・`mod.rs`）— 同じ CLI のログインコンソールが既に開いている場合は新規起動せず `already` を返し、UI には「既に開いています（前面に出して続けてください）」と表示（ブリッジ内部の --server プロセスは対象外に判定）
- bridge-hub のポータブルインストーラー化 — `install-autostart.ps1` が ZIP 展開先等からの実行時に自己配置（8512 占有者のイメージ名判定停止 → %LOCALAPPDATA% へ一式配置 → 自己再起動 → 自動起動登録 → 起動）。AV が exe 直 DL をブロックする環境向けに zip+setup.cmd を主経路化、UI の DL リンク/自動 DL を zip 優先に変更、ps1 の BOM 欠落による文字化け構文エラーも修正
- 「インストール」タブでブリッジ系プロバイダ未選択時にハブ案内が非表示になる問題を修正（タブ内は常時表示）

## [6.5.12] - 2026-10-30

### Fixed

- **「CLI ログイン」のコンソールがアプリ版ハブでも開かない問題を修正**（`server/src/bridge/setup.rs`）— `CREATE_NEW_CONSOLE` 直起動でも親が非表示コンテキストだとウィンドウが出ないケースが残っていたため、PowerShell `Start-Process`（ShellExecute 相当）で CLI を既定動作で開く方式に変更。実機で `cmd /c copilot.cmd` のコンソール起動を確認

## [6.5.11] - 2026-10-30

### Fixed

- **「CLI ログイン」が「コンソールを開きました」と出るのに実際にはコンソールが開かない問題を修正**（`server/src/bridge/setup.rs`）— wscript 経由の非表示プロセスから `cmd /c start` では新規ウィンドウが作れないケースがあるため、`CREATE_NEW_CONSOLE` フラグで確実に可視コンソールを生成する方式に変更。devin は `devin login` がブラウザ PKCE を開く、copilot は TUI の `/login`（デバイスフロー）を利用

## [6.5.10] - 2026-10-30

### Added

- **AI 設定に「インストール」専用サブタブを追加**（`web/cesium/index.html`・`web/shared/ai-chat.js`）— ブリッジハブの自動インストール（exe DL＋起動待機）と、GitHub Copilot / Devin / Antigravity 各プロバイダの「CLI を自動インストール」「CLI ログイン」ボタンをプロバイダ選択に関わらず一覧できる専用タブに集約。チャットタブ側には「導入・ログインは『インストール』タブで行えます」の案内を残す
- モデル一覧取得失敗時に CLI の検出状態（検出パス・未ログインの可能性）をステータスに表示
- copilot CLI のログイン起動 API（`POST /setup` action `login`）と「CLI ログイン」ボタン
- ブリッジハブの状態確認ページ `GET /`（`http://127.0.0.1:8512/` でバージョン・プロバイダ/CLI 状態・エンドポイントを表示）
- ハブ `/health` に `version` を追加し、旧版ハブは「要更新」として接続失敗で明示

### Fixed

- bridge-hub.exe の自己インストールで、応答しない（ハング中の）旧ハブを置き換えられない問題を修正 — bind 失敗時に占有者のイメージ名が bridge-hub.exe なら停止・置き換え
- ハブ状態確認ページの CLI 欄が常に「未導入・未検出」と誤表示される問題を修正（API フィールド名の食い違い）
- ブリッジハブ未導入環境でブリッジ系プロバイダ選択肢が消える問題を修正（常時表示→選択で自動インストール導線へ）
- 「ハブを自動インストール」ボタンが待機中に反応しない問題を修正（再クリックで DL 再発火）
- ブリッジ接続 NG/エラー時にステータス行とモデル選択を赤表示
- CDN/静的配信版でバージョンが「-」・更新確認が HTTP 404 になる問題を修正（ステージ `version.json` を表示・自己更新 UI 無効化）
- APIキー欄が Chrome のパスワード保存ダイアログを誘発する問題を修正（type=password → テキスト＋マスク表示）
- copilot CLI 未ログイン時に固定フォールバック一覧が実値のように見える問題を修正（fallback 時は選択肢を既定のみ＋接続失敗表示）

## [6.5.9] - 2026-10-30

### Fixed

- **ハブ状態確認ページ（`GET /`）の CLI 欄が常に「未導入・未検出」と表示される問題を修正**（`server/src/bridge/hub_status.html`）— `/setup` API のフィールド名（`cli_found`/`cli_path`）とページ側の参照名（`detected`/`path`）が食い違っていた。実際は CLI が検出されていても誤表示になっていた

## [6.5.8] - 2026-10-30

### Fixed

- **bridge-hub.exe の自己インストールが、応答しない（ハング中の）旧ハブを置き換えられない問題を修正**（`server/src/bin/bridge-hub.rs`）— 従来は `/health` が `hub:true` を返す場合のみ旧ハブを停止していたため、`/health` がタイムアウトする旧ハブは識別できず kill されず、新ハブが bind 失敗して「インストールしました」と出るのに旧ハブが残り続けた。bind 失敗時に占有者のイメージ名を netstat/tasklist で確認し、`bridge-hub.exe` なら停止・置き換えるフォールバックを追加（それ以外のプロセスは従来通り kill しない）

## [6.5.7] - 2026-10-30

### Added

- **ブリッジ CLI のログイン起動を UI/API から可能に**（`server/src/bridge/setup.rs`・`mod.rs`・`web/shared/ai-chat.js`）— `POST /setup` action `login` で検出済み CLI を別コンソールで起動（copilot=TUI `/login`・devin=`devin login` PKCE）。各プロバイダ欄に「CLI ログイン」ボタン追加。antigravity は IDE GUI ログインのため対象外（8言語）

## [6.5.6] - 2026-10-30

### Added

- **ブリッジハブの状態確認ページ `GET /` を追加**（`server/src/bridge/mod.rs`・`hub_status.html`）— `http://127.0.0.1:8512/` をブラウザで開くとハブのバージョン・各プロバイダの bridge/CLI 状態・主要エンドポイントを表示。`/agent` は POST 専用でブラウザ確認できないため、動作確認の着地点として用意

### Fixed

- APIキー入力欄（7か所）を `type="password"` から `type="text"`＋マスク表示に変更 — Chrome がログインフォームと誤認してパスワード保存ダイアログを出す問題を解消（先の `2eb23da` で配信済み）
- ブリッジ接続 NG/エラー時にステータス行とモデル選択を赤表示（先のコミットで配信済み）

## [6.5.5] - 2026-10-30

### Fixed

- **旧版ブリッジハブ（fallback 判定・version フィールド非対応）に接続した際、固定フォールバック一覧が実値のように表示され「接続OK」になる問題を修正** — ハブの `/health` に `version` を追加し、version 無しのハブは「旧版ハブ — 新しい bridge-hub.exe で更新」と接続失敗（NG）として明示（`server/src/bridge/mod.rs`・`web/shared/ai-chat.js`、8言語）
- CDN/静的配信版でバージョンが「-」・更新確認が HTTP 404 になる問題を修正 — ステージの `version.json` を表示し自己更新 UI は無効化（`web/cesium/app.js`、先の `49535f9` で配信済み）

## [6.5.4] - 2026-10-30

### Fixed

- **copilot CLI がモデル一覧を返さない（未ログイン等）環境で、固定フォールバック一覧が実在する一覧のように表示される問題を修正**（`server/src/bridge/copilot.rs`・`web/shared/ai-chat.js`）— ハブは fallback 使用時に `fallback:true` を返し、フロントは接続失敗としてステータス欄に「モデル一覧を取得できません（CLI ログイン確認）」と表示して選択肢を既定のみにする。`/models` の `error` 応答も全プロバイダで接続失敗（赤・NG）として扱うよう統一

## [6.5.3] - 2026-10-30

### Fixed

- **「ハブを自動インストール」ボタンが待機中に反応しない問題を修正**（`web/shared/ai-chat.js`）— 起動待機ポーリング中の再クリックがガードで握り潰され、再DLも再案内もできなかった。クリック毎に exe DL を発火し待機状態を更新するよう変更（ポーリングは1本に維持）
- ハブ案内の文言を「ハブ＋CLI（copilot/devin）も自動インストール」に修正（8言語）— exe 実行で CLI まで入ることが分かりにくかった

## [6.5.2] - 2026-10-30

### Fixed

- **ブリッジハブ未導入環境でブリッジ系プロバイダの選択肢が一切表示されない問題を修正**（`web/shared/ai-chat.js`）— Copilot/Devin/Antigravity はハブ検出時のみ選択肢に出す仕様だったため、ハブ未導入の PC では「選択 → 自動インストール」の導線に永遠に入れなかった。設定画面では常時表示とし、選択 → ハブ未検出で自己インストール exe の自動 DL＋起動待機が始まる流れに統一（利用可否の絞り込みはチャット側ドロップダウンが担う）

## [6.5.1] - 2026-10-30

### Changed

- **`bridge-hub.exe` の自己インストールにブリッジ用 CLI 自動導入を統合**（`server/src/bin/bridge-hub.rs`）— `--install`・裸実行時に、ハブ起動後そのまま `--setup all` 相当で copilot/devin の未導入分を自動インストールするよう変更。「exe 実行1回でハブ＋CLI まで」が既定動作になり、CLI 導入は `--no-cli-setup` で省略可能。併せて、起動前に 8512 を占有する旧ハブを `/health` の `hub:true` で確認して停止・置き換える処理を追加（無関係な占有者は kill せず警告のみ）

## [6.5.0] - 2026-10-30

### Added

- **ブリッジハブの自己インストール型 exe 化**（`server/src/bin/bridge-hub.rs`・`download/bridge-hub.exe`）— 単体 exe をダウンロードして実行するだけで `%LOCALAPPDATA%\kasugai\bridge-hub\` への自己コピー・ログイン時自動起動登録・`127.0.0.1:8512` での非表示起動まで完了（管理者権限不要）。`--install`/`--serve`/`--uninstall`/`--setup` の明示サブコマンドを持ち、タスク登録が拒否される環境ではスタートアップフォルダへフォールバック。ブラウザ WebGIS での導入が「DL→実行」の2操作に短縮
- **ハブの `/setup` API**（`server/src/bridge/setup.rs`）— `GET /setup`（各プロバイダ CLI の検出状況・自動化可否）・`POST /setup`（公式手順の自動インストールをジョブ実行）・`GET /setup/job/<id>`。copilot は winget→npm→GitHub Releases 直接DL の順にフォールバック、devin は公式インストーラで導入。POST は loopback＋既知デプロイホストの Origin のみ受理。`bridge-hub.exe --setup` で CLI からも同機能を実行可能
- **AI 設定画面の「CLI を自動インストール」ボタンと `bridgeSetup` チャットツール**（`web/shared/ai-chat.js`）— 各プロバイダ欄から CLI の自動導入を実行でき、Gemini 等の内蔵AIからも「copilot をインストールして」と指示可能
- **ブラウザ WebGIS でのブリッジハブ自動検出・自動導入フロー**（`web/shared/ai-chat.js`）— capabilities 通知が無くても同一 PC のハブ `/health`（8512→8511 の順）疎通で `hub:true` を検出してブリッジ系プロバイダを表示。プロバイダ選択時にハブ未検出なら `bridge-hub.exe` を自動ダウンロードし、`/health` ポーリングで起動検出→エンドポイント入力・接続まで自動完了
- **Devin ブリッジの認証経路**— サービスユーザー API キー（`DEVIN_API_KEY`・`cog_`・設定画面入力可）または初回接続時のブラウザ PKCE ログイン。ローカル CLI ログインに依存しない
- **【ブリッジ】ドキュメントページ新設**（`docs/ai-bridge.html`）— 導入手順（exe 自己インストール／自動機向け zip・PowerShell 無人導入）・接続方式ごとの規約判断（GitHub Copilot・Devin・Antigravity の採用根拠、M365/Microsoft Copilot を見送った理由）

### Changed

- **`bridge-hub.zip` を自動機・スクリプト向け配布物に再定義**（`bridge-hub/`・`tools/build_bridge_zip.py`）— exe＋起動スクリプト一式を同梱し、`setup.cmd --nopause` で無人実行可能。`install-autostart.ps1` もタスク登録失敗時はスタートアップフォルダへフォールバック。自己インストールと同一タスク名を使い経路間で互換
- Antigravity ブリッジは `agy mcp add` で地図ツールを MCP 登録し `permissions.allow` に `mcp(kasugai/*)` を自動付与（headless の未許可ツール自動拒否対策）

## [6.4.1] - 2026-10-30

### Changed

- **ドキュメント: 連携構成図へローカルアプリ→CDN の `/vendor/` プロキシ配線を追加し「実行時の供給元」節を新設**（`docs/index.html`）— ローカルアプリが vendored 地理院地図を CDN から同一オリジン供給される経路を図示。プレイヤーコード（`web/` 複写・同梱）／vendored vendor（CDN＋プロキシ）／描画ライブラリ（jsdelivr・unpkg）／タイル・データの4層で供給元を対照化し、用語・表記を統一

## [6.4.0] - 2026-10-30

### Added

- **`/vendor/` の CDN フォールバックプロキシ**（`server/src/main.rs`）— `web/vendor/`（vendored 地理院地図）実体が無い環境で `/vendor/*` への GET/HEAD がミスした場合、ローカルサーバーが `kasugai-canvas-web/stable/vendor/` へ中継して同一オリジン供給する（`KASUGAI_VENDOR_CDN_BASE` で転送先上書き可）。GSI Maps エンジンは iframe 内 vendor を `GSI.GLOBALS` で制御するため同一オリジンが必須であり、これにより**ローカルアプリでもホスト版へのページ転送なしに `gsimaps/` がそのまま起動する**。Range・`If-None-Match`/`If-Modified-Since` 転送で globe アセットの範囲読みと 304 再検証も成立。ローカルに vendor 実体があれば従来通りそれを優先し、CDN 不通時は非200を返して従来のホスト版転送へフォールバック

## [6.3.0] - 2026-10-29

### Changed

- **ブラウザ WebGIS 向けスタンドアロン ブリッジハブを Rust 製 `bridge-hub.exe` 化**（`server/src/bin/bridge-hub.rs`）— `server/src/bridge/` の本体共有モジュールを単独バイナリとして配布する構成に変更し、`bridge-hub.zip` の中身を Node スクリプトから exe＋起動スクリプト一式へ差し替え。**ブラウザ WebGIS でも Node.js 不要**になり、必要なのは各プロバイダの CLI と本人の認証のみ（Copilot を npm で導入する場合のみ例外的に Node.js が必要）
- AI プロバイダ設定の案内を形態別に整理 — 「アプリ版=ハブ内蔵」「ブラウザ WebGIS（CDN・静的配信）=bridge-hub.zip」に用語統一し、Node.js 言及を撤去。各プロバイダのヒントに CLI 導入要件（copilot / devin / agy）を明示、接続失敗時の案内も形態別の確認項目に修正

### Removed

- 旧 Node 製ブリッジを撤去 — `bridge-hub/server.mjs`・`package.json`、および `copilot-bridge/`・`devin-bridge/`・`antigravity-bridge/` 各ディレクトリ（参照実装として残置していた Node 実装）

## [6.2.0] - 2026-10-29

### Added

- **CDN ホスト版からローカルアプリをバックエンド検出**（`web/shared/backend.js` 新設）— 同一オリジンの `/health` が見つからない静的配信環境（kasugai-canvas-web・file://）で、起動中のローカルアプリ `127.0.0.1:8510` をバックエンドとして検出する。検出後は `/api/*`・`/projects/*`・`/health` の全呼出しがローカルアプリへ向き、**ホスト版でも AI ブリッジ（Copilot/Devin/Antigravity）・外部登録プロジェクト（QGIS 出力の .kasc+DATA/）・fileWrite/fetchProxy 等のアプリ機能がそのまま使える**。Chrome の Local Network Access 権限が `prompt` の場合は実リクエストでプロンプトを発火し、許可されてバックエンドが見つかったら自動リロードして有効化（`denied` は従来通り静的動作のみ）
- **`?project=<ファイル名>` の仮IDリンクを `?kasc=` へ復元** — `?kasc=` 読込プロジェクトはファイル名由来の仮IDが付くため、それを `project=` へ入れた共有URLが 404 になっていた。`buildShareUrl` は `?kasc=` 中 `kasc=<url>` を出すよう修正し、読込時に記憶した `.kasc` URL（localStorage）からの復元で既存の壊れたリンクも同一ブラウザでは開けるようにした

### Fixed

- **`/api/*`・`/health` の OPTIONS に Private Network Access 応答を追加** — `/projects/*` は対応済みだったが `/api/*` 側が未対応で、https 公開ページから localhost へのプリフライトが拒否され得た。`access-control-allow-private-network: true` と `allow-headers: *`（MCP プロキシの `Mcp-Session-Id`/`Authorization` 通過用）を付与

## [6.1.2] - 2026-10-29

### Fixed

- **自動更新の後続プロセスが自分自身を強制終了してサーバーが起動しない問題を修正** — `--finish-update` 側のポート奪取（フェーズ2）とブリッジハブの占有者 kill が、占有者（＝自分を起動した旧プロセス）へ `taskkill /T /F` を実行していた。`/T` はプロセスツリーごと落とすため、旧プロセスの子孫である後続プロセス自身も道連れで終了し「ファイルは適用済みだがサーバー未起動・更新待ちのまま固まる」状態になっていた（旧プロセスがポートを 5 秒以内に手放さない場合に発火）。祖先に対しては `/T` なしの単独 kill に切り替え、祖先の他の子プロセス（rclone serve・ブリッジ CLI 等の兄弟プロセス）は個別に `/T` で落として孤児化も防止する（`kill_process_forced` + `child_pids`）

## [6.1.1] - 2026-10-29

### Fixed

- **インストーラーが `projects/default/DATA/`・`default_local/default/` をインストールしない問題を修正** — `File /r /x "default"` の除外が項目名単位で効くため、意図したトップレベル `default/` に加え `default_local\default/` も抜け、かつ補充が `.kasc`・`project.json` の2ファイルだけだったため `default/DATA/sample.geojson` 等が同梱されず 404 になっていた。除外後の補充を `SetOverwrite off` + `File /r`（不足分のみ追加・ユーザー編集済みファイルは保持）へ変更し、両プロジェクトの全内容を配置するようにした
- **kasugai_canvas.nsi に UTF-8 BOM を付与** — BOM 無しでは makensis が ACP(CP932) 解釈し、コメントの UTF-8 バイト列が CP932 で解読不能な並びになると「Bad text encoding」でコンパイル失敗していた（従来のコメントは偶然解読可能な並びだった）

## [6.1.0] - 2026-10-29

### Changed

- **AI ブリッジハブを Node.js から Rust 製アプリ内モジュールへ移行**（`server/src/bridge/`）— 旧 `bridge-hub/server.mjs`（Node 子プロセス）と各 `*-bridge/server.mjs` を Rust に移植し本体へ統合。配布物・実行ともに **Node.js 不要**になった（旧 Node 実装は手動起動用の参照実装として残置し、配布 ZIP には含めない）。待受ポート・/agent・/models・/mcp の外部仕様は維持
- Copilot プロバイダはランタイムを内蔵せず、ユーザー導入済みの `copilot` CLI を `--server --stdio` で起動して `github-copilot-sdk` の外部ストリームで接続する方式へ変更（`COPILOT_CLI_PATH` でパス指定可・npm グローバルの cmd shim にも対応）。devin（`devin acp` ACP）・antigravity（`agy` headless）は従来通り外部 CLI を起動

## [6.0.0] - 2026-10-28

### Added

- **GSI Maps エンジン（`web/gsimaps/`）を追加** — vendored 地理院地図（gsi-cyberjapan/gsimaps）を同一オリジン iframe（index_pm.html）で組み込み、`.kasc` を GSI/Leaflet API 経由で再生する中間エンジン。ベクター行は作図リストへ、xyz/wms/wmts 行は外部タイルへ注入し、ベースマップ切替・GSI カタログ取込・作図取り込み・表示中レイヤの `.kasc` 反映も可能。地理院 Globe も iframe 内表示（2D復帰ボタン付き）で、Globe 上へ Canvas レイヤを Cesium 注入で表示できる。ベースマップ・カタログ・作図・一時非表示・標高取得などの専用 AI ツールも搭載（`GSI.GLOBALS` 内部 API 依存のため現在調整中）
- **`/projects/*` を許可オリジン限定で CORS+Private Network Access 対応** — ホスト版エンジン（kasugai-canvas-web の github.io）がローカルの `.kasc`+`DATA/` を読めるようになった。file:// 起動HTML・ループバックも許可する一方、許可リスト外のオリジンには ACAO を返さず、任意サイトからのローカルデータ読み取りは遮断する
- **印刷パネルの QGIS 検出ポートを 8089-8091 へ拡張**し、二重実行ガードを追加

### Changed

- **vendored 地理院地図を CDN 提供へ移行し配布物から除外** — `web/vendor/gsimaps/`（約75MB・約1600ファイル）はリポジトリ・配布ZIP・インストーラーに同梱しない。他4エンジンの jsdelivr 依存と同様、GSI Maps もオンライン前提へ揃え、ローカルに vendor が無い環境で `gsimaps/` を開くと `?project=`/`?kasc=` をローカルの絶対URLへ変換して CDN 版エンジン（kasugai-canvas-web）へ自動転送する。iframe 制御の同一オリジン要件を保つためページごと転送する設計で、`?hosted=<base>` で転送先を上書き可能。開発時にローカルで動かす場合は `tools/fetch_vendor.py` で取得すれば従来通り
- **publish_cdn の vendor 同期を手動運用化** — 発行のたび vendor を全量同期していたのをやめ、`--vendor` 指定時に sha 差分がある場合のみ取得・反映する方式へ変更。通常発行は差分警告のみ（web/ 本体は毎回同期）
- **gsimaps のレイヤ管理を Leaflet 版と同じ構成へ統一**
- **2Dエンジンのレイヤパネル初期状態をCesium同様に全折りたたみへ変更**
- **CORS 許可リストのループバック判定をホスト厳密比較へ**（偽サブドメイン経由の許可回避を防止）

### Fixed

- **gsimaps 凡例タブの URL 重複を除外**し、空時の表示を追加
- **gsimaps 地物クリック処理で全ベクター行が読込失敗する退行を修正**
- **gsimaps Globe 切替の遷移先を絶対URL化して 404 を修正**
- **更新後の `*.update-old` 残骸をポート確保後に必ず掃除**

## [5.30.0] - 2026-10-27

### Fixed

- **指定プロジェクト・`?kasc=` の .kasc が見つからないとき内蔵デフォルトへ逃げないよう統一** — `?project=`・`?kasc=` で明示指定した .kasc を読み込めない場合、cesium エンジンが内蔵デフォルトプロジェクト（別プロジェクトのサンプル）を表示して誤解を招いていた。明示指定時は空で起動して「見つからない」旨を表示するよう修正（プレイヤー系エンジンと同じ挙動。既定プロジェクトのみ従来通り内蔵デフォルトを使用）

### Changed

- **採番ルールを `-dev` 接尾辞方式から `latest.json` 先行番号方式へ変更（開発運用）** — `Cargo.toml` は常に次のリリース予定番号を名乗り、`python run.py -B`/`--publish` は `download/latest.json` より大きい接尾辞なし番号でのみ実行可能（同一番号の再配布・降格を禁止）。`--sync` はリリース直後の整合確認専用となり、番号不一致時は公開ファイルを一切書き換えない。配布物の機能変更はなし

## [5.29.0] - 2026-10-27

### Changed

- **自動更新を外部プロセス非依存の純粋 Rust 実装へ刷新** — 従来は ZIP 展開に `powershell Expand-Archive`、exe 差し替え・再起動に生成した `update.ps1` を使っていたため、実行環境の PATH に PowerShell が無いと `program not found` で更新が失敗していた。`zip` crate で展開し、実行中 exe はリネーム（`*.update-old` 退避）→新 exe コピー→`--finish-update <pid>` 付きで後続プロセスを起動する方式へ変更。後続プロセスはポートを bind リトライして旧プロセスの退出を待ち、`web/` 差し替えと残骸掃除を行って通常起動へ合流する。外部プロセス（PowerShell/cmd）は一切不要になった
- **rclone 自動インストールの ZIP 展開も同じ Rust 展開へ統一** — Windows の `powershell Expand-Archive`・Unix の `unzip` 呼び出しを廃止
- **`/api/fetch` プロキシ対象の判定を共通化** — 新設の `isFetchProxyTarget` で同一オリジン・ループバック（localhost/127.x/::1）をプロキシ対象外としブラウザから直接取得。`/api/fetch` が SSRF 対策でループバックを 403 にするため、これらへプロキシ経由で届いていたリクエストが必ず失敗していたのを解消（`fetchData`・スタイル取得・`verifyToolTargetUrl` 等）

### Fixed

- **更新後プロセスのポート奪取を強化** — `--finish-update` 後続プロセスは 5 秒の自主終了待機（フェーズ1）の後、占有者を `/health` で `kasugai_canvas` と確認できた場合のみ `taskkill /T /F` で子プロセスごと強制終了してポートを奪取（フェーズ2）。旧プロセスが終了しないと 60 秒で bind 失敗し「ファイルは新しいがサーバー未起動」になる設計だった問題を修正。無関係プロセスの巻き添え防止のため占有者が `kasugai_canvas` でない場合は従来通り AddrInUse で終了する

## [5.28.0] - 2026-10-27

### Added

- **3D Tiles へのレイヤードレープ（deck.gl TerrainExtension）** — MapLibre / OpenLayers / Leaflet の各2Dエンジンに、Cesium 版の「ドレープ対象地形=3D Tiles」相当の設定を追加。設定「表示」タブの「3D Tiles ドレープ（deck.gl）」で、対象レイヤー種別（ベースマップ / XYZ / ベクター）を選んで `3dtiles:` 表面へ貼り付けられる。有効時は表示中の Tile3DLayer を `operation:"terrain+draw"` で地形ソース化し、選択したレイヤーを `drape-raster-*`（TileLayer+BitmapLayer）・`drape-vector-*`（GeoJsonLayer）として terrain カバーへ描画する。WMS/WMTS 行は `{bbox-epsg-3857}`・`{z}/{x}/{y}` テンプレートへ正規化して対応。ベクターは QML スタイル（`__kasc_*` 焼き込み値または `item._qml.evaluate`）と凡例シンボル非表示をドレープコピーにも反映。既定は全項目 ON（可視の `3dtiles:` がある場合のみ発動）。deck.gl の TerrainCover はタイル範囲固定・初回ズームでしか生成されないため、ズーム確定ごとにカバー FBO を破棄して現在ズームで再生成し、ドレープ解像度がズームに追従するよう補正している。共有ヘルパー `web/shared/deck-drape.js` を新設

- **`?kasc=local` ローカルフォルダ直読み（leaflet/maplibre/openlayers）** — File System Access API で選択したローカルフォルダ内の `.kasc`+`DATA/` を、ホスト版エンジンが `localfs:///` 疑似URL + fetch シム経由で読む。サーバー・exe 不要で、フォルダハンドルは IndexedDB に保持（次回は「前回のフォルダで開く」1クリック）。Chromium 系のみ。選択フォルダ外の参照・ローカルXYZタイルツリー（`<img>` 経由）は未対応。cesium は Resource/XHR 層を使うため本機構の対象外
- **`?kasc=<url>` 直読みモード（単独WEB配信）** — 全エンジンが `/<engine>/?kasc=<.kascのURL>` で任意 URL の .kasc を直接読み込めるようになった。`DATA/` 等の相対参照は .kasc のある URL を基準に解決されるため `projects/` 構造は不要。geo_webview の KASUGAI エクスポートが出力する `<engine>.html`（cesium/maplibre/openlayers/leaflet）と `index.html` を .kasc と同じ場所に置き、フォルダとエンジン（`web/` の中身）を同じ静的サーバーへアップするだけでサーバレス公開できる。各 HTML は `./ ../ ../../ /` の順にエンジンを自動探索し、配置が特殊な場合は HTML 内の `CANVAS_BASE` で指定できる。共有 `..` 参照はブラウザの URL 正規化で祖先フォルダへ解決される

### Fixed

- **cesium エンジンで `.kasc` 内の相対参照（`DATA/` 等）が読めなくなっていた回帰を修正** — マルチエンジン再編（`web/cesium/` 移行）以降 `resolveProjectUrl` が `projects/<id>/` の相対パスを返し、`/cesium/` ページ基準で `/cesium/projects/...` へ解決されて全て 404 になっていた。ルート相対 `/projects/<id>/` を返すよう修正

- **`.kasc` の `wms:`/`wmts:` 行（OGCタイルレイヤー）** — WMS/WMTS をレイヤーとして直接読み込めるようになった。`wms:タイトル | エンドポイント | layers=, styles=, format=, transparent=, version=` は GetMap を 256px タイル（EPSG:3857）へ分解して描画（Cesium は `{westProjected}` テンプレート、MapLibre は `{bbox-epsg-3857}`、OpenLayers は `ol.source.TileWMS`）。`wmts:` は `{z}/{x}/{y}`・`{TileMatrix}/{TileRow}/{TileCol}` の RESTful テンプレートと KVP GetTile エンドポイント（`layer=`/`tilematrixset=`/`matrixprefix=`）の両方を受け付け、`{z}/{x}/{y}` テンプレートへ正規化する。`opacity=`・`bbox=`・`off`・出典などタイル系の既存オプションも使え、データ取り込みパネル（kasc_loader/kasc_panel）からも利用可能。geo_webview の `/wms`・`/wmts` エンドポイントを指せば、稼働中 QGIS の描画をライブレイヤーとして表示できる
- **インスペクタの `plugin:` 行によるプラグイン起動** — `.kasc` に `plugin: <id> | key=value ...` と書くと、そのプロジェクトでのみプラグインを起動できる。`plugins.json` は利用可能プラグインのカタログとなり既定では自動ロードしない（`"auto": true` で常駐化も可）。宣言できるのはカタログまたはストレージプラグインの ID（外部 URL 直指定は不可）。起動したプラグインのレイヤーはプロジェクトスコープになり、プロジェクト切替・行削除・`| off` 指定でレイヤー除去＋`registerPlugin` の `meta.dispose()` が呼ばれ停止する。オプションは `manifest.options` にマージして渡され、真偽値・数値・カンマ区切り（配列）を解釈する。`listPlugins` ツールの結果に起動可能なカタログ一覧（`catalog`）を追加
- **自動更新の開発チャンネル** — バージョンにプレリリース接尾辞（`X.Y.Z-dev[.N]`）が付いたビルドは、`main` ブランチの `latest.json` / `kasugai_canvas.zip` ではなく `develop` ブランチの `latest-dev.json` / `kasugai_canvas_dev.zip` を参照するようになった。開発版 exe が公開最新版へ誤更新される事故を構造的に防止し、開発機は開発チャンネルの最新開発ビルドへ自動追従できる。`python run.py -B` はバージョンに応じて公開用（`kasugai_canvas.zip`・`latest.json`）／開発用（`kasugai_canvas_dev.zip`・`kasugai_canvas_setup_dev.exe`・`latest-dev.json`）の配布物を自動で切り替えて生成する
- **MapLibre エンジンの 3D 地形（テレイン）** — 設定「表示」タブに「3D地形（テレイン）を表示」・DEM ソース選択・誇張スライダを追加。`raster-dem` ソース + `map.setTerrain` で全ラスタ/ベクターレイヤーを地形へドレープする。DEM は Re:Earth Terrain（既定・Cesium 版と同じ `terrain.reearth.land` の terrarium TileJSON で楕円体高/標高の2種）・Mapterhorn・AWS Terrain Tiles・MapLibre デモ地形タイルから選択可能（地理院 dem_png は独自 encoding のため非対応）。有効時は最大ピッチを 85° へ緩和し、無効化時は deck.gl overlay 未使用なら 60° へ戻す。テレインはビュー設定として扱い、プロジェクト切替でリセットしない。`3dtiles:` レイヤー（deck.gl）はテレインを知らないため、タイルセット中心の `queryTerrainElevation`（誇張込み標高）を接地高として `groundDeckTileset` に渡し、テレイン ON/OFF・ソース/誇張変更・DEM タイル読込時に再接地させる
- **`.kasc` の `bookmark:` 行（QGIS ブックマーク）** — `.kasc` に `bookmark: <XMLパス>` と書くと、QGIS のブックマークエクスポート XML（qgis_bookmarks 形式）を読み込み、各ブックマークをカメラプリセットへ展開する。extent は EPSG:4326 が前提（それ以外・EPSG:3857 は自動推定して度へ変換）、回転は方位 `d=` へ引き継ぎ、高さは範囲が画面に収まる近似値を採用。全エンジン（Cesium カメラプリセット / MapLibre・OpenLayers・Leaflet カメラタブ）で同一 UI に並ぶ。geo_webview の `/kasugai` エクスポートは `bookmarks.xml` を自動出力してこの行を書く（`emit_bookmarks=False` で抑制）

### Changed

- **reinfolib プロジェクトを `plugin:` 行方式へ移行** — `installer/projects/reinfolib` は固定タイル座標を `geojson:` 行で直書きする静的構成だったが、`plugin: reinfolib | datasets=price,shelter,station,zoning` に置き換え、プラグインの表示範囲連動の動的取得に戻した
- **同梱プラグインの既定を宣言ロードへ変更** — `plugins.json` のエントリは従来の全自動ロードからカタログ化し、`plugin:` 行または `"auto": true` で起動する。これにより reinfolib 等が無関係なプロジェクトでも API を叩き続ける動作を解消

### Fixed

- **Leaflet 版で 3D Tiles がズーム操作時にベースマップから浮いて見える問題を修正** — `zoomanim` 発火時に deck.gl へ最終ビューを即座に適用していたため、タイル側の 0.25s CSS アニメーションと deck の先行描画がズレて建物が一瞬地面から浮いて見えていた。アニメーション中は `GridLayer._setZoomTransform` と同じ translate+scale を deck キャンバスへ掛けてタイルと一体で変形させ、終了時に来る `move` で変形を解除して実ビューへ再同期する方式へ変更。ドラッグ・ピンチ・flyTo・慣性パンは従来どおり `move` の毎フレーム同期で密着する（接地高 0m への自動接地 `groundDeckTileset` は従来から共通処理として適用済み）

## [5.27.0] - 2026-10-21

### Added

- **QML スタイル式で `is_layer_visible('名前')` をサポート** — `style=` で読み込んだ QGIS レイヤースタイル（.qml）の式評価に `is_layer_visible` 関数を追加し、別レイヤーの表示状態を参照した条件付きスタイルが使えるようになった。QGIS のレイヤーツリー側のチェック状態に相当し、KASUGAI では該当レイヤーの表示（`item.visible`）を返す。レイヤー名はタイトル・ID・グループパスの各セグメントで照合し、見つからないレイヤーは非表示（false）として扱う（QGIS のレイヤー無しと同じ）
- **不動産情報ライブラリ（国土交通省）連携プラグイン** — `web/PLUGIN/reinfolib` を同梱。表示範囲連動で XYZ タイル形式の GeoJSON（取引価格ポイント・指定緊急避難場所・駅別乗降客数・用途地域）を取得し、本体の geojson レイヤー経路に流す。取得は `/api/reinfolib?url=<target>` 中継経由（ローカルサーバー／Cloudflare Workers 双方に実装）で、API キーはサーバー側の `REINFOLIB_API_KEY` から注入（BYO キーは `localStorage.reinfolibApiKey`）。中継の接続先は `www.reinfolib.mlit.go.jp/ex-api/external/` 配下のみに限定
- **プラグインレイヤーの `style` オプション** — `registerPluginLayer` / `plugins.json` の `layer` 宣言に `style: "QMLファイルURL"` を追加し、プラグインが流す geojson レイヤーにも QGIS スタイル（単一・分類・ルールベース・ラベル）を適用できる
- **reinfolib 用バンドル QML スタイル** — `web/PLUGIN/reinfolib/qml/` に取引価格（オレンジ丸）・避難場所（緑シールド）・駅別乗降客数（紫ライン＋駅名ラベル）・用途地域（13区分＋その他の分類色分け）のスタイルを同梱し、プロジェクトの `geojson:` 行の `style=` からも参照できる
- **地域比較シート試作ツール** — `tools/region-compare/compare.mjs`。2〜3候補地域を同一観点（取引価格・避難場所・乗降客数・用途地域・防災4種・小学校区・所要時間・動物病院・公園）で確認し、確認済み/データなし/未確認を分けた比較シート（Markdown）と候補円 GeoJSON・カメラプリセット `.kasc` 行を生成する

### Changed

- **ドキュメントを `docs/` ディレクトリへ集約** — サイトの HTML・画像・`nav.js` を `docs/` に移動し、ルートの `index.html` は `docs/` へのリダイレクトに変更（GitHub Pages ソースを一箇所に集約）
- **reinfolib プロジェクトをスタイル付きに更新** — `installer/projects/reinfolib` の各 `geojson:` 行に `style=` を適用し、用途地域を既定表示化、`legend:` 行（凡例 SVG）と比較候補地域レイヤー・カメラプリセットを追加

### Fixed

- **run.py のバージョン同期がドキュメント移動に追随していなかった問題を修正** — `docs/` 集約後もルートの `nav.js`・各 HTML を参照していたため `--sync`/`-B` の整合チェックが失敗していた。同期・検査対象を `docs/` 配下へ更新

## [5.26.0] - 2026-10-15

### Added

- **AI の追加指示を保存・共有** — 管理 → AI → チャットの「追加指示」タブでモデルに依存しない指示を保存できる。通常はブラウザに保存し、Cloud Run では `KASUGAI_AI_INSTRUCTIONS` のサーバー設定を優先して `/api/gemini` 経由で適用する
- **GIS 案内エージェントの標準指示** — 対象地域・目的の把握、実データと架空サンプルの区別、資料作成時の出典とパーマリンクなどの運用方針を追加

## [5.25.0] - 2026-10-15

### Added

- **AI が「ベースマップなし」「ベースマップ透明」を選択可能に** — `listBasemaps` が疑似項目（`none`／`transparent`）を一覧に含めるようになり、`setBasemap` が両モードを受け付ける。「ベースマップを透明にして」「ベースマップをなしにして」等の指示が正しく動作する。`setBasemap` は内部IDと表示名（日本語・英語）の両方を解釈する

### Fixed

- **飛行中のレイヤ設定変更（インスペクター「登録」）で飛行が死ぬ問題を修正** — `applyInspector` がルート・再生状態・カメラ駆動ループを無条件リセットし、`walkMode` のまま入力も受け付けないゾンビ状態になっていた。適用前にルートのタイトル・距離・再生状態を退避し、IndexedDB からの非同期再登録後に位置・再生を復帰する。ルートが削除済み・読込失敗の場合は手動ウォークへフォールバックし、復帰待ちの間もキー入力を即座に解放する
- **`/basemap` コマンド・`setBasemap` API で「ベースマップなし」「ベースマップ透明」を選べなかった問題を修正**（上記 Added と同実装）
- **AI ブリッジが `listBasemaps` に実値を返さなかった問題を修正** — Copilot/Devin/Antigravity ブリッジは `listLayers`/`getCamera` のみ実値応答で、一覧系はプレースホルダだったため、AI は「曖昧なら listBasemaps で確認」と指示されながら実際の選択肢を一度も見られなかった。3 ブリッジとも `listBasemaps` を実値応答（`LOCAL_STATE_TOOLS`）に追加し、リクエストの `[State]` にベースマップ一覧を同梱。システムプロンプトにも特殊モードを明記

## [5.24.0] - 2026-10-14

### Added

- **`flyRoute` AI ツール** — 「AからBまで飛んで」「Cを経由して」等の自然言語指示から飛行ルートを自動生成する。経由地は座標・地名（`query`: ジオコーディング）・読込済みベクトル地物（`feature`: vectorSearch）を混在指定でき、同名候補が複数ある場合は直前の経由地に最も近いものを選択する。経由地間は直線補間し、Cesium の地形サンプリングで沿線標高を取得して各点に「標高＋地上高」の絶対標高（MSL）を焼き込むため、未読み込みタイル領域や山岳部でも地形に埋まらない。生成物は手描きルートと同じ GeoJSON LineString として IndexedDB に保存され、Fly パネルのルート一覧・編集・出力・削除がそのまま使える
- **距離ベースの自動飛行プロファイル** — `speed`/`agl` 省略時はルート総距離から既定値を自動決定（<2km: 50m/80km/h、<20km: 300m/200km/h、<100km: 800m/400km/h、<500km: 3,000m/1,000km/h、500km〜: 10,000m/2,000km/h）。`addFlyPath` で速度省略時にも同プロファイルを適用
- **`setFlySettings` AI ツール** — 再生中・選択中または指定ルートの速度・地上高・ピッチ・ループ・視点を変更する。「もっと速く」「地上50mで飛んで」等に対応。`agl`（地上高目標値）は MSL ルートでは生成時地上高（`properties.agl`、旧形式は疎サンプリングで推定）との差分を高度オフセットへ自動変換し、地形に追従したまま実際の飛行高度を変えられる。変更は `properties.fly` として GeoJSON に書き戻されリロード後も維持される
- **ルート設定の永続化** — `addFlyPath` が飛行設定（speed/height/pitch/step/loop/view）を `properties.fly` として GeoJSON に埋め込み、描画ルート復元（IndexedDB・フォルダ・サーバー全経路）時に適用する。設定を持たない旧形式の生成ルート（`source:"flyRoute"` または `heightReference:"MSL"`）は復元時に距離ベースの自動プロファイルへ移行する
- `startFlyPath` が `properties.heightReference: "MSL"` を認識 — 絶対標高が焼き込まれたルートでは地形高の二重加算をしない

### Fixed

- `flyPathLoop` が rAF の timestamp 巻き戻し（`flyPathLastTime` より過去）で delta<0 → 飛行距離<0 となり即座に停止していた問題を修正。低fps環境や手動再生（ダブルクリック/Wキー）でも発生し得た既存バグ
- `playFlyPath` がルートの読み込みと先頭移動だけで前進を開始しなかった問題を修正 — 読み込み完了を待って自動前進を開始する `playFlyPathAt` を新設
- `playFlyPathAt` がルート選択セレクトの `<option>` 未描画タイミング（リロード直後の描画ルート復元中）に `select.value` 代入に失敗し手動モードに落ちる問題を修正 — 代入前にセレクトを再描画し、`setMode` が拾えなかった場合は `startFlyPath` を直接呼ぶフォールバックを追加
- 地形サンプル欠損の補完を隣接値コピーから両隣の線形補間へ変更 — 欠損区間直後に高度が階段状に変化していた問題を解消
- 地形サンプリングレベルを距離適応に変更（<20km: L13、<200km: L12、それ以上: L11）— 長距離ルート生成時の大量タイル取得による遅延を解消

## [5.23.0] - 2026-10-14

### Added

- ブリッジハブの待受ポートを `BRIDGE_HUB_PORT` 環境変数で変更可能に — アプリ本体・ハブ・capabilities 通知がすべてこの値に揃う（既定 8511。ブラウザ側の設定変更は不要で、capabilities が実ポートを通知する）
- チャットヘッダーに AI プロバイダのドロップダウンを追加 — 実際に使えるプロバイダ（Gemini はキー設定済みまたは aiProxy、OpenAI互換はキー設定済み、Copilot/Devin/Antigravity はブリッジ疎通可、外部エージェントはエンドポイント設定済み）のみが選択肢に出る。切替は設定画面のプロバイダ・エンドポイント・有効フラグと同期し、モデル名は従来どおりヘッダーに表示。ブリッジが使える環境では API キー未設定でもチャットパネルを開けるようにした
- プロバイダ選択時の接続確認表示 — 切替（および起動時の選択復元）後、実際に接続できるまでドロップダウンを赤背景＋ラベル「接続中…」で表示し、確認できたらモデル名表示に戻る。確認失敗時は赤のまま「未接続」を表示する。**チャット側の確認は `/health` の軽い疎通のみ** — `/models` による実接続テスト（Copilot は SDK 接続＋モデル一覧取得、Devin は `devin acp` 起動・認証、Antigravity は `agy models` 実行）は**設定画面での操作時にのみ**行う。チャットのドロップダウンで切り替えてもバックエンド CLI の起動・ブラウザ認証は発火しないため高速。外部エージェントは `/health`（ブリッジ型実装）または `/agent` への最小プローブ POST（`ping` フラグ＋空メッセージ、プロトコル応答が返れば接続済み）で確認し、設定画面でも同じ実疎通テストを実行してステータスに反映する
- AI 設定をプロバイダ別の専用画面に分離 — ブリッジ系プロバイダ選択時は従来、全プロバイダ（Copilot/Devin/Antigravity/外部エージェント）の案内文が同時に表示されていたが、選択中プロバイダの項目だけを表示するようにした（他プロバイダのヒント・モデル欄・トークン/BYOキー欄は非表示）
- Devin プロバイダの設定画面に「Devin APIキー」欄を追加 — `localStorage`（`devinApiKey`）に保存し、`X-Devin-Api-Key` ヘッダで `/agent`・`/models` リクエストに同梱（https/localhost 宛のみ）。devin-bridge は受け取ったキーで `devin acp` の `authenticate`（`meta.api_key`）を行い、キー変化時は acp を再起動して再認証する。環境変数 `DEVIN_API_KEY` に未設定でもブラウザ PKCE ログインを回避できる（**サービスユーザーキー**が必要 — PAT は `devin acp` の認証では拒否される）。ブリッジは起動・認証の失敗理由を `/models` の `error` フィールドで返し、設定画面のステータス欄とチャットヘッダー（「未接続」のホバー）に原因を表示する

### Fixed

- 保存済みブリッジエンドポイントが死んでいる場合の自己修復 — 旧バージョンのポート（8513 等）が localStorage に残っているとチャット送信が「Failed to fetch」で失敗していた。送信の接続失敗時にブリッジ系プロバイダの既知候補を疎通確認し、生存しているエンドポイントへ一度だけ自動で切り替えて再試行し、保存値と設定欄を更新するようにした

## [5.22.0] - 2026-10-13

### Changed

- ブリッジの手動起動ポート（8788/8789/8791）の自動検出・案内を廃止 — ブリッジハブ（8511）への集約に伴い、ユーザー向けの接続経路をハブ1本に単純化。エンドポイント欄に任意URLを入力すれば従来どおり接続は可能（同梱ブリッジの単体起動は開発・デバッグ用途として残置）
- ドキュメント整備 — エージェント連携が双方向（ブラウザ→エージェント: ハブ 8511、エージェント→ブラウザ: アプリ本体 8510 `/api/command`）である旨と、3ポート分離 vs 1ポート集約の設計判断を明記

## [5.21.0] - 2026-10-13

### Changed

- アプリ版のブリッジ構成を1本化（ブリッジハブ）— 従来は Copilot・Devin・Antigravity の3ブリッジを起動時にすべて常駐させていた（8511/8512/8513）が、常駐プロセスを `bridge-hub/`（127.0.0.1:8511）1本に集約。ハブは `/agent` の `provider` フィールドと `/models?provider=` でプロバイダを振り分け、選択されたブリッジだけを内部ポート（8521/8522/8523）で子プロセスとして遅延起動する。プロバイダ切替時は前の子を停止するため常時最大1プロセスのみ（`/agent` 処理中の切替は完了を待ってから実行）。起動時に旧版の常駐ブリッジ残骸（8512/8513）は掃除する。`/api/capabilities` は `copilot`・`devin`・`antigravity` 各 endpoint をすべてハブの 8511 で通知。フロントのエンドポイント自動検出・疎通ステータス・モデル一覧もハブ経由に統一
- ブリッジのモデル一覧取得をコールドスタート耐性のあるものに改善 — ハブが子ブリッジを起動している間は応答が遅れるため、タイムアウトを 30 秒に延長しネットワーク失敗時も一定回数再試行するようにした

## [5.20.1] - 2026-10-13

### Fixed

- Antigravity ブリッジの MCP 接続不整合を自己修復 — agy の MCP 登録はグローバル設定1本のため、別ポートのブリッジ（手動起動・既定8791等）が上書きすると agy 側が存在しないポートへ接続し「MCPサーバーへの接続エラー」（Connection refused）になっていた。`/agent` ごとに `~/.gemini/config/mcp_config.json` の登録URLを検査し、自分のポートと違えば agy 起動前に再登録するようにした。また agy は会話開始時の URL に紐付き続けるため、古い URL で作られた会話の再開は修復後も失敗し得る — ターン中にブリッジの `/mcp` へ一度もリクエストが届かず、ツール呼出の失敗または MCP 接続エラー系の応答が見えた場合はその会話を破棄して新規会話で一度だけ再試行する

## [5.20.0] - 2026-10-13

### Added

- `antigravity-bridge/` — Google Antigravity CLI（`agy`）によるローカルブリッジ。AI プロバイダの「Antigravity」選択肢はアプリ版のみ表示され、利用者自身の Google アカウントでログインした agy を AI チャットのエンジンとして利用できる。ブリッジは agy の headless 実行（`--output-format stream-json`・stdin へ `{"event":"user"}` 形式で送信）を駆動し、プロジェクト単位で `--conversation` による会話継続を行う。地図ツールはブリッジ内の HTTP Streamable MCP サーバー（`/mcp/<project>`）を `agy mcp add` で登録・`permissions.allow` に `mcp(kasugai/*)` を追加して agy に公開。ツール呼び出しはブリッジでキューイングして `actions` として返し、実行はブラウザ側の既存仕組み（確認ダイアログ含む）に委譲する
- アプリ版の Antigravity ブリッジ自動起動 — ローカルサーバー起動時に `antigravity-bridge/` を Node 子プロセスとして起動し `127.0.0.1:8513` で待受け（要 Node.js＋Antigravity CLI。`node_modules` 無しの初回は `npm install --omit=dev` を自動実行。`KASUGAI_NO_ANTIGRAVITY_BRIDGE` で無効化・8513 使用中はスキップ・アプリ終了時に道連れ停止・標準出力は `antigravity-bridge.log` に記録）。`/api/capabilities` が `antigravity.endpoint` と feature `antigravityBridge` を通知し、フロントは通知エンドポイント → 8513 → 8791（手動起動の既定）の順で疎通するブリッジを自動検出する。配布 ZIP に `antigravity-bridge/` を同梱
- Antigravity モデル選択 — Antigravity プロバイダの設定欄でブリッジの `GET /models`（`agy models` 由来）から取得した利用可能モデルを選択可能に。選択値は `/agent` 要求の `model` フィールドでブリッジへ送られ、agy の `--model` に適用される
- リモートコマンド経路（アプリ版・local ティア）— ローカルサーバーが `POST /api/command`（コマンド投入・採番 id 返却）・`GET /api/command?since=<id>&wait=<秒>`（ブラウザ側ロングポーリング受信）・`POST /api/command/results`・`GET /api/command/results`（外部プロセスの結果回収）を公開。Devin Desktop・Copilot CLI・任意スクリプトなど HTTP を話せるローカルプロセスが、チャットツールと同一のコマンド名・引数で開いている地図をリアルタイム操作できる（`{"name":"flyTo","args":{...}}` または `{"commands":[...]}`・最大50件/回）。実行結果は `{"id","ok","result"}` で返却され、破壊的操作はチャット同様確認ダイアログが出る。capabilities の `remoteCommand` feature で通知

## [5.19.0] - 2026-10-13

### Added

- データソース（MCP 接続）— 管理 → AI → データソース でリモート MCP サーバー（Model Context Protocol・Streamable HTTP）を登録し、そのツールを AI チャットの functionDeclarations へ `<サーバーキー>__<ツール名>` で合成（`web/mcp.js` 汎用クライアント＋localStorage `mcpServers` レジストリ。`initialize`→`tools/list`→`tools/call`、SSE 応答パース、`Mcp-Session-Id`/`MCP-Protocol-Version` ヘッダ、tools/list ページネーション対応）。読み取り系のみ既定公開で、書き込み系は「書き込み系ツールも AI に公開する」ON 時のみ合成＋実行ごとに確認ダイアログ。登録サーバーは起動時に自動接続され、`kasugaiApi.mcp` からも操作可能
- Box 接続 — 公式リモート MCP（`https://mcp.box.com`）専用の接続ボタン。OAuth 2.0 + PKCE をブラウザ内で完結（client secret 不要・`web/box.js`）、アクセストークンは BYO として localStorage にのみ保存し、期限切れは refresh_token で自動更新。Box Developer Console での Custom App 作成＋リダイレクト URI 登録（Enterprise は Admin Console での MCP 有効化）が事前準備として必要
- `POST /api/mcp?url=...` — CORS 非対応のリモート MCP サーバーへの薄い中継プロキシを3バックエンドに実装（ローカル Rust サーバー・`functions/api/mcp.js`・Cloud Run `agent/`）。Authorization・MCP セッションヘッダ・ボディをそのまま転送するのみ（BYO トークン転送・キー隠蔽ではない）。ブラウザは直叩きが TypeError（CORS）の場合に同パスへ自動フォールバック。capabilities の `mcpProxy` feature で通知。SSRF 対策: local は `/api/fetch` と同一ポリシー（`kasugai_canvas.fetch.json` で LAN 許可可）、workers は https 限定＋`MCP_ALLOWED_HOSTS` 環境変数で接続先制限可、cloudrun は private/loopback 解決結果を拒否

## [5.18.0] - 2026-10-13

### Added

- `devin-bridge/` — Devin CLI の ACP（Agent Client Protocol）によるローカルブリッジ。AI プロバイダの「Devin」選択肢はアプリ版のみ表示され、選んで保存すると疎通したブリッジへエージェント接続が自動設定され、利用者自身の Devin アカウント（ブラウザ認証または `DEVIN_API_KEY`）を AI チャットのエンジンとして利用できる。ブリッジは `devin acp` を stdio JSON-RPC で駆動し、地図ツールはブリッジ内の HTTP Streamable MCP サーバー経由で Devin に公開。ツール呼び出しはブリッジでキューイングして `actions` として返し、実行はブラウザ側の既存仕組み（確認ダイアログ含む）に委譲する
- アプリ版の Devin ブリッジ自動起動 — ローカルサーバー起動時に `devin-bridge/` を Node 子プロセスとして起動し `127.0.0.1:8512` で待受け（要 Node.js＋Devin CLI。`node_modules` 無しの初回は `npm install --omit=dev` を自動実行。`KASUGAI_NO_DEVIN_BRIDGE` で無効化・8512 使用中はスキップ・アプリ終了時に道連れ停止・標準出力は `devin-bridge.log` に記録）。`/api/capabilities` が `devin.endpoint` と feature `devinBridge` を通知し、フロントは通知エンドポイント → 8512 → 8789（手動起動の既定）の順で疎通するブリッジを自動検出する。配布 ZIP に `devin-bridge/` を同梱
- Devin モデル選択 — Devin プロバイダの設定欄でブリッジの `GET /models` から取得した利用可能モデルを選択可能に。選択値は `/agent` 要求の `model` フィールドでブリッジへ送られ、新しいセッションに適用される

### Changed

- ドキュメントの AI 連携方針を更新 — Copilot は公式 Copilot SDK、Devin は公式 Devin CLI/ACP を使ったローカルブリッジ連携であることを明記。消費者向け Copilot Web UI の自動操作は提供しない。Microsoft 365 Copilot は公式 API が存在するが、ライセンス・アプリ登録・テナント管理者同意・権限設定を要するため本ブリッジには含めない旨を出典リンク付きで説明

### Fixed

- `web/app.js` 起動処理で残っていた旧関数名 `updateCopilotProviderOption()` の参照を `updateBridgeProviderOptions()` に修正（ページ初期化時の JavaScript エラーを解消）

## [5.17.0] - 2026-10-13

### Added

- AI プロバイダに「外部エージェント」を追加 — Gemini / OpenAI互換（API系）と GitHub Copilot / 外部エージェント（ブリッジ系）を1つのプロバイダ選択に統一。プロバイダ名には【API】/【ブリッジ】のカテゴリ接頭辞を表示。ブリッジ系はエンドポイントURL・Bearerトークン・BYOキー送信を共通のブリッジ欄で設定し、Copilot 選択時のみモデル選択と疎通ステータスを追加表示
- Copilot ブリッジのポート奪還 — アプリ起動時に 8511 が占有されていても、占有者がブリッジ（`/health` で確認）なら強制停止して新版へ差し替える。前回起動の残骸や旧バージョンのブリッジが残っていても自動で置き換わる（ブリッジ以外のプロセス占有時は従来通りスキップ。Windows: netstat+taskkill / Unix: lsof+kill）

### Changed

- AI 設定画面の統合 — 「エージェント」タブを廃止し、管理 → AI → チャット のプロバイダ選択に一元化。旧「チャットを外部エージェントへ送信」チェックは廃止しプロバイダ選択が唯一の切替源（localStorage キーは後方互換を維持）。外部エージェント用の未接続メッセージを Copilot 用と分離
- ドキュメントに接続しない AI の方針を明記 — Microsoft 365 Copilot・消費者向け Copilot の UI 自動化は利用規約違反のため提供しない。ブリッジは公式 SDK/CLI 等の正規プログラム経路があるものに限定

## [5.16.0] - 2026-10-12

### Added

- AI チャットのプロバイダ切替 — 管理 → AI → チャット の「AI プロバイダ」で Gemini（既定）と OpenAI互換 を選択可能に。OpenAI互換はベースURL・APIキー・モデル名を指定し、GitHub Models（GitHub PAT）・OpenAI・Azure OpenAI・Ollama・LM Studio 等の chat/completions 互換エンドポイントへ接続（ツール宣言は OpenAI tools 形式へ変換して function calling ループを共有）
- `copilot-bridge/` — GitHub Copilot SDK によるローカルブリッジ。AI プロバイダの「GitHub Copilot」選択肢はアプリ版のみ表示され、選んで保存すると疎通したブリッジへエージェント接続が自動設定され Copilot 契約を AI チャットのエンジンとして利用できる（Copilot に直接呼べる公開APIは無いためブリッジ経由が正規ルート。要 Copilot サブスクリプション。通常版は選択肢非表示・手動ブリッジはエージェントタブから接続。ブリッジ疎通確認を設定画面に表示）
- アプリ版の Copilot ブリッジ自動起動 — ローカルサーバー起動時に `copilot-bridge/` を Node 子プロセスとして起動し `127.0.0.1:8511` で待受け（要 Node.js＋Copilot CLI。`node_modules` 無しの初回は `npm install --omit=dev` を自動実行。`KASUGAI_NO_COPILOT_BRIDGE` で無効化・8511 使用中はスキップ・アプリ終了時に道連れ停止・標準出力は `copilot-bridge.log` に記録）。`/api/capabilities` が `copilot.endpoint` と feature `copilotBridge` を通知し、フロントは通知エンドポイント → 8511 → 8788（手動起動の既定）の順で疎通するブリッジを自動検出する。配布 ZIP に `copilot-bridge/` を同梱
- Copilot モデル選択 — Copilot プロバイダの設定欄でブリッジの `GET /models` から取得した利用可能モデルを選択可能に（`gpt-5`・`claude-sonnet-4.5` 等）。選択値は `/agent` 要求の `model` フィールドでブリッジへ送られ、セッションのモデルが切り替わる。未選択時はブリッジ既定（`COPILOT_BRIDGE_MODEL`）

### Changed

- 外部エージェントへの要求 JSON に `tools` フィールドを追加 — 現在公開中のツール宣言（functionDeclarations 形式）を同梱。エージェント側がツール一覧を登録できる（copilot-bridge が使用。既存エージェントへの影響なし・追加フィールドのみ）

## [5.15.0] - 2026-10-12

### Added

- AI チャットのツール実行上限を設定化 — Gemini 設定パネルの「ツール実行の上限往復数」（既定 10・1〜20 でクランプ）で変更可能に。上限到達時は一度中断してユーザーに継続確認を出し、承認なら現行設定値ぶんを 1 枠追加して続行、拒否なら中断
- `setToolMaxSteps` ツール — AI への指示（「上限を 15 にして」等）でツール実行上限を変更（設定パネル・localStorage と同一の設定を更新）
- `addFlyPath` ツール — GeoJSON LineString / MultiLineString から飛行ルートを生成・登録。手描きルートと同じ IndexedDB ストアに保存されるためリロード後も復元。`listFlyPaths` → `playFlyPath` と連携し「地点を巡るルートを作って飛んで」が一連の指示で完結
- AI へのデータ作成指示で形式未指定の場合、GeoJSON を生成して `addDataLayer` で即表示する既定動作をシステム指示に明文化（全 8 言語）
- AI が URL 指定で追加するレイヤーの実在確認 — `addLayer` / `addGeoJsonLayer` は適用前に http(s) URL への到達確認を行い、存在しない・到達不能な URL は拒否して理由をモデルへ返す。`applyInspector` は設定内で新規追加されるデータレイヤー行の URL のみ一括確認（`proxy=on`・`DATA/` 相対パス・タイル系・既存行の URL は対象外。ローカル版は `/api/fetch` 経由で検証）
- チャットの AI 応答を Markdown 描画に対応
- AI の位置リンク案内に自オリジン URL をシステム指示へ追加

### Changed

- ドレープ設定を対象地形ごとの個別選択に変更 — 「ドレープを適用するレイヤー」の共通選択を廃止し、DEM／3D Tiles それぞれの直下に XYZ・ベクター・ベクター高速ドレープ（実験的）のチェックを配置。対象ごとに適用レイヤーを独立して選べる（例: XYZ は 3D Tiles のみ、ベクターは DEM のみ）
- `window._viewer` を開発者ツール・E2E 検証向けに公開（内部向けのデバッグ面）

### Fixed

- `.kasc` 宣言の Google 3D Tiles レイヤーと組み込みトグルの二重登録を解消
- `ensureDrawnRouteFlyPath` の並行実行で同一描画ルートが多重登録される競合を直列化で修正

## [5.14.0] - 2026-10-11

### Added

- `.kasc` の `base:` に特殊値 `transparent`（ベースマップ透明）・`none`（ベースマップなし）を追加 — 初期表示モードを設定ファイルで指定可能に（従来は UI 選択のみ・.kasc では表現不可）
- `3dtiles:` 行で `tile.googleapis.com` の URL に Maps API キー（BYO またはサーバー配布）を自動付与 — `key=` を .kasc に書かずに Google Photorealistic 3D Tiles をレイヤーとして宣言可能に
- Cloud Run 専用初期設定 `agent/cloudrun.kasc` — 存在すれば `run-cloudrun.py` がデプロイ時に `gs://<bucket>/kasc/default` へアップロードし、ローカルの `web/projects/` と別設定で動作（`--kasc FILE` / `PROJ:FILE` / `none` で制御可）
- `run-cloudrun.py`: 非秘密のデプロイ設定を `kasugai_canvas.cloudrun.json`（gitignore）に保存し引数なし再デプロイ対応。認証・Gemini・Maps のシークレットは Secret Manager 既存登録を再利用。`gcloud` が PATH に無い場合も既定インストール位置から探索
- `run.py --cloudrun`: 保存済み設定で Cloud Run へデプロイ。`--publish --cloudrun` でリリース→push→Cloud Run 反映まで一括化

## [5.13.0] - 2026-10-11

### Added

- Cloud Run デプロイ自動化スクリプト `run-cloudrun.py` — gcloud 認証確認・API 有効化・Artifact Registry・Cloud Build（ローカル Docker 不要）・Secret Manager 登録・GCS バケット作成・実行 SA 権限付与・`gcloud run deploy`・`/health`/`/api/capabilities` 検証まで一括。Cloud Shell でも実行可能
- Google Maps Platform キーのサーバー配布 — バックエンドに `GOOGLE_MAPS_API_KEY` を設定すると `/api/capabilities` が `google.mapsApiKey` を通知し、ブラウザは `googleMapsApiKey` 未保存時に自動登録（BYO キー優先。Cloud Run・Cloudflare 双方で同一契約）。キーは設計上ブラウザに露出するため GCP の HTTP リファラ制限で保護
- `.gcloudignore`（`.dockerignore`・`.gitignore` を再利用し Cloud Build のアップロードを軽量化）

### Fixed

- 認証モード時に `/api/gemini` 呼び出しへ kasugai トークンが付かず 401 になる問題を修正 — `callGemini` がプロキシ経由時に `Authorization: Bearer` を付与し、`functions/api/gemini.js` が Bearer の kasugai トークンを受理（Cloudflare Pages/Cloud Run モード5は Cookie を発行しないため必須）

## [5.12.0] - 2026-10-11

### Security

- `.kasc` エクスポート・クラウド保存時に `restoreKasc` を適用し、`/api/data/...?token=` のセッショントークンが .kasc に混入しないよう `gs://`/`r2://` に復元
- 資料モーダルの Markdown（`renderMarkdownLite`）で `javascript:`/`data:` 等のスキームをリンク化しないよう制限（http(s)/相対のみ）
- `/api/data` の配信 Content-Type を拡張子由来の固定マッピングに変更（Workers・Cloud Run 両方）。保存・リクエストされた `text/html` 等は `application/octet-stream` で返し stored XSS を遮断
- 外部エージェントへの BYO Gemini キー送信（sendKey）を `https:` または `localhost`/`127.0.0.1` のみに限定。他の `http:` 宛は送信前に中止
- `attr`（出典）フィールドの HTML を許可リスト型サニタイズ。`a`/`img`/装飾タグのみ・URL スキーム検証・イベント属性除去で、細工した .kasc によるページ内スクリプト実行を遮断（描画時のみ・ファイル非破壊）
- `/api/fetch`（ローカル版 CORS プロキシ）でプライベート/ループバック/リンクローカル等への接続を既定拒否（SSRF 対策）。`kasugai_canvas.fetch.json` の `allow`（ホスト名・個別IP・IPv4 CIDR）で社内 LAN 等を明示許可可能

### Added

- 管理ウィンドウ「その他」タブに「データ取得プロキシ」設定欄を追加（`/api/fetch` の許可リストを 1 行 1 エントリで編集・保存。`GET/PUT /api/fetch/settings`、ローカル実行のみ公開）
- ドキュメントページ `security.html` — 実装済みの保護機構と既知の制限を集約

## [5.11.0] - 2026-10-11

### Added

- 内蔵AI向けのサーバーキー隠蔽プロキシ `POST /api/gemini` を Cloudflare（Pages Functions / Workers）と Cloud Run の両基盤に実装。`GEMINI_API_KEY` をサーバー側シークレットに設定すると `/api/capabilities` が `aiProxy` を通知し、BYO（Bring Your Own）キー未設定の訪問者でも内蔵AI（48ツール・地図操作・資料生成）がそのまま使える。`model` 必須・`GEMINI_MODELS` 許可リスト・1MB 上限・レート制限・認証モード連携（トークン/Cookie/IAP）
- ドキュメントページ `ai-tools.html` — 内蔵AIが制御できる全48ツールの引数・提供条件・実行モデルの詳細仕様
- Gemini 設定タブにサーバーキー経由のAI利用可否表示（`aiProxy` 検出時）

### Changed

- Gemini 既定モデルを `gemini-3.1-flash-lite` に更新（`gemini-2.5-flash` が新規キーで使用不可になったため）
- Gemini 設定のセキュリティ注記を正確な脅威モデルに更新（localStorage はオリジン・プロファイル分離のため他ユーザーからは読み取れない旨を明記）
- ハッカソン提出を「V3（AI 連携）の強化」として再構成（`hackathon.html`・`features/v3.html`）

### Removed

- サーバーサイドエージェント実装を廃止（Cloud Run `POST /agent/chat`・Cloudflare 移植版・`agent/app/agent.py`・`tools.py`・`google-genai` 依存）。エージェントはブラウザ内蔵AIに集約し、外部エージェント窓口は任意URL接続の拡張点として残置
- V6（ANTIGRAVITY エージェント完成）のバージョン予約とドキュメントページ `features/v6.html` を撤去
- ドキュメントサイドバーのページ内目次（このページ）

### Fixed

- BYO キー未設定時に `noApiKey` で早期 return し `/api/gemini` プロキシへ到達しなかった問題

## [5.10.0] - 2026-10-11

### Changed

- 「共有」タブを廃止し、現在位置URLコピーをタブバー右端の 🔗 アイコンに集約（クリックでコピー、✓フィードバック付き）
- サイドパネルのタブ順を使用頻度・操作の流れに合わせて見直し（レイヤ → 凡例 → 検索 → 属性 → カメラ → 表示 → 情報）

## [5.9.0] - 2026-10-11

### Added

- サイドパネル右端に ⚙ ボタンを追加し、管理ウィンドウ（モードレス・ドラッグ移動・最小化可能）を新設。上部カテゴリタブ＋カテゴリ内サブタブの2階層で「プロジェクト / AI / Google Maps / アプリ（ローカルサーバー版のみ）/ その他」を整理
- サイドパネル右端に ? ボタンを追加し、オンラインヘルプを新規タブで直接開くようにした

### Changed

- サイドパネルを閲覧用（レイヤパネル）に再構成。「Google」「アプリ」「設定」のトップタブを撤去し、管理系機能は管理ウィンドウへ移設（Gemini・外部エージェント・生成プラグインは「AI」、Maps キー・3D Tiles は「Google Maps」、rclone・クラウド・ドライブ・保存は「アプリ」、言語・ポート・更新・停止は「その他」）
- 旧「設定」タブは表示系だけが残ったため「表示」タブに改名し、サブタブを 地形 / ドレープ / 3D Tiles / 効果 に整理
- 断面クリップを設定からカメラタブへ移設（カメラ位置依存の操作のため）
- 3D Tiles パネルの各項目の説明文をホバー時のみ対象項目の上に表示するツールチップ化（`pointer-events:none` で項目操作を妨げない）

### Fixed

- 表示タブ整理時のサブパネルIDリネームに追従できず「ベクター描画件数の上限」入力欄が潰れていた問題を修正

## [5.8.1] - 2026-10-10

### Changed

- CesiumJS を 1.145 から 1.146 に更新（implicit tiling の読み込み高速化・メモリ削減、ドレープされたポリラインの幅修正などを含む）

### Fixed

- レイヤータブの「ベクター描画件数の上限」入力欄が `.terrain-control input{width:15px}` の影響で 16px に潰れていた問題を修正
- アプリパネル移動に伴い `.terrain-control` の外に出た権限ラジオボタンが全幅に伸びていた問題を修正（チェックボックス・ラジオを小さい既定サイズに戻す）

## [5.8.0] - 2026-10-10

### Changed

- 「アプリ」パネルのサブタブを依存する外部システム・スコープごとに4分割。rclone（ツール導入・リモート追加/OAuth）・クラウド（接続・停止）・ドライブ（Windows の `net use` によるドライブ割当）・保存（プロジェクトへの書き込み: `.kasc` クラウド保存・起動時自動接続行の生成・`_local/` 納品パッケージ生成）に整理し、各タブに独立したステータス行を設置
- 「起動時の自動接続」（インスペクタへの `cloud:` 設定行生成）をクラウドタブから保存タブへ移動。プロジェクトに保存される設定としてスコープ基準で統一

## [5.7.0] - 2026-10-10

### Changed

- ローカルサーバー版のみの機能（rclone クラウド連携・プロジェクト保存/納品パッケージ生成）を設定パネルからトップ階層の新設「アプリ」パネル（クラウド・保存のサブタブ）へ移動。V5（アプリ化・ローカル連携）の機能群を1箇所に集約し、設定パネルは環境非依存の項目のみとなった
- 「アプリ」タブは capabilities の `cloudRclone`（127.0.0.1 ローカル実行）がある環境でのみ表示され、静的配信・コンテナ実行ではタブ自体が非表示になる

## [5.6.0] - 2026-10-10

### Added

- 納品用ローカル化で `3dtiles:` レイヤーのリモート参照に対応。`tileset.json` を起点に外部タイルセット（.json）とコンテンツ（`content.uri`/`contents[].uri`）を再帰的に辿り、`DATA/http/3dtiles/<name>/` へ一式取得して複製 .kasc の参照をローカルの tileset.json に書き換える（保存先は取得元別 `cloud/`・`http/`・`local/` の原則に従う）。ルートディレクトリ外・別オリジンへの参照は `_ext/` に集約し参照元 JSON の uri を相対パスへ書き換え。対応は `http/_sources.json` に記録。ベースマップ相当のサービス（`tile.googleapis.com` の Google Photorealistic 3D Tiles・`assets.cesium.com`/`api.cesium.com`）と implicit tiling は対象外。上限は 1タイルセット 10,000 ファイル・1ファイル 256MB。API 応答に `tilesets`・`tilesetSkipped` を追加
- 納品用ローカル化で `xyz:` 行のリモート `{z}/{x}/{y}` テンプレートに対応。タイル本体は取得せず（範囲が曖昧なため）、ユーザーがタイルを配置する受け皿 `DATA/http/xyz/<name>/` を生成し（配置手順の `_README.txt` を同梱）、複製 .kasc の参照をローカルテンプレートへ書き換える。元 URL は `http/_sources.json` に記録し API 応答に `xyzTiles` を追加。ローカルの `DATA/.../{z}/{x}/{y}.png` 参照は従来通り `DATA/local/` へディレクトリごと複製。`base:` のベースマップ相当は対象外
- `xyz:` 行に `minimumLevel=`（互換 alias `minZoom`）と `bbox=西経,南緯,東経,北緯` オプションを追加。Cesium の `minimumLevel`/`rectangle` に反映され、タイル未配置範囲へのリクエストを抑止。bbox 指定時は flyTo もその範囲を向く

## [5.5.0] - 2026-10-10

### Added

- 設定 > プロジェクトタブに「プロジェクトルート」欄を追加。現在のプロジェクトの実フォルダ（外部プロジェクトは .kasc のある登録フォルダ、通常プロジェクトは `projects/<id>/`）を表示し、相対パス解決の基点を画面上で確認できる。ローカルサーバーは `projects.json` の応答に `dir`（実パス）を付与し、外部プロジェクトは `kasc`（実ファイル名）も返す。静的配信・コンテナ実行ではパスを露出させず `projects/<id>/` 表示にフォールバック

## [5.4.0] - 2026-10-10

### Changed

- 納品用ローカル化の出力を `<プロジェクト名>_local/` ワークスペース生成に変更。元プロジェクトは変更せず、群マニフェスト `projects.json`・プロジェクト複製・`DATA/` を含む自己完結パッケージを生成する。フォルダごと ZIP にして渡せば受け取り側は複製内の .kasc を開くだけで群登録される
- 複製した既存ローカルデータは `DATA/local/` に集約し、取得したデータ（`http/`・`cloud/`）と混在しない。複製 .kasc の既存参照は `DATA/local/x`・`../DATA/local/x` に書き換える（`sql:` クエリ内リテラル・`style=`/`qml=`・タイル系行のローカル参照も対象）
- 共有スコープは `_local/DATA/`（`../DATA` 参照）、専用スコープは複製内 `DATA/`（`DATA` 参照）に取り込み、元のローカル `DATA/`・親の共有 `DATA/` も複製するため `_local/` 単体で全参照が解決する
- 再実行は `_local/` を毎回作り直すため、前回出力や別スコープの残りファイルが混ざらない
- UI は生成先パスを結果表示に含め、元プロジェクトが変わらないためリロードを廃止。API 応答に `outputPath`・`projectDir` を追加
- 同梱サンプルプロジェクト（default）の .kasc をリモート URL 版に戻した（ローカル化は `_local/` 側で行うため）

## [5.3.1] - 2026-10-10

### Changed

- インストーラー同梱のサンプルプロジェクト（default）をローカル化: 外部 HTTP(S) 参照（GeoParquet・FlatGeobuf・GeoJSON・info/legend）を共有 `DATA/http/` にダウンロードして `../DATA/http/` 相対参照へ書き換え、出典一覧を `DATA/http/_sources.json` に記録。オフライン環境でもサンプルがそのまま動作し、5.3.0 の共有データ参照（`../` スコープ）の実例にもなっている

## [5.3.0] - 2026-10-10

### Changed

- 納品用ローカル化に「共有（既定）」／「専用」の保存先選択を追加。共有はプロジェクトフォルダの1つ上の `DATA/`、専用はプロジェクト内の `DATA/`。API は `scope: "shared" | "project"` を受理し、省略時は共有。
- HTTP(S) の保存先を `http/` に統一し、旧保存先との互換維持は行わない。クラウド出力は `cloud/<取得元ハッシュ>/` に分離。
- SQL のローカル化結果も相対パスで保存し、描画・属性検索時に解決。納品先の登録IDに依存しない。

### Fixed

- 出典一覧と既存ファイルを考慮して同名衝突を回避（大文字小文字違い・出典一覧の予約名を含む）。ローカル化処理の同時実行を直列化。
- 群マニフェストを先に読み、起動対象にも指定の表示名・従来の指定IDを反映。`dir` を指定すればマニフェストの `id` は省略可能。内部IDは画面・API用に引き続き自動生成。

### Added

- **共有データ参照（`../`・階層スコープ）**: `.kasc` の相対URLで `..` がプロジェクトフォルダの1階層上を指すようになった。通常プロジェクトは `../DATA/x` が全プロジェクト共有の `projects/DATA/` に、外部プロジェクトは .kasc のあるフォルダと並列の `DATA/` に解決される。さらにプロジェクト群フォルダに `projects.json`（群マニフェスト）を置くと階層スコープが有効化され、`納品/{DATA, ProjectsA/{projects.json, P1, P2}, ProjectsB/{...}}` の構成で `../` = 群内共有、`../../DATA/` = 全プロジェクト群が共有するワークスペースルートの DATA/ になる。マニフェストの連続する分だけ上に出られ、無い構造では1階層上まで（それより上は拒否。外部プロジェクトでは `..` をブラウザのURL正規化で畳まれない `@parent` マーカーとして送信しサーバー側で解決）
- **プロジェクト群の一括登録**: 群の中の .kasc を1つ登録すると、親フォルダの `projects.json`（群マニフェスト、`{id,title,dir?,kasc?}` の配列）に列挙された全プロジェクトがまとめて登録される。`/api/projects/register` の応答 `registered` に全 id が返る。ZIP 納品では群内の .kasc を1つダブルクリックするだけで全プロジェクトが一覧に並ぶ

## [5.2.0] - 2026-10-10

### Added

- **.kasc ファイル関連付けによる起動（外部プロジェクト）**: インストーラー版で `.kasc` ファイルをダブルクリックすると、そのファイルをプロジェクトとして登録し `?project=<id>` で開く。`.kasc` のあるフォルダがそのままプロジェクトルート（`/projects/<id>/` の配信元）になり、`DATA/` 等の相対参照はそのフォルダ基準で解決されるため、`.kasc` + `DATA/` をまとめたフォルダをそのまま納品できる。ファイル名は `kasugai_canvas.kasc` 以外でも可（同一フォルダの複数 .kasc は別プロジェクトとして登録）
  - 登録は exe 隣の `kasugai_canvas.projects.json` に永続化され、プロジェクト一覧に残る。システム（インストール先）とプロジェクト（任意の場所）を分けて管理できる
  - 起動済みインスタンスがある場合は `POST /api/projects/register` で登録を引き継ぎ、そのプロジェクトをブラウザで開く
  - `DELETE /api/projects/{id}` で外部プロジェクトの登録解除（ファイルは削除しない）
  - `/api/files`・`/api/cloud/localize` 等のプロジェクト系 API も外部プロジェクトに対応（DATA/ の読み書き・ローカル化は登録フォルダに反映）
- **納品用ローカル化の拡張（`POST /api/cloud/localize`）**: クラウドルートの `DATA/cloud/` コピーに加え、`.kasc` 内の http(s) 参照（ベクターレイヤー URL・`style=`/`qml=`・`info:`/`legend:`・`sql:` クエリ内 URL）を `DATA/net/` へダウンロードして参照を書き換える。重複 URL は1ファイルに集約し、出所一覧を `DATA/net/_sources.json` に記録。タイル系は対象外。クラウドパネルのステータスに同期結果の内訳を表示するよう改善

## [5.1.0] - 2026-10-10

### Added

- **クラウド接続のインスペクタ行（`cloud:`）による起動時自動接続**: インスペクタに `cloud: リモート名 | ルートフォルダ | perm=write | drive=K` と書くと、`.kasc` の読み込み（起動時・プロジェクト切替・登録ボタン）のたびに `/api/cloud/serve` を自動実行する。`.kasc` に残せば起動時に接続済みの状態で始まり、レイヤーURLの `cloud:パス` もそのまま使える
  - ルートフォルダはパスに加えてフォルダURL（フォルダID起点接続）を指定可。`perm=write` で読み書き（省略時は読み取り専用）、`drive=K` で Windows ドライブ割当まで自動化
  - `cloud: stop`（または `disconnect`）で接続停止、行末の `| off` は「設定は残すが接続しない」
  - 既に同じ内容で接続済みなら再起動せず、指定が変わったときだけ再接続する
  - **rclone 未導入時の自動インストール**: 接続前に `installed:false` なら `POST /api/cloud/install` で公式配布物を既定配置（Windows は `C:\kasugai\rclone`）へ自動導入してから接続。`install=off` で無効化できる
  - クラウドタブに「起動時の自動接続」セクションと「現在の設定をインスペクタに追記して接続」ボタンを追加（既存の `cloud:` 行は置換・重複しない）
  - WEB版（静的配信・Cloud Run）では `/api/cloud/*` が存在しないため `cloud:` 行は無害にスキップされる。同一 `.kasc` をアプリ版とWEB版で環境非依存に使い回せる

## [5.0.0] - 2026-10-10

機能テーマ **V5「アプリ化（ローカル連携）」** の開始区切り。ローカル Rust サーバーと一体で動く「アプリ」だから実現できる機能群（クラウドストレージ連携・ドライブ割当・ローカルファイル保存・納品用ローカル化）を本テーマとして展開していく。ブラウザのみ・コンテナ実行では提供されない機能群であり、ブラウザ GIS との差別化要因となる。ANTIGRAVITY エージェント完成の採番予約は V6（v6.0）に繰り下げ。

### Added

- **納品用ローカル化**: `POST /api/cloud/localize` とクラウドパネルの「クラウドの内容をDATA/へ同期（納品用）」ボタンを追加。接続中のクラウドルートを `rclone copy` で `projects/<id>/DATA/` へ丸ごとコピーし、`.kasc` 内の `cloud:` 参照を `DATA/` に書き換える。納品先は rclone・OAuth 不要でファイル一式だけで動くローカル完結パッケージになる。`..` 等を含む `cloud:` 参照はプロジェクト外に出るため書き換え対象外

### Changed

- ドキュメントをバージョンテーマの流れに再構成: V1 GIS基本 / V2 プレゼンテーション / V3 AI連携 / V4 プラグイン（認証機構）・外部連携 / V5 アプリ化（ローカル連携） / V6（予約）ANTIGRAVITY。features.html の V5 節にクラウド・ローカル保存・納品用ローカル化を集約し、サイドバー子メニューも対応

## [4.21.0] - 2026-10-10

### Added

- **クラウドストレージ連携（rclone）**: レイヤーパネルの設定タブに「クラウド」パネルを追加し、Box / GoogleDrive / OneDrive / Dropbox / pCloud / MEGA / WebDAV / S3 を rclone 経由で接続できるようにした
  - rclone の自動検出（設定パス → PATH → `C:\kasugai\rclone`）と、未導入時に公式配布物を指定フォルダへダウンロード配置する機能
  - リモート一覧・追加（種別を選ぶとその名前で `rclone config create` を起動し、ブラウザで OAuth 認証）
  - 読み取り専用 / 読み書きの権限選択と接続開始・停止
  - Windows ドライブ割当（既定 K:）。`rclone serve webdav` + `net use` により、クラウドをエクスプローラーから操作できる仮想ドライブとして利用可能
  - アプリ内プロキシによる `cloud:` スキームで、レイヤーURLからクラウド上のファイルを直接参照。HTTP Range 転送に対応し DuckDB-WASM 等の範囲読み経路でも利用可。読み取り専用接続での書き込みは 403 で拒否
  - ルートフォルダはパスに加えてフォルダURLを受け付け、`root_folder_id` 起点で接続（Box の `/folder/<id>`・共有リンク `/s/`、Drive の `/folders/<id>`、OneDrive・pCloud の `?id=`）。権限や共有経路でリモート内の見える位置が異なっても、全員が同じフォルダをルートとして参照できる
  - 接続中のストレージへ `.kasc` プロジェクト設定を保存可能
  - ローカルサーバー（`local` ティア）のみ有効。`/api/capabilities` に `cloudRclone` を追加し、コンテナ実行時は `/api/cloud/*` を公開しない

### Changed

- `auth-selector.js`・`styles.css` をクエリ付き動的読み込みに変更し、ブラウザキャッシュによる旧フロントエンド資産の残留を防止
- `GET /api/cloud/status` などクラウド系API応答を `no-store` で取得するように変更

## [4.20.3] - 2026-10-05

### Changed

- **引数なし起動でもブラウザを開くのを既定に変更**: `--open-browser` を付けずに exe を起動（手動作成のショートカット・exe ダブルクリック等）するとサーバーだけが起動し、ウィンドウレスのため「何も起きない」ように見える問題への対策。サイレント起動用に `--no-browser` を追加し、自動更新後の再起動スクリプトと `run.py`（開発起動・リリース起動・ビルド時のバージョン検証）は `--no-browser` で起動する。`--open-browser` は後方互換のため引き続き受理（既定と同じ挙動）。コンテナ実行（`PORT` 設定時）ではブラウザを開かない

## [4.20.2] - 2026-10-05

### Fixed

- **ショートカットから起動しない問題を修正**: KASUGAI Canvas が既に起動済みでポートを占有している場合、ショートカットから起動した新プロセスがバインド失敗（AddrInUse）で無言終了し「起動しない」ように見えていた。ポート占有時は `/health` で占有者が KASUGAI Canvas 本体か確認し、本体であれば既存インスタンスのブラウザを開いて正常終了するようにした（別アプリが占有している場合は従来どおりエラー終了）

## [4.20.1] - 2026-10-01

### Fixed

- **自動更新の無限ループを修正**: `latest.json` が指すバージョンより配布 ZIP の exe が古い場合、自動更新が「適用→再起動→依然古い→再適用」を無限に繰り返す問題を修正。同一タブ内で同じ対象バージョンへの自動更新は一度きりとし（`sessionStorage` に試行済みバージョンを記録）、再起動後もバージョンが変わらなければ「自動更新を停止しました」と表示して手動更新に委ねる。手動の「最新版をインストール」ボタンは従来通り動作
- **`/api/update/install` にバージョン下限チェックを追加**: `latest.json` のバージョンが現行以下を指す場合は 409 で拒否し、古い配布物へのダウングレード・無用な再インストールを防止
- 4.20.0 リリース時に `download/kasugai_canvas.zip` が再ビルドされず中身が 4.19.0 のままだった問題を修正（今回 `run.py -B` で ZIP 内 exe の /health バージョン検証まで実施）

## [4.20.0] - 2026-09-28

### Added

- **外部エージェント呼び出し**: Google → エージェント タブにエンドポイントURL・Bearerトークン（任意）・有効化トグルを追加。有効時はチャット入力を Gemini より優先してエンドポイントへ POST（`{message, project, camera, layers, history}`）。応答JSONの `actions:[{name,args}]` はAIチャットと同名のツール（flyTo・setLayerVisible 等）として順次実行。外部で構築したエージェント（Antigravity等）を静的配信のまま接続できる。Gemini キー未設定でもエージェント設定のみでチャットパネルが有効化
- **ローカルファイル保存 API `/api/files`**（ローカルサーバー版のみ・`fileWrite` 能力）: `GET /api/files?project=` で `projects/<id>/DATA/` 内の再帰一覧、`PUT /api/files/{project}/{*path}` で書き込み（サブフォルダ可・64MB上限）、`DELETE` で削除。パスは `..`・`\`・`:` を拒否して DATA/ 内に限定
- インスペクタータブに「DATA/ に保存して追加」ボタンを追加。選択ファイルを DATA/ へ保存（ローカルサーバー版は `/api/files`、それ以外は File System Access の選択フォルダ）し、`.geojson`/`.json`/`.gpkg`/`.fgb`/`.parquet` は対応する `.kasc` 行を自動追記して即時適用
- 描画ルートの読み込み・保存でローカルサーバー版は DATA/ を `/api/files` 経由で列挙・保存（File System Access 不要・ブラウザ非依存）
- AI ツール `listDataFiles` / `saveDataFile` / `deleteDataFile` を追加（`fileWrite` 能力時のみ公開・上書き/削除は確認ダイアログ）
- **Google Maps Platform 拡充**: 検索タブのプロバイダに「Google」を追加（Maps API キー保存時のみ有効）。Geocoding API（住所向け）と Places API (New) テキスト検索（施設・キーワード向け）を並列で呼ぶハイブリッド検索で、片方が失敗しても他方の結果は返し、座標約11m単位で重複を除外する。AIツール・`searchLocation` の `provider` 引数では `places`（Placesのみ）も個別指定可能。AI ツールに `searchPlaces`・`openStreetView`（Street View メタデータ確認後に別タブでパノラマを開く。`source=outdoor` の公式屋外パノラマを優先し、確認した `pano_id` をURLに含めて最寄りの暗い/不良パノラマへの誤着地を防止）を追加（Maps API キー設定時のみ公開）。`searchLocation` ツール/API に `provider` 引数を追加し、検索タブの選択プロバイダを既定にした
- **Street View の UI 導線**: 検索結果各行に「SV」ボタンを追加（その地点の Street View を別タブで開く）。検索タブに「地図をクリック → Street View」ボタンを追加し、ワンショットの地点拾いモードでクリック位置の Street View を開ける。「Street View の候補ラインを表示」チェックで、撮影済み箇所の青いラインを地図上にオーバーレイ表示（Google マップ内部の `photometa/ac/v1` カバレッジデータを z17 タイル単位で取得し、パノラマ間リンクをポリラインとして描画。キー不要・非公式）
- **Maps Web サービス用キー（任意）**: Google → Map パネルに第2のキー入力欄を追加（`googleMapsWsApiKey`）。Geocoding/Places/Street View は Web サービス API で HTTP リファラー制限付きキーを拒否するため、リファラー制限付きのメインキー（Map Tiles/3D Tiles 用）とは別キーを設定できる。未設定時はメインキーにフォールバック。キー関連の案内文言を「リファラー制限推奨」から「API 制限＋Web サービス用別キー」方針に修正
- Yahoo 検索プロバイダの実処理を追加（`yahooappid:` が設定された `.kasc` で有効化。従来は選択肢のみで実際の呼び出しは未接続だった）

### Changed

- 検索タブのプロバイダ選択を実際の検索呼び出しに反映（従来は常に地理院検索だった）

## [4.19.0] - 2026-09-27

### Fixed

- GPKG レイヤーの属性値一覧で行をクリックしても地物へ Fly しない問題を修正。GPkgBinary ヘッダにエンベロープを持たない地物（作成ツールによって省略される）は行位置が `null` になりクリック不可になっていたため、エンベロープが無い行は WKB をデコードして座標範囲の中心を位置とするフォールバックを追加（`geoJsonGeometryEnvelope()`）
- GPKG Worker のコマンド処理を直列化。`reset`（プロジェクト/インスペクター変更）が `openDb` ペンディング中の DB を close し、同じ Promise を待つ `load`/`attrs` が `Database closed` で失敗し得る競合を解消

## [4.18.0] - 2026-09-27

### Fixed

- 3D Tiles 地物をクリックしても属性が空（レイヤー名ヘッダのみ）だった問題を修正。構造化メタデータ（EXT_structural_metadata）系の `Cesium3DTileFeature` には `getPropertyNames()` が存在しないため、`getPropertyIds()` を優先してプロパティを列挙するようにした

### Changed

- 地物クリック時の属性表示を `scene.pick` から `scene.drillPick`（上限16件）による複数件対応に変更。重なった地物（ポリゴン等）は先頭に件数を表示し、「番号. グループ / レイヤー名」のヘッダ一覧を手前から順に出す。ヘッダー行をクリックするとその地物の属性テーブルが開閉し（複数件時は既定で全件折りたたみ、1件のみなら展開表示）、展開した地物のレイヤーが「選択中のレイヤ属性一覧」の対象になる。同一地物の重複ピック（entity の複数描画・GeoJsonPrimitive のマルチジオメトリ分割・3D Tiles feature の別インスタンス化）は除外

## [4.17.0] - 2026-09-25

### Added

- **ベクター描画件数の上限**（設定タブ「ベクター描画件数の上限」・既定 20000・0/空欄/不正値=無制限）を追加。entity 描画ベクターの合計件数バジェットでブラウザフリーズを防止し、超過レイヤーはレイヤー一覧に `描画数/全件数` バッジを表示。切り捨ては描画のみで、フルソースを `item.geojsonSource` に保持するためベクター検索・属性一覧・`getLayerGeoJson` は常に全件対象
- **非クエリ系の表示範囲連動スライス**: 件数上限を超える `geojson:`/`geoparquet:`/`flatgeobuf:` 等のレイヤーは表示範囲内の地物を優先描画し、`camera.moveEnd`/`camera.changed` でメモリ上の全件データから再スライス（再ダウンロード無し）。検索・属性一覧から未描画地物へ飛んでも、その場所で描画が復活する
- `listLayers` API に `bboxAuto`/`entityLimited`/`viewportSliced` フィールドを追加
- QGIS レイヤースタイル（.qml・QGIS 4 以降対象）を全ベクター系行タイプで適用できる `style=QMLファイルURL` オプションを追加（`web/qml-style.js` 新設）。singleSymbol / categorizedSymbol / graduatedSymbol / RuleBased の各レンダラ、SimpleMarker（canvas 生成・SVG/フォントマーカー近似）・SimpleLine（破線対応）・SimpleFill（単色・ハッチ/ドット/画像パターン）、`<labeling>` のラベル（フォント・ハロー）、データ定義プロパティ・縮尺依存ルールをカバー。entity（GeoJsonDataSource）と primitive（GeoJsonPrimitive・BufferMaterial を featureId 単位で適用）の両描画経路に対応。未対応要素はフォールバックしコンソールに警告。取得は直接 fetch（CORS 前提）で、失敗時はローカルサーバーの `/api/fetch` へフォールバック。`.kasc` プロジェクトからの相対パスも解決
- `gpkg:` / `geopackage:` 行タイプを追加。GeoPackage を sql.js（SQLite WASM・CDN 遅延ロード）で直接開き、地物テーブルを GeoJSON 化して描画。読み込みは `web/gpkg-worker.js`（module Worker）内で実行するため、ダウンロード・SQLite 展開・WKB デコード中も地図操作をブロックしない。開いた DB は Worker が URL キーで保持し、再クエリは再ダウンロード不要。`table=地物テーブル名` で複数テーブルから選択可。絞り込みオプション `where=`（SQLite 式）/`limit=`/`columns=`（属性列プルーニング）/`bbox=auto`（各行の GPkgBinary エンベロープで表示範囲判定し範囲外の WKB デコードをスキップ。カメラ停止で再クエリ）を追加し、指定時はクエリ系レイヤーとして動作（⏷フィルター編集・属性一覧の全件クエリ・ベクター検索索引の対象外）。QGIS が「データベースに保存」する `layer_styles` テーブルの QML を `useAsDefault` 優先で読み取り自動適用（`style=` 明示指定が優先）。`duckdb:` で `.gpkg` 拡張子・`format=gpkg` を指定した場合も同経路へ振り分け（DuckDB spatial の `ST_Read` は非 COI 環境でスレッド生成に失敗するため不使用）
- AI ツール `addLayer` の `type` に `gpkg`/`geopackage` を追加

### Changed

- `duckdb:`/`gpkg:`/`geopackage:` の `bbox=auto`（表示範囲連動フィルター）を既定 ON に変更。明示的に全件描画したい場合は `bbox=off`/`none`/`false`/`static`/`manual` を指定
- 既定プロジェクト（`web/projects/default/kasugai_canvas.kasc`）に GeoPackage サンプル3件（`DATA/行政区域.gpkg`・Ian 洪水 GPKG の2テーブル）を `| off` で追加

## [4.16.0] - 2026-09-24

### Changed

- 静止時の再描画を抑制する `scene.requestRenderMode` を有効化。`clock.shouldAnimate=false` でシミュレーション時計も停止（時計が動いたままだと時刻変化で毎フレーム描画され効果が出ないため）。入力イベント捕捉による `requestRender` 要求と、`refreshLayers`/`reloadVectorLayer` 等の非同期ロード完了時の明示的な描画要求を追加。タイルロード完了後の静止時はほぼ描画が止まり（実測 5 秒で 1 フレーム）、カメラ操作・LOD 精緻化・flyTo 中は従来通り描画される
- 技術ドキュメント（01-データ/02-ライブラリ/05-QGIS連携）の deck.gl 前提の記述を現行の CesiumJS + Three.js 構成に更新し、全ドキュメントのバージョンバッジを統一

### Removed

- 未使用の `web/bootstrap.js`（deck.gl ローダー。描画エンジンの CesiumJS 移行後に残っていたデッドコード）を削除

## [4.15.0] - 2026-09-24

### Added

- ベクトル検索の対象範囲を選択可能に。レイヤー選択肢に「表示レイヤ」を追加し、表示中のレイヤーだけを対象にレイヤー単位で検索できる（結果行にレイヤー名を表示。属性・値ドロップダウンも表示中レイヤーの集約に絞られる）。翻訳キー `vector.visibleLayers` を8言語に追加

### Changed

- 「全選択」の文字検索を、非表示・未読み込みのレイヤーも含めた全レイヤー対象に変更。検索の実行時に未読込の非クエリ系レイヤーをまとめて読み込んで索引・検索する（選択しただけでは読まない・読み込んでも表示状態は変えない。従来は読み込み済みレイヤーのみが対象だった）

### Fixed

- AGENTS.md の動作確認手順に、サーバーが exe 隣接の `web/`/`projects/` を `--dir` 指定より優先配信する仕様（`resolve_dir`）と、検証前に配信内容・ポート占有を確認する注意を追記（`server/target/debug/` に残った古いコピーが配信され編集前のコードでテストしてしまう事故の再発防止）

## [4.14.0] - 2026-09-24

### Added

- 描画方式 `render=primitive|entity` を全ベクター系行タイプ（`geojson:`/`layer:`/`geoparquet:`/`flatgeobuf:`/`duckdb:`/`sql:`）で共通化。レイヤー行の明示指定は設定タブの「ベクター高速ドレープ」グローバル設定より優先され、`render=entity` で個別に entity 描画へ戻せる。高速ドレープの対象も GeoJSON 限定から全件読み込み系ベクター全形式（GeoParquet/FlatGeobuf/インラインデータ含む）に拡張し、設定ラベル・ヒント（8言語）を「ベクター高速ドレープ」に改称
- `render=primitive`（および高速ドレープ）で描画したレイヤーでも `getLayerGeoJson()` が GeoJSON を返すように、描画に使ったソースを `item.geojsonSource` に保持（参照のみ・追加取得なし）
- primitive 描画・高速ドレープのレイヤーをベクター検索の索引対象に追加（保持した GeoJSON から索引を構築。位置はジオメトリ頂点の平均）。高速ドレープの `fromUrl` 経路は廃止し、`loadVectorSourceCached` + `fromGeoJson` に統一（キャッシュ共有のため二重取得なし）
- ベクター検索パネルのレイヤー選択肢に未読み込みレイヤーを「(未読込)」付きで表示し、選択された時点でオンデマンド読み込み→索引→検索可能に（属性・値一覧と同じ「候補には出すが選択されるまで読まない」方式。読み込んでも表示状態は変えない。「全選択」は読み込み済みレイヤーのみ対象。翻訳キー `vector.unloadedSuffix` を8言語に追加）
- AI ツール：全ベクター形式対応の `addLayer(title, target, {type, options})` を新設（`geojson`/`layer`/`geoparquet`/`flatgeobuf`/`duckdb`/`sql`）。`addGeoJsonLayer` は互換エイリアスとして維持。8言語のシステムプロンプトに行タイプ一覧を追記
- `sql:` 行に出典指定 `| attr=出典`（`attribution=` 別名可）を追加。⏷フィルター編集での行書き戻しでも保持
- `duckdb:` に `proxy=on` を追加（opt-in）。ローカルサーバーの `/api/fetch` 経由で取得し、CORS 非対応の外部データを読める。`/api/fetch` は Range/HEAD リクエストを上流へ転送するようになり（`Content-Range` 等の応答ヘッダー伝播・capabilities に `fetchRange` 追加）、Parquet の部分読み（メタデータ・row group スキップ）がプロキシ経由でも有効
- URL 系ベクター行（`geojson:`/`geoparquet:`/`flatgeobuf:`/`duckdb:` 等）のオプション欄でも `attr=出典` を指定可能に
- AGENTS.md に「動作確認（必須）」節を追加（修正後は構文チェックだけでなくブラウザ実機・実リクエストでの検証を必須化）

### Fixed

- `geojson:`/`xyz:`/`duckdb:` の出典スロット（3番目の `|` フィールド）に `render=primitive` 等の `key=value` オプションを書くと出典として誤採用される問題を修正（`parseAttributionField` で除外）。`duckdb:` は出典スロット位置に書かれたオプションも解釈するよう緩和
- AI ツール `addLayer` が生成する行で、オプション指定時に出典スロットを空埋めせず `where=` 等が出典に誤配置される問題を修正

## [4.13.0] - 2026-09-22

### Changed

- `duckdb:`/`sql:` レイヤーの既定描画を GeoJsonPrimitive バッチから entity（`GeoJsonDataSource`）に変更。既定で地形・3D Tiles へのドレープ（クランプ）が効くようになり、起伏のある地形でジオメトリが地表に埋まる問題を解消。大量地物向けの軽量バッチ描画は `render=primitive`（`sql:` は末尾 `| render=primitive`）で opt-in 可能

### Added

- ドキュメント：`duckdb:`/`sql:` で FlatGeobuf（`.fgb`）が読めることを明記（spatial 拡張の `ST_Read`/`format=read`、拡張子からの自動判別も可）。home.html のクエリ系カードに FlatGeobuf を追加し、entity/primitive 描画方式の違いを一覧化

## [4.12.0] - 2026-09-22

### Added

- FlatGeobuf レイヤー：インスペクターの `.kasc` 設定で `flatgeobuf: タイトル | URL | on/off` 行を新規追加。CDN 配信の flatgeobuf 公式 JS リーダー（`geojson` サブモジュールのみ遅延ロード）でデコードし、レスポンスボディを ReadableStream のまま逐次 GeoJSON Feature 化して既存のベクター描画経路に流す。レイヤ一覧・表示切替・フォーカス・ベクトル検索・属性パネルがそのまま利用可能。空間インデックスによる範囲読みは持たない全件読み込み系だが、全件バッファリングせずストリームデコードする
- サンプル：`web/projects/default` と `installer/projects/default` の `kasugai_canvas.kasc` に FlatGeobuf 公式テストデータ（countries.fgb・国ポリゴン）を `off` で追加（geoparquet サンプルと同じ国データのため初期は非表示）
- ドキュメント：home.html のインスペクター設定仕様・対応形式一覧に `flatgeobuf:` を追記し、AGENTS.md のデータ形式方針を実装済みに更新

### Changed

- 全件読み込み系ベクターレイヤー（`geojson:`/`geoparquet:`/`flatgeobuf:`）を「必要となった初回に読み込み・2回目以降はメモリ再利用」に変更。非表示レイヤーは起動時・レイヤー更新時にロードせず（従来はドレープ有効時、`off` のレイヤーもファイル全件をダウンロード＋デコードしていた）、表示ONまたは属性値一覧での選択の時点で初めてダウンロード＋デコードする。結果は `vectorSourceCache`（id|url キー）に保持し、以降の表示切替・ドレープ変更等の `refreshLayers` や属性値一覧では再取得しない（表示経路と属性一覧経路でキャッシュ共有）。キャッシュはインスペクター/プロジェクト変更（`applyInspector`）で破棄。クエリ系（`duckdb:`/`sql:`）は条件ごとに結果が変わるため従来どおり毎回クエリ

### Fixed

- GeoParquet/FlatGeobuf の国ポリゴンなど広域ポリゴンで Cesium のレンダリングが `RangeError: Too many properties to enumerate`（`computeRhumbLineSubdivision`）で停止し、レイヤーが一切描画されなくなる問題を修正。CesiumJS の `GeoJsonDataSource` が polygon/polyline に既定で設定する `arcType=RHUMB` は、極域（南極）・日付変更線跨ぎ・重複点を含むジオメトリで rhumb 細分化が暴走する既知バグ（Cesium #7550/#7864/#8599）があるため、`buildStyledGeoJsonDataSource` で entity の `arcType` を `GEODESIC` に戻すよう変更

## [4.10.0] - 2026-09-22

### Added

- DuckDB-WASM の CDN 資産（本体 wasm・worker・拡張 wasm、計 ~60MB）を Service Worker + CacheStorage で永続キャッシュ（`web/sw-duckdb.js`、登録は `index.html` インラインスクリプト）。初回だけ CDN から取得し、以後の起動ではキャッシュから返すためダウンロード待ちが解消する。キャッシュキーは URL（`@1.32.0`/`v1.4.3` のバージョン入り）で、activate 時に現バージョンと一致しない古いエントリのみ削除する。ページ・Worker 内部のフェッチ（`importScripts`・拡張 INSTALL の内部取得含む）を透過的に扱い、DuckDB 以外の URL は一切横取りしない。キャッシュ済みの場合はクエリ系レイヤーが非表示でも起動時に WASM 初期化を先行する（`duckDbAssetsCached()` で判定し、未キャッシュ時は従来どおり表示対象のみ先行）

### Fixed

- 属性・値一覧/ベクター検索の選択肢が起動後長時間空になる問題を修正：`duckdb:`/`sql:` レイヤーが `.kasc` にあると、ベクター逐次ロードが DuckDB-WASM の CDN ダウンロード＋初期化（数十秒）でブロックされ、完了まで検索索引が構築されず選択肢が出なかった。以下を改善: 属性値一覧のレイヤー選択肢は検索索引ではなく**レイヤー一覧から即時構築**（ロード完了を待たず全ベクターレイヤーが選択可能）、**非表示のクエリ系レイヤーはロード自体を行わない**（`off` の `duckdb:`/`sql:` が起動時に WASM 初期化・ファイル取得・SQL 実行を走らせない。WASM 初期化の先行開始も表示対象のクエリ系があるときだけ。選択・表示ONの時点で必要になるまで使わないデータは読まない）、ベクターレイヤーはロードされるたびに検索索引・選択肢を逐次更新（重いデコーダー待機中でも先行レイヤーが即選択可能）、開いているウィジェットは索引更新・選択肢・行に追従。DuckDB 初期化失敗時は Promise を保持せず次回呼び出しでリトライ可能に変更
- 属性値一覧は選択時のオンデマンド読み込みに対応：未ロード（非表示・ロード待ち）の `geojson:`/`geoparquet:` 等を選択した場合、使うタイミングで実ファイルから直接行を構築する（`vectorAttrLoadCache` で重複読み込みを抑止し refreshLayers で破棄）。クエリ系・オンデマンド読み込み中は「読み込み中」、失敗時は「読み込み失敗」を表示（`vattr.loadFailed` 追加）。選択の世代番号で遅延解決した古いクエリが新しい選択を上書きしないようガード
- 属性値一覧の entity 経路で属性列が検索パネル側の選択レイヤー(`#vector-layer`)基準になっていたのを、ウィジェット側の選択レイヤー基準に修正（別レイヤーを選んだ際の列ズレを解消）

## [4.9.0] - 2026-09-22

### Changed

- 属性値一覧の entity 経路は `GeoJsonDataSource` が MultiPolygon をパート毎に分割するため、同一 properties の entity を1行にまとめて地物単位で表示（例: 5行の国データが45行に見えていた問題を解消）
- ドキュメント：home.html の対応データ形式を「ネイティブ・タイル系」「ベクター:全件読み込み系」「ベクター:クエリ系(DuckDB SQL)」の3グループに再編。`duckdb:`/`sql:` の `format=` 対応形式一覧（parquet/csv・tsv/json・geojson/read）と「全件読み込み系 / クエリ系」の使い分け表を追加。AGENTS.md にも同分類を明記

## [4.8.0] - 2026-09-21

### Added

- DuckDB-WASM レイヤー：インスペクターの `.kasc` 設定で `duckdb: タイトル | URL | on/off | where= | limit= | geom= | lon=・lat= | format=` および `sql: タイトル | SELECT文` 行を新規追加。CDN 配信の DuckDB-WASM（遅延ロード・Worker 実行）で Parquet/CSV/JSON 等を SQL で絞り込んでから GeoJSON へ正規化し、既存のベクター描画経路に流す。ジオメトリ列は GEOMETRY 型→慣用名→BLOB 列の順に自動検出（`geom=` で明示可）、WKB/WKT/GeoJSON テキストを受理し、緯度経度列のみのデータは `lon=`/`lat=` でポイント化。spatial 拡張ロード時は空間述語・`ST_Read`（`format=read` で Shapefile/GeoPackage 等）も利用可能で、拡張ロード失敗時も WKB/GeoJSON テキストのパススルーで縮退動作する
- 対話的フィルター・表示範囲連動：レイヤー一覧の ⏷ ボタンで `duckdb:` は WHERE 条件式、`sql:` はクエリ全文を変更して即時再クエリ（変更は inspector の `.kasc` 行にも反映）。`duckdb:` の `bbox=auto`・`sql:` の `:bbox` プレースホルダ指定時はカメラ停止ごとに表示範囲を `ST_MakeEnvelope`/`ST_Intersects` で絞り込み再クエリし、巨大データを「見ている範囲だけ読む」運用が可能（spatial 拡張が必要）
- バッファ描画を既定化：`duckdb:`/`sql:` は既定で entity を介さず `GeoJsonPrimitive`（バッファプリミティブ）でバッチ描画し、大量地物で軽量に動作。`render=entity`（`sql:` は末尾 `| render=entity`）で従来の entity 描画に戻せる。クリック属性表示は両方式で利用可能
- 「検索は常に全件検索」方針の徹底：`duckdb:`/`sql:` は読み込み済み行のみを対象とするベクター検索パネルに登録せず、検索・絞り込みはファイル全件を対象に評価する SQL フィルター（⏷）に一本化。`bbox=auto`+`where=` 併用時は表示が「検索 ∩ 表示範囲」になる一方、`where=` のみの `COUNT(*)` を併走して「検索ヒット全 N 件 / 表示範囲内 M 件」をコンソールに出力。クリック属性は `scene.pick` の `picked.properties` から表示（バッファ描画は地形ドレープ非対応のため、ドレープが必要な場合は `render=entity` を指定）。属性値一覧ウィジェットのレイヤー選択にも `duckdb:`/`sql:` を追加し、一覧は DuckDB に直接クエリして LIMIT 無しの全件対象（bbox・`limit=` 非適用・位置は `ST_Centroid` または lon/lat 列）で取得。ウィジェット内の検索文字は全属性列への `ILIKE` 述語として SQL に変換され、常にファイル全件が検索対象になる（表への描画は先頭1000行まで）
- Parquet 最適化：クエリ結果のジオメトリを WKB バイナリで受け取りテキスト変換・`JSON.parse` を削減（転送量・ロード時間・ピークメモリを改善）。`columns=` で読み込む属性列を絞る列プルーニングに対応。`bbox=auto` 時は GeoParquet 1.1 `covering` bbox 列（慣用名 xmin/xmax/ymin/ymax または `covering=` 指定）への範囲述語を優先し、row group 統計スキップで表示範囲外を読み込まない
- ベクターデコーダーのレジストリ化：`vectorDecoders` Map（type→`{load, query}`）に集約し、`refreshLayers` ディスパッチ・`orderedOtherLayers` フィルタ・`updateInspectorFromLayerOrder` の種類一覧をレジストリ参照に統一。今後の形式追加は「パース + デコーダー1本 + Map 登録」で完結する
- サンプル：`web/projects/default` と `installer/projects/default` の `kasugai_canvas.kasc` に `duckdb:` サンプル（NaturalEarth・`bbox=auto` 表示範囲連動・`render=entity` 描画・`off` で任意ロード）を追加
- ドキュメント：home.html の対応形式一覧に DuckDB SQL カードを追加し、CSV/TSV・Shapefile/GeoPackage を `duckdb:`/`sql:` 経路の対応済みに更新。インスペクター設定仕様に `duckdb:`/`sql:` の書式・注意事項を追記

## [4.7.0] - 2026-09-21

### Added

- GeoParquetレイヤー：インスペクターの `.kasc` 設定で `geoparquet: タイトル | URL | on/off` 行を新規追加。CDN配信の hyparquet（遅延ロード）で Parquet をデコードし、WKB（ISO/EWKB・Z/M対応）および Parquet ネイティブ `GEOMETRY` 論理型のジオメトリを GeoJSON へ変換して既存のベクター描画経路に流す。レイヤ一覧・表示切替・フォーカス・ベクトル検索・属性パネルがそのまま利用可能。Range Request 対応の `asyncBufferFromUrl` を優先し、非対応環境は全件取得へフォールバック
- サンプル：`web/projects/default` と `installer/projects/default` の `kasugai_canvas.kasc` に GeoParquet 公式サンプル（NaturalEarth国ポリゴン）を `on` で追加
- ドキュメント：home.html のインスペクター設定仕様に `geoparquet:` を追記

## [4.6.0] - 2026-09-20

### Added

- AIプラグイン生成（自己拡張）：チャットからの指示で Gemini がプラグインコード（ESモジュール）を生成し、IndexedDB のストレージプラグインとして保存・即時有効化する `savePlugin` ツールを追加。適用前にコード全文を表示する確認ダイアログを挟み、読み込みエラーは `lastError` として保存・AIへ返却するため getPluginCode→修正→再保存の自律ループが可能
- ストレージプラグイン管理：Google → エージェント タブに管理画面を追加（一覧・有効/無効・コード確認・`.kasp` 出力/取込・削除）。`.kasp` は manifest+code を1ファイルにまとめたJSON形式で、公開せず特定ユーザーへの配布にも使える
- プラグインライフサイクル：plugin-loader.js が起動時に有効なストレージプラグインを Blob URL 経由で読み込み、更新・無効化時はプラグイン宣言レイヤーを除去して再 init する再読み込みを実装
- データ取得・加工・表示ツール：`fetchData`（外部URL取得・CORS前提・約400KB打切り）、`getLayerGeoJson`（読込済みレイヤーの entity→GeoJSON 逆変換）、`addDataLayer`/`removeDataLayer`（インラインGeoJSONの一時レイヤー。simplestyle 属性で色分け・ポップアップ制御可。.kasc エクスポート対象外で applyInspector 後も存続）
- `listPlugins` / `getPluginCode` / `removePlugin` / `setPluginEnabled` ツールを追加し、チャットの systemInstruction に自己拡張とデータ加工の手順を追記（全8言語）
- IndexedDB "kasugai-canvas" を v3 にバージョンアップし `plugins` ストアを追加
- セキュリティ：サンドボックス（runCode）からのプラグイン書き込み系 API をブロック対象に追加
- 能力ティア構造：AI機能を static（静的配信のみ）/ workers（Cloudflare公開）/ local（ローカルRust）の3ティアに分け、影響範囲がセッション内に閉じる機能のみ公開環境に提供する方針を `AGENTS.md` に明文化。フロントは `GET /api/capabilities` でバックエンド能力を検出しツール・UI を出し分ける
- ローカルサーバー API：`/api/capabilities`（tier/features 通知）、`/api/fetch`（CORS回避のGETプロキシ・30秒タイムアウト・20MB上限）、`POST /api/plugins`・`DELETE /api/plugins/{id}`（PLUGIN/ 書込み・plugins.json 更新。ID検証でパストラバーサル防止）
- `publishPlugin` ツールとエージェントパネルの「公開」ボタン：IndexedDB のストレージプラグインを配布用 `PLUGIN/` へ昇格（ローカル版のみ表示・確認ダイアログ必須）
- `fetchData` はローカル版で `/api/fetch` プロキシを優先利用し CORS 制約を回避
- Rust サーバー：環境変数 `PORT` 指定時は `0.0.0.0` にバインド（Cloud Run 等のコンテナ環境対応）、未設定時は従来通り `127.0.0.1`+`KASUGAI_CANVAS_PORT`（既定8510）

## [4.5.0] - 2026-09-20

### Changed

- ナビゲーションパネルの 2D/3D 切替を、カメラ真下ではなく画面中央に表示中の地点を基点にflyするよう変更。fly先計算はレイヤパネル側で使用している `flyToFeature` に一本化し、カメラから対象地点までの距離を高さに使うことで切替前後の見え方のスケールを維持する。画面中央が地球を捉えない場合はカメラ真下の地点を基点にフォールバック

## [4.4.0] - 2026-09-19

### Added

- `run-workers.py`：Cloudflare Workers（方式4・全ファイル認証ゲート）へのデプロイ自動化スクリプト。wrangler ログイン確認・KV/R2 バインドの wrangler.toml 自動記入・シークレット登録確認・`control=4` 設定・デプロイ・認証ゲートの簡易検証まで一括実行
- `run-pages.py`：Cloudflare Pages（方式3）へのデプロイ自動化スクリプト。プロジェクト解決（`--project-name` 指定／既存プロジェクト検出／新規作成）・`control=3` 設定・`wrangler pages deploy`・動作確認を一括実行
- Fly パネルに「ルート座標の基準」セレクトを追加。「カメラ位置」（従来どおりカメラがルート上を飛行）と「画面中心」（ルート点が画面中心に来るよう進行方向の後方・上空から追従）を切替可能。画面中心時の後方距離は `height / tan(|pitch|)` で自動計算（pitch は -85〜-1° にクランプ）
- `fly_geojson:` に `view=`（エイリアス `v=`）オプションを追加。`camera`（既定）/`center` でルートごとの基準を指定可能（`center` `chase` `follow` `3rd` `third` も `center` 扱い）

### Changed

- `workers/wrangler.toml` に KV 名前空間のバインドを実設定（`KASUGAI_KV`）
- `04-auth-4-cloudflare-workers.html` を大幅拡充：Pages との設定の違いの対照表・Pages からの移行手順・`wrangler secret put` の対話入力の説明・`wrangler deploy` に引数が不要な理由（wrangler.toml 宣言式設定）・段階的なデプロイ手順と再デプロイの目安を追加

### Fixed

- Workers 認証ゲートの公開許可リストに `i18n.js`・`i18n/` を追加。未ログイン時に i18n リソースが 401 となりログイン画面自体が描画されない問題を修正

## [4.3.0] - 2026-09-19

### Added

- レイヤー一覧の各行に📍フォーカスボタンを追加。クリックするとレイヤー全体が画面に収まるようカメラが移動する（Re:Earth GeoSuite の move-btn 相当）。非表示レイヤーは自動で表示してからフォーカスする。XYZタイルなど範囲情報を持たないレイヤーは全世界表示にフォールバック
- AIチャットのツール / `kasugaiApi` に `focusLayer` を追加。レイヤー名またはIDを指定してレイヤー全体にフォーカスできる

### Changed

- レイヤー一覧の行からデータ形式（type）表示を削除し、行末を📍ボタンのみに整理

## [4.2.0] - 2026-09-19

### Added

- プラグイン宣言レイヤー：`plugins.json` の `layer` 設定を宣言すると、本体がプラグイン専用レイヤーを自動登録し、レイヤ一覧・表示切替・属性検索（ベクター検索）・属性パネルの対象になる
  - `format: "entities"`：本体生成の `Cesium.CustomDataSource` を `api.getPluginDataSource(manifest.id)` で取得し `ds.entities.add(...)` で動的 entity を管理対象化
  - `format: "geojson"`：`api.setPluginLayerData(manifest.id, geojson)` で GeoJSON オブジェクトを `geojson:` レイヤーと同じ描画経路（クランプ・ドレープ含む）で表示・更新
  - `scope`：`"app"`（既定・プロジェクト切替をまたいで存続）/ `"project"`（切替時に削除）
  - `api.registerPluginLayer(config, pluginId)` / `api.removePluginLayer(idOrPluginId)` で任意のタイミングでの追加・削除も可能
  - `plugin-layer-registered` / `plugin-layer-removed` イベントを追加
- `sample-hello` プラグインを宣言レイヤー方式の実装例として更新

## [4.1.0] - 2026-09-19

### Added

- UI 多言語対応（i18n）：英語・日本語・中国語・韓国語・スペイン語・フランス語・ドイツ語・ポルトガル語の 8 言語。`web/i18n.js` + `web/i18n/*.json` 辞書方式で、設定 → その他の言語セレクタからリロード不要で切替。選択は `localStorage` に保存し、初回はブラウザ言語から自動判定（未対応時は英語）
- AIチャットのシステムプロンプトも辞書化し、Gemini の回答言語が UI 言語に追随
- 認証方式 4（cloudflare-workers）：静的ファイル含む全リクエストを Worker で認証ゲート（`workers/`・`run_worker_first`・HttpOnly Cookie セッション）
- R2 秘匿データ配信：`.kasc` で `r2://<キー>` と記述したデータを `/api/data/*` 認証ゲート経由で配信（`KASUGAI_DATA` バケットバインド）
- FLY パネルのルート選択横に「取込」（.geojson をファイル選択で IndexedDB へインポート・常時表示）と「出力」「削除」（描画ルート選択時のみ表示）ボタンを追加
- `fly_geojson:` の URL に `route:<ルート名>` スキームを追加し、IndexedDB の描画ルートをインスペクタから参照可能に

### Fixed

- FLY パネルの「保存」（点高書き戻し）が旧 `/api/file` 専用で動作していなかった問題を修正。保存先を IndexedDB・保存先フォルダ・`/api/data/*`（R2）に対応させた
- 飛行プリセット（徒歩/車載/ドローン/広域）適用時・Q/E・+/- キー・「補正」「速度」入力欄での高さ・速度変更が `flyPath` へ反映されず、ルート再開始で元の `h=`/`speed=` に戻る不整合を修正（ピッチと同様にルート設定へ書き戻すよう統一）

### Changed

- モード3・4（cloudflare 系）で `.kasc` は KV からのみ読み込み。KV に無いプロジェクトは静的ファイルも内蔵デフォルトも使わず空で起動
- 描画ルートの保存先を保存先フォルダ（File System Access API）から IndexedDB に変更。保存時のフォルダ選択ダイアログは不要になり、静的ホスティングでも保存可能。保存先フォルダ内の `.geojson` は読み取り専用で引き続き読み込み
- `ensureDrawnRouteFlyPath` は許可済みフォルダのみ静かに読み込み、未設定時にピッカーを出さないよう変更
- Pages デプロイ・KV バインド手順ドキュメントを実際のダッシュボード導線に修正（`04-auth-3-cloudflare-pages.html`）

## [4.0.2] - 2026-09-13

### Fixed

- `web/PLUGIN/auth-local/auth.js` が ID/PASS 認証を行わずに通過していた不具合を修正
- `web/auth-selector.js` の `control` 2/3 のマッピングを `auth-methods.json` の説明と一致させ修正

### Changed

- `web/PLUGIN/auth-local/auth.js` を `auth-login-form.js` を使った ID/PASS 平文照合に変更
- ローカル認証（local）のドキュメントを修正（`home.html`、`04-auth-1-local.html`）

## [4.0.1] - 2026-09-12

### Added

- home.html V4 セクションに認証方式 0〜3 のカードと、各方式の詳細ページを追加
- 認証方式の詳細ページを HTML 形式で作成（`04-auth-0-none.html` 〜 `04-auth-3-cloudflare.html`）

### Changed

- README.md の「拡張機能（Plugin）と認証」セクションを home.html へ集約し、概要とリンクに簡素化
- `web/auth-methods.json` のデフォルト `control` を `2` から `0` に変更

## [4.0.0] - 2026-09-11

### Added

- 基本システムを拡張可能な Plugin 機構を追加
- 起動前認証プラグイン（auth-selector）と起動後通常プラグイン（plugin-loader）を分離
- `window.kasugaiApi` に viewer / Cesium / イベント / プラグイン登録 API を追加
- 認証なし（none）とローカル認証（local）を同梱
- サンプル拡張機能（sample-hello）と認証プラグイン（auth-local）を追加
- 予定していた v4.0 到達条件を v5.0 に変更

## [3.4.15] - 2026-09-08

### Added

- BASEMAP パネルの 🌐 アイコンをクリックすると、現在の視点（位置・高度・方位・傾き）を Google Earth 形式に変換して `https://earth.google.com/web/` を新しいウィンドウで開く機能を追加

## [3.4.14] - 2026-09-07

### Changed

- 「テレイン非表示」を「ベースマップ透明」に刷新。globe の描画を消す代わりに、地表色と背景を透明にして XYZ タイルのドレープだけを地形起伏の上に残す。`contextOptions.webgl.alpha`、HDR 無効化、大気ハロー非表示、`orderIndependentTranslucency` 無効化を伴う

## [3.4.13] - 2026-09-07

### Added

- トップレベルに「Google」タブを追加（設定タブの右）。サブタブ構成: Gemini / Map
- Google → Map タブに Google Maps Platform の API キー入力欄を追加（localStorage 保存、`window.kasugaiApi.getGoogleMapsApiKey()` で参照可能）
- Photorealistic 3D Tiles 表示トグルを追加。ON で Google のフォトリアル3Dタイルをレイヤ一覧へ自動追加（inspector テキストには書き込まないため .kasc エクスポートに API キーは含まれない）
- BASEMAP セレクタに「テレイン非表示」を追加。地表（globe）の描画を消しつつ地形プロバイダ（高さ）は維持

### Changed

- Gemini 設定を 設定 → Google から Google → Gemini タブへ移動
- 設定内サブタブの切替をパネル単位にスコープ化し、設定・Google で独立して動作するように修正
- Photorealistic 3D Tiles トグル ON 時に未保存の入力キーを自動保存するように変更

## [3.4.12] - 2026-09-07

### Added

- ルート描画時の地上高（AGL）を入力可能にし、デフォルトを 0m に変更
- ルートの各点を `地形高 + 地上高` で設定

### Changed

- 描画終了後、描画中のラインを自動削除

### Fixed

- 点高さ保存時のデフォルト `heightOffset` を 20 から 0 に修正

## [3.4.11] - 2026-09-06

### Fixed

- 自動更新が EXE のみを差し替え、インストール先の `web/`（フロントエンド）が古いまま残る問題を修正。更新時に ZIP 内の `web/` でインストール先を置き換えるように変更
  - 注意: この修正は次回以降の自動更新から有効。今回はインストーラーでの上書きインストールが必要

## [3.4.10] - 2026-09-06

### Changed

- 配布物を再ビルドし、最新の `web/` フロントエンド（表示/非表示ボタン・DATAフォルダ読み込み等）が含まれることを確認

## [3.4.9] - 2026-09-06

### Added

- FLYルート選択の右（ヘッダー内）にルートラインの表示/非表示ボタンを追加
- DATAフォルダ内の `.geojson` ルートを FLY パス一覧へ自動読み込み（起動時・Editタブ表示時・インスペクター登録時・フォルダ選択時）

### Changed

- Draw ボタンのラベルを「ルート描画開始」に変更し、Edit タブへ統合
- ルートラインを GeoJSON 本来の高さ（標高 + ルート高度）で常時表示（FLY 中の進捗表示を廃止）
- ルートラインの幅を 8px に拡大して視認性を向上

### Removed

- Edit タブの「Open」ボタンと drawn route ファイル一覧表示（FLY ドロップダウンに一本化）

### Fixed

- 描画ルート保存時にインメモリキャッシュではなく DATA フォルダから読み込むように修正
- `getDataDirHandle` のスコープ問題によるルート読み込みエラーを修正
- ルートエンティティの `show` が未初期化で表示切り替えが効かない問題を修正

## [3.4.8] - 2026-09-06

### Added

- FLYパネルの Draw で作図したルートを、インスペクターの「保存先フォルダ」へ `drawn_route_YYYYMMDD_HHMMSS.geojson` として保存（File System Access API、Chromium系のみ）
- 保存したルートをFLYパス一覧へ自動登録し、その場で再生可能に
- 編集タブの「Open」ボタンで保存先フォルダを開いたファイルダイアログを表示
- 保存結果・エラーを画面右下のトースト通知で表示（インスペクターを閉じていても確認可能）

### Changed

- Flyパネルの Draw タブ名を「Edit」に変更（ボタン名との重複を解消）
- 保存先フォルダ未設定時はダミーパス表示をやめ「未設定」と表示

## [3.4.7] - 2026-09-06

### Fixed

- WebView2 環境で Gemini API キー入力欄が入力欄が極端に狭くなる問題を対策（size 属性と min-width !important）

## [3.4.6] - 2026-09-06

### Fixed

- WebView2 環境で Gemini API キー入力欄が最小幅に縮まる問題を修正

## [3.4.5] - 2026-09-06

### Fixed

- インストーラー/ショートカットからのブラウザ起動が `cmd /C start` では信頼性が低いため、`opener` クレートの `ShellExecuteW` 経由に変更

## [3.4.4] - 2026-09-06

### Fixed

- `Orbit` / `Fly` 切り替えボタンクリック時に `drawTabActive` がリセットされず、`Orbit` モードでも Fly パネルが残る問題を修正

## [3.4.3] - 2026-09-06

### Docs

- `home.html` に API 構成の簡潔な説明を追加

## [3.4.2] - 2026-09-06

### Removed

- バージョン管理 API (`/api/update/*`、`/api/shutdown`、`/health`) 以外の Rust サーバー API 呼び出しを `web/app.js` から削除
  - `/api/projects` 系、 `/api/tile` 系、 `/api/info` 系
  - `/api/search` 代替として地理院住所検索をブラウザから直接呼び出し
  - 描画ルートの `/api/files`・`/api/file` 系取得・保存

## [3.4.1] - 2026-09-06

### Fixed

- CesiumJS タイル/3D Tiles/情報パネルが `/api/tile` や `/api/info` 等の存在しない API 経由で取得されて地図が表示されない問題を修正
- プロジェクト一覧も静的 `projects/projects.json` から直接読み込むように変更

## [3.4.0] - 2026-09-06

### Added

- Rust サーバーに自動更新機能を復元
  - `GET /api/update/settings` / `PUT /api/update/settings` による自動更新設定
  - `GET /api/update/latest` による最新版情報取得
  - `POST /api/update/install` による ZIP ダウンロード・EXE 差し替え・自動再起動
  - `POST /api/shutdown` によるサーバー停止
- `GET /health` に `name`・`port` を含め、フロントエンドの `backendEnabled` 判定に対応

## [3.3.0] - 2026-09-06

### Fixed

- APIキー未設定時のチャット応答に、設定手順・取得URL・使えるコマンドを含めるよう改善
- チャットパネルの初回チュートリアルメッセージを省略（API未設定時の不要な表示を減らす）

## [3.2.0] - 2026-09-06

### Added

- AIチャットパネルを右下に新設。Gemini API（function calling）で地図操作が可能（flyTo・レイヤ/ベースマップ切替・検索・プリセット・地形/効果・地下・断面・Flyパス・プロジェクト切替等）
- AI操作API `window.kasugaiApi` を公開。地図移動はドローン視点（対象地上+200m・-30°）を既定適用
- ブラウザ内コード実行サンドボックス（`runCode` ツール、opaque origin iframe + postMessage ブリッジ）
- 設定タブに「Google」を追加（Gemini APIキー・モデル選択、localStorage保存）
- チャット履歴をプロジェクト単位で localStorage に永続化（クリアボタン付き）
- APIキー未設定時のローカルコマンド（/fly /layers /layer /basemaps /basemap /search /camera）
- Inspector にローカルファイル追加機能（File System Access API で DATA/ へ直接保存→設定追記→登録、保存先フォルダ選択可）
- `addGeoJsonLayer` によるAIからのレイヤ追加
- ドキュメントを home.html に集約（インスペクター完全仕様・AI/セキュリティ・使い方）、README は最小化

## [3.1.0] - 2026-09-06

### Added

- 地形(DEM)ソース選択を追加: Re:Earth Terrain(楕円体高 / 標高)と国土地理院 DEM(5m+10m メッシュ、1m メッシュ)を選択可能に
- 地理院 5m+10m メッシュ: ズームレベルに応じて z14 以下は DEM10B(10m)、z15 以上は DEM5系(5m)を自動選択

### Changed

- 地理院標高タイル用の独自 TerrainProvider を実装(Geographic タイルをメルカトル XYZ 標高 PNG から生成)
- 高さ基準の表記を「TP基準(東京湾平均海面)」に変更し、WGS84 楕円体高との差(約30〜40m)をヘルプに明記
- GSI ベースマップ・空中写真に `maxZoom` を設定し、未提供ズームへの不要なリクエストを抑制

### Fixed

- Re:Earth terrain の `msl` エンドポイント 404 を `elevation` へ修正
- カスタム TerrainProvider の `getTileDataAvailable` 未実装による Cesium クラッシュを修正
- GSI DEM の負のタイル番号(y=-1)リクエストを修正
- GSI DEM の多段フォールバックを廃止し、要求ズームのみの並列取得+キャッシュで大幅に高速化

## [3.0.0] - 2026-09-06

### Added

- ヘルプサイトにデモサイト（`/web/`）へのリンクを追加

### Changed

- Rust サーバーを静的ファイル配信のみの最小構成に再構築し、これまでのファイル保存 API 等を廃止
- ヘルプドキュメントを `docs/` からリポジトリルートへ移動し、GitHub Pages 用 `.nojekyll` を追加
- README・インストーラー・サンプルプロジェクトを新しい静的構成に合わせて更新

## [2.0.5] - 2026-09-03

### Added

- GeoJSON 高速ドレープ (実験的): CesiumJS 1.145 の `GeoJsonPrimitive` を使い、GeoJSON を高品質・高速に地形や 3D Tiles にドレープする設定を追加
- 高速ドレープ有効時の地物クリックによる属性表示に対応

### Changed

- CesiumJS を 1.144 から 1.145 に更新(dompurify 脆弱性 CVE-2026-49458 の修正を含む)
- フロントエンドを純粋な CesiumJS 化し、`web/` を任意の HTTP サーバーに置くだけで動作するよう変更
- 設定をプロジェクト単位 (`projects/<project_id>/kasugai_canvas.kasc`) に移行し、ルートの `kasugai_canvas.kasc` を廃止
- Rust サーバーを `web/` および `projects/` を配信する最小静的サーバーに変更
- 設定ファイル内の相対パスを `projects/<project_id>/` から解決するよう変更
- インスペクターを Layer タブから独立した Inspector タブに移動
- Help リンクを設定パネル内の Help タブに集約
- OpenStreetMap の `tileSize=512` を削除

### Fixed

- 属性一覧で座標を持たない行をクリックした際に緯度経度 (0, 0) へ飛んでしまう不具合を修正

## [2.0.4] - 2026-08-31

### Added

- インスペクター設定を `.kasc` ファイルとしてエクスポート
- `.kasc` ファイルを Windows の関連ファイルとして開けるようレジストリ登録

### Changed

- プロジェクト・ルート設定ファイルを `kasugai_canvas.config` から `kasugai_canvas.kasc` に統一
- 古い `.config` ファイルは `.kasc` 優先で読み込むようフォールバック対応

## [2.0.3] - 2026-08-30

### Added

- レイヤーパネル設定タブの「レイヤ」と「その他」に HELP リンクを追加

## [2.0.2] - 2026-08-30

### Fixed

- 更新用 PowerShell スクリプトで EXE 差し替え失敗時に無限ループしないように `try/catch` を追加
- 更新 ZIP のダウンロード URL にバージョンクエリを付与し、GitHub raw コンテンツのキャッシュによる不整合を回避
- `latest.json` 取得時にタイムスタンプクエリを付与
- 更新 ZIP URL のホワイトリストをホスト・パスで判定し、クエリパラメータを許可

## [2.0.1] - 2026-08-30

### Fixed

- 自動更新時に `autoUpdate` 有効でも確認ダイアログが表示されていた問題を修正
- 多重起動時に既存インスタンスを停止してポートを確保する処理を実装
- `run.py` のリリースビルドで EXE / ZIP のバージョンを検証するよう強化

## [2.0.0] - 2026-08-30

### Changed

- 技術選定ドキュメントを整理し、home.html との体裁を統一
- CHANGELOG を主要なバージョンのみに整理
- バージョン表記を 2.0.0 に更新

## [1.3.0] - 2026-08-30

### Added

- Fly パネルにプリセット選択、ピッチ入力、起終点逆転ボタンを追加
- Fly パネルのヘルプテキストをコンパクト化

### Changed

- 実装システムのドキュメントを更新

## [1.2.0] - 2026-08-29

### Added

- 描画ルートの番号付き保存
  - `drawn_route_1.geojson`、`drawn_route_2.geojson` ... として自動連番でキャッシュ
  - 既存ファイルは上書きせず、新規ファイルとして追加
  - プロジェクト内の描画ルート一覧を取得する `GET /api/files`
- ルート飛行時の旋回補正
  - 折れ点手前で次の線分方向へ滑らかに方位を補間
  - 最後の 100m（または線分の 30% 以内）で旋回を開始

### Changed

- `fly_geojson:` ルートは折れ点どおりのオリジナル頂点を使用
- 手動 / 自動ルートで速度・高さを共有

## [1.1.0] - 2026-08-24

### Added

- Fly モードの経路追従機能
- 描画ルート機能
- 速度・高さの一元制御
- ローカルファイルの PUT 保存 API (`PUT /api/file`)

## [1.0.0] - 2026-08-08

### Added

- CesiumJS への描画エンジン移行。3D 地球・DEM・3D Tiles・XYZ の統合表示
- Rust/Axum によるローカルサーバーとタイルプロキシ・キャッシュ機能
- Layers パネル、ナビゲーションパネル、URL パーマリンク、カメラプリセット
- 検索タブ、属性パネル、プロジェクト切替、Windows インストーラー

### Changed

- 描画エンジンを deck.gl から CesiumJS へ全面移行
- ドレープ対象を DEM / 3D Tiles から個別に選択可能に
