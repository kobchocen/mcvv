import { readFile } from "node:fs/promises";
import path from "node:path";

import { ImageResponse } from "next/og";

import { WRAPPED_SIZE, WrappedCard, type WrappedAssets } from "@/components/wrapped/wrapped-card";

import type { WrappedCardData, WrappedVariant } from "./core";

const FONT_DIR = path.join(process.cwd(), "src/assets/fonts");
const ASSET_DIR = path.join(process.cwd(), "src/assets/wrapped");

let cache: Promise<{ assets: WrappedAssets; fonts: Font[] }> | null = null;

type Font = {
  name: string;
  data: Buffer;
  weight: 400 | 500 | 600 | 700;
  style: "normal";
};

async function svgUri(file: string): Promise<string> {
  const svg = await readFile(path.join(ASSET_DIR, file));
  return "data:image/svg+xml;base64," + svg.toString("base64");
}

async function loadAll() {
  const [contours, profile, widths, dark, light, forest, ...fontFiles] = await Promise.all([
    readFile(path.join(ASSET_DIR, "contours.txt"), "utf8"),
    readFile(path.join(ASSET_DIR, "profile.json"), "utf8"),
    readFile(path.join(ASSET_DIR, "oswald-bold-widths.json"), "utf8"),
    svgUri("logo-na-tmave.svg"),
    svgUri("logo-na-svetle.svg"),
    svgUri("logo-forest.svg"),
    readFile(path.join(FONT_DIR, "Oswald-Medium.ttf")),
    readFile(path.join(FONT_DIR, "Oswald-SemiBold.ttf")),
    readFile(path.join(FONT_DIR, "Oswald-Bold.ttf")),
    readFile(path.join(FONT_DIR, "Inter-SemiBold.ttf")),
    readFile(path.join(FONT_DIR, "Inter-Bold.ttf")),
  ]);
  const parsed = JSON.parse(profile) as { PW: number; PH: number; pts: [number, number][] };
  const fonts: Font[] = [
    { name: "Oswald", data: fontFiles[0]!, weight: 500, style: "normal" },
    { name: "Oswald", data: fontFiles[1]!, weight: 600, style: "normal" },
    { name: "Oswald", data: fontFiles[2]!, weight: 700, style: "normal" },
    { name: "Inter", data: fontFiles[3]!, weight: 600, style: "normal" },
    { name: "Inter", data: fontFiles[4]!, weight: 700, style: "normal" },
  ];
  return {
    assets: {
      contours: contours.trim(),
      profile: parsed,
      widths: JSON.parse(widths) as Record<string, number>,
      logos: { dark, light, forest },
    } satisfies WrappedAssets,
    fonts,
  };
}

/** PNG karty MCVV Wrapped (web i příloha e-mailu). */
export async function renderWrappedPng(
  card: WrappedCardData,
  variant: WrappedVariant,
): Promise<Buffer> {
  cache ??= loadAll();
  const { assets, fonts } = await cache;
  const image = new ImageResponse(<WrappedCard card={card} variant={variant} assets={assets} />, {
    ...WRAPPED_SIZE,
    fonts,
  });
  return Buffer.from(await image.arrayBuffer());
}
