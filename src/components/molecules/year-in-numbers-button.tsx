import { cn } from "@/lib/utils";

/** Kotva sbalené sekce „Ročník v číslech“ v archivu výsledků. */
export const YEAR_IN_NUMBERS_ID = "rocnik-v-cislech";
/** Kotva těsně nad sekcí: odkaz „Sbalit“ na ni sekci zavře (přestane být :target). */
export const YEAR_IN_NUMBERS_CLOSE_ID = "rocnik-v-cislech-zavrit";

/**
 * Tlačítko v kartě ročníku: odkaz na kotvu sekce. Sekce se rozbalí čistým CSS (:target),
 * takže funguje bez JavaScriptu, na mobilu i při otevření odkazu s #rocnik-v-cislech.
 */
export function YearInNumbersButton({ label, className }: { label: string; className?: string }) {
  return (
    <a
      href={`#${YEAR_IN_NUMBERS_ID}`}
      className={cn(
        "inline-flex items-center rounded border border-race-accent/60 px-3 py-1 text-sm font-semibold text-race-accent transition hover:bg-race-accent/10",
        className,
      )}
    >
      {label}
    </a>
  );
}
