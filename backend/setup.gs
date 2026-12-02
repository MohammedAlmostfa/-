/* تهيئة الأوراق وإدارة مشغّل الكاش */

/** يهيئ الجدول المرتبط ويحفظ معرّفه لاستخدام Web App بعد النشر. */
function setupHadir() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (!ss) {
    throw new Error(
      "افتح Apps Script من داخل ملف Google Sheets الخاص بنظام حاضر."
    );
  }

  RUNTIME_.ss = ss;
  ss.setSpreadsheetTimeZone(APP_CONFIG.TIME_ZONE);

  Object.keys(APP_CONFIG.HEADERS).forEach(function (sheetName) {
    const sheet = ensureAppSheet_(ss, sheetName);
    const headers = APP_CONFIG.HEADERS[sheetName];
    const existing = sheet
      .getRange(1, 1, 1, headers.length)
      .getDisplayValues()[0];

    const matches = headers.every(function (header, index) {
      return existing[index] === header;
    });

    if (!matches) {
      throw new Error(
        'عناوين الأعمدة غير مطابقة في ورقة "' +
          sheetName +
          '". لم يتم تعديل الورقة لتجنب إتلاف البيانات.'
      );
    }
  });

  const settingsSheet = ss.getSheetByName(APP_CONFIG.SHEETS.SETTINGS);
  const existingSettings = getSettings_();
  settingsSheet.getRange("A:B").setNumberFormat("@");

  APP_CONFIG.DEFAULT_SETTINGS.forEach(function (item) {
    if (!(item[0] in existingSettings)) {
      settingsSheet.appendRow(item);
    }
  });

  const membersSheet = ss.getSheetByName(APP_CONFIG.SHEETS.MEMBERS);
  const attendanceSheet = ss.getSheetByName(APP_CONFIG.SHEETS.ATTENDANCE);
  membersSheet.getRange("A:A").setNumberFormat("@");
  attendanceSheet.getRange("A:B").setNumberFormat("@");

  SpreadsheetApp.flush();
  PropertiesService.getScriptProperties().setProperty(SPREADSHEET_ID_PROPERTY_, ss.getId());
  clearAppCaches_();

  return {
    ok: true,
    message: "تم تجهيز قاعدة بيانات حاضر."
  };
}

function installTriggers() {
  removeTriggers();

  ScriptApp.newTrigger("warmCaches")
    .timeBased()
    .everyMinutes(5)
    .create();

  return { ok: true, message: "تم تفعيل تدفئة الكاش كل 5 دقائق." };
}

function removeTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === "warmCaches") {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  return { ok: true };
}

function warmCaches() {
  getMemberRows_(true);
  getAttendanceRowMap_(true);
  getTodayColumn_();
}
