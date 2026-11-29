const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadScripts(files, globals = {}) {
  const context = vm.createContext(globals);
  files.forEach((file) => {
    const source = readFileSync(path.join(__dirname, "../js", file), "utf8");
    vm.runInContext(source, context, { filename: file });
  });
  return context;
}

test("يستخدم التقويم تاريخ دمشق عند عبور منتصف الليل", () => {
  const { getHadirDate } = loadScripts(["config.js", "dates.js"]);
  const utc = new Date("2026-11-29T21:01:00Z");
  assert.equal(getHadirDate(0, utc), "2026-11-30");
  assert.equal(getHadirDate(-1, utc), "2026-11-29");
});

test("لا تعيد قراءة جارية ملء الكاش بعد إبطاله", async () => {
  const storage = new Map();
  const sessionStorage = {
    get length() { return storage.size; },
    key: (index) => Array.from(storage.keys())[index],
    setItem: (key, value) => storage.set(key, value),
    getItem: (key) => storage.get(key),
    removeItem: (key) => storage.delete(key)
  };
  let resolveRequest;
  const scripts = loadScripts(["api-cache.js"], {
    sessionStorage,
    api: () => new Promise((resolve) => { resolveRequest = resolve; })
  });
  const renders = [];
  const pending = scripts.apiCached("listMembers", {}, (data) => renders.push(data));
  scripts.clearApiCache("listMembers");
  resolveRequest({ members: [{ id: "M001" }] });

  await pending;
  assert.equal(storage.size, 0);
  assert.deepEqual(renders, []);
});

test("تنهي مهلة API قراءة جسم الاستجابة بعد وصول الترويسات", async () => {
  const { api } = loadScripts(["config.js", "api.js"], {
    AbortController,
    window: { setTimeout, clearTimeout },
    fetch: async (_, options) => ({
      ok: true,
      json: () => new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new Error("Aborted")), { once: true });
      })
    })
  });
  await assert.rejects(
    api("lookupExcuseMember", { id: "M001" }, { timeoutMs: 10, authenticated: false }),
    { code: "timeout" }
  );
});

test("الاستجابة المتأخرة لجلسة سابقة لا تمسح الجلسة الحالية", async () => {
  let token = "old-token";
  let cleared = false;
  let resolveResponse;
  const { api } = loadScripts(["config.js", "api.js"], {
    AbortController,
    window: { setTimeout, clearTimeout },
    getSessionToken: () => token,
    clearSession: () => { cleared = true; },
    fetch: () => new Promise((resolve) => { resolveResponse = resolve; })
  });

  const pending = api("listMembers");
  token = "new-token";
  resolveResponse({
    ok: true,
    json: async () => ({ ok: false, error: "unauthorized", message: "انتهت الجلسة." })
  });

  await assert.rejects(pending, { code: "unauthorized" });
  assert.equal(cleared, false);
});
