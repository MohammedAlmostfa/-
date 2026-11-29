"use strict";

/** تعبئة قالب البطاقة المشترك بين الصفحة المفردة والتنزيل الجماعي. */
function renderMemberCard(member) {
  const id = String(getMemberId(member));
  const name = String(getMemberName(member, ""));
  if (!id || !name) {
    throw new Error("بيانات البطاقة تحتاج إلى رقم عضوية واسم.");
  }

  document.getElementById("memberName").textContent = name;
  document.getElementById("memberId").textContent = id;
  document.getElementById("memberInstrument").textContent = getMemberInstrument(member, "—");
  document.getElementById("qrMemberId").textContent = id;
  return { id: id, name: name };
}

function renderMemberQr(container, id) {
  container.replaceChildren();
  new QRCode(container, {
    text: id,
    width: 104,
    height: 104,
    colorDark: "#282321",
    colorLight: "#FFFFFF",
    correctLevel: QRCode.CorrectLevel.M
  });
}

async function captureMemberCard(card) {
  if (document.fonts) await document.fonts.ready;
  const logo = card.querySelector("img");
  if (logo && typeof logo.decode === "function") await logo.decode().catch(() => {});
  await new Promise((resolve) => window.requestAnimationFrame(resolve));

  const canvas = await html2canvas(card, {
    scale: 2,
    backgroundColor: "#FFFFFF",
    useCORS: true,
    logging: false
  });
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("تعذّر إنشاء صورة البطاقة.");
  return blob;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
