"use strict";
const token = location.hash.slice(1);
history.replaceState(null, "", "/");
const $ = (s) => document.querySelector(s);
let key = "",
  timer,
  working = false,
  lastQR = "",
  seq = 0,
  afterImport = false,
  evidenceKey = "",
  evidenceURL = "";
async function api(path, opts = {}) {
  const r = await fetch("/api/" + path, {
    ...opts,
    headers: { "X-Workbench-Session": token, ...opts.headers },
  });
  const x = await r.json();
  if (!r.ok) throw new Error(typeof x === "string" ? x : "操作失败");
  return x;
}
function tell(s, error = false) {
  $("#message").textContent = s;
  $("#message").classList.toggle("error", error);
}
let decisionID = "";
const tasks = {
  agent: "Codex 正在运行联调会话…",
  "open-ide": "正在打开抖音工程。首次使用请到抖音开发者工具查看「客户端授权」或项目信任提示；左侧可以先试玩。",
  test: "正在校验作品并调用 Windows 抖音开发者工具…",
  codex: "正在调用本机官方工具，然后由 Codex 分析回执…",
  desktop: "正在打开桌面 Codex…",
  folder: "正在打开工程目录…",
  qr: "正在等待官方真机预览码…",
  import: "正在导入和校验作品…",
};
async function render(s) {
  clearTimeout(timer);
  decisionID = s.approval || "";
  $("#approval").hidden = !decisionID;
  const p = s.project;
  working = !!s.busy;
  for (const b of document.querySelectorAll("[data-act]"))
    b.disabled = !p || working;
  $("#import").disabled = working;
  $("#import-test").disabled = working;
  $("#pick").disabled = working;
  $("#rotate").disabled = !p;
  $("#restart").disabled = !p;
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
      ? tasks[s.busy]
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
  const n = ++seq;
  try {
    const state = await api("state");
    if (n === seq) await render(state);
  } catch (e) {
    tell(e.message, true);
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
  $("#import").disabled = true;
  try {
    await render(await api("import", { method: "POST", body: f }));
    if (afterImport) {
      afterImport = false;
      document.querySelector('[data-act="agent"]').click();
    }
  } catch (err) {
    await refresh();
    tell(err.message, true);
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
      await refresh();
      tell(e.message, true);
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
