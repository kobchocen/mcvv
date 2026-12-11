import { AutoSubmitSelect } from "@/components/molecules/auto-submit-select";
import type { PhotoFilterOption } from "@/lib/photos/queries";

type GalleryFilterBarProps = Readonly<{
  /** Form target, e.g. `/cs/fotogalerie` (the permalink page also uses this bar). */
  action: string;
  year: number | null;
  runnerId?: string;
  categories: readonly PhotoFilterOption[];
  clubs: readonly PhotoFilterOption[];
  categoryId?: string;
  clubId?: string;
  labels: {
    category: string;
    club: string;
    all: string;
    apply: string;
  };
}>;

const selectClass =
  "max-w-[16rem] cursor-pointer bg-transparent py-1.5 pr-1 text-sm font-semibold text-foreground focus:outline-none";
const optionClass = "bg-race-surface text-foreground";

function Filter({
  name,
  label,
  allLabel,
  options,
  value,
}: {
  name: string;
  label: string;
  allLabel: string;
  options: readonly PhotoFilterOption[];
  value?: string;
}) {
  return (
    <label className="flex min-w-0 items-center gap-2 border border-race-line/60 bg-race-surface px-3 text-sm focus-within:border-race-accent">
      <span className="text-race-muted">{label}:</span>
      <AutoSubmitSelect name={name} defaultValue={value ?? ""} className={selectClass}>
        <option value="" className={optionClass}>
          {allLabel}
        </option>
        {options.map((option) => (
          <option key={option.id} value={option.id} className={optionClass}>
            {option.name} ({option.count})
          </option>
        ))}
      </AutoSubmitSelect>
    </label>
  );
}

/**
 * Category and club filter of the gallery: a plain GET form (works without JavaScript, the
 * selects submit it on change). The year and runner stay in the query as hidden fields.
 */
export function GalleryFilterBar({
  action,
  year,
  runnerId,
  categories,
  clubs,
  categoryId,
  clubId,
  labels,
}: GalleryFilterBarProps) {
  return (
    <form method="get" action={action} className="flex flex-wrap items-center gap-2.5">
      {year ? <input type="hidden" name="year" value={year} /> : null}
      {runnerId ? <input type="hidden" name="bezec" value={runnerId} /> : null}
      <Filter
        name="kategorie"
        label={labels.category}
        allLabel={labels.all}
        options={categories}
        value={categoryId}
      />
      <Filter
        name="klub"
        label={labels.club}
        allLabel={labels.all}
        options={clubs}
        value={clubId}
      />
      <noscript>
        <button
          type="submit"
          className="border border-race-line/60 bg-race-surface px-3 py-1.5 text-sm font-semibold"
        >
          {labels.apply}
        </button>
      </noscript>
    </form>
  );
}
