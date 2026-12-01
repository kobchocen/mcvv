"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { requireSection } from "@/lib/admin/access";
import { formString } from "@/lib/admin/parse";
import { applyAutoPairFromDb } from "@/lib/account/runner-link";
import {
  isRunnerId,
  validateApproveClaim,
  validateManualAssign,
} from "@/lib/account/runner-link-core";
import { writeAudit } from "@/lib/audit/log";
import { prisma } from "@/lib/db/client";
import { redirect } from "@/i18n/routing";

const PATHNAME = "/admin/uzivatele/propojeni" as const;
const USERS_LIST = "/admin/uzivatele" as const;
type FinishPath = typeof PATHNAME | typeof USERS_LIST;

function backQuery(formData: FormData): Record<string, string> {
  const raw = String(formData.get("back") ?? "");
  return Object.fromEntries(new URLSearchParams(/^[\w%=&+.@-]*$/.test(raw) ? raw : ""));
}

function returnPath(formData: FormData): FinishPath {
  return formData.get("returnTo") === "users" ? USERS_LIST : PATHNAME;
}

async function finish(
  query: Record<string, string>,
  pathname: FinishPath = PATHNAME,
): Promise<void> {
  revalidatePath("/[locale]/admin/uzivatele", "layout");
  revalidatePath("/[locale]/admin/prihlasky", "page");
  revalidatePath("/[locale]/prihlasky", "page");
  revalidatePath("/[locale]/ucet", "page");
  const locale = await getLocale();
  redirect({ href: { pathname, query }, locale });
}

export async function approveRunnerClaimAction(formData: FormData): Promise<void> {
  const actor = await requireSection("users", "write");
  const userId = Number.parseInt(String(formData.get("userId") ?? ""), 10);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return finish({ error: "not_found" });
  }
  const result = await prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, runnerId: true, requestedRunnerId: true },
    });
    if (!target?.requestedRunnerId) return { ok: false as const, error: "no_request" };
    const runner = await tx.runner.findUnique({
      where: { id: target.requestedRunnerId },
      select: { id: true },
    });
    const taken = await tx.user.findUnique({
      where: { runnerId: target.requestedRunnerId },
      select: { id: true },
    });
    const check = validateApproveClaim({
      user: target,
      runnerExists: !!runner,
      takenByOther: taken != null && taken.id !== target.id,
    });
    if (!check.ok) return check;
    await tx.user.update({
      where: { id: target.id },
      data: {
        runnerId: check.runnerId,
        requestedRunnerId: null,
        runnerClaimRequestedAt: null,
        runnerClaimNote: null,
      },
    });
    await writeAudit(
      {
        actor,
        action: "user.runner_link_approved",
        target: `user:${target.id}`,
        detail: { email: target.email, runnerId: check.runnerId },
      },
      tx,
    );
    return { ok: true as const, runnerId: check.runnerId };
  });
  if (!result.ok) return finish({ error: result.error });
  return finish({ approved: String(userId) });
}

export async function rejectRunnerClaimAction(formData: FormData): Promise<void> {
  const actor = await requireSection("users", "write");
  const userId = Number.parseInt(String(formData.get("userId") ?? ""), 10);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return finish({ error: "not_found" });
  }
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, requestedRunnerId: true },
  });
  if (!target) return finish({ error: "not_found" });
  if (!target.requestedRunnerId) return finish({ rejected: String(userId) });
  await prisma.user.update({
    where: { id: target.id },
    data: {
      requestedRunnerId: null,
      runnerClaimRequestedAt: null,
      runnerClaimNote: null,
    },
  });
  await writeAudit({
    actor,
    action: "user.runner_link_rejected",
    target: `user:${target.id}`,
    detail: { email: target.email, runnerId: target.requestedRunnerId },
  });
  return finish({ rejected: String(userId) });
}

export async function assignUserRunnerAction(formData: FormData): Promise<void> {
  const actor = await requireSection("users", "write");
  const query = backQuery(formData);
  const userId = Number.parseInt(String(formData.get("userId") ?? ""), 10);
  const runnerId = formString(formData, "runnerId").trim();
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return finish({ ...query, error: "not_found" }, returnPath(formData));
  }
  const result = await prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, runnerId: true },
    });
    const runner = isRunnerId(runnerId)
      ? await tx.runner.findUnique({ where: { id: runnerId }, select: { id: true } })
      : null;
    const taken = isRunnerId(runnerId)
      ? await tx.user.findUnique({ where: { runnerId }, select: { id: true } })
      : null;
    const check = validateManualAssign({
      user: target,
      runnerId,
      runnerExists: !!runner,
      takenByUserId: taken?.id ?? null,
    });
    if (!check.ok) return check;
    await tx.user.update({
      where: { id: userId },
      data: {
        runnerId: check.runnerId,
        requestedRunnerId: null,
        runnerClaimRequestedAt: null,
        runnerClaimNote: null,
      },
    });
    await writeAudit(
      {
        actor,
        action: "user.runner_link_set",
        target: `user:${userId}`,
        detail: { email: target!.email, runnerId: check.runnerId, from: target!.runnerId },
      },
      tx,
    );
    return { ok: true as const };
  });
  if (!result.ok) return finish({ ...query, error: result.error }, returnPath(formData));
  return finish({ ...query, assigned: String(userId) }, returnPath(formData));
}

export async function clearUserRunnerAction(formData: FormData): Promise<void> {
  const actor = await requireSection("users", "write");
  const query = backQuery(formData);
  const userId = Number.parseInt(String(formData.get("userId") ?? ""), 10);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return finish({ ...query, error: "not_found" }, returnPath(formData));
  }
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, runnerId: true },
  });
  if (!target) return finish({ ...query, error: "not_found" }, returnPath(formData));
  if (target.runnerId) {
    await prisma.user.update({
      where: { id: target.id },
      data: { runnerId: null },
    });
    await writeAudit({
      actor,
      action: "user.runner_link_cleared",
      target: `user:${target.id}`,
      detail: { email: target.email, runnerId: target.runnerId, by: "admin" },
    });
  }
  return finish({ ...query, cleared: String(userId) }, returnPath(formData));
}

export async function applyAutoPairAction(formData: FormData): Promise<void> {
  const actor = await requireSection("users", "write");
  if (formData.get("confirm") !== "1") {
    return finish({ error: "confirm" });
  }
  const result = await applyAutoPairFromDb();
  await writeAudit({
    actor,
    action: "user.runner_auto_paired",
    target: "user:auto-pair",
    detail: { count: result.count, matches: result.matches },
  });
  return finish({ auto: String(result.count) });
}
