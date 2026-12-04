import assert from "node:assert/strict";
import { test } from "node:test";

import { TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";

import {
  accountSettingsUrl,
  FORBIDDEN_STARTLIST_PHRASE,
  pickStartlistPreviewDraft,
  planStartlistMails,
  renderStartlistMail,
  startlistDedupeKey,
  startlistMailBlockReason,
  STRAVA_CLUB_NAME,
  STRAVA_CLUB_URL,
  type StartlistMailAccount,
  type StartlistMailDraft,
  type StartlistMailPlanInput,
  type StartlistRosterRunner,
} from "./startlist-core";

const JANA: StartlistRosterRunner = {
  runnerId: "19800001",
  name: "Jana Nováková",
  bib: 120,
  startTime: "10:15:00",
  categoryName: "D35",
  personalBest: 910,
  registrationId: 318,
};
const PETR: StartlistRosterRunner = {
  runnerId: "19800002",
  name: "Petr Svoboda",
  bib: 121,
  startTime: "10:15:15",
  categoryName: "H35",
  personalBest: null,
  registrationId: 318,
};
const EVA: StartlistRosterRunner = {
  runnerId: "19905001",
  name: "Eva Klubová",
  bib: 610,
  startTime: "10:17:15",
  categoryName: "D21",
  personalBest: 880,
  registrationId: 401,
};

const VERIFIED = new Date("2026-01-01T00:00:00Z");

function account(email: string, opts: Partial<StartlistMailAccount> = {}): StartlistMailAccount {
  return {
    email,
    emailVerified: opts.emailVerified === undefined ? VERIFIED : opts.emailVerified,
    runnerId: opts.runnerId ?? null,
  };
}

function baseInput(overrides: Partial<StartlistMailPlanInput> = {}): StartlistMailPlanInput {
  return {
    year: 2026,
    roster: [JANA, PETR, EVA],
    registrations: [
      {
        email: "rodina@example.com",
        name: "Rodina Novákova",
        runnerIds: [JANA.runnerId, PETR.runnerId],
      },
      { email: "klub@example.com", name: "SK Les", runnerIds: [EVA.runnerId] },
    ],
    accounts: [
      account("rodina@example.com", { runnerId: JANA.runnerId }),
      account("klub@example.com"),
      account("eva@example.com", { runnerId: EVA.runnerId }),
    ],
    optOutEmails: [],
    alreadyQueuedEmails: [],
    ...overrides,
  };
}

function allRendered(planDrafts: StartlistMailDraft[]) {
  return planDrafts.map((draft) =>
    renderStartlistMail({
      year: 2026,
      draft,
      site: "https://www.mcvv.org",
      unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
    }),
  );
}

test("plans three recipient variants: paired family, unpaired club leader, linked runner from another entry", () => {
  const plan = planStartlistMails(baseInput());
  assert.equal(plan.blocked, false);
  assert.equal(plan.totals.toSend, 3);
  assert.equal(plan.totals.entrants, 2);
  assert.equal(plan.totals.linked, 1);

  const family = plan.toSend.find((d) => d.email === "rodina@example.com");
  assert.ok(family);
  assert.equal(family.source, "entrant");
  assert.equal(family.yourStart?.runnerId, JANA.runnerId);
  assert.deepEqual(
    family.others.map((r) => r.runnerId),
    [PETR.runnerId],
  );
  assert.equal(family.showPairingCta, false);

  const club = plan.toSend.find((d) => d.email === "klub@example.com");
  assert.ok(club);
  assert.equal(club.source, "entrant");
  assert.equal(club.yourStart, null);
  assert.deepEqual(
    club.others.map((r) => r.runnerId),
    [EVA.runnerId],
  );
  assert.equal(club.showPairingCta, true);

  const eva = plan.toSend.find((d) => d.email === "eva@example.com");
  assert.ok(eva);
  assert.equal(eva.source, "linked");
  assert.equal(eva.yourStart?.runnerId, EVA.runnerId);
  assert.deepEqual(eva.others, []);
  assert.equal(eva.showPairingCta, false);
});

test("merges a club leader's own start into the entrant e-mail when they were entered by someone else", () => {
  const plan = planStartlistMails(
    baseInput({
      roster: [
        { ...JANA, registrationId: 200 },
        { ...PETR, registrationId: 100 },
      ],
      registrations: [
        { email: "klub@example.com", name: "SK Les", runnerIds: [PETR.runnerId] },
        { email: "wife@example.com", name: "Rodina", runnerIds: [JANA.runnerId] },
      ],
      accounts: [account("klub@example.com", { runnerId: JANA.runnerId })],
    }),
  );
  const club = plan.toSend.find((d) => d.email === "klub@example.com");
  assert.ok(club);
  assert.equal(club.source, "entrant");
  assert.equal(club.yourStart?.runnerId, JANA.runnerId);
  assert.deepEqual(
    club.others.map((r) => r.runnerId),
    [PETR.runnerId],
  );
  assert.equal(club.showPairingCta, false);
  assert.equal(plan.totals.toSend, 2);
  assert.equal(plan.totals.entrants, 2);
  assert.equal(plan.totals.linked, 0);
});

test("dedupes an already queued recipient and keeps the rest", () => {
  const plan = planStartlistMails(baseInput({ alreadyQueuedEmails: ["Rodina@example.com"] }));
  assert.equal(plan.totals.toSend, 2);
  assert.equal(plan.totals.skippedAlreadyQueued, 1);
  assert.equal(plan.eligible.length, 3);
  assert.ok(plan.toSend.every((d) => d.email !== "rodina@example.com"));
});

test("skips newsletter and account opt-outs", () => {
  const plan = planStartlistMails(
    baseInput({ optOutEmails: ["klub@example.com", "eva@example.com"] }),
  );
  assert.equal(plan.totals.toSend, 1);
  assert.equal(plan.totals.skippedOptOut, 2);
  assert.equal(plan.toSend[0]?.email, "rodina@example.com");
});

test("pairing CTA is only in e-mails for recipients without a runnerId", () => {
  const plan = planStartlistMails(baseInput());
  const rendered = allRendered(plan.toSend);
  const byEmail = new Map(plan.toSend.map((d, i) => [d.email, rendered[i]!]));
  assert.match(byEmail.get("klub@example.com")!.html, /Propoj účet s kartou běžce/);
  assert.match(byEmail.get("klub@example.com")!.html, /https:\/\/www\.mcvv\.org\/cs\/ucet/);
  assert.doesNotMatch(byEmail.get("rodina@example.com")!.html, /Propoj účet s kartou běžce/);
  assert.doesNotMatch(byEmail.get("eva@example.com")!.html, /Propoj účet s kartou běžce/);
});

test("every e-mail includes the unsubscribe link, account settings and the Strava club", () => {
  const plan = planStartlistMails(baseInput());
  for (const mail of allRendered(plan.toSend)) {
    const blob = `${mail.subject}\n${mail.html}\n${mail.text}`;
    assert.match(mail.html, /Odhlásit e-maily jedním kliknutím/);
    assert.match(mail.html, /newsletter\/odhlasit\?token=abc/);
    assert.match(mail.text, /newsletter\/odhlasit\?token=abc/);
    assert.match(blob, /https:\/\/www\.mcvv\.org\/cs\/ucet/);
    assert.ok(blob.includes(STRAVA_CLUB_URL));
    assert.match(blob, /Malá cena Velké Verandy \(MCVV\)/);
    assert.equal(STRAVA_CLUB_NAME, "Malá cena Velké Verandy (MCVV)");
  }
});

test("hard-blocks the test year 9026 even when a roster exists", () => {
  assert.equal(startlistMailBlockReason(TEST_SHADOW_YEAR), "test_year");
  assert.equal(startlistMailBlockReason(2026), null);
  const plan = planStartlistMails(baseInput({ year: TEST_SHADOW_YEAR }));
  assert.equal(plan.blocked, true);
  assert.equal(plan.reason, "test_year");
  assert.deepEqual(plan.toSend, []);
  assert.equal(plan.totals.toSend, 0);
});

test("blocks start-list e-mails until the start list is published", () => {
  assert.equal(startlistMailBlockReason(2026, false), "unpublished");
  assert.equal(startlistMailBlockReason(2026, true), null);
  const plan = planStartlistMails(baseInput({ startlistPublished: false }));
  assert.equal(plan.blocked, true);
  assert.equal(plan.reason, "unpublished");
  assert.deepEqual(plan.toSend, []);
  assert.equal(plan.totals.toSend, 0);
});

test("rendered variants never contain the phrase startovní lístek", () => {
  const plan = planStartlistMails(baseInput());
  const mails = allRendered(plan.toSend);
  mails.push(
    renderStartlistMail({
      year: 2026,
      draft: plan.toSend[0]!,
      site: "https://www.mcvv.org",
      unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
      preview: true,
      previewFor: "rodina@example.com",
    }),
  );
  for (const mail of mails) {
    const blob = `${mail.subject}\n${mail.html}\n${mail.text}`;
    assert.doesNotMatch(blob, FORBIDDEN_STARTLIST_PHRASE);
    assert.match(blob, /startovní listin/);
  }
});

test("paired family e-mail highlights Tvůj start and lists the others", () => {
  const plan = planStartlistMails(baseInput());
  const family = plan.toSend.find((d) => d.email === "rodina@example.com")!;
  const mail = renderStartlistMail({
    year: 2026,
    draft: family,
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
  });
  assert.equal(mail.subject, "Tvůj start na MCVV 2026");
  assert.match(mail.html, /Tvůj start/);
  assert.match(mail.html, /Ostatní z tvé přihlášky/);
  assert.match(mail.html, /Jana Nováková/);
  assert.match(mail.html, /Petr Svoboda/);
  assert.match(mail.html, /15:10/);
  assert.match(mail.html, /\/cs\/bezec\/19800001/);
  assert.doesNotMatch(mail.html, /Starty běžců z tvé přihlášky/);
});

test("unpaired club leader e-mail lists starts and does not invent a personal start", () => {
  const plan = planStartlistMails(baseInput());
  const club = plan.toSend.find((d) => d.email === "klub@example.com")!;
  const mail = renderStartlistMail({
    year: 2026,
    draft: club,
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
  });
  assert.equal(mail.subject, "Startovní listina MCVV 2026");
  assert.match(mail.html, /Starty běžců z tvé přihlášky/);
  assert.match(mail.html, /Eva Klubová/);
  assert.doesNotMatch(mail.html, />Tvůj start</);
});

test("preview draft picker follows the three scenarios", () => {
  const plan = planStartlistMails(baseInput());
  assert.equal(
    pickStartlistPreviewDraft(plan.eligible, "entrant_paired")?.email,
    "rodina@example.com",
  );
  assert.equal(
    pickStartlistPreviewDraft(plan.eligible, "entrant_unlinked")?.email,
    "klub@example.com",
  );
  assert.equal(pickStartlistPreviewDraft(plan.eligible, "linked")?.email, "eva@example.com");
  assert.equal(
    pickStartlistPreviewDraft(plan.eligible, "EVA@example.com")?.email,
    "eva@example.com",
  );
});

test("dedupe key is stable, unique per year and e-mail, and fits the queue column", () => {
  const a = startlistDedupeKey(2026, "Rodina@example.com");
  const b = startlistDedupeKey(2026, "rodina@example.com");
  const c = startlistDedupeKey(2026, "klub@example.com");
  const d = startlistDedupeKey(2027, "rodina@example.com");
  assert.ok(a);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
  assert.match(a, /^startlist:2026:[0-9a-f]{40}$/);
  assert.ok(a.length <= 120);
  assert.equal(startlistDedupeKey(2026, "not-an-email"), null);
});

test("account settings URL uses the locale prefix", () => {
  assert.equal(accountSettingsUrl("https://www.mcvv.org/", "cs"), "https://www.mcvv.org/cs/ucet");
  assert.equal(accountSettingsUrl("https://www.mcvv.org", "en"), "https://www.mcvv.org/en/ucet");
});

test("všechny varianty e-mailu zdraví jen „Ahoj,“ (bez názvu přihlášky) a tykají i v patičce", () => {
  const plan = planStartlistMails(
    baseInput({
      registrations: [
        {
          email: "rodina@example.com",
          name: "Jakub",
          runnerIds: [JANA.runnerId, PETR.runnerId],
        },
        { email: "klub@example.com", name: "SK Les", runnerIds: [EVA.runnerId] },
      ],
    }),
  );
  assert.equal(plan.toSend.length, 3);
  for (const mail of allRendered(plan.toSend)) {
    assert.match(mail.text, /^Ahoj,\n/m);
    assert.match(mail.html, /<p style="margin:0 0 16px">Ahoj,<\/p>/);
    assert.doesNotMatch(`${mail.html}\n${mail.text}`, /Dobrý den|Jakub|SK Les,|Rodina Novákova,/);
    // žádné vykání: patička, odhlášení, nastavení účtu i sociální sítě
    const blob = `${mail.html}\n${mail.text}`;
    assert.doesNotMatch(
      blob,
      /Nechcete|jste dostali|jste na|jste přihlásili|spravujete|Sledujte|Dobrý den/,
    );
    assert.match(blob, /Nechceš už e-maily z mcvv\.org\?/);
    assert.match(blob, /spravuješ v sekci/);
    assert.match(blob, /Tento e-mail ti posíláme, protože jsi na startovní listině MCVV/);
    assert.equal(
      (mail.html.match(/Tento e-mail ti posíláme, protože jsi na startovní listině MCVV/g) ?? [])
        .length,
      1,
    );
    assert.equal(
      (mail.text.match(/Tento e-mail ti posíláme, protože jsi na startovní listině MCVV/g) ?? [])
        .length,
      1,
    );
    assert.match(mail.html, /Odhlásit e-maily jedním kliknutím/);
    assert.match(mail.html, /Můj účet/);
    assert.match(blob, /Sleduj Velkou Verandu/);
  }
});

test("e-mail neobsahuje koridor / vlnu (blok Tvůj start ani tabulka ostatních, HTML i text)", () => {
  const plan = planStartlistMails(baseInput());
  assert.equal(plan.toSend.length, 3);
  for (const mail of allRendered(plan.toSend)) {
    const blob = `${mail.html}\n${mail.text}`;
    assert.doesNotMatch(blob, /koridor|vlna|2\. start|1\. start/i);
    assert.match(blob, /Startovní číslo/);
    assert.match(blob, /Startovní čas/);
  }
  const family = renderStartlistMail({
    year: 2026,
    draft: plan.toSend.find((d) => d.email === "rodina@example.com")!,
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
  });
  assert.match(
    family.html,
    /<th [^>]*>Jméno<\/th><th [^>]*>Číslo<\/th><th [^>]*>Start<\/th><th [^>]*>Kategorie<\/th><th [^>]*>PB<\/th>/,
  );
});

test("e-mail výrazně uvádí vyzvednutí startovního čísla v závodní kanceláři pod číslem přihlášky", () => {
  const plan = planStartlistMails(baseInput());

  const family = renderStartlistMail({
    year: 2026,
    draft: plan.toSend.find((d) => d.email === "rodina@example.com")!,
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
  });
  const familyBlob = `${family.html}\n${family.text}`;
  assert.match(
    familyBlob,
    /Startovní čísla si vyzvedni v závodní kanceláři pod číslem přihlášky 318/,
  );
  assert.match(family.html, /background:#fff6f2;border-left:4px solid #e2531c/);
  assert.match(
    family.html,
    /<span style="color:#e2531c;font-weight:bold;font-size:20px;line-height:1.2">318<\/span>/,
  );
  assert.doesNotMatch(familyBlob, /přihlášky 401/);
  // box je hned pod blokem Tvůj start, před tabulkou ostatních
  const familyStart = family.html.indexOf("Tvůj start");
  const familyPickup = family.html.indexOf("Startovní čísla si vyzvedni");
  const familyOthers = family.html.indexOf("Ostatní z tvé přihlášky");
  assert.ok(familyStart >= 0 && familyPickup > familyStart && familyOthers > familyPickup);

  const club = renderStartlistMail({
    year: 2026,
    draft: plan.toSend.find((d) => d.email === "klub@example.com")!,
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
  });
  const clubBlob = `${club.html}\n${club.text}`;
  assert.match(
    clubBlob,
    /Startovní číslo si vyzvedni v závodní kanceláři pod číslem přihlášky 401/,
  );
  const clubTable = club.html.indexOf("Starty běžců z tvé přihlášky");
  const clubPickup = club.html.indexOf("Startovní číslo si vyzvedni");
  assert.ok(clubTable >= 0 && clubPickup > clubTable);

  const eva = renderStartlistMail({
    year: 2026,
    draft: plan.toSend.find((d) => d.email === "eva@example.com")!,
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
  });
  assert.match(
    `${eva.html}\n${eva.text}`,
    /Startovní číslo si vyzvedni v závodní kanceláři pod číslem přihlášky 401/,
  );
});

test("když e-mail pokrývá běžce z více přihlášek, u každého je jeho číslo přihlášky", () => {
  const plan = planStartlistMails(
    baseInput({
      roster: [
        { ...JANA, registrationId: 200 },
        { ...PETR, registrationId: 100 },
      ],
      registrations: [
        { email: "klub@example.com", name: "SK Les", runnerIds: [PETR.runnerId] },
        { email: "wife@example.com", name: "Rodina", runnerIds: [JANA.runnerId] },
      ],
      accounts: [account("klub@example.com", { runnerId: JANA.runnerId })],
    }),
  );
  const club = plan.toSend.find((d) => d.email === "klub@example.com")!;
  const mail = renderStartlistMail({
    year: 2026,
    draft: club,
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
  });
  const blob = `${mail.html}\n${mail.text}`;
  assert.match(blob, /Startovní číslo si vyzvedni v závodní kanceláři pod číslem přihlášky:/);
  assert.match(blob, /Jana Nováková — přihláška č\. 200/);
  assert.match(blob, /Petr Svoboda — přihláška č\. 100/);
  // pořadí jako ve schématu e-mailu: nejdřív Tvůj start, potom ostatní
  const janaPos = mail.text.indexOf("Jana Nováková — přihláška č. 200");
  const petrPos = mail.text.indexOf("Petr Svoboda — přihláška č. 100");
  assert.ok(janaPos >= 0 && petrPos > janaPos);
});
