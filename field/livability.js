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
  const returnType = "renewmap-livability-return-v1";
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
      records: pending(entries).map(({ id, site, events }) => ({ id, site: siteIdentity(site), events })),
    };
  }

  function siteIdentity({ category, name, district, address }) {
    return { category, name, district, address };
  }

  const proofKeys = ["agency", "title", "url", "dateKind", "date"];
  const bounded = (value, length) => typeof value === "string" && value.trim() && value.length <= length;
  const eventValues = (event) => [event.day, event.phase, event.outcome, event.note, ...proofKeys.map((key) => event.proof?.[key])];
  const complete = (event) => event.phase === "recheck" && event.outcome === "usable";
  const isReturnFile = (data) => data?.type === returnType;

  function baseFingerprint(id, events) {
    return record.sha256Hex(new TextEncoder().encode(JSON.stringify([id, events.map(eventValues)])));
  }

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

  function transferRows(data, type) {
    if (data?.type !== type || !Array.isArray(data.records) || !data.records.length) {
      throw new Error("부산 생활환경에서 받은 인계 또는 완료 결과 파일을 선택해 주세요.");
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
      return { id: entry.id, site: siteIdentity(place), events: entry.events, baseCount: entry.baseCount, baseHash: entry.baseHash };
    });
  }

  function checkedEvents(items, base, latest) {
    const events = base.slice();
    for (const item of items) {
      const source = handoffProof(item?.proof);
      const event = nextEvent(events, item, { source }, latest);
      if (event.phase !== item.phase || typeof item.outcome !== "string" || event.outcome !== item.outcome || event.note !== item.note) {
        throw new Error("단계·결과·메모가 맞지 않는 인계 기록이 있습니다.");
      }
      events.push(event);
    }
    return events;
  }

  function readHandoff(data, latest = today()) {
    return transferRows(data, handoffType).map((entry) => {
      const events = checkedEvents(entry.events, [], latest);
      if (progress(events).phase === "check") throw new Error("조치나 재확인이 필요한 장소만 인계할 수 있습니다.");
      return { id: entry.id, events, site: {
        id: entry.id, ...entry.site, lat: null, lng: null, slots: [],
        fromHandoff: true,
        reference: "인계 파일에 남은 장소 정보입니다. 현재 공개 목록과 현장 상태를 확인해 주세요.",
        source: events.at(-1).proof,
      } };
    });
  }

  function makeReturn(plan, latest = today()) {
    return {
      type: returnType,
      records: plan.flatMap(({ entry, previous, conflict, extra }) => {
        if (!previous || conflict || extra.length) return [];
        const baseCount = entry.events.length;
        const end = previous.events.findIndex((event, i) => i >= baseCount && complete(event));
        if (end < 0) return [];
        const events = checkedEvents(previous.events.slice(baseCount, end + 1), entry.events, latest).slice(baseCount);
        return [{ id: entry.id, site: siteIdentity(entry.site), baseCount, baseHash: baseFingerprint(entry.id, entry.events), events }];
      }),
    };
  }

  function readReturn(data, local, latest = today()) {
    return transferRows(data, returnType).map(({ id, site, baseCount, baseHash, events }) => {
      if (!Number.isSafeInteger(baseCount) || baseCount < 1 || typeof baseHash !== "string" || !/^[a-f0-9]{64}$/.test(baseHash)) {
        throw new Error("완료 결과 파일의 원래 인계 기준을 확인해 주세요.");
      }
      const previous = local.get(id);
      if (!previous || previous.events.length < baseCount) {
        throw new Error(site.name + "의 원래 이력이 없습니다. 처음 인계한 브라우저에서 결과 파일을 열어 주세요.");
      }
      const base = previous.events.slice(0, baseCount);
      if (progress(base).phase === "check" || baseFingerprint(id, base) !== baseHash) {
        throw new Error(previous.site.name + "의 기존 이력이 원래 인계와 다릅니다. 보낸 인계 파일과 이력을 대조해 주세요.");
      }
      const merged = checkedEvents(events, base, latest);
      if (merged.findIndex((event, i) => i >= baseCount && complete(event)) !== merged.length - 1) {
        throw new Error("완료 결과는 인계 후 처음 재확인을 완료한 기록까지 담아야 합니다.");
      }
      return { id, site: previous.site, baseCount, events: merged };
    });
  }

  function residentSummary(applied, catalog) {
    const rows = applied.flatMap(({ id, events }) => {
      const place = catalog.get(id), last = events.at(-1);
      if (!place || !last || !complete(last)) return [];
      const { dateKind, date, url } = place.source;
      return [place.name + " (" + place.district + ")\n재확인 " + last.day + " · 통행·이용 가능\n" +
        "공개자료 " + dateKind + " " + date + "\n" + url];
    });
    if (!rows.length) return "";
    return ["부산 생활환경 점검 주민 안내", "재확인한 날의 기록입니다. 이후 개방이나 통행 상태는 달라질 수 있습니다.", ...rows, ""].join("\n\n");
  }

  function planHandoff(entries, local) {
    return entries.map((entry) => {
      const previous = local.get(entry.id);
      const existing = previous?.events || [];
      const missingBase = entry.baseCount > existing.length;
      const overlap = entry.events.slice(0, existing.length);
      const conflictAt = overlap.findIndex((incoming, i) => {
        const old = eventValues(existing[i]);
        return eventValues(incoming).some((value, j) => value !== old[j]);
      });
      return { entry, previous, conflictAt, conflict: conflictAt >= 0, missingBase,
        extra: conflictAt >= 0 || missingBase ? [] : entry.events.slice(existing.length) };
    });
  }

  return { labels, phases, outcomes, today, validSites, find, progress, nextEvent,
    pending, makeHandoff, readHandoff, planHandoff, handoffLimit, isReturnFile, makeReturn, readReturn, residentSummary };
});
