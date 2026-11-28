// 음식점 상권 변화 유형 화면. 정적 파일(data/shop_change_busan.json, 있으면 data/shop_change_gyeongnam.json)만 받고 표는 이 기기에서 만든다.
// 2026-11-16 우지예: 양산·거제를 더했다. 고르는 칸을 '부산광역시'·'경상남도' 묶음으로 나누고, 경남을 고르면 그 시 평균과 견준 표를 보인다.
// 경남 파일을 못 받으면 부산만 보인다(부산 화면은 예전과 같다)
(function () {
  "use strict";
  const S = window.RenewShop;
  const $ = (id) => document.getElementById(id);
  const say = (text, err) => { $("msg").textContent = text; $("msg").className = err ? "msg err" : "msg"; };
  const n = (x) => (x === null || x === undefined ? "" : Number(x).toLocaleString("ko-KR"));
  const docs = { busan: null, gn: null };
  let last = null;
  const docOf = (key) => docs[key.split(":")[0]];

  function draw(key) {
    const doc = docOf(key), gu = key.split(":")[1];
    const rows = S.rowsFor(doc, gu);
    const gn = !!doc.kinds.general.city_avg;
    last = { doc, gu, rows };
    $("outTitle").textContent = `${gu} ${gn ? "법정동·읍면" : "법정동"} ${n(rows.length)}곳`;
    const avg = S.avgName(doc, gu);
    $("outBase").textContent = `인허가 기준일 ${doc.ref_date} · 유형을 내는 표본 기준은 운영·폐업 각 ${doc.min_n}곳 이상 · ${avg}(일반음식점) 운영 ${S.avgOf(doc, "general", gu).open_avg_m}개월, 폐업 ${S.avgOf(doc, "general", gu).closed_avg_m}개월 · ${avg}(휴게음식점) 운영 ${S.avgOf(doc, "rest", gu).open_avg_m}개월, 폐업 ${S.avgOf(doc, "rest", gu).closed_avg_m}개월`
      + (gn ? " · 읍·면은 리를 나누지 않고 읍·면 전체를 한 줄로 셉니다" : "");
    $("dongHead").textContent = gn ? "법정동·읍면" : "법정동";
    $("src").textContent = `출처: ${doc.source} · ${doc.license} · 방법: ${doc.method}` + (doc.differs_from_busan ? ` · 부산과 다른 점: ${doc.differs_from_busan}` : "");
    $("sampleView").value = "all";
    $("benchPick").value = "";
    drawRows();
    $("out").hidden = false;
    $("csv").disabled = false;
    say("");
  }

  function drawRows() {
    if (!last) return;
    const { doc, rows } = last, scope = $("sampleView").value;
    const visible = scope === "all" ? rows : rows.filter((o) => scope === "missing"
      ? S.KINDS.some((k) => !o[k])
      : S.sampleGap(o[scope], doc.min_n));
    $("sampleCount").textContent = `전체 ${n(rows.length)}곳 중 ${n(visible.length)}곳 표시${visible.length ? "" : " · 선택한 조건에 해당하는 곳이 없습니다."}`;
    const picker = $("benchPick"), selected = picker.value;
    picker.replaceChildren(new Option("동·읍·면 고르기", ""), ...visible.map((o) => new Option(S.dongText(o), o.dong)));
    picker.disabled = !visible.length;
    if (visible.some((o) => o.dong === selected)) picker.value = selected;
    drawBench();
    $("rows").replaceChildren(...visible.map((o) => {
      const tr = document.createElement("tr");
      const td = (t) => { const c = document.createElement("td"); c.textContent = t ?? ""; return c; };
      tr.append(td(S.dongText(o)));
      for (const k of S.KINDS) {
        const r = o[k];
        tr.append(td(S.typeText(r, doc.min_n)), td(r ? `${n(r.n_open)}곳 · ${r.open_avg_m ?? "-"}개월` : ""), td(r ? `${n(r.n_closed)}곳 · ${r.closed_avg_m ?? "-"}개월` : ""));
      }
      return tr;
    }));
  }

  function drawBench() {
    if (!last) return;
    const { doc, gu, rows } = last, chosen = rows.find((o) => o.dong === $("benchPick").value);
    $("benchDetail").hidden = !chosen;
    if (!chosen) return;
    const standard = S.avgName(doc, gu);
    $("benchTitle").textContent = `${S.dongText(chosen)}의 영업기간과 ${standard}`;
    const months = (value) => Number.isFinite(value) ? `${n(value)}개월` : "자료 없음";
    $("benchRows").replaceChildren(...S.KINDS.map((kind) => {
      const group = document.createElement("div"), h = document.createElement("h4"), list = document.createElement("ul");
      const row = chosen[kind], avg = S.avgOf(doc, kind, gu);
      group.dataset.kind = kind;
      h.textContent = `${doc.kinds[kind].name} · ${S.typeText(row, doc.min_n)}`;
      list.className = "facts";
      for (const [phase, label] of [["open", "운영"], ["closed", `최근 ${doc.years}년 폐업`]]) {
        const m = `${phase}_avg_m`, count = row?.[`n_${phase}`], item = document.createElement("li");
        const local = Number.isInteger(count) ? `${months(row[m])}(${n(count)}곳)` : months(row?.[m]);
        item.textContent = `${label} · ${S.dongText(chosen)} ${local} · ${standard} ${months(avg[m])}`;
        const diff = S.monthDifference(row, avg, doc.min_n, phase);
        if (diff !== null) {
          const note = document.createElement("b");
          note.textContent = diff === 0 ? " · 평균과 같음" : ` · ${n(Math.abs(diff))}개월 ${diff > 0 ? "김" : "짧음"}`;
          item.append(note);
        }
        list.append(item);
      }
      group.append(h, list);
      return group;
    }));
  }

  function group(label, key, doc, pick) {
    const g = document.createElement("optgroup");
    g.label = label;
    g.append(...S.gus(doc).map((name) => { const o = new Option(name, `${key}:${name}`); o.selected = name === pick; return o; }));
    return g;
  }

  const get = (f) => fetch(`../data/${f}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  get("shop_change_busan.json").then((d) => {
    docs.busan = d;
    const list = S.gus(d), pick = list.includes("중구") ? "중구" : list[0];
    $("gu").replaceChildren(group("부산광역시", "busan", d, pick));
    say("");
    return get("shop_change_gyeongnam.json").then((g) => { docs.gn = g; $("gu").append(group("경상남도", "gn", g, null)); }).catch(() => {});
  }).catch(() => say("상권 자료를 불러오지 못했습니다.\n인터넷 연결을 확인해 주세요.", true));

  $("f").addEventListener("submit", (e) => { e.preventDefault(); if (docs.busan) draw($("gu").value); });
  $("gu").addEventListener("change", () => {
    last = null;
    $("out").hidden = true;
    $("csv").disabled = true;
    $("src").textContent = "출처와 방법은 표를 연 뒤 여기에 적습니다.";
    say("선택한 지역의 자료를 보려면 표 보기를 눌러 주세요.");
  });
  $("sampleView").addEventListener("change", drawRows);
  $("benchPick").addEventListener("change", drawBench);
  $("csv").addEventListener("click", () => {
    if (!last) return;
    RenewSave.saveFile(`${last.gu}_음식점_상권변화유형_${last.doc.ref_date}.csv`, [S.toCSV(last.doc, last.gu, last.rows)], "text/csv;charset=utf-8");
  });
})();
