(function (root, build) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = build();
  else root.RenewShelterGapModel = build();
})(typeof window === "undefined" ? this : window, function () {
  "use strict";
  const two = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
  const ratioNumber = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const whole = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
  const fmt = (value) => Number.isFinite(value) ? ratioNumber.format(value) : "자료 미확인";
  const AGED = 20;   // 초고령 단계 구분(국내 통계, 법정 요건 아님). 자료 aged_rule과 같은 값
  const SORTS = { heat: "무더위 쉼터 1,000명당 적은 순", cold: "한파 쉼터 1,000명당 적은 순",
    heatShort: "무더위 쉼터 모자란 곳 수 많은 순", coldShort: "한파 쉼터 모자란 곳 수 많은 순" };

  const median = (data, id) => (data.ratio || []).find((entry) => entry.id === id)?.median;
  const hasCount = (row, id) => Number.isSafeInteger(row.cnt?.[id]) && row.cnt[id] >= 0;
  const hasRatio = (row, id) => hasCount(row, id) && Number.isSafeInteger(row.elders) && row.elders > 0 &&
    Number.isFinite(row.per?.[id]) && row.per[id] >= 0;
  const comparable = (row, id) => hasRatio(row, id) && ["half", "below", "ok"].includes(row.sig?.[id]);
  const countOnly = (row, id) => hasCount(row, id) ? whole.format(row.cnt[id]) + "곳" : "자료 미확인";

  // 중앙값에 닿으려면 몇 곳이 더 있어야 하는지(목표가 아닌 참고 수). 원자료 확인 전이거나 65세 이상 주민 수를 모르면 null
  function short(data, row, id) {
    const med = median(data, id);
    if (!comparable(row, id) || !Number.isFinite(med) || med < 0) return null;
    const target = med * row.elders / 1000;
    const tolerance = 4 * Number.EPSILON * Math.max(1, target);
    return Math.max(0, Math.ceil(target - tolerance) - row.cnt[id]);
  }

  // area가 5자리면 그 구·군, 2자리면 부산 전체. onlyAged면 초고령 동만. sort는 SORTS의 키(같으면 가나다, 모르는 값은 뒤로)
  function rows(data, area, onlyAged, sort = "heat") {
    const id = sort.startsWith("cold") ? "cold" : "heat";
    const key = sort.endsWith("Short") ? (row) => -(short(data, row, id) ?? -Infinity)
      : (row) => comparable(row, id) ? row.per[id] : Infinity;
    return (data.dongs || [])
      .filter((row) => row.g.startsWith(area) && (!onlyAged || row.aged >= AGED))
      .sort((a, b) => (key(a) - key(b)) || a.n.localeCompare(b.n, "ko"));
  }

  function summary(list, onlyAged = true) {
    const aged = list.filter((row) => row.aged >= AGED);
    const selected = onlyAged ? aged : list;
    const count = (id, sig) => selected.filter((row) => sig === "check" ? !comparable(row, id) : comparable(row, id) && row.sig[id] === sig).length;
    return { total: list.length, aged: aged.length, heatHalf: count("heat", "half"), coldHalf: count("cold", "half"),
      heatCheck: count("heat", "check"), coldCheck: count("cold", "check") };
  }

  // 표 칸: '쉼터 수곳 · 1,000명당'. 65세 이상 주민 수를 모르면 수만
  function countText(row, id) {
    if (!hasCount(row, id)) return "자료 미확인";
    return countOnly(row, id) + " · " + (hasRatio(row, id) ? fmt(row.per[id]) : "1,000명당 자료 미확인");
  }

  function eldersText(row) {
    const percent = Number.isFinite(row.aged) ? two.format(row.aged) + "%" : "비율 미확인";
    const people = Number.isSafeInteger(row.elders) && row.elders >= 0 ? whole.format(row.elders) + "명" : "인원 미확인";
    return percent + " · " + people + (row.aged >= AGED ? " (초고령)" : "");
  }

  function stateText(data, row, id) {
    const sig = row.sig[id];
    if (sig === "check") return data.states.check;
    if (!sig || !hasRatio(row, id)) return "자료 미확인";
    const need = short(data, row, id);
    return data.states[sig] + (need ? " · 중앙값까지 " + need + "곳" : "");
  }

  return { AGED, SORTS, median, short, rows, summary, countOnly, countText, eldersText, stateText, fmt };
});
