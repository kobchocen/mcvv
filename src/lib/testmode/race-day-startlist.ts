/**
 * Startovka pro role dne závodu (Mezičasy, Cíl – čísla) jen pro čtení: za běžícího testu
 * startovka testu (ročník 9026, nula testu, bez posunu pořadatelů), jinak ostrá startovka
 * ročníku. Stejný kontext jako stanice a cíl (`getLiveRaceContext`). Nic nezapisuje.
 */
import {
  latestEditionYear,
  loadPublicStartList,
  loadStartSettings,
} from "@/lib/race/startlist-load";
import type { StartModel } from "@/lib/race/start-time";

import { testStartModel } from "./live-context";
import { getLiveRaceContext } from "./run";

export type RaceDayStartList = Awaited<ReturnType<typeof loadPublicStartList>> & {
  year: number;
  model: StartModel;
  test: boolean;
  categories: { id: string; name: string }[];
};

export async function loadRaceDayStartList(): Promise<RaceDayStartList> {
  const [ctx, liveYear] = await Promise.all([getLiveRaceContext(), latestEditionYear()]);
  const settings = await loadStartSettings(liveYear);
  const test = ctx.testRunId != null;
  const year = test ? ctx.year : liveYear;
  const model = test ? testStartModel(settings.model, ctx.zero) : settings.model;
  const { rows } = await loadPublicStartList(year, model);
  return { rows, year, model, test, categories: settings.categories };
}
