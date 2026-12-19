// fgb-sidecar.js — OGR SQL where= から FlatGeobuf 4.8 attribute index sidecar
// (.fgx) の where オブジェクトへ、意味を壊さない条件だけを写像する。
// ここで返す条件は「全一致地物を必ず含む」事前絞り込みであることが前提で、
// 最終的な厳密評価は従来どおり shared/where-eval.js が行う。
import { tokenize, Parser, PSEUDO_FIELDS } from "./where-eval.js";

const TYPE_NAMES = [
  "Byte", "UByte", "Bool", "Short", "UShort", "Int", "UInt", "Long", "ULong",
  "Float", "Double", "String", "Json", "DateTime", "Binary",
];
// Float32 は境界値が query 側で丸められるため range/equality の必要条件化が
// 端数でずれる。Long/ULong も Number 安全域を超える値は対象外にする
const INTEGER_TYPES = new Set(["Byte", "UByte", "Short", "UShort", "Int", "UInt", "Long", "ULong"]);
const RANGE_TYPES = new Set([...INTEGER_TYPES, "Double"]);
const INT_BOUNDS = {
  Byte: [-128, 127], UByte: [0, 255], Short: [-32768, 32767], UShort: [0, 65535],
  Int: [-2147483648, 2147483647], UInt: [0, 4294967295],
  Long: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  ULong: [0, Number.MAX_SAFE_INTEGER],
};

const unwrap = n => n && n.k === "group" ? unwrap(n.a) : n;
const typeName = c => typeof c?.type === "number" ? TYPE_NAMES[c.type] : String(c?.type || "");

function schemaColumns(columns) {
  const out = [];
  for (const c of columns || []) {
    if (!c?.name) continue;
    out.push({ name: c.name, type: typeName(c) });
  }
  return out;
}

function findColumn(columns, name) {
  // where-eval では疑似フィールドが実列より優先されるため、この名前は
  // sidecar 条件へ写像できない
  if (PSEUDO_FIELDS.has(String(name).toUpperCase())) return null;
  const cols = schemaColumns(columns);
  return cols.find(c => c.name === name)
    || cols.find(c => c.name.toLowerCase() === String(name).toLowerCase())
    || null;
}

function literalValue(node) {
  const n = unwrap(node);
  if (!n) return { ok: false };
  if (n.k === "lit") return { ok: true, value: n.v };
  if (n.k === "neg") {
    const inner = literalValue(n.a);
    if (inner.ok && typeof inner.value === "number" && Number.isFinite(inner.value)) {
      return { ok: true, value: -inner.value };
    }
  }
  return { ok: false };
}

function numericLiteral(node, type) {
  const lit = literalValue(node);
  if (!lit.ok) return { ok: false };
  let value = lit.value;
  if (typeof value === "string" && value.trim() !== "") value = Number(value);
  if (typeof value !== "number" || !Number.isFinite(value)) return { ok: false };
  if (INTEGER_TYPES.has(type)) {
    if (!Number.isInteger(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return { ok: false };
    const range = INT_BOUNDS[type];
    if (range && (value < range[0] || value > range[1])) return { ok: false };
  }
  return { ok: true, value };
}

function booleanLiteral(node) {
  const lit = literalValue(node);
  if (!lit.ok) return { ok: false };
  let value = lit.value;
  if (typeof value === "string" && /^(0|1)$/.test(value.trim())) value = Number(value);
  if (value === 0) return { ok: true, value: false };
  if (value === 1) return { ok: true, value: true };
  return { ok: false };
}

// LIKE/ILIKE パターンの固定文字列片を列挙する。%/_ はワイルドカード、
// ESCAPE 直後の文字はリテラル。実際の一致は各固定片を順序付きで含むため、
// 最長片による contains は必要条件として使える
export function likeLiteralSegments(pattern, esc = null) {
  const src = String(pattern ?? "");
  const segments = [];
  let buf = "";
  const flush = () => {
    if (buf) segments.push(buf);
    buf = "";
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (esc && ch === esc && i + 1 < src.length) {
      buf += src[++i];
    } else if (ch === "%" || ch === "_") {
      flush();
    } else {
      buf += ch;
    }
  }
  flush();
  return segments;
}

function collectUsefulConjuncts(node, out = []) {
  const n = unwrap(node);
  if (!n) return out;
  if (n.k === "and") {
    collectUsefulConjuncts(n.a, out);
    collectUsefulConjuncts(n.b, out);
  } else if (n.k !== "or" && n.k !== "not") {
    out.push(n);
  }
  return out;
}

function cmpDirection(node) {
  const n = unwrap(node);
  if (!n || n.k !== "cmp") return null;
  const a = unwrap(n.a), b = unwrap(n.b);
  if (a?.k === "ident") return { column: a.name, op: n.op, valueNode: b };
  if (b?.k === "ident") {
    const flip = { "=": "=", "!=": "!=", "<>": "<>", "<": ">", "<=": ">=", ">": "<", ">=": "<=" };
    return { column: b.name, op: flip[n.op], valueNode: a };
  }
  return null;
}

function addNumeric(out, column, op, value) {
  const cur = out.get(column) || {};
  if (op === "=") {
    // eq は range と併置できない。eq 単独は必ず必要条件なので、他条件を落としても安全
    out.set(column, { eq: value });
    return;
  }
  if (cur.eq !== undefined) return;
  const next = { ...cur };
  if (op === ">" || op === ">=") {
    const inc = op === ">=";
    if (next.lo === undefined || value > next.lo.v || (value === next.lo.v && inc && !next.lo.inc)) {
      next.lo = { v: value, inc };
    }
  } else if (op === "<" || op === "<=") {
    const inc = op === "<=";
    if (next.hi === undefined || value < next.hi.v || (value === next.hi.v && inc && !next.hi.inc)) {
      next.hi = { v: value, inc };
    }
  }
  out.set(column, next);
}

function addContains(out, column, segment, caseSensitive) {
  const cur = out.get(column) || {};
  const len = s => [...String(s)].length;
  if (cur.contains !== undefined && len(cur.contains) >= len(segment)) return;
  const next = { ...cur, contains: segment };
  if (caseSensitive) next.caseSensitive = true;
  else delete next.caseSensitive;
  out.set(column, next);
}

function translateNode(node, columns, out) {
  const n = unwrap(node);
  if (!n) return false;
  if (n.k === "cmp") {
    const cmp = cmpDirection(n);
    if (!cmp || !["=", ">", ">=", "<", "<="].includes(cmp.op)) return false;
    const col = findColumn(columns, cmp.column);
    if (!col) return false;
    if (col.type === "Bool") {
      if (cmp.op !== "=") return false;
      const v = booleanLiteral(cmp.valueNode);
      if (!v.ok) return false;
      out.set(col.name, { eq: v.value });
      return true;
    }
    if (!RANGE_TYPES.has(col.type)) return false;
    const v = numericLiteral(cmp.valueNode, col.type);
    if (!v.ok) return false;
    addNumeric(out, col.name, cmp.op, v.value);
    return true;
  }
  if (n.k === "between") {
    const a = unwrap(n.a);
    if (a?.k !== "ident") return false;
    const col = findColumn(columns, a.name);
    if (!col || !RANGE_TYPES.has(col.type)) return false;
    const lo = numericLiteral(n.lo, col.type);
    const hi = numericLiteral(n.hi, col.type);
    if (!lo.ok || !hi.ok) return false;
    addNumeric(out, col.name, ">=", lo.value);
    addNumeric(out, col.name, "<=", hi.value);
    return true;
  }
  if (n.k === "like") {
    const a = unwrap(n.a);
    if (a?.k !== "ident") return false;
    const col = findColumn(columns, a.name);
    if (!col || col.type !== "String") return false;
    const pat = literalValue(n.pattern);
    if (!pat.ok || typeof pat.value !== "string") return false;
    const segments = likeLiteralSegments(pat.value, n.esc);
    let best = "";
    for (const s of segments) if ([...s].length > [...best].length) best = s;
    // trigram index は3文字未満を引けない。短い片では sidecar 自体が
    // エラーになるため、ここでは条件化しない
    if ([...best].length < 3) return false;
    addContains(out, col.name, best, !n.ci);
    return true;
  }
  return false;
}

function finalizeNumericConstraints(map) {
  const where = {};
  for (const [column, c] of map.entries()) {
    const ops = {};
    if (c.eq !== undefined) ops.eq = c.eq;
    else {
      if (c.lo) ops[c.lo.inc ? "gte" : "gt"] = c.lo.v;
      if (c.hi) ops[c.hi.inc ? "lte" : "lt"] = c.hi.v;
    }
    if (c.contains !== undefined) {
      if (ops.eq !== undefined || Object.keys(ops).some(k => k !== "eq")) continue;
      ops.contains = c.contains;
      if (c.caseSensitive) ops.caseSensitive = true;
    }
    if (Object.keys(ops).length) where[column] = ops;
  }
  return where;
}

// where= テキストと FGB ヘッダ列定義から deserialize(ctx.where) 用の
// 条件を作る。写像できない式だけの場合は null。返却条件は厳密評価の代替ではなく、
// Range 読みを狭める事前条件なので、OR/NOT/未対応関数を含む式でも AND 側の
// 安全な一部だけを使うことがある
export function buildFlatGeobufSidecarWhere(text, columns) {
  const src = String(text || "").trim();
  if (!src) return null;
  let ast;
  try {
    ast = new Parser(tokenize(src)).parse();
  } catch {
    return null;
  }
  const constraints = new Map();
  const used = [];
  for (const node of collectUsefulConjuncts(ast)) {
    const before = new Set(constraints.keys());
    if (translateNode(node, columns, constraints)) {
      for (const key of constraints.keys()) if (!before.has(key)) used.push(key);
    }
  }
  const where = finalizeNumericConstraints(constraints);
  if (!Object.keys(where).length) return null;
  return { where, columns: [...new Set(used)] };
}
