import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ENTRY_STATUS } from "@/lib/entries/status-codes";

import {
  accountLinkForEmail,
  groupSuggestedRunnersByEmail,
  indexUsersByEmail,
  isUnpairedAccountLink,
  suggestRunnersFromRegistrations,
  unpairedAccountsWithYearEntries,
  withRequestedRunner,
  type AccountLinkRecord,
  type RegistrationRunnerLine,
} from "./account-link-status";

const user = (
  overrides: Partial<AccountLinkRecord> & Pick<AccountLinkRecord, "userId" | "email">,
): AccountLinkRecord => ({
  name: overrides.name ?? `User ${overrides.userId}`,
  runnerId: overrides.runnerId ?? null,
  requestedRunnerId: overrides.requestedRunnerId ?? null,
  ...overrides,
});

describe("accountLinkForEmail", () => {
  const users = indexUsersByEmail([
    user({ userId: 1, email: "Linked@mcvv.org", name: "Linked", runnerId: "20060011" }),
    user({ userId: 2, email: "pending@mcvv.org", requestedRunnerId: "20060012" }),
    user({ userId: 3, email: "free@mcvv.org" }),
  ]);

  it("bez e-mailu nebo bez účtu nehlásí falešné nespárování", () => {
    assert.deepEqual(accountLinkForEmail(null, users), { status: "none", user: null });
    assert.deepEqual(accountLinkForEmail("  ", users), { status: "none", user: null });
    assert.equal(accountLinkForEmail("ghost@mcvv.org", users).status, "none");
    assert.equal(isUnpairedAccountLink("none"), false);
    assert.equal(isUnpairedAccountLink("linked"), false);
  });

  it("páruje e-mail bez ohledu na velikost písmen", () => {
    const linked = accountLinkForEmail("linked@MCVV.org", users);
    assert.equal(linked.status, "linked");
    assert.equal(linked.user?.userId, 1);
    assert.equal(linked.user?.runnerId, "20060011");
  });

  it("rozliší čekající žádost a nespárovaný účet", () => {
    assert.equal(accountLinkForEmail("pending@mcvv.org", users).status, "pending");
    assert.equal(accountLinkForEmail("free@mcvv.org", users).status, "unlinked");
    assert.equal(isUnpairedAccountLink("pending"), true);
    assert.equal(isUnpairedAccountLink("unlinked"), true);
  });

  it("při současně vyplněném runnerId bere stav jako spárovaný", () => {
    const map = indexUsersByEmail([
      user({
        userId: 4,
        email: "both@mcvv.org",
        runnerId: "20060011",
        requestedRunnerId: "20060012",
      }),
    ]);
    assert.equal(accountLinkForEmail("both@mcvv.org", map).status, "linked");
  });
});

describe("unpairedAccountsWithYearEntries", () => {
  const users = [
    user({ userId: 1, email: "Free@mcvv.org", name: "Anna Volná" }),
    user({
      userId: 2,
      email: "pending@mcvv.org",
      name: "Petr Čeká",
      requestedRunnerId: "20060012",
    }),
    user({ userId: 3, email: "linked@mcvv.org", name: "Jan Spárovaný", runnerId: "20060011" }),
    user({ userId: 4, email: "none@mcvv.org", name: "Bez přihlášky" }),
  ];

  it("vrátí jen nespárované účty s platnou letošní přihláškou a běžce na ní", () => {
    const rows = unpairedAccountsWithYearEntries(users, [
      {
        email: "free@MCVV.org",
        status: ENTRY_STATUS.confirmed,
        lines: [
          { runnerId: "20060021", runnerName: "Anna A" },
          { runnerId: "20060022", runnerName: "Anna B" },
          { runnerId: "20060021", runnerName: "Anna A" },
        ],
      },
      {
        email: "pending@mcvv.org",
        status: null,
        lines: [{ runnerId: "20060012", runnerName: "Petr" }],
      },
      {
        email: "linked@mcvv.org",
        status: ENTRY_STATUS.paid,
        lines: [{ runnerId: "20060011", runnerName: "Jan" }],
      },
      {
        email: "none@mcvv.org",
        status: ENTRY_STATUS.cancelled,
        lines: [{ runnerId: "19990001", runnerName: "Starý" }],
      },
    ]);
    assert.deepEqual(
      rows.map((row) => ({
        id: row.user.userId,
        runners: row.lines.map((line) => line.runnerId),
      })),
      [
        { id: 2, runners: ["20060012"] },
        { id: 1, runners: ["20060021", "20060022"] },
      ],
    );
  });

  it("zrušenou přihlášku a účet bez e-mailu vynechá, prázdnou platnou přihlášku nechá", () => {
    const rows = unpairedAccountsWithYearEntries(
      [user({ userId: 5, email: "empty@mcvv.org", name: "Prázdná" })],
      [
        { email: "empty@mcvv.org", status: ENTRY_STATUS.unpaid, lines: [] },
        { email: null, status: ENTRY_STATUS.paid, lines: [{ runnerId: "1", runnerName: "X" }] },
      ],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.user.userId, 5);
    assert.deepEqual(rows[0]?.lines, []);
  });
});

describe("suggestRunnersFromRegistrations", () => {
  const lines: RegistrationRunnerLine[] = [
    {
      email: "Ada@mcvv.org",
      year: 2024,
      runnerId: "20060001",
      runnerName: "Ada Stará",
      clubName: "Loňský",
    },
    {
      email: "ada@mcvv.org",
      year: 2026,
      runnerId: "20060002",
      runnerName: "Ada Letos",
      clubName: "Letošní",
    },
    {
      email: "ADA@mcvv.org",
      year: 2025,
      runnerId: "20060001",
      runnerName: "Ada Stará",
      clubName: "Aktuální klub",
    },
    {
      email: "other@mcvv.org",
      year: 2026,
      runnerId: "19990099",
      runnerName: "Cizí",
      clubName: "Jiný",
    },
  ];

  it("deduplikuje běžce, řadí letošní napřed a vezme klub z posledního ročníku", () => {
    const suggestions = suggestRunnersFromRegistrations(lines, "ada@MCVV.org", 2026);
    assert.deepEqual(
      suggestions.map((row) => ({
        id: row.runnerId,
        name: row.name,
        years: row.years,
        lastYear: row.lastYear,
        lastClub: row.lastClub,
        inCurrentYear: row.inCurrentYear,
      })),
      [
        {
          id: "20060002",
          name: "Ada Letos",
          years: [2026],
          lastYear: 2026,
          lastClub: "Letošní",
          inCurrentYear: true,
        },
        {
          id: "20060001",
          name: "Ada Stará",
          years: [2025, 2024],
          lastYear: 2025,
          lastClub: "Aktuální klub",
          inCurrentYear: false,
        },
      ],
    );
  });

  it("seskupí návrhy podle e-mailu", () => {
    const grouped = groupSuggestedRunnersByEmail(lines, 2026);
    assert.equal(grouped.get("ada@mcvv.org")?.length, 2);
    assert.equal(grouped.get("other@mcvv.org")?.[0]?.runnerId, "19990099");
  });

  it("doplní čekajícího běžce, pokud v přihláškách chybí", () => {
    const current = suggestRunnersFromRegistrations(lines, "ada@mcvv.org", 2026);
    const withRequested = withRequestedRunner(current, "20110007", "Nový");
    assert.equal(withRequested[0]?.runnerId, "20110007");
    assert.equal(withRequested[0]?.name, "Nový");
    assert.equal(withRequestedRunner(current, "20060002").length, current.length);
    assert.deepEqual(withRequestedRunner(current, null), current);
  });
});
