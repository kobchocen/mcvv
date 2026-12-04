"use client";

import { useRef, useState } from "react";

import { ConfirmDialog } from "@/components/molecules/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  enqueueResultsMailsAction,
  enqueueResultsPreviewAction,
  sendResultsSamplePreviewAction,
} from "@/lib/admin/results-mail-actions";

export type ResultsMailActionsProps = {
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

export function McvvResultsMailActions({
  year,
  canWrite,
  blocked,
  blockedMessage,
  toSend,
  adminEmail,
  hasPairedEntrant,
  hasUnlinkedEntrant,
  hasLinkedRunner,
}: ResultsMailActionsProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const enqueueFormRef = useRef<HTMLFormElement>(null);
  const disabled = blocked || !canWrite;

  return (
    <div className="mt-8 space-y-6">
      {blockedMessage ? (
        <p
          className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
          role="status"
          data-testid="results-mail-blocked"
        >
          {blockedMessage}
        </p>
      ) : null}
      {!canWrite && !blocked ? (
        <p className="text-sm text-race-muted">Nemáte oprávnění zařazovat e-maily do fronty.</p>
      ) : null}

      <form action={sendResultsSamplePreviewAction} className="space-y-3">
        <input type="hidden" name="year" value={year} />
        <div>
          <label htmlFor="results-mail-sample-scenario" className="block text-sm font-medium">
            Zkušební e-mail s ukázkovými daty na {adminEmail}
          </label>
          <p className="mt-1 text-sm text-race-muted">
            Odešle jeden e-mail jen na vaši adresu s vymyšlenými běžci (Jana, Petr a Eva Ukázkoví).
            Funguje i dnes, před zveřejněním výsledků, a i při testovacím režimu. Není to ostrá
            rozesílka a nikdo jiný nic nedostane.
          </p>
          <select
            id="results-mail-sample-scenario"
            name="scenario"
            disabled={!canWrite}
            className="mt-2 h-10 max-w-lg border border-race-line bg-background px-3 text-sm"
            defaultValue="entrant_paired"
          >
            <option value="entrant_paired">
              Spárovaný přihlašovatel (blok „Tvůj výsledek“ + ostatní z přihlášky)
            </option>
            <option value="entrant_unlinked">
              Nespárovaný přihlašovatel (výsledky z přihlášky + výzva ke spárování)
            </option>
            <option value="linked">Spárovaný běžec z cizí přihlášky</option>
          </select>
        </div>
        <Button
          type="submit"
          variant="outline"
          disabled={!canWrite}
          className="font-display font-semibold"
          data-testid="results-mail-sample-preview"
        >
          Poslat zkušební e-mail (ukázková data)
        </Button>
      </form>

      <form action={enqueueResultsPreviewAction} className="space-y-3">
        <input type="hidden" name="year" value={year} />
        <div>
          <label htmlFor="results-mail-scenario" className="block text-sm font-medium">
            Náhled se skutečnými výsledky na {adminEmail}
          </label>
          <p className="mt-1 text-sm text-race-muted">
            Odešle jeden e-mail na vaši adresu se skutečnými výsledky vzorového příjemce. Funguje až
            po zveřejnění oficiálních výsledků. Není to ostrá rozesílka.
          </p>
          <select
            id="results-mail-scenario"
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
              Spárovaný přihlašovatel (blok „Tvůj výsledek“)
            </option>
            <option value="entrant_unlinked" disabled={!hasUnlinkedEntrant}>
              Nespárovaný přihlašovatel (výsledky z přihlášky + výzva ke spárování)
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
          data-testid="results-mail-preview"
        >
          Poslat náhled se skutečnými výsledky
        </Button>
      </form>

      <form ref={enqueueFormRef} action={enqueueResultsMailsAction}>
        <input type="hidden" name="year" value={year} />
        <Button
          type="button"
          disabled={disabled || toSend === 0}
          className="bg-race-accent-solid font-display font-semibold text-white hover:bg-race-accent-solid-hover"
          data-testid="results-mail-enqueue"
          onClick={() => setConfirmOpen(true)}
        >
          Zařadit ostrou rozesílku do fronty
        </Button>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Zařadit oficiální výsledkové e-maily?"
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
