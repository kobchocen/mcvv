"use client";

import { useRef, useState } from "react";

import { ConfirmDialog } from "@/components/molecules/confirm-dialog";
import { Button } from "@/components/ui/button";

export type CampaignMailActionsProps = {
  year: number;
  /** Název kampaně do potvrzovacího dialogu, např. „vánoční e-maily“. */
  label: string;
  canWrite: boolean;
  blocked: boolean;
  blockedMessage: string | null;
  toSend: number;
  adminEmail: string;
  previewAction: (formData: FormData) => Promise<void>;
  enqueueAction: (formData: FormData) => Promise<void>;
  testIdPrefix: string;
};

/** Test na e-mail admina (volitelně pro ID běžce) a ostrá rozesílka do fronty po potvrzení. */
export function McvvCampaignMailActions({
  year,
  label,
  canWrite,
  blocked,
  blockedMessage,
  toSend,
  adminEmail,
  previewAction,
  enqueueAction,
  testIdPrefix,
}: CampaignMailActionsProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const enqueueFormRef = useRef<HTMLFormElement>(null);
  const disabled = blocked || !canWrite;

  return (
    <div className="mt-8 space-y-6">
      {blockedMessage ? (
        <p
          className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
          role="status"
          data-testid={`${testIdPrefix}-blocked`}
        >
          {blockedMessage}
        </p>
      ) : null}
      {!canWrite && !blocked ? (
        <p className="text-sm text-race-muted">Nemáte oprávnění zařazovat e-maily do fronty.</p>
      ) : null}

      <form action={previewAction} className="space-y-3">
        <input type="hidden" name="year" value={year} />
        <div>
          <p className="text-sm font-medium">Poslat test na můj e-mail ({adminEmail})</p>
          <p className="mt-1 text-sm text-race-muted">
            Odešle jeden e-mail s předmětem „[TEST] …“ jen na vaši adresu. Volitelně zadejte ID
            běžce (8 číslic) a ukáže se přesně e-mail, který dostane on na adresu svého účtu. Bez ID
            se ukáže první příjemce. Není to ostrá rozesílka.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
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
              data-testid={`${testIdPrefix}-runner`}
            />
          </label>
          <Button
            type="submit"
            variant="outline"
            disabled={disabled}
            className="font-display font-semibold"
            data-testid={`${testIdPrefix}-preview`}
          >
            Poslat test na můj e-mail
          </Button>
        </div>
      </form>

      <form ref={enqueueFormRef} action={enqueueAction}>
        <input type="hidden" name="year" value={year} />
        <Button
          type="button"
          disabled={disabled || toSend === 0}
          className="bg-race-accent-solid font-display font-semibold text-white hover:bg-race-accent-solid-hover"
          data-testid={`${testIdPrefix}-enqueue`}
          onClick={() => setConfirmOpen(true)}
        >
          Zařadit ostrou rozesílku do fronty
        </Button>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={`Zařadit ${label}?`}
          description={`Do fronty se zařadí ${toSend} e-mailů ročníku ${year} (jeden běžec = jeden e-mail na adresu jeho účtu). Odhlášené adresy se přeskočí a stejná adresa nedostane zprávu dvakrát. Odesílání pak probíhá postupně z fronty.`}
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
