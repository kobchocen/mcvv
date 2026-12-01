/**
 * Datová vrstva IG karty s oficiálním výsledkem (bez kreslení PNG).
 * Pořadí mužů a žen je vždy oddělené.
 */
import type { ResultRanks } from "@/lib/runner/ranks";

export const IG_CARD_FORMATS = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
} as const;

export type IgCardFormat = keyof typeof IG_CARD_FORMATS;

export const DEFAULT_IG_CARD_FORMAT: IgCardFormat = "story";

export type IgCardData = {
  year: number;
  runnerId: string;
  name: string;
  time: number;
  categoryName: string;
  ranks: ResultRanks;
  isNewPersonalBest: boolean;
  photoDataUrl: string | null;
};

export function parseIgCardFormat(value: string | null | undefined): IgCardFormat {
  return value === "post" ? "post" : DEFAULT_IG_CARD_FORMAT;
}

export function parseIgCardYear(value: string | null | undefined): number | null {
  const year = Number.parseInt(value ?? "", 10);
  return Number.isInteger(year) && year >= 1993 && year <= 9999 ? year : null;
}

export function igCardPath(
  runnerId: string,
  year: number,
  format: IgCardFormat = DEFAULT_IG_CARD_FORMAT,
): string {
  const query = new URLSearchParams({ rok: String(year) });
  if (format !== DEFAULT_IG_CARD_FORMAT) query.set("format", format);
  return `/api/bezec/${encodeURIComponent(runnerId)}/ig-karta?${query.toString()}`;
}

export function igCardFileName(
  input: { year: number; runnerId: string },
  format: IgCardFormat,
): string {
  return `mcvv-${input.year}-${input.runnerId}-${format}.png`;
}

export function igCardIsNewPersonalBest(kind: "debut" | "new_pb" | "tied" | "slower"): boolean {
  return kind === "new_pb";
}
