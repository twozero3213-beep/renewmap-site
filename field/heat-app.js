(function () {
  "use strict";
  const model = window.RenewHeat;
  const prefix = "renewmap-heat-v1:";
  const byId = (id) => document.getElementById(id);
  const inspect = byId("inspection"), actions = byId("action");
  const reportMonth = byId("month"), reportArea = byId("area");
  const target = actions.elements.target;
  const handoffOnly = byId("handoffOnly"), handoffFile = byId("handoffFile");
  let exportSnapshot = null, sheetWriter = null, exporting = false;
  const localDay = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  const actionLabels = { ...model.labels, source: "자료 갱신 확인", delayed: "자료 갱신 지연 확인" };
  const text = (tag, value) => Object.assign(document.createElement(tag), { textContent: value });
  let entries = [], shared = null;
  const areaTitle = () => shared?.scope || "이 브라우저의 기록";
  inspect.elements.day.value = actions.elements.day.value = localDay();
  reportMonth.value = localDay().slice(0, 7);
  function load() {
    const saved = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const entry = JSON.parse(localStorage.getItem(key));
      if (entry) saved.push(entry);
    }
    return saved;
  }
  function withIdentity(entry) {
    return { ...entry, id: crypto.randomUUID(), saved: new Date().toISOString() };
  }
  function choices(select, options, empty) {
    const value = select.value;
    select.replaceChildren(new Option(empty, ""), ...options.map(([id, name]) => new Option(name, id)));
    if (options.some(([id]) => id === value)) select.value = value;
  }
  function renderReport() {
    const month = reportMonth.value;
    const today = localDay();
    const valid = model.validDate(month + "-01") && month <= today.slice(0, 7);
    const monthEnd = new Date(month + "-01T00:00:00Z");
    monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
    const cutoff = valid && month !== today.slice(0, 7) ? monthEnd.toISOString().slice(0, 10) : today;
    const rows = valid ? model.collect(entries, month, reportArea.value) : [];
    const openRows = rows.filter((row) => row.state !== "done");
    const shown = handoffOnly.checked ? openRows : rows;
    const area = reportArea.value || "전체 구·군";
    const reportName = handoffOnly.checked ? "폭염 대비 미완료 인계" : "폭염 대비 월간 보고";
    exportSnapshot = openRows.length ? { rows: openRows, month, cutoff, area, scope: areaTitle() } : null;
    handoffFile.disabled = exporting || !exportSnapshot;
    if (!exporting) byId("handoffStatus").textContent = "";
    byId("reportTitle").textContent = valid ? month + " " + reportName + " · " + area : reportName;
    const done = rows.filter((row) => row.state === "done").length;
    const delayed = rows.filter((row) => row.delay).length;
    const overdue = rows.filter((row) => row.state !== "done" && row.record.due < cutoff).length;
    byId("reportScope").textContent = areaTitle();
    byId("reportDate").textContent = valid ? "집계 기준 · " + (month === today.slice(0, 7) ? today : month + " 말") : "";
    byId("summary").textContent = valid
      ? (rows.length ? "대상 " + rows.length + "건 · 완료 " + done + "건 · 미완료 " + (rows.length - done) + "건(기한 경과 " + overdue + "건) · 자료 갱신 지연 " + delayed + "건" : "표시할 점검 기록이 없습니다.")
      : "현재 월 또는 이전 월을 선택해 주세요.";
    if (valid && handoffOnly.checked) {
      byId("summary").textContent = openRows.length
        ? "미완료 " + openRows.length + "건 · 기한 경과 " + overdue + "건"
        : "인계할 미완료 점검이 없습니다.";
    }
    byId("print").disabled = !shown.length;
    byId("reportItems").replaceChildren(...shown.map(({ record, state, source, basis, delay, change, history }) => {
      const item = document.createElement("li");
      const carried = record.day.slice(0, 7) < month ? " · 이월" : "";
      const late = state !== "done" && record.due < cutoff ? " · 기한 경과" : "";
      item.append(text("strong", record.area + " " + record.site + " · " + model.labels[state] + carried + late));
      item.append(text("p", record.dept + " · 조치 기한 " + record.due));
      item.append(text("p", "현장 확인 " + record.day + " · " + record.note));
      item.append(text("p", "출처 " + source + " · 기준일 " + basis + (delay ? " · 갱신 지연" : "")));
      if (delay) item.append(text("p", "갱신 지연 확인 " + delay.day + " · " + delay.note));
      if (change) item.append(text("p", "최근 조치 " + change.day + " · " + change.note));
      if (state !== "done") {
        item.append(text("p", "다음 확인 · " + model.nextSteps[state]));
        if (!shared || shared.writable) {
          const button = text("button", "이 점검에 조치 기록");
          button.type = "button";
          button.className = "heat-open-action heat-controls";
          button.addEventListener("click", () => {
            target.value = record.id;
            actions.elements.type.focus();
          });
          item.append(button);
        }
      }
      const timeline = document.createElement("ul");
      for (const event of history) {
        if (event.day.slice(0, 7) === month) {
          const basisText = event.type === "source" ? " · " + event.source + " · 기준일 " + event.basis : "";
          timeline.append(text("li", event.day + " " + actionLabels[event.type] + " · " + event.note + basisText));
        }
      }
      if (timeline.childElementCount) item.append(timeline);
      return item;
    }));
  }
  function refresh() {
    const rows = model.collect(entries);
    choices(target, rows.map(({ record, state }) => [record.id, record.area + " " + record.site + " · " + record.day + " · " + model.labels[state]]),
      rows.length ? "점검을 선택해 주세요" : "먼저 점검을 저장해 주세요");
    choices(reportArea, [...new Set(rows.map(({ record }) => record.area))].sort().map((area) => [area, area]), "전체 구·군");
    const writable = !shared || shared.writable;
    inspect.querySelector("button").disabled = !writable;
    actions.querySelector("button").disabled = !writable || !rows.length;
    renderReport();
  }
  function submit(form, success, make) {
    const result = byId(form.id + "Status");
    let busy = false, pending = null;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy || (shared && !shared.writable)) return;
      busy = true;
      const space = shared?.id;
      try {
        const values = Object.fromEntries(new FormData(form));
        const entry = make(values);
        if (space) {
          const signature = JSON.stringify(entry);
          if (pending?.space !== space || pending.signature !== signature) {
            pending = { space, signature, row: withIdentity(entry) };
          }
          await workspace.append(space, [pending.row]);
          pending = null;
        } else {
          const row = withIdentity(entry);
          localStorage.setItem(prefix + row.id, JSON.stringify(row));
          reload();
        }
        if (space !== shared?.id) return;
        result.textContent = success;
        if (form.elements.note.value === values.note) form.elements.note.value = "";
      } catch (error) {
        if (space !== shared?.id) return;
        result.textContent = error instanceof DOMException ? "이 브라우저에 기록을 저장할 수 없습니다. 저장 공간과 설정을 확인해 주세요." : error.message;
      } finally { busy = false; }
    });
  }
  function reload() {
    try { entries = shared ? shared.entries : load(); refresh(); }
    catch {
      entries = [];
      byId("reportItems").replaceChildren();
      exportSnapshot = null;
      handoffFile.disabled = byId("print").disabled = actions.querySelector("button").disabled = true;
      byId("summary").textContent = "이 브라우저의 저장 기록을 불러올 수 없습니다.";
    }
  }
  submit(inspect, "점검을 저장했습니다.", (input) => model.inspection(input, localDay()));
  submit(actions, "변경을 저장했습니다.", (input) => model.action(input,
    entries.find((entry) => entry.type === "inspection" && entry.id === input.target), localDay()));
  actions.elements.type.addEventListener("change", () => {
    const show = actions.elements.type.value === "source";
    for (const label of actions.querySelectorAll("[data-source]")) {
      label.hidden = !show;
      const input = label.querySelector("input");
      input.required = show;
      input.disabled = !show;
    }
  });
  reportMonth.addEventListener("input", renderReport);
  reportArea.addEventListener("change", renderReport);
  handoffOnly.addEventListener("change", renderReport);
  byId("print").addEventListener("click", () => window.print());
  handoffFile.addEventListener("click", async () => {
    if (!exportSnapshot || exporting) return;
    const selected = exportSnapshot;
    const status = byId("handoffStatus");
    exporting = handoffFile.disabled = true;
    status.textContent = "";
    try {
      sheetWriter ||= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "../vendor/office/xlsx.mini.min.js";
        script.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error());
        script.onerror = () => { script.remove(); reject(new Error()); };
        document.head.append(script);
      }).catch((error) => { sheetWriter = null; throw error; });
      const XLSX = await sheetWriter;
      if (selected !== exportSnapshot) {
        status.textContent = "보고 범위가 바뀌었습니다. 선택한 범위를 확인한 뒤 다시 받아 주세요.";
        return;
      }
      const book = model.handoffWorkbook(XLSX, selected);
      XLSX.writeFile(book, "리뉴맵-폭염-미완료-인계-" + selected.month + ".xlsx", { compression: true });
      status.textContent = selected.rows.length + "건의 인계표를 만들었습니다.";
    } catch {
      status.textContent = "인계표를 만들지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.";
    } finally {
      exporting = false;
      handoffFile.disabled = !exportSnapshot;
    }
  });
  window.addEventListener("storage", (event) => {
    if (!shared && (!event.key || event.key.startsWith(prefix))) reload();
  });
  const workspace = window.RenewHeatWorkspace.mount({
    readLocal: load,
    display(next) {
      if (next?.id !== shared?.id) {
        inspect.reset();
        actions.reset();
        inspect.elements.day.value = actions.elements.day.value = localDay();
        actions.elements.type.dispatchEvent(new Event("change"));
        byId("inspectionStatus").textContent = byId("actionStatus").textContent = "";
      }
      shared = next;
      byId("recordScope").textContent = areaTitle();
      reload();
    },
  });
  reload();
})();
