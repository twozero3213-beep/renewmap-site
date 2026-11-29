(function () {
  "use strict";
  const model = window.RenewLivability;
  const $ = (id) => document.getElementById(id);
  const form = $("lifeForm"), fields = $("lifeFields"), outcome = $("lifeOutcome"), note = $("lifeNote");
  const text = (tag, value) => Object.assign(document.createElement(tag), { textContent: value });
  const filters = { category: $("lifeCategory"), slot: $("lifeSlot"), query: $("lifeQuery") };
  const siteId = new URLSearchParams(location.search).get("site");
  const siteRecords = new Map(), markerById = new Map(), drafts = new Map();
  let sites = [], currentSites = new Set(), current, map, markers, normalView, mapWarning = "";
  let db, saving = false;

  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("renewmap-livability", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("sites", { keyPath: "id" });
      request.onsuccess = () => {
        const opened = request.result;
        opened.onversionchange = () => {
          opened.close();
          db = null;
          renderDetail();
        };
        resolve(opened);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("다른 창에서 생활환경 기록을 쓰고 있습니다."));
    });
  }

  function storedSites(opened) {
    return new Promise((resolve, reject) => {
      const request = opened.transaction("sites").objectStore("sites").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function append(site, expected, input) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("sites", "readwrite", { durability: "strict" });
      const store = tx.objectStore("sites");
      const request = store.get(site.id);
      let result, cause;
      request.onsuccess = () => {
        try {
          const events = request.result?.events || [];
          if (events.length !== expected) {
            cause = Object.assign(new Error("다른 창에서 새 기록을 저장했습니다. 최신 기록을 확인해 주세요."), { latest: request.result });
            tx.abort();
            return;
          }
          result = { id: site.id, site, events: [...events, model.nextEvent(events, input, site)] };
          store.put(result);
        } catch (error) {
          cause = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(cause || tx.error || new Error("저장하지 못했습니다. 입력 내용을 그대로 두었습니다."));
    });
  }

  function selectedEvents() {
    return siteRecords.get(current?.id)?.events || [];
  }

  function choose(site, moveFocus = true) {
    if (saving || !site) return;
    if (current && !form.hidden) drafts.set(current.id, new FormData(form));
    current = site;
    if (moveFocus) {
      const address = new URL(location.href);
      address.searchParams.set("site", site.id);
      history.replaceState(null, "", address);
      $("lifeStatus").textContent = "";
    }
    renderList();
    renderDetail();
    if (moveFocus) $("lifeName").focus();
  }

  function initMap() {
    if (!window.L || !sites.some((s) => s.lat !== null)) {
      $("lifeMapNote").textContent = "목록에서 확인할 장소를 선택할 수 있습니다.";
      return;
    }
    $("lifeMap").hidden = false;
    map = L.map("lifeMap", { scrollWheelZoom: false, attributionControl: false }).setView([35.19, 129.07], 10);
    L.control.attribution({ prefix: false }).addTo(map).addAttribution("리뉴맵 공개 시·군·구 경계 · Leaflet");
    markers = L.layerGroup().addTo(map);
    normalView = map.getBounds();
    fetch("../data/national/sigungu.geojson").then((response) => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    }).then((geo) => {
      const bounds = L.geoJSON(geo, {
        filter: (feature) => /^21/.test(feature.properties.code),
        interactive: false,
        style: { color: "#74877a", weight: 1, fillColor: "#f1f3eb", fillOpacity: 0.55 },
      }).addTo(map).bringToBack().getBounds();
      if (bounds.isValid()) {
        normalView = bounds;
        if (!current || current.lat === null) map.fitBounds(bounds, { padding: [8, 8] });
      }
    }).catch(() => {
      mapWarning = "경계 지도를 불러오지 못했습니다. ";
      renderList();
    });
  }

  function renderList() {
    const views = model.find(sites, Object.fromEntries(Object.entries(filters).map(([key, el]) => [key, el.value])));
    $("lifeOutsideFilter").hidden = !current || views.some((site) => site.id === current.id);
    $("lifeCount").textContent = views.length
      ? "공개 자료와 기기 기록에서 " + views.length + "곳"
      : "조건에 맞는 장소가 없습니다.";
    $("lifeResults").replaceChildren(...views.map((site) => {
      const row = text("li", ""), button = text("button", site.name);
      button.type = "button";
      button.dataset.site = site.id;
      if (site.id === current?.id) button.setAttribute("aria-current", "true");
      const record = siteRecords.get(site.id);
      button.append(text("small", [site.district, model.labels[site.category],
        site.lat === null ? "주소·구간 안내" : "", !currentSites.has(site.id) ? "이전 공개 자료" : "",
        record?.events.length ? model.progress(record.events).label : ""].filter(Boolean).join(" · ")));
      button.addEventListener("click", () => choose(site));
      row.append(button);
      return row;
    }));
    if (!map) return;
    markers.clearLayers();
    markerById.clear();
    for (const site of views) {
      if (site.lat === null) continue;
      const selected = site.id === current?.id;
      const dot = L.circleMarker([site.lat, site.lng], {
        radius: selected ? 8 : 5, color: selected ? "#17221f" : "#fff", weight: 2,
        fillColor: "#085760", fillOpacity: 1,
      }).addTo(markers);
      dot.bindTooltip(text("span", site.name + (site.category === "walk" ? " · 확인 위치" : "")));
      dot.on("click", () => choose(site));
      markerById.set(site.id, dot);
    }
    if (current?.lat != null && markerById.has(current.id)) map.setView([current.lat, current.lng], 14, { animate: false });
    else if (filters.query.value.trim() && markerById.size) {
      map.fitBounds(L.latLngBounds([...markerById.values()].map((pin) => pin.getLatLng())),
        { maxZoom: 15, padding: [24, 24], animate: false });
    } else if (normalView?.isValid()) map.fitBounds(normalView, { padding: [8, 8], animate: false });
    $("lifeMapNote").textContent = mapWarning + (views.some((site) => site.lat === null)
      ? "공개좌표가 있는 장소를 지도에 표시합니다. 주소와 구간 안내는 목록에서 확인하세요."
      : "지도 점이나 목록에서 장소를 고를 수 있습니다.");
  }

  function optional(label, field, value) {
    $(label).hidden = $(field).hidden = !value;
    $(field).textContent = value || "";
  }

  function sourceItem(source, label) {
    const row = text("li", label ? label + " · " : "");
    const date = source.date ? [source.dateKind, source.date].filter(Boolean).join(" ") : "";
    const anchor = text("a", [source.title, date].filter(Boolean).join(" · ") + " (새 탭)");
    anchor.href = source.url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    row.append(anchor);
    return row;
  }

  function renderDetail() {
    $("lifeDetails").hidden = !current;
    if (!current) return;
    $("lifeName").textContent = current.name;
    $("lifeAddress").textContent = current.address;
    $("lifePosition").textContent = current.position || (current.lat === null ? "주소·구간으로 확인" : "공개 자료의 위치");
    $("lifeReference").textContent = current.reference;
    optional("lifeHoursLabel", "lifeHours", current.hours);
    optional("lifeTermsLabel", "lifeTerms", current.conditions);
    $("lifeSource").href = current.source.url;
    $("lifeSource").textContent = current.source.agency + " · " + current.source.title + " (새 탭)";
    $("lifeBasis").textContent = current.source.dateKind + " " + current.source.date;
    const sources = (current.relatedSources || []).map((source) => sourceItem(source));
    if (current.positionSource) sources.push(sourceItem(current.positionSource, "지도 위치"));
    if (current.accessSource) sources.push(sourceItem(current.accessSource, "이용 조건"));
    $("lifeSupporting").hidden = !sources.length;
    $("lifeSupporting").open = false;
    $("lifeSupportingList").replaceChildren(...sources);
    const events = selectedEvents(), { phase, label } = model.progress(events);
    $("lifeState").textContent = label;
    $("lifePhase").textContent = model.phases[phase];
    $("lifePrompt").textContent = phase === "action" ? "현장에서 진행한 조치와 바뀐 점을 적어 주세요."
      : phase === "recheck" ? "조치한 곳을 다시 확인하고 지금의 통행·이용 결과를 적어 주세요."
      : "현장에서 본 통행·이용 상태와 확인한 불편을 적어 주세요.";
    $("lifeSave").textContent = model.phases[phase] + " 저장";
    $("lifeOutcomeLabel").hidden = outcome.disabled = phase === "action";
    const draft = drafts.get(current.id);
    $("lifeDay").max = model.today();
    $("lifeDay").min = events.at(-1)?.day || "";
    $("lifeDay").value = draft?.get("day") || model.today();
    outcome.value = draft?.get("outcome") || "";
    note.value = draft?.get("note") || "";
    form.hidden = !db;
    $("lifeLog").hidden = !events.length;
    $("lifeHistory").replaceChildren(...events.map((event) => {
      const row = text("li", "");
      row.append(text("strong", [event.day, model.phases[event.phase], model.outcomes[event.outcome]].filter(Boolean).join(" · ")),
        text("p", event.note));
      const sourceLink = text("a", event.proof.agency + " · " + event.proof.dateKind + " " + event.proof.date + " (새 탭)");
      sourceLink.href = event.proof.url;
      sourceLink.rel = "noopener noreferrer";
      sourceLink.target = "_blank";
      row.append(sourceLink);
      return row;
    }));
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving || !db || !current) return;
    const submitted = new FormData(form);
    const input = Object.fromEntries(submitted);
    const expected = selectedEvents().length;
    try {
      model.nextEvent(selectedEvents(), input, current);
      saving = fields.disabled = true;
      const updated = await append(current, expected, input);
      siteRecords.set(current.id, updated);
      drafts.delete(current.id);
      renderList();
      renderDetail();
      $("lifeStatus").textContent = model.phases[updated.events.at(-1).phase] + " 내용을 저장했습니다.";
    } catch (error) {
      if (error.latest) {
        drafts.set(current.id, submitted);
        siteRecords.set(current.id, error.latest);
        renderList();
        renderDetail();
      }
      $("lifeStatus").textContent = error.message || "기록을 저장하지 못했습니다.";
    } finally {
      saving = fields.disabled = false;
    }
  });

  for (const [key, el] of Object.entries(filters)) el.addEventListener(key === "query" ? "input" : "change", renderList);

  const catalog = fetch("../data/livability_busan.json").then((response) => {
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }).then(model.validSites);
  const records = Promise.resolve().then(openDB).then(async (opened) => {
    const all = await storedSites(opened);
    db = opened;
    return all;
  });
  Promise.allSettled([catalog, records]).then(([published, local]) => {
    const visible = new Map();
    if (published.status === "fulfilled") {
      for (const site of published.value) visible.set(site.id, site);
      currentSites = new Set(visible.keys());
    }
    if (local.status === "fulfilled") for (const entry of local.value) {
      if (!entry.site || !Array.isArray(entry.events)) continue;
      if (!visible.has(entry.id)) visible.set(entry.id, entry.site);
      siteRecords.set(entry.id, entry);
    }
    sites = [...visible.values()];
    initMap();
    if (siteId && visible.has(siteId)) choose(visible.get(siteId), false);
    else renderList();
    if (published.status === "rejected") $("lifeStatus").textContent = "공개 자료를 불러오지 못했습니다. 기기에 남은 기록을 볼 수 있습니다.";
    else if (siteId && !visible.has(siteId)) $("lifeStatus").textContent = "이 주소의 장소를 찾지 못했습니다. 목록에서 다시 선택해 주세요.";
    if (local.status === "rejected") $("lifeStatus").textContent += " 기기 저장소를 열지 못해 기록을 저장할 수 없습니다.";
  });
})();
