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
