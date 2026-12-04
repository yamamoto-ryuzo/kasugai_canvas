// QGIS 4.4 QML 新要素の回帰検証。
// usage: node verify.mjs  (CANVAS_BASE=http://127.0.0.1:8520 が既定)
// 検査: compile 結果 / qml-2d 生成地物展開 / Cesium 実描画 entity / 2D engine 起動
import { chromium } from "file:///C:/devin/kasugai_canvas/.testtmp/node_modules/playwright/index.mjs";

const BASE = process.env.CANVAS_BASE || "http://127.0.0.1:8520";
const FIX = "/verify/qml-44";
const browser = await chromium.launch({ channel: "chrome", headless: true }).catch(() => chromium.launch({ headless: true }));
let pass = 0, fail = 0;
const report = (name, cond, info = "") => {
  console.log(cond ? "PASS" : "FAIL", name, info);
  cond ? pass++ : fail++;
};
const near = (a, b, eps = 1e-5) => Math.abs(a - b) <= eps;

// --- compile + shared 2D expansion ---
{
  const pg = await browser.newPage();
  await pg.goto(`${BASE}/cesium/`, { waitUntil: "domcontentloaded", timeout: 45000 });
  const r = await pg.evaluate(async (FIX) => {
    const qs = await import("/shared/qml-style.js");
    const q2 = await import("/shared/qml-2d.js");
    const load = async n => ({
      xml: await (await fetch(`${FIX}/canvas_data/${n}.qml`)).text(),
      gj: await (await fetch(`${FIX}/canvas_data/${n}.geojson`)).json(),
    });
    const out = {};
    for (const n of ["marker_extra", "hash_extra", "static_dd", "cat_multi"]) {
      const { xml, gj } = await load(n);
      const compiled = qs.compileQmlStyle(xml, `${FIX}/canvas_data/`, new Map(), "maplibre");
      const specs = gj.features.map(f => compiled.evaluate(f.properties || {}));
      out[n] = { compiled, specs, gj };
    }
    const expand = n => {
      const gj = JSON.parse(JSON.stringify(out[n].gj));
      q2.qmlExpandGeneratedFeatures(gj, out[n].compiled, {
        centroid: false, embedProps: false,
        decor: { markerline: true, hashline: true, arrow: true, extraItems: true },
      });
      return gj.features.filter(f => f.properties?.__kasc_ggen || f.__qmlSpec);
    };
    const midpoint = c => [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2];
    const ser = spec => spec && JSON.parse(JSON.stringify(spec, (k, v) => typeof v === "function" ? undefined : v));
    return {
      marker: {
        decor: ser(out.marker_extra.specs[0]?.lines?.find(l => l?.decor)?.decor || out.marker_extra.specs[0]?.line?.decor),
        gen: expand("marker_extra").map(f => ({ type: f.geometry.type, c: f.geometry.coordinates })),
      },
      hash: {
        decor: ser(out.hash_extra.specs[0]?.lines?.find(l => l?.decor)?.decor || out.hash_extra.specs[0]?.line?.decor),
        gen: expand("hash_extra").map(f => ({ type: f.geometry.type, c: f.geometry.coordinates, mid: f.geometry.type === "LineString" ? midpoint(f.geometry.coordinates) : null })),
      },
      staticDD: { widthPx: out.static_dd.specs[0]?.line?.widthPx ?? out.static_dd.specs[0]?.outline?.widthPx },
      cat: out.cat_multi.specs.map(s => ({ color: s?.line?.color || s?.outline?.color || null, widthPx: s?.line?.widthPx ?? s?.outline?.widthPx })),
    };
  }, FIX);

  const md = r.marker.decor || {};
  report("compile marker trim Percentage", md.trimStartNum === 20 && md.trimEndNum === 20 && md.trimStartUnit === "Percentage" && md.trimEndUnit === "Percentage", JSON.stringify({ t: [md.trimStartNum, md.trimStartUnit, md.trimEndNum, md.trimEndUnit] }));
  report("compile marker extraItems", Array.isArray(md.extraItems) && md.extraItems.length === 3 && near(md.extraItems[1].x, 139.65) && near(md.extraItems[1].angle, 45), JSON.stringify(md.extraItems));
  const hd = r.hash.decor || {};
  report("compile hash trim+extraItems", hd.trimStartUnit === "Percentage" && hd.trimEndUnit === "Percentage" && hd.extraItems?.length === 3, JSON.stringify({ trim: [hd.trimStartNum, hd.trimEndNum], extra: hd.extraItems?.length }));
  report("compile static DD(type=1 val)", near(r.staticDD.widthPx || 0, Math.ceil(3 * 96 / 25.4), 0.05), `widthPx=${r.staticDD.widthPx}`);
  const catCols = r.cat.map(x => JSON.stringify(x.color));
  report("compile categorized multi-val", catCols[0] === catCols[1] && catCols[0] !== catCols[2], JSON.stringify(r.cat));

  const mPts = r.marker.gen.filter(g => g.type === "Point").map(g => g.c);
  const mExtra = mPts.filter(c => near(c[1], 35.606, 1e-6));
  const mRegular = mPts.filter(c => near(c[1], 35.6, 2e-3));
  report("2d marker extraItems expanded", mExtra.length === 3 && [139.615, 139.65, 139.685].every((x, i) => mExtra.some(c => near(c[0], x, 1e-6))), JSON.stringify(mExtra));
  report("2d marker trim applied", mRegular.length > 5 && Math.min(...mRegular.map(c => c[0])) >= 139.619 && Math.max(...mRegular.map(c => c[0])) <= 139.681, `n=${mRegular.length} x=${Math.min(...mRegular.map(c => c[0]))}..${Math.max(...mRegular.map(c => c[0]))}`);

  const hSegs = r.hash.gen.filter(g => g.type === "LineString");
  const hExtra = hSegs.filter(g => g.mid && near(g.mid[1], 35.62, 1e-5));
  const hRegular = hSegs.filter(g => g.mid && near(g.mid[1], 35.614, 2e-3));
  report("2d hash extraItems expanded", hExtra.length === 3 && [139.615, 139.65, 139.685].every(x => hExtra.some(g => near(g.mid[0], x, 1e-5))), JSON.stringify(hExtra.map(g => g.mid)));
  report("2d hash trim applied", hRegular.length > 5 && Math.min(...hRegular.map(g => g.mid[0])) >= 139.619 && Math.max(...hRegular.map(g => g.mid[0])) <= 139.681, `n=${hRegular.length} x=${Math.min(...hRegular.map(g => g.mid[0]))}..${Math.max(...hRegular.map(g => g.mid[0]))}`);
  await pg.close();
}

// --- Cesium 実描画 entity ---
{
  const pg = await browser.newPage();
  await pg.goto(`${BASE}/cesium/?kasc=${encodeURIComponent(`${FIX}/qml-44.kasc`)}`, { waitUntil: "domcontentloaded", timeout: 45000 });
  await pg.waitForFunction(() => window.kasugaiApi?.isReady === true, null, { timeout: 90000 });
  await pg.waitForTimeout(4000);
  const c = await pg.evaluate(() => {
    const pts = [], segs = [];
    const deg = c => [c.longitude * 180 / Math.PI, c.latitude * 180 / Math.PI];
    for (let i = 0; i < window._viewer.dataSources.length; i++) {
      for (const e of window._viewer.dataSources.get(i).entities.values) {
        if (e.billboard && e.position) {
          const cg = Cesium.Cartographic.fromCartesian(e.position.getValue());
          pts.push({ p: deg(cg), rot: e.billboard.rotation?.getValue?.() ?? 0 });
        } else if (e.polyline?.positions) {
          const pp = e.polyline.positions.getValue();
          if (pp?.length === 2) {
            const a = deg(Cesium.Cartographic.fromCartesian(pp[0]));
            const b = deg(Cesium.Cartographic.fromCartesian(pp[1]));
            const len = Math.hypot((b[0] - a[0]) * 91158, (b[1] - a[1]) * 110540);
            segs.push({ mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], a, b, len });
          }
        }
      }
    }
    const scene = window._viewer.scene;
    const center = Cesium.Cartesian3.fromDegrees(139.65, 35.62, 0);
    const d = Math.max(Cesium.Cartesian3.distance(scene.camera.positionWC || scene.camera.position, center), 1);
    const mpp = 2 * d * Math.tan(scene.camera.frustum.fovy / 2) / (scene.canvas.clientHeight || scene.canvas.height || 1);
    return { pts, segs, mpp };
  });
  const ex = c.pts.filter(q => near(q.p[1], 35.606, 1e-5));
  report("cesium marker extraItems rendered", ex.length === 3 && [139.615, 139.65, 139.685].every(x => ex.some(q => near(q.p[0], x, 1e-5))), JSON.stringify(ex));
  report("cesium marker extra rotations", [0, -Math.PI / 4, -Math.PI / 2].every((rot, i) => ex.some(q => near(q.rot, rot, 1e-5))), JSON.stringify(ex.map(q => q.rot)));
  const reg = c.pts.filter(q => near(q.p[1], 35.6, 2e-3));
  report("cesium marker trim rendered", reg.length > 5 && Math.min(...reg.map(q => q.p[0])) >= 139.619 && Math.max(...reg.map(q => q.p[0])) <= 139.681, `n=${reg.length} x=${Math.min(...reg.map(q => q.p[0]))}..${Math.max(...reg.map(q => q.p[0]))}`);
  const hx = c.segs.filter(s => near(s.mid[1], 35.62, 1e-5));
  report("cesium hash extraItems rendered", hx.length === 3 && [139.615, 139.65, 139.685].every(x => hx.some(s => near(s.mid[0], x, 1e-5))), JSON.stringify(hx.map(s => s.mid)));
  const tickPx = 4 * 96 / 25.4;
  const expectedTick = tickPx * c.mpp;
  report("cesium hash tick length follows screen px", hx.length === 3 && hx.every(s => Math.abs(s.len / expectedTick - 1) < 0.2), `len=${JSON.stringify(hx.map(s => Math.round(s.len * 10) / 10))} expected=${Math.round(expectedTick * 10) / 10} mpp=${Math.round(c.mpp * 100) / 100}`);
  const hr = c.segs.filter(s => near(s.mid[1], 35.614, 2e-3));
  report("cesium hash trim rendered", hr.length > 5 && Math.min(...hr.map(s => s.mid[0])) >= 139.619 && Math.max(...hr.map(s => s.mid[0])) <= 139.681, `n=${hr.length} x=${Math.min(...hr.map(s => s.mid[0]))}..${Math.max(...hr.map(s => s.mid[0]))}`);
  await pg.close();
}

// --- 2D engine 起動/レイヤ登録 smoke ---
for (const engine of ["maplibre", "openlayers", "leaflet"]) {
  const pg = await browser.newPage();
  const errors = [];
  pg.on("pageerror", e => errors.push(String(e)));
  await pg.goto(`${BASE}/${engine}/?kasc=${encodeURIComponent(`${FIX}/qml-44.kasc`)}`, { waitUntil: "domcontentloaded", timeout: 45000 });
  const ok = await pg.waitForFunction(() => window.kasugaiApi?.isReady === true, null, { timeout: 70000 }).then(() => true).catch(() => false);
  await pg.waitForTimeout(2500);
  const layers = ok ? await pg.evaluate(() => window.kasugaiApi.listLayers().map(l => l.title || l.id)).catch(() => []) : [];
  report(`${engine} smoke`, ok && layers.length >= 4 && !errors.length, `ready=${ok} layers=${layers.length} errors=${errors.slice(0, 1).join(";")}`);
  await pg.close();
}

console.log(`==== ${pass}/${pass + fail} PASS ====`);
await browser.close();
process.exit(fail ? 1 : 0);
