import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addUtcDays,
  buildMilestones,
  buildTypicalValues,
  countBySex,
  median,
  summarizeFinance,
  thursdayBeforeRace,
  winnersByYear,
} from "./dashboard";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";

describe("dashboard milestones", () => {
  it("puts drawing and bib printing on the Thursday before the first Sunday", () => {
    assert.equal(thursdayBeforeRace("2026-12-06"), "2026-12-03");
    assert.equal(thursdayBeforeRace("2025-12-07"), "2025-12-04");
    assert.equal(addUtcDays("2026-12-01", -3), "2026-11-28");
  });

  it("marks deadline, today, upcoming and a confirmed draw", () => {
    const items = buildMilestones({
      todayKey: "2026-11-30",
      raceDateKey: "2026-12-06",
      deadlineKey: "2026-11-29",
      drawConfirmed: true,
    });
    assert.deepEqual(
      items.map((item) => [item.id, item.dateKey, item.status, item.days, item.confirmed]),
      [
        ["deadline", "2026-11-29", "done", -1, undefined],
        ["draw", "2026-12-03", "done", 3, true],
        ["bibs", "2026-12-03", "upcoming", 3, undefined],
        ["race", "2026-12-06", "upcoming", 6, undefined],
      ],
    );
    const today = buildMilestones({
      todayKey: "2026-12-06",
      raceDateKey: "2026-12-06",
      deadlineKey: "2026-11-29",
      drawConfirmed: true,
    });
    assert.equal(today.find((item) => item.id === "race")?.status, "today");
  });

  it("omits milestones with an unknown date", () => {
    assert.deepEqual(
      buildMilestones({
        todayKey: "2026-11-30",
        raceDateKey: null,
        deadlineKey: null,
        drawConfirmed: false,
      }),
      [],
    );
  });
});

describe("dashboard finance", () => {
  it("splits paid and unpaid runners and keeps cancelled payments as overpay", () => {
    const summary = summarizeFinance({
      prizeBudget: 8000,
      otherSalesTotal: 400,
      registrations: [
        {
          year: 2026,
          status: ENTRY_STATUS.unpaid,
          confirmedAt: null,
          paid: 200,
          lines: [
            { runnerId: "19900001", fee: 200, created: new Date("2026-10-01") },
            { runnerId: "19900002", fee: 200, created: new Date("2026-10-02") },
          ],
        },
        {
          year: 2026,
          status: ENTRY_STATUS.confirmed,
          confirmedAt: new Date("2026-11-01"),
          paid: 200,
          lines: [{ runnerId: "19950003", fee: 200, created: new Date("2026-09-01") }],
        },
        {
          year: 2026,
          status: ENTRY_STATUS.cancelled,
          confirmedAt: null,
          paid: 150,
          lines: [],
        },
      ],
    });
    assert.equal(summary.registrations, 2);
    assert.equal(summary.runners, 3);
    assert.equal(summary.paidRunners, 2);
    assert.equal(summary.unpaidRunners, 1);
    assert.equal(summary.paidFee, 400);
    assert.equal(summary.unpaidFee, 200);
    assert.equal(summary.overpay, 150);
    assert.equal(summary.paymentsTotal, 550);
    assert.equal(summary.otherSalesTotal, 400);
    assert.equal(summary.income, 950);
    assert.equal(summary.prizeBudget, 8000);
    assert.equal(summary.remainder, 950 - 8000);
    assert.equal(summary.expectedRemainder, 950 + 200 - 8000);
  });
});

describe("dashboard typical values", () => {
  it("counts men and women from runner ids and picks yearly winners", () => {
    assert.deepEqual(countBySex(["19900001", "19905001", "19880002"]), { men: 2, women: 1 });
    const winners = winnersByYear([
      { year: 2025, runnerId: "19900001", time: 1000, runnerName: "Novák" },
      { year: 2025, runnerId: "19900002", time: 900, runnerName: "Rychlý" },
      { year: 2025, runnerId: "19905001", time: 1100, runnerName: "Nováková" },
      { year: 2024, runnerId: "19900002", time: 0, runnerName: "Neplatný" },
    ]);
    assert.deepEqual(
      winners.sort((a, b) => a.sex.localeCompare(b.sex)),
      [
        { year: 2025, sex: "F", seconds: 1100, name: "Nováková" },
        { year: 2025, sex: "M", seconds: 900, name: "Rychlý" },
      ],
    );
  });

  it("uses the median of past years and ignores the covid year", () => {
    assert.equal(median([]), null);
    assert.equal(median([3]), 3);
    assert.equal(median([1, 3, 10]), 3);
    assert.equal(median([2, 4]), 3);
    const typical = buildTypicalValues({
      currentYear: 2026,
      years: [
        { year: 2020, men: 10, women: 5 },
        { year: 2023, men: 200, women: 80 },
        { year: 2024, men: 220, women: 90 },
        { year: 2025, men: 240, women: 100 },
        { year: 2026, men: 150, women: 70 },
      ],
      winners: [
        { year: 2023, sex: "M", seconds: 980, name: "A" },
        { year: 2024, sex: "M", seconds: 940, name: "B" },
        { year: 2025, sex: "M", seconds: 960, name: "C" },
        { year: 2023, sex: "F", seconds: 1100, name: "X" },
        { year: 2025, sex: "F", seconds: 1080, name: "Z" },
      ],
    });
    assert.equal(typical.thisYear, 220);
    assert.equal(typical.typical, 310);
    assert.deepEqual(typical.range, { min: 280, max: 340 });
    assert.equal(typical.men.thisYear, 150);
    assert.equal(typical.men.typical, 220);
    assert.equal(typical.men.typicalWinSeconds, 960);
    assert.equal(typical.men.recordSeconds, 940);
    assert.equal(typical.men.recordYear, 2024);
    assert.equal(typical.men.lastYearWin?.name, "C");
    assert.equal(typical.women.typical, 90);
    assert.equal(typical.women.lastYearWin?.year, 2025);
    assert.equal(typical.women.typicalWinSeconds, 1090);
  });
});
