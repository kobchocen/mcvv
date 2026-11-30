"use client";

import { useTranslations } from "next-intl";

import { useLiveBuildGuard } from "@/hooks/use-live-build-guard";

type Props = Readonly<{
  /** True, když obrazovka má neodeslané položky v offline frontě. */
  hasPendingQueue?: boolean;
}>;

/**
 * Hlídá novou nasazenou verzi na live obrazovkách a obnoví stránku,
 * jakmile je to bezpečné (prázdná fronta, nic se nepíše).
 */
export function McvvLiveVersionWatcher({ hasPendingQueue = false }: Props) {
  const t = useTranslations("LiveBuild");
  const { showBanner, bannerKind, reloadNow } = useLiveBuildGuard({ hasPendingQueue });
  if (!showBanner) return null;
  return (
    <div
      role="status"
      data-testid="live-version-banner"
      data-kind={bannerKind}
      className="fixed inset-x-0 top-0 z-[300] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b-2 border-amber-600 bg-amber-400 px-3 py-2 text-center text-sm font-bold text-black"
    >
      <span>{bannerKind === "bannerStuck" ? t("bannerStuck") : t("banner")}</span>
      <button
        type="button"
        data-testid="live-version-reload"
        onClick={reloadNow}
        className="shrink-0 rounded border border-black/50 bg-black px-3 py-1 text-sm font-bold text-amber-300 hover:bg-black/80"
      >
        {t("reloadNow")}
      </button>
    </div>
  );
}
