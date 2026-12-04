import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { rasterizeLogoCached } from "./partner-logos";

const svg = (fill: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="${fill}"/></svg>`,
  );

describe("rasterizeLogoCached", () => {
  it("rasters the same bytes once and a changed logo again", async () => {
    const first = await rasterizeLogoCached(svg("#ff0000"));
    const again = await rasterizeLogoCached(svg("#ff0000"));
    const other = await rasterizeLogoCached(svg("#0000ff"));
    assert.ok(first && again && other);
    assert.equal(again, first);
    assert.notEqual(other, first);
    assert.equal(first.height, 610);
  });

  it("does not cache a failure", async () => {
    assert.equal(await rasterizeLogoCached(Buffer.from("not an image")), null);
    assert.equal(await rasterizeLogoCached(Buffer.from("not an image")), null);
  });
});
