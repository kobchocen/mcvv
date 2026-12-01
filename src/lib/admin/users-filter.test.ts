import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  parseUnlinkedUsersFilter,
  parseUserRoleFilter,
  userRoleFilterWhere,
  userUnlinkedFilterWhere,
  usersListFilterQuery,
} from "./users-filter";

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

describe("parseUnlinkedUsersFilter", () => {
  it("zapne se jen při nesparovano=1", () => {
    assert.equal(parseUnlinkedUsersFilter("1"), true);
    assert.equal(parseUnlinkedUsersFilter("0"), false);
    assert.equal(parseUnlinkedUsersFilter("ano"), false);
    assert.equal(parseUnlinkedUsersFilter(undefined), false);
    assert.equal(parseUnlinkedUsersFilter(""), false);
  });
});

describe("userUnlinkedFilterWhere", () => {
  it("omezí výběr na účty bez runnerId", () => {
    assert.deepEqual(userUnlinkedFilterWhere(true), { runnerId: null });
    assert.deepEqual(userUnlinkedFilterWhere(false), {});
  });
});

describe("usersListFilterQuery", () => {
  it("zachová ostatní filtry a přidá nesparovano=1", () => {
    assert.deepEqual(
      usersListFilterQuery({
        role: "user",
        overeno: "ano",
        q: "novak",
        unlinkedOnly: true,
        page: 3,
      }),
      { role: "user", overeno: "ano", q: "novak", nesparovano: "1", strana: "3" },
    );
  });

  it("vynechá prázdné filtry a první stránku", () => {
    assert.deepEqual(usersListFilterQuery({ unlinkedOnly: false, page: 1 }), {});
    assert.deepEqual(usersListFilterQuery({ q: "pavel", unlinkedOnly: false }), { q: "pavel" });
  });
});
