/**
 * Návrh a kontrola startovního čísla pro dohlášku na místě (#222, A5) – čisté funkce bez DB
 * (sdílí je server i formulář Pokladny, aby UI i server hlásily totéž).
 *
 * Pravidla návrhu (stejná jako losování startovky, `startlist-generator.ts`):
 * - startovní řada (1. start od 1, 2. start od `secondStartFrom`, typicky 601) je řada okna
 *   kategorie; bez rozsahu kategorie 1. start;
 * - nejdřív nejnižší volné číslo v okně kategorie;
 * - když je okno plné, nejbližší volné číslo za oknem, pak před ním – ve stejné řadě, mimo
 *   okna jiných kategorií;
 * - nikdy číslo obhájce ani číslo, které už má někdo v ročníku (přihlášky, startovka);
 * - v den závodu jen čísla, jejichž start je nejdřív za `minLeadSeconds`
 *   (z nastavení ročníku, jinak 30 min); stejné pravidlo platí i před nulou.
 *
 * Kontrola ručně zadaného čísla (`assessOnsiteBib`):
 * - tvrdé chyby (nelze uložit): neplatné číslo, obsazené, číslo obhájce, pořadí mimo start;
 * - varování (uložit jen po potvrzení pokladní): v okně jiné kategorie (např. 41 = první
 *   číslo žáků), mimo okno vlastní kategorie, v jiné startovní řadě než kategorie, start už
 *   proběhl nebo je blíž než nastavený odstup (výchozí 30 min).
 *
 * Návrh je jen předvyplnění: pokladní ho smí přepsat. Při uložení se v automatickém režimu
 * vybírá znovu pod zámkem čísel (`BIB_LOCK`), takže souběžné prodeje nedostanou stejné číslo.
 */
import type { BibRange } from "@/lib/race/start-settings";
import {
  bibForSlot,
  startInstantForBib,
  startSecondsForBib,
  startSeriesForBib,
  startSlot,
  type StartModel,
} from "@/lib/race/start-time";

/** Výchozí nejmenší odstup startu od dohlášení (Europe/Prague), když ročník hodnotu
 *  nemá nebo je mimo rozsah. Pokladna nabízí a automaticky přiděluje jen čísla se
 *  startem nejdřív za tuto dobu. Ruční zadání kratšího odstupu jde uložit jen po
 *  potvrzení pokladní. */
export const ONSITE_MIN_LEAD_SECONDS = 30 * 60;
/** Stejný výchozí odstup v minutách – pro hlášky a nastavení ročníku. */
export const ONSITE_MIN_LEAD_MINUTES = ONSITE_MIN_LEAD_SECONDS / 60;
/** Horní mez pole v nastavení ročníku (minuty). */
export const ONSITE_MIN_LEAD_MIN_MAX = 120;

/** Normalizuje odstup z nastavení ročníku. Mimo 0–120 nebo chybějící hodnota = 30 min. */
export function onsiteMinLeadMinutes(value?: number | null): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= ONSITE_MIN_LEAD_MIN_MAX
    ? value
    : ONSITE_MIN_LEAD_MINUTES;
}

/** Stejná normalizace ve sekundách, pro `minLeadSeconds` v návrhu a kontrole čísla. */
export function onsiteMinLeadSecondsFromMin(value?: number | null): number {
  return onsiteMinLeadMinutes(value) * 60;
}

/**
 * Parsování pole z formuláře nastavení ročníku.
 * `null` = prázdné (nechat stávající hodnotu), `undefined` = neplatné, jinak 0–120.
 */
export function parseOnsiteMinLeadMin(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d{1,3}$/.test(trimmed)) return undefined;
  const value = Number.parseInt(trimmed, 10);
  if (value > ONSITE_MIN_LEAD_MIN_MAX) return undefined;
  return value;
}
/** Nejvyšší pořadí ve startu, které návrh zkouší a kontrola připouští (1. start 1–600). */
export const ONSITE_SLOT_LIMIT = 999;
/** Kolik volných čísel nabízí našeptávač u pole čísla. */
export const ONSITE_FREE_BIBS = 8;
/** Nejvyšší přípustné startovní číslo (sloupec cislo je SMALLINT, v praxi < 1000). */
export const ONSITE_BIB_MAX = 9999;

export type OnsiteBibSuggestionInput = {
  model: StartModel;
  categoryId: string;
  ranges: readonly BibRange[];
  taken: ReadonlySet<number>;
  champions: readonly (number | null | undefined)[];
  /** Den závodu (UTC půlnoc) a teď – pro vynechání čísel, jejichž start už je moc blízko. */
  raceDate?: Date | null;
  now?: Date;
  minLeadSeconds?: number;
  /**
   * Rezervní čísla kategorie (jen ostrý ročník). Je-li zadána (i prázdná), nabízí se výhradně
   * z ní; null / undefined = rezerva neexistuje, platí dřívější chování.
   */
  reserve?: ReadonlySet<number> | null;
};

export type OnsiteBibSuggestion = { bib: number; series: 1 | 2; outsideCategory: boolean };

function championSet(champions: readonly (number | null | undefined)[]): Set<number> {
  return new Set(champions.filter((v): v is number => v != null && v > 0));
}

/** Volná čísla v pořadí návrhu (nejlepší první); `limit` = kolik nejvýš. */
export function freeOnsiteBibs(
  input: OnsiteBibSuggestionInput,
  limit = ONSITE_FREE_BIBS,
): OnsiteBibSuggestion[] {
  const { model } = input;
  const range = input.ranges.find((row) => row.categoryId === input.categoryId) ?? null;
  const series: 1 | 2 = range ? startSeriesForBib(model, range.bibFrom) : 1;
  const champions = championSet(input.champions);
  const lead = input.minLeadSeconds ?? ONSITE_MIN_LEAD_SECONDS;
  const earliest = input.raceDate && input.now ? new Date(input.now.getTime() + lead * 1000) : null;
  const tooSoon = (bib: number) => {
    if (!earliest || !input.raceDate) return false;
    const at = startInstantForBib(model, input.raceDate, bib);
    return at !== null && at.getTime() < earliest.getTime();
  };
  const inSeries = (bib: number) =>
    bib >= 1 &&
    startSeriesForBib(model, bib) === series &&
    startSlot(model, bib) <= ONSITE_SLOT_LIMIT;
  const free = (bib: number) =>
    inSeries(bib) && !input.taken.has(bib) && !champions.has(bib) && !tooSoon(bib);
  const out: OnsiteBibSuggestion[] = [];
  const seen = new Set<number>();
  const push = (bib: number, outsideCategory: boolean) => {
    if (seen.has(bib)) return false;
    seen.add(bib);
    out.push({ bib, series, outsideCategory });
    return out.length >= limit;
  };
  if (limit <= 0) return out;

  if (input.reserve) {
    // Jen nepoužitá čísla rezervy kategorie, vzestupně (= nejdřívější start první).
    for (const bib of [...input.reserve].sort((a, b) => a - b)) {
      const outside = !range || bib < range.bibFrom || bib > range.bibTo;
      if (free(bib) && push(bib, outside)) return out;
    }
    return out;
  }

  if (range) {
    for (let bib = range.bibFrom; bib <= range.bibTo; bib += 1) {
      if (free(bib) && push(bib, false)) return out;
    }
  }
  const otherWindow = (bib: number) =>
    input.ranges.some(
      (row) => row.categoryId !== input.categoryId && bib >= row.bibFrom && bib <= row.bibTo,
    );
  const first = range ? startSlot(model, range.bibFrom) : 1;
  const last = range ? startSlot(model, range.bibTo) : 0;
  for (let distance = 1; distance <= ONSITE_SLOT_LIMIT; distance += 1) {
    for (const slot of [last + distance, first - distance]) {
      if (slot < 1 || slot > ONSITE_SLOT_LIMIT) continue;
      const bib = bibForSlot(model, series, slot);
      if (free(bib) && !otherWindow(bib) && push(bib, true)) return out;
    }
  }
  return out;
}

export function suggestOnsiteBib(input: OnsiteBibSuggestionInput): OnsiteBibSuggestion | null {
  return freeOnsiteBibs(input, 1)[0] ?? null;
}

/** Tvrdá chyba čísla – s ní nejde dohlášku uložit. */
export type OnsiteBibBlock = "bib_invalid" | "bib_taken" | "bib_champion";

/** Varování – uložit jde jen po výslovném potvrzení pokladní. */
export type OnsiteBibWarning =
  | "outside_category"
  | "other_category"
  | "other_series"
  | "too_soon"
  | "started"
  /** Číslo není v rezervě kategorie – uložit jen po dvojím potvrzení (zadní vrátka). */
  | "not_reserved";

export type OnsiteBibAssessment =
  | { ok: false; error: OnsiteBibBlock }
  | {
      ok: true;
      warnings: OnsiteBibWarning[];
      /** Číslo leží mimo okno vlastní kategorie (pro audit, jako dřív). */
      outsideCategory: boolean;
      /** Kategorie, do jejíhož okna číslo patří (u varování other_category). */
      otherCategoryId: string | null;
      /** Start čísla v sekundách od půlnoci (civilní čas závodu), null = nelze spočítat. */
      startSeconds: number | null;
    };

export type OnsiteBibAssessInput = {
  model: StartModel;
  categoryId: string;
  ranges: readonly BibRange[];
  taken: ReadonlySet<number>;
  champions: readonly (number | null | undefined)[];
  raceDate?: Date | null;
  now?: Date;
  minLeadSeconds?: number;
  /** Rezerva kategorie (viz `OnsiteBibSuggestionInput.reserve`). */
  reserve?: ReadonlySet<number> | null;
};

/**
 * Kontrola čísla pro dohlášku (A5). Stejná funkce běží ve formuláři (okamžité varování,
 * tlačítko „Přidat do prodejky“) i na serveru pod zámkem čísel (rozhoduje server).
 */
export function assessOnsiteBib(bib: number, input: OnsiteBibAssessInput): OnsiteBibAssessment {
  const { model } = input;
  if (
    !Number.isInteger(bib) ||
    bib < 1 ||
    bib > ONSITE_BIB_MAX ||
    startSlot(model, bib) > ONSITE_SLOT_LIMIT
  ) {
    return { ok: false, error: "bib_invalid" };
  }
  if (championSet(input.champions).has(bib)) return { ok: false, error: "bib_champion" };
  if (input.taken.has(bib)) return { ok: false, error: "bib_taken" };

  const warnings: OnsiteBibWarning[] = [];
  const range = input.ranges.find((row) => row.categoryId === input.categoryId) ?? null;
  const inOwn = range != null && bib >= range.bibFrom && bib <= range.bibTo;
  const other = inOwn
    ? null
    : (input.ranges.find(
        (row) => row.categoryId !== input.categoryId && bib >= row.bibFrom && bib <= row.bibTo,
      ) ?? null);
  if (range && startSeriesForBib(model, range.bibFrom) !== startSeriesForBib(model, bib)) {
    warnings.push("other_series");
  }
  if (other) warnings.push("other_category");
  else if (range && !inOwn) warnings.push("outside_category");
  if (input.reserve && !input.reserve.has(bib)) warnings.push("not_reserved");
  if (input.raceDate && input.now) {
    const at = startInstantForBib(model, input.raceDate, bib);
    const lead = (input.minLeadSeconds ?? ONSITE_MIN_LEAD_SECONDS) * 1000;
    if (at !== null && at.getTime() <= input.now.getTime()) warnings.push("started");
    else if (at !== null && at.getTime() < input.now.getTime() + lead) warnings.push("too_soon");
  }
  return {
    ok: true,
    warnings,
    outsideCategory: !inOwn,
    otherCategoryId: other?.categoryId ?? null,
    startSeconds: startSecondsForBib(model, bib),
  };
}
