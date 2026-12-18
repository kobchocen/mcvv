import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AuditActor } from "@/lib/audit/log";
import type { BatchPreviewResult, BatchStepResult } from "./service";
import {
  cancelPortraitJob,
  getLatestPortraitJob,
  runPortraitJobTick,
  startPortraitJob,
  type PortraitJobDeps,
  type PortraitJobRow,
  type PortraitJobStore,
} from "./job";

const ACTOR: AuditActor = { id: 1, email: "admin@mcvv.org", role: "admin" };

function createMemoryStore(initial: PortraitJobRow[] = []) {
  const rows = new Map<number, PortraitJobRow>(initial.map((r) => [r.id, { ...r }]));
  let nextId = initial.reduce((max, r) => Math.max(max, r.id), 0) + 1;

  const store: PortraitJobStore = {
    async findActive() {
      const running = [...rows.values()]
        .filter((r) => r.status === "running")
        .sort((a, b) => a.id - b.id);
      return running[0] ? { ...running[0] } : null;
    },
    async findLatest() {
      const active = await this.findActive();
      if (active) return active;
      const all = [...rows.values()].sort((a, b) => b.id - a.id);
      return all[0] ? { ...all[0] } : null;
    },
    async findById(id) {
      const row = rows.get(id);
      return row ? { ...row } : null;
    },
    async createIfNoActive(input) {
      const existing = await this.findActive();
      if (existing) return { created: false, row: existing };
      const now = new Date("2026-12-19T10:00:00.000Z");
      const row: PortraitJobRow = {
        id: nextId++,
        status: "running",
        yearFilter: input.yearFilter,
        forceUnchanged: input.forceUnchanged,
        lastRunnerId: null,
        totalCount: input.totalCount,
        processedCount: 0,
        createdCount: 0,
        updatedCount: 0,
        skippedLockedCount: 0,
        skippedUnchangedCount: 0,
        failedCount: 0,
        lastError: null,
        startedBy: input.startedBy,
        startedAt: now,
        updatedAt: now,
        finishedAt: null,
        leaseUntil: null,
      };
      rows.set(row.id, row);
      return { created: true, row: { ...row } };
    },
    async claimLease(id, now, leaseUntil) {
      const row = rows.get(id);
      if (!row || row.status !== "running") return false;
      if (row.leaseUntil && row.leaseUntil >= now) return false;
      row.leaseUntil = leaseUntil;
      row.updatedAt = now;
      return true;
    },
    async recordMiniBatch(id, input) {
      const row = rows.get(id);
      if (!row || row.status !== "running") return false;
      row.lastRunnerId = input.lastRunnerId;
      row.processedCount += input.step.processed;
      row.createdCount += input.step.created;
      row.updatedCount += input.step.updated;
      row.skippedLockedCount += input.step.locked;
      row.skippedUnchangedCount += input.step.unchanged;
      row.failedCount += input.step.failed;
      row.lastError = null;
      row.leaseUntil = input.leaseUntil;
      return true;
    },
    async releaseLease(id, lastError) {
      const row = rows.get(id);
      if (!row || row.status !== "running") return;
      row.leaseUntil = null;
      if (lastError !== undefined) row.lastError = lastError;
    },
    async markCompleted(id, finishedAt) {
      const row = rows.get(id);
      if (!row || row.status !== "running") return false;
      row.status = "completed";
      row.finishedAt = finishedAt;
      row.leaseUntil = null;
      return true;
    },
    async markCancelled(id, finishedAt) {
      const row = rows.get(id);
      if (!row || row.status !== "running") return false;
      row.status = "cancelled";
      row.finishedAt = finishedAt;
      row.leaseUntil = null;
      return true;
    },
  };

  return { store, rows };
}

function makePreview(
  runnerIds: string[],
  year: number | null = null,
  force = false,
): BatchPreviewResult {
  return {
    yearFilter: year,
    force,
    availableYears: [2026, 2025],
    summary: {
      totalCandidates: runnerIds.length,
      willCreate: runnerIds.length,
      willUpdate: 0,
      locked: 0,
      unchanged: 0,
    },
    runnerIds,
  };
}

describe("portraits background job lifecycle", () => {
  it("starts a job, prevents concurrent duplicates, and writes start audit log", async () => {
    const { store } = createMemoryStore();
    const userAudits: unknown[] = [];
    const deps: PortraitJobDeps = {
      store,
      preview: async ({ year, force }) =>
        makePreview(["00000001", "00000002"], year ?? null, Boolean(force)),
      processBatch: async () => ({
        processed: 0,
        created: 0,
        updated: 0,
        locked: 0,
        unchanged: 0,
        failed: 0,
      }),
      auditUser: async (entry) => {
        userAudits.push(entry);
      },
      auditSystem: async () => {},
      now: () => new Date("2026-12-19T10:00:00.000Z"),
    };

    const first = await startPortraitJob({ year: 2026, force: false, actor: ACTOR }, deps);
    assert.equal(first.started, true);
    if (!first.started) return;
    assert.equal(first.job.status, "running");
    assert.equal(first.job.totalCount, 2);
    assert.equal(first.job.yearFilter, 2026);
    assert.equal(userAudits.length, 1);

    // Druhé spuštění během aktivního jobu vrátí stávající job (idempotence / 409).
    const second = await startPortraitJob({ year: null, force: true, actor: ACTOR }, deps);
    assert.equal(second.started, false);
    if (second.started || second.reason !== "already_running") return;
    assert.equal(second.job.id, first.job.id);
    assert.equal(userAudits.length, 1);
  });

  it("returns no_work when preview has zero runners", async () => {
    const { store } = createMemoryStore();
    const deps: PortraitJobDeps = {
      store,
      preview: async () => makePreview([]),
      processBatch: async () => ({
        processed: 0,
        created: 0,
        updated: 0,
        locked: 0,
        unchanged: 0,
        failed: 0,
      }),
      auditUser: async () => {},
      auditSystem: async () => {},
      now: () => new Date("2026-12-19T10:00:00.000Z"),
    };

    const res = await startPortraitJob({ actor: ACTOR }, deps);
    assert.equal(res.started, false);
    assert.equal(res.reason, "no_work");
    assert.equal(await getLatestPortraitJob(deps), null);
  });

  it("processes runners deterministically with cursor across ticks and completes with audit log", async () => {
    const { store } = createMemoryStore();
    let clockMs = Date.parse("2026-12-19T10:00:00.000Z");
    const processedBatches: string[][] = [];
    const systemAudits: Array<{ target: string; detail: unknown }> = [];
    const allIds = ["00000001", "00000002", "00000003", "00000004", "00000005"];

    const deps: PortraitJobDeps = {
      store,
      preview: async () => makePreview(allIds),
      processBatch: async ({ runnerIds }) => {
        processedBatches.push([...runnerIds]);
        clockMs += 10_000; // Každá mini-dávka "trvá" 10 s.
        const step: BatchStepResult = {
          processed: runnerIds.length,
          created: runnerIds.length,
          updated: 0,
          locked: 0,
          unchanged: 0,
          failed: 0,
        };
        return step;
      },
      auditUser: async () => {},
      auditSystem: async (entry) => {
        systemAudits.push({ target: entry.target, detail: entry.detail });
      },
      now: () => new Date(clockMs),
    };

    // Idle před startem
    assert.deepEqual(await runPortraitJobTick({}, deps), { status: "idle" });

    const started = await startPortraitJob({ actor: ACTOR }, deps);
    assert.equal(started.started, true);

    // Tick 1: rozpočet 15 s, mini-dávka 2 → stihne 2 mini-dávky (4 běžce), pak narazí na budget.
    const tick1 = await runPortraitJobTick({ budgetMs: 15_000, miniBatchSize: 2 }, deps);
    assert.equal(tick1.status, "progressed");
    if (tick1.status === "progressed") {
      assert.equal(tick1.processedInTick, 4);
      assert.equal(tick1.remaining, 1);
    }
    assert.deepEqual(processedBatches, [
      ["00000001", "00000002"],
      ["00000003", "00000004"],
    ]);

    const mid = await getLatestPortraitJob(deps);
    assert.equal(mid?.lastRunnerId, "00000004");
    assert.equal(mid?.processedCount, 4);
    assert.equal(mid?.status, "running");

    // Tick 2: naváže od kurzoru > "00000004", zpracuje "00000005" a dokončí.
    const tick2 = await runPortraitJobTick({ budgetMs: 15_000, miniBatchSize: 2 }, deps);
    assert.equal(tick2.status, "completed");
    assert.deepEqual(processedBatches[2], ["00000005"]);

    const done = await getLatestPortraitJob(deps);
    assert.equal(done?.status, "completed");
    assert.equal(done?.processedCount, 5);
    assert.equal(done?.createdCount, 5);
    assert.ok(done?.finishedAt);
    assert.equal(systemAudits.length, 1);
  });

  it("enforces atomic DB lease and recovers after lease expiry", async () => {
    const { store, rows } = createMemoryStore();
    let clockMs = Date.parse("2026-12-19T10:00:00.000Z");
    const deps: PortraitJobDeps = {
      store,
      preview: async () => makePreview(["00000001", "00000002"]),
      processBatch: async ({ runnerIds }) => ({
        processed: runnerIds.length,
        created: runnerIds.length,
        updated: 0,
        locked: 0,
        unchanged: 0,
        failed: 0,
      }),
      auditUser: async () => {},
      auditSystem: async () => {},
      now: () => new Date(clockMs),
    };

    const started = await startPortraitJob({ actor: ACTOR }, deps);
    assert.equal(started.started, true);
    if (!started.started) return;

    // Simulujeme živý lease jiného kontejneru do +90 s.
    rows.get(started.job.id)!.leaseUntil = new Date(clockMs + 90_000);
    const blocked = await runPortraitJobTick({}, deps);
    assert.deepEqual(blocked, { status: "leased", jobId: started.job.id });

    // Posun času za vypršení lease (pád/restart kontejneru) -> další tick převezme a dokončí.
    clockMs += 91_000;
    const resumed = await runPortraitJobTick({}, deps);
    assert.equal(resumed.status, "completed");
  });

  it("stops cleanly when cancelled mid-tick and writes cancel audit log", async () => {
    const { store } = createMemoryStore();
    const userAudits: Array<{ detail: unknown }> = [];
    const systemAudits: unknown[] = [];
    let batchesRun = 0;

    const deps: PortraitJobDeps = {
      store,
      preview: async () => makePreview(["00000001", "00000002", "00000003", "00000004"]),
      processBatch: async ({ runnerIds }) => {
        batchesRun += 1;
        if (batchesRun === 1) {
          // Admin klikne na Zastavit během první mini-dávky.
          await cancelPortraitJob({ actor: ACTOR }, deps);
        }
        return {
          processed: runnerIds.length,
          created: runnerIds.length,
          updated: 0,
          locked: 0,
          unchanged: 0,
          failed: 0,
        };
      },
      auditUser: async (entry) => {
        userAudits.push({ detail: entry.detail });
      },
      auditSystem: async (entry) => {
        systemAudits.push(entry);
      },
      now: () => new Date("2026-12-19T10:00:00.000Z"),
    };

    const started = await startPortraitJob({ actor: ACTOR }, deps);
    assert.equal(started.started, true);

    const tick = await runPortraitJobTick({ budgetMs: 60_000, miniBatchSize: 2 }, deps);
    assert.equal(tick.status, "cancelled");
    assert.equal(batchesRun, 1);

    const latest = await getLatestPortraitJob(deps);
    assert.equal(latest?.status, "cancelled");
    assert.ok(latest?.finishedAt);
    assert.equal(userAudits.length, 2); // start + cancel
    assert.equal(systemAudits.length, 0); // completed audit se nesmí zapsat
  });
});
