"use client";

import { useState } from "react";

import { RunnerSearch } from "./runner-search";

export type DuelPickerProps = {
  /** Běžec, ke kterému se vybírá soupeř (strana A souboje). */
  runnerId: string;
  buttonLabel: string;
  placeholder: string;
  emptyLabel: string;
  hint: string;
};

/** Tlačítko „Souboj“ / „Změnit soupeře“, které rozbalí našeptávač soupeře. */
export function DuelPicker({
  runnerId,
  buttonLabel,
  placeholder,
  emptyLabel,
  hint,
}: DuelPickerProps) {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="duel-picker">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center border border-race-accent px-3 py-2 text-sm font-semibold text-race-accent hover:bg-race-accent/10 focus-visible:outline-2 focus-visible:outline-race-accent"
      >
        {buttonLabel}
      </button>
      {open ? (
        <div className="mt-3 max-w-md">
          <RunnerSearch
            placeholder={placeholder}
            emptyLabel={emptyLabel}
            duelWith={runnerId}
            autoFocus
          />
          <p className="mt-2 text-xs text-race-muted">{hint}</p>
        </div>
      ) : null}
    </div>
  );
}
