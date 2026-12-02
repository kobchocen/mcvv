"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { getAccess, requireSection } from "@/lib/admin/access";
import { formString } from "@/lib/admin/parse";
import { notifyRoleChange } from "@/lib/admin/role-change-notify";
import type { RoleChange, RoleChangeMailOutcome } from "@/lib/admin/role-change-mail";
import { setUserGrants, syncLegacyRoleGrants } from "@/lib/admin/role-grants";
import { deleteEmptyUnverifiedUser } from "@/lib/admin/unverified-cleanup";
import { writeAudit } from "@/lib/audit/log";
import {
  isUserRole,
  simpleRoleChangeError,
  validateRoleChange,
  type RoleChangeError,
} from "@/lib/auth/roles";
import { isStaffRoleCode, validateGrantsChange } from "@/lib/auth/staff-roles";
import { prisma } from "@/lib/db/client";
import { hasStartCorridorRole } from "@/lib/live/prestarter-core";
import { parseCorridor } from "@/lib/live/starter-core";
import { redirect } from "@/i18n/routing";

type Outcome =
  { ok: true; change: RoleChange } | { ok: false; error: RoleChangeError | "not_found" };

/**
 * Změna role účtu (jen admin, vynuceno zde – ne jen v UI). Pojistky (poslední admin,
 * vlastní účet, ověřený e-mail) se kontrolují v transakci se zamčenými řádky adminů,
 * takže dva souběžní admini nemohou odebrat oba poslední admin účty. Každá změna
 * se zapíše do auditu. Nová role platí hned (getSession čte roli z DB).
 * Po commitu dostane uživatel e-mail o změně role (#191) přes e-mailovou frontu; chyba
 * odeslání změnu role neblokuje, jen se zobrazí adminovi (`mail` v query).
 */
export async function changeUserRole(formData: FormData): Promise<void> {
  const actor = await requireSection("users", "write");
  const locale = await getLocale();
  const userId = Number.parseInt(String(formData.get("userId") ?? ""), 10);
  const newRole = String(formData.get("role") ?? "");
  const back = String(formData.get("back") ?? "");
  const access = await getAccess();

  let outcome: Outcome = { ok: false, error: "not_found" };
  const blocked = simpleRoleChangeError({ v2: access.v2, newRole });
  if (blocked) {
    // Ve v2, nebo při prázdné / neplatné roli, nic nezapisuj.
    outcome = { ok: false, error: blocked };
  } else if (Number.isSafeInteger(userId) && userId > 0) {
    outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
      // Zamknout adminy (a cílový účet), ať je počet adminů platný až do commitu.
      await tx.$queryRaw`SELECT id FROM mcvv_user WHERE role = 'admin' OR id = ${userId} FOR UPDATE`;
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, name: true, role: true, emailVerified: true },
      });
      if (!target || !isUserRole(target.role)) {
        return { ok: false, error: "not_found" };
      }
      const adminCount = await tx.user.count({ where: { role: "admin" } });
      const check = validateRoleChange({
        actorId: actor.id,
        target: { id: target.id, role: target.role, emailVerified: Boolean(target.emailVerified) },
        newRole,
        adminCount,
      });
      if (!check.ok) {
        return { ok: false, error: check.error };
      }
      await tx.user.update({ where: { id: target.id }, data: { role: check.role } });
      await syncLegacyRoleGrants(tx, {
        userId: target.id,
        from: target.role,
        to: check.role,
        actorId: actor.id,
      });
      await writeAudit(
        {
          actor,
          action: "user.role_change",
          target: `user:${target.id}`,
          detail: { email: target.email, from: target.role, to: check.role },
        },
        tx,
      );
      return {
        ok: true,
        change: { email: target.email, name: target.name, from: target.role, to: check.role },
      };
    });
  }

  // Až po commitu: e-mail nesmí změnu role zablokovat ani vrátit (notifyRoleChange nevyhazuje).
  let mail: RoleChangeMailOutcome | null = null;
  if (outcome.ok) {
    mail = await notifyRoleChange(outcome.change, locale).catch(() => "failed" as const);
  }

  revalidatePath("/[locale]/admin/uzivatele", "page");
  const query: Record<string, string> = Object.fromEntries(
    new URLSearchParams(/^[\w%=&+.@-]*$/.test(back) ? back : ""),
  );
  delete query.saved;
  delete query.error;
  delete query.mail;
  delete query.deleted;
  if (outcome.ok) {
    query.saved = String(userId);
    if (mail) query.mail = mail;
  } else {
    query.error = outcome.error;
  }
  redirect({ href: { pathname: "/admin/uzivatele", query }, locale });
}

/**
 * Víc rolí na účet (P5): zaškrtnutá sada rolí z `STAFF_ROLES` se zapíše do `mcvv_user_role`,
 * sloupec `mcvv_user.role` dostane hlavní roli (`primaryLegacyRole`). Jen admin a jen při
 * zapnutém `permissions.v2` (při vypnutém se nic nezmění). Pojistky jako u jedné role.
 * E-mail o změně jen při změně hlavní role (šablony jsou po dnešních rolích).
 */
export async function changeUserRoles(formData: FormData): Promise<void> {
  const actor = await requireSection("users", "write");
  const locale = await getLocale();
  const userId = Number.parseInt(String(formData.get("userId") ?? ""), 10);
  const next = formData.getAll("roles").map(String);
  const query = backQuery(String(formData.get("back") ?? ""));
  const access = await getAccess();

  let outcome: Outcome = { ok: false, error: "not_found" };
  if (!access.v2) {
    outcome = { ok: false, error: "invalid_role" };
  } else if (Number.isSafeInteger(userId) && userId > 0) {
    outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
      await tx.$queryRaw`SELECT id FROM mcvv_user WHERE role = 'admin' OR id = ${userId} FOR UPDATE`;
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, name: true, role: true, emailVerified: true },
      });
      if (!target || !isUserRole(target.role)) {
        return { ok: false, error: "not_found" };
      }
      const current = (
        await tx.userRoleGrant.findMany({ where: { userId }, select: { role: true } })
      )
        .map((row) => row.role)
        .filter(isStaffRoleCode);
      const adminCount = await tx.user.count({ where: { role: "admin" } });
      const check = validateGrantsChange({
        actorId: actor.id,
        target: { id: target.id, role: target.role, emailVerified: Boolean(target.emailVerified) },
        current,
        next,
        adminCount,
      });
      if (!check.ok) {
        return { ok: false, error: check.error };
      }
      if (check.role !== target.role) {
        await tx.user.update({ where: { id: target.id }, data: { role: check.role } });
      }
      await setUserGrants(tx, { userId: target.id, grants: check.grants, actorId: actor.id });
      await writeAudit(
        {
          actor,
          action: "user.role_change",
          target: `user:${target.id}`,
          detail: {
            email: target.email,
            from: target.role,
            to: check.role,
            fromRoles: current,
            toRoles: check.grants,
          },
        },
        tx,
      );
      return {
        ok: true,
        change: { email: target.email, name: target.name, from: target.role, to: check.role },
      };
    });
  }

  let mail: RoleChangeMailOutcome | null = null;
  if (outcome.ok && outcome.change.from !== outcome.change.to) {
    mail = await notifyRoleChange(outcome.change, locale).catch(() => "failed" as const);
  }
  revalidatePath("/[locale]/admin/uzivatele", "page");
  if (outcome.ok) {
    query.saved = String(userId);
    if (mail) query.mail = mail;
  } else {
    query.error = outcome.error;
  }
  redirect({ href: { pathname: "/admin/uzivatele", query }, locale });
}

function backQuery(back: string): Record<string, string> {
  const query: Record<string, string> = Object.fromEntries(
    new URLSearchParams(/^[\w%=&+.@-]*$/.test(back) ? back : ""),
  );
  delete query.saved;
  delete query.error;
  delete query.mail;
  delete query.corridor;
  delete query.deleted;
  return query;
}

/**
 * Přiřazení startovního koridoru účtu s rolí Startér nebo Předstartér (jen admin). Prázdná
 * hodnota koridor odebere (startér pak obrazovku /start, předstartér /predstarter neotevře).
 * Změna se zapíše do auditu.
 */
export async function changeStartCorridor(formData: FormData): Promise<void> {
  const actor = await requireSection("users", "write");
  const locale = await getLocale();
  const userId = Number.parseInt(String(formData.get("userId") ?? ""), 10);
  const raw = String(formData.get("corridor") ?? "");
  const corridor = raw === "" ? null : parseCorridor(raw);
  const query = backQuery(String(formData.get("back") ?? ""));

  let ok = false;
  if (Number.isSafeInteger(userId) && userId > 0 && (raw === "" || corridor !== null)) {
    ok = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          role: true,
          startCorridor: true,
          roleGrants: { select: { role: true } },
        },
      });
      if (!target) return false;
      // Startér nebo předstartér (#379) podle sloupce role, nebo s rolí v mcvv_user_role.
      if (
        !hasStartCorridorRole(
          target.role,
          target.roleGrants.map((row) => row.role),
        )
      ) {
        return false;
      }
      if (target.startCorridor === corridor) return true;
      await tx.user.update({ where: { id: target.id }, data: { startCorridor: corridor } });
      await writeAudit(
        {
          actor,
          action: "user.start_corridor_change",
          target: `user:${target.id}`,
          detail: { email: target.email, from: target.startCorridor, to: corridor },
        },
        tx,
      );
      return true;
    });
  }

  revalidatePath("/[locale]/admin/uzivatele", "page");
  if (ok) query.corridor = String(userId);
  else query.error = "not_found";
  redirect({ href: { pathname: "/admin/uzivatele", query }, locale });
}

/**
 * Smazání prázdného neověřeného účtu z `/admin/uzivatele` (jen admin). Bez čekání
 * 48 hodin, ale účet musí být pořád jen `registrar` bez ověřeného e-mailu, bez
 * běžce a bez přihlášek, zpráv a dalších vazeb. Potvrzení z dialogu je povinné.
 */
export async function deleteUnverifiedUserAction(formData: FormData): Promise<void> {
  const actor = await requireSection("users", "write");
  const locale = await getLocale();
  const userId = Number.parseInt(String(formData.get("userId") ?? ""), 10);
  const confirmed = formString(formData, "potvrzeno") === "ano";
  const query = backQuery(String(formData.get("back") ?? ""));

  let error: "not_found" | "not_deletable" | null = null;
  if (!confirmed || !Number.isSafeInteger(userId) || userId <= 0) {
    error = confirmed ? "not_found" : "not_deletable";
  } else {
    const result = await deleteEmptyUnverifiedUser({ userId, actor });
    if (!result.ok) error = result.error;
  }

  revalidatePath("/[locale]/admin/uzivatele", "page");
  if (error) query.error = error;
  else query.deleted = "1";
  redirect({ href: { pathname: "/admin/uzivatele", query }, locale });
}
