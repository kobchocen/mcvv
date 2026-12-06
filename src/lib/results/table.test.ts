import assert from "node:assert/strict";
import { test } from "node:test";

import { formatStations, parseStations } from "@/lib/live/stations";

import {
  detailLine,
  pickSplitTimes,
  pickSplits,
  publicSplitDefsForYear,
  SPLIT_IDS,
  splitsLine,
  splitTimesLine,
  visibleSplitDefs,
  yearHasSplits,
} from "./table";

const labels = { split1: "M1", split2: "M2" };

test("pickSplits takes split 1 and 3 and ignores the rest", () => {
  assert.deepEqual(
    pickSplits([
      { split: "3", time: 1501 },
      { split: "1", time: 754 },
      { split: "9", time: 2000 },
    ]),
    { split1: 754, split2: 1501 },
  );
  assert.deepEqual(pickSplits([]), { split1: null, split2: null });
});

test("splitsLine lists only the splits a runner has", () => {
  assert.equal(splitsLine({ split1: 754, split2: 1501 }, labels), "M1 12:34 · M2 25:01");
  assert.equal(splitsLine({ split1: null, split2: 1501 }, labels), "M2 25:01");
  assert.equal(splitsLine({ split1: null, split2: null }, labels), "");
});

test("detailLine appends the category with rank in the overall view", () => {
  assert.equal(detailLine("SK Chocen"), "SK Chocen");
  assert.equal(detailLine("SK Chocen", "M40 (3.)"), "SK Chocen · M40 (3.)");
});

test("yearHasSplits hides the toggle for years without split data", () => {
  assert.equal(yearHasSplits(0), false);
  assert.equal(yearHasSplits(12), true);
});

// 2026: seven stations, three of them public (course order differs from the entry order)
const stations2026 = parseStations(
  [
    "1=Sutina | 4 | interní",
    "3=2.kop | 13 | veřejný",
    "5=Forman | 27 | veřejný",
    "6=Hřebínek | 33 | interní",
    "7=eS | 37 | veřejný",
    "8=Brod | 41 | interní",
    "a=Louka | 20 | interní",
  ].join("\n"),
);

test("editions up to 2025 keep the two legacy splits, whatever the station settings are", () => {
  for (const year of [2006, 2019, 2020, 2025]) {
    assert.deepEqual(
      publicSplitDefsForYear(year, { stations: stations2026, max: 3 }),
      SPLIT_IDS.map((code) => ({ code, label: null, position: null })),
    );
    assert.deepEqual(
      publicSplitDefsForYear(year),
      SPLIT_IDS.map((code) => ({ code, label: null, position: null })),
    );
  }
});

test("from 2026 the public stations are the columns, in course order, with name and position", () => {
  assert.deepEqual(publicSplitDefsForYear(2026, { stations: stations2026, max: 3 }), [
    { code: "3", label: "2.kop", position: 13 },
    { code: "5", label: "Forman", position: 27 },
    { code: "7", label: "eS", position: 37 },
  ]);
  // the public maximum caps the columns, and never above three
  assert.equal(publicSplitDefsForYear(2026, { stations: stations2026, max: 2 }).length, 2);
  assert.equal(publicSplitDefsForYear(2026, { stations: stations2026, max: 0 }).length, 0);
  const many = parseStations(
    ["1=A | 1 | v", "2=B | 2 | v", "3=C | 3 | v", "4=D | 4 | v"].join("\n"),
  );
  assert.equal(publicSplitDefsForYear(2027, { stations: many, max: 9 }).length, 3);
});

test("future editions without a station config fall back to the default 1,3 km / 2,7 km", () => {
  assert.deepEqual(
    publicSplitDefsForYear(2027).map((d) => [d.code, d.label, d.position]),
    [
      ["1", "1,3 km", 13],
      ["3", "2,7 km", 27],
    ],
  );
  // round trip through the settings format keeps public flags
  const again = parseStations(formatStations(stations2026));
  assert.deepEqual(
    publicSplitDefsForYear(2026, { stations: again, max: 3 }).map((d) => d.code),
    ["3", "5", "7"],
  );
});

test("visibleSplitDefs drops columns without any time (2020: no columns)", () => {
  const legacy = publicSplitDefsForYear(2020);
  assert.deepEqual(visibleSplitDefs(legacy, new Set(["9"])), []);
  assert.equal(visibleSplitDefs(legacy, new Set(["1", "3", "9"])).length, 2);
  const defs = publicSplitDefsForYear(2026, { stations: stations2026, max: 3 });
  assert.deepEqual(
    visibleSplitDefs(defs, new Set(["3", "7", "9"])).map((d) => d.code),
    ["3", "7"],
  );
});

test("pickSplitTimes follows the order of the columns and ignores other stations", () => {
  const defs = publicSplitDefsForYear(2026, { stations: stations2026, max: 3 });
  const runner = [
    { split: "1", time: 117 },
    { split: "7", time: 560 },
    { split: "3", time: 354 },
    { split: "9", time: 910 },
  ];
  assert.deepEqual(pickSplitTimes(runner, defs), [354, null, 560]);
  assert.deepEqual(pickSplitTimes(runner, publicSplitDefsForYear(2025)), [117, 354]);
  assert.deepEqual(pickSplitTimes([], defs), [null, null, null]);
  assert.deepEqual(pickSplitTimes(runner, []), []);
});

test("splitTimesLine lists the times of any number of columns", () => {
  const cols = [
    { header: "2.kop", short: "2.kop", km: "1,3 km" },
    { header: "Forman", short: "Forman", km: "2,7 km" },
    { header: "eS", short: "eS", km: "3,7 km" },
  ];
  assert.equal(
    splitTimesLine([354, 593, 754], cols),
    "2.kop\u00A05:54 · Forman\u00A09:53 · eS\u00A012:34",
  );
  assert.equal(splitTimesLine([null, 593, null], cols), "Forman\u00A09:53");
  assert.equal(splitTimesLine([null, null, null], cols), "");
  assert.equal(splitTimesLine([354], []), "");
});
