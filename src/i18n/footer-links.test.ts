import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { locales } from "@/i18n/routing";

type FooterLink = { label: string; href?: string };
type FooterSocial = { id: string; label: string; href: string };
type Footer = {
  columns: { title: string; links: FooterLink[] }[];
  social?: FooterSocial[];
};

function loadFooter(locale: string): Footer {
  const url = new URL(`./locales/${locale}/common.json`, import.meta.url);
  const json = JSON.parse(readFileSync(url, "utf8")) as { Home: { footer: Footer } };
  return json.Home.footer;
}

describe("public footer links", () => {
  for (const locale of locales) {
    it(`${locale}: organizer points at the club site, not #partners`, () => {
      const footer = loadFooter(locale);
      const organizer = footer.columns
        .flatMap((column) => column.links)
        .find((link) => link.label === "K.O.B. Choceň, z.s.");
      assert.equal(organizer?.href, "https://www.kobchocen.cz");
    });

    it(`${locale}: lists official Instagram, X, Facebook and Strava club accounts`, () => {
      const social = loadFooter(locale).social ?? [];
      const byId = Object.fromEntries(social.map((item) => [item.id, item]));
      assert.equal(byId.instagram?.href, "https://www.instagram.com/velkaveranda/");
      assert.equal(byId.instagram?.label, "Instagram");
      assert.equal(byId.x?.href, "https://x.com/velkaveranda");
      assert.equal(byId.x?.label, "X");
      assert.equal(byId.facebook?.href, "https://www.facebook.com/MalaCenaVelkeVerandy/");
      assert.equal(byId.facebook?.label, "Facebook");
      assert.equal(byId.strava?.href, "https://www.strava.com/clubs/mcvv");
      assert.equal(byId.strava?.label, "Strava");
      assert.deepEqual(
        social.map((item) => item.id),
        ["instagram", "x", "facebook", "strava"],
      );
    });
  }
});
