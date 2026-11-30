/**
 * Načtení dat přehledu administrace z DB (jen čtení, bez migrací).
 */
import { paymentRegistrationId } from "@/lib/admin/parse";
import {
  buildMilestones,
  buildTypicalValues,
  countBySex,
  summarizeFinance,
  winnersByYear,
  type DashboardMilestone,
  type FinanceRegistration,
  type FinanceSummary,
  type TypicalValues,
  type YearSexCount,
} from "@/lib/admin/dashboard";
import {
  isCountedRegistration,
  pragueDateKey,
  utcDateKey,
} from "@/lib/admin/registration-timeline";
import {
  loadRegistrationTimeline,
  type RegistrationTimelineData,
} from "@/lib/admin/registration-timeline-data";
import { prisma } from "@/lib/db/client";
import { prizeCategories, prizeList, prizeTotal } from "@/lib/print/office-core";
import { getSiteSettings, startlistDrawConfirmed } from "@/lib/settings/site";

export type AdminDashboardData = {
  year: number;
  todayKey: string;
  milestones: DashboardMilestone[];
  finance: FinanceSummary;
  typical: TypicalValues;
  timeline: RegistrationTimelineData;
};

function groupPaid(payments: readonly { registrationId: string; amount: number | null }[]) {
  const paidById = new Map<number, number>();
  for (const payment of payments) {
    const id = paymentRegistrationId(payment.registrationId);
    if (!Number.isFinite(id)) continue;
    paidById.set(id, (paidById.get(id) ?? 0) + (payment.amount ?? 0));
  }
  return paidById;
}

export async function loadAdminDashboard(
  year: number,
  now: Date = new Date(),
): Promise<AdminDashboardData> {
  const todayKey = pragueDateKey(now);
  const [
    timeline,
    edition,
    categories,
    registrations,
    metaRows,
    payments,
    sales,
    lineYears,
    results,
    site,
  ] = await Promise.all([
    loadRegistrationTimeline(year, now),
    prisma.edition.findFirst({
      where: {
        date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
      },
      select: {
        date: true,
        regDeadline: true,
        finAdult1: true,
        finAdult2: true,
        finAdult3: true,
        finAdult4: true,
        finAdult5: true,
        finVet1: true,
        finVet2: true,
        finVet3: true,
      },
    }),
    prisma.category.findMany({
      select: { id: true, name: true, age: true, sex: true, sort: true },
    }),
    prisma.registration.findMany({
      where: { year },
      select: {
        year: true,
        id: true,
        status: true,
        lines: { select: { runnerId: true, entryFee: true, created: true } },
      },
    }),
    prisma.registrationMeta.findMany({
      where: { year },
      select: { id: true, confirmedAt: true },
    }),
    prisma.payment.findMany({
      where: { year },
      select: { registrationId: true, amount: true },
    }),
    prisma.sale.findMany({
      where: { year, status: { in: ["paid_bank", "paid_cash"] } },
      select: { total: true, registrationId: true },
    }),
    prisma.registration.findMany({
      select: {
        year: true,
        status: true,
        lines: { select: { runnerId: true } },
      },
    }),
    prisma.result.findMany({
      select: { year: true, runnerId: true, time: true, runnerName: true },
    }),
    getSiteSettings(),
  ]);

  const confirmedAt = new Map(metaRows.map((row) => [row.id, row.confirmedAt]));
  const paidById = groupPaid(payments);
  const financeRegs: FinanceRegistration[] = registrations.map((row) => ({
    year: row.year,
    status: row.status,
    confirmedAt: confirmedAt.get(row.id) ?? null,
    paid: paidById.get(row.id) ?? 0,
    lines: row.lines.map((line) => ({
      runnerId: line.runnerId,
      fee: line.entryFee ?? 0,
      created: line.created,
    })),
  }));
  const otherSalesTotal = sales
    .filter((sale) => sale.registrationId == null)
    .reduce((sum, sale) => sum + sale.total, 0);
  const prizeBudget = edition ? prizeTotal(prizeList(prizeCategories(categories, edition))) : 0;

  const byYear = new Map<number, { men: number; women: number }>();
  for (const row of lineYears) {
    if (!isCountedRegistration(row.status, row.lines.length, row.year)) continue;
    const current = byYear.get(row.year) ?? { men: 0, women: 0 };
    const add = countBySex(row.lines.map((line) => line.runnerId));
    byYear.set(row.year, { men: current.men + add.men, women: current.women + add.women });
  }
  const years: YearSexCount[] = [...byYear.entries()]
    .map(([rowYear, counts]) => ({ year: rowYear, ...counts }))
    .sort((a, b) => a.year - b.year);

  const raceDateKey = edition ? utcDateKey(edition.date) : null;
  const deadlineKey = edition?.regDeadline ? utcDateKey(edition.regDeadline) : null;

  return {
    year,
    todayKey,
    milestones: buildMilestones({
      todayKey,
      raceDateKey,
      deadlineKey,
      drawConfirmed: startlistDrawConfirmed(site, year),
    }),
    finance: summarizeFinance({
      registrations: financeRegs,
      otherSalesTotal,
      prizeBudget,
    }),
    typical: buildTypicalValues({
      currentYear: year,
      years,
      winners: winnersByYear(results),
    }),
    timeline,
  };
}
