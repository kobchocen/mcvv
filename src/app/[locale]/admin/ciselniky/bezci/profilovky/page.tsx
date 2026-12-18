import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import {
  McvvAdminDictsSubnav,
  runnersSubnav,
} from "@/components/organisms/mcvv-admin-dicts-subnav";
import { McvvAdminRunnerPortraitsBatch } from "@/components/organisms/mcvv-admin-runner-portraits-batch";
import type { Locale } from "@/i18n/routing";
import { canAccess, requireSection } from "@/lib/admin/access";
import { getLatestPortraitJob } from "@/lib/portraits/job";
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
 * Hromadné přegenerování profilových fotek běžců na pozadí na serveru:
 * 1) dry-run náhled počtu běžců (přibude / aktualizuje se / zamčené / beze změny),
 * 2) spuštění serverové úlohy v DB, kterou po dávkách dochroustá minutový cron.
 */
export default async function AdminRunnerPortraitsPage({ params }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("dictionaries.runners", "read");

  const [admin, copy, canWrite, initialPreview, initialJob] = await Promise.all([
    getTranslations({ locale, namespace: "Admin" }),
    getTranslations({ locale, namespace: "AdminRunners" }),
    canAccess("dictionaries.runners", "write"),
    previewPortraitBatch(),
    getLatestPortraitJob(),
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
          initialJob={initialJob}
          canWrite={canWrite}
          copy={{
            filterYear: copy("portraitsFilterYear"),
            allYears: copy("portraitsAllYears"),
            forceLabel: copy("portraitsForceLabel"),
            forceHint: copy("portraitsForceHint"),
            previewBtn: copy("portraitsPreviewBtn"),
            previewLoading: copy("portraitsPreviewLoading"),
            runBtn: copy("portraitsRunBtn"),
            starting: copy("portraitsStarting"),
            running: copy("portraitsRunning"),
            stopBtn: copy("portraitsStopBtn"),
            stopping: copy("portraitsStopping"),
            statCreate: copy("portraitsStatCreate"),
            statUpdate: copy("portraitsStatUpdate"),
            statLocked: copy("portraitsStatLocked"),
            statUnchanged: copy("portraitsStatUnchanged"),
            statTotal: copy("portraitsStatTotal"),
            noWork: copy("portraitsNoWork"),
            no1cNote: copy("portraitsNo1cNote"),
            bgNotice: copy("portraitsBgNotice"),
            progressLabel: String(copy.raw("portraitsProgress")),
            doneTitle: copy("portraitsDoneTitle"),
            cancelledTitle: copy("portraitsCancelledTitle"),
            failedTitle: copy("portraitsFailedTitle"),
            doneSummary: String(copy.raw("portraitsDoneSummary")),
            errorGeneric: copy("portraitsError"),
            readOnlyHint: copy("portraitsReadOnly"),
          }}
        />
      </div>
    </main>
  );
}
