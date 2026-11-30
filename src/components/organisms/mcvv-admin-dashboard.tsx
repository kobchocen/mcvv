import { getTranslations } from "next-intl/server";

import { McvvAdminRegistrationTimeline } from "@/components/organisms/mcvv-admin-registration-timeline";
import { formatListAmount } from "@/lib/admin/registration-list";
import type { AdminDashboardData } from "@/lib/admin/dashboard-data";
import type { DashboardMilestone, SexTypical } from "@/lib/admin/dashboard";
import { Link, type Locale } from "@/i18n/routing";
import { cn, formatRaceTime } from "@/lib/utils";

type Props = Readonly<{
  data: AdminDashboardData;
  locale: Locale;
}>;

function formatDate(dateKey: string, locale: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "cs-CZ", {
    weekday: "short",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function signedPct(value: number | null): string {
  if (value == null) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value)}\u00a0%`;
}

export async function McvvAdminDashboard({ data, locale }: Props) {
  const t = await getTranslations({ locale, namespace: "Admin" });
  const money = (value: number, signed = false) => formatListAmount(value, locale, { signed });
  const comparison = data.timeline.metrics.runners.comparison;
  const regs = data.timeline.metrics.registrations.comparison;

  const milestoneLabel: Record<DashboardMilestone["id"], string> = {
    deadline: t("dashboardMilestoneDeadline"),
    draw: t("dashboardMilestoneDraw"),
    bibs: t("dashboardMilestoneBibs"),
    race: t("dashboardMilestoneRace"),
  };
  const milestoneNote = (item: DashboardMilestone): string => {
    if (item.id === "draw") {
      return item.confirmed ? t("dashboardDrawConfirmed") : t("dashboardDrawPending");
    }
    if (item.status === "today") return t("dashboardStatusToday");
    if (item.status === "done") return t("dashboardStatusDone");
    return t("dashboardStatusUpcoming", { days: Math.max(0, item.days) });
  };

  return (
    <div className="mt-10 grid gap-6" data-testid="admin-dashboard">
      {data.milestones.length > 0 ? (
        <section data-testid="admin-dashboard-milestones">
          <h2 className="font-display text-2xl font-semibold text-foreground dark:text-white">
            {t("dashboardMilestones")}
          </h2>
          <ol className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {data.milestones.map((item) => (
              <li
                key={item.id}
                data-testid={`admin-dashboard-milestone-${item.id}`}
                className={cn(
                  "border border-race-line/55 bg-race-surface p-4",
                  item.status === "today" && "border-race-accent",
                )}
              >
                <p className="text-xs font-medium uppercase tracking-wide text-race-muted">
                  {milestoneLabel[item.id]}
                </p>
                <p className="mt-1 font-display text-xl font-semibold text-foreground dark:text-white">
                  {formatDate(item.dateKey, locale)}
                </p>
                <p className="mt-1 text-sm text-race-muted">{milestoneNote(item)}</p>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section data-testid="admin-dashboard-entries">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-display text-2xl font-semibold text-foreground dark:text-white">
            {t("dashboardEntries")}
          </h2>
          <Link
            href="/admin/prihlasky"
            className="text-sm font-semibold text-race-accent hover:underline"
          >
            {t("dashboardEntriesLink")}
          </Link>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <article className="border border-race-line/55 bg-race-surface p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-race-muted">
              {data.year}
            </p>
            <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-foreground dark:text-white">
              {t("dashboardTodayRunners", { count: comparison?.current ?? data.typical.thisYear })}
            </p>
            {data.timeline.currentDay != null ? (
              <p className="mt-1 text-sm text-race-muted">
                {t("dashboardDaysToRace", { days: data.timeline.currentDay })}
              </p>
            ) : null}
            {regs ? (
              <p className="mt-1 text-sm text-race-muted">
                {t("dashboardTodayRegs", { count: regs.current })}
              </p>
            ) : null}
          </article>
          <article className="border border-race-line/55 bg-race-surface p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-race-muted">
              {t("dashboardVsLastYear", {
                count: comparison?.lastYear?.value ?? "—",
                diff: signedPct(comparison?.lastYear?.diffPct ?? null),
              })}
            </p>
          </article>
          <article className="border border-race-line/55 bg-race-surface p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-race-muted">
              {t("dashboardVsAverage", { count: comparison?.average ?? "—" })}
            </p>
          </article>
        </div>
        <McvvAdminRegistrationTimeline data={data.timeline} defaultOpen className="mt-4" />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section data-testid="admin-dashboard-finance">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-display text-2xl font-semibold text-foreground dark:text-white">
              {t("dashboardFinance")}
            </h2>
            <div className="flex gap-4 text-sm font-semibold">
              <Link href="/admin/platby" className="text-race-accent hover:underline">
                {t("dashboardFinanceLink")}
              </Link>
              <Link href="/admin/tisky" className="text-race-accent hover:underline">
                {t("dashboardPrizesLink")}
              </Link>
            </div>
          </div>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <FinanceStat
              label={t("dashboardPaid")}
              value={money(data.finance.paidFee)}
              hint={t("dashboardRunnersCount", { count: data.finance.paidRunners })}
            />
            <FinanceStat
              label={t("dashboardUnpaid")}
              value={money(data.finance.unpaidFee)}
              hint={t("dashboardRunnersCount", { count: data.finance.unpaidRunners })}
              warn={data.finance.unpaidFee > 0}
            />
            <FinanceStat
              label={t("dashboardIncome")}
              value={money(data.finance.income)}
              hint={t("dashboardIncomeHint")}
            />
            <FinanceStat
              label={t("dashboardPrizes")}
              value={money(data.finance.prizeBudget)}
              hint={t("dashboardPrizesHint")}
            />
            <FinanceStat label={t("dashboardOverpay")} value={money(data.finance.overpay)} />
            <FinanceStat
              label={t("dashboardRemainder")}
              value={money(data.finance.remainder, true)}
              hint={
                t("dashboardExpectedRemainder") + ": " + money(data.finance.expectedRemainder, true)
              }
            />
          </dl>
        </section>

        <section data-testid="admin-dashboard-typical">
          <h2 className="font-display text-2xl font-semibold text-foreground dark:text-white">
            {t("dashboardTypical")}
          </h2>
          <article className="mt-4 border border-race-line/55 bg-race-surface p-4">
            {data.typical.typical != null && data.typical.range ? (
              <p className="font-display text-xl font-semibold text-foreground dark:text-white">
                {t("dashboardTypicalEntries", {
                  typical: data.typical.typical,
                  min: data.typical.range.min,
                  max: data.typical.range.max,
                })}
              </p>
            ) : null}
            <p className="mt-1 text-sm text-race-muted">
              {t("dashboardTypicalThisYear", { count: data.typical.thisYear })}
            </p>
          </article>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <SexCard title={t("dashboardTypicalMen")} t={t} data={data.typical.men} />
            <SexCard title={t("dashboardTypicalWomen")} t={t} data={data.typical.women} />
          </div>
        </section>
      </div>
    </div>
  );
}

function FinanceStat({
  label,
  value,
  hint,
  warn = false,
}: {
  label: string;
  value: string;
  hint?: string;
  warn?: boolean;
}) {
  return (
    <div className="border border-race-line/55 bg-race-surface p-4">
      <dt className="text-xs font-medium uppercase tracking-wide text-race-muted">{label}</dt>
      <dd
        className={cn(
          "mt-1 font-display text-2xl font-semibold tabular-nums text-foreground dark:text-white",
          warn && "text-red-700 dark:text-red-400",
        )}
      >
        {value}
      </dd>
      {hint ? <p className="mt-1 text-sm text-race-muted">{hint}</p> : null}
    </div>
  );
}

function SexCard({
  title,
  data,
  t,
}: {
  title: string;
  t: Awaited<ReturnType<typeof getTranslations>>;
  data: SexTypical;
}) {
  return (
    <article className="border border-race-line/55 bg-race-surface p-4">
      <h3 className="font-display text-lg font-semibold text-foreground dark:text-white">
        {title}
      </h3>
      {data.typical != null && data.range ? (
        <p className="mt-1 text-sm">
          {t("dashboardTypicalEntries", {
            typical: data.typical,
            min: data.range.min,
            max: data.range.max,
          })}
        </p>
      ) : null}
      <p className="text-sm text-race-muted">
        {t("dashboardTypicalThisYear", { count: data.thisYear })}
      </p>
      {data.typicalWinSeconds != null ? (
        <p className="mt-2 text-sm">
          {t("dashboardTypicalWin", { time: formatRaceTime(data.typicalWinSeconds) })}
        </p>
      ) : null}
      {data.recordSeconds != null && data.recordYear != null ? (
        <p className="text-sm text-race-muted">
          {t("dashboardRecord", {
            time: formatRaceTime(data.recordSeconds),
            year: data.recordYear,
          })}
        </p>
      ) : null}
      {data.lastYearWin ? (
        <p className="text-sm text-race-muted">
          {t("dashboardLastYearWin", { time: formatRaceTime(data.lastYearWin.seconds) })}
          {data.lastYearWin.name ? ` · ${data.lastYearWin.name}` : ""}
        </p>
      ) : null}
    </article>
  );
}
