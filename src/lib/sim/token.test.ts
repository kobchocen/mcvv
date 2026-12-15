import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { signSimToken, verifySimToken } from "./token";
import {
  parseSimPayload,
  parseSimSpeed,
  planSimToken,
  realAtVirtual,
  simState,
  virtualNowMs,
} from "./token-core";

const SECRET = "test-secret-0123456789abcdef0123456789abcdef";
const ZERO = Date.UTC(2025, 11, 7, 9, 15); // 10:15 Praha
const NOW = Date.UTC(2026, 11, 14, 18, 0);

describe("token simulace", () => {
  const plan = planSimToken({
    year: 2025,
    zeroMs: ZERO,
    virtualEndMs: ZERO + 7_880_000,
    speed: 10,
    nowMs: NOW,
  });

  it("konec = doběh posledního + 5 min přepočtený zrychlením", () => {
    assert.equal(plan.t0, NOW);
    assert.equal(plan.z, ZERO);
    assert.equal(plan.e, NOW + 788_000);
  });

  it("virtuální čas startuje v nule ročníku a běží zrychleně", () => {
    assert.equal(virtualNowMs(plan, NOW), ZERO);
    assert.equal(virtualNowMs(plan, NOW + 1000), ZERO + 10_000);
    assert.equal(realAtVirtual(plan, ZERO + 10_000), NOW + 1000);
    assert.equal(simState(plan, plan.e - 1), "running");
    assert.equal(simState(plan, plan.e), "ended");
  });

  it("podepsaný token projde, změněný nebo cizí ne", () => {
    const raw = signSimToken(plan, SECRET);
    assert.deepEqual(verifySimToken(raw, SECRET, NOW + 5), { ok: true, token: plan });
    const [body, sig] = raw.split(".");
    const forged = Buffer.from(JSON.stringify({ ...plan, s: 1 })).toString("base64url");
    assert.deepEqual(verifySimToken(forged + "." + sig, SECRET, NOW), {
      ok: false,
      reason: "invalid",
    });
    assert.equal(verifySimToken(raw, "jiny-secret-0123456789abcdef0123456789", NOW).ok, false);
    assert.equal(verifySimToken(body, SECRET, NOW).ok, false);
    assert.equal(verifySimToken(raw + ".x", SECRET, NOW).ok, false);
    assert.equal(verifySimToken(raw, undefined, NOW).ok, false);
    assert.deepEqual(verifySimToken(null, SECRET, NOW), { ok: false, reason: "missing" });
  });

  it("po konci token neplatí (simulace se sama ukončí)", () => {
    const raw = signSimToken(plan, SECRET);
    assert.deepEqual(verifySimToken(raw, SECRET, plan.e), {
      ok: false,
      reason: "ended",
      token: plan,
    });
  });

  it("obsah tokenu se ověřuje (ročník, zrychlení, časy)", () => {
    assert.equal(parseSimPayload({ ...plan, y: 9026 }), null);
    assert.equal(parseSimPayload({ ...plan, s: 3 }), null);
    assert.equal(parseSimPayload({ ...plan, e: plan.t0 }), null);
    assert.equal(parseSimPayload({ ...plan, v: 2 }), null);
    assert.equal(parseSimPayload("x"), null);
  });

  it("zrychlení z formuláře", () => {
    assert.equal(parseSimSpeed("5"), 5);
    assert.equal(parseSimSpeed("10×"), 10);
    assert.equal(parseSimSpeed("2x"), 2);
    assert.equal(parseSimSpeed("3"), 1);
    assert.equal(parseSimSpeed(undefined), 1);
  });
});
