import { NO_STORE, pdfResponse } from "@/lib/print/http";
import { buildResultsPdf } from "@/lib/results/load-results-pdf";
import { TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";
import { getTestPreviewContext } from "@/lib/testmode/preview";
import { isPublicYear } from "@/lib/testmode/public-year";
import { testOfficialResultsVisible } from "@/lib/race/official";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/results/{year}/pdf – veřejné PDF oficiálních výsledků ročníku (A4, česky).
 * Stínový ročník testu jen s `?test=1` pro přihlášeného s přístupem k Dni závodu
 * během běžícího testu (stejné pravidlo jako stránka výsledků).
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ year: string }> },
): Promise<Response> {
  const { year: rawYear } = await context.params;
  const year = Number(rawYear);
  if (!Number.isInteger(year)) {
    return new Response("Not found", { status: 404, headers: NO_STORE });
  }

  const test = new URL(request.url).searchParams.get("test");
  let preview = false;
  if (year === TEST_SHADOW_YEAR) {
    // jen po zveřejnění v běžícím testu (stejná brána jako stránka výsledků)
    const ctx = await getTestPreviewContext(test);
    preview = ctx !== null && (await testOfficialResultsVisible(ctx.testRunId ?? null));
    if (!preview) {
      return new Response("Not found", { status: 404, headers: NO_STORE });
    }
  } else if (!isPublicYear(year)) {
    return new Response("Not found", { status: 404, headers: NO_STORE });
  }

  const pdf = await buildResultsPdf(year, { preview });
  if (!pdf) {
    return new Response("Not found", { status: 404, headers: NO_STORE });
  }
  return pdfResponse(pdf, `vysledky_mcvv_${year}.pdf`);
}
