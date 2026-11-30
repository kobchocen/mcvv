import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvAdminEditionForm } from "@/components/organisms/mcvv-admin-edition-form";
import { McvvAdminEditionSlots } from "@/components/organisms/mcvv-admin-edition-slots";
import { McvvAdminStartModelFields } from "@/components/organisms/mcvv-admin-start-model-fields";
import { startModelCopy } from "@/components/organisms/mcvv-admin-start-model-copy";
import { prisma } from "@/lib/db/client";
import { loadStartSettings } from "@/lib/race/startlist-load";
import { startModelFromEdition } from "@/lib/race/start-time";
import { type Locale } from "@/i18n/routing";
import { requireSection } from "@/lib/admin/access";
import { standardPayUntil } from "@/lib/slots/core";
import { slotsWithDefaults } from "@/lib/slots/defaults";
import { loadSlots } from "@/lib/slots/load";

type PageProps = Readonly<{
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ chyba?: string; terminy?: string }>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Admin" });
  return { title: t("editionsTitle") };
}

export default async function AdminEditEditionPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale, id: rawId } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("editions", "read");
  const id = Number.parseInt(rawId, 10);
  if (!Number.isFinite(id)) {
    notFound();
  }
  const edition = await prisma.edition.findUnique({ where: { id } });
  if (!edition) {
    notFound();
  }
  const copy = await getTranslations({ locale, namespace: "Admin" });
  const weatherCopy = await getTranslations({ locale, namespace: "Weather" });
  const startCopy = await getTranslations({ locale, namespace: "StartAdmin" });
  const settings = await loadStartSettings(edition.date.getUTCFullYear());
  const { chyba, terminy } = await searchParams;
  const year = edition.date.getUTCFullYear();
  const storedSlots = await loadSlots(year);
  const slots = slotsWithDefaults(storedSlots, edition);
  const slotIssues = terminy && terminy !== "ok" ? terminy.split(",") : [];

  const startModel = startModelFromEdition(edition);
  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <h1 className="mb-8 font-display text-3xl font-bold text-foreground dark:text-white">
          {copy("edit")} — {edition.id}
        </h1>
        <McvvAdminEditionForm
          edition={edition}
          copy={{
            date: copy("editionsDate"),
            reg: copy("editionsReg"),
            weather: copy("editionsWeatherNote"),
            temp: copy("editionsTemp"),
            weatherKind: copy("editionsWeatherKind"),
            weatherNone: copy("editionsWeatherNone"),
            courseTags: copy("editionsCourseTags"),
            tempHint: copy("editionsTempHint"),
            kindLabel: (kind) => weatherCopy(`kind.${kind}`),
            tagLabel: (tag) => weatherCopy(`tag.${tag}`),
            kidsMail: copy("editionsKidsMail"),
            kidsPlace: copy("editionsKidsPlace"),
            adultMail: copy("editionsAdultMail"),
            adultPlace: copy("editionsAdultPlace"),
            prize: (place) => copy("editionsPrize", { place }),
            vet: (place) => copy("editionsVet", { place }),
            save: copy("save"),
          }}
        >
          <McvvAdminStartModelFields
            model={startModel}
            champions={{ men: edition.championBibMen, women: edition.championBibWomen }}
            ranges={settings.ranges}
            categories={settings.categories}
            copy={startModelCopy(
              startCopy,
              chyba,
              !settings.rangesStored,
              startModel.secondStartFrom,
            )}
          />
        </McvvAdminEditionForm>
        <McvvAdminEditionSlots
          editionId={edition.id}
          slots={slots}
          stored={storedSlots.length > 0}
          settings={{
            standardPayUntil: standardPayUntil(slots, edition),
            standardPayMailS: edition.standardPayMailS,
            officeOpensS: edition.officeOpensS,
            onsiteUntilS: edition.onsiteUntilS,
            onsiteMinLeadMin: edition.onsiteMinLeadMin,
          }}
          copy={{
            title: copy("slotsTitle"),
            intro: copy("slotsIntro"),
            stored: copy("slotsStored"),
            defaults: copy("slotsDefaults"),
            saved: terminy === "ok" ? copy("slotsSaved") : "",
            issues: slotIssues.map((issue) =>
              copy.has(`slotsIssue_${issue}`) ? copy(`slotsIssue_${issue}`) : issue,
            ),
            slotTitle: {
              early: copy("slotsEarly"),
              standard: copy("slotsStandard"),
              late: copy("slotsLate"),
              onsite: copy("slotsOnsite"),
            },
            slotHint: {
              early: copy("slotsEarlyHint"),
              standard: copy("slotsStandardHint"),
              late: copy("slotsLateHint"),
              onsite: copy("slotsOnsiteHint"),
            },
            active: copy("slotsActive"),
            from: copy("slotsFrom"),
            to: copy("slotsTo"),
            feeAdult: copy("slotsFeeAdult"),
            feeYouth: copy("slotsFeeYouth"),
            payWithin: copy("slotsPayWithin"),
            payUntil: copy("slotsPayUntil"),
            payMail: copy("slotsPayMail"),
            officeOpens: copy("slotsOfficeOpens"),
            onsiteUntil: copy("slotsOnsiteUntil"),
            onsiteMinLead: copy("slotsOnsiteMinLead"),
            onsiteMinLeadHint: copy("slotsOnsiteMinLeadHint"),
            save: copy("slotsSave"),
          }}
        />
      </div>
    </main>
  );
}

export const dynamic = "force-dynamic";
