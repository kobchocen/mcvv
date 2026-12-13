import { env } from "@/lib/env";
import { prisma } from "@/lib/db/client";
import { latestEditionYear } from "@/lib/race/startlist-load";

import { computeWrappedCard, runnerForToken, wrappedToken, type WrappedCardData } from "./core";

/** Klíč tokenů karet: serverové tajemství (mimo produkci vývojová náhrada). */
export function wrappedSecret(): string | null {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  return env.NODE_ENV === "production" ? null : "mcvv-dev-wrapped-secret";
}

/** Tajný odkaz na kartu běžce (pro silvestrovský e-mail). */
export function wrappedCardPath(year: number, runnerId: string, locale = "cs"): string | null {
  const secret = wrappedSecret();
  return secret ? `/${locale}/karta/${wrappedToken(secret, year, runnerId)}` : null;
}

export async function loadWrappedCardData(
  year: number,
  runnerId: string,
): Promise<WrappedCardData | null> {
  const [results, categories, runner] = await Promise.all([
    prisma.result.findMany({
      select: { runnerId: true, year: true, time: true, categoryId: true, runnerName: true },
    }),
    prisma.category.findMany({ select: { id: true, name: true } }),
    prisma.runner.findUnique({ where: { id: runnerId }, select: { name: true } }),
  ]);
  const ownName = results
    .find((r) => r.runnerId === runnerId && r.year === year)
    ?.runnerName?.trim();
  return computeWrappedCard({
    year,
    runnerId,
    name: ownName || runner?.name || runnerId,
    categoryNames: new Map(categories.map((c) => [c.id, c.name])),
    results,
  });
}

/** Karta podle tokenu z posledního ročníku; null = neplatný odkaz. */
export async function loadWrappedCardByToken(token: string): Promise<WrappedCardData | null> {
  const secret = wrappedSecret();
  if (!secret) return null;
  const year = await latestEditionYear();
  const finishers = await prisma.result.findMany({ where: { year }, select: { runnerId: true } });
  const runnerId = runnerForToken(
    secret,
    year,
    finishers.map((r) => r.runnerId),
    token,
  );
  return runnerId ? loadWrappedCardData(year, runnerId) : null;
}
