import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  buildOfficialPreview,
  diffOfficial,
  diffSize,
  parseStamp,
  previewEntries,
  previewHash,
  publishedEntries,
  republishBlock,
  republishConfirmation,
  type OfficialStamp,
} from "./official-core";

const runner = (bib: number, categoryId = "A") => ({
  bib,
  runnerId: `R${bib}`,
  runnerName: `Běžec ${bib}`,
  clubId: "KOB",
  clubName: "KOB",
  categoryId,
});

const stamp = (at: string, hash: string): OfficialStamp => ({ at, by: "pavel", hash, count: 2 });

describe("DNF v náhledu oficiálních výsledků (#538)", () => {
  const roster = [runner(1), runner(2), runner(3)];
  const finish = new Map([
    [1, 1500],
    [2, 1600],
  ]);

  it("DNF bez cíle: mezi DNF, bez upozornění „odstartoval, nemá cíl“, nepočítá se do bez cíle", () => {
    const preview = buildOfficialPreview(roster, finish, new Set([3]), new Set([3]));
    assert.deepEqual(
      preview.rows.map((r) => r.bib),
      [1, 2],
    );
    assert.deepEqual(
      preview.dnf.map((r) => r.bib),
      [3],
    );
    assert.deepEqual(preview.issues, []);
    assert.equal(preview.noFinish, 0);
  });

  it("bez označení DNF zůstává upozornění started-no-finish", () => {
    const preview = buildOfficialPreview(roster, finish, new Set([3]));
    assert.deepEqual(preview.dnf, []);
    assert.deepEqual(preview.issues, [{ kind: "started-no-finish", bib: 3 }]);
  });

  it("DNF s cílovým časem: zůstane DNF (mimo pořadí) a rozhodčí dostane upozornění", () => {
    const preview = buildOfficialPreview(roster, finish, new Set(), new Set([2]));
    assert.deepEqual(
      preview.rows.map((r) => r.bib),
      [1],
    );
    assert.deepEqual(
      preview.dnf.map((r) => r.bib),
      [2],
    );
    assert.deepEqual(preview.issues, [{ kind: "dnf-with-finish", bib: 2, time: 1600 }]);
  });

  it("DNF čísla mimo startovku: jen upozornění, do výsledků nic", () => {
    const preview = buildOfficialPreview(roster, finish, new Set(), new Set([99]));
    assert.deepEqual(preview.dnf, []);
    assert.deepEqual(preview.issues, [{ kind: "dnf-not-on-roster", bib: 99 }]);
  });

  it("otisk bez DNF je stejný jako dřív, s DNF jiný", () => {
    const plain = buildOfficialPreview(roster, finish);
    assert.equal(plain.hash, previewHash(plain.rows));
    const withDnf = buildOfficialPreview(roster, finish, new Set(), new Set([3]));
    assert.notEqual(withDnf.hash, plain.hash);
    assert.match(withDnf.hash, /^2d1-/);
  });

  it("razítko nese počet DNF a údaje o znovuzveřejnění", () => {
    const text = JSON.stringify({
      ...stamp("2026-12-06T12:00:00Z", "h"),
      dnf: 1,
      republished: 2,
      firstAt: "2026-12-06T11:00:00Z",
      reason: "DNF 697",
    });
    const parsed = parseStamp(text);
    assert.equal(parsed?.dnf, 1);
    assert.equal(parsed?.republished, 2);
    assert.equal(parsed?.firstAt, "2026-12-06T11:00:00Z");
    assert.equal(parsed?.reason, "DNF 697");
  });
});

describe("znovuzveřejnění: rozdíl (MD-153)", () => {
  const published = publishedEntries(
    [
      { ...runner(1), time: 1500 },
      { ...runner(2), time: 1600 },
      { ...runner(4), runnerName: "Ruční výsledek", time: 1700 },
    ],
    [],
  );

  it("nový náhled: přibude, ubude (i ruční výsledek mimo startovku), změní se (čas → DNF)", () => {
    const roster = [runner(1), runner(2), runner(3)];
    const preview = buildOfficialPreview(
      roster,
      new Map([
        [1, 1490],
        [3, 1800],
      ]),
      new Set([2]),
      new Set([2]),
    );
    const diff = diffOfficial(published, previewEntries(preview));
    assert.deepEqual(
      diff.added.map((c) => c.runnerId),
      ["R3"],
    );
    assert.deepEqual(
      diff.removed.map((c) => c.runnerName),
      ["Ruční výsledek"],
    );
    assert.deepEqual(
      diff.changed.map((c) => [c.runnerId, c.before?.time, c.after?.time]),
      [
        ["R1", 1500, 1490],
        ["R2", 1600, null],
      ],
    );
    assert.equal(diffSize(diff), 4);
  });

  it("změna kategorie / klubu je změna, jméno ne", () => {
    const after = published.map((e) =>
      e.runnerId === "R1" ? { ...e, categoryId: "B", runnerName: "Jiné jméno" } : e,
    );
    const diff = diffOfficial(published, after);
    assert.deepEqual(
      diff.changed.map((c) => c.runnerId),
      ["R1"],
    );
    assert.equal(diffSize(diffOfficial(published, published)), 0);
  });

  it("DNF → DNF beze změny, DNF → čas je změna", () => {
    const before = publishedEntries([], [{ ...runner(5) }]);
    assert.equal(diffSize(diffOfficial(before, before)), 0);
    const after = publishedEntries([{ ...runner(5), time: 1650 }], []);
    assert.equal(diffOfficial(before, after).changed.length, 1);
  });
});

describe("znovuzveřejnění: brána (MD-153)", () => {
  const preview = { rows: [{ ...runner(1), time: 1500 }], hash: "1-abc" };
  const diff = diffOfficial([], [{ ...runner(1), time: 1500 }]);
  const base = {
    year: 2026,
    rosterSince: 2026,
    preview,
    check: stamp("2026-12-06T13:00:00Z", "1-abc"),
    published: stamp("2026-12-06T12:00:00Z", "1-old"),
    testRunning: false,
    diff,
  };

  it("projde po nové kontrole nad aktuálním náhledem", () => {
    assert.equal(republishBlock(base), null);
  });
  it("starší ročník (před 2026, legacy) je zamčený i s razítkem", () => {
    assert.equal(republishBlock({ ...base, year: 2025 }), "legacy");
    assert.equal(republishBlock({ ...base, year: 1993, published: null }), "legacy");
  });
  it("nezveřejněný ročník, test, prázdný náhled, beze změny", () => {
    assert.equal(republishBlock({ ...base, published: null }), "not_published");
    assert.equal(republishBlock({ ...base, testRunning: true }), "test_running");
    assert.equal(republishBlock({ ...base, preview: { rows: [], hash: "0" } }), "empty");
    assert.equal(
      republishBlock({ ...base, diff: { added: [], removed: [], changed: [] } }),
      "unchanged",
    );
  });
  it("kontrola musí být po posledním zveřejnění a nad stejným otiskem", () => {
    assert.equal(republishBlock({ ...base, check: null }), "no_check");
    assert.equal(
      republishBlock({ ...base, check: stamp("2026-12-06T11:00:00Z", "1-abc") }),
      "no_check",
    );
    assert.equal(
      republishBlock({ ...base, check: stamp("2026-12-06T13:00:00Z", "1-zzz") }),
      "stale_check",
    );
  });
  it("silné potvrzení: opsaný ročník a důvod", () => {
    assert.deepEqual(republishConfirmation(2026, "2025", "DNF 697"), {
      ok: false,
      error: "confirm",
    });
    assert.deepEqual(republishConfirmation(2026, "2026", "  x "), { ok: false, error: "reason" });
    assert.deepEqual(republishConfirmation(2026, " 2026 ", "  DNF   č. 697 "), {
      ok: true,
      reason: "DNF č. 697",
    });
  });
});

/** Všechny soubory složky (rekurzivně, bez testů). */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

describe("DNF mimo všechny statistiky (#538)", () => {
  it("statistiky, rekordy, týmy, kluby, profilové statistiky a počty účastí DNF nečtou", () => {
    const root = join(process.cwd(), "src/lib");
    const files = [
      ...sources(join(root, "stats")),
      ...sources(join(root, "teams")),
      ...sources(join(root, "clubs")),
      join(root, "runner/profile.ts"),
      join(root, "runner/cached.ts"),
      join(root, "results/cached.ts"),
    ].filter((path) => {
      try {
        return statSync(path).isFile();
      } catch {
        return false;
      }
    });
    assert.ok(files.length > 10);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      assert.ok(!/resultDnf|mcvv_time_dnf|dnfMark|mcvv_dnf/.test(text), file);
    }
  });
});
