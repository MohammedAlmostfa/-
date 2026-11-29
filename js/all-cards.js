"use strict";

(function () {
  if (!guard([APP_ROLES.OWNER])) return;

  const exportMessage = document.getElementById("exportMessage");
  const exportProgress = document.getElementById("exportProgress");
  const exportProgressBar = document.getElementById("exportProgressBar");
  const membershipCard = document.getElementById("membershipCard");
  const retryButton = document.getElementById("retryButton");
  const downloadButton = document.getElementById("downloadButton");
  const qrContainer = document.getElementById("qrcode");

  let isExporting = false;
  let archiveBlob = null;
  let archiveFilename = "";

  function setMessage(message, type) {
    exportMessage.textContent = message;
    exportMessage.classList.toggle("error", type === "error");
    exportMessage.classList.toggle("success", type === "success");
  }

  function setProgress(current, total) {
    const percent = total ? Math.round((current / total) * 100) : 0;
    exportProgress.setAttribute("aria-valuenow", String(percent));
    exportProgressBar.style.width = percent + "%";
  }

  function safeFilename(value) {
    return value
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[.-]+|[.-]+$/g, "")
      .slice(0, 80) || "member";
  }

  async function exportAllCards() {
    if (isExporting) return;

    isExporting = true;
    retryButton.classList.add("hidden");
    downloadButton.classList.add("hidden");
    archiveBlob = null;
    setProgress(0, 0);

    try {
      setMessage("جارٍ تحميل قائمة الأعضاء وأدوات إنشاء البطاقات...");

      const [result] = await Promise.all([
        api("listMembers"),
        loadScriptOnce(LIB_URLS.qrcode),
        loadScriptOnce(LIB_URLS.html2canvas),
        loadScriptOnce(LIB_URLS.jszip)
      ]);

      const members = getMemberArray(result);
      if (!members) throw new Error("استجابة الخادم لا تحتوي على قائمة أعضاء صالحة.");
      if (!members.length) throw new Error("لا يوجد أعضاء مسجّلون لتنزيل بطاقاتهم.");

      if (
        typeof QRCode === "undefined" ||
        typeof html2canvas !== "function" ||
        typeof JSZip !== "function"
      ) {
        throw new Error("تعذّر تحميل إحدى أدوات تجهيز البطاقات.");
      }

      const zip = new JSZip();

      for (let index = 0; index < members.length; index++) {
        const member = members[index];
        setMessage("جارٍ تجهيز البطاقة " + (index + 1) + " من " + members.length + "...");

        let renderedMember;
        try {
          renderedMember = renderMemberCard(member);
          renderMemberQr(qrContainer, renderedMember.id);
          membershipCard.classList.remove("hidden");
        } catch (error) {
          throw new Error(
            "تعذّر تجهيز بطاقة العضو رقم " + (index + 1) + ": " + error.message
          );
        }

        const image = await captureMemberCard(membershipCard);
        const filename =
          String(index + 1).padStart(3, "0") + "-" +
          safeFilename(renderedMember.id) + "-" +
          safeFilename(renderedMember.name) + ".png";

        zip.file(filename, image);
        setProgress(index + 1, members.length);
      }

      setMessage("جارٍ إنشاء ملف ZIP...");
      const archive = await zip.generateAsync(
        { type: "blob", compression: "STORE" },
        function (metadata) {
          setMessage("جارٍ إنشاء ملف ZIP... " + Math.round(metadata.percent) + "%");
        }
      );
      const date = getHadirDate();

      archiveBlob = archive;
      archiveFilename = "hadir-member-cards-" + date + ".zip";
      downloadBlob(archiveBlob, archiveFilename);
      downloadButton.classList.remove("hidden");
      setMessage(
        "تم تجهيز " + members.length + " بطاقة. إذا لم يبدأ التنزيل تلقائياً، اضغط الزر أدناه.",
        "success"
      );
    } catch (error) {
      console.error("Bulk member card export failed:", error);
      setMessage(
        error && error.message
          ? error.message
          : "تعذّر تنزيل البطاقات. تحقق من الاتصال ثم أعد المحاولة.",
        "error"
      );
      retryButton.classList.remove("hidden");
    } finally {
      isExporting = false;
    }
  }

  downloadButton.addEventListener("click", function () {
    if (archiveBlob) {
      downloadBlob(archiveBlob, archiveFilename);
    }
  });

  retryButton.addEventListener("click", exportAllCards);

  exportAllCards();
})();
