import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { displayRunnerName, givenNameFirst, runnerNameFor } from "@/lib/format/runner-name";

const read = (file: string) => readFileSync(file, "utf8").replace(/\s+/g, " ");
const profilePage = "src/app/[locale]/bezec/[id]/page.tsx";

/** Stejný výpočet jako na profilu běžce: profilové jméno (s dřívějším) → "Jméno Příjmení". */
function profileName(stored: string | null, current: string | null, id = "19720101"): string {
  return givenNameFirst(displayRunnerName(stored, current)) || id;
}

test("runner profile heading and metadata show Jméno Příjmení", () => {
  const page = read(profilePage);
  assert.match(
    page,
    /const name = givenNameFirst\( ?displayRunnerName\(formerName \?\? results\[0\]\?\.runnerName, runner\?\.name\),? ?\) \|\| id;/,
  );
  assert.match(page, /title: givenNameFirst\(runner\?\.name\) \|\| runner\?\.name \|\| id,/);
  assert.match(page, /<h1[^>]*> \{name\} /);
});

test("runner profile portrait and photo alt texts reuse the profile name", () => {
  const page = read(profilePage);
  assert.match(page, /<RunnerPortrait id=\{id\} name=\{name\}/);
  assert.match(page, /<RunnerPhotoGrid photos=\{photos\} name=\{name\}/);
  assert.match(read("src/components/molecules/runner-portrait.tsx"), /alt=\{name\}/);
  assert.match(
    read("src/components/molecules/runner-photo-grid.tsx"),
    /alt=\{`\$\{name\} \$\{photo\.year\}`\}/,
  );
});

test("profile name: Metelková Táňa → Táňa Metelková", () => {
  assert.equal(profileName("Metelková Táňa", "Metelková Táňa"), "Táňa Metelková");
  assert.equal(profileName(null, "Metelková Táňa"), "Táňa Metelková");
  assert.equal(profileName("Novák Jan Pavel", "Novák Jan Pavel"), "Jan Pavel Novák");
});

test("profile name keeps a former name in brackets after the current surname", () => {
  assert.equal(profileName("Stránská Adéla", "Vetchá Adéla"), "Adéla Vetchá (Stránská)");
  assert.equal(profileName("Novák Jan", "Nováková Jana"), "Jana Nováková (Jan Novák)");
});

test("profile name: single word or missing name stays unchanged", () => {
  assert.equal(profileName(null, "Horáček"), "Horáček");
  assert.equal(profileName(null, null, "19720101"), "19720101");
});

test("results, history and club pages keep Příjmení Jméno", () => {
  for (const file of [
    "src/app/[locale]/results/[year]/page.tsx",
    "src/app/[locale]/results/page.tsx",
    "src/lib/stats/history-core.ts",
    "src/lib/clubs/queries.ts",
    "src/lib/stats/queries.ts",
  ]) {
    assert.doesNotMatch(read(file), /givenNameFirst/, file);
  }
  assert.equal(runnerNameFor("results", "Metelková Táňa", "Metelková Táňa"), "Metelková Táňa");
  assert.equal(runnerNameFor("stats", "Metelková Táňa", "Metelková Táňa"), "Metelková Táňa");
});
