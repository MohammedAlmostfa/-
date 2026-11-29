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
