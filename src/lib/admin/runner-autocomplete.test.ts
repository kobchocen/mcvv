import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runnerIdFromAutocomplete, type RunnerAutocompleteHit } from "./runner-autocomplete";

const picked: RunnerAutocompleteHit = {
  id: "19750001",
  name: "Novák Jan",
  born: "1975",
  lastClub: "SK Choceň",
};

describe("runnerIdFromAutocomplete", () => {
  it("uses the picked runner even when the query looks like another id", () => {
    assert.equal(runnerIdFromAutocomplete("20020026", picked), "19750001");
  });

  it("accepts a typed 8-digit runner id without a pick", () => {
    assert.equal(runnerIdFromAutocomplete("19750001", null), "19750001");
    assert.equal(runnerIdFromAutocomplete("  19750001  ", null), "19750001");
  });

  it("returns null for a name or incomplete id without a pick", () => {
    assert.equal(runnerIdFromAutocomplete("Novák", null), null);
    assert.equal(runnerIdFromAutocomplete("1975000", null), null);
    assert.equal(runnerIdFromAutocomplete("1975000a", null), null);
    assert.equal(runnerIdFromAutocomplete("", null), null);
    assert.equal(runnerIdFromAutocomplete("   ", null), null);
  });
});
