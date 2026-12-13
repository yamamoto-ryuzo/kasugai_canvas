#!/usr/bin/env python3
"""PMTiles v3 検証フィクスチャ生成。

gzip/brotli/zstd・MVT/raster PNG の小さな単一タイルアーカイブを作る。
生成物は canvas_data/ に置き、probe-pmtiles-spec.mjs から参照する。
"""
import gzip
import io
import json
import math
import os
import struct
import sys
import urllib.request
import zlib
from pathlib import Path

import brotli
from PIL import Image

# zstandard は開発機依存のため TEMP/pyzstd へ pip install 済みなら使う。
# 無い場合は zstd フィクスチャだけスキップする(probe は存在チェックで分岐)。
sys.path.insert(0, os.path.join(os.environ.get("TEMP", ""), "pyzstd"))
try:
    import zstandard as zstd
except Exception:  # pragma: no cover - 環境依存
    zstd = None

ROOT = Path(__file__).parent
OUT = ROOT / "canvas_data"
OUT.mkdir(parents=True, exist_ok=True)

COMP_NONE = 1
COMP_GZIP = 2
COMP_BROTLI = 3
COMP_ZSTD = 4
TYPE_MVT = 1
TYPE_PNG = 2
TYPE_JPEG = 3
TYPE_WEBP = 4
TYPE_AVIF = 5


def varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def encode_directory(entries):
    """entries: [(tile_id, offset, length, run_length)] を v3 directory へ。"""
    entries = sorted(entries)
    raw = bytearray()
    raw += varint(len(entries))
    last = 0
    for tile_id, _off, _ln, _run in entries:
        raw += varint(tile_id - last)
        last = tile_id
    for _tid, _off, _ln, run in entries:
        raw += varint(run)
    for _tid, _off, ln, _run in entries:
        raw += varint(ln)
    next_byte = 0
    for i, (_tid, off, ln, _run) in enumerate(entries):
        if i > 0 and off == next_byte:
            raw += varint(0)
        else:
            raw += varint(off + 1)
        next_byte = off + ln
    return bytes(raw)


def compress(data: bytes, method: int) -> bytes:
    if method == COMP_NONE:
        return data
    if method == COMP_GZIP:
        return gzip.compress(data)
    if method == COMP_BROTLI:
        return brotli.compress(data)
    if method == COMP_ZSTD:
        if zstd is None:
            raise RuntimeError("zstandard module unavailable")
        return zstd.ZstdCompressor().compress(data)
    raise ValueError(method)


def rotate(n, x, y, rx, ry):
    if ry == 0:
        if rx:
            return n - 1 - y, n - 1 - x
        return y, x
    return x, y


def zxy_to_tile_id(z, x, y):
    if z == 0:
        return 0
    acc = ((1 << z) * (1 << z) - 1) // 3
    a = z - 1
    tx, ty = x, y
    s = 1 << a
    while s:
        rx = tx & s
        ry = ty & s
        acc += ((3 * rx) ^ ry) * (1 << a)
        tx, ty = rotate(s, tx, ty, rx, ry)
        a -= 1
        s >>= 1
    return acc


def tile_bounds(z, x, y):
    n = 2 ** z
    lon1 = x / n * 360.0 - 180.0
    lon2 = (x + 1) / n * 360.0 - 180.0

    def lat_of(ty):
        a = math.pi * (1 - 2 * ty / n)
        return math.degrees(math.atan(math.sinh(a)))

    return lon1, lat_of(y + 1), lon2, lat_of(y)  # west,south,east,north


def write_pmtiles(path: Path, *, tile_bytes: bytes, z: int, x: int, y: int,
                  tile_type: int, internal_compression: int, tile_compression: int,
                  metadata: dict, bounds):
    tile_id = zxy_to_tile_id(z, x, y)
    stored_tile = compress(tile_bytes, tile_compression)
    root_raw = encode_directory([(tile_id, 0, len(stored_tile), 1)])
    root = compress(root_raw, internal_compression)
    meta = compress(json.dumps(metadata, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), internal_compression)

    root_off = 127
    meta_off = root_off + len(root)
    leaf_off = meta_off + len(meta)
    leaf_len = 0
    tile_off = leaf_off
    tile_len = len(stored_tile)

    h = bytearray(127)
    h[0:7] = b"PMTiles"
    h[7] = 3
    for pos, value in [
        (8, root_off), (16, len(root)), (24, meta_off), (32, len(meta)),
        (40, leaf_off), (48, leaf_len), (56, tile_off), (64, tile_len),
        (72, 1), (80, 1), (88, 1),
    ]:
        struct.pack_into("<Q", h, pos, value)
    h[96] = 1  # clustered
    h[97] = internal_compression
    h[98] = tile_compression
    h[99] = tile_type
    h[100] = z
    h[101] = z
    west, south, east, north = bounds

    def put_pos(pos, lon, lat):
        struct.pack_into("<i", h, pos, int(round(lon * 10_000_000)))
        struct.pack_into("<i", h, pos + 4, int(round(lat * 10_000_000)))

    put_pos(102, west, south)
    put_pos(110, east, north)
    h[118] = z
    put_pos(119, (west + east) / 2, (south + north) / 2)
    path.write_bytes(bytes(h) + root + meta + stored_tile)
    return len(bytes(h) + root + meta + stored_tile)


def read_varint(buf, pos):
    shift = 0
    value = 0
    while True:
        b = buf[pos]
        pos += 1
        value |= (b & 0x7F) << shift
        if not (b & 0x80):
            return value, pos
        shift += 7


def skip_field(buf, pos, wire):
    if wire == 0:
        _, pos = read_varint(buf, pos)
        return pos
    if wire == 1:
        return pos + 8
    if wire == 2:
        ln, pos = read_varint(buf, pos)
        return pos + ln
    if wire == 5:
        return pos + 4
    raise ValueError(f"unsupported protobuf wire type {wire}")


def mvt_layer_names(data: bytes):
    names = []
    pos = 0
    while pos < len(data):
        key, pos = read_varint(data, pos)
        field, wire = key >> 3, key & 7
        if field == 3 and wire == 2:
            ln, pos = read_varint(data, pos)
            end = pos + ln
            layer = data[pos:end]
            lp = 0
            name = None
            while lp < len(layer):
                lkey, lp = read_varint(layer, lp)
                lf, lw = lkey >> 3, lkey & 7
                if lf == 1 and lw == 2:
                    slen, lp = read_varint(layer, lp)
                    name = layer[lp:lp + slen].decode("utf-8", "replace")
                    break
                lp = skip_field(layer, lp, lw)
            if name:
                names.append(name)
            pos = end
        else:
            pos = skip_field(data, pos, wire)
    return names


def png_rgb(width=256, height=256):
    rows = []
    for yy in range(height):
        row = bytearray([0])
        for xx in range(width):
            # 右上=赤 / 左下=青 / 中央線=白の分かりやすいテストパターン
            r = int(255 * xx / (width - 1))
            b = int(255 * yy / (height - 1))
            g = 48 if (xx + yy) % 32 < 3 else 180
            row += bytes((r, g, b))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, payload):
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" +
            chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(raw, 9)) +
            chunk(b"IEND", b""))


def main():
    # GSI 最適化ベクトルタイルの実 MVT ペイロードを再利用する(単一 z14 タイル)。
    z, x, y = 14, 14545, 6455
    vt_url = f"https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/{z}/{x}/{y}.pbf"
    mvt = urllib.request.urlopen(vt_url, timeout=30).read()
    if mvt[:2] == b"\x1f\x8b":
        mvt = gzip.decompress(mvt)
    names = mvt_layer_names(mvt)
    print("MVT layers:", names[:12], "count", len(names))
    vb = tile_bounds(z, x, y)
    vector_meta = {
        "vector_layers": [{"id": n, "fields": {}} for n in names],
        "attribution": "PMTiles fixture / 地理院タイル",
        "name": "pmtiles vector gzip fixture",
        "type": "overlay",
        "version": "1.0.0",
    }
    print("vector-gzip", write_pmtiles(
        OUT / "vector-gzip.pmtiles", tile_bytes=mvt, z=z, x=x, y=y,
        tile_type=TYPE_MVT, internal_compression=COMP_GZIP, tile_compression=COMP_GZIP,
        metadata=vector_meta, bounds=vb,
    ))

    png = png_rgb()
    raster_meta = {
        "attribution": "PMTiles raster fixture",
        "name": "pmtiles raster fixture",
        "type": "overlay",
        "version": "1.0.0",
    }
    for label, comp in [("none", COMP_NONE), ("brotli", COMP_BROTLI), ("zstd", COMP_ZSTD)]:
        if comp == COMP_ZSTD and zstd is None:
            print("zstd fixture skipped: zstandard not installed")
            continue
        print(f"raster-{label}", write_pmtiles(
            OUT / f"raster-{label}.pmtiles", tile_bytes=png, z=z, x=x, y=y,
            tile_type=TYPE_PNG, internal_compression=comp, tile_compression=comp,
            metadata=raster_meta, bounds=vb,
        ))

    # raster tileType 網羅(PNG 以外): JPEG/WebP/AVIF もブラウザ画像デコードへ渡す。
    # 圧縮方式は既存 PNG アーカイブで網羅済みだが、ここでも gzip/brotli/zstd を交差させる。
    im = Image.open(io.BytesIO(png)).convert("RGB")
    for label, typ, fmt, comp in [
        ("jpeg", TYPE_JPEG, "JPEG", COMP_GZIP),
        ("webp", TYPE_WEBP, "WEBP", COMP_BROTLI),
        ("avif", TYPE_AVIF, "AVIF", COMP_ZSTD),
    ]:
        if comp == COMP_ZSTD and zstd is None:
            print(f"{label} fixture skipped: zstandard not installed")
            continue
        bio = io.BytesIO()
        try:
            im.save(bio, format=fmt, quality=88)
        except Exception as e:
            print(f"{label} fixture skipped: {e}")
            continue
        print(f"raster-{label}", write_pmtiles(
            OUT / f"raster-{label}.pmtiles", tile_bytes=bio.getvalue(), z=z, x=x, y=y,
            tile_type=typ, internal_compression=comp, tile_compression=comp,
            metadata=raster_meta, bounds=vb,
        ))


if __name__ == "__main__":
    main()
