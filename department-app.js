(function () {
  "use strict";
  const model = window.RenewDepartment;
  const byId = (id) => document.getElementById(id);
  const role = byId("deptRole"), region = byId("deptArea");
  const status = byId("deptStatus"), mapStatus = byId("deptMapStatus");
  const cards = byId("deptCards"), detail = byId("deptDetail");
  const rowFilter = byId("deptRowFilter");
  const exportButton = byId("deptExport"), exportStatus = byId("deptExportStatus");
  const shade = byId("shade-plan"), form = byId("shadeForm");
  const shelter = byId("shelterGap");
  const walkStairs = byId("walkStairs");
  const walkViews = ["construction", "transport"];
  const anchorViews = { "#shelterGap": ["safety"], "#shade-plan": ["safety"], "#walkStairs": walkViews };
  const results = byId("shadeResults"), shadeStatus = byId("shadeStatus"), clear = byId("shadeClear");
  const files = new Map(), cases = [];
  const efficiencyNumber = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 3 });
  const showEfficiency = (value) => value > 0 && value < 0.001 ? "0.001 미만" : efficiencyNumber.format(value);
  let home, areas, boundary, renderVersion = 0, activeButton, activeCard, example = false;
  let selection, partialView = false, writing = false;

  function element(tag, value) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    return node;
  }

  function anchor({ label, href }) {
    const url = new URL(href, location.href);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    const link = element("a");
    for (const part of label.split(/(\d{4}-\d{2}-\d{2})/)) {
      link.append(/^\d{4}-\d{2}-\d{2}$/.test(part) ? element("time", part) : part);
    }
    link.setAttribute("href", href);
    if (url.origin !== location.origin) link.rel = "noopener noreferrer";
    return link;
  }

  function sourceLink(entry) {
    const link = anchor(entry);
    if (!link) return null;
    const item = element("li");
    item.append(link);
    return item;
  }

  function row(values, heading = false) {
    const tr = element("tr");
    for (const value of values) {
      const cell = element(heading ? "th" : "td");
      if (heading) cell.scope = "col";
      cell.append(typeof value === "object" ? anchor(value) || value.label : value);
      tr.append(cell);
    }
    return tr;
  }

  function get(path) {
    if (!files.has(path)) {
      files.set(path, fetch("data/" + path).then((response) => {
        if (!response.ok) throw new Error(path + " " + response.status);
        return response.json();
      }).catch(() => {
        files.delete(path);
        return null;
      }));
    }
    return files.get(path);
  }

  function writeUrl(cardId, filterId) {
    const url = new URL(location.href);
    url.search = model.cardQuery(role.value, region.value, cardId, filterId);
    if (anchorViews[url.hash] && !anchorViews[url.hash].includes(role.value)) url.hash = "";
    if (url.href !== location.href) history.replaceState(null, "", url);
  }

  function refreshSelection() {
    const state = new URLSearchParams(location.search);
    return show(state.get("card"), false, state.get("fields"));
  }

  async function loadCardData(view, area) {
    const district = area !== model.city;
    let paths;
    if (view === "renewal") {
      paths = { buildings: "dashboard.json", index: "national/index.json", vacant: "vacant_busan.json",
        outlines: "bldg_outline/index.json", emd: district && "national/emd/" + area + ".json",
        living: district && "national/living/" + area + ".json", glance: !district && "national/glance.json" };
    } else if (view === "budget") {
      paths = { budget: "national/budget.json", triage: "national/redev_triage.json", livingIndex: "national/living/index.json" };
    } else if (view === "safety") {
      paths = { catalog: "livability_busan.json" };
    } else {
      paths = { catalog: "livability_busan.json", living: district && "national/living/" + area + ".json",
        livingIndex: "national/living/index.json", walkData: "national/walk_stairs.json" };
    }
    const resources = Object.entries(paths).filter(([, path]) => path);
    const loaded = await Promise.all(resources.map(async ([key, path]) => [key, await get(path)]));
    return { data: { home, ...Object.fromEntries(loaded) }, partial: loaded.some(([, value]) => !value) };
  }

  function drawTable(card) {
    const { filter, rows } = model.tableSelection(card, rowFilter.value);
    byId("deptDetailTable").hidden = !rows.length;
    byId("deptDetailCaption").textContent = card.label + (filter ? " · " + filter.label + " " + rows.length + "곳" : " 상세");
    byId("deptDetailHead").replaceChildren(...(rows.length ? [row(card.headers, true)] : []));
    byId("deptDetailRows").replaceChildren(...rows.map((values) => row(values)));
    const empty = filter && card.rows.length > 0 && !rows.length;
    byId("deptEmpty").hidden = !empty;
    byId("deptEmpty").textContent = empty ? "이 조건으로 확인된 행정동이 없습니다." : "";
    writeUrl(card.id, filter?.id);
    const query = model.cardQuery(role.value, region.value, card.id, filter?.id);
    selection = { department: model.viewNames[role.value], area: areas.get(region.value).name, card, filter, rows,
      href: new URL("department.html?" + query + "#deptDetail", location.href).href };
    query.set("from", "department");
    byId("deptInquiry").href = "about.html?" + query + "#contact";
    exportStatus.textContent = "";
  }

  rowFilter.addEventListener("change", () => drawTable(activeCard));

  exportButton.addEventListener("click", async () => {
    if (!selection || writing) return;
    const chosen = selection;
    writing = exportButton.disabled = true;
    exportStatus.textContent = "선택한 지표의 근거표를 만들고 있습니다.";
    try {
      const XLSX = await window.loadRenewSheetJS();
      if (chosen !== selection) return;
      const book = window.departmentWorkbook(XLSX, { ...chosen, partial: partialView });
      const suffix = chosen.filter ? "-" + chosen.filter.label : "";
      XLSX.writeFile(book, ["리뉴맵", chosen.area, chosen.department, chosen.card.label + suffix].join("-") + ".xlsx", { compression: true });
      exportStatus.textContent = "근거표를 만들었습니다. 상세 목록 " + chosen.rows.length + "행을 담았습니다.";
    } catch {
      if (chosen === selection) exportStatus.textContent = "근거표를 만들 수 없습니다. 연결 상태를 확인한 뒤 다시 눌러 주세요.";
    } finally { writing = exportButton.disabled = false; }
  });

  function showDetail(card, button, focus = true, filterId) {
    activeButton?.setAttribute("aria-pressed", "false");
    activeButton = button;
    activeCard = card;
    button.setAttribute("aria-pressed", "true");
    const title = byId("deptDetailTitle");
    title.textContent = card.label + " 근거";
    byId("deptDetailBasis").textContent = card.basis;
    const rule = card.rule.replace(/\. (?=[가-힣A-Za-z0-9])/g, ".\n");
    const evidence = byId("deptEvidence");
    evidence.hidden = !card.sources;
    evidence.open = false;
    byId("deptDetailRule").hidden = Boolean(card.sources);
    byId("deptDetailRule").textContent = card.sources ? "" : rule;
    byId("deptEvidenceRule").textContent = card.sources ? rule : "";
    byId("deptSourceLinks").replaceChildren(...(card.sources || []).map(sourceLink).filter(Boolean));
    byId("deptDetailLinks").replaceChildren(...card.links.map(sourceLink).filter(Boolean));
    byId("deptRowOptions").hidden = !card.filters || !card.rows.length;
    rowFilter.replaceChildren(...(card.filters || []).map((item) => new Option(item.label + " (" + item.rows.length + "곳)", item.id)));
    if (card.filters?.some((item) => item.id === filterId)) rowFilter.value = filterId;
    drawTable(card);
    detail.hidden = false;
    if (focus) title.focus();
  }

  function makeCard(card) {
    const button = element("button");
    button.className = "dept-card";
    button.type = "button";
    button.dataset.card = card.id;
    button.setAttribute("aria-controls", "deptDetail");
    button.setAttribute("aria-pressed", "false");
    button.append(element("span", card.label), element("strong", card.value), element("small", card.basis));
    button.addEventListener("click", () => showDetail(card, button));
    const item = element("li");
    item.append(button);
    return item;
  }

  byId("deptDetailClose").addEventListener("click", () => {
    detail.hidden = true;
    activeButton.setAttribute("aria-pressed", "false");
    activeButton.focus();
    activeButton = activeCard = selection = null;
    writeUrl();
  });

  function updateMap(area) {
    if (!boundary) return;
    boundary.setStyle((feature) => {
      const selected = feature.properties.code === area.code;
      return { color: selected ? "#085760" : "#6b8079", weight: selected ? 3 : 1, fillColor: "#328b8c", fillOpacity: selected ? 0.45 : 0.11 };
    });
    mapStatus.textContent = area.code === model.city ? "부산 구·군 경계입니다. 지도나 위의 지역 선택에서 구·군을 고를 수 있습니다." :
      area.name + " 경계를 표시했습니다.";
  }

  async function show(cardId, focus = false, filterId) {
    if (!areas) return;
    const area = areas.get(region.value), view = role.value;
    const safety = view === "safety";
    const version = ++renderVersion;
    writeUrl(cardId, filterId);
    byId("main").dataset.view = view;
    byId("deptRetry").hidden = true;
    status.textContent = area.name + " 공개자료를 불러오고 있습니다.";
    detail.hidden = true;
    activeButton = activeCard = selection = null;
    cards.replaceChildren();
    cards.setAttribute("aria-busy", "true");
    shade.hidden = !safety;
    shelter.hidden = !safety;
    walkStairs.hidden = true;
    updateMap(area);
    const indicator = { renewal: "DECLINE_MET_COUNT", budget: "DECLINE_MET_COUNT", construction: "PARK_AREA_PER_CAPITA", transport: "BUS_STOP_DENSITY" };
    const mapHref = model.explore(area.code, safety ? "?layer=safety" : "?ind=" + indicator[view]);
    byId("deptMapLink").href = mapHref;
    const localCard = (id, label) => ({ label, href: "department.html?view=" + view + "&area=" + area.code + "&card=" + id });
    const actions = { safety: [
      { label: "행정동별 쉼터 빈틈 보기", href: "#shelterGap" },
      { label: "폭염 점검·조치와 월간 보고에서 구·군 고르기", href: "field/heat.html" },
      { label: "부산 전체 생활환경 현장 인계 열기", href: "field/livability.html#lifePendingTitle" },
      { label: "현장 사진 기록", href: "field/index.html" },
      { label: "그늘막 설치안 비교", href: "#shade-plan" },
    ], renewal: [
      model.triageLink(area.code),
      { label: "부산 생활환경 현장 점검과 인계", href: "field/livability.html" },
      { label: "공모 요건과 지원 사업", href: "programs.html" },
      { label: "주소를 입력해 구역과 건물 비교", href: "field/redev.html" },
      { label: "빈집·유휴공간 살피기", href: "field/idle.html" },
      localCard("age", "법정동별 건물 나이 근거 보기"),
      model.districtBudget(area.code),
    ], construction: [
      localCard("walk", "공개 보행 구간에서 현장 점검 시작"),
      { label: "생활권의 도시공원 지도", href: mapHref },
      { label: "부산 전체 생활환경 현장 인계", href: "field/livability.html#lifePendingTitle" },
    ], transport: [
      { label: "행정동별 정류장 밀도 지도", href: mapHref },
      localCard("pedestrian", "보행노인 사고 다발지역 자료"),
      localCard("walk", "현장 통행을 확인할 보행 구간"),
    ], budget: [
      localCard("overlap", "같은 동에서 확인한 분야 대조"),
      model.districtBudget(area.code), model.triageLink(area.code),
    ] };
    byId("deptActions").replaceChildren(...actions[view].map(sourceLink));
    const shelterReady = safety && (window.RenewShelterGap?.render(area.code, refreshSelection) || Promise.resolve(false));
    const loaded = await loadCardData(view, area.code);
    if (version !== renderVersion) return;
    const values = model.cardsFor(view, loaded.data, area);
    let partial = loaded.partial;
    if (walkViews.includes(view)) {
      walkStairs.hidden = false;
      const walkReady = window.RenewWalkStairs?.render(area, loaded.data.walkData);
      const walkLink = element("a", "고령 보행사고와 계단 비교");
      // 지표 카드를 열어 주소가 바뀌어도 선택한 필터를 유지하도록 같은 문서 안에서 이동한다.
      walkLink.href = "#walkStairs";
      const walkAction = element("li");
      walkAction.append(walkLink);
      byId("deptActions").prepend(walkAction);
      partial ||= !walkReady;
    }
    cards.replaceChildren(...values.map(makeCard));
    partialView = partial;
    cards.removeAttribute("aria-busy");
    const scopeLabel = area.name + " · " + role.selectedOptions[0].textContent + " 공개자료";
    status.textContent = scopeLabel +
      (partial ? " · 일부 자료를 불러오지 못했습니다." : "");
    byId("deptRetry").hidden = !partial;
    const selected = values.findIndex((card) => card.id === cardId);
    if (selected >= 0) showDetail(values[selected], cards.children[selected].firstElementChild, focus, filterId);
    else if (cardId) writeUrl();
    if (shelterReady && !(await shelterReady) && version === renderVersion) {
      partialView = true;
      status.textContent = scopeLabel + " · 일부 자료를 불러오지 못했습니다.";
      byId("deptRetry").hidden = false;
    }
    if (version === 1 && version === renderVersion && anchorViews[location.hash]?.includes(view)) byId(location.hash.slice(1)).scrollIntoView();
  }

  async function showMap() {
    const data = await get("national/sigungu-busan-overview.geojson");
    if (!data?.features?.length || !window.L) {
      mapStatus.textContent = "경계 지도를 불러오지 못했습니다. 위의 지역 선택과 아래의 동네 지도를 이용할 수 있습니다.";
      return;
    }
    const map = L.map("deptMap", { zoomSnap: 0, zoomControl: false, dragging: false, scrollWheelZoom: false,
      doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, attributionControl: false });
    boundary = L.geoJSON(data, { filter: (feature) => areas.has(feature.properties.code),
      onEachFeature: (feature, layer) => {
        layer.on("click", () => {
          region.value = feature.properties.code;
          void refreshSelection();
        });
        layer.bindTooltip(element("span", areas.get(feature.properties.code).name));
      } }).addTo(map);
    const bounds = boundary.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [10, 10] });
      for (const path of byId("deptMap").querySelectorAll(".leaflet-interactive")) path.setAttribute("tabindex", "-1");
      map.on("resize", () => map.fitBounds(bounds, { padding: [10, 10], animate: false }));
    }
    updateMap(areas.get(region.value));
  }

  function drawCases() {
    results.hidden = clear.disabled = cases.length === 0;
    byId("shadeRows").replaceChildren(...model.compareEfficiency(cases).map((entry, i) => row([
      (entry.example ? "가상 예시 " : "입력안 ") + (i + 1), entry.radius + "m", model.fmt(entry.elderWeight) + " / " + model.fmt(entry.childWeight),
      model.fmt(entry.weighted), model.fmt(entry.cost), showEfficiency(entry.raw),
      entry.score === null ? "비교점수 없음" : model.fmt(entry.score),
    ])));
  }

  byId("shadeExample").addEventListener("click", () => {
    for (const [name, value] of Object.entries({ total: 1200, elder: 280, child: 150, cost: 1800, elderWeight: 1.8, childWeight: 1.5, radius: 70 })) {
      form.elements[name].value = value;
    }
    example = true;
    shadeStatus.textContent = "가상 인구와 비용을 넣었습니다. 계산 버튼을 누르면 가상 비교안으로 표시합니다.";
  });
  clear.addEventListener("click", () => {
    cases.length = 0;
    form.reset();
    form.elements.total.removeAttribute("aria-invalid");
    example = false;
    drawCases();
    shadeStatus.textContent = "비교표를 비웠습니다.";
    form.elements.total.focus();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, Number(value)]));
    const result = model.efficiency({ ...values, example });
    if (!result) {
      shadeStatus.textContent = "고령자와 어린이의 합이 전체 인구를 넘지 않는지 확인해 주세요.";
      form.elements.total.setAttribute("aria-invalid", "true");
      form.elements.total.focus();
      return;
    }
    form.elements.total.removeAttribute("aria-invalid");
    cases.push(result);
    drawCases();
    const terms = model.fmt(result.total - result.elder - result.child) + " + " + model.fmt(result.elder) + " × " +
      model.fmt(result.elderWeight) + " + " + model.fmt(result.child) + " × " + model.fmt(result.childWeight);
    shadeStatus.textContent = (example ? "가상 예시" : "입력안") + " · 가중 인구 " + model.fmt(result.weighted) +
      " (" + terms + ") · 1만원당 " + showEfficiency(result.raw);
    for (const name of ["total", "elder", "child", "cost"]) form.elements[name].value = "";
    example = false;
  });

  async function start() {
    byId("deptRetry").hidden = true;
    home = await get("home_dashboard.json");
    if (!home) {
      status.textContent = "부산 공개자료를 불러오지 못했습니다. 다시 불러오거나 부산 동네 지도를 이용할 수 있습니다.";
      byId("deptRetry").hidden = false;
      role.disabled = true;
      return;
    }
    areas = new Map(home.areas.filter((area) => area.sido === "부산광역시").map((area) => [area.code, area]));
    role.replaceChildren(...Object.entries(model.viewNames).map(([key, name]) => new Option(name, key)));
    const params = new URLSearchParams(location.search);
    const requestedView = params.get("view");
    role.value = [...role.options].some((option) => option.value === requestedView) ? requestedView :
      anchorViews[location.hash]?.[0] || "renewal";
    for (const area of areas.values()) region.add(new Option(area.name, area.code));
    const defaultArea = walkViews.includes(role.value) ? model.city : "21090";
    region.value = areas.has(params.get("area")) ? params.get("area") : defaultArea;
    region.disabled = false;
    role.disabled = false;
    role.addEventListener("change", () => show());
    region.addEventListener("change", refreshSelection);
    void show(params.get("card"), true, params.get("fields"));
    void showMap();
  }

  byId("deptRetry").addEventListener("click", () => areas ? refreshSelection() : start());
  void start();
})();
