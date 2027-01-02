// =============================================================================
// KASUGAI Canvas 埋め込みプラグイン for Lizmap Web Client (v7 同居/CDN 自動選択)
// =============================================================================
// 配置方法 (Lizmap カスタム JS 機構):
//   サーバーの media/js/<repository>/<project>/ に本ファイルを置くと、
//   そのプロジェクトの地図画面で自動的に読み込まれる。
//   例: media/js/montpellier/montpellier/kasugai-canvas.js
//
// 動作:
//   1. Lizmap の地図画面に「Canvas 3D」ボタンを追加する
//   2. クリックで全画面オーバーレイを開き、CDN 配信の KASUGAI Canvas を
//      iframe 埋め込みで起動する
//   3. Canvas 側は lizmap.js 変換(getProjectConfig → .kasc)で
//      このプロジェクトを読み込む
//
// 前提条件(重要):
//   * QGIS Server/Lizmap 側で CORS(Access-Control-Allow-Origin) が
//     有効であること。CDN(github.io) からの fetch がブラウザに止められる
//     ため、無効な場合はタイルが描画されない(2027-01 実測で確認)。
//     nginx/apache で Header 追加、または QGIS Server プラグインで対応する。
//   * Canvas 側に ?lizmap=<serviceUrl> 起動パラメータの実装が必要
//     (下記 GLUE_TODO。未実装の場合は Canvas の LIZMAP タブから手動取り込み)。
// =============================================================================
(function () {
  "use strict";

  // ---- 設定(デプロイ時に必要に応じて変更) ----
  // v7: 同居 Canvas(本格版・バージョン固定パス)と CDN 版の自動選択。
  // CANVAS_MODE: "auto"(既定: 同居をプローブし無ければCDN) / "cohosted" / "cdn"
  // これにより Canvas をサーバへインストールしていない一般の Lizmap でも
  // プラグインを置くだけで CDN 版 Canvas が使える(要: サーバ側 CORS 許可)。
  var CANVAS_MODE = "auto";
  var COHOSTED_BASE = "/canvas/v750"; // 同居版。バージョン固定パスでブラウザのヒューリスティックキャッシュ滞留を回避(v4 由来)
  var CDN_BASE = "https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable"; // CDN 版(GitHub Pages。max-age=600 なので恒久キャッシュ問題は起きにくい)
  var ENGINE = "cesium"; // 3D/重いコンテンツは cesium。2D なら maplibre/openlayers

  // 同居版の有無をプローブして使用ベースを決める(auto 時)。
  // 結果は sessionStorage にキャッシュし、ページ遷移ごとの再プローブを避ける。
  var resolvedBase = null;
  function probeBase(cb) {
    if (CANVAS_MODE === "cohosted") return cb(COHOSTED_BASE);
    if (CANVAS_MODE === "cdn") return cb(CDN_BASE);
    var cached = null;
    try { cached = sessionStorage.getItem("kasugai-canvas-base"); } catch (e) {}
    if (cached) return cb(cached);
    var probeUrl = COHOSTED_BASE + "/" + ENGINE + "/index.html";
    fetch(probeUrl, { method: "HEAD", cache: "no-store" }).then(function (res) {
      var base = res.ok ? COHOSTED_BASE : CDN_BASE;
      try { sessionStorage.setItem("kasugai-canvas-base", base); } catch (e) {}
      cb(base);
    }).catch(function () {
      try { sessionStorage.setItem("kasugai-canvas-base", CDN_BASE); } catch (e) {}
      cb(CDN_BASE);
    });
  }

  // 現在の Lizmap プロジェクトの service URL を推定する
  function currentServiceUrl() {
    var u = new URL(window.location.href);
    var path = u.pathname.replace(/\/view\/map.*$/, "/lizmap/service/");
    var q = new URLSearchParams();
    // Lizmap の map URL は /index.php/view/map?repository=X&project=Y
    var repo = u.searchParams.get("repository") || "";
    var proj = u.searchParams.get("project") || "";
    if (repo) q.set("repository", repo);
    if (proj) q.set("project", proj);
    return u.origin + path + "?" + q.toString();
  }

  function canvasUrl() {
    var service = currentServiceUrl();
    var base = resolvedBase || COHOSTED_BASE;
    // v3: Canvas 7.5.0 の ?lizmap= ブートパラメータでプロジェクトを直接開く
    return base + "/" + ENGINE + "/?lizmap=" + encodeURIComponent(service);
  }

  // v6: 既定は「別ウィンドウ」で開く。2D(Lizmap)と3D(Canvas)を並べて見る
  // 比較運用のためで、オーバーレイだと Lizmap 側が隠れてしまう。
  // 同居=同一オリジンなので、開いたウィンドウとは postMessage で直接
  // 通信でき、今後のカメラ同期(Lizmap OL ⇔ Canvas)の土台になる。
  // 同名ウィンドウを使い回し、2回目以降はフォーカスだけ移す。
  // ポップアップブロック時は従来のオーバーレイへフォールバックする。
  var canvasWindow = null;
  function openCanvasWindow() {
    var w = Math.round(Math.min(screen.availWidth * 0.5, 1100));
    var h = Math.round(Math.min(screen.availHeight * 0.9, 900));
    var left = Math.round(screen.availWidth - w - 20);
    var top = 40;
    var features = "width=" + w + ",height=" + h + ",left=" + left + ",top=" + top + ",resizable=yes,scrollbars=no";
    if (canvasWindow && !canvasWindow.closed) {
      canvasWindow.focus();
      return true;
    }
    canvasWindow = window.open(canvasUrl(), "kasugai-canvas-3d", features);
    if (canvasWindow) { canvasWindow.focus(); return true; }
    return false;
  }

  function openOverlay() {
    if (openCanvasWindow()) return;
    if (document.getElementById("kasugai-canvas-overlay")) {
      document.getElementById("kasugai-canvas-overlay").style.display = "flex";
      return;
    }
    var ov = document.createElement("div");
    ov.id = "kasugai-canvas-overlay";
    ov.style.cssText =
      "position:fixed;inset:0;z-index:5000;background:rgba(0,0,0,.55);" +
      "display:flex;align-items:center;justify-content:center;";
    var box = document.createElement("div");
    box.style.cssText =
      "position:relative;width:92vw;height:92vh;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 8px 40px rgba(0,0,0,.4);";
    var close = document.createElement("button");
    close.textContent = "✕ 閉じる";
    close.style.cssText =
      "position:absolute;top:8px;right:8px;z-index:10;padding:6px 12px;" +
      "border:0;border-radius:4px;background:#c33;color:#fff;cursor:pointer;";
    close.onclick = function () { ov.style.display = "none"; };
    var frame = document.createElement("iframe");
    frame.src = canvasUrl();
    frame.style.cssText = "width:100%;height:100%;border:0;";
    frame.setAttribute("allow", "fullscreen");
    box.appendChild(close);
    box.appendChild(frame);
    ov.appendChild(box);
    // v2: 背景クリックでは閉じない(誤閉じ防止)。✕ボタンのみで閉じる
    document.body.appendChild(ov);
  }

  function installButton() {
    if (document.getElementById("kasugai-canvas-btn")) return;
    // v5: 左の縦バー(#mapmenu)へネイティブメニュー項目として追加する。
    // 他の縮尺バー・座標表示との重なりを避けるため(右下の floating ボタンは廃止)。
    // 見つからない場合のみ floating ボタンへフォールバックする
    var ul = document.querySelector("#mapmenu ul.nav-list");
    if (ul) {
      var li = document.createElement("li");
      li.className = "kasugai-canvas nav-minidock";
      var a = document.createElement("a");
      a.id = "kasugai-canvas-btn";
      // v6: JS の window.open ではなく実リンク + 名前付き target にする。
      // ユーザーの実クリックなのでポップアップブロックに引っかからず、
      // 同名 target により2回目以降は同じウィンドウが使い回される
      a.href = canvasUrl();
      a.target = "kasugai-canvas-3d";
      a.setAttribute("rel", "tooltip");
      a.setAttribute("data-original-title", "Canvas 3D");
      a.setAttribute("data-placement", "right");
      a.setAttribute("data-container", "#content");
      a.title = "KASUGAI Canvas で3D表示を開く(" + (resolvedBase === CDN_BASE ? "CDN" : "同居") + "版)";
      // Lizmap のアイコンはスプライト CSS 依存のため、自作の立方体 SVG を
      // インラインで入れる(サイズ・色は既存アイコンに合わせる)
      a.innerHTML =
        '<span class="icon" style="display:inline-block;text-align:center;">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" style="vertical-align:middle;">' +
        '<path d="M12 2 L21 7 L21 17 L12 22 L3 17 L3 7 Z"/>' +
        '<path d="M12 22 L12 12 L21 7 M12 12 L3 7"/>' +
        '</svg></span>' +
        '<span class="menu-title">Canvas 3D</span>';
      // onclick は付けない。実リンクの既定動作(名前付き target で別ウィンドウ)を使う
      li.appendChild(a);
      ul.appendChild(li);
      return;
    }
    var btn = document.createElement("button");
    btn.id = "kasugai-canvas-btn";
    btn.textContent = "Canvas 3D";
    btn.title = "KASUGAI Canvas で3D表示を開く";
    btn.style.cssText =
      "position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:1500;padding:8px 14px;" +
      "border:0;border-radius:6px;background:#2f7d4f;color:#fff;font-weight:bold;" +
      "cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3);";
    btn.onclick = openOverlay;
    document.body.appendChild(btn);
  }

  // Lizmap の UI 構築完了を待つ(uicreated イベント)。なければ DOM 準備で即時。
  function boot() {
    // v7: 先に同居/CDN をプローブしてからメニューを設置する。
    // リンクの href にベースが必要なため、プローブ完了後にのみ設置する
    probeBase(function (base) {
      resolvedBase = base;
      if (window.lizMap && lizMap.events) {
        // uicreated は1度だけ発火。既に発火済みでもボタンは表示する
        lizMap.events.on({
          uicreated: function () { installButton(); }
        });
      }
      installButton(); // 保険(二重設置は installButton 内で防止)
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
