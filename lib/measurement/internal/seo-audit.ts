import { SMARTPRO_SITE } from "./contract";

export type SeoPageCheck = { path: string; status: number | null; indexable: boolean; issues: string[] };
export type BrokenLink = { path: string; status: number; from: string[] };
export type SeoAuditResult = { sitemapOk: boolean; robotsOk: boolean; sitemapCount: number; checkedLinks: number; indexableCount: number; issues: string[]; pages: SeoPageCheck[]; broken: BrokenLink[]; unavailable: number; truncated: boolean };
const limit = 60;
const plannedPages = ["/", "/tarifario", "/politica-privacidad"];

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? null)?.replace(/&amp;/g, "&") ?? null;
}

export function crawlablePath(value: string, origin: string, base = origin) {
  try {
    const url = new URL(value, base);
    if (url.origin !== origin || url.search || url.pathname.length > 180 || /%|\d{5,}|[a-f0-9]{24,}/i.test(url.pathname) ||
        !/^\/[a-z0-9/_-]*$/i.test(url.pathname) || /^\/(?:api|dashboard|_next|login|checkout|pagar|firmar|firmar-autorizacion|invitacion|cotizacion|cotizaciones)(?:\/|$)/i.test(url.pathname)) return null;
    return url.pathname.replace(/\/$/, "") || "/";
  } catch { return null; }
}

export function parseSitemap(xml: string, origin: string) {
  return [...new Set(Array.from(xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi), m => crawlablePath(m[1].replace(/&amp;/g, "&"), origin)).filter((path): path is string => path !== null))];
}

export function extractInternalLinks(html: string, origin: string, path: string) {
  const clean = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "").replace(/<!--[^]*?-->/g, "");
  const links = Array.from(clean.matchAll(/<a\b[^>]*>/gi), match => {
    const href = attribute(match[0], "href");
    return href && !href.startsWith("#") ? crawlablePath(href, origin, origin + path) : null;
  });
  return [...new Set(links.filter((link): link is string => link !== null && link !== path))];
}

// Parse Googlebot and wildcard rules. Longest matching specificity wins (allow breaks ties).
export function robotsAllows(text: string, path: string) {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let group: typeof groups[number] | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const match = /^([\w-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const directive = match[1].toLowerCase();
    if (directive === "user-agent") {
      if (!group || group.rules.length) { group = { agents: [], rules: [] }; groups.push(group); }
      group.agents.push(match[2].trim().toLowerCase());
    } else if (group && (directive === "allow" || directive === "disallow") && match[2].trim()) {
      group.rules.push({ allow: directive === "allow", path: match[2].trim() });
    }
  }
  const specific = groups.filter(item => item.agents.includes("googlebot"));
  const all = (specific.length ? specific : groups.filter(item => item.agents.includes("*"))).flatMap(item => item.rules);
  const matches = all.filter(rule => {
    const pattern = rule.path.split("*").map(p => p.replace(/[.+?^{}()|[\]\\]/g, "\\$&")).join(".*");
    try { return new RegExp("^" + pattern).test(path); } catch { return false; }
  }).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow));
  return matches[0]?.allow ?? true;
}

export function indexIssues(path: string, html: string, robotsText: string | null, xRobots: string, origin: string) {
  const issues: string[] = [];
  if (robotsText === null) issues.push("robots.txt no disponible");
  else if (!robotsAllows(robotsText, path)) issues.push("Bloqueada en robots.txt");
  const head = html.split(/<\/head>/i)[0] ?? "";
  const meta = [...head.matchAll(/<meta\b[^>]*>/gi)].some(m => /^(robots|googlebot)$/i.test(attribute(m[0], "name") ?? "") && /\bnoindex\b/i.test(attribute(m[0], "content") ?? ""));
  if (meta || /\bnoindex\b/i.test(xRobots)) issues.push("Directiva noindex");
  const link = [...head.matchAll(/<link\b[^>]*>/gi)].find(m => /\bcanonical\b/i.test(attribute(m[0], "rel") ?? ""));
  const canonical = link && attribute(link[0], "href");
  if (!canonical) issues.push("Falta URL canónica");
  else if (crawlablePath(canonical, origin) !== path) issues.push("Canónica apunta a otra URL");
  return issues;
}

type Fetched = { status: number | null; body: string; xRobots: string };
async function fetchSite(origin: string, path: string, fetcher: typeof fetch, readBody: boolean): Promise<Fetched> {
  let url = new URL(path, origin);
  try {
    for (let step = 0; step < 4; step++) {
      const response = await fetcher(url, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5000), headers: { "User-Agent": "SmartPro-SiteAudit/1.0" } });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) return { status: response.status, body: "", xRobots: "" };
        const next = new URL(location, url);
        if (next.origin !== origin || next.search || !crawlablePath(next.pathname, origin)) return { status: response.status, body: "", xRobots: "" };
        url = next;
        continue;
      }
      let body = "";
      if (readBody && response.ok && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let bytes = 0;
        try {
          while (bytes < 1_500_000) {
            const chunk = await reader.read();
            if (chunk.done) break;
            bytes += chunk.value.byteLength;
            body += decoder.decode(chunk.value, { stream: true });
          }
        } finally { await reader.cancel(); }
      } else await response.body?.cancel();
      return { status: response.status, body, xRobots: response.headers.get("x-robots-tag") ?? "" };
    }
  } catch { /* Represent unavailable checks separately from HTTP 404. */ }
  return { status: null, body: "", xRobots: "" };
}

export async function runSeoAudit(site: { id: string; domain: string }, fetcher: typeof fetch = fetch): Promise<SeoAuditResult> {
  // Later client integrations can supply their own authenticated technical snapshots.
  // For now the scanner can only request the authorized public SmartPro domain.
  if (site.id !== SMARTPRO_SITE || site.domain !== "smartpro.cl") throw new Error("Diagnóstico aún no configurado para este sitio");
  const origin = `https://${site.domain}`;
  const [robots, sitemap] = await Promise.all([fetchSite(origin, "/robots.txt", fetcher, true), fetchSite(origin, "/sitemap.xml", fetcher, true)]);
  const robotsOk = robots.status === 200;
  const sitemapPaths = sitemap.status === 200 ? parseSitemap(sitemap.body, origin) : [];
  const sitemapOk = sitemapPaths.length > 0;
  const issues: string[] = [];
  if (!sitemapOk) issues.push("Sitemap vacío o no disponible");
  if (!robotsOk) issues.push("robots.txt no disponible");
  if (robotsOk && !robotsAllows(robots.body, "/_next/static/chunks/example.js")) issues.push("robots.txt bloquea recursos de renderizado de Next.js");
  const initial = [...new Set([...plannedPages, ...sitemapPaths])].slice(0, limit);
  const pages: SeoPageCheck[] = [];
  const targets = new Map<string, string[]>();
  const statuses = new Map<string, number | null>();
  // Public pages only; no private routes, external domains or checkout actions are requested.
  for (let i = 0; i < initial.length; i += 6) {
    const batch = initial.slice(i, i + 6);
    const results = await Promise.all(batch.map(path => fetchSite(origin, path, fetcher, true)));
    batch.forEach((path, index) => {
      const result = results[index];
      statuses.set(path, result.status);
      const found = result.status === 200;
      const pageIssues = found ? indexIssues(path, result.body, robotsOk ? robots.body : null, result.xRobots, origin) : [result.status === null ? "No disponible" : `HTTP ${result.status}`];
      if (!sitemapPaths.includes(path)) pageIssues.push("No figura en el sitemap");
      pages.push({ path, status: result.status, indexable: found && pageIssues.filter(message => message !== "No figura en el sitemap").length === 0, issues: pageIssues });
      if (found) for (const target of extractInternalLinks(result.body, origin, path)) {
        const from = targets.get(target) ?? [];
        from.push(path); targets.set(target, from);
      }
    });
  }
  const links = [...targets.keys()].slice(0, limit);
  const unknown = links.filter(link => !statuses.has(link));
  for (let i = 0; i < unknown.length; i += 6) {
    const batch = unknown.slice(i, i + 6);
    const results = await Promise.all(batch.map(path => fetchSite(origin, path, fetcher, false)));
    batch.forEach((path, index) => statuses.set(path, results[index].status));
  }
  const broken = links.flatMap(path => {
    const status = statuses.get(path);
    return status !== undefined && status !== null && status >= 400 ? [{ path, status, from: targets.get(path) ?? [] }] : [];
  });
  const unavailable = links.filter(path => statuses.get(path) === null || (statuses.get(path) ?? 0) >= 300 && (statuses.get(path) ?? 0) < 400).length;
  const checkedPages = pages.filter(page => sitemapPaths.includes(page.path));
  return { sitemapOk, robotsOk, sitemapCount: sitemapPaths.length, checkedLinks: links.length, indexableCount: checkedPages.filter(page => page.indexable).length,
    issues, pages, broken, unavailable, truncated: sitemapPaths.length + plannedPages.length > limit || targets.size > limit };
}
