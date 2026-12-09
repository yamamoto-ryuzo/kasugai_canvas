// 課題12: ren_embedded / ren_merged が非描画になることの確認プローブ
// A) compileQmlStyle の evaluate が全地物で null(エンジン共通・QGIS と同じ無描画)
// B) 各エンジンで _ren_verify を開き、対象2層のみ表示+ベースマップ none で
//    map 領域の飽和ピクセルが ~0 か(内部 evaluate→null も確認)
import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";
const BASE = process.env.KASC_BASE || "http://localhost:8520";
const BBOX = [139.70, 35.68, 139.99, 35.73];
const TARGETS = ["ren_embedded", "ren_merged"];
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name} ${extra}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};

const browser = await chromium.launch({ headless: true });

// ---- A) compile レベル ----
{
  const page = await browser.newPage();
  await page.goto(`${BASE}/cesium/`, { waitUntil: "domcontentloaded" });
  for (const qml of ["qmltest_ren_embedded.qml", "qmltest_ren_merged.qml"]) {
    const r = await page.evaluate(async (qml) => {
      const xml = await (await fetch(`../projects/_ren_verify/canvas_data/${qml}`)).text();
      const geo = await (await fetch(`../projects/_ren_verify/canvas_data/${qml.replace(".qml", ".geojson")}`)).json();
      const { compileQmlStyle } = await import("../shared/qml-style.js");
      const c = compileQmlStyle(xml, "../projects/_ren_verify/canvas_data/");
      return {
        evals: geo.features.map(f => c.evaluate(f.properties || {})),
        names: geo.features.map(f => c.namesFor?.(f.properties || {})),
      };
    }, qml);
    check(`compile ${qml}`, r.evals.every(e => e === null) && r.names.every(n => !n?.length));
  }
  await page.close();
}

async function countPixels(page, clip) {
  const buf = await page.screenshot({ clip });
  const b64 = buf.toString("base64");
  return page.evaluate(async (b64) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = "data:image/png;base64," + b64; });
    const cv = document.createElement("canvas");
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const ctx = cv.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let nonWhite = 0, saturated = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx < 245) nonWhite++;
      if (mx - mn > 40 && mx < 250) saturated++;
    }
    return { w: cv.width, h: cv.height, nonWhite, saturated };
  }, b64);
}

const MAPSEL = { cesium: "#cesium-container", maplibre: "#map", openlayers: "#map", leaflet: "#map", gsimaps: "#map", navara: "#map" };
for (const engine of ["cesium", "maplibre", "openlayers", "leaflet", "gsimaps", "navara"]) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  try {
    await page.goto(`${BASE}/${engine}/?project=_ren_verify`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => window.kasugaiApi?.listLayers?.().length > 0, null, { timeout: 120000 });
    await page.waitForFunction(() => window.kasugaiApi.isReady === true, null, { timeout: 30000, polling: 500 }).catch(() => {});
    await page.waitForTimeout(6000);

    // solo: 位置インデックスで @i 参照(全エンジン共通)。対象以外を非表示。
    const soloInfo = await page.evaluate(async ({ targets }) => {
      const items = window.kasugaiApi.listLayers();
      const toggled = [];
      for (let i = 0; i < items.length; i++) {
        const title = String(items[i].title || items[i].id || "");
        const want = targets.includes(title);
        const r = await Promise.race([
          Promise.resolve(window.kasugaiApi.setLayerVisible?.(`@${i}`, want)),
          new Promise(res => setTimeout(() => res("TIMEOUT"), 8000)),
        ]);
        toggled.push([title, want, r]);
      }
      try { window.kasugaiApi.setBasemap?.("none"); } catch (_) {}
      try { const cb = document.querySelector("#drape-tiles3d-basemap"); if (cb?.checked) cb.click(); } catch (_) {}
      try {
        const d = document.querySelector("iframe")?.contentDocument;
        if (d && window.kasugaiApi.engine === "gsimaps") {
          const st = d.createElement("style");
          st.textContent = ".leaflet-tile-pane,.leaflet-control-minimap{display:none!important}.leaflet-container{background:#fff!important}";
          d.head.appendChild(st);
        }
      } catch (_) {}
      const st = document.createElement("style");
      st.textContent = "#panel,.control-panel,.deck-panel,#legends,#minimap,#map-coords,.leaflet-control-container,.leaflet-top,.leaflet-bottom,#tabs,#info-link,#unsupported,#engines,#basemap-ctl,.panel-tabs,.plugin-panel,header,nav{display:none!important}";
      document.head.appendChild(st);
      return toggled;
    }, { targets: TARGETS });
    const notToggled = soloInfo.filter(([t, w, r]) => w && r !== true);
    if (notToggled.length) console.log(`  [${engine} solo warn]`, JSON.stringify(notToggled));

    // 内部評価チェック(エンジン別の内部オブジェクト経路)
    const res = await page.evaluate((targets) => {
      const out = {};
      const entries = window.kascLayerEntries || window._gsimapsDbg?.layerEntries || null;
      if (entries) {
        for (const e of entries) {
          const it = e.item || e;
          const title = String(it.title || "");
          if (!targets.includes(title)) continue;
          const feats = it._geojson?.features || [];
          out[title] = {
            qml: !!it._qml, nFeat: feats.length,
            nonNull: feats.filter(f => { try { return it._qml?.evaluate?.(f.properties || {}) != null; } catch (_) { return true; } }).length,
          };
        }
      }
      return out;
    }, TARGETS);
    for (const t of TARGETS) {
      const r = res[t];
      if (r) check(`${engine} ${t} _qml evaluate→null`, !!r.qml && r.nonNull === 0, JSON.stringify(r));
    }

    // cesium: ds 単位で対象層の可視 entity を数える
    if (engine === "cesium") {
      const cent = await page.evaluate((targets) => {
        const items = window.kasugaiApi.listLayers();
        const ids = new Map(items.filter(l => targets.includes(String(l.title))).map(l => [l.id, l.title]));
        const out = {};
        for (const [id, t] of ids) {
          let n = 0;
          for (let i = 0; i < window._viewer.dataSources.length; i++) {
            const ds = window._viewer.dataSources.get(i);
            if (ds._kasugaiLayerId !== id || ds.show === false) continue;
            for (const e of ds.entities?.values || []) {
              if (e.show === false) continue;
              if (e.polygon || e.polyline || e.billboard || e.point || e.rectangle) n++;
            }
          }
          out[t] = n;
        }
        return out;
      }, TARGETS);
      for (const t of TARGETS) check(`cesium ${t} entities=0`, cent[t] === 0, `n=${cent[t]}`);
    }

    await page.evaluate((bbox) => {
      try { window.kasugaiApi.fitBounds?.(bbox); } catch (_) {}
      if (window.kasugaiApi.engine === "navara") {
        try { window.kascView?.setCamera?.({ lng: (bbox[0]+bbox[2])/2, lat: (bbox[1]+bbox[3])/2, height: 35000, pitch: -90 }); } catch (_) {}
      }
    }, BBOX);
    await page.waitForTimeout(4500);

    const sel = MAPSEL[engine];
    const box = await page.locator(sel).boundingBox().catch(() => null);
    const clip = box
      ? { x: Math.max(box.x, 0), y: Math.max(box.y, 0), width: Math.min(box.width, 1090) * 0.9, height: Math.min(box.height, 790) }
      : { x: 0, y: 0, width: 990, height: 800 };
    const px = await countPixels(page, clip);
    const ratio = px.saturated / (px.w * px.h);
    check(`${engine} 描画ピクセル`, ratio < 0.002,
      `sat=${px.saturated}/${px.w * px.h} (${(ratio * 100).toFixed(3)}%) nonWhite=${px.nonWhite}`);
    await page.screenshot({ path: `C:/devin/kasugai_canvas/web/verify/tmp/probe-ren-${engine}.png` });
  } catch (e) {
    fail++;
    console.log(`  FAIL ${engine}: ${String(e).slice(0, 200)}`);
  }
  if (errors.length) console.log(`  [${engine} pageerror]`, errors[0].slice(0, 140));
  await page.close();
}
await browser.close();
console.log(`\n== ${pass} PASS / ${fail} FAIL ==`);
process.exit(fail ? 1 : 0);
