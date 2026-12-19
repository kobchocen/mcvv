import assert from "node:assert/strict";
import { test } from "node:test";

import { parseAttachmentRefs } from "./attachments-core";
import { renderSilvestrMail, silvestrAttachmentRefs, silvestrVariantFor } from "./silvestr-core";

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
  const style = silvestrVariantFor(base.data.runnerId, base.year);
  assert.ok(mail.html.includes("MCVV-Wrapped-2026-" + style + ".png"));
  assert.ok(
    mail.attachments.some(
      (a) =>
        a.type === "wrapped" && !a.inline && a.filename === "MCVV-Wrapped-2026-" + style + ".png",
    ),
  );
  assert.ok(mail.html.includes("odhlas se jedním kliknutím"));
  assert.ok(mail.html.includes(base.unsubscribeUrl));
  assert.ok(mail.text.includes(base.unsubscribeUrl));
  assert.ok(mail.html.includes("5. 12. 2027"));
  assert.ok(!mail.html.includes("{{"));
  const htmlUrls = (mail.html.match(/https?:\/\/[^\s"'<>]+/g) ?? []).map((u) => new URL(u));
  assert.ok(htmlUrls.length > 0);
  assert.ok(htmlUrls.every((url) => url.hostname !== "dev.mcvv.org"));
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

test("styl karty: deterministický podle ID běžce a roku, tělo i příloha stejný styl", () => {
  const a = silvestrVariantFor("19900001", 2026);
  assert.equal(silvestrVariantFor("19900001", 2026), a);
  for (const id of ["19900001", "19900002", "20010001", "19750001"]) {
    const v = silvestrVariantFor(id, 2026);
    assert.ok(["A", "B", "C", "D"].includes(v));
    const refs = silvestrAttachmentRefs(id, 2026).filter((r) => r.type === "wrapped");
    assert.equal(refs.length, 2);
    for (const r of refs) {
      assert.equal(r.type === "wrapped" ? r.variant : null, v);
      assert.equal(r.filename, "MCVV-Wrapped-2026-" + v + ".png");
    }
    const mail = renderSilvestrMail({
      ...base,
      data: { ...base.data, runnerId: id },
      preview: true,
      previewFor: "x@example.test",
    });
    assert.ok(mail.html.includes("MCVV-Wrapped-2026-" + v + ".png"));
    assert.ok(mail.text.includes("styl karty " + v));
  }
});

test("styl karty: rozložení mezi A–D je zhruba rovnoměrné (fiktivní ID)", () => {
  const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
  const n = 4000;
  for (let i = 0; i < n; i += 1) {
    const id = String(19500000 + i * 7).padStart(8, "0");
    counts[silvestrVariantFor(id, 2026)]! += 1;
  }
  for (const v of ["A", "B", "C", "D"]) {
    const share = counts[v]! / n;
    assert.ok(share > 0.2 && share < 0.3, v + " má podíl " + share);
  }
});
