import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { parseRevokedBefore, simBlocked } from "./access-core";
import { parseSimForm } from "./form-core";
import type { SimToken } from "./token-core";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const token: SimToken = { v: 1, y: 2025, t0: 1_000, z: 5_000, s: 5, e: 9_000 };

describe("simulace – administrace", () => {
  it("formulář: ročník čtyřmístný v rozsahu, zrychlení jen 1/2/5/10, jinak 1×", () => {
    assert.deepEqual(parseSimForm("2025", "10"), { ok: true, year: 2025, speed: 10 });
    assert.deepEqual(parseSimForm(" 2024 ", "5×"), { ok: true, year: 2024, speed: 5 });
    assert.deepEqual(parseSimForm("2025", "3"), { ok: true, year: 2025, speed: 1 });
    assert.deepEqual(parseSimForm("2025", null), { ok: true, year: 2025, speed: 1 });
    for (const bad of [null, "", "abc", "25", "20250", "1900", "2025; DROP", "-2025"]) {
      assert.deepEqual(parseSimForm(bad, "1"), { ok: false, error: "bad_year" }, String(bad));
    }
  });

  it("Ukončit: tokeny spuštěné před zápisem končí, novější běží", () => {
    assert.equal(parseRevokedBefore(null), null);
    assert.equal(parseRevokedBefore("x"), null);
    assert.equal(parseRevokedBefore("0"), null);
    assert.equal(parseRevokedBefore(" 1500 "), 1500);
    assert.equal(simBlocked(token, { revokedBeforeMs: null, raceDay: false }), false);
    assert.equal(simBlocked(token, { revokedBeforeMs: 999, raceDay: false }), false);
    assert.equal(simBlocked(token, { revokedBeforeMs: 1_000, raceDay: false }), true);
    assert.equal(simBlocked(token, { revokedBeforeMs: 5_000, raceDay: false }), true);
  });

  it("v den ostrého závodu simulace skončí i běžící", () => {
    assert.equal(simBlocked(token, { revokedBeforeMs: null, raceDay: true }), true);
  });

  it("stránka a akce chrání právo raceControl.testRun, simulace nic nezapisuje do dat", () => {
    const page = read("src/app/[locale]/admin/den-zavodu/simulace/page.tsx");
    assert.ok(page.includes('requireSection("raceControl.testRun", "read")'));
    assert.ok(page.includes("isRaceDay("), "chybí blokace v den závodu");
    assert.ok(page.includes("years[0]"), "výchozí ročník = poslední");
    const actions = read("src/lib/admin/sim-actions.ts");
    assert.equal(actions.match(/requireSection\("raceControl.testRun", "write"\)/g)?.length, 2);
    // jediný zápis: čas „Ukončit“ v nastavení
    assert.equal(actions.match(/prisma\.\w+\.(upsert|create|update|delete)/g)?.length, 1);
    assert.ok(actions.includes("SIM_REVOKED_KEY"));
  });
});
