const routes = ["/", "/tarifario", "/checkout", "/checkout/result"];

export function measurementHost() {
  return typeof window !== "undefined" &&
    (["smartpro.cl", "www.smartpro.cl"].includes(location.hostname) ||
      (process.env.NODE_ENV === "development" && ["localhost", "127.0.0.1"].includes(location.hostname)));
}

export function safePage(url: URL) {
  if (!routes.includes(url.pathname) || !/^#?[a-z0-9_-]*$/i.test(url.hash)) return false;
  if (url.pathname === "/checkout/result")
    return /^\?status=(approved|failed|cancelled|pending)&web=1$/.test(url.search);
  return [...url.searchParams].every(([key, value]) =>
    /^(utm_(source|medium|campaign|term|content|id)|fbclid|gclid|servicio)$/.test(key) &&
    /^[a-z0-9 áéíóúñ_-]{1,512}$/i.test(value));
}

export function analyticsLocation(url: URL) {
  const page = new URL(url.pathname, url.origin);
  for (const [key, value] of url.searchParams) {
    if (/^utm_(source|medium|campaign|term|content|id)$/.test(key) && /^[a-z0-9_-]{1,100}$/i.test(value)) {
      page.searchParams.set(key, value);
    }
  }
  return page.href;
}

export function analyticsReferrer(value: string, origin: string) {
  try {
    const ref = new URL(value);
    return ref.origin === origin ? (safePage(ref) ? ref.origin + ref.pathname : "") :
      (["https:", "http:"].includes(ref.protocol) ? ref.origin + "/" : "");
  } catch { return ""; }
}
