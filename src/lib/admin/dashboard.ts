/**
 * Přehled úvodní stránky administrace (MD-53 / C14): milníky, finance a typické hodnoty.
 * Čisté výpočty bez DB, aby šly unit-testovat.
 */
import { isCountedRegistration, ANOMALOUS_YEARS } from "@/lib/admin/registration-timeline";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";
import { allocatePayments } from "@/lib/entries/line-payment";
import { runnerSex } from "@/lib/stats/core";

const DAY_MS = 86_400_000;

export const DASHBOARD_ANOMALOUS_YEARS = ANOMALOUS_YEARS;

export type MilestoneId = "deadline" | "draw" | "bibs" | "race";
export type MilestoneStatus = "upcoming" | "today" | "done";

export type DashboardMilestone = {
  id: MilestoneId;
  dateKey: string;
  status: MilestoneStatus;
  /** Kladné = dny do data, záporné = dny po datu. */
  days: number;
  /** Losování už je potvrzené (nezávisle na kalendáři). */
  confirmed?: boolean;
};

export function addUtcDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return [
    shifted.getUTCFullYear(),
    String(shifted.getUTCMonth() + 1).padStart(2, "0"),
    String(shifted.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

/** Čtvrtek před závodem (závod je první neděle v prosinci, tedy 3 dny předem). */
export function thursdayBeforeRace(raceDateKey: string): string {
  return addUtcDays(raceDateKey, -3);
}

export function daysBetween(fromKey: string, toKey: string): number {
  return Math.round(
    (Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / DAY_MS,
  );
}

export function milestoneStatus(
  dateKey: string,
  todayKey: string,
  forcedDone = false,
): MilestoneStatus {
  if (forcedDone || todayKey > dateKey) return "done";
  if (todayKey === dateKey) return "today";
  return "upcoming";
}

export function buildMilestones(input: {
  todayKey: string;
  raceDateKey: string | null;
  deadlineKey: string | null;
  drawConfirmed: boolean;
}): DashboardMilestone[] {
  const items: DashboardMilestone[] = [];
  const push = (id: MilestoneId, dateKey: string | null, confirmed?: boolean): void => {
    if (!dateKey) return;
    items.push({
      id,
      dateKey,
      status: milestoneStatus(dateKey, input.todayKey, Boolean(confirmed)),
      days: daysBetween(input.todayKey, dateKey),
      ...(confirmed !== undefined ? { confirmed } : {}),
    });
  };
  push("deadline", input.deadlineKey);
  const thursday = input.raceDateKey ? thursdayBeforeRace(input.raceDateKey) : null;
  push("draw", thursday, input.drawConfirmed);
  push("bibs", thursday);
  push("race", input.raceDateKey);
  return items;
}

export type FinanceRegistration = {
  year: number;
  status: number | null;
  confirmedAt: Date | null;
  paid: number;
  lines: { runnerId: string; fee: number; created: Date | null }[];
};

export type FinanceSummary = {
  registrations: number;
  runners: number;
  paidRunners: number;
  unpaidRunners: number;
  paidFee: number;
  unpaidFee: number;
  overpay: number;
  paymentsTotal: number;
  otherSalesTotal: number;
  income: number;
  prizeBudget: number;
  remainder: number;
  expectedRemainder: number;
};

export function summarizeFinance(input: {
  registrations: readonly FinanceRegistration[];
  otherSalesTotal: number;
  prizeBudget: number;
}): FinanceSummary {
  let registrations = 0;
  let runners = 0;
  let paidRunners = 0;
  let unpaidRunners = 0;
  let paidFee = 0;
  let unpaidFee = 0;
  let overpay = 0;
  let paymentsTotal = 0;
  for (const row of input.registrations) {
    const paid = Math.max(0, row.paid);
    paymentsTotal += paid;
    if (!isCountedRegistration(row.status, row.lines.length, row.year)) {
      overpay += paid;
      continue;
    }
    registrations += 1;
    const alloc = allocatePayments(row.lines, paid, {
      confirmed: row.status === ENTRY_STATUS.confirmed,
      confirmedAt: row.confirmedAt,
    });
    runners += alloc.lines.length;
    paidRunners += alloc.paidCount;
    unpaidRunners += alloc.unpaidCount;
    paidFee += alloc.paidFee;
    unpaidFee += alloc.unpaidFee;
    overpay += alloc.overpay;
  }
  const otherSalesTotal = Math.max(0, Math.round(input.otherSalesTotal));
  const prizeBudget = Math.max(0, Math.round(input.prizeBudget));
  const income = paymentsTotal + otherSalesTotal;
  return {
    registrations,
    runners,
    paidRunners,
    unpaidRunners,
    paidFee,
    unpaidFee,
    overpay,
    paymentsTotal,
    otherSalesTotal,
    income,
    prizeBudget,
    remainder: income - prizeBudget,
    expectedRemainder: income + unpaidFee - prizeBudget,
  };
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export type YearSexCount = { year: number; men: number; women: number };

export function countBySex(runnerIds: readonly string[]): { men: number; women: number } {
  let men = 0;
  let women = 0;
  for (const id of runnerIds) {
    if (runnerSex(id) === "F") women += 1;
    else men += 1;
  }
  return { men, women };
}

export type YearWinner = {
  year: number;
  sex: "M" | "F";
  seconds: number;
  name: string | null;
};

export function winnersByYear(
  results: readonly {
    year: number;
    runnerId: string;
    time: number;
    runnerName?: string | null;
  }[],
): YearWinner[] {
  const best = new Map<string, YearWinner>();
  for (const row of results) {
    if (!Number.isFinite(row.time) || row.time <= 0) continue;
    const sex = runnerSex(row.runnerId);
    const key = `${row.year}-${sex}`;
    const current = best.get(key);
    if (!current || row.time < current.seconds) {
      best.set(key, {
        year: row.year,
        sex,
        seconds: row.time,
        name: row.runnerName ?? null,
      });
    }
  }
  return [...best.values()];
}

export type SexTypical = {
  thisYear: number;
  typical: number | null;
  range: { min: number; max: number } | null;
  typicalWinSeconds: number | null;
  recordSeconds: number | null;
  recordYear: number | null;
  lastYearWin: YearWinner | null;
};

export type TypicalValues = {
  thisYear: number;
  typical: number | null;
  range: { min: number; max: number } | null;
  men: SexTypical;
  women: SexTypical;
};

export function buildTypicalValues(input: {
  currentYear: number;
  years: readonly YearSexCount[];
  winners: readonly YearWinner[];
  anomalousYears?: readonly number[];
}): TypicalValues {
  const anomalous = input.anomalousYears ?? DASHBOARD_ANOMALOUS_YEARS;
  const current = input.years.find((row) => row.year === input.currentYear);
  const thisYearMen = current?.men ?? 0;
  const thisYearWomen = current?.women ?? 0;
  const sexTypical = (sex: "M" | "F", thisYearCount: number): SexTypical => {
    const past = input.years.filter(
      (row) => row.year < input.currentYear && !anomalous.includes(row.year),
    );
    const counts = past.map((row) => (sex === "M" ? row.men : row.women));
    const wins = input.winners
      .filter((row) => row.sex === sex && row.year < input.currentYear)
      .sort((a, b) => b.year - a.year);
    const record = wins.reduce<YearWinner | null>(
      (best, row) => (best == null || row.seconds < best.seconds ? row : best),
      null,
    );
    return {
      thisYear: thisYearCount,
      typical: median(counts),
      range: counts.length > 0 ? { min: Math.min(...counts), max: Math.max(...counts) } : null,
      typicalWinSeconds: median(wins.map((row) => row.seconds)),
      recordSeconds: record?.seconds ?? null,
      recordYear: record?.year ?? null,
      lastYearWin: wins[0] ?? null,
    };
  };
  const pastTotals = input.years
    .filter((row) => row.year < input.currentYear && !anomalous.includes(row.year))
    .map((row) => row.men + row.women);
  return {
    thisYear: thisYearMen + thisYearWomen,
    typical: median(pastTotals),
    range:
      pastTotals.length > 0 ? { min: Math.min(...pastTotals), max: Math.max(...pastTotals) } : null,
    men: sexTypical("M", thisYearMen),
    women: sexTypical("F", thisYearWomen),
  };
}
