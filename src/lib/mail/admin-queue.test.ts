import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { MailKind, MailQueueStatus } from "@prisma/client";

import {
  MAIL_KINDS,
  MAIL_PAGE_SIZE,
  MAIL_STATUSES,
  mailQuery,
  mailWhere,
  parseMailFilters,
  toAdminMailView,
  type MailQueueListRow,
} from "./admin-queue";

function row(overrides: Partial<MailQueueListRow> = {}): MailQueueListRow {
  return {
    id: 1,
    kind: "confirmation",
    toEmail: "runner@example.com",
    replyTo: null,
    subject: "Potvrzení přihlášky",
    text: "Dobrý den,\nvaše přihláška je potvrzená.",
    dedupeKey: "confirmation:2026:1",
    status: "sent",
    attempts: 1,
    lastError: null,
    providerId: "ses-123",
    sentAt: new Date("2026-12-03T06:00:00.000Z"),
    createdAt: new Date("2026-12-03T05:59:00.000Z"),
    ...overrides,
  };
}

describe("parseMailFilters", () => {
  it("parses status, kind, search and page", () => {
    assert.deepEqual(
      parseMailFilters({ stav: "failed", typ: "auth", q: "  doucha  ", strana: "3" }),
      {
        status: "failed",
        kind: "auth",
        q: "doucha",
        page: 3,
      },
    );
  });

  it("ignores unknown status and kind and clamps the page", () => {
    assert.deepEqual(parseMailFilters({ stav: "done", typ: "newsletter", q: "", strana: "0" }), {
      status: null,
      kind: null,
      q: "",
      page: 1,
    });
    assert.equal(parseMailFilters({ strana: "nope" }).page, 1);
    assert.equal(parseMailFilters({ q: "x".repeat(200) }).q.length, 120);
  });

  it("accepts every known status and kind", () => {
    for (const status of MAIL_STATUSES) {
      assert.equal(parseMailFilters({ stav: status }).status, status);
    }
    for (const kind of MAIL_KINDS) {
      assert.equal(parseMailFilters({ typ: kind }).kind, kind);
    }
  });
});

describe("mailWhere and mailQuery", () => {
  it("builds an empty where and query without filters", () => {
    const filters = parseMailFilters({});
    assert.deepEqual(mailWhere(filters), {});
    assert.deepEqual(mailQuery(filters), {});
  });

  it("filters by status, kind and case-insensitive contains on e-mail or subject", () => {
    const filters = parseMailFilters({ stav: "pending", typ: "reminder", q: "Seznam" });
    assert.deepEqual(mailWhere(filters), {
      status: "pending",
      kind: "reminder",
      OR: [{ toEmail: { contains: "Seznam" } }, { subject: { contains: "Seznam" } }],
    });
    assert.deepEqual(mailQuery(filters), { stav: "pending", typ: "reminder", q: "Seznam" });
  });

  it("omits the page from the pagination query", () => {
    const filters = parseMailFilters({ typ: "summary", strana: "4" });
    assert.deepEqual(mailQuery(filters), { typ: "summary" });
    assert.equal(filters.page, 4);
    assert.equal(MAIL_PAGE_SIZE, 50);
  });
});

describe("toAdminMailView", () => {
  it("redacts the body of auth mail and never forwards html", () => {
    const view = toAdminMailView({
      ...row({
        kind: "auth" as MailKind,
        subject: "Přihlášení na mcvv.org",
        text: "Váš odkaz: https://mcvv.org/prihlaseni?token=secret-token",
        status: "sent" as MailQueueStatus,
      }),
      html: "<p>Váš odkaz: https://mcvv.org/prihlaseni?token=secret-token</p>",
    });
    assert.equal(view.bodyHidden, true);
    assert.equal(view.text, null);
    assert.equal(view.kind, "auth");
    assert.equal(view.subject, "Přihlášení na mcvv.org");
    assert.equal("html" in view, false);
  });

  it("keeps the plain text of other kinds and still drops html", () => {
    const text = "Přihláška č. 143 není celá zaplacená.";
    const view = toAdminMailView({
      ...row({ kind: "reminder", text }),
      html: "<p>tajné html</p>",
    });
    assert.equal(view.bodyHidden, false);
    assert.equal(view.text, text);
    assert.equal("html" in view, false);
  });
});
