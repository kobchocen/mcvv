import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import type { RawResult } from "./core";
import {
  computeYearInNumbers,
  HISTOGRAM_END,
  veteranThreshold,
  yearNumbersOf,
  type YearNumbers,
} from "./year-in-numbers";

/**
 * Anonymizovaný snímek výsledků PROD 1993–2026 (bez jmen; ID drží rok narození a pohlaví,
 * klub je neprůhledný klíč, "" = bez klubu). Čísla níže jsou z karuselu „34. ročník v číslech“
 * a z tabulky návrhu (vypocty-vsechny-rocniky.txt).
 */
function loadFixture(): RawResult[] {
  const text = readFileSync(new URL("./fixtures/results-anon.csv", import.meta.url), "utf8");
  return text
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const [year, runnerId, time, club] = line.split(";");
      return {
        year: Number(year),
        runnerId,
        time: Number(time),
        runnerName: null,
        clubId: club || "000",
        clubName: club,
      };
    });
}

const ALL = computeYearInNumbers(loadFixture());
const of = (year: number): YearNumbers => {
  const entry = yearNumbersOf(ALL, year);
  assert.ok(entry, `ročník ${year}`);
  return entry;
};
const mmss = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

describe("computeYearInNumbers – karusel 2026", () => {
  const y = of(2026);
  it("D1 účast 315, o 49 víc než 2025, muži 229, ženy 86", () => {
    assert.equal(y.participants.total, 315);
    assert.equal(y.participants.total - (y.participants.previous ?? 0), 49);
    assert.deepEqual(y.participants.bySex, { M: 229, F: 86 });
    assert.equal(y.previousYear, 2025);
    assert.equal(y.edition, 34);
  });
  it("D2 nováčci 78", () => {
    assert.equal(y.newcomers.total, 78);
    assert.equal(y.newcomers.previous, 48);
  });
  it("D3 osobní rekordy 148 (bez prvních startů 70)", () => {
    assert.equal(y.personalRecords.total, 148);
    assert.equal(y.personalRecords.withoutFirstStarts, 70);
  });
  it("D4 průměr 25:29, o 58 s rychleji než loni", () => {
    assert.equal(mmss(y.averageTime.all), "25:29");
    assert.equal(y.averageTime.all - (y.averageTime.previous ?? 0), -58);
    assert.equal(mmss(y.averageTime.bySex.M ?? 0), "24:44");
    assert.equal(mmss(y.averageTime.bySex.F ?? 0), "27:31");
  });
  it("D5 0 traťových rekordů, platí 14:45 a 17:28 z 2018", () => {
    assert.equal(y.courseRecords.broken, 0);
    assert.equal(mmss(y.courseRecords.bySex.M!.time), "14:45");
    assert.equal(mmss(y.courseRecords.bySex.F!.time), "17:28");
    assert.deepEqual(y.courseRecords.bySex.M!.years, [2018]);
    assert.deepEqual(y.courseRecords.bySex.F!.years, [2018]);
  });
  it("D6 8 rekordů dle věku (5 žen, 3 muži, 1 nový věk)", () => {
    assert.equal(y.ageRecords.total, 8);
    assert.deepEqual(y.ageRecords.bySex, { M: 3, F: 5 });
    assert.equal(y.ageRecords.firstAges, 1);
  });
  it("D7 2 běžci se všemi ročníky", () => {
    assert.equal(y.allEditions.count, 2);
    assert.equal(y.allEditions.runners.length, 2);
  });
  it("D8 56 veteránů s prahem 18 (47 mužů, 9 žen)", () => {
    assert.equal(y.veterans.threshold, 18);
    assert.equal(y.veterans.total, 56);
    assert.deepEqual(y.veterans.bySex, { M: 47, F: 9 });
  });
  it("D9 nejmladší 5 let (45:07), nejstarší 77 let (29:11)", () => {
    assert.equal(y.youngest?.age, 5);
    assert.equal(mmss(y.youngest!.time), "45:07");
    assert.equal(y.oldest?.age, 77);
    assert.equal(mmss(y.oldest!.time), "29:11");
  });
  it("D10 27 % žen", () => {
    assert.equal(y.participants.womenPercent, 27);
  });
  it("D11 177 z 315 za klub se 3+ finišery, 116 klubů", () => {
    assert.equal(y.clubs.inLargeClubs, 177);
    assert.equal(y.clubs.clubs, 116);
    assert.equal(y.clubs.percent, 56);
  });
});

describe("computeYearInNumbers – vzorky z tabulky návrhu", () => {
  // rok, účast, M, Ž, Ž%, nováčci, OR, průměr, TR padly, rekordy věku, všechny ročníky,
  // práh veteránů, veteráni, nejmladší, nejstarší
  const rows: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    string,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ][] = [
    [1993, 18, 17, 1, 6, 18, 18, "24:45", 0, 12, 18, 1, 18, 12, 50],
    [2010, 201, 141, 60, 30, 41, 72, "26:39", 0, 5, 3, 10, 39, 9, 64],
    [2025, 266, 198, 68, 26, 48, 97, "26:27", 0, 6, 2, 17, 57, 4, 76],
  ];
  for (const [year, n, m, f, pct, newc, pr, avg, cr, ages, all, thr, vet, young, old] of rows) {
    it(`ročník ${year}`, () => {
      const y = of(year);
      assert.equal(y.participants.total, n);
      assert.deepEqual(y.participants.bySex, { M: m, F: f });
      assert.equal(y.participants.womenPercent, pct);
      assert.equal(y.newcomers.total, newc);
      assert.equal(y.personalRecords.total, pr);
      assert.equal(mmss(y.averageTime.all), avg);
      assert.equal(y.courseRecords.broken, cr);
      assert.equal(y.ageRecords.total, ages);
      assert.equal(y.allEditions.count, all);
      assert.equal(y.veterans.threshold, thr);
      assert.equal(y.veterans.total, vet);
      assert.equal(y.youngest?.age, young);
      assert.equal(y.oldest?.age, old);
    });
  }

  it("1993 se s ničím neporovnává", () => {
    const y = of(1993);
    assert.equal(y.previousYear, null);
    assert.equal(y.participants.previous, null);
    assert.equal(y.newcomers.previous, null);
    assert.equal(y.averageTime.previous, null);
    assert.equal(y.charts.returning.M.newcomers + y.charts.returning.F.newcomers, 18);
  });

  it("2010: kluby 150 z 201 (51 klubů), účast o 79 méně než 2009", () => {
    const y = of(2010);
    assert.equal(y.clubs.inLargeClubs, 150);
    assert.equal(y.clubs.clubs, 51);
    assert.equal(y.participants.previous, 280);
    assert.equal(y.averageTime.all - (y.averageTime.previous ?? 0), 93);
  });
});

describe("computeYearInNumbers – grafy a pravidla", () => {
  it("G3 řada obsahuje všech 34 ročníků", () => {
    assert.equal(ALL.series.length, 34);
    assert.equal(ALL.firstYear, 1993);
    assert.equal(ALL.lastYear, 2026);
    assert.equal(ALL.series.at(-1)?.total, 315);
  });
  it("G1 histogram sečte všechny výsledky a končí sloupcem 60+", () => {
    for (const y of ALL.years) {
      const sum = y.charts.histogram.reduce((s, bin) => s + bin.bySex.M + bin.bySex.F, 0);
      assert.equal(sum, y.participants.total);
      assert.equal(y.charts.histogram.at(-1)?.from, HISTOGRAM_END);
    }
  });
  it("G2 pyramida a G5 rozdělení sedí na účast mužů a žen", () => {
    for (const y of ALL.years) {
      for (const sex of ["M", "F"] as const) {
        const pyramid = y.charts.pyramid.reduce((s, band) => s + band.bySex[sex], 0);
        assert.equal(pyramid, y.participants.bySex[sex]);
        const r = y.charts.returning[sex];
        assert.equal(r.newcomers + r.previousYear + r.comeback, y.participants.bySex[sex]);
        assert.equal(r.newcomers, y.newcomers.bySex[sex]);
      }
    }
  });
  it("G7 pásmo s méně než 5 běžci nemá průměr", () => {
    for (const y of ALL.years) {
      for (const group of [...y.charts.ageGroups.M, ...y.charts.ageGroups.F]) {
        assert.equal(group.average === null, group.count < 5);
      }
    }
  });
  it("G8 odstupy: vítěz 0, prvních nejvýš 10", () => {
    const gaps = of(2026).charts.gaps;
    assert.equal(gaps.M[0].behindWinner, 0);
    assert.equal(gaps.M.length, 10);
    assert.equal(mmss(gaps.M[0].time), "15:10");
    assert.equal(mmss(gaps.F[0].time), "18:20");
    for (let i = 1; i < gaps.M.length; i += 1) {
      assert.equal(gaps.M[i].behindPrevious, gaps.M[i].time - gaps.M[i - 1].time);
    }
  });
  it("G4 nejvýš 10 klubů seřazených podle počtu", () => {
    const clubs = of(2026).charts.topClubs;
    assert.equal(clubs.length, 10);
    assert.equal(clubs[0].total, 33);
    for (let i = 1; i < clubs.length; i += 1) assert.ok(clubs[i - 1].total >= clubs[i].total);
  });
  it("práh veteránů = víc než polovina ročníků (jako /statistiky/veterani)", () => {
    assert.equal(veteranThreshold(1), 1);
    assert.equal(veteranThreshold(4), 3);
    assert.equal(veteranThreshold(33), 17);
    assert.equal(veteranThreshold(34), 18);
  });
});
