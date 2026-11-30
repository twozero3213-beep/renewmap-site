(function (root, build) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = build();
  else root.RenewWalkStairsModel = build();
})(typeof window === "undefined" ? this : window, function () {
  "use strict";
  const number = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });   // 원장 값은 소수 6자리까지 있으나 화면은 쉼터 칸과 같은 2자리

  function rows(data, area, sort = "stairs") {
    const field = sort === "walk" ? "walk" : "stairs";
    return data.dongs.filter((row) => row.g.startsWith(area)).sort((a, b) =>
      (b[field] ?? -1) - (a[field] ?? -1) || a.n.localeCompare(b.n, "ko") || a.c.localeCompare(b.c));
  }

  function selection(areaRows, showAll = false) {
    const signaled = areaRows.filter((row) => row.state === "both" || row.state === "signals");
    return { rows: showAll ? areaRows : signaled, bothSignals: signaled.length,
      withStairs: signaled.filter((row) => row.state === "both").length };
  }

  function valueText(value, unit) {
    return Number.isFinite(value) ? number.format(value) + unit : "자료 없음";
  }

  function stateText(row) {
    switch (row.state) {
      case "both": return "두 신호 · 지도에 계단 있음";
      case "signals": return "두 신호 · 지도에 계단 0곳";
      case "partial": return row.signals.aged ? "초고령 신호만" : "사고 다발 신호만";
      case "none": return "두 신호 모두 꺼짐";
      default: return "추가확인";
    }
  }

  return { rows, selection, valueText, stateText };
});
