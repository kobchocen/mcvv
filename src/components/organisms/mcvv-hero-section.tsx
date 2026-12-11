import type * as React from "react";
import Image from "next/image";
import { Trees } from "lucide-react";

import { RaceStatCard } from "@/components/molecules";
import { McvvDeadlineCountdown } from "@/components/organisms/mcvv-deadline-countdown";
import { McvvEntriesCtaContent } from "@/components/organisms/mcvv-entries-cta";
import { McvvRefreshAt } from "@/components/organisms/mcvv-refresh-at";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import type { McvvHomepageContent } from "@/components/templates/mcvv-homepage-content";

/** One hero call-to-action, already labelled for the current race phase. */
export type McvvHeroCta = {
  label: string;
  href: string;
  /** External link (online results) – opens in a new tab. */
  external?: boolean;
  /** Count shown as a badge (entries, start list, results); 0 / missing = arrow. */
  count?: number;
  /** Accessible label including the count. */
  ariaLabel?: string;
};

export type McvvHeroSectionProps = {
  content: Pick<McvvHomepageContent, "hero" | "schedule">;
  /** Countdown to the registration deadline (phase A only). */
  deadlineMs?: number | null;
  /** Which entry period the countdown ends (Q401): standard or late entries. */
  deadlineTerm?: "standard" | "late";
  primary: McvvHeroCta;
  secondary?: McvvHeroCta | null;
  /** Refresh the page when the race starts so the hero switches to phase C. */
  refreshAtMs?: number | null;
};

const HERO_VARIANT = "kopec" as "mlha" | "kopec";

const heroImages = {
  mlha: "/images/hero-trat-mlha.jpg",
  kopec: "/images/hero-trat-kopec.jpg",
} as const;

const primaryClass =
  "h-12 bg-race-accent-solid px-6 font-display text-base font-semibold text-white hover:bg-race-accent-solid-hover";
const secondaryClass =
  "h-12 border-white/15 bg-white/10 px-6 font-display text-base font-semibold text-white hover:bg-white/15 hover:text-white";

/** Rendered through `<Button asChild>`: Slot props (className, …) must reach the anchor. */
function HeroCtaLink({
  cta,
  ...props
}: { cta: McvvHeroCta } & Omit<React.ComponentProps<"a">, "href">) {
  const body = <McvvEntriesCtaContent label={cta.label} count={cta.count} />;
  const ariaLabel = (cta.count ?? 0) > 0 || cta.external ? cta.ariaLabel : undefined;
  if (cta.external) {
    return (
      <a {...props} href={cta.href} target="_blank" rel="noopener" aria-label={ariaLabel}>
        {body}
      </a>
    );
  }
  return (
    <Link {...props} href={cta.href as "/program"} aria-label={ariaLabel}>
      {body}
    </Link>
  );
}

export function McvvHeroSection({
  content,
  deadlineMs = null,
  deadlineTerm = "standard",
  primary,
  secondary = null,
  refreshAtMs = null,
}: McvvHeroSectionProps) {
  const showCountdown = deadlineMs != null;
  return (
    <section className="relative min-h-[760px] bg-race-forest text-white lg:min-h-[820px]">
      <Image
        src={heroImages[HERO_VARIANT]}
        alt=""
        fill
        priority
        sizes="100vw"
        className="object-cover object-center"
      />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,oklch(0.16_0.035_150_/_0.38)_0%,oklch(0.16_0.035_150_/_0.1)_42%,oklch(0.16_0.035_150_/_0.35)_100%)] dark:bg-[linear-gradient(180deg,oklch(0.16_0.035_150_/_0.95)_0%,oklch(0.16_0.035_150_/_0.38)_45%,oklch(0.16_0.035_150_/_0.9)_100%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,oklch(0.16_0.035_150_/_0.55)_0%,transparent_50%)] dark:bg-[linear-gradient(90deg,oklch(0.16_0.035_150_/_0.82)_0%,transparent_58%)]" />

      <div className="relative mx-auto flex min-h-[760px] w-full max-w-7xl flex-col px-4 py-16 sm:px-6 lg:min-h-[820px] lg:px-8 lg:py-20">
        <div className="flex flex-1 items-center py-16">
          <div className="w-full max-w-3xl">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 bg-race-accent-photo/15 px-3 py-2 font-display text-xs font-semibold uppercase text-race-accent-photo">
                <Trees className="size-4" aria-hidden="true" />
                {content.hero.kicker}
              </span>
              {content.hero.edition ? (
                <span className="inline-flex items-center bg-white/10 px-3 py-2 font-display text-xs font-semibold uppercase text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
                  {content.hero.edition}
                </span>
              ) : null}
              <span className="text-sm font-medium text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
                {content.hero.place}
              </span>
            </div>

            <h1 className="mt-6 font-display text-6xl font-bold leading-[0.95] text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.7)] sm:text-7xl lg:text-8xl">
              <span className="block">{content.hero.titleLine1}</span>
              <span className="block text-race-accent-photo">{content.hero.titleLine2}</span>
            </h1>
            {content.hero.memorial ? (
              <p className="mt-4 border-l-2 border-race-accent pl-3 font-display text-sm font-semibold uppercase tracking-wide text-white/90 drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)] sm:text-base">
                {content.hero.memorial}
              </p>
            ) : null}
            <p className="mt-6 max-w-xl text-base leading-7 text-white drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)] sm:text-xl sm:leading-8">
              {content.hero.claim}
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row" data-slot="hero-ctas">
              <Button asChild size="lg" className={primaryClass}>
                <HeroCtaLink cta={primary} />
              </Button>
              {secondary ? (
                <Button asChild size="lg" variant="outline" className={secondaryClass}>
                  {(secondary.count ?? 0) > 0 ? (
                    // Badge with the count (Fotky) – same component as on the primary button
                    <HeroCtaLink cta={secondary} />
                  ) : (
                    <Link href={secondary.href as "/program"}>{secondary.label}</Link>
                  )}
                </Button>
              ) : null}
            </div>
            {showCountdown && deadlineMs ? (
              <McvvDeadlineCountdown targetMs={deadlineMs} term={deadlineTerm} />
            ) : null}
            {refreshAtMs ? <McvvRefreshAt targetMs={refreshAtMs} /> : null}
          </div>
        </div>

        <div className="grid gap-3 border border-race-line/50 bg-race-surface/80 p-3 backdrop-blur sm:grid-cols-2 lg:grid-cols-4 dark:border-white/10 dark:bg-race-deep/80">
          {content.hero.stats.map((stat, index) => (
            <RaceStatCard key={stat.label} {...stat} accent={index > 1} />
          ))}
        </div>
      </div>
    </section>
  );
}
