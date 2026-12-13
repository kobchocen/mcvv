import assert from "node:assert/strict";
import { test } from "node:test";

import { isSafeAssetPath, parseAttachmentRefs, sniffImageType } from "./attachments-core";

test("attachment refs are validated when read from the queue column", () => {
  const refs = parseAttachmentRefs([
    { type: "photo", photoId: 5, filename: "a.jpg", cid: "foto-5", inline: true },
    { type: "photo", photoId: 5, filename: "a.jpg" },
    { type: "asset", path: "images/mail/logo-bile.png", filename: "logo.png", cid: "mcvv-logo" },
    { type: "asset", path: "../.env", filename: "x.png" },
    { type: "asset", path: "images/mail/../../.env", filename: "x.png" },
    { type: "photo", photoId: -1, filename: "a.jpg" },
    { type: "photo", photoId: 3, filename: "../x.jpg" },
    { type: "photo", photoId: 3, filename: "ok.jpg", cid: "bad cid" },
    { type: "other" },
    null,
  ]);
  assert.equal(refs.length, 4);
  assert.equal(refs[3]!.cid, undefined);
  assert.deepEqual(parseAttachmentRefs(null), []);
  assert.deepEqual(parseAttachmentRefs("x"), []);
});

test("only files under images/mail are allowed as assets", () => {
  assert.equal(isSafeAssetPath("images/mail/logo-bile.png"), true);
  assert.equal(isSafeAssetPath("images/logo/x.png"), false);
  assert.equal(isSafeAssetPath("images/mail/../a.png"), false);
  assert.equal(isSafeAssetPath("images/mail/a b.png"), false);
});

test("image type is sniffed from the bytes", () => {
  assert.equal(sniffImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), "image/png");
  assert.equal(sniffImageType(Uint8Array.from([1, 2, 3, 4])), "application/octet-stream");
});
