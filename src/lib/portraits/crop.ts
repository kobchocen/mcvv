/**
 * Ořez a zakódování profilové fotky běžce (360×360 JPEG bez EXIF).
 */
import sharp from "sharp";

import {
  computePortraitCrop,
  pickMainFace,
  PORTRAIT_JPEG_QUALITY,
  PORTRAIT_MAX_UPLOAD_BYTES,
  PORTRAIT_OUTPUT_SIZE,
  scoreFaceDetection,
  type CropRect,
  type FaceQuality,
} from "./core";
import { detectFacesInBuffer } from "./yunet";

export type CroppedPortraitResult = {
  jpeg: Buffer;
  crop: CropRect;
  quality: FaceQuality;
  width: number;
  height: number;
};

/**
 * Detekuje obličej v obrázku, spočítá těsnější čtvercový ořez (nebo horní čtverec jako zálohu)
 * a vygeneruje 360×360 JPEG bez EXIF metadat.
 */
export async function generatePortraitFromBuffer(
  imageBuffer: Buffer,
): Promise<CroppedPortraitResult> {
  const { width, height, faces } = await detectFacesInBuffer(imageBuffer);
  const mainFace = pickMainFace(faces, width, height);
  const quality = scoreFaceDetection(faces, mainFace, width, height);
  const crop = computePortraitCrop(faces, width, height);

  const jpeg = await sharp(imageBuffer)
    .rotate()
    .extract({
      left: crop.left,
      top: crop.top,
      width: crop.size,
      height: crop.size,
    })
    .resize(PORTRAIT_OUTPUT_SIZE, PORTRAIT_OUTPUT_SIZE, { fit: "fill" })
    .jpeg({ quality: PORTRAIT_JPEG_QUALITY, mozjpeg: true })
    .toBuffer();

  return { jpeg, crop, quality, width, height };
}

/**
 * Ověří a převede ručně nahraný obrázek (JPEG/PNG/WebP, max 5 MB) na 360×360 JPEG bez EXIF.
 */
export async function normalizeUploadedPortrait(
  imageBuffer: Buffer,
): Promise<CroppedPortraitResult> {
  if (imageBuffer.length === 0 || imageBuffer.length > PORTRAIT_MAX_UPLOAD_BYTES) {
    throw new Error("INVALID_SIZE");
  }
  const meta = await sharp(imageBuffer).metadata();
  if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
    throw new Error("INVALID_FORMAT");
  }
  return generatePortraitFromBuffer(imageBuffer);
}
