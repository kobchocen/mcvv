import { sectionRouteAccess } from "@/lib/admin/access";
import { FIRST_EDITION_YEAR } from "@/lib/entries/year";
import { NO_STORE, pdfResponse } from "@/lib/print/http";
import { parseStartListOrder, sortStartList } from "@/lib/print/presentation-core";
import { loadReceiptFonts } from "@/lib/receipts/fonts";
import { renderStartListPdf } from "@/lib/race/startlist-pdf";
import { startListPdfLabels } from "@/lib/race/startlist-pdf-labels";
import {
  latestEditionYear,
  loadPublicStartList,
  loadStartSettings,
} from "@/lib/race/startlist-load";
import { staffLocale } from "@/lib/i18n/locale";
import { isShadowYear } from "@/lib/testmode/config-core";
import { testStartModel } from "@/lib/testmode/live-context";
import { getLiveRaceContext } from "@/lib/testmode/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/startovka/pdf?rok=2026&lang=cs&razeni=cas|cislo – tisková startovka (A4, PDF),
 * řazená podle startovního času (výchozí) nebo podle čísla (#125).
 * Jen pro pořadatele / administrátory; zveřejnění startovky na webu na tom nezávisí.
 * `rok=9026` (stínový ročník) = startovka běžícího testu (`mcvv_test_start`, nula testu);
 * bez běžícího testu 404.
 */
export async function GET(request: Request): Promise<Response> {
  const access = await sectionRouteAccess("startlist.list", "read", {
    status: 401,
    body: "Unauthorized",
  });
  if (!access.ok) {
    return access.response;
  }
  const params = new URL(request.url).searchParams;
  const rawYear = params.get("rok") ?? "";
  const year = /^\d{4}$/.test(rawYear) ? Number(rawYear) : await latestEditionYear();
  const shadow = isShadowYear(year);
  if (!shadow && (year < 2000 || year > 2100)) {
    return new Response("Not found", { status: 404, headers: NO_STORE });
  }
  const locale = staffLocale(params.get("lang"));
  let settings = await loadStartSettings(shadow ? await latestEditionYear() : year);
  if (shadow) {
    const ctx = await getLiveRaceContext();
    if (ctx.testRunId == null || ctx.year !== year) {
      return new Response("Not found", { status: 404, headers: NO_STORE });
    }
    settings = {
      ...settings,
      year,
      raceDate: ctx.zero,
      model: testStartModel(settings.model, ctx.zero),
    };
  }
  const order = parseStartListOrder(params.get("razeni"));
  const { rows: loaded } = await loadPublicStartList(year, settings.model);
  const rows = sortStartList(loaded, settings.model, order);
  const labels = startListPdfLabels(locale, {
    year,
    editionNumber: settings.editionId ?? year - FIRST_EDITION_YEAR + 1,
    raceDate: settings.raceDate,
    model: settings.model,
    count: rows.length,
    generatedAt: new Date(),
  });
  const pdf = renderStartListPdf(rows, settings.model, labels, await loadReceiptFonts(), { order });
  const suffix = order === "bib" ? "-cisla" : "";
  return pdfResponse(pdf, `mcvv-startovka-${year}${suffix}.pdf`);
}
