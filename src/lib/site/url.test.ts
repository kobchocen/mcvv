import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_SITE_URL, publicOrigin, siteUrl } from "./url";

test("siteUrl defaults to https://mcvv.org", () => {
  assert.equal(siteUrl({}), DEFAULT_SITE_URL);
  assert.equal(siteUrl({ SITE_URL: "  " }), DEFAULT_SITE_URL);
  assert.equal(siteUrl({ SITE_URL: "not a url" }), DEFAULT_SITE_URL);
  assert.equal(siteUrl({ SITE_URL: "ftp://mcvv.org" }), DEFAULT_SITE_URL);
});

test("siteUrl uses SITE_URL origin without trailing slash", () => {
  assert.equal(siteUrl({ SITE_URL: "https://dev.mcvv.org/" }), "https://dev.mcvv.org");
  assert.equal(siteUrl({ SITE_URL: "http://localhost:3000/cs" }), "http://localhost:3000");
});

test("publicOrigin prefers SITE_URL, then AUTH_ORIGIN of the environment", () => {
  assert.equal(publicOrigin({}), DEFAULT_SITE_URL);
  assert.equal(publicOrigin({ AUTH_ORIGIN: "https://dev.mcvv.org" }), "https://dev.mcvv.org");
  assert.equal(publicOrigin({ AUTH_ORIGIN: "https://mcvv.org/" }), "https://mcvv.org");
  assert.equal(
    publicOrigin({ SITE_URL: "https://dev.mcvv.org", AUTH_ORIGIN: "https://mcvv.org" }),
    "https://dev.mcvv.org",
  );
  assert.equal(
    publicOrigin({ SITE_URL: "nonsense", AUTH_ORIGIN: "https://dev.mcvv.org/" }),
    "https://dev.mcvv.org",
  );
  assert.equal(publicOrigin({ AUTH_ORIGIN: "ftp://x" }), DEFAULT_SITE_URL);
  assert.equal(publicOrigin({ AUTH_ORIGIN: "http://localhost:3000" }), "http://localhost:3000");
});
