// WMTS 仕様検証用モックサーバー(127.0.0.1:8519)。
// - KVP /wmts: TILEMATRIX が matrixprefix 付き("mock:<z>")で来るか・
//   dim_time= → TIME パラメータが来るかを検証し、タイル PNG(CORS *)を返す
// - REST /rest/<matrix>/<row>/<col>.png: matrix が "mock:<z>" か検証
// - 全リクエストをメモリに記録し /__log で JSON 返却
// 使い方: node tools/verify/wmts_mock.mjs
import http from "node:http";
import zlib from "node:zlib";

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of buf) c = (c >>> 8) ^ table[(c ^ b) & 0xff];
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
// 256x256 単色 PNG(色は z に応じて変える)
function makeTile(r, g, b) {
  const size = 256;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const TILE = makeTile(40, 160, 90);

const log = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const entry = { path: u.pathname, query: Object.fromEntries(u.searchParams), t: Date.now() };
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (u.pathname === "/__log") {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(log));
    return;
  }
  if (u.pathname === "/__reset") {
    log.length = 0;
    res.end("ok");
    return;
  }
  let ok = false;
  let note = "";
  if (u.pathname === "/wmts") {
    const q = u.searchParams;
    const matrix = q.get("TILEMATRIX") || "";
    entry.kind = "kvp";
    entry.matrix = matrix;
    entry.time = q.get("TIME") || null;
    entry.prefixOk = matrix.startsWith("mock:");
    entry.dimOk = q.get("TIME") === "2024-01-01";
    ok = entry.prefixOk;
    note = `kvp matrix=${matrix} TIME=${entry.time}`;
  } else if (u.pathname.startsWith("/rest/")) {
    const m = /^\/rest\/([^/]+)\/(\d+)\/(\d+)\.png$/.exec(decodeURIComponent(u.pathname));
    entry.kind = "rest";
    entry.matrix = m ? m[1] : null;
    entry.prefixOk = !!m && m[1].startsWith("mock:");
    ok = entry.prefixOk;
    note = `rest matrix=${entry.matrix}`;
  }
  entry.ok = ok;
  entry.note = note;
  log.push(entry);
  if (!ok) {
    res.statusCode = 400;
    res.end("bad tile request: " + note);
    return;
  }
  res.setHeader("content-type", "image/png");
  res.end(TILE);
});
server.listen(8519, "127.0.0.1", () => console.log("wmts mock on 8519"));
