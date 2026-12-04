import assert from "node:assert/strict";
import { test } from "node:test";

import { ORGANIZER_STRAVA_CLUB_NAME, ORGANIZER_STRAVA_URL } from "@/lib/mail/layout";
import { accountSettingsUrl } from "@/lib/mail/results-core";
import { TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";

import {
  photoCountLabel,
  photosDedupeKey,
  photosMailBlockReason,
  photosMailDispatchBlocked,
  planPhotosMails,
  renderPhotosMail,
  type PhotosMailAccount,
  type PhotosMailRunner,
} from "./photos-core";

const JANA: PhotosMailRunner = { runnerId: "19905001", name: "Jana Nováková", photoCount: 3 };
const PETR: PhotosMailRunner = { runnerId: "19800001", name: "Petr Svoboda", photoCount: 0 };
const VERIFIED = new Date("2026-01-01T00:00:00Z");

function account(email: string, opts: Partial<PhotosMailAccount> = {}): PhotosMailAccount {
  return {
    email,
    emailVerified: opts.emailVerified === undefined ? VERIFIED : opts.emailVerified,
    runnerId: opts.runnerId ?? null,
  };
}

function plan(
  overrides: Parameters<typeof planPhotosMails>[0] extends infer T ? Partial<T> : never = {},
) {
  return planPhotosMails({
    year: 2026,
    runners: [JANA, PETR],
    accounts: [
      account("jana@example.com", { runnerId: JANA.runnerId }),
      account("petr@example.com", { runnerId: PETR.runnerId }),
      account("unlinked@example.com"),
    ],
    optOutEmails: [],
    alreadyQueuedRunnerIds: [],
    ...overrides,
  });
}

test("linked runners who raced get a photo-gallery mail; unlinked accounts do not", () => {
  const drafted = plan();
  assert.deepEqual(
    drafted.toSend.map((row) => row.email),
    ["jana@example.com", "petr@example.com"],
  );
  assert.equal(drafted.totals.toSend, 2);
});

test("tagged photos include a count and a direct runner link; zero photos still get the year gallery", () => {
  const drafted = plan();
  const jana = drafted.toSend.find((row) => row.runner.runnerId === JANA.runnerId)!;
  const petr = drafted.toSend.find((row) => row.runner.runnerId === PETR.runnerId)!;
  const janaMail = renderPhotosMail({
    year: 2026,
    draft: jana,
    site: "https://mcvv.org",
    unsubscribeUrl: "https://mcvv.org/newsletter/odhlasit?t=token",
  });
  const petrMail = renderPhotosMail({
    year: 2026,
    draft: petr,
    site: "https://mcvv.org",
    unsubscribeUrl: "https://mcvv.org/newsletter/odhlasit?t=token",
  });
  assert.equal(photoCountLabel(3), "3 fotky");
  assert.equal(janaMail.subject, "Tvoje fotky z MCVV 2026");
  assert.match(janaMail.html, /máme v ní 3 fotky s tebou/);
  assert.ok(janaMail.html.includes("fotogalerie?year=2026"));
  assert.ok(janaMail.html.includes("bezec=19905001"));
  assert.match(janaMail.html, /Otevřít moje fotky/);
  assert.equal(petrMail.subject, "Fotogalerie MCVV 2026 je hotová");
  assert.doesNotMatch(petrMail.html, /Otevřít moje fotky/);
  assert.ok(petrMail.html.includes("/cs/fotogalerie?year=2026"));
  assert.doesNotMatch(petrMail.html, /Stáhnout kartu pro Instagram/);
  assert.doesNotMatch(petrMail.html, /kartu s tvým výsledkem pro Instagram/);
  assert.match(petrMail.html, /Prohlédni si snímky ze závodu\./);
});

test("opt-out, already-queued runner ids and the 9026 test year block the mailing", () => {
  const skipped = plan({
    optOutEmails: ["jana@example.com"],
    alreadyQueuedRunnerIds: [PETR.runnerId],
  });
  assert.equal(skipped.totals.toSend, 0);
  assert.equal(skipped.totals.skippedOptOut, 1);
  assert.equal(skipped.totals.skippedAlreadyQueued, 1);
  assert.equal(photosDedupeKey(2026, JANA.runnerId), "photos:2026:19905001");
  assert.equal(photosMailBlockReason(TEST_SHADOW_YEAR), "test_year");
  assert.equal(photosMailDispatchBlocked(TEST_SHADOW_YEAR, false), true);
  assert.equal(photosMailDispatchBlocked(2026, true), true);
  const blocked = plan({ year: TEST_SHADOW_YEAR });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.toSend.length, 0);
});

test("photo-gallery mail footer has unsubscribe, account settings and the Strava club", () => {
  const drafted = plan().toSend[0]!;
  const rendered = renderPhotosMail({
    year: 2026,
    draft: drafted,
    site: "https://mcvv.org",
    unsubscribeUrl: "https://mcvv.org/newsletter/odhlasit?t=token",
  });
  assert.match(rendered.html, /newsletter\/odhlasit\?t=token/);
  assert.ok(rendered.html.includes(accountSettingsUrl("https://mcvv.org")));
  assert.ok(rendered.html.includes(ORGANIZER_STRAVA_URL));
  assert.ok(rendered.html.includes(ORGANIZER_STRAVA_CLUB_NAME));
  assert.doesNotMatch(rendered.html, /Propoj účet/);
  const blob = `${rendered.html}\n${rendered.text}`;
  assert.match(blob, /^Ahoj,$/m);
  assert.match(blob, /Tento e-mail ti posíláme/);
  assert.match(blob, /Nechceš už e-maily/);
  assert.match(blob, /spravuješ v sekci/);
  assert.match(blob, /Sleduj Velkou Verandu/);
  assert.doesNotMatch(blob, /Dobrý den|Nechcete|jste dostali|máte účet|spravujete|Sledujte/);
  assert.equal(rendered.html.split("Tento e-mail ti posíláme").length - 1, 1);
  assert.equal(rendered.text.split("Tento e-mail ti posíláme").length - 1, 1);
});
