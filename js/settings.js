(function () {
  "use strict";

  if (!guard([APP_ROLES.OWNER])) return;

  const page = document.getElementById("settings-page");
  const form = document.getElementById("cutoff-form");
  const cutoff = document.getElementById("attendance-cutoff");
  const save = document.getElementById("save-cutoff");
  const retry = document.getElementById("settings-retry");
  const settingsStatus = document.getElementById("settings-status");
  const shareStatus = document.getElementById("share-status");
  const copy = document.getElementById("copy-excuse-link");
  const link = document.getElementById("open-excuse-link");

  function showStatus(element, message, type) {
    element.textContent = message;
    element.className = "app-notice app-notice-" + type;
    element.hidden = !message;
  }

  async function loadSettings() {
    retry.hidden = true;
    showStatus(settingsStatus, "جارٍ تحميل الإعدادات…", "info");

    try {
      const result = await api("attendanceSettings");
      cutoff.value = result.attendanceCutoff;
      form.hidden = false;

      if (result.attendanceCutoff && !cutoff.value) {
        showStatus(settingsStatus, "الوقت المحفوظ غير صالح. اضبط وقتًا جديدًا أو احفظ الحقل فارغًا.", "error");
      } else {
        settingsStatus.hidden = true;
      }
    } catch (error) {
      showStatus(settingsStatus, error.message, "error");
      retry.hidden = false;
    }
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (save.disabled) return;

    save.disabled = true;
    cutoff.disabled = true;
    showStatus(settingsStatus, "جارٍ حفظ الإعدادات…", "info");

    try {
      const result = await api("setAttendanceSettings", {
        attendanceCutoff: cutoff.value
      });
      cutoff.value = result.attendanceCutoff;
      clearApiCache("sessionInfo");
      showStatus(settingsStatus, "تم حفظ إعدادات وقت الحضور.", "success");
    } catch (error) {
      showStatus(settingsStatus, error.message, "error");
    } finally {
      save.disabled = false;
      cutoff.disabled = false;
    }
  });

  copy.addEventListener("click", async function () {
    try {
      await navigator.clipboard.writeText(link.href);
      showStatus(shareStatus, "تم نسخ رابط الاعتذارات.", "success");
    } catch (error) {
      showStatus(shareStatus, "افتح الرابط وانسخه من شريط العنوان.", "info");
    }
  });

  retry.addEventListener("click", loadSettings);
  page.hidden = false;
  loadSettings();
})();
