import assert from "node:assert/strict";
import { test } from "node:test";
import { createTranslator } from "next-intl";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ClubLink } from "@/components/molecules/club-link";
import cs from "../../i18n/locales/cs/common.json";
import { McvvLockedEntry, type MyLockedEntry } from "./mcvv-my-entries";

const entry: MyLockedEntry = {
  year: 2026,
  id: 1,
  status: 3,
  slot: "standard",
  lines: [
    {
      runnerId: "19580202",
      entryFee: 0,
      bib: 42,
      runner: { name: "Karel Starý" },
      club: { name: "K.O.B. Choceň" },
      category: { name: "muži nad 60 let", entryFee: 0 },
    },
    {
      runnerId: "19750504",
      entryFee: 0,
      bib: 1,
      runner: { name: "Pavel Švadlena" },
      club: { name: "K.O.B. Choceň" },
      category: { name: "muži nad 50 let", entryFee: 0 },
    },
  ],
  payments: [],
};

const Provider = NextIntlClientProvider as unknown as ComponentType<{
  locale: string;
  messages: unknown;
  children?: ReactNode;
}>;

function withIntl(child: ReactNode) {
  return createElement(Provider, { locale: "cs", messages: cs }, child);
}

async function render(starts: Record<string, { bib: number; startTime: string }>) {
  const t = createTranslator({
    locale: "cs",
    messages: cs,
    namespace: "Entries",
  } as never) as never;
  const element = await McvvLockedEntry({
    entry,
    slots: [],
    locale: "cs",
    copy: t,
    starts,
  });
  return renderToStaticMarkup(withIntl(element));
}

test("vlastní uzavřená přihláška: číslo a čas startu (i pořadatele od 8:00) u řádku běžce", async () => {
  const html = await render({
    "19580202": { bib: 42, startTime: "10:25:15" },
    "19750504": { bib: 1, startTime: "08:00:00" },
  });
  assert.equal((html.match(/data-testid="start-badge"/g) ?? []).length, 2);
  assert.match(html, />č\. 42</);
  assert.match(html, />Start 10:25:15</);
  assert.match(html, />č\. 1</);
  assert.match(html, />Start 08:00:00</);
});

test("vlastní uzavřená přihláška: bez zveřejněné startovky (prázdné starty) žádný štítek", async () => {
  const html = await render({});
  assert.ok(!html.includes("start-badge"));
  assert.ok(!html.includes("č. 42"));
});

test("klub ve startovce vede na startovku klubu, ne na profil klubu", () => {
  const html = renderToStaticMarkup(
    withIntl(createElement(ClubLink, { id: "CHC", name: "K.O.B. Choceň", to: "startlist" })),
  );
  assert.match(html, /href="\/cs\/startovka\/klub\/chc-k-o-b-chocen"/);
  assert.ok(!html.includes("/kluby/"));
});
