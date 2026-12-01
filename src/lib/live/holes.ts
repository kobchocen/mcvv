import { randomUUID } from "node:crypto";

import { writeAudit } from "@/lib/audit/log";
import type { SessionUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { rosterHasBib } from "@/lib/race/roster";

import { parseHoleNote } from "./hole-core";
import { parseEnteredNote } from "./ingest-core";
import { MAX_RACE_SECONDS, OWNING_OUTCOMES } from "./ingest-core";
import { MANUAL_AUTHOR, MANUAL_SOURCE } from "./manual-core";
import type { RaceContext } from "./race-context";
import { startInstant } from "./start-time";
import { autoMarkStart } from "./starter";

/**
 * Díry na mezičasech (MD-62): razítka bez čísla ze stanovišť (`mcvv_split_entry`, akce `stamp`,
 * číslo 0). Šéf trati díru přiřadí závodníkovi jedním klikem (ruční mezičas `source: "admin"`,
 * audit `raceday.split_set`) a může přiřazení vrátit (`raceday.split_deleted`).
 */

export type HoleRow = {
  id: number;
  entryKey: string;
  split: string;
  punchedAt: Date;
  outcome: "hole" | "assigned";
  /** U přiřazené díry číslo a klíč zápisu přiřazení. */
  assignedBib: number | null;
  assignedEntry: string | null;
  /** U otevřené díry číslo, které obsluha zadala (neznámé číslo / přehozeno na razítko). */
  enteredBib: number | null;
};

/** Otevřené a přiřazené díry ročníku podle okamžiku razítka. */
export async function loadHoles(year: number): Promise<HoleRow[]> {
  const rows = await prisma.splitEntry.findMany({
    where: {
      year,
      action: "stamp",
      outcome: { in: ["hole", "assigned"] },
      punchedAt: { not: null },
    },
    select: { id: true, entryKey: true, split: true, punchedAt: true, outcome: true, note: true },
    orderBy: [{ punchedAt: "asc" }, { id: "asc" }],
  });
  return rows.map((row) => {
    const parsed =
      row.outcome === "assigned" ? parseHoleNote(row.note) : { bib: null, entry: null };
    return {
      id: row.id,
      entryKey: row.entryKey,
      split: row.split,
      punchedAt: row.punchedAt!,
      outcome: row.outcome as "hole" | "assigned",
      assignedBib: parsed.bib,
      assignedEntry: parsed.entry,
      enteredBib: row.outcome === "hole" ? parseEnteredNote(row.note) : null,
    };
  });
}

export type HoleAssignResult =
  | { ok: true; bib: number; time: number }
  | { ok: false; reason: "missing" | "taken" | "unknown-bib" | "time" };

/** Přiřadit díru číslu: zapíše mezičas (čas = razítko − start čísla), pokud ho číslo ještě nemá. */
export async function assignHole(input: {
  holeId: number;
  bib: number;
  ctx: RaceContext;
  actor: SessionUser;
  /** Odkud přiřazení přišlo (modal kandidátů / jednoznačný návrh) a s jakou jistotou. */
  via: "candidates" | "suggestion";
  percent: number | null;
  now?: Date;
}): Promise<HoleAssignResult> {
  const { ctx, actor, bib } = input;
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const hole = await tx.splitEntry.findUnique({ where: { id: input.holeId } });
    if (
      !hole ||
      hole.action !== "stamp" ||
      hole.outcome !== "hole" ||
      hole.year !== ctx.year ||
      !hole.punchedAt
    ) {
      return { ok: false, reason: "missing" } as const;
    }
    if (!(await rosterHasBib(tx, ctx.year, bib)))
      return { ok: false, reason: "unknown-bib" } as const;
    const key = { bib_year_split: { bib, year: ctx.year, split: hole.split } };
    if (await tx.split.findUnique({ where: key, select: { time: true } })) {
      return { ok: false, reason: "taken" } as const;
    }
    const start = startInstant(
      ctx.zero,
      bib,
      ctx.intervalS,
      ctx.secondStartFrom,
      ctx.organizerShiftSeconds,
    );
    const time = Math.floor((hole.punchedAt.getTime() - start.getTime()) / 1000);
    if (time < 0 || time > MAX_RACE_SECONDS) return { ok: false, reason: "time" } as const;

    const where = { year: ctx.year, split: hole.split, bib };
    await tx.split.create({ data: { ...where, time, created: now, author: MANUAL_AUTHOR } });
    await autoMarkStart(tx, { ...where, splitAt: hole.punchedAt, userId: actor.id }, ctx);
    const entryKey = `adm:${randomUUID()}`;
    await tx.splitEntry.create({
      data: {
        entryKey,
        ...where,
        time,
        punchedAt: hole.punchedAt,
        source: MANUAL_SOURCE,
        action: "create",
        replaces: hole.entryKey,
        outcome: "applied",
        note: `hole:${hole.id}`,
        author: MANUAL_AUTHOR,
        userId: actor.id,
        receivedAt: now,
      },
    });
    await tx.splitEntry.update({
      where: { id: hole.id },
      data: { outcome: "assigned", note: `bib=${bib};entry=${entryKey};by=${actor.id}` },
    });
    await writeAudit(
      {
        actor,
        action: "raceday.split_set",
        target: `split:${ctx.year}:${hole.split}:${bib}`,
        detail: {
          bib,
          split: hole.split,
          from: null,
          to: time,
          reason: "hole",
          holeId: hole.id,
          via: input.via,
          percent: input.percent,
        },
      },
      tx,
    );
    return { ok: true, bib, time } as const;
  });
}

export type HoleUndoResult =
  { ok: true; bib: number } | { ok: false; reason: "missing" | "changed" };

/**
 * Vrátit přiřazení: smaže mezičas, jen pokud je pořád ten z přiřazení (stejný čas, nikdo ho
 * mezitím neopravil), a díru znovu otevře.
 */
export async function unassignHole(input: {
  holeId: number;
  ctx: RaceContext;
  actor: SessionUser;
  now?: Date;
}): Promise<HoleUndoResult> {
  const { ctx, actor } = input;
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const hole = await tx.splitEntry.findUnique({ where: { id: input.holeId } });
    if (!hole || hole.action !== "stamp" || hole.outcome !== "assigned" || hole.year !== ctx.year) {
      return { ok: false, reason: "missing" } as const;
    }
    const { bib, entry: entryKey } = parseHoleNote(hole.note);
    if (bib === null || entryKey === null) return { ok: false, reason: "missing" } as const;
    const assignment = await tx.splitEntry.findUnique({ where: { entryKey } });
    const key = { bib_year_split: { bib, year: ctx.year, split: hole.split } };
    const current = await tx.split.findUnique({ where: key, select: { time: true } });
    if (
      !assignment ||
      !OWNING_OUTCOMES.includes(assignment.outcome as (typeof OWNING_OUTCOMES)[number]) ||
      !current ||
      current.time !== assignment.time
    ) {
      return { ok: false, reason: "changed" } as const;
    }
    await tx.split.delete({ where: key });
    await tx.splitEntry.update({ where: { id: assignment.id }, data: { outcome: "deleted" } });
    await tx.splitEntry.create({
      data: {
        entryKey: `adm:${randomUUID()}`,
        year: ctx.year,
        split: hole.split,
        bib,
        time: current.time,
        source: MANUAL_SOURCE,
        action: "delete",
        replaces: entryKey,
        outcome: "deleted",
        note: `hole-undo:${hole.id}`,
        author: MANUAL_AUTHOR,
        userId: actor.id,
        receivedAt: now,
      },
    });
    await tx.splitEntry.update({
      where: { id: hole.id },
      data: { outcome: "hole", note: `undo;bib=${bib};by=${actor.id}`.slice(0, 255) },
    });
    await writeAudit(
      {
        actor,
        action: "raceday.split_deleted",
        target: `split:${ctx.year}:${hole.split}:${bib}`,
        detail: {
          bib,
          split: hole.split,
          from: current.time,
          reason: "hole-undo",
          holeId: hole.id,
        },
      },
      tx,
    );
    return { ok: true, bib } as const;
  });
}
