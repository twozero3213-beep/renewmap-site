(function () {
  "use strict";
  const model = window.RenewDepartment;
  const byId = (id) => document.getElementById(id);
  const role = byId("deptRole"), region = byId("deptArea");
  const status = byId("deptStatus"), mapStatus = byId("deptMapStatus");
  const cards = byId("deptCards"), detail = byId("deptDetail");
  const shade = byId("shade-plan"), form = byId("shadeForm");
  const results = byId("shadeResults"), shadeStatus = byId("shadeStatus"), clear = byId("shadeClear");
  const files = new Map(), cases = [];
  const efficiencyNumber = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 3 });
  const showEfficiency = (value) => value > 0 && value < 0.001 ? "0.001 미만" : efficiencyNumber.format(value);
  let home, areas, boundary, renderVersion = 0, activeButton, example = false;

  function element(tag, value) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    return node;
  }

  function anchor({ label, href }) {
    const url = new URL(href, location.href);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    const link = element("a", label);
    link.href = url.href;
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

  function showDetail(card, button) {
    activeButton?.setAttribute("aria-pressed", "false");
    activeButton = button;
    button.setAttribute("aria-pressed", "true");
    const title = byId("deptDetailTitle");
    title.textContent = card.label + " 근거";
    byId("deptDetailBasis").textContent = card.basis;
    byId("deptDetailRule").textContent = card.rule;
    byId("deptDetailLinks").replaceChildren(...card.links.map(sourceLink).filter(Boolean));
    const hasRows = Boolean(card.rows?.length);
    byId("deptDetailTable").hidden = !hasRows;
    byId("deptDetailCaption").textContent = card.label + " 상세";
    byId("deptDetailHead").replaceChildren(...(hasRows ? [row(card.headers, true)] : []));
    byId("deptDetailRows").replaceChildren(...(hasRows ? card.rows.map((values) => row(values)) : []));
    detail.hidden = false;
    title.focus();
  }

  function makeCard(card) {
    const button = element("button");
    button.className = "dept-card";
    button.type = "button";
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
    activeButton = null;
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

  async function show() {
    if (!areas) return;
    const area = areas.get(region.value), view = role.value;
    const safety = view === "safety";
    const version = ++renderVersion;
    const url = new URL(location.href);
    url.search = new URLSearchParams({ view, area: area.code });
    history.replaceState(null, "", url);
    status.textContent = area.name + " 공개자료를 불러오고 있습니다.";
    detail.hidden = true;
    activeButton = null;
    cards.replaceChildren();
    cards.setAttribute("aria-busy", "true");
    shade.hidden = !safety;
    updateMap(area);
    const mapHref = model.explore(area.code, safety ? "?layer=safety" : "?ind=DECLINE_MET_COUNT");
    byId("deptMapLink").href = mapHref;
    const actions = safety ? [
      { label: "폭염 점검·조치와 월간 보고에서 구·군 고르기", href: "field/heat.html" },
      { label: "부산 전체 생활환경 현장 인계 열기", href: "field/livability.html#lifePendingTitle" },
      { label: "현장 사진 기록", href: "field/index.html" },
      { label: "그늘막 설치안 비교", href: "#shade-plan" },
    ] : [
      { label: "공모 요건과 지원 사업", href: "programs.html" },
      { label: "주소를 입력해 구역과 건물 비교", href: "field/redev.html" },
      { label: "빈집·유휴공간 살피기", href: "field/idle.html" },
      { label: "법정동을 골라 연도별 건물 나이 보기", href: "time4d.html" },
      { label: "예산 우선 검토 지도", href: "budget.html" },
    ];
    byId("deptActions").replaceChildren(...actions.map(sourceLink));
    let values, partial;
    if (safety) {
      const catalog = await get("livability_busan.json");
      partial = !catalog;
      values = model.safetyCards(home, catalog, area);
    } else {
      const district = area.code !== model.city;
      const [buildings, index, emd, living, glance, vacant, outlines] = await Promise.all([
        get("dashboard.json"), get("national/index.json"), district && get("national/emd/" + area.code + ".json"),
        district && get("national/living/" + area.code + ".json"), !district && get("national/glance.json"), get("vacant_busan.json"),
        get("bldg_outline/index.json"),
      ]);
      partial = !buildings || !index || !vacant || (district ? !emd || !living : !glance);
      values = model.renewalCards({ buildings, index, emd, living, glance, vacant, outlines }, area);
    }
    if (version !== renderVersion) return;
    cards.replaceChildren(...values.map(makeCard));
    cards.removeAttribute("aria-busy");
    status.textContent = area.name + " · " + role.selectedOptions[0].textContent + " 공개자료" +
      (partial ? " · 불러오지 못한 자료가 있습니다. 지역을 다시 선택하면 요청합니다." : "");
    if (location.hash === "#shade-plan" && safety && version === 1) shade.scrollIntoView();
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
          void show();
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
    home = await get("home_dashboard.json");
    if (!home) {
      status.textContent = "부산 공개자료를 불러오지 못했습니다. 새로고침하거나 부산 동네 지도를 이용할 수 있습니다.";
      role.disabled = true;
      return;
    }
    areas = new Map(home.areas.filter((area) => area.sido === "부산광역시").map((area) => [area.code, area]));
    const params = new URLSearchParams(location.search);
    role.value = params.get("view") === "renewal" ? "renewal" : "safety";
    for (const area of areas.values()) region.add(new Option(area.name, area.code));
    region.value = areas.has(params.get("area")) ? params.get("area") : "21090";
    region.disabled = false;
    role.addEventListener("change", show);
    region.addEventListener("change", show);
    void show();
    void showMap();
  }

  void start();
})();
