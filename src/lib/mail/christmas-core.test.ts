import assert from "node:assert/strict";
import { test } from "node:test";

import { photoSentence, photoWord, renderChristmasMail } from "./christmas-core";
import {
  campaignDedupeKey,
  pickPreviewRecipient,
  planFinisherRecipients,
} from "./finisher-recipients-core";

// Smyšlení běžci (žádná reálná osobní data).
const A = { runnerId: "19900001", name: "Testovací Běžec A" };
const B = { runnerId: "19905002", name: "Testovací Běžkyně B" };
const C = { runnerId: "20000003", name: "Testovací Běžec C" };
const D = { runnerId: "20100004", name: "Testovací Běžec D" };
const verified = new Date("2026-01-01T00:00:00Z");

function plan(overrides: Partial<Parameters<typeof planFinisherRecipients>[0]> = {}) {
  return planFinisherRecipients({
    participants: [A, B, C, D],
    accounts: [
      { email: "A@example.test", emailVerified: verified, runnerId: A.runnerId },
      { email: "b@example.test", emailVerified: verified, runnerId: B.runnerId },
      { email: "c@example.test", emailVerified: null, runnerId: C.runnerId },
      { email: "x@example.test", emailVerified: verified, runnerId: null },
    ],
    optOutEmails: [],
    alreadyQueuedEmails: [],
    ...overrides,
  });
}

test("příjemci: jen spárovaní s ověřeným účtem, adresa účtu, jeden běžec na e-mail", () => {
  const result = plan();
  assert.deepEqual(
    result.toSend.map((r) => [r.email, r.runnerId]),
    [
      ["a@example.test", A.runnerId],
      ["b@example.test", B.runnerId],
    ],
  );
  assert.equal(result.totals.participants, 4);
  assert.equal(result.totals.paired, 2);
  assert.equal(result.totals.unpaired, 2);
});

test("příjemci: opt-out a již zařazení se vynechají, zařazení zůstanou ve vzorcích", () => {
  const result = plan({
    optOutEmails: ["a@EXAMPLE.test"],
    alreadyQueuedEmails: ["b@example.test"],
  });
  assert.equal(result.toSend.length, 0);
  assert.equal(result.totals.skippedOptOut, 1);
  assert.equal(result.totals.skippedAlreadyQueued, 1);
  assert.deepEqual(
    result.eligible.map((r) => r.runnerId),
    [B.runnerId],
  );
});

test("příjemci: vyřazení kampaní a duplicitní běžec", () => {
  const result = plan({
    participants: [A, A, B],
    include: (r) => r.runnerId !== B.runnerId,
  });
  assert.equal(result.totals.participants, 2);
  assert.equal(result.totals.skippedByCampaign, 1);
  assert.deepEqual(
    result.toSend.map((r) => r.runnerId),
    [A.runnerId],
  );
});

test("vzorek pro test podle ID běžce", () => {
  const { eligible } = plan();
  assert.equal(pickPreviewRecipient(eligible, B.runnerId)?.email, "b@example.test");
  assert.equal(pickPreviewRecipient(eligible, C.runnerId), null);
  assert.equal(pickPreviewRecipient(eligible)?.runnerId, A.runnerId);
});

test("dedupe klíč je stabilní a bez adresy v čitelné podobě", () => {
  const key = campaignDedupeKey("xmas", 2026, " A@example.test ");
  assert.equal(key, campaignDedupeKey("xmas", 2026, "a@example.test"));
  assert.match(key!, /^xmas:2026:[0-9a-f]{40}$/);
  assert.ok(key!.length <= 120);
});

test("tvary fotek", () => {
  assert.equal(photoWord(1), "fotka");
  assert.equal(photoWord(3), "fotky");
  assert.equal(photoWord(5), "fotek");
  assert.equal(photoSentence(0), null);
  assert.equal(photoSentence(12), "V galerii je 12 fotek, na kterých jsi.");
});

const base = {
  year: 2026,
  site: "https://mcvv.org/",
  unsubscribeUrl: "https://mcvv.org/cs/odhlasit/tok",
};

test("vánoční e-mail se soupeřem: odkaz na souboj, skóre, fotky ze všech ročníků", () => {
  const mail = renderChristmasMail({
    ...base,
    data: {
      runnerId: A.runnerId,
      rival: { id: D.runnerId, name: "Soupeř <D>", common: 7, wins: 6, losses: 1 },
      photoCount: 3,
    },
  });
  assert.equal(mail.subject, "Veselé Vánoce a dárky z Velké Verandy 🎄");
  assert.ok(mail.html.includes("https://mcvv.org/cs/bezec/19900001/souboj/20100004"));
  assert.ok(mail.html.includes("Soupeř &lt;D&gt;"));
  assert.ok(mail.text.includes("(7 společných ročníků, skóre 6 : 1)"));
  assert.ok(mail.text.includes("V galerii jsou 3 fotky, na kterých jsi."));
  assert.ok(mail.html.includes("Ahoj,"));
  assert.ok(mail.html.includes("5. 12. 2027"));
  assert.ok(mail.html.includes(base.unsubscribeUrl));
  assert.ok(!mail.html.includes("dev.mcvv.org"));
  assert.ok(!mail.html.includes("{{"));
  assert.equal(mail.attachments[0]?.cid, "mcvv-logo");
});

test("vánoční e-mail bez soupeře a bez fotek; test má prefix a poznámku", () => {
  const mail = renderChristmasMail({
    ...base,
    data: { runnerId: C.runnerId, rival: null, photoCount: 0 },
    preview: true,
    previewFor: "c@example.test",
  });
  assert.ok(mail.subject.startsWith("[TEST] "));
  assert.ok(mail.html.includes("Vybrat soupeře na mém profilu"));
  assert.ok(!mail.html.includes("Otevřít souboj"));
  assert.ok(!mail.text.includes("V galerii je"));
  assert.ok(mail.text.includes("pro c@example.test"));
});
