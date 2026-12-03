import assert from "node:assert/strict";
import { test } from "node:test";

import { isActivePath, isHomePath, onHomeLogoClick } from "./active-path";

test("a page href is active on that page and its subpages", () => {
  assert.equal(isActivePath("/cs/statistiky", "/statistiky"), true);
  assert.equal(isActivePath("/en/statistiky/rekordy", "/statistiky"), true);
  assert.equal(isActivePath("/cs/statistikyx", "/statistiky"), false);
  assert.equal(isActivePath("/cs/results", "/statistiky"), false);
});

test("home is active only on the locale root; homepage anchors never", () => {
  assert.equal(isActivePath("/cs", "/"), true);
  assert.equal(isActivePath("/cs/", "/"), true);
  assert.equal(isActivePath("/", "/"), true);
  assert.equal(isActivePath("/cs/program", "/"), false);
  assert.equal(isActivePath("/cs", "#about"), false);
  assert.equal(isActivePath("/cs", "#results"), false);
  assert.equal(isActivePath("/cs/statistiky", "#results"), false);
});

test("isHomePath accepts locale roots with or without a trailing slash", () => {
  assert.equal(isHomePath("/"), true);
  assert.equal(isHomePath("/cs"), true);
  assert.equal(isHomePath("/cs/"), true);
  assert.equal(isHomePath("/en"), true);
  assert.equal(isHomePath("/en/"), true);
  assert.equal(isHomePath("/de"), true);
  assert.equal(isHomePath("/pl/"), true);
  assert.equal(isHomePath("/uk"), true);
  assert.equal(isHomePath("/cs/statistiky"), false);
  assert.equal(isHomePath("/cs/statistiky/"), false);
  assert.equal(isHomePath("/statistiky"), false);
  assert.equal(isHomePath("/en/program"), false);
});

test("onHomeLogoClick scrolls to top and drops a hash when already on home", () => {
  const calls: string[] = [];
  const win = {
    scrollTo: (options: { top: number; behavior?: ScrollBehavior }) => {
      calls.push(`scroll:${options.top}:${options.behavior ?? ""}`);
    },
    location: { pathname: "/cs", search: "", hash: "#results" },
    history: {
      replaceState: (_data: unknown, _unused: string, url: string) => {
        calls.push(`replace:${url}`);
      },
    },
  };
  onHomeLogoClick("/cs", win);
  assert.deepEqual(calls, ["scroll:0:smooth", "replace:/cs"]);
});

test("onHomeLogoClick keeps the query string when clearing a hash", () => {
  const urls: string[] = [];
  const win = {
    scrollTo: () => {},
    location: { pathname: "/en/", search: "?utm=1", hash: "#results" },
    history: {
      replaceState: (_data: unknown, _unused: string, url: string) => {
        urls.push(url);
      },
    },
  };
  onHomeLogoClick("/en/", win);
  assert.deepEqual(urls, ["/en/?utm=1"]);
});

test("onHomeLogoClick does not scroll or rewrite when on another page", () => {
  const calls: string[] = [];
  const win = {
    scrollTo: () => {
      calls.push("scroll");
    },
    location: { pathname: "/cs/statistiky", search: "", hash: "" },
    history: {
      replaceState: () => {
        calls.push("replace");
      },
    },
  };
  onHomeLogoClick("/cs/statistiky", win);
  assert.deepEqual(calls, []);
});

test("onHomeLogoClick scrolls without replaceState when there is no hash", () => {
  const calls: string[] = [];
  const win = {
    scrollTo: (options: { top: number; behavior?: ScrollBehavior }) => {
      calls.push(`scroll:${options.top}:${options.behavior ?? ""}`);
    },
    location: { pathname: "/cs/", search: "", hash: "" },
    history: {
      replaceState: () => {
        calls.push("replace");
      },
    },
  };
  onHomeLogoClick("/cs", win);
  assert.deepEqual(calls, ["scroll:0:smooth"]);
});
