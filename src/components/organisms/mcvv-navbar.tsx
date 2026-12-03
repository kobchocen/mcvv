"use client";

import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import { useLocale } from "next-intl";
import { usePathname } from "next/navigation";

import { LanguageSwitcher, RaceBrand, ThemeToggle } from "@/components/atoms";
import { LinkPendingContents } from "@/components/molecules/link-pending-label";
import { Button } from "@/components/ui/button";
import { isActivePath, onHomeLogoClick } from "@/lib/site/active-path";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { McvvHomepageContent, NavLink } from "@/components/templates";
import { AccountUnreadDot } from "@/components/organisms/mcvv-account-avatar";
import {
  AccountMenuPanel,
  DesktopAccountMenu,
  getLocalizedHref,
} from "@/components/organisms/mcvv-account-menu";
import type { McvvNavbarAccount } from "@/lib/account/navbar-types";
import { cn } from "@/lib/utils";

export type { McvvNavbarAccount, McvvNavbarRunner } from "@/lib/account/navbar-types";

export type McvvNavbarProps = {
  content: Pick<McvvHomepageContent, "brand" | "nav">;
  className?: string;
  variant?: "overlay" | "solid";
  account?: McvvNavbarAccount | null;
};

function MobileLink({ link, locale, active }: { link: NavLink; locale: string; active?: boolean }) {
  return (
    <SheetClose asChild>
      <Link
        href={getLocalizedHref(link.href, locale)}
        className={cn(
          "flex min-h-12 items-center rounded-[10px] px-3.5 text-[17px] font-medium text-foreground/80 transition-colors hover:bg-race-forest-2 hover:text-foreground dark:text-white/78 dark:hover:bg-white/8 dark:hover:text-white",
          active && "bg-race-accent/10 font-semibold text-foreground dark:text-white",
        )}
      >
        <LinkPendingContents>{link.label}</LinkPendingContents>
      </Link>
    </SheetClose>
  );
}

export function McvvNavbar({ content, className, account }: McvvNavbarProps) {
  const locale = useLocale();
  const pathname = usePathname();
  const accountCopy = {
    myAccount: content.nav.myAccount,
    myEntry: content.nav.myEntry,
    admin: content.nav.admin,
    logout: content.nav.logout,
    loggingOut: content.nav.loggingOut,
    messages: content.nav.messages,
    unreadMessages: content.nav.unreadMessages,
    accountMenuLabel: content.nav.accountMenuLabel,
    metricPb: content.nav.metricPb,
    metricStarts: content.nav.metricStarts,
    metricLast: content.nav.metricLast,
    lastStartValue: content.nav.lastStartValue,
    startBlockTitle: content.nav.startBlockTitle,
    startBlockBib: content.nav.startBlockBib,
    linkRunner: content.nav.linkRunner,
    runnerClaimPending: content.nav.runnerClaimPending,
  };
  const unread = account?.messages?.count ?? 0;

  return (
    <header
      className={cn(
        "sticky top-0 z-50 w-full border-b border-race-line bg-race-forest px-4 py-4 text-foreground sm:px-6 lg:px-8 dark:text-white",
        className,
      )}
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 sm:gap-4">
        <Link
          href={getLocalizedHref(content.nav.home.href, locale)}
          className="min-w-0"
          aria-label={content.nav.home.label}
          onClick={() => onHomeLogoClick(pathname, window)}
        >
          <RaceBrand {...content.brand} alt="" />
        </Link>

        <nav
          className="hidden items-center gap-3 whitespace-nowrap xl:gap-7 lg:flex"
          aria-label={content.nav.menuLabel}
        >
          {content.nav.links.map((link) => (
            <Link
              key={link.href}
              href={getLocalizedHref(link.href, locale)}
              className={cn(
                "text-[13px] font-medium text-foreground/80 transition-colors hover:text-foreground xl:text-sm dark:text-white/78 dark:hover:text-white",
                isActivePath(pathname, link.href) &&
                  "font-semibold text-foreground dark:text-white",
              )}
            >
              <LinkPendingContents>{link.label}</LinkPendingContents>
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 xl:gap-3 lg:flex">
          <LanguageSwitcher />
          <ThemeToggle />
          {account ? (
            <DesktopAccountMenu account={account} copy={accountCopy} locale={locale} />
          ) : (
            <Button
              asChild
              className="h-10 rounded-[10px] bg-race-accent-solid px-4 font-display text-[15px] font-semibold uppercase tracking-[0.03em] text-white hover:bg-race-accent-solid-hover xl:px-6"
            >
              <Link href={getLocalizedHref("/prihlaseni", locale)}>{content.nav.register}</Link>
            </Button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 lg:hidden">
          <LanguageSwitcher compact />
          <ThemeToggle className="hidden sm:inline-flex" />
          <Sheet>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-testid="nav-mobile-menu"
                aria-label={
                  unread > 0
                    ? `${content.nav.menuLabel} – ${content.nav.unreadMessages.replaceAll("{count}", String(unread))}`
                    : content.nav.menuLabel
                }
                className="relative size-[38px] rounded-[10px] border border-race-line/70 bg-transparent text-foreground shadow-none hover:bg-race-forest-2 hover:text-foreground dark:border-white/15 dark:bg-white/8 dark:text-white dark:hover:bg-white/14 dark:hover:text-white"
              >
                <Menu className="size-[18px]" aria-hidden="true" />
                <AccountUnreadDot show={unread > 0} />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="right"
              className="flex h-dvh w-[min(100vw,390px)] flex-col gap-0 overflow-hidden border-l border-race-line bg-race-deep p-0 text-foreground sm:max-w-[390px] dark:text-white [&>button.absolute]:hidden"
            >
              <SheetHeader className="flex shrink-0 flex-row items-center justify-between border-b border-race-line/70 px-5 py-5">
                <SheetTitle className="sr-only">{content.nav.menuLabel}</SheetTitle>
                <RaceBrand {...content.brand} size="compact" className="min-w-0" />
                <SheetClose asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={content.nav.closeLabel}
                    className="size-[38px] rounded-[10px] border border-race-line/70 bg-transparent text-foreground shadow-none hover:bg-race-forest-2 hover:text-foreground dark:border-white/15 dark:bg-white/8 dark:text-white dark:hover:bg-white/14 dark:hover:text-white"
                  >
                    <X className="size-[18px]" aria-hidden="true" />
                  </Button>
                </SheetClose>
              </SheetHeader>

              <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-5">
                <nav className="grid gap-0.5 pt-3" aria-label={content.nav.menuLabel}>
                  {content.nav.links.map((link) => (
                    <MobileLink
                      key={link.href}
                      link={link}
                      locale={locale}
                      active={isActivePath(pathname, link.href)}
                    />
                  ))}
                </nav>

                {account ? (
                  <section
                    data-testid="nav-mobile-account"
                    aria-label={content.nav.accountMenuLabel}
                    className="border-t border-race-line/70 pt-2"
                  >
                    <AccountMenuPanel
                      account={account}
                      copy={accountCopy}
                      locale={locale}
                      Closer={SheetClose}
                      className="p-0"
                    />
                  </section>
                ) : null}

                <div className="mt-auto grid gap-3 border-t border-race-line/70 pt-5">
                  <div className="flex items-center gap-2">
                    <LanguageSwitcher />
                    <ThemeToggle className="size-11" />
                  </div>
                  {account ? null : (
                    <SheetClose asChild>
                      <Button
                        asChild
                        className="h-12 rounded-[11px] bg-race-accent-solid px-6 text-base font-semibold text-white hover:bg-race-accent-solid-hover"
                      >
                        <Link href={getLocalizedHref("/prihlaseni", locale)}>
                          {content.nav.register}
                          <ArrowRight className="size-[17px]" aria-hidden="true" />
                        </Link>
                      </Button>
                    </SheetClose>
                  )}
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
