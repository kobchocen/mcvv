import assert from "node:assert/strict";
import { test } from "node:test";

import { comparePersonalBest, competitionRanks, rankOfficialResults, sexRankLabel } from "./ranks";

const MAN_A = "19800001";
const MAN_B = "19800002";
const WOMAN_A = "19905001";
const WOMAN_B = "19905002";

test("men and women are ranked separately; a faster woman is not overall first among men", () => {
  const ranks = rankOfficialResults([
    { runnerId: WOMAN_A, categoryId: "E", time: 890 },
    { runnerId: MAN_A, categoryId: "B", time: 900 },
    { runnerId: MAN_B, categoryId: "B", time: 910 },
    { runnerId: WOMAN_B, categoryId: "E", time: 950 },
  ]);
  assert.equal(ranks.get(WOMAN_A)?.sex, "F");
  assert.equal(ranks.get(WOMAN_A)?.sexRank, 1);
  assert.equal(ranks.get(WOMAN_A)?.sexCount, 2);
  assert.equal(ranks.get(MAN_A)?.sex, "M");
  assert.equal(ranks.get(MAN_A)?.sexRank, 1);
  assert.equal(ranks.get(MAN_A)?.sexCount, 2);
  assert.equal(ranks.get(MAN_B)?.sexRank, 2);
  assert.equal(ranks.get(WOMAN_B)?.sexRank, 2);
  assert.equal(ranks.get(WOMAN_A)?.categoryRank, 1);
  assert.equal(ranks.get(MAN_B)?.categoryRank, 2);
  assert.equal(sexRankLabel("F"), "mezi ženami");
  assert.equal(sexRankLabel("M"), "mezi muži");
  // No combined overall place is computed — both sex winners are 1st in their group.
  assert.equal(ranks.get(WOMAN_A)?.sexRank, ranks.get(MAN_A)?.sexRank);
});

test("tied times share a place and the next place is skipped", () => {
  assert.deepEqual(competitionRanks([900, 900, 910]), [1, 1, 3]);
});

test("personal-best comparison covers a new PB, a slower time and a debut", () => {
  assert.deepEqual(comparePersonalBest(910, 920), { kind: "new_pb", previous: 920 });
  assert.deepEqual(comparePersonalBest(930, 920), { kind: "slower", previous: 920, delta: 10 });
  assert.deepEqual(comparePersonalBest(910, null), { kind: "debut" });
});
