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
  type PhotosAccount,
  type PhotosParticipant,
} from "./photos-core";

// 5. znak ID: 0–4 muž, 5–9 žena
const JANA: PhotosParticipant = { runnerId: "19905001", name: "Jana Nováková" };
const PETR: PhotosParticipant = { runnerId: "19800001", name: "Petr Svoboda" };
const KID: PhotosParticipant = { runnerId: "20150002", name: "Adam Svoboda" };
const GWO: PhotosParticipant = { runnerId: "19700003", name: "Roman Bezfotky" };
// spárovaný běžec bez jakékoli přihlášky
const NOV: PhotosParticipant = { runnerId: "20010001", name: "Jan Nový" };

const account = (
  email: string,
  runnerId: string | null,
  emailVerified: PhotosAccount["emailVerified"] = new Date("2026-11-01T10:00:00Z"),
): PhotosAccount => ({ email, runnerId, emailVerified });

const tag = (
  runnerId: string,
  photoId: number,
  authorId: string | null = null,
  locationId: string | null = null,
): PhotoTag => ({ runnerId, photoId, authorId, locationId });

// Petr s Adamem byli přihlášeni hromadně z jedné sdílené adresy (ta se do plánu nepředává).
// Petr a Jana mají spárovaný ověřený účet, Jan Nový taky a nemá žádnou přihlášku,
// Adam má účet bez ověřeného e-mailu, Roman má účet, ale žádnou fotku.
function plan(overrides: Partial<Parameters<typeof planPhotosMails>[0]> = {}) {
  return planPhotosMails({
    year: 2026,
    participants: [JANA, PETR, KID, GWO, NOV],
    accounts: [
      account("Jana@Example.com ", JANA.runnerId),
      account("petr@example.com", PETR.runnerId, true),
      account("adam@example.com", KID.runnerId, null),
      account("roman@example.com", GWO.runnerId),
      account("novy@example.com", NOV.runnerId, "2026-12-01"),
      account("bez-behu@example.com", null),
    ],
    tags: [
      tag(JANA.runnerId, 1),
      tag(JANA.runnerId, 2),
      tag(PETR.runnerId, 3),
      tag(KID.runnerId, 3),
      tag(KID.runnerId, 4),
      tag(NOV.runnerId, 5),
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

test("paired runner from a bulk registration gets a personal e-mail only to the account address", () => {
  const drafted = plan();
  assert.deepEqual(
    drafted.toSend.map((d) => d.email),
    ["jana@example.com", "novy@example.com", "petr@example.com"],
  );
  const petr = drafted.toSend.find((d) => d.email === "petr@example.com")!;
  assert.equal(petr.runner.runnerId, PETR.runnerId);
  assert.equal(petr.runner.photoId, 3);
  // Adam (nespárovaný) z téže hromadné přihlášky nedostane nic, nic nejde na adresu přihlášky.
  assert.ok(drafted.toSend.every((d) => d.runner.runnerId !== KID.runnerId));
  assert.ok(drafted.toSend.every((d) => d.email !== "rodina@example.com"));
});

test("paired runner without any registration gets the e-mail with his one photo", () => {
  const nov = plan().toSend.find((d) => d.runner.runnerId === NOV.runnerId)!;
  assert.equal(nov.email, "novy@example.com");
  assert.equal(nov.runner.photoId, 5);
  assert.equal(nov.runner.photoCount, 1);
});

test("unverified or unlinked accounts do not count as paired, no photo means no e-mail", () => {
  const drafted = plan({
    accounts: [
      account("jana@example.com", JANA.runnerId, "  "),
      account("petr@example.com", PETR.runnerId, new Date("invalid")),
      account("adam@example.com", KID.runnerId, false),
      account("roman@example.com", GWO.runnerId),
      account("novy@example.com", null),
    ],
  });
  assert.deepEqual(drafted.toSend, []);
  assert.equal(drafted.totals.unpaired, 4);
  assert.equal(drafted.totals.pairedWithoutPhoto, 1);
  assert.equal(drafted.totals.pairedWithPhoto, 0);
});

test("totals: paired with and without a photo, unpaired, participants", () => {
  const { totals } = plan();
  assert.equal(totals.participants, 5);
  assert.equal(totals.pairedWithPhoto, 3);
  assert.equal(totals.pairedWithoutPhoto, 1);
  assert.equal(totals.unpaired, 1);
  assert.equal(totals.toSend, 3);
  assert.equal(totals.skippedOptOut, 0);
  assert.equal(totals.skippedAlreadyQueued, 0);
});

test("duplicate participant rows produce one e-mail", () => {
  const drafted = plan({ participants: [JANA, JANA] });
  assert.equal(drafted.toSend.length, 1);
  assert.equal(drafted.totals.pairedWithPhoto, 1);
});

test("opt-out of the account address and already queued addresses are skipped, counted separately", () => {
  const drafted = plan({
    optOutEmails: ["JANA@example.com"],
    alreadyQueuedEmails: ["novy@example.com"],
  });
  assert.deepEqual(
    drafted.toSend.map((d) => d.email),
    ["petr@example.com"],
  );
  assert.equal(drafted.totals.skippedOptOut, 1);
  assert.equal(drafted.totals.skippedAlreadyQueued, 1);
  assert.equal(drafted.totals.toSend, 1);
  // už zařazený zůstává vzorkem pro test, odhlášený ne
  assert.deepEqual(
    drafted.eligible.map((d) => d.email),
    ["novy@example.com", "petr@example.com"],
  );
  // opt-out adresy přihlášky nic neznamená, počítá se adresa účtu
  assert.equal(plan({ optOutEmails: ["rodina@example.com"] }).toSend.length, 3);
});

test("the test year is blocked", () => {
  assert.equal(photosMailBlockReason(TEST_SHADOW_YEAR), "test_year");
  assert.equal(photosMailBlockReason(2026), null);
  assert.equal(photosMailDispatchBlocked(2026, true), true);
  const blocked = planPhotosMails({
    year: TEST_SHADOW_YEAR,
    participants: [JANA],
    accounts: [account("jana@example.com", JANA.runnerId)],
    tags: [tag(JANA.runnerId, 1)],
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
    tags: [tag(JANA.runnerId, 1, "S"), tag(JANA.runnerId, 2, "M"), tag(JANA.runnerId, 3, "V")],
    authorRank: authorRankMap(AUTHORS),
  });
  assert.equal(drafted.toSend[0]!.runner.photoId, 2);
  assert.equal(drafted.toSend[0]!.runner.photoCount, 3);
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

test("e-mail for one runner: no name, profile link, one photo inline and attached", () => {
  const drafted = plan();
  const jana = drafted.toSend.find((d) => d.email === "jana@example.com")!;
  const mail = render(jana);
  assert.equal(mail.subject, "Tvoje 2 fotky z 34. ročníku MCVV jsou v galerii");
  assert.match(mail.html, /Ahoj,/);
  assert.doesNotMatch(mail.html, /Jana/);
  assert.match(mail.html, /celkem <strong>1000<\/strong> fotek/);
  assert.match(mail.html, /V galerii jsou 2 fotky, na kterých jsi byla\./);
  // HTML: odkazy jsou pod textem, holé URL se nezobrazuje
  assert.match(
    mail.html,
    /Najdeš je ve svém <a href="https:\/\/mcvv\.org\/cs\/bezec\/19905001"[^>]*>profilu běžce<\/a>\./,
  );
  assert.match(
    mail.html,
    /Celou galerii 34\. ročníku najdeš <a href="https:\/\/mcvv\.org\/cs\/fotogalerie\?year=2026"[^>]*>ve fotogalerii<\/a>\./,
  );
  assert.deepEqual(visibleTextUrls(mail.html), []);
  // TXT: URL zůstávají
  assert.match(mail.text, /https:\/\/mcvv\.org\/cs\/bezec\/19905001/);
  assert.match(mail.text, /https:\/\/mcvv\.org\/cs\/fotogalerie\?year=2026/);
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

test("preview shows the e-mail of the given runner, otherwise the first paired runner", () => {
  const drafts = plan().eligible;
  assert.equal(pickPhotosPreviewDraft(drafts)!.email, "jana@example.com");
  assert.equal(pickPhotosPreviewDraft(drafts, PETR.runnerId)!.email, "petr@example.com");
  assert.equal(pickPhotosPreviewDraft(drafts, NOV.runnerId)!.email, "novy@example.com");
  // nespárovaný, bez fotky, neznámý i odhlášený běžec nemá e-mail k náhledu
  assert.equal(pickPhotosPreviewDraft(drafts, KID.runnerId), null);
  assert.equal(pickPhotosPreviewDraft(drafts, GWO.runnerId), null);
  assert.equal(pickPhotosPreviewDraft(drafts, "99999999"), null);
  const optedOut = plan({ optOutEmails: ["petr@example.com"] }).eligible;
  assert.equal(pickPhotosPreviewDraft(optedOut, PETR.runnerId), null);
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

/** Text viditelný v HTML (bez značek) a URL, která jsou v něm vidět. */
function visibleTextUrls(html: string): string[] {
  const text = html
    .replace(/<head>[\s\S]*?<\/head>/, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/g, " ");
  return text.match(/(?:https?:\/\/|www\.)\S+|mcvv\.org\/\S+/g) ?? [];
}

test("HTML shows no bare URL anywhere, one photo uses ji", () => {
  const one = plan({ tags: [tag(JANA.runnerId, 1)] }).toSend.find(
    (d) => d.email === "jana@example.com",
  )!;
  const mail = render(one, true);
  assert.deepEqual(visibleTextUrls(mail.html), []);
  assert.match(mail.html, /Najdeš ji ve svém <a href="[^"]+"[^>]*>profilu běžce<\/a>\./);
  assert.match(mail.html, /mcvv\.org<\/a>/); // tlačítko s názvem webu, ne holá URL s cestou
});

test("footer has only the one-click unsubscribe, no contact form, in HTML and TXT", () => {
  const jana = plan().toSend.find((d) => d.email === "jana@example.com")!;
  const mail = render(jana);
  assert.match(
    mail.html,
    /Tento e-mail ti přišel, protože ses zúčastnil\/a 34\. ročníku Malé ceny Velké Verandy\. Pokud už od nás nechceš dostávat e-maily, <a href="https:\/\/mcvv\.org\/cs\/newsletter\/odhlasit\?token=abc"[^>]*>odhlas se jedním kliknutím<\/a>\./,
  );
  assert.doesNotMatch(mail.html, /kontakt/i);
  assert.doesNotMatch(mail.text, /kontakt/i);
  assert.match(
    mail.text,
    /Odhlásit e-maily jedním kliknutím: https:\/\/mcvv\.org\/cs\/newsletter\/odhlasit\?token=abc/,
  );
});
