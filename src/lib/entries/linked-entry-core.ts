/**
 * Výběr přihlášky spárovaného běžce, kterou podal jiný účet (čisté funkce, bez DB).
 *
 * Příslušnost je vždy podle `RegistrationLine.runnerId` (id běžce), nikoli podle shody jména.
 * Veřejná karta ukazuje jen řádek tohoto běžce — ne ostatní řádky cizí hromadné přihlášky
 * ani platební údaje objednávky (kromě zaplaceno/nezaplaceno u jeho řádku).
 */
import { allocatePayments } from "@/lib/entries/line-payment";
import { confirmCoverage } from "@/lib/entries/status";
import { isCancelledStatus } from "@/lib/entries/ensure-core";
import type { SlotType } from "@/lib/slots/core";

export type LinkedRunnerEntry = {
  year: number;
  id: number;
  slot: SlotType | null;
  cancelled: boolean;
  submittedBy: string | null;
  line: {
    runnerId: string;
    runnerName: string;
    clubName: string;
    categoryName: string;
    bib: number | null;
    fee: number;
    paid: boolean;
  };
};

export type LinkedRunnerLineInput = {
  year: number;
  runnerId: string;
  registrationId: number;
};

/** Jméno účtu, který přihlášku podal; když účet není, název přihlášky (klub). Bez e-mailu. */
export function submittedByLabel(
  accountName: string | null | undefined,
  registrationName: string | null | undefined,
): string | null {
  const account = accountName?.trim() || "";
  if (account) return account;
  const club = registrationName?.trim() || "";
  return club || null;
}

/**
 * Id přihlášek aktuálního ročníku se řádkem spárovaného běžce, mimo přihlášky,
 * které účet už vidí jako vlastní (stejný e-mail podavatele).
 */
export function linkedRegistrationIds(input: {
  year: number;
  runnerId: string;
  lines: readonly LinkedRunnerLineInput[];
  ownedRegistrationIds: ReadonlySet<number>;
}): number[] {
  const ids = new Set<number>();
  for (const line of input.lines) {
    if (line.year !== input.year) continue;
    if (line.runnerId !== input.runnerId) continue;
    if (input.ownedRegistrationIds.has(line.registrationId)) continue;
    ids.add(line.registrationId);
  }
  return [...ids].sort((a, b) => a - b);
}

export type LinkedEntrySource = {
  year: number;
  id: number;
  status: number | null;
  slot: SlotType | null;
  name: string | null;
  confirmedAt: Date | null;
  paidTotal: number;
  accountName: string | null;
  lines: readonly {
    runnerId: string;
    entryFee: number | null;
    categoryFee: number | null;
    created: Date | null;
    bib: number | null;
    runnerName: string;
    clubName: string;
    categoryName: string;
  }[];
};

function lineFee(line: { entryFee: number | null; categoryFee: number | null }): number {
  return line.entryFee ?? line.categoryFee ?? 0;
}

function publicBib(bib: number | null | undefined): number | null {
  return bib != null && bib > 0 ? bib : null;
}

/** Veřejný pohled na přihlášku spárovaného běžce (jen jeho řádek a stav platby tohoto řádku). */
export function buildLinkedRunnerEntry(
  source: LinkedEntrySource,
  runnerId: string,
): LinkedRunnerEntry | null {
  const line = source.lines.find((row) => row.runnerId === runnerId);
  if (!line) return null;
  const allocation = allocatePayments(
    source.lines.map((row) => ({
      runnerId: row.runnerId,
      fee: lineFee(row),
      created: row.created,
    })),
    source.paidTotal,
    confirmCoverage(source.status, source.confirmedAt),
  );
  const paid = allocation.lines.find((row) => row.runnerId === runnerId)?.paid ?? false;
  return {
    year: source.year,
    id: source.id,
    slot: source.slot,
    cancelled: isCancelledStatus(source.status),
    submittedBy: submittedByLabel(source.accountName, source.name),
    line: {
      runnerId: line.runnerId,
      runnerName: line.runnerName,
      clubName: line.clubName,
      categoryName: line.categoryName,
      bib: publicBib(line.bib),
      fee: lineFee(line),
      paid,
    },
  };
}
