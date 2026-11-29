import { getAccess, splitAllows } from "@/lib/admin/access";
import { splitScope } from "@/lib/admin/permissions";
import { getSession } from "@/lib/auth/session";

import { getAssignedStations } from "./assignment";
import { stationsForScope } from "./assignment-core";
import { getStations } from "./race-context";
import { byPosition, type Station } from "./stations";

/**
 * Mezičasy, které smí přihlášený účet zapisovat, seřazené podle pozice na trati. Pro odkazy
 * `/mezicasy?split=…` (Den závodu, Přehled trati): obrazovka Mezičasy nemá přepínač stanoviště,
 * šéf trati a admin si tak stanoviště vyberou odkazem (MD-49 A8, bod 26).
 */
export async function openableSplitStations(): Promise<Station[]> {
  const session = await getSession();
  if (!session) return [];
  const allows = await splitAllows(await getAccess());
  if (!allows("screens.splits", "write")) return [];
  const [stations, assigned] = await Promise.all([getStations(), getAssignedStations(session.id)]);
  return byPosition(stationsForScope(splitScope(allows), assigned, stations));
}
