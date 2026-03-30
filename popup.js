const DEFAULT_SETTINGS = {
  toEmails: "",
  approverName: "",
  senderName: "",
  department: "",
  threshold: 2,
  scheduleStart: "08:00",
  scheduleEnd: "17:30",
  subjectTemplate: "Xác nhận thông tin nghỉ phép {{month}}"
};

const REASON_OPTIONS = [
  "Bị ốm",
  "Bận việc cá nhân",
  "Khác",
  "Nghỉ khám thai",
  "Nghỉ vợ sinh",
  "Nghỉ việc gia đình (bố/mẹ chồng/vợ mất)",
  "Nghỉ việc gia đình (mẹ mất)",
  "Đi muộn - xin nghỉ phép",
  "Nghỉ cưới",
  "Nghỉ sinh lý nữ"
];
const PRELOADED_SELECTION_KEY = "preloadedAttendanceSelection";

const state = {
  settings: { ...DEFAULT_SETTINGS },
  records: [],
  months: [],
  selectedMonth: "",
  edits: {}
};

const elements = {
  loadButton: document.getElementById("loadButton"),
  composeButton: document.getElementById("composeButton"),
  status: document.getElementById("status"),
  monthSelect: document.getElementById("monthSelect"),
  monthStats: document.getElementById("monthStats"),
  summary: document.getElementById("summary"),
  records: document.getElementById("records"),
  selectAllButton: document.getElementById("selectAllButton"),
  clearAllButton: document.getElementById("clearAllButton"),
  subjectPreview: document.getElementById("subjectPreview"),
  bodyPreview: document.getElementById("bodyPreview"),
  toEmails: document.getElementById("toEmails"),
  approverName: document.getElementById("approverName"),
  senderName: document.getElementById("senderName"),
  department: document.getElementById("department"),
  threshold: document.getElementById("threshold"),
  scheduleStart: document.getElementById("scheduleStart"),
  scheduleEnd: document.getElementById("scheduleEnd"),
  subjectTemplate: document.getElementById("subjectTemplate")
};

function setStatus(message, isError = false) {
  elements.status.textContent = message;
  elements.status.style.color = isError ? "#b91c1c" : "#475569";
}

function monthLabel(isoMonth) {
  const [year, month] = isoMonth.split("-");
  return `tháng ${Number(month)}/${year}`;
}

function withLunchBreak(startMinutes, endMinutes) {
  const lunchStart = 12 * 60;
  const lunchEnd = 13 * 60;
  if (!startMinutes || !endMinutes || endMinutes <= startMinutes) {
    return 0;
  }
  let total = endMinutes - startMinutes;
  total -= Math.max(0, Math.min(endMinutes, lunchEnd) - Math.max(startMinutes, lunchStart));
  return Math.max(total, 0);
}

function parseMinutes(value) {
  if (!value || value === "00:00") {
    return 0;
  }
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function ceilHalfHour(minutes) {
  return Math.ceil(minutes / 30) * 30;
}

function formatHourText(minutes) {
  const rounded = ceilHalfHour(minutes);
  const hours = rounded / 60;
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1).replace(".0", "")}h`;
}

function buildReasonDescription(record, reason) {
  const normalized = record.warning.toLowerCase();
  const start = state.settings.scheduleStart;
  const end = state.settings.scheduleEnd;
  const reasonText = reason ? ` - ${reason}` : "";

  if (normalized.includes("both late and early leave")) {
    const lateMinutes = withLunchBreak(parseMinutes(start), parseMinutes(record.checkIn));
    const earlyMinutes = parseMinutes(record.checkOut) > 0 ? Math.max(parseMinutes(end) - parseMinutes(record.checkOut), 0) : 0;
    return `Đi muộn ${formatHourText(lateMinutes)} (${start} - ${record.checkIn}), về sớm ${formatHourText(earlyMinutes)} (${record.checkOut} - ${end})${reasonText}`;
  }

  if (normalized.includes("late")) {
    const lateMinutes = withLunchBreak(parseMinutes(start), parseMinutes(record.checkIn));
    return `Nghỉ ${formatHourText(lateMinutes)} (${start} - ${record.checkIn})${reasonText || " - em xin phép đến muộn ạ"}`;
  }

  if (normalized.includes("early leave")) {
    const earlyMinutes = parseMinutes(record.checkOut) > 0 ? Math.max(parseMinutes(end) - parseMinutes(record.checkOut), 0) : 0;
    return `Nghỉ ${formatHourText(earlyMinutes)} (${record.checkOut} - ${end})${reasonText || " - em xin phép về sớm ạ"}`;
  }

  if (normalized.includes("absent")) {
    return `Nghỉ 1 ngày${reasonText || " - em xin phép nghỉ ạ"}`;
  }

  return `${record.warning}${reasonText}`;
}

function buildDefaultDescription(record) {
  return buildReasonDescription(record, "");
}

function hydrateAttendance(response, sourceLabel) {
  if (!state.settings.senderName && response.employee) {
    elements.senderName.value = response.employee;
    state.settings.senderName = response.employee;
  }
  if (!state.settings.department && response.department) {
    elements.department.value = response.department;
    state.settings.department = response.department;
  }

  state.records = response.records || [];
  state.months = response.months || [];
  state.selectedMonth = state.months[0]?.value || "";

  renderMonthOptions();
  refreshDerivedData();
  setStatus(`Đã load ${state.records.length} bản ghi cảnh báo${sourceLabel ? ` từ ${sourceLabel}` : ""}.`);
}

async function loadSettings() {
  const saved = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  state.settings = { ...DEFAULT_SETTINGS, ...saved };

  Object.entries(DEFAULT_SETTINGS).forEach(([key]) => {
    const element = elements[key];
    if (!element) {
      return;
    }
    element.value = state.settings[key];
  });
}

async function saveSettings() {
  state.settings = {
    toEmails: elements.toEmails.value.trim(),
    approverName: elements.approverName.value.trim(),
    senderName: elements.senderName.value.trim(),
    department: elements.department.value.trim(),
    threshold: Number(elements.threshold.value || DEFAULT_SETTINGS.threshold),
    scheduleStart: elements.scheduleStart.value || DEFAULT_SETTINGS.scheduleStart,
    scheduleEnd: elements.scheduleEnd.value || DEFAULT_SETTINGS.scheduleEnd,
    subjectTemplate: elements.subjectTemplate.value.trim() || DEFAULT_SETTINGS.subjectTemplate
  };
  await chrome.storage.sync.set(state.settings);
  refreshDerivedData();
}

async function consumePreloadedSelection() {
  const stored = await chrome.storage.local.get(PRELOADED_SELECTION_KEY);
  const payload = stored[PRELOADED_SELECTION_KEY];
  if (!payload?.ok) {
    return false;
  }

  await chrome.storage.local.remove(PRELOADED_SELECTION_KEY);
  hydrateAttendance(payload, "các dòng đã chọn trên OPMS");
  return true;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendMessageToTab(tabId, message) {
  return chrome.tabs.sendMessage(tabId, message);
}

async function ensureContentScript(tab) {
  try {
    await sendMessageToTab(tab.id, { type: "ping" });
    return;
  } catch (error) {
    const message = String(error?.message || "");
    if (!message.includes("Could not establish connection")) {
      throw error;
    }
  }

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["content.js"]
  });
}

async function loadAttendance() {
  const tab = await getActiveTab();
  if (!tab?.id || !tab.url?.startsWith("https://opms.insight.hblab.co.jp/")) {
    setStatus("Mở đúng trang OPMS Attendances trước khi load dữ liệu.", true);
    return;
  }

  let response;
  try {
    await ensureContentScript(tab);
    response = await sendMessageToTab(tab.id, { type: "extract-attendance" });
  } catch (_error) {
    setStatus("Không kết nối được với trang OPMS. Hãy reload tab OPMS rồi thử lại.", true);
    return;
  }

  if (!response?.ok) {
    if (response?.reason === "no-table") {
      setStatus("Tab hiện tại không có bảng dữ liệu. Hãy mở đúng trang Attendances trong OPMS.", true);
      return;
    }
    if (response?.reason === "not-attendance-table") {
      setStatus("Bạn đang ở OPMS nhưng chưa mở đúng bảng Attendances.", true);
      return;
    }
    if (response?.reason === "no-rows") {
      setStatus("Trang Attendances hiện tại không có dòng dữ liệu nào.", true);
      return;
    }
    if (response?.reason === "no-warning-records") {
      setStatus("Trang Attendances có dữ liệu nhưng chưa có dòng warning để tạo mail.", true);
      return;
    }
    setStatus("Không đọc được dữ liệu từ trang hiện tại.", true);
    return;
  }

  await saveSettings();
  hydrateAttendance(response, "OPMS");
}

function renderMonthOptions() {
  elements.monthSelect.innerHTML = "";
  state.months.forEach((month) => {
    const option = document.createElement("option");
    option.value = month.value;
    option.textContent = month.label;
    elements.monthSelect.appendChild(option);
  });
  elements.monthSelect.value = state.selectedMonth;
}

function selectedRecords() {
  return state.records
    .filter((record) => record.isoMonth === state.selectedMonth)
    .map((record) => {
      const edit = state.edits[record.id] || {};
      return {
        ...record,
        selected: edit.selected ?? true,
        reason: edit.reason ?? "",
        description: edit.description ?? buildDefaultDescription(record)
      };
    });
}

function buildSubject() {
  return state.settings.subjectTemplate.replace("{{month}}", monthLabel(state.selectedMonth || new Date().toISOString().slice(0, 7)));
}

function buildBody(records) {
  const approverName = state.settings.approverName || "[Tên người duyệt]";
  const senderName = state.settings.senderName || "[Tên người gửi]";
  const department = state.settings.department || "[Bộ phận]";

  const lines = records
    .filter((record) => record.selected)
    .map((record) => `- Ngày ${record.date} - ${record.description}`);

  return [
    `Dear anh ${approverName}`,
    "",
    `Em là: ${senderName}`,
    `Bộ phận: ${department}`,
    "Em gửi mail này để xin anh xác nhận giúp em thông tin nghỉ phép như sau:",
    ...lines,
    "Xin cảm ơn."
  ].join("\n");
}

function warningKey(warning) {
  const normalized = warning.toLowerCase();
  if (normalized.includes("absent")) {
    return "absent";
  }
  if (normalized.includes("early")) {
    return "early";
  }
  if (normalized.includes("late")) {
    return "late";
  }
  return "other";
}

function warningBadgeClass(warning) {
  const key = warningKey(warning);
  return key === "other" ? "badge" : `badge ${key}`;
}

function renderStats(records, selectedCount) {
  elements.monthStats.innerHTML = "";

  const counts = records.reduce(
    (acc, record) => {
      acc.total += 1;
      acc[warningKey(record.warning)] += 1;
      return acc;
    },
    { total: 0, late: 0, absent: 0, early: 0, other: 0 }
  );

  const cards = [
    { label: "Đang chọn", value: selectedCount },
    { label: "Đi muộn", value: counts.late },
    { label: "Vắng mặt", value: counts.absent },
    { label: "Về sớm/khác", value: counts.early + counts.other }
  ];

  cards.forEach((card) => {
    const node = document.createElement("div");
    node.className = "stat-card";
    node.innerHTML = `<strong>${card.value}</strong><span>${card.label}</span>`;
    elements.monthStats.appendChild(node);
  });
}

function refreshDerivedData() {
  const monthRecords = selectedRecords();
  const chosen = monthRecords.filter((item) => item.selected);
  const threshold = Number(state.settings.threshold || 2);
  const needsEmail = chosen.length > threshold;

  renderStats(monthRecords, chosen.length);

  elements.summary.textContent = state.selectedMonth
    ? `${monthLabel(state.selectedMonth)} có ${chosen.length}/${monthRecords.length} dòng đang chọn. ${needsEmail ? "Đã vượt ngưỡng, nên gửi mail." : "Chưa vượt ngưỡng gửi mail."}`
    : "Chưa có dữ liệu.";

  const subject = buildSubject();
  const body = buildBody(monthRecords);
  elements.subjectPreview.value = subject;
  elements.bodyPreview.value = body;
  elements.composeButton.disabled = !state.selectedMonth || chosen.length === 0;
  elements.selectAllButton.disabled = monthRecords.length === 0;
  elements.clearAllButton.disabled = monthRecords.length === 0;

  renderRecords(monthRecords);
}

function renderRecords(records) {
  elements.records.innerHTML = "";
  if (!records.length) {
    const empty = document.createElement("p");
    empty.className = "muted empty-state";
    empty.textContent = "Không có bản ghi cảnh báo trong tháng đã chọn.";
    elements.records.appendChild(empty);
    return;
  }

  records.forEach((record) => {
    const wrapper = document.createElement("article");
    wrapper.className = "record";

    const head = document.createElement("div");
    head.className = "record-head";

    const main = document.createElement("div");
    main.className = "record-main";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "record-toggle";
    checkbox.checked = record.selected;
    checkbox.addEventListener("change", () => {
      state.edits[record.id] = {
        ...(state.edits[record.id] || {}),
        selected: checkbox.checked,
        description: textarea.value.trim()
      };
      refreshDerivedData();
    });

    const meta = document.createElement("div");
    meta.className = "record-meta";

    const title = document.createElement("p");
    title.className = "record-title";
    title.textContent = record.date;

    const subtitle = document.createElement("p");
    subtitle.className = "record-subtitle";
    subtitle.textContent = `Check in ${record.checkIn} | Check out ${record.checkOut}`;

    meta.append(title, subtitle);
    main.append(checkbox, meta);

    const badge = document.createElement("span");
    badge.className = warningBadgeClass(record.warning);
    badge.textContent = record.warning;

    head.append(main, badge);

    const body = document.createElement("div");
    body.className = "record-body";

    const field = document.createElement("label");
    field.className = "record-body-main";
    const controls = document.createElement("div");
    controls.className = "record-controls";

    const reasonField = document.createElement("label");
    const reasonLabel = document.createElement("span");
    reasonLabel.className = "field-label";
    reasonLabel.textContent = "Lý do";

    const reasonSelect = document.createElement("select");
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Chọn lý do nhanh...";
    reasonSelect.appendChild(placeholder);

    REASON_OPTIONS.forEach((reason) => {
      const option = document.createElement("option");
      option.value = reason;
      option.textContent = reason;
      reasonSelect.appendChild(option);
    });
    reasonSelect.value = record.reason;
    reasonSelect.addEventListener("change", () => {
      const nextDescription = buildReasonDescription(record, reasonSelect.value);
      textarea.value = nextDescription;
      state.edits[record.id] = {
        ...(state.edits[record.id] || {}),
        selected: checkbox.checked,
        reason: reasonSelect.value,
        description: nextDescription
      };
      refreshDerivedData();
    });
    reasonField.append(reasonLabel, reasonSelect);

    const fieldLabel = document.createElement("span");
    fieldLabel.className = "field-label";
    fieldLabel.textContent = "Nội dung";

    const textarea = document.createElement("input");
    textarea.type = "text";
    textarea.className = "record-description";
    textarea.value = record.description;
    textarea.placeholder = "Nội dung mail cho dòng này";
    textarea.addEventListener("input", () => {
      state.edits[record.id] = {
        ...(state.edits[record.id] || {}),
        selected: checkbox.checked,
        reason: reasonSelect.value,
        description: textarea.value
      };
      refreshDerivedData();
    });

    controls.append(reasonField);
    field.append(fieldLabel, textarea);
    body.append(controls, field);
    wrapper.append(head, body);
    elements.records.appendChild(wrapper);
  });
}

async function composeDraft() {
  const monthRecords = selectedRecords().filter((record) => record.selected);
  if (!monthRecords.length) {
    setStatus("Chọn ít nhất 1 dòng trước khi mở Gmail draft.", true);
    return;
  }

  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: state.settings.toEmails,
    su: buildSubject(),
    body: buildBody(selectedRecords())
  });

  await chrome.tabs.create({
    url: `https://mail.google.com/mail/?${params.toString()}`
  });
}

function bindEvents() {
  elements.loadButton.addEventListener("click", loadAttendance);
  elements.composeButton.addEventListener("click", composeDraft);
  elements.selectAllButton.addEventListener("click", () => {
    selectedRecords().forEach((record) => {
      state.edits[record.id] = {
        ...(state.edits[record.id] || {}),
        selected: true,
        description: state.edits[record.id]?.description ?? record.description
      };
    });
    refreshDerivedData();
  });
  elements.clearAllButton.addEventListener("click", () => {
    selectedRecords().forEach((record) => {
      state.edits[record.id] = {
        ...(state.edits[record.id] || {}),
        selected: false,
        description: state.edits[record.id]?.description ?? record.description
      };
    });
    refreshDerivedData();
  });
  elements.monthSelect.addEventListener("change", () => {
    state.selectedMonth = elements.monthSelect.value;
    refreshDerivedData();
  });

  [
    elements.toEmails,
    elements.approverName,
    elements.senderName,
    elements.department,
    elements.threshold,
    elements.scheduleStart,
    elements.scheduleEnd,
    elements.subjectTemplate
  ].forEach((element) => {
    element.addEventListener("change", saveSettings);
  });
}

async function init() {
  await loadSettings();
  bindEvents();
  refreshDerivedData();
  await consumePreloadedSelection();
}

init();
