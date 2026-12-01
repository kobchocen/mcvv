/**
 * Klíče offline fronty a výběr starých testovacích záznamů k úklidu.
 * Čistá logika bez IndexedDB – unit testy běží v Node.
 *
 * V testovacím režimu (stínový ročník 9026) je součástí klíče identifikátor
 * běhu testu (`testRunId` z `getLiveRaceContext()`). Nový test má vždy nové
 * autoincrement ID, takže telefony začnou načisto. Ostrý ročník (např. 2026)
 * session tag nemá a úklid na něj nikdy nesahá.
 */
import { isShadowYear } from "@/lib/testmode/config-core";

/** Identifikátor běhu testu pro klíč úložiště; mimo test `null`. */
export function testRunSessionTag(testRunId?: number | null): string | null {
  return testRunId == null ? null : String(testRunId);
}

/** Připojí session tag jen když je zadaný (testovací režim). */
export function withSessionTag(baseKey: string, sessionTag?: string | null): string {
  return sessionTag ? `${baseKey}:${sessionTag}` : baseKey;
}

export function queueKey(year: number, userId: number, sessionTag?: string | null): string {
  return withSessionTag(`queue:${year}:${userId}`, sessionTag);
}

export function livePendingKey(
  screen: "prestarter" | "starter",
  year: number,
  userId: number,
  sessionTag?: string | null,
): string {
  return withSessionTag(`${screen}:pending:${year}:${userId}`, sessionTag);
}

export function liveSnapKey(
  screen: "prestarter" | "starter",
  year: number,
  corridor: number,
  sessionTag?: string | null,
): string {
  return withSessionTag(`${screen}:snap:${year}:${corridor}`, sessionTag);
}

/** Koridory, jejichž cache startovky se v testu uklízí (1. a 2. start). */
export const START_LIVE_CORRIDORS = [1, 2] as const;

export type TestStorageFamily = {
  /** Např. `queue`, `finish:watch`, `prestarter:pending`, `starter:snap`. */
  family: string;
  /** userId, nebo číslo koridoru u cache startovky. */
  id: number;
  /**
   * Smazat i historický klíč bez roku (`prestarter:pending:${userId}`,
   * `starter:snap:${corridor}`), který se používal před rozdělením podle ročníku.
   */
  yearlessLegacy?: boolean;
};

export function splitsTestStorageFamilies(userId: number): TestStorageFamily[] {
  return [{ family: "queue", id: userId }];
}

export function finishTestStorageFamilies(userId: number): TestStorageFamily[] {
  return [
    { family: "finish:watch", id: userId },
    { family: "finish:bibs", id: userId },
  ];
}

export function startScreenTestStorageFamilies(
  screen: "prestarter" | "starter",
  userId: number,
): TestStorageFamily[] {
  return [
    { family: `${screen}:pending`, id: userId, yearlessLegacy: true },
    ...START_LIVE_CORRIDORS.map((id) => ({
      family: `${screen}:snap`,
      id,
      yearlessLegacy: true,
    })),
  ];
}

/**
 * Klíče k promazání při načtení live obrazovky v testovacím režimu:
 * starší běhy stínového ročníku včetně legacy klíče bez session tagu.
 * Ostrý ročník (vše pod 9000, typicky 2026) se nikdy nevrátí — ani kdyby
 * volající omylem předal ostrý rok.
 */
export function staleTestStorageKeys(input: {
  existingKeys: readonly string[];
  year: number;
  sessionTag: string | null;
  families: readonly TestStorageFamily[];
}): string[] {
  if (!isShadowYear(input.year) || !input.sessionTag) return [];
  const stale: string[] = [];
  const seen = new Set<string>();
  const add = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    stale.push(key);
  };
  for (const family of input.families) {
    const legacy = `${family.family}:${input.year}:${family.id}`;
    const prefix = `${legacy}:`;
    const current = `${legacy}:${input.sessionTag}`;
    for (const key of input.existingKeys) {
      if (key === current) continue;
      if (key === legacy || key.startsWith(prefix)) add(key);
    }
    if (family.yearlessLegacy) {
      const yearless = `${family.family}:${family.id}`;
      if (input.existingKeys.includes(yearless)) add(yearless);
    }
  }
  return stale;
}
