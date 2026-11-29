import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  DESKTOP_SPLITS_MIN_WIDTH_PX,
  DESKTOP_SPLITS_QUERY,
  RECENT_LIMIT_DESKTOP_FALLBACK,
  RECENT_LIMIT_DESKTOP_MAX,
  isDesktopSplitsLayout,
  recentVisibleLimit,
} from "./splits-layout";

test("desktop layout starts at 1200 px with a fine pointer, not on tablets", () => {
  assert.equal(DESKTOP_SPLITS_MIN_WIDTH_PX, 1200);
  assert.equal(DESKTOP_SPLITS_QUERY, "(min-width: 1200px) and (pointer: fine)");
  assert.equal(isDesktopSplitsLayout(1199, true), false);
  assert.equal(isDesktopSplitsLayout(1200, true), true);
  assert.equal(isDesktopSplitsLayout(1440, true), true);
  // 10" tablet / iPad landscape, or a laptop-sized touch screen
  assert.equal(isDesktopSplitsLayout(1440, false), false);
  assert.equal(isDesktopSplitsLayout(1024, true), false);
  assert.equal(isDesktopSplitsLayout(1024, false), false);
  assert.equal(isDesktopSplitsLayout(390, false), false);
});

test("recentVisibleLimit fits as many rows as the viewport height allows", () => {
  assert.equal(recentVisibleLimit(560, 56), 10);
  assert.equal(recentVisibleLimit(900, 56), 16);
  assert.equal(recentVisibleLimit(55, 56), 1);
  assert.equal(recentVisibleLimit(0, 56), RECENT_LIMIT_DESKTOP_FALLBACK);
  assert.equal(recentVisibleLimit(800, 0), RECENT_LIMIT_DESKTOP_FALLBACK);
  assert.equal(recentVisibleLimit(-10, 56), RECENT_LIMIT_DESKTOP_FALLBACK);
  assert.equal(recentVisibleLimit(10_000, 56), RECENT_LIMIT_DESKTOP_MAX);
  assert.equal(recentVisibleLimit(200, 56, { min: 3, max: 8 }), 3);
  assert.equal(recentVisibleLimit(800, 56, { min: 3, max: 8 }), 8);
});

test("phone keypad: keys 25 % taller (44 → 55 px, 56 → 70 px), wider gaps, rounded corners", () => {
  const source = readFileSync(
    new URL("../../components/organisms/mcvv-splits-client.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /data-testid="bib-keypad"/);
  assert.match(source, /grid grid-cols-3 gap-2\.5 sm:gap-3" data-testid="bib-keypad"/);
  const keys = source.match(/"h-\[3\.4375rem\] rounded-lg [^"]*sm:h-\[4\.375rem\][^"]*"/g) ?? [];
  assert.equal(keys.length, 2, "číslice i Zapsat mají stejnou výšku a zaoblení");
  assert.equal(3.4375 / 2.75, 1.25);
  assert.equal(4.375 / 3.5, 1.25);
});

test("phone layout: bib field is half width, stamp sits beside it, not under the info boxes", () => {
  const source = readFileSync(
    new URL("../../components/organisms/mcvv-splits-client.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /grid grid-cols-2 gap-2\.5 sm:gap-3/);
  assert.match(source, /desktop \? undefined : "bib-and-stamp"/);
  assert.equal((source.match(/data-testid="stamp-only"/g) ?? []).length, 2);
  const afterCounts = source.split('data-testid="field-counts"')[1] ?? "";
  assert.match(afterCounts, /desktop \? \(/);
  assert.match(afterCounts, /data-testid="stamp-only"/);
  assert.doesNotMatch(afterCounts, /h-12 border border-dashed/);
  const beforeCounts = source.split('data-testid="field-counts"')[0] ?? "";
  assert.match(beforeCounts, /data-testid="stamp-only"/);
  assert.match(beforeCounts, /"bib-and-stamp"/);
});
