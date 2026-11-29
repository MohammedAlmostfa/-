/* إعدادات التطبيق ومفاتيح الكاش */

const ATTENDANCE_CUTOFF_KEY_ = "آخر وقت لتسجيل الحضور";
const SESSION_START_KEY_ = "وقت بداية الجلسة";
const SESSION_TYPE_KEY_ = "نوع الجلسة";
const MEMBER_ID_PATTERN_ = /^[A-Za-z0-9_-]{1,20}$/;
const SESSION_TOKEN_PATTERN_ = /^[A-Za-z0-9_-]{1,128}$/;
const SPREADSHEET_ID_PROPERTY_ = "HADIR_SPREADSHEET_ID";
const EXCUSE_TYPES_ = Object.freeze({ absence: "غياب", late: "تأخير" });
const EXCUSE_REASON_LIMIT_ = 1000;

const APP_CONFIG = Object.freeze({
  NAME: "hadir",
  TIME_ZONE: "Asia/Damascus",
  TOKEN_TTL: 21600,
  SHEETS: {
    MEMBERS: "Members",
    ATTENDANCE: "Attendance",
    SETTINGS: "Settings",
    EXCUSES: "Excuses",
    LOG: "Log"
  },
  HEADERS: {
    Members: [
      "ID",
      "الاسم الثلاثي",
      "اسم الأم",
      "الآلة",
      "الحالة",
      "تاريخ الإضافة"
    ],
    Attendance: ["ID", "الاسم"],
    Settings: ["المفتاح", "القيمة"],
    Excuses: ["التاريخ", "ID", "الاسم", "النوع", "السبب", "وقت الإرسال"],
    Log: ["الوقت", "ID", "الاسم", "الحالة", "المصدر"]
  },
  DEFAULT_SETTINGS: [
    [SESSION_START_KEY_, "08:00"],
    [ATTENDANCE_CUTOFF_KEY_, ""],
    ["كلمة سر المراقب", "غيّر-كلمة-سر-المراقب"],
    ["كلمة سر صاحب النظام", "غيّر-كلمة-سر-صاحب-النظام"],
    [SESSION_TYPE_KEY_, "بروفة"]
  ]
});

/* =====================================================
   ثوابت الأداء
   =====================================================
   كل مفتاح كاش هنا يُبطَل تلقائيًا عند أي عملية تغيّر بياناته.
   أي تعديل يدوي مباشرة في Google Sheets يظهر بعد انتهاء مدة (TTL) الكاش المعني.
   ===================================================== */
const PERF_ = Object.freeze({
  SPREADSHEET_ID_KEY: "hadir_spreadsheet_id_v1",
  SPREADSHEET_ID_TTL: 21600,

  MEMBERS_KEY: "members_rows_v1",
  MEMBERS_TTL: 600,         // قائمة الأعضاء (تُبطَل عند add/update/setMemberStatus)

  ATT_ROWS_KEY: "att_rows_v1",
  ATT_ROWS_TTL: 21600,      // خريطة ID ← رقم صف الحضور (تُتحقَّق عند كل استخدام)

  ATT_COL_KEY: "att_col_v1_",
  ATT_COL_TTL: 21600,       // رقم عمود تاريخ اليوم (يُتحقَّق من ترويسته عند كل استخدام)

  SUMMARY_KEY: "summary_v2_",
  SUMMARY_TTL: 15,          // ملخص لوحة المتابعة

  DAY_KEY: "att_day_v2_",
  DAY_TTL: 300,             // حضور تاريخ سابق (الأيام الماضية فقط)

  // حد CacheService: 100KB للقيمة. نتجاوز التخزين بدل أن يفشل الطلب.
  MAX_CACHE_CHARS: 45000
});

// ذاكرة مؤقتة لتنفيذ واحد فقط (تُصفَّر مع كل طلب جديد)
const RUNTIME_ = {
  ss: null,
  sheets: Object.create(null),
  settings: null,
  cache: Object.create(null),
  memberRows: null,
  memberRowsFresh: false,
  attMap: null,
  now: null
};
