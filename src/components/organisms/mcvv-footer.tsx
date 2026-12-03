"use client";

import { useLocale } from "next-intl";

import { RaceBrand } from "@/components/atoms";
import type { McvvHomepageContent } from "@/components/templates/mcvv-homepage-content";

export type McvvFooterProps = {
  content: Pick<McvvHomepageContent, "brand" | "footer">;
};

export type McvvFooterSocialId = "instagram" | "x" | "facebook" | "strava";

function isExternalHref(href: string): boolean {
  return href.startsWith("http://") || href.startsWith("https://");
}

function FooterHref({
  href,
  locale,
  children,
}: {
  href: string;
  locale: string;
  children: string;
}) {
  if (isExternalHref(href)) {
    return (
      <a href={href} className="hover:text-race-accent" target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  const path = href.startsWith("#") ? `/${locale}${href}` : `/${locale}${href}`;
  return (
    <a href={path} className="hover:text-race-accent">
      {children}
    </a>
  );
}

function SocialIcon({ id }: { id: McvvFooterSocialId }) {
  if (id === "instagram") {
    return (
      <svg
        viewBox="0 0 24 24"
        className="h-4 w-4 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (id === "facebook") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true">
        <path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z" />
      </svg>
    );
  }
  if (id === "strava") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true">
        <path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.727-8.835L1.254 2.25H8.08l4.253 5.622L18.244 2.25zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function McvvFooter({ content }: McvvFooterProps) {
  const locale = useLocale();
  const social = content.footer.social ?? [];
  return (
    <footer className="bg-race-deep px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="grid gap-10 border-t border-race-line/55 pt-10 lg:grid-cols-[1.2fr_2fr]">
          <div>
            <RaceBrand {...content.brand} />
            <p className="mt-5 max-w-sm text-sm leading-6 text-race-muted">
              {content.footer.description}
            </p>
            {social.length > 0 ? (
              <ul className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
                {social.map((item) => (
                  <li key={item.id}>
                    <a
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={item.label}
                      className="inline-flex items-center gap-2 text-sm text-race-muted hover:text-race-accent"
                    >
                      <SocialIcon id={item.id} />
                      <span>{item.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="grid gap-8 sm:grid-cols-3">
            {content.footer.columns.map((column) => (
              <div key={column.title}>
                <h3 className="font-display text-sm font-semibold uppercase text-foreground dark:text-white">
                  {column.title}
                </h3>
                <ul className="mt-4 grid gap-3">
                  {column.links.map((link) => (
                    <li key={link.label} className="text-sm text-race-muted">
                      {link.href ? (
                        <FooterHref href={link.href} locale={locale}>
                          {link.label}
                        </FooterHref>
                      ) : (
                        link.label
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-10 flex flex-col gap-3 border-t border-race-line/55 pt-6 text-xs text-race-dim sm:flex-row sm:items-center sm:justify-between">
          <p>{content.footer.copyright}</p>
          <p>{content.footer.made}</p>
        </div>
      </div>
    </footer>
  );
}
