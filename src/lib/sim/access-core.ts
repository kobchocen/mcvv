import type { SimVerdict } from "./token";

/**
 * Kdo smí data simulace (čistá logika): jen přihlášený s právem k simulaci
 * (`raceControl.testRun`, admin) a s platným běžícím tokenem. Neplatný token = 404,
 * skončená simulace = 410 (obrazovka ukáže „Simulace skončila“).
 */
export type SimAccess = { ok: true; year: number } | { ok: false; status: 401 | 403 | 404 | 410 };

export function simAccess(input: {
  signedIn: boolean;
  allowed: boolean;
  verdict: SimVerdict;
}): SimAccess {
  if (!input.signedIn) return { ok: false, status: 401 };
  if (!input.allowed) return { ok: false, status: 403 };
  if (!input.verdict.ok) return { ok: false, status: input.verdict.reason === "ended" ? 410 : 404 };
  return { ok: true, year: input.verdict.token.y };
}

/** Hlavičky každé odpovědi simulace: nikdy sdílená cache, nikdy vyhledávače. */
export const SIM_HEADERS = {
  "Cache-Control": "private, no-cache",
  Vary: "Cookie",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

export const SIM_ERROR_HEADERS = {
  "Cache-Control": "no-store",
  Vary: "Cookie",
  "X-Robots-Tag": "noindex, nofollow",
} as const;
