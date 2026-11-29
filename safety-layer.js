/* 동네 현황 지도의 생활시설·안전 층. safety_climate, safety_extra, safety_walk의 공개 자료를 겹쳐 본다.
   좌표가 있는 자료는 지도 위 작은 점, 좌표 없는 목록은 고른 동 카드에 코드·이름으로 맞춘 줄, 구·군·시·도 자료는 그 구·군·시·도 목록으로 보인다.
   값으로 동·구를 칠하거나 줄 세우지 않는다(자료 note). 파일이 약 2.3MB라 층을 펼치거나 ?layer=safety(?preset=safety)로 들어올 때만 받는다.
   위쪽은 노드 시험용 순수 함수, 아래쪽은 브라우저 연결부(map.js가 만든 Leaflet 지도와 고른 동 카드에 붙는다). util.js·map.js 다음에 싣는다. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./util.js') : root && root.RenewUtil);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) root.RenewSafety = api;
})(typeof window !== 'undefined' ? window : null, function (U) {
  'use strict';
  const { esc } = U;
  const DATA_URL = 'data/safety_climate.json', EXTRA_URL = 'data/safety_extra.json', WALK_URL = 'data/safety_walk.json', LAW_URL = 'data/law_sources.json';
  const NOTE = '참고용 자료입니다. 시설이 많다고 안전하다는 뜻이 아닙니다. 판단은 구청·담당 기관이 합니다.';
  // shortcut: 자료를 받기 전에 동 카드에 묶음을 둘지 정해야 해서 자료 범위(부산 16개 구·군, 거제 38090, 양산 38100)를 적어 둔다. 범위가 늘면 고친다(시험이 자료의 sgg와 대조한다)
  const IN_SCOPE = /^(21|26|38)\d{3}/;   // 2026-11-24 부산·울산·경남(safety_extra.json)
  // 점 색은 자료를 가르는 표시일 뿐 값이 아니다. 동 색(크림·갈색)과 섞이지 않는 짙은 중간색
  const COLORS = ['#2f4b7c', '#1f6f6a', '#6a4c93', '#4a5560', '#7a5a1f', '#8a3b5c'];
  const want = search => { const p = new URLSearchParams(search || ''); return p.get('layer') === 'safety' || p.get('preset') === 'safety'; };
  const sets = data => data.layers.map(l => ({ src: data.sources[l.source], fields: l.fields, rows: l.rows }));
  // 2026-11-24: 부울경 시·군 파일 묶음(safety_extra.json)을 앞 자료 뒤에 이어 붙인다. 층의 source 번호만 밀고 주제는 없는 것만 더한다
  // 2026-11-25: 쉼터·계단·골목 자료(safety_walk.json)도 같은 방법으로 잇는다(safety_extra.json이 4MB 가까워 파일을 나눴다)
  function merge(d, x) {
    if (!x || !Array.isArray(x.sources) || !Array.isArray(x.layers) || !Array.isArray(x.topics)) return d;
    const n = d.sources.length, have = new Set(d.topics.map(t => t.id));
    return { ...d, sources: d.sources.concat(x.sources), layers: d.layers.concat(x.layers.map(l => ({ ...l, source: l.source + n }))), topics: d.topics.concat(x.topics.filter(t => !have.has(t.id))) };
  }
  const isPoint = s => s.fields.includes('lat') && s.fields.includes('lng');
  const at = (s, f) => s.fields.indexOf(f);
  // 지도에 찍을 수 있는 줄(국가안전대진단은 좌표 없는 줄이 섞여 있다)
  const hasCoords = (s, r) => Number.isFinite(r[at(s, 'lat')]) && Number.isFinite(r[at(s, 'lng')]);
  const mapped = s => s.rows.filter(r => hasCoords(s, r));
  const withoutCoords = s => s.rows.filter(r => !hasCoords(s, r));
  const num = n => Number(n).toLocaleString('ko-KR');
  // 오픈API로 받은 자료는 기준일·파일 일자가 없어 받은 날을 적는다
  function dateText(src) {
    if (src.base_date) return `기준일 ${src.base_date}`;
    if (!src.file_date) return `받은 날 ${String(src.retrieved_at || '').slice(0, 10)}`;
    const last = src.file_date_max && src.file_date_max !== src.file_date ? `~${src.file_date_max}` : '';
    return `파일 일자 ${src.file_date}${last}`;
  }
  // 그늘막 원장에는 한 좌표에 여러 기록이 있어 위치의 개수처럼 세지 않는다.
  const pointCount = (s, n) => num(n) + (['15074682', '15154403'].includes(s.src.id) ? '건' : '곳');
  // 이름 맞춤의 뿌리: 행정동 '동대신1동', 법정동 '동대신동2가', 산불 자료의 '서대신'·'하청'(하청면)을 같은 뿌리로 본다
  const core = n => U.dongStem(String(n || '').trim().replace(/\d+가$/, '')).replace(/(동|읍|면|리|가)$/, '');
  const dongKeys = name => new Set([name, ...U.members(name)].map(core).filter(Boolean));
  // 해마다 센 값은 '2020년 6건'처럼 한 줄로. 원자료 줄 수를 센 값과 원자료가 센 표가 섞여 있어(SCHEMA.md) 무엇을 센 수인지 작은 글로 붙인다
  const COUNT = { cases: ['건', '응급실 감시 신고 수'], infected: ['건', '병든 나무로 적힌 조사 기록 수'], fires: ['건', '화재 건수, 발화요인을 모두 더한 값'],
    patients: ['명', '건강보험 진료 환자 수, 원자료가 가린 칸을 넣지 않고 더해 실제보다 적을 수 있음'] };
  const countField = s => s.fields.find(f => COUNT[f]);
  const isYearly = s => at(s, 'year') >= 0 && !!countField(s);
  function yearSums(s, rows) {
    const iy = at(s, 'year'), f = countField(s), ic = at(s, f), m = new Map();
    rows.forEach(r => { const o = m.get(String(r[iy])) || { n: 0, k: 0 }; if (Number.isFinite(r[ic])) { o.n += r[ic]; o.k++; } m.set(String(r[iy]), o); });
    // 그해 칸이 모두 가려졌으면(null) 0이 아니라 '가림'
    return [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([y, o]) => `${y}년 ${o.k ? num(o.n) + COUNT[f][0] : '가림'}`).join(' · ');
  }
  const yearHTML = x => `<b>${esc(x.s.src.kind)}</b> ${esc(yearSums(x.s, x.rows))} <small>(${COUNT[countField(x.s)][1]})</small>`;
  const has = (s, ...fs) => fs.some(f => s.fields.includes(f));
  // 2026-11-23: 날짜 칸이 있으면 '건'을 '종'보다 먼저 본다(가축전염병 발생은 질병 칸이 있어도 한 줄이 발생 한 건이다)
  const unitWord = s => (has(s, 'month') ? '개월' : has(s, 'date', 'year', 'start') ? '건' : has(s, 'disease') ? '종' : has(s, 'length_m', 'concrete_m') ? '개 동' : '곳');
  // 목록 한 줄: 코드·지역 칸은 빼고, 값만으로 뜻이 안 서는 칸에만 이름을 붙인다
  const SKIP = new Set(['src', 'sgg', 'sigungu', 'sido', 'dong', 'bjd10', 'lat', 'lng']);
  const LABEL = { jibun: '지번', year: '연도', area_ha: '면적(ha)', area_m2: '면적(㎡)', length_m: '길이(m)', concrete_m: '옹벽(m)', stone_m: '석축(m)', shelter: '대피소', designated: '지정일', released: '해제일', ref_date: '자료 기준일', date: '일자', time: '시각',
    event: '발생 기간', checked: '점검일', capacity: '수용 인원', last_regular: '최근 정기점검', last_precise: '최근 정밀점검', last_diag: '최근 정밀안전진단', de_date: 'D·E등급 지정일',
    next_check: '다음 점검', use_limit: '사용 제한', notice: '주민 알림', confirmed: '확진', deaths: '사망', cases: '발생', area: '방제 면적', start: '시작일', end: '종료일', trees: '방제 본수',
    dispatches: '출동', transports: '이송 건수', illness: '질병', non_illness: '질병 외', traffic: '교통사고', non_trauma: '비외상성 손상', injury: '사고부상', other: '기타',
    sensor: '센서', items: '관측 항목', first: '처음', last: '마지막', rows: '관측 기록 수',
    // 2026-11-23 지진·태풍·싱크홀(#278): 이름표가 없으면 '1 · 4 · 1'처럼 숫자만 나와 무엇인지 모른다
    width_m: '폭(m)', extend_m: '연장(m)', depth_m: '깊이(m)', ground: '지질', injuries: '부상', vehicles: '피해 차량', recovery_cost: '복구 비용',
    recovered: '복구 완료', total: '지진 수', m2_3: '규모 2~3', m3_4: '규모 3~4', m4_5: '규모 4~5', m5_6: '규모 5~6',
    property_total: '재산 피해 합계', life_total: '인명 피해 합계', typhoon_property: '태풍 재산', typhoon_life: '태풍 인명', heavy_rain_property: '호우 재산',
    heavy_rain_life: '호우 인명', heavy_snow_property: '대설 재산', heavy_snow_life: '대설 인명', strong_wind_property: '강풍 재산', strong_wind_life: '강풍 인명',
    wind_wave_property: '풍랑 재산', wind_wave_life: '풍랑 인명', typhoon_rain_property: '태풍·호우 재산', typhoon_rain_life: '태풍·호우 인명',
    lightning_property: '낙뢰 재산', lightning_life: '낙뢰 인명', cold_wave_property: '한파 재산', cold_wave_life: '한파 인명',
    earthquake_property: '지진 재산', earthquake_life: '지진 인명', heatwave_property: '폭염 재산', heatwave_life: '폭염 인명',
    // 2026-11-23 가축전염병: 사육 규모(마리), 거제 예방주사 접종 합계
    herd: '사육 규모', shots: '접종 합계',
    // 2026-11-23 인명피해 우려지역(시·도 분야별 곳 수)·이재민 임시주거시설(개소)·금정구 우려지역(위치). 이름표가 없으면 숫자 14개만 늘어선다
    landslide: '산사태', slope: '급경사지', reservoir: '저수지·댐', disaster_zone: '자연재해위험개선지구', small_facility: '소규모 위험시설',
    defense: '방재시설', solar: '태양광 발전시설', fsa: '시설물안전법 시설', flood: '침수 취약시설', workplace: '사업장', coast: '해안시설',
    leisure: '여가시설', sites: '개소', spot: '위치', count: '개수' };
  // 같은 칸 이름이 자료마다 뜻이 다를 때만 자료 번호로 덮는다(국가안전대진단의 target은 대상 시설 종류다)
  // 0인 칸을 줄이는 자료(자연재난 피해: 원인 10가지 × 재산·인명, 지진 발생: 규모 구간 4개 — 칸 대부분이 0). 합계 칸은 0이어도 남긴다
  // 2026-11-23 인명피해 우려지역(시·도): 분야 13칸 중 0인 칸(부산 방재시설·태양광 등)도 줄인다
  const ZERO_SKIP = new Set(['15107316', '15107280', '15025383']);
  const LABEL_OF = { '15133362.done': '정비 완료', '15133362.target': '정비 대상', '15045361.patients': '이송 인원', '15013202.grade': '등급',
    // total은 지진 발생 표에서 '지진 수'라 인명피해 우려지역에서는 '합계'로 덮는다. 금정구 '기존·신규'는 지정 구분
    '15025383.total': '합계', '15025807.status': '지정' };
  // 원자료가 '해당'·'해당없음'으로 적은 서비스 칸(노인돌봄 수행기관)은 '해당'인 것만 쉬운 이름으로 모아 첫 서비스 칸 자리에 한 칸으로 적는다
  const FLAG = { special: '특화', emergency: '응급안전', visit_care: '방문', home_care: '재가' };
  function rowText(fields, row, id) {
    const flag0 = fields.find(f => FLAG[f]), svc = fields.filter((f, i) => FLAG[f] && row[i] === '해당').map(f => FLAG[f]);
    return fields.map((f, i) => [f, row[i]]).filter(([f, v]) => !SKIP.has(f) && v != null && v !== '' && (!FLAG[f] || f === flag0))
      .map(([f, v]) => {
        if (FLAG[f]) return `서비스 ${svc.join('·') || '표시 없음'}`;
        const l = LABEL_OF[`${id}.${f}`] || LABEL[f], t = typeof v === 'number' ? num(v) : String(v);
        if (ZERO_SKIP.has(id) && v === 0 && !/total$/.test(f)) return '';   // 대부분 0인 구간·원인 칸은 0이면 줄인다(합계 칸은 0이어도 남긴다)
        return l ? `${l} ${t}` : t;
      }).filter(Boolean).join(' · ');
  }
  const rowsHTML = (s, rows) => `<ul class="sl-rows">${rows.map(r => `<li>${esc(rowText(s.fields, r, s.src.id))}</li>`).join('')}</ul>`;
  // 법령 근거: law_sources.json에서 이 자료 번호를 datasets에 적은 조문만. 없으면 아무것도 적지 않는다
  function lawHTML(laws, id, law) {   // law: 묶음 자료(safety_extra)가 적은 근거 조문 id
    const hits = ((laws && laws.sources) || []).filter(e => (Array.isArray(e.datasets) || (law || []).includes(e.id)) && ((e.datasets || []).includes(id) || (law || []).includes(e.id)) && /^https:\/\//.test(e.url_current || ''));
    return hits.map(e => ` · 근거: <a href="${esc(e.url_current)}" target="_blank" rel="noopener">${esc(e.name)} ${esc(e.article)}</a>`).join('');
  }
  // 파일 여러 개를 묶은 층은 파일마다 출처를 적는다(공공누리 출처표시)
  const partsHTML = src => (src.parts && src.parts.length > 1 ? ` · 파일: ${src.parts.map(p => `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a>`).join(', ')}` : '');
  const srcLine = (s, laws) => `<small class="sl-src">출처 ${esc(s.src.org)} ${/^https:\/\//.test(s.src.url || '') ? `<a href="${esc(s.src.url)}" target="_blank" rel="noopener">${esc(s.src.name)}</a>` : esc(s.src.name)} · ${esc(dateText(s.src))}${lawHTML(laws, s.src.id, s.src.law)}${partsHTML(s.src)}${s.src.coverage_note && !isPoint(s) ? `<br>${esc(s.src.coverage_note)}` : ''}</small>`;

  // 이 동 안의 점 시설 수. 그 자료가 덮는 시·도의 동에만 줄을 둔다(부산 자료를 양산 동에 '0곳'으로 적지 않는다)
  function pointCounts(data, code) {
    return sets(data).filter(isPoint).map(s => { const i = at(s, 'dong'); return { s, n: s.rows.filter(r => r[i] === code && hasCoords(s, r)).length, here: s.src.covers ? s.src.covers.includes(code.slice(0, 5)) : s.rows.some(r => String(r[i] || '').slice(0, 2) === code.slice(0, 2)) }; })   // covers(2026-11-24): 자료가 있는 구·군만. 없는 구·군에 '0곳'을 적지 않는다
      .filter(x => x.here);
  }
  // 좌표 없는 목록에서 이 동의 줄. 행정동 코드 칸(dong)이 차 있으면 코드로, 아니면 같은 구·군 안의 읍·면·동·리 이름으로 맞춘다(byName).
  // 법정동 코드(bjd10)만 있는 자료는 names(법정동 코드 → 이름, 생활 지표 파일의 bjdong_cells)로 이름을 찾아 맞춘다. names가 없으면 맞추지 않는다.
  // 주소처럼 적힌 칸(재해위험지구 '암남동 산108번지', 병해충 방제 '부산광역시 서구 암남동')은 그 안의 동·읍·면 낱말로 맞춘다
  const PLACE = ['place', 'area_name'];
  function dongMatches(data, code, name, names) {
    const sg = code.slice(0, 5), keys = dongKeys(name), out = [];
    for (const s of sets(data)) {
      const iD = at(s, 'dong'), iS = at(s, 'sgg'), iE = at(s, 'emd'), iR = at(s, 'ri'), iB = at(s, 'bjd10'), iP = s.fields.findIndex(f => PLACE.includes(f));
      if (isPoint(s) || (iD < 0 && iE < 0 && iB < 0 && iP < 0)) continue;
      let byName = false;
      const rows = s.rows.filter(r => {
        if (iD >= 0 && r[iD]) return r[iD] === code;
        if (iB < 0 && r[iS] !== sg) return false;
        const ns = iB >= 0 ? [names && names.get(r[iB])] : iE >= 0 || iR >= 0 ? [(iE >= 0 && r[iE]) || (iR >= 0 && r[iR])]
          : String(r[iP] || '').split(/\s+/).filter(w => /(동|읍|면|가)$/.test(w));
        const hit = ns.some(n => !!n && keys.has(core(n)));
        byName = byName || hit;
        return hit;
      });
      if (rows.length) out.push({ s, rows, byName });
    }
    return out;
  }
  // 이 구·군의 이름과 시·도 이름(자료의 sgg·sigungu·sido 칸에서)
  function placeOf(data, code5) {
    const p = { sg: '', sido: '' };
    for (const s of sets(data)) {
      const i = at(s, 'sgg'), r = i >= 0 && s.rows.find(x => x[i] === code5);
      if (!r) continue;
      if (!p.sg && at(s, 'sigungu') >= 0) p.sg = r[at(s, 'sigungu')];
      if (!p.sido && at(s, 'sido') >= 0) p.sido = r[at(s, 'sido')];
    }
    return p;
  }
  // 동보다 넓은 자료(level sg·sido). 구·군 칸(sgg)이 있고 동 이름·코드 칸이 없으면 구·군, 주소 칸이 있는 자료도 구·군 안 모든 줄을 함께 둔다.
  // 구·군 칸이 없는 자료: 소방서(거제소방서)·열섬 센서(중구)는 이름으로 구·군에, 시·도 칸('부산')·발령 지역('부산광역시·경상남도')은 시·도에 둔다
  function sgItems(data, code5) {
    const { sg, sido } = placeOf(data, code5), short = sg.replace(/(시|군|구)$/, '');
    const rule = s => {
      const f = n => at(s, n);
      // 2026-11-24: 읍·면·동 칸이 있어도 빈 줄은 동 목록에 나올 수 없으니 구·군 목록에 둔다(전에는 어디에도 안 보였다)
      if (f('sgg') >= 0) return f('dong') < 0 && f('bjd10') < 0 && ['sg', r => r[f('sgg')] === code5 && (f('emd') < 0 || !r[f('emd')])];
      if (f('station') >= 0) return ['sg', r => !!short && String(r[f('station')]).startsWith(short)];
      if (f('sensor') >= 0) return ['sg', r => !!sg && r[f('name')] === sg];
      if (f('sido') >= 0) return ['sido', r => !!sido && U.sidoShort(r[f('sido')]) === U.sidoShort(sido)];
      if (f('areas') >= 0) return ['sido', r => !!sido && String(r[f('areas')]).split('·').includes(sido)];
      return false;
    };
    return sets(data).filter(s => !isPoint(s)).map(s => { const r = rule(s); return r && { s, level: r[0], rows: s.rows.filter(r[1]) }; }).filter(x => x && x.rows.length);
  }
  // 펼칠 때 채우는 구·군·시·도 목록(공공시설물 안전등급은 구·군 하나에 수백 줄이다)
  function moreHTML(data, id, code5) {
    const x = sgItems(data, code5).find(y => y.s.src.id === id);
    return x ? rowsHTML(x.s, x.rows) : '';
  }
  function cardHTML(data, laws, code, name, names) {
    const li = (head, s) => `<li>${head}${srcLine(s, laws)}</li>`;
    const pts = pointCounts(data, code), hits = dongMatches(data, code, name, names), up = sgItems(data, code.slice(0, 5));
    const ptHTML = pts.length ? `<h4 class="sl-h">이 동에 분류된 지도 자료</h4><ul class="sl-list">${pts.map(x => li(`<b>${esc(x.s.src.kind)} ${pointCount(x.s, x.n)}</b>${x.s.src.id === 'w-stairs' ? `<br><small>${esc(x.s.src.coverage_note)}</small>` : ''}`, x.s)).join('')}</ul>` +
      '<p class="sl-none">행정동 경계 부근의 점은 이웃 동에 집계될 수 있습니다.</p>' : '<p class="sl-none">현재 자료에서 이 동에 분류한 지도 점이 없습니다.</p>';
    const hitHTML = `<h4 class="sl-h">이 동 코드·이름으로 찾은 목록</h4>` + (hits.length
      ? `<ul class="sl-list">${hits.map(x => li(isYearly(x.s) ? `${yearHTML(x)}${x.byName ? ' <small>이름으로 맞춤</small>' : ''}`
        : `<details><summary><b>${esc(x.s.src.kind)} ${num(x.rows.length)}${unitWord(x.s)}</b>${x.byName ? ' <small>이름으로 맞춤</small>' : ''}</summary>${rowsHTML(x.s, x.rows)}</details>`, x.s)).join('')}</ul>` +
        (hits.some(x => x.byName) ? '<p class="sl-none">이름으로 맞춤: 원자료의 읍·면·동·리 이름으로 붙였습니다. 한 법정동이 여러 행정동에 걸치면 그 동들에 모두 보입니다.</p>' : '')
      : '<p class="sl-none">좌표 없는 목록에서 이 동 코드·이름과 맞는 줄이 없습니다.</p>');
    // 세 줄 이하(시·도 정비 현황, 소방서 한 곳 등)는 바로 보이고, 그보다 길면 펼칠 때 채운다
    const upLi = x => li(isYearly(x.s) ? `${yearHTML(x)}${x.s.src.blank_sigungu ? '<br><small>2018년까지는 원자료에 구·군 칸이 빈 줄이 많아 빠진 건이 있습니다.</small>' : ''}`
      : x.rows.length <= 3 ? `<b>${esc(x.s.src.kind)}</b>${at(x.s, 'emd') >= 0 ? ' <small>동 이름이 없는 줄</small>' : ''}${rowsHTML(x.s, x.rows)}`
      : `<details data-sl-more="${esc(x.s.src.id)}"><summary><b>${esc(x.s.src.kind)} ${num(x.rows.length)}${unitWord(x.s)}</b> <small>${at(x.s, 'emd') >= 0 ? '동 이름이 없는 줄 · ' : ''}펼치면 목록</small></summary></details>`, x.s);
    const upHTML = (level, head, small) => { const xs = up.filter(x => x.level === level); return xs.length ? `<h4 class="sl-h">${head} <small>${small}</small></h4><ul class="sl-list">${xs.map(upLi).join('')}</ul>` : ''; };
    const code5 = code.slice(0, 5), { sg, sido } = placeOf(data, code5);
    const unmapped = sets(data).filter(s => isPoint(s) && at(s, 'sgg') >= 0).map(s => {
      const n = withoutCoords(s).filter(r => r[at(s, 'sgg')] === code5).length;
      return n ? li(`<b>${esc(s.src.kind)} ${pointCount(s, n)}</b>`, s) : '';
    }).join('');
    const unmappedHTML = unmapped ? `<h4 class="sl-h">${esc(sg || '이 구·군')}의 좌표 없는 기록</h4><ul class="sl-list">${unmapped}</ul><p class="sl-none">구·군 코드로 묶은 수입니다. 지도 점과 동별 집계에는 포함되지 않습니다.</p>` : '';
    return `<p class="sl-note">${esc(NOTE)}</p>${ptHTML}${hitHTML}` + unmappedHTML + upHTML('sg', `${esc(sg || '구·군')} 전체 자료`, '구·군 단위 자료와 구·군 안 모든 줄') +
      upHTML('sido', `${esc(sido || '시·도')} 전체 자료`, '구·군으로 나누지 않은 자료');
  }
  const colorOf = (data, id) => COLORS[sets(data).filter(isPoint).findIndex(s => s.src.id === id) % COLORS.length];
  // '준비 중'인 자료(pending)와 이용조건 때문에 미룬 자료(held)를 접은 칸 하나에
  function pendingHTML(data) {
    // 미룬 자료(held)의 까닭 글은 수집 기록용이라(활용신청 경과 등) 이름만 한 줄로 모은다. 까닭은 docs/data/safety_climate_2026-11-22.md에 있다
    const pending = data.pending || [], held = data.held || [], n = pending.length + held.length;
    return n ? `<details class="sl-pend"><summary>아직 넣지 못한 자료 ${n}가지</summary><ul>${pending.map(x => `<li><b>${esc(x.name)}</b> ${esc(x.reason)}</li>`).join('')}` +
      (held.length ? `<li><b>찾았지만 넣지 않은 자료</b> 이용조건 표시가 서로 다르거나 지역을 가를 수 없는 등의 이유로 넣지 않았습니다: ${held.map(x => esc(x.name)).join(', ')}</li>` : '') + '</ul></details>' : '';
  }
  // 지도 위 층 단추 안쪽: 주제(topics) 묶음마다 점 자료 하나에 확인란 하나
  function controlHTML(data, on) {
    const pts = sets(data).filter(isPoint);
    const count = s => {
      const off = withoutCoords(s), isg = at(s, 'sgg');
      const unknown = isg >= 0 ? off.filter(r => !r[isg]).length : 0;
      return `지도 표시 ${pointCount(s, s.rows.length - off.length)}${off.length ? ` · 좌표 없음 ${pointCount(s, off.length)}` : ''}${unknown ? ` (구·군 미분류 ${pointCount(s, unknown)})` : ''}`;
    };
    const cardOnly = data.topics.filter(t => !pts.some(s => s.src.topic === t.id)).map(t => t.label);
    return `<p class="sl-note">${esc(NOTE)}</p>` + data.topics.map(t => [t, pts.filter(s => s.src.topic === t.id)]).filter(g => g[1].length).map(([t, list]) =>
      `<details class="sl-topic"${list.some(s => on.has(s.src.id)) ? ' open' : ''}><summary>${esc(t.label)} <small>${list.length}종</small></summary>${list.map(s => `<label class="sl-opt"><input type="checkbox" data-sl-id="${esc(s.src.id)}"${on.has(s.src.id) ? ' checked' : ''}>` +
        `<i class="sl-sw" data-bg="${colorOf(data, s.src.id)}" aria-hidden="true"></i><span>${esc(s.src.kind)} <small>${count(s)} · ${esc(s.src.org)} · ${esc(dateText(s.src))}${s.src.coverage_note ? `<br>${esc(s.src.coverage_note)}` : ''}</small></span></label>`).join('')}</details>`).join('') +
      `<p class="sl-none">점을 누르면 이름과 출처·일자가 보입니다. 동 카드에서 동별 자료와 구·군 코드로 묶은 좌표 없는 기록을 볼 수 있습니다.${cardOnly.length ? ` 좌표가 없는 자료(${esc(cardOnly.join(', '))})는 동 카드에만 있습니다.` : ''}</p>` + pendingHTML(data);
  }
  const valueAt = (s, row, key) => row[at(s, key)];
  const rowSource = (s, row) => s.src.parts?.[valueAt(s, row, 'src')] || s.src;
  const dateInInfo = /^기준일\s+(\d{4}-\d{2}-\d{2})$/;
  const infoParts = (s, row) => String(valueAt(s, row, 'info') || '').split(/\s*·\s*/).map(part => part.trim());
  function pointMore(s, row, omitDates = false) {
    const rest = s.fields.filter(f => f !== 'name' && f !== 'detail' && (!omitDates || f !== 'ref_date'));
    const values = rest.map(f => omitDates && f === 'info'
      ? infoParts(s, row).filter(part => !dateInInfo.test(part)).join(' · ')
      : valueAt(s, row, f));
    return rowText(rest, values, s.src.id);
  }
  function pointDates(s, row) {
    const src = rowSource(s, row);
    const base = valueAt(s, row, 'ref_date') || infoParts(s, row).map(part => dateInInfo.exec(part)).find(Boolean)?.[1] || src.base_date;
    const dates = [base ? `기준일 ${base}` : '기준일 미표기'];
    if (src.file_date) dates.push(dateText({ ...src, base_date: null }));
    else if (src.retrieved_at) dates.push(`받은 날 ${String(src.retrieved_at).slice(0, 10)}`);
    return dates.join(' · ');
  }
  function pointName(s, row) {
    return valueAt(s, row, 'name') || valueAt(s, row, 'addr') || valueAt(s, row, 'place') || s.src.kind;
  }
  function pointLocation(s, row, region, withCoords = false) {
    const get = key => valueAt(s, row, key);
    const address = get('addr') || get('place') || get('spot') || (s.src.detail_label === '주소' && get('detail'));
    const labels = [get('sigungu') || region, get('emd'), address].filter(Boolean);
    if (withCoords || !labels.length) labels.push(`${get('lat')}, ${get('lng')}`);
    return labels.join(' · ');
  }
  function inspectionTarget(s) {
    const {id, topic} = s.src;
    if (['facility_safety', 'slope_landslide', 'disaster_zone', 'life_risk'].includes(topic) ||
        ['x-flood_expect', 'x-school_zone', 'w-ice', 'w-safe_road', 'w-ped_only',
          'w-small_risk', 'w-snow_road', 'w-snow_struct', 'w-snow_village'].includes(id)) return '';
    if (id === 'w-stairs') return '계단';
    if (['w-park', 'w-park_ug'].includes(id)) return '공원';
    if (id === 'x-school_walk') return '보도';
    if (topic === 'evacuation' ||
        (topic === 'earthquake' && !['w-tsunami_alarm', 'w-tsunami_sign'].includes(id)) ||
        (topic === 'heat_cold' && !id.includes('shade') && id !== '15154403') ||
        ['x-dust_shelter', 'w-dust_std'].includes(id)) return '쉼터';
    return '생활시설';
  }
  function pointDetails(s, row, region) {
    const src = rowSource(s, row), name = pointName(s, row), place = pointLocation(s, row, region, true);
    const dates = pointDates(s, row), proof = [src.org, src.name].filter(Boolean).join(' · ');
    const link = /^https:\/\/[^/\s]/i.test(src.url || '')
      ? `<a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(proof || '원문 보기')} (새 탭)</a>`
      : esc(proof || '출처 미표기');
    const target = inspectionTarget(s), fields = new URLSearchParams({
      'map-facility': String(name).slice(0, 160), place: place.slice(0, 240), proof: `${proof} · ${dates}`.slice(0, 280),
    });
    const inspect = target ? `<a class="btn" href="field/index.html?target=${encodeURIComponent(target)}#${esc(fields.toString())}">현장 점검 열기</a>` : '';
    const extra = valueAt(s, row, 'detail'), more = pointMore(s, row, true);
    return `<h3 tabindex="-1">${esc(name)}</h3><p>${esc(s.src.kind)}</p>` +
      `<dl><dt>공개 위치</dt><dd>${esc(place)}</dd><dt>출처</dt><dd>${link}</dd><dt>자료 날짜</dt><dd>${esc(dates)}</dd></dl>` +
      (extra ? `<p>${s.src.detail_label ? esc(s.src.detail_label) + ' ' : ''}${esc(extra)}</p>` : '') +
      (more ? `<p>${esc(more)}</p>` : '') +
      `<div class="sl-actions">${inspect}<button type="button" class="btn ghost" data-facility-map>지도에서 위치 보기</button></div>`;
  }
  function tipHTML(s, row) {
    const extra = valueAt(s, row, 'detail'), label = s.src.detail_label, more = pointMore(s, row), src = rowSource(s, row);
    return `<b>${esc(pointName(s, row))}</b>${extra ? `<br>${label ? `${esc(label)}: ` : ''}${esc(extra)}` : ''}${more ? `<br>${esc(more)}` : ''}<br><small>${esc(s.src.kind)} · 출처 ${esc(src.org)} ${esc(src.name)} · ${esc(dateText(src))}</small>`;
  }
  // ── 2026-11-23 대표 '직관적이지 않다'(가·나): 멀리서는 구·군마다 숫자 원 하나, 가까이(DETAIL_ZOOM 이상)는 점 하나하나 ──
  // 점 1만여 개가 한꺼번에 깔려 바탕 색(지표)을 덮고 무엇을 봐야 할지 몰랐다. 묶음은 점의 행정동 코드 앞 5자리(구·군)로 센다(같은 수를 동 카드도 쓴다)
  const DETAIL_ZOOM = 13;
  // ?layer=safety로 오면 8종을 다 켜지 않고 둘만 켠다(부산 16개 구·군을 모두 덮는 무더위·한파 쉼터. 2026-11-24: 지진 옥외대피장소는 일부 구·군만 있어 뺐다). 나머지는 '시설 고르기'에서 켠다
  const DEFAULT_ON = ['15152994', '15153730'];
  function startLayers(data, facility) {
    const available = new Set(sets(data).filter(s => isPoint(s) && s.rows.some(r => hasCoords(s, r))).map(s => s.src.id));
    return (facility === null ? DEFAULT_ON : [facility]).filter(id => available.has(id));
  }
  // 구·군 묶음: [{ sg, lat, lng, n }]. 좌표 있는 줄(mapped)만, 행정동이 비면(경계 밖 바닷가 등) sg ''로 따로 묶는다. 위치는 그 묶음 점들의 평균
  function bunches(s) {
    const ia = at(s, 'lat'), io = at(s, 'lng'), id = at(s, 'dong'), by = new Map();
    for (const r of mapped(s)) {
      const k = id >= 0 ? String(r[id] || '').slice(0, 5) : '';
      const b = by.get(k) || { sg: k, lat: 0, lng: 0, n: 0 };
      b.lat += r[ia]; b.lng += r[io]; b.n++; by.set(k, b);
    }
    return [...by.values()].map(b => ({ sg: b.sg, lat: b.lat / b.n, lng: b.lng / b.n, n: b.n })).sort((a, b) => (a.sg < b.sg ? -1 : a.sg > b.sg ? 1 : 0));
  }
  // 같은 구·군에 켜 둔 시설이 여럿이면 원이 겹친다 → k번째(전체 K개) 원을 중심에서 반지름 px만큼 둘레로 비켜 놓는다
  const spread = (k, K, px) => (K < 2 ? [0, 0] : [Math.round(px * Math.cos((2 * Math.PI * k) / K - Math.PI / 2)), Math.round(px * Math.sin((2 * Math.PI * k) / K - Math.PI / 2))]);
  // 지도 위 범례(나): 켜 둔 시설만 색·이름·지도에 있는 수. 색은 data-bg(CSP: style 속성 대신 CSSOM으로 칠한다)
  // detail: 지금 점 하나하나가 보이는 확대인지(설명 한 줄이 지도에 보이는 것과 맞게)
  function legendHTML(data, on, detail) {
    const list = sets(data).filter(s => isPoint(s) && on.has(s.src.id));
    if (!list.length) return '';
    const hint = detail ? '점 하나는 시설 한 곳이나 점검기록 한 건입니다. 점에 올리면 이름과 출처가 보입니다.' : '숫자 원은 구·군마다 센 수입니다. 누르거나 확대하면 하나하나 보입니다.';
    // 2026-11-24: 접을 수 있게(휴대폰 지도의 39%를 덮었다). 처음 펼침은 넓은 화면만(paintLegend)
    return `<details><summary class="sl-lg-h">${list.length === 1 ? esc(list[0].src.kind) : "켜 둔 지도 자료 " + list.length + "종"}</summary><ul>${list.map(s => `<li><i class="sl-sw" data-bg="${colorOf(data, s.src.id)}" aria-hidden="true"></i>${esc(s.src.kind)} <b>${pointCount(s, mapped(s).length)}</b>${s.src.coverage_note ? ' <small>일부 구·군만</small>' : ''}</li>`).join('')}</ul>` +
      `<p class="sl-lg-t">범례의 수는 켜 둔 자료 전체입니다. ${hint}</p><button type="button" class="sl-lg-more" data-sl-open>지도 자료 고르기</button></details>`;
  }
  // 말풍선을 놓을 쪽(2026-11-24). 왜: Leaflet은 지도 한가운데만 보고 좌우를 골라, 펼친 단추 칸·동 카드 밑에 들어가거나 휴대폰에서 지도 밖으로 잘렸다.
  // p=점 자리, w·h=말풍선 크기, a=비어 있는 자리{l,r,t,b}, obs=지도 단추 사각형. 자리 밖으로 나가는 쪽보다 단추와 겹치는 쪽이 낫고, 같으면 앞 순서
  const tipShift = (l, r, a) => (l < a.l ? a.l - l : r > a.r ? a.r - r : 0);
  function tipSide(p, w, h, a, obs) {
    const G = 12, rect = (l, t) => ({ l, r: l + w, t, b: t + h });
    const c = [['right', rect(p.x + G, p.y - h / 2)], ['left', rect(p.x - G - w, p.y - h / 2)], ['top', rect(p.x - w / 2, p.y - G - h)], ['bottom', rect(p.x - w / 2, p.y + G)]];
    let best = null;
    c.forEach(([dir, q]) => {
      const dx = tipShift(q.l, q.r, a);
      if (dx && (dir === 'right' || dir === 'left')) return;   // 옆에 놓고 밀면 점을 덮는다
      const l = q.l + dx, r = q.r + dx, out = Math.max(0, a.t - q.t) + Math.max(0, q.b - a.b);
      const hit = obs.reduce((n, o) => n + Math.max(0, Math.min(r, o.r) - Math.max(l, o.l)) * Math.max(0, Math.min(q.b, o.b) - Math.max(q.t, o.t)), 0);
      const cost = out * w * 4 + hit;
      if (!best || cost < best.cost) best = { dir, cost };
    });
    return best.dir;
  }
  const api = { DATA_URL, NOTE, IN_SCOPE, COLORS, DETAIL_ZOOM, DEFAULT_ON, startLayers, merge, want, sets, isPoint, core, dongKeys, yearSums, rowText, lawHTML, pointCounts, dongMatches, sgItems, moreHTML, cardHTML, colorOf, pendingHTML, controlHTML, tipHTML, pointDetails, pointDates, bunches, spread, legendHTML, tipShift, tipSide };
  if (typeof document === 'undefined') return api;

  // ── 브라우저 ──
  let data = null, laws = null, loading = null, failed = false, wantAll = want(location.search), map = null, box = null, card = null;
  let mapReady = false;
  const facility = wantAll ? new URLSearchParams(location.search).get('facility') : null;
  const on = new Set(), groups = new Map(), names = new Map();
  const WAIT = '<p class="sl-none" role="status">자료를 불러오는 중입니다.</p>', FAIL = '<p class="sl-none" role="alert">자료를 받지 못했습니다. 접었다가 다시 펼쳐 주세요.</p>';
  function load() {
    if (data || loading) return loading || Promise.resolve();
    failed = false;
    loading = Promise.all([U.fetchJson(DATA_URL), U.fetchJson(LAW_URL, true), U.fetchJson(EXTRA_URL, true), U.fetchJson(WALK_URL, true)]).then(([d, l, x, w]) => {
      loading = null;
      if (d && Array.isArray(d.sources) && Array.isArray(d.layers) && Array.isArray(d.topics)) { data = merge(merge(d, x), w); laws = l; }   // 묶음 파일을 못 받아도 앞 자료는 그대로 보인다
      else failed = true;
      if (data && wantAll) {
        startLayers(data, facility).forEach(id => on.add(id));
        wantAll = false;
      }
      const status = document.getElementById('safetyLinkStatus');
      if (status && facility !== null) {
        status.hidden = on.has(facility);
        status.textContent = status.hidden ? '' : '선택한 시설 자료를 열지 못했습니다. 페이지를 새로 고치거나 지도에서 다른 자료를 골라 주세요.';
      }
      paint();
    });
    paint();
    return loading;
  }
  function bindFacilityPicker(picker) {
    if (!picker) return null;
    picker.hidden = false;
    const $ = id => picker.querySelector('#' + id);
    const form = $('facilityFind'), type = $('facilityType'), query = $('facilityQuery'), rows = $('facilityRows');
    const status = $('facilityLoadStatus'), count = $('facilityCount'), detail = $('facilityDetail');
    const previous = $('facilityPrev'), next = $('facilityNext'), open = $('facilityOpen');
    const perPage = 40, areas = new Map();
    let catalog, entries = [], results = [], page = 0, selection = null, position = null;
    const normalized = text => String(text).normalize('NFC').toLocaleLowerCase('ko-KR');
    function region(s, r) {
      const code = String(valueAt(s, r, 'sgg') || valueAt(s, r, 'dong') || '').slice(0, 5);
      if (!code || valueAt(s, r, 'sigungu')) return '';
      if (!areas.has(code)) areas.set(code, placeOf(data, code).sg);
      return areas.get(code);
    }
    function clearDetail() {
      selection = null; detail.hidden = true;
      if (position) { position.remove(); position = null; }
    }
    function renderResults(pickedRow) {
      clearDetail();
      const words = normalized(query.value).trim().split(/\s+/).filter(Boolean);
      results = entries.filter(entry => words.every(word => entry.search.includes(word)));
      const selected = pickedRow ? results.findIndex(entry => entry.row === pickedRow) : -1;
      if (selected >= 0) page = Math.floor(selected / perPage);
      const first = page * perPage, shown = results.slice(first, first + perPage);
      rows.replaceChildren(...shown.map((entry, i) => new Option(entry.label, String(first + i))));
      rows.selectedIndex = selected >= 0 ? selected - first : -1;
      rows.disabled = !shown.length;
      open.disabled = rows.selectedIndex < 0;
      previous.disabled = page === 0; next.disabled = first + shown.length >= results.length;
      count.textContent = shown.length ? `${num(results.length)}건 · ${num(first + 1)}~${num(first + shown.length)}번째` : '일치하는 시설이 없습니다.';
    }
    function changeType(pickedRow) {
      const s = catalog.get(type.value), labels = new Map();
      entries = mapped(s).map((row, index) => {
        const label = `${pointName(s, row)} · ${pointLocation(s, row, region(s, row))}`;
        labels.set(label, (labels.get(label) || 0) + 1);
        return { row, label, index, search: normalized(label) };
      });
      for (const e of entries) if (labels.get(e.label) > 1) e.label += ` · 기록 ${num(e.index + 1)}`;
      page = 0;
      renderResults(pickedRow);
    }
    function prepare() {
      if (catalog || !data) return;
      catalog = new Map(sets(data).filter(s => isPoint(s) && s.rows.some(r => hasCoords(s, r))).map(s => [s.src.id, s]));
      if (!catalog.size) { status.textContent = '개별 시설 위치 자료가 없습니다.'; return; }
      type.replaceChildren(...[...catalog].map(([id, s]) => new Option(s.src.kind, id)));
      const preferred = [...on].find(id => catalog.has(id));
      if (preferred) type.value = preferred;
      status.textContent = '';
      form.hidden = false;
      changeType();
    }
    function show(s, row) {
      clearDetail();
      selection = { s, row };
      detail.innerHTML = pointDetails(s, row, region(s, row));
      detail.hidden = false;
      detail.querySelector('h3').focus();
    }
    picker.addEventListener('toggle', async () => {
      if (!picker.open || catalog) return;
      status.textContent = '시설 자료를 불러오는 중입니다.';
      await load();
      if (data) prepare();
      else status.textContent = '시설 자료를 받지 못했습니다. 접었다가 다시 펼쳐 주세요.';
    });
    type.addEventListener('change', () => changeType());
    const search = () => { page = 0; renderResults(); };
    query.addEventListener('input', e => { if (!e.isComposing) search(); });
    query.addEventListener('compositionend', search);
    rows.addEventListener('change', () => { open.disabled = rows.selectedIndex < 0; clearDetail(); });
    rows.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (!open.disabled) form.requestSubmit(); }
    });
    previous.addEventListener('click', () => { page--; renderResults(); rows.focus(); });
    next.addEventListener('click', () => { page++; renderResults(); rows.focus(); });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const item = rows.selectedIndex >= 0 && results[Number(rows.value)];
      if (item) show(catalog.get(type.value), item.row);
    });
    detail.addEventListener('click', e => {
      if (!selection || !mapReady || !e.target.closest('[data-facility-map]')) return;
      const { s, row } = selection, point = [valueAt(s, row, 'lat'), valueAt(s, row, 'lng')];
      if (position) position.remove();
      position = window.L.circleMarker(point, { pane: 'safety', radius: 10, fill: false, weight: 4, color: '#085760', interactive: false }).addTo(map);
      map.setView(point, Math.max(map.getZoom(), DETAIL_ZOOM), { animate: false });
    });
    return (s, row) => {
      picker.open = true; prepare();
      if (!catalog?.has(s.src.id)) return;
      type.value = s.src.id; query.value = '';
      changeType(row);
      show(s, row);
    };
  }
  const selectPoint = bindFacilityPicker(document.getElementById('facilityPicker'));
  const waitHTML = () => (failed ? FAIL : WAIT);
  function paint() {
    if (box) {
      const b = box.querySelector('.sl-in');
      b.innerHTML = data ? controlHTML(data, on) : waitHTML();
      b.querySelectorAll('[data-bg]').forEach(i => { i.style.background = i.dataset.bg; });   // CSP: style 속성 대신 CSSOM
    }
    if (card) fillCard();
    sync();
  }
  // 점 층은 자료마다 한 번만 만들고 켜고 끄기만 한다. SVG로 둔다(수질 점과 같다): 별도 Canvas는 빈 곳의 동 누르기까지 가로막는다
  // 2026-11-23(가): 확대 DETAIL_ZOOM 미만이면 구·군 숫자 원(bunch), 이상이면 점 하나하나(groups). 숫자 원을 누르면 그 자리로 확대한다.
  // 숫자 원은 켜 둔 시설 수에 따라 비켜 놓는 자리가 달라 확대가 바뀔 때마다 다시 만든다(구·군 18개 × 켠 수라 가볍다)
  const bunchGroups = new Map();
  let bunchKey = '';
  function sync() {
    if (!mapReady || !data) return;
    const L = window.L, detail = map.getZoom() >= DETAIL_ZOOM, pts = sets(data).filter(isPoint), onList = pts.filter(s => on.has(s.src.id));
    pts.forEach(s => {
      const id = s.src.id;
      let g = groups.get(id);
      if (on.has(id) && detail && !g) {
        const ia = at(s, 'lat'), io = at(s, 'lng'), style = { pane: 'safety', radius: 4, weight: 1, color: '#fff', fillColor: colorOf(data, id), fillOpacity: 0.95 };
        g = L.layerGroup(mapped(s).map(r => {
          const marker = L.circleMarker([r[ia], r[io]], { ...style, bubblingMouseEvents: !selectPoint });
          marker.bindTooltip(() => tipHTML(s, r), { className: 'sl-tip' });
          if (selectPoint) marker.on('click', () => { marker.closeTooltip(); selectPoint(s, r); });
          return marker;
        }));
        groups.set(id, g);
      }
      if (g) { if (on.has(id) && detail) g.addTo(map); else g.remove(); }
    });
    const key = detail ? '' : `${map.getZoom()}|${onList.map(s => s.src.id).join(',')}`;
    if (key !== bunchKey) {
      bunchGroups.forEach(g => g.remove()); bunchGroups.clear(); bunchKey = key;
      onList.forEach((s, k) => {
        if (detail) return;
        const [dx, dy] = spread(k, onList.length, 13), fill = colorOf(data, s.src.id);
        const g = L.layerGroup(bunches(s).map(b => {
          const p = map.latLngToLayerPoint([b.lat, b.lng]).add([dx, dy]), at2 = map.layerPointToLatLng(p);
          const c = L.circleMarker(at2, { pane: 'safety', radius: Math.min(17, 8 + Math.sqrt(b.n) * 0.6), weight: 2, color: '#fff', fillColor: fill, fillOpacity: 0.95 });
          // 숫자는 글(텍스트)로만 넣는다. 누르면 그 묶음 자리로 점이 보이는 확대까지
          c.bindTooltip(num(b.n), { permanent: true, direction: 'center', className: 'sl-count', interactive: false });
          c.on('click', () => map.setView([b.lat, b.lng], DETAIL_ZOOM));
          return c;
        }));
        g.addTo(map); bunchGroups.set(s.src.id, g);
      });
    }
    paintLegend();
  }
  // 말풍선이 열릴 때 비어 있는 자리를 재서 그 안에 놓는다(점 층 전체)
  function placeTip(e) {
    const t = e.tooltip, el = t && t.getElement && t.getElement();
    if (!el || !el.classList.contains('sl-tip')) return;
    const root = map.getContainer(), m = root.getBoundingClientRect(), px = map.latLngToContainerPoint(t.getLatLng());
    const p = { x: m.left + px.x, y: m.top + px.y }, rc = n => { const r = n.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
    const a = { l: m.left + 8, r: Math.min(m.right, window.innerWidth) - 8, t: Math.max(m.top, 0) + 4, b: Math.min(m.bottom, window.innerHeight) - 4 };
    const b = box && box.open ? rc(box) : null, panel = document.querySelector('.map-panel'), d = panel && panel.offsetWidth ? rc(panel) : null;
    // 휴대폰에서 펼친 칸은 지도를 거의 다 덮어 남는 자리가 없다: 넓은 화면(왼쪽 칸)에서만 피한다
    if (b && b.l < m.left + m.width / 4 && a.r - b.r > 160 && p.x > b.r) a.l = b.r + 8;
    if (d && d.t < a.b && d.b > a.t && d.l < a.r && d.r > a.l) { if (d.l > p.x && d.l - 8 - a.l > 140) a.r = Math.min(a.r, d.l - 8); else if (d.t > p.y) a.b = d.t - 4; }
    el.style.marginLeft = '';   // CSP: style 속성 대신 CSSOM
    el.style.maxWidth = Math.min(260, a.r - a.l) + 'px';
    const obs = [...root.querySelectorAll('.leaflet-control')].filter(n => n.offsetWidth && n !== legend).map(rc);
    t.options.direction = tipSide(p, el.offsetWidth, el.offsetHeight, a, obs);
    t.update();
    const r = el.getBoundingClientRect(), s = tipShift(r.left, r.right, a);
    if (s) el.style.marginLeft = (parseFloat(getComputedStyle(el).marginLeft) || 0) + s + 'px';
    // 좁은 지도에서는 접힌 범례도 글을 가린다: 겹칠 때만 말풍선이 열린 동안 숨긴다
    const q = rc(el), g = legend && legend.offsetWidth ? rc(legend) : null;
    if (g) legend.classList.toggle('sl-under', q.l < g.r && q.r > g.l && q.t < g.b && q.b > g.t);
    el.classList.toggle('sl-tip-moved', !!s);   // 밀린 말풍선은 화살표가 점을 가리키지 않아 숨긴다
  }
  // 지도 위 범례(나). 켠 시설이 없으면 숨긴다. '시설 고르기'는 기존 단추 칸을 펼친다
  let legend = null;
  function paintLegend() {
    if (!legend || !data) return;
    const html = legendHTML(data, on, map.getZoom() >= DETAIL_ZOOM);
    legend.hidden = !html;
    if (legend._html === html) return;
    const old = legend.querySelector('details'), open = old ? old.open : !window.matchMedia('(max-width: 1023px)').matches;   // 다시 그려도 사용자가 고른 펼침을 지킨다
    legend.innerHTML = legend._html = html;
    const fold = legend.querySelector('details'); if (fold) fold.open = open;
    legend.querySelectorAll('[data-bg]').forEach(i => { i.style.background = i.dataset.bg; });
  }
  function attach(m) {
    if (!m || map) return;
    map = m;
    // 2026-11-23: 좁은 화면은 오른쪽 위(왼쪽 위에서 확대 단추 아래 지도 한가운데를 덮었다). 넓은 화면 오른쪽은 고른 동 서랍 자리라 왼쪽 그대로
    const narrow = window.matchMedia('(max-width: 1023px)'), L = window.L, c = L.control({ position: narrow.matches ? 'topright' : 'topleft' });
    if (narrow.addEventListener) narrow.addEventListener('change', e => c.setPosition(e.matches ? 'topright' : 'topleft'));   // 창 폭을 1024px 넘게 바꿔도 따라간다
    map.createPane('safety').style.zIndex = 455;   // 수질 점(450) 위, 동 이름(460) 아래. 동 층을 다시 그려도 덮이지 않는다
    c.onAdd = () => {
      box = L.DomUtil.create('details', 'sl-ctl leaflet-bar');
      box.innerHTML = '<summary>생활시설·안전 지도 자료</summary><div class="sl-in"></div>';
      L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
      // 펼친 칸은 지도 높이 안에서 스크롤한다(휴대폰 지도는 약 350px이라 넘치면 아래가 잘렸다)
      box.addEventListener('toggle', () => { if (!box.open) return; box.querySelector('.sl-in').style.maxHeight = Math.max(100, map.getSize().y - box.offsetTop - box.firstElementChild.offsetHeight - 40) + 'px'; load(); });
      box.addEventListener('change', e => { const id = e.target.dataset && e.target.dataset.slId; if (!id) return; if (e.target.checked) on.add(id); else on.delete(id); sync(); });
      return box;
    };
    c.addTo(map);
    // 2026-11-23(나): 켜 둔 시설의 색·이름·수를 지도 왼쪽 아래에(오른쪽은 넓은 화면에서 고른 동 서랍 자리, 왼쪽 위는 단추 칸)
    const lg = L.control({ position: 'bottomleft' });
    lg.onAdd = () => {
      legend = L.DomUtil.create('div', 'sl-legend leaflet-bar');
      legend.hidden = true;
      L.DomEvent.disableClickPropagation(legend); L.DomEvent.disableScrollPropagation(legend);
      legend.addEventListener('click', e => { if (e.target.closest('[data-sl-open]') && box) { box.open = true; box.querySelector('summary').focus(); } });
      return legend;
    };
    lg.addTo(map);
    map.on('tooltipopen', placeTip);
    map.on('tooltipclose', e => { const n = e.tooltip && e.tooltip.getElement && e.tooltip.getElement(); if (legend && n && n.classList.contains('sl-tip')) legend.classList.remove('sl-under'); });
    map.on('zoomend', sync);   // 확대가 DETAIL_ZOOM을 넘나들면 숫자 원 ↔ 점을 바꾼다
    // 지도 위 단추 칸이 본문을 가리지 않도록 주소에서 켠 자료만 보이고 칸은 접어 둔다.
    paint();
    // 시설 자료가 지도 첫 위치보다 먼저 올 수 있다.
    map.whenReady(() => { mapReady = true; sync(); });
  }
  // 고른 동 카드 끝에 붙인다(map.js render가 카드를 다시 그릴 때마다 부른다). 같은 동이면 같은 칸을 다시 붙여 펼침 상태를 지킨다
  function fillCard() {
    const code = card.dataset.code, sg = code.slice(0, 5), inner = card.querySelector('.sl-in');
    if (!data) { inner.innerHTML = waitHTML(); return; }
    if (!names.has(sg)) {
      names.set(sg, null);
      const url = `data/national/living/${sg}.json`;
      U.fetchJson(url).then(j => {
        if (!j && U.fetchFailed(url)) { names.delete(sg); return; }   // 받지 못함(통신 끊김)은 다음에 카드를 그릴 때 다시 받는다. 파일 없음(404)은 이름표 없음으로 둔다
        names.set(sg, new Map(((j && j.bjdong_cells) || []).map(b => [b.code10, b.name])));
        if (card && card.dataset.code.startsWith(sg)) fillCard();
      });
    }
    inner.innerHTML = cardHTML(data, laws, code, card.dataset.name, names.get(sg));
  }
  api.card = (panel, code, name) => {
    if (!IN_SCOPE.test(code)) return;
    if (!card || card.dataset.code !== code) {
      card = document.createElement('details');
      card.className = 'sl-card'; card.dataset.code = code; card.dataset.name = name;
      card.innerHTML = '<summary>안전·재난·기후 자료 <small>참고용</small></summary><div class="sl-in"></div>';
      card.addEventListener('toggle', e => {
        const d = e.target;
        if (d === card) { if (card.open) load(); return; }
        if (d.open && d.dataset.slMore && !d.dataset.filled && data) { d.dataset.filled = '1'; d.insertAdjacentHTML('beforeend', moreHTML(data, d.dataset.slMore, code.slice(0, 5))); }
      }, true);
      card.open = on.size > 0 || wantAll;   // 층을 켠 채로(또는 ?layer=safety로) 동을 고르면 펼쳐 둔다
      fillCard();
    }
    (panel.querySelector('.mp-body') || panel).append(card);
  };
  if (wantAll) load();
  const ready = () => attach(window.RenewMap && window.RenewMap.getMap && window.RenewMap.getMap());
  document.addEventListener('renew-map', ready);
  ready();
  return api;
});
