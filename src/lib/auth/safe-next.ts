/**
 * Sanitizer for the post-login `next` parameter (pure, no framework imports).
 *
 * Only same-origin, relative, known paths are accepted, which prevents open redirects:
 * - admin paths (`/admin/...`) – honoured only for staff in `redirectAfterLogin`,
 * - an allowlist of public pages (e.g. `/prihlasky`, `/navod`).
 * The locale prefix (`/cs`, `/en`) is stripped; the result is a locale-less path.
 */
import { adminAccess, adminPathAllowed, type AdminAccess, type UserRole } from "./roles";

export const ADMIN_PATH = /^\/admin(?:\/[\w.-]+)*$/;
const SAFE_QUERY = /^[\w.=&-]*$/;
/** Detail konverzace (odkaz z e-mailového upozornění). */
export const THREAD_PATH = /^\/zpravy\/(\d{1,9})$/;
/** Obrazovka jedné TV v cíli (`/resultboard/1` … `/resultboard/4`). */
export const RESULTBOARD_TV_PATH = /^\/resultboard\/([1-4])$/;

export const USER_NEXT_PATHS = [
  "/",
  "/prihlasky",
  "/ucet",
  "/navod",
  "/program",
  "/pokyny",
  "/startovka",
  "/prihlaseni-zavodnici",
  "/kontakt",
  "/results",
  "/vysledky",
  "/fotogalerie",
  "/statistiky",
  "/zpravy",
  "/mezicasy",
  "/mezicasy/speaker",
  "/cil",
  "/start",
  "/predstarter",
  "/predstart",
  "/dobeh",
  "/resultboard",
  "/kancelar",
  "/kancelar/prodejky",
  "/kancelar/polozky",
] as const;
export type UserNextPath = (typeof USER_NEXT_PATHS)[number];

export function stripLocale(pathname: string): string {
  const match = pathname.match(/^\/(cs|en|de|pl|uk)(?=\/|$|\?)/);
  if (!match) {
    return pathname || "/";
  }
  const stripped = pathname.slice(match[0].length);
  return stripped.startsWith("/") || stripped.startsWith("?") ? stripped || "/" : `/${stripped}`;
}

function normalize(raw: unknown): { path: string; query: string } | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 180) {
    return null;
  }
  let value = raw.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }
  // Must be a root-relative path; no scheme, protocol-relative, backslash or control chars.
  if (!value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f@]/.test(value)) {
    return null;
  }
  if (value.includes("://")) {
    return null;
  }
  value = stripLocale(value);
  const qIndex = value.indexOf("?");
  const path = (qIndex >= 0 ? value.slice(0, qIndex) : value).replace(/\/$/, "") || "/";
  const query = qIndex >= 0 ? value.slice(qIndex + 1) : "";
  if (path.includes("//") || path.includes("..")) {
    return null;
  }
  if (query && !SAFE_QUERY.test(query)) {
    return null;
  }
  return { path, query };
}

/** Admin-only variant (kept for backwards compatibility). */
export function safeAdminNext(raw: unknown): string | null {
  const parsed = normalize(raw);
  if (!parsed || !ADMIN_PATH.test(parsed.path)) {
    return null;
  }
  return parsed.query ? `${parsed.path}?${parsed.query}` : parsed.path;
}

/** Accepts admin paths and allowlisted public paths; returns `path[?query]` or null. */
export function safeNext(raw: unknown): string | null {
  const parsed = normalize(raw);
  if (!parsed) {
    return null;
  }
  const allowed =
    ADMIN_PATH.test(parsed.path) ||
    THREAD_PATH.test(parsed.path) ||
    RESULTBOARD_TV_PATH.test(parsed.path) ||
    (USER_NEXT_PATHS as readonly string[]).includes(parsed.path);
  if (!allowed) {
    return null;
  }
  return parsed.query ? `${parsed.path}?${parsed.query}` : parsed.path;
}

export function isAdminNext(next: string): boolean {
  const path = next.split("?")[0] ?? "";
  return ADMIN_PATH.test(path);
}

export type LoginTarget =
  | { kind: "admin"; next: string }
  | { kind: "user"; path: UserNextPath; query: string }
  | { kind: "thread"; id: string }
  | { kind: "resultboard"; tv: string; query: string }
  | { kind: "home" }
  | { kind: "default" };

/**
 * Decides where to go after a successful login:
 * - a usable `next` wins (admin paths only when the account may open them, conversation
 *   threads, or an allowlisted public page),
 * - otherwise any account with an admin home (everybody except a runner) lands on the race
 *   homepage `/` – Pavel 21. 11.: no automatic jump into the role's own screen any more,
 *   staff reach it through the gear icon → `/admin`,
 * - a runner keeps the application page (`/prihlasky`).
 * `access` accepts the legacy boolean (`true` = full staff).
 */
export function loginTarget(next: string | null, access: boolean | AdminAccess): LoginTarget {
  const level: AdminAccess = access === true ? "full" : access === false ? "none" : access;
  if (next) {
    if (isAdminNext(next)) {
      if (adminPathAllowed(level, next.split("?")[0] ?? "")) {
        return { kind: "admin", next };
      }
    } else {
      const [path = "", query = ""] = next.split("?");
      const thread = THREAD_PATH.exec(path);
      if (thread) {
        return { kind: "thread", id: thread[1]! };
      }
      const tv = RESULTBOARD_TV_PATH.exec(path);
      if (tv) {
        return { kind: "resultboard", tv: tv[1]!, query };
      }
      if ((USER_NEXT_PATHS as readonly string[]).includes(path) && path !== "/") {
        return { kind: "user", path: path as UserNextPath, query };
      }
    }
  }
  return level === "none" ? { kind: "default" } : { kind: "home" };
}

/**
 * Jako `loginTarget`, ale výchozí cíl bere v potaz roli: účet Resultboard bez použitelného
 * `next` jde na `/resultboard`, ne na přihlášky.
 */
export function postLoginTarget(
  next: string | null,
  role: UserRole,
  level: AdminAccess = adminAccess(role),
): LoginTarget {
  const target = loginTarget(next, level);
  if (role !== "resultboard") return target;
  if (target.kind === "resultboard") return target;
  if (target.kind === "user" && target.path === "/resultboard") return target;
  return { kind: "user", path: "/resultboard", query: "" };
}
