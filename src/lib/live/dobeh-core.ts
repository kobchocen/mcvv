/**
 * Doběh (#377): monitor 27" za cílem – posledních 12 doběhlých s cílovým časem, pořadím
 * v kategorii a srovnáním s osobním rekordem. Čisté funkce bez frameworku a DB.
 *
 * Pořadí je stejné jako na speakeru, resultboardu a online výsledcích (`virtualRank`,
 * konečné ✓ přes `isFinalFinish`). Muži a ženy vždy odděleně: kategorie jsou podle pohlaví
 * a absolutní pořadí se počítá jen mezi muži, nebo jen mezi ženami – nikdy společně.
 */
import { categoryShort, type OnlineSnapshot, type OnlineWire } from "./online-results-core";
import { isFinalFinish, virtualRank, type SpeakerRunner } from "./speaker-core";

/** Řádků na obrazovce (Pavel 26. 11.: 12 stejně velkých řádků). */
export const DOBEH_ROWS = 12;
/** Jak dlouho je čerstvý doběh zvýrazněný (s). */
export const DOBEH_FRESH_S = 45;

/** Osobní rekord z předchozích ročníků na drátě: `[číslo, nejlepší čas s | null, platných startů]`. */
export type DobehPbWire = [number, number | null, number];

/** Odpověď `/api/live/dobeh`: snímek online výsledků (stejný jako resultboard) + PB. */
export type DobehWire = {
  /** Data testovacího režimu (stínový ročník 9026). */
  test: boolean;
  o: OnlineWire;
  pb: DobehPbWire[];
};

export type PbInfo = { best: number | null; starts: number };

export type PbCompare =
  /** Bez platného času z dřívějška: první start (nebo první platný čas) = první PB. */
  | { kind: "first"; starts: number }
  /** Zlepšení osobního rekordu o `gain` s. */
  | { kind: "pb"; gain: number }
  /** Vyrovnaný osobní rekord. */
  | { kind: "equal" }
  /** Ztráta na osobní rekord `loss` s (rekord `best`). */
  | { kind: "loss"; loss: number; best: number };

/**
 * Srovnání s PB přes všechny předchozí ročníky (trať je vždy stejná, Pavel 26. 11.). Čas 0
 * a neplatné výsledky do PB nejdou už na serveru (`time > 0`).
 */
export function comparePb(fin: number, info: PbInfo | undefined): PbCompare {
  if (!info || info.best == null || info.best <= 0) {
    return { kind: "first", starts: info?.starts ?? 0 };
  }
  if (fin < info.best) return { kind: "pb", gain: info.best - fin };
  if (fin === info.best) return { kind: "equal" };
  return { kind: "loss", loss: fin - info.best, best: info.best };
}

export function pbMap(rows: readonly DobehPbWire[]): Map<number, PbInfo> {
  return new Map(rows.map(([bib, best, starts]) => [bib, { best, starts }]));
}

export type DobehRow = {
  bib: number;
  name: string;
  club: string | null;
  cat: string;
  /** Krátký název kategorie (M 40, Ž 50, Dorci …). */
  catShort: string;
  sex: string;
  /** Cílový čas (s). */
  fin: number;
  /** Okamžik doběhu (epoch s) = plánovaný start + cílový čas. */
  at: number;
  /** Pořadí v kategorii mezi doběhlými. */
  rank: number;
  /** Doběhlých v kategorii. */
  catFinished: number;
  /** ✓ – pořadí v kategorii už nikdo nedoběhlý nezmění. */
  final: boolean;
  /** Absolutní pořadí jen mezi stejným pohlavím (muži / ženy zvlášť). */
  sexRank: number;
  pb: PbCompare;
  /** Doběhl v posledních `DOBEH_FRESH_S` s. */
  fresh: boolean;
};

/**
 * Posledních `limit` doběhlých, nejnovější nahoře. Mimo okno živých výsledků (#337) nejsou
 * v snímku žádné cílové časy, takže seznam je prázdný. Oprava čísla v cíli se projeví sama
 * při dalším snímku (řádek se změní nebo zmizí).
 */
export function latestFinishes(
  data: OnlineSnapshot,
  pb: ReadonlyMap<number, PbInfo>,
  now: number,
  limit = DOBEH_ROWS,
): DobehRow[] {
  const catOf = new Map(data.categories.map((c) => [c.id, c]));
  const byCat = new Map<string, SpeakerRunner[]>();
  for (const r of data.runners) {
    const list = byCat.get(r.cat) ?? [];
    list.push(r);
    byCat.set(r.cat, list);
  }
  const finTimesOf = (list: readonly SpeakerRunner[]) =>
    list
      .filter((r) => r.fin != null)
      .map((r) => r.fin as number)
      .sort((a, b) => a - b);
  const catFin = new Map([...byCat].map(([id, list]) => [id, finTimesOf(list)]));
  const catUnfinished = new Map(
    [...byCat].map(([id, list]) => [id, list.filter((r) => r.fin == null)]),
  );
  const sexFin = new Map<string, number[]>();
  for (const r of data.runners) {
    if (r.fin == null) continue;
    const sex = catOf.get(r.cat)?.sex ?? "";
    const list = sexFin.get(sex) ?? [];
    list.push(r.fin);
    sexFin.set(sex, list);
  }
  const finished = data.runners
    .filter((r) => r.fin != null && catOf.has(r.cat))
    .map((r) => ({ r, at: r.start + (r.fin as number) }))
    .sort((a, b) => b.at - a.at || b.r.bib - a.r.bib)
    .slice(0, limit);
  return finished.map(({ r, at }) => {
    const fin = r.fin as number;
    const category = catOf.get(r.cat)!;
    const times = catFin.get(r.cat) ?? [];
    const club = r.club != null ? (data.clubs[r.club]?.name ?? null) : null;
    return {
      bib: r.bib,
      name: r.name,
      club: club && club !== "-" ? club : null,
      cat: r.cat,
      catShort: category.short || categoryShort(category.name),
      sex: category.sex,
      fin,
      at,
      rank: virtualRank(times, fin),
      catFinished: times.length,
      final: isFinalFinish(fin, catUnfinished.get(r.cat) ?? [], now),
      sexRank: virtualRank(sexFin.get(category.sex) ?? [], fin),
      pb: comparePb(fin, pb.get(r.bib)),
      fresh: now >= at && now - at <= DOBEH_FRESH_S,
    };
  });
}
