# RESULTS.archive — 検証結果アーカイブ(kasugai_canvas)

用途: 検証結果・判定根拠・過去の検証経緯を集約し、**今後の再検証および検証漏れ確認**に使う正本。
`.devin/RESULTS.md` は課題引継ぎ台帳なので、検証行列・比較結果・観察ログは本ファイルに記録する。
再検証時は先頭の「現在の状態」と「未対応(残課題)」を先に読み、検証済み範囲・未検証範囲・回帰有無をここで確認してから実施する。
旧 `web/verify/results/qgis-vs-canvas/RESULTS.md` から移動済み。旧パスへは再作成しない。

---

## 現在の状態: QGIS ↔ Canvas スクリーンショット比較 検証結果(整理版)

移動元: `web/verify/results/qgis-vs-canvas/RESULTS.md`（旧パスへは再作成しない）

再編成: 2026-12-05 — 従来の時系列ログは本ファイル後段に収録。
本ファイルは「現在の状態」を対応済み/未対応/実装不可で整理した正本とする。

## 検証条件(共通)

- 手順: qgis-spec スキル「QGIS↔Canvas スクリーンショット比較」(`compare.mjs`)
- 対象プロジェクト: `_qml_verify`(QGIS 実エクスポート由来 qmltest_* 31層)
- 範囲: `139.70,35.68,139.99,35.73`(EPSG:4326)。QGIS setExtent 後の実効範囲
  `139.70,35.6378445,139.99,35.7721068`・画面 1556×888・Cesium は真俯瞰
  pitch=-90・Cesium は高さ 22,716m(中央緯線の投影幅を viewport 幅に反復フィット)、
  Navara は垂直 FOV と bbox 角の Three 投影から高さを反復フィット(2026-12-05 課題19)
- 背景: NOBASE が既定有効(`NOBASE=0` で従来動作)。QGIS と同じ白背景で比較
- Canvas ポート: 開発中コードの検証は **8520**(dev 版・`C:\devin\kasugai_canvas\web`
  ライブ配信)。8510 はインストール版スナップショットでコード変更が反映されない
- 並行実行は 2 エンジンずつまで(6 並行はメモリ圧で落ちる)
- ペア画像: `qgis-<engine>-qmltest_*.png` / `canvas-<engine>-qmltest_*.png`、
  連結 `_contact_<engine>_*.jpg`、集計 `_analysis_<engine>.json`
- 機械検証: `node web/verify/qml-44/verify.mjs`(現行 **18/18 PASS**)

判定基準: 一致=形状・色・配置が目視で同じ / 許容近似=意図は再現されるが手法が
異なる / 未対応=QGIS で描画されるのに Canvas で無描画・別物 / 回帰=以前動いたものが壊れた

## 最新実機判定(Cesium・2026-12-03 全31層)

集計: **一致15 / 許容近似5 / 未対応9 / 回帰2**(当時)。その後の修正で
LinearReferencing 回帰は解消、ren_25d は全エンジン対応済み(後述)。

| レイヤー | 判定 | 最新の状態 |
|---|---|---|
| AnimatedMarker | 一致 | `canvas_data/mark.png` を解決し、実画像の橙円がQGISと一致。真の欠損時も全画像シンボルで濃灰「?」プレースホルダへ統一(2026-12-08) |
| ArrowLine | 一致 | 太さ変化帯ポリゴンは arrowLinePolygonRings で全エンジン描画済み(2026-12-05 再検証で確認。課題6完了)。胴体/矢頭幅とも仕様値と一致。矢頭肩の鋭鋭度も課題23(外接円 center 符号誤り)修正で QGIS 相当の凹ノッチ肩に(2026-12-07) |
| CentroidFill | 許容近似 | 色・点数一致。面積重心へ修正済みだが非対称形状での追加検証は未実施 |
| FilledLine | 一致 | Cesium=CorridorGraphics(既存)、OL/Leaflet/MapLibre は corridor ポリゴン生成で塗り+輪郭を再現(2026-12-05 後半)。帯幅は QGIS 走査幅 20-22px に対し Canvas 各エンジン 22-29px(射影変換差込みだがほぼ一致)。暗緑輪郭・bevel join・塗り色すべて描画。zoom 変更後も画面 px 幅固定を確認。GSI/Navara は従来の塗り色太線近似のまま |
| FilledMarker | 一致 | |
| GeomGen_fill | 一致 | |
| GeomGen_line | 一致 | `reverse($geometry)` 対応で解消 |
| GeomGen_marker | 一致 | |
| GradientFill | 一致 | imagery 経路で一致 |
| InterpolatedLine | 一致 | 細部は近似 |
| LinearReferencing | 一致 | 回帰(格子状ラベル)は解消。度単位サンプルで里程標らしい分布に |
| Lineburst | 許容近似 | NaN 幅バグ修正済。QGIS より太く色分離が強い |
| LinePatternFill | 未対応 | QGIS=密な斜線ハッチ、Canvas=疎で太い短線 |
| MarkerLine | 一致 | |
| MaskMarker | 一致 | 双方無描画(正しい) |
| PointPatternFill | 一致 | OpenLayers もベースマップ表示時にポリゴン内へクリップされることを確認(2026-12-05) |
| RandomMarkerFill | 未対応 | QGIS=疎な小緑点、Canvas=密な大緑円。密度・サイズが別物 |
| RasterFill | 未対応 | 画像アセット欠損で双方フォールバック。色・サイズが別物 |
| RasterLine | 未対応 | 同上。Canvas=太い黒実線フォールバック |
| RasterMarker | 一致 | 位置一致。画像欠損時は双方とも濃灰「?」プレースホルダ(2026-12-08) |
| ren_25d | 一致 | 全6エンジンで橙屋根+茶壁を再現。2026-12-05 の壁色修正で cesium/openlayers/leaflet の代表画素は QGIS と完全一致。maplibre は native fill-extrusion シェーディングのためやや明るい近似、navara/gsimaps はエンジン固有近似 |
| ren_embedded | 一致 | 双方無描画 |
| ren_graduated | 一致 | |
| ren_heatmap | 許容近似 | 位置一致。カーネル形状は近似 |
| ren_inverted | 一致 | Cesium も1枚マスク化で一致(旧「未対応」から改善) |
| ren_merged | 一致 | 双方無描画 |
| ren_pointcluster | 一致 | centerSymbol バッジ対応済(Cesium/OpenLayers/Leaflet/MapLibre。2026-12-05 課題8) |
| ren_pointdisp | 許容近似 | 2026-12-05 再検証: MapLibre/OpenLayers/Leaflet は QGIS と同じ円周分散・中心点・細い輪郭円を確認。GSI Maps もリング描画を確認したが compare カメラずれあり(課題18)。ズーム再計算は課題9。Navara の bbox fit は課題19で修正済み |
| ShapeburstFill | 一致 | 主力4エンジンは地物形状 DT による中心放射(2026-12-05)。残りは課題24(gsimaps/navara・多数地物・画面 px 追随) |
| SVGFill | 未対応 | QGIS=小SVG反復タイル、Cesium=1枚ストレッチ(maplibre/OL はタイル反復で一致) |
| VectorField | 一致 | |

## エンジン横断の状態(2026-12-03/05・31層×6エンジン)

詳細な全層マトリクスは本ファイル後段の時系列ログ参照。要点のみ:

- **OpenLayers**: 2D エンジン中最も安定。ベースマップ表示中の CanvasPattern
  染み出しは、塗りをクリップ済み drawImage タイリングへ切り替えて解消(2026-12-05)
- **MapLibre**: 基本ジオメトリは描画。ren_inverted/SVGFill は一致。
  heatmap 無描画、cluster/displacement はクラスタ近似。pointCluster centerSymbol は
  2026-12-05 に badgeCanvas の style-image 化で対応済み
- **Leaflet**: パターン塗り系が橙縦縞へフォールバックする共有問題は
  2026-10/11 の修正で大部分解消。pointdisp は個別点表示まで改善(リング未達)
- **Navara**: 平面ポリゴン塗りの不描画は **Canvas 側バグと判明し修正済み**
  (2026-12-05・後述)。25d は唯一の実押出し経路。矢印太さ帯は線近似
- **GSI Maps**: simplestyle/sakuzu 経由の近似が中心。linref は生成標点+
  permanent tooltip で実装済み(課題11・2026-12-07)、
  cluster/heatmap/displacement は生成地物近似、UI と十字カーソルが撮影画像に混入

## 対応済み(解決した課題)

| 課題 | 状態 | 主な修正/確認 | 検証 | 日付 | 関連ファイル |
|---|---|---|---|---|---|
| 課題14: 画像フォールバックの色統一 | 完了 | `_qml_verify/canvas_data/mark.png` を配置して AnimatedMarker の実画像を basename 解決。真の欠損時は QGIS の `?` グリフ相当の濃灰プレースホルダへ画像経路を統一 | node --check OK。Playwright 欠損画像プローブ 6/6 PASS。Cesium compare DONE、橙円描画をQGIS参照画像と目視比較。qml-44 回帰 18/18 PASS。Cesium RasterLine の decor は既存エンジン制限により単色線近似 | 2026-12-08 | `web/shared/qml-style.js`, `web/projects/_qml_verify/canvas_data/mark.png`, `docs/qgis.html` |
| 課題19: compareハーネス navara の bbox fit 不良 | 完了 | Navara の `camera.fov=50` は垂直画角なのに Cesium 用水平60°近似の高さ計算を使っていたため、全層プロジェクトで height=13604 と過小だった。compare ハーネスの navara 分岐で垂直/水平両方向の必要高度を計算し、`geodeticToVector3`+Three camera 投影した bbox 角/辺の中点のピクセル幅・高さが viewport へ収まるまで反復補正 | `SKIPQGIS=1 CANVAS_PORT=8520 compare.mjs navara ... qmltest_FilledLine` で camera stable 16042。bbox 角は nw(0.7,1.4)/se(1556.6,885.5) に投影され、FilledLine 頂点中心は y81.7。画像では緑線 minY=52・top edge green=0 でジグザグ頂点クリップなし。leaflet compare DONEで回帰なし。`node web/verify/qml-44/verify.mjs` 18/18 PASS | 2026-12-05 | `web/verify/results/qgis-vs-canvas/compare.mjs`, `canvas-navara-qmltest_FilledLine.png` |
| 課題21: LinePatternFill の gsimaps/navara 実装 | 完了 | `qmlExpandGeneratedFeatures` に `linePattern` オプションを追加し、LinePatternFill/斜線 hatch(SimpleFill style)をポリゴン内へクリップした画面px基準のハッチ線を LineString 生成地物として展開(pointPattern/gradientMosaic と同型の生成地物経路)。角度規約は共有タイルの drawHatch と一致(rotateθ→縦線群)。gsimaps は `qmlDrawFeatures`(2D sakuzu と Globe の Cesium polyline 両経路)+`styledFeature` で hatch/linePattern のみの塗りを抑制。navara は展開オプション+`_qmlScreenGen` 検出(LinePatternFill・斜線 SimpleFill で縮尺再マウント)と polygon 評価の hatchOnlyFill 抑制。`QML_ENGINE_CAPS` に `linePatternFill` cap を追加し「パターン塗り未対応(単色で代替)」警告から LinePatternFill を除外 | `SKIPQGIS=1 CANVAS_PORT=8520 compare.mjs gsimaps/navara ... qmltest_LinePatternFill` 両 DONE、canvas-gsimaps/navara-qmltest_LinePatternFill.png で 4 ポリゴン全て 45°斜線(単色でない)を目視確認。node 単体で角度 135°=drawHatch 同軸・法線間隔 18.9px=spacingPx 一致。回帰 `node web/verify/qml-44/verify.mjs` 18/18 PASS | 2026-12-07 | `web/shared/qml-2d.js`, `web/shared/qml-style.js`, `web/gsimaps/app.js`, `web/navara/app.js`, `docs/qgis.html` |
| 課題8: ren_pointcluster centerSymbol(2D エンジン) | 完了 | OpenLayers/Leaflet/MapLibre のクラスタバッジを件数階調の固定色から shared `badgeCanvas(count)` ベースへ統一。OL/Leaflet は中心アンカー・原寸表示、MapLibre は count 別 style image 登録と `icon-anchor:center` で QML の形状・色・FontMarker 件数を再現。OL の巨大既定色バッジ/位置破綻報告は解消 | compare: cesium/openlayers/leaflet/maplibre 全 DONE。QML badgeCanvas 実測 20x20・赤(245,75,80)+白文字。QGIS 赤バッジ重心(117.0,338.1)に対し Canvas は OL/Leaflet/MapLibre (117.4,338.7)、Cesium (115.4,338.6)。`node web/verify/qml-44/verify.mjs` 18/18 PASS | 2026-12-05 | `web/openlayers/app.js`, `web/leaflet/app.js`, `web/maplibre/app.js`, `web/verify/results/qgis-vs-canvas/canvas-*-qmltest_ren_pointcluster.png` |
| 課題13: MaskMarker の誤描画(2D エンジン) | 完了 | 追加修正なし。現行の maskOnly 除外と可視 spec 無し判定で全エンジン描画抑制済みであることを確認 | 6エンジン compare 全 DONE。地図中央領域の青/赤フォールバック点は全エンジン 0。OpenLayers は6件ロード済み。回帰 qml-44 18/18 PASS | 2026-12-05 | `web/verify/results/qgis-vs-canvas/canvas-*-qmltest_MaskMarker.png` |
| 課題16: CDN ホスト版での実表示確認 | 完了 | 追加修正なし。stable/unstable とも version 7.2.1 でソース版と一致し、QGISエクスポート相当の sample_qgis を cesium/openlayers で実表示確認 | Playwright で ready=true・8 layers・描画canvas確認。4画像とも地図中央領域 nonwhite約39.9万px/chroma約39.5万px。optionalな ui.config.json 404とローカル backend 未起動の connection refused のみ | 2026-12-05 | `web/verify/results/cdn-check/` |
| 課題15: ren_25d の壁色が QGIS より暗い | 完了 | `set_color_part`/`color_part` の HSV/HSL saturation/value/lightness を QGIS 仕様の 0-100(%)で扱うよう修正し、第3引数を整数丸め。GeometryGenerator 生成ジオメトリでは `@geometry`/`@geometry_part_num` を供給して fill 色 DD をパート毎に再評価。2D はマルチパートを分割し、Cesium も描画片へ partNum を伝搬 | compare: 全6エンジン DONE。cesium/openlayers/leaflet は代表色が QGIS と完全一致(roof=200,120,60 / front=179,119,60 / left=102,68,34 / right=255,170,85)。maplibre DONE・native fill-extrusion シェーディングによりやや明るい近似(front=186,126,67 等)。回帰 qml-44 18/18 PASS | 2026-12-05 | `web/shared/qml-style.js`, `web/shared/qml-2d.js`, `web/cesium/qml-render.js`, `web/verify/results/qgis-vs-canvas/canvas-*-qmltest_ren_25d.png` |

### レンダラ・シンボル系

1. **ren_25d(2.5D レンダラ)全6エンジン対応**(2026-12-04): `evalGeomExpr` の
   `order_parts`/`extrude`/`segments_to_lines` 未対応 + 再帰評価でレイヤ変数
   `qgis_25d_height`/`qgis_25d_angle` を含む `opts` が落ちる根本原因を修正。
   数値式パーサ・translate の MapUnit 対応・ベース塗りの屋根色差替え。
   2026-12-05 には QGIS の色関数スケール(HSV/HSL saturation/value/lightness=0-100)
   と `@geometry_part_num` 依存の壁面シェーディング再評価を修正し、
   cesium/openlayers/leaflet の代表画素は QGIS と完全一致を確認。
   maplibre は native fill-extrusion シェーディングによるやや明るい近似
2. **Navara 平面ポリゴン塗りの不描画**(2026-12-05): 長く「vendor 制約」と
   記録していたが **Canvas 側バグ**。QML レイヤでマテリアル `opacity:0` が
   タイル焼き込みパイプライン全体を無効化していた。`item._qml` ありでは
   マテリアル不透明度を中立の 1 に固定し FeatureEvaluator に委譲。
   GeomGen_fill/GradientFill/PointPatternFill/ShapeburstFill/CentroidFill が
   焼き込み表示されることを実機確認(「vendor 制約」記述は撤回)
3. **invertedPolygonRenderer の Cesium 非描画**: depthTestAgainstTerrain との
   深度競合を height=CallbackProperty で回避 + 地物毎マスクの色積算を
   「外枠−全地物リングの穴」1枚マスクへ修正
4. **LinearReferencing**: interval をソース座標単位(4326=度)でサンプルするよう
   全経路修正。格子状ラベル回帰も解消(cesium/maplibre/OL/leaflet/navara 一致)
5. **pointDisplacement(Cesium)**: QGIS C++ の Ring/ConcentricRings/Grid 配置
   アルゴリズムを移植。輪郭円・centerSymbol 描画。7点リングが QGIS と一致
6. **pointCluster centerSymbol(Cesium)**: `<symbol name="centerSymbol">` を
   パースし `@cluster_size`/`@cluster_color` 供給で QML シンボルバッジ化
7. **heatmapRenderer(Cesium)**: QML の radius/ramp/max_value/weight を適用
8. **マーカーアンカー enum バグ**: horizontal/vertical_anchor_point を小数と
   誤解し全マーカーが右下へ sizePx/2 ずれていたのを修正(全エンジン影響)
9. **GeomGen_line 無描画**: `evalGeomExpr` に `reverse` ケース追加
10. **Lineburst 無描画**: w1/w2 未設定の NaN 幅を修正+防御フォールバック
11. **生成地物展開の 2D エンジン配線**: 共有 `qmlExpandGeneratedFeatures()` で
    GeometryGenerator/CentroidFill/MarkerLine/HashLine/ArrowLine/linref/
    InterpolatedLine/pointDisplacement を 2D 各エンジンへ展開
12. **DD 式の色評価**: `EXPR_FUNCS` に `color_rgb`/`color_rgba` 追加
    (SimpleLine/DD 全27プロパティ検証は全5エンジン一致)
13. **PointPatternFill「タイル継ぎ目破片」**(2026-12-05 解明): ベクター描画は
    正しく、染み出しはベースマップ表示中のみの compositing 問題と判明。
    比較ハーネスの NOBASE 既定有効化で判別可能になり、OL 本体側は後述17で修正
14. **QGIS 4.4 新規項目**: StaticDD/MarkerExtra/HashExtra/CatMulti の4層が
    4エンジンで一致(trim/extraItems/画面ピクセル間隔・複数値カテゴリ)
15. **Leaflet パターン塗りの橙縦縞フォールバック**(2026-10/11):
    GradientFill の enum 正規化・PointPatternFill タイルラップ描画で改善
16. **Navara 生成地物の改善**(2026-11-24): declutter 回避・`__kasc_gspec` 型差
    フォールバック・ArrowLine 円弧+矢じり線・GradientFill 20x20 モザイク近似
17. **OL CanvasPattern 染み出しの回避**(2026-12-05): OpenLayers のパターン塗りで
    CanvasPattern fill を使わず、ピクセル座標の地物パスを `clip("evenodd")` して
    タイルを手動反復する custom renderer へ切替。Gradient/Shapeburst は従来通り
    bbox 伸張の1枚絵。hit detection 用には透明ダミー fill + 面全体を塗る
    hitDetectionRenderer を併置し、面内クリック判定を維持。`NOBASE=0`
    (ベースマップ表示)の compare 画像で PointPatternFill がポリゴン内へ
    クリップされることを確認。`qml-44` 18/18 PASS。回帰確認として
    GradientFill/LinePatternFill/ShapeburstFill/SVGFill も連続撮影し、
    いずれもポリゴン内の期待パターン描画を目視確認。なお live QGIS は qmltest
    層を持たない別プロジェクトのみ起動していたため、QGIS 側画像は既存参照画像を
    再利用(SKIPQGIS=1)
18. **FilledLine の帯塗り**(2026-12-05): Cesium は `decor.filledline` から
    CorridorGraphics を生成し、2D/Navara/GSI Maps は `qml-2d.js` の塗り色太線
    近似で帯表示する経路を全6エンジンで実機確認。MapLibre は color 内アルファと
    `line-opacity`/`fill-opacity` の二重適用で帯が薄くなっていたため、
    `__kasc_stroke_opaque`/`__kasc_fill_opaque` を追加して RGB 色と opacity を
    分離。GSI Maps は sakuzu の `_lineJoin`/`_lineCap` へ QML join/cap を渡し、
    bevel join + square cap を確認。検証: `SKIPQGIS=1 CANVAS_PORT=8520` の
    compare.mjs で cesium/maplibre/openlayers/leaflet/navara/gsimaps を撮影
    (QGIS 参照画像は既存の白背景画像を再利用)。cesium/maplibre/openlayers/leaflet/
    navara は `canvas-<engine>-qmltest_FilledLine.png` で緑の帯を確認。
    gsimaps は全層プロジェクトでは読込未完・初期位置の白画像となったため、
    `web/projects/_qml_verify/filledline_only.kasc` を使う単層検証で帯と
    cap/join を確認(`_filledline_only_gsimaps.png`)。Navara も単層検証で帯を確認
    (`_filledline_only_navara.png`)。機械回帰 `node web/verify/qml-44/verify.mjs`
    は 18/18 PASS。残る近似: Cesium は fill サブシンボル outline を帯両縁の
    濃緑線として描くため QGIS 画像より outline が強調される。Navara の compare
    カメラ fit は縦方向に狭く、全層画像ではジグザグ頂点がクリップされる
19. **ren_pointdisp の 2D リング分散**(2026-12-05 再検証): `qmlExpandGeneratedFeatures`
    の pointDisplacement 座標変位は既に maplibre/openlayers/leaflet/gsimaps/navara
    へ配線済みだった。`SKIPQGIS=1 CANVAS_PORT=8520` compare.mjs で
    `qmltest_ren_pointdisp` を再撮影し、MapLibre/OpenLayers/Leaflet では QGIS
    参照と同じ左側クラスタの円周分散・中心点・細い輪郭円を目視確認。GSI Maps
    でも円周分散は描画されているが、全層プロジェクトの compare カメラが目的
    bbox に合わない既知問題(課題18)のため位置比較は不完全。Navara もリング端が
    画面左端に見えるが bbox fit 不良(課題19)で全体検証は不可。橙点/中心赤点の
    ピクセル計測では MapLibre/OpenLayers/Leaflet がほぼ同値(orange 512-513,
    red 32)で、QGIS 参照(orange 333, red 21)と同じ構成。ズーム再計算の固定
    近似は従来通り課題9に残る。機械回帰 `node web/verify/qml-44/verify.mjs` は 18/18 PASS


### 2026-12-05 課題4 LinePatternFill 再検証

- fixture: `qmltest_LinePatternFill`(angle=45, distance=5MM, line_width=0.5MM)
- 共有実装: `fillPartsToTile()` の `periodicPitch()` が 45°斜線のシームレス周期を作り、`drawHatch()` が spacingPx=5mm 相当の連続斜線を描く
- 今回修正: MapLibre の fill-pattern 画像だけ表示間隔が約49pxへ疎化していたため、`web/maplibre/app.js` の QML fill tile 登録に `pixelRatio: 2` を指定。補正後は約24.6px
- 撮影: `SKIPQGIS=1 CANVAS_PORT=8520 node compare.mjs <engine> 139.70,35.68,139.99,35.73 _qml_verify qmltest_LinePatternFill qmltest_LinePatternFill`
- 水平走査線の線間中央値: QGIS 22px / cesium 27.5px / maplibre 25px / openlayers 26.5px / leaflet 26.5px。主力4エンジンは密な連続斜線を確認
- gsimaps/navara: 斜線でなくパターン代表色の単色塗り。課題4本体(疎な短線/ドット)とは別実装不足として課題21へ分離
- 回帰: `node web/verify/qml-44/verify.mjs` 18/18 PASS

### ハーネス・方法論の確立済み事項

- 真俯瞰カメラ(pitch=-90)+中央緯線の投影幅フィットで位置ずれ解消
- solo は `item.visible` 切替(`ds.show` は rebuild で巻き戻る)
- `#load-progress` は連続 hidden 確認が必須
- **pyeval 内で `mapCanvas().grab()`/`waitWhileRendering()` を呼ばない**
  (GUI スレッドデッドロック=セッション破壊)。撮影はドライバ screenshot 経路
- QGIS 4.0.1 の 2.5D レンダラは変数設定時にセッション死亡することがある
  (QGIS 側不安定。2.5D 変数は `variableNames`/`variableValues` で QML 経由取得可能)
- 点数差のハーネス範囲問題: 比較 bbox 外の地物は QGIS 側でクリップされる。
  点数差は Canvas バグではない(厳密比較には層 extent を含む bbox が必要)

## 未対応(残課題・優先度順)

| # | 課題 | 状態・引継ぎ情報 |
|---|---|---|
| 5 | **RandomMarkerFill の密度・サイズ** | 規則グリッド+大きめ四角。ランダム配置(seed 決定論)は Cesium のみ |
| 24 | **ShapeburstFill の残エンジン/スケーラビリティ近似** | gsimaps/navara は真の距離場未実装。MapLibre の1地物1 image source は課題25で解消(空間グループ化で最大16ソースに集約・各地物の距離場は保持)。`use_whole_shape=0` の max_distance/blur_radius は静的画像への焼込み近似(課題7から分離) |
| 9 | ~~**pointDisplacement ズーム連動**~~ **対応済み(2026-12-08)** | 未対応だった Cesium/OpenLayers/GSI Maps に実 m/px 1% 超変化時のズーム再計算を追加(MapLibre/Leaflet/Navara は既対応)。Cesium: `applyPointDisplacement` 冪等化+`installDisplacementRescaler`(moveEnd/changed)。OL: `expandItemQmlDraw`+moveend 再展開。GSI: `scheduleDisplacementRemount`→`reinjectEntry`(2D zoomend / globe moveEnd)。検証: disp_zoom_verify.mjs 9/9 PASS(リング径比 0.250=zoom+2 の理論値)・回帰 qml-44 18/18 PASS(verify run R-699e4724a555 で再現) |
| 10 | ~~**CentroidFill の面積重心検証**~~ **対応済み(2026-12-08)** | QGIS 準拠 `centroidFillPointsGeo` を shared/qml-2d.js へ新設し全6エンジン集約(外環のみ shoelace 重心・onSurface+穴あり時は GEOS 式 pointOnSurface・allParts 対応)。maplibre は __kasc_cicon(polylabel)廃止し生成点+__kasc_icon へ。非対称4形状で live QGIS ペア検証: 座標完全一致・px残差 cesium≤7px/OL・leaflet・maplibre≤0.8px/navara≤4px/gsimaps相対一致(verify run で全6エンジン再撮影・残差再計測も再現) |
| 11 | ~~**gsimaps linref 未実装**~~ **対応済み(2026-12-07)** | 実装自体は生成標点+`__kasc_lrt` tooltip・基線抑制済みだったが、center 配置のラベル箱が標点マーカーを覆い「ラベルのみ」に見えていた。`direction:"right"`+マーカー半径+`label_offset`(`__kasc_lro` 新設)分の offset で QGIS 同様「標点+右隣ラベル」へ修正 |
| 12 | ~~**ren_embedded/ren_merged の誤描画**(非 Cesium)~~ **対応済み(2026-12-08)** | QGIS は無描画だが leaflet/gsimaps 等が縁・塗りを描画してしまう → 現行コードで既に解消(コード変更不要)。`qml-style.js` が embeddedSymbol→`evaluate:()=>[]`、mergedFeatureRenderer→内側 renderer-v2 委譲を返し、全6エンジンに null-spec ガード(leaflet `HIDDEN_STYLE`・shared `__kasc_empty`/`qmlSpecHasVisual`・gsimaps 透明化・openlayers null・navara `show:false`・cesium gfx非表示)が実装済み。検証: 最小プロジェクト `_ren12_verify`(対象2層のみ on)を全6エンジンで撮影し描画 0px・両QML全4地物 evaluate→null・回帰 qml-44 18/18 PASS(verify run R-af87b3f01240 で再現) |
| 16 | **CDN ホスト版での実表示確認** | kasugai-canvas-web への同期・ホスト側実表示は未実施 |
| 17 | **QML warnings 監査** | **完了(2026-12-08・verify run R-1b65c6bd14dc 検証パス)** — 監査+ギャップ修正。(a) 非 Cesium 5エンジンの console.warn 欠落を shared ローダ(loadCompiledQml/compileEmbeddedStyle)で補完、(b) 無ラベル rule・centerSymbol の非凡例シンボルを compile 時プローブ解決、(c) evaluate 時追加分を warnings ゲッターで併合、(d) 警告欠落の個別追加(未知エフェクト/SimpleFill style/labeling type/geomType/コールアウト)。検証: `web/verify/qml-warnings/verify.mjs` 26/26 PASS・回帰 qml-44 18/18 PASS を verify run で再現 |
| 18 | **compareハーネス: gsimaps 全層プロジェクトで初期位置撮影** | `_qml_verify` 全層では読込が 26/34 付近で止まり、fitBounds が効かず 135E/35N 初期位置の白画像になる。単層 `filledline_only.kasc` では fitBounds と描画が正常。全層読込停滞の切り分けとカメラ再適用が必要 |
| 20 | **FilledLine(Cesium) outline 過強調** | fill サブシンボル outline を帯両縁の濃緑線として描くため、QGIS 参照画像より暗線が強調される。QGIS 実描画での outline 扱い・幅・位置を確認し、必要なら幅/アルファ/描画有無を調整 |

## 実装不可(エンジン非対応・ネイティブ API 不存在)

`QML_ENGINE_CAPS` で能力宣言済み。「このエンジンでは未対応です」警告を出し、
代替表現で描画を維持する方針(宣言済み近似)。

| 機能 | 非対応エンジン | 代替 |
|---|---|---|
| 25dRenderer 押出し | openlayers / leaflet / gsimaps | 平面ペインタジオメトリで QGIS 型表現 |
| heatmapRenderer | navara / gsimaps | 点シンボル近似 |
| pointCluster | navara / gsimaps | 単点描画 |
| パターン塗り(タイル) | navara / gsimaps | 代表色単色塗り。ただし LinePatternFill/斜線ハッチは生成線地物で再現済み(課題21・2026-12-07)、navara は PointPatternFill/GradientFill も生成地物経路で描画可能。ShapeburstFill は勾配代表色/モザイク近似のまま宣言済み近似として維持(課題24・2026-12-07 ユーザー選択 D) |
| RasterLine 画像繰り返し | maplibre 以外全て | 基線 fallback で可視を維持(maplibre は line-pattern で対応) |
| mergedFeatureRenderer の地物統合 | **全エンジン** | dissolve 相当の Web API が存在しない。個別描画の宣言済み近似 |
| AnimatedMarker アニメーション | 全エンジン | 静止先頭フレーム表示 |

## 宣言済み近似(仕様として許容)

- 生成装飾(MarkerLine/HashLine/ArrowLine)の固定サイズ性: 縮尺1:1万換算の
  固定サイズ生成地物で、ズームに追従しない(QGIS のスクリーン px 指定を
  地図単位へ換算したもの)
- GradientFill の連続グラデ: 2D 系はタイルタイリング近似、Navara はモザイク
- heatmap のカーネル形状: h337 近似(QGIS はスクリーン固定カーネル)
- 画像参照系(AnimatedMarker/RasterMarker/RasterFill/SVGFill/RasterLine):
  フィクスチャの参照画像が Temp パス等で存在しないため円/単色フォールバックは
  意図通りの挙動
- embeddedSymbol の地物別上書き未再現・ラベル obstacle 画面投影近似・
  縦書き水平代替・offsetType 点近似・EllipseMarker rectangle 近似
- leaflet/gsimaps は fitBounds のアスペクト差と UI オーバーレイで厳密な
  ピクセル位置が一致しないため、位置は相対配置のみ見て線種・色・パターンを主判定とする
- シンボル・文字の物理 dpi 補正(表示倍率1.5)による大きさ差は判定から除外

## 参考: エンジン能力マトリクス

| 機能 | cesium | maplibre | openlayers | leaflet | navara | gsimaps |
|---|---|---|---|---|---|---|
| 25d 押出し | ○ entity | ○ fill-extrusion | ✗ | ✗ | ○ extrudedHeight | ✗ |
| heatmap | ○ heatmap.js | ○ heatmap 層 | ○ HeatmapLayer | ○ leaflet.heat | ✗ | ✗ |
| pointCluster | ○ EntityCluster | ○ cluster | ○ ClusterSource | ○ markercluster | ✗ | ✗ |
| invertedPolygon | ○ 1枚マスク | ○ | ○ geometry差替 | ○ | ○ | ○ |
| パターン塗り | ○ ImageMaterial | ○ fill-pattern | ○ clip+drawImageタイル | ○ SVG pattern | △ 生成地物経路 | ✗ 単色 |
| RasterLine | ✗ | ○ line-pattern | ✗ | ✗ | ✗ | ✗ |
| LinearReferencing | ○ | ○ | ○ | ○ | ○ ラベルのみ(標点マーカー未実装) | ○ 標点+tooltip |

---

## 過去の時系列ログ(QGIS ↔ Canvas)

### QGIS ↔ Canvas スクリーンショット比較 検証結果

実施: qgis-spec スキル「QGIS↔Canvas スクリーンショット比較」手順（`compare.mjs`）
対象プロジェクト: `_qml_verify`（QGIS 実エクスポート由来 qmltest_* 31層）
範囲: `139.70,35.68,139.99,35.73`（EPSG:4326、QGIS setExtent 後の実キャンバス範囲
`139.70,35.6378445,139.99,35.7721068` を正として取得）
Canvas ビューポート: QGIS キャンバス実解像度 1556×888 / Cesium カメラ高度 22,716m
（2026-12-03 修正: 検証ページでは tilt を無効化し pitch=-90 真俯瞰。
中央緯線の投影幅が viewport 幅と一致するまで反復フィット）
背景条件: `NOBASE=1` でベースマップを隠し、QGIS と同じ白背景で比較
（gsimaps は iframe 内 tilePane を非表示化して同等条件にする）
対象エンジン: cesium / maplibre / openlayers / leaflet / navara / gsimaps（全6）

## 最新実機検証（2026-12-03・全31 qmltest 層）

対象: `web/projects/_qml_verify/canvas_data/qmltest_*.qml` 31層。実機 QGIS
（geo_driver・live pyeval）で1層ずつ solo 表示し、Canvas dev 版 `:8520`
（`C:\devin\kasugai_canvas\web` ライブ配信）と同じ白背景・同じ範囲でペア撮影した。
QGIS 実効範囲は `139.70,35.6378445,139.99,35.7721068`、画面は 1556×888、
Cesium カメラは真俯瞰 pitch=-90・高さ 22,716m。従来の pitch=-84 近似で発生した
位置ずれを解消するため、検証ハーネスでは tilt を無効化し、中央緯線の投影幅が
viewport 幅と一致するまで高さを反復補正した（`compare.mjs` 修正）。

機械確認: 31/31 層とも Canvas 側 solo 後に対象描画実体が存在し、他層漏れは
`others=0`（GeomGen_line/GradientFill/PointPatternFill は imagery 経路）。
ペア画像は `qgis-cesium-qmltest_*.png` / `canvas-cesium-qmltest_*.png`、
連結画像は `_contact_cesium_1.jpg` 〜 `_contact_cesium_4.jpg`、ピクセル集計は
`_analysis_cesium.txt/json`。以下は連結画像の目視判定。シンボル・文字の
物理 dpi 補正（表示倍率1.5）による大きさ差は判定から除外し、形状・配置・色・
パターンの再現可否を見た。

| レイヤー | 判定 | 2026-12-03 の実機観察 |
|---|---|---|
| AnimatedMarker | 許容近似 | 位置は一致。双方フォールバックだが QGIS=赤系・Canvas=青系で色は異なる |
| ArrowLine | **未対応** | QGIS=細い青の弧、Canvas=非常に太い青矢印帯。表現が別物 |
| CentroidFill | 許容近似 | 色・点数は一致。ただし Canvas は頂点平均で約28px西・33px南へ系統ずれ（面積重心ではない） |
| FilledLine | **未対応** | QGIS=緑の太い塗り帯、Canvas=細い緑線のみ |
| FilledMarker | 一致 | 橙マーカー位置・点数が一致 |
| GeomGen_fill | 一致 | 生成塗り矩形が一致 |
| GeomGen_line | 一致 | 生成ジグザグ線が一致 |
| GeomGen_marker | 一致 | 緑三角マーカー位置が一致 |
| GradientFill | 一致 | 青グラデーション矩形が一致 |
| InterpolatedLine | 一致 | 赤系補間線の位置・形状が一致（細部は近似） |
| LinearReferencing | **回帰** | QGIS=線に沿う少量ラベル、Canvas=画面全体への格子状 `0.00/0.42…` ラベル。以前の修正後一致から悪化 |
| Lineburst | 許容近似 | 位置は一致し青→黄も出るが、QGISより太く色分離が強い |
| LinePatternFill | **未対応** | QGIS=密な斜線ハッチ、Canvas=疎で太い青短線。間隔・太さが大きく異なる |
| MarkerLine | 一致 | 紫線上マーカーの位置が一致 |
| MaskMarker | 一致 | 双方無描画（マスク専用なので正しい） |
| PointPatternFill | 一致 | 紫系ドットパターンが一致（粒径は1.5倍補正込み） |
| RandomMarkerFill | **未対応** | QGIS=疎な小緑点、Canvas=密な大緑円。密度・サイズが別物 |
| RasterFill | **未対応** | QGIS=グレーの細密ラスタ点、Canvas=大きな橙円パターン。色・サイズが別物 |
| RasterLine | **未対応** | QGIS=細い点線風、Canvas=太い黒実線 |
| RasterMarker | 許容近似 | 位置は一致。画像フォールバックの見た目が QGIS=小さいグレー/疑問符、Canvas=橙円で異なる |
| ren_25d | **未対応** | QGIS=茶系の2.5D建物、Canvas=青い平面矩形（押出し再現なし） |
| ren_embedded | 一致 | 双方無描画 |
| ren_graduated | 一致 | 段階色・位置が一致 |
| ren_heatmap | 許容近似 | 淡い紫ブロブ位置は一致。カーネル形状は近似 |
| ren_inverted | 一致 | 緑マスクと白抜き矩形が一致 |
| ren_merged | 一致 | 双方無描画 |
| ren_pointcluster | 一致 | クラスタ/個点の色・位置が概ね一致 |
| ren_pointdisp | **回帰** | QGIS=橙リング分散、Canvas=ほぼ元位置の小点のみ。グルーピング/リング配置が機能していない |
| ShapeburstFill | **未対応** | QGIS=中心が白く抜ける放射状シェイプバースト、Canvas=端からの線形グラデーション |
| SVGFill | **未対応** | QGIS=小SVG円の反復タイル、Canvas=ポリゴン毎の大きな1円 |
| VectorField | 一致 | 赤矢印の位置・向きが一致 |

集計: **一致15 / 許容近似5 / 未対応9 / 回帰2**。
今回の真俯瞰カメラ修正により、従来「一致」とされていた CentroidFill の
重心計算ずれ（頂点平均）と、LinearReferencing・pointDisplacement の
画面ピクセル→地図単位換算の問題が判別可能になった。

QGIS 4.4 系は `web/verify/qml-44/verify.mjs` を再実行し **18/18 PASS**。
Static DD の期待値は線幅整数px丸め（`ceilWidthPx`）導入済みの現在仕様に合わせ
`3mm→12px` へ更新した。

## QGIS 4.4 新規項目ペア検証（2026-12-02）

対象: 実機 QGIS 4.4.0-Auckland で作成した `web/verify/qml-44/` 4層
（`qmltest_44StaticDD`/`qmltest_44MarkerExtra`/`qmltest_44HashExtra`/`qmltest_44CatMulti`）。
実機 QGIS（pid 23784・geo_driver :50453）と Canvas `:8520` を同範囲・白背景でペア撮影。

| レイヤー | 判定 | 備考 |
|---|---|---|
| qmltest_44StaticDD | 一致 | DD Static(type=1) `val=3` の線幅が QGIS と同じ太さで描画 |
| qmltest_44MarkerExtra | 一致 | trim 20%/80%・extraItems 3点（0/45/90°）・通常間隔が一致。Cesium はカメラ m/px 推定で画面単位間隔をズーム追随再配置 |
| qmltest_44HashExtra | 一致 | trim/extraItems 位置・角度・刻み長・通常間隔が一致。`offsetPos` 57.3倍バグ修正済み。Cesium は画面ピクセル相当長をズーム追随 |
| qmltest_44CatMulti | 一致 | `<val type="long">` 複数値カテゴリで cls=1/2 が同色、cls=3 が「その他」色 |

機械検証: `node web/verify/qml-44/verify.mjs` = **18/18 PASS**
（compile・共有2D展開・Cesium entity 座標/回転/長さ・2D3エンジン smoke）。
Cesium/MapLibre/OpenLayers/Leaflet の4エンジンで QGIS ペア画像を撮影済み
（`qgis-<engine>-qmltest_44*.png` / `canvas-<engine>-qmltest_44*.png`）。
MarkerExtra/HashExtra は4エンジンとも trim・extraItems・画面ピクセル間隔が
視覚的に一致。Cesium はカメラ m/px から再配置、Leaflet は zoomend に生成地物を
再生成してズーム追随する。

## 判定ルール

- **一致**: 形状・色・配置が目視で同じ（微差は許容）
- **許容近似**: 表現意図は再現されるが手法が異なる（近似であることを警告・文書化済）
- **未対応**: QGIS では描画されるのに Canvas で無描画/別物
- **回帰**: 以前動いていたものが壊れた

## Cesium 全34層ペア判定（2025-XX 再撮影・全層 `others=0` でクリーン）

| レイヤー | 判定 | 備考 |
|---|---|---|
| AnimatedMarker | 許容近似 | 画像が一時パスで読めず円フォールバック(青)。位置・形状一致(アンカー修正後) |
| ArrowLine | **未対応近似** | QGIS=弧状+矢羽根+太線、Canvas=細ジグザグのみ |
| CentroidFill | 一致 | 重心マーカー位置・色一致 |
| FilledLine | 一致 | |
| FilledMarker | 一致 | 橙菱形×6 位置一致(anchor_point enum 修正で正規化) |
| GeomGen_fill | 一致 | 生成塗り矩形一致 |
| GeomGen_line | 一致 | `reverse($geometry)` 対応後、ジグザグ位置一致(線幅はやや太め近似) |
| GeomGen_line_xyz | — | QGIS プロジェクトに無し(xyz タイル経路) |
| GeomGen_marker | 一致 | 緑三角×6 位置一致(anchor 修正で正規化) |
| GradientFill | 一致 | imagery 経路で青グラデ矩形一致 |
| GradientFill_xyz | — | 同上 |
| InterpolatedLine | 許容近似 | 線形・色・太さ一致、補間段差がやや粗い |
| LinearReferencing | **一致** | ソース単位 interval 修正済。「0.02…0.12」ラベル分散配置が QGIS と一致 |
| Lineburst | 許容近似 | w1/w2 未設定(NaN幅)を修正し青→黄グラデ線描画。QGIS は 1.2mm 細線で2色が混色しグレーに見える |
| LinePatternFill | 一致 | |
| MarkerLine | 一致 | 紫線+頂点マーカー一致 |
| MaskMarker | 一致 | 両者無描画(マスク専用シンボルのため可視出力無しが正しい) |
| PointPatternFill | 一致 | imagery 経路で紫ドットパターン一致 |
| PointPatternFill_xyz | — | 同上 |
| RandomMarkerFill | 一致 | ランダム緑マーカー(seed 決定論) |
| RasterFill | 一致 | |
| RasterLine | 一致 | |
| RasterMarker | 許容近似 | 画像読めず円フォールバック(QGIS 側も「?」グリフ)。位置一致 |
| ren_25d | **未対応近似** | QGIS=グレー建物×4、Canvas=無描画(3D Tiles ドレープ併用で押出無効) |
| ren_embedded | 一致 | 両者無描画(QGIS 4.0.1: polygon+line 既定シンボル→無描画、実機確認済) |
| ren_graduated | 一致 | 段階サイズ・色一致 |
| ren_heatmap | **許容近似** | 6ブロブ全出・QML ramp/radius/max_value 適用済。カーネル形状は h337 近似 |
| ren_inverted | **未対応** | QGIS=緑マスク+白抜き×4、Canvas=無描画(反転マスク未実装) |
| ren_merged | 一致 | 両者無描画(merged+categorized 内側シンボルが非描画型) |
| ren_pointcluster | 一致 | centerSymbol バッジ(赤丸+件数)実装済・件数/配置一致 |
| ren_pointdisp | 一致 | Ring placement 実装済(QGIS C++ 式: r=max(d/2,n·d/2π)+add)。リング・中心・色一致 |
| ShapeburstFill | 一致候補 | 要詳細比較 |
| SVGFill | **未対応近似** | QGIS=SVG円タイル反復、Canvas=1枚ストレッチ(OL では一致) |
| VectorField | 一致 | 矢印ベクトル一致 |

## 今回実装した QML 準拠改善（web/cesium・shared）

1. **pointCluster centerSymbol**（`qml-style.js`+`app.js`）
   - `<symbol name="centerSymbol">` を cluster spec にパース保持
   - `style.badgeCanvas(count)`: `@cluster_size`/`@cluster_color` 変数を一時
     リゾルバで供給し centerSymbol を canvas 化（`markerLayersToCanvas`）
   - EntityCluster のバッジを QML シンボル化。無指定時は従来ピンへフォールバック
   - 検証: 赤丸「7」バッジが QGIS と一致

2. **pointDisplacement**（`app.js` `applyPointDisplacement`、新規）
   - QGIS C++ `QgsPointDisplacementRenderer::calculateSymbolAndLabelPositions` を移植:
     - Ring: `r = max(diag/2, n·diag/2π) + circleRadiusAddition`、第1点は下端(角度0)
     - ConcentricRings: 初環 `centerDiag/2+diag/2`、k環目 `+(k-1)·diag+k·add`、
       各環 `floor(2πr/diag)` 点
     - Grid: `gridSize=⌈√n⌉`+調整、間隔 `((centerDiag+diag)/2+diag)/2+add`、中央揃え
   - `circleColor`/`circleWidth`/`circleRadiusAddition` を spec パース追加し
     輪郭円・グリッド線をポリラインで描画（`drawCircle`/`drawGrid` 相当）
   - centerSymbol を重心に描画。グルーピングは tolerance をロード時カメラ縮尺の
     m/px で度換算（QGIS はズーム毎再計算→ここだけ固定値の近似、要ドキュメント）
   - 検証: 7点リング+赤中心+薄グレー円が QGIS と一致

3. **heatmapRenderer**（`app.js` `buildHeatmapDataSource`）
   - `style.heatmap` から `radiusPx`/`maxValue`/`weightFn`/`ramp` を適用
     （従来は固定 radius=24・固定 gradient）
   - 検証: 6ブロブ全て QGIS と同位置・同色調（残差: h337 カーネルと
     地理矩形画像のズームスケール差→QGIS はスクリーン固定カーネル）

4. **比較ハーネス**（`compare.mjs`）
   - QGIS 実キャンバス範囲を逆変換取得→実ピッチでの4隅投影フィットで
     カメラ高を反復決定（従来は pitch=-90 前提で外周フィーチャが画面外に漏れた）
   - `NOBASE=1`: solo 撮影時にベースマップ+タグ無し imagery を隠し白背景化
   - solo を `ds.show` ではなく `item.visible` 切替で実施（rebuild/reslice 耐性）
   - imagery 経路レイヤーを `_kasugaiLayerId` タグ付け+solo/diag 対象化
   - ターゲット判定を ds+primitive+imagery の全描画経路で行い
     `setLayerVisible` フォールバック誤爆（全 rebuild 誘発）を解消

## 追加修正(2回目検証ラウンド: anchor/reverse/Lineburst 幅)

1. **マーカーアンカー点の enum 解釈バグ**(`shared/qml-style.js` `markerOffsetPx`)
   - `horizontal_anchor_point`/`vertical_anchor_point` は QML で enum 整数
     (0=Left/Top, 1=Center, 2=Right/Bottom)だが、0..1 小数として解釈され
     `"1"`(中央)に `(1-0.5)*sizePx` の誤オフセットが付いていた
   - 結果、**全マーカーが右下へ sizePx/2 ずれ**、canvas 上では菱形・円の
     右下1/4のみ描画(扇形に見えた)。整数 0..2 → frac=n/2 で正規化し、
     `(0.5-frac)*sizePx` でオフセット適用に修正(符号もコメントと整合)
   - 影響: FilledMarker/AnimatedMarker/GeomGen_marker 等、全マーカー層の
     位置ずれと部分欠落が解消。2D エンジンも共通コードのため同様に改善

2. **`reverse($geometry)` 未対応**(同上 `evalGeomExpr`、GeomGen_line が無描画)
   - `reverse` case 追加(リング/パート毎に座標順反転)。本体線を隠す
     GeometryGenerator で生成ジオメトリが null になり全面空白だったのを修正

3. **Lineburst NaN 幅**(同上 `buildLineDecor`、全エンジン無描画)
   - `{kind:"interpolated"}` に w1/w2 が無くポリライン幅 NaN→不可視。
     `line_width` から w1=w2 を計算して返すように修正
   - 防御: `renderInterpolatedLine`(cesium)と `interpolatedToOlStyles`(OL)で
     w1 非有限時に 1 へフォールバック

## 全6エンジン横断の最新実機検証（2026-12-03・31層×6エンジン）

前節の Cesium 詳細判定に加え、同じ `_qml_verify` 31層を maplibre /
openlayers / leaflet / navara / gsimaps でも1層ずつ solo 表示し、
QGIS 実機画像とペア撮影した。各エンジン **31/31 枚の撮影完了**。
ペア画像は `qgis-<engine>-qmltest_*.png` / `canvas-<engine>-qmltest_*.png`、
連結画像は `_contact_<engine>_1.jpg` 〜 `_4.jpg`、集計 JSON は
`_analysis_<engine>.json`。

判定は連結画像の目視。leaflet/gsimaps は fitBounds のアスペクト差と
UI オーバーレイにより QGIS と厳密なピクセル位置が一致しないため、
位置は相対配置のみ見て、線種・色・パターン・描画有無を主判定にした。
navara は NOBASE 指定でも beige の地球面が残るため、白率/色数の機械値は
比較に使えない。gsimaps も操作 UI と十字カーソルが画像に入る。

記号: **◎=一致 / ○=許容近似 / △=大きな差異または部分的描画 / ×=未描画・誤描画**。
QGIS 側が無描画で Canvas も無描画の場合は「◎(無描画)」。

| レイヤー | MapLibre | OpenLayers | Leaflet | Navara | GSI Maps |
|---|---|---|---|---|---|
| AnimatedMarker | ○ 位置一致・青円fallback | ○ 同左 | △ 青円fallback・frameずれ | △ 1点のみ可視 | ○ 青円fallback |
| ArrowLine | ○ 弧は一致・矢印なし | ○ 弧は一致・矢印なし | ○ 細い弧・矢印なし | × 無描画 | △ かすかな弧のみ |
| CentroidFill | ◎ | ◎ | ◎ | × 無描画 | ◎ |
| FilledLine | ◎ | ◎ | ◎ | × 無描画 | ◎ |
| FilledMarker | ◎ | ◎ | ◎ | △ 微小1点のみ | ◎ |
| GeomGen_fill | ○ 形状一致・色が淡い | ◎ | ◎ | △ 枠線のみ | ◎ |
| GeomGen_line | × 無描画 | × 無描画 | × 無描画 | × 無描画 | × 無描画 |
| GeomGen_marker | ◎ | ◎ | ◎ | × 無描画 | ◎ |
| GradientFill | × 無描画 | × 無描画 | × 無描画 | × 無描画 | × 無描画 |
| InterpolatedLine | × 無描画 | ◎ | ◎ | × 無描画 | ◎ |
| LinearReferencing | △ ラベル過剰/配置ずれ | △ ラベル過剰/配置ずれ | ○ ラベル分布は近似 | △ ラベルのみ | ○ 淡いラベル分布 |
| Lineburst | × 無描画 | ○ 青→黄が出る | ○ 青→黄が出る | × 無描画 | ○ 青→黄が出る |
| LinePatternFill | △ 密斜線でなく疎ドット | △ 密斜線でなく規則ドット | △ 橙縦縞に化ける | × 無描画 | × 無描画 |
| MarkerLine | △ 過密な連続点 | ◎ | ◎ | × 無描画 | ◎ |
| MaskMarker | × 黒点を誤描画 | × 微小点を誤描画 | × 黒点を誤描画 | ◎(無描画) | × 黒点を誤描画 |
| PointPatternFill | × 無描画 | × 無描画 | × 無描画 | × 無描画 | × 無描画 |
| RandomMarkerFill | △ 規則的な密グリッド | △ 規則的な密グリッド | △ 橙縦縞に化ける | × 無描画 | × 無描画 |
| RasterFill | △ 橙色の密パターン | △ 橙色の密パターン | △ 橙縦縞に化ける | × 無描画 | × 無描画 |
| RasterLine | × 無描画 | △ 太い黒実線 | × 無描画 | × 無描画 | × 無描画 |
| RasterMarker | △ 橙円fallback | △ 橙円fallback | △ 橙円fallback | △ 赤橙点fallback | △ 橙円fallback |
| ren_25d | △ 青い平面矩形 | △ 青い平面矩形 | △ 青い平面矩形 | ○ 青い押出し（色不一致） | △ 青い平面矩形 |
| ren_embedded | × 赤枠を誤描画 | × 赤枠を誤描画 | × 赤枠を誤描画 | × 赤枠を誤描画 | × 赤枠を誤描画 |
| ren_graduated | ◎ | ◎ | ○ 色は概ね一致 | △ ごく少数点のみ | ○ 色は概ね一致 |
| ren_heatmap | × 無描画 | △ 赤/緑の点に化ける | ○ 淡い紫ブロブ | × ほぼ無描画 | △ 微小灰点 |
| ren_inverted | ○ 穴は出るが抜きが弱い | △ 穴が白抜きにならない | ○ 穴は出る | △ 半透明矩形のみ | △ 濃緑マスク・穴不明瞭 |
| ren_merged | ◎(無描画) | ◎(無描画) | × 青枠を誤描画 | ◎(無描画) | × 青塗りを誤描画 |
| ren_pointcluster | △ 青点・cluster表現なし | △ 青点・cluster表現なし | △ 青点・cluster表現なし | △ 2点のみ | △ 単点のみ |
| ren_pointdisp | △ 青点・分散なし | △ 青点・分散なし | ○ 橙点だがリング不完全 | △ 2点のみ | △ 橙単点のみ |
| ShapeburstFill | △ 縞状/線形グラデ | △ 縞状/線形グラデ | △ 橙縦縞に化ける | × 無描画 | × 無描画 |
| SVGFill | ○ 円タイルだが大きい | ○ 円タイルだが大きい | △ 橙縦縞に化ける | × 無描画 | △ 空矩形/枠のみ |
| VectorField | ◎ | ◎ | ◎ | △ 1本のみ | ○ 赤矢印は出るが粗大 |

### エンジン別の要点（2026-12-03 版）

- **OpenLayers**: 2D エンジン中最も安定。基本線/面、InterpolatedLine、
  Lineburst、MarkerLine、graduated、VectorField は概ね一致。一方で
  GeomGen_line / GradientFill / PointPatternFill は無描画、RasterLine は
  太い黒実線、heatmap は赤緑点化、inverted の穴が白抜きにならない。
- **MapLibre**: 基本ジオメトリは描画されるが、InterpolatedLine/Lineburst/
  heatmap が無描画。Raster/Random 系は規則的な密グリッド、LinePattern は
  疎ドット化。SVGFill の反復円は出るが粒径が大きい。
- **Leaflet**: InterpolatedLine/Lineburst/heatmap は比較的よく出る。
  ただし複数のパターン塗り（LinePatternFill/RandomMarkerFill/RasterFill/
  ShapeburstFill/SVGFill）が同じ橙縦縞へフォールバックする共有問題がある。
  ren_merged を青枠で誤描画する。全体に frame ずれがあり、ピクセル IoU は
  低く出るが、これはスタイル差そのものではない。
- **GSI Maps**: simplestyle/sakuzu 経由で基本線・点・面は描画されるが、
  パターン塗りと Gradient/PointPattern はほぼ無描画。VectorField は
  赤矢印として出る。inverted/merged/embedded は誤った面描画になりやすい。
  UI と十字カーソルが撮影画像へ混入する。
- **Navara**: QML 2D スタイル再現は現状かなり限定的。ren_25d は唯一
  押出しらしい立体になるが青色で、大半の線/パターン塗りは無描画。
  LinearReferencing はラベルのみ、inverted は半透明矩形のみ。
  背景が beige のままで白背景比較条件を満たせていない。

なお、2026-12-03 の実行ログでは6エンジンとも `DONE` まで到達し、
`canvas-<engine>-qmltest_*.png` が各31枚生成されていることを確認した
（cesium/maplibre/openlayers/leaflet/navara/gsimaps = 31 shots, done=1）。

## （旧記録・2026-12-03 全6エンジン再検証で更新）他5エンジン ペア判定

### エンジン別・重点層マトリクス

同一 spec でもエンジンで再現度が異なるためエンジン別に記録。
未記載の標準層（FilledMarker/CentroidFill/MarkerLine/各 Fill 等）は全エンジンで
ジオメトリ・基本色が描画されることを確認（Cesium 判定表と同傾向）。

| レイヤー | MapLibre | OpenLayers | Leaflet | Navara | GSI Maps |
|---|---|---|---|---|---|
| ren_inverted | **一致**(緑マスク+穴) | **一致**(緑マスク+穴) | **一致**(緑マスク+穴) | 差異(淡矩形のみ・マスク無し) | 差異(淡緑矩形・マスク無し) |
| ren_25d | 未対応近似(輪郭のみ) | 未対応(無描画) | 近似(平坦青矩形) | 未対応(無描画) | 近似(平坦青矩形) |
| ren_embedded | 差異(赤縁を描画) | 差異(赤縁を描画) | 差異(塗り+赤縁) | 差異(微少描画) | 差異(塗り+赤縁) |
| ren_graduated | 一致 | 一致 | 一致 | 差異(微小1点のみ) | 一致 |
| ren_heatmap | 未対応(無描画) | 差異(既定ramp強すぎ・QML ramp未適用) | 一致(薄紫ブロブ6個) | 未対応(微小点) | 差異(青点として描画) |
| ren_pointcluster | 近似(青丸バッジ「7」+単点・centerSymbol非適用) | 差異(左上に巨大赤バッジ・位置不良) | 近似(青丸バッジ「7」+単点5) | 差異(微小点のみ) | 差異(クラスタ無し・単点6) |
| ren_pointdisp | 近似(クラスタ近似・青バッジ「6」) | 差異(単点のみ) | 近似(クラスタ近似・橙バッジ「6」) | 差異(微小点) | 差異(単点6・displacement無し) |
| GeomGen_marker | 近似(青点4・生成位置一致) | 未対応(無描画) | 差異(6点=元地物描画・位置不一致) | 未対応(無描画) | 差異(6点=元地物描画) |
| MaskMarker | 差異(赤点5を可視描画) | ほぼ一致(微小残存点のみ) | 差異(赤点6) | 差異(微小赤点) | 差異(赤点6) |
| SVGFill | **一致**(橙円タイル反復) | **一致**(橙円タイル反復) | 差異(縦縞パターン) | 未対応(無描画) | 差異(単色塗り) |
| ArrowLine | 未対応近似(直線のみ) | 未対応近似(直線のみ) | 未対応近似(直線のみ) | 未対応(無描画) | 未対応近似(直線のみ) |

### エンジン別まとめ

- **MapLibre**: 2Dエンジン中最も再現度高い。inverted/SVGFill 完全一致、
  cluster/displacement はクラスタ近似（centerSymbol 未適用・リング無し）
- **OpenLayers**: inverted/SVGFill 一致。pointcluster のバッジ位置・サイズが
  破綻（左上に巨大バッジ）、displacement は単点化、heatmap は OL 既定 ramp で
  QML ramp 未適用、GeomGen_marker/ren_25d 無描画
- **Leaflet**: inverted/heatmap/graduated 一致。GeomGen_marker は生成せず元地物を
  描画（6点）、SVGFill が縦縞、displacement はクラスタ近似
- **Navara**: 3D 地球エンジンのため2D QML 再現度が最も低い。点は微小化・大半が
  表示されず、線・パターン塗りは無描画。ren_inverted は淡矩形として部分的に
  表示されるのみ。`setCamera`+`distance` 指定でカメラ配置は正確（修正済）
- **GSI Maps**: sakuzu(作図)注入で全ジオメトリは描画されるが QML スタイルは
  simplestyle 近似に留まる。cluster/heatmap/displacement/inverted 未対応、
  GeomGen_marker は元地物描画、SVGFill 単色塗り

### 白率解析で追加検出した差異（全ペア機械走査＋目視確認）

全186ペアを非白率で機械走査し、面積差が大きい層を目視確認した結果:

- **PointPatternFill**: maplibre/openlayers/leaflet/gsimaps **無描画**（cesium のみ imagery 経路で一致）
- **GradientFill**: maplibre/openlayers/leaflet **無描画**（cesium は一致・gsimaps 単色塗り）
- **GeomGen_line**: 2D 全エンジン**無描画**（cesium のみ imagery 経路で描画）
- **CentroidFill**: leaflet/gsimaps は重心マーカーでなく**ポリゴン塗りを誤描画**
- **ren_merged**: leaflet/gsimaps **過剰描画**（QGIS は無描画＝merged+非描画系内側シンボル）
- **LinearReferencing**: **修正・検証済み**。`interval` は**ソース座標系の
  map units**（`visitPointsByRegularDistance` が未変換座標で計測）で、
  EPSG:4326 では度。旧実装はメートル換算で interval=0.02 を 0.02m と
  解釈しており、ラベル値（「2,900」「599」等のメートル値）・配置ともに
  QGIS と相違していた。**`decor.interval` をソース単位でサンプルするよう
  全経路を修正**（`linRefSamplesGeojson` は度空間でサンプル→オフセットのみ
  メルカトル m 空間で適用、OL は 3857→4326 逆変換してサンプル、Cesium は
  cartographic 度空間の `linRefSamples3D` を新設）。検証画像:
  `canvas-{cesium,maplibre,openlayers,leaflet,navara}-qmltest_LinearReferencing.png`
  — 5エンジンとも QGIS と同じ「0.02,0.04,…,0.12」の度単位ラベルを線に沿って
  分散配置（navara はマーカー無し・ラベルのみ）。**gsimaps は linref 未実装で
  基線のみ描画**（QGIS は基線を描かないため差異として残る）
- 小地物層（VectorField/CentroidFill の maplibre・OL 等）は非白率が UI ベースライン
  以下で機械判定不可 → 個別目視が必要

### 未検証として残る項目

- **AnimatedMarker**: **宣言済み未対応**（qml-style.js が「先頭フレームのみ
  静止表示です(アニメーション未対応)」を warning 出力）。時系列比較の
  実施価値は実装追加後
- **ズーム依存挙動**: cesium pointdisp を全範囲/4倍ズームで撮影済み
  （`canvas-cesium-qmltest_ren_pointdisp_zoom{1,4}.png`）。グルーピング/
  リング半径はロード時縮尺で固定の既知近似を実測で確認（ズーム後も
  リング構成は変わらない）。QGIS は縮尺毎にリグループするため差異は
  既知近似として継続
- **VectorField**: 2Dエンジンでの描画有無がベースライン以下で未確定
- **ren_25d 単独動作**: 本プロジェクトは 3D Tiles ドレープ併用。ドレープ無し
  プロジェクトでの 2.5D 押出挙動は未検証
- **ren_25d QGIS 側スクリーンショット**: 高さ/角度はレンダラ属性でなく
  **レイヤ変数** `qgis_25d_height`/`qgis_25d_angle` に保持される
  （`Qgs25DRenderer::save` はシンボルのみ出力）。変数未設定では
  `extrude()`/`translate()` が NULL を返し床の SimpleFill のみ描画
  = 以前観測した「グレーボックス×4」の正体。`saveNamedStyle` は変数を
  `<customproperties>` の `variableNames`/`variableValues` として出力するため
  **Canvas 側も消費可能**。変数を設定して描画トリガーしたところ
  **QGIS セッションが3連続で死亡**（15212=GUIスレッドdeadlock後kill、
  15996/13656=25dレンダー直後にプロセス消失）→ **QGIS 4.0.1 の 2.5D
  レンダー自体が不安定**と疑われ、実表示ペアの取得は次セッションで再試行
- **CDN ホスト版**: kasugai-canvas-web への同期・ホスト側実表示は未実施
- QML warnings 出力確認（未対応項目が console warning されるかの監査）

### ハーネス側の修正（本サイクルで追加）

- 非cesium `fitBounds(w,s,e,n)` 4引数シグネチャに統一（gsimaps 公開 API を変更済）
- navara: `flyTo` のドリフトを `setCamera`+`distance` 即時配置に変更
- gsimaps NOBASE: GSI タイルは `setBasemap("none")` 対象外のため iframe 内
  `.leaflet-tile-pane` を style 注入で非表示化。iframe 再読込で document が
  差し替わると注入 style が detached になるため `ownerDocument===d` を毎回確認
  （pointcluster 以降でスタイルが外れていた問題を修正）
- gsimaps: ベクタは `G.SakuzuListItem` 経由で描画。`setVisible(false→true)` の
  地図復帰は正常動作を確認（probe-gsimaps3）
- leaflet NOBASE: `.leaflet-tile-pane` 隠しでは効かない（ベースマップは
  deck ドレープキャンバスに描画される）。`setBasemap("none")` +
  `#drape-tiles3d-basemap` チェック OFF の併用で白背景化
- **pyeval 内で `mapCanvas().grab()`/`waitWhileRendering()` を呼ばない**
  （pyeval は GUI スレッドで実行され、レンダリング完了待ちが自分自身を
  ブロックしてデッドロック=セッション破壊）。撮影はドライバの
  `screenshot` コマンド経路を使う
- ドライバ選別: 複数 live dir がある場合 `status` 応答+レイヤ数スコアで
  目的プロジェクトのセッションを選択（死 dir・無関係プロジェクトを回避）
- **Canvas ポート区別**: `8510` はインストール版 `C:\kasugai\kasugai_canvas`
  のスナップショット配信（同期しないとコード変更が反映されない）、
  `8520` は dev 版 `server/target/debug` で `C:\devin\kasugai_canvas\web`
  をライブ配信。開発中コードの検証は 8520 を使い、確定後に
  `C:\kasugai` 側へファイル同期する（Canvas 専用撮影は
  `_canvas_only.mjs` で `CANVAS_PORT`/`NOBASE`/`kasc:` プロジェクト指定可）
- 旧 interval メートル解釈時、Cesium は `samplePolylinePositions` の無上限
  ループで 1m 間隔×全線分の標点を生成しページが永久ブロック→クラッシュ
  していた。`linRefSamples3D` は max=500 上限付きで解消

## 残課題（未対応・近似として明記）

| 項目 | 状態 |
|---|---|
| `ren_inverted` 反転マスク | **maplibre/openlayers/leaflet は一致**。Cesium 無描画・navara/gsimaps マスク無し |
| `ren_25d` | 3D Tiles ドレープ併用時は押出無効(既知)。2Dエンジンは平坦近似。`variableNames`/`variableValues` で高さ/角度を QML から取得可能 → extrude/translate の実装余地あり |
| `LinearReferencing` | **修正済み**: interval をソース座標単位(4326=度)でサンプル。cesium/maplibre/OL/leaflet/gsimaps は QGIS と一致。gsimaps は課題11で標点マーカー可視化+ラベル右配置を実装。navara はラベルのみ(標点マーカー未実装・残課題) |
| `GeomGen_marker` | maplibre のみ生成位置描画。leaflet/gsimaps は元地物を描画、他は無描画 |
| `MaskMarker` | Canvas が可視描画。QGIS はマスク専用で無描画 → **全エンジンで描画抑制が必要** |
| `ArrowLine` | 矢羽根・曲線化なし（既知近似）。navara は線自体が無描画 |
| `SVGFill` | maplibre/openlayers はタイル反復で一致。Cesium ストレッチ・leaflet 縦縞・gsimaps 単色 |
| `ren_embedded` | QGIS は polygon+line で無描画。Cesium のみ一致、他エンジンは縁/塗りを誤描画 |
| pointDisplacement ズーム連動 | グルーピング/リング半径がロード時固定(Cesium)。2Dエンジンはクラスタ近似 |
| pointCluster centerSymbol | Cesium のみ QML シンボルバッジ。2Dエンジンは既定色バッジ、gsimaps/OL は不良 |
| *_xyz 3層 | QGIS 側に対応レイヤが無いためペア対象外 |

## 方法上の確認事項（今回の実行で確立・追加）

- `#load-progress` は複数バッチで再表示される → 連続 hidden の確認が必須
- `camera.setView` は進行中の `flyTo` をキャンセルしない →
  `getCamera().height` が目標±2%で2連続安定するまで再適用するループが必要
- QGIS キャンバス実サイズ（`iface.mapCanvas().size()`）を Playwright viewport に適用
- `ds.show` 直接操作は `item.visible` 復元で巻き戻る → solo は `item.visible` 切替
- rebuild 発火源の特定手順: `kasugaiApi` 全メソッドと `imageryLayers.removeAll` を
  ラップして呼出元スタックを記録する計装が有効（本件で API フォールバック誤爆を特定）
- エンジン差: 他エンジンは `kasugaiApi.fitBounds`＋`setLayerVisible`/checkbox で代替
- **同一 spec でもエンジンで再現度が異なる**。ペア比較は原則全エンジンで行い、
  判定はエンジン別に記録する

## SimpleLine プロパティ単位検証（2026-11-23・qgis_export プロジェクト）

- 対象: `qmltest_SimpleLine`（全27プロパティ非既定）＋ `qmltest_SimpleLineDD`
  （DD `outlineColor`/`outlineWidth` をフィールド `val` 式で設定）
- 経路: 実機 QGIS 4.0.1（PID 5052・geo_webview :8090）→ `GET /kasugai` →
  `C:\kasugai\kasugai_canvas\QGIS_projects\qgis_export`（13層・実エクスポート）
- 結果: **cesium / maplibre / openlayers / leaflet / navara 全5エンジン一致**
  - 破線（customdash 6;3;1.5;3 + use_custom_dash）・赤色・round cap/join・
    offset・trim・dash_pattern_offset が QGIS と同じ見た目で再現
  - DD: 青→赤の地物別グラデーション色＋太さ変化が QGIS と一致（全エンジン）
  - `qmlStyle.warnings` は2層とも全エンジンで空（未知プロパティ警告なし）
- 今回の修正: `EXPR_FUNCS` に `color_rgb`/`color_rgba` を追加
  （DD 色式の評価不能でベース色にフォールバックしていた問題を解消）
- 注意: DD 式の `$id` は geojson エクスポートに fid が載らないため null になる。
  検証用 DD 式はフィールド参照で書くこと（今回 `val` フィールドを追加して対処）
- 画像: `qgis-*-qmltest_SimpleLine[DD].png` / `canvas-*-qmltest_SimpleLine[DD].png`
  （NOBASE=1・QGIS 実解像度 1514×913・範囲 139.68,35.68,140.00,35.90）

## LIVE 検証: 実稼働 QGIS ↔ live Canvas 全エンジン（2026-XX-XX・ProjectFile.qgs）

- 経路: 起動中 QGIS 4.2.3（PID 7652・geo_webview :8089）→ `GET /live/kasc` →
  dev Canvas :8520 `?kasc=<live URL>`。**ファイルエクスポートを介さない完全 live 経路**
- フィクスチャ: `web/projects/_qml_verify/` の geojson+qml ペア 31層を
  `__qmltest_verify` グループとして起動中プロジェクトへ一時追加＋
  QGIS API 生成の追加9層（`__qmltest_extra`: rule/null/singleDD/ellipse/font/
  hashline/symlevel/scalevis/label）。検証後に両グループ除去・プロジェクト非保存
- QGIS 側基準画像: `QgsMapRendererSequentialJob` による同期オフスクリーンレンダ
  （非同期 `setItemVisibilityChecked` は再描画混在で不可）。白背景・範囲・
  ビューポート（1514×912）を QGIS 実表示と一致させたペア比較
- Canvas 側: NOBASE=1、solo は `item.visible`+ds/imagery 直接切替
  （`setLayerVisible` は rebuild 誘発で不使用）・`/api/command` ブロック
- 結果サマリ: **6エンジン × 31層、全層 solo 描画・PAGEERR 0**
  （navara のみ googlefonts へのアクセス CORS 警告2件・描画への影響なし）

### ペア画像・差分

- 画像: `live-{qgis,canvas}-<engine>-<layer>.png`（cesium 41組・他5エンジン各31組）
- コンタクトシート: `live-sheet-<engine>-{0..2}.png`
- 機械差分: `_diff-<engine>.txt`（白率ベース。UIベースライン ~3.3%/cesium 他）
  machine-OK: cesium 11/41, maplibre 5/31, openlayers 11/31, leaflet 12/31,
  navara 2/31, gsimaps 13/31 — 機械値は粗いため最終判定は目視

### 実 finding（今回修正）

- **`invertedPolygonRenderer` が Cesium で非描画 → 修正済**
  (`web/cesium/qml-render.js`)
  1. マスクポリゴンを `height=0` で通常 Primitive 化していたが、
     `scene.globe.depthTestAgainstTerrain = true`（app.js:92 常時ON）下で
     楕円体表面と同面になり深度競合で全体が非表示だった
     → `height` をカメラ高度比例の `CallbackProperty`（camH×0.01, 下限1m）へ
  2. 地物ごとに「外枠−自地物の穴」を作っていたため外枠が重なり半透明色が
     積算されていた（QGIS はレイヤ全体に1枚の補集合マスク）
     → ループ中はリング集約のみ行い、代表1エンティティへ
     「外枠−全地物リングの穴」の1枚マスクをループ後に設定
     （再適用時は `_qmlInvHier` で元ジオメトリ復元）
  - 修正後: QGIS と同等の「外側塗り＋地物だけ抜き」描画を確認
    （`_chk_inverted4.png`）

### エンジン別の不一致・近似（目視判定）

- **ren_25d**: QGIS 橙色系 vs Canvas 青系グラデの押出し表現（全エンジン近似・色不一致）
- **ArrowLine**: cesium/openlayers は太め弧状近似、maplibre/leaflet は単色線近似
  （宣言済み警告あり）/ gsimaps・navara は細い線
- **GeomGen_fill**: buffer 範囲が QGIS より小さく出る傾向（cesium/OL）。
  maplibre/leaflet は塗り抜けてアウトラインのみ描画
- **GradientFill**: 2D 系エンジンはグラデが細帯タイリング風に出る
  （QGIS は面内連続グラデ）。cesium は近い見た目
- **CentroidFill**: maplibre はポリゴンアウトラインのみ、leaflet は未描画、
  cesium/OL は点描画
- **ren_inverted (2D)**: 2D 系は `applyInvertedMaskGeojson` で正しく
  1枚マスク（maplibre/OL 確認）。色味はやや濃い差あり
- **ren_heatmap**: 非対応エンジンは点シンボル近似（宣言済み）。色味差あり
- **ren_merged**: maplibre でアウトライン矩形が残る（QGIS は統合表示）
- **LinearReferencing**: 距離標ラベルが 2D 系では疎な点表示のみ
- **MarkerLine**: maplibre/leaflet はマーカー間隔が疎・色付き線になる差
- **RasterLine**: fallback 色が leaflet/cesium で黒（QGIS 赤）—
  画像未ロード時の代替色差
- **navara**: ライン系は描画されるがポリゴン塗り系が描画されない
  （FilledLine は表示、GradientFill は空白）。白背景化も非対応
- **gsimaps**: ライン系は描画。複数の塗り系（GeomGen_fill/GradientFill/
  PointPatternFill/ShapeburstFill）が未描画
- **画像フォールバック系**（AnimatedMarker/RasterMarker/RasterFill/SVGFill/
  RasterLine）: フィクスチャの参照画像（Temp パス等）が存在しないため
  円/単色フォールバック — 意図通りの警告・挙動

### QML 警告カタログ（宣言済み近似・障害なし）

- ArrowLine/InterpolatedLine/LinearReferencing/Lineburst/MarkerLine/HashLine
  のエンジン別単色近似
- VectorField 矢印画像近似・MaskMarker 非描画（QGIS 準拠）
- embeddedSymbol 地物別上書き未再現・heatmapRenderer 点近似
- mergedFeatureRenderer 個別描画・pointDisplacement 距離近似
- GeometryGenerator 常用関数近似・25dRenderer 固定高さ近似
- ラベル obstacle 画面投影近似・縦書き水平代替・offsetType 点近似
- bufferNoFill 非対応エンジン警告・EllipseMarker symbol_name=rectangle 近似

### メモ

- `/live/style` 発行 QML は QGIS 4.2.3 自身のシリアライズ
  （QGIS4 新形式 prop 名もそのまま到達する経路を確認）
- `/live/file/` 配信 SVG/画像はブラウザ直接 fetch/Image で取得可
  （CORS 応答正常）。style-audit の `compileQmlStyle` 直接呼出しは
  画像未ロードなためフォールバック警告が出るが、実描画経路
  `loadQmlStyle`（プリロード付き）では DM_1 で警告0を確認
- `qmltest2_*`（追加9層）は rule/null/DD/ellipse/font/hashline/symlevel/
  scalevis/label を網羅し全エンジンで概ね整合（scalevis/null は正しく非表示）
- QGIS プロジェクトは非保存（dirty のみ残存＝復帰済状態）

## エンジン能力分類と未対応処理の整備（2025-XX-XX 追検証）

「未対応」項目を各エンジンの実 API/消費経路で照合し、**エンジン非対応
(ネイティブ API 不存在)** と **アダプタ実装ギャップ(エンジンは可能だが
配線不足)** を分類した。エンジン非対応は `QML_ENGINE_CAPS` テーブルで
能力宣言し、`compileQmlStyle(engine)` に対して「このエンジンでは未対応
です」形式の警告を出す。実装ギャップは共有展開ヘルパーで解消した。

### エンジン能力マトリクス（実コード調査結果）

| 機能 | cesium | maplibre | openlayers | leaflet | navara | gsimaps |
|---|---|---|---|---|---|---|
| 25d 押出し | ○ entity | ○ fill-extrusion | ✗ エンジン非対応 | ✗ 同 | ○ extrudedHeight | ✗ 同 |
| heatmap | ○ heatmap.js 矩形 | ○ heatmap 層 | ○ HeatmapLayer | ○ leaflet.heat | ✗ 点近似 | ✗ 点近似 |
| pointCluster | ○ EntityCluster | ○ cluster | ○ ClusterSource | ○ markercluster | ✗ | ✗ |
| pointDisplacement | ○ リング移植 | ○ 座標変位(今回実装) | ○ 同 | ○ 同 | ○ 同 | ○ 同 |
| mergedFeature | ✗ 全エンジン(宣言済み近似・地物跨ぎ dissolve なし) | | | | | |
| invertedPolygon | ○ 1枚マスク | ○ | ○ geometry差替 | ○ | ○ | ○ |
| GeometryGenerator | ○ | ○ | ○ | ○ | ○ | ○ |
| CentroidFill | ○ | ○ __kasc_cicon | ○ interiorPoint | ○ | ○ | ○ |
| ArrowLine | ○ 矢印ポリゴン | ○ 生成ポリゴン | ○ arrow rings | ○ 生成ポリゴン | ○ 生成ポリゴン | ○ 生成ポリゴン |
| MarkerLine/HashLine | ○ | ○ icon-image | ○ | ○ 生成点/刻み(今回実装) | ○ 同 | ○ 同 |
| RasterLine | ✗ | ○ line-pattern | ✗ | ✗ | ✗ | ✗ |
| LinearReferencing | ○ | ○ | ○ | ○ | ○ | ○ 生成点+tooltip |
| InterpolatedLine | ○ | ○ line-gradient | ○ | ○ 分割 | ○ 分割 | ○ 生成分割(今回実装) |
| パターン塗り(tile) | ○ ImageMaterial | ○ fill-pattern | ○ CanvasPattern | ○ SVG pattern | ✗ 単色 | ✗ 単色 |

✗ のうち **エンジン非対応**（ネイティブ能力なし）として警告処理したもの:
- 25dRenderer 押出し: openlayers / leaflet / gsimaps
- heatmapRenderer: navara / gsimaps（cesium は heatmap.js 画像矩形で実装済・警告解除）
- pointCluster: navara / gsimaps
- パターン塗り: navara / gsimaps（単色代替）
- RasterLine: cesium / openlayers / leaflet / navara / gsimaps
  （基線を fallback として残す。OL の decorOnly から rasterline を
  除外して不可視を解消）

### 追加実装（生成地物展開の拡張・第2弾）

`qmlExpandGeneratedFeatures` に `decor`/`displacement` オプションを追加し、
スクリーン px 基準装飾を TRIM_PX_TO_M(2.8m/px=縮尺1:1万換算)の固定サイズ
生成地物として展開（linref/trim と同規約の近似。ズームには追従しない
宣言済み近似）。

- **MarkerLine**: サンプル点へ回転付きマーカー点生成 → leaflet/navara/gsimaps
- **HashLine**: サンプル点へ tick 短線生成 → 同上
- **ArrowLine**: `arrowLinePolygonRings`（C++ straightArrow/curved 移植）で
  矢印ポリゴン生成 → maplibre/leaflet/navara/gsimaps
- **LinearReferencing**: 標点生成+`__kasc_lrt` ラベル → gsimaps
  （tooltip で里程表示。他エンジンは既存ネイティブ経路）
- **InterpolatedLine**: `splitInterpolatedGeojson` 24分割+補間色・幅 → gsimaps
- **pointDisplacement**: 近接点を重心基準リング/同心円/グリッドへ座標変位
  （`__qmlOrigGeom` 退避で再適用時も冪等）→ maplibre/OL/leaflet/navara/gsimaps
- **基線抑制**: 装飾レイヤ(MarkerLine/HashLine/ArrowLine/RasterLine/linref/
  interpolated/lineburst)は QGIS 同様実線を引かないため、
  leaflet/navara/gsimaps の spec 解決で「下位の実線レイヤがあればその
  スタイル、無ければストローク無し」に統一。maplibre の装飾抑制正規表現に
  arrowline/interpolated を追加
- **警告整理**: cesium heatmap を実装済みとみなし caps 修正。
  「ラインシンボル X は一部エンジンで単色近似です」汎用警告は、
  エンジンが該当装飾を実描画できる場合のみ除去（capabilities ゲート）

実測値（?project=_qml_verify・`_genfeat_probe.mjs`）:
- leaflet: MarkerLine +15 生成点 / ArrowLine +5 生成ポリゴン
- navara: 同上（useIds 経路）/ maplibre: ArrowLine +5 生成ポリゴン
- 全6エンジン page errors = 0

### 実装ギャップとして修正したもの（エンジン能力は存在）

- **GeometryGenerator(spec.gg) の 2D 全エンジン未消費**:
  共有 `qmlExpandGeneratedFeatures()`(qml-2d.js) を新設し、
  `evalGeomExpr` で生成ジオメトリを生成地物として展開。
  合成 spec を `feature.__qmlSpec` / `properties.__kasc_gspec`
  (navara は tiled geojson のため id 参照 `item._qmlGenSpecs`) に埋込み、
  各エンジンの per-feature spec 解決で優先参照させる。
  - maplibre: maplibreApplyQml 冒頭で展開→既存 `__kasc_*` 焼込み経路
  - openlayers: compiled 確定後に生成地物を vectorSource.addFeatures
  - leaflet/navara/gsimaps: 既存の地物展開ブロックへ追加
  - 実測: GeomGen_fill=+4 ポリゴン / GeomGen_marker=+6 点 /
    CentroidFill=+4 点（leaflet/navara/gsimaps/maplibre/OL で確認）
- **CentroidFill の leaflet/navara/gsimaps 未描画**:
  同ヘルパーで interior 点（外周重心→内部走査）生成地物に展開
  （maplibre/OL/cesium は既存ネイティブ経路を維持）
- **invertedPolygon の gsimaps 未適用**:
  `applyInvertedMaskGeojson` を描画コピーへ適用（元 _geojson 不変）
- **`evalGeomExpr` centroid 系の座標バグ**:
  `{type:"Point", coordinates:{lng,lat}}` を返していた
  （geomCentroid はオブジェクト返却）→ `[c.lng, c.lat]` に修正。
  cesium 側でも centroid() 式の GG が無描画だった潜在バグ

### エンジン別警告の発火確認（実パス loadQmlStyle）

- navara heatmap: `heatmapRenderer はこのエンジンでは未対応です(点シンボルで近似)`
  （汎用文は自動除去）
- leaflet/OL/gsimaps 25d: `25dRenderer の押出しはこのエンジンでは未対応です(平面に描画)`
- page errors: 全エンジン 0

### 残存する宣言済み近似（エンジン非対応）

- mergedFeatureRenderer の地物統合（全 Web エンジンで dissolve 不可）
- AnimatedMarker のアニメーション（静止先頭フレーム）
- RasterLine の画像繰り返し（maplibre 以外。基線 fallback で可視を維持）
- GradientFill 等の連続グラデ（タイルタイリング近似）
- 生成装飾の固定サイズ性: MarkerLine/HashLine/ArrowLine の生成地物は
  縮尺1:1万換算の固定サイズ近似で、ズームに追従しない
  （QGIS のスクリーン px 指定を地図単位へ換算したもの）

## Cesium 再比較（2026-11-24・軽量プロジェクト版・全層 others=0）

プロジェクトを軽量化(90MB gpkg 除去→読込 17s)後に全31層を再撮影。
各層 `target ents=N shown=N others=0` でクリーン取得(初層のみ一過性 LEAK→自己解消)。
bbox は従来値 `139.70,35.68,139.99,35.73` のまま。

### 範囲差の解明(「QGIS 4点 vs Canvas 6点」)

点系層の QML geojson と QGIS 側 featureCount はともに **6 件**
(extent 139.72–139.97, 35.72–35.82)。比較 bbox は y<35.73 のため
QGIS 側で上位2点が範囲外にクリップされ 4 点のみ描画される。
Canvas は同 bbox を幅基準でフィットするため鉛直方向を広く表示し
6 点描画される。**点数差はハーネスの範囲差であり Canvas 側の
バグではない**。厳密比較には層 extent 全体を含む bbox が望ましい。

### 全層目視判定（修正適用後のコードで再評価したものを含む）

| レイヤー | 判定 | 備考 |
|---|---|---|
| AnimatedMarker | 差異(フォールバック) | 画像アセット欠損で双方 fallback。QGIS=赤丸、Canvas=青扇形 |
| ArrowLine | 許容近似 | 弧+矢羽根を描画(改善済)。矢頭が大きめ |
| CentroidFill | 一致 | 4点・位置一致 |
| FilledLine | 未対応近似 | QGIS=緑太バッファ、Canvas=緑細線(帯塗り無し) |
| FilledMarker | 許容近似 | 橙ダイヤ→橙ウェッジ状(色一致・形状近似) |
| GeomGen_fill | 一致 | 黄矩形一致(角丸未再現) |
| GeomGen_line | **修正後一致** | `reverse($geometry)` 対応追加で生成線描画(修正前は無描画) |
| GeomGen_line_xyz | — | 両者無描画 |
| GeomGen_marker | 一致 | 緑三角一致(前回「未対応」から改善) |
| GradientFill | 許容近似 | 青グラデ再現だが方向が異なる |
| GradientFill_xyz | — | 両者無描画 |
| InterpolatedLine | 許容近似 | 赤線+幅変化を再現 |
| LinearReferencing | 一致 | 標点ラベル分散配置が一致 |
| Lineburst | **修正後一致** | 補間セグメント描画(修正前は NaN 幅で無描画) |
| LinePatternFill | 未対応近似 | 疎な斜線片のみ(密ハッチ非再現) |
| MarkerLine | 一致 | 頂点マーカー配置一致 |
| MaskMarker | 一致 | 両者無描画(前回は赤点を描画してしまっていた→改善) |
| PointPatternFill | 未対応近似 | 疎なドット片のみ(密ドット非再現) |
| PointPatternFill_xyz | — | 両者無描画 |
| RandomMarkerFill | 差異 | ランダム配置せず規則グリッド+大きめ四角 |
| RasterFill | 差異(フォールバック) | 画像欠損→橙ドット(スケール・色差) |
| RasterLine | 差異(フォールバック) | 画像欠損→太い黒線(QGIS は '?' プレースホルダ列) |
| RasterMarker | 差異(フォールバック) | 画像欠損→橙ウェッジ |
| ren_25d | 未対応 | QGIS=橙立体、Canvas=青フラット(押出無効+色違い) |
| ren_embedded | 一致 | 両者無描画 |
| ren_graduated | 一致 | 段階色・サイズ一致(形状はウェッジ近似) |
| ren_heatmap | 許容近似(品質) | 画像矩形 ents=1 で実装済だが小さな点状にしか見えない |
| ren_inverted | **一致(改善)** | 緑マスク+白抜きを正確再現(前回「未対応」) |
| ren_merged | 一致 | 両者無描画 |
| ren_pointcluster | 一致 | クラスタバッジ「6」+分散一致 |
| ren_pointdisp | 一致 | 変位リング再現 |
| ShapeburstFill | 許容近似 | 中心放射でなく一方向グラデ |
| SimpleLine | 一致 | 破線一致 |
| SimpleLineDD | 一致 | DD 幅・色グラデ一致 |
| SVGFill | 未対応近似 | 1枚ストレッチ円(タイル反復無し) |
| VectorField | 許容近似 | 矢印方向一致・大きめ |

### 今回のランで発見・修正した実バグ

- **Lineburst 無描画(全エンジン共通)**:
  `buildLineDecor` の Lineburst 戻り値に `w1`/`w2` が無く、
  補間描画経路で `width=NaN` となり全セグメントが非描画だった。
  `p.line_width`(+DD)から `w1=w2` を設定(qml-style.js)。
  あわせて cesium `renderInterpolatedLine` と OL
  `interpolatedToOlStyles` に `Number.isFinite` フォールバックを追加。
- **GeomGen_line 無描画(全エンジン共通)**:
  `evalGeomExpr` が `reverse()` 未対応のため生成ジオメトリ null→
  aux 無し+本体 polyline.show=false で完全空白だった。
  `evalGeomExpr` に `reverse` ケース(パート構造維持の頂点反転)を追加。
- **maplibre pen=none ポリゴンの青フォールバック線**(前段):
  `__kasc_stroke` が未設定時に線レイヤへ `["has",...]` ゲート無しで
  `#2c5ea8` フォールバック色が出ていた(qml-2d.js)。
- **navara 不透明度**(前段): `qmlNoFill`/`qmlNoStroke` 時の
  polyFillO/polyLineO 取り扱いを修正(navara/app.js)。
- `_nofill_verify` プローブ(3 geojson×noFill/noStroke/neither)は
  全6エンジン **18/18 PASS**(フォールバック青塗りなし・緑枠/赤塗り正解)。

### 観察された系統差(要次回調査)

- **マーカーの「扇形/ウェッジ」近似**: FilledMarker/ren_graduated/
  ren_pointcluster/ren_pointdisp/RasterMarker fallback の丸・ダイヤ系
  マーカーが扇形(部分円)に見える。正方・三角は正常なため、
  billboard 画像の一部だけが表示されている可能性(テクスチャ領域/
  原点ずれ)を疑う。GeomGen_marker の三角・MarkerLine の四角/ダイヤは
  全体が描けている。
- **AnimatedMarker フォールバック色**: QGIS=赤丸/Canvas=青扇形。
  双方アセット欠損時の fallback だが色・形状が揃っていない。

## 2026-10-22 追記: 2D 無描画系・CentroidFill の修正途中経過

- 検証ハーネスの同名レイヤ誤切替を修正し、XYZ 参照タイルと GeoJSON/QML 実レイヤが同じ title の場合でも安定キーで個別に solo できるようにした。
- Leaflet / OpenLayers / MapLibre では `GradientFill`・`PointPatternFill`・`GeomGen_line` の描画を確認。Leaflet の `GradientFill` は QML の数値 enum `type=1` を radial へ正規化したことで放射グラデーションになり、QGIS に近い見え方へ改善した。
- `PointPatternFill` はタイル端のラップ描画を追加し、以前の全面欠落/粗い縞状フォールバックから点パターン表示へ改善した。タイル継ぎ目の小さな破片は残課題。
- GSI Maps は真のパターン塗りではないが、Gradient/PointPattern を代表色フォールバックで表示し、無描画は解消した。`GeomGen_line` は実線描画を確認。
- Navara は依然として `PointPatternFill`・`GeomGen_line` が無描画で、`GradientFill` も枠のみ/塗り不一致。`tiled:false` 相当の小データ経路でも解消していないため、Navara 側の FeatureEvaluator/ジオメトリ登録経路の調査が必要。
- CentroidFill は頂点平均ではなく shoelace 面積重心を使うよう共有ロジックを修正し、OpenLayers も内部代表点ではなく面積重心を使うようにした。矩形 fixture では見た目の差が出ないため、非対称形状での追加検証が必要。
- pointDisplacement は `.kasc` の `cluster=on` が QML renderer を上書きしないよう Leaflet/OpenLayers/MapLibre の優先順位を修正したが、Leaflet 実機ではまだリング分散が出ていない。LinearReferencing の Cesium ラベル格子状回帰も未修正。

## 2026-11-24 追記: Navara の生成地物・ArrowLine/GradientFill 改善

Navara 側で残っていた主要な無描画・フォールバック差を修正し、代表5層を実機再撮影した。

- カメラ指定は Navara/ThreeView の意味に合わせ、`height` を注視点高度・`distance` をカメラ距離として扱うよう compare ハーネスを修正。検証時は真俯瞰で安定した縮尺に到達する。
- Navara の billboard 自動 declutter で密集マーカーが消える問題を避けるため、QML 生成 billboard に `declutter:false` を指定。pointDisplacement / PointPatternFill の密集点が残るようになった。
- tiled vector 経路で `__kasc_gspec` の型差が出ても生成 spec を引けるよう、数値化フォールバックを追加。
- `GeomGen_line` は生成折線、`PointPatternFill` は規則ドットが描画されることを確認。PointPattern は QGIS よりやや密だが、無描画ではなくなった。
- `ren_pointdisp` は件数バッジではなく、QGIS に近い個別点分散表示へ改善。範囲外クリップ差は残る。
- `ArrowLine` は Navara が細かく分割した凹 polygon を安定してドレープへ焼けないため、円弧中心線 + 矢じり2本線のフォールバックを追加。太い矢印帯そのものではないが、QGIS の弧形状と矢印方向を実機上で再現できるようになった。
- `GradientFill` は texture fill を持たない Navara 向けに、ポリゴンを矩形クリップした 20x20 モザイクへ分解して radial/linear gradient を近似。滑らかな真のグラデーションではなくモザイク境界は見えるが、青→白の放射方向と減衰は再現されるようになった。
- `web/verify/qml-44/verify.mjs` は修正後も **18/18 PASS**。

残課題: ArrowLine の polygon 本体(太さ変化を持つ帯)は未描画で線近似、GradientFill はモザイク近似、PointPatternFill は QGIS より密、Raster/SVG/Shapeburst 等の texture 系は Navara では引き続き代表色または単純形状へのフォールバック。

## 2026-12-04 追記: ren_25d(2.5D レンダラ)を全6エンジンで実機修正

`ren_25d` はこれまで全エンジンで「青い平面矩形」または無描画だったが、
QGIS の 2.5D ペインタ表現(橙屋根+茶壁)を全6エンジンで実機再現できるようになった。

### 原因と修正(shared/qml-style.js / shared/qml-2d.js / cesium/qml-render.js)

- 2.5D の壁は `order_parts(extrude(segments_to_lines(@geometry),…),…)`、
  屋根は `translate(@geometry,…)` の GeometryGenerator 式で作られるが、
  `evalGeomExpr` が `order_parts`/`extrude`/`segments_to_lines` を未対応とし、
  さらに再帰評価で `opts`(レイヤ変数 `qgis_25d_height`/`qgis_25d_angle`)が
  落ちていたため壁ジオメトリが一切生成されていなかった。
  - 再帰呼び出しへ `opts` を伝播するよう修正(根本原因)
  - `segments_to_lines`/`extrude`/`order_parts`(生成順保持の近似)を実装
  - 数値式パーサ(`+ - * /`・括弧・`cos/sin/radians`・`eval(@var)`・レイヤ変数)を追加
  - `translate` は MapUnit 指定時に度単位の直接シフトへ修正(従来はメートル扱いで
    屋根がほぼ移動しなかった)
- ベース SimpleFill(locked・青)は QGIS でも描かれるが壁+屋根で完全に覆われ不可視。
  Canvas では描画順依存ではみ出していたため、evaluate 時にベース塗りを
  **屋根色(translate 生成の塗り)へ差し替え**るようにした。2D では生成壁/屋根に
  覆われ QGIS と同じ見た目になり、押出し経路では屋根色の建物ボリュームになる。

### Navara 固有(navara/app.js)

- Navara は clampToGround ポリゴン塗りがタイル焼き込み経路で描画されず、
  非クランプ平面も地表と共面で z 競合するため平面塗りが出ない(エンジン制約、
  GeomGen_fill/GradientFill 等の全ポリゴン塗りに影響する既知課題)。
- そのため 25d は d25 の実押出し経路を使い、ベースポリゴンを屋根色で押出す
  構成にした。生成された壁カーテン/屋根ジオメトリも同じ高さで押出され、
  実機で橙屋根+茶壁の建物として描画されることを確認した。
- 塗りも輪郭も無い地物は `show:false` で完全に隠すようにした
  (opacity 0 の押出しボリュームが深度だけ書き込み内部ジオメトリを遮蔽するため)。

### 実機検証(2026-12-04、compare.mjs による撮影)

- Cesium / OpenLayers / Leaflet / MapLibre / GSI Maps / Navara の全6エンジンで
  橙屋根+茶系壁の 2.5D 建物を確認。従来の青い平面矩形は解消。
- OpenLayers/Leaflet/MapLibre/GSI Maps は平面ペインタジオメトリがそのまま
  QGIS 型の表現になり、Cesium/Navara は押出しボリューム近似。
  QGIS より壁が暗めに出る差異は残るが構造・配色は一致。
- `web/verify/qml-44/verify.mjs` は修正後も **18/18 PASS**。

残課題: Navara の平面ポリゴン塗り全般がエンジン制約で描画されない問題は
未解決(ren_25d は押出し経路で回避)。GeomGen_fill/GradientFill/PointPatternFill
等の面塗り系は Navara では引き続き輪郭のみ/無描画。

## 2026-12-05 追記: 全6エンジン×31層の実機再検証(修正後フルマトリクス)

ren_25d 修正後の回帰確認として、31層×6エンジン=186ケースを全て再撮影した
(SKIPQGIS=1・CANVAS_PORT=8520)。6並行はメモリ圧で4プロセスが落ちたため、
2エンジンずつの逐次実行に分けたところ全エンジン完走した(並行数は2までが安定)。

### 主要層の最新状態(実機画像確認)

- **ren_25d**: 全6エンジンで橙屋根+茶壁の2.5D建物。従来の青い平面矩形は全滅。
  OpenLayers/Leaflet/MapLibre/GSI Maps は QGIS 型ペインタ表現、
  Cesium/Navara は押出しボリューム近似(構造・配色一致、壁はやや暗め)
- **LinearReferencing**(Cesium): 画面全体への格子状ラベル回帰は解消し、
  線路沿いの里程標らしい分布(0.02〜0.12 の間隔標点)になっている
- **ArrowLine**(Cesium/OpenLayers): 青い連続円弧+矢じり。QGIS の弧形状を再現
- **MaskMarker**(Leaflet): 誤描画なし(QGIS 正解の無描画と一致)
- **PointPatternFill**(OpenLayers): ポリゴン内への規則ドット充填を確認
- **ren_pointdisp**(Leaflet): 件数バッジは消え個別点表示になったが、
  点が疎で QGIS のリング分散までは届いていない(部分改善)

### 残課題(優先度順)

1. **Navara の平面ポリゴン塗り全般が描画されない**(エンジン制約):
   clampToGround はタイル焼き込み経路で塗りが出ず、非クランプ平面は
   地表と共面で z 競合。GeomGen_fill/GradientFill 等の面塗り系に影響。
   ren_25d は押出し経路で回避済み。vendor 側の調査が必要
2. ren_pointdisp のリング/円周分散(Leaflet 他)
3. ArrowLine の太さ変化帯(Navara は線近似のまま)
4. PointPatternFill タイル継ぎ目の小さな破片
5. Raster/SVG/Shapeburst 等 texture 系の単純フォールバック


## 2026-12-05 追加: Navara 平面ポリゴン塗りの根本原因を修正(vendor 制約ではなかった)

### 結論

長く「Navara エンジン(vendor)の制約」と記録していた平面ポリゴン塗りの不描画は、
**Canvas 側(app.js)のバグ**だった。最小再現テストで Navara 0.3.1 の clampToGround
ポリゴン塗り(タイル焼き込み)は不透過・半透過・extrudedHeight 付き・FeatureEvaluator
付きのいずれでも正常に描画されることを確認し、切り分けで原因を特定した。

### 原因

QML レイヤではレイヤレベルの塗りスタイルが無い場合に `qmlNoFill` が立ち、
ポリゴンマテリアルが `opacity: 0` で構築されていた。地物別 FeatureEvaluator が
`solid` 塗りの色と不透明度を返しても、**マテリアルレベルの opacity 0 は
タイル焼き込みパイプライン全体を無効化**するため、焼き込み経路の塗りが
一切出なかった(輪郭線は polyline メッシュで別経路のため見えていた)。

### 修正(web/navara/app.js)

- QML レイヤ(`item._qml` あり)では polygon/polyline/point マテリアルの
  不透明度を中立の 1 に固定。地物別の色・不透明度・表示/非表示は従来どおり
  FeatureEvaluator が完全に制御する(塗り無しは v.opacity=0 または v.show=false)
- `new Color().setStyle(rgba(...))` の α 警告ノイズを抑制する `navColor` ヘルパを追加
  (α は地物別 opacity で別途渡すため色文字列は rgb へ落とす)

### 実機検証(修正後)

| 層 | 結果 |
|---|---|
| GeomGen_fill | 橙色半透明バッファ塗りが焼き込み表示 ✓ |
| GradientFill | 青→白グラデーションモザイク表示 ✓ |
| PointPatternFill | 規則ドット充填 ✓ |
| ShapeburstFill | 赤→肌色グラデーション近似で表示 ✓ |
| LinePatternFill | パターン代表色の単色塗りで表示(ハッチ線は未再現) |
| CentroidFill | 重心の星マーカー表示 ✓ |
| ren_25d | 回帰無し(橙屋根+暗い壁の押出し建物) ✓ |
| qml-44 | 18/18 PASS(他エンジン回帰無し) |

「Navara は平面ポリゴン塗りが描画できない(vendor 要因)」という従来の記述は撤回。
残る差異は LinePatternFill/RasterFill 等のパターン内容の近似度合いであり、
塗りの有無の問題ではなくなった。

## PointPatternFill「タイル継ぎ目破片」の真相解明(2025-02 続報)

長期間「OpenLayers のタイル継ぎ目に小さな破片」と記録していた問題の正体を特定。

### 結論

- **ベクター描画自体は正しかった**。染み出し(ポリゴン外の画面全体へのドット分布)は
  **ベースマップ表示中にのみ発生する compositing 問題**で、ベースマップを隠すと
  同一セッション・同一カメラで正常描画に戻ることを実機で確認(ピクセル定量:
  basemap on=98/100/97% 異常 / off=6/73/10% 正常)
- 当初疑った xyz 参照タイル(`canvas_data/<title>_xyz` にドット焼き込みあり)は
  赤鯡。solo で正しく非表示になっており表示経路ではなかった
- エンジン側の根本機構(OL の CanvasPattern fill とベースマップタイル canvas の
  合成順の相互作用と推測)は未解明だが、**比較検証用途ではベースマップを隠すのが
  正しい条件**のため、compare.mjs の NOBASE を既定有効化(NOBASE=0 で従来動作)

### 対応

- `compare.mjs`: NOBASE 既定 true 化 + OL ネイティブ層で参照 xyz タイルの強制非表示パス追加
- 修正後の harness 撮影でドットが矩形内に正しくクリップされることを確認

### 残課題(更新)

1. ~~Navara 平面ポリゴン塗り~~ — 解決(a0cb57b)
2. ~~PointPatternFill 継ぎ目~~ — 解決(描画は正常、ハーネス条件を修正)
3. OL+ベースマップ compositing 時の CanvasPattern 染み出し(エンジン深部の既知課題。
   実用上は NOBASE 条件で回避。一般用途中の発生有無は要観察)
4. ArrowLine 太さ変化帯(Navara は線近似)
5. ShapeburstFill の真の放射シェーディング(2D エンジン)
6. Raster/SVG/texture 系の近似差

## OL compositing 染み出し — 全調査記録(2025-02 詳細版・次セッション引継ぎ)

### 確定済み事実(すべて実機定量検証済み)

1. **stock OL 10.11.0 単体で最小再現成功**: `web/openlayers/test-patternspill.html`
   (importmap 必須)。XYZ ベースマップ+VectorLayer+`Fill({color: CanvasPattern})` の
   30行コードで、ベースマップ ON=染み出し(100/100/100)/OFF=正常クリップ(0/15/0)。
   **アプリのコードは無実。OL/プラットフォーム側の描画問題**
2. 静的初期描画(アニメーション無し)で既に発生 → stale transform/アニメーション説は否定
3. 整数ズームでも発生(むしろ悪化 100/100/99) → 小数ズーム説も否定
4. view 微小変更での強制再描画では直らない(決定的に誤った出力)
5. xyz 参照タイル説は完全否定: 染み出し状態で vis:false・ネットワーク要求ゼロ・
   レイヤ完全除去しても染み出し持続。ベクトル全非表示でも出る(別経路ではない)
6. z:0 ベースマップ TileLayer の表示/非表示だけで ON/OFF が切り替わる(再描画が
   走っても直らず、ベースマップ有無に決定的に依存)
7. ドットは単一 composite canvas ビットマップ内に焼かれている(toDataURL 確認)
8. ベクター層のソースは 4 ポリゴンのみ・点地物なし。塗りは `Fill({color: pattern})`
   経路(qml-2d.js:1802)。カスタム renderer(gradient 用)は PointPatternFill では不発
9. `renderMode: "image"/"vector"` 両方で染み出し → renderMode 変更は回避策にならない

### 未解明の核心

`ctx.fill()` はパス外を塗らないはずなのにポリゴン外にドットが出る機構が不明。
染み出しドット間隔 ≈43px vs 正常クリップ時 ≈49px で**出所が異なる可能性**を示唆
(ただし計測は粗い)。min-on.png ではドットが矩形帯の周辺に密・画面端は疎という分布。

### 実装済みの回避策候補(未実装・最有力)

**実地物生成経路への切替**: `qmlExpandGeneratedFeatures` の pointPattern 生成は
`pointInPolygonGeom` でポリゴン内クリップ済み(qml-2d.js:736-764、Navara で実績)。
OL で `pointPattern: true` にすれば CanvasPattern を避けられるが、**元ポリゴンの
spec に pointPattern fillParts が残るため二重描画+染み出しが残る点に注意**。
生成時に元 spec の pointPattern 部分を除去する処理が必要。生成点は 1 地物あたり
最大1000点の上限あり。spacing は metersPerPx 依存なので OL ではズーム連動の
再生成または固定 mpp の選択が要検討。

### プローブ資産(.testtmp/)

probe-minimal.mjs/rm.mjs/net.mjs/remove.mjs/resurrect.mjs/bitmap.mjs/dom.mjs/z0.mjs
tileoff.mjs/empty.mjs/intz.mjs/nudge.mjs/feats.mjs — すべて再現確認済みの判別実験群

### 残課題(更新)

1. ~~Navara 平面ポリゴン塗り~~ — 解決(a0cb57b)
2. ~~PointPatternFill 継ぎ目~~ — 解決(3dd7c02 ハーネス NOBASE 既定化)
3. ~~**OL CanvasPattern 染み出し**~~ — 解決(2026-12-05: CanvasPattern fill を
   clip+drawImage タイル反復へ切替。実地物生成経路は採用せず)
4. ArrowLine 太さ変化帯(Navara は線近似)
5. ShapeburstFill の真の放射シェーディング(2D エンジン)
6. Raster/SVG/texture 系の近似差

## 2026-12-05 追記: 課題6 ArrowLine 太さ変化帯の再検証(実装済み判明・完了)

課題6「帯ポリゴン本体は未描画」は陳腐化した記述だった。`arrowLinePolygonRings`
(web/shared/qml-2d.js、QGIS C++ straightArrow/curvedArrow 移植)が 2026-11-24 時点で
実装済みで、以下の経路で全エンジンへ消費されている:

- Cesium: polygon(perPositionHeight)+テーパ中心線8分割 polyline+矢頭 billboard の
  三重描画(細い湾曲 polygon の塗り残し保険。同色なので重なっても視覚差小)
- OpenLayers: decorToOlStyles が MultiPolygon fill で描画(フォールバック線なし・
  ポリゴンのみなので帯描画の直接的な証拠になる)
- Leaflet/MapLibre: qmlExpandGeneratedFeatures の decor 展開で生成ポリゴン地物化
- Navara: ear clipping 三角形分割経路あり(今回はハーネス課題19で未再検証)

`bufferPolylinePlanar`(課題2)の再利用は検討し不採用: 等幅バッファ生成であり、
ArrowLine の円弧半径方向へ連続テーパする帯は spiral 生成の方が QGIS 仕様へ忠実。

### 計測(fixture: start_width 0.7mm/arrow_width 1.5mm/head_length 3mm/head_thickness 2mm、
### is_curved=1/is_repeated=1。物理 dpi 81.6≈3.2px/mm で期待値 尾2.2/胴4.8/頭12.8px)

`SKIPQGIS=1 NOBASE=1 CANVAS_PORT=8520 node compare.mjs <engine> 139.70,35.68,139.99,35.73
_qml_verify qmltest_ArrowLine qmltest_ArrowLine` を cesium/openlayers/leaflet/maplibre
で撮影(全 DONE)。水平走査の青 run 計測:

- 胴体幅(下降部): QGIS 4-6px / cesium 4-7px / OL 5-6px / leaflet 4-7px — 尾側は双方 3-4px
- 矢頭基部の最大幅: QGIS 11-12px / cesium 13-14px / OL 14-15px / leaflet 14px
- 残差は物理 dpi 81.6 vs CSS 96dpi の環境差(1.18倍)の範囲で、幅の解釈バグではない

テーパ方向(尾=細→頭=太)・弧形状・矢印の向きは全エンジン QGIS 参照と一致。
残る差異: 矢頭肩(barb)の凹ノッチが Canvas では弧に溶けて涙滴状に見える
(幅の絶対値は合っている)。課題23として分離。回帰 verify.mjs 18/18 PASS。

## 2026-12-05 追記: 課題7 ShapeburstFill の真の放射シェーディング(主力4エンジン)

### 実装

`web/shared/qml-style.js` に `shapeburstDistanceCanvas()` を新設し、従来の
「bbox 四辺からの距離を直接引く矩形近似」ではなく、QGIS `qgsfillsymbollayer.cpp`
と同じ構成の距離場を作るようにした:

1. 地物ポリゴン(穴込み)を bbox + sideBuffer margin の白黒キャンバスへ rasterize
   (`ignore_rings=1` のときは外環のみを距離場用に使い、最終 alpha は穴込み)
2. QGIS と同じ Felzenszwalb の 1次元 squared distance transform を列→行へ適用
   (内部=有限大値・外部=0、結果は最近傍外部画素への二乗距離)
3. `sqrt(dt)/maxDistance` で 0..1 へ正規化し、縁=color1・最深部=color2 の ramp を適用
4. blur_radius を掛け、margin を crop して bbox 丁度の透明マスク付き画像を返す

4326 入力は `projectPolysWebMercator()` で Web メルカトル相当へ射影してから
距離を計算し、緯度経度の非等方性で縦横グラデーションが歪まないようにした。
なお useWholeShape=1 の正規化は距離比なのでズームによる均一スケール変換には
依存しない。

### エンジン別消費経路

- **Cesium** (`web/cesium/qml-render.js`): entity ジオメトリから Polygon/MultiPolygon
  を復元し、距離場キャンバスを polygon ImageMaterial(repeat=1)へ使用
- **OpenLayers** (`web/shared/qml-2d.js`): feature/geometry revision 単位で距離場を
  WeakMap キャッシュし、既存の clip 済み custom renderer で bbox へ伸ばして描画
- **Leaflet** (`web/leaflet/app.js`): 距離場キャンバスを feature キャッシュし、
  現在ズームの layer point bbox と同寸の `userSpaceOnUse` SVG pattern へ埋め込み
  (zoomend の再適用で追随)
- **MapLibre** (`web/maplibre/app.js`): fill-pattern は地物 bbox へ伸ばせないため、
  地物ごとの bbox に貼る image source + raster layer を fill 群の上・line 群の下へ挿入。
  単独 ShapeburstFill では `maplibreApplyQml` 側の近似 fill/fill-pattern 下地を抑止し、
  alpha 付きでも二重描画しない。追加 source は `extraSids` として layer remove/theme/
  reload 時の cleanup に配線

### 検証

コマンド(各エンジン):

```
SKIPQGIS=1 NOBASE=1 CANVAS_PORT=8520 node web/verify/results/qgis-vs-canvas/compare.mjs   <engine> 139.70,35.68,139.99,35.73 _qml_verify qmltest_ShapeburstFill qmltest_ShapeburstFill
```

cesium/openlayers/leaflet/maplibre すべて DONE。生成物
`canvas-<engine>-qmltest_ShapeburstFill.png` を目視比較し、QGIS 参照と同じ
赤縁→クリーム中心の放射シェーディング、矩形中央の縦稜線、角からの斜めグラデーションを
全4エンジンで確認。MapLibre は近似 fill/fill-pattern 下地を抑止した最終構成でも
image overlay 単独で同じ描画になることを確認した。回帰 `node web/verify/qml-44/verify.mjs`
は 18/18 PASS。

### 残差・課題24へ分離

- gsimaps/navara は真の距離場を消費せず、代表色/モザイク的近似のまま
- MapLibre は 1地物1 image source/raster layer のため、多数地物で source/texture 数が増える
- `use_whole_shape=0` の max_distance と blur_radius は静的画像へ焼く近似で、
  QGIS の画面 px としての厳密なズーム追随ではない
- Cesium は ImageMaterial の texture mapping 起因と見られる薄い斑/縞が残ることがあるが、
  中心放射構造と色分布は再現されている

## 2026-12-05 — canvas subagent profile / provider エラー対応

| 課題 | 状態 | 主な対応 | 検証 | 関連ファイル |
|---|---|---|---|---|
| `results-b28976a2ef48` — 環境課題: qml/canvas 系スキルが `agent: canvas` を解決できない | 完了 | `%APPDATA%/devin/agents/canvas.md` と `kasugai_canvas/.devin/agents/canvas.md` へ profile を配置済みであることを確認し、3箇所の profile に `model: swe-2-1-medium` をピン留め。`%APPDATA%/devin/config.json` に `agent.subagent_model=swe-2-1-medium` を設定し、router 既定解決の provider エラーを回避。 | `devin doctor` で `1 profile(s) loaded: canvas`。新規 in-process CLI probe で canvas profile の `run_subagent` は成功し output `成功`。同じく `subagent_explore` probe は `SUCCESS`。 | `%APPDATA%/devin/config.json`, `%APPDATA%/devin/agents/canvas.md`, `.devin/agents/canvas.md`, `C:/devin/.devin/agents/canvas.md` |

## 2026-12-07 追記: 課題23 ArrowLine 矢頭の肩(barb)鮮鋭度 — 外接円 center 符号誤りを修正

### 根本原因

課題文の「肩が弧方向へ伸び滑らかな涙滴状」の直接原因は、curvedArrow 移植時の
**外接円(3頂点 circumcircle) center 計算の符号誤り**だった。QGIS C++
`pointsToCircle`(qgsarrowsymbollayer.cpp)の一般分岐は

```cpp
cx = ( bc2.y() - ab2.y() + bc.x() * bc2.x() / bc.y() - ab.x() * ab2.x() / ab.y() )
     / ( bc.x() / bc.y() - ab.x() / ab.y() );
cy = bc2.y() - ( cx - bc2.x() ) * bc.x() / bc.y();
```

だが JS 側は先頭2項が `ab2y - bc2y` と符号反転し、cy も bc 側ではなく ab 側の
垂直二等分線式を使っていた(aby===0/bcy===0 の特殊分岐は正しかった)。
結果として「3頂点を通らない円」を返す: po だけは半径計算で整合するが、
弧端点 `cPt(R, angle_d)` が真の線端 pd から大きくずれる。

fixture(qmltest_ArrowLine: [139.7,35.7]→[139.74,35.76]→[139.78,35.72],
比較解像度 ~16.7m/px)での実測: 誤円は center (4787,1692)m・R 5077m
(正しくは center (3164,2576)m・R 4080m)。矢頭 tip が真の pd から
**約151px(+x 方向)離れた位置**へ描かれ、帯末端が誤弧に沿って延びたため
全体が「弧方向へ伸びた涙滴/鉤状」のシルエットに見えていた。
矢頭幅(2*head_thickness)自体は画面 px 指定なので従来計測(課題6)の
11-15px 一致と矛盾しない。

### 修正

`circleOf` の一般分岐を C++ 準拠へ修正(3箇所・同一式の複製):

- `web/shared/qml-2d.js` `arrowLinePolygonRings` 内 circleOf
  (OL style function / Leaflet・MapLibre decor 展開 / Cesium ポリゴンの正本)
- `web/shared/qml-2d.js` `arrowCenterlineCoords` 内 circleOf
  (navara 細帯中心線)
- `web/cesium/qml-render.js` `arrowCenterlinesLocal` 内 circleOf
  (Cesium テーパ中心線 + 矢頭 billboard 位置)

`cx = (bc2y - ab2y + bcx*bc2x/bcy - abx*ab2x/aby) / (bcx/bcy - abx/aby)`、
`cy = bc2y - (cx - bc2x) * bcx / bcy`。

### 検証

- node 単体シミュレーション: 矢頭 tip と真線端 pd の距離 **2457.9m → 0.000m**。
  修正後リングのラスタライズで ±W/2→±HT の急拡大する凹ノッチ肩を確認
- `SKIPQGIS=1 node compare.mjs <engine> 139.70,35.68,139.99,35.73 _qml_verify
  qmltest_ArrowLine qmltest_ArrowLine` を openlayers/leaflet/maplibre/cesium で
  撮影(全 DONE、CANVAS_PORT 既定=8510 の dev サーバー・web/ ライブ配信)。
  矢頭ズーム crop で全4エンジンが QGIS 相当の鋭い肩+コンパクト三角を確認
- `node --check web/shared/qml-2d.js web/cesium/qml-render.js` → OK
- 回帰 `CANVAS_BASE=http://127.0.0.1:8510 node web/verify/qml-44/verify.mjs` → 18/18 PASS
- gsimaps/navara はハーネス課題18/19で未再検証。共有関数修正の恩恵は同様に及ぶ

---

## AIチャット動作確認 E2E (2026-12-20, worker run R-bef8b9801e6f, task devin-prompt-6685279c4611)

環境: アプリ 8510(debug build・repo 最新 web/ 配信) + bridge-hub 8511 v7.3.6 + Chrome headless(Playwright)。スクリプトは `.testtmp/` 配下。

| 経路 | 結果 | スクリプト |
|---|---|---|
| 実ブリッジ(antigravity→8511→実LLM) | 5/5 PASS | probe-ai-chat-e2e.mjs (既存) |
| OpenAI互換API(モックLLM :8799) | 7/7 PASS | probe-ai-chat-mock.mjs + mock-openai.mjs |
| /api/command リモートコマンド | 3/3 PASS | probe-remote-command.mjs |
| ローカルMCP接続(/mcp/<project>) | 5/5 PASS | probe-mcp-browser.mjs |
| プロバイダ疎通(copilot/devin/antigravity) | 2/3 | probe-provider-status.mjs |

要点:
- 実LLM経路: 「flyToで緯度36・経度140・高さ20000」指示→応答『移動しました』+カメラ実移動(before lat35.65/lon139.76→after lat36/lon140)
- OpenAI互換: 76ツール宣言送信確認・function calling往復(getCamera/listLayersの実値がツール結果として返却)・平文応答・セッション永続化・provider switch UI 正常
- /api/command: POST→ブラウザ long-poll→executeChatTool→results 回収(getCamera実値・setGraticule書込 ok:true)
- MCP: ブラウザが76ツールを hub 登録→外部クライアント initialize(kasugai-map-tools)/tools/list(76)/tools/call getCamera で実値・`sessionStorage.canvasMcpBridgeEnabled=true` で有効化
- devin プロバイダ unverified 維持は正常(ハブ側 running:false=CLIセッション未起動)
- 既知仕様: リモートコマンド初回 poll 応答時点の滞留コマンドは実行せず捨てる設計(ページ読込前コマンド対策) — 初回 poll 窓(wait=25s)内にPOSTしたコマンドも同様に捨てられる挙動を実測
- console は MCP 自動探索の接続拒否(8585/8089-8091 QGIS未起動)+favicon 404 のみ=環境由来・page error 全経路 0
- Gemini プロバイダ実送信は未検証(BYOキー無し・直API機構はmock経路で実証済)
