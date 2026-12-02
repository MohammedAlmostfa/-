"use strict";

function firstValue(object, keys, fallback = "") {
  for (const key of keys) {
    if (
      object &&
      object[key] !== undefined &&
      object[key] !== null &&
      object[key] !== ""
    ) {
      return object[key];
    }
  }

  return fallback;
}

function getMemberId(member) {
  return firstValue(member, ["id", "ID", "memberId"]);
}

/* الاسم الثلاثي فقط — الكنية لم تعد تُعرض ولا تُستعمل في البحث. */
function getMemberName(member, fallback = "بدون اسم") {
  return firstValue(member, [
    "fullName",
    "name",
    "الاسم الثلاثي"
  ], fallback);
}

function getMemberMother(member) {
  return String(firstValue(member, [
    "motherName",
    "mother",
    "اسم الأم"
  ]));
}

function getMemberInstrument(member, fallback = "غير محددة") {
  const raw = String(firstValue(member, [
    "instrument",
    "الآلة"
  ]));

  const instruments = {
    trumpet: "ترومبيت",
    tanbour: "طنبور",
    drum: "طنبور",
    ceremonial: "مراسم"
  };

  return instruments[raw] || raw || fallback;
}

function getMemberArray(result) {
  if (Array.isArray(result)) {
    return result;
  }

  if (result && Array.isArray(result.members)) {
    return result.members;
  }

  if (result && Array.isArray(result.items)) {
    return result.items;
  }

  return null;
}

/** تطبيع موحّد للبحث بالاسم أو رقم العضو. */
function normalizeMemberSearch(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ");
}
