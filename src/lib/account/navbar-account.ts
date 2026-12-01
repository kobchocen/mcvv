import { cache } from "react";
import { getTranslations } from "next-intl/server";

import { canOpenAdmin, getAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { adminHomeHref } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/client";
import { currentRaceYear } from "@/lib/entries/year";
import { getUnreadCount } from "@/lib/messages/store";
import { startTimeForBib } from "@/lib/race/start-time";

import type { McvvNavbarAccount } from "./navbar-types";
import { summarizeNavbarRunner } from "./navbar-runner";

/** Data účtu pro `McvvNavbar` (jednou za request). */
export const loadNavbarAccount = cache(
  async function loadNavbarAccount(): Promise<McvvNavbarAccount | null> {
    const session = await getSession();
    if (!session) {
      return null;
    }

    const [messages, access, user] = await Promise.all([
      getUnreadCount(),
      getAccess(),
      prisma.user.findUnique({
        where: { id: session.id },
        select: { avatarUrl: true, runnerId: true, requestedRunnerId: true },
      }),
    ]);

    const starter =
      session.role === "starter"
        ? { href: "/start" as const, label: (await getTranslations("Starter"))("navLink") }
        : session.role === "prestarter"
          ? {
              href: "/predstarter" as const,
              label: (await getTranslations("Prestarter"))("navLink"),
            }
          : null;

    const account: McvvNavbarAccount = {
      name: session.name,
      email: session.email,
      staff: canOpenAdmin(access),
      adminHref: adminHomeHref(),
      starter,
      messages,
      avatarUrl: user?.avatarUrl ?? null,
      pendingRunnerClaim: !user?.runnerId && Boolean(user?.requestedRunnerId),
    };

    if (!user?.runnerId) {
      return account;
    }

    const current = await currentRaceYear();
    const [results, start] = await Promise.all([
      prisma.result.findMany({
        where: { runnerId: user.runnerId },
        select: { year: true, time: true },
      }),
      prisma.startEntry.findUnique({
        where: { year_runnerId: { year: current.year, runnerId: user.runnerId } },
        select: { bib: true },
      }),
    ]);

    account.runner = summarizeNavbarRunner(
      user.runnerId,
      results,
      start ? { bib: start.bib, startTime: startTimeForBib(current.startModel, start.bib) } : null,
    );

    return account;
  },
);
