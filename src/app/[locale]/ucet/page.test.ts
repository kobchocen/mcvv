import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const account = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const entries = readFileSync(new URL("../prihlasky/page.tsx", import.meta.url), "utf8");
const claimForm = readFileSync(
  new URL("../../../components/organisms/mcvv-account-runner-link.tsx", import.meta.url),
  "utf8",
);

test("/ucet sends signed-out visitors to the login and back", () => {
  assert.match(account, /if \(!session\)/);
  assert.match(account, /pathname: "\/prihlaseni", query: \{ next: "\/ucet" \}/);
});

test("/ucet shows the runner link first and the account/e-mail settings below it", () => {
  const runner = account.indexOf("<McvvAccountRunnerLink");
  const promo = account.indexOf("<McvvAccountPromotionForm");
  assert.ok(runner > 0 && promo > runner);
});

test("the claim form has no message for the organiser", () => {
  assert.doesNotMatch(claimForm, /noteLabel|notePlaceholder|name="note"/);
  assert.doesNotMatch(claimForm, /formData\.set\("note"/);
});

test("/prihlasky no longer holds the runner profile, account settings or messages section", () => {
  assert.doesNotMatch(entries, /McvvAccountRunnerLink|loadAccountRunnerLink/);
  assert.doesNotMatch(entries, /McvvAccountPromotionForm/);
  assert.doesNotMatch(entries, /McvvMessageThread|id="zpravy"/);
});
