"use strict";

/**
 * Hadir - API Client
 * الاتصال بـ Google Apps Script.
 */

async function api(action, data = {}, options = {}) {
  if (typeof API_URL !== "string" || !API_URL.trim()) {
    throw new Error("رابط الخادم غير مضبوط في js/config.js.");
  }

  if (typeof action !== "string" || !action.trim()) {
    throw new Error("اسم العملية غير صالح.");
  }

  const token = options.authenticated === false
    ? ""
    : options.token ?? getSessionToken();

  const payload = {
    action: action.trim(),
    token: token || "",
    data: data && typeof data === "object" && !Array.isArray(data)
      ? data
      : {}
  };

  let response;

  // مهلة اختيارية (مثلاً للمسح) حتى لا يعلق التطبيق إذا تأخر الخادم.
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 0;
  const controller =
    timeoutMs && typeof AbortController !== "undefined"
      ? new AbortController()
      : null;
  const timer = controller
    ? window.setTimeout(function () { controller.abort(); }, timeoutMs)
    : null;

  try {
    response = await fetch(API_URL, {
      method: "POST",
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    });
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new Error(
        "تأخر الخادم بالرد. قد يكون الطلب قد نُفّذ، تحقق من السجل قبل إعادة المحاولة."
      );
    }

    throw new Error(
      "تعذّر الاتصال بالخادم. تحقق من الإنترنت ورابط الخدمة المنشور."
    );
  } finally {
    if (timer) {
      window.clearTimeout(timer);
    }
  }

  let result;

  try {
    result = await response.json();
  } catch (error) {
    throw new Error(
      "استجابة الخادم غير صالحة. تحقق من نشر تطبيق Google Apps Script."
    );
  }

  if (!result || typeof result !== "object") {
    throw new Error("استجابة الخادم غير صالحة.");
  }

  if (result.ok !== true) {
    const code =
      typeof result.error === "string"
        ? result.error
        : "server";

    const message =
      typeof result.message === "string" && result.message.trim()
        ? result.message
        : "تعذّر تنفيذ العملية.";

    const apiError = new Error(message);
    apiError.code = code;

    if (options.authenticated !== false && (code === "unauthorized" || code === "forbidden")) {
      clearSession();

      const currentPage = window.location.pathname
        .split("/")
        .pop();

      if (action.trim() !== "login" && currentPage !== APP_PAGES.login) {
        window.location.replace(
          APP_PAGES.login + "?session=expired"
        );
      }
    }

    throw apiError;
  }

  return result.data;
}
