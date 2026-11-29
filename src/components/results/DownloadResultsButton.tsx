import { Download } from "lucide-react";

type Props = {
  year: number;
  /** Testovací náhled oficiálních výsledků (`?test=1`). */
  preview?: boolean;
};

/**
 * Stažení veřejného PDF výsledků ročníku. PDF se skládá na serveru
 * s přibaleným písmem DejaVu (čeština), bez CDN.
 */
export function DownloadResultsButton({ year, preview = false }: Props) {
  const href = preview ? `/api/results/${year}/pdf?test=1` : `/api/results/${year}/pdf`;
  return (
    <a
      href={href}
      className="inline-flex items-center gap-1.5 rounded-md border border-race-line/60 px-3 py-1.5 text-sm font-semibold text-race-muted transition hover:bg-race-forest hover:text-foreground"
      title="Stáhnout PDF"
    >
      <Download className="h-4 w-4" />
      PDF
    </a>
  );
}
