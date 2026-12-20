import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { AbstractIntlMessages } from "next-intl";

import {
  GLOBAL_CLIENT_MESSAGE_PATHS,
  pickClientMessages,
  type ScopedClientNamespace,
} from "./client-messages";
import csMessages from "./locales/cs/common.json";

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (/.tsx?$/.test(entry) && !entry.endsWith(".test.ts")) {
      out.push(full);
    }
  }
  return out;
}

const SCOPED_NAMESPACES: ReadonlySet<ScopedClientNamespace> = new Set([
  "Admin",
  "CashDesk",
  "Dobeh",
  "Finish",
  "Leader",
  "OnlineResults",
  "Predstart",
  "Prestarter",
  "Record",
  "Resultboard",
  "ResultboardSettings",
  "Simulation",
  "Speaker",
  "Splits",
  "Starter",
  "Teams",
]);

test("pickClientMessages shrinks public payload from ~240 KB to under 5 KB", () => {
  const fullSize = JSON.stringify(csMessages).length;
  const picked = pickClientMessages(csMessages as unknown as AbstractIntlMessages);
  const pickedSize = JSON.stringify(picked).length;

  assert.ok(fullSize > 150_000, "full cs messages should be large");
  assert.ok(pickedSize < 5_000, `global client messages too large: ${pickedSize} B`);
  assert.equal(
    (picked as Record<string, Record<string, Record<string, string>>>).Runner?.duel?.loading,
    csMessages.Runner.duel.loading,
  );
  assert.deepEqual(
    (picked as Record<string, Record<string, unknown>>).Home?.hero,
    csMessages.Home.hero,
  );
});

test("every client useTranslations namespace is covered by global or scoped client messages", () => {
  const globalSet = new Set<string>(GLOBAL_CLIENT_MESSAGE_PATHS);
  const used = new Set<string>();
  for (const file of walkTsFiles("src")) {
    const content = readFileSync(file, "utf8");
    for (const match of content.matchAll(/useTranslations(s*["']([^"']+)["']s*)/g)) {
      used.add(match[1]);
    }
  }

  for (const ns of used) {
    const top = ns.split(".")[0];
    const coveredByGlobal =
      globalSet.has(ns) || globalSet.has(top) || [...globalSet].some((g) => g.startsWith(`${ns}.`));
    const coveredByScoped = SCOPED_NAMESPACES.has(top as ScopedClientNamespace);
    assert.ok(
      coveredByGlobal || coveredByScoped,
      `useTranslations("${ns}") is missing from client-messages coverage`,
    );
  }
});

test("LocaleLayout uses pickClientMessages instead of passing all messages", () => {
  const layout = readFileSync("src/app/[locale]/layout.tsx", "utf8");
  assert.match(layout, /pickClientMessages\(/);
});
