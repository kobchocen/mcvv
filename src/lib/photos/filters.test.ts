import assert from "node:assert/strict";
import { test } from "node:test";

import {
  filterLabel,
  galleryHref,
  hasPhotoFilter,
  parseGalleryFilters,
  photoResultsJoin,
} from "./filters";

test("parseGalleryFilters reads year, club, category and runner", () => {
  assert.deepEqual(
    parseGalleryFilters({ year: "2024", klub: "lpu", kategorie: "l", bezec: " 19970123 " }),
    { year: 2024, clubId: "LPU", categoryId: "L", runnerId: "19970123" },
  );
});

test("parseGalleryFilters ignores empty and malformed values", () => {
  assert.deepEqual(parseGalleryFilters({ year: "abc", klub: "", kategorie: "  ", bezec: "" }), {
    year: null,
    clubId: undefined,
    categoryId: undefined,
    runnerId: undefined,
  });
  const bad = parseGalleryFilters({ year: "2024.5", klub: "x'; DROP", kategorie: "LL" });
  assert.equal(bad.year, null);
  assert.equal(bad.clubId, undefined);
  assert.equal(bad.categoryId, undefined);
});

test("parseGalleryFilters takes the first of a repeated parameter", () => {
  const parsed = parseGalleryFilters({ klub: ["lpu", "chc"] as unknown as string });
  assert.equal(parsed.clubId, "LPU");
});

test("hasPhotoFilter is true for a club or a category only", () => {
  assert.equal(hasPhotoFilter({}), false);
  assert.equal(hasPhotoFilter({ clubId: "LPU" }), true);
  assert.equal(hasPhotoFilter({ categoryId: "L" }), true);
});

test("galleryHref builds the query in a stable order and omits empty parts", () => {
  assert.equal(galleryHref({}), "/fotogalerie");
  assert.equal(galleryHref({ year: 2024 }), "/fotogalerie?year=2024");
  assert.equal(
    galleryHref({ year: 2024, clubId: "LPU", categoryId: "L", runnerId: "19970123" }),
    "/fotogalerie?year=2024&klub=LPU&kategorie=L&bezec=19970123",
  );
  assert.equal(galleryHref({ clubId: "LPU" }), "/fotogalerie?klub=LPU");
});

test("filterLabel joins the active parts", () => {
  assert.equal(filterLabel({ category: "dorostenci", year: 2024 }), "dorostenci · 2024");
  assert.equal(filterLabel({ club: "OK Lokomotiva", year: null }), "OK Lokomotiva");
  assert.equal(
    filterLabel({ club: "LPU", category: "dorostenci", year: 2024 }),
    "LPU · dorostenci · 2024",
  );
});

test("photoResultsJoin matches photos to the result of the same year", () => {
  const sql = photoResultsJoin({ year: 2024, clubId: "LPU", categoryId: "L" });
  assert.match(sql.sql, /t\.rok = f\.rok/);
  assert.match(sql.sql, /f\.has_image = 1/);
  assert.match(sql.sql, /f\.rok = \?/);
  assert.match(sql.sql, /t\.klub_id = \?/);
  assert.match(sql.sql, /t\.kateg_id = \?/);
  assert.deepEqual(sql.values, [2024, "LPU", "L"]);
});

test("photoResultsJoin without filters only restricts to published photos", () => {
  const sql = photoResultsJoin({ year: null });
  assert.doesNotMatch(sql.sql, /f\.rok = \?/);
  assert.doesNotMatch(sql.sql, /t\.klub_id/);
  assert.deepEqual(sql.values, []);
});

test("categoryNameOf takes the name from the category registry, case-insensitively", async () => {
  const { categoryNameOf } = await import("./filters");
  const registry = [
    { id: "L", name: "dorostenci" },
    { id: "K", name: "žákyně" },
  ];
  assert.equal(categoryNameOf("L", registry), "dorostenci");
  assert.equal(categoryNameOf("k", registry), "žákyně");
  assert.equal(categoryNameOf("Z", registry), "Z");
});
