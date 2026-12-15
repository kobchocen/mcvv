"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { FormEvent, KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { quickFinishSaveAction, quickFinishUndoAction } from "@/lib/live/quick-finish-actions";
import { QUICK_HISTORY_MAX } from "@/lib/live/quick-finish-core";
import type { QuickEntry, QuickErrorCode } from "@/lib/live/quick-finish-core";

export type McvvQuickFinishCopy = {
  title: string;
  intro: string;
  bibLabel: string;
  clockLabel: string;
  clockPlaceholder: string;
  save: string;
  saved: string;
  historyTitle: string;
  undo: string;
  undone: string;
  overwrote: string;
  unchanged: string;
  unknownBib: string;
  orderProblem: string;
  notFound: string;
  errors: Record<QuickErrorCode | "generic", string>;
};

type Row = { id: number; entry: QuickEntry; undone: boolean; busy: boolean };

/**
 * Rychlý zápis cíle z papíru: číslo, Enter, denní čas, Enter. Bez načítání stránky, bez
 * potvrzení; pod polem posledních 10 zápisů s tlačítkem „Zpět“.
 */
export function McvvQuickFinish({ year, copy }: { year: number; copy: McvvQuickFinishCopy }) {
  const bibRef = useRef<HTMLInputElement>(null);
  const clockRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const focusBib = () => bibRef.current?.focus({ preventScroll: true });
  useEffect(() => focusBib(), []);

  const refreshTable = () => startTransition(() => router.refresh());

  async function submit() {
    const bib = bibRef.current?.value.trim() ?? "";
    const clock = clockRef.current?.value.trim() ?? "";
    if (!bib) return focusBib();
    if (!clock) return clockRef.current?.focus({ preventScroll: true });
    // Pole se vyčistí hned, další zápis jde psát během ukládání předchozího.
    if (bibRef.current) bibRef.current.value = "";
    if (clockRef.current) clockRef.current.value = "";
    focusBib();
    setMessage(null);
    try {
      const result = await quickFinishSaveAction({ bib, clock, year });
      if (result.ok) {
        const { entry } = result;
        setRows((prev) =>
          [{ id: ++seq.current, entry, undone: false, busy: false }, ...prev].slice(
            0,
            QUICK_HISTORY_MAX,
          ),
        );
        setStatus(
          copy.saved.replace("{bib}", String(entry.bib)).replace("{time}", entry.timeLabel),
        );
        refreshTable();
        return;
      }
      setStatus(null);
      setMessage(copy.errors[result.error].replace("{bib}", bib));
    } catch {
      setStatus(null);
      setMessage(copy.errors.generic.replace("{bib}", bib));
    }
    // Chyba: vrátit zadané hodnoty, když mezitím nezačal psát další zápis.
    if (bibRef.current && clockRef.current && !bibRef.current.value && !clockRef.current.value) {
      bibRef.current.value = bib;
      clockRef.current.value = clock;
      clockRef.current.focus({ preventScroll: true });
    }
  }

  async function undo(row: Row) {
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, busy: true } : r)));
    setMessage(null);
    let failure: string | null = null;
    try {
      const { entry } = row;
      const result = await quickFinishUndoAction({
        bib: entry.bib,
        year,
        current: entry.time,
        previous: entry.previous,
      });
      if (result.ok) {
        setRows((prev) =>
          prev.map((r) => (r.id === row.id ? { ...r, undone: true, busy: false } : r)),
        );
        setStatus(null);
        refreshTable();
      } else {
        failure = copy.errors[result.error].replace("{bib}", String(entry.bib));
      }
    } catch {
      failure = copy.errors.generic.replace("{bib}", String(row.entry.bib));
    }
    if (failure) {
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, busy: false } : r)));
      setMessage(failure);
    }
    focusBib();
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit();
  };
  const onBibKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (event.currentTarget.value.trim()) clockRef.current?.focus({ preventScroll: true });
  };

  return (
    <fieldset
      className="grid gap-3 border border-race-accent/60 bg-race-surface/40 p-4"
      data-testid="quick-finish"
    >
      <legend className="px-1 font-display text-lg font-semibold">{copy.title}</legend>
      <p className="text-xs text-race-muted">{copy.intro}</p>
      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3" autoComplete="off">
        <div className="grid gap-1">
          <Label htmlFor="quick-bib" className="text-xs">
            {copy.bibLabel}
          </Label>
          <Input
            id="quick-bib"
            ref={bibRef}
            inputMode="numeric"
            enterKeyHint="next"
            autoComplete="off"
            maxLength={3}
            onKeyDown={onBibKey}
            className="h-12 w-28 bg-race-surface font-mono text-xl"
            data-testid="quick-bib"
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="quick-clock" className="text-xs">
            {copy.clockLabel}
          </Label>
          <Input
            id="quick-clock"
            ref={clockRef}
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            maxLength={16}
            placeholder={copy.clockPlaceholder}
            className="h-12 w-44 bg-race-surface font-mono text-xl"
            data-testid="quick-clock"
          />
        </div>
        <Button type="submit" className="h-12 bg-race-accent-solid px-5 text-white">
          {copy.save}
        </Button>
      </form>
      {message ? (
        <p
          role="alert"
          className="text-sm text-red-600 dark:text-red-400"
          data-testid="quick-error"
        >
          {message}
        </p>
      ) : (
        <p role="status" className="min-h-5 text-sm text-race-accent" data-testid="quick-status">
          {status}
        </p>
      )}
      {rows.length > 0 ? (
        <div>
          <h2 className="text-sm font-semibold">{copy.historyTitle}</h2>
          <ul className="mt-2 grid gap-1 text-sm" data-testid="quick-list">
            {rows.map((row) => {
              const { entry } = row;
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-race-line/40 py-1"
                  data-testid="quick-row"
                >
                  <span className="w-10 font-mono font-semibold">{entry.bib}</span>
                  <span className="min-w-32 flex-1">{entry.name ?? copy.notFound}</span>
                  <span className={row.undone ? "font-mono line-through" : "font-mono"}>
                    {entry.clock} → {entry.timeLabel}
                  </span>
                  {row.undone ? (
                    <span className="text-xs text-race-muted">{copy.undone}</span>
                  ) : (
                    <>
                      {entry.unchanged ? (
                        <span className="text-xs text-race-muted">{copy.unchanged}</span>
                      ) : entry.previousLabel ? (
                        <span className="text-xs text-race-muted">
                          {copy.overwrote.replace("{previous}", entry.previousLabel)}
                        </span>
                      ) : null}
                      {entry.unknownBib ? (
                        <span className="text-xs text-amber-700 dark:text-amber-300">
                          {copy.unknownBib}
                        </span>
                      ) : null}
                      {entry.orderProblem ? (
                        <span className="text-xs text-amber-700 dark:text-amber-300">
                          {copy.orderProblem}
                        </span>
                      ) : null}
                      {entry.unchanged ? null : (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={row.busy}
                          onClick={() => void undo(row)}
                          className="h-8 px-3"
                        >
                          {copy.undo}
                        </Button>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </fieldset>
  );
}
