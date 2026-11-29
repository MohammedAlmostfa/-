/* تسجيل الدخول والجلسات الإدارية */

function login_(data) {
  const password = typeof data.password === "string" ? data.password : "";
  const cache = CacheService.getScriptCache();
  const rateKey = "login_failures";
  const failures = Number(cache.get(rateKey) || 0);

  if (failures >= 10) {
    throw publicError_(
      "locked",
      "محاولات الدخول كثيرة. انتظر دقيقتين ثم حاول مجددًا."
    );
  }

  const settings = getSettings_();
  const observerPassword = String(settings["كلمة سر المراقب"] || "");
  const ownerPassword = String(settings["كلمة سر صاحب النظام"] || "");

  let role = "";

  if (
    observerPassword &&
    !observerPassword.startsWith("غيّر-") &&
    password === observerPassword
  ) {
    role = "observer";
  } else if (
    ownerPassword &&
    !ownerPassword.startsWith("غيّر-") &&
    password === ownerPassword
  ) {
    role = "owner";
  }

  if (!role) {
    cache.put(rateKey, String(failures + 1), 120);
    throw publicError_("unauthorized", "كلمة السر غير صحيحة.");
  }

  cache.remove(rateKey);

  const token = Utilities.getUuid();
  cache.put(sessionKey_(token), role, APP_CONFIG.TOKEN_TTL);

  return {
    token: token,
    role: role
  };
}

function sessionKey_(token) {
  return "session_" + token;
}

function requireRole_(token, allowedRoles) {
  if (!SESSION_TOKEN_PATTERN_.test(token)) {
    throw publicError_(
      "unauthorized",
      "انتهت الجلسة. سجّل الدخول مجددًا."
    );
  }

  const role = cacheGet_(sessionKey_(token));

  if (!role) {
    throw publicError_(
      "unauthorized",
      "انتهت الجلسة. سجّل الدخول مجددًا."
    );
  }

  if (!allowedRoles.includes(role)) {
    throw publicError_(
      "forbidden",
      "هذه العملية غير مسموحة لهذا الحساب."
    );
  }

  return role;
}

function logout_(token) {
  CacheService.getScriptCache().remove(sessionKey_(token));
  RUNTIME_.cache[sessionKey_(token)] = null;
  return { loggedOut: true };
}
