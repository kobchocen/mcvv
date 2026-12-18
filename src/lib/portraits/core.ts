/**
 * Čistá logika výběru sólové fotky běžce, vyhodnocení kvality detekce obličeje,
 * výpočtu těsnějšího čtvercového ořezu a rozhodování hromadného přegenerování
 * (bez DB, bez ONNX a bez souborového systému).
 */
import { PHOTOS_LOCATION_PRIORITY } from "@/lib/mail/photos-core";

/** ID typu „portrét běžce“ v tabulce webimages (cis_typ_webimages). */
export const PORTRAIT_WEBIMAGE_TYPE_ID = 2;

/** Cílová velikost profilové fotky v pixelech (čtverec 360×360 JPEG bez EXIF). */
export const PORTRAIT_OUTPUT_SIZE = 360;

/** Kvalita výstupního JPEG. */
export const PORTRAIT_JPEG_QUALITY = 88;

/**
 * Těsnější ořez kolem obličeje (o ~18 % těsnější než původní 2.8× test):
 * obličej je výraznější i v 64/96px náhledu, ale hlava, vlasy i horní ramena zůstávají v záběru.
 */
export const FACE_CROP_SCALE = 2.3;
export const FACE_CROP_MIN_SIDE = 200;
export const FACE_CENTER_Y_RATIO = 0.42;

/** Maximální velikost ručně nahrané profilovky (5 MB). */
export const PORTRAIT_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Maximální počet běžců zpracovaných v jedné HTTP dávce (ochrana proti timeoutu). */
export const PORTRAIT_BATCH_LIMIT = 15;

export type PortraitSource = "auto" | "manual";

export type DetectedFace = {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
};

export type CropRect = {
  left: number;
  top: number;
  size: number;
  fallback: boolean;
};

export type PortraitCandidate = {
  photoId: number;
  year: number;
  locationId: string;
  taggedCount: number;
};

export type FaceQualityTier = 0 | 1 | 2 | 3;

export type FaceQuality = {
  tier: FaceQualityTier;
  mainFaceMaxPx: number;
  faceCount: number;
  score: number;
};

export type EvaluatedCandidate = {
  candidate: PortraitCandidate;
  quality: FaceQuality;
  crop: CropRect;
};

export type PortraitMetaSnapshot = {
  source: string;
  photoId: number | null;
  year: number | null;
  locked: boolean;
  updatedAt?: Date | string | null;
};

export type RunnerPortraitDecision = "create" | "update" | "locked" | "unchanged";

function locationPriorityRank(
  locationId: string,
  priority: readonly (readonly string[])[] = PHOTOS_LOCATION_PRIORITY,
): number {
  const idx = priority.findIndex((group) => group.includes(locationId));
  return idx === -1 ? priority.length : idx;
}

/**
 * Ze sólových fotek běžce (taggedCount === 1) vrátí seřazené kandidáty:
 * 1) nejnovější ročník, 2) priorita místa focení (cíl, trať, start, ostatní), 3) nejnižší id fotky.
 */
export function orderCandidatePhotos(
  candidates: readonly PortraitCandidate[],
  locationPriority: readonly (readonly string[])[] = PHOTOS_LOCATION_PRIORITY,
): PortraitCandidate[] {
  return candidates
    .filter((item) => item.taggedCount === 1)
    .slice()
    .sort((a, b) => {
      if (a.year !== b.year) return b.year - a.year;
      const locA = locationPriorityRank(a.locationId, locationPriority);
      const locB = locationPriorityRank(b.locationId, locationPriority);
      if (locA !== locB) return locA - locB;
      return a.photoId - b.photoId;
    });
}

/**
 * Vybere hlavní obličej na fotce: upřednostní horní 2/3 snímku, pak obličeje v pásmu
 * nejvyšší spolehlivosti (score >= max - 0.10) a z nich největší plochou.
 */
export function pickMainFace(
  faces: readonly DetectedFace[],
  width: number,
  height: number,
): DetectedFace | null {
  if (faces.length === 0) return null;
  const upper = faces.filter((f) => f.y + f.h / 2 <= (2 / 3) * height);
  const pool = upper.length > 0 ? upper : faces;
  const bestScore = Math.max(...pool.map((f) => f.score));
  const reliable = pool.filter((f) => f.score >= bestScore - 0.1);
  let best = reliable[0]!;
  let bestArea = best.w * best.h;
  for (let i = 1; i < reliable.length; i += 1) {
    const face = reliable[i]!;
    const area = face.w * face.h;
    if (area > bestArea) {
      best = face;
      bestArea = area;
    }
  }
  // Ignore degenerate boxes outside image bounds.
  if (best.w <= 0 || best.h <= 0 || width <= 0 || height <= 0) return null;
  return best;
}

function clampSquare(
  left: number,
  top: number,
  side: number,
  width: number,
  height: number,
): CropRect & { fallback: boolean } {
  const maxSide = Math.max(1, Math.min(width, height));
  const clampedSide = Math.max(1, Math.min(Math.round(side), maxSide));
  const clampedLeft = Math.max(0, Math.min(Math.round(left), width - clampedSide));
  const clampedTop = Math.max(0, Math.min(Math.round(top), height - clampedSide));
  return { left: clampedLeft, top: clampedTop, size: clampedSide, fallback: false };
}

/** Záložní ořez na horní čtverec (když se nepodaří detekovat žádný obličej). */
export function computeTopSquareCrop(width: number, height: number): CropRect {
  const side = Math.max(1, Math.min(width, height));
  const left = Math.max(0, Math.floor((width - side) / 2));
  return { left, top: 0, size: side, fallback: true };
}

/** Těsnější portrétní ořez kolem vybraného obličeje. */
export function computeFaceCrop(face: DetectedFace, width: number, height: number): CropRect {
  const maxSide = Math.max(1, Math.min(width, height));
  const faceMax = Math.max(face.w, face.h);
  const desired = Math.min(Math.max(FACE_CROP_SCALE * faceMax, FACE_CROP_MIN_SIDE), maxSide);
  const cx = face.x + face.w / 2;
  const cy = face.y + face.h / 2;
  const left = cx - desired / 2;
  const top = cy - FACE_CENTER_Y_RATIO * desired;
  return clampSquare(left, top, desired, width, height);
}

/** Spočítá výsledný ořez z nalezených obličejů (nebo horní čtverec jako zálohu). */
export function computePortraitCrop(
  faces: readonly DetectedFace[],
  width: number,
  height: number,
): CropRect {
  const main = pickMainFace(faces, width, height);
  if (!main) return computeTopSquareCrop(width, height);
  return computeFaceCrop(main, width, height);
}

/**
 * Ohodnotí kvalitu detekce obličeje pro porovnání více kandidátních sólových fotek běžce:
 * - tier 3: jeden jasný dostatečně velký obličej (nebo dominantní >= 2× větší než pozadí)
 * - tier 2: slušný obličej (>= 28 px), max 2 obličeje nebo jasně dominantní
 * - tier 1: velmi malý obličej (vzdálený běžec) nebo dav bez dominantního obličeje
 * - tier 0: žádný obličej (záloha horním čtvercem)
 */
export function scoreFaceDetection(
  faces: readonly DetectedFace[],
  mainFace: DetectedFace | null,
  width: number,
  height: number,
): FaceQuality {
  if (!mainFace) {
    return { tier: 0, mainFaceMaxPx: 0, faceCount: faces.length, score: 0 };
  }
  const mainMax = Math.max(mainFace.w, mainFace.h);
  const mainArea = mainFace.w * mainFace.h;
  const minDim = Math.max(1, Math.min(width, height));
  const otherAreas = faces.filter((f) => f !== mainFace).map((f) => f.w * f.h);
  const secondArea = otherAreas.length > 0 ? Math.max(...otherAreas) : 0;
  const dominant = secondArea === 0 || mainArea >= secondArea * 2.0;

  let tier: FaceQualityTier = 1;
  if (dominant && mainFace.score >= 0.72 && (mainMax >= 40 || mainMax / minDim >= 0.05)) {
    tier = 3;
  } else if (
    (faces.length <= 2 || dominant) &&
    mainFace.score >= 0.6 &&
    (mainMax >= 28 || mainMax / minDim >= 0.035)
  ) {
    tier = 2;
  }

  return {
    tier,
    mainFaceMaxPx: Math.round(mainMax),
    faceCount: faces.length,
    score: mainFace.score,
  };
}

/**
 * Z ohodnocených kandidátů (už seřazených podle roku a lokace) vybere nejlepší fotku:
 * - pokud má nejnovější ročník kandidáta s tier 3, vyhraje první takový;
 * - jinak vybere nejvyšší tier napříč ohodnocenými kandidáty (při shodě novější ročník,
 *   větší obličej a původní priorita).
 */
export function selectBestCandidate(
  evaluated: readonly EvaluatedCandidate[],
): EvaluatedCandidate | null {
  if (evaluated.length === 0) return null;
  let best = evaluated[0]!;
  for (let i = 1; i < evaluated.length; i += 1) {
    const item = evaluated[i]!;
    if (item.quality.tier !== best.quality.tier) {
      if (item.quality.tier > best.quality.tier) best = item;
      continue;
    }
    if (item.candidate.year !== best.candidate.year) {
      if (item.candidate.year > best.candidate.year) best = item;
      continue;
    }
    if (item.quality.mainFaceMaxPx > best.quality.mainFaceMaxPx * 1.2) {
      best = item;
    }
  }
  return best;
}

/**
 * Rozhodnutí pro hromadné přegenerování (pravidlo bez 1c):
 * - zamčené (locked === true) se vždy přeskakují;
 * - stávající ruční profilovky bez zámku (včetně legacy záznamů bez metadat) se aktualizují,
 *   pokud má běžec sólovou fotku;
 * - bez sólové fotky se nic nemění (stávající ruční fotka zůstane zachována);
 * - již vygenerovaná automatická fotka ze stejného ročníku (nejnovější top kandidát) se
 *   nepřepisuje, pokud není zapnuto force.
 */
export function classifyRunnerPortraitAction(input: {
  hasExistingPortrait: boolean;
  meta: PortraitMetaSnapshot | null;
  topCandidate: PortraitCandidate | null;
  force?: boolean;
}): RunnerPortraitDecision {
  if (input.meta?.locked) {
    return "locked";
  }
  if (!input.topCandidate) {
    return "unchanged";
  }
  if (!input.hasExistingPortrait) {
    return "create";
  }
  if (
    !input.force &&
    input.meta?.source === "auto" &&
    input.meta.year !== null &&
    input.meta.year >= input.topCandidate.year
  ) {
    return "unchanged";
  }
  return "update";
}

/** Převod timestampu aktualizace na krátký cache-busting parametr (?v=). */
export function portraitVersionOf(updatedAt: Date | string | null | undefined): string | null {
  if (!updatedAt) return null;
  const ms = updatedAt instanceof Date ? updatedAt.getTime() : Date.parse(updatedAt);
  return Number.isFinite(ms) ? String(ms) : null;
}
