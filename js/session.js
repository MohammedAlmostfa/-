"use strict";

/**
 * قراءة بيانات الجلسة من sessionStorage.
 * تنتهي البيانات المحلية عند انتهاء جلسة المتصفح.
 */
function getSessionToken() {
  try {
    return sessionStorage.getItem(SESSION_KEYS.TOKEN) || "";
  } catch (error) {
    return "";
  }
}

function getSessionRole() {
  try {
    return sessionStorage.getItem(SESSION_KEYS.ROLE) || "";
  } catch (error) {
    return "";
  }
}

/**
 * حفظ رمز الجلسة والصلاحية بعد نجاح تسجيل الدخول.
 */
function saveSession(token, role) {
  if (typeof token !== "string" || !token.trim()) {
    throw new Error("رمز الجلسة المستلم غير صالح.");
  }

  if (!Object.values(APP_ROLES).includes(role)) {
    throw new Error("صلاحية المستخدم المستلمة غير صالحة.");
  }

  try {
    clearApiCache();
    sessionStorage.setItem(SESSION_KEYS.TOKEN, token);
    sessionStorage.setItem(SESSION_KEYS.ROLE, role);
  } catch (error) {
    throw new Error("تعذّر حفظ الجلسة في المتصفح.");
  }
}

/**
 * حذف بيانات الجلسة المحلية.
 */
function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEYS.TOKEN);
    sessionStorage.removeItem(SESSION_KEYS.ROLE);
  } catch (error) {
    // قد لا يكون التخزين متاحاً في بعض أوضاع المتصفح.
  }

  clearApiCache();
}

/**
 * حماية صفحات النظام حسب الدور المسموح.
 *
 * مثال:
 * guard([APP_ROLES.OWNER]);
 * guard([APP_ROLES.OBSERVER, APP_ROLES.OWNER]);
 *
 * هذه الحماية للواجهة فقط؛ الخادم هو المسؤول
 * عن التحقق الفعلي من صلاحية كل عملية.
 */
function guard(allowedRoles = []) {
  const token = getSessionToken();
  const role = getSessionRole();

  const hasValidSession =
    Boolean(token) &&
    Object.values(APP_ROLES).includes(role);

  const hasAllowedRole =
    Array.isArray(allowedRoles) &&
    allowedRoles.includes(role);

  if (!hasValidSession || !hasAllowedRole) {
    clearSession();

    const currentPage = window.location.pathname
      .split("/")
      .pop();

    if (currentPage !== APP_PAGES.login) {
      window.location.replace(APP_PAGES.login);
    }

    return false;
  }

  return true;
}

/**
 * نحذف البيانات المحلية فورًا، ثم نحاول إبطال الرمز في الخادم بمهلة قصيرة.
 */
async function logout() {
  const token = getSessionToken();
  clearSession();

  try {
    if (API_URL && token) {
      await api("logout", {}, { token, timeoutMs: 2500 });
    }
  } catch (error) {
    // نحذف الجلسة المحلية حتى عند تعذّر الاتصال بالخادم.
  } finally {
    window.location.replace(APP_PAGES.login);
  }
}
