// .kasc 行パーサー + プロジェクトローダー（エンジン非依存コア）
// 行形式: 種類:タイトル|URL|出典|オプション名=値|on/off   （docs/use/6-2-インスペクター.html 参照）
// 対象: /projects/<id>/ の標準プロジェクト（外部登録プロジェクトの @parent 解決は未対応）
import { backendBaseUrl, detectBackend, fetchProxyGetUrl, localFileApiUrl, markBackendUnreachable } from "./backend.js";
import { fetchRemoteAuth, extractUrlCredentials, registerRemoteAuth } from "./remote-auth.js";

const BOOL_RE = /^(on|off|true|false)$/i;
const KV_RE = /^([A-Za-z_][\w-]*)\s*=\s*(.*)$/;

// parts 配列を出典/オプション/表示フラグに分類する。
// kv で始まるトークンは opts へ、on/off/true/false は visible へ、
// それ以外の最初のトークンは出典(attr)として扱う
function classifyParts(parts, item) {
  item.opts = {};
  item.attr = "";
  item.visible = true;
  for (const part of parts) {
    if (!part) continue;
    if (BOOL_RE.test(part)) {
      item.visible = !/^(off|false)$/i.test(part);
      continue;
    }
    const kv = part.match(KV_RE);
    if (kv) {
      item.opts[kv[1].toLowerCase()] = kv[2];
      continue;
    }
    if (!item.attr) item.attr = part;
    else item.opts.extra = item.opts.extra ? item.opts.extra + " | " + part : part;
  }
  return item;
}

function parseCamLine(parts) {
  // cam:名|緯度|経度|h=高さ|p=ピッチ|d=方位
  const cam = { name: parts[0] || "", latitude: Number(parts[1]), longitude: Number(parts[2]) };
  for (const part of parts.slice(3)) {
    const kv = part.match(KV_RE);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const value = Number(kv[2]);
    if (key === "h") cam.height = value;
    else if (key === "p") cam.pitch = value;
    else if (key === "d") cam.heading = value;
  }
  return cam;
}

// .kasc 行の残りを `|` で分割する。`where=` は行の最終オプションという
// 規約で、先頭が `where=` のフィールド以降は行末まで値として1フィールド
// に結合する(式中に `|` を自由に含められる)。`view:` の `;where=` には
// 適用されない(フィールド先頭が where= の場合のみ)
export function splitKascTail(tail) {
  const raw = String(tail ?? "").split("|");
  for (let i = 0; i < raw.length; i++) {
    if (/^\s*where\s*=/i.test(raw[i])) {
      const fields = raw.slice(0, i).map(part => part.trim());
      fields.push(raw.slice(i).join("|").trim());
      return fields;
    }
  }
  return raw.map(part => part.trim());
}

// ---- role= によるロール別表示制御(#129) ----
// 認証プラグイン(window.kasugaiAuth)の getRoles() が返すロール一覧と行の
// `| role=ロール[,…]` 指定を照合する。これはUI制御であり、データ自体の
// 秘匿が必要なレイヤは配信側で保護すること。
// 戻り値: null=無制限(getRoles 未実装/認証なし)、配列=ユーザーのロール
// (実装済みで [](空)ならロール無しユーザー=role= 行を全て隠す)
export function kascUserRoles() {
  try {
    const auth = typeof window !== "undefined" ? window.kasugaiAuth : null;
    if (!auth || typeof auth.getRoles !== "function") return null;
    const roles = auth.getRoles();
    if (!Array.isArray(roles)) return null;
    return roles.map(r => String(r).trim()).filter(Boolean);
  } catch {
    return null;
  }
}

// required=null/[] → 誰でも可。userRoles=null → 無制限。配列同士は交差判定
export function kascRoleAllowed(required, userRoles) {
  if (!required || !required.length) return true;
  if (userRoles == null) return true;
  return required.some(r => userRoles.includes(r));
}

// .kasc テキストを構造化する。lines は生の解釈結果、rest は型別の便利マップ
export function parseKasc(text) {
  const doc = { layers: [], bases: [], cams: [], bookmarks: [], unsupported: [], background: null, info: null, legends: [], themes: [], groups: [], terrain: null, scene3d: null, lights: [], title: null, live: null, views: [], htmlSections: [], links: [], portal: null, dash: [], forms: [], projects: [], news: [], searches: [], projectVariables: {}, defaultStyles: { point: null, line: null, polygon: null } };
  let order = 0;
  const userRoles = kascUserRoles();
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    const sep = line.indexOf(":");
    if (sep < 0) continue;
    const rawType = line.slice(0, sep).trim().toLowerCase();
    // encodedpolyline: は polyline: の明示別名として受理し、内部型は正規形へ揃える
    const type = rawType === "encodedpolyline" ? "polyline" : rawType;
    // sql:/ogrsql: はクエリ全体が行末までの値なので where= マージを適用しない
    // (クエリ内の `| where=` は式ではなくクエリ本文の一部として残す)
    const parts = (type === "sql" || type === "ogrsql")
      ? line.slice(sep + 1).split("|").map(part => part.trim())
      : splitKascTail(line.slice(sep + 1));

    // `| role=ロール[,…]` フィールド(#129): 要求ロールとユーザーのロールが
    // 交差しない行は丸ごとスキップする(レイヤ行は読み込まず、ポータル要素も
    // 出さない)。許可された行でも role= は各パーサーへ見せないよう parts
    // から除去する(生行 line は保持)。先頭のタイトル/名前スロットは対象外。
    // `where=` は行の最終オプションのため role= はその手前へ置く
    let denied = false;
    for (let i = parts.length - 1; i >= 1; i--) {
      const m = /^role\s*=\s*(.+)$/i.exec(parts[i] || "");
      if (!m) continue;
      denied = !kascRoleAllowed(m[1].split(",").map(s => s.trim()).filter(Boolean), userRoles);
      parts.splice(i, 1);
      break;
    }
    if (denied) continue;

    if (type === "cam") {
      doc.cams.push(parseCamLine(parts));
      continue;
    }
    if (type === "background") {
      doc.background = parts[0] || null;
      continue;
    }
    if (type === "info") {
      doc.info = parts.slice(1).join("|") || parts[0];
      continue;
    }
    if (type === "legend") {
      // legend:<URL>（1フィールド）と legend:タイトル|<URL> の2形式がある
      doc.legends.push(parts[1] ? { title: parts[0], url: parts[1] } : { title: null, url: parts[0] });
      continue;
    }
    if (type === "bookmark") {
      // QGIS ブックマークエクスポート XML(qgis_bookmarks 形式)への参照。
      // bookmark:<URL> / bookmark:タイトル|<URL>。内容はカメラプリセットへ展開
      doc.bookmarks.push(parts[1] ? { title: parts[0], url: parts[1] } : { title: null, url: parts[0] });
      continue;
    }
    if (type === "theme") {
      // theme:名前 | 表示するレイヤタイトル[|タイトル…]（`*` で全表示）
      // QGIS のマップテーマ相当の可視性プリセット。タイトルに
      // `;style=canvas_data/x.qml` が付く場合はテーマ適用時にそのレイヤーの
      // .qml を差し替える(geo_webview がテーマの名前付きスタイルを出力)
      const layers = [];
      const styles = {};
      for (const tok of parts.slice(1)) {
        if (!tok) continue;
        const semi = tok.indexOf(";style=");
        if (semi >= 0) {
          const title = tok.slice(0, semi);
          const rel = tok.slice(semi + ";style=".length).trim();
          layers.push(title);
          if (title && rel) styles[normKascTitle(title)] = rel;
        } else {
          layers.push(tok);
        }
      }
      doc.themes.push({ name: parts[0] || "", layers, styles, line });
      continue;
    }
    if (type === "view") {
      // view:名前 | desc=説明 | img=画像 | cam=カメラ名 | base=背景名 |
      //   レイヤタイトル[;style=canvas_data/x.qml][;where=式] [|タイトル…]（`*` で全表示）
      // ポータル画面の目的別カード。表示＋スタイル＋フィルタ(+カメラ/背景)を
      // まとめて適用する theme: の発展形
      doc.views.push(parseKascViewValue(parts, line));
      continue;
    }
    if (type === "html") {
      // html:タイトル | インラインHTML または HTMLファイル/URL —
      // ポータル画面へ描画するセクション。記述順に並ぶ
      doc.htmlSections.push({ title: parts[0] || "", spec: line.slice(sep + 1).trim(), line });
      continue;
    }
    if (type === "news") {
      // news:<canvas_data/内ファイル|URL> | limit=件数 | title=見出し —
      // ポータルのお知らせフィード(#128)。html: セクションの後に記述順で並ぶ
      doc.news.push(parseKascNewsValue(parts, line));
      continue;
    }
    if (type === "search") {
      // search:<レイヤー名|all> | attr=属性名 | ph=プレースホルダ | title=見出し —
      // ポータル埋め込み検索(#125)。ベクター検索索引の値索引から即時絞り込みし、
      // 候補クリックでポータルを閉じて地物へズーム+選択する
      doc.searches.push(parseKascSearchValue(parts, line));
      continue;
    }
    if (type === "link") {
      // link:名前 | url=https://… | desc=説明 | img=画像 —
      // ポータル画面の外部リンクカード。view: カードと宣言順で同じグリッドに並ぶ
      doc.links.push(parseKascLinkValue(parts, line));
      continue;
    }
    if (type === "project") {
      // project:id|名前|kasc URL | desc=説明 | img=画像 | keep=cam,base —
      // ポータル画面のプロジェクト切替カード(#130)。view:/link: と宣言順で
      // 同じグリッドに並び、押下で対象 .kasc へ切り替える
      doc.projects.push(parseKascProjectValue(parts, line));
      continue;
    }
    if (type === "portal") {
      // portal:on|off | title=ポータル見出し | open=auto|manual —
      // 起動時・🏠ボタンで開くポータル画面の宣言。open=manual は自動表示しない
      doc.portal = parseKascPortalValue(parts);
      continue;
    }
    if (type === "dash") {
      // dash:名前 | layer=レイヤー名 | kpi=… | chart=列 | matrix=行,列 | filters=列 —
      // 地図連動ダッシュボード(#123)。属性をクライアント集計して表示する
      doc.dash.push(parseKascDashValue(parts, line));
      continue;
    }
    if (type === "form") {
      // form:名前 | title=見出し | to=URL|backend:パス | fields=… —
      // ポータルのフォーム投稿カード(#131)。位置+属性をJSON POSTする
      doc.forms.push(parseKascFormValue(parts, line));
      continue;
    }
    if (type === "group") {
      // group: パス | expanded|collapsed — レイヤ一覧の折りたたみ初期状態。
      // geo_webview が QGIS のレイヤーツリー展開状態をそのまま出す
      const check = parts.slice(2).map(p => /^checked\s*=\s*(.+)$/i.exec(p)?.[1]?.trim().toLowerCase()).find(Boolean) || null;
      doc.groups.push({ path: parts[0] || "", collapsed: /^(collapsed|off|false)$/i.test(parts[1] || ""), check, line });
      continue;
    }
    if (type === "terrain") {
      // terrain: 名前 | exaggeration=N | offset=N | shading=on | generator=種別 — 地形設定(#60)
      doc.terrain = classifyParts(parts.slice(1), { type, title: parts[0] || "", url: "", line });
      continue;
    }
    if (type === "scene3d") {
      // scene3d: 名前 | background=#RRGGBB | skybox=on|off | shadows=on|off | ao=on|off | edl=on|off — QGIS 3Dシーン設定(#60)
      //   MapLibre 拡張: fogcolor=/horizoncolor=#RRGGBB horizonfogblend=N foggroundblend=N skyhorizonblend=N atmosphereblend=N → setSky の fog/大気
      doc.scene3d = classifyParts(parts.slice(1), { type, title: parts[0] || "", url: "", line });
      continue;
    }
    if (type === "light") {
      // light: 名前 | az=方位度 | el=仰角度 | intensity=N | color=#RRGGBB — 平行光源(#60)
      //   MapLibre 拡張(6.23): ambientcolor=#RRGGBB ambient=N shadow=N → ambient-color/ambient-intensity/shadow-intensity
      doc.lights.push(classifyParts(parts.slice(1), { type, title: parts[0] || "", url: "", line }));
      continue;
    }
    if (type === "live") {
      // live: <geo_webview HTTP サーバ base URL> [| follow] — QGIS ライブ双方向連携。
      // 同じ場所の live.json をポーリングし、/live/camera・/live/selection
      // へカメラ/選択を逆通知する(shared/live.js)。follow オプションで
      // QGIS キャンバスの移動に Canvas カメラを追従させる
      doc.live = { url: parts[0] || "", line,
        follow: parts.slice(1).some(p => /^follow$/i.test(String(p).trim())) };
      continue;
    }
    if (type === "title") {
      // title: アプリ表示名 — パネルタイトルとブラウザタブのタイトルを差し替える。
      // 複数行ある場合は最後の行を採用。空値・行なしは既定表示に戻す
      doc.title = line.slice(sep + 1).trim() || null;
      continue;
    }
    if (type === "var" || type === "projectvar") {
      // var: 変数名 | 値 — QGIS のプロジェクトカスタム変数(@<name>)。
      // 値に | を含められるため parts へ丸めず生行の最初の区切りだけで分解する
      const rest = line.slice(sep + 1);
      const vsep = rest.indexOf("|");
      const name = (vsep < 0 ? rest : rest.slice(0, vsep)).trim();
      const value = vsep < 0 ? "" : rest.slice(vsep + 1).trim();
      if (name) doc.projectVariables[name] = value;
      continue;
    }

    const isQueryLine = type === "sql" || type === "ogrsql";
    const item = classifyParts(isQueryLine ? parts.slice(1) : parts.slice(2), {
      type,
      title: parts[0] || "",
      url: isQueryLine ? parts.slice(1).join("|") : (parts[1] || ""),
      line,
    });
    // 行の出現順（doc.layers と doc.unsupported に分かれても元の並びを復元できる）
    item._idx = order++;
    // sql:/ogrsql: には出典スロットが無い（クエリ断片を attr へ誤記録しないよう必ず空にする）
    if (isQueryLine) item.attr = "";
    if (type === "base") {
      // base: 表示名 | transparent | none は URL ではなくモード指定
      const mode = parts[1] && parts[1].toLowerCase();
      if (mode === "transparent" || mode === "none") item.mode = mode;
      doc.bases.push(item);
      continue;
    }
    if (["xyz", "tile", "geojson", "layer", "geoparquet", "parquet", "flatgeobuf", "fgb",
         "gpkg", "geopackage", "csv", "tsv", "duckdb", "sql", "ogrsql", "wms", "wmts",
         "kml", "kmz", "gpx", "czml", "topojson", "esrijson", "arcgis",
         "geojsonl", "ndjson", "jsonl", "geojsonseq", "fgseq", "geojson-seq",
         "wkt", "wkb", "igc", "polyline", "gml",
         "wfs", "shp", "shapefile", "image", "cms"].includes(type)) {
      doc.layers.push(item);
      continue;
    }
    // default_style: point|line|polygon | key=value…
    // スタイル未指定地物の既定スタイル(地物側 simplestyle や style=QML が優先)
    if (type === "default_style" || type === "defaultstyle") {
      const spec = parseDefaultStyleSpec(parts);
      if (spec) doc.defaultStyles[spec.kind] = spec.values;
      continue;
    }
    // このコアでは未対応の行タイプ（geoparquet/flatgeobuf/gpkg/duckdb/sql/
    // 3dtiles/fly_geojson/plugin/cloud/yahooappid 等）は呼び出し側へ通知
    doc.unsupported.push(item);
  }
  return doc;
}

// plugin: 行の key=value 値の型変換。真偽値・数値・カンマ区切り(配列)を解釈する
function coerceKascPluginOption(raw) {
  if (/^(true|on|yes)$/i.test(raw)) return true;
  if (/^(false|off|no)$/i.test(raw)) return false;
  if (raw !== "" && Number.isFinite(Number(raw))) return Number(raw);
  if (raw.includes(",")) return raw.split(",").map(part => coerceKascPluginOption(part.trim()));
  return raw;
}

// plugin: 行の値部("id | key=value | url= | off")→ {id, options, off, url}。
// url= はプラグインコードの設置場所(.kasc 埋め込み指定)で options には含めない。
// Cesium の applyInspector と同じ規則（同時に揃えて変更すること）
export function parseKascPluginSpec(value) {
  const parts = String(value || "").split("|").map(part => part.trim());
  const id = parts[0] || "";
  if (!id || id.includes("=")) return null;
  const spec = { id, options: {}, off: false, url: "" };
  for (const part of parts.slice(1)) {
    if (!part) continue;
    if (/^(off|false|disable)$/i.test(part)) { spec.off = true; continue; }
    if (/^(on|true|enable)$/i.test(part)) continue;
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    if (!key) continue;
    if (key === "url") { spec.url = part.slice(eq + 1).trim(); continue; }
    spec.options[key] = coerceKascPluginOption(part.slice(eq + 1).trim());
  }
  return spec;
}

// "plugin: …" の1行そのものから spec を取る（doc.unsupported の item.line 用）
export function parseKascPluginLine(line) {
  const sep = String(line || "").indexOf(":");
  if (sep < 0 || line.slice(0, sep).trim().toLowerCase() !== "plugin") return null;
  return parseKascPluginSpec(line.slice(sep + 1).trim());
}

// 可視性フラグ(on/off)の書き換え対象外となる非レイヤ行タイプ。
// これ以外の既知・未知の行タイプはすべて「表示を持つレイヤ行」として扱う
export const NON_LAYER_TYPES = new Set([
  "cam", "background", "info", "legend", "theme", "base", "legendnode",
  "bookmark", "cloud", "plugin", "yahooappid", "title", "var", "projectvar",
  "group", "terrain", "scene3d", "light", "fly_geojson", "live",
  "view", "html", "portal", "link", "dash", "form", "news", "search",
]);

// group: 行の初期折りたたみ状態をエンジンの expandedLayerGroups(Set) へ反映する。
// キー形式はエンジン側のグループセクションと同じ `<path " / " 区切り>|<regular|exclusive>`。
// 既定は折りたたみ(Set 空)のため expanded 指定だけ add すればよいが、
// プロジェクト再読込で前回状態が残らないよう両方向を処理する
export function applyKascGroupStates(groups, expandedSet) {
  for (const g of groups || []) {
    const path = String(g.path || "").split("/").map(s => s.trim()).filter(Boolean).join(" / ");
    if (!path) continue;
    for (const suffix of ["regular", "exclusive"]) {
      const key = `${path}|${suffix}`;
      if (g.collapsed) expandedSet.delete(key);
      else expandedSet.add(key);
    }
  }
}

// レイヤ一覧の全グループセクションを一括で展開/折りたたみする。
// 各エンジンの個別トグルと同じ表示状態(.layer-group-toggle の ▾/▸ と
// aria-expanded・.layer-group-children の hidden)へ揃え、expandedSet(Set)も
// 同期して再描画後も状態が維持されるようにする。expandedSet の同期には
// セクションの data-group-key(キー形式 `<path>|<regular|exclusive>`)を使い、
// トグルを持たないグループ無しセクションは対象外とする
export function setAllLayerGroupsExpanded(listEl, expandedSet, expanded) {
  if (!listEl) return;
  listEl.querySelectorAll(".layer-group").forEach(section => {
    const toggle = section.querySelector(".layer-group-toggle");
    if (!toggle) return;
    const children = section.querySelector(".layer-group-children");
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.textContent = expanded ? "▾" : "▸";
    if (children) children.hidden = !expanded;
    const key = section.dataset?.groupKey;
    if (key) {
      if (expanded) expandedSet.add(key);
      else expandedSet.delete(key);
    }
  });
}

// 縮尺表示オプション(minScale=/maxScale=) → 256px タイル系ズーム範囲。
// geo_webview が出力する QGIS レイヤの縮尺表示(QgsMapLayer::minimumScale/
// maximumScale)に合わせた意味付け:
//   minScale = 引き側限界(分母が大きい方) → ズーム下限 minZoom
//   maxScale = 寄り側限界(分母が小さい方・0 は無制限) → ズーム上限 maxZoom
// 表示範囲は maxScale ≤ 縮尺分母 ≤ minScale。
// 解像度 res = 分母 * 0.00028 (OGC 標準 0.28mm/px) を 256px 基準ズームへ換算。
// MapLibre のレイヤ minzoom/maxzoom に渡す時はこの値から -1 すること。
// 戻り値は { minZoom, maxZoom }(片側のみも可)、指定無しなら null
export function kascScaleZoomRange(opts, lat = 0) {
  const num = k => {
    const n = Number(opts?.[k]);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const lo = num("minscale"), hi = num("maxscale");
  if (!lo && !hi) return null;
  const z = denom => Math.log2((156543.03392 * Math.cos(lat * Math.PI / 180)) / (denom * 0.00028));
  return { minZoom: lo ? z(lo) : null, maxZoom: hi ? z(hi) : null };
}

// 同じく縮尺表示を OpenLayers 等の解像度(m/px)範囲へ変換する版。
// maxScale(寄り側限界) → minResolution、minScale(引き側限界) → maxResolution
export function kascScaleResRange(opts) {
  const num = k => {
    const n = Number(opts?.[k]);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const lo = num("minscale"), hi = num("maxscale");
  if (!lo && !hi) return null;
  return { minRes: hi ? hi * 0.00028 : 0, maxRes: lo ? lo * 0.00028 : Infinity };
}

// ズーム範囲 {minZoom,maxZoom} の積集合。片方が null ならもう片方を返す。
// キー名は minzoom/maxzoom 表記のものにも対応する
export function mergeZoomRange(a, b) {
  const lo1 = a?.minZoom ?? a?.minzoom, hi1 = a?.maxZoom ?? a?.maxzoom;
  const lo2 = b?.minZoom ?? b?.minzoom, hi2 = b?.maxZoom ?? b?.maxzoom;
  const lo = lo1 != null && lo2 != null ? Math.max(lo1, lo2) : (lo1 ?? lo2 ?? null);
  const hi = hi1 != null && hi2 != null ? Math.min(hi1, hi2) : (hi1 ?? hi2 ?? null);
  return lo == null && hi == null ? null : { minZoom: lo, maxZoom: hi };
}

// オプションフラグ判定: cluster=on / heat=on 等の「on/off 系オプション」で共用。
// on/true/1/yes/auto または key のみ(=なし・空値でも true)を ON とみなす
export function kascOptOn(value) {
  if (value === undefined || value === null) return false;
  const v = String(value).trim();
  return v === "" || !/^(off|none|false|0|no)$/i.test(v);
}

// image: 行の bbox=/corners= をパースして描画用の範囲を返す。
// 戻り値: { bbox: [w,s,e,n]|null, corners: [[lon,lat],...]|null }
// corners は左上・右上・右下・左下の順(maplibre の image source coordinates と同順)
export function parseImageOverlay(item) {
  const opts = item?.opts || {};
  const out = { bbox: null, corners: null };
  if (opts.bbox || opts.bounds || opts.extent) {
    const nums = String(opts.bbox || opts.bounds || opts.extent).split(",").map(v => Number(v.trim()));
    if (nums.length === 4 && nums.every(Number.isFinite)) out.bbox = nums;
  }
  const rawCorners = opts.corners || opts.quad;
  if (rawCorners) {
    const pts = String(rawCorners).split(";").map(p => p.split(",").map(v => Number(v.trim())));
    if (pts.length >= 3 && pts.every(p => p.length === 2 && p.every(Number.isFinite))) out.corners = pts;
  }
  return out;
}

// .kasc 1行の可視性フラグを書き換えて返す。
// show は「表示するタイトル」の Set、null/undefined なら全表示(`*` 相当)。
// レイヤ行は末尾の既存 on/off/true/false トークンを除去した上で、
// 非表示なら `| off` を付与、表示ならフラグなし(既定=on)に戻す。
// `where=` は行の最終オプションなので off は where= の手前へ置く。
// 非レイヤ行・コメント・空行はそのまま返す。
export function rewriteKascLineVisibility(line, show) {
  const trimmed = String(line || "").trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("//")) return line;
  const sep = trimmed.indexOf(":");
  if (sep < 0) return line;
  const type = trimmed.slice(0, sep).trim().toLowerCase();
  if (NON_LAYER_TYPES.has(type)) return line;
  const fields = splitKascTail(trimmed);
  // タイトルは / 区切りの空白揺れを正規化して照合する。
  // show は正規化済みキー(フルパス+葉名)を含む前提
  const rawTitle = (fields[0].slice(fields[0].indexOf(":") + 1) || "").trim();
  const title = rawTitle.split("/").map(s => s.trim()).join("/");
  const leaf = title.split("/").pop();
  const visible = show == null ? true : (show.has(title) || show.has(leaf));
  const whereField = /^where\s*=/i.test(fields[fields.length - 1] || "") ? fields.pop() : null;
  if (BOOL_RE.test(fields[fields.length - 1] || "")) fields.pop();
  if (!visible) fields.push("off");
  if (whereField) fields.push(whereField);
  return fields.join(" | ");
}

// .kasc テキスト全体のレイヤ行の可視性フラグを書き換えて返す。
// show は「表示するタイトル」の Set/配列、null/undefined で全表示。
export function rewriteKascVisibility(text, show) {
  const set = show == null ? null : (show instanceof Set ? show : new Set(show));
  return String(text || "").split(/\r?\n/)
    .map(line => rewriteKascLineVisibility(line, set))
    .join("\n");
}

// レイヤ行の key=value オプションを1つ書き換えた行文字列を返す。
// 同じ key の既存フィールドは除去し、value が空(null/undefined/"")なら
// 追加しない(=key 除去)。タイトル/URL/出典・on/off・他の key=value は保持する。
// `where=` は行の最終オプションなので、key="where" の書き込みは必ず行末へ
// 置き、他キーの書き換えは `| where=` 以降(値中の | を含む)をそのまま保持する。
export function rewriteKascLineOpt(line, key, value) {
  const isWhere = /^where$/i.test(String(key));
  let head = String(line || "");
  let tail = "";
  const wm = /\|\s*where\s*=/i.exec(head);
  if (wm) {
    head = head.slice(0, wm.index);
    tail = String(line).slice(wm.index);
  }
  if (isWhere) tail = "";
  const re = new RegExp(`^${String(key).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=`, "i");
  const fields = head.split("|").map(f => f.trim());
  const rest = fields.filter((f, i) => !(i > 0 && re.test(f)));
  const hasValue = value !== null && value !== undefined && value !== "";
  if (isWhere) {
    if (hasValue) tail = ` | where=${value}`;
    else tail = "";
  } else if (hasValue) {
    rest.push(`${key}=${value}`);
    if (tail) tail = ` ${tail}`;
  } else if (tail) {
    tail = ` ${tail}`;
  }
  return rest.join(" | ") + tail;
}

// ---- theme: 行（QGIS マップテーマ相当の可視性プリセット）の共通処理 ----

// 照合キー正規化: "/"区切りタイトルの空白揺れを吸収する
export function normKascTitle(title) {
  return String(title || "").split("/").map(s => s.trim()).join("/");
}

// theme エントリ → 「表示するタイトル」の照合セット（正規化フルパス+葉名）。
// `*` を含む場合は null（全表示）を返す。rewriteKascVisibility へもそのまま渡せる
export function themeShowSet(theme) {
  const layers = theme?.layers || [];
  if (layers.includes("*")) return null;
  const show = new Set();
  for (const k of layers) {
    const n = normKascTitle(k);
    if (!n) continue;
    show.add(n);
    show.add(n.split("/").pop());
  }
  return show;
}

// レイヤタイトルがテーマの表示対象か（フルパスまたは葉名で一致）
export function kascTitleInTheme(title, show) {
  const n = normKascTitle(title);
  return show.has(n) || show.has(n.split("/").pop());
}

// ---- view:/portal: 行（ポータル画面の目的別カード・開始画面宣言） ----

// view: 行の値(| 区切り配列)をパースする。parseKasc と cesium/app.js の
// 両方から使うため shared 側に置く。parts[0]=ビュー名、以降は
// desc=/img=/cam=/base= ディレクティブかレイヤタイトル
// (タイトルに ;style=canvas_data/x.qml / ;where=式 を `;` 区切りで付記可)
export function parseKascViewValue(parts, line = null) {
  const view = { name: parts[0] || "", desc: "", img: "", cam: "", base: "", layers: [], styles: {}, wheres: {}, line };
  for (const tok of parts.slice(1)) {
    if (!tok) continue;
    const kv = /^(desc|img|cam|base)\s*=\s*(.+)$/i.exec(tok);
    if (kv) {
      view[kv[1].toLowerCase()] = kv[2].trim();
      continue;
    }
    if (tok === "*") { view.layers.push("*"); continue; }
    // レイヤ指定: `タイトル;style=…;where=…` の `;` 区切り修飾を分離
    const segs = tok.split(";").map(s => s.trim()).filter(Boolean);
    const title = segs[0];
    if (!title) continue;
    view.layers.push(title);
    const key = normKascTitle(title);
    for (const seg of segs.slice(1)) {
      const eq = seg.indexOf("=");
      if (eq < 0) continue;
      const k = seg.slice(0, eq).trim().toLowerCase();
      const v = seg.slice(eq + 1).trim();
      if (k === "style" && v) view.styles[key] = v;
      else if (k === "where" && v) view.wheres[key] = v;
    }
  }
  return view;
}

// link: 行の値をパースする。`link:名前 | url=… | desc=… | img=…`
// (URL は url=/href= または裸の http(s):/mailto: トークンでも可)
export function parseKascLinkValue(parts, line = null) {
  const link = { name: parts[0] || "", url: "", desc: "", img: "", line };
  for (const tok of parts.slice(1)) {
    if (!tok) continue;
    const kv = /^(url|href|desc|img)\s*=\s*(.+)$/i.exec(tok);
    if (kv) {
      const key = kv[1].toLowerCase() === "href" ? "url" : kv[1].toLowerCase();
      link[key] = kv[2].trim();
      continue;
    }
    if (/^(https?:\/\/|mailto:)/i.test(tok)) link.url = tok;
  }
  return link;
}

// project: 行の値をパースする(#130)。
// `project:id|名前|kasc URL | desc=説明 | img=画像 | keep=cam,base`
// ポータルのプロジェクト切替カード。先頭は遷移先の指定(projects.json の id・
// ?kasc= 群マニフェストの兄弟id/仮名・.kasc 直URL)。keep= は遷移時に引き継ぐ
// 状態(cam=カメラ位置, base=背景)。未指定の項目は移動先の既定へ戻る
export function parseKascProjectValue(parts, line = null) {
  const project = { name: parts[0] || "", desc: "", img: "", keep: "", line };
  for (const tok of parts.slice(1)) {
    if (!tok) continue;
    const kv = /^(desc|img|keep)\s*=\s*(.+)$/i.exec(tok);
    if (kv) project[kv[1].toLowerCase()] = kv[2].trim();
  }
  return project;
}

// portal: 行の値をパースする。`portal:on|off | title=… | open=auto|manual | html=…`
// html= はボディ全体を1つのHTML(ファイル/URL)で構成するフルカスタムモード
export function parseKascPortalValue(parts) {
  const first = String(parts[0] || "").toLowerCase();
  const portal = { enabled: !/^(off|0|false|no)$/i.test(first), title: "", open: "auto", html: "" };
  for (const tok of parts) {
    const m = /^(title|open|html|body)\s*=\s*(.+)$/i.exec(tok);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "title") portal.title = m[2].trim();
    else if (key === "open") portal.open = /^(manual|off|noauto)$/i.test(m[2].trim()) ? "manual" : "auto";
    else portal.html = m[2].trim();
  }
  return portal;
}

// dash: 行の値をパースする(#123)。
// `dash:名前 | layer=レイヤー名 | kpi=count,sum:列,avg:列,distinct:列,pct:列:値 |
//   chart=列[,列…] | matrix=行,列 | filters=列[,列…] | detail=on|off`
// layer= の属性をクライアント集計し、KPI・棒グラフ・クロス集計・一覧を表示する。
// グラフ/セル選択はレイヤーの where= へ反映され地図が絞り込まれる。
// detail=off は一覧を出さない統計のみ表示(公開用の権限別表示)
export function parseKascDashValue(parts, line) {
  const dash = { name: parts[0] || "", layer: "", kpis: [], charts: [], filters: [], matrix: null, detail: true, line };
  const list = v => v.split(",").map(x => x.trim()).filter(Boolean);
  for (const part of parts.slice(1)) {
    const m = /^([^=]+)=(.*)$/.exec(part);
    if (!m) continue;
    const key = m[1].trim().toLowerCase(), val = m[2].trim();
    if (key === "layer") dash.layer = val;
    else if (key === "kpi") dash.kpis.push(...list(val));
    else if (key === "chart" || key === "charts") dash.charts.push(...list(val));
    else if (key === "filter" || key === "filters") dash.filters.push(...list(val));
    else if (key === "matrix") {
      const mm = list(val);
      if (mm[0] && mm[1]) dash.matrix = { row: mm[0], col: mm[1] };
    } else if (key === "detail") dash.detail = !/^(off|0|false|no)$/i.test(val);
  }
  return dash;
}

// form: 行の値をパースする(#131)。
// `form:名前 | title=見出し | desc=説明 | img=画像 | to=URL|backend:パス |
//   fields=名前[:型[:ラベル[:選択肢;区切り]]][,…] | cam=カメラ名`
// ポータルのフォーム投稿カード。地図クリックで位置(loc)＋属性を入力し
// {geometry:GeoJSON Point, properties:{…}} を to= へ JSON POST する。
// フィールド型: text(既定)/textarea/select/date/photo/loc。
// loc は地図クリックの位置指定で geometry に入り properties には含めない。
// fields の各項は `名前:型:ラベル` (select は `名前:select:ラベル:選択肢;選択肢`)、
// 型省略時は text、名前が loc で型省略なら loc とする
export function parseKascFormValue(parts, line = null) {
  const form = { name: parts[0] || "", title: "", desc: "", img: "", to: "", cam: "", fields: [], line };
  const parseField = spec => {
    const seg = spec.split(":").map(s => s.trim());
    const name = seg[0];
    if (!name) return null;
    const type = (seg[1] || (name.toLowerCase() === "loc" ? "loc" : "text")).toLowerCase();
    const field = { name, type, label: seg[2] || name, options: [] };
    if (type === "select") {
      field.options = seg.slice(3).join(":").split(";").map(s => s.trim()).filter(Boolean);
    }
    return field;
  };
  for (const tok of parts.slice(1)) {
    if (!tok) continue;
    const kv = /^(title|desc|img|to|url|fields|field|cam)\s*=\s*(.+)$/i.exec(tok);
    if (kv) {
      const key = kv[1].toLowerCase();
      const value = kv[2].trim();
      if (key === "fields" || key === "field") form.fields.push(...value.split(",").map(parseField).filter(Boolean));
      else if (key === "to" || key === "url") form.to = value;
      else form[key] = value;
      continue;
    }
    if (/^(https?:\/\/|backend:)/i.test(tok)) form.to = tok;
  }
  return form;
}

// news: 行の値をパースする(#128)。
// `news: <canvas_data/内ファイル|URL> | limit=件数 | title=見出し` —
// ポータルのお知らせフィード。JSON または FrontMatter 付き Markdown 一覧を
// fetch して日付降順で描画する
export function parseKascNewsValue(parts, line = null) {
  const news = { src: "", limit: 0, title: "", line };
  for (const tok of parts) {
    if (!tok) continue;
    const kv = /^(src|url|href|limit|title)\s*=\s*(.+)$/i.exec(tok);
    if (kv) {
      const key = kv[1].toLowerCase();
      const value = kv[2].trim();
      if (key === "limit") {
        const n = Number.parseInt(value, 10);
        if (Number.isFinite(n) && n > 0) news.limit = n;
      } else if (key === "title") news.title = value;
      else news.src = value;
      continue;
    }
    if (!news.src) news.src = tok;
  }
  return news;
}

// stat: 行の値をパースする(#126)。
// `stat:レイヤー名 | group=属性 | value=属性|count | kind=kpi|bar|pie |
//   agg=count|sum|avg|min|max | title=見出し | desc=説明`
// ポータルの統計カード(dash: 行ダッシュボード #123 のポータル内プリミティブ)。
// レイヤーの属性をクライアント集計(attr-stats.js)して KPI/棒/円グラフを描き、
// group= のセグメントクリックで `"group" = '値'` の where= を地図へ適用する
export function parseKascStatValue(parts, line = null) {
  const stat = { layer: parts[0] || "", group: "", value: "count", kind: "", agg: "", title: "", desc: "", line };
  for (const tok of parts.slice(1)) {
    if (!tok) continue;
    const kv = /^(group|value|kind|agg|title|desc)\s*=\s*(.+)$/i.exec(tok);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = kv[2].trim();
    if (key === "kind") { if (/^(kpi|bar|pie)$/i.test(val)) stat.kind = val.toLowerCase(); }
    else if (key === "agg") { if (/^(count|sum|avg|min|max)$/i.test(val)) stat.agg = val.toLowerCase(); }
    else stat[key] = val;
  }
  // kind 既定: group= ありなら棒グラフ、無しなら KPI 単発表示
  if (!stat.kind) stat.kind = stat.group ? "bar" : "kpi";
  return stat;
}

// search: 行の値をパースする(#125)。
// `search:<レイヤー名|all> | attr=属性名 | ph=プレースホルダ | title=見出し`
// ポータル画面の検索セクション。ベクター検索索引の値索引から即時絞り込みし、
// 候補クリックでポータルを閉じて地物へズーム+選択する。all または空指定は
// 全ベクターレイヤー横断(クエリ系は索引対象外のため SQL フィルター側で検索)
export function parseKascSearchValue(parts, line = null) {
  const search = { layer: "", attr: "", ph: "", title: "", line };
  for (const tok of parts) {
    if (!tok) continue;
    const kv = /^(layer|layers|attr|ph|placeholder|title)\s*=\s*(.+)$/i.exec(tok);
    if (kv) {
      const key = kv[1].toLowerCase();
      const value = kv[2].trim();
      if (key === "ph" || key === "placeholder") search.ph = value;
      else if (key === "layers") search.layer = value;
      else search[key] = value;
      continue;
    }
    if (!search.layer) search.layer = tok;
  }
  return search;
}

// Markdown の最小レンダラ(ai-chat.js から移設。news: の本文描画でも使う)。
// XSS 防止のため先にHTMLエスケープしてから
// 見出し・箇条書き・太字・インラインコード・リンクのみ装飾する
function escapeHtmlLite(value) {
  return String(value ?? "").replace(/[&<>"']/g,
    ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}
export function renderMarkdownLite(markdown) {
  const inline = text => String(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
      // javascript: 等のスキームを除外し http(s)・相対パスのみリンク化する
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) && !/^https?:/i.test(url)) return label;
      return `<a href="${url}" target="_blank" rel="noopener">${label}</a>`;
    });
  const out = [];
  let inList = false;
  for (const raw of escapeHtmlLite(String(markdown ?? "")).split(/\r?\n/)) {
    const heading = /^(#{1,4})\s+(.*)$/.exec(raw);
    if (heading) {
      if (inList) { out.push("</ul>"); inList = false; }
      const level = Math.min(heading[1].length + 2, 6);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(raw);
    if (bullet) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }
    if (inList) { out.push("</ul>"); inList = false; }
    if (raw.trim()) out.push(`<p>${inline(raw)}</p>`);
  }
  if (inList) out.push("</ul>");
  return out.join("");
}

// news: ファイル本文(JSON または FrontMatter 付き Markdown 一覧)を記事配列へ
// 正規化する(#128)。ソート・件数制限は呼び出し側で行う。
// JSON: `[{date,title,body,link,view,feature,tags,importance,format}]`
//   (単一オブジェクト・{items|news|articles:[…]} も可。tags は配列 or カンマ区切り。
//    body は既定 HTML、format:"md" で Markdown として描画)
// Markdown: `---` 行で区切った FrontMatter ブロック列。
//   非空行がすべて `key: value` の塊をメタ情報、次の塊を本文(Markdown)とする。
//   メタのみの塊は本文なし記事、メタ無しの塊は本文のみの記事になる。
// 戻り値: [{date,title,body,format:"html"|"md",link,view,feature,tags[],importance}]
// JSON らしき先頭([/{)でパース失敗した場合はエラーを投げて表面化する
export function parseKascNewsArticles(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return [];
  const normalize = (raw, defaultFormat = "html") => {
    const src = raw && typeof raw === "object" ? raw : {};
    // Re:Earth CMS アイテム({id,fields:{key:value|[{key,value}]},createdAt,…})は
    // fields をトップレベルへ展開して記事フィールドとして解釈する。news: の
    // src に CMS Public API のモデル URL(.json)を指定すれば、CMS 管理画面から
    // お知らせを更新できる。値が {value:…} 形なら value を取り出す
    const a = (() => {
      const f = src.fields;
      if (!f || typeof f !== "object") return src;
      const flat = {};
      const unwrap = v => (v && typeof v === "object" && "value" in v ? v.value : v);
      if (Array.isArray(f)) {
        f.forEach(x => { if (x && x.key != null) flat[x.key] = unwrap(x.value); });
      } else {
        for (const k of Object.keys(f)) flat[k] = unwrap(f[k]);
      }
      return Object.assign({}, flat, src);
    })();
    const tags = Array.isArray(a.tags)
      ? a.tags.map(s => String(s).trim()).filter(Boolean)
      : String(a.tags || "").split(/[,;]/).map(s => s.trim()).filter(Boolean);
    const fmt = /^(md|markdown)$/i.test(String(a.format || a.bodyFormat || ""))
      ? "md" : defaultFormat;
    return {
      date: String(a.date || a.published || a.datetime || a.createdAt || a.updatedAt || "").trim(),
      title: String(a.title || a.name || "").trim(),
      body: String(a.body ?? a.description ?? a.desc ?? "").trim(),
      format: fmt,
      link: String(a.link || a.url || a.href || "").trim(),
      view: String(a.view || "").trim(),
      feature: String(a.feature || "").trim(),
      tags,
      importance: String(a.importance || a.severity || "").trim(),
    };
  };
  if (trimmed[0] === "[" || trimmed[0] === "{") {
    const data = JSON.parse(trimmed);
    const list = Array.isArray(data) ? data
      : Array.isArray(data?.items) ? data.items
      : Array.isArray(data?.news) ? data.news
      : Array.isArray(data?.articles) ? data.articles
      : [data];
    return list.map(a => normalize(a)).filter(a => a.title || a.body);
  }
  // FrontMatter 付き Markdown 一覧。`---` 行で分割し、key:value のみの塊を
  // メタ情報、直後の塊を本文とする
  const articles = [];
  let meta = null;
  const parseMeta = chunk => {
    const m = {};
    for (const l of chunk.split(/\r?\n/)) {
      const kv = /^\s*([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(l);
      if (!kv) continue;
      const key = kv[1].toLowerCase();
      let value = kv[2].trim().replace(/^["']|["']$/g, "");
      if (key === "tags") {
        value = value.replace(/^\[|\]$/g, "");
        m.tags = value.split(/[,;]/).map(s => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
      } else {
        m[key] = value;
      }
    }
    return m;
  };
  for (const chunk of trimmed.split(/^---\s*$/m)) {
    const part = chunk.trim();
    if (!part) continue;
    const isMeta = part.split(/\r?\n/).every(l => /^\s*[A-Za-z_][\w-]*\s*:/.test(l));
    if (isMeta) {
      if (meta) articles.push(meta); // メタ連続は前のを本文なし記事として確定
      meta = parseMeta(part);
      continue;
    }
    articles.push({ ...(meta || {}), body: part });
    meta = null;
  }
  if (meta) articles.push(meta);
  return articles.map(a => normalize(a, "md")).filter(a => a.title || a.body);
}

// #theme-select の中身を構築する。themes が空なら非表示化
export function fillThemeSelect(select, themes, promptText = "テーマを選択") {
  if (!select) return;
  select.innerHTML = "";
  if (!themes?.length) { select.hidden = true; return; }
  const prompt = document.createElement("option");
  prompt.value = "";
  prompt.textContent = promptText;
  select.append(prompt);
  for (const theme of themes) {
    const opt = document.createElement("option");
    opt.value = theme.name;
    opt.textContent = theme.name;
    select.append(opt);
  }
  select.hidden = false;
}

// title: 行 → パネルタイトルとブラウザタブ(document.title)へ反映する。
// .panel-title-text は「テキスト + <small>エンジン名</small>」構造(全エンジン共通)
// を想定し、<small> 手前のテキストノードだけを差し替えてエンジン名は残す。
// 空値・行なしはページ初期表示のタイトルへ戻す
let defaultPanelTitle = null;
let defaultDocumentTitle = null;
export function applyPanelTitle(title) {
  const el = document.querySelector(".panel-title-text");
  if (!el) return;
  const small = el.querySelector("small");
  if (defaultPanelTitle == null) {
    const node = small ? Array.from(el.childNodes).find(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim()) : null;
    defaultPanelTitle = (node ? node.textContent : el.textContent).trim() || "KASUGAI Canvas";
  }
  if (defaultDocumentTitle == null) defaultDocumentTitle = document.title;
  const text = String(title || "").trim() || defaultPanelTitle;
  const label = text + (small ? " " : "");
  const texts = Array.from(el.childNodes).filter(n => n.nodeType === Node.TEXT_NODE);
  const node = texts.find(n => n.textContent.trim()) || texts[0];
  if (node) node.textContent = label;
  else if (small) small.before(document.createTextNode(label));
  else el.textContent = text;
  // 省略表示(text-overflow:ellipsis)時にホバーで全文を見られるよう title を付ける
  el.title = text;
  document.title = text === defaultPanelTitle ? defaultDocumentTitle : text;
}

// projects/ 静的配信への基準パス。各エンジンのページは <root>/<stage>/<engine>/
// にあるため ../projects でルート配信(localhost)・ステージ配信(CDN)の両方を
// カバーする。ローカルアプリをバックエンド検出した環境ではそちらの
// /projects/ へ向ける（静的＋外部登録プロジェクトをマージした一覧が返り、
// QGIS 出力等のローカル .kasc+canvas_data/ もホスト版エンジンから読める）。
// baseUrl は絶対 URL で返し、呼び出し側の URL 解決を統一する
export const PROJECTS_MANIFEST_URL = "../projects/projects.json";
export function projectsManifestUrl() {
  return backendBaseUrl()
    ? `${backendBaseUrl()}/projects/projects.json`
    : PROJECTS_MANIFEST_URL;
}
export function projectsBaseUrl(id = "default") {
  const base = backendBaseUrl();
  return base
    ? `${base}/projects/${encodeURIComponent(id || "default")}/`
    : new URL(`../projects/${encodeURIComponent(id || "default")}/`, location.href).href;
}
// projectsBaseUrl と同じ解決をページオリジン(=配信元)側へ固定して行う。
// ローカルアプリへ向けて存在しないプロジェクトを CDN 側で探すフォールバック用
export function hostedProjectsBaseUrl(id = "default") {
  return new URL(`../projects/${encodeURIComponent(id || "default")}/`, location.href).href;
}

// ---- .zip 直読（?kasc=<zip URL>）のメンバストア ---------------------------
// geo_webview の .kasc+canvas_data/ ZIP をブラウザ内で解凍し、kasczip://<id>/<path>
// 参照を blob: URL へ変換する（geo_suite の kasczip:// と同構造）。
const __kascZipStores = new Map();   // zipId -> Map<relPath, Blob>
const __kascZipBlobUrls = new Map(); // "<id>/<path>" -> blob: URL（使い回し）
const __kascZipBlobRev = new Map();  // blob: URL -> "kasczip://<id>/<path>"（相対解決用の論理URL復元）
const JSZIP_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.2/+esm";

function __fnv(s) {
  let h = 0x811c9dc5 >>> 0;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = (h * 0x01000193) >>> 0; }
  return h.toString(36);
}

// kasczip:// 参照 → blob: URL。メンバ未存在時はそのまま返す（fetch が失敗する）
function resolveKascZipRef(u) {
  const m = /^kasczip:\/\/([A-Za-z0-9_-]+)\/(.+)$/i.exec(u || "");
  if (!m) return u;
  const path = decodeURIComponent(m[2]);
  const key = m[1] + "/" + path;
  let blobUrl = __kascZipBlobUrls.get(key);
  if (blobUrl) return blobUrl;
  const store = __kascZipStores.get(m[1]);
  const blob = store ? store.get(path) : null;
  if (!blob) return u;
  blobUrl = URL.createObjectURL(blob);
  __kascZipBlobUrls.set(key, blobUrl);
  __kascZipBlobRev.set(blobUrl, `kasczip://${m[1]}/${m[2]}`);
  return blobUrl;
}

// blob: URL が ZIP メンバ由来なら論理 kasczip:// URL を返す（無ければ null）。
// .qml 等の「自分を基点に相対参照を解決する」リソースが blob: に変換されても
// この論理URLを基点に子リソースのパスを組み立てられる
export function kascZipLogicalUrl(url) {
  return __kascZipBlobRev.get(url) || null;
}

// fetch シム: kasczip:// 参照をメンバ Blob で応答する。
// resolveKascUrl の blob: 変換で覆い切れない消費者
// (XYZ の {z}/{x}/{y} テンプレ、3D Tiles の相対参照など fetch 経由のもの)用。
// ZIP が1度でも読み込まれた時点で自動的に有効になる
let __kascZipShimInstalled = false;
function installKascZipFetchShim() {
  if (__kascZipShimInstalled || typeof window === "undefined" || !window.fetch) return;
  __kascZipShimInstalled = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const u = typeof input === "string" ? input : input?.url;
    if (typeof u === "string" && /^kasczip:/i.test(u)) {
      const m = /^kasczip:\/\/([A-Za-z0-9_-]+)\/(.+)$/i.exec(u);
      const store = m && __kascZipStores.get(m[1]);
      const blob = store && store.get(decodeURIComponent(m[2]));
      if (blob) return Promise.resolve(new Response(blob));
      return Promise.reject(new TypeError(`kasczip member not found: ${u}`));
    }
    return origFetch(input, init);
  };
}

// .kasc+canvas_data/ ZIP バッファを解凍し {text, baseUrl, name} を返す。
// メンバは __kascZipStores[zipId] に Blob で保持され、canvas_data/ 等の参照は
// kasczip://<zipId>/<path> → blob: URL(resolveKascZipRef) または
// fetch シム経由で解決される
async function unpackKascZip(u8, kascUrl) {
  installKascZipFetchShim();
  const { default: JSZip } = await import(/* @vite-ignore */ JSZIP_URL);
  const zip = await JSZip.loadAsync(u8);
  const files = Object.values(zip.files).filter(f => !f.dir);
  const entry = files.find(f => /(^|\/)kasugai_canvas\.kasc$/i.test(f.name))
             || files.find(f => /\.kasc$/i.test(f.name));
  if (!entry) throw new Error(`ZIP 内に .kasc が見つかりません: ${kascUrl}`);
  const zipId = "z" + __fnv(kascUrl);
  const store = new Map();
  for (const f of files) {
    const p = f.name.replace(/^\/+/, "");
    if (p) store.set(p, await f.async("blob"));
  }
  __kascZipStores.set(zipId, store);
  return {
    text: await entry.async("text"),
    baseUrl: `kasczip://${zipId}/`,
    name: decodeURIComponent(entry.name.split("/").pop() || ""),
  };
}

// .kasc の実体を読み込む共通入口。.zip(PK シグネチャ)ならブラウザ内で解凍し
// kasczip:// 基準のメンバ参照へ変換する。{text, baseUrl, name} を返す。
// エンジン側が独自に ?kasc= URL を fetch する経路はこの関数を使うと
// ZIP 直読も透過的にサポートされる
export async function readKascSource(kascUrl) {
  const res = await fetchRemoteAuth(kascUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const u8 = new Uint8Array(await res.arrayBuffer());
  if (u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4b) {
    return unpackKascZip(u8, kascUrl);
  }
  return {
    text: new TextDecoder().decode(u8),
    baseUrl: new URL("./", kascUrl).href,
    name: decodeURIComponent(new URL(kascUrl).pathname.split("/").pop() || ""),
  };
}

// projects.json マニフェスト上 external:true のプロジェクトID群。
// 外部プロジェクトの .kasc は /projects/<id>/ 配下をルートとして配信される
// が、ルートを上に出る ".." 参照はサーバーへ "@parent" マーカーで渡す必要が
// ある(ブラウザの URL 正規化で消えてしまうため)。loadKascProject /
// loadKascUrl がマニフェスト読み込み時に更新する
const externalProjectIds = new Set();
// プロジェクト id → ローカルアプリが projects.json で通知した実フォルダ
// (Windows/UNC パス)。QGIS の完全ネイティブ参照が書くプロジェクトルート外への
// 相対パスを /api/local-file へ解決するために使う。ローカルアプリでは
// external だけでなく標準プロジェクトにも dir が通知される
const projectLocalDirs = new Map();

function isLocalFsRootPath(path) {
  const text = String(path || "").trim();
  return /^[a-zA-Z]:[\\/]/.test(text) || text.startsWith("\\\\");
}

// projects.json の external エントリを参照解決テーブルへ登録する。
// loadKascProject/loadKascUrl に加え、独自にマニフェストを読む Cesium も呼ぶ
export function registerExternalProjectEntries(entries) {
  for (const e of entries || []) {
    if (!e || typeof e !== "object" || !e.external) continue;
    const id = e.id || e;
    if (!id) continue;
    if (e.external) externalProjectIds.add(id);
    const dir = typeof e.dir === "string" ? e.dir.trim() : "";
    if (dir && isLocalFsRootPath(dir)) projectLocalDirs.set(id, dir);
  }
}

function relativeFsSegments(rel) {
  let text = String(rel || "");
  try { text = decodeURIComponent(text); } catch (_) { /* percent 形式不正は生文字列のまま */ }
  // decode 後に区切りを正規化する。%5C 形式のバックスラッシュも
  // QGIS が出力する通常の \ 区切りと同じ相対パスとして畳む
  text = text.split(String.fromCharCode(92)).join("/");
  return text.split("/");
}

// 相対参照がプロジェクトルートの外へ出るかを返す。
// "x/../y" のように内部で相殺されるだけの ".." は外参照とみなさない
function relativeReferenceLeavesRoot(rel) {
  const stack = [];
  for (const seg of relativeFsSegments(rel)) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length && stack[stack.length - 1] !== "..") stack.pop();
      else stack.push("..");
    } else {
      stack.push(seg);
    }
  }
  return stack.includes("..");
}

// ローカルファイルシステムの baseDir に rel を結合し、".." を字句解決する。
// ブラウザの URL 解決ではなく OS パスとして扱うため、UNC・ドライブルートを
// 壊さないよう専用に実装している
function joinLocalFsPath(baseDir, rel) {
  const baseText = String(baseDir || "").trim().replace(/\\/g, "/");
  const unc = baseText.startsWith("//");
  const drive = /^[a-zA-Z]:\//.test(baseText);
  const posix = !unc && baseText.startsWith("/");
  if (!unc && !drive && !posix) return null;
  const parts = baseText.split("/").filter(Boolean);
  const rootLen = drive ? 1 : unc ? 2 : 0;
  if ((drive && parts.length < 1) || (unc && parts.length < 2)) return null;
  for (const seg of relativeFsSegments(rel)) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length <= rootLen) return null;
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  const joined = parts.join("/");
  return unc ? `//${joined}` : posix ? `/${joined}` : joined;
}

// ローカルアプリのプロジェクト内相対参照がプロジェクトルート外を指す場合、
// projects.json の実フォルダから OS パスを復元して /api/local-file へ変換する。
// ルート内参照(canvas_data/ 等)は従来通り /projects/<id>/ 配信を使う。
// これにより QGIS 完全ネイティブ参照の深い ../..../data/x.gpkg が、
// サーバー側の外部プロジェクト depth 制限を越えてもローカルアプリ経由で読める
export function resolveExternalLocalFileUrl(url, projectBaseUrl) {
  if (!url || url.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(url)) return null;
  if (!relativeReferenceLeavesRoot(url)) return null;
  const baseText = String(projectBaseUrl || "");
  let base;
  try {
    base = /^[a-z][a-z0-9+.-]*:\/\//i.test(baseText)
      ? new URL(baseText)
      : new URL(baseText || "./", location.href);
  } catch (_) {
    return null;
  }
  if (base.protocol !== "http:" && base.protocol !== "https:") return null;
  const pm = base.pathname.match(/\/projects\/([^/]+)\/?$/);
  if (!pm) return null;
  let id;
  try { id = decodeURIComponent(pm[1]); } catch (_) { id = pm[1]; }
  const dir = projectLocalDirs.get(id);
  if (!dir) return null;
  const absolute = joinLocalFsPath(dir, url);
  return absolute ? localFileApiUrl(absolute) : null;
}

// .kasc 内の参照を絶対 URL へ解決する。
// 相対パスは projectBaseUrl(/projects/<id>/ または ?kasc= 用の絶対URL) 基準。
// `..` はブラウザの URL 正規化で1階層上（共有 canvas_data/ 等）に畳まれる。
// 外部プロジェクトでは `..` を "@parent" マーカーに変換してサーバーへ渡す
// (サーバーが登録フォルダの親を基点に解決する)。
// projectBaseUrl が kasczip://（ZIP 直読）ならメンバを blob: URL へ変換する
export function resolveKascUrl(url, projectBaseUrl) {
  if (!url) return url;
  // cloud:パス はローカルサーバーの rclone 連携(/api/cloud/file)へ解決する。
  // レイヤーURLに「cloud:フォルダ/ファイル.geojson」と書くだけで接続中の
  // クラウドストレージから読める
  if (/^cloud:/i.test(url)) {
    const base = backendBaseUrl();
    const path = url.slice(6).replace(/^\/+/, "");
    return base ? `${base}/api/cloud/file?path=${encodeURIComponent(path)}` : url;
  }
  const localFileUrl = localFileApiUrl(url);
  if (localFileUrl) return localFileUrl;
  if (/^kasczip:/i.test(url)) return resolveKascZipRef(url);
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url; // http/data/blob/localfs 等は素通し
  const base = /^[a-z][a-z0-9+.-]*:\/\//i.test(String(projectBaseUrl || ""))
    ? projectBaseUrl
    : new URL(String(projectBaseUrl || "./"), location.href).href;
  // プロジェクトルート外への相対参照は、ローカルアプリが分かる場合
  // /api/local-file へ直接変換する(深い .. を外部プロジェクト配信へ
  // 通さず、QGIS 原本参照をそのまま読む)
  const externalLocalFileUrl = resolveExternalLocalFileUrl(url, base);
  if (externalLocalFileUrl) return externalLocalFileUrl;
  // 外部プロジェクト(/projects/<external-id>/)ではルートを上に出る ".." を
  // URL 正規化されないよう "@parent" に置き換えてから連結する
  const pm = /^https?:/i.test(base) &&
    new URL(base).pathname.match(/\/projects\/([^/]+)\/?$/);
  if (pm && externalProjectIds.has(decodeURIComponent(pm[1]))) {
    const st = [];
    for (const s of url.split("/")) {
      if (s === "..") {
        if (st.length && st[st.length - 1] !== "..") st.pop();
        else st.push("..");
      } else if (s !== "." && s !== "") {
        st.push(s);
      }
    }
    url = st.map(s => (s === ".." ? "@parent" : s)).join("/");
  }
  return resolveKascZipRef(new URL(url, base).href);
}

// .kasc と同じフォルダの project.json から表示タイトルを取る。
// geo_webview 等が .kasc+canvas_data/ と一緒に出力する {"title": ...} を使い、
// 無ければ null（呼び出し側は .kasc ファイル名へフォールバックする）
export async function fetchKascProjectTitle(baseUrl) {
  try {
    const res = await fetch(resolveKascUrl("project.json", baseUrl), { cache: "no-store" });
    if (!res.ok) return null;
    const title = (await res.json())?.title;
    return typeof title === "string" && title.trim() ? title.trim() : null;
  } catch (_) {
    return null;
  }
}

// .kasc の URL をプロジェクトとして読み込む(?kasc= モード)。
// canvas_data/ 等の相対参照は .kasc のある URL を基準に解決されるため、
// projects/ 構造を持たない任意フォルダを静的配信するだけで動く。
// ?kasc=local はローカルフォルダ直読み(File System Access API):
// ホスト版ページが選択フォルハンドル内の .kasc+canvas_data/ を fetch シムで読む
async function loadKascUrl(kascParam) {
  if (kascParam === "local" || kascParam === "localfs") {
    const { openLocalKascUrl } = await import("./localfs.js");
    kascParam = await openLocalKascUrl();
  } else if (kascParam.startsWith("localfs://")) {
    // 共有URL/再読込で localfs:// が残った場合もフォルダ選択から復帰する
    const lf = await import("./localfs.js");
    await lf.pickProjectDir();
    lf.installFetchShim();
  }
  // URL 内 userinfo(?kasc=https://user:pass@host/…)はリモート認証情報として
  // オリジン単位で登録し、取得・記憶する URL からは取り除く
  const urlCreds = extractUrlCredentials(kascParam);
  if (urlCreds) {
    registerRemoteAuth(urlCreds.origin, urlCreds.auth);
    kascParam = urlCreds.url;
  }
  const kascUrl = new URL(kascParam, location.href).href;
  let res;
  try {
    // 401/403・CORS 遮断時はバックエンドの /api/fetch 経由+認証へ
    // 自動フォールバックする(資格情報はダイアログまたは URL userinfo で供給)
    res = await fetchRemoteAuth(kascUrl);
  } catch (e) {
    if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(kascUrl))
      throw new Error(
        ".kasc を読み込めません(ローカルサーバーへの接続がブラウザにブロックされました)。" +
        "アドレスバー左のサイト設定で「ローカルネットワークアクセス」を許可してください: " + kascUrl);
    throw e;
  }
  if (!res.ok) throw new Error(`.kasc を読み込めません: ${kascUrl} (${res.status})`);
  const u8 = new Uint8Array(await res.arrayBuffer());
  let text;
  let baseUrl;
  let kascName;
  if (u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4b) {
    // ZIP: .kasc+canvas_data/ アーカイブをブラウザ内で解凍する。
    // canvas_data/ 等の参照は kasczip://<id>/<path> → blob: URL で解決される
    const src = await unpackKascZip(u8, kascUrl);
    text = src.text;
    baseUrl = src.baseUrl;
    kascName = src.name;
  } else {
    text = new TextDecoder().decode(u8);
    baseUrl = new URL("./", kascUrl).href;
    kascName = decodeURIComponent(
      new URL(kascUrl).pathname.split("/").pop() || "");
  }
  const title = await fetchKascProjectTitle(baseUrl);
  const name = kascName.replace(/\.kasc$/i, "") || "kasc";
  let manifest = [];
  try {
    const res2 = await fetch(projectsManifestUrl(), { cache: "no-store" });
    if (res2.ok) manifest = await res2.json();
  } catch (_) { /* 静的配信で一覧が無い場合もあり得る */ }
  // ?kasc= モードでは .kasc の祖先 projects.json(群マニフェスト)を
  // データホスト側から読み、同一ホスト上の他プロジェクトも選択肢にする。
  // カタログはデータ側に置き、エンジンはデータを持たない構成のままにする。
  // 兄弟プロジェクトの .kasc URL は rememberedKascUrl 経由で
  // ?project=<id> 選択 → ?kasc= 読み込みへ解決される
  siblingKascUrls.clear();
  if (/^https?:/i.test(kascUrl)) {
    try {
      const manifestUrl = new URL("../projects.json", baseUrl).href;
      const res3 = await fetch(manifestUrl, { cache: "no-store" });
      if (res3.ok) {
        const manifestBase = new URL("./", manifestUrl).href;
        for (const e of await res3.json()) {
          const id = e.id || e;
          const dir = e.dir || id;
          const kascFile = e.kasc || "kasugai_canvas.kasc";
          const url = new URL(`${String(dir).replace(/\/+$/, "")}/${kascFile}`, manifestBase).href;
          siblingKascUrls.set(id, url);
          try { localStorage.setItem(`kasc:lastProjectUrl:${id}`, url); } catch (_) {}
          if (!manifest.some(m => (m.id || m) === id)) {
            manifest.push({
              id, title: e.title || id,
              dir: new URL(`${String(dir).replace(/\/+$/, "")}/`, manifestBase).href,
              external: true,
            });
          }
        }
      }
    } catch (_) { /* データホストに群マニフェストが無ければ従来通り */ }
  }
  // 選択中プロジェクトとして一覧へ表示できるよう先頭に仮エントリを足す
  if (!manifest.some(e => (e.id || e) === name)) {
    manifest.unshift({ id: name, title: title || name, external: true });
  }
  registerExternalProjectEntries(manifest);
  // id がファイル名由来の仮名のため、?project=<name> へのURL生成・再選択・
  // 共有URLから復帰できるよう .kasc の URL を記憶しておく
  try {
    lastKascUrl = kascUrl;
    lastKascName = name;
    localStorage.setItem(`kasc:lastProjectUrl:${name}`, kascUrl);
  } catch (e) {}
  return { id: name, title: title || name, manifest, baseUrl, doc: parseKasc(text), raw: text, kascUrl };
}

// ?kasc= で読んだ直近の .kasc URL とファイル名由来の仮 id。
// ?project=<name> 形式のURL（共有・仮エントリ再選択）を ?kasc= へ復元する
let lastKascUrl = null;
let lastKascName = null;
// ?kasc= 祖先 projects.json(群マニフェスト)由来の兄弟プロジェクト
// id → 解決済み .kasc URL。loadKascUrl のたびに読み替わる
const siblingKascUrls = new Map();
export function rememberedKascUrl(name) {
  if (lastKascName === name && lastKascUrl) return lastKascUrl;
  if (siblingKascUrls.has(name)) return siblingKascUrls.get(name);
  try { return localStorage.getItem(`kasc:lastProjectUrl:${name}`); } catch (e) { return null; }
}

// プロジェクト一覧と .kasc を読み込む。
// 優先順位: 明示引数 > ?kasc=<url> > ?project=<id> > マニフェスト先頭(default)
export async function loadKascProject(projectId) {
  // projects/ の向き先（同一オリジン or ローカルアプリ）を決めるため、
  // バックエンド検出を先に確定する（検出 Promise はモジュール内で共有済み）
  await detectBackend();
  const params = new URLSearchParams(location.search);
  const kascParam = params.get("kasc");
  if (kascParam && !projectId) return loadKascUrl(kascParam);

  let manifest = [];
  try {
    const res = await fetch(projectsManifestUrl(), { cache: "no-store" });
    if (res.ok) manifest = await res.json();
  } catch (_) {
    // 検出済みローカルアプリが停止・遮断されている場合は配信元側の
    // マニフェストへ切り替える（以後の projectsBaseUrl 等も hosted 側を指す）
    if (backendBaseUrl()) {
      markBackendUnreachable();
      try {
        const res = await fetch(projectsManifestUrl(), { cache: "no-store" });
        if (res.ok) manifest = await res.json();
      } catch (_) { /* 静的配信で一覧が無い場合もあり得る */ }
    }
  }

  registerExternalProjectEntries(manifest);
  const requested = projectId || params.get("project");
  const id = requested || (manifest[0] && (manifest[0].id || manifest[0])) || "default";
  let baseUrl = projectsBaseUrl(id);
  let res = await fetch(`${baseUrl}kasugai_canvas.kasc`, { cache: "no-store" }).catch(() => null);
  if ((!res || !res.ok) && backendBaseUrl()) {
    // 配信元にのみ存在するプロジェクトをローカルアプリへ向けて失敗した
    // 場合や、検出時は応答したローカルアプリが取得時点で停止・遮断されて
    // いる場合（ネットワークエラー）は、配信元側でも探す
    // （CDN 専用プロジェクトの直リンク対策＋死んだバックエンドの救済）
    if (!res) markBackendUnreachable();
    const fallback = hostedProjectsBaseUrl(id);
    const res2 = await fetch(`${fallback}kasugai_canvas.kasc`, { cache: "no-store" }).catch(() => null);
    if (res2?.ok) {
      baseUrl = fallback;
      res = res2;
    }
  }
  if ((!res || !res.ok) && requested) {
    // id が .kasc ファイル名由来の仮名（?project=<ファイル名> の共有URLや
    // ?kasc= 仮エントリの再選択）だった場合、記憶した .kasc URL から復元する
    const saved = rememberedKascUrl(requested);
    if (saved) return loadKascUrl(saved);
  }
  if (!res || !res.ok) throw new Error(`.kasc を読み込めません: ${baseUrl}kasugai_canvas.kasc (${res ? res.status : "ネットワークエラー"})`);
  const text = await res.text();
  return { id, manifest, baseUrl, doc: parseKasc(text), raw: text };
}

// wms: 行 → WMS GetMap タイル URL テンプレートを組み立てる。
// url が既に BBOX=/{bbox…} を含む完全テンプレートならそのまま返す。
// bboxToken には呼び出し側エンジンのプレースホルダを渡す:
//   MapLibre raster: "{bbox-epsg-3857}"
//   Cesium UrlTemplateImageryProvider:
//     "{westProjected},{southProjected},{eastProjected},{northProjected}"
// opts: layers/styles/format/transparent/version(既定1.1.1)/tilesize(既定256)
// version が 1.3.x の場合は CRS=、それ以外は SRS= パラメータを使う。
// 追加の拡張パラメータ(theme= 等)は url 側に ?key=value で付ければ
// 標準パラメータと & で連結される
export function buildWmsTileTemplate(url, opts = {}, bboxToken = "{bbox-epsg-3857}") {
  if (!url) return url;
  if (/[?&]bbox=/i.test(url) || /\{bbox/i.test(url)) return url;
  const version = String(opts.version || "1.1.1").trim();
  const srsKey = /^1\.3/.test(version) ? "CRS" : "SRS";
  const transparent = /^(false|0|off)$/i.test(String(opts.transparent ?? "true")) ? "FALSE" : "TRUE";
  const size = Number(opts.tilesize || opts.tileSize) || 256;
  const params = [
    "SERVICE=WMS",
    "VERSION=" + encodeURIComponent(version),
    "REQUEST=GetMap",
    "LAYERS=" + encodeURIComponent(opts.layers ?? ""),
    "STYLES=" + encodeURIComponent(opts.styles ?? ""),
    "FORMAT=" + encodeURIComponent(opts.format || "image/png"),
    "TRANSPARENT=" + transparent,
    srsKey + "=EPSG:3857",
    "BBOX=" + bboxToken,
    "WIDTH=" + size,
    "HEIGHT=" + size,
  ];
  // WMS 仕様の任意パラメータをパススルーする(engine-wms 監査)。
  //   bgcolor=   → BGCOLOR(0xRRGGBB 形式。transparent=FALSE 時の背景)
  //   time=      → TIME(ISO8601。wms: 行はラスタのためベクター行の
  //                time=(属性フィールド指定)と衝突しない)
  //   elevation= → ELEVATION
  if (opts.bgcolor) params.push("BGCOLOR=" + encodeURIComponent(String(opts.bgcolor)));
  if (opts.time) params.push("TIME=" + encodeURIComponent(String(opts.time)));
  if (opts.elevation) params.push("ELEVATION=" + encodeURIComponent(String(opts.elevation)));
  if (opts.exceptions) params.push("EXCEPTIONS=" + encodeURIComponent(String(opts.exceptions)));
  const sld = opts.sld ? String(opts.sld) : "";
  const sldBody = opts.sld_body || opts.sldbody || "";
  if (sld) params.push("SLD=" + encodeURIComponent(sld));
  if (sldBody) params.push("SLD_BODY=" + encodeURIComponent(String(sldBody)));
  // WMS 拡張次元 dim_<name>= → DIM_<NAME>(time/elevation 以外のサーバ固有次元)
  for (const [k, v] of Object.entries(opts)) {
    if (!/^dim_[a-z0-9_]+$/i.test(k) || v === undefined || v === null || v === "") continue;
    params.push("DIM_" + k.slice(4).toUpperCase() + "=" + encodeURIComponent(String(v)));
  }
  const sep = /[?&]$/.test(url) ? "" : (url.includes("?") ? "&" : "?");
  return url + sep + params.join("&");
}

// wms: 行 → GetLegendGraphic URL を組み立てる(SLD 仕様 1.1.0/06-121r9)。
// layer/style は単一レイヤ名。FORMAT は多くのサーバで必須のため常に付ける。
export function buildWmsLegendGraphicUrl(url, opts = {}, layer, style) {
  if (!url || !layer) return null;
  const version = String(opts.version || "1.1.1").trim();
  const params = [
    "SERVICE=WMS",
    "VERSION=" + encodeURIComponent(version),
    "REQUEST=GetLegendGraphic",
    "LAYER=" + encodeURIComponent(layer),
    "FORMAT=" + encodeURIComponent(opts.legendformat || "image/png"),
    "TRANSPARENT=TRUE",
  ];
  if (style) params.push("STYLE=" + encodeURIComponent(style));
  if (opts.sld) params.push("SLD=" + encodeURIComponent(String(opts.sld)));
  const sldBody = opts.sld_body || opts.sldbody || "";
  if (sldBody) params.push("SLD_BODY=" + encodeURIComponent(String(sldBody)));
  if (opts.exceptions) params.push("EXCEPTIONS=" + encodeURIComponent(String(opts.exceptions)));
  return url + (url.includes("?") ? "&" : "?") + params.join("&");
}

// wms: 行レイヤから凡例タブ用の画像エントリ [{title, url}] を作る。
// LAYERS がカンマ区切り複数の場合はレイヤ毎に1件ずつ出す
// (GetLegendGraphic の LAYER は単一指定のため)。
// styles= もカンマ区切りで LAYERS と index 対応する(WMS 仕様の対称ルール)。
// baseUrl を渡すと相対 URL を解決する。
export function wmsLegendEntries(item, baseUrl) {
  // 標準形(item.type==="wms"+opts)のほか、cesium 形(type:"tile"/ogcType:"wms"
  // +wmsInfo 保持)も受け付ける
  const wi = item?.wmsInfo || null;
  if (!item || (item.type !== "wms" && item.ogcType !== "wms" && !wi)) return [];
  const opts = item.opts || {};
  const layersRaw = wi ? wi.layers : (opts.layers ?? "");
  const layerNames = String(layersRaw).split(",").map(s => s.trim()).filter(Boolean);
  if (!layerNames.length) return [];
  const effOpts = wi ? { ...opts, version: wi.version || opts.version } : opts;
  const styleNames = String(wi ? (wi.styles || "") : (opts.styles ?? "")).split(",").map(s => s.trim());
  // wmsInfo 保持形は url が既にタイルテンプレートへ正規化済みのため
  // 元エンドポイント(wmsInfo.url)を使う
  const rawUrl = wi ? wi.url : item.url;
  const url = baseUrl ? resolveKascUrl(rawUrl, baseUrl) : rawUrl;
  const single = layerNames.length === 1;
  const useProxy = kascOptOn(item.proxy ?? opts.proxy);
  const out = [];
  layerNames.forEach((ln, i) => {
    const lg = buildWmsLegendGraphicUrl(url, effOpts, ln, styleNames[i] || "");
    if (!lg) return;
    out.push({ title: single ? (item.title || ln) : `${item.title || ln} (${ln})`, url: fetchProxyGetUrl(lg, useProxy) });
  });
  return out;
}

// wmts: 行 → {z}/{x}/{y} タイル URL テンプレートへ正規化する。
// - URL に {z}/{x}/{y} を含む: そのまま(XYZ テンプレートとして扱う)
// - {TileMatrix}/{TileRow}/{TileCol} を含む RESTful テンプレート:
//   {z}/{y}/{x} へ置換し、{TileMatrixSet}/{Style}/{Format} は opts で埋める
// - それ以外: KVP GetTile エンドポイントとして標準クエリを構築する
//   (opts: layer=/style=/tilematrixset= 既定 EPSG:3857/format=/matrixprefix=)
export function buildWmtsTileTemplate(url, opts = {}) {
  if (!url) return url;
  if (/\{z\}/.test(url) && /\{x\}/.test(url) && /\{y\}/.test(url)) return url;
  if (/\{TileMatrix\}/.test(url) || /\{TileRow\}/.test(url) || /\{TileCol\}/.test(url)) {
    const tms = opts.tilematrixset || opts.matrixset || "EPSG:3857";
    const style = opts.style || "default";
    const fmt = String(opts.format || "png").split("/").pop();
    // matrixprefix= は RESTful でも {TileMatrix} の直前へ埋め込む
    // (行列名が "EPSG:3857:0" 形式の TMS 向け。{z} には数値のみ入る)
    const prefix = opts.matrixprefix || "";
    let out = url
      .replace(/\{TileMatrixSet\}/g, encodeURIComponent(tms))
      .replace(/\{Style\}/g, encodeURIComponent(style))
      .replace(/\{Format\}/g, fmt)
      .replace(/\{TileMatrix\}/g, encodeURIComponent(prefix) + "{z}")
      .replace(/\{TileRow\}/g, "{y}")
      .replace(/\{TileCol\}/g, "{x}");
    // dim_<name>= で追加次元(Dimension)を RESTful テンプレートの
    // {name} プレースホルダへ埋め込む(大小文字不問)
    for (const [name, value] of wmtsDimensionEntries(opts)) {
      out = out.replace(new RegExp("\\{" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\}", "gi"), encodeURIComponent(value));
    }
    return out;
  }
  const layer = opts.layer ?? "";
  const style = opts.style || "default";
  const tms = opts.tilematrixset || opts.matrixset || "EPSG:3857";
  const format = opts.format || "image/png";
  const prefix = opts.matrixprefix || "";
  const params = [
    "SERVICE=WMTS",
    "REQUEST=GetTile",
    "VERSION=1.0.0",
    "LAYER=" + encodeURIComponent(layer),
    "STYLE=" + encodeURIComponent(style),
    "TILEMATRIXSET=" + encodeURIComponent(tms),
    "FORMAT=" + encodeURIComponent(format),
    "TILEMATRIX=" + encodeURIComponent(prefix) + "{z}",
    "TILEROW={y}",
    "TILECOL={x}",
  ];
  // dim_<name>= で追加次元(Dimension パラメータ。KVP では大文字キー)を
  // クエリへ追加する。例: dim_time=2024-01-01 → TIME=2024-01-01
  for (const [name, value] of wmtsDimensionEntries(opts)) {
    params.push(encodeURIComponent(name.toUpperCase()) + "=" + encodeURIComponent(value));
  }
  return url + (url.includes("?") ? "&" : "?") + params.join("&");
}

// opts から dim_<name>=value の追加次元(WMTS Dimension)を抽出する。
// 戻り値は [[name, value], …]（name は dim_ 以降・大小文字不問で扱う）
export function wmtsDimensionEntries(opts = {}) {
  const out = [];
  for (const key of Object.keys(opts || {})) {
    const m = /^dim_(.+)$/i.exec(key);
    if (!m) continue;
    const value = opts[key];
    if (value == null || value === "") continue;
    out.push([m[1], String(value)]);
  }
  return out;
}

// GeoJSON の範囲 {west,south,east,north} を返す（空なら null）
export function geojsonExtent(geojson) {
  let env = null;
  const visit = coords => {
    if (typeof coords?.[0] === "number") {
      const [x, y] = coords;
      if (!env) env = { west: x, south: y, east: x, north: y };
      else { env.west = Math.min(env.west, x); env.south = Math.min(env.south, y); env.east = Math.max(env.east, x); env.north = Math.max(env.north, y); }
      return;
    }
    if (Array.isArray(coords)) coords.forEach(visit);
  };
  for (const f of geojson?.features || []) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === "GeometryCollection") (g.geometries || []).forEach(x => visit(x.coordinates));
    else visit(g.coordinates);
  }
  return env;
}

// .kasc の出典(attr)に含まれるHTMLを許可リストでサニタイズする。
// <a>/<img>/装飾タグのみ残し、URLスキームを検証する（Cesium 版と同規則）
const ATTR_TAGS = new Set(["a", "b", "strong", "i", "em", "u", "sub", "sup", "br", "span", "small", "img"]);
const ATTR_DROP = new Set(["script", "style", "iframe", "object", "embed", "template"]);
function isSafeAttrUrl(url) {
  return /^https?:/i.test(url) || !/^[a-z][a-z0-9+.-]*:/i.test(url);
}
export function sanitizeAttributionFragment(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const clean = parent => {
    const fragment = document.createDocumentFragment();
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        fragment.append(document.createTextNode(child.textContent));
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName.toLowerCase();
        if (ATTR_DROP.has(tag)) continue;
        if (!ATTR_TAGS.has(tag)) {
          fragment.append(clean(child));
          continue;
        }
        const el = document.createElement(tag);
        if (tag === "a") {
          const href = (child.getAttribute("href") || "").trim();
          if (isSafeAttrUrl(href)) {
            el.setAttribute("href", href);
            el.setAttribute("target", "_blank");
            el.setAttribute("rel", "noopener noreferrer");
          }
        } else if (tag === "img") {
          const src = (child.getAttribute("src") || "").trim();
          if (isSafeAttrUrl(src)) el.setAttribute("src", src);
          const alt = child.getAttribute("alt");
          if (alt) el.setAttribute("alt", alt);
        }
        const title = child.getAttribute("title");
        if (title) el.setAttribute("title", title);
        el.append(clean(child));
        fragment.append(el);
      }
    }
    return fragment;
  };
  return clean(doc.body);
}

// 行の出典表記を取り出す（出典スロット or attr=/attribution= オプション）
export function layerAttribution(item) {
  return String(item?.attr || item?.opts?.attr || item?.opts?.attribution || "").trim();
}

// ---- info: 行の外部HTML埋め込み（情報タブ） ----
// info: <URL> で指定した HTML 文書を fetch・サニタイズして情報タブへ埋め込む。
// Cesium 版 loadInfoContent と同じ規則を全エンジンで共有する。
// 中身ごと捨てる要素（script のコード文字列や外部リソース読込・フォーム送信を防ぐ）
const INFO_DROP_SELECTOR = "script, iframe, object, embed, form, link, style";
// info HTML 内の相対参照を info 文書の URL 基準で絶対化する属性
const INFO_RESOURCE_ATTRS = new Set(["src", "href", "poster", "background"]);

// 情報HTML内のサブタブ（.tab-button と .tab-content の組）を配線する。
// 対象が無ければ何もしない。Cesium 版 setupInfoTabs と同じ規則
export function setupKascInfoTabs(content) {
  const buttons = [...content.querySelectorAll(".tab-button")];
  const panels = [...content.querySelectorAll(".tab-content")];
  if (!buttons.length || !panels.length) return;
  const activate = index => {
    buttons.forEach((button, i) => button.classList.toggle("active", i === index));
    panels.forEach((panel, i) => {
      panel.classList.toggle("active", i === index);
      panel.hidden = i !== index;
    });
  };
  buttons.forEach((button, index) => button.addEventListener("click", () => activate(index)));
  activate(Math.max(0, buttons.findIndex(button => button.classList.contains("active"))));
}

// 取得済みの info HTML をサニタイズして container へ埋め込む。
// docUrl は info 文書自身の URL（相対 img/href の解決基準。不明なら null 可）
export function embedKascInfoHtml(container, html, docUrl = null) {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.querySelectorAll(INFO_DROP_SELECTOR).forEach(node => node.remove());
  parsed.querySelectorAll("*").forEach(node => {
    [...node.attributes].forEach(attribute => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value || "";
      if (/^on/i.test(name) || /javascript:/i.test(value)) {
        node.removeAttribute(attribute.name);
        return;
      }
      // 相対参照は .kasc ではなく info 文書の URL を基準に解決する。
      // #fragment は同一文書内アンカーとして残す
      if (docUrl && INFO_RESOURCE_ATTRS.has(name) && value && !value.startsWith("#") &&
          !/^[a-z][a-z0-9+.-]*:/i.test(value)) {
        try { node.setAttribute(attribute.name, new URL(value, docUrl).href); } catch (_) { /* 不正URLはそのまま */ }
      }
    });
    // パネル内リンクでアプリ自体を遷移させない（target 未指定は新規タブへ）
    if (node.tagName === "A" && !node.getAttribute("target")) {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
  });
  container.replaceChildren(...[...parsed.body.childNodes].map(node => document.importNode(node, true)));
  setupKascInfoTabs(container);
}

// container ごとの読み込みシーケンス。プロジェクト切替等で遅れて届いた
// fetch 結果が新しい内容を上書きしないよう、古い応答を破棄する
const infoLoadSeq = new WeakMap();

// 情報タブを空にし、飛行中の読み込みを無効化する（.kasc 適用時のリセット用）
export function clearKascInfoContent(container) {
  if (!container) return;
  infoLoadSeq.set(container, (infoLoadSeq.get(container) || 0) + 1);
  container.replaceChildren();
}

// info: 行の値（URL または `<` で始まるインラインHTML）を情報タブへ読み込む。
// errorText は失敗時の表示文字列を返す関数（i18n 済みの文言を渡す用）
export async function loadKascInfoContent(container, spec, projectBaseUrl, { errorText } = {}) {
  if (!container) return;
  const seq = (infoLoadSeq.get(container) || 0) + 1;
  infoLoadSeq.set(container, seq);
  container.replaceChildren();
  const value = String(spec || "").trim();
  if (!value) return;
  // インライン HTML（`<` 始まり）は fetch せず直接埋め込む
  if (value.startsWith("<")) {
    embedKascInfoHtml(container, value, null);
    return;
  }
  const url = resolveKascUrl(value, projectBaseUrl);
  try {
    const response = await fetch(url, { mode: "cors" });
    if (!response.ok) throw new Error(await response.text());
    const html = await response.text();
    if (infoLoadSeq.get(container) !== seq) return;
    embedKascInfoHtml(container, html, url);
  } catch (error) {
    if (infoLoadSeq.get(container) !== seq) return;
    const message = error instanceof Error ? error.message : String(error);
    container.textContent = typeof errorText === "function"
      ? errorText(message)
      : `情報を読み込めませんでした: ${message}`;
  }
}

// .kasc タイトルを グループ/末端名 に分解する（"A/B/C" → グループ "A / B"・末端 "C"。
// 区切りが二重 "//"・"\\" の場合は排他グループ。Cesium 版 parseLayerTitle と同じ規則）
export function splitKascTitle(title) {
  const raw = String(title || "");
  const parts = raw.split(/[\\/]/).map(s => s.trim()).filter(Boolean);
  return {
    title: parts.at(-1) || raw,
    group: parts.slice(0, -1).join(" / "),
    exclusiveGroup: /[\\/]{2}/.test(raw),
  };
}

// "グループ/名前" タイトルの候補群を <select> へ追加する。
// タイトルにグループを含む項目は同名 <optgroup> へ集約し、
// グループ無しの項目はトップレベルの <option> のまま並べる
// （ベースマップ選択のグループ化表示用）。optgroup は初出位置に
// 挿入され、メンバーは元の並び順を保つ。
// makeOption(item, leafTitle, index) が <option> 要素を返す。
export function appendGroupedTitleOptions(select, items, makeOption) {
  const groups = new Map();
  items.forEach((item, index) => {
    const { group, title } = splitKascTitle(item?.title || "");
    const opt = makeOption(item, title, index);
    if (!opt) return;
    if (!group) { select.append(opt); return; }
    if (!groups.has(group)) {
      const og = document.createElement("optgroup");
      og.label = group;
      groups.set(group, og);
      select.append(og);
    }
    groups.get(group).append(opt);
  });
}

// select 単位の折りたたみ状態(WeakMap で再描画・プロジェクト切替後も保持)
const _basemapListState = new WeakMap();

// <select>(optgroup 対応)をミラーする折りたたみ可能なリスト UI
// (.basemap-list) を select の親内へ同期描画する。
// - optgroup がある場合はグループ見出し(▸/▾で折りたたみ)付き、無い場合は
//   フラットな項目リストとして描画する(いずれも select は隠す)。
//   グループは初期状態で閉じ(expanded に含まれるもののみ展開)。
//   先頭の「すべて展開」「すべて閉じる」ボタンで一括操作できる
// - 項目クリックは select.value 更新 + change 発火なので、
//   既存の select.onchange ハンドラ・AI 制御がそのまま動く
// - labels.expandAll / labels.collapseAll でボタン文言を上書きできる
export function syncBasemapList(select, labels) {
  if (!select?.parentElement) return null;
  const container = select.parentElement;
  let list = container.querySelector(".basemap-list");
  select.hidden = true;
  if (!list) {
    list = document.createElement("div");
    list.className = "basemap-list";
    select.after(list);
  }
  let st = _basemapListState.get(select);
  if (!st) {
    // 初期表示は選択中の1レイヤのみを示す畳み状態(open=false)に統一し、
    // クリックで一覧を展開する
    st = { expanded: new Set(), open: false, changeBound: false };
    _basemapListState.set(select, st);
  }
  if (!st.changeBound) {
    // select 側からの変更(AI/プログラム操作)にも選択ハイライトを追従
    select.addEventListener("change", () => {
      list.querySelectorAll(".basemap-item").forEach(el =>
        el.classList.toggle("selected", el.dataset.value === select.value));
    });
    st.changeBound = true;
  }
  list.replaceChildren();
  if (!st.open) {
    // 選択後の畳み状態: 現在値だけを1行表示し、クリックで一覧を再展開
    const cur = document.createElement("div");
    cur.className = "basemap-item selected basemap-current";
    const selOpt = [...select.options].find(o => o.value === select.value)
      || select.selectedOptions?.[0];
    const og = selOpt?.parentElement;
    const tg = document.createElement("span");
    tg.className = "basemap-group-toggle";
    tg.textContent = "▸";
    cur.append(tg, document.createTextNode(
      og?.tagName === "OPTGROUP"
        ? og.label + "/" + selOpt.textContent
        : (selOpt?.textContent || "")));
    cur.addEventListener("click", () => {
      st.open = true;
      syncBasemapList(select, labels);
    });
    list.append(cur);
    return list;
  }
  const groupNames = [...select.querySelectorAll("optgroup")]
    .map(o => o.label);
  {
    const tools = document.createElement("div");
    tools.className = "basemap-list-tools";
    const expand = document.createElement("button");
    expand.type = "button";
    expand.className = "basemap-tool";
    expand.textContent = labels?.expandAll || "すべて展開";
    expand.addEventListener("click", () => {
      groupNames.forEach(g => st.expanded.add(g));
      syncBasemapList(select, labels);
    });
    const collapse = document.createElement("button");
    collapse.type = "button";
    collapse.className = "basemap-tool";
    collapse.textContent = labels?.collapseAll || "すべて閉じる";
    collapse.addEventListener("click", () => {
      st.expanded.clear();
      syncBasemapList(select, labels);
    });
    tools.append(expand, collapse);
    list.append(tools);
  }
  const makeItem = opt => {
    const row = document.createElement("div");
    row.className = "basemap-item" + (opt.selected ? " selected" : "");
    row.dataset.value = opt.value;
    row.textContent = opt.textContent;
    row.addEventListener("click", () => {
      select.value = opt.value;
      select.dispatchEvent(new Event("change"));
      // 選択後は従来の select と同様、現在値のみ表示する状態へ畳む
      st.open = false;
      syncBasemapList(select, labels);
    });
    return row;
  };
  for (const el of select.children) {
    if (el.tagName === "OPTGROUP") {
      const gname = el.label;
      const collapsed = !st.expanded.has(gname);
      const head = document.createElement("div");
      head.className = "basemap-group-head";
      const toggle = document.createElement("span");
      toggle.className = "basemap-group-toggle";
      toggle.textContent = collapsed ? "▸" : "▾";
      head.append(toggle, document.createTextNode(gname));
      const items = document.createElement("div");
      items.className = "basemap-group-items";
      items.hidden = collapsed;
      for (const opt of el.children) items.append(makeItem(opt));
      head.addEventListener("click", () => {
        if (st.expanded.has(gname)) st.expanded.delete(gname);
        else st.expanded.add(gname);
        syncBasemapList(select, labels);
      });
      list.append(head, items);
    } else if (el.tagName === "OPTION") {
      list.append(makeItem(el));
    }
  }
  return list;
}

// カメラ高さ(m) → Web メルカトルズームの近似変換
// m/px ≈ height * 2 / 256（視野角45°・画面高512px相当の近似）
export function camToZoom(cam) {
  const lat = Math.max(-80, Math.min(80, cam.latitude || 0));
  const h = Math.max(10, cam.height || 3000);
  const zoom = Math.log2((156543.03392 * Math.cos(lat * Math.PI / 180)) / (h * 2 / 256));
  return Math.max(2, Math.min(20, zoom));
}

// Web メルカトルズーム → カメラ高さ(m) の逆変換（camToZoom の逆。URL への height 併記用）
export function zoomToCamHeight(latitude, zoom) {
  const lat = Math.max(-80, Math.min(80, latitude || 0));
  return 156543.03392 * Math.cos(lat * Math.PI / 180) * 128 / Math.pow(2, zoom);
}

// 実ビューポートを考慮した高度⇄ズーム変換。
// camToZoom/zoomToCamHeight は固定近似（画面512px・視野角45°相当）だが、実際の
// 見え方は垂直FOVとキャンバス高で決まる。3Dエンジン(Cesium)で他エンジンと
// スケールを揃えるため、実値で相互変換する版。傾斜時は直下換算の近似。
// 直下視カメラの可視縦範囲(m)を球体幾何で求める。
// 高度 h・半角 FOV θ の視線が球面と交わる中心角 α:
//   sin(α+θ) = (1+h/R)·sinθ  →  α = asin((1+h/R)·sinθ) − θ
// FOV 端が地平線を超える場合は可視キャップ α_h = acos(R/(R+h)) に制限。
// 低高度では α ≈ h·tanθ/R となり平面近似 E=2h·tanθ と一致する
const EARTH_R_M = 6371008.8; // 地球平均半径(m)

// ルール: pitch はスケール(zoom 換算)・回転(heading)には使わず、
// 座標計算（カメラ位置 → 視線の地面交点）にのみ使う。
// 正典 lat/lon はカメラ位置。pitch=-90 以外ではカメラは heading 方向に傾いているため、
// 2D 表示の中心は「視線が地面と交わる点」= カメラ位置から heading 方向へ
// 地表距離 d = h·tan(pitch+90°) 進んだ点（大圏目的地計算）になる。
// pitch>=0（地平線以上を向く）では地面交点を定義できないため入力座標をそのまま返す。
export function groundCenterFromCam(cam) {
  const lat = cam?.latitude, lon = cam?.longitude;
  const pitch = Number.isFinite(cam?.pitch) ? cam.pitch : -90;
  const h = Number.isFinite(cam?.height) ? cam.height : 0;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || pitch <= -90 || pitch >= 0 || h <= 0) {
    return { latitude: lat, longitude: lon };
  }
  const d = h * Math.tan((pitch + 90) * Math.PI / 180);
  const brng = (Number.isFinite(cam?.heading) ? cam.heading : 0) * Math.PI / 180;
  const delta = d / EARTH_R_M;
  const phi1 = lat * Math.PI / 180, lam1 = lon * Math.PI / 180;
  const phi2 = Math.asin(Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(brng));
  const lam2 = lam1 + Math.atan2(
    Math.sin(brng) * Math.sin(delta) * Math.cos(phi1),
    Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2));
  return { latitude: phi2 * 180 / Math.PI, longitude: lam2 * 180 / Math.PI };
}

// groundCenterFromCam の逆変換: 地面注視点 + 正典姿勢 + 視線距離 → 正典カメラ位置。
// 傾斜 θ = pitch+90 に対し、視線距離 s のカメラは地面から鉛直高 h = s·cosθ に
// あり、注視点から heading 逆方向へ d = s·sinθ だけ後退した位置にある
// （注視点中心で傾く MapLibre のようなエンジンの正典書き出し用）。
// pitch=-90（直下）なら θ=0 で入力そのまま。
export function camFromGroundCenter(ground, pitchDeg, headingDeg, slantHeight) {
  const lat = ground?.latitude, lon = ground?.longitude;
  const s = Math.max(1, slantHeight || 0);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { latitude: lat, longitude: lon, height: s };
  }
  const th = Math.max(0, Math.min(89.9, (Number.isFinite(pitchDeg) ? pitchDeg : -90) + 90)) * Math.PI / 180;
  const sinT = Math.sin(th), cosT = Math.cos(th);
  if (sinT < 1e-6) return { latitude: lat, longitude: lon, height: s };
  const d = s * sinT;
  const brng = ((Number.isFinite(headingDeg) ? headingDeg : 0) + 180) * Math.PI / 180;
  const delta = d / EARTH_R_M;
  const phi1 = lat * Math.PI / 180, lam1 = lon * Math.PI / 180;
  const phi2 = Math.asin(Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(brng));
  const lam2 = lam1 + Math.atan2(
    Math.sin(brng) * Math.sin(delta) * Math.cos(phi1),
    Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2));
  return { latitude: phi2 * 180 / Math.PI, longitude: lam2 * 180 / Math.PI, height: s * cosT };
}

export function nadirVisibleExtent(height, fovYDeg = 60) {
  const h = Math.max(1, height || 0);
  const th = fovYDeg * Math.PI / 360;
  const x = (1 + h / EARTH_R_M) * Math.sin(th);
  const alpha = x >= 1 ? Math.acos(EARTH_R_M / (EARTH_R_M + h)) : Math.asin(x) - th;
  return 2 * alpha * EARTH_R_M;
}

export function camToZoomView(cam, viewportHeightPx = 512, fovYDeg = 60) {
  const lat = Math.max(-80, Math.min(80, cam.latitude || 0));
  const vh = Math.max(1, viewportHeightPx || 512);
  const mpp = nadirVisibleExtent(cam.height || 3000, fovYDeg) / vh;
  const zoom = Math.log2((156543.03392 * Math.cos(lat * Math.PI / 180)) / mpp);
  return Math.max(2, Math.min(20, zoom));
}

export function zoomToCamHeightView(latitude, zoom, viewportHeightPx = 512, fovYDeg = 60) {
  const lat = Math.max(-80, Math.min(80, latitude || 0));
  const vh = Math.max(1, viewportHeightPx || 512);
  const mpp = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, zoom);
  // 逆変換: 弧範囲 E = mpp·vh → α = E/2R → h = R·(sin(α+θ)/sinθ − 1)
  const alpha = (mpp * vh) / (2 * EARTH_R_M);
  const th = fovYDeg * Math.PI / 360;
  return EARTH_R_M * (Math.sin(alpha + th) / Math.sin(th) - 1);
}

// 正典 height ⇄ 表示ズームのエンジン別換算（真俯瞰・直下視を前提）。
// Cesium の PerspectiveFrustum.fov は「水平 FOV」で既定 60°（垂直 FOV は
// アスペクト比依存・16:9 で約36°）。高さ h の直下カメラが見る横方向範囲
// E_h を球体幾何で求め、各エンジンは自分の実キャンバス「幅」(px) で割って
// 表示ズームへ換算する（メルカトルは正方ピクセルなので幅換算で縦も一致）。
// これにより同じ height を開いた全エンジンが同じ地面範囲を表示する。
export const CANONICAL_FOV_DEG = 60;

// 正典 height(m) → 表示ズーム(256px 基準)。canvasW はそのエンジンの実キャンバス幅
export function heightToViewZoom(latitude, height, canvasW) {
  return camToZoomView({ latitude, height }, canvasW, CANONICAL_FOV_DEG);
}

// 表示ズーム(256px 基準) → 正典 height(m)。canvasW はそのエンジンの実キャンバス幅
export function viewZoomToHeight(latitude, zoom, canvasW) {
  return zoomToCamHeightView(latitude, zoom, canvasW, CANONICAL_FOV_DEG);
}

// ---- bookmark: 行（QGIS ブックマークエクスポート XML → カメラプリセット） ----

// qgis_bookmarks XML の sr_id は QGIS 内部 srsid で EPSG とは一致しない。
// この機能で出力する XML は EPSG:4326(srsid=3452) に正規化済みが前提。
// 外部でエクスポートされた XML 用に 3857 と値の大きさによる推定も用意する
const QGIS_SRSID_4326 = 3452;
const QGIS_SRSID_3857 = 3857;
const WEBMERC_R = 6378137;
const mercatorToLon = x => x / WEBMERC_R * 180 / Math.PI;
const mercatorToLat = y => (2 * Math.atan(Math.exp(y / WEBMERC_R)) - Math.PI / 2) * 180 / Math.PI;

// qgis_bookmarks 形式の XML テキスト → [{name, group, xmin..ymax, rotation, srid}]
export function parseQgisBookmarksXml(text) {
  const dom = new DOMParser().parseFromString(String(text || ""), "text/xml");
  if (!dom || dom.querySelector("parsererror")) return [];
  const out = [];
  for (const el of dom.querySelectorAll("bookmark")) {
    const tag = name => (el.getElementsByTagName(name)[0]?.textContent ?? "").trim();
    const [xmin, ymin, xmax, ymax] = ["xmin", "ymin", "xmax", "ymax"].map(t => Number(tag(t)));
    if (![xmin, ymin, xmax, ymax].every(Number.isFinite)) continue;
    out.push({
      name: tag("name"),
      group: tag("project"), // エクスポートXMLでは project 要素にグループ名が入る
      xmin, ymin, xmax, ymax,
      rotation: Number(tag("rotation")) || 0,
      srid: Number(tag("sr_id")) || 0,
    });
  }
  return out;
}

// ブックマーク矩形 → cam プリセット相当オブジェクト。
// height は extent が画面512px相当に収まる近似（camToZoom の逆: m/px≒h*2/256）
export function qgisBookmarkToCam(bm) {
  const { xmin, ymin, xmax, ymax, srid } = bm;
  const mercator = srid === QGIS_SRSID_3857 ||
    (srid !== QGIS_SRSID_4326 &&
      Math.max(Math.abs(xmin), Math.abs(ymin), Math.abs(xmax), Math.abs(ymax)) > 180);
  let longitude, latitude, w, h;
  const extent = {};
  if (mercator) {
    longitude = mercatorToLon((xmin + xmax) / 2);
    latitude = mercatorToLat((ymin + ymax) / 2);
    w = Math.abs(xmax - xmin);
    h = Math.abs(ymax - ymin);
    extent.west = mercatorToLon(Math.min(xmin, xmax));
    extent.east = mercatorToLon(Math.max(xmin, xmax));
    extent.south = mercatorToLat(Math.min(ymin, ymax));
    extent.north = mercatorToLat(Math.max(ymin, ymax));
  } else {
    longitude = (xmin + xmax) / 2;
    latitude = (ymin + ymax) / 2;
    w = Math.abs(xmax - xmin) * 111320 * Math.cos(latitude * Math.PI / 180);
    h = Math.abs(ymax - ymin) * 111320;
    extent.west = Math.min(xmin, xmax);
    extent.east = Math.max(xmin, xmax);
    extent.south = Math.min(ymin, ymax);
    extent.north = Math.max(ymin, ymax);
  }
  const name = (bm.group ? `${bm.group}/` : "") + (bm.name || "Bookmark");
  const cam = {
    name, title: name, latitude, longitude,
    height: Math.max(120, Math.min(20000000, Math.max(w, h) / 4)),
    pitch: -90,
    // ブックマークは本来「範囲」。遷移時に height 近似ではなく範囲フィットを
    // 使い、ズーム規約の異なるエンジン間でも同一の表示に揃えるため保持する
    _extent: extent,
  };
  if (bm.rotation) cam.heading = ((bm.rotation % 360) + 360) % 360;
  return cam;
}

// bookmark: 行の XML を取得してカメラプリセット配列へ展開する。
// specs は parseKasc の doc.bookmarks（{title, url}）。失敗した参照は無視
export async function loadKascBookmarks(specs, projectBaseUrl) {
  const cams = [];
  for (const spec of specs || []) {
    if (!spec?.url) continue;
    try {
      const res = await fetch(resolveKascUrl(spec.url, projectBaseUrl), { cache: "no-store" });
      if (!res.ok) continue;
      // bookmark: 由来であることを UI で区別できるようフラグを付ける
      for (const bm of parseQgisBookmarksXml(await res.text())) {
        const cam = qgisBookmarkToCam(bm);
        cam.bookmark = true;
        cams.push(cam);
      }
    } catch (_) { /* 読めない bookmark: 参照は無視する */ }
  }
  return cams;
}

// cam プリセット配列 → qgis_bookmarks 形式の XML テキスト。
// cam が持つのは中心+高さだけなので extent は逆算する:
// 表示高≒h*4(m・camToZoom 規約)の正方形範囲をEPSG:4326(sr_id=3452)で書く。
// このファイルは bookmark: 行や QGIS のブックマークインポートで再利用できる
export function camsToQgisBookmarksXml(cams) {
  const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const items = (cams || [])
    .filter(c => Number.isFinite(c.latitude) && Number.isFinite(c.longitude))
    .map((c, i) => {
      const h = Math.max(10, c.height || 3000);
      const half = h * 2; // 表示高 h*4 の半分
      const dLat = half / 111320;
      const dLon = half / (111320 * Math.cos(c.latitude * Math.PI / 180) || 1e-6);
      const name = c.name || c.title || `cam ${i + 1}`;
      return [
        "  <bookmark>",
        `    <id>{00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}}</id>`,
        `    <name>${esc(name)}</name>`,
        "    <project></project>",
        `    <xmin>${c.longitude - dLon}</xmin>`,
        `    <ymin>${c.latitude - dLat}</ymin>`,
        `    <xmax>${c.longitude + dLon}</xmax>`,
        `    <ymax>${c.latitude + dLat}</ymax>`,
        `    <rotation>${Number(c.heading) || 0}</rotation>`,
        "    <sr_id>3452</sr_id>",
        "  </bookmark>",
      ].join("\n");
    });
  return "<!DOCTYPE qgis_bookmarks>\n<qgis_bookmarks>\n"
    + items.join("\n") + "\n</qgis_bookmarks>\n";
}

// cam プリセットを qgis_bookmarks XML としてダウンロードする
export function downloadQgisBookmarksXml(cams, filename = "bookmarks.xml") {
  downloadTextFile(camsToQgisBookmarksXml(cams), filename, "text/xml");
}

// cam プリセット → .kasc の cam: 行テキスト(完全往復形式)。
// 緯度・経度・高さ・ピッチ・方位をすべて保持する。インスペクタへ
// 貼り付けたり別プロジェクトへ持ち出す用途
export function camsToKascLines(cams) {
  return (cams || [])
    .filter(c => Number.isFinite(c.latitude) && Number.isFinite(c.longitude))
    .map(c => {
      const name = String(c.name || c.title || "cam").replace(/[|\r\n]+/g, " ").trim() || "cam";
      let line = `cam:${name}|${(+c.latitude).toFixed(6)}|${(+c.longitude).toFixed(6)}`;
      if (Number.isFinite(c.height)) line += `|h=${(+c.height).toFixed(1)}`;
      if (Number.isFinite(c.pitch)) line += `|p=${(+c.pitch).toFixed(2)}`;
      if (Number.isFinite(c.heading)) line += `|d=${(+c.heading).toFixed(2)}`;
      return line;
    }).join("\n") + "\n";
}

// cam プリセットを cam: 行テキストとしてダウンロードする
export function downloadKascCamLines(cams, filename = "cams.txt") {
  downloadTextFile(camsToKascLines(cams), filename, "text/plain");
}

function downloadTextFile(text, filename, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a); // detached <a> では download が発火しない環境がある
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ビュー状態を表す URL パラメータの正典形式（完全 Cesium 規約）。
// 正典: ビュー状態はハッシュ側 #latitude=…&longitude=…&height=…&pitch=…&heading=…
//       （キー順はこの固定。height は m）
//       プロジェクト等の選択子はクエリ側 ?project= / ?kasc= / ?engine=
// pitch/heading は Cesium 規約（pitch: 直下=-90・水平=0、heading: 北=0・時計回り）。
// zoom は URL に書かない — 2D エンジンは読み込み時に height → camToZoom で、
// 書き込み時に zoom → zoomToCamHeight で各々換算する（camToZoom/zoomToCamHeight は
// 厳密な逆関数なので 2D 間の往復もロスなく復元される）。
// 読み取りはハッシュ優先・クエリをフォールバックとし、欠けた値は NaN で返す。
// zoom= を含む旧形式 URL も互換のため引き続き読み取る
export function parseUrlView(source = window.location.search + window.location.hash) {
  const hashIndex = source.indexOf("#");
  const searchPart = hashIndex >= 0 ? source.slice(0, hashIndex) : source;
  const hashPart = hashIndex >= 0 ? source.slice(hashIndex + 1) : "";
  const searchParams = new URLSearchParams(searchPart.startsWith("?") ? searchPart.slice(1) : searchPart);
  const hashParams = new URLSearchParams(hashPart);
  const getNumber = name => {
    const raw = hashParams.get(name) ?? searchParams.get(name);
    const value = Number(raw);
    return raw !== null && raw !== "" && Number.isFinite(value) ? value : NaN;
  };
  return {
    latitude: getNumber("latitude"),
    longitude: getNumber("longitude"),
    zoom: getNumber("zoom"),
    height: getNumber("height"),
    pitch: getNumber("pitch"),
    heading: getNumber("heading"),
  };
}

export function hasUrlView(view) {
  return Number.isFinite(view?.latitude) && Number.isFinite(view?.longitude);
}

// ディープリンク用 URL パラメータ(#124): ビュー適用・地物フォーカス・即席フィルタ。
// 選択子なのでクエリ側(?view=/&feature=/&where=)に置き、カメラ同様ハッシュ側も
// フォールバックで読む。各値は未指定時 ""（view= は .kasc の view: 名、
// feature= は <レイヤ>/<属性>=<値>、where= は <レイヤ名/>?式）
export function parseUrlDeepLink(source = window.location.search + window.location.hash) {
  const hashIndex = source.indexOf("#");
  const searchPart = hashIndex >= 0 ? source.slice(0, hashIndex) : source;
  const hashPart = hashIndex >= 0 ? source.slice(hashIndex + 1) : "";
  const searchParams = new URLSearchParams(searchPart.startsWith("?") ? searchPart.slice(1) : searchPart);
  const hashParams = new URLSearchParams(hashPart);
  const get = name => (hashParams.get(name) ?? searchParams.get(name) ?? "").trim();
  return { view: get("view"), feature: get("feature"), where: get("where") };
}

// 現在のクエリ（project= 等）を保ちつつビュー状態をハッシュへ反映する。
// パラメータをクエリ側へ置いて来た古い URL 形式もハッシュ側へ寄せる
export function writeUrlView(view, projectId) {
  if (!hasUrlView(view)) return;
  const params = new URLSearchParams(window.location.search);
  ["latitude", "longitude", "zoom", "height", "pitch", "heading"].forEach(key => params.delete(key));
  // ?kasc= の userinfo(資格情報)は remote-auth のオリジン登録へ移し済みなので、
  // 書き換え後の URL には残さない(アドレスバー・履歴への資格情報の残留を防ぐ。
  // cesium の updateUrlFromCamera も同じ方針で除去済み)
  const kascRaw = params.get("kasc");
  if (kascRaw) {
    const creds = extractUrlCredentials(kascRaw);
    if (creds) params.set("kasc", creds.url);
  }
  // 実プロジェクトへ切り替えた時は ?kasc= モードを抜けるため除去する
  if (projectId) { params.set("project", projectId); params.delete("kasc"); }
  const search = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}#${urlViewHash(view)}`);
}

// 正典ハッシュ文字列（#無し）を組み立てる。有限値のキーのみ出力し、
// キー順は latitude/longitude/height/pitch/heading で固定（完全 Cesium 規約）。
// zoom は出力しない — height 未設定で zoom だけある入力は zoomToCamHeight で
// height へ換算して書く（各エンジンへの換算は読み込み側に委ねる）
export function urlViewHash(view = {}) {
  const hash = new URLSearchParams();
  if (Number.isFinite(view.latitude)) hash.set("latitude", Number(view.latitude).toFixed(6));
  if (Number.isFinite(view.longitude)) hash.set("longitude", Number(view.longitude).toFixed(6));
  const height = Number.isFinite(view.height) ? view.height
    : (Number.isFinite(view.zoom) && Number.isFinite(view.latitude)
      ? viewZoomToHeight(view.latitude, view.zoom, 512) : NaN);
  if (Number.isFinite(height)) hash.set("height", height.toFixed(1));
  if (Number.isFinite(view.pitch)) hash.set("pitch", Number(view.pitch).toFixed(2));
  if (Number.isFinite(view.heading)) hash.set("heading", ((view.heading % 360) + 360) % 360 === 0 ? "0.00" : (((view.heading % 360) + 360) % 360).toFixed(2));
  return hash.toString();
}

// 正典の共有 URL を組み立てる: ビュー状態はハッシュ、選択子はクエリ。
// opts: { projectId, kascUrl（指定時 projectId より優先）, engine, base,
//         view（view: 名）, feature（<レイヤ>/<属性>=<値>）, where（<レイヤ名/>?式）}。
// view/feature/where はディープリンク(#124)としてクエリ側へ付加する。
// base 省略時は現在の origin+pathname（エンジン自身の URL）
export function buildViewUrl(view = {}, { projectId, kascUrl, engine, base, view: viewName, feature, where } = {}) {
  const params = new URLSearchParams();
  if (engine) params.set("engine", engine);
  if (kascUrl) params.set("kasc", kascUrl);
  else if (projectId) params.set("project", projectId);
  if (viewName) params.set("view", viewName);
  if (feature) params.set("feature", feature);
  if (where) params.set("where", where);
  const search = params.toString();
  const hash = urlViewHash(view);
  return `${base || `${window.location.origin}${window.location.pathname}`}${search ? `?${search}` : ""}${hash ? `#${hash}` : ""}`;
}

// ---- default_style: 行（ベクター地物の既定スタイル）----
// default_style: point|line|polygon | key=value…
// スタイル未指定地物への既定値。地物側の simplestyle(marker-color/stroke/fill 等)
// や style=QML が優先され、ここは「未設定項目」のフォールバックとして働く。
// 値は CSS 色文字列・数値のまま保持し、変換は各エンジンが行う
export function parseDefaultStyleSpec(parts) {
  const token = (parts[0] || "").toLowerCase();
  const kind = /^(point|p|marker|dot)$/.test(token) ? "point"
    : /^(line|l|polyline)$/.test(token) ? "line"
    : /^(polygon|poly|area|fill)$/.test(token) ? "polygon" : null;
  if (!kind) return null;
  const values = {};
  const markerSizes = { small: 24, medium: 48, large: 64 };
  for (const part of parts.slice(1)) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim().toLowerCase().replace(/-/g, "_");
    const raw = part.slice(eq + 1).trim();
    if (!raw) continue;
    const number = Number(raw);
    const opacity = Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : null;
    if (kind === "point") {
      if (key === "color" || key === "marker_color" || key === "fill") values.color = raw;
      else if (key === "size" || key === "marker_size") {
        const size = markerSizes[raw.toLowerCase()] ?? number;
        if (Number.isFinite(size) && size > 0) values.size = size;
      }
      else if (key === "symbol" || key === "marker_symbol") values.symbol = raw;
      else if (key === "opacity" && opacity !== null) values.opacity = opacity;
    } else if (kind === "line") {
      if (key === "color" || key === "stroke") values.color = raw;
      else if ((key === "width" || key === "stroke_width") && Number.isFinite(number) && number > 0) values.width = number;
      else if ((key === "opacity" || key === "stroke_opacity") && opacity !== null) values.opacity = opacity;
    } else {
      // polygon: fill/fill_opacity は塗り、stroke/stroke_width/stroke_opacity は輪郭
      if (key === "fill" || key === "color") values.fill = raw;
      else if ((key === "fill_opacity" || key === "opacity") && opacity !== null) values.fillOpacity = opacity;
      else if (key === "stroke" || key === "outline" || key === "outline_color" || key === "line") values.stroke = raw;
      else if ((key === "stroke_width" || key === "outline_width" || key === "width") && Number.isFinite(number) && number > 0) values.strokeWidth = number;
      else if ((key === "stroke_opacity" || key === "outline_opacity") && opacity !== null) values.strokeOpacity = opacity;
    }
  }
  return { kind, values };
}

// CSS 色を {r,g,b(0-255),a(0-1)} へ正規化する(canvas fillStyle の正規化を借用)。
// 解釈できない色は null
let _colorProbe = null;
// simplestyle は色値の # 省略を許す("3bb2d0")ため裸 hex には # を補う
const _BARE_HEX_COLOR = /^[0-9a-f]{3}$|^[0-9a-f]{4}$|^[0-9a-f]{6}$|^[0-9a-f]{8}$/i;
export function cssColorToRgba(css) {
  try {
    _colorProbe = _colorProbe || document.createElement("canvas").getContext("2d");
    _colorProbe.fillStyle = "#000";
    const raw = String(css);
    _colorProbe.fillStyle = _BARE_HEX_COLOR.test(raw.trim()) ? `#${raw.trim()}` : raw;
    const v = _colorProbe.fillStyle;
    let m = /^#([0-9a-f]{8})$/i.exec(v);
    if (m) { const n = parseInt(m[1], 16); return { r: (n >>> 24) & 255, g: (n >>> 16) & 255, b: (n >>> 8) & 255, a: (n & 255) / 255 }; }
    m = /^#([0-9a-f]{6})$/i.exec(v);
    if (m) { const n = parseInt(m[1], 16); return { r: (n >>> 16) & 255, g: (n >>> 8) & 255, b: n & 255, a: 1 }; }
    m = /^rgba?\(([^)]+)\)$/i.exec(v);
    if (m) { const p = m[1].split(",").map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
  } catch (_) { /* 不正な色指定は null */ }
  return null;
}
export function cssColorAlpha(css) { return cssColorToRgba(css)?.a ?? 1; }
// CSS 色に不透明度を掛けた rgba() 文字列を返す(色自体のアルファと乗算)
export function cssColorWithAlpha(css, alpha) {
  const c = cssColorToRgba(css);
  if (!c) return css;
  const a = Math.max(0, Math.min(1, c.a * (Number.isFinite(alpha) ? alpha : 1)));
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}

// ピンサイズ(px) → 2D エンジンのドット半径(直径≈size/6)
export function defaultPointRadius(pinPx) {
  return Math.max(Math.round((Number(pinPx) || 0) / 6), 2);
}

const _num = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };
// 不透明度の解決: 明示指定(地物 > default_style) > 色のアルファ込みなら1 > エンジン既定。
// エンジン側は「色のアルファ × この opacity」を最終アルファとして描画する
function _effOpacity(ownOpacity, dfltOpacity, winningColor, engineOpacity) {
  if (ownOpacity != null) return ownOpacity;
  if (dfltOpacity != null) return dfltOpacity;
  return cssColorAlpha(winningColor) < 1 ? 1 : engineOpacity;
}
const _MARKER_SIZES = { small: 24, medium: 48, large: 64 };
const _markerSize = v => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : _MARKER_SIZES[String(v || "").toLowerCase()] ?? _num(v));

// 地物 simplestyle > default_style: > engineDefault で各項目を解決する。
// 戻り値は {color,size(px),opacity,symbol} / {color,width,opacity} /
// {fill,fillOpacity,stroke,strokeWidth,strokeOpacity}
export function resolveDefaultPointStyle(props, dflt, engine = {}) {
  const p = props || {};
  const color = p["marker-color"] ?? dflt?.color ?? engine.color;
  return {
    color,
    size: _markerSize(p["marker-size"]) ?? dflt?.size ?? engine.size,
    opacity: _effOpacity(null, dflt?.opacity, color, engine.opacity ?? 1),
    symbol: p["marker-symbol"] ?? dflt?.symbol,
  };
}
export function resolveDefaultLineStyle(props, dflt, engine = {}) {
  const p = props || {};
  const color = p.stroke ?? dflt?.color ?? engine.color;
  return {
    color,
    width: _num(p["stroke-width"]) ?? dflt?.width ?? engine.width,
    opacity: _effOpacity(_num(p["stroke-opacity"]), p.stroke != null ? null : dflt?.opacity, color, engine.opacity ?? 1),
  };
}
export function resolveDefaultPolygonStyle(props, dflt, lineDflt, engine = {}) {
  const p = props || {};
  const fill = p.fill ?? dflt?.fill ?? engine.fill;
  const stroke = p.stroke ?? dflt?.stroke ?? lineDflt?.color ?? engine.stroke;
  return {
    fill,
    fillOpacity: _effOpacity(_num(p["fill-opacity"]), dflt?.fillOpacity, fill, engine.fillOpacity ?? 1),
    stroke,
    strokeWidth: _num(p["stroke-width"]) ?? dflt?.strokeWidth ?? lineDflt?.width ?? engine.strokeWidth,
    strokeOpacity: _effOpacity(_num(p["stroke-opacity"]), p.stroke != null ? null : (dflt?.strokeOpacity ?? lineDflt?.opacity), stroke, engine.strokeOpacity ?? 1),
  };
}

// simplestyle-spec §3 marker-symbol: Maki icon ID / 1文字(a-z|0-9) /
// URL 形式は画像 URL として受理(Cesium GeoJsonDataSource と同規則)
export const MAKI_ICON_BASE = "https://cdn.jsdelivr.net/npm/@mapbox/maki@8.2.0/icons";
export function markerSymbolSpec(value) {
  const v = String(value ?? "").trim();
  if (!v) return null;
  if (/^[a-zA-Z0-9]$/.test(v)) return { kind: "text", char: v.toUpperCase() };
  if (/^https?:\/\//i.test(v) || v.includes("/")) return { kind: "url", url: v };
  return { kind: "maki", id: v, url: `${MAKI_ICON_BASE}/${v}.svg` };
}

// marker-symbol → DOM バッジ HTML(Leaflet divIcon 等)。marker-color の丸に
// 白文字 or 白アイコンを重ねた simplestyle 近似。size はバッジ直径(px)
export function markerSymbolDivHtml(sym, color, size = 24) {
  if (!sym) return "";
  const c = color || "#555555";
  const base = `width:${size}px;height:${size}px;border-radius:50%;` +
    `background:${c};display:flex;align-items:center;justify-content:center;` +
    `box-shadow:0 0 0 1px rgba(255,255,255,0.9),0 1px 3px rgba(0,0,0,0.35);`;
  if (sym.kind === "text") {
    return `<div style="${base}"><span style="color:#fff;font:bold ${Math.round(size * 0.55)}px/1 sans-serif;">${sym.char}</span></div>`;
  }
  const img = Math.round(size * 0.62);
  return `<div style="${base}"><img src="${sym.url}" width="${img}" height="${img}" style="filter:invert(1);pointer-events:none;" alt=""/></div>`;
}

// KML の <color>(aabbggrr)→ CSS #rrggbbaa。togeojson は KML の色を
// デコードせず透過するため、icon-color はこの変換が必要。css 形式ならそのまま返す
export function kmlColorToCss(v) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const h = s.replace(/^#/, "");
  if (/^[0-9a-f]{8}$/i.test(h)) {
    return `#${h.slice(6, 8)}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`;
  }
  if (/^[0-9a-f]{6}$/i.test(h)) return `#${h}ff`;
  return s.startsWith("#") || /^[a-z]/i.test(s) ? s : null;
}

// @tmcw/togeojson(KML) 方言の icon-* properties → 画像アイコン指定へ解釈する。
// marker-symbol 系(バッジ円+白抜き)とは別系統で、KML の pushpin 等をそのまま
// 画像描画するための仕様。offset は KML hotSpot(左上原点の割合 or px)を
// 左上原点の割合へ正規化して返す。該当プロパティが無ければ null
export function togeojsonIconSpec(props) {
  const p = props || {};
  const url = typeof p.icon === "string" && p.icon.trim() ? p.icon.trim() : null;
  if (!url) return null;
  const n = v => { const x = Number(v); return Number.isFinite(x) ? x : null; };
  let anchor = null;
  const off = p["icon-offset"];
  if (Array.isArray(off) && off.length >= 2) {
    const x = n(off[0]), y = n(off[1]);
    if (x != null && y != null) {
      // KML hotSpot は既定 fraction(左下原点)。px 単位(32px基準)にも寛容に対応
      const fx = Math.abs(x) <= 1 ? x : x / 32;
      const fy = Math.abs(y) <= 1 ? y : y / 32;
      anchor = [Math.max(0, Math.min(1, fx)), Math.max(0, Math.min(1, 1 - fy))]; // →左上原点
    }
  }
  return {
    url,
    scale: n(p["icon-scale"]) ?? 1,
    opacity: n(p["icon-opacity"]) != null ? Math.max(0, Math.min(1, n(p["icon-opacity"]))) : 1,
    heading: n(p.heading) ?? 0,       // KML: 北基準・時計回り deg
    color: kmlColorToCss(p["icon-color"]),
    anchor,                           // 左上原点の割合 [x,y]、なければ中央
  };
}

// 地物 properties から simplestyle の title/description を取り出す。
// description は HTML を含みうるため表示側で sanitizeAttributionFragment を通す
export function featurePopupMeta(props) {
  const p = props || {};
  return { title: p.title ?? null, description: p.description ?? null };
}
