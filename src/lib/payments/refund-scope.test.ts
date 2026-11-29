import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

describe("FIFO a auto-storno nesahají na starší ročníky", () => {
  it("standard-pay-job bere jen ročník z currentRaceYear", () => {
    const src = read("src/lib/slots/standard-pay-job.ts");
    assert.match(src, /const race = await currentRaceYear\(\)/);
    assert.match(
      src,
      /where: \{ year, status: \{ in: \[ENTRY_STATUS\.unpaid, ENTRY_STATUS\.partial\] \} \}/,
    );
    assert.match(src, /prisma\.payment\.findMany\(\{ where: \{ year \}/);
  });

  it("late-pay-job bere jen ročník z currentRaceYear", () => {
    const src = read("src/lib/slots/late-pay-job.ts");
    assert.match(src, /const \{ year, slots \} = await currentRaceYear\(\)/);
    assert.match(src, /where: \{ year, slot: "late" \}/);
    assert.match(src, /prisma\.payment\.findMany\(\{ where: \{ year \}/);
  });

  it("paidRunnerIds a přepočet stavu se ptají jen na zadaný rok", () => {
    const src = read("src/lib/entries/status.ts");
    assert.match(src, /export async function paidRunnerIds\(\s*year: number/);
    assert.match(
      src,
      /export async function recalculateRegistrationStatus\(year: number, id: number\)/,
    );
    assert.match(
      src,
      /where: \{ year, \.\.\.\(ids \? \{ id: \{ in: \[\.\.\.ids\] \} \} : \{\}\) \}/,
    );
  });
});
