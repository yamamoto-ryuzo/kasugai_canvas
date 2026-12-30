import { createRequire } from "node:module";
const require = createRequire("C:/devin/qgis_live_harness/");
const { chromium } = require("playwright");

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
let fiUrl = null, fiResp = null;
page.on("request", req => {
  let u = req.url(); try { u = decodeURIComponent(u); } catch (_) {}
  if (/GetFeatureInfo/i.test(u)) fiUrl = u;
});
page.on("response", async res => {
  let u = res.url(); try { u = decodeURIComponent(u); } catch (_) {}
  if (/GetFeatureInfo/i.test(u)) { try { fiResp = (await res.text()).slice(0, 300); } catch (_) {} }
});
await page.goto("http://127.0.0.1:8510/gsimaps/?project=_wms_verify", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(12000);
await page.mouse.click(640, 400);
await page.waitForTimeout(6000);
const dump = await page.evaluate(() => ({
  attrHtml: (document.getElementById("attr-content")?.innerHTML || "(no attr-content)").slice(0, 400),
  tabFired: typeof window.switchPanelTab,
  activeTab: document.querySelector(".panel-tab.active, [aria-selected=true]")?.textContent || "?",
}));
console.log("FI URL:", fiUrl ? fiUrl.slice(0, 180) : null);
console.log("FI RESP:", fiResp);
console.log("DUMP:", JSON.stringify(dump, null, 1));
await browser.close();
