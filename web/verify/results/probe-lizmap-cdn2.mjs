// CORS 有効化シミュレート版検証: test-cors.kasc (プロキシ経由 WMS) で GetMap が通るか
const { chromium } = await import(
  "file:///C:/devin/kasugai_canvas/tools/hub-test/node_modules/playwright-core/index.mjs");
import { join } from "node:path";
import os from "node:os";

const KASC = "http://127.0.0.1:8521/test-cors.kasc";
const CDN = "https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable";
const engines = process.argv[2] ? process.argv[2].split(",") : ["maplibre", "cesium"];
const prof = join(os.tmpdir(), "kasc-probe-profile-lizcdn2");
const ctx = await chromium.launchPersistentContext(prof,
  { channel: "chrome", headless: true }).catch(() =>
  chromium.launchPersistentContext(prof, { channel: "msedge", headless: true }));
const results = [];
const ok = (name, cond, extra = "") => {
  results.push([name, cond]);
  console.log(cond ? "PASS" : "FAIL", name, extra);
};
for (const engine of engines) {
  const page = await ctx.newPage();
  const errs = [];
  let getmapOk = 0;
  page.on("pageerror", e => errs.push(String(e).slice(0, 160)));
  page.on("response", r => {
    if (!r.url().includes("/proxy/")) return;
    if (!/REQUEST=GetMap/i.test(r.url())) return;
    if (r.status() === 200 && (r.headers()["content-type"] || "").includes("image")) getmapOk++;
  });
  try {
    await page.goto(`${CDN}/${engine}/?kasc=${encodeURIComponent(KASC)}`,
      { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForTimeout(engine === "cesium" ? 12000 : 8000);
    ok(`${engine}.getmap-200`, getmapOk > 0, `ok=${getmapOk}`);
    await page.screenshot({ path: `probe-lizmap-cdn2-${engine}.png` }).catch(() => {});
    if (errs.length) console.log(`${engine} PAGEERR`, errs[0]);
  } catch (e) {
    ok(`${engine}.run`, false, String(e).slice(0, 160));
  }
  await page.close().catch(() => {});
}
await ctx.close().catch(() => {});
const fails = results.filter(([, c]) => !c).length;
console.log(`\n== ${results.length - fails}/${results.length} pass ==`);
process.exit(fails ? 1 : 0);
