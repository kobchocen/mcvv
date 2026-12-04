import assert from "node:assert/strict";
import { test } from "node:test";

import { ORGANIZER_STRAVA_CLUB_NAME, ORGANIZER_STRAVA_URL } from "@/lib/mail/layout";
import { TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";

import {
  comparePersonalBest,
  decideFinishMail,
  FINISH_MAIL_DELAY_MS,
  finishDedupeKey,
  finishMailBlockReason,
  finishMailDispatchBlocked,
  FINISH_PREVIEW_SCENARIOS,
  finishPreviewBlockReason,
  finishPreviewDedupeKey,
  isFinishPreviewScenario,
  renderFinishMail,
  sampleFinishMailInput,
  type FinishMailAccount,
  type FinishMailRenderInput,
} from "./finish-core";

const ACCOUNT: FinishMailAccount = {
  email: "jana@example.com",
  emailVerified: new Date("2026-01-01T00:00:00Z"),
  runnerId: "19800001",
};

function decide(
  overrides: Partial<Parameters<typeof decideFinishMail>[0]> = {},
): ReturnType<typeof decideFinishMail> {
  return decideFinishMail({
    year: 2026,
    change: "upsert",
    time: 910,
    account: ACCOUNT,
    optedOut: false,
    existing: null,
    ...overrides,
  });
}

function sampleMail(
  overrides: Partial<FinishMailRenderInput> = {},
): ReturnType<typeof renderFinishMail> {
  return renderFinishMail({
    year: 2026,
    runnerName: "Jana Nováková",
    runnerId: "19800001",
    time: 910,
    comparison: { kind: "new_pb", previous: 920 },
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
    ...overrides,
  });
}

test("linked runner is queued with a 2-minute delay", () => {
  const decision = decide();
  assert.deepEqual(decision, { action: "enqueue", delayMs: FINISH_MAIL_DELAY_MS });
  assert.equal(FINISH_MAIL_DELAY_MS, 2 * 60 * 1000);
});

test("unlinked runner is skipped", () => {
  assert.deepEqual(decide({ account: null }), { action: "skip", reason: "unlinked" });
  assert.deepEqual(decide({ account: { ...ACCOUNT, runnerId: null } }), {
    action: "skip",
    reason: "unlinked",
  });
});

test("unverified account is skipped", () => {
  assert.deepEqual(decide({ account: { ...ACCOUNT, emailVerified: null } }), {
    action: "skip",
    reason: "unverified",
  });
});

test("opt-out is skipped", () => {
  assert.deepEqual(decide({ optedOut: true }), { action: "skip", reason: "opt_out" });
});

test("test year 9026 hard-blocks enqueue even for a linked runner", () => {
  assert.equal(finishMailBlockReason(TEST_SHADOW_YEAR), "test_year");
  assert.equal(finishMailBlockReason(2026), null);
  assert.deepEqual(decide({ year: TEST_SHADOW_YEAR }), { action: "skip", reason: "test_year" });
});

test("active test mode hard-blocks dispatch even for the official year", () => {
  assert.equal(finishMailDispatchBlocked(2026, false), false);
  assert.equal(finishMailDispatchBlocked(2026, true), true);
  assert.equal(finishMailDispatchBlocked(TEST_SHADOW_YEAR, false), true);
});

test("dedupe keeps an already sent mail and updates a pending one after a typo fix", () => {
  assert.deepEqual(decide({ existing: { status: "sent" } }), { action: "keep_sent" });
  assert.deepEqual(decide({ existing: { status: "failed" } }), { action: "keep_sent" });
  assert.deepEqual(decide({ existing: { status: "pending" } }), {
    action: "update_pending",
    delayMs: FINISH_MAIL_DELAY_MS,
  });
  assert.deepEqual(decide({ change: "remove", time: null, existing: { status: "pending" } }), {
    action: "cancel_pending",
  });
  assert.deepEqual(decide({ change: "remove", time: null, existing: { status: "sent" } }), {
    action: "skip",
    reason: "invalid_time",
  });
});

test("dedupe key is unique per year and runner and fits the queue column", () => {
  const key = finishDedupeKey(2026, "19800001");
  assert.equal(key, "finish:2026:19800001");
  assert.notEqual(key, finishDedupeKey(2026, "19800002"));
  assert.notEqual(key, finishDedupeKey(2027, "19800001"));
  assert.ok(key.length <= 120);
});

test("personal-best comparison covers a new PB, a slower time and a debut", () => {
  assert.deepEqual(comparePersonalBest(910, 920), { kind: "new_pb", previous: 920 });
  assert.deepEqual(comparePersonalBest(930, 920), { kind: "slower", previous: 920, delta: 10 });
  assert.deepEqual(comparePersonalBest(910, null), { kind: "debut" });
  assert.deepEqual(comparePersonalBest(920, 920), { kind: "tied", previous: 920 });
});

test("rendered e-mail includes the preliminary time, PB, informal greeting and footer, unsubscribe and Strava club", () => {
  const mail = sampleMail();
  const blob = `${mail.subject}\n${mail.html}\n${mail.text}`;
  assert.equal(mail.subject, "Tvůj předběžný čas na MCVV 2026");
  assert.match(blob, /^Ahoj,$/m);
  assert.doesNotMatch(blob, /Dobrý den|Jana Nováková/);
  assert.match(blob, /předběžný \(neoficiální\) čas 15:10/);
  assert.doesNotMatch(blob, /Mezičasy|1,3 km|2,7 km/);
  assert.match(blob, /novému osobnímu rekordu/);
  assert.match(blob, /15:20/);
  assert.match(blob, /\/cs\/vysledky\/online/);
  assert.match(blob, /\/cs\/bezec\/19800001/);
  assert.match(blob, /newsletter\/odhlasit\?token=abc/);
  assert.match(blob, /\/cs\/ucet/);
  assert.match(blob, /Tento e-mail ti posíláme/);
  assert.match(blob, /Nechceš už e-maily/);
  assert.match(blob, /spravuješ v sekci/);
  assert.match(blob, /Sleduj Velkou Verandu/);
  assert.doesNotMatch(blob, /Nechcete|jste dostali|máte na mcvv|váš předběžný|spravujete|Sledujte/);
  assert.equal(mail.html.split("Tento e-mail ti posíláme").length - 1, 1);
  assert.equal(mail.text.split("Tento e-mail ti posíláme").length - 1, 1);
  assert.ok(blob.includes(ORGANIZER_STRAVA_URL));
  assert.match(
    blob,
    new RegExp(ORGANIZER_STRAVA_CLUB_NAME.replaceAll("(", "\\(").replaceAll(")", "\\)")),
  );
  assert.doesNotMatch(blob, /startovn[íi] l[íi]stek/i);
});

test("slower and debut copy appear only for the matching comparison", () => {
  const slower = sampleMail({ comparison: { kind: "slower", previous: 900, delta: 10 } });
  assert.match(`${slower.html}\n${slower.text}`, /dosavadní osobní rekord je 15:00/);
  assert.match(`${slower.html}\n${slower.text}`, /o 0:10 pomalejší/);
  assert.doesNotMatch(`${slower.html}\n${slower.text}`, /premiéra/);

  const debut = sampleMail({ comparison: { kind: "debut" } });
  assert.match(`${debut.html}\n${debut.text}`, /premiéra na MCVV/);
  assert.doesNotMatch(`${debut.html}\n${debut.text}`, /osobnímu rekordu/);
});

function previewMail(scenario: Parameters<typeof sampleFinishMailInput>[0]) {
  return renderFinishMail({
    year: 2026,
    ...sampleFinishMailInput(scenario),
    site: "https://www.mcvv.org",
    unsubscribeUrl: "https://www.mcvv.org/cs/newsletter/odhlasit?token=abc",
    preview: true,
  });
}

test("finish preview is marked in the subject and in the body, the real mail is not", () => {
  const preview = previewMail("new_pb");
  assert.equal(preview.subject, "[náhled] Tvůj předběžný čas na MCVV 2026");
  assert.match(preview.html, /ukázkovými \(fiktivními\) daty/);
  assert.match(preview.text, /ukázkovými \(fiktivními\) daty/);
  const real = sampleMail();
  assert.equal(real.subject, "Tvůj předběžný čas na MCVV 2026");
  assert.doesNotMatch(`${real.html}\n${real.text}`, /náhled/);
});

test("finish preview covers every personal-best scenario of the template", () => {
  const blobs = Object.fromEntries(
    FINISH_PREVIEW_SCENARIOS.map((row) => {
      const mail = previewMail(row.value);
      return [row.value, `${mail.html}\n${mail.text}`];
    }),
  );
  assert.deepEqual(Object.keys(blobs).sort(), ["debut", "new_pb", "slower", "tied"]);
  assert.match(blobs.new_pb, /novému osobnímu rekordu/);
  assert.match(blobs.debut, /tvoje premiéra/);
  assert.match(blobs.slower, /pomalejší/);
  assert.match(blobs.tied, /Vyrovnal jsi/);
  for (const blob of Object.values(blobs)) {
    assert.match(blob, /^Ahoj,$/m);
    assert.match(blob, /15:10/);
    assert.doesNotMatch(blob, /Jana Ukázková|Mezičasy|1,3 km|2,7 km/);
  }
  assert.ok(isFinishPreviewScenario("debut"));
  assert.ok(!isFinishPreviewScenario("entrant_paired"));
});

test("finish preview dedupe key is unique per send and never collides with the real key", () => {
  const a = finishPreviewDedupeKey(2026, "Admin@Example.com", "n1");
  const b = finishPreviewDedupeKey(2026, "admin@example.com", "n2");
  assert.ok(a && b && a !== b);
  assert.ok(a.startsWith("finish-preview:2026:"));
  assert.ok(a.length <= 120);
  assert.equal(finishPreviewDedupeKey(2026, "admin@example.com", "n1"), a);
  assert.equal(finishPreviewDedupeKey(2026, "not-an-email", "n1"), null);
  assert.notEqual(a, finishDedupeKey(2026, "19800001"));
});

test("finish preview is allowed without published results and in the test year, blocked only in a test context", () => {
  assert.equal(finishPreviewBlockReason(false), null);
  assert.equal(finishPreviewBlockReason(true), "test_mode");
  // ostrá rozesílka zůstává blokovaná jako dřív
  assert.equal(finishMailDispatchBlocked(2026, true), true);
  assert.equal(finishMailDispatchBlocked(TEST_SHADOW_YEAR, false), true);
});
