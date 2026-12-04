import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_START_MODEL } from "@/lib/race/start-time";

import {
  allReserveBibs,
  parseReserve,
  planReserve,
  reserveForCategory,
  serializeReserve,
  splitReserveTotal,
} from "./onsite-reserve-core";

const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

describe("splitReserveTotal (úměrně, největší zbytek)", () => {
  it("rozdělí 28 podle reálných počtů z PROD a součet sedí", () => {
    const counts = [
      ["A", 70],
      ["B", 55],
      ["C", 46],
      ["D", 32],
      ["E", 27],
      ["F", 25],
      ["G", 23],
      ["H", 16],
      ["I", 16],
      ["J", 15],
      ["K", 12],
      ["L", 8],
      ["M", 6],
    ].map(([id, runners]) => ({ id: id as string, runners: runners as number }));
    const out = splitReserveTotal(28, counts);
    assert.equal(sum(out), 28);
    assert.ok(Object.values(out).every((n) => n >= 1));
    // víc přihlášených nikdy nemá míň než menší kategorie
    assert.ok(out.A >= out.B && out.B >= out.C && out.C >= out.M);
  });

  it("největší zbytek: 10 mezi 50/30/20 = 5/3/2 a 7 = 4/2/1", () => {
    const cats = [
      { id: "A", runners: 50 },
      { id: "B", runners: 30 },
      { id: "C", runners: 20 },
    ];
    assert.deepEqual(splitReserveTotal(10, cats), { A: 5, B: 3, C: 2 });
    assert.deepEqual(splitReserveTotal(7, cats), { A: 4, B: 2, C: 1 });
  });

  it("zbytky: 5 mezi 1/1/1 přidělí zbytek deterministicky", () => {
    const cats = [
      { id: "A", runners: 1 },
      { id: "B", runners: 1 },
      { id: "C", runners: 1 },
    ];
    const out = splitReserveTotal(5, cats);
    assert.equal(sum(out), 5);
    assert.deepEqual(out, splitReserveTotal(5, [...cats].reverse()));
  });

  it("total >= počet kategorií: každá aspoň 1 (bere se z největší)", () => {
    const cats = [
      { id: "A", runners: 100 },
      { id: "B", runners: 1 },
      { id: "C", runners: 1 },
    ];
    const out = splitReserveTotal(3, cats);
    assert.deepEqual(out, { A: 1, B: 1, C: 1 });
    const four = splitReserveTotal(4, cats);
    assert.equal(sum(four), 4);
    assert.ok(four.B >= 1 && four.C >= 1);
  });

  it("total < počet kategorií: bez minima, největší dostanou", () => {
    const cats = [
      { id: "A", runners: 50 },
      { id: "B", runners: 30 },
      { id: "C", runners: 20 },
    ];
    const out = splitReserveTotal(2, cats);
    assert.equal(sum(out), 2);
    assert.equal(out.C ?? 0, 0);
  });

  it("kategorie bez běžců a neplatný počet nic nedostanou", () => {
    assert.deepEqual(splitReserveTotal(4, [{ id: "A", runners: 0 }]), {});
    assert.deepEqual(splitReserveTotal(0, [{ id: "A", runners: 5 }]), {});
    assert.deepEqual(splitReserveTotal(1.5, [{ id: "A", runners: 5 }]), {});
  });
});

describe("planReserve (mezery v bloku, bez startovky)", () => {
  const base = {
    model: DEFAULT_START_MODEL,
    ranges: [
      { categoryId: "A", bibFrom: 1, bibTo: 10 },
      { categoryId: "B", bibFrom: 11, bibTo: 20 },
    ],
    champions: [400, 950],
    categories: [
      { id: "A", runners: 6 },
      { id: "B", runners: 3 },
    ],
  };

  it("vybírá jen volné mezery v okně kategorie, žádné číslo ze startovky ani duplicitní", () => {
    const taken = new Set([1, 2, 4, 5, 11, 12, 14]);
    const plan = planReserve({ ...base, total: 4, taken, existing: null });
    assert.deepEqual(plan.bibs, { A: [3, 6, 7], B: [13] });
    const all = Object.values(plan.bibs).flat();
    assert.equal(new Set(all).size, all.length);
    for (const bib of all) assert.ok(!taken.has(bib));
    assert.deepEqual(plan.short, []);
  });

  it("je deterministická", () => {
    const taken = new Set([1, 2, 11]);
    const a = planReserve({ ...base, total: 5, taken, existing: null });
    const b = planReserve({ ...base, total: 5, taken, existing: null });
    assert.deepEqual(a, b);
  });

  it("číslo obhájce se nerezervuje", () => {
    const plan = planReserve({
      ...base,
      model: DEFAULT_START_MODEL,
      champions: [3],
      total: 2,
      taken: new Set([1, 2]),
      existing: null,
      categories: [{ id: "A", runners: 2 }],
    });
    assert.ok(!plan.bibs.A.includes(3));
  });

  it("změna počtu: použitá čísla zůstanou, nepoužitá se drží", () => {
    const existing = {
      total: 4,
      generatedAt: "",
      bibs: { A: [3, 6, 7], B: [13] },
    };
    // 6 použila dohláška; nový počet 2 → A drží použité 6, B zůstane 13
    const plan = planReserve({
      ...base,
      total: 2,
      taken: new Set([1, 2, 4, 5, 6, 11, 12, 14]),
      existing,
    });
    assert.ok(plan.bibs.A.includes(6));
    assert.deepEqual(plan.bibs.B, [13]);
    assert.ok(plan.dropped.every((bib) => bib !== 6));
  });

  it("navýšení: dosavadní nepoužitá čísla zůstanou (jsou vytištěná), nová jen přibudou", () => {
    const existing = { total: 2, generatedAt: "", bibs: { A: [3], B: [13] } };
    const plan = planReserve({
      ...base,
      total: 5,
      taken: new Set([1, 2, 4, 11, 12, 14]),
      existing,
    });
    assert.ok(plan.bibs.A.includes(3));
    assert.ok(plan.bibs.B.includes(13));
    assert.equal(Object.values(plan.bibs).flat().length, 5);
  });
});

describe("uložení rezervy", () => {
  it("round-trip a odolnost proti rozbitému JSON", () => {
    const reserve = {
      total: 3,
      generatedAt: "2026-12-04T20:00:00.000Z",
      bibs: { A: [3, 6], B: [13] },
    };
    assert.deepEqual(parseReserve(serializeReserve(reserve)), reserve);
    assert.equal(parseReserve("{nesmysl"), null);
    assert.equal(parseReserve(null), null);
    assert.deepEqual(allReserveBibs(reserve), [3, 6, 13]);
  });

  it("reserveForCategory: bez rezervy null, jinak seznam (i prázdný)", () => {
    assert.equal(reserveForCategory(null, "A"), null);
    const reserve = { total: 1, generatedAt: "", bibs: { A: [3] } };
    assert.deepEqual(reserveForCategory(reserve, "A"), [3]);
    assert.deepEqual(reserveForCategory(reserve, "B"), []);
  });
});
