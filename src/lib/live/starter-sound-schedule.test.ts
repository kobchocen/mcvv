import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cuesFor } from "./starter-core";
import {
  SOUND_CLOCK_RESYNC_MS,
  SOUND_LATE_TOLERANCE_MS,
  SOUND_LOOKAHEAD_MS,
  SOUND_PRUNE_AFTER_MS,
  cueScheduleKey,
  planStarterCues,
  pruneCueKeys,
  shouldRescheduleOnClockShift,
  startMsFromCueKey,
} from "./starter-sound-schedule";

const START = 10_000_000;
const SOUND = "beep" as const;
const WHEN = "when_due";

function plan(nowMs: number, extra: Partial<Parameters<typeof planStarterCues>[0]> = {}) {
  return planStarterCues({
    nowMs,
    starts: [START],
    sound: SOUND,
    soundWhen: WHEN,
    existingKeys: [],
    ...extra,
  });
}

describe("starter sound lookahead schedule", () => {
  it("schedules the full beep countdown with exact 1000 ms spacing", () => {
    const nowMs = START - 6_000;
    const result = plan(nowMs);
    assert.equal(result.schedule.length, 6);
    assert.deepEqual(
      result.schedule.map((item) => item.cue.at),
      cuesFor(SOUND, START).map((cue) => cue.at),
    );
    const delays = result.schedule.map((item) => item.delayMs);
    assert.deepEqual(delays, [1_000, 2_000, 3_000, 4_000, 5_000, 6_000]);
    for (let i = 1; i < result.schedule.length; i += 1) {
      assert.equal(result.schedule[i]!.cue.at - result.schedule[i - 1]!.cue.at, 1_000);
      assert.equal(result.schedule[i]!.delayMs - result.schedule[i - 1]!.delayMs, 1_000);
    }
    assert.equal(result.schedule[0]!.cue.kind, "short");
    assert.equal(result.schedule.at(-1)?.cue.kind, "long");
    assert.equal(result.schedule.at(-1)?.delayMs, 6_000);
    assert.deepEqual(result.keep, []);
    assert.deepEqual(result.cancel, []);
    assert.deepEqual(result.skipLate, []);
  });

  it("does not schedule cues beyond the lookahead horizon", () => {
    const nowMs = START - SOUND_LOOKAHEAD_MS - 2_500;
    const result = plan(nowMs);
    // cues at −5…0 s: delays 2.5, 3.5, 4.5, 5.5, 6.5, 7.5? wait
    // first cue at START-5000, delay = (START-5000) - (START-8000-2500) = 5500
    // last cue at START, delay = 10500 > 8000, skipped
    assert.ok(result.schedule.length > 0);
    assert.ok(result.schedule.every((item) => item.delayMs <= SOUND_LOOKAHEAD_MS));
    assert.ok(!result.schedule.some((item) => item.cue.kind === "long"));
    const later = plan(START - 6_000);
    assert.equal(later.schedule.at(-1)?.cue.kind, "long");
  });

  it("never replays a cue more than the late tolerance in the past", () => {
    const late = plan(START - 5_000 + SOUND_LATE_TOLERANCE_MS + 1);
    // first short (−5 s) is 51 ms in the past
    assert.equal(late.skipLate.length, 1);
    assert.equal(late.skipLate[0]?.cue.at, START - 5_000);
    assert.ok(late.schedule.every((item) => item.cue.at !== START - 5_000));
    assert.ok(late.schedule.every((item) => item.delayMs >= -SOUND_LATE_TOLERANCE_MS));

    const barelyOk = plan(START - 5_000 + SOUND_LATE_TOLERANCE_MS);
    assert.equal(barelyOk.skipLate.length, 0);
    assert.equal(barelyOk.schedule[0]?.cue.at, START - 5_000);
    assert.equal(barelyOk.schedule[0]?.delayMs, -SOUND_LATE_TOLERANCE_MS);
  });

  it("does not schedule the same key twice", () => {
    const first = plan(START - 6_000);
    const keys = first.schedule.map((item) => item.key);
    assert.equal(new Set(keys).size, keys.length);
    const second = plan(START - 5_500, { existingKeys: keys });
    assert.deepEqual(second.schedule, []);
    assert.deepEqual(second.keep, keys);
    assert.deepEqual(second.cancel, []);
  });

  it("cancels cues for a start that left the queue and does not keep them", () => {
    const existing = plan(START - 6_000).schedule.map((item) => item.key);
    const nextStart = START + 30_000;
    const result = plan(START - 6_000, {
      starts: [nextStart],
      existingKeys: existing,
    });
    assert.deepEqual(result.cancel.sort(), [...existing].sort());
    assert.ok(result.keep.every((key) => !existing.includes(key)));
    assert.ok(result.schedule.every((item) => item.startMs === nextStart));
  });

  it("on clock resync cancels unplayed cues and re-schedules them at new delays", () => {
    const first = plan(START - 6_000);
    const existing = first.schedule.map((item) => item.key);
    const shiftedNow = START - 6_000 + 80;
    const result = plan(shiftedNow, { existingKeys: existing, rescheduleExisting: true });
    assert.deepEqual(result.cancel.sort(), [...existing].sort());
    assert.deepEqual(result.keep, []);
    assert.equal(result.schedule.length, 6);
    for (let i = 1; i < result.schedule.length; i += 1) {
      assert.equal(result.schedule[i]!.delayMs - result.schedule[i - 1]!.delayMs, 1_000);
    }
    assert.equal(result.schedule[0]!.delayMs, first.schedule[0]!.delayMs - 80);
    // already-played (too late) keys stay kept, never replayed
    const afterStart = plan(START + SOUND_LATE_TOLERANCE_MS + 10, {
      existingKeys: existing,
      rescheduleExisting: true,
    });
    assert.deepEqual(afterStart.schedule, []);
    assert.deepEqual(afterStart.keep.sort(), [...existing].sort());
    assert.deepEqual(afterStart.cancel, []);
  });

  it("prunes only keys whose start is older than 60 s, never the current countdown", () => {
    const nowMs = START;
    const current = cuesFor(SOUND, START).map((_, index) =>
      cueScheduleKey(START, index, SOUND, WHEN),
    );
    const recent = cueScheduleKey(START - 59_000, 0, SOUND, WHEN);
    const old = cueScheduleKey(START - SOUND_PRUNE_AFTER_MS - 1, 0, SOUND, WHEN);
    const older = cueScheduleKey(START - 120_000, 5, SOUND, WHEN);
    const future = cueScheduleKey(START + 30_000, 0, SOUND, WHEN);
    const { keep, drop } = pruneCueKeys([...current, recent, old, older, future], nowMs);
    assert.deepEqual(drop.sort(), [old, older].sort());
    assert.deepEqual(keep.sort(), [...current, recent, future].sort());
    assert.ok(current.every((key) => keep.includes(key)));
  });

  it("does not wipe the whole set the way the old size > 500 clear did", () => {
    const nowMs = START;
    const keys = Array.from({ length: 600 }, (_, i) =>
      cueScheduleKey(START - 90_000 + (i % 3) * 1_000, i % 6, SOUND, WHEN),
    );
    // those starts are 90 s ago → all dropped; add a live start that must survive
    const live = cuesFor(SOUND, START).map((_, index) => cueScheduleKey(START, index, SOUND, WHEN));
    const { keep, drop } = pruneCueKeys([...keys, ...live], nowMs);
    assert.equal(drop.length, keys.length);
    assert.deepEqual(keep, live);
  });

  it("parses the start timestamp out of the schedule key", () => {
    const key = cueScheduleKey(START, 3, SOUND, WHEN);
    assert.equal(startMsFromCueKey(key), START);
    assert.equal(startMsFromCueKey("not-a-key"), null);
  });

  it("detects a clock-offset jump at the resync threshold", () => {
    assert.equal(shouldRescheduleOnClockShift(null, 40), false);
    assert.equal(shouldRescheduleOnClockShift(0, SOUND_CLOCK_RESYNC_MS - 1), false);
    assert.equal(shouldRescheduleOnClockShift(0, SOUND_CLOCK_RESYNC_MS), true);
    assert.equal(shouldRescheduleOnClockShift(10, 10 - SOUND_CLOCK_RESYNC_MS), true);
  });
});
