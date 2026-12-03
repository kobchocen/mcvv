import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseCzechAccount, refundsAbo, refundsCsv, type RefundExportRow } from "./refund-export";

const row = (over: Partial<RefundExportRow> = {}): RefundExportRow => ({
  year: 2026,
  registrationId: 12,
  name: "Novák",
  email: "a@b.cz",
  paid: 200,
  fee: 0,
  refund: 200,
  counterAccount: "19-2000145399/0800",
  counterName: "Novák",
  withdrawnAt: new Date("2026-11-20T00:00:00Z"),
  statusLabel: "Zrušená",
  vs: "202612",
  ...over,
});

function aboLines(abo: string): string[] {
  assert.ok(abo.endsWith("\r\n"), "soubor musí končit CRLF");
  return abo.slice(0, -2).split("\r\n");
}

function assertPureAboAscii(abo: string): void {
  assert.ok(!abo.startsWith("\uFEFF"), "ABO nesmí začínat BOM");
  assert.equal(abo.includes("\r\n"), true);
  assert.equal(abo.replaceAll("\r\n", "").includes("\n"), false, "zakázané samostatné LF");
  assert.equal(abo.replaceAll("\r\n", "").includes("\r"), false, "zakázané samostatné CR");
  for (const ch of abo) {
    const code = ch.charCodeAt(0);
    const ok = code === 10 || code === 13 || (code >= 32 && code <= 126);
    assert.ok(ok, `nepovolený znak code=${code}`);
  }
}

describe("refundsCsv", () => {
  it("má BOM, hlavičku a escapuje středník", () => {
    const csv = refundsCsv([row({ name: "Novák; ml." })]);
    assert.ok(csv.startsWith("\uFEFF"));
    assert.match(csv, /rok;prihlaska;nazev/);
    assert.match(csv, /"Novák; ml."/);
    assert.match(csv, /2026-11-20/);
  });
});

describe("parseCzechAccount / refundsAbo", () => {
  it("rozpozná účet s předčíslím i účet závodu", () => {
    assert.deepEqual(parseCzechAccount("19-2000145399/0800"), {
      prefix: "19",
      number: "2000145399",
      bank: "0800",
    });
    assert.deepEqual(parseCzechAccount("2700938285/2010"), {
      prefix: "0",
      number: "2700938285",
      bank: "2010",
    });
  });

  it("sestaví platné Fio ABO 1501 a vynechá řádky bez protiúčtu nebo s nulovou vratkou", () => {
    const { abo, skipped } = refundsAbo(
      [
        row(),
        row({ counterAccount: "2700938285/2010", refund: 150, registrationId: 14, vs: "202614" }),
        row({ counterAccount: "123-456789/0300", refund: 80.5, registrationId: 15, vs: "202615" }),
        row({ counterAccount: "1234567890/5500", refund: 1, registrationId: 16, vs: "16" }),
        row({ counterAccount: null, registrationId: 13 }),
        row({ refund: 0, registrationId: 17, counterAccount: "19-2000145399/0800" }),
      ],
      { due: new Date("2026-12-03T00:00:00Z") },
    );
    assert.equal(skipped, 2);
    assertPureAboAscii(abo);

    const lines = aboLines(abo);
    // UHL1: 46 znaků obsahu + CRLF = 48 bajtů. Pozice 31–40 = číslo komitenta.
    assert.equal(lines[0]!.length, 46);
    assert.equal(Buffer.byteLength(`${lines[0]!}\r\n`, "ascii"), 48);
    assert.equal(lines[0]!.slice(30, 40), "0000000000");
    assert.equal(lines[0], "UHL1031226MCVV                0000000000001999");
    assert.equal(lines[1], "1 1501 001000 2010");
    // 200 + 150 + 80,50 + 1 = 431,50 Kč = 43150 haléřů
    assert.equal(lines[2], "2 000000-2700938285 43150 031226");
    assert.equal(
      lines[3],
      "000019-2000145399 20000 0000202612 08000000   AV:Vraceni startovneho MCVV 2026/12",
    );
    assert.equal(
      lines[4],
      "000000-2700938285 15000 0000202614 20100000   AV:Vraceni startovneho MCVV 2026/14",
    );
    assert.equal(
      lines[5],
      "000123-0000456789 8050 0000202615 03000000   AV:Vraceni startovneho MCVV 2026/15",
    );
    assert.equal(
      lines[6],
      "000000-1234567890 100 0000000016 55000000   AV:Vraceni startovneho MCVV 2026/16",
    );
    assert.equal(lines[7], "3 +");
    assert.equal(lines[8], "5 +");
    assert.equal(lines.length, 9);

    const itemHellers = [20000, 15000, 8050, 100];
    assert.equal(
      itemHellers.reduce((sum, value) => sum + value, 0),
      43150,
    );
  });

  it("počítá splatnost v Europe/Prague, ne v UTC", () => {
    // 2. 12. 2026 23:30 UTC = 3. 12. 2026 00:30 SEČ
    const { abo } = refundsAbo([row()], { due: new Date("2026-12-02T23:30:00Z") });
    const lines = aboLines(abo);
    assert.equal(lines[0], "UHL1031226MCVV                0000000000001999");
    assert.equal(lines[2], "2 000000-2700938285 20000 031226");
  });
});
