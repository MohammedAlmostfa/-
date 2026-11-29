
"use strict";

/**
 * Hadir - Shared UI Utilities
 * أدوات الواجهة المشتركة بين صفحات النظام.
 */

/**
 * إظهار رسالة مؤقتة للمستخدم.
 *
 * الأنواع المدعومة:
 * success, error, warning, info
 */
function showToast(message, type = "info", duration = 3500) {
  let container = document.getElementById("toast-container");

  if (!container) {
    container = document.createElement("div");
    container.id = "toast-container";
    container.className = "toast-container";
    container.setAttribute("aria-live", "polite");
    container.setAttribute("aria-atomic", "true");
    document.body.appendChild(container);
  }

  const allowedTypes = ["success", "error", "warning", "info"];
  const safeType = allowedTypes.includes(type) ? type : "info";

  const toast = document.createElement("div");
  toast.className = `toast-message ${safeType}`;
  toast.setAttribute("role", safeType === "error" ? "alert" : "status");
  toast.textContent = String(message ?? "");

  container.appendChild(toast);

  const timeout = Number.isFinite(duration)
    ? Math.max(1000, duration)
    : 3500;

  window.setTimeout(function () {
    toast.classList.add("toast-hiding");

    window.setTimeout(function () {
      toast.remove();

      if (container.childElementCount === 0) {
        container.remove();
      }
    }, 250);
  }, timeout);
}

/**
 * اختصارات لعرض رسائل واضحة.
 */
function showSuccess(message, duration) {
  showToast(message, "success", duration);
}

function showError(message, duration) {
  showToast(message, "error", duration);
}

/**
 * تنسيق رقم مع فواصل الآلاف.
 */
function formatNumber(value) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return "0";
  }

  return new Intl.NumberFormat("ar-SY").format(number);
}

/**
 * تشغيل اهتزاز خفيف على الأجهزة التي تدعمه.
 */
function vibrateDevice(pattern = 100) {
  if (typeof navigator !== "undefined" &&
      typeof navigator.vibrate === "function") {
    navigator.vibrate(pattern);
  }
}

/**
 * تشغيل صوت قصير عند نجاح المسح أو حدوث خطأ.
 * يعتمد على تفاعل المستخدم السابق مع الصفحة،
 * وقد يمنع المتصفح الصوت حتى يتم التفاعل.
 */
function playFeedbackSound(type = "success") {
  const frequencies = {
    success: 880,
    error: 220,
    warning: 440
  };

  const frequency = frequencies[type] || frequencies.success;

  try {
    const AudioContextClass =
      window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
      return;
    }

    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = "sine";
    oscillator.frequency.value = frequency;

    gain.gain.setValueAtTime(0.08, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      0.001,
      context.currentTime + 0.16
    );

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.start();
    oscillator.stop(context.currentTime + 0.16);

    oscillator.onended = function () {
      context.close().catch(function () {});
    };
  } catch (error) {
    // الصوت ميزة إضافية، ولا يجب أن يعطّل الصفحة.
  }
}
