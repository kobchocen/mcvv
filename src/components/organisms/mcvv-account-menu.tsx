"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ClipboardList, Inbox, Settings, Timer, UserRound } from "lucide-react";

import type { McvvHomepageContent } from "@/components/templates";
import { McvvAccountAvatar, AccountUnreadDot } from "@/components/organisms/mcvv-account-avatar";
import { McvvLogoutButton } from "@/components/organisms/mcvv-logout-button";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ACCOUNT_MENU_HREFS, claimRunnerHref } from "@/lib/account/menu-links";
import type { McvvNavbarAccount } from "@/lib/account/navbar-types";
import { formatRaceTime } from "@/lib/utils";
import { cn } from "@/lib/utils";

export type AccountMenuCopy = Pick<
  McvvHomepageContent["nav"],
  | "myAccount"
  | "myEntry"
  | "admin"
  | "logout"
  | "loggingOut"
  | "messages"
  | "unreadMessages"
  | "accountMenuLabel"
  | "metricPb"
  | "metricStarts"
  | "metricLast"
  | "lastStartValue"
  | "thisYearStart"
  | "linkRunner"
  | "runnerClaimPending"
>;

function getLocalizedHref(href: string, locale: string) {
  if (href.startsWith("http") || href.startsWith("mailto:") || href.startsWith("tel:")) {
    return href;
  }
  if (href.startsWith("#")) {
    return `/${locale}${href}`;
  }
  return `/${locale}${href.startsWith("/") ? href : `/${href}`}`;
}

function fill(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, String(value)),
    template,
  );
}

function CloseLink({
  close,
  href,
  className,
  children,
}: {
  close?: boolean;
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const link = (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
  if (!close) {
    return link;
  }
  return <DrawerClose asChild>{link}</DrawerClose>;
}

function AccountMenuPanel({
  account,
  copy,
  locale,
  close,
}: {
  account: McvvNavbarAccount;
  copy: AccountMenuCopy;
  locale: string;
  close?: boolean;
}) {
  const unread = account.messages?.count ?? 0;
  const runnerHref = account.runner
    ? getLocalizedHref(`/bezec/${account.runner.runnerId}`, locale)
    : null;
  const claimHref = getLocalizedHref(claimRunnerHref(), locale);

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex items-center gap-3 px-0.5">
        <McvvAccountAvatar
          name={account.name}
          src={account.avatarUrl}
          className="size-11"
          initialsClassName="text-sm"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground dark:text-white">
            {account.name}
          </p>
          <p className="truncate text-xs text-foreground/60 dark:text-white/55">{account.email}</p>
        </div>
      </div>

      {account.runner && runnerHref ? (
        <CloseLink
          close={close}
          href={runnerHref}
          className="block rounded-[12px] border border-race-line/70 bg-race-deep/40 p-3 transition-colors hover:bg-race-forest-2 dark:hover:bg-white/8"
        >
          <div className="grid grid-cols-3 gap-2 text-center">
            <Metric
              label={copy.metricPb}
              value={account.runner.pb != null ? formatRaceTime(account.runner.pb) : "—"}
            />
            <Metric label={copy.metricStarts} value={String(account.runner.startsCount)} />
            <Metric
              label={copy.metricLast}
              value={
                account.runner.lastStart
                  ? `${account.runner.lastStart.year}
${formatRaceTime(account.runner.lastStart.time)}`
                  : "—"
              }
              wrap
            />
          </div>
          {account.runner.currentYearStart ? (
            <p className="mt-2.5 rounded-[8px] border border-transparent bg-race-accent/12 px-2 py-1.5 text-center text-xs font-semibold text-race-accent-solid dark:border-race-accent-solid/40 dark:bg-race-accent-solid/25 dark:text-orange-100">
              {fill(copy.thisYearStart, {
                bib: account.runner.currentYearStart.bib,
                time: account.runner.currentYearStart.startTime || "—",
              })}
            </p>
          ) : null}
        </CloseLink>
      ) : (
        <CloseLink
          close={close}
          href={claimHref}
          className="rounded-[12px] border border-dashed border-race-line/80 px-3 py-2 text-sm font-medium text-foreground/80 transition-colors hover:bg-race-forest-2 hover:text-foreground dark:text-white/75 dark:hover:bg-white/8 dark:hover:text-white"
        >
          {account.pendingRunnerClaim ? copy.runnerClaimPending : copy.linkRunner}
        </CloseLink>
      )}

      <div className="grid gap-0.5">
        <CloseLink
          close={close}
          href={getLocalizedHref(ACCOUNT_MENU_HREFS.account, locale)}
          className={menuItemClass}
        >
          <UserRound className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate">{copy.myAccount}</span>
        </CloseLink>
        <CloseLink
          close={close}
          href={getLocalizedHref(ACCOUNT_MENU_HREFS.entries, locale)}
          className={menuItemClass}
        >
          <ClipboardList className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate">{copy.myEntry}</span>
        </CloseLink>
        {account.messages ? (
          <CloseLink
            close={close}
            href={getLocalizedHref(account.messages.href, locale)}
            className={menuItemClass}
          >
            <Inbox className="size-4 shrink-0" aria-hidden="true" />
            <span className="flex-1 truncate">{copy.messages}</span>
            {unread > 0 ? (
              <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-race-accent-solid px-1.5 text-[11px] font-bold leading-none text-white">
                {unread > 99 ? "99+" : unread}
              </span>
            ) : null}
          </CloseLink>
        ) : null}
        {account.starter ? (
          <CloseLink
            close={close}
            href={getLocalizedHref(account.starter.href, locale)}
            className={menuItemClass}
          >
            <Timer className="size-4 shrink-0" aria-hidden="true" />
            <span className="flex-1 truncate">{account.starter.label}</span>
          </CloseLink>
        ) : null}
        {account.staff ? (
          <CloseLink
            close={close}
            href={getLocalizedHref(account.adminHref ?? "/admin", locale)}
            className={menuItemClass}
          >
            <Settings className="size-4 shrink-0" aria-hidden="true" />
            <span className="flex-1 truncate">{copy.admin}</span>
          </CloseLink>
        ) : null}
        <div className="my-1 border-t border-race-line/70" />
        <McvvLogoutButton label={copy.logout} pendingLabel={copy.loggingOut} variant="row" />
      </div>
    </div>
  );
}

const menuItemClass =
  "flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-sm font-medium text-foreground/85 transition-colors hover:bg-race-forest-2 hover:text-foreground dark:text-white/80 dark:hover:bg-white/8 dark:hover:text-white";

function Metric({ label, value, wrap }: { label: string; value: string; wrap?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-foreground/50 dark:text-white/45">
        {label}
      </p>
      <p
        className={cn(
          "text-sm font-semibold tabular-nums text-foreground dark:text-white",
          wrap ? "whitespace-pre-line leading-tight" : "truncate",
        )}
      >
        {value}
      </p>
    </div>
  );
}

const panelClass = "border-race-line bg-race-forest text-foreground shadow-lg dark:text-white";

export function DesktopAccountMenu({
  account,
  copy,
  locale,
}: {
  account: McvvNavbarAccount;
  copy: AccountMenuCopy;
  locale: string;
}) {
  const unread = account.messages?.count ?? 0;
  const unreadLabel = fill(copy.unreadMessages, { count: unread });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          data-testid="nav-account-menu"
          aria-label={
            unread > 0 ? `${copy.accountMenuLabel} – ${unreadLabel}` : copy.accountMenuLabel
          }
          className="relative h-10 max-w-[16rem] gap-2 rounded-[12px] border border-race-line/70 bg-transparent px-2 pr-2.5 text-sm font-medium text-foreground shadow-none hover:bg-race-forest-2 hover:text-foreground dark:border-white/15 dark:bg-white/8 dark:text-white dark:hover:bg-white/14 dark:hover:text-white"
        >
          <span className="relative shrink-0">
            <McvvAccountAvatar
              name={account.name}
              src={account.avatarUrl}
              className="size-7"
              initialsClassName="text-[10px]"
            />
            <AccountUnreadDot
              show={unread > 0}
              className="right-[-1px] top-[-1px] size-2 ring-race-forest"
            />
          </span>
          <span className="min-w-0 truncate">{account.name}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className={cn(panelClass, "w-[310px] p-0")}>
        <AccountMenuPanel account={account} copy={copy} locale={locale} />
      </PopoverContent>
    </Popover>
  );
}

export function MobileAccountMenu({
  account,
  copy,
  locale,
}: {
  account: McvvNavbarAccount;
  copy: AccountMenuCopy;
  locale: string;
}) {
  const unread = account.messages?.count ?? 0;
  const unreadLabel = fill(copy.unreadMessages, { count: unread });
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="nav-account-avatar"
          aria-label={
            unread > 0 ? `${copy.accountMenuLabel} – ${unreadLabel}` : copy.accountMenuLabel
          }
          className="relative size-[38px] rounded-full border border-race-line/70 bg-transparent p-0 text-foreground shadow-none hover:bg-race-forest-2 hover:text-foreground dark:border-white/15 dark:bg-white/8 dark:text-white dark:hover:bg-white/14 dark:hover:text-white"
        >
          <McvvAccountAvatar
            name={account.name}
            src={account.avatarUrl}
            className="size-[38px]"
            initialsClassName="text-[13px]"
          />
          <AccountUnreadDot show={unread > 0} />
        </Button>
      </DrawerTrigger>
      <DrawerContent
        className={cn(
          panelClass,
          "mt-0 border-race-line pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        )}
      >
        <DrawerHeader className="sr-only">
          <DrawerTitle>{copy.accountMenuLabel}</DrawerTitle>
        </DrawerHeader>
        <AccountMenuPanel account={account} copy={copy} locale={locale} close />
      </DrawerContent>
    </Drawer>
  );
}

export { getLocalizedHref };
