const { chromium } = await import(
  "file:///C:/devin/kasugai_canvas/tools/hub-test/node_modules/playwright-core/index.mjs");
import { join } from "node:path";
import os from "node:os";
const KASC = "http://127.0.0.1:8521/test-cors.kasc";
const CDN = "https://yamamoto-ryuzo.github.io/kasugai-canvas-web/stable";
const prof = join(os.tmpdir(), "kasc-probe-profile-lizdbg2");
const ctx = await chromium.launchPersistentContext(prof,
  { channel: "chrome", headless: true }).catch(() =>
  chromium.launchPersistentContext(prof, { channel: "msedge", headless: true }));
const page = await ctx.newPage();
const reqs = [];
page.on("request", r => { if (r.url().includes("proxy") || r.url().includes("8521")) reqs.push(["req", r.method(), r.url().slice(0, 130)]); });
page.on("response", r => { if (r.url().includes("proxy") || r.url().includes("8521")) reqs.push(["res" + r.status(), "", r.url().slice(0, 130)]); });
page.on("requestfailed", r => { if (r.url().includes("proxy") || r.url().includes("8521")) reqs.push(["FAILED:" + (r.failure()?.errorText || "?"), "", r.url().slice(0, 130)]); });
page.on("console", m => { const t = m.text(); if (/error|fail|cors|private/i.test(t)) console.log("CONSOLE", t.slice(0, 220)); });
await page.goto(`${CDN}/maplibre/?kasc=${encodeURIComponent(KASC)}`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForTimeout(9000);
console.log("8521 requests:", reqs.length);
for (const [a, b, u] of reqs.slice(0, 10)) console.log(a, b, u);
await ctx.close().catch(() => {});
