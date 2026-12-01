"use client";

import { useRef, useState } from "react";

import { ConfirmDialog } from "@/components/molecules/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  enqueueStartlistMailsAction,
  enqueueStartlistPreviewAction,
} from "@/lib/admin/startlist-mail-actions";

export type StartlistMailActionsProps = {
  year: number;
  canWrite: boolean;
  blocked: boolean;
  blockedMessage: string | null;
  toSend: number;
  adminEmail: string;
  hasPairedEntrant: boolean;
  hasUnlinkedEntrant: boolean;
  hasLinkedRunner: boolean;
};

export function McvvStartlistMailActions({
  year,
  canWrite,
  blocked,
  blockedMessage,
  toSend,
  adminEmail,
  hasPairedEntrant,
  hasUnlinkedEntrant,
  hasLinkedRunner,
}: StartlistMailActionsProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const enqueueFormRef = useRef<HTMLFormElement>(null);
  const disabled = blocked || !canWrite;

  return (
    <div className="mt-8 space-y-6">
      {blockedMessage ? (
        <p
          className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
          role="status"
          data-testid="startlist-mail-blocked"
        >
          {blockedMessage}
        </p>
      ) : null}
      {!canWrite && !blocked ? (
        <p className="text-sm text-race-muted">Nemáte oprávnění zařazovat e-maily do fronty.</p>
      ) : null}

      <form action={enqueueStartlistPreviewAction} className="space-y-3">
        <input type="hidden" name="year" value={year} />
        <div>
          <label htmlFor="startlist-mail-scenario" className="block text-sm font-medium">
            Testovací náhled na {adminEmail}
          </label>
          <p className="mt-1 text-sm text-race-muted">
            Odešle jeden e-mail na vaši adresu, abyste si ho prohlédli v mailovém klientu. Není to
            ostrá rozesílka.
          </p>
          <select
            id="startlist-mail-scenario"
            name="scenario"
            disabled={disabled}
            className="mt-2 h-10 max-w-lg border border-race-line bg-background px-3 text-sm"
            defaultValue={
              hasPairedEntrant
                ? "entrant_paired"
                : hasUnlinkedEntrant
                  ? "entrant_unlinked"
                  : "linked"
            }
          >
            <option value="entrant_paired" disabled={!hasPairedEntrant}>
              Spárovaný přihlašovatel (blok „Tvůj start“)
            </option>
            <option value="entrant_unlinked" disabled={!hasUnlinkedEntrant}>
              Nespárovaný přihlašovatel (starty z přihlášky + výzva ke spárování)
            </option>
            <option value="linked" disabled={!hasLinkedRunner}>
              Spárovaný běžec z cizí přihlášky
            </option>
          </select>
        </div>
        <Button
          type="submit"
          variant="outline"
          disabled={disabled}
          className="font-display font-semibold"
          data-testid="startlist-mail-preview"
        >
          Poslat testovací náhled
        </Button>
      </form>

      <form ref={enqueueFormRef} action={enqueueStartlistMailsAction}>
        <input type="hidden" name="year" value={year} />
        <Button
          type="button"
          disabled={disabled || toSend === 0}
          className="bg-race-accent-solid font-display font-semibold text-white hover:bg-race-accent-solid-hover"
          data-testid="startlist-mail-enqueue"
          onClick={() => setConfirmOpen(true)}
        >
          Zařadit ostrou rozesílku do fronty
        </Button>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Zařadit e-maily ze startovní listiny?"
          description={`Do fronty se zařadí ${toSend} e-mailů ročníku ${year}. Stejný příjemce nedostane zprávu dvakrát. Odesílání pak probíhá postupně podle denního limitu.`}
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
