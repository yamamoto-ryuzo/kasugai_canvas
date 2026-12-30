import { createRequire } from "node:module";
const require = createRequire("C:/devin/qgis_live_harness/");
const { chromium } = require("playwright");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", e => console.log("pageerror:", String(e).slice(0, 150)));
await page.goto("http://127.0.0.1:8510/navara/?project=_wms_verify", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(12000);
await page.mouse.click(640, 400);
await page.waitForTimeout(9000);
const dump = await page.evaluate(() => ({
  attr: (document.querySelector("#attr-content")?.innerText || "").slice(0, 200),
  hasWms: document.body.innerText.includes("(WMS)"),
}));
console.log(JSON.stringify(dump, null, 1));
await page.screenshot({ path: "out/nav_probe.png" });
await browser.close();
