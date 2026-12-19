import type { ReactNode } from "react";

import { RunnerPhotoGrid } from "@/components/molecules";
import type { Duel } from "@/lib/duel/core";
import type { ScorePoint } from "@/lib/duel/extras";

import { DUEL_COLOR, DuelSection, DuelSwatch } from "./mcvv-duel-page";

const CARD = "border border-race-line/55 bg-race-surface";
const LABEL = "text-xs font-semibold uppercase tracking-wide text-race-dim";

function ScoreChart({ points }: Readonly<{ points: ScorePoint[] }>) {
  const W = 600;
  const H = 120;
  const pl = 28;
  const pr = 10;
  const pt = 8;
  const pb = 22;
  const max = Math.max(1, ...points.map((p) => Math.max(p.a, p.b)));
  const X = (i: number) => pl + (i / Math.max(1, points.length - 1)) * (W - pl - pr);
  const Y = (v: number) => pt + (1 - v / max) * (H - pt - pb);
  const line = (side: "a" | "b") =>
    points.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(p[side]).toFixed(1)}`).join("");
  const first = points[0]?.year;
  const last = points.at(-1)?.year;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="block" role="img">
      <g className="text-foreground" fill="currentColor" fillOpacity={0.6} fontSize={11}>
        <text x={pl - 6} y={Y(max) + 4} textAnchor="end">
          {max}
        </text>
        <text x={pl - 6} y={Y(0) + 4} textAnchor="end">
          0
        </text>
        <text x={X(0)} y={H - 6} textAnchor="start">
          {first}
        </text>
        <text x={X(points.length - 1)} y={H - 6} textAnchor="end">
          {last}
        </text>
      </g>
      <line
        className="text-foreground"
        x1={pl}
        x2={W - pr}
        y1={Y(0)}
        y2={Y(0)}
        stroke="currentColor"
        strokeOpacity={0.15}
      />
      {(["a", "b"] as const).map((side) => (
        <path
          key={side}
          className={DUEL_COLOR[side]}
          d={line(side)}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
        />
      ))}
    </svg>
  );
}

/** Z1–Z3 – série výher, průměrný rozdíl a vývoj skóre. */
export function DuelTrend({
  title,
  streakLabel,
  streakA,
  streakB,
  current,
  average,
  evolutionLabel,
  points,
  leadChanges,
}: Readonly<{
  title: string;
  streakLabel: string;
  streakA: string;
  streakB: string;
  current: string | null;
  average: string | null;
  evolutionLabel: string;
  points: ScorePoint[];
  leadChanges: string;
}>) {
  return (
    <DuelSection id="z-trend" title={title}>
      <div className={`${CARD} grid gap-5 p-4 sm:grid-cols-2 sm:p-6`}>
        <div>
          <div className={LABEL}>{streakLabel}</div>
          <div className="mt-2 flex flex-col gap-1 font-display text-lg font-semibold">
            <span className={`inline-flex items-center gap-2 ${DUEL_COLOR.a}`}>
              <DuelSwatch side="a" />
              {streakA}
            </span>
            <span className={`inline-flex items-center gap-2 ${DUEL_COLOR.b}`}>
              <DuelSwatch side="b" />
              {streakB}
            </span>
          </div>
          {current ? <p className="mt-3 text-sm text-race-muted">{current}</p> : null}
          {average ? <p className="mt-1 text-sm text-race-muted">{average}</p> : null}
        </div>
        <div>
          <div className={LABEL}>{evolutionLabel}</div>
          <div className="mt-2">
            <ScoreChart points={points} />
          </div>
          <p className="mt-1 text-xs text-race-dim">{leadChanges}</p>
        </div>
      </div>
    </DuelSection>
  );
}

/** Z5 – kluby obou běžců a společné ročníky ve stejném klubu. */
export function DuelClubs({
  title,
  duel,
  clubs,
  sameClub,
}: Readonly<{
  title: string;
  duel: Duel;
  clubs: Record<"a" | "b", ReactNode[]>;
  sameClub: string;
}>) {
  return (
    <DuelSection id="z-clubs" title={title}>
      <div className={`${CARD} p-4 sm:p-6`}>
        <div className="grid gap-4 sm:grid-cols-2">
          {(["a", "b"] as const).map((side) => (
            <div key={side}>
              <div className={`flex items-center gap-1.5 ${LABEL}`}>
                <DuelSwatch side={side} />
                {duel[side].name}
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {clubs[side].map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm text-race-muted">{sameClub}</p>
      </div>
    </DuelSection>
  );
}

/** Z6 – štítek „Souboj generací“ u bloku stejného věku. */
export function GenerationBadge({ label }: Readonly<{ label: string }>) {
  return (
    <span className="inline-block bg-race-accent px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white">
      {label}
    </span>
  );
}

/** S7 – společné fotky ve stejné mřížce jako na profilu. */
export function DuelPhotos({
  title,
  photos,
  name,
  labels,
}: Readonly<{
  title: string;
  photos: { id: number; year: number; caption: string }[];
  name: string;
  labels: { loadMore: string; close: string; previous: string; next: string };
}>) {
  if (photos.length === 0) return null;
  return (
    <DuelSection id="s7" title={title}>
      <RunnerPhotoGrid
        photos={photos}
        name={name}
        loadMoreLabel={labels.loadMore}
        closeLabel={labels.close}
        previousLabel={labels.previous}
        nextLabel={labels.next}
      />
    </DuelSection>
  );
}
