"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { requireSection } from "@/lib/admin/access";
import { redirect } from "@/i18n/routing";

import { endTestRun } from "./test-run";

async function back(query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  for (const path of [
    "/[locale]/admin/den-zavodu",
    "/[locale]/admin/den-zavodu/zive",
    "/[locale]/admin/den-zavodu/zive/casy",
    "/[locale]/admin/den-zavodu/start",
    "/[locale]/mezicasy",
  ]) {
    revalidatePath(path, "page");
  }
  redirect({ href: { pathname: "/admin/den-zavodu/zive", query }, locale });
  throw new Error("unreachable");
}

/** „Ukončit test“: ukončí a automaticky uklidí (Q71), bez dalšího potvrzení. */
export async function endTestRunAction(): Promise<void> {
  const session = await requireSection("raceControl.testRun", "write");
  const result = await endTestRun("manual", session);
  await back(result ? { test: "ended" } : { testError: "notActive" });
}
