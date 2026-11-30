"use strict";
const STORAGE_KEY = "hudong_workbench_token";
const hashToken = location.hash.slice(1);
if (hashToken) {
  try {
    sessionStorage.setItem(STORAGE_KEY, hashToken);
  } catch {}
  history.replaceState(null, "", "/");
}
const token =
  hashToken ||
  (() => {
    try {
      return sessionStorage.getItem(STORAGE_KEY) || "";
    } catch {
      return "";
    }
  })();
const $ = (s) => document.querySelector(s);
let key = "",
  timer,
  working = false,
  pollNeeded = false,
  initialized = false,
  hasProject = false,
  retryDelay = 1200,
  lastQR = "",
  seq = 0,
  afterImport = false,
  evidenceKey = "",
  evidenceURL = "";
function syncButtons(busy) {
  for (const b of document.querySelectorAll("[data-act]"))
    b.disabled = !hasProject || busy;
  $("#import").disabled = busy;
  $("#import-test").disabled = busy;
  $("#pick").disabled = busy;
  $("#rotate").disabled = !hasProject;
  $("#restart").disabled = !hasProject;
}
async function api(path, opts = {}) {
  const r = await fetch("/api/" + path, {
    ...opts,
    headers: { "X-Workbench-Session": token, ...opts.headers },
  });
  const raw = await r.text();
  let x = null;
  if (raw) {
    try {
      x = JSON.parse(raw);
    } catch {}
  }
  if (!r.ok) {
    const err = new Error(
      typeof x === "string" && x
        ? x
        : r.status === 403
          ? "工作台会话已失效，请关闭并重新打开 EXE"
          : "操作失败（HTTP " + r.status + "）",
    );
    err.status = r.status;
    throw err;
  }
  if (x === null) throw new Error("工作台返回数据无效");
  return x;
}
function tell(s, error = false) {
  $("#message").textContent = s;
  $("#message").classList.toggle("error", error);
}
let decisionID = "";
const tasks = {
  agent: "Codex 正在运行联调会话…",
  "open-ide":
    "正在打开抖音开发者工具并编译… 首次使用请留意抖音工具里的「客户端授权」、项目信任或登录弹窗。",
  test: "正在校验作品并调用 Windows 抖音开发者工具…",
  codex: "正在调用本机官方工具，然后由 Codex 分析回执…",
  desktop: "正在打开桌面 Codex…",
  folder: "正在打开工程目录…",
  qr: "正在等待官方真机预览码…",
  import: "正在导入和校验作品…",
};
async function render(s) {
  clearTimeout(timer);
  initialized = true;
  retryDelay = 1200;
  decisionID = s.approval || "";
  $("#approval").hidden = !decisionID;
  const p = s.project;
  hasProject = !!p;
  working = !!s.busy;
  pollNeeded = !!s.busy;
  syncButtons(working);
  if (p) {
    $("#title").textContent = p.title;
    $("#name").textContent = p.title;
    $("#meta").textContent =
      p.scenes +
      " 个场景 · " +
      p.media +
      " 份媒体 · " +
      (p.appId === "testappId" ? "测试 AppID" : p.appId);
    $("#frame").hidden = false;
    $("#empty").hidden = true;
    if (key !== s.preview) {
      key = s.preview;
      $("#frame").src = key;
    }
  }
  tell(
    s.busy
      ? tasks[s.busy] || "工作台正在处理中…"
      : s.error || s.message || (!p ? "等待导入作品。" : "作品已就绪。"),
    !s.busy && !!s.error,
  );
  $("#checks").replaceChildren();
  for (const x of s.report?.steps || []) {
    const l = document.createElement("li"),
      a = document.createElement("strong"),
      b = document.createElement("span");
    l.dataset.s = x.status;
    a.textContent =
      ({ passed: "完成", failed: "失败", manual: "待确认" }[x.status] ||
        x.status) +
      " · " +
      x.name;
    b.textContent = x.detail;
    l.append(a, b);
    $("#checks").append(l);
  }
  $("#ai").textContent = s.codex || "";
  $("#qr").hidden = !s.qr;
  if (!s.qr && lastQR) {
    URL.revokeObjectURL(lastQR);
    lastQR = "";
  }
  if (s.qr && !lastQR) {
    const r = await fetch("/api/qr", {
      headers: { "X-Workbench-Session": token },
    });
    if (r.ok) {
      lastQR = URL.createObjectURL(await r.blob());
      $("#qr").src = lastQR;
    }
  }
  const shot = s.report?.screenshot || "";
  if (shot !== evidenceKey) {
    if (evidenceURL) URL.revokeObjectURL(evidenceURL);
    evidenceURL = "";
    evidenceKey = shot;
    $("#evidence").hidden = true;
    if (shot) {
      const r = await fetch("/api/evidence", {
        headers: { "X-Workbench-Session": token },
      });
      if (r.ok) {
        evidenceURL = URL.createObjectURL(await r.blob());
        $("#official").src = evidenceURL;
        $("#evidence").hidden = false;
      }
    }
  }
  if (s.busy) timer = setTimeout(refresh, 650);
}
async function refresh() {
  clearTimeout(timer);
  const n = ++seq;
  try {
    const state = await api("state");
    if (n === seq) await render(state);
    return true;
  } catch (e) {
    if (n !== seq) return false;
    const msg = e && e.message ? e.message : "连接工作台失败";
    if (e && e.status === 403) {
      pollNeeded = false;
      working = false;
      syncButtons(false);
      tell(msg, true);
      return false;
    }
    if (pollNeeded || working || !initialized) {
      tell("正在重新连接工作台…（" + msg + "）", true);
      timer = setTimeout(refresh, retryDelay);
      retryDelay = Math.min(4000, retryDelay + 500);
    } else {
      syncButtons(false);
      tell(msg, true);
    }
    return false;
  }
}
$("#import").onclick = $("#pick").onclick = () => {
  afterImport = false;
  $("#file").click();
};
$("#import-test").onclick = () => {
  afterImport = true;
  $("#file").click();
};
$("#file").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  tell(tasks.import);
  pollNeeded = true;
  syncButtons(true);
  try {
    await render(await api("import", { method: "POST", body: f }));
    if (afterImport) {
      afterImport = false;
      document.querySelector('[data-act="agent"]').click();
    }
  } catch (err) {
    pollNeeded = true;
    const ok = await refresh();
    if (ok) tell(err.message, true);
  }
};
$("#rotate").onclick = () => {
  const wide = $("#phone").classList.toggle("wide");
  $("#rotate").textContent = wide ? "切换竖屏" : "切换横屏";
};
$("#restart").onclick = () => {
  if (key) $("#frame").src = new URL("restart.html", key).href;
};
for (const b of document.querySelectorAll("[data-act]"))
  b.onclick = async () => {
    if (working) return;
    if (
      b.dataset.act === "qr" &&
      !confirm(
        "将使用本机抖音登录把当前小程序发送给抖音，生成真机预览码。继续？",
      )
    )
      return;
    working = true;
    pollNeeded = true;
    syncButtons(true);
    try {
      await render(
        await api("action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: b.dataset.act,
            note: $("#note").value.trim(),
          }),
        }),
      );
    } catch (e) {
      pollNeeded = true;
      const ok = await refresh();
      if (ok && e && e.message) tell(e.message, true);
    }
  };
for (const [id, allow] of [
  ["allow", true],
  ["deny", false],
])
  $("#" + id).onclick = async () => {
    if (!decisionID) return;
    try {
      await render(
        await api("decision", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: decisionID, allow }),
        }),
      );
    } catch (e) {
      tell(e.message, true);
    }
  };
refresh();
