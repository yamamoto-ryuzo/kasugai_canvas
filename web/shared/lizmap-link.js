// Lizmap プロジェクト由来の .kasc に含まれる link: 行を、ベースマップ
// コントロールの小ボタンへ反映する共通ヘルパ。
//
// 変換側が `link: Lizmap | url=<view/map URL>` を出力すると、全エンジンで
// 同じ位置に「Lizmap を開く」ボタンが現れる。ポータルの link: カードとは
// 独立し、通常の地図画面からも正本の Lizmap 画面へ戻れるようにする。

// Lizmap Web Client 公式 logo.png(3liz/lizmap-web-client, MPL-2.0)を小アイコンとして同梱
const ICON_URL = new URL("./lizmap-icon.png", import.meta.url).href;

function ensureLizmapButtonStyle() {
  if (document.getElementById("basemap-lizmap-style")) return;
  const style = document.createElement("style");
  style.id = "basemap-lizmap-style";
  style.textContent = `
#basemap-lizmap{width:24px;height:24px;min-width:24px;min-height:24px;padding:2px;border:0;border-radius:4px;background:rgba(47,125,79,.18);color:#2f7d4f;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box}
#basemap-lizmap:hover{background:rgba(47,125,79,.3)}
#basemap-lizmap img{display:block;width:18px;height:18px}
.basemap-control.collapsed #basemap-lizmap{display:none}`;
  document.head.append(style);
}

function validExternalUrl(url) {
  try {
    const u = new URL(String(url || ""));
    return /^https?:$/i.test(u.protocol) || /^mailto:$/i.test(u.protocol) ? u.href : "";
  } catch (_) {
    return "";
  }
}

export function findLizmapProjectLink(links = []) {
  for (const link of links || []) {
    const name = String(link?.name || "");
    const desc = String(link?.desc || "");
    const url = validExternalUrl(link?.url);
    if (!url) continue;
    // 変換器は name=Lizmap を固定で出す。手書き .kasc でも Lizmap を含む
    // 名前/説明なら同じ導線へ載せるが、単に URL パスへ lizmap を含むだけの
    // リンクまで自動判定はしない(誤検出を避ける)
    if (/\blizmap\b/i.test(name) || /\blizmap\b/i.test(desc)) return { ...link, url };
  }
  return null;
}

export function syncLizmapBasemapButton(links = []) {
  const ctl = document.getElementById("basemap-ctl") || document.querySelector(".basemap-control");
  if (!ctl) return null;
  ensureLizmapButtonStyle();
  const link = findLizmapProjectLink(links);
  let btn = document.getElementById("basemap-lizmap");
  // ベースマップ候補が無いプロジェクトでは ctl 自体が hidden になることがある。
  // Lizmap リンクがあるときは「正本へ戻る」導線を残すため一時的に表示し、
  // リンクが消えたら自動表示分だけ畳む(アプリ側が base: 候補で表示した場合は触らない)
  if (link) {
    if (ctl.hidden) {
      ctl.hidden = false;
      ctl.dataset.lizmapAutoShow = "1";
    } else {
      delete ctl.dataset.lizmapAutoShow;
    }
  } else {
    if (ctl.dataset.lizmapAutoShow) ctl.hidden = true;
    delete ctl.dataset.lizmapAutoShow;
    btn?.remove();
    return null;
  }
  if (!btn) {
    btn = document.createElement("button");
    btn.id = "basemap-lizmap";
    btn.type = "button";
    btn.className = "basemap-lizmap";
    btn.setAttribute("aria-label", "Lizmap プロジェクトを開く");
    const img = document.createElement("img");
    img.src = ICON_URL;
    img.alt = "";
    img.width = 18;
    img.height = 18;
    btn.append(img);
    btn.addEventListener("click", () => {
      const url = btn.dataset.url || "";
      if (url) window.open(url, "_blank", "noopener");
    });
    // Google Earth / ミニマップの後ろ・ベースマップ選択の前に置き、
    // 既存コントロールの操作順を保つ
    const select = ctl.querySelector("#basemap-select");
    if (select) select.before(btn);
    else ctl.append(btn);
  }
  btn.dataset.url = link.url;
  const label = link.name || "Lizmap";
  btn.title = `${label} を開く\n${link.url}`;
  btn.setAttribute("aria-label", `${label} を開く`);
  return btn;
}
