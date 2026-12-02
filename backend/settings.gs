/* قراءة وتحديث إعدادات الجلسة والحضور */

function readSettingRows_(sheet, lastRow) {
  return lastRow >= 2
    ? sheet.getRange(2, 1, lastRow - 1, 2).getDisplayValues()
    : [];
}

function getSettings_() {
  if (RUNTIME_.settings) return RUNTIME_.settings;

  const sheet = getSheet_(APP_CONFIG.SHEETS.SETTINGS);
  const settings = Object.create(null);
  readSettingRows_(sheet, sheet.getLastRow()).forEach(function (row) {
    const key = row[0].trim();
    if (key) settings[key] = row[1].trim();
  });

  RUNTIME_.settings = settings;
  return settings;
}

/** يكتب المفاتيح المحددة فقط، داخل القفل المشترك مع تسجيل الحضور. */
function writeSettings_(updates) {
  return withScriptLock_(function () {
    const sheet = getSheet_(APP_CONFIG.SHEETS.SETTINGS);
    let lastRow = sheet.getLastRow();
    const rowByKey = new Map();
    readSettingRows_(sheet, lastRow).forEach(function (row, index) {
      rowByKey.set(row[0].trim(), index + 2);
    });

    updates.forEach(function (update) {
      const key = update[0];
      const value = sheetTextValue_(update[1]);
      const row = rowByKey.get(key);
      if (row) {
        sheet.getRange(row, 2).setNumberFormat("@").setValue(value);
        return;
      }

      lastRow++;
      const capacity = sheet.getMaxRows();
      if (lastRow > capacity) sheet.insertRowsAfter(capacity, 1);
      sheet.getRange(lastRow, 1, 1, 2).setNumberFormat("@").setValues([[key, value]]);
    });

    SpreadsheetApp.flush();
    RUNTIME_.settings = null;
  });
}

function sessionInfo_() {
  return Object.assign({ date: today_() }, getAttendanceSettings_());
}

function validateSessionSettings_(data) {
  const startTime = typeof data.startTime === "string" ? data.startTime.trim() : "";
  const sessionType = typeof data.sessionType === "string" ? data.sessionType.trim() : "";

  if (!isValidTime_(startTime)) {
    throw publicError_("invalid", "صيغة وقت البداية غير صحيحة.");
  }

  if (!sessionType || sessionType.length > 50 || /[\u0000-\u001F\u007F]/.test(sessionType)) {
    throw publicError_("invalid", "نوع الجلسة غير صحيح.");
  }

  return { startTime: startTime, sessionType: sessionType };
}

function setSession_(data) {
  const session = validateSessionSettings_(data);
  writeSettings_([
    [SESSION_START_KEY_, session.startTime],
    [SESSION_TYPE_KEY_, session.sessionType]
  ]);
  return session;
}

function getAttendanceCutoff_() {
  return getSettings_()[ATTENDANCE_CUTOFF_KEY_] || "";
}

function getAttendanceSettings_() {
  const settings = getSettings_();
  return {
    attendanceCutoff: getAttendanceCutoff_(),
    startTime: settings[SESSION_START_KEY_] || "08:00",
    sessionType: settings[SESSION_TYPE_KEY_] || "بروفة"
  };
}

function setAttendanceSettings_(data) {
  const cutoff = typeof data.attendanceCutoff === "string" ? data.attendanceCutoff.trim() : null;
  if (cutoff === null || (cutoff && !isValidTime_(cutoff))) {
    throw publicError_("invalid", "أدخل وقتًا صحيحًا لإغلاق تسجيل الحضور.");
  }

  const result = { attendanceCutoff: cutoff };
  const updates = [[ATTENDANCE_CUTOFF_KEY_, cutoff]];
  if (data.startTime !== undefined || data.sessionType !== undefined) {
    const session = validateSessionSettings_(data);
    updates.push([SESSION_START_KEY_, session.startTime], [SESSION_TYPE_KEY_, session.sessionType]);
    Object.assign(result, session);
  }
  writeSettings_(updates);
  return result;
}
