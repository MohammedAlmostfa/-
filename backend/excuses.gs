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
