import { notFound } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";

import { loadIgCardData, loadIgCardFonts } from "@/lib/runner/ig-card";
import { parseIgCardFormat, parseIgCardYear } from "@/lib/runner/ig-card-core";
import { renderIgCardImage } from "@/lib/runner/ig-card-image";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/** Veřejná PNG karta s oficiálním výsledkem pro Instagram (story 1080×1920, post 1080×1350). */
export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  const year = parseIgCardYear(request.nextUrl.searchParams.get("rok"));
  const format = parseIgCardFormat(request.nextUrl.searchParams.get("format"));
  if (year == null) return NextResponse.json({ error: "invalid_year" }, { status: 400 });
  const data = await loadIgCardData(id, year);
  if (!data) notFound();
  const fonts = await loadIgCardFonts();
  return renderIgCardImage(data, format, fonts);
}
