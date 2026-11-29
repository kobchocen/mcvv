import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { spdSanitizeMessage } from "@/lib/entries/spd";
import { refundQrMessage, refundSpdPayload } from "./refund-qr";

describe("refundSpdPayload", () => {
  it("sestaví SPD na IBAN protiúčtu, ne na účet závodu", () => {
    const payload = refundSpdPayload({
      amount: 250,
      counterAccount: "19-2000145399/0800",
      year: 2026,
      registrationId: 12,
    });
    assert.equal(
      payload,
      "SPD*1.0*ACC:CZ6508000000192000145399*AM:250.00*CC:CZK*MSG:MCVV vraceni startovneho 2026/12*X-VS:202612",
    );
    assert.doesNotMatch(payload, /CZ8820100000002700938285/);
  });

  it("bez protiúčtu nebo částky QR nenabízí", () => {
    assert.equal(
      refundSpdPayload({ amount: 250, counterAccount: null, year: 2026, registrationId: 12 }),
      null,
    );
    assert.equal(
      refundSpdPayload({
        amount: 0,
        counterAccount: "2700938285/2010",
        year: 2026,
        registrationId: 12,
      }),
      null,
    );
  });

  it("zpráva je bez diakritiky a vejde se do 60 znaků", () => {
    assert.equal(refundQrMessage(2026, 12), "MCVV vraceni startovneho 2026/12");
    assert.equal(
      spdSanitizeMessage("MCVV vrácení startovného 2026/12"),
      "MCVV vraceni startovneho 2026/12",
    );
    assert.ok(spdSanitizeMessage(`${"á".repeat(80)}`).length <= 60);
    assert.equal(spdSanitizeMessage("a*b"), "a b");
  });

  it("vezme VS z přihlášky, případně zadaný VS pohybu", () => {
    const payload = refundSpdPayload({
      amount: 100,
      counterAccount: "2700938285/2010",
      vs: "202699",
    });
    assert.match(payload ?? "", /\*X-VS:202699$/);
  });
});
