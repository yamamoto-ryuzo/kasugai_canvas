// relational-mixed-layers — A/B/C のレイヤをキーでリレーションし、
// ポイント・ライン・ポイントを1つの混合ジオメトリ論理レイヤとして表示する
// データ可視化プラグインの参考実装。
//
// .kasc 埋め込み例:
//   plugin: relation-mixed | url=canvas_data/plugins/relational-mixed-layers.js \
//     | siteLayer=A//拠点 | routeLayer=B//路線 | observationLayer=C//観測値 \
//     | siteKey=id | routeKey=id | routeSiteKey=site_id | observationRouteKey=route_id
//
// A(拠点) 1 — n B(路線) 1 — n C(観測値) を想定するが、キー名とレイヤ名は
// plugin: 行の option で変更できる。合成結果は本体機能ではなくプラグイン側で
// FeatureCollection として生成し、simplestyle properties で役割別に色分けする。

export async function init(api, manifest) {
  const options = manifest.options || {};
  const cfg = {
    siteLayer: options.siteLayer || options.aLayer || "",
    routeLayer: options.routeLayer || options.bLayer || "",
    observationLayer: options.observationLayer || options.cLayer || "",
    siteKey: options.siteKey || "id",
    routeKey: options.routeKey || "id",
    routeSiteKey: options.routeSiteKey || "site_id",
    observationRouteKey: options.observationRouteKey || "route_id",
    outputTitle: options.outputTitle || "リレーション統合レイヤ",
    hideSources: /^(1|true|yes|on)$/i.test(String(options.hideSources ?? "")),
  };

  let outputRef = null;       // registerPluginLayer の item または addDataLayer の戻り値
  let outputMode = "";        // plugin | data
  let selectedSite = "";      // パネルで選択した拠点キー。空は全件
  let outputRemovedManually = false;
  let building = false;
  let retryTimer = 0;
  let statusEl = null;
  let siteListEl = null;
  let countEl = null;
  let active = true;

  const style = document.createElement("style");
  style.textContent = `
    .rl-toolbar { display:flex; flex-wrap:wrap; gap:4px; margin:0 0 6px; }
    .rl-toolbar button { min-height:22px; padding:1px 7px; border:1px solid #9fb2bc;
      border-radius:3px; background:#f7fafb; color:#243842; font-size:.82em; cursor:pointer; }
    .rl-toolbar button:hover { background:#eaf3f6; }
    .rl-status { margin:0 0 5px; padding:4px 5px; border:1px solid #c7d5db; border-radius:4px;
      background:#f2f8fa; color:#38545f; font-size:.8em; overflow-wrap:anywhere; }
    .rl-counts { display:flex; flex-wrap:wrap; gap:4px; margin:0 0 6px; }
    .rl-chip { padding:1px 6px; border-radius:10px; color:#fff; font-size:.76em; }
    .rl-chip.site { background:#d81b60; } .rl-chip.route { background:#1e88e5; }
    .rl-chip.obs { background:#43a047; } .rl-chip.warn { background:#ef6c00; }
    .rl-sites { border-top:1px solid #d7e0e4; }
    .rl-site { display:grid; grid-template-columns:auto 1fr auto; gap:4px; align-items:center;
      width:100%; min-height:27px; padding:2px 3px; border:0; border-bottom:1px solid #e1e8eb;
      background:transparent; text-align:left; font-size:.86em; cursor:pointer; box-sizing:border-box; }
    .rl-site:hover { background:#eef6f8; }
    .rl-site.active { background:#dff0f5; font-weight:700; }
    .rl-site small { color:#647a84; font-size:.76em; }
    .rl-empty { padding:8px 4px; color:#687d86; font-size:.84em; }
  `;

  const esc = value => String(value ?? "").replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const keyOf = (feature, key) => String(feature?.properties?.[key] ?? "");
  const cloneFeature = feature => JSON.parse(JSON.stringify(feature));
  const layerByName = name => (api.listLayers?.() || []).find(layer => layer.title === name || layer.id === name);
  const readLayer = async name => {
    if (!name) return null;
    const direct = api.getLayerGeoJson?.(name) || api.getLayerGeoJson?.(layerByName(name)?.id) || null;
    if (direct) return direct;
    // ソースを非表示にするとエンジンによっては描画ソースが外れる。
    // Canvas の async データ読込面を使い、表示状態に依存せずリレーション合成できるようにする
    if (api.loadLayerGeoJson) {
      return await api.loadLayerGeoJson(name).catch(() => null)
        || await api.loadLayerGeoJson(layerByName(name)?.id).catch(() => null);
    }
    return null;
  };
  const geometryKind = feature => /^linestring$/i.test(feature?.geometry?.type || "") ? "line"
    : /^polygon$/i.test(feature?.geometry?.type || "") ? "polygon" : "point";

  async function relationModel() {
    const [sitesFc, routesFc, observationsFc] = await Promise.all([
      readLayer(cfg.siteLayer),
      readLayer(cfg.routeLayer),
      readLayer(cfg.observationLayer),
    ]);
    const missing = [];
    if (!sitesFc) missing.push(cfg.siteLayer || "siteLayer");
    if (!routesFc) missing.push(cfg.routeLayer || "routeLayer");
    if (!observationsFc) missing.push(cfg.observationLayer || "observationLayer");
    if (missing.length) return { missing };

    const sites = new Map();
    for (const feature of sitesFc.features || []) {
      const id = keyOf(feature, cfg.siteKey);
      if (id) sites.set(id, { feature, routes: new Map(), observations: [] });
    }
    const routes = new Map();
    for (const feature of routesFc.features || []) {
      const id = keyOf(feature, cfg.routeKey);
      const siteId = keyOf(feature, cfg.routeSiteKey);
      if (!id) continue;
      const record = { feature, id, siteId, observations: [] };
      routes.set(id, record);
      sites.get(siteId)?.routes.set(id, record);
    }
    const observations = [];
    for (const feature of observationsFc.features || []) {
      const routeId = keyOf(feature, cfg.observationRouteKey);
      const route = routes.get(routeId) || null;
      const record = { feature, routeId, route };
      observations.push(record);
      route?.observations.push(record);
      if (route?.siteId) sites.get(route.siteId)?.observations.push(record);
    }
    return { sites, routes, observations };
  }

  function featureForSite(siteId, record) {
    const out = cloneFeature(record.feature);
    const props = out.properties ||= {};
    const name = props.name || props.title || siteId;
    Object.assign(props, {
      relation_role: "site",
      relation_label: "拠点",
      site_id: siteId,
      route_count: record.routes.size,
      observation_count: record.observations.length,
      title: `拠点: ${name}`,
      description: `路線 ${record.routes.size} 件 / 観測値 ${record.observations.length} 件`,
      "marker-color": "#d81b60",
      "marker-symbol": "circle",
    });
    return out;
  }

  function featureForRoute(record) {
    const out = cloneFeature(record.feature);
    const props = out.properties ||= {};
    const site = record.siteId ? relationCache.sites.get(record.siteId) : null;
    const siteName = site?.feature?.properties?.name || site?.feature?.properties?.title || record.siteId;
    Object.assign(props, {
      relation_role: "route",
      relation_label: "路線",
      site_id: record.siteId,
      route_id: record.id,
      site_name: siteName || "",
      observation_count: record.observations.length,
      relation_status: site ? "linked" : "missing-site",
      title: `路線: ${props.name || props.title || record.id}`,
      description: `拠点 ${siteName || "未接続"} / 観測値 ${record.observations.length} 件`,
      stroke: site ? "#1e88e5" : "#ef6c00",
      "stroke-width": site ? 4 : 3,
      "stroke-opacity": site ? 0.88 : 0.7,
    });
    return out;
  }

  function featureForObservation(record) {
    const out = cloneFeature(record.feature);
    const props = out.properties ||= {};
    const route = record.route;
    const site = route?.siteId ? relationCache.sites.get(route.siteId) : null;
    Object.assign(props, {
      relation_role: "observation",
      relation_label: "観測値",
      site_id: route?.siteId || "",
      route_id: record.routeId,
      site_name: site?.feature?.properties?.name || site?.feature?.properties?.title || "",
      relation_status: route ? "linked" : "missing-route",
      title: `観測値: ${props.name || props.title || props.value || record.routeId}`,
      description: route ? `路線 ${route.id} に接続` : `路線 ${record.routeId || "未指定"} が見つかりません`,
      "marker-color": route ? "#43a047" : "#ef6c00",
      "marker-symbol": route ? "circle" : "exclamation",
    });
    return out;
  }

  // featureForRoute/featureForObservation から参照する最新モデル。
  // モデル構築と FeatureCollection 生成を同じ rebuild 内で直列化する
  let relationCache = { sites: new Map(), routes: new Map(), observations: [] };

  function buildFeatureCollection(model) {
    relationCache = model;
    const features = [];
    for (const [siteId, record] of model.sites) {
      if (selectedSite && siteId !== selectedSite) continue;
      features.push(featureForSite(siteId, record));
    }
    for (const record of model.routes.values()) {
      if (selectedSite && record.siteId !== selectedSite) continue;
      features.push(featureForRoute(record));
    }
    for (const record of model.observations) {
      const siteId = record.route?.siteId || "";
      if (selectedSite && siteId !== selectedSite) continue;
      features.push(featureForObservation(record));
    }
    return {
      type: "FeatureCollection",
      properties: { source: "relational-mixed-layers", generatedAt: new Date().toISOString() },
      features,
    };
  }

  async function writeOutput(fc) {
    if (outputRef && outputMode === "plugin" && api.setPluginLayerData) {
      const ok = await api.setPluginLayerData(outputRef.id, fc);
      if (ok) return true;
      if (api.removePluginLayer) await api.removePluginLayer(outputRef.id);
      outputRef = null;
      outputMode = "";
    }
    if (outputRef && outputMode === "data" && api.removeDataLayer) {
      await api.removeDataLayer(outputRef.id || outputRef.title || cfg.outputTitle);
      outputRef = null;
    }
    if (!outputRef && api.registerPluginLayer) {
      const item = await api.registerPluginLayer({
        title: cfg.outputTitle,
        format: "geojson",
        data: fc,
        visible: true,
        attribution: "relational-mixed-layers plugin",
      }, manifest.id);
      if (item) {
        outputRef = item;
        outputMode = "plugin";
        return true;
      }
    }
    if (!outputRef && api.addDataLayer) {
      outputRef = await api.addDataLayer(cfg.outputTitle, fc);
      outputMode = "data";
    }
    return !!outputRef;
  }

  function sourceChanges(visible) {
    return [cfg.siteLayer, cfg.routeLayer, cfg.observationLayer]
      .filter(Boolean)
      .map(name => ({ name, visible }));
  }
  const setSourcesVisible = visible => {
    const changes = sourceChanges(visible);
    if (api.setLayersVisible) api.setLayersVisible(changes);
    else for (const change of changes) api.setLayerVisible?.(change.name, visible);
  };

  async function rebuild() {
    if (!active || building) return;
    outputRemovedManually = false;
    building = true;
    try {
      const model = await relationModel();
      if (!active) return;
      if (model.missing) {
        setStatus(`入力レイヤ待ち: ${model.missing.join(" / ")}`);
        scheduleRetry();
        return;
      }
      const fc = buildFeatureCollection(model);
      const ok = await writeOutput(fc);
      if (!active) return;
      if (!ok) {
        setStatus("統合レイヤを作成できません（このエンジンの動的レイヤAPIが未対応）");
        return;
      }
      if (cfg.hideSources) setSourcesVisible(false);
      renderPanel(model, fc);
    } catch (error) {
      console.error("[relational-mixed-layers] 合成失敗", error);
      setStatus(`合成失敗: ${error?.message || error}`);
    } finally {
      building = false;
    }
  }

  function scheduleRetry() {
    if (!active || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = 0;
      void rebuild();
    }, 900);
  }

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
  }

  function renderPanel(model, fc) {
    const counts = { site: 0, route: 0, observation: 0, orphan: 0 };
    const kinds = new Set();
    for (const feature of fc.features) {
      const role = feature.properties?.relation_role;
      if (role && counts[role] != null) counts[role]++;
      if (String(feature.properties?.relation_status || "").startsWith("missing")) counts.orphan++;
      kinds.add(geometryKind(feature));
    }
    setStatus(selectedSite
      ? `拠点 ${selectedSite} に絞込中。地図上の統合レイヤは選択範囲だけに再生成されます`
      : "A/B/C を1つの混合ジオメトリ論理レイヤとして表示中");
    if (countEl) {
      countEl.innerHTML = `
        <span class="rl-chip site">拠点 ${counts.site}</span>
        <span class="rl-chip route">路線 ${counts.route}</span>
        <span class="rl-chip obs">観測値 ${counts.observation}</span>
        ${counts.orphan ? `<span class="rl-chip warn">未接続 ${counts.orphan}</span>` : ""}
        <span class="rl-chip" style="background:#607d8b">${[...kinds].join("+")}</span>`;
    }
    if (!siteListEl) return;
    siteListEl.textContent = "";
    const all = document.createElement("button");
    all.type = "button";
    all.className = `rl-site${selectedSite ? "" : " active"}`;
    all.innerHTML = `<span>▣</span><span>すべての拠点</span><small>${model.sites.size} 件</small>`;
    all.addEventListener("click", () => { selectedSite = ""; void rebuild(); });
    siteListEl.append(all);
    for (const [siteId, record] of model.sites) {
      const props = record.feature.properties || {};
      const row = document.createElement("button");
      row.type = "button";
      row.className = `rl-site${selectedSite === siteId ? " active" : ""}`;
      row.dataset.siteId = siteId;
      row.innerHTML = `<span>●</span><span>${esc(props.name || props.title || siteId)}</span><small>線${record.routes.size} / 点${record.observations.length}</small>`;
      row.addEventListener("click", () => {
        selectedSite = selectedSite === siteId ? "" : siteId;
        void rebuild();
      });
      siteListEl.append(row);
    }
  }

  const panelEntry = api.registerPanel?.({
    id: "relational-mixed-layers",
    title: options.title || "リレーション可視化",
    icon: "🔗",
    after: options.after || "layers",
    onInit(panel) {
      panel.append(style);
      const toolbar = document.createElement("div");
      toolbar.className = "rl-toolbar";
      const makeButton = (id, text, fn) => {
        const button = document.createElement("button");
        button.type = "button";
        button.id = id;
        button.textContent = text;
        button.addEventListener("click", fn);
        toolbar.append(button);
      };
      makeButton("rl-rebuild", "合成/更新", () => void rebuild());
      makeButton("rl-show-sources", "ソース表示", () => setSourcesVisible(true));
      makeButton("rl-hide-sources", "ソース非表示", () => setSourcesVisible(false));
      makeButton("rl-remove-output", "統合解除", () => void removeOutput());
      statusEl = document.createElement("div");
      statusEl.className = "rl-status";
      statusEl.id = "rl-status";
      statusEl.textContent = "入力レイヤを読み込んでいます";
      countEl = document.createElement("div");
      countEl.className = "rl-counts";
      countEl.id = "rl-counts";
      siteListEl = document.createElement("div");
      siteListEl.className = "rl-sites";
      siteListEl.id = "rl-sites";
      panel.append(toolbar, statusEl, countEl, siteListEl);
    },
    onShow() {
      if (!outputRef && !outputRemovedManually) scheduleRetry();
    },
  });

  if (!panelEntry) {
    console.warn("[relational-mixed-layers] registerPanel が使えません");
    return;
  }

  async function removeOutput() {
    if (!outputRef) return;
    if (outputMode === "plugin" && api.removePluginLayer) await api.removePluginLayer(outputRef.id);
    else if (api.removeDataLayer) await api.removeDataLayer(outputRef.id || outputRef.title || cfg.outputTitle);
    outputRef = null;
    outputMode = "";
    outputRemovedManually = true;
    setStatus("統合レイヤを解除しました");
  }

  // レイヤロードは非同期なので、初回は少し待って合成する。入力差し替え時は
  // パネルの「合成/更新」または project イベント後の遅延合成で追従する
  const delayedRebuild = () => {
    if (!active) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = 0;
      void rebuild();
    }, 500);
  };
  retryTimer = setTimeout(() => {
    retryTimer = 0;
    void rebuild();
  }, 350);
  api.on?.("project-changed", delayedRebuild);

  api.registerPlugin?.({
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    dispose() {
      active = false;
      api.off?.("project-changed", delayedRebuild);
      clearTimeout(retryTimer);
      void removeOutput();
    },
  });
}
