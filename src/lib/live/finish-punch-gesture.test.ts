import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FINISH_PUNCH_MOVE_THRESHOLD_PX,
  armFinishPunch,
  cancelFinishPunch,
  finishPunchDistance,
  isFinishMousePointer,
  moveFinishPunch,
  releaseFinishPunch,
  type FinishPunchAttempt,
  type FinishPunchPointerEvent,
} from "./finish-punch-gesture";

const touch = (extra: Partial<FinishPunchPointerEvent> = {}): FinishPunchPointerEvent => ({
  pointerId: 1,
  pointerType: "touch",
  clientX: 100,
  clientY: 200,
  ...extra,
});

const mouse = (extra: Partial<FinishPunchPointerEvent> = {}): FinishPunchPointerEvent => ({
  pointerId: 1,
  pointerType: "mouse",
  clientX: 100,
  clientY: 200,
  ...extra,
});

test("threshold is 10 px", () => {
  assert.equal(FINISH_PUNCH_MOVE_THRESHOLD_PX, 10);
  assert.equal(isFinishMousePointer("mouse"), true);
  assert.equal(isFinishMousePointer("touch"), false);
  assert.equal(isFinishMousePointer("pen"), false);
  assert.equal(finishPunchDistance({ x: 0, y: 0 }, { clientX: 6, clientY: 8 }), 10);
});

test("mouse pointerdown punches immediately and clears a pending touch attempt", () => {
  const pending: FinishPunchAttempt = {
    pointerId: 7,
    at: 1_000,
    x: 10,
    y: 10,
    cancelled: false,
  };
  const result = armFinishPunch(pending, mouse(), 2_000);
  assert.equal(result.punchNow, true);
  assert.equal(result.attempt, null);
});

test("touch pointerdown arms with the press timestamp, does not punch yet", () => {
  const result = armFinishPunch(null, touch({ clientX: 40, clientY: 80 }), 12_345);
  assert.equal(result.punchNow, false);
  assert.deepEqual(result.attempt, {
    pointerId: 1,
    at: 12_345,
    x: 40,
    y: 80,
    cancelled: false,
  });
});

test("second finger (other pointerId) is ignored while the first is down", () => {
  const first = armFinishPunch(null, touch({ pointerId: 1 }), 100).attempt;
  const second = armFinishPunch(first, touch({ pointerId: 2, clientX: 400, clientY: 400 }), 101);
  assert.equal(second.punchNow, false);
  assert.equal(second.attempt, first);
});

test("tap: pointerup with no movement commits the original press time", () => {
  const armed = armFinishPunch(null, touch(), 9_001).attempt;
  const up = releaseFinishPunch(armed, touch());
  assert.equal(up.punchAt, 9_001);
  assert.equal(up.attempt, null);
});

test("tap exactly at the 10 px threshold still commits the press time", () => {
  const armed = armFinishPunch(null, touch({ clientX: 0, clientY: 0 }), 50).attempt;
  const moved = moveFinishPunch(armed, touch({ clientX: 6, clientY: 8 }));
  assert.equal(moved?.cancelled, false);
  const up = releaseFinishPunch(moved, touch({ clientX: 6, clientY: 8 }));
  assert.equal(up.punchAt, 50);
});

test("scroll over 10 px on pointermove cancels; pointerup does not punch", () => {
  const armed = armFinishPunch(null, touch({ clientX: 0, clientY: 0 }), 77).attempt;
  const moved = moveFinishPunch(armed, touch({ clientX: 0, clientY: 10.1 }));
  assert.equal(moved?.cancelled, true);
  assert.equal(moved?.at, 77);
  const back = moveFinishPunch(moved, touch({ clientX: 0, clientY: 0 }));
  assert.equal(back?.cancelled, true);
  const up = releaseFinishPunch(back, touch({ clientX: 0, clientY: 0 }));
  assert.equal(up.punchAt, null);
  assert.equal(up.attempt, null);
});

test("pointerup farther than 10 px without a move event also does not punch", () => {
  const armed = armFinishPunch(null, touch({ clientX: 0, clientY: 0 }), 3).attempt;
  const up = releaseFinishPunch(armed, touch({ clientX: 11, clientY: 0 }));
  assert.equal(up.punchAt, null);
});

test("pointercancel drops the attempt and does not punch", () => {
  const armed = armFinishPunch(null, touch({ pointerId: 5 }), 8).attempt;
  assert.equal(cancelFinishPunch(armed, 9), armed);
  assert.equal(cancelFinishPunch(armed, 5), null);
});

test("pointerup / move from another pointer leaves the first attempt intact", () => {
  const armed = armFinishPunch(null, touch({ pointerId: 1, clientX: 0, clientY: 0 }), 4).attempt;
  const afterMove = moveFinishPunch(armed, touch({ pointerId: 2, clientX: 100, clientY: 100 }));
  assert.equal(afterMove, armed);
  const afterUp = releaseFinishPunch(afterMove, touch({ pointerId: 2 }));
  assert.equal(afterUp.punchAt, null);
  assert.equal(afterUp.attempt, armed);
});

test("pen is treated like touch: commit on release with the press time", () => {
  const down = armFinishPunch(
    null,
    { pointerId: 3, pointerType: "pen", clientX: 1, clientY: 1 },
    42,
  );
  assert.equal(down.punchNow, false);
  const up = releaseFinishPunch(down.attempt, {
    pointerId: 3,
    pointerType: "pen",
    clientX: 2,
    clientY: 1,
  });
  assert.equal(up.punchAt, 42);
});
