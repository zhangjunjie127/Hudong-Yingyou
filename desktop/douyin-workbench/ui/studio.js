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
  evidenceKey = "",
  evidenceURL = "",
  decisionID = "",
  dismissedNotice = "",
  pendingDetails = false;

const tasks = {
  agent: "Codex 正在运行联调会话…",
  "open-ide":
    "正在打开抖音开发者工具并编译… 首次使用请留意「客户端授权」或登录弹窗。",
  test: "正在校验作品并调用 Windows 抖音开发者工具…",
  codex: "正在运行本机检查，随后由 Codex 汇总结果…",
  desktop: "正在打开桌面 Codex…",
  folder: "正在打开工程目录…",
  qr: "正在向抖音请求真机预览码…",
  import: "正在导入作品 ZIP…",
};

const statusLabel = {
  passed: "通过",
  failed: "失败",
  manual: "待确认",
};

function syncButtons(busy) {
  for (const b of document.querySelectorAll("[data-act]")) {
    b.disabled = !hasProject || busy;
  }
  const imp = $("#import");
  if (imp) imp.disabled = busy;
  const pick = $("#pick");
  if (pick) pick.disabled = busy;
  const rot = $("#rotate");
  if (rot) rot.disabled = !hasProject;
  const rst = $("#restart");
  if (rst) rst.disabled = !hasProject;
}

function setMenuOpen(open) {
  const menu = $("#gear-menu");
  const btn = $("#gear-btn");
  if (menu) menu.hidden = !open;
  if (btn) btn.setAttribute?.("aria-expanded", String(Boolean(open)));
}

function setSheetOpen(sel, open) {
  const sheet = $(sel);
  if (sheet) sheet.hidden = !open;
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace(/\.0$/, "") + " KB";
  return (n / (1024 * 1024)).toFixed(1).replace(/\.0$/, "") + " MB";
}

function formatStepDetail(step) {
  if (step.name === "官方包体积" && step.detail) {
    try {
      const parsed = JSON.parse(step.detail);
      if (parsed && typeof parsed.total === "number") {
        return "小程序包体积 " + formatBytes(parsed.total);
      }
    } catch {}
  }
  return step.detail || "";
}

function summarizeReport(report) {
  const steps = report?.steps || [];
  if (!steps.length) return "";
  let passed = 0,
    failed = 0,
    manual = 0;
  for (const x of steps) {
    if (x.status === "passed") passed++;
    else if (x.status === "failed") failed++;
    else manual++;
  }
  const parts = [];
  if (passed) parts.push(passed + " 项通过");
  if (failed) parts.push(failed + " 项未通过");
  if (manual) parts.push(manual + " 项待确认");
  return "本次核查：" + parts.join(" · ");
}

function tell(text, error = false, hasDetails = false) {
  const msgEl = $("#message");
  const pill = $("#status-pill");
  const detailBtn = $("#status-details");
  const closeBtn = $("#status-close");
  if (msgEl) {
    msgEl.textContent = text;
    msgEl.classList.toggle("error", error);
  }
  if (!pill) return;
  const noticeKey = (error ? "err:" : "msg:") + text;
  if (!text || (dismissedNotice === noticeKey && !working)) {
    pill.hidden = true;
    return;
  }
  pill.hidden = false;
  pill.classList.toggle("error", error);
  if (detailBtn) detailBtn.hidden = !hasDetails;
  if (closeBtn) closeBtn.hidden = working;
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

function renderReport(s) {
  const checksEl = $("#checks");
  const rawLines = [];
  if (checksEl) checksEl.replaceChildren();
  for (const x of s.report?.steps || []) {
    if (x.detail) rawLines.push("[" + x.name + "] " + x.detail);
    if (!checksEl) continue;
    const li = document.createElement("li");
    const strong = document.createElement("strong");
    const span = document.createElement("span");
    li.dataset.s = x.status;
    strong.textContent = (statusLabel[x.status] || x.status) + " · " + x.name;
    span.textContent = formatStepDetail(x);
    li.append(strong, span);
    checksEl.append(li);
  }

  const summary = summarizeReport(s.report);
  const summaryEl = $("#summary-line");
  if (summaryEl) {
    summaryEl.textContent = summary;
    summaryEl.hidden = !summary;
  }

  const aiEl = $("#ai");
  if (aiEl) {
    aiEl.textContent = s.codex || "";
    aiEl.hidden = !s.codex;
  }

  const rawEl = $("#raw-log");
  const rawWrap = $("#raw-details");
  if (rawEl && rawWrap) {
    rawEl.textContent = rawLines.join("\n");
    rawWrap.hidden = !rawLines.length;
  }
}

async function syncMedia(s) {
  const qrCard = $("#qr-card");
  const qrImg = $("#qr");
  let qrJustLoaded = false;
  if (qrImg) qrImg.hidden = !s.qr;
  if (qrCard) qrCard.hidden = !s.qr;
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
      if (qrImg) qrImg.src = lastQR;
      qrJustLoaded = true;
    }
  }

  const shot = s.report?.screenshot || "";
  if (shot !== evidenceKey) {
    if (evidenceURL) URL.revokeObjectURL(evidenceURL);
    evidenceURL = "";
    evidenceKey = shot;
    setSheetOpen("#evidence", false);
    if (shot) {
      const r = await fetch("/api/evidence", {
        headers: { "X-Workbench-Session": token },
      });
      if (r.ok) {
        evidenceURL = URL.createObjectURL(await r.blob());
        const off = $("#official");
        if (off) off.src = evidenceURL;
        setSheetOpen("#evidence", true);
      }
    }
  }
  return qrJustLoaded;
}

async function render(s) {
  clearTimeout(timer);
  initialized = true;
  retryDelay = 1200;
  decisionID = s.approval || "";
  setSheetOpen("#approval", Boolean(decisionID));

  const p = s.project;
  hasProject = !!p;
  working = !!s.busy;
  pollNeeded = !!s.busy;
  document.body?.classList?.toggle?.("idle", !p);
  const dock = $("#dock");
  if (dock) dock.hidden = !p;
  syncButtons(working);

  if (p) {
    const titleEl = $("#title");
    const nameEl = $("#name");
    const metaEl = $("#meta");
    if (titleEl) titleEl.textContent = p.title;
    if (nameEl) nameEl.textContent = p.title;
    if (metaEl) {
      metaEl.textContent = p.scenes + " 个场景 · " + p.media + " 份媒体";
    }
    const frame = $("#frame");
    const empty = $("#empty");
    if (frame) frame.hidden = false;
    if (empty) empty.hidden = true;
    if (key !== s.preview && frame) {
      key = s.preview;
      frame.src = key;
    }
  }

  renderReport(s);
  const qrJustLoaded = await syncMedia(s);

  const hasDetails = Boolean(
    (s.report?.steps && s.report.steps.length) ||
    s.codex ||
    s.qr ||
    s.report?.screenshot,
  );
  const detailsMenuBtn = $("#open-details");
  if (detailsMenuBtn) detailsMenuBtn.hidden = !hasDetails;

  const isQuietReady =
    !s.busy && !s.error && (!s.message || s.message === "作品已就绪。");
  const statusText = s.busy
    ? tasks[s.busy] || "工作台正在处理中…"
    : s.error || (isQuietReady ? "" : s.message);

  if (s.busy || s.error) dismissedNotice = "";
  tell(statusText, !s.busy && !!s.error, hasDetails);

  if (!s.busy && (qrJustLoaded || (pendingDetails && hasDetails && !s.error))) {
    pendingDetails = false;
    setSheetOpen("#details-sheet", true);
  } else if (!s.busy) {
    pendingDetails = false;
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

async function uploadZip(file) {
  if (!file) return;
  setMenuOpen(false);
  dismissedNotice = "";
  tell(tasks.import);
  pollNeeded = true;
  syncButtons(true);
  try {
    await render(await api("import", { method: "POST", body: file }));
  } catch (err) {
    pollNeeded = true;
    const ok = await refresh();
    if (ok) tell(err.message, true);
  }
}

async function runAction(action) {
  if (working) return;
  setMenuOpen(false);
  dismissedNotice = "";
  pendingDetails =
    action === "test" || action === "codex" || action === "agent";
  working = true;
  pollNeeded = true;
  syncButtons(true);
  try {
    const noteEl = $("#note");
    await render(
      await api("action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          note: noteEl ? noteEl.value.trim() : "",
        }),
      }),
    );
  } catch (e) {
    pendingDetails = false;
    pollNeeded = true;
    const ok = await refresh();
    if (ok && e && e.message) tell(e.message, true);
  }
}

function bindEvents() {
  const gearBtn = $("#gear-btn");
  if (gearBtn) {
    gearBtn.onclick = (e) => {
      e?.stopPropagation?.();
      const menu = $("#gear-menu");
      setMenuOpen(menu ? menu.hidden : false);
    };
  }

  document.addEventListener?.("click", (e) => {
    const menu = $("#gear-menu");
    if (!menu || menu.hidden) return;
    if (!e?.target?.closest?.(".gear-wrap")) setMenuOpen(false);
  });

  document.addEventListener?.("keydown", (e) => {
    if (e?.key !== "Escape") return;
    setMenuOpen(false);
    setSheetOpen("#qr-confirm", false);
    setSheetOpen("#details-sheet", false);
  });

  const openPicker = () => {
    setMenuOpen(false);
    $("#file")?.click();
  };
  const imp = $("#import");
  const pick = $("#pick");
  if (imp) imp.onclick = openPicker;
  if (pick) pick.onclick = openPicker;

  const fileEl = $("#file");
  if (fileEl) {
    fileEl.onchange = async (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      await uploadZip(f);
    };
  }

  document.addEventListener?.("dragover", (e) => {
    e?.preventDefault?.();
    document.body?.classList?.add("drag-over");
  });
  document.addEventListener?.("dragleave", (e) => {
    if (!e?.relatedTarget) document.body?.classList?.remove("drag-over");
  });
  document.addEventListener?.("drop", async (e) => {
    e?.preventDefault?.();
    document.body?.classList?.remove("drag-over");
    const f = e?.dataTransfer?.files?.[0];
    if (f && f.name?.toLowerCase().endsWith(".zip")) {
      await uploadZip(f);
    } else if (f) {
      tell("请拖入 .zip 格式的作品导出包。", true);
    }
  });

  const rotateBtn = $("#rotate");
  if (rotateBtn) {
    rotateBtn.onclick = () => {
      const wide = $("#phone").classList.toggle("wide");
      rotateBtn.textContent = wide ? "切换竖屏" : "切换横屏";
    };
  }

  const restartBtn = $("#restart");
  if (restartBtn) {
    restartBtn.onclick = () => {
      if (key) $("#frame").src = new URL("restart.html", key).href;
    };
  }

  for (const b of document.querySelectorAll("[data-act]")) {
    b.onclick = async () => {
      if (working) return;
      if (b.dataset.act === "qr") {
        setMenuOpen(false);
        const qrConfirm = $("#qr-confirm");
        if (qrConfirm) {
          setSheetOpen("#qr-confirm", true);
          return;
        }
        if (
          !confirm(
            "将使用本机抖音登录把当前小程序发送给抖音，生成真机预览码。继续？",
          )
        ) {
          return;
        }
      }
      await runAction(b.dataset.act);
    };
  }

  const qrCancel = $("#qr-cancel");
  const qrProceed = $("#qr-proceed");
  if (qrCancel) qrCancel.onclick = () => setSheetOpen("#qr-confirm", false);
  if (qrProceed) {
    qrProceed.onclick = async () => {
      setSheetOpen("#qr-confirm", false);
      await runAction("qr");
    };
  }

  for (const sel of ["#status-details", "#open-details"]) {
    const btn = $(sel);
    if (btn) {
      btn.onclick = () => {
        setMenuOpen(false);
        setSheetOpen("#details-sheet", true);
      };
    }
  }
  const detailsClose = $("#details-close");
  if (detailsClose) {
    detailsClose.onclick = () => setSheetOpen("#details-sheet", false);
  }
  for (const backdropSel of ["#qr-confirm", "#details-sheet"]) {
    const el = $(backdropSel);
    if (el) {
      el.onclick = (e) => {
        if (e?.target === el) setSheetOpen(backdropSel, false);
      };
    }
  }

  const statusClose = $("#status-close");
  if (statusClose) {
    statusClose.onclick = () => {
      const pill = $("#status-pill");
      const msgEl = $("#message");
      if (pill && msgEl) {
        dismissedNotice =
          (pill.classList?.contains?.("error") ? "err:" : "msg:") +
          (msgEl.textContent || "");
        pill.hidden = true;
      }
    };
  }

  for (const [id, allow] of [
    ["allow", true],
    ["deny", false],
  ]) {
    const btn = $("#" + id);
    if (btn) {
      btn.onclick = async () => {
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
    }
  }
}

bindEvents();
refresh();
