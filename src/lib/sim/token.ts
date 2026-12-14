import { createHmac, timingSafeEqual } from "node:crypto";

import { parseSimPayload, type SimToken } from "./token-core";

/**
 * Podpis tokenu simulace (`?sim=`): HMAC-SHA256 klíčem odvozeným ze `SESSION_SECRET`
 * (vlastní štítek, takže token simulace nikdy neprojde jako session a naopak). Bez DB,
 * platí na všech replikách stejně.
 */
const KEY_LABEL = "mcvv-sim-v1";
const MAX_TOKEN_LENGTH = 512;

function mac(body: string, secret: string): string {
  const key = createHmac("sha256", secret).update(KEY_LABEL).digest();
  return createHmac("sha256", key).update(body).digest("base64url");
}

export function signSimToken(token: SimToken, secret: string): string {
  const body = Buffer.from(JSON.stringify(token), "utf8").toString("base64url");
  return body + "." + mac(body, secret);
}

export type SimVerdict =
  | { ok: true; token: SimToken }
  | { ok: false; reason: "missing" | "invalid" }
  | { ok: false; reason: "ended"; token: SimToken };

export function verifySimToken(
  raw: string | null | undefined,
  secret: string | undefined,
  nowMs: number,
): SimVerdict {
  if (!raw) return { ok: false, reason: "missing" };
  const invalid = { ok: false, reason: "invalid" } as const;
  const value = raw.trim();
  if (!secret || value.length > MAX_TOKEN_LENGTH) return invalid;
  const dot = value.indexOf(".");
  if (dot <= 0 || dot !== value.lastIndexOf(".")) return invalid;
  const body = value.slice(0, dot);
  const expected = Buffer.from(mac(body, secret));
  const given = Buffer.from(value.slice(dot + 1));
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return invalid;
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return invalid;
  }
  const token = parseSimPayload(payload);
  if (!token) return invalid;
  if (nowMs >= token.e) return { ok: false, reason: "ended", token };
  return { ok: true, token };
}
