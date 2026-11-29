
"use strict";

const API_URL ="https://script.google.com/macros/s/AKfycbx35ZK7TO5BN5M-_Fy8hFNP4io_bii6bmJlWa9YWPJdcS00tfbQEjLFOGPI3AyTmIXX/exec"

const APP_TIME_ZONE = "Asia/Damascus";

const APP_PAGES = Object.freeze({
  login: "index.html",
  home: "home.html",
  scan: "scan.html",
  addMember: "add-member.html",
  memberCard: "member-card.html",
  allCards: "all-cards.html",
  members: "members.html",
  member: "member.html",
  log: "log.html"
});

const APP_ROLES = Object.freeze({
  OBSERVER: "observer",
  OWNER: "owner"
});

const SESSION_KEYS = Object.freeze({
  TOKEN: "hadir_token",
  ROLE: "hadir_role"
});

/**
 * مكتبات خارجية بإصدارات مثبّتة، تُحمَّل عند الحاجة فقط (انظر loadScriptOnce في script-loader.js).
 */
const LIB_URLS = Object.freeze({
  html5Qrcode: "https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js",
  html2canvas: "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
  qrcode: "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js",
  jszip: "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"
});
