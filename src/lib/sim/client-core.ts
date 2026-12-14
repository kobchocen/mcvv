/**
 * Zpětná simulace – co potřebuje prohlížeč (bez Node API a bez dat): adresy API a stránek
 * simulace s tokenem `?sim=` a virtuální hodiny. Token sám nic netají (podpis jen brání
 * změně); data dostane jen přihlášený admin přes `/api/sim/*`.
 */
import { SIM_SPEEDS, type SimSpeed, type SimToken } from "./token-core";

export const SIM_PARAM = "sim";
/** Online výsledky v simulaci (veřejná `/vysledky/online` simulaci nikdy neukazuje). */
export const SIM_ONLINE_PATH = "/simulace/vysledky";
/** Stránka simulace v administraci. */
export const SIM_ADMIN_PATH = "/admin/den-zavodu/simulace";
/** API vrátí 410, když simulace skončila. */
export const SIM_ENDED_STATUS = 410;

export type SimKind = "speaker" | "online";

/** Simulace pro klienta: podepsaný token (do URL) a jeho obsah (hodiny, konec, ročník). */
export type SimClient = {
  token: string;
  year: number;
  /** Reálný okamžik spuštění (epoch ms) = virtuální nula. */
  t0: number;
  /** Virtuální nula (epoch ms). */
  z: number;
  s: SimSpeed;
  /** Reálný konec (epoch ms). */
  e: number;
};

export function simClient(token: string, payload: SimToken): SimClient {
  return { token, year: payload.y, t0: payload.t0, z: payload.z, s: payload.s, e: payload.e };
}

export function simApiUrl(kind: SimKind, token: string): string {
  return (
    "/api/sim/" +
    (kind === "speaker" ? "speaker" : "results") +
    "?" +
    SIM_PARAM +
    "=" +
    encodeURIComponent(token)
  );
}

/** Přidá (nahradí) `?sim=` v odkazu, kotva zůstane. */
export function withSimParam(href: string, token: string): string {
  const hashAt = href.indexOf("#");
  const hash = hashAt === -1 ? "" : href.slice(hashAt);
  const base = hashAt === -1 ? href : href.slice(0, hashAt);
  const [path, query = ""] = base.split("?", 2);
  const params = new URLSearchParams(query);
  params.set(SIM_PARAM, token);
  return path + "?" + params.toString() + hash;
}

/** Odkaz online výsledků v simulaci: `/vysledky/online…` → `/simulace/vysledky…?sim=`. */
export function simOnlineHref(href: string, token: string): string {
  return withSimParam(href.replace("/vysledky/online", SIM_ONLINE_PATH), token);
}

/** Tik virtuálních hodin: 1× po sekundě, zrychleně častěji (nejvýš 5× za sekundu). */
export function simTickMs(speed: number): number {
  return speed <= 1 ? 1000 : Math.max(200, Math.round(1000 / speed));
}

export function isKnownSpeed(value: number): boolean {
  return (SIM_SPEEDS as readonly number[]).includes(value);
}

/** Zbývající reálný čas do konce ve tvaru h:mm:ss / m:ss. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return (h > 0 ? h + ":" : "") + mm + ":" + String(s).padStart(2, "0");
}
