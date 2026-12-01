import assert from "node:assert/strict";
import { test } from "node:test";

import { initialsFromName, sanitizeAvatarUrl } from "./avatar";

test("initials use the first and last word, including Czech diacritics", () => {
  assert.equal(initialsFromName("Pavel Švadlena"), "PŠ");
  assert.equal(initialsFromName("  jan   petr  novák  "), "JN");
  assert.equal(initialsFromName("Eva"), "E");
  assert.equal(initialsFromName("éva kovářová"), "ÉK");
});

test("initials fall back to a question mark for an empty name", () => {
  assert.equal(initialsFromName(""), "?");
  assert.equal(initialsFromName("   "), "?");
});

test("sanitizeAvatarUrl keeps a valid https Google photo and rejects the rest", () => {
  const ok = "https://lh3.googleusercontent.com/a/ACg8ocExample=s96-c";
  assert.equal(sanitizeAvatarUrl(ok), ok);
  assert.equal(sanitizeAvatarUrl(`  ${ok}  `), ok);
  assert.equal(sanitizeAvatarUrl("http://lh3.googleusercontent.com/a/x"), null);
  assert.equal(sanitizeAvatarUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeAvatarUrl("/relative.jpg"), null);
  assert.equal(sanitizeAvatarUrl("https://user:pass@evil.example/x"), null);
  assert.equal(sanitizeAvatarUrl(""), null);
  assert.equal(sanitizeAvatarUrl(null), null);
  assert.equal(sanitizeAvatarUrl("https://example.com/" + "a".repeat(600)), null);
});
