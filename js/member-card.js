(function () {
  "use strict";

  if (!guard([APP_ROLES.OWNER])) return;

  const status = document.getElementById("statusMessage");
  const loading = document.getElementById("loadingState");
  const card = document.getElementById("membershipCard");
  const actions = document.getElementById("actions");
  const download = document.getElementById("downloadBtn");
  const print = document.getElementById("printBtn");
  const qrWarning = document.getElementById("qrWarning");
  const logo = document.getElementById("cardLogo");
  let loadedMemberId = "";

  function showError(message) {
    status.className = "status-message visible error";
    status.textContent = message;
  }

  async function fetchMemberCard(id) {
    try {
      return await api("getMemberCard", { id: id });
    } catch (error) {
      // توافق مؤقت مع إصدار Apps Script السابق خلال تحديث النشر.
      if (error.code !== "invalid") throw error;
      return api("getMember", { id: id });
    }
  }

  async function loadMember() {
    const id = (new URLSearchParams(window.location.search).get("id") || "").trim();
    if (!MEMBER_ID_PATTERN.test(id)) {
      loading.classList.add("hidden");
      showError("رقم العضو غير صالح. افتح البطاقة من قائمة الأعضاء.");
      return;
    }

    try {
      const [result, qrReady] = await Promise.all([
        fetchMemberCard(id),
        loadScriptOnce(LIB_URLS.qrcode).then(() => typeof QRCode === "function", () => false)
      ]);
      const member = result.member || result;
      if (String(getMemberId(member)) !== id) throw new Error("رقم العضو لا يطابق البطاقة المطلوبة.");

      const rendered = renderMemberCard(member);
      card.classList.remove("hidden");

      if (!qrReady) {
        qrWarning.textContent = "تعذّر تحميل أداة إنشاء QR. تحقّق من الاتصال وأعد تحميل الصفحة.";
        qrWarning.classList.remove("hidden");
        return;
      }

      renderMemberQr(document.getElementById("qrcode"), rendered.id);
      loadedMemberId = rendered.id;
      actions.classList.remove("hidden");
    } catch (error) {
      showError(error.message || "تعذّر تحميل بيانات العضو.");
    } finally {
      loading.classList.add("hidden");
    }
  }

  download.addEventListener("click", async function () {
    if (!loadedMemberId || download.disabled) return;

    download.disabled = true;
    const originalContent = Array.from(download.childNodes);
    download.textContent = "جارٍ تجهيز الصورة…";

    try {
      await loadScriptOnce(LIB_URLS.html2canvas);
      const image = await captureMemberCard(card);
      downloadBlob(image, "hadir-member-" + loadedMemberId + ".png");
    } catch (error) {
      showError("تعذّر إنشاء صورة البطاقة. جرّب الطباعة أو أعد المحاولة.");
    } finally {
      download.replaceChildren(...originalContent);
      download.disabled = false;
    }
  });

  print.addEventListener("click", function () {
    if (loadedMemberId) window.print();
  });

  function showLogoFallback() {
    logo.style.display = "none";
    document.getElementById("logoFallback").style.display = "block";
  }

  logo.addEventListener("error", showLogoFallback);
  if (logo.complete && !logo.naturalWidth) showLogoFallback();
  loadMember();
})();
