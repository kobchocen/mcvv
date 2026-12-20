import { parseVariant } from "@/lib/wrapped/core";
import { loadWrappedCardByToken } from "@/lib/wrapped/load";
import { renderWrappedPng } from "@/lib/wrapped/png";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const body = await renderWrappedPng(card, variant);
  return new Response(new Uint8Array(body), {
    headers: {
      ...headers,
      // Prohlížeč si smí kartu uložit (miniatura vybraného stylu, přepínání stylů);
      // private = žádná sdílená cache ani CDN osobní kartu neuloží.
      "Cache-Control": "private, max-age=3600",
      "Content-Type": "image/png",
      "Content-Disposition":
        'inline; filename="MCVV-Wrapped-' + card.year + "-" + variant + '.png"',
    },
  });
}
