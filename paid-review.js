(() => {
  "use strict";

  const el = (id) => document.getElementById(id);
  const model = window.RenewDepartment;
  const roles = { district: "지자체", consultant: "도시재생·정비 용역사" };
  const scopes = { both: "원자료 대조와 자료 공백 검토", source: "출처·기준일·분모 대조", gaps: "자료 공백과 보완 항목 검토" };
  const quoteNotes = {
    source: "선택한 자료의 출처·기준일·분모 대조와 근거표 1부",
    gaps: "자료 공백 확인과 보완할 항목을 정리한 근거표 1부",
    both: "출처·기준일·분모 대조와 자료 공백·보완 항목을 담은 근거표 1부",
  };
  const states = { received: "접수", quoted: "견적 등록", working: "검토 중", delivered: "납품 완료" };
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const keyFormat = /^[A-Za-z0-9_-]{43}$/;
  const maxFile = 2 * 1024 * 1024;
  const currency = new Intl.NumberFormat("ko-KR");
  const clock = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });
  const api = window.RENEW_REVIEW_API;
  const apiReady = typeof api === "string" && /^https?:\/\//.test(api);
  const base = apiReady ? api.replace(/\/+$/, "") : "";
  let home, areas = new Map(), pending = null, receipt = null, customer = null;
  let submitting = false, looking = false, downloading = false, requestingQuote = false, page = "";
  let requestEpoch = 0, customerEpoch = 0;
  let staffKey = "", staffEpoch = 0, staffBusy = false, nextBefore = null;
  let staffCases = new Map(), selected = null, verifiedFile = null;

  function node(tag, text) {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    return item;
  }
  function message(id, text = "") { el(id).textContent = text; }
  function options(select, pairs) { select.replaceChildren(...pairs.map(([value, label]) => new Option(label, value))); }
  function time(value) {
    const d = new Date(value);
    return value && Number.isFinite(d.getTime()) ? clock.format(d) : "시각 미확인";
  }
  function deliveryRevisions(data) {
    if (!data?.delivery) return [];
    const latest = data.delivery;
    return [{ ...latest, revision: latest.revision || 1 },
      ...(Array.isArray(latest.previous) ? latest.previous.filter((entry) => Number.isSafeInteger(entry.revision)) : [])];
  }
  async function fingerprint(bytes) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function areaFor(code) { return areas.get(code === "all" ? model.city : code); }
  function cardsFor(view, area) {
    return area && Object.hasOwn(model.viewNames, view) ? model.cardsFor(view, { home }, area) : [];
  }
  function publicInfo(data) {
    const area = areaFor(data.area);
    const card = cardsFor(data.view, area).find((item) => item.id === data.card);
    const filter = card ? model.tableSelection(card, data.filter).filter : null;
    const href = area && Object.hasOwn(model.viewNames, data.view)
      ? "department.html?" + model.cardQuery(data.view, area.code, card?.id, filter?.id) + (card ? "#deptDetail" : "") : "";
    return { area: area?.name || (data.area === "all" ? "부산 전체" : data.area),
      view: model.viewNames[data.view], card: card?.label || data.card || "부서 전체", filter: filter?.label || data.filter, href };
  }
  function readCase(data, expected) {
    if (!data || !uuid.test(data.id) || (expected && data.id !== expected) || !Object.hasOwn(states, data.status) ||
      !Object.hasOwn(roles, data.role) || !Object.hasOwn(scopes, data.scope) || !Object.hasOwn(model.viewNames, data.view) ||
      !(data.area === "all" || /^21\d{3}$/.test(data.area)) || !Number.isSafeInteger(data.version)) {
      throw new Error("서버에서 의뢰 정보를 확인하지 못했습니다. 잠시 뒤 다시 조회해 주세요.");
    }
    return data;
  }
  async function call(path, { method = "GET", key, json, form, file = false } = {}) {
    if (!apiReady) throw new Error("의뢰 서버 주소를 확인할 수 없습니다. 잠시 뒤 다시 이용해 주세요.");
    const headers = {};
    if (key) headers.Authorization = "Bearer " + key;
    if (json) headers["Content-Type"] = "application/json";
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(base + path, { method, headers, body: json ? JSON.stringify(json) : form,
        credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", redirect: "error", signal: controller.signal });
      if (response.ok && file) return await response.blob();
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const error = new Error(typeof data?.error === "string" ? data.error : "서버에서 요청을 처리하지 못했습니다.");
        error.status = response.status;
        throw error;
      }
      return data;
    } catch (error) {
      if (error instanceof TypeError || error.name === "AbortError")
        throw new Error("의뢰 서버에 연결할 수 없습니다. 연결을 확인한 뒤 다시 시도해 주세요.");
      throw error;
    } finally { clearTimeout(timer); }
  }
  const casePath = (id) => "/api/cases/" + encodeURIComponent(id);
  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = node("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function updateFilter(wanted) {
    const area = areas.get(el("requestArea").value);
    const card = cardsFor(el("requestView").value, area).find((item) => item.id === el("requestCard").value);
    const filters = card?.filters || [];
    options(el("requestFilter"), filters.map((f) => [f.id, f.label]));
    if (filters.some((f) => f.id === wanted)) el("requestFilter").value = wanted;
    el("filterLabel").hidden = !filters.length;
    updatePublicLink();
  }
  function updateCards(cardId, filterId) {
    const items = cardsFor(el("requestView").value, areas.get(el("requestArea").value));
    options(el("requestCard"), [["", "부서 전체"], ...items.map((c) => [c.id, c.label])]);
    if (items.some((c) => c.id === cardId)) el("requestCard").value = cardId;
    updateFilter(filterId);
  }
  function selection() {
    const area = areas.get(el("requestArea").value), view = el("requestView").value;
    const role = el("requestRole").value, scope = el("requestScope").value;
    if (!area || !Object.hasOwn(model.viewNames, view) || !Object.hasOwn(roles, role) || !Object.hasOwn(scopes, scope)) {
      throw new Error("검토할 지역과 범위를 다시 선택해 주세요.");
    }
    const card = cardsFor(view, area).find((c) => c.id === el("requestCard").value);
    return { role, area: area.code === model.city ? "all" : area.code, view, card: card?.id || "",
      filter: card ? model.tableSelection(card, el("requestFilter").value).filter?.id || "" : "", scope };
  }
  function updatePublicLink() { el("departmentLink").href = publicInfo(selection()).href; }
  async function loadContext() {
    el("retryContext").hidden = true;
    try {
      const response = await fetch("data/home_dashboard.json");
      if (!response.ok) throw new Error();
      const data = await response.json();
      const districts = data.areas.filter((a) => a.sido === "부산광역시" && (a.code === model.city || /^21\d{3}$/.test(a.code)));
      if (!districts.length) throw new Error();
      home = data;
      areas = new Map(districts.map((a) => [a.code, a]));
      const params = new URLSearchParams(location.search);
      const view = params.get("view"), area = params.get("area") === "all" ? model.city : params.get("area");
      options(el("requestView"), Object.entries(model.viewNames));
      options(el("requestArea"), districts.map((a) => [a.code, a.name]));
      if (Object.hasOwn(roles, params.get("role"))) el("requestRole").value = params.get("role");
      if (Object.hasOwn(scopes, params.get("scope"))) el("requestScope").value = params.get("scope");
      if (Object.hasOwn(model.viewNames, view)) el("requestView").value = view;
      if (areas.has(area)) el("requestArea").value = area;
      const wanted = params.get("fields") || params.get("filter");
      updateCards(params.get("card"), wanted);
      const chosen = selection();
      const changed = (params.has("view") && view !== chosen.view) || (params.has("area") && !areas.has(area)) ||
        (params.has("card") && params.get("card") !== chosen.card) || (wanted && wanted !== chosen.filter);
      message("contextNotice", changed ? "링크에서 확인할 수 없는 조건이 있습니다. 접수할 지역·부서·지표를 확인해 주세요." : "");
      el("requestFields").disabled = false;
      el("requestSubmit").disabled = !apiReady || !window.crypto?.randomUUID;
      if (!window.crypto?.randomUUID) message("contextNotice", "안전한 조회키를 발급할 수 있는 브라우저에서 이 화면을 다시 열어 주세요.");
      if (customer) renderCustomer();
      if (selected) showStaffCase();
    } catch {
      message("contextNotice", "지역과 지표를 불러오지 못했습니다. 공개자료를 다시 불러온 뒤 접수해 주세요.");
      el("retryContext").hidden = false;
    }
  }
  el("requestView").addEventListener("change", () => updateCards());
  el("requestArea").addEventListener("change", () => updateCards(el("requestCard").value, el("requestFilter").value));
  el("requestCard").addEventListener("change", () => updateFilter());
  el("requestFilter").addEventListener("change", updatePublicLink);
  el("retryContext").addEventListener("click", loadContext);

  function newCredentials() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const secret = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return { id: crypto.randomUUID(), secret };
  }
  el("requestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting || receipt || !home) return;
    const epoch = requestEpoch;
    submitting = true;
    el("requestSubmit").disabled = true;
    el("requestFields").disabled = true;
    el("quotaContact").hidden = true;
    message("requestMessage", "서버의 접수 결과를 확인하고 있습니다.");
    try {
      if (!pending) pending = { body: { ...selection(), ...newCredentials() }, saved: false };
      const body = pending.body;
      let response;
      try { response = await call("/api/cases", { method: "POST", json: body }); }
      catch (error) {
        if (epoch !== requestEpoch) return;
        if (error.status !== 409) throw error;
        response = await call(casePath(body.id), { key: body.secret });
      }
      if (epoch !== requestEpoch) return;
      const data = readCase(response, body.id);
      if (["role", "area", "view", "card", "filter", "scope"].some((key) => data[key] !== body[key]))
        throw new Error("접수한 조건과 서버 응답이 일치하는지 확인할 수 없습니다.");
      receipt = { body, saved: pending.saved };
      pending = null;
      el("requestForm").hidden = true;
      el("receipt").hidden = false;
      el("credentialTools").hidden = false;
      el("receiptId").textContent = body.id;
      el("newRequest").disabled = !receipt.saved;
      message("requestMessage");
      el("receiptTitle").focus();
    } catch (error) {
      if (epoch !== requestEpoch) return;
      if (error.status === 400 || error.status === 429) {
        pending = null;
        el("receiptSaved").checked = false;
        revealCredentials(false);
      }
      el("requestFields").disabled = !!pending;
      el("credentialTools").hidden = !pending;
      el("requestSubmit").textContent = pending ? "같은 의뢰로 다시 확인" : "검토 의뢰 접수하기";
      const rejected = error.status === 429 ? "오늘의 접수 한도에 도달해 새 의뢰가 접수되지 않았습니다. 다음 집계일(한국시간 오전 9시 시작)에 다시 접수하거나 일반 상담을 이용해 주세요." : error.message;
      message("requestMessage", pending ? "접수 결과를 아직 확인하지 못했습니다. " + error.message + " 아래 조회 정보를 보관하고 같은 의뢰로 다시 확인해 주세요." : rejected);
      el("quotaContact").hidden = error.status !== 429;
    } finally {
      if (epoch === requestEpoch) { submitting = false; el("requestSubmit").disabled = false; }
    }
  });
  async function saveCredentials(entry, copy) {
    if (!entry) return;
    const { id, secret } = entry.body;
    const instructions = [entry === receipt ? "리뉴맵 검토 의뢰 조회 정보" : "리뉴맵 의뢰 조회 정보 (접수 결과 미확인)", "",
      "조회번호", id, "조회키", secret, "", "조회 화면", location.origin + location.pathname + "#lookup",
      "조회번호와 조회키를 가진 사람은 이 의뢰를 열 수 있습니다. 안전한 곳에 보관하세요."].join("\r\n");
    try {
      if (copy) await navigator.clipboard.writeText(instructions);
      else saveBlob(new Blob(["\uFEFF", instructions], { type: "text/plain;charset=utf-8" }), "리뉴맵_조회정보_" + id + ".txt");
      if (entry !== (receipt || pending)) return;
      message("saveMessage", copy ? "조회 정보를 복사했습니다. 안전한 곳에 붙여넣고 보관 확인란을 선택해 주세요." : "TXT 다운로드를 요청했습니다. 파일에 번호와 키가 있는지 확인한 뒤 보관 확인란을 선택해 주세요.");
    } catch { message("saveMessage", "복사할 수 없습니다. TXT를 저장하거나 ‘번호·키 직접 보기’로 확인해 주세요."); }
  }
  el("saveReceipt").addEventListener("click", () => saveCredentials(receipt || pending, false));
  el("copyReceipt").addEventListener("click", () => saveCredentials(receipt || pending, true));
  function revealCredentials(show) {
    const entry = receipt || pending;
    message("shownNumber", show ? entry?.body.id : "");
    message("shownKey", show ? entry?.body.secret : "");
    el("visibleCredentials").hidden = !show;
    el("showReceipt").setAttribute("aria-expanded", String(show));
    el("showReceipt").textContent = show ? "번호·키 숨기기" : "번호·키 직접 보기";
  }
  el("showReceipt").addEventListener("click", () => revealCredentials(el("visibleCredentials").hidden));
  el("receiptSaved").addEventListener("change", () => {
    const entry = receipt || pending;
    if (!entry) return;
    entry.saved = el("receiptSaved").checked;
    el("newRequest").disabled = !entry.saved;
    if (entry.saved) { revealCredentials(false); message("saveMessage", "조회 정보 보관을 확인했습니다."); }
  });
  function clearRequest() {
    requestEpoch++;
    receipt = pending = null;
    submitting = false;
    el("receiptSaved").checked = false;
    el("requestFields").disabled = !home;
    el("requestForm").hidden = false;
    el("receipt").hidden = el("credentialTools").hidden = true;
    el("newRequest").disabled = true;
    el("requestSubmit").disabled = !apiReady || !home || !window.crypto?.randomUUID;
    el("requestSubmit").textContent = "검토 의뢰 접수하기";
    message("receiptId");
    el("quotaContact").hidden = true;
    message("requestMessage");
    message("saveMessage");
    revealCredentials(false);
  }
  el("newRequest").addEventListener("click", () => {
    if (!(receipt || pending)?.saved) return;
    clearRequest();
    el("requestRole").focus();
  });
  window.addEventListener("beforeunload", (event) => {
    if ((pending && !pending.saved) || (receipt && !receipt.saved)) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  function renderCase(container, data) {
    const context = publicInfo(data);
    const list = node("dl");
    list.className = "review-info";
    function field(name, value) {
      list.append(node("dt", name), node("dd", value ?? "미확인"));
    }
    field("조회번호", data.id);
    field("의뢰 기관", roles[data.role]);
    field("지역·부서", context.area + " · " + context.view);
    field("지표", context.card);
    if (context.filter) field("목록 조건", context.filter);
    field("의뢰 범위", scopes[data.scope]);
    field("최근 변경(한국시간)", time(data.updatedAt));
    if (data.quote) {
      if (data.quote.test === true) field("건 구분", "운영 시험 건 · 계약·매출 집계 제외");
      field("부가세 포함 견적 총액", Number.isSafeInteger(data.quote.amount) ? currency.format(data.quote.amount) + "원" : "금액 미확인");
      field("납품 예정일", data.quote.due);
      field("견적에 포함한 범위", data.quote.note);
      if (data.quote.requestedAt) field("의뢰인 검토 요청", time(data.quote.requestedAt));
    }
    if (data.delivery) field("현재 납품 파일", (data.delivery.revision || 1) + "판 · " + data.delivery.name + " · " + currency.format(data.delivery.size) + "바이트");
    const state = node("p", "현재 상태 · " + states[data.status]);
    state.className = "review-state";
    container.replaceChildren(state, list);
    if (context.href) {
      const link = node("a", "같은 조건의 공개자료 보기");
      link.href = context.href;
      container.append(link);
    }
    if (Array.isArray(data.history) && data.history.length) {
      const details = node("details"), history = node("ol");
      history.className = "review-history";
      details.append(node("summary", "진행 이력"));
      for (const item of data.history) if (Object.hasOwn(states, item.status)) {
        const label = ({ customer_requested: "의뢰인 검토 요청", revised: "정정본 납품" })[item.kind] || states[item.status];
        history.append(node("li", label + " · " + time(item.at)));
      }
      details.append(history);
      container.append(details);
    }
  }
  function renderCustomer() {
    el("customerResult").hidden = !customer;
    if (!customer) {
      el("customerCase").replaceChildren();
      el("quoteAction").hidden = el("downloadCase").hidden = true;
      el("fileRevisionLabel").hidden = true;
      el("fileRevision").replaceChildren();
      el("correctionHelp").hidden = true;
      el("caseMail").removeAttribute("href");
      return;
    }
    renderCase(el("customerCase"), customer.data);
    el("quoteAction").hidden = customer.data.status !== "quoted" || !customer.data.quote || !!customer.data.quote.requestedAt;
    el("caseMail").href = "mailto:renewmapteam@gmail.com?subject=" + encodeURIComponent("검토 범위·계약 협의 · 조회번호 " + customer.data.id);
    el("downloadCase").hidden = customer.data.status !== "delivered" || !customer.data.delivery;
    el("correctionHelp").hidden = el("downloadCase").hidden;
    const versions = deliveryRevisions(customer.data);
    options(el("fileRevision"), versions.map((item, index) => [String(item.revision),
      (index ? "이전 " : "현재 ") + item.revision + "판 · " + currency.format(item.size) + "바이트"]));
    el("fileRevisionLabel").hidden = versions.length < 2;
  }
  function endCustomer() {
    customerEpoch++;
    customer = null;
    looking = downloading = requestingQuote = false;
    el("lookupForm").reset();
    el("lookupSubmit").disabled = !apiReady;
    el("refreshCase").disabled = el("downloadCase").disabled = el("confirmQuote").disabled = false;
    message("lookupMessage");
    message("fileMessage");
    renderCustomer();
  }
  async function lookup(id, key, refresh) {
    if (looking || requestingQuote) return;
    if (!uuid.test(id) || !keyFormat.test(key)) {
      message("lookupMessage", "조회번호와 43자리 조회키를 보관한 TXT와 대조해 주세요.");
      el(!uuid.test(id) ? "lookupId" : "lookupKey").focus();
      return;
    }
    if (!refresh) { endCustomer(); el("lookupId").value = id; }
    const epoch = customerEpoch;
    looking = true;
    el("lookupSubmit").disabled = el("refreshCase").disabled = true;
    message("lookupMessage", "서버에서 의뢰를 조회하고 있습니다.");
    message("fileMessage");
    try {
      const response = await call(casePath(id), { key });
      if (epoch !== customerEpoch) return;
      const data = readCase(response, id);
      customer = { data, key };
      el("lookupKey").value = "";
      renderCustomer();
      message("lookupMessage", refresh ? "서버에서 현재 상태를 다시 확인했습니다." : "의뢰를 조회했습니다.");
      if (!refresh) el("customerTitle").focus();
    } catch (error) {
      if (epoch !== customerEpoch) return;
      if (!refresh || [401, 404].includes(error.status)) { customer = null; renderCustomer(); }
      message("lookupMessage", error.message + (refresh && customer ? " 아래 내용은 직전에 조회한 상태입니다." : ""));
    } finally {
      if (epoch === customerEpoch) {
        looking = false;
        el("lookupSubmit").disabled = el("refreshCase").disabled = false;
      }
    }
  }
  el("lookupForm").addEventListener("submit", (event) => {
    event.preventDefault();
    void lookup(el("lookupId").value.trim().toLowerCase(), el("lookupKey").value.trim(), false);
  });
  el("refreshCase").addEventListener("click", () => { if (customer) void lookup(customer.data.id, customer.key, true); });
  el("customerExit").addEventListener("click", () => { endCustomer(); message("lookupMessage", "조회 내용을 닫았습니다."); el("lookupId").focus(); });
  el("confirmQuote").addEventListener("click", async () => {
    if (!customer || looking || requestingQuote || customer.data.status !== "quoted" || customer.data.quote?.requestedAt) return;
    const active = customer, epoch = customerEpoch;
    requestingQuote = true;
    el("confirmQuote").disabled = el("refreshCase").disabled = el("lookupSubmit").disabled = true;
    message("lookupMessage", "서버에 검토 요청을 등록하고 있습니다.");
    try {
      const data = await call(casePath(active.data.id) + "/request", { method: "POST", key: active.key, json: { version: active.data.version } });
      if (epoch !== customerEpoch) return;
      const result = readCase(data, active.data.id);
      if (!result.quote?.requestedAt) throw new Error("서버에 접수된 검토 요청을 아직 확인하지 못했습니다.");
      customer = { data: result, key: active.key };
      renderCustomer();
      message("lookupMessage", "이 견적으로 검토를 요청했습니다. 담당자가 요청을 확인한 뒤 검토를 시작합니다.");
    } catch (error) {
      if (epoch === customerEpoch) message("lookupMessage", error.message + " 서버 상태를 새로고침해 요청 여부를 확인해 주세요.");
    } finally {
      if (epoch === customerEpoch) {
        requestingQuote = false;
        el("confirmQuote").disabled = el("refreshCase").disabled = el("lookupSubmit").disabled = false;
      }
    }
  });
  el("downloadCase").addEventListener("click", async () => {
    if (!customer || downloading) return;
    const active = customer, versions = deliveryRevisions(active.data), epoch = customerEpoch;
    const delivery = versions.find((item) => String(item.revision) === el("fileRevision").value);
    if (!delivery) return;
    const revisionQuery = delivery.revision === versions[0].revision ? "" : "?revision=" + delivery.revision;
    downloading = true;
    el("downloadCase").disabled = true;
    message("fileMessage", "서버의 납품 파일을 확인하고 있습니다.");
    try {
      const blob = await call(casePath(active.data.id) + "/file" + revisionQuery, { key: active.key, file: true });
      if (blob.size !== delivery.size || !blob.size || blob.size > maxFile) throw new Error("서버에 등록된 크기와 파일이 달라 다운로드를 중단했습니다.");
      const sha = await fingerprint(await blob.arrayBuffer());
      if (sha !== String(delivery.sha256).toLowerCase()) throw new Error("서버에 등록된 파일과 내용이 일치하지 않습니다. 상태를 다시 조회해 주세요.");
      if (epoch !== customerEpoch || customer?.data.id !== active.data.id) return;
      const name = typeof delivery.name === "string" && /^[가-힣\w .-]{1,110}\.xlsx$/iu.test(delivery.name) ? delivery.name : "근거표.xlsx";
      saveBlob(blob, name);
      message("fileMessage", delivery.revision + "판의 등록 크기와 SHA-256을 대조했습니다. 다운로드한 " + name + " 파일을 확인해 주세요.");
    } catch (error) { if (epoch === customerEpoch) message("fileMessage", error.message); }
    finally { if (epoch === customerEpoch) { downloading = false; el("downloadCase").disabled = false; } }
  });

  function staffControls(lock) {
    staffBusy = lock;
    for (const id of ["staffSubmit", "staffRefresh", "staffSelect", "staffMore", "quoteSubmit", "startButton", "deliveryFile"])
      el(id).disabled = lock;
    el("deliverSubmit").disabled = lock || !verifiedFile;
    el("startButton").disabled = lock || !selected?.quote?.requestedAt;
  }
  function endStaff() {
    staffEpoch++;
    staffKey = "";
    selected = verifiedFile = nextBefore = null;
    staffCases.clear();
    el("staffForm").reset();
    el("quoteForm").reset();
    el("deliveryForm").reset();
    el("staffSelect").replaceChildren();
    el("staffCase").replaceChildren();
    el("staffForm").hidden = false;
    el("staffWork").hidden = el("staffDetail").hidden = true;
    message("staffMessage");
    message("deliveryPreview");
    staffControls(false);
    el("staffSubmit").disabled = !apiReady;
  }
  function showStaffCase() {
    const next = staffCases.get(el("staffSelect").value) || null;
    const changed = selected?.id !== next?.id || selected?.version !== next?.version;
    selected = next;
    el("staffDetail").hidden = !selected;
    if (changed) {
      verifiedFile = null;
      el("deliveryForm").reset();
      el("quoteForm").reset();
      message("deliveryPreview");
      if (selected) el("quoteScope").value = selected.scope;
    }
    el("deliverSubmit").disabled = staffBusy || !verifiedFile;
    if (!selected) { el("staffCase").replaceChildren(); return; }
    renderCase(el("staffCase"), selected);
    el("quoteForm").hidden = selected.status !== "received";
    el("startWork").hidden = selected.status !== "quoted";
    el("startButton").disabled = staffBusy || !selected.quote?.requestedAt;
    message("startHint", selected.quote?.requestedAt ? "의뢰인의 검토 요청을 확인했습니다. 협의한 범위의 검토를 시작하세요." :
      "의뢰인의 검토 요청을 기다리고 있습니다. 요청 후 목록을 새로고침하면 검토를 시작할 수 있습니다.");
    const revision = selected.status === "delivered" && !!selected.delivery;
    el("deliveryForm").hidden = selected.status !== "working" && !revision;
    el("revisionNotice").hidden = !revision;
    message("revisionNotice", revision ? "최초 납품 후 30일 안에 알린 오류의 무상 정정본을 같은 의뢰에 등록하세요. 의뢰인은 이전 판도 내려받을 수 있습니다." : "");
    el("deliverSubmit").textContent = revision ? "정정 근거표 납품" : "이 의뢰에 납품 파일 등록";
  }
  function staffOptions(keepId) {
    const choices = Array.from(staffCases.values(), (entry) => {
      const area = areaFor(entry.area)?.name || (entry.area === "all" ? "부산 전체" : entry.area);
      return [entry.id, (entry.quote?.test === true ? "운영 시험 건 · " : "") + states[entry.status] + " · " + area + " · " + model.viewNames[entry.view] + " · " + entry.id.slice(0, 8)];
    });
    options(el("staffSelect"), choices);
    if (keepId && staffCases.has(keepId)) el("staffSelect").value = keepId;
    el("staffMore").hidden = nextBefore === null;
    showStaffCase();
  }
  async function staffList(more = false) {
    if (staffBusy) return;
    const key = staffKey || el("staffKey").value.trim();
    if (!keyFormat.test(key)) {
      message("staffMessage", "발급받은 43자리 운영키를 확인해 주세요.");
      el("staffKey").focus();
      return;
    }
    const epoch = staffEpoch, keepId = selected?.id;
    staffControls(true);
    message("staffMessage", "접수 목록을 불러오고 있습니다.");
    try {
      const after = more && Number.isSafeInteger(nextBefore) ? "?before=" + nextBefore : "";
      const data = await call("/api/staff/cases" + after, { key });
      if (epoch !== staffEpoch) return;
      if (!Array.isArray(data?.cases)) throw new Error("서버에서 접수 목록을 확인하지 못했습니다.");
      const records = data.cases.map((entry) => readCase(entry));
      staffKey = key;
      el("staffKey").value = "";
      el("staffForm").hidden = true;
      el("staffWork").hidden = false;
      if (!more) staffCases = new Map();
      records.forEach((record) => staffCases.set(record.id, record));
      nextBefore = Number.isSafeInteger(data.nextBefore) ? data.nextBefore : null;
      staffOptions(keepId);
      message("staffMessage", staffCases.size ? "현재 목록에서 의뢰 " + currency.format(staffCases.size) + "건을 확인할 수 있습니다." : "접수된 의뢰가 없습니다.");
      if (!keepId && records.length) el("staffSelect").focus();
    } catch (error) {
      if (epoch !== staffEpoch) return;
      if (error.status === 401) endStaff();
      message("staffMessage", error.message);
    } finally { if (epoch === staffEpoch) staffControls(false); }
  }
  el("staffForm").addEventListener("submit", (event) => { event.preventDefault(); void staffList(); });
  el("staffRefresh").addEventListener("click", () => staffList());
  el("staffMore").addEventListener("click", () => staffList(true));
  el("staffSelect").addEventListener("change", () => { message("staffMessage"); showStaffCase(); });
  el("staffExit").addEventListener("click", () => {
    endStaff();
    message("staffMessage", "담당자 접속을 종료했습니다.");
    el("staffKey").focus();
  });
  async function updateStaff(action, payload) {
    if (staffBusy || !selected || !staffKey) return;
    const epoch = staffEpoch, id = selected.id;
    staffControls(true);
    message("staffMessage", "서버의 변경 결과를 확인하고 있습니다.");
    try {
      const data = readCase(await call("/api/staff/cases/" + id + "/" + action,
        { method: "POST", key: staffKey, ...payload }), id);
      if (epoch !== staffEpoch) return;
      staffCases.set(id, data);
      staffOptions(id);
      message("staffMessage", action === "revise" ? "정정 근거표 " + data.delivery.revision + "판을 납품했습니다." : "현재 상태를 ‘" + states[data.status] + "’로 저장했습니다.");
      el("staffSelect").focus();
    } catch (error) {
      if (epoch !== staffEpoch) return;
      if (error.status === 401) endStaff();
      message("staffMessage", error.message + (error.status === 409 ? " 목록을 새로고침한 뒤 변경된 상태를 확인해 주세요." : ""));
    } finally { if (epoch === staffEpoch) staffControls(false); }
  }
  options(el("quoteScope"), Object.entries(quoteNotes));
  el("quoteForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!selected || selected.status !== "received") return;
    const amount = el("quoteAmount").valueAsNumber, due = el("quoteDue").value;
    const note = quoteNotes[el("quoteScope").value];
    if (!Number.isSafeInteger(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(due) || !note) return;
    const quote = { version: selected.version, amount, due, note };
    if (el("quoteTest").checked) quote.test = true;
    void updateStaff("quote", { json: quote });
  });
  el("startButton").addEventListener("click", () => {
    if (selected?.status === "quoted" && selected.quote?.requestedAt) void updateStaff("start", { json: { version: selected.version } });
  });
  el("deliveryFile").addEventListener("change", async () => {
    const file = el("deliveryFile").files[0], id = selected?.id, epoch = staffEpoch;
    verifiedFile = null;
    el("deliverSubmit").disabled = true;
    if (!file) { message("deliveryPreview"); return; }
    if (!/\.xlsx$/i.test(file.name) || !file.size || file.size > maxFile) {
      message("deliveryPreview", "0바이트보다 크고 2 MiB 이하인 .xlsx 파일을 선택해 주세요.");
      return;
    }
    message("deliveryPreview", "기기에서 엑셀 파일을 확인하고 있습니다.");
    const current = () => epoch === staffEpoch && id === selected?.id && file === el("deliveryFile").files[0];
    try {
      const XLSX = await window.loadRenewSheetJS();
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) throw new Error();
      const workbook = XLSX.read(bytes, { type: "array", bookFiles: true, sheets: [], sheetRows: 1 });
      if (!workbook.SheetNames?.length || !workbook.keys?.includes("xl/workbook.xml")) throw new Error();
      const sha = await fingerprint(bytes);
      if (!current()) return;
      if (deliveryRevisions(selected).some((item) => String(item.sha256).toLowerCase() === sha)) {
        message("deliveryPreview", "이미 납품한 판과 같은 파일입니다. 수정한 엑셀을 선택해 주세요.");
        return;
      }
      verifiedFile = file;
      el("deliverSubmit").disabled = staffBusy;
      message("deliveryPreview", "엑셀 시트 " + workbook.SheetNames.length + "개 · " + currency.format(file.size) + "바이트를 기기에서 확인했습니다. 등록 버튼을 누르면 의뢰인에게 전달합니다.");
    } catch {
      if (current()) message("deliveryPreview", "엑셀 파일을 열 수 없습니다. 인터넷 연결과 .xlsx 형식을 확인하고 다시 선택해 주세요.");
    }
  });
  el("deliveryForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!["working", "delivered"].includes(selected?.status) || !verifiedFile || verifiedFile !== el("deliveryFile").files[0]) return;
    const form = new FormData();
    form.append("version", String(selected.version));
    form.append("file", verifiedFile, "근거표.xlsx");
    void updateStaff(selected.status === "delivered" ? "revise" : "deliver", { form });
  });

  function switchPage(focus = false) {
    const next = ["lookup", "staff"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "request";
    let transfer;
    if (page === "request" && next !== page && (receipt || pending)) {
      const entry = receipt || pending;
      if (!entry.saved || submitting) {
        history.replaceState(null, "", location.pathname + location.search + "#request");
        if (!submitting) {
          message("saveMessage", "다른 화면으로 이동하기 전에 번호와 키를 보관하고 확인란을 선택해 주세요.");
          el("receiptSaved").focus();
        }
        return;
      }
      if (next === "lookup") transfer = { id: entry.body.id, key: entry.body.secret };
      clearRequest();
    }
    if (page === "lookup" && next !== page) endCustomer();
    if (page === "staff" && next !== "staff") endStaff();
    page = next;
    for (const id of ["request", "lookup", "staff"]) el(id).hidden = id !== next;
    for (const link of document.querySelectorAll(".review-tabs a")) {
      if (link.hash === "#" + next) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (focus) el(next + "Title").focus();
    if (transfer) void lookup(transfer.id, transfer.key, false);
  }
  window.addEventListener("hashchange", () => switchPage(true));
  window.addEventListener("pagehide", () => { endStaff(); endCustomer(); clearRequest(); });
  if (!apiReady) {
    message("apiNotice", "지금은 의뢰 서버 주소를 불러올 수 없습니다. 잠시 뒤 페이지를 다시 열어 주세요.");
    el("apiNotice").hidden = false;
  }
  el("lookupSubmit").disabled = el("staffSubmit").disabled = !apiReady;
  switchPage();
  void loadContext();
})();
