"use strict";

const HADIR_DATE_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});
const HADIR_DATE_LABEL = new Intl.DateTimeFormat("ar-SY", {
  timeZone: "UTC",
  dateStyle: "long"
});

/** تاريخ دمشق لتصفية التقارير، مستقل عن إعداد ساعة الجهاز. */
function getHadirDate(offsetDays = 0, now = new Date()) {
  const parts = Object.fromEntries(HADIR_DATE_FORMAT.formatToParts(now)
    .filter((part) => part.type !== "literal")
    .map((part) => [part.type, Number(part.value)]));
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offsetDays))
    .toISOString().slice(0, 10);
}

/** نعامل yyyy-MM-dd كتاريخ تقويمي عند العرض، بدون تحويله ليوم مختلف. */
function formatHadirDate(date) {
  return HADIR_DATE_LABEL.format(new Date(date + "T00:00:00Z"));
}
