import { sectionRouteAccess } from "@/lib/admin/access";
import { NO_STORE, pdfResponse } from "@/lib/print/http";
import { loadBibFonts } from "@/lib/print/bib-fonts";
import {
  RESULTS_SOURCE_LABEL,
  loadAlphabetRows,
  loadCategoryRows,
  loadCurrentResults,
  loadOfficeContext,
  loadRegistrationBlocks,
} from "@/lib/print/load-office";
import { loadOfficialLogoPng } from "@/lib/print/official-logo";
import { buildSignaturePages, isOfficePrint, signatureBanner } from "@/lib/print/office-core";
import {
  renderAlphabetListPdf,
  renderCashEnvelopePdf,
  renderCategoriesPdf,
  renderPrizeSignaturesPdf,
  renderRegistrationsListPdf,
  type OfficeFonts,
} from "@/lib/print/office-pdf";
import { renderRefreshmentVouchersPdf } from "@/lib/print/voucher-pdf";
import { loadReceiptFonts } from "@/lib/receipts/fonts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/tisky?sestava=prihlasky|abeceda|kategorie|podpisy|obalka|poukazky
 * `podpisy&jmena=0` = prázdný arch bez jmen.
 * Tisky pro závodní kancelář (MD-47, #398) – sekce „prints.office“, výchozí přístup jen admin.
 */
export async function GET(request: Request): Promise<Response> {
  const access = await sectionRouteAccess("prints.office", "read", {
    status: 404,
    body: "Not found",
  });
  if (!access.ok) return access.response;
  const params = new URL(request.url).searchParams;
  const report = params.get("sestava");
  if (!isOfficePrint(report)) {
    return new Response("Not found", { status: 404, headers: NO_STORE });
  }
  const [text, display, context] = await Promise.all([
    loadReceiptFonts(),
    loadBibFonts(),
    loadOfficeContext(),
  ]);
  const fonts: OfficeFonts = { text, display };
  const logos = { dark: loadOfficialLogoPng("dark"), light: loadOfficialLogoPng("light") };
  const { meta } = context;
  switch (report) {
    case "prihlasky":
      return pdfResponse(
        renderRegistrationsListPdf(await loadRegistrationBlocks(), meta, fonts, logos),
        `mcvv-prihlasky-${meta.year}.pdf`,
      );
    case "abeceda":
      return pdfResponse(
        renderAlphabetListPdf(await loadAlphabetRows(), meta, fonts, logos),
        `mcvv-abecedni-seznam-${meta.year}.pdf`,
      );
    case "kategorie":
      return pdfResponse(
        renderCategoriesPdf(await loadCategoryRows(context), meta, fonts, logos),
        `mcvv-kategorie-${meta.year}.pdf`,
      );
    case "podpisy": {
      const blank = params.get("jmena") === "0";
      const results = blank
        ? { source: "none" as const, rows: [] }
        : await loadCurrentResults(meta.year);
      const source = blank
        ? "Arch bez jmen, k ručnímu vyplnění."
        : RESULTS_SOURCE_LABEL[results.source];
      return pdfResponse(
        renderPrizeSignaturesPdf(
          buildSignaturePages(context.prizeCategories, blank ? null : results.rows),
          { ...meta, banner: signatureBanner(meta.year, meta.raceDate), source },
          fonts,
          logos,
        ),
        `mcvv-podpisy-odmeny-${meta.year}.pdf`,
      );
    }
    case "obalka":
      return pdfResponse(
        renderCashEnvelopePdf(context.prizeCategories, meta, fonts, logos),
        `mcvv-obalka-odmeny-${meta.year}.pdf`,
      );
    case "poukazky":
      return pdfResponse(
        renderRefreshmentVouchersPdf(meta, fonts, logos.dark),
        `mcvv-poukazky-obcerstveni-${meta.year}.pdf`,
      );
  }
}
