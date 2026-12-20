import assert from "node:assert/strict";
import { test } from "node:test";

import { displayRunnerName, givenNameFirst, runnerNameFor, shortRunnerName } from "./runner-name";

test("same name stays unchanged", () => {
  assert.equal(displayRunnerName("Vetchá Adéla", "Vetchá Adéla"), "Vetchá Adéla");
  assert.equal(displayRunnerName("Vetchá  Adéla ", "vetchá adéla"), "Vetchá Adéla");
});

test("surname change shows maiden name in brackets", () => {
  assert.equal(displayRunnerName("Stránská Adéla", "Vetchá Adéla"), "Vetchá (Stránská) Adéla");
});

test("different first name shows full stored name in brackets", () => {
  assert.equal(displayRunnerName("Novák Jan", "Nováková Jana"), "Nováková Jana (Novák Jan)");
  assert.equal(displayRunnerName("Novák", "Novák Jan"), "Novák Jan (Novák)");
});

test("missing values fall back", () => {
  assert.equal(displayRunnerName(null, "Vetchá Adéla"), "Vetchá Adéla");
  assert.equal(displayRunnerName("Stránská Adéla", null), "Stránská Adéla");
  assert.equal(displayRunnerName(null, undefined), null);
});

test("results context keeps the name the runner had in that year", () => {
  assert.equal(
    runnerNameFor("results", "Dočkalová Martina", "Zvěřinová Martina"),
    "Dočkalová Martina",
  );
  assert.equal(runnerNameFor("results", " Dočkalová  Martina", null), "Dočkalová Martina");
  assert.equal(runnerNameFor("results", null, "Zvěřinová Martina"), "Zvěřinová Martina");
  assert.equal(runnerNameFor("results", "", ""), null);
});

test("stats context shows only the current name", () => {
  assert.equal(
    runnerNameFor("stats", "Dočkalová Martina", "Zvěřinová Martina"),
    "Zvěřinová Martina",
  );
  assert.equal(runnerNameFor("stats", "Dočkalová Martina", null), "Dočkalová Martina");
  assert.equal(runnerNameFor("stats", null, undefined), null);
});

test("profile context shows current with former name", () => {
  assert.equal(
    runnerNameFor("profile", "Dočkalová Martina", "Zvěřinová Martina"),
    "Zvěřinová (Dočkalová) Martina",
  );
});

test("shortRunnerName: initial of the first name and the surname", () => {
  assert.equal(shortRunnerName("Šlajs Tomáš"), "T. Šlajs");
  assert.equal(shortRunnerName("  Nová   eva "), "E. Nová");
  assert.equal(shortRunnerName("Horáček"), "Horáček");
  assert.equal(shortRunnerName(null), "");
});

test("givenNameFirst: duel shows the given name before the surname", () => {
  assert.equal(givenNameFirst("Švadlena Pavel"), "Pavel Švadlena");
  assert.equal(givenNameFirst("Šlajs Tomáš"), "Tomáš Šlajs");
  assert.equal(givenNameFirst("  Novák   Jan  Pavel "), "Jan Pavel Novák");
});

test("givenNameFirst: profile names with a former name keep the brackets", () => {
  assert.equal(givenNameFirst("Vetchá (Stránská) Adéla"), "Adéla Vetchá (Stránská)");
  assert.equal(givenNameFirst("Nováková Jana (Novák Jan)"), "Jana Nováková (Jan Novák)");
  assert.equal(givenNameFirst("Novák Jan (Novák)"), "Jan Novák (Novák)");
});

test("givenNameFirst: missing given name or surname stays a single word", () => {
  assert.equal(givenNameFirst("Horáček"), "Horáček");
  assert.equal(givenNameFirst("  Eva "), "Eva");
  assert.equal(givenNameFirst("19750101"), "19750101");
  assert.equal(givenNameFirst(""), "");
  assert.equal(givenNameFirst(null), "");
  assert.equal(givenNameFirst(undefined), "");
});
