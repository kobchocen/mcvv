"use client";

import { useState } from "react";

import { Link } from "@/i18n/routing";
import { chipYears, photoYearCounts } from "@/lib/photos/club-years";
import { cn } from "@/lib/utils";

import { RunnerPhotoGrid } from "./runner-photo-grid";

export type ClubPhotoItem = { id: number; year: number };

export type ClubPhotoGridProps = {
  /** Newest edition first. */
  photos: ClubPhotoItem[];
  clubId: string;
  clubName: string;
  /** Years shown as chips before "older editions". */
  visibleYears?: number;
  labels: {
    all: string;
    olderYears: string;
    loadMore: string;
    galleryLink: string;
    close: string;
    previous: string;
    next: string;
  };
};

const chipClass = (active: boolean) =>
  cn(
    "border px-2.5 py-1.5 text-sm font-semibold",
    active
      ? "border-race-accent bg-race-accent-solid text-white"
      : "border-race-line/60 text-foreground hover:border-race-accent",
  );

/**
 * Photos on the club profile (like the runner profile's `RunnerPhotoGrid`): year chips with
 * counts filter the already loaded list; "all photos in the gallery" opens `/fotogalerie?klub=`.
 */
export function ClubPhotoGrid({
  photos,
  clubId,
  clubName,
  visibleYears = 8,
  labels,
}: ClubPhotoGridProps) {
  const [year, setYear] = useState<number | null>(null);
  const [showOlder, setShowOlder] = useState(false);

  const yearCounts = photoYearCounts(photos);
  const counts = new Map(yearCounts);
  const years = yearCounts.map(([y]) => y);
  const chips = chipYears(years, visibleYears, showOlder, year);

  const selected = year === null ? photos : photos.filter((photo) => photo.year === year);
  const galleryHref = `/fotogalerie?klub=${encodeURIComponent(clubId)}${year === null ? "" : `&year=${year}`}`;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setYear(null)}
          aria-pressed={year === null}
          className={chipClass(year === null)}
        >
          {labels.all} <span className="font-normal opacity-80">({photos.length})</span>
        </button>
        {chips.map((y) => (
          <button
            key={y}
            type="button"
            onClick={() => setYear(y)}
            aria-pressed={year === y}
            className={chipClass(year === y)}
          >
            {y} <span className="font-normal opacity-80">({counts.get(y)})</span>
          </button>
        ))}
        {years.length > visibleYears && !showOlder ? (
          <button
            type="button"
            onClick={() => setShowOlder(true)}
            aria-expanded={false}
            className="px-1 py-1.5 text-sm font-semibold underline underline-offset-2 hover:text-race-accent"
          >
            {labels.olderYears} ▾
          </button>
        ) : null}
      </div>
      {/* key: a new year starts again with the first page of photos. */}
      <RunnerPhotoGrid
        key={year ?? "all"}
        photos={selected.map((photo) => ({ ...photo, caption: "" }))}
        name={clubName}
        loadMoreLabel={labels.loadMore}
        closeLabel={labels.close}
        previousLabel={labels.previous}
        nextLabel={labels.next}
      />
      <p className="mt-4">
        <Link
          href={galleryHref as never}
          className="text-sm font-semibold text-race-accent hover:underline"
        >
          {labels.galleryLink} →
        </Link>
      </p>
    </>
  );
}
