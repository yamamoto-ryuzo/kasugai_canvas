// proxy=off / CDN(プロキシ不在) direct fallback の回帰確認。
// 1) ローカルアプリ上で proxy=off 行が direct のままであること
// 2) 静的配信+ローカルアプリ到達不可を偽装した環境で proxy=on 行が direct fallback すること
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire("C:/devin/qgis_live_harness/");
const { chromium } = require("playwright");
const TARGET_HOST = "demo.lizmap.com";
const OUT = process.env.LIZMAP_FALLBACK_OUT || path.join(os.tmpdir(), "kasugai_lizmap_proxy_verify");
fs.mkdirSync(OUT, { recursive: true });

function decodeDeep(value) {
  let out = String(value || "");
  for (let i = 0; i < 4; i++) {
    try {
      const next = decodeURIComponent(out);
      if (next === out) break;
      out = next;
    } catch (_) { break; }
  }
  return out;
}
function classify(url) {
  const decoded = decodeDeep(url);
  if (!decoded.includes(TARGET_HOST)) return null;
  let kind = "other";
  if (/REQUEST=GetMap/i.test(decoded)) kind = "GetMap";
  else if (/REQUEST=GetTile/i.test(decoded)) kind = "GetTile";
  else if (/REQUEST=GetFeatureInfo/i.test(decoded)) kind = "GetFeatureInfo";
  else if (/REQUEST=GetLegendGraphic/i.test(decoded)) kind = "GetLegendGraphic";
  const proxied = /^https?:\/\/127\.0\.0\.1:\d+\/api\/fetch\?url=/i.test(decoded)
    || /^https?:\/\/127\.0\.0\.1:\d+\/api\/fetch\?url=/i.test(String(url));
  return { kind, proxied, decoded };
}
async function waitFor(page, pred, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (pred()) return true;
    await page.waitForTimeout(400);
  }
  return false;
}
async function probe(page, url) {
  const r = {
    directGetMap: 0, directGetTile: 0, proxyGetMap: 0, proxyGetTile: 0,
    targetApiFetch: 0, corsErrors: 0, pageErrors: [], samples: [],
  };
  page.on("console", msg => {
    if (msg.type() === "error" && /cors|access-control|cross-origin/i.test(msg.text())) r.corsErrors++;
  });
  page.on("pageerror", e => r.pageErrors.push(String(e).slice(0, 300)));
  page.on("request", req => {
    const c = classify(req.url());
    if (!c) return;
    if (c.proxied) {
      if (c.kind === "GetMap") r.proxyGetMap++;
      if (c.kind === "GetTile") r.proxyGetTile++;
      r.targetApiFetch++;
    } else {
      if (c.kind === "GetMap") r.directGetMap++;
      if (c.kind === "GetTile") r.directGetTile++;
    }
    if (r.samples.length < 5) r.samples.push(`${c.proxied ? "proxy" : "direct"}:${c.kind}:${c.decoded.slice(0, 220)}`);
  });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await waitFor(page, () => (r.directGetMap + r.directGetTile + r.proxyGetMap + r.proxyGetTile) > 0, 15000);
  await page.waitForTimeout(3500);
  return r;
}

const result = {};
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  // proxy=off はローカルアプリが使える状態でも direct を維持する
  {
    const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
    result.proxyOffLocal = await probe(page, "http://127.0.0.1:8510/maplibre/?project=_lizmap_proxy_off_verify");
    await page.close();
  }

  // プロキシ不在の静的配信相当: 127.0.0.1:8510 への backend probe を遮断し、
  // python 静的サーバーのみで proxy=on プロジェクトを開く
  const staticPort = 18765;
  const py = spawn("python", ["-m", "http.server", String(staticPort), "--bind", "127.0.0.1", "--directory", "web"], { stdio: "ignore" });
  try {
    await new Promise(resolve => setTimeout(resolve, 1200));
    const context = await browser.newContext({ viewport: { width: 1100, height: 720 } });
    await context.route(/127\.0\.0\.1:8510/, route => route.abort());
    const page = await context.newPage();
    result.staticProxyOnFallback = await probe(page, `http://127.0.0.1:${staticPort}/maplibre/?project=_lizmap_proxy_verify`);
    await context.close();
  } finally {
    py.kill();
  }
} finally {
  await browser.close();
}

for (const [name, r] of Object.entries(result)) {
  r.pass = r.directGetMap > 0 && r.directGetTile > 0 && r.proxyGetMap === 0 && r.proxyGetTile === 0 && r.targetApiFetch === 0;
}
const outJson = path.join(OUT, "lizmap_proxy_fallback_probe.json");
fs.writeFileSync(outJson, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
console.log("written", outJson);
if (Object.values(result).some(r => !r.pass)) {
  console.error("FAIL fallback probe");
  process.exitCode = 1;
} else {
  console.log("PASS fallback probe");
}
