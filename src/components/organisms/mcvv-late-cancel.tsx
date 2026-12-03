"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  cancelOwnLateRegistration,
  type CancelOwnLateState,
} from "@/lib/entries/late-cancel-actions";

/**
 * Dvoukrokové zrušení nezaplacené pozdní přihlášky (bez `window.confirm`).
 * Druhý krok: potvrzení „Opravdu zrušit…? / Ano, zrušit / Zpět“.
 */
export function McvvLateCancel({
  year,
  registrationId,
  copy,
}: {
  year: number;
  registrationId: number;
  copy: {
    button: string;
    confirm: string;
    yes: string;
    back: string;
    hint: string;
    paid: string;
    error: string;
  };
}) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<CancelOwnLateState, FormData>(
    cancelOwnLateRegistration,
    {},
  );
  const message =
    state.error === "paid" ? copy.paid : state.error === "invalid" ? copy.error : null;

  if (!confirming) {
    return (
      <div className="grid justify-items-start gap-2" data-testid="late-pay-cancel">
        <Button
          type="button"
          variant="outline"
          className="h-9 border-race-line bg-race-surface text-race-muted hover:text-foreground"
          onClick={() => setConfirming(true)}
        >
          {copy.button}
        </Button>
        {message ? (
          <p role="status" aria-live="polite" className="text-sm text-destructive">
            {message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form
      action={action}
      className="grid gap-3 rounded-[12px] border border-race-line/60 p-4"
      data-testid="late-pay-cancel"
      data-confirming="true"
    >
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="registrationId" value={registrationId} />
      <p className="text-sm leading-6">{copy.confirm}</p>
      <p className="text-xs leading-5 text-race-muted">{copy.hint}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="outline"
          disabled={pending}
          className="h-9 border-destructive/40 bg-race-surface text-destructive hover:bg-destructive/10"
        >
          {copy.yes}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          className="h-9"
          onClick={() => setConfirming(false)}
        >
          {copy.back}
        </Button>
      </div>
      {message ? (
        <p role="status" aria-live="polite" className="text-sm text-destructive">
          {message}
        </p>
      ) : null}
    </form>
  );
}
