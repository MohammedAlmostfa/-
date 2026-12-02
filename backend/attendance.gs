/* تسجيل الحضور وصفوف وأعمدة ورقة Attendance */

function checkInMember_(data, source) {
  return registerAttendance_(requireMemberId_(data.id), source);
}

function registerAttendance_(id, source) {
  const result = withScriptLock_(function () {
    const member = requireActiveMember_(requireCurrentMember_(id).member);
    const name = member.fullName;
    const cutoff = getAttendanceCutoff_();
    // نقرأ الساعة بعد انتظار القفل كي يتطابق قرار السماح مع وقت التسجيل.
    RUNTIME_.now = null;
    nowStamp_();
    enforceAttendanceCutoff_(id, cutoff);

    const attendanceRow = ensureAttendanceRow_(id, name);
    const column = ensureTodayColumn_();
    const cell = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE)
      .getRange(attendanceRow, column);
    const existing = String(cell.getDisplayValue() || "").trim();

    if (existing) {
      return { id: id, name: name, status: "duplicate", time: existing };
    }

    const time = currentTime_();
    cell.setNumberFormat("@");
    cell.setValue(time);
    cell.setBackground(null);
    cell.setFontColor(null);
    SpreadsheetApp.flush();
    invalidateSummary_();
    return { id: id, name: name, status: "ok", time: time };
  });

  if (result.status === "ok") {
    try {
      appendLog_(id, result.name, "حاضر", source);
    } catch (error) {
      // Attendance حُفظت بالفعل. لا نُرجع فشلًا يوحي بأن العضو لم يسجّل.
      console.error("Hadir could not append to Log: " + error.message);
    }
  }

  return result;
}

function enforceAttendanceCutoff_(id, cutoff) {
  if (!cutoff) return;

  if (!isValidTime_(cutoff)) {
    throw publicError_("invalidCutoff", "وقت إغلاق الحضور غير صالح. تواصل مع صاحب النظام.");
  }

  if (nowStamp_().slice(11) <= cutoff + ":00") return;
  if (hasLateExcuse_(today_(), id)) return;

  throw publicError_(
    "attendanceClosed",
    "انتهى وقت تسجيل الحضور عند " + cutoff +
      " بتوقيت دمشق. يمكن التسجيل بعده عند تقديم عذر تأخير لهذا اليوم."
  );
}

function getAttendanceRowMap_(fresh) {
  if (!fresh) {
    if (RUNTIME_.attMap) return RUNTIME_.attMap;

    const cached = cacheGet_(PERF_.ATT_ROWS_KEY);

    if (cached) {
      try {
        RUNTIME_.attMap = Object.assign(Object.create(null), JSON.parse(cached));
        return RUNTIME_.attMap;
      } catch (error) {
        // كاش تالف: نعيد البناء
      }
    }
  }

  const sheet = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE);
  const lastRow = sheet.getLastRow();
  const map = Object.create(null);

  if (lastRow >= 2) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();

    for (let i = 0; i < ids.length; i++) {
      const id = String(ids[i][0]).trim();

      if (id && !Object.prototype.hasOwnProperty.call(map, id)) {
        map[id] = i + 2;
      }
    }
  }

  RUNTIME_.attMap = map;
  cachePut_(PERF_.ATT_ROWS_KEY, JSON.stringify(map), PERF_.ATT_ROWS_TTL);

  return map;
}

function addAttendanceRowToMap_(id, row) {
  const raw = cacheGet_(PERF_.ATT_ROWS_KEY);

  if (!raw) return;

  try {
    const map = Object.assign(Object.create(null), JSON.parse(raw));
    map[id] = row;
    RUNTIME_.attMap = map;
    cachePut_(PERF_.ATT_ROWS_KEY, JSON.stringify(map), PERF_.ATT_ROWS_TTL);
  } catch (error) {
    cacheRemove_(PERF_.ATT_ROWS_KEY);
    RUNTIME_.attMap = null;
  }
}

function readAttendanceRow_(id, lastCol) {
  if (!id) return null;

  const sheet = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE);
  const width = Math.max(Number(lastCol) || 2, 2);

  for (let attempt = 0; attempt < 2; attempt++) {
    const row = getAttendanceRowMap_(attempt === 1)[id];

    if (!row) continue;

    try {
      const values = sheet.getRange(row, 1, 1, width).getDisplayValues()[0];

      if (String(values[0]).trim() === id) {
        return { row: row, values: values };
      }
    } catch (error) {
      // رقم صف خارج حدود الورقة (حُذفت صفوف): نعيد بناء الخريطة
    }
  }

  return null;
}

function findAttendanceRow_(id) {
  const found = readAttendanceRow_(id, 2);
  return found ? found.row : 0;
}

function ensureAttendanceRow_(id, name) {
  const found = readAttendanceRow_(id, 2);

  if (found) {
    // نكتب الاسم فقط عند اختلافه
    if (String(found.values[1] || "") !== name) {
      getSheet_(APP_CONFIG.SHEETS.ATTENDANCE)
        .getRange(found.row, 2)
        .setValue(sheetTextValue_(name));
    }

    return found.row;
  }

  const sheet = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE);

  sheet.appendRow([id, sheetTextValue_(name)]);

  const row = sheet.getLastRow();
  addAttendanceRowToMap_(id, row);

  return row;
}

function getTodayColumn_() {
  const date = today_();
  const key = PERF_.ATT_COL_KEY + date;
  const cached = Number(cacheGet_(key) || 0);

  if (cached >= 3) {
    try {
      const header = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE)
        .getRange(1, cached)
        .getDisplayValue();

      if (String(header).trim() === date) {
        return cached;
      }
    } catch (error) {
      // عمود خارج الحدود: نبحث من جديد
    }
  }

  const column = findDateColumn_(date);

  if (column) {
    cachePut_(key, String(column), PERF_.ATT_COL_TTL);
  } else {
    cacheRemove_(key);
  }

  return column;
}

function ensureTodayColumn_() {
  const existing = getTodayColumn_();

  if (existing) {
    return existing;
  }

  const sheet = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE);
  const date = today_();
  const lastColumn = Math.max(sheet.getLastColumn(), 2);
  const newColumn = lastColumn + 1;
  const maxColumns = sheet.getMaxColumns();

  // حماية: إذا انتهت أعمدة الورقة نضيف أعمدة بدل أن يفشل التسجيل
  if (newColumn > maxColumns) {
    sheet.insertColumnsAfter(maxColumns, newColumn - maxColumns);
  }

  sheet.getRange(1, newColumn).setNumberFormat("@");
  sheet.getRange(1, newColumn).setValue(date);
  sheet.getRange(1, newColumn, sheet.getMaxRows(), 1).setNumberFormat("@");

  cachePut_(PERF_.ATT_COL_KEY + date, String(newColumn), PERF_.ATT_COL_TTL);

  return newColumn;
}

function findDateColumn_(date) {
  const sheet = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE);
  const lastColumn = sheet.getLastColumn();

  if (lastColumn < 3) return 0;

  const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];

  for (let i = 2; i < headers.length; i++) {
    if (String(headers[i]).trim() === date) return i + 1;
  }

  return 0;
}

function appendLog_(id, name, status, source) {
  getSheet_(APP_CONFIG.SHEETS.LOG).appendRow([
    currentDateTime_(),
    id,
    sheetTextValue_(name),
    status,
    source
  ]);
}
