import { getTranslations } from "next-intl/server";

import { prisma } from "@/lib/db/client";

import {
  HOME_NEWS_KEY,
  HOME_NEWS_LOCALES,
  parseHomeNews,
  serializeHomeNews,
  type HomeNewsDefaults,
  type HomeNewsLocale,
  type HomeNewsSettings,
} from "./home-news-core";

export * from "./home-news-core";

/** Uložená novinka, nebo null, když klíč home.news v DB ještě není. */
export async function getStoredHomeNews(): Promise<HomeNewsSettings | null> {
  const row = await prisma.setting.findUnique({
    where: { key: HOME_NEWS_KEY },
    select: { text: true },
  });
  return row ? parseHomeNews(row.text) : null;
}

export async function saveHomeNews(settings: HomeNewsSettings): Promise<void> {
  const text = serializeHomeNews(settings);
  await prisma.setting.upsert({
    where: { key: HOME_NEWS_KEY },
    update: { text },
    create: { key: HOME_NEWS_KEY, text },
  });
}

/**
 * Výchozí texty novinky ze všech 5 jazyků, štítek už s dosazeným číslem ročníku
 * (stejný text, jaký dnes ukazuje úvodní stránka).
 */
export async function loadHomeNewsDefaults(edition: number): Promise<HomeNewsDefaults> {
  const out = {} as HomeNewsDefaults;
  for (const locale of HOME_NEWS_LOCALES) {
    const t = await getTranslations({ locale, namespace: "Home" });
    const raw = t.raw("news") as { title: string; body: string; linkLabel: string };
    out[locale as HomeNewsLocale] = {
      eyebrow: t("news.eyebrow", { n: edition }),
      title: raw.title,
      body: raw.body,
      cta: raw.linkLabel,
    };
  }
  return out;
}
