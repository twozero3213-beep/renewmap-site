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
  const viewNames = Object.freeze({ renewal: "도시재생과", construction: "건설과", transport: "교통과", budget: "기획예산", safety: "재난안전과" });
  const explore = (area, query = "") => "explore.html" + query + "#map/21" + (area === city ? "" : "/" + area);
  const triageLink = (area) => ({ label: "정비 검토 3축 보기", href: "triage.html?sido=21" + (area === city ? "" : "&area=" + area) });
  const budgetHref = (area, theme) => "budget.html?sgg=" + area + "&theme=" + theme;
  const districtBudget = (area) => area === city
    ? { label: "부산 구·군별 예산 검토 목록", href: "department.html?view=budget&area=" + city + "&card=budget-areas" }
    : { label: "선택한 구·군의 예산 우선 검토", href: budgetHref(area, "all") };
  const dongLink = (name, code, indicator) => /^21\d{6}$/.test(code)
    ? { label: name, href: explore(code.slice(0, 5), "?ind=" + indicator) + "/" + code } : name;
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

  function facilityCard(home, area, id, label, rule) {
    const row = home.kpis.find((item) => item.id === id);
    const value = row?.values?.[area.code];
    const scope = (row?.sources || []).find((entry) => entry.codes?.includes(area.code)) || row;
    const link = { label: area.name + " 시설 지도", href: explore(area.code, "?layer=safety" +
      (scope?.id && /^\d{8}$/.test(scope.id) ? "&facility=" + scope.id : "")) };
    return { id, label, value: Number.isFinite(value) ? fmt(value) + "건" : missing, basis: asOf(scope?.base_kind, scope?.base_date),
      rule, links: [link, ...publicSources(row?.sources, area.code)] };
  }

  function placesCard(catalog, area, walkOnly = false) {
    const hasList = Array.isArray(catalog?.sites);
    const places = (hasList ? catalog.sites : []).filter((site) => (area.code === city || site.district === area.name) &&
      (!walkOnly || site.category === "walk"));
    const links = [{ label: "부산 전체 생활환경 현장 인계", href: "field/livability.html#lifePendingTitle" }];
    let value = hasList ? "이 구·군의 공개 목록 없음" : "자료 불러오기 실패";
    let rule = walkOnly ? "공개 회의록과 공사·정비 안내에서 확인한 보행 구간입니다. 표에서 장소를 열어 통행 상태와 우회 경로를 기록합니다." :
      "보행 구간·화장실·돌봄·주민공간 중 공개 출처를 확인한 장소를 셉니다.";
    if (places.length) value = fmt(places.length) + (walkOnly ? "개 구간" : "곳");
    else if (walkOnly && hasList) {
      value = "공개 사례 미수록";
      rule = "이 지역에서 공개 회의록이나 정비 안내로 확인해 수록한 보행 구간이 없습니다. 행정동별 보행사고와 지도 계단은 아래 비교표에서 확인할 수 있습니다.";
      links.unshift({ label: area.name + " 보행사고·계단 비교표", href: "#walkStairs" });
    }
    return { id: walkOnly ? "walk" : "places", label: walkOnly ? "보행로 현장 확인 구간" : "생활환경 공개 점검 장소",
      value, basis: asOf("목록 편집일", catalog?.revision), rule, links,
      headers: ["장소와 현장 점검", "구·군", "자료 날짜와 원문"], rows: places.map((site) => [
        { label: site.name, href: "field/livability.html?site=" + encodeURIComponent(site.id) }, site.district,
        { label: asOf(site.source.dateKind, site.source.date), href: site.source.url },
      ]),
    };
  }

  function safetyCards(home, catalog, area) {
    const cards = [
      facilityCard(home, area, "shade", "그늘막 공개 설치 기록", "공개 원자료의 기록 수입니다. 한 좌표에 여러 그늘막이 기록될 수 있습니다."),
      facilityCard(home, area, "cool", "무더위쉼터 등록 기록", "파일 기준일에 부산시 목록에 등록된 기록 수입니다. 오늘 이용할 수 있는지는 시설에 확인하세요."),
      facilityCard(home, area, "slope", "급경사지 관리 목록", "공개 관리 목록의 기록 수입니다. 현재 상태는 각 구간에서 확인합니다."),
    ];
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
    cards.push(placesCard(catalog, area));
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
    return (dong.cells || []).reduce((latest, cell) => {
      if (cell.indicator_code !== id) return latest;
      return !latest || cell.base_year > latest.base_year ||
        (cell.base_year === latest.base_year && (cell.reference_date || "") > (latest.reference_date || "")) ? cell : latest;
    }, null);
  }

  function currentDongs(doc) {
    const past = new Set((doc?.unmatched || []).filter((item) => item.side === "csv_only").map((item) => item.code));
    return (doc?.dongs || []).filter((dong) => !past.has(dong.code7));
  }

  function currentDecline(doc, cityGlance, area) {
    if (area === city) {
      const busan = cityGlance?.sido?.find((entry) => entry.code2 === "21");
      return { old: busan?.met2, total: busan?.dongs, year: cityGlance?.base_year, rows: [] };
    }
    const unpacked = cellPack.unpack(doc || {});
    const rows = currentDongs(unpacked).map((dong) => {
      const cell = latestCell(dong, "DECLINE_MET_COUNT");
      return { name: dong.name, code: dong.code7, value: cell?.value, year: cell?.base_year };
    });
    const years = new Set(rows.map((row) => row.year).filter(Number.isInteger));
    return { old: years.size === 1 && rows.some((row) => Number.isFinite(row.value)) ? rows.filter((row) => Number.isFinite(row.value) && row.value >= 2).length : null,
      total: rows.length, year: years.size === 1 ? [...years][0] : null, rows };
  }

  function renewalCards(data, area) {
    const { buildings, index, emd, living, glance, vacant, outlines } = data;
    const decline = currentDecline(emd, glance, area.code);
    const age = buildingAge(buildings, index, area.code);
    const localLiving = cellPack.unpack(living || {});
    const adminDongs = emd ? currentDongs(emd) : localLiving.dongs || [];
    const localAge = new Map((localLiving.dongs || []).map((dong) => [dong.code7, latestCell(dong, "POP_AGED65_PCT")]));
    const ageDates = new Set();
    const ageRates = [];
    let populationCount = 0;
    const aged = adminDongs.map((dong) => {
      const cell = localAge.get(dong.code7);
      const link = dongLink(dong.name, dong.code7, "POP_AGED65_PCT");
      if (!Number.isFinite(cell?.value) || cell.value < 0 || cell.value > 100) return [link, missing, "자료 날짜 미확인"];
      ageRates.push(cell.value);
      ageDates.add(cell.reference_date);
      return [link, fmt(cell.value) + "%", cell.reference_date || (cell.base_year ? cell.base_year + "년 · 기준일 미확인" : "자료 날짜 미확인")];
    });
    const official = index?.sigungu?.find((entry) => entry.sido2 === "21" && entry.code5 === area.code);
    const regionStatus = area.code === city ? null : !index ? "자료 불러오기 실패" : official ? null : "지역 코드 대조 필요";
    const vacantArea = vacant?.gus?.find((entry) => String(entry.gu) === official?.mois_code5);
    const vacantRows = (vacant?.gus || []).filter((entry) => area.code === city || entry === vacantArea);
    const population = currentDongs(emd).map((dong) => {
      const samples = new Map(dong.series?.DECLINE_POP_TOTAL || []);
      const previous = samples.get(decline.year - 5), current = samples.get(decline.year);
      const observed = (value) => Number.isSafeInteger(value) && value >= 0;
      const comparable = observed(previous) && previous > 0 && observed(current);
      if (comparable) populationCount++;
      return [dongLink(dong.name, dong.code7, "DECLINE_POP_TOTAL"), observed(previous) ? fmt(previous) + "명" : missing,
        observed(current) ? fmt(current) + "명" : missing, comparable ? fmt((current - previous) / previous * 100) + "%" : "비교 기준 확인 필요"];
    });
    const coverage = (count) => adminDongs.length ? "자료 " + fmt(count) + " / " + fmt(adminDongs.length) + "곳" : "행정동 자료 보기";
    const ageDate = ageDates.size === 1 && [...ageDates][0];
    let ageSummary = coverage(ageRates.length);
    if (ageDate) {
      const low = fmt(Math.min(...ageRates)), high = fmt(Math.max(...ageRates));
      ageSummary = "동별 " + low + (low === high ? "" : "~" + high) + "%";
    }
    const notCounted = decline.rows.filter((row) => !Number.isFinite(row.value)).length;
    return [
      { id: "decline", label: "쇠퇴 3요건 중 2개 이상 해당하는 동",
        value: !(area.code === city ? glance : emd) ? "자료 불러오기 실패" :
          Number.isFinite(decline.old) ? fmt(decline.old) + " / " + fmt(decline.total) + "동" : missing,
        basis: asOf("기준연도", decline.year),
        rule: "국토교통부 쇠퇴진단지표와 주민등록·사업체 자료를 대조해 해당이 확인된 요건만 셉니다. 추가확인 요건은 확인 수에서 제외합니다." +
          (notCounted ? " 기준 수를 확인하지 못한 " + fmt(notCounted) + "곳도 전체 동 수에 들어갑니다." : ""),
        links: [triageLink(area.code), { label: "쇠퇴 기준 지도", href: explore(area.code, "?ind=DECLINE_MET_COUNT") }, ministry],
        headers: ["행정동 지도", "확인한 기준 수", "기준연도"], rows: decline.rows.map((row) => [dongLink(row.name, row.code, "DECLINE_MET_COUNT"), row.value ?? "추가확인", row.year ?? "미확인"]) },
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
        value: area.code === city ? "구·군별로 보기" : !living ? "자료 불러오기 실패" : ageSummary,
        basis: area.code === city ? "구·군을 선택하면 동별 비율을 확인할 수 있습니다" :
          ageDate ? coverage(ageRates.length) + " · " + asOf("자료 기준일", ageDate) :
          ageDates.size > 1 ? "행정동 간 기준일 대조 필요" : "행정동별 자료 기준일 미확인",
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
          (area.code === city && vacantRows.length ? "구·군별 자료 " + fmt(vacantRows.length) + "곳" :
            Number.isFinite(vacantArea?.total) ? fmt(vacantArea.total) + "호" : "해당 지역 공개 집계 없음"),
        basis: area.code === city && vacantRows.length ? "구·군별 조사 기준일" : asOf("조사 기준일", vacantArea?.base_date),
        rule: "구별 공개 조사·계획에 실린 집계입니다. 조사 시점과 분류가 다르면 합산과 순위 비교를 보류합니다.",
        links: [vacantArea?.url && { label: area.name + " 공개 원문", href: vacantArea.url },
          { label: "부산 공개 빈집 집계 목록", href: "field/idle.html#vacantHeading" }].filter(Boolean),
        headers: ["구·군", "공개 집계", "조사 기준일과 출처"], rows: vacantRows.map((entry) => [entry.gu_name,
          Number.isFinite(entry.total) ? fmt(entry.total) + "호" : missing,
          entry.url ? { label: asOf("조사 기준일", entry.base_date), href: entry.url } : asOf("조사 기준일", entry.base_date)]) },
      { id: "program", label: "공모 사전검토",
        value: knownStatus, basis: "공고·지침 판본별 검토",
        rule: "공모 원문과 사업구역 범위를 확인하고 후보를 비교합니다.",
        links: [{ label: "공모 요건과 지원 사업 보기", href: "programs.html" },
          { label: "동을 고르고 ‘받을 문서’에서 4-1표 보기", href: explore(area.code, "?report=brief&frag=MLIT-DECLINE") }] },
    ];
  }

  function livingCard(data, area, view, id, code, label, sourceId, rule) {
    const { home, living, livingIndex } = data;
    const source = livingIndex?.sources?.[sourceId];
    const citywide = area.code === city;
    const places = citywide ? home.areas.filter((item) => item.sido === "부산광역시" && item.code !== city)
      : cellPack.unpack(living)?.dongs || [];
    const cells = citywide ? [] : places.map((dong) => latestCell(dong, code));
    const dates = [...new Set(cells.map((cell) => cell?.reference_date).filter(Boolean))];
    const unit = livingIndex?.indicators?.find((item) => item.code === code)?.unit || cells.find((cell) => cell?.unit)?.unit;
    const known = cells.filter((cell) => Number.isFinite(cell?.value)).length;
    const sample = cells.find((cell) => cell?.source_url);
    const links = [{ label: area.name + " " + label + " 지도", href: explore(area.code, "?ind=" + code) }];
    if (source?.url || sample?.source_url) links.push({ label: source?.name || sample.source_name, href: source?.url || sample.source_url });
    return { id, label,
      value: citywide ? "구·군별로 보기" : !living ? "자료 불러오기 실패" : known ? "자료 " + fmt(known) + " / " + fmt(places.length) + "곳" : missing,
      basis: "행정동 · " + (dates.length > 1 ? "행정동마다 기준일이 다릅니다" : asOf("기준일", dates[0] || source?.base_date)),
      rule, links, headers: citywide ? ["행정동 자료를 볼 구·군"] : ["행정동 지도", label, "자료 기준일"],
      rows: citywide ? places.map((item) => [{ label: item.name, href: "department.html?view=" + view + "&area=" + item.code + "&card=" + id }])
        : places.map((dong, i) => [dongLink(dong.name, dong.code7, code), Number.isFinite(cells[i]?.value) ? fmt(cells[i].value) + (unit || "") : missing,
          cells[i]?.reference_date || "자료 날짜 미확인"]) };
  }

  function fieldWorkCards(data, area, view) {
    const walk = placesCard(data.catalog, area, true);
    if (view === "construction") return [walk,
      livingCard(data, area, view, "park", "PARK_AREA_PER_CAPITA", "주민 1인당 도시공원 면적", "park",
        "공원 좌표가 들어간 행정동의 공원 면적을 합해 주민등록인구로 나눕니다. 경계에 걸친 공원과 실제 보행 출입구는 현장에서 확인합니다."),
      facilityCard(data.home, area, "slope", "급경사지 관리 목록", "부산시와 구·군의 공개 관리 구간입니다. 지도를 열어 생활권 보행로와 인접한 구간을 확인합니다."),
      facilityCard(data.home, area, "weak", "D·E등급 공공 안전취약시설", "국토안전관리원 공개 파일에 등재된 시설 기록입니다. 시설 상태는 관리기관의 최신 점검자료에서 확인합니다.")];
    return [
      livingCard(data, area, view, "stops", "BUS_STOP_DENSITY", "버스정류장 밀도", "bus",
        "같은 좌표의 정류장을 한 번 세고 행정동 면적(㎢)으로 나눕니다. 쉼터 설치 여부와 배차 간격은 정류장별 현장 자료에서 확인합니다."),
      livingCard(data, area, view, "pedestrian", "ELDERLY_PED_ACCIDENT_ZONES", "보행노인 교통사고 다발지역", "ped_accident",
        "한국도로교통공단이 선정한 다발지역의 중심 좌표가 해당 행정동에 들어간 곳을 셉니다. 0곳은 공개 선정 목록에서 일치한 곳이 없다는 뜻입니다."),
      walk];
  }

  const workSignals = [
    { id: "aged", label: "노인복지", source: "kosis_age" }, { id: "park", label: "공원녹지", source: "park" },
    { id: "er", label: "보건·응급", source: "emergency" }, { id: "walk", label: "교통안전", source: "ped_accident" },
  ];

  function budgetCards({ budget, triage, livingIndex }, area) {
    const inScope = (code) => area.code === city || area.code === code;
    const districts = (budget?.sgg || []).filter((g) => g.sido === "21" && inScope(g.code5));
    const districtsByCode = new Map((triage?.sgg || []).map((g) => [g.code5, g.name]));
    const byDong = new Map((budget?.dongs || []).filter((item) => budget.sgg[item[2]]?.sido === "21" && inScope(budget.sgg[item[2]].code5))
      .map((item) => [item[0], item[4]]));
    const positions = workSignals.map((spec) => budget?.signals?.findIndex((entry) => entry.id === spec.id) ?? -1);
    const rows = [];
    // 정비 목록은 현행 경계에 맞춘 동만 담는다. 예산 자료에는 개편 전 녹산동 코드도 남아 있다.
    for (const dong of (triage?.dongs || [])) {
      if (!dong.g.startsWith("21") || !inScope(dong.g) || !budget) continue;
      const requirements = dong.req || [];
      const yes = requirements.filter((entry) => entry === true).length;
      const no = requirements.filter((entry) => entry === false).length;
      const on = [], unknown = [];
      if (yes >= 2) on.push("도시재생");
      else if (no < 2) unknown.push("도시재생 추가확인");
      const flags = byDong.get(dong.c);
      for (const [i, spec] of workSignals.entries()) {
        const value = flags?.[positions[i]];
        if (value === 1) on.push(spec.label);
        else if (value !== 0) unknown.push(spec.label + " 자료 없음");
      }
      const name = area.code === city ? (districtsByCode.get(dong.g) || dong.g) + " " + dong.n : dong.n;
      rows.push({ name, count: on.length, pending: on.length < 2 && on.length + unknown.length >= 2,
        cells: [dongLink(name, dong.c, "DECLINE_MET_COUNT"), on.join(", ") || (unknown.length === 5 ? "미확인" : "확인된 분야 0개"),
          unknown.join(", ") || "모두 대조"] });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name, "ko"));
    const filters = [
      { id: "two", label: "2개 분야 이상 해당", rows: rows.filter((r) => r.count >= 2).map((r) => r.cells) },
      { id: "five", label: "5개 분야 모두 해당", rows: rows.filter((r) => r.count === 5).map((r) => r.cells) },
      { id: "pending", label: "2개 분야 해당 여부 추가확인", rows: rows.filter((r) => r.pending).map((r) => r.cells) },
      { id: "all", label: "전체 행정동", rows: rows.map((r) => r.cells) },
    ];
    const confirmed = filters[0].rows.length, pending = filters[2].rows.length;
    const legalDate = triage?.sources?.find((s) => s.for.includes("쇠퇴"))?.base;
    const erDistance = livingIndex?.indicators?.find((item) => item.code === "ER_NEAREST_M")?.standard?.value;
    const criteria = workSignals.map((spec, i) => {
      const rule = spec.id === "er" && Number.isFinite(erDistance)
        ? "동 대표점에서 응급의료센터까지 직선 " + fmt(erDistance) + "m 초과(참고 환산)" : budget?.signals?.[positions[i]]?.rule;
      return spec.label + " · " + (rule || "기준 미확인");
    });
    const sources = workSignals.flatMap((spec) => {
      const source = livingIndex?.sources?.[spec.source];
      return source?.url ? [{ label: spec.label + " · " + source.name + " · " + asOf("기준일", source.base_date), href: source.url }] : [];
    });
    const overlap = { id: "overlap", label: "두 분야 이상 함께 검토할 동",
      value: !budget || !triage ? "자료 불러오기 실패" : !rows.length ? missing :
        fmt(confirmed) + "곳 확인" + (pending ? " · " + fmt(pending) + "곳 추가확인" : ""),
      basis: "행정동 · 분야별 기준일", headers: ["행정동 지도", "해당 분야", "추가확인·자료 없음"],
      rows: filters[3].rows, filters,
      rule: "같은 행정동에서 도시재생은 쇠퇴 3요건 중 2개 이상을 확인했을 때 셉니다.\n" + criteria.join("\n") +
        "\n도시지역 공원 기준과 응급 거리 환산을 동 단위로 비교했습니다. 실제 부서 배정과 예산은 기관 업무대장에서 확인합니다." +
        (!livingIndex ? " 생활 지표의 출처별 기준일을 불러오지 못했습니다." : ""),
      links: [triageLink(area.code)],
      sources: [{ label: "도시재생 · " + (legalDate || "기준일 미확인"), href: ministry.href }, ...sources] };
    return [overlap, { id: "budget-areas", label: "구·군별 예산 검토", value: !budget ? "자료 불러오기 실패" :
      districts.length ? (area.code === city ? fmt(districts.length) + "개 구·군" : area.name) : missing,
      basis: "구·군 선택 후 행정동별로 비교", rule: "생활 기반·고령 돌봄·쇠퇴 지표에서 확인할 자료를 고릅니다. 사업비와 집행 여부는 구·군 예산서에서 확인합니다.",
      links: [{ label: "공개 예산 검토 자료", href: "data/national/budget.json" }],
      headers: ["구·군", "생활 기반", "고령·돌봄", "쇠퇴 지표"], rows: districts.map((g) => [g.name,
        { label: "공원·응급·보행", href: budgetHref(g.code5, "base") }, { label: "고령·돌봄", href: budgetHref(g.code5, "care") },
        { label: "쇠퇴 지표", href: budgetHref(g.code5, "renew") }]) }];
  }

  function cardsFor(view, data, area) {
    if (view === "renewal") return renewalCards(data, area);
    if (view === "budget") return budgetCards(data, area);
    if (view === "safety") return safetyCards(data.home, data.catalog, area);
    return fieldWorkCards(data, area, view);
  }

  function cardQuery(view, area, card, fields) {
    const query = new URLSearchParams({ view, area });
    if (card) query.set("card", card);
    if (card === "overlap" && fields && fields !== "two") query.set("fields", fields);
    return query;
  }

  function tableSelection(card, fields) {
    const filter = card.filters?.find((item) => item.id === fields) || card.filters?.[0];
    return { filter, rows: filter ? filter.rows : card.rows || [] };
  }

  function inquiryContext(home, params) {
    if (params.get("from") !== "department" || !Array.isArray(home?.areas)) return null;
    const view = params.get("view");
    const area = home.areas.find((item) => item.sido === "부산광역시" && item.code === params.get("area"));
    if (!Object.hasOwn(viewNames, view) || !area) return null;
    // 상담에는 이름과 공개 링크만 전달한다. 지표 데이터는 업무 화면에서 열 때 읽는다.
    const card = cardsFor(view, { home }, area).find((item) => item.id === params.get("card"));
    if (!card) return null;
    const fields = params.get("fields");
    const { filter } = tableSelection(card, fields);
    if (fields !== null && fields !== filter?.id) return null;
    return { department: viewNames[view], area: area.name, card: card.label, filter: filter?.label || "",
      href: "department.html?" + cardQuery(view, area.code, card.id, filter?.id) + "#deptDetail" };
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

  return { city, viewNames, explore, triageLink, districtBudget, fmt, safetyCards, renewalCards, fieldWorkCards, budgetCards,
    cardsFor, cardQuery, tableSelection, inquiryContext, efficiency, compareEfficiency };
});
