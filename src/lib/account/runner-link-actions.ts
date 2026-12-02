"use server";

import { revalidatePath } from "next/cache";

import { formString } from "@/lib/admin/parse";
import { writeAudit } from "@/lib/audit/log";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { runnerExists, userIdLinkedToRunner } from "@/lib/account/runner-link";
import { validateClaimRequest, type ClaimRequestError } from "@/lib/account/runner-link-core";

export type RunnerLinkActionResult =
  { ok: true } | { ok: false; error: ClaimRequestError | "failed" };

async function revalidateAccountPages() {
  revalidatePath("/[locale]/prihlasky", "page");
  revalidatePath("/[locale]/ucet", "page");
  revalidatePath("/[locale]/admin/uzivatele", "layout");
}

export async function requestRunnerLink(formData: FormData): Promise<RunnerLinkActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "unauthenticated" };
  const runnerId = formString(formData, "runnerId");
  const note = formString(formData, "note") || "";
  const account = await prisma.user.findUnique({
    where: { id: session.id },
    select: { runnerId: true, requestedRunnerId: true },
  });
  const [exists, takenBy] = await Promise.all([
    runnerExists(runnerId),
    userIdLinkedToRunner(runnerId),
  ]);
  const check = validateClaimRequest({
    user: account,
    runnerId,
    runnerExists: exists,
    taken: takenBy != null,
    note,
  });
  if (!check.ok) return check;
  await prisma.user.update({
    where: { id: session.id },
    data: {
      requestedRunnerId: check.runnerId,
      runnerClaimRequestedAt: new Date(),
      runnerClaimNote: check.note,
    },
  });
  await writeAudit({
    actor: session,
    action: "user.runner_claimed",
    target: `user:${session.id}`,
    detail: { runnerId: check.runnerId },
  });
  await revalidateAccountPages();
  return { ok: true };
}

export async function cancelRunnerLinkRequest(): Promise<RunnerLinkActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "unauthenticated" };
  const account = await prisma.user.findUnique({
    where: { id: session.id },
    select: { requestedRunnerId: true },
  });
  if (!account?.requestedRunnerId) return { ok: true };
  await prisma.user.update({
    where: { id: session.id },
    data: {
      requestedRunnerId: null,
      runnerClaimRequestedAt: null,
      runnerClaimNote: null,
    },
  });
  await writeAudit({
    actor: session,
    action: "user.runner_claim_cancelled",
    target: `user:${session.id}`,
    detail: { runnerId: account.requestedRunnerId },
  });
  await revalidateAccountPages();
  return { ok: true };
}

export async function unlinkRunner(): Promise<RunnerLinkActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "unauthenticated" };
  const account = await prisma.user.findUnique({
    where: { id: session.id },
    select: { runnerId: true },
  });
  if (!account?.runnerId) return { ok: true };
  await prisma.user.update({
    where: { id: session.id },
    data: { runnerId: null },
  });
  await writeAudit({
    actor: session,
    action: "user.runner_link_cleared",
    target: `user:${session.id}`,
    detail: { runnerId: account.runnerId, by: "self" },
  });
  await revalidateAccountPages();
  return { ok: true };
}
