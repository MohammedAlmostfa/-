const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const source = readFileSync(require("node:path").join(__dirname, "../Hadir.gs"), "utf8");

class Sheet {
  constructor(rows = [], maxRows = 1000) {
    this.rows = rows;
    this.maxRows = maxRows;
    this.cellsRead = 0;
  }

  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(0, ...this.rows.map((row) => row.length)); }
  getMaxColumns() { return 1000; }
  getMaxRows() { return this.maxRows; }
  insertRowsAfter(row, count) {
    assert.equal(row, this.maxRows);
    this.maxRows += count;
  }
  appendRow(values) { this.rows.push(values); }
  deleteRow(row) { this.rows.splice(row - 1, 1); }
  setFrozenRows() {}

  getRange(row, col, height = 1, width = 1) {
    if (typeof row === "number") assert.ok(row + height - 1 <= this.maxRows);
    const value = (y, x) => this.rows[row - 1 + y]?.[col - 1 + x] ?? "";
    const write = (values) => {
      values.forEach((items, y) => {
        this.rows[row - 1 + y] ??= [];
        items.forEach((item, x) => { this.rows[row - 1 + y][col - 1 + x] = item; });
      });
      return range;
    };

    const display = (value) => String(value).replace(/^'(?=[=+\-@])/, "");
    const range = {
      getDisplayValue: () => { this.cellsRead++; return display(value(0, 0)); },
      getDisplayValues: () => {
        this.cellsRead += height * width;
        return Array.from({ length: height }, (_, y) =>
          Array.from({ length: width }, (_, x) => display(value(y, x))));
      },
      setValue: (value) => write([[value]]),
      setValues: write,
      setNumberFormat: () => range,
      setFontWeight: () => range,
      setFontColor: () => range,
      setBackground: () => range
    };
    return range;
  }
}

function createBackend() {
  const cutoffKey = "آخر وقت لتسجيل الحضور";
  const ids = ["M001", "M002", "M003", "M004"];
  const members = ids.map((id) =>
    [id, "عضو " + id, "اسم الأم", "مراسم", "فعّال", "2026-11-01"]
  );
  const sheets = new Map([
    ["Members", new Sheet([["ID", "الاسم الثلاثي", "اسم الأم", "الآلة", "الحالة", "تاريخ الإضافة"], ...members])],
    ["Settings", new Sheet([["المفتاح", "القيمة"], ["وقت بداية الجلسة", "08:00"], ["نوع الجلسة", "بروفة"], ["كلمة سر صاحب النظام", "owner-pw"]])],
    ["Attendance", new Sheet([["ID", "الاسم"], ...members.map((row) => row.slice(0, 2))])],
    ["Log", new Sheet([["الوقت", "ID", "الاسم", "الحالة", "المصدر"]])]
  ]);
  const spreadsheet = {
    getId: () => "hadir-test-sheet",
    getSheetByName: (name) => sheets.get(name) || null,
    insertSheet: (name) => { const sheet = new Sheet([], 2); sheets.set(name, sheet); return sheet; },
    setSpreadsheetTimeZone: (zone) => assert.equal(zone, "Asia/Damascus")
  };
  const cached = new Map([["session_owner-token", "owner"], ["session_observer-token", "observer"]]);
  const cache = {
    get: (key) => cached.get(key) ?? null,
    getAll: (keys) => Object.fromEntries(keys.filter((key) => cached.has(key)).map((key) => [key, cached.get(key)])),
    put: (key, value) => cached.set(key, value),
    remove: (key) => cached.delete(key)
  };
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Damascus", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  });
  let now = "2026-11-29T06:00:00Z";
  let afterLock;
  let onLock;
  let activeSpreadsheet = spreadsheet;
  const properties = new Map();
  let locked = false;
  const lock = {
    waitLock() {
      assert.ok(!locked);
      locked = true;
      if (afterLock) now = afterLock;
      afterLock = null;
      const callback = onLock;
      onLock = null;
      if (callback) callback();
    },
    releaseLock() { assert.ok(locked); locked = false; }
  };
  function context() {
    const sandbox = {
      console: { error() {} },
      Date: class extends Date {
        constructor(...args) { super(...(args.length ? args : [now])); }
      },
      SpreadsheetApp: {
        getActiveSpreadsheet: () => activeSpreadsheet,
        openById(id) { assert.equal(id, spreadsheet.getId()); return spreadsheet; },
        flush() {}
      },
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: (key) => properties.get(key) || null,
          setProperty: (key, value) => properties.set(key, value)
        })
      },
      CacheService: { getScriptCache: () => cache },
      LockService: { getScriptLock: () => lock },
      Utilities: {
        formatDate(date, zone, pattern) {
          assert.equal(zone, "Asia/Damascus");
          const parts = Object.fromEntries(format.formatToParts(date).map((p) => [p.type, p.value]));
          const day = [parts.year, parts.month, parts.day].join("-");
          if (pattern === "yyyy-MM-dd") return day;
          return day + " " + [parts.hour, parts.minute, parts.second].join(":");
        },
        getUuid: () => "owner-token"
      },
      ContentService: {
        MimeType: { JSON: "json" },
        createTextOutput: (body) => ({ setMimeType: () => body })
      }
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);
    return sandbox;
  }
  function request(action, data = {}, token = "") {
    return rawRequest(JSON.stringify({ action, token, data }));
  }
  function rawRequest(contents) {
    return JSON.parse(context().doPost({ postData: { contents } }));
  }
  return {
    request, rawRequest, sheets, cutoffKey,
    setup() { return context().setupHadir(); },
    useWebAppContext() { activeSpreadsheet = null; },
    time(value) { now = value; },
    timeAfterLock(value) { afterLock = value; },
    afterAcquiringLock(callback) { onLock = callback; }
  };
}

module.exports = { createBackend };
