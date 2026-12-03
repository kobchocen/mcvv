import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { requireSection } from "@/lib/admin/access";
import { prisma } from "@/lib/db/client";
import { formatDateTime } from "@/lib/format/date";
import { Link, type Locale } from "@/i18n/routing";
import {
  MAIL_KINDS,
  MAIL_PAGE_SIZE,
  MAIL_STATUSES,
  MAIL_LIST_SELECT,
  mailQuery,
  mailWhere,
  parseMailFilters,
  toAdminMailView,
  type MailSearchParams,
} from "@/lib/mail/admin-queue";
import { cn } from "@/lib/utils";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<MailSearchParams>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "AdminMail" });
  return { title: t("title") };
}

const inputClass = "h-10 border border-race-line bg-race-surface px-2";

const STATUS_BADGE: Record<(typeof MAIL_STATUSES)[number], string> = {
  pending: "border-race-line bg-race-surface text-race-muted",
  sending: "border-amber-600/40 bg-amber-600/10 text-amber-800 dark:text-amber-300",
  sent: "border-emerald-600/40 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300",
  failed: "border-red-600/40 bg-red-600/10 text-red-700 dark:text-red-300",
};

export default async function AdminMailPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("maily", "read");
  const copy = await getTranslations({ locale, namespace: "AdminMail" });
  const sp = await searchParams;
  const filters = parseMailFilters(sp);
  const where = mailWhere(filters);

  const [total, entries] = await Promise.all([
    prisma.mailQueue.count({ where }),
    prisma.mailQueue.findMany({
      where,
      select: MAIL_LIST_SELECT,
      orderBy: { id: "desc" },
      skip: (filters.page - 1) * MAIL_PAGE_SIZE,
      take: MAIL_PAGE_SIZE,
    }),
  ]);
  const mails = entries.map(toAdminMailView);
  const pages = Math.max(1, Math.ceil(total / MAIL_PAGE_SIZE));
  const query = mailQuery(filters);
  const pageHref = (page: number) => ({
    pathname: "/admin/maily" as const,
    query: { ...query, ...(page > 1 ? { strana: String(page) } : {}) },
  });

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
          {copy("title")}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-race-muted">{copy("intro")}</p>

        <form className="mt-6 flex flex-wrap items-end gap-3" method="get">
          <label className="grid gap-1 text-sm">
            <span className="text-race-muted">{copy("filterStatus")}</span>
            <select name="stav" defaultValue={filters.status ?? ""} className={inputClass}>
              <option value="">{copy("all")}</option>
              {MAIL_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {copy(`status_${status}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-race-muted">{copy("filterKind")}</span>
            <select name="typ" defaultValue={filters.kind ?? ""} className={inputClass}>
              <option value="">{copy("all")}</option>
              {MAIL_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {copy(`kind_${kind}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-race-muted">{copy("filterQuery")}</span>
            <input
              name="q"
              defaultValue={filters.q}
              maxLength={120}
              placeholder={copy("filterQueryPlaceholder")}
              className={cn(inputClass, "min-w-[16rem]")}
            />
          </label>
          <Button type="submit" variant="outline" className="h-10 border-race-line bg-race-surface">
            {copy("filter")}
          </Button>
          {Object.keys(query).length > 0 ? (
            <Link href="/admin/maily" className="h-10 content-center text-sm text-race-muted">
              {copy("reset")}
            </Link>
          ) : null}
        </form>

        <p className="mt-4 text-sm text-race-muted">{copy("total", { count: total })}</p>
        {mails.length === 0 ? (
          <p className="mt-3 text-sm text-race-muted">{copy("empty")}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                  <th className="py-2 pr-3">{copy("colTime")}</th>
                  <th className="py-2 pr-3">{copy("colStatus")}</th>
                  <th className="py-2 pr-3">{copy("colKind")}</th>
                  <th className="py-2 pr-3">{copy("colTo")}</th>
                  <th className="py-2 pr-3">{copy("colSubject")}</th>
                  <th className="py-2">{copy("colError")}</th>
                </tr>
              </thead>
              <tbody>
                {mails.map((mail) => {
                  const showError =
                    Boolean(mail.lastError) || mail.attempts > 1 || mail.status === "failed";
                  return (
                    <tr
                      key={mail.id}
                      className="border-b border-race-line/40 align-top"
                      data-testid={`mail-row-${mail.id}`}
                    >
                      <td className="whitespace-nowrap py-2.5 pr-3 tabular-nums">
                        {mail.sentAt ? (
                          <>
                            <span className="block text-xs text-race-dim">{copy("timeSent")}</span>
                            {formatDateTime(mail.sentAt, locale)}
                            <span className="mt-1 block text-xs text-race-dim">
                              {copy("timeQueued")}: {formatDateTime(mail.createdAt, locale)}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="block text-xs text-race-dim">
                              {copy("timeQueued")}
                            </span>
                            {formatDateTime(mail.createdAt, locale)}
                          </>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={cn(
                            "inline-flex w-fit whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium",
                            STATUS_BADGE[mail.status],
                          )}
                        >
                          {copy(`status_${mail.status}`)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">{copy(`kind_${mail.kind}`)}</td>
                      <td className="py-2.5 pr-3 break-all">{mail.toEmail}</td>
                      <td className="py-2.5 pr-3">
                        <div className="max-w-md break-words">{mail.subject}</div>
                        <details className="mt-1">
                          <summary className="cursor-pointer text-xs text-race-muted">
                            {copy("preview")}
                          </summary>
                          <div className="mt-2 max-w-xl space-y-2 text-xs text-race-muted">
                            {mail.replyTo ? (
                              <p>
                                {copy("metaReplyTo")}: {mail.replyTo}
                              </p>
                            ) : null}
                            {mail.dedupeKey ? (
                              <p className="break-all">
                                {copy("metaDedupe")}: {mail.dedupeKey}
                              </p>
                            ) : null}
                            {mail.providerId ? (
                              <p className="break-all">
                                {copy("metaProvider")}: {mail.providerId}
                              </p>
                            ) : null}
                            <p>
                              {copy("metaCreated")}: {formatDateTime(mail.createdAt, locale)}
                            </p>
                            {mail.sentAt ? (
                              <p>
                                {copy("metaSent")}: {formatDateTime(mail.sentAt, locale)}
                              </p>
                            ) : null}
                            {mail.lastError ? (
                              <p className="break-words text-red-700 dark:text-red-300">
                                {copy("metaError")}: {mail.lastError}
                              </p>
                            ) : null}
                            {mail.bodyHidden ? (
                              <p className="bg-race-surface p-2 text-race-muted">
                                {copy("previewHidden")}
                              </p>
                            ) : mail.text ? (
                              <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words bg-race-surface p-2 text-foreground">
                                {mail.text}
                              </pre>
                            ) : (
                              <p>{copy("previewEmpty")}</p>
                            )}
                          </div>
                        </details>
                      </td>
                      <td className="py-2.5 text-xs">
                        {showError ? (
                          <div className="max-w-xs">
                            {mail.lastError ? (
                              <p className="break-words text-red-700 dark:text-red-300">
                                {mail.lastError}
                              </p>
                            ) : null}
                            {mail.attempts > 1 || mail.status === "failed" ? (
                              <p className="mt-0.5 text-race-dim">
                                {copy("attempts", { count: mail.attempts })}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          "–"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 ? (
          <nav className="mt-4 flex items-center gap-4 text-sm" aria-label={copy("pagination")}>
            {filters.page > 1 ? (
              <Link href={pageHref(filters.page - 1)} className="text-race-accent">
                ← {copy("newer")}
              </Link>
            ) : null}
            <span className="text-race-muted">{copy("page", { page: filters.page, pages })}</span>
            {filters.page < pages ? (
              <Link href={pageHref(filters.page + 1)} className="text-race-accent">
                {copy("older")} →
              </Link>
            ) : null}
          </nav>
        ) : null}
      </div>
    </main>
  );
}

export const dynamic = "force-dynamic";
