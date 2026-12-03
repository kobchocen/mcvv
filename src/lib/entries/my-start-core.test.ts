import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_START_MODEL } from "@/lib/race/start-time";

import { myStartInfoByRunner } from "./my-start-core";

const model = { ...DEFAULT_START_MODEL, organizerZeroSeconds: 8 * 3600 };
const lines = [
  { runnerId: "19750101", bib: 1 },
  { runnerId: "19580202", bib: 42 },
  { runnerId: "19800303", bib: 601 },
  { runnerId: "19900404", bib: null },
  { runnerId: "19910505", bib: 0 },
  { runnerId: "19920606", bib: 77 },
];
const paid = new Set(["19750101", "19580202", "19800303", "19900404", "19910505"]);

test("nezveřejněná startovka nevrací nic (číslo ani čas)", () => {
  assert.deepEqual(myStartInfoByRunner({ published: false, model, lines, paid }), {});
});

test("zveřejněná startovka: pořadatel od 8:00, běžný interval, 2. start", () => {
  const info = myStartInfoByRunner({ published: true, model, lines, paid });
  assert.deepEqual(info["19750101"], { bib: 1, startTime: "08:00:00" });
  // č. 42: nula ročníku 10:15:00 + 41 × 15 s
  assert.deepEqual(info["19580202"], { bib: 42, startTime: "10:25:15" });
  // č. 601 startuje zároveň s č. 1 (druhý start, pořadatelská nula)
  assert.deepEqual(info["19800303"], { bib: 601, startTime: "08:00:00" });
});

test("bez čísla, s nulovým číslem nebo bez platby se nic neukazuje", () => {
  const info = myStartInfoByRunner({ published: true, model, lines, paid });
  assert.equal(info["19900404"], undefined);
  assert.equal(info["19910505"], undefined);
  assert.equal(info["19920606"], undefined);
});
