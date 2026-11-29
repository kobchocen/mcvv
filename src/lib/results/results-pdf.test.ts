import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { inflateRawSync, inflateSync } from "node:zlib";

import { loadOfficialLogoPng } from "@/lib/print/official-logo";
import { loadReceiptFonts } from "@/lib/receipts/fonts";

import { formatResultsTime, renderResultsPdf } from "./results-pdf";

function renderSample() {
  return loadReceiptFonts().then((fonts) =>
    renderResultsPdf(
      {
        year: 2025,
        total: 3,
        dateLabel: "6. prosince 2025",
        weatherLabel: "zataženo, 2 °C",
        groups: [
          {
            name: "muži",
            rows: [
              {
                rank: "1",
                runnerName: "Novák Jan",
                birthYear: "1984",
                clubName: "K.O.B. Choceň",
                timeLabel: "15:10",
              },
            ],
          },
        ],
      },
      loadOfficialLogoPng("dark"),
      fonts,
    ),
  );
}

/** Inflate PDF streams so embedded font names can be searched without decoding glyphs. */
function pdfPlaintext(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf);
  const latin = raw.toString("latin1");
  const chunks: Buffer[] = [raw];
  const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(latin))) {
    const data = Buffer.from(match[1], "latin1");
    for (const fn of [inflateSync, inflateRawSync]) {
      try {
        chunks.push(fn(data));
        break;
      } catch {
        /* try the other zlib wrapper */
      }
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

type PdfTextResult = { text: string } | { missing: true };

/** Extract text with pdftotext. Missing binary is reported; other failures throw. */
function readPdfText(pdf: Uint8Array): PdfTextResult {
  const dir = mkdtempSync(path.join(tmpdir(), "mcvv-results-pdf-"));
  const file = path.join(dir, "sample.pdf");
  writeFileSync(file, pdf);
  try {
    return {
      text: execFileSync("pdftotext", ["-layout", file, "-"], {
        encoding: "utf8",
        timeout: 10_000,
      }),
    };
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stderr?: string };
    if (err.code === "ENOENT") {
      return { missing: true };
    }
    const detail = String(err.stderr ?? err.message ?? error).trim();
    throw new Error(
      `pdftotext failed to extract text from the results PDF${detail ? `: ${detail}` : ""}`,
    );
  }
}

const PDFTOTEXT_REQUIRED =
  "pdftotext (poppler-utils) is required to check Czech labels in the results PDF";

describe("renderResultsPdf", () => {
  it("formats times as m:ss", () => {
    assert.equal(formatResultsTime(910), "15:10");
    assert.equal(formatResultsTime(62), "1:02");
  });

  it("embeds DejaVu and keeps Czech labels readable", async (t) => {
    const pdf = await renderSample();
    const raw = Buffer.from(pdf).toString("latin1");
    assert.equal(Buffer.from(pdf.slice(0, 5)).toString("latin1"), "%PDF-");
    assert.match(raw, /DejaVu/);
    assert.match(pdfPlaintext(pdf), /DejaVu/);
    assert.match(raw, /\/Subtype\s*\/Image/);
    assert.doesNotMatch(raw, /\/Rect.*\/Round/);

    const extracted = readPdfText(pdf);
    if ("missing" in extracted) {
      if (process.env.REQUIRE_PDFTOTEXT === "1") {
        throw new Error(PDFTOTEXT_REQUIRED);
      }
      t.skip("pdftotext (poppler-utils) is not installed; skipping Czech label check");
      return;
    }
    assert.match(extracted.text, /Výsledky ročníku/);
    assert.match(extracted.text, /Počet účastníků/);
    assert.match(extracted.text, /Počasí/);
    assert.match(extracted.text, /Novák Jan/);
    assert.match(extracted.text, /K\.O\.B\. Choceň/);
  });

  it("refuses to render without both DejaVu cuts", async () => {
    const fonts = await loadReceiptFonts();
    assert.throws(
      () =>
        renderResultsPdf({ year: 2025, total: 0, groups: [] }, loadOfficialLogoPng("dark"), {
          regular: fonts.regular,
          bold: "",
        }),
      /DejaVu/,
    );
  });
});
