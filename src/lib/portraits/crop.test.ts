import assert from "node:assert/strict";
import { describe, it } from "node:test";

import sharp from "sharp";

import { PORTRAIT_OUTPUT_SIZE } from "./core";
import { generatePortraitFromBuffer, normalizeUploadedPortrait } from "./crop";

describe("generatePortraitFromBuffer & normalizeUploadedPortrait (YuNet WASM + sharp)", () => {
  it("vygeneruje 360×360 JPEG bez EXIF pomocí přibaleného YuNet ONNX modelu", async () => {
    const input = await sharp({
      create: { width: 600, height: 800, channels: 3, background: { r: 180, g: 190, b: 200 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer();

    const result = await generatePortraitFromBuffer(input);
    const outMeta = await sharp(result.jpeg).metadata();
    assert.equal(outMeta.format, "jpeg");
    assert.equal(outMeta.width, PORTRAIT_OUTPUT_SIZE);
    assert.equal(outMeta.height, PORTRAIT_OUTPUT_SIZE);
    assert.equal(outMeta.exif, undefined);
    // Na jednobarevném obrázku bez obličeje spadne na horní čtverec.
    assert.equal(result.crop.fallback, true);
    assert.equal(result.crop.top, 0);
    assert.equal(result.crop.size, 600);
  });

  it("odmítne neplatný soubor při ručním nahrání", async () => {
    await assert.rejects(
      () => normalizeUploadedPortrait(Buffer.from("not-an-image")),
      /INVALID_FORMAT|unsupported image format/i,
    );
    await assert.rejects(() => normalizeUploadedPortrait(Buffer.alloc(0)), /INVALID_SIZE/);
  });
});
