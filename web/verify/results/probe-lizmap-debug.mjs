// GetMap 不発の切り分け: 全リクエスト/コンソール/ソース構築状態を観測
const { chromium } = await import(
  "file:///C:/devin/kasugai_canvas/tools/hub-test/node_modules/playwright-core/index.mjs");
import { join } from "node:path";
import os from "node:os";

const KASC = "http://127.0.0.1:8521/test.kasc";
const CDN = "https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable";
const prof = join(os.tmpdir(), "kasc-probe-profile-lizdbg");
const ctx = await chromium.launchPersistentContext(prof,
  { channel: "chrome", headless: true }).catch(() =>
  chromium.launchPersistentContext(prof, { channel: "msedge", headless: true }));
const page = await ctx.newPage();
const reqs = [];
page.on("request", r => { if (r.url().includes("lizmap")) reqs.push(["req", r.url().slice(0, 150)]); });
page.on("response", r => { if (r.url().includes("lizmap")) reqs.push(["res" + r.status(), r.url().slice(0, 150)]); });
page.on("requestfailed", r => { if (r.url().includes("lizmap")) reqs.push(["FAIL:" + (r.failure()?.errorText || "?"), r.url().slice(0, 150)]); });
page.on("console", m => { const t = m.text(); if (/wms|lizmap|error/i.test(t)) console.log("CONSOLE", t.slice(0, 200)); });
page.on("pageerror", e => console.log("PAGEERR", String(e).slice(0, 200)));

await page.goto(`${CDN}/maplibre/?kasc=${encodeURIComponent(KASC)}`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForTimeout(9000);
console.log("lizmap requests:", reqs.length);
for (const [k, u] of reqs.slice(0, 6)) console.log(k, u);
// maplibre のソース一覧を確認
const info = await page.evaluate(() => {
  const out = { sources: [], layers: [] };
  try {
    const map = window.map || window._map || window.mlMap;
    if (map && map.getStyle) {
      const st = map.getStyle();
      for (const [id, s] of Object.entries(st.sources || {})) {
        if (/wms|lizmap/i.test(id) || (s.tiles && /lizmap/.test(s.tiles[0] || ""))) {
          out.sources.push({ id, type: s.type, tile0: (s.tiles || [""])[0]?.slice(0, 200) });
        }
      }
      out.allSourceIds = Object.keys(st.sources || {});
    } else {
      out.noMap = Object.keys(window).filter(k => /map/i.test(k)).slice(0, 10);
    }
  } catch (e) { out.err = String(e); }
  return out;
});
console.log(JSON.stringify(info, null, 1).slice(0, 1200));
await ctx.close().catch(() => {});
