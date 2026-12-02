"use strict";

// تُغيّر هذه النسخة عند تعديل ملفات الواجهة لضمان تجديد التخزين.
const CACHE_VERSION = "v14";
const APP_CACHE = "hadir-app-" + CACHE_VERSION;
const EXT_CACHE = "hadir-ext-" + CACHE_VERSION;

const PRECACHE = [
  "./",
  "index.html",
  "home.html",
  "scan.html",
  "members.html",
  "member-card.html",
  "all-cards.html",
  "add-member.html",
  "log.html",
  "settings.html",
  "excuse.html",
  "excuses.html",
  "manifest.webmanifest",
  "css/app.css",
  "css/login.css",
  "css/home.css",
  "css/scan.css",
  "css/members.css",
  "css/member-card.css",
  "css/all-cards.css",
  "css/add-member.css",
  "css/log.css",
  "css/attendance-forms.css",
  "css/excuses.css",
  "js/config.js",
  "js/api.js",
  "js/api-cache.js",
  "js/session.js",
  "js/script-loader.js",
  "js/member-data.js",
  "js/ui.js",
  "js/dates.js",
  "js/cards.js",
  "js/pwa.js",
  "js/login.js",
  "js/home.js",
  "js/scan.js",
  "js/members.js",
  "js/member-card.js",
  "js/all-cards.js",
  "js/add-member.js",
  "js/log.js",
  "js/settings.js",
  "js/excuse.js",
  "js/excuses.js",
  "assets/logo-256.webp",
  "assets/logo-192.png"
];

const APP_PATHS = new Set([...PRECACHE, "assets/logo-512.png"].map(function (path) {
  return new URL(path, self.registration.scope).pathname;
}));

const EXTERNAL_HOSTS = [
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(APP_CACHE).then(function (cache) {
      // نضيف كل ملف على حدة حتى لا يفشل التثبيت بسبب ملف واحد.
      return Promise.all(
        PRECACHE.map(function (path) {
          const url = new URL(path, self.registration.scope);
          return cache.add(new Request(url, { cache: "reload" })).catch(function () {});
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (key) {
            return (
              (key.startsWith("hadir-app-") && key !== APP_CACHE) ||
              (key.startsWith("hadir-ext-") && key !== EXT_CACHE)
            );
          })
          .map(function (key) {
            return caches.delete(key);
          })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function cacheResponse(event, cache, key, response) {
  if (cache && (response.ok || response.type === "opaque")) {
    event.waitUntil(cache.put(key, response.clone()).catch(function () {}));
  }
}

async function networkFirst(event, key) {
  const cache = await caches.open(APP_CACHE).catch(() => null);
  let response;

  try {
    response = await fetch(event.request, { cache: "no-cache" });
    cacheResponse(event, cache, key, response);
    if (response.status < 500) return response;
  } catch (error) {
    // انقطاع الشبكة أو خطأ الخادم يسمح بعرض الواجهة المحلية.
  }

  const cached = cache && await cache.match(key).catch(() => null);
  return cached || response || Response.error();
}

async function staleWhileRevalidate(event) {
  const request = event.request;
  const cache = await caches.open(EXT_CACHE).catch(() => null);
  const cached = cache && await cache.match(request).catch(() => null);
  const network = fetch(request, { cache: "no-cache" }).then(function (response) {
    cacheResponse(event, cache, request, response);
    return response;
  }).catch(() => Response.error());

  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  return network;
}

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (EXTERNAL_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(event));
    return;
  }

  // نحفظ ملفات الواجهة المعروفة فقط. طلبات Apps Script وبيانات المستخدم تبقى عبر الشبكة.
  if (url.origin !== self.location.origin || !APP_PATHS.has(url.pathname)) return;

  // معاملات مثل رقم البطاقة لا تحتاج نسخة HTML مستقلة في الكاش.
  const key = request.mode === "navigate" ? url.origin + url.pathname : request;
  event.respondWith(networkFirst(event, key));
});
