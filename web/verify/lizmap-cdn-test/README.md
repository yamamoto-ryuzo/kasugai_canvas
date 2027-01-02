# Lizmap CDN-CANVAS 埋め込み 最小実証 (2027-01-02)

「Lizmap 埋め込み方針は、CDN-CANVAS を埋め込む」の最小実証記録。

## 検証した構成

```
[Lizmap (lizmap.yamakun.net)]  montpellier プロジェクト(QGIS Server の WMS)
   ↑ OGC WMS (cross-origin)
[CDN-CANVAS]  https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable/<engine>/?kasc=...
```

## 成果物

| ファイル | 内容 |
|---|---|
| `test.kasc` | montpellier WMS 4層(tramway/tramstop/publicbuildings/SousQuartiers)+OSM base+カメラを引く検証プロジェクト |
| `test-cors.kasc` | 同上をローカル CORS プロキシ経由にしたシミュレート版 |
| `serve.py` | 検証用配信+CORSプロキシ(8521)。CORS 有効化済みサーバの挙動をシミュレート |
| `plugin/kasugai-canvas.js` | **Lizmap 埋め込みプラグイン v1 ドラフト**。`media/js/<repo>/<project>/` に置けば地図画面に「Canvas 3D」ボタン+全画面オーバーレイ iframe を追加 |
| `../results/probe-lizmap-cdn.mjs` | CDN x 実 Lizmap WMS の端到端プローブ |
| `../results/probe-lizmap-cdn-*.png` | スクリーンショット証跡 |

## 検証結果(実測)

### 成功した部分
1. **CDN-CANVAS が .kasc の wms: 行で Lizmap プロジェクトを正しく解釈**: maplibre/cesium 両エンジンでレイヤ一覧に4層が表示・チェック状態、カメラは Montpellier 中心に正しく適用(screenshot 証跡あり)
2. **lizmap.yamakun.net の WMS 自体は健全**: 手組み GetMap URL(EPSG:3857・v1.1.1)に 200 image/png で応答
3. **GetMap リクエストは Canvas から実際に発行される**(ネットワーク観測で確認)

### 判明したブロッカー(本番でも該当)
- **lizmap.yamakun.net は CORS ヘッダを返さない**(2027-01-02 実測: `Access-Control-Allow-Origin` なし)。MapLibre/Cesium は fetch でタイルを取るため、ブラウザがブロックし描画できない
- 対処: **サーバ管理者が CORS を有効化する必要がある**(nginx/apache の Header 追加または QGIS Server CORS プラグイン)。これは任意 WebGIS が別オリジンから WMS を消費する際の標準要件

### テスト環境固有のノイズ(本番では発生しない)
- ローカルプロキシ検証は `https(github.io) → http(127.0.0.1)` の Mixed Content で阻まれた。本番は両端 HTTPS のため非該当
- なおエンジンの WMS 描画チェーン自体は `probe-wms-featureinfo.mjs`(mock WMS・CORS あり)で全6エンジン 12/12 pass 済み(2026-12-28)であり、CORS さえ有効なら描画できることは既証

## 埋め込みに必要な残タスク

1. **[ユーザー/管理者] lizmap.yamakun.net への CORS 有効化** — `Access-Control-Allow-Origin` を WMS/WFS 応答に付与
2. **[ユーザー/管理者] plugin/kasugai-canvas.js の配置** — `media/js/<repository>/<project>/` への設置(サーバ側ファイル配置権限が必要)
3. **[Canvas 開発] `?lizmap=<serviceUrl>` ブートパラメータ** — 起動時に lizmap.js 変換を自動実行する接着。現状プラグインは service URL をクリップボードにコピーするフォールバック(手動で LIZMAP タブ取り込み)。これが実装されればボタン一発で開く
4. (任意) Canvas→Lizmap カメラ連動・認証つきプロジェクトでの資格情報引き継ぎ

---

## 2027-01-02 実サーバデプロイ記録(run R-ec92f5c28913) — テストサイトとして恒久保持(ユーザー指示)

**lizmap.yamakun.net への同居デプロイを完了。このテストサイトは削除せず今後も検証に利用する。**

### サーバ実態(調査結果)
- 実際のホスティングは **WebARENA Indigo VPS**(AcuGIS ではない。AcuGIS は構想段階)
- 現行サーバ IP: **157.120.32.254**(DNS 解決先)。ユーザー提示の 164.70.90.148 は旧インスタンスと思われ SSH 到達不可
- Ubuntu 24.04.3 / apache2 + php8.3-fpm + PostgreSQL 16 / **Py-QGIS-Server**(port 7200, workers=4, rootdir=/var/www, lizmap_api 有効)
- Lizmap 3.9.7: `/var/www/html/lizmap` → symlink `/var/www/lizmap-web-client-3.9.7/lizmap/www`
- リポジトリ: `montpellier`(Demo) `/var/www/lizmap-web-client-3.9.7/lizmap/lizmap-modules/lizmapdemo/qgis-projects/demoqgis`
- SSH: ubuntu@157.120.32.254, 鍵 `~/.ssh/lizmap-yamakun-net`(正本は `G:\マイドライブ\lizmap.yamakun.net\identity`)、**sudo パスワードレス可**
- 接続情報は `C:\devin\.env` に集約済み

### デプロイ済み資産(すべて恒久保持)
| パス | 内容 |
|---|---|
| `/var/www/html/canvas/stable/` | Canvas エンジン(kasugai-canvas-web stable 同期・48MB)。`https://lizmap.yamakun.net/canvas/stable/<engine>/` で公開中 |
| `/var/www/html/canvas-test/lizmap-demo.kasc` | montpellier WMS 4レイヤ検証プロジェクト |
| `demoqgis/media/js/default/kasugai-canvas.js` | 埋め込みプラグイン v2 同居版(背景クリック誤閉じ防止) |
| `/etc/apache2/sites-enabled/lizmap-le-ssl.conf` | `Header always set Access-Control-Allow-Origin "*"` 追加(bak-20270102 バックアップあり) |

### 検証結果(2027-01-02)
1. **同一オリジン WMS 描画**: `/canvas/stable/maplibre/?kasc=...lizmap-demo.kasc` で montpellier WMS 4レイヤ(tramway/tramstop/publicbuildings/SousQuartiers)が完全描画 — スクリーンショット証跡あり。CORS ブロッカー解消を実証
2. **cesium でもプロジェクト消費確認**(3D globe + OSM + レイヤ一覧)
3. **Lizmap 埋め込み**: montpellier 地図画面に「Canvas 3D」ボタン表示 → 押下で全画面オーバーレイ + iframe 内 Canvas Cesium(3D 建物描画)動作。v2 で誤閉じ修正済み
4. **CORS 有効化済み**のため CDN(github.io)からの消費経路も疎通可能になった

### 更新手順(Canvas 側更新時)
```
cd /c/devin/kasugai-canvas-web && tar czf /tmp/canvas-stable.tgz -C stable .
scp -i ~/.ssh/lizmap-yamakun-net /tmp/canvas-stable.tgz ubuntu@157.120.32.254:/tmp/
ssh -i ~/.ssh/lizmap-yamakun-net ubuntu@157.120.32.254 \
  "sudo tar xzf /tmp/canvas-stable.tgz -C /var/www/html/canvas/stable && sudo chown -R www-data:www-data /var/www/html/canvas"
```

### 残課題
- Canvas 側 `?lizmap=<serviceUrl>` ブートパラメータ未実装(現状は手動取り込み or .kasc 指定)
- ボタン押下で「このプロジェクト」を自動で開く接着は ?lizmap= 実装後に有効化

## 2026-01-02 追記: 静的ファイルのキャッシュ対策

症状: デプロイ更新後もブラウザに反映されない。原因は Apache が `/canvas/` 配下の静的ファイルに Cache-Control を返さず、ブラウザのヒューリスティックキャッシュが古い JS を保持し続けたこと(Canvas は app.js に ?t= バスティングを付けるが共有モジュール import には効かない)。

対策: `lizmap-le-ssl.conf` に以下を追加済み(bak-20270102-cache あり):

```
<Location "/canvas/">
  Header always set Cache-Control "no-cache"
</Location>
```

no-cache は「毎回サーバへ再検証」の意味で、ETag により未変更なら 304 で転送量は増えない。**今後デプロイしたら即時反映される**。既存ブラウザの古いキャッシュだけは遡及して消せないため、一度だけ Ctrl+Shift+R(強制リロード)が必要。

## 2026-01-02 追記2: バージョン固定パス運用(cache poison 対策の決定版)

症状: no-cache ヘッダ追加後も、**以前にキャッシュされた共有モジュール JS が transferSize=0 で使われ続け**た(performance API で実測)。既存キャッシュエントリは新ヘッダに遡及せず、ヒューリスティックキャッシュの寿命が尽きるまで古版を返し続けるため。

対策(決定版): **デプロイごとにバージョン固定パスへ配置し、プラグインの参照先をそのパスへ変える**。URL パス自体が変わるためキャッシュは一切効かず、強制リロードすら不要。

```
/var/www/html/canvas/
  ├─ stable/   … 最新版(直リンク・検証用)
  └─ v750/     … バージョン固定(埋め込みプラグインの参照先)
```

プラグイン v4: `CANVAS_BASE = "/canvas/v750"`。**今後の更新手順**: (1)stable を更新 (2)`cp -r stable v<版>` で新版本パス作成 (3)プラグインの CANVAS_BASE を書き換えて media/js へ再配置。プラグイン js は Lizmap が mtime クエリを付けるため自動でキャッシュ bust される。

検証: キャッシュ保持ブラウザで lizmap-ui.js transferSize=11182(ネットワーク取得)・t=4s で montpellier 適用・カメラ 43.607/3.881 を確認。

## 2026-01-02 追記3: プラグイン v5 — 左縦バーのネイティブメニュー化

v4 までの右下 floating ボタンは縮尺バー・座標表示・overview と重なっていたため廃止。Lizmap 左の縦バー `#mapmenu ul.nav-list` へ `li.kasugai-canvas.nav-minidock` として挿入する方式に変更(アイコンはインライン SVG の立方体、ツールチップ「Canvas 3D」)。#mapmenu が無い環境では中央下 floating へフォールバック。
