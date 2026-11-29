(function () {
  "use strict";

  if (!guard([APP_ROLES.OWNER])) return;

  const $ = (id) => document.getElementById(id);
  const form = $("excuse-filters");
  const date = $("excuse-date");
  const typeFilter = $("excuse-filter-type");
  const search = $("excuse-search");
  const load = $("load-excuses");
  const status = $("excuses-status");
  const results = $("excuses-results");
  const rows = $("excuses-rows");
  const table = $("excuses-table-wrap");
  const typeLabels = { absence: "عذر غياب", late: "عذر تأخير", unexcused: "غياب بلا عذر" };
  const numberFormat = new Intl.NumberFormat("ar-SY");
  let report = null;

  function normalizeSearch(value) {
    return value.trim().toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآ]/g, "ا");
  }

  function createRow(record) {
    const row = document.createElement("tr");
    const attendance = record.attended === null
      ? "—"
      : record.attended ? "حاضر" : "غير مسجّل";
    const values = [
      record.id, record.name, typeLabels[record.type], attendance,
      record.reason || "—", record.submittedAt || "—"
    ];
    values.forEach(function (value, index) {
      const cell = row.insertCell();
      cell.textContent = value;
      cell.dir = "auto";
      if (index === 4) cell.className = "excuse-report-reason";
    });
    return row;
  }

  function renderReport() {
    if (!report) return;

    const type = typeFilter.value;
    const query = normalizeSearch(search.value);
    const matches = report.records.filter(function (record) {
      return (!type || record.type === type) &&
        (!query || normalizeSearch(record.name).includes(query) ||
          normalizeSearch(record.id).includes(query));
    });
    const fragment = document.createDocumentFragment();
    matches.forEach(function (record) {
      fragment.appendChild(createRow(record));
    });
    rows.replaceChildren(fragment);

    $("excuses-count").textContent = "عدد النتائج " + numberFormat.format(matches.length);
    $("excuses-empty").hidden = matches.length > 0;
    table.hidden = matches.length === 0;
  }

  async function loadReport() {
    if (load.disabled) return;

    report = null;
    load.disabled = true;
    date.disabled = true;
    results.hidden = true;
    status.className = "app-notice app-notice-info";
    status.textContent = "جارٍ تحميل السجل…";
    status.hidden = false;

    try {
      report = await api("getExcusesByDate", { date: date.value });
      date.value = report.date;
      date.max = report.today;
      $("excuses-result-date").textContent = report.date;
      $("excuses-no-session").hidden = report.hasSession;
      renderReport();
      results.hidden = false;
      status.hidden = true;
    } catch (error) {
      status.className = "app-notice app-notice-error";
      status.textContent = error.message;
    } finally {
      date.disabled = false;
      load.disabled = false;
    }
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    loadReport();
  });
  typeFilter.addEventListener("change", renderReport);
  search.addEventListener("input", renderReport);

  $("excuses-page").hidden = false;
  loadReport();
})();
