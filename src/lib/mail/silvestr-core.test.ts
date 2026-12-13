import assert from "node:assert/strict";
import { test } from "node:test";

import { parseAttachmentRefs } from "./attachments-core";
import { renderSilvestrMail, silvestrAttachmentRefs } from "./silvestr-core";

const base = {
  year: 2026,
  site: "https://mcvv.org",
  unsubscribeUrl: "https://mcvv.org/cs/odhlasit/tok",
  data: { runnerId: "19900001", cardUrl: "https://mcvv.org/cs/karta/AbCdEfGhIjKlMnOpQrStUv" },
};

test("silvestrovský e-mail: odkaz na kartu, karta inline i v příloze, patička s odhlášením", () => {
  const mail = renderSilvestrMail(base);
  assert.equal(mail.subject, "Šťastný nový rok 2027 a tvoje MCVV Wrapped 🎆");
  assert.ok(mail.html.includes("Ahoj,"));
  assert.ok(mail.html.includes(base.data.cardUrl));
  assert.ok(mail.html.includes("cid:karta"));
  assert.ok(mail.html.includes("MCVV-Wrapped-2026-A.png"));
  assert.ok(mail.html.includes("odhlas se jedním kliknutím"));
  assert.ok(mail.html.includes(base.unsubscribeUrl));
  assert.ok(mail.text.includes(base.unsubscribeUrl));
  assert.ok(mail.html.includes("5. 12. 2027"));
  assert.ok(!mail.html.includes("{{"));
  assert.ok(!mail.html.includes("dev.mcvv.org"));
  const kinds = mail.attachments.map((a) => a.type);
  assert.deepEqual(kinds, ["asset", "wrapped", "wrapped"]);
});

test("test e-mail má prefix a poznámku", () => {
  const mail = renderSilvestrMail({ ...base, preview: true, previewFor: "a@example.test" });
  assert.ok(mail.subject.startsWith("[TEST] "));
  assert.ok(mail.text.includes("pro a@example.test"));
});

test("odkaz na kartu přežije uložení do fronty, neplatný se zahodí", () => {
  const refs = silvestrAttachmentRefs("19900001", 2026);
  assert.deepEqual(parseAttachmentRefs(JSON.parse(JSON.stringify(refs))), refs);
  assert.deepEqual(
    parseAttachmentRefs([
      { type: "wrapped", runnerId: "x", year: 2026, variant: "A", filename: "a.png" },
      { type: "wrapped", runnerId: "19900001", year: 2026, variant: "Z", filename: "a.png" },
    ]),
    [],
  );
});

test("silvestrovský e-mail: v HTML není viditelná holá URL, v TXT zůstává; patička bez kontaktního formuláře", () => {
  const mail = renderSilvestrMail(base);
  const visible = mail.html
    .replace(/<head>[\s\S]*?<\/head>/, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&");
  assert.ok(!/https?:\/\//i.test(visible), "viditelná URL v HTML");
  assert.ok(!/mcvv\.org/i.test(visible), "viditelná doména v HTML");
  assert.ok(mail.html.includes("odhlas se jedním kliknutím</a>."));
  assert.ok(!mail.html.includes("kontaktní formulář"));
  assert.ok(!mail.text.includes("kontaktní formulář"));
  assert.ok(mail.text.includes(base.data.cardUrl));
});
