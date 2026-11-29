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

  return { labels, phases, outcomes, today, validSites, find, progress, nextEvent };
});
