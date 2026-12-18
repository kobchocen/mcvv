"use client";

import { useState } from "react";

/** Portrét běžce v hlavičce souboje; bez fotky (nebo když se nenačte) iniciály. */
export function DuelPortrait({
  id,
  name,
  hasPhoto,
  version,
}: Readonly<{ id: string; name: string; hasPhoto: boolean; version?: string | null }>) {
  const [failed, setFailed] = useState(false);
  const size = "size-16 shrink-0 sm:size-24";
  if (hasPhoto && !failed) {
    const src = version
      ? `/api/bezec-foto?id=${encodeURIComponent(id)}&v=${encodeURIComponent(version)}`
      : `/api/bezec-foto?id=${encodeURIComponent(id)}`;
    return (
      // Native img: blob is served by /api/bezec-foto, never loaded in RSC.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name}
        width={96}
        height={96}
        onError={() => setFailed(true)}
        className={`${size} border border-race-line/55 bg-race-forest object-cover`}
      />
    );
  }
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("");
  return (
    <div
      aria-hidden="true"
      className={`${size} flex items-center justify-center bg-race-line/35 font-display text-2xl font-bold text-race-muted`}
    >
      {initials}
    </div>
  );
}
