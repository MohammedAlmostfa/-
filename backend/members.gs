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
