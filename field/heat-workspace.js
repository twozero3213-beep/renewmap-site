(function () {
  "use strict";

  function mount({ readLocal, display }) {
    const get = (id) => document.getElementById(id);
    const panel = get("workspacePanel");
    if (panel.dataset.enabled !== "true") {
      get("workspaceStatus").textContent = "서버 연결과 기관별 권한을 확인한 뒤 공동 작업을 엽니다. 지금은 이 브라우저에 기록할 수 있습니다.";
      return {};
    }
    const cloud = window.RenewTaskCloud.create(window.RenewTaskCloudConfig);
    const login = get("workspaceLogin"), link = get("workspaceLink"), menu = get("workspaceControls");
    const picker = get("workspaceSelect"), copy = get("copyLocal"), status = get("workspaceStatus");
    const reload = get("reloadWorkspace");
    const localPicker = copy.elements.record;
    login.hidden = false;
    const note = (text) => { status.textContent = text; };
    const scopeName = (space) => space.institution + " · " + space.department;
    let spaces = [], active = null, scope = "", epoch = 0, pendingCopy = [], opened = false;

    function copySelection() {
      copy.elements.confirm.checked = false;
      const record = pendingCopy.find((entry) => entry.id === localPicker.value && entry.type === "inspection");
      const selected = record ? pendingCopy.filter((entry) => entry.id === record.id || entry.target === record.id) : [];
      get("copyScope").textContent = record
        ? selected.length + "개 기록 · " + selected.map((entry) => entry.day + " " + entry.note).join(" / ")
        : "기기 원본은 복사 후에도 남습니다.";
      return selected;
    }

    function showCopy(space) {
      copy.hidden = space.role !== "editor";
      pendingCopy = [];
      if (copy.hidden) return;
      try { pendingCopy = readLocal(); }
      catch { note("이 브라우저의 저장 기록을 불러오지 못했습니다."); }
      localPicker.replaceChildren(new Option("기기 점검 선택", ""),
        ...pendingCopy.filter((entry) => entry.type === "inspection").map((entry) =>
          new Option(entry.area + " " + entry.site + " · " + entry.day, entry.id)));
      copySelection();
    }

    function clearShared(id, text) {
      active = null;
      copy.hidden = true;
      pendingCopy = [];
      display({ id, scope: text, entries: [], writable: false });
    }

    function local() {
      epoch += 1;
      scope = "";
      active = null;
      copy.hidden = true;
      pendingCopy = [];
      picker.value = "";
      display(null);
    }

    function leaveAccount() {
      local();
      menu.hidden = link.hidden = true;
      opened = false;
      spaces = [];
      picker.replaceChildren();
      get("workspaceLinkAccount").textContent = "";
      login.reset();
    }

    function needsLogin() {
      if (cloud.user()) return false;
      leaveAccount();
      login.hidden = false;
      note("로그인 상태를 확인할 수 없습니다. 다시 인증해 주세요.");
      if (document.activeElement === document.body) login.elements.email.focus();
      return true;
    }

    async function choose(id) {
      if (!id) { local(); return; }
      const entry = spaces.find((space) => space.id === id);
      if (!entry) throw new Error("부서 작업공간을 다시 선택해 주세요.");
      scope = id;
      picker.value = id;
      const request = ++epoch;
      clearShared(id, scopeName(entry) + " · 불러오는 중");
      try {
        const result = await cloud.heatRead(id);
        if (request !== epoch) return;
        if (result?.id !== id || !["editor", "viewer"].includes(result.role) || !Array.isArray(result.events)) {
          throw new Error("작업공간 응답을 확인할 수 없습니다.");
        }
        active = { ...entry, role: result.role };
        const label = scopeName(active) + " · " + (active.role === "editor" ? "기록 추가" : "열람");
        display({ scope: label, entries: result.events, writable: active.role === "editor", id });
        showCopy(active);
      } catch (error) {
        if (request !== epoch || needsLogin()) return;
        clearShared(id, scopeName(entry) + " · 기록을 확인할 수 없음");
        if (error.status === 403) {
          // 권한이 회수돼도 기기 기록을 사용자가 선택한 것처럼 표시하지 않는다.
          scope = null;
          await open();
          return;
        }
        throw error;
      }
    }

    async function open() {
      const request = ++epoch;
      const moveFocus = login.contains(document.activeElement) || link.contains(document.activeElement) || picker === document.activeElement;
      opened = false;
      login.hidden = link.hidden = true;
      menu.hidden = false;
      spaces = [];
      picker.replaceChildren(new Option("이 브라우저의 기록", ""));
      picker.disabled = true;
      if (moveFocus) reload.focus();
      note("부서 목록을 불러오는 중입니다.");
      try {
        const result = await cloud.heatSpaces();
        if (request !== epoch) return;
        if (!Array.isArray(result) || result.some((space) => !space || typeof space.id !== "string" ||
            typeof space.institution !== "string" || typeof space.department !== "string" ||
            !["editor", "viewer"].includes(space.role))) {
          throw new Error("부서 목록 형식을 확인할 수 없습니다.");
        }
        spaces = result;
        picker.append(...spaces.map((space) => new Option(scopeName(space), space.id)));
        if (scope === null) picker.selectedIndex = -1;
        picker.disabled = false;
        if (spaces.length && document.activeElement === reload) picker.focus();
        note(spaces.length ? "사용할 작업공간을 선택해 주세요." : "배정된 작업공간이 없습니다. 운영 담당자에게 문의해 주세요.");
      } catch (error) {
        if (request !== epoch || needsLogin()) return;
        const reason = error.status === 404 ? "부서 공동 작업 서버가 아직 연결되지 않았습니다." : "부서 목록을 불러오지 못했습니다.";
        note(reason + " ‘서버 기록 갱신’을 눌러 다시 시도해 주세요.");
      }
    }

    function bind(element, eventName, handler) {
      element.addEventListener(eventName, async (event) => {
        event.preventDefault();
        if (element.dataset.busy) return;
        element.dataset.busy = "true";
        try { await handler(); }
        catch (error) { note(error.status === 404 ? "부서 공동 작업 서버가 아직 연결되지 않았습니다." : error.message); }
        finally { delete element.dataset.busy; }
      });
    }

    async function append(id, notes) {
      if (!active || active.id !== id || active.role !== "editor") {
        throw new Error("이 작업공간에 기록을 추가할 권한을 확인하지 못했습니다.");
      }
      const request = epoch;
      let result;
      try {
        result = await cloud.heatAppend(id, notes);
      } catch (error) {
        if (request === epoch && !needsLogin() && active && [401, 403].includes(error.status)) {
          clearShared(id, scopeName(active) + " · 권한을 다시 확인해 주세요.");
        }
        throw error;
      }
      if (request === epoch) {
        try { await choose(id); }
        catch { note("서버가 저장을 확인했습니다. 목록을 표시하려면 서버 기록을 갱신해 주세요."); }
      }
      return result;
    }

    bind(get("requestWorkspaceCode"), "click", async () => {
      if (!login.elements.email.reportValidity()) return;
      await cloud.requestHeatLogin(login.elements.email.value);
      note("등록 이메일로 로그인 요청을 보냈습니다. 인증 코드를 입력하거나 메일의 링크를 여세요.");
    });
    bind(login, "submit", async () => {
      await cloud.verifyCode(login.elements.email.value, login.elements.code.value);
      login.elements.code.value = "";
      await open();
    });
    bind(get("acceptWorkspaceLink"), "click", async () => {
      cloud.acceptLink();
      await open();
    });
    bind(get("discardWorkspaceLink"), "click", () => {
      cloud.discardLink();
      link.hidden = true;
      login.hidden = false;
      get("workspaceLinkAccount").textContent = "";
    });
    picker.addEventListener("change", () => {
      choose(picker.value).catch((error) => note(error.message));
    });
    bind(reload, "click", () => scope ? choose(scope) : open());
    bind(get("leaveWorkspace"), "click", async () => {
      leaveAccount();
      note("로그아웃 중입니다.");
      try {
        await cloud.logout();
        note("로그아웃했습니다.");
      } catch {
        note("이 브라우저에서 로그아웃했습니다. 서버의 세션 종료는 확인하지 못했습니다.");
      } finally {
        login.hidden = false;
        if (document.activeElement === document.body) login.elements.email.focus();
      }
    });
    localPicker.addEventListener("change", copySelection);
    bind(copy, "submit", async () => {
      const space = active;
      if (!space || !copy.elements.confirm.checked) return;
      const id = localPicker.value;
      const snapshot = pendingCopy.filter((entry) => entry.id === id || entry.target === id);
      if (!snapshot.some((entry) => entry.id === id && entry.type === "inspection")) {
        throw new Error("선택한 기기 점검을 다시 확인해 주세요.");
      }
      let result;
      try { result = await append(space.id, snapshot); }
      catch (error) {
        if (scope === space.id) throw error;
        return;
      }
      if (scope !== space.id) return;
      if (!Number.isInteger(result?.added)) throw new Error("서버 복사 결과를 확인해 주세요.");
      note(result.added + "개를 복사했습니다. 이미 같은 기록은 건너뛰었고 기기 원본은 남아 있습니다.");
    });

    const token = window.RenewTaskAuthCallback?.();
    if (token) {
      opened = true;
      panel.open = true;
      if (token.error) note("로그인 링크를 확인할 수 없습니다. 새 로그인 메일을 받아 주세요.");
      else cloud.prepareLink(token).then((user) => {
        if (!opened) return;
        get("workspaceLinkAccount").textContent = user.email + " 계정으로 로그인합니다.";
        link.hidden = false;
        login.hidden = true;
      }).catch((error) => { if (opened) note(error.message); });
    }

    return { append };
  }

  window.RenewHeatWorkspace = { mount };
})();
