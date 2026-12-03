"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { getLocale } from "next-intl/server";

import { requireSection } from "@/lib/admin/access";
import { formInt, formString } from "@/lib/admin/parse";
import { diffFields } from "@/lib/audit/diff";
import { writeAudit } from "@/lib/audit/log";
import { lineChanges, startLineTarget, startListTarget } from "@/lib/audit/startlist";
import { prisma } from "@/lib/db/client";
import { HOME_COUNTS_TAG } from "@/lib/home/summary-core";
import { outsideCategory } from "@/lib/race/startlist-check";
import { startListProposalLock } from "@/lib/race/startlist-proposal-lock";
import { generateStartList } from "@/lib/race/startlist-generator";
import {
  buildGeneratorInput,
  inputFingerprint,
  loadAdminStartRows,
  loadStartSettings,
} from "@/lib/race/startlist-load";
import { confirmStartlistDraw, getSiteSettings, publishStartlist } from "@/lib/settings/site";
import { redirect } from "@/i18n/routing";

const MAX_BIB = 9999;

function revalidateStartList() {
  revalidatePath("/[locale]/admin/startovka", "page");
  revalidatePath("/[locale]/startovka", "page");
  revalidatePath("/[locale]", "page");
  revalidateTag(HOME_COUNTS_TAG, "max");
}

async function back(year: number, query: Record<string, string> = {}): Promise<never> {
  const locale = await getLocale();
  redirect({
    href: { pathname: "/admin/startovka", query: { rok: String(year), ...query } },
    locale,
  });
  throw new Error("unreachable");
}

function yearOf(data: FormData): number | null {
  const year = formInt(data, "year");
  return year && year >= 2000 && year <= 2100 ? year : null;
}

/** Zámky řádků před změnou (chybějící meta = odemčeno) pro audit. */
async function locksOf(year: number, runnerIds: string[]): Promise<Map<string, boolean>> {
  const rows = await prisma.startLineMeta.findMany({
    where: { year, runnerId: { in: runnerIds } },
    select: { runnerId: true, locked: true },
  });
  return new Map(rows.map((row) => [row.runnerId, row.locked]));
}

async function setLock(year: number, runnerIds: string[], locked: boolean) {
  for (const runnerId of runnerIds) {
    await prisma.startLineMeta.upsert({
      where: { year_runnerId: { year, runnerId } },
      update: { locked },
      create: { year, runnerId, locked },
    });
  }
}

/**
 * Ruční přidělení / změna / odebrání čísla (#116). Duplicita se neuloží. Číslo mimo okno
 * kategorie se uloží bez potvrzení (kategorie není dogma, všichni běží stejnou trať) – admin
 * dostane jen informaci. Ručně změněné číslo se zamkne (generátor ho nemění).
 */
export async function setStartBib(formData: FormData): Promise<void> {
  const session = await requireSection("startlist.list", "write");
  const year = yearOf(formData);
  const runnerId = formString(formData, "runnerId");
  if (!year || !runnerId) {
    return;
  }
  const raw = formString(formData, "bib");
  const bib = raw === "" ? 0 : Number.parseInt(raw, 10);
  if (!Number.isInteger(bib) || bib < 0 || bib > MAX_BIB) {
    await back(year, { chyba: "bib", bezec: runnerId });
  }
  const line = await prisma.registrationLine.findUnique({
    where: { year_runnerId: { year, runnerId } },
    select: { bib: true, categoryId: true, registrationId: true },
  });
  if (!line) {
    await back(year);
  }
  const value = bib === 0 ? null : bib;
  if (value != null) {
    const holder = await prisma.registrationLine.findFirst({
      where: { year, bib: value, runnerId: { not: runnerId } },
      select: { runnerId: true },
    });
    if (holder) {
      await back(year, {
        chyba: "duplicate",
        bezec: runnerId,
        cislo: String(value),
        drzi: holder.runnerId,
      });
    }
  }
  const lockedBefore = (await locksOf(year, [runnerId])).get(runnerId) ?? false;
  await prisma.registrationLine.update({
    where: { year_runnerId: { year, runnerId } },
    data: { bib: value },
  });
  await setLock(year, [runnerId], true);
  const changes = diffFields(
    { bib: line!.bib, locked: lockedBefore },
    { bib: value, locked: true },
  );
  if (Object.keys(changes).length > 0) {
    await writeAudit({
      actor: session,
      action: "startlist.bib_set",
      target: startLineTarget(year, runnerId),
      detail: { year, runnerId, registrationId: line!.registrationId, changes },
    });
  }
  revalidateStartList();
  const [settings, special] =
    value != null
      ? await Promise.all([
          loadStartSettings(year),
          prisma.specialStart.findUnique({
            where: { year_runnerId: { year, runnerId } },
            select: { kind: true },
          }),
        ])
      : [null, null];
  const outside =
    settings != null &&
    outsideCategory(settings.model, settings.ranges, settings.champions, {
      categoryId: line!.categoryId,
      bib: value,
      specialKind: special?.kind ?? null,
    });
  await back(year, { ok: "bib", bezec: runnerId, ...(outside ? { mimo: "1" } : {}) });
}

/** Prohození dvou čísel (druhé může být volné = přesun). Obě čísla se zamknou. */
export async function swapStartBibs(formData: FormData): Promise<void> {
  const session = await requireSection("startlist.list", "write");
  const year = yearOf(formData);
  const a = formInt(formData, "bibA");
  const b = formInt(formData, "bibB");
  if (!year) {
    return;
  }
  if (!a || !b || a === b || a > MAX_BIB || b > MAX_BIB) {
    await back(year, { chyba: "swap" });
  }
  const [holdersA, holdersB] = await Promise.all([
    prisma.registrationLine.findMany({ where: { year, bib: a! }, select: { runnerId: true } }),
    prisma.registrationLine.findMany({ where: { year, bib: b! }, select: { runnerId: true } }),
  ]);
  if (holdersA.length !== 1 || holdersB.length > 1) {
    await back(year, { chyba: holdersA.length === 0 ? "swapEmpty" : "swapDuplicate" });
  }
  const runnerA = holdersA[0].runnerId;
  const runnerB = holdersB[0]?.runnerId ?? null;
  const swapped = runnerB ? [runnerA, runnerB] : [runnerA];
  const locksBefore = await locksOf(year!, swapped);
  await prisma.$transaction([
    prisma.registrationLine.update({
      where: { year_runnerId: { year: year!, runnerId: runnerA } },
      data: { bib: b },
    }),
    ...(runnerB
      ? [
          prisma.registrationLine.update({
            where: { year_runnerId: { year: year!, runnerId: runnerB } },
            data: { bib: a },
          }),
        ]
      : []),
  ]);
  await setLock(year!, swapped, true);
  const before = { [runnerA]: { bib: a, locked: locksBefore.get(runnerA) ?? false } };
  const after = { [runnerA]: { bib: b, locked: true } };
  if (runnerB) {
    Object.assign(before, { [runnerB]: { bib: b, locked: locksBefore.get(runnerB) ?? false } });
    Object.assign(after, { [runnerB]: { bib: a, locked: true } });
  }
  await writeAudit({
    actor: session,
    action: "startlist.bibs_swapped",
    target: startLineTarget(year!, runnerA),
    detail: { year: year!, bibs: [a!, b!], runners: swapped, changes: lineChanges(before, after) },
  });
  revalidateStartList();
  await back(year!, { ok: "swap" });
}

export async function toggleStartLock(formData: FormData): Promise<void> {
  const session = await requireSection("startlist.list", "write");
  const year = yearOf(formData);
  const runnerId = formString(formData, "runnerId");
  if (!year || !runnerId) {
    return;
  }
  const locked = formString(formData, "locked") === "1";
  const lockedBefore = (await locksOf(year, [runnerId])).get(runnerId) ?? false;
  await setLock(year, [runnerId], locked);
  if (lockedBefore !== locked) {
    await writeAudit({
      actor: session,
      action: "startlist.lock_changed",
      target: startLineTarget(year, runnerId),
      detail: { year, runnerId, changes: diffFields({ locked: lockedBefore }, { locked }) },
    });
  }
  revalidateStartList();
  await back(year, { ok: "lock", bezec: runnerId });
}

/**
 * Uložení nalosování = uložení návrhu „Navrhnout startovku“ (#115). Návrh se přepočítá na
 * serveru a uloží jen nad stejnými daty, jaká byla v náhledu (otisk) – ochrana proti dvojímu
 * odeslání i souběhu. Čísla se propíšou do admin tabulky, startovka na webu ale zůstane
 * skrytá, dokud ji admin samostatně nezveřejní. Po uložení je hromadný návrh zakázaný
 * i na serveru (`startListProposalLock`), ruční úpravy řádků zůstávají povolené.
 */
export async function applyStartListProposal(formData: FormData): Promise<void> {
  const session = await requireSection("startlist.list", "write");
  const year = yearOf(formData);
  if (!year) {
    return;
  }
  const lock = startListProposalLock(await getSiteSettings(), year);
  if (lock.locked) {
    await back(year, { chyba: lock.reason });
  }
  const [settings, rows] = await Promise.all([loadStartSettings(year), loadAdminStartRows(year)]);
  const input = await buildGeneratorInput(year, settings, rows);
  if (inputFingerprint(input) !== formString(formData, "fingerprint")) {
    await back(year, { chyba: "stale" });
  }
  const proposal = generateStartList(input);
  if (proposal.blocking) {
    await back(year, { navrh: "1", chyba: "blocking" });
  }
  const changes = proposal.lines.filter((line) => line.bib !== line.previousBib);
  await prisma.$transaction([
    // Nejdřív uvolnit měněná čísla, ať nevznikne ani dočasná duplicita.
    ...changes.map((line) =>
      prisma.registrationLine.update({
        where: { year_runnerId: { year, runnerId: line.runnerId } },
        data: { bib: null },
      }),
    ),
    ...changes
      .filter((line) => line.bib != null)
      .map((line) =>
        prisma.registrationLine.update({
          where: { year_runnerId: { year, runnerId: line.runnerId } },
          data: { bib: line.bib },
        }),
      ),
  ]);
  if (changes.length > 0) {
    await writeAudit({
      actor: session,
      action: "startlist.proposal_applied",
      target: startListTarget(year),
      detail: {
        year,
        count: changes.length,
        changes: lineChanges(
          Object.fromEntries(changes.map((line) => [line.runnerId, { bib: line.previousBib }])),
          Object.fromEntries(changes.map((line) => [line.runnerId, { bib: line.bib }])),
        ),
      },
    });
  }
  await confirmStartlistDraw(year);
  await writeAudit({
    actor: session,
    action: "startlist.draw_confirmed",
    target: startListTarget(year),
    detail: { year, changed: changes.length, published: false },
  });
  revalidateStartList();
  await back(year, { ok: "applied", n: String(changes.length) });
}

/** Samostatné zveřejnění startovky na webu (až po kontrole uloženého nalosování). */
export async function publishStartList(formData: FormData): Promise<void> {
  const session = await requireSection("startlist.list", "write");
  const year = yearOf(formData);
  if (!year) {
    return;
  }
  const site = await getSiteSettings();
  if (site.startlistPublished) {
    await back(year, { ok: "published" });
  }
  await publishStartlist();
  await writeAudit({
    actor: session,
    action: "startlist.published",
    target: startListTarget(year),
    detail: { year },
  });
  revalidateStartList();
  await back(year, { ok: "published" });
}
