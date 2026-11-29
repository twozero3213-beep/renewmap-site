// 현장 확인 기록 한 건을 만들고 검증한다. 화면·저장소와 무관한 순수 함수라 node --test로 검사한다.
// 원장 확인 상태(backend/renewmap/ledger/cell.py Status)의 현장 입력 3종만 쓴다. 모르면 '추가확인'(CLAUDE.md 원칙 4).
// 위치만으로 저장할 수 있다(2026-10-27 현장 확인 근거 1쪽). 지번·PNU가 없으면 '지번 미확인'으로 남기고 원장에는 잇지 않는다.
(function (root) {
  "use strict";
  const STATUSES = ["확인", "충돌", "추가확인"];
  // 화면에서는 쉬운 말로 보인다. 저장값은 원장 상태 그대로다(redesign 7장 6).
  const STATUS_LABEL = { 확인: "자료와 같음", 충돌: "자료와 다름", 추가확인: "모름" };
  // 대조 항목(선택). 숫자 판정은 하지 않고 본 것만 적는다.
  const ITEMS = ["사용승인일", "주용도", "층수", "연면적", "세대수", "공실·폐가 여부(관찰)", "기타"];
  // 무엇을 봤나(대상 유형). 고정 목록(expert_panel 9-1 4단계)
  const TARGETS = ["보도", "계단", "옹벽·축대", "공원", "건물 외관", "빈 건물 외관", "주거지 골목", "보안등", "쉼터", "생활시설", "기타"];
  // 현장 확인 항목: 공공데이터로 확인 못 하는 것(docs/research/redevelopment_literature_2026-10-28.md 3장·4장 ③). 판정이 아니라 본 것을 적는 칸이다
  // 세부 항목은 팀이 정한 초안이고 법정 기준이나 구청 조사표가 아니다[팀]
  const CHECKS = [
    { id: "road", label: "접도 상태", hint: "건물 앞 길의 폭, 막다른 길인지" },
    { id: "unregistered", label: "무허가 건축물 여부", hint: "건축물대장에 없어 보이는 건물이나 덧지은 부분" },
    { id: "facility", label: "설비 상태", hint: "배관·전선·물받이" },
    { id: "exterior", label: "외관 상태", hint: "벽 균열, 마감 떨어짐" },
    { id: "rail", label: "손잡이·난간", hint: "있는지, 흔들리거나 끊긴 곳" },
    { id: "step", label: "발판 상태", hint: "깨짐, 미끄러운 곳, 물 고임" },
    { id: "lamp", label: "등(조명)", hint: "등이 있는지, 꺼진 등" },
    { id: "width", label: "폭·쉴 곳", hint: "두 사람이 비켜 갈 수 있는지, 쉴 자리" },
    { id: "floor", label: "바닥 상태", hint: "깨짐, 물 고임, 턱" },
    { id: "pass", label: "지나기", hint: "쌓인 물건·세운 차로 좁아진 곳" },
    { id: "open", label: "열림", hint: "방문했을 때 열려 있었는지, 붙어 있는 안내 시간" },
    { id: "entry", label: "들어가는 길", hint: "턱·계단, 손잡이" },
    { id: "inside", label: "안 시설", hint: "의자, 그늘, 냉난방기" },
    { id: "use", label: "이용 모습", hint: "쓰는 흔적이 있는지. 사람은 적지 않습니다" },
  ];
  // 대상마다 보여 줄 항목과 순서. 대상을 더할 때는 여기와 TARGETS만 고친다
  const OLD_ITEMS = ["road", "unregistered", "facility", "exterior"];
  const CHECK_SETS = {
    "건물 외관": OLD_ITEMS,
    "빈 건물 외관": OLD_ITEMS,
    "주거지 골목": ["road", "floor", "lamp", "pass", "unregistered", "facility", "exterior"],
    계단: ["rail", "step", "lamp", "width"],
    쉼터: ["open", "entry", "inside", "use"],
  };
  const CHECK_TARGETS = Object.keys(CHECK_SETS);
  const checkIds = (target) => (CHECK_TARGETS.includes(target) ? CHECK_SETS[target] : []);
  const checksFor = (target) => checkIds(target).map((id) => CHECKS.find((c) => c.id === id));
  // 그 기록을 남길 때 화면에 있던 항목. 2026-11-25 전 기록에는 칸이 없어 그때의 네 항목으로 본다(없던 항목을 '확인 안 함'으로 적지 않게)
  const offeredIds = (rec) => (Array.isArray(rec.check_items) ? rec.check_items : ["건물 외관", "빈 건물 외관", "주거지 골목"].includes(rec.target) ? OLD_ITEMS : []);
  const CHECK_MEMO_MAX = 80;
  const NO_PARCEL = "지번 미확인";
  const GOAL = 30; // 90일 계획의 현장 확인 목표 건수
  const MAX_PHOTOS = 5; // 한 기록에 붙이는 사진 수(기기 저장 공간·내보내기 크기 때문)
  // 소유자·거주자 개인정보는 저장하지 않는다(CLAUDE.md 3장). backend/renewmap/learning/schema.py PII_PATTERNS와 같은 규칙이다.
  // 파이썬 \w는 한글도 글자로 보므로 이메일은 \p{L}\p{N}로 옮겼다
  const PLATE_HANGUL = "가나다라마거너더러머버서어저고노도로모보소오조구누두루무부수우주아바사자배하허호";
  const PII_PATTERNS = {
    전화번호: /(?<!\d)0(?:1[016789]|2|[3-6][1-5]|70)[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/,
    주민등록번호: /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[-\s]?[1-8]\d{6}(?!\d)/,
    이메일: /[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+/u,
    // 글자를 번호판 용도 글자로 좁혀 '101동 1234호' 같은 주소를 잡지 않게 한다
    차량번호: new RegExp(`(?<!\\d)\\d{2,3}\\s?[${PLATE_HANGUL}]\\s?\\d{4}(?!\\d)`),
  };
  const personalKinds = (text) => Object.keys(PII_PATTERNS).filter((k) => PII_PATTERNS[k].test(String(text || "")));
  function rejectPersonal(...texts) {
    const kinds = [...new Set(texts.flatMap(personalKinds))];
    if (kinds.length) throw new Error(`${kinds.join("·")}처럼 보이는 글자가 있습니다.\n개인정보는 저장하지 않습니다.\n지우고 다시 저장해 주세요.`);
  }
  // ── 사진 SHA-256 (PRD FR-45 "촬영 시 기기에서 SHA-256 계산·저장", FR-13 확인 전이의 사진 근거) ──
  // 2026-11-01 리뷰: 현장앱에 해시 계산이 없어 원장 셀의 photo_sha256과 현장 사진을 이을 수 없었다(납품 후 "원본이냐"에 답 못 함).
  // 브라우저 crypto.subtle은 비동기이고 보안 연결(https)에서만 열려, 동기 함수인 ZIP 가져오기(parseImport)에서 쓸 수 없다.
  // 그래서 FIPS 180-4 SHA-256을 그대로 옮긴 순수 함수로 둔다(표준 시험 벡터·Node crypto와 대조하는 테스트: record.test.cjs).
  const SHA_K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
    0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
    0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138,
    0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624,
    0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f,
    0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function sha256Hex(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const bitLen = b.length * 8, padded = new Uint8Array(((b.length + 9 + 63) >> 6) << 6);
    padded.set(b); padded[b.length] = 0x80;
    const dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, Math.floor(bitLen / 2 ** 32)); dv.setUint32(padded.length - 4, bitLen >>> 0);
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]), W = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let [a, bb, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + W[i]) >>> 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += bb; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    return [...H].map((x) => x.toString(16).padStart(8, "0")).join("");
  }
  const SHA_RE = /^[0-9a-f]{64}$/;
  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v));

  function clean(v) { return String(v == null ? "" : v).trim(); }
  const num = (v) => (v == null || v === "" ? null : Number(v));
  const validPoint = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  // 큰 관리번호를 Number로 왕복하면 다른 건물과 같아질 수 있다. 옛 숫자는 정밀한 정수일 때만 받는다.
  const buildingId = (v) => {
    const id = typeof v === "string" ? v.trim() : Number.isSafeInteger(v) && v >= 0 ? String(v) : "";
    // 공개 ID 전수의 최대 22자에 맞춘 지원 범위다. 원천 API 전체 규격을 뜻하지 않는다.
    return /^[0-9]{1,22}$/.test(id) ? id : null;
  };
  // 공식 현황 한 행. 가져온 파일에서 온 값도 이 칸만 글자로 남긴다
  const cleanInd = (i) => {
    const s = (i && i.src) || {};
    return { code: clean(i && i.code), label: clean(i && i.label), value: clean(i && i.value), reference_date: clean(i && i.reference_date), status: clean(i && i.status) || null,
      // 해명서 부록용. 이전 기록·가져온 파일에는 없을 수 있다
      num: Number.isFinite(num(i && i.num)) ? num(i.num) : null, unit: clean(i && i.unit), formula: clean(i && i.formula), rule_version: clean(i && i.rule_version), spatial_unit: clean(i && i.spatial_unit), cell_id: clean(i && i.cell_id),
      src: { source_name: clean(s.source_name), source_url: clean(s.source_url), reference_date: clean(s.reference_date), retrieved_at: clean(s.retrieved_at), license_type: clean(s.license_type) || "미표시" } };
  };

  const FACILITY_FIELDS = [["name", "시설 이름", 80], ["hours", "안내된 운영·개방시간", 120], ["closed_days", "안내된 휴관일", 80], ["reservation", "안내된 예약 조건", 80], ["fee", "안내된 이용료", 80], ["eligibility", "안내된 이용 대상", 120], ["entrance", "확인한 출입구 위치", 120], ["access", "확인한 계단·경사로·통행 제한", 200], ["source", "안내자료 출처·주소", 300]];
  const FACILITY_STATES = ["열림", "닫힘", "일부 이용 가능"];
  const VISIT_FIELDS = [["area", "관찰 구간·범위", 120], ["method", "관찰 방식", 120], ["context", "행사·공사 등 특이사항", 120], ["activity", "관찰한 활동", 200]];
  const WEATHER = ["맑음", "흐림", "비", "눈", "기타"];
  const dayValid = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
  const timeValid = (v) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
  function surveyText(input, fields) {
    return Object.fromEntries(fields.map(([key, label, max]) => {
      if (input[key] != null && typeof input[key] !== "string") throw new Error(`${label}은 글자로 적어 주세요.`);
      const value = clean(input[key]);
      if (value.length > max) throw new Error(`${label}은 ${max}자까지 적어 주세요.`);
      rejectPersonal(value);
      return [key, value || null];
    }));
  }
  function facilityRecord(input) {
    if (input == null) return null;
    if (typeof input !== "object" || Array.isArray(input)) throw new Error("시설 이용 조건 형식이 올바르지 않습니다.");
    const f = surveyText(input, FACILITY_FIELDS);
    if (!f.name) throw new Error("시설 이름을 적어 주세요.");
    const day = clean(input.source_date), state = clean(input.observed_state);
    if (day && !dayValid(day)) throw new Error("안내자료 확인일을 올바르게 적어 주세요.");
    if (state && !FACILITY_STATES.includes(state)) throw new Error("방문 당시 상태를 목록에서 골라 주세요.");
    if ([f.hours, f.closed_days, f.reservation, f.fee, f.eligibility].some(Boolean) && (!f.source || !day))
      throw new Error("안내된 이용 조건에는 출처와 안내자료 확인일이 필요합니다.");
    return { ...f, source_date: day || null, observed_state: state || null };
  }
  // 화면이 어느 칸에 초점을 줄지 알도록 err.fields=[{id,msg}]를 함께 보낸다. message는 첫 문장 그대로다.
  const fail = (msg, fields) => Object.assign(new Error(msg), fields ? { fields } : {});
  function visitRecord(input) {
    if (input == null) return null;
    if (typeof input !== "object" || Array.isArray(input)) throw new Error("관찰 조건 형식이 올바르지 않습니다.");
    const text = surveyText(input, VISIT_FIELDS), date = clean(input.date), start = clean(input.start), end = clean(input.end), weather = clean(input.weather);
    const errs = [], bad = (id, msg) => errs.push({ id, msg });
    // 문장은 각 칸 아래에 붙으므로 그 칸만 말한다(종료만 틀려도 날짜를 말하던 것을 고침, 3차 UX2-05)
    if (!dayValid(date)) bad("visit-date", "관찰 날짜를 올바르게 적어 주세요.");
    if (!timeValid(start)) bad("visit-start", "시작 시각을 올바르게 적어 주세요.");
    if (!timeValid(end)) bad("visit-end", "종료 시각을 올바르게 적어 주세요.");
    if (!errs.length && end <= start) bad("visit-end", "종료는 시작 이후여야 합니다. 자정을 넘으면 날짜별로 나누어 기록해 주세요.");
    if (!text.area) bad("visit-area", "관찰 구간·범위를 적어 주세요.");
    if (!text.method) bad("visit-method", "관찰 방식을 적어 주세요.");
    if (weather && !WEATHER.includes(weather)) bad("visit-weather", "날씨를 목록에서 골라 주세요.");
    if (errs.length) throw fail(errs[0].msg, errs);
    const counts = {};
    for (const key of ["passages", "staying"]) {
      const v = input[key];
      if (v == null || v === "") counts[key] = null;
      else {
        if ((typeof v !== "number" && (typeof v !== "string" || !/^\d+$/.test(v))) || !Number.isSafeInteger(Number(v)) || Number(v) < 0)
          throw new Error("관찰 횟수·인원은 0 이상의 정수로 적어 주세요. 관찰하지 않았으면 비워 두세요.");
        counts[key] = Number(v);
      }
    }
    return { date, start, end, weather: weather || null, ...text, ...counts };
  }

  function makeRecord(input, now, id) {
    const status = clean(input.status) || "추가확인";
    if (!STATUSES.includes(status)) throw new Error("확인 상태는 확인·충돌·추가확인 중 하나여야 합니다.");
    const item = clean(input.item);
    if (item && !ITEMS.includes(item)) throw new Error("대조 항목을 목록에서 골라 주세요.");
    if (status !== "추가확인" && !item) throw new Error("무엇을 자료와 비교했는지 대조 항목을 골라 주세요.");
    const target = clean(input.target) || "기타";
    if (!TARGETS.includes(target)) throw new Error("무엇을 봤는지 목록에서 골라 주세요.");
    const pnu = clean(input.pnu);
    const jibun = clean(input.jibun);
    rejectPersonal(jibun);
    if (pnu && !/^\d{19}$/.test(pnu)) throw new Error("필지 번호(PNU)는 19자리 숫자입니다.");
    const lat = num(input.lat), lng = num(input.lng);
    if ((lat === null) !== (lng === null) || [lat, lng].some((x) => x !== null && !Number.isFinite(x))) throw new Error("위치는 위도·경도를 함께 적습니다.");
    if (lat !== null && !validPoint(lat, lng)) throw new Error("위도는 -90~90, 경도는 -180~180 범위여야 합니다.");
    if (lat === null && !pnu && !jibun) throw fail("위치를 켜거나 지번을 적어 주세요.", [{ id: "jibun", msg: "위치를 켜거나 지번을 적어 주세요." }]);
    const observed = clean(input.observed);
    if (status !== "추가확인" && !observed) throw new Error("본 값을 적어 주세요.\n모르면 '모름'을 고르세요.");
    const memo = clean(input.memo);
    // 길이 상한: 가져온 파일의 아주 긴 글이 개인정보 검사(정규식)를 오래 붙잡지 않게 한다
    if (memo.length > 500 || observed.length > 200) throw new Error("메모는 500자, 본 값은 200자까지 적을 수 있습니다.");
    rejectPersonal(memo, observed);
    // 확인자(93팀 흡수: 아키플랜 '자격 기반 신뢰'). 소속·직위만 받는다. 이름·서명은 결재 문서에서 한다
    const checker = clean(input.checker);
    if (checker.length > 40) throw new Error("확인자는 소속·직위만 40자까지 적어 주세요.");
    rejectPersonal(checker);
    // 사진은 기록과 따로 저장하고 기록에는 id만 둔다. 얼굴·차량번호·소유자 정보가 없거나 가렸다는 확인 없이는 붙이지 않는다
    const photos = Array.isArray(input.photos) ? input.photos.map(clean).filter(Boolean) : [];
    // 사진별 SHA-256(FR-45). 현재·이전 사진으로 참조한 id만, 64자리 소문자 16진수만 남긴다. 이전에 남긴 값이 없으면 칸을 비운다.
    const shaIn = input.photo_sha256 && typeof input.photo_sha256 === "object" ? input.photo_sha256 : {};
    // 같은 자리 묶음(A4). site_id는 묶음 첫 기록의 id라 이전 기록을 고치지 않는다. 이전 기록 사진은 고른 것만 1쪽에 넣는다
    const site = clean(input.site_id);
    if (site && !ID_RE.test(site)) throw new Error("같은 자리 묶음 번호가 올바르지 않습니다.");
    const previous = clean(input.visit_previous_id);
    if (previous && (!site || !ID_RE.test(previous))) throw new Error("재방문 비교 기록 번호가 올바르지 않습니다.");
    const prevPhotos = site && Array.isArray(input.prev_photos) ? input.prev_photos.map(clean).filter((x) => ID_RE.test(x)) : [];
    const photoSha = Object.fromEntries([...new Set([...photos, ...prevPhotos])].filter((p) => SHA_RE.test(clean(shaIn[p]))).map((p) => [p, clean(shaIn[p])]));
    if (photos.length + prevPhotos.length > MAX_PHOTOS) throw new Error(`사진은 한 기록에 ${MAX_PHOTOS}장까지 붙일 수 있습니다.`);
    if (photos.length && input.photoSafe !== true) throw new Error("사진을 붙이기 전에 '얼굴·번호판을 가린 곳을 모두 확인했습니다'를 눌러 주세요.");
    // 현장 확인 항목: 대상 유형이 맞을 때 본 항목만 목록 순서로 남긴다. 사진은 이 기록에 붙인 사진만 가리킨다
    const checks = !Array.isArray(input.checks) ? [] : checksFor(target).map((c) => (input.checks || []).find((x) => x && clean(x.id) === c.id)).filter(Boolean).map((x) => {
      const m = clean(x.memo);
      if (m.length > CHECK_MEMO_MAX) throw new Error(`확인 항목 메모는 ${CHECK_MEMO_MAX}자까지 적을 수 있습니다.`);
      rejectPersonal(m);
      return { id: clean(x.id), memo: m || null, photo: photos.includes(clean(x.photo)) ? clean(x.photo) : null };
    });
    // 작성자가 고른 건물(N1). 건물 파일의 표제부 칸만 옮긴다(소유자 항목은 원천 파일에도 없다)
    const b = input.building, bs = (b && b.src) || {};
    if (b && b.mgm_bld_pk != null) {
      const pk = clean(b.mgm_bld_pk);
      if (pk.length > 22) throw new Error("건물 ID는 숫자 1~22자리만 지원합니다.");
      rejectPersonal(pk);
      if (typeof b.mgm_bld_pk === "string" && pk && buildingId(pk) === null) throw new Error("건물 ID는 숫자 1~22자리만 지원합니다.");
    }
    const building = b && /^\d{10}$/.test(clean(b.bjd10)) && (!clean(b.pnu) || /^\d{19}$/.test(clean(b.pnu))) ? {
      ...(buildingId(b.mgm_bld_pk) !== null ? { mgm_bld_pk: buildingId(b.mgm_bld_pk) } : {}),
      pnu: clean(b.pnu) || null, jibun: clean(b.jibun) || null, bjd10: clean(b.bjd10), bjd_name: clean(b.bjd_name), use_apr_day: isDay(clean(b.use_apr_day)) ? clean(b.use_apr_day).slice(0, 10) : null,
      main_use: clean(b.main_use) || null, structure: clean(b.structure) || null, floors: Number.isInteger(num(b.floors)) ? num(b.floors) : null, reference_date: isDay(clean(b.reference_date)) ? clean(b.reference_date).slice(0, 10) : null,
      src: { source_name: clean(bs.source_name), source_url: clean(bs.source_url), reference_date: isDay(clean(b.reference_date)) ? clean(b.reference_date).slice(0, 10) : "", retrieved_at: clean(bs.retrieved_at), license_type: clean(bs.license_type) || "미표시" },
    } : null;
    const accuracy = lat === null ? null : num(input.accuracy);
    if (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0)) throw new Error("GPS 정확도는 0 이상의 유한한 수로 적어 주세요.");
    // 손으로 옮긴 위치는 '보정됨'으로 남기고 기기가 처음 준 좌표를 함께 둔다(바꾼 이력을 지우지 않는다)
    const corrected = lat !== null && input.corrected === true;
    const g = input.gps || {};
    const glat = num(g.lat), glng = num(g.lng), gaccuracy = num(g.accuracy);
    if (corrected && ((glat !== null || glng !== null) && !validPoint(glat, glng))) throw new Error("원래 GPS 위도·경도의 범위를 확인해 주세요.");
    if (corrected && gaccuracy !== null && (!Number.isFinite(gaccuracy) || gaccuracy < 0)) throw new Error("원래 GPS 정확도는 0 이상의 유한한 수로 적어 주세요.");
    const dong = input.dong && /^\d{8}$/.test(clean(input.dong.code)) ? {
      code: clean(input.dong.code), name: clean(input.dong.name), sgName: clean(input.dong.sgName), sido: clean(input.dong.sido),
      nearby: Array.isArray(input.dong.nearby) ? input.dong.nearby.map(clean).filter(Boolean) : [],
      boundary: input.dong.boundary ? { name: clean(input.dong.boundary.name), year: num(input.dong.boundary.year), license: clean(input.dong.boundary.license) || null } : null,
    } : null;
    return {
      id: id || (root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() : String(now.getTime())),
      recorded_at: now.toISOString(), pnu: pnu || null, jibun: jibun || null, parcel: pnu || jibun ? null : NO_PARCEL,
      target, item: item || null, observed: observed || null, status, memo: memo || null, photos, lat, lng,
      // photo_sha256_source: 해시를 언제 계산했는지. '촬영 시'가 FR-45 원칙이고, 해시 없이 가져온 이전 기록만 '가져올 때 계산'
      photo_sha256: photoSha, photo_sha256_source: Object.keys(photoSha).length ? (input.photo_sha256_source === "가져올 때 계산" ? "가져올 때 계산" : "촬영 시") : null,
      accuracy_m: Number.isFinite(accuracy) ? accuracy : null, corrected,
      gps_original: corrected && validPoint(glat, glng) ? { lat: glat, lng: glng, accuracy_m: gaccuracy } : null,
      dong, indicators: lat !== null && dong && Array.isArray(input.indicators) ? input.indicators.slice(0, 8).map(cleanInd) : [],
      checks, check_items: checkIds(target).filter((x) => !Array.isArray(input.check_items) || input.check_items.includes(x)), building, checker: checker || null,
      facility: facilityRecord(input.facility), visit: visitRecord(input.visit), visit_previous_id: previous || null,
      site_id: site || null, site_prev: site && Array.isArray(input.site_prev) ? input.site_prev.map(clean).filter(isDay).sort() : [],
      site_radius_m: site && Number.isFinite(num(input.site_radius_m)) ? num(input.site_radius_m) : null, prev_photos: prevPhotos,
      // 기록할 때 쓴 자료 묶음(A3). 새 묶음을 받아도 이 기록의 숫자는 그대로다
      data_snapshot: input.snapshot && /^[0-9a-f]{64}$/.test(clean(input.snapshot.hash)) ? { hash: clean(input.snapshot.hash), generated_at: clean(input.snapshot.generated_at) || null } : null,
    };
  }

  function exportDoc(records, now) {
    return {
      kind: "현장 확인 기록(원장 셀 아님 — 사람이 검토해 확인 이력으로 올린다)", app_version: "0.3.0",
      exported_at: now.toISOString(), count: records.length, goal: GOAL,
      personal_data: "소유자·거주자 항목 미수집. 직접 붙인 사진은 기기에서 가림 확인. 가져온 사진의 가림·촬영 사실은 자동 검증하지 않으므로 공유·제출 전 다시 확인", records,
    };
  }

  // 자주 쓰는 한 줄(A2): 방금 쓴 것을 맨 앞에 두고, 8개를 넘기면 가장 오래 안 쓴 것부터 뺀다. 개인정보 꼴은 받지 않는다
  const PHRASES_MAX = 8;
  function rememberPhrase(list, text) {
    const t = clean(text).slice(0, 80);
    if (!t) return list || [];
    rejectPersonal(t);
    return [t, ...(list || []).filter((x) => x !== t)].slice(0, PHRASES_MAX);
  }

  // ── ZIP 가져오기(A4): 이 앱이 내보낸 ZIP(docgen.zipStore, 압축 없음: records.json + photos/<id>.jpg)만 받는다
  const LIMITS = { zip: 100 * 2 ** 20, json: 10 * 2 ** 20, photo: 8 * 2 ** 20, entries: 3000 };
  const NOT_OURS = "리뉴맵 현장 기록에서 내보낸 ZIP이 아닙니다.";
  const okName = (n) => n === "records.json" || /^photos\/[A-Za-z0-9_-]{1,64}\.jpg$/.test(n);
  function readZip(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 22) throw new Error(NOT_OURS);
    if (bytes.length > LIMITS.zip) throw new Error("파일이 너무 큽니다.\n100MB 이하만 가져올 수 있습니다.");
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), bad = () => new Error(NOT_OURS);
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw bad();
    const n = dv.getUint16(end + 10, true), cdOff = dv.getUint32(end + 16, true);
    if (n > LIMITS.entries || cdOff + dv.getUint32(end + 12, true) > end) throw bad();
    const files = new Map(), dec = new TextDecoder("utf-8", { fatal: true });
    for (let k = 0, p = cdOff; k < n; k++) {
      if (p + 46 > end || dv.getUint32(p, true) !== 0x02014b50) throw bad();
      const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true), nl = dv.getUint16(p + 28, true), off = dv.getUint32(p + 42, true);
      let name;
      try { name = dec.decode(bytes.subarray(p + 46, p + 46 + nl)); } catch (e) { throw bad(); }
      p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
      // 경로 탈출(../, 절대 경로)·모르는 파일은 이름만 보고 거절한다
      if (!okName(name)) throw new Error("ZIP 안에 받을 수 없는 파일 이름이 있습니다.");
      if (method !== 0 || size !== usize || files.has(name)) throw bad();
      if (size > (name === "records.json" ? LIMITS.json : LIMITS.photo)) throw new Error("ZIP 안의 파일이 너무 큽니다.");
      if (off + 30 > cdOff || dv.getUint32(off, true) !== 0x04034b50) throw bad();
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      if (start + size > cdOff) throw bad();
      files.set(name, bytes.subarray(start, start + size));
    }
    return files;
  }
  // Chrome 155 캔버스에서 확인한 고정 sRGB·Display P3 ICC 세그먼트(마커·길이·ICC_PROFILE 식별자·1/1 청크 번호 포함).
  // 사용자 문자가 들어갈 수 있는 임의 ICC는 허용하지 않는다. 표준 색상 이름과 Google Inc. 2016 저작권만 담겼다.
  const CANVAS_ICC = new Set(["f47e7d60d3b19f2dd03dd94389d6a19b9b6b06b0524aa2304e7e481e935fddb1", "b1bb5929e6315bac561412ac6ad3bb0826717636d77af81c327d98e6edfd8e51"]);
  // 해시는 가림이나 EXIF 제거의 증거가 아니다. 바이트를 바꾸지 않고 메타데이터·필수 구조만 검사하며, 가져오기 화면에서 실제 디코딩도 확인한다.
  function checkPhoto(b, expectedHash) {
    const fail = (message) => Object.assign(new Error(message), { code: "FIELD_PHOTO" });
    const bad = () => fail("사진이 없거나 JPEG가 손상됐습니다. 원본 ZIP을 보존하고 사진을 확인해 주세요.");
    const metadata = () => fail("사진에 허용하지 않는 메타데이터가 있습니다. 원본 ZIP을 보존하고 현장 기록에서 사진을 다시 골라 가린 뒤 저장해 주세요.");
    if (!(b instanceof Uint8Array) || b.length < 4 || b.length > LIMITS.photo || b[0] !== 0xff || b[1] !== 0xd8) throw bad();
    let p = 2, frame = false, scan = false, entropy = false, profile = false;
    while (p < b.length) {
      if (entropy) {
        while (p < b.length && b[p] !== 0xff) p++;
        if (p === b.length) throw bad();
      } else if (b[p] !== 0xff) throw bad();
      while (p < b.length && b[p] === 0xff) p++;
      if (p === b.length) throw bad();
      const marker = b[p++];
      if (entropy && (marker === 0 || marker >= 0xd0 && marker <= 0xd7)) continue;
      entropy = false;
      if (marker === 0xd9) {
        if (!frame || !scan || p !== b.length) throw bad();
        if (expectedHash && sha256Hex(b) !== expectedHash) throw fail("사진 해시가 기록과 다릅니다. 백업을 중단했습니다. 원본 사진·ZIP을 보존하고 확인해 주세요.");
        return;
      }
      if (marker === 0 || marker === 0xd8 || marker >= 0xd0 && marker <= 0xd7 || p + 2 > b.length) throw bad();
      const length = b[p] * 256 + b[p + 1], start = p + 2, end = p + length;
      if (length < 2 || end > b.length) throw bad();
      if (marker >= 0xe0 && marker <= 0xef || marker === 0xfe) {
        // 축소 이미지 없는 JFIF와 위의 고정 색상 프로파일 한 개만 허용한다. EXIF·XMP·IPTC·주석은 받지 않는다.
        if (marker === 0xe2 && !profile && CANVAS_ICC.has(sha256Hex(b.subarray(p - 2, end)))) profile = true;
        else if (marker !== 0xe0 || length !== 16 || ![74, 70, 73, 70, 0].every((v, i) => b[start + i] === v) || b[end - 2] || b[end - 1]) throw metadata();
      } else if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        if (frame || length < 11 || length !== 8 + b[start + 5] * 3 || !b[start + 5] || !(b[start + 1] || b[start + 2]) || !(b[start + 3] || b[start + 4])) throw bad();
        frame = true;
      } else if (marker === 0xda) {
        if (!frame || length < 8 || length !== 6 + b[start] * 2 || !b[start]) throw bad();
        scan = true; entropy = true;
      } else if (![0xc4, 0xdb, 0xdd].includes(marker)) throw bad();
      p = end;
    }
    throw bad();
  }
  // 기록마다 makeRecord로 다시 검사한다(개인정보 꼴·형식이 틀리면 그 기록만 건너뛴다). 가져온 기록에는 '가져옴' 표시를 붙인다
  // checked(선택): 부른 쪽이 이미 checkPhoto로 검사한 사진 {id → 기록의 해시 또는 null}. 백업 직후 되돌려 보기(app.js buildZip)가 사진을 두 번 해시하지 않게 한다
  function parseImport(bytes, now, checked) {
    const seen = (id) => !!checked && checked.has(id);
    const files = readZip(bytes), j = files.get("records.json");
    if (!j) throw new Error(NOT_OURS);
    let doc;
    try { doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(j)); } catch (e) { throw new Error(NOT_OURS); }
    if (!doc || !/^현장 확인 기록/.test(String(doc.kind)) || !Array.isArray(doc.records)) throw new Error(NOT_OURS);
    const records = [], photos = new Map();
    let skipped = 0, photoRejected = 0;
    for (const r of doc.records) {
      try {
        if (!r || !ID_RE.test(String(r.id)) || !isDay(String(r.recorded_at))) throw new Error("형식");
        const own = Array.isArray(r.photos) ? r.photos.map(String) : [], previous = Array.isArray(r.prev_photos) ? r.prev_photos.map(String) : [];
        const got = (id) => files.get(`photos/${id}.jpg`);
        for (const id of new Set([...own, ...previous])) if (!seen(id)) checkPhoto(got(id));
        // 사진 무결성(FR-45, 2026-11-01): 기록에 촬영 시 해시가 있으면 ZIP 안 사진을 다시 해시해 대조하고, 다르면 그 기록을 받지 않는다
        // (사진이 바뀌었거나 다른 사진으로 바꿔치기됨). 해시가 없는 이전 기록은 받되 '가져올 때 계산'으로 표시한다
        const shaIn = r.photo_sha256 && typeof r.photo_sha256 === "object" ? r.photo_sha256 : {}, sha = {};
        for (const id of own) {
          const h = seen(id) && checked.get(id) ? checked.get(id) : sha256Hex(got(id)), rec0 = String(shaIn[id] || "");
          if (rec0 && rec0 !== h) throw new Error("사진 해시 다름");
          sha[id] = h;
        }
        // 이전 사진의 기존 해시도 대조한다. 없던 해시는 지금 만들어 촬영 당시 값처럼 저장하지 않는다.
        for (const id of previous) if (shaIn[id]) { if (!(seen(id) && checked.get(id) === String(shaIn[id]))) checkPhoto(got(id), String(shaIn[id])); sha[id] = String(shaIn[id]); }
        const referenced = [...new Set([...own, ...previous])];
        const shaSource = referenced.length && referenced.every((id) => SHA_RE.test(String(shaIn[id] || ""))) && r.photo_sha256_source !== "가져올 때 계산" ? "촬영 시" : "가져올 때 계산";
        const g = r.gps_original || {};
        const rec = makeRecord({ pnu: r.pnu, jibun: r.jibun, target: r.target, item: r.item, observed: r.observed, status: r.status, memo: r.memo,
          photos: own, photo_sha256: sha, photo_sha256_source: shaSource, photoSafe: true, lat: r.lat, lng: r.lng, accuracy: r.accuracy_m, corrected: r.corrected === true, gps: { lat: g.lat, lng: g.lng, accuracy: g.accuracy_m },
          dong: r.dong, indicators: r.indicators, site_id: r.site_id, site_prev: r.site_prev, site_radius_m: r.site_radius_m,
          prev_photos: previous, snapshot: r.data_snapshot, checks: r.checks, check_items: offeredIds(r), building: r.building, checker: r.checker,
          facility: r.facility, visit: r.visit, visit_previous_id: r.visit_previous_id }, new Date(r.recorded_at), String(r.id));
        rec.imported = true; rec.imported_at = now.toISOString();
        for (const id of [...rec.photos, ...rec.prev_photos]) photos.set(id, got(id));
        records.push(rec);
      } catch (e) { skipped++; if (e.code === "FIELD_PHOTO") photoRejected++; }
    }
    return { records, photos, skipped, photoRejected };
  }

  // ── GIS 내보내기(N2): 기록 한 건 = 점 하나. 좌표는 WGS84(EPSG:4326) 그대로 둔다. 사진은 빼고 ZIP 안 파일 이름만 적는다
  const checkLabel = (id) => (CHECKS.find((c) => c.id === id) || { label: id }).label;
  const photoFile = (id) => `photos/${id}.jpg`;
  const GIS_FIELDS = [
    ["id", "기록 번호", (r) => r.id],
    ["recorded", "기록 시각(UTC, ISO 8601)", (r) => r.recorded_at],
    ["target", "무엇을 봤나(대상 유형)", (r) => r.target],
    ["memo", "한 줄 메모", (r) => r.memo],
    ["status", "자료와 비교(확인·충돌·추가확인. 판정 아님)", (r) => r.status],
    ["item", "대조 항목", (r) => r.item],
    ["observed", "본 값", (r) => r.observed],
    ["acc_m", "위치 오차(m, 기기 값)", (r) => r.accuracy_m],
    ["corrected", "작성자가 위치를 옮겼는지(true·false)", (r) => !!r.corrected],
    ["adm_code", "행정동 코드(SGIS 8자리)", (r) => r.dong && r.dong.code],
    ["adm_name", "행정동 이름", (r) => r.dong && r.dong.name],
    ["sgg_name", "시군구 이름", (r) => r.dong && r.dong.sgName],
    ["pnu", "필지 번호(PNU 19자리)", (r) => r.pnu],
    ["jibun", "지번", (r) => r.jibun],
    ["bjd_code", "법정동 코드(10자리, 행정동에서 근사해 작성자가 고른 건물의 것)", (r) => r.building && r.building.bjd10],
    ["bld_apr", "사용승인일(건축물대장 표제부)", (r) => r.building && r.building.use_apr_day],
    ["bld_use", "주용도(건축물대장)", (r) => r.building && r.building.main_use],
    ["bld_struct", "구조(건축물대장)", (r) => r.building && r.building.structure],
    ["bld_floors", "지상층수(건축물대장)", (r) => r.building && r.building.floors],
    ["bld_ref", "건축물대장 기준일", (r) => r.building && r.building.reference_date],
    ["bld_src", "건축물대장 출처", (r) => r.building && r.building.src.source_name],
    ["bld_lic", "건축물대장 이용조건", (r) => r.building && r.building.src.license_type],
    ["checks", "현장 확인 항목(판정 아님). '항목: 메모 [사진 파일]'을 ' | '로 구분", (r) => (r.checks || []).map((c) => `${checkLabel(c.id)}: ${c.memo || "메모 없음"}${c.photo ? ` [${photoFile(c.photo)}]` : ""}`).join(" | ")],
    ["checker", "확인자(소속·직위)", (r) => r.checker],
    ["photos", "사진 파일 이름(함께 내보낸 ZIP 안). ' | '로 구분", (r) => (r.photos || []).map(photoFile).join(" | ")],
    ["site_id", "같은 지점 묶음 번호", (r) => r.site_id],
    ["visit_prev", "재방문 비교 대상으로 선택한 기록 번호", (r) => r.visit_previous_id],
    ...[...FACILITY_FIELDS, ["source_date", "안내자료 확인일"], ["observed_state", "방문 당시 상태"]].map(([k, label]) => ["fac_" + k, label, (r) => r.facility && r.facility[k]]),
    ...[...VISIT_FIELDS, ["date", "관찰 날짜(한국시간)"], ["start", "시작 시각(한국시간)"], ["end", "종료 시각(한국시간)"], ["weather", "날씨"], ["passages", "관찰 중 통행 횟수(동일인 중복 가능)"], ["staying", "관찰 종료 시 머무는 인원"]].map(([k, label]) => ["visit_" + k, label, (r) => r.visit && r.visit[k]]),
  ];
  const gisProps = (r) => Object.fromEntries(GIS_FIELDS.map(([k, , f]) => { const v = f(r); return [k, v === undefined || v === "" ? null : v]; }));
  function toGeoJSON(records, now) {
    return {
      type: "FeatureCollection", name: "renewmap_field",
      description: "리뉴맵 현장 확인 기록. 좌표계 WGS84(EPSG:4326, 경도·위도 순). 판정이 아니다. 위치가 없는 기록은 geometry가 null이다. 사진은 넣지 않고 파일 이름만 적었다",
      exported_at: now.toISOString(), fields: Object.fromEntries(GIS_FIELDS.map(([k, d]) => [k, d])),
      features: (records || []).map((r) => ({ type: "Feature", id: r.id, geometry: validPoint(r.lat, r.lng) ? { type: "Point", coordinates: [r.lng, r.lat] } : null, properties: gisProps(r) })),
    };
  }
  // 엑셀에서 수식으로 읽히는 글(앞 공백·BOM 뒤 =, +, -, @, 탭, CR)은 앞에 '를 붙이되 '-2.81' 같은 순수 숫자는 둔다(candidates.js와 같은 규칙). 쉼표·따옴표·줄바꿈이 있으면 따옴표로 감싼다
  const csvCell = (v) => {
    if (v === null || v === undefined) return "";
    let s = String(v);
    if (typeof v === "string" && !/^-?\d+(?:\.\d+)?$/.test(s.trim()) && /^[\s﻿]*[=+@\t\r-]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // CSV(UTF-8 BOM): 엑셀에서 한글이 깨지지 않게 BOM을 붙인다. 줄 끝은 CRLF
  function toCSV(records) {
    const head = ["lng", "lat", ...GIS_FIELDS.map(([k]) => k)];
    const rows = (records || []).map((r) => { const p = gisProps(r); return [validPoint(r.lat, r.lng) ? r.lng : null, validPoint(r.lat, r.lng) ? r.lat : null, ...GIS_FIELDS.map(([k]) => p[k])].map(csvCell).join(","); });
    return "﻿" + [head.join(","), ...rows].join("\r\n") + "\r\n";
  }

  // ── 기록 요약(현장·보관함 v4 공통): 개수만 센다. 대상 막대는 고정 목록 순서(많은 순 아님), 순위·점수 없음
  const pad2 = (n) => String(n).padStart(2, "0");
  // 기기 시간대 날짜. docgen.localDate와 같지만 twin.html은 docgen 없이 이 파일만 싣는다
  const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  function stats(records, now) {
    const list = (records || []).filter((r) => r && r.recorded_at), today = dayKey(now);
    const byStatus = Object.fromEntries(STATUSES.map((k) => [k, list.filter((r) => r.status === k).length]));
    const known = TARGETS.map((t) => [t, list.filter((r) => r.target === t).length]), other = list.filter((r) => !TARGETS.includes(r.target)).length;
    const byTarget = [...known.filter(([, n]) => n), ...(other ? [["그 밖", other]] : [])];
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(now); d.setDate(d.getDate() - (6 - i)); const k = dayKey(d); return { day: `${d.getMonth() + 1}.${d.getDate()}`, n: list.filter((r) => dayKey(new Date(r.recorded_at)) === k).length }; });
    return { total: list.length, today: list.filter((r) => dayKey(new Date(r.recorded_at)) === today).length, photos: list.reduce((a, r) => a + (r.photos || []).length, 0), byStatus, byTarget, days };
  }
  // 홑따옴표도 바꾼다(2026-11-01 리뷰, SW 개발보안 가이드 XSS 항목). 지금은 큰따옴표 속성에만 쓰지만 홑따옴표 속성에 쓰면 빠져나갈 수 있었다.
  // 사이트의 다른 esc()와 같은 다섯 글자를 바꾼다
  const escH = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ST_CLS = { 확인: "g", 충돌: "r", 추가확인: "y" };
  // tiles: [[라벨, 숫자]]를 앞에 더 붙인다(보관함의 받은 문서 수)
  function statsHTML(st, tiles) {
    const tl = [...(tiles || []), ["오늘", st.today], ["전체 기록", st.total], ["사진", st.photos]];
    const tilesH = `<ul class="v4-tiles">${tl.map(([k, n]) => `<li><span>${escH(k)}</span><b>${n}</b></li>`).join("")}</ul>`;
    if (!st.total) return tilesH;
    const R = 42, C = 2 * Math.PI * R; let off = 0;
    const arcs = STATUSES.filter((k) => st.byStatus[k]).map((k) => { const len = st.byStatus[k] / st.total * C, a = `<circle class="dn-${ST_CLS[k]}" r="${R}" cx="60" cy="60" stroke-dasharray="${Math.max(0, len - 1.5).toFixed(2)} ${(C - len + 1.5).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`; off += len; return a; }).join("");
    const donut = `<div class="v4-donut"><svg class="dn" viewBox="0 0 120 120" aria-hidden="true"><g transform="rotate(-90 60 60)">${arcs}</g><text x="60" y="62" class="dn-n">${st.total}</text><text x="60" y="80" class="dn-k">기록</text></svg>` +
      `<ul class="gl-n">${STATUSES.map((k) => `<li><b class="gl-sw sw-${ST_CLS[k]}" aria-hidden="true"></b>${escH(STATUS_LABEL[k])} <b>${st.byStatus[k]}</b></li>`).join("")}</ul></div>`;
    const max = Math.max(1, ...st.byTarget.map(([, n]) => n));
    const bars = `<div class="v4-bars" role="img" aria-label="대상별 기록 수(목록 순서, 순위 아님): ${escH(st.byTarget.map(([t, n]) => `${t} ${n}건`).join(", "))}">${st.byTarget.map(([t, n]) => `<div><span>${escH(t)}</span><svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect class="v4-track" width="100" height="10" rx="3"/><rect class="v4-fill" width="${(n / max * 100).toFixed(1)}" height="10" rx="3"/></svg><b>${n}</b></div>`).join("")}</div>`;
    const dmax = Math.max(1, ...st.days.map((d) => d.n));
    const cols = `<figure class="v4-days"><svg viewBox="0 0 140 52" role="img" aria-label="최근 7일 기록 수: ${escH(st.days.map((d) => `${d.day} ${d.n}건`).join(", "))}">${st.days.map((d, i) => { const h = d.n ? Math.max(3, d.n / dmax * 36) : 1; return `<rect class="${i === 6 ? "v4-col is-today" : "v4-col"}" x="${4 + i * 19.5}" y="${(40 - h).toFixed(1)}" width="13" height="${h.toFixed(1)}" rx="2"/><text x="${10.5 + i * 19.5}" y="50">${escH(d.day.split(".")[1])}</text>`; }).join("")}</svg><figcaption>최근 7일 기록 수(${escH(st.days[0].day)}~${escH(st.days[6].day)})</figcaption></figure>`;
    return tilesH + `<div class="v4-charts">${donut}${cols}</div>${bars}`;
  }

  // ── 학습 고리 1단계(docs/research/learning_loop_audit_2026-10-28.md): 1쪽 결과 기록. 닫힌 목록만, 자유 서술 없음 ──
  // 결재 결과 5단계(ODK Central 상태와 같은 뜻). 값은 내보내기·서버 검사(learning/outcomes.py)와 같다
  const OUTCOME_STATUS = [["received", "접수"], ["hasIssues", "문제 있음"], ["edited", "고쳐서 씀"], ["approved", "채택"], ["rejected", "반려"]];
  const REASON_CODES = [["기준값_다름", "기준값이 다름"], ["대상_누락", "빠진 대상이 있음"], ["출처_불충분", "출처가 부족함"], ["서식", "서식이 안 맞음"], ["판단_범위_밖", "리뉴맵이 다룰 일이 아님"], ["기타", "기타"]];
  const NEEDS_REASON = ["hasIssues", "edited", "rejected"];
  const docKind = (name) => (/사진대지/.test(name || "") ? "photo_sheet" : /해명서/.test(name || "") ? "explainer" : /입안요건/.test(name || "") ? "redev_review" : "field_evidence");
  // 보관함 문서 하나의 결과(문서에 붙여 기기에만 저장). 모르는 값은 버린다
  function setOutcome(doc, status, reasons, consent, now) {
    const st = OUTCOME_STATUS.some(([k]) => k === status) ? status : null;
    const rs = NEEDS_REASON.includes(st) ? [...new Set((reasons || []).filter((r) => REASON_CODES.some(([k]) => k === r)))] : [];
    return { ...doc, outcome: st ? { status: st, reasons: rs, consent: consent === true, updated_at: now.toISOString() } : null };
  }
  // 내보내기 한 줄(doc_outcome). 문서 본문·좌표·기록 ID·기기 ID는 넣지 않는다. 시·군·구(5자리)와 시 단위 시각까지만
  function outcomeRecord(doc, rec) {
    const o = doc && doc.outcome;
    if (!o || !o.consent || !o.status) return null;
    return { doc_id: String(doc.id), kind: docKind(doc.name), status: o.status, reason_codes: o.reasons || [],
      rule_versions: [...new Set(((rec && rec.indicators) || []).map((i) => i.rule_version).filter(Boolean))].sort(),
      template_version: doc.template_version || null, variant_id: "default", pscore: 1,
      sgg_code: rec && rec.dong && /^\d{8}$/.test(rec.dong.code) ? rec.dong.code.slice(0, 5) : null,
      made_hour: String(doc.created_at || "").slice(0, 13) || null, consent_learning: true,
      ...(Array.isArray(doc.block_edits) && doc.block_edits.length ? { blocks: doc.block_edits.map((b) => ({ block_id: b.block_id, auto: b.auto, edit_ratio: b.edit_ratio })) } : {}) };
  }
  // ── 학습 고리 4단계: 1쪽 블록 표식과 고친 한글 파일 비교. 원문은 기기에만, 내보내는 것은 블록 ID·고친 비율뿐 ──
  const blockText = (b) => [b.text || "", ...((b.rows || []).map((r) => r.join(" ")))].join(" ").replace(/\[\d+\]/g, "").replace(/\s+/g, " ").trim();
  // 블록 ID는 순서와 종류로 정한다(같은 문서를 다시 만들면 같은 ID). 모든 블록은 자동 산출(auto)이다
  const blockSnapshot = (doc) => ((doc && doc.blocks) || []).map((b, i) => ({ block_id: `${i}:${b.kind}`, auto: true, text: blockText(b) })).filter((b) => b.text);
  const bigrams = (s) => { const t = String(s).replace(/\s+/g, ""), m = new Map(); for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  function dice(a, b) {
    const A = bigrams(a), B = bigrams(b); let both = 0, na = 0, nb = 0;
    for (const v of A.values()) na += v; for (const v of B.values()) nb += v;
    for (const [g, v] of A) both += Math.min(v, B.get(g) || 0);
    return na + nb ? (2 * both) / (na + nb) : 1;
  }
  // 고친 본문(줄 단위)에서 블록마다 가장 닮은 구간(1~3줄)을 찾아 고친 비율 = 1 − 닮음. 0이면 그대로, 1이면 완전히 바뀜·삭제
  function blockEdits(blocks, editedText) {
    const lines = String(editedText || "").split(/\n+/).map((l) => l.replace(/\[\d+\]/g, "").trim()).filter(Boolean), wins = [];
    for (let i = 0; i < lines.length; i++) for (let k = 1; k <= 3 && i + k <= lines.length; k++) wins.push(lines.slice(i, i + k).join(" "));
    return (blocks || []).map((b) => ({ block_id: b.block_id, auto: b.auto !== false, edit_ratio: Math.round((1 - Math.max(0, ...wins.map((w) => dice(b.text, w)))) * 1000) / 1000 }));
  }
  // 한글(HWPX) 파일의 본문 글자. ZIP 중앙 목록에서 Contents/section*.xml만 읽는다(저장·deflate). 문단마다 줄바꿈
  async function hwpxText(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(u.buffer, u.byteOffset, u.byteLength), dec = new TextDecoder();
    let e = u.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("한글(HWPX) 파일이 아닙니다.");
    let p = dv.getUint32(e + 16, true); const out = [];
    for (let n = dv.getUint16(e + 10, true); n > 0 && dv.getUint32(p, true) === 0x02014b50; n--) {
      const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
      const name = dec.decode(u.subarray(p + 46, p + 46 + nl));
      if (/^Contents\/section\d+\.xml$/.test(name)) {
        const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true), data = u.subarray(start, start + size);
        const xml = method === 0 ? dec.decode(data) : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
        out.push(xml.replace(/<hp:(footer|header)\b[\s\S]*?<\/hp:\1>/g, "").replace(/<\/hp:p>/g, "\n").replace(/<hp:tab[^>]*\/>/g, " ").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
      }
      p += 46 + nl + xl + cl;
    }
    return out.join("\n");
  }
  // 채택 여부는 이용자의 자가 기록이다. 승인자·결정일·기관 승인 증거를 만들어 넣지 않는다.
  function exemplarOf(doc, rec, approvedBy, now) {
    if (!doc || !doc.outcome || doc.outcome.status !== "approved") throw new Error("'채택'으로 기록한 문서만 자가 기록으로 내보낼 수 있습니다.");
    const text = doc.edited_text || (doc.blocks || []).map((b) => b.text).join("\n");
    if (!text) throw new Error("문서 본문 기록이 없어 자가 기록을 만들 수 없습니다.");
    const pii = personalKinds(`${text}\n${approvedBy || ""}`);
    if (pii.length) throw new Error(`개인정보로 보이는 글(${pii.join(", ")})이 있어 만들지 않았습니다.`);
    return { schema: "renewmap-adoption-feedback-v1", verification_status: "self_reported",
      reported_by: String(approvedBy || "").trim().slice(0, 40) || null, exported_on: dayKey(now),
      emd: rec && rec.dong && /^\d{8}$/.test(rec.dong.code) ? rec.dong.code : null,
      note: "이용자의 채택 자가 기록이며 기관 승인·검토자 신원은 확인하지 않음", kind: docKind(doc.name), text };
  }
  // 동의한 결과만 JSONL로. 반환 {text, n}
  function outcomesJSONL(docs, recs) {
    const byId = new Map((recs || []).map((r) => [r.id, r]));
    const lines = (docs || []).map((d) => outcomeRecord(d, byId.get(d.record_id))).filter(Boolean).map((x) => JSON.stringify(x));
    return { text: lines.length ? lines.join("\n") + "\n" : "", n: lines.length };
  }

  const api = { checkPhoto, buildingId, FACILITY_FIELDS, FACILITY_STATES, VISIT_FIELDS, WEATHER, sha256Hex, blockSnapshot, blockEdits, hwpxText, exemplarOf, dice, OUTCOME_STATUS, REASON_CODES, NEEDS_REASON, docKind, setOutcome, outcomeRecord, outcomesJSONL, stats, statsHTML, CHECKS, CHECK_TARGETS, checksFor, offeredIds, CHECK_MEMO_MAX, GIS_FIELDS, toGeoJSON, toCSV, STATUSES, STATUS_LABEL, ITEMS, TARGETS, NO_PARCEL, GOAL, MAX_PHOTOS, PII_PATTERNS, personalKinds, makeRecord, exportDoc, PHRASES_MAX, rememberPhrase, LIMITS, readZip, parseImport };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.FieldRecord = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
