import { readFileSync, writeFileSync } from "node:fs";

const modules = [
  "config", "storage", "domain", "settings", "auth", "members",
  "attendance", "excuses", "reports", "web", "setup"
];

const banner = `/**
 * حاضر — Google Apps Script
 * ملف مولّد من backend/*.gs عبر npm run build:backend.
 * لتحديث التطبيق، انسخ هذا الملف إلى مشروع Apps Script المرتبط بجدول البيانات.
 * خطوات التهيئة والنشر في README.md.
 */

"use strict";`;

const bundle = banner + "\n\n" + modules.map((name) => {
  const url = new URL("../backend/" + name + ".gs", import.meta.url);
  return readFileSync(url, "utf8").trimEnd();
}).join("\n\n") + "\n";

const target = new URL("../Hadir.gs", import.meta.url);
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== bundle) {
    console.error("Hadir.gs is out of date. Run npm run build:backend.");
    process.exitCode = 1;
  }
} else {
  writeFileSync(target, bundle);
}
