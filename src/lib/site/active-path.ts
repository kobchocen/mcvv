/**
 * Je odkaz menu aktivní pro danou stránku? Čistá funkce (bez frameworku), aby šla testovat.
 * `pathname` je včetně locale (`/cs/statistiky/rekordy`), `href` bez něj (`/statistiky`).
 * Kotvy na homepage (`#about`) aktivní nejsou nikdy; stránka je aktivní i na podstránkách.
 */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") {
    return isHomePath(pathname);
  }
  if (href.startsWith("#")) {
    return false;
  }
  const path = pathname.replace(/^\/[a-z]{2}(?=\/|$)/, "") || "/";
  return path === href || path.startsWith(`${href}/`);
}

/** Locale root (`/`, `/cs`, `/en/`, …). Trailing slash se ignoruje. */
export function isHomePath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/" || /^\/[a-z]{2}$/.test(path);
}

type HomeLogoWindow = {
  scrollTo: (options: { top: number; behavior?: ScrollBehavior }) => void;
  location: { pathname: string; search: string; hash: string };
  history: { replaceState: (data: unknown, unused: string, url: string) => void };
};

/**
 * Klik na logo v záhlaví, když už jsi na úvodu: vysune nahoru a zruší zbytečný hash
 * (`/cs#results` → `/cs`). Na jiné stránce nechá navigaci na `next/link`.
 */
export function onHomeLogoClick(currentPathname: string, win: HomeLogoWindow): void {
  if (!isHomePath(currentPathname) && !isHomePath(win.location.pathname)) {
    return;
  }
  win.scrollTo({ top: 0, behavior: "smooth" });
  if (win.location.hash) {
    win.history.replaceState(null, "", `${win.location.pathname}${win.location.search}`);
  }
}
