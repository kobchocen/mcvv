import type { ReactNode } from "react";

import { DuelLoadingLink } from "@/components/molecules/duel-loading";
import { DuelPicker } from "@/components/molecules/duel-picker";
import { DuelPortrait } from "@/components/molecules/duel-portrait";
import { PhotoShareButton } from "@/components/molecules/photo-share-button";
import { Link } from "@/i18n/routing";
import type { Duel, DuelSide, DuelSummary } from "@/lib/duel/core";
import { formatRaceTime } from "@/lib/utils";

import { DUEL_COLOR, DuelSection, DuelSwatch } from "./mcvv-duel-page";

const CARD = "border border-race-line/55 bg-race-surface";
const BORDER_TOP: Record<DuelSide, string> = {
  a: "border-t-race-accent",
  b: "border-t-blue-600 dark:border-t-blue-400",
};

export type DuelHeaderCard = {
  hasPhoto: boolean;
  photoVersion?: string | null;
  club: string | null;
  startsSpan: string;
};

export type DuelHeaderCopy = {
  eyebrow: string;
  vs: string;
  sideA: string;
  sideB: string;
  swap: string;
  changeOpponent: string;
  pickerPlaceholder: string;
  pickerEmpty: string;
  pickerHint: string;
  share: string;
  linkCopied: string;
  copyFailed: string;
  shareTitle: string;
};

function PersonCard({
  runner,
  side,
  label,
  card,
}: Readonly<{ runner: DuelSummary; side: DuelSide; label: string; card: DuelHeaderCard }>) {
  return (
    <div
      className={`${CARD} flex min-w-0 flex-1 items-center gap-3.5 border-t-4 p-3.5 sm:p-4.5 ${BORDER_TOP[side]}`}
      data-testid={`duel-card-${side}`}
    >
      <DuelPortrait
        id={runner.id}
        name={runner.name}
        hasPhoto={card.hasPhoto}
        version={card.photoVersion}
      />
      <div className="min-w-0">
        <div className={`text-xs font-semibold uppercase tracking-wide ${DUEL_COLOR[side]}`}>
          {label}
        </div>
        <Link
          href={{ pathname: "/bezec/[id]", params: { id: runner.id } }}
          className="font-display text-xl font-bold text-foreground hover:underline dark:text-white sm:text-2xl"
        >
          {runner.name}
        </Link>
        <div className="text-sm text-race-muted">
          * {runner.birthYear}
          {card.club ? ` · ${card.club}` : ""}
        </div>
        <div className="text-sm text-race-muted">{card.startsSpan}</div>
      </div>
    </div>
  );
}

/** S1 – hlavička dvojice: karty běžců, prohození stran, změna soupeře, sdílení. */
export function DuelHeader({
  duel,
  cards,
  copy,
  sharePath,
}: Readonly<{
  duel: Duel;
  cards: Record<DuelSide, DuelHeaderCard>;
  copy: DuelHeaderCopy;
  sharePath: string;
}>) {
  const { a, b } = duel;
  return (
    <header data-testid="duel-header">
      <div className="flex items-center gap-3">
        <span className="h-0.5 w-7 bg-race-accent" />
        <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-race-accent">
          {copy.eyebrow}
        </p>
      </div>
      <h1 className="mt-5 font-display text-3xl font-bold text-foreground dark:text-white sm:text-5xl">
        {a.name} <span className="font-semibold text-race-muted">{copy.vs}</span> {b.name}
      </h1>
      <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row">
        <PersonCard runner={a} side="a" label={copy.sideA} card={cards.a} />
        <div className="flex items-center justify-center gap-2 sm:flex-col">
          <span className="font-display text-2xl font-bold text-race-muted">VS</span>
          <DuelLoadingLink
            href={{ pathname: "/bezec/[id]/souboj/[id2]", params: { id: b.id, id2: a.id } }}
            className="whitespace-nowrap border border-race-line/70 px-2.5 py-1 text-xs font-semibold text-foreground hover:border-race-accent dark:text-white"
            data-testid="duel-swap"
          >
            {copy.swap}
          </DuelLoadingLink>
        </div>
        <PersonCard runner={b} side="b" label={copy.sideB} card={cards.b} />
      </div>
      <div className="mt-4 flex flex-wrap items-start gap-2.5">
        <DuelPicker
          runnerId={a.id}
          buttonLabel={copy.changeOpponent}
          placeholder={copy.pickerPlaceholder}
          emptyLabel={copy.pickerEmpty}
          hint={copy.pickerHint}
        />
        <PhotoShareButton
          url={sharePath}
          title={copy.shareTitle}
          label={copy.share}
          copiedLabel={copy.linkCopied}
          failedLabel={copy.copyFailed}
        />
      </div>
    </header>
  );
}

type ChartSize = { w: number; h: number; dot: number; mark: number; yearStep: number };
const DESKTOP: ChartSize = { w: 896, h: 320, dot: 3.5, mark: 5, yearStep: 3 };
const MOBILE: ChartSize = { w: 358, h: 240, dot: 2.5, mark: 3, yearStep: 5 };

function ChartSvg({ duel, size }: Readonly<{ duel: Duel; size: ChartSize }>) {
  const { w: W, h: H } = size;
  const pl = 44;
  const pr = 20;
  const pt = 14;
  const pb = 30;
  const rows = duel.rows;
  const years = rows.map((row) => row.year);
  const y0 = Math.min(...years);
  const y1 = Math.max(...years);
  const times = rows.flatMap((row) => [row.a?.time, row.b?.time]).filter((t) => t != null);
  const t0 = Math.floor(Math.min(...times) / 120) * 120;
  const t1 = Math.max(t0 + 120, Math.ceil(Math.max(...times) / 120) * 120);
  const X = (year: number) => pl + ((year - y0) / Math.max(1, y1 - y0)) * (W - pl - pr);
  const Y = (time: number) => pt + ((time - t0) / (t1 - t0)) * (H - pt - pb);
  const path = (side: DuelSide) => {
    let d = "";
    let pen = false;
    for (const row of rows) {
      const entry = row[side];
      if (!entry) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${X(row.year).toFixed(1)},${Y(entry.time).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  const tStep = t1 - t0 > 600 ? 240 : 120;
  const ticks: number[] = [];
  for (let t = t0; t <= t1; t += tStep) ticks.push(t);
  const yearTicks = years.filter((year) => (year - y0) % size.yearStep === 0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="block" role="img">
      <g className="text-foreground">
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={pl}
              x2={W - pr}
              y1={Y(t)}
              y2={Y(t)}
              stroke="currentColor"
              strokeOpacity={0.12}
            />
            <text
              x={pl - 6}
              y={Y(t) + 4}
              textAnchor="end"
              fontSize={11}
              fill="currentColor"
              fillOpacity={0.6}
            >
              {formatRaceTime(t)}
            </text>
          </g>
        ))}
        {yearTicks.map((year) => (
          <text
            key={year}
            x={X(year)}
            y={H - 8}
            textAnchor="middle"
            fontSize={11}
            fill="currentColor"
            fillOpacity={0.6}
          >
            {year}
          </text>
        ))}
      </g>
      {rows.map((row) =>
        row.a && row.b && row.diff !== null && row.diff !== 0 ? (
          <line
            key={row.year}
            className={DUEL_COLOR[row.diff < 0 ? "a" : "b"]}
            x1={X(row.year)}
            x2={X(row.year)}
            y1={Math.min(Y(row.a.time), Y(row.b.time))}
            y2={Math.max(Y(row.a.time), Y(row.b.time))}
            stroke="currentColor"
            strokeOpacity={0.35}
            strokeWidth={size.mark}
          />
        ) : null,
      )}
      {(["a", "b"] as const).map((side) => (
        <g key={side} className={DUEL_COLOR[side]}>
          <path d={path(side)} fill="none" stroke="currentColor" strokeWidth={2.5} />
          {rows.map((row) => {
            const entry = row[side];
            return entry ? (
              <circle
                key={row.year}
                cx={X(row.year)}
                cy={Y(entry.time)}
                r={size.dot}
                fill="currentColor"
              />
            ) : null;
          })}
        </g>
      ))}
    </svg>
  );
}

/** S4 – časy obou běžců rok po roku (osa času dolů = výš je rychleji). */
export function DuelChart({
  duel,
  title,
  marks,
  note,
}: Readonly<{ duel: Duel; title: string; marks: string; note: string }>) {
  return (
    <DuelSection id="s4" title={title}>
      <div className={`${CARD} p-2 sm:p-4`}>
        <div className="mb-1.5 ml-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {(["a", "b"] as const).map((side) => (
            <span key={side} className="inline-flex items-center gap-1.5">
              <DuelSwatch side={side} />
              {duel[side].name}
            </span>
          ))}
          {duel.common.length > 0 ? <span className="text-race-muted">{marks}</span> : null}
        </div>
        <div className="hidden sm:block">
          <ChartSvg duel={duel} size={DESKTOP} />
        </div>
        <div className="sm:hidden">
          <ChartSvg duel={duel} size={MOBILE} />
        </div>
        <p className="mt-1 ml-1.5 text-xs text-race-dim">{note}</p>
      </div>
    </DuelSection>
  );
}

/** S8 – odkazy na profily obou běžců. */
export function DuelProfileLinks({
  duel,
  label,
}: Readonly<{ duel: Duel; label: (name: string) => ReactNode }>) {
  return (
    <nav className="mt-12 flex flex-wrap gap-x-6 gap-y-2 text-sm" data-testid="duel-profiles">
      {(["a", "b"] as const).map((side) => (
        <Link
          key={side}
          href={{ pathname: "/bezec/[id]", params: { id: duel[side].id } }}
          className={`font-semibold hover:underline ${DUEL_COLOR[side]}`}
        >
          → {label(duel[side].name)}
        </Link>
      ))}
    </nav>
  );
}
