import assert from "node:assert/strict";
import { test } from "node:test";

import { TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";

import {
  editionNumber,
  formatRaceDay,
  photosAttachmentRefs,
  photosDedupeKey,
  photosMailBlockReason,
  photosMailDispatchBlocked,
  photosSubject,
  pickPhotosPreviewDraft,
  authorRankMap,
  pickRunnerPhoto,
  planPhotosMails,
  raceDay,
  renderPhotosMail,
  type PhotoTag,
  type PhotosParticipant,
} from "./photos-core";

// 5. znak ID: 0–4 muž, 5–9 žena
const JANA: PhotosParticipant = { runnerId: "19905001", name: "Jana Nováková" };
const PETR: PhotosParticipant = { runnerId: "19800001", name: "Petr Svoboda" };
const KID: PhotosParticipant = { runnerId: "20150002", name: "Adam Svoboda" };
const GWO: PhotosParticipant = { runnerId: "19700003", name: "Roman Dnfník" };

const tag = (
  runnerId: string,
  photoId: number,
  authorId: string | null = null,
  locationId: string | null = null,
): PhotoTag => ({ runnerId, photoId, authorId, locationId });

function plan(overrides: Partial<Parameters<typeof planPhotosMails>[0]> = {}) {
  return planPhotosMails({
    year: 2026,
    participants: [JANA, PETR, KID, GWO],
    registrations: new Map([
      [JANA.runnerId, "Jana@Example.com "],
      [PETR.runnerId, "rodina@example.com"],
      [KID.runnerId, "rodina@example.com"],
      [GWO.runnerId, "gwo@example.com"],
    ]),
    tags: [
      tag(JANA.runnerId, 1),
      tag(JANA.runnerId, 2),
      tag(PETR.runnerId, 3),
      tag(KID.runnerId, 4),
    ],
    optOutEmails: [],
    alreadyQueuedEmails: [],
    ...overrides,
  });
}

function render(draft: ReturnType<typeof plan>["toSend"][number], preview = false) {
  return renderPhotosMail({
    year: 2026,
    draft,
    site: "https://mcvv.org",
    galleryPhotoCount: 1000,
    unsubscribeUrl: "https://mcvv.org/cs/newsletter/odhlasit?token=abc",
    preview,
    previewFor: preview ? "jana@example.com" : undefined,
  });
}

test("one e-mail per address: shared address covers every runner, DNF is included", () => {
  const drafted = plan();
  assert.deepEqual(
    drafted.toSend.map((d) => d.email),
    ["gwo@example.com", "jana@example.com", "rodina@example.com"],
  );
  const shared = drafted.toSend.find((d) => d.email === "rodina@example.com")!;
  assert.equal(shared.shared, true);
  assert.deepEqual(shared.runners.map((r) => r.runnerId).sort(), [PETR.runnerId, KID.runnerId]);
  assert.equal(drafted.totals.toSend, 3);
  assert.equal(drafted.totals.shared, 1);
  assert.equal(drafted.totals.sharedRunners, 2);
  assert.equal(drafted.totals.runnersCovered, 4);
  assert.equal(drafted.totals.participants, 4);
});

test("variant A when someone on the address has a photo, B when nobody has", () => {
  const drafted = plan();
  const byEmail = new Map(drafted.toSend.map((d) => [d.email, d]));
  assert.equal(byEmail.get("jana@example.com")!.variant, "A");
  assert.equal(byEmail.get("rodina@example.com")!.variant, "A");
  assert.equal(byEmail.get("gwo@example.com")!.variant, "B");
  assert.equal(drafted.totals.variantA, 2);
  assert.equal(drafted.totals.variantB, 1);
});

test("opt-out and already queued addresses are skipped, counted separately", () => {
  const drafted = plan({
    optOutEmails: ["JANA@example.com"],
    alreadyQueuedEmails: ["gwo@example.com"],
  });
  assert.deepEqual(
    drafted.toSend.map((d) => d.email),
    ["rodina@example.com"],
  );
  assert.equal(drafted.totals.skippedOptOut, 1);
  assert.equal(drafted.totals.skippedOptOutRunners, 1);
  assert.equal(drafted.totals.skippedAlreadyQueued, 1);
  // už zařazené zůstává vzorkem pro test, odhlášené ne
  assert.deepEqual(
    drafted.eligible.map((d) => d.email),
    ["gwo@example.com", "rodina@example.com"],
  );
});

test("missing and invalid contact e-mails are counted, not sent", () => {
  const drafted = plan({
    registrations: new Map<string, string | null>([
      [JANA.runnerId, null],
      [PETR.runnerId, "not-an-email"],
      [KID.runnerId, "rodina@example.com"],
    ]),
  });
  assert.equal(drafted.totals.withoutEmail, 2);
  assert.equal(drafted.totals.skippedInvalidEmail, 1);
  assert.deepEqual(
    drafted.toSend.map((d) => d.email),
    ["rodina@example.com"],
  );
  assert.equal(drafted.toSend[0]!.shared, false);
});

test("the test year is blocked", () => {
  assert.equal(photosMailBlockReason(TEST_SHADOW_YEAR), "test_year");
  assert.equal(photosMailBlockReason(2026), null);
  assert.equal(photosMailDispatchBlocked(2026, true), true);
  const blocked = planPhotosMails({
    year: TEST_SHADOW_YEAR,
    participants: [JANA],
    registrations: new Map([[JANA.runnerId, "jana@example.com"]]),
    tags: [],
    optOutEmails: [],
    alreadyQueuedEmails: [],
  });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.toSend.length, 0);
});

const AUTHORS = [
  { id: "O", desc: "Ondřej Pešek" },
  { id: "S", desc: "Vojtěch Šimek" },
  { id: "M", desc: "Martin Křivda" },
  { id: "V", desc: "Vojtěch Grundman" },
  { id: "T", desc: "Tomáš Křivda" },
  { id: "J", desc: "Jiří Čech" },
];

test("photographer order: both Křivdas first, then Grundman, Pešek, Šimek, unknown last", () => {
  const rank = authorRankMap(AUTHORS);
  assert.equal(rank.get("M"), 0);
  assert.equal(rank.get("T"), 0);
  assert.equal(rank.get("V"), 1);
  assert.equal(rank.get("O"), 2);
  assert.equal(rank.get("S"), 3);
  assert.equal(rank.has("J"), false);
});

test("photo choice: fewest other tagged runners, then photographer order, then lowest id", () => {
  const rank = authorRankMap(AUTHORS);
  const tagged = new Map([
    [10, 3],
    [11, 1],
    [12, 1],
    [13, 1],
    [14, 2],
    [15, 1],
  ]);
  // sám na fotce má přednost před lepším fotografem, který má na snímku další lidi
  assert.equal(pickRunnerPhoto([tag("x", 10, "M"), tag("x", 11, "S")], tagged, rank), 11);
  assert.equal(pickRunnerPhoto([tag("x", 14, "M"), tag("x", 10, "M")], tagged, rank), 14);
  // mezi snímky, kde je sám, rozhoduje pořadí fotografů (Křivda = Křivda)
  assert.equal(
    pickRunnerPhoto([tag("x", 12, "O"), tag("x", 13, "V"), tag("x", 15, "S")], tagged, rank),
    13,
  );
  assert.equal(
    pickRunnerPhoto([tag("x", 12, "V"), tag("x", 13, "T"), tag("x", 15, "M")], tagged, rank),
    13,
  );
  assert.equal(pickRunnerPhoto([tag("x", 15, "M"), tag("x", 13, "T")], tagged, rank), 13);
  // neznámý nebo chybějící fotograf je až za známými, při shodě nejnižší id
  assert.equal(pickRunnerPhoto([tag("x", 12, "J"), tag("x", 13, "S")], tagged, rank), 13);
  assert.equal(pickRunnerPhoto([tag("x", 13, null), tag("x", 12, "J")], tagged, rank), 12);
  // bez pořadí fotografů jen počet označených a id; orientace snímku se nezohledňuje
  assert.equal(pickRunnerPhoto([tag("x", 13), tag("x", 12)], tagged), 12);
  assert.equal(pickRunnerPhoto([], tagged, rank), null);
});

test("location (finish, course, start, rest) decides after photographer; then lowest id", () => {
  const rank = authorRankMap(AUTHORS);
  const alone = new Map([
    [20, 1],
    [21, 1],
    [22, 1],
    [23, 1],
    [24, 2],
  ]);
  // stejný fotograf: cíl > trať > start > ostatní
  assert.equal(
    pickRunnerPhoto(
      [tag("x", 20, "M", "S"), tag("x", 21, "M", "T"), tag("x", 22, "M", "C")],
      alone,
      rank,
    ),
    22,
  );
  assert.equal(pickRunnerPhoto([tag("x", 20, "M", "A"), tag("x", 21, "M", "S")], alone, rank), 21);
  assert.equal(pickRunnerPhoto([tag("x", 21, "M", "P"), tag("x", 20, "M", "N")], alone, rank), 20);
  // fotograf má přednost před místem, běžec sám před oběma
  assert.equal(pickRunnerPhoto([tag("x", 20, "S", "C"), tag("x", 21, "M", "A")], alone, rank), 21);
  assert.equal(pickRunnerPhoto([tag("x", 24, "M", "C"), tag("x", 23, "S", "A")], alone, rank), 23);
});

test("the plan uses the photographer order for the chosen photo", () => {
  const drafted = plan({
    participants: [JANA],
    registrations: new Map([[JANA.runnerId, "jana@example.com"]]),
    tags: [tag(JANA.runnerId, 1, "S"), tag(JANA.runnerId, 2, "M"), tag(JANA.runnerId, 3, "V")],
    authorRank: authorRankMap(AUTHORS),
  });
  assert.equal(drafted.toSend[0]!.runners[0]!.photoId, 2);
  assert.equal(drafted.toSend[0]!.runners[0]!.photoCount, 3);
});

test("dedupe key is per address and year, case-insensitive", () => {
  assert.equal(photosDedupeKey(2026, "A@b.cz"), photosDedupeKey(2026, " a@B.cz "));
  assert.notEqual(photosDedupeKey(2026, "a@b.cz"), photosDedupeKey(2027, "a@b.cz"));
  assert.equal(photosDedupeKey(2026, "nope"), null);
  assert.ok((photosDedupeKey(2026, "a@b.cz") ?? "").length <= 120);
});

test("race day is the first Sunday of December", () => {
  assert.equal(formatRaceDay(raceDay(2026)), "6. 12. 2026");
  assert.equal(formatRaceDay(raceDay(2027)), "5. 12. 2027");
  assert.equal(editionNumber(2026), 34);
});

test("variant A for one runner: no name, profile link, one photo inline and attached", () => {
  const drafted = plan();
  const jana = drafted.toSend.find((d) => d.email === "jana@example.com")!;
  const mail = render(jana);
  assert.equal(mail.subject, "Tvoje 2 fotky z 34. ročníku MCVV jsou v galerii");
  assert.match(mail.html, /Ahoj,/);
  assert.doesNotMatch(mail.html, /Jana/);
  assert.match(mail.html, /celkem <strong>1000<\/strong> fotek/);
  assert.match(mail.html, /V galerii jsou 2 fotky, na kterých jsi byla\./);
  assert.match(mail.html, /https:\/\/mcvv\.org\/cs\/bezec\/19905001/);
  assert.match(mail.html, /https:\/\/mcvv\.org\/cs\/fotogalerie\?year=2026/);
  assert.match(mail.html, /src="cid:mcvv-logo"/);
  assert.match(mail.html, /src="cid:foto-1"/);
  assert.match(mail.html, /35\. ročník/);
  assert.match(mail.html, /5\. 12\. 2027/);
  assert.match(mail.html, /token=abc/);
  assert.match(mail.text, /Ahoj,/);
  assert.match(mail.text, /bezec\/19905001/);
  assert.match(mail.text, /5\. 12\. 2027/);
  const refs = mail.attachments;
  assert.equal(refs.filter((r) => r.type === "photo").length, 2);
  assert.ok(refs.some((r) => r.type === "photo" && r.inline && r.cid === "foto-1"));
  assert.ok(refs.some((r) => r.type === "photo" && !r.inline && r.photoId === 1));
  assert.ok(refs.some((r) => r.type === "asset" && r.cid === "mcvv-logo"));
  assert.ok(refs.every((r) => !r.filename.includes("Jana")));
});

test("variant B has the gallery link, no profile link and no photo", () => {
  const gwo = plan().toSend.find((d) => d.email === "gwo@example.com")!;
  const mail = render(gwo);
  assert.equal(mail.subject, "Fotky z 34. ročníku MCVV jsou venku");
  assert.match(mail.html, /Tvoji fotku jsme v galerii bohužel nenašli/);
  assert.doesNotMatch(mail.html, /\/bezec\//);
  assert.doesNotMatch(mail.html, /cid:foto-/);
  assert.match(mail.html, /35\. ročník/);
  assert.deepEqual(
    mail.attachments.map((r) => r.type),
    ["asset"],
  );
});

test("shared address: profile link and one photo per runner, names only to tell them apart", () => {
  const shared = plan().toSend.find((d) => d.email === "rodina@example.com")!;
  const mail = render(shared);
  assert.equal(mail.subject, "Fotky z 34. ročníku MCVV jsou v galerii");
  assert.match(mail.html, /Petr Svoboda/);
  assert.match(mail.html, /Adam Svoboda/);
  assert.match(mail.html, /bezec\/19800001/);
  assert.match(mail.html, /bezec\/20150002/);
  assert.match(mail.html, /cid:foto-3/);
  assert.match(mail.html, /cid:foto-4/);
  const photos = mail.attachments.filter((r) => r.type === "photo" && !r.inline);
  assert.equal(photos.length, 2);
  assert.match(mail.text, /bezec\/19800001/);
});

test("shared address where nobody has a photo gets variant B wording", () => {
  const drafted = plan({ tags: [] });
  const shared = drafted.toSend.find((d) => d.email === "rodina@example.com")!;
  assert.equal(shared.variant, "B");
  const mail = render(shared);
  assert.match(mail.html, /Fotku nikoho z vás jsme v galerii bohužel nenašli/);
  assert.equal(mail.attachments.length, 1);
});

test("preview mail has a [TEST] subject prefix and a note, ordinary mail does not", () => {
  const jana = plan().toSend.find((d) => d.email === "jana@example.com")!;
  const test = render(jana, true);
  assert.ok(test.subject.startsWith("[TEST] "));
  assert.match(test.html, /Toto je testovací e-mail/);
  assert.match(test.text, /Toto je testovací e-mail/);
  assert.ok(!render(jana).subject.startsWith("[TEST]"));
  assert.doesNotMatch(render(jana).html, /testovací e-mail/);
  assert.equal(photosSubject(jana, 2026), "Tvoje 2 fotky z 34. ročníku MCVV jsou v galerii");
});

test("preview sample picks A, B or shared, or the address of a given runner", () => {
  const drafts = plan().eligible;
  assert.equal(pickPhotosPreviewDraft(drafts, "A")!.email, "jana@example.com");
  assert.equal(pickPhotosPreviewDraft(drafts, "B")!.email, "gwo@example.com");
  assert.equal(pickPhotosPreviewDraft(drafts, "shared")!.email, "rodina@example.com");
  assert.equal(pickPhotosPreviewDraft(drafts, "A", KID.runnerId)!.email, "rodina@example.com");
  assert.equal(pickPhotosPreviewDraft(drafts, "A", "99999999"), null);
  assert.equal(photosAttachmentRefs(drafts[0]!, 2026)[0]!.type, "asset");
});

test("singular and women wording", () => {
  const one = plan({ tags: [tag(JANA.runnerId, 1)] }).toSend.find(
    (d) => d.email === "jana@example.com",
  )!;
  const mail = render(one);
  assert.equal(mail.subject, "Tvoje fotka z 34. ročníku MCVV je v galerii");
  assert.match(mail.html, /V galerii je 1 fotka, na které jsi\./);
});
