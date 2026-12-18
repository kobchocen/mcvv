/**
 * Detekce obličejů modelem YuNet (face_detection_yunet_2023mar.onnx, OpenCV Zoo, MIT)
 * přes onnxruntime-web (WASM) a sharp — bez Pythonu a bez nativních C++ binárek.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import * as ort from "onnxruntime-web";
import sharp from "sharp";

import type { DetectedFace } from "./core";

const MODEL_INPUT_SIZE = 640;
const SCORE_THRESHOLD = 0.6;
const NMS_THRESHOLD = 0.3;
const STRIDES = [8, 16, 32] as const;

let sessionPromise: Promise<ort.InferenceSession> | null = null;

function modelPath(): string {
  return join(process.cwd(), "src/assets/models/face_detection_yunet_2023mar.onnx");
}

async function getSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      const bytes = await readFile(modelPath());
      return ort.InferenceSession.create(bytes, {
        executionProviders: ["wasm"],
      });
    })().catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

function iou(a: DetectedFace, b: DetectedFace): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

function nms(faces: DetectedFace[], threshold: number): DetectedFace[] {
  const sorted = faces.slice().sort((a, b) => b.score - a.score);
  const kept: DetectedFace[] = [];
  for (const face of sorted) {
    if (kept.every((k) => iou(k, face) <= threshold)) {
      kept.push(face);
    }
  }
  return kept;
}

async function runYunetOnRgb(rgb: Buffer, srcW: number, srcH: number): Promise<DetectedFace[]> {
  // Letterbox into MODEL_INPUT_SIZE × MODEL_INPUT_SIZE (top-left aligned, zero padded).
  const scale = Math.min(MODEL_INPUT_SIZE / srcW, MODEL_INPUT_SIZE / srcH);
  const resizedW = Math.max(1, Math.round(srcW * scale));
  const resizedH = Math.max(1, Math.round(srcH * scale));

  const resized = await sharp(rgb, { raw: { width: srcW, height: srcH, channels: 3 } })
    .resize(resizedW, resizedH, { fit: "fill", kernel: "cubic" })
    .raw()
    .toBuffer();

  // YuNet expects BGR float32 [0..255] in NCHW layout [1, 3, 640, 640].
  const plane = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE;
  const input = new Float32Array(3 * plane);
  for (let y = 0; y < resizedH; y += 1) {
    const rowSrc = y * resizedW * 3;
    const rowDst = y * MODEL_INPUT_SIZE;
    for (let x = 0; x < resizedW; x += 1) {
      const si = rowSrc + x * 3;
      const di = rowDst + x;
      input[di] = resized[si + 2]!; // B
      input[plane + di] = resized[si + 1]!; // G
      input[2 * plane + di] = resized[si]!; // R
    }
  }

  const session = await getSession();
  const tensor = new ort.Tensor("float32", input, [1, 3, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE]);
  const outputs = await session.run({ input: tensor });

  const rawFaces: DetectedFace[] = [];
  for (const stride of STRIDES) {
    const cols = MODEL_INPUT_SIZE / stride;
    const rows = MODEL_INPUT_SIZE / stride;
    const cls = outputs[`cls_${stride}`]?.data as Float32Array | undefined;
    const obj = outputs[`obj_${stride}`]?.data as Float32Array | undefined;
    const bbox = outputs[`bbox_${stride}`]?.data as Float32Array | undefined;
    if (!cls || !obj || !bbox) continue;

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c;
        const clsScore = Math.min(1, Math.max(0, cls[idx]!));
        const objScore = Math.min(1, Math.max(0, obj[idx]!));
        const score = Math.sqrt(clsScore * objScore);
        if (score < SCORE_THRESHOLD) continue;

        const bi = idx * 4;
        const cx = (c + bbox[bi]!) * stride;
        const cy = (r + bbox[bi + 1]!) * stride;
        const bw = Math.exp(bbox[bi + 2]!) * stride;
        const bh = Math.exp(bbox[bi + 3]!) * stride;

        // Map back from letterbox coordinates to original image pixel space.
        const x = (cx - bw / 2) / scale;
        const y = (cy - bh / 2) / scale;
        const w = bw / scale;
        const h = bh / scale;
        if (w > 2 && h > 2) {
          rawFaces.push({ x, y, w, h, score });
        }
      }
    }
  }

  return nms(rawFaces, NMS_THRESHOLD);
}

export type ImageDetectionResult = {
  width: number;
  height: number;
  faces: DetectedFace[];
};

/**
 * Detekuje obličeje v obrazovém bufferu (včetně respektování EXIF orientace).
 * Při nenalezení nebo jen velmi malém obličeji provede ještě přiblížený průchod
 * horní částí snímku (pro vzdálenější běžce).
 */
export async function detectFacesInBuffer(imageBuffer: Buffer): Promise<ImageDetectionResult> {
  const { data, info } = await sharp(imageBuffer)
    .rotate()
    .removeAlpha()
    .toColorspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const fullFaces = await runYunetOnRgb(data, width, height);

  const maxFaceSize = fullFaces.reduce((acc, f) => Math.max(acc, f.w, f.h), 0);
  if (fullFaces.length > 0 && maxFaceSize >= 36) {
    return { width, height, faces: fullFaces };
  }

  // Druhý průchod na horních 65 % snímku (ekvivalent 2× zvětšení pro vzdálené běžce).
  const cropH = Math.max(1, Math.round(height * 0.65));
  const cropW = width;
  if (cropH < 64 || cropW < 64) {
    return { width, height, faces: fullFaces };
  }

  const upperRgb = await sharp(data, { raw: { width, height, channels: 3 } })
    .extract({ left: 0, top: 0, width: cropW, height: cropH })
    .raw()
    .toBuffer();

  const upperFaces = await runYunetOnRgb(upperRgb, cropW, cropH);
  const merged = nms([...fullFaces, ...upperFaces], NMS_THRESHOLD);
  return { width, height, faces: merged };
}
