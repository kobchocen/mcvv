import assert from "node:assert/strict";
import { test } from "node:test";

import { ACCOUNT_MENU_HREFS, claimRunnerHref } from "./menu-links";

test("menu links: account, entries and messages are separate pages", () => {
  assert.deepEqual(ACCOUNT_MENU_HREFS, {
    account: "/ucet",
    entries: "/prihlasky",
    messages: "/zpravy",
  });
});

test("an unlinked account is sent straight to Můj účet, not to the entries page", () => {
  assert.equal(claimRunnerHref(), "/ucet");
});
