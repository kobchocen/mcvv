/**
 * Pořadí na MCVV: muži a ženy se řadí vždy odděleně, nikdy do jednoho společného pořadí.
 * Stejný čas sdílí místo, další místo se přeskakuje (1, 1, 3).
 */
import { runnerSex } from "@/lib/stats/core";

export type OfficialResultRow = {
  runnerId: string;
  categoryId: string;
  time: number;
};

export type ResultRanks = {
  sex: "M" | "F";
  sexRank: number;
  sexCount: number;
  categoryRank: number;
  categoryCount: number;
};

export type PersonalBestComparison =
  | { kind: "debut" }
  | { kind: "new_pb"; previous: number }
  | { kind: "tied"; previous: number }
  | { kind: "slower"; previous: number; delta: number };

/** Soutěžní pořadí v již seřazeném seznamu (stejný čas = stejné místo). */
export function competitionRanks(times: readonly number[]): number[] {
  const ranks: number[] = [];
  let rank = 1;
  for (let i = 0; i < times.length; i += 1) {
    if (i > 0 && times[i] !== times[i - 1]) rank = i + 1;
    ranks.push(rank);
  }
  return ranks;
}

export function rankOfficialResults(rows: readonly OfficialResultRow[]): Map<string, ResultRanks> {
  const out = new Map<string, ResultRanks>();
  const bySex = new Map<"M" | "F", OfficialResultRow[]>();
  const byCategory = new Map<string, OfficialResultRow[]>();
  for (const row of rows) {
    const sex = runnerSex(row.runnerId);
    const sexList = bySex.get(sex) ?? [];
    sexList.push(row);
    bySex.set(sex, sexList);
    const catList = byCategory.get(row.categoryId) ?? [];
    catList.push(row);
    byCategory.set(row.categoryId, catList);
  }
  const assign = (
    groups: Map<string, OfficialResultRow[]>,
    write: (runnerId: string, rank: number, count: number, groupKey: string) => void,
  ) => {
    for (const [key, list] of groups) {
      const sorted = [...list].sort(
        (a, b) => a.time - b.time || a.runnerId.localeCompare(b.runnerId),
      );
      const ranks = competitionRanks(sorted.map((row) => row.time));
      for (let i = 0; i < sorted.length; i += 1) {
        write(sorted[i]!.runnerId, ranks[i]!, sorted.length, key);
      }
    }
  };
  assign(bySex, (runnerId, rank, count, sex) => {
    const current = out.get(runnerId) ?? {
      sex: sex as "M" | "F",
      sexRank: rank,
      sexCount: count,
      categoryRank: 0,
      categoryCount: 0,
    };
    current.sex = sex as "M" | "F";
    current.sexRank = rank;
    current.sexCount = count;
    out.set(runnerId, current);
  });
  assign(byCategory, (runnerId, rank, count) => {
    const current = out.get(runnerId);
    if (!current) return;
    current.categoryRank = rank;
    current.categoryCount = count;
  });
  return out;
}

export function comparePersonalBest(
  currentTime: number,
  previousBest: number | null,
): PersonalBestComparison {
  if (previousBest == null) return { kind: "debut" };
  if (currentTime < previousBest) return { kind: "new_pb", previous: previousBest };
  if (currentTime === previousBest) return { kind: "tied", previous: previousBest };
  return { kind: "slower", previous: previousBest, delta: currentTime - previousBest };
}

export function sexRankLabel(sex: "M" | "F"): string {
  return sex === "F" ? "mezi ženami" : "mezi muži";
}
