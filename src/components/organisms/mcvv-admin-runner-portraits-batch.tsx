"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { BatchPreviewResult, BatchStepResult } from "@/lib/portraits/service";

const CLIENT_BATCH_SIZE = 10;

export type BatchCopy = {
  filterYear: string;
  allYears: string;
  forceLabel: string;
  forceHint: string;
  previewBtn: string;
  previewLoading: string;
  runBtn: string;
  running: string;
  stopBtn: string;
  statCreate: string;
  statUpdate: string;
  statLocked: string;
  statUnchanged: string;
  statTotal: string;
  noWork: string;
  no1cNote: string;
  progressLabel: string;
  doneTitle: string;
  cancelledTitle: string;
  doneSummary: string;
  errorGeneric: string;
  readOnlyHint: string;
};

type RunTotals = {
  processed: number;
  total: number;
  created: number;
  updated: number;
  locked: number;
  unchanged: number;
  failed: number;
  cancelled: boolean;
  finished: boolean;
};

export function McvvAdminRunnerPortraitsBatch({
  initialPreview,
  canWrite,
  copy,
}: Readonly<{
  initialPreview: BatchPreviewResult;
  canWrite: boolean;
  copy: BatchCopy;
}>) {
  const [year, setYear] = useState<string>(
    initialPreview.yearFilter ? String(initialPreview.yearFilter) : "",
  );
  const [force, setForce] = useState<boolean>(initialPreview.force);
  const [preview, setPreview] = useState<BatchPreviewResult>(initialPreview);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runTotals, setRunTotals] = useState<RunTotals | null>(null);
  const cancelRef = useRef(false);

  async function refreshPreview(nextYear = year, nextForce = force) {
    setLoadingPreview(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (nextYear) params.set("rok", nextYear);
      if (nextForce) params.set("force", "1");
      const res = await fetch(`/api/admin/bezci/profilovky/nahled?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("preview_failed");
      const data = (await res.json()) as BatchPreviewResult;
      setPreview(data);
    } catch {
      setError(copy.errorGeneric);
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleRun() {
    if (!canWrite || running || preview.runnerIds.length === 0) return;
    cancelRef.current = false;
    setRunning(true);
    setError(null);

    const ids = preview.runnerIds;
    const totals: RunTotals = {
      processed: 0,
      total: ids.length,
      created: 0,
      updated: 0,
      locked: 0,
      unchanged: 0,
      failed: 0,
      cancelled: false,
      finished: false,
    };
    setRunTotals({ ...totals });

    try {
      for (let i = 0; i < ids.length; i += CLIENT_BATCH_SIZE) {
        if (cancelRef.current) {
          totals.cancelled = true;
          break;
        }
        const chunk = ids.slice(i, i + CLIENT_BATCH_SIZE);
        const res = await fetch("/api/admin/bezci/profilovky/davka", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            runnerIds: chunk,
            year: preview.yearFilter,
            force: preview.force,
          }),
        });
        if (!res.ok) {
          throw new Error("batch_failed");
        }
        const step = (await res.json()) as BatchStepResult;
        totals.processed += step.processed;
        totals.created += step.created;
        totals.updated += step.updated;
        totals.locked += step.locked;
        totals.unchanged += step.unchanged;
        totals.failed += step.failed;
        setRunTotals({ ...totals });
      }

      totals.finished = true;
      setRunTotals({ ...totals });

      // Zapíšeme jeden souhrnný auditní záznam.
      await fetch("/api/admin/bezci/profilovky/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          year: preview.yearFilter,
          force: preview.force,
          cancelled: totals.cancelled,
          processed: totals.processed,
          created: totals.created,
          updated: totals.updated,
          locked: totals.locked,
          unchanged: totals.unchanged,
          failed: totals.failed,
        }),
      }).catch(() => {});

      await refreshPreview(year, force);
    } catch {
      setError(copy.errorGeneric);
    } finally {
      setRunning(false);
    }
  }

  const workCount = preview.summary.willCreate + preview.summary.willUpdate;
  const pct =
    runTotals && runTotals.total > 0
      ? Math.min(100, Math.round((runTotals.processed / runTotals.total) * 100))
      : 0;

  return (
    <div className="mt-6 space-y-6" data-testid="portraits-batch">
      <section className="border border-race-line/55 bg-race-surface p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="grid gap-1.5">
            <Label htmlFor="portraits-year">{copy.filterYear}</Label>
            <select
              id="portraits-year"
              value={year}
              disabled={running || loadingPreview}
              onChange={(e) => {
                const next = e.target.value;
                setYear(next);
                void refreshPreview(next, force);
              }}
              className="h-10 min-w-[11rem] border border-race-line bg-background px-3 text-sm text-foreground"
            >
              <option value="">{copy.allYears}</option>
              {preview.availableYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-start gap-2.5 text-sm sm:pb-2">
            <input
              type="checkbox"
              checked={force}
              disabled={running || loadingPreview}
              onChange={(e) => {
                const next = e.target.checked;
                setForce(next);
                void refreshPreview(year, next);
              }}
              className="mt-0.5 size-4 accent-race-accent"
            />
            <span>
              <span className="font-medium text-foreground dark:text-white">{copy.forceLabel}</span>
              <span className="block text-xs text-race-muted">{copy.forceHint}</span>
            </span>
          </label>

          <div className="sm:ml-auto">
            <Button
              type="button"
              variant="outline"
              disabled={running || loadingPreview}
              onClick={() => void refreshPreview(year, force)}
              data-testid="portraits-preview-btn"
            >
              {loadingPreview ? copy.previewLoading : copy.previewBtn}
            </Button>
          </div>
        </div>

        <p className="mt-4 text-xs leading-5 text-race-muted">{copy.no1cNote}</p>

        <dl
          className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5"
          data-testid="portraits-preview-stats"
        >
          <div className="border border-race-line/55 bg-background/60 p-3">
            <dt className="text-xs uppercase tracking-wide text-race-muted">{copy.statTotal}</dt>
            <dd className="mt-1 font-display text-2xl font-bold text-foreground dark:text-white">
              {preview.summary.totalCandidates}
            </dd>
          </div>
          <div className="border border-race-line/55 bg-background/60 p-3">
            <dt className="text-xs uppercase tracking-wide text-race-muted">{copy.statCreate}</dt>
            <dd className="mt-1 font-display text-2xl font-bold text-race-accent">
              {preview.summary.willCreate}
            </dd>
          </div>
          <div className="border border-race-line/55 bg-background/60 p-3">
            <dt className="text-xs uppercase tracking-wide text-race-muted">{copy.statUpdate}</dt>
            <dd className="mt-1 font-display text-2xl font-bold text-foreground dark:text-white">
              {preview.summary.willUpdate}
            </dd>
          </div>
          <div className="border border-race-line/55 bg-background/60 p-3">
            <dt className="text-xs uppercase tracking-wide text-race-muted">{copy.statLocked}</dt>
            <dd className="mt-1 font-display text-2xl font-bold text-race-muted">
              {preview.summary.locked}
            </dd>
          </div>
          <div className="col-span-2 border border-race-line/55 bg-background/60 p-3 sm:col-span-1">
            <dt className="text-xs uppercase tracking-wide text-race-muted">
              {copy.statUnchanged}
            </dt>
            <dd className="mt-1 font-display text-2xl font-bold text-race-muted">
              {preview.summary.unchanged}
            </dd>
          </div>
        </dl>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          {canWrite ? (
            <>
              <Button
                type="button"
                disabled={running || loadingPreview || workCount === 0}
                onClick={() => void handleRun()}
                data-testid="portraits-run-btn"
              >
                {running ? copy.running : copy.runBtn}
              </Button>
              {running ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                >
                  {copy.stopBtn}
                </Button>
              ) : null}
              {workCount === 0 && !running ? (
                <span className="text-sm text-race-muted">{copy.noWork}</span>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-race-muted">{copy.readOnlyHint}</p>
          )}
        </div>
      </section>

      {error ? (
        <p
          role="alert"
          className="border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      ) : null}

      {runTotals ? (
        <section
          className="border border-race-line/55 bg-race-surface p-4 sm:p-5"
          aria-live="polite"
          data-testid="portraits-progress"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-foreground dark:text-white">
              {runTotals.finished
                ? runTotals.cancelled
                  ? copy.cancelledTitle
                  : copy.doneTitle
                : copy.progressLabel
                    .replace("{done}", String(runTotals.processed))
                    .replace("{total}", String(runTotals.total))}
            </span>
            <span className="font-mono text-xs text-race-muted">{pct} %</span>
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden bg-race-line/35">
            <div
              className="h-full bg-race-accent transition-all duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-3 text-sm text-race-muted">
            {copy.doneSummary
              .replace("{created}", String(runTotals.created))
              .replace("{updated}", String(runTotals.updated))
              .replace("{locked}", String(runTotals.locked))
              .replace("{unchanged}", String(runTotals.unchanged))
              .replace("{failed}", String(runTotals.failed))}
          </p>
        </section>
      ) : null}
    </div>
  );
}
