import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  defaultHomeNews,
  emptyHomeNewsLocales,
  HOME_NEWS_DEFAULT_HREF,
  HOME_NEWS_LOCALES,
  parseHomeNews,
  parseHomeNewsForm,
  parseHomeNewsHref,
  resolveHomeNews,
  serializeHomeNews,
  type HomeNewsDefaults,
  type HomeNewsSettings,
} from "./home-news-core";

type NewsMessages = { eyebrow: string; title: string; body: string; linkLabel: string };

function loadNews(locale: string): NewsMessages {
  const url = new URL("../../i18n/locales/" + locale + "/common.json", import.meta.url);
  return (JSON.parse(readFileSync(url, "utf8")) as { Home: { news: NewsMessages } }).Home.news;
}

function defaults(edition = 35): HomeNewsDefaults {
  const out = {} as HomeNewsDefaults;
  for (const locale of HOME_NEWS_LOCALES) {
    const news = loadNews(locale);
    out[locale] = {
      eyebrow: "EYE-" + locale + "-" + edition,
      title: news.title,
      body: news.body,
      cta: news.linkLabel,
    };
  }
  return out;
}

function stored(overrides: Partial<HomeNewsSettings> = {}): HomeNewsSettings {
  const locales = emptyHomeNewsLocales();
  locales.cs = { eyebrow: "Štítek CS", title: "Nadpis CS", body: "Text CS", cta: "Odkaz CS" };
  locales.en = { eyebrow: "", title: "Title EN", body: "", cta: "Link EN" };
  return { enabled: true, href: "/program", locales, ...overrides };
}

test("href: internal paths and https are accepted, everything else rejected", () => {
  for (const ok of ["", "  ", "/souteze-tymu", "/program?rok=2026#x", "https://example.org/a"]) {
    assert.equal(parseHomeNewsHref(ok).ok, true, ok);
  }
  for (const bad of [
    "//evil.example",
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "http://example.org",
    "data:text/html,x",
    "souteze-tymu",
    "/a b",
    "/a\\b",
    "https://",
    "https://user:pw@example.org",
    "/" + "a".repeat(600),
  ]) {
    assert.equal(parseHomeNewsHref(bad).ok, false, bad);
  }
  assert.deepEqual(parseHomeNewsHref("  /program "), { ok: true, value: "/program" });
});

test("parse: missing or unreadable key means defaults (null)", () => {
  assert.equal(parseHomeNews(undefined), null);
  assert.equal(parseHomeNews(null), null);
  assert.equal(parseHomeNews(""), null);
  assert.equal(parseHomeNews("{not json"), null);
  assert.equal(parseHomeNews("[1]"), null);
});

test("serialize/parse round trip keeps all 5 languages", () => {
  const value = stored();
  value.locales.uk = { eyebrow: "", title: "UK", body: "рядок 1\nрядок 2", cta: "" };
  const parsed = parseHomeNews(serializeHomeNews(value));
  assert.deepEqual(parsed, value);
});

test("parse: invalid stored href drops the link instead of rendering it", () => {
  const parsed = parseHomeNews(JSON.stringify({ enabled: true, href: "javascript:alert(1)" }));
  assert.equal(parsed?.href, "");
});

test("defaults: without the key every language shows today's translated news", () => {
  const d = defaults();
  for (const locale of HOME_NEWS_LOCALES) {
    const news = loadNews(locale);
    const resolved = resolveHomeNews(null, locale, d, "AUTO-" + locale);
    assert.ok(resolved);
    assert.equal(resolved.title, news.title);
    assert.equal(resolved.body, news.body);
    assert.equal(resolved.linkLabel, news.linkLabel);
    assert.equal(resolved.eyebrow, d[locale].eyebrow);
    assert.equal(resolved.href, HOME_NEWS_DEFAULT_HREF);
  }
  const form = defaultHomeNews(d);
  assert.equal(form.enabled, true);
  assert.equal(form.href, "/souteze-tymu");
  assert.equal(form.locales.de.title, loadNews("de").title);
});

test("disabled: the section is not rendered", () => {
  assert.equal(resolveHomeNews(stored({ enabled: false }), "cs", defaults(), "AUTO"), null);
});

test("fallback: empty fields of a language fall back to Czech", () => {
  const de = resolveHomeNews(stored(), "de", defaults(), "AUTO-de");
  assert.ok(de);
  assert.equal(de.title, "Nadpis CS");
  assert.equal(de.body, "Text CS");
  assert.equal(de.linkLabel, "Odkaz CS");
  assert.equal(de.eyebrow, "Štítek CS");
  const en = resolveHomeNews(stored(), "en", defaults(), "AUTO-en");
  assert.ok(en);
  assert.equal(en.title, "Title EN");
  assert.equal(en.body, "Text CS");
  assert.equal(en.linkLabel, "Link EN");
  assert.equal(en.eyebrow, "Štítek CS");
});

test("eyebrow: empty in the language and in Czech uses the automatic localized label", () => {
  const value = stored();
  value.locales.cs.eyebrow = "";
  const pl = resolveHomeNews(value, "pl", defaults(), "AUTO-pl");
  assert.equal(pl?.eyebrow, "AUTO-pl");
});

test("no link when cta or href is empty", () => {
  const noHref = resolveHomeNews(stored({ href: "" }), "cs", defaults(), "AUTO");
  assert.equal(noHref?.linkLabel, "");
  assert.equal(noHref?.href, "");
  const value = stored();
  value.locales.cs.cta = "";
  const noCta = resolveHomeNews(value, "de", defaults(), "AUTO");
  assert.equal(noCta?.linkLabel, "");
  assert.equal(noCta?.href, "");
});

test("body keeps line breaks", () => {
  const value = stored();
  value.locales.cs.body = "první\r\ndruhá";
  const parsed = parseHomeNews(serializeHomeNews(value));
  assert.equal(parsed?.locales.cs.body, "první\ndruhá");
});

test("form: validation of Czech title and href", () => {
  const fields = (extra: Record<string, string>) => (name: string) => extra[name] ?? null;
  const missingTitle = parseHomeNewsForm(fields({ homeNewsEnabled: "on", homeNewsHref: "/x" }));
  assert.deepEqual(missingTitle, { ok: false, error: "homeNewsTitle" });
  const disabledNoTitle = parseHomeNewsForm(fields({ homeNewsHref: "/x" }));
  assert.equal(disabledNoTitle.ok, true);
  assert.equal(disabledNoTitle.ok && disabledNoTitle.value.enabled, false);
  const badHref = parseHomeNewsForm(
    fields({ homeNewsEnabled: "on", homeNewsHref: "//evil.example", "homeNews.cs.title": "A" }),
  );
  assert.deepEqual(badHref, { ok: false, error: "homeNewsHref" });
  const ok = parseHomeNewsForm(
    fields({
      homeNewsEnabled: "on",
      homeNewsHref: " https://example.org ",
      "homeNews.cs.title": " Nadpis ",
      "homeNews.uk.body": "Текст",
    }),
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.href, "https://example.org");
    assert.equal(ok.value.locales.cs.title, "Nadpis");
    assert.equal(ok.value.locales.uk.body, "Текст");
    assert.equal(ok.value.locales.pl.title, "");
  }
});
