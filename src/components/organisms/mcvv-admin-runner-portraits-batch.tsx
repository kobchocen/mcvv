"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { PortraitJobSnapshot } from "@/lib/portraits/job";
import type { BatchPreviewResult } from "@/lib/portraits/service";

const POLL_INTERVAL_MS = 5_000;

export type BatchCopy = {
  filterYear: string;
  allYears: string;
  forceLabel: string;
  forceHint: string;
  previewBtn: string;
  previewLoading: string;
  runBtn: string;
  starting: string;
  running: string;
  stopBtn: string;
  stopping: string;
  statCreate: string;
  statUpdate: string;
  statLocked: string;
  statUnchanged: string;
  statTotal: string;
  noWork: string;
  no1cNote: string;
  bgNotice: string;
  progressLabel: string;
  doneTitle: string;
  cancelledTitle: string;
  failedTitle: string;
  doneSummary: string;
  errorGeneric: string;
  readOnlyHint: string;
};

export function McvvAdminRunnerPortraitsBatch({
  initialPreview,
  initialJob,
  canWrite,
  copy,
}: Readonly<{
  initialPreview: BatchPreviewResult;
  initialJob: PortraitJobSnapshot | null;
  canWrite: boolean;
  copy: BatchCopy;
}>) {
  const [year, setYear] = useState<string>(
    initialPreview.yearFilter ? String(initialPreview.yearFilter) : "",
  );
  const [force, setForce] = useState<boolean>(initialPreview.force);
  const [preview, setPreview] = useState<BatchPreviewResult>(initialPreview);
  const [job, setJob] = useState<PortraitJobSnapshot | null>(initialJob);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRunning = job?.status === "running";
  const prevStatusRef = useRef<PortraitJobSnapshot["status"] | null>(initialJob?.status ?? null);

  const refreshPreview = useCallback(
    async (nextYear: string, nextForce: boolean) => {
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
    },
    [copy.errorGeneric],
  );

  // Lehké pollování stavu aktivní úlohy každých 5 s, dokud je stránka otevřená.
  useEffect(() => {
    if (!isRunning) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch("/api/admin/bezci/profilovky/uloha", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { job: PortraitJobSnapshot | null };
        if (!cancelled && data.job) {
          setJob(data.job);
        }
      } catch {
        // Přechodný výpadek sítě nevadí — úloha dál běží na serveru a zkusíme další tick.
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isRunning]);

  // Jakmile úloha přejde z running do dokončeného/zastaveného stavu, obnovíme náhled.
  useEffect(() => {
    const prev = prevStatusRef.current;
    const curr = job?.status ?? null;
    prevStatusRef.current = curr;
    if (prev === "running" && curr && curr !== "running") {
      void refreshPreview(year, force);
    }
  }, [job?.status, year, force, refreshPreview]);

  async function handleStart() {
    if (!canWrite || isRunning || starting || preview.runnerIds.length === 0) return;
    setStarting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/bezci/profilovky/uloha", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          year: preview.yearFilter,
          force: preview.force,
        }),
      });
      const data = (await res.json()) as {
        started?: boolean;
        reason?: string;
        job?: PortraitJobSnapshot | null;
      };
      if (res.status === 201 || res.status === 409) {
        if (data.job) setJob(data.job);
        return;
      }
      if (res.ok && data.reason === "no_work") {
        await refreshPreview(year, force);
        return;
      }
      throw new Error("start_failed");
    } catch {
      setError(copy.errorGeneric);
    } finally {
      setStarting(false);
    }
  }

  async function handleStop() {
    if (!canWrite || !isRunning || stopping) return;
    setStopping(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/bezci/profilovky/uloha/zastavit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: job?.id }),
      });
      if (!res.ok) throw new Error("stop_failed");
      const data = (await res.json()) as { job?: PortraitJobSnapshot | null };
      if (data.job) setJob(data.job);
    } catch {
      setError(copy.errorGeneric);
    } finally {
      setStopping(false);
    }
  }

  const workCount = preview.summary.willCreate + preview.summary.willUpdate;
  const pct =
    job && job.totalCount > 0
      ? job.status === "completed"
        ? 100
        : Math.min(100, Math.round((job.processedCount / job.totalCount) * 100))
      : 0;

  const progressHeading = job
    ? job.status === "completed"
      ? copy.doneTitle
      : job.status === "cancelled"
        ? copy.cancelledTitle
        : job.status === "failed"
          ? copy.failedTitle
          : copy.progressLabel
              .replace("{done}", String(job.processedCount))
              .replace("{total}", String(job.totalCount))
    : "";

  return (
    <div className="mt-6 space-y-6" data-testid="portraits-batch">
      <section className="border border-race-line/55 bg-race-surface p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="grid gap-1.5">
            <Label htmlFor="portraits-year">{copy.filterYear}</Label>
            <select
              id="portraits-year"
              value={year}
              disabled={isRunning || starting || loadingPreview}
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
              disabled={isRunning || starting || loadingPreview}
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
              disabled={isRunning || starting || loadingPreview}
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
                disabled={isRunning || starting || loadingPreview || workCount === 0}
                onClick={() => void handleStart()}
                data-testid="portraits-run-btn"
              >
                {starting ? copy.starting : isRunning ? copy.running : copy.runBtn}
              </Button>
              {isRunning ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={stopping}
                  onClick={() => void handleStop()}
                  data-testid="portraits-stop-btn"
                >
                  {stopping ? copy.stopping : copy.stopBtn}
                </Button>
              ) : null}
              {workCount === 0 && !isRunning ? (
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

      {job ? (
        <section
          className="border border-race-line/55 bg-race-surface p-4 sm:p-5"
          aria-live="polite"
          data-testid="portraits-progress"
        >
          {isRunning ? (
            <p
              className="mb-3 border border-race-accent/35 bg-race-accent/10 px-3.5 py-2.5 text-sm text-foreground dark:text-white"
              data-testid="portraits-bg-notice"
            >
              {copy.bgNotice}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-foreground dark:text-white">{progressHeading}</span>
            <span className="font-mono text-xs text-race-muted">{pct} %</span>
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden bg-race-line/35">
            <div
              className="h-full bg-race-accent transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-3 text-sm text-race-muted">
            {copy.doneSummary
              .replace("{created}", String(job.createdCount))
              .replace("{updated}", String(job.updatedCount))
              .replace("{locked}", String(job.skippedLockedCount))
              .replace("{unchanged}", String(job.skippedUnchangedCount))
              .replace("{failed}", String(job.failedCount))}
          </p>
          {job.lastError ? (
            <p className="mt-2 text-xs text-red-700 dark:text-red-300">{job.lastError}</p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
