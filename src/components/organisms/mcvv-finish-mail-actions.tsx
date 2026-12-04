"use client";

import { Button } from "@/components/ui/button";
import { sendFinishPreviewAction } from "@/lib/admin/finish-mail-actions";

export type FinishMailActionsProps = {
  year: number;
  canWrite: boolean;
  adminEmail: string;
  scenarios: readonly { value: string; label: string }[];
};

export function McvvFinishMailActions({
  year,
  canWrite,
  adminEmail,
  scenarios,
}: FinishMailActionsProps) {
  return (
    <div className="mt-8 space-y-6">
      {!canWrite ? (
        <p className="text-sm text-race-muted">Nemáte oprávnění posílat zkušební e-maily.</p>
      ) : null}
      <form action={sendFinishPreviewAction} className="space-y-3">
        <input type="hidden" name="year" value={year} />
        <div>
          <label htmlFor="finish-mail-scenario" className="block text-sm font-medium">
            Zkušební e-mail po doběhu na {adminEmail}
          </label>
          <p className="mt-1 text-sm text-race-muted">
            Odešle jeden e-mail jen na vaši adresu. Běžec Jana Ukázková, předběžný čas 15:10 a
            mezičasy 1,3 km a 2,7 km. Vyberte, jaké srovnání s osobním rekordem v e-mailu má být.
          </p>
          <select
            id="finish-mail-scenario"
            name="scenario"
            disabled={!canWrite}
            className="mt-2 h-10 max-w-lg border border-race-line bg-background px-3 text-sm"
            defaultValue="new_pb"
          >
            {scenarios.map((row) => (
              <option key={row.value} value={row.value}>
                {row.label}
              </option>
            ))}
          </select>
        </div>
        <Button
          type="submit"
          variant="outline"
          disabled={!canWrite}
          className="font-display font-semibold"
          data-testid="finish-mail-preview"
        >
          Poslat zkušební e-mail po doběhu
        </Button>
      </form>
    </div>
  );
}
