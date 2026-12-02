"use strict";

document.addEventListener("DOMContentLoaded", function () {
  if (!guard([APP_ROLES.OWNER])) return;

  const dateForm = document.getElementById("date-form");
  const dateInput = document.getElementById("attendance-date");
  const searchButton = document.getElementById("search-button");
  const statusMessage = document.getElementById("status-message");
  const selectedDateLabel = document.getElementById("selected-date-label");
  const reportContent = document.getElementById("report-content");
  const tableBody = document.getElementById("attendance-table-body");
  const tableWrapper = document.getElementById("table-wrapper");
  const emptyResults = document.getElementById("empty-results");
  const printButton = document.getElementById("print-button");

  const totalCount = document.getElementById("total-count");
  const presentCount = document.getElementById("present-count");
  const recordsDescription = document.getElementById("records-description");

  let requestNumber = 0;

  function setMessage(message, type = "") {
    statusMessage.textContent = message;
    statusMessage.className = "status-message";

    if (type === "error") {
      statusMessage.classList.add("is-error");
    } else if (type === "success") {
      statusMessage.classList.add("is-success");
    }
  }

  function setLoading(isLoading) {
    searchButton.disabled = isLoading;
    searchButton.textContent = isLoading ? "جارٍ التحميل..." : "عرض السجل";
    dateInput.disabled = isLoading;

    document.querySelectorAll(".quick-date").forEach(function (button) {
      button.disabled = isLoading;
    });
  }

  function normalizeText(value) {
    return String(value ?? "").trim();
  }

  function getRecordTime(record) {
    return normalizeText(
      record.time ??
      record.attendanceTime ??
      record.checkInTime
    ) || "—";
  }

  function getRecordName(record) {
    return normalizeText(
      record.fullName ??
      record.name ??
      record.memberName
    ) || "غير معروف";
  }

  function getRecordId(record) {
    return normalizeText(
      record.id ??
      record.memberId
    ) || "—";
  }

  function createCell(text, className = "") {
    const cell = document.createElement("td");
    cell.textContent = text;

    if (className) {
      cell.className = className;
    }

    return cell;
  }

  function renderRecords(records) {
    tableBody.replaceChildren();

    records.forEach(function (record, index) {
      const row = document.createElement("tr");
      row.appendChild(createCell(String(index + 1)));
      row.appendChild(createCell(getRecordId(record), "member-id"));
      row.appendChild(createCell(getRecordName(record), "member-name"));
      row.appendChild(createCell(getRecordTime(record), "time-value"));

      const statusCell = document.createElement("td");
      const statusPill = document.createElement("span");

      statusPill.className = "status-pill present";
      statusPill.textContent = "حاضر";

      statusCell.appendChild(statusPill);
      row.appendChild(statusCell);

      tableBody.appendChild(row);
    });

    const hasRecords = records.length > 0;

    emptyResults.hidden = hasRecords;
    tableWrapper.hidden = !hasRecords;

    totalCount.textContent = String(records.length);

    const present = records.length;
    presentCount.textContent = String(present);

    recordsDescription.textContent = hasRecords
      ? "عدد التسجيلات: " + records.length
      : "لا توجد تسجيلات لهذا التاريخ.";
  }

  function validateDate(dateString) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
      return false;
    }

    const parts = dateString.split("-").map(Number);
    const date = new Date(Date.UTC(
      parts[0],
      parts[1] - 1,
      parts[2]
    ));

    return date.getUTCFullYear() === parts[0] &&
      date.getUTCMonth() === parts[1] - 1 &&
      date.getUTCDate() === parts[2];
  }

  async function loadAttendance(dateString) {
    if (!validateDate(dateString)) {
      setMessage("يرجى اختيار تاريخ صحيح.", "error");
      return;
    }

    const currentRequest = ++requestNumber;

    setLoading(true);
    reportContent.hidden = true;
    selectedDateLabel.textContent = formatHadirDate(dateString);
    setMessage("جارٍ تحميل تسجيلات الحضور...");

    try {
      /*
       * يجب أن يوفر Apps Script عملية باسم:
       * getAttendanceByDate
       *
       * وترجع البيانات بالشكل:
       * {
       *   records: [
       *     {
       *       id: "M001",
       *       fullName: "اسم العضو",
       *       time: "08:05",
       *       status: "حاضر"
       *     }
       *   ]
       * }
       */
      const result = await api("getAttendanceByDate", {
        date: dateString
      });

      if (currentRequest !== requestNumber) {
        return;
      }

      const records = Array.isArray(result)
        ? result
        : result && Array.isArray(result.records)
          ? result.records
          : result && Array.isArray(result.attendance)
            ? result.attendance
            : null;

      if (!records) {
        throw new Error(
          "صيغة البيانات المستلمة غير صحيحة. يجب أن يعيد الخادم قائمة records."
        );
      }

      renderRecords(records);
      reportContent.hidden = false;

      if (records.length === 0) {
        setMessage(
          "لم يتم العثور على تسجيلات حضور بتاريخ " +
          formatHadirDate(dateString) + "."
        );
      } else {
        setMessage(
          "تم تحميل " + records.length +
          " تسجيل بنجاح.",
          "success"
        );
      }
    } catch (error) {
      if (currentRequest !== requestNumber) {
        return;
      }

      reportContent.hidden = true;

      setMessage(
        error && error.message
          ? error.message
          : "حدث خطأ أثناء تحميل سجل الحضور.",
        "error"
      );
    } finally {
      if (currentRequest === requestNumber) {
        setLoading(false);
      }
    }
  }

  dateForm.addEventListener("submit", function (event) {
    event.preventDefault();
    loadAttendance(dateInput.value);
  });

  document.querySelectorAll(".quick-date").forEach(function (button) {
    button.addEventListener("click", function () {
      const selected = button.dataset.date;

      if (selected === "today") {
        dateInput.value = getHadirDate();
      } else if (selected === "yesterday") {
        dateInput.value = getHadirDate(-1);
      }

      loadAttendance(dateInput.value);
    });
  });

  printButton.addEventListener("click", function () {
    window.print();
  });

  dateInput.value = getHadirDate();

  /*
   * تحميل سجل اليوم تلقائياً عند فتح الصفحة.
   * يتطلب وجود عملية getAttendanceByDate في Apps Script.
   */
  loadAttendance(dateInput.value);
});
