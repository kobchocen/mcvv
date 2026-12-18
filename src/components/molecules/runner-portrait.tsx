"use client";

import { useState } from "react";

export type RunnerPortraitProps = {
  id: string;
  name: string;
  version?: string | null;
};

export function RunnerPortrait({ id, name, version }: RunnerPortraitProps) {
  const [hidden, setHidden] = useState(false);
  if (hidden) {
    return null;
  }

  const src = version
    ? `/api/bezec-foto?id=${encodeURIComponent(id)}&v=${encodeURIComponent(version)}`
    : `/api/bezec-foto?id=${encodeURIComponent(id)}`;

  return (
    // Native img: blob is served by /api/bezec-foto, never loaded in RSC.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={name}
      width={180}
      height={180}
      onError={() => setHidden(true)}
      className="h-[180px] w-[180px] shrink-0 border border-race-line/55 bg-race-forest object-cover"
    />
  );
}
