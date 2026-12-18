/**
 * Databázové operace pro profilové fotky běžců:
 * - dry-run náhled hromadného přegenerování (bez dekódování obrázků),
 * - dávkové přegenerování s YuNet skórováním kandidátních fotek,
 * - správa profilovky jednoho běžce (náhled, přegenerování, výběr z galerie, upload, zámek, smazání).
 *
 * Důležité: tabulka webimages má id jako SMALLINT — existující řádek (bezec_id, typ_id = 2)
 * vždy aktualizujeme na místě (update), nevytváříme zbytečně nové řádky.
 */
import type { PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/db/client";

import {
  classifyRunnerPortraitAction,
  orderCandidatePhotos,
  PORTRAIT_BATCH_LIMIT,
  PORTRAIT_WEBIMAGE_TYPE_ID,
  portraitVersionOf,
  selectBestCandidate,
  type CropRect,
  type EvaluatedCandidate,
  type PortraitCandidate,
  type PortraitSource,
} from "./core";
import { generatePortraitFromBuffer, normalizeUploadedPortrait } from "./crop";

const MAX_CANDIDATES_PER_RUNNER = 6;

export type BatchPreviewResult = {
  yearFilter: number | null;
  force: boolean;
  availableYears: number[];
  summary: {
    totalCandidates: number;
    willCreate: number;
    willUpdate: number;
    locked: number;
    unchanged: number;
  };
  runnerIds: string[];
};

export type BatchStepResult = {
  processed: number;
  created: number;
  updated: number;
  locked: number;
  unchanged: number;
  failed: number;
};

export type RunnerPortraitState = {
  runnerId: string;
  hasPortrait: boolean;
  version: string | null;
  meta: {
    source: string;
    photoId: number | null;
    year: number | null;
    locked: boolean;
    cropX: number | null;
    cropY: number | null;
    cropSize: number | null;
    updatedAt: string;
  } | null;
  soloPhotos: Array<{
    photoId: number;
    year: number;
    locationId: string;
    locationDesc: string;
  }>;
};

/** Načte všechny sólové fotky (COUNT(*) = 1 v mcvv_bezec_fotka) seskupené podle bezec_id. */
async function loadSoloCandidatesByRunner(
  db: PrismaClient,
  opts: { year?: number | null; runnerIds?: readonly string[] },
): Promise<Map<string, PortraitCandidate[]>> {
  // 1. Zjistíme fotky s více běžci, abychom brali jen sólové (COUNT(*) = 1).
  const grouped = await db.runnerPhoto.groupBy({
    by: ["photoId"],
    _count: { runnerId: true },
  });
  const soloPhotoIds = new Set<number>();
  for (const row of grouped) {
    if (row._count.runnerId === 1) {
      soloPhotoIds.add(row.photoId);
    }
  }
  if (soloPhotoIds.size === 0) return new Map();

  // 2. Načteme vazby pro vybraný filtr ročníku / běžců (jen fotky s uloženým obrázkem).
  const links = await db.runnerPhoto.findMany({
    where: {
      ...(opts.runnerIds ? { runnerId: { in: [...opts.runnerIds] } } : {}),
      photo: {
        hasImage: true,
        ...(opts.year ? { year: opts.year } : {}),
      },
    },
    select: {
      photoId: true,
      runnerId: true,
      photo: {
        select: { year: true, locationId: true },
      },
    },
  });

  const byRunner = new Map<string, PortraitCandidate[]>();
  for (const link of links) {
    if (!soloPhotoIds.has(link.photoId)) continue;
    const list = byRunner.get(link.runnerId) ?? [];
    list.push({
      photoId: link.photoId,
      year: link.photo.year,
      locationId: link.photo.locationId,
      taggedCount: 1,
    });
    byRunner.set(link.runnerId, list);
  }

  for (const [rid, list] of byRunner) {
    byRunner.set(rid, orderCandidatePhotos(list));
  }
  return byRunner;
}

/** Rychlý dry-run náhled hromadného přegenerování bez dekódování obrázků. */
export async function previewPortraitBatch(
  opts: { year?: number | null; force?: boolean } = {},
  db: PrismaClient = prisma,
): Promise<BatchPreviewResult> {
  const yearFilter = opts.year ?? null;
  const force = Boolean(opts.force);

  const [byRunner, existingWebImages, existingMetas, yearRows] = await Promise.all([
    loadSoloCandidatesByRunner(db, { year: yearFilter }),
    db.webImage.findMany({
      where: { typeId: PORTRAIT_WEBIMAGE_TYPE_ID, runnerId: { not: null }, image: { not: null } },
      select: { runnerId: true },
    }),
    db.runnerPortraitMeta.findMany({
      select: { runnerId: true, source: true, photoId: true, year: true, locked: true },
    }),
    db.photo.findMany({
      where: { hasImage: true },
      select: { year: true },
      distinct: ["year"],
      orderBy: { year: "desc" },
    }),
  ]);

  const hasPortraitSet = new Set(
    existingWebImages.flatMap((row) => (row.runnerId ? [row.runnerId] : [])),
  );
  const metaMap = new Map(existingMetas.map((m) => [m.runnerId, m]));

  let willCreate = 0;
  let willUpdate = 0;
  let locked = 0;
  let unchanged = 0;
  const runnerIds: string[] = [];

  for (const [runnerId, candidates] of byRunner) {
    const decision = classifyRunnerPortraitAction({
      hasExistingPortrait: hasPortraitSet.has(runnerId),
      meta: metaMap.get(runnerId) ?? null,
      topCandidate: candidates[0] ?? null,
      force,
    });
    if (decision === "create") {
      willCreate += 1;
      runnerIds.push(runnerId);
    } else if (decision === "update") {
      willUpdate += 1;
      runnerIds.push(runnerId);
    } else if (decision === "locked") {
      locked += 1;
    } else {
      unchanged += 1;
    }
  }

  runnerIds.sort();

  return {
    yearFilter,
    force,
    availableYears: yearRows.map((r) => r.year),
    summary: {
      totalCandidates: byRunner.size,
      willCreate,
      willUpdate,
      locked,
      unchanged,
    },
    runnerIds,
  };
}

/** Uloží profilový JPEG do webimages (typ_id = 2, aktualizuje na místě) a metadata do runner_portrait_meta. */
async function saveRunnerPortrait(
  db: PrismaClient,
  input: {
    runnerId: string;
    jpeg: Buffer;
    source: PortraitSource;
    photoId: number | null;
    year: number | null;
    crop: CropRect;
    locked?: boolean;
  },
): Promise<{ created: boolean; updatedAt: Date }> {
  const now = new Date();
  return db.$transaction(async (tx) => {
    const existing = await tx.webImage.findFirst({
      where: { runnerId: input.runnerId, typeId: PORTRAIT_WEBIMAGE_TYPE_ID },
      select: { id: true },
      orderBy: { id: "asc" },
    });

    const imageBytes = new Uint8Array(input.jpeg);
    const desc =
      input.source === "auto"
        ? `Profilovka (auto${input.year ? `, ${input.year}` : ""})`
        : "Profilovka (ruční)";

    let created = false;
    if (existing) {
      await tx.webImage.update({
        where: { id: existing.id },
        data: { image: imageBytes, year: input.year, desc },
      });
    } else {
      await tx.webImage.create({
        data: {
          typeId: PORTRAIT_WEBIMAGE_TYPE_ID,
          runnerId: input.runnerId,
          desc,
          year: input.year,
          image: imageBytes,
        },
      });
      created = true;
    }

    const existingMeta = await tx.runnerPortraitMeta.findUnique({
      where: { runnerId: input.runnerId },
      select: { locked: true },
    });

    const nextLocked = input.locked ?? existingMeta?.locked ?? false;
    await tx.runnerPortraitMeta.upsert({
      where: { runnerId: input.runnerId },
      create: {
        runnerId: input.runnerId,
        source: input.source,
        photoId: input.photoId,
        year: input.year,
        locked: nextLocked,
        cropX: input.crop.left,
        cropY: input.crop.top,
        cropSize: input.crop.size,
        updatedAt: now,
      },
      update: {
        source: input.source,
        photoId: input.photoId,
        year: input.year,
        locked: nextLocked,
        cropX: input.crop.left,
        cropY: input.crop.top,
        cropSize: input.crop.size,
        updatedAt: now,
      },
    });

    return { created, updatedAt: now };
  });
}

/**
 * Vybere nejlepší sólovou fotku pro běžce pomocí YuNet skórování kandidátů
 * (nejnovější ročník + priorita lokací, vylepšené o kvalitu detekce obličeje).
 */
async function generateBestAutoPortraitForRunner(
  db: PrismaClient,
  candidates: readonly PortraitCandidate[],
): Promise<{
  candidate: PortraitCandidate;
  jpeg: Buffer;
  crop: CropRect;
  tier: number;
} | null> {
  if (candidates.length === 0) return null;
  const newestYear = candidates[0]!.year;
  const pool = candidates.slice(0, MAX_CANDIDATES_PER_RUNNER);

  const evaluated: Array<EvaluatedCandidate & { jpeg: Buffer }> = [];
  for (const candidate of pool) {
    // Pokud už máme tier 3 z nejnovějšího ročníku, dál nehledáme.
    if (
      evaluated.length > 0 &&
      evaluated[0]!.candidate.year === newestYear &&
      evaluated[0]!.quality.tier === 3
    ) {
      break;
    }
    const photo = await db.photo.findUnique({
      where: { id: candidate.photoId },
      select: { image: true },
    });
    if (!photo?.image) continue;
    try {
      const result = await generatePortraitFromBuffer(Buffer.from(photo.image));
      const item = { candidate, quality: result.quality, crop: result.crop, jpeg: result.jpeg };
      evaluated.push(item);
      if (candidate.year === newestYear && result.quality.tier === 3) {
        return {
          candidate,
          jpeg: result.jpeg,
          crop: result.crop,
          tier: result.quality.tier,
        };
      }
    } catch {
      // Poškozený obrázek přeskočíme a zkusíme dalšího kandidáta.
    }
  }

  const best = selectBestCandidate(evaluated);
  if (!best) return null;
  const matched = evaluated.find((e) => e.candidate.photoId === best.candidate.photoId);
  if (!matched) return null;
  return {
    candidate: matched.candidate,
    jpeg: matched.jpeg,
    crop: matched.crop,
    tier: matched.quality.tier,
  };
}

/** Zpracuje jednu dávku běžců (max PORTRAIT_BATCH_LIMIT). */
export async function processPortraitBatch(
  input: { runnerIds: readonly string[]; year?: number | null; force?: boolean },
  db: PrismaClient = prisma,
): Promise<BatchStepResult> {
  const ids = input.runnerIds.slice(0, PORTRAIT_BATCH_LIMIT);
  if (ids.length === 0) {
    return { processed: 0, created: 0, updated: 0, locked: 0, unchanged: 0, failed: 0 };
  }

  const [byRunner, existingWebImages, existingMetas] = await Promise.all([
    loadSoloCandidatesByRunner(db, { year: input.year ?? null, runnerIds: ids }),
    db.webImage.findMany({
      where: {
        typeId: PORTRAIT_WEBIMAGE_TYPE_ID,
        runnerId: { in: ids },
        image: { not: null },
      },
      select: { runnerId: true },
    }),
    db.runnerPortraitMeta.findMany({
      where: { runnerId: { in: ids } },
      select: { runnerId: true, source: true, photoId: true, year: true, locked: true },
    }),
  ]);

  const hasPortraitSet = new Set(
    existingWebImages.flatMap((row) => (row.runnerId ? [row.runnerId] : [])),
  );
  const metaMap = new Map(existingMetas.map((m) => [m.runnerId, m]));

  const out: BatchStepResult = {
    processed: ids.length,
    created: 0,
    updated: 0,
    locked: 0,
    unchanged: 0,
    failed: 0,
  };

  for (const runnerId of ids) {
    const candidates = byRunner.get(runnerId) ?? [];
    const decision = classifyRunnerPortraitAction({
      hasExistingPortrait: hasPortraitSet.has(runnerId),
      meta: metaMap.get(runnerId) ?? null,
      topCandidate: candidates[0] ?? null,
      force: Boolean(input.force),
    });

    if (decision === "locked") {
      out.locked += 1;
      continue;
    }
    if (decision === "unchanged") {
      out.unchanged += 1;
      continue;
    }

    try {
      const generated = await generateBestAutoPortraitForRunner(db, candidates);
      if (!generated) {
        out.unchanged += 1;
        continue;
      }
      const saved = await saveRunnerPortrait(db, {
        runnerId,
        jpeg: generated.jpeg,
        source: "auto",
        photoId: generated.candidate.photoId,
        year: generated.candidate.year,
        crop: generated.crop,
      });
      if (saved.created) out.created += 1;
      else out.updated += 1;
    } catch (error) {
      console.error("[portraits] batch runner failed", runnerId, error);
      out.failed += 1;
    }
  }

  return out;
}

/** Načte stav profilovky a seznam sólových fotek běžce pro detail v administraci. */
export async function loadRunnerPortraitState(
  runnerId: string,
  db: PrismaClient = prisma,
): Promise<RunnerPortraitState> {
  const [webImg, meta, photoLinks] = await Promise.all([
    db.webImage.findFirst({
      where: { runnerId, typeId: PORTRAIT_WEBIMAGE_TYPE_ID, image: { not: null } },
      select: { id: true },
      orderBy: { id: "asc" },
    }),
    db.runnerPortraitMeta.findUnique({
      where: { runnerId },
    }),
    db.runnerPhoto.findMany({
      where: { runnerId, photo: { hasImage: true } },
      select: {
        photoId: true,
        photo: {
          select: {
            year: true,
            locationId: true,
            location: { select: { desc: true } },
            _count: { select: { runners: true } },
          },
        },
      },
      orderBy: [{ photo: { year: "desc" } }, { photoId: "asc" }],
    }),
  ]);

  const soloPhotos = photoLinks
    .filter((link) => link.photo._count.runners === 1)
    .map((link) => ({
      photoId: link.photoId,
      year: link.photo.year,
      locationId: link.photo.locationId,
      locationDesc: link.photo.location.desc,
    }));

  return {
    runnerId,
    hasPortrait: Boolean(webImg),
    version: portraitVersionOf(meta?.updatedAt),
    meta: meta
      ? {
          source: meta.source,
          photoId: meta.photoId,
          year: meta.year,
          locked: meta.locked,
          cropX: meta.cropX,
          cropY: meta.cropY,
          cropSize: meta.cropSize,
          updatedAt: meta.updatedAt.toISOString(),
        }
      : null,
    soloPhotos,
  };
}

/** Jednorázové přegenerování profilovky jednoho běžce ze sólové galerie. */
export async function regenerateRunnerPortrait(
  runnerId: string,
  db: PrismaClient = prisma,
): Promise<
  | { ok: true; photoId: number; year: number; version: string }
  | { ok: false; error: "no_solo_photo" }
> {
  const byRunner = await loadSoloCandidatesByRunner(db, { runnerIds: [runnerId] });
  const candidates = byRunner.get(runnerId) ?? [];
  const generated = await generateBestAutoPortraitForRunner(db, candidates);
  if (!generated) {
    return { ok: false, error: "no_solo_photo" };
  }
  const saved = await saveRunnerPortrait(db, {
    runnerId,
    jpeg: generated.jpeg,
    source: "auto",
    photoId: generated.candidate.photoId,
    year: generated.candidate.year,
    crop: generated.crop,
  });
  return {
    ok: true,
    photoId: generated.candidate.photoId,
    year: generated.candidate.year,
    version: String(saved.updatedAt.getTime()),
  };
}

/** Ruční výběr konkrétní sólové fotky z galerie běžce. */
export async function pickRunnerPortraitPhoto(
  runnerId: string,
  photoId: number,
  db: PrismaClient = prisma,
): Promise<
  { ok: true; photoId: number; year: number; version: string } | { ok: false; error: "not_found" }
> {
  const link = await db.runnerPhoto.findUnique({
    where: { photoId_runnerId: { photoId, runnerId } },
    select: {
      photo: {
        select: {
          year: true,
          image: true,
          _count: { select: { runners: true } },
        },
      },
    },
  });
  if (!link?.photo.image || link.photo._count.runners !== 1) {
    return { ok: false, error: "not_found" };
  }
  const result = await generatePortraitFromBuffer(Buffer.from(link.photo.image));
  const saved = await saveRunnerPortrait(db, {
    runnerId,
    jpeg: result.jpeg,
    source: "manual",
    photoId,
    year: link.photo.year,
    crop: result.crop,
  });
  return {
    ok: true,
    photoId,
    year: link.photo.year,
    version: String(saved.updatedAt.getTime()),
  };
}

/** Nahrání vlastní profilové fotky běžce (JPEG/PNG/WebP, max 5 MB). */
export async function uploadRunnerPortrait(
  runnerId: string,
  imageBuffer: Buffer,
  db: PrismaClient = prisma,
): Promise<{ ok: true; version: string } | { ok: false; error: "invalid_file" }> {
  try {
    const result = await normalizeUploadedPortrait(imageBuffer);
    const saved = await saveRunnerPortrait(db, {
      runnerId,
      jpeg: result.jpeg,
      source: "manual",
      photoId: null,
      year: null,
      crop: result.crop,
    });
    return { ok: true, version: String(saved.updatedAt.getTime()) };
  } catch {
    return { ok: false, error: "invalid_file" };
  }
}

/** Přepnutí zámku profilové fotky běžce. */
export async function setRunnerPortraitLock(
  runnerId: string,
  locked: boolean,
  db: PrismaClient = prisma,
): Promise<{ locked: boolean }> {
  const existing = await db.runnerPortraitMeta.findUnique({
    where: { runnerId },
    select: { runnerId: true },
  });
  if (existing) {
    await db.runnerPortraitMeta.update({
      where: { runnerId },
      data: { locked },
    });
  } else {
    await db.runnerPortraitMeta.create({
      data: {
        runnerId,
        source: "manual",
        locked,
      },
    });
  }
  return { locked };
}

/** Smazání profilové fotky běžce (webimages typ_id = 2 + runner_portrait_meta). */
export async function deleteRunnerPortrait(
  runnerId: string,
  db: PrismaClient = prisma,
): Promise<{ deleted: boolean }> {
  return db.$transaction(async (tx) => {
    const [imgRes, metaRes] = await Promise.all([
      tx.webImage.deleteMany({
        where: { runnerId, typeId: PORTRAIT_WEBIMAGE_TYPE_ID },
      }),
      tx.runnerPortraitMeta.deleteMany({
        where: { runnerId },
      }),
    ]);
    return { deleted: imgRes.count > 0 || metaRes.count > 0 };
  });
}
