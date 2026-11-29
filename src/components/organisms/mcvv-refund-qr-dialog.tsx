"use client";

import type { ReactNode } from "react";
import { QrCode } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export type McvvRefundQrDialogProps = {
  svg: string;
  account: string;
  ibanDisplay: string;
  amountLabel: string;
  vs: string;
  message: string;
  /** Formulář „Vráceno“ (server action) zobrazený ve spodní části modalu. */
  children?: ReactNode;
};

const row = "grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1 py-1 text-sm";

/**
 * Tlačítko QR u řádku „K vrácení“: modal s QR platbou (SPD) na protiúčet a potvrzením „Vráceno“.
 */
export function McvvRefundQrDialog({
  svg,
  account,
  ibanDisplay,
  amountLabel,
  vs,
  message,
  children,
}: McvvRefundQrDialogProps) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="gap-1.5"
          aria-label="Zobrazit QR platbu k vrácení"
          data-testid="refund-qr"
        >
          <QrCode className="size-4" aria-hidden />
          QR
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>QR platba k vrácení</DialogTitle>
          <DialogDescription>
            Naskenujte kód v bankovnictví (QR Platba) a odešlete vrácení startovného na protiúčet.
          </DialogDescription>
        </DialogHeader>
        <div
          className="mx-auto aspect-square w-56 bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
          data-testid="refund-qr-code"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <dl className="border-t border-race-line/60 pt-3">
          <div className={row}>
            <dt className="text-race-muted">Účet</dt>
            <dd>
              {account}
              <div className="break-all font-mono text-xs text-race-muted">{ibanDisplay}</div>
            </dd>
          </div>
          <div className={row}>
            <dt className="text-race-muted">Částka</dt>
            <dd className="font-medium">{amountLabel}</dd>
          </div>
          <div className={row}>
            <dt className="text-race-muted">VS</dt>
            <dd className="font-mono">{vs}</dd>
          </div>
          <div className={row}>
            <dt className="text-race-muted">Zpráva</dt>
            <dd>{message}</dd>
          </div>
        </dl>
        {children ? (
          <DialogFooter className="justify-start sm:justify-start">{children}</DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
