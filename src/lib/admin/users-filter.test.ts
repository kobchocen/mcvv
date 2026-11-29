import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseUserRoleFilter, userRoleFilterWhere } from "./users-filter";

describe("parseUserRoleFilter", () => {
  it("in v2 accepts staff grants including roles without a legacy column", () => {
    assert.deepEqual(parseUserRoleFilter("starter", true), { mode: "v2", role: "starter" });
    assert.deepEqual(parseUserRoleFilter("course_chief", true), {
      mode: "v2",
      role: "course_chief",
    });
    assert.deepEqual(parseUserRoleFilter("finish_watch", true), {
      mode: "v2",
      role: "finish_watch",
    });
    assert.equal(parseUserRoleFilter("timing", true), undefined);
  });

  it("in legacy mode uses the column values", () => {
    assert.deepEqual(parseUserRoleFilter("timing", false), { mode: "legacy", role: "timing" });
    assert.equal(parseUserRoleFilter("course_chief", false), undefined);
  });
});

describe("userRoleFilterWhere", () => {
  it("filters v2 by grants so a user with multiple roles is found", () => {
    assert.deepEqual(userRoleFilterWhere({ mode: "v2", role: "starter" }), {
      roleGrants: { some: { role: "starter" } },
    });
    assert.deepEqual(userRoleFilterWhere({ mode: "legacy", role: "starter" }), { role: "starter" });
    assert.deepEqual(userRoleFilterWhere(undefined), {});
  });
});
