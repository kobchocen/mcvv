/**
 * Životní cyklus hromadného přegenerování profilovek běžců na pozadí.
 *
 * Úloha je uložená v tabulce `runner_portrait_job` (max 1 aktivní `running`).
 * Souběh hlídá atomický DB lease (`lease_until`, 90 s): pokud spadne nebo se restartuje
 * kontejner uprostřed ticku, lease vyprší a další minutový tick naváže deterministicky
 * od kurzoru `last_runner_id`.
 */
import type { Prisma, PrismaClient, RunnerPortraitJob } from "@prisma/client";

import { systemAuditMeta, writeAudit, type AuditActor } from "@/lib/audit/log";
import { prisma } from "@/lib/db/client";

import {
  previewPortraitBatch,
  processPortraitBatch,
  type BatchPreviewResult,
  type BatchStepResult,
} from "./service";

/** Délka zámku (lease) jednoho ticku – po pádu kontejneru další cron naváže. */
export const PORTRAIT_JOB_LEASE_MS = 90_000;
/** Časový rozpočet jednoho cron ticku (bezpečně pod 120s limitem cron-call.js). */
export const PORTRAIT_JOB_TICK_BUDGET_MS = 25_000;
/** Počet běžců v jedné mini-dávce uvnitř ticku (kvůli rychlému zastavení i průběžnému uložení). */
export const PORTRAIT_JOB_MINI_BATCH_SIZE = 3;

export type PortraitJobStatus = "running" | "completed" | "cancelled" | "failed";

export type PortraitJobSnapshot = {
  id: number;
  status: PortraitJobStatus;
  yearFilter: number | null;
  forceUnchanged: boolean;
  lastRunnerId: string | null;
  totalCount: number;
  processedCount: number;
  createdCount: number;
  updatedCount: number;
  skippedLockedCount: number;
  skippedUnchangedCount: number;
  failedCount: number;
  lastError: string | null;
  startedBy: string | null;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

export type StartPortraitJobResult =
  | { started: true; job: PortraitJobSnapshot }
  | { started: false; reason: "already_running"; job: PortraitJobSnapshot }
  | { started: false; reason: "no_work"; preview: BatchPreviewResult };

export type PortraitJobTickResult =
  | { status: "idle" }
  | { status: "leased"; jobId: number }
  | { status: "cancelled"; jobId: number; processedInTick: number }
  | { status: "progressed"; jobId: number; processedInTick: number; remaining: number }
  | { status: "completed"; jobId: number; processedInTick: number }
  | { status: "error"; jobId: number; error: string };

export type PortraitJobRow = {
  id: number;
  status: string;
  yearFilter: number | null;
  forceUnchanged: boolean;
  lastRunnerId: string | null;
  totalCount: number;
  processedCount: number;
  createdCount: number;
  updatedCount: number;
  skippedLockedCount: number;
  skippedUnchangedCount: number;
  failedCount: number;
  lastError: string | null;
  startedBy: string | null;
  startedAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
  leaseUntil: Date | null;
};

export type PortraitJobStore = {
  findActive(): Promise<PortraitJobRow | null>;
  findLatest(): Promise<PortraitJobRow | null>;
  findById(id: number): Promise<PortraitJobRow | null>;
  createIfNoActive(input: {
    yearFilter: number | null;
    forceUnchanged: boolean;
    totalCount: number;
    startedBy: string | null;
  }): Promise<{ created: true; row: PortraitJobRow } | { created: false; row: PortraitJobRow }>;
  claimLease(id: number, now: Date, leaseUntil: Date): Promise<boolean>;
  recordMiniBatch(
    id: number,
    input: {
      lastRunnerId: string;
      step: BatchStepResult;
      leaseUntil: Date;
    },
  ): Promise<boolean>;
  releaseLease(id: number, lastError?: string | null): Promise<void>;
  markCompleted(id: number, finishedAt: Date): Promise<boolean>;
  markCancelled(id: number, finishedAt: Date): Promise<boolean>;
};

export type PortraitJobDeps = {
  store: PortraitJobStore;
  preview: (opts: { year?: number | null; force?: boolean }) => Promise<BatchPreviewResult>;
  processBatch: (input: {
    runnerIds: readonly string[];
    year?: number | null;
    force?: boolean;
  }) => Promise<BatchStepResult>;
  auditUser: (input: {
    actor: AuditActor;
    target: string;
    year: number | null;
    detail: Prisma.InputJsonValue;
  }) => Promise<void>;
  auditSystem: (input: {
    startedBy: string | null;
    target: string;
    detail: Prisma.InputJsonValue;
  }) => Promise<void>;
  now: () => Date;
};

function normalizeStatus(raw: string): PortraitJobStatus {
  if (raw === "running" || raw === "completed" || raw === "cancelled" || raw === "failed") {
    return raw;
  }
  return "failed";
}

export function toPortraitJobSnapshot(row: PortraitJobRow): PortraitJobSnapshot {
  return {
    id: row.id,
    status: normalizeStatus(row.status),
    yearFilter: row.yearFilter,
    forceUnchanged: row.forceUnchanged,
    lastRunnerId: row.lastRunnerId,
    totalCount: row.totalCount,
    processedCount: row.processedCount,
    createdCount: row.createdCount,
    updatedCount: row.updatedCount,
    skippedLockedCount: row.skippedLockedCount,
    skippedUnchangedCount: row.skippedUnchangedCount,
    failedCount: row.failedCount,
    lastError: row.lastError,
    startedBy: row.startedBy,
    startedAt: row.startedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}

function targetForYear(year: number | null): string {
  return year ? `year:${year}` : "portraits:all";
}

export function createPrismaPortraitJobStore(db: PrismaClient = prisma): PortraitJobStore {
  return {
    async findActive() {
      return db.runnerPortraitJob.findFirst({
        where: { status: "running" },
        orderBy: { id: "asc" },
      });
    },
    async findLatest() {
      const active = await db.runnerPortraitJob.findFirst({
        where: { status: "running" },
        orderBy: { id: "asc" },
      });
      if (active) return active;
      return db.runnerPortraitJob.findFirst({
        orderBy: { id: "desc" },
      });
    },
    async findById(id: number) {
      return db.runnerPortraitJob.findUnique({ where: { id } });
    },
    async createIfNoActive(input) {
      return db.$transaction(async (tx) => {
        const existing = await tx.runnerPortraitJob.findFirst({
          where: { status: "running" },
          orderBy: { id: "asc" },
        });
        if (existing) return { created: false as const, row: existing };
        const created: RunnerPortraitJob = await tx.runnerPortraitJob.create({
          data: {
            status: "running",
            yearFilter: input.yearFilter,
            forceUnchanged: input.forceUnchanged,
            totalCount: input.totalCount,
            startedBy: input.startedBy,
          },
        });
        return { created: true as const, row: created };
      });
    },
    async claimLease(id, now, leaseUntil) {
      const res = await db.runnerPortraitJob.updateMany({
        where: {
          id,
          status: "running",
          OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
        },
        data: { leaseUntil },
      });
      return res.count > 0;
    },
    async recordMiniBatch(id, input) {
      const res = await db.runnerPortraitJob.updateMany({
        where: { id, status: "running" },
        data: {
          lastRunnerId: input.lastRunnerId,
          processedCount: { increment: input.step.processed },
          createdCount: { increment: input.step.created },
          updatedCount: { increment: input.step.updated },
          skippedLockedCount: { increment: input.step.locked },
          skippedUnchangedCount: { increment: input.step.unchanged },
          failedCount: { increment: input.step.failed },
          lastError: null,
          leaseUntil: input.leaseUntil,
        },
      });
      return res.count > 0;
    },
    async releaseLease(id, lastError) {
      await db.runnerPortraitJob.updateMany({
        where: { id, status: "running" },
        data: {
          leaseUntil: null,
          ...(lastError !== undefined ? { lastError } : {}),
        },
      });
    },
    async markCompleted(id, finishedAt) {
      const res = await db.runnerPortraitJob.updateMany({
        where: { id, status: "running" },
        data: {
          status: "completed",
          finishedAt,
          leaseUntil: null,
        },
      });
      return res.count > 0;
    },
    async markCancelled(id, finishedAt) {
      const res = await db.runnerPortraitJob.updateMany({
        where: { id, status: "running" },
        data: {
          status: "cancelled",
          finishedAt,
          leaseUntil: null,
        },
      });
      return res.count > 0;
    },
  };
}

function defaultDeps(db: PrismaClient = prisma): PortraitJobDeps {
  return {
    store: createPrismaPortraitJobStore(db),
    preview: (opts) => previewPortraitBatch(opts, db),
    processBatch: (input) => processPortraitBatch(input, db),
    auditUser: async ({ actor, target, year, detail }) => {
      await writeAudit(
        {
          actor,
          action: "runner.portrait_batch",
          target,
          detail,
          meta: { year, entity: "runner", source: "web" },
        },
        db,
      );
    },
    auditSystem: async ({ startedBy, target, detail }) => {
      await db.auditLog.create({
        data: {
          actorUserId: null,
          actorEmail: startedBy ?? "system:portraits",
          actorRole: "system",
          action: "runner.portrait_batch",
          target,
          detail,
          meta: systemAuditMeta("portraits", "runner.portrait_batch", target),
        },
      });
    },
    now: () => new Date(),
  };
}

/** Vrátí aktivní (běžící) úlohu, nebo poslední dokončenou/zastavenou úlohu. */
export async function getLatestPortraitJob(
  deps: Pick<PortraitJobDeps, "store"> = defaultDeps(),
): Promise<PortraitJobSnapshot | null> {
  const row = await deps.store.findLatest();
  return row ? toPortraitJobSnapshot(row) : null;
}

/**
 * Založí novou úlohu přegenerování profilovek na pozadí.
 * Pokud už jiná úloha běží, vrátí ji bez založení nové (`already_running`).
 */
export async function startPortraitJob(
  input: { year?: number | null; force?: boolean; actor: AuditActor },
  deps: PortraitJobDeps = defaultDeps(),
): Promise<StartPortraitJobResult> {
  const existing = await deps.store.findActive();
  if (existing) {
    return {
      started: false,
      reason: "already_running",
      job: toPortraitJobSnapshot(existing),
    };
  }

  const year = input.year ?? null;
  const force = Boolean(input.force);
  const preview = await deps.preview({ year, force });
  if (preview.runnerIds.length === 0) {
    return { started: false, reason: "no_work", preview };
  }

  const result = await deps.store.createIfNoActive({
    yearFilter: year,
    forceUnchanged: force,
    totalCount: preview.runnerIds.length,
    startedBy: input.actor.email,
  });

  if (!result.created) {
    return {
      started: false,
      reason: "already_running",
      job: toPortraitJobSnapshot(result.row),
    };
  }

  await deps.auditUser({
    actor: input.actor,
    target: targetForYear(year),
    year,
    detail: {
      event: "start",
      jobId: result.row.id,
      year,
      force,
      totalCount: result.row.totalCount,
    },
  });

  return { started: true, job: toPortraitJobSnapshot(result.row) };
}

/** Zastaví aktivní běžící úlohu a zapíše auditní záznam. */
export async function cancelPortraitJob(
  input: { jobId?: number; actor: AuditActor },
  deps: PortraitJobDeps = defaultDeps(),
): Promise<PortraitJobSnapshot | null> {
  const active = input.jobId
    ? await deps.store.findById(input.jobId)
    : await deps.store.findActive();
  if (!active || active.status !== "running") return null;

  const changed = await deps.store.markCancelled(active.id, deps.now());
  const updated = (await deps.store.findById(active.id)) ?? active;

  if (changed) {
    await deps.auditUser({
      actor: input.actor,
      target: targetForYear(updated.yearFilter),
      year: updated.yearFilter,
      detail: {
        event: "cancel",
        jobId: updated.id,
        year: updated.yearFilter,
        force: updated.forceUnchanged,
        cancelled: true,
        processed: updated.processedCount,
        created: updated.createdCount,
        updated: updated.updatedCount,
        locked: updated.skippedLockedCount,
        unchanged: updated.skippedUnchangedCount,
        failed: updated.failedCount,
      },
    });
  }

  return toPortraitJobSnapshot(updated);
}

/**
 * Jeden časově omezený tick pro cron: převezme lease na běžící úlohu, zpracuje mini-dávky
 * běžců deterministicky od `lastRunnerId` až do vyčerpání rozpočtu, a buď uvolní lease pro
 * další minutu, nebo úlohu dokončí a zapíše auditní záznam.
 */
export async function runPortraitJobTick(
  opts: {
    budgetMs?: number;
    leaseMs?: number;
    miniBatchSize?: number;
  } = {},
  deps: PortraitJobDeps = defaultDeps(),
): Promise<PortraitJobTickResult> {
  const budgetMs = opts.budgetMs ?? PORTRAIT_JOB_TICK_BUDGET_MS;
  const leaseMs = opts.leaseMs ?? PORTRAIT_JOB_LEASE_MS;
  const miniBatchSize = Math.max(1, opts.miniBatchSize ?? PORTRAIT_JOB_MINI_BATCH_SIZE);

  const job = await deps.store.findActive();
  if (!job) return { status: "idle" };

  const startTime = deps.now();
  const claimed = await deps.store.claimLease(
    job.id,
    startTime,
    new Date(startTime.getTime() + leaseMs),
  );
  if (!claimed) {
    return { status: "leased", jobId: job.id };
  }

  const deadlineMs = startTime.getTime() + budgetMs;
  let processedInTick = 0;

  try {
    const preview = await deps.preview({
      year: job.yearFilter,
      force: job.forceUnchanged,
    });
    const cursor = job.lastRunnerId;
    const remaining = cursor ? preview.runnerIds.filter((id) => id > cursor) : preview.runnerIds;

    let offset = 0;
    while (offset < remaining.length) {
      if (offset > 0 && deps.now().getTime() >= deadlineMs) {
        break;
      }

      const fresh = await deps.store.findById(job.id);
      if (!fresh || fresh.status !== "running") {
        return { status: "cancelled", jobId: job.id, processedInTick };
      }

      const chunk = remaining.slice(offset, offset + miniBatchSize);
      const step = await deps.processBatch({
        runnerIds: chunk,
        year: job.yearFilter,
        force: job.forceUnchanged,
      });

      const nextCursor = chunk[chunk.length - 1]!;
      const renewedUntil = new Date(deps.now().getTime() + leaseMs);
      const recorded = await deps.store.recordMiniBatch(job.id, {
        lastRunnerId: nextCursor,
        step,
        leaseUntil: renewedUntil,
      });
      processedInTick += step.processed;
      offset += chunk.length;

      if (!recorded) {
        return { status: "cancelled", jobId: job.id, processedInTick };
      }
    }

    if (offset >= remaining.length) {
      const finishedAt = deps.now();
      const completed = await deps.store.markCompleted(job.id, finishedAt);
      if (!completed) {
        return { status: "cancelled", jobId: job.id, processedInTick };
      }
      const finalRow = (await deps.store.findById(job.id)) ?? job;
      await deps.auditSystem({
        startedBy: finalRow.startedBy,
        target: targetForYear(finalRow.yearFilter),
        detail: {
          event: "completed",
          jobId: finalRow.id,
          year: finalRow.yearFilter,
          force: finalRow.forceUnchanged,
          cancelled: false,
          processed: finalRow.processedCount,
          created: finalRow.createdCount,
          updated: finalRow.updatedCount,
          locked: finalRow.skippedLockedCount,
          unchanged: finalRow.skippedUnchangedCount,
          failed: finalRow.failedCount,
        },
      });
      return { status: "completed", jobId: job.id, processedInTick };
    }

    await deps.store.releaseLease(job.id);
    return {
      status: "progressed",
      jobId: job.id,
      processedInTick,
      remaining: remaining.length - offset,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[portraits/job] tick failed", job.id, error);
    await deps.store.releaseLease(job.id, message.slice(0, 500)).catch(() => {});
    return { status: "error", jobId: job.id, error: message.slice(0, 200) };
  }
}
