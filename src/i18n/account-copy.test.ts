import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import routing from "../../next-intl.config";

const LOCALES = ["cs", "en", "de", "pl", "uk"] as const;

type Messages = {
  Home: { nav: Record<string, string> };
  Account: Record<string, string>;
  Entries: Record<string, string>;
};

function load(locale: (typeof LOCALES)[number]): Messages {
  const url = new URL(`./locales/${locale}/common.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Messages;
}

test("/ucet is a routed page", () => {
  assert.equal((routing.pathnames as Record<string, string>)["/ucet"], "/ucet");
});

test("every locale has the same Account keys as cs, all non-empty", () => {
  const keys = Object.keys(load("cs").Account).sort();
  assert.ok(keys.length > 0);
  for (const locale of LOCALES) {
    const account = load(locale).Account;
    assert.deepEqual(Object.keys(account).sort(), keys, locale);
    for (const key of keys) {
      assert.ok(account[key]?.trim(), `${locale}.Account.${key} is empty`);
    }
  }
});

test("the account menu has its own Můj účet label, distinct from the entries label", () => {
  for (const locale of LOCALES) {
    const { nav } = load(locale).Home;
    assert.ok(nav.myAccount?.trim(), `${locale}: nav.myAccount`);
    assert.ok(nav.myEntry?.trim(), `${locale}: nav.myEntry`);
    assert.notEqual(nav.myAccount, nav.myEntry, locale);
  }
});

test("claiming a runner has no note for the organiser any more", () => {
  for (const locale of LOCALES) {
    const entries = load(locale).Entries;
    assert.equal(entries.runnerLinkNoteLabel, undefined, locale);
    assert.equal(entries.runnerLinkNotePlaceholder, undefined, locale);
    assert.ok(entries.runnerLinkSearchPlaceholder?.trim(), locale);
    assert.ok(entries.runnerLinkRequest?.trim(), locale);
  }
});
