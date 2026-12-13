"use client";

import { useRef, useState } from "react";

import { ConfirmDialog } from "@/components/molecules/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  enqueuePhotosMailsAction,
  enqueuePhotosPreviewAction,
} from "@/lib/admin/photos-mail-actions";

export type PhotosMailActionsProps = {
  year: number;
  canWrite: boolean;
  blocked: boolean;
  blockedMessage: string | null;
  toSend: number;
  adminEmail: string;
};

export function McvvPhotosMailActions({
  year,
  canWrite,
  blocked,
  blockedMessage,
  toSend,
  adminEmail,
}: PhotosMailActionsProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const enqueueFormRef = useRef<HTMLFormElement>(null);
  const disabled = blocked || !canWrite;

  return (
    <div className="mt-8 space-y-6">
      {blockedMessage ? (
        <p
          className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
          role="status"
          data-testid="photos-mail-blocked"
        >
          {blockedMessage}
        </p>
      ) : null}
      {!canWrite && !blocked ? (
        <p className="text-sm text-race-muted">Nemáte oprávnění zařazovat e-maily do fronty.</p>
      ) : null}

      <form action={enqueuePhotosPreviewAction} className="space-y-3">
        <input type="hidden" name="year" value={year} />
        <div>
          <p className="text-sm font-medium">Poslat test na můj e-mail ({adminEmail})</p>
          <p className="mt-1 text-sm text-race-muted">
            Odešle jeden e-mail s předmětem „[TEST] …“ jen na vaši adresu, s přílohou a obrázky jako
            ostrý e-mail. Vyberte, jaký příjemce se má ukázat; volitelně zadejte ID běžce (8 číslic)
            a ukáže se e-mail pro jeho adresu. Není to ostrá rozesílka.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="block text-xs font-semibold uppercase tracking-wide text-race-dim">
              Vzorek
            </span>
            <select
              name="vzor"
              defaultValue="A"
              disabled={disabled}
              className="mt-1 h-9 border border-race-line bg-background px-2 text-sm"
              data-testid="photos-mail-sample"
            >
              <option value="A">Varianta A (běžec s fotkou)</option>
              <option value="B">Varianta B (bez fotky)</option>
              <option value="shared">Sdílená adresa (víc běžců)</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs font-semibold uppercase tracking-wide text-race-dim">
              ID běžce (volitelné)
            </span>
            <input
              name="bezec"
              inputMode="numeric"
              pattern="[0-9]{8}"
              maxLength={8}
              placeholder="např. 19730002"
              disabled={disabled}
              className="mt-1 h-9 w-40 border border-race-line bg-background px-2 text-sm"
              data-testid="photos-mail-runner"
            />
          </label>
          <Button
            type="submit"
            variant="outline"
            disabled={disabled}
            className="font-display font-semibold"
            data-testid="photos-mail-preview"
          >
            Poslat test na můj e-mail
          </Button>
        </div>
      </form>

      <form ref={enqueueFormRef} action={enqueuePhotosMailsAction}>
        <input type="hidden" name="year" value={year} />
        <Button
          type="button"
          disabled={disabled || toSend === 0}
          className="bg-race-accent-solid font-display font-semibold text-white hover:bg-race-accent-solid-hover"
          data-testid="photos-mail-enqueue"
          onClick={() => setConfirmOpen(true)}
        >
          Zařadit ostrou rozesílku do fronty
        </Button>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Zařadit e-maily o fotogalerii?"
          description={`Do fronty se zařadí ${toSend} e-mailů ročníku ${year} (jeden na adresu). Odhlášené adresy se přeskočí a stejná adresa nedostane zprávu dvakrát. Odesílání pak probíhá postupně z fronty.`}
          confirmLabel="Zařadit do fronty"
          onConfirm={() => {
            setConfirmOpen(false);
            enqueueFormRef.current?.requestSubmit();
          }}
        />
      </form>
    </div>
  );
}
