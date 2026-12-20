import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import cs from "../../i18n/locales/cs/common.json";
import de from "../../i18n/locales/de/common.json";
import en from "../../i18n/locales/en/common.json";
import pl from "../../i18n/locales/pl/common.json";
import uk from "../../i18n/locales/uk/common.json";
import { DuelLoadingOverlay, isPlainLeftClick } from "./duel-loading";

const read = (path: string) => readFileSync(path, "utf8");

test("duel loading text exists in all 5 languages", () => {
  assert.equal(cs.Runner.duel.loading, "Načítám souboj…");
  assert.equal(en.Runner.duel.loading, "Loading duel…");
  assert.equal(de.Runner.duel.loading, "Duell wird geladen…");
  assert.equal(pl.Runner.duel.loading, "Ładowanie pojedynku…");
  assert.equal(uk.Runner.duel.loading, "Завантаження дуелі…");
});

test("overlay: full-screen fixed layer with spinner, role=status and aria-busy", () => {
  const html = renderToStaticMarkup(
    createElement(DuelLoadingOverlay, { label: cs.Runner.duel.loading }),
  );
  assert.match(html, /data-testid="duel-loading-overlay"/);
  assert.match(html, /class="fixed inset-0 z-\[100\]/);
  assert.match(html, /role="status"/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /animate-spin/);
  assert.ok(html.includes("Načítám souboj…"), html);
});

test("only a plain left click starts the loading indicator (new tab / modifiers ignored)", () => {
  const base = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  assert.equal(isPlainLeftClick(base), true);
  assert.equal(isPlainLeftClick({ ...base, metaKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, ctrlKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, shiftKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, altKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, button: 1 }), false);
  assert.equal(isPlainLeftClick({ ...base, defaultPrevented: true }), false);
});

test("provider dims content, blocks clicks and clears the overlay when the path changes", () => {
  const src = read("src/components/molecules/duel-loading.tsx");
  assert.match(src, /pointer-events-none opacity-60/);
  assert.match(src, /aria-busy=\{pending \|\| undefined\}/);
  assert.match(src, /startedAt !== null && startedAt === pathname/);
  assert.match(src, /createPortal\(<DuelLoadingOverlay/);
});

test("route-level loading.tsx for the duel shows the localized loading text", () => {
  const src = read("src/app/[locale]/bezec/[id]/souboj/[id2]/loading.tsx");
  assert.match(src, /getTranslations\("Runner\.duel"\)/);
  assert.match(src, /t\("loading"\)/);
  assert.match(src, /data-testid="duel-loading"/);
  assert.match(src, /aria-busy="true"/);
});

test("every entry point into the duel shows the loading indicator", () => {
  const profile = read("src/app/[locale]/bezec/[id]/page.tsx");
  const duel = read("src/app/[locale]/bezec/[id]/souboj/[id2]/page.tsx");
  const sections = read("src/components/templates/mcvv-duel-sections.tsx");
  const search = read("src/components/molecules/runner-search.tsx");
  // Profil běžce i stránka Souboje mají poskytovatele překryvu.
  assert.match(profile, /<DuelLoadingProvider>/);
  assert.match(duel, /<DuelLoadingProvider>/);
  // Nejčastější soupeři na profilu.
  assert.match(profile, /<DuelLoadingLink[\s\S]*?souboj\/[\s\S]*?<\/DuelLoadingLink>/);
  // Prohození stran na stránce Souboje.
  assert.match(sections, /<DuelLoadingLink[\s\S]*?data-testid="duel-swap"/);
  // Výběr soupeře v našeptávači (klik i Enter jdou přes go()).
  assert.match(search, /duelLoading\.start\(\);\s*startDuelTransition\(/);
  assert.match(search, /useDuelLoading/);
});
