/* 연도별 건물 나이 보기(2026-11-13): 부산 법정동 건물을 입체로 세우고, 연도를 움직이면 사용승인일 기준으로 지어지고 낡아 가는 모습을 보여 준다.
   외곽선·높이는 GIS건물통합정보(data/bldg_outline), 사용승인일·용도는 건축물대장 표제부(data/buildings). 둘은 관리 건축물대장 PK(mgm_bld_pk)로 잇는다.
   연수는 '지금 있는 건물이 그대로 있다'고 보고 사용승인 연도를 빼는 달력 계산이다. 철거·신축 예측이 아니다(redev.js 도달 날짜와 같은 원칙). */
(function (root) {
  'use strict';
  const YEAR_FROM = 1960;
  const MAX_MAP_HEIGHT = 300;
  // v7: 동네 진단 지도와 같은 따뜻한 단계색(새 건물은 옅은 크림, 오래될수록 벽돌색). 날짜 없는 건물은 차가운 회색으로 따로 구분한다
  // v7 7회차: 30년 이상 한 단계면 원도심이 다 같은 적갈색이라 올해 화면에서 차이가 안 보였다 → 40년 이상을 더 짙게 나눈다
  const BANDS = [[0, '#f0e3c4', '20년 미만'], [20, '#e09a4c', '20~29년'], [30, '#a8452a', '30~39년'], [40, '#5c2214', '40년 이상']];
  const NO_DATE = '#b9bec5';

  // 사용승인 연도. 날짜가 없거나 1900년 전으로 적힌 것은 0(날짜 없음)
  function aprYear(b) {
    // 사용승인일이 같은 해 안의 범위로만 있는 건물(use_apr_span, 부산 1만여 동)은 그해로 센다. 원장(소개·구역 계산)은 이 건물을 '날짜 없음'으로 두어
    // 비율이 조금 다르다 — 화면에 그 수를 밝힌다(spanOnly). v9: 원장에 맞추면 연도를 아는 1만 동이 빠져 오히려 부정확해졌다
    const s = b.use_apr_day || (Array.isArray(b.use_apr_span) ? b.use_apr_span[0] : '');
    const y = Number(String(s || '').slice(0, 4));
    return y >= 1900 ? y : 0;
  }

  // 그해 기준 통계. 분모는 그해까지 사용승인된 날짜 있는 건물(주건축물). 날짜 없는 건물은 따로 센다
  function stats(blds, year) {
    let built = 0, over20 = 0, over30 = 0, noDate = 0;
    for (const b of blds) {
      const y = aprYear(b);
      if (!y) { noDate++; continue; }
      if (y > year) continue;
      built++;
      if (year - y >= 20) over20++;
      if (year - y >= 30) over30++;
    }
    const pct = (n) => (built ? Math.round((n / built) * 1000) / 10 : null);
    return { year, built, over20, over30, noDate, pct20: pct(over20), pct30: pct(over30) };
  }

  // 20년 이상 비율이 thr(%)에 처음 닿는 해. from~to 안에 없으면 null
  function crossYear(blds, thr, from, to) {
    for (let y = from; y <= to; y++) { const s = stats(blds, y); if (s.pct20 !== null && s.pct20 >= thr) return y; }
    return null;
  }
  // 지금 기준선 위면 그 상태가 이어져 온 첫해, 아래면 앞으로 처음 닿는 해(v9: 건물이 적던 옛날 잠깐 넘은 1973년을 잡아
  // 홈의 '2028년에 닿음'과 어긋났다). 홈 목록(export_crossing_soon.py)도 같은 규칙
  function sinceYear(blds, thr, from, now, to) {
    const p0 = stats(blds, now).pct20;
    if (p0 === null) return null;
    if (p0 < thr) return crossYear(blds, thr, now + 1, to);
    let y = now;
    while (y > from) { const p = stats(blds, y - 1).pct20; if (p === null || p < thr) break; y--; }
    return y;
  }

  // 외곽선 파일 + 건축물대장 → GeoJSON. y: 사용승인 연도(0 = 날짜 없음, -1 = 대장과 못 이음), h: 높이(m)
  function features(outline, buildingFile) {
    const byPk = new Map((buildingFile.buildings || []).map((b) => [String(b.mgm_bld_pk), b]));
    const out = [];
    for (const [pk, , height, floors, , flat] of outline.items || []) {
      if (!Array.isArray(flat) || flat.length < 8) continue;
      const ring = [];
      for (let i = 0; i + 1 < flat.length; i += 2) ring.push([flat[i], flat[i + 1]]);
      if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) ring.push(ring[0]);
      const b = pk ? byPk.get(String(pk)) : null;
      const gisHeight = Number(height);
      const dataHeight = Number.isFinite(gisHeight) && gisHeight > 0 ? gisHeight : 0;
      const estimatedFloors = dataHeight ? 0 : [Number(floors), Number(b?.floors)].find((n) => Number.isSafeInteger(n) && n > 0) || 0;
      const h = Math.min(dataHeight || estimatedFloors * 3, MAX_MAP_HEIGHT);
      out.push({ type: 'Feature', properties: { y: b ? aprYear(b) : -1, h, dataHeight, estimatedFloors, use: b?.main_use || '' },
        geometry: { type: 'Polygon', coordinates: [ring] } });
    }
    return { type: 'FeatureCollection', features: out };
  }

  // 그해 색. MapLibre 식으로 만든다(연도를 바꿀 때마다 다시 넣는다)
  function colorExpr(year) {
    const age = ['-', year, ['get', 'y']];
    return ['case', ['<', ['get', 'y'], 1], NO_DATE, ['step', age, BANDS[0][1], ...BANDS.slice(1).flatMap(([edge, color]) => [edge, color])]];
  }
  // 그해까지 지어진 건물과 날짜 없는 건물만 보인다
  const filterExpr = (year) => ['<=', ['get', 'y'], year];
  const geometryFilter = (year, extruded) => ['all', filterExpr(year), [extruded ? '>' : '==', ['get', 'h'], 0]];

  function heightText({ h, dataHeight, estimatedFloors }) {
    const metres = dataHeight || estimatedFloors * 3;
    if (!metres) return '자료 없음 · 평면 표시';
    const basis = dataHeight ? 'GIS 원자료' : '층수로 추정 · ' + estimatedFloors + '층 × 3m';
    return metres + 'm · ' + basis + (h < metres ? ' · 지도에서 ' + h + 'm로 표시' : '');
  }

  // 동네 진단 지도에서 넘어온 좌표(?lat&lng) → 그 자리를 담은 법정동. 외곽선 색인(bldg_outline/index.json)의 bbox로 고르고, 여럿이면 bbox 중심이 가장 가까운 동
  function dongAt(index, lng, lat) {
    let best = null, bestD = Infinity;
    for (const [code, f] of Object.entries(index.files || {})) {
      const [x0, y0, x1, y1] = f.bbox;
      if (lng < x0 || lng > x1 || lat < y0 || lat > y1) continue;
      const d = (lng - (x0 + x1) / 2) ** 2 + (lat - (y0 + y1) / 2) ** 2;
      if (d < bestD) { bestD = d; best = code; }
    }
    return best;
  }

  // R3 10: 지금 고른 법정동의 건물 목록을 CSV로. 이미 받은 건축물대장 표제부 파일(화면이 쓰는 그 자료)의 공개 항목만 옮기고 새 요청은 없다.
  // 머리줄(출처·기준일·30년 이상 건물 수·개인 정보·정렬)는 '#'로 시작하고, 그 아래 열 이름 한 줄 + 건물마다 한 줄(=화면 건물 수). 엑셀이 한글을 읽게 BOM을 붙인다
  const CSV_COLS = ['관리 건축물대장 번호', '법정동', '지번', '건물명', '주용도', '구조', '사용승인일', '사용승인 연도', '층수', '연면적(㎡)', '만 연수', '30년 이상'];
  const csvCell = (v) => { const t = v === null || v === undefined ? '' : String(v); return `"${(/^-?\d+(\.\d+)?$/.test(t.trim()) ? t : /^[\s\uFEFF]*[=+\-@\t\r]/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`; };
  function csv(bf, list) {
    // 셀이 =+-@로 시작하면 엑셀이 식으로 읽는다 → 앞에 작은따옴표. R5 11: 앞 공백·BOM 뒤의 식 문자와 탭·CR로 시작하는 칸도 막는다(candidates.js cell과 같은 방식)
    // R8 1: '-2.81' 같은 순수 숫자는 제외한다(따옴표가 붙으면 엑셀이 글자로 읽는다). '-1+2'·'=1'은 그대로 막는다
    // R5 11: 안전 점검 담당자가 파일만 열어도 규모를 알게 한다(30년 이상 = over30 참인 건물 수). 판정이 아니라 사용승인일로 센 수다
    const meta = [`# 출처: ${bf.source || ''} (${bf.data_source_system || ''})`, `# 기준일: ${bf.hub_reference_date || ''} · 법정동: ${bf.name || ''}(${bf.bjd10 || ''}) · 건물 ${list.length}동`,
      `# 30년 이상 ${list.filter((b) => b.over30 === true).length}동 / 전체 ${list.length}동 (사용승인일로 센 수이며 노후 판정이 아닙니다)`,
      '# 개인 정보: 소유자·거주자 항목은 없습니다(건물명 속 개인 이름 패턴은 가림). 법정 노후·불량 판정이 아닙니다.',
      '# 정렬: 사용승인일이 오래된 순(날짜가 없는 건물은 맨 뒤). 점검 대상을 고를 때 참고하는 순서일 뿐 노후도 판정이 아닙니다.'];
    // R4 14: 화재·안전 점검 후보를 찾는 사람은 오래된 건물부터 본다 → 기본 정렬을 사용승인일 오름차순으로(연도만 있는 건물은 그 기간의 첫날, 같으면 원래 순서)
    const key = (b) => b.use_apr_day || (Array.isArray(b.use_apr_span) ? b.use_apr_span[0] : '');
    const oldest = list.map((b, i) => [b, i, key(b)]).sort((a, b) => (a[2] === b[2] ? a[1] - b[1] : !a[2] ? 1 : !b[2] ? -1 : a[2] < b[2] ? -1 : 1)).map((x) => x[0]);
    const rows = oldest.map((b) => [b.mgm_bld_pk, bf.name, b.jibun, b.name, b.main_use, b.structure, b.use_apr_day || (Array.isArray(b.use_apr_span) ? '연도만: ' + b.use_apr_span[0].slice(0, 4) : ''),
      aprYear(b) || '', b.floors, b.tot_area, b.age_years, b.over30 === true ? '예' : b.over30 === false ? '아니오' : ''].map(csvCell).join(','));
    return '\ufeff' + [...meta, CSV_COLS.map(csvCell).join(','), ...rows].join('\r\n') + '\r\n';
  }

  function comparisonPath(code, year) {
    if (!/^\d{10}$/.test(code) || !Number.isInteger(year) || year < YEAR_FROM || year > 9999) return '';
    return `time4d.html?bjd=${code}&y=${year}#t4Comparison`;
  }

  function comparisonCsv(bf, selected, reference, pageURL) {
    const head = ['법정동', '법정동 코드', '출처', '대장 기준일', '연수 기준일', '구분', '연도', '미래 가정',
      '날짜 있는 주건축물 수', '20년 이상 수', '20년 이상 비율(%)', '30년 이상 수', '30년 이상 비율(%)',
      '완공된 날 없는 수', '자료 범위', '비교 화면', '공개 대장 자료'];
    const source = pageURL && /^\d{10}$/.test(bf.bjd10) ? new URL(`data/buildings/${bf.bjd10}.json`, pageURL).href : '';
    const view = s => {
      const path = comparisonPath(bf.bjd10, s.year);
      return pageURL && path ? new URL(path, pageURL).href : '';
    };
    const row = (label, s) => [bf.name, bf.bjd10, bf.source, bf.hub_reference_date, bf.age_reference_date, label, s.year,
      s.year > reference.year ? '지금 건물이 그대로일 때' : '', s.built, s.over20, s.pct20, s.over30, s.pct30, s.noDate,
      '현재 대장 자료에 있는 건물', view(s), source];
    return '\ufeff' + [head, row('선택 연도', selected), row('자료 기준연도', reference)]
      .map((fields) => fields.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  const api = { comparisonPath, comparisonCsv, YEAR_FROM, BANDS, NO_DATE, aprYear, stats, crossYear, sinceYear, features, colorExpr, filterExpr, heightText, dongAt, csv, CSV_COLS, csvCell };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.Time4D = api;

  // ── 화면 ──
  const $ = (id) => document.getElementById(id);
  if (!document.getElementById('t4App')) return;
  // '올해'는 자료 기준연도(건축물대장 age_reference_date)다. 파일이 오기 전에는 달력 연도로 두고, 오면 맞춘다
  // (v9: 달력 연도를 쓰면 해가 바뀐 뒤 자료를 다시 받기 전까지 홈 목록(export_crossing_soon.py, 자료 기준연도)과 한 해씩 어긋난다)
  let NOW = new Date().getFullYear(), TO = NOW + 20;
  const getJson = (p) => fetch(`data/${p}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  let map = null, blds = [], fileMeta = null, year = NOW, timer = null;
  const fmt = (n) => (n === null ? '-' : n.toLocaleString('ko-KR'));

  // 2026-11-19: 휴대폰은 '셈하는 법' 네 항목을 접어 둔다(쪽 3,300px). 넓은 화면은 펼친 채, '셈하는 법 ↓'로 오면 연다
  const howBody = $('t4HowBody'), wideHow = matchMedia('(min-width: 861px)');
  const openHow = () => { howBody.open = wideHow.matches || location.hash === '#t4How'; };
  openHow(); wideHow.addEventListener('change', openHow); addEventListener('hashchange', openHow);
  document.querySelectorAll('a[href="#t4How"]').forEach((a) => a.addEventListener('click', () => { howBody.open = true; }));

  const slider = $('t4Year');
  slider.min = String(YEAR_FROM); slider.max = String(TO); slider.value = String(year);
  $('t4Ends').textContent = `${YEAR_FROM}년 ~ ${TO}년 · 올해 뒤는 지금 건물 그대로일 때`;
  // 색 칸은 CSSOM으로 칠한다(style 속성은 CSP가 막는다)
  $('t4Legend').replaceChildren(...[...BANDS.map(([, c, t]) => [c, t]), [NO_DATE, '완공된 날 없음']].map(([c, t]) => {
    const li = document.createElement('li'), i = document.createElement('i');
    i.style.background = c; li.append(i, t); return li;
  }));

  function paintComparison(selected, reference) {
    const panel = $('t4Comparison');
    panel.hidden = !fileMeta?.referenceYear;
    if (panel.hidden) return;
    fileMeta.comparison = [selected, reference];
    $('t4ShareStatus').textContent = '';
    $('t4ShareUrl').hidden = true;
    const { bf } = fileMeta;
    $('t4ComparisonBasis').textContent = [
      bf.source,
      `대장 기준일 ${bf.hub_reference_date || '자료에 없음'}`,
      `연수 기준일 ${bf.age_reference_date || '자료에 없음'}`,
    ].filter(Boolean).join(' · ');
    $('t4SelectedYear').textContent = `선택 ${selected.year}년${selected.year > reference.year ? ' (가정)' : ''}`;
    $('t4ReferenceYear').textContent = `자료 기준 ${reference.year}년`;
    $('t4ComparisonMissing').textContent = `완공된 날이 없는 ${fmt(reference.noDate)}동은 비율에서 뺍니다.`;
    const cells = $('t4ComparisonBody').querySelectorAll('td');
    const age = (count, pct) => pct === null ? '—' : `${fmt(count)}동 (${pct}%)`;
    [selected, reference].forEach((s, column) => {
      cells[column].textContent = `${fmt(s.built)}동`;
      cells[2 + column].textContent = age(s.over20, s.pct20);
      cells[4 + column].textContent = age(s.over30, s.pct30);
    });
  }

  function paint() {
    $('t4YearOut').textContent = `${year}년`;
    $('t4TagL').textContent = `${year}년`;
    const s = stats(blds, year), sn = year === NOW ? s : stats(blds, NOW);
    paintComparison(s, sn);
    $('t4CmpNote').textContent = !fileMeta?.referenceYear || s.pct20 === null || sn.pct20 === null ? '' : `20년 이상: ${year}년 ${s.pct20}% → 자료 기준 ${sn.year}년 ${sn.pct20}%`;
    slider.setAttribute('aria-valuetext', `${year}년`);
    $('t4Built').textContent = fmt(s.built);
    $('t4P20').textContent = s.pct20 === null ? '-' : `${s.pct20}%`;
    $('t4P30').textContent = s.pct30 === null ? '-' : `${s.pct30}%`;
    $('t4Future').hidden = year <= NOW;
    $('t4App').classList.toggle('is-future', year > NOW);   // 올해 뒤는 지도 위에도 '가정' 표시(10회차: 미래 캡처가 사실처럼 돌 수 있다)
    // 동 목록·구역 계산의 대장 건물 수와 여기 숫자의 차이(사용승인일 없는 건물)를 그 자리에서 밝힌다(v7 평가: 5,207과 5,144가 왜 다른지 몰랐다)
    const spanOnly = blds.filter((b) => !b.use_apr_day && Array.isArray(b.use_apr_span) && b.use_apr_span.length).length;
    $('t4NoDate').textContent = [s.noDate ? `완공된 날이 없는 ${fmt(s.noDate)}동은 회색으로 표시하고 비율에서 뺍니다.` : '',
      // 원장(소개·구역 계산)과 몇 동 차이 나는지 밝힌다(v9: 반여동 92.6%·5,143동과 92.7%·5,144동이 설명 없이 달랐다)
      spanOnly ? `완공된 날이 연도만 적힌 ${fmt(spanOnly)}동은 그해로 셉니다. 소개·대상지 계산(건축물대장)은 이 건물을 날짜 없음으로 두어 비율이 조금 다를 수 있습니다.` : ''].filter(Boolean).join(' ');
    if (map && map.getLayer('b3d')) {
      map.setPaintProperty('b3d', 'fill-extrusion-color', colorExpr(year));
      map.setPaintProperty('bflat', 'fill-color', colorExpr(year));
      map.setFilter('b3d', geometryFilter(year, true));
      map.setFilter('bflat', geometryFilter(year, false));
    }
  }
  function marks() {
    const y50 = sinceYear(blds, 50, YEAR_FROM, NOW, TO), y67 = sinceYear(blds, 66.7, YEAR_FROM, NOW, TO);
    // 닿는 해를 누르면 그해로 옮긴다(v7: 숫자만 있어 그해 모형을 보려면 막대를 손으로 맞춰야 했다)
    const line = (y, what) => (y === null ? `<li>${what}: ${TO}년까지 닿지 않음</li>`
      : `<li>${what}: <button type="button" class="t4-jump" data-y="${y}">${y}년${y > NOW ? '' : '부터'}</button>${y > NOW ? ' (지금 건물 그대로일 때)' : ' 지금까지'}</li>`);
    $('t4Marks').innerHTML = line(y50, '20년 이상 건물 절반 넘음') + line(y67, '20년 이상 건물 3분의 2 넘음');
  }

  // 'CSV로 받기': 파일은 이 브라우저 안에서 만들어 바로 내려받는다(서버로 보내지 않는다)
  $('t4Csv').addEventListener('click', () => {
    if (!fileMeta) return;
    RenewSave.saveFile(`건물목록_${fileMeta.bf.name}_${fileMeta.bf.bjd10}.csv`, [csv(fileMeta.bf, blds)], 'text/csv;charset=utf-8');
  });
  $('t4ComparisonCsv').addEventListener('click', () => {
    if (!fileMeta?.comparison) return;
    const { bf, comparison } = fileMeta;
    const pageURL = document.querySelector('link[rel="canonical"]').href;
    RenewSave.saveFile(`연도비교_${bf.name}_${bf.bjd10}.csv`, [comparisonCsv(bf, ...comparison, pageURL)], 'text/csv;charset=utf-8');
  });
  $('t4Share').addEventListener('click', async () => {
    const { code, comparison } = fileMeta || {};
    if (!comparison) return;
    const selected = comparison[0].year;
    const path = comparisonPath(code, selected);
    if (!path) return;
    const url = new URL(path, location.href).href;
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch {
      // 클립보드 권한이 없어도 현재 비교 주소를 직접 복사할 수 있다.
    }
    if (fileMeta?.code !== code || year !== selected) return;
    const input = $('t4ShareUrl');
    input.hidden = copied;
    if (!copied) { input.value = url; input.focus(); input.select(); }
    $('t4ShareStatus').textContent = copied ? '현재 동과 연도의 비교 주소를 복사했습니다.' : '비교 주소를 선택했습니다. 직접 복사해 주세요.';
  });
  let loadEpoch = 0;
  async function load(code, requestedYear = null) {
    const epoch = ++loadEpoch;
    stop();
    fileMeta = null;
    $('t4Comparison').hidden = true;
    $('t4CmpNote').textContent = '';
    $('t4YearNotice').textContent = '';
    $('t4Csv').disabled = true;
    $('t4OpenMap').disabled = true;
    if (map) {
      lastGj = { type: 'FeatureCollection', features: [] };
      map.getSource('b').setData(lastGj);
      if (map2) map2.getSource('b').setData(lastGj);
    }
    $('t4Status').textContent = '건물을 불러오는 중입니다.';
    const heightCoverage = $('t4HeightCoverage');
    if (heightCoverage) heightCoverage.hidden = true;
    try {
      const bf = await getJson(`buildings/${code}.json`);
      if (epoch !== loadEpoch) return false;
      blds = bf.buildings || [];
      const ref = Number(String(bf.age_reference_date || bf.hub_reference_date || '').slice(0, 4));
      fileMeta = { code, bf, referenceYear: ref >= 2000 ? ref : null };
      $('t4OpenMap').disabled = false;
      if (ref >= 2000 && ref !== NOW) {
        const atNow = year === NOW; NOW = ref; TO = NOW + 20; slider.max = String(TO);
        $('t4Ends').textContent = `${YEAR_FROM}년 ~ ${TO}년 · 올해 뒤는 지금 건물 그대로일 때`;
        if (atNow || year > TO) { year = Math.min(atNow ? NOW : year, TO); slider.value = String(year); }
      }
      if (requestedYear !== null) {
        const value = Number(requestedYear);
        const allowed = /^\d{4}$/.test(requestedYear) && value >= YEAR_FROM && value <= TO;
        year = allowed ? value : NOW;
        slider.value = String(year);
        if (!allowed) $('t4YearNotice').textContent = `주소의 연도를 사용할 수 없어 자료 기준 ${NOW}년을 표시합니다.`;
      }
      $('t4Status').textContent = `${bf.name} 건물 통계를 불러왔습니다.`;
      $('t4Name').textContent = bf.name;
      $('t4Src').textContent = `완공된 날(사용승인일): ${bf.source || ''}(기준일 ${bf.hub_reference_date || ''})`;
      marks(); paint();
      if (location.hash === '#t4Comparison' && !$('t4Comparison').hidden) $('t4Comparison').open = true;
      $('t4Csv').disabled = !blds.length;
      if (mapRequested) await showBuildings(epoch);
      return epoch === loadEpoch;
    } catch (e) {
      if (epoch === loadEpoch) $('t4Status').textContent = '이 동의 건물 자료를 불러오지 못했습니다. 다른 동을 골라 보세요.';
      return false;
    }
  }
  // 건물이 몰린 곳에 맞춘다(외곽선 중심의 5~95% 범위). 산자락의 외딴 건물 몇 채 때문에 모형이 작아 보이던 것을 막는다
  function bboxOf(gj) {
    const xs = [], ys = [];
    for (const f of gj.features) { const [x, y] = f.geometry.coordinates[0][0]; xs.push(x); ys.push(y); }
    if (!xs.length) return [129.1, 35.15, 129.2, 35.25];
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    const q = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
    return [q(xs, 0.1), q(ys, 0.1), q(xs, 0.9), q(ys, 0.9)];
  }
  const { esc } = root.RenewUtil;

  // 지도 하나를 세운다. yearOf: 이 지도가 보여 줄 해(본 지도 = 막대의 해, 비교 지도 = 올해)
  function buildMap(container, yearOf, nav) {
    return new Promise((ok, reject) => {
      // v7(2026-11-13): 빈 바탕 대신 OpenFreeMap 배경 지도(키·사용량 제한 없음, 상용 가능)에 한국어 이름을 먼저 싣고(vendor/openfreemap/positron.json),
      // Mapterhorn 지형으로 산자락 음영을 깐다. 부산은 산이 많아 음영이 없으면 건물이 어디에 붙어 있는지 읽히지 않았다.
      // 한글은 배경 지도 글꼴 파일에 없어 화면 글꼴(Pretendard)로 그린다(localIdeographFontFamily)
      const map = new maplibregl.Map({
        container, style: 'vendor/openfreemap/positron.json', attributionControl: false,
        pitch: 55, bearing: -20, center: [129.13, 35.2], zoom: 15, maxPitch: 75,
        localIdeographFontFamily: '"Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
        // 지도 단추 이름을 한국어로(v9 접근성: 화면 읽기가 'Zoom in', 'Drag to rotate map…'로 읽었다)
        locale: { 'NavigationControl.ZoomIn': '확대', 'NavigationControl.ZoomOut': '축소', 'NavigationControl.ResetBearing': '끌어서 돌리기, 누르면 북쪽으로', 'AttributionControl.ToggleAttribution': '출처 보기' },
      });
      if (nav) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
      map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '국토교통부 GIS건물통합정보 · 건축물대장' }));
      // 'load'는 배경 타일·지형까지 다 받은 뒤라 첫 화면이 7초 넘게 비었다. 모양(style)만 오면 건물을 바로 세운다
      const timeout = setTimeout(() => { map.remove(); reject(new Error('map style')); }, 15000);
      map.once('style.load', () => {
        clearTimeout(timeout);
        const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol').id;
        map.addSource('dem', { type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, maxzoom: 12,
          attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>' });
        map.addLayer({ id: 'relief', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.4, 'hillshade-shadow-color': '#7d828a', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#5b6068' } }, 'building');
        map.addSource('b', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'bflat', type: 'fill', source: 'b', filter: geometryFilter(yearOf(), false),
          paint: { 'fill-color': colorExpr(yearOf()), 'fill-opacity': 0.82, 'fill-outline-color': '#575151' } }, firstLabel);
        map.addLayer({ id: 'b3d', type: 'fill-extrusion', source: 'b', filter: geometryFilter(yearOf(), true),
          paint: { 'fill-extrusion-color': colorExpr(yearOf()), 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0.96, 'fill-extrusion-vertical-gradient': true } }, firstLabel);
        // 건물을 누르면 사용승인 연도·고른 해 기준 연수·용도·높이. 글은 DOM으로 넣는다(대장 값이 HTML로 해석되지 않게)
        map.on('click', ['b3d', 'bflat'], (e) => {
          const p = e.features[0].properties, box = document.createElement('div');
          box.className = 't4-pop';
          const line = (k, v) => { const r = document.createElement('p'), b = document.createElement('b'); b.textContent = k; r.append(b, ` ${v}`); return r; };
          const yr = yearOf();
          box.append(line('완공', p.y > 0 ? `${p.y}년 · ${yr}년에 ${yr - p.y}년째` : p.y === 0 ? '날짜 없음' : '건축물대장과 잇지 못함'),
            line('용도', p.use || '-'), line('높이', heightText(p)));
          new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setDOMContent(box).addTo(map);
        });
        map.on('mouseenter', 'b3d', () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', 'b3d', () => { map.getCanvas().style.cursor = ''; });
        // 해가 남서쪽 높이 떠 있는 빛: 건물 옆면에 명암이 생겨 높낮이가 읽힌다
        map.setLight({ anchor: 'map', position: [1.4, 210, 35], color: '#ffffff', intensity: 0.5 });
        map.setSky({ 'sky-color': '#dde6ec', 'horizon-color': '#f6f5f2', 'sky-horizon-blend': 0.6, 'fog-color': '#f6f5f2', 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.85 });
        // 출처 글은 접은 채로 시작한다(평가: 휴대폰에서 연도 막대를 덮었다). (i)를 누르면 펼쳐진다
        map.once('load', () => map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
        ok(map);
      });
      map.on('error', () => {});
    });
  }
  let readyP = null, mapRequested = wideHow.matches;
  function ready() {
    if (readyP) return readyP;
    readyP = new Promise((resolve, reject) => {
      if (window.maplibregl) { resolve(); return; }
      const script = document.createElement('script');
      script.src = 'vendor/maplibre/maplibre-gl-csp.js';
      script.onload = resolve;
      script.onerror = () => { script.remove(); reject(new Error('maplibre')); };
      document.head.appendChild(script);
    }).then(() => {
      maplibregl.setWorkerUrl('vendor/maplibre/maplibre-gl-csp-worker.js');
      return buildMap('t4Map', () => year, true);
    }).then(m => { map = m; }).catch(err => { readyP = null; throw err; });
    return readyP;
  }

  async function showBuildings(epoch, focus = false) {
    const { code, bf } = fileMeta;
    const button = $('t4OpenMap'), prompt = $('t4MapPrompt'), region = $('t4Map');
    button.disabled = true;
    button.textContent = '입체 지도 불러오는 중';
    region.hidden = false;
    try {
      const [outline] = await Promise.all([getJson(`bldg_outline/${code}.json`), ready()]);
      if (epoch !== loadEpoch) return;
      const gj = features(outline, bf), bbox = bboxOf(gj);
      lastGj = gj;
      map.getSource('b').setData(gj);
      if (map2) map2.getSource('b').setData(gj);
      map.resize();
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 0, pitch: 55, bearing: -20, duration: 0 });
      map.setZoom(map.getZoom() + 0.6);
      paint();
      $('t4Status').textContent = `${bf.name} 건물 외곽선을 표시했습니다. 집계 비율은 날짜 있는 주건축물 기준입니다.`;
      const heightCoverage = $('t4HeightCoverage');
      if (heightCoverage) {
        let original = 0, estimated = 0;
        for (const { properties } of gj.features) {
          if (properties.dataHeight) original++;
          else if (properties.estimatedFloors) estimated++;
        }
        heightCoverage.textContent = `전체 외곽선 ${fmt(gj.features.length)}개 · GIS 높이 ${fmt(original)} · 층수로 추정 ${fmt(estimated)} · 평면 표시 ${fmt(gj.features.length - original - estimated)}`;
        heightCoverage.hidden = false;
      }
      $('t4Src').innerHTML = `외곽선·높이: ${esc(outline.name)}(기준일 ${esc(outline.base_date)}, ${esc(outline.license_type)}) · 완공된 날(사용승인일): ${esc(bf.source)}(기준일 ${esc(bf.hub_reference_date)})`;
      $('t4Cmp').disabled = false;
      prompt.hidden = true;
      if (focus) region.focus({ preventScroll: true });
    } catch {
      if (epoch !== loadEpoch) return;
      region.hidden = !map;
      $('t4Cmp').disabled = true;
      prompt.hidden = false;
      button.disabled = false;
      button.textContent = '입체 지도 다시 불러오기';
      $('t4Status').textContent = '입체 지도를 불러오지 못했습니다. 건물 통계와 CSV는 이용할 수 있습니다.';
    }
  }
  $('t4OpenMap').disabled = true;
  $('t4OpenMap').addEventListener('click', () => {
    if (!fileMeta) return;
    mapRequested = true;
    showBuildings(loadEpoch, true);
  });
  // 올해와 비교(v7, S-Map 연도 비교처럼): 오른쪽에 올해 모형을 하나 더 세우고 두 지도의 시점을 같이 움직인다. 왼쪽은 막대의 해
  let map2 = null, map2P = null, lastGj = null, syncing = false;
  const camOf = (m) => ({ center: m.getCenter(), zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() });
  const sync = (a, b) => a.on('move', () => { if (syncing) return; syncing = true; b.jumpTo(camOf(a)); syncing = false; });
  $('t4Cmp').addEventListener('click', async () => {
    const on = $('t4Cmp').getAttribute('aria-pressed') !== 'true';
    $('t4Cmp').setAttribute('aria-pressed', String(on));
    $('t4App').classList.toggle('is-compare', on);
    map.resize();
    if (!on) return;
    try {
      if (!map2P) map2P = buildMap('t4Map2', () => NOW, false).then((m) => { map2 = m; sync(map, m); sync(m, map); });
      await map2P;
      if ($('t4Cmp').getAttribute('aria-pressed') !== 'true') return;
      map2.resize();
      if (lastGj) map2.getSource('b').setData(lastGj);
      map2.jumpTo(camOf(map));
    } catch {
      map2P = null;
      $('t4Cmp').setAttribute('aria-pressed', 'false');
      $('t4App').classList.remove('is-compare');
      map.resize();
      $('t4Status').textContent = '비교 지도를 불러오지 못했습니다. 다시 시도해 주세요.';
    }
  });

  function stop() { if (timer) { clearInterval(timer); timer = null; } $('t4Play').setAttribute('aria-pressed', 'false'); $('t4Play').textContent = '연도 돌려 보기'; }
  // 올해(처음 화면)에서 누르면 1960년부터 올해까지 동네가 지어지는 모습을 돌린다. 미래(올해 뒤)는 막대를 옮긴 뒤 누를 때만 돌린다(v7: 처음 누르면 미래만 돌아 '지어지는 모습'이 안 보였다)
  $('t4Play').addEventListener('click', () => {
    if (timer) return stop();
    if (year >= TO || year === NOW) year = YEAR_FROM;
    const end = year < NOW ? NOW : TO;
    $('t4Play').setAttribute('aria-pressed', 'true'); $('t4Play').textContent = '멈춤';
    timer = setInterval(() => { year += 1; slider.value = String(year); paint(); if (year >= end) stop(); }, 140);
  });
  slider.addEventListener('input', () => { stop(); year = Number(slider.value); paint(); });
  $('t4Now').addEventListener('click', () => { stop(); year = NOW; slider.value = String(year); paint(); });
  $('t4Marks').addEventListener('click', (e) => { const b = e.target.closest('[data-y]'); if (!b) return; stop(); year = Number(b.dataset.y); slider.value = String(year); paint(); });

  // 구·군 → 법정동(buildings/index.json, 부산만). 지도에서 좌표로 왔으면 그 자리의 동부터
  const q = new URLSearchParams(location.search);
  const at = q.has('lat') && q.has('lng') ? [Number(q.get('lng')), Number(q.get('lat'))] : null;
  Promise.all([getJson('buildings/index.json'), getJson('bldg_outline/index.json')]).then(([idx, outlineIdx]) => {
    const gus = idx.sigungu.filter((s) => s.code.startsWith('26'))
      .map((s) => ({ ...s, dongs: s.dongs.filter((d) => outlineIdx.files[d.code]) })).filter((s) => s.dongs.length);
    const fill = (sel, items, pick) => sel.replaceChildren(...items.map(([v, t]) => { const o = new Option(t, v); o.selected = v === pick; return o; }));
    const dongs = (gu, pick) => fill($('t4Dong'), gus.find((s) => s.code === gu).dongs.map((d) => [d.code, d.name]), pick);   // v7: 건물 수는 숫자판 하나로만(평가: 한 화면에 건물 수가 셋)
    const near = at ? dongAt(outlineIdx, at[0], at[1]) : null;
    const want = q.get('bjd') || near || '2635010300';
    const outside = at && !near;
    if (outside) {
      const v = document.querySelector('a[href^="field/city3d.html"]');
      if (v) v.href = `field/city3d.html?lat=${at[1].toFixed(5)}&lng=${at[0].toFixed(5)}`;
    }
    const gu0 = (gus.find((s) => s.dongs.some((d) => d.code === want)) || gus[0]).code;
    fill($('t4Gu'), gus.map((s) => [s.code, s.name]), gu0);
    dongs(gu0, want);
    $('t4Gu').addEventListener('change', () => { dongs($('t4Gu').value); load($('t4Dong').value); });
    const syncLinks = () => { const a = document.getElementById('t4Redev'); if (a) a.href = `field/redev.html?bjd=${$('t4Dong').value}`; };
    $('t4Dong').addEventListener('change', () => { history.replaceState(null, '', `?bjd=${$('t4Dong').value}`); syncLinks(); load($('t4Dong').value); });
    syncLinks();
    // 주소의 동 코드가 부산 목록에 없으면 다른 동을 말없이 보여 주지 않고 알린다(v9 QA: ?bjd=0000000000·울산 코드가 중구 영주동으로 열렸다)
    const asked = q.get('bjd'), missing = q.has('bjd') && !gus.some((s) => s.dongs.some((d) => d.code === asked));
    load($('t4Dong').value, q.get('y')).then((loaded) => {
      if (!loaded) return;
      const shown = $('t4Dong').selectedOptions[0]?.textContent || '첫 동';
      // 불러온 뒤에 쓴다(전에는 '불러오는 중' 안내에 덮여, 대구에서 4D를 열면 말없이 부산이 나왔다)
      if (outside) $('t4Status').textContent = `지도에서 보던 자리는 4D 자료가 없습니다(부산만 있습니다). 대신 ${shown}을 보여 줍니다.`;
      else if (missing) $('t4Status').textContent = `주소의 법정동 코드(${asked || '빈 값'})를 부산 자료에서 찾지 못해 ${shown}을 보여 줍니다. 연도별 건물 나이는 부산만 있습니다.`;
    });
  }).catch(() => { $('t4Status').textContent = '동 목록을 불러오지 못했습니다.'; });
})(typeof self !== 'undefined' ? self : this);
