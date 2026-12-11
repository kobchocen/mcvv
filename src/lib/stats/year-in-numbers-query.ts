import { unstable_cache } from "next/cache";

import { getClubIndex } from "@/lib/clubs/cached";
import { createClubResolver } from "@/lib/clubs/core";

import { STATS_CACHE_TAG } from "./overview-query";
import { loadAllResults } from "./queries";
import { computeYearInNumbers, type YearInNumbers } from "./year-in-numbers";

/**
 * „Ročník v číslech“ pro všechny ročníky, spočítané jednou za hodinu ze všech výsledků.
 * Tag „stats“ zneplatní import a opravy výsledků i slučování klubů. Fotky se sem nepočítají
 * (počty fotek ročníku čte stránka z getPhotoYearCounts s tagem „photos“).
 */
export const getYearInNumbers = unstable_cache(
  async (): Promise<YearInNumbers> => {
    const [results, index] = await Promise.all([loadAllResults(), getClubIndex()]);
    return computeYearInNumbers(results, createClubResolver(index));
  },
  ["year-in-numbers-v1"],
  { revalidate: 3600, tags: [STATS_CACHE_TAG] },
);
