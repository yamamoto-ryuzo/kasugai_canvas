// KASUGAI Canvas ドキュメント共通ナビゲーション
// 使い方: <script src="nav.js" defer></script>（auth/ 配下は ../nav.js）
// - 左サイドバーにサイト内リンク・デモリンクを生成
// - 現在ページを自動ハイライト
// - JS が無効でも本文は通常表示される（サイドバーだけ出ない）
(function () {
  const base = new URL('.', document.currentScript.src).pathname;
  const VERSION = 'v7.4.7';

  // ナビ構造 = Canvas UI の章・節構成
  //   章（グループ）= パネルの呼び名（レイヤパネル・ツール・AIチャット・管理・プラグイン）
  //   節（項目）    = パネル内のタブ・ツール・サブペイン名（実際の UI 表記に合わせる）
  // UI に直接対応しないページは「参考 —」章、機能追加の履歴は
  // features.html（バージョン履歴のカード索引）に集約する
  const GROUPS = [
    {
      // ==== 概要（トップページ＝Canvas UI の説明） ====
      section: '概要',
      sectionHref: 'index.html',
      items: [
        { href: 'index.html', text: '1-1 Canvas UI の説明' },
        { href: 'engines.html', text: '1-2 エンジン（特徴と使い分け）' },
        { href: 'data-recommend.html', text: '1-3 データ形式（推奨）' },
        { href: 'data.html', text: '1-4 データ形式（標準）' },
        { href: 'data-optional.html', text: '1-5 データ形式（オプション・エンジン別）' },
      ]
    },
    {
      // ==== 使い方（UI パネル単位の章立て・use/ 配下に項目ごと1ファイル） ====
      section: '使い方',
      // 画面左パネル（レイヤパネル）のタブ＋パネル下部の engine: 切替リンク。
      label: '1. レイヤパネル',
      href: 'panel.html',
      items: [
        { href: 'use/1-1-レイヤ.html', text: '1-1 レイヤ' },
        { href: 'use/1-2-凡例.html', text: '1-2 凡例' },
        { href: 'use/1-3-検索.html', text: '1-3 検索' },
        { href: 'use/1-4-属性.html', text: '1-4 属性' },
        { href: 'use/1-5-カメラ.html', text: '1-5 カメラ' },
        { href: 'use/1-6-表示.html', text: '1-6 表示' },
        { href: 'use/1-7-情報.html', text: '1-7 情報' },
        { href: 'use/1-8-FLY.html', text: '1-8 FLY（プレゼンテーション）' },
        { href: 'use/1-9-ポータル.html', text: '1-9 ポータル' },
        { href: 'use/1-10-マルチエンジン.html', text: '1-10 マルチエンジン（engine: 切替）' },
      ]
    },
    {
      // 🧰 ツールボタンで開くツールドックのサブタブ
      label: '2. ツール',
      href: 'panel.html#tools-cards',
      items: [
        { href: 'use/2-1-計測.html', text: '2-1 計測' },
        { href: 'use/2-2-選択集計.html', text: '2-2 選択・集計' },
        { href: 'use/2-3-作図.html', text: '2-3 作図' },
        { href: 'use/2-4-標高断面.html', text: '2-4 標高断面' },
        { href: 'use/2-5-見通し.html', text: '2-5 見通し判定' },
        { href: 'use/2-6-エクスポート.html', text: '2-6 エクスポート' },
        { href: 'use/2-7-印刷.html', text: '2-7 印刷' },
        { href: 'use/2-8-時系列.html', text: '2-8 時系列' },
      ]
    },
    {
      // 地図右下のナビゲーションツールバー操作群
      label: '3. ナビゲーション',
      href: 'use/3-1-コンパス.html',
      items: [
        { href: 'use/3-1-コンパス.html', text: '3-1 コンパス・3D・オービット' },
        { href: 'use/3-2-表示履歴.html', text: '3-2 表示履歴 ◀ ▶' },
        { href: 'use/3-3-矩形ズーム.html', text: '3-3 矩形ズーム' },
        { href: 'use/3-4-地点座標.html', text: '3-4 地点座標の取得' },
        { href: 'use/3-5-現在地.html', text: '3-5 現在地へ移動・フルスクリーン' },
      ]
    },
    {
      // 地図右上のベースマップセレクト＋別アプリで開くボタン群
      label: '4. ベースマップ',
      href: 'use/4-1-ベースマップ.html',
      items: [
        { href: 'use/4-1-ベースマップ.html', text: '4-1 ベースマップ選択' },
        { href: 'use/4-2-別アプリ.html', text: '4-2 別アプリで開く（CDN・アプリ・Google Earth）' },
      ]
    },
    {
      label: '5. AIチャット',
      href: 'ai-chat.html',
      items: [
        { href: 'use/5-1-内蔵AI.html', text: '5-1 【API】内蔵AI（Google 連携・AI）' },
        { href: 'use/5-2-外部エージェント.html', text: '5-2 【ブリッジ】外部エージェント連携（Copilot・Devin・Antigravity）' },
        { href: 'use/5-3-AIツール.html', text: '5-3 AI ツール仕様' },
        { href: 'use/5-4-ブリッジハブ.html', text: '5-4 ブリッジハブ（bridge-hub.exe）' },
        { href: 'use/5-5-AI連携.html', text: '5-5 AI 連携の構成' },
        { href: 'use/5-6-解析.html', text: '5-6 解析（予定）' },
      ]
    },
    {
      // ⚙ 管理ウィンドウのカテゴリ（プロジェクト・AI・Google Maps・アプリ・その他）
      label: '6. 管理',
      href: 'manage.html',
      items: [
        { href: 'use/6-1-プロジェクト.html', text: '6-1 プロジェクト' },
        { href: 'use/6-2-インスペクター.html', text: '6-2 インスペクター' },
        { href: 'use/6-3-AI.html', text: '6-3 AI' },
        { href: 'use/6-4-GoogleMaps.html', text: '6-4 Google Maps' },
        { href: 'use/6-5-アプリ.html', text: '6-5 アプリ' },
        { href: 'use/6-6-その他.html', text: '6-6 その他' },
      ]
    },
    {
      // PLUGIN/ に置く拡張パネル（パネルタブへ追加される）
      label: '7. プラグイン',
      href: 'plugins.html',
      items: [
        {
          href: 'use/7-1-認証.html', text: '7-1 認証とプラグイン',
          children: [
            { href: 'auth/none.html', text: '認証なし（none）' },
            { href: 'auth/local.html', text: 'ローカル認証' },
            { href: 'auth/password.html', text: '簡易パスワード' },
            { href: 'auth/pages.html', text: 'Cloudflare Pages' },
            { href: 'auth/workers.html', text: 'Cloudflare Workers' },
            { href: 'auth/cloudrun.html', text: 'Cloud Run' }
          ]
        },
        { href: 'use/7-2-プラグイン.html', text: '7-2 プラグイン・外部連携' },
        { href: 'use/7-3-開発基盤.html', text: '7-3 開発・公開基盤（V12計画）' },
      ]
    },
    {
      // ==== QGIS連携（前提: geo_webview「WEBVIEW」プラグイン → Web化 / 3DVIEW化 / 双方向） ====
      section: 'QGIS連携',
      sectionHref: 'tech/1-1-QGIS連携.html',
      label: '1. 概要・導入',
      href: 'tech/1-1-QGIS連携.html',
      items: [
        { href: 'tech/1-1-QGIS連携.html', text: '1-1 QGIS・WEBVIEWとは（導入の流れ）' },
      ]
    },
    {
      label: '2. プロジェクトWeb化',
      href: 'tech/1-1-QGIS連携.html',
      items: [
        { href: 'qgis-delivery.html', text: '2-1 QGIS連携の利用方法' },
        { href: 'features/v7.html', text: '2-2 方針・構成' },
        { href: 'qgis.html', text: '2-3 実装済みの再現範囲' },
      ]
    },
    {
      // ==== QGIS の3D View として Canvas を使う（live セッション・2画面運用） ====
      label: '3. 3DVIEW化（ライブビューア）',
      href: 'features/v7.html#live',
      items: [
        { href: 'features/v7.html#live', text: '3-1 Open Canvas Live View・live 同期' },
      ]
    },
    {
      // ==== Canvas → QGIS の復路（書き戻し・地物投入・URL 取込） ====
      label: '4. 双方向オーサリング',
      href: 'features/v8.html',
      items: [
        { href: 'features/v8.html', text: '4-1 QGIS ⇄ Canvas の往復' },
      ]
    },
    {
      // ==== カスタマイズ（ui.config.json で配備先ごとの UI 調整・V9） ====
      section: 'カスタマイズ',
      label: '1. UIカスタマイズ',
      href: 'ui-config.html',
      items: [
        { href: 'ui-config.html', text: '1-1 ui.config.json（表示/初期値/リンク先）' },
      ]
    },
    {
      // ==== エンジン自体の自前配信・改造・AI 教材利用（CDN を使わない運用） ====
      label: '2. エンジン自前配信・教本',
      href: 'engine-customize.html',
      items: [
        { href: 'engine-customize.html', text: '2-1 自前配信・独自カスタマイズ' },
        { href: 'engine-ai-textbook.html', text: '2-2 AI 教本としての利用（自前 WebGIS 開発）' },
      ]
    },
    {
      // ==== 閉鎖環境（ライブラリも同梱して CDN ゼロにする配信形態） ====
      label: '3. 閉鎖環境での利用',
      href: 'engine-offline.html',
      items: [
        { href: 'engine-offline.html', text: '3-1 ライブラリのローカル化（Cesium 等）' },
      ]
    },
    {
      // ==== プラグインによるユーザーパネル追加（パネルタブ拡張。今後拡大） ====
      label: '4. ユーザーパネル',
      href: 'user-panels.html',
      items: [
        { href: 'user-panels-webview.html', text: '4-1 WEBVIEW連携（カスタムレイヤ＋フィルタ）' },
        { href: 'user-panels-js.html', text: '4-2 JS作成（自作プラグイン）' },
      ]
    },
    {
      // ==== 技術資料（UI パネルに対応しない技術系ドキュメント・tech/ 配下） ====
      section: '技術資料',
      label: '1. 設定・システム構成',
      items: [
        {
          href: 'tech/1-1-配信実行形態.html', text: '1-1 配信・実行形態',
          children: [
            { href: 'datahost.html', text: 'ブラウザ WebGIS（外部ホスト配信）' },
            { href: 'boot-params.html', text: 'URL ブートパラメータ（kasc/project/lizmap/カメラ）' },
            { href: 'runtime-cache.html', text: 'ランタイム永続キャッシュ' },
          ]
        },
        {
          href: 'tech/1-2-設定内部仕様.html', text: '1-2 設定・内部仕様',
          children: [
            { href: 'performance.html', text: '描画性能とデータ形式方針' },
            { href: 'library.html', text: 'ライブラリ' },
            { href: 'architecture.html', text: 'システム構成' },
            { href: 'features/v0.html', text: '実装詳細（システム基本構成）' },
            { href: 'security.html', text: 'セキュリティ対策' },
          ]
        },
      ]
    },
    {
      // バージョン別の機能追加履歴は tech/2-1（旧 features.html）のカード索引へ集約。
      // NAV には挑戦中のイベントのみ掲載。終了したイベントは records.html へ
      label: '2. 履歴・記録',
      items: [
        { href: 'tech/2-1-バージョン履歴.html', text: '2-1 バージョン履歴（機能カード索引）' },
        { href: 'g-idea.html', text: '2026/09-12 イチBizアワード2026 提案書' },
        { href: 'zennfes.html', text: '2026/11-12 Zennfes Autumn 2026 さくらのAIチャレンジ祭り' },
        { href: 'records.html', text: '📁 終了したイベントの記録' }
      ]
    }
  ];


  const DEMOS = [
    { href: 'https://yamamoto-ryuzo.github.io/kasugai-canvas-web/', text: '▶ デモ（CDN ホスト版）' },
    { href: 'https://yamamoto-ryuzo.github.io/kasugai-canvas-web/V6/', text: '▶ V6 デモ（CDN ホスト版・最終版固定）' },
    { href: 'https://github.com/yamamoto-ryuzo/kasugai_canvas/issues', text: '🐛 問い合わせ（GitHub Issues）' }
  ];

  function norm(path) {
    // 末尾の index.html / / と #hash を正規化し、日本語ファイル名用にデコードして比較できる形にする
    let p = path.replace(/#.*$/, '').replace(/index\.html$/, '').replace(/\/$/, '');
    try { p = decodeURIComponent(p); } catch (e) { /* 不正な%列はそのまま */ }
    return p;
  }
  const current = norm(location.pathname);

  function isActive(href) {
    return norm(base + href) === current;
  }

  const nav = document.createElement('aside');
  nav.id = 'site-nav';

  let html = `<div class="nav-title"><a href="${base}index.html">KASUGAI Canvas</a><span class="nav-version">${VERSION}</span></div>`;


  html += '<div class="nav-demos">';
  for (const d of DEMOS) {
    html += `<a class="nav-demo" href="${d.href.startsWith('http') ? d.href : base + d.href}"${d.href.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : ''}>${d.text}</a>`;
  }
  html += '</div>';

  for (const g of GROUPS) {
    if (g.section) html += g.sectionHref
      ? `<div class="nav-section"><a href="${base}${g.sectionHref}">${g.section}</a></div>`
      : `<div class="nav-section">${g.section}</div>`;
    html += '<div class="nav-group">';
    if (g.label) {
      const lActive = g.href && isActive(g.href) ? ' class="active"' : '';
      html += g.href
        ? `<div class="nav-group-label"><a href="${base}${g.href}"${lActive}>${g.label}</a></div>`
        : `<div class="nav-group-label">${g.label}</div>`;
    }
    html += '<ul>';
    for (const item of g.items) {
      const active = isActive(item.href) ? ' class="active"' : '';
      html += `<li><a href="${base}${item.href}"${active}>${item.text}</a>`;
      if (item.children) {
        html += '<ul class="nav-sub">';
        for (const c of item.children) {
          const cActive = isActive(c.href) ? ' class="active"' : '';
          html += `<li><a href="${base}${c.href}"${cActive}>${c.text}</a></li>`;
        }
        html += '</ul>';
      }
      html += '</li>';
    }
    html += '</ul></div>';
  }

  nav.innerHTML = html;
  document.body.prepend(nav);
  document.body.classList.add('has-nav');

  // サイドバーのスクロール位置をページ遷移間で保持（タブ単位）
  const SCROLL_KEY = 'kasugai-docs-nav-scroll';
  try {
    const savedTop = sessionStorage.getItem(SCROLL_KEY);
    if (savedTop) nav.scrollTop = parseInt(savedTop, 10) || 0;
    let scrollTimer = null;
    nav.addEventListener('scroll', () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        try { sessionStorage.setItem(SCROLL_KEY, String(nav.scrollTop)); } catch (e) { /* 無視 */ }
      }, 80);
    });
  } catch (e) { /* sessionStorage 不可時は位置保持なし */ }

  // モバイル用ハンバーガー
  const btn = document.createElement('button');
  btn.className = 'nav-toggle';
  btn.type = 'button';
  btn.setAttribute('aria-label', 'メニュー');
  btn.textContent = '☰';
  btn.addEventListener('click', () => document.body.classList.toggle('nav-open'));
  document.body.prepend(btn);
  nav.addEventListener('click', (e) => {
    if (e.target.closest('a')) document.body.classList.remove('nav-open');
  });
})();
