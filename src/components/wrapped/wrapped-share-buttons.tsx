"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";

/** Sdílení PNG karty přes systémové sdílení (mobil), jinak stažení souboru. */
export function WrappedShareButtons({
  imageUrl,
  filename,
}: {
  imageUrl: string;
  filename: string;
}) {
  const [busy, setBusy] = useState(false);
  async function share() {
    setBusy(true);
    try {
      const blob = await (await fetch(imageUrl)).blob();
      const file = new File([blob], filename, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "MCVV Wrapped" });
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        link.click();
        URL.revokeObjectURL(link.href);
      }
    } catch {
      // Zrušené sdílení není chyba.
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        type="button"
        onClick={share}
        disabled={busy}
        className="bg-race-accent-solid font-display font-semibold text-white hover:bg-race-accent-solid-hover"
        data-testid="wrapped-share"
      >
        Sdílet kartu
      </Button>
      <Button asChild variant="outline" className="font-display font-semibold">
        <a href={imageUrl} download={filename} data-testid="wrapped-download">
          Stáhnout PNG
        </a>
      </Button>
    </div>
  );
}
