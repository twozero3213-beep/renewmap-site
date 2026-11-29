(function () {
  "use strict";
  const model = window.RenewTriage;
  const byId = (id) => document.getElementById(id);
  const element = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  // 밝기 차이가 나게 고른 색 + 확정되지 않은 묶음은 점선 테두리(색만으로 구분하지 않게)
  const COLOR = { heavy: "#9e3b28", mixed: "#e8a33d", light: "#1f4e79", nodata: "#b8c7d9", pending: "#efe3a1", low: "#c9cfcc", unknown: "#ffffff" };
  const DASHED = new Set(["nodata", "pending", "unknown"]);
  const MARK = { "해당": "●", "해당 안 함": "○", "추가확인": "△", "자료 없음": "–" };
  const CLS = { "해당": "on", "해당 안 함": "off", "추가확인": "pending", "자료 없음": "none" };
  const sidoSel = byId("triSido"), areaSel = byId("triArea"), status = byId("triStatus"), mapStatus = byId("triMapStatus");
  const files = new Map();   // 같은 구·군을 다시 고르면 받은 경계를 그대로 쓴다
  let data = null, view = null, map = null, layer = null, mapToken = 0;

  function get(path) {
    if (!files.has(path)) {
      files.set(path, fetch("data/" + path).then((response) => response.ok ? response.json() : null)
        .catch(() => null).then((json) => {
          if (json === null) files.delete(path);   // 실패는 기억하지 않아 다음에 다시 받는다
          return json;
        }));
    }
    return files.get(path);
  }

  function option(value, text) {
    const node = element("option", text);
    node.value = value;
    return node;
  }

  const areaName = () => (view.area === view.sido ? areaSel.options[0] : areaSel.selectedOptions[0])?.text || "";

  function fillAreas() {
    const sido = data.sido.find((entry) => entry.code2 === view.sido);
    areaSel.replaceChildren(option(view.sido, (sido?.name || "") + " 전체"),
      ...model.areas(data, view.sido).map((area) => option(area.code5, area.name)));
    areaSel.value = view.area;
  }

  function drawSummary(list) {
    const counts = model.summary(list);
    byId("triSummary").replaceChildren(...model.ORDER.map((id) => {
      const entry = model.reading(data, id);
      const item = element("li");
      const button = element("button", undefined, "dept-card tri-read");
      button.type = "button";
      button.dataset.read = id;
      button.setAttribute("aria-pressed", String(view.read === id));
      button.append(element("span", "", "tri-swatch tri-" + id), element("span", entry.short), element("strong", counts[id] + "곳"));
      button.title = entry.text;
      button.addEventListener("click", () => {
        view.read = view.read === id ? "" : id;
        render();
        byId("triSummary").querySelector('[data-read="' + id + '"]')?.focus();   // 다시 그려도 키보드 초점을 잃지 않게
      });
      item.append(button);
      return item;
    }));
  }

  function block(title, items) {
    const dl = element("dl", undefined, "dept-conditions");
    dl.append(element("dt", title), ...items.map((text) => element("dd", text)));
    return dl;
  }

  function drawRules() {
    const groups = Object.keys(data.medians).filter((k) => k.startsWith(view.sido));
    const medianText = (i) => groups.map((k) => (k.endsWith("읍면") ? "읍·면 " : "동 ") + model.fmt2(data.medians[k][i]) +
      " (" + (data.median_basis?.[k]?.[i] || "") + ")").join(", ");
    byId("triRules").replaceChildren(
      block("쇠퇴 3요건(도시재생법 시행령 제17조)", [...data.legal.map((s) => s.label + ": " + s.rule + " — " + s.basis + " [" + s.status + "]"),
        data.aged.label + ": " + data.aged.rule + " — " + data.aged.basis + ". 묶음을 정할 때 세지 않음"]),
      block("이주 부담(리뉴맵 비교, 법정 기준 없음)", data.burden.map((s, i) => s.label + " = " + s.formula + ". 같은 시·도의 동끼리·읍·면끼리 중앙값보다 높으면 해당. 이 시·도 중앙값: " + medianText(i) + s.unit)),
      block("묶음 규칙과 참고 해석(판정 아님)", data.readings.map((r) => r.text + ": " + r.when + ". " + r.note)),
      block("버전", ["규칙 " + data.rule_version + " · 만든 때 " + data.generated_at.replace("T", " ").slice(0, 16), data.note, "원장 셀: " + data.cell_id_pattern]));
  }

  // 표지마다 신호 이름과 상태 기호를 글자로 둔다(색만으로 뜻을 전하지 않게). 상태는 화면 낭독기용 숨김 글로도 읽힌다
  function chips(cells) {
    const box = element("span", undefined, "tri-flags");
    for (const cell of cells) {
      const chip = element("span", cell.short + " ", "tri-chip " + CLS[cell.state]);
      chip.title = cell.label + ": " + cell.state + " · " + cell.detail;
      const mark = element("span", MARK[cell.state]);
      mark.setAttribute("aria-hidden", "true");   // 기호는 눈으로만, 낭독기는 숨김 글의 상태를 읽는다
      chip.append(mark, element("span", " " + cell.state, "sr-only"));
      box.append(chip);
    }
    return box;
  }

  function detailRow(row) {
    const tr = element("tr", undefined, "tri-more");
    tr.id = "tri-more-" + row.c;
    tr.hidden = true;
    const td = element("td");
    td.colSpan = 5;
    const list = element("ul");
    const line = (cell) => element("li", cell.label + ": " + cell.state + " — " + cell.detail);
    list.append(...model.legalCells(data, row).map(line), line(model.agedCell(data, row)), ...model.burdenCells(data, row).map(line),
      element("li", (Number.isFinite(row.p) ? "주민 " + model.fmt(row.p) + "명" : "주민 수 자료 없음") + " · 위치 확인 정비사업 " + model.redevText(row.redev) + (row.ar ? " · 독거노인 기준일 " + row.ar : "")));
    const more = element("p", undefined, "dept-hint");
    const link = element("a", row.n + " 동 페이지에서 지표·출처 모두 보기");
    link.href = "dong/" + row.c + ".html";
    more.append(link);
    td.append(list, more);
    tr.append(td);
    return tr;
  }

  function toggleRow(row, button) {
    const open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    byId("tri-more-" + row.c).hidden = !open;
  }

  function focusRow(code) {
    for (const hit of document.querySelectorAll("#triRows .tri-hit")) hit.classList.remove("tri-hit");
    const tr = byId("tri-" + code);
    if (!tr) return;
    tr.classList.add("tri-hit");
    tr.scrollIntoView({ block: "nearest" });
    tr.querySelector("button").focus({ preventScroll: true });
  }

  function cell(content, label) {
    const td = element("td");
    td.dataset.label = label;   // 휴대폰 카드 배치에서 칸 이름으로 보인다
    td.append(content);
    return td;
  }

  function drawTable(list) {
    byId("triCaption").textContent = areaName() + " 읍·면·동 " + list.length + "곳" + (view.read ? " · " + model.reading(data, view.read).short : "") + " (묶음 순, 묶음 안은 가나다순)";
    if (!list.length) {
      const td = element("td", "이 범위에서 이 묶음에 해당하는 읍·면·동이 없습니다.");
      td.colSpan = 5;
      const tr = element("tr");
      tr.append(td);
      byId("triRows").replaceChildren(tr);
      return;
    }
    byId("triRows").replaceChildren(...list.flatMap((row) => {
      const tr = element("tr");
      tr.id = "tri-" + row.c;
      const name = element("th");
      name.scope = "row";
      const button = element("button", row.n, "tri-name");
      button.type = "button";
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-controls", "tri-more-" + row.c);
      button.addEventListener("click", () => toggleRow(row, button));
      name.append(button);
      const read = element("span");
      read.append(element("span", "", "tri-swatch tri-" + row.read), document.createTextNode(" " + model.reading(data, row.read).short));
      const legal = element("span", undefined, "tri-legal");
      const count = element("strong", model.legalCount(row));
      if (count.textContent.includes("~")) count.append(element("span", " (확정 " + count.textContent.split("~")[0] + "개, 추가확인까지 최대 " + count.textContent.split("~")[1].split("/")[0] + "개)", "sr-only"));
      legal.append(count, chips([...model.legalCells(data, row), model.agedCell(data, row)]));
      const burden = element("span", undefined, "tri-legal");
      burden.append(element("strong", model.burdenCount(row)), chips(model.burdenCells(data, row)));
      tr.append(name, cell(read, ""), cell(legal, "쇠퇴"), cell(burden, "부담"), cell(model.redevText(row.redev), "사업"));
      return [tr, detailRow(row)];
    }));
  }

  async function drawMap(list) {
    const token = ++mapToken;
    layer?.remove();
    layer = null;
    if (view.area === view.sido) {
      mapStatus.textContent = "구·군을 고르면 읍·면·동 경계를 묶음 색으로 그립니다.";
      return;
    }
    const name = areaName();
    mapStatus.textContent = name + " 경계를 불러오고 있습니다.";
    const geo = await get("national/emd/" + view.area + ".geojson");
    if (token !== mapToken) return;   // 그사이 다른 구·군을 골랐다
    if (!geo?.features?.length || !window.L) {
      mapStatus.textContent = name + " 경계를 불러오지 못했습니다. 아래 표에서 동별 근거를 볼 수 있습니다.";
      return;
    }
    const byCode = new Map(list.map((row) => [row.c, row]));
    // 지도는 표를 돕는 그림이라 화면 낭독기에서 숨겼다. 숨긴 영역의 버튼이 초점을 받지 않게 확대 단추와 키보드 이동을 끈다
    if (!map) map = L.map("triMap", { zoomSnap: 0, attributionControl: false, scrollWheelZoom: false, zoomControl: false, keyboard: false });
    layer = L.geoJSON(geo, {
      style: (f) => {
        const row = byCode.get(f.properties.code);
        return { color: "#2f3a36", weight: row && DASHED.has(row.read) ? 1.6 : 1, fillOpacity: row ? 0.85 : 0.12, fillColor: row ? COLOR[row.read] : "#ffffff",
          dashArray: row && DASHED.has(row.read) ? "4 3" : null };
      },
      onEachFeature: (f, shape) => {
        const row = byCode.get(f.properties.code);
        shape.bindTooltip(element("span", f.properties.name + (row ? " · " + model.reading(data, row.read).short : " · 고른 묶음이 아님")));
        if (row) shape.on("click", () => focusRow(row.c));
      },
    }).addTo(map);
    map.fitBounds(layer.getBounds(), { padding: [8, 8] });
    for (const path of byId("triMap").querySelectorAll(".leaflet-interactive")) path.setAttribute("tabindex", "-1");
    const drawn = new Set(geo.features.map((f) => f.properties.code).filter((code) => byCode.has(code))).size;
    mapStatus.textContent = name + " · 표 " + list.length + "곳 중 지도에 표시한 곳 " + drawn + "곳." +
      (drawn < list.length ? " 경계 미확인 " + (list.length - drawn) + "곳은 표에서 확인하세요." : "");
  }

  function render() {
    history.replaceState(null, "", model.toQuery(view));
    const back = byId("triDepartment");
    const district = view.sido === "21" && view.area !== view.sido;
    back.href = "department.html?view=renewal&area=" + (district ? view.area : "26");
    back.textContent = (district ? areaName() : "부산") + " 도시재생과 업무 보기";
    const scope = model.rows(data, view.area);
    const list = view.read ? scope.filter((row) => row.read === view.read) : scope;
    drawSummary(scope);
    drawRules();
    drawTable(list);
    const box = document.querySelector(".tri-table");
    const more = box.scrollHeight > box.clientHeight + 4;
    byId("triMore").hidden = !more;
    drawMap(list).catch(() => { mapStatus.textContent = "지도를 그리지 못했습니다. 아래 표는 그대로 쓸 수 있습니다."; });
    status.textContent = areaName() + " 읍·면·동 " + list.length + "곳을 보여 줍니다. 판정이 아니라 참고 신호이고, 기준일과 출처는 아래에 있습니다.";
  }

  async function start() {
    data = await get("national/redev_triage.json");
    if (!data?.dongs) {
      status.textContent = "정비 검토 3축 자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.";
      return;
    }
    view = model.parseQuery(location.search, data);
    sidoSel.replaceChildren(...data.sido.map((entry) => option(entry.code2, entry.name)));
    sidoSel.value = view.sido;
    fillAreas();
    sidoSel.disabled = areaSel.disabled = false;
    byId("triSources").replaceChildren(...data.sources.map((s) => element("li", s.for + ": " + s.name + " (기준일 " + s.base + ")")));
    byId("triLimits").replaceChildren(...data.limits.map((text) => element("li", text)));
    sidoSel.addEventListener("change", () => {
      view = { sido: sidoSel.value, area: sidoSel.value, read: "" };
      fillAreas();
      render();
    });
    areaSel.addEventListener("change", () => {
      view.area = areaSel.value;
      render();
    });
    render();
  }

  void start();
})();
