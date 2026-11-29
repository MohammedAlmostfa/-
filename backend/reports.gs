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
