const assert = require("node:assert/strict");
const test = require("node:test");
const { createBackend } = require("./mock-apps-script.cjs");

const OWNER = "owner-token";
const OBSERVER = "observer-token";
const TODAY = "2026-11-29";
const memberData = { fullName: "عضو جديد", motherName: "اسم الأم", instrument: "مراسم" };

test("يرفض الطلبات غير الصالحة ويفرض الصلاحيات حسب المسار", () => {
  const { request, rawRequest } = createBackend();
  for (const raw of ["{", "null", "[]", "{}", " ".repeat(32001)]) {
    assert.equal(rawRequest(raw).error, "invalid");
  }

  for (const action of [
    "attendanceSettings", "setAttendanceSettings", "setSession", "getExcusesByDate",
    "summary", "listMembers", "getMember", "getMemberCard", "logList",
    "getAttendanceByDate", "addMember", "updateMember", "setMemberStatus", "deleteMember"
  ]) {
    assert.equal(request(action).error, "unauthorized", action);
    assert.equal(request(action, {}, OBSERVER).error, "forbidden", action);
  }

  assert.equal(request("scan", { id: "M001" }, "ش".repeat(120)).error, "unauthorized");
  assert.deepEqual(request("lookupExcuseMember", { id: "M001" }).data, {
    id: "M001", name: "عضو M001"
  });
  assert.equal(request("logout", {}, OBSERVER).ok, true);
  assert.equal(request("sessionInfo", {}, OBSERVER).error, "unauthorized");
});

test("يحفظ الإعدادات بعد التحقق ويطبّق حد الحضور حسب ساعة السيرفر", () => {
  const db = createBackend();
  const { request } = db;
  const scan = (id, action = "scan") => request(action, { id, time: "00:00" }, OBSERVER);
  const set = (data) => request("setAttendanceSettings", data, OWNER);
  const excuse = (id, type, reason) => request("submitExcuse", { id, type, reason, date: "2026-11-28" });

  assert.equal(set({ startTime: "09:00", sessionType: "عرض", attendanceCutoff: "bad" }).error, "invalid");
  assert.equal(set({ startTime: "bad", sessionType: "عرض", attendanceCutoff: "09:00" }).error, "invalid");
  assert.deepEqual(set({ startTime: "08:30", sessionType: "عرض", attendanceCutoff: "09:00" }).data,
    { startTime: "08:30", sessionType: "عرض", attendanceCutoff: "09:00" });
  assert.deepEqual(request("sessionInfo", {}, OBSERVER).data,
    { date: TODAY, startTime: "08:30", sessionType: "عرض", attendanceCutoff: "09:00" });

  assert.equal(scan("M001").data.status, "ok");
  assert.equal(scan("M001").data.status, "duplicate");
  db.timeAfterLock("2026-11-29T06:00:01Z");
  for (const action of ["scan", "checkIn", "manualCheckIn"]) {
    const result = scan("M002", action);
    assert.equal(result.error, "attendanceClosed", action);
  }

  assert.equal(excuse("M002", "late", "   ").error, "invalid");
  assert.equal(excuse("M002", "absence", "عذر غياب").ok, true);
  assert.equal(scan("M002").error, "attendanceClosed");
  assert.equal(excuse("M002", "late", "=1+1").data.date, TODAY);
  assert.equal(db.sheets.get("Excuses").rows[1][4], "'=1+1");
  assert.equal(scan("M002", "manualCheckIn").data.status, "ok");
  assert.equal(scan("M003").error, "attendanceClosed");

  db.time("2026-11-30T06:00:01Z");
  assert.equal(scan("M002").error, "attendanceClosed");
  assert.equal(set({ attendanceCutoff: "" }).ok, true);
  assert.equal(scan("M002").data.status, "ok");
});

test("يتحقق من حالة العضو وصفه داخل قفل الحضور، ويحفظ رقمه في السجل بعد الحذف", () => {
  const db = createBackend();
  const { request, sheets } = db;
  const scan = (id) => request("scan", { id }, OBSERVER);

  assert.equal(request("listMembers", {}, OWNER).ok, true);
  db.afterAcquiringLock(() => {
    // يحاكي تغييرًا حُفظ بعد تحميل كاش القائمة وقبل البدء بالكتابة.
    sheets.get("Members").rows[1][4] = "معطّل";
  });
  assert.equal(scan("M001").error, "memberDisabled");
  assert.equal(request("submitExcuse", { id: "M001", type: "late", reason: "تأخير" }).error, "memberDisabled");
  assert.equal(request("setMemberStatus", { id: "M001", status: "معطّل" }, OWNER).ok, true);
  assert.equal(request("summary", {}, OWNER).data.total, 3);

  assert.equal(request("updateMember", { ...memberData, id: "M001", status: "فعّال" }, OWNER).ok, true);
  assert.equal(scan("M004").data.status, "ok");
  assert.equal(request("deleteMember", { id: "M004" }, OWNER).data.historyPreserved, true);
  assert.equal(scan("M004").error, "notFound");

  const added = request("addMember", memberData, OWNER).data.member;
  assert.equal(added.id, "M005");
  assert.equal(sheets.get("Attendance").rows.find((row) => row[0] === "M004")[2], "09:00");
  assert.equal(scan("M005").data.status, "ok");
});

test("يحمّل بيانات البطاقة دون قراءة سجل الحضور", () => {
  const { request, sheets } = createBackend();
  const attendance = sheets.get("Attendance");
  const before = attendance.cellsRead;
  assert.deepEqual(request("getMemberCard", { id: "M001" }, OWNER).data, {
    member: { id: "M001", fullName: "عضو M001", instrument: "مراسم" }
  });
  assert.equal(attendance.cellsRead, before);
  assert.equal(request("getMember", { id: "M001" }, OWNER).data.history.length, 0);
  assert.ok(attendance.cellsRead > before);
});

test("يبقى الحضور محفوظًا إذا فشل سجل العمليات", () => {
  const { request, sheets } = createBackend();
  sheets.get("Log").appendRow = () => { throw new Error("Log unavailable"); };

  const data = { id: "M001" };
  assert.equal(request("scan", data, OBSERVER).data.status, "ok");
  assert.equal(request("scan", data, OBSERVER).data.status, "duplicate");
  assert.equal(request("getAttendanceByDate", { date: TODAY }, OWNER).data.total, 1);
  assert.equal(request("summary", {}, OWNER).data.present, 1);
});

test("يجمع تقرير اليوم الأعذار مع الغياب ويقرأ تفاصيل النطاق المطابق", () => {
  const db = createBackend();
  const { request, sheets } = db;
  const report = (date = TODAY) => request("getExcusesByDate", { date }, OWNER).data;
  const excuse = (id, type, reason) => request("submitExcuse", { id, type, reason });

  assert.equal(report().hasSession, false);
  db.time("2026-11-28T06:00:00Z");
  assert.equal(excuse("M003", "late", "عذر الأمس").ok, true);
  db.time("2026-11-29T06:00:00Z");
  sheets.get("Members").rows[4][5] = "2026-11-30";
  assert.equal(excuse("M001", "late", "تأخر الباص").ok, true);
  assert.equal(excuse("M002", "absence", "مرض").ok, true);
  assert.equal(request("scan", { id: "M001" }, OBSERVER).data.status, "ok");

  const day = report();
  const byId = Object.fromEntries(day.records.map((record) => [record.id, record]));
  assert.deepEqual(Object.keys(byId).sort(), ["M001", "M002", "M003"]);
  assert.equal(byId.M001.attended, true);
  assert.equal(byId.M002.attended, false);
  assert.equal(byId.M003.type, "unexcused");
  assert.equal(report("2026-11-28").records[0].reason, "عذر الأمس");

  const sheet = sheets.get("Excuses");
  for (let i = 0; i < 100; i++) {
    sheet.rows.splice(1, 0, ["2026-11-27", "M006", "اسم", "غياب", "سبب", "2026-11-27 09:00:00"]);
    sheet.maxRows++;
  }
  sheet.cellsRead = 0;
  report();
  assert.equal(sheet.cellsRead, 115); // 103 تواريخ، وصفّان مطابقان × ست خلايا.
});

test("التهيئة قابلة للإعادة وتحافظ على بيانات الإعدادات السابقة", () => {
  const db = createBackend();
  assert.equal(db.setup().ok, true);
  assert.equal(db.setup().ok, true);
  const settings = db.sheets.get("Settings").rows;
  assert.equal(settings.filter((row) => row[0] === db.cutoffKey).length, 1);
  assert.ok(settings.some((row) => row[1] === "owner-pw"));
  assert.equal(db.sheets.get("Excuses").rows.length, 1);
  db.useWebAppContext();
  assert.equal(db.request("lookupExcuseMember", { id: "M001" }).ok, true);
});
