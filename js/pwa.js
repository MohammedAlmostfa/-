"use strict";

/**
 * Hadir - Service Worker registration
 * تسجيل الـ Service Worker لتخزين الواجهة محلياً وتسريع الفتح المتكرر.
 */
(function () {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
      .then(function (registration) {
        registration.update();

        registration.addEventListener("updatefound", function () {
          const worker = registration.installing;
          if (!worker) return;

          worker.addEventListener("statechange", function () {
            if (
              worker.state === "installed" &&
              navigator.serviceWorker.controller
            ) {
              window.location.reload();
            }
          });
        });
      })
      .catch(function (error) {
        console.warn("Hadir: تعذّر تسجيل Service Worker.", error);
      });
  });
})();
