import { encodeOnline } from "@/lib/live/online-results-core";
import { etagFor, type CachedBody } from "@/lib/live/speaker-cache";

import { runInSimContext } from "./context";
import { loadSimRaw } from "./data";
import { buildSimOnline, buildSimSpeaker, prepareSim, type SimPrepared } from "./snapshot-core";
import { virtualNowMs, type SimToken } from "./token-core";

/**
 * Snímky simulace na serveru. Data ročníku se z DB načtou jednou (paměť repliky, nejvýš tři
 * ročníky, 10 min) a během simulace se už jen filtrují podle virtuálního času – polling
 * obrazovek DB nezatěžuje. S veřejnými cache (`onlineResultsCache`, `speakerCache`) nemá
 * nic společného.
 */
const PREPARED_TTL_MS = 10 * 60_000;
const PREPARED_MAX = 3;
const BODIES_MAX = 16;

const prepared = new Map<number, { builtAt: number; value: Promise<SimPrepared | null> }>();
const bodies = new Map<string, CachedBody>();

export function getSimPrepared(year: number, now = Date.now()): Promise<SimPrepared | null> {
  const hit = prepared.get(year);
  if (hit && now - hit.builtAt < PREPARED_TTL_MS) return hit.value;
  const value = loadSimRaw(year)
    .then((raw) => (raw ? prepareSim(raw) : null))
    .catch((error: unknown) => {
      console.error("[sim] load failed", error);
      prepared.delete(year);
      return null;
    });
  prepared.delete(year);
  prepared.set(year, { builtAt: now, value });
  while (prepared.size > PREPARED_MAX) {
    const oldest = prepared.keys().next().value;
    if (oldest === undefined) break;
    prepared.delete(oldest);
  }
  return value;
}

export type SimKind = "speaker" | "online";

/**
 * Tělo odpovědi obrazovky v simulaci (`speaker` = `SpeakerSnapshot`, `online` = drát
 * `/api/live/results`) pro platný token; bez dat ročníku null.
 */
export async function simSnapshotBody(
  kind: SimKind,
  token: SimToken,
  realMs = Date.now(),
): Promise<CachedBody | null> {
  const prep = await getSimPrepared(token.y, realMs);
  if (!prep) return null;
  const nowS = Math.floor(virtualNowMs(token, realMs) / 1000);
  const key = kind + ":" + token.y + ":" + nowS;
  const hit = bodies.get(key);
  if (hit) return hit;
  const data = runInSimContext({ year: token.y }, () =>
    kind === "speaker" ? buildSimSpeaker(prep, nowS) : encodeOnline(buildSimOnline(prep, nowS)),
  );
  const body = JSON.stringify(data);
  const cached = { body, etag: etagFor(body), builtAt: realMs };
  bodies.set(key, cached);
  while (bodies.size > BODIES_MAX) {
    const oldest = bodies.keys().next().value;
    if (oldest === undefined) break;
    bodies.delete(oldest);
  }
  return cached;
}
