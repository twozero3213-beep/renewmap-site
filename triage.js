(function (root, build) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = build();
  else root.RenewTriage = build();
})(typeof window === "undefined" ? this : window, function () {
  "use strict";
  // 묶음 순서는 요건·부담 신호 수를 적은 순서다. 묶음 안은 가나다순이라 순위로 읽히지 않게 한다
  const ORDER = ["heavy", "mixed", "light", "nodata", "pending", "low", "unknown"];
  const one = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
  const two = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
  const fmt = (value) => Number.isFinite(value) ? one.format(value) : "자료 없음";
  const fmt2 = (value) => Number.isFinite(value) ? two.format(value) : "자료 없음";
  const STATE = { true: "해당", false: "해당 안 함" };
  const state = (on, pending) => on === true || on === false ? STATE[on] : pending || "자료 없음";

  function areas(data, sido) {
    return (data.sgg || []).filter((area) => area.sido === sido);
  }

  // area가 5자리면 그 구·군, 2자리면 그 시·도 전체. read가 있으면 그 묶음만
  function rows(data, area, read) {
    return (data.dongs || [])
      .filter((row) => row.g.startsWith(area) && (!read || row.read === read))
      .sort((a, b) => ORDER.indexOf(a.read) - ORDER.indexOf(b.read) || a.n.localeCompare(b.n, "ko") || a.c.localeCompare(b.c));
  }

  function summary(list) {
    const out = Object.fromEntries(ORDER.map((id) => [id, 0]));
    for (const row of list) out[row.read] += 1;
    return out;
  }

  // 쇠퇴 3요건: 어느 하위 조건으로 켜졌는지 보이게 두 값을 함께 적는다
  function legalCells(data, row) {
    const v = row.nv || {};
    const yes = (x) => x === 1 ? "예" : x === 0 ? "아니오" : "자료 없음";
    const pct = (x) => Number.isFinite(x) ? fmt2(x) + "%" : "자료 없음";
    const raw = v.bizraw === true ? " (원자료로는 해당, 통계 전환으로 확인 전)" : v.bizraw === false ? " (원자료로는 해당 안 함, 확인 전)" : "";
    const detail = {
      old: "준공 20년 이상 건축물 " + pct(v.old),
      pop: "30년 최대 대비 감소 " + pct(v.pop30) + " · 최근 5년 중 3년 이상 연속 감소 " + yes(v.pop3),
      biz: "10년 최대 대비 감소 " + pct(v.biz10) + " · 최근 5년 중 3년 이상 연속 감소 " + yes(v.biz3) + raw,
    };
    // 원값이 하나도 없으면 '자료 없음', 값은 있는데 결론을 못 내면 '추가확인'
    const missing = { old: !Number.isFinite(v.old), pop: !Number.isFinite(v.pop30) && !Number.isFinite(v.pop3),
      biz: !Number.isFinite(v.biz10) && !Number.isFinite(v.biz3) };
    return data.legal.map((signal, i) => ({ id: signal.id, short: signal.short, label: signal.label,
      state: state(row.req[i], missing[signal.id] ? "자료 없음" : "추가확인"), detail: detail[signal.id], title: signal.rule + " · " + signal.basis }));
  }

  function agedCell(data, row) {
    return { short: data.aged.short, label: data.aged.label, state: state(row.aged), detail: Number.isFinite(row.av) ? "65세 이상 " + fmt2(row.av) + "%" : "자료 없음",
      title: data.aged.rule + " · " + data.aged.basis };
  }

  function burdenCells(data, row) {
    const median = data.medians[row.k] || [];
    const basis = data.median_basis?.[row.k] || [];
    return data.burden.map((signal, i) => ({ short: signal.short, label: signal.label, state: state(row.burden[i]),
      detail: Number.isFinite(row.bv[i]) ? fmt(row.bv[i]) + signal.unit + " (" + (basis[i] || "비교 중앙값") + " " + (Number.isFinite(median[i]) ? fmt2(median[i]) + signal.unit : "없음") + ")" : "자료 없음",
      title: signal.formula + " · " + signal.rule }));
  }

  function legalCount(row, forSpeech = false) {
    const lo = row.req.filter((x) => x === true).length;
    const hi = lo + row.req.filter((x) => x !== true && x !== false).length;
    if (forSpeech) {
      const confirmed = "쇠퇴 요건 3개 중 " + lo + "개 충족 확인";
      return lo === hi ? confirmed : confirmed + ", 추가 확인 결과에 따라 최대 " + hi + "개";
    }
    return lo === hi ? lo + "/3" : lo + "~" + hi + "/3";
  }

  function burdenCount(row) {
    const on = row.burden.filter((x) => x === true).length;
    const unknown = row.burden.filter((x) => x !== true && x !== false).length;
    return on + "/" + row.burden.length + (unknown ? " (자료 없음 " + unknown + ")" : "");
  }

  // 준공·이전고시를 포함한다. 동에 배정할 수 없던 사업은 수치에서 제외한다.
  function redevText(redev) {
    const r = redev && typeof redev === "object" ? redev : { v: redev };
    if (!Number.isFinite(r.v)) return r.st === "추가확인" ? "사업 유무 미확인(위치 미귀속)" : "사업 유무 미확인";
    if (r.v === 0) return "원자료에서 확인된 사업 0건";
    return (r.st === "추가확인" ? "최소 " : "") + fmt(r.v) + "건" + (r.stage ? " (" + r.stage + ")" : "");
  }

  function reading(data, id) {
    return (data.readings || []).find((entry) => entry.id === id) || { id, short: id, text: id, when: "", note: "" };
  }

  // 주소 상태: ?sido=21&area=21090&read=heavy. 모르는 값은 버린다
  function parseQuery(search, data) {
    const q = new URLSearchParams(search);
    const sido = (data.sido || []).some((entry) => entry.code2 === q.get("sido")) ? q.get("sido") : (data.sido?.[0]?.code2 || "");
    const area = areas(data, sido).some((entry) => entry.code5 === q.get("area")) ? q.get("area") : sido;
    const read = ORDER.includes(q.get("read")) ? q.get("read") : "";
    return { sido, area, read };
  }

  function toQuery({ sido, area, read }) {
    const q = new URLSearchParams({ sido });
    if (area && area !== sido) q.set("area", area);
    if (read) q.set("read", read);
    return "?" + q.toString();
  }

  return { ORDER, areas, rows, summary, legalCells, agedCell, burdenCells, legalCount, burdenCount, redevText, reading, parseQuery, toQuery, fmt, fmt2 };
});
