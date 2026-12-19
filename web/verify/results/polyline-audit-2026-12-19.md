# Encoded Polyline（`polyline:` / `encodedpolyline:`）仕様完全反映監査証跡（2026-12-19）

対象: `web/shared/vector-load.js`（`loadPolyline`）・`web/shared/kasc.js`・`web/shared/export-formats.js` + 全6エンジン描画経路
検証環境: `http://127.0.0.1:8510/<engine>/`（kasugai_canvas 7.3.3）+ Playwright（OS インストール Chrome）
仕様正本: [Encoded Polyline Algorithm Format](https://developers.google.com/maps/documentation/utilities/polylinealgorithm)（Google 公式・安定仕様）/ OpenLayers `ol/format/Polyline`

証跡ファイル:
- `probe-formats.mjs`（`_polylineAudit` ブロック 10項目）→ 全エンジン PASS・スクリーンショット `fmt-*.png`
- `probe-polyline-geometrylayout.mjs`（小文字 opts キー回帰）→ PASS
- `probe-rec-formats.mjs`（vector-formats スキル必須プローブ）→ 全項目 PASS（cesium/maplibre/openlayers/leaflet/navara/gsimaps）

## Phase A — 上流・ピン確認

- Google 仕様は安定（ASCII 63〜126・5bit チャンク+継続ビット・zigzag 符号・既定精度 1e5）— 変更なし
- `npm view ol version` = **10.11.0** = `OL_FORMAT_BASE` ピン一致。**vendor 追従遅れなし・更新不要**
- `ol/format/Polyline` は read/write 両対応・`factor` 既定 1e5・`geometryLayout` 既定 XY

## Phase B/C — 仕様項目 ↔ 実装照合（種マトリクス）

| # | 仕様項目 | 監査前 | 監査後 | 備考 |
|---|---|---|---|---|
| 1 | Google 公式例デコード（`_p~iF~ps|U_ulLnnqC_mqNvxq\`@` → 3点） | ✅ | ✅ | ol/format/Polyline 既定 1e5/XY |
| 2 | `factor=` 倍率指定（1e6 等） | ✅ | ✅ | 正の数値バリデーション付き |
| 3 | `precision=` 小数桁数指定（6 → 1e6） | ❌ | ✅ | **今回追加**。0〜10 整数、`factor=` 優先 |
| 4 | `geometryLayout=` XY/XYZ/XYM/XYZM | ✅ | ✅ | `geometrylayout`/`layout` 別名受理（.kasc opts は小文字化される） |
| 5 | 継続ビット未終端・範囲外文字などの**失敗行の識別と警告** | ⚠️ 黙って欠損座標 | ✅ | **今回追加**。`encodedPolylineStructureError` で事前検査し `console.warn` に件数+行番号+理由（先頭5件）。ol は例外を出さず欠損座標を返すことがあるため |
| 6 | 座標値数が次元数の倍数でない行の検出 | ❌ | ✅ | 同上の構造検査でカバー |
| 7 | 複数行 = 複数地物（1行1 LineString） | ✅ | ✅ | 有効行のみ地物化・無効行は読み飛ばし |
| 8 | `encodedpolyline:` 行タイプ別名 | ❌ | ✅ | **今回追加**。`shared/kasc.js` で `polyline` へ正規化（`line` 原文は保持） |
| 9 | XYZM の M 値 | ⚠️ | ⚠️ | GeoJSON ジオメトリに M を表現できないため `properties.m`（座標順配列）へ保持し描画は XY(Z) — 仕様上の近似として明記 |
| 10 | Encoded Polyline **エクスポート**（書き出し） | ❌ | ✅ | **今回追加**。`export-formats.js` で LineString/MultiLineString を1行1パート XY・1e5 出力。Google 公式例とバイト一致（`_p~iF~ps|U...`）・roundtrip 検証済み。非対応ジオメトリは skipped |

## Phase D — ギャップ台帳（2026-12-19 解消済み）

1. **パース失敗行の黙殺** ⚠️→✅ — ol/format/Polyline が切断列でも例外を出さない問題を構造事前検査で補完。`console.warn` で「N行を読み飛ばしました — 行番号: 理由」
2. **`encodedpolyline:` エイリアス未受理** ❌→✅ — kasc.js で正規形 `polyline` へ揃える
3. **`precision=` 桁数指定なし** ❌→✅ — ol 仕様に倣い `factor=10**precision` 換算
4. **エクスポート出力なし** ❌→✅ — `export-formats.js` + エクスポート UI/AI ツールへ `polyline` 形式追加（i18n 8言語ヒント更新）

## Phase E — 実機検証（全エンジン PASS）

- `probe-formats.mjs` `_polylineAudit` **10/10 true**: googleExample / factor1e6 / precision6 / xyz / xyzm（M は properties.m）/ multiValidLines / invalidWarned / encodedpolylineAlias / exportGoogleExample / exportRoundtrip
- 全6エンジン（cesium/maplibre/openlayers/leaflet/navara/gsimaps）で `polyline:` レイヤー描画確認・レイヤ一覧/作図リストに「エンコードポリライン」表示
- エクスポート: 全6エンジンで `formatOption: true`・ファイル名 `エンコードポリライン.polyline`・`exactGoogleExample: true`
- `probe-rec-formats.mjs` 全項目 PASS（推奨形式の回帰なし）
- `probe-polyline-geometrylayout.mjs` PASS（.kasc opts 小文字化回帰）

## Phase F — QGIS 側同期（geo_webview 5.2.5）

`C:\devin\qgis_live_harness\qgis-plugin\geo_webview\` へ反映済み:

- `kasc_import.py` — `encodedpolyline:` を `polyline:` の別名として受理し内部型を正規化（Canvas と同一規則）・`precision` を `_canvas_only_keys` 保持対象へ追加（`factor`/`geometrylayout`/`layout` は 5.2.3 で保持済み）
- `tests/unit/test_kasc_import.py` — 別名パース・`precision=` 保持の回帰テスト追加（41/41 PASS）
- `skills/webgis-import.md` — 保持キー記述を `factor/precision/geometrylayout/layout` へ更新
- `CHANGELOG.md` 5.2.5 エントリ + `metadata.txt` version = 5.2.5

なお QGIS 側で `polyline:` ファイル自体を OGR では直接読めない（GDAL に encoded polyline ドライバなし）のは既知の制限で、import 時は行・オプションの往復保持が担保される範囲。Canvas 側エクスポート（`.polyline` 書き出し）は QGIS 送出側の責務ではないため `kasugai_export.py` の変更は不要と判断。

## ドキュメント更新

- `docs/use/6-2-インスペクター.html` — polyline 行仕様（factor/precision/geometryLayout・失敗行警告・複数行）
- `docs/use/2-6-エクスポート.html` / `docs/panel.html` / `docs/features/v1.html` — エクスポート形式に Encoded Polyline 追加
- `docs/use/5-3-AIツール.html` — exportLayer ツールの format 列挙
- `docs/data.html` / `docs/use/1-10-マルチエンジン.html` — 形式対応表
