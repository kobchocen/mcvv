import { Prisma } from "@prisma/client";

import { writeAudit } from "@/lib/audit/log";
import type { SessionUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { rosterHasBib } from "@/lib/race/roster";

import { parseDuplicateResultNote } from "./duplicate-core";
import { resolveDuplicateTx } from "./duplicates";
import {
  checkPunch,
  checkStampAt,
  decideWrite,
  enteredNote,
  isDuplicateEntry,
  OWNING_OUTCOMES,
  type Outcome,
  type WebEntry,
} from "./ingest-core";
import { conflictStillCurrent } from "./manual-core";
import type { RaceContext } from "./race-context";
import { webSplitNote } from "./splits-warning-core";
import { startInstant } from "./start-time";
import { autoMarkStart } from "./starter";
import { FINISH_SPLIT, isSplitCode, webAuthor } from "./stations";

type Tx = Prisma.TransactionClient;

export type EntryResult = {
  id: string;
  outcome: Outcome;
  bib?: number;
  time?: number | null;
  /** Hodnota, která už v mcvv_split je (duplicita / konflikt). */
  existingTime?: number;
  note?: string;
  /** Klíč nově otevřené díry po rozhodnutí o duplicitě (MD-70). */
  stampKey?: string;
  /** Klíč zápisu, který se uvolnil na díru (nový u ✗, původní u ✓). */
  releasedKey?: string;
};

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Číslo je ve startovce ročníku (zaplacená přihláška s číslem, `race/roster`). */
async function knownBib(tx: Tx, year: number, bib: number): Promise<boolean> {
  return rosterHasBib(tx, year, bib);
}

/** Zapíše řádek mcvv_split podle pravidla `decideWrite`. */
async function writeSplit(
  tx: Tx,
  input: { year: number; split: string; bib: number; time: number; author: string; now: Date },
  source: "web" | "obd",
): Promise<{ outcome: Outcome; existingTime?: number }> {
  const existing = await tx.split.findUnique({
    where: { bib_year_split: { bib: input.bib, year: input.year, split: input.split } },
    select: { time: true },
  });
  const decision = decideWrite(existing, input.time, source);
  if (decision === "insert") {
    await tx.split.create({
      data: {
        bib: input.bib,
        year: input.year,
        split: input.split,
        time: input.time,
        created: input.now,
        author: input.author,
      },
    });
    return { outcome: "applied" };
  }
  if (decision === "duplicate") return { outcome: "duplicate", existingTime: existing!.time };
  if (decision === "unchanged") return { outcome: "unchanged", existingTime: existing!.time };
  return { outcome: "conflict", existingTime: existing!.time };
}

/** Smaže řádek mcvv_split, jen když ho opravdu vlastní daný zápis (stejné číslo i čas). */
async function releaseOwnedSplit(
  tx: Tx,
  original: { year: number; split: string; bib: number; time: number | null; outcome: string },
): Promise<boolean> {
  if (!OWNING_OUTCOMES.includes(original.outcome as Outcome) || original.time === null) {
    return false;
  }
  const removed = await tx.split.deleteMany({
    where: { bib: original.bib, year: original.year, split: original.split, time: original.time },
  });
  return removed.count > 0;
}

function storedResult(row: {
  entryKey: string;
  outcome: string;
  bib: number;
  time: number | null;
  note: string | null;
}): EntryResult {
  const parsed = parseDuplicateResultNote(row.note);
  return {
    id: row.entryKey,
    outcome: row.outcome as Outcome,
    bib: row.bib,
    time: row.time,
    note: row.note ?? undefined,
    ...parsed,
  };
}

function clientDuplicateReason(reason: "missing" | "not-duplicate" | "stale" | "no-punch"): string {
  switch (reason) {
    case "stale":
      return "dup-stale";
    case "missing":
      return "dup-missing";
    case "no-punch":
      return "dup-no-punch";
    default:
      return reason;
  }
}

async function applyWebEntry(
  tx: Tx,
  entry: WebEntry,
  ctx: RaceContext,
  user: SessionUser,
  now: Date,
): Promise<EntryResult> {
  const previous = await tx.splitEntry.findUnique({ where: { entryKey: entry.id } });
  if (previous) return storedResult(previous);

  if (isDuplicateEntry(entry)) {
    const resolved = await resolveDuplicateTx(tx, {
      decisionKey: entry.id,
      duplicateKey: entry.replaces,
      action: entry.action,
      expectedSplit: entry.split,
      ctx,
      actor: user,
      source: "web",
      now,
    });
    if (!resolved.ok) {
      return { id: entry.id, outcome: "rejected", note: clientDuplicateReason(resolved.reason) };
    }
    return {
      id: entry.id,
      outcome: resolved.decision === "drop" ? "hole" : "applied",
      bib: resolved.bib,
      time: resolved.officialTimeAfter,
      note: resolved.note,
      stampKey: resolved.stampKey,
      releasedKey: resolved.releasedKey,
    };
  }

  const author = webAuthor(entry.split);
  const base = {
    entryKey: entry.id,
    year: ctx.year,
    split: entry.split,
    source: "web",
    action: entry.action,
    author,
    userId: user.id,
  };

  // Razítko bez čísla (MD-62): uložit jako díru (číslo 0, bez času), přiřadí ji šéf trati.
  if (entry.action === "stamp") {
    const reason = checkStampAt(entry.punchedAt, now);
    const row = await tx.splitEntry.create({
      data: {
        ...base,
        bib: 0,
        punchedAt: new Date(entry.punchedAt),
        outcome: reason ? "rejected" : "hole",
        note: reason ?? enteredNote(entry.entered),
      },
    });
    return storedResult(row);
  }

  let original: Awaited<ReturnType<typeof tx.splitEntry.findUnique>> = null;
  if (entry.action !== "create") {
    original = await tx.splitEntry.findUnique({ where: { entryKey: entry.replaces } });
    if (!original || original.year !== ctx.year || original.split !== entry.split) {
      const row = await tx.splitEntry.create({
        data: {
          ...base,
          bib: entry.action === "delete" ? 0 : entry.bib,
          replaces: entry.replaces,
          outcome: "rejected",
          note: "original-missing",
        },
      });
      return storedResult(row);
    }
    await releaseOwnedSplit(tx, original);
    // Díru, kterou už šéf trati přiřadil (nebo ji uzavřelo doplněné číslo), smazání razítka
    // na stanovišti nevrací – přiřazený mezičas zůstává, rozhodnutí je na šéfovi trati.
    const settledStamp = original.action === "stamp" && original.outcome !== "hole";
    if (!settledStamp) {
      await tx.splitEntry.update({
        where: { id: original.id },
        data: { outcome: entry.action === "delete" ? "deleted" : "replaced" },
      });
    }
    if (entry.action === "delete") {
      const row = await tx.splitEntry.create({
        data: {
          ...base,
          bib: original.bib,
          time: original.time,
          replaces: entry.replaces,
          outcome: "deleted",
        },
      });
      return storedResult(row);
    }
  }

  // create / correct: spočítat čas od startu daného čísla
  const punchedAt = entry.punchedAt;
  const check = checkPunch(
    punchedAt,
    startInstant(
      ctx.zero,
      entry.bib,
      ctx.intervalS,
      ctx.secondStartFrom,
      ctx.organizerShiftSeconds,
    ),
    now,
  );
  if (!check.ok) {
    const row = await tx.splitEntry.create({
      data: {
        ...base,
        bib: entry.bib,
        punchedAt: new Date(punchedAt),
        replaces: original?.entryKey ?? null,
        outcome: "rejected",
        note: check.reason,
      },
    });
    return storedResult(row);
  }
  const [known, startRow, finishRow] = await Promise.all([
    knownBib(tx, ctx.year, entry.bib),
    tx.startCheck.findUnique({
      where: { year_bib: { year: ctx.year, bib: entry.bib } },
      select: { bib: true },
    }),
    entry.split === FINISH_SPLIT
      ? Promise.resolve(null)
      : tx.split.findUnique({
          where: { bib_year_split: { bib: entry.bib, year: ctx.year, split: FINISH_SPLIT } },
          select: { bib: true },
        }),
  ]);
  const written = await writeSplit(
    tx,
    { year: ctx.year, split: entry.split, bib: entry.bib, time: check.time, author, now },
    "web",
  );
  // Mezičas bez záznamu startu = startér číslo neoznačil: doplnit start (`not_marked`).
  if (written.outcome === "applied") {
    await autoMarkStart(
      tx,
      {
        year: ctx.year,
        bib: entry.bib,
        split: entry.split,
        splitAt: new Date(punchedAt),
        userId: user.id,
      },
      ctx,
    );
  }
  const note = webSplitNote({
    knownBib: known,
    hadStart: startRow !== null,
    alreadyFinished: finishRow !== null,
    station: entry.split,
    existingTime: written.existingTime,
  });
  const row = await tx.splitEntry.create({
    data: {
      ...base,
      bib: entry.bib,
      time: check.time,
      punchedAt: new Date(punchedAt),
      replaces: original?.entryKey ?? null,
      outcome: written.outcome,
      note,
    },
  });
  // Obsluha doplnila číslo k razítku, které už server zná jako díru → díra je uzavřená.
  if (entry.action === "create" && entry.stamp) {
    await tx.splitEntry.updateMany({
      where: { entryKey: entry.stamp, year: ctx.year, split: entry.split, outcome: "hole" },
      data: { outcome: "filled", note: `bib=${entry.bib};entry=${entry.id}`.slice(0, 255) },
    });
  }
  return { ...storedResult(row), existingTime: written.existingTime };
}

/** Dávka z webového klienta splitmakera. Pořadí položek je zachované (oprava po zápisu). */
export async function applyWebEntries(
  entries: WebEntry[],
  ctx: RaceContext,
  user: SessionUser,
  now = new Date(),
): Promise<EntryResult[]> {
  // Start (#203) do mcvv_split nepatří – volající ho posílá do evidence startu.
  if (entries.some((entry) => !isSplitCode(entry.split))) {
    throw new Error("applyWebEntries: non-split station");
  }
  const results: EntryResult[] = [];
  for (const entry of entries) {
    results.push(await withRetry(entry.id, () => applyWebEntryTx(entry, ctx, user, now)));
  }
  return results;
}

function applyWebEntryTx(entry: WebEntry, ctx: RaceContext, user: SessionUser, now: Date) {
  return prisma.$transaction((tx) => applyWebEntry(tx, entry, ctx, user, now));
}

/** Souběh (dvě zařízení, stejné číslo / stejný klíč): zopakovat jednou, pak už je vše idempotentní. */
async function withRetry(id: string, run: () => Promise<EntryResult>): Promise<EntryResult> {
  try {
    return await run();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    try {
      return await run();
    } catch (second) {
      if (!isUniqueViolation(second)) throw second;
      return { id, outcome: "duplicate", note: "concurrent" };
    }
  }
}

/**
 * Zápisy na stanoviště, které účtu není přiřazené: nic se nezapíše, do deníku jde `rejected`
 * s poznámkou (admin to vidí v přehledu) a klient dostane výsledek po položkách, takže mu
 * zápis nezůstane viset ve frontě. Idempotentní podle `id` zápisu.
 */
export async function rejectWebEntries(
  entries: WebEntry[],
  ctx: RaceContext,
  user: SessionUser,
  note: string,
): Promise<EntryResult[]> {
  if (entries.some((entry) => !isSplitCode(entry.split))) {
    throw new Error("rejectWebEntries: non-split station");
  }
  const results: EntryResult[] = [];
  for (const entry of entries) {
    results.push(
      await withRetry(entry.id, async () => {
        const previous = await prisma.splitEntry.findUnique({ where: { entryKey: entry.id } });
        if (previous) return storedResult(previous);
        const row = await prisma.splitEntry.create({
          data: {
            entryKey: entry.id,
            year: ctx.year,
            split: entry.split,
            bib:
              entry.action === "delete" || entry.action === "stamp" || isDuplicateEntry(entry)
                ? 0
                : entry.bib,
            punchedAt:
              entry.action === "delete" || isDuplicateEntry(entry)
                ? null
                : new Date(entry.punchedAt),
            source: "web",
            action: entry.action,
            replaces: entry.action === "create" || entry.action === "stamp" ? null : entry.replaces,
            outcome: "rejected",
            note,
            author: webAuthor(entry.split),
            userId: user.id,
          },
        });
        return storedResult(row);
      }),
    );
  }
  return results;
}

export type ConflictDecision = "ok" | "missing" | "stale";

/**
 * Admin: přijmout hodnotu z konfliktu (přepíše mcvv_split). Jen pokud v mcvv_split pořád je
 * hodnota, proti které konflikt vznikl – jinak (mezitím ruční oprava, smazání, jiný přijatý
 * konflikt) `stale` a nic se nemění. Audit `raceday.split_conflict_resolved`.
 */
export async function resolveConflict(
  entryId: number,
  actor: SessionUser,
): Promise<ConflictDecision> {
  return prisma.$transaction(async (tx) => {
    const entry = await tx.splitEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.outcome !== "conflict" || entry.time === null) return "missing";
    const key = { bib_year_split: { bib: entry.bib, year: entry.year, split: entry.split } };
    const current = await tx.split.findUnique({ where: key, select: { time: true } });
    if (!conflictStillCurrent(entry.note, current)) return "stale";
    await tx.split.upsert({
      where: key,
      update: { time: entry.time, created: new Date(), author: entry.author },
      create: {
        bib: entry.bib,
        year: entry.year,
        split: entry.split,
        time: entry.time,
        created: new Date(),
        author: entry.author,
      },
    });
    await autoMarkStart(tx, {
      year: entry.year,
      bib: entry.bib,
      split: entry.split,
      splitAt: entry.punchedAt ?? new Date(),
      userId: entry.userId,
    });
    await tx.splitEntry.updateMany({
      where: {
        year: entry.year,
        split: entry.split,
        bib: entry.bib,
        outcome: { in: OWNING_OUTCOMES },
      },
      data: { outcome: "replaced" },
    });
    await tx.splitEntry.update({
      where: { id: entry.id },
      data: { outcome: "resolved", note: `${entry.note ?? ""};by=${actor.id}`.slice(0, 255) },
    });
    await writeAudit(
      {
        actor,
        action: "raceday.split_conflict_resolved",
        target: `split:${entry.year}:${entry.split}:${entry.bib}`,
        detail: { entryId: entry.id, from: current?.time ?? null, to: entry.time },
      },
      tx,
    );
    return "ok";
  });
}

/** Admin: konflikt zamítnout (v mcvv_split zůstane původní hodnota). */
export async function dismissConflict(
  entryId: number,
  actor: SessionUser,
): Promise<ConflictDecision> {
  return prisma.$transaction(async (tx) => {
    const entry = await tx.splitEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.outcome !== "conflict") return "missing";
    await tx.splitEntry.update({
      where: { id: entry.id },
      data: { outcome: "rejected", note: `dismissed;by=${actor.id}` },
    });
    await writeAudit(
      {
        actor,
        action: "raceday.split_conflict_dismissed",
        target: `split:${entry.year}:${entry.split}:${entry.bib}`,
        detail: { entryId: entry.id, rejected: entry.time },
      },
      tx,
    );
    return "ok";
  });
}

export async function raceDayOverview(year: number) {
  const [splitCounts, conflicts, recent] = await Promise.all([
    prisma.split.groupBy({ by: ["split"], where: { year }, _count: { _all: true } }),
    prisma.splitEntry.findMany({
      where: { year, outcome: "conflict" },
      orderBy: { receivedAt: "desc" },
      take: 100,
    }),
    prisma.splitEntry.findMany({ where: { year }, orderBy: { receivedAt: "desc" }, take: 30 }),
  ]);
  return {
    splitCounts: Object.fromEntries(splitCounts.map((row) => [row.split, row._count._all])),
    conflicts,
    recent,
  };
}
