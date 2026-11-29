(function () {
  "use strict";
  const model = window.RenewLivability;
  const $ = (id) => document.getElementById(id);
  const form = $("lifeForm"), fields = $("lifeFields"), outcome = $("lifeOutcome"), note = $("lifeNote");
  const handoffFile = $("lifeFile"), handoffStatus = $("lifeHandoffStatus");
  const text = (tag, value) => Object.assign(document.createElement(tag), { textContent: value });
  const filters = { category: $("lifeCategory"), slot: $("lifeSlot"), query: $("lifeQuery") };
  const siteId = new URLSearchParams(location.search).get("site");
  const siteRecords = new Map(), markerById = new Map(), drafts = new Map();
  let sites = [], currentSites = new Set(), current, map, markers, normalView, mapWarning = "";
  let db, saving = false, reviewed, returnPacket, fileChoice = 0, fromHandoff = false;
  let residentNote = "";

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
          renderHandoff();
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

  function applyHandoff(review) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("sites", "readwrite", { durability: "strict" });
      const store = tx.objectStore("sites");
      const request = store.getAll();
      let result, cause;
      request.onsuccess = () => {
        try {
          const existing = new Map(request.result.map((row) => [row.id, row]));
          const plan = model.planHandoff(review.map(({ entry }) => entry), existing);
          if (plan.some((row, i) => row.conflict || row.missingBase || row.extra.length !== review[i].extra.length)) {
            throw new Error("다른 창에서 기록이 바뀌었습니다. 파일을 다시 열어 확인해 주세요.");
          }
          result = plan.filter(({ extra }) => extra.length).map(({ entry, previous, extra }) => ({
            id: entry.id,
            site: previous?.site || sites.find((site) => site.id === entry.id) || entry.site,
            events: [...(previous?.events || []), ...extra],
          }));
          for (const row of result) store.put(row);
        } catch (error) {
          cause = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(cause || new Error("인계 기록을 저장하지 못했습니다. 다시 시도해 주세요."));
    });
  }

  function selectedEvents() {
    return siteRecords.get(current?.id)?.events || [];
  }

  function choose(site, moveFocus = true, viaHandoff = false) {
    if (saving || !site) return;
    if (current && !form.hidden) drafts.set(current.id, new FormData(form));
    current = site;
    fromHandoff = viaHandoff;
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
        site.lat === null ? "주소·구간 안내" : "", !currentSites.has(site.id) ? (site.fromHandoff ? "인계 파일 자료" : "이전 공개 자료") : "",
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

  function proofLink(proof) {
    const anchor = text("a", [proof.agency, proof.dateKind + " " + proof.date].join(" · ") + " (새 탭)");
    anchor.title = proof.title;
    anchor.href = proof.url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    return anchor;
  }

  function eventRow(event) {
    const row = text("li", "");
    row.append(text("strong", [event.day, model.phases[event.phase], model.outcomes[event.outcome]].filter(Boolean).join(" · ")),
      text("p", event.note), proofLink(event.proof));
    return row;
  }

  function previewHistory(label, events) {
    const list = document.createElement("ol");
    list.className = "life-history";
    list.append(...events.map(eventRow));
    const detail = document.createElement("details");
    const summary = text("summary", label);
    detail.append(summary, list);
    detail.addEventListener("toggle", () => {
      if (detail.open && document.activeElement === summary) summary.scrollIntoView({ block: "nearest" });
    });
    return detail;
  }

  function handoffRow(site, events, description, selectable) {
    const row = text("li", "");
    const name = text(selectable ? "button" : "strong", site.name);
    const last = events.at(-1);
    if (selectable) {
      name.type = "button";
      name.dataset.handoffSite = site.id;
      name.addEventListener("click", () => choose(site, true, true));
    }
    row.append(name, text("p", [site.district, description, "최근 기록 " + last.day].join(" · ")), proofLink(last.proof));
    return row;
  }

  function renderHandoff() {
    const pending = model.pending(siteRecords.values());
    const action = pending.filter(({ events }) => model.progress(events).phase === "action").length;
    $("lifePendingCount").textContent = "미조치 " + action + "곳 · 재확인 " + (pending.length - action) + "곳";
    $("lifePendingStatus").textContent = !db ? "기기 저장소를 열 수 없습니다."
      : pending.length ? "" : "이 브라우저에 미조치·재확인할 장소가 없습니다. 받은 인계 파일을 열어 이어서 처리할 수 있습니다.";
    $("lifePending").hidden = !pending.length;
    $("lifePending").replaceChildren(...pending.map(({ id, site, events }) =>
      handoffRow(sites.find((candidate) => candidate.id === id) || site, events, model.progress(events).label, true)));
    const scope = $("lifeExportScope");
    const selected = scope.value;
    scope.replaceChildren(new Option("미조치·재확인 전체", ""), ...pending.map(({ site, id }) =>
      new Option(sites.find((candidate) => candidate.id === id)?.name || site.name, id)));
    scope.value = pending.some(({ id }) => id === selected) ? selected : "";
    scope.disabled = $("lifeExport").disabled = !db || !pending.length;
    handoffFile.disabled = !db;
  }

  function clearPreview() {
    ++fileChoice;
    reviewed = returnPacket = null;
    $("lifePreview").hidden = $("lifeImport").disabled = true;
    $("lifeReturnActions").hidden = true;
    $("lifePreviewFile").textContent = "";
    $("lifePreviewRows").replaceChildren();
  }

  function showApplied(entries) {
    $("lifeAppliedList").replaceChildren(...entries.map(({ id, site, events }) =>
      handoffRow(sites.find((candidate) => candidate.id === id) || site, events, "재확인 완료", true)));
    const publicPlaces = new Map(sites.filter((site) => currentSites.has(site.id)).map((site) => [site.id, site]));
    residentNote = model.residentSummary(entries, publicPlaces);
    $("lifeResidentSummary").hidden = $("lifeResidentHint").hidden = !residentNote;
    $("lifeApplied").hidden = false;
  }

  function saveTransfer(file, label, tooLarge) {
    const blob = new Blob([JSON.stringify(file)], { type: "application/json" });
    if (blob.size > model.handoffLimit) throw new Error(tooLarge);
    window.RenewSave.saveFile("리뉴맵-부산-생활환경-" + label + "-" + model.today() + ".json", [blob], blob.type);
  }

  $("lifeExport").addEventListener("click", async () => {
    if (!db || saving) return;
    const selected = $("lifeExportScope").value;
    try {
      const stored = await storedSites(db);
      const file = model.makeHandoff(selected ? stored.filter(({ id }) => id === selected) : stored);
      if (!file.records.length) {
        handoffStatus.textContent = "현재 기기에 인계할 미조치·재확인 기록이 없습니다.";
        return;
      }
      model.readHandoff(file);
      saveTransfer(file, "인계", selected ? "한 장소의 인계 기록이 2MB를 넘습니다."
        : "전체 인계 기록이 2MB를 넘습니다. 장소를 하나씩 골라 받아 주세요.");
      handoffStatus.textContent = "인계 파일에 " + file.records.length + "곳의 기록을 담았습니다.";
    } catch (error) {
      handoffStatus.textContent = error.message || "인계 파일을 만들지 못했습니다.";
    }
  });

  handoffFile.addEventListener("change", async () => {
    clearPreview();
    $("lifeApplied").hidden = true;
    handoffStatus.textContent = "";
    const file = handoffFile.files[0], choice = fileChoice;
    handoffFile.value = "";
    if (!file || !db || saving) return;
    try {
      if (file.size > model.handoffLimit) throw new Error("2MB 이하의 인계 또는 완료 결과 파일을 선택해 주세요.");
      const data = JSON.parse(await file.text());
      const local = new Map((await storedSites(db)).map((row) => [row.id, row]));
      if (choice !== fileChoice) return;
      const receivedResult = model.isReturnFile(data);
      const entries = receivedResult ? model.readReturn(data, local) : model.readHandoff(data);
      reviewed = model.planHandoff(entries, local);
      const conflict = reviewed.some((row) => row.conflict);
      if (!receivedResult && !conflict) returnPacket = model.makeReturn(reviewed);
      const completed = new Map((returnPacket?.records || []).map((row) => [row.id, row]));
      $("lifePreviewRows").replaceChildren(...reviewed.map(({ entry, extra, conflict, conflictAt, previous }) => {
        const site = sites.find((candidate) => candidate.id === entry.id) || entry.site;
        const completion = completed.get(entry.id);
        if (completion) {
          const row = handoffRow(site, completion.events, "재확인 완료 · 돌려줄 기록 " + completion.events.length + "건", false);
          row.append(previewHistory("돌려줄 기록 내용", completion.events));
          return row;
        }
        const alreadyReceived = !receivedResult && !conflict && !extra.length;
        const summaryEvents = alreadyReceived ? previous.events : entry.events;
        const phase = model.progress(summaryEvents).label;
        const change = conflict ? "내용이 다른 기기 기록 있음"
          : extra.length ? "기록 " + extra.length + "건 추가"
          : alreadyReceived ? "돌려줄 완료 결과 없음" : "이미 포함된 기록";
        const row = handoffRow(site, summaryEvents, phase + " · " + change, false);
        if (extra.length) row.append(previewHistory("추가할 기록 내용", extra));
        if (conflict) {
          const detail = document.createElement("details");
          const local = text("ul", ""), received = text("ul", "");
          local.className = received.className = "life-history";
          local.append(eventRow(previous.events[conflictAt]));
          received.append(eventRow(entry.events[conflictAt]));
          detail.append(text("summary", (conflictAt + 1) + "번째 다른 기록 비교"),
            text("strong", "이 브라우저의 기록"), local,
            text("strong", "받은 파일의 기록"), received);
          row.append(detail);
        }
        return row;
      }));
      $("lifePreview").hidden = false;
      $("lifePreviewTitle").textContent = receivedResult ? "받은 완료 결과 확인" : "받은 인계 기록 확인";
      $("lifePreviewFile").textContent = file.name;
      $("lifeImport").textContent = receivedResult ? "완료 결과 추가" : "기록 추가";
      $("lifeReturnActions").hidden = !completed.size;
      $("lifeReturnScopeLabel").hidden = completed.size < 2;
      $("lifeReturnScope").replaceChildren(new Option("완료 결과 전체", ""), ...Array.from(completed.values(), ({ id, site }) =>
        new Option(sites.find((candidate) => candidate.id === id)?.name || site.name, id)));
      $("lifeImport").disabled = conflict || !reviewed.some((row) => row.extra.length);
      if (conflict) handoffStatus.textContent = "내용이 다른 기록이 있어 추가를 멈췄습니다. 차이를 확인하고 보낸 담당자와 대조해 주세요.";
      else if (completed.size) handoffStatus.textContent = ($("lifeImport").disabled ? "이미 포함된 기록입니다. " : "") +
        completed.size + "곳의 완료 결과를 돌려줄 수 있습니다.";
      else if ($("lifeImport").disabled) {
        handoffStatus.textContent = receivedResult ? "이미 포함된 완료 결과입니다."
          : "이미 포함된 기록입니다. 돌려줄 완료 결과는 아직 없습니다.";
        if (receivedResult) showApplied(entries);
      }
      else handoffStatus.textContent = receivedResult ? "기존 이력을 보존하고 새 완료 기록만 추가합니다."
        : "추가할 내용을 확인한 뒤 기록 추가를 눌러 주세요.";
      $("lifePreviewTitle").focus();
    } catch (error) {
      if (choice === fileChoice) {
        handoffFile.value = "";
        handoffStatus.textContent = error instanceof SyntaxError || error instanceof TypeError
          ? "인계 또는 완료 결과 파일의 형식을 확인해 주세요." : error.message || "파일을 읽지 못했습니다.";
      }
    }
  });

  $("lifeExportResult").addEventListener("click", () => {
    if (!returnPacket?.records.length || saving) return;
    try {
      const selected = $("lifeReturnScope").value;
      const records = selected ? returnPacket.records.filter(({ id }) => id === selected) : returnPacket.records;
      saveTransfer({ ...returnPacket, records }, "완료결과", selected || records.length === 1
        ? "한 장소의 완료 결과가 2MB를 넘습니다." : "전체 완료 결과가 2MB를 넘습니다. 장소를 하나씩 골라 받아 주세요.");
      handoffStatus.textContent = "완료 결과 파일에 " + records.length + "곳을 담았습니다. 처음 인계한 담당자에게 전달해 주세요.";
    } catch (error) {
      handoffStatus.textContent = error.message || "완료 결과 파일을 만들지 못했습니다.";
    }
  });

  $("lifeResidentSummary").addEventListener("click", () => {
    if (!residentNote) return;
    window.RenewSave.saveFile("리뉴맵-부산-생활환경-주민안내-" + model.today() + ".txt", ["\uFEFF", residentNote], "text/plain;charset=utf-8");
    handoffStatus.textContent = "주민 안내용 요약을 받았습니다.";
  });

  $("lifeCancelImport").addEventListener("click", () => {
    clearPreview();
    handoffFile.value = handoffStatus.textContent = "";
    handoffFile.focus();
  });

  $("lifeReturn").addEventListener("click", () => {
    $("lifeHandoff").open = true;
    const item = $("lifePending").querySelector('[data-handoff-site="' + current.id + '"]');
    const applied = !$("lifeApplied").hidden && $("lifeAppliedList").querySelector('[data-handoff-site="' + current.id + '"]');
    (item || applied || $("lifePendingTitle")).focus();
  });

  $("lifeImport").addEventListener("click", async () => {
    if (!reviewed || !db || saving || $("lifeImport").disabled) return;
    const review = reviewed, previousPhase = model.progress(selectedEvents()).phase;
    const receivedResult = review[0].entry.baseCount !== undefined;
    const draft = current && !form.hidden ? new FormData(form) : null;
    saving = fields.disabled = handoffFile.disabled = $("lifeImport").disabled = $("lifeCancelImport").disabled = true;
    try {
      const result = await applyHandoff(review);
      for (const row of result) {
        siteRecords.set(row.id, row);
        if (!sites.some((site) => site.id === row.id)) sites.push(row.site);
      }
      if (draft) {
        if (model.progress(selectedEvents()).phase !== previousPhase) draft.delete("outcome");
        drafts.set(current.id, draft);
      }
      clearPreview();
      handoffFile.value = "";
      renderList();
      renderDetail();
      renderHandoff();
      if (receivedResult) {
        showApplied(review.map(({ entry }) => entry));
        handoffStatus.textContent = result.length + "곳의 완료 결과를 기존 이력에 추가했습니다.";
      } else handoffStatus.textContent = result.length + "곳의 인계 기록을 추가했습니다. 이어서 처리할 장소를 선택해 주세요.";
      if (draft?.get("note") && model.progress(selectedEvents()).phase !== previousPhase) {
        $("lifeStatus").textContent = "인계 뒤 다음 단계가 바뀌었습니다. 남겨 둔 메모를 확인한 뒤 저장해 주세요.";
      }
      $(receivedResult ? "lifeAppliedTitle" : "lifePendingTitle").focus();
    } catch (error) {
      clearPreview();
      handoffFile.value = "";
      handoffStatus.textContent = error.message || "인계 기록을 추가하지 못했습니다.";
      handoffFile.disabled = !db;
      handoffFile.focus();
    } finally {
      saving = fields.disabled = $("lifeCancelImport").disabled = false;
      handoffFile.disabled = !db;
    }
  });

  function renderDetail() {
    $("lifeDetails").hidden = !current;
    if (!current) return;
    $("lifeReturn").hidden = !fromHandoff;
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
    $("lifeHistory").replaceChildren(...events.map(eventRow));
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
      renderHandoff();
      $("lifeStatus").textContent = model.phases[updated.events.at(-1).phase] + " 내용을 저장했습니다.";
    } catch (error) {
      if (error.latest) {
        drafts.set(current.id, submitted);
        siteRecords.set(current.id, error.latest);
        renderList();
        renderDetail();
        renderHandoff();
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
    renderHandoff();
    initMap();
    if (siteId && visible.has(siteId)) choose(visible.get(siteId), false);
    else renderList();
    if (published.status === "rejected") $("lifeStatus").textContent = "공개 자료를 불러오지 못했습니다. 기기에 남은 기록을 볼 수 있습니다.";
    else if (siteId && !visible.has(siteId)) $("lifeStatus").textContent = "이 주소의 장소를 찾지 못했습니다. 목록에서 다시 선택해 주세요.";
    if (local.status === "rejected") $("lifeStatus").textContent += " 기기 저장소를 열지 못해 기록을 저장할 수 없습니다.";
  });
})();
