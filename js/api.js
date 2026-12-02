"use strict";

/**
 * عميل Google Apps Script. نرسل JSON كنص ليتوافق مع طلبات Web App عبر النطاقات.
 * تنطبق المهلة على الاتصال وعلى قراءة الاستجابة كاملة.
 */
async function api(action, data = {}, options = {}) {
  if (typeof API_URL !== "string" || !API_URL.trim()) {
    throw new Error("رابط الخادم غير مضبوط في js/config.js.");
  }
  if (typeof action !== "string" || !action.trim()) {
    throw new Error("اسم العملية غير صالح.");
  }

  const operation = action.trim();
  const authenticated = options.authenticated !== false;
  const token = authenticated ? options.token ?? getSessionToken() : "";
  const payload = {
    action: operation,
    token: token || "",
    data: data && typeof data === "object" && !Array.isArray(data) ? data : {}
  };

  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 25000;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  let result;
  let response;

  try {
    response = await fetch(API_URL, {
      method: "POST",
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    result = await response.json();
  } catch (error) {
    if (controller.signal.aborted) {
      throw apiError_("timeout", "تأخر الخادم بالرد. تحقق من النتيجة قبل إعادة إرسال طلب حفظ.");
    }

    if (response) {
      throw apiError_("response", "استجابة الخادم غير صالحة. تحقق من نشر تطبيق Google Apps Script.");
    }
    throw apiError_("network", "تعذّر الاتصال بالخادم. تحقق من الإنترنت ورابط الخدمة المنشور.");
  } finally {
    window.clearTimeout(timer);
  }

  if (!result || typeof result !== "object" || typeof result.ok !== "boolean") {
    throw apiError_("response", "استجابة الخادم غير صالحة.");
  }

  if (!result.ok) {
    const code = typeof result.error === "string" ? result.error : "server";
    const message = typeof result.message === "string" && result.message.trim()
      ? result.message
      : "تعذّر تنفيذ العملية.";

    if (authenticated && operation !== "logout" && token &&
        token === getSessionToken() && (code === "unauthorized" || code === "forbidden")) {
      clearSession();
      if (window.location.pathname.split("/").pop() !== APP_PAGES.login) {
        window.location.replace(APP_PAGES.login + "?session=expired");
      }
    }

    throw apiError_(code, message);
  }

  if (!response.ok) {
    throw apiError_("server", "تعذّر تنفيذ العملية. رمز الاستجابة " + response.status + ".");
  }
  return result.data;
}

function apiError_(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
