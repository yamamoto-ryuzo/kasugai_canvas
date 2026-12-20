// 認証付きリモート .kasc E2E 検証
// mock_auth_server(18080, Basic testuser:testpass, CORS無し) + kasugai_canvas(19510)
// A: ?kasc= の userinfo 埋め込み → 自動でプロキシ+認証経由ロード
// B: 認証情報なし → 資格情報ダイアログ → 入力 → プロキシ+認証経由ロード
import { chromium } from "file:///C:/devin/kasugai_canvas/tools/hub-test/node_modules/playwright-core/index.mjs";

const BASE = "http://127.0.0.1:19510";
const MOCK_HOST = "x.127.0.0.1.nip.io"; // 127.0.0.1 に解決される nip.io ホスト名
const KASC_HOST = `${MOCK_HOST}:18080`;
const results = [];

function check(name, ok, extra = "") {
  results.push({ name, ok, extra });
  console.log(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`);
}

// ---- 事前条件: mock ホストを /api/fetch の allow に一時登録 ----
// MOCK_HOST は 127.0.0.1 に解決されるため、サーバ側 SSRF ポリシー
// (fetch_target_allowed) で既定 403 になる。PUT /api/fetch/settings で
// exe 隣の kasugai_canvas.fetch.json を更新し、終了時に元の allow へ戻す
// (exe のパスを知らなくて済む)。API が使えない環境では手動で
// <exe dir>/kasugai_canvas.fetch.json に {"allow":["x.127.0.0.1.nip.io"]}
// を置くこと(README.md 参照)。
let originalAllow = null;
async function putAllow(allow) {
  const res = await fetch(`${BASE}/api/fetch/settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ allow }),
  });
  if (!res.ok) throw new Error(`PUT /api/fetch/settings -> ${res.status}`);
}
try {
  const res = await fetch(`${BASE}/api/fetch/settings`);
  if (!res.ok) throw new Error(`GET /api/fetch/settings -> ${res.status}`);
  originalAllow = (await res.json()).allow ?? [];
  if (!originalAllow.some((e) => e.trim().toLowerCase() === MOCK_HOST)) {
    await putAllow([...originalAllow, MOCK_HOST]);
    console.log(`allow リストへ ${MOCK_HOST} を一時追加(終了時に復元)`);
  }
  const probe = await fetch(
    `${BASE}/api/fetch?url=${encodeURIComponent(`http://${KASC_HOST}/project.json`)}`);
  check("事前条件: allow 設定で mock ホストが 403 にならない",
    probe.status !== 403, `status=${probe.status}`);
} catch (e) {
  console.error(`fetch settings API 経由で allow を設定できません: ${e.message}`);
  console.error(`手動: kasugai_canvas.exe 隣の kasugai_canvas.fetch.json に ` +
    `{"allow":["${MOCK_HOST}"]} を置いてください(詳細は README.md)`);
  process.exit(2);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  // ---- A: userinfo URL ----
  {
    const page = await browser.newPage();
    const proxied = [];
    page.on("request", (req) => {
      if (req.url().includes("/api/fetch?url=")) proxied.push(decodeURIComponent(req.url()));
      if (req.url().includes("test.geojson") || req.url().includes("test.kasc"))
        console.log("REQ", req.url());
    });
    page.on("response", (res) => {
      if (res.url().includes("test.geojson") || res.url().includes("test.kasc"))
        console.log("RES", res.status(), res.url());
    });
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning")
        console.log("CONSOLE", m.type(), m.text().slice(0, 200));
    });
    const kasc = `http://testuser:testpass@${KASC_HOST}/test.kasc`;
    await page.goto(`${BASE}/cesium/?kasc=${encodeURIComponent(kasc)}`);
    try {
      await page.waitForFunction(
        () => document.body.innerText.includes("認証テストレイヤ"),
        { timeout: 30000 });
      check("A: レイヤ名が一覧に表示", true);
    } catch (e) {
      check("A: レイヤ名が一覧に表示", false, String(e).slice(0, 200));
    }
    const hitKasc = proxied.some((u) => u.includes("test.kasc"));
    const hitGeojson = proxied.some((u) => u.includes("test.geojson"));
    check("A: .kasc が /api/fetch 経由", hitKasc, proxied.join(" | ").slice(0, 300));
    check("A: 相対参照(test.geojson)も /api/fetch 経由", hitGeojson);
    const leaked = proxied.filter((u) => u.includes("testuser") || u.includes("testpass"));
    check("A: userinfo が内部URLへ漏洩しない", leaked.length === 0, leaked.join(" | ").slice(0, 200));
    await page.close();
  }

  // ---- B: ダイアログ入力 ----
  {
    const page = await browser.newPage();
    const kasc = `http://${KASC_HOST}/test.kasc`;
    await page.goto(`${BASE}/cesium/?kasc=${encodeURIComponent(kasc)}`);
    // 資格情報ダイアログが出るまで待つ(直接 fetch 失敗 → プロキシ 401 → ダイアログ)
    try {
      await page.waitForSelector('input[autocomplete="username"]', { timeout: 30000 });
      check("B: 資格情報ダイアログ表示", true);
      const form = page.locator('input[type="password"]')
        .locator('xpath=ancestor::form[1]');
      await page.fill('input[autocomplete="username"]', "testuser");
      await page.fill('input[type="password"]', "testpass");
      await form.locator('button[type="submit"]').click();
      await page.waitForFunction(
        () => document.body.innerText.includes("認証テストレイヤ"),
        { timeout: 30000 });
      check("B: ダイアログ入力後にレイヤ表示", true);
    } catch (e) {
      check("B: ダイアログ経由ロード", false, String(e).slice(0, 300));
    }
    await page.close();
  }
  // ---- C: 2D エンジンで URL 再生成時に userinfo を残さない ----
  // writeUrlView(アドレスバー書換)と buildShareUrl(共有URL)の両方で
  // 資格情報が取り除かれることを maplibre で確認(cesium 以外の writeUrlView 経路)
  {
    const page = await browser.newPage();
    const kasc = `http://testuser:testpass@${KASC_HOST}/test.kasc`;
    await page.goto(`${BASE}/maplibre/?kasc=${encodeURIComponent(kasc)}`);
    try {
      await page.waitForFunction(
        () => document.body.innerText.includes("認証テストレイヤ"),
        { timeout: 30000 });
      check("C: maplibre でレイヤ名が一覧に表示", true);
    } catch (e) {
      check("C: maplibre でレイヤ名が一覧に表示", false, String(e).slice(0, 200));
    }
    // カメラ移動 → moveend → writeUrlView でアドレスバーが再生成される
    try {
      await page.evaluate(() => window.kasugaiApi?.flyTo({ latitude: 35.7, longitude: 139.75, zoom: 11 }));
      await page.waitForFunction(
        () => !location.href.includes("testpass") && !location.href.includes("testuser"),
        { timeout: 15000 });
      check("C: カメラ操作後のアドレスURLに userinfo が残らない", true);
    } catch (e) {
      check("C: カメラ操作後のアドレスURLに userinfo が残らない", false, String(e).slice(0, 200));
    }
    try {
      const share = await page.evaluate(() => window.kasugaiApi?.buildShareUrl?.() || "");
      check("C: 共有URLに userinfo が含まれない",
        !!share && !share.includes("testpass") && !share.includes("testuser"), share.slice(0, 200));
    } catch (e) {
      check("C: 共有URLに userinfo が含まれない", false, String(e).slice(0, 200));
    }
    await page.close();
  }

  // ---- D: session-state が localStorage へ userinfo を残さない ----
  // ?kasc=<userinfo付URL> ロード直後の localStorage["kasugai:session-state"]
  // に資格情報が書き込まれないこと、および userinfo 付き ?kasc= のまま
  // エンジン切替しても matchSessionState が一致して引継ぎ対象になることを確認
  {
    const page = await browser.newPage();
    const kasc = `http://testuser:testpass@${KASC_HOST}/test.kasc`;
    await page.goto(`${BASE}/cesium/?kasc=${encodeURIComponent(kasc)}`);
    try {
      await page.waitForFunction(
        () => document.body.innerText.includes("認証テストレイヤ"),
        { timeout: 30000 });
      const stRaw = await page.evaluate(
        () => localStorage.getItem("kasugai:session-state") || "");
      check("D: localStorage(session-state)に userinfo が含まれない",
        !!stRaw && !stRaw.includes("testuser") && !stRaw.includes("testpass"),
        stRaw.slice(0, 200));
      const matched = await page.evaluate(async () => {
        const m = await import("/shared/session-state.js");
        return !!m.matchSessionState();
      });
      check("D: userinfo 付き ?kasc= のままでも matchSessionState が一致", matched);
      // 切替リンク(生 ?kasc= 引継ぎ)そのままで maplibre へ遷移
      const switchHref = await page.evaluate(
        () => document.querySelector('#engines a[data-engine="maplibre"]')?.href || "");
      if (!switchHref) throw new Error("maplibre 切替リンクが見つからない");
      await page.goto(switchHref);
      await page.waitForFunction(
        () => document.body.innerText.includes("認証テストレイヤ"),
        { timeout: 30000 });
      const matched2 = await page.evaluate(async () => {
        const m = await import("/shared/session-state.js");
        return !!m.matchSessionState();
      });
      check("D: 切替先エンジンでも matchSessionState が一致", matched2);
      const stRaw2 = await page.evaluate(
        () => localStorage.getItem("kasugai:session-state") || "");
      check("D: 切替後の localStorage にも userinfo が含まれない",
        !stRaw2.includes("testuser") && !stRaw2.includes("testpass"));
    } catch (e) {
      check("D: session-state の userinfo 非残留と引継ぎ一致", false, String(e).slice(0, 300));
    }
    await page.close();
  }
} finally {
  await browser.close();
  if (originalAllow) {
    try {
      await putAllow(originalAllow);
      console.log("allow リストを元に戻しました");
    } catch (e) {
      console.error(`allow リストの復元に失敗: ${e.message}`);
    }
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n=== ${results.length - failed.length}/${results.length} passed ===`);
process.exit(failed.length ? 1 : 0);
