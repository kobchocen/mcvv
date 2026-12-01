/**
 * Výběr běžce v admin našeptávači: vybraný zásah, nebo přímo zadané platné ID.
 */
import { isRunnerId } from "@/lib/account/runner-link-core";

export type RunnerAutocompleteHit = {
  id: string;
  name: string;
  born: string;
  lastClub: string | null;
};

/**
 * ID, které se má odeslat do `assignUserRunnerAction`.
 * Vybraný zásah má přednost; jinak stačí přímo zadané 8místné ID běžce.
 */
export function runnerIdFromAutocomplete(
  query: string,
  picked: RunnerAutocompleteHit | null,
): string | null {
  if (picked?.id) return picked.id;
  const trimmed = query.trim();
  return isRunnerId(trimmed) ? trimmed : null;
}
