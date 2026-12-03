/**
 * Veřejná startovka: kdy ukázat info o pozdních přihláškách / přihláškách na místě.
 * Před zveřejněním startovky se nic neukazuje (placeholder). Veřejné texty neříkají „slot“.
 */
import { publicOnsiteUntilDate } from "@/lib/race/start-text";

import { registrationOpen, slotOf, slotRunning, type Slot } from "./core";

export type StartListEntryNotice =
  | {
      kind: "late";
      end: Date;
      feeAdult: number;
      feeYouth: number;
      payWithinMinutes: number;
    }
  | {
      kind: "onsite";
      onsiteUntil: Date;
      feeAdult: number;
      feeYouth: number;
    };

/**
 * Stav pruhu na zveřejněné startovce: pozdní přihlášky, jen na místě, nebo skrýt.
 * Konce a ceny bere z termínů ročníku. Veřejný čas přihlášek na místě jde přes
 * `publicOnsiteUntilDate` (2026 = 9:45 i při pozdějším termínu v adminu).
 */
export function startListEntryNotice(
  slots: readonly Slot[],
  now: Date,
  options: { published: boolean; regDeadline?: Date | null; editionYear?: number } = {
    published: true,
  },
): StartListEntryNotice | null {
  if (!options.published) return null;
  const late = slotOf(slots, "late");
  if (slotRunning(late, now) && late) {
    return {
      kind: "late",
      end: late.to,
      feeAdult: late.feeAdult,
      feeYouth: late.feeYouth,
      payWithinMinutes: late.payWithinMinutes ?? 60,
    };
  }
  if (registrationOpen(slots, options.regDeadline ?? null, now)) return null;
  const onsite = slotOf(slots, "onsite");
  if (onsite?.active) {
    const onsiteUntil =
      options.editionYear == null
        ? onsite.to
        : publicOnsiteUntilDate(options.editionYear, onsite.to);
    if (now.getTime() < onsiteUntil.getTime()) {
      return {
        kind: "onsite",
        onsiteUntil,
        feeAdult: onsite.feeAdult,
        feeYouth: onsite.feeYouth,
      };
    }
  }
  return null;
}
