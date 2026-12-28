/* global window, document, setInterval, clearInterval, MutationObserver */
window.__ModuleLoader__.load({
  id: "dsh-sensenova-quota",
  factory: () => {
    const NS = "dsh-sensenova-quota";
    // 复用原插件的路由（同源，文档相对路径——子路径部署也能解析）
    const API = "api/dsh-connect-sensenova-token-plan";
    const SNAPSHOT_PATH = `${API}/snapshot`;
    const ACCOUNT_PATH = `${API}/account`;

    const FETCH_TIMEOUT_MS = 30000;

    // ---------------------------------------------------------------- utilities
    function apiFetch(path, method, body) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      return fetch(path, {
        method: method || "GET",
        headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
    }

    function fmt(n) {
      if (typeof n !== "number" || !Number.isFinite(n)) return "—";
      // 千分位 + 去掉多余小数
      const isInt = Number.isInteger(n);
      return n.toLocaleString("en-US", {
        minimumFractionDigits: isInt ? 0 : 2,
        maximumFractionDigits: isInt ? 0 : 2,
      });
    }

    /**
     * A reset / expiry moment, as `HH:MM`.
     *
     * The clock time is what the user acts on. The date is dropped when the
     * moment falls on the same day, because a reset later today reads as
     * "today at 16:45" whether or not the date is spelled out. When it does
     * NOT fall today, the day is kept — "16:45" alone would be ambiguous.
     */
    function fmtDate(epochSeconds) {
      if (!epochSeconds) return "—";
      const d = new Date(epochSeconds * 1000);
      if (Number.isNaN(d.getTime())) return "—";
      const now = new Date();
      const hh = String(d.getHours()).padStart(2, "0");
      const mm = String(d.getMinutes()).padStart(2, "0");
      const time = `${hh}:${mm}`;
      const sameDay = d.getFullYear() === now.getFullYear()
        && d.getMonth() === now.getMonth()
        && d.getDate() === now.getDate();
      if (sameDay) return time;
      // Another day: name it, so the hour is not read as tonight.
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      if (d.getFullYear() === tomorrow.getFullYear()
        && d.getMonth() === tomorrow.getMonth()
        && d.getDate() === tomorrow.getDate()) return `明天 ${time}`;
      return `${d.getMonth() + 1}/${d.getDate()} ${time}`;
    }

    /**
     * The share of a window still available, as a percentage of its limit.
     *
     * REMAINING, not used: a quota strip that fills up as the allowance is
     * consumed reads backwards — the bar getting longer means less room. The
     * bar here shortens, and the colour says how little is left.
     */
    function remainingPct(used, limit) {
      if (typeof used !== "number" || typeof limit !== "number" || limit <= 0) return null;
      return Math.max(0, Math.min(100, ((limit - used) / limit) * 100));
    }

    // ---------------------------------------------------------------- styles
    const STYLE_ID = "dsh-sensenova-quota-styles";
    const CSS = `
      [data-sensenova-quota-slot] { margin: 0; }
      .snq-card { font-size: 12px; line-height: 1.45; padding: 8px 9px; border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent); }
      .snq-card * { box-sizing: border-box; }
      .snq-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px; cursor: pointer; user-select: none; }
      .snq-head[data-collapsible="false"] { cursor: default; }
      .snq-title { font-weight: 600; font-size: 12px; display: flex; align-items: center; gap: 5px; }
      .snq-title::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #7c5cff; flex: none; }
      .snq-summary { font-size: 10px; opacity: .75; flex: 1; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .snq-chevron { font-size: 10px; opacity: .5; transition: transform .15s ease; flex: none; }
      .snq-card.snq-open .snq-chevron { transform: rotate(90deg); }
      .snq-card:not(.snq-open) .snq-body { display: none; }
      .snq-card:not(.snq-open) .snq-head { margin-bottom: 0; }
      .snq-status { font-size: 10px; opacity: .75; }
      .snq-logout { background: none; border: none; color: inherit; font-size: 10px; cursor: pointer; padding: 0; opacity: .6; text-decoration: underline; }
      .snq-logout:hover { opacity: 1; color: #e5484d; }
      .snq-pool { border: 1px solid color-mix(in srgb, currentColor 10%, transparent); border-radius: 8px; padding: 8px 9px; margin-bottom: 6px; background: color-mix(in srgb, currentColor 3%, transparent); }
      .snq-pool-name { font-weight: 600; font-size: 11px; margin-bottom: 4px; }
      .snq-balance { font-size: 17px; font-weight: 700; letter-spacing: .2px; }
      .snq-balance small { font-size: 10px; font-weight: 400; opacity: .6; margin-left: 3px; }
      .snq-window { margin-top: 6px; }
      .snq-window-label { display: flex; justify-content: space-between; font-size: 10px; opacity: .8; margin-bottom: 2px; }
      .snq-window-label b { font-weight: 600; }
      .snq-bar { height: 5px; border-radius: 3px; background: color-mix(in srgb, currentColor 12%, transparent); overflow: hidden; }
      .snq-bar > i { display: block; height: 100%; border-radius: 3px; background: linear-gradient(90deg, #7c5cff, #a78bfa); }
      .snq-bar > i.warn { background: linear-gradient(90deg, #f59e0b, #fbbf24); }
      .snq-bar > i.danger { background: linear-gradient(90deg, #ef4444, #f87171); }
      .snq-foot { display: flex; justify-content: space-between; gap: 8px; margin-top: 5px; font-size: 10px; opacity: .78; }
      .snq-grant { margin-top: 5px; padding-top: 4px; border-top: 1px dashed color-mix(in srgb, currentColor 12%, transparent); font-size: 10px; display: flex; justify-content: space-between; gap: 8px; }
      .snq-grant b { font-weight: 600; }
      .snq-empty, .snq-error { padding: 8px 9px; border: 1px dashed color-mix(in srgb, currentColor 14%, transparent); border-radius: 8px; font-size: 11px; opacity: .8; }
      .snq-login-form { margin-top: 4px; padding: 8px 9px; border: 1px solid color-mix(in srgb, currentColor 12%, transparent); border-radius: 8px; display: flex; flex-direction: column; gap: 5px; background: color-mix(in srgb, currentColor 3%, transparent); }
      .snq-login-form input { background: color-mix(in srgb, currentColor 5%, transparent); border: 1px solid color-mix(in srgb, currentColor 15%, transparent); color: inherit; border-radius: 5px; padding: 4px 6px; font-size: 11px; }
      .snq-login-form input::placeholder { color: currentColor; opacity: .4; }
      .snq-login-form input:focus { outline: 1px solid #7c5cff; outline-offset: -1px; }
      .snq-login-form button { background: #7c5cff; border: none; color: #fff; border-radius: 5px; padding: 5px; font-size: 11px; cursor: pointer; font-weight: 600; }
      .snq-login-form button:disabled { opacity: .5; cursor: not-allowed; }
      .snq-login-form .hint { font-size: 10px; opacity: .6; }
      .snq-login-link { background: #7c5cff; color: #fff; border: none; border-radius: 6px; padding: 6px 8px; font-size: 11px; cursor: pointer; font-weight: 600; width: 100%; }
      .snq-login-link:hover { filter: brightness(1.1); }
      .snq-login-err { color: #e5484d; font-size: 10px; margin-top: 2px; }
      .snq-history { display: flex; flex-direction: column; gap: 3px; margin-top: 2px; }
      .snq-history-title { font-size: 10px; opacity: .6; }
      .snq-history-row { display: flex; align-items: center; gap: 4px; }
      .snq-history-pick { flex: 1; min-width: 0; text-align: left; background: color-mix(in srgb, currentColor 8%, transparent); border: none; border-radius: 5px; padding: 4px 6px; font-size: 11px; cursor: pointer; color: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .snq-history-pick:hover { background: color-mix(in srgb, currentColor 16%, transparent); }
      .snq-history-del { background: transparent; border: none; color: inherit; opacity: .5; cursor: pointer; font-size: 12px; line-height: 1; padding: 2px 4px; }
      .snq-history-del:hover { opacity: 1; }
      .snq-spin { display: inline-block; width: 9px; height: 9px; border: 2px solid rgba(255,255,255,.35); border-top-color: #fff; border-radius: 50%; animation: snq-spin .7s linear infinite; vertical-align: -1px; }
      .snq-body { display: flex; flex-direction: column; gap: 4px; }
      @keyframes snq-spin { to { transform: rotate(360deg); } }
    `;

    function ensureStyles() {
      if (document.getElementById(STYLE_ID)) return;
      const el = document.createElement("style");
      el.id = STYLE_ID;
      el.textContent = CSS;
      document.head.appendChild(el);
    }

    // ---------------------------------------------------------------- state
    let container = null;
    let pollTimer = null;
    let polling = false;
    let lastError = null;
    let busy = false;

    // ---------------------------------------------------------------- rendering
    function el(tag, props, ...children) {
      const node = document.createElement(tag);
      if (props) {
        for (const [k, v] of Object.entries(props)) {
          if (k === "className") node.className = v;
          else if (k === "dataset") Object.assign(node.dataset, v);
          else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
          else if (v !== undefined && v !== null) node.setAttribute(k, v);
        }
      }
      for (const child of children) {
        if (child === null || child === undefined) continue;
        node.appendChild(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
      }
      return node;
    }

    function renderWindow(label, w) {
      if (!w || typeof w.limit !== "number" || typeof w.used !== "number") return null;
      const left = remainingPct(w.used, w.limit);
      // The bar shows what is LEFT, so a short bar is the alarming one.
      const barClass = left === null ? "" : left <= 10 ? "danger" : left <= 30 ? "warn" : "";
      const reset = fmtDate(w.resetAt);
      const leftValue = Math.max(0, w.limit - w.used);
      return el("div", { className: "snq-window" },
        el("div", { className: "snq-window-label" },
          el("span", null, label),
          el("b", null, `${fmt(w.used)} / ${fmt(w.limit)}`),
        ),
        el("div", { className: "snq-bar" }, el("i", { className: barClass, style: `width:${left === null ? 0 : left}%` })),
        el("div", { className: "snq-foot" },
          el("span", null, left === null ? "—" : `剩余 ${left.toFixed(1)}% · ${fmt(leftValue)}`),
          reset !== "—" ? el("span", null, `重置 ${reset}`) : null,
        ),
      );
    }

    function renderPool(pool) {
      const name = pool?.name || "积分池";
      const win5 = pool?.window5h;
      const win7 = pool?.window7d;
      const grant = typeof pool?.grantBalance === "number" && pool.grantBalance > 0;
      // The headline number is what is LEFT of the weekly allowance — the
      // same figure the bars below report, so the card answers one question
      // ("how much room do I have") instead of two.
      const weekly = win7 ?? win5;
      const left = weekly && typeof weekly.limit === "number" && typeof weekly.used === "number"
        ? Math.max(0, weekly.limit - weekly.used)
        : null;
      return el("div", { className: "snq-pool", key: pool?.id },
        el("div", { className: "snq-pool-name" }, name),
        el("div", { className: "snq-balance" },
          left === null ? "—" : fmt(left),
          el("small", null, "积分剩余 / 周"),
        ),
        renderWindow("5h 窗口", win5),
        renderWindow("周额度", win7),
        grant ? el("div", { className: "snq-grant" },
          el("span", null, "返赠"),
          el("b", null, `${fmt(pool.grantBalance)} · ${fmtDate(pool.nearestGrantExpiry)} 到期`),
        ) : null,
      );
    }

    /**
     * The sign-in form.
     *
     * It is built ONCE and kept alive across renders: a form that is torn down
     * and rebuilt on every render loses what the user typed and leaves the
     * button stuck in its disabled state. Only the error line and the button
     * label are touched afterwards.
     */
    const loginUi = {
      root: null, user: null, pass: null, button: null, error: null, history: null,
    };

    function buildLoginForm() {
      const user = el("input", { type: "text", placeholder: "商汤控制台账号", autocomplete: "username" });
      const pass = el("input", { type: "password", placeholder: "密码", autocomplete: "current-password" });
      const error = el("div", { className: "snq-login-err" });
      const button = el("button", { onClick: () => submitLogin() }, "登录");
      const onKey = (e) => { if (e.key === "Enter") submitLogin(); };
      user.addEventListener("keydown", onKey);
      pass.addEventListener("keydown", onKey);
      loginUi.user = user;
      loginUi.pass = pass;
      loginUi.error = error;
      loginUi.button = button;
      loginUi.history = el("div", { className: "snq-history" });
      loginUi.root = el("div", { className: "snq-login-form" },
        user, pass, button,
        el("div", { className: "hint" }, "使用商汤控制台（platform.sensenova.cn）账号，登录一次后自动续期。"),
        loginUi.history,
        error,
      );
      return loginUi.root;
    }

    /**
     * Saved accounts, most recent first.
     *
     * `[{ user, pass, at }]` in localStorage, next to the collapse preference.
     * The user asked for this: pick a previously used account and both fields
     * fill in. Plain text on disk is the cost of that; it is the same place the
     * renderer keeps its own state, not a file this plugin writes elsewhere.
     */
    const ACCOUNTS_KEY = "dsh-sensenova-quota:accounts";
    const MAX_ACCOUNTS = 8;

    function loadAccounts() {
      try {
        const raw = window.localStorage?.getItem(ACCOUNTS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter((a) => a && typeof a.user === "string" && a.user !== "" && typeof a.pass === "string")
          .slice(0, MAX_ACCOUNTS);
      } catch {
        return [];
      }
    }

    function saveAccounts(list) {
      try {
        window.localStorage?.setItem(ACCOUNTS_KEY, JSON.stringify(list));
      } catch {
        // A shell with no storage is not a reason to fail the card.
      }
    }

    function rememberAccount(user, pass) {
      const rest = loadAccounts().filter((a) => a.user !== user);
      saveAccounts([{ user, pass, at: Date.now() }, ...rest].slice(0, MAX_ACCOUNTS));
    }

    function forgetAccount(user) {
      saveAccounts(loadAccounts().filter((a) => a.user !== user));
    }

    /** Rebuild the saved-account list inside the form; hidden when empty. */
    function renderHistory() {
      const box = loginUi.history;
      if (box === null) return;
      box.textContent = "";
      const accounts = loadAccounts();
      if (accounts.length === 0) {
        box.style.display = "none";
        return;
      }
      box.style.display = "";
      box.appendChild(el("div", { className: "snq-history-title" }, "历史账号"));
      for (const account of accounts) {
        const pick = el("button", {
          className: "snq-history-pick",
          title: "点击填入账号和密码",
          onClick: () => {
            if (loginUi.user !== null) loginUi.user.value = account.user;
            if (loginUi.pass !== null) loginUi.pass.value = account.pass;
          },
        }, account.user);
        const del = el("button", {
          className: "snq-history-del",
          title: "删除这个历史账号",
          onClick: () => { forgetAccount(account.user); renderHistory(); },
        }, "×");
        box.appendChild(el("div", { className: "snq-history-row" }, pick, del));
      }
    }

    /**
     * Show the form. The error line survives a poll — a failure message that
     * vanished after thirty seconds would look like the login never happened.
     */
    function showLoginForm() {
      if (loginUi.root === null) {
        buildLoginForm();
        loginUi.error.style.display = "none";
      }
      renderHistory();
      return loginUi.root;
    }

    function setLoginBusy(on) {
      busy = on;
      if (loginUi.button === null) return;
      loginUi.button.disabled = on;
      loginUi.button.textContent = on ? "登录中…" : "登录";
    }

    async function submitLogin() {
      if (busy || loginUi.user === null) return;
      const username = loginUi.user.value.trim();
      const password = loginUi.pass.value;
      if (!username || !password) {
        loginUi.error.textContent = "请输入账号和密码";
        loginUi.error.style.display = "block";
        return;
      }
      setLoginBusy(true);
      loginUi.error.style.display = "none";
      try {
        const res = await apiFetch(ACCOUNT_PATH, "POST", { username, password });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || !j?.ok) throw new Error(j?.error || j?.message || `登录失败 (${res.status})`);
        lastError = null;
        // Only a login that actually went through is remembered: a rejected
        // password must not overwrite the one that used to work.
        rememberAccount(username, password);
        loginUi.pass.value = "";
        poll();
      } catch (e) {
        lastError = e.message;
        loginUi.error.textContent = e.message;
        loginUi.error.style.display = "block";
      } finally {
        setLoginBusy(false);
        render();
      }
    }

    /**
     * The card's shell. Built once; only its parts are swapped afterwards, so
     * a poll that lands while the user is typing never disturbs the form.
     */
    const ui = { root: null, head: null, body: null, error: null, summary: null, chevron: null };

    /** True while the card is expanded. A signed-out card never collapses. */
    let expanded = true;

    /** The collapse choice survives a reload: a sidebar card that springs
     * open on every restart is a card the user stops trusting. */
    const COLLAPSE_KEY = "dsh-sensenova-quota:collapsed";

    function loadCollapsed() {
      try {
        return window.localStorage?.getItem(COLLAPSE_KEY) === "1";
      } catch {
        return false;
      }
    }

    function saveCollapsed(collapsed) {
      try {
        window.localStorage?.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
      } catch {
        // A shell with no storage is not a reason to fail the card.
      }
    }

    function toggleExpanded() {
      // Signed out (or a session only a fresh sign-in can clear): the sign-in
      // form has to stay reachable, so the card stays open. Collapsing it
      // would hide the only way in.
      if (needsLogin(state.data)) return;
      expanded = !expanded;
      ui.root.classList.toggle("snq-open", expanded);
      ui.chevron.textContent = expanded ? "▾" : "▸";
      saveCollapsed(!expanded);
    }

    // Quota-fetch failures a fresh sign-in is the fix for. These are the codes
    // the upstream host puts in `quotaError.code`; the same three its own panel
    // treats as "show the account form". Anything else (`console_error`, a
    // `config_error` row) is a platform or setup problem a login form cannot
    // solve, so those only get the error line.
    const LOGIN_BLOCKED_QUOTA_CODES = new Set(["not_configured", "jwt_expired", "auth_error"]);

    /**
     * Whether the card should be showing the sign-in form.
     *
     * `auth.hasAccount` is NOT a session: it is only the username being
     * non-empty, and that name can come from SENSENOVA_USERNAME while the
     * token grant lives in a separate credentials record. When the platform
     * rejects the refresh token and no account is stored to recover with, the
     * host reaps that grant — and the card used to keep showing 退出 over an
     * empty body ("暂无积分池数据"), hiding the one thing the user needed:
     * the login form. So a missing grant, or a quota error only a sign-in
     * clears, counts as signed out.
     */
    function needsLogin(data) {
      const auth = data?.auth || {};
      const quotaError = data?.quotaError || null;
      const loginBlocked = quotaError !== null
        && LOGIN_BLOCKED_QUOTA_CODES.has(String(quotaError.code ?? ""));
      return !auth.hasAccount || auth.needsAccount === true || loginBlocked;
    }

    function buildShell() {
      expanded = !loadCollapsed();
      const title = el("div", { className: "snq-title" }, "商汤积分池");
      const status = el("span", { className: "snq-status" }, "未登录");
      ui.summary = el("span", { className: "snq-summary" });
      ui.chevron = el("span", { className: "snq-chevron" }, "▸");
      ui.head = el("div", {
        className: "snq-head",
        role: "button",
        tabIndex: 0,
        onClick: () => toggleExpanded(),
        onKeydown: (e) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleExpanded(); }
        },
      }, title, ui.summary, status, ui.chevron);
      ui.body = el("div", { className: "snq-body" });
      ui.error = el("div", { className: "snq-login-err" });
      ui.error.style.display = "none";
      ui.root = el("div", { className: "snq-card snq-open" }, ui.head, ui.body, ui.error);
      return ui.root;
    }

    /**
     * The collapsed headline: the 5-hour rolling window, because that is the
     * limit that actually runs out first and the one the user watches. The
     * weekly allowance is the bigger, slower number — useful in the expanded
     * card, too quiet for the one-line summary.
     *
     * The summary picks the pool with the LEAST left in its 5h window, so the
     * one about to run out is the one named. The figure is what remains.
     */
    function renderSummary(pools) {
      let tightest = null;
      for (const pool of pools) {
        const w = pool?.window5h;
        const left = w ? remainingPct(w.used, w.limit) : null;
        if (left === null) continue;
        if (tightest === null || left < tightest.left) tightest = { pool, left };
      }
      if (tightest === null) {
        // No 5h window to compare — fall back to the pool's allowance.
        const pool = pools[0];
        if (!pool) return "";
        const limit = pool?.window5h?.limit ?? pool?.window7d?.limit;
        return typeof limit === "number" ? `5h 额度 ${fmt(limit)}` : "";
      }
      return `${tightest.pool?.name || "积分池"} · 剩余 ${tightest.left.toFixed(1)}%`;
    }

    function render() {
      if (!container) return;
      if (ui.root === null) {
        container.textContent = "";
        container.appendChild(buildShell());
      }
      const data = state.data;
      const auth = data?.auth || {};
      const quotaError = data?.quotaError || null;
      const signedOut = needsLogin(data);

      // The header's right-hand slot: the sign-out button when an account is
      // configured, the status word otherwise.
      const oldStatus = ui.head.querySelector(".snq-status");
      const oldLogout = ui.head.querySelector(".snq-logout");
      if (oldStatus) oldStatus.remove();
      if (oldLogout) oldLogout.remove();
      const slot = ui.chevron;
      if (signedOut) {
        ui.head.insertBefore(el("span", { className: "snq-status" }, "未登录"), slot);
      } else {
        const btn = el("button", { className: "snq-logout", onClick: (e) => { e.stopPropagation(); logout(); } }, "退出");
        ui.head.insertBefore(btn, slot);
      }

      // The collapsed headline and the chevron that hints at the toggle.
      const pools = data?.pools?.pools || [];
      ui.summary.textContent = signedOut ? "" : renderSummary(pools);
      ui.head.dataset.collapsible = signedOut ? "false" : "true";
      // A signed-out card is always open, whatever the stored preference says.
      if (signedOut) expanded = true;
      ui.chevron.textContent = expanded ? "▾" : "▸";
      // No account yet the card cannot collapse, so the chevron would lie.
      ui.chevron.style.display = signedOut ? "none" : "";
      ui.root.classList.toggle("snq-open", expanded);

      // The body: the sign-in form until an account exists, then the pools.
      if (state.loading && !data) {
        ui.body.textContent = "";
        ui.body.appendChild(el("div", { className: "snq-empty" }, "加载中…"));
      } else if (!data) {
        ui.body.textContent = "";
        ui.body.appendChild(el("div", { className: "snq-empty" }, lastError ? `加载失败：${lastError}` : "尚未加载"));
      } else if (signedOut) {
        // The form is a single long-lived node. Re-appending it keeps its
        // text and its focus, so a poll landing mid-typing is harmless.
        const form = showLoginForm();
        if (form.parentNode !== ui.body) {
          ui.body.textContent = "";
          ui.body.appendChild(form);
        }
      } else {
        ui.body.textContent = "";
        if (pools.length > 0) {
          for (const pool of pools) ui.body.appendChild(renderPool(pool));
        } else if (quotaError !== null) {
          // The host still answers `ok: true` when the console fetch failed;
          // the reason is `quotaError`, not `lastError`. Without it an expired
          // session read as "暂无积分池数据" and looked like an empty plan.
          const detail = typeof quotaError.message === "string" && quotaError.message !== ""
            ? quotaError.message
            : String(quotaError.code || "未知错误");
          ui.body.appendChild(el("div", { className: "snq-empty snq-error" }, `加载失败：${detail}`));
        } else {
          ui.body.appendChild(el("div", { className: "snq-empty" }, "暂无积分池数据"));
        }
      }

      // The card-level error line (quota fetch failures while signed in).
      if (!signedOut && lastError) {
        ui.error.textContent = lastError;
        ui.error.style.display = "block";
      } else {
        ui.error.style.display = "none";
      }
    }

    async function logout() {
      try {
        await apiFetch(ACCOUNT_PATH, "POST", { forget: true });
        lastError = null;
      } catch (e) {
        lastError = e.message;
      }
      poll();
    }

    const state = { data: null, loading: false };

    async function poll() {
      if (polling) return;
      polling = true;
      state.loading = true;
      if (!state.data) render();
      try {
        const res = await apiFetch(SNAPSHOT_PATH);
        const j = await res.json().catch(() => null);
        if (j && j.ok) {
          state.data = j;
          lastError = null;
          render();
        } else {
          lastError = j?.error || j?.message || `HTTP ${res.status}`;
          render();
        }
      } catch (e) {
        if (e.name !== "AbortError") { lastError = e.message; render(); }
      } finally {
        polling = false;
        state.loading = false;
      }
    }

    // ---------------------------------------------------------------- seat
    /**
     * The sidebar's bottom area — the region that holds the OFM quota card and
     * the account rows. The lookup mirrors dsh-ofm-balance exactly, including
     * its "loose foot area" fallback: a shell that renders the foot area
     * without the expected ancestors would otherwise seat the card nowhere.
     */
    function footArea() {
      const column = document.querySelector('[data-pane="sidebar"], [class*="sidebarCol"]');
      if (column !== null) {
        const area = column.querySelector('[class*="footArea"]');
        if (area !== null) return area;
      }
      const loose = document.querySelector('[class*="footArea"]');
      return loose === null ? undefined : loose;
    }

    function seat() {
      const area = footArea();
      if (area === undefined) return false;
      if (container !== null && area.contains(container)) return true;
      if (container === null) {
        container = document.createElement("div");
        container.setAttribute("data-sensenova-quota-slot", "");
        // Sit at the top of the foot area, above the sibling quota card.
        area.insertBefore(container, area.firstChild);
      }
      if (pollTimer === null) {
        pollTimer = setInterval(poll, 30000);
        poll();
      }
      return true;
    }

    // ---------------------------------------------------------------- apply
    function apply(ctx) {
      ensureStyles();
      const trySeat = () => { seat(); };
      trySeat();
      const observer = new MutationObserver(() => { if (container === null || !container.isConnected) trySeat(); });
      observer.observe(document.body, { childList: true, subtree: true });
      ctx.effect(() => () => {
        observer.disconnect();
        if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
        if (container !== null && container.parentNode !== null) container.parentNode.removeChild(container);
        container = null;
      }, `${NS}: sidebar card`);
    }

    return { apply, name: NS, inject: ["connection"] };
  },
});
