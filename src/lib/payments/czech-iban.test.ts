import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BANK_IBAN } from "@/lib/entries/spd";
import { compactIban, czechAccountToIban, formatIban, isValidIban } from "./czech-iban";

describe("czechAccountToIban", () => {
  it("převede účet závodu bez předčíslí na známý IBAN", () => {
    assert.equal(czechAccountToIban("2700938285/2010"), BANK_IBAN);
    assert.equal(czechAccountToIban("2700938285 / 2010"), BANK_IBAN);
  });

  it("převede účet s předčíslím (nesplete ho s dlouhým číslem bez pomlčky)", () => {
    assert.equal(czechAccountToIban("19-2000145399/0800"), "CZ6508000000192000145399");
    assert.equal(czechAccountToIban("2700938285/2010"), "CZ8820100000002700938285");
  });

  it("přijme už zadaný platný CZ IBAN (i s mezerami)", () => {
    assert.equal(czechAccountToIban(BANK_IBAN), BANK_IBAN);
    assert.equal(czechAccountToIban(formatIban(BANK_IBAN)), BANK_IBAN);
  });

  it("odmítne neplatný nebo cizí tvar", () => {
    assert.equal(czechAccountToIban(null), null);
    assert.equal(czechAccountToIban(""), null);
    assert.equal(czechAccountToIban("123"), null);
    assert.equal(czechAccountToIban("2700938285"), null);
    assert.equal(czechAccountToIban("CZ0000000000000000000000"), null);
  });
});

describe("isValidIban / formatIban", () => {
  it("ověří kontrolní číslice a formátuje po čtyřech", () => {
    assert.equal(isValidIban(BANK_IBAN), true);
    assert.equal(isValidIban("CZ8820100000002700938286"), false);
    assert.equal(formatIban(BANK_IBAN), "CZ88 2010 0000 0027 0093 8285");
    assert.equal(compactIban("CZ88 2010 0000 0027 0093 8285"), BANK_IBAN);
  });
});
