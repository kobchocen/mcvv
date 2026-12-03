import assert from "node:assert/strict";
import { test } from "node:test";
import { createTranslator } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import cs from "../../i18n/locales/cs/common.json";
import de from "../../i18n/locales/de/common.json";
import en from "../../i18n/locales/en/common.json";
import pl from "../../i18n/locales/pl/common.json";
import uk from "../../i18n/locales/uk/common.json";
import type { LinkedRunnerEntry } from "@/lib/entries/linked-entry-core";
import { McvvLinkedRunnerEntry } from "./mcvv-my-entries";

const linked: LinkedRunnerEntry = {
  year: 2026,
  id: 7,
  slot: "standard",
  cancelled: false,
  submittedBy: "Jana Nováková",
  line: {
    runnerId: "19750504",
    runnerName: "Pavel Švadlena",
    clubName: "K.O.B. Choceň",
    categoryName: "muži nad 50 let",
    bib: 1,
    fee: 0,
    paid: true,
  },
};

function render(locale: "cs" | "en" | "de" | "pl" | "uk", messages: unknown, start: unknown) {
  const t = createTranslator({ locale, messages, namespace: "Entries" } as never) as never;
  return renderToStaticMarkup(
    createElement(McvvLinkedRunnerEntry, { entry: linked, copy: t, start: start as never }),
  );
}

test("cizí přihláška (jen čtení): číslo i čas startu ve zvýrazněném štítku", () => {
  const html = render("cs", cs, { bib: 1, startTime: "08:00:00" });
  assert.match(html, /data-testid="start-badge"/);
  assert.match(html, /tabular-nums/);
  assert.match(html, /data-testid="start-badge-bib">č\. 1</);
  assert.match(html, /data-testid="start-badge-time">Start 08:00:00</);
  // staré mlčenlivé „· startovní číslo 1“ za ročníkem je pryč
  assert.ok(!html.includes("startovní číslo"));
});

test("cizí přihláška: bez zveřejněné startovky / bez čísla se nic neukáže (ani číslo z řádku)", () => {
  for (const start of [null, undefined]) {
    const html = render("cs", cs, start);
    assert.ok(!html.includes("start-badge"));
    assert.ok(!html.includes("č. 1"));
  }
});

test("štítek se překládá ve všech 5 jazycích", () => {
  const expected = {
    cs: ["č. 1", "Start 08:00:00"],
    en: ["No. 1", "Start 08:00:00"],
    de: ["Nr. 1", "Start 08:00:00"],
    pl: ["nr 1", "Start 08:00:00"],
    uk: ["№ 1", "Старт 08:00:00"],
  } as const;
  const all = { cs, en, de, pl, uk };
  for (const [locale, [bib, time]] of Object.entries(expected)) {
    const html = render(locale as keyof typeof all, all[locale as keyof typeof all], {
      bib: 1,
      startTime: "08:00:00",
    });
    assert.ok(html.includes(`>${bib}<`), locale);
    assert.ok(html.includes(`>${time}<`), locale);
  }
});
