// unified-layers — 全レイヤを1つの仮想レイヤにまとめて表示するユーザープラグイン。
//
// 標準レイヤタブのグループ構造とは別に、「統合レイヤ」タブへ仮想の親レイヤを
// 1件だけ表示する。親のチェックは全レイヤの一括表示/非表示、子行は元レイヤの
// 個別操作。排他グループ(タイトルの //)は同時に1件しか表示できないため、
// すべて表示では現在表示中のメンバー（無ければ先頭）だけを残す。
//
// .kasc 埋め込み例:
//   plugin: unified-layers | url=canvas_data/plugins/unified-layers.js | after=layers
//
// このファイルは Canvas 本体ではなくプロジェクト側 canvas_data/ に置く
// ユーザー開発プラグインの例。Canvas 本体更新なしで配布・修正できる。

export async function init(api, manifest) {
  const options = manifest.options || {};
  const panelTitle = options.title || (manifest.name && manifest.name !== manifest.id ? manifest.name : "統合レイヤ");
  const rootTitle = options.rootTitle || "すべてのレイヤ";
  let collapsed = false;
  let childrenEl = null;
  let rootCheckbox = null;
  let summaryEl = null;
  let toggleButton = null;
  let renderScheduled = false;

  const style = document.createElement("style");
  style.textContent = `
    .ul-toolbar { display: flex; flex-wrap: wrap; gap: 4px; margin: 0 0 5px; }
    .ul-toolbar button { min-height: 22px; padding: 1px 7px; border: 1px solid #9fb2bc;
      border-radius: 3px; background: #f7fafb; color: #243842; font-size: 0.82em; cursor: pointer; }
    .ul-toolbar button:hover { background: #eaf3f6; }
    .ul-root { display: flex; align-items: center; gap: 4px; min-height: 27px;
      padding: 2px 3px; border: 1px solid #b7c6cd; border-radius: 4px;
      background: #eef6f8; box-sizing: border-box; }
    .ul-root input[type="checkbox"] { flex: 0 0 auto; width: 15px; min-height: 15px; margin: 0; }
    .ul-disclosure { flex: 0 0 auto; width: 20px; min-width: 20px; min-height: 20px;
      padding: 0; border: 0; background: transparent; color: #4d6873; cursor: pointer; }
    .ul-root-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap; font-weight: 700; }
    .ul-count { flex: 0 0 auto; color: #526a75; font-size: 0.82em; }
    .ul-summary { margin: 3px 2px 5px; color: #607680; font-size: 0.78em;
      overflow-wrap: anywhere; }
    .ul-children { margin-left: 16px; }
    .ul-row { display: flex; align-items: center; gap: 4px; min-height: 24px;
      padding: 1px 2px; box-sizing: border-box; font-size: 0.9em; }
    .ul-row:hover { background: rgba(0, 0, 0, .045); }
    .ul-row input[type="checkbox"], .ul-row input[type="radio"] { flex: 0 0 auto;
      width: 14px; min-height: 14px; margin: 0; }
    .ul-row-title { flex: 1 1 auto; min-width: 0; overflow: hidden;
      text-overflow: ellipsis; white-space: nowrap; }
    .ul-row.ul-off .ul-row-title { opacity: .55; }
    .ul-meta { flex: 0 0 auto; max-width: 42%; overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap; color: #73868f; font-size: 0.76em; }
    .ul-focus { flex: 0 0 auto; width: 22px; min-width: 22px; min-height: 18px;
      padding: 0; border: 0; background: transparent; color: #47636e;
      font-size: 14px; line-height: 1; opacity: .72; cursor: pointer; }
    .ul-focus:hover { opacity: 1; }
    .ul-empty { padding: 8px 4px; color: #687d86; font-size: .86em; }
  `;

  const leafTitle = layer => {
    const raw = String(layer.title || layer.id || "");
    const parts = raw.split(/[\\/]/).map(part => part.trim()).filter(Boolean);
    return parts.at(-1) || raw;
  };
  const layerKey = layer => layer.id ?? layer.title;
  const listTargetLayers = () => (api.listLayers?.() || [])
    .filter(layer => layer?.options?.list !== "off");

  const groupedExclusive = layers => {
    const groups = new Map();
    for (const layer of layers) {
      if (!layer.exclusiveGroup) continue;
      const key = layer.group || "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(layer);
    }
    return groups;
  };

  // 「すべて表示」の変更列。排他グループは仕様上全件同時表示できないため、
  // 現在表示中のメンバー（無ければ一覧先頭）を代表に残す
  const allOnChanges = layers => {
    const exclusive = groupedExclusive(layers);
    const chosen = new Map();
    for (const [group, members] of exclusive) {
      chosen.set(group, members.find(layer => layer.visible) || members[0]);
    }
    return layers.map(layer => ({
      name: layerKey(layer),
      visible: layer.exclusiveGroup
        ? chosen.get(layer.group || "") === layer
        : true,
    }));
  };

  const applyVisibilityBatch = changes => {
    if (typeof api.setLayersVisible === "function") {
      return api.setLayersVisible(changes);
    }
    // 旧 Canvas / 未対応エンジン向けフォールバック。機能は実現できるが、
    // エンジンによっては行数分だけ再描画が走る
    const result = { ok: true, total: changes.length, changed: 0, missing: [] };
    for (const change of changes) {
      if (api.setLayerVisible?.(change.name, change.visible)) result.changed++;
      else result.missing.push(String(change.name ?? ""));
    }
    return result;
  };

  const setUnifiedVisible = on => {
    const layers = listTargetLayers();
    if (!layers.length) return;
    applyVisibilityBatch(on
      ? allOnChanges(layers)
      : layers.map(layer => ({ name: layerKey(layer), visible: false })));
    render();
  };

  const visibilityState = layers => {
    if (!layers.length) return { all: false, some: false };
    const exclusive = groupedExclusive(layers);
    const nonExclusiveOn = layers.filter(layer => !layer.exclusiveGroup);
    const allNonExclusive = nonExclusiveOn.every(layer => layer.visible);
    const allExclusiveReady = [...exclusive.values()].every(members => members.some(layer => layer.visible));
    const all = allNonExclusive && allExclusiveReady;
    const some = layers.some(layer => layer.visible);
    return { all, some };
  };

  const typeSummary = layers => {
    const counts = new Map();
    for (const layer of layers) {
      const type = layer.type || "layer";
      counts.set(type, (counts.get(type) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))
      .map(([type, count]) => `${type}:${count}`)
      .join(" / ");
  };

  const rowFor = layer => {
    const row = document.createElement("div");
    row.className = `ul-row${layer.visible ? "" : " ul-off"}`;
    row.dataset.layerId = String(layerKey(layer) ?? "");

    const input = document.createElement("input");
    input.type = layer.exclusiveGroup ? "radio" : "checkbox";
    input.checked = !!layer.visible;
    input.title = String(layer.title || layerKey(layer) || "");
    input.addEventListener("change", () => {
      if (layer.exclusiveGroup && !input.checked) { input.checked = true; return; }
      api.setLayerVisible?.(layerKey(layer), input.checked);
    });

    const title = document.createElement("span");
    title.className = "ul-row-title";
    title.textContent = leafTitle(layer);
    title.title = String(layer.title || "");

    const meta = document.createElement("small");
    meta.className = "ul-meta";
    meta.textContent = [layer.group, layer.type].filter(Boolean).join(" · ");
    meta.title = meta.textContent;

    row.append(input, title, meta);
    if (api.focusLayer) {
      const focus = document.createElement("button");
      focus.type = "button";
      focus.className = "ul-focus";
      focus.title = "このレイヤへフォーカス";
      focus.textContent = "◎";
      focus.addEventListener("click", () => void api.focusLayer(layerKey(layer)));
      row.append(focus);
    }
    return row;
  };

  function render() {
    if (!childrenEl || !rootCheckbox || !summaryEl) return;
    const layers = listTargetLayers();
    const visibleCount = layers.filter(layer => layer.visible).length;
    const state = visibilityState(layers);

    rootCheckbox.disabled = !layers.length;
    rootCheckbox.checked = state.all;
    rootCheckbox.indeterminate = !state.all && state.some;
    rootCheckbox.dataset.allOn = state.all ? "1" : "0";
    summaryEl.textContent = layers.length
      ? `${visibleCount}/${layers.length} 件表示 · ${typeSummary(layers)}`
      : "レイヤがありません";
    if (toggleButton) {
      toggleButton.textContent = collapsed ? "▸" : "▾";
      toggleButton.setAttribute("aria-expanded", String(!collapsed));
    }

    childrenEl.hidden = collapsed;
    childrenEl.textContent = "";
    if (!layers.length) {
      const empty = document.createElement("div");
      empty.className = "ul-empty";
      empty.textContent = "統合対象のレイヤがありません";
      childrenEl.append(empty);
      return;
    }
    for (const layer of layers) childrenEl.append(rowFor(layer));
  }

  const scheduleRender = () => {
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(() => {
      renderScheduled = false;
      render();
    });
  };

  const entry = api.registerPanel?.({
    id: "unified-layers",
    title: panelTitle,
    icon: "▣",
    after: options.after || "layers",
    onInit(panel) {
      panel.append(style);

      const toolbar = document.createElement("div");
      toolbar.className = "ul-toolbar";
      const showAll = document.createElement("button");
      showAll.type = "button";
      showAll.id = "unified-layer-show-all";
      showAll.textContent = "すべて表示";
      showAll.addEventListener("click", () => setUnifiedVisible(true));
      const hideAll = document.createElement("button");
      hideAll.type = "button";
      hideAll.id = "unified-layer-hide-all";
      hideAll.textContent = "すべて非表示";
      hideAll.addEventListener("click", () => setUnifiedVisible(false));
      toolbar.append(showAll, hideAll);

      const root = document.createElement("div");
      root.className = "ul-root";
      toggleButton = document.createElement("button");
      toggleButton.type = "button";
      toggleButton.id = "unified-layer-toggle";
      toggleButton.className = "ul-disclosure";
      toggleButton.title = "統合レイヤの内訳を展開/折りたたみ";
      toggleButton.addEventListener("click", () => {
        collapsed = !collapsed;
        render();
      });
      rootCheckbox = document.createElement("input");
      rootCheckbox.type = "checkbox";
      rootCheckbox.id = "unified-layer-visible";
      rootCheckbox.title = "統合レイヤの表示/非表示";
      rootCheckbox.addEventListener("click", event => {
        event.preventDefault();
        setUnifiedVisible(rootCheckbox.dataset.allOn !== "1");
      });
      const title = document.createElement("span");
      title.className = "ul-root-title";
      title.textContent = rootTitle;
      const count = document.createElement("small");
      count.className = "ul-count";
      count.textContent = "仮想";
      root.append(toggleButton, rootCheckbox, title, count);

      summaryEl = document.createElement("div");
      summaryEl.className = "ul-summary";
      summaryEl.id = "unified-layer-summary";
      childrenEl = document.createElement("div");
      childrenEl.className = "ul-children";
      childrenEl.id = "unified-layer-children";

      panel.append(toolbar, root, summaryEl, childrenEl);
      render();
    },
    onShow() { render(); },
  });

  if (!entry) {
    console.warn("[unified-layers] registerPanel が使えません（このエンジンは未対応）");
    return;
  }

  api.on?.("layers-changed", scheduleRender);
  api.on?.("project-changed", scheduleRender);
  api.registerPlugin?.({
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    dispose() {
      api.off?.("layers-changed", scheduleRender);
      api.off?.("project-changed", scheduleRender);
    },
  });
}
