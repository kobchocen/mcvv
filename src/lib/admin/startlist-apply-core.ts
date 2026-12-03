/**
 * Hromadný zápis startovních čísel do `mcvv_prihlaska_radek`. Bez importu
 * `@/lib/db/client`, aby šlo volat v transakci i z unit testu s vlastním klientem.
 *
 * Tabulka a sloupce (prisma/schema.prisma, model RegistrationLine):
 *   @@map("mcvv_prihlaska_radek")
 *   @@id([year, runnerId])  →  (`rok`, `bezec_id`)
 *   bib @map("cislo")
 */
import { Prisma, type PrismaClient } from "@prisma/client";

/** Počet řádků v jednom `UPDATE … CASE` (i 1000+ běžců = pár dotazů). */
export const START_LIST_BIB_WRITE_CHUNK = 200;

export type StartListBibChange = {
  runnerId: string;
  bib: number | null;
};

export type StartListBibWriteTx = Pick<Prisma.TransactionClient, "$executeRaw"> & {
  registrationLine: Pick<PrismaClient["registrationLine"], "updateMany">;
};

/**
 * Nejdřív jedním `updateMany` uvolní měněná čísla (`cislo = NULL`), potom
 * parametricky zapíše nová čísla po blocích `START_LIST_BIB_WRITE_CHUNK`.
 * Řádky s `bib: null` zůstanou po prvním kroku prázdné.
 */
export async function writeStartListBibChanges(
  tx: StartListBibWriteTx,
  year: number,
  changes: readonly StartListBibChange[],
): Promise<void> {
  if (changes.length === 0) {
    return;
  }
  await tx.registrationLine.updateMany({
    where: { year, runnerId: { in: changes.map((line) => line.runnerId) } },
    data: { bib: null },
  });
  const assigned = changes.filter(
    (line): line is StartListBibChange & { bib: number } => line.bib != null,
  );
  for (let start = 0; start < assigned.length; start += START_LIST_BIB_WRITE_CHUNK) {
    const chunk = assigned.slice(start, start + START_LIST_BIB_WRITE_CHUNK);
    await tx.$executeRaw(startListBibAssignSql(year, chunk));
  }
}

/** Parametrický `UPDATE … SET cislo = CASE bezec_id … END` pro jeden blok. */
export function startListBibAssignSql(
  year: number,
  chunk: readonly (StartListBibChange & { bib: number })[],
): Prisma.Sql {
  const cases = chunk.map((row) => Prisma.sql`WHEN ${row.runnerId} THEN ${row.bib}`);
  const ids = chunk.map((row) => row.runnerId);
  return Prisma.sql`
    UPDATE \`mcvv_prihlaska_radek\`
    SET \`cislo\` = CASE \`bezec_id\`
      ${Prisma.join(cases, " ")}
    END
    WHERE \`rok\` = ${year}
      AND \`bezec_id\` IN (${Prisma.join(ids)})
  `;
}
