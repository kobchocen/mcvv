import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { McvvNavbarAccount, McvvNavbarRunner } from "@/lib/account/navbar-types";
import cs from "../../i18n/locales/cs/common.json";
import { AccountMenuPanel } from "./mcvv-account-menu";

const nav = cs.Home.nav;
const copy = {
  myAccount: nav.myAccount,
  myEntry: nav.myEntry,
  admin: nav.admin,
  logout: nav.logout,
  loggingOut: nav.loggingOut,
  messages: nav.messages,
  unreadMessages: nav.unreadMessages,
  accountMenuLabel: nav.accountMenuLabel,
  metricPb: nav.metricPb,
  metricStarts: nav.metricStarts,
  metricLast: nav.metricLast,
  lastStartValue: nav.lastStartValue,
  startBlockTitle: nav.startBlockTitle,
  startBlockBib: nav.startBlockBib,
  linkRunner: nav.linkRunner,
  runnerClaimPending: nav.runnerClaimPending,
};

function account(currentYearStart: McvvNavbarRunner["currentYearStart"]): McvvNavbarAccount {
  return {
    name: "Pavel Švadlena",
    email: "pavel@example.com",
    runner: {
      runnerId: "19750504",
      pb: 1210,
      startsCount: 12,
      lastStart: { year: 2025, time: 1250 },
      currentYearStart,
    },
  };
}

function render(value: McvvNavbarAccount) {
  return renderToStaticMarkup(
    createElement(AccountMenuPanel, { account: value, copy, locale: "cs" }),
  );
}

test("menu s letošním startem: ročník, čas a číslo ve zvýrazněném bloku pod PB / ÚČASTÍ / POSLEDNÍ", () => {
  const html = render(account({ year: 2026, bib: 1, startTime: "08:00:00" }));
  assert.match(html, /data-testid="nav-account-start"/);
  assert.match(html, />Start 2026</);
  assert.match(html, /data-testid="nav-account-start-time"[^>]*>08:00:00</);
  assert.match(html, /data-testid="nav-account-start-bib"[^>]*>č\. 1</);
  assert.match(html, /tabular-nums/);
  // blok je až za souhrnem PB / účasti / poslední
  assert.ok(html.indexOf('nav-account-start"') > html.indexOf(nav.metricLast));
});

test("menu bez letošního startu (nezveřejněná startovka, bez čísla) blok nezobrazí", () => {
  const html = render(account(null));
  assert.ok(!html.includes("nav-account-start"));
  assert.ok(html.includes(nav.metricPb));
});

test("menu bez spárovaného běžce blok nezobrazí", () => {
  const html = render({ name: "Host", email: "host@example.com", runner: null });
  assert.ok(!html.includes("nav-account-start"));
});
