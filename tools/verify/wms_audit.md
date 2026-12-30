# engine-wms 監査記録(2026-12-29 更新)

対象: 全6エンジンの `wms:` 行。仕様正本 OGC WMS 1.3.0(06-042・現行 IS。Phase A で改訂無しを確認)・1.1.1(01-068r3)。SLD 1.1.0(06-121r9)の GetLegendGraphic/SLD パラメータも対象。

実 WMS エンドポイント `https://ows.terrestris.de/osm/service`(layers=OSM-WMS)を使い、`web/projects/_wms_verify/` を `http://127.0.0.1:8510/<engine>/?project=_wms_verify` で Playwright(OS インストール Chrome)駆動して実測した。

- 実表示・凡例・属性プローブ: `wms_audit.mjs` → `out/wms_audit_result.json`・`out/wms_<engine>.png`
- 任意パラメータのエンジン統合プローブ: `wms_opts_audit.mjs` / `web/projects/_wms_opts_verify/` → `out/wms_opts_audit_result.json`・`out/wms_opts_<engine>.png`
  - 仕様外次元を実サーバーへ送ると例外になるため、GetMap/GetFeatureInfo 応答だけブラウザ内で 1px PNG/GeoJSON に差し替え、**Canvas が実際に発行する URL** を検証している
- GetCapabilities API 実測: `out/wms_capabilities_result.json`

## 種マトリクス(2026-12-29 実測更新)

| 領域 | 仕様項目 | 状態 | 補足 |
|---|---|---|---|
| wms: 行 | 受理 | ✅ | kasc.js。全6エンジン |
| GetMap タイル化 | WIDTH/HEIGHT/BBOX | ✅ | buildWmsTileTemplate + OL/Leaflet/GSI のネイティブ WMS 経路。全6エンジンで実タイル要求と image 応答を確認 |
| version= | SRS/CRS 切替 | ✅ | 1.3 系は CRS= へ切替。GetFeatureInfo でも X/Y→I/J 切替 |
| layers=/styles= | 必須パラメータ | ✅ | styles= は GetLegendGraphic でも LAYERS と index 対応 |
| format=/transparent= | 透過 PNG 既定 | ✅ | transparent=false も実発行 URL で確認 |
| tilesize= | タイルサイズ | ✅ | 共有テンプレートまたはエンジン WMS オプションで WIDTH/HEIGHT に反映。Navara は XYZ タイル行列前提で画像解像度として扱う |
| {bbox-epsg-3857} | bbox トークン | ✅ | エンジン置換。Navara は `_kasugai_tile={z}/{x}/{y}` を `/api/fetch` 側で EPSG:3857 BBOX へ展開する方式 |
| GetFeatureInfo | 属性取得 | ✅ | 全6エンジンで実測。小窓 8x8・FEATURE_COUNT・INFO_FORMAT。空 FeatureCollection はノイズ表示しない。`popup=off`/`identify=off` では問い合わせない |
| GetFeatureInfo 軸順 | EPSG:4326 lat,lon | ✅ | WMS 1.3.0 では BBOX=南,西,北,東・I/J。1.1.1 では西,南,東,北・X/Y |
| GetLegendGraphic | 凡例 | ✅ | buildWmsLegendGraphicUrl/wmsLegendEntries(kasc.js)で凡例タブへ自動登録。legendformat= 指定可。SLD/SLD_BODY/EXCEPTIONS も引継ぎ |
| bgcolor= | 背景色 | ✅ | BGCOLOR パススルー。全6エンジンの実発行 URL で確認 |
| time=/elevation= | 次元 | ⚠ | TIME/ELEVATION の static 値パススルーは全6エンジン実測済み。kasc-time スライダー/時系列アニメーション連携は未対応 |
| dim_名前= | サーバー固有次元 | ✅ | `dim_depth=12` → `DIM_DEPTH=12`。GetMap/GetFeatureInfo の実発行 URL で全6エンジン確認 |
| exceptions= | 例外フォーマット | ✅ | EXCEPTIONS パススルー。GetMap/GetFeatureInfo/GetLegendGraphic で確認 |
| SLD/SLD_BODY | サーバー側スタイル定義 | ⚠ | SLD/SLD_BODY の URL パラメータパススルーは実装済み。実際の適用はサーバー依存で、Canvas が SLD をクライアント描画へ変換する機能はない。SLD_BODY はインライン XML のため長大・`|` を含む場合は `sld=` 参照を推奨 |
| GetCapabilities | メタデータ取得 | ⚠ | `shared/wms-capabilities.js` + `kasugaiApi.getWmsCapabilities` を全6エンジンで実測(version/layers/queryable/formats/dimensions)。レイヤ選択 UI は未実装 |
| DescribeLayer | SLD WMS の layer description | ❌ | 描画経路では不要。必要なら GetCapabilities API と同じ面へ追加候補 |
| 軸順(GetMap) | EPSG:4326 lat,lon | — | Canvas のタイル描画は EPSG:3857 固定のため実害なし。Leaflet `crs=`/`uppercase=` で非3857 CRS を明示した場合はエンジン依存 |

## 検証結果(実 WMS・全6エンジン)

| エンジン | GetMap 要求/image 応答 | GetLegendGraphic | GetFeatureInfo | 属性パネル表示 | pageerror |
|---|---:|---|---|---|---|
| cesium | 70 / 55 | ✅ | ✅(200) | ✅ GRAY_INDEX 等 | 0 |
| maplibre | 30 / 30 | ✅ | ✅(200) | ✅ | 0 |
| openlayers | 13 / 6 | ✅ | ✅(200) | ✅ | 0 |
| leaflet | 30 / 30 | ✅ | ✅(200) | ✅ | 0 |
| gsimaps | 20 / 20 | ✅ | ✅(200) | ✅ | 0 |
| navara | 100 / 9 | ✅ | ✅(200) | ✅ | 0 |

注: 要求数はプローブ待機時間内に捕捉した数で性能指標ではない。Navara は `/api/fetch` 経由のタイル制御リクエストを含むため他エンジンより要求数が多い。

## 検証結果(任意パラメータ統合・全6エンジン)

`wms_opts_audit.mjs` は `version=1.3.0 | transparent=false | bgcolor=0x112233 | time=2020-01-01T00:00:00Z | elevation=5 | exceptions=XML | sld=https://example.com/style.sld | dim_depth=12 | featurecount=4` を持つ `wms:` 行を使い、実ブラウザで発行された URL を検査した。

| エンジン | GetMap に BGCOLOR/TIME/ELEVATION/EXCEPTIONS/SLD/DIM_DEPTH | GetFeatureInfo に TIME/ELEVATION/EXCEPTIONS/SLD/DIM_DEPTH/FEATURE_COUNT=4 | 判定 |
|---|---|---|---|
| cesium | ✅ | ✅ | PASS |
| maplibre | ✅ | ✅ | PASS |
| openlayers | ✅ | ✅ | PASS |
| leaflet | ✅ | ✅ | PASS |
| gsimaps | ✅ | ✅ | PASS |
| navara | ✅ | ✅ | PASS |

補足: Navara のインターセプト URL は `/api/fetch` 到達前なので BBOX トークンを含むが、任意パラメータのエンジン統合確認が目的。実サーバー経由の描画は上表の実 WMS プローブで確認済み。

## 検証結果(GetCapabilities API)

全6エンジンの実ブラウザで `kasugaiApi.getWmsCapabilities("https://ows.terrestris.de/osm/service")` を実行し、いずれも `ok:true`・version=1.3.0・名前付きレイヤ 11・queryable レイヤ 5・GetMap format へ image/jpeg/image/png を取得できた。

## 今回の変更(2026-12-29 分を含む)

- `shared/kasc.js`
  - buildWmsTileTemplate に `bgcolor=`/`time=`/`elevation=`/`exceptions=`/`sld=`/`sld_body=`/`dim_<名前>=` パススルー追加
  - buildWmsLegendGraphicUrl/wmsLegendEntries 新設。GetLegendGraphic にも SLD/SLD_BODY/EXCEPTIONS を引継ぎ
- `shared/wms-featureinfo.js`
  - `featurecount=` → FEATURE_COUNT
  - TIME/ELEVATION/EXCEPTIONS/SLD/SLD_BODY/DIM_* を GetFeatureInfo へ引継ぎ
  - `proxy=on` の GetFeatureInfo を `/api/fetch` 経由化
  - 空 FeatureCollection を属性パネルへ出さない
  - `popup=off`/`identify=off` を問い合わせ禁止として解釈
- `shared/wms-capabilities.js` 新設
  - GetCapabilities URL 生成・XML 解析・レイヤ/スタイル/CRS/Dimension/operation format 抽出
- `shared/player-api.js`・`cesium/app.js`
  - `kasugaiApi.getWmsCapabilities(url, opts)` を公開
- openlayers/leaflet/gsimaps
  - ネイティブ WMS 実装(TileWMS/L.tileLayer.wms/Cesium WebMapServiceImageryProvider)へ任意パラメータを引継ぎ
- cesium/maplibre/navara
  - 共有 GetMap テンプレート経由で任意パラメータを引継ぎ(Cesium は GetFeatureInfo 用 wmsInfo も拡張)
- 検証プロジェクト/プローブ
  - `_wms_verify`・`_wms_opts_verify`・`wms_audit.mjs`・`wms_opts_audit.mjs`
- ドキュメント
  - `docs/use/6-2-インスペクター.html`: wms 行オプション・proxy・GetLegendGraphic・SLD 注意
  - `docs/use/1-2-凡例.html`: GetLegendGraphic 自動登録
  - `docs/use/1-4-属性.html`: GetFeatureInfo の動作・引継ぎパラメータ・popup=off
  - `docs/use/5-5-AI連携.html`: `kasugaiApi.getWmsCapabilities`
  - `web/shared/README.md`: shared モジュール一覧
- QGIS 側仕様同期(geo_webview)
  - `kasc_import.py`: WMS 任意パラメータと `dim_<名前>=` を QGIS 描画へ未適用の明示警告付きで `kasugai_opts` へ保持し、再エクスポート往復で欠落しないようにした
  - `skills/webgis-convert.md` / `skills/webgis-import.md`、CHANGELOG/metadata.txt を同期

## 残ギャップ(台帳)

- GetCapabilities レイヤ選択 UI(現在は API/AI 向けメタデータ取得のみ)
- DescribeLayer(GetCapabilities/GetMap/GetFeatureInfo の描画経路では不要)
- TIME 次元と kasc-time スライダー/時系列アニメーションの連携(現状は static 値)
- SLD のクライアント側解釈・Canvas 内描画(SLD/SLD_BODY はサーバーへ渡すのみ)
- QGIS 側への WMS 任意パラメータ適用(現状は QGIS プロバイダ URI への適用ではなく、警告 + 再送出保持)
- `sld_body=` の長大インライン XML は .kasc 行・QGIS 往復保持の両方で扱いにくい。実運用は `sld=` の URL/ファイル参照を推奨

## 更新ルール

- `buildWmsTileTemplate` 変更時は `deck-drape.js`・各エンジンのテンプレート消費と docs を同期する
- WMS 任意パラメータを追加した場合は GetMap だけでなく GetFeatureInfo/GetLegendGraphic の引継ぎ可否を仕様へ照合する
- Navara は `/api/fetch` の `_kasugai_tile` 展開に依存するため、WMS 変更時はプロキシ経由と direct fallback の両方を確認する
