import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  extraTestRosterHits,
  isTestRosterHitId,
  onsiteClubText,
  onsiteRegisteredByName,
  onsiteRunnerName,
} from "./onsite-runner-core";

describe("onsiteRunnerName", () => {
  it("splits the register name into surname and first name", () => {
    assert.deepEqual(onsiteRunnerName("Nováková Jana"), {
      lastName: "Nováková",
      firstName: "Jana",
    });
    assert.deepEqual(onsiteRunnerName("  van  der Berg  Jan "), {
      lastName: "van der Berg",
      firstName: "Jan",
    });
    assert.deepEqual(onsiteRunnerName("Novák"), { lastName: "Novák", firstName: "" });
  });
  it("re-joined name equals the register name (exact pairing on save)", () => {
    const { lastName, firstName } = onsiteRunnerName("Šlajs Tomáš");
    assert.equal(`${lastName} ${firstName}`, "Šlajs Tomáš");
  });
});

describe("onsiteRegisteredByName (test mode)", () => {
  const roster = [
    { bib: 12, name: "Novák Jan", birthYear: 1980 },
    { bib: 300, name: "Svoboda Petr", birthYear: null },
  ];
  it("finds a test runner by name (case-insensitive) and year when known", () => {
    assert.deepEqual(onsiteRegisteredByName(roster, "novák  jan", 1980), {
      bib: 12,
      registrationId: null,
    });
    assert.equal(onsiteRegisteredByName(roster, "Novák Jan", 1990), null);
    assert.deepEqual(onsiteRegisteredByName(roster, "Svoboda Petr", 1975)?.bib, 300);
    assert.equal(onsiteRegisteredByName(roster, "Dvořák Jan", 1980), null);
  });
});

describe("onsiteClubText", () => {
  it("drops the id suffix of an ambiguous club option", () => {
    assert.equal(onsiteClubText("SK Praha (123)"), "SK Praha");
    assert.equal(onsiteClubText(" K.O.B. Choceň "), "K.O.B. Choceň");
    assert.equal(onsiteClubText(""), "");
  });
});

describe("extraTestRosterHits", () => {
  const roster = [
    { bib: 901, name: "Fiktivní Eva", birthYear: 1999 },
    { bib: 12, name: "Novák Jan", birthYear: 1980 },
  ];
  it("suggests fictional test runners by surname and marks them registered", () => {
    const extra = extraTestRosterHits(roster, { lastName: "Fikt" }, []);
    assert.equal(extra.length, 1);
    assert.equal(extra[0]?.name, "Fiktivní Eva");
    assert.deepEqual(extra[0]?.registered, { bib: 901, registrationId: null });
    assert.equal(isTestRosterHitId(extra[0]?.id ?? ""), true);
  });
  it("skips names already present from the official register", () => {
    const existing = [
      {
        id: "1990xxxx",
        name: "Fiktivní Eva",
        lastName: "Fiktivní",
        firstName: "Eva",
        birthYear: 1999,
        sex: "F" as const,
        nationality: null,
        club: null,
        lastYear: null,
        registered: { bib: 901, registrationId: null },
      },
    ];
    assert.deepEqual(extraTestRosterHits(roster, { lastName: "Fikt" }, existing), []);
  });
});
