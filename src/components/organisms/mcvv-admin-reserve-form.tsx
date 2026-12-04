"use client";

import { useRef } from "react";

import { Button } from "@/components/ui/button";
import { saveOnsiteReserveAction } from "@/lib/sales/onsite-reserve-actions";

/** Formulář celkového počtu rezervních čísel; změna existující rezervy se potvrzuje. */
export function McvvAdminReserveForm({
  existingTotal,
  defaultTotal,
}: Readonly<{ existingTotal: number | null; defaultTotal: number }>) {
  const confirmRef = useRef<HTMLInputElement>(null);
  return (
    <form
      action={saveOnsiteReserveAction}
      className="mt-4 flex flex-wrap items-end gap-4"
      onSubmit={(event) => {
        const total = Number(new FormData(event.currentTarget).get("total"));
        if (existingTotal !== null && total !== existingTotal) {
          if (
            // eslint-disable-next-line no-alert -- výslovně požadované potvrzovací dialogy
            !window.confirm(
              `Rezerva už existuje (${existingTotal} čísel). Změnit celkový počet na ${total}? Použitá čísla zůstanou, nepoužitá (už vytištěná) se mohou změnit nebo odpadnout.`,
            )
          ) {
            event.preventDefault();
            return;
          }
          if (confirmRef.current) confirmRef.current.value = "1";
        }
      }}
    >
      <input ref={confirmRef} type="hidden" name="confirm" defaultValue="0" />
      <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-race-dim">
        Celkový počet rezervních čísel
        <input
          name="total"
          type="number"
          min={1}
          max={200}
          required
          defaultValue={defaultTotal}
          className="h-9 w-40 rounded border border-race-line bg-transparent px-2 text-sm"
        />
      </label>
      <Button type="submit">
        {existingTotal === null ? "Vygenerovat rezervu" : "Změnit počet"}
      </Button>
    </form>
  );
}
