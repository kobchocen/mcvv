import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

type HomeMessages = {
  Home: {
    nav: { links: { label: string; href: string }[] };
    results: { eyebrow: string; overline?: string; statsLabel: string };
    footer: { columns: { title: string; links: { href: string }[] }[] };
  };
};

function load(locale: "cs" | "en" | "de" | "pl" | "uk"): HomeMessages {
  const url = new URL(`./locales/${locale}/common.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as HomeMessages;
}

const expected = {
  cs: { menu: "Statistiky", eyebrow: "04 — Statistiky", overline: "Výsledky" },
  en: { menu: "Statistics", eyebrow: "04 — Statistics", overline: "Results" },
} as const;

for (const locale of ["cs", "en"] as const) {
  test(`${locale}: main menu "${expected[locale].menu}" opens homepage section 04`, () => {
    const { nav } = load(locale).Home;
    const item = nav.links.find((link) => link.href === "#results");
    assert.ok(item, "menu item for #results exists");
    assert.ok(!nav.links.some((link) => link.href === "/statistiky"));
    assert.equal(item.label, expected[locale].menu);
    assert.ok(!nav.links.some((link) => /^(Výsledky|Results)$/.test(link.label)));
  });

  test(`${locale}: homepage section 04 is statistics with a results overline`, () => {
    const { results, footer } = load(locale).Home;
    assert.equal(results.eyebrow, expected[locale].eyebrow);
    assert.equal(results.overline, expected[locale].overline);
    const column = footer.columns.find((col) => col.links.some((l) => l.href === "/results"));
    assert.equal(column?.title, expected[locale].menu);
    assert.ok(
      column?.links.some((l) => l.href === "/statistiky"),
      "footer links /statistiky",
    );
    assert.ok(results.statsLabel.length > 0, "section 04 has the all-statistics button");
  });
}

for (const locale of ["cs", "en", "de", "pl", "uk"] as const) {
  test(`${locale}: Statistiky menu item points at #results, not /statistiky`, () => {
    const { nav, footer } = load(locale).Home;
    const item = nav.links.find((link) => link.href === "#results");
    assert.ok(item, "menu has #results");
    assert.ok(!nav.links.some((link) => link.href === "/statistiky"));
    assert.ok(!nav.links.some((link) => /^(Výsledky|Results)$/.test(link.label)));
    assert.ok(
      footer.columns.some((col) => col.links.some((l) => l.href === "/statistiky")),
      "footer still links /statistiky",
    );
  });
}

const CANONICAL_HREFS = ["#about", "#route", "#date", "#results", "#gallery", "#partners"] as const;

for (const locale of ["cs", "en", "de", "pl", "uk"] as const) {
  test(`${locale}: public menu hrefs are the same in every race phase`, () => {
    const hrefs = load(locale).Home.nav.links.map((link) => link.href);
    assert.deepEqual(hrefs, [...CANONICAL_HREFS]);
  });
}

test("homepage and /vysledky do not inject Online výsledky into the menu", () => {
  const homepage = readFileSync(
    new URL("../components/templates/mcvv-homepage-template.tsx", import.meta.url),
    "utf8",
  );
  const results = readFileSync(
    new URL("../app/[locale]/vysledky/page.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(homepage.includes("withOnlineResultsLink"), false);
  assert.equal(results.includes("withOnlineResultsLink"), false);
  assert.equal(homepage.includes('phase === "C"'), false);
});
