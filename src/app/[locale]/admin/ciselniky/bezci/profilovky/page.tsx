import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import {
  McvvAdminDictsSubnav,
  runnersSubnav,
} from "@/components/organisms/mcvv-admin-dicts-subnav";
import { McvvAdminRunnerPortraitsBatch } from "@/components/organisms/mcvv-admin-runner-portraits-batch";
import type { Locale } from "@/i18n/routing";
import { canAccess, requireSection } from "@/lib/admin/access";
import { previewPortraitBatch } from "@/lib/portraits/service";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "AdminRunners" });
  return { title: t("portraitsTitle") };
}

/**
 * Hromadné přegenerování profilových fotek běžců:
 * 1) dry-run náhled počtu běžců (přibude / aktualizuje se / zamčené / beze změny),
 * 2) dávkové spuštění po 10 běžcích s progress barem a zápisem do AuditLog.
 */
export default async function AdminRunnerPortraitsPage({ params }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("dictionaries.runners", "read");

  const [admin, copy, canWrite, initialPreview] = await Promise.all([
    getTranslations({ locale, namespace: "Admin" }),
    getTranslations({ locale, namespace: "AdminRunners" }),
    canAccess("dictionaries.runners", "write"),
    previewPortraitBatch(),
  ]);

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <McvvAdminDictsSubnav
          backLabel={admin("dictsTitle")}
          label={copy("title")}
          items={runnersSubnav(
            {
              search: copy("subnavSearch"),
              merge: copy("subnavMerge"),
              orphans: copy("subnavOrphans"),
              portraits: copy("subnavPortraits"),
            },
            "portraits",
          )}
        />
        <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
          {copy("portraitsTitle")}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-race-muted">{copy("portraitsIntro")}</p>

        <McvvAdminRunnerPortraitsBatch
          initialPreview={initialPreview}
          canWrite={canWrite}
          copy={{
            filterYear: copy("portraitsFilterYear"),
            allYears: copy("portraitsAllYears"),
            forceLabel: copy("portraitsForceLabel"),
            forceHint: copy("portraitsForceHint"),
            previewBtn: copy("portraitsPreviewBtn"),
            previewLoading: copy("portraitsPreviewLoading"),
            runBtn: copy("portraitsRunBtn"),
            running: copy("portraitsRunning"),
            stopBtn: copy("portraitsStopBtn"),
            statCreate: copy("portraitsStatCreate"),
            statUpdate: copy("portraitsStatUpdate"),
            statLocked: copy("portraitsStatLocked"),
            statUnchanged: copy("portraitsStatUnchanged"),
            statTotal: copy("portraitsStatTotal"),
            noWork: copy("portraitsNoWork"),
            no1cNote: copy("portraitsNo1cNote"),
            progressLabel: copy("portraitsProgress"),
            doneTitle: copy("portraitsDoneTitle"),
            cancelledTitle: copy("portraitsCancelledTitle"),
            doneSummary: copy("portraitsDoneSummary"),
            errorGeneric: copy("portraitsError"),
            readOnlyHint: copy("portraitsReadOnly"),
          }}
        />
      </div>
    </main>
  );
}
