(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./record.js"));
  else root.RenewLivability = factory(root.FieldRecord);
})(typeof window === "undefined" ? this : window, function (record) {
  "use strict";
  const labels = Object.freeze({
    walk: "보행 단절·보차 미분리", toilet: "공중화장실", care: "돌봄시설", space: "주민공간",
  });
  const phases = { check: "현장 확인", action: "조치", recheck: "재확인" };
  const outcomes = { usable: "통행·이용 가능", issue: "불편이 있음", unknown: "확인 어려움" };
  const slotNames = ["weekday-evening", "sat", "sun"];
  const sourceUrl = (url) => typeof url === "string" && /^https:\/\/[^/\s]+\//.test(url);
  const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  const handoffType = "renewmap-livability-handoff-v1";
  // 사진이 없는 업무 메모 전용 파일이다. 큰 일반 JSON은 읽기 전에 걸러낸다.
  const handoffLimit = 2 * 1024 * 1024;

  function isDay(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const time = Date.parse(value + "T00:00:00Z");
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  }

  function validSites(payload) {
    if (!payload || !Array.isArray(payload.sites)) throw new Error("공개 장소 자료 형식을 확인해 주세요.");
    const ids = new Set();
    for (const s of payload.sites) {
      const coordinates = s?.lat === null && s?.lng === null ||
        Number.isFinite(s?.lat) && Number.isFinite(s?.lng) && s.lat >= 34.9 && s.lat <= 35.5 && s.lng >= 128.6 && s.lng <= 129.4;
      const fields = ["name", "district", "address", "reference"];
      if (!s || typeof s.id !== "string" || !/^[a-z0-9-]{1,80}$/.test(s.id) || ids.has(s.id) || !Object.hasOwn(labels, s.category) ||
          fields.some((key) => typeof s[key] !== "string" || !s[key].trim()) || !coordinates ||
          !Array.isArray(s.slots) || s.slots.some((slot) => !slotNames.includes(slot)) ||
          (s.slots.length && !s.hours) ||
          !s.source?.agency || !s.source?.title || !s.source?.dateKind ||
          !sourceUrl(s.source.url) || !isDay(s.source.date) ||
          (s.accessSource && (!sourceUrl(s.accessSource.url) || !isDay(s.accessSource.date))) ||
          (s.positionSource && !sourceUrl(s.positionSource.url)) ||
          (s.relatedSources || []).some((source) => !sourceUrl(source.url))) {
        throw new Error("공개 장소의 위치·운영 조건·출처를 확인해 주세요.");
      }
      ids.add(s.id);
    }
    return payload.sites;
  }

  function find(sites, { category, slot, query = "" } = {}) {
    const words = query.normalize("NFC").toLocaleLowerCase("ko-KR").trim().split(/\s+/).filter(Boolean);
    return sites.filter((site) => {
      const matchText = [site.name, site.district, site.address].join(" ").normalize("NFC").toLocaleLowerCase("ko-KR");
      return (!category || site.category === category) && (!slot || site.slots.includes(slot)) &&
        words.every((word) => matchText.includes(word));
    });
  }

  function progress(events) {
    const last = events.at(-1);
    if (!last) return { phase: "check", label: "현장 확인 필요" };
    if (last.phase === "action") return { phase: "recheck", label: "재확인 필요" };
    if (last.outcome === "issue") return { phase: "action", label: "조치 필요" };
    if (last.outcome === "unknown") return {
      phase: last.phase, label: last.phase === "recheck" ? "재확인 필요" : "현장 확인 필요",
    };
    return { phase: "check", label: last.phase === "recheck" ? "재확인 완료" : "현장 확인 기록됨" };
  }

  function nextEvent(events, input, site, latest = today()) {
    const { phase } = progress(events);
    const day = input.day;
    const note = String(input.note || "").trim();
    if (!isDay(day) || day > latest || day < (events.at(-1)?.day || "")) {
      throw new Error("마지막 기록일 이후부터 오늘 사이의 날짜를 골라 주세요.");
    }
    if (phase !== "action" && !Object.hasOwn(outcomes, input.outcome)) {
      throw new Error("현장에서 확인한 결과를 골라 주세요.");
    }
    if (!note || note.length > 240) throw new Error("확인하거나 조치한 내용을 240자 이내로 적어 주세요.");
    if (record.personalKinds(note).length) throw new Error("전화번호나 이메일 등 개인정보를 지운 뒤 저장해 주세요.");
    return {
      phase, day, note, outcome: phase === "action" ? "" : input.outcome,
      proof: { ...site.source },
    };
  }

  function pending(entries) {
    return Array.from(entries).filter(({ events }) => progress(events).phase !== "check")
      .sort((a, b) => a.events.at(-1).day.localeCompare(b.events.at(-1).day) || a.site.name.localeCompare(b.site.name, "ko"));
  }

  function makeHandoff(entries) {
    return {
      type: handoffType,
      records: pending(entries).map(({ id, site, events }) => {
        const { category, name, district, address } = site;
        return { id, site: { category, name, district, address }, events };
      }),
    };
  }

  const proofKeys = ["agency", "title", "url", "dateKind", "date"];
  const bounded = (value, length) => typeof value === "string" && value.trim() && value.length <= length;

  function handoffProof(proof) {
    if (proofKeys.some((key) => !bounded(proof?.[key], key === "url" ? 2048 : 180)) || !isDay(proof.date) ||
        record.personalKinds(proof.agency + " " + proof.title).length) {
      throw new Error("당시 자료 출처나 날짜가 빠진 기록이 있습니다.");
    }
    const link = new URL(proof.url);
    if (link.protocol !== "https:" || !link.hostname.endsWith(".go.kr") || link.port || link.username || link.password) {
      throw new Error("공공기관의 HTTPS 원문 주소가 아닌 출처가 있습니다.");
    }
    return Object.fromEntries(proofKeys.map((key) => [key, proof[key]]));
  }

  function readHandoff(data, latest = today()) {
    if (data?.type !== handoffType || !Array.isArray(data.records) || !data.records.length) {
      throw new Error("부산 생활환경 점검에서 받은 인계 JSON 파일을 선택해 주세요.");
    }
    const ids = new Set();
    return data.records.map((entry) => {
      const place = entry?.site;
      if (typeof entry?.id !== "string" || !/^[a-z0-9-]{1,80}$/.test(entry.id) || ids.has(entry.id) ||
          typeof place?.category !== "string" || !Object.hasOwn(labels, place.category) || !["name", "district", "address"].every((key) =>
            bounded(place[key], 240) && !record.personalKinds(place[key]).length) ||
          !Array.isArray(entry.events) || !entry.events.length) {
        throw new Error("인계 파일의 장소 정보나 기록 목록을 확인해 주세요.");
      }
      ids.add(entry.id);
      const events = [];
      for (const item of entry.events) {
        const source = handoffProof(item?.proof);
        const event = nextEvent(events, item, { source }, latest);
        if (event.phase !== item.phase || typeof item.outcome !== "string" || event.outcome !== item.outcome || event.note !== item.note) {
          throw new Error("단계·결과·메모가 맞지 않는 인계 기록이 있습니다.");
        }
        events.push(event);
      }
      if (progress(events).phase === "check") throw new Error("조치나 재확인이 필요한 장소만 인계할 수 있습니다.");
      const { category, name, district, address } = place;
      return { id: entry.id, events, site: {
        id: entry.id, category, name, district, address, lat: null, lng: null, slots: [],
        fromHandoff: true,
        reference: "인계 파일에 남은 장소 정보입니다. 현재 공개 목록과 현장 상태를 확인해 주세요.",
        source: events.at(-1).proof,
      } };
    });
  }

  function planHandoff(entries, local) {
    return entries.map((entry) => {
      const previous = local.get(entry.id);
      const existing = previous?.events || [];
      const overlap = entry.events.slice(0, existing.length);
      const conflictAt = overlap.findIndex((incoming, i) => {
        const old = existing[i];
        return ["day", "phase", "outcome", "note"].some((key) => old[key] !== incoming[key]) ||
          proofKeys.some((key) => old.proof?.[key] !== incoming.proof[key]);
      });
      return { entry, previous, conflictAt, conflict: conflictAt >= 0,
        extra: conflictAt >= 0 ? [] : entry.events.slice(existing.length) };
    });
  }

  return { labels, phases, outcomes, today, validSites, find, progress, nextEvent,
    pending, makeHandoff, readHandoff, planHandoff, handoffLimit };
});
