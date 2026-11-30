/**
 * Veřejná startovka: kdy ukázat info o pozdních přihláškách / přihláškách na místě.
 * Před zveřejněním startovky se nic neukazuje (placeholder). Veřejné texty neříkají „slot“.
 */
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
 * Konce a ceny bere z termínů ročníku (konec přihlášek na místě = `to` termínu onsite).
 */
export function startListEntryNotice(
  slots: readonly Slot[],
  now: Date,
  options: { published: boolean; regDeadline?: Date | null } = { published: true },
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
  if (onsite?.active && now.getTime() < onsite.to.getTime()) {
    return {
      kind: "onsite",
      onsiteUntil: onsite.to,
      feeAdult: onsite.feeAdult,
      feeYouth: onsite.feeYouth,
    };
  }
  return null;
}
