import assert from "node:assert/strict";
import test from "node:test";

import cs from "../../i18n/locales/cs/common.json";
import de from "../../i18n/locales/de/common.json";
import en from "../../i18n/locales/en/common.json";
import pl from "../../i18n/locales/pl/common.json";
import uk from "../../i18n/locales/uk/common.json";

import { organizerStartNote, resolveStartListClub, startListClubs } from "./startlist-club-core";

const rows = [
  { runnerId: "19750101", club: "K.O.B. Choceň", clubId: "CHC" },
  { runnerId: "19580202", club: "K.O.B. Choceň", clubId: "chc" },
  { runnerId: "19800303", club: "SK Brandýs", clubId: "BRA" },
  { runnerId: "19900404", club: "", clubId: "" },
  { runnerId: "19910505", club: "bez klubu", clubId: "" },
];

test("kluby ve startovce: jednou na id, bez „bez klubu“", () => {
  const clubs = startListClubs(rows);
  assert.deepEqual(
    clubs.map((club) => club.clubId),
    ["CHC", "BRA"],
  );
  assert.equal(clubs[0].canonical, "chc-k-o-b-chocen");
});

test("slug klubu: kanonický → závodníci klubu, starý název → přesměrování, neznámý → 404", () => {
  const ok = resolveStartListClub("chc-k-o-b-chocen", rows);
  assert.equal(ok.status, "ok");
  if (ok.status === "ok") {
    assert.deepEqual(
      ok.rows.map((row) => row.runnerId),
      ["19750101", "19580202"],
    );
    assert.equal(ok.clubName, "K.O.B. Choceň");
  }
  assert.deepEqual(resolveStartListClub("chc-stary-nazev", rows), {
    status: "redirect",
    canonical: "chc-k-o-b-chocen",
  });
  assert.deepEqual(resolveStartListClub("zzz-neznamy", rows), { status: "not-found" });
  assert.deepEqual(resolveStartListClub("", rows), { status: "not-found" });
});

test("věta o pořadatelích: 8:00, s vteřinami, a nic když nula pořadatelů = nula ročníku", () => {
  assert.equal(organizerStartNote({ zeroSeconds: 36900, organizerZeroSeconds: 28800 }), "8:00");
  assert.equal(organizerStartNote({ zeroSeconds: 36900, organizerZeroSeconds: 27900 }), "7:45");
  assert.equal(organizerStartNote({ zeroSeconds: 36900, organizerZeroSeconds: 28815 }), "8:00:15");
  assert.equal(organizerStartNote({ zeroSeconds: 36900, organizerZeroSeconds: 36900 }), null);
});

const locales = { cs, en, de, pl, uk } as const;

test("úvod startovky: bez zmínky o prolnutí, s větou o pořadatelích, ve všech 5 jazycích", () => {
  for (const [locale, messages] of Object.entries(locales)) {
    const { intro, introOrganizers } = messages.StartList;
    assert.ok(intro.includes("{interval}") && intro.includes("{zero}"), `${locale} intro`);
    assert.ok(introOrganizers.includes("{organizer}"), `${locale} introOrganizers`);
    assert.ok(!/prolnut|interleav|verschränk|przeplat|чергуютьс/i.test(intro), `${locale} intro`);
  }
  assert.equal(
    cs.StartList.intro,
    "Řazeno podle startovního času. Intervalový start po {interval} s od {zero}.",
  );
  assert.equal(cs.StartList.introOrganizers, "Pořadatelé startují od {organizer}.");
});

test("startovka klubu: texty (zpět, profil klubu, titulek) jsou ve všech 5 jazycích", () => {
  for (const [locale, messages] of Object.entries(locales)) {
    const copy = messages.StartList;
    assert.ok(copy.backToList && copy.clubProfile, locale);
    assert.ok(copy.clubMetaTitle.includes("{club}"), locale);
  }
});
