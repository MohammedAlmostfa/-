/**
 * حاضر — Google Apps Script
 * ملف مولّد من backend/*.gs عبر npm run build:backend.
 * لتحديث التطبيق، انسخ هذا الملف إلى مشروع Apps Script المرتبط بجدول البيانات.
 * خطوات التهيئة والنشر في README.md.
 */

"use strict";

/* إعدادات التطبيق ومفاتيح الكاش */

const ATTENDANCE_CUTOFF_KEY_ = "آخر وقت لتسجيل الحضور";
const SESSION_START_KEY_ = "وقت بداية الجلسة";
const SESSION_TYPE_KEY_ = "نوع الجلسة";
const MEMBER_ID_PATTERN_ = /^[A-Za-z0-9_-]{1,20}$/;
const SESSION_TOKEN_PATTERN_ = /^[A-Za-z0-9_-]{1,128}$/;
const SPREADSHEET_ID_PROPERTY_ = "HADIR_SPREADSHEET_ID";
const EXCUSE_TYPES_ = Object.freeze({ absence: "غياب", late: "تأخير" });
const EXCUSE_REASON_LIMIT_ = 1000;

const APP_CONFIG = Object.freeze({
  NAME: "hadir",
  TIME_ZONE: "Asia/Damascus",
  TOKEN_TTL: 21600,
  SHEETS: {
    MEMBERS: "Members",
    ATTENDANCE: "Attendance",
    SETTINGS: "Settings",
    EXCUSES: "Excuses",
    LOG: "Log"
  },
  HEADERS: {
    Members: [
      "ID",
      "الاسم الثلاثي",
      "اسم الأم",
      "الآلة",
      "الحالة",
      "تاريخ الإضافة"
    ],
    Attendance: ["ID", "الاسم"],
    Settings: ["المفتاح", "القيمة"],
    Excuses: ["التاريخ", "ID", "الاسم", "النوع", "السبب", "وقت الإرسال"],
    Log: ["الوقت", "ID", "الاسم", "الحالة", "المصدر"]
  },
  DEFAULT_SETTINGS: [
    [SESSION_START_KEY_, "08:00"],
    [ATTENDANCE_CUTOFF_KEY_, ""],
    ["كلمة سر المراقب", "غيّر-كلمة-سر-المراقب"],
    ["كلمة سر صاحب النظام", "غيّر-كلمة-سر-صاحب-النظام"],
    [SESSION_TYPE_KEY_, "بروفة"]
  ]
});

/* =====================================================
   ثوابت الأداء
   =====================================================
   كل مفتاح كاش هنا يُبطَل تلقائيًا عند أي عملية تغيّر بياناته.
   أي تعديل يدوي مباشرة في Google Sheets يظهر بعد انتهاء مدة (TTL) الكاش المعني.
   ===================================================== */
const PERF_ = Object.freeze({
  SPREADSHEET_ID_KEY: "hadir_spreadsheet_id_v1",
  SPREADSHEET_ID_TTL: 21600,

  MEMBERS_KEY: "members_rows_v1",
  MEMBERS_TTL: 600,         // قائمة الأعضاء (تُبطَل عند add/update/setMemberStatus)

  ATT_ROWS_KEY: "att_rows_v1",
  ATT_ROWS_TTL: 21600,      // خريطة ID ← رقم صف الحضور (تُتحقَّق عند كل استخدام)

  ATT_COL_KEY: "att_col_v1_",
  ATT_COL_TTL: 21600,       // رقم عمود تاريخ اليوم (يُتحقَّق من ترويسته عند كل استخدام)

  SUMMARY_KEY: "summary_v2_",
  SUMMARY_TTL: 15,          // ملخص لوحة المتابعة

  DAY_KEY: "att_day_v2_",
  DAY_TTL: 300,             // حضور تاريخ سابق (الأيام الماضية فقط)

  // حد CacheService: 100KB للقيمة. نتجاوز التخزين بدل أن يفشل الطلب.
  MAX_CACHE_CHARS: 45000
});

// ذاكرة مؤقتة لتنفيذ واحد فقط (تُصفَّر مع كل طلب جديد)
const RUNTIME_ = {
  ss: null,
  sheets: Object.create(null),
  settings: null,
  cache: Object.create(null),
  memberRows: null,
  memberRowsFresh: false,
  attMap: null,
  now: null
};

/* Google Sheets، القفل، وكاش التنفيذ */

function getSpreadsheet_() {
  if (RUNTIME_.ss) return RUNTIME_.ss;

  let id = cacheGet_(PERF_.SPREADSHEET_ID_KEY);
  if (!id) {
    id = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_ID_PROPERTY_);
    if (id) cachePut_(PERF_.SPREADSHEET_ID_KEY, id, PERF_.SPREADSHEET_ID_TTL);
  }

  // في Web App نفتح الجدول المحفوظ بالمعرّف. السياق النشط متاح من المحرر كذلك.
  RUNTIME_.ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!RUNTIME_.ss) {
    throw new Error("لم يتم ربط جدول حاضر. شغّل setupHadir من محرر Apps Script المرتبط بالجدول.");
  }

  return RUNTIME_.ss;
}

function ensureAppSheet_(ss, name) {
  const sheet = ss.getSheetByName(name) || ss.insertSheet(name);

  if (sheet.getLastRow() === 0) {
    const headers = APP_CONFIG.HEADERS[name];
    sheet.getRange(1, 1, 1, headers.length)
      .setValues([headers])
      .setFontWeight("bold");
    sheet.setFrozenRows(1);
  }

  return sheet;
}

function getSheet_(name) {
  if (RUNTIME_.sheets[name]) return RUNTIME_.sheets[name];

  const ss = getSpreadsheet_();
  const sheet = ss && ss.getSheetByName(name);

  if (!sheet) {
    throw new Error(
      'الورقة "' + name + '" غير موجودة. شغّل setupHadir() أولًا.'
    );
  }

  RUNTIME_.sheets[name] = sheet;
  return sheet;
}

function withScriptLock_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}

function cacheGet_(key) {
  if (Object.prototype.hasOwnProperty.call(RUNTIME_.cache, key)) {
    return RUNTIME_.cache[key];
  }

  const value = CacheService.getScriptCache().get(key);
  RUNTIME_.cache[key] = value === undefined ? null : value;

  return RUNTIME_.cache[key];
}

function prefetchCache_(keys) {
  const found = CacheService.getScriptCache().getAll(keys);

  keys.forEach(function (key) {
    RUNTIME_.cache[key] = Object.prototype.hasOwnProperty.call(found, key)
      ? found[key]
      : null;
  });
}

function cachePut_(key, value, ttlSeconds) {
  if (String(value).length > PERF_.MAX_CACHE_CHARS) {
    // كبيرة على الكاش: نتجاوزه (يبقى الأداء كما كان بدونه)
    RUNTIME_.cache[key] = null;
    return false;
  }

  try {
    CacheService.getScriptCache().put(key, value, ttlSeconds);
    RUNTIME_.cache[key] = value;
    return true;
  } catch (error) {
    RUNTIME_.cache[key] = null;
    return false;
  }
}

function cacheRemove_(key) {
  RUNTIME_.cache[key] = null;
  try {
    CacheService.getScriptCache().remove(key);
  } catch (error) {
    console.warn("Hadir cache invalidation failed for " + key);
  }
}

function clearAppCaches_() {
  [
    PERF_.SPREADSHEET_ID_KEY,
    PERF_.MEMBERS_KEY,
    PERF_.ATT_ROWS_KEY,
    PERF_.SUMMARY_KEY + today_(),
    PERF_.ATT_COL_KEY + today_()
  ].forEach(function (key) {
    cacheRemove_(key);
  });

  RUNTIME_.memberRows = null;
  RUNTIME_.memberRowsFresh = false;
  RUNTIME_.attMap = null;
  RUNTIME_.settings = null;
}

function invalidateMembers_() {
  RUNTIME_.memberRows = null;
  RUNTIME_.memberRowsFresh = false;
  cacheRemove_(PERF_.MEMBERS_KEY);
  invalidateSummary_();
}

function invalidateSummary_() {
  cacheRemove_(PERF_.SUMMARY_KEY + today_());
}

/* التاريخ والتحقق من النصوص */

function nowStamp_() {
  if (!RUNTIME_.now) {
    RUNTIME_.now = Utilities.formatDate(
      new Date(),
      APP_CONFIG.TIME_ZONE,
      "yyyy-MM-dd HH:mm:ss"
    );
  }

  return RUNTIME_.now;
}

function today_() {
  return nowStamp_().slice(0, 10);
}

function currentTime_() {
  return nowStamp_().slice(11, 16);
}

function currentDateTime_() {
  return nowStamp_();
}

function isValidDate_(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;

  const parts = date.split("-").map(Number);
  const value = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));

  return value.getUTCFullYear() === parts[0] &&
    value.getUTCMonth() === parts[1] - 1 &&
    value.getUTCDate() === parts[2];
}

function isValidTime_(time) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function cleanText_(value, maxLength) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength || 200);
}

function requireMemberId_(value) {
  const id = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  if (!MEMBER_ID_PATTERN_.test(id)) {
    throw publicError_("invalid", "أدخل رقم العضو الموجود على البطاقة.");
  }
  return id;
}

function sheetTextValue_(value) {
  const text = String(value == null ? "" : value);

  return /^[\s\uFEFF]*[=+\-@]/.test(text) ? "'" + text : text;
}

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

/* تسجيل الدخول والجلسات الإدارية */

function login_(data) {
  const password = typeof data.password === "string" ? data.password : "";
  const cache = CacheService.getScriptCache();
  const rateKey = "login_failures";
  const failures = Number(cache.get(rateKey) || 0);

  if (failures >= 10) {
    throw publicError_(
      "locked",
      "محاولات الدخول كثيرة. انتظر دقيقتين ثم حاول مجددًا."
    );
  }

  const settings = getSettings_();
  const observerPassword = String(settings["كلمة سر المراقب"] || "");
  const ownerPassword = String(settings["كلمة سر صاحب النظام"] || "");

  let role = "";

  if (
    observerPassword &&
    !observerPassword.startsWith("غيّر-") &&
    password === observerPassword
  ) {
    role = "observer";
  } else if (
    ownerPassword &&
    !ownerPassword.startsWith("غيّر-") &&
    password === ownerPassword
  ) {
    role = "owner";
  }

  if (!role) {
    cache.put(rateKey, String(failures + 1), 120);
    throw publicError_("unauthorized", "كلمة السر غير صحيحة.");
  }

  cache.remove(rateKey);

  const token = Utilities.getUuid();
  cache.put(sessionKey_(token), role, APP_CONFIG.TOKEN_TTL);

  return {
    token: token,
    role: role
  };
}

function sessionKey_(token) {
  return "session_" + token;
}

function requireRole_(token, allowedRoles) {
  if (!SESSION_TOKEN_PATTERN_.test(token)) {
    throw publicError_(
      "unauthorized",
      "انتهت الجلسة. سجّل الدخول مجددًا."
    );
  }

  const role = cacheGet_(sessionKey_(token));

  if (!role) {
    throw publicError_(
      "unauthorized",
      "انتهت الجلسة. سجّل الدخول مجددًا."
    );
  }

  if (!allowedRoles.includes(role)) {
    throw publicError_(
      "forbidden",
      "هذه العملية غير مسموحة لهذا الحساب."
    );
  }

  return role;
}

function logout_(token) {
  CacheService.getScriptCache().remove(sessionKey_(token));
  RUNTIME_.cache[sessionKey_(token)] = null;
  return { loggedOut: true };
}

/* إدارة الأعضاء والبطاقات وسجل كل عضو */

function getMemberRows_(fresh) {
  if (!fresh) {
    if (RUNTIME_.memberRows) return RUNTIME_.memberRows;

    const cached = cacheGet_(PERF_.MEMBERS_KEY);

    if (cached) {
      try {
        const rows = JSON.parse(cached);
        if (Array.isArray(rows)) {
          RUNTIME_.memberRows = rows;
          return rows;
        }
      } catch (error) {
        // كاش تالف: نقرأ من الورقة
      }
    }
  }

  const sheet = getSheet_(APP_CONFIG.SHEETS.MEMBERS);
  const lastRow = sheet.getLastRow();
  const rows = lastRow < 2
    ? []
    : sheet.getRange(2, 1, lastRow - 1, 6).getDisplayValues();

  RUNTIME_.memberRows = rows;
  RUNTIME_.memberRowsFresh = true;
  cachePut_(PERF_.MEMBERS_KEY, JSON.stringify(rows), PERF_.MEMBERS_TTL);

  return rows;
}

function listMembers_(fresh) {
  const members = getMemberRows_(fresh === true)
    .filter(function (row) {
      return String(row[0]).trim() !== "";
    })
    .map(function (row) {
      return memberFromRow_(row);
    });

  return { members: members };
}

function getMemberRecord_(id, fresh) {
  if (!id) return null;

  const rows = getMemberRows_(fresh === true);

  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === id) {
      return {
        rowNumber: i + 2,
        member: memberFromRow_(rows[i])
      };
    }
  }

  return null;
}

function requireMember_(id) {
  const record = getMemberRecord_(id);
  if (!record) throw publicError_("notFound", "العضو غير موجود.");
  return record;
}

/** يُستدعى داخل القفل. رقم الصف من الكاش تلميح حتى يُتحقق من هويته. */
function requireCurrentMember_(id) {
  let record = getMemberRecord_(id);
  if (!RUNTIME_.memberRowsFresh) {
    const sheet = getSheet_(APP_CONFIG.SHEETS.MEMBERS);
    if (record) {
      try {
        const row = sheet.getRange(record.rowNumber, 1, 1, 6).getDisplayValues()[0];
        if (row[0].trim() === id) {
          return { rowNumber: record.rowNumber, member: memberFromRow_(row) };
        }
      } catch (error) {
        // قد يكون الصف القديم خارج حدود الورقة بعد حذف عضو.
      }
    }
    record = getMemberRecord_(id, true);
  }

  if (!record) throw publicError_("notFound", "العضو غير موجود.");
  return record;
}

function requireMemberStatus_(value) {
  if (value !== "فعّال" && value !== "معطّل") {
    throw publicError_("invalid", "حالة العضو غير صحيحة.");
  }
  return value;
}

function isMemberDisabled_(member) {
  const status = member.status.trim().toLowerCase().replace(/[\u064B-\u065F]/g, "");
  return status === "معطل" || status === "disabled" || status === "inactive";
}

function requireActiveMember_(member) {
  if (isMemberDisabled_(member)) {
    throw publicError_("memberDisabled", "هذا العضو معطّل. تواصل مع صاحب النظام.");
  }
  return member;
}

function memberPayload_(data) {
  return data && typeof data === "object" && data.data && typeof data.data === "object"
      ? data.data
      : data || {};
}

function validateMemberFields_(data) {
  const fullName = cleanText_(data.fullName || data.name, 100);
  const motherName = cleanText_(data.motherName || data.mother, 100);
  const instrument = cleanText_(data.instrument, 40);

  if (!fullName || !motherName || !instrument) {
    throw publicError_("invalid", "يرجى تعبئة جميع حقول العضو.");
  }

  const allowedInstruments = ["ترومبيت", "طنبور", "مراسم"];

  if (allowedInstruments.indexOf(instrument) === -1) {
    throw publicError_("invalid", "الآلة المحددة غير صحيحة.");
  }

  return { fullName, motherName, instrument };
}

function addMember_(data) {
  const fields = validateMemberFields_(memberPayload_(data));

  return withScriptLock_(function () {
    const id = nextMemberId_();
    const member = Object.assign({ id: id, status: "فعّال", joinDate: today_() }, fields);
    const name = sheetTextValue_(member.fullName);

    // نحفظ حجز الرقم في Attendance قبل إضافة العضو. يبقى صالحًا حتى بعد حذفه.
    const attendance = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE);
    attendance.appendRow([id, name]);
    getSheet_(APP_CONFIG.SHEETS.MEMBERS).appendRow([
      id, name, sheetTextValue_(member.motherName), member.instrument,
      member.status, member.joinDate
    ]);

    SpreadsheetApp.flush();
    addAttendanceRowToMap_(id, attendance.getLastRow());
    invalidateMembers_();
    return { member: member };
  });
}

function updateMember_(data) {
  data = memberPayload_(data);
  const id = requireMemberId_(data.id);
  const fields = validateMemberFields_(data);
  const newStatus = data.status === undefined ? null : requireMemberStatus_(data.status);

  return withScriptLock_(function () {
    const record = requireCurrentMember_(id);
    const member = Object.assign({}, record.member, fields, { status: newStatus || record.member.status });
    const name = sheetTextValue_(member.fullName);

    getSheet_(APP_CONFIG.SHEETS.MEMBERS)
      .getRange(record.rowNumber, 2, 1, 4)
      .setValues([[name, sheetTextValue_(member.motherName), member.instrument, sheetTextValue_(member.status)]]);

    const attendanceRow = findAttendanceRow_(id);
    if (attendanceRow) {
      getSheet_(APP_CONFIG.SHEETS.ATTENDANCE).getRange(attendanceRow, 2).setValue(name);
    }

    SpreadsheetApp.flush();
    invalidateMembers_();
    return { member: member };
  });
}

function deleteMember_(data) {
  const id = requireMemberId_(data.id);
  return withScriptLock_(function () {
    const record = requireCurrentMember_(id);
    getSheet_(APP_CONFIG.SHEETS.MEMBERS).deleteRow(record.rowNumber);
    SpreadsheetApp.flush();
    invalidateMembers_();
    return { id: id, deleted: true, historyPreserved: true };
  });
}

function setMemberStatus_(data) {
  const id = requireMemberId_(data.id);
  const status = requireMemberStatus_(data.status);

  return withScriptLock_(function () {
    const record = requireCurrentMember_(id);
    getSheet_(APP_CONFIG.SHEETS.MEMBERS).getRange(record.rowNumber, 5).setValue(status);
    SpreadsheetApp.flush();
    invalidateMembers_();
    return { id: id, status: status };
  });
}

function getMemberCard_(data) {
  const member = requireMember_(requireMemberId_(data.id)).member;
  return { member: { id: member.id, fullName: member.fullName, instrument: member.instrument } };
}

function getMember_(data) {
  const id = requireMemberId_(data.id);
  const member = requireMember_(id).member;
  const joinDate = isValidDate_(member.joinDate) ? member.joinDate : "";
  const attendance = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE);
  const lastColumn = Math.max(attendance.getLastColumn(), 2);
  const found = readAttendanceRow_(id, lastColumn);

  let attendanceRow = [];
  if (found) {
    attendanceRow = found.values;
  }

  const headers = attendance
    .getRange(1, 1, 1, lastColumn)
    .getDisplayValues()[0];

  const history = [];
  let present = 0;
  let absent = 0;

  for (let column = 2; column < headers.length; column++) {
    const date = String(headers[column] || "").trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      continue;
    }

    if (joinDate && date < joinDate) {
      continue;
    }

    const value = String(attendanceRow[column] || "").trim();
    const status = value ? "حاضر" : "غائب";
    const time = value;

    if (value) {
      present++;
    } else {
      absent++;
    }

    history.push({
      date: date,
      status: status,
      time: time
    });
  }

  history.sort(function (a, b) {
    return b.date.localeCompare(a.date);
  });

  const total = present + absent;

  return {
    member: member,
    history: history,
    statistics: {
      present: present,
      absent: absent,
      total: total,
      attendancePercentage: total
        ? Math.round((present / total) * 100)
        : 0
    }
  };
}

function memberFromRow_(row) {
  return {
    id: String(row[0] || "").trim(),
    fullName: String(row[1] || ""),
    motherName: String(row[2] || ""),
    instrument: String(row[3] || ""),
    status: String(row[4] || ""),
    joinDate: String(row[5] || "")
  };
}


function nextMemberId_() {
  let largest = 0;

  [APP_CONFIG.SHEETS.MEMBERS, APP_CONFIG.SHEETS.ATTENDANCE].forEach(function (name) {
    const sheet = getSheet_(name);
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return;

    sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues().forEach(function (row) {
      const match = row[0].trim().match(/^M(\d+)$/i);
      if (match && Number.isSafeInteger(Number(match[1]))) {
        largest = Math.max(largest, Number(match[1]));
      }
    });
  });

  if (!Number.isSafeInteger(largest + 1)) throw new Error("Member ID range exhausted");
  return "M" + String(largest + 1).padStart(3, "0");
}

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

/* طلب الاعتذار العام والتقرير اليومي لصاحب النظام */

function lookupExcuseMember_(data) {
  const record = getMemberRecord_(requireMemberId_(data.id));
  if (!record) throw publicError_("notFound", "لم نجد عضوًا بهذا الرقم.");

  const member = requireActiveMember_(record.member);
  return { id: member.id, name: member.fullName };
}

function submitExcuse_(data) {
  const id = requireMemberId_(data.id);
  const type = data.type;
  const reason = typeof data.reason === "string"
    ? data.reason.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim()
    : "";

  if (type !== "absence" && type !== "late") {
    throw publicError_("invalid", "اختر نوع الاعتذار.");
  }

  if (!reason || reason.length > EXCUSE_REASON_LIMIT_) {
    throw publicError_("invalid", "السبب مطلوب، والحد الأقصى " + EXCUSE_REASON_LIMIT_ + " حرف.");
  }

  return withScriptLock_(function () {
    const member = requireActiveMember_(requireCurrentMember_(id).member);
    const date = today_();
    const sheet = ensureAppSheet_(getSpreadsheet_(), APP_CONFIG.SHEETS.EXCUSES);
    const existing = findExcuseRow_(sheet, date, member.id);
    const row = existing || sheet.getLastRow() + 1;
    if (!existing && row > sheet.getMaxRows()) {
      sheet.insertRowsAfter(row - 1, 1);
    }

    const values = [
      date,
      sheetTextValue_(member.id),
      sheetTextValue_(member.fullName),
      EXCUSE_TYPES_[type],
      sheetTextValue_(reason),
      currentDateTime_()
    ];

    sheet.getRange(row, 1, 1, values.length).setNumberFormat("@").setValues([values]);
    SpreadsheetApp.flush();
    return { date: date, type: type };
  });
}

function findExcuseRow_(sheet, date, id) {
  const lastRow = sheet ? sheet.getLastRow() : 0;
  if (lastRow < 2) return 0;

  const rows = sheet.getRange(2, 1, lastRow - 1, 2).getDisplayValues();

  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i][0].trim() === date && rows[i][1].trim() === id) {
      return i + 2;
    }
  }

  return 0;
}

function hasLateExcuse_(date, id) {
  const sheet = getSpreadsheet_().getSheetByName(APP_CONFIG.SHEETS.EXCUSES);
  const row = findExcuseRow_(sheet, date, id);

  if (!row) return false;

  const [type, reason] = sheet.getRange(row, 4, 1, 2).getDisplayValues()[0];
  return type === EXCUSE_TYPES_.late && Boolean(reason.trim());
}

function getExcusesByDate_(data) {
  const today = today_();
  const date = data.date === undefined || data.date === "" ? today : data.date;
  if (typeof date !== "string" || !isValidDate_(date) || date > today) {
    throw publicError_("invalid", "اختر تاريخًا صحيحًا حتى اليوم.");
  }

  const column = findDateColumn_(date);
  const hasSession = column > 0;
  const attendance = readAttendanceByDate_(date, column);
  const presentIds = new Set(attendance.records.map(function (record) {
    return record.id;
  }));
  const records = readExcusesByDate_(date);

  records.forEach(function (record) {
    if (hasSession) record.attended = presentIds.has(record.id);
  });

  // غياب بلا عذر يُحتسب للأعضاء المؤهلين في يوم له عمود حضور.
  if (hasSession) {
    listMembers_(true).members.forEach(function (member) {
      const id = member.id.trim();
      const joinedLater = isValidDate_(member.joinDate) && member.joinDate > date;
      if (presentIds.has(id) || records.has(id) || isMemberDisabled_(member) || joinedLater) {
        return;
      }

      records.set(id, {
        id: id,
        name: member.fullName,
        type: "unexcused",
        reason: "",
        submittedAt: "",
        attended: false
      });
    });
  }

  const results = Array.from(records.values()).sort(function (a, b) {
    return b.submittedAt.localeCompare(a.submittedAt) || a.name.localeCompare(b.name, "ar");
  });
  return { date: date, today: today, hasSession: hasSession, records: results };
}

function readExcusesByDate_(date) {
  const records = new Map();
  const sheet = getSpreadsheet_().getSheetByName(APP_CONFIG.SHEETS.EXCUSES);
  const lastRow = sheet ? sheet.getLastRow() : 0;
  if (lastRow < 2) return records;

  // نقرأ التواريخ وحدها أولًا، ثم تفاصيل اليوم فقط في ترتيب الإرسال المعتاد.
  // الفلترة داخل النطاق تحمي النتيجة إذا أُعيد ترتيب الأوراق يدويًا.
  const dates = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
  const first = dates.findIndex(function (row) { return row[0].trim() === date; });
  if (first === -1) return records;

  let last = dates.length - 1;
  while (dates[last][0].trim() !== date) last--;

  sheet.getRange(first + 2, 1, last - first + 1, 6).getDisplayValues()
    .forEach(function (row) {
      const [savedDate, memberId, name, savedType, reason, submittedAt] = row;
      const id = memberId.trim();
      if (savedDate.trim() !== date || !id) return;

      const label = savedType.trim();
      if (label !== EXCUSE_TYPES_.absence && label !== EXCUSE_TYPES_.late) return;

      const type = label === EXCUSE_TYPES_.late ? "late" : "absence";
      records.set(id, {
        id: id,
        name: name,
        type: type,
        reason: reason,
        submittedAt: submittedAt,
        attended: null
      });
    });

  return records;
}

/* السجل اليومي وملخص لوحة المتابعة */

function logList_(data) {
  const date = typeof data.date === "string" ? data.date.trim() : "";
  if (date && !isValidDate_(date)) {
    throw publicError_("invalid", "التاريخ المحدد غير صحيح.");
  }

  const limit = Math.min(Math.max(Math.floor(Number(data.limit) || 100), 1), 500);
  const sheet = getSheet_(APP_CONFIG.SHEETS.LOG);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { logs: [], total: 0 };

  const startRow = date ? 2 : Math.max(2, lastRow - limit + 1);
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, 5).getDisplayValues();
  const logs = [];

  for (let i = rows.length - 1; i >= 0 && logs.length < limit; i--) {
    const [time, memberId, memberName, status, source] = rows[i];
    if (!memberId.trim() || (date && time.slice(0, 10) !== date)) continue;
    logs.push({ time: time, memberId: memberId, memberName: memberName, status: status, source: source });
  }

  return { logs: logs, total: logs.length };
}

function getAttendanceByDate_(data) {
  const date = typeof data.date === "string" ? data.date.trim() : "";

  if (!isValidDate_(date)) {
    throw publicError_("invalid", "التاريخ المحدد غير صحيح.");
  }

  // الأيام الماضية لا تتغير عمليًا: نخزّنها بضع دقائق.
  // اليوم الحالي لا يُخزَّن هنا أبدًا (له كاش الملخص القصير).
  const cacheable = date < today_();
  const key = PERF_.DAY_KEY + date;

  if (cacheable) {
    const hit = cacheGet_(key);

    if (hit) {
      try {
        return JSON.parse(hit);
      } catch (error) {
        // كاش تالف: نقرأ من الورقة
      }
    }
  }

  const result = readAttendanceByDate_(date);

  if (cacheable) {
    cachePut_(key, JSON.stringify(result), PERF_.DAY_TTL);
  }

  return result;
}

function readAttendanceByDate_(date, column = findDateColumn_(date)) {
  if (!column) {
    return {
      date: date,
      records: [],
      total: 0
    };
  }

  const sheet = getSheet_(APP_CONFIG.SHEETS.ATTENDANCE);
  const lastRow = sheet.getLastRow();

  if (lastRow < 2) {
    return {
      date: date,
      records: [],
      total: 0
    };
  }

  // نقرأ فقط: عمودي الرقم والاسم + عمود التاريخ المطلوب
  // (بدل قراءة كل الأعمدة وكل الألوان، وهي تكبر مع كل جلسة جديدة)
  const rowCount = lastRow - 1;
  const idNameValues = sheet.getRange(2, 1, rowCount, 2).getDisplayValues();
  const dateRange = sheet.getRange(2, column, rowCount, 1);
  const dateValues = dateRange.getDisplayValues();

  const records = [];
  const recordedIds = new Set();

  for (let i = 0; i < rowCount; i++) {
    const memberId = String(idNameValues[i][0] || "").trim();
    const fullName = String(idNameValues[i][1] || "").trim();
    const attendanceValue = String(dateValues[i][0] || "").trim();

    if (!memberId || !attendanceValue || recordedIds.has(memberId)) {
      continue;
    }
    recordedIds.add(memberId);

    const timeMatch = attendanceValue.match(/([01]?\d|2[0-3]):[0-5]\d/);
    const time = timeMatch ? timeMatch[0] : attendanceValue;

    records.push({
      id: memberId,
      fullName: fullName,
      time: time,
      status: "حاضر"
    });
  }

  records.sort(function (a, b) {
    return a.time.localeCompare(b.time);
  });

  return {
    date: date,
    records: records,
    total: records.length
  };
}

function getSummary_() {
  const key = PERF_.SUMMARY_KEY + today_();
  const cached = cacheGet_(key);

  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (error) {
      // كاش تالف: نحسب من جديد
    }
  }

  const result = computeSummary_();

  cachePut_(key, JSON.stringify(result), PERF_.SUMMARY_TTL);

  return result;
}

function computeSummary_() {
  const date = today_();

  const attendance = getAttendanceByDate_({ date: date });
  const members = listMembers_().members.filter(function (member) {
    return !isMemberDisabled_(member);
  });
  const memberIds = new Set(members.map(function (member) { return member.id; }));

  const records = attendance.records.filter(function (record) {
    return memberIds.has(record.id);
  });
  const present = records.length;
  const absent = Math.max(0, members.length - present);

  // آخر 5 تسجيلات (الأحدث أولًا؛ عند تساوي الدقيقة يُعتمد ترتيب الصف)
  const recentCheckIns = records.slice(-5).reverse()
    .map(function (record) {
      return {
        memberId: record.id,
        memberName: record.fullName,
        status: record.status,
        time: record.time
      };
    });

  return {
    date: date,
    total: members.length,
    present: present,
    absent: absent,
    recentCheckIns: recentCheckIns
  };
}

/* نقطة دخول تطبيق الويب وصلاحيات المسارات */

const OWNER_ONLY_ = Object.freeze(["owner"]);
const ATTENDANCE_ROLES_ = Object.freeze(["observer", "owner"]);

// أي مسار محمي يصرّح بأدواره هنا. الدوال أدناه لا تقرأ الدور من بيانات العميل.
const API_ROUTES_ = Object.freeze({
  login: { handle: login_ },
  lookupExcuseMember: { handle: lookupExcuseMember_ },
  submitExcuse: { handle: submitExcuse_ },
  logout: { roles: ATTENDANCE_ROLES_, handle: function (data, token) { return logout_(token); } },
  sessionInfo: { roles: ATTENDANCE_ROLES_, handle: sessionInfo_ },
  attendanceSettings: { roles: OWNER_ONLY_, handle: getAttendanceSettings_ },
  setAttendanceSettings: { roles: OWNER_ONLY_, handle: setAttendanceSettings_ },
  setSession: { roles: OWNER_ONLY_, handle: setSession_ },
  checkIn: { roles: ATTENDANCE_ROLES_, handle: function (data) { return checkInMember_(data, "تسجيل"); } },
  scan: { roles: ATTENDANCE_ROLES_, handle: function (data) { return checkInMember_(data, "مسح"); } },
  manualCheckIn: { roles: ATTENDANCE_ROLES_, handle: function (data) { return checkInMember_(data, "يدوي"); } },
  summary: { roles: OWNER_ONLY_, handle: getSummary_ },
  listMembers: { roles: OWNER_ONLY_, handle: listMembers_ },
  addMember: { roles: OWNER_ONLY_, handle: addMember_ },
  updateMember: { roles: OWNER_ONLY_, handle: updateMember_ },
  deleteMember: { roles: OWNER_ONLY_, handle: deleteMember_ },
  setMemberStatus: { roles: OWNER_ONLY_, handle: setMemberStatus_ },
  getMember: { roles: OWNER_ONLY_, handle: getMember_ },
  getMemberCard: { roles: OWNER_ONLY_, handle: getMemberCard_ },
  logList: { roles: OWNER_ONLY_, handle: logList_ },
  getAttendanceByDate: { roles: OWNER_ONLY_, handle: getAttendanceByDate_ },
  getExcusesByDate: { roles: OWNER_ONLY_, handle: getExcusesByDate_ }
});

function doGet() {
  return jsonOutput_({
    ok: true,
    app: APP_CONFIG.NAME,
    message: "خدمة حاضر تعمل."
  });
}

function doPost(e) {
  try {
    const request = readApiRequest_(e);
    const result = routeAction_(request.action, request.token, request.data);
    return jsonOutput_({ ok: true, data: result === undefined ? {} : result });
  } catch (error) {
    if (error && error.isPublicError) {
      return jsonOutput_(errorResponse_(error.code, error.message));
    }

    console.error(error && error.stack ? error.stack : error);
    return jsonOutput_(errorResponse_("server", "حدث خطأ أثناء تنفيذ الطلب. حاول مرة أخرى."));
  }
}

function readApiRequest_(event) {
  const raw = event && event.postData && event.postData.contents;
  if (typeof raw !== "string" || !raw.length || raw.length > 32000) {
    throw publicError_("invalid", "الطلب غير مكتمل أو حجمه غير صالح.");
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch (error) {
    throw publicError_("invalid", "صيغة الطلب غير صالحة.");
  }

  const action = body && typeof body.action === "string" ? body.action.trim() : "";
  if (!action) {
    throw publicError_("invalid", "اسم العملية مطلوب.");
  }

  return {
    action: action,
    token: typeof body.token === "string" ? body.token.trim() : "",
    data: body.data && typeof body.data === "object" && !Array.isArray(body.data)
      ? body.data
      : {}
  };
}

function routeAction_(action, token, data) {
  if (!Object.prototype.hasOwnProperty.call(API_ROUTES_, action)) {
    throw publicError_("invalid", "العملية المطلوبة غير معروفة.");
  }

  const route = API_ROUTES_[action];
  if (route.roles) {
    if (SESSION_TOKEN_PATTERN_.test(token)) {
      prefetchForAction_(action, token);
    }
    requireRole_(token, route.roles);
  }

  return route.handle(data, token);
}

/** تجميع قراءات كاش الجلسة والبيانات المطلوبة في نداء واحد عند الإمكان. */
function prefetchForAction_(action, token) {
  const keys = [sessionKey_(token), PERF_.SPREADSHEET_ID_KEY];

  if (action === "checkIn" || action === "scan" || action === "manualCheckIn") {
    keys.push(PERF_.MEMBERS_KEY, PERF_.ATT_ROWS_KEY, PERF_.ATT_COL_KEY + today_());
  } else if (action === "listMembers" || action === "getMemberCard") {
    keys.push(PERF_.MEMBERS_KEY);
  } else if (action === "getMember") {
    keys.push(PERF_.MEMBERS_KEY, PERF_.ATT_ROWS_KEY);
  } else if (action === "summary") {
    keys.push(PERF_.SUMMARY_KEY + today_(), PERF_.MEMBERS_KEY);
  }

  prefetchCache_(keys);
}

function publicError_(code, message) {
  const error = new Error(message);
  error.isPublicError = true;
  error.code = code;
  return error;
}

function errorResponse_(code, message) {
  return { ok: false, error: code, message: message };
}

function jsonOutput_(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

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
