"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { printFinishBackup, type ThermalTransport } from "@/lib/print/thermal-printer";
import type { FinishPrintDocument, ThermalWidthMm } from "@/lib/print/escpos-core";

import "./mcvv-thermal-print.css";

type Props = Readonly<{ doc: FinishPrintDocument | null }>;

/**
 * Záložní tisk fronty cíle: Cashino 58 mm (Bluetooth), Epson TM-T20 80 mm (USB)
 * a záložně window.print. Modul je znovupoužitelný přes `printFinishBackup`.
 */
export function McvvThermalPrintButton({ doc }: Props) {
  const t = useTranslations("Finish");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (transport: ThermalTransport, width: ThermalWidthMm) => {
    if (!doc) return;
    setBusy(true);
    setError(null);
    try {
      await printFinishBackup({ doc, transport, width });
      setOpen(false);
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "print-failed";
      setError(
        code.startsWith("bluetooth") || code.startsWith("usb") || code === "print-failed"
          ? code
          : "print-failed",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative print:hidden">
      <button
        type="button"
        data-testid="finish-print"
        onClick={() => setOpen((value) => !value)}
        disabled={!doc || busy}
        className="h-9 whitespace-nowrap border border-race-line/60 bg-race-surface px-3 text-sm font-semibold text-foreground hover:border-race-accent disabled:opacity-50"
      >
        {t("printBackup")}
      </button>
      {open ? (
        <div
          className="absolute right-0 z-20 mt-1 grid w-64 gap-1 border border-race-line/60 bg-race-deep p-2 shadow-lg"
          data-testid="finish-print-menu"
        >
          <button
            type="button"
            className="h-10 bg-race-surface px-3 text-left text-sm hover:bg-race-accent-solid hover:text-white"
            onClick={() => void run("bluetooth", 58)}
            disabled={busy}
          >
            {t("printBluetooth")}
          </button>
          <button
            type="button"
            className="h-10 bg-race-surface px-3 text-left text-sm hover:bg-race-accent-solid hover:text-white"
            onClick={() => void run("usb", 80)}
            disabled={busy}
          >
            {t("printUsb")}
          </button>
          <button
            type="button"
            className="h-10 bg-race-surface px-3 text-left text-sm hover:bg-race-accent-solid hover:text-white"
            onClick={() => void run("browser", 58)}
            disabled={busy}
          >
            {t("printPaper58")}
          </button>
          <button
            type="button"
            className="h-10 bg-race-surface px-3 text-left text-sm hover:bg-race-accent-solid hover:text-white"
            onClick={() => void run("browser", 80)}
            disabled={busy}
          >
            {t("printPaper80")}
          </button>
          {error ? (
            <p role="alert" className="px-1 text-xs text-red-600 dark:text-red-400">
              {t("printError", { code: error })}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
