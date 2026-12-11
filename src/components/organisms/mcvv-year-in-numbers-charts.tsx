import type { ReactNode } from "react";

import { Link } from "@/i18n/routing";
import {
  AGE_BAND_LAST,
  AGE_BAND_SIZE,
  AGE_GROUP_MIN_RUNNERS,
  HISTOGRAM_END,
  HISTOGRAM_STEP,
  type YearInNumbers,
  type YearNumbers,
} from "@/lib/stats/year-in-numbers";
import { formatRaceTime } from "@/lib/utils";

type Translate = (key: string, values?: Record<string, string | number>) => string;
type Sex = "M" | "F";

export type McvvYearChartsProps = {
  numbers: YearNumbers;
  series: YearInNumbers["series"];
  t: Translate;
  intl: string;
  /** Počet veřejných fotek ročníku (0 = žádné, např. před rokem 1997). */
  photoCount: number;
};

/** Barvy: muži oranžová (značka), ženy modrá; obě mají kontrast v light i dark. */
const MEN = "bg-race-accent-solid";
const WOMEN = "bg-sky-500 dark:bg-sky-400";
const MEN_FILL = "fill-race-accent-solid";
const WOMEN_FILL = "fill-sky-500 dark:fill-sky-400";

function Card({
  title,
  note,
  children,
  className,
}: {
  title: string;
  note?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <article
      className={`min-w-0 rounded-xl border border-race-line/50 bg-race-surface p-3 sm:p-4 ${className ?? ""}`}
    >
      <h4 className="text-[11px] font-bold uppercase tracking-[0.12em] text-race-accent">
        {title}
      </h4>
      {note ? <p className="mt-0.5 text-[11px] text-race-muted sm:text-xs">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </article>
  );
}

function Legend({ t }: { t: Translate }) {
  return (
    <div className="mb-2 flex gap-3 text-xs text-race-muted">
      <span className="inline-flex items-center gap-1.5">
        <span className={`size-2.5 rounded-sm ${MEN}`} />
        {t("legendMen")}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className={`size-2.5 rounded-sm ${WOMEN}`} />
        {t("legendWomen")}
      </span>
    </div>
  );
}

function bandLabel(from: number, t: Translate): string {
  return from >= AGE_BAND_LAST
    ? t("ageBandLast", { from })
    : t("ageBand", { from, to: from + AGE_BAND_SIZE - 1 });
}

/** G1 Histogram časů: dvojice sloupců (muži, ženy) po 2 minutách, poslední sloupec 60+. */
function Histogram({ y, t }: { y: YearNumbers; t: Translate }) {
  const bins = y.charts.histogram;
  const max = Math.max(1, ...bins.flatMap((bin) => [bin.bySex.M, bin.bySex.F]));
  const W = 600;
  const H = 150;
  const slot = W / bins.length;
  const bar = slot * 0.4;
  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H + 22}`}
        className="w-full"
        role="img"
        aria-label={t("chartHistogram")}
      >
        {bins.map((bin, i) => {
          const x = i * slot;
          const label =
            bin.from === HISTOGRAM_END
              ? t("over60")
              : `${bin.from / 60}–${(bin.from + HISTOGRAM_STEP) / 60}`;
          return (
            <g key={bin.from}>
              <title>{`${label} min · ${t("legendMen")} ${bin.bySex.M} · ${t("legendWomen")} ${bin.bySex.F}`}</title>
              <rect
                x={x + slot * 0.08}
                y={H - (bin.bySex.M / max) * H}
                width={bar}
                height={(bin.bySex.M / max) * H}
                className={MEN_FILL}
              />
              <rect
                x={x + slot * 0.08 + bar}
                y={H - (bin.bySex.F / max) * H}
                width={bar}
                height={(bin.bySex.F / max) * H}
                className={WOMEN_FILL}
              />
              {i % 3 === 0 || bin.from === HISTOGRAM_END ? (
                <text
                  x={x + slot / 2}
                  y={H + 14}
                  textAnchor="middle"
                  className="fill-race-muted text-[10px]"
                >
                  {bin.from === HISTOGRAM_END ? t("over60") : bin.from / 60}
                </text>
              ) : null}
            </g>
          );
        })}
        <line x1="0" x2={W} y1={H} y2={H} className="stroke-race-line" strokeWidth="1" />
      </svg>
      <p className="text-center text-[11px] text-race-muted">{t("minutes")}</p>
    </div>
  );
}

/** G2 Věková pyramida: muži vlevo, ženy vpravo. */
function Pyramid({ y, t }: { y: YearNumbers; t: Translate }) {
  const bands = y.charts.pyramid.filter((b) => b.bySex.M + b.bySex.F > 0);
  const max = Math.max(1, ...bands.flatMap((b) => [b.bySex.M, b.bySex.F]));
  return (
    <ul className="space-y-1">
      {bands.map((band) => (
        <li
          key={band.from}
          className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs"
          title={`${bandLabel(band.from, t)}: ${t("legendMen")} ${band.bySex.M} · ${t("legendWomen")} ${band.bySex.F}`}
        >
          <div className="flex items-center justify-end gap-1.5">
            <span className="tabular-nums text-race-muted">{band.bySex.M}</span>
            <span
              className={`h-3.5 rounded-l-sm ${MEN}`}
              style={{ width: `${(band.bySex.M / max) * 100}%`, minWidth: band.bySex.M ? 2 : 0 }}
            />
          </div>
          <span className="w-12 text-center font-semibold">{bandLabel(band.from, t)}</span>
          <div className="flex items-center gap-1.5">
            <span
              className={`h-3.5 rounded-r-sm ${WOMEN}`}
              style={{ width: `${(band.bySex.F / max) * 100}%`, minWidth: band.bySex.F ? 2 : 0 }}
            />
            <span className="tabular-nums text-race-muted">{band.bySex.F}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** G3 Účast a průměrný čas přes všechny ročníky; zvýrazněný je vybraný ročník. */
function SeriesChart({
  series,
  year,
  t,
  kind,
}: {
  series: YearInNumbers["series"];
  year: number;
  t: Translate;
  kind: "participants" | "average";
}) {
  const W = 600;
  const H = 110;
  const pad = 4;
  const values = series.map((p) => (kind === "participants" ? p.total : p.average));
  const min = kind === "participants" ? 0 : Math.min(...values) * 0.95;
  const max = Math.max(...values);
  const x = (i: number) => pad + (i / Math.max(1, series.length - 1)) * (W - 2 * pad);
  const yy = (v: number) => H - pad - ((v - min) / Math.max(1, max - min)) * (H - 2 * pad);
  const path = values
    .map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${yy(v).toFixed(1)}`)
    .join(" ");
  const current = series.findIndex((p) => p.year === year);
  return (
    <div>
      <p className="mb-1 text-xs font-semibold">
        {kind === "participants" ? t("seriesParticipants") : t("seriesAverage")}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H + 16}`}
        className="w-full"
        role="img"
        aria-label={t("chartSeries")}
      >
        <path d={path} fill="none" strokeWidth="2" className="stroke-race-accent-solid" />
        {series.map((p, i) => (
          <circle
            key={p.year}
            cx={x(i)}
            cy={yy(values[i])}
            r={i === current ? 5 : 2.5}
            className={
              i === current
                ? "fill-race-accent-solid stroke-race-surface"
                : "fill-race-accent-solid"
            }
            strokeWidth={i === current ? 2 : 0}
          >
            <title>{`${p.year}: ${kind === "participants" ? p.total : formatRaceTime(p.average)}`}</title>
          </circle>
        ))}
        {[0, Math.floor((series.length - 1) / 2), series.length - 1].map((i) => (
          <text
            key={i}
            x={x(i)}
            y={H + 12}
            textAnchor={i === 0 ? "start" : i === series.length - 1 ? "end" : "middle"}
            className="fill-race-muted text-[10px]"
          >
            {series[i]?.year}
          </text>
        ))}
      </svg>
    </div>
  );
}

/** G4 Největší kluby: vodorovné sloupce, muži a ženy v jednom sloupci. */
function TopClubs({ y }: { y: YearNumbers }) {
  const clubs = y.charts.topClubs;
  const max = Math.max(1, ...clubs.map((c) => c.total));
  return (
    <ol className="space-y-1.5">
      {clubs.map((club) => (
        <li
          key={club.name}
          className="text-xs"
          title={`${club.name}: ${club.bySex.M} + ${club.bySex.F}`}
        >
          <div className="flex justify-between gap-2">
            {club.slug ? (
              <Link
                href={{ pathname: "/kluby/[slug]", params: { slug: club.slug } }}
                className="truncate font-medium text-race-accent hover:underline"
              >
                {club.name}
              </Link>
            ) : (
              <span className="truncate font-medium">{club.name}</span>
            )}
            <b className="tabular-nums">{club.total}</b>
          </div>
          <div
            className="mt-0.5 flex h-2.5 overflow-hidden rounded-sm bg-race-forest"
            style={{ width: `${(club.total / max) * 100}%` }}
          >
            <span className={MEN} style={{ width: `${(club.bySex.M / club.total) * 100}%` }} />
            <span className={WOMEN} style={{ width: `${(club.bySex.F / club.total) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** G5 Nováčci, běžci z loňska a návraty po pauze (muži a ženy zvlášť). */
function Returning({ y, t }: { y: YearNumbers; t: Translate }) {
  const parts = [
    { key: "newcomers", label: t("returnNewcomers"), tone: "bg-race-accent-solid" },
    { key: "previousYear", label: t("returnLast"), tone: "bg-race-muted" },
    { key: "comeback", label: t("returnComeback"), tone: "bg-amber-400" },
  ] as const;
  return (
    <div className="space-y-3">
      {(["M", "F"] as Sex[]).map((sex) => {
        const r = y.charts.returning[sex];
        const total = r.newcomers + r.previousYear + r.comeback;
        return (
          <div key={sex}>
            <p className="mb-1 flex justify-between text-xs font-semibold">
              <span>{sex === "M" ? t("legendMen") : t("legendWomen")}</span>
              <span className="tabular-nums text-race-muted">{total}</span>
            </p>
            <div className="flex h-4 overflow-hidden rounded-sm bg-race-forest">
              {parts.map((p) => (
                <span
                  key={p.key}
                  className={p.tone}
                  style={{ width: `${total ? (r[p.key] / total) * 100 : 0}%` }}
                  title={`${p.label}: ${r[p.key]}`}
                />
              ))}
            </div>
          </div>
        );
      })}
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-race-muted">
        {parts.map((p) => (
          <li key={p.key} className="inline-flex items-center gap-1.5">
            <span className={`size-2.5 rounded-sm ${p.tone}`} />
            {p.label} ({y.charts.returning.M[p.key] + y.charts.returning.F[p.key]})
          </li>
        ))}
      </ul>
    </div>
  );
}

/** G7 Průměrný čas věkových pásem; pásma s méně než 5 běžci se vynechají. */
function AgeGroups({ y, t }: { y: YearNumbers; t: Translate }) {
  const rows = y.charts.ageGroups;
  const bands = [...new Set([...rows.M, ...rows.F].map((g) => g.from))].sort((a, b) => a - b);
  const all = [...rows.M, ...rows.F].map((g) => g.average).filter((v): v is number => v !== null);
  const max = Math.max(1, ...all);
  const skipped = [...rows.M, ...rows.F].some((g) => g.average === null);
  const find = (sex: Sex, from: number) => rows[sex].find((g) => g.from === from);
  return (
    <div>
      <ul className="space-y-1.5">
        {bands.map((from) => {
          if (!(["M", "F"] as Sex[]).some((s) => find(s, from)?.average != null)) return null;
          return (
            <li key={from} className="text-xs">
              <p className="font-semibold">{bandLabel(from, t)}</p>
              {(["M", "F"] as Sex[]).map((sex) => {
                const g = find(sex, from);
                if (!g || g.average === null) return null;
                return (
                  <div key={sex} className="mt-0.5 flex items-center gap-2" title={`${g.count}×`}>
                    <span
                      className={`h-2.5 rounded-sm ${sex === "M" ? MEN : WOMEN}`}
                      style={{ width: `${(g.average / max) * 70}%` }}
                    />
                    <span className="tabular-nums text-race-muted">
                      {formatRaceTime(g.average)}
                    </span>
                  </div>
                );
              })}
            </li>
          );
        })}
      </ul>
      {skipped ? (
        <p className="mt-2 text-[11px] text-race-muted">
          {t("ageGroupsNote", { min: AGE_GROUP_MIN_RUNNERS })}
        </p>
      ) : null}
    </div>
  );
}

/** G8 Odstupy mezi místy: prvních 10 mužů a žen, délka sloupce = ztráta na vítěze. */
function Gaps({ y, t }: { y: YearNumbers; t: Translate }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {(["M", "F"] as Sex[]).map((sex) => {
        const rows = y.charts.gaps[sex];
        const max = Math.max(1, ...rows.map((r) => r.behindWinner));
        return (
          <div key={sex}>
            <p className="mb-1 text-xs font-semibold">
              {sex === "M" ? t("legendMen") : t("legendWomen")}
            </p>
            <ol className="space-y-1">
              {rows.map((row) => (
                <li key={row.runnerId} className="text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="truncate">
                      <span className="inline-block w-5 text-race-dim">{row.place}.</span>
                      {row.name}
                    </span>
                    <span className="shrink-0 tabular-nums text-race-muted">
                      {formatRaceTime(row.time)}
                      {row.behindPrevious > 0 ? ` · +${row.behindPrevious} s` : ""}
                    </span>
                  </div>
                  <div
                    className={`mt-0.5 h-1.5 rounded-sm ${sex === "M" ? MEN : WOMEN}`}
                    style={{ width: `${Math.max(2, (row.behindWinner / max) * 100)}%` }}
                    title={`+${row.behindWinner} s`}
                  />
                </li>
              ))}
            </ol>
          </div>
        );
      })}
    </div>
  );
}

/** Grafy G1–G5, G7–G9 pod dlaždicemi „Ročníku v číslech“. */
export function McvvYearInNumbersCharts({
  numbers: y,
  series,
  t,
  intl,
  photoCount,
}: McvvYearChartsProps) {
  const number = (v: number) => new Intl.NumberFormat(intl).format(v);
  return (
    <div className="mt-2.5 grid gap-2.5 md:grid-cols-2">
      <Card title={t("chartHistogram")} note={t("chartHistogramNote")}>
        <Legend t={t} />
        <Histogram y={y} t={t} />
      </Card>
      <Card title={t("chartPyramid")} note={t("chartPyramidNote")}>
        <Legend t={t} />
        <Pyramid y={y} t={t} />
      </Card>
      <Card title={t("chartSeries")} className="md:col-span-2">
        <div className="grid gap-4 md:grid-cols-2">
          <SeriesChart series={series} year={y.year} t={t} kind="participants" />
          <SeriesChart series={series} year={y.year} t={t} kind="average" />
        </div>
      </Card>
      <Card title={t("chartClubs")} note={t("chartClubsNote")}>
        <Legend t={t} />
        <TopClubs y={y} />
      </Card>
      <Card title={t("chartReturning")}>
        <Returning y={y} t={t} />
      </Card>
      <Card title={t("chartAgeGroups")} note={t("chartAgeGroupsNote")}>
        <Legend t={t} />
        <AgeGroups y={y} t={t} />
      </Card>
      <Card title={t("chartGaps")} note={t("chartGapsNote")}>
        <Gaps y={y} t={t} />
      </Card>
      {photoCount > 0 ? (
        <Card title={t("chartPhotos")} className="md:col-span-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-foreground dark:text-white">
              {t("photosCount", { count: photoCount, formatted: number(photoCount) })}
            </span>
            <Link
              href={`/fotogalerie?year=${y.year}` as never}
              className="text-sm font-semibold text-race-accent hover:underline"
            >
              {t("photosLink")} →
            </Link>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
