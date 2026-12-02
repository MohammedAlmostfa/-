"use strict";

const loadedScripts = new Map();

/** طلب واحد لكل مكتبة، مع إعادة المحاولة بعد الخطأ أو انتهاء المهلة. */
function loadScriptOnce(src) {
  if (loadedScripts.has(src)) return loadedScripts.get(src);

  const request = new Promise(function (resolve, reject) {
    const script = document.createElement("script");
    const timer = window.setTimeout(fail, 15000);
    script.src = src;
    script.async = true;

    function cleanup() {
      window.clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
    }

    function fail() {
      cleanup();
      loadedScripts.delete(src);
      script.remove();
      reject(new Error("تعذّر تحميل المكتبة: " + src));
    }

    script.onload = function () {
      cleanup();
      resolve();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });

  loadedScripts.set(src, request);
  return request;
}

function runWhenIdle(task) {
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(task, { timeout: 4000 });
  } else {
    window.setTimeout(task, 1500);
  }
}
