import { cache } from "react";
import { getTranslations } from "next-intl/server";

import { canOpenAdmin, getAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { adminHomeHref } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/client";
import { currentRaceYear } from "@/lib/entries/year";
import { loadMyStartInfo } from "@/lib/entries/my-start";
import { getUnreadCount } from "@/lib/messages/store";
import { getSiteSettings } from "@/lib/settings/site";

import type { McvvNavbarAccount } from "./navbar-types";
import { summarizeNavbarRunner } from "./navbar-runner";
import { navbarStartWindowOpen } from "./navbar-start-window";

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
    // Letošní start (číslo a čas) jen u zveřejněné startovky a zaplaceného řádku s číslem;
    // stejný výpočet jako /startovka. Bez zveřejnění se na přihlášky nesahá.
    const [results, starts] = await Promise.all([
      prisma.result.findMany({
        where: { runnerId: user.runnerId },
        select: { year: true, time: true },
      }),
      loadMyStartInfo(current.year, [user.runnerId], current.startModel),
    ]);
    // Karta START jen od zveřejnění startovky do konce dne závodu (Praha); vyhodnocuje se
    // při každém requestu (menu závisí na session cookies, stránky jsou dynamické).
    const site = await getSiteSettings();
    const startWindowOpen = navbarStartWindowOpen({
      startlistPublished: site.startlistPublished,
      raceDate: current.raceDate,
      now: new Date(),
    });
    const start = startWindowOpen ? starts[user.runnerId] : undefined;

    account.runner = summarizeNavbarRunner(
      user.runnerId,
      results,
      start ? { year: current.year, bib: start.bib, startTime: start.startTime } : null,
    );

    return account;
  },
);
