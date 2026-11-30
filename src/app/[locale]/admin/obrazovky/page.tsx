import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Link, type Locale } from "@/i18n/routing";
import { getAccess, requireSection, screenAllows } from "@/lib/admin/access";
import type { SectionId } from "@/lib/admin/permissions";
import type { AdminNavHref, AdminNavLabel } from "@/lib/admin/sections";
import { finishStationAccess } from "@/lib/live/finish-access";
import { finishStationHref, finishStationVisible } from "@/lib/live/finish-links";
import type { StationKind } from "@/lib/live/finish-queue-core";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
}>;

const TILES: readonly {
  id: SectionId;
  /** Stanice v cíli – každá má vlastní dlaždici podle role (Cíl – stopky / Cíl – čísla). */
  station?: StationKind;
  href: AdminNavHref;
  label: AdminNavLabel;
  hint:
    | "screensStarterHint"
    | "screensPrestarterHint"
    | "screensSplitsHint"
    | "screensFinishWatchHint"
    | "screensFinishBibsHint"
    | "screensSpeakerHint"
    | "screensResultboardHint"
    | "screensPredstartHint"
    | "screensDobehHint";
}[] = [
  {
    id: "screens.starter",
    href: "/start",
    label: "starter",
    hint: "screensStarterHint",
  },
  {
    id: "screens.prestarter",
    href: "/predstarter",
    label: "prestarter",
    hint: "screensPrestarterHint",
  },
  {
    id: "screens.splits",
    href: "/mezicasy",
    label: "splits",
    hint: "screensSplitsHint",
  },
  {
    id: "screens.finish",
    station: "watch",
    href: "/cil",
    label: "finishWatch",
    hint: "screensFinishWatchHint",
  },
  {
    id: "screens.finish",
    station: "bibs",
    href: "/cil",
    label: "finishBibs",
    hint: "screensFinishBibsHint",
  },
  {
    id: "screens.speaker",
    href: "/mezicasy/speaker",
    label: "speaker",
    hint: "screensSpeakerHint",
  },
  {
    id: "screens.resultboard",
    href: "/resultboard",
    label: "resultboard",
    hint: "screensResultboardHint",
  },
  {
    id: "screens.predstart",
    href: "/predstart",
    label: "predstart",
    hint: "screensPredstartHint",
  },
  {
    id: "screens.dobeh",
    href: "/dobeh",
    label: "dobeh",
    hint: "screensDobehHint",
  },
];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Admin" });
  return { title: t("screensTitle") };
}

export default async function AdminScreensPage({ params }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("screens", "read");
  const access = await getAccess();
  const allows = await screenAllows(access);
  const finishStation = finishStationAccess(access.grants, allows("screens.finish", "read"));
  const copy = await getTranslations({ locale, namespace: "Admin" });
  const nav = await getTranslations({ locale, namespace: "AdminNav" });

  const cards = [];
  for (const tile of TILES) {
    if (
      tile.station ? finishStationVisible(finishStation, tile.station) : allows(tile.id, "read")
    ) {
      cards.push(tile);
    }
  }

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
          {copy("screensTitle")}
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-race-muted">{copy("screensIntro")}</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2" data-testid="admin-screens">
          {cards.map((card) => (
            <Link
              key={`${card.href}-${card.station ?? ""}`}
              href={card.station ? finishStationHref(card.station) : card.href}
              className="border border-race-line/55 bg-race-surface p-5 transition-colors hover:border-race-accent/50"
              data-testid={`admin-screens-tile-${card.station ? `${card.id}.${card.station}` : card.id}`}
            >
              <p className="font-display text-xl font-semibold text-foreground dark:text-white">
                {nav(card.label)} ↗
              </p>
              <p className="mt-2 text-sm leading-6 text-race-muted">{copy(card.hint)}</p>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
