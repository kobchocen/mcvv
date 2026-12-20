import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bestPerRunner,
  buildHistoryDataset,
  computeHistory,
  filterHistoryRows,
  formatGap,
  hasActiveFilters,
  historyRunnerName,
  historyAge,
  historyQueryParams,
  matchesSearch,
  normalizeSearch,
  parseHistoryQuery,
  rankHistoryRows,
  sortRankedRows,
  type HistoryRow,
} from "./history-core";

// ID: RRRR + 5. znak pohlaví (0–4 muž, 5–9 žena) + pořadí.
function row(
  runnerId: string,
  year: number,
  time: number,
  name: string,
  club = "SK Test",
): HistoryRow {
  return {
    runnerId,
    year,
    time,
    name,
    club,
    clubSlug: null,
    category: "",
    age: historyAge(runnerId, year),
  };
}

const rows: HistoryRow[] = [
  row("19950001", 2015, 900, "Janů Jan", "Hvězda Pardubice"), // muž 20
  row("19950001", 2016, 880, "Janů Jan", "Hvězda Pardubice"), // muž 21, nejlepší
  row("19950001", 2017, 880, "Janů Jan", "Mizuno team"), // muž 22, shoda času
  row("19800002", 2016, 960, "Kovář Jáchym", "Mizuno team"), // muž 36
  row("19800002", 2017, 960, "Kovář Jáchym", "Mizuno team"),
  row("19800003", 2017, 960, "Král Vojtěch", "SK Šumperk"),
  row("19855004", 2016, 1000, "Metelková Táňa", "SK Týniště"), // žena 31
  row("19855004", 2018, 990, "Metelková Táňa", "SK Týniště"),
  row("20105005", 2024, 1100, "Nová Žofie", "—"), // žena 14
];
const data = buildHistoryDataset(rows);

describe("historyAge a rozsahy dat", () => {
  it("věk = rok závodu − rok narození, neplatný rok narození dává null", () => {
    assert.equal(historyAge("19950001", 2016), 21);
    assert.equal(historyAge("xxxx0001", 2016), null);
    assert.equal(historyAge("20300001", 2016), null);
  });
  it("hranice ročníků a věku se berou z dat", () => {
    assert.deepEqual([data.yearMin, data.yearMax, data.ageMin, data.ageMax], [2015, 2024, 14, 37]);
  });
});

describe("parametry URL", () => {
  it("bez parametrů jsou výchozí hodnoty celý rozsah dat a nic se do URL nepíše", () => {
    const query = parseHistoryQuery({}, data);
    assert.equal(query.view, "vsechny");
    assert.deepEqual(
      [query.yearFrom, query.yearTo, query.ageFrom, query.ageTo],
      [2015, 2024, 14, 37],
    );
    assert.deepEqual(historyQueryParams(query, data), {});
  });

  it("čte filtry, hledání, řazení a stránky a zapisuje je zpět v pevném pořadí", () => {
    const raw = {
      zobrazeni: "nejlepsi",
      od: "2016",
      do: "2018",
      vek_od: "20",
      vek_do: "30",
      q: "  janu ",
      razeni: "rok",
      smer: "vzestupne",
      strana_m: "2",
      strana_z: "3",
      pohlavi: "zeny",
    };
    const query = parseHistoryQuery(raw, data);
    assert.equal(query.q, "janu");
    assert.equal(query.direction, "asc");
    assert.deepEqual(historyQueryParams(query, data), {
      zobrazeni: "nejlepsi",
      od: "2016",
      do: "2018",
      vek_od: "20",
      vek_do: "30",
      q: "janu",
      razeni: "rok",
      smer: "vzestupne",
      strana_m: "2",
      strana_z: "3",
      pohlavi: "zeny",
    });
  });

  it("neplatné hodnoty spadnou na výchozí a obrácený rozsah se prohodí", () => {
    const query = parseHistoryQuery(
      { od: "2099", do: "abc", vek_od: "30", vek_do: "20", razeni: "x", strana_m: "-4" },
      data,
    );
    assert.equal(query.yearFrom, 2024);
    assert.equal(query.yearTo, 2024);
    assert.deepEqual([query.ageFrom, query.ageTo], [20, 30]);
    assert.equal(query.sort, "cas");
    assert.equal(query.pageMen, 1);
  });

  it("výchozí směr řazení se do URL nepíše, jiný ano", () => {
    assert.equal(
      historyQueryParams(parseHistoryQuery({ razeni: "rok" }, data), data).smer,
      undefined,
    );
    assert.equal(
      historyQueryParams(parseHistoryQuery({ razeni: "rok", smer: "vzestupne" }, data), data).smer,
      "vzestupne",
    );
  });

  it("aktivní filtry se poznají jen u filtrů, ne u řazení", () => {
    assert.equal(hasActiveFilters(parseHistoryQuery({ razeni: "rok" }, data), data), false);
    assert.equal(hasActiveFilters(parseHistoryQuery({ q: "jan" }, data), data), true);
    assert.equal(hasActiveFilters(parseHistoryQuery({ vek_do: "30" }, data), data), true);
  });
});

describe("hledání běžce nebo klubu", () => {
  it("ignoruje diakritiku, velikost písmen a hledá ve jménu i klubu", () => {
    assert.equal(normalizeSearch("  Janů  JAN "), "janu jan");
    assert.equal(matchesSearch(rows[0]!, "janu"), true);
    assert.equal(matchesSearch(rows[0]!, "JAN pardubice"), true);
    assert.equal(matchesSearch(rows[0]!, "mizuno"), false);
    assert.equal(matchesSearch(rows[3]!, "mizuno"), true);
    assert.equal(matchesSearch(rows[0]!, ""), true);
  });

  it("filtr hledání funguje spolu s filtrem ročníku a věku", () => {
    const base = parseHistoryQuery({}, data);
    const found = filterHistoryRows(rows, { ...base, q: "mizuno" }, data);
    assert.equal(found.length, 3);
    const narrowed = filterHistoryRows(rows, { ...base, q: "mizuno", yearFrom: 2017 }, data);
    assert.deepEqual(
      narrowed.map((r) => r.runnerId),
      ["19950001", "19800002"],
    );
    const byAge = filterHistoryRows(rows, { ...base, q: "mizuno", ageFrom: 30 }, data);
    assert.deepEqual(new Set(byAge.map((r) => r.runnerId)), new Set(["19800002"]));
  });
});

describe("filtry ročníku a věku", () => {
  it("ročník od–do a věk od–do se kombinují (AND)", () => {
    const base = parseHistoryQuery({}, data);
    assert.equal(
      filterHistoryRows(rows, { ...base, yearFrom: 2016, yearTo: 2017 }, data).length,
      6,
    );
    assert.equal(filterHistoryRows(rows, { ...base, ageFrom: 20, ageTo: 22 }, data).length, 3);
    assert.equal(
      filterHistoryRows(
        rows,
        { ...base, yearFrom: 2017, yearTo: 2017, ageFrom: 20, ageTo: 22 },
        data,
      ).length,
      1,
    );
  });

  it("výsledek bez platného věku vypadne jen při aktivním filtru věku", () => {
    const withUnknown = [...rows, { ...row("19700009", 2020, 1200, "Bez Věku"), age: null }];
    const ds = buildHistoryDataset(withUnknown);
    const base = parseHistoryQuery({}, ds);
    assert.equal(filterHistoryRows(withUnknown, base, ds).length, withUnknown.length);
    assert.equal(
      filterHistoryRows(withUnknown, { ...base, ageFrom: ds.ageMin + 1 }, ds).some(
        (r) => r.age === null,
      ),
      false,
    );
  });
});

describe("jen nejlepší čas běžce", () => {
  it("nechá jeden řádek na běžce a při shodě času vezme dřívější ročník", () => {
    const best = bestPerRunner(rows);
    assert.equal(best.length, 5);
    const jan = best.find((r) => r.runnerId === "19950001")!;
    assert.deepEqual([jan.year, jan.time], [2016, 880]);
    assert.equal(best.find((r) => r.runnerId === "19800002")!.year, 2016);
  });

  it("počítá se v rámci aktivních filtrů", () => {
    const base = parseHistoryQuery({ zobrazeni: "nejlepsi", od: "2017" }, data);
    const { men } = computeHistory(data, base);
    const jan = men.rows.find((r) => r.runnerId === "19950001")!;
    assert.equal(jan.year, 2017);
    assert.equal(jan.time, 880);
    const onlyOld = computeHistory(
      data,
      parseHistoryQuery({ zobrazeni: "nejlepsi", do: "2015" }, data),
    );
    assert.deepEqual(
      onlyOld.men.rows.map((r) => [r.runnerId, r.time]),
      [["19950001", 900]],
    );
  });
});

describe("pořadí, ztráta a rozdělení na muže a ženy", () => {
  it("muži a ženy mají každý vlastní pořadí a vlastní nejrychlejšího", () => {
    const { men, women } = computeHistory(data, parseHistoryQuery({}, data));
    assert.equal(men.total, 6);
    assert.equal(women.total, 3);
    assert.equal(men.rows[0]!.rank, 1);
    assert.equal(women.rows[0]!.rank, 1);
    assert.equal(women.rows[0]!.gap, 0);
    assert.ok(men.rows.every((r) => r.runnerId.charAt(4) < "5"));
    assert.ok(women.rows.every((r) => r.runnerId.charAt(4) >= "5"));
  });

  it("shodné časy mají stejné pořadí a další pořadí přeskočí (1, 1, 3)", () => {
    const ranked = rankHistoryRows(rows.filter((r) => r.runnerId.charAt(4) < "5"));
    assert.deepEqual(
      ranked.map((r) => [r.time, r.rank]),
      [
        [880, 1],
        [880, 1],
        [900, 3],
        [960, 4],
        [960, 4],
        [960, 4],
      ],
    );
    assert.equal(ranked[2]!.gap, 20);
  });

  it("ztráta se počítá na nejrychlejší výsledek ve výběru po filtrech", () => {
    const query = parseHistoryQuery({ od: "2017" }, data);
    const { men } = computeHistory(data, query);
    assert.equal(men.rows[0]!.gap, 0);
    assert.equal(men.rows.at(-1)!.gap, 960 - 880);
    assert.equal(formatGap(0), "—");
    assert.equal(formatGap(9), "+0:09");
    assert.equal(formatGap(80), "+1:20");
  });

  it("řazení podle jiného sloupce nemění přidělené pořadí podle času", () => {
    const query = parseHistoryQuery({ razeni: "rok", smer: "vzestupne" }, data);
    const { men } = computeHistory(data, query);
    assert.deepEqual(
      men.rows.map((r) => r.year),
      [...men.rows.map((r) => r.year)].sort((a, b) => a - b),
    );
    const jan2015 = men.rows.find((r) => r.runnerId === "19950001" && r.year === 2015)!;
    assert.equal(jan2015.rank, 3);
  });

  it("řazení podle jména, klubu a věku", () => {
    const ranked = rankHistoryRows(rows.filter((r) => r.runnerId.charAt(4) < "5"));
    assert.equal(sortRankedRows(ranked, "bezec", "asc")[0]!.name, "Janů Jan");
    assert.equal(sortRankedRows(ranked, "bezec", "desc")[0]!.name, "Král Vojtěch");
    assert.equal(sortRankedRows(ranked, "klub", "asc")[0]!.club, "Hvězda Pardubice");
    assert.equal(sortRankedRows(ranked, "vek", "desc")[0]!.age, 37);
  });
});

describe("jméno běžce platné v daném ročníku", () => {
  // Běžkyně se po svatbě přejmenovala: v roce 2015 a 2016 běžela pod dřívějším příjmením,
  // od roku 2018 pod novým; číselník (cis_bezec) drží aktuální jméno.
  const stored: [number, number, string | null][] = [
    [2015, 1071, "Stránská Adéla"],
    [2016, 1076, "Stránská Adéla"],
    [2018, 1048, "Vetchá Adéla"],
  ];
  const renamed: HistoryRow[] = stored.map(([year, time, storedName]) => ({
    ...row(
      "19915009",
      year,
      time,
      historyRunnerName(storedName, "Vetchá Adéla"),
      "Iscarex Česká Třebová",
    ),
    currentName: "Vetchá Adéla",
  }));
  const renamedData = buildHistoryDataset(renamed);

  it("historyRunnerName bere jméno uložené u výsledku, aktuální jen když chybí", () => {
    assert.equal(historyRunnerName("Stránská Adéla", "Vetchá Adéla"), "Stránská Adéla");
    assert.equal(historyRunnerName("  Vetchá   Adéla ", "Vetchá Adéla"), "Vetchá Adéla");
    assert.equal(historyRunnerName(null, "Vetchá Adéla"), "Vetchá Adéla");
    assert.equal(historyRunnerName("", ""), "—");
  });

  it("u každého ročníku svítí příjmení z toho ročníku", () => {
    const { women } = computeHistory(renamedData, parseHistoryQuery({}, renamedData));
    assert.deepEqual(
      women.rows.map((r) => [r.year, r.name]).sort((a, b) => Number(a[0]) - Number(b[0])),
      [
        [2015, "Stránská Adéla"],
        [2016, "Stránská Adéla"],
        [2018, "Vetchá Adéla"],
      ],
    );
  });

  it("v režimu nejlepších časů svítí jméno z ročníku nejlepšího výsledku", () => {
    const { women } = computeHistory(
      renamedData,
      parseHistoryQuery({ zobrazeni: "nejlepsi" }, renamedData),
    );
    assert.deepEqual(
      women.rows.map((r) => [r.year, r.name]),
      [[2018, "Vetchá Adéla"]],
    );
  });

  it("hledání najde běžce podle jména z ročníku i podle aktuálního jména", () => {
    const all = parseHistoryQuery({}, renamedData);
    const byFormer = computeHistory(renamedData, { ...all, q: "stranska" });
    assert.deepEqual(byFormer.women.rows.map((r) => r.year).sort(), [2015, 2016]);
    const byCurrent = computeHistory(renamedData, { ...all, q: "vetcha" });
    assert.deepEqual(byCurrent.women.rows.map((r) => r.year).sort(), [2015, 2016, 2018]);
    assert.equal(matchesSearch(renamed[0]!, "stranska adela"), true);
    assert.equal(matchesSearch(renamed[0]!, "vetcha iscarex"), true);
    // Slova se nemíchají mezi dřívějším a aktuálním jménem.
    assert.equal(matchesSearch(renamed[0]!, "stranska vetcha"), false);
  });

  it("řazení podle jména používá jméno zobrazené u výsledku", () => {
    const ranked = rankHistoryRows(renamed);
    assert.deepEqual(
      sortRankedRows(ranked, "bezec", "asc").map((r) => r.name),
      ["Stránská Adéla", "Stránská Adéla", "Vetchá Adéla"],
    );
  });
});
