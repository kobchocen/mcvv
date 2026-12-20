"use client";

import { useEffect, useRef, useState } from "react";

import {
  HOME_NEWS_LIMITS,
  HOME_NEWS_LOCALES,
  homeNewsFieldName,
  homeNewsLocaleFilled,
  parseHomeNewsHref,
  type HomeNewsField,
  type HomeNewsLocale,
  type HomeNewsSettings,
  type HomeNewsText,
} from "@/lib/settings/home-news-core";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export type AdminHomeNewsLabels = {
  enabled: string;
  enabledHint: string;
  href: string;
  hrefHint: string;
  languages: string;
  filled: string;
  empty: string;
  eyebrow: string;
  eyebrowHint: string;
  title: string;
  titleHint: string;
  body: string;
  cta: string;
  ctaHint: string;
  titleRequired: string;
  hrefInvalid: string;
  localeNames: Record<HomeNewsLocale, string>;
};

export type McvvAdminHomeNewsProps = {
  initial: HomeNewsSettings;
  labels: AdminHomeNewsLabels;
  /** Server-side validation error to show after a rejected save. */
  serverError?: "homeNewsTitle" | "homeNewsHref" | null;
};

const TAB_CODES: Record<HomeNewsLocale, string> = {
  cs: "CS",
  en: "EN",
  de: "DE",
  pl: "PL",
  uk: "UK",
};

export function McvvAdminHomeNews({ initial, labels, serverError }: McvvAdminHomeNewsProps) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [href, setHref] = useState(initial.href);
  const [texts, setTexts] = useState<Record<HomeNewsLocale, HomeNewsText>>(initial.locales);
  const [active, setActive] = useState<HomeNewsLocale>("cs");
  const [error, setError] = useState<"homeNewsTitle" | "homeNewsHref" | null>(serverError ?? null);
  const rootRef = useRef<HTMLDivElement>(null);

  function update(locale: HomeNewsLocale, field: HomeNewsField, value: string) {
    setTexts((prev) => ({ ...prev, [locale]: { ...prev[locale], [field]: value } }));
  }

  // Client validation before the server action runs (the server validates again).
  useEffect(() => {
    const form = rootRef.current?.closest("form");
    if (!form) {
      return;
    }
    const onSubmit = (event: SubmitEvent) => {
      const data = new FormData(form);
      let problem: "homeNewsTitle" | "homeNewsHref" | null = null;
      if (!parseHomeNewsHref(String(data.get("homeNewsHref") ?? "")).ok) {
        problem = "homeNewsHref";
      } else if (
        data.get("homeNewsEnabled") === "on" &&
        !String(data.get(homeNewsFieldName("cs", "title")) ?? "").trim()
      ) {
        problem = "homeNewsTitle";
      }
      if (problem) {
        event.preventDefault();
        setError(problem);
        if (problem === "homeNewsTitle") {
          setActive("cs");
        }
        const target = form.querySelector<HTMLElement>(
          problem === "homeNewsTitle" ? "#homeNews-cs-title" : "#homeNewsHref",
        );
        target?.focus();
      } else {
        setError(null);
      }
    };
    form.addEventListener("submit", onSubmit);
    return () => form.removeEventListener("submit", onSubmit);
  }, []);

  return (
    <div ref={rootRef} className="grid gap-4" data-testid="admin-home-news">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="homeNewsEnabled"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          className="mt-0.5 size-4"
        />
        <span>
          <span className="font-medium">{labels.enabled}</span>
          <span className="mt-1 block text-race-muted">{labels.enabledHint}</span>
        </span>
      </label>

      <div className="grid gap-1.5">
        <Label htmlFor="homeNewsHref">{labels.href}</Label>
        <Input
          id="homeNewsHref"
          name="homeNewsHref"
          type="text"
          inputMode="url"
          maxLength={HOME_NEWS_LIMITS.href}
          placeholder="/souteze-tymu"
          value={href}
          onChange={(event) => setHref(event.target.value)}
          aria-describedby="homeNewsHrefHint"
          aria-invalid={error === "homeNewsHref" || undefined}
          className="h-10 bg-race-surface"
        />
        <p id="homeNewsHrefHint" className="text-xs text-race-muted">
          {labels.hrefHint}
        </p>
      </div>

      <div className="grid gap-3">
        <div
          role="tablist"
          aria-label={labels.languages}
          className="flex flex-wrap gap-1 border-b border-race-line/60"
        >
          {HOME_NEWS_LOCALES.map((locale) => {
            const filled = homeNewsLocaleFilled(texts[locale]);
            const selected = active === locale;
            return (
              <button
                key={locale}
                type="button"
                role="tab"
                id={"homeNews-tab-" + locale}
                aria-selected={selected}
                aria-controls={"homeNews-panel-" + locale}
                onClick={() => setActive(locale)}
                className={cn(
                  "-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-display text-sm font-semibold",
                  selected
                    ? "border-race-accent text-foreground dark:text-white"
                    : "border-transparent text-race-muted hover:text-foreground",
                )}
              >
                {TAB_CODES[locale]}
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 rounded-full",
                    filled ? "bg-race-accent" : "border border-race-line",
                  )}
                />
                <span className="sr-only">
                  {labels.localeNames[locale]}: {filled ? labels.filled : labels.empty}
                </span>
              </button>
            );
          })}
        </div>

        {HOME_NEWS_LOCALES.map((locale) => {
          const text = texts[locale];
          const id = (field: HomeNewsField) => "homeNews-" + locale + "-" + field;
          return (
            <div
              key={locale}
              role="tabpanel"
              id={"homeNews-panel-" + locale}
              aria-labelledby={"homeNews-tab-" + locale}
              hidden={active !== locale}
              className="grid gap-3"
            >
              <div className="grid gap-1.5">
                <Label htmlFor={id("eyebrow")}>{labels.eyebrow}</Label>
                <Input
                  id={id("eyebrow")}
                  name={homeNewsFieldName(locale, "eyebrow")}
                  maxLength={HOME_NEWS_LIMITS.eyebrow}
                  value={text.eyebrow}
                  onChange={(event) => update(locale, "eyebrow", event.target.value)}
                  aria-describedby={id("eyebrow") + "-hint"}
                  className="h-10 bg-race-surface"
                />
                <p id={id("eyebrow") + "-hint"} className="text-xs text-race-muted">
                  {labels.eyebrowHint}
                </p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={id("title")}>
                  {labels.title}
                  {locale === "cs" ? " *" : ""}
                </Label>
                <Input
                  id={id("title")}
                  name={homeNewsFieldName(locale, "title")}
                  maxLength={HOME_NEWS_LIMITS.title}
                  value={text.title}
                  onChange={(event) => update(locale, "title", event.target.value)}
                  aria-describedby={locale === "cs" ? id("title") + "-hint" : undefined}
                  aria-invalid={(locale === "cs" && error === "homeNewsTitle") || undefined}
                  className="h-10 bg-race-surface"
                />
                {locale === "cs" ? (
                  <p id={id("title") + "-hint"} className="text-xs text-race-muted">
                    {labels.titleHint}
                  </p>
                ) : null}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={id("body")}>{labels.body}</Label>
                <Textarea
                  id={id("body")}
                  name={homeNewsFieldName(locale, "body")}
                  maxLength={HOME_NEWS_LIMITS.body}
                  value={text.body}
                  onChange={(event) => update(locale, "body", event.target.value)}
                  className="min-h-28 bg-race-surface"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={id("cta")}>{labels.cta}</Label>
                <Input
                  id={id("cta")}
                  name={homeNewsFieldName(locale, "cta")}
                  maxLength={HOME_NEWS_LIMITS.cta}
                  value={text.cta}
                  onChange={(event) => update(locale, "cta", event.target.value)}
                  aria-describedby={id("cta") + "-hint"}
                  className="h-10 bg-race-surface"
                />
                <p id={id("cta") + "-hint"} className="text-xs text-race-muted">
                  {labels.ctaHint}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error === "homeNewsTitle" ? labels.titleRequired : labels.hrefInvalid}
        </p>
      ) : null}
    </div>
  );
}
