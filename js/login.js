(function () {
  "use strict";

  const loginForm = document.getElementById("loginForm");
  const passwordField = document.getElementById("passwordField");
  const togglePasswordBtn = document.getElementById("togglePasswordBtn");
  const eyeIcon = document.getElementById("eyeIcon");
  const submitBtn = document.getElementById("submitBtn");
  const submitBtnText = document.getElementById("submitBtnText");
  const submitBtnIcon = document.getElementById("submitBtnIcon");
  const errorMsg = document.getElementById("errorMsg");
  const errorText = document.getElementById("errorText");
  const loginNotice = document.getElementById("loginNotice");
  const loginNoticeText = document.getElementById("loginNoticeText");
  const bandLogo = document.getElementById("bandLogo");

  if (new URLSearchParams(window.location.search).get("session") === "expired") {
    showNotice("انتهت الجلسة. سجّل الدخول مجددًا.");
  }

  function showError(message) {
    errorText.textContent = message;
    errorMsg.hidden = false;
    loginNotice.hidden = true;
  }

  function showNotice(message) {
    loginNoticeText.textContent = message;
    loginNotice.hidden = false;
    errorMsg.hidden = true;
  }

  function clearMessages() {
    errorMsg.hidden = true;
    loginNotice.hidden = true;
  }

  function setLoading(isLoading) {
    submitBtn.disabled = isLoading;
    passwordField.disabled = isLoading;
    togglePasswordBtn.disabled = isLoading;

    submitBtnText.textContent = isLoading
      ? "جارٍ التحقق..."
      : "دخول";

    submitBtnIcon.textContent = isLoading
      ? "hourglass_top"
      : "arrow_forward";
  }

  function togglePasswordVisibility() {
    const isPassword = passwordField.type === "password";

    passwordField.type = isPassword ? "text" : "password";

    eyeIcon.textContent = isPassword
      ? "visibility_off"
      : "visibility";

    togglePasswordBtn.setAttribute(
      "aria-pressed",
      String(isPassword)
    );

    togglePasswordBtn.setAttribute(
      "aria-label",
      isPassword ? "إخفاء كلمة السر" : "إظهار كلمة السر"
    );

    passwordField.focus();
  }

  togglePasswordBtn.addEventListener(
    "click",
    togglePasswordVisibility
  );

  passwordField.addEventListener("input", clearMessages);

  loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (submitBtn.disabled) return;
    clearMessages();

    const password = passwordField.value;

    if (!password.trim()) {
      showError("يرجى إدخال كلمة السر.");
      passwordField.focus();
      return;
    }

    if (typeof API_URL === "undefined" || !API_URL) {
      showError("رابط الخدمة غير مضبوط. تحقق من ملف js/config.js.");
      return;
    }

    if (
      typeof api !== "function" ||
      typeof saveSession !== "function"
    ) {
      showError("تعذّر تحميل ملفات الاتصال. حدّث الصفحة وتحقق من js/api.js.");
      return;
    }

    setLoading(true);
    showNotice("يتم التحقق من كلمة السر والصلاحيات...");

    try {
      const result = await api("login", {
        password: password
      }, { authenticated: false });

      if (!result || !result.token || !result.role) {
        throw new Error("invalid_response");
      }

      if (
        result.role !== APP_ROLES.OBSERVER &&
        result.role !== APP_ROLES.OWNER
      ) {
        throw new Error("invalid_role");
      }

      saveSession(result.token, result.role);
      passwordField.value = "";

      if (result.role === APP_ROLES.OWNER) {
        window.location.replace(APP_PAGES.home);
        return;
      }

      window.location.replace(APP_PAGES.scan);

    } catch (error) {
      console.error("Login request failed.");

      showError(error.message || "تعذّر تسجيل الدخول. حاول مرة أخرى.");

      passwordField.value = "";
    } finally {
      setLoading(false);
      if (!errorMsg.hidden) passwordField.focus();
    }
  });

  bandLogo.addEventListener("error", function () {
    bandLogo.alt = "الشعار غير متوفر حالياً";
    bandLogo.style.display = "none";
  });
})();
