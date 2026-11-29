import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  nextStarterSoundWhen,
  parseStarterSoundWhen,
  soundStartTimes,
  upcomingStartSlots,
} from "./starter-sound-when";

describe("starter sound when", () => {
  it("cycles off → when_due → always → off", () => {
    assert.equal(nextStarterSoundWhen("off"), "when_due");
    assert.equal(nextStarterSoundWhen("when_due"), "always");
    assert.equal(nextStarterSoundWhen("always"), "off");
    assert.equal(parseStarterSoundWhen("nope"), "when_due");
  });

  it("aligns empty slots to the start zero", () => {
    const zero = 1_000_000;
    const slots = upcomingStartSlots({
      zeroMs: zero,
      intervalS: 15,
      nowMs: zero + 15_000 + 200,
      windowS: 8,
    });
    assert.ok(slots.includes(zero + 15_000));
    // 30 s je mimo 8s okno od now
    assert.ok(!slots.includes(zero + 30_000));
    assert.ok(slots.every((slot) => (slot - zero) % 15_000 === 0));
  });

  it("plays only due starts, or every slot when always", () => {
    const zero = 1_000_000;
    const now = zero + 200;
    assert.deepEqual(
      soundStartTimes({ when: "off", dueStarts: [zero], zeroMs: zero, intervalS: 15, nowMs: now }),
      [],
    );
    assert.deepEqual(
      soundStartTimes({
        when: "when_due",
        dueStarts: [zero, zero],
        zeroMs: zero,
        intervalS: 15,
        nowMs: now,
      }),
      [zero],
    );
    const always = soundStartTimes({
      when: "always",
      dueStarts: [],
      zeroMs: zero,
      intervalS: 15,
      nowMs: now,
    });
    assert.ok(always.includes(zero) || always.includes(zero + 15_000));
  });
});
