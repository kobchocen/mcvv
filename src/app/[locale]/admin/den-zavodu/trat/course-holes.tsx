import { getTranslations } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link, type Locale } from "@/i18n/routing";
import {
  AUDIT_SORTS,
  HOLE_CANDIDATES_MAX,
  START_POINT,
  type AuditRow,
  type AuditSort,
  type HoleCandidate,
} from "@/lib/live/hole-core";
import { resolveDuplicateAction } from "@/lib/live/duplicate-actions";
import { assignHoleAction, unassignHoleAction } from "@/lib/live/hole-actions";
import type { DuplicateRow } from "@/lib/live/duplicates";
import type { HoleRow } from "@/lib/live/holes";
import { pragueClock } from "@/lib/live/start-clock";
import { formatRaceTime } from "@/lib/live/start-time";
import { FINISH_SPLIT } from "@/lib/live/stations";

const box = "grid gap-4 border border-race-line/60 bg-race-surface/40 p-5";
const PAGE = "/admin/den-zavodu/trat" as const;

export type OpenHole = HoleRow & {
  candidates: HoleCandidate[];
  suggestion: HoleCandidate | null;
};

type Status = {
  assigned?: string;
  bib?: string;
  undone?: string;
  holeError?: string;
};

const HOLE_ERRORS = ["missing", "taken", "unknown-bib", "time", "undo-changed"] as const;

/**
 * Díry na mezičasech (MD-62 / MD-61): otevřená razítka bez čísla, jednoznačný návrh,
 * přiřazené díry s možností vrátit a modal s kandidáty (`?hole=<id>`).
 */
export async function CourseHoles({
  locale,
  open,
  assigned,
  names,
  label,
  activeHole,
  status,
  canWrite,
}: {
  locale: Locale;
  open: OpenHole[];
  assigned: HoleRow[];
  names: ReadonlyMap<number, string>;
  label: (code: string) => string;
  activeHole: number | null;
  status: Status;
  canWrite: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "CourseAdmin" });
  const pointLabel = (code: string) => (code === START_POINT ? t("start") : label(code));
  const clock = (d: Date) => pragueClock(d);
  const active = open.find((hole) => hole.id === activeHole) ?? null;
  const errorKey = HOLE_ERRORS.find((key) => key === status.holeError);

  const reason = (c: HoleCandidate) => {
    const parts: string[] = [];
    if (c.before && c.after) {
      parts.push(
        t("holeReasonBetween", {
          before: pointLabel(c.before.point),
          beforeTime: formatRaceTime(c.before.time),
          after: pointLabel(c.after.point),
          afterTime: formatRaceTime(c.after.time),
        }),
      );
    } else if (c.before) {
      parts.push(
        t("holeReasonAfterPoint", {
          point: pointLabel(c.before.point),
          time: formatRaceTime(c.before.time),
        }),
      );
    } else if (c.after) {
      parts.push(
        t("holeReasonBeforePoint", {
          point: pointLabel(c.after.point),
          time: formatRaceTime(c.after.time),
        }),
      );
    }
    if (c.expected !== null && c.deviation !== null) {
      parts.push(
        t("holeReasonExpected", {
          expected: formatRaceTime(c.expected),
          deviation: formatRaceTime(c.deviation),
        }),
      );
    }
    if (c.similarTo) {
      parts.push(
        t(c.similarTo.kind === "swap" ? "holeReasonSwap" : "holeReasonDigit", {
          bib: c.similarTo.bib,
        }),
      );
    }
    return parts.join(" · ");
  };

  const assignForm = (
    hole: OpenHole,
    c: HoleCandidate,
    via: "candidates" | "suggestion",
    text: string,
  ) => (
    <form action={assignHoleAction}>
      <input type="hidden" name="hole" value={hole.id} />
      <input type="hidden" name="bib" value={c.bib} />
      <input type="hidden" name="percent" value={c.percent} />
      <input type="hidden" name="via" value={via} />
      <Button
        type="submit"
        className="h-9 bg-race-accent-solid px-3 text-white hover:bg-race-accent-solid-hover"
        data-testid={`hole-assign-${hole.id}-${c.bib}`}
        disabled={!canWrite}
      >
        {text}
      </Button>
    </form>
  );

  const undoForm = (holeId: number) => (
    <form action={unassignHoleAction}>
      <input type="hidden" name="hole" value={holeId} />
      <Button
        type="submit"
        variant="outline"
        className="h-8 px-3"
        data-testid={`hole-undo-${holeId}`}
        disabled={!canWrite}
      >
        {t("holeUndo")}
      </Button>
    </form>
  );

  const justAssigned = status.assigned ? Number(status.assigned) : null;

  return (
    <section
      id="diry"
      className={open.length > 0 ? "grid gap-4 border-2 border-red-500 bg-red-500/10 p-5" : box}
      data-testid="course-holes"
    >
      <h2 className="font-display text-xl font-semibold">
        {t("holesTitle", { count: open.length })}
      </h2>
      <p className="text-sm text-race-muted">{t("holesIntro")}</p>

      {errorKey ? (
        <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t(`holeError.${errorKey}`)}
        </p>
      ) : null}
      {justAssigned !== null && assigned.some((h) => h.id === justAssigned) ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 text-sm text-race-accent"
          data-testid="hole-assigned"
        >
          <span>
            {t("holeAssignedMsg", {
              bib: status.bib ?? "",
              name: names.get(Number(status.bib)) ?? "",
            })}
          </span>
          {undoForm(justAssigned)}
        </div>
      ) : null}
      {status.undone ? (
        <p role="status" className="text-sm text-race-accent" data-testid="hole-undone">
          {t("holeUndoneMsg")}
        </p>
      ) : null}

      {open.length === 0 ? (
        <p className="text-sm text-race-muted">{t("holesNone")}</p>
      ) : (
        <ul className="grid gap-2 text-sm">
          {open.map((hole) => (
            <li
              key={hole.id}
              className="grid gap-2 border-t border-red-500/30 pt-2"
              data-testid={`hole-${hole.id}`}
            >
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={{ pathname: PAGE, query: { hole: String(hole.id) }, hash: "diry" }}
                  className="font-semibold text-red-700 hover:underline dark:text-red-300"
                  data-testid={`hole-open-${hole.id}`}
                >
                  {t("holeRow", { point: label(hole.split), at: clock(hole.punchedAt) })}
                </Link>
                {hole.enteredBib !== null ? (
                  <span className="text-race-muted" data-testid={`hole-entered-${hole.id}`}>
                    {t("holeEntered", { bib: hole.enteredBib })}
                  </span>
                ) : null}
                <span className="text-race-muted">
                  {hole.candidates.length > 0
                    ? t("holeTop", {
                        bib: hole.candidates[0].bib,
                        percent: hole.candidates[0].percent,
                      })
                    : t("holeNoCandidates")}
                </span>
              </div>
              {hole.suggestion ? (
                <div
                  className="flex flex-wrap items-center gap-3 rounded border-2 border-amber-400 bg-amber-400/20 p-2"
                  data-testid={`hole-suggestion-${hole.id}`}
                >
                  <span className="font-semibold">
                    {t("holeSuggestion", {
                      bib: hole.suggestion.bib,
                      name: hole.suggestion.name,
                    })}
                  </span>
                  <span className="text-race-muted">{reason(hole.suggestion)}</span>
                  {assignForm(
                    hole,
                    hole.suggestion,
                    "suggestion",
                    t("holeConfirm", { bib: hole.suggestion.bib }),
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {assigned.length > 0 ? (
        <details className="text-sm" data-testid="holes-assigned">
          <summary className="cursor-pointer font-semibold">
            {t("holesAssignedTitle", { count: assigned.length })}
          </summary>
          <ul className="mt-2 grid gap-2">
            {assigned.map((hole) => (
              <li key={hole.id} className="flex flex-wrap items-center gap-3">
                <span>
                  {t("holeAssignedRow", {
                    point: label(hole.split),
                    at: clock(hole.punchedAt),
                    bib: hole.assignedBib ?? "?",
                    name: names.get(hole.assignedBib ?? 0) ?? "",
                  })}
                </span>
                {undoForm(hole.id)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {active ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="hole-dialog-title"
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:items-center"
          data-testid="hole-dialog"
        >
          <div className="grid w-full max-w-3xl gap-4 border border-race-line bg-race-deep p-5 shadow-xl">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h3 id="hole-dialog-title" className="font-display text-xl font-semibold">
                {t("holeDialogTitle", {
                  point: label(active.split),
                  at: clock(active.punchedAt),
                })}
              </h3>
              <Link
                href={{ pathname: PAGE, hash: "diry" }}
                className="text-sm text-race-accent hover:underline"
                data-testid="hole-dialog-close"
              >
                {t("holeDialogClose")}
              </Link>
            </div>
            <p className="text-sm text-race-muted">{t("holeDialogIntro")}</p>
            {active.candidates.length === 0 ? (
              <p className="text-sm">{t("holeNoCandidates")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="text-left text-race-muted">
                      <th className="py-1 pr-3">{t("colBib")}</th>
                      <th className="py-1 pr-3">{t("colName")}</th>
                      <th className="py-1 pr-3">%</th>
                      <th className="py-1 pr-3">{t("colReason")}</th>
                      <th className="py-1" />
                    </tr>
                  </thead>
                  <tbody>
                    {active.candidates.slice(0, HOLE_CANDIDATES_MAX).map((c) => (
                      <tr
                        key={c.bib}
                        className={`border-t border-race-line/40 align-top${active.suggestion?.bib === c.bib ? " bg-amber-400/20" : ""}`}
                        data-testid={`hole-candidate-${c.bib}`}
                      >
                        <td className="py-2 pr-3 font-semibold">{c.bib}</td>
                        <td className="py-2 pr-3">{c.name || t("unknownName")}</td>
                        <td className="py-2 pr-3 font-semibold">{c.percent} %</td>
                        <td className="py-2 pr-3 text-race-muted">
                          {t("holeTimeFor", { time: formatRaceTime(c.holeTime) })} · {reason(c)}
                        </td>
                        <td className="py-2">
                          {assignForm(active, c, "candidates", t("holeAssign"))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

const STATUS_CLASS: Record<AuditRow["status"], string> = {
  finished: "bg-emerald-500/10",
  skip: "bg-red-500/10",
  running: "",
  notStarted: "text-race-muted",
};

/** Auditní tabulka závodníků (MD-62): start, všechny kontroly, cíl; díra červeně. */
export async function CourseAuditTable({
  locale,
  rows,
  route,
  label,
  query,
  sort,
  all,
  total,
}: {
  locale: Locale;
  rows: AuditRow[];
  route: readonly string[];
  label: (code: string) => string;
  query: string;
  sort: AuditSort;
  all: boolean;
  total: number;
}) {
  const t = await getTranslations({ locale, namespace: "CourseAdmin" });
  return (
    <section className={box} id="zavodnici" data-testid="course-audit">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display text-xl font-semibold">
          {t("auditTitle", { count: rows.length, total })}
        </h2>
      </div>
      <form method="get" action="#zavodnici" className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1">
          <Label htmlFor="audit-q" className="text-xs">
            {t("auditSearch")}
          </Label>
          <Input
            id="audit-q"
            name="q"
            inputMode="search"
            defaultValue={query}
            className="h-9 w-40 bg-race-surface"
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="audit-sort" className="text-xs">
            {t("auditSort")}
          </Label>
          <select
            id="audit-sort"
            name="sort"
            defaultValue={sort}
            className="h-9 border border-race-line bg-race-surface px-2 text-sm"
          >
            {AUDIT_SORTS.map((key) => (
              <option key={key} value={key}>
                {t(`auditSortBy.${key}`)}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" name="all" value="1" defaultChecked={all} className="size-4" />
          {t("auditAll")}
        </label>
        <Button type="submit" variant="outline" className="h-9">
          {t("auditApply")}
        </Button>
      </form>
      <p className="flex flex-wrap gap-3 text-xs text-race-muted">
        <span className="bg-emerald-500/10 px-1">{t("auditLegend.finished")}</span>
        <span className="bg-red-500/10 px-1">{t("auditLegend.skip")}</span>
        <span className="px-1">{t("auditLegend.running")}</span>
        <span className="px-1 font-semibold text-red-700 dark:text-red-300">
          {t("auditLegend.hole")}
        </span>
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-race-muted">{t("auditEmpty")}</p>
      ) : (
        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="sticky top-0 bg-race-surface">
              <tr className="text-left text-race-muted">
                <th className="py-1 pr-3">{t("colBib")}</th>
                <th className="py-1 pr-3">{t("colName")}</th>
                <th className="py-1 pr-3">{t("colStart")}</th>
                {route.map((code) => (
                  <th key={code} className="py-1 pr-3 whitespace-nowrap">
                    {code === FINISH_SPLIT ? t("finish") : label(code)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.bib}
                  className={`border-t border-race-line/40 ${STATUS_CLASS[row.status]}`}
                  data-testid={`audit-row-${row.bib}`}
                  data-status={row.status}
                >
                  <td className="py-1 pr-3 font-semibold">{row.bib}</td>
                  <td className="py-1 pr-3">{row.name}</td>
                  <td className="py-1 pr-3 whitespace-nowrap">
                    {pragueClock(new Date(row.startMs))}
                    {row.started ? " ✓" : ""}
                  </td>
                  {route.map((code) => {
                    const cell = row.cells[code];
                    return (
                      <td
                        key={code}
                        className={
                          cell === "hole"
                            ? "bg-red-500/30 py-1 pr-3 font-semibold text-red-700 dark:text-red-300"
                            : "py-1 pr-3"
                        }
                      >
                        {cell === "hole" ? t("auditHole") : cell ? formatRaceTime(cell.time) : "–"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const DUP_ERRORS = ["missing", "not-duplicate", "stale", "no-punch"] as const;

/** Nevyřešené duplicity (MD-70): šéf trati je rozhodne tlačítky ✗ a ✓. */
export async function CourseDuplicates({
  locale,
  rows,
  names,
  label,
  status,
  canWrite,
}: {
  locale: Locale;
  rows: DuplicateRow[];
  names: ReadonlyMap<number, string>;
  label: (code: string) => string;
  status: { dup?: string; bib?: string; dupError?: string };
  canWrite: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "CourseAdmin" });
  const errorKey = DUP_ERRORS.find((key) => key === status.dupError);
  const bib = status.bib && /^\d{1,3}$/.test(status.bib) ? Number(status.bib) : null;

  return (
    <section
      className={rows.length > 0 ? "grid gap-4 border-2 border-amber-500 bg-amber-500/10 p-5" : box}
      data-testid="course-duplicates"
    >
      <div>
        <h2 className="font-display text-xl font-semibold">
          {t("dupsTitle", { count: rows.length })}
        </h2>
        <p className="mt-1 text-sm text-race-muted">{t("dupsIntro")}</p>
      </div>
      {errorKey ? (
        <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t(`dupError.${errorKey}`)}
        </p>
      ) : null}
      {status.dup === "dropped" && bib !== null ? (
        <p className="text-sm font-semibold text-race-accent">{t("dupDroppedMsg", { bib })}</p>
      ) : null}
      {status.dup === "taken" && bib !== null ? (
        <p className="text-sm font-semibold text-race-accent">{t("dupTakenMsg", { bib })}</p>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-sm text-race-muted">{t("dupsNone")}</p>
      ) : (
        <ul className="grid gap-3">
          {rows.map((row) => (
            <li
              key={row.entryKey}
              className="flex flex-wrap items-center gap-2 border border-race-line/60 bg-race-surface/60 p-3"
            >
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">
                  {row.bib} {names.get(row.bib) || t("unknownName")} · {label(row.split)}
                </p>
                <p className="text-race-muted">
                  {row.existingTime !== null
                    ? t("dupsExisting", { time: formatRaceTime(row.existingTime) })
                    : ""}
                  {row.existingTime !== null && row.time !== null ? " · " : ""}
                  {row.time !== null ? t("dupsNew", { time: formatRaceTime(row.time) }) : ""}
                  {row.punchedAt ? ` · ${pragueClock(row.punchedAt)}` : ""}
                </p>
              </div>
              <form action={resolveDuplicateAction} className="flex gap-2">
                <input type="hidden" name="entry" value={row.entryKey} />
                <input type="hidden" name="decision" value="drop" />
                <Button
                  type="submit"
                  variant="outline"
                  disabled={!canWrite}
                  aria-label={t("dupDropAria", { bib: row.bib })}
                  data-testid="course-dup-drop"
                >
                  ✗
                </Button>
              </form>
              <form action={resolveDuplicateAction} className="flex gap-2">
                <input type="hidden" name="entry" value={row.entryKey} />
                <input type="hidden" name="decision" value="take" />
                <Button
                  type="submit"
                  disabled={!canWrite}
                  aria-label={t("dupTakeAria", { bib: row.bib })}
                  data-testid="course-dup-take"
                >
                  ✓
                </Button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
