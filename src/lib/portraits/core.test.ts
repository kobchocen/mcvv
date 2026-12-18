import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classifyRunnerPortraitAction,
  computeFaceCrop,
  computePortraitCrop,
  computeTopSquareCrop,
  FACE_CROP_MIN_SIDE,
  FACE_CROP_SCALE,
  orderCandidatePhotos,
  pickMainFace,
  portraitVersionOf,
  scoreFaceDetection,
  selectBestCandidate,
  type DetectedFace,
  type EvaluatedCandidate,
  type PortraitCandidate,
} from "./core";

describe("orderCandidatePhotos", () => {
  it("filtruje jen sólové fotky a řadí podle ročníku, lokace a id", () => {
    const input: PortraitCandidate[] = [
      { photoId: 10, year: 2025, locationId: "C", taggedCount: 2 }, // skupinová -> pryč
      { photoId: 20, year: 2025, locationId: "S", taggedCount: 1 },
      { photoId: 15, year: 2026, locationId: "T", taggedCount: 1 },
      { photoId: 12, year: 2026, locationId: "C", taggedCount: 1 },
      { photoId: 18, year: 2026, locationId: "C", taggedCount: 1 },
      { photoId: 9, year: 2026, locationId: "V", taggedCount: 1 },
    ];
    const ordered = orderCandidatePhotos(input);
    assert.deepEqual(
      ordered.map((c) => c.photoId),
      [12, 18, 15, 9, 20],
    );
  });
});

describe("pickMainFace & computePortraitCrop (těsnější ořez)", () => {
  it("upřednostní obličej v horních 2/3 a největší v pásmu spolehlivosti", () => {
    const faces: DetectedFace[] = [
      { x: 100, y: 800, w: 120, h: 120, score: 0.95 }, // spodní třetina
      { x: 300, y: 200, w: 80, h: 90, score: 0.92 },
      { x: 500, y: 220, w: 100, h: 110, score: 0.85 }, // v pásmu max - 0.10, větší plocha
    ];
    const picked = pickMainFace(faces, 1000, 1000);
    assert.equal(picked?.x, 500);
  });

  it("počítá těsnější ořez 2.3× kolem obličeje s ořezem do mezí obrázku", () => {
    const face: DetectedFace = { x: 400, y: 200, w: 100, h: 120, score: 0.95 };
    const crop = computeFaceCrop(face, 1000, 1500);
    assert.equal(crop.fallback, false);
    assert.equal(crop.size, Math.round(FACE_CROP_SCALE * 120));
    assert.ok(crop.left >= 0 && crop.left + crop.size <= 1000);
    assert.ok(crop.top >= 0 && crop.top + crop.size <= 1500);
    // Střed obličeje je přibližně ve 42 % výšky výřezu (hlava a vlasy nahoře nejsou uříznuté).
    const faceCenterY = face.y + face.h / 2;
    const relY = (faceCenterY - crop.top) / crop.size;
    assert.ok(relY > 0.38 && relY < 0.46, `expected relY near 0.42, got ${relY}`);
  });

  it("respektuje minimální stranu výřezu a zálohu na horní čtverec bez obličeje", () => {
    const tinyFace: DetectedFace = { x: 450, y: 100, w: 30, h: 35, score: 0.8 };
    const crop = computeFaceCrop(tinyFace, 800, 1200);
    assert.equal(crop.size, FACE_CROP_MIN_SIDE);

    const fallback = computePortraitCrop([], 1200, 800);
    assert.deepEqual(fallback, computeTopSquareCrop(1200, 800));
    assert.equal(fallback.fallback, true);
    assert.equal(fallback.top, 0);
    assert.equal(fallback.size, 800);
    assert.equal(fallback.left, 200);
  });
});

describe("scoreFaceDetection & selectBestCandidate", () => {
  it("upřednostní fotku s jedním jasným obličejem před vzdáleným davem ve stejném ročníku", () => {
    const crowdFaces: DetectedFace[] = [
      { x: 100, y: 100, w: 22, h: 24, score: 0.8 },
      { x: 150, y: 110, w: 20, h: 22, score: 0.78 },
      { x: 200, y: 105, w: 21, h: 23, score: 0.76 },
    ];
    const clearFace: DetectedFace[] = [{ x: 300, y: 120, w: 85, h: 95, score: 0.94 }];

    const qCrowd = scoreFaceDetection(crowdFaces, crowdFaces[0]!, 1000, 700);
    const qClear = scoreFaceDetection(clearFace, clearFace[0]!, 1000, 700);
    assert.equal(qCrowd.tier, 1);
    assert.equal(qClear.tier, 3);

    const evaluated: EvaluatedCandidate[] = [
      {
        candidate: { photoId: 101, year: 2026, locationId: "C", taggedCount: 1 },
        quality: qCrowd,
        crop: computeFaceCrop(crowdFaces[0]!, 1000, 700),
      },
      {
        candidate: { photoId: 102, year: 2026, locationId: "T", taggedCount: 1 },
        quality: qClear,
        crop: computeFaceCrop(clearFace[0]!, 1000, 700),
      },
    ];
    const best = selectBestCandidate(evaluated);
    assert.equal(best?.candidate.photoId, 102);
  });
});

describe("classifyRunnerPortraitAction (pravidlo bez 1c + zámek)", () => {
  const solo2026: PortraitCandidate = { photoId: 500, year: 2026, locationId: "C", taggedCount: 1 };

  it("přeskakuje jen explicitně zamčené profilovky", () => {
    assert.equal(
      classifyRunnerPortraitAction({
        hasExistingPortrait: true,
        meta: { source: "manual", photoId: null, year: null, locked: true },
        topCandidate: solo2026,
        force: true,
      }),
      "locked",
    );
  });

  it("aktualizuje stávající nezamčenou ruční/legacy profilovku, pokud existuje sólová fotka (bez 1c)", () => {
    assert.equal(
      classifyRunnerPortraitAction({
        hasExistingPortrait: true,
        meta: null, // legacy záznam z webimages bez metadat
        topCandidate: solo2026,
      }),
      "update",
    );
  });

  it("ponechá stávající ruční profilovku, pokud běžec nemá žádnou sólovou fotku", () => {
    assert.equal(
      classifyRunnerPortraitAction({
        hasExistingPortrait: true,
        meta: null,
        topCandidate: null,
      }),
      "unchanged",
    );
  });

  it("vytvoří novou profilovku pro běžce bez existujícího obrázku", () => {
    assert.equal(
      classifyRunnerPortraitAction({
        hasExistingPortrait: false,
        meta: null,
        topCandidate: solo2026,
      }),
      "create",
    );
  });

  it("nepřepisuje aktuální automatickou profilovku bez force, ale s force ano", () => {
    assert.equal(
      classifyRunnerPortraitAction({
        hasExistingPortrait: true,
        meta: { source: "auto", photoId: 500, year: 2026, locked: false },
        topCandidate: solo2026,
        force: false,
      }),
      "unchanged",
    );
    assert.equal(
      classifyRunnerPortraitAction({
        hasExistingPortrait: true,
        meta: { source: "auto", photoId: 500, year: 2026, locked: false },
        topCandidate: solo2026,
        force: true,
      }),
      "update",
    );
  });
});

describe("portraitVersionOf", () => {
  it("převádí Date a ISO string na epoch ms", () => {
    const d = new Date("2026-12-18T05:00:00.000Z");
    assert.equal(portraitVersionOf(d), String(d.getTime()));
    assert.equal(portraitVersionOf("2026-12-18T05:00:00.000Z"), String(d.getTime()));
    assert.equal(portraitVersionOf(null), null);
    assert.equal(portraitVersionOf(undefined), null);
  });
});
