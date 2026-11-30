import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";

import { writeAudit } from "@/lib/audit/log";
import type { SessionUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";

import {
  decisionFromAction,
  DUP_DROP,
  type DuplicateAction,
  type DuplicateDecision,
  type DuplicateJournal,
  duplicateResultNote,
  parseDuplicateResultNote,
  planDuplicateResolve,
} from "./duplicate-core";
import { OWNING_OUTCOMES, type Outcome } from "./ingest-core";
import { conflictExistingTime, MANUAL_AUTHOR, MANUAL_SOURCE } from "./manual-core";
import type { RaceContext } from "./race-context";
import { startInstant } from "./start-time";
import { autoMarkStart } from "./starter";
import { webAuthor } from "./stations";

type Tx = Prisma.TransactionClient;

export type DuplicateRow = {
  id: number;
  entryKey: string;
  split: string;
  bib: number;
  time: number | null;
  punchedAt: Date | null;
  existingTime: number | null;
  receivedAt: Date;
};

/** Nevyřešené webové duplicity ročníku (první zápis pořád platí). */
export async function loadDuplicates(year: number): Promise<DuplicateRow[]> {
  const rows = await prisma.splitEntry.findMany({
    where: { year, outcome: "duplicate" },
    select: {
      id: true,
      entryKey: true,
      split: true,
      bib: true,
      time: true,
      punchedAt: true,
      note: true,
      receivedAt: true,
    },
    orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    entryKey: row.entryKey,
    split: row.split,
    bib: row.bib,
    time: row.time,
    punchedAt: row.punchedAt,
    existingTime: conflictExistingTime(row.note),
    receivedAt: row.receivedAt,
  }));
}

export type DuplicateResolveResult =
  | {
      ok: true;
      decision: DuplicateDecision;
      bib: number;
      split: string;
      officialTimeBefore: number;
      officialTimeAfter: number;
      stampKey: string;
      releasedKey: string;
      note: string;
    }
  | { ok: false; reason: "missing" | "not-duplicate" | "stale" | "no-punch" };

function asJournal(row: {
  entryKey: string;
  year: number;
  split: string;
  bib: number;
  time: number | null;
  punchedAt: Date | null;
  action: string;
  outcome: string;
  note: string | null;
}): DuplicateJournal {
  return row;
}

async function findOfficialEntry(tx: Tx, year: number, split: string, bib: number, time: number) {
  return tx.splitEntry.findFirst({
    where: {
      year,
      split,
      bib,
      time,
      outcome: { in: [...OWNING_OUTCOMES] },
    },
    orderBy: { receivedAt: "asc" },
  });
}

const REJECT_REASONS = ["missing", "not-duplicate", "stale", "no-punch"] as const;

function storedDecision(previous: {
  action: string;
  outcome: string;
  bib: number;
  split: string;
  time: number | null;
  note: string | null;
}): DuplicateResolveResult {
  if (previous.outcome === "rejected") {
    const reason = REJECT_REASONS.find((item) => item === previous.note) ?? "missing";
    return { ok: false, reason };
  }
  const parsed = parseDuplicateResultNote(previous.note);
  if (
    (previous.action === DUP_DROP || previous.action === "dup-take") &&
    parsed.stampKey &&
    parsed.releasedKey
  ) {
    const decision = decisionFromAction(previous.action as typeof DUP_DROP | "dup-take");
    const from = /(?:^|;)from=(\d+)/.exec(previous.note ?? "");
    const to = /(?:^|;)to=(\d+)/.exec(previous.note ?? "");
    return {
      ok: true,
      decision,
      bib: previous.bib,
      split: previous.split,
      officialTimeBefore: from ? Number(from[1]) : (previous.time ?? 0),
      officialTimeAfter: to ? Number(to[1]) : (previous.time ?? 0),
      stampKey: parsed.stampKey,
      releasedKey: parsed.releasedKey,
      note: previous.note ?? "",
    };
  }
  return { ok: false, reason: "missing" };
}

/**
 * ✗ uvolní nový (duplicitní) zápis na díru, původní čas v mcvv_split zůstane.
 * ✓ potvrdí nový zápis jako oficiální a původní průchod uvolní na díru.
 * Idempotentní podle `decisionKey` (UUID z fronty / akce šéfa trati).
 */
export async function resolveDuplicate(input: {
  decisionKey: string;
  duplicateKey: string;
  decision: DuplicateDecision;
  expectedSplit?: string;
  ctx: RaceContext;
  actor: SessionUser;
  source?: "web" | "admin";
  now?: Date;
}): Promise<DuplicateResolveResult> {
  const now = input.now ?? new Date();
  const source = input.source ?? "web";
  const action: DuplicateAction = input.decision === "drop" ? DUP_DROP : "dup-take";
  return prisma.$transaction((tx) => resolveDuplicateTx(tx, { ...input, action, source, now }));
}

export async function resolveDuplicateTx(
  tx: Tx,
  input: {
    decisionKey: string;
    duplicateKey: string;
    decision?: DuplicateDecision;
    action: DuplicateAction;
    expectedSplit?: string;
    ctx: RaceContext;
    actor: SessionUser;
    source: "web" | "admin";
    now: Date;
  },
): Promise<DuplicateResolveResult> {
  const previous = await tx.splitEntry.findUnique({ where: { entryKey: input.decisionKey } });
  if (previous) return storedDecision(previous);

  const decision = input.decision ?? decisionFromAction(input.action);
  const duplicate = await tx.splitEntry.findUnique({ where: { entryKey: input.duplicateKey } });
  if (
    !duplicate ||
    duplicate.year !== input.ctx.year ||
    (input.expectedSplit && duplicate.split !== input.expectedSplit)
  ) {
    await writeDecision(tx, input, {
      bib: duplicate?.bib ?? 0,
      split: duplicate?.split ?? input.expectedSplit ?? "1",
      outcome: "rejected",
      note: "missing",
    });
    return { ok: false, reason: "missing" };
  }
  const official = await tx.split.findUnique({
    where: {
      bib_year_split: { bib: duplicate.bib, year: input.ctx.year, split: duplicate.split },
    },
    select: { time: true },
  });
  const officialEntry = official
    ? await findOfficialEntry(tx, input.ctx.year, duplicate.split, duplicate.bib, official.time)
    : null;
  const startAt = startInstant(
    input.ctx.zero,
    duplicate.bib,
    input.ctx.intervalS,
    input.ctx.secondStartFrom,
    input.ctx.organizerShiftSeconds,
  );
  const plan = planDuplicateResolve({
    decision,
    duplicate: asJournal(duplicate),
    official,
    officialEntry: officialEntry ? asJournal(officialEntry) : null,
    startAt,
  });
  if (!plan.ok) {
    await writeDecision(tx, input, {
      bib: duplicate.bib,
      split: duplicate.split,
      outcome: "rejected",
      note: plan.reason,
    });
    return { ok: false, reason: plan.reason };
  }

  const stampKey = randomUUID();
  const author = input.source === "admin" ? MANUAL_AUTHOR : webAuthor(plan.split);
  const note = duplicateResultNote({
    stampKey,
    releasedKey: plan.holeFrom.key,
    from: plan.officialTimeBefore,
    to: plan.officialTimeAfter,
    by: input.actor.id,
  });

  await tx.splitEntry.create({
    data: {
      entryKey: stampKey,
      year: input.ctx.year,
      split: plan.split,
      bib: 0,
      punchedAt: plan.holeFrom.punchedAt,
      source: input.source === "admin" ? MANUAL_SOURCE : "web",
      action: "stamp",
      replaces: plan.holeFrom.key,
      outcome: "hole",
      note: `${decision};bib=${plan.bib};entry=${plan.holeFrom.key}`.slice(0, 255),
      author,
      userId: input.actor.id,
      receivedAt: input.now,
    },
  });

  if (decision === "drop") {
    await tx.splitEntry.update({
      where: { entryKey: plan.holeFrom.key },
      data: { outcome: "replaced" },
    });
  } else if (plan.take) {
    await tx.splitEntry.update({
      where: { entryKey: plan.holeFrom.key },
      data: { outcome: "replaced" },
    });
    await tx.split.update({
      where: {
        bib_year_split: { bib: plan.bib, year: input.ctx.year, split: plan.split },
      },
      data: { time: plan.take.time, created: input.now, author },
    });
    await tx.splitEntry.update({
      where: { entryKey: plan.take.key },
      data: { outcome: "applied" },
    });
    await autoMarkStart(
      tx,
      {
        year: input.ctx.year,
        bib: plan.bib,
        split: plan.split,
        splitAt: plan.take.punchedAt,
        userId: input.actor.id,
      },
      input.ctx,
    );
  }

  await writeDecision(tx, input, {
    bib: plan.bib,
    split: plan.split,
    time: plan.officialTimeAfter,
    outcome: decision === "drop" ? "hole" : "applied",
    note,
    replaces: input.duplicateKey,
  });
  await writeAudit(
    {
      actor: input.actor,
      action:
        decision === "drop"
          ? "raceday.split_duplicate_dropped"
          : "raceday.split_duplicate_accepted",
      target: `split:${input.ctx.year}:${plan.split}:${plan.bib}`,
      detail: {
        decision,
        bib: plan.bib,
        split: plan.split,
        from: plan.officialTimeBefore,
        to: plan.officialTimeAfter,
        stampKey,
        releasedKey: plan.holeFrom.key,
        duplicateKey: input.duplicateKey,
      },
    },
    tx,
  );
  return {
    ok: true,
    decision,
    bib: plan.bib,
    split: plan.split,
    officialTimeBefore: plan.officialTimeBefore,
    officialTimeAfter: plan.officialTimeAfter,
    stampKey,
    releasedKey: plan.holeFrom.key,
    note,
  };
}

async function writeDecision(
  tx: Tx,
  input: {
    decisionKey: string;
    action: DuplicateAction;
    ctx: RaceContext;
    actor: SessionUser;
    source: "web" | "admin";
    now: Date;
  },
  data: {
    bib: number;
    split: string;
    time?: number;
    outcome: Outcome;
    note: string;
    replaces?: string;
  },
) {
  await tx.splitEntry.create({
    data: {
      entryKey: input.decisionKey,
      year: input.ctx.year,
      split: data.split,
      bib: data.bib,
      time: data.time ?? null,
      source: input.source === "admin" ? MANUAL_SOURCE : "web",
      action: input.action,
      replaces: data.replaces ?? null,
      outcome: data.outcome,
      note: data.note,
      author: input.source === "admin" ? MANUAL_AUTHOR : webAuthor(data.split),
      userId: input.actor.id,
      receivedAt: input.now,
    },
  });
}
