"use client";

import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useParams } from "next/navigation";

import { CountryFlag } from "@/components/atoms/country-flag";
import {
  localeCodes,
  localeFlags,
  localeLabels,
  locales,
  type Locale,
  usePathname,
  useRouter,
} from "@/i18n/routing";
import { cn } from "@/lib/utils";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";

export type LanguageSwitcherProps = {
  className?: string;
  compact?: boolean;
  showLabel?: boolean;
};

export function LanguageSwitcher({ className, compact = false }: LanguageSwitcherProps) {
  const locale = useLocale() as Locale;
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const t = useTranslations("LanguageSwitcher");

  const handleChange = (nextLocale: Locale) => {
    if (nextLocale === locale) return;
    if (pathname === "/bezec/[id]") {
      router.replace(
        { pathname: "/bezec/[id]", params: { id: String(params.id ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/kluby/[slug]") {
      router.replace(
        { pathname: "/kluby/[slug]", params: { slug: String(params.slug ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/startovka/klub/[slug]") {
      router.replace(
        { pathname: "/startovka/klub/[slug]", params: { slug: String(params.slug ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/prihlaseni-zavodnici/klub/[slug]") {
      router.replace(
        {
          pathname: "/prihlaseni-zavodnici/klub/[slug]",
          params: { slug: String(params.slug ?? "") },
        },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/statistiky/[slug]") {
      router.replace(
        { pathname: "/statistiky/[slug]", params: { slug: String(params.slug ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/admin/partneri/[id]") {
      router.replace(
        { pathname: "/admin/partneri/[id]", params: { id: String(params.id ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/admin/rocniky/[id]") {
      router.replace(
        { pathname: "/admin/rocniky/[id]", params: { id: String(params.id ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/admin/ciselniky/bezci/[id]") {
      router.replace(
        { pathname: "/admin/ciselniky/bezci/[id]", params: { id: String(params.id ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/admin/newsletter/[id]") {
      router.replace(
        { pathname: "/admin/newsletter/[id]", params: { id: String(params.id ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/kancelar/prodejky/[id]") {
      router.replace(
        { pathname: "/kancelar/prodejky/[id]", params: { id: String(params.id ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/admin/zpravy/dotazy/[id]") {
      router.replace(
        { pathname: "/admin/zpravy/dotazy/[id]", params: { id: String(params.id ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/zpravy/[id]" || pathname === "/admin/zpravy/[id]") {
      router.replace({ pathname, params: { id: String(params.id ?? "") } }, { locale: nextLocale });
      return;
    }
    if (pathname === "/fotogalerie/foto/[id]") {
      // The gallery lightbox moves between photos with history.replaceState, so take the
      // open photo id from the address bar rather than from the (stale) route params.
      const id = window.location.pathname.split("/").filter(Boolean).pop() ?? "";
      router.replace({ pathname, params: { id } }, { locale: nextLocale });
      return;
    }
    if (pathname === "/resultboard/[tv]") {
      router.replace(
        { pathname, params: { tv: String(params.tv ?? "1") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/vysledky/online/[kategorie]") {
      router.replace(
        { pathname, params: { kategorie: String(params.kategorie ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/bezec/[id]/souboj/[id2]") {
      router.replace(
        {
          pathname,
          params: { id: String(params.id ?? ""), id2: String(params.id2 ?? "") },
        },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/karta/[token]") {
      router.replace(
        { pathname, params: { token: String(params.token ?? "") } },
        { locale: nextLocale },
      );
      return;
    }
    if (pathname === "/admin/prihlasky/[rok]/[id]") {
      router.replace(
        {
          pathname: "/admin/prihlasky/[rok]/[id]",
          params: { rok: String(params.rok ?? ""), id: String(params.id ?? "") },
        },
        { locale: nextLocale },
      );
      return;
    }
    router.replace(pathname, { locale: nextLocale });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          aria-label={t("label")}
          title={t("label")}
          className={cn(
            "h-10 rounded-[10px] border border-race-line/70 bg-transparent px-2.5 text-foreground shadow-none hover:bg-race-forest-2 hover:text-foreground dark:border-white/15 dark:bg-white/8 dark:text-white dark:hover:bg-white/14 dark:hover:text-white",
            compact && "h-[38px]",
            className,
          )}
        >
          <CountryFlag code={localeFlags[locale]} className="h-[13px] rounded-[2px]" />
          <span className="text-sm font-semibold">{localeCodes[locale]}</span>
          <span className="sr-only">{t("label")}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-[11rem] rounded-[12px] border-race-line bg-race-surface p-1.5 text-foreground shadow-2xl shadow-black/20 backdrop-blur dark:bg-race-deep/95 dark:text-white dark:shadow-black/35"
        sideOffset={10}
      >
        {locales.map((value) => {
          const isSelected = value === locale;

          return (
            <DropdownMenuItem
              key={value}
              lang={value}
              aria-current={isSelected ? "true" : undefined}
              onClick={() => handleChange(value)}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2.5 text-foreground outline-none focus:bg-race-forest-2 dark:text-white dark:focus:bg-white/10",
                isSelected && "bg-race-forest-2 dark:bg-white/10",
              )}
            >
              <CountryFlag code={localeFlags[value]} className="h-[14px] rounded-[2px]" />
              <span
                className={cn(
                  "min-w-0 flex-1 text-sm font-semibold",
                  isSelected && "text-foreground",
                )}
              >
                {localeLabels[value]}
              </span>
              {isSelected && <Check className="size-[15px] text-race-accent" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
