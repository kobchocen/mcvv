import type { RangedSpecialKind } from "./special-start";
import type { GeneratorWarning, SpecApproxCause } from "./startlist-generator";

type WarningNames = {
  categoryName: (categoryId: string) => string;
  runnerName: (runnerId: string | undefined) => string;
  specialKind: (kind: RangedSpecialKind) => string;
  specialRange: (kind: RangedSpecialKind) => string;
};

export type StartListWarningCopy =
  | { key: "warnShortage"; values: { category: string; runners: number; slots: number } }
  | { key: "warnNoRange"; values: { category: string; runners: number } }
  | { key: "warnLockedDuplicate"; values: { bib: number } }
  | { key: "warnChampionTaken"; values: { bib: number } }
  | {
      key: "warnSpecOverflow";
      values: { kind: string; range: string; series: 1 | 2; names: string };
    }
  | { key: "warnSpecPartnerMissing"; values: { name: string } }
  | { key: "warnSpecApprox"; values: { name: string; deviation: number; cause: SpecApproxCause } }
  | { key: "warnSpecNotPlaced"; values: { name: string } }
  | { key: "warnSpecCycle"; values: { names: string } };

/**
 * Parametry překladů `StartAdmin.warn*` pro varování návrhu startovky.
 * Klíč `warnShortage` / `warnNoRange` očekává název kategorie jako `{category}`,
 * ne `categoryId` z objektu varování — jinak next-intl vrátí surový klíč.
 */
export function startListWarningCopy(
  warning: GeneratorWarning,
  names: WarningNames,
): StartListWarningCopy {
  switch (warning.code) {
    case "shortage":
      return {
        key: "warnShortage",
        values: {
          category: names.categoryName(warning.categoryId),
          runners: warning.runners,
          slots: warning.slots,
        },
      };
    case "noRange":
      return {
        key: "warnNoRange",
        values: {
          category: names.categoryName(warning.categoryId),
          runners: warning.runners,
        },
      };
    case "lockedDuplicate":
      return { key: "warnLockedDuplicate", values: { bib: warning.bib } };
    case "championTaken":
      return { key: "warnChampionTaken", values: { bib: warning.bib } };
    case "specOverflow":
      return {
        key: "warnSpecOverflow",
        values: {
          kind: names.specialKind(warning.kind),
          range: names.specialRange(warning.kind),
          series: warning.series,
          names: warning.runnerIds.map((id) => names.runnerName(id)).join(", "),
        },
      };
    case "specPartnerMissing":
      return {
        key: "warnSpecPartnerMissing",
        values: { name: names.runnerName(warning.runnerId) },
      };
    case "specApprox":
      return warning.deviation < 0
        ? { key: "warnSpecNotPlaced", values: { name: names.runnerName(warning.runnerId) } }
        : {
            key: "warnSpecApprox",
            values: {
              name: names.runnerName(warning.runnerId),
              deviation: warning.deviation,
              cause: warning.cause,
            },
          };
    case "specCycle":
      return {
        key: "warnSpecCycle",
        values: { names: warning.runnerIds.map((id) => names.runnerName(id)).join(", ") },
      };
  }
}
