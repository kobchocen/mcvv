import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { STAT_SLUGS } from "@/lib/stats/core";

const read = (path: string) => readFileSync(path, "utf8");

describe("sjednocení tisků do /admin/tisky (MD-118)", () => {
  it("v /admin/tisk zůstane jen tisk startovních čísel", () => {
    const src = read("src/app/[locale]/admin/tisk/page.tsx");
    assert.match(src, /title: "Tisk startovních čísel"/);
    assert.match(src, /\/api\/admin\/tisk\/cisla/);
    assert.doesNotMatch(src, /presentation-reports/);
    assert.doesNotMatch(src, /\/api\/admin\/tisk\/prezentace/);
    assert.doesNotMatch(src, /\/api\/admin\/startovka\/pdf/);
  });

  it("sestavy pro prezentaci a statistiky jsou na /admin/tisky", () => {
    const src = read("src/app/[locale]/admin/tisky/page.tsx");
    assert.match(src, /data-testid="presentation-reports"/);
    assert.match(src, /\/api\/admin\/tisk\/prezentace/);
    assert.match(src, /\/api\/admin\/startovka\/pdf/);
    assert.match(src, /data-testid="stats-prints"/);
    assert.match(src, /STAT_SLUGS\.map/);
    assert.match(src, /\/api\/statistiky\/\$\{slug\}\/pdf/);
    assert.match(src, /print-stat-\$\{slug\}/);
    assert.equal(STAT_SLUGS.length, 8);
    assert.match(src, /canAccess\("prints\.office", "read"\)/);
  });

  it("veřejné stránky statistik nemají tlačítko tiskového PDF", () => {
    const page = read("src/app/[locale]/statistiky/[slug]/page.tsx");
    const template = read("src/components/templates/mcvv-stats-page.tsx");
    assert.doesNotMatch(page, /\/api\/statistiky\/\$\{slug\}\/pdf/);
    assert.doesNotMatch(page, /printPdf/);
    assert.doesNotMatch(page, /getSession/);
    assert.doesNotMatch(template, /stats-print-pdf/);
    assert.doesNotMatch(template, /print\?:/);
  });
});
