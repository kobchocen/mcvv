import cs from "@/i18n/locales/cs/common.json";
import { getClubIndex } from "@/lib/clubs/cached";
import { createClubResolver } from "@/lib/clubs/core";
import { prisma } from "@/lib/db/client";
import { formatWeatherLine, weatherView } from "@/lib/editions/weather";
import { runnerNameFor } from "@/lib/format/runner-name";
import { loadOfficialLogoPng } from "@/lib/print/official-logo";
import { loadOfficialPreview } from "@/lib/race/official";
import { loadReceiptFonts } from "@/lib/receipts/fonts";

import { formatResultsTime, renderResultsPdf, type ResultsPdfInput } from "./results-pdf";

function czechWeatherLabel(key: string): string {
  const [group, name] = key.split(".");
  if (!group || !name) return key;
  const section = (cs.Weather as Record<string, Record<string, string>>)[group];
  return section?.[name] ?? key;
}

type RawResult = {
  runnerId: string;
  year: number;
  clubId: string;
  categoryId: string;
  time: number;
  runnerName: string | null;
  clubName: string | null;
  club: { name: string } | null;
  runner: { name: string } | null;
  category: { name: string };
};

/**
 * Výsledky testu B+ ve tvaru řádků `mcvv_time`: náhled oficiálních výsledků z časů testu
 * (stejný výpočet jako Oficiální výsledky). Do `mcvv_time` se v testu nikdy nezapisuje.
 */
async function testPreviewResults(year: number): Promise<RawResult[]> {
  const [preview, categories] = await Promise.all([
    loadOfficialPreview(year),
    prisma.category.findMany({ select: { id: true, name: true } }),
  ]);
  const categoryOf = new Map(categories.map((c) => [c.id, { name: c.name }]));
  return preview.rows
    .filter((row) => categoryOf.has(row.categoryId))
    .map((row) => ({
      runnerId: row.runnerId,
      year,
      clubId: row.clubId,
      categoryId: row.categoryId,
      time: row.time,
      runnerName: row.runnerName,
      clubName: row.clubName,
      category: categoryOf.get(row.categoryId)!,
      club: { name: row.clubName },
      runner: { name: row.runnerName },
    }));
}

async function officialResults(year: number): Promise<RawResult[]> {
  const rows = await prisma.result.findMany({
    where: { year },
    orderBy: { time: "asc" },
    include: {
      category: { select: { name: true } },
      club: { select: { name: true } },
      runner: { select: { name: true } },
    },
  });
  return rows.map((row) => ({
    runnerId: row.runnerId,
    year: row.year,
    clubId: row.clubId,
    categoryId: row.categoryId,
    time: row.time,
    runnerName: row.runnerName,
    clubName: row.club?.name || row.clubName,
    category: row.category,
    club: row.club,
    runner: row.runner,
  }));
}

/** Podklady pro veřejné PDF výsledků (vždy česky, bez emoji). Nic nenajde → null. */
export async function loadResultsPdfInput(
  year: number,
  options: { preview?: boolean } = {},
): Promise<ResultsPdfInput | null> {
  const rawResults = options.preview ? await testPreviewResults(year) : await officialResults(year);
  if (rawResults.length === 0) return null;

  const clubs = createClubResolver(await getClubIndex());
  const rows = rawResults.map((row) => ({
    categoryId: row.categoryId,
    categoryName: row.category.name,
    time: row.time,
    runnerName: runnerNameFor("results", row.runnerName, row.runner?.name),
    clubName: clubs.display(row.clubId, row.year, row.club?.name || row.clubName),
    birthYear: row.runnerId ? row.runnerId.substring(0, 4) : "—",
  }));

  const catGroups = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = catGroups.get(row.categoryId) ?? [];
    list.push(row);
    catGroups.set(row.categoryId, list);
  }
  const ranked = new Map<
    string,
    { rank: string; runnerName: string; birthYear: string; clubName: string; timeLabel: string }[]
  >();
  for (const [id, group] of catGroups) {
    group.sort((a, b) => a.time - b.time);
    let rank = 1;
    ranked.set(
      id,
      group.map((row, index) => {
        if (index > 0 && row.time !== group[index - 1]!.time) rank = index + 1;
        return {
          rank: String(rank),
          runnerName: row.runnerName || "—",
          birthYear: row.birthYear,
          clubName: row.clubName ?? "—",
          timeLabel: formatResultsTime(row.time),
        };
      }),
    );
  }

  const allCats = await prisma.category.findMany({ orderBy: { sort: "asc" } });
  const used = new Set(rows.map((row) => row.categoryId));
  const nameById = new Map(rows.map((row) => [row.categoryId, row.categoryName]));
  const groups = allCats
    .filter((cat) => used.has(cat.id))
    .map((cat) => ({
      name: nameById.get(cat.id) || cat.name,
      rows: ranked.get(cat.id) ?? [],
    }))
    .filter((group) => group.rows.length > 0);

  const editionInfo = await prisma.edition.findFirst({
    where: {
      date: {
        gte: new Date(year, 0, 1),
        lt: new Date(year + 1, 0, 1),
      },
    },
    select: {
      date: true,
      weather: true,
      temp: true,
      weatherKind: true,
      courseTags: true,
    },
  });

  let dateLabel: string | undefined;
  if (editionInfo?.date) {
    dateLabel = new Date(editionInfo.date).toLocaleDateString("cs-CZ", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }
  const weatherLabel = editionInfo
    ? formatWeatherLine(weatherView(editionInfo), czechWeatherLabel, { emoji: false }) || undefined
    : undefined;

  return { year, total: rows.length, dateLabel, weatherLabel, groups };
}

/** Sestaví veřejné PDF výsledků z DB a přibaleného DejaVu. */
export async function buildResultsPdf(
  year: number,
  options: { preview?: boolean } = {},
): Promise<Uint8Array | null> {
  const input = await loadResultsPdfInput(year, options);
  if (!input) return null;
  const fonts = await loadReceiptFonts();
  return renderResultsPdf(input, loadOfficialLogoPng("dark"), fonts);
}
