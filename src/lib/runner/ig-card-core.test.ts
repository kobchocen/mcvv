import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_IG_CARD_FORMAT,
  IG_CARD_FORMATS,
  igCardFileName,
  igCardIsNewPersonalBest,
  igCardPath,
  parseIgCardFormat,
  parseIgCardYear,
} from "./ig-card-core";

test("story is 1080×1920 by default and post is 1080×1350", () => {
  assert.equal(DEFAULT_IG_CARD_FORMAT, "story");
  assert.deepEqual(IG_CARD_FORMATS.story, { width: 1080, height: 1920 });
  assert.deepEqual(IG_CARD_FORMATS.post, { width: 1080, height: 1350 });
  assert.equal(parseIgCardFormat(null), "story");
  assert.equal(parseIgCardFormat("story"), "story");
  assert.equal(parseIgCardFormat("post"), "post");
  assert.equal(parseIgCardFormat("wide"), "story");
});

test("year and path helpers reject a shadow-looking query only at the edges of the range", () => {
  assert.equal(parseIgCardYear("2026"), 2026);
  assert.equal(parseIgCardYear("19"), null);
  assert.equal(parseIgCardYear("abc"), null);
  assert.equal(igCardPath("19800001", 2026), "/api/bezec/19800001/ig-karta?rok=2026");
  assert.equal(
    igCardPath("19800001", 2026, "post"),
    "/api/bezec/19800001/ig-karta?rok=2026&format=post",
  );
  assert.equal(
    igCardFileName({ year: 2026, runnerId: "19800001" }, "story"),
    "mcvv-2026-19800001-story.png",
  );
});

test("the new-PB badge is only for an improved previous best, not a debut or a slower time", () => {
  assert.equal(igCardIsNewPersonalBest("new_pb"), true);
  assert.equal(igCardIsNewPersonalBest("debut"), false);
  assert.equal(igCardIsNewPersonalBest("slower"), false);
  assert.equal(igCardIsNewPersonalBest("tied"), false);
});
