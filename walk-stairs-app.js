(function () {
  "use strict";
  const box = document.getElementById("walkStairs"), model = window.RenewWalkStairsModel;
  if (!box || !model) return;
  const find = (selector) => box.querySelector(selector);
  const sort = find("select"), more = find("button"), body = find("tbody"), status = find("[role=status]");
  const showAll = find('input[type="checkbox"]');
  const compact = matchMedia("(max-width: 620px)");
  const headers = Array.from(find("thead").querySelectorAll("th"), (th) => th.textContent);
  let data, code, expanded = false;

  function drawRows(areaRows = model.rows(data, code, sort.value)) {
    const { rows: list, bothSignals, withStairs } = model.selection(areaRows, showAll.checked);
    find(".ws-summary").textContent = "초고령·노인 보행사고 다발 두 신호가 모두 켜진 동 " + bothSignals +
      "곳, 그중 지도 계단이 있는 곳 " + withStairs + "곳입니다.";
    find(".dept-table").hidden = !list.length;
    const limit = expanded ? list.length : compact.matches ? 10 : 20;
    const shown = list.slice(0, limit);
    const districts = new Map(data.sgg.map((s) => [s.code5, s.name]));
    body.replaceChildren(...shown.map((row) => {
      const tr = document.createElement("tr");
      tr.setAttribute("role", "row");
      const name = document.createElement("th"), link = document.createElement("a");
      name.scope = "row";
      name.setAttribute("role", "rowheader");
      link.textContent = code.length === 2 ? districts.get(row.g) + " " + row.n : row.n;
      link.href = "dong/" + row.c + ".html";
      name.append(link);
      tr.append(name);
      const values = [model.valueText(row.aged, "%"), model.valueText(row.walk, "곳"),
        model.valueText(row.stairs, "곳"), model.stateText(row)];
      values.forEach((value, i) => {
        const cell = tr.insertCell();
        cell.setAttribute("role", "cell");
        cell.dataset.label = headers[i + 1];
        cell.textContent = value;
      });
      return tr;
    }));
    more.hidden = shown.length === list.length;
    more.textContent = "나머지 " + (list.length - shown.length) + "곳 더 보기";
    status.textContent = "읍·면·동 " + list.length + "곳 중 " + shown.length + "곳 표시 · " +
      (list.length ? sort.selectedOptions[0].textContent : "전체 읍·면·동 보기에서 이 지역의 자료를 확인할 수 있습니다.");
  }

  function sourceLine(list) {
    const line = find(".ws-sources"), sources = data.sources;
    line.replaceChildren();
    function append(label, date, url, title, suffix = "") {
      if (line.hasChildNodes()) line.append(" · ");
      const linked = /^https?:\/\//i.test(url || "");
      const item = document.createElement(linked ? "a" : "span");
      if (linked) {
        item.href = url;
        item.title = title;
      }
      item.append(label + " ");
      if (date) {
        const time = document.createElement("time");
        time.dateTime = time.textContent = date;
        item.append(time);
      } else item.append("미확인");
      item.append(suffix);
      line.append(item);
    }
    const stairs = sources.stairs;
    append(stairs.org + " 계단 파일", stairs.file_date, stairs.url, stairs.name + " · " + stairs.license);
    for (const [kind, label] of [["aged", "고령 비율"], ["walk", "사고 다발지역"]]) {
      for (const ref of new Set(list.map((r) => r.refs[kind]))) {
        const source = sources[kind][ref];
        if (!source) { append(label + " 출처"); continue; }
        const review = source.status === "미확인" ? "리뉴맵 대조 기록 없음" : "리뉴맵 대조 상태 " + (source.status || "미기재");
        append(label + " 기준일", source.reference_date, source.source_url, source.source_name, " (" + review + ")");
      }
    }
  }

  function render(area, doc) {
    data = doc;
    code = area.code === window.RenewDepartment.city ? "21" : area.code;
    expanded = false;
    find("h2").textContent = area.name + " 고령 보행사고와 계단";
    const ready = Array.isArray(data?.dongs) && Array.isArray(data.sgg) && data.sources?.stairs &&
      Array.isArray(data.sources.aged) && Array.isArray(data.sources.walk) && data.signal_rules && Array.isArray(data.limits);
    const list = ready ? model.rows(data, code, sort.value) : [];
    find(".ws-content").hidden = !list.length;
    more.hidden = true;
    body.replaceChildren();
    if (!list.length) {
      status.textContent = ready ? "이 지역의 계단 점 자료 없음" : "보행 비교 자료를 불러오지 못했습니다.";
      return Boolean(ready);
    }
    sourceLine(list);
    find(".ws-rules").textContent = Object.values(data.signal_rules).join(" / ");
    find("ul").replaceChildren(...data.limits.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }));
    drawRows(list);
    return true;
  }

  more.addEventListener("click", () => {
    const firstNew = body.rows.length;
    expanded = true;
    drawRows();
    body.rows[firstNew]?.querySelector("a").focus();
  });
  function resetRows() {
    if (box.hidden || find(".ws-content").hidden) return;
    expanded = false;
    drawRows();
  }
  sort.addEventListener("change", resetRows);
  showAll.addEventListener("change", resetRows);
  compact.addEventListener("change", resetRows);
  window.RenewWalkStairs = { render };
})();
