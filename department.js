(function (root, build) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = build(require("./cellpack.js"));
  else root.RenewDepartment = build(root.RenewCellPack);
})(typeof window === "undefined" ? this : window, function (cellPack) {
  "use strict";
  const number = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
  const fmt = (value) => number.format(value);
  const missing = "공개자료 없음";
  const city = "26";
  const explore = (area, query = "") => "explore.html" + query + "#map/21" + (area === city ? "" : "/" + area);
  const ministry = { label: "국토교통부 쇠퇴진단지표", href: "https://www.city.go.kr/portal/notice/opensys/contents02/link.do" };
  const residentPopulation = { label: "KOSIS 행정동별 주민등록인구", href: "https://kosis.kr/statHtml/statHtml.do?orgId=101&tblId=DT_1B04005N" };
  const knownStatus = "자료 대조 필요";
  const asOf = (kind, date) => date ? [kind, date].filter(Boolean).join(" ") : "자료 날짜 미확인";

  function publicSources(sources, area) {
    return (sources || []).filter((source) => !source.codes || source.codes.includes(area))
      .map((source) => ({ label: source.name || source.org,
        href: source.url || (/^\d{8}$/.test(source.id) ? "https://www.data.go.kr/data/" + source.id + "/fileData.do" : "") }))
      .filter((source) => source.href && source.label);
  }

  function safetyCards(home, catalog, area) {
    const linked = [
      ["shade", "그늘막 공개 설치 기록", "공개 원자료의 기록 수입니다. 한 좌표에 여러 그늘막이 기록될 수 있습니다."],
      ["cool", "공개 무더위 쉼터", "공개 원자료의 시설 기록 수입니다."],
      ["slope", "급경사지 관리 목록", "공개 관리 목록의 기록 수입니다. 현재 상태는 각 구간에서 확인합니다."],
    ];
    const cards = linked.map(([id, label, rule]) => {
      const row = home.kpis.find((item) => item.id === id);
      const value = row?.values?.[area.code];
      const sources = publicSources(row?.sources, area.code);
      const scope = (row?.sources || []).find((entry) => entry.codes?.includes(area.code)) || row;
      const link = { label: "선택한 구·군의 안전 지도", href: explore(area.code, "?layer=safety" +
        (scope?.id && /^\d{8}$/.test(scope.id) ? "&facility=" + scope.id : "")) };
      return { id, label, value: Number.isFinite(value) ? fmt(value) + "건" : missing, basis: asOf(scope?.base_kind, scope?.base_date),
        rule, links: [...sources, link] };
    });
    const heat = home.series.find((row) => row.id === "heat_er");
    const series = heat?.values?.[area.code];
    const recent = series?.at(-1);
    const last = heat?.years?.at(-1);
    cards.push({ id: "heat", label: "온열질환 응급실 신고",
      value: Number.isFinite(recent) ? last + "년 " + fmt(recent) + "명" : missing,
      basis: asOf(heat?.base_kind, heat?.base_date),
      rule: (heat?.partial_last && heat.base_date ? last + "년 값은 " + heat.base_date + "까지의 신고입니다. " : "") +
        "2019년 이후 시·군·구는 증상 발생지 기준입니다. 연도별 감시 기간을 확인한 뒤 비교합니다.",
      links: publicSources(heat?.sources, area.code), headers: ["연도", "신고 인원", "기간 정보"],
      rows: (heat?.years || []).map((year, i) => [year, Number.isFinite(series?.[i]) ? fmt(series[i]) + "명" : missing,
        year === last && heat.partial_last ? "자료 기준일까지 집계" : "여름철 감시 자료"]),
    });
    const places = (catalog?.sites || []).filter((site) => area.code === city || site.district === area.name);
    cards.push({ id: "places", label: "생활환경 공개 점검 장소",
      value: !catalog ? "자료 불러오기 실패" : places.length ? fmt(places.length) + "곳" : "이 구·군의 공개 목록 없음",
      basis: asOf("목록 편집일", catalog?.revision),
      rule: "보행 구간·화장실·돌봄·주민공간 중 공개 출처를 확인한 장소를 셉니다.",
      links: [{ label: "부산 전체 현장 인계 열기", href: "field/livability.html#lifePendingTitle" }],
      headers: ["장소와 현장 점검", "구·군", "자료 날짜와 원문"], rows: places.map((site) => [
        { label: site.name, href: "field/livability.html?site=" + encodeURIComponent(site.id) }, site.district,
        { label: asOf(site.source.dateKind, site.source.date), href: site.source.url },
      ]),
    });
    return cards;
  }

  function buildingAge(buildings, index, area) {
    const official = index?.sigungu?.find((entry) => entry.sido2 === "21" && entry.code5 === area);
    const rows = (buildings?.dongs || []).filter((row) => area === city ? row.sigungu_code.startsWith(city) : row.sigungu_code === official?.mois_code5);
    const data = rows.flatMap((row) => {
      const cell = row.cells.find((item) => item.indicator_code === "AGING_30Y_COUNT");
      if (!Number.isFinite(cell?.value) || cell.value < 0 || cell.value > 100 || !Number.isSafeInteger(cell.sample_n) ||
          cell.sample_n <= 0 || !cell.reference_date) return [];
      const old = Math.round(cell.value * cell.sample_n / 100);
      if (Math.abs(old * 100 / cell.sample_n - cell.value) > 0.00001) return [];
      return [{ name: row.name, code: cell.area_code, date: cell.reference_date, total: row.buildings_total, denominator: cell.sample_n, old }];
    });
    const dates = new Set(data.map((row) => row.date));
    const denominator = data.reduce((sum, row) => sum + row.denominator, 0);
    const old = data.reduce((sum, row) => sum + row.old, 0);
    return { data, dates, denominator, old, totalRows: rows.length };
  }

  function latestCell(dong, id) {
    return dong.cells.reduce((latest, cell) => {
      if (cell.indicator_code !== id) return latest;
      return !latest || cell.base_year > latest.base_year ||
        (cell.base_year === latest.base_year && (cell.reference_date || "") > (latest.reference_date || "")) ? cell : latest;
    }, null);
  }

  function currentDecline(doc, cityGlance, area) {
    if (area === city) {
      const busan = cityGlance?.sido?.find((entry) => entry.code2 === "21");
      return { old: busan?.met2, total: busan?.dongs, year: cityGlance?.base_year, rows: [] };
    }
    const unpacked = cellPack.unpack(doc || {});
    const rows = (unpacked.dongs || []).flatMap((dong) => {
      const cell = latestCell(dong, "DECLINE_MET_COUNT");
      return cell ? [{ name: dong.name, value: cell.value, year: cell.base_year }] : [];
    });
    const years = new Set(rows.map((row) => row.year));
    return { old: years.size === 1 ? rows.filter((row) => Number.isFinite(row.value) && row.value >= 2).length : null,
      total: rows.length, year: years.size === 1 ? [...years][0] : null, rows };
  }

  function renewalCards(data, area) {
    const { buildings, index, emd, living, glance, vacant, outlines } = data;
    const decline = currentDecline(emd, glance, area.code);
    const age = buildingAge(buildings, index, area.code);
    const localLiving = cellPack.unpack(living || {});
    const adminDongs = emd?.dongs || localLiving.dongs || [];
    const localAge = new Map((localLiving.dongs || []).map((dong) => [dong.code7, latestCell(dong, "POP_AGED65_PCT")]));
    const ageDates = new Set();
    let agedCount = 0, populationCount = 0;
    const aged = adminDongs.map((dong) => {
      const cell = localAge.get(dong.code7);
      if (!Number.isFinite(cell?.value)) return [dong.name, missing, "자료 날짜 미확인"];
      agedCount++;
      const date = cell.reference_date || cell.base_year;
      ageDates.add(date);
      return [dong.name, fmt(cell.value) + "%", date || "자료 날짜 미확인"];
    });
    const official = index?.sigungu?.find((entry) => entry.sido2 === "21" && entry.code5 === area.code);
    const regionStatus = area.code === city ? null : !index ? "자료 불러오기 실패" : official ? null : "지역 코드 대조 필요";
    const vacantArea = vacant?.gus?.find((entry) => String(entry.gu) === official?.mois_code5);
    const population = (emd?.dongs || []).map((dong) => {
      const samples = new Map(dong.series?.DECLINE_POP_TOTAL || []);
      const previous = samples.get(decline.year - 5), current = samples.get(decline.year);
      const observed = (value) => Number.isSafeInteger(value) && value >= 0;
      const comparable = observed(previous) && previous > 0 && observed(current);
      if (comparable) populationCount++;
      return [dong.name, observed(previous) ? fmt(previous) + "명" : missing,
        observed(current) ? fmt(current) + "명" : missing, comparable ? fmt((current - previous) / previous * 100) + "%" : "비교 기준 확인 필요"];
    });
    const coverage = (count) => adminDongs.length ? "자료 " + fmt(count) + " / " + fmt(adminDongs.length) + "곳" : "행정동 자료 보기";
    const notCounted = decline.rows.filter((row) => !Number.isFinite(row.value)).length;
    return [
      { id: "decline", label: "쇠퇴 기준을 2개 이상 확인한 동",
        value: Number.isFinite(decline.old) ? fmt(decline.old) + " / " + fmt(decline.total) + "동" : missing,
        basis: asOf("기준연도", decline.year),
        rule: "공개 원장의 3개 기준에서 2개 이상을 확인한 곳을 셉니다. 추가확인 요건은 확인 수에 더하지 않습니다." +
          (notCounted ? " 기준 수를 확인하지 못한 " + fmt(notCounted) + "곳도 전체 동 수에 들어갑니다." : ""),
        links: [ministry, { label: "쇠퇴 기준 지도", href: explore(area.code, "?ind=DECLINE_MET_COUNT") }],
        headers: ["행정동", "확인한 기준 수", "기준연도"], rows: decline.rows.map((row) => [row.name, row.value ?? "추가확인", row.year ?? "미확인"]) },
      { id: "age", label: "30년 이상 건축물 비율",
        value: !buildings ? "자료 불러오기 실패" : regionStatus ||
          (age.denominator && age.dates.size === 1 ? fmt(age.old / age.denominator * 100) + "%" : missing),
        basis: age.dates.size === 1 ? asOf("건축물대장 기준일", [...age.dates][0]) : "기준일 확인 필요",
        rule: "대장 기준일에 사용승인 후 만 30년 이상 지난 주건축물을 셉니다. 분모는 사용승인일이 있는 주건축물입니다. " + (age.denominator ?
          fmt(age.old) + " / " + fmt(age.denominator) + "동, 자료가 있는 법정동 " + age.data.length + " / " + age.totalRows + "곳. " : "") +
          "건물 나이 지도는 연 단위로 계산합니다. 공모에 사용하는 건축물 연한은 해당 공고·지침에서 확인합니다.",
        links: [{ label: "국토교통부 건축HUB 건축물대장 표제부", href: "https://www.data.go.kr/data/15134735/openapi.do" },
          { label: "리뉴맵 공개 지표 원장", href: "data/dashboard.json" },
          { label: "연도별 건물 나이", href: "time4d.html" }],
        headers: ["법정동", "30년 이상", "승인일 있는 주건축물", "목록상 주건축물"],
        rows: age.data.map((row) => [outlines?.files?.[row.code] ? { label: row.name, href: "time4d.html?bjd=" + encodeURIComponent(row.code) } : row.name,
          fmt(row.old), fmt(row.denominator), fmt(row.total)]) },
      { id: "older", label: "행정동별 65세 이상 인구 비율",
        value: area.code !== city && !living ? "자료 불러오기 실패" : coverage(agedCount),
        basis: ageDates.size > 1 ? "행정동마다 기준일이 다릅니다" : ageDates.size ? asOf("자료 기준일", [...ageDates][0]) : "행정동 단위",
        rule: "행정동별 65세 이상 인구를 해당 동의 전체 인구로 나눈 공개 비율입니다. 구·군 합계에는 인구 가중치가 필요합니다.",
        links: [residentPopulation,
          { label: "고령 인구 지도", href: explore(area.code, "?ind=POP_AGED65_PCT") }],
        headers: ["행정동", "65세 이상 비율", "자료 날짜"],
        rows: aged },
      { id: "population", label: "최근 5년 인구 증감",
        value: area.code !== city && !emd ? "자료 불러오기 실패" : coverage(populationCount),
        basis: decline.year ? (decline.year - 5) + "년 말과 " + decline.year + "년 말" : "행정동 단위",
        rule: "같은 행정동 코드의 두 연말 주민등록인구 차이를 5년 전 인구로 나눕니다. 행정동 개편이 있었던 곳은 원자료에서 경계를 대조합니다.",
        links: [residentPopulation,
          { label: "동네 인구 시계열 보기", href: explore(area.code, "?ind=DECLINE_POP_TOTAL") }],
        headers: ["행정동", "5년 전 연말", "기준 연말", "증감률"], rows: population },
      { id: "vacant", label: "공개 빈집 집계",
        value: !vacant ? "자료 불러오기 실패" : regionStatus ||
          (Number.isFinite(vacantArea?.total) ? fmt(vacantArea.total) + "호" : "해당 지역 공개 집계 없음"),
        basis: asOf("조사 기준일", vacantArea?.base_date),
        rule: "구별 공개 조사·계획에 실린 집계입니다. 조사 시점과 분류가 다르면 합산과 순위 비교를 보류합니다.",
        links: [vacantArea?.url && { label: area.name + " 공개 원문", href: vacantArea.url },
          { label: "공개 빈집 집계 목록", href: "field/idle.html#vacantHeading" }].filter(Boolean) },
      { id: "program", label: "공모 사전검토",
        value: knownStatus, basis: "공고·지침 판본별 검토",
        rule: "공모 원문과 사업구역 범위를 확인하고 후보를 비교합니다.",
        links: [{ label: "공모 요건과 지원 사업 보기", href: "programs.html" },
          { label: "동을 고르고 ‘받을 문서’에서 4-1표 보기", href: explore(area.code, "?report=brief&frag=MLIT-DECLINE") }] },
    ];
  }

  function efficiency(values) {
    const { total, elder, child, cost, elderWeight, childWeight, radius } = values;
    if (![total, elder, child].every(Number.isSafeInteger) || total <= 0 || elder < 0 || child < 0 ||
        child + elder > total || !Number.isFinite(cost) || cost <= 0 ||
        ![elderWeight, childWeight].every((value) => Number.isFinite(value) && value >= 0) || ![50, 70, 100].includes(radius)) return null;
    const weighted = total - elder - child + elder * elderWeight + child * childWeight;
    const raw = weighted / cost;
    return Number.isFinite(raw) ? { ...values, weighted, raw } : null;
  }

  function compareEfficiency(cases) {
    return cases.map((entry) => {
      const group = cases.filter((candidate) => candidate.radius === entry.radius &&
        candidate.elderWeight === entry.elderWeight && candidate.childWeight === entry.childWeight && candidate.example === entry.example);
      const low = Math.min(...group.map((candidate) => candidate.raw)), high = Math.max(...group.map((candidate) => candidate.raw));
      return { ...entry, score: high > low ? (entry.raw - low) / (high - low) * 100 : null };
    });
  }

  return { city, explore, fmt, safetyCards, renewalCards, efficiency, compareEfficiency };
});
