import { writeAudit } from "@/lib/audit/log";
import type { SessionUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { loadRoster } from "@/lib/race/roster";

import type { RaceContext } from "./race-context";
import {
  buildStartOverview,
  expectedMatches,
  snapshotStarts,
  START_MANUAL_SOURCE,
  START_OWNING,
  startOffsetSeconds,
} from "./start-check-core";

/**
 * Evidence startu (#203) – přehled a ruční opravy admina. Jen tabulky `mcvv_start_check`
 * (aktuální stav čísla) a `mcvv_start_check_entry` (deník). `mcvv_split` ani výsledky se nemění.
 * Zápis ze startu dělá jen obrazovka Start (`starter.ts`); Mezičasy start nezapisují (MD-49 bod 26).
 */

type Ctx = Pick<
  RaceContext,
  "year" | "zero" | "intervalS" | "secondStartFrom" | "organizerShiftSeconds"
>;

/** Přehled pro admina a pořadatele: startovka × záznamy startu + kdo zapsal. */
export async function loadStartOverview(ctx: Ctx) {
  const [startList, records, journalCount] = await Promise.all([
    loadRoster(ctx.year),
    prisma.startCheck.findMany({ where: { year: ctx.year } }),
    prisma.startCheckEntry.count({ where: { year: ctx.year } }),
  ]);
  const userIds = [...new Set(records.map((r) => r.userId).filter((id): id is number => !!id))];
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true },
      })
    : [];
  const overview = buildStartOverview(
    startList.map((row) => ({
      bib: row.bib,
      name: row.runnerName,
      club: row.clubName,
      clubId: row.clubId,
      categoryId: row.categoryId,
    })),
    records,
    ctx,
  );
  return {
    ...overview,
    journalCount,
    userNames: Object.fromEntries(users.map((u) => [u.id, u.name])) as Record<number, string>,
  };
}

export async function startJournal(year: number, bib?: number) {
  return prisma.startCheckEntry.findMany({
    where: bib ? { year, bib } : { year },
    orderBy: { id: "desc" },
    take: bib ? 30 : 40,
  });
}

export type ManualStartResult =
  | { ok: true; action: "create" | "correct" | "delete" | "unchanged" }
  | { ok: false; reason: "changed" | "reason" | "missing" };

/**
 * Ruční zápis / oprava startu adminem (jen admin, jde i v den závodu – jednotlivá oprava).
 * Ochrana proti souběhu: `expected` = stav, který admin viděl (ms epoch nebo null).
 */
export async function setManualStart(input: {
  ctx: Ctx;
  bib: number;
  startedAt: Date;
  expected: number | null;
  reason: string;
  actor: SessionUser;
}): Promise<ManualStartResult> {
  const { ctx, bib, startedAt, expected, reason, actor } = input;
  return prisma.$transaction(async (tx) => {
    const current = await tx.startCheck.findUnique({
      where: { year_bib: { year: ctx.year, bib } },
    });
    if (!expectedMatches(expected, current)) return { ok: false, reason: "changed" };
    if (current && !reason) return { ok: false, reason: "reason" };
    if (
      current &&
      current.startedAt.getTime() === startedAt.getTime() &&
      current.source === START_MANUAL_SOURCE
    ) {
      return { ok: true, action: "unchanged" };
    }
    if (current) {
      await tx.startCheck.update({
        where: { year_bib: { year: ctx.year, bib } },
        data: {
          startedAt,
          source: START_MANUAL_SOURCE,
          userId: actor.id,
          notMarked: false,
          splitCode: null,
          splitAt: null,
          markedAt: null,
          realStartAt: null,
          late: false,
        },
      });
    } else {
      await tx.startCheck.create({
        data: { year: ctx.year, bib, startedAt, source: START_MANUAL_SOURCE, userId: actor.id },
      });
    }
    await tx.startCheckEntry.updateMany({
      where: { year: ctx.year, bib, outcome: { in: START_OWNING } },
      data: { outcome: "replaced" },
    });
    const action = current ? "correct" : "create";
    await tx.startCheckEntry.create({
      data: {
        entryKey: `adm:${actor.id}:${Date.now()}:${bib}`,
        year: ctx.year,
        bib,
        startedAt,
        offsetS: startOffsetSeconds(
          startedAt,
          ctx.zero,
          bib,
          ctx.intervalS,
          ctx.secondStartFrom,
          ctx.organizerShiftSeconds,
        ),
        source: START_MANUAL_SOURCE,
        action,
        outcome: "applied",
        note: reason || null,
        userId: actor.id,
      },
    });
    await writeAudit(
      {
        actor,
        action: "raceday.start_set",
        target: `start:${ctx.year}:${bib}`,
        detail: {
          from: current?.startedAt.toISOString() ?? null,
          to: startedAt.toISOString(),
          reason: reason || null,
        },
      },
      tx,
    );
    return { ok: true, action };
  });
}

/** Ruční smazání záznamu startu (jen admin, důvod povinný). */
export async function deleteManualStart(input: {
  ctx: Ctx;
  bib: number;
  expected: number | null;
  reason: string;
  actor: SessionUser;
}): Promise<ManualStartResult> {
  const { ctx, bib, expected, reason, actor } = input;
  if (!reason) return { ok: false, reason: "reason" };
  return prisma.$transaction(async (tx) => {
    const current = await tx.startCheck.findUnique({
      where: { year_bib: { year: ctx.year, bib } },
    });
    if (!current) return { ok: false, reason: "missing" };
    if (!expectedMatches(expected, current)) return { ok: false, reason: "changed" };
    await tx.startCheck.delete({ where: { year_bib: { year: ctx.year, bib } } });
    await tx.startCheckEntry.updateMany({
      where: { year: ctx.year, bib, outcome: { in: START_OWNING } },
      data: { outcome: "deleted" },
    });
    await tx.startCheckEntry.create({
      data: {
        entryKey: `adm:${actor.id}:${Date.now()}:${bib}:del`,
        year: ctx.year,
        bib,
        startedAt: current.startedAt,
        source: START_MANUAL_SOURCE,
        action: "delete",
        outcome: "deleted",
        note: reason,
        userId: actor.id,
      },
    });
    await writeAudit(
      {
        actor,
        action: "raceday.start_deleted",
        target: `start:${ctx.year}:${bib}`,
        detail: { from: current.startedAt.toISOString(), source: current.source, reason },
      },
      tx,
    );
    return { ok: true, action: "delete" };
  });
}

export async function previewStartClear(year: number) {
  const [records, entries] = await Promise.all([
    prisma.startCheck.count({ where: { year } }),
    prisma.startCheckEntry.count({ where: { year } }),
  ]);
  return { records, entries };
}

/**
 * Hromadné vyčištění evidence startu ročníku (stejná pravidla jako mezičasy: jen admin,
 * zakázané od skutečné nuly ročníku – kontroluje volající). Audit se snímkem smazaných řádků.
 */
export async function clearStarts(year: number, actor: SessionUser) {
  return prisma.$transaction(
    async (tx) => {
      const records = await tx.startCheck.findMany({ where: { year } });
      await tx.startCheck.deleteMany({ where: { year } });
      const removed = await tx.startCheckEntry.deleteMany({ where: { year } });
      await writeAudit(
        {
          actor,
          action: "raceday.starts_cleared",
          target: `year:${year}`,
          detail: {
            records: records.length,
            entries: removed.count,
            // [číslo, start ISO, zdroj] – podklad pro případnou obnovu
            snapshot: snapshotStarts(records),
          },
        },
        tx,
      );
      return { records: records.length, entries: removed.count };
    },
    { timeout: 60_000 },
  );
}
