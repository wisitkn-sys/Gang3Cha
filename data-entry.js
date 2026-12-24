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

  setActiveForm(activeFormKey);
})();
