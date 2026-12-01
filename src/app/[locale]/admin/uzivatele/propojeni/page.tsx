import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { PendingSubmitButton } from "@/components/molecules/pending-submit-button";
import { McvvAdminRunnerAutocomplete } from "@/components/organisms/mcvv-admin-runner-autocomplete";
import {
  applyAutoPairAction,
  approveRunnerClaimAction,
  assignUserRunnerAction,
  clearUserRunnerAction,
  rejectRunnerClaimAction,
} from "@/lib/admin/runner-link-actions";
import { requireSection } from "@/lib/admin/access";
import {
  countPendingRunnerClaims,
  loadPendingRunnerClaims,
  loadUnpairedAccountsWithYearEntries,
  previewAutoPairFromDb,
} from "@/lib/account/runner-link";
import { currentRaceYear } from "@/lib/entries/year";
import { prisma } from "@/lib/db/client";
import { formatDateTime } from "@/lib/format/date";
import { Link, type Locale } from "@/i18n/routing";

type SearchParams = {
  approved?: string;
  rejected?: string;
  assigned?: string;
  cleared?: string;
  auto?: string;
  error?: string;
  userId?: string;
};

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}>;

const ERRORS = [
  "not_found",
  "no_request",
  "taken",
  "runner_missing",
  "invalid_id",
  "confirm",
] as const;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "AdminUsers" });
  return { title: t("linkTitle") };
}

export default async function AdminUserRunnerLinkPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("users", "read");
  const copy = await getTranslations({ locale, namespace: "AdminUsers" });
  const sp = await searchParams;
  const errorKey = ERRORS.includes(sp.error as (typeof ERRORS)[number])
    ? (`linkError_${sp.error}` as const)
    : null;

  const selectedUserId = Number.parseInt(sp.userId ?? "", 10);
  const selectedId =
    Number.isSafeInteger(selectedUserId) && selectedUserId > 0 ? selectedUserId : null;
  const [pending, pendingCount, preview, unpairedYear] = await Promise.all([
    loadPendingRunnerClaims(),
    countPendingRunnerClaims(),
    previewAutoPairFromDb(),
    currentRaceYear().then((race) => loadUnpairedAccountsWithYearEntries(race.year)),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <p className="text-sm font-semibold text-race-accent">
        <Link href="/admin/uzivatele" className="hover:underline">
          ← {copy("title")}
        </Link>
      </p>
      <h1 className="mt-3 font-display text-3xl font-semibold">{copy("linkTitle")}</h1>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-race-muted">{copy("linkIntro")}</p>

      {errorKey ? (
        <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">
          {copy(errorKey)}
        </p>
      ) : sp.approved ? (
        <p role="status" className="mt-4 text-sm text-race-accent">
          {copy("linkApproved")}
        </p>
      ) : sp.rejected ? (
        <p role="status" className="mt-4 text-sm text-race-accent">
          {copy("linkRejected")}
        </p>
      ) : sp.assigned ? (
        <p role="status" className="mt-4 text-sm text-race-accent">
          {copy("linkAssigned")}
        </p>
      ) : sp.cleared ? (
        <p role="status" className="mt-4 text-sm text-race-accent">
          {copy("linkCleared")}
        </p>
      ) : sp.auto ? (
        <p role="status" className="mt-4 text-sm text-race-accent">
          {copy("linkAutoDone", { count: Number.parseInt(sp.auto, 10) || 0 })}
        </p>
      ) : null}

      <section className="mt-10">
        <h2 className="font-display text-xl font-semibold">
          {copy("linkPendingTitle")}
          {pendingCount > 0 ? (
            <span className="ml-2 text-base font-medium text-race-accent">({pendingCount})</span>
          ) : null}
        </h2>
        {pending.length === 0 ? (
          <p className="mt-3 text-sm text-race-muted">{copy("linkPendingEmpty")}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                  <th className="py-2 pr-3">{copy("colName")}</th>
                  <th className="py-2 pr-3">{copy("colEmail")}</th>
                  <th className="py-2 pr-3">{copy("linkColRunner")}</th>
                  <th className="py-2 pr-3">{copy("linkColNote")}</th>
                  <th className="py-2">{copy("linkColActions")}</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((row) => (
                  <tr key={row.userId} className="border-b border-race-line/40 align-top">
                    <td className="py-2.5 pr-3 font-medium">{row.userName}</td>
                    <td className="py-2.5 pr-3">{row.userEmail}</td>
                    <td className="py-2.5 pr-3">
                      <Link
                        href={{ pathname: "/bezec/[id]", params: { id: row.requestedRunnerId } }}
                        className="font-medium text-race-accent hover:underline"
                      >
                        {row.runnerName}
                      </Link>
                      <div className="text-xs text-race-muted">{row.requestedRunnerId}</div>
                      <div className="mt-1 text-xs text-race-muted">
                        {row.enteredRequestedRunner
                          ? copy("linkEnteredYes")
                          : copy("linkEnteredNo")}
                      </div>
                      {row.requestedAt ? (
                        <div className="text-xs text-race-dim">
                          {formatDateTime(row.requestedAt, locale)}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3 text-race-muted">{row.note ?? "—"}</td>
                    <td className="py-2.5">
                      <div className="flex flex-wrap gap-2">
                        <form action={approveRunnerClaimAction}>
                          <input type="hidden" name="userId" value={row.userId} />
                          <Button
                            type="submit"
                            variant="outline"
                            className="h-9 border-race-line bg-race-surface px-3 text-xs"
                          >
                            {copy("linkApprove")}
                          </Button>
                        </form>
                        <form action={rejectRunnerClaimAction}>
                          <input type="hidden" name="userId" value={row.userId} />
                          <Button
                            type="submit"
                            variant="outline"
                            className="h-9 border-race-line bg-race-surface px-3 text-xs"
                          >
                            {copy("linkReject")}
                          </Button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-12" id="unpaired-year" data-testid="unpaired-year">
        <h2 className="font-display text-xl font-semibold">
          {copy("linkUnpairedYearTitle")}
          {unpairedYear.length > 0 ? (
            <span className="ml-2 text-base font-medium text-race-accent">
              ({unpairedYear.length})
            </span>
          ) : null}
        </h2>
        <p className="mt-2 max-w-3xl text-sm text-race-muted">{copy("linkUnpairedYearIntro")}</p>
        {unpairedYear.length === 0 ? (
          <p className="mt-3 text-sm text-race-muted">{copy("linkUnpairedYearEmpty")}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                  <th className="py-2 pr-3">{copy("colName")}</th>
                  <th className="py-2 pr-3">{copy("colEmail")}</th>
                  <th className="py-2 pr-3">{copy("linkUnpairedYearRunners")}</th>
                  <th className="py-2">{copy("linkColActions")}</th>
                </tr>
              </thead>
              <tbody>
                {unpairedYear.map((row) => (
                  <tr
                    key={row.user.userId}
                    id={`user-${row.user.userId}`}
                    className={
                      selectedId === row.user.userId
                        ? "border-b border-race-line/40 bg-race-accent/10 align-top"
                        : "border-b border-race-line/40 align-top"
                    }
                    data-testid={`unpaired-year-${row.user.userId}`}
                  >
                    <td className="py-2.5 pr-3 font-medium">
                      {row.user.name}
                      {row.user.requestedRunnerId ? (
                        <div className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">
                          {copy("linkPendingShort")}: {row.user.requestedRunnerId}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3">{row.user.email}</td>
                    <td className="py-2.5 pr-3">
                      {row.lines.length === 0 ? (
                        <span className="text-race-muted">—</span>
                      ) : (
                        <ul className="grid gap-1">
                          {row.lines.map((line) => (
                            <li key={line.runnerId}>
                              <form
                                action={assignUserRunnerAction}
                                className="flex flex-wrap items-center gap-2"
                              >
                                <input type="hidden" name="userId" value={row.user.userId} />
                                <input type="hidden" name="runnerId" value={line.runnerId} />
                                <Link
                                  href={{ pathname: "/bezec/[id]", params: { id: line.runnerId } }}
                                  className="font-medium text-race-accent hover:underline"
                                >
                                  {line.runnerName}
                                </Link>
                                <span className="text-xs text-race-muted">{line.runnerId}</span>
                                <Button
                                  type="submit"
                                  variant="outline"
                                  className="h-8 border-race-line bg-race-surface px-2 text-xs"
                                >
                                  {copy("linkAssign")}
                                </Button>
                              </form>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="py-2.5">
                      <form
                        action={assignUserRunnerAction}
                        className="flex flex-wrap items-end gap-2"
                      >
                        <input type="hidden" name="userId" value={row.user.userId} />
                        <label className="grid gap-1 text-xs">
                          <span className="text-race-muted">{copy("linkManualRunner")}</span>
                          <input
                            name="runnerId"
                            required
                            maxLength={8}
                            pattern="[0-9]{8}"
                            defaultValue={
                              row.user.requestedRunnerId ??
                              (row.lines.length === 1 ? row.lines[0].runnerId : "")
                            }
                            className="h-8 w-28 border border-race-line bg-race-surface px-2 font-mono"
                          />
                        </label>
                        <Button
                          type="submit"
                          variant="outline"
                          className="h-8 border-race-line bg-race-surface px-2 text-xs"
                        >
                          {copy("linkAssign")}
                        </Button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-12" id="manual-assign">
        <h2 className="font-display text-xl font-semibold">{copy("linkManualTitle")}</h2>
        <p className="mt-2 max-w-3xl text-sm text-race-muted">{copy("linkManualIntro")}</p>
        <ManualAssignForm copy={copy} selectedUserId={selectedId} />
      </section>

      <section className="mt-12">
        <h2 className="font-display text-xl font-semibold">{copy("linkAutoTitle")}</h2>
        <p className="mt-2 max-w-3xl text-sm text-race-muted">{copy("linkAutoIntro")}</p>
        <p className="mt-3 text-sm">{copy("linkAutoPreview", { count: preview.matches.length })}</p>
        {preview.examples.length > 0 ? (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-race-muted">
            {preview.examples.map((match) => (
              <li key={match.userId}>
                {match.email} → {match.runnerId}
              </li>
            ))}
          </ul>
        ) : null}
        <form action={applyAutoPairAction} className="mt-4">
          <input type="hidden" name="confirm" value="1" />
          <PendingSubmitButton
            disabled={preview.matches.length === 0}
            className="h-9 border-race-line bg-race-surface"
          >
            {copy("linkAutoRun")}
          </PendingSubmitButton>
        </form>
      </section>
    </div>
  );
}

async function ManualAssignForm({
  copy,
  selectedUserId,
}: {
  copy: Awaited<ReturnType<typeof getTranslations>>;
  selectedUserId: number | null;
}) {
  return (
    <div className="mt-4 grid max-w-xl gap-6">
      <form action={assignUserRunnerAction} className="grid gap-3">
        <label className="grid gap-1 text-sm">
          <span className="text-race-muted">{copy("linkManualUser")}</span>
          <UserPicker
            mode="unpaired"
            selectedUserId={selectedUserId}
            emptyLabel={copy("linkManualUserEmpty")}
          />
        </label>
        <McvvAdminRunnerAutocomplete
          required
          copy={{
            label: copy("linkManualRunner"),
            placeholder: copy("linkAssignSearchPlaceholder"),
            empty: copy("linkAssignSearchEmpty"),
            needQuery: copy("linkAssignNeedQuery"),
            born: copy("linkAssignBorn"),
            club: copy("linkAssignClub"),
          }}
        />
        <Button
          type="submit"
          variant="outline"
          className="h-9 w-fit border-race-line bg-race-surface"
        >
          {copy("linkAssign")}
        </Button>
      </form>
      <form action={clearUserRunnerAction} className="grid gap-3">
        <p className="text-sm text-race-muted">{copy("linkManualClearIntro")}</p>
        <label className="grid gap-1 text-sm">
          <span className="text-race-muted">{copy("linkManualUser")}</span>
          <UserPicker mode="paired" emptyLabel={copy("linkManualUserEmpty")} />
        </label>
        <Button
          type="submit"
          variant="outline"
          className="h-9 w-fit border-race-line bg-race-surface"
        >
          {copy("linkClear")}
        </Button>
      </form>
    </div>
  );
}

async function UserPicker({
  mode,
  selectedUserId,
  emptyLabel,
}: {
  mode: "unpaired" | "paired";
  selectedUserId?: number | null;
  emptyLabel: string;
}) {
  const users = await prisma.user.findMany({
    where: mode === "unpaired" ? { runnerId: null } : { runnerId: { not: null } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, email: true, runnerId: true },
    take: 500,
  });
  if (mode === "unpaired" && selectedUserId && !users.some((user) => user.id === selectedUserId)) {
    const extra = await prisma.user.findUnique({
      where: { id: selectedUserId },
      select: { id: true, name: true, email: true, runnerId: true },
    });
    if (extra && extra.runnerId == null) users.unshift(extra);
  }
  const selected =
    selectedUserId && users.some((user) => user.id === selectedUserId)
      ? String(selectedUserId)
      : "";
  return (
    <select
      name="userId"
      required
      defaultValue={selected}
      className="h-10 border border-race-line bg-race-surface px-2"
    >
      <option value="">{users.length === 0 ? emptyLabel : "—"}</option>
      {users.map((user) => (
        <option key={user.id} value={user.id}>
          {user.name} ({user.email}){user.runnerId ? ` · ${user.runnerId}` : ""}
        </option>
      ))}
    </select>
  );
}
