import { writeAudit, type AuditActor } from "@/lib/audit/log";
import { prisma } from "@/lib/db/client";

/**
 * Označení DNF (vzdal) čísla v ročníku (#538). Aktuální stav je v `mcvv_dnf`, deník (kdo,
 * kdy, důvod, zrušení) v auditu. Do oficiálních výsledků se DNF dostane až kontrolou a
 * zveřejněním / znovuzveřejněním.
 */
export async function setDnfMark(input: {
  year: number;
  bib: number;
  reason: string;
  actor: AuditActor;
}): Promise<"set" | "updated"> {
  const { year, bib, reason, actor } = input;
  return prisma.$transaction(async (tx) => {
    const before = await tx.dnfMark.findUnique({ where: { year_bib: { year, bib } } });
    await tx.dnfMark.upsert({
      where: { year_bib: { year, bib } },
      update: { reason },
      create: { year, bib, reason },
    });
    await writeAudit(
      {
        actor,
        action: "raceday.dnf_set",
        target: `bib:${bib}`,
        detail: { year, bib, reason, previous: before?.reason ?? null },
        meta: { year, bib, entity: "live" },
      },
      tx,
    );
    return before ? "updated" : "set";
  });
}

/** Zrušení DNF (důvod povinný, audit). False = číslo DNF nemělo. */
export async function clearDnfMark(input: {
  year: number;
  bib: number;
  reason: string;
  actor: AuditActor;
}): Promise<boolean> {
  const { year, bib, reason, actor } = input;
  return prisma.$transaction(async (tx) => {
    const before = await tx.dnfMark.findUnique({ where: { year_bib: { year, bib } } });
    if (!before) return false;
    await tx.dnfMark.delete({ where: { year_bib: { year, bib } } });
    await writeAudit(
      {
        actor,
        action: "raceday.dnf_cleared",
        target: `bib:${bib}`,
        detail: { year, bib, reason, markedReason: before.reason },
        meta: { year, bib, entity: "live" },
      },
      tx,
    );
    return true;
  });
}

export type DnfMarkRow = { bib: number; reason: string; createdAt: Date };

export async function loadDnfMarks(year: number): Promise<DnfMarkRow[]> {
  return prisma.dnfMark.findMany({
    where: { year },
    select: { bib: true, reason: true, createdAt: true },
    orderBy: { bib: "asc" },
  });
}
