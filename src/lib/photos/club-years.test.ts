import assert from "node:assert/strict";
import { test } from "node:test";

import { chipYears, photoYearCounts } from "./club-years";

test("photoYearCounts counts photos per year, newest first", () => {
  const photos = [{ year: 2019 }, { year: 2024 }, { year: 2024 }, { year: 2019 }, { year: 2024 }];
  assert.deepEqual(photoYearCounts(photos), [
    [2024, 3],
    [2019, 2],
  ]);
  assert.deepEqual(photoYearCounts([]), []);
});

test("chipYears shows the newest years and all of them once expanded", () => {
  const years = [2026, 2025, 2024, 2023, 2022];
  assert.deepEqual(chipYears(years, 3, false, null), [2026, 2025, 2024]);
  assert.deepEqual(chipYears(years, 3, true, null), years);
  assert.deepEqual(chipYears(years, 8, false, null), years);
});

test("chipYears keeps a selected older year visible", () => {
  assert.deepEqual(chipYears([2026, 2025, 2024, 2023], 2, false, 2023), [2026, 2025, 2023]);
  assert.deepEqual(chipYears([2026, 2025], 2, false, 1999), [2026, 2025]);
});
