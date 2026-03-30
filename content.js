(function () {
  const DEFAULT_START = "08:00";
  const DEFAULT_END = "17:30";
  const LUNCH_START = 12 * 60;
  const LUNCH_END = 13 * 60;
  const QUICK_LOAD_BUTTON_CLASS = "opms-mailer-quickload";
  const TOAST_ID = "opms-mailer-toast";
  const PRELOADED_SELECTION_KEY = "preloadedAttendanceSelection";

  function textOf(element) {
    return (element?.textContent || "").replace(/\s+/g, " ").trim();
  }

  function ensureStyles() {
    if (document.getElementById("opms-mailer-style")) {
      return;
    }

    const style = document.createElement("style");
    style.id = "opms-mailer-style";
    style.textContent = `
      .${QUICK_LOAD_BUTTON_CLASS} {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 6px 10px;
        border: 1px solid #99b8ff;
        border-radius: 8px;
        background: #eef4ff;
        color: #2445a8;
        font-size: 11px;
        font-weight: 700;
        line-height: 1.4;
        cursor: pointer;
      }

      .${QUICK_LOAD_BUTTON_CLASS}:hover {
        background: #dce8ff;
      }

      #${TOAST_ID} {
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 99999;
        max-width: 320px;
        padding: 10px 12px;
        border-radius: 12px;
        border: 1px solid #cfe0f5;
        background: rgba(255, 255, 255, 0.98);
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.14);
        color: #19324a;
        font-size: 12px;
        line-height: 1.5;
      }

      #${TOAST_ID}.is-error {
        border-color: #f2b8b5;
        background: #fff5f5;
        color: #a61b1b;
      }
    `;
    document.head.appendChild(style);
  }

  function showToast(message, isError = false) {
    ensureStyles();

    let toast = document.getElementById(TOAST_ID);
    if (!toast) {
      toast = document.createElement("div");
      toast.id = TOAST_ID;
      document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.className = isError ? "is-error" : "";
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toast.remove();
    }, 3200);
  }

  function parseMinutes(value) {
    if (!value || value === "00:00") {
      return 0;
    }
    const match = value.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) {
      return 0;
    }
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function formatDateToIso(ddmmyyyy) {
    const match = ddmmyyyy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) {
      return "";
    }
    return `${match[3]}-${match[2]}-${match[1]}`;
  }

  function formatMonthLabel(isoMonth) {
    const [year, month] = isoMonth.split("-");
    return `tháng ${Number(month)}/${year}`;
  }

  function ceilHalfHour(minutes) {
    return Math.ceil(minutes / 30) * 30;
  }

  function formatHourText(minutes) {
    const rounded = ceilHalfHour(minutes);
    const hours = rounded / 60;
    return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1).replace(".0", "")}h`;
  }

  function formatTime(minutes) {
    const hh = Math.floor(minutes / 60)
      .toString()
      .padStart(2, "0");
    const mm = (minutes % 60).toString().padStart(2, "0");
    return `${hh}:${mm}`;
  }

  function workingMinutesBetween(startMinutes, endMinutes) {
    if (!startMinutes || !endMinutes || endMinutes <= startMinutes) {
      return 0;
    }

    let total = endMinutes - startMinutes;
    const lunchOverlap = Math.max(0, Math.min(endMinutes, LUNCH_END) - Math.max(startMinutes, LUNCH_START));
    total -= lunchOverlap;
    return Math.max(total, 0);
  }

  function buildDefaultDescription(record, scheduleStart, scheduleEnd) {
    const startMinutes = parseMinutes(scheduleStart || DEFAULT_START);
    const endMinutes = parseMinutes(scheduleEnd || DEFAULT_END);
    const warning = record.warning.toLowerCase();

    if (warning.includes("both late and early leave")) {
      const lateMinutes = workingMinutesBetween(startMinutes, record.checkInMinutes);
      const earlyMinutes = record.checkOutMinutes > 0 ? Math.max(endMinutes - record.checkOutMinutes, 0) : 0;
      return [
        `Đi muộn ${formatHourText(lateMinutes)} (${formatTime(startMinutes)} - ${record.checkIn})`,
        `về sớm ${formatHourText(earlyMinutes)} (${record.checkOut} - ${formatTime(endMinutes)})`
      ].join(", ");
    }

    if (warning.includes("late")) {
      const lateMinutes = workingMinutesBetween(startMinutes, record.checkInMinutes);
      return `Nghỉ ${formatHourText(lateMinutes)} (${formatTime(startMinutes)} - ${record.checkIn}) - em xin phép đến muộn ạ`;
    }

    if (warning.includes("early leave")) {
      const earlyMinutes = record.checkOutMinutes > 0 ? Math.max(endMinutes - record.checkOutMinutes, 0) : 0;
      return `Nghỉ ${formatHourText(earlyMinutes)} (${record.checkOut} - ${formatTime(endMinutes)}) - em xin phép về sớm ạ`;
    }

    if (warning.includes("absent")) {
      return "Nghỉ 1 ngày - em xin phép nghỉ ạ";
    }

    return `${record.warning} - vui lòng cập nhật lý do`;
  }

  function getAttendanceTable() {
    const table = document.querySelector("table.o_list_view");
    if (!table) {
      return { ok: false, reason: "no-table" };
    }

    const headers = Array.from(table.querySelectorAll("thead th")).map((node) => textOf(node).toLowerCase());
    const isAttendanceTable =
      headers.includes("date") &&
      headers.includes("check in") &&
      headers.includes("check out") &&
      headers.includes("warning");

    if (!isAttendanceTable) {
      return {
        ok: false,
        reason: "not-attendance-table"
      };
    }

    return { ok: true, table };
  }

  function extractAttendanceRows(options = {}) {
    const tableState = getAttendanceTable();
    if (!tableState.ok) {
      return tableState;
    }

    const { selectedOnly = false } = options;
    const table = tableState.table;

    const rows = Array.from(table.querySelectorAll("tbody tr"));
    const profileName = textOf(document.querySelector(".oe_topbar_name"));
    if (!rows.length) {
      return {
        ok: false,
        reason: "no-rows"
      };
    }

    const records = rows
      .map((row) => {
        const cells = row.querySelectorAll("td");
        if (cells.length < 8) {
          return null;
        }

        const rowChecked = Boolean(cells[0]?.querySelector('input[type="checkbox"]')?.checked);
        if (selectedOnly && !rowChecked) {
          return null;
        }

        const code = textOf(cells[1]);
        const employee = textOf(cells[2]);
        const department = textOf(cells[3]);
        const date = textOf(cells[4]);
        const checkIn = textOf(cells[5]);
        const checkOut = textOf(cells[6]);
        const warning = textOf(cells[7]);

        if (!warning) {
          return null;
        }

        const isoDate = formatDateToIso(date);
        if (!isoDate) {
          return null;
        }

        return {
          id: `${isoDate}-${warning}-${checkIn}-${checkOut}`,
          code,
          employee,
          department,
          date,
          isoDate,
          isoMonth: isoDate.slice(0, 7),
          checkIn,
          checkOut,
          checkInMinutes: parseMinutes(checkIn),
          checkOutMinutes: parseMinutes(checkOut),
          warning,
          defaultDescription: buildDefaultDescription(
            {
              warning,
              checkIn,
              checkOut,
              checkInMinutes: parseMinutes(checkIn),
              checkOutMinutes: parseMinutes(checkOut)
            },
            DEFAULT_START,
            DEFAULT_END
          )
        };
      })
      .filter(Boolean);

    if (selectedOnly && !records.length) {
      return {
        ok: false,
        reason: "no-selected-warning-records"
      };
    }

    if (!records.length) {
      return {
        ok: false,
        reason: "no-warning-records"
      };
    }

    const employee = records[0]?.employee || profileName || "";
    const department = records[0]?.department || "";
    const months = Array.from(new Set(records.map((item) => item.isoMonth))).sort().reverse();

    return {
      ok: true,
      pageTitle: document.title,
      employee,
      department,
      profileName,
      source: selectedOnly ? "selected" : "all",
      months: months.map((month) => ({
        value: month,
        label: formatMonthLabel(month)
      })),
      records
    };
  }

  async function preloadSelectedRows() {
    const response = extractAttendanceRows({ selectedOnly: true });
    if (!response.ok) {
      if (response.reason === "no-selected-warning-records") {
        showToast("Chưa có dòng warning nào được tick để nạp nhanh.", true);
        return false;
      }
      if (response.reason === "no-table") {
        showToast("Trang hiện tại không có bảng Attendances.", true);
        return false;
      }
      if (response.reason === "not-attendance-table") {
        showToast("Bạn chưa mở đúng bảng Attendances.", true);
        return false;
      }
      showToast("Không lấy được dữ liệu đã chọn.", true);
      return false;
    }

    await chrome.storage.local.set({
      [PRELOADED_SELECTION_KEY]: {
        ...response,
        createdAt: Date.now()
      }
    });

    showToast(`Đã nạp ${response.records.length} dòng đã chọn. Đang mở preview mail.`);
    return true;
  }

  function removeHeaderButtons() {
    document.querySelectorAll(`thead .${QUICK_LOAD_BUTTON_CLASS}`).forEach((node) => node.remove());
  }

  async function openPreviewPage() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "open-preview-window" });
      if (!response?.ok) {
        showToast("Không mở được cửa sổ preview từ extension.", true);
      }
    } catch (_error) {
      showToast("Không mở được cửa sổ preview từ extension.", true);
    }
  }

  function injectQuickLoadButton() {
    const tableState = getAttendanceTable();
    if (!tableState.ok) {
      return;
    }

    ensureStyles();
    removeHeaderButtons();

    const cpLeft = document.querySelector(".o_cp_left");
    if (!cpLeft) {
      return;
    }

    let button = document.querySelector(`.o_cp_left > .${QUICK_LOAD_BUTTON_CLASS}`);
    if (button) {
      if (cpLeft.firstElementChild !== button) {
        cpLeft.prepend(button);
      }
      return;
    }

    button = document.createElement("button");
    button.type = "button";
    button.className = QUICK_LOAD_BUTTON_CLASS;
    button.textContent = "Preview mail";
    button.title = "Lấy nhanh các dòng đang tick và mở preview mail";
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const loaded = await preloadSelectedRows();
      if (loaded) {
        await openPreviewPage();
      }
    });

    cpLeft.prepend(button);
  }

  function startHeaderInjectionWatcher() {
    injectQuickLoadButton();

    const observer = new MutationObserver(() => {
      injectQuickLoadButton();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "ping") {
      sendResponse({ ok: true });
      return true;
    }

    if (message?.type === "extract-attendance") {
      sendResponse(extractAttendanceRows());
      return true;
    }
    return false;
  });

  startHeaderInjectionWatcher();
})();
