import assert from "node:assert/strict";
import { test } from "node:test";

import { galleryHref } from "./filters";

test("archive category link opens the gallery filtered by year and category", () => {
  assert.equal(galleryHref({ year: 2024, categoryId: "L" }), "/fotogalerie?year=2024&kategorie=L");
});
