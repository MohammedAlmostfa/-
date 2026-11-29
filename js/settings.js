(function () {
  "use strict";

  if (!guard([APP_ROLES.OWNER])) return;

  const page = document.getElementById("settings-page");
  const form = document.getElementById("cutoff-form");
  const cutoff = document.getElementById("attendance-cutoff");
  const startTime = document.getElementById("session-start");
  const sessionType = document.getElementById("session-type");
  const save = document.getElementById("save-cutoff");
  const retry = document.getElementById("settings-retry");
  const settingsStatus = document.getElementById("settings-status");

  function showStatus(message, type) {
    settingsStatus.textContent = message;
    settingsStatus.className = "app-notice app-notice-" + type;
    settingsStatus.hidden = !message;
  }

  async function loadSettings() {
    retry.hidden = true;
    showStatus("جارٍ تحميل الإعدادات…", "info");

    try {
      const result = await api("attendanceSettings");
      cutoff.value = result.attendanceCutoff;
      startTime.value = result.startTime || "08:00";
      sessionType.value = result.sessionType || "بروفة";
      form.hidden = false;

      if (!startTime.value) {
        showStatus("وقت بداية الجلسة المحفوظ غير صالح. اضبط الوقت وأعد الحفظ.", "error");
      } else if (result.attendanceCutoff && !cutoff.value) {
        showStatus("الوقت المحفوظ غير صالح. اضبط وقتًا جديدًا أو احفظ الحقل فارغًا.", "error");
      } else {
        settingsStatus.hidden = true;
      }
    } catch (error) {
      showStatus(error.message, "error");
      retry.hidden = false;
    }
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (save.disabled) return;

    save.disabled = true;
    cutoff.disabled = true;
    startTime.disabled = true;
    sessionType.disabled = true;
    showStatus("جارٍ حفظ الإعدادات…", "info");

    try {
      const result = await api("setAttendanceSettings", {
        attendanceCutoff: cutoff.value,
        startTime: startTime.value,
        sessionType: sessionType.value
      });
      cutoff.value = result.attendanceCutoff;
      if (typeof result.startTime !== "string" || typeof result.sessionType !== "string") {
        throw new Error("حُفظ وقت الإغلاق. حدّث تطبيق Apps Script لحفظ بيانات الجلسة.");
      }
      startTime.value = result.startTime;
      sessionType.value = result.sessionType;
      clearApiCache("sessionInfo");
      showStatus("تم حفظ إعدادات الجلسة.", "success");
    } catch (error) {
      showStatus(error.message, "error");
    } finally {
      save.disabled = false;
      cutoff.disabled = false;
      startTime.disabled = false;
      sessionType.disabled = false;
    }
  });

  retry.addEventListener("click", loadSettings);
  page.hidden = false;
  loadSettings();
})();
