(() => {
  const API_URL = "/api/sheets";
  const panel = document.getElementById("data-entry-panel");
  const navBtn = document.getElementById("data-entry-nav");
  if (!panel || !navBtn) return;

  const statusBadge = document.getElementById("entry-connection-status");
  const feedbackEl = document.getElementById("entry-feedback");
  const passwordWrap = document.getElementById("entry-password-wrap");
  const passwordInput = document.getElementById("entry-password");
  const checkBtn = document.getElementById("entry-check-btn");
  const backBtn = document.getElementById("entry-back-btn");

  const tabs = [...panel.querySelectorAll(".entry-tab")];
  const forms = {
    "event-log": document.getElementById("entry-form-event-log"),
    overview: document.getElementById("entry-form-overview"),
    "fixed-station": document.getElementById("entry-form-fixed-station")
  };

  let activeFormKey = "event-log";
  let statusChecked = false;

  function showFeedback(message, isError = false) {
    if (!feedbackEl) return;
    feedbackEl.textContent = message;
    feedbackEl.className = "entry-feedback " + (isError ? "error" : "ok");
    feedbackEl.hidden = false;
  }

  function clearFeedback() {
    if (!feedbackEl) return;
    feedbackEl.hidden = true;
    feedbackEl.textContent = "";
  }

  function setConnectionStatus(text, state = "") {
    if (!statusBadge) return;
    statusBadge.textContent = text;
    statusBadge.className = "entry-connection" + (state ? " " + state : "");
  }

  function setEntryMode(enabled) {
    document.body.classList.toggle("entry-mode", enabled);
    panel.hidden = !enabled;
    document.querySelectorAll(".nav-list .nav-item").forEach((item) => {
      const isActive = enabled ? item === navBtn : item.matches(".nav-list .nav-item:first-child");
      item.classList.toggle("active", isActive);
      if (isActive) {
        item.setAttribute("aria-current", "page");
      } else {
        item.removeAttribute("aria-current");
      }
    });
    if (enabled) {
      populateDefaults();
      if (!statusChecked) {
        checkConnection();
      }
    }
  }

  function setActiveForm(key) {
    activeFormKey = key;
    clearFeedback();
    tabs.forEach((tab) => {
      const active = tab.dataset.entryTab === key;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    Object.entries(forms).forEach(([formKey, form]) => {
      if (form) form.hidden = formKey !== key;
    });
  }

  function populateDefaults() {
    const dateInput = document.getElementById("entry-ev-date");
    if (dateInput && !dateInput.value) {
      const now = new Date();
      const yyyy = now.getFullYear();
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      const dd = String(now.getDate()).padStart(2, "0");
      dateInput.value = `${yyyy}-${mm}-${dd}`;
    }

    const codeSelect = document.getElementById("entry-ov-code");
    if (codeSelect && codeSelect.options.length === 0) {
      const systems = window.dashboardData?.systems || [];
      const stations = window.dashboardData?.stations || [];
      systems.forEach((sys) => {
        const opt = document.createElement("option");
        opt.value = sys.id;
        opt.textContent = `${sys.id} — ${sys.scope || "System"}`;
        codeSelect.appendChild(opt);
      });
      stations.forEach((st) => {
        const opt = document.createElement("option");
        opt.value = st.code;
        opt.textContent = `${st.code} — ${st.name}`;
        codeSelect.appendChild(opt);
      });
      syncOverviewStationName();
    }
  }

  function syncOverviewStationName() {
    const codeSelect = document.getElementById("entry-ov-code");
    const nameInput = document.getElementById("entry-ov-name");
    if (!codeSelect || !nameInput) return;
    const val = codeSelect.value;
    const station = (window.dashboardData?.stations || []).find((s) => s.code === val);
    const system = (window.dashboardData?.systems || []).find((s) => s.id === val);
    if (station) nameInput.value = station.name;
    else if (system) nameInput.value = system.scope || system.name;
  }

  async function checkConnection() {
    setConnectionStatus("กำลังตรวจสอบการเชื่อมต่อ...");
    try {
      const response = await fetch(`${API_URL}?action=status`, { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || `เชื่อมต่อไม่สำเร็จ (${response.status})`);
      }
      statusChecked = true;
      const sheetCount = Array.isArray(data.sheets) ? data.sheets.length : 0;
      setConnectionStatus(`เชื่อมต่อแล้ว: ${data.title || "Google Sheets"} (${sheetCount} ชีต)`, "ok");
      if (passwordWrap) passwordWrap.hidden = !data.passwordRequired;
    } catch (error) {
      setConnectionStatus("ยังไม่พร้อมเชื่อมต่อ API", "error");
      showFeedback(
        "ไม่สามารถเชื่อมต่อ /api/sheets ได้ในสภาพแวดล้อมนี้ (ต้อง Deploy บน Vercel และตั้งค่า Environment Variables ให้ครบ): " +
          (error.message || ""),
        true
      );
    }
  }

  async function submitForm(formKey, data) {
    const form = forms[formKey];
    const submitBtn = form?.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    clearFeedback();

    try {
      const headers = { "Content-Type": "application/json" };
      const pwd = passwordInput?.value || "";
      if (pwd) headers["x-entry-password"] = pwd;

      const response = await fetch(API_URL, {
        method: "POST",
        headers,
        body: JSON.stringify({ type: formKey, data })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) {
        throw new Error(result.error || `บันทึกไม่สำเร็จ (${response.status})`);
      }

      showFeedback(`บันทึกข้อมูลลง Google Sheets สำเร็จ (${result.updatedRange || "อัปเดตแล้ว"})`, false);

      if (formKey === "event-log") {
        const dtInput = document.getElementById("entry-ev-downtime");
        const avInput = document.getElementById("entry-ev-availability");
        const noteInput = document.getElementById("entry-ev-note");
        if (dtInput) dtInput.value = "0";
        if (avInput) avInput.value = "100";
        if (noteInput) noteInput.value = "";
      } else if (formKey === "fixed-station") {
        const detailInput = document.getElementById("entry-fs-detail");
        if (detailInput) detailInput.value = "";
      } else if (formKey === "overview") {
        const noteInput = document.getElementById("entry-ov-note");
        if (noteInput) noteInput.value = "";
      }
    } catch (error) {
      showFeedback(error.message || "เกิดข้อผิดพลาดในการบันทึกข้อมูล", true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  navBtn.addEventListener("click", () => setEntryMode(true));
  backBtn?.addEventListener("click", () => setEntryMode(false));
  checkBtn?.addEventListener("click", checkConnection);

  document.querySelectorAll(".nav-list .nav-item").forEach((item) => {
    if (item === navBtn || item.id === "print-report-nav") return;
    item.addEventListener("click", () => {
      if (document.body.classList.contains("entry-mode")) {
        setEntryMode(false);
      }
    });
  });

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => setActiveForm(tab.dataset.entryTab));
  });

  document.getElementById("entry-ov-code")?.addEventListener("change", syncOverviewStationName);

  document.getElementById("entry-ev-downtime")?.addEventListener("input", (event) => {
    const dt = Number(event.target.value);
    const avInput = document.getElementById("entry-ev-availability");
    if (avInput && Number.isFinite(dt) && dt >= 0 && dt <= 1440) {
      const pct = Math.max(0, Math.min(100, ((1440 - dt) / 1440) * 100));
      avInput.value = pct.toFixed(6);
    }
  });

  forms["event-log"]?.addEventListener("submit", (event) => {
    event.preventDefault();
    submitForm("event-log", {
      system: document.getElementById("entry-ev-system")?.value,
      date: document.getElementById("entry-ev-date")?.value,
      availability: Number(document.getElementById("entry-ev-availability")?.value),
      downtime: Number(document.getElementById("entry-ev-downtime")?.value),
      note: document.getElementById("entry-ev-note")?.value
    });
  });

  forms.overview?.addEventListener("submit", (event) => {
    event.preventDefault();
    submitForm("overview", {
      code: document.getElementById("entry-ov-code")?.value,
      name: document.getElementById("entry-ov-name")?.value,
      status: document.getElementById("entry-ov-status")?.value,
      alarmCount: Number(document.getElementById("entry-ov-alarm")?.value || 0),
      checked: document.getElementById("entry-ov-checked")?.value,
      note: document.getElementById("entry-ov-note")?.value
    });
  });

  forms["fixed-station"]?.addEventListener("submit", (event) => {
    event.preventDefault();
    submitForm("fixed-station", {
      province: document.getElementById("entry-fs-province")?.value,
      code: document.getElementById("entry-fs-code")?.value,
      name: document.getElementById("entry-fs-name")?.value,
      status: document.getElementById("entry-fs-status")?.value,
      detail: document.getElementById("entry-fs-detail")?.value
    });
  });

  const openSheetBtn = document.getElementById("open-sheet-button");
  const pwdDialog = document.getElementById("sheet-password-dialog");
  const pwdForm = document.getElementById("sheet-password-form");
  const pwdInput = document.getElementById("sheet-password-input");
  const pwdError = document.getElementById("sheet-password-error");
  const pwdClose = document.getElementById("sheet-password-close");
  const pwdCancel = document.getElementById("sheet-password-cancel");
  const pwdSubmit = document.getElementById("sheet-password-submit");
  let liveSheetUrl = "";
  let sheetPasswordRequired = false;

  function applySheetUrl(url) {
    if (!url || !openSheetBtn) return;
    liveSheetUrl = url;
    openSheetBtn.href = url;
  }

  function openPasswordDialog() {
    if (!pwdDialog) return;
    if (pwdError) {
      pwdError.hidden = true;
      pwdError.textContent = "";
    }
    if (pwdInput) pwdInput.value = "";
    if (typeof pwdDialog.showModal === "function") pwdDialog.showModal();
    else pwdDialog.setAttribute("open", "");
    window.setTimeout(() => pwdInput?.focus(), 20);
  }

  function closePasswordDialog() {
    if (!pwdDialog) return;
    if (typeof pwdDialog.close === "function") pwdDialog.close();
    else pwdDialog.removeAttribute("open");
  }

  function excelSerialToIso(value) {
    if (typeof value === "number" && value > 30000) {
      const utcMs = Math.round((value - 25569) * 86400 * 1000);
      return new Date(utcMs).toISOString().slice(0, 10);
    }
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return "";
  }

  function applyOverviewRows(overview) {
    if (!Array.isArray(overview) || overview.length < 4) return;
    const systems = window.dashboardData?.systems || [];
    systems.forEach((system) => {
      const row = overview.find((cells) => String(cells?.[20] ?? "").trim() === system.id);
      const status = String(row?.[22] ?? "");
      if (/ปกติ|normal|online|operational|healthy|\bok\b/i.test(status)) system.status = "online";
      if (/ควรตรวจสอบ|warning|unstable|check/i.test(status)) system.status = "warning";
      if (/ขัดข้อง|down|offline|failed|critical/i.test(status)) system.status = "down";
    });

    const stations = window.dashboardData?.stations;
    const getStatus = window.stationStatusFromOverviewRow;
    const getAlarmCount = window.stationAlarmCountFromOverviewRow;
    if (!Array.isArray(stations) || typeof getStatus !== "function" || typeof getAlarmCount !== "function") return;

    const gatewayIndex = { value: 0 };
    const importedStations = overview
      .slice(3)
      .filter((row) => /^(BS-\d+|AGW)$/i.test(String(row?.[0] ?? "").trim()))
      .map((row) => {
        const code = String(row[0]).trim();
        const gateway = /^AGW$/i.test(code);
        const displayCode = gateway ? "AGW-" + String(++gatewayIndex.value).padStart(2, "0") : code;
        return {
          type: gateway ? "gateway" : "base",
          code: displayCode,
          name: String(row[1] ?? "").trim(),
          device: gateway ? "Analog Gateway" : "Base Station",
          checked: "ล่าสุด",
          status: getStatus(row),
          alarmCount: getAlarmCount(row)
        };
      });

    if (importedStations.length) {
      stations.splice(0, stations.length, ...importedStations);
    }
  }

  function applyEventLogRows(eventLog) {
    if (!Array.isArray(eventLog) || eventLog.length < 2) return;
    const headers = eventLog[0].map((h) => String(h ?? "").trim());
    const idxSys = headers.findIndex((h) => /^system$/i.test(h));
    const idxDate = headers.findIndex((h) => /^date$/i.test(h));
    const idxOnline = headers.findIndex((h) => /online/i.test(h));
    const idxDown = headers.findIndex((h) => /down\s*time/i.test(h));
    if (idxSys < 0 || idxDate < 0) return;

    const rows = eventLog
      .slice(1)
      .map((row) => {
        const system = String(row?.[idxSys] ?? "").trim();
        const date = excelSerialToIso(row?.[idxDate]);
        if (!system || !date) return null;
        const availability = Number(row?.[idxOnline]);
        const downtime = Number(row?.[idxDown]);
        return {
          system,
          date,
          availability: Number.isFinite(availability) ? availability : 100,
          downtime: Number.isFinite(downtime) ? downtime : 0
        };
      })
      .filter(Boolean);

    if (!rows.length) return;
    window.dashboardData.events.rows = rows;
    const avg = rows.reduce((sum, r) => sum + r.availability, 0) / rows.length;
    const totalDown = rows.reduce((sum, r) => sum + r.downtime, 0);
    window.dashboardData.summary = {
      ...(window.dashboardData.summary || {}),
      averageAvailability: avg,
      totalDowntime: totalDown
    };
  }

  async function syncDashboardFromSheets(showStatusToast = false) {
    try {
      const response = await fetch(`${API_URL}?action=dashboard`, { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || `เชื่อมต่อไม่สำเร็จ (${response.status})`);
      }

      statusChecked = true;
      sheetPasswordRequired = Boolean(data.passwordRequired);
      if (sheetPasswordRequired) {
        liveSheetUrl = "";
        if (openSheetBtn) openSheetBtn.href = "#";
      } else {
        applySheetUrl(data.sheetUrl);
      }
      if (passwordWrap) passwordWrap.hidden = !sheetPasswordRequired;
      const sheetCount = Array.isArray(data.sheets) ? data.sheets.length : 0;
      setConnectionStatus(`เชื่อมต่อแล้ว: ${data.title || "Google Sheets"} (${sheetCount} ชีต)`, "ok");

      applyOverviewRows(data.overview);
      applyEventLogRows(data.eventLog);
      if (Array.isArray(data.fixedStation) && data.fixedStation.length && typeof window.applyFixedStationMatrix === "function") {
        window.applyFixedStationMatrix(data.fixedStation);
      }
      if (data.title) window.dashboardData.source = `${data.title} (Google Sheets)`;

      window.renderSystems?.();
      window.renderStations?.();
      window.renderDateOptions?.();
      window.renderDataSourceName?.();
      window.renderDataSourceRange?.();
      window.renderReport?.("daily");
      window.updateSidebarStatus?.();

      const lastUpdated = document.getElementById("last-updated");
      if (lastUpdated) {
        const now = new Date();
        const dateText = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
          day: "numeric",
          month: "short",
          year: "numeric"
        }).format(now);
        const timeText = new Intl.DateTimeFormat("th-TH", {
          hour: "2-digit",
          minute: "2-digit"
        }).format(now);
        lastUpdated.textContent = `อัปเดตล่าสุด ${dateText} ${timeText} (Google Sheets)`;
      }

      if (showStatusToast) {
        const toast = document.getElementById("toast");
        if (toast) {
          toast.textContent = "อัปเดตข้อมูลล่าสุดจาก Google Sheets แล้ว";
          toast.classList.add("show");
          window.setTimeout(() => toast.classList.remove("show"), 2600);
        }
      }
    } catch (error) {
      setConnectionStatus("ยังไม่พร้อมเชื่อมต่อ API", "error");
      if (showStatusToast) {
        showFeedback("ดึงข้อมูลจาก Google Sheets ไม่สำเร็จ: " + (error.message || ""), true);
      }
    }
  }

  openSheetBtn?.addEventListener("click", (event) => {
    if (sheetPasswordRequired || !liveSheetUrl) {
      event.preventDefault();
      openPasswordDialog();
    }
  });

  pwdClose?.addEventListener("click", closePasswordDialog);
  pwdCancel?.addEventListener("click", closePasswordDialog);
  pwdDialog?.addEventListener("click", (event) => {
    if (event.target === pwdDialog) closePasswordDialog();
  });

  pwdForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = pwdInput?.value || "";
    if (!password) return;
    if (pwdSubmit) pwdSubmit.disabled = true;
    if (pwdError) {
      pwdError.hidden = true;
      pwdError.textContent = "";
    }
    // Open the tab synchronously during the click/submit gesture so popup blockers do not suppress it.
    const popup = window.open("", "_blank");
    if (popup) popup.opener = null;
    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-entry-password": password
        },
        body: JSON.stringify({ action: "unlock-sheet" })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok || !result.sheetUrl) {
        throw new Error(result.error || "รหัสผ่านไม่ถูกต้อง");
      }
      closePasswordDialog();
      if (popup && !popup.closed) {
        popup.location.href = result.sheetUrl;
      } else {
        window.location.assign(result.sheetUrl);
      }
    } catch (error) {
      if (popup && !popup.closed) popup.close();
      if (pwdError) {
        pwdError.textContent = error.message || "รหัสผ่านไม่ถูกต้อง";
        pwdError.hidden = false;
      }
    } finally {
      if (pwdSubmit) pwdSubmit.disabled = false;
    }
  });

  window.syncDashboardFromSheets = syncDashboardFromSheets;
  setActiveForm(activeFormKey);
  syncDashboardFromSheets(false);
})();
