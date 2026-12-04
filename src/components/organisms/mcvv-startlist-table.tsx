import { ClubLink, RunnerNameLink } from "@/components/molecules";
import { shortBirthYear } from "@/lib/format/birth-year";
import { startSeriesForBib, type StartModel } from "@/lib/race/start-time";
import type { PublicStartRow } from "@/lib/race/startlist-load";

/**
 * Same mobile pattern as the results tables: below sm the club and category columns become a
 * 2nd line under the name, start time / bib / birth year shrink to their content.
 */
const cx = {
  time: "w-[1%] whitespace-nowrap py-1.5 pl-2.5 pr-1.5 sm:w-auto sm:px-4 sm:py-2",
  bib: "w-[1%] whitespace-nowrap px-1.5 py-1.5 text-right sm:w-auto sm:px-4 sm:py-2",
  name: "px-1.5 py-1.5 leading-tight [overflow-wrap:anywhere] sm:px-4 sm:py-2 sm:leading-normal sm:[overflow-wrap:normal]",
  birth: "w-[1%] whitespace-nowrap py-1.5 pl-1.5 pr-2.5 sm:w-auto sm:px-4 sm:py-2",
  desktop: "hidden px-4 py-2 sm:table-cell",
} as const;

export type StartListTableCopy = {
  colTime: string;
  colBib: string;
  colName: string;
  colBirth: string;
  colBirthShort: string;
  colClub: string;
  colCategory: string;
};

/**
 * Veřejná startovní listina (tabulka). Název klubu vede na startovku klubu
 * (`/startovka/klub/[slug]`, stejně jako u přihlášených závodníků); na samotné
 * stránce klubu (`showClub={false}`) se sloupec klubu nezobrazuje.
 */
export function McvvStartListTable({
  rows,
  model,
  nationalities,
  copy,
  showClub = true,
}: {
  rows: readonly PublicStartRow[];
  model: StartModel;
  nationalities: ReadonlyMap<string, string>;
  copy: StartListTableCopy;
  showClub?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm" data-testid="startlist-table">
        <thead>
          <tr className="border-b border-race-line/40 bg-race-forest/50 text-xs font-semibold uppercase tracking-wider text-race-dim">
            <th className={cx.time}>{copy.colTime}</th>
            <th className={cx.bib}>{copy.colBib}</th>
            <th className={cx.name}>{copy.colName}</th>
            <th className={cx.birth}>
              <span className="hidden sm:inline">{copy.colBirth}</span>
              <span className="sm:hidden">{copy.colBirthShort}</span>
            </th>
            {showClub ? <th className={cx.desktop}>{copy.colClub}</th> : null}
            <th className={cx.desktop}>{copy.colCategory}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-race-line/30">
          {rows.map((row) => (
            <tr key={row.runnerId} className="hover:bg-race-forest/30">
              <td
                className={`${cx.time} font-display font-semibold tabular-nums text-foreground dark:text-white`}
              >
                {row.time}
              </td>
              <td
                className={`${cx.bib} font-mono text-xs font-semibold ${startSeriesForBib(model, row.bib) === 2 ? "text-foreground dark:text-white" : "text-race-dim"}`}
              >
                {row.bib}
              </td>
              <td className={`${cx.name} font-semibold`}>
                <RunnerNameLink
                  id={row.runnerId}
                  name={row.name}
                  nationality={nationalities.get(row.runnerId)}
                />
                <span className="mt-px block text-xs leading-[1.3] font-normal text-race-muted sm:hidden">
                  {showClub ? <ClubLink id={row.clubId} name={row.club} to="startlist" /> : null}
                  {showClub && row.categoryName ? " · " : null}
                  {row.categoryName}
                </span>
              </td>
              <td className={`${cx.birth} text-xs text-race-muted`}>
                <span className="hidden sm:inline">{row.birthYear}</span>
                <span className="sm:hidden">{shortBirthYear(row.birthYear)}</span>
              </td>
              {showClub ? (
                <td className={`${cx.desktop} text-race-muted`}>
                  <ClubLink id={row.clubId} name={row.club} to="startlist" />
                </td>
              ) : null}
              <td className={`${cx.desktop} text-xs text-race-muted`}>{row.categoryName}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
