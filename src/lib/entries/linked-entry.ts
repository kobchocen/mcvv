/**
 * Načtení přihlášky spárovaného běžce v aktuálním ročníku, kterou podal jiný účet.
 */
import { paymentRegistrationId } from "@/lib/admin/parse";
import { prisma } from "@/lib/db/client";
import { sumPayments } from "@/lib/entries/fee-total";
import { buildLinkedRunnerEntry, type LinkedRunnerEntry } from "@/lib/entries/linked-entry-core";
import type { SlotType } from "@/lib/slots/core";

const registrationInclude = {
  lines: {
    include: {
      runner: { select: { id: true, name: true } },
      club: { select: { name: true } },
      category: { select: { name: true, entryFee: true } },
    },
  },
};

/** Jméno účtu podle e-mailu přihlášky (bez ohledu na velikost písmen); jinak null. */
async function loadSubmitterAccountName(email: string | null | undefined): Promise<string | null> {
  const value = email?.trim();
  if (!value) return null;
  // Stejný e-mail může mít na účtu jinou velikost písmen než na přihlášce.
  for (const candidate of new Set([value, value.toLowerCase()])) {
    const row = await prisma.user.findUnique({
      where: { email: candidate },
      select: { name: true },
    });
    if (row?.name) return row.name;
  }
  return null;
}

/**
 * Přihlášky aktuálního ročníku, kde je řádek spárovaného běžce a podavatelem není tento účet.
 * Kvůli jedinečnosti `(rok, bezec_id)` je to nejvýš jedna přihláška.
 */
export async function loadLinkedRunnerEntries(input: {
  year: number;
  userId: number | null;
  ownedRegistrationIds: ReadonlySet<number>;
}): Promise<LinkedRunnerEntry[]> {
  if (input.userId === null) return [];
  const account = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { runnerId: true },
  });
  const runnerId = account?.runnerId ?? null;
  if (!runnerId) return [];

  const line = await prisma.registrationLine.findUnique({
    where: { year_runnerId: { year: input.year, runnerId } },
    select: { registrationId: true },
  });
  if (!line || input.ownedRegistrationIds.has(line.registrationId)) return [];

  const registration = await prisma.registration.findUnique({
    where: { year_id: { year: input.year, id: line.registrationId } },
    include: registrationInclude,
  });
  if (!registration) return [];

  const [meta, payments, accountName] = await Promise.all([
    prisma.registrationMeta.findUnique({
      where: { year_id: { year: input.year, id: registration.id } },
      select: { slot: true, confirmedAt: true },
    }),
    prisma.payment.findMany({
      where: { year: input.year },
      select: { registrationId: true, amount: true },
    }),
    loadSubmitterAccountName(registration.email),
  ]);
  const paidTotal = sumPayments(
    payments.filter((payment) => paymentRegistrationId(payment.registrationId) === registration.id),
  );
  const entry = buildLinkedRunnerEntry(
    {
      year: registration.year,
      id: registration.id,
      status: registration.status,
      slot: (meta?.slot ?? null) as SlotType | null,
      name: registration.name,
      confirmedAt: meta?.confirmedAt ?? null,
      paidTotal,
      accountName,
      lines: registration.lines.map((row) => ({
        runnerId: row.runnerId,
        entryFee: row.entryFee,
        categoryFee: row.category.entryFee,
        created: row.created,
        bib: row.bib,
        runnerName: row.runner.name,
        clubName: row.club.name,
        categoryName: row.category.name,
      })),
    },
    runnerId,
  );
  return entry ? [entry] : [];
}
