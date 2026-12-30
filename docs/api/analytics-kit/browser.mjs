// Llamar tras aceptar analítica. Revocar con tracker.stop(true).
export function startAnalytics(consented) {
  if (typeof consented !== "function" || !consented()) return null;
  const controller = new AbortController();
  const { signal } = controller;
  const listen = (target, type, cb) => target.addEventListener(type, cb, { signal, capture: true, passive: true });
  const queue = [];
  // Solo guardar la categoría, jamás la URL ni los valores UTM.
  const medium = new URLSearchParams(location.search).get("utm_medium")?.toLowerCase();
  const from = document.referrer ? new URL(document.referrer).hostname : "";
  const channel =
    medium === "email"
      ? "email"
      : ["paid", "cpc", "ppc", "paid_social"].includes(medium)
        ? "paid"
        : medium === "social" || /(^|\.)(instagram|facebook|linkedin|tiktok)\.com$/.test(from)
          ? "social"
          : /(^|\.)(google\.(cl|com)|bing\.com|duckduckgo\.com)$/.test(from)
            ? "organic"
            : from
              ? "referral"
              : "direct";
  const device = innerWidth < 640 ? "mobile" : innerWidth < 1024 ? "tablet" : "desktop";
  const paths = __ALLOWED_PAGES__;
  let visible = document.hidden ? null : Date.now();
  const started = new WeakSet();
  const depths = new Set();
  function context() {
    if (signal.aborted || !consented()) return null;
    let visitorId = localStorage.getItem("sp-visitor");
    if (!visitorId) {
      visitorId = crypto.randomUUID();
      localStorage.setItem("sp-visitor", visitorId);
    }
    let sessionId = sessionStorage.getItem("sp-session");
    if (!sessionId || Date.now() - Number(sessionStorage.getItem("sp-last")) > 1800000) {
      sessionId = crypto.randomUUID();
      sessionStorage.setItem("sp-session", sessionId);
    }
    sessionStorage.setItem("sp-last", String(Date.now()));
    const path = paths.includes(location.pathname) ? location.pathname : "/otra";
    return { visitorId, sessionId, path, channel, device };
  }
  async function flush() {
    if (!queue.length || signal.aborted || !consented()) return;
    const batch = queue.splice(0, 20);
    try {
      const res = await fetch("/api/medicion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch),
        keepalive: true,
        referrerPolicy: "no-referrer",
        signal,
      });
      if (res.status >= 500) throw new Error("Reintentar");
    } catch {
      if (!signal.aborted && consented() && queue.length < 60) queue.unshift(...batch);
    }
  }
  function track(name, value) {
    if (!__ALLOWED_ACTIONS__.includes(name)) return;
    const data = context();
    if (!data) return;
    queue.push({ ...data, id: crypto.randomUUID(), name, value });
    if (queue.length >= 20) void flush();
  }
  function duration() {
    if (visible !== null) {
      const seconds = Math.min(3600, Math.floor((Date.now() - visible) / 1000));
      if (seconds) track("visible_time", seconds);
    }
    visible = document.hidden ? null : Date.now();
  }
  track("page_view");
  listen(document, "click", (e) => {
    const el = e.target?.closest?.("button,a,[data-sp-event]");
    if (el) track(el.dataset.spEvent || "click");
  });
  listen(document, "input", (e) => {
    const f = e.target.form;
    if (f && !started.has(f)) {
      started.add(f);
      track("form_start");
    }
  });
  listen(document, "submit", () => track("form_attempt"));
  listen(document, "invalid", () => track("form_invalid"));
  listen(document, "scroll", () => {
    const pct = (100 * (scrollY + innerHeight)) / document.documentElement.scrollHeight;
    for (const d of [25, 50, 75, 90])
      if (pct >= d && !depths.has(d)) {
        depths.add(d);
        track("scroll_depth", d);
      }
  });
  listen(document, "visibilitychange", () => {
    duration();
    void flush();
  });
  listen(window, "pagehide", () => {
    duration();
    void flush();
  });
  const timer = setInterval(() => {
    if (!consented()) {
      stop(true);
      return;
    }
    void flush();
  }, 3000);
  const clock = setInterval(duration, 30000);
  const engaged = setTimeout(() => {
    if (!document.hidden) track("engaged");
  }, 10000);
  const observer = new IntersectionObserver((entries) => {
    for (const e of entries)
      if (e.isIntersecting) {
        track("form_view");
        observer.unobserve(e.target);
      }
  });
  document.querySelectorAll("form").forEach((el) => observer.observe(el));
  function stop(revoke = false) {
    controller.abort();
    observer.disconnect();
    clearInterval(timer);
    clearInterval(clock);
    clearTimeout(engaged);
    queue.length = 0;
    if (revoke) {
      localStorage.removeItem("sp-visitor");
      sessionStorage.removeItem("sp-session");
      sessionStorage.removeItem("sp-last");
    }
  }
  return { track, context, flush, stop };
}
