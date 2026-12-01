/**
 * Úklid prázdných neověřených účtů (překlep v e-mailu při registraci): automaticky
 * po 48 hodinách z cronu připomínek a ručně v `/admin/uzivatele`. Maže se jen účet,
 * který nemůže mít žádná data, která by se neměla ztratit.
 */
import type { Prisma, PrismaClient } from "@prisma/client";

import { normalizeEmail } from "@/lib/account/runner-link-core";
import { systemAuditMeta, writeAudit, type AuditActor } from "@/lib/audit/log";
import { prisma } from "@/lib/db/client";

export const UNVERIFIED_ACCOUNT_TTL_HOURS = 48;
export const UNVERIFIED_CLEANUP_ACTION = "user.unverified_cleanup" as const;
export const UNVERIFIED_DELETED_ACTION = "user.unverified_deleted" as const;

/** Aktér auditu za plánovaný job (bez účtu) – stejný tvar jako ostatní crony. */
const SYSTEM_CLEANUP_ACTOR = {
  actorUserId: null,
  actorEmail: "system@mcvv",
  actorRole: "system",
} as const;

type Db = PrismaClient | Prisma.TransactionClient;

export type UnverifiedUserSnapshot = {
  id: number;
  email: string;
  name: string;
  role: string;
  emailVerified: Date | string | null;
  runnerId: string | null;
  requestedRunnerId: string | null;
  createdAt: Date;
};

/**
 * Počty vazeb, které by se smazáním účtu ztratily nebo osiřely. Tokeny, piny
 * a skrytí v rychlé nabídce padají kaskádou a prázdný účet neruší.
 */
export type UnverifiedRelationCounts = {
  roleGrants: number;
  messageThreads: number;
  messages: number;
  newsletters: number;
  registrations: number;
  splitEntries: number;
  startChecks: number;
  startCheckEntries: number;
  finishPunches: number;
  finishBibs: number;
  salesCreated: number;
  salesPaid: number;
  ingestTokens: number;
  roleGrantsCreated: number;
  roleSectionsUpdated: number;
};

/** Sloupce bez formálního FK na `User`, které by po smazání ostaly s osiřelým id. */
export const UNVERIFIED_SIDE_USER_COLUMNS = [
  { table: "mcvv_user_role", column: "created_by", countKey: "roleGrantsCreated" },
  { table: "mcvv_role_section", column: "updated_by", countKey: "roleSectionsUpdated" },
  { table: "mcvv_split_entry", column: "user_id", countKey: "splitEntries" },
  { table: "mcvv_start_check", column: "user_id", countKey: "startChecks" },
  { table: "mcvv_start_check_entry", column: "user_id", countKey: "startCheckEntries" },
  { table: "mcvv_finish_punch", column: "user_id", countKey: "finishPunches" },
  { table: "mcvv_finish_bib", column: "user_id", countKey: "finishBibs" },
  { table: "mcvv_sale", column: "vytvoril_id", countKey: "salesCreated" },
  { table: "mcvv_sale", column: "zaplatil_zapsal_id", countKey: "salesPaid" },
  { table: "mcvv_ingest_token", column: "created_by", countKey: "ingestTokens" },
] as const;

export function emptyUnverifiedRelationCounts(): UnverifiedRelationCounts {
  return {
    roleGrants: 0,
    messageThreads: 0,
    messages: 0,
    newsletters: 0,
    registrations: 0,
    splitEntries: 0,
    startChecks: 0,
    startCheckEntries: 0,
    finishPunches: 0,
    finishBibs: 0,
    salesCreated: 0,
    salesPaid: 0,
    ingestTokens: 0,
    roleGrantsCreated: 0,
    roleSectionsUpdated: 0,
  };
}

export function unverifiedCutoff(now: Date, ttlHours = UNVERIFIED_ACCOUNT_TTL_HOURS): Date {
  return new Date(now.getTime() - ttlHours * 60 * 60 * 1000);
}

/** Základní Prisma filtr prázdného neověřeného účtu (bez e-mailových přihlášek a volných user_id). */
export function emptyUnverifiedWhere(options: {
  now: Date;
  requireTtl: boolean;
}): Prisma.UserWhereInput {
  return {
    emailVerified: null,
    role: "registrar",
    runnerId: null,
    requestedRunnerId: null,
    ...(options.requireTtl ? { createdAt: { lte: unverifiedCutoff(options.now) } } : {}),
    roleGrants: { none: {} },
    messageThreads: { none: {} },
    messages: { none: {} },
    newsletters: { none: {} },
  };
}

export function unverifiedAccountBlockers(
  user: UnverifiedUserSnapshot,
  counts: UnverifiedRelationCounts,
  options: { now: Date; requireTtl: boolean },
): string[] {
  const blockers: string[] = [];
  if (user.emailVerified) blockers.push("email_verified");
  if (user.role !== "registrar") blockers.push("staff_role");
  if (user.runnerId) blockers.push("runner_linked");
  if (user.requestedRunnerId) blockers.push("runner_requested");
  if (options.requireTtl && user.createdAt > unverifiedCutoff(options.now)) {
    blockers.push("too_recent");
  }
  for (const [key, value] of Object.entries(counts) as [keyof UnverifiedRelationCounts, number][]) {
    if (value > 0) blockers.push(key);
  }
  return blockers;
}

export function isDeletableUnverifiedUser(
  user: UnverifiedUserSnapshot,
  counts: UnverifiedRelationCounts,
  options: { now: Date; requireTtl: boolean },
): boolean {
  return unverifiedAccountBlockers(user, counts, options).length === 0;
}

const USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  emailVerified: true,
  runnerId: true,
  requestedRunnerId: true,
  createdAt: true,
} as const;

async function relationCountsFor(
  db: Db,
  user: UnverifiedUserSnapshot,
): Promise<UnverifiedRelationCounts> {
  const emails = [...new Set([user.email.trim(), normalizeEmail(user.email)].filter(Boolean))];
  const [
    roleGrants,
    messageThreads,
    messages,
    newsletters,
    registrations,
    splitEntries,
    startChecks,
    startCheckEntries,
    finishPunches,
    finishBibs,
    salesCreated,
    salesPaid,
    ingestTokens,
    roleGrantsCreated,
    roleSectionsUpdated,
  ] = await Promise.all([
    db.userRoleGrant.count({ where: { userId: user.id } }),
    db.messageThread.count({ where: { userId: user.id } }),
    db.message.count({ where: { authorUserId: user.id } }),
    db.newsletterCampaign.count({ where: { createdById: user.id } }),
    emails.length
      ? db.registration.count({ where: { email: { in: emails } } })
      : Promise.resolve(0),
    db.splitEntry.count({ where: { userId: user.id } }),
    db.startCheck.count({ where: { userId: user.id } }),
    db.startCheckEntry.count({ where: { userId: user.id } }),
    db.finishPunch.count({ where: { userId: user.id } }),
    db.finishBib.count({ where: { userId: user.id } }),
    db.sale.count({ where: { createdById: user.id } }),
    db.sale.count({ where: { paidById: user.id } }),
    db.ingestToken.count({ where: { createdBy: user.id } }),
    db.userRoleGrant.count({ where: { createdBy: user.id } }),
    db.roleSection.count({ where: { updatedBy: user.id } }),
  ]);
  return {
    roleGrants,
    messageThreads,
    messages,
    newsletters,
    registrations,
    splitEntries,
    startChecks,
    startCheckEntries,
    finishPunches,
    finishBibs,
    salesCreated,
    salesPaid,
    ingestTokens,
    roleGrantsCreated,
    roleSectionsUpdated,
  };
}

async function lockAndLoad(db: Db, userId: number): Promise<UnverifiedUserSnapshot | null> {
  await db.$queryRaw`SELECT id FROM mcvv_user WHERE id = ${userId} FOR UPDATE`;
  return db.user.findUnique({ where: { id: userId }, select: USER_SELECT });
}

async function deleteIfEligible(
  db: Db,
  userId: number,
  options: { now: Date; requireTtl: boolean },
): Promise<UnverifiedUserSnapshot | null> {
  const user = await lockAndLoad(db, userId);
  if (!user) return null;
  const counts = await relationCountsFor(db, user);
  if (!isDeletableUnverifiedUser(user, counts, options)) return null;
  // Tokeny mají onDelete: Cascade; mažeme je explicitně, ať je úklid čitelný i v transakci.
  await db.emailVerificationToken.deleteMany({ where: { userId: user.id } });
  await db.user.delete({ where: { id: user.id } });
  return user;
}

/**
 * Smaže prázdné neověřené účty starší než 48 hodin. Vrací počet a e-maily smazaných
 * účtů; když se něco smazalo, zapíše jeden auditní záznam za běh cronu.
 */
export async function cleanupExpiredUnverifiedUsers(options?: {
  now?: Date;
  db?: PrismaClient;
}): Promise<{ deleted: number; emails: string[] }> {
  const now = options?.now ?? new Date();
  const db = options?.db ?? prisma;
  const candidates = await db.user.findMany({
    where: emptyUnverifiedWhere({ now, requireTtl: true }),
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: USER_SELECT,
  });

  const deleted: UnverifiedUserSnapshot[] = [];
  for (const candidate of candidates) {
    const removed = await db.$transaction((tx) =>
      deleteIfEligible(tx, candidate.id, { now, requireTtl: true }),
    );
    if (removed) deleted.push(removed);
  }

  if (deleted.length > 0) {
    await db.auditLog.create({
      data: {
        ...SYSTEM_CLEANUP_ACTOR,
        action: UNVERIFIED_CLEANUP_ACTION,
        target: "users",
        detail: {
          count: deleted.length,
          emails: deleted.map((user) => user.email),
          ids: deleted.map((user) => user.id),
        },
        meta: systemAuditMeta("unverified-cleanup", UNVERIFIED_CLEANUP_ACTION, "users"),
      },
    });
  }

  return { deleted: deleted.length, emails: deleted.map((user) => user.email) };
}

/**
 * Ruční smazání jednoho prázdného neověřeného účtu (bez čekání 48 hodin).
 * Oprávnění kontroluje volající server action.
 */
export async function deleteEmptyUnverifiedUser(options: {
  userId: number;
  actor: AuditActor;
  now?: Date;
  db?: PrismaClient;
}): Promise<{ ok: true; email: string } | { ok: false; error: "not_found" | "not_deletable" }> {
  const now = options.now ?? new Date();
  const db = options.db ?? prisma;
  if (!Number.isSafeInteger(options.userId) || options.userId <= 0) {
    return { ok: false, error: "not_found" };
  }
  if (options.actor.id === options.userId) {
    return { ok: false, error: "not_deletable" };
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({
      where: { id: options.userId },
      select: { id: true },
    });
    if (!existing) return { ok: false as const, error: "not_found" as const };
    const removed = await deleteIfEligible(tx, options.userId, { now, requireTtl: false });
    if (!removed) return { ok: false as const, error: "not_deletable" as const };
    await writeAudit(
      {
        actor: options.actor,
        action: UNVERIFIED_DELETED_ACTION,
        target: `user:${removed.id}`,
        detail: { email: removed.email, name: removed.name, id: removed.id },
      },
      tx,
    );
    return { ok: true as const, email: removed.email };
  });
}
