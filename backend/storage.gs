/* Google Sheets، القفل، وكاش التنفيذ */

function getSpreadsheet_() {
  if (RUNTIME_.ss) return RUNTIME_.ss;

  let id = cacheGet_(PERF_.SPREADSHEET_ID_KEY);
  if (!id) {
    id = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_ID_PROPERTY_);
    if (id) cachePut_(PERF_.SPREADSHEET_ID_KEY, id, PERF_.SPREADSHEET_ID_TTL);
  }

  // في Web App نفتح الجدول المحفوظ بالمعرّف. السياق النشط متاح من المحرر كذلك.
  RUNTIME_.ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!RUNTIME_.ss) {
    throw new Error("لم يتم ربط جدول حاضر. شغّل setupHadir من محرر Apps Script المرتبط بالجدول.");
  }

  return RUNTIME_.ss;
}

function ensureAppSheet_(ss, name) {
  const sheet = ss.getSheetByName(name) || ss.insertSheet(name);

  if (sheet.getLastRow() === 0) {
    const headers = APP_CONFIG.HEADERS[name];
    sheet.getRange(1, 1, 1, headers.length)
      .setValues([headers])
      .setFontWeight("bold");
    sheet.setFrozenRows(1);
  }

  return sheet;
}

function getSheet_(name) {
  if (RUNTIME_.sheets[name]) return RUNTIME_.sheets[name];

  const ss = getSpreadsheet_();
  const sheet = ss && ss.getSheetByName(name);

  if (!sheet) {
    throw new Error(
      'الورقة "' + name + '" غير موجودة. شغّل setupHadir() أولًا.'
    );
  }

  RUNTIME_.sheets[name] = sheet;
  return sheet;
}

function withScriptLock_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}

function cacheGet_(key) {
  if (Object.prototype.hasOwnProperty.call(RUNTIME_.cache, key)) {
    return RUNTIME_.cache[key];
  }

  const value = CacheService.getScriptCache().get(key);
  RUNTIME_.cache[key] = value === undefined ? null : value;

  return RUNTIME_.cache[key];
}

function prefetchCache_(keys) {
  const found = CacheService.getScriptCache().getAll(keys);

  keys.forEach(function (key) {
    RUNTIME_.cache[key] = Object.prototype.hasOwnProperty.call(found, key)
      ? found[key]
      : null;
  });
}

function cachePut_(key, value, ttlSeconds) {
  if (String(value).length > PERF_.MAX_CACHE_CHARS) {
    // كبيرة على الكاش: نتجاوزه (يبقى الأداء كما كان بدونه)
    RUNTIME_.cache[key] = null;
    return false;
  }

  try {
    CacheService.getScriptCache().put(key, value, ttlSeconds);
    RUNTIME_.cache[key] = value;
    return true;
  } catch (error) {
    RUNTIME_.cache[key] = null;
    return false;
  }
}

function cacheRemove_(key) {
  RUNTIME_.cache[key] = null;
  try {
    CacheService.getScriptCache().remove(key);
  } catch (error) {
    console.warn("Hadir cache invalidation failed for " + key);
  }
}

function clearAppCaches_() {
  [
    PERF_.SPREADSHEET_ID_KEY,
    PERF_.MEMBERS_KEY,
    PERF_.ATT_ROWS_KEY,
    PERF_.SUMMARY_KEY + today_(),
    PERF_.ATT_COL_KEY + today_()
  ].forEach(function (key) {
    cacheRemove_(key);
  });

  RUNTIME_.memberRows = null;
  RUNTIME_.memberRowsFresh = false;
  RUNTIME_.attMap = null;
  RUNTIME_.settings = null;
}

function invalidateMembers_() {
  RUNTIME_.memberRows = null;
  RUNTIME_.memberRowsFresh = false;
  cacheRemove_(PERF_.MEMBERS_KEY);
  invalidateSummary_();
}

function invalidateSummary_() {
  cacheRemove_(PERF_.SUMMARY_KEY + today_());
}
