(function () {
  "use strict";

  const lookupForm = document.getElementById("member-lookup-form");
  const excuseForm = document.getElementById("excuse-form");
  const memberId = document.getElementById("excuse-member-id");
  const memberName = document.getElementById("excuse-member-name");
  const type = document.getElementById("excuse-type");
  const reason = document.getElementById("excuse-reason");
  const lookup = document.getElementById("lookup-excuse-member");
  const send = document.getElementById("send-excuse");
  const status = document.getElementById("excuse-status");
  const publicRequest = { authenticated: false, timeoutMs: 25000 };
  let member = null;

  function showStatus(message, kind) {
    status.textContent = message;
    status.className = "app-notice app-notice-" + kind;
    status.hidden = !message;
  }

  function resetMember() {
    member = null;
    memberName.textContent = "";
    excuseForm.hidden = true;
    excuseForm.reset();
    status.hidden = true;
  }

  function setBusy(busy) {
    memberId.disabled = busy;
    lookup.disabled = busy;
    type.disabled = busy;
    reason.disabled = busy;
    send.disabled = busy;
  }

  memberId.addEventListener("input", resetMember);

  lookupForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (lookup.disabled) return;

    const id = memberId.value.trim();
    resetMember();
    setBusy(true);
    showStatus("جارٍ البحث عن العضو…", "info");

    try {
      member = await api("lookupExcuseMember", { id }, publicRequest);
      memberName.textContent = member.name;
      excuseForm.hidden = false;
      status.hidden = true;
    } catch (error) {
      showStatus(error.message, "error");
    } finally {
      setBusy(false);
      if (member) type.focus();
    }
  });

  excuseForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!member || send.disabled) return;

    const message = reason.value.trim();
    if (!message) {
      showStatus("أدخل سبب الغياب أو التأخير.", "error");
      reason.focus();
      return;
    }

    setBusy(true);
    showStatus("جارٍ إرسال الاعتذار…", "info");

    try {
      const result = await api("submitExcuse", {
        id: member.id,
        type: type.value,
        reason: message
      }, publicRequest);
      resetMember();
      lookupForm.reset();
      showStatus(
        result.type === "late"
          ? "تم حفظ عذر التأخير. يمكن تسجيل حضورك اليوم بعد وقت الإغلاق."
          : "تم حفظ عذر الغياب لهذا اليوم.",
        "success"
      );
    } catch (error) {
      showStatus(error.message, "error");
    } finally {
      setBusy(false);
    }
  });
})();
