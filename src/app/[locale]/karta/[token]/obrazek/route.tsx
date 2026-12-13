import { readFile } from "node:fs/promises";
import path from "node:path";

import { ImageResponse } from "next/og";

import { WRAPPED_SIZE, WrappedCard } from "@/components/wrapped/wrapped-card";
import { parseVariant } from "@/lib/wrapped/core";
import { loadWrappedCardByToken } from "@/lib/wrapped/load";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FONT_DIR = path.join(process.cwd(), "src/assets/fonts");

/** PNG karty MCVV Wrapped (ke stažení, sdílení a do e-mailu). Neindexovat, necachovat veřejně. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  const card = await loadWrappedCardByToken(token);
  const headers = {
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
  };
  if (!card) return new Response("Not found", { status: 404, headers });
  const variant = parseVariant(new URL(request.url).searchParams.get("styl"));
  const [oswald, dejavu] = await Promise.all([
    readFile(path.join(FONT_DIR, "Oswald-Bold.ttf")),
    readFile(path.join(FONT_DIR, "DejaVuSans.ttf")),
  ]);
  const image = new ImageResponse(<WrappedCard card={card} variant={variant} />, {
    ...WRAPPED_SIZE,
    fonts: [
      { name: "Oswald", data: oswald, weight: 700, style: "normal" },
      { name: "DejaVu", data: dejavu, weight: 400, style: "normal" },
    ],
  });
  const body = await image.arrayBuffer();
  return new Response(body, {
    headers: {
      ...headers,
      "Content-Type": "image/png",
      "Content-Disposition": `inline; filename="MCVV-Wrapped-${card.year}-${variant}.png"`,
    },
  });
}
