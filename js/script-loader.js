"use strict";

/**
 * تحميل سكربت خارجي مرة واحدة فقط (للمكتبات غير الضرورية عند فتح الصفحة).
 */
const loadedScripts = {};

function loadScriptOnce(src) {
  if (loadedScripts[src]) {
    return loadedScripts[src];
  }

  loadedScripts[src] = new Promise(function (resolve, reject) {
    const script = document.createElement("script");

    script.src = src;
    script.async = true;
    script.onload = function () {
      resolve();
    };
    script.onerror = function () {
      delete loadedScripts[src];
      script.remove();
      reject(new Error("تعذّر تحميل: " + src));
    };

    document.head.appendChild(script);
  });

  return loadedScripts[src];
}

/**
 * تشغيل مهمة عندما يكون المتصفح فارغاً (لتحميل مسبق دون إبطاء الصفحة).
 */
function runWhenIdle(task) {
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(task, { timeout: 4000 });
  } else {
    window.setTimeout(task, 1500);
  }
}
