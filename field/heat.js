// 입력으로 남긴 기록과 해당 월 말에 보였을 상태를 같은 방식으로 계산한다.
(function (root) {
  "use strict";
  const labels = { open: "미조치", working: "조치 중", done: "완료", review: "재확인" };
  const types = ["working", "done", "review", "source", "delayed"];
  const validDate = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + "T00:00:00Z");
    return !Number.isNaN(+parsed) && parsed.toISOString().slice(0, 10) === value;
  };
  function field(value, name, max) {
    const text = String(value ?? "").trim();
    if (!text || text.length > max || /[\u0000-\u001f\u007f]/.test(text)) {
      throw new Error(name + "을(를) 한 줄에 " + max + "자 이내로 입력해 주세요.");
    }
    return text;
  }
  function date(value, name, latest) {
    if (!validDate(value) || (latest && value > latest)) {
      throw new Error(name + "을(를) 확인해 주세요.");
    }
    return value;
  }
  function inspection(input, today) {
    const day = date(input.day, "현장 확인일", today);
    const due = date(input.due, "조치 기한");
    if (due < day) throw new Error("조치 기한은 현장 확인일 이후로 지정해 주세요.");
    return {
      type: "inspection", day, due,
      area: field(input.area, "구·군", 30),
      site: field(input.site, "공공시설 또는 공공장소 이름", 80),
      source: field(input.source, "자료 출처", 120),
      basis: date(input.basis, "자료 기준일", day),
      dept: field(input.dept, "담당 부서", 40),
      note: field(input.note, "현장 확인 내용", 240),
    };
  }
  function action(input, record, today) {
    if (!record || !types.includes(input.type)) throw new Error("기록과 변경 종류를 선택해 주세요.");
    const day = date(input.day, "처리일", today);
    if (day < record.day) throw new Error("처리일은 현장 확인일 이후로 지정해 주세요.");
    const result = { target: record.id, type: input.type, day, note: field(input.note, "변경 근거", 240) };
    if (input.type === "source") {
      result.source = field(input.source, "자료 출처", 120);
      result.basis = date(input.basis, "자료 기준일", day);
    }
    return result;
  }
  function collect(entries, month, area) {
    const actions = new Map();
    for (const entry of entries) {
      if (entry.type !== "inspection" && (!month || entry.day.slice(0, 7) <= month)) {
        if (!actions.has(entry.target)) actions.set(entry.target, []);
        actions.get(entry.target).push(entry);
      }
    }
    return entries.filter((record) => record.type === "inspection" &&
      (!area || record.area === area) && (!month || record.day.slice(0, 7) <= month)).map((record) => {
      const history = (actions.get(record.id) || []).sort((a, b) =>
        a.day.localeCompare(b.day) || a.saved.localeCompare(b.saved) || a.id.localeCompare(b.id));
      let state = "open", source = record.source, basis = record.basis, delay = null, change = null;
      for (const row of history) {
        if (row.type === "source") {
          source = row.source;
          basis = row.basis;
          delay = null;
        } else if (row.type === "delayed") {
          delay = row;
        } else {
          state = row.type;
          change = row;
        }
      }
      return { record, history, state, source, basis, delay, change };
    }).filter((row) => !month || row.state !== "done" || row.record.day.slice(0, 7) === month ||
      row.history.some((entry) => entry.day.slice(0, 7) === month))
      .sort((a, b) => a.record.due.localeCompare(b.record.due) || a.record.site.localeCompare(b.record.site, "ko"));
  }
  const nextSteps = { open: "담당 부서에 전달하고 접수 확인", working: "조치 결과 확인", review: "현장 재확인" };
  function handoffWorkbook(XLSX, { rows, month, cutoff, area, scope }) {
    const { aoa_to_sheet, book_new, book_append_sheet } = XLSX.utils;
    const book = book_new();
    const data = [["구·군", "공공장소", "담당 부서", "조치 기한", "상태", "기한 경과", "이월",
      "다음 확인", "현장 확인일", "최근 조치일", "자료 출처", "자료 기준일", "갱신 지연 확인일"]];
    // 문자열 셀로 기록해 수식으로 시작하는 시설명·출처도 그대로 보여 준다.
    for (const { record, state, change, source, basis, delay } of rows) {
      data.push([record.area, record.site, record.dept, record.due, labels[state],
        record.due < cutoff ? "경과" : "", record.day.slice(0, 7) < month ? "이월" : "",
        nextSteps[state], record.day, change?.day || "", source, basis, delay?.day || ""].map(String));
    }
    const sheet = aoa_to_sheet(data);
    sheet["!autofilter"] = { ref: sheet["!ref"] };
    sheet["!cols"] = [17, 25, 18, 14, 12, 13, 9, 28, 14, 14, 28, 14, 18].map((wch) => ({ wch }));
    book_append_sheet(book, sheet, "미완료 인계");
    book_append_sheet(book, aoa_to_sheet([["보고 월", month], ["기준일", cutoff], ["구·군", area],
      ["기록 범위", scope], ["용도", "부서 인계 검토용"]]), "집계 범위");
    return book;
  }
  const api = { labels, nextSteps, validDate, inspection, action, collect, handoffWorkbook };
  if (typeof module === "object") module.exports = api;
  else root.RenewHeat = api;
})(globalThis);
