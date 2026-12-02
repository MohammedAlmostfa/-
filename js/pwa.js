"use strict";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
      .catch(function (error) {
        console.warn("Hadir: تعذّر تسجيل Service Worker.", error);
      });
  }, { once: true });
}
