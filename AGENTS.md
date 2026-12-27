# KASUGAI Canvas — 開発ルール

## コア方針(QGIS↔Web 連携思想)

連携の正本は `C:\devin\AGENTS.md` の「コア方針 — QGIS↔Web 連携思想」。Canvas における意味づけ:

- **Canvas は QGIS プロジェクトの写像の再生系**であり、編集機能を再実装しない。編集・生成は QGIS が唯一の正本として担い、Canvas は表示・配布・高速ビューア(3D Tiles 等の重いコンテンツのメイン表示)に専念する
- **`.kasc`+`canvas_data/` はエンジン非依存の写像形式** — これがあるからマルチエンジン(Cesium/MapLibre/OpenLayers/Leaflet/GSI Maps/Navara)と配布形態(ローカルアプリ/canvas-server.exe 同梱エクスポート/静的ホスト/CDN/Cloud Run)の交換可能性が成立する。特定エンジン・特定配布形態に固有の意味論を形式へ持ち込まない
- **逆方向は往復であって再編集ではない**: Canvas→QGIS は `.kasc` 書き戻し(KASC Import 経由)に限定する。`web/PLUGIN/qgis-import/` 等の連携もこの原則に従う
- **AI 操作のコアは自己記述性**: Canvas 本体 MCP(`:8510/mcp/<project>`)・bridge-hub・CHAT_TOOLS・`registerProject` 等の公開面は、外部 AI が人間の仲介なしに機能を発見・呼出・検証できることを設計条件として維持する
- 完成度は **写像の忠実度**(QML/プロジェクト再現率 = qml-style.js 系の責務) × **制御の到達度**(AI 検証カバレッジ)で測り、外側の UI 追加よりこの2指標を優先する

## バージョン採番方針

- **メジャーバージョンの機能テーマ**（採番の区切りが実装に後追いした箇所があるため、機能面での位置づけは以下を正とする）:
  - **V1**: GIS 基本機能
  - **V2**: プレゼンテーション機能（Fly モード・描画ルート等）
  - **V3**: AI 連携
  - **V4**: プラグイン（認証機構）
  - **V5**: アプリ化（ローカル連携）— ローカル Rust サーバーと一体で動く「アプリ」だから実現できる機能群（rclone クラウドストレージ連携・ドライブ割当・ローカルファイル保存・納品用ローカル化など）。ブラウザのみ・コンテナ実行では提供されない
  - **V6**: マルチエンジン — `web/` をエンジン別フロント（Cesium・MapLibre・OpenLayers・Leaflet・GSI Maps※調整中・Navara）に分割し、`.kasc` をエンジン非依存のプロジェクト形式として各エンジンで再生する構成。`?engine=` 選択・エンジン切替 UI・状態引継ぎ・`web/shared/` へのエンジン非依存コアの集約・CDN ホスト版（`kasugai-canvas-web` でエンジン一式を静的配信）を含む。メインエンジンは CesiumJS で、他エンジンは `.kasc` プレイヤーとしての互換実装
  - **V7**: QGIS連携（今後のメインテーマ）— **QGIS で作成したプロジェクトをそのまま再現する Canvas** を目指す。QGIS プラグイン `geo_webview` がレイヤーツリー・スタイル（.qml）・表示状態・テーマ・ブックマークを `.kasc + canvas_data/` へエクスポートし、起動中アプリへの登録・切替または静的ホスト経由（`?kasc=`）で再生。レイヤーフィルタ（subsetString）は `where=` として引き継ぎ、`where=` は全ベクター行で使用可（クエリ系は SQL 評価、非クエリ系は `shared/where-eval.js` でクライアント評価）。未対応課題は GitHub Issues と `docs/qgis.html`・`features/v7.html` で管理
  - **V8**: QGIS 双方向オーサリング — Canvas 側の操作・成果物を QGIS プロジェクトへ書き戻すテーマ。`.kasc` → QGIS 復元（`kascImport`）、Live 書き戻し、地物投入、カメラ/選択逆通知を含む。詳細は `docs/features/v8.html`
  - **V9**: UIカスタマイズ — デプロイ先が `web/<engine>/ui.config.json` を各エンジンの index.html と同階層に置くだけで画面構成を調整できるテーマ。`hide`（機能の表示/非表示・タブとパネルの連動・ツールドックと開くボタン等の付属要素連動）・`defaults`（コントロール初期値を input/change イベント発火で JS 状態に同期）・`open`（起動タブ）・`helpUrl`（?ボタンのリンク先）を起動時1回適用する `shared/ui-config.js` が全6エンジン共通の正本。UI カスタマイズ管理画面 `web/admin/ui-config-admin.html`（`http://127.0.0.1:8510/admin/ui-config-admin.html`。CDN にも配信・ブラウザ保存で修正可）は実エンジンを iframe でライブプレビューし、各機能のチェックバッジで OFF→グレー化/復帰・「実際に隠す」確認モード、コントロール操作や一覧からの defaults 記録、JSON 生成→`POST/DELETE /api/ui-config/{engine}` で保存まで完結。`web/admin/` は CDN にも配信される（CDN では `/api` が無いためサーバー保存/削除ボタンは `../health` 未応答で自動的に無効化されるが、「ブラウザに保存」= `localStorage["kasugai.ui-config.<配置dir>"]` への書き込みは有効で、`initUiConfig` がファイルより優先して適用するため CDN 上でもブラウザ単位で修正できる）。詳細は `docs/ui-config.html`、内部仕様は `docs/tech/1-3-設定内部仕様.html`
  - **V10**: ポータル — レイヤー管理ではなく目的別の大きなカード/ボタンで GIS 業務を完結させるタスク指向ポータル。`.kasc` に `portal:`/`view:`/`link:`/`html:` の4行形式を追加し、`shared/portal.js` が全6エンジンへ同一UIを提供。`view:` は可視性+スタイル+`where=`+カメラ+背景を束ねたプリセット、`link:` は外部リンクカード、`data-view/link/cam/base/clear/close` 属性でカスタムHTMLからGIS操作。詳細は `docs/use/1-9-ポータル.html`
  - **V11**: 解析（計画）— AI チャット経由で空間解析を駆動するテーマ。解析エンジンは自前実装せず **QGIS Processing をバックエンドとして借りる**方針で、経路は3層: (1) 起動中 QGIS の Live Driver MCP（`/api/qgis-live/mcp` リレー）→ `pyeval` で `processing.run`（接続基盤は実装済・長時間解析の非同期化と結果受け渡し定型化が課題）、(2) `qgis_process` の headless サイドカー化（構想・無人/重い解析用）、(3) ブラウザ内の軽量解析（DuckDB-WASM spatial・spatialSelect/aggregateWithin/createBuffer・runCode＝一部実装済）。詳細は `docs/use/5-6-解析.html`
  - **V12**: WebGIS 公開基盤・開発環境基盤（次期メインテーマ）— Canvas の完全 AI 対応と、開発方針のプラグイン化を進める。外部 AI がデータ取得・Inspector 設定・GIS 構築・プラグイン開発・検証まで行えるようにし、本体コアとユーザー独自開発を分離する。利用者の多い汎用機能だけを本体標準機能へ取り込む。不足機能と昇格基準は `docs/use/7-3-開発基盤.html` を正本として整理する
- ドキュメント構成: NAVI の項目単位で `docs/use/N-N-名前.html`（使い方）・`docs/tech/N-N-名前.html`（技術資料）に1項目1ファイルで分ける（`docs/nav.js` の章立てが正）。`features/` 配下はバージョンテーマの履歴ページ（V0/V1/V7）のみ残し、旧 URL はスタブで転送。バージョン横断の実装詳細は **V0: システム基本構成**（`features/v0.html`）に集約する
- リリースは 4.x〜5.x 系（4.0.0, 4.1.0, ...）で進める
- ハッカソン提出は「**V3（AI 連携）の強化**」として位置づける（詳細は `hackathon.html`）。提出可能状態の条件:
  - Cloud Run 上に KASUGAI Canvas（静的配信）＋GIS 保存 API＋`/api/gemini`（内蔵AI向けキー隠蔽プロキシ）が稼働し、`GEMINI_API_KEY` で審査員キーレスの AI 利用ができる
  - ブラウザ内蔵AI（Gemini function calling・98ツール宣言を環境で絞り込み）によるサンプルデータ生成・資料生成＋パーマリンク（`showReport`/`buildShareUrl`）が動作する
  - 審査用公開URLが維持され、「○○の資料を作って」→ レイヤー自動構成 → FlyTo → 資料出力のデモが通しで動く

## バージョン管理手順

- バージョン番号の正本: `server\Cargo.toml` の `package.version`
- リリース時は以下を同じ番号に更新: `download/latest.json`、ドキュメント各ページ（`index.html` 等）のバージョンバッジ、`README.md` のバージョン表記、`installer/kasugai_canvas.nsi`（`python run.py -B` が自動更新する場合あり）
- `CHANGELOG.md` に日付付きセクションを追加（Keep a Changelog 形式）
- **リリース時は必ずマニュアル（ドキュメントサイトの HTML ページ）を整備する**。そのリリースで追加・変更された機能・設定・UI が `guide.html`・`features.html` 等の該当ページに反映されていることを、バージョンアップの完了条件に含める。新機能がドキュメントに載っていない状態でリリースしない
- 配布物は `python run.py -B` で `download/` に作成し、コミットしてプッシュ
- `run.py -B`（および `--publish`）は `web/download/bridge-hub.{exe,zip}` も自動再生成する（`tools/build_bridge_zip.py --no-build` 相当を `cargo build --release` 直後に実行）。再生成された `bridge-hub.exe` は一時ポート起動で `/health` の `version` を `Cargo.toml` と照合し、ZIP 同梱 exe とのバイト列一致も検証する。再生成失敗・バージョン不一致はビルドをブロックするため、手動での `tools/build_bridge_zip.py` 後追い実行は不要
- **重要（無限ループ事故の再発防止）**: `download/latest*.json` のバージョン更新と配布 ZIP の再ビルドは**必ず同じコミットで行う**。`latest.json` だけを先に上げると、全ユーザーの自動更新が「適用 → 再起動 → 依然古い → 再適用」の**無限ループ**に陥る（4.20.0 リリースで実際に発生し 4.20.1 で修正）。`latest.json`/`latest-dev.json` を手編集でだけ更新するリリースは禁止。必ず `python run.py -B`（または `--publish`）を通し、スクリプトによる ZIP 内 exe の `/health` バージョン検証を通過させること（`--sync` 実行時も同検証を行い、ズレた ZIP はブロックされる）。フロント側にも試行済みバージョンの記録によるループガードはあるが、配布物の整合はリリース手順で担保する

## ブランチと自動更新チャンネル

- **`main` のみで運用**（develop ブランチは廃止）。日常の開発も main で行い、GitHub Pages（`main` ルートが公開元）と自動更新（`main/download/latest.json`・`main/download/kasugai_canvas.zip`）も同じブランチを参照する
- **自動更新は単一チャンネル**: `server/src/main.rs` は全バージョンが `main/download/latest.json` を参照する。**最新リリースより古い実行バージョンは起動時の自動更新でリリース版へ差し替えられる**ため、開発中は `Cargo.toml` を `latest.json` より先の番号に保つか、設定の自動更新をオフにする
- **採番ルール（-dev 廃止）**: `Cargo.toml` は常に**次のリリース予定番号（`download/latest.json` より先）を名乗る**。開発中から `X.(Y+1).0` 等の接尾辞なし番号で進め、リリース時に番号を変えない（`-dev` 接尾辞の運用は廃止）
- **同一番号・降格では配布物を作れない**: `python run.py -B`（および `--publish`）は `Cargo.toml` が `download/latest.json` より**大きい**場合のみ実行可能（同一番号の再配布・過去番号への降格を禁止）。接尾辞付きバージョンも拒否される。`--sync` は `Cargo.toml` と `latest.json` の番号が一致する場合のみ実行可能（リリース直後の整合確認専用・開発中は拒否）。`CHANGELOG.md` はリリースのみ記録する
- **リリースの流れ**: `main` で `Cargo.toml` を次のリリース番号へ更新 → `python run.py -B` → コミット＆プッシュ
- **更新時のポート奪取(重要・再発防止)**: 「更新が適用されず旧版が残る」問題は過去に繰り返し発生しており、原因は `--finish-update` 後続プロセスが 8510 の解放を**待つだけ**で、旧プロセスが終了しないと 60 秒で bind 失敗し「ファイルは新しいがサーバー未起動」状態に陥る設計にあった。現行の `bind_for_update` は次の順でポートを奪取する:
  1. **フェーズ1(5秒)**: 旧プロセスの自主終了を待つ通常経路(`/api/update/install` の応答完了・子プロセス停止の猶予)
  2. **フェーズ2**: 占有者を `/health` で確認し `name=="kasugai_canvas"` の場合のみ `port_owner_pids()` で PID 特定 → `taskkill /T /F`(**/T で rclone serve・ブリッジハブ等の子プロセスごと落とし孤児化を防ぐ**)→ 10 秒待機して bind。**ただし占有者が `--finish-update` を起動した旧プロセス(=後続プロセス自身の祖先)の場合は `/T` を使うと子孫の自分も道連れで強制終了され「ファイルは適用済みだがサーバー未起動」になる**(6.1.1 で実際に発生)。この場合は祖先を `/T` なしの `/F` で単独終了し、祖先の他の子プロセス(=自分の兄弟: rclone serve・ブリッジ CLI 等)だけを個別に `/T /F` で落とす(`kill_process_forced` + `child_pids`)。ブリッジハブの占有者 kill(`kill_bridge_on_port`)も同じ祖先回避を行う——終了中の旧プロセスが 8511 を握ったままだと、ブリッジ起動時にも同じ自殺が起き得るため
  - **最初から kill しない理由**: 応答を返す前に親を殺すとブラウザ側が更新失敗表示になるため。Windows では子プロセス停止がどの経路でも強制 kill 相当のため、待機が長いことの利点はほぼ無い
  - **kasugai_canvas 以外の占有者は絶対に kill しない**(無関係プロセスの巻き添え防止)。占有者が kasugai_canvas でない・PID 特定に失敗した場合は従来通り AddrInUse で終了(ファイルは適用済みなので次回起動で新版になる)
  - **残骸掃除のタイミング(重要)**: 旧 exe の退避 `*.update-old` や旧 web 退避 `web.update-old` は旧プロセスが握っているため起動直後の掃除では消せず、かつては残骸が残った。`bind_for_update` はポート確保(=旧プロセス終了)後の `apply_update_files` 直後に `cleanup_update_leftovers` を必ず実行し、**更新直後に残骸を残さない**。通常起動時にも同じ掃除を行い前回分の保険とする
  - この占有者 kill と同じ考えで、通常起動時は `is_existing_instance` で既存インスタンスのブラウザを開き二重起動しない。ブリッジハブは常駐の `bridge-hub.exe`（8511・アプリ・CDN 共通の1本）に集約済みでアプリは内蔵しない — 起動時に 8512/8513 の旧ブリッジを掃除し、8511 のハブ未応答ならインストール済みハブを自動起動する（`ensure_standalone_hub`）。**応答中ハブの `/health` `version` がアプリ版より古い（または version 無し＝6.5.5 より前）場合は旧版滞留とみなし、同梱の `web/download/bridge-hub.exe` で `%LOCALAPPDATA%\kasugai\bridge-hub\bridge-hub.exe` を上書きして再起動するハブ自動更新**も `ensure_standalone_hub` 経路で行う（`update_installed_hub`。同梱 exe と同一サイズなら再起動しないガード付き・netstat で占有 PID を拾えない環境ではイメージ名一致 kill にフォールバック。ハブ自身に self-update は無いためアプリ側が更新を担う設計。ブラウザ WebGIS 単独利用時はフロントの旧ハブ検出→再インストール導線で更新）。同梱 exe の版は `web/download/bridge-hub.version.json`（`tools/build_bridge_zip.py` が `/health` 実測値で出力）で判定し、**同梱版が実行中ハブより古い場合はダウングレードになるため置換をスキップする**（issue #86）。ブラウザ側も同サイドカーを照合し、配布物が実行中以下なら更新導線を開かない

## CDN ホスト版（kasugai-canvas-web）の同期

- **配信先**: `yamamoto-ryuzo/kasugai-canvas-web`（GitHub Pages）。`stable/`（既定・安定版）/ `unstable/`（開発版）/ `channels.json`（各ステージのバージョン表）
- **正本は本リポジトリの `web/`**。CDN リポジトリ側は発行物のみで直接編集しない。`web/` は相対パス構成済みのため同期は単純コピーでよい
- **CDN への配信は `python tools/publish_cdn.py --channel <unstable|stable> --commit --push` で行う**（ローカル `../kasugai-canvas-web` へ `web/` をコピーしてコミット＆push するだけ。GitHub Pages が push 時に自動デプロイ）。CDN 側の手編集・手コピーはしない
- 代替経路として `kasugai-canvas-web` の `cdn-sync.yml`（workflow_dispatch）も残置するが、通常運用は `publish_cdn.py` とする
- **`kasugai-canvas-web/V6/` は過去のアーカイブ**。現行チャンネル（`stable/`・`unstable/`）ではないため、**指示がない限り触らない**（削除・同期・編集いずれも行わない）
- **既定プロジェクトの複写ルール**: 既定プロジェクトの正本は `web/projects/default/` で、**Cesium エンジン（メインエンジン）で作成・保守する**。他エンジンへの提供はコード内の内蔵デフォルトではなくファイル複写で行う — `publish_cdn.py` が `CDN_PROJECTS`（`default`・`sample_qgis`）に列挙したプロジェクトのみをステージ直下 `projects/` へ複写し、`projects.json` も同じ ID に絞って出すため、全エンジンが `../projects/<id>/` を同じ手順（`projectsBaseUrl("<id>")`）で読める。**エンジンコードに内蔵デフォルト .kasc やフォールバックを持たせない**（旧 cesium の `defaultConfig` は廃止済み）。`CDN_PROJECTS` 以外のプロジェクト（`reinfolib` 等の試験用）は CDN へ出さない。`web/projects/projects.json` はローカルアプリの公開一覧であり `CDN_PROJECTS` とは一致させない（CDN 側の projects.json は `_sync_projects` が複写分に絞って生成する）
- **運用**: stable/unstable ともに任意のタイミングでボタン反映してよい（リリース時期との連動はしない。同期は `web/` の直接コピーのみ）。ルート `index.html` はリダイレクト固定で触らない

## 動作テストの2系統（CDN を忘れない）

今後の動作確認は以下の2系統を対象に行う:

1. **ブラウザ WebGIS（CDN × 外部データホスト）— メインの利用形態**
   - エンジン: `kasugai-canvas-web`（GitHub Pages CDN。エンジン本体＋`CDN_PROJECTS` に列挙したプロジェクト（`projects/default/`・`projects/sample_qgis/`）を配信し、それ以外の `projects/` は同梱しない）。`stable/`=安定版（既定）・`unstable/`=開発版で、どちらも `web/` を直接同期・随時反映可。`web/` の変更の CDN 反映は `python tools/publish_cdn.py --channel <stage> --commit --push` で行う
   - テストデータホスト: `yamamoto-ryuzo/kasugai_canvas_webGIS`（GitHub Pages。`.kasc + canvas_data/` + 群マニフェスト `projects.json`）— エンジン以外のテストデータの置き場
   - 再生: `…/kasugai-canvas-web/<stage>/<engine>/?kasc=<.kasc URL>`。開いた .kasc の祖先 `projects.json`（群マニフェスト）をエンジンが読み、同一ホストの他プロジェクトをドロップボックスに並べる（cesium 実装済み）
   - 検証例: `https://yamamoto-ryuzo.github.io/kasugai-canvas-web/unstable/cesium/?kasc=https%3A%2F%2Fyamamoto-ryuzo.github.io%2Fkasugai_canvas_webGIS%2Fdefault%2Fkasugai_canvas.kasc`
   - ドキュメント正本: `docs/datahost.html`（ブラウザ WebGIS）。`weGIS/index.html` はホスト固有の運用ページ
2. **ローカルアプリ（kasugai_canvas.exe :8510）— フル機能**
   - 従来通り開発ビルドまたは配布 ZIP で 8510 起動 → 以降の検証ルールに準拠

## 動作確認（Playwrigh：必須）

- **検証用テストデータは極力 geo_import（QGIS CKAN 取込）から取得する**。手順: geo_import bridge で実オープンデータ取込 → geo_webview `kasugaiExport` で `.kasc`+`canvas_data/` 出力 → Canvas 検証（`.devin/skills/verify-import-pipeline/SKILL.md` 参照）。geo_import は GIS 構築実務の入口でもあるためこの経路の検証は実運用品質に直結する。取得できない形式・再現性重視のケースのみ手動 fixture を使う
- **コードを修正したら必ず動作確認を行う**。構文チェック（`node --check web/cesium/app.js`・`cargo check`）だけで完了とみなさない
- フロントエンドの挙動変更はブラウザで実際に検証する（Playwright + インストール済みブラウザによる自動化を推奨。`applyInspector`・`kasugaiApi`・`vectorAttrWidget.open()` 等を `page.evaluate` で直接叩けば UI 操作なしで検証できる）
- **ブラウザ検証を始める前に、まず Chrome がインストール済みか確認する**。Playwright 管理ブラウザ（`ms-playwright/` キャッシュ）が空でも、`chromium.launch({ channel: 'chrome' })`・`channel: 'msedge'` で OS インストール済みブラウザをそのまま headless 起動できる。Chrome → Edge の順で探し、両方無い場合だけ `npx playwright install` で取得する（重いダウンロードを避け、まず既存ブラウザを使う）
- 検証は「変更した機能が実際に動くこと」に加え、既存機能への影響（回帰）も対象とする
- **QML/スタイル描画の検証は背景地図なしで行う**。地図の文字・道路・色と地物描画が混同して誤診するため、検証用 .kasc には `base: ベースマップなし | none`（URL の代わりにモード指定 `none`）を書くか、画面上で「ベースマップなし」を選択してからスクリーンショット・目視判定を行う（`qml-text` スキルの「背景なし検証手順」と同じ規約。透明が必要なら `transparent` も可）
- **QML 描画変更時は QGIS↔Canvas のペア・スクリーンショット比較を行う**（機能リプレイだけで完了としない）。ハーネス `web/verify/results/qgis-vs-canvas/compare.mjs` が、live-drive 経由で QGIS 地図キャンバスを bbox 設定→`screenshot` 取得し、Canvas 側を同一範囲・同一解像度で Playwright 撮影する。全層モードと単層（solo）モードがあり、差異はまず単層で犯レイヤを特定する。Canvas 単体撮影は同ディレクトリ `_canvas_only.mjs`（`NOBASE`/`CANVAS_PORT`/`kasc:` 指定可）。判定（一致/許容近似/未対応/回帰）と根拠画像は実施 run の `result.json` / `result.md` に記録し、後続作業が必要な項目だけ `.devin/RESULTS.md` に課題登録する。詳細手順・ポート区別・エンジン別 NOBASE/solo/カメラ要領・QGIS セッション選別規約は `qml-spec` スキルの「QGIS↔Canvas スクリーンショット比較」節を参照
- サーバー側の変更は起動して実リクエスト（curl 等）で確認する
- 検証用の一時ファイル・スクリプトはシステムの temp ディレクトリ（Windows: `%TEMP%`）に置く。`.testtmp/` は gitignore 対象パスのためエージェントのファイル作成ツールで書き込めず、使わないこと（シェルのリダイレクトで生成する分には可）
- **注意**: Git Bash で `>nul` と書くとカレントに `nul` という実ファイルが作られる。これが `web/` 内に残ると Cloud Build の `COPY web` が "operation not permitted" で失敗する（実際に発生）。リダイレクトは `> /dev/null` か `> /tmp/xxx.log` を使う
- **注意**: サーバーは exe と同じディレクトリに `web/`・`projects/` があると `--dir` 指定より優先してそちらを配信する（`resolve_dir`）。`server/target/debug/` 配下に古いコピーが残っていると検証時に編集前の `app.js` が配信されるので、検証前に `curl` 等で配信内容が最新か確認する。また検証前に既存の `kasugai_canvas.exe` プロセスがポートを占有していないかも確認する（占有時は新プロセスが起動失敗し、古いプロセスが応答し続ける）
- **ポートと配信元の対応（検証時に必須の区別）**: `8510` はインストール版 `C:\kasugai\kasugai_canvas\kasugai_canvas.exe` で **`C:\kasugai\kasugai_canvas\web` のスナップショット**を配信する（開発中のコード変更は同期しないと反映されない）。`8520` は dev 版 `server/target/debug/kasugai_canvas.exe` で **`C:\devin\kasugai_canvas\web` をライブ配信**する。**開発中コードの実機検証は 8520**（または差分を `C:\kasugai` 側へコピーしてから 8510）。`curl -s :8510/shared/<file>.js | grep <新コード片>` で配信元が新しいか確認できる
  - **この古いコピーは自動更新で自動生成される**: 開発ビルドのバージョンが `download/latest.json` より古いと、ブラウザでページを開いた時点の自動更新チェックが exe ごと配布 ZIP に差し替え、`target/debug/web/` にリリース版の古い `web/` を展開する（2026-10-12 に debug 5.12.0 → リリース 5.15.0 で実際に発生）。`target/debug/web` があれば削除してから起動するか、`Cargo.toml` のバージョンを最新化してビルドする（実行バージョン ≥ latest.json なら更新は発火しない）
- **開発モードでの起動ポートは 8510 を優先して使用する**。開発ビルドの `kasugai_canvas.exe`・検証用サーバーは既定の 8510 で起動し、他ポートへは移さない（複数インスタンスの並行確認など特別な理由がある場合のみ例外的に他ポートを使う）。QGIS geo_webview の「KASUGAI」連携や `.kasc` ランチャーのローカル検出も 127.0.0.1:8510 固定で探すため、8510 以外で起動すると連携系の検証が成立しない
- **ポート8510・8511は本プロジェクトの検証用に自由に使ってよい**。これらのポートを占有しているプロセスは、`kasugai_canvas.exe`・`bridge-hub.exe`（8511常駐のブリッジハブ）・それ以外の**無関係な別システムを問わず**、明示的な確認なしに強制停止してポートを開放してよい（`taskkill /F`・プロセス kill 等。`/api/shutdown` 等の正常終了を待つ必要はない）。8510 の占有者が旧ビルドの `kasugai_canvas.exe` の場合は新しいビルドで起動し直しておくこと。8511 のブリッジハブは常駐プロセス（ログイン時自動起動）だが、アプリ起動時にも未起動なら自動起動されるため復旧は容易。ユーザーがアプリを操作中でも検証優先でよい

## ドキュメント方針

- 使い方・設定仕様・AI/セキュリティ等のドキュメントはドキュメントサイト（`index.html` 以下の各ページ・GitHub Pages）に集約する
- `README.md` は概要＋開発者向け情報のみ。ユーザー向け情報を二重管理しない
- **「記録」カテゴリ（イベント・コンテスト参加の記録）の運用**: 挑戦中のイベントは `docs/index.html` の「記録（挑戦中）」テーブルと `docs/nav.js` の記録グループに掲載する。終了したイベントは `docs/records.html`（終了したイベントの記録アーカイブ）のタイムラインテーブルへ移し、NAV からは外す（NAV には records.html への常設リンクあり）。各イベントのページ自体は削除せず履歴として残す

## 言語方針

- **リポジトリの基本言語は日本語**とする。ドキュメント・コードコメント・`web/index.html` のリテラルテキスト（`data-i18n` 適用前の初期表示）は日本語で記述する
- **アプリの翻訳（i18n）の基準言語は英語**とする。`web/shared/i18n/en.json` がフォールバック辞書であり、`t()` はキー未登録時に en の値を返す
- 新しい翻訳キーを追加するときは `en.json` を正本として先に追加し、全言語の辞書（`web/shared/i18n/*.json`）でキー数を一致させる
- 対応言語は `web/shared/i18n.js` の `SUPPORTED_LANGUAGES` で管理。言語追加は同配列と辞書ファイルの追加のみで行う

## UI方針

- **ホバー説明ポップアップ（ツールチップ）のルール**:
  - 表示位置は**対象項目の上**。下に出すと次の項目を覆い隠し、UIが壊れて見える
  - アンカーは各項目を `position:relative` のラッパー（例: `.opt-item`）で包み `bottom:100%` で配置する。**flexコンテナ直下の絶対配置は使わない** — flex子要素の静的位置はDOM位置に関わらずコンテナ先頭に揃うため、全ポップアップが最上部に積み重なる
  - ポップアップには必ず `pointer-events:none` を付ける。ポップアップ越しに上の項目をホバー・クリック・入力できなければならない（表示専用）
  - 実装例: `#display-tiles-panel .opt-item > .hint`（`styles.css`）
- **横スクロールバー（横スライドバー）は使わないのが基本**: サイドパネル・設定ウィンドウ等の表示枠内でコンテンツが横にはみ出し、表示枠ごと横移動するスクロールバーが出る状態は禁止。新規 UI も含め、コンテンツは枠内に収める（`flex-wrap` で折り返し・`text-overflow:ellipsis`・`overflow-wrap:anywhere`・`box-sizing:border-box`・`width` は 100% まで）
  - スクロール容器には保険として `overflow-x:hidden`（縦のみ `overflow-y:auto`）を付ける。対象: `.control-panel`・`.manage-content`（cesium `styles.css`）、`.tab-pane`・`#settings-window`（各エンジン `index.html`）
  - よくあるはみ出し原因: `input[type=range]` は UA 既定で左右 `margin:2px` を持ち `width:100%` で 4px 溢れる → `margin:2px 0` で左右マージンを消す（`.display-subpane`/`.set-row` の range ルールに済）。`datetime-local` 等は `#panel input[type="datetime-local"]` を枠付き入力セレクタに含め `box-sizing:border-box` にする
  - 属性テーブル・地物ポップアップ等、データが本質的に横長になる領域だけが例外

### AI 制御可能な UI（必須）

アプリの全 UI 項目は AI（内蔵AIチャット・外部エージェント・`/api/command`。実行は `executeChatTool` に一本化）から操作できることを必須とする。**今後 UI を追加・変更するときもこの条件を満たすこと**。

- **汎用ブリッジが既定経路**: `listUiControls`（操作要素を target/kind/label/value/checked/options/disabled/hidden 付きで列挙）と `controlUi`（target に対し click=押下/トグル・set=値設定・get=現在値取得）が、`button`・`input`・`select`・`textarea`・`a[href]` とタブ属性（`data-panel`/`data-settings-panel`/`data-manage-pane`/`data-manage-sub`/`data-tab`）を持つ要素を自動列挙する。**新しい UI は「安定した `id` またはタブ用 `data-*` 属性を持ち、click/change/input ハンドラで動作する」実装にすれば、ツール追加なしで自動的に AI 制御可能になる**。これが新規 UI の標準形
- **汎用ブリッジが届かないものは専用 API を必ず併設する**。kasugaiApi メソッド追加 + CHAT_TOOLS 宣言 + `executeChatTool` 配線（+ `activeChatTools` のティア絞り込み）をセットで行い、`ai-tools.html` の仕様ミラーも更新すること:
  - `window.prompt` / `prompt()` で値を受け取る操作（DOM から値を入れられないため。**prompt を新たに使う UI は禁止**。プロンプトが必要なら専用 API を用意するかモーダル化する。例: レイヤー行の ⏷ フィルター → `setLayerFilter` で API 化済み）
  - レイヤー行・検索結果・プラグイン一覧など動的生成コンテンツ（行番号が不安定なため列挙対象外。`setLayerVisible`/`focusLayer` のように名前・ID 解決を持つセマンティック API で操作する）
  - 地図キャンバス上のクリック・ドラッグ等の座標操作（`flyTo`/`addFlyPath` 等のセマンティック API で代替する）
  - ドラッグ操作（リサイズ・並べ替え等）。意味のある並べ替え・リサイズは専用 API で状態を変更できるようにする
- **GSI Maps エンジン（`web/gsimaps/`）は本要件の適用を調整中**: vendored 地理院地図を iframe で組み込み `GSI.GLOBALS` 内部 API へ依存する構造のため AI 制御の安定化が難しく、専用17ツール・`data-ui-bridge` 経由の汎用ブリッジは現状ベストエフォート扱いとする
- **ブラウザ仕様上の例外**（AI から完了させられないもの。これらを必須経路にしないこと。例: ファイル選択に代わる canvas_data/ パス指定や URL 指定の入力経路を併設する）:
  - ファイル/フォルダピッカー（`input[type=file]`・File System Access API）のファイル選択自体 — ピッカーを開く click までは可能
  - OAuth 等の別タブ認証フロー（Box 接続・rclone リモート追加など）
  - ネイティブ `confirm`（安全性のためユーザーの最終判断を残す設計。迂回させない）
- **セキュリティ**: パスワード欄（API キー等）の値は `listUiControls`/`controlUi` get の結果に含めない（AI コンテキストにキーを持ち出さない）。`controlUi`/`setLayerFilter` は runCode サンドボックスからはブロック済み（`CHAT_SANDBOX_BLOCKED_API`）— ツール経由でのみ使え、生成コードからの確認ダイアログ迂回を防ぐ

## サーバー方針

- フロントエンドは静的配信のみで動作させる（`web/` を任意のHTTPサーバーに置くだけ）
- Rust サーバーは静的配信のオプション。独自APIは原則追加しない（例外は「API 方針」参照）
- AI連携はブラウザから外部API（Gemini等）を直接呼ぶ構成とする

## web/ レイアウト（マルチエンジン構成）

`web/` はエンジン別フロントを並べるマルチエンジン構成。geo_webview との役割分担（geo_webview が `.kasc`+`canvas_data/` を出力し、再生プレイヤーは本アプリが担う）に基づく。

**メインエンジンは CesiumJS（`web/cesium/`）** — これは開発の基本方針。マルチエンジン構成ではあるが、新機能の実装・UI 整備・AI 制御対応はまず Cesium フロントを対象とし、`web/index.html` の既定エンジンも cesium。MapLibre/OpenLayers/Leaflet は `.kasc` プレイヤーとしての互換実装であり、Cesium 側の機能追従は必須ではない。

```
web/
  index.html      エンジン選択リダイレクト（?engine=cesium|maplibre|openlayers|leaflet|gsimaps|navara、
                  既定 cesium。engine 以外のクエリとハッシュは対象へ引継ぎ）
  cesium/         Cesium フロント（現行アプリ一式:
                  index.html/app.js/styles.css/PLUGIN/plugins.json/i18n 等）
  maplibre/       MapLibre フロント（.kasc プレイヤー実装済み: 全ベクター行・QML・duckdb/sql・属性UI・6タブパネル）
  openlayers/     OpenLayers フロント（.kasc プレイヤー実装済み: 同上）
  leaflet/        Leaflet フロント（.kasc プレイヤー実装済み: 同上。専用 pane で
                  .kasc 積み順を再現、回転系設定なし）
  navara/         Navara フロント（写実 3D プレゼンエンジン・試験的。
                  @navaramap/three(Rust/WASM+Three.js)を importmap で vendor から読み
                  .kasc を再生。Worker 同一オリジン必須のため vendor 供給は下記
                  SW 中継に一本化）
  gsimaps/        GSI Maps フロント（中間エンジン: vendored 地理院地図
                  gsi-cyberjapan/gsimaps を同一オリジン iframe(index_pm.html)で
                  組み込み、.kasc を GSI/Leaflet API 経由で再生。上流コードは
                  無改変で維持。※現在調整中: vendored iframe を GSI.GLOBALS
                  内部 API 経由で操作する構造のため AI 制御の安定化が難しい）
  vendor-proxy-sw.js  vendor/* を上流オリジナルから同一オリジン供給する
                  Service Worker。vendor が必要なエンジン（navara・gsimaps）は
                  shared/vendor-guard.js 経由で登録し、probe で SW 制御の確定を
                  待ってから起動する。vendor 実体はリポジトリ・配布物・ローカル
                  開発・CDN のいずれにも置かず、SW が <scope>/<engine>/vendor.json
                  のピンを読んで上流へ直接解決する（npm → jsdelivr/npm、
                  github → jsdelivr/gh、失敗時 raw.githubusercontent。
                  ?hosted=/kasugai_hosted_base 指定時のみ自前ミラーモード —
                  オフライン開発等は tools/fetch_vendor.py で取得した実体を
                  自前配信してそこを指す）。vendor 更新は vendor.json の
                  ピン変更のみで完結し、CDN への実ファイル配置は不要。
                  Service Worker 前提で、SW 非対応環境のフォールバックは
                  持たない。ローカルの web/vendor/ は gitignore 済み・
                  参照されない
  shared/         エンジン非依存コア置き場（.kasc ローダー・デコーダー・
                  i18n・QMLスタイルコンパイラを段階的に切出し。web/shared/README.md 参照）
  projects/       同梱プロジェクトデータ（静的配信用。エンジン非依存）
    projects.json          プロジェクト一覧マニフェスト（外部登録分はサーバーがマージ）
    canvas_data/                  （任意）全プロジェクト共有のデータ。`../canvas_data/x` 参照がここに解決
    <id>/                  プロジェクト（id 単位で複数管理。各プロジェクトは `.kasc`+`canvas_data/` の組）
      kasugai_canvas.kasc  プロジェクト設定（外部登録は実ファイル名を登録名で保持）
      canvas_data/                プロジェクト専用データ（.kasc 行の相対参照はこの dir 基準。旧構成名 DATA/ も参照・`/api/files`・ローカル化で読み取り互換）
```

- **エンジン横断コードは `shared/`、エンジン固有コードは各エンジンフォルダに置く**。新規ファイルの置き場はこの基準で判断する
- 認証・公開パスの許可リストは `/cesium/` 起点（`agent/app/main.py` の `_PUBLIC_PATHS`/`_PUBLIC_PREFIXES`・`workers/worker.js` の `PUBLIC_PATHS`/`PUBLIC_PREFIXES`）。新エンジン公開時は同様に更新する
- `/api/plugins`（プラグイン保存/削除）の対象は `web/cesium/plugins.json`・`web/cesium/PLUGIN/`（同梱カタログと `plugin-loader.js` は Cesium 固有。ただし `plugin:` 行のパース（`parseKascPluginSpec`/`parseKascPluginLine` in `shared/kasc.js`）と **.kasc 埋め込み `plugin: id | url=<JS>`** は全エンジン対応 — プレイヤー系は `shared/plugin-storage.js` の `setInspectorPlugins` が差分ロード/停止。クロスオリジンJSはコード確認ダイアログ経由。**ユーザーパネル追加** `registerPanel` とレイヤビュー `bindLayerView`/`renderLayerView` は `web/shared/plugin-panels.js`・`web/shared/layer-view.js` のエンジン非依存機構で、Cesium・maplibre・openlayers・leaflet・navara の `kasugaiApi` に同じ API 面で接続済み。`listLayers()` の各エントリは `options`(.kasc の key=value)を持ち、`api.setLayerOrder(keys)`(指定キー同士の相対順を指定順に・未指定は位置維持・先頭=最前面)も全エンジン対応 — 集約制御の参考実装は `PLUGIN/custom-layer`(site= キーで複数レイヤを1トグル制御)。**IndexedDB ストレージプラグイン**（AI 生成プラグインの草稿・全プロジェクト常駐の内部機構。ユーザー向け設置・配布の標準経路は `url=` の .kasc 埋め込み）も `installStoragePluginSupport` で全エンジン対応）
- `sw-duckdb.js` の Service Worker スコープは登録元ディレクトリ（現状 `/cesium/`）。エンジンごとに登録する
- API・データパスは `/api/*`・`/projects/*`・`/health` のルート起点で書く（`./api/` 等のページ相対はエンジン配下で壊れるため禁止）

## カレント状態ファイル（session-state）ルール

エンジン間を「現在地」（カメラ位置・表示レイヤ・テーマ・ベースマップ・編集中 .kasc）を保って遷移するための共通状態は、**localStorage `kasugai:session-state`（Cesium 規約の正典ドキュメント）** に集約する。読み書き・適用ロジックは **`web/shared/session-state.js` のみ**に置き、各エンジンはこのモジュール経由で必ず従う（自前の状態保存・別キーへの退避は作らない）。詳細仕様は `docs/use/1-10-マルチエンジン.html`「カレント状態ファイル」節。

- **正典は Cesium 規約**（メインエンジンが CesiumJS で、URL ハッシュ・`cam:` 行も同規約のため）。camera は pitch 直下=-90・水平=0、heading 北=0・時計回り、zoom=256pxタイル基準、height=楕円体高(m)
- **命名規則（2段ルール）**: ルート直下の無印フィールドは Cesium 規約正典値のみ。規約・単位の異なる別表現は `x-` プレフィックス（例 `x-zoomNative`）、エンジン固有情報は `engines.<id>` 名前空間へ隔離。拡張は `v` 据え置きでフィールド追加
- **書き込み（変化イベント駆動）**: `session-state` は同期対象ではなくエンジンの内部データそのもの（現在値の正典）。各エンジンは `bindSessionState(engine)` で正典を結び、**状態変化イベント時のみ反映**する（定期採取・ポーリング禁止。検知は DOM input/change・`history.replaceState` フック・`kasugaiApi` メソッド呼出しの3系統＋差分ガードで無変化なら書き込まない）。切替リンク押下時も `snapshotSessionState()` で最新化される
- **適用**: 起動時に `matchSessionState()` を呼び、URL の `project`/`kasc` 完全一致＋TTL 120 秒以内なら遷移セッションとして適用する。**一致するセッションが無い起動＝初期表示は `.kasc` 初期値で描画**し、カレント状態は適用しない
- **適用順序**: `sessionBootView()`（ハッシュ > セッション camera）と `applySessionState()`（vis は完全タイトル→葉名一意の2段照合・theme は select 値のみ・basemap は API 優先+DOM フォールバック）を初回描画へ一度だけ適用する。プロジェクト切替等の2回目以降の描画には適用しない（新プロジェクトの `cam:`/`.kasc` 初期値へ）
- **読み取りは起動時1回のみ（消費1回ガード）**: `matchSessionState()` はモジュール評価時に一度だけ呼び pending 変数へ保持し、初回描画で消費（null 化）する。ファイルは読んでも消えない常駐ドキュメントのため、`loadProject`/`applyProject` 等の再入する関数内で毎回呼ぶと、プロジェクト切替直後（`?project=` 書き替え前）にも一致判定を通り、旧プロジェクトの `inspector`/`vis` を新プロジェクトへ誤適用する
- **新エンジン追加時の要件**: `matchSessionState` → `applySessionState`/`sessionBootView` → `bindSessionState` の3点を組み込めばカレント状態ファイル対応が完了する設計。`kasugaiApi`（`listLayers`/`listBasemaps`/`getViewInfo`/`getInspectorText`）と `#inspector-input`/`#theme-select`/`#basemap-select` の DOM 規約を満たすこと

## レイヤ一覧パネルの統一ルール（全エンジン Cesium 準拠）

- **表示対象**: レイヤ一覧は `session-state` 正典の一覧をそのまま表現する。`doc.layers` ＋ `doc.unsupported` から**設定系の非レイヤ行を除いた全行**を行化する — `NON_LAYER_TYPES`（`cam`/`base`/`theme`/`bookmark`/`cloud`/`plugin`/`yahooappid`/`title` 等）は一覧に出さず、`fly_geojson` はフライパスとして別処理。`NON_LAYER_TYPES` の正典は `shared/kasc.js` の export を使い回すこと
- **並び順**: `.kasc` 出現順（`item._idx`）でソートして Cesium と同一順にする（`doc.layers`/`doc.unsupported` を結合しただけでは順が崩れるため必ず `_idx` ソートを噛ませる）
- **非対応形式はグレーアウト（消さない）**: エンジンがマウントできない**レイヤ型**の行は `unsupported` フラグを付け、チェック無効＋半透明＋ツールチップで一覧に残す。判定は**エンジン能力基準** — `doc.unsupported`（共有コア非対応）でも当該エンジンがマウント可能な型（例: 3dtiles は cesium/players/navara 有効・gsimaps 無効）は有効行のまま。グレー行は `session-state` 正典どおり一覧に残るため、切替先でも同一構成が見える
- **排他グループ（`//`）表記**: Cesium と同一にする — 見出し input を `radio` 化＋ `name` 付与＋section に `exclusive` クラス＋「排他」バッジ。排他ラジオは**選択済みを再クリックすると OFF** にできる（radio は change が発火しないため pointerdown/click ガードで手動 uncheck→change 送出する実装を全エンジンで踏襲すること）

## web/vendor/（上流スナップショット）の改変禁止

- **`web/vendor/` 配下のファイルは一切改変しない**。上流リポジトリのスナップショットであり、正本は常に上流。`web/vendor/` は **git 管理・配布物（run.py の ZIP・NSIS インストーラー）の対象外**（`.gitignore` 済み）で、ローカルにも実体を置かない — 供給は `vendor-proxy-sw.js` が `vendor.json` のピン先（jsdelivr/raw.githubusercontent）から同一オリジン中継する方式に一本化済み（ローカル実体を置いても参照されない）。実体は CDN にも置かない
- 挙動を変えたい場合は vendor 側を直さず、組み込み側（中間層 `web/<engine>/` 等）でフック・差し替え・ラップする（例: gsimaps の Globe 起動は iframe の `window.open` を親側でフックして差し替え）
- 上流側の修正・更新が必要なら上流へ PR するか、`vendor.json` の sha を上げて `python tools/fetch_vendor.py` で再取得する。vendor 実体の手編集・部分的差し替えは禁止
- 例外は fetch_vendor が整合記録用に書き込む `VENDOR.json` のみ（上流ファイルではなく自動生成物）

## AI機能のティア分け（実行環境ごとの能力）

AI機能は「操作の影響範囲」でティアを分ける。**誰でも使える公開環境には、その人のセッション内に閉じる安全な機能だけを提供し、永続化・共有・システムへの影響がある機能はローカル環境に限定する**。

用語: **BYO（Bring Your Own）APIキー** = 各ユーザーが自分で発行した Gemini API キーを使う方式。対義はサーバーキー運用（サーバー側 secret の `GEMINI_API_KEY` を使い訪問者はキー不要）。

キーの保管場所とセキュリティレベル:
- BYO キー → ブラウザ `localStorage`（`googleApiKey`）。平文だが localStorage は「ブラウザプロファイル × オリジン」で分離されるため、**同一デプロイにアクセスする他のユーザーからは読み取れず、サーバーにも送信されない**（`agent.sendKeyLabel` opt-in 時のみ例外）。見えるのは同一 OS アカウント＋同一ブラウザプロファイルの操作者と、ブラウザ拡張・XSS 等の同一 JS 空間のみ — 端末・プロファイルを他者と共有しない運用が前提。キー自体を共有 .kasc やコードに書き込むことは禁止
- Devin APIキー → 同じく `localStorage`（`devinApiKey`）。Devin プロバイダの `/agent`・`/models` リクエストに `X-Devin-Api-Key` ヘッダで同梱され、Devin ブリッジ（bridge/devin.rs）が `devin acp` の `authenticate`（`meta.api_key`）に使う（https/localhost 宛のみ付与・キー変化で acp 再認証）。環境変数 `DEVIN_API_KEY` 経由でも供給可
- サーバーキー → Cloudflare: `wrangler secret put`（暗号化・読み出し不可）/ Cloud Run: Secret Manager 推奨（環境変数でも可）
- ローカル開発の `.dev.vars` → 平文ファイル（gitignore 済み・開発機内限定）

- `static`（静的配信のみ / Cloudflare Pages単体）
  - BYO APIキーでAIチャット・地図操作・`runCode`・`fetchData`(CORS前提)・IndexedDBプラグイン生成が使える
  - ブラウザストレージに閉じるため、訪問者がAIに機能を作らせても他人に影響しない
- `workers`（Cloudflare Pages/Workers 公開環境）
  - `static` に加え、Workers プロキシ経由のAI/fetch（キー隠蔽・レート制限付き）や KV/R2 の共有リソース**読み取り**を許可してよい
  - 共有リソースへの**書き込み**（共有 .kasc・プラグインカタログ等）は認証・承認フローの内側に置く
- `local`（ローカル Rust サーバー）
  - 開発・自己拡張の主戦場。`PLUGIN/` へのプラグイン書き込み・`plugins.json` 更新・ファイル保存・CORS無制限のfetchプロキシ・重い変換処理・QGIS/GDAL連携など高権限機能を許可する
  - 高権限操作（プラグイン公開等）はフロント側で必ず確認ダイアログを挟む

フロントエンドは `GET /api/capabilities`（応答例: `{tier:"local", features:[...]}`）でバックエンドの能力を取得し、ツール定義・UI を出し分ける。バックエンドが無い環境では静的安全機能のみで動作すること。

実装状況: 現在 `local` ティアの `/api/capabilities`・`/api/fetch`・`/api/plugins`・`/api/files`（`projects/<id>/canvas_data/` への書き込み・一覧・削除）・`/api/mcp`（リモート MCP サーバーへの薄い中継プロキシ。BYO トークン転送のみ・`/api/fetch` と同じ SSRF ポリシー）を実装済み。ブラウザ側は File System Access API による canvas_data/ 保存も併存（Chromium系のみ・選択フォルダへ直接書込み）。`workers` ティアは `/api/capabilities`（`{tier:"workers"}`）・`/health`・`/api/gemini`・`/api/mcp`（`functions/api/mcp.js`。リモート MCP 中継・BYO トークン転送のみ・https 限定・`MCP_ALLOWED_HOSTS` で接続先制限可）を実装済み（`functions/api/gemini.js`。内蔵AI向けの薄いキー隠蔽プロキシ — ブラウザの generateContent リクエストに `GEMINI_API_KEY` secret を注入して転送するだけで、推論ループ・地図操作はブラウザ側に留まる。`GEMINI_MODELS` で許可モデル制限・`ANTIGRAVITY_RATE_LIMIT`（KV バインド時）対応。Pages Functions でも同パスで動く）。サーバーサイドエージェントは廃止 — 内蔵AI（ブラウザ）が本体であり、外部エージェントを繋ぐ場合はフロントのエージェント窓口から外部実装のURLを接続する構成（本リポジトリにサーバー側実装は同梱しない）。汎用 fetch プロキシ・共有書き込み、QGIS/GDAL 連携は設計方針のみで未実装。Cloud Run 側は `agent/` の FastAPI サービス1つで `web/` 静的配信・認証・GCS 保存・`POST /api/gemini`（Cloudflare 側と同一の内蔵AI向けキー隠蔽プロキシ・`GEMINI_API_KEY` 設定時）・`POST /api/mcp`（同型のリモート MCP 中継・private/loopback への接続は拒否）を提供する（`GET /api/capabilities` は `{tier:"cloudrun", features:["auth","kascWrite","dataStore","aiProxy"?]}` を返す。Cloud Run デプロイは `agent/Dockerfile`・コンテキストはリポジトリ直下・手順は `agent/README.md`。起動制御は `KASUGAI_AUTH_MODE` で `5`（認証のみ・トークン保護の `/api/auth`・`/api/kasc`・`/api/data`＋GCS/`gs://`）・`6`（全ゲート・Cookie）・`7`（IAP）を実装済みで `web/auth-methods.json` の control 値と対応（設計は `agent/AUTH_MODES.md`、フロントは `serverKasc` フラグで保存可否判定）。長時間ループ・SSE は未実装）。外部エージェント呼び出し（管理 → AI → チャット でプロバイダ「外部エージェント」を選びブリッジ欄にエンドポイントURLを設定し、チャット入力を POST `{message,project,camera,layers,history,tools,apiKey?}` → 応答 `{reply,actions:[{name,args}]}` の actions をチャットツールとして実行）はブラウザ側で実装済み — 外部実装の差込口として残置。`tools` は公開中ツールの functionDeclarations 宣言で、エージェント側がツール登録に使う（`server/src/bridge/copilot.rs` が参照実装 — copilot CLI の stdio 接続で Copilot を利用。Copilot に直接呼べる公開APIは無いためローカルブリッジ経由が正規ルート）。ブリッジハブは常駐の `bridge-hub.exe`（`server/src/bin/bridge-hub.rs`・`server/src/bridge/` 同一実装）に一本化し、アプリ版・ブラウザ WebGIS とも 127.0.0.1:8511 の1本を共有する（アプリの内蔵ハブは廃止。アプリ起動時に 8512/8513 の旧ブリッジを掃除し、8511 のハブ未応答ならインストール済み `bridge-hub.exe` を `BRIDGE_HUB_PORT=8511` で自動起動する。未インストールならフロントの自己インストール導線が案内）。ハブは `/agent`・`/models` のリクエストを `provider` フィールド／クエリで振り分け、**各プロバイダは必要時に外部 CLI を子プロセス起動するアプリ内実装**（copilot=`copilot --server --stdio`＋github-copilot-sdk 外部ストリーム接続・devin=`devin acp` ACP・antigravity=`agy` headless。Node.js 不要・旧 `*-bridge/`・`bridge-hub/server.mjs` の Node 実装は撤去済み。ブラウザ WebGIS 向けの配布物 `bridge-hub.zip` も Rust 製 `bridge-hub.exe`（`server/src/bin/bridge-hub.rs`・同一 `server/src/bridge/` 実装）で、`bridge-hub/` には起動スクリプトと README のみ残る））。capabilities からのブリッジ通知は廃止し、フロントは 8511 の `/health` が `hub:true` を返すかでハブを検出する（`KASUGAI_NO_COPILOT_BRIDGE`・`KASUGAI_NO_DEVIN_BRIDGE`・`KASUGAI_NO_ANTIGRAVITY_BRIDGE` でプロバイダごとに無効化可能）。各プロバイダ選択肢は同一 PC のハブ検出（`hub:true`・8511）がある環境でのみ表示する。`bridge/copilot.rs` は GitHub Copilot CLI の stdio サーバーを SDK 経由で駆動（要 Copilot 契約・CLI インストール済み or `COPILOT_CLI_PATH`）、`bridge/devin.rs` は Devin CLI の ACP（`devin acp`、stdio NDJSON-RPC。認証は各ユーザー自身の Devin アカウント — ブラウザ PKCE または `DEVIN_API_KEY`）、`bridge/antigravity.rs` は Antigravity CLI（`agy`）の headless 実行（`--output-format stream-json`・stdin へ `{"event":"user"}` 形式で送信）を駆動する。devin/antigravity の地図ツールはハブの HTTP Streamable MCP エンドポイント（`/mcp`・`/mcp/<project>`）経由でエージェントに公開し（antigravity は `agy mcp add` で `kasugai` サーバーをグローバル登録・`permissions.allow` に `mcp(kasugai/*)` を追加）、ツール呼び出しはキューイングして actions として返す（実行はブラウザ側）。antigravity の会話はプロジェクト単位で `--conversation` により継続される。認証は各ユーザー自身の Google アカウントでの agy ログイン。内蔵AIはプロバイダ切替式で、Gemini（BYO/`/api/gemini`）に加え OpenAI互換（`openaiApiKey`/`openaiBaseUrl`/`openaiModel`。GitHub Models・OpenAI・Ollama等の chat/completions 互換）を選択可能。外部エージェントが返す actions も同じ実行経路のため、破壊的ツール（`savePlugin`/`publishPlugin`/`deleteDataFile` 等）はフロント側の既存確認ダイアログで保護される。さらに `local` ティアではリモートコマンド中継 `/api/command` を実装済み — 外部プロセス（Devin Desktop 等のローカルエージェント）が `POST /api/command` で `{name,args}`（または `{commands:[...]}`）を投入すると、ブラウザが `GET /api/command?since=<id>&wait=<秒>` のロングポーリングで受信して `executeChatTool` と同じ経路で実行し、結果を `POST /api/command/results` で返す。外部は `GET /api/command/results?since=<id>&wait=<秒>` で回収する。capabilities は feature `remoteCommand` を通知し、ブラウザは起動時の初回ポーリングで `latest` に同期するためページ読込前の滞留コマンドは実行されない。確認ダイアログ付きの破壊的ツールも同様に保護される。**ツールの整備は双方で行うこと**: 利用可能なコマンド名・引数の正本はチャットツール宣言（`activeChatTools` の functionDeclarations）と実行実装（`executeChatTool`）の両方であり、Gemini function calling・外部エージェント actions・リモートコマンド経路はいずれもこの同一実装を共有する。ツールを追加・変更する際は必ず宣言と実行実装をセットで更新し、どの経路から呼ばれても同じ動作になるよう保つこと（経路ごとの個別対応表は持たない）。

### エージェント連携経路（2方向）

```
【外部エージェント → ブラウザ】（外から操る）
  MCP クライアント ─POST /mcp/<project>─→ Canvas :8510 ─→ ブラウザが同一オリジン long-poll
    (ユーザーが共有ON)                    /mcp/browser/actions       ↓ executeChatTool
                                                    ↑ /mcp/browser/results
  静的/CDN 版は Canvas サーバーが無いため、MCP クライアント → bridge-hub :8511 を使う
  Devin Desktop / Copilot CLI / curl ─POST /api/command─→ アプリ本体 :8510 (local tier)
                                                  ↓ executeChatTool

【ブラウザ → エージェント】（チャットから使う）…… I/F共通・ハブが各CLIを遅延起動
  Canvas チャット ─POST /agent {provider,message,tools,...}→ bridge-hub (8511)
       ├─ copilot     → copilot CLI (stdio・github-copilot-sdk) → Copilot
       ├─ devin       → devin acp (ACP)                        → Devin
       └─ antigravity → agy (stream-json +MCP)                 → Antigravity
```

- **直接MCP（外部MCPクライアント→Canvas）**: ブラウザが `activeChatTools` を公開する。ローカルアプリ版では既定で ON（ページセッション内で OFF 可能）とし、Canvas 本体（8510）の `/mcp/<project>` と同一オリジン `/mcp/browser/*` を使い、ブラウザの Local Network Access 許可や bridge-hub に依存しない。静的/CDN 版は起動時の Local Network Access プロンプトを避けるため明示 ON を既定とし、bridge-hub（8511）を使う。MCP tools/call はブラウザへ配送し、`executeChatTool` の実結果を MCP 応答へ返す。URL の project は共有開始時のセッション識別子で、`switchProject` 後も接続を維持する。共有OFFまたはページ終了でセッションを解除/失効させる。ツールは実行環境の capabilities で絞り、破壊的操作の確認ダイアログを維持する。登録・poll/result API は信頼済み Canvas Origin のみ許可し、ローカル MCP は loopback のみで待受ける。`activeChatTools` に統合済みの外部 MCP（QGIS Live 等）は接続中の宣言だけ共有され、書き込み系は `mcpAllowWrite` ゲートに従う。`savePlugin` は確認後にブラウザー内へ保存・有効化、`publishPlugin` は全利用者向けの `PLUGIN/` 配布となるため個別の最終確認を維持する

- **外向き（エージェント→ブラウザ）**: `/api/command`（local ティアのみ・capabilities feature `remoteCommand`）はエージェント中立の中継キュー。MCP で直接接続する場合、local ティアは Canvas 本体 `/mcp/<project>`、静的/CDN は bridge-hub `/mcp/<project>` を使い、共有ON時にブラウザがツール登録・実行結果往復を担当する。両経路とも `executeChatTool` と確認ダイアログを共有する
- **内向き（ブラウザ→エージェント）**: プロトコルは共通（POST /agent → `{reply,actions:[{name,args}]}`）だが、エージェント固有の呼び出し部は `server/src/bridge/` のプロバイダ別実装（copilot.rs・devin.rs・antigravity.rs）。ハブは `bridge-hub.exe`（`server/src/bin/bridge-hub.rs`・bridge-hub.zip 配布・アプリ・CDN 共通の1本・8511）がプロバイダを振り分ける。新規エージェントはこのプロトコルに合うプロバイダ実装を `bridge/` に1本追加し、mod.rs の `PROVIDERS` に登録する形で接続する
- **チャットプロバイダのタグ分類は3系統で統一**（qgis_live_harness geo_driver と同じ規則。新規プロバイダはいずれかに合わせる）:
  - `【API】` — ブラウザが LLM API を直叩きしツールループを Canvas 側で回す（gemini/openai互換/sakura/anthropic/azure/copilotapi=GitHub Copilot 直接API）
  - `【ACP】` — ハブがエージェント CLI を持続セッションで駆動しツールはエージェント側が持つ（copilot=Copilot SDK stdio セッション、devin=`devin acp`、acp=`KASUGAI_ACP_COMMAND` で指定する任意の ACP CLI＝カスタムエージェント）
  - `【ブリッジ】` — 仲介・委譲層を挟む経路（antigravity=agy 単発起動、agent=任意 HTTP エンドポイントへの委譲）
  - 委譲は【API】プロバイダのツールからも可能: `delegateTask`（local: ツール）が hub `/agent` に `{provider,message}` を投げて結果を返す。QGIS geo_driver の【ブリッジ】委譲プロバイダに相当
- 両方向ともブラウザ側の実行は `executeChatTool` 一本に集約され、ツール正本は `activeChatTools`（宣言）+ `executeChatTool`（実装）。Gemini function calling・外部エージェント actions・リモートコマンドは全て同じツール群を共有する（**ツール追加・変更時は宣言と実装をセットで更新すること**）

プラグインの昇格ルート: AI生成プラグインはまず IndexedDB（ブラウザローカル草稿）に保存 → `.kasp` でエクスポート可 → レビュー後にローカル版で `PLUGIN/` へ公開。これにより開発と公開、公開と非公開を分離する。

## API 方針

- フロントエンドは静的ファイル（`web/`）のみで動作する前提で実装する
- Rust サーバーは原則として静的ファイル配信のみとし、独自 API は追加しない
- ただし以下はこの制限から除く:
  - バージョンアップ関連の API (`/api/update/*`)、アプリ終了用の `/api/shutdown`、起動確認用の `/health`
  - **ローカル開発向けの高権限 API**: `/api/capabilities`（能力通知）、`/api/fetch`（CORSプロキシ）、`/api/mcp`（リモート MCP 中継。`/api/fetch` と同じ SSRF ポリシー）、`/mcp`・`/mcp/{project}`・`/mcp/browser/*`（Canvas 本体内の直接 MCP server。local/loopback 限定、Canvas Origin 許可とユーザー明示の共有ONを必須とする）、`/api/reinfolib`（不動産情報ライブラリ API 中継。`https://www.reinfolib.mlit.go.jp/ex-api/external/` 配下限定・`Ocp-Apim-Subscription-Key` はクライアント BYO ヘッダまたは環境変数 `REINFOLIB_API_KEY` を注入）、`/api/plugins`（PLUGIN/ へのプラグイン書き込み・削除）、`/api/files`（`projects/<id>/canvas_data/` へのファイル書き込み・一覧・削除）、`/api/local-file`（.kasc 内の Windows 絶対パス・UNC・file: URL、および登録情報から原本フォルダが分かる外部プロジェクトのルート外相対パスを親ディレクトリ基準で配信する読み取り専用 API。GIS データ系拡張子限定・Range 対応・CORS はホスト版エンジン/ループバックのみで Origin null は拒否）。これらはローカルサーバー（127.0.0.1）前提の機能であり、公開環境（Pages/Workers）では無制限の書き込み・fetchを無認証で提供してはならない。Canvas 本体と bridge-hub の MCP 登録・poll/result API は信頼済み Canvas Origin のみ許可する
  - `/api/fetch` は SSRF 対策としてプライベート/ループバック/リンクローカル等への接続を既定で拒否する（ホスト名は名前解決してIPで判定）。LAN内データソースは exe 隣の `kasugai_canvas.fetch.json` に `{"allow":["192.168.0.0/16","my.server.local","127.0.0.1"]}` のように許可リスト（ホスト名・個別IP・IPv4 CIDR）を書いて有効化する。`/api/mcp` も同じ判定を使う
- 地図タイル・検索等の外部 API へのアクセスは、ブラウザから直接呼ぶか、CORS 対応を前提とする

## プロジェクト構造（標準・外部・共有データ）

- **システム本体**は `kasugai_canvas.exe` + `web/` の2つ。プロジェクトは `projects/<id>/`（`kasugai_canvas.kasc` + `project.json` + `canvas_data/`）で複数管理。プロジェクト一覧は `projects/projects.json`、フロントは `./projects/<id>/kasugai_canvas.kasc` を読む
- **`?kasc=<url>` 直読みモード（単独WEB配信）**: 全エンジンは `/<engine>/?kasc=<.kascのURL>` で任意 URL の .kasc を直接読める。`canvas_data/` 等の相対参照は .kasc のある URL 基準で解決され `projects/` 構造は不要 — `.kasc`+`canvas_data/`+起動 HTML のフォルダと `web/` の中身を同じ静的サーバーへ置くだけでサーバレス配信になる（登録 API 不要）。geo_webview のエクスポートは `<engine>.html`（自動探索 + `CANVAS_BASE` 上書き可）と `index.html`（リンク一覧）を .kasc と同じ場所に出力する。`?kasc` と `?project` は排他（実プロジェクト選択で kasc モード解除）。共有 `..` 参照はブラウザの URL 正規化で祖先へそのまま解決（`@parent` 非対応の静的経路のため）。ランチャーを `file://` で開いた場合は起動中のローカルサーバーへ `POST /api/projects/register` で登録して `?project=` 起動する（`local_api_cors` が `/api/*`・`/health` にのみ `ACAO:*` を付与 — 外部オリジンから localhost API が読める点は留意）。別経路として **`?kasc=local`**（leaflet/maplibre/openlayers のみ）は File System Access API で選択したローカルフォルダの `.kasc`+`canvas_data/` を `localfs:///` 疑似URL + fetch シム（`shared/localfs.js`）で読む — ホスト版エンジンがローカルフォルダを直接開ける（CDN ライブラリと同じ「アプリはホスト・データはローカル」の構造）。フォルダハンドルは IndexedDB 永続化。Chromium 限定・フォルダ外参照不可・ローカルXYZタイルは未対応。cesium は Resource/XHR 層のため対象外
- **外部プロジェクト**（ローカルサーバー版のみ）: `.kasc` ファイルの関連付け起動・`POST /api/projects/register` で、インストール外の任意フォルダをプロジェクト化する。登録は exe 隣の `kasugai_canvas.projects.json` に永続化され、`GET /projects/projects.json` で静的定義にマージ（`external:true` 付き）して返す。`GET /projects/<id>/*` は登録フォルダから配信し、`kasugai_canvas.kasc` 要求は登録した実ファイル名にマップ（ファイル名は自由）。納品フォルダ（`.kasc` + `canvas_data/`）をそのまま開ける設計。`DELETE /api/projects/{id}` で登録解除
- **共有データ（`..` 参照・階層スコープ）**: 相対URLの `..` はプロジェクトフォルダの1階層上を指し、祖先に `projects.json`（プロジェクト群マニフェスト）を持つフォルダが連続する限り追加で1階層ずつ上に出られる（群 → ワークスペースルート）。通常プロジェクトは `../canvas_data/x` がブラウザのURL正規化で `projects/canvas_data/`（全プロジェクト共有）に解決される。外部プロジェクトは `..` をマーカー `@parent` に置き換えて送信し、サーバーが登録フォルダの祖先基準で解決する（WHATWG のURL正規化は `%2E%2E` も畳むため、`..` をそのまま送る方法は存在しない点に注意）。マニフェストが無い構造での通常配信は1階層上まで。ただしローカルアプリで外部プロジェクト登録の実フォルダが分かる場合は、ルート外へ出る相対パスを `/api/local-file` 経由で原本へ解決する（geo_webview qgis-native の QGIS プロジェクト基準参照用。ブラウザ単体/静的配信では不可）。納品推奨構造: `納品/{canvas_data, ProjectsA/{projects.json, P1,P2}, ProjectsB/{projects.json, P3}}`（`canvas_data/`=プロジェクト専用、`../`=群内共有、`../../`=全群共有）。通常プロジェクトへの `..` 到達・`/api/files` の canvas_data/ 書き込みでの `..` は従来通り拒否
- **群マニフェストによる一括登録**: `.kasc` 登録時に親フォルダの `projects.json` を検出した場合、マニフェストのエントリ `{id,title,dir?,kasc?}`（dir 省略=id 名のサブフォルダ、kasc 省略=フォルダ内の最初の .kasc）に従い群内の全プロジェクトをまとめて登録する。`/api/projects/register` の応答 `registered` に全 id が返る。冪等（同じ dir+kasc は既存ID再利用）。群メンバー側からの再帰的な群展開はしない（ネストした群はその .kasc を直接開いた時のみ展開）
- `/api/files`・`/api/cloud/localize` 等のプロジェクト系 API は `resolve_project_dir` で標準・外部を透過的に解決する
- **納品用ローカル化の出力**: `POST /api/cloud/localize {project,scope}` は元プロジェクトを変更せず、兄弟に `<dir名>_local/` ワークスペース（群マニフェスト `projects.json` + プロジェクト複製 + `canvas_data/`）を毎回作り直す。`scope` は `shared`（既定、`_local/canvas_data/`・`../canvas_data` 参照）または `project`（`_local/<dir>/canvas_data/`・`canvas_data` 参照）。複製元のローカル canvas_data/・親の共有 canvas_data/ は `canvas_data/local/` に集約し、既存参照は `canvas_data/local/x`・`../canvas_data/local/x` に書き換える（生成物 http/・cloud/ と混在させない）。HTTP(S)の保存先は `http/` に統一し、クラウドは `cloud/<取得元ハッシュ>/`。`3dtiles:` 行のリモート URL は `tileset.json` から `content.uri`/`contents[].uri` を辿りツリーごと `http/3dtiles/<name>/` に取得する（対応は `http/_sources.json`）。`xyz:` 行のリモート `{z}/{x}/{y}` テンプレートはタイル本体を取得せず受け皿 `http/xyz/<name>/` のみ生成して参照をローカルテンプレートに書き換え（タイルはユーザーが配置。`base:` は対象外）（ルート外参照は `_ext/` に集めて参照元 JSON を書き換え。ベースマップ相当のサービス= `tile.googleapis.com`・`assets.cesium.com`・`api.cesium.com`、および implicit tiling は対象外で URL を残す。上限は1タイルセット 10,000 ファイル）。出典一覧・既存ファイルを照合して同名衝突を回避し、処理を直列化する。通常の `/api/files` 保存は従来通り専用canvas_data内のみ。
- **納品データと内部IDの分離**: SQLを含むローカル化参照は `../canvas_data/http/...` または `canvas_data/http/...` の相対パスで保存。SQLのファイル参照は描画・属性検索時に `resolveProjectSql` で解決する。画面・API用内部IDは維持するが納品ファイルへ埋め込まない。群マニフェストは `dir` 指定時に `id` 省略可能。群を先に登録して起動対象にもマニフェストの表示名を適用する。
- ローカル化の回帰テストは `cargo test --bin kasugai_canvas localize_tests`。保存先・再実行時衝突・SQL相対出力・群登録を含む。

## データ形式方針

CesiumJS ネイティブ非対応の形式は、**「ブラウザ側でデコード → GeoJSON へ正規化 → 既存のベクター描画経路（`GeoJsonDataSource`）に流す」**を基本ルールとする。これによりレイヤ一覧・表示切替・フォーカス・ベクトル検索・属性パネルが新形式でも自動的に機能する。

**推奨形式（`flatgeobuf:`/`geoparquet:`/`geojson:`）の回帰検証は `vector-formats` スキル（`C:\devin\.devin\skills\vector-formats`）に集約**。ベクター形式関連のコード・オプション・デコーダを変更したら必ず `node web/verify/results/probe-rec-formats.mjs`（自己完結・アプリサーバ不要）を実行する。

**全検証スキルの体系・発動マトリクス・統合実行手順の正本は `canvas-verify` スキル（`C:\devin\.devin\skills\canvas-verify\SKILL.md`）**。52本ある engine-*/qml-*/verify 系スキルの分類・変更箇所→発動スキル対応表・実機検証ルール・レポート形式はそこを参照（新スキル追加時は同書の §2/§4 も更新する）。

### QGIS 側との仕様同期（必須）

`.kasc` 行形式・オプション(`opts`)、`NON_LAYER_TYPES`、エンジン別対応、QML 再現スコープを本リポジトリで拡張・変更した場合は、**QGIS 側の対応物にも連携して反映する**。対象は `C:\devin\qgis_live_harness\qgis-plugin\geo_webview\` の:

- `kasc_import.py` — `.kasc` パース(`_LAYER_TYPES`/`_META_TYPES`/オプション解釈)と QGIS 取り込み。新しい行タイプ・opts はここにも実装するか、未対応として明示警告する
- `kasugai_export.py` — `.kasc` 行生成(送出側)。Canvas が新オプションを読めるなら送出も検討
- `skills/webgis-convert.md` / `skills/webgis-import.md` — AI 手順書の形式選定表・オプション・エンジン別対応の記述を更新
- `CHANGELOG.md` + `metadata.txt` + `verify/features.json` — 変更記録と検証結果の同期

逆方向(geo_webview 側の .kasc 解釈変更)も同様に `shared/kasc.js` との整合を確認すること。

### 経路の分類

- **ネイティブ経路**: `3dtiles:` / `geojson:` / `xyz:` など CesiumJS が直接読める形式
- **ラスタ経路**: `geotiff:` / `cog:` / `tiff:`（実装済み・Cesium のみ。**`web/cesium/geotiff-layer.js`** に集約。geotiff.js を CDN から遅延ロードしてブラウザ内デコード。`mode=auto`（既定）は EPSG:4326/3857 の軸平行ラスタをカスタム ImageryProvider でタイル分割描画（COG オーバービュー+Range Request のズーム連動部分読み・XYZ と同一 imagery スタックに .kasc 順で挿入）、それ以外は単一キャンバスの地表クランプ entity（`image:` と同じ経路・地形/3D Tiles ドレープ可・回転画像は4隅再投影 quad）。非4326/3857 の CRS は proj4+epsg.io 定義で四隅を再投影。`band=`/`bands=`・`maxsize=`・`resample=`・`proxy=on`・`opacity=`、ジオリファレンス無しは `bbox=`/`corners=` で配置。非uint8 ラスタは min-max 正規化、GDAL nodata は透明化。**QGIS ラスタレンダラ再現（#52）**: `colormap=名前|#hex,…|値:#hex,…`（疑似カラー・viridis/magma/inferno/plasma/cividis/turbo/terrain/spectral/rdbu/gray）・`colormap-invert=on`・`hillshade=az,el,z`（Horn 法陰影・colormap 併用で段彩陰影）・`stretch=minmax`・`min=`/`max=`（明示値域）・`nodata=`（透過値上書き）。値域は最粗オーバービューから統計推定してタイル間の色ブレを防ぐ。他エンジンでは未対応表示）
- **GeoJSON 正規化経路**: 非対応形式をデコーダーで GeoJSON 化して同じ DataSource 経路に乗せる。デコーダーは `web/cesium/app.js` の **`vectorDecoders` レジストリ**（type→`async (item) => GeoJSON` の Map）に登録する
  - 実装済み: `geoparquet:`（`loadGeoParquetAsGeoJson()`。hyparquet を CDN から遅延ロード、WKB/ネイティブ GEOMETRY 型の両方を GeoJSON ジオメトリに変換。**常に全件読み込み**で絞り込みは持たない。「Parquet をそのまま置くだけで表示」の利便性重視の経路で、中規模までが目安）
  - 実装済み: `flatgeobuf:` / `fgb:`（`loadFlatGeobufLayerAsGeoJson()` → `shared/vector-load.js` の `loadFlatGeobuf(url, bounds)`。flatgeobuf 公式 JS リーダーの geojson サブモジュールを CDN から遅延ロード。**`bbox=auto` が既定 ON**(gpkg: と同じ・`bbox=off` で全件読み込み系に戻る): `deserialize(url, {rect})` に URL 文字列と表示範囲を渡し、空間インデックス+HTTP Range で範囲内の地物だけを読むクエリ系(カメラ移動で再クエリ)。索引なしファイル・Range 非対応サーバーは全件へフォールバックし `_fgbRanged=false` で以降の再クエリを停止。`bbox=off` 時は従来どおりレスポンスボディの ReadableStream を逐次 GeoJSON Feature 化(全件読み込み・全件バッファリングしない)。`where=` は where-eval クライアント評価・属性一覧は `queryFgbAttributeRows()` の bbox=off 全件読み込み) クエリ系扱い(`query: item => !!item.bboxAuto`)
  - 実装済み: `gpkg:` / `geopackage:`（`loadGeoPackageAsGeoJson()` → **`web/cesium/gpkg-worker.js`** の module Worker に委譲。sql.js(SQLite WASM)を Worker 内で CDN から遅延ロードし、GPKG を SQLite として直接開く。fetch・DB 展開・WKB デコードが別スレッドで走るため大量地物でも地図操作をブロックしない。開いた DB は Worker が url キーで保持し、再クエリは再ダウンロード無しで走る。GPkgBinary ヘッダを剥がして WKB→GeoJSON ジオメトリに変換。`table=` で複数地物テーブルから対象を選択可。**絞り込みオプション**: `where=`（SQLite 式）/`limit=`/`columns=`（属性列プルーニング）/`bbox=auto`（**sql.js のビルドには rtree モジュールが無い**ため、各行の GPkgBinary ヘッダ内エンベロープを読んで JS で表示範囲判定し、範囲外地物の WKB デコードをスキップ。`camera.moveEnd`/`camera.changed` で再クエリ）。**`bbox=auto` は既定 ON**（`bbox=off` で明示解除すると全件読み込み系に戻る）。クエリ系扱い（`query` が item 判定関数。`isQueryDecoder()` が全使用箇所で評価）となり、⏷フィルター編集・検索索引からの除外・属性一覧の全件クエリ（`queryGpkgAttributeRows()`。行位置は GPkgBinary エンベロープの中心。エンベロープ非保持の地物は WKB デコードした座標範囲の中心にフォールバック）が有効になる。QGIS が「データベースに保存」する `layer_styles` テーブルの QML を読み取り `useAsDefault` を優先して `item.qmlStyle` に適用（`style=` 明示指定が優先）。**DuckDB spatial の `ST_Read` は非COI環境でスレッド生成に失敗しリモート URL も読めないため GPKG には使わない**。`duckdb:` で `.gpkg` 拡張子または `format=gpkg` を指定した場合も同関数へ振り分け（`isGpkgBackedItem()` で判定し属性一覧も同経路）。ファイル全体を初回ダウンロードするため超大規模 GPKG は不向き）
  - 実装済み: `duckdb:` / `sql:`（`loadDuckDbLayerAsGeoJson()` / `loadDuckDbQueryAsGeoJson()`。DuckDB-WASM を CDN から遅延ロードし、SQL で絞り込んでから GeoJSON 化。`duckdb:` はファイル+`where=`/`limit=`/`geom=`/`lon=`・`lat=`/`format=`/`columns=`（属性列プルーニング）/`covering=`（xmin,xmax,ymin,ymax 列名）/`bbox=auto`（**既定 ON**。`bbox=off` で常時全件描画に解除）/`render=`/`proxy=on`（ローカルサーバーの `/api/fetch` 経由取得。Range/HEAD 転送対応・`fetchRange` 能力があるバックエンドでのみ有効。CORS 回避用の opt-in）の宣言的指定。ジオメトリは WKB バイナリで受領し、`bbox=auto` 時は GeoParquet 1.1 `covering` bbox 列への範囲述語を優先して row group 統計スキップを効かせる。`sql:` は任意の SELECT 文（`:bbox` プレースホルダで表示範囲連動・末尾 `| off` / `| render=entity` / `| render=primitive` / `| attr=出典` をオプションとして末尾から順に解釈。`attr=` の値に `|` は含められない）。spatial 拡張があれば WKT・ST_Read・空間述語も利用可、無くても WKB/GeoJSON テキストと lon/lat ポイント化は動作する）
    - **設計方針: 「検索は常に全件検索・表示はバッファの表示範囲のみ」**。クエリ系レイヤーはベクター検索パネル（読み込み済み GeoJSON/entity の索引）の対象外で、検索はファイル全件を対象とする SQL フィルター(⏷)に一本化する。属性値一覧ウィジェットにもクエリ系レイヤーは選択肢として出る（選択肢は索引ではなくレイヤー一覧から直接構築）し、一覧内容は `queryDuckDbAttributeRows()` が DuckDB に直接クエリして全件対象（bbox 非適用・`where=` 適用・位置は `ST_Centroid` または lon/lat 列）で取得する。`bbox=auto`+`where=` 併用時は `where=` のみの `COUNT(*)` を併走し「検索ヒット全 N 件 / 表示範囲内 M 件」をコンソールに出す。描画は既定で entity（`GeoJsonDataSource`・地形ドレープ可）で、`render=primitive` で `GeoJsonPrimitive` バッチ描画（entity 非経由・大量地物向け）に opt-in 可能。**注意**: `GeoJsonPrimitive` は `CLAMP_TO_*` 時に `scene.vectorProvider`（地形タイル焼き込み）へ回され `scene.pick` で拾えなくなるため、primitive 描画は常に `HeightReference.NONE`（ドレープ非対応。地形ありで埋まるため既定は entity としている）
  - **スタイル `style=` は全ベクター系行タイプで共通**: `style=QMLファイルURL` で QGIS レイヤースタイル(.qml・QGIS4以降対象)を適用する。パース・式評価・シンボル/ラベル/パターン生成は **`web/shared/qml-style.js`** に集約し、2D エンジン向け変換は **`web/shared/qml-2d.js`**（`bakeQmlLabels`/`olQmlStyleFunction`/`qmlLabelElement`/`maplibreApplyQml`）、Cesium 適用は **`web/cesium/qml-render.js`**。`loadQmlStyle`(URL) / `compileQmlStyle`(テキスト) → `applyQmlStyleToDataSource`(entity) / `applyQmlStyleToPrimitive`(primitive・BufferMaterial を featureId 単位で適用) で両描画経路に乗せる。スタイルは共有 GeoJSON キャッシュを汚さないよう entity/primitive に直接適用する。QML 取得・コンパイルは `ensureQmlStyle()` が `qmlStyleCache`(URL キー・applyInspector で破棄)で遅延実行し、非表示レイヤーは読まない。レンダラがシンボルを返さない feature は非表示(QGIS 準拠)
  - **QML 再現スコープ（2026-11-07 拡張）**: ラベルは `<text-style>`（fontWeight/namedStyle/下線/取り消し線/字間/行間/大文字化/縦書き）・`<text-buffer>`・`<background>`（角丸含む）・`<shadow>`・`<placement>`（モード/quadOffset/dist/offset/rotation/repeat/centroidInside/predefinedPositionOrder/offsetType）・`<rendering>`（縮尺/minFeatureSize/maxNumLabels/priority/zIndex/obstacle/displayAll/upsidedown/折返し/方向記号/数値フォーマット/**overlapMode**=3.44+重なりモード）・`<dd_properties>`（Show/Size/Color/Rotation/Position 等）・`<callout>`・`<substitutions>`（useSubstitutions スイッチ込み）を正規化 spec にパース。**衝突回避は全4エンジンで実装済**: MapLibre=`text-allow-overlap`、OL=`declutter`、Cesium=自前画面投影 declutter(`declutterAllLabels`/`installLabelDeclutter`、ds._qmlLabels 蓄積・カメラ停止時に横断判定・順位付き位置へ再配置)、Leaflet=DOM 矩形衝突判定。シンボル側は `blend_mode`→canvas composite、`<effects>`(blur/dropShadow/glow/innerGlow/colourize/transform)パイプライン、SimpleLine join/cap/offset、`heatmapRenderer`(OL Heatmap/MapLibre heatmap/Leaflet heat/Cesium heatmap.js+フォールバック点)、`pointCluster`(OL Cluster/MapLibre cluster/Cesium ds.clustering/Leaflet markercluster)、MarkerLine/HashLine=OL(`decorToOlStyles`)・Cesium(補助エンティティ)・MapLibre(`symbol-placement:line`+`icon-image`)で形状再現、ArrowLine=OL・Cesium、RasterLine=MapLibre(`line-pattern`)、invertedPolygonRenderer=世界矩形−地物穴マスク(4エンジン+Navara)。MapUnit/MetersInMapUnits サイズ=Cesium でカメラ距離連動 scaleByDistance 相当(`installMapUnitScaler`)、Navara=billboard 画像・FeatureEvaluator 地物別スタイル・extrudedHeight。25dRenderer=compiled.d25 を fill-extrusion(MapLibre)/extrudedHeight(Cesium 非ドレープ/Navara)へ。**残近似**: GeometryGenerator・ラベルマスク(不透明背景近似)・mergeLines・HTML 書式・Leaflet/Navara の装飾ライン形状・primitive 経路のラベル → すべて warnings で明示。変更時は docs/qgis.html と v7.html の対応表も更新する
  - クエリ系形式（`query` フラグ）は再クエリ対応: レイヤー一覧の ⏷ ボタンで WHERE 式/クエリを対話的に変更（`editLayerQueryFilter` → `reloadVectorLayer` で DataSource 差替え・`.kasc` 行にも反映）、`bbox=auto`/`:bbox` は `camera.moveEnd`/`camera.changed` デバウンスで表示範囲を再クエリする（`refreshViewportLayers`）。`query` は真値（常にクエリ系）または item 判定関数（条件付きクエリ系）を取り、判定は `isQueryDecoder()` に集約。gpkg:/duckdb: は `bbox=auto` が既定 ON のため通常クエリ系になる（`bbox=off` 明示の gpkg: のみ全件読み込み系としてキャッシュ・検索索引の対象のまま）
  - **描画方式 `render=` は全ベクター系行タイプで共通**: `geojson:`/`layer:`/`geoparquet:`/`flatgeobuf:`/`duckdb:`/`sql:` すべてで `render=primitive|entity` を指定できる（既定 entity。primitive は `GeoJsonPrimitive.fromGeoJson`+`HeightReference.NONE` のピック可能なバッチ描画）。レイヤー行の明示指定は設定タブの「ベクター高速ドレープ」グローバル設定より優先され、`render=entity` で個別に entity へ逃がせる。高速ドレープ ON 時は全件読み込み系が `GeoJsonPrimitive`+`CLAMP_*` で描画される（ピック対象外だがベクター検索は保持した GeoJSON から索引されるため利用可。クエリ系は `render=` で個別管理するため対象外）
  - **ベクター描画件数上限（`#vector-entity-limit`・既定 20000・0/空欄/不正値=無制限）**: entity 描画ベクターの**合計**件数バジェット（フリーズ防止の安全弁）。`refreshLayers` で描画順に残枠を減算し、entity 構築前に `features` を切り捨てる（`limitGeoJsonFeatures`。`vectorSourceCache` の共有ソースは浅いコピーで非破壊のため上限解除で全件復帰）。primitive 経路は entity コストを支払わないため対象外。`reloadVectorLayer`（⏷フィルター・`bbox=auto` 再クエリ）にも同じ上限を適用。切り捨てたレイヤーは `item.entityLimited` に `{shown,total}` を保持し一覧に `shown/total` バッジを出す。**切り捨ては描画のみ**: フルソースを `item.geojsonSource` に保持するため、ベクター検索索引・`getLayerGeoJson`・属性一覧は常に全件対象（「検索は常に全件検索」の設計方針と一致）
  - **非クエリ系の表示範囲連動スライス（`item.viewportSliced`）**: バジェットを超える非クエリ系レイヤー（`geojson:`/`geoparquet:`/`flatgeobuf:` 等）は、切り捨てを「ファイル先頭N件」ではなく**表示範囲内の地物優先**にする（`sliceSourceToView`。地物ごとの外接矩形は `item._envCache` に Float64Array でキャッシュし、判定は矩形比較のみ）。さらに `camera.moveEnd`/`camera.changed`（デバウンス・実行中イベントはキューで取りこぼさない）の `refreshViewportLayers` で `resliceViewportLayer` がメモリ上のフルソースから再スライスして DataSource を差し替える（再取得・再デコード無し・新 ds を追加してから旧 ds を除去して空白を最小化）。描画地物集合が前回と同一なら再構築をスキップする（ピッチ矯正 setView の追発火や moveEnd/changed 二重起動の吸収）。これにより「広域=切り捨て・拡大/移動先=範囲内全表示」が非クエリ系でも成立する。バッジの total は**フルソース全件数**基準（表示範囲外で0件描画でも `0/N` でデータ残存を示す）。クエリ系はクエリ側の `bbox=auto` が担うため対象外。プラグインの `entities` レイヤーはバジェット対象外（`refreshLayersImpl` と同じ基準）
  - **非表示ベクターレイヤーはロードしない・初回のみ取得**: `geojson:`/`geoparquet:`/`flatgeobuf:`/`duckdb:`/`sql:` とも `visible=false` なら `refreshLayers` でロード（ダウンロード・デコード）をスキップし、表示ON・属性値一覧やベクター検索パネルからの選択・⏷フィルター変更のタイミングで初めて取得する（クエリ系は起動時に重い WASM 初期化で他ベクターのロードをブロックしないためでもある）。全件読み込み系のダウンロード＋デコード結果は `vectorSourceCache`（id|url キー、`loadVectorSourceCached()`）にメモリ保持し、2回目以降の `refreshLayers`（表示切替・ドレープ変更等）や属性値一覧では再取得しない。キャッシュは `applyInspector`（インスペクター/プロジェクト変更）で破棄。クエリ系は条件ごとに結果が変わるためキャッシュ対象外。WASM 初期化の先行開始は `refreshLayers` 先頭でバックグラウンドに行うが、**表示対象のクエリ系があるとき、または SW キャッシュに資産が揃っているとき**（`duckDbAssetsCached()` で判定。キャッシュ済みならディスク読み込みのみで安いため非表示分も温めて選択を即応答にする）。全て非表示かつ未キャッシュ（実質初回）なら初期化自体を行わない。属性値一覧のレイヤー選択肢は検索索引ではなくレイヤー一覧（`getOrderedLayerItems()` ベースのベクター系レイヤー全件）から即時構築するため、ロード完了を待たずに全レイヤーが選択肢に出る。非クエリ系で未ロードのレイヤーを選択した場合は `vectorAttrLoadCache` 経由でオンデマンドにファイルを読み、索引更新（`updateVectorSearchUI` → `uiHooks.refreshVectorAttrWidget`）で行も追従する。ベクター検索パネルのレイヤー選択肢も同じ方式で、索引済みレイヤーに加えて未ロードの非クエリ系レイヤーを「(未読込)」付きで列挙し（`getVectorSearchPendingLayers()`）、選択された時点で `loadVectorSourceCached()` で読み込み→`vectorSearchLoadedSources` に保持→再索引する（クエリ系は選択肢にも出さない）。「全選択」の文字検索は実行時に未ロード分を `ensureAllVectorSourcesIndexed()` でまとめて読み込むため非表示レイヤーも対象。表示中レイヤーのみを対象にする「表示レイヤ」（`__visible__`・`getVisibleIndexedLayerIds()`+`aggregateVectorSources()`）も選択肢に出す
  - `duckdb:`/`sql:` 経路で既に扱えるもの: Parquet/GeoParquet（`format=parquet`・本来の対象）・CSV/TSV（`format=csv`・lon/lat ポイント化）・JSON/GeoJSON テキスト（`format=json`）・GeoPackage（`.gpkg`/`format=gpkg` は `loadGeoPackageAsGeoJson` の sql.js 経路へ自動振り分け。`ST_Read` は非COI環境でスレッド生成に失敗するため使わない）・Shapefile/FlatGeobuf 等（`format=read` の `ST_Read`。`.fgb` は spatial 拡張の置換スキャンが拡張子から自動判別するため `format=` 省略でも読める）。`format=` 省略時は拡張子から自動判別。非 parquet 形式は全件読み込みだが「絞り込み分だけ描画オブジェクト生成」「SQL 加工」「変換不要」の利点は共通
  - 実装済み: `kml:` / `kmz:`（`loadKml()`。KMZ(ZIP)は jszip を CDN 遅延ロードして先頭 .kml を展開、`@tmcw/togeojson` で GeoJSON 化）・`shp:` / `shapefile:`（`loadShp()`。shpjs を CDN 遅延ロードし、URL 文字列を渡すだけで `.zip` 判定・`.shp`+sidecar(`.dbf`/`.prj`/`.cpg`)自動取得・`.prj` の WGS84 再投影まで内部処理。zip 内複数レイヤーは1レイヤーへ統合。CP932 系 dbf は .cpg 非対応のため文字化けし得る）・`wfs:`（`loadWfs()`。`typename=` 必須で GetFeature(GET)の GeoJSON 応答を描画。`version=`/`maxfeatures=`/`cql_filter=`/`srsname=`/`outputformat=` 指定可。`outputformat` 未指定時は application/json→geojson→json の順に応答を試行）・`csv:` / `tsv:`（lon/lat 列名自動判定で点化。いずれも `shared/vector-load.js` の全件読み込み系として全エンジン共通）・`gpx:`（`@tmcw/togeojson` の gpx() で GeoJSON 化）・`topojson:`（topojson-client で復元）・`czml:`（CZML パケット→GeoJSON 自前変換。時系列 position は軌跡 LineString）・`esrijson:` / `arcgis:`（ArcGIS REST JSON → GeoJSON。3857 等の wkid を自動補正）・`geojsonl:` / `ndjson:` / `jsonl:`（行区切り GeoJSON を逐行パース）・`wkt:`（1行1地物 or 全文1地物の WKT テキストをパース）・`wkb:`（バイナリ/hex WKB を既存 WKB デコーダでデコード。いずれも `shared/vector-load.js` の全件読み込み系として全エンジン共通・全エンジン実検証済み）・`igc:` / `polyline:` / `gml:`（`ol/format/{IGC,Polyline,WFS,GML}` を CDN 遅延ロードしてパース→GeoJSON 正規化。IGC は XYM なので時刻を properties.time へ保持、polyline は `factor=`/`geometryLayout=`、gml は `axisorder=lonlat` で座標順入替対応。`wfs:` の JSON 非対応応答(XML/GML)も同経路へ自動フォールバック。出力座標は非有限値・3要素超を除去する清掃を通す＝Cesium DeveloperError/Leaflet Invalid LatLng 防止）
  - 将来候補: KML NetworkLink・GroundOverlay 画像オーバーレイ・MVT/PMTiles 等（Range Request 範囲読みの活用は将来の拡張ポイント）
- **タイル/大規模経路**: MVT・PMTiles・ラスタタイル等。全件描画や LOD が必要な大規模データ向けで、GeoJSON 正規化とは別経路を検討する

### 属性パネル（地物クリック）

- 左クリックは `scene.drillPick`（上限16件・手前から順）で重なった地物を全件拾い、`describePicked()` が3経路（`Cesium3DTileFeature` / `GeoJsonPrimitive` の pick オブジェクト / entity）を `{item,entries}` に正規化する
- 複数件時はヘッダー一覧（`番号. グループ / レイヤー名`）のみ表示し、行クリックで属性テーブルを開閉するアコーディオン。展開した地物のレイヤーが `#attr-content` の `dataset.layerId`（「選択中のレイヤ属性一覧」対象）になる。1件のみなら最初から展開
- 同一地物の重複ヒットは `pickedDedupKey()` で除外（entity は id、GeoJsonPrimitive は共有 properties 参照、3D Tiles feature は content+featureId）
- **注意**: `Cesium3DTileFeature` のプロパティ列挙は `getPropertyIds()`（構造化メタデータ系には `getPropertyNames()` が無い）

### 新形式を追加する手順

1. `applyInspector` のパースに行タイプを追加する
2. デコーダー関数を1本に閉じ込める（`loadXxxAsGeoJson(item)` の形。返り値は GeoJSON FeatureCollection）
3. `vectorDecoders` Map に `{ load: item => loadXxxAsGeoJson(item) }` を登録する（`refreshLayers` の geojson 分岐・`orderedOtherLayers` フィルタ・`updateInspectorFromLayerOrder` の種類一覧はレジストリ参照のため変更不要。条件変更・再クエリに対応する形式は `query: true`（常時）または `query: item => 条件`（条件付き）を付けるとフィルター UI の対象になる）
4. `inspector.html` のインスペクター設定仕様に書式を追記する
5. **推奨形式（`geojson:`/`flatgeobuf:`/`geoparquet:`）への影響があれば `vector-formats` スキル（`C:\devin\.devin\skills\vector-formats`）の検証を回す**: `node web/verify/results/probe-rec-formats.mjs`（3形式の統合回帰プローブ・全エンジン）。新機能はこのプローブにも検証項目を追加する

### 形式の使い分け

ベクター系の行タイプは大きく2系統に分かれる（コード上は `vectorDecoders` の `query` フラグがこの区別）:

- **全件読み込み系**（`geojson:`・`geoparquet:`・`flatgeobuf:`※`bbox=off` 明示時）: ファイル全件を読み込んで描画。ベクター検索パネルの対象（読み込み済み GeoJSON/entity の索引。未ロードは選択時にオンデマンド読み込み）
- **クエリ系**（`duckdb:`・`sql:`・`gpkg:`・`flatgeobuf:`※`bbox=auto` 既定 ON）: 絞り込み読み出しで表示は見えている範囲のみ・検索は常にファイル全件対象。ベクター検索パネル対象外で、検索は SQL フィルター・属性値一覧の全件クエリに一本化

Parquet の利点（圧縮・述語プッシュダウン・row group スキップ・列プルーニング・Range Request）は「読まない部分を作れる」ときにだけ効く。全件読み込みでは Parquet は「もう1ステップある GeoJSON」に過ぎないため、条件・規模に応じて経路を選ぶ:

| 条件・規模 | 推奨経路 | 理由 |
|---|---|---|
| 小〜中規模・全件表示 | `geojson:`（事前変換） | 最速・最単純。ブラウザは `JSON.parse`+entity 化のみ |
| 中規模・Parquet をそのまま | `geoparquet:` | 変換不要で置くだけの利便性重視 |
| 中規模・FlatGeobuf をそのまま | `flatgeobuf:`（`bbox=off`） | 変換不要・ストリームで逐次デコード |
| 大規模・広範囲・絞り込み | `duckdb:`/`sql:`・`flatgeobuf:`（`bbox=auto`） | Parquet の利点（`bbox=auto`・`where=`・`columns=`）または FlatGeobuf の空間インデックス+Range が発揮される |
| 超大規模・全件表示 | タイル化（MVT/PMTiles 等） | GeoJSON 正規化とは別経路 |

### 方針上の注意

- **デコーダーは軽量ライブラリ優先**（CDN の ESM を動的 import）。DuckDB-WASM のような重いエンジンは本体に置くが**遅延ロード必須**とし、使用時までコストを発生させない。DuckDB-WASM の CDN 資産（~60MB）は `web/sw-duckdb.js`（Service Worker + CacheStorage）で永続キャッシュするため、実際のダウンロードはバージョンごとに初回のみ。SW は DuckDB CDN URL のみを対象とし、バージョンは `sw-duckdb.js` の `CURRENT_ASSET_MARKERS` と `app.js` の `DUCKDB_WASM_VERSION` で同期管理するプラグインではなく本体に置く理由: `.kasc` の行タイプはプロジェクトファイルの可搬性のため本体実装が必須であり、現プラグイン機構は `applyInspector` の行タイプを拡張できないため。プラグインからの decoder 登録（manifest での形式宣言＋遅延リフレッシュ）は将来の拡張ポイントとする
- **全件読み込みが前提**のため、デコードは数万〜10万地物規模を目安とする。それを超える大規模データはタイル経路（別形式への事前変換）か、`duckdb:`/`sql:` で事前に絞り込んで扱う
- **プロパティの型変換**はデコーダー側で行う（BigInt→Number/String 等。共通ヘルパー `sanitizeVectorPropertyValue` を使う）。GeoJSON 側に渡す properties は検索・一覧がそのまま動く形に整形する
