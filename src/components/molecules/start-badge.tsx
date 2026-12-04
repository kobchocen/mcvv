import { cn } from "@/lib/utils";

/**
 * Zvýrazněný štítek „č. 42 · Start 10:15:00“ pro Moje přihlášky (startovní číslo a čas
 * zveřejněné startovky). Akcentová oranžová, v dark režimu sytější pozadí; čísla s pevnou
 * šířkou číslic, na úzkém displeji se zalomí na dva řádky.
 */
export function StartBadge({
  bibText,
  timeText,
  className,
}: {
  /** Přeložené „č. 42“. */
  bibText: string;
  /** Přeložené „Start 10:15:00“. */
  timeText: string;
  className?: string;
}) {
  return (
    <span
      data-testid="start-badge"
      className={cn(
        "inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-[10px] border border-race-accent-solid/45 bg-race-accent/12 px-2.5 py-1 text-sm font-bold tabular-nums text-race-accent-solid dark:border-race-accent-solid/50 dark:bg-race-accent-solid/25 dark:text-orange-100",
        className,
      )}
    >
      <span data-testid="start-badge-bib">{bibText}</span>
      <span aria-hidden="true" className="opacity-50">
        ·
      </span>
      <span data-testid="start-badge-time">{timeText}</span>
    </span>
  );
}
