import assert from "node:assert/strict";
import { test } from "node:test";

import { ORGANIZER_STRAVA_CLUB_NAME, ORGANIZER_STRAVA_URL } from "@/lib/mail/layout";
import { TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";
import { rankOfficialResults } from "@/lib/runner/ranks";

import {
  accountSettingsUrl,
  officialResultsUrl,
  pickResultsPreviewDraft,
  planResultsMails,
  renderResultsMail,
  resultsDedupeKey,
  resultsMailBlockReason,
  resultsMailDispatchBlocked,
  resultsPreviewDedupeKey,
  resultsSamplePreviewBlockReason,
  RESULTS_SAMPLE_EMAIL,
  RESULTS_SAMPLE_PREVIEW_NOTE,
  isResultsPreviewScenario,
  sampleResultsDraft,
  type ResultsMailAccount,
  type ResultsMailDraft,
  type ResultsMailRunner,
} from "./results-core";

const PETR_ID = "19800001";
const PAVEL_ID = "19800002";
const JANA_ID = "19905001";
const EVA_ID = "19905002";

const ranks = rankOfficialResults([
  { runnerId: JANA_ID, categoryId: "E", time: 890 },
  { runnerId: PETR_ID, categoryId: "B", time: 900 },
  { runnerId: PAVEL_ID, categoryId: "B", time: 940 },
  { runnerId: EVA_ID, categoryId: "E", time: 950 },
]);

function runner(
  id: string,
  name: string,
  categoryName: string,
  time: number,
  previousBest: number | null = null,
): ResultsMailRunner {
  return {
    runnerId: id,
    name,
    categoryName,
    time,
    ranks: ranks.get(id)!,
    splits: [],
    previousBest,
  };
}

const PETR = runner(PETR_ID, "Petr Svoboda", "H35", 900, 920);
const PAVEL = runner(PAVEL_ID, "Pavel Dvořák", "H35", 940, 900);
const JANA = runner(JANA_ID, "Jana Nováková", "D35", 890, 910);
const EVA = runner(EVA_ID, "Eva Klubová", "D21", 950, null);

const VERIFIED = new Date("2026-01-01T00:00:00Z");

function account(email: string, opts: Partial<ResultsMailAccount> = {}): ResultsMailAccount {
  return {
    email,
    emailVerified: opts.emailVerified === undefined ? VERIFIED : opts.emailVerified,
    runnerId: opts.runnerId ?? null,
  };
}

function plan(
  overrides: Parameters<typeof planResultsMails>[0] extends infer T ? Partial<T> : never = {},
) {
  return planResultsMails({
    year: 2026,
    results: [PETR, PAVEL, JANA, EVA],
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
  });
}

function mail(draft: ResultsMailDraft, preview = false) {
  return renderResultsMail({
    year: 2026,
    draft,
    site: "https://mcvv.org",
    unsubscribeUrl: "https://mcvv.org/newsletter/odhlasit?t=token",
    preview,
    previewFor: preview ? draft.email : undefined,
  });
}

test("paired entrant gets their own result and the others from the same entry", () => {
  const drafted = plan().toSend.find((row) => row.email === "rodina@example.com");
  assert.ok(drafted);
  assert.equal(drafted.source, "entrant");
  assert.equal(drafted.yourResult?.runnerId, JANA.runnerId);
  assert.deepEqual(
    drafted.others.map((row) => row.runnerId),
    [PETR.runnerId],
  );
  assert.equal(drafted.showPairingCta, false);
  const rendered = mail(drafted);
  assert.match(rendered.subject, /Tvůj výsledek na MCVV 2026/);
  assert.match(rendered.html, /Tvůj výsledek/);
  assert.match(rendered.html, /Jana Nováková/);
  assert.match(rendered.html, /Ostatní z tvé přihlášky/);
  assert.match(rendered.html, /Petr Svoboda/);
  assert.doesNotMatch(rendered.html, /Stáhnout kartu pro Instagram/);
  assert.doesNotMatch(rendered.html, /IG karta/);
  assert.doesNotMatch(rendered.html, /Propoj účet/);
});

test("unlinked club leader gets the entry results and a pairing invitation", () => {
  const drafted = plan().toSend.find((row) => row.email === "klub@example.com");
  assert.ok(drafted);
  assert.equal(drafted.source, "entrant");
  assert.equal(drafted.yourResult, null);
  assert.equal(drafted.showPairingCta, true);
  assert.deepEqual(
    drafted.others.map((row) => row.runnerId),
    [EVA.runnerId],
  );
  const rendered = mail(drafted);
  assert.equal(rendered.subject, "Oficiální výsledky MCVV 2026");
  assert.match(rendered.html, /Výsledky běžců z tvé přihlášky/);
  assert.match(rendered.html, /Propoj účet s kartou běžce/);
  assert.match(rendered.html, /https:\/\/mcvv\.org\/cs\/ucet/);
  assert.match(rendered.text, /Propojit účet: https:\/\/mcvv\.org\/cs\/ucet/);
});

test("a linked runner entered under someone else gets a personal result mail", () => {
  const drafted = plan().toSend.find((row) => row.email === "eva@example.com");
  assert.ok(drafted);
  assert.equal(drafted.source, "linked");
  assert.equal(drafted.yourResult?.runnerId, EVA.runnerId);
  assert.equal(drafted.others.length, 0);
  assert.equal(drafted.showPairingCta, false);
  const rendered = mail(drafted);
  assert.equal(rendered.subject, "Tvůj výsledek na MCVV 2026");
  assert.match(rendered.html, /Tvůj výsledek na MCVV/);
  assert.match(rendered.html, /Eva Klubová/);
  assert.match(rendered.html, /\/cs\/bezec\/19905002/);
  assert.doesNotMatch(rendered.html, /Stáhnout kartu pro Instagram/);
  assert.doesNotMatch(rendered.html, /IG karta/);
  assert.doesNotMatch(rendered.html, /Propoj účet/);
});

test("men and women keep separate rankings; a faster woman is first among women, not overall", () => {
  assert.equal(JANA.ranks.sex, "F");
  assert.equal(JANA.ranks.sexRank, 1);
  assert.equal(JANA.ranks.sexCount, 2);
  assert.equal(PETR.ranks.sex, "M");
  assert.equal(PETR.ranks.sexRank, 1);
  assert.equal(PETR.ranks.sexCount, 2);
  const drafted = plan().toSend.find((row) => row.email === "rodina@example.com")!;
  const rendered = mail(drafted);
  const blob = `${rendered.html}\n${rendered.text}`;
  assert.match(blob, /Pořadí v kategorii D35: 1\. z /);
  assert.doesNotMatch(blob, /Pořadí mezi ženami|Pořadí mezi muži|mezi muži|mezi ženami/);
  assert.doesNotMatch(blob, /Mezičas|\bM1\b|\bM2\b/);
  assert.doesNotMatch(rendered.html, /celkově/);
  assert.doesNotMatch(rendered.text, /celkové pořadí/);
  // Jana was faster than Petr, but both are 1st in their sex — never "1. overall".
  assert.doesNotMatch(rendered.html, /1\. z 4/);
});

test("opt-out addresses are skipped and already queued drafts are not sent twice", () => {
  const skipped = plan({
    optOutEmails: ["KLUB@example.com"],
    alreadyQueuedEmails: ["eva@example.com"],
  });
  assert.equal(
    skipped.toSend.some((row) => row.email === "klub@example.com"),
    false,
  );
  assert.equal(
    skipped.toSend.some((row) => row.email === "eva@example.com"),
    false,
  );
  assert.equal(skipped.totals.skippedOptOut, 1);
  assert.equal(skipped.totals.skippedAlreadyQueued, 1);
  assert.equal(
    resultsDedupeKey(2026, "Eva@example.com"),
    resultsDedupeKey(2026, "eva@example.com"),
  );
  assert.match(resultsDedupeKey(2026, "eva@example.com") ?? "", /^results:2026:[0-9a-f]{40}$/);
});

test("test year 9026 and an active test context hard-block the results mailing", () => {
  assert.equal(resultsMailBlockReason(TEST_SHADOW_YEAR), "test_year");
  assert.equal(resultsMailDispatchBlocked(TEST_SHADOW_YEAR, false), true);
  assert.equal(resultsMailDispatchBlocked(2026, true), true);
  assert.equal(resultsMailDispatchBlocked(2026, false), false);
  const blocked = plan({ year: TEST_SHADOW_YEAR });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.toSend.length, 0);
  assert.equal(blocked.totals.toSend, 0);
});

test("footer has one-click unsubscribe, account settings and the Strava club", () => {
  const drafted = plan().toSend[0]!;
  const rendered = mail(drafted);
  const blob = `${rendered.html}\n${rendered.text}`;
  assert.match(rendered.html, /newsletter\/odhlasit\?t=token/);
  assert.match(rendered.html, /Odhlásit e-maily jedním kliknutím/);
  assert.ok(rendered.html.includes(accountSettingsUrl("https://mcvv.org")));
  assert.match(rendered.html, /Můj účet/);
  assert.ok(rendered.html.includes(ORGANIZER_STRAVA_URL));
  assert.ok(rendered.html.includes(ORGANIZER_STRAVA_CLUB_NAME));
  assert.ok(rendered.text.includes(ORGANIZER_STRAVA_URL));
  assert.ok(rendered.html.includes(officialResultsUrl("https://mcvv.org", 2026)));
  assert.match(blob, /^Ahoj,$/m);
  assert.match(blob, /Tento e-mail ti posíláme/);
  assert.match(blob, /Nechceš už e-maily/);
  assert.match(blob, /spravuješ v sekci/);
  assert.match(blob, /Sleduj Velkou Verandu/);
  assert.doesNotMatch(
    blob,
    /Dobrý den|Nechcete|jste dostali|jste na oficiálních|jste přihlásili|spravujete|Sledujte/,
  );
  assert.equal(rendered.html.split("Tento e-mail ti posíláme").length - 1, 1);
  assert.equal(rendered.text.split("Tento e-mail ti posíláme").length - 1, 1);
  const previewed = mail(drafted, true);
  assert.match(previewed.subject, /^\[náhled\] /);
});

test("preview picker can target each of the three recipient variants", () => {
  const drafts = plan().eligible;
  assert.equal(pickResultsPreviewDraft(drafts, "entrant_paired")?.email, "rodina@example.com");
  assert.equal(pickResultsPreviewDraft(drafts, "entrant_unlinked")?.email, "klub@example.com");
  assert.equal(pickResultsPreviewDraft(drafts, "linked")?.email, "eva@example.com");
});

function sampleMail(scenario: "entrant_paired" | "entrant_unlinked" | "linked") {
  return renderResultsMail({
    year: 2026,
    draft: sampleResultsDraft(scenario),
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
    preview: true,
    previewNote: RESULTS_SAMPLE_PREVIEW_NOTE,
  });
}

test("sample results preview is marked as a test with fictitious data in all three variants", () => {
  for (const scenario of ["entrant_paired", "entrant_unlinked", "linked"] as const) {
    const mail = sampleMail(scenario);
    assert.match(mail.subject, /^\[náhled\] /);
    assert.match(mail.html, /ukázkovými \(fiktivními\) daty/);
    assert.match(mail.text, /ukázkovými \(fiktivními\) daty/);
    assert.ok(sampleResultsDraft(scenario).email.endsWith("@example.invalid"));
    assert.equal(sampleResultsDraft(scenario).email, RESULTS_SAMPLE_EMAIL);
  }
});

test("sample results preview shows the template variants: own result, others, pairing invitation, men and women separately", () => {
  const paired = sampleMail("entrant_paired");
  const blob = `${paired.html}\n${paired.text}`;
  assert.match(paired.html, /Tvůj výsledek/);
  assert.match(blob, /^Ahoj,$/m);
  assert.doesNotMatch(blob, /Dobrý den, Jana Ukázková/);
  assert.match(paired.text, /Pořadí v kategorii D35: 1\. z 3/);
  assert.doesNotMatch(blob, /Pořadí mezi ženami|Pořadí mezi muži|mezi muži|mezi ženami/);
  assert.doesNotMatch(blob, /Mezičas|\bM1\b|\bM2\b/);
  assert.match(paired.text, /novému osobnímu rekordu/);
  assert.match(paired.html, /Ostatní z tvé přihlášky/);
  assert.match(paired.html, /Petr Ukázkový/);
  assert.match(paired.html, /2\. H35/);
  assert.doesNotMatch(paired.html, /Propoj účet s kartou běžce/);

  const unlinked = sampleMail("entrant_unlinked");
  assert.doesNotMatch(unlinked.html, /Tvůj výsledek/);
  assert.match(unlinked.html, /Výsledky běžců z tvé přihlášky/);
  assert.match(unlinked.html, /Propoj účet s kartou běžce/);

  const linked = sampleMail("linked");
  assert.match(linked.html, /Tvůj výsledek na MCVV/);
  assert.doesNotMatch(linked.html, /Ostatní z tvé přihlášky/);
});

test("sample results preview is allowed in any year and test state except an active test context", () => {
  assert.equal(resultsSamplePreviewBlockReason(false), null);
  assert.equal(resultsSamplePreviewBlockReason(true), "test_mode");
  // ostrá rozesílka zůstává blokovaná jako dřív
  assert.equal(resultsMailDispatchBlocked(2026, true), true);
  assert.equal(resultsMailDispatchBlocked(TEST_SHADOW_YEAR, false), true);
  assert.equal(resultsMailBlockReason(TEST_SHADOW_YEAR), "test_year");
});

test("preview scenarios are validated and each preview gets a unique dedupe key", () => {
  assert.ok(isResultsPreviewScenario("linked"));
  assert.ok(!isResultsPreviewScenario("jana@example.com"));
  const a = resultsPreviewDedupeKey(2026, "admin@example.com", "n1");
  const b = resultsPreviewDedupeKey(2026, "admin@example.com", "n2");
  assert.ok(a && b && a !== b);
  assert.notEqual(a, resultsDedupeKey(2026, "admin@example.com"));
});
