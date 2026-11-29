(function () {
  "use strict";
  // 부서 화면 등에 끼워 쓰는 '쉼터 빈틈' 칸. id가 shelterGap인 칸이 있으면 그 안에 그리고,
  // 구·군이 바뀌면 그 화면이 window.RenewShelterGap.render(구·군 코드)를 부른다(없으면 주소의 area를 쓴다)
  const model = window.RenewShelterGapModel;
  const box = document.getElementById("shelterGap");
  if (!box || !model) return;
  const compact = matchMedia("(max-width: 620px)");
  const element = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  // 휴대폰에서 표를 카드처럼 펼쳐도 화면낭독기가 표로 읽게 역할을 직접 붙인다
  const role = (node, name) => { node.setAttribute("role", name); return node; };
  const SIG_CLASS = { half: "sg-half", below: "sg-below", ok: "sg-ok", check: "sg-check" };
  let data = null, area = "21", onlyAged = true, sort = "heat", showAll = false;
  let tableBox = null, status = null, coverage = null, loading = null, version = 0;

  function load() {
    if (!loading) loading = fetch("data/national/shelter_gap.json").then((r) => r.ok ? r.json() : null)
      .then((doc) => doc && ["dongs", "sgg", "ratio", "sources", "limits", "cells"].every((key) => Array.isArray(doc[key])) &&
        doc.states && typeof doc.generated_at === "string" ? doc : null)
      .catch(() => null).finally(() => { loading = null; });
    return loading;
  }

  function table(list, first) {
    const wrap = element("div", undefined, "sg-table");
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", "쉼터 빈틈 표");
    const t = role(element("table"), "table");
    const head = role(element("tr"), "row");
    const med = (id) => " (곳 · 1,000명당, 중앙값 " + model.fmt(model.median(data, id)) + ")";
    for (const h of ["읍·면·동", "65세 이상", "무더위 쉼터" + med("heat"), "한파 쉼터" + med("cold"), "그늘막·쉘터·기후쉼터(곳)"]) {
      const th = role(element("th", h), "columnheader");
      th.scope = "col";
      head.append(th);
    }
    const thead = role(element("thead"), "rowgroup");
    thead.append(head);
    const tbody = role(element("tbody"), "rowgroup");
    for (const row of showAll ? list : list.slice(0, first)) {
      const tr = role(element("tr"), "row");
      const name = role(element("th"), "rowheader");
      name.scope = "row";
      const link = element("a", row.n);
      link.href = "dong/" + row.c + ".html";
      name.append(link);
      const cell = (text, label, id) => {
        const td = role(element("td", text), "cell");
        td.dataset.label = label;   // 휴대폰 카드 배치에서 칸 이름으로 보인다
        if (id && row.sig[id]) td.append(element("span", model.stateText(data, row, id), "sg-state " + SIG_CLASS[row.sig[id]]));
        return td;
      };
      tr.append(name, cell(model.eldersText(row), "65세 이상"),
        cell(model.countText(row, "heat"), "무더위", "heat"), cell(model.countText(row, "cold"), "한파", "cold"),
        cell(["shade", "shelter", "climate"].map((id) => model.countOnly(row, id)).join(" · "), "그늘막·쉘터·기후"));
      tbody.append(tr);
    }
    t.append(element("caption", "동별 쉼터 수와 65세 이상 1,000명당 비율(같은 값이면 가나다순)"), thead, tbody);
    wrap.append(t);
    return wrap;
  }

  function drawTable() {
    const first = compact.matches ? 10 : 20;
    const list = model.rows(data, area, onlyAged, sort);
    const stats = model.summary(list, false);
    const comparison = (id, label) => {
      const unknown = stats[id + "Check"], known = list.length - unknown;
      return label + " · 비교 가능 " + known + "곳, 추가확인 " + unknown + "곳. " +
        (known ? "비교 가능한 곳 중 부산 중앙값 절반 미만 " + stats[id + "Half"] + "곳." : "중앙값 절반 미만 여부 미확인.");
    };
    coverage.textContent = (onlyAged ? "65세 이상 주민 비율 20% 이상인 읍·면·동 " : "전체 읍·면·동 ") + list.length + "곳\n" +
      [comparison("heat", "무더위"), comparison("cold", "한파")].join("\n");
    const nodes = [list.length ? table(list, first) : element("p", "이 범위에 해당하는 동이 없습니다.", "dept-hint")];
    if (!showAll && list.length > first) {
      const more = element("button", "나머지 " + (list.length - first) + "곳 더 보기", "sg-more");
      more.type = "button";
      more.addEventListener("click", () => { showAll = true; drawTable(); tableBox.querySelector("tbody tr:nth-child(" + (first + 1) + ") a")?.focus(); });
      nodes.push(more);
    }
    tableBox.replaceChildren(...nodes);
    status.textContent = list.length + "곳 · " + model.SORTS[sort] + (onlyAged ? " · 초고령 동만" : "");
  }

  compact.addEventListener("change", () => { if (!box.hidden && tableBox) drawTable(); });

  function sourceLine() {
    const line = element("p", "자료 날짜(쉼터는 파일 날짜, 주민은 기준일) ", "dept-hint");
    data.sources.forEach((s, i) => {
      if (i) line.append(" · ");
      const label = s.kind + " " + s.base;
      if (/^https?:\/\//.test(s.url)) {
        const a = element("a");
        a.append(s.kind + " ", element("time", s.base));
        a.href = s.url;
        a.rel = "noopener";
        line.append(a);
      } else line.append(label);
    });
    return line;
  }

  function draw() {
    const where = area === "21" ? "부산 전체" : data.sgg.find((s) => s.code5 === area)?.name || "선택한 구·군";
    const list = model.rows(data, area, false);
    const title = element("h2", "쉼터 빈틈 · " + where + " 65세 이상 1,000명당 쉼터");
    title.tabIndex = -1;
    if (!list.length) {
      tableBox = null;
      box.replaceChildren(title, role(element("p", "이 지역의 행정동 쉼터 자료를 확인할 수 없습니다.", "dept-hint"), "status"));
      return;
    }
    const lead = element("p", "65세 이상 주민 1,000명당 등록 쉼터 수를 부산 행정동 중앙값과 비교합니다.");
    const controls = element("div", undefined, "sg-controls");
    const toggle = element("label", undefined, "sg-toggle");
    const check = element("input");
    check.type = "checkbox";
    check.checked = onlyAged;
    check.addEventListener("change", () => { onlyAged = check.checked; showAll = false; drawTable(); });
    toggle.append(check, document.createTextNode(" 초고령(65세 이상 20%↑) 동만 보기"));
    const pick = element("label", "정렬 ", "sg-sort");
    const select = element("select");
    for (const [value, text] of Object.entries(model.SORTS)) {
      const option = element("option", text);
      option.value = value;
      option.selected = value === sort;
      select.append(option);
    }
    select.addEventListener("change", () => { sort = select.value; showAll = false; drawTable(); });
    pick.append(select);
    controls.append(toggle, pick);
    status = element("p", undefined, "sg-status");
    status.setAttribute("aria-live", "polite");
    coverage = element("p", undefined, "sg-coverage");
    tableBox = element("div");
    const how = element("details");
    how.append(element("summary", "계산 방법·한계"),
      element("p", data.ratio.map((r) => r.label + " = " + r.formula + " · 부산 행정동 중앙값 " + model.fmt(r.median) + "곳").join(" / ") +
        ". 중앙값까지 모자란 곳 수 = 올림(중앙값 × 65세 이상 ÷ 1,000) − 지금 수(목표가 아닌 참고)."),
      element("p", "초고령: " + data.aged_rule + ". 입력 셀: " + data.cells.join(", ") + ". 규칙 " + data.rule_version + " · 만든 때 " + data.generated_at.replace("T", " ").slice(0, 16)));
    const lim = element("ul", undefined, "dept-hint");
    for (const text of data.limits) lim.append(element("li", text));
    how.append(lim);
    const note = element("p", "표의 시설 수는 공개 자료에서 해당 동에 배정된 등록 지점 수입니다.\n" +
      "0곳은 등록 지점이 0개인 경우이고, 자료 미확인은 수를 확인할 수 없는 경우입니다.\n" +
      "현재 운영 여부·운영 시간·수용 인원은 제공되지 않습니다.", "dept-hint");
    box.replaceChildren(title, lead, sourceLine(), controls, coverage, note, status, tableBox, how);
    drawTable();
  }

  async function render(code, retry) {
    const current = ++version;
    area = !code || code === "26" ? "21" : String(code);
    showAll = false;
    tableBox = null;
    if (!data) {
      box.setAttribute("aria-busy", "true");
      box.replaceChildren(role(element("p", "쉼터 빈틈 자료를 불러오고 있습니다.", "dept-hint"), "status"));
      const result = await load();
      if (current !== version) return false;
      box.removeAttribute("aria-busy");
      if (box.hidden) return false;
      data = result;
    }
    if (!data) {
      const again = element("button", "쉼터 자료 다시 불러오기", "btn ghost");
      again.type = "button";
      again.addEventListener("click", async () => {
        const retryArea = area;
        await (retry ? retry() : render(area));
        if (!box.hidden && area === retryArea && document.activeElement === document.body) box.querySelector("h2, button")?.focus();
      });
      box.replaceChildren(role(element("p", "쉼터 빈틈 자료를 불러오지 못했습니다.", "dept-hint"), "status"), again);
      return false;
    }
    draw();
    return true;
  }

  window.RenewShelterGap = { render };
  if (!box.hidden) void render(new URLSearchParams(location.search).get("area"));
})();
