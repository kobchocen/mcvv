import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkStamp,
  finishBatchSchema,
  finishWindowStart,
  markKept,
  netTime,
  parseFinishClock,
  pairFinish,
  planFinishSync,
  planShiftBib,
  sortKeyBetween,
  summarizePairs,
  writablePairs,
  type FinishBibRow,
  type FinishPunchRow,
} from "./finish-core";

const ZERO = Date.UTC(2026, 11, 6, 9, 15, 0); // 10:15 Europe/Prague
/** Start čísla: interval 15 s, 2. start od 601 (stejně jako model ročníku). */
const startOf = (bib: number) =>
  bib >= 1 && bib <= 900 ? ZERO + 15_000 * ((bib >= 601 ? bib - 600 : bib) - 1) : null;

let seq = 0;
const punch = (at: number, extra: Partial<FinishPunchRow> = {}): FinishPunchRow => ({
  id: ++seq,
  entryKey: `p${seq}`,
  punchedAt: at,
  deleted: false,
  source: "watch",
  ...extra,
});
const bib = (n: number | null, order: number, extra: Partial<FinishBibRow> = {}): FinishBibRow => ({
  id: ++seq,
  entryKey: `b${seq}`,
  bib: n,
  readAt: order,
  sortKey: order,
  deleted: false,
  source: "bibs",
  ...extra,
});

test("netTime: finish minus planned start, whole seconds rounded down; late start not corrected", () => {
  assert.equal(netTime(ZERO + 1_000 * 900 + 999, ZERO), 900);
  // bib 5 starts at +60 s; a runner who started late still gets time from the start list
  assert.equal(netTime(ZERO + 60_000 + 1_000_000, startOf(5)!), 1000);
});

test("pairFinish pairs by order and computes net times for both start lines", () => {
  const punches = [punch(ZERO + 1_200_000), punch(ZERO + 1_100_000)];
  const bibs = [bib(601, 1), bib(2, 2)];
  const pairs = pairFinish(punches, bibs, startOf);
  assert.equal(pairs.length, 2);
  assert.equal(pairs[0].bib!.bib, 601);
  assert.equal(pairs[0].time, 1100); // 601 starts with 1 at zero
  assert.equal(pairs[1].bib!.bib, 2);
  assert.equal(pairs[1].time, 1185); // 2 starts at +15 s
  assert.deepEqual(pairs[0].issues, []);
});

test("pairFinish flags missing bib / punch, unknown and duplicate bibs, too fast", () => {
  const punches = [
    punch(ZERO + 1_000_000),
    punch(ZERO + 1_010_000),
    punch(ZERO + 300_000 + 1_020_000),
  ];
  const bibs = [bib(1, 1), bib(1, 2), bib(950, 3), bib(3, 4)];
  const pairs = pairFinish(punches, bibs, startOf);
  // punches sorted by time: 1_000_000, 1_010_000, 1_320_000
  assert.equal(pairs.length, 4);
  assert.deepEqual(pairs[1].issues, ["duplicate-bib"]);
  assert.deepEqual(pairs[2].issues, ["unknown-bib"]);
  assert.deepEqual(pairs[3].issues, ["missing-punch"]);
  const short = pairFinish([punch(ZERO + 200_000)], [bib(1, 1)], startOf);
  assert.deepEqual(short[0].issues, ["too-fast"]);
  assert.equal(short[0].time, 200);
  const noBib = pairFinish([punch(ZERO + 1_000_000)], [], startOf);
  assert.deepEqual(noBib[0].issues, ["missing-bib"]);
  const before = pairFinish([punch(ZERO - 5_000)], [bib(1, 1)], startOf);
  assert.deepEqual(before[0].issues, ["before-start"]);
  assert.equal(before[0].time, null);
});

test("deleted punches and bibs are skipped; corrections only change order", () => {
  const punches = [
    punch(ZERO + 1_000_000),
    punch(ZERO + 1_000_500, { deleted: true }),
    punch(ZERO + 1_100_000),
  ];
  const bibs = [bib(2, 2), bib(1, 1), bib(7, 1.5, { deleted: true })];
  const pairs = pairFinish(punches, bibs, startOf);
  assert.deepEqual(
    pairs.map((p) => [p.bib!.bib, p.time]),
    [
      [1, 1000],
      [2, 1085],
    ],
  );
});

test("writablePairs keeps complete pairs with a known bib, first occurrence only", () => {
  const pairs = pairFinish(
    [punch(ZERO + 1_000_000), punch(ZERO + 1_001_000), punch(ZERO + 1_002_000)],
    [bib(1, 1), bib(1, 2), bib(999, 3)],
    startOf,
  );
  assert.deepEqual([...writablePairs(pairs)], [[1, 1000]]);
});

test("planFinishSync inserts, updates and removes only rows owned by pairing", () => {
  const desired = new Map([
    [1, 1000],
    [2, 1100],
    [3, 1200],
  ]);
  const plan = planFinishSync(desired, [
    { bib: 2, time: 1090, author: "cil" },
    { bib: 3, time: 1250, author: "admin" },
    { bib: 4, time: 900, author: "cil" },
    { bib: 5, time: 950, author: "admin" },
  ]);
  assert.deepEqual(plan.insert, [{ bib: 1, time: 1000 }]);
  assert.deepEqual(plan.update, [{ bib: 2, time: 1100, previous: 1090 }]);
  assert.deepEqual(plan.remove, [{ bib: 4, previous: 900 }]);
  assert.deepEqual(plan.kept, [3]);
  const marked = markKept(pairFinish([punch(ZERO + 1_000_000)], [bib(3, 1)], startOf), [3]);
  assert.ok(marked[0].issues.includes("manual-kept"));
});

test("sortKeyBetween inserts between neighbours, before the first and after the last", () => {
  assert.equal(sortKeyBetween(10, 20), 15);
  assert.equal(sortKeyBetween(null, 20), 20 - 1000);
  assert.equal(sortKeyBetween(10, null), 1010);
});

test("summarizePairs counts complete pairs and problems", () => {
  const pairs = pairFinish(
    [punch(ZERO + 1_000_000), punch(ZERO + 1_001_000)],
    [bib(1, 1)],
    startOf,
  );
  assert.deepEqual(summarizePairs(pairs), { punches: 2, bibs: 1, complete: 1, problems: 1 });
});

test("finishBatchSchema validates station ops; checkStamp refuses future and stale stamps", () => {
  const now = Date.UTC(2026, 11, 6, 10, 0, 0);
  assert.ok(
    finishBatchSchema.safeParse({
      ops: [
        { kind: "punch", id: "uuid-0001", at: now },
        { kind: "bib", id: "uuid-0002", at: now, bib: 12 },
        { kind: "delete", id: "uuid-0003", target: "uuid-0001" },
        { kind: "bib", id: "uuid-0004", at: now, bib: null },
        { kind: "edit-bib", id: "uuid-0005", target: "uuid-0002", bib: 88 },
        { kind: "edit-bib", id: "uuid-0006", target: "uuid-0004", bib: null },
      ],
    }).success,
  );
  assert.equal(
    finishBatchSchema.safeParse({ ops: [{ kind: "bib", id: "uuid-0002", at: now, bib: 0 }] })
      .success,
    false,
  );
  assert.equal(
    finishBatchSchema.safeParse({
      ops: [{ kind: "edit-bib", id: "uuid-0005", target: "uuid-0002", bib: 0 }],
    }).success,
    false,
  );
  assert.equal(finishBatchSchema.safeParse({ ops: [] }).success, false);
  assert.equal(checkStamp(now, now), "ok");
  assert.equal(checkStamp(now + 3 * 60_000, now), "future");
  assert.equal(checkStamp(now - 25 * 3600_000, now), "stale");
});

test("blank bib occupies a slot and does not shift later times", () => {
  const punches = [punch(ZERO + 1_000_000), punch(ZERO + 1_100_000), punch(ZERO + 1_200_000)];
  const bibs = [bib(1, 1), bib(null, 2), bib(3, 3)];
  const pairs = pairFinish(punches, bibs, startOf);
  assert.equal(pairs.length, 3);
  assert.equal(pairs[0]!.bib!.bib, 1);
  assert.equal(pairs[0]!.time, 1000);
  assert.equal(pairs[1]!.bib!.bib, null);
  assert.equal(pairs[1]!.time, null);
  assert.deepEqual(pairs[1]!.issues, []);
  assert.equal(pairs[2]!.bib!.bib, 3);
  assert.equal(pairs[2]!.time, 1170); // 3 starts at +30 s; punch at +1200 s
  assert.deepEqual(
    [...writablePairs(pairs)],
    [
      [1, 1000],
      [3, 1170],
    ],
  );
});

test("parseFinishClock reads hh:mm:ss with optional tenths in Europe/Prague", () => {
  assert.equal(parseFinishClock("10:40:05.3", "2026-12-06"), Date.UTC(2026, 11, 6, 9, 40, 5, 300));
  assert.equal(parseFinishClock("9:00:00", "2026-12-06"), Date.UTC(2026, 11, 6, 8, 0, 0));
  assert.equal(parseFinishClock("10:61:00", "2026-12-06"), null);
  assert.equal(parseFinishClock("x", "2026-12-06"), null);
});

test("pairFinish splits „ještě na startu“ (finish before the planned start) from „moc dlouhý“ (> 4 h)", () => {
  // bib 5 má plánovaný start v ZERO + 60 s; cíl o 1 s dřív = čistý čas −1 s
  const early = pairFinish([punch(ZERO + 59_000)], [bib(5, 1)], startOf);
  assert.deepEqual(early[0].issues, ["before-start"]);
  assert.equal(early[0].time, null);
  // přesně ve startu je čas 0 s (podezřele rychlý, ale ne před startem)
  const atStart = pairFinish([punch(ZERO + 60_000)], [bib(5, 1)], startOf);
  assert.deepEqual(atStart[0].issues, ["too-fast"]);
  assert.equal(atStart[0].time, 0);
  // hranice 4 h: přesně 4 h je ještě v pořádku, o sekundu víc je moc dlouhý
  const limit = pairFinish([punch(ZERO + 4 * 3600_000)], [bib(1, 1)], startOf);
  assert.deepEqual(limit[0].issues, []);
  assert.equal(limit[0].time, 4 * 3600);
  const long = pairFinish([punch(ZERO + 4 * 3600_000 + 1_000)], [bib(1, 1)], startOf);
  assert.deepEqual(long[0].issues, ["too-long"]);
  assert.equal(long[0].time, null);
  // před startem se čas nezapíše do výsledků
  assert.equal(writablePairs(early).size, 0);
  // jde jen o plánovaný start: žádné `startCheck` se nepoužívá, takže stačí číslo ve startovce
  assert.equal(summarizePairs(early).problems, 1);
});

test("deleting a punch moves its bib and all later bibs to later times", () => {
  const punches = [
    punch(ZERO + 1_000_000),
    punch(ZERO + 1_010_000),
    punch(ZERO + 1_020_000),
    punch(ZERO + 1_030_000),
  ];
  const bibs = [bib(1, 1), bib(2, 2), bib(3, 3)];
  const before = pairFinish(punches, bibs, startOf);
  assert.deepEqual(
    before.map((p) => [p.bib?.bib ?? null, p.punch!.punchedAt - ZERO]),
    [
      [1, 1_000_000],
      [2, 1_010_000],
      [3, 1_020_000],
      [null, 1_030_000],
    ],
  );
  // smazání druhého času: číslo 2 i 3 se posunou o záznam výš (na pozdější časy), 1 zůstane
  const after = pairFinish(
    punches.map((row, index) => (index === 1 ? { ...row, deleted: true } : row)),
    bibs,
    startOf,
  );
  assert.deepEqual(
    after.map((p) => [p.bib?.bib ?? null, p.punch!.punchedAt - ZERO]),
    [
      [1, 1_000_000],
      [2, 1_020_000],
      [3, 1_030_000],
    ],
  );
});

test("duplicating a punch (same instant, later id) shifts the next bibs to later times", () => {
  const first = punch(ZERO + 1_000_000);
  const second = punch(ZERO + 1_010_000);
  const third = punch(ZERO + 1_020_000);
  const bibs = [bib(1, 1), bib(2, 2), bib(3, 3)];
  // stopky nezapsaly průběh: čísla 1, 2, 3 stojí na třech časech, ale doběhli čtyři
  const duplicate = punch(first.punchedAt, { source: "dup" });
  const pairs = pairFinish([first, second, third, duplicate], [...bibs, bib(4, 4)], startOf);
  // klon je těsně za originálem (stejný čas, vyšší id) a číslo 2 padne na něj
  assert.deepEqual(
    pairs.map((p) => [p.bib?.bib ?? null, p.punch!.punchedAt - ZERO, p.punch!.id === duplicate.id]),
    [
      [1, 1_000_000, false],
      [2, 1_000_000, true],
      [3, 1_010_000, false],
      [4, 1_020_000, false],
    ],
  );
  // bez čísla 4 zůstane poslední čas bez čísla (čeká na další číslo)
  const open = pairFinish([first, second, third, duplicate], bibs, startOf);
  assert.deepEqual(open[3].issues, ["missing-bib"]);
  assert.equal(open[3].bib, null);
});

test("shifting bibs swaps sort keys, the times stay in place", () => {
  const punches = [punch(ZERO + 1_000_000), punch(ZERO + 1_010_000), punch(ZERO + 1_020_000)];
  const a = bib(1, 100);
  const b = bib(2, 200);
  const c = bib(3, 300);
  const plan = planShiftBib([a, b, c], 3, b.id, "later");
  assert.equal(plan.kind, "swap");
  if (plan.kind !== "swap") return;
  assert.deepEqual([plan.a.id, plan.b.id], [b.id, c.id]);
  const swapped = [a, { ...b, sortKey: plan.b.sortKey }, { ...c, sortKey: plan.a.sortKey }];
  const pairs = pairFinish(punches, swapped, startOf);
  assert.deepEqual(
    pairs.map((p) => [p.bib!.bib, p.punch!.punchedAt - ZERO]),
    [
      [1, 1_000_000],
      [3, 1_010_000],
      [2, 1_020_000],
    ],
  );
});

test("planShiftBib: neighbours, edges, deleted rows and a time without a bib", () => {
  const a = bib(1, 100);
  const b = bib(2, 200);
  const c = bib(3, 300);
  const gone = bib(9, 250, { deleted: true });
  const rows = [c, a, gone, b]; // order is taken from sortKey, deleted rows are ignored
  const later = planShiftBib(rows, 3, a.id, "later");
  assert.deepEqual(later.kind === "swap" && [later.a.id, later.b.id], [a.id, b.id]);
  const earlier = planShiftBib(rows, 3, c.id, "earlier");
  assert.deepEqual(earlier.kind === "swap" && [earlier.a.id, earlier.b.id], [c.id, b.id]);
  // na kraji fronty není kam
  assert.deepEqual(planShiftBib(rows, 3, a.id, "earlier"), { kind: "edge" });
  assert.deepEqual(planShiftBib(rows, 3, c.id, "later"), { kind: "edge" });
  // neznámé nebo smazané číslo
  assert.deepEqual(planShiftBib(rows, 3, 12345, "later"), { kind: "missing" });
  assert.deepEqual(planShiftBib(rows, 3, gone.id, "later"), { kind: "missing" });
  // poslední číslo a čas bez čísla: vloží se před něj prázdné číslo, takže se posune na ten čas
  const toEmpty = planShiftBib(rows, 4, c.id, "later");
  assert.equal(toEmpty.kind, "insert-blank");
  if (toEmpty.kind === "insert-blank") assert.equal(toEmpty.sortKey, 200 + (300 - 200) / 2);
  const punches = [
    punch(ZERO + 1_000_000),
    punch(ZERO + 1_010_000),
    punch(ZERO + 1_020_000),
    punch(ZERO + 1_030_000),
  ];
  const withBlank = pairFinish(punches, [a, b, bib(null, 250), c], startOf);
  assert.deepEqual(
    withBlank.map((p) => p.bib!.bib),
    [1, 2, null, 3],
  );
  assert.equal(withBlank[3].punch!.punchedAt - ZERO, 1_030_000);
  // první číslo se na prázdný čas nepřesouvá, když čas bez čísla neexistuje
  assert.deepEqual(planShiftBib(rows, 3, c.id, "later"), { kind: "edge" });
});

test("finishBatchSchema accepts the Čísla queue operations and validates them", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const target = "A7K2~22222222-2222-4222-8222-222222222222";
  const ok = finishBatchSchema.safeParse({
    ops: [
      { kind: "delete-punch", id, target },
      { kind: "duplicate-punch", id, target },
      { kind: "shift-bib", id, target, direction: "later" },
      { kind: "shift-bib", id, target, direction: "earlier" },
    ],
  });
  assert.equal(ok.success, true);
  assert.equal(
    finishBatchSchema.safeParse({ ops: [{ kind: "shift-bib", id, target, direction: "up" }] })
      .success,
    false,
  );
  assert.equal(
    finishBatchSchema.safeParse({ ops: [{ kind: "duplicate-punch", id }] }).success,
    false,
  );
});

test("finishWindowStart: cílové okno začíná 10 min před nejdřívější nulou (pořadatelé)", () => {
  const SHIFT = -9000; // nula pořadatelů 7:45, nula ročníku 10:15
  const at = (h: number, m: number) => Date.UTC(2026, 11, 6, h - 1, m, 0); // Europe/Prague = UTC+1
  const org = { zero: new Date(ZERO), organizerShiftSeconds: SHIFT };
  const orgStart = finishWindowStart(org).getTime();
  assert.equal(orgStart, at(7, 35));

  // klik pořadatele v 8:20 i jeho opsané číslo jsou v okně → spárují se
  const punchAt = at(8, 20);
  assert.ok(punchAt >= orgStart);
  const startOfOrg = (b: number) =>
    b >= 1 && b <= 40 ? ZERO + SHIFT * 1000 + 15_000 * (b - 1) : startOf(b);
  const pairs = pairFinish([punch(punchAt)], [bib(3, punchAt)], startOfOrg);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].bib!.bib, 3);
  assert.deepEqual(pairs[0].issues, []);
  // číslo 3 startuje 7:45:30 → čas 34:30
  assert.equal(pairs[0].time, 34 * 60 + 30);

  // dřív než nejdřívější nula − 10 min: mimo okno (ignoruje se)
  assert.ok(at(7, 34) < orgStart);
  assert.ok(at(7, 35) >= orgStart);

  // hlavní závod beze změny: bez posunu pořadatelů okno od 10:05
  assert.equal(
    finishWindowStart({ zero: new Date(ZERO), organizerShiftSeconds: 0 }).getTime(),
    at(10, 5),
  );
  assert.equal(finishWindowStart({ zero: new Date(ZERO) }).getTime(), at(10, 5));
  // kladný posun okno neposouvá později
  assert.equal(
    finishWindowStart({ zero: new Date(ZERO), organizerShiftSeconds: 600 }).getTime(),
    at(10, 5),
  );
});
