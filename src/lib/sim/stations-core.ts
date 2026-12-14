import { FINISH_SPLIT, PUBLIC_OUTPUT_SLOTS, type Station } from "@/lib/live/stations";

/**
 * Mezičasy simulace podle dat ročníku (ne podle konstant): každý kód splitu, který ročník
 * v `mcvv_split` má (kromě cíle 9), je jedna stanice. Pořadí na trati podle mediánu časů
 * v datech. Popis a příznak veřejný / interní z nastavení stanovišť (`live_stations`, tedy
 * u posledního ročníku stejně jako v den závodu), neznámý kód = „Mezičas X“, veřejný.
 * Veřejné výstupy umí nejvýš tři mezičasy (M1–M3); ostatní (interní i přebývající veřejné)
 * jdou do interních mezičasů speakera, aby simulace ukázala všechny.
 */
export type SimStations = { public: Station[]; internal: Station[] };

export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.POSITIVE_INFINITY;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function simStations(
  configured: readonly Station[],
  splits: readonly { split: string; time: number }[],
  publicMax: number,
): SimStations {
  const times = new Map<string, number[]>();
  for (const s of splits) {
    if (s.split === FINISH_SPLIT || s.time < 0) continue;
    const list = times.get(s.split) ?? [];
    list.push(s.time);
    times.set(s.split, list);
  }
  const byCode = new Map(configured.map((s) => [s.code, s]));
  const ordered = [...times]
    .map(([code, list]) => ({ code, at: median(list) }))
    .sort((a, b) => a.at - b.at || a.code.localeCompare(b.code))
    .map(
      ({ code }): Station =>
        byCode.get(code) ?? { code, label: "Mezičas " + code, position: null, public: true },
    );
  const slots = Math.max(0, Math.min(Math.trunc(publicMax), PUBLIC_OUTPUT_SLOTS));
  const pub: Station[] = [];
  const internal: Station[] = [];
  for (const station of ordered) {
    if (station.public !== false && pub.length < slots) pub.push(station);
    else internal.push(station);
  }
  return { public: pub, internal };
}
