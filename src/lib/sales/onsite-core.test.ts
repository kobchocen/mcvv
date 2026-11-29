import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isOnsiteEmail,
  ONSITE_PAYMENT_AUTHOR,
  ONSITE_SALE_LINE_LABEL,
  onsiteReceiptEmail,
  onsiteSaleLineName,
  parseOnsiteEntryInput,
} from "./onsite-core";

const valid = {
  firstName: " Jan ",
  lastName: "Novák",
  birthYear: "1985",
  sex: "M",
  categoryId: "A",
  clubName: "K.O.B. Choceň",
  nationality: "cz",
  bib: "123",
  email: "",
};

describe("parseOnsiteEntryInput", () => {
  it("accepts a complete form and normalises values", () => {
    const parsed = parseOnsiteEntryInput(valid);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.data.firstName, "Jan");
    assert.equal(parsed.data.birthYear, 1985);
    assert.equal(parsed.data.nationality, "CZ");
    assert.equal(parsed.data.bib, 123);
    assert.equal(parsed.data.email, "");
  });
  it("accepts an optional valid e-mail", () => {
    const parsed = parseOnsiteEntryInput({ ...valid, email: "bezec@example.cz" });
    assert.equal(parsed.ok, true);
  });
  it("empty bib or an unchanged suggestion means automatic bib", () => {
    const empty = parseOnsiteEntryInput({ ...valid, bib: "" });
    assert.ok(empty.ok);
    if (empty.ok) {
      assert.equal(empty.data.bib, undefined);
      assert.equal(empty.data.bibAuto, false);
    }
    const kept = parseOnsiteEntryInput({ ...valid, bib: "305", bibAuto: "1" });
    assert.ok(kept.ok && kept.data.bib === 305 && kept.data.bibAuto === true);
    const manual = parseOnsiteEntryInput({ ...valid, bib: "305", bibAuto: "0" });
    assert.ok(manual.ok && manual.data.bibAuto === false);
    assert.deepEqual(parseOnsiteEntryInput({ ...valid, bibAuto: "x" }), {
      ok: false,
      error: "invalid",
      field: "bib",
    });
  });
  it("reports the first invalid field", () => {
    assert.deepEqual(parseOnsiteEntryInput({ ...valid, bib: "0" }), {
      ok: false,
      error: "invalid",
      field: "bib",
    });
    assert.deepEqual(parseOnsiteEntryInput({ ...valid, bib: "12a" }), {
      ok: false,
      error: "invalid",
      field: "bib",
    });
    assert.deepEqual(parseOnsiteEntryInput({ ...valid, sex: "" }), {
      ok: false,
      error: "invalid",
      field: "sex",
    });
    assert.deepEqual(parseOnsiteEntryInput({ ...valid, nationality: "XX" }), {
      ok: false,
      error: "invalid",
      field: "nationality",
    });
    assert.deepEqual(parseOnsiteEntryInput({ ...valid, email: "nope" }), {
      ok: false,
      error: "invalid",
      field: "email",
    });
    assert.deepEqual(parseOnsiteEntryInput({ ...valid, receiptEmail: "nope@" }), {
      ok: false,
      error: "invalid",
      field: "receiptEmail",
    });
    assert.deepEqual(parseOnsiteEntryInput({ ...valid, lastName: "  " }), {
      ok: false,
      error: "invalid",
      field: "name",
    });
  });
});

describe("A6: runner pick, new runner, bib confirmation and e-mail", () => {
  it("accepts a runner id from the register, a new-runner flag and a bib confirmation", () => {
    const parsed = parseOnsiteEntryInput({
      ...valid,
      runnerId: "19850012",
      newRunner: "1",
      bibConfirm: "1",
    });
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    assert.equal(parsed.data.runnerId, "19850012");
    assert.equal(parsed.data.newRunner, true);
    assert.equal(parsed.data.bibConfirm, true);
  });
  it("defaults: no runner id, no new runner, no confirmation", () => {
    const parsed = parseOnsiteEntryInput(valid);
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    assert.equal(parsed.data.runnerId, "");
    assert.equal(parsed.data.newRunner, false);
    assert.equal(parsed.data.bibConfirm, false);
  });
  it("rejects a malformed runner id", () => {
    assert.deepEqual(parseOnsiteEntryInput({ ...valid, runnerId: "1985'--" }), {
      ok: false,
      error: "invalid",
      field: "name",
    });
  });
  it("isOnsiteEmail matches the server rule (empty is fine)", () => {
    assert.equal(isOnsiteEmail(""), true);
    assert.equal(isOnsiteEmail("  "), true);
    assert.equal(isOnsiteEmail("bezec@example.cz"), true);
    assert.equal(isOnsiteEmail("bezec@"), false);
    assert.equal(isOnsiteEmail("bezec example.cz"), false);
    assert.equal(isOnsiteEmail(`${"a".repeat(120)}@example.cz`), false);
    for (const value of ["bezec@", "x@y", "ok@example.cz"]) {
      assert.equal(
        isOnsiteEmail(value),
        parseOnsiteEntryInput({ ...valid, email: value }).ok,
        value,
      );
    }
  });
});

describe("onsiteSaleLineName", () => {
  it("contains runner, category and bib", () => {
    assert.equal(
      onsiteSaleLineName(ONSITE_SALE_LINE_LABEL, "Novák  Jan", "M", 123),
      "Dohláška na místě – Novák Jan, M, č. 123",
    );
  });
  it("never exceeds 80 characters", () => {
    const name = onsiteSaleLineName(ONSITE_SALE_LINE_LABEL, "X".repeat(200), "Veteráni 60", 9999);
    assert.ok(name.length <= 80, `${name.length}`);
    assert.ok(name.endsWith(", Veteráni 60, č. 9999"));
  });
});

describe("ONSITE_PAYMENT_AUTHOR", () => {
  it("fits mcvv_platba.autor VARCHAR(8)", () => {
    assert.ok(ONSITE_PAYMENT_AUTHOR.length <= 8);
  });
});

describe("receipt e-mail on the on-site entry (#223)", () => {
  it("parses an optional receipt e-mail and locale", () => {
    const empty = parseOnsiteEntryInput(valid);
    assert.ok(empty.ok);
    if (!empty.ok) return;
    assert.equal(empty.data.receiptEmail, "");
    assert.equal(empty.data.receiptLocale, "");
    const filled = parseOnsiteEntryInput({
      ...valid,
      receiptEmail: " platce@example.cz ",
      receiptLocale: "de",
    });
    assert.ok(filled.ok);
    if (!filled.ok) return;
    assert.equal(filled.data.receiptEmail, "platce@example.cz");
    assert.equal(filled.data.receiptLocale, "de");
  });

  it("follows the runner's e-mail until the cashier changes or clears it", () => {
    assert.equal(onsiteReceiptEmail("", null), "");
    assert.equal(onsiteReceiptEmail("bezec@example.cz", null), "bezec@example.cz");
    assert.equal(onsiteReceiptEmail("bezec@example.cz", "rodic@example.cz"), "rodic@example.cz");
    assert.equal(onsiteReceiptEmail("bezec@example.cz", ""), "");
  });
});
