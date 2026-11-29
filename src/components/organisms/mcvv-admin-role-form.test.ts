import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { selectedRoleValue, shouldSubmitRoleChange } from "./mcvv-admin-role-form-core";

const staff = [
  { value: "admin", label: "Administrátor" },
  { value: "entries", label: "Přihlášky a platby" },
];

describe("selectedRoleValue", () => {
  it("keeps the current role when it is in the list", () => {
    assert.equal(selectedRoleValue("admin", staff), "admin");
  });

  it("falls back to an empty value when the legacy role is missing from the list", () => {
    assert.equal(selectedRoleValue("user", staff), "");
    assert.equal(selectedRoleValue("runner", staff), "");
    assert.equal(selectedRoleValue("registrar", staff), "");
  });
});

describe("shouldSubmitRoleChange", () => {
  it("does not submit an empty value or an unchanged role", () => {
    assert.equal(shouldSubmitRoleChange("", "user"), false);
    assert.equal(shouldSubmitRoleChange(null, "user"), false);
    assert.equal(shouldSubmitRoleChange("user", "user"), false);
  });

  it("submits only a different non-empty role", () => {
    assert.equal(shouldSubmitRoleChange("admin", "user"), true);
    assert.equal(shouldSubmitRoleChange("registrar", "organizer"), true);
  });
});

describe("legacy role form safeguard", () => {
  const src = readFileSync("src/components/organisms/mcvv-admin-role-form.tsx", "utf8");

  it("shows the empty option and selects it when the current role is unknown", () => {
    assert.ok(src.includes("selectedRoleValue(currentRole, roles)"));
    assert.ok(src.includes('selected === ""'));
    assert.ok(src.includes('value=""'));
    assert.ok(src.includes("{emptyLabel}"));
  });

  it("does not submit an empty value or an unchanged role", () => {
    assert.ok(src.includes("shouldSubmitRoleChange(role, currentRole)"));
  });
});

describe("users page role column", () => {
  const src = readFileSync("src/app/[locale]/admin/uzivatele/page.tsx", "utf8");

  it("in v2 shows only assigned grants and the multi-role form, not the simple select", () => {
    assert.match(
      src,
      /access\.v2 \?[\s\S]*grantLabel\([\s\S]*changeUserRoles[\s\S]*:[\s\S]*McvvAdminRoleForm/,
    );
    assert.ok(!src.includes("changeUserRole,"));
    assert.ok(!src.includes("{ changeUserRole"));
  });

  it("keeps the empty-option safeguard on the legacy simple form", () => {
    assert.ok(src.includes('emptyLabel={copy("roleNone")}'));
  });
});

describe("changeUserRole server action", () => {
  const src = readFileSync("src/lib/admin/users.ts", "utf8");
  const start = src.indexOf("export async function changeUserRole");
  const end = src.indexOf("export async function changeUserRoles");
  const fn = src.slice(start, end);

  it("rejects v2 and invalid values before opening a transaction", () => {
    assert.ok(fn.includes("simpleRoleChangeError"));
    assert.ok(fn.indexOf("simpleRoleChangeError") < fn.indexOf("prisma.$transaction"));
  });
});
