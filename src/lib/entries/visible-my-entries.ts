/**
 * Které přihlášky ukázat na /prihlasky.
 *
 * Uzavřená přihláška bez běžců a bez plateb je matoucí (vznikla založením účtu,
 * nikoli podáním přihlášky) a na stránce se nezobrazuje. Otevřená prázdná
 * přihláška zůstává – do probíhajícího termínu lze přidat běžce.
 */

export function isVisibleMyEntry(entry: {
  editable: boolean;
  lineCount: number;
  paymentCount: number;
}): boolean {
  return entry.editable || entry.lineCount > 0 || entry.paymentCount > 0;
}

export function filterVisibleLockedEntries<
  T extends { lines: readonly unknown[]; payments: readonly unknown[] },
>(locked: readonly T[]): T[] {
  return locked.filter((row) =>
    isVisibleMyEntry({
      editable: false,
      lineCount: row.lines.length,
      paymentCount: row.payments.length,
    }),
  );
}

export type MyEntriesPresentation<TReg, TLocked> = {
  registration: TReg | null;
  locked: TLocked[];
  /** Nezrušené vlastní přihlášky, které se na stránce opravdu ukážou. */
  visibleOwnedCount: number;
  /** Zda zobrazit rozcestník „Vaše přihlášky“. */
  multi: boolean;
};

/**
 * Odfiltruje prázdné uzavřené přihlášky z hlavní, locked i z výpočtu rozcestníku.
 * Zrušené přihlášky se sem nepředávají – na stránce zůstávají beze změny.
 */
export function presentMyEntries<
  TReg extends { lines: readonly unknown[] },
  TLocked extends { lines: readonly unknown[]; payments: readonly unknown[] },
>(input: {
  registration: TReg | null;
  registrationEditable: boolean;
  registrationPayments: readonly unknown[];
  locked: readonly TLocked[];
  awaiting: unknown | null;
  linkedCount: number;
}): MyEntriesPresentation<TReg, TLocked> {
  const registration =
    input.registration &&
    isVisibleMyEntry({
      editable: input.registrationEditable,
      lineCount: input.registration.lines.length,
      paymentCount: input.registrationPayments.length,
    })
      ? input.registration
      : null;
  const locked = filterVisibleLockedEntries(input.locked);
  const visibleOwnedCount = (registration ? 1 : 0) + (input.awaiting ? 1 : 0) + locked.length;
  const multi =
    visibleOwnedCount + input.linkedCount > 1 || (visibleOwnedCount > 0 && !registration);
  return { registration, locked, visibleOwnedCount, multi };
}
