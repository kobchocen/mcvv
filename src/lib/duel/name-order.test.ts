import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { computeDuel } from "./core";
import { givenNameFirst, runnerNameFor } from "@/lib/format/runner-name";

const read = (file: string) => readFileSync(file, "utf8");

test("duel sides and frequent rivals load the name as Jméno Příjmení", () => {
  const queries = read("src/lib/duel/queries.ts");
  assert.match(
    queries.replace(/\s+/g, " "),
    /const name = givenNameFirst\( ?runnerNameFor\("stats", results\[0\]\?\.runnerName, runner\.name\),? ?\) \|\| id;/,
  );
  assert.match(queries, /\[row\.id, givenNameFirst\(row\.name\) \|\| row\.id\]/);
  // Jen aktuální jméno: žádné dřívější příjmení v závorce (displayRunnerName / formerName).
  assert.doesNotMatch(queries, /displayRunnerName|formerName/);
});

test("duel page, OG image and components render the loaded duel name unchanged", () => {
  // Stránka souboje, metadata i OG obrázek berou jméno z loadDuelSide, takže stačí otočit tam.
  for (const file of [
    "src/app/[locale]/bezec/[id]/souboj/[id2]/page.tsx",
    "src/app/[locale]/bezec/[id]/souboj/[id2]/opengraph-image.tsx",
  ]) {
    assert.match(read(file), /loadDuelSide/);
  }
  const a = givenNameFirst("Švadlena Pavel");
  const b = givenNameFirst("Šlajs Tomáš");
  const side = (id: string, name: string) => ({
    id,
    name,
    results: [
      {
        year: 2026,
        time: 1000,
        categoryId: "M",
        categoryName: "M",
        clubKey: "",
        clubName: "",
        clubSlug: null,
      },
    ],
    dnf: [],
  });
  const duel = computeDuel(side("19750101", a), side("19830101", b), {});
  assert.equal(duel.a.name, "Pavel Švadlena");
  assert.equal(duel.b.name, "Tomáš Šlajs");
  assert.equal(
    `Souboj: ${duel.a.name} vs. ${duel.b.name}`,
    "Souboj: Pavel Švadlena vs. Tomáš Šlajs",
  );
});

test("opponent suggestions show Jméno Příjmení only in the duel picker", () => {
  const search = read("src/components/molecules/runner-search.tsx");
  assert.match(search, /duelWith \? givenNameFirst\(item\.name\) \|\| item\.name : item\.name/);
});

test("duel shows only the current name, without a former surname in brackets", () => {
  assert.equal(
    givenNameFirst(runnerNameFor("stats", "Vlčovská Marta", "Fenclová Marta")),
    "Marta Fenclová",
  );
  assert.equal(givenNameFirst(runnerNameFor("stats", null, "Fenclová Marta")), "Marta Fenclová");
  assert.equal(givenNameFirst(runnerNameFor("stats", "Vlčovská Marta", null)), "Marta Vlčovská");
  // Nejčastější soupeři berou jméno z číselníku (aktuální).
  assert.match(read("src/lib/duel/queries.ts"), /select: \{ id: true, name: true \}/);
  // Našeptávač soupeře si vyžádá jen aktuální jméno; ostatní hledání zůstávají beze změny.
  assert.match(read("src/components/molecules/runner-search.tsx"), /&current=1/);
  const route = read("src/app/api/bezci/route.ts");
  assert.match(route, /searchParams\.get\("current"\) === "1"/);
  assert.match(route, /currentOnly\s*\?\s*runner\.name\s*:\s*searchHitName\(/);
});
